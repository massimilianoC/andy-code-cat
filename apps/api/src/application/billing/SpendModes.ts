/**
 * The spend mode of an account, read through a short per-process cache (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §9.4). A write made by this process drops the account's entry at once; another process (API vs
 * worker) sees it within `cacheTtlMs`. The installation's kill switch is applied on every read.
 */
import { effectiveSpendMode, type SpendMode } from "../../domain/billing/SpendMode";
import type { SpendModeRepository } from "../../domain/repositories/SpendModeRepository";

export const SPEND_MODE_CACHE_TTL_MS = 30_000;

export interface SpendModesDeps {
    repository: SpendModeRepository;
    /** `SPEND_ENFORCEMENT_FORCE_PREPAID`: unlimited is enforced as prepaid; blocked stays blocked. */
    forcePrepaid: boolean;
    /** Milliseconds clock (Date.now). */
    clock(): number;
    cacheTtlMs?: number;
}

export class SpendModes {
    private readonly cache = new Map<string, { stored: SpendMode | null; at: number }>();
    private readonly ttlMs: number;

    constructor(private readonly deps: SpendModesDeps) {
        this.ttlMs = deps.cacheTtlMs ?? SPEND_MODE_CACHE_TTL_MS;
    }

    get forcePrepaid(): boolean {
        return this.deps.forcePrepaid;
    }

    /** The stored mode (null = no record = unlimited). Throws when it cannot be read and nothing fresh is cached. */
    async stored(accountId: string): Promise<SpendMode | null> {
        const now = this.deps.clock();
        const cached = this.cache.get(accountId);
        if (cached && now - cached.at < this.ttlMs) return cached.stored;
        const stored = await this.deps.repository.get(accountId);
        this.cache.set(accountId, { stored, at: now });
        return stored;
    }

    /** The mode enforced now: the stored one, kill switch applied. */
    async effective(accountId: string): Promise<SpendMode> {
        return effectiveSpendMode(await this.stored(accountId), this.deps.forcePrepaid);
    }

    /** Writes the mode and drops the cached one, so this process enforces it from the next call. */
    async set(accountId: string, mode: SpendMode, updatedByUserId: string): Promise<void> {
        try {
            await this.deps.repository.set(accountId, mode, updatedByUserId);
        } finally {
            this.cache.delete(accountId);
        }
    }

    invalidate(accountId: string): void {
        this.cache.delete(accountId);
    }
}
