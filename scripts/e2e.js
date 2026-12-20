// End-to-end scenarios on a virtual clock. Run: npm test
//   MODE=inproc (default)  → engine calls the mock tools directly
//   MODE=mcp               → engine talks real MCP to `npm run mock` on :8787
import assert from "node:assert/strict";
import { Engine } from "../src/core/engine.js";
import { VirtualClock, MIN, fmtIST } from "../src/core/clock.js";
import { createMockSwiggy } from "../mock-swiggy/tools.js";
import { RECIPIENTS, FRIENDS, DROP_POINTS, ORGANISER } from "../src/core/demoData.js";

const MODE = process.env.MODE || "inproc";
const START = Date.parse("2026-12-20T09:00:00Z");    // 20 Dec 14:30 IST
const MIDNIGHT = Date.parse("2026-12-21T18:30:00Z"); // 22 Dec 00:00 IST

async function makeEngine() {
  const clock = new VirtualClock(START, 0);
  if (MODE === "mcp") {
    const { createSwiggyClient } = await import("../src/server/mcpClient.js");
    const sw = await createSwiggyClient({ mode: "mock", now: () => clock.now() });
    await sw.dev.balance(5000);
    return { engine: new Engine({ callTool: sw.call, clock }), clock, dev: sw.dev, close: sw.close };
  }
  const mock = createMockSwiggy({ now: () => clock.now() });
  return { engine: new Engine({ callTool: mock.call, clock }), clock,
    dev: { priceDrift: async (s, d) => mock.dev.setPriceDrift(s, d), balance: async (b) => mock.dev.setBalance(b) }, close: async () => {} };
}

async function runUntil(engine, clock, until) {
  for (let g = 0; g < 3000; g++) {
    const next = engine.nextEventAt();
    if (next == null || next > until) break;
    clock.jumpTo(next); await engine.tick();
  }
  clock.jumpTo(until); await engine.tick();
}

const DROP = DROP_POINTS[0];
const friends = (n) => FRIENDS.slice(0, n);

async function book(engine, { recipient = RECIPIENTS[0], budget = 1500, tolerancePct = 10, poolMode = "split", nFriends = 4 } = {}) {
  const bundle = await engine.autoBundle({ occasion: "birthday", interests: recipient.interests, budget, tolerancePct, target: MIDNIGHT });
  assert.ok(bundle.inRange, `bundle ₹${bundle.priced?.total} outside ₹${bundle.range.lo}–${bundle.range.hi}`);
  const b = await engine.createBooking({ occasion: "birthday", recipientName: recipient.short, recipientPhone: recipient.phone, message: `Happy birthday, ${recipient.short}!`, dropPoint: DROP, target: MIDNIGHT, legs: bundle.legs,
    organiser: ORGANISER, friends: friends(nFriends), poolMode, budget, tolerancePct });
  engine.authorise(b.id);
  return { b: engine.view(b.id), bundle };
}

const printOrders = (b) => b.orders.forEach((o) => console.log(`   ${o.server.padEnd(9)} ordered ${fmtIST(o.placedAt)} → delivered ${fmtIST(o.deliveredAt)} (${o.verdict.label})`));

const scenarios = {
  async "Auto bundles land in budget ± tolerance for every demo recipient"() {
    const { engine, close } = await makeEngine();
    for (const r of RECIPIENTS) for (const budget of [800, 1500, 2500]) {
      const x = await engine.autoBundle({ occasion: "birthday", interests: r.interests, budget, tolerancePct: 10, target: MIDNIGHT });
      assert.ok(x.inRange, `${r.short} ₹${budget}: got ₹${x.priced?.total}, wanted ₹${x.range.lo}–${x.range.hi}`);
      if (budget === 1500) console.log(`   ${r.short.padEnd(8)} ₹${x.priced.total} · ${x.legs.map((l) => `${l.server}: ${l.items.map((i) => i.name.split(" (")[0]).join(", ")}`).join(" | ")}`);
    }
    await close();
  },
  async "Split: everyone accepts and pays → delivered on time"() {
    const { engine, clock, close } = await makeEngine();
    const { b } = await book(engine);
    for (const m of b.pool.members.filter((m) => !m.organiser)) engine.respond(b.id, m.id, true);
    assert.equal(engine.view(b.id).pool.phase, "PAYMENTS");
    for (const m of engine.view(b.id).pool.members) engine.pay(b.id, m.id);
    assert.equal(engine.view(b.id).status, "CONFIRMED");
    await runUntil(engine, clock, MIDNIGHT + 60 * MIN);
    const v = engine.view(b.id); printOrders(v);
    assert.equal(v.status, "DELIVERED"); assert.ok(v.onTime);
    await close();
  },
  async "Optional: 2 decline, shares re-split; WhatsApp sent at dispatch names who chipped in"() {
    const { engine, clock, close } = await makeEngine();
    const { b } = await book(engine);
    const fr = b.pool.members.filter((m) => !m.organiser);
    engine.respond(b.id, fr[0].id, false); engine.respond(b.id, fr[1].id, true); engine.respond(b.id, fr[2].id, false); engine.respond(b.id, fr[3].id, true);
    const v1 = engine.view(b.id);
    const payers = v1.pool.members.filter((m) => m.status === "accepted");
    assert.equal(payers.length, 3);
    assert.equal(payers.reduce((s, m) => s + m.share, 0), v1.total);
    for (const m of payers) engine.pay(b.id, m.id);
    await runUntil(engine, clock, MIDNIGHT + 60 * MIN);
    const v = engine.view(b.id);
    assert.equal(v.status, "DELIVERED");
    // WhatsApp: one reveal, sent right after the last order went to Swiggy (before delivery).
    assert.equal(v.whatsapp.length, 1, "exactly one WhatsApp message");
    const reveal = v.whatsapp[0];
    const lastPlaced = Math.max(...v.orders.map((o) => o.placedAt)), firstDelivered = Math.min(...v.orders.map((o) => o.deliveredAt));
    assert.ok(reveal.at >= lastPlaced && reveal.at - lastPlaced < MIN, "sent right after dispatch");
    assert.ok(reveal.at < firstDelivered, "sent before delivery");
    assert.ok(reveal.text.includes("12:00 AM") && reveal.text.includes(DROP.label), "says where and when");
    assert.ok(reveal.text.includes("Rahul Sharma") && reveal.text.includes(fr[1].short) && reveal.text.includes(fr[3].short), reveal.text);
    assert.ok(!reveal.text.includes(fr[0].short) && !reveal.text.includes(fr[2].short), "decliners not named");
    assert.ok(reveal.text.includes("Happy birthday"), "card message included");
    console.log("   WhatsApp reveal: " + reveal.text.split("\n")[0]);
    await close();
  },
  async "Organiser pays the full amount while requests are pending"() {
    const { engine, clock, close } = await makeEngine();
    const { b } = await book(engine);
    engine.respond(b.id, b.pool.members[1].id, true);
    engine.payAll(b.id);
    const v = engine.view(b.id);
    assert.equal(v.status, "CONFIRMED");
    assert.equal(v.pool.members[0].share, v.total);
    await runUntil(engine, clock, MIDNIGHT + 60 * MIN);
    assert.equal(engine.view(b.id).status, "DELIVERED");
    await close();
  },
  async "Solo mode: no friends, organiser pays"() {
    const { engine, clock, close } = await makeEngine();
    const { b } = await book(engine, { poolMode: "solo", recipient: RECIPIENTS[1] });
    engine.pay(b.id, "org");
    assert.equal(engine.view(b.id).status, "CONFIRMED");
    await runUntil(engine, clock, MIDNIGHT + 60 * MIN);
    const v = engine.view(b.id); printOrders(v);
    assert.equal(v.status, "DELIVERED"); assert.ok(v.onTime);
    await close();
  },
  async "Friend never replies and organiser doesn't step in → refund at T−24h"() {
    const { engine, clock, close } = await makeEngine();
    const { b } = await book(engine, { nFriends: 2 });
    engine.respond(b.id, b.pool.members[1].id, true);
    await runUntil(engine, clock, MIDNIGHT);
    const v = engine.view(b.id);
    assert.equal(v.status, "EXPIRED_REFUNDED"); assert.equal(v.orders.length, 0);
    await close();
  },
  async "Price rises within tolerance → continues; beyond → Guard asks for re-approval"() {
    const { engine, clock, dev, close } = await makeEngine();
    const { b, bundle } = await book(engine, { poolMode: "solo", tolerancePct: 10 });
    engine.pay(b.id, "org");
    const item = bundle.legs.find((l) => l.server === "instamart").items[0];
    await dev.priceDrift(item.spinId, 20);
    await runUntil(engine, clock, MIDNIGHT - 170 * MIN);
    assert.notEqual(engine.view(b.id).status, "NEEDS_REAPPROVAL");
    await dev.priceDrift(item.spinId, 400);
    await runUntil(engine, clock, MIDNIGHT - 45 * MIN);
    assert.equal(engine.view(b.id).status, "NEEDS_REAPPROVAL");
    engine.authorise(b.id);
    await runUntil(engine, clock, MIDNIGHT + 60 * MIN);
    const v = engine.view(b.id);
    assert.equal(v.status, "DELIVERED"); assert.ok(v.onTime);
    await close();
  },
  async "Swiggy Money too low → no order, organiser alerted"() {
    const { engine, clock, dev, close } = await makeEngine();
    const { b } = await book(engine, { poolMode: "solo" });
    engine.pay(b.id, "org");
    await dev.balance(50);
    await runUntil(engine, clock, MIDNIGHT);
    const v = engine.view(b.id);
    assert.equal(v.orders.length, 0); assert.equal(v.stage.key, "attention");
    await close();
  },
};

console.log(`E2E (${MODE})`);
for (const [name, fn] of Object.entries(scenarios)) { console.log(`• ${name}`); await fn(); console.log("  ✓ pass"); }
console.log("All scenarios passed.");
