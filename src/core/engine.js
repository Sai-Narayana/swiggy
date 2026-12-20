// Orchestrator for "Little Surprise, Big Smiles".
// Multi-agent workflow, all decisions logged:
//   Concierge agent   → proposes bundle (read-only tools)
//   Pool agent        → shares, reminders, funding deadline, refunds
//   Planner agent     → backward dispatch time per order leg, re-plans at T−3h and T−60m
//   Guard agent       → Surprise Authorisation check right before placement
//   Dispatcher        → places order with SwiggyPay (deterministic code, never the LLM)
//   Tracker agent     → polls status, recipient nudge, on-time verdict, cleanup
import { MIN, HOUR, fmtIST } from "./clock.js";
import { planLeg, arrivalVerdict } from "./planner.js";
import { authHash, verify, cartTotal } from "./authz.js";
import { splitShares, poolStatus, refundAll } from "./pool.js";
import { heuristicConcierge } from "./concierge.js";

export const RULES = {
  minLeadHours: 24,          // must be fully funded ≥24h before target
  maxLeadDays: 7,
  reminderOffsetsH: [72, 36, 26],
  replanOffsetsMin: [180, 60],
  reapproveCutoffMin: 20,    // if mismatch not resolved by T−20m → abort + refund
  trackEveryMin: 2,
  recipientNudgeMin: 10,
  foodCap: 1000,
};

const ID = () => Math.random().toString(36).slice(2, 8);

export class Engine {
  constructor({ callTool, clock, concierge = null }) {
    this.clock = clock;
    this.rawCall = callTool;
    this.llmConcierge = concierge;
    this.bookings = new Map();
    this.events = [];          // { at, bookingId, type, data }
    this.mcpLog = [];          // every Swiggy tool call
    this.feed = [];            // agent decisions + notifications
    this.optOuts = new Set();  // recipient phone (hashed in prod) who opted out of surprises
    this._lock = Promise.resolve(); // one Swiggy cart per server per account → serialise cart work
  }

  now() { return this.clock.now(); }

  async call(server, name, args = {}, bookingId = null) {
    const t0 = this.now();
    let res;
    try { res = await this.rawCall(server, name, args); }
    catch (e) { res = { success: false, error: { message: `transport: ${e.message}` }, transportError: true }; }
    this.mcpLog.push({ at: t0, bookingId, server, name, args, ok: res.success, summary: res.success ? summarise(name, res.data) : res.error?.message });
    if (this.mcpLog.length > 500) this.mcpLog.shift();
    return res;
  }

  withCartLock(fn) { const run = this._lock.then(fn, fn); this._lock = run.catch(() => {}); return run; }

  log(bookingId, agent, text, to = null) { this.feed.push({ at: this.now(), bookingId, agent, text, to }); if (this.feed.length > 800) this.feed.shift(); }
  schedule(bookingId, at, type, data = {}) { this.events.push({ at, bookingId, type, data }); this.events.sort((a, b) => a.at - b.at); }
  nextEventAt() { return this.events[0]?.at ?? null; }

  // ---------- 1. Concierge ----------
  async proposeBundle(input) {
    const call = (s, n, a) => this.call(s, n, a);
    if (this.llmConcierge) {
      try { const r = await this.llmConcierge(call, input); if (r?.legs?.length) return r; }
      catch (e) { this.log(null, "Concierge", `LLM concierge failed (${e.message}); using deterministic concierge.`); }
    }
    return heuristicConcierge(call, input);
  }

  // ---------- 2. Booking + Surprise Authorisation quote ----------
  async createBooking({ occasion, recipientName, recipientPhone, dropPoint, target, legs, organiser, friends, shareMode = "equal", customShares, tolerancePct = 5, message }) {
    const now = this.now();
    if (target < now + RULES.minLeadHours * HOUR + 5 * MIN) throw new Error(`Pick a time at least ${RULES.minLeadHours}h from now, so friends have time to pay.`);
    if (target > now + RULES.maxLeadDays * 24 * HOUR) throw new Error(`Bookings open up to ${RULES.maxLeadDays} days ahead.`);
    if (recipientPhone && this.optOuts.has(recipientPhone)) throw new Error(`${recipientName} has opted out of surprise deliveries.`);
    if (!legs?.length) throw new Error("Bundle is empty");

    const id = `bk_${ID()}`;
    const b = { id, occasion, recipientName, recipientPhone, dropPoint, target, message, createdAt: now, status: "QUOTING", legs: [], orders: [], history: [] };
    this.bookings.set(id, b);

    // Drop point becomes an address in the organiser's account (deleted after delivery: data minimisation).
    const a = await this.call("instamart", "create_address", { displayText: dropPoint.displayText, label: "Surprise drop", lat: dropPoint.lat, lng: dropPoint.lng }, id);
    if (!a.success) throw new Error(a.error.message);
    b.addressId = a.data.addressId;

    // Build each cart once to get the authoritative total + ETA quote, then hash for authorisation.
    for (const leg of legs) {
      const quote = await this.withCartLock(() => this.buildCart(id, leg, b.addressId));
      if (!quote.ok) { this.bookings.delete(id); await this.call("instamart", "delete_address", { addressId: b.addressId }, id); throw new Error(quote.error); }
      const total = cartTotal(leg.server, quote.cart);
      if (leg.server === "food" && total > RULES.foodCap) throw new Error(`Food order ₹${total} is over the ₹${RULES.foodCap} Builders Club cap. Move the cake to Instamart or trim items.`);
      const plan = planLeg({ target, server: leg.server, travelMin: quote.travelMin, prepMin: quote.prepMin, observedAt: now });
      b.legs.push({ ...leg, quoteLines: quote.lines, total, auth: { hash: await authHash(leg.server, quote.cart, b.addressId), ceiling: Math.ceil(total * (1 + tolerancePct / 100)), approvedAt: null }, plan, status: "QUOTED" });
    }
    b.total = b.legs.reduce((s, l) => s + l.total, 0);
    const people = [{ id: "org", name: organiser || "Organiser", organiser: true }, ...friends.map((f, i) => ({ id: `f${i + 1}`, name: f.name || f, isNewUser: !!f.isNewUser }))];
    b.pool = { members: splitShares(b.total, people, shareMode, customShares).map((m) => ({ ...m, paid: false })), escrow: 0 };
    b.status = "AWAITING_AUTHORISATION";
    this.log(id, "Planner", `Quoted ${b.legs.length} order(s), total ₹${b.total}. ${b.legs.map((l) => `${l.server}: place at ${fmtIST(l.plan.placeAt)} (lead ${l.plan.leadMin} min)`).join("; ")}.`);
    return this.view(id);
  }

  async buildCart(bookingId, leg, addressId) {
    if (leg.server === "instamart") {
      const u = await this.call("instamart", "update_cart", { items: leg.items.map((i) => ({ spinId: i.spinId, skuId: i.skuId, quantity: i.quantity })), selectedAddressId: addressId }, bookingId);
      if (!u.success) return { ok: false, error: u.error.message };
      const c = await this.call("instamart", "get_cart", {}, bookingId); // read cart again before placing (docs rule)
      return { ok: true, cart: c.data, lines: c.data.items, travelMin: c.data.deliveryEtaMinutes, prepMin: c.data.prepMinutes, removed: u.data.removedOutOfStockItems };
    }
    const u = await this.call("food", "update_food_cart", { restaurantId: leg.restaurantId, cartItems: leg.items.map((i) => ({ menu_item_id: i.itemId, quantity: i.quantity })), addressId }, bookingId);
    if (!u.success) return { ok: false, error: u.error.message };
    const c = await this.call("food", "get_food_cart", {}, bookingId);
    return { ok: true, cart: c.data, lines: c.data.items, travelMin: c.data.travelMinutes, prepMin: c.data.prepMinutes };
  }

  // Organiser has seen items, total, drop address → explicit approval.
  authorise(id) {
    const b = this.must(id);
    if (b.status !== "AWAITING_AUTHORISATION" && b.status !== "NEEDS_REAPPROVAL") throw new Error(`Cannot authorise in ${b.status}`);
    const t = this.now();
    b.legs.forEach((l) => { l.auth.approvedAt = t; });
    if (b.status === "NEEDS_REAPPROVAL") { b.status = b.prevStatus; this.log(id, "Guard", "Organiser re-approved the changed cart. Dispatch resumes."); this.legsNeedingDispatch(b).forEach((l) => { this.dropEvents(id, (e) => e.type === "dispatch" && e.data.server === l.server); this.schedule(id, Math.max(l.plan.placeAt, this.now()), "dispatch", { server: l.server }); }); return this.view(id); }
    b.status = "POOLING";
    this.log(id, "Pool", `Surprise authorised. Pool link live: ${b.pool.members.length} people, ₹${b.pool.members[1]?.share ?? b.total} each. Funding deadline ${fmtIST(b.target - RULES.minLeadHours * HOUR)}.`);
    for (const h of RULES.reminderOffsetsH) { const at = b.target - h * HOUR; if (at > t) this.schedule(id, at, "reminder", { h }); }
    this.schedule(id, b.target - RULES.minLeadHours * HOUR, "funding_deadline");
    return this.view(id);
  }

  // ---------- 3. Pool ----------
  pay(id, memberId) {
    const b = this.must(id);
    if (!["POOLING", "CONFIRMED", "PLANNED"].includes(b.status)) throw new Error(`Pool is ${b.status}`);
    const m = b.pool.members.find((x) => x.id === memberId);
    if (!m || m.paid) return this.view(id);
    m.paid = true; m.paidAt = this.now(); b.pool.escrow += m.share;
    const s = poolStatus(b.pool);
    this.log(id, "Pool", `${m.name} paid ₹${m.share} (simulated UPI → escrow). ${s.pct}% funded.`);
    if (s.funded && b.status === "POOLING") this.confirm(b);
    return this.view(id);
  }

  topUp(id) { // organiser covers whoever hasn't paid
    const b = this.must(id);
    const org = b.pool.members.find((m) => m.organiser);
    b.pool.members.filter((m) => !m.paid).forEach((m) => { if (m !== org) { org.share += m.share; m.share = 0; m.paid = true; m.coveredBy = org.name; } });
    if (!org.paid) { org.paid = true; }
    b.pool.escrow = b.pool.members.reduce((s, m) => s + (m.paid ? m.share : 0), 0);
    this.log(id, "Pool", `${org.name} topped up the remaining shares.`);
    if (b.status === "POOLING") this.confirm(b);
    return this.view(id);
  }

  confirm(b) {
    b.status = "CONFIRMED";
    this.log(b.id, "Pool", `🎉 Surprise confirmed: 100% funded ${Math.round((b.target - this.now()) / HOUR)}h before target. Booking locked.`, "organiser");
    for (const m of RULES.replanOffsetsMin) this.schedule(b.id, b.target - m * MIN, "replan", { m });
    for (const l of b.legs) { l.status = "SCHEDULED"; this.schedule(b.id, l.plan.placeAt, "dispatch", { server: l.server, planVersion: 0 }); }
  }

  recipientDecline(id) {
    const b = this.must(id);
    if (b.orders.length) throw new Error("Already dispatched: Swiggy orders can't be cancelled via MCP. The organiser can contact Swiggy support.");
    const refunds = refundAll(b.pool, "recipient declined");
    b.status = "CANCELLED_BY_RECIPIENT";
    this.dropEvents(id);
    this.log(id, "Pool", `Recipient declined. Auto-refunded ${refunds.length} contribution(s). Nothing was ordered.`, "organiser");
    return this.view(id);
  }

  // ---------- 4. Event loop ----------
  async tick() {
    const now = this.now();
    while (this.events.length && this.events[0].at <= now) {
      const ev = this.events.shift();
      const b = this.bookings.get(ev.bookingId);
      if (!b) continue;
      try { await this.handle(b, ev); } catch (e) { this.log(b.id, "System", `Error in ${ev.type}: ${e.message}`); }
    }
  }

  dropEvents(id, pred = () => true) { this.events = this.events.filter((e) => !(e.bookingId === id && pred(e))); }

  async handle(b, ev) {
    switch (ev.type) {
      case "reminder": {
        if (b.status !== "POOLING") return;
        const s = poolStatus(b.pool);
        this.log(b.id, "Pool", `Reminder (T−${ev.data.h}h) to ${s.unpaid.join(", ")}: "Chip in ₹${b.pool.members[1]?.share} for ${b.recipientName}'s surprise."`, "friends");
        return;
      }
      case "funding_deadline": {
        if (b.status !== "POOLING") return;
        const refunds = refundAll(b.pool, "pool not funded by T−24h");
        b.status = "EXPIRED_REFUNDED";
        this.dropEvents(b.id);
        await this.call("instamart", "delete_address", { addressId: b.addressId }, b.id);
        this.log(b.id, "Pool", `Not fully funded by T−24h. Auto-refunded ${refunds.length} contribution(s). No Swiggy order was placed.`, "organiser");
        return;
      }
      case "replan": return this.replan(b, ev.data.m);
      case "dispatch": return this.dispatch(b, ev.data.server);
      case "reapprove_cutoff": {
        if (b.status !== "NEEDS_REAPPROVAL") return;
        const refunds = refundAll(b.pool, "cart changed and organiser did not re-approve");
        b.status = "ABORTED_REFUNDED"; this.dropEvents(b.id);
        this.log(b.id, "Guard", `No re-approval by T−${RULES.reapproveCutoffMin}m. Aborted, refunded ${refunds.length}. Nothing was ordered.`, "organiser");
        return;
      }
      case "track": return this.track(b, ev.data.orderId, ev.data.server);
    }
  }

  // ---------- 5. Planner re-plans with live quotes ----------
  async replan(b, m) {
    if (!["CONFIRMED", "PLANNED"].includes(b.status)) return;
    for (const l of this.legsNeedingDispatch(b)) {
      const q = await this.withCartLock(() => this.buildCart(b.id, l, b.addressId));
      if (!q.ok) { this.log(b.id, "Planner", `T−${m}m re-plan: could not rebuild ${l.server} cart (${q.error}).`); continue; }
      // Guard pre-check: catch price/stock/address drift early so the organiser has time to re-approve.
      const v = await verify(l.auth, l.server, q.cart, b.addressId);
      if (!v.ok) { this.flagReapproval(b, l, q, v, `T−${m}m pre-check`); return; }
      const p = planLeg({ target: b.target, server: l.server, travelMin: q.travelMin, prepMin: q.prepMin, observedAt: this.now() });
      const shift = Math.round((p.placeAt - l.plan.placeAt) / MIN);
      l.plan = p; l.planVersion = (l.planVersion || 0) + 1;
      this.dropEvents(b.id, (e) => e.type === "dispatch" && e.data.server === l.server);
      this.schedule(b.id, Math.max(p.placeAt, this.now()), "dispatch", { server: l.server, planVersion: l.planVersion });
      this.log(b.id, "Planner", `T−${m}m re-plan (${l.server}): live ETA ${q.travelMin}m + prep ${q.prepMin}m → place at ${fmtIST(p.placeAt)} (${shift === 0 ? "no change" : `${shift > 0 ? "+" : ""}${shift} min`}).`);
    }
    b.status = "PLANNED";
  }

  flagReapproval(b, l, q, v, when) {
    b.prevStatus = b.status; b.status = "NEEDS_REAPPROVAL";
    l.pendingQuote = q ? { lines: q.lines, total: v.total } : null;
    // The new cart becomes the thing the organiser is asked to approve.
    if (q) { l.auth.hash = v.hash; l.auth.ceiling = Math.max(l.auth.ceiling, v.total); l.quoteLines = q.lines; l.total = v.total; }
    this.schedule(b.id, b.target - RULES.reapproveCutoffMin * MIN, "reapprove_cutoff");
    this.log(b.id, "Guard", `⛔ ${when}: will not place ${l.server} order: ${v.reasons.join("; ")}. Organiser asked to re-approve (one tap) before T−${RULES.reapproveCutoffMin}m.`, "organiser");
  }

  legsNeedingDispatch(b) { return b.legs.filter((l) => !["PLACED", "DELIVERED"].includes(l.status)); }

  // ---------- 6. Guard + Dispatcher ----------
  async dispatch(b, server) {
    if (!["CONFIRMED", "PLANNED"].includes(b.status)) return;
    const l = b.legs.find((x) => x.server === server);
    if (!l || l.status === "PLACED" || l.status === "DELIVERED") return;

    await this.withCartLock(async () => {
      const q = await this.buildCart(b.id, l, b.addressId);
      const v = q.ok ? await verify(l.auth, server, q.cart, b.addressId) : { ok: false, reasons: [q.error] };
      if (!v.ok) { this.flagReapproval(b, l, q.ok ? q : null, v, "dispatch"); return; }
      const po = await this.call(server, "get_payment_options", { addressId: b.addressId }, b.id);
      if (!po.data?.swiggyMoney?.available) { this.log(b.id, "Dispatcher", "Swiggy Money unavailable. Organiser must pay by UPI in the Swiggy app (human-in-the-loop).", "organiser"); l.status = "NEEDS_ORGANISER_PAYMENT"; return; }

      const placeTool = server === "instamart" ? "checkout" : "place_food_order";
      const args = { addressId: b.addressId, paymentMethod: "SwiggyPay", ...(server === "food" && b.message ? { noteToRestaurant: `Please write: ${b.message.slice(0, 40)}` } : {}) };
      let r = await this.call(server, placeTool, args, b.id);

      if (!r.success && r.transportError) {
        // Non-idempotent: check-then-retry, never blind retry.
        const list = await this.call(server, server === "instamart" ? "get_orders" : "get_food_orders", server === "food" ? { activeOnly: true } : {}, b.id);
        const placed = list.data?.orders?.find((o) => !b.orders.some((x) => x.orderId === o.orderId));
        if (placed) r = { success: true, data: { orderId: placed.orderId, status: "PLACED", cartTotal: placed.total } };
        else r = await this.call(server, placeTool, args, b.id);
      }
      if (!r.success) {
        l.status = "PAYMENT_FAILED";
        this.log(b.id, "Dispatcher", `${placeTool} failed: ${r.error.message} Organiser alerted to top up Swiggy Money or pay in-app.`, "organiser");
        return;
      }
      l.status = "PLACED";
      const order = { orderId: r.data.orderId, server, placedAt: this.now(), total: r.data.cartTotal ?? r.data.totalAmount, nudged: false };
      b.orders.push(order);
      this.log(b.id, "Dispatcher", `✅ ${placeTool} OK (SwiggyPay): ${order.orderId}, ₹${order.total}, placed ${Math.round((b.target - order.placedAt) / MIN)} min before target.`);
      this.schedule(b.id, this.now() + MIN, "track", { orderId: order.orderId, server });
    });
  }

  // ---------- 7. Tracker ----------
  async track(b, orderId, server) {
    const o = b.orders.find((x) => x.orderId === orderId);
    if (!o || o.deliveredAt) return;
    const r = await this.call(server, server === "instamart" ? "track_order" : "track_food_order", { orderId, ...(server === "instamart" ? { lat: b.dropPoint.lat, lng: b.dropPoint.lng } : {}) }, b.id);
    if (!r.success) { this.schedule(b.id, this.now() + RULES.trackEveryMin * MIN, "track", { orderId, server }); return; }
    o.status = r.data.status; o.etaMinutes = r.data.etaMinutes;
    if (!b.recipientNudged && r.data.status !== "DELIVERED" && r.data.etaMinutes <= RULES.recipientNudgeMin) {
      b.recipientNudged = true;
      this.log(b.id, "Tracker", `📲 To ${b.recipientName}: "Something's arriving for you at ${b.dropPoint.displayText} in ~${r.data.etaMinutes} min. Head down! (Decline anytime.)"`, "recipient");
    }
    if (r.data.status === "DELIVERED") {
      o.deliveredAt = r.data.deliveredAt ? Date.parse(r.data.deliveredAt) : this.now();
      o.verdict = arrivalVerdict(b.target, o.deliveredAt);
      this.log(b.id, "Tracker", `📦 ${server} delivered at ${fmtIST(o.deliveredAt)}: ${o.verdict.label}.`);
      b.legs.find((l) => l.server === server).status = "DELIVERED";
      if (b.legs.every((l) => l.status === "DELIVERED")) await this.close(b);
      return;
    }
    this.schedule(b.id, this.now() + RULES.trackEveryMin * MIN, "track", { orderId, server });
  }

  async close(b) {
    b.status = "DELIVERED";
    await this.call("instamart", "delete_address", { addressId: b.addressId }, b.id);
    const org = b.pool.members.find((m) => m.organiser);
    const reimb = b.pool.members.filter((m) => !m.organiser && m.paid).reduce((s, m) => s + m.share, 0);
    b.settlement = { organiserReimbursed: reimb, spentViaSwiggyPay: b.orders.reduce((s, o) => s + (o.total || 0), 0) };
    b.onTime = b.orders.every((o) => o.verdict?.onTime);
    this.log(b.id, "Pool", `Settled: escrow released ₹${reimb} to ${org.name} (who paid Swiggy via Swiggy Money). Drop-point address deleted (data minimisation).`);
    this.log(b.id, "Tracker", `💌 To friends: "${b.recipientName} got the surprise ${b.onTime ? "right on time" : "(a little off-time)"}! Thanks for chipping in."`, "friends");
  }

  // ---------- views ----------
  must(id) { const b = this.bookings.get(id); if (!b) throw new Error("Booking not found"); return b; }
  view(id) {
    const b = this.must(id);
    return { ...b, poolStatus: poolStatus(b.pool), nextEvents: this.events.filter((e) => e.bookingId === id).slice(0, 6) };
  }
  metrics() {
    const all = [...this.bookings.values()].filter((b) => b.status !== "QUOTING");
    const pooled = all.filter((b) => b.status !== "AWAITING_AUTHORISATION");
    const funded = pooled.filter((b) => b.pool.members.every((m) => m.paid || m.refunded) && !["EXPIRED_REFUNDED"].includes(b.status));
    const delivered = all.filter((b) => b.status === "DELIVERED");
    const friends = pooled.flatMap((b) => b.pool.members.filter((m) => !m.organiser));
    return {
      bookings: all.length,
      poolCompletionPct: pooled.length ? Math.round((funded.length / pooled.length) * 100) : null,
      onTimePct: delivered.length ? Math.round((delivered.filter((b) => b.onTime).length / delivered.length) * 100) : null,
      refunded: all.filter((b) => /REFUNDED|CANCELLED/.test(b.status)).length,
      newUserSharePct: friends.length ? Math.round((friends.filter((f) => f.isNewUser).length / friends.length) * 100) : null,
      mcpCalls: this.mcpLog.length,
    };
  }
  snapshot() {
    return { now: this.now(), speed: this.clock.speed, nextEventAt: this.nextEventAt(), bookings: [...this.bookings.keys()].map((id) => this.view(id)),
      feed: this.feed.slice(-150), mcpLog: this.mcpLog.slice(-120), metrics: this.metrics() };
  }
}

function summarise(name, d) {
  if (!d) return "";
  if (name === "search_products") return `${d.products.length} products`;
  if (name === "update_cart" || name === "get_cart") return `₹${d.cartTotal} · ETA ${d.deliveryEtaMinutes}m`;
  if (name === "get_food_cart" || name === "update_food_cart") return `₹${d.total} · ETA ${d.estimatedDeliveryMinutes}m`;
  if (name === "checkout" || name === "place_food_order") return `${d.orderId} ${d.status}`;
  if (name.startsWith("track") || name === "get_food_delivery_status") return `${d.status} · ${d.etaMinutes}m`;
  if (name === "create_address") return d.addressId;
  if (name === "get_payment_options") return d.swiggyMoney?.available ? "SwiggyPay available" : "no SwiggyPay";
  if (name === "search_restaurants") return `${d.restaurants.length} restaurants`;
  if (name === "search_menu") return `${d.items.length} items`;
  return "ok";
}
