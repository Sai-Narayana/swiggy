// One MCP client per Swiggy server (they don't share carts/orders/sessions; login is shared).
//   mode "mock"    → http://localhost:8787/{im,food}  (local stub, no auth)
//   mode "staging" → https://mcp-staging.swiggy.com/{im,food}  (OAuth 2.1 + PKCE)
//   mode "prod"    → https://mcp.swiggy.com/{im,food}           (invite-only, after ≥48h green staging)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { FileOAuthProvider } from "./oauth.js";

const BASES = {
  mock: process.env.MOCK_BASE || "http://localhost:8787",
  staging: process.env.SWIGGY_STAGING_BASE || "https://mcp-staging.swiggy.com",
  prod: "https://mcp.swiggy.com",
};
const PATHS = { instamart: "/im", food: "/food" };

// Tools that place orders are non-idempotent: never auto-retry them.
const NON_IDEMPOTENT = new Set(["checkout", "place_food_order", "book_table", "place_event_order"]);

export async function createSwiggyClient({ mode = "mock", now = () => Date.now(), authProvider } = {}) {
  const base = BASES[mode];
  if (!base) throw new Error(`Unknown mode ${mode}`);
  const auth = mode === "mock" ? undefined : authProvider || new FileOAuthProvider();
  // Dev-only: forward the virtual clock to the local stub so ETAs follow the demo clock.
  const fetchWithClock = mode === "mock" ? (url, init = {}) => {
    const headers = new Headers(init.headers); // init.headers may be a Headers instance: don't spread it
    headers.set("x-sim-time", String(Math.round(now())));
    return fetch(url, { ...init, headers });
  } : undefined;

  const clients = {};
  const transports = {};
  async function connect(server) {
    if (clients[server]) return clients[server];
    const transport = new StreamableHTTPClientTransport(new URL(base + PATHS[server]), { authProvider: auth, ...(fetchWithClock ? { fetch: fetchWithClock } : {}) });
    const client = new Client({ name: "little-surprise-big-smiles", version: "0.1.0" });
    try { await client.connect(transport); }
    catch (e) {
      if (e instanceof UnauthorizedError) throw new Error(`Not signed in to Swiggy (${server}). Run: npm run login -- --mode ${mode}`);
      throw e;
    }
    transports[server] = transport;
    return (clients[server] = client);
  }

  async function call(server, name, args = {}) {
    const attempts = NON_IDEMPOTENT.has(name) ? 1 : 3;
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      try {
        const c = await connect(server);
        const r = await c.callTool({ name, arguments: args });
        // Swiggy envelope lives in structuredContent; fall back to parsing text content.
        const env = r.structuredContent ?? safeJson(r.content?.find((x) => x.type === "text")?.text);
        if (env && typeof env.success === "boolean") return env;
        return r.isError ? { success: false, error: { message: textOf(r) } } : { success: true, data: env ?? textOf(r) };
      } catch (e) {
        lastErr = e;
        if (i + 1 < attempts) await new Promise((res) => setTimeout(res, 300 * 2 ** i));
      }
    }
    // Surface as transport error so the engine applies check-then-retry for order placement.
    throw lastErr;
  }

  const devPost = (lever, body) => fetch(`${BASES.mock}/__dev/${lever}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const dev = mode === "mock" ? {
    priceDrift: (spinId, delta) => devPost("price-drift", { spinId, delta }),
    stockOut: (spinId, out = true) => devPost("stock-out", { spinId, out }),
    balance: (balance) => devPost("balance", { balance }),
  } : null;

  return { call, dev, mode, transports, close: async () => Promise.all(Object.values(clients).map((c) => c.close())) };
}

const safeJson = (t) => { try { return JSON.parse(t); } catch { return null; } };
const textOf = (r) => r.content?.map((x) => x.text).filter(Boolean).join("\n") || "";
