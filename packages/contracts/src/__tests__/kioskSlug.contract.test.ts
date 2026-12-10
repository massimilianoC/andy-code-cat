import { describe, expect, it } from "vitest";
import { customSlugSchema, isKioskSlug, isPublicSiteSlug, KIOSK_ALLOWED_RESERVED, kioskSlugFormatSchema, SLUG_BLACKLIST } from "../publish";

describe("kiosk slug rule vs site slug rule", () => {
    it("arcade is a kiosk slug, never a site slug", () => {
        expect(isKioskSlug("arcade")).toBe(true);
        expect(kioskSlugFormatSchema.safeParse("arcade").success).toBe(true);
        expect(isPublicSiteSlug("arcade")).toBe(false);
        expect(customSlugSchema.safeParse("arcade").success).toBe(false);
    });

    it("for every reserved name, the predicate and the schema agree; only the released names pass", () => {
        for (const name of SLUG_BLACKLIST) {
            const released = KIOSK_ALLOWED_RESERVED.includes(name);
            const shaped = /^[a-z0-9][a-z0-9-]{0,28}[a-z0-9]$/.test(name);
            expect(isKioskSlug(name), name).toBe(released && shaped);
            expect(kioskSlugFormatSchema.safeParse(name).success, name).toBe(isKioskSlug(name));
        }
    });

    it("an ordinary slug is both; a publishId shape is neither", () => {
        expect(isKioskSlug("fiera")).toBe(true);
        expect(isPublicSiteSlug("fiera")).toBe(true);
        expect(isKioskSlug("ab12cd34")).toBe(false);
        expect(isKioskSlug("Fiera")).toBe(false);
    });
});
