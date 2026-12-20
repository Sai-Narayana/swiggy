// Standalone demo: same engine + UI, with the mock Swiggy tools running in the browser.
// No MCP transport here (the Node app uses real MCP); tool names, args and responses are identical.
import { start } from "../../public/app.js";
import { Engine } from "../core/engine.js";
import { VirtualClock } from "../core/clock.js";
import { createMockSwiggy } from "../../mock-swiggy/tools.js";

const clock = new VirtualClock(Date.now(), 1);
const mock = createMockSwiggy({ now: () => clock.now() });
const engine = new Engine({ callTool: mock.call, clock });
let ticking = false;
setInterval(async () => { if (ticking) return; ticking = true; try { await engine.tick(); } finally { ticking = false; } }, 300);

const ok = async (fn) => JSON.parse(JSON.stringify(await fn())); // detach from engine state like a network hop
start({
  standalone: true,
  label: "Standalone demo · mock Swiggy in browser",
  state: () => ok(() => ({ ...engine.snapshot(), mode: "browser", concierge: "heuristic" })),
  propose: (b) => ok(() => engine.proposeBundle(b)),
  create: (b) => ok(() => engine.createBooking(b)),
  authorise: (id) => ok(() => engine.authorise(id)),
  pay: (id, m) => ok(() => engine.pay(id, m)),
  topup: (id) => ok(() => engine.topUp(id)),
  decline: (id) => ok(() => engine.recipientDecline(id)),
  clock: async (b) => { if (b.speed != null) clock.setSpeed(b.speed); if (b.jump === "next") { const n = engine.nextEventAt(); if (n) clock.jumpTo(n); await engine.tick(); } return { now: clock.now() }; },
  dev: async (lever, b) => {
    if (lever === "price-drift") mock.dev.setPriceDrift(b.spinId, b.delta);
    if (lever === "stock-out") mock.dev.setStockOut(b.spinId, b.out !== false);
    if (lever === "balance") mock.dev.setBalance(b.balance);
    return { ok: true };
  },
});
