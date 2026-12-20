// Server mode: talk to the Node app's REST API.
import { start } from "./app.js";

const j = async (method, url, body) => {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
};

start({
  standalone: false,
  catalog: () => j("GET", "/api/catalog"),
  state: () => j("GET", "/api/state"),
  bundle: (b) => j("POST", "/api/bundle", b),
  price: (legs) => j("POST", "/api/price", { legs }),
  create: (b) => j("POST", "/api/bookings", b),
  authorise: (id) => j("POST", `/api/bookings/${id}/authorise`),
  respond: (id, memberId, accept) => j("POST", `/api/bookings/${id}/respond`, { memberId, accept }),
  pay: (id, memberId) => j("POST", `/api/bookings/${id}/pay`, { memberId }),
  payAll: (id) => j("POST", `/api/bookings/${id}/payall`),
  cancel: (id) => j("POST", `/api/bookings/${id}/cancel`),
  decline: (id) => j("POST", `/api/bookings/${id}/decline`),
  clock: (b) => j("POST", "/api/clock", b),
  dev: (lever, b) => j("POST", `/api/dev/${lever}`, b),
});
