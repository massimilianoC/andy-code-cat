# Account, Cost and Payments: Module Architecture

**Status:** Planned (2026-12-09, revised): **local first**. Nothing built.
**Risk tier:** critical (money, credit enforcement, provider calls).
**Owner direction (2026-12-09):**
- **Andy is fully independent.** Its credits and costs module lives in Andy's own account manager, with
  no external service in the build or at runtime. The open-source distribution never depends on a
  billing service.
- **The shared payments service planned with the sibling products is shelved.** What came out of it
  is a **shared credits-and-payments skill**, kept privately by the owner: rules, two neutral ports,
  copy-and-adapt examples, conformance cases. Each app implements it on its own, without making it
  complicated.
- **Payments (owner, 2026-12-09, final):** an **external WooCommerce store** is the single entry point
  for payments, free credits and invoices of every app. Apps hold **no payment code**. They only
  receive **signed, idempotent grants**: paid top-ups, gift codes, trial and promo grants (0 € orders),
  and reversals for refunds and disputes. Only the store decides what is paid and what is free. The
  app certifies the customer's identity to the store; the store never trusts an e-mail. Andy's side is
  a small **store connector** (§4). The store plugin is a separate GPL project with neutral names.
- **Decisions of 2026-12-10 (owner):**
  - **Payment methods** are delegated to WooCommerce, its plugins and the TassoPay plugin (an open
    protocol that lets credit-based apps use an ordinary web shop for payments, top-ups, codes,
    entitlements and invoices, with signed grants that each app verifies itself). The open-source app
    provides only the store connector (C3). A future internal module that talks directly to a payment
    service is possible but not planned.
  - **Paid credit does not expire for now.** The expiry stays as a parameter (installation setting,
    default 100 years); grants keep their own short validity.
  - **No refunds, no subscriptions and no auto-recharge are built.** Top-ups only. The credit is a
    service credit, not money to give back; a lawyer confirms the handling of the EU withdrawal right.
    The `order.refunded` path below stays because the store may still reverse an order (error,
    dispute).
  - **Order of work:** the Account Hub shell (AH0, AH1) comes first, as a prerequisite for costing and
    paid accounts ([ACCOUNT_HUB_AND_PROJECT_TREE.md](../specs/ACCOUNT_HUB_AND_PROJECT_TREE.md) §9).
  - Decision table: [SERVICE_PLANS_AND_PAYMENTS.md](../specs/SERVICE_PLANS_AND_PAYMENTS.md) §10.9.

**Ties together:**
- [ACCOUNT_HUB_AND_PROJECT_TREE.md](../specs/ACCOUNT_HUB_AND_PROJECT_TREE.md): where the account lives;
  limits that only narrow.
- [SERVICE_PLANS_AND_PAYMENTS.md](../specs/SERVICE_PLANS_AND_PAYMENTS.md): plans, account basics.
- [COST_TRANSACTION_LEDGER_SPEC.md](../specs/COST_TRANSACTION_LEDGER_SPEC.md),
  [MONTHLY_BILLING_SPEC.md](../specs/MONTHLY_BILLING_SPEC.md).
- The ROADMAP TODO "cost ledger completeness".

**Inventory behind it:** the code as read on 2026-12-09 (§8). A Fable design review on the same day
fed §1–§4.

## 1. Rules (from the shared skill; they hold even without payments)

1. **One row per attempt towards a paid provider.** The row is written whether the attempt succeeded,
   was interrupted, failed or was refused before the call. It is written and **awaited** before the
   answer, with an outbox and a reconciler if the database is down.
2. **Integer money.**
   - Cost in **micro-USD**, credits in **micro-credits** (1 credit = 10^6).
   - Euro in **cents** (micro-EUR inside statements).
   - Decimals only in presentation.
   - **1 € = 100 credits** (owner).
3. **Unknown cost is not 0.** `cost.source` is one of `provider`, `price-table`, `estimate`,
   `unknown`, `none`. `unknown` has no amount, is listed apart and gets reconciled.
4. **Append-only.** No update or delete on cost rows or credit movements; corrections are new rows
   (adjustment, reversal). A test checks it.
5. **Idempotent.** Each row gets an id chosen by Andy before writing, with a unique index. Top-ups are
   unique on the payment id.
6. **One gateway to the providers,** and a CI test that fails on any provider call that does not
   record its row.
7. **Frozen prices.** Markup and FX (ECB, per period) are versioned; each row carries the version that
   priced it, and only one rate card is active. The margin is computed once, in Andy's rate card.
8. **Action and calls.** A user action (a generation, an edit, a guest creation) groups its calls under
   one `actionId`, and the budget is for their sum. Fixed fees apply once per action.
9. **Prepaid accounts consume only what is paid.**
   - A budget is fixed at the start of the action.
   - A **live meter** runs during it, from streamed tokens (the proportional calculation the ledger
     does today, done at runtime) and the known cost of each call before it is made.
   - At budget minus a margin, the action **stops** and keeps a draft.
   - The **estimate from history is only a warning, never a refusal.**
   - Overshoot is a few cents at most.
10. **Refusals before the provider.** Zero balance, blocked account or exceeded caps mean no call,
    and a `rejected_*` row at zero cost.
11. **Credit only from verified sources:**
    - the signed payment webhook, never the browser return page;
    - an admin command, with an audit entry;
    - a free trial, once per verified mailbox.
12. **No personal data leaves Andy** beyond the verified e-mail the store needs for its customer. Billing data lives in one place: the store.
13. **Customer wording:** "servizio con crediti prepagati inclusi", "crediti di servizio". Never
    provider cost, markup or "crediti AI" in the customer views.

**One calendar** (Europe/Rome) and **one formatter** (`lib/money/format.ts`).

## 2. The two ports (the skill's shape, neutral names)

```ts
interface BudgetSource {                    // who decides how much may be spent
  startAction(a: { accountId; userId?; feature; actionId; estimateCostUsdMicro? }): Promise<Action>
  balance(accountId): Promise<{ balanceMicro: bigint; mode: SpendMode }>
}
interface Action {
  allowed: boolean; reason?: string; warning?: "estimate_exceeds_balance"
  budgetCostUsdMicro?: bigint               // absent = no limit (unlimited mode)
  track(costUsdMicro: bigint): void         // live meter
  shouldStop(): boolean
  record(row: UsageRow): Promise<void>      // the ledger row (rule 1)
  close(): Promise<void>
}
interface UsageSink { write(rows: UsageRow[]): Promise<void> }   // idempotent on id
type SpendMode = "unlimited" | "prepaid" | "blocked"
```

**Default implementation, local.** The account's **spend mode** is set by the superadmin:
- `unlimited`: measured, never blocked. For accounts invoiced by hand, and the default for existing
  accounts.
- `prepaid`: credits from the wallet (lots: top-ups, trials, promos, adjustments; expiring lots used
  first).
- `blocked`: no paid action.

The rows go to Andy's ledger. The budget of a new action is the balance minus the budgets left to the
account's other open actions, so concurrent actions cannot overspend; there is no cap on how many run.
The **narrowing caps** of the project tree (kiosk guest caps, per-run cap, member caps) lower the budget
further. Guest ids rotate, so guest caps are enforced per kiosk and per IP in Andy.

**Optional adapters** sit outside the core, are enabled by configuration and are written only when
needed: Lago, OpenMeter, WooCommerce, or a shared service. The core never imports them, and the public
repository never holds owner-named packages.

## 3. Module layout (clean architecture)

```
domain/billing/
  Money.ts            MicroUsd, MicroCredits, Cents (branded bigint), conversions taking a RateCardVersion
  RateCard.ts         versioned: markup per feature, fixed fee per action, ECB FX for the period
  SpendMode.ts, WalletLot.ts, UsageRow.ts (outcome, cost.source, actionId, rateCardVersion)
  ports/BudgetSource.ts, ports/UsageSink.ts, ports/GrantSource.ts
application/billing/
  ProviderGateway.ts    THE call wrapper: row per attempt (awaited), meter ticks, pre-call check, AbortSignal
  LocalBudgetSource.ts  spend modes + wallet + open-action budgets + narrowing caps
  SpendMeter.ts         running cost from stream deltas; warn / stop; correction with the real cost
                        (C2 step 1, built: pure meter + `cost/spendBudget.ts` ambient budget; the gateway stops a metered stream at budget minus `SPEND_MARGIN_EUR` (0.02 EUR) with `meta.stopReason: "budget"`; background runs open the budget per step from `maxCostEur`)
  EstimateFromHistory.ts  median cost per feature × model × account; a warning only
  Wallet.ts             lots, balance from the ledger, expiry, reversal
  Grants.ts             store grants → wallet lots (paid / free), reversals, pack-table check, alert on mismatch
infra/billing/
  StoreConnector.ts        prepare-purchase (server-to-server, per-app key) → one-time URL; redeem code; request trial grant
  MongoUsageOutbox.ts      an unsent marker beside the ledger rows
presentation/http/
  storeWebhookRoutes.ts    raw body, Standard Webhooks signature, 5-minute window, seen-id store, idempotent on order or code id
  accountBillingRoutes.ts  balance, packs, checkout link, movements, statements
web/
  lib/money/format.ts
  components/billing/LiveCost.tsx           workspace, kiosk, background runs
  components/account/PlanAndCredits.tsx     Account Hub section
```

- **`priceCost()` is replaced** by the versioned `RateCard`. Its FX step becomes the ECB rate of the
  period, and its markup becomes the rate card's per feature.
- **Reused unchanged:**
  - the ledger repository and its aggregations, which gain integer fields;
  - `ratesSnapshot`, which becomes the version id;
  - the statements' micro-EUR conversion;
  - the kiosk caps;
  - `backgroundRunLimits`.

## 4. Flows

**A paid action**
1. `startAction` runs at the start of the action. For a background run that is when the worker claims
   it, never at enqueue; the session is persisted on the run.
2. Each provider call goes through `ProviderGateway`:
   - a **pre-call check on known cost** (prompt tokens × catalogue price, or the image price) against
     the remaining budget. This is the meter's early stop, not an estimate refusal;
   - stream deltas feed the meter;
   - the warning goes out on the run's SSE channel;
   - at the stop threshold the AbortSignal fires.
3. After an abort, the real cost is read from the provider's generation lookup when available;
   otherwise the row is recorded with `estimate`.
4. A stopped generation keeps its partial result as a failed attempt: it never replaces the current
   version, and it can be resumed after a top-up.

**Top-up (store connector)**
1. The customer presses "Ricarica" in the Account Hub.
2. Andy calls the store plugin's `prepare-purchase` with its per-app key, passing the opaque account
   ref and the pack. The plugin upserts the store customer bound to `andy:<accountRef>` (synthetic
   login e-mail, the verified address as billing e-mail, no password).
3. The plugin returns a one-time URL: a single-use login token (60 s) plus a cart locked to that
   pack.
4. The customer pays on the store's **standard checkout**, where the e-invoice plugin collects the
   tax code, VAT number and SDI or PEC, and the gateways handle Stripe, PayPal and Satispay.
5. On a paid order, the plugin sends Andy a signed `order.paid` with a minimal payload (order id,
   account ref, sku, credits, amount). Andy checks the credits against its own pack table, then adds
   a wallet lot, once per order id.
6. A refund in the store sends a signed `order.refunded`, which Andy records as a reversal lot. The
   balance may go negative, and new paid actions are then refused.

**Gift codes and trials (plugin v1):**
- **Codes:** redeemed inside the logged-in Account Hub in one atomic server-side call, rate-limited
  per account and per IP.
- **Trial at verification:** Andy asks the store for a 0 € trial grant, once per verified mailbox
  (`external_ref` = HMAC of the mailbox).
- **Superadmin promos:** issued as store promo grants, so free credits are documented in the store too.

**Who pays (proposal, owner to confirm):**
- retries and failed runs caused by Andy are recorded with `charge: false`;
- a stopped partial is paid for what it consumed.

## 5. Invoices and statements

- **Invoices are the store's:** its e-invoice and flat-rate plugin, one issuer for every app. For now
  the owner may also invoice by hand. Andy has no invoice code.
- **Free credits** (trial, promo, gift) are 0 € store orders or codes, never invoiced, and kept apart
  in Andy's reports.
- **C4 statements:** frozen with a hash, in a customer variant (credits) and an internal variant
  (cost, margin), as B1 already does.

## 6. Duplicates and inconsistencies resolved (from the inventory)

| Today | Becomes |
|---|---|
| Float EUR on the ledger, rounded with `toFixed(6)`; cents rounded in float in the kiosk | micro-USD measured and integer derived values; float money forbidden by a lint/architecture test |
| Static FX 0.92 (env or DB), frozen per row | ECB rate per period in the versioned rate card, frozen per row |
| Margin computed in `priceCost` (infra, markup, fixed fee) from two defaults, applied to float EUR | one versioned local rate card (§1.3); an adapter, if one is ever used, receives cost and never a second margin |
| Two markup defaults (`..._MARKUP_FACTOR` and `platformMarkupPct`), infra hard-coded, three saved fields never read | one local rate card schema, validated with Zod and ranges; unused fields removed |
| Two rate editors (classic config page, `CostPolicyEditor`) | one, `CostPolicyEditor`, editing the versioned rate card |
| 17 provider calls in 12 use cases recording by hand; three SSE parsers; failed calls unrecorded; `record()` fire-and-forget | `ProviderGateway` + an architecture test; one stream parser that asks for usage (`usage: {include: true}`) |
| Three token counters (ledger units, `User.tokensConsumedLifetime`, journal `costEstimate`) | ledger units only; `tokensConsumedLifetime` is derived or removed; the journal keeps only a reference to ledger rows |
| Workspace header `Math.max(server total, client running sum)`; a client-sent `costEstimate` stored for background tasks | the server's live meter is the only running figure; no client-sent costs |
| About 12 euro formatters, USD shown to users, "Costo LLM" labels covering images | `lib/money/format.ts`; customers see credits; labels "Costo del servizio" |
| `UserLimits` stored but never enforced; tokens (`maxMonthlyTokensK`) and EUR (`maxMonthlyCostEur`) planned side by side | the narrowing caps of the project tree, expressed in credits; token limits retired |
| Customers see provider, infra and margin (HubCostsTab, CostDetailDrawer, workspace) | the same components with an audience prop: credits for customers, full detail for the superadmin |
| Statements charge `totalEur` (margin included); customers see cost lines | frozen statement with a customer variant (credits, no provider cost or margin) and an internal variant (C4); the wallet movements are the customer's prepaid record |
| Kiosk caps on UTC months, statements on Europe/Rome | Europe/Rome everywhere |
| Docs disagree (SERVICE_PLANS §3.3/§4.0 rate card in Andy and `totalEur`; COST_LEDGER §5.1/§8 describe unbuilt behaviour) | this document is the reference; those sections are marked superseded when phase C1 starts |

## 7. Phases (the skill's path)

| Phase | Content | Depends on |
|---|---|---|
| **C0 Ledger completeness** (done 2026-12-10, except the two items below) | `ProviderGateway`, one row per attempt with outcome, ids chosen by Andy, awaited write + outbox + reconciler, usage requested explicitly (OpenRouter `usage: {include: true}`), one token counter, Europe/Rome month, CI egress test, append-only test | — |
| **C1 Money module** | integers, versioned rate card with ECB FX, spend modes, wallet lots (paid-credit validity as an installation parameter, default 100 years; grants keep their own short expiry), one formatter, audience prop on the cost views, one rate editor | C0 |
| **C2 Budget and stop** | actions, local budget source, live meter, pre-call check, stop with draft, estimate as warning, guest caps per kiosk and IP, persisted sessions for runs | C0, C1 |
| **C3 Store connector** | WooCommerce + its plugins + TassoPay take the payment (the only payment path of the open-source app; no refunds, subscriptions or auto-recharge are built): prepare-purchase link, signed `order.paid` / `order.refunded` receiver, pack-table check, wallet lots; later redeem codes, trial requests and entitlement grants (registry of paid entitlements, [SITE_ADDRESS_TIERS.md](../specs/SITE_ADDRESS_TIERS.md) §4b); Account Hub "Piano e crediti"; test store for the beta | C2, AH1, store plugin v0, the staging stack |
| **C4 Statements** | frozen customer and internal variants | C1 |
| **C5 Invoices** | none in Andy: the store's e-invoice plugin (or by hand for now) | — |

C0 status (2026-12-10): done and live in the code: gateway for every paid call, one row per attempt
with outcome (failed/none and unknown rows are non-billable), awaited write with outbox and reconciler,
CI egress test (`providerEgress.test.ts`) and append-only test, `CostTransactionService.record()` removed.
Deferred: one token counter (T: the lifetime counter `incrementTokensConsumed` stays, marked
`TODO(C0 T)`) and the Europe/Rome kiosk month (R1). The explicit usage request is implemented behind
`PROVIDER_USAGE_ACCOUNTING`, present but off by default.

C0–C2 are useful with no payments at all: correct costs, a live cost on screen, clean stops for kiosk
and run caps, and the €1 demo as a `prepaid` grant set by the superadmin.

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
