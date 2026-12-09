import { describe, expect, it } from "vitest";
import {
    ARCADE_KIOSK_SETTINGS, DEFAULT_KIOSK_SETTINGS, DEFAULT_KIOSK_TOTEM, kioskManifestPath, kioskOwnerUpdateSchema, kioskPath, kioskSettingsOf,
    kioskSettingsSchema, kioskTotemSchema,
} from "../kiosk";
import { isPublicSiteSlug } from "../publish";

describe("totem mode settings (KIOSK_MODE.md §6 step B)", () => {
    it("is off by default, with 60 s to the attract screen, 3 min to the reset and the wake lock on", () => {
        expect(DEFAULT_KIOSK_TOTEM).toEqual({ enabled: false, attractAfterSec: 60, resetAfterMin: 3, wakeLock: true });
        expect(DEFAULT_KIOSK_SETTINGS.totem).toEqual(DEFAULT_KIOSK_TOTEM);
        expect(ARCADE_KIOSK_SETTINGS.totem.enabled).toBe(false);
        expect(kioskSettingsSchema.parse(DEFAULT_KIOSK_SETTINGS)).toEqual(DEFAULT_KIOSK_SETTINGS);
    });

    it("reads a kiosk stored before totem mode, or with a broken value, as off", () => {
        const { totem: _dropped, ...older } = DEFAULT_KIOSK_SETTINGS;
        expect(kioskSettingsOf(older).totem).toEqual(DEFAULT_KIOSK_TOTEM);
        expect(kioskSettingsOf({ ...older, totem: { enabled: true } }).totem).toEqual(DEFAULT_KIOSK_TOTEM);
        expect(kioskSettingsOf({ ...older, totem: "on" }).totem.enabled).toBe(false);
        const stored = { enabled: true, attractAfterSec: 30, resetAfterMin: 5, wakeLock: false };
        expect(kioskSettingsOf({ ...older, totem: stored }).totem).toEqual(stored);
    });

    it("bounds the timings and refuses unknown fields", () => {
        const ok = { enabled: true, attractAfterSec: 15, resetAfterMin: 1, wakeLock: true };
        expect(kioskTotemSchema.safeParse(ok).success).toBe(true);
        expect(kioskTotemSchema.safeParse({ ...ok, attractAfterSec: 14 }).success).toBe(false);
        expect(kioskTotemSchema.safeParse({ ...ok, attractAfterSec: 601 }).success).toBe(false);
        expect(kioskTotemSchema.safeParse({ ...ok, attractAfterSec: 20.5 }).success).toBe(false);
        expect(kioskTotemSchema.safeParse({ ...ok, resetAfterMin: 0 }).success).toBe(false);
        expect(kioskTotemSchema.safeParse({ ...ok, resetAfterMin: 31 }).success).toBe(false);
        expect(kioskTotemSchema.safeParse({ ...ok, url: "https://x" }).success).toBe(false);
    });

    it("is patched by the owner as a whole object", () => {
        const totem = { enabled: true, attractAfterSec: 90, resetAfterMin: 2, wakeLock: true };
        expect(kioskOwnerUpdateSchema.parse({ settings: { totem } })).toEqual({ settings: { totem } });
        expect(kioskOwnerUpdateSchema.safeParse({ settings: { totem: { enabled: true } } }).success).toBe(false);
    });
});

describe("kiosk addresses", () => {
    it("keeps the app path and puts the manifest beside it", () => {
        expect(kioskPath("fiera-2026")).toBe("/k/fiera-2026");
        expect(kioskManifestPath("fiera-2026")).toBe("/k/fiera-2026/manifest.webmanifest");
    });

    it("never lets a reserved or publishId-shaped name be a slug, hence a third-level label", () => {
        for (const reserved of ["k", "v1", "p", "www", "api", "app", "mail", "arcade", "deadbeef"]) expect(isPublicSiteSlug(reserved)).toBe(false);
        expect(isPublicSiteSlug("fiera-2026")).toBe(true);
    });
});
