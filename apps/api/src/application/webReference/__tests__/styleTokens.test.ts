import { describe, expect, it } from "vitest";
import { detectBotWall } from "../../../domain/webReference/botWall";
import {
    cornerStyle,
    deriveStyleTokens,
    deriveToneNotes,
    genericFamily,
    hexToOklab,
    mergeColors,
    oklabDistance,
    primaryFamily,
} from "../styleTokens";
import { extractionFixture } from "./webReferenceFixtures";

describe("colour math", () => {
    it("OKLab: white L=1, black L=0, near colours close, different colours far", () => {
        expect(hexToOklab("#ffffff")!.L).toBeCloseTo(1, 3);
        expect(hexToOklab("#000000")!.L).toBeCloseTo(0, 3);
        expect(oklabDistance(hexToOklab("#2563eb")!, hexToOklab("#2463ea")!)).toBeLessThan(0.01);
        expect(oklabDistance(hexToOklab("#2563eb")!, hexToOklab("#f59e0b")!)).toBeGreaterThan(0.2);
    });

    it("merges near colours into the heaviest real page colour, keeping weight per role", () => {
        const clusters = mergeColors([
            { hex: "#2463ea", role: "link", weight: 5 },
            { hex: "#2563eb", role: "accent", weight: 20 },
            { hex: "#ffffff", role: "background", weight: 100 },
        ]);
        expect(clusters.map((c) => c.hex)).toEqual(["#ffffff", "#2563eb"]);
        expect(clusters[1]!.weight).toBe(25);
        expect(clusters[1]!.byRole.get("link")).toBe(5);
    });

    it("ignores malformed colours instead of guessing", () => {
        expect(mergeColors([{ hex: "blue", role: "text", weight: 10 }, { hex: "#12345", role: "text", weight: 10 }])).toEqual([]);
    });
});

describe("deriveStyleTokens", () => {
    const tokens = deriveStyleTokens(extractionFixture());

    it("palette: background, surface, text and accent from measured colours only", () => {
        expect(tokens.theme).toBe("light");
        expect(tokens.palette.background).toBe("#ffffff");
        expect(tokens.palette.surface).toBe("#f4f4f5");
        expect(tokens.palette.text).toBe("#1f2937");
        expect(tokens.palette.accents[0]).toBe("#2563eb");
        expect(tokens.palette.accents).toContain("#f59e0b");
        const measured = new Set(extractionFixture().colors.map((c) => c.hex));
        for (const colour of tokens.palette.ranked) expect(measured.has(colour.hex)).toBe(true);
        const shares = tokens.palette.ranked.reduce((sum, c) => sum + c.share, 0);
        expect(shares).toBeGreaterThan(0.99);
        expect(shares).toBeLessThan(1.01);
    });

    it("dark theme when the dominant background is dark", () => {
        const dark = deriveStyleTokens(extractionFixture({ colors: [{ hex: "#0b0b0f", role: "background", weight: 100 }, { hex: "#fafafa", role: "text", weight: 10 }] }));
        expect(dark.theme).toBe("dark");
        expect(dark.palette.accents).toEqual([]);
    });

    it("a monochrome site gets its button colour as accent", () => {
        const mono = deriveStyleTokens(extractionFixture({ colors: [{ hex: "#ffffff", role: "background", weight: 100 }, { hex: "#111111", role: "text", weight: 10 }, { hex: "#000000", role: "accent", weight: 5 }] }));
        expect(mono.palette.accents).toEqual(["#000000"]);
    });

    it("typography: families, generic classes, pairing and scale", () => {
        expect(tokens.typography.heading).toEqual({ family: "Playfair Display", generic: "serif", weight: 700 });
        expect(tokens.typography.body).toEqual({ family: "Inter", generic: "sans-serif", sizePx: 17, lineHeight: 1.6 });
        expect(tokens.typography.pairing).toBe("serif headings + sans-serif body");
        expect(tokens.typography.scale).toEqual({ h1: 56, h2: 40, h3: null, body: 17 });
        expect(tokens.typography.button).toMatchObject({ textTransform: "uppercase", weight: 600 });
    });

    it("shape, spacing and CSS tokens", () => {
        expect(tokens.shape.radiusPx).toEqual([0, 8, 12]);
        expect(tokens.shape.buttonRadiusPx).toBe(999);
        expect(tokens.shape.elevation).toBe("subtle");
        expect(tokens.spacing).toEqual({ sectionPaddingPx: 108, gapsPx: [24, 32], density: "airy" });
        expect(tokens.cssVariables.map((v) => v.name)).toEqual(["--color-primary", "--radius"]); // no Tailwind internals, no url()
    });

    it("corner styles", () => {
        expect(cornerStyle([])).toBe("sharp");
        expect(cornerStyle([{ px: 0, count: 9 }, { px: 4, count: 1 }])).toBe("sharp");
        expect(cornerStyle([{ px: 6, count: 9 }])).toBe("soft");
        expect(cornerStyle([{ px: 24, count: 9 }])).toBe("rounded");
        expect(cornerStyle([{ px: 999, count: 9 }])).toBe("pill");
        expect(cornerStyle([{ px: 0, count: 4 }, { px: 6, count: 3 }, { px: 999, count: 3 }])).toBe("mixed");
    });

    it("font families", () => {
        expect(primaryFamily("'Open Sans', Arial, sans-serif")).toBe("Open Sans");
        expect(genericFamily("Merriweather")).toBe("serif");
        expect(genericFamily("\"JetBrains Mono\"")).toBe("monospace");
        expect(genericFamily("Foo, ui-serif")).toBe("serif");
        expect(genericFamily("Unknown Grotesk")).toBe("sans-serif");
    });
});

describe("deriveToneNotes", () => {
    it("reads language, address, exclamations deterministically", () => {
        const tone = deriveToneNotes(extractionFixture());
        expect(tone).toMatchObject({ lang: "it", address: "both", exclamations: "few", emoji: false, uppercaseHeadings: false });
        expect(tone.averageSentenceWords).toBeGreaterThan(3);
    });

    it("impersonal text, no sample", () => {
        const tone = deriveToneNotes(extractionFixture({ textSample: "", meta: { ...extractionFixture().meta, lang: "" } }));
        expect(tone).toMatchObject({ lang: "unknown", address: "impersonal", exclamations: "none", averageSentenceWords: null });
    });
});

describe("detectBotWall", () => {
    it.each([
        [{ status: 503, headers: {}, html: "<html><head><title>Just a moment...</title></head>" }, /Cloudflare/],
        [{ status: 403, headers: { "cf-mitigated": "challenge" }, html: "" }, /Cloudflare/],
        [{ status: 200, headers: {}, html: "<script src=\"/cdn-cgi/challenge-platform/h/b/orchestrate\"></script>" }, /Cloudflare/],
        [{ status: 403, headers: {}, html: "<script src=\"https://geo.captcha-delivery.com/captcha/\"></script>" }, /DataDome/],
        [{ status: 403, headers: {}, html: "<div class=\"g-recaptcha\"></div>" }, /captcha/],
        [{ status: 200, headers: {}, html: "<iframe src=\"https://hcaptcha.com/x\"></iframe>", visibleTextLength: 40 }, /captcha/],
    ])("detects a wall %#", (evidence, reason) => {
        expect(detectBotWall(evidence)).toMatch(reason);
    });

    it("a captcha on a normal page (a contact form) is not a wall", () => {
        expect(detectBotWall({ status: 200, headers: {}, html: "<form><div class=\"g-recaptcha\"></div></form>", visibleTextLength: 5000 })).toBeNull();
        expect(detectBotWall({ status: 200, headers: { server: "cloudflare" }, html: "<title>Studio</title>" })).toBeNull();
    });
});
