import { describe, expect, it, vi } from "vitest";
import { AccountCredits } from "../AccountCredits";
import { SpendModes } from "../SpendModes";
import { Wallet } from "../Wallet";
import { microCredits } from "../../../domain/billing/Money";
import type { CreditMovement } from "../../../domain/billing/CreditMovement";
import type { SpendMode } from "../../../domain/billing/SpendMode";

const NOW = new Date("2026-12-10T10:00:00Z");

function setup(options: { mode?: SpendMode; forcePrepaid?: boolean; chargedMicro?: bigint } = {}) {
    const stored = new Map<string, SpendMode>(options.mode ? [["acc", options.mode]] : []);
    const rows: CreditMovement[] = [];
    const modes = new SpendModes({
        repository: {
            get: async (id) => stored.get(id) ?? null,
            set: async (id, mode) => { stored.set(id, mode); },
            deleteByAccount: async (id) => { stored.delete(id); },
        },
        forcePrepaid: options.forcePrepaid ?? false,
        clock: () => 0,
    });
    const wallet = new Wallet({
        movements: {
            async append(movement) {
                const existing = rows.find((row) => row.movementId === movement.movementId);
                if (existing) return { movement: existing, created: false };
                rows.push(movement);
                return { movement, created: true };
            },
            async listByAccount(id) { return rows.filter((row) => row.accountId === id).reverse(); },
            async sumByAccount(id) { return microCredits(rows.filter((row) => row.accountId === id).reduce((sum, row) => sum + row.amountMicroCredits, 0n)); },
            async anonymizeAccount() { return 0; },
        },
        ledger: { sumChargedCreditsMicro: vi.fn(async () => microCredits(options.chargedMicro ?? 0n)) },
        now: () => NOW,
        paidCreditValidityYears: 100,
    });
    const audit = vi.fn(async () => undefined);
    const users = { findById: vi.fn(async (id: string) => (id === "acc" ? { id: "acc" } as never : null)) };
    return { credits: new AccountCredits({ users, modes, wallet, audit }), audit, rows, stored, wallet };
}

const GRANT = { movementId: "grant-0001", amount: { unit: "eur" as const, value: "1" }, kind: "promo" as const, note: "Demo" };

describe("account credits", () => {
    it("shows an account without a record as unlimited", async () => {
        const { credits } = setup();
        expect(await credits.adminView("acc")).toMatchObject({ storedMode: null, effectiveMode: "unlimited", forcePrepaid: false, balanceMicroCredits: "0", movements: [] });
    });

    it("refuses an unknown account id (resolved against the users)", async () => {
        const { credits } = setup();
        await expect(credits.adminView("ghost")).rejects.toMatchObject({ statusCode: 404 });
        await expect(credits.adminSetMode("ghost", "blocked", "admin")).rejects.toMatchObject({ statusCode: 404 });
        await expect(credits.adminGrant("ghost", GRANT, "admin")).rejects.toMatchObject({ statusCode: 404 });
    });

    it("sets the mode with an audit entry naming before and after", async () => {
        const { credits, audit } = setup();
        const view = await credits.adminSetMode("acc", "prepaid", "admin");
        expect(view.effectiveMode).toBe("prepaid");
        expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "admin_set_spend_mode", targetUserId: "acc", actorUserId: "admin", metadata: { from: "installation default (no record)", to: "prepaid" } }));
        expect(view).toMatchObject({ storedMode: "prepaid", modeSource: "account", installationDefaultMode: "unlimited", installationDefaultSource: "builtin" });
    });

    it("grants 1 € as 100 credits with one audit entry; the same key again changes nothing", async () => {
        const { credits, audit, rows } = setup({ mode: "prepaid" });
        const first = await credits.adminGrant("acc", GRANT, "admin");
        const again = await credits.adminGrant("acc", GRANT, "admin");
        expect(first).toMatchObject({ created: true, balanceMicroCredits: "100000000", movement: { kind: "promo", amountMicroCredits: "100000000", note: "Demo" } });
        expect(again.created).toBe(false);
        expect(rows).toHaveLength(1);
        expect(audit).toHaveBeenCalledTimes(1);
    });

    it("refuses euro with more than two decimals", async () => {
        const { credits } = setup();
        await expect(credits.adminGrant("acc", { ...GRANT, amount: { unit: "eur", value: "1.005" } }, "admin")).rejects.toMatchObject({ code: "CREDIT_AMOUNT_INVALID", statusCode: 400 });
    });

    it("a lost audit entry does not undo the grant", async () => {
        const { credits, audit, rows } = setup();
        audit.mockRejectedValueOnce(new Error("audit down"));
        await expect(credits.adminGrant("acc", GRANT, "admin")).resolves.toMatchObject({ created: true });
        expect(rows).toHaveLength(1);
    });

    describe("the customer's own view", () => {
        it("an unlimited account sees only its mode (what it saw before)", async () => {
            const { credits } = setup();
            expect(await credits.myCredits("acc")).toEqual({ mode: "unlimited" });
        });

        it("a prepaid account sees its balance and movements, never the admin note", async () => {
            const { credits } = setup({ mode: "prepaid", chargedMicro: 25_000_000n });
            await credits.adminGrant("acc", GRANT, "admin");
            const mine = await credits.myCredits("acc");
            expect(mine.mode).toBe("prepaid");
            expect(mine.balanceMicroCredits).toBe("75000000");
            expect(mine.movements).toHaveLength(1);
            expect(mine.movements![0]).not.toHaveProperty("note");
            expect(mine.movements![0]).not.toHaveProperty("createdByUserId");
        });

        it("the kill switch shows an unlimited account as prepaid", async () => {
            const { credits } = setup({ forcePrepaid: true });
            expect(await credits.myCredits("acc")).toMatchObject({ mode: "prepaid", balanceMicroCredits: "0" });
        });
    });
});
