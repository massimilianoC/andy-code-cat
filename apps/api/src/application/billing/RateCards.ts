/**
 * The versioned rate card (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.2): seeding version 1, reading
 * the active version, appending a version when the superadmin saves the Cost Policy.
 */
import {
    assertValidRateTable,
    bootstrapRateTable,
    mergeRateTable,
    rateTableOf,
    type RateCardBootstrap,
    type RateCardVersion,
    type RateTable,
} from "../../domain/billing/RateCard";
import type { RateCardRepository } from "../../domain/repositories/RateCardRepository";

export interface RateCardsDeps {
    repository: RateCardRepository;
    now(): Date;
    /** The `COST_POLICY_*` environment values. */
    bootstrap: RateCardBootstrap;
    /**
     * The table as it was before C1 (`PlatformConfig.costRates`), read once to seed version 1.
     * Null only when there is no config document or no `costRates` field; a failed read throws.
     */
    legacyRates(): Promise<Partial<RateTable> | null>;
}

/** How many times a save retries when another save took its version number. */
const SAVE_ATTEMPTS = 3;

export class RateCards {
    constructor(private readonly deps: RateCardsDeps) { }

    active(): Promise<RateCardVersion | null> {
        return this.deps.repository.active(this.deps.now());
    }

    /**
     * Writes version 1 when no version exists, from the old table where it was set and the
     * environment elsewhere. Run at API and worker start; concurrent runs leave one version 1.
     *
     * A failed read of the old table throws and writes nothing: seeding from the environment
     * because the config could not be read for a moment would reprice every later row for good.
     * The next start or rate refresh tries again.
     */
    async ensureSeeded(): Promise<RateCardVersion> {
        const latest = await this.deps.repository.latest();
        if (latest) return latest;
        const legacy = await this.deps.legacyRates();
        const now = this.deps.now();
        const first: RateCardVersion = {
            ...bootstrapRateTable(this.deps.bootstrap, legacy),
            version: 1,
            effectiveFrom: now,
            createdAt: now,
            source: "seed",
        };
        if (await this.deps.repository.insert(first)) {
            console.log("[rate-card] version 1 seeded", { from: legacy ? "PlatformConfig.costRates" : "COST_POLICY_* environment" });
            return first;
        }
        const winner = await this.deps.repository.latest();
        if (!winner) throw new Error("Rate card seed lost a race and found no version");
        return winner;
    }

    /** Appends the next version: the saved fields over the active table, effective now. */
    async saveNext(patch: Partial<RateTable>, createdByUserId: string): Promise<RateCardVersion> {
        for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
            const latest = await this.deps.repository.latest() ?? await this.ensureSeeded();
            const base = await this.active() ?? latest;
            const table = mergeRateTable(rateTableOf(base), patch);
            assertValidRateTable(table);
            const now = this.deps.now();
            const next: RateCardVersion = {
                ...table,
                version: latest.version + 1,
                effectiveFrom: now,
                createdAt: now,
                createdByUserId,
                source: "superadmin",
            };
            if (await this.deps.repository.insert(next)) return next;
        }
        throw Object.assign(new Error("Rate card save conflicted repeatedly"), {
            statusCode: 409,
            code: "RATE_CARD_CONFLICT",
            userMessage: "Un altro salvataggio delle tariffe è in corso: ricarica e riprova.",
        });
    }
}
