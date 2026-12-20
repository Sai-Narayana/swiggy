// App-side demo data (not Swiggy data): people, interests, drop points, past surprises.
// All names are fictional sample data.

export const INTERESTS = [
  { id: "chocolate", label: "Chocolate", img: "🍫" }, { id: "coffee", label: "Coffee", img: "☕" }, { id: "tea", label: "Tea", img: "🍵" },
  { id: "books", label: "Books", img: "📚" }, { id: "art", label: "Art & journaling", img: "🎨" }, { id: "gaming", label: "Gaming", img: "🎮" },
  { id: "music", label: "Music", img: "🎧" }, { id: "fitness", label: "Fitness", img: "💪" }, { id: "yoga", label: "Yoga", img: "🧘" },
  { id: "skincare", label: "Skincare", img: "🧴" }, { id: "plants", label: "Plants", img: "🪴" }, { id: "flowers", label: "Flowers", img: "🌻" },
  { id: "anime", label: "Anime", img: "🍥" }, { id: "cricket", label: "Cricket", img: "🏏" }, { id: "football", label: "Football", img: "⚽" },
  { id: "movie", label: "Movie nights", img: "🍿" }, { id: "boba", label: "Bubble tea", img: "🧋" }, { id: "biryani", label: "Biryani", img: "🍛" },
  { id: "pizza", label: "Pizza", img: "🍕" }, { id: "momos", label: "Momos", img: "🥟" }, { id: "dessert", label: "Desserts", img: "🍰" },
  { id: "sweets", label: "Indian sweets", img: "🍬" }, { id: "aesthetic", label: "Room decor", img: "✨" }, { id: "cute", label: "Cute stuff", img: "🧸" },
  { id: "healthy", label: "Healthy food", img: "🥗" }, { id: "southindian", label: "South Indian", img: "🥞" },
];

export const OCCASIONS = [
  { id: "birthday", label: "Birthday", img: "🎂" }, { id: "results", label: "Results day", img: "🎓" }, { id: "farewell", label: "Farewell", img: "👋" },
  { id: "anniversary", label: "Anniversary", img: "💞" }, { id: "exam", label: "Exam week", img: "📖" }, { id: "justbecause", label: "Just because", img: "💛" },
];

export const RECIPIENTS = [
  { id: "r_aditi", phone: "+91 90000 00001", name: "Aditi Rao", short: "Aditi", interests: ["chocolate", "coffee", "books", "plants"], note: "Final-year CSE, lives on coffee", dropId: "d_hostelB" },
  { id: "r_rohan", phone: "+91 90000 00002", name: "Rohan Mehta", short: "Rohan", interests: ["cricket", "gaming", "biryani", "movie"], note: "Hostel cricket captain", dropId: "d_hostelA" },
  { id: "r_priya", phone: "+91 90000 00003", name: "Priya Nair", short: "Priya", interests: ["skincare", "flowers", "dessert", "aesthetic"], note: "Decorates every room she lives in", dropId: "d_girlsC" },
  { id: "r_karthik", phone: "+91 90000 00004", name: "Karthik S", short: "Karthik", interests: ["fitness", "healthy", "music", "coffee"], note: "6 am gym, every day", dropId: "d_sports" },
  { id: "r_ananya", phone: "+91 90000 00005", name: "Ananya Das", short: "Ananya", interests: ["anime", "boba", "art", "cute"], note: "Sketchbook always in her bag", dropId: "d_girlsC" },
  { id: "r_dev", phone: "+91 90000 00006", name: "Dev Patel", short: "Dev", interests: ["momos", "football", "music", "movie"], note: "Plays FIFA at 2 am", dropId: "d_library" },
];

export const FRIENDS = [
  { id: "f_sneha", name: "Sneha Kulkarni", short: "Sneha", newUser: false },
  { id: "f_arjun", name: "Arjun Verma", short: "Arjun", newUser: true },
  { id: "f_meera", name: "Meera Iyer", short: "Meera", newUser: false },
  { id: "f_kabir", name: "Kabir Singh", short: "Kabir", newUser: false },
  { id: "f_zoya", name: "Zoya Khan", short: "Zoya", newUser: true },
  { id: "f_vikram", name: "Vikram Reddy", short: "Vikram", newUser: false },
  { id: "f_isha", name: "Isha Gupta", short: "Isha", newUser: false },
  { id: "f_nikhil", name: "Nikhil Joshi", short: "Nikhil", newUser: true },
];

export const DROP_POINTS = [
  { id: "d_hostelB", label: "Hostel B main gate", displayText: "Hostel B main gate, North Campus, Bengaluru", lat: 12.9716, lng: 77.5946, hint: "Security desk accepts deliveries 24×7" },
  { id: "d_hostelA", label: "Hostel A reception", displayText: "Hostel A reception, North Campus, Bengaluru", lat: 12.9719, lng: 77.5937, hint: "Reception closes at 11 pm, rider waits at gate after" },
  { id: "d_girlsC", label: "Girls Hostel C visitor gate", displayText: "Girls Hostel C visitor gate, South Campus, Bengaluru", lat: 12.9702, lng: 77.5961, hint: "Recipient must collect at the gate after 10 pm" },
  { id: "d_library", label: "Central Library entrance", displayText: "Central Library entrance, Main Campus, Bengaluru", lat: 12.9724, lng: 77.5952, hint: "Open till 2 am during exams" },
  { id: "d_sports", label: "Sports Complex gate 2", displayText: "Sports Complex gate 2, Main Campus, Bengaluru", lat: 12.9731, lng: 77.5929, hint: "Good for early-morning surprises" },
];

export const ORGANISER = { id: "org", name: "Rahul Sharma", short: "Rahul" };

export const PAST_SURPRISES = [
  { id: "past_1", recipient: "Meera Iyer", occasion: "Birthday", when: "12 Nov 2026, 12:00 AM", total: 1380, people: 5, onTime: true, delta: "4 min early", items: "Red Velvet Cake, candles, roses, card" },
  { id: "past_2", recipient: "Kabir Singh", occasion: "Results day", when: "28 Oct 2026, 6:00 PM", total: 860, people: 3, onTime: true, delta: "1 min early", items: "Sunflowers, poppers, cold brew pack" },
  { id: "past_3", recipient: "Zoya Khan", occasion: "Farewell", when: "02 Oct 2026, 9:30 PM", total: 1120, people: 6, onTime: true, delta: "on the dot", items: "Photo frame, cupcake box, card" },
];

export const OCCASION_MUSTS = {
  birthday: ["cake", "candles", "card"],
  results: ["popper", "card", "banner"],
  farewell: ["card", "photoframe", "dessert"],
  anniversary: ["cake", "flowers", "card"],
  exam: ["coffee", "snack", "card"],
  justbecause: ["card"],
};
