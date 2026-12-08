import { describe, expect, it } from "vitest";
import { paletteColors } from "../ReadPublicKiosk";
import { publishedFrameAncestors } from "../../publish/publishedFraming";
import { kioskUsageMonth, kioskUsageOf } from "../../../domain/entities/Kiosk";

describe("publishedFrameAncestors", () => {
    it("lists 'self' and the app origins from CORS_ORIGIN, deduplicated, paths dropped", () => {
        expect(publishedFrameAncestors("https://app.example.test, https://app.example.test/x ,http://localhost:3000"))
            .toBe("'self' https://app.example.test http://localhost:3000");
    });

    it("never yields * and ignores what is not an http(s) origin", () => {
        expect(publishedFrameAncestors("*")).toBe("'self'");
        expect(publishedFrameAncestors(undefined)).toBe("'self'");
        expect(publishedFrameAncestors("javascript:alert(1), not a url, ftp://x.test")).toBe("'self'");
    });

    it("outside production, with no app origin, lets the local app frame published pages", () => {
        expect(publishedFrameAncestors("*", "development")).toBe("'self' http://localhost:* http://127.0.0.1:*");
        expect(publishedFrameAncestors("*", "production")).toBe("'self'");
        expect(publishedFrameAncestors("https://app.example.test", "development")).toBe("'self' https://app.example.test");
    });
});

describe("paletteColors", () => {
    it("keeps hex colours in order, lowercased, unique, at most five", () => {
        expect(paletteColors("#FF00AA, #ff00aa, #123 and #12345678 #a1b2c3 #000 #111 #222 #333")).toEqual(["#ff00aa", "#123", "#a1b2c3", "#000", "#111"]);
        expect(paletteColors("red; url(x)")).toEqual([]);
        expect(paletteColors(undefined)).toEqual([]);
    });
});

describe("kiosk usage month", () => {
    it("counts per UTC month and starts a new month at zero", () => {
        expect(kioskUsageMonth(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12");
        const grant = {
            ownerUserId: "o", editorUserId: "e", monthlyCreations: 3, monthlyImprovements: 1,
            usage: { month: "2026-11", creations: 3, improvements: 1 }, createdAt: new Date(), updatedAt: new Date(),
        };
        expect(kioskUsageOf(grant, "2026-11")).toEqual({ creations: 3, improvements: 1 });
        expect(kioskUsageOf(grant, "2026-12")).toEqual({ creations: 0, improvements: 0 });
    });
});
