// Gift Concierge agent: turns "Aditi's birthday, loves chocolate, ₹1,500, 6 of us" into a bundle,
// using only READ-ONLY Swiggy tools (search_products, search_restaurants, search_menu).
// This deterministic version always works (and runs in the browser demo). The server can swap in
// an LLM tool-use loop (src/server/llmConcierge.js) that returns the same shape and is validated
// against these same tool results — the LLM never places orders.

const OCCASION_EXTRAS = {
  birthday: ["candles", "card", "balloons"],
  results: ["popper", "card", "coffee"],
  farewell: ["card", "popper", "mug"],
  anniversary: ["card", "teddy"],
  exam: ["coffee", "snacks", "card"],
};

export async function heuristicConcierge(callTool, { occasion = "birthday", likes = "", budget = 1500, addressId, includeBakery = false }) {
  const trace = [];
  const t = async (server, name, args) => { const r = await callTool(server, name, args); trace.push({ server, name, args }); return r; };
  const words = likes.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
  const lines = [];
  const chosen = new Set();
  let spent = 0;
  const fits = (p) => spent + p <= budget * 0.92; // leave room for fees

  const pickFirst = (products, preferWords = []) => {
    const scored = [];
    for (const p of products) for (const v of p.variations) if (v.inStock) {
      const score = preferWords.filter((w) => p.name.toLowerCase().includes(w)).length;
      scored.push({ p, v, score });
    }
    scored.sort((a, b) => b.score - a.score || a.v.price - b.v.price);
    return scored.find((s) => fits(s.v.price));
  };

  // 1) Cake (centrepiece). Either a bakery cake from Food (second leg) or an Instamart cake.
  let foodLeg = null;
  if (includeBakery) {
    const rs = (await t("food", "search_restaurants", { query: "cake bakery" })).data.restaurants.filter((r) => r.open24x7);
    if (rs.length) {
      const menu = (await t("food", "search_menu", { query: ["cake", ...words].join(" "), restaurantId: rs[0].id })).data.items;
      const cake = menu.filter((m) => /cake/i.test(m.name)).sort((a, b) => (words.some((w) => b.name.toLowerCase().includes(w)) - words.some((w) => a.name.toLowerCase().includes(w))))[0];
      if (cake && cake.price <= 900 && fits(cake.price)) {
        foodLeg = { restaurantId: rs[0].id, restaurantName: rs[0].name, items: [{ itemId: cake.itemId, name: cake.name, price: cake.price, quantity: 1 }] };
        spent += cake.price + 60; // fees estimate; must stay under ₹1000 Food cap
      }
    }
  }
  if (!foodLeg) {
    const cakes = (await t("instamart", "search_products", { query: ["cake", ...words].join(" "), addressId })).data.products.filter((p) => p.category === "cakes");
    const c = pickFirst(cakes, words);
    if (c) { chosen.add(c.p.productId); lines.push({ spinId: c.v.spinId, skuId: c.v.skuId, name: `${c.p.name} (${c.v.label})`, price: c.v.price, quantity: 1 }); spent += c.v.price; }
  }

  // 2) Occasion extras, then 3) gifts matching likes, while within budget.
  const wants = [...(OCCASION_EXTRAS[occasion] || OCCASION_EXTRAS.birthday), ...words, "gift"];
  for (const w of wants) {
    const res = (await t("instamart", "search_products", { query: w, addressId })).data.products.filter((p) => p.category !== "cakes");
    const pick = pickFirst(res.filter((p) => !chosen.has(p.productId)), words);
    if (pick) {
      chosen.add(pick.p.productId);
      lines.push({ spinId: pick.v.spinId, skuId: pick.v.skuId, name: `${pick.p.name} (${pick.v.label})`, price: pick.v.price, quantity: 1 });
      spent += pick.v.price;
    }
  }

  const legs = [];
  if (lines.length) legs.push({ server: "instamart", items: lines });
  if (foodLeg) legs.push({ server: "food", ...foodLeg });
  return {
    agent: "heuristic-concierge",
    rationale: `${occasion} bundle tuned to "${likes || "no stated likes"}" within ₹${budget}. ${foodLeg ? "Cake from a 24x7 bakery (Food) + extras from Instamart: two orders, two riders, timed to arrive together." : "Everything from one Instamart store: one order, one rider."}`,
    legs, estItemsTotal: spent, trace,
  };
}
