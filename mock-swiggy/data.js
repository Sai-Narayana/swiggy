// Seeded catalogue standing in for mcp-staging.swiggy.com (seeded data, no real orders).
// Prices are illustrative placeholders, not live Swiggy prices. `img` is an emoji used as the
// product image in the mock (real Swiggy responses carry image URLs).

export const SEED_USER = {
  name: "Organiser (demo)",
  swiggyMoneyBalance: 5000,
  addresses: [
    { addressId: "addr_home_01", label: "Home", displayText: "Room 214, Hostel A, North Campus, Bengaluru", lat: 12.9719, lng: 77.5937 },
  ],
};

export const IM_STORE = { storeId: "store_blr_campus_7", name: "Instamart · North Campus", open24x7: true, baseEtaMinutes: 14, prepMinutes: 4 };

// [productId, name, category, img, tags, [[label, price], ...]]
const P = [
  // Cakes & desserts
  ["cake_choc", "Chocolate Truffle Cake", "cakes", "🎂", "chocolate cake birthday", [["500 g", 549], ["1 kg", 949]]],
  ["cake_rv", "Red Velvet Cake", "cakes", "🍰", "red velvet cake birthday anniversary romantic", [["500 g", 599], ["1 kg", 1049]]],
  ["cake_pine", "Pineapple Fresh Cream Cake", "cakes", "🍍", "fruit cake birthday eggless", [["500 g · eggless", 449]]],
  ["cake_bf", "Black Forest Cake", "cakes", "🍒", "chocolate cake birthday classic", [["500 g", 499]]],
  ["cake_cheese", "Blueberry Cheesecake", "cakes", "🫐", "cheesecake dessert cake baking", [["450 g", 699]]],
  ["cup_box", "Cupcake Box", "cakes", "🧁", "cupcake dessert sweet chocolate", [["Box of 6", 349]]],
  ["donut_box", "Glazed Donut Box", "cakes", "🍩", "donut dessert sweet", [["Box of 4", 299]]],
  ["brownie", "Fudge Brownies", "cakes", "🟫", "chocolate brownie dessert", [["Pack of 4", 249]]],
  // Party
  ["candles", "Number & Sparkle Candles", "party", "🕯️", "candles birthday party", [["1 set", 99]]],
  ["balloons", "Happy Birthday Balloon Kit", "party", "🎈", "balloons decor birthday party", [["30 pcs", 249]]],
  ["popper", "Party Poppers", "party", "🎉", "popper party farewell results celebration", [["Pack of 2", 149]]],
  ["fairy", "Warm Fairy Lights", "party", "✨", "lights decor room aesthetic", [["5 m", 199]]],
  ["banner", "Congratulations Banner", "party", "🎊", "banner results farewell party celebration", [["1 pc", 129]]],
  ["capsule", "Party Hats & Masks", "party", "🥳", "party birthday fun", [["Pack of 10", 159]]],
  // Cards & wrap
  ["card", "Greeting Card with Envelope", "gifts", "💌", "card message any", [["1 card", 79]]],
  ["wrap", "Gift Wrap & Ribbon Kit", "gifts", "🎀", "wrap gift any", [["1 kit", 99]]],
  // Chocolate & sweets
  ["ferrero", "Ferrero Rocher Gift Box", "gifts", "🍫", "chocolate gift premium", [["16 pcs", 599], ["4 pcs", 175]]],
  ["celeb", "Celebrations Gift Pack", "gifts", "🎁", "chocolate gift festive", [["1 pack", 199]]],
  ["lindt", "Lindt Excellence Dark 70%", "gifts", "🍫", "chocolate dark premium", [["100 g", 299]]],
  ["kitkat", "KitKat Share Bag", "snacks", "🍫", "chocolate snack", [["Pack of 8", 160]]],
  ["kaju", "Kaju Katli Box", "gifts", "🍬", "sweets mithai traditional festive", [["250 g", 349]]],
  ["gummies", "Fruity Gummies Jar", "snacks", "🍬", "candy sweet fun", [["200 g", 149]]],
  // Coffee & tea
  ["mug", "Ceramic Coffee Mug", "gifts", "☕", "coffee mug gift", [["350 ml", 299]]],
  ["coldbrew", "Cold Brew Coffee Bottles", "snacks", "🧋", "coffee drinks exam caffeine", [["Pack of 4", 240]]],
  ["beans", "Single-origin Coffee Beans", "gifts", "🫘", "coffee beans premium", [["250 g", 449]]],
  ["matcha", "Matcha Green Tea Kit", "gifts", "🍵", "tea matcha wellness", [["30 g", 399]]],
  ["chai", "Masala Chai Gift Tin", "gifts", "🫖", "tea chai traditional", [["200 g", 249]]],
  // Books & study
  ["notebook", "Hardbound Dotted Notebook", "stationery", "📓", "books journal study art writing", [["A5", 249]]],
  ["pens", "Brush Pens Set", "stationery", "🖊️", "art drawing journal stationery", [["12 colours", 299]]],
  ["bookmark", "Metal Bookmark Set", "stationery", "🔖", "books reading", [["Set of 3", 149]]],
  ["puzzle", "500-piece Jigsaw Puzzle", "games", "🧩", "puzzle games books calm", [["1 box", 399]]],
  // Gaming & tech
  ["mouse", "Wireless Gaming Mouse", "tech", "🖱️", "gaming tech", [["1 pc", 699]]],
  ["mousepad", "XL RGB Mouse Pad", "tech", "🌈", "gaming tech aesthetic", [["1 pc", 449]]],
  ["earbuds", "Wireless Earbuds", "tech", "🎧", "music tech gym", [["1 pair", 999]]],
  ["speaker", "Mini Bluetooth Speaker", "tech", "🔊", "music party tech", [["1 pc", 799]]],
  ["cable", "Braided Fast-charge Cable", "tech", "🔌", "tech useful", [["1 m", 249]]],
  ["cards_uno", "UNO Card Game", "games", "🃏", "games party friends", [["1 deck", 199]]],
  // Fitness
  ["shaker", "Protein Shaker Bottle", "fitness", "🥤", "fitness gym protein", [["700 ml", 299]]],
  ["bar", "Protein Bars", "fitness", "💪", "fitness gym protein snack", [["Pack of 6", 450]]],
  ["band", "Resistance Bands Set", "fitness", "🏋️", "fitness gym yoga", [["Set of 5", 399]]],
  ["yogamat", "Yoga Mat", "fitness", "🧘", "yoga fitness wellness", [["6 mm", 699]]],
  // Self-care
  ["lipbalm", "Tinted Lip Balm Duo", "selfcare", "💄", "skincare selfcare beauty", [["2 × 4.5 g", 299]]],
  ["facemask", "Sheet Mask Pack", "selfcare", "🧖", "skincare selfcare spa", [["Pack of 5", 349]]],
  ["candle_s", "Scented Soy Candle", "selfcare", "🕯️", "selfcare aesthetic calm room", [["150 g", 399]]],
  ["handcream", "Shea Hand Cream", "selfcare", "🧴", "skincare selfcare", [["50 ml", 249]]],
  // Plants & home
  ["succulent", "Succulent in Ceramic Pot", "home", "🪴", "plants aesthetic room calm", [["1 pc", 299]]],
  ["moneyplant", "Money Plant Bottle", "home", "🌿", "plants luck room", [["1 pc", 199]]],
  ["roses", "Red Roses Bouquet", "home", "🌹", "flowers romantic anniversary", [["6 stems", 449]]],
  ["sunflower", "Sunflower Bunch", "home", "🌻", "flowers cheerful results", [["5 stems", 399]]],
  ["photoframe", "Polaroid-style Photo Frame", "home", "🖼️", "memories aesthetic farewell friends", [["4×6 in", 249]]],
  // Fun & fandom
  ["teddy", "Soft Teddy Bear", "gifts", "🧸", "cute teddy romantic", [["30 cm", 399]]],
  ["animekey", "Anime Keychain Blind Box", "gifts", "🔑", "anime cute collectible", [["1 pc", 199]]],
  ["stickers", "Laptop Sticker Pack", "gifts", "🌟", "anime aesthetic tech fun", [["50 pcs", 149]]],
  ["cricketball", "Tennis Cricket Ball Set", "sports", "🏏", "cricket sports outdoor", [["Pack of 3", 249]]],
  ["football", "Football Size 5", "sports", "⚽", "football sports outdoor", [["1 pc", 599]]],
  ["jersey", "Team Fan Wristbands", "sports", "🎽", "cricket football sports fan", [["Pair", 149]]],
  // Snacks & drinks
  ["chips", "Party Snack Combo", "snacks", "🍿", "snacks party movie", [["Family pack", 220]]],
  ["nachos", "Nachos & Salsa Kit", "snacks", "🌮", "snacks movie party", [["1 kit", 199]]],
  ["popcorn", "Butter Popcorn Tub", "snacks", "🍿", "movie snacks", [["Large", 179]]],
  ["bubbletea", "Instant Bubble Tea Kit", "snacks", "🧋", "boba drinks sweet", [["2 cups", 299]]],
  ["juice", "Cold-pressed Juice Duo", "snacks", "🧃", "healthy drinks fitness", [["2 × 250 ml", 220]]],
  ["noodles", "Korean Ramen Box", "snacks", "🍜", "ramen korean anime late-night", [["Pack of 4", 280]]],
  ["mithai", "Gulab Jamun Tin", "snacks", "🍮", "sweets mithai traditional", [["1 kg", 299]]],
];

export const IM_PRODUCTS = P.map(([id, name, category, img, tags, vars]) => ({
  productId: `p_${id}`, name, category, img, tags: tags.split(" "),
  variations: vars.map(([label, price], i) => ({ spinId: `spin_${id}_${i}`, skuId: `sku_${id}_${i}`, label, price })),
}));

export const FOOD_RESTAURANTS = [
  { restaurantId: "rest_midnight_bakes", name: "Midnight Bakes", img: "🧁", cuisines: ["Bakery", "Desserts"], open24x7: true, avgPrepMinutes: 15, distanceKm: 2.8, rating: 4.5,
    menu: [
      { itemId: "fi_mb_choc", name: "Death by Chocolate Cake (500 g)", price: 649, img: "🎂", tags: ["chocolate", "cake", "birthday"] },
      { itemId: "fi_mb_bento", name: "Bento Cake with Custom Message", price: 399, img: "🍰", tags: ["cake", "bento", "message", "birthday", "cute"] },
      { itemId: "fi_mb_brownie", name: "Brownie Box (6)", price: 299, img: "🟫", tags: ["chocolate", "brownie", "dessert"] },
      { itemId: "fi_mb_tiramisu", name: "Tiramisu Jar", price: 249, img: "☕", tags: ["coffee", "dessert"] },
    ] },
  { restaurantId: "rest_biryani_house", name: "Hyderabadi Biryani House", img: "🍛", cuisines: ["Biryani", "North Indian"], open24x7: true, avgPrepMinutes: 18, distanceKm: 3.4, rating: 4.3,
    menu: [
      { itemId: "fi_bh_chicken", name: "Chicken Dum Biryani (Serves 2)", price: 449, img: "🍗", tags: ["biryani", "nonveg", "late-night"] },
      { itemId: "fi_bh_veg", name: "Veg Dum Biryani (Serves 2)", price: 349, img: "🍚", tags: ["biryani", "veg", "late-night"] },
      { itemId: "fi_bh_kebab", name: "Kebab Platter", price: 399, img: "🍢", tags: ["kebab", "nonveg", "party"] },
    ] },
  { restaurantId: "rest_campus_pizza", name: "Campus Pizza Co.", img: "🍕", cuisines: ["Pizza", "Italian"], open24x7: false, closesAtHour: 23, avgPrepMinutes: 18, distanceKm: 1.9, rating: 4.2,
    menu: [
      { itemId: "fi_cp_margh", name: "Margherita Pizza (Large)", price: 399, img: "🍕", tags: ["pizza", "veg", "party"] },
      { itemId: "fi_cp_party", name: "Party Combo (2 Pizzas + Garlic Bread)", price: 899, img: "🍕", tags: ["pizza", "party"] },
      { itemId: "fi_cp_pasta", name: "White Sauce Pasta", price: 299, img: "🍝", tags: ["pasta", "italian"] },
    ] },
  { restaurantId: "rest_night_owl", name: "Night Owl Momos", img: "🥟", cuisines: ["Chinese", "Momos"], open24x7: true, avgPrepMinutes: 12, distanceKm: 2.1, rating: 4.4,
    menu: [
      { itemId: "fi_no_momo", name: "Steamed Momos (12 pcs)", price: 229, img: "🥟", tags: ["momos", "chinese", "late-night"] },
      { itemId: "fi_no_noodles", name: "Hakka Noodles", price: 199, img: "🍜", tags: ["noodles", "chinese", "ramen"] },
      { itemId: "fi_no_combo", name: "Momo + Noodles Combo", price: 379, img: "🥢", tags: ["momos", "chinese", "party"] },
    ] },
  { restaurantId: "rest_boba_bar", name: "Boba Bar", img: "🧋", cuisines: ["Beverages", "Desserts"], open24x7: false, closesAtHour: 24, avgPrepMinutes: 8, distanceKm: 1.5, rating: 4.6,
    menu: [
      { itemId: "fi_bb_brown", name: "Brown Sugar Boba (2)", price: 358, img: "🧋", tags: ["boba", "drinks", "sweet"] },
      { itemId: "fi_bb_matcha", name: "Matcha Boba Latte", price: 199, img: "🍵", tags: ["boba", "matcha", "tea"] },
    ] },
  { restaurantId: "rest_waffle", name: "The Waffle Lab", img: "🧇", cuisines: ["Desserts"], open24x7: true, avgPrepMinutes: 10, distanceKm: 2.4, rating: 4.4,
    menu: [
      { itemId: "fi_wl_nutella", name: "Nutella Waffle", price: 229, img: "🧇", tags: ["chocolate", "dessert", "waffle", "sweet"] },
      { itemId: "fi_wl_box", name: "Mini Waffle Party Box", price: 449, img: "🧇", tags: ["dessert", "party", "sweet"] },
    ] },
  { restaurantId: "rest_healthy", name: "Green Bowl Co.", img: "🥗", cuisines: ["Healthy", "Salads"], open24x7: false, closesAtHour: 22, avgPrepMinutes: 12, distanceKm: 2.0, rating: 4.1,
    menu: [
      { itemId: "fi_gb_bowl", name: "High-protein Paneer Bowl", price: 329, img: "🥗", tags: ["healthy", "fitness", "protein", "veg"] },
      { itemId: "fi_gb_smoothie", name: "Peanut Butter Smoothie", price: 199, img: "🥤", tags: ["fitness", "protein", "drinks"] },
    ] },
  { restaurantId: "rest_south_tiffin", name: "Udupi Tiffin Corner", img: "🥞", cuisines: ["South Indian"], open24x7: false, closesAtHour: 23, avgPrepMinutes: 10, distanceKm: 1.2, rating: 4.3,
    menu: [
      { itemId: "fi_ut_dosa", name: "Ghee Roast Dosa", price: 149, img: "🥞", tags: ["dosa", "southindian", "veg"] },
      { itemId: "fi_ut_filter", name: "Filter Coffee (2)", price: 90, img: "☕", tags: ["coffee", "southindian"] },
    ] },
];
