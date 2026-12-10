import type { RateCardVersion } from "../billing/RateCard";

/**
 * The rate card's versions (`rate_card_versions`, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.2).
 * Append-only: a version is inserted once and never changed; the static test `ledgerAppendOnly.test.ts`
 * holds it.
 */
export interface RateCardRepository {
    /** The highest version whose `effectiveFrom` is not after `now`; null when none is stored. */
    active(now: Date): Promise<RateCardVersion | null>;
    /** The highest version stored, effective or not. */
    latest(): Promise<RateCardVersion | null>;
    /** Inserts the version; false when that version number exists already (another writer won). */
    insert(version: RateCardVersion): Promise<boolean>;
}
