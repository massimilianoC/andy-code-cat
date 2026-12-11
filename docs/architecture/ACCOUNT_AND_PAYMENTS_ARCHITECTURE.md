# Account, Cost and Payments: Module Architecture

**Status:** Planned (2026-12-09, revised): **local first**. C0 built (2026-12-10); **C1 minimal built**
(beta-hardening B1, 2026-12-10, §9: rate card, spend modes, wallet, gate); **C2 budget and stop built**
(beta-hardening B2, 2026-12-11, §10: holds with reservation, live meter and stop, clamp, kiosk caps as
ledger sums), on branch `feat/b2-budgets-holds` awaiting independent review. C1's remaining parts and
C3–C5 not built.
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

**Who pays (owner, 2026-12-10, decided; built in C1 minimal, §9):**
- attempts that fail, or are retried, because of Andy are recorded with `charge: false`;
- a generation stopped mid-stream is paid for what it consumed;
- an image job that fails after the provider accepted it is paid at the estimate.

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
| **C1 Money module** (minimal part built 2026-12-10, §9; ECB FX, lots, one formatter, audience prop remain) | integers, versioned rate card with ECB FX, spend modes, wallet lots (paid-credit validity as an installation parameter, default 100 years; grants keep their own short expiry), one formatter, audience prop on the cost views, one rate editor | C0 |
| **C2 Budget and stop** (built 2026-12-11, §10; persisted sessions for runs remain) | actions, local budget source, live meter, pre-call check, stop with draft, estimate as warning, guest caps per kiosk and IP, persisted sessions for runs | C0, C1 |
| **C3 Store connector** | WooCommerce + its plugins + TassoPay take the payment (the only payment path of the open-source app; no refunds, subscriptions or auto-recharge are built): prepare-purchase link, signed `order.paid` / `order.refunded` receiver, pack-table check, wallet lots; later redeem codes, trial requests and entitlement grants (registry of paid entitlements, [SITE_ADDRESS_TIERS.md](../specs/SITE_ADDRESS_TIERS.md) §4b); Account Hub "Piano e crediti"; test store for the beta | C2, AH1, store plugin v0, the staging stack |
| **C4 Statements** | frozen customer and internal variants | C1 |
| **C5 Invoices** | none in Andy: the store's e-invoice plugin (or by hand for now) | — |

C0 status (2026-12-10): done and live in the code: gateway for every paid call, one row per attempt
with outcome (failed/none and unknown rows are non-billable), awaited write with outbox and reconciler,
CI egress test (`providerEgress.test.ts`) and append-only test, `CostTransactionService.record()` removed.
Deferred: one token counter (T: the lifetime counter `incrementTokensConsumed` stays, marked
`TODO(C0 T)`) and the Europe/Rome kiosk month (R1). The explicit usage request is implemented behind
`PROVIDER_USAGE_ACCOUNTING`, present but off by default.

C1 minimal status (2026-12-10): built as specified in §9 (branch `feat/b1-wallet-spend-modes`):
integer money, the rate card (`rate_card_versions`, version 1 seeded from the old table), spend modes
with kill switch, the wallet (`credit_movements`), `rateCardVersion` / `creditsMicro` / `charge` on
every new ledger row, the gate in the gateway, the superadmin "Crediti" tab and the customer's
"Crediti di servizio". Not built from C1: ECB FX per period, lots with expiry enforcement, one
formatter for every cost view, the audience prop.

C2 status (2026-12-11): built as specified in §10 (branch `feat/b2-budgets-holds`): the prepaid cache
(`credit_accounts`) with its reconciler, actions with holds and leases (`credit_actions`), the hold that
grows while a stream is metered, the pre-call check on known cost, the `max_tokens` clamp, the stop that
keeps the partial, and the kiosk caps as ledger sums in the Rome window with a neutral answer to guests.
R1 (Rome month for kiosks) is closed. Not built from C2: persisted sessions for runs. Next: B3.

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

## 9. C1 minimal (beta-hardening B1, 2026-12-10)

The smallest C1 that lets the superadmin put one account on prepaid credit, give it credit by hand,
and have Andy refuse paid calls once that credit is gone. **Owning rules:** §1 rules 2, 4, 5, 7, 10,
11, 13. **Risk tier:** critical. Payments (C3), budgets with reservation and the live meter for
interactive flows (C2/B2) are not part of it.

### 9.1 Money

`domain/billing/Money.ts`. Integers only:
- **micro-credits** (`MicroCredits`, branded `bigint`, 1 credit = 10^6);
- **cents** (`Cents`, branded `bigint`) for euro amounts typed by a person;
- **1 € = 100 credits**, so 1 cent = 1 credit = 10^6 micro-credits;
- a ledger row's customer price becomes micro-credits once, when the row is priced, **from the
  unrounded price** (`microCreditsFromEur`: `round(eur × 10^8)`), never from the micro-euro
  `totalEur` already rounded to 6 decimals. 1 micro-credit = 10^-8 €, so a sub-micro-euro call (an
  embedding of about 1.9e-7 USD) keeps a positive amount instead of rounding to 0. Rows spooled
  before C1 that reach the ledger without it fall back to `round(totalEur × 10^8)`.

Decimals exist only in presentation. Amounts cross HTTP as decimal strings of micro-credits.

### 9.2 Rate card: one rate table, versioned

Before C1 the one rate table was `PlatformConfig.costRates` (superadmin Cost Policy), with the
`COST_POLICY_*` environment variables as bootstrap defaults. C1 does not add a second table: it
**turns that table into the rate card**.
- Collection `rate_card_versions`, append-only: `version` (unique, 1, 2, …), `effectiveFrom`,
  `createdAt`, `createdByUserId`, `source` (`seed` | `superadmin`) and the whole rate table
  (`usdToEurRate`, `platformMarkupPct` = markup factor − 1, `infraCostPct`, the flat rates,
  `perType`).
- **Active version:** the highest `version` whose `effectiveFrom` is not in the future.
- **Version 1** is written at the first boot (API or worker, whichever is first; the unique index
  makes the other a no-op) from `PlatformConfig.costRates` when present, else from
  `COST_POLICY_USD_TO_EUR_RATE`, `COST_POLICY_PROVIDER_MARKUP_FACTOR` and the other `COST_POLICY_*`
  defaults. From then on `PlatformConfig.costRates` is not read or written.
- Saving the Cost Policy (`PATCH /v1/admin/cost/rates`, same body as before) **appends** a version:
  the active table with the saved fields over it. The editor shows the version it edits.
- Pricing (`CostTransactionService.price`) uses the cached active version (refreshed every five
  minutes, replaced at once on a save in the same process). If no version could ever be read, the
  environment defaults price the call and the row says `rateCardVersion: 0`.
- The ECB rate per period is out of scope: the FX is the manual rate stored in the version.

### 9.3 Ledger rows

Every row written from C1 on carries, besides what C0 writes:
- `rateCardVersion`: the version that priced it;
- `creditsMicro`: its customer price in micro-credits (`int64`; 0 for `none`/`unknown` rows);
- `charge`: whether the row consumes the account's credit.

Rows stay append-only (no update, no backfill); rows written before C1 have none of the three and
never count against a balance.

**`charge` is true only when** the paying account was `prepaid` when the attempt was admitted,
**is still `prepaid` when the row is written** (the gateway re-reads the mode, through the cache,
before writing a row it would charge; if that read fails the admission value stands), **and** the
attempt is chargeable under the who-pays rules (§4). Consumption while the account was `unlimited`
is never deducted later, when the mode changes: `charge` is decided on the row and never revised.

| How the attempt ended | Chargeable |
|---|---|
| completed (2xx, body read) | yes |
| stopped mid-stream by the caller, the user or the budget (`stopped`, abort after the response) | yes, for what it consumed |
| image request accepted (2xx) whose body then broke off | yes, at the estimate (price table, else flat rate) |
| text request whose stream or body broke off with a read error (not a stop) | no: a failure on Andy's side |
| failed (non-2xx, network error), aborted before the response, refused | no (and its amount is 0) |
| basis `none` or `unknown` | no (amount 0) |

A retry carries `retryOf`: the attempt that was retried failed (non-2xx, amount 0, not chargeable);
the retry that produced the answer is charged like any attempt. A future caller that retries
after a 2xx it judged unusable must make the first attempt non-chargeable before such a retry
ships (it is not needed today: the only retries are after HTTP failures).

### 9.4 Spend modes

`unlimited | prepaid | blocked`, one per account (the account is the user that pays, §9.6), stored
in `account_spend_modes` (`_id` = account id).
- **A missing record takes the installation default.** No migration: with nothing configured the
  default is `unlimited`, so every existing account, the owner's included, keeps today's behaviour.
  `unlimited` stays a fully supported mode, not a transition state.
- **Installation default** (accounts without a record of their own), resolved in this order:
  1. the account's own record (`account_spend_modes`);
  2. `PlatformConfig.billing.defaultSpendMode`, set by the superadmin in Admin → Configurazione,
     panel "Crediti di servizio" (`PATCH /v1/admin/config` `{ billing: { defaultSpendMode } }`;
     `null` removes the choice);
  3. `DEFAULT_SPEND_MODE` in the environment (`unlimited | prepaid`, case and spaces forgiven, any
     other value stops the boot; unset = no environment default): the bootstrap value of a new
     installation;
  4. `unlimited`.

  The default is `unlimited` or `prepaid`, never `blocked`. It is read like an account's mode (the
  same cache, deadline and last-known grace) and only when it decides, i.e. for an account without
  a record. A superadmin change applies at once in the API process and within 30 s in the worker.
- Only the superadmin changes a mode; each change writes an `admin_audit_logs` entry.
- **Kill switch** `SPEND_ENFORCEMENT_FORCE_PREPAID=true` (installation, environment; `1`, `yes`,
  `on` are accepted too): every account whose effective mode is `unlimited` (its record, or the
  installation default) is treated as `prepaid`; `blocked` is never relaxed.
  The API and the worker log a warning at boot while it is on. With it on, an account that has no
  credit is refused: it is an emergency brake, not a configuration.
- The mode is read through a per-process cache of 30 s, dropped on every write made by that process
  (a read that was in flight during the write does not put the old mode back). Another process (API
  vs worker) sees a change within 30 s.
- Each read has a 3 s deadline. When it fails or times out, the last mode this process read for the
  account is used if it is less than 5 minutes old; otherwise the gate refuses (`SPEND_CHECK_FAILED`).
  The balance read of a `prepaid` account has the same deadline and no stand-in: it fails closed.

### 9.5 Wallet: credit movements, no lots yet

Collection `credit_movements`, append-only, `_id` = `movementId`, the idempotency key the caller
chooses (the admin UI sends one per grant request). Each movement records `accountId`, `kind`
(`topup | gift | trial | promo | adjustment | reversal`), a signed `amountMicroCredits` (`int64`),
`expiresAt`, `note`, `createdAt`, `createdByUserId`, `source`.

- **Balance** = Σ movements of the account − Σ `creditsMicro` of its ledger rows with
  `charge: true`, two Mongo aggregations, no cache (read only for `prepaid` accounts).
- **Idempotent:** the same `movementId` twice records one movement; reused with a different account,
  kind or amount it is refused (`IDEMPOTENCY_KEY_REUSED`).
- **Signs:** `topup`, `gift`, `trial`, `promo` are positive; `reversal` negative; `adjustment` either.
  The superadmin may grant `topup` (credit paid outside Andy, e.g. invoiced by hand), `gift`,
  `trial`, `promo` and `adjustment`; `reversal` is reserved to the store connector (C3).
- **Expiry is recorded, not enforced.** `expiresAt` = now + `PAID_CREDIT_VALIDITY_YEARS` (installation
  parameter, default 100) unless the grant gives a shorter validity in days. No lots: the history of
  movements is enough to build lots with expiring-first consumption later, and until expiry is
  enforced lots would change no figure.
- **No reservation:** two actions started together both see the same positive balance; the balance
  can go below zero by what they spend. Budgets that reserve concurrent actions are B2 (C2).
- Account deletion: movements are kept with `accountId` → `deleted-user` and the note cleared (the
  ledger's rule-12 exception); the spend-mode record is deleted.

**Cancelling a grant is a reversible soft delete** (`domain/billing/GrantChain.ts`). The superadmin
can "Annulla" a grant made by hand (`source: superadmin`, positive, not itself a cancel or restore)
and later "Ripristina" it, as many times as needed. Nothing is edited or deleted:
- cancel *n* of grant *G* is a negative `adjustment` with `movementId` `cancel:<G>:<n>` and
  `cancelsMovementId = G`;
- restore *n* is a positive `adjustment` `restore:<G>:<n>` with `restoresMovementId =
  cancel:<G>:<n>`, giving back exactly what cancel *n* took;
- both carry `chainOf = G` and `chainStep` (cancel *n* = 2*n*−1, restore *n* = 2*n*). A unique partial
  index on `(chainOf, chainStep)` holds one movement per step, and the step's parity is its action:
  only a live grant can be cancelled, only a cancelled grant restored, whatever the timing of two
  requests;
- the request names its cycle *n* (from the view the superadmin acted on). The same cycle again
  returns the stored movement (`200`, `created: false`): a double click or a retry records once. A
  transition that does not fit the chain is refused (`409`: `CREDIT_GRANT_ALREADY_CANCELLED`,
  `CREDIT_GRANT_NOT_CANCELLED`, `CREDIT_GRANT_STATE_CHANGED`);
- **how much a cancel takes:** by default only the unspent part, `min(grant, balance floored at 0)`
  (`CREDIT_NOTHING_TO_CANCEL` when that is 0); or, chosen explicitly, the whole grant, which may take
  the balance below zero, so the account is then refused paid calls;
- **concurrency:** the cancels and restores of one account run one at a time in the API process, so
  two "unspent part" cancels of different grants do not both take the same leftover. What is not
  serialised (a paid call charged during the cancel, a cancel from another process) can still make
  an unspent-part cancel take more than is left, and the balance then goes below zero. It only
  removes credit, never adds it, and the matching restore gives back exactly what was taken;
- the grant's state (`live | cancelled`) is derived from its chain and shown to the superadmin and,
  without notes, to the customer;
- each cancel and restore writes an audit entry (`admin_cancelled_credit`, `admin_restored_credit`).
  `reversal` stays reserved for the store connector (a refund, C3).

API: `POST /v1/admin/users/:userId/credits/:movementId/cancel` `{ cycle, scope?: "unspent" | "full",
note? }` and `.../restore` `{ cycle, note? }`.

### 9.6 The gate before the provider

`ProviderGateway.callJson` and `callStream` admit every attempt before contacting the provider:
- the **account that pays** is the call's `userId`, which is already the paying owner on every
  path: the project's owner for the owner's own calls; the **kiosk owner** for a kiosk guest's run or
  proposal (the guest pays nothing, the kiosk owner's account does); the run's owner for a
  background run (whoever started it inside a kiosk, `actorUserId` only records who acted);
- `unlimited` → admitted, **no balance read**; rows `charge: false`;
- `prepaid` with balance > 0 → admitted; rows `charge` per §9.3;
- `prepaid` with balance ≤ 0 → refused, reason `rejected_balance`, error `CREDIT_EXHAUSTED` (402);
- `blocked` → refused, reason `rejected_blocked`, error `SPEND_BLOCKED` (403);
- the mode or the balance cannot be read → refused, reason `rejected_check_failed`, error
  `SPEND_CHECK_FAILED` (503): money checks fail closed.

A refusal never reaches the provider. It writes one `rejected` row at zero cost (`recordRejection`,
`meta.rejectionReason`) and throws `SpendRefusedError` (`statusCode`, `code`, Italian
`userMessage`), which the HTTP error handler and the background-run engine already surface.
Callers that used to turn any provider error into a fallback (classification, prefill, the
generation stream, image-prompt optimisation, image-direction suggestion, the enrichment brief and
appendix) rethrow it. Work that runs after the request answered (image generation, enrichment)
records the refusal's `userMessage` on the failed image or trace. A kiosk guest keeps the generic
answer (the guest does not pay); the server log names the refusal code.

### 9.7 Superadmin and customer views

- **Superadmin** (`/admin/users`, user panel, tab "Crediti"): the effective mode and its source (the
  account's own record, or the installation default and where that comes from), mode selector,
  balance, grant form (amount in euro or credits, kind, note, optional validity) and the movement
  list with each grant's state and its "Annulla" / "Ripristina" action. API: `GET /v1/admin/users/:userId/credits`, `PATCH /v1/admin/users/:userId/spend-mode`,
  `POST /v1/admin/users/:userId/credits`. Contracts in `packages/contracts/src/credits.ts`.
- **Customer** (`GET /v1/users/me/credits`): for a `prepaid` account, the balance and the movements
  (kind, amount, date; never the admin note); for other modes only the mode. The dashboard KPI strip
  and the Consumi tab (since 2026-12-11 the Account Hub's "Crediti di servizio" section) show "Crediti di servizio" only for `prepaid` accounts; `unlimited` accounts see
  what they saw before. Wording per rule 13.

### 9.8 Three ways to stop someone, as built

| Level | What it does | What the person can still do | How it is undone |
|---|---|---|---|
| **Account suspension** (`isBlocked`, Admin → Utenti → Blocca) | login and refresh refused with `ACCOUNT_SUSPENDED`; sessions revoked; background runs of the account refused | nothing | unblock |
| **Spend mode `blocked`** (§9.4) | every paid call refused with `SPEND_BLOCKED` (403) | sign in, see and edit their work, publish, export | set another mode |
| **Cancelling a grant** (§9.5) | takes that credit back (the unspent part, or all of it) | everything a `prepaid` account can do while it has credit | "Ripristina" |

A **gift code not yet redeemed** is not credit yet: it is disabled in the store, where it was issued,
not in Andy (C3, `docs/specs/GIFT_CARD_REDEEM_MODULE.md`). Once redeemed, it is a grant like any other
and the levels above apply.

### 9.9 Acceptance (observable)

1. An account with no record runs as before; its new rows say `charge: false`, and no balance query
   runs for it.
2. The superadmin sets an account to `prepaid` and grants 1 € (100 credits): the account generates;
   its rows say `charge: true` with `creditsMicro` > 0; the balance falls by their sum.
3. When the balance is ≤ 0 the next paid call is refused with `CREDIT_EXHAUSTED`, no request reaches
   the provider, and a `rejected` row at 0 € with `rejectionReason: rejected_balance` is written.
4. `blocked` refuses with `SPEND_BLOCKED`, whatever the balance.
5. A grant sent twice with the same `movementId` records one movement.
6. Saving the Cost Policy creates version N+1; the next row carries `rateCardVersion` N+1.
7. With `SPEND_ENFORCEMENT_FORCE_PREPAID=true` an unlimited account without credit is refused; a
   blocked account stays blocked.
8. With `DEFAULT_SPEND_MODE=prepaid`, or the superadmin's default set to `prepaid`, an account without
   a record is enforced as prepaid and the superadmin view says "installation default"; the
   superadmin's choice wins over the environment, the account's own record over both.
9. Cancel → restore → cancel of one grant writes three linked adjustments and leaves the grant
   untouched; the same click twice writes one; a restore gives back exactly what its cancel took.

Evidence: unit tests for Money, rate-card selection, spend modes (cache, kill switch), wallet
(balance, idempotency, cancel/restore chains), the gate (refusals, no provider call, zero-cost rows) and the who-pays
flags; the architecture tests for paid egress and append-only (extended to `credit_movements` and
`rate_card_versions`).

## 10. C2 budget and stop (beta-hardening B2, 2026-12-11)

Built on branch `feat/b2-budgets-holds`. Everything below applies to accounts whose **effective spend
mode is `prepaid`**. An `unlimited` account behaves exactly as before C2: no hold, no cache read or
write, no clamp (the gateway asks the gate with `holdsDecide` and stops there when the admission says
`prepaid: false`). `blocked` is still refused by the gate before anything here runs.

### 10.1 The cache: `credit_accounts`, and the ledger as the truth

One document per prepaid account: `{_id: accountId, balanceMicro, reservedMicro, updatedAt}` (int64).

- `balanceMicro` is a **cache** of Σ movements − Σ charged ledger rows (the wallet's balance, §9.5). It
  is created lazily from those two aggregations the first time a hold needs it, and moved by one `$inc`
  in the same code path that writes a movement (`Wallet` → `onMovement`) or a charged ledger row
  (`costLedgerUsageSink` → `CreditHolds.applyCharge`), once per created row (never on a replay that
  found the row stored).
- `reservedMicro` is the sum of what open actions hold (§10.2).
- **Drift.** `CreditCacheReconciler` (worker, every 15 minutes; script
  `scripts/reconcile-credit-cache.ts`) compares each cached balance with the ledger. A difference seen
  twice, 5 s apart, with the same delta and the cache unchanged around each aggregation, is corrected
  with a conditional write (the value read) and an audit event `system_corrected_credit_cache`
  (actor `system:credit-reconciler`, `field`, `oldValue`, `newValue`, `reason`). The cached
  `reservedMicro` is compared, the same way (stable on two measurements), with what the account's
  open actions hold (Σ hold − released) and set to it: the moment between an action's end and its
  account's release is not a drift. A reserve below zero counts as zero in every hold (the pipeline
  clamps it), so a lost cache write never makes credit appear. **The reconciler
  never writes a movement**: an `adjustment` is a decision about money, the cache is not
  (`ledgerAppendOnly.test.ts` checks it statically).
- Known windows, all bounded by one call and corrected by the reconciler: a cache write that fails
  after its row is stored; a movement or charge landing while the cache document is being created
  lazily. Each errs by at most that row; the reconciler confirms and fixes it.
- `credit_accounts` and `credit_actions` are **mutable by design** (counters, not records): they are not
  in the append-only test, which instead checks they have one writer (`infra/billing/MongoCreditHoldStore.ts`).
  Account deletion removes both (`DeleteUser`, step "prepaid cache").

### 10.2 Actions and holds: `credit_actions`

Every paid user action of a prepaid account holds credit before it spends it. An action is opened
lazily, at the first paid attempt inside an entry point wrapped in `runInCreditAction(feature, work)`
(`application/billing/creditActionScope.ts`, AsyncLocalStorage): nothing is opened for an unlimited
account, and nested entry points join the outer action. An attempt outside any wrapped entry point
gets an action of its own (`attempt:<resourceType>`), closed with the attempt.

- **Hold.** One `findOneAndUpdate` on `credit_accounts` with a pipeline update: filter
  `$expr: (balanceMicro − reservedMicro) > marginMicro`; update `reservedMicro += min(free, stepMicro)`.
  No read-then-write, no version filter, no retry: under concurrency each hold gets what is free at
  its turn, and only an account with no more than the margin free is refused.
- **Step** `CREDIT_HOLD_STEP_EUR` (default 0.20 €); **margin** 0.02 € (`SPEND_MARGIN_EUR`).
- **Action document** `{_id: actionId, accountId, feature, holdMicro, chargedMicro, releasedMicro,
  status: open|closed|expired, leaseUntil, openedAt, closedAt?, ref?}`. Every write to it is
  conditional on `status: "open"`, so the process and the sweeper never both release a hold.
- **Lease** `CREDIT_ACTION_LEASE_MS` (default 2 min), renewed every third of it while the action is
  open. The worker's sweeper (every minute; also the script) ends actions whose lease passed and
  releases their hold; a process that comes back finds its action ended and gives back any step it
  takes after that.
- **Charges inside an action.** A charged row written inside an open action lowers `reservedMicro` by
  `min(charge, hold left)` in the same `$inc` that lowers `balanceMicro`. Closing the action releases
  the rest. A charge that lands after the action ended moves only the balance.
- **Background runs.** The worker opens one action per pick-up of a run (`run:<runId>:<attempt>`)
  around all its steps. The run's per-step cost ceiling (`spendBudget`) and the account's credit both
  meter the stream; **the narrower stops first** (`budget.exhaustedBy: "ceiling" | "credit"`). A run
  stopped for credit fails with `CREDIT_EXHAUSTED_DURING_ACTION` and its partial kept as a failed
  attempt, never the current version.

Wrapped entry points (feature names): `generation` (GenerateArtifact: workspace chat turn, focused
edit, the run's generation step), `vibe.classify`, `vibe.prefill` (prefill, brief, proposal variants),
`optimize.prompt` (execute and stream), `optimize.image-prompt`, `image.suggest`, `image.generate`
(interactive and background), `enrichment` (AssetEnrichmentPipeline: document brief, image analysis),
`didactic.knowledge`, `didactic.ask`, `template.draft`, `kiosk-guest.proposal`, `background-run`.

### 10.3 Growing the hold

A metered stream grows its action's hold a step at a time when its running cost comes within the
margin of what the hold covers (the same conditional `findOneAndUpdate`). It is stopped **only when an
extension fails**. An action costing three steps or more runs to the end while the account has credit
(tested).

**Concurrent calls of one action** (review B2, 2026-12-11) share its hold, so they are checked
together: each call in flight keeps a claim on the action (a stream's live meter, or the whole price a
call holds up front: an image, a single answer). A stream goes on while the **sum** of the claims plus
one margin per call in flight stays below what the hold covers; an image or a single answer is held
beyond what the other claims already spend. A claim is released once its call's row is written (its
charge has then come off the hold). Three streams of one action under `Promise.all` with 0.50 € stop
together within one margin of the credit (tested).

### 10.4 Pre-call check on known cost

Before the request leaves, the gateway holds what is already known of the call:
- an **image**: its price (the SiliconFlow per-image table and/or the rate card's flat image rate, the
  dearer) plus the margin; refused if the hold cannot cover it;
- a **streamed chat**: the prompt (estimated tokens × input price: text at 4 characters per token,
  each image part at a fixed 1600 tokens, never its base64) and the smallest useful answer
  (§10.5) plus the margin;
- a **reasoning stream** (the request asks to reason, or the catalogue says the model reasons):
  like a single answer, its whole clamped cost, because its hidden
  reasoning tokens never reach the live meter (review should-fix 5);
- a **single (non-streamed) answer**, which cannot be stopped half-way: its whole possible cost
  (prompt + `max_tokens`, or 8192 when unbounded), as far as the credit goes, then clamped (§10.5).
  A call held up front that names no `max_tokens` is sent with the figure its hold covers (8192 or
  the clamp), never with the provider's default (review should-fix 6).

A refusal here is `CREDIT_EXHAUSTED` (`rejected_balance`) when nothing could ever be held, otherwise
`CREDIT_INSUFFICIENT` (402, `rejected_insufficient_credit`). An estimate from history is never a
refusal (only a warning, where shown).

### 10.5 `max_tokens` clamp

For prepaid calls priced per output token: `max_tokens = min(requested, floor(affordable / output
price per token))`, where affordable is what the action can reach (streams: hold left + free beyond
the margin; single answers: the hold) minus the prompt and the margin. The minimum useful answer is
256 tokens, **4096 for a reasoning call** (the request asks to reason, or the catalogue says the model
reasons), never more than the caller asked for. Below the minimum the call is not made and is recorded
as a refusal. The clamp is written on the row (`meta.maxTokensClamped: {requested, sent}`) and sent as
`max_tokens` (or `max_completion_tokens` when the caller used that).

### 10.6 Live meter and stop for interactive streams

Every prepaid stream is metered (`SpendMeter`, chars/4 per token, priced with the call's estimate):
before each read, if the running cost plus the margin reaches what the hold covers, the hold grows; if
it cannot, the stream is stopped. The row is `interrupted`, charged for what was used (who pays, §9.3),
with `meta.stopReason: "budget"` and `meta.budgetLimit: "credit"`; the result carries
`budgetStop: "credit"`. The partial is kept as a failed attempt in the journal (GenerateArtifact's
`recordInterruption`), never as the current version. The user reads
`CREDIT_EXHAUSTED_DURING_ACTION`: «I crediti di servizio sono finiti durante l'operazione: il lavoro parziale non è stato applicato e la versione attuale non è cambiata. Per continuare serve una ricarica: contatta l'assistenza.» No screen shows the partial yet (it is in the journal only), so
the message does not promise a draft. The workspace shows this text for a background turn (the run's
error message), the run notification under its code. (the generation SSE `interrupted` event carries `stopReason`, `code`, `userMessage`; the
prompt optimiser and the didactic answer throw `CreditStoppedError`; a run fails with it).

### 10.7 Models and prices

The pre-call price of a chat call is the dearer of the bases that could price its row
(`application/billing/callPricing.ts`), read from memory only (no network on the write path; FX stays
the rate card's):

| Model | Basis used before the call |
|---|---|
| SiliconFlow model in the per-token table | the table (the row is priced from it) |
| OpenRouter model with `PROVIDER_USAGE_ACCOUNTING=true` and a catalogue price | the catalogue (the provider reports the cost) |
| OpenRouter model with a catalogue price, usage accounting off | the dearer of the catalogue and the rate card's flat text rate |
| any model with no table or catalogue price (unknown, local, a cache miss) | the rate card's flat text rate (`textEurPer1kTokens`): usable, never free |
| a model the flat rate also prices at 0 (flat rate set to 0) | not priced: **refused for prepaid** with `MODEL_NOT_PRICED` (422, `rejected_not_priced`) |
| images | the SiliconFlow per-image table and the flat image rate, the dearer; neither → `MODEL_NOT_PRICED` |

Rows priced at the flat rate keep `costBasis: "estimate"` (the existing label for the rate card's
flat values) rather than a new `price-table` label.

### 10.8 Kiosk guests: caps as ledger sums, neutral refusal, owner notice

- **Kiosk monthly spending cap**: Σ of the kiosk's guest rows since 00:00 Europe/Rome of the first of
  the month (R1 closed: the kiosk month and the monthly creation count are Rome months now).
- **Per-network daily cap** (`KIOSK_GUEST_IP_DAILY_CAP_EUR`, **default 0 = off**: a totem, a school or
  an office behind one NAT is one network, so the installation sets a value only when the owner decides
  one; TODO, the owner's direction: an installation default overridable per kiosk): Σ of the guest
  rows carrying the network's `guestIpKey` since 00:00 Europe/Rome, across kiosks. `guestIpKey` is a
  day key: HMAC-SHA256, under a key derived from the IP salt with the label `kiosk-guest`, of the Rome
  day and the network as the rate limiter groups it (IPv6 by /56). It is set on every row of a guest's
  proposal and run, taken when the proposal or run starts; the IP itself is never stored. The same
  network gives an unrelated key on another day and in a form submission, so rows cannot be linked
  across days or with the form hashes (review should-fix 8); a run that crosses midnight keeps the key
  of the day it started. No cache on these sums.
- **Monthly creations** stay the atomic counter on the kiosk (a count, not money).
- **The owner's credit** is checked before a guest run is queued (the gate), and the proposal's calls
  hold it like any other action.
- **Every refusal** at a cap or for credit writes one zero-cost `rejected` row on the owner
  (`meta.rejectionReason`: `rejected_kiosk_spend_cap`, `rejected_ip_spend_cap`,
  `rejected_kiosk_quota`, or the gate's reason), carrying the kiosk and the guest's `guestIpKey`.
  Refusals by the in-memory rate limiters (per IP and per kiosk per hour) write no row, so a flood
  cannot grow the ledger.
- **The guest** reads only `KIOSK_GUEST_UNAVAILABLE` (503): «Il servizio è momentaneamente non
  disponibile, riprova più tardi.» It never says that the operator ran out. The older codes
  `KIOSK_GUEST_QUOTA_REACHED` and `KIOSK_GUEST_SPEND_CAP_REACHED` stay in the contracts for pages opened
  before C2 and read the same neutral text.
- **The owner** gets the real reason through the notifications (`kiosk_guest_refused`), **at most one
  per kiosk and reason per hour** (`notification_throttles`, one atomic upsert). Only the API sends
  it: every guest refusal happens there, at the proposal or the start of a run (a run already queued
  that stops for credit fails like any run of the owner, told by its run notification, not by this one).

### 10.9 Configuration

| Variable | Default | Meaning |
|---|---|---|
| `CREDIT_HOLD_STEP_EUR` | 0.2 | one hold step (0.01–5) |
| `CREDIT_ACTION_LEASE_MS` | 120000 | an action's lease (30 s–30 min), renewed every third |
| `KIOSK_GUEST_IP_DAILY_CAP_EUR` | 0 (off) | what one guest network may spend per Rome day across kiosks (0 = off) |

### 10.10 Acceptance (observable)

1. An unlimited account makes no read or write on `credit_accounts` / `credit_actions` and its
   requests are sent as asked (tested with zero store calls).
2. 50 concurrent actions with charges on one account on a real mongod: `reservedMicro ≤ balanceMicro`
   at every sample, Σ charged never above the credit, and 50 concurrent holds with credit for all get a
   full step each (no false refusal, no retry).
3. An action costing three steps grows its hold and completes; the stream stops only when an
   extension fails, keeps its partial and says `stopReason: "budget"`, `budgetLimit: "credit"`.
4. A charge inside an action lowers `reservedMicro` by `min(charge, hold left)`; closing releases the
   rest; an expired lease is swept once and the dead action cannot grow.
5. The reconciler corrects a confirmed drift with an audit event and writes no movement; a moving
   difference is left for the next run.
6. A reasoning call whose 4096-token minimum is not affordable is refused before the provider; the
   same call without reasoning goes, clamped.
7. Kiosk caps are ledger sums in the Rome window; every refusal writes a `rejected` row; the guest
   reads the neutral message; the owner gets one notice per kiosk per hour.

Evidence: `infra/billing/__tests__/creditHolds.e2e.test.ts` (mongod), `ProviderGateway.credit.test.ts`,
`callPricing.test.ts`, `CreditHold.test.ts`, `KioskGuestRefusalNotifier.test.ts`,
`kioskGuest.e2e.test.ts`, `ledgerAppendOnly.test.ts`, `providerEgress.test.ts`.
