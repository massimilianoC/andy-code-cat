/**
 * Static style reading: the page's HTML and the CSS it declares, read without a browser and never
 * executed (docs/specs/WEB_REFERENCE_MODULE.md §3.1). Pure: no network here.
 *
 * `parseStaticHtml` finds what the HTML links and declares; `extractStaticStyles` turns the HTML and the
 * fetched stylesheets into a raw page measurement with the same shape the browser returns, so the same
 * `sanitizePageExtraction` (allow-lists for font names, CSS values, variable names) and the same
 * `deriveStyleTokens` apply. Weights are declarations × selector importance, not painted area: the
 * result is approximate, and the tokens say so (`source: "static"`).
 *
 * JavaScript is never downloaded or run: `<script src>` URLs are only matched against framework names.
 */
import * as cheerio from "cheerio";
import postcss, { type AtRule, type Declaration, type Root, type Rule } from "postcss";
import { FRAMEWORK_HINTS, WEB_REFERENCE_LIMITS, type FrameworkHint } from "../../domain/webReference/WebReference";

// ---------------------------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------------------------

/** Font services whose CSS URL names the families: read from the URL, the CSS is not fetched. */
const FONT_SERVICE_HOSTS = new Set(["fonts.googleapis.com", "fonts.bunny.net"]);

export interface StaticHtml {
    baseUrl: string;
    /** Linked stylesheets, absolute, in document order (font-service links excluded). */
    stylesheetUrls: string[];
    /** Families named by font-service links (Google Fonts, Bunny Fonts). */
    fontLinkFamilies: string[];
    /** `<style>` blocks, in order, capped at maxInlineStyleBytes together. */
    styleBlocks: string[];
    /** `style=""` attributes with the element's tag (≤ maxStyleAttributes). */
    styleAttributes: Array<{ tag: string; css: string }>;
    meta: {
        title: string;
        description: string;
        lang: string;
        og: Record<string, string>;
        themeColor: string | null;
        canonical: string | null;
        generator: string | null;
    };
    textSample: string;
    visibleTextLength: number;
    landmarks: string[];
    frameworkHints: FrameworkHint[];
    /** Little visible text, and an app root or scripts that build the page. */
    javascriptShell: boolean;
}

function absolute(href: string | undefined, base: string): string | null {
    if (!href) return null;
    try {
        const url = new URL(href.trim(), base);
        return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
    } catch {
        return null;
    }
}

/** Families of a Google Fonts / Bunny Fonts CSS URL (css2 `family=A:wght@…&family=B`, css1 `family=A|B:400`). */
export function fontServiceFamilies(url: string): string[] {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return [];
    }
    if (!FONT_SERVICE_HOSTS.has(parsed.hostname)) return [];
    return parsed.searchParams.getAll("family")
        .flatMap((value) => value.split("|"))
        .map((family) => family.split(":")[0]!.replace(/\+/g, " ").trim())
        .filter(Boolean);
}

export function isFontServiceUrl(url: string): boolean {
    try {
        return FONT_SERVICE_HOSTS.has(new URL(url).hostname);
    } catch {
        return false;
    }
}

const SCRIPT_HINTS: Array<[RegExp, FrameworkHint[]]> = [
    [/\/_next\//, ["next", "react"]],
    [/\/_nuxt\//, ["nuxt", "vue"]],
    [/\breact(-dom)?([.@-]|\.production|\.development)/i, ["react"]],
    [/\bvue([.@-]|\.global|\.runtime)/i, ["vue"]],
    [/\/_app\/immutable\/|svelte/i, ["svelte"]],
    [/\/_astro\//, ["astro"]],
    [/gatsby/i, ["gatsby"]],
    [/cdn\.tailwindcss\.com/i, ["tailwind"]],
    [/\/wp-(content|includes)\//, ["wordpress"]],
    [/cdn\.shopify\.com/i, ["shopify"]],
    [/parastorage\.com|wixstatic\.com/i, ["wix"]],
    [/squarespace(-cdn)?\.com/i, ["squarespace"]],
    [/angular|\/polyfills[.-][\w.-]*\.js/i, ["angular"]],
];

const APP_ROOTS = "#root, #app, #__next, #__nuxt, #___gatsby, [ng-version], [data-reactroot], astro-island";

function collapse(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

export function parseStaticHtml(html: string, pageUrl: string): StaticHtml {
    const $ = cheerio.load(html);
    const baseUrl = absolute($("base[href]").first().attr("href"), pageUrl) ?? pageUrl;

    const stylesheetUrls: string[] = [];
    const fontLinkFamilies: string[] = [];
    $("link[href]").each((_, element) => {
        const link = $(element);
        const rel = (link.attr("rel") ?? "").toLowerCase().split(/\s+/);
        const isSheet = (rel.includes("stylesheet") && !rel.includes("alternate"))
            || (rel.includes("preload") && (link.attr("as") ?? "").toLowerCase() === "style");
        if (!isSheet) return;
        const media = (link.attr("media") ?? "").toLowerCase();
        if (media && /^\s*print\s*$/.test(media)) return;
        const url = absolute(link.attr("href"), baseUrl);
        if (!url) return;
        if (isFontServiceUrl(url)) fontLinkFamilies.push(...fontServiceFamilies(url));
        else if (!stylesheetUrls.includes(url)) stylesheetUrls.push(url);
    });

    const styleBlocks: string[] = [];
    let inlineBytes = 0;
    $("style").each((_, element) => {
        const css = $(element).text();
        if (inlineBytes + css.length > WEB_REFERENCE_LIMITS.maxInlineStyleBytes) return;
        inlineBytes += css.length;
        styleBlocks.push(css);
    });

    const styleAttributes: StaticHtml["styleAttributes"] = [];
    $("[style]").each((_, element) => {
        if (styleAttributes.length >= WEB_REFERENCE_LIMITS.maxStyleAttributes) return;
        const css = $(element).attr("style") ?? "";
        const tag = (element as { tagName?: string }).tagName?.toLowerCase() ?? "div";
        if (css.trim() && css.length <= 2_000) styleAttributes.push({ tag, css });
    });

    const metaContent = (selector: string) => collapse($(selector).first().attr("content") ?? "");
    const og: Record<string, string> = {};
    $("meta[property^='og:']").each((_, element) => {
        const key = ($(element).attr("property") ?? "").toLowerCase();
        if (Object.keys(og).length < 12 && !(key in og)) og[key] = collapse($(element).attr("content") ?? "");
    });

    const scriptSources = $("script[src]").map((_, element) => $(element).attr("src") ?? "").get();
    const linkHrefs = $("link[href]").map((_, element) => $(element).attr("href") ?? "").get();
    const hints = new Set<FrameworkHint>();
    for (const source of [...scriptSources, ...linkHrefs]) {
        for (const [pattern, names] of SCRIPT_HINTS) if (pattern.test(source)) names.forEach((name) => hints.add(name));
    }
    if ($("#__next").length) { hints.add("next"); hints.add("react"); }
    if ($("#__nuxt").length) { hints.add("nuxt"); hints.add("vue"); }
    if ($("#___gatsby").length) { hints.add("gatsby"); hints.add("react"); }
    if ($("[ng-version]").length) hints.add("angular");
    if ($("[data-reactroot]").length) hints.add("react");
    if ($("astro-island").length) hints.add("astro");
    const generator = metaContent("meta[name='generator']");
    if (/wordpress/i.test(generator)) hints.add("wordpress");
    if (/wix/i.test(generator)) hints.add("wix");

    const landmarks = ["header", "nav", "main", "aside", "footer", "form"].filter((tag) => $(tag).length > 0);

    const body = $("body").clone();
    body.find("script, style, noscript, template, svg").remove();
    const text = collapse(body.text());
    // An app root with little text, or scripts and almost no text: a short static page is not a shell.
    const hasAppRoot = $(APP_ROOTS).length > 0;
    const javascriptShell = (hasAppRoot && text.length < 200) || (scriptSources.length > 0 && text.length < 40);

    return {
        baseUrl,
        stylesheetUrls,
        fontLinkFamilies: [...new Set(fontLinkFamilies)],
        styleBlocks,
        styleAttributes,
        meta: {
            title: collapse($("title").first().text()),
            description: metaContent("meta[name='description']"),
            lang: ($("html").attr("lang") ?? "").trim(),
            og,
            themeColor: metaContent("meta[name='theme-color']") || null,
            canonical: absolute($("link[rel='canonical']").attr("href"), baseUrl),
            generator: generator || null,
        },
        textSample: text.slice(0, WEB_REFERENCE_LIMITS.textSampleChars),
        visibleTextLength: text.length,
        landmarks,
        frameworkHints: FRAMEWORK_HINTS.filter((hint) => hints.has(hint)),
        javascriptShell,
    };
}

// ---------------------------------------------------------------------------------------------
// CSS: parsing, @import, colours
// ---------------------------------------------------------------------------------------------

/** Parses a stylesheet; a sheet that does not parse is skipped (null), never fixed up. */
export function parseCss(css: string): Root | null {
    try {
        return postcss.parse(css);
    } catch {
        return null;
    }
}

/** Absolute URLs of the sheet's `@import` rules (font-service imports are returned too; the caller sorts them). */
export function cssImports(root: Root, sheetUrl: string): string[] {
    const urls: string[] = [];
    root.walkAtRules("import", (rule: AtRule) => {
        const match = /^\s*(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?/i.exec(rule.params);
        const url = match ? absolute(match[1], sheetUrl) : null;
        if (url && !urls.includes(url)) urls.push(url);
    });
    return urls;
}

const NAMED_COLORS: Record<string, string> = {
    white: "#ffffff", black: "#000000", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00",
    orange: "#ffa500", purple: "#800080", gray: "#808080", grey: "#808080", silver: "#c0c0c0", navy: "#000080",
    teal: "#008080", maroon: "#800000", olive: "#808000", lime: "#00ff00", aqua: "#00ffff", fuchsia: "#ff00ff",
    whitesmoke: "#f5f5f5", gainsboro: "#dcdcdc", lightgray: "#d3d3d3", lightgrey: "#d3d3d3", darkgray: "#a9a9a9",
    darkgrey: "#a9a9a9", dimgray: "#696969", dimgrey: "#696969", ivory: "#fffff0", beige: "#f5f5dc",
    crimson: "#dc143c", tomato: "#ff6347", coral: "#ff7f50", gold: "#ffd700", indigo: "#4b0082",
    darkblue: "#00008b", royalblue: "#4169e1", steelblue: "#4682b4", slategray: "#708090", slategrey: "#708090",
    darkslategray: "#2f4f4f", darkgreen: "#006400", forestgreen: "#228b22", seagreen: "#2e8b57",
    darkred: "#8b0000", firebrick: "#b22222", chocolate: "#d2691e", sienna: "#a0522d", tan: "#d2b48c",
    pink: "#ffc0cb", hotpink: "#ff69b4", violet: "#ee82ee", orchid: "#da70d6", turquoise: "#40e0d0",
    skyblue: "#87ceeb", midnightblue: "#191970", snow: "#fffafa", linen: "#faf0e6", ghostwhite: "#f8f8ff",
};

const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");

function channel(token: string, scale = 255): number | null {
    const match = /^([+-]?\d*\.?\d+)(%)?$/.exec(token.trim());
    if (!match) return null;
    const value = Number(match[1]);
    return match[2] ? (value / 100) * scale : value;
}

function alpha(token: string | undefined): number {
    if (token === undefined) return 1;
    const value = channel(token, 1);
    return value === null ? 1 : value;
}

function hslToHex(h: number, s: number, l: number): string {
    const sat = s / 100;
    const light = l / 100;
    const k = (n: number) => (n + h / 30) % 12;
    const a = sat * Math.min(light, 1 - light);
    const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return `#${hex2(f(0) * 255)}${hex2(f(8) * 255)}${hex2(f(4) * 255)}`;
}

/**
 * One CSS colour → sRGB hex, or null (transparent, mostly transparent, a colour space this reader does
 * not convert, or not a colour). Approximate on purpose: no wide-gamut maths.
 */
export function cssColorToHex(value: string): string | null {
    const text = value.trim().toLowerCase();
    if (NAMED_COLORS[text]) return NAMED_COLORS[text]!;
    const hex = /^#([0-9a-f]{3,8})$/.exec(text)?.[1];
    if (hex) {
        if (hex.length === 3 || hex.length === 4) {
            if (hex.length === 4 && parseInt(hex[3]! + hex[3]!, 16) < 128) return null;
            return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
        }
        if (hex.length === 6) return `#${hex}`;
        if (hex.length === 8) return parseInt(hex.slice(6), 16) < 128 ? null : `#${hex.slice(0, 6)}`;
        return null;
    }
    const fn = /^(rgba?|hsla?)\(([^()]*)\)$/.exec(text);
    if (!fn) return null;
    const parts = fn[2]!.replace(/\s*\/\s*/, ",").split(/[\s,]+/).filter(Boolean);
    if (parts.length < 3) return null;
    if (alpha(parts[3]) < 0.5) return null;
    if (fn[1]!.startsWith("rgb")) {
        const [r, g, b] = parts.slice(0, 3).map((p) => channel(p));
        return r === null || g === null || b === null || r === undefined || g === undefined || b === undefined ? null : `#${hex2(r)}${hex2(g)}${hex2(b)}`;
    }
    const h = Number.parseFloat(parts[0]!.replace(/deg$/, ""));
    const s = channel(parts[1]!, 100);
    const l = channel(parts[2]!, 100);
    return Number.isFinite(h) && s !== null && l !== null ? hslToHex(((h % 360) + 360) % 360, s, l) : null;
}

const COLOR_TOKEN = /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?)\([^()]*\)|\b[a-z]+\b/gi;

/** `light-dark(a, b)` → `a`: the default (light) look; nested parentheses respected. */
export function lightValue(value: string): string {
    let out = value;
    for (let guard = 0; guard < 8; guard++) {
        const start = out.toLowerCase().indexOf("light-dark(");
        if (start < 0) break;
        let level = 0;
        let comma = -1;
        let end = start + "light-dark".length;
        for (; end < out.length; end++) {
            const ch = out[end];
            if (ch === "(") level++;
            else if (ch === ")" && --level === 0) break;
            else if (ch === "," && level === 1 && comma < 0) comma = end;
        }
        const first = out.slice(start + "light-dark(".length, comma < 0 ? end : comma).trim();
        out = out.slice(0, start) + first + out.slice(end + 1);
    }
    return out;
}

/** Every colour in a CSS value (e.g. a `background` shorthand or a gradient), as hex. */
export function colorsIn(value: string): string[] {
    const found: string[] = [];
    for (const token of value.match(COLOR_TOKEN) ?? []) {
        const hex = cssColorToHex(token);
        if (hex) found.push(hex);
    }
    return found;
}

/** Replaces `var(--x, fallback)` with the variable's value (or the fallback), at most 6 levels deep. */
export function resolveVars(value: string, variables: Map<string, string>, depth = 0): string {
    if (depth > 6 || !value.includes("var(")) return value;
    let out = "";
    let index = 0;
    while (index < value.length) {
        const start = value.indexOf("var(", index);
        if (start < 0) { out += value.slice(index); break; }
        out += value.slice(index, start);
        let level = 0;
        let end = start + 3;
        for (; end < value.length; end++) {
            if (value[end] === "(") level++;
            else if (value[end] === ")" && --level === 0) break;
        }
        const inner = value.slice(start + 4, end);
        const comma = inner.indexOf(",");
        const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
        const fallback = comma < 0 ? "" : inner.slice(comma + 1).trim();
        const resolved = variables.get(name) ?? fallback;
        out += resolveVars(resolved, variables, depth + 1);
        index = end + 1;
    }
    return out.slice(0, 500);
}

/** A CSS length → px (rem and em at 16 px); for clamp()/min()/max() the last length; null otherwise. */
export function lengthPx(value: string): number | null {
    const lengths = [...value.matchAll(/(-?\d*\.?\d+)(px|rem|em)\b/gi)];
    const pick = /^(clamp|min|max)\(/i.test(value.trim()) ? lengths[lengths.length - 1] : lengths[0];
    if (!pick) return /^0$/.test(value.trim()) ? 0 : null;
    const number = Number(pick[1]);
    return pick[2]!.toLowerCase() === "px" ? number : number * 16;
}

// ---------------------------------------------------------------------------------------------
// Selectors → what they style
// ---------------------------------------------------------------------------------------------

type Target = "root" | "body" | "h1" | "h2" | "h3" | "link" | "button" | "chrome" | "section" | "other";

const STATE_PSEUDO = /:(hover|focus|focus-visible|focus-within|active|visited|disabled|checked)|::|:before|:after|:placeholder/i;

/** What the last compound selector styles. States (:hover…) and pseudo-elements count as "other". */
export function classifySelector(selector: string): Target {
    const compounds = selector.trim().split(/\s*[\s>+~]\s*/).filter(Boolean);
    const last = (compounds[compounds.length - 1] ?? "").toLowerCase();
    if (!last || STATE_PSEUDO.test(last)) return "other";
    if (/^(:root|html)$/.test(last)) return "root";
    if (/^body([.#[].*)?$/.test(last)) return "body";
    const heading = /^(?:h([123])|\.h([123]))([.#[].*)?$/.exec(last);
    if (heading) return `h${heading[1] ?? heading[2]}` as Target;
    if (/^a([.#[].*)?$/.test(last)) return "link";
    if (/^(button([.#[].*)?|\.(btn|button|cta)([-_][\w-]*)?|input\[type=["']?(submit|button)["']?\]|\.wp-block-button__link|\[role=["']?button["']?\])$/.test(last)) return "button";
    if (/^((header|nav|footer)([.#[].*)?|\.(site-)?(header|footer|navbar|nav|topbar|masthead))$/.test(last)) return "chrome";
    if (/^((section)([.#[].*)?|\.(section|hero|banner)([-_][\w-]*)?)$/.test(last)) return "section";
    return "other";
}

function tagTarget(tag: string): Target {
    if (tag === "html") return "root";
    if (tag === "body" || tag === "h1" || tag === "h2" || tag === "h3" || tag === "button" || tag === "section") return tag as Target;
    if (tag === "a") return "link";
    if (tag === "header" || tag === "nav" || tag === "footer") return "chrome";
    return "other";
}

/** Colour weight by what a declaration styles (declarations × importance, not painted area). */
const BACKGROUND_WEIGHT: Record<Target, number> = { root: 1000, body: 1000, h1: 0, h2: 0, h3: 0, link: 0, button: 400, chrome: 250, section: 60, other: 8 };
const TEXT_WEIGHT: Record<Target, number> = { root: 1000, body: 1000, h1: 150, h2: 100, h3: 60, link: 0, button: 0, chrome: 30, section: 10, other: 4 };
const ROLE_OF_BACKGROUND: Record<Target, "background" | "accent"> = { root: "background", body: "background", h1: "background", h2: "background", h3: "background", link: "background", button: "accent", chrome: "background", section: "background", other: "background" };

/** Design-token variable names and what their colour stands for. */
const VARIABLE_COLOR_ROLES: Array<[RegExp, "background" | "text" | "accent", number]> = [
    [/primary|brand|accent|highlight/i, "accent", 200],
    [/secondary|tertiary/i, "accent", 80],
    [/(^|-)(bg|background|surface|canvas|base)(-|$)/i, "background", 150],
    [/(^|-)(text|foreground|fg|ink|body-color|heading)(-|$)/i, "text", 150],
];

// ---------------------------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------------------------

interface FontDraft { family?: string; size?: string; weight?: string; lineHeight?: string; transform?: string; italic?: boolean }

const FONT_DEFAULTS: Record<"h1" | "h2" | "h3" | "body" | "button", { size: number; weight: number }> = {
    h1: { size: 32, weight: 700 }, h2: { size: 24, weight: 700 }, h3: { size: 18.72, weight: 700 }, body: { size: 16, weight: 400 }, button: { size: 16, weight: 400 },
};

function fontWeight(value: string | undefined, fallback: number): number {
    if (!value) return fallback;
    if (/^\d{3}$/.test(value.trim())) return Number(value);
    if (/bold/i.test(value)) return 700;
    if (/normal/i.test(value)) return 400;
    return fallback;
}

/** `font: italic 700 16px/1.5 "Inter", sans-serif` → its parts. */
function parseFontShorthand(value: string): FontDraft | null {
    const match = /^(.*?)(\d*\.?\d+(?:px|rem|em|%|pt))(?:\s*\/\s*([\d.]+(?:px|rem|em|%)?|normal))?\s+(.+)$/i.exec(value.trim());
    if (!match) return null;
    const before = match[1] ?? "";
    return {
        size: match[2],
        lineHeight: match[3],
        family: match[4],
        weight: /\b(\d{3}|bold)\b/i.exec(before)?.[1],
        italic: /\bitalic\b/i.test(before),
    };
}

function toFontSample(draft: FontDraft | undefined, kind: keyof typeof FONT_DEFAULTS, inheritedFamily: string | undefined) {
    const family = draft?.family && !/^(inherit|initial|unset)$/i.test(draft.family.trim()) ? draft.family : inheritedFamily;
    if (!family) return null;
    const defaults = FONT_DEFAULTS[kind];
    const sizePx = (draft?.size ? lengthPx(draft.size) : null) ?? defaults.size;
    let lineHeight: number | null = null;
    const lh = draft?.lineHeight?.trim();
    if (lh && /^[\d.]+$/.test(lh)) lineHeight = Number(lh);
    else if (lh && /%$/.test(lh)) lineHeight = Number.parseFloat(lh) / 100;
    else if (lh) { const px = lengthPx(lh); lineHeight = px !== null && sizePx > 0 ? px / sizePx : null; }
    return {
        family,
        sizePx,
        weight: fontWeight(draft?.weight, defaults.weight),
        lineHeight,
        letterSpacingPx: 0,
        textTransform: draft?.transform?.trim().toLowerCase() ?? "none",
        italic: draft?.italic ?? false,
    };
}

function tally<K>(map: Map<K, number>, key: K, by = 1): void {
    map.set(key, (map.get(key) ?? 0) + by);
}

/** At-rules whose declarations do not describe the default look. */
function skipped(rule: Rule): boolean {
    for (let parent: { type: string; parent?: unknown } | undefined = rule.parent; parent && parent.type !== "root"; parent = parent.parent as typeof parent) {
        if (parent.type !== "atrule") continue;
        const at = parent as AtRule;
        if (/^(-\w+-)?keyframes$|^font-face$|^page$/i.test(at.name)) return true;
        if (at.name === "media" && /print|prefers-color-scheme:\s*dark|forced-colors/i.test(at.params)) return true;
    }
    return /\.dark\b|\[data-theme=["']?dark|\[data-mode=["']?dark/i.test(rule.selector);
}

export interface StaticStyleInput {
    html: StaticHtml;
    /** Fetched stylesheets' CSS, in order. */
    stylesheets: string[];
}

const MAX_DECLARATIONS = 150_000;

/**
 * The raw page measurement from static styles, in the shape `sanitizePageExtraction` validates. Untrusted
 * values (font names, variable values, the theme colour) are passed raw: the sanitiser owns the allow-lists.
 */
export function extractStaticStyles(input: StaticStyleInput): Record<string, unknown> {
    const { html } = input;
    // Cascade order: linked sheets, then <style> blocks, then style="" attributes.
    const roots = [...input.stylesheets, ...html.styleBlocks].flatMap((css) => {
        const root = parseCss(css);
        return root ? [root] : [];
    });
    const attributeRules: Array<{ target: Target; decls: Array<{ prop: string; value: string }> }> = html.styleAttributes.flatMap((attribute) => {
        const root = parseCss(`x{${attribute.css}}`);
        const decls: Array<{ prop: string; value: string }> = [];
        root?.walkDecls((decl) => { decls.push({ prop: decl.prop.toLowerCase(), value: decl.value }); });
        return decls.length ? [{ target: tagTarget(attribute.tag), decls }] : [];
    });

    // 1. Custom properties. `:root`/`html` ones are the design tokens; others only help resolve var().
    const rootVariables = new Map<string, string>();
    const otherVariables = new Map<string, string>();
    let budget = MAX_DECLARATIONS;
    for (const root of roots) {
        root.walkRules((rule: Rule) => {
            if (skipped(rule)) return;
            const isRoot = rule.selectors?.some((s) => /^(:root|html)$/i.test(s.trim())) ?? false;
            rule.each((node) => {
                if (node.type !== "decl" || !(node as Declaration).prop.startsWith("--")) return;
                const decl = node as Declaration;
                if (isRoot) rootVariables.set(decl.prop, decl.value.trim());
                else if (!otherVariables.has(decl.prop)) otherVariables.set(decl.prop, decl.value.trim());
            });
        });
    }
    const variables = new Map([...otherVariables, ...rootVariables]);
    const resolve = (value: string) => resolveVars(value, variables);

    // 2. Declarations by what they style.
    const colors = new Map<string, number>(); // `${role}|${hex}` → weight
    const addColor = (role: string, hex: string, weight: number) => { if (weight > 0) tally(colors, `${role}|${hex}`, weight); };
    const fonts: Partial<Record<"root" | "body" | "h1" | "h2" | "h3" | "button", FontDraft>> = {};
    const radii = new Map<number, number>();
    const buttonRadii = new Map<number, number>();
    const shadows = new Map<string, number>();
    const gaps = new Map<number, number>();
    const sectionPaddings: number[] = [];
    const fontFaces = new Set<string>();

    const apply = (target: Target, prop: string, rawValue: string) => {
        if (budget-- <= 0 || prop.startsWith("--")) return;
        const value = lightValue(resolve(rawValue)).trim();
        if (!value) return;
        if (prop === "background" || prop === "background-color" || prop === "background-image") {
            const gradient = /gradient\(/i.test(value);
            for (const hex of colorsIn(value)) {
                if (gradient) addColor("gradient", hex, 30);
                else addColor(ROLE_OF_BACKGROUND[target], hex, BACKGROUND_WEIGHT[target]);
            }
        } else if (prop === "color") {
            const hex = cssColorToHex(value);
            if (hex) {
                if (target === "link") addColor("link", hex, 300);
                else addColor("text", hex, TEXT_WEIGHT[target]);
            }
        } else if ((prop === "border-color" || prop === "border") && target === "button") {
            for (const hex of colorsIn(value)) addColor("accent", hex, 50);
        } else if (prop === "font-family" || prop === "font") {
            const draft = prop === "font" ? parseFontShorthand(value) : { family: value };
            const key = target === "link" || target === "chrome" || target === "section" || target === "other" ? null : target;
            if (draft && key) fonts[key] = { ...fonts[key], ...Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== undefined)) };
        } else if (prop === "font-size" || prop === "font-weight" || prop === "line-height" || prop === "text-transform") {
            const key = target === "link" || target === "chrome" || target === "section" || target === "other" ? null : target;
            if (!key) return;
            const field = ({ "font-size": "size", "font-weight": "weight", "line-height": "lineHeight", "text-transform": "transform" } as const)[prop];
            fonts[key] = { ...fonts[key], [field]: value };
        } else if (prop === "border-radius") {
            const first = value.split(/\s+/)[0] ?? "";
            const px = /%$/.test(first) ? null : lengthPx(first);
            if (px !== null) {
                const rounded = Math.round(Math.min(px, 999));
                tally(radii, rounded);
                if (target === "button") tally(buttonRadii, rounded);
            }
        } else if (prop === "box-shadow") {
            if (!/^(none|inherit|initial|unset)$/i.test(value)) tally(shadows, value.replace(/\s+/g, " "));
        } else if (prop === "gap" || prop === "row-gap" || prop === "column-gap" || prop === "grid-gap") {
            const px = lengthPx(value.split(/\s+/)[0] ?? "");
            if (px !== null && px > 0) tally(gaps, Math.round(px));
        } else if ((target === "section" || target === "chrome") && (prop === "padding" || prop === "padding-top" || prop === "padding-block")) {
            const px = lengthPx(value.split(/\s+/)[0] ?? "");
            if (px !== null && px > 0 && target === "section") sectionPaddings.push(Math.round(px));
        }
    };

    for (const root of roots) {
        root.walkAtRules("font-face", (rule: AtRule) => {
            rule.walkDecls("font-family", (decl) => { fontFaces.add(decl.value.trim().replace(/^["']|["']$/g, "")); });
        });
        root.walkRules((rule: Rule) => {
            if (skipped(rule)) return;
            const targets = [...new Set((rule.selectors ?? []).map(classifySelector))];
            rule.each((node) => {
                if (node.type !== "decl") return;
                const decl = node as Declaration;
                for (const target of targets) apply(target, decl.prop.toLowerCase(), decl.value);
            });
        });
    }
    for (const rule of attributeRules) for (const decl of rule.decls) apply(rule.target, decl.prop, decl.value);

    // 3. Design-token variables carry the brand colours many sites never use on body/button directly.
    for (const [name, value] of rootVariables) {
        const hex = cssColorToHex(lightValue(resolve(value)));
        if (!hex) continue;
        const role = VARIABLE_COLOR_ROLES.find(([pattern]) => pattern.test(name));
        if (role) addColor(role[1], hex, role[2]);
    }
    const themeHex = html.meta.themeColor ? cssColorToHex(html.meta.themeColor) : null;
    if (themeHex) addColor("accent", themeHex, 120);

    // 4. Typography: headings and buttons inherit the body's family when they declare none.
    const bodyDraft = { ...fonts.root, ...fonts.body };
    const bodyFamily = bodyDraft.family ? resolve(bodyDraft.family) : undefined;
    const sample = (draft: FontDraft | undefined, kind: keyof typeof FONT_DEFAULTS) =>
        toFontSample(draft && { ...draft, family: draft.family ? resolve(draft.family) : undefined }, kind, bodyFamily);

    const tallyList = (map: Map<number, number>) => [...map].map(([px, count]) => ({ px, count }));
    return {
        meta: { ...html.meta },
        colors: [...colors].map(([key, weight]) => {
            const [role, hex] = key.split("|");
            return { hex, role, weight };
        }),
        cssVariables: [...rootVariables].map(([name, value]) => ({ name, value: resolve(value) })),
        typography: {
            h1: fonts.h1 ? sample(fonts.h1, "h1") : null,
            h2: fonts.h2 ? sample(fonts.h2, "h2") : null,
            h3: fonts.h3 ? sample(fonts.h3, "h3") : null,
            body: bodyFamily ? sample(bodyDraft, "body") : null,
            button: fonts.button ? sample(fonts.button, "button") : null,
        },
        loadedFonts: [...html.fontLinkFamilies, ...fontFaces],
        radii: tallyList(radii),
        buttonRadii: tallyList(buttonRadii),
        shadows: [...shadows].map(([value, count]) => ({ value, count })),
        sectionPaddings,
        gaps: tallyList(gaps),
        logoCandidates: [],
        outline: [],
        landmarks: html.landmarks,
        textSample: html.textSample,
        images: [],
        documentHeight: 0,
        visibleTextLength: html.visibleTextLength,
        htmlHead: "",
    };
}
