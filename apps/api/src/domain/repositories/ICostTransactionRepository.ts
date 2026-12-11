import type { AttemptOutcome, CostBasis, CostTransaction, CostSourceRef } from "../entities/CostTransaction";
import type { MicroCredits } from "../billing/Money";

export interface CostSummary {
    totalEur: number;
    providerCostEur: number;
    infraCostEur: number;
    platformMarkupEur: number;
    /** The part of `totalEur` on rows priced at the flat rate (`costBasis: "estimate"`). */
    estimatedEur: number;
    txCount: number;
}

export interface CostTypeBreakdown {
    resourceType: string;
    totalEur: number;
    providerCostEur: number;
    infraCostEur: number;
    platformMarkupEur: number;
    txCount: number;
}

export interface CostTrendPoint {
    date: string; // YYYY-MM-DD
    totalEur: number;
    txCount: number;
}

export interface PageOpts {
    page: number;
    limit: number;
}

export interface PagedResult<T> {
    items: T[];
    total: number;
    page: number;
    limit: number;
}

export interface AdminCostFilter {
    userId?: string;
    projectId?: string;
    resourceType?: string;
    status?: "settled" | "voided";
    /** How the attempt ended; a row without an outcome reads as succeeded (interrupted with `meta.interrupted`). */
    outcome?: AttemptOutcome;
    costBasis?: CostBasis;
    fromDate?: Date;
    toDate?: Date;
}

/** Which settled rows a sum covers. An empty scope is the whole platform. */
export interface CostScope {
    userId?: string;
    projectId?: string;
    /** Rows written for one journal row (one LLM call). */
    promptExecutionLogId?: string;
    /** Rows of the runs and proposals a kiosk paid for (KIOSK_MODE.md §12.6: the guest spending cap). */
    kioskId?: string;
    /** Only rows spent for the kiosk's anonymous guests (`kioskGuest`), not the owner's own runs. */
    kioskGuest?: boolean;
    /** Only rows paid for a guest network (`guestIpKey`, the per-IP guest spending cap). */
    guestIpKey?: string;
    /** Rows written at or after this instant. */
    since?: Date;
}

/** Spend of one model, as the usage views list it. */
export interface LedgerModelUsage {
    /** "media" for image and video generation, "text" for every text-model call. */
    kind: "text" | "media";
    provider: string;
    model: string;
    calls: number;
    totalEur: number;
    totalTokens: number;
    /** Typical (median) and large (90th percentile) cost and median tokens of one call. */
    medianEur?: number;
    p90Eur?: number;
    medianTokens?: number;
}

/** Totals and top models of one scope — the cost half of every AI usage view. */
export interface LedgerUsageSummary {
    totalEur: number;
    /** Text-model calls (everything except media generation). */
    textEur: number;
    /** Image and video generation (`MEDIA_GENERATION_RESOURCE_TYPES`). */
    mediaEur: number;
    estimatedEur: number;
    totalTokens: number;
    textCalls: number;
    mediaCalls: number;
    topModels: LedgerModelUsage[];
}

/** Cost and tokens of one group of rows (a project, a month, a day, a window). */
export interface LedgerCostBucket {
    totalEur: number;
    totalTokens: number;
    txCount: number;
}

export interface LedgerUserActivity {
    byProject: Array<LedgerCostBucket & { projectId: string; mediaEur: number; lastAt?: Date }>;
    /** `month` is "YYYY-MM" (UTC). */
    byMonth: Array<LedgerCostBucket & { month: string }>;
    /** Days since `windowStart` that had a cost ("YYYY-MM-DD", UTC). */
    byDay: Array<LedgerCostBucket & { day: string }>;
    window: LedgerCostBucket;
}

/** The cost of the given journal rows and generated assets, keyed by their id. */
export interface LedgerSourceCosts {
    byPromptExecutionLogId: Record<string, number>;
    byAssetId: Record<string, number>;
}

/**
 * The rows of a project's Costi. A kiosk (KIOSK_MODE.md §12.4) also has the rows that carry its id
 * (`kioskId`: the runs started in it, the guests' proposals), whatever project they were spent on.
 */
export interface ProjectCostRows {
    withKioskRows?: boolean;
}

/**
 * The ledger is append-only: one immutable row per event, never updated or deleted. Every read below
 * except `findById` and `listAll` (superadmin) covers billable rows only: a row whose `costBasis` is
 * "unknown" or "none" records an attempt at €0 and never reaches a customer figure, count or
 * statement.
 */
export interface ICostTransactionRepository {
    /**
     * Writes one row. A row with an `attemptId` is stored under that id: writing the same attempt
     * again writes nothing and returns the row already there.
     */
    /** `createdAt` defaults to now; an attempt replayed from the outbox keeps the time it happened. */
    create(tx: Omit<CostTransaction, "id" | "createdAt"> & { createdAt?: Date }): Promise<CostTransaction>;
    findById(id: string): Promise<CostTransaction | null>;
    findBySourceRef(ref: Partial<CostSourceRef>): Promise<CostTransaction[]>;

    sumByProject(projectId: string, rows?: ProjectCostRows): Promise<CostSummary>;
    sumByUser(userId: string, fromDate?: Date): Promise<CostSummary>;
    /** Settled total in EUR of a scope: the figure every cost cap compares against. */
    sumCost(scope: CostScope): Promise<number>;

    breakdownByTypeForProject(projectId: string, rows?: ProjectCostRows): Promise<CostTypeBreakdown[]>;
    breakdownByTypeForUser(userId: string, fromDate?: Date): Promise<CostTypeBreakdown[]>;
    breakdownByTypePlatform(fromDate?: Date, toDate?: Date): Promise<CostTypeBreakdown[]>;

    trendByProject(projectId: string, days: number, rows?: ProjectCostRows): Promise<CostTrendPoint[]>;
    trendByUser(userId: string, days: number): Promise<CostTrendPoint[]>;
    trendPlatform(days: number): Promise<CostTrendPoint[]>;

    /** Totals by kind and the most expensive models of a scope. */
    usageSummary(scope: CostScope, topModels?: number): Promise<LedgerUsageSummary>;
    /** One user's spend by project, by month and by day since `windowStart`. */
    activityByUser(userId: string, windowStart: Date): Promise<LedgerUserActivity>;
    /** Settled cost per journal row and per generated asset, for lists of requests. */
    costsForSources(ids: { promptExecutionLogIds: readonly string[]; assetIds: readonly string[] }): Promise<LedgerSourceCosts>;

    /**
     * Every billable row (settled and voided) written in `[from, to)`, of one account when `userId` is set,
     * oldest first (createdAt, then txId): the input of a monthly cost statement.
     */
    listForStatement(range: { from: Date; to: Date; userId?: string }): Promise<CostTransaction[]>;

    listByProject(projectId: string, opts: PageOpts, rows?: ProjectCostRows): Promise<PagedResult<CostTransaction>>;
    listByUser(userId: string, opts: PageOpts): Promise<PagedResult<CostTransaction>>;
    listAll(filter: AdminCostFilter, opts: PageOpts): Promise<PagedResult<CostTransaction>>;

    /** Settled cost per project; only the given resource types when `resourceTypes` is set. */
    summarizeProjectsByUser(userId: string, resourceTypes?: readonly string[]): Promise<Record<string, number>>;
    topProjectsByUser(userId: string, limit?: number): Promise<Array<{ projectId: string; totalEur: number }>>;
    topProjectsPlatform(fromDate?: Date, toDate?: Date, limit?: number): Promise<Array<{ projectId: string; totalEur: number }>>;

    /**
     * Σ `creditsMicro` of the account's rows with `charge: true`: what its prepaid credit paid for
     * (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.5). 0 when it has none.
     */
    sumChargedCreditsMicro(userId: string): Promise<MicroCredits>;

    /**
     * Account deletion: the rows stay (money spent stays spent, platform totals stay true) and lose
     * the person — `userId` becomes `DELETED_USER_ID`. Nothing ever deletes a ledger row: a project
     * deletion keeps its rows with an id that no longer resolves. Returns the number anonymized.
     * The one write to existing rows (append-only exception, rule 12).
     */
    anonymizeUser(userId: string): Promise<number>;
}

/** The `userId` of ledger rows whose account was deleted. */
export const DELETED_USER_ID = "deleted-user";
