import { describe, expect, it } from "vitest";
import type { WebReferenceSummaryDto } from "@andy-code-cat/contracts";
import { fontsOf, isDrawableHex, isReadable, rereadErrorKey, sourceKey, swatchesOf, variablesOf } from "../webReferenceCardModel";

function summary(overrides: Partial<WebReferenceSummaryDto> = {}): WebReferenceSummaryDto {
    return {
        status: "ready", reason: null, readAt: "2026-12-08T10:00:00.000Z", tokenSource: "static", theme: "light",
        palette: { background: "#FFFBF5", text: "#1c1917", accents: ["#b45309", "#1c1917", "#be185d", "#0f766e"] },
        fonts: { heading: "Playfair Display", body: "Inter" }, corners: "rounded", density: "airy",
        cssVariables: [{ name: "--color-primary", value: "#b45309" }, { name: "--font-main", value: "Inter, system-ui, sans-serif, Helvetica Neue" }, { name: "--radius", value: "10px" }, { name: "--gap", value: "8px" }],
        hasScreenshot: false,
        ...overrides,
    };
}

describe("web reference card model", () => {
    it("swatches: background, text, up to three accents, lower-case, no repeats", () => {
        expect(swatchesOf(summary())).toEqual([
            { role: "background", hex: "#fffbf5" },
            { role: "text", hex: "#1c1917" },
            { role: "accent", hex: "#b45309" },
            { role: "accent", hex: "#be185d" },
        ]);
    });

    it("never draws a value that is not a plain hex colour", () => {
        expect(swatchesOf(summary({ palette: { background: "url(javascript:alert(1))", text: "#12345", accents: ["red", "#00ff00"] } })))
            .toEqual([{ role: "accent", hex: "#00ff00" }]);
        expect(isDrawableHex("#abcdef")).toBe(true);
        expect(isDrawableHex("#abc")).toBe(false);
        expect(swatchesOf(summary({ palette: null }))).toEqual([]);
    });

    it("fonts: one entry when heading and body are the same family", () => {
        expect(fontsOf(summary())).toEqual({ heading: "Playfair Display", body: "Inter", same: false });
        expect(fontsOf(summary({ fonts: { heading: "Inter", body: "inter" } }))).toEqual({ heading: "Inter", body: null, same: true });
        expect(fontsOf(summary({ fonts: { heading: null, body: null } }))).toBeNull();
    });

    it("says where the tokens come from", () => {
        expect(sourceKey(summary())).toBe("webReference.card.source.static");
        expect(sourceKey(summary({ tokenSource: "rendered" }))).toBe("webReference.card.source.rendered");
        expect(sourceKey(summary({ tokenSource: null }))).toBeNull();
    });

    it("variables: a few, long values shortened", () => {
        const shown = variablesOf(summary());
        expect(shown).toHaveLength(3);
        expect(shown[1]!.value).toBe("Inter, system-ui, sans-seri…");
        expect(shown[1]!.value.length).toBe(28);
    });

    it("readable only when ready with tokens; Rileggi errors by status", () => {
        expect(isReadable(summary())).toBe(true);
        expect(isReadable(summary({ status: "unreadable", tokenSource: null }))).toBe(false);
        expect(rereadErrorKey(429)).toBe("webReference.card.rereadLimit");
        expect(rereadErrorKey(500)).toBe("webReference.card.rereadFailed");
        expect(rereadErrorKey(undefined)).toBe("webReference.card.rereadFailed");
    });
});
