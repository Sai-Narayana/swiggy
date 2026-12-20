// WhatsApp message copy (isomorphic). Kept separate so the template text and the demo preview match.

const list = (names) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export function contributors(b) {
  const org = b.pool.members.find((m) => m.organiser);
  const friends = b.pool.members.filter((m) => !m.organiser && m.paid && m.share > 0).map((m) => m.short || m.name);
  return { organiser: org.name, organiserShort: org.short || org.name, friends };
}

const clock12 = (ts) => { const d = new Date(ts + 5.5 * 3600_000); let h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, "0"); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${h}:${m} ${ap}`; };

// Sent right after the order(s) go to Swiggy: who planned it, who chipped in, where and when it arrives.
export function revealText(b) {
  const c = contributors(b);
  const who = c.friends.length ? `${c.organiser} planned a surprise for you, with ${list(c.friends)} chipping in` : `${c.organiser} planned a surprise for you`;
  return `🎉 Surprise, ${b.recipientName}! ${who}. It's on its way to ${b.dropPoint.label || b.dropPoint.displayText} and arrives around ${clock12(b.target)}.${b.message ? `\n\nTheir message: “${b.message}”` : ""}\n\nDelivered by Swiggy via Little Surprise.`;
}

// Parameters for the approved WhatsApp template `surprise_reveal`:
// "🎉 Surprise, {{1}}! {{2}} planned a surprise for you{{3}}. It's on its way to {{4}} and arrives around {{5}}. Their message: “{{6}}” Delivered by Swiggy via Little Surprise."
export function revealTemplateParams(b) {
  const c = contributors(b);
  return [b.recipientName, c.organiser, c.friends.length ? `, with ${list(c.friends)} chipping in` : "", b.dropPoint.label || b.dropPoint.displayText, clock12(b.target), b.message || "Have a great day!"];
}

export const waLink = (phone, text) => `https://wa.me/${String(phone || "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
