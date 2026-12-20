// UI for Little Surprise, Big Smiles (Swiggy-portal style). Framework-free.
// Works against the Node app (REST → engine → real MCP client) or the in-browser engine (standalone demo).
const IST = 5.5 * 3600_000, MIN = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rupee = (n) => `₹${Math.round(n || 0).toLocaleString("en-IN")}`;
const ist = (ts) => new Date(ts + IST);
const clock12 = (ts) => { const d = ist(ts); let h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, "0"); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${h}:${m} ${ap}`; };
const dayName = (ts) => { const d = ist(ts); return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]}, ${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`; };
const when = (ts) => `${clock12(ts)}, ${dayName(ts)}`;
const dur = (ms) => { ms = Math.max(0, ms); const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / MIN); return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m} min`; };
const COLORS = ["#fc8019", "#1ba672", "#3d6fdb", "#8e44ad", "#e23744", "#db7c00", "#0f9dae", "#c2185b"];
const colorOf = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (n) => String(n).split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const av = (name, cls = "") => `<span class="av ${cls}" style="background:${colorOf(name)}">${esc(initials(name))}</span>`;
const TIMES = [["00:00", "12:00 AM (midnight)"], ["06:00", "6:00 AM"], ["08:00", "8:00 AM"], ["12:00", "12:00 PM"], ["17:00", "5:00 PM"], ["19:00", "7:00 PM"], ["21:00", "9:00 PM"], ["23:00", "11:00 PM"]];

export function start(api) {
  const S = {
    view: "plan", cat: null, snap: null, bookingId: null, err: "", busy: false, step: 1,
    plan: { recipientId: null, otherName: "", phone: "", occasion: "birthday", date: null, time: "00:00", dropId: null, interests: [], budget: 1500, tol: 10, message: "", mode: "split", friends: [] },
    bundle: null, priced: null, pricing: false, drawer: "feed", drawerOpen: false,
  };
  const P = S.plan;

  // ---------- helpers ----------
  const recipient = () => S.cat.RECIPIENTS.find((r) => r.id === P.recipientId);
  const recipientName = () => (P.recipientId === "other" ? P.otherName.trim() : recipient()?.short) || "";
  const drop = () => S.cat.DROP_POINTS.find((d) => d.id === P.dropId);
  const occasion = () => S.cat.OCCASIONS.find((o) => o.id === P.occasion);
  const target = () => { const [y, m, d] = P.date.split("-").map(Number); const [hh, mm] = P.time.split(":").map(Number); return Date.UTC(y, m - 1, d, hh, mm) - IST; };
  const booking = () => S.snap?.bookings.find((b) => b.id === S.bookingId);
  const now = () => S.snap?.now ?? Date.now();
  const allItems = () => (S.bundle?.legs || []).flatMap((l) => l.items.map((i) => ({ ...i, server: l.server })));
  const setErr = (e) => { S.err = e ? e.message || String(e) : ""; };

  function dateOptions() {
    const base = ist(now()); base.setUTCHours(0, 0, 0, 0);
    return Array.from({ length: 8 }, (_, i) => { const t = base.getTime() + i * DAY; const d = new Date(t); return { v: d.toISOString().slice(0, 10), label: i === 0 ? "Today" : i === 1 ? `Tomorrow, ${dayName(t - IST).split(", ")[1]}` : dayName(t - IST) }; });
  }
  function defaultDate() { // earliest midnight that is ≥24h away
    for (const o of dateOptions()) { P.date = o.v; if (target() >= now() + DAY + 10 * MIN) return; }
  }

  // ---------- boot ----------
  Promise.all([api.catalog(), api.state()]).then(([cat, snap]) => {
    S.cat = cat; S.snap = snap;
    $("#meAv").textContent = initials(cat.ORGANISER.name); $("#meAv").style.background = colorOf(cat.ORGANISER.name);
    pickRecipient(cat.RECIPIENTS[0].id, false);
    defaultDate();
    render(); poll();
  });

  function pickRecipient(id, rerender = true) {
    P.recipientId = id;
    const r = recipient();
    P.phone = r?.phone || "";
    if (r) { P.interests = [...r.interests]; P.dropId = r.dropId; P.message = `Happy ${P.occasion === "birthday" ? "birthday" : "day"}, ${r.short}! 💛`; }
    S.bundle = null; S.priced = null;
    if (rerender) render();
  }

  async function rebundle() {
    S.pricing = true; setErr(); renderPlanParts();
    try {
      S.bundle = await api.bundle({ occasion: P.occasion, interests: P.interests, budget: P.budget, tolerancePct: P.tol, target: target() });
      S.priced = S.bundle.priced?.ok ? S.bundle.priced : null;
      if (S.bundle.priced && !S.bundle.priced.ok) setErr(S.bundle.priced.error);
    } catch (e) { setErr(e); }
    S.pricing = false; renderPlanParts();
  }

  let repriceTimer;
  function reprice() {
    clearTimeout(repriceTimer);
    S.pricing = true; renderCart();
    repriceTimer = setTimeout(async () => {
      try { const r = await api.price(S.bundle.legs.filter((l) => l.items.length)); S.priced = r.ok ? r : null; setErr(r.ok ? "" : r.error); }
      catch (e) { setErr(e); }
      S.pricing = false; renderPlanParts();
    }, 250);
  }

  // ---------- routing ----------
  $$("[data-nav]").forEach((b) => b.addEventListener("click", () => go(b.dataset.nav)));
  $("#home").addEventListener("click", () => go("plan"));
  function go(view, id) {
    S.view = view; if (id) S.bookingId = id;
    if (view === "plan" && !id) { S.step = Math.min(S.step, 3); }
    $$("[data-nav]").forEach((b) => b.classList.toggle("on", b.dataset.nav === (view === "track" ? "history" : view)));
    render(); window.scrollTo({ top: 0 });
  }
  function render() {
    if (!S.cat) return;
    $("#dropTop").textContent = drop()?.label || "Choose a spot";
    if (S.view === "plan") renderPlan();
    else if (S.view === "track") renderTrack();
    else renderHistory();
    renderDrawer();
  }

  // ======================= PLAN =======================
  function renderPlan() {
    $("#app").innerHTML = `
      <h1>Plan a surprise</h1>
      <p class="lede">Pick who it's for and what they love. We'll choose the gifts, split the cost with friends, and time the delivery to the minute.</p>
      <div class="checkout"><div id="steps"></div><aside class="cart" id="cart"></aside></div>`;
    renderPlanParts();
  }
  function renderPlanParts() {
    if (S.view !== "plan" || !$("#steps")) return;
    $("#steps").innerHTML = stepWho() + stepGifts() + stepPay();
    bindPlan();
    renderCart();
  }

  const stepCls = (n) => `step ${S.step === n ? "active" : S.step > n ? "done collapsed" : "locked"}`;

  function stepWho() {
    const r = recipient(); const o = occasion(); const d = drop();
    const valid = target() >= now() + DAY + 5 * MIN;
    return `<section class="${stepCls(1)}" id="s1">
      <div class="step-h"><div><h2>Who's the surprise for?</h2>${S.step > 1 ? `<div class="sum">${esc(recipientName())} · ${esc(o.label)} · ${esc(when(target()))} · ${esc(d?.label)}</div>` : ""}</div>${S.step > 1 ? `<button class="link" data-goto="1">Change</button>` : ""}</div>
      <div class="step-b">
        <div class="field"><div class="people">
          ${S.cat.RECIPIENTS.map((p) => `<button class="person ${P.recipientId === p.id ? "on" : ""}" data-rec="${p.id}">${av(p.name)}<b>${esc(p.name)}</b><small>${esc(p.note)}</small><span class="em" aria-hidden="true">${p.interests.map((i) => S.cat.INTERESTS.find((x) => x.id === i)?.img || "").join("")}</span></button>`).join("")}
          <button class="person ${P.recipientId === "other" ? "on" : ""}" data-rec="other"><span class="av" style="background:#93959f">+</span><b>Someone else</b><small>Type a name, pick interests next</small></button>
        </div>
        ${P.recipientId === "other" ? `<div style="margin-top:12px"><input type="text" id="otherName" placeholder="Their name" value="${esc(P.otherName)}" /></div>` : ""}</div>
        <div class="field"><span class="flabel">Their WhatsApp number</span><input type="text" id="phone" inputmode="tel" autocomplete="off" placeholder="+91 98765 43210" value="${esc(P.phone)}" />
          <div class="help">As soon as the order goes to Swiggy, they get a WhatsApp message saying who planned the surprise, who chipped in, and where and when it arrives.</div></div>
        <div class="field"><span class="flabel">Occasion</span><div class="chips">${S.cat.OCCASIONS.map((x) => `<button class="chip ${P.occasion === x.id ? "on" : ""}" data-occ="${x.id}">${x.img} ${esc(x.label)}</button>`).join("")}</div></div>
        <div class="field"><span class="flabel">Deliver exactly at</span>
          <div class="row2"><select id="date" aria-label="Date">${dateOptions().map((o) => `<option value="${o.v}" ${o.v === P.date ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>
          <select id="time" aria-label="Time">${TIMES.map(([v, l]) => `<option value="${v}" ${v === P.time ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="help">${valid ? `Friends have ${dur(target() - DAY - now())} to reply and pay. The order goes to Swiggy about 30 minutes before.` : `<span style="color:var(--red)">Pick a time at least 24 hours from now so friends have time to reply.</span>`}</div></div>
        <div class="field"><span class="flabel">Drop point</span><div class="addrs">
          ${S.cat.DROP_POINTS.map((x) => `<button class="addr ${P.dropId === x.id ? "on" : ""}" data-drop="${x.id}"><span aria-hidden="true">📍</span><b>${esc(x.label)}</b><small>${esc(x.hint)}</small></button>`).join("")}
        </div><div class="help">Gates and receptions only, never room numbers. The address is deleted after delivery.</div></div>
        <button class="btn" data-next="2" ${!valid || !recipientName() ? "disabled" : ""}>Continue</button>
      </div></section>`;
  }

  function stepGifts() {
    const items = allItems();
    return `<section class="${stepCls(2)}" id="s2">
      <div class="step-h"><div><h2>What do they love?</h2>${S.step > 2 && S.priced ? `<div class="sum">${items.length} items · ${rupee(S.priced.total)}</div>` : ""}</div>${S.step > 2 ? `<button class="link" data-goto="2">Change</button>` : ""}</div>
      <div class="step-b">
        <div class="field"><span class="flabel">Interests</span><div class="chips">${S.cat.INTERESTS.map((x) => `<button class="chip ${P.interests.includes(x.id) ? "on" : ""}" data-int="${x.id}">${x.img} ${esc(x.label)}</button>`).join("")}</div></div>
        <div class="field"><span class="flabel">Budget</span>
          <div class="budget"><input type="range" id="budget" min="500" max="4000" step="50" value="${P.budget}" aria-label="Budget" /><output id="budgetOut">${rupee(P.budget)}</output></div>
          <div class="row2" style="align-items:center;margin-top:6px"><div class="help" style="margin:0">Price can land within</div><div class="seg" role="group" aria-label="Tolerance">${[5, 10, 15].map((t) => `<button data-tol="${t}" class="${P.tol === t ? "on" : ""}">±${t}%</button>`).join("")}</div></div></div>
        <div id="picks">${picksHtml()}</div>
        <div class="field" style="margin-top:20px"><span class="flabel">Card and cake message</span><textarea id="message" maxlength="80">${esc(P.message)}</textarea></div>
        ${S.priced && S.priced.total > S.bundle.range.hi ? `<div class="err">${rupee(S.priced.total - S.bundle.range.hi)} over your ±${P.tol}% range. Remove an item or raise the budget to continue.</div>` : ""}
        <button class="btn" data-next="3" ${!items.length || !S.priced || S.pricing || S.priced.total > S.bundle.range.hi ? "disabled" : ""} style="margin-top:12px">Continue</button>
      </div></section>`;
  }

  function picksHtml() {
    if (!S.bundle) return `<div class="working">${S.pricing ? "Picking gifts from Instamart and nearby restaurants…" : "Choose interests to see picks."}</div>`;
    const leg = (l, li) => `<div class="store"><div class="store-h"><span class="logo-s">${l.server === "food" ? "🍽️" : "🛒"}</span><div><b>${l.server === "food" ? esc(l.restaurantName || "Restaurant") : "Instamart"}</b><small>${l.server === "food" ? "Swiggy Food · open at delivery time" : "Delivered in ~15 min from the campus store"}</small></div></div>
      ${l.items.map((i, ii) => `<div class="item"><div class="img" aria-hidden="true">${i.img || "🎁"}</div><div><div class="nm">${esc(i.name)}</div><div class="why">${esc((i.why || []).join(" · "))}</div><div class="pr">${rupee(i.price)}</div></div>
        <div class="qty"><button data-q="${li}:${ii}:-1" aria-label="Remove one">−</button><span>${i.quantity}</span><button data-q="${li}:${ii}:1" aria-label="Add one">+</button></div></div>`).join("")}</div>`;
    const spares = (S.bundle.spares || []).filter((s) => !allItems().some((i) => i.spinId === s.spinId)).slice(0, 6);
    return `${S.bundle.legs.map(leg).join("")}
      ${spares.length ? `<div class="add-more">${spares.map((s, k) => `<button class="add-btn" data-spare="${k}"><span aria-hidden="true">${s.img || "🎁"}</span>${esc(s.name)} · ${rupee(s.price)} <em>ADD</em></button>`).join("")}</div>` : ""}
      ${S.bundle.changes?.length ? `<div class="note">Adjusted to fit your budget: ${esc(S.bundle.changes.join("; "))}.</div>` : ""}`;
  }

  function stepPay() {
    const friends = S.cat.FRIENDS;
    const n = P.mode === "split" ? P.friends.length + 1 : 1;
    const each = S.priced ? Math.ceil(S.priced.total / n) : null;
    return `<section class="${stepCls(3)}" id="s3">
      <div class="step-h"><div><h2>Who's chipping in?</h2></div></div>
      <div class="step-b">
        <div class="modes">
          <button class="mode ${P.mode === "split" ? "on" : ""}" data-mode="split"><b>Split with friends</b><small>They get a request and can accept or decline. Joining is optional.</small></button>
          <button class="mode ${P.mode === "solo" ? "on" : ""}" data-mode="solo"><b>I'll pay for it</b><small>No requests. You pay the full amount.</small></button>
        </div>
        ${P.mode === "split" ? `<div class="field"><span class="flabel">Send requests to</span><div class="chips">${friends.map((f) => `<button class="chip friend-chip ${P.friends.includes(f.id) ? "on" : ""}" data-fr="${f.id}">${av(f.name)}${esc(f.short)}${f.newUser ? ` <span class="new">new to Swiggy</span>` : ""}</button>`).join("")}</div>
          <div class="help">${P.friends.length ? `About ${rupee(each)} each if all ${P.friends.length} accept. If someone declines, the rest is re-split. You can also pay it all yourself at any time.` : "Pick at least one friend, or choose “I'll pay for it”."}</div></div>` : ""}
        ${S.err && S.step === 3 ? `<div class="err">${esc(S.err)}</div>` : ""}
      </div></section>`;
  }

  function bindPlan() {
    const root = $("#steps");
    root.querySelectorAll("[data-rec]").forEach((b) => b.addEventListener("click", () => pickRecipient(b.dataset.rec)));
    $("#otherName")?.addEventListener("change", (e) => { P.otherName = e.target.value; renderPlanParts(); });
    $("#phone")?.addEventListener("change", (e) => { P.phone = e.target.value.trim(); });
    root.querySelectorAll("[data-occ]").forEach((b) => b.addEventListener("click", () => { P.occasion = b.dataset.occ; S.bundle = null; renderPlanParts(); }));
    $("#date")?.addEventListener("change", (e) => { P.date = e.target.value; renderPlanParts(); });
    $("#time")?.addEventListener("change", (e) => { P.time = e.target.value; S.bundle = null; renderPlanParts(); });
    root.querySelectorAll("[data-drop]").forEach((b) => b.addEventListener("click", () => { P.dropId = b.dataset.drop; render(); }));
    root.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => { S.step = Number(b.dataset.goto); renderPlanParts(); }));
    root.querySelectorAll("[data-next]").forEach((b) => b.addEventListener("click", () => {
      S.step = Number(b.dataset.next);
      if (S.step === 2 && !S.bundle) rebundle(); else renderPlanParts();
      $(`#s${S.step}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    root.querySelectorAll("[data-int]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.int; P.interests = P.interests.includes(id) ? P.interests.filter((x) => x !== id) : [...P.interests, id]; rebundle();
    }));
    const bud = $("#budget");
    bud?.addEventListener("input", () => { P.budget = Number(bud.value); $("#budgetOut").textContent = rupee(P.budget); });
    bud?.addEventListener("change", rebundle);
    root.querySelectorAll("[data-tol]").forEach((b) => b.addEventListener("click", () => { P.tol = Number(b.dataset.tol); rebundle(); }));
    root.querySelectorAll("[data-q]").forEach((b) => b.addEventListener("click", () => {
      const [li, ii, d] = b.dataset.q.split(":").map(Number);
      const it = S.bundle.legs[li].items[ii]; it.quantity += d;
      if (it.quantity <= 0) S.bundle.legs[li].items.splice(ii, 1);
      S.bundle.legs = S.bundle.legs.filter((l) => l.items.length);
      $("#picks").innerHTML = picksHtml(); bindPlan(); reprice();
    }));
    root.querySelectorAll("[data-spare]").forEach((b) => b.addEventListener("click", () => {
      const spares = (S.bundle.spares || []).filter((s) => !allItems().some((i) => i.spinId === s.spinId));
      const s = spares[Number(b.dataset.spare)];
      let im = S.bundle.legs.find((l) => l.server === "instamart");
      if (!im) { im = { server: "instamart", items: [] }; S.bundle.legs.unshift(im); }
      im.items.push({ spinId: s.spinId, skuId: s.skuId, productId: s.productId, name: `${s.name} (${s.label})`, img: s.img, price: s.price, quantity: 1, why: s.why, score: s.score });
      renderPlanParts(); reprice();
    }));
    $("#message")?.addEventListener("change", (e) => { P.message = e.target.value; });
    root.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { P.mode = b.dataset.mode; renderPlanParts(); }));
    root.querySelectorAll("[data-fr]").forEach((b) => b.addEventListener("click", () => { const id = b.dataset.fr; P.friends = P.friends.includes(id) ? P.friends.filter((x) => x !== id) : [...P.friends, id]; renderPlanParts(); }));
  }

  function renderCart() {
    const c = $("#cart"); if (!c) return;
    const name = recipientName() || "your friend";
    const head = `<div class="cart-h">${av(recipient()?.name || name)}<div><b>Surprise for ${esc(name)}</b><small>${esc(occasion().label)} · ${esc(when(target()))}</small></div></div>`;
    if (!S.bundle) { c.innerHTML = head + `<div class="cart-empty"><div class="big" aria-hidden="true">🛍️</div>${S.pricing ? "Picking gifts…" : "Your picks will appear here."}</div>`; return; }
    const pr = S.priced, rg = S.bundle.range;
    const fees = { items: 0, delivery: 0, other: 0 };
    (pr?.legs || []).forEach((l) => { fees.items += l.fees.items; fees.delivery += l.fees.delivery; fees.other += (l.fees.handling || 0) + (l.fees.taxes || 0); });
    const total = pr?.total ?? 0;
    const lo = rg.lo * 0.75, hi = rg.hi * 1.2, pct = (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
    const inRange = pr && total >= rg.lo && total <= rg.hi;
    const people = P.mode === "split" ? [S.cat.ORGANISER, ...S.cat.FRIENDS.filter((f) => P.friends.includes(f.id))] : [S.cat.ORGANISER];
    const canReview = S.step >= 3 && pr && total <= rg.hi && (P.mode === "solo" || P.friends.length) && !S.pricing && !S.busy;
    c.innerHTML = head + `
      <div class="cart-b">${(S.bundle.legs || []).map((l) => `<div class="cart-store">${l.server === "food" ? esc(l.restaurantName) : "Instamart"}</div>
        ${l.items.map((i) => `<div class="cart-line"><span>${esc(i.name)} × ${i.quantity}</span><span>${rupee(i.price * i.quantity)}</span></div>`).join("")}`).join("")}</div>
      <div class="bill"><h4>Bill details</h4>
        <div class="l"><span>Item total</span><span>${rupee(fees.items)}</span></div>
        <div class="l"><span>Delivery fee${(pr?.legs.length || 1) > 1 ? " (2 orders)" : ""}</span><span>${fees.delivery ? rupee(fees.delivery) : "FREE"}</span></div>
        <div class="l"><span>Handling & taxes</span><span>${rupee(fees.other)}</span></div></div>
      <div class="topay"><span>To pay</span><span>${S.pricing ? "…" : rupee(total)}</span></div>
      <div class="meter"><div class="meter-bar"><div class="meter-band" style="left:${pct(rg.lo)}%;right:${100 - pct(rg.hi)}%"></div><div class="meter-dot ${inRange ? "" : "over"}" style="left:${pct(total)}%"></div></div>
        <div class="meter-t"><span>${rupee(rg.lo)}</span><span>budget ${rupee(rg.budget)} ±${rg.tolerancePct}%</span><span>${rupee(rg.hi)}</span></div>
        <div class="meter-s ${inRange ? "ok" : "bad"}">${S.pricing ? "Repricing with live Swiggy carts…" : inRange ? "Within your budget range" : total > rg.hi ? `${rupee(total - rg.hi)} over your range. Remove an item` : `${rupee(rg.lo - total)} under. Add something?`}</div></div>
      <div class="split"><b style="font-size:14px">${P.mode === "split" ? "Split" : "You pay"}</b><div class="faces">${people.map((p) => av(p.name)).join("")}</div>
        <small>${P.mode === "split" ? (P.friends.length ? `${rupee(Math.ceil(total / people.length))} each if everyone joins` : "Add friends in the next step") : `${rupee(total)} from you`}</small></div>
      <div class="cart-cta"><button class="btn" id="reviewBtn" ${canReview ? "" : "disabled"}>${S.busy ? "Building your order…" : "Review & approve"}</button></div>`;
    $("#reviewBtn")?.addEventListener("click", createBooking);
  }

  async function createBooking() {
    S.busy = true; setErr(); renderCart();
    try {
      const b = await api.create({ occasion: occasion().label.toLowerCase(), recipientName: recipientName(), recipientPhone: P.phone || null, dropPoint: drop(), target: target(),
        legs: S.bundle.legs, organiser: S.cat.ORGANISER, friends: P.mode === "split" ? S.cat.FRIENDS.filter((f) => P.friends.includes(f.id)) : [],
        poolMode: P.mode, budget: P.budget, tolerancePct: P.tol, message: P.message });
      S.busy = false; S.snap = await api.state(); go("track", b.id);
    } catch (e) { S.busy = false; setErr(e); S.step = 3; renderPlanParts(); }
  }

  // ======================= TRACK =======================
  function renderTrack() {
    const b = booking();
    if (!b) { $("#app").innerHTML = `<div class="track"><div class="hero"><p class="status">Surprise not found</p></div></div>`; return; }
    const split = b.pool.mode === "split";
    const stg = b.stage.key;
    const steps = split ? ["Friends reply", "Payments", "Confirmed", "Preparing", "On the way", "Delivered"] : ["Approve & pay", "Confirmed", "Preparing", "On the way", "Delivered"];
    const off = split ? 0 : -1;
    const idx = { review: 0, pool: b.pool.phase === "REQUESTS" ? 0 : 1 + off, scheduled: 2 + off, attention: 2 + off, preparing: 3 + off, onway: 4 + off, arriving: 4 + off, delivered: 6 + off, cancelled: -1 }[stg] ?? 0;
    const stopAt = stg === "cancelled" ? (b.orders.length ? 3 + off : split && b.pool.phase === "REQUESTS" ? 0 : 1 + off) : -1;
    const d = b.dropPoint.label || b.dropPoint.displayText;
    const ps = b.poolStatus;
    const etaMin = Math.max(0, ...b.orders.filter((o) => !o.deliveredAt).map((o) => o.etaMinutes ?? 0));
    const lastDelivered = Math.max(0, ...b.orders.map((o) => o.deliveredAt || 0));
    const headline = {
      review: "Review your surprise", pool: b.pool.phase === "REQUESTS" ? "Waiting for friends to reply" : "Collecting payments", scheduled: "Surprise confirmed",
      preparing: "Your surprise is being prepared", onway: `On the way to ${d}`, arriving: "Arriving now", delivered: b.onTime ? "Delivered, right on time" : "Delivered", attention: b.stage.label, cancelled: b.stage.label,
    }[stg];
    const meta = {
      review: `Check the items and total, then approve.`,
      pool: b.pool.phase === "REQUESTS" ? `${ps.accepted + ps.declined} of ${ps.invitedCount} replied · ${ps.accepted} in, ${ps.declined} out` : `${rupee(ps.paid)} of ${rupee(ps.due)} paid`,
      scheduled: b.nextDispatch ? `We'll send the order to Swiggy at ${clock12(b.nextDispatch)} so it reaches ${d} by ${clock12(b.target)}.` : `Delivering to ${d} at ${clock12(b.target)}.`,
      preparing: `Being packed for ${b.recipientName}. Delivery by ${clock12(b.target)}.`, onway: `For ${b.recipientName} · due ${clock12(b.target)}`, arriving: `${b.recipientName} knows it's coming to ${d}.`,
      delivered: `Delivered to ${d} for ${b.recipientName}.`, attention: "Nothing has been ordered yet.", cancelled: "No Swiggy order was placed.",
    }[stg];
    const etaBlock = stg === "delivered" ? `<b>${clock12(lastDelivered)}</b><span>${dur(Math.abs(b.target - lastDelivered))} ${lastDelivered <= b.target ? "before" : "after"} ${clock12(b.target)}</span>`
      : ["onway", "arriving", "preparing"].includes(stg) ? `<b>${etaMin} min</b><span>to ${esc(d)}</span>`
      : stg === "cancelled" ? "" : `<b>${dur(b.target - now())}</b><span>until ${esc(when(b.target))}</span>`;

    $("#app").innerHTML = `<div class="track">
      <div class="hero">
        <p class="status ${stg}">${esc(headline)}</p><p class="meta">${esc(meta)}</p>
        ${etaBlock ? `<div class="eta">${etaBlock}</div>` : ""}
        <div class="stepper" style="--n:${steps.length}">${steps.map((s, i) => `<div class="stp ${stopAt === i ? "stop" : i < idx || stg === "delivered" ? "done" : i === idx && stopAt < 0 ? "now" : ""}">${esc(s)}</div>`).join("")}</div>
      </div>
      ${alerts(b)}
      ${b.status === "AWAITING_AUTHORISATION" ? reviewPanel(b) : ""}
      ${b.status === "POOLING" ? poolPanel(b) : ""}
      ${ordersPanel(b)}
      ${whatsappPanel(b)}
      ${detailsPanel(b)}
    </div>`;
    bindTrack(b);
  }

  function alerts(b) {
    if (b.status === "NEEDS_REAPPROVAL") {
      const l = b.legs.find((x) => x.auth && x.total);
      return `<div class="alert red"><b>A price or item changed after you approved</b>The ${b.legs.length > 1 ? "orders now total" : "order now totals"} ${rupee(b.legs.reduce((s, x) => s + x.total, 0))}. Nothing is ordered until you approve. If you don't respond by ${clock12(b.target - 20 * MIN)}, everyone is refunded.<br><button class="btn" data-act="approve">Approve new total</button></div>`;
    }
    if (b.legs.some((l) => l.status === "PAYMENT_FAILED" || l.status === "NEEDS_ORGANISER_PAYMENT")) return `<div class="alert red"><b>Swiggy Money payment failed</b>Your Swiggy Money balance didn't cover the order, so nothing was charged. Top up in the Swiggy app, or pay with UPI there.</div>`;
    if (b.status === "DELIVERED" && b.settlement) return `<div class="alert green"><b>All settled</b>${b.pool.mode === "split" ? `${rupee(b.settlement.organiserReimbursed)} from friends has been released to you. ` : ""}The drop-point address has been deleted.</div>`;
    return "";
  }

  function reviewPanel(b) {
    const ceiling = b.legs.reduce((s, l) => s + l.auth.ceiling, 0);
    return `<div class="panel"><h3>Review & approve</h3><p class="sub">Exact totals from Swiggy carts. Approve once. If anything changes before ordering, we'll ask again.</p>
      <dl class="kv"><dt>Total</dt><dd><b>${rupee(b.total)}</b> · can move up to ${rupee(ceiling)} (±${b.tolerancePct}%) without asking again</dd>
      <dt>Delivery</dt><dd>${esc(when(b.target))} at ${esc(b.dropPoint.label)}</dd>
      <dt>Payment</dt><dd>${b.pool.mode === "split" ? `Requests go to ${b.pool.members.length - 1} friend(s). Your Swiggy Money pays Swiggy; friends' payments come back to you after delivery.` : "You pay the full amount. Your Swiggy Money pays Swiggy at ordering time."}</dd></dl>
      <div class="actions"><button class="btn green" data-act="authorise">${b.pool.mode === "split" ? "Approve & send requests" : `Approve & pay ${rupee(b.total)}`}</button><button class="btn line" data-act="cancel">Cancel</button></div></div>`;
  }

  function poolPanel(b) {
    const ps = b.poolStatus; const org = b.pool.members[0];
    if (b.pool.mode === "solo") return `<div class="panel"><h3>Payment</h3><p class="sub">Pay to lock the surprise. Due by ${esc(when(b.target - DAY))}.</p><button class="btn green" data-act="pay" data-m="org">Pay ${rupee(b.total)}</button></div>`;
    const req = b.pool.phase === "REQUESTS";
    const pill = (m) => m.paid ? `<span class="pill paid">Paid ${rupee(m.share)}</span>` : m.status === "accepted" ? `<span class="pill ok">${req ? "Accepted" : `Owes ${rupee(m.share)}`}</span>` : m.status === "declined" ? `<span class="pill no">Declined</span>` : m.status === "withdrawn" ? `<span class="pill no">Not needed</span>` : `<span class="pill wait">Request sent</span>`;
    const rows = b.pool.members.filter((m) => !m.organiser).map((m) => {
      const acts = req && m.status === "invited" ? `<button class="btn sm green" data-act="accept" data-m="${m.id}">Accept</button><button class="btn sm line" data-act="decline" data-m="${m.id}">Decline</button><span class="demo-tag">Demo: reply as ${esc(m.short)}</span>`
        : !req && m.status === "accepted" && !m.paid ? `<button class="btn sm" data-act="pay" data-m="${m.id}">Pay ${rupee(m.share)}</button><span class="demo-tag">Demo: pay as ${esc(m.short)}</span>` : pill(m);
      return `<div class="fr">${av(m.name)}<div><b>${esc(m.name)}${m.newUser ? ` <span class="new">new to Swiggy</span>` : ""}</b><small>${req ? `About ${rupee(m.estShare)} if everyone joins` : m.status === "accepted" ? `Share ${rupee(m.share)}` : "Not chipping in"}</small></div><div class="fr-act">${acts}</div></div>`;
    }).join("");
    return `<div class="panel"><h3>${req ? "Friend requests" : "Payments"}</h3>
      <p class="sub">${req ? `Chipping in is optional. When everyone has replied, the total is split between you and whoever accepted. Replies close ${esc(when(b.target - DAY))}.` : `${ps.unpaid.length ? `Waiting for ${ps.unpaid.join(", ")}.` : ""} Fully paid by ${esc(when(b.target - DAY))}, or everyone is refunded.`}</p>
      <div class="fr">${av(org.name)}<div><b>${esc(org.name)} (you)</b><small>${req ? `About ${rupee(org.estShare)}` : `Share ${rupee(org.share)}`}</small></div><div class="fr-act">${!req && !org.paid ? `<button class="btn sm" data-act="pay" data-m="org">Pay my share ${rupee(org.share)}</button>` : org.paid ? `<span class="pill paid">Paid ${rupee(org.share)}</span>` : `<span class="pill ok">Organiser</span>`}</div></div>
      ${rows}
      <div class="actions"><button class="btn line" data-act="payall">Pay the full ${rupee(b.total - ps.paid)} myself</button><button class="btn line" data-act="cancel">Cancel surprise</button></div></div>`;
  }

  function ordersPanel(b) {
    const statusText = (o) => ({ PLACED: "Order placed", PREPARING: "Being packed", PICKED_UP: "Picked up by delivery partner", OUT_FOR_DELIVERY: `On the way · ${o.etaMinutes} min`, ARRIVING: `Arriving · ${o.etaMinutes} min`, DELIVERED: `Delivered at ${clock12(o.deliveredAt)}` }[o.status] || o.status);
    return `<div class="panel"><h3>${b.legs.length > 1 ? `${b.legs.length} orders, timed to arrive together` : "Your order"}</h3>
      ${b.legs.map((l) => { const o = b.orders.find((x) => x.server === l.server);
        return `<div class="ord"><div class="ord-h"><b><span aria-hidden="true">${l.server === "food" ? "🍽️" : "🛒"}</span>${l.server === "food" ? esc(l.restaurantName) : "Instamart"}</b><span>${rupee(o?.total ?? l.total)}</span></div>
          <div class="its">${l.quoteLines.map((i) => `${esc(i.name)} × ${i.quantity}`).join(", ")}</div>
          <div class="st">${o ? `<b>${esc(statusText(o))}</b>${o.verdict ? ` · ${esc(o.verdict.label)}` : ""}` : /CANCEL|REFUND/.test(b.status) ? "Not ordered" : `Goes to Swiggy at <b>${clock12(l.plan.placeAt)}</b>, ${l.plan.leadMin} min before ${clock12(b.target)}`}</div></div>`; }).join("")}</div>`;
  }

  function whatsappPanel(b) {
    if (/CANCEL|REFUND/.test(b.status) || b.status === "AWAITING_AUTHORISATION") return "";
    const sent = b.whatsapp || [];
    const reveal = sent.find((m) => m.kind === "reveal");
    const tag = (m) => ({ sent: "Sent via WhatsApp", simulated: "Simulated in this demo", failed: `Not sent: ${m.error}`, no_number: "No WhatsApp number" }[m.status] || "");
    const bubble = (text, at, note) => `<div class="wa-b"><div>${esc(text).replace(/\n/g, "<br>")}</div><span>${note ? esc(note) + " · " : ""}${at ? clock12(at) : ""}${at ? " ✓✓" : ""}</span></div>`;
    return `<div class="panel"><h3>WhatsApp to ${esc(b.recipientName)}</h3>
      <p class="sub">${b.recipientPhone ? esc(b.recipientPhone) : "No number added"} · ${reveal ? "Sent when the order went to Swiggy" : `Sends the moment the order goes to Swiggy${b.nextDispatch ? `, around ${clock12(Math.max(...b.legs.map((l) => l.plan.placeAt)))}` : ""}`}</p>
      <div class="wa">${sent.map((m) => bubble(m.text, m.at, tag(m))).join("")}
        ${reveal ? "" : `<div class="wa-b pending"><div>${esc(b.revealPreview).replace(/\n/g, "<br>")}</div><span>Preview · sends when the order goes to Swiggy</span></div>`}</div>
      ${b.revealLink ? `<a class="btn line sm wa-link" href="${esc(b.revealLink)}" target="_blank" rel="noopener">Open in WhatsApp</a>` : ""}</div>`;
  }

  function detailsPanel(b) {
    return `<div class="panel"><h3>Details</h3><dl class="kv"><dt>For</dt><dd>${esc(b.recipientName)} · ${esc(b.occasion)}</dd><dt>Deliver at</dt><dd>${esc(when(b.target))}</dd><dt>Drop point</dt><dd>${esc(b.dropPoint.displayText)}</dd>${b.message ? `<dt>Message</dt><dd>${esc(b.message)}</dd>` : ""}<dt>Total</dt><dd>${rupee(b.total)}</dd></dl>
      ${["CONFIRMED", "PLANNED", "NEEDS_REAPPROVAL"].includes(b.status) && !b.orders.length ? `<p class="note">Everyone's money is held until the order goes to Swiggy${b.nextDispatch ? ` at ${clock12(b.nextDispatch)}` : ""}. Cancel before then and everyone is refunded; after that it can't be cancelled. <button class="link" data-act="cancel">Cancel surprise</button></p>` : ""}</div>`;
  }

  function bindTrack(b) {
    $$("[data-act]", $("#app")).forEach((x) => x.addEventListener("click", async () => {
      const a = x.dataset.act, m = x.dataset.m;
      x.disabled = true;
      try {
        if (a === "authorise") { await api.authorise(b.id); if (b.pool.mode === "solo") { /* stays on payment step */ } }
        if (a === "approve") await api.authorise(b.id);
        if (a === "accept" || a === "decline") await api.respond(b.id, m, a === "accept");
        if (a === "pay") await api.pay(b.id, m);
        if (a === "payall") await api.payAll(b.id);
        if (a === "cancel") await api.cancel(b.id);
      } catch (e) { alertBox(e.message); }
      S.snap = await api.state(); renderTrack(); renderDrawer();
    }));
  }
  function alertBox(msg) { const d = document.createElement("div"); d.className = "err"; d.textContent = msg; $("#app .track")?.prepend(d); }

  // ======================= HISTORY =======================
  function renderHistory() {
    const live = (S.snap?.bookings || []).slice().reverse();
    $("#app").innerHTML = `<div class="hist"><h1>My surprises</h1>
      ${live.length ? `<div class="hsec">Active and recent</div>${live.map((b) => `<button class="hcard" data-open="${b.id}">${av(b.recipientName)}<div><b>${esc(b.recipientName)} · ${esc(b.occasion)}</b><small>${esc(when(b.target))} · ${esc(b.dropPoint.label)}</small><small>${esc(b.stage.label)}</small></div><span>${rupee(b.total)}</span></button>`).join("")}` : ""}
      <div class="hsec">Past surprises</div>
      ${S.cat.PAST_SURPRISES.map((p) => `<div class="hcard">${av(p.recipient)}<div><b>${esc(p.recipient)} · ${esc(p.occasion)}</b><small>${esc(p.when)} · ${p.people} people chipped in</small><small>${esc(p.items)}</small></div><span><b style="color:var(--green)">${esc(p.delta)}</b><small>${rupee(p.total)}</small></span></div>`).join("")}
      <p class="note">Past surprises are sample data.</p></div>`;
    $$("[data-open]").forEach((x) => x.addEventListener("click", () => go("track", x.dataset.open)));
  }

  // ======================= DRAWER + DEMO BAR =======================
  const openDrawer = (o) => { S.drawerOpen = o; $("#drawer").classList.toggle("open", o); $("#scrim").classList.toggle("hidden", !o); renderDrawer(); };
  $("#openDrawer").addEventListener("click", () => openDrawer(true));
  $("#closeDrawer").addEventListener("click", () => openDrawer(false));
  $("#scrim").addEventListener("click", () => openDrawer(false));
  $$("#dTabs button").forEach((b) => b.addEventListener("click", () => { S.drawer = b.dataset.d; $$("#dTabs button").forEach((x) => x.classList.toggle("on", x === b)); renderDrawer(); }));

  function renderDrawer() {
    if (!S.drawerOpen || !S.snap) return;
    const bid = S.view === "track" ? S.bookingId : null;
    const body = $("#dBody");
    if (S.drawer === "feed") {
      const f = S.snap.feed.filter((x) => !bid || x.bookingId === bid || !x.bookingId).slice().reverse();
      body.innerHTML = f.length ? f.map((x) => `<div class="feed-i"><span class="who" style="color:${colorOf(x.agent)}">${esc(x.agent)}</span><span class="t">${esc(clock12(x.at))}${x.to ? ` · to ${esc(x.to)}` : ""}</span><div>${esc(x.text)}</div></div>`).join("") : `<p class="note">Agent decisions show up here as the surprise moves along.</p>`;
    } else if (S.drawer === "mcp") {
      const l = S.snap.mcpLog.filter((x) => !bid || x.bookingId === bid || !x.bookingId).slice().reverse();
      body.innerHTML = `<p class="note" style="margin-top:0">Every Swiggy MCP tool call with its arguments. Ordering tools are never retried blindly.</p>` + (l.map((x) => `<details class="mcp-i"><summary><span class="srv ${x.server}">${x.server}</span><code>${esc(x.name)}</code> <span class="res ${x.ok ? "" : "bad"}">${esc(x.summary || "")}</span></summary><pre>${esc(JSON.stringify(x.args, null, 1))}</pre></details>`).join("") || `<p class="note">No calls yet.</p>`);
    } else if (S.drawer === "flow") {
      body.innerHTML = FLOW.map((x, i) => `<div class="flow-i"><span class="n">${i + 1}</span><div><b>${x[0]}</b><div>${x[1]}</div></div></div>`).join("") + `<p class="note">AI suggests; plain code decides. The model never touches carts, payments or ordering.</p>`;
    } else {
      const b = booking();
      const cake = b?.legs.find((l) => l.server === "instamart")?.items?.[0];
      body.innerHTML = `<p class="note" style="margin-top:0">Change the mock Swiggy store to show how the agents react. Use these after a surprise is confirmed and before it's ordered.</p>
        <div style="display:grid;gap:8px;margin-top:12px">
          <button class="btn line" data-drill="price" ${cake ? "" : "disabled"}>Raise “${esc(cake?.name || "first item")}” by ₹400 (over tolerance)</button>
          <button class="btn line" data-drill="small" ${cake ? "" : "disabled"}>Raise it by ₹20 (within tolerance)</button>
          <button class="btn line" data-drill="stock" ${cake ? "" : "disabled"}>Mark it out of stock</button>
          <button class="btn line" data-drill="wallet">Set Swiggy Money balance to ₹50</button>
          <button class="btn line" data-drill="reset">Reset the store</button>
        </div><div class="note" id="drillMsg"></div>`;
      $$("[data-drill]", body).forEach((x) => x.addEventListener("click", async () => {
        const d = x.dataset.drill, msg = $("#drillMsg");
        try {
          if (d === "price") await api.dev("price-drift", { spinId: cake.spinId, delta: 400 });
          if (d === "small") await api.dev("price-drift", { spinId: cake.spinId, delta: 20 });
          if (d === "stock") await api.dev("stock-out", { spinId: cake.spinId, out: true });
          if (d === "wallet") await api.dev("balance", { balance: 50 });
          if (d === "reset") { await api.dev("balance", { balance: 5000 }); if (cake) { await api.dev("price-drift", { spinId: cake.spinId, delta: 0 }); await api.dev("stock-out", { spinId: cake.spinId, out: false }); } }
          msg.textContent = "Done. Use “Skip to next step” to see what the agents do.";
        } catch (e) { msg.textContent = e.message; }
      }));
    }
  }

  $$("#demoBar [data-speed]").forEach((b) => b.addEventListener("click", async () => { await api.clock({ speed: Number(b.dataset.speed) }); refresh(); }));
  $("#skip").addEventListener("click", async () => { await api.clock({ jump: "next" }); refresh(); });

  async function refresh() {
    try { S.snap = await api.state(); } catch { return; }
    $("#clk").textContent = `${clock12(S.snap.now)}, ${dayName(S.snap.now)}`;
    $$("#demoBar [data-speed]").forEach((b) => b.classList.toggle("on", Number(b.dataset.speed) === S.snap.speed));
    $("#skip").disabled = !S.snap.nextEventAt;
    if (S.view === "track") renderTrack();
    if (S.view === "history") renderHistory();
    renderDrawer();
  }
  function poll() { refresh(); setInterval(() => { if (S.view !== "plan" || S.drawerOpen) refresh(); else { api.state().then((s) => { S.snap = s; $("#clk").textContent = `${clock12(s.now)}, ${dayName(s.now)}`; }); } }, 1000); }
}

const FLOW = [
  ["Concierge picks gifts", "Searches Instamart and nearby restaurants with read-only tools (<code>search_products</code>, <code>search_restaurants</code>, <code>search_menu</code>) using the recipient's interests. One cake, occasion basics, then interest picks."],
  ["Live pricing within tolerance", "Builds real carts (<code>update_cart</code> → <code>get_cart</code>, <code>update_food_cart</code> → <code>get_food_cart</code>) and drops or adds items until the total sits inside budget ± tolerance. Food stays under the ₹1,000 cap."],
  ["You approve once", "Items, total and drop point are hashed. The total may move within your tolerance; anything more, or any item or address change, needs your OK again."],
  ["Friends reply", "Each friend gets a request to accept or decline. Joining is optional. When everyone has replied, shares lock among you and those who accepted. You can pay it all yourself at any time."],
  ["Paid by T−24h or refunded", "If it isn't fully paid 24 hours before delivery, everyone is refunded and nothing is ordered."],
  ["Planner times the order", "Order time = delivery time − (handover + ride at P85 traffic + prep + slack). Re-checked at T−3h and T−60m with live cart ETAs. Two orders get their own times so they arrive together."],
  ["Dispatcher orders", "<code>get_payment_options</code> → <code>checkout</code> / <code>place_food_order</code> with Swiggy Money (inline debit). Never blind-retried: checks <code>get_orders</code> first."],
  ["Tracker follows it", "<code>track_order</code> / <code>track_food_order</code> every 2 minutes, tells the recipient 10 minutes out, records on-time, deletes the drop-point address and releases friends' money to you."],
];
