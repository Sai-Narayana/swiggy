# Agentic workflow: Little Surprise, Big Smiles

Built on Swiggy Builders Club MCP (docs read 20 Dec 2026). Every Swiggy call below is a documented tool name with documented parameters.

## Principle: LLMs suggest, code decides

| Layer | Who | Can touch |
|---|---|---|
| Concierge agent | Claude (optional) or deterministic agent | Read-only tools: `search_products`, `search_restaurants`, `search_menu` |
| Pool, Planner, Guard, Dispatcher, Tracker | Deterministic code | Carts, payment, placement, tracking, address cleanup |

The model never builds a cart, pays or places an order. Every ID the LLM returns is checked against IDs that really appeared in tool results, following the docs rule "never invent IDs".

## End-to-end flow

```
ORGANISER                      AGENTS                                     SWIGGY MCP (im = Instamart, food = Food)
─────────                      ──────                                     ─────────────────────────────────────
brief ───────────────────────► 1 CONCIERGE ─────────────────────────────► search_products / search_restaurants / search_menu
                                 bundle (+ rationale)
"get exact quote" ───────────► 2 QUOTE ─────────────────────────────────► create_address (drop point, organiser's account)
                                                                          update_cart → get_cart          (im)
                                                                          update_food_cart → get_food_cart (food, ≤ ₹1,000 cap)
                                 PLANNER: first place-at per order
sees items, total, drop ─────► 3 SURPRISE AUTHORISATION
approves once                    sha256(lines + addressId), ceiling = total × 1.05
                               4 POOL: shares, UPI into escrow (simulated)
friends pay ─────────────────►   reminders T−72h / T−36h / T−26h (unpaid only)
                                 T−24h: 100% funded → CONFIRMED, else auto-refund (no Swiggy call)
                               5 PLANNER re-plans at T−3h and T−60m ────► update_cart → get_cart (live ETA)
                               6 GUARD pre-check at T−60m: hash/ceiling
                                 mismatch → NEEDS_REAPPROVAL → organiser one-tap, cutoff T−20m → refund
                               7 DISPATCH at place-at ─────────────────► update_cart → get_cart → GUARD check again
                                                                          get_payment_options (swiggyMoney.available?)
                                                                          checkout / place_food_order  paymentMethod:"SwiggyPay"
                                 ambiguous failure → get_orders / get_food_orders first, never blind retry
                               8 TRACKER every 2 min ──────────────────► track_order / track_food_order
recipient WhatsApp: heads-up at ETA ≤10m (no names)  on-time verdict (window T−10 … T+2)
                                 all delivered → WhatsApp reveal to recipient (who planned it, who chipped in, card message)
                                 → delete_address, escrow reimburses organiser, thank-you to friends
```

## Booking state machine

```
QUOTING → AWAITING_AUTHORISATION → POOLING → CONFIRMED → PLANNED → (orders PLACED) → DELIVERED
                                      │            │          │
                                      │            └──────────┴─► NEEDS_REAPPROVAL ─(approve)─► back
                                      │                                  └─(no reply by T−20m)─► ABORTED_REFUNDED
                                      └─(not funded by T−24h)─► EXPIRED_REFUNDED
   organiser cancels before dispatch ─► CANCELLED (refund)
```

## Dispatch planner

```
place_at = target − (handover + ride_P85 + prep + pickup_wait + slack)
ride_P85 = quoted_ride ÷ traffic(now) × traffic(departure) × 1.15     (two passes: departure depends on place_at)
```

Defaults: handover 2 min, slack 1 min, P85 factor 1.15, on-time window target −10 to +2 min. All of these are calibration knobs to tune from pilot data. A bundle with a Food bakery cake plus Instamart extras is two orders with two riders. Each order gets its own place-at time, so both arrive in the same window (in the tests: Food placed 23:31 and Instamart 23:36, both delivered 23:51–23:57 for a 00:00 target).

## Why each design choice follows the docs

| Swiggy MCP fact | Design response |
|---|---|
| No delivery-time or slot parameter on `checkout` / `place_food_order` | Our app holds the booking and places the real order ~25–30 min before the target. Production ask: slot-based fulfilment. |
| Orders can't be cancelled via MCP | Place late, never days ahead. Money is held until dispatch, so the organiser can cancel and refund everyone until then. |
| UPI returns `PENDING_PAYMENT` and needs the user to approve in a UPI app | Unattended dispatch uses `SwiggyPay` (inline debit, no polling). If it fails → organiser alerted, nothing retried. |
| Checkout needs explicit confirmation of cart, total and address, and re-confirmation on change | Surprise Authorisation hash + ceiling; the Guard blocks placement on any change. Raised with Swiggy as a standing-authorisation question. |
| Order placement is non-idempotent | Check-then-retry via `get_orders` / `get_food_orders`; the MCP client never auto-retries order tools. |
| ₹1,000 Food cap (Builders Club v1) | Rejected at quote time; the concierge prefers an Instamart cake. |
| Servers don't share carts; one cart per server per account | Two orders; cart work serialised per account with a lock. |
| Access token 5 days, refresh 30 days sliding | One organiser session covers the ≥24h gap; the SDK refreshes. |
| DPDP: addresses, carts and orders are PII | Drop point is a gate, not a room; `delete_address` after delivery; recipient data is never used for analytics. |
| Staging is seeded data, invite-only; docs suggest building on a local stub first | Local MCP stub with the same tool shapes; switch with `SWIGGY_MODE=staging`. |

## Open questions for builders@swiggy.in

1. Is a scheduled or slotted delivery option exposed (or planned) on MCP?
2. Is a standing authorisation captured at booking acceptable for a later unattended checkout?
3. Beta access to `add_gift_pack_to_cart`?
4. Is the ₹1,000 Food cap still in force?
5. Staging access and redirect URI allowlisting for the competition demo.
