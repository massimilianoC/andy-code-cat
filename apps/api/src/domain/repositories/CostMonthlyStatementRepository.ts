import type { CostMonthlyStatement, CostMonthlyStatementSummary } from "../entities/CostMonthlyStatement";

export interface CostMonthlyStatementRepository {
    /**
     * Writes a closed statement once: "exists" when that account, month and version is already
     * stored (a concurrent or repeated close). Never overwrites.
     */
    insertClosed(statement: Omit<CostMonthlyStatement, "id">): Promise<"inserted" | "exists">;
    /** The latest version of an account's closed statement for a month. */
    findLatest(accountId: string, period: string): Promise<CostMonthlyStatement | null>;
    /** Latest version of every closed month of an account. */
    listLatestForAccount(accountId: string): Promise<CostMonthlyStatementSummary[]>;
    /** Latest version of every account's closed statement for a month. */
    listLatestForPeriod(period: string): Promise<CostMonthlyStatementSummary[]>;
}
