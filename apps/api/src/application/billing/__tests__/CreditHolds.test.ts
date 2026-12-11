/**
 * CreditHolds on in-memory stores (C2 §10.2): the failure paths a real mongod cannot produce on
 * demand. The store's own semantics are tested on mongod (`creditHolds.e2e.test.ts`).
 */
import { describe, expect, it } from "vitest";
import { CreditHolds } from "../CreditHolds";
import { MemoryCreditAccountStore, MemoryCreditActionStore } from "../../../testing/memoryCreditHolds";
import { microCreditsFromEur } from "../../../domain/billing/Money";

const eur = (value: number) => microCreditsFromEur(value) as bigint;
const STEP = eur(0.2);

/** An action store whose `addHold` writes and then loses its reply (a timeout after the write landed). */
class LostReplyActionStore extends MemoryCreditActionStore {
    failNext = false;
    applyBeforeFailing = true;

    override async addHold(actionId: string, amountMicro: bigint, leaseUntil: Date): Promise<boolean> {
        if (!this.failNext) return super.addHold(actionId, amountMicro, leaseUntil);
        this.failNext = false;
        if (this.applyBeforeFailing) await super.addHold(actionId, amountMicro, leaseUntil);
        throw new Error("socket timeout");
    }
}

function holdsOn(actions: MemoryCreditActionStore, clock: { now: Date }) {
    const accounts = new MemoryCreditAccountStore();
    const holds = new CreditHolds({
        accounts,
        actions,
        ledgerBalance: async () => eur(1),
        now: () => clock.now,
        newId: () => "action-1",
        stepMicro: STEP,
        leaseMs: 30_000,
    });
    return { holds, accounts };
}

describe("an ambiguous hold write (review should-fix 1)", () => {
    it("is never released twice: the action is abandoned and the sweeper releases what its document holds", async () => {
        const clock = { now: new Date("2026-12-11T10:00:00Z") };
        const actions = new LostReplyActionStore();
        const { holds, accounts } = holdsOn(actions, clock);
        actions.failNext = true;
        await expect(holds.start({ accountId: "acc-1", feature: "test" })).rejects.toThrow("socket timeout");
        // The step is reserved and on the action: nothing was released yet.
        expect(accounts.accounts.get("acc-1")).toMatchObject({ reservedMicro: STEP });
        expect(actions.actions.get("action-1")).toMatchObject({ status: "open", holdMicro: STEP });

        clock.now = new Date(clock.now.getTime() + 31_000);
        expect(await holds.sweepExpired()).toBe(1);
        expect(accounts.accounts.get("acc-1")).toMatchObject({ reservedMicro: 0n });
    });

    it("a later step of an open action that fails ambiguously stops the action without releasing", async () => {
        const clock = { now: new Date("2026-12-11T10:00:00Z") };
        const actions = new LostReplyActionStore();
        const { holds, accounts } = holdsOn(actions, clock);
        const action = await holds.start({ accountId: "acc-1", feature: "test" });
        actions.failNext = true;
        await expect(action.extend()).rejects.toThrow("socket timeout");
        expect(action.isOpen).toBe(false);
        await action.close();
        expect(accounts.accounts.get("acc-1")).toMatchObject({ reservedMicro: STEP * 2n });
        clock.now = new Date(clock.now.getTime() + 31_000);
        await holds.sweepExpired();
        expect(accounts.accounts.get("acc-1")).toMatchObject({ reservedMicro: 0n });
    });
});
