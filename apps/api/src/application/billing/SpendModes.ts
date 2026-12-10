/**
 * The spend mode of an account, read through a short per-process cache (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §9.4). A write made by this process drops the account's entry at once; another process (API vs
 * worker) sees it within `cacheTtlMs`. The installation's kill switch is applied on every read.
 *
 * A read has a deadline (`readDeadlineMs`). When it fails or times out, the last mode this process
 * read for the account is used if it is younger than `staleGraceMs` (a Mongo election must not stop
 * every paid call); otherwise the read throws and the gate refuses (fail closed).
 */
import { effectiveSpendMode, type SpendMode } from "../../domain/billing/SpendMode";
import type { SpendModeRepository } from "../../domain/repositories/SpendModeRepository";
import { withinDeadline } from "./deadline";

export const SPEND_MODE_CACHE_TTL_MS = 30_000;
/** How long a mode read may take before it is given up: the provider gateway's ledger deadline. */
export const SPEND_CHECK_DEADLINE_MS = 3_000;
/** How old a last-known mode may be to stand in for a read that failed. */
export const SPEND_MODE_STALE_GRACE_MS = 5 * 60_000;

export interface SpendModesDeps {
    repository: SpendModeRepository;
    /** `SPEND_ENFORCEMENT_FORCE_PREPAID`: unlimited is enforced as prepaid; blocked stays blocked. */
    forcePrepaid: boolean;
    /** Milliseconds clock (Date.now). */
    clock(): number;
    cacheTtlMs?: number;
    readDeadlineMs?: number;
    staleGraceMs?: number;
}

export class SpendModes {
    private readonly cache = new Map<string, { stored: SpendMode | null; at: number }>();
    /**
     * Bumped by every write of an account's mode (before and after it): a read that started before
     * a write and returns after it must not put the old mode back into the cache.
     */
    private readonly generations = new Map<string, number>();
    private readonly ttlMs: number;
    private readonly deadlineMs: number;
    private readonly graceMs: number;

    constructor(private readonly deps: SpendModesDeps) {
        this.ttlMs = deps.cacheTtlMs ?? SPEND_MODE_CACHE_TTL_MS;
        this.deadlineMs = deps.readDeadlineMs ?? SPEND_CHECK_DEADLINE_MS;
        this.graceMs = deps.staleGraceMs ?? SPEND_MODE_STALE_GRACE_MS;
    }

    get forcePrepaid(): boolean {
        return this.deps.forcePrepaid;
    }

    /**
     * The stored mode (null = no record). Throws when it cannot be read within the deadline and no
     * last-known mode younger than the grace period is cached.
     */
    async stored(accountId: string): Promise<SpendMode | null> {
        const now = this.deps.clock();
        const cached = this.cache.get(accountId);
        if (cached && now - cached.at < this.ttlMs) return cached.stored;
        const generation = this.generationOf(accountId);
        try {
            const stored = await withinDeadline(this.deps.repository.get(accountId), this.deadlineMs, "spend mode read");
            // Cached only when no write of this account happened while the read was in flight.
            if (this.generationOf(accountId) === generation) this.cache.set(accountId, { stored, at: now });
            return stored;
        } catch (error) {
            if (cached && now - cached.at < this.graceMs) {
                console.warn("[SpendModes] spend mode unreadable; using the last-known mode", {
                    accountId,
                    ageMs: now - cached.at,
                    error: error instanceof Error ? error.message : String(error),
                });
                return cached.stored;
            }
            throw error;
        }
    }

    /** The mode enforced now: the stored one, kill switch applied. */
    async effective(accountId: string): Promise<SpendMode> {
        return effectiveSpendMode(await this.stored(accountId), this.deps.forcePrepaid);
    }

    /** Writes the mode and drops the cached one, so this process enforces it from the next call. */
    async set(accountId: string, mode: SpendMode, updatedByUserId: string): Promise<void> {
        this.bump(accountId);
        try {
            await this.deps.repository.set(accountId, mode, updatedByUserId);
        } finally {
            // Bumped again: a read that started during the write cannot cache what it read.
            this.bump(accountId);
        }
    }

    invalidate(accountId: string): void {
        this.bump(accountId);
    }

    private generationOf(accountId: string): number {
        return this.generations.get(accountId) ?? 0;
    }

    private bump(accountId: string): void {
        this.generations.set(accountId, this.generationOf(accountId) + 1);
        this.cache.delete(accountId);
    }
}
