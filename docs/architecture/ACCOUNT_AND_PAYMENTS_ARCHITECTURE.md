# Account, Cost and Payments: Module Architecture

**Status:** Planned (2026-12-09): pay's contract answered (§5); price authority = pay. Nothing built.
**Risk tier:** critical (money, credit enforcement, provider calls).
**Ties together:**
- [ACCOUNT_HUB_AND_PROJECT_TREE.md](../specs/ACCOUNT_HUB_AND_PROJECT_TREE.md): where the account lives;
  limits that only narrow.
- [SERVICE_PLANS_AND_PAYMENTS.md](../specs/SERVICE_PLANS_AND_PAYMENTS.md) §11: Andy as a client of the
  shared payments service "pay".
- [COST_TRANSACTION_LEDGER_SPEC.md](../specs/COST_TRANSACTION_LEDGER_SPEC.md): the cost ledger.
- [MONTHLY_BILLING_SPEC.md](../specs/MONTHLY_BILLING_SPEC.md): statements.
- The ROADMAP TODO "cost ledger completeness".

**Inventory behind it:** the code as read on 2026-12-09, summarised in §8.

## 1. Principles: one of each

1. **One measured quantity.** Each provider call is recorded as **what the provider charged, in its
   currency (USD), as an integer in micro-units**, plus its units (tokens, images, seconds) and how the
   figure is known (`costBasis`: provider, price-table, estimate).
   - Every other figure is derived from this one, never stored as a second truth.
2. **One price authority.** The customer's price (service credits) is set by **one rate card**.
   - On hosted instances the rate card is **pay's**, and Andy never applies a margin.
   - On installs without pay (`PAY_MODE=off`, open source), a local rate card with the same shape is
     used: today's cost rates, moved behind the same port.
3. **One FX rate per moment.** USD→EUR comes from the rate card's version: pay's when hosted, the
   config's when off. It is frozen on each ledger row (`ratesSnapshot`, which already exists).
4. **Integers for money.**
   - Cost: **micro-USD**.
   - Customer amounts: **service credits**, integers (pay: 1 € = 100 credits in the packs).
   - Internal EUR views: **micro-EUR**, as the statements already do.
   - No float money anywhere; no `toFixed` arithmetic.
5. **One gateway for every provider call** (the ROADMAP completeness TODO). Each LLM, image or
   embedding call goes through it. The gateway:
   - writes the ledger row, awaited and idempotent;
   - feeds the live meter;
   - honours the stop signal.
6. **One spend session per paid user action.** It holds the budget, the running cost, the warning
   threshold and the stop threshold. Every call of that action reports to it.
7. **Two audiences, two units.**
   - **Customers see service credits only**, never provider cost, margin or USD (SERVICE_PLANS
     §0.8).
   - **The superadmin sees cost** (USD and EUR) **and credits.**
8. **One calendar.** Months are Europe/Rome everywhere: statements, kiosk caps, plan periods. Today
   kiosk caps use UTC.
9. **One formatter.** `formatCredits`, `formatMoney(micro, currency)` and `formatUnits`, in one web
   module, with i18n.

## 2. Who owns what

| Concern | pay (shared service) | Andy |
|---|---|---|
| Card data, checkout, top-ups, auto-recharge, refunds, disputes | owns | links to pay's checkout; shows webhook outcomes |
| Balance, grants, expiry, trial grants | owns | shows; asks for a trial grant at verification (anti-abuse in the shared signup module) |
| Rate card, margin, FX for prices | owns (versioned) | reads the version for estimates and internal views; never computes a price when hosted |
| Caps per account, day, user or guest, minute, and concurrent actions | owns, enforces at `access` | shows them; adds its own **narrowing** caps from the project tree (kiosk caps, member caps) |
| Provider cost per call, units, per-project detail | receives events | **owns the cost ledger** (source of the events) |
| Live meter and stop during an action | gives the budget at start | **owns** (spend session) |
| Invoices (SdI) | exports monthly | none |
| Customer views | — | Account Hub "Piano e crediti", the bell, live meter |

## 3. Module layout (clean architecture)

```
domain/billing/
  Money.ts              MicroUsd, MicroEur, Credits (branded integers), conversions that take a RateSnapshot
  RateSnapshot.ts       { version, usdToEur, creditsPerUsd(feature), source: "pay" | "local" }
  SpendSession.ts       { actionId, accountId, feature, budget, spent, warnAt, stopAt, state }
  UsageEvent.ts         the pay usage event (CloudEvents data), built from a ledger row
  ports/
    PaymentsGateway.ts  access, holds?, sendEvents, balance, packs, checkoutUrl, ledger, linkCodes, closeAccount
    RateCardSource.ts   current RateSnapshot
application/billing/
  StartPaidAction.ts    estimate (history) → gateway.access → SpendSession (or a refusal with its reason)
  EstimateFromHistory.ts  median cost of feature × model × account, from the ledger; a warning only
  SpendMeter.ts         running cost from stream deltas; warn / stop events; finish → correct with the real cost
  ProviderGateway.ts    THE call wrapper: provider adapters, ledger write, meter ticks, AbortSignal from the session
  CostLedger.ts         today's CostTransactionService.record(), awaited and idempotent, micro-USD; no pricing
  UsageOutbox.ts        ledger rows → pay events (id = row id), retries with the same id
  HandlePayWebhook.ts   Standard Webhooks signature check → notifications and Account Hub state
  EffectiveLimits.ts    the narrowing walk of the project tree (Account Hub spec §2) + pay's reasons
infra/billing/
  PayHttpGateway.ts     hosted / self
  LocalGateway.ts       off: unlimited or local caps, local rate card (today's cost rates)
  MongoUsageOutbox.ts
presentation/http/
  payWebhookRoutes.ts
  accountBillingRoutes.ts   balance, packs, checkout link, auto-recharge status, movements (from pay)
web/
  lib/money/format.ts       the only money formatter
  components/billing/LiveCost.tsx      the live meter (workspace, kiosk, background runs)
  components/account/PlanAndCredits.tsx  the Account Hub section
```

- **`priceCost()` is split.** Its USD→EUR step stays as an internal view. Its infra, markup and fixed
  fee move into `LocalGateway`'s rate card, used only when off. When hosted it is never called, so
  the margin cannot be applied twice.
- **What is reused unchanged:** the ledger repository and its aggregations (they gain micro-USD
  fields), `ratesSnapshot`, the statements' micro-EUR conversion, the kiosk caps (they become credits),
  and `backgroundRunLimits` (a platform safety cap in micro-USD).

## 4. Flows

**Paid action** (create, edit, proposal, image, kiosk guest, SEO metadata):
1. `StartPaidAction(account, feature, context)`:
   - the estimate comes from history and is only a warning;
   - `gateway.access` returns `{allowed, reason, budget, warning}`;
   - when not allowed, the action does not start and the reason is shown;
   - otherwise a `SpendSession` is opened.
2. Every provider call of the action goes through `ProviderGateway` with the session:
   - stream deltas are turned into a running cost by `SpendMeter`, using the model's catalogue price;
   - at `warnAt` the customer gets the warning event on the run's SSE channel;
   - at `stopAt` (budget minus about one typical call) the AbortSignal fires and the partial result
     is saved as a draft.
3. At the end of each call, the provider's real cost corrects the running figure and the ledger row
   is written, awaited. The outbox then sends the event.
4. The session closes, and the live cost becomes the action's cost in the Hub.

**Webhook:** the signature is verified, the event is deduplicated by `webhook-id`, then routed to a
notification and the Account Hub state.

**Off mode:** `LocalGateway.access` applies only Andy's narrowing caps. The local rate card turns
cost into the credits shown, so open-source installs behave the same with no pay.

## 5. Contract with pay (answered, standard commit b006bd3)

- **Andy talks only to pay.** The ledger behind pay (Lago, with an in-house Postgres ledger as plan B)
  is pay's business; Andy never calls it (owner, 2026-12-09).
- **Price authority: pay's rate card** (owner, 2026-12-09: start with the ready standard). Keeping
  the margin in Andy, with pay as a wallet only, stays a possible later evolution. Andy would barely
  change, because it already meters provider cost.
- **`access` returns:**
  - `budget` (credits) and `budget_cost_usd_micro` (the same budget converted by pay into provider
    cost for that feature): the meter stops on the latter;
  - `pricing: cost | fixed`: with `fixed`, there is no stop on cost;
  - `rate_card_version`, snapshotted on the ledger rows.
- **`GET /v1/rate-card`:** read-only, internal, never shown to customers (version, USD→EUR, price model
  per feature). Andy uses it for estimates and the superadmin's views.
- **Events carry `cost_usd_micro`** (integer, preferred) and `rate_card_version`.
- **Invoices:** pay prepares the e-invoices (the seller is on the flat-rate scheme, no VAT). Andy has no
  invoice code.

## 6. Duplicates and inconsistencies resolved (from the inventory)

| Today | Becomes |
|---|---|
| Float EUR on the ledger, rounded with `toFixed(6)`; cents rounded in float in the kiosk | micro-USD measured and integer derived values; float money forbidden by a lint/architecture test |
| Static FX 0.92 (env or DB), frozen per row | the rate snapshot's FX (pay or local), still frozen per row |
| Margin in Andy (`priceCost` infra, markup, fixed fee) and margin in pay | margin only in the active rate card (pay when hosted, local when off) |
| Two markup defaults (`..._MARKUP_FACTOR` and `platformMarkupPct`), infra hard-coded, three saved fields never read | one local rate card schema, validated with Zod and ranges; unused fields removed |
| Two rate editors (classic config page, `CostPolicyEditor`) | one, `CostPolicyEditor`, for the local rate card; when hosted it shows pay's version read-only |
| 17 provider calls in 12 use cases recording by hand; three SSE parsers; failed calls unrecorded; `record()` fire-and-forget | `ProviderGateway` + an architecture test; one stream parser that asks for usage (`usage: {include: true}`) |
| Three token counters (ledger units, `User.tokensConsumedLifetime`, journal `costEstimate`) | ledger units only; `tokensConsumedLifetime` is derived or removed; the journal keeps only a reference to ledger rows |
| Workspace header `Math.max(server total, client running sum)`; a client-sent `costEstimate` stored for background tasks | the server's live meter is the only running figure; no client-sent costs |
| About 12 euro formatters, USD shown to users, "Costo LLM" labels covering images | `lib/money/format.ts`; customers see credits; labels "Costo del servizio" |
| `UserLimits` stored but never enforced; tokens (`maxMonthlyTokensK`) and EUR (`maxMonthlyCostEur`) planned side by side | the narrowing caps of the project tree, expressed in credits; token limits retired |
| Customers see provider, infra and margin (HubCostsTab, CostDetailDrawer, workspace) | the same components with an audience prop: credits for customers, full detail for the superadmin |
| Statements charge `totalEur` (margin included) for first adopters | hosted, prepaid: pay's movements are the customer's statement; Andy's statement stays an internal cost report per project (provider cost, credits billed); postpaid statements only for accounts the owner invoices by hand |
| Kiosk caps on UTC months, statements on Europe/Rome | Europe/Rome everywhere |
| Docs disagree (SERVICE_PLANS §3.3/§4.0 rate card in Andy and `totalEur`; COST_LEDGER §5.1/§8 describe unbuilt behaviour) | this document is the reference; those sections are marked superseded when phase C1 starts |

## 7. Phases

| Phase | Content | Depends on |
|---|---|---|
| **C0 Ledger completeness** | `ProviderGateway`, one stream parser asking for usage, awaited idempotent `record()`, failures recorded, micro-USD fields, `voidTransaction` used, architecture test, daily reconciliation with the provider | — (ROADMAP TODO) |
| **C1 Money module** | `Money`/`RateSnapshot`, `RateCardSource` + `LocalGateway` rate card (`priceCost` split), one formatter, audience prop on the cost views (credits for customers), Europe/Rome months, one rate editor | C0 |
| **C2 Live meter** | `SpendSession` + `SpendMeter`, warning and stop with a draft kept, `LiveCost` on the workspace, kiosk and runs; background-run cap moved onto the session | C0, C1 |
| **C3 pay client (SP4-pay)** | `PayHttpGateway`, `StartPaidAction` at every paid use case, outbox, webhooks, Account Hub "Piano e crediti" | C2, the Account Hub (AH1), the staging stack |

C0–C2 are useful before pay exists: correct costs, a live cost on screen and a clean stop for the
kiosk and run caps.

## 8. Inventory summary (2026-12-09)

**Ledger and pricing**
- The ledger: `CostTransaction`, float EUR fields. `priceCost()` in `CostTransactionService.ts`
  applies FX, infra, markup and a fixed fee.
- Where the rates come from: `resolveRates` (type override, then `PlatformConfig.costRates`, then
  env).
- Provider cost comes from `resolveLlmCallCost.ts`, which reads OpenRouter's `usage.cost`.
  SiliconFlow is priced from a hard-coded USD table (`siliconflowPricing.ts`).

**Aggregations**
- All aggregations sum `totalEur`.
- The statements convert it to micro-EUR (`buildCostStatement.ts`).

**Limits**
- `User.limits` is not enforced.
- Kiosk caps: monthly creations and a spend cap in EUR (soft check at start, UTC month).
- The background-run cap is 0.5 € by env, checked after each step.
- `max_tokens` defaults are 64k (167k max).

**Live usage and gaps**
- No token counts arrive during the stream: usage comes only in the last chunk, and no call asks
  for it.
- No rate limiter on the chat-preview and optimize-prompt endpoints.
