/**
 * CostTransactionService — the one place a cost is priced and the one writer of the cost ledger.
 *
 * The ledger (`cost_transactions`) is the single source of truth for costs
 * (COST_TRANSACTION_LEDGER_SPEC.md §0): every usage view, the background-run cost cap and the
 * superadmin dashboards read it, and nothing else. So the figure a caller shows (the per-answer
 * cost, the journal's `costEstimate`) must be the figure the row stores. `record()` prices the call
 * synchronously and returns that price; the row it writes carries exactly the same numbers.
 *
 * Usage:
 *   const priced = CostTransactionService.instance.record({ userId, projectId, resourceType, ... });
 *   journal.complete(id, { costEstimate: costEstimateOf(priced), ... });
 *
 * The write is asynchronous and never throws into the caller (a ledger failure must not fail the
 * user's request); it is logged, and `flush()` awaits every write still in flight — the cost cap
 * calls it before it sums, so it never measures a run without its last call.
 *
 * One rate table: `PlatformConfig.costRates` (superadmin, Cost Policy), with the `COST_POLICY_*`
 * environment variables as bootstrap defaults only (spec §4). Per-type policies
 * (`costRates.perType`) override the global rates for one `ResourceType`.
 */

import { randomUUID } from "crypto";
import { env } from "../../config";
import { currentCostAttribution } from "./costAttribution";
import { MongoCostTransactionRepository } from "../../infra/repositories/MongoCostTransactionRepository";
import { MongoPlatformConfigRepository } from "../../infra/repositories/MongoPlatformConfigRepository";
import type { ICostTransactionRepository } from "../../domain/repositories/ICostTransactionRepository";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";
import type {
    AttemptOutcome,
    CostBasis,
    CostTransaction,
    CostSourceRef,
    CostUnits,
    ResourceType,
    CostRatesSnapshot,
} from "../../domain/entities/CostTransaction";
import type { CostEstimate } from "../../domain/entities/Conversation";
import type { PlatformCostRates, ResourceTypeCostPolicy } from "../../domain/entities/PlatformConfig";

export interface RecordCostInput {
    /** The account that pays: the project's owner. */
    userId: string;
    projectId: string;
    /** Who started the call; defaults to `userId`. A kiosk editor acting on the owner's project. */
    actorUserId?: string;
    /** The kiosk the call ran for, when it ran for one. */
    kioskId?: string;
    resourceType: ResourceType;
    /** e.g. model id, image size, task key */
    resourceSubtype?: string;
    /**
     * What the provider charged, in USD. `undefined` means nobody could say — the call is then
     * priced at the flat rate and the row is marked `costBasis: "estimate"`. `0` is a claim that
     * the call was free, and is recorded as such.
     */
    providerCostUsd?: number;
    /** Where `providerCostUsd` came from; "provider" when omitted. */
    providerCostSource?: "provider" | "price-table";
    /**
     * The attempt cost nothing measurable: "none" (refused, provider error, usage reported as zero)
     * or "unknown" (aborted before the response, no usage reported). Every amount is then 0 and the
     * row stays out of every customer figure, whatever `providerCostUsd` and `units` say.
     */
    forcedBasis?: "none" | "unknown";
    units?: CostUnits;
    sourceRef?: CostSourceRef;
    /** Free-form; the gateway adds `retryOf`, `httpStatus`, `errorKind`, `reasoningTokens`, written as given. */
    meta?: Record<string, unknown>;
    /** The provider attempt this row records: also the row's id, so it is written once (`recordAttempt`). */
    attemptId?: string;
    /** How the attempt ended. */
    outcome?: AttemptOutcome;
    /** The user action the attempt served; defaults to the attribution's, then to `attemptId`. */
    actionId?: string;
    /** The provider's own id of the request. */
    providerRequestId?: string;
    /**
     * When the attempt happened; the row's `createdAt` (now when absent). Set by the gateway so a
     * row replayed from the outbox spool keeps its time instead of taking the replay's.
     */
    occurredAt?: Date;
}

/** A call priced: exactly what its ledger row says. */
export interface PricedCost {
    input: RecordCostInput;
    costBasis: CostBasis;
    providerCostUsd: number;
    providerCostEur: number;
    infraCostEur: number;
    platformMarkupEur: number;
    totalEur: number;
    ratesSnapshot: CostRatesSnapshot;
}

function generateTxId(): string {
    const now = new Date();
    const date = now.toISOString().slice(0, 10).replace(/-/g, "");
    const suffix = randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
    return `TX-${date}-${suffix}`;
}

const round6 = (value: number) => Number(value.toFixed(6));

/**
 * Effective rates for a resource type.
 * Priority: per-type DB override > global DB rates > env-var bootstrap defaults.
 */
function resolveRates(dbRates: PlatformCostRates | null, resourceType: string): {
    usdToEurRate: number;
    markupPct: number;
    infraPct: number;
    fixedFeeEur: number;
    textEurPer1kTokens: number;
    imageEurPerAsset: number;
    videoEurPerAsset: number;
} {
    const usdToEurRate = dbRates?.usdToEurRate ?? env.COST_POLICY_USD_TO_EUR_RATE ?? 0.92;
    const markupFactor = env.COST_POLICY_PROVIDER_MARKUP_FACTOR ?? 1.1;
    const globalMarkupPct = dbRates?.platformMarkupPct ?? (markupFactor > 1 ? markupFactor - 1 : 0.1);
    const globalInfraPct = dbRates?.infraCostPct ?? 0.05;
    const globalTextRate = dbRates?.textEurPer1kTokens ?? env.COST_POLICY_TEXT_EUR_PER_1K_TOKENS ?? 0.005;
    const globalImageRate = dbRates?.imageEurPerAsset ?? env.COST_POLICY_IMAGE_EUR_PER_ASSET ?? 0.1;
    const globalVideoRate = dbRates?.videoEurPerAsset ?? env.COST_POLICY_VIDEO_EUR_PER_ASSET ?? 0.2;

    const typePolicy = dbRates?.perType?.[resourceType] as ResourceTypeCostPolicy | undefined;

    return {
        usdToEurRate,
        markupPct: typePolicy?.markupPct ?? globalMarkupPct,
        infraPct: typePolicy?.infraPct ?? globalInfraPct,
        fixedFeeEur: typePolicy?.fixedFeeEur ?? 0,
        textEurPer1kTokens: typePolicy?.tokenRateEurPer1k ?? globalTextRate,
        // For image / video types assetRateEur overrides the respective global rate
        imageEurPerAsset: typePolicy?.assetRateEur ?? globalImageRate,
        videoEurPerAsset: typePolicy?.assetRateEur ?? globalVideoRate,
    };
}

/** The spec §5.2 computation, and the only one: base, then infra share, then markup and fee. */
export function priceCost(input: RecordCostInput, dbRates: PlatformCostRates | null): PricedCost {
    const rates = resolveRates(dbRates, input.resourceType);
    const fixedFeeEur = round6(rates.fixedFeeEur);
    const ratesSnapshot: CostRatesSnapshot = {
        usdToEurRate: rates.usdToEurRate,
        platformMarkupPct: rates.markupPct,
        infraCostPct: rates.infraPct,
        fixedFeeEur,
        textEurPer1kTokens: rates.textEurPer1kTokens,
        imageEurPerAsset: rates.imageEurPerAsset,
        videoEurPerAsset: rates.videoEurPerAsset,
    };

    if (input.forcedBasis) {
        // An attempt that cost nothing measurable: recorded, never charged.
        return {
            input,
            costBasis: input.forcedBasis,
            providerCostUsd: 0,
            providerCostEur: 0,
            infraCostEur: 0,
            platformMarkupEur: 0,
            totalEur: 0,
            ratesSnapshot,
        };
    }

    const measured = typeof input.providerCostUsd === "number" && Number.isFinite(input.providerCostUsd) && input.providerCostUsd >= 0;
    let baseCostEur: number;
    let costBasis: CostBasis;
    if (measured) {
        baseCostEur = round6(input.providerCostUsd! * rates.usdToEurRate);
        costBasis = input.providerCostSource ?? "provider";
    } else {
        // No provider cost exists: the flat rate applied to what the call consumed.
        const tokens = input.units?.totalTokens ?? 0;
        const images = input.units?.imageCount ?? 0;
        const videoSec = input.units?.videoSeconds ?? 0;
        baseCostEur = round6(
            (tokens / 1000) * rates.textEurPer1kTokens
            + images * rates.imageEurPerAsset
            + (videoSec / 60) * rates.videoEurPerAsset,
        );
        costBasis = "estimate";
    }

    const infraCostEur = round6(baseCostEur * rates.infraPct);
    const platformMarkupEur = round6((baseCostEur + infraCostEur) * rates.markupPct + fixedFeeEur);
    const totalEur = round6(baseCostEur + infraCostEur + platformMarkupEur);
    return {
        input,
        costBasis,
        providerCostUsd: measured ? input.providerCostUsd! : 0,
        providerCostEur: baseCostEur,
        infraCostEur,
        platformMarkupEur,
        totalEur,
        ratesSnapshot,
    };
}

/**
 * The legacy per-call shape (journal `costEstimate`, conversation message metadata, the answer the
 * client receives), built from the priced row so it can never disagree with the ledger.
 */
export function costEstimateOf(priced: PricedCost): CostEstimate & { source: "provider" | "flat-rate" } {
    const units = priced.input.units ?? {};
    const media = (units.imageCount ?? 0) > 0 || (units.videoSeconds ?? 0) > 0;
    return {
        currency: "EUR",
        amount: priced.totalEur,
        source: priced.costBasis === "estimate" ? "flat-rate" : "provider",
        breakdown: {
            tokenCost: media ? 0 : priced.totalEur,
            imageCost: (units.imageCount ?? 0) > 0 ? priced.totalEur : 0,
            videoCost: (units.videoSeconds ?? 0) > 0 && !(units.imageCount ?? 0) ? priced.totalEur : 0,
        },
        unitRates: {
            textEurPer1kTokens: priced.ratesSnapshot.textEurPer1kTokens,
            imageEurPerAsset: priced.ratesSnapshot.imageEurPerAsset,
            videoEurPerAsset: priced.ratesSnapshot.videoEurPerAsset,
        },
        ...(priced.costBasis !== "estimate" ? { providerCostUsd: priced.providerCostUsd } : {}),
    };
}

function isPriced(value: RecordCostInput | PricedCost): value is PricedCost {
    return (value as PricedCost).ratesSnapshot !== undefined && (value as PricedCost).input !== undefined;
}

export class CostTransactionService {
    private static _instance: CostTransactionService | null = null;

    private _cachedRates: PlatformCostRates | null = null;
    private _ratesCachedAt = 0;
    private _ratesRefresh: Promise<void> | null = null;
    private readonly RATES_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
    private readonly pending = new Set<Promise<unknown>>();

    /** Lazily-initialised singleton. */
    static get instance(): CostTransactionService {
        if (!CostTransactionService._instance) {
            CostTransactionService._instance = new CostTransactionService(
                new MongoCostTransactionRepository(),
                new MongoPlatformConfigRepository(),
            );
        }
        return CostTransactionService._instance;
    }

    constructor(
        private readonly repo: ICostTransactionRepository,
        private readonly platformConfigRepo: PlatformConfigRepository,
    ) { }

    /** Loads the live rates; call at process start so the first call is priced with them. */
    async warmRates(): Promise<void> {
        await this.refreshRates();
    }

    /** Applies rates just saved by a superadmin, so the next call is priced with them. */
    setRates(rates: PlatformCostRates | null | undefined): void {
        if (rates) {
            this._cachedRates = rates;
            this._ratesCachedAt = Date.now();
        } else {
            this.invalidateRatesCache();
        }
    }

    /** Forces a refresh of the rates on the next pricing. */
    invalidateRatesCache(): void {
        this._ratesCachedAt = 0;
    }

    /** Prices a call with the current rates, without writing anything. */
    price(input: RecordCostInput): PricedCost {
        this.refreshRatesIfStale();
        return priceCost(input, this._cachedRates);
    }

    /**
     * Prices the call (or takes a price already computed with `price()`), writes its ledger row in
     * the background, and returns the price — the figure the caller may show or journal.
     */
    record(input: RecordCostInput | PricedCost): PricedCost {
        const priced = isPriced(input) ? input : this.price(input);
        this.persistTracked(priced).catch((err: unknown) => {
            console.error("[CostTransactionService] Failed to persist cost transaction:", {
                resourceType: priced.input.resourceType,
                projectId: priced.input.projectId,
                totalEur: priced.totalEur,
                error: err instanceof Error ? err.message : String(err),
            });
        });
        return priced;
    }

    /** Awaitable version — use in tests, scripts, and where the row must exist before replying. */
    async recordAsync(input: RecordCostInput | PricedCost): Promise<CostTransaction> {
        if (!isPriced(input)) await this.refreshRatesIfStale(true);
        const priced = isPriced(input) ? input : priceCost(input, this._cachedRates);
        return this.persistTracked(priced);
    }

    /**
     * Writes the row of one provider attempt and resolves once it is stored. Idempotent: the row is
     * stored under `priced.input.attemptId`, so writing the same attempt again (a retry after a
     * timeout, a replay from the outbox) leaves one row and returns it. Throws when the write fails,
     * so the caller can keep the row for a later replay.
     */
    async recordAttempt(priced: PricedCost): Promise<CostTransaction> {
        if (!priced.input.attemptId) throw new Error("recordAttempt needs an attemptId");
        return this.persistTracked(priced);
    }

    /** Every write goes through here, so `flush()` sees awaited and background writes alike. */
    private persistTracked(priced: PricedCost): Promise<CostTransaction> {
        const write = this.persist(priced);
        const settled = write.then(() => undefined, () => undefined).finally(() => { this.pending.delete(settled); });
        this.pending.add(settled);
        return write;
    }

    /** Resolves once every ledger write started so far has finished (or failed and been logged). */
    async flush(): Promise<void> {
        while (this.pending.size > 0) {
            await Promise.allSettled([...this.pending]);
        }
    }

    private refreshRatesIfStale(wait: true): Promise<void>;
    private refreshRatesIfStale(): void;
    private refreshRatesIfStale(wait?: boolean): Promise<void> | void {
        const fresh = this._ratesCachedAt > 0 && Date.now() - this._ratesCachedAt < this.RATES_CACHE_TTL_MS;
        if (fresh) return wait ? Promise.resolve() : undefined;
        const refresh = this.refreshRates();
        return wait ? refresh : undefined;
    }

    private refreshRates(): Promise<void> {
        if (!this._ratesRefresh) {
            this._ratesRefresh = this.platformConfigRepo.get()
                .then((config) => {
                    // Absent DB rates mean the bootstrap defaults apply; that is an answer too.
                    this._cachedRates = config?.costRates ?? null;
                    this._ratesCachedAt = Date.now();
                })
                .catch(() => { /* keep whatever is cached: env defaults when nothing is */ })
                .finally(() => { this._ratesRefresh = null; });
        }
        return this._ratesRefresh;
    }

    private async persist(priced: PricedCost): Promise<CostTransaction> {
        const { input } = priced;
        // A kiosk run or a kiosk guest's proposal: its rows carry the kiosk (costAttribution.ts).
        const attribution = currentCostAttribution();
        const kioskId = input.kioskId ?? attribution?.kioskId;
        // The action an attribution names (a request, a background run), read defensively: older
        // attributions carry none.
        const actionId = input.actionId ?? (attribution as { actionId?: string } | undefined)?.actionId ?? input.attemptId;
        return this.repo.create({
            txId: generateTxId(),
            userId: input.userId,
            actorUserId: input.actorUserId ?? attribution?.actorUserId ?? input.userId,
            ...(kioskId ? { kioskId } : {}),
            // A guest's work (not the owner's own inside the kiosk): the guest spending cap's rows.
            ...(kioskId && attribution?.guest && attribution.kioskId === kioskId ? { kioskGuest: true as const } : {}),
            projectId: input.projectId,
            resourceType: input.resourceType,
            resourceSubtype: input.resourceSubtype,
            providerCostUsd: priced.providerCostUsd,
            providerCostEur: priced.providerCostEur,
            infraCostEur: priced.infraCostEur,
            platformMarkupEur: priced.platformMarkupEur,
            totalEur: priced.totalEur,
            costBasis: priced.costBasis,
            ...(input.attemptId ? { attemptId: input.attemptId } : {}),
            ...(input.outcome ? { outcome: input.outcome } : {}),
            ...(actionId ? { actionId } : {}),
            ...(input.providerRequestId ? { providerRequestId: input.providerRequestId } : {}),
            ratesSnapshot: priced.ratesSnapshot,
            units: input.units ?? {},
            sourceRef: input.sourceRef ?? {},
            meta: input.meta ?? {},
            status: "settled",
            ...(input.occurredAt ? { createdAt: input.occurredAt } : {}),
        });
    }
}
