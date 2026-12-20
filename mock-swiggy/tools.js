// Mock implementations of Swiggy MCP tools, mirroring the documented names, camelCase params,
// and the { success, data } / { success:false, error:{message} } envelope read from structuredContent.
// Isomorphic: used by the MCP server (Node) and by the standalone browser demo.
import { SEED_USER, IM_STORE, IM_PRODUCTS, FOOD_RESTAURANTS } from "./data.js";

const FOOD_CART_CAP = 1000; // Builders Club v1 Food cap (order-food recipe)
const MIN = 60_000;

let seq = 1;
const id = (p) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;

// Traffic multiplier by hour of day (IST). Night is fast, evening peak is slow.
export function trafficFactor(hour) {
  if (hour >= 0 && hour < 6) return 0.8;
  if (hour >= 18 && hour < 22) return 1.45;
  if (hour >= 8 && hour < 11) return 1.25;
  return 1.0;
}
const istHour = (ts) => new Date(ts + 5.5 * 3600_000).getUTCHours();

export function createMockSwiggy({ now = () => Date.now(), seed = 7 } = {}) {
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);

  const state = {
    balance: SEED_USER.swiggyMoneyBalance,
    addresses: SEED_USER.addresses.map((a) => ({ ...a })),
    imCart: { items: [], addressId: null },
    foodCart: { restaurantId: null, items: [] },
    orders: [], // both servers; server field distinguishes
    priceDrift: {}, // spinId -> delta (used to demo Surprise Authorisation mismatch)
    stockOut: new Set(),
  };

  const ok = (data) => ({ success: true, data });
  const err = (message) => ({ success: false, error: { message } });
  const findSku = (spinId) => {
    for (const p of IM_PRODUCTS) for (const v of p.variations) if (v.spinId === spinId) return { p, v };
    return null;
  };
  const price = (v) => v.price + (state.priceDrift[v.spinId] || 0);
  const addr = (addressId) => state.addresses.find((a) => a.addressId === addressId);

  function imCartView() {
    const lines = state.imCart.items.map((i) => {
      const f = findSku(i.spinId);
      return { spinId: i.spinId, skuId: f.v.skuId, imageEmoji: f.p.img, name: `${f.p.name} (${f.v.label})`, quantity: i.quantity, unitPrice: price(f.v), total: price(f.v) * i.quantity };
    });
    const itemTotal = lines.reduce((s, l) => s + l.total, 0);
    const deliveryFee = itemTotal >= 499 ? 0 : 30;
    const handlingFee = 9;
    const eta = Math.round(IM_STORE.baseEtaMinutes * trafficFactor(istHour(now())));
    return { storeId: IM_STORE.storeId, storeName: IM_STORE.name, items: lines,
      bill: { itemTotal, deliveryFee, handlingFee, toPay: itemTotal + deliveryFee + handlingFee },
      cartTotal: itemTotal + deliveryFee + handlingFee, selectedAddressId: state.imCart.addressId,
      deliveryEtaMinutes: eta, prepMinutes: IM_STORE.prepMinutes };
  }

  function foodCartView() {
    const r = FOOD_RESTAURANTS.find((x) => x.restaurantId === state.foodCart.restaurantId);
    const lines = state.foodCart.items.map((i) => {
      const m = r.menu.find((x) => x.itemId === i.itemId);
      return { item_id: m.itemId, imageEmoji: m.img, name: m.name, quantity: i.quantity, final_price: m.price, total: m.price * i.quantity };
    });
    const subtotal = lines.reduce((s, l) => s + l.total, 0);
    const total = subtotal ? subtotal + 25 + Math.round(subtotal * 0.05) : 0;
    const travel = r ? Math.round(r.distanceKm * 3.2 * trafficFactor(istHour(now()))) : 0;
    return { restaurantId: r?.restaurantId ?? null, restaurantName: r?.name ?? null, items: lines, subtotal, total,
      estimatedDeliveryMinutes: r ? r.avgPrepMinutes + travel : null, prepMinutes: r?.avgPrepMinutes ?? null, travelMinutes: travel };
  }

  function placeOrder(server, { addressId, paymentMethod, total, items, legEta, prep, extra }) {
    if (!addr(addressId)) return err("Invalid addressId. Call get_addresses and pass a returned addressId.");
    if (paymentMethod === "SwiggyPay") {
      if (state.balance < total) return err("Swiggy Money debit failed: insufficient balance. Nothing was charged. Ask the user to top up or choose another method.");
      state.balance -= total;
    } else if (paymentMethod === "UPI") {
      // Real flow returns PENDING_PAYMENT and needs the user to approve in a UPI app; not usable unattended.
      const o = { orderId: id("ord"), server, status: "PENDING_PAYMENT", paasId: id("paas"), transactionId: id("txn") };
      state.orders.push({ ...o, addressId, total, placedAt: now(), items });
      return ok({ ...o, paymentMethod: "UPI", bridgeUrl: "https://example.invalid/upi-bridge", pollingIntervalInMs: 3000, maxTimeToPollForInMs: 300000 });
    }
    const jitter = 0.85 + rand() * 0.25; // actual vs quoted ETA
    const actualMin = Math.max(6, Math.round(legEta * jitter));
    const o = { orderId: id("ord"), server, status: "PLACED", paymentMethod: paymentMethod || "COD", addressId, total, items,
      placedAt: now(), prepMinutes: prep, quotedEtaMinutes: legEta, actualEtaMinutes: actualMin, ...extra };
    state.orders.push(o);
    return ok({ orderId: o.orderId, status: "PLACED", normalizedStatus: "placed", paymentMethod: o.paymentMethod, cartTotal: total, totalAmount: total,
      addressId, deliveryAddress: addr(addressId).displayText, estimatedDelivery: new Date(o.placedAt + actualMin * MIN).toISOString() });
  }

  function orderProgress(o) {
    const el = (now() - o.placedAt) / MIN;
    const total = o.actualEtaMinutes;
    const left = Math.max(0, Math.round(total - el));
    let status = "PLACED";
    if (el >= total) status = "DELIVERED";
    else if (el >= o.prepMinutes + 2) status = left <= 3 ? "ARRIVING" : "OUT_FOR_DELIVERY";
    else if (el >= o.prepMinutes) status = "PICKED_UP";
    else if (el >= 1) status = "PREPARING";
    return { orderId: o.orderId, status, etaMinutes: status === "DELIVERED" ? 0 : left,
      deliveredAt: status === "DELIVERED" ? new Date(o.placedAt + total * MIN).toISOString() : null,
      trackUrl: `https://www.swiggy.com/track-order/${o.orderId}` };
  }

  const tools = {
    // ---------- shared / address ----------
    get_addresses: () => ok({ addresses: state.addresses, page: 1, hasMore: false }),
    create_address: ({ displayText, label = "Other", lat, lng }) => {
      if (!displayText) return err("displayText is required");
      const a = { addressId: id("addr"), label, displayText, lat: lat ?? 12.9716, lng: lng ?? 77.5946 };
      state.addresses.push(a);
      return ok(a);
    },
    delete_address: ({ addressId }) => {
      const before = state.addresses.length;
      state.addresses = state.addresses.filter((a) => a.addressId !== addressId);
      return before === state.addresses.length ? err("Address not found") : ok({ deleted: true, addressId });
    },
    get_payment_options: () => ok({
      allMethods: [ { id: "SwiggyPay", displayName: "Swiggy Money" }, { id: "UPI", displayName: "UPI" }, { id: "COD", displayName: "Cash" } ],
      swiggyMoney: { available: true, id: "SwiggyPay", displayName: "Swiggy Money" },
      platforms: { mobile: { methods: [ { id: "gpay://upi/", name: "Google Pay" }, { id: "phonepe://pay", name: "PhonePe" } ] }, desktop: { methods: [ { id: "pay_with_qr", name: "Scan QR" } ] } },
      cod: { available: true }, placeOrderToolName: "checkout" }),

    // ---------- Instamart ----------
    search_products: ({ query = "", addressId }) => {
      const q = query.toLowerCase().split(/\s+/).filter(Boolean);
      const score = (p) => q.reduce((n, w) => n + (p.tags.includes(w) ? 2 : 0) + (p.name.toLowerCase().includes(w) ? 1 : 0) + (p.category === w ? 1 : 0), 0);
      const products = IM_PRODUCTS.map((p) => ({ p, s: score(p) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 12)
        .map(({ p }) => ({ productId: p.productId, name: p.name, category: p.category, imageEmoji: p.img, tags: p.tags,
          variations: p.variations.map((v) => ({ spinId: v.spinId, skuId: v.skuId, label: v.label, price: price(v), inStock: !state.stockOut.has(v.spinId) })) }));
      return ok({ products, storeId: IM_STORE.storeId, addressId: addressId ?? null, availableFilters: [] });
    },
    update_cart: ({ items, selectedAddressId }) => {
      if (!Array.isArray(items) || !items.length) return err("items must contain at least one item");
      const removedOutOfStockItems = [];
      const clean = [];
      for (const i of items) {
        const f = findSku(i.spinId);
        if (!f) return err(`Unknown spinId ${i.spinId}. Use SKU-level spinId from search_products.`);
        if (state.stockOut.has(i.spinId)) { removedOutOfStockItems.push(i.spinId); continue; }
        clean.push({ spinId: i.spinId, quantity: Math.min(i.quantity || 1, 5) });
      }
      state.imCart = { items: clean, addressId: selectedAddressId ?? state.imCart.addressId };
      return ok({ ...imCartView(), reducedQuantityItems: [], removedOutOfStockItems });
    },
    get_cart: () => ok(imCartView()),
    clear_cart: () => { state.imCart = { items: [], addressId: null }; return ok({ cleared: true }); },
    checkout: ({ addressId, paymentMethod }) => {
      const c = imCartView();
      if (!c.items.length) return err("Cart is empty");
      const r = placeOrder("instamart", { addressId, paymentMethod, total: c.cartTotal, items: c.items,
        legEta: c.deliveryEtaMinutes + c.prepMinutes, prep: c.prepMinutes });
      if (r.success && r.data.status === "PLACED") state.imCart = { items: [], addressId: null };
      return r;
    },
    get_orders: () => ok({ orders: state.orders.filter((o) => o.server === "instamart").map((o) => ({ orderId: o.orderId, status: o.status === "PLACED" ? orderProgress(o).status : o.status, total: o.total })) }),
    track_order: ({ orderId }) => {
      const o = state.orders.find((x) => x.orderId === orderId && x.server === "instamart");
      return o ? ok(orderProgress(o)) : err("Order not found");
    },

    // ---------- Food ----------
    search_restaurants: ({ query = "" }) => {
      const q = query.toLowerCase().split(/\s+/).filter(Boolean);
      const h = istHour(now());
      const list = FOOD_RESTAURANTS.filter((r) => !q.length || q.some((w) => r.name.toLowerCase().includes(w) || r.cuisines.some((c) => c.toLowerCase().includes(w)) || r.menu.some((m) => m.tags.includes(w))))
        .map((r) => ({ id: r.restaurantId, name: r.name, imageEmoji: r.img, cuisines: r.cuisines, distanceKm: r.distanceKm, rating: r.rating,
          isOpen: r.open24x7 || h < (r.closesAtHour ?? 24), open24x7: r.open24x7, closesAtHour: r.closesAtHour ?? null, avgPrepMinutes: r.avgPrepMinutes }));
      return ok({ restaurants: list });
    },
    search_menu: ({ query = "", restaurantId }) => {
      const q = query.toLowerCase().split(/\s+/).filter(Boolean);
      const items = [];
      for (const r of FOOD_RESTAURANTS) {
        if (restaurantId && r.restaurantId !== restaurantId) continue;
        for (const m of r.menu) if (!q.length || q.some((w) => m.name.toLowerCase().includes(w) || m.tags.includes(w)))
          items.push({ itemId: m.itemId, name: m.name, price: m.price, imageEmoji: m.img, tags: m.tags, restaurantId: r.restaurantId, restaurantName: r.name });
      }
      return ok({ items });
    },
    update_food_cart: ({ restaurantId, cartItems }) => {
      const r = FOOD_RESTAURANTS.find((x) => x.restaurantId === restaurantId);
      if (!r) return err("Unknown restaurantId");
      state.foodCart = { restaurantId, items: (cartItems || []).map((i) => ({ itemId: i.menu_item_id ?? i.itemId, quantity: i.quantity || 1 })) };
      return ok(foodCartView());
    },
    get_food_cart: () => ok(foodCartView()),
    flush_food_cart: () => { state.foodCart = { restaurantId: null, items: [] }; return ok({ flushed: true }); },
    place_food_order: ({ addressId, paymentMethod, noteToRestaurant }) => {
      const c = foodCartView();
      if (!c.items.length) return err("Food cart is empty");
      if (c.total > FOOD_CART_CAP) return err(`Cart exceeds ₹${FOOD_CART_CAP} cap for Builders Club orders. Reduce items.`);
      const r = placeOrder("food", { addressId, paymentMethod, total: c.total, items: c.items, legEta: c.estimatedDeliveryMinutes, prep: c.prepMinutes, extra: { noteToRestaurant } });
      if (r.success && r.data.status === "PLACED") state.foodCart = { restaurantId: null, items: [] };
      return r;
    },
    get_food_orders: ({ activeOnly } = {}) => ok({ orders: state.orders.filter((o) => o.server === "food").map((o) => ({ orderId: o.orderId, status: orderProgress(o).status, total: o.total }))
      .filter((o) => !activeOnly || o.status !== "DELIVERED") }),
    track_food_order: ({ orderId }) => {
      const o = state.orders.find((x) => x.orderId === orderId && x.server === "food");
      return o ? ok(orderProgress(o)) : err("Order not found");
    },
    get_food_delivery_status: ({ orderId }) => {
      const o = state.orders.find((x) => x.orderId === orderId && x.server === "food");
      if (!o) return err("Order not found");
      const p = orderProgress(o);
      return ok({ ...p, deliveryBy: new Date(o.placedAt + o.actualEtaMinutes * MIN).toISOString(), terminal: p.status === "DELIVERED", pollIntervalSec: 10 });
    },
  };

  // Which server each tool lives on (shared payment/address tools exist on both).
  const SERVERS = {
    instamart: ["get_addresses", "create_address", "delete_address", "get_payment_options", "search_products", "update_cart", "get_cart", "clear_cart", "checkout", "get_orders", "track_order"],
    food: ["get_addresses", "create_address", "delete_address", "get_payment_options", "search_restaurants", "search_menu", "update_food_cart", "get_food_cart", "flush_food_cart", "place_food_order", "get_food_orders", "track_food_order", "get_food_delivery_status"],
  };

  // Dev-only levers for demoing failure paths (not Swiggy tools).
  const dev = {
    setPriceDrift: (spinId, delta) => { state.priceDrift[spinId] = delta; },
    setStockOut: (spinId, out = true) => { out ? state.stockOut.add(spinId) : state.stockOut.delete(spinId); },
    setBalance: (b) => { state.balance = b; },
    getBalance: () => state.balance,
  };

  async function call(server, name, args = {}) {
    if (!SERVERS[server]?.includes(name)) return err(`Tool ${name} is not on the ${server} server`);
    return tools[name](args);
  }

  return { call, tools, SERVERS, dev, state };
}
