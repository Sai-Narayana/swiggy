// Local stand-in for mcp-staging.swiggy.com/{server}: real MCP over Streamable HTTP,
// same tool names/params, seeded data, no real orders. Swiggy's access docs recommend
// building end-to-end against a local dev stub on localhost before staging access.
//
//   POST http://localhost:8787/im     (Instamart)
//   POST http://localhost:8787/food   (Food)
//
// Dev-only: header `x-sim-time: <epoch ms>` lets the app's virtual clock drive ETAs.
import express from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMockSwiggy } from "./tools.js";

const PORT = Number(process.env.MOCK_PORT || 8787);
let simTime = null;
const swiggy = createMockSwiggy({ now: () => simTime ?? Date.now() });

const S = z.string(), N = z.number(), B = z.boolean();
const opt = (t) => t.optional();
const SHAPES = {
  get_addresses: {},
  create_address: { displayText: S, label: opt(S), lat: opt(N), lng: opt(N) },
  delete_address: { addressId: S },
  get_payment_options: { addressId: opt(S) },
  search_products: { query: S, addressId: opt(S), latitude: opt(N), longitude: opt(N), filters: opt(z.array(S)) },
  update_cart: { items: z.array(z.object({ spinId: S, skuId: opt(S), quantity: N })), selectedAddressId: opt(S), latitude: opt(N), longitude: opt(N) },
  get_cart: {},
  clear_cart: {},
  checkout: { addressId: S, paymentMethod: opt(S), intentApp: opt(S), generateUPIQR: opt(B), confirmDuplicate: opt(B) },
  get_orders: {},
  track_order: { orderId: S, lat: opt(N), lng: opt(N) },
  search_restaurants: { query: opt(S), addressId: opt(S) },
  search_menu: { query: opt(S), restaurantId: opt(S), addressId: opt(S) },
  update_food_cart: { restaurantId: S, cartItems: z.array(z.object({ menu_item_id: S, quantity: N })), addressId: opt(S) },
  get_food_cart: {},
  flush_food_cart: {},
  place_food_order: { addressId: S, paymentMethod: opt(S), intentApp: opt(S), generateUPIQR: opt(B), noteToRestaurant: opt(S) },
  get_food_orders: { activeOnly: opt(B) },
  track_food_order: { orderId: opt(S) },
  get_food_delivery_status: { orderId: S },
};

function buildServer(serverName) {
  const mcp = new McpServer({ name: `swiggy-${serverName}-mock`, version: "0.1.0" });
  for (const name of swiggy.SERVERS[serverName]) {
    mcp.registerTool(name, { description: `[mock] Swiggy ${serverName} · ${name}`, inputSchema: SHAPES[name] }, async (args) => {
      const res = await swiggy.call(serverName, name, args);
      return { content: [{ type: "text", text: JSON.stringify(res) }], structuredContent: res, isError: !res.success };
    });
  }
  return mcp;
}

const app = express();
app.use(express.json());
app.use((req, _res, next) => { const t = Number(req.header("x-sim-time")); if (t) simTime = t; next(); });

for (const [path, serverName] of [["/im", "instamart"], ["/instamart", "instamart"], ["/food", "food"]]) {
  app.post(path, async (req, res) => {
    const mcp = buildServer(serverName); // stateless: one server+transport per request
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
}

// Dev-only failure levers for the demo (not part of Swiggy MCP).
app.post("/__dev/:lever", (req, res) => {
  const { lever } = req.params; const b = req.body || {};
  if (lever === "price-drift") swiggy.dev.setPriceDrift(b.spinId, b.delta);
  else if (lever === "stock-out") swiggy.dev.setStockOut(b.spinId, b.out !== false);
  else if (lever === "balance") swiggy.dev.setBalance(b.balance);
  else return res.status(404).json({ error: "unknown lever" });
  res.json({ ok: true, balance: swiggy.dev.getBalance() });
});
app.get("/__dev/balance", (_req, res) => res.json({ balance: swiggy.dev.getBalance() }));

app.listen(PORT, () => console.log(`[mock-swiggy] MCP stub on http://localhost:${PORT}/im and /food`));
