// Orchestrator for "Little Surprise, Big Smiles".
// Multi-agent workflow, all decisions logged:
//   Concierge agent   → picks items from the recipient's interests (read-only tools)
//   Pricing           → reprices against real carts, nudges the bundle into budget ± tolerance
//   Pool agent        → friend requests (accept/decline), shares, payments, deadline, refunds
//   Planner agent     → backward dispatch time per order, re-plans at T−3h and T−60m
//   Guard agent       → Surprise Authorisation check before placement (hash + tolerance ceiling)
//   Dispatcher        → places order with SwiggyPay (deterministic code, never the LLM)
//   Tracker agent     → polls status, recipient heads-up, on-time verdict, cleanup
import { MIN, HOUR, fmtIST } from "./clock.js";
import { planLeg, arrivalVerdict } from "./planner.js";
import { authHash, verify, cartTotal } from "./authz.js";
import { makePool, previewShares, lockShares, allReplied, poolStatus, coverRemaining, refundAll } from "./pool.js";
import { heuristicConcierge, budgetRange, toLegs } from "./concierge.js";
import { headsUpText, revealText, waLink } from "./messages.js";

export const RULES = {
  minLeadHours: 24,
  maxLeadDays: 7,
  reminderOffsetsH: [72, 36, 26],
  replanOffsetsMin: [180, 60],
  reapproveCutoffMin: 20,
  trackEveryMin: 2,
  recipientNudgeMin: 10,
  foodCap: 1000,
  repriceRounds: 6,
};

const ID = () => Math.random().toString(36).slice(2, 8);

export class Engine {
  constructor({ callTool, clock, concierge = null, whatsapp = null }) {
    this.clock = clock;
    this.rawCall = callTool;
    this.llmConcierge = concierge;
    this.bookings = new Map();
    this.events = [];
    this.mcpLog = [];
    this.feed = [];
    this.whatsappSender = whatsapp; // null → simulated (demo)
    this._lock = Promise.resolve(); // one Swiggy cart per server per account → serialise cart work
  }

  now() { return this.clock.now(); }

  async call(server, name, args = {}, bookingId = null) {
    const t0 = this.now();
    let res;
    try { res = await this.rawCall(server, name, args); }
    catch (e) { res = { success: false, error: { message: `transport: ${e.message}` }, transportError: true }; }
    this.mcpLog.push({ at: t0, bookingId, server, name, args, ok: res.success, summary: res.success ? summarise(name, res.data) : res.error?.message });
    if (this.mcpLog.length > 600) this.mcpLog.shift();
    return res;
  }

  withCartLock(fn) { const run = this._lock.then(fn, fn); this._lock = run.catch(() => {}); return run; }
  log(bookingId, agent, text, to = null) { this.feed.push({ at: this.now(), bookingId, agent, text, to }); if (this.feed.length > 800) this.feed.shift(); }
  schedule(bookingId, at, type, data = {}) { this.events.push({ at, bookingId, type, data }); this.events.sort((a, b) => a.at - b.at); }
  nextEventAt() { return this.events[0]?.at ?? null; }

  async pricingAddress() {
    if (this._pricingAddr) return this._pricingAddr;
    const r = await this.call("instamart", "get_addresses", {});
    return (this._pricingAddr = r.data?.addresses?.[0]?.addressId);
  }

  // ---------- 1. Concierge + live pricing ----------
  async autoBundle(input) {
    const addressId = input.addressId || (await this.pricingAddress());
    const call = (s, n, a) => this.call(s, n, a);
    let proposal = null;
    if (this.llmConcierge) {
      try { proposal = await this.llmConcierge(call, { ...input, addressId }); }
      catch (e) { this.log(null, "Concierge", `LLM concierge failed (${e.message}); using deterministic concierge.`); }
    }
    if (!proposal?.legs?.length) proposal = await heuristicConcierge(call, { ...input, addressId, foodCap: RULES.foodCap });
    const range = budgetRange(input.budget, input.tolerancePct ?? 10);
    return this.fitToRange({ ...proposal, range }, addressId);
  }

  // Reprice against real carts; drop lowest-value extras if over, add spares if under.
  async fitToRange(proposal, addressId) {
    let legs = proposal.legs.map((l) => ({ ...l, items: l.items.map((i) => ({ ...i })) }));
    const spares = [...(proposal.spares || [])];
    const { range } = proposal;
    let priced;
    const changes = [];
    for (let round = 0; round < RULES.repriceRounds; round++) {
      priced = await this.price(legs, addressId);
      if (!priced.ok) break;
      if (priced.total > range.hi) {
        const flat = legs.flatMap((l, li) => l.items.map((it, ii) => ({ it, li, ii }))).filter((x) => !x.it.must).sort((a, b) => (a.it.score ?? 0) - (b.it.score ?? 0) || b.it.price - a.it.price);
        const drop = flat[0];
        if (!drop) break;
        legs[drop.li].items.splice(drop.ii, 1);
        changes.push(`Removed ${drop.it.name} to stay within ₹${range.hi}`);
        legs = legs.filter((l) => l.items.length);
        continue;
      }
      if (priced.total < range.lo && spares.length) {
        const headroom = range.hi - priced.total;
        const idx = spares.findIndex((s) => s.price <= headroom - 10);
        if (idx < 0) break;
        const s = spares.splice(idx, 1)[0];
        let im = legs.find((l) => l.server === "instamart");
        if (!im) { im = { server: "instamart", items: [] }; legs.unshift(im); }
        im.items.push(toLegs([{ ...s, qty: 1 }])[0].items[0]);
        changes.push(`Added ${s.name} to use the budget`);
        continue;
      }
      break;
    }
    return { agent: proposal.agent, rationale: proposal.rationale, range, legs, spares, priced, changes, inRange: !!(priced?.ok && priced.total >= range.lo && priced.total <= range.hi) };
  }

  // Build real carts to get authoritative totals + ETAs (dynamic pricing).
  async price(legs, addressId) {
    addressId = addressId || (await this.pricingAddress());
    const out = [];
    for (const leg of legs) {
      const q = await this.withCartLock(() => this.buildCart(null, leg, addressId));
      if (!q.ok) return { ok: false, error: q.error };
      const total = cartTotal(leg.server, q.cart);
      if (leg.server === "food" && total > RULES.foodCap) return { ok: false, error: `Food order ₹${total} is over the ₹${RULES.foodCap} Builders Club cap.` };
      const fees = leg.server === "instamart" ? { items: q.cart.bill.itemTotal, delivery: q.cart.bill.deliveryFee, handling: q.cart.bill.handlingFee }
        : { items: q.cart.subtotal, delivery: 25, taxes: total - q.cart.subtotal - 25 };
      out.push({ server: leg.server, total, fees, etaMin: q.travelMin + q.prepMin, lines: q.lines, removed: q.removed || [] });
    }
    return { ok: true, legs: out, total: out.reduce((s, l) => s + l.total, 0) };
  }

  // ---------- 2. Booking + Surprise Authorisation quote ----------
  async createBooking({ occasion, recipientName, recipientPhone, dropPoint, target, legs, organiser, friends = [], poolMode = "split", budget, tolerancePct = 10, message }) {
    const now = this.now();
    if (target < now + RULES.minLeadHours * HOUR + 5 * MIN) throw new Error(`Pick a time at least ${RULES.minLeadHours} hours from now, so friends have time to reply.`);
    if (target > now + RULES.maxLeadDays * 24 * HOUR) throw new Error(`You can plan up to ${RULES.maxLeadDays} days ahead.`);
    if (!legs?.length) throw new Error("Add at least one item.");
    const org = typeof organiser === "string" ? { name: organiser, short: organiser } : organiser;

    const id = `bk_${ID()}`;
    const b = { id, occasion, recipientName, recipientPhone, dropPoint, target, message, createdAt: now, status: "QUOTING", legs: [], orders: [], budget, tolerancePct, whatsapp: [] };
    this.bookings.set(id, b);

    const a = await this.call("instamart", "create_address", { displayText: dropPoint.displayText, label: "Surprise drop", lat: dropPoint.lat, lng: dropPoint.lng }, id);
    if (!a.success) { this.bookings.delete(id); throw new Error(a.error.message); }
    b.addressId = a.data.addressId;

    for (const leg of legs) {
      const quote = await this.withCartLock(() => this.buildCart(id, leg, b.addressId));
      if (!quote.ok) { this.bookings.delete(id); await this.call("instamart", "delete_address", { addressId: b.addressId }, id); throw new Error(quote.error); }
      const total = cartTotal(leg.server, quote.cart);
      if (leg.server === "food" && total > RULES.foodCap) { this.bookings.delete(id); throw new Error(`Food order ₹${total} is over the ₹${RULES.foodCap} cap. Remove a dish or pick a cake from Instamart.`); }
      const plan = planLeg({ target, server: leg.server, travelMin: quote.travelMin, prepMin: quote.prepMin, observedAt: now });
      b.legs.push({ ...leg, quoteLines: quote.lines, total, auth: { hash: await authHash(leg.server, quote.cart, b.addressId), ceiling: Math.ceil(total * (1 + tolerancePct / 100)), approvedAt: null }, plan, status: "QUOTED" });
    }
    b.total = b.legs.reduce((s, l) => s + l.total, 0);
    b.pool = makePool({ total: b.total, organiser: org, friends: friends.map((f) => (typeof f === "string" ? { id: `f_${f.toLowerCase()}`, name: f, short: f } : f)), mode: poolMode });
    b.status = "AWAITING_AUTHORISATION";
    this.log(id, "Planner", `Quoted ${b.legs.length} order(s), total ₹${b.total}. ${b.legs.map((l) => `${l.server}: order at ${fmtIST(l.plan.placeAt)} (lead ${l.plan.leadMin} min)`).join("; ")}.`);
    return this.view(id);
  }

  async buildCart(bookingId, leg, addressId) {
    if (leg.server === "instamart") {
      const u = await this.call("instamart", "update_cart", { items: leg.items.map((i) => ({ spinId: i.spinId, skuId: i.skuId, quantity: i.quantity })), selectedAddressId: addressId }, bookingId);
      if (!u.success) return { ok: false, error: u.error.message };
      const c = await this.call("instamart", "get_cart", {}, bookingId);
      return { ok: true, cart: c.data, lines: c.data.items, travelMin: c.data.deliveryEtaMinutes, prepMin: c.data.prepMinutes, removed: u.data.removedOutOfStockItems };
    }
    const u = await this.call("food", "update_food_cart", { restaurantId: leg.restaurantId, cartItems: leg.items.map((i) => ({ menu_item_id: i.itemId, quantity: i.quantity })), addressId }, bookingId);
    if (!u.success) return { ok: false, error: u.error.message };
    const c = await this.call("food", "get_food_cart", {}, bookingId);
    return { ok: true, cart: c.data, lines: c.data.items, travelMin: c.data.travelMinutes, prepMin: c.data.prepMinutes };
  }

  authorise(id) {
    const b = this.must(id);
    if (b.status !== "AWAITING_AUTHORISATION" && b.status !== "NEEDS_REAPPROVAL") throw new Error(`Cannot approve in ${b.status}`);
    const t = this.now();
    b.legs.forEach((l) => { l.auth.approvedAt = t; });
    if (b.status === "NEEDS_REAPPROVAL") {
      b.status = b.prevStatus;
      this.log(id, "Guard", "Organiser re-approved the changed cart. Ordering stays on plan.");
      this.legsNeedingDispatch(b).forEach((l) => { this.dropEvents(id, (e) => e.type === "dispatch" && e.data.server === l.server); this.schedule(id, Math.max(l.plan.placeAt, this.now()), "dispatch", { server: l.server }); });
      return this.view(id);
    }
    b.status = "POOLING";
    if (b.pool.mode === "split") {
      b.pool.phase = "REQUESTS";
      const est = b.pool.members.find((m) => !m.organiser)?.estShare;
      for (const m of b.pool.members.filter((x) => !x.organiser))
        this.log(id, "Pool", `Request to ${m.short}: "${b.pool.members[0].short} is planning a ${b.occasion} surprise for ${b.recipientName}. Chip in about ₹${est}? Accept or decline. It's optional."`, "friends");
    } else {
      this.log(id, "Pool", `Solo surprise: ${b.pool.members[0].short} pays ₹${b.total}.`);
    }
    for (const h of RULES.reminderOffsetsH) { const at = b.target - h * HOUR; if (at > t) this.schedule(id, at, "reminder", { h }); }
    this.schedule(id, b.target - RULES.minLeadHours * HOUR, "funding_deadline");
    return this.view(id);
  }

  // ---------- 3. Pool ----------
  respond(id, memberId, accept) {
    const b = this.must(id);
    if (b.pool.phase !== "REQUESTS") throw new Error("Requests are closed");
    const m = b.pool.members.find((x) => x.id === memberId && !x.organiser);
    if (!m || m.status !== "invited") return this.view(id);
    m.status = accept ? "accepted" : "declined"; m.repliedAt = this.now();
    previewShares(b.pool);
    this.log(id, "Pool", `${m.short} ${accept ? "accepted" : "declined (that's fine, it's optional)"}.`, "organiser");
    if (allReplied(b.pool)) {
      lockShares(b.pool);
      const s = poolStatus(b.pool);
      const friendShare = b.pool.members.find((x) => x.status === "accepted" && !x.organiser)?.share;
      this.log(id, "Pool", s.accepted ? `Everyone replied. ${s.accepted} friend(s) in at ₹${friendShare} each; your share is ₹${b.pool.members[0].share}. Payment requests sent.` : `Everyone replied and no friends joined. You can pay ₹${b.total} yourself.`, "organiser");
    }
    return this.view(id);
  }

  pay(id, memberId) {
    const b = this.must(id);
    if (b.status !== "POOLING" || b.pool.phase !== "PAYMENTS") throw new Error("Payments open once everyone has replied");
    const m = b.pool.members.find((x) => x.id === memberId);
    if (!m || m.paid || m.status !== "accepted") return this.view(id);
    m.paid = true; m.paidAt = this.now(); b.pool.escrow += m.share;
    const s = poolStatus(b.pool);
    this.log(id, "Pool", `${m.short} paid ₹${m.share} (UPI, simulated). ${s.pct}% paid.`);
    if (s.funded) { b.pool.phase = "FUNDED"; this.confirm(b); }
    return this.view(id);
  }

  payAll(id) {
    const b = this.must(id);
    if (b.status !== "POOLING") throw new Error(`Pool is ${b.status}`);
    const withdrawn = b.pool.members.filter((m) => !m.organiser && m.status === "invited").length;
    coverRemaining(b.pool);
    this.log(id, "Pool", `${b.pool.members[0].short} paid the remaining ₹${b.pool.members[0].share}.${withdrawn ? ` ${withdrawn} pending request(s) withdrawn.` : ""}`);
    this.confirm(b);
    return this.view(id);
  }
  topUp(id) { return this.payAll(id); }

  confirm(b) {
    b.status = "CONFIRMED";
    this.log(b.id, "Pool", `🎉 Surprise confirmed, fully paid ${Math.round((b.target - this.now()) / HOUR)}h before delivery.`, "organiser");
    for (const m of RULES.replanOffsetsMin) this.schedule(b.id, b.target - m * MIN, "replan", { m });
    for (const l of b.legs) { l.status = "SCHEDULED"; this.schedule(b.id, l.plan.placeAt, "dispatch", { server: l.server }); }
  }

  async cancel(id) {
    const b = this.must(id);
    if (b.orders.length) throw new Error("The order is already with Swiggy and can't be cancelled from here.");
    if (!["AWAITING_AUTHORISATION", "POOLING", "CONFIRMED", "PLANNED", "NEEDS_REAPPROVAL"].includes(b.status)) throw new Error(`Cannot cancel in ${b.status}`);
    const refunds = refundAll(b.pool, "organiser cancelled");
    b.status = "CANCELLED"; this.dropEvents(id);
    await this.call("instamart", "delete_address", { addressId: b.addressId }, id);
    this.log(id, "Pool", `Surprise cancelled. ${refunds.length} payment(s) refunded.`, "organiser");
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
        const who = b.pool.phase === "REQUESTS" ? s.pending : s.unpaid;
        if (who.length) this.log(b.id, "Pool", `Reminder (T−${ev.data.h}h) to ${who.join(", ")}: ${b.pool.phase === "REQUESTS" ? "please accept or decline" : "please pay your share"} for ${b.recipientName}'s surprise.`, "friends");
        return;
      }
      case "funding_deadline": {
        if (b.status !== "POOLING") return;
        const refunds = refundAll(b.pool, "not fully paid 24h before delivery");
        b.status = "EXPIRED_REFUNDED";
        this.dropEvents(b.id);
        await this.call("instamart", "delete_address", { addressId: b.addressId }, b.id);
        this.log(b.id, "Pool", `Not fully paid 24h before delivery. ${refunds.length} payment(s) refunded. No Swiggy order was placed.`, "organiser");
        return;
      }
      case "replan": return this.replan(b, ev.data.m);
      case "dispatch": return this.dispatch(b, ev.data.server);
      case "reapprove_cutoff": {
        if (b.status !== "NEEDS_REAPPROVAL") return;
        const refunds = refundAll(b.pool, "cart changed and organiser did not re-approve");
        b.status = "ABORTED_REFUNDED"; this.dropEvents(b.id);
        this.log(b.id, "Guard", `No re-approval by T−${RULES.reapproveCutoffMin}m. Cancelled and refunded ${refunds.length}. Nothing was ordered.`, "organiser");
        return;
      }
      case "track": return this.track(b, ev.data.orderId, ev.data.server);
    }
  }

  // ---------- 5. Planner ----------
  async replan(b, m) {
    if (!["CONFIRMED", "PLANNED"].includes(b.status)) return;
    for (const l of this.legsNeedingDispatch(b)) {
      const q = await this.withCartLock(() => this.buildCart(b.id, l, b.addressId));
      if (!q.ok) { this.log(b.id, "Planner", `T−${m}m re-plan: could not rebuild ${l.server} cart (${q.error}).`); continue; }
      const v = await verify(l.auth, l.server, q.cart, b.addressId);
      if (!v.ok) { this.flagReapproval(b, l, q, v, `T−${m}m check`); return; }
      if (v.total !== l.total) this.log(b.id, "Guard", `${l.server} price moved ₹${l.total} → ₹${v.total}, within your tolerance ceiling ₹${l.auth.ceiling}. Continuing.`);
      const p = planLeg({ target: b.target, server: l.server, travelMin: q.travelMin, prepMin: q.prepMin, observedAt: this.now() });
      const shift = Math.round((p.placeAt - l.plan.placeAt) / MIN);
      l.plan = p;
      this.dropEvents(b.id, (e) => e.type === "dispatch" && e.data.server === l.server);
      this.schedule(b.id, Math.max(p.placeAt, this.now()), "dispatch", { server: l.server });
      this.log(b.id, "Planner", `T−${m}m re-plan (${l.server}): live ETA ${q.travelMin}m + prep ${q.prepMin}m → order at ${fmtIST(p.placeAt)} (${shift === 0 ? "no change" : `${shift > 0 ? "+" : ""}${shift} min`}).`);
    }
    b.status = "PLANNED";
  }

  flagReapproval(b, l, q, v, when) {
    b.prevStatus = b.status; b.status = "NEEDS_REAPPROVAL";
    if (q) { l.auth.hash = v.hash; l.auth.ceiling = Math.max(l.auth.ceiling, Math.ceil(v.total * (1 + b.tolerancePct / 100))); l.quoteLines = q.lines; l.total = v.total; }
    this.schedule(b.id, b.target - RULES.reapproveCutoffMin * MIN, "reapprove_cutoff");
    this.log(b.id, "Guard", `⛔ ${when}: holding the ${l.server} order: ${v.reasons.join("; ")}. Please re-approve before T−${RULES.reapproveCutoffMin}m.`, "organiser");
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
      if (!v.ok) { this.flagReapproval(b, l, q.ok ? q : null, v, "Before ordering"); return; }
      const po = await this.call(server, "get_payment_options", { addressId: b.addressId }, b.id);
      if (!po.data?.swiggyMoney?.available) { this.log(b.id, "Dispatcher", "Swiggy Money unavailable. Organiser must pay by UPI in the Swiggy app.", "organiser"); l.status = "NEEDS_ORGANISER_PAYMENT"; return; }

      const placeTool = server === "instamart" ? "checkout" : "place_food_order";
      const args = { addressId: b.addressId, paymentMethod: "SwiggyPay", ...(server === "food" && b.message ? { noteToRestaurant: `Please write: ${b.message.slice(0, 40)}` } : {}) };
      let r = await this.call(server, placeTool, args, b.id);
      if (!r.success && r.transportError) {
        const list = await this.call(server, server === "instamart" ? "get_orders" : "get_food_orders", server === "food" ? { activeOnly: true } : {}, b.id);
        const placed = list.data?.orders?.find((o) => !b.orders.some((x) => x.orderId === o.orderId));
        r = placed ? { success: true, data: { orderId: placed.orderId, status: "PLACED", cartTotal: placed.total } } : await this.call(server, placeTool, args, b.id);
      }
      if (!r.success) { l.status = "PAYMENT_FAILED"; this.log(b.id, "Dispatcher", `${placeTool} failed: ${r.error.message}`, "organiser"); return; }
      l.status = "PLACED";
      const order = { orderId: r.data.orderId, server, placedAt: this.now(), total: r.data.cartTotal ?? r.data.totalAmount, status: "PLACED" };
      b.orders.push(order);
      this.log(b.id, "Dispatcher", `✅ ${placeTool} OK (Swiggy Money): ${order.orderId}, ₹${order.total}, ${Math.round((b.target - order.placedAt) / MIN)} min before delivery time.`);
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
      b.recipientNudged = true; b.nudge = { at: this.now(), eta: r.data.etaMinutes };
      await this.sendWhatsApp(b, "headsup", headsUpText(b, r.data.etaMinutes), { etaMin: r.data.etaMinutes });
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
    const reimb = b.pool.members.filter((m) => !m.organiser && m.paid).reduce((s, m) => s + m.share, 0);
    b.settlement = { organiserReimbursed: reimb, spentViaSwiggyPay: b.orders.reduce((s, o) => s + (o.total || 0), 0) };
    b.onTime = b.orders.every((o) => o.verdict?.onTime);
    await this.sendWhatsApp(b, "reveal", revealText(b));
    this.log(b.id, "Pool", `Settled: ₹${reimb} from friends released to ${b.pool.members[0].short}. Drop-point address deleted.`);
    if (b.pool.mode === "split") this.log(b.id, "Tracker", `💌 To friends: "${b.recipientName} got the surprise ${b.onTime ? "right on time" : "(a little off-time)"}. Thanks for chipping in!"`, "friends");
  }

  // ---------- WhatsApp to the recipient ----------
  async sendWhatsApp(b, kind, text, extra = {}) {
    const msg = { kind, at: this.now(), to: b.recipientPhone || null, text, status: "simulated" };
    if (this.whatsappSender && b.recipientPhone) {
      try { Object.assign(msg, await this.whatsappSender({ kind, to: b.recipientPhone, booking: b, ...extra })); }
      catch (e) { msg.status = "failed"; msg.error = e.message; }
    } else if (!b.recipientPhone) msg.status = "no_number";
    b.whatsapp.push(msg);
    const how = { sent: "sent via WhatsApp", simulated: "WhatsApp (simulated)", failed: `WhatsApp failed: ${msg.error}`, no_number: "no WhatsApp number on file" }[msg.status];
    this.log(b.id, "Tracker", `💬 To ${b.recipientName} (${how}): ${text.replace(/\n+/g, " ")}`, "recipient");
  }

  // ---------- views ----------
  must(id) { const b = this.bookings.get(id); if (!b) throw new Error("Booking not found"); return b; }

  stage(b) {
    const CANCEL = { EXPIRED_REFUNDED: "Not fully paid in time · refunded", ABORTED_REFUNDED: "Cancelled · refunded", CANCELLED: "Cancelled · refunded" };
    if (CANCEL[b.status]) return { key: "cancelled", label: CANCEL[b.status] };
    if (b.status === "AWAITING_AUTHORISATION") return { key: "review", label: "Review & approve" };
    if (b.status === "POOLING") return { key: "pool", label: b.pool.phase === "REQUESTS" ? "Waiting for friends to reply" : "Collecting payments" };
    if (b.status === "NEEDS_REAPPROVAL") return { key: "attention", label: "Price or item changed. Needs your OK" };
    if (b.status === "DELIVERED") return { key: "delivered", label: "Delivered" };
    if (b.legs.some((l) => l.status === "PAYMENT_FAILED" || l.status === "NEEDS_ORGANISER_PAYMENT")) return { key: "attention", label: "Payment failed. Top up Swiggy Money" };
    const st = b.orders.map((o) => o.status);
    if (st.includes("ARRIVING")) return { key: "arriving", label: "Arriving now" };
    if (st.some((s) => s === "OUT_FOR_DELIVERY" || s === "PICKED_UP")) return { key: "onway", label: "On the way" };
    if (b.orders.length) return { key: "preparing", label: "Being prepared" };
    return { key: "scheduled", label: "Confirmed · scheduled" };
  }

  view(id) {
    const b = this.must(id);
    const nextDispatch = this.events.filter((e) => e.bookingId === id && e.type === "dispatch").map((e) => e.at).sort((x, y) => x - y)[0] ?? null;
    const revealPreview = b.pool ? revealText(b) : "";
    return { ...b, poolStatus: poolStatus(b.pool), stage: this.stage(b), nextDispatch, revealPreview, revealLink: b.recipientPhone ? waLink(b.recipientPhone, revealPreview) : null };
  }

  metrics() {
    const all = [...this.bookings.values()].filter((b) => b.status !== "QUOTING");
    const delivered = all.filter((b) => b.status === "DELIVERED");
    return { bookings: all.length, delivered: delivered.length, onTimePct: delivered.length ? Math.round((delivered.filter((b) => b.onTime).length / delivered.length) * 100) : null, mcpCalls: this.mcpLog.length };
  }

  snapshot() {
    return { now: this.now(), speed: this.clock.speed, nextEventAt: this.nextEventAt(), bookings: [...this.bookings.keys()].map((id) => this.view(id)),
      feed: this.feed.slice(-150), mcpLog: this.mcpLog.slice(-150), metrics: this.metrics() };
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
  if (name === "get_addresses") return `${d.addresses.length} addresses`;
  return "ok";
}
