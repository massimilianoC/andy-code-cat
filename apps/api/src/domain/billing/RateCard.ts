/**
 * The rate card: the one rate table, versioned and append-only (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §1 rule 7, §9.2).
 *
 * Before C1 the table lived in `PlatformConfig.costRates`, edited in place, with the `COST_POLICY_*`
 * environment variables as bootstrap defaults. Now each save appends a version; the active version
 * is the highest whose `effectiveFrom` has come; every ledger row records the version that priced it.
 * The markup is kept as `platformMarkupPct` (the markup factor minus one), the field the Cost Policy
 * editor and every row's `ratesSnapshot` already speak.
 */
import type { ResourceTypeCostPolicy } from "../entities/PlatformConfig";
import { ResourceType } from "../entities/CostTransaction";

export interface RateTable {
    /** USD → EUR, set by hand in the version (the ECB rate per period is later). */
    usdToEurRate: number;
    /** Markup on provider + infra: the markup factor minus one (1.1 → 0.1). */
    platformMarkupPct: number;
    infraCostPct: number;
    textEurPer1kTokens: number;
    imageEurPerAsset: number;
    videoEurPerAsset: number;
    computeEurPerMs: number;
    storageEurPerGbMonth: number;
    /** Per-resource-type overrides; keys are ResourceType values. */
    perType?: Record<string, ResourceTypeCostPolicy>;
}

export interface RateCardVersion extends RateTable {
    /** 1, 2, …; unique. Version 0 is never stored: it names the environment defaults. */
    version: number;
    effectiveFrom: Date;
    createdAt: Date;
    createdByUserId?: string;
    /** `seed`: written at first boot from the old table or the environment. */
    source: "seed" | "superadmin";
}

/** The environment's `COST_POLICY_*` values, the bootstrap of version 1 and the pricing of version 0. */
export interface RateCardBootstrap {
    usdToEurRate: number;
    /** `COST_POLICY_PROVIDER_MARKUP_FACTOR` (1.1 = +10 %). */
    markupFactor: number;
    textEurPer1kTokens: number;
    imageEurPerAsset: number;
    videoEurPerAsset: number;
}

export const RATE_TABLE_NUMERIC_FIELDS = [
    "usdToEurRate",
    "platformMarkupPct",
    "infraCostPct",
    "textEurPer1kTokens",
    "imageEurPerAsset",
    "videoEurPerAsset",
    "computeEurPerMs",
    "storageEurPerGbMonth",
] as const satisfies ReadonlyArray<keyof RateTable>;

/** The markup the environment's factor means, as `resolveRates` has always read it. */
export function markupPctFromFactor(markupFactor: number): number {
    return markupFactor > 1 ? markupFactor - 1 : 0.1;
}

/**
 * The table version 1 is seeded with: the old `PlatformConfig.costRates` field by field where present,
 * the environment defaults elsewhere. Exactly the rates `resolveRates` priced with before C1.
 */
export function bootstrapRateTable(env: RateCardBootstrap, legacy?: Partial<RateTable> | null): RateTable {
    return {
        usdToEurRate: legacy?.usdToEurRate ?? env.usdToEurRate,
        platformMarkupPct: legacy?.platformMarkupPct ?? markupPctFromFactor(env.markupFactor),
        infraCostPct: legacy?.infraCostPct ?? 0.05,
        textEurPer1kTokens: legacy?.textEurPer1kTokens ?? env.textEurPer1kTokens,
        imageEurPerAsset: legacy?.imageEurPerAsset ?? env.imageEurPerAsset,
        videoEurPerAsset: legacy?.videoEurPerAsset ?? env.videoEurPerAsset,
        computeEurPerMs: legacy?.computeEurPerMs ?? 0,
        storageEurPerGbMonth: legacy?.storageEurPerGbMonth ?? 0,
        ...(legacy?.perType && Object.keys(knownPerType(legacy.perType)).length > 0 ? { perType: knownPerType(legacy.perType) } : {}),
    };
}

/** The active version: the highest whose `effectiveFrom` is not in the future. */
export function selectActiveRateCard(versions: readonly RateCardVersion[], now: Date): RateCardVersion | null {
    let active: RateCardVersion | null = null;
    for (const candidate of versions) {
        if (candidate.effectiveFrom.getTime() > now.getTime()) continue;
        if (!active || candidate.version > active.version) active = candidate;
    }
    return active;
}

/** The table a save produces: the saved fields over the active table; `perType` merged type by type. */
export function mergeRateTable(base: RateTable, patch: Partial<RateTable>): RateTable {
    const merged: RateTable = { ...base };
    for (const field of RATE_TABLE_NUMERIC_FIELDS) {
        const value = patch[field];
        if (typeof value === "number") merged[field] = value;
    }
    const perType = patch.perType ? { ...(base.perType ?? {}), ...patch.perType } : base.perType;
    // A version stored before the option was retired keeps it; the next version does not.
    const kept = perType ? withoutRetiredFields(perType) : undefined;
    if (kept && Object.keys(kept).length > 0) merged.perType = kept;
    else delete merged.perType;
    return merged;
}

/** Only the table's own fields (a version without its metadata). */
export function rateTableOf(card: RateTable): RateTable {
    const table = {} as RateTable;
    for (const field of RATE_TABLE_NUMERIC_FIELDS) table[field] = card[field];
    if (card.perType) table.perType = card.perType;
    return table;
}

export class RateCardError extends Error {
    readonly statusCode = 400;
    readonly code = "RATE_CARD_INVALID";
    constructor(message: string, readonly userMessage: string) {
        super(message);
        this.name = "RateCardError";
    }
}

/** Every rate finite and not negative; the FX rate above zero; a percentage below 10 (1000 %). */
const RESOURCE_TYPES: ReadonlySet<string> = new Set(Object.values(ResourceType));
const PER_TYPE_NUMBERS = ["markupPct", "infraPct", "fixedFeeEur", "tokenRateEurPer1k", "assetRateEur"] as const;
const PER_TYPE_FIELDS: ReadonlySet<string> = new Set([...PER_TYPE_NUMBERS, "note"]);
/**
 * Per-type fields a stored version may still hold but no save writes again. `useProviderCost` was
 * validated and saved and never read by pricing (B5 audit B4): it is not implemented, so it is gone
 * from the editor and the validation. Stored versions stay as they are, readable; a new version
 * built over one drops the field.
 */
const RETIRED_PER_TYPE_FIELDS: readonly string[] = ["useProviderCost"];

/** The policies without retired fields; a policy left empty is dropped. */
function withoutRetiredFields(perType: Record<string, ResourceTypeCostPolicy>): Record<string, ResourceTypeCostPolicy> {
    const kept: Record<string, ResourceTypeCostPolicy> = {};
    for (const [type, policy] of Object.entries(perType)) {
        if (!policy || typeof policy !== "object") {
            kept[type] = policy;
            continue;
        }
        const fields = Object.fromEntries(Object.entries(policy).filter(([key]) => !RETIRED_PER_TYPE_FIELDS.includes(key)));
        if (Object.keys(fields).length > 0) kept[type] = fields as ResourceTypeCostPolicy;
    }
    return kept;
}

/** Only the overrides of known resource types: an old table's stray key is not carried into version 1. */
function knownPerType(perType: Record<string, ResourceTypeCostPolicy>): Record<string, ResourceTypeCostPolicy> {
    return withoutRetiredFields(Object.fromEntries(Object.entries(perType).filter(([type]) => RESOURCE_TYPES.has(type))));
}

function assertValidPerType(perType: unknown): void {
    if (perType === undefined) return;
    if (perType === null || typeof perType !== "object" || Array.isArray(perType)) {
        throw new RateCardError("perType must be an object", "Le regole per tipo non sono valide.");
    }
    for (const [type, policy] of Object.entries(perType as Record<string, unknown>)) {
        if (!RESOURCE_TYPES.has(type)) throw new RateCardError(`Unknown resource type ${type}`, `Tipo di costo sconosciuto: ${type}.`);
        if (policy === null || typeof policy !== "object" || Array.isArray(policy)) {
            throw new RateCardError(`perType.${type} must be an object`, `Le regole di ${type} non sono valide.`);
        }
        const fields = policy as Record<string, unknown>;
        for (const key of Object.keys(fields)) {
            if (!PER_TYPE_FIELDS.has(key)) throw new RateCardError(`Unknown field perType.${type}.${key}`, `Campo sconosciuto nelle regole di ${type}: ${key}.`);
        }
        for (const key of PER_TYPE_NUMBERS) {
            const value = fields[key];
            if (value === undefined) continue;
            if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
                throw new RateCardError(`perType.${type}.${key} must be a finite number >= 0`, `Il valore ${key} di ${type} non è valido (numero non negativo).`);
            }
            if ((key === "markupPct" || key === "infraPct") && value > 10) {
                throw new RateCardError(`perType.${type}.${key} above 1000 %`, `Ricarico e quota infrastruttura di ${type} sono frazioni (0.1 = 10%).`);
            }
        }
        if (fields.note !== undefined && (typeof fields.note !== "string" || fields.note.length > 500)) {
            throw new RateCardError(`perType.${type}.note must be a string up to 500 characters`, `La nota di ${type} non è valida.`);
        }
    }
}

export function assertValidRateTable(table: RateTable): void {
    for (const field of RATE_TABLE_NUMERIC_FIELDS) {
        const value = table[field];
        if (!Number.isFinite(value) || value < 0) {
            throw new RateCardError(`Rate ${field} must be a finite number >= 0`, `Il valore di ${field} non è valido.`);
        }
    }
    if (table.usdToEurRate <= 0) throw new RateCardError("usdToEurRate must be > 0", "Il cambio USD→EUR deve essere maggiore di zero.");
    if (table.platformMarkupPct > 10 || table.infraCostPct > 10) {
        throw new RateCardError("Percentages above 1000 %", "Ricarico e quota infrastruttura sono frazioni (0.1 = 10%).");
    }
    assertValidPerType(table.perType);
}
