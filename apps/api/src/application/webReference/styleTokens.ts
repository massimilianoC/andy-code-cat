/**
 * Deterministic style tokens from a page measurement (STYLE_FROM_URL.md §3 step 4). No LLM.
 *
 * Colours always come from the DOM (computed styles, converted to sRGB in the page): they are merged
 * by perceptual distance in OKLab and ranked by painted area. Nothing here guesses a colour.
 */
import type {
    ColorRole,
    ColorSample,
    FontSample,
    PageExtraction,
    PaletteColor,
    StyleTokens,
    ToneNotes,
} from "../../domain/webReference/WebReference";
import { oneOf, safeCssValue, safeCssVariableName, safeFontFamily, safeLang } from "../../domain/webReference/safeText";

// ---------------------------------------------------------------------------------------------
// Colour math
// ---------------------------------------------------------------------------------------------

export interface Oklab { L: number; a: number; b: number }

export function parseHex(hex: string): [number, number, number] | null {
    const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!match) return null;
    const value = parseInt(match[1]!, 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toLinear(channel: number): number {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** sRGB hex → OKLab (Björn Ottosson's matrices). */
export function hexToOklab(hex: string): Oklab | null {
    const rgb = parseHex(hex);
    if (!rgb) return null;
    const [r, g, b] = rgb.map(toLinear) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return {
        L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    };
}

export function oklabDistance(x: Oklab, y: Oklab): number {
    return Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);
}

export function chroma(lab: Oklab): number {
    return Math.hypot(lab.a, lab.b);
}

/** Colours closer than this in OKLab are one colour (≈ one just-noticeable difference: #fafafa joins #ffffff, #f4f4f5 stays a surface). */
export const MERGE_DISTANCE = 0.025;
/** Below this chroma a colour is a neutral (white, grey, black, off-white). */
const NEUTRAL_CHROMA = 0.03;

interface Cluster { hex: string; lab: Oklab; weight: number; byRole: Map<ColorRole, number> }

/**
 * Merges samples whose OKLab distance is below MERGE_DISTANCE. A cluster is represented by its
 * heaviest member (a real page colour, never an average), and keeps the weight per role.
 */
export function mergeColors(samples: ColorSample[], distance = MERGE_DISTANCE): Cluster[] {
    const sorted = samples
        .filter((sample) => sample.weight > 0 && parseHex(sample.hex))
        .sort((x, y) => y.weight - x.weight);
    const clusters: Cluster[] = [];
    for (const sample of sorted) {
        const hex = sample.hex.toLowerCase();
        const lab = hexToOklab(hex)!;
        const near = clusters.find((cluster) => oklabDistance(cluster.lab, lab) < distance);
        if (near) {
            near.weight += sample.weight;
            near.byRole.set(sample.role, (near.byRole.get(sample.role) ?? 0) + sample.weight);
        } else {
            clusters.push({ hex, lab, weight: sample.weight, byRole: new Map([[sample.role, sample.weight]]) });
        }
    }
    return clusters;
}

function roleWeight(cluster: Cluster, role: ColorRole): number {
    return cluster.byRole.get(role) ?? 0;
}

function heaviest(clusters: Cluster[], role: ColorRole, exclude: Set<string> = new Set()): Cluster | null {
    let best: Cluster | null = null;
    for (const cluster of clusters) {
        if (exclude.has(cluster.hex) || roleWeight(cluster, role) <= 0) continue;
        if (!best || roleWeight(cluster, role) > roleWeight(best, role)) best = cluster;
    }
    return best;
}

function derivePalette(samples: ColorSample[]): { theme: "light" | "dark"; palette: StyleTokens["palette"] } {
    const clusters = mergeColors(samples);
    const background = heaviest(clusters, "background");
    const surface = background
        ? clusters
            .filter((c) => c !== background && roleWeight(c, "background") > 0 && oklabDistance(c.lab, background.lab) < 0.25 && chroma(c.lab) < 0.08)
            .sort((x, y) => roleWeight(y, "background") - roleWeight(x, "background"))[0] ?? null
        : null;
    const text = heaviest(clusters, "text");

    // Accents: chromatic colours from buttons, links, gradients and coloured backgrounds, ranked by weight.
    const used = new Set([background?.hex, surface?.hex, text?.hex].filter((hex): hex is string => Boolean(hex)));
    const accentWeight = (c: Cluster) => roleWeight(c, "accent") * 3 + roleWeight(c, "link") + roleWeight(c, "gradient") + roleWeight(c, "background") * 0.5;
    const accents = clusters
        .filter((c) => !used.has(c.hex) && chroma(c.lab) >= NEUTRAL_CHROMA && accentWeight(c) > 0)
        .sort((x, y) => accentWeight(y) - accentWeight(x))
        .slice(0, 3)
        .map((c) => c.hex);
    // A monochrome site: its button colour is the accent even when neutral (black buttons).
    if (accents.length === 0) {
        const button = heaviest(clusters, "accent", used);
        if (button) accents.push(button.hex);
    }

    const total = clusters.reduce((sum, c) => sum + c.weight, 0) || 1;
    const ranked: PaletteColor[] = [...clusters]
        .sort((x, y) => y.weight - x.weight)
        .slice(0, 10)
        .map((c) => ({
            hex: c.hex,
            share: Math.round((c.weight / total) * 1000) / 1000,
            roles: [...c.byRole.keys()],
            neutral: chroma(c.lab) < NEUTRAL_CHROMA,
        }));

    const theme = background && background.lab.L < 0.5 ? "dark" : "light";
    return {
        theme,
        palette: { background: background?.hex ?? null, surface: surface?.hex ?? null, text: text?.hex ?? null, accents, ranked },
    };
}

// ---------------------------------------------------------------------------------------------
// Typography
// ---------------------------------------------------------------------------------------------

const SERIF_NAMES = /georgia|times|garamond|playfair|merriweather|lora|baskerville|caslon|bodoni|didot|cormorant|libre baskerville|pt serif|noto serif|source serif|crimson|spectral|dm serif|fraunces|cambria/i;
const MONO_NAMES = /mono|courier|consolas|menlo|fira code|jetbrains/i;
const DISPLAY_SCRIPT = /pacifico|lobster|dancing script|caveat|great vibes|satisfy|permanent marker/i;

/** First family of a font stack, unquoted, through the font-name allow-list ("custom" otherwise). */
export function primaryFamily(stack: string): string {
    return safeFontFamily(stack.split(",")[0] ?? "");
}

/** serif / sans-serif / monospace / script, from the stack's generic family or well-known names. */
export function genericFamily(stack: string): string {
    const families = stack.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "").toLowerCase());
    const generic = families.find((f) => ["serif", "sans-serif", "monospace", "cursive", "system-ui", "ui-sans-serif", "ui-serif"].includes(f));
    if (generic === "ui-serif") return "serif";
    if (generic === "system-ui" || generic === "ui-sans-serif") return "sans-serif";
    if (generic === "cursive") return "script";
    if (generic) return generic;
    const first = families[0] ?? "";
    if (MONO_NAMES.test(first)) return "monospace";
    if (DISPLAY_SCRIPT.test(first)) return "script";
    if (SERIF_NAMES.test(first)) return "serif";
    return "sans-serif";
}

function deriveTypography(extraction: PageExtraction): StyleTokens["typography"] {
    const { h1, h2, h3, body, button } = extraction.typography;
    const headingSample: FontSample | null = h1 ?? h2 ?? h3;
    const heading = headingSample
        ? { family: primaryFamily(headingSample.family), generic: genericFamily(headingSample.family), weight: headingSample.weight }
        : null;
    const bodyToken = body
        ? { family: primaryFamily(body.family), generic: genericFamily(body.family), sizePx: Math.round(body.sizePx), lineHeight: body.lineHeight === null ? null : Math.round(body.lineHeight * 100) / 100 }
        : null;
    let pairing = "unknown";
    if (heading && bodyToken) {
        pairing = heading.family.toLowerCase() === bodyToken.family.toLowerCase()
            ? `single family (${heading.generic})`
            : `${heading.generic} headings + ${bodyToken.generic} body`;
    } else if (bodyToken) {
        pairing = `single family (${bodyToken.generic})`;
    }
    const round = (sample: FontSample | null) => (sample ? Math.round(sample.sizePx) : null);
    return {
        heading,
        body: bodyToken,
        button: button ? { family: primaryFamily(button.family), sizePx: Math.round(button.sizePx), weight: button.weight, textTransform: oneOf(button.textTransform, ["none", "uppercase", "lowercase", "capitalize", "full-width"] as const, "none") } : null,
        scale: { h1: round(h1), h2: round(h2), h3: round(h3), body: round(body) },
        pairing,
        webFonts: extraction.loadedFonts.slice(0, 6),
    };
}

// ---------------------------------------------------------------------------------------------
// Shape and spacing
// ---------------------------------------------------------------------------------------------

function topValues(tally: Array<{ px: number; count: number }>, limit: number): number[] {
    return [...tally].sort((x, y) => y.count - x.count || x.px - y.px).slice(0, limit).map((entry) => entry.px).sort((x, y) => x - y);
}

function median(values: number[]): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((x, y) => x - y);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

export function cornerStyle(radii: Array<{ px: number; count: number }>): StyleTokens["shape"]["corners"] {
    const total = radii.reduce((sum, r) => sum + r.count, 0);
    if (total === 0) return "sharp";
    const share = (test: (px: number) => boolean) => radii.filter((r) => test(r.px)).reduce((sum, r) => sum + r.count, 0) / total;
    if (share((px) => px >= 100) >= 0.5) return "pill";
    if (share((px) => px > 12 && px < 100) >= 0.5) return "rounded";
    if (share((px) => px >= 3 && px <= 12) >= 0.5) return "soft";
    if (share((px) => px <= 2) >= 0.5) return "sharp";
    return "mixed";
}

function deriveShape(extraction: PageExtraction): StyleTokens["shape"] {
    const shadows = [...extraction.shadows].sort((x, y) => y.count - x.count);
    const shadowCount = shadows.reduce((sum, s) => sum + s.count, 0);
    const pronounced = shadows.some((s) => /\b([2-9]\d|\d{3,})px\b/.test(s.value));
    return {
        radiusPx: topValues(extraction.radii, 4),
        buttonRadiusPx: topValues(extraction.buttonRadii, 1)[0] ?? null,
        corners: cornerStyle(extraction.radii), // buttons are reported on their own (buttonRadiusPx)
        shadows: shadows.slice(0, 3).map((s) => s.value),
        elevation: shadowCount === 0 ? "flat" : pronounced ? "pronounced" : "subtle",
    };
}

function deriveSpacing(extraction: PageExtraction): StyleTokens["spacing"] {
    const sectionPaddingPx = median(extraction.sectionPaddings.filter((px) => px > 0));
    let density: StyleTokens["spacing"]["density"] = "unknown";
    if (sectionPaddingPx !== null) density = sectionPaddingPx < 48 ? "compact" : sectionPaddingPx > 96 ? "airy" : "balanced";
    return { sectionPaddingPx, gapsPx: topValues(extraction.gaps, 4), density };
}

const TOKEN_NAME = /colou?r|primary|secondary|accent|brand|bg|background|surface|foreground|text|font|radius|rounded|space|spacing|gap|shadow|border/i;

function deriveCssVariables(extraction: PageExtraction): StyleTokens["cssVariables"] {
    // Only CSS-looking values survive (colours, lengths, short font stacks): page text never does.
    return extraction.cssVariables
        .flatMap((v) => {
            const name = safeCssVariableName(v.name);
            if (!name || !TOKEN_NAME.test(name) || /^--tw-/.test(name)) return [];
            const value = safeCssValue(v.value, { fontStackAllowed: /font|family|typeface/i.test(name) });
            return value ? [{ name, value }] : [];
        })
        .slice(0, 16);
}

export function deriveStyleTokens(extraction: PageExtraction): StyleTokens {
    const { theme, palette } = derivePalette(extraction.colors);
    return {
        theme,
        palette,
        typography: deriveTypography(extraction),
        shape: deriveShape(extraction),
        spacing: deriveSpacing(extraction),
        cssVariables: deriveCssVariables(extraction),
    };
}

// ---------------------------------------------------------------------------------------------
// Tone (deterministic notes; the descriptive reading is the vision/LLM phase, U2)
// ---------------------------------------------------------------------------------------------

const YOU = /\b(you|your|yours|tu|tuo|tua|tuoi|tue|ti|voi|vostr[oaie]|scopri|prova|contattaci)\b/i;
const WE = /\b(we|our|ours|us|noi|nostr[oaie]|siamo|offriamo|abbiamo)\b/i;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

export function deriveToneNotes(extraction: PageExtraction): ToneNotes {
    const text = extraction.textSample;
    const sentences = text.split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
    const words = sentences.reduce((sum, s) => sum + s.split(/\s+/).length, 0);
    const exclamationCount = (text.match(/!/g) ?? []).length;
    const you = YOU.test(text);
    const we = WE.test(text);
    const headingSamples = [extraction.typography.h1, extraction.typography.h2].filter((s): s is FontSample => Boolean(s));
    const headings = extraction.outline.map((s) => s.heading ?? "").filter((h) => /[a-z]/i.test(h));
    return {
        lang: safeLang(extraction.meta?.lang) || "unknown",
        averageSentenceWords: sentences.length ? Math.round(words / sentences.length) : null,
        address: you && we ? "both" : you ? "direct (you)" : we ? "collective (we)" : "impersonal",
        exclamations: exclamationCount === 0 ? "none" : exclamationCount / Math.max(1, sentences.length) > 0.2 ? "many" : "few",
        emoji: EMOJI.test(text),
        uppercaseHeadings: headingSamples.some((s) => s.textTransform === "uppercase")
            || (headings.length > 0 && headings.filter((h) => h === h.toUpperCase()).length / headings.length >= 0.5),
    };
}
