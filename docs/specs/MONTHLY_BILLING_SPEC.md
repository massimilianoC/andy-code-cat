# Monthly Billing — Statements, Spend Modes and Alerts

**Status:** B1 built (2026-12-09, branch `feat/cost-monthly-statements`); B2–B3 proposal. Defaults taken
for the open decisions are in §7 — the owner may revise them.
**Builds on:** [COST_TRANSACTION_LEDGER_SPEC.md](COST_TRANSACTION_LEDGER_SPEC.md) (the ledger is the single
source of truth for every figure, §0), [SUPER_ADMIN_SPEC.md](SUPER_ADMIN_SPEC.md) (per-user limits and plans
stored, not enforced), [KIOSK_MODE.md](KIOSK_MODE.md) (guest spending cap per kiosk).

## 1. Problem

The first adopters use Andy without any way to top up a budget. Their spending has to be charged
**after the fact, once a month**, from a statement both sides can check. Today Andy shows live
totals (Spesa AI, Consumi, project analytics) but has no closed period, no statement, no spend
mode and no alert. `UserLimits` has no monthly cost cap yet: `maxMonthlyCostEur` is proposed in
COST_TRANSACTION_LEDGER_SPEC.md §8 and added with SERVICE_PLANS_AND_PAYMENTS.md SP3.

## 2. What already exists (reused, not rebuilt)

- `cost_transactions`: one immutable row per call, with `userId`, `projectId`, optional `kioskId` and
  `kioskGuest`, model, provider cost in USD and EUR, infrastructure share, markup, total, `costBasis`
  and a snapshot of the rates used. Corrections are `voided` rows pointing to their correction
  (`voidedByTxId`); a deleted project or account keeps (anonymized) rows.
- The rates live in `PlatformConfig.costRates` (`usdToEurRate`, markup, infra share).
- The noreply mailbox and the `email_outbox` queue (PROJECT_HUB_SPEC) send e-mail with retries.
- Project names survive deletion through soft delete.

## 3. Design (lessons from a sibling LLM gateway, adapted)

1. **The ledger stays the only source.** A statement is a frozen *view* of ledger rows; nothing is
   ever rewritten in the ledger. Adjustments after a close are new rows in the current month
   (void + correction), so they appear in the next statement.
2. **Prices are frozen on the row** (already true). The EUR amount on the row is what the user saw
   live in the app, so it is the amount charged; the statement also records the rate snapshot(s)
   it found, for audit.
3. **One statement per billing account and month**, collection `cost_monthly_statements`:
   - `{ accountId, period: "YYYY-MM" (Europe/Rome), status: "draft" | "closed", version, contentHash,
     totals, lines[], generatedAt, closedAt }`;
   - lines by project, by kind (generation, chat, media, kiosk guests per kiosk), by model;
   - a statement exists also at 0 € (a month with no use is stated, not missing);
   - the draft is recomputed nightly; it is **closed on day 3 of the next month** (late rows of the
     month's last runs are in) and from then on immutable. A correction after the close is a new
     `version` of that statement only by an explicit superadmin action, with a reason; otherwise it
     goes to the next month.
4. **Exports:** CSV of the rows (`;` like the other exports), JSON summary, printable HTML (PDF from the
   browser). The closed statement is e-mailed to the account and to the superadmin.
5. **Spend mode per account** (superadmin only), `postpaid` (default for first adopters: never blocks,
   records everything), `blocked` (no new paid call), later `prepaid` (wallet, out of scope here).
   The ledger is the same in every mode; only the check before a paid call changes.
6. **Soft thresholds and alerts:** `maxMonthlyCostEur` becomes the account's monthly threshold.
   Alerts at 50 / 80 / 100 % to the account and to the superadmin (one each per month and level, in
   the notification bell and by e-mail). Reaching 100 % blocks only when the superadmin chose
   "block at threshold" for that account.
7. **Kiosk guests** are the kiosk owner's spending: their own lines in the owner's statement, within
   the kiosk's own cap (KIOSK_MODE §12).

## 4. Phases

- **B1 — Statement (built, §8):** monthly aggregation from the ledger, draft and close, statement page in
  Consumi (account) and in the admin (every account), CSV/JSON/HTML export. No enforcement.
- **B2 — Thresholds and alerts:** threshold per account, 50/80/100 % alerts (bell + e-mail), closed
  statement e-mailed.
- **B3 — Spend modes:** `postpaid` / `blocked` / block-at-threshold, checked once before every paid
  call (the run cap's existing check point), with a clear refusal message.
  **Partly built 2026-12-10 by C1 minimal** (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4, §9.6):
  modes `unlimited` (this spec's `postpaid`, the default when no record exists), `prepaid` and
  `blocked`, checked in the provider gateway before every paid call. Block-at-threshold remains open.
- **Later:** prepaid wallet and top-up; organisations (§7.1); fiscal invoicing stays outside Andy.

## 5. Not in scope

Plans, card payments and the charging of closed statements are now specified in
[SERVICE_PLANS_AND_PAYMENTS.md](SERVICE_PLANS_AND_PAYMENTS.md) (§4); B2 and B3 stay here.

- Issuing fiscal invoices (electronic invoicing): the statement is the detail the operator uses to
  invoice; Andy is not the invoicing system.
- Payments, cards, top-ups.

## 6. Gaps in the ledger to close first

- Calls missing from the ledger and the double count of chat tasks listed in the ROADMAP "one modular
  prompt pipeline" item: a statement is only as right as the ledger.
- Rows written before 2026-12-08 lack `costBasis`; statements start from the first full month after
  B1 ships (older months stay visible as live totals, not statements).
- Optional: refused and failed calls as 0 € rows with an outcome (useful to explain a statement,
  not needed to charge it).

## 7. Owner decisions

**Defaults taken 2026-12-09 (owner may revise)** — B1 is built on these:

1. **Billing account:** the user account (no organisations); lines per project.
2. **Amount charged:** the EUR `totalEur` on each ledger row — what the app showed live. The statement
   records the rate snapshots it found on the rows (USD→EUR, markup, infra share, with row counts).
3. **Period and close:** calendar month in Europe/Rome; closed at 00:00 Europe/Rome on **day 3** of the
   next month; a closed statement is immutable (stored with `version` and a sha256 `contentHash` of its
   canonical JSON). The open month (and a due month the worker has not closed yet) is computed on the fly
   as a draft, shown as **bozza**.
4. **Content:** AI and media costs only (what the ledger holds); no fixed fees yet.
5. **Voids and corrections:** voided rows are left out (and counted); correction rows count in the month
   they were written.
6. **Kiosk guests:** their own lines per kiosk in the owner's statement.
7. **First statement month:** December 2026 (`COST_STATEMENT_FIRST_PERIOD`). It contains rows of 1–7
   December written before `costBasis` existed; the ledger counts them as measured (ledger spec §0), so
   the month is stated rather than left as live totals (§6 suggested starting a month later).
8. **E-mail on close:** off by default; a superadmin switch (Report costi) queues, for each newly closed
   statement, a short message with the link to the report page (no attachment) through `email_outbox`.
   The copy to the superadmin of §3.4 is left to B2.

The original questions, answered by the defaults above until the owner decides otherwise (5 belongs to B2):

1. **Billing account:** the user account now (no organisations in Andy), with lines per project;
   organisations later. Or organisations now?
2. **Amount charged:** the EUR on the row (what the app showed live; recommended), or USD × the
   month's ECB rate fixed at the close?
3. **Close day:** day 3 of the next month?
4. **Fixed monthly fees** (hosting, published sites, storage) in the statement, or AI costs only?
5. **Default threshold** for first adopters (e.g. 50 €/month, alerts only, no block)?

## 8. B1 as built (2026-12-09)

**Source and rules.** A statement is a pure function of the account's `cost_transactions` rows of the
month (`application/cost/statements/buildCostStatement.ts`): same rows, account and project names in →
byte-identical canonical JSON (keys sorted at every level) and the same sha256 out, whatever the order of
the rows. Rounding is stated once in `packages/contracts/src/costStatement.ts`: every row amount becomes
an integer number of micro-euros (half away from zero), every total is an exact integer sum, and the
amount to charge is the total rounded to the cent. Sort orders: rows by `createdAt` then `txId`; lines by
total descending then key; days in calendar order (every day of the month, empty ones at 0).

**Content** (`CostStatementContent`, schema version 1): account (e-mail, name), period, bounds and close
instant, totals (provider, infra, markup, total, charge in cents, estimated part, calls, tokens, images,
voided rows left out), `byProject` (the account's own use; names resolved also for soft-deleted projects),
`byKiosk` (anonymous kiosk guests, `kioskGuest` rows; `byProject` + `byKiosk` partition the total),
`byKind` (resourceType), `byModel` (resourceSubtype), `byDay`, `rates`, and the rows themselves. Status,
version and close date sit outside the hash: a draft and the statement closed from the same rows carry the
same hash.

**Closing.** The worker (`worker.ts`) runs `CloseCostStatements` at start and every hour: every month from
the first statement month whose close instant has passed is closed for every account that existed in it
and has no statement yet (version 1, `closedBy: "scheduler"`), catching up after downtime. The unique index
(accountId, period, version) on `cost_monthly_statements` makes a repeated or concurrent close a no-op; no
code path updates a stored statement. On read the stored canonical JSON is checked against its hash; a
mismatch is refused (`COST_STATEMENT_INTEGRITY`), never served.

**Routes** (`presentation/http/routes/costStatementRoutes.ts`; JSON answers are canonical):

| Route | Who | Answers |
|---|---|---|
| `GET /v1/users/me/cost-statements` | the account | its months from the first statement month (or its creation month) to now: total, charge, calls, bozza/chiuso, hash |
| `GET /v1/users/me/cost-statements/:period` | the account | the statement JSON (closed, or draft) |
| `GET /v1/users/me/cost-statements/:period/export.csv` · `.xlsx` | the account | the files below |
| `GET /v1/admin/cost-statements?period=YYYY-MM` | superadmin | every account of the month with totals and status |
| `GET /v1/admin/cost-statements/:userId/:period` (+ `/export.csv`, `/export.xlsx`) | superadmin | any account's statement |

Refusals: `INVALID_PERIOD` (400), `COST_STATEMENT_PERIOD_UNAVAILABLE` (404: before the first statement
month, before the account existed, or in the future), `ACCOUNT_NOT_FOUND` (404), `INVALID_ACCOUNT_ID` (400).
Rate limits: 30/min for reads (as `/users/me/usage`), 20/min for files (as the project data exports).

**Exports.** CSV: the rows and a total line, with the conventions of the project data export (`;`, CRLF,
UTF-8 BOM, quoting and formula guard reused from `projectDataCsv.ts`); amounts in EUR with six decimals and
a decimal comma. Excel: sheets *Riepilogo, Progetti, Modelli, Tipi, Kiosk, Giorni, Righe*, amounts as
numbers with a euro format, written with SheetJS — already a dependency of the API for reading
spreadsheets, so no new package.

**Web.** Consumi tab (since 2026-12-11 the Account Hub's *Fatture e report*, ACCOUNT_HUB_AND_PROJECT_TREE.md §9.2) → *Report mensili* (month, total, bozza/chiuso, ↗ report, CSV, Excel). The report page
`/dashboard/reports/costs/[period]` (superadmin: `/dashboard/reports/costs/[period]/[userId]`) opens in a new
tab, renders the statement as it is, and prints as black on white. It lives under `/dashboard` because a
new root segment (`/reports`) would become a reserved slug and could shadow a published site at
`/reports/`. Superadmin → *Report costi*: month picker, every account with its figure, report and exports,
and the e-mail-on-close switch (`PlatformConfig.costStatements.emailOnClose`, `PATCH /v1/admin/config`).

**Not in B1:** a superadmin correction version (the model allows `version` > 1; no route writes one yet),
the copy of the closed statement to the superadmin, thresholds and alerts (B2), spend modes (B3).

