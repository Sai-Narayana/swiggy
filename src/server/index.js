// App server: REST API for the UI + the background scheduler (engine tick loop).
//   SWIGGY_MODE=mock|staging|prod  (default mock → needs `npm run mock`)
//   ANTHROPIC_API_KEY=...          (optional → LLM concierge; falls back to deterministic)
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Engine } from "../core/engine.js";
import { VirtualClock } from "../core/clock.js";
import { createSwiggyClient } from "./mcpClient.js";
import { makeLlmConcierge } from "./llmConcierge.js";
import * as demo from "../core/demoData.js";
import { makeWhatsAppSender } from "./whatsapp.js";

const PORT = Number(process.env.PORT || 3000);
const MODE = process.env.SWIGGY_MODE || "mock";
const root = path.dirname(fileURLToPath(import.meta.url));

const clock = new VirtualClock(Date.now(), 1);
const swiggy = await createSwiggyClient({ mode: MODE, now: () => clock.now() });
const concierge = makeLlmConcierge();
const whatsapp = makeWhatsAppSender();
const engine = new Engine({ callTool: swiggy.call, clock, concierge, whatsapp });

// Scheduler: process due events. In production this is a durable job queue (e.g. a DB-backed
// scheduler) so dispatches survive restarts; here an interval is enough.
let ticking = false;
setInterval(async () => { if (ticking) return; ticking = true; try { await engine.tick(); } finally { ticking = false; } }, 300);

const app = express();
app.use(express.json());
app.use(express.static(path.join(root, "../../public")));

const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req)); } catch (e) { res.status(400).json({ error: e.message }); }
};

app.get("/api/state", wrap(() => ({ ...engine.snapshot(), mode: MODE, concierge: concierge ? "llm" : "heuristic", whatsapp: whatsapp ? "cloud" : "simulated" })));
app.get("/api/catalog", wrap(() => demo));
app.post("/api/bundle", wrap((req) => engine.autoBundle(req.body)));
app.post("/api/price", wrap((req) => engine.price(req.body.legs)));
app.post("/api/bookings", wrap((req) => engine.createBooking(req.body)));
app.post("/api/bookings/:id/authorise", wrap((req) => engine.authorise(req.params.id)));
app.post("/api/bookings/:id/pay", wrap((req) => engine.pay(req.params.id, req.body.memberId)));
app.post("/api/bookings/:id/respond", wrap((req) => engine.respond(req.params.id, req.body.memberId, !!req.body.accept)));
app.post("/api/bookings/:id/payall", wrap((req) => engine.payAll(req.params.id)));
app.post("/api/bookings/:id/cancel", wrap((req) => engine.cancel(req.params.id)));
app.post("/api/clock", wrap(async (req) => {
  if (req.body.speed != null) clock.setSpeed(Number(req.body.speed));
  if (req.body.jump === "next") { const n = engine.nextEventAt(); if (n) clock.jumpTo(n); await engine.tick(); }
  if (req.body.jumpTo) { clock.jumpTo(Number(req.body.jumpTo)); await engine.tick(); }
  return { now: clock.now(), speed: clock.speed };
}));
app.post("/api/dev/:lever", wrap(async (req) => {
  if (!swiggy.dev) throw new Error("Dev levers only exist in mock mode");
  const { lever } = req.params;
  if (lever === "price-drift") return swiggy.dev.priceDrift(req.body.spinId, req.body.delta);
  if (lever === "stock-out") return swiggy.dev.stockOut(req.body.spinId, req.body.out);
  if (lever === "balance") return swiggy.dev.balance(req.body.balance);
  throw new Error("unknown lever");
}));

app.listen(PORT, () => console.log(`[app] http://localhost:${PORT}  (Swiggy MCP mode: ${MODE}, concierge: ${concierge ? "LLM" : "deterministic"}, WhatsApp: ${whatsapp ? "Cloud API" : "simulated"})`));
