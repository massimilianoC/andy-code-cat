# Monthly Billing — Statements, Spend Modes and Alerts

**Status:** Proposal (2026-12-09), owner decisions pending (§7)
**Builds on:** [COST_TRANSACTION_LEDGER_SPEC.md](COST_TRANSACTION_LEDGER_SPEC.md) (the ledger is the single
source of truth for every figure, §0), [SUPER_ADMIN_SPEC.md](SUPER_ADMIN_SPEC.md) (per-user limits and plans
stored, not enforced), [KIOSK_MODE.md](KIOSK_MODE.md) (guest spending cap per kiosk).

## 1. Problem

The first adopters use Andy without any way to top up a budget. Their spending has to be charged
**after the fact, once a month**, from a statement both sides can check. Today Andy shows live
totals (Spesa AI, Consumi, project analytics) but has no closed period, no statement, no spend
mode and no alert: `UserLimits.maxMonthlyCostEur` is stored and never enforced.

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

- **B1 — Statement:** monthly aggregation from the ledger, draft and close, statement page in
  Consumi (account) and in the admin (every account), CSV/JSON/HTML export. No enforcement.
- **B2 — Thresholds and alerts:** threshold per account, 50/80/100 % alerts (bell + e-mail), closed
  statement e-mailed.
- **B3 — Spend modes:** `postpaid` / `blocked` / block-at-threshold, checked once before every paid
  call (the run cap's existing check point), with a clear refusal message.
- **Later:** prepaid wallet and top-up; organisations (§7.1); fiscal invoicing stays outside Andy.

## 5. Not in scope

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

1. **Billing account:** the user account now (no organisations in Andy), with lines per project;
   organisations later. Or organisations now?
2. **Amount charged:** the EUR on the row (what the app showed live; recommended), or USD × the
   month's ECB rate fixed at the close?
3. **Close day:** day 3 of the next month?
4. **Fixed monthly fees** (hosting, published sites, storage) in the statement, or AI costs only?
5. **Default threshold** for first adopters (e.g. 50 €/month, alerts only, no block)?
