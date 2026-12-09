import { describe, expect, it } from "vitest";
import { kioskOwnerUpdateSchema, updateKioskSchema } from "../kiosk";

describe("the owner's kiosk update (Kiosk Hub, KIOSK_MODE.md §12.6 K2)", () => {
    it("takes the address away with slug null, which the shared update does not accept", () => {
        expect(kioskOwnerUpdateSchema.parse({ slug: null })).toEqual({ slug: null });
        expect(updateKioskSchema.safeParse({ slug: null }).success).toBe(false);
    });

    it("keeps every rule of the shared update", () => {
        expect(kioskOwnerUpdateSchema.safeParse({ slug: "Fiera" }).success).toBe(false);
        expect(kioskOwnerUpdateSchema.safeParse({ title: "x", unknown: 1 }).success).toBe(false);
        expect(kioskOwnerUpdateSchema.safeParse({}).success).toBe(false);
        expect(kioskOwnerUpdateSchema.safeParse({ itemIds: ["a"] }).success).toBe(false);
        expect(kioskOwnerUpdateSchema.safeParse({ settings: { functions: ["create", "create"] } }).success).toBe(false);
        expect(kioskOwnerUpdateSchema.parse({ slug: "fiera-2026", settings: { view: "arcade" } })).toEqual({ slug: "fiera-2026", settings: { view: "arcade" } });
    });
});
