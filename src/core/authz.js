// Surprise Authorisation: the organiser approves cart contents, total and drop address once.
// We store a hash of (lines + addressId) and an approved ceiling. At dispatch, if the rebuilt cart's
// hash differs (item removed / quantity reduced / address changed) or the total exceeds the ceiling,
// the order is NOT placed and the organiser must re-approve. This mirrors Swiggy's rule that checkout
// follows explicit confirmation of cart, total and address, and re-confirmation if any change.

export async function sha256(text) {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function normaliseLines(server, cart) {
  const lines = server === "instamart"
    ? cart.items.map((i) => ({ id: i.spinId, q: i.quantity }))
    : cart.items.map((i) => ({ id: i.item_id, q: i.quantity }));
  return lines.sort((a, b) => a.id.localeCompare(b.id));
}

export async function authHash(server, cart, addressId) {
  return sha256(JSON.stringify({ server, lines: normaliseLines(server, cart), addressId }));
}

export const cartTotal = (server, cart) => (server === "instamart" ? cart.cartTotal : cart.total);

export async function verify(auth, server, cart, addressId) {
  const hash = await authHash(server, cart, addressId);
  const total = cartTotal(server, cart);
  const reasons = [];
  if (hash !== auth.hash) reasons.push("cart items or address changed since approval");
  if (total > auth.ceiling) reasons.push(`total ₹${total} exceeds approved ceiling ₹${auth.ceiling}`);
  return { ok: reasons.length === 0, reasons, total, hash };
}
