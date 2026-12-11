/**
 * CostTransactionService — the one place a cost is priced and the one writer of the cost ledger.
 *
 * The ledger (`cost_transactions`) is the single source of truth for costs
 * (COST_TRANSACTION_LEDGER_SPEC.md §0): every usage view, the background-run cost cap and the
 * superadmin dashboards read it, and nothing else. So the figure a caller shows (the per-answer
 * cost, the journal's `costEstimate`) must be the figure the row stores. `price()` prices
 * a call synchronously and returns that price; the row written from it carries exactly the same
 * numbers. Paid provider calls are written by the provider gateway (`recordAttempt`, one row per
 * attempt: ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §7); `recordAsync` serves tests and scripts.
 *
 * `flush()` awaits every write still in flight — the cost cap calls it before it sums, so it never
 * measures a run without its last call.
 *
 * One rate table: the versioned rate card (`rate_card_versions`, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §9.2), edited from the superadmin Cost Policy. Version 1 was seeded from the old
 * `PlatformConfig.costRates` or the `COST_POLICY_*` environment variables; those variables price a
 * call only when no version could ever be read (`rateCardVersion: 0`). Per-type policies (`perType`)
 * override the global rates for one `ResourceType`. Every row carries the version that priced it,
 * its price in micro-credits and whether it consumed prepaid credit (`charge`).
 */

import { randomUUID } from "crypto";
import { env } from "../../config";
import { currentCostAttribution } from "./costAttribution";
import { MongoCostTransactionRepository } from "../../infra/repositories/MongoCostTransactionRepository";
import { MongoPlatformConfigRepository } from "../../infra/repositories/MongoPlatformConfigRepository";
import { MongoRateCardRepository } from "../../infra/repositories/MongoRateCardRepository";
import type { ICostTransactionRepository } from "../../domain/repositories/ICostTransactionRepository";
import { microCreditsFromEur } from "../../domain/billing/Money";
import type { RateCardVersion, RateTable } from "../../domain/billing/RateCard";
import { RateCards } from "../billing/RateCards";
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
import type { ResourceTypeCostPolicy } from "../../domain/entities/PlatformConfig";

/** What prices a call: a rate-card version, or (no version readable) nothing, i.e. the environment defaults. */
export type PricingRates = Partial<RateTable> & { version?: number };

/** Where the active rate card comes from (`RateCards` in production). */
export interface RateCardSource {
    active(): Promise<RateCardVersion | null>;
    ensureSeeded(): Promise<unknown>;
    saveNext(patch: Partial<RateTable>, createdByUserId: string): Promise<RateCardVersion>;
}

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
    /**
     * The row consumes the paying account's prepaid credit (set by the gateway from the account's
     * mode and the who-pays rules, domain/billing/WhoPays.ts). Absent = false.
     */
    charge?: boolean;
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
    /**
     * The rate-card version that priced the call; 0 = the environment defaults. Optional only for
     * rows spooled before C1 and replayed after it.
     */
    rateCardVersion?: number;
    /**
     * The customer price in micro-credits (1 € = 100 credits = 10^8), computed from the unrounded
     * price, before `totalEur` is rounded to micro-euro (§9.1). A safe integer. Optional only for
     * rows spooled before C1 and replayed after it.
     */
    creditsMicro?: number;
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
function resolveRates(dbRates: PricingRates | null, resourceType: string): {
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
export function priceCost(input: RecordCostInput, dbRates: PricingRates | null): PricedCost {
    const rates = resolveRates(dbRates, input.resourceType);
    const rateCardVersion = dbRates?.version ?? 0;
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
            rateCardVersion,
            creditsMicro: 0,
        };
    }

    const measured = typeof input.providerCostUsd === "number" && Number.isFinite(input.providerCostUsd) && input.providerCostUsd >= 0;
    let preciseBaseEur: number;
    let costBasis: CostBasis;
    if (measured) {
        preciseBaseEur = input.providerCostUsd! * rates.usdToEurRate;
        costBasis = input.providerCostSource ?? "provider";
    } else {
        // No provider cost exists: the flat rate applied to what the call consumed.
        const tokens = input.units?.totalTokens ?? 0;
        const images = input.units?.imageCount ?? 0;
        const videoSec = input.units?.videoSeconds ?? 0;
        preciseBaseEur = (tokens / 1000) * rates.textEurPer1kTokens
            + images * rates.imageEurPerAsset
            + (videoSec / 60) * rates.videoEurPerAsset;
        costBasis = "estimate";
    }
    const baseCostEur = round6(preciseBaseEur);

    const infraCostEur = round6(baseCostEur * rates.infraPct);
    const platformMarkupEur = round6((baseCostEur + infraCostEur) * rates.markupPct + fixedFeeEur);
    const totalEur = round6(baseCostEur + infraCostEur + platformMarkupEur);
    // The same computation without the micro-euro rounding, for the credits: a call cheaper than a
    // micro-euro still costs micro-credits (§9.1).
    const preciseInfraEur = preciseBaseEur * rates.infraPct;
    const preciseTotalEur = preciseBaseEur + preciseInfraEur + (preciseBaseEur + preciseInfraEur) * rates.markupPct + rates.fixedFeeEur;
    return {
        input,
        costBasis,
        providerCostUsd: measured ? input.providerCostUsd! : 0,
        providerCostEur: baseCostEur,
        infraCostEur,
        platformMarkupEur,
        totalEur,
        ratesSnapshot,
        rateCardVersion,
        creditsMicro: Number(microCreditsFromEur(preciseTotalEur)),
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

    private _cachedRates: RateCardVersion | null = null;
    private _ratesCachedAt = 0;
    private _ratesRefresh: Promise<void> | null = null;
    private readonly RATES_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
    private readonly pending = new Set<Promise<unknown>>();

    /** Lazily-initialised singleton. */
    static get instance(): CostTransactionService {
        if (!CostTransactionService._instance) {
            const platformConfig = new MongoPlatformConfigRepository();
            CostTransactionService._instance = new CostTransactionService(
                new MongoCostTransactionRepository(),
                new RateCards({
                    repository: new MongoRateCardRepository(),
                    now: () => new Date(),
                    bootstrap: {
                        usdToEurRate: env.COST_POLICY_USD_TO_EUR_RATE,
                        markupFactor: env.COST_POLICY_PROVIDER_MARKUP_FACTOR,
                        textEurPer1kTokens: env.COST_POLICY_TEXT_EUR_PER_1K_TOKENS,
                        imageEurPerAsset: env.COST_POLICY_IMAGE_EUR_PER_ASSET,
                        videoEurPerAsset: env.COST_POLICY_VIDEO_EUR_PER_ASSET,
                    },
                    // Read once, to seed version 1; never written again (§9.2).
                    legacyRates: async () => (await platformConfig.get())?.costRates ?? null,
                }),
            );
        }
        return CostTransactionService._instance;
    }

    constructor(
        private readonly repo: ICostTransactionRepository,
        /** The versioned rate card; `RateCards` in production. */
        readonly rateCards: RateCardSource,
    ) { }

    /**
     * Loads the active version, seeding version 1 first when none exists; call at process start so
     * the first call is priced with it. A seed that fails here is retried at every refresh.
     */
    async warmRates(): Promise<void> {
        await this.refreshRates();
    }

    /** The version the next call is priced with (null: none read yet, the environment defaults). */
    activeRateCard(): RateCardVersion | null {
        return this._cachedRates;
    }

    /** Applies a version just saved by a superadmin, so the next call is priced with it. */
    setActiveRateCard(card: RateCardVersion | null | undefined): void {
        if (card) {
            this._cachedRates = card;
            this._ratesCachedAt = Date.now();
        } else {
            this.invalidateRatesCache();
        }
    }

    /** Forces a refresh of the rates on the next pricing. */
    invalidateRatesCache(): void {
        this._ratesCachedAt = 0;
    }

    /**
     * The unit rates a resource type is priced with now: the active rate card with the type's
     * override, the environment defaults only while no card was read, as `price` uses them. What a
     * cost display shows (B5 audit B5): never the `COST_POLICY_*` environment on its own.
     */
    unitRates(resourceType: string): { textEurPer1kTokens: number; imageEurPerAsset: number; videoEurPerAsset: number } {
        this.refreshRatesIfStale();
        const rates = resolveRates(this._cachedRates, resourceType);
        return { textEurPer1kTokens: rates.textEurPer1kTokens, imageEurPerAsset: rates.imageEurPerAsset, videoEurPerAsset: rates.videoEurPerAsset };
    }

    /** Prices a call with the current rates, without writing anything. */
    price(input: RecordCostInput): PricedCost {
        this.refreshRatesIfStale();
        return priceCost(input, this._cachedRates);
    }

    /** Awaitable version — use in tests, scripts, and where the row must exist before replying. */
    async recordAsync(input: RecordCostInput | PricedCost): Promise<CostTransaction> {
        if (!isPriced(input)) await this.refreshRatesIfStale(true);
        const priced = isPriced(input) ? input : priceCost(input, this._cachedRates);
        return (await this.persistTracked(priced)).transaction;
    }

    /**
     * Writes the row of one provider attempt and resolves once it is stored. Idempotent: the row is
     * stored under `priced.input.attemptId`, so writing the same attempt again (a retry after a
     * timeout, a replay from the outbox) leaves one row and returns it with `created: false`: the
     * prepaid cache moves only for the write that created the row (C2). Throws when the write fails,
     * so the caller can keep the row for a later replay.
     */
    async recordAttempt(priced: PricedCost): Promise<{ transaction: CostTransaction; created: boolean }> {
        if (!priced.input.attemptId) throw new Error("recordAttempt needs an attemptId");
        return this.persistTracked(priced);
    }

    /** Every write goes through here, so `flush()` sees awaited and background writes alike. */
    private persistTracked(priced: PricedCost): Promise<{ transaction: CostTransaction; created: boolean }> {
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
            this._ratesRefresh = this.rateCards.active()
                // No version yet: seed version 1 now (idempotent), so a seed that failed at boot is
                // not left undone for the life of the process.
                .then(async (card) => card ?? (await this.rateCards.ensureSeeded(), await this.rateCards.active()))
                .then((card) => {
                    // Still none (seeded in the future, or not visible yet): the environment defaults (version 0).
                    this._cachedRates = card;
                    this._ratesCachedAt = Date.now();
                })
                .catch((error: unknown) => {
                    // Keep whatever is cached (the environment defaults when nothing is) and retry at
                    // the next pricing: the cache time is not advanced.
                    console.warn("[CostTransactionService] rate card not read or not seeded; keeping the cached version", { error: error instanceof Error ? error.message : String(error) });
                })
                .finally(() => { this._ratesRefresh = null; });
        }
        return this._ratesRefresh;
    }

    private async persist(priced: PricedCost): Promise<{ transaction: CostTransaction; created: boolean }> {
        const { input } = priced;
        // A kiosk run or a kiosk guest's proposal: its rows carry the kiosk (costAttribution.ts).
        const attribution = currentCostAttribution();
        const kioskId = input.kioskId ?? attribution?.kioskId;
        // The action an attribution names (a request, a background run), read defensively: older
        // attributions carry none.
        const actionId = input.actionId ?? (attribution as { actionId?: string } | undefined)?.actionId ?? input.attemptId;
        const guestOfKiosk = Boolean(kioskId && attribution?.guest && attribution.kioskId === kioskId);
        // A fresh id per write: the repository returns the row already stored under the attempt id
        // when this write is a replay, and that row carries the first write's txId.
        const txId = generateTxId();
        const transaction = await this.repo.create({
            txId,
            userId: input.userId,
            actorUserId: input.actorUserId ?? attribution?.actorUserId ?? input.userId,
            ...(kioskId ? { kioskId } : {}),
            // A guest's work (not the owner's own inside the kiosk): the guest spending cap's rows.
            ...(guestOfKiosk ? { kioskGuest: true as const } : {}),
            // The guest's network, hashed: the per-IP spending cap's rows (KIOSK_MODE.md, C2 §10.8).
            ...(guestOfKiosk && attribution?.guestIpKey ? { guestIpKey: attribution.guestIpKey } : {}),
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
            ...(priced.rateCardVersion !== undefined ? { rateCardVersion: priced.rateCardVersion } : {}),
            // The customer price in micro-credits, derived once from the row's own total (§9.1).
            // Priced from the unrounded cost (§9.1); a row spooled before C1 has none and gets it from its total.
            creditsMicro: priced.creditsMicro ?? Number(microCreditsFromEur(priced.totalEur)),
            charge: input.charge === true,
            ratesSnapshot: priced.ratesSnapshot,
            units: input.units ?? {},
            sourceRef: input.sourceRef ?? {},
            meta: input.meta ?? {},
            status: "settled",
            ...(input.occurredAt ? { createdAt: input.occurredAt } : {}),
        });
        return { transaction, created: transaction?.txId === txId };
    }
}
