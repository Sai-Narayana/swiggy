// Seeded catalogue standing in for mcp-staging.swiggy.com (which serves seeded data, no real orders).
// Prices are illustrative placeholders, not live Swiggy prices.

export const SEED_USER = {
  name: "Organiser (demo)",
  swiggyMoneyBalance: 3000,
  addresses: [
    { addressId: "addr_home_01", label: "Home", displayText: "Room 214, Hostel A, Campus Road, Bengaluru", lat: 12.9719, lng: 77.5937 },
  ],
};

// Instamart dark store near campus. etaMinutes = typical store→door time at off-peak.
export const IM_STORE = { storeId: "store_blr_campus_7", name: "Instamart · Campus Dark Store", open24x7: true, baseEtaMinutes: 14, prepMinutes: 4 };

export const IM_PRODUCTS = [
  { productId: "p_cake_choc", name: "Chocolate Truffle Cake", category: "cakes", tags: ["chocolate", "cake", "birthday"],
    variations: [ { spinId: "spin_cake_choc_500", skuId: "sku_501", label: "500 g", price: 549 }, { spinId: "spin_cake_choc_1k", skuId: "sku_502", label: "1 kg", price: 949 } ] },
  { productId: "p_cake_redvelvet", name: "Red Velvet Cake", category: "cakes", tags: ["red velvet", "cake", "birthday", "anniversary"],
    variations: [ { spinId: "spin_cake_rv_500", skuId: "sku_511", label: "500 g", price: 599 } ] },
  { productId: "p_cake_pineapple", name: "Pineapple Fresh Cream Cake", category: "cakes", tags: ["fruit", "cake", "birthday", "eggless"],
    variations: [ { spinId: "spin_cake_pine_500", skuId: "sku_521", label: "500 g · eggless", price: 449 } ] },
  { productId: "p_candles", name: "Number & Sparkle Candles Set", category: "party", tags: ["candles", "birthday"],
    variations: [ { spinId: "spin_candles", skuId: "sku_601", label: "1 set", price: 99 } ] },
  { productId: "p_balloons", name: "Happy Birthday Balloon Kit", category: "party", tags: ["balloons", "decor", "birthday"],
    variations: [ { spinId: "spin_balloons", skuId: "sku_611", label: "30 pcs", price: 249 } ] },
  { productId: "p_popper", name: "Party Poppers", category: "party", tags: ["popper", "party", "farewell", "results"],
    variations: [ { spinId: "spin_popper", skuId: "sku_621", label: "Pack of 2", price: 149 } ] },
  { productId: "p_card", name: "Greeting Card with Envelope", category: "gifts", tags: ["card", "message"],
    variations: [ { spinId: "spin_card", skuId: "sku_701", label: "1 card", price: 79 } ] },
  { productId: "p_ferrero", name: "Ferrero Rocher Gift Box", category: "gifts", tags: ["chocolate", "gift"],
    variations: [ { spinId: "spin_ferrero_16", skuId: "sku_711", label: "16 pcs", price: 599 }, { spinId: "spin_ferrero_4", skuId: "sku_712", label: "4 pcs", price: 175 } ] },
  { productId: "p_celebrations", name: "Celebrations Assorted Gift Pack", category: "gifts", tags: ["chocolate", "gift", "festive"],
    variations: [ { spinId: "spin_celeb", skuId: "sku_721", label: "1 pack", price: 199 } ] },
  { productId: "p_mug", name: "Ceramic Coffee Mug", category: "gifts", tags: ["coffee", "gift", "mug"],
    variations: [ { spinId: "spin_mug", skuId: "sku_731", label: "350 ml", price: 299 } ] },
  { productId: "p_teddy", name: "Soft Teddy Bear", category: "gifts", tags: ["teddy", "gift", "cute"],
    variations: [ { spinId: "spin_teddy", skuId: "sku_741", label: "30 cm", price: 399 } ] },
  { productId: "p_coldcoffee", name: "Cold Coffee Bottles", category: "snacks", tags: ["coffee", "drinks", "exam"],
    variations: [ { spinId: "spin_cc_4", skuId: "sku_801", label: "Pack of 4", price: 180 } ] },
  { productId: "p_chips", name: "Party Snack Combo", category: "snacks", tags: ["snacks", "party"],
    variations: [ { spinId: "spin_snacks", skuId: "sku_811", label: "Family pack", price: 220 } ] },
];

export const FOOD_RESTAURANTS = [
  { restaurantId: "rest_midnight_bakes", name: "Midnight Bakes (24x7)", cuisines: ["Bakery", "Desserts"], open24x7: true, avgPrepMinutes: 15, distanceKm: 2.8,
    menu: [
      { itemId: "fi_mb_choc", name: "Death by Chocolate Cake (500 g)", price: 649, tags: ["chocolate", "cake"] },
      { itemId: "fi_mb_bento", name: "Bento Cake with Custom Message", price: 399, tags: ["cake", "bento", "message"] },
      { itemId: "fi_mb_brownie", name: "Brownie Box (6)", price: 299, tags: ["chocolate", "brownie"] },
    ] },
  { restaurantId: "rest_campus_pizza", name: "Campus Pizza Co.", cuisines: ["Pizza"], open24x7: false, closesAtHour: 23, avgPrepMinutes: 18, distanceKm: 1.9,
    menu: [
      { itemId: "fi_cp_margh", name: "Margherita Pizza (Large)", price: 399, tags: ["pizza"] },
      { itemId: "fi_cp_party", name: "Party Combo (2 Pizzas + Garlic Bread)", price: 899, tags: ["pizza", "party"] },
    ] },
];
