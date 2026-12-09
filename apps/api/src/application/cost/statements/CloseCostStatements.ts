/**
 * Closes the monthly cost statements that are due (MONTHLY_BILLING_SPEC.md B1). Run by the worker on
 * a timer; the only writer of `cost_monthly_statements`.
 *
 * Idempotent: a month is due once its close instant (day 3 of the next month, 00:00 Europe/Rome)
 * has passed; for each due month, every account that existed in it and has no closed statement yet
 * gets version 1, built by the same builder as the draft. The unique (account, month, version)
 * index makes a repeated or concurrent close write nothing. A closed statement is never rewritten.
 * A worker that was down on day 3 catches up at its next tick.
 *
 * When the superadmin turned it on (PlatformConfig.costStatements.emailOnClose, default off), each
 * newly closed statement queues one short e-mail to the account with the link to its report page.
 */
import { formatMicroEur, microToCents, type CostStatementSettings } from "@andy-code-cat/contracts";
import type { EmailMessage } from "../../../domain/email/Email";
import type { CostMonthlyStatementRepository } from "../../../domain/repositories/CostMonthlyStatementRepository";
import type { ICostTransactionRepository } from "../../../domain/repositories/ICostTransactionRepository";
import type { EmailQueue } from "../../email/EmailOutbox";
import { isPlainEmail } from "../../email/emailAddress";
import { CostStatements, groupByAccount } from "./CostStatements";
import { duePeriods, periodRange } from "./costStatementPeriod";

export interface CloseCostStatementsDeps {
    statementsUseCase: CostStatements;
    ledger: Pick<ICostTransactionRepository, "listForStatement">;
    statements: Pick<CostMonthlyStatementRepository, "insertClosed" | "listLatestForPeriod">;
    settings: () => Promise<CostStatementSettings>;
    /** Absent while MAIL_TRANSPORT is disabled: no e-mail is queued, whatever the setting. */
    email?: { queue: Pick<EmailQueue, "enqueue">; appBaseUrl: string };
    now?: () => Date;
}

export interface CloseReport {
    closed: number;
    failed: number;
    emailsQueued: number;
}

const MONTHS_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

export function monthLabelIt(period: string): string {
    return `${MONTHS_IT[Number(period.slice(5, 7)) - 1] ?? period} ${period.slice(0, 4)}`;
}

/** The short notice of a closed statement: the total and the link, no attachment. */
export function buildCostStatementEmail(input: { to: string; period: string; totalMicroEur: number; reportUrl: string }): EmailMessage {
    const charge = formatMicroEur(microToCents(input.totalMicroEur) * 10_000, 2, ",");
    const month = monthLabelIt(input.period);
    return {
        to: input.to,
        subject: `Andy — rendiconto costi di ${month}`,
        text: [
            "Ciao,",
            "",
            `il rendiconto dei costi di ${month} è chiuso.`,
            `Totale: ${charge} €`,
            "",
            "Il dettaglio per progetto, modello e giorno, con l'export CSV ed Excel, è qui:",
            input.reportUrl,
            "",
            "Questo messaggio è inviato automaticamente; non rispondere.",
        ].join("\n"),
    };
}

export class CloseCostStatements {
    constructor(private readonly deps: CloseCostStatementsDeps) { }

    async tick(): Promise<CloseReport> {
        const now = this.deps.now?.() ?? new Date();
        const report: CloseReport = { closed: 0, failed: 0, emailsQueued: 0 };
        for (const period of duePeriods(now)) {
            await this.closePeriod(period, now, report);
        }
        return report;
    }

    private async closePeriod(period: string, now: Date, report: CloseReport): Promise<void> {
        const { from, to } = periodRange(period);
        const done = new Set((await this.deps.statements.listLatestForPeriod(period)).map((stored) => stored.accountId));
        const pending = (await this.deps.statementsUseCase.accountsExistingBefore(to)).filter((user) => !done.has(user.id));
        if (pending.length === 0) return;

        const rowsByAccount = groupByAccount(await this.deps.ledger.listForStatement({ from, to }));
        const settings = await this.deps.settings();
        for (const user of pending) {
            try {
                const { content, canonical, contentHash } = await this.deps.statementsUseCase.compose(user, period, rowsByAccount.get(user.id) ?? []);
                const outcome = await this.deps.statements.insertClosed({
                    accountId: user.id,
                    period,
                    version: 1,
                    contentHash,
                    canonicalJson: canonical,
                    totalMicroEur: content.totals.totalMicroEur,
                    chargeCents: content.totals.chargeCents,
                    txCount: content.totals.txCount,
                    closedAt: now,
                    closedBy: "scheduler",
                });
                if (outcome !== "inserted") continue;
                report.closed += 1;
                console.log("[cost-statements] closed", { accountId: user.id, period, version: 1, totalMicroEur: content.totals.totalMicroEur, contentHash });
                if (settings.emailOnClose && this.deps.email && isPlainEmail(user.email)) {
                    const queued = await this.deps.email.queue.enqueue({
                        type: "cost_statement_closed",
                        idempotencyKey: `cost-statement:${user.id}:${period}:v1`,
                        ownerUserId: user.id,
                        message: buildCostStatementEmail({
                            to: user.email,
                            period,
                            totalMicroEur: content.totals.totalMicroEur,
                            reportUrl: `${this.deps.email.appBaseUrl.replace(/\/$/, "")}/dashboard/reports/costs/${period}`,
                        }),
                    });
                    if (queued === "queued") report.emailsQueued += 1;
                }
            } catch (error) {
                report.failed += 1;
                console.error("[cost-statements] close failed; retried at the next tick", { accountId: user.id, period, error: error instanceof Error ? error.message : String(error) });
            }
        }
    }
}
