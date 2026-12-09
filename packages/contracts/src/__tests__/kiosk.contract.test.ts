import { describe, expect, it } from "vitest";
import {
    ARCADE_KIOSK_SETTINGS,
    DEFAULT_KIOSK_SETTINGS,
    KIOSK_FUNCTIONS,
    KIOSK_MAX_ITEMS,
    kioskSettingsOf,
    kioskSettingsSchema,
    addKioskEditorSchema,
    createKioskSchema,
    kioskPath,
    kioskScoreSubmitSchema,
    kioskSlugSchema,
    updateKioskSchema,
} from "../kiosk";
import { customSlugSchema, RESERVED_ROOT_SEGMENTS } from "../publish";

const id = (n: number) => n.toString(16).padStart(24, "0");

describe("kiosk contract", () => {
    it("may be named arcade (the app's kiosk entry), which stays reserved for sites", () => {
        expect(kioskSlugSchema.safeParse("arcade").success).toBe(true);
        expect(customSlugSchema.safeParse("arcade").success).toBe(false);
    });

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

describe("kiosk settings (KIOSK_MODE.md §12)", () => {
    it("reads a kiosk stored before settings existed as the defaults", () => {
        expect(kioskSettingsOf(undefined)).toEqual(DEFAULT_KIOSK_SETTINGS);
        expect(kioskSettingsOf(undefined, ARCADE_KIOSK_SETTINGS).functions).toEqual([...KIOSK_FUNCTIONS]);
    });

    it("keeps each valid stored field and drops the invalid or unknown ones", () => {
        const settings = kioskSettingsOf({ view: "arcade", functions: ["create", "nope"], legacy: 1, createLabel: "Crea il tuo gioco" });
        expect(settings.view).toBe("arcade");
        expect(settings.functions).toEqual(DEFAULT_KIOSK_SETTINGS.functions);
        expect(settings.createLabel).toBe("Crea il tuo gioco");
        expect(settings).not.toHaveProperty("legacy");
    });

    it("accepts a settings patch on update and refuses more than six reels on", () => {
        expect(updateKioskSchema.safeParse({ settings: { view: "arcade", access: "guests" } }).success).toBe(true);
        expect(updateKioskSchema.safeParse({ settings: { functions: ["create", "create"] } }).success).toBe(false);
        const wheel = (key: string) => ({ key, label: { it: key, en: key }, role: "content", options: [{ id: "a", label: { it: "a", en: "a" }, prompt: "a" }] });
        const generator = (n: number) => ({ id: "g", version: 1, kind: "site", wheels: Array.from({ length: n }, (_, i) => wheel(`w${i}`)), template: { lines: ["{w0}"], surpriseLine: "" } });
        expect(kioskSettingsSchema.shape.generator.safeParse(generator(6)).success).toBe(true);
        expect(kioskSettingsSchema.shape.generator.safeParse(generator(7)).success).toBe(false);
    });
});
