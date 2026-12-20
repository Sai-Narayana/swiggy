// Server mode: talk to the Node app's REST API.
import { start } from "./app.js";

const j = async (method, url, body) => {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
};

const state = await j("GET", "/api/state");
start({
  standalone: false,
  label: `Live · Swiggy MCP (${state.mode === "mock" ? "local stub" : state.mode})`,
  state: () => j("GET", "/api/state"),
  propose: (b) => j("POST", "/api/propose", b),
  create: (b) => j("POST", "/api/bookings", b),
  authorise: (id) => j("POST", `/api/bookings/${id}/authorise`),
  pay: (id, memberId) => j("POST", `/api/bookings/${id}/pay`, { memberId }),
  topup: (id) => j("POST", `/api/bookings/${id}/topup`),
  decline: (id) => j("POST", `/api/bookings/${id}/decline`),
  clock: (b) => j("POST", "/api/clock", b),
  dev: (lever, b) => j("POST", `/api/dev/${lever}`, b),
});
