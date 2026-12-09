import { describe, expect, it } from "vitest";
import {
    KIOSK_MAX_ITEMS,
    addKioskEditorSchema,
    createKioskSchema,
    kioskPath,
    kioskScoreSubmitSchema,
    kioskSlugSchema,
    updateKioskSchema,
} from "../kiosk";
import { RESERVED_ROOT_SEGMENTS } from "../publish";

const id = (n: number) => n.toString(16).padStart(24, "0");

describe("kiosk contract", () => {
    it("lives at /k/{slug}, a segment reserved from site slugs", () => {
        expect(kioskPath("fiera-2026")).toBe("/k/fiera-2026");
        expect(RESERVED_ROOT_SEGMENTS).toContain("k");
        expect(kioskSlugSchema.safeParse("k").success).toBe(false);
    });

    it("takes the same slugs as published sites", () => {
        expect(kioskSlugSchema.safeParse("fiera-2026").success).toBe(true);
        for (const slug of ["Fiera", "-x", "x-", "admin", "deadbeef", "a"]) {
            expect(kioskSlugSchema.safeParse(slug).success, slug).toBe(false);
        }
        expect(createKioskSchema.safeParse({ slug: "fiera-2026", title: "  Fiera  " }).data?.title).toBe("Fiera");
    });

    it("bounds the shelf: project ids only, unique, at most KIOSK_MAX_ITEMS", () => {
        expect(updateKioskSchema.safeParse({ itemIds: [id(1), id(2)] }).success).toBe(true);
        expect(updateKioskSchema.safeParse({ itemIds: [id(1), id(1)] }).success).toBe(false);
        expect(updateKioskSchema.safeParse({ itemIds: ["../x"] }).success).toBe(false);
        expect(updateKioskSchema.safeParse({ itemIds: Array.from({ length: KIOSK_MAX_ITEMS + 1 }, (_, n) => id(n)) }).success).toBe(false);
        expect(updateKioskSchema.safeParse({ guideProjectId: null }).success).toBe(true);
        expect(updateKioskSchema.safeParse({}).success).toBe(false);
        expect(updateKioskSchema.safeParse({ ownerUserId: id(1) }).success).toBe(false);
    });

    it("adds editors by normalized e-mail with bounded monthly counts", () => {
        expect(addKioskEditorSchema.parse({ email: " Ana@Example.test ", monthlyCreations: 5, monthlyImprovements: 0 }).email).toBe("ana@example.test");
        expect(addKioskEditorSchema.safeParse({ email: "x", monthlyCreations: 1, monthlyImprovements: 1 }).success).toBe(false);
        expect(addKioskEditorSchema.safeParse({ email: "a@b.test", monthlyCreations: 101, monthlyImprovements: 1 }).success).toBe(false);
        expect(addKioskEditorSchema.safeParse({ email: "a@b.test", monthlyCreations: -1, monthlyImprovements: 1 }).success).toBe(false);
    });

    it("accepts a guest score with a plain name and a non-negative integer, on the default board", () => {
        expect(kioskScoreSubmitSchema.parse({ player: "ANA", score: 10 })).toEqual({ boardId: "default", player: "ANA", score: 10 });
        for (const body of [{ player: "<script>", score: 1 }, { player: "ANA", score: -1 }, { player: "ANA", score: 1.5 }, { player: "ANA", score: 1, extra: 1 }]) {
            expect(kioskScoreSubmitSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
        }
    });
});
