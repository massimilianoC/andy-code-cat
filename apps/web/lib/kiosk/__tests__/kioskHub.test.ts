import { describe, expect, it } from "vitest";
import { ARCADE_KIOSK_SETTINGS, DEFAULT_KIOSK_SETTINGS, KIOSK_CARD_FIELDS, type KioskDto } from "@andy-code-cat/contracts";
import {
    arcadeMenuEntries, kioskGeneratorChoices, kioskHubHref, kioskLaunchHref, kioskReach, kioskShelfIds, moveItemDown, parseKioskHubTarget, pendingProjects, toggleInOrder,
} from "../kioskHub";

const kiosk = (id: string, patch: Partial<KioskDto> = {}): KioskDto => ({
    id, slug: id, isDefault: false, settings: DEFAULT_KIOSK_SETTINGS, title: id, status: "active", skin: "console", brand: "owner",
    itemIds: [], pendingItemIds: [], guideProjectId: null, path: `/k/${id}`, publicUrl: null, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    ...patch,
});

describe("Arcade ▾ menu", () => {
    it("lists Arcade, then the five most recently updated other kiosks", () => {
        const arcade = kiosk("arcade", { isDefault: true, slug: null, path: null, updatedAt: "2026-12-09T00:00:00.000Z" });
        const others = ["a", "b", "c", "d", "e", "f"].map((id, i) => kiosk(id, { updatedAt: `2026-12-0${i + 1}T00:00:00.000Z` }));
        const entries = arcadeMenuEntries([others[2]!, arcade, ...others.filter((_, i) => i !== 2)]);
        expect(entries.arcade?.id).toBe("arcade");
        expect(entries.recent.map((k) => k.id)).toEqual(["f", "e", "d", "c", "b"]);
        expect(arcadeMenuEntries([others[0]!]).arcade).toBeNull();
    });

    it("starts Arcade at /arcade, another kiosk at its address, never a paused one or one without address", () => {
        expect(kioskLaunchHref({ isDefault: true, status: "paused", path: null })).toBe("/arcade");
        expect(kioskLaunchHref({ isDefault: false, status: "active", path: "/k/fiera" })).toBe("/k/fiera");
        expect(kioskLaunchHref({ isDefault: false, status: "paused", path: "/k/fiera" })).toBeNull();
        expect(kioskLaunchHref({ isDefault: false, status: "active", path: null })).toBeNull();
    });

    it("links to the dashboard's Kiosk tab, a kiosk's Hub or the create dialog, and reads it back", () => {
        expect(kioskHubHref(null)).toBe("/dashboard?tab=kiosks");
        expect(kioskHubHref({ create: true })).toBe("/dashboard?tab=kiosks&kiosk=new");
        const id = "a".repeat(24);
        expect(parseKioskHubTarget(new URL(`https://x${kioskHubHref({ kioskId: id })}`).search)).toEqual({ kioskId: id });
        expect(parseKioskHubTarget("?kiosk=new")).toEqual({ create: true });
        expect(parseKioskHubTarget("?kiosk=../admin")).toBeNull();
        expect(parseKioskHubTarget("?tab=kiosks")).toBeNull();
    });
});

describe("Kiosk Hub", () => {
    const projects = [
        { id: "g1", presetId: "videogame" }, { id: "s1", presetId: "website" }, { id: "g2", presetId: "videogame" },
    ];

    it("reads the shelf by hand or as every game of the owner", () => {
        expect(kioskShelfIds(kiosk("k", { itemIds: ["s1", "g1"] }), projects)).toEqual(["s1", "g1"]);
        expect(kioskShelfIds(kiosk("k", { itemIds: ["s1"], settings: ARCADE_KIOSK_SETTINGS }), projects)).toEqual(["g1", "g2"]);
    });

    it("never lists a guest creation waiting for approval on the automatic shelf", () => {
        expect(kioskShelfIds(kiosk("k", { settings: ARCADE_KIOSK_SETTINGS, pendingItemIds: ["g2"] }), projects)).toEqual(["g1"]);
    });

    it("says Online only for an active kiosk with an address; without one it is the owner's own", () => {
        expect(kioskReach({ status: "active", path: "/k/fiera" })).toBe("online");
        expect(kioskReach({ status: "active", path: null })).toBe("personal");
        expect(kioskReach({ status: "paused", path: "/k/fiera" })).toBe("paused");
        expect(kioskReach({ status: "paused", path: null })).toBe("paused");
    });

    it("offers Arcade (the default kiosk) only game generators, any other kiosk the whole library", () => {
        const library = [{ category: "games", generator: { kind: "arcade" } }, { category: "sites", generator: { kind: "site" } }, { category: "slides", generator: { kind: "slides" } }];
        expect(kioskGeneratorChoices({ isDefault: true }, library).map((entry) => entry.category)).toEqual(["games"]);
        expect(kioskGeneratorChoices({ isDefault: false }, library).map((entry) => entry.category)).toEqual(["games", "sites", "slides"]);
    });

    it("toggles a card field or a function keeping the canonical order", () => {
        expect(toggleInOrder(["tags", "description"], "record", KIOSK_CARD_FIELDS)).toEqual(["description", "tags", "record"]);
        expect(toggleInOrder(["description", "tags"], "description", KIOSK_CARD_FIELDS)).toEqual(["tags"]);
    });

    it("moves an item down, and leaves the last one where it is", () => {
        expect(moveItemDown(["a", "b", "c"], 0)).toEqual(["b", "a", "c"]);
        expect(moveItemDown(["a", "b"], 1)).toEqual(["a", "b"]);
    });

    it("joins the approval queue with the owner's projects; a gone one has none", () => {
        expect(pendingProjects(kiosk("k", { pendingItemIds: ["g2", "zz"] }), projects)).toEqual([
            { id: "g2", project: projects[2] }, { id: "zz", project: null },
        ]);
    });
});
