// Gift Concierge agent: picks Instamart items + a Food dish from the recipient's interests and fits
// the total inside budget ± tolerance. Uses only READ-ONLY Swiggy tools. Deterministic, so it also
// runs in the browser demo. The engine then reprices against real carts (get_cart / get_food_cart)
// and nudges the bundle with the spare candidates returned here until the real total is in range.
import { OCCASION_MUSTS } from "./demoData.js";

const FOOD_INTERESTS = new Set(["biryani", "pizza", "momos", "boba", "dessert", "healthy", "southindian", "coffee", "chocolate"]);
const MUST_QUERY = { cake: "cake", candles: "candles", card: "card", popper: "popper", banner: "banner", photoframe: "photoframe", flowers: "roses sunflower flowers", coffee: "coffee", snack: "snacks", dessert: "dessert cupcake brownie" };
const istHour = (ts) => new Date(ts + 5.5 * 3600_000).getUTCHours();

export const estimate = {
  instamart: (sub) => (sub ? sub + (sub >= 499 ? 0 : 30) + 9 : 0),
  food: (sub) => (sub ? sub + 25 + Math.round(sub * 0.05) : 0),
};

export function budgetRange(budget, tolerancePct) {
  return { lo: Math.round(budget * (1 - tolerancePct / 100)), hi: Math.round(budget * (1 + tolerancePct / 100)), budget, tolerancePct };
}

export async function heuristicConcierge(callTool, { occasion = "birthday", interests = [], likes = "", budget = 1500, tolerancePct = 10, target = Date.now(), addressId, foodCap = 1000 }) {
  const trace = [];
  const t = async (server, name, args) => { const r = await callTool(server, name, args); trace.push({ server, name, args }); return r; };
  const words = [...new Set([...interests, ...likes.toLowerCase().split(/[^a-z-]+/).filter((w) => w.length > 2)])];
  const range = budgetRange(budget, tolerancePct);
  const musts = OCCASION_MUSTS[occasion] || ["card"];

  // ---------- gather candidates ----------
  const im = new Map(); // productId -> candidate
  const addIm = (p, why, weight) => {
    const v = p.variations.filter((x) => x.inStock).sort((a, b) => a.price - b.price)[0];
    if (!v) return;
    const c = im.get(p.productId) || { server: "instamart", productId: p.productId, name: p.name, img: p.imageEmoji, category: p.category, variations: p.variations.filter((x) => x.inStock), spinId: v.spinId, skuId: v.skuId, label: v.label, price: v.price, score: 0, why: new Set(), must: null };
    c.score += weight; c.why.add(why);
    im.set(p.productId, c);
  };
  for (const m of musts) {
    const r = await t("instamart", "search_products", { query: MUST_QUERY[m] || m, addressId });
    for (const p of (r.data?.products || []).slice(0, 6)) {
      const hits = words.filter((w) => p.tags.includes(w)).length;
      addIm(p, m === "cake" ? "Birthday cake" : `Occasion: ${m}`, 1 + hits * 2);
      if (!im.get(p.productId)?.must) { const c = im.get(p.productId); if (c) c.must = m; }
    }
  }
  for (const w of words) {
    const r = await t("instamart", "search_products", { query: w, addressId });
    for (const p of (r.data?.products || []).slice(0, 5)) if (p.tags.includes(w)) addIm(p, `Loves ${w}`, 3);
  }

  // Food: one restaurant open at the delivery time (a Food cart is tied to one restaurant).
  const hour = istHour(target);
  const foodWords = words.filter((w) => FOOD_INTERESTS.has(w));
  let foodCands = [];
  if (foodWords.length || musts.includes("cake")) {
    const rs = (await t("food", "search_restaurants", { query: [...foodWords, "cake"].join(" ") })).data?.restaurants || [];
    // Assume restaurants open at 08:00; a 24×7 kitchen is the only option between midnight and 8 am.
    const open = rs.filter((r) => r.open24x7 || (hour >= 8 && hour < (r.closesAtHour ?? 24)));
    for (const r of open.slice(0, 4)) {
      const menu = (await t("food", "search_menu", { query: [...foodWords, "cake"].join(" "), restaurantId: r.id })).data?.items || [];
      for (const m of menu) {
        const hits = foodWords.filter((w) => m.tags.includes(w));
        const isCake = m.tags.includes("cake");
        foodCands.push({ server: "food", restaurantId: r.id, restaurantName: r.name, itemId: m.itemId, name: m.name, img: m.imageEmoji, price: m.price,
          score: hits.length * 3 + (isCake && musts.includes("cake") ? 2 : 0), why: new Set([...hits.map((h) => `Loves ${h}`), ...(isCake ? ["Birthday cake"] : [])]), must: isCake ? "cake" : null });
      }
    }
    foodCands = foodCands.filter((c) => c.score > 0).sort((a, b) => b.score - a.score || a.price - b.price);
  }

  // ---------- select ----------
  const chosen = [];
  const subtotal = (server) => chosen.filter((c) => c.server === server).reduce((s, c) => s + c.price * (c.qty || 1), 0);
  const est = () => estimate.instamart(subtotal("instamart")) + estimate.food(subtotal("food"));
  const fits = (c) => {
    const extraIm = c.server === "instamart" ? c.price : 0, extraFood = c.server === "food" ? c.price : 0;
    const e = estimate.instamart(subtotal("instamart") + extraIm) + estimate.food(subtotal("food") + extraFood);
    if (c.server === "food" && estimate.food(subtotal("food") + extraFood) > foodCap * 0.95) return false;
    const foodR = chosen.find((x) => x.server === "food")?.restaurantId;
    if (c.server === "food" && foodR && foodR !== c.restaurantId) return false;
    return e <= range.hi;
  };
  const take = (c) => { chosen.push({ ...c, qty: 1, why: [...c.why] }); };
  const imList = () => [...im.values()].filter((c) => !c.blocked && !chosen.some((x) => x.productId === c.productId));

  // 1) Occasion musts. For the cake, prefer whichever (Food bakery or Instamart) matches interests best.
  const isRealCake = (c) => c.server === "food" ? c.must === "cake" : (im.get(c.productId)?.category === "cakes" && /cake/i.test(c.name) && !/cupcake/i.test(c.name));
  for (const m of musts) {
    let opts = [...imList().filter((c) => c.must === m), ...(m === "cake" ? foodCands.filter((c) => c.must === "cake") : [])];
    if (m === "cake") {
      opts = opts.filter(isRealCake);
      // A Food cart holds one restaurant. If a loved dish lives elsewhere (e.g. biryani), take the cake from Instamart.
      const bestDish = foodCands.find((c) => !c.must && c.score >= 3);
      if (bestDish && opts.some((c) => c.server === "instamart")) opts = opts.filter((c) => c.server === "instamart" || c.restaurantId === bestDish.restaurantId);
    }
    opts.sort((a, b) => b.score - a.score || a.price - b.price);
    const pick = opts.find(fits);
    if (pick) take(pick);
  }
  // Exactly one cake: other cakes stay out of the interest picks.
  const hasCake = chosen.some((c) => c.must === "cake");
  for (const c of im.values()) if (!chosen.some((x) => x.productId === c.productId)) { c.must = null; if (hasCake && c.category === "cakes" && /cake/i.test(c.name)) c.blocked = true; }
  // 2) One food dish for a food interest (if no Food item yet).
  if (!chosen.some((c) => c.server === "food")) {
    const pick = foodCands.filter((c) => !c.must).find(fits);
    if (pick && pick.score >= 3) take(pick);
  }
  // 3) Interest items, round-robin across interests so every interest is represented.
  for (let round = 0; round < 3; round++) {
    for (const w of words) {
      const pick = imList().filter((c) => [...c.why].includes(`Loves ${w}`)).sort((a, b) => b.score - a.score || a.price - b.price).find(fits);
      if (pick && est() < range.budget) take(pick);
    }
  }
  // 4) Under the floor? upgrade variations, then add best remaining items.
  for (const c of chosen) {
    if (est() >= range.lo) break;
    if (c.server !== "instamart") continue;
    const up = c.variations.filter((v) => v.price > c.price).sort((a, b) => a.price - b.price)[0];
    if (up && est() - c.price + up.price <= range.hi) Object.assign(c, { spinId: up.spinId, skuId: up.skuId, label: up.label, price: up.price, why: [...c.why, "Upsized to use the budget"] });
  }
  for (const c of imList().sort((a, b) => b.score - a.score)) { if (est() >= range.lo) break; if (fits(c)) take(c); }

  const spares = imList().sort((a, b) => b.score - a.score).slice(0, 8).map((c) => ({ ...c, why: [...c.why] }));
  return { agent: "concierge", range, legs: toLegs(chosen), spares, estTotal: est(), trace,
    rationale: `Picked for ${words.length ? words.join(", ") : "a general surprise"} on a ₹${budget} budget (±${tolerancePct}%: ₹${range.lo}–₹${range.hi}).` };
}

export function toLegs(chosen) {
  const legs = [];
  const imItems = chosen.filter((c) => c.server === "instamart");
  const food = chosen.filter((c) => c.server === "food");
  if (imItems.length) legs.push({ server: "instamart", items: imItems.map((c) => ({ spinId: c.spinId, skuId: c.skuId, productId: c.productId, name: `${c.name} (${c.label})`, img: c.img, price: c.price, quantity: c.qty || 1, why: c.why, must: c.must || null, score: c.score })) });
  if (food.length) legs.push({ server: "food", restaurantId: food[0].restaurantId, restaurantName: food[0].restaurantName, items: food.map((c) => ({ itemId: c.itemId, name: c.name, img: c.img, price: c.price, quantity: c.qty || 1, why: c.why, must: c.must || null, score: c.score })) });
  return legs;
}
