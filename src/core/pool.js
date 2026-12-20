// Pool ledger (prototype = simulated escrow). Production: Swiggy-native prepaid group payment
// via an RBI-authorised payment aggregator; the app itself should never hold funds.
//
// Money flow in the prototype (stated plainly so judges see it):
//   friends --UPI--> escrow ledger --(on delivery)--> reimburses organiser
//   organiser's Swiggy Money (SwiggyPay) pays Swiggy at dispatch.

export function splitShares(total, people, mode = "equal", custom = {}) {
  if (mode === "custom") return people.map((p) => ({ ...p, share: Math.round(custom[p.id] ?? 0) }));
  const base = Math.floor(total / people.length);
  let rem = total - base * people.length;
  // Organiser (index 0) absorbs rounding remainder.
  return people.map((p, i) => ({ ...p, share: base + (i === 0 ? rem : 0) }));
}

export function poolStatus(pool) {
  const due = pool.members.reduce((s, m) => s + m.share, 0);
  const paid = pool.members.filter((m) => m.paid).reduce((s, m) => s + m.share, 0);
  return { due, paid, pct: due ? Math.round((paid / due) * 100) : 0, funded: paid >= due && due > 0,
    unpaid: pool.members.filter((m) => !m.paid).map((m) => m.name) };
}

export function refundAll(pool, reason) {
  const refunds = pool.members.filter((m) => m.paid).map((m) => ({ to: m.name, amount: m.share, reason }));
  pool.members.forEach((m) => { m.refunded = m.paid; m.paid = false; });
  pool.escrow = 0;
  return refunds;
}
