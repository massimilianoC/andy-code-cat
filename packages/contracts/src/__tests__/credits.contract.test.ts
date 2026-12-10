import { describe, expect, it } from "vitest";
import { ADMIN_GRANT_KINDS, adminGrantCreditsSchema, adminSetSpendModeSchema, CREDIT_MOVEMENT_KINDS, SPEND_MODES } from "../credits";

const grant = {
    movementId: "grant-0001-abcd",
    amount: { unit: "eur", value: "1.00" },
    kind: "promo",
};

describe("credits contracts", () => {
    it("knows the three spend modes and accepts only them", () => {
        expect(SPEND_MODES).toEqual(["unlimited", "prepaid", "blocked"]);
        expect(adminSetSpendModeSchema.parse({ mode: "prepaid" })).toEqual({ mode: "prepaid" });
        expect(() => adminSetSpendModeSchema.parse({ mode: "postpaid" })).toThrow();
        expect(() => adminSetSpendModeSchema.parse({ mode: "prepaid", extra: 1 })).toThrow();
    });

    it("lets a superadmin grant every kind except reversal (reserved to the store connector)", () => {
        expect(CREDIT_MOVEMENT_KINDS).toContain("reversal");
        expect(ADMIN_GRANT_KINDS).not.toContain("reversal");
        expect(() => adminGrantCreditsSchema.parse({ ...grant, kind: "reversal" })).toThrow();
        for (const kind of ADMIN_GRANT_KINDS) expect(adminGrantCreditsSchema.parse({ ...grant, kind }).kind).toBe(kind);
    });

    it("takes amounts as decimal strings, never numbers", () => {
        expect(adminGrantCreditsSchema.parse({ ...grant, amount: { unit: "credits", value: "-12,5" } }).amount.value).toBe("-12,5");
        expect(() => adminGrantCreditsSchema.parse({ ...grant, amount: { unit: "eur", value: 1 } })).toThrow();
        expect(() => adminGrantCreditsSchema.parse({ ...grant, amount: { unit: "eur", value: "1e3" } })).toThrow();
        expect(() => adminGrantCreditsSchema.parse({ ...grant, amount: { unit: "eur", value: "1.1234567" } })).toThrow();
    });

    it("requires an idempotency key of a safe shape", () => {
        expect(() => adminGrantCreditsSchema.parse({ ...grant, movementId: "short" })).toThrow();
        expect(() => adminGrantCreditsSchema.parse({ ...grant, movementId: "has spaces in it" })).toThrow();
        expect(() => adminGrantCreditsSchema.parse({ ...grant, movementId: undefined })).toThrow();
        // The cancel/restore chain keys are reserved (a grant there would block that cancel).
        expect(() => adminGrantCreditsSchema.parse({ ...grant, movementId: "cancel:grant-0001-abcd:1" })).toThrow();
        expect(() => adminGrantCreditsSchema.parse({ ...grant, movementId: "RESTORE:grant-0001-abcd:1" })).toThrow();
        expect(adminGrantCreditsSchema.parse({ ...grant, movementId: "grant-cancel-0001" }).movementId).toBe("grant-cancel-0001");
    });

    it("bounds the optional validity", () => {
        expect(adminGrantCreditsSchema.parse({ ...grant, validityDays: 30 }).validityDays).toBe(30);
        expect(() => adminGrantCreditsSchema.parse({ ...grant, validityDays: 0 })).toThrow();
    });
});
