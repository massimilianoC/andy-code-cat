/**
 * Validates and clamps what the in-page script returned (docs/specs/WEB_REFERENCE_MODULE.md §4).
 *
 * The script runs in the page's main JavaScript world, which the page controls: it can replace the
 * globals the script uses and so shape the result. Nothing from it is used before this function has
 * checked every field: enums from their lists, numbers finite and in range, strings length-capped and
 * allow-listed where they can reach the model (fonts, CSS values, lang), arrays capped. A field that
 * does not validate is dropped or replaced by a neutral value; it is never passed through.
 */
import { WEB_REFERENCE_LIMITS, SECTION_ROLES, type ColorRole, type FontSample, type PageExtraction } from "./WebReference";
import {
    capText,
    oneOf,
    safeCssValue,
    safeCssVariableName,
    safeFontFamily,
    safeFontStack,
    safeHex,
    safeLang,
    safeResourceUrl,
} from "./safeText";

type Loose = Record<string, unknown>;

function record(value: unknown): Loose {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : {};
}

function list(value: unknown, max: number): unknown[] {
    return Array.isArray(value) ? value.slice(0, max) : [];
}

function num(value: unknown, min: number, max: number, fallback = 0): number {
    return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function int(value: unknown, min: number, max: number, fallback = 0): number {
    return Math.round(num(value, min, max, fallback));
}

const COLOR_ROLES: readonly ColorRole[] = ["background", "text", "link", "accent", "gradient"];
const TEXT_TRANSFORMS = ["none", "uppercase", "lowercase", "capitalize", "full-width"] as const;
const LANDMARKS = ["header", "nav", "main", "aside", "footer", "form"] as const;

function fontSample(value: unknown): FontSample | null {
    if (value === null || typeof value !== "object") return null;
    const f = record(value);
    return {
        family: safeFontStack(f.family),
        sizePx: num(f.sizePx, 1, 400, 16),
        weight: int(f.weight, 1, 1000, 400),
        lineHeight: f.lineHeight === null ? null : num(f.lineHeight, 0, 10, 0) || null,
        letterSpacingPx: num(f.letterSpacingPx, -50, 50, 0),
        textTransform: oneOf(f.textTransform, TEXT_TRANSFORMS, "none"),
        italic: f.italic === true,
    };
}

function pxTally(value: unknown, max: number): Array<{ px: number; count: number }> {
    return list(value, max).map(record).map((t) => ({ px: int(t.px, 0, 999), count: int(t.count, 0, 1_000_000) })).filter((t) => t.count > 0);
}

function uniqueStrings(values: string[]): string[] {
    return [...new Set(values.filter(Boolean))];
}

export function sanitizePageExtraction(raw: unknown): PageExtraction {
    const r = record(raw);
    const meta = record(r.meta);
    const og: Record<string, string> = {};
    for (const [key, value] of Object.entries(record(meta.og)).slice(0, 12)) {
        if (/^og:[a-z_:]{1,40}$/.test(key)) og[key] = capText(value, 300);
    }
    const typography = record(r.typography);

    return {
        meta: {
            title: capText(meta.title, 200),
            description: capText(meta.description, 400),
            lang: safeLang(meta.lang),
            og,
            themeColor: safeCssValue(meta.themeColor, { maxChars: 40 }),
            canonical: safeResourceUrl(meta.canonical),
            generator: capText(meta.generator, 80) || null,
        },
        colors: list(r.colors, 400).map(record).flatMap((c) => {
            const hex = safeHex(c.hex);
            const weight = num(c.weight, 0, 1e12);
            return hex && weight > 0 ? [{ hex, role: oneOf(c.role, COLOR_ROLES, "background"), weight }] : [];
        }),
        cssVariables: list(r.cssVariables, 80).map(record).flatMap((v) => {
            const name = safeCssVariableName(v.name);
            const value = name ? safeCssValue(v.value, { fontStackAllowed: /font|family|typeface/i.test(name) }) : null;
            return name && value ? [{ name, value }] : [];
        }),
        typography: {
            h1: fontSample(typography.h1),
            h2: fontSample(typography.h2),
            h3: fontSample(typography.h3),
            body: fontSample(typography.body),
            button: fontSample(typography.button),
        },
        loadedFonts: uniqueStrings(list(r.loadedFonts, 10).map((f) => (typeof f === "string" ? safeFontFamily(f) : "custom")).filter((f) => f !== "custom")),
        radii: pxTally(r.radii, 24),
        buttonRadii: pxTally(r.buttonRadii, 24),
        shadows: list(r.shadows, 12).map(record).flatMap((s) => {
            const value = safeCssValue(s.value, { maxChars: 120 });
            const count = int(s.count, 0, 1_000_000);
            return value && count > 0 ? [{ value, count }] : [];
        }),
        sectionPaddings: list(r.sectionPaddings, 30).map((p) => int(p, 0, 2_000)),
        gaps: pxTally(r.gaps, 24),
        logoCandidates: list(r.logoCandidates, 8).map(record).map((l) => ({
            kind: oneOf(l.kind, ["img", "svg", "favicon", "og:image"] as const, "img"),
            src: safeResourceUrl(l.src),
            alt: capText(l.alt, 120) || null,
            width: int(l.width, 0, 10_000),
            height: int(l.height, 0, 10_000),
        })),
        outline: list(r.outline, 24).map(record).map((s) => ({
            role: oneOf(s.role, SECTION_ROLES, "content"),
            tag: typeof s.tag === "string" && /^[a-z][a-z0-9-]{0,20}$/.test(s.tag) ? s.tag : "div",
            heading: capText(s.heading, 80) || null,
            heightPx: int(s.heightPx, 0, 100_000),
            columns: s.columns === null ? null : int(s.columns, 2, 24, 0) || null,
            media: s.media === null ? null : oneOf(s.media, ["left", "right", "full", "background"] as const, "full"),
            tone: oneOf(s.tone, ["light", "dark", "colour", "image"] as const, "light"),
            backgroundHex: safeHex(s.backgroundHex),
        })),
        landmarks: uniqueStrings(list(r.landmarks, 6).map((l) => oneOf(l, LANDMARKS, "main"))),
        textSample: capText(r.textSample, WEB_REFERENCE_LIMITS.textSampleChars),
        images: list(r.images, WEB_REFERENCE_LIMITS.maxImages).map(record).flatMap((i) => {
            const src = safeResourceUrl(i.src);
            return src ? [{
                src,
                alt: capText(i.alt, 160),
                width: int(i.width, 0, 20_000),
                height: int(i.height, 0, 20_000),
                kind: oneOf(i.kind, ["img", "background"] as const, "img"),
            }] : [];
        }),
        documentHeight: int(r.documentHeight, 0, 1_000_000),
        visibleTextLength: int(r.visibleTextLength, 0, 100_000_000),
        htmlHead: capText(r.htmlHead, 60_000),
    };
}
