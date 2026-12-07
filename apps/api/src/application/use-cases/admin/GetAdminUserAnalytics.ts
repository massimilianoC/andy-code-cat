/**
 * Superadmin → user → Analytics: what one account has spent and produced, aggregated across all
 * its projects. Read-only; values come from the prompt-execution journal, generated assets,
 * site deployments, background runs and form submissions.
 */
import type { PromptExecutionLog, PromptExecutionUsageSummary } from "../../../domain/entities/PromptExecutionLog";
import type { AssetGenerationUsageSummary, ProjectAsset } from "../../../domain/entities/ProjectAsset";
import type { ProjectRepository } from "../../../domain/repositories/ProjectRepository";
import type { SiteDeploymentRepository } from "../../../domain/repositories/SiteDeploymentRepository";
import type { UserRepository } from "../../../domain/repositories/UserRepository";
import { buildAiUsageAnalytics, type AiUsageAnalyticsResult } from "../GetProjectAiAnalytics";

/** Generation counts of one group (a project, a month, a time window). */
export interface UserGenerationBucket {
    /** Succeeded generations (the ones that are billed and counted in the totals). */
    runs: number;
    failedRuns: number;
    totalCost: number;
    totalTokens: number;
}

export interface UserGenerationActivity {
    byProject: Array<UserGenerationBucket & { projectId: string; lastAt?: Date }>;
    /** `month` is "YYYY-MM" (UTC), oldest first. */
    byMonth: Array<UserGenerationBucket & { month: string }>;
    /** Days of the window that had activity ("YYYY-MM-DD", UTC). */
    byDay?: Array<UserGenerationBucket & { day: string }>;
    window: UserGenerationBucket;
    failedRuns: number;
    firstAt?: Date;
    lastAt?: Date;
}

/** The per-user reads this view needs; the Mongo repositories implement them. */
export interface UserUsageSources {
    promptLogs: {
        summarizeByUser(userId: string): Promise<PromptExecutionUsageSummary>;
        listRecentByUser(userId: string, limit: number): Promise<PromptExecutionLog[]>;
        summarizeUserActivity(userId: string, windowStart: Date): Promise<UserGenerationActivity>;
    };
    assets: {
        summarizeGenerationByUser(userId: string): Promise<AssetGenerationUsageSummary>;
        listRecentGeneratedByUser(userId: string, limit: number): Promise<ProjectAsset[]>;
    };
    /**
     * Image cost per project from the cost ledger, which outlives a deleted project (its assets do
     * not): the owner's per-project costs stay true after a deletion.
     */
    costLedger: { summarizeProjectsByUser(userId: string, resourceTypes?: readonly string[]): Promise<Record<string, number>> };
    backgroundRuns: { countByStatusForUser(userId: string): Promise<Record<string, number>> };
    formSubmissions: { countByProjectForOwner(ownerUserId: string): Promise<Record<string, number>> };
}

/** The ledger resource types counted as image costs. */
const IMAGE_COST_TYPES = ["image.gen", "image.prompt_opt", "image.suggest"] as const;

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
        const [llmSummary, llmRecent, imageSummary, imageRecent, activity, imageCosts, runCounts, submissions, projects, live] =
            await Promise.all([
                this.sources.promptLogs.summarizeByUser(userId),
                this.sources.promptLogs.listRecentByUser(userId, 10),
                this.sources.assets.summarizeGenerationByUser(userId),
                this.sources.assets.listRecentGeneratedByUser(userId, 10),
                this.sources.promptLogs.summarizeUserActivity(userId, windowStart),
                this.sources.costLedger.summarizeProjectsByUser(userId, IMAGE_COST_TYPES),
                this.sources.backgroundRuns.countByStatusForUser(userId),
                this.sources.formSubmissions.countByProjectForOwner(userId),
                // Deleted projects too: their costs stay the owner's and need a name.
                this.projects.listForUser(userId, { includeDeleted: true }),
                this.deployments.findActivesByUserId(userId),
            ]);

        const ai = buildAiUsageAnalytics({ llmSummary, llmRecent, imageSummary, imageRecent }, { recent: 15, topModels: 10 });
        const names = new Map(projects.map((project) => [project.id, project.name]));
        const deleted = new Set(projects.filter((project) => project.deletedAt).map((project) => project.id));
        const liveOwned = projects.filter((project) => !project.deletedAt);
        const liveProjects = new Set(live.map((deployment) => deployment.projectId));

        // Every project that has generations, image costs or submissions, plus every owned project.
        const projectIds = new Set<string>([
            ...activity.byProject.map((row) => row.projectId),
            ...Object.keys(imageCosts),
            ...Object.keys(submissions),
            ...liveOwned.map((project) => project.id),
        ]);
        const generation = new Map(activity.byProject.map((row) => [row.projectId, row]));
        const byProject = [...projectIds].map((projectId) => {
            const row = generation.get(projectId);
            const imageCost = imageCosts[projectId] ?? 0;
            const llmCost = row?.totalCost ?? 0;
            return {
                projectId,
                projectName: names.get(projectId),
                ...(deleted.has(projectId) ? { deleted: true } : {}),
                runs: row?.runs ?? 0,
                failedRuns: row?.failedRuns ?? 0,
                totalTokens: row?.totalTokens ?? 0,
                imageCost,
                totalCost: Number((llmCost + imageCost).toFixed(6)),
                live: liveProjects.has(projectId),
                formSubmissions: submissions[projectId] ?? 0,
                lastAt: row?.lastAt?.toISOString(),
            };
        }).sort((a, b) => b.totalCost - a.totalCost || b.runs - a.runs);

        return {
            userId: user.id,
            email: user.email,
            tokensConsumedLifetime: user.tokensConsumedLifetime ?? 0,
            ...ai,
            activity: {
                firstAt: activity.firstAt?.toISOString(),
                lastAt: activity.lastAt?.toISOString(),
                failedRuns: activity.failedRuns,
                windowDays: USER_ANALYTICS_WINDOW_DAYS,
                window: activity.window,
                byMonth: activity.byMonth,
                byDay: fillDays(activity.byDay ?? [], windowStart, USER_ANALYTICS_WINDOW_DAYS),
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
