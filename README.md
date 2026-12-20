Swiggy Food for Thought


# Little Surprise, Big Smiles 🎁

**Friends pool, Swiggy times it to the minute.** A prototype for Swiggy *Food for Thought 2.0*.

A student plans a surprise (say a midnight birthday at the hostel gate). An AI concierge builds the gift bundle from Swiggy, friends pay their share, and a set of agents places the real Swiggy order(s) at the right moment so they arrive on time. The workflow runs on **Swiggy Builders Club MCP**.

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

In the UI: **Ask the Concierge → Build carts & get exact quote → Authorise → Everyone pays → ⏭ Next event** (repeat) to watch re-plans, dispatch, tracking, the recipient heads-up and settlement. Use **Failure drills** to show the guardrails.

### Modes

| `SWIGGY_MODE` | Endpoint | Auth |
|---|---|---|
| `mock` (default) | `http://localhost:8787/{im,food}`: local MCP stub, seeded data | none |
| `staging` | `https://mcp-staging.swiggy.com/{im,food}` | OAuth 2.1 + PKCE via `npm run login -- --mode staging` |
| `prod` | `https://mcp.swiggy.com/{im,food}` | invite-only, after ≥48h green staging |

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

1. Instamart-only bundle: placed 23:36, delivered 23:51 for a 00:00 target ✓
2. Bakery cake (Food) plus Instamart extras: two orders timed separately, both arrive in the window ✓
3. Pool not funded by T−24h: auto-refund, no Swiggy order ✓
4. Cake price rises after approval: Guard blocks at the T−60m pre-check, organiser re-approves, delivered on time ✓
5. Swiggy Money too low: no order, organiser alerted ✓

## Honest limits

- **No scheduling on MCP.** The app approximates timing by placing orders late. A guaranteed "arrive at 00:00" needs Swiggy's slot-based fulfilment.
- **Escrow is simulated.** In production the pool must run through an RBI-authorised payment aggregator or a Swiggy-native group payment; the app should never hold funds.
- **Standing authorisation** for an unattended checkout is an open question for Swiggy.
- Mock prices, ETAs and catalogue are placeholders, not live Swiggy data.
