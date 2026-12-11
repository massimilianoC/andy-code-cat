/**
 * In-memory prepaid holds for unit tests (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10): the same
 * conditional semantics as the Mongo store, each operation atomic (no await inside). The real store
 * is tested on a real mongod (`infra/billing/__tests__/creditHolds.e2e.test.ts`).
 */
import type {
    CreditAccountState,
    CreditAccountStore,
    CreditActionRecord,
    CreditActionStatus,
    CreditActionStore,
} from "../domain/billing/ports/CreditHoldStore";
import { CreditHolds, type CreditHoldsDeps } from "../application/billing/CreditHolds";

export class MemoryCreditAccountStore implements CreditAccountStore {
    readonly accounts = new Map<string, CreditAccountState>();
    /** Every operation, by name: lets a test assert that nothing was read or written. */
    readonly calls: string[] = [];

    async find(accountId: string): Promise<CreditAccountState | null> {
        this.calls.push("find");
        const state = this.accounts.get(accountId);
        return state ? { ...state } : null;
    }

    async createIfAbsent(accountId: string, balanceMicro: bigint, now: Date): Promise<CreditAccountState> {
        this.calls.push("createIfAbsent");
        if (!this.accounts.has(accountId)) this.accounts.set(accountId, { accountId, balanceMicro, reservedMicro: 0n, updatedAt: now });
        return { ...this.accounts.get(accountId)! };
    }

    async reserve(accountId: string, stepMicro: bigint, marginMicro: bigint, now: Date): Promise<bigint | null> {
        this.calls.push("reserve");
        const state = this.accounts.get(accountId);
        if (!state) return null;
        const reserved = state.reservedMicro > 0n ? state.reservedMicro : 0n;
        const free = state.balanceMicro - reserved;
        if (free <= marginMicro) return 0n;
        const grant = free < stepMicro ? free : stepMicro;
        state.reservedMicro = reserved + grant;
        state.updatedAt = now;
        return grant;
    }

    async release(accountId: string, amountMicro: bigint, now: Date): Promise<void> {
        this.calls.push("release");
        const state = this.accounts.get(accountId);
        if (!state) return;
        state.reservedMicro -= amountMicro;
        state.updatedAt = now;
    }

    async applyCharge(accountId: string, chargeMicro: bigint, releaseMicro: bigint, now: Date): Promise<void> {
        this.calls.push("applyCharge");
        const state = this.accounts.get(accountId);
        if (!state) return;
        state.balanceMicro -= chargeMicro;
        state.reservedMicro -= releaseMicro;
        state.updatedAt = now;
    }

    async applyMovement(accountId: string, amountMicro: bigint, now: Date): Promise<void> {
        this.calls.push("applyMovement");
        const state = this.accounts.get(accountId);
        if (!state) return;
        state.balanceMicro += amountMicro;
        state.updatedAt = now;
    }

    async correctBalance(accountId: string, expected: bigint, value: bigint, now: Date): Promise<boolean> {
        this.calls.push("correctBalance");
        const state = this.accounts.get(accountId);
        if (!state || state.balanceMicro !== expected) return false;
        state.balanceMicro = value;
        state.updatedAt = now;
        return true;
    }

    async correctReserved(accountId: string, expected: bigint, value: bigint, now: Date): Promise<boolean> {
        this.calls.push("correctReserved");
        const state = this.accounts.get(accountId);
        if (!state || state.reservedMicro !== expected) return false;
        state.reservedMicro = value;
        state.updatedAt = now;
        return true;
    }

    async listAccountIds(afterId: string | null, limit: number): Promise<string[]> {
        this.calls.push("listAccountIds");
        return [...this.accounts.keys()].sort().filter((id) => afterId === null || id > afterId).slice(0, limit);
    }
}

export class MemoryCreditActionStore implements CreditActionStore {
    readonly actions = new Map<string, CreditActionRecord>();
    readonly calls: string[] = [];

    async open(record: CreditActionRecord): Promise<void> {
        this.calls.push("open");
        if (this.actions.has(record.actionId)) throw Object.assign(new Error("duplicate action"), { code: 11000 });
        this.actions.set(record.actionId, { ...record });
    }

    private openOne(actionId: string): CreditActionRecord | undefined {
        const record = this.actions.get(actionId);
        return record?.status === "open" ? record : undefined;
    }

    async addHold(actionId: string, amountMicro: bigint, leaseUntil: Date): Promise<boolean> {
        this.calls.push("addHold");
        const record = this.openOne(actionId);
        if (!record) return false;
        record.holdMicro += amountMicro;
        record.leaseUntil = leaseUntil;
        return true;
    }

    async recordCharge(actionId: string, chargeMicro: bigint, releaseMicro: bigint): Promise<boolean> {
        this.calls.push("recordCharge");
        const record = this.openOne(actionId);
        if (!record) return false;
        record.chargedMicro += chargeMicro;
        record.releasedMicro += releaseMicro;
        return true;
    }

    async renew(actionId: string, leaseUntil: Date): Promise<boolean> {
        this.calls.push("renew");
        const record = this.openOne(actionId);
        if (!record) return false;
        record.leaseUntil = leaseUntil;
        return true;
    }

    async end(actionId: string, status: Exclude<CreditActionStatus, "open">, now: Date): Promise<CreditActionRecord | null> {
        this.calls.push("end");
        const record = this.openOne(actionId);
        if (!record) return null;
        if (status === "expired" && record.leaseUntil.getTime() >= now.getTime()) return null;
        const before = { ...record };
        record.status = status;
        record.closedAt = now;
        record.releasedMicro = record.holdMicro > record.releasedMicro ? record.holdMicro : record.releasedMicro;
        return before;
    }

    async listExpired(now: Date, limit: number): Promise<string[]> {
        this.calls.push("listExpired");
        return [...this.actions.values()]
            .filter((record) => record.status === "open" && record.leaseUntil.getTime() < now.getTime())
            .slice(0, limit)
            .map((record) => record.actionId);
    }

    async countOpen(accountId: string): Promise<number> {
        this.calls.push("countOpen");
        return [...this.actions.values()].filter((record) => record.accountId === accountId && record.status === "open").length;
    }

    async sumOpenHolds(accountId: string): Promise<bigint> {
        this.calls.push("sumOpenHolds");
        return [...this.actions.values()]
            .filter((record) => record.accountId === accountId && record.status === "open")
            .reduce((sum, record) => sum + record.holdMicro - record.releasedMicro, 0n);
    }
}

/** Holds on in-memory stores, the account seeded from `ledger` (micro-credits) on first use. */
export function memoryCreditHolds(ledger: Record<string, bigint>, overrides: Partial<CreditHoldsDeps> = {}) {
    const accounts = new MemoryCreditAccountStore();
    const actions = new MemoryCreditActionStore();
    let n = 0;
    const holds = new CreditHolds({
        accounts,
        actions,
        ledgerBalance: async (accountId) => ledger[accountId] ?? 0n,
        now: () => new Date("2026-12-11T10:00:00Z"),
        newId: () => `action-${++n}`,
        ...overrides,
    });
    return { holds, accounts, actions };
}
