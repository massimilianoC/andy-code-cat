/**
 * A closed monthly cost statement (MONTHLY_BILLING_SPEC.md B1), collection `cost_monthly_statements`.
 *
 * Immutable once written: the canonical JSON of the statement content is stored as it was hashed,
 * so reading it back gives the same bytes and the same hash. One document per account, month and
 * version; version 1 is the close, a later version exists only by an explicit superadmin correction.
 */
export interface CostMonthlyStatement {
    id: string;
    accountId: string;
    /** "YYYY-MM", Europe/Rome. */
    period: string;
    version: number;
    /** sha256 (hex) of `canonicalJson`. */
    contentHash: string;
    /** The statement content (CostStatementContent) in canonical JSON. */
    canonicalJson: string;
    /** Copied from the content for lists, so they need not parse every statement. */
    totalMicroEur: number;
    chargeCents: number;
    txCount: number;
    closedAt: Date;
    /** Who closed it: "scheduler", or a superadmin's id for a correction version. */
    closedBy: string;
}

/** A statement without its content, for lists. */
export type CostMonthlyStatementSummary = Omit<CostMonthlyStatement, "canonicalJson">;
