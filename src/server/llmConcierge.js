// Optional LLM Gift Concierge (Claude tool-use loop). Enabled when ANTHROPIC_API_KEY is set.
// Safety design:
//   • The model only sees READ-ONLY Swiggy tools (search_products, search_restaurants, search_menu).
//   • It must finish by calling propose_bundle; every spinId / itemId it returns is validated against
//     IDs that actually appeared in tool results this session (docs rule: never invent IDs).
//   • It never builds carts, pays or places orders. Deterministic code does that after the organiser approves.
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const MAX_TURNS = 8;

const TOOLS = [
  { name: "search_products", description: "Swiggy Instamart: search products near the drop point. Returns products with SKU-level variations (spinId, price, inStock).",
    input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "search_restaurants", description: "Swiggy Food: search restaurants (prefer open24x7 for midnight slots).",
    input_schema: { type: "object", properties: { query: { type: "string" } } } },
  { name: "search_menu", description: "Swiggy Food: search dishes, optionally within one restaurant.",
    input_schema: { type: "object", properties: { query: { type: "string" }, restaurantId: { type: "string" } } } },
  { name: "propose_bundle", description: "Finish: return the gift bundle. Use only IDs seen in tool results.",
    input_schema: { type: "object", required: ["legs", "rationale"], properties: {
      rationale: { type: "string" },
      legs: { type: "array", items: { type: "object", required: ["server", "items"], properties: {
        server: { type: "string", enum: ["instamart", "food"] }, restaurantId: { type: "string" },
        items: { type: "array", items: { type: "object", properties: { spinId: { type: "string" }, itemId: { type: "string" }, name: { type: "string" }, price: { type: "number" }, quantity: { type: "integer" } } } } } } } } } },
];

const SYSTEM = `You are the Gift Concierge for "Little Surprise, Big Smiles", a pooled, precision-timed gift delivery on Swiggy.
Pick a bundle for a student celebration. Rules:
- Stay within the budget including ~₹40 fees. Prefer one Instamart order (one rider). Use a Food bakery cake only if asked, from an open24x7 restaurant, and keep the Food order under ₹1000.
- Always search before choosing; choose in-stock SKU-level variations (spinId).
- Never invent IDs, prices or products. Finish by calling propose_bundle.`;

export function makeLlmConcierge({ apiKey = process.env.ANTHROPIC_API_KEY } = {}) {
  if (!apiKey) return null;
  return async function llmConcierge(callTool, input) {
    const seen = new Map(); // id -> {price,server}
    const messages = [{ role: "user", content: `Occasion: ${input.occasion}. Recipient interests: ${(input.interests || []).join(", ") || input.likes || "unknown"}. Budget: ₹${input.budget} (±${input.tolerancePct ?? 10}%). Delivery at hour ${new Date((input.target || Date.now()) + 5.5 * 3600_000).getUTCHours()}:00 IST, so only pick restaurants open then. Include one Food dish if an interest is a food.` }];
    const trace = [];
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 1500, system: SYSTEM, tools: TOOLS, messages }),
      });
      if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
      const msg = await res.json();
      messages.push({ role: "assistant", content: msg.content });
      const uses = msg.content.filter((c) => c.type === "tool_use");
      if (!uses.length) throw new Error("model stopped without proposing a bundle");
      const results = [];
      for (const u of uses) {
        if (u.name === "propose_bundle") return validate(u.input, seen, trace);
        const server = u.name === "search_products" ? "instamart" : "food";
        const r = await callTool(server, u.name, { ...u.input, ...(input.addressId ? { addressId: input.addressId } : {}) });
        trace.push({ server, name: u.name, args: u.input });
        index(u.name, r, seen);
        results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(r).slice(0, 6000) });
      }
      messages.push({ role: "user", content: results });
    }
    throw new Error("concierge exceeded turn limit");
  };
}

function index(name, r, seen) {
  if (!r?.success) return;
  if (name === "search_products") for (const p of r.data.products) for (const v of p.variations) if (v.inStock) seen.set(v.spinId, { price: v.price, skuId: v.skuId, img: p.imageEmoji, name: `${p.name} (${v.label})` });
  if (name === "search_menu") for (const i of r.data.items) seen.set(i.itemId, { price: i.price, name: i.name, img: i.imageEmoji, restaurantId: i.restaurantId });
}

function validate(proposal, seen, trace) {
  const legs = [];
  for (const leg of proposal.legs || []) {
    const items = [];
    for (const it of leg.items || []) {
      const key = leg.server === "instamart" ? it.spinId : it.itemId;
      const s = seen.get(key);
      if (!s) throw new Error(`LLM proposed unseen id ${key}`); // reject hallucinated IDs
      items.push(leg.server === "instamart"
        ? { spinId: key, skuId: s.skuId, name: s.name, img: s.img, price: s.price, quantity: it.quantity || 1, why: ["Picked by Claude"], score: 1 }
        : { itemId: key, name: s.name, img: s.img, price: s.price, quantity: it.quantity || 1, why: ["Picked by Claude"], score: 1 });
    }
    if (items.length) legs.push(leg.server === "food" ? { server: "food", restaurantId: leg.restaurantId || seen.get(items[0].itemId).restaurantId, items } : { server: "instamart", items });
  }
  if (!legs.length) throw new Error("empty proposal");
  return { agent: `llm-concierge (${MODEL})`, rationale: proposal.rationale, legs, trace };
}
