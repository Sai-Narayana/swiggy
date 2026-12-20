// UI for Little Surprise, Big Smiles. Framework-free. Works against either:
//   • the Node app (REST → engine → real MCP client → Swiggy stub/staging), or
//   • the in-browser engine (standalone demo build).
const IST = 5.5 * 3600_000, MIN = 60_000, HOUR = 3_600_000;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const t = (ts) => new Date(ts + IST).toISOString().slice(11, 16);
const dt = (ts) => { const d = new Date(ts + IST); return `${d.toUTCString().slice(0, 11)} ${d.toISOString().slice(11, 16)}`; };
const rupee = (n) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const rel = (ms) => { const m = Math.round(ms / MIN); if (Math.abs(m) < 60) return `${m} min`; const h = Math.floor(Math.abs(m) / 60), r = Math.abs(m) % 60; return `${m < 0 ? "-" : ""}${h}h ${r}m`; };

const STATUS = {
  AWAITING_AUTHORISATION: ["warn", "Awaiting your approval"], POOLING: ["run", "Pooling"], CONFIRMED: ["ok", "Surprise confirmed"],
  PLANNED: ["ok", "Planned · live re-plans"], NEEDS_REAPPROVAL: ["bad", "Needs re-approval"], DELIVERED: ["ok", "Delivered"],
  EXPIRED_REFUNDED: ["bad", "Not funded · refunded"], ABORTED_REFUNDED: ["bad", "Aborted · refunded"], CANCELLED_BY_RECIPIENT: ["bad", "Declined · refunded"],
};
const pill = (s) => { const [c, l] = STATUS[s] || ["", s]; return `<span class="status ${c}">${esc(l)}</span>`; };

export function start(api) {
  const ui = { bookingId: null, proposal: null, tab: "feed", snap: null };
  $("#modeBadge").textContent = api.label;
  $("#modeBadge").classList.toggle("live", !api.standalone);

  // Default target: the next midnight IST that is >24h away.
  api.state().then((s) => {
    const now = s.now; let d = new Date(now + IST); d.setUTCHours(24, 0, 0, 0);
    let target = d.getTime() - IST; while (target < now + 24 * HOUR + 10 * MIN) target += 24 * HOUR;
    $("#target").value = new Date(target + IST).toISOString().slice(0, 16);
    $("#conciergeKind").textContent = s.concierge === "llm" ? "Concierge: Claude (tool use)" : "Concierge: deterministic agent";
  });

  // ---------- header ----------
  $("#speeds").addEventListener("click", async (e) => { const s = e.target.dataset.s; if (s) { await api.clock({ speed: Number(s) }); refresh(); } });
  $("#nextEv").addEventListener("click", async () => { await api.clock({ jump: "next" }); refresh(); });
  $("#tabs").addEventListener("click", (e) => { const tb = e.target.dataset.t; if (!tb) return; ui.tab = tb;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.t === tb));
    document.querySelectorAll("[data-p]").forEach((p) => p.classList.toggle("hidden", p.dataset.p !== tb)); });

  // ---------- step 1: concierge ----------
  $("#askBtn").addEventListener("click", async () => {
    $("#err1").innerHTML = ""; $("#askBtn").disabled = true; $("#askBtn").textContent = "Searching Swiggy…";
    try {
      ui.proposal = await api.propose({ occasion: $("#occasion").value, likes: $("#likes").value, budget: Number($("#budget").value), includeBakery: $("#bakery").checked });
      renderProposal();
    } catch (e) { $("#err1").innerHTML = `<div class="err-box">${esc(e.message)}</div>`; }
    $("#askBtn").disabled = false; $("#askBtn").textContent = "✨ Ask the Concierge again";
  });

  function renderProposal() {
    const p = ui.proposal; if (!p) return;
    const total = p.legs.flatMap((l) => l.items).reduce((s, i) => s + i.price * i.quantity, 0);
    $("#proposal").innerHTML = `
      <div class="consent" style="margin-top:14px"><b>${esc(p.agent)}</b>: ${esc(p.rationale)}</div>
      ${p.legs.map((l, li) => `<div class="leg"><div class="leg-h"><span>${l.server === "food" ? esc(l.restaurantName || "Swiggy Food") : "Instamart"}</span><span class="tag ${l.server}">${l.server}</span></div>
        <ul class="items">${l.items.map((i, ii) => `<li><span>${esc(i.name)} × ${i.quantity}</span><span>${rupee(i.price * i.quantity)}<button class="x" data-rm="${li}:${ii}" title="Remove">✕</button></span></li>`).join("")}</ul></div>`).join("")}
      <div class="row" style="justify-content:space-between"><span class="muted">Items ≈ ${rupee(total)} before fees</span><button class="btn" id="quoteBtn">Build carts & get exact quote →</button></div>`;
    $("#proposal").querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => {
      const [li, ii] = b.dataset.rm.split(":").map(Number); p.legs[li].items.splice(ii, 1); if (!p.legs[li].items.length) p.legs.splice(li, 1); renderProposal(); }));
    $("#quoteBtn").addEventListener("click", createBooking);
  }

  async function createBooking() {
    $("#err1").innerHTML = "";
    const friends = $("#friends").value.split(",").map((s) => s.trim()).filter(Boolean).map((s) => ({ name: s.replace(/\*$/, ""), isNewUser: s.endsWith("*") }));
    const target = Date.parse($("#target").value + ":00Z") - IST;
    try {
      const b = await api.create({ occasion: $("#occasion").value, recipientName: $("#recipient").value, dropPoint: { displayText: $("#drop").value, lat: 12.9716, lng: 77.5946 },
        target, legs: ui.proposal.legs, organiser: $("#organiser").value, friends, message: $("#message").value, tolerancePct: 5 });
      ui.bookingId = b.id; refresh();
      $("#step2").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) { $("#err1").innerHTML = `<div class="err-box">${esc(e.message)}</div>`; }
  }

  // ---------- drills ----------
  document.querySelectorAll("[data-drill]").forEach((b) => b.addEventListener("click", async () => {
    const bk = current(); const msg = $("#drillMsg");
    const cake = bk?.legs.find((l) => l.server === "instamart")?.items.find((i) => /cake/i.test(i.name)) || bk?.legs.find((l) => l.server === "instamart")?.items[0];
    try {
      const d = b.dataset.drill;
      if (d === "decline") { if (!bk) throw new Error("Create a booking first"); await api.decline(bk.id); msg.textContent = "Recipient declined."; }
      else if (d === "wallet") { await api.dev("balance", { balance: 50 }); msg.textContent = "Organiser's Swiggy Money set to ₹50. Dispatch will fail safely."; }
      else if (d === "reset") { await api.dev("balance", { balance: 3000 }); if (cake) { await api.dev("price-drift", { spinId: cake.spinId, delta: 0 }); await api.dev("stock-out", { spinId: cake.spinId, out: false }); } msg.textContent = "Levers reset (wallet ₹3,000)."; }
      else { if (!cake) throw new Error("Need an Instamart item in the current booking"); if (d === "price") { await api.dev("price-drift", { spinId: cake.spinId, delta: 300 }); msg.textContent = `${cake.name} is now ₹300 dearer. The Guard will catch it at the next re-plan or at dispatch.`; }
        else { await api.dev("stock-out", { spinId: cake.spinId, out: true }); msg.textContent = `${cake.name} is out of stock. The Guard will catch it.`; } }
      refresh();
    } catch (e) { msg.textContent = e.message; }
  }));

  // ---------- render loop ----------
  const current = () => ui.snap?.bookings.find((b) => b.id === ui.bookingId);

  async function refresh() {
    try { ui.snap = await api.state(); } catch { return; }
    const s = ui.snap;
    $("#clock").textContent = dt(s.now) + " IST";
    document.querySelectorAll("#speeds button").forEach((b) => b.classList.toggle("on", Number(b.dataset.s) === s.speed));
    $("#nextEv").title = s.nextEventAt ? `Next agent event at ${dt(s.nextEventAt)} (in ${rel(s.nextEventAt - s.now)})` : "No scheduled events";
    if (!ui.bookingId && s.bookings.length) ui.bookingId = s.bookings.at(-1).id;
    $("#bkList").innerHTML = s.bookings.length > 1 ? s.bookings.map((b) => `<button data-bk="${b.id}" class="${b.id === ui.bookingId ? "on" : ""}">${esc(b.recipientName)} · ${t(b.target)}</button>`).join("") : "";
    $("#bkList").querySelectorAll("[data-bk]").forEach((x) => x.addEventListener("click", () => { ui.bookingId = x.dataset.bk; refresh(); }));
    renderBooking(current(), s);
    renderSide(s);
  }

  function renderBooking(b, s) {
    for (const id of ["#step2", "#step3", "#step4"]) $(id).classList.toggle("hidden", !b);
    if (!b) return;
    const authorised = b.status !== "AWAITING_AUTHORISATION";
    $("#step1 .n").classList.add("done");
    $("#step2 .n").classList.toggle("done", authorised);
    // Step 2: quote + authorisation
    $("#quote").innerHTML = `
      ${b.legs.map((l) => { const p = l.plan.parts; const tot = l.plan.leadMin;
        const seg = (k, c, lab) => p[k] ? `<span style="flex:${p[k]};background:${c}" title="${lab} ${p[k]} min">${p[k] >= 3 ? `${lab} ${p[k]}m` : ""}</span>` : "";
        return `<div class="leg"><div class="leg-h"><span>${l.server === "food" ? esc(l.restaurantName || "Swiggy Food") : "Instamart · campus dark store"}</span><span class="tag ${l.server}">${l.server}</span></div>
        <ul class="items">${l.quoteLines.map((i) => `<li><span>${esc(i.name)} × ${i.quantity}</span><span>${rupee(i.total)}</span></li>`).join("")}</ul>
        <dl class="kv"><dt>Cart total (incl. fees)</dt><dd><b>${rupee(l.total)}</b> · approved ceiling ${rupee(l.auth.ceiling)} (+5%)</dd>
        <dt>Planner</dt><dd>place order at <b>${dt(l.plan.placeAt)}</b>, ${tot} min before ${t(b.target)}</dd></dl>
        <div class="lead">${seg("prep", "#c98a00", "prep")}${seg("pickupWait", "#a0a0a0", "pickup")}${seg("travelP85", "#2f6fde", "ride P85")}${seg("handover", "#1f9d55", "handover")}${seg("slack", "#888", "slack")}</div>
        ${l.status && l.status !== "QUOTED" ? `<div style="margin-top:8px">${legPill(l.status)}</div>` : ""}</div>`; }).join("")}
      <dl class="kv"><dt>Drop point</dt><dd>${esc(b.dropPoint.displayText)}</dd><dt>Deliver at</dt><dd><b>${dt(b.target)} IST</b> (window ${t(b.target - 10 * MIN)}–${t(b.target)})</dd>
      <dt>Total</dt><dd><b>${rupee(b.total)}</b> split ${b.pool.members.length} ways ≈ ${rupee(b.total / b.pool.members.length)} each</dd></dl>
      ${b.status === "AWAITING_AUTHORISATION" || b.status === "NEEDS_REAPPROVAL" ? `
        <div class="consent">${b.status === "NEEDS_REAPPROVAL" ? "<b>The cart changed since you approved.</b> Review the new items/total above. " : ""}
        By approving, you confirm these items, this total (up to the +5% ceiling) and this drop point. Your Swiggy Money pays at dispatch; the pool reimburses you after delivery.
        If anything changes before placement, nothing is ordered until you approve again.</div>
        <button class="btn" id="authBtn">${b.status === "NEEDS_REAPPROVAL" ? "Re-approve changed cart" : "Authorise surprise & open pool"}</button>` : `<p class="muted" style="margin:10px 0 0">Authorised ✓</p>`}`;
    $("#authBtn")?.addEventListener("click", async () => { await api.authorise(b.id); refresh(); });

    // Step 3: pool
    const ps = b.poolStatus;
    $("#step3").classList.toggle("hidden", !authorised);
    $("#step3 .n").classList.toggle("done", ps.funded);
    const deadline = b.target - 24 * HOUR;
    $("#pool").innerHTML = `
      <div class="row" style="justify-content:space-between"><b>${rupee(ps.paid)} of ${rupee(ps.due)} · ${ps.pct}%</b>${pill(b.status)}</div>
      <div class="progress"><div style="width:${ps.pct}%"></div></div>
      <div class="muted" style="font-size:12.5px">Funding deadline ${dt(deadline)} (${deadline > s.now ? "in " + rel(deadline - s.now) : "passed"}). Reminders at T−72h / T−36h / T−26h to unpaid friends only.</div>
      <div class="members">${b.pool.members.map((m) => `<div class="member ${m.paid ? "paid" : ""}"><div><b>${esc(m.name)}${m.organiser ? " (you)" : ""}${m.isNewUser ? " 🆕" : ""}</b><small>${rupee(m.share)}${m.coveredBy ? " · covered" : ""}${m.refunded ? " · refunded" : ""}</small></div>
        ${m.paid ? "✓" : (b.status === "POOLING" ? `<button class="btn sm" data-pay="${m.id}">Pay UPI</button>` : "")}</div>`).join("")}</div>
      ${b.status === "POOLING" ? `<div class="row" style="margin-top:10px"><button class="btn ghost sm" id="payAll">Everyone pays</button><button class="btn ghost sm" id="topup">I'll cover the rest</button></div>` : ""}`;
    $("#pool").querySelectorAll("[data-pay]").forEach((x) => x.addEventListener("click", async () => { await api.pay(b.id, x.dataset.pay); refresh(); }));
    $("#payAll")?.addEventListener("click", async () => { for (const m of b.pool.members) if (!m.paid) await api.pay(b.id, m.id); refresh(); });
    $("#topup")?.addEventListener("click", async () => { await api.topup(b.id); refresh(); });

    // Step 4: live timeline
    $("#step4").classList.toggle("hidden", !ps.funded && !/REFUNDED|DELIVERED|CANCELLED/.test(b.status));
    $("#step4 .n").classList.toggle("done", b.status === "DELIVERED");
    const steps = [
      { at: b.createdAt, label: "Booking quoted (carts built, ETAs read)" },
      ...b.legs.map((l) => ({ at: l.plan.placeAt, label: `Dispatch ${l.server} (SwiggyPay) — planned`, done: ["PLACED", "DELIVERED"].includes(l.status) })),
      { at: b.target - 180 * MIN, label: "Planner re-plan with live ETA (T−3h)" },
      { at: b.target - 60 * MIN, label: "Planner re-plan + Guard pre-check (T−60m)" },
      { at: b.target - 10 * MIN, label: "Recipient heads-up (ETA ≤ 10 min)", done: b.recipientNudged },
      { at: b.target, label: `🎂 Target: ${t(b.target)} at ${b.dropPoint.displayText}`, done: b.status === "DELIVERED" },
    ].sort((a, c) => a.at - c.at);
    const nowIdx = steps.findIndex((x) => x.at > s.now);
    $("#live").innerHTML = `
      <div class="row" style="justify-content:space-between">${pill(b.status)}<span class="muted">T${b.target > s.now ? "−" : "+"}${rel(Math.abs(b.target - s.now))}</span></div>
      ${b.orders.length ? b.orders.map((o) => `<div class="leg"><div class="leg-h"><span class="mono">${esc(o.orderId)}</span><span class="tag ${o.server}">${o.server}</span></div>
        <dl class="kv"><dt>Placed</dt><dd>${dt(o.placedAt)} · ${rupee(o.total || 0)} via Swiggy Money</dd><dt>Status</dt><dd><b>${esc(o.status || "PLACED")}</b>${o.etaMinutes != null && !o.deliveredAt ? ` · ETA ${o.etaMinutes} min` : ""}</dd>
        ${o.deliveredAt ? `<dt>Delivered</dt><dd>${dt(o.deliveredAt)} · <span class="status ${o.verdict.onTime ? "ok" : "bad"}">${esc(o.verdict.label)}</span></dd>` : ""}</dl></div>`).join("") : ""}
      <div class="timeline">${steps.map((x, i) => `<div class="tl ${x.done || x.at <= s.now ? "done" : ""} ${i === nowIdx ? "now" : ""}"><small>${dt(x.at)}</small><br>${esc(x.label)}</div>`).join("")}</div>
      ${b.settlement ? `<div class="consent">Settled: ${rupee(b.settlement.spentViaSwiggyPay)} paid to Swiggy via your Swiggy Money; escrow released ${rupee(b.settlement.organiserReimbursed)} back to you. Drop-point address deleted.</div>` : ""}`;
  }

  const legPill = (st) => `<span class="status ${st === "DELIVERED" || st === "PLACED" ? "ok" : /FAILED|NEEDS/.test(st) ? "bad" : "run"}">${esc(st.replaceAll("_", " ").toLowerCase())}</span>`;

  function renderSide(s) {
    const bid = ui.bookingId;
    const feed = s.feed.filter((f) => !bid || !f.bookingId || f.bookingId === bid).slice().reverse();
    $("#feed").innerHTML = feed.length ? feed.map((f) => `<div class="f ${esc(f.agent)}"><span class="who">${esc(f.agent)}</span><small>${dt(f.at)}${f.to ? " → " + f.to : ""}</small><div>${esc(f.text)}</div></div>`).join("") : `<p class="muted">Agent decisions will appear here.</p>`;
    const log = s.mcpLog.filter((l) => !bid || !l.bookingId || l.bookingId === bid).slice().reverse();
    $("#mcp").innerHTML = log.map((l) => `<div><span class="t">${t(l.at)}</span><span class="srv ${l.server}">${l.server === "instamart" ? "im" : "food"}</span>
      <details><summary><b>${esc(l.name)}</b> <span class="${l.ok ? "" : "err"}">${esc(l.summary || "")}</span></summary><pre>${esc(JSON.stringify(l.args, null, 1))}</pre></details></div>`).join("") || `<p class="muted">No calls yet.</p>`;
    const toR = feed.filter((f) => f.to === "recipient"), toO = feed.filter((f) => f.to === "organiser" || f.to === "friends");
    if (toR.length) $("#phoneR").innerHTML = toR.map((f) => `<div class="notif"><b>SWIGGY · ${t(f.at)}</b>${esc(f.text.replace(/^📲 To [^:]+: /, ""))}<div class="row" style="margin-top:6px"><button class="btn sm ghost" disabled>Decline delivery</button></div></div>`).join("");
    $("#phoneO").innerHTML = toO.map((f) => `<div class="notif"><b>${f.to === "friends" ? "TO FRIENDS" : "TO YOU"} · ${t(f.at)}</b>${esc(f.text)}</div>`).join("") || `<p class="muted" style="text-align:center;font-size:12px">Organiser alerts appear here.</p>`;
    const m = s.metrics;
    const card = (v, l, tgt) => `<div class="metric"><div class="v">${v ?? "—"}</div><div class="l">${l}</div>${tgt ? `<div class="t">target ${tgt}</div>` : ""}</div>`;
    $("#metrics").innerHTML = card(m.bookings, "Bookings") + card(m.poolCompletionPct != null ? m.poolCompletionPct + "%" : null, "Pool completion", "≥60%") + card(m.onTimePct != null ? m.onTimePct + "%" : null, "On-time (−10…+2 min)", "≥85–90%")
      + card(m.refunded, "Refunded / cancelled") + card(m.newUserSharePct != null ? m.newUserSharePct + "%" : null, "New users among friends") + card(m.mcpCalls, "Swiggy MCP calls");
  }

  $("#how").innerHTML = WORKFLOW_HTML;
  refresh();
  setInterval(refresh, 700);
}

const WORKFLOW_HTML = `<div class="flow">
  ${[
    ["🧠", "1 · Concierge agent", "Turns the brief into a bundle using read-only tools: <code>search_products</code>, <code>search_restaurants</code>, <code>search_menu</code>. Claude when an API key is set; every ID it returns is checked against real tool results."],
    ["🧾", "2 · Quote", "<code>create_address</code> for the drop point → <code>update_cart</code>/<code>get_cart</code> (and <code>update_food_cart</code>/<code>get_food_cart</code>) → exact totals + ETA. Food over ₹1,000 cap is rejected."],
    ["✍️", "3 · Surprise Authorisation", "Organiser sees items, total, drop point and approves once. We store a SHA-256 of cart lines + address and a +5% ceiling."],
    ["👥", "4 · Pool agent", "Shares, UPI contributions into escrow (simulated), reminders T−72/36/26h, hard stop T−24h → confirm or auto-refund."],
    ["🗺️", "5 · Planner agent", "place-at = target − (handover + ride P85 + prep + pickup wait + slack), traffic at departure. Re-plans at T−3h and T−60m from live cart ETAs. Two orders get their own place-at times so they arrive together."],
    ["🛡️", "6 · Guard agent", "At T−60m and at dispatch, rebuilds the cart; if the hash differs or total > ceiling, nothing is placed and the organiser must re-approve (cutoff T−20m → refund)."],
    ["🚀", "7 · Dispatcher (deterministic code)", "<code>get_payment_options</code> → <code>checkout</code> / <code>place_food_order</code> with <code>paymentMethod: \"SwiggyPay\"</code> (inline debit, no polling). On ambiguous failure: <code>get_orders</code>/<code>get_food_orders</code> first, never blind retry."],
    ["📍", "8 · Tracker agent", "<code>track_order</code>/<code>track_food_order</code> every 2 min → recipient heads-up at ETA ≤ 10 min → on-time verdict → <code>delete_address</code> → escrow reimburses organiser."],
  ].map(([i, b, s]) => `<div class="st"><div class="i">${i}</div><div><b>${b}</b><span>${s}</span></div></div>`).join("")}
  <p class="muted" style="font-size:12px">LLMs suggest; code decides. The model never touches carts, payment or placement.</p></div>`;
