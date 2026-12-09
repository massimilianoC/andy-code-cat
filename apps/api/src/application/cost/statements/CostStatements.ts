/**
 * Monthly cost statements (MONTHLY_BILLING_SPEC.md B1): the one use case behind every statement
 * screen, export and close. A month is read from its closed statement when one is stored, otherwise
 * computed from the ledger as a draft ("bozza") — with the same builder the close uses, so a draft
 * and the statement closed from the same rows are the same document with the same hash.
 */
import { createHash } from "crypto";
import {
    COST_STATEMENT_FIRST_PERIOD,
    type AdminCostStatementAccountDto,
    type AdminCostStatementsDto,
    type CostStatementContent,
    type CostStatementDto,
    type CostStatementSummaryDto,
} from "@andy-code-cat/contracts";
import type { CostTransaction } from "../../../domain/entities/CostTransaction";
import type { CostMonthlyStatement, CostMonthlyStatementSummary } from "../../../domain/entities/CostMonthlyStatement";
import type { User } from "../../../domain/entities/User";
import type { ICostTransactionRepository } from "../../../domain/repositories/ICostTransactionRepository";
import type { CostMonthlyStatementRepository } from "../../../domain/repositories/CostMonthlyStatementRepository";
import type { ProjectNameDirectory } from "../../../domain/repositories/ProjectNameDirectory";
import type { UserRepository } from "../../../domain/repositories/UserRepository";
import { buildCostStatementContent, costStatementHash, namedIdsOf } from "./buildCostStatement";
import { closesAt, isValidPeriod, periodOf, periodRange, periodsBetween } from "./costStatementPeriod";
import { encodeCostStatementCsv } from "./costStatementCsv";
import { encodeCostStatementXlsx } from "./costStatementXlsx";

export class CostStatementError extends Error {
    constructor(readonly code: string, readonly statusCode: number, message: string) {
        super(message);
        this.name = "CostStatementError";
    }
}

export interface CostStatementsDeps {
    ledger: Pick<ICostTransactionRepository, "listForStatement">;
    statements: Pick<CostMonthlyStatementRepository, "findLatest" | "listLatestForAccount" | "listLatestForPeriod">;
    users: Pick<UserRepository, "findById" | "listPaginated">;
    names: ProjectNameDirectory;
    now?: () => Date;
}

export interface CostStatementFile {
    filename: string;
    contentType: string;
    body: Buffer | string;
}

const USERS_PAGE = 200;

function accountOf(user: Pick<User, "email" | "firstName" | "lastName">): { email: string | null; name: string | null } {
    const name = [user.firstName, user.lastName].map((part) => part?.trim()).filter(Boolean).join(" ");
    return { email: user.email || null, name: name || null };
}

function summaryOfContent(content: CostStatementContent, contentHash: string): CostStatementSummaryDto {
    return {
        accountId: content.accountId,
        period: content.period,
        status: "draft",
        version: 0,
        totalMicroEur: content.totals.totalMicroEur,
        chargeCents: content.totals.chargeCents,
        txCount: content.totals.txCount,
        closesAt: content.closesAt,
        closedAt: null,
        contentHash,
    };
}

function summaryOfStored(stored: CostMonthlyStatementSummary): CostStatementSummaryDto {
    return {
        accountId: stored.accountId,
        period: stored.period,
        status: "closed",
        version: stored.version,
        totalMicroEur: stored.totalMicroEur,
        chargeCents: stored.chargeCents,
        txCount: stored.txCount,
        closesAt: closesAt(stored.period).toISOString(),
        closedAt: stored.closedAt.toISOString(),
        contentHash: stored.contentHash,
    };
}

export class CostStatements {
    constructor(private readonly deps: CostStatementsDeps) { }

    private now(): Date {
        return this.deps.now?.() ?? new Date();
    }

    /** Rejects a malformed period and one outside the months that have statements at `now`. */
    private checkPeriod(period: unknown): string {
        if (!isValidPeriod(period)) throw new CostStatementError("INVALID_PERIOD", 400, "Period must be YYYY-MM");
        if (period < COST_STATEMENT_FIRST_PERIOD || period > periodOf(this.now())) {
            throw new CostStatementError("COST_STATEMENT_PERIOD_UNAVAILABLE", 404, `No statement for ${period}: statements cover ${COST_STATEMENT_FIRST_PERIOD} to the current month`);
        }
        return period;
    }

    /** The statement content computed from the ledger rows given (all of the account's month). */
    async compose(user: Pick<User, "id" | "email" | "firstName" | "lastName">, period: string, rows: readonly CostTransaction[]): Promise<{ content: CostStatementContent; canonical: string; contentHash: string }> {
        const names = await this.deps.names.namesByIds(namedIdsOf(rows));
        const content = buildCostStatementContent({ accountId: user.id, account: accountOf(user), period, rows, names });
        return { content, ...costStatementHash(content) };
    }

    /** The draft of a month, straight from the ledger. */
    async draft(user: Pick<User, "id" | "email" | "firstName" | "lastName">, period: string): Promise<{ content: CostStatementContent; canonical: string; contentHash: string }> {
        const rows = await this.deps.ledger.listForStatement({ ...periodRange(period), userId: user.id });
        return this.compose(user, period, rows);
    }

    /** One month of one account: the closed statement, or the draft while none is stored. */
    async statement(accountId: string, rawPeriod: unknown): Promise<CostStatementDto> {
        const period = this.checkPeriod(rawPeriod);
        const stored = await this.deps.statements.findLatest(accountId, period);
        if (stored) return fromStored(stored);
        const user = await this.deps.users.findById(accountId);
        if (!user) throw new CostStatementError("ACCOUNT_NOT_FOUND", 404, "Account not found");
        if (period < periodOf(user.createdAt)) {
            throw new CostStatementError("COST_STATEMENT_PERIOD_UNAVAILABLE", 404, `The account did not exist in ${period}`);
        }
        const { content, contentHash } = await this.draft(user, period);
        return { ...content, status: "draft", version: 0, closedAt: null, contentHash };
    }

    /** Every month of the account, from its first one with statements to the current one, newest first. */
    async listForAccount(accountId: string): Promise<CostStatementSummaryDto[]> {
        const user = await this.deps.users.findById(accountId);
        if (!user) throw new CostStatementError("ACCOUNT_NOT_FOUND", 404, "Account not found");
        const first = [COST_STATEMENT_FIRST_PERIOD, periodOf(user.createdAt)].sort().pop()!;
        const closed = new Map((await this.deps.statements.listLatestForAccount(accountId)).map((stored) => [stored.period, stored]));
        const result: CostStatementSummaryDto[] = [];
        for (const period of periodsBetween(first, periodOf(this.now()))) {
            const stored = closed.get(period);
            if (stored) {
                result.push(summaryOfStored(stored));
                continue;
            }
            const { content, contentHash } = await this.draft(user, period);
            result.push(summaryOfContent(content, contentHash));
        }
        return result;
    }

    /** Superadmin: every account's figure for one month. One ledger read for the whole month. */
    async listForPeriod(rawPeriod: unknown): Promise<AdminCostStatementsDto> {
        const period = this.checkPeriod(rawPeriod);
        const { from, to } = periodRange(period);
        const [closedList, users, rows] = await Promise.all([
            this.deps.statements.listLatestForPeriod(period),
            this.accountsExistingBefore(to),
            this.deps.ledger.listForStatement({ from, to }),
        ]);
        const closed = new Map(closedList.map((stored) => [stored.accountId, stored]));
        const rowsByAccount = groupByAccount(rows);
        // One name lookup for the month: a draft's hash here is the hash of the draft the account sees.
        const names = await this.deps.names.namesByIds(namedIdsOf(rows));
        const accounts: AdminCostStatementAccountDto[] = [];
        for (const user of users) {
            const stored = closed.get(user.id);
            const account = accountOf(user);
            if (stored) {
                accounts.push({ ...summaryOfStored(stored), ...account });
                continue;
            }
            const content = buildCostStatementContent({ accountId: user.id, account, period, rows: rowsByAccount.get(user.id) ?? [], names });
            accounts.push({ ...summaryOfContent(content, costStatementHash(content).contentHash), ...account });
        }
        // Closed statements of accounts deleted since: still listed, without a person.
        for (const stored of closedList) {
            if (!users.some((user) => user.id === stored.accountId)) accounts.push({ ...summaryOfStored(stored), email: null, name: null });
        }
        accounts.sort((a, b) => b.totalMicroEur - a.totalMicroEur || compareText(a.email ?? "￿", b.email ?? "￿") || compareText(a.accountId, b.accountId));
        const totalMicroEur = accounts.reduce((sum, account) => sum + account.totalMicroEur, 0);
        return {
            period,
            periodState: closesAt(period).getTime() <= this.now().getTime() ? "due" : "open",
            closesAt: closesAt(period).toISOString(),
            accounts,
            totals: {
                totalMicroEur,
                chargeCents: accounts.reduce((sum, account) => sum + account.chargeCents, 0),
                txCount: accounts.reduce((sum, account) => sum + account.txCount, 0),
            },
        };
    }

    async exportFile(accountId: string, rawPeriod: unknown, format: "csv" | "xlsx"): Promise<CostStatementFile> {
        const statement = await this.statement(accountId, rawPeriod);
        const stem = `andy-costi-${statement.period}-${accountId.replace(/[^A-Za-z0-9]/g, "").slice(-8)}${statement.status === "draft" ? "-bozza" : `-v${statement.version}`}`;
        if (format === "csv") return { filename: `${stem}.csv`, contentType: "text/csv; charset=utf-8", body: encodeCostStatementCsv(statement) };
        return {
            filename: `${stem}.xlsx`,
            contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            body: await encodeCostStatementXlsx(statement),
        };
    }

    /** Accounts registered before `instant` (a month's statements cover the accounts that existed in it). */
    async accountsExistingBefore(instant: Date): Promise<User[]> {
        const result: User[] = [];
        for (let page = 1; ; page += 1) {
            const { users, total } = await this.deps.users.listPaginated(page, USERS_PAGE);
            result.push(...users.filter((user) => user.createdAt.getTime() < instant.getTime()));
            if (users.length < USERS_PAGE || page * USERS_PAGE >= total) break;
        }
        return result.sort((a, b) => compareText(a.id, b.id));
    }
}

function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

export function groupByAccount(rows: readonly CostTransaction[]): Map<string, CostTransaction[]> {
    const result = new Map<string, CostTransaction[]>();
    for (const row of rows) {
        const list = result.get(row.userId) ?? [];
        list.push(row);
        result.set(row.userId, list);
    }
    return result;
}

/** A stored statement back to its DTO; its hash is checked first, a mismatch is refused, never served. */
export function fromStored(stored: CostMonthlyStatement): CostStatementDto {
    const actual = createHash("sha256").update(stored.canonicalJson, "utf8").digest("hex");
    if (actual !== stored.contentHash) {
        throw new CostStatementError("COST_STATEMENT_INTEGRITY", 500, `Stored statement ${stored.accountId} ${stored.period} v${stored.version} does not match its hash`);
    }
    const content = JSON.parse(stored.canonicalJson) as CostStatementContent;
    return { ...content, status: "closed", version: stored.version, closedAt: stored.closedAt.toISOString(), contentHash: stored.contentHash };
}
