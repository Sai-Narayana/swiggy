// Pool (prototype = simulated escrow). Production: Swiggy-native group payment via an
// RBI-authorised payment aggregator; the app itself should never hold funds.
//
// Flow
//   solo:  organiser pays the whole amount → funded.
//   split: REQUESTS  – each invited friend Accepts or Declines (chipping in is optional)
//          PAYMENTS  – once everyone has replied, shares lock among organiser + accepted friends;
//                      each pays their share (UPI, simulated)
//          FUNDED    – 100% paid → booking confirmed
//   At any point the organiser can "Pay the full amount": they cover everything still unpaid,
//   pending requests are withdrawn, and the booking confirms.
//
// Money flow (stated plainly): friends → escrow → reimburses organiser after delivery;
// organiser's Swiggy Money pays Swiggy at dispatch.

export function makePool({ total, organiser, friends = [], mode = "split" }) {
  const solo = mode === "solo" || friends.length === 0;
  const members = [{ id: "org", name: organiser.name, short: organiser.short || organiser.name, organiser: true, status: "accepted", share: solo ? total : 0, paid: false }];
  if (!solo) for (const f of friends) members.push({ id: f.id, name: f.name, short: f.short || f.name, newUser: !!f.newUser, status: "invited", share: 0, paid: false });
  const pool = { mode: solo ? "solo" : "split", total, members, phase: solo ? "PAYMENTS" : "DRAFT", escrow: 0 };
  if (!solo) previewShares(pool);
  return pool;
}

// Before everyone replies, show an estimate assuming everyone not declined joins.
export function previewShares(pool) {
  const inMembers = pool.members.filter((m) => m.status !== "declined");
  split(pool.total, inMembers).forEach((s, i) => { inMembers[i].estShare = s; });
}

export function lockShares(pool) {
  const payers = pool.members.filter((m) => m.status === "accepted");
  pool.members.forEach((m) => { if (m.status !== "accepted") m.share = 0; });
  split(pool.total, payers).forEach((s, i) => { payers[i].share = s; });
  pool.phase = "PAYMENTS";
}

function split(total, people) {
  const base = Math.floor(total / people.length);
  const rem = total - base * people.length;
  return people.map((_, i) => base + (i === 0 ? rem : 0)); // organiser (first) absorbs rounding
}

export function allReplied(pool) { return pool.members.every((m) => m.organiser || m.status !== "invited"); }

export function poolStatus(pool) {
  const paid = pool.members.filter((m) => m.paid).reduce((s, m) => s + m.share, 0);
  const invited = pool.members.filter((m) => !m.organiser);
  return {
    phase: pool.phase, mode: pool.mode, due: pool.total, paid, pct: pool.total ? Math.min(100, Math.round((paid / pool.total) * 100)) : 0,
    funded: paid >= pool.total && pool.total > 0,
    accepted: invited.filter((m) => m.status === "accepted").length, declined: invited.filter((m) => m.status === "declined").length,
    pending: invited.filter((m) => m.status === "invited").map((m) => m.short), invitedCount: invited.length,
    unpaid: pool.members.filter((m) => m.status === "accepted" && !m.paid).map((m) => m.short),
  };
}

export function coverRemaining(pool) {
  const org = pool.members.find((m) => m.organiser);
  const paidByOthers = pool.members.filter((m) => !m.organiser && m.paid).reduce((s, m) => s + m.share, 0);
  for (const m of pool.members) {
    if (m.organiser) continue;
    if (m.status === "invited") m.status = "withdrawn";
    if (!m.paid) m.share = 0;
  }
  org.share = pool.total - paidByOthers;
  org.paid = true;
  pool.escrow = pool.total;
  pool.phase = "FUNDED";
}

export function refundAll(pool, reason) {
  const refunds = pool.members.filter((m) => m.paid).map((m) => ({ to: m.name, amount: m.share, reason }));
  pool.members.forEach((m) => { m.refunded = m.paid; m.paid = false; });
  pool.escrow = 0;
  return refunds;
}
