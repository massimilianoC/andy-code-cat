import { describe, expect, it, vi } from "vitest";
import { SpendGate, SpendRefusedError } from "../SpendGate";
import { microCredits } from "../../../domain/billing/Money";
import type { SpendMode } from "../../../domain/billing/SpendMode";

function gate(mode: SpendMode | Error, balance: bigint | Error = 0n) {
    const modes = { effective: vi.fn(async () => { if (mode instanceof Error) throw mode; return mode; }) };
    const readBalance = vi.fn(async () => { if (balance instanceof Error) throw balance; return microCredits(balance); });
    return { gate: new SpendGate({ modes, balance: readBalance }), readBalance };
}

describe("spend gate", () => {
    it("admits an unlimited account without reading any balance", async () => {
        const { gate: g, readBalance } = gate("unlimited");
        expect(await g.admit("acc")).toEqual({ admitted: true, prepaid: false });
        expect(readBalance).not.toHaveBeenCalled();
    });

    it("admits a prepaid account with credit, as prepaid", async () => {
        expect(await gate("prepaid", 1n).gate.admit("acc")).toEqual({ admitted: true, prepaid: true });
    });

    it("refuses a prepaid account whose balance is zero or below", async () => {
        expect(await gate("prepaid", 0n).gate.admit("acc")).toEqual({ admitted: false, reason: "rejected_balance" });
        expect(await gate("prepaid", -5n).gate.admit("acc")).toEqual({ admitted: false, reason: "rejected_balance" });
    });

    it("refuses a blocked account whatever its balance, without reading it", async () => {
        const { gate: g, readBalance } = gate("blocked", 1_000_000_000n);
        expect(await g.admit("acc")).toEqual({ admitted: false, reason: "rejected_blocked" });
        expect(readBalance).not.toHaveBeenCalled();
    });

    it("fails closed when the mode or the balance cannot be read", async () => {
        expect(await gate(new Error("down")).gate.admit("acc")).toEqual({ admitted: false, reason: "rejected_check_failed" });
        expect(await gate("prepaid", new Error("down")).gate.admit("acc")).toEqual({ admitted: false, reason: "rejected_check_failed" });
    });

    it("refuses a prepaid call when the balance read hangs past its deadline (no last-known balance)", async () => {
        const modes = { effective: vi.fn(async () => "prepaid" as const) };
        const balance = vi.fn(() => new Promise<never>(() => undefined));
        const started = Date.now();
        const admission = await new SpendGate({ modes, balance, balanceDeadlineMs: 20 }).admit("acc");
        expect(admission).toEqual({ admitted: false, reason: "rejected_check_failed" });
        expect(Date.now() - started).toBeLessThan(1_000);
    });

    it("turns a refusal into the codes and Italian messages the clients show", () => {
        const balance = new SpendRefusedError("rejected_balance");
        expect([balance.statusCode, balance.code]).toEqual([402, "CREDIT_EXHAUSTED"]);
        expect(balance.userMessage).toContain("Crediti di servizio esauriti");
        const blocked = new SpendRefusedError("rejected_blocked");
        expect([blocked.statusCode, blocked.code]).toEqual([403, "SPEND_BLOCKED"]);
        const failed = new SpendRefusedError("rejected_check_failed");
        expect([failed.statusCode, failed.code]).toEqual([503, "SPEND_CHECK_FAILED"]);
    });
});
