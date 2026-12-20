// WhatsApp message copy (isomorphic). Kept separate so the template text and the demo preview match.

const list = (names) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export function contributors(b) {
  const org = b.pool.members.find((m) => m.organiser);
  const friends = b.pool.members.filter((m) => !m.organiser && m.paid && m.share > 0).map((m) => m.short || m.name);
  return { organiser: org.name, organiserShort: org.short || org.name, friends };
}

// Sent about 10 minutes before arrival: no names, so the surprise holds.
export function headsUpText(b, etaMin) {
  return `Hi ${b.recipientName}! 🎁 Something special is arriving for you at ${b.dropPoint.label || b.dropPoint.displayText} in about ${etaMin} minutes. Please head there to collect it.`;
}

// Sent on delivery: reveals who planned it and who chipped in.
export function revealText(b) {
  const c = contributors(b);
  const who = c.friends.length ? `${c.organiser} planned this surprise, with ${list(c.friends)} chipping in` : `${c.organiser} planned and gifted this surprise`;
  return `🎉 Surprise, ${b.recipientName}! ${who}.${b.message ? `\n\nTheir message: “${b.message}”` : ""}\n\nDelivered by Swiggy via Little Surprise.`;
}

// Template parameters for the approved WhatsApp template `surprise_reveal`:
// "🎉 Surprise, {{1}}! {{2}} planned this surprise{{3}}. Their message: “{{4}}” Delivered by Swiggy via Little Surprise."
export function revealTemplateParams(b) {
  const c = contributors(b);
  return [b.recipientName, c.organiser, c.friends.length ? `, with ${list(c.friends)} chipping in` : "", b.message || "Have a great day!"];
}

export const waLink = (phone, text) => `https://wa.me/${String(phone || "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
