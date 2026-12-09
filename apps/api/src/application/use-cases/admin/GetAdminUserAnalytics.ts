/**
 * Superadmin → user → Analytics, and the user's own home dashboard (`/users/me/usage`): what one
 * account has spent and produced, aggregated across all its projects. Read-only.
 *
 * Every cost and token figure comes from the cost ledger, the single source of truth for costs
 * (COST_TRANSACTION_LEDGER_SPEC.md §0) — the same rows the Costs tab, the superadmin cost dashboard
 * and the background-run cost cap read. The prompt-execution journal supplies activity only (how
 * many generations ran or failed, and when); generated assets, site deployments, background runs
 * and form submissions supply their counts.
 */
import type { PromptExecutionLog, PromptExecutionUsageSummary } from "../../../domain/entities/PromptExecutionLog";
import type { AssetGenerationUsageSummary, ProjectAsset } from "../../../domain/entities/ProjectAsset";
import type { ICostTransactionRepository, LedgerCostBucket } from "../../../domain/repositories/ICostTransactionRepository";
import type { ProjectRepository } from "../../../domain/repositories/ProjectRepository";
import type { SiteDeploymentRepository } from "../../../domain/repositories/SiteDeploymentRepository";
import type { UserRepository } from "../../../domain/repositories/UserRepository";
import { buildAiUsageAnalytics, recentSourceIds, type AiUsageAnalyticsResult } from "../GetProjectAiAnalytics";

/** Generation runs of one group, from the journal: what ran, not what it cost. */
export interface UserRunBucket {
    /** Succeeded generations. */
    runs: number;
    failedRuns: number;
}

/** The journal's activity of one user. */
export interface UserRunActivity {
    byProject: Array<UserRunBucket & { projectId: string; lastAt?: Date }>;
    /** `month` is "YYYY-MM" (UTC). */
    byMonth: Array<UserRunBucket & { month: string }>;
    /** Days of the window that had activity ("YYYY-MM-DD", UTC). */
    byDay?: Array<UserRunBucket & { day: string }>;
    window: UserRunBucket;
    failedRuns: number;
    firstAt?: Date;
    lastAt?: Date;
}

/** One group (a project, a month, a day, the window): runs from the journal, cost from the ledger. */
export interface UserGenerationBucket extends UserRunBucket {
    totalCost: number;
    totalTokens: number;
}

/** The per-user reads this view needs; the Mongo repositories implement them. */
export interface UserUsageSources {
    promptLogs: {
        summarizeByUser(userId: string): Promise<Pick<PromptExecutionUsageSummary, "runs">>;
        listRecentByUser(userId: string, limit: number): Promise<PromptExecutionLog[]>;
        summarizeUserActivity(userId: string, windowStart: Date): Promise<UserRunActivity>;
    };
    assets: {
        summarizeGenerationByUser(userId: string): Promise<Pick<AssetGenerationUsageSummary, "totalImages" | "queued" | "failed">>;
        listRecentGeneratedByUser(userId: string, limit: number): Promise<ProjectAsset[]>;
    };
    /** The ledger: totals, top models, spend by project / month / day, cost of each recent request. */
    costLedger: Pick<ICostTransactionRepository, "usageSummary" | "activityByUser" | "costsForSources">;
    backgroundRuns: { countByStatusForUser(userId: string): Promise<Record<string, number>> };
    formSubmissions: { countByProjectForOwner(ownerUserId: string): Promise<Record<string, number>> };
}

export const USER_ANALYTICS_WINDOW_DAYS = 30;

export interface AdminUserAnalyticsResult extends AiUsageAnalyticsResult {
    userId: string;
    email: string;
    tokensConsumedLifetime: number;
    activity: {
        firstAt?: string;
        lastAt?: string;
        failedRuns: number;
        windowDays: number;
        window: UserGenerationBucket;
        byMonth: Array<UserGenerationBucket & { month: string }>;
        /** Every day of the window, zeros included. */
        byDay: Array<UserGenerationBucket & { day: string }>;
        byProject: Array<UserGenerationBucket & {
            projectId: string;
            /** The project's name, also once deleted (soft delete keeps the row); absent for rows older than soft delete. */
            projectName?: string;
            /** The owner deleted the project: its costs stay. */
            deleted?: boolean;
            /** Image and video generation (ledger). */
            imageCost: number;
            live: boolean;
            formSubmissions: number;
            lastAt?: string;
        }>;
    };
    counts: {
        projects: number;
        liveSites: number;
        formSubmissions: number;
        backgroundRuns: Record<string, number>;
    };
}

const NO_RUNS: UserRunBucket = { runs: 0, failedRuns: 0 };
const NO_COST: LedgerCostBucket = { totalEur: 0, totalTokens: 0, txCount: 0 };

function merge(runs: UserRunBucket | undefined, cost: LedgerCostBucket | undefined): UserGenerationBucket {
    return {
        runs: (runs ?? NO_RUNS).runs,
        failedRuns: (runs ?? NO_RUNS).failedRuns,
        totalCost: (cost ?? NO_COST).totalEur,
        totalTokens: (cost ?? NO_COST).totalTokens,
    };
}

/** Joins journal runs and ledger costs on a key (a month, a day): every key either side has. */
function mergeBy<K extends string>(
    key: K,
    runs: Array<UserRunBucket & Record<K, string>>,
    costs: Array<LedgerCostBucket & Record<K, string>>,
): Array<UserGenerationBucket & Record<K, string>> {
    const runsByKey = new Map<string, UserRunBucket>(runs.map((row) => [row[key] as string, row]));
    const costsByKey = new Map<string, LedgerCostBucket>(costs.map((row) => [row[key] as string, row]));
    const keys: string[] = [...new Set([...runsByKey.keys(), ...costsByKey.keys()])].sort();
    return keys.map((value) => ({ [key]: value, ...merge(runsByKey.get(value), costsByKey.get(value)) }) as UserGenerationBucket & Record<K, string>);
}

/** The window's days in order, each with its activity or zeros. */
export function fillDays(
    rows: Array<UserGenerationBucket & { day: string }>,
    windowStart: Date,
    days: number,
): Array<UserGenerationBucket & { day: string }> {
    const byDay = new Map(rows.map((row) => [row.day, row]));
    const result: Array<UserGenerationBucket & { day: string }> = [];
    const first = Date.UTC(windowStart.getUTCFullYear(), windowStart.getUTCMonth(), windowStart.getUTCDate());
    for (let index = 1; index <= days; index += 1) {
        const day = new Date(first + index * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        result.push(byDay.get(day) ?? { day, runs: 0, failedRuns: 0, totalCost: 0, totalTokens: 0 });
    }
    return result;
}

export class GetAdminUserAnalytics {
    constructor(
        private readonly users: Pick<UserRepository, "findById">,
        private readonly projects: Pick<ProjectRepository, "listForUser">,
        private readonly deployments: Pick<SiteDeploymentRepository, "findActivesByUserId">,
        private readonly sources: UserUsageSources,
        private readonly now: () => Date = () => new Date(),
    ) { }

    async execute(userId: string): Promise<AdminUserAnalyticsResult> {
        const user = await this.users.findById(userId);
        if (!user) throw Object.assign(new Error("User not found"), { statusCode: 404 });

        const windowStart = new Date(this.now().getTime() - USER_ANALYTICS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
        const [llmSummary, llmRecent, imageSummary, imageRecent, runs, ledger, spend, runCounts, submissions, projects, live] =
            await Promise.all([
                this.sources.promptLogs.summarizeByUser(userId),
                this.sources.promptLogs.listRecentByUser(userId, 10),
                this.sources.assets.summarizeGenerationByUser(userId),
                this.sources.assets.listRecentGeneratedByUser(userId, 10),
                this.sources.promptLogs.summarizeUserActivity(userId, windowStart),
                this.sources.costLedger.usageSummary({ userId }, 10),
                this.sources.costLedger.activityByUser(userId, windowStart),
                this.sources.backgroundRuns.countByStatusForUser(userId),
                this.sources.formSubmissions.countByProjectForOwner(userId),
                // Deleted projects too: their costs stay the owner's and need a name.
                this.projects.listForUser(userId, { includeDeleted: true }),
                this.deployments.findActivesByUserId(userId),
            ]);
        const recentCosts = await this.sources.costLedger.costsForSources(recentSourceIds(llmRecent, imageRecent));

        const ai = buildAiUsageAnalytics(
            { llmSummary, llmRecent, imageSummary, imageRecent, ledger, recentCosts },
            { recent: 15, topModels: 10 },
        );
        const names = new Map(projects.map((project) => [project.id, project.name]));
        const deleted = new Set(projects.filter((project) => project.deletedAt).map((project) => project.id));
        const liveOwned = projects.filter((project) => !project.deletedAt);
        const liveProjects = new Set(live.map((deployment) => deployment.projectId));

        // Every project that has generations, costs or submissions, plus every owned project.
        const projectIds = new Set<string>([
            ...runs.byProject.map((row) => row.projectId),
            ...spend.byProject.map((row) => row.projectId),
            ...Object.keys(submissions),
            ...liveOwned.map((project) => project.id),
        ]);
        const runsByProject = new Map(runs.byProject.map((row) => [row.projectId, row]));
        const spendByProject = new Map(spend.byProject.map((row) => [row.projectId, row]));
        const byProject = [...projectIds].map((projectId) => {
            const ran = runsByProject.get(projectId);
            const spent = spendByProject.get(projectId);
            const lastAt = [ran?.lastAt, spent?.lastAt]
                .filter((value): value is Date => value instanceof Date)
                .sort((a, b) => b.getTime() - a.getTime())[0];
            return {
                projectId,
                projectName: names.get(projectId),
                ...(deleted.has(projectId) ? { deleted: true } : {}),
                ...merge(ran, spent),
                imageCost: spent?.mediaEur ?? 0,
                live: liveProjects.has(projectId),
                formSubmissions: submissions[projectId] ?? 0,
                lastAt: lastAt?.toISOString(),
            };
        }).sort((a, b) => b.totalCost - a.totalCost || b.runs - a.runs);

        return {
            userId: user.id,
            email: user.email,
            tokensConsumedLifetime: user.tokensConsumedLifetime ?? 0,
            ...ai,
            activity: {
                firstAt: runs.firstAt?.toISOString(),
                lastAt: runs.lastAt?.toISOString(),
                failedRuns: runs.failedRuns,
                windowDays: USER_ANALYTICS_WINDOW_DAYS,
                window: merge(runs.window, spend.window),
                byMonth: mergeBy("month", runs.byMonth, spend.byMonth),
                byDay: fillDays(mergeBy("day", runs.byDay ?? [], spend.byDay), windowStart, USER_ANALYTICS_WINDOW_DAYS),
                byProject,
            },
            counts: {
                projects: liveOwned.length,
                liveSites: live.length,
                formSubmissions: Object.values(submissions).reduce((sum, n) => sum + n, 0),
                backgroundRuns: runCounts,
            },
        };
    }
}
