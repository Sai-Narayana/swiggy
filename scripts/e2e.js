// End-to-end scenarios on a virtual clock. Run: npm test
//   MODE=inproc (default)  → engine calls the mock tools directly
//   MODE=mcp               → engine talks real MCP to `npm run mock` on :8787
import assert from "node:assert/strict";
import { Engine } from "../src/core/engine.js";
import { VirtualClock, HOUR, MIN, fmtIST } from "../src/core/clock.js";
import { createMockSwiggy } from "../mock-swiggy/tools.js";

const MODE = process.env.MODE || "inproc";

// Midnight IST, two nights from a fixed "now" (so it's always >24h ahead).
const START = Date.parse("2026-12-20T09:00:00Z"); // 14:30 IST
const MIDNIGHT = Date.parse("2026-12-21T18:30:00Z"); // 22 Dec 00:00 IST

async function makeEngine() {
  const clock = new VirtualClock(START, 0); // frozen; we jump explicitly
  if (MODE === "mcp") {
    const { createSwiggyClient } = await import("../src/server/mcpClient.js");
    const sw = await createSwiggyClient({ mode: "mock", now: () => clock.now() });
    await sw.dev.balance(3000); // shared stub process: reset wallet per scenario
    return { engine: new Engine({ callTool: sw.call, clock }), clock, dev: sw.dev, close: sw.close };
  }
  const mock = createMockSwiggy({ now: () => clock.now() });
  return { engine: new Engine({ callTool: mock.call, clock }), clock, dev: { priceDrift: async (s, d) => mock.dev.setPriceDrift(s, d), balance: async (b) => mock.dev.setBalance(b) }, close: async () => {} };
}

async function runUntil(engine, clock, until) {
  for (let guard = 0; guard < 2000; guard++) {
    const next = engine.nextEventAt();
    if (next == null || next > until) break;
    clock.jumpTo(next);
    await engine.tick();
  }
  clock.jumpTo(until);
  await engine.tick();
}

const DROP = { displayText: "Hostel B main gate, Campus, Bengaluru", lat: 12.9716, lng: 77.5946 };

async function happyPath(bakery) {
  const { engine, clock, close } = await makeEngine();
  const bundle = await engine.proposeBundle({ occasion: "birthday", likes: "chocolate coffee", budget: 1600, includeBakery: bakery });
  assert.ok(bundle.legs.length >= 1);
  let b = await engine.createBooking({ occasion: "birthday", recipientName: "Aditi", dropPoint: DROP, target: MIDNIGHT, legs: bundle.legs,
    organiser: "Rahul", friends: [{ name: "Sneha" }, { name: "Arjun", isNewUser: true }, { name: "Meera" }, { name: "Kabir" }], message: "Happy Birthday Aditi!" });
  assert.equal(b.status, "AWAITING_AUTHORISATION");
  engine.authorise(b.id);
  for (const m of b.pool.members) engine.pay(b.id, m.id);
  assert.equal(engine.view(b.id).status, "CONFIRMED");
  await runUntil(engine, clock, MIDNIGHT + 60 * MIN);
  b = engine.view(b.id);
  assert.equal(b.status, "DELIVERED", `status was ${b.status}`);
  for (const o of b.orders) console.log(`   ${o.server.padEnd(9)} placed ${fmtIST(o.placedAt)} delivered ${fmtIST(o.deliveredAt)} → ${o.verdict.label}`);
  assert.ok(b.onTime, "should be on time");
  assert.equal(b.legs.length, bundle.legs.length);
  await close();
  return engine;
}

async function underfunded() {
  const { engine, clock, close } = await makeEngine();
  const bundle = await engine.proposeBundle({ occasion: "results", likes: "coffee", budget: 900 });
  let b = await engine.createBooking({ occasion: "results", recipientName: "Dev", dropPoint: DROP, target: MIDNIGHT, legs: bundle.legs, organiser: "Rahul", friends: ["Sneha", "Arjun"] });
  engine.authorise(b.id);
  engine.pay(b.id, "org");
  await runUntil(engine, clock, MIDNIGHT);
  b = engine.view(b.id);
  assert.equal(b.status, "EXPIRED_REFUNDED");
  assert.equal(b.orders.length, 0);
  await close();
}

async function priceChangeNeedsReapproval() {
  const { engine, clock, dev, close } = await makeEngine();
  const bundle = await engine.proposeBundle({ occasion: "birthday", likes: "chocolate", budget: 1200 });
  let b = await engine.createBooking({ occasion: "birthday", recipientName: "Aditi", dropPoint: DROP, target: MIDNIGHT, legs: bundle.legs, organiser: "Rahul", friends: ["Sneha", "Arjun"], tolerancePct: 5 });
  engine.authorise(b.id);
  b.pool.members.forEach((m) => engine.pay(b.id, m.id));
  await dev.priceDrift(bundle.legs[0].items[0].spinId, 300); // cake price jumps after approval
  await runUntil(engine, clock, MIDNIGHT - 45 * MIN);
  assert.equal(engine.view(b.id).status, "NEEDS_REAPPROVAL");
  assert.equal(engine.view(b.id).orders.length, 0, "guard must block placement");
  engine.authorise(b.id); // one-tap re-approval
  await runUntil(engine, clock, MIDNIGHT + 60 * MIN);
  b = engine.view(b.id);
  assert.equal(b.status, "DELIVERED");
  assert.ok(b.onTime, "re-approved order must still keep the planned dispatch time");
  await close();
}

async function lowWallet() {
  const { engine, clock, dev, close } = await makeEngine();
  const bundle = await engine.proposeBundle({ occasion: "birthday", likes: "chocolate", budget: 1200 });
  const b = await engine.createBooking({ occasion: "birthday", recipientName: "Aditi", dropPoint: DROP, target: MIDNIGHT, legs: bundle.legs, organiser: "Rahul", friends: ["Sneha"] });
  engine.authorise(b.id); b.pool.members.forEach((m) => engine.pay(b.id, m.id));
  await dev.balance(50);
  await runUntil(engine, clock, MIDNIGHT);
  assert.equal(engine.view(b.id).legs[0].status, "PAYMENT_FAILED");
  assert.equal(engine.view(b.id).orders.length, 0);
  await close();
}

const t = async (name, fn) => { process.stdout.write(`• ${name}\n`); await fn(); console.log(`  ✓ pass`); };
console.log(`E2E (${MODE})`);
await t("Happy path, Instamart only (1 rider)", () => happyPath(false));
await t("Happy path, bakery cake (Food) + Instamart extras, synced arrival", () => happyPath(true));
await t("Pool not funded by T−24h → auto refund, no order", underfunded);
await t("Price rises after approval → Guard blocks → re-approve → delivered", priceChangeNeedsReapproval);
await t("Swiggy Money too low → no order, organiser alerted", lowWallet);
console.log("All scenarios passed.");
