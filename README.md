Swiggy Food for Thought


# Little Surprise, Big Smiles 🎁

**Friends pool, Swiggy times it to the minute.** A prototype for Swiggy *Food for Thought 2.0*.

A student plans a surprise (say a midnight birthday at the hostel gate). An AI concierge builds the gift bundle from Swiggy, friends pay their share, and a set of agents places the real Swiggy order(s) at the right moment so they arrive on time. The workflow runs on **Swiggy Builders Club MCP**.

→ **New to the project? Start with [`docs/HANDOVER.md`](docs/HANDOVER.md)** (full context, decisions, to-dos, and a briefing to paste into any AI assistant).
→ Full workflow, state machine and the docs reasoning behind each choice: [`docs/WORKFLOW.md`](docs/WORKFLOW.md)

## Run it

```bash
npm install
npm run dev        # local Swiggy MCP stub on :8787 + app on :3000
# open http://localhost:3000
npm test           # 5 end-to-end scenarios on a virtual clock (in-process)
MODE=mcp npm test  # same scenarios over real MCP (needs `npm run mock` running)
npm run build:demo # dist/demo.html: single-file demo, no server needed
```

In the UI:
1. **Who's the surprise for?** Pick a friend (sample profiles with interests), the occasion, an exact time (at least 24h away) and a campus drop point.
2. **What do they love?** Interests are pre-filled from the profile. Instamart items and a restaurant dish are **picked automatically** and **priced live from real carts** to land within your budget ± tolerance (5/10/15%). Change quantities or add suggestions; the bill reprices instantly. You can't continue if you're over the range.
3. **Who's chipping in?** *Split with friends* sends each friend a **request to accept or decline** (chipping in is optional; shares re-split among whoever accepts). *I'll pay for it* skips requests. The organiser can **pay the full amount at any time**.
4. **Track it**: a clean tracker (Friends reply → Payments → Confirmed → Preparing → On the way → Delivered) with ETA, per-order status and what the recipient saw.

The dark bar at the bottom is the **demo clock**: *Skip to next step* jumps to the next agent event. **Behind the scenes** opens the agent activity, every Swiggy MCP call, the workflow, and *Test guardrails* (price rise, out of stock, low wallet).

### Modes

| `SWIGGY_MODE` | Endpoint | Auth |
|---|---|---|
| `mock` (default) | `http://localhost:8787/{im,food}`: local MCP stub, seeded data | none |
| `staging` | `https://mcp-staging.swiggy.com/{im,food}` | OAuth 2.1 + PKCE via `npm run login -- --mode staging` |
| `prod` | `https://mcp.swiggy.com/{im,food}` | invite-only, after ≥48h green staging |

**WhatsApp to the recipient:** about 10 minutes before arrival, a heads-up to go to the gate (no names). On delivery, a reveal: who planned it, who chipped in, and the card message. With `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` set, messages go through the WhatsApp Cloud API using approved templates `surprise_headsup` and `surprise_reveal` (business-initiated messages need approved templates and an opted-in recipient). Without them, messages are simulated and the tracker offers an **Open in WhatsApp** link.

Optional: `ANTHROPIC_API_KEY=...` switches the concierge to a Claude tool-use loop (read-only tools, validated IDs). Without it, a deterministic concierge is used.

## What's in the repo

```
mock-swiggy/        MCP server stub: same tool names, params, {success,data} envelope
src/core/           engine.js (orchestrator), planner.js, authz.js, pool.js, concierge.js, clock.js
src/server/         index.js (REST + scheduler), mcpClient.js, oauth.js, llmConcierge.js
public/             UI (works against the server or bundled standalone)
src/demo/           standalone entry (engine + mock in the browser)
scripts/            dev, e2e tests, OAuth login, demo build
docs/WORKFLOW.md    the agentic workflow
```

## Tested scenarios (`npm test`)

1. Auto bundles land inside budget ± tolerance for all 6 sample recipients at ₹800 / ₹1,500 / ₹2,500 ✓
2. Split: everyone accepts and pays → both orders delivered in the window ✓
3. Optional contributions: 2 friends decline → shares re-split among the rest → delivered ✓
4. Organiser pays the full amount while requests are still pending ✓
5. Solo mode → delivered on time ✓
6. A friend never replies and nobody steps in → auto-refund at T−24h, no order ✓
7. WhatsApp reveal names the organiser and friends who paid (not those who declined); heads-up names no one ✓
8. Price rise within tolerance continues; beyond tolerance → Guard asks for re-approval ✓
9. Swiggy Money too low → no order, organiser alerted ✓

## Demo data

63 Instamart products, 8 restaurants (with opening hours: only 24×7 kitchens are used at midnight), 26 interests, 6 recipient profiles, 8 friends (3 new to Swiggy), 5 campus drop points, 3 past surprises. All fictional sample data: see `mock-swiggy/data.js` and `src/core/demoData.js`.

## Honest limits

- **No scheduling on MCP.** The app approximates timing by placing orders late. A guaranteed "arrive at 00:00" needs Swiggy's slot-based fulfilment.
- **Escrow is simulated.** In production the pool must run through an RBI-authorised payment aggregator or a Swiggy-native group payment; the app should never hold funds.
- **Standing authorisation** for an unattended checkout is an open question for Swiggy.
- Mock prices, ETAs and catalogue are placeholders, not live Swiggy data.
