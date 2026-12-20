# Little Surprise, Big Smiles: team handover

Dec 20, 2026 · Sai Narayana · Editable version: https://claude.ai/artifact/5bVGqswXT2bkYkJRoq8BEa

## TL;DR

We have a working prototype of **Little Surprise, Big Smiles** for Swiggy’s *Food for Thought Challenge 2.0* (submission due **22 Dec 2026**). Friends pool money for a surprise gift, the gifts are picked automatically from the recipient’s interests, and AI agents place the real Swiggy order at the right moment so it arrives at an exact time (for example, midnight at a hostel gate).

| What | Where |
| --- | --- |
| Code (private repo) | [github.com/Sai-Narayana/swiggy](https://github.com/Sai-Narayana/swiggy), branch `main` |
| Live click-through demo (no setup) | [Little Surprise, Big Smiles demo](https://claude.ai/artifact/QHzb6vQd7XuEfqp9D6J6Jx) |
| Run locally | `git clone` → `npm install` → `npm run dev` → open http://localhost:3000 |
| Workflow details | `docs/WORKFLOW.md` in the repo |
| Original concept draft | *Little Surprise, Big Smiles — Swiggy Food for Thought 2.0 draft* (PDF, 17 Dec, held by Sai) |

**Status:** prototype works end to end against a local stand-in for Swiggy’s MCP servers, with 8 automated test scenarios passing. It is not connected to real Swiggy yet (needs staging access from builders@swiggy.in). Still to do: survey data, demo video, slides.

## The idea and the user journey

Students want to mark a friend’s moment exactly on time (the 12 AM birthday is the classic case), and nobody wants to pay alone. Swiggy already sells gifts (Giftables) and cakes, but delivery is “10–60 minutes”, not “at 12:00 sharp”, and there is no way to split the cost. Our product adds the missing **timing** and **social pooling** layer on top of Instamart and Swiggy Food.

**Organiser’s flow in the app:**

1. **Who’s the surprise for?** Pick a friend from saved profiles (each has interests), the occasion, the exact delivery time (at least 24 hours away), a campus drop point (gates and receptions only, never room numbers) and the recipient’s WhatsApp number.
2. **What do they love?** Interests are pre-filled. Instamart items plus one restaurant dish are **picked automatically**, then **priced from real Swiggy carts** so the total lands inside the budget ± a tolerance of 5, 10 or 15%. The organiser can change quantities or add suggestions; the bill reprices instantly. Going over the range blocks the next step.
3. **Who’s chipping in?** Either *Split with friends* or *I’ll pay for it*.
4. **Review & approve** the exact items, total and drop point once.
5. **Friend requests.** Each friend gets a request and can **Accept or Decline** (chipping in is optional). When everyone has replied, the total is split between the organiser and those who accepted, and they pay. The organiser can **pay the full amount themselves at any time**.
6. **Tracking.** One clean tracker: Friends reply → Payments → Confirmed → Preparing → On the way → Delivered, with a countdown or ETA and per-order status.

**What the recipient experiences:** nothing until about 10 minutes before arrival, when a WhatsApp heads-up (no names) tells them to go to the drop point. On delivery, a second WhatsApp message reveals who planned it, who chipped in, and the card message.

## Swiggy MCP facts that shape the design

Swiggy exposes Food, Instamart, Dineout and Scenes as **MCP servers** (Model Context Protocol, the standard AI agents use to call tools), under its *Builders Club* programme. These facts from the docs (read 20 Dec 2026) drive almost every design choice:

| Swiggy MCP fact | What we do about it |
| --- | --- |
| No delivery-time or slot parameter on `checkout` / `place_food_order` | Our app holds the booking and places the real order about 25–30 min before the target time |
| Orders cannot be cancelled through MCP | Never order early. Money is held until dispatch, so the organiser can cancel and refund everyone until then |
| UPI payment returns `PENDING_PAYMENT` and needs a person to approve in a UPI app | Unattended orders use **Swiggy Money** (`paymentMethod: "SwiggyPay"`), which debits instantly with no polling |
| Checkout must follow explicit user confirmation of cart, total and address, and re-confirmation if any change | “Surprise Authorisation”: approve once; a hash of the cart + address and a tolerance ceiling are stored; any bigger change needs re-approval |
| Order placement is not idempotent; never blind-retry | After an unclear failure we check `get_orders` / `get_food_orders` before trying again |
| ₹1,000 cap on Builders Club Food orders (v1) | The Food order is checked at quote time; the concierge prefers an Instamart cake when needed |
| Servers don’t share carts; one cart per server per account | A cake from Food + gifts from Instamart = two orders, two riders; each gets its own dispatch time so both arrive together |
| OAuth 2.1 + PKCE, access token 5 days, refresh 30 days | One organiser login covers the 24h+ gap between booking and ordering |
| Staging is invite-only seeded data; docs suggest building on a local stub first | We built a local MCP stand-in with the same tool names and response shapes; one setting switches to staging |

Sources: [Swiggy Builders Club docs](https://mcp.swiggy.com/builders/docs/), [Instamart `checkout`](https://mcp.swiggy.com/builders/docs/reference/instamart/checkout/), [Food `place_food_order`](https://mcp.swiggy.com/builders/docs/reference/food/place_food_order/), [Pay with UPI recipe](https://mcp.swiggy.com/builders/docs/build/recipes/pay-with-upi/), [Ship to production](https://mcp.swiggy.com/builders/docs/build/ship-to-production/), [Access & onboarding](https://mcp.swiggy.com/builders/docs/operate/access/).

## How it works: agents, workflow, rules

Six agents carry each surprise from the organiser’s brief to the gate. Only the Concierge uses AI; everything that touches carts, money or ordering is plain, tested code.

```
BEFORE THE 24-HOUR LOCK                         DELIVERY NIGHT, FROM T-3h
1. Concierge agent (the only AI step)           5. Planner agent
   picks Instamart items + one dish from           works back from the target time;
   interests, read-only search tools               re-plans at T-3h and T-60m (live ETAs)
        |                                               |
2. Pricing                                      6. Guard agent
   prices real carts; adds/drops items             rebuilds cart; holds the order if items or
   until total is within budget +/- tolerance      address change, or total passes the ceiling
        |                                               |
3. Organiser approves once                      7. Dispatcher
   items, total, drop point hashed;                checkout / place_food_order, paid with
   bigger changes later need a new OK              Swiggy Money; never retried blindly
        |                                               |
4. Pool agent  ---- fully paid, locked ---->    8. Tracker agent
   friends accept/decline; shares lock;            checks every 2 min; WhatsApp heads-up at
   paid by T-24h or everyone is refunded           10 min, reveal on delivery; settles pool
```

The left column runs while friends reply and pay; once the booking is fully paid and locked, the right column runs on delivery night.

| Rule | Value |
| --- | --- |
| Booking window | At least 24 hours ahead, at most 7 days |
| Funding deadline | Fully paid by T−24h, otherwise everyone is auto-refunded |
| Reminders | T−72h, T−36h, T−26h, only to friends who haven’t replied or paid |
| Dispatch time | place\_at = target − (handover 2 + ride at P85 + prep + pickup wait 0 + slack 1) min; ride at P85 = quoted ride × 1.15, rescaled to traffic at departure |
| Re-plans | T−3h and T−60m, using live ETAs from the carts |
| On-time window | Target −10 min to +2 min |
| Budget tolerance | ±5, ±10 (default) or ±15%; Guard ceiling = quoted total × (1 + tolerance) |
| Re-approval cutoff | T−20m, otherwise cancelled and refunded |
| Tracking | Every 2 min; recipient heads-up when ETA ≤ 10 min |
| Food order cap | ₹1,000 (Swiggy Builders Club v1) |

**Booking states:** QUOTING → AWAITING\_AUTHORISATION → POOLING → CONFIRMED → PLANNED → DELIVERED. Exits: EXPIRED\_REFUNDED (not paid by T−24h), NEEDS\_REAPPROVAL → ABORTED\_REFUNDED (no re-approval by T−20m), CANCELLED (organiser cancels before dispatch).

## Decisions made and why

All of these were settled on 20 Dec 2026. Team decisions (made by Sai, not forced by Swiggy) are marked **team**. Please don’t reverse them without checking with the team.

| Decision | Why |
| --- | --- |
| **Team:** the recipient cannot decline or block a surprise; no recipient-protection feature | Keeps the product simple and the surprise intact; the recipient isn’t told anything before dispatch anyway |
| **Team:** recipient gets two WhatsApp messages: a heads-up \~10 min before arrival (no names), then a reveal on delivery naming the organiser, the friends who paid, and the card message | The heads-up gets them to the gate; the reveal is the “big smile” moment. Sending the reveal at dispatch was tried and reverted: the team preferred the two-message version |
| **Team:** friends’ contribution is optional (Accept / Decline); shares lock among the organiser + whoever accepted once everyone replies | Nobody is forced to pay; declines don’t block the surprise |
| **Team:** organiser can pay the full amount at any time; “I’ll pay for it” mode skips friends entirely | A surprise never fails because friends are slow |
| **Team:** Swiggy-portal look; agent logs, MCP calls and guardrail tests live in a hidden “Behind the scenes” drawer | Clean UI for users; the technical depth is still one click away for judges |
| **Team:** gifts are picked automatically from interests, priced within budget ± tolerance (5/10/15%); going over the range blocks checkout | Matches the “Instamart picks for you” idea; the tolerance absorbs small price moves |
| Exactly one cake per surprise; if a loved dish (e.g. biryani) needs the single Food slot, the cake comes from Instamart | A Food cart holds one restaurant; avoids two cakes or a missing favourite dish |
| Only 24×7 restaurants are used for night deliveries (we assume others open at 8 AM) | Midnight is the main use case |
| The real Swiggy order is placed \~25–30 min before target, paid with Swiggy Money | MCP has no scheduling or cancellation, and UPI needs a human tap |
| Fully paid 24h before delivery, or everyone is auto-refunded; reminders at T−72h / T−36h / T−26h | Gives the booking a hard lock and bakeries notice |
| Organiser can cancel and refund everyone until the order goes to Swiggy | Money is only held, not spent, before dispatch |
| The AI only suggests (bundle picks); plain code builds carts, checks, pays and orders | Safer, testable, and matches Swiggy’s confirmation rules |
| Price may move within the tolerance ceiling without asking; anything more, or any item/address change, needs re-approval (cutoff T−20 min, then refund) | Follows Swiggy’s re-confirmation rule without nagging over ₹20 changes |
| Drop points are gates or receptions; the address is deleted after delivery | Privacy and data minimisation (India’s DPDP law) |
| Friends’ payments are a simulated escrow in the prototype | Real pooled money needs an RBI-authorised payment partner or a Swiggy-native group payment |

## Repo map, how to run, tests

Plain JavaScript (Node.js 20+, tested on Node 22 and 24), no framework, no build step except the optional single-file demo. Dependencies: `@modelcontextprotocol/sdk`, `express`, `zod`, and `esbuild` for the demo build.

**Run it**

```
git clone https://github.com/Sai-Narayana/swiggy.git
cd swiggy
npm install
npm run dev          # stand-in Swiggy MCP server on :8787 + app on :3000
```

Open http://localhost:3000. The dark bar at the bottom is the **demo clock**: *Skip to next step* jumps to the next agent event, so a 26-hour booking plays out in about a minute.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the stand-in Swiggy server and the app together |
| `npm test` | Runs the 8 end-to-end scenarios on a virtual clock |
| `MODE=mcp npm test` | Same scenarios over the real MCP protocol (needs `npm run mock` running) |
| `npm run build:demo` | Builds `dist/demo.html`, the single-file demo that runs in a browser |
| `npm run login -- --mode staging` | Swiggy OAuth sign-in, once staging access is granted |

| Folder / file | What’s in it |
| --- | --- |
| `mock-swiggy/data.js` | Sample catalogue: 63 Instamart products, 8 restaurants with opening hours |
| `mock-swiggy/tools.js`, `server.js` | Stand-in for Swiggy’s Instamart and Food MCP servers (same tool names, parameters, `{success, data}` replies) |
| `src/core/engine.js` | The orchestrator: booking states, pool, planner, guard, dispatcher, tracker |
| `src/core/concierge.js` | Picks gifts from interests within budget ± tolerance |
| `src/core/planner.js`, `authz.js`, `pool.js` | Dispatch timing, Surprise Authorisation hash, friend requests and shares |
| `src/core/messages.js` | WhatsApp message wording (heads-up and reveal) |
| `src/core/demoData.js` | Sample recipients, friends, interests, drop points, past surprises |
| `src/server/` | REST API (`index.js`), real MCP client + OAuth (`mcpClient.js`, `oauth.js`), optional Claude concierge (`llmConcierge.js`), WhatsApp Cloud API sender (`whatsapp.js`) |
| `public/` | The web UI (`index.html`, `app.js`) |
| `scripts/e2e.js` | The automated scenarios |
| `docs/WORKFLOW.md` | Full workflow, state machine and docs reasoning |

**Optional settings (environment variables):** `SWIGGY_MODE=staging` connects to Swiggy staging; `ANTHROPIC_API_KEY` switches the gift picker to a Claude-driven version; `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` send real WhatsApp messages through Meta’s Cloud API (needs approved templates `surprise_headsup` and `surprise_reveal`). Without them everything runs in simulated mode.

**Tests that pass (`npm test`):**

1. Gift picks land inside budget ± tolerance for all 6 sample recipients at ₹800, ₹1,500 and ₹2,500
2. Split: everyone accepts and pays; both orders are delivered inside the window (target −10 to +2 min)
3. Two friends decline; shares re-split; the WhatsApp reveal names only those who paid
4. Organiser pays the full amount while requests are pending
5. Solo mode delivered on time
6. A friend never replies and nobody steps in; auto-refund at T−24h, no order
7. Small price rise continues; big rise triggers re-approval, then delivered on time
8. Swiggy Money too low; no order, organiser alerted

**Git workflow:** work on a branch and open a pull request into `main`. Run `npm test` before pushing.

## Limits, open questions, what’s left before 22 Dec

The prototype is honest about what is simulated. Say this plainly to judges rather than letting them find it.

**What is simulated or not yet real**

- Swiggy is a local stand-in with sample products and prices, not live Swiggy data. Switching to staging needs credentials from Swiggy.
- Friends’ payments (UPI into escrow) are simulated. In production, pooled money must go through an RBI-authorised payment aggregator or a Swiggy-native group payment; the app should never hold funds.
- Timing is approximated by placing orders late. A guaranteed “arrive at 12:00” needs Swiggy to offer slot-based delivery on MCP.
- WhatsApp messages are simulated unless Meta Cloud API credentials and approved templates are set up. Business-initiated messages need an approved template and an opted-in recipient.
- The LLM concierge (Claude) has been written but not tested against the live API from our environment; the deterministic picker is what the demo uses.

**Questions to email builders@swiggy.in**

1. Is a scheduled or slotted delivery option exposed, or planned, on MCP?
2. Is an approval captured at booking acceptable for a later automatic checkout?
3. Can we get beta access to `add_gift_pack_to_cart`?
4. Is the ₹1,000 Food cap still in force?
5. Does the competition give staging access, and which redirect URIs should we register?

**To do before submission (due 22 Dec 2026)**

- [ ] Run the campus survey (target 60+ responses) and fill the Slide 1 numbers (questions are in the original draft PDF, section 5)
- [ ] Do the 5 short interviews (organiser, non-organiser, hostel warden or gate, bakery, delivery partner); confirm gate rules for midnight deliveries
- [ ] Build the 5-slide business case: insight, solution, journey, business impact, execution plan
- [ ] Record the 2–3 min demo video using the live demo or `npm run dev` (use *Skip to next step* and *Test guardrails*)
- [ ] Footnote every outside figure on the slides (Swiggy Student Rewards, Campus Streaks, Wolt/Grab split payments)
- [ ] Send the questions above to builders@swiggy.in and ask about staging access
- [ ] Decide who presents which part

## Briefing to paste into another AI assistant

Copy the block below into ChatGPT, Gemini, Claude or any coding assistant before asking it for help. If the assistant can read files, also give it the repo’s `README.md` and `docs/WORKFLOW.md`.

```
You are helping a student team with "Little Surprise, Big Smiles", an entry for Swiggy's
Food for Thought Challenge 2.0 (submission due 22 Dec 2026). Repo: github.com/Sai-Narayana/swiggy (private).

PRODUCT: Friends pool money for a surprise gift; gifts are auto-picked from the recipient's
interests (Instamart items + one Swiggy Food dish) within budget +/- a tolerance (5/10/15%);
AI agents place the real Swiggy order ~25-30 min before an exact delivery time (e.g. midnight at a
hostel gate) so it arrives on time.

FLOW: 1) pick recipient (profile with interests), occasion, exact time (>=24h away), campus drop
point (gate/reception only), recipient WhatsApp number. 2) auto-picked gifts priced from real carts;
over-range blocks checkout. 3) split with friends or pay alone. 4) organiser approves items/total/
drop point once. 5) friends Accept or Decline a request (optional); shares lock among organiser +
accepters; organiser can pay the full amount anytime. 6) must be fully paid 24h before or everyone is
refunded. 7) tracker: Friends reply > Payments > Confirmed > Preparing > On the way > Delivered.
RECIPIENT: WhatsApp heads-up ~10 min before arrival (no names), then a reveal on delivery naming
the organiser and the friends who paid, plus the card message.

TEAM DECISIONS (do not change without asking): no recipient decline/protection feature; two
WhatsApp messages as above (reveal on delivery, not at dispatch); contributions optional;
organiser can pay all; clean Swiggy-portal style UI with technical logs in a hidden drawer.

SWIGGY MCP CONSTRAINTS: servers Food (/food), Instamart (/im), Dineout, Scenes; OAuth 2.1 + PKCE.
No delivery-time/slot parameter and no cancellation via MCP -> place orders late. Unattended
payment = Swiggy Money (paymentMethod "SwiggyPay", inline debit); UPI needs a human. Checkout
needs explicit user confirmation of cart, total, address (re-confirm on change). Order tools are
not idempotent: check get_orders/get_food_orders before any retry. Rs 1000 cap on Builders Club
Food orders. Carts are per server; a Food cart holds one restaurant. Staging is invite-only.

ARCHITECTURE: Node.js, plain JS, Express, @modelcontextprotocol/sdk. Agents: Concierge (read-only
search tools; picks gifts), Pricing (reprices via update_cart/get_cart, update_food_cart/
get_food_cart), Pool (requests, shares, deadline, refunds), Planner (place_at = target -
(handover 2 + ride at P85 + prep + pickup + slack 1) min, re-plans at T-3h and T-60m), Guard
(SHA-256 of cart lines + address; total <= quote x (1 + tolerance); else re-approval, cutoff T-20m),
Dispatcher (get_payment_options -> checkout / place_food_order with SwiggyPay), Tracker
(track_order / track_food_order every 2 min, WhatsApp messages, on-time = target -10..+2 min,
delete_address after delivery). The LLM only suggests; plain code orders and pays.

KEY FILES: src/core/engine.js (orchestrator), concierge.js, planner.js, authz.js, pool.js,
messages.js, demoData.js; mock-swiggy/ (local stand-in for Swiggy MCP, same tool names and
{success,data} replies); src/server/ (REST API, MCP client, OAuth, WhatsApp Cloud API sender,
optional Claude concierge); public/ (UI); scripts/e2e.js (8 scenarios, run `npm test`).
Run: npm install && npm run dev -> http://localhost:3000.

SIMULATED, NOT REAL: Swiggy data (local stand-in), friends' UPI/escrow (production needs an
RBI-authorised payment partner), WhatsApp sending (needs Meta credentials + approved templates).

When you change code: keep tool names/params exactly as Swiggy documents them, keep the LLM away from
carts/payments/ordering, and make sure `npm test` still passes.
```
