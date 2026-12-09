/**
 * The M1 deterministic artifact scanner (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30 §5,
 * SDK_PLAN_REVIEW_2026-11-30 §7). Pure: input is the artifact plus its manifest, never project
 * settings (finding C-8); the preset id only decides whether the Arcade checks apply.
 *
 * Every rule is a heuristic over facts of the text — cheerio for HTML, a lexical view for JS
 * (comments out, string contents apart), declaration-level matching for CSS. Rules for slices
 * that are not built yet (Andy.site pages, D3b data lists, L1 legal links, S1 sounds) are written
 * against the marker names of the review's contracts and marked "PENDING <slice>": they fire on
 * those markers today and become meaningful when the prompt teaches them. The page and menu rules
 * follow `Andy.site` as built (andySite.ts, docs/specs/ANDY_RUNTIME.md §7).
 */
import * as cheerio from "cheerio";
import type { AnyNode, Element } from "domhandler";
import { SITE_LEGAL_SECTIONS,
    ANDY_SDK_VERSION,
    ANDY_SITE_MAX_PAGES,
    ANDY_SITE_PAGE_ID_MAX,
    ANDY_SITE_PAGE_ID_PATTERN,
    ARCADE_GAME_PRESET_IDS,
    ARCADE_ORIENTATIONS,
    ARCADE_TOUCH_BUTTONS,
    ARCADE_TOUCH_LAYOUTS,
    ARTIFACT_PROFILE_MAX_DIAGNOSTICS,
    ARTIFACT_PROFILE_VERSION,
    ARTIFACT_SCANNER_VERSION,
    artifactProfileScore,
    stripSitePageAnchors,
    type ArtifactCapability,
    type ArtifactDiagnostic,
    type ArtifactDiagnosticCode,
    type ArtifactDiagnosticSeverity,
    type ArtifactProfile,
} from "@andy-code-cat/contracts";
import { describeGeneratedJavaScriptSyntaxError } from "../generatedJavaScriptSyntax";
import { countMatches, viewJsSource, type JsSourceView } from "./jsSource";

export interface ScanArtifactInput {
    html: string;
    css: string;
    js: string;
    /** The version's manifest as stored (v1 forms today; v2 `collections` once D3b lands). */
    serviceManifest?: unknown;
    presetId?: string;
    /** The parser split an oversized form step (serviceManifestIssues). */
    manifestRepaired?: boolean;
}

// ── Registries the rules check against ─────────────────────────────────────────────────────

/** Markers the model may write. Runtime-owned attributes (data-andy-js, -open, -config…) are not here. */
const MODEL_MARKERS = new Set([
    "data-andy-form",
    // Andy.site (ANDY_RUNTIME.md §7.1)
    "data-andy-page", "data-andy-title", "data-andy-menu-toggle",
    // PENDING D3b (data lists)
    "data-andy-list", "data-andy-sort", "data-andy-limit", "data-andy-field", "data-andy-if", "data-andy-empty",
    // Legal links (siteLegal.ts): the delivery fills their address.
    "data-andy-legal",
]);
const WHERE_MARKER = /^data-andy-where-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEBAB_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PAGE_HASH = /^#\/([a-z0-9-]+)(?:\/([A-Za-z0-9_-]{1,64}))?$/;

interface CatalogueLibrary {
    id: string;
    /** Exact pinned URLs (script and stylesheet). */
    urls: string[];
    /** Recognises the library in any URL, pinned or not. */
    match: RegExp;
    /** True when the artifact references the library's global or marker. */
    used: (facts: { code: string; html: string }) => boolean;
    engine?: boolean;
}

const LIBRARIES: CatalogueLibrary[] = [
    { id: "tailwind", urls: ["https://cdn.tailwindcss.com/3.4.17"], match: /cdn\.tailwindcss\.com/, used: () => true },
    { id: "alpine", urls: ["https://cdn.jsdelivr.net/npm/alpinejs@3.15.12/dist/cdn.min.js"], match: /\/alpinejs@/, used: ({ html }) => /\sx-data\b/.test(html) },
    { id: "aos", urls: ["https://cdn.jsdelivr.net/npm/aos@2.3.4/dist/aos.js", "https://cdn.jsdelivr.net/npm/aos@2.3.4/dist/aos.css"], match: /\/aos@/, used: ({ code, html }) => /\bAOS\b/.test(code) || /\sdata-aos=/.test(html) },
    { id: "swiper", urls: ["https://cdn.jsdelivr.net/npm/swiper@12.2.0/swiper-bundle.min.js", "https://cdn.jsdelivr.net/npm/swiper@12.2.0/swiper-bundle.min.css"], match: /\/swiper@/, used: ({ code }) => /\bSwiper\b/.test(code) },
    { id: "glightbox", urls: ["https://cdn.jsdelivr.net/npm/glightbox@3.3.1/dist/js/glightbox.min.js", "https://cdn.jsdelivr.net/npm/glightbox@3.3.1/dist/css/glightbox.min.css"], match: /\/glightbox@/, used: ({ code }) => /\bGLightbox\b/.test(code) },
    { id: "chart", urls: ["https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js"], match: /\/chart\.js@/, used: ({ code }) => /\bChart\b/.test(code) },
    { id: "gsap", urls: ["https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"], match: /\/gsap@/, used: ({ code }) => /\bgsap\b/.test(code) },
    { id: "lucide", urls: ["https://cdn.jsdelivr.net/npm/lucide@0.468.0/dist/umd/lucide.min.js"], match: /\/lucide@/, used: ({ code, html }) => /\blucide\b/.test(code) || /\sdata-lucide=/.test(html) },
    { id: "matter", urls: ["https://cdn.jsdelivr.net/npm/matter-js@0.20.0/build/matter.min.js"], match: /\/matter-js@/, used: ({ code }) => /\bMatter\b/.test(code) },
    { id: "zzfx", urls: ["https://cdn.jsdelivr.net/npm/zzfx@1.4.0/ZzFXMicro.min.js"], match: /\/zzfx@/, used: ({ code }) => /\bzzfx\b/i.test(code) },
    { id: "phaser", urls: ["https://cdn.jsdelivr.net/npm/phaser@3.90.0/dist/phaser.min.js"], match: /\/phaser@|phaser(\.min)?\.js/, used: ({ code }) => /\bPhaser\b/.test(code), engine: true },
    { id: "three", urls: ["https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js"], match: /\/three@|three(\.min)?\.js/, used: ({ code }) => /\bTHREE\b/.test(code), engine: true },
    { id: "aframe", urls: ["https://aframe.io/releases/1.7.1/aframe.min.js"], match: /aframe(\.min)?\.js/, used: ({ html }) => /<a-scene\b/.test(html), engine: true },
    { id: "p5", urls: ["https://cdn.jsdelivr.net/npm/p5@2.3.0/lib/p5.min.js"], match: /\/p5@|p5(\.min)?\.js/, used: ({ code }) => /\bp5\b|\bfunction\s+setup\s*\(/.test(code), engine: true },
];
const ENGINE_GLOBAL: Record<string, string> = { phaser: "Phaser", three: "THREE", aframe: "AFRAME", p5: "p5" };
/** Engines that are not in the catalogue at all (always ENGINE_INVALID). */
const FOREIGN_ENGINE = /pixi(\.min)?\.js|babylon(\.max)?(\.min)?\.js|playcanvas|kaboom|melonjs|excalibur/i;

const ALLOWED_HOSTS = new Set([
    "cdn.jsdelivr.net", "cdn.tailwindcss.com", "aframe.io", "fonts.googleapis.com", "fonts.gstatic.com",
]);
/** Stock and placeholder image hosts: an image left on them was never resolved into a project asset. */
const MEDIA_PROVIDER_HOST = /(^|\.)(loremflickr\.com|picsum\.photos|placehold\.co|placeholder\.com|placekitten\.com|dummyimage\.com|unsplash\.com|pexels\.com|pixabay\.com|placeimg\.com|fakeimg\.pl)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus)(\?|#|$)/i;

/** PENDING S1 — the sound catalogue; until it exists SOUND_UNKNOWN cannot fire. */
const SOUND_CATALOGUE: ReadonlySet<string> | null = null;

// ── Diagnostics accumulator ─────────────────────────────────────────────────────────────────

class Findings {
    private readonly entries = new Map<string, ArtifactDiagnostic>();

    add(code: ArtifactDiagnosticCode, severity: ArtifactDiagnosticSeverity, count = 1): void {
        if (count <= 0) return;
        const key = `${code}:${severity}`;
        const existing = this.entries.get(key);
        if (existing) existing.count += count;
        else this.entries.set(key, { code, severity, count });
    }

    all(): ArtifactDiagnostic[] {
        const rank: Record<ArtifactDiagnosticSeverity, number> = { F: 0, W: 1, I: 2 };
        return [...this.entries.values()].sort((a, b) =>
            rank[a.severity] - rank[b.severity] || b.count - a.count || a.code.localeCompare(b.code));
    }
}

// ── Helpers ─────────────────────────────────────────────────────────────────────────────────

function byteLength(text: string): number {
    return Buffer.byteLength(text, "utf8");
}

/** Stable ids (focused edits) and the delivery-time page anchors are not content. */
function stripStableIds(html: string): string {
    return stripSitePageAnchors(html.replace(/\s+data-pf-id=(?:'[^']*'|"[^"]*")/g, ""));
}

function hostOf(url: string): string | null {
    try {
        return new URL(url.startsWith("//") ? `https:${url}` : url).hostname.toLowerCase();
    } catch {
        return null;
    }
}

function isAbsoluteUrl(value: string): boolean {
    return /^(https?:)?\/\//i.test(value);
}

function isPlatformMedia(value: string): boolean {
    try {
        const url = new URL(value, "https://platform.invalid");
        return url.pathname.startsWith("/p/media/");
    } catch {
        return false;
    }
}

/** Relative references a published site cannot serve (only style.css, script.js and legal/* exist). */
function isLocalFile(value: string): boolean {
    const v = value.trim();
    if (!v || v.startsWith("#") || v.startsWith("/") || isAbsoluteUrl(v)) return false;
    if (/^(mailto|tel|sms|data|blob|javascript|asset):/i.test(v)) return false;
    const path = v.replace(/^\.\//, "").split(/[?#]/)[0]!;
    return path !== "style.css" && path !== "script.js" && !path.startsWith("legal/");
}

function cssUrls(text: string): string[] {
    return [...text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)].map((m) => m[2]!.trim());
}

interface CssRule { selectors: string[]; body: string }

/** Innermost `selector { body }` blocks; at-rule wrappers are skipped by construction. */
function cssRules(css: string): CssRule[] {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const rules: CssRule[] = [];
    for (const match of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectorText = match[1]!.trim();
        if (!selectorText || selectorText.startsWith("@")) continue;
        rules.push({ selectors: selectorText.split(",").map((s) => s.trim()).filter(Boolean), body: match[2]! });
    }
    return rules;
}

const HIDES = /(?:^|;)\s*(?:opacity\s*:\s*0(?![.\d])|visibility\s*:\s*hidden|display\s*:\s*none)/i;
const SHOWS = /(?:^|;)\s*(?:opacity\s*:\s*(?:1|0?\.\d+)|visibility\s*:\s*visible|display\s*:\s*(?!none)[a-z-]+|transform\s*:\s*none)/i;
const JS_SCOPE = /^(?:html)?(?:\[data-andy-js\]|\.js\b|\.js-enabled\b|\.has-js\b)/i;

function attrsOf(element: Element): Record<string, string> {
    return element.attribs ?? {};
}

// ── The scanner ─────────────────────────────────────────────────────────────────────────────

export function scanArtifact(input: ScanArtifactInput): ArtifactProfile {
    const html = stripStableIds(input.html ?? "");
    const css = input.css ?? "";
    const js = input.js ?? "";
    const findings = new Findings();
    const $ = cheerio.load(html);
    const view = viewJsSource(js);
    const manifest = (input.serviceManifest ?? null) as { forms?: Array<{ id?: unknown; steps?: Array<{ fields?: Array<{ id?: unknown }> }> }>; collections?: unknown } | null;

    const facts = { code: view.code, html };
    const capabilities = new Set<ArtifactCapability>();

    // ── 5.1 Structure and delivery ──
    const scripts = $("script").toArray() as Element[];
    const scriptRefs = scripts.filter((el) => /(^|\/)script\.js(\?|$)/.test(attrsOf(el).src ?? ""));
    if (js.trim() || scriptRefs.length > 0) {
        const bodyChildren = $("body").children().toArray();
        const last = bodyChildren[bodyChildren.length - 1];
        const bad = scriptRefs.length !== 1
            || last !== scriptRefs[0]
            || scriptRefs.some((el) => "defer" in attrsOf(el) || "async" in attrsOf(el) || attrsOf(el).type === "module");
        if (bad) findings.add("STRUCT_SCRIPT_REF", "F");
    }

    const inlineScripts = scripts.filter((el) => {
        const attrs = attrsOf(el);
        if (attrs.src) return false;
        const type = (attrs.type ?? "").toLowerCase();
        if (type.includes("json") || type === "importmap" || type === "text/template" || type === "text/x-template") return false;
        return $(el).text().trim().length > 0;
    });
    let inlineHandlers = 0;
    $("*").each((_, node) => {
        for (const name of Object.keys(attrsOf(node as Element))) if (/^on[a-z]+$/i.test(name)) inlineHandlers++;
    });
    findings.add("STRUCT_INLINE_SCRIPT", "F", inlineScripts.length + inlineHandlers);

    const tailwind = scripts.some((el) => /cdn\.tailwindcss\.com/.test(attrsOf(el).src ?? ""));
    const styleLinks = $("link[rel~='stylesheet']").toArray().filter((el) => /(^|\/)style\.css(\?|$)/.test(attrsOf(el as Element).href ?? ""));
    const styleElements = $("style").length;
    if ((css.trim() && !tailwind && styleLinks.length !== 1) || styleLinks.length > 1 || styleElements > 0) {
        findings.add("STRUCT_STYLE_REF", "F", Math.max(1, styleElements));
    }

    let localFiles = 0;
    let externalHosts = 0;
    let providerUrls = 0;
    const referenced: Array<{ tag: string; url: string }> = [];
    $("[src], [href], [srcset], [poster]").each((_, node) => {
        const el = node as Element;
        const attrs = attrsOf(el);
        const tag = el.tagName.toLowerCase();
        for (const name of ["src", "href", "poster"] as const) {
            const value = attrs[name];
            if (!value) continue;
            if (isLocalFile(value) && !(tag === "a" && name === "href" && value.trim().startsWith("?"))) localFiles++;
            if (isAbsoluteUrl(value)) referenced.push({ tag, url: value });
        }
        if (attrs.srcset) {
            for (const candidate of attrs.srcset.split(",")) {
                const url = candidate.trim().split(/\s+/)[0] ?? "";
                if (isAbsoluteUrl(url)) referenced.push({ tag, url });
            }
        }
    });
    findings.add("STRUCT_LOCAL_FILE", "F", localFiles);

    // SEO (scanner v2, SEO_PUBLISHED_SITES.md): canonical, robots, Open Graph, twitter and JSON-LD are
    // the platform's, written at publish; the model's own are set aside there. One warning, whatever
    // the number of tags.
    const seoPlatformTags = $("link[rel~='canonical'], meta[property^='og:'], meta[name^='twitter:'], meta[name='robots'], script[type='application/ld+json']").length;
    if (seoPlatformTags > 0) findings.add("SEO_PLATFORM_TAG", "W");
    for (const url of [...cssUrls(css), ...cssUrls(html)]) if (isAbsoluteUrl(url)) referenced.push({ tag: "css", url });

    for (const { tag, url } of referenced) {
        if (tag === "a") continue; // outbound links are content, not delivery
        const host = hostOf(url);
        if (!host) continue;
        if (MEDIA_PROVIDER_HOST.test(host)) { providerUrls++; continue; }
        if (isPlatformMedia(url) || ALLOWED_HOSTS.has(host)) continue;
        externalHosts++;
    }
    findings.add("STRUCT_EXTERNAL_HOST", "F", externalHosts);
    findings.add("MEDIA_PROVIDER_URL", "F", providerUrls);

    const libraryUrls = [
        ...scripts.map((el) => attrsOf(el).src ?? ""),
        ...$("link[href]").toArray().map((el) => attrsOf(el as Element).href ?? ""),
    ].filter(Boolean);
    const loaded = new Map<string, string[]>();
    for (const url of libraryUrls) {
        const library = LIBRARIES.find((candidate) => candidate.match.test(url));
        if (!library) continue;
        loaded.set(library.id, [...(loaded.get(library.id) ?? []), url]);
        if (!library.urls.includes(url)) findings.add("STRUCT_LIB_UNPINNED", "W");
    }
    for (const id of loaded.keys()) {
        const library = LIBRARIES.find((candidate) => candidate.id === id)!;
        if (!library.used(facts)) findings.add("STRUCT_LIB_UNUSED", "W");
    }

    const moduleScripts = scripts.filter((el) => ["module", "importmap"].includes((attrsOf(el).type ?? "").toLowerCase())).length;
    const moduleStatements = countMatches(view.code, /(?:^|[;\n}])\s*(?:import\s*(?:[\w${*]|["'])|export\s+(?:default|const|let|var|function|class|async|\{|\*))/m);
    findings.add("STRUCT_MODULE", "F", moduleScripts + moduleStatements);

    if (js.trim() && describeGeneratedJavaScriptSyntaxError(js)) findings.add("JS_SYNTAX", "F");

    findings.add("SDK_REDEFINED", "F",
        countMatches(view.code, /\bwindow\s*\.\s*(?:Andy|AndyArcade)\s*=(?!=)/)
        + countMatches(view.code, /(?:^|[;\n{}])\s*(?:var|let|const|function|class)\s+(?:Andy|AndyArcade)\b/m));

    let unknownMarkers = 0;
    let invalidValues = 0;
    $("*").each((_, node) => {
        const el = node as Element;
        const attrs = attrsOf(el);
        for (const [name, value] of Object.entries(attrs)) {
            if (!name.startsWith("data-andy-")) continue;
            if (!MODEL_MARKERS.has(name) && !WHERE_MARKER.test(name)) { unknownMarkers++; continue; }
            if (name === "data-andy-form" && !KEBAB_ID.test(value)) invalidValues++;
            if (name === "data-andy-limit" && !(/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 50)) invalidValues++;
            if (name === "data-andy-sort" && !/^-?[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) invalidValues++;
            if (name === "data-andy-title" && value.length > 80) invalidValues++;
            if (name === "data-andy-legal" && !(SITE_LEGAL_SECTIONS as readonly string[]).includes(value.trim().toLowerCase())) invalidValues++;
            // SITE_MENU_INVALID at runtime: a button whose aria-controls names an existing element.
            if (name === "data-andy-menu-toggle" && (el.tagName.toLowerCase() !== "button" || !attrs["aria-controls"]
                || $("[id]").toArray().every((other) => attrsOf(other as Element).id !== attrs["aria-controls"]))) invalidValues++;
        }
    });
    findings.add("ANDY_MARKER_UNKNOWN", "F", unknownMarkers);
    findings.add("ANDY_VALUE_INVALID", "F", invalidValues);

    findings.add("STORAGE_USED", "F",
        countMatches(view.code, /\b(?:localStorage|sessionStorage|indexedDB)\b/) + countMatches(view.code, /\bdocument\s*\.\s*cookie\b/));

    const bytes = { html: byteLength(html), css: byteLength(css), js: byteLength(js) };
    if (bytes.html > 30_000) findings.add("SIZE_HTML", "W");

    const classCounts = new Map<string, number>();
    $("[class]").each((_, node) => {
        const value = (attrsOf(node as Element).class ?? "").trim();
        if (value.length > 40) classCounts.set(value, (classCounts.get(value) ?? 0) + 1);
    });
    let repeatedClassBytes = 0;
    for (const [value, count] of classCounts) if (count > 1) repeatedClassBytes += (count - 1) * value.length;
    if (repeatedClassBytes > 2_000) findings.add("CLASSLIST_REPEATED", "I");

    let repeatedGroups = 0;
    $("*").each((_, node) => {
        const parent = node as Element;
        if ($(parent).closest("[data-andy-list]").length > 0 || parent.tagName.toLowerCase() === "template") return;
        const groups = new Map<string, number>();
        for (const child of $(parent).children().toArray() as Element[]) {
            const outer = $.html(child) ?? "";
            if (byteLength(outer) <= 300) continue;
            const signature = `${child.tagName}|${(attrsOf(child).class ?? "").trim()}`;
            groups.set(signature, (groups.get(signature) ?? 0) + 1);
        }
        for (const count of groups.values()) if (count >= 6) repeatedGroups++;
    });
    findings.add("REPEATED_BLOCKS", "I", repeatedGroups);

    if (bytes.js > 0 && view.commentBytes / bytes.js > 0.15) findings.add("JS_COMMENT_SHARE", "I");

    // ── 5.2 Visibility, links, media ──
    const rules = cssRules(css);
    const jsClassAdds = new Set<string>();
    if (/classList\s*\.\s*(?:add|toggle|replace)\s*\(/.test(view.stripped)) {
        for (const literal of view.strings) for (const name of literal.split(/\s+/)) if (/^[A-Za-z_][\w-]*$/.test(name)) jsClassAdds.add(name);
    }
    const animated = new Set<string>();
    for (const rule of rules) if (/(?:^|;)\s*animation(?:-name)?\s*:/i.test(rule.body)) for (const selector of rule.selectors) animated.add(selector);
    let gated = 0;
    for (const rule of rules) {
        if (!HIDES.test(rule.body)) continue;
        for (const selector of rule.selectors) {
            const simple = /^\.([A-Za-z_][\w-]*)$/.exec(selector);
            if (!simple || JS_SCOPE.test(selector) || animated.has(selector)) continue;
            const name = simple[1]!;
            if ($(`.${name}`).length === 0) continue;
            const restoredOnlyByJs = rules.some((other) => SHOWS.test(other.body) && other.selectors.some((candidate) => {
                const restore = new RegExp(`^\\.${name}\\.([A-Za-z_][\\w-]*)$|^\\.([A-Za-z_][\\w-]*)\\s+\\.${name}$`).exec(candidate);
                const added = restore ? (restore[1] ?? restore[2])! : null;
                return added !== null && jsClassAdds.has(added) && !$(`.${name}.${added}`).length;
            }));
            if (restoredOnlyByJs) gated++;
        }
    }
    findings.add("REVEAL_JS_GATED", "F", gated);

    const aosMarkers = $("[data-aos]").length > 0 || (loaded.get("aos") ?? []).some((url) => url.endsWith(".css"));
    const aosRuns = (loaded.get("aos") ?? []).some((url) => url.endsWith(".js")) && /\bAOS\s*\.\s*init\s*\(/.test(view.code);
    if (aosMarkers && !aosRuns) findings.add("AOS_ORPHAN", "I");

    let deadLinks = 0;
    let brokenAnchors = 0;
    $("a[href]").each((_, node) => {
        // A legal link has no address of its own: each delivery points it at the site's policy.
        if (attrsOf(node as Element)["data-andy-legal"] !== undefined) return;
        const href = (attrsOf(node as Element).href ?? "").trim();
        if (href === "#" || href === "" || /^javascript:/i.test(href)) { deadLinks++; return; }
        if (href.startsWith("#") && !href.startsWith("#/")) {
            const id = decodeURIComponent(href.slice(1));
            if (!$("[id]").toArray().some((el) => attrsOf(el as Element).id === id)) brokenAnchors++;
        }
    });
    // PENDING L1 — F instead of W for links whose text is legal vocabulary, once platform legal pages exist.
    findings.add("LINK_DEAD", "W", deadLinks);
    findings.add("LINK_ANCHOR_BROKEN", "F", brokenAnchors);
    findings.add("IMG_ALT_MISSING", "W", $("img:not([alt])").length);
    findings.add("MEDIA_PLACEHOLDER_UNRESOLVED", "F", countMatches(`${html}\n${css}`, /asset:\/\/media\//));

    // ── 5.3 Forms ──
    const slotIds: string[] = [];
    let slotNotEmpty = 0;
    $("[data-andy-form], [data-pf-form-id]").each((_, node) => {
        const attrs = attrsOf(node as Element);
        slotIds.push(attrs["data-andy-form"] ?? attrs["data-pf-form-id"] ?? "");
        const inner = $(node).html() ?? "";
        if (inner.trim().length > 0) slotNotEmpty++;
    });
    const manifestForms = Array.isArray(manifest?.forms) ? manifest!.forms : [];
    const manifestFormIds = manifestForms.map((form) => String(form?.id ?? ""));
    const fieldIds = manifestForms.flatMap((form) => (form?.steps ?? []).flatMap((step) => (step?.fields ?? []).map((field) => String(field?.id ?? ""))));
    const uniqueSlots = [...new Set(slotIds)];
    findings.add("FORM_SLOT_MISSING", "F", manifestFormIds.filter((id) => !slotIds.includes(id)).length);
    findings.add("FORM_SLOT_ORPHAN", "F", uniqueSlots.filter((id) => !manifestFormIds.includes(id)).length);
    findings.add("FORM_SLOT_DUPLICATED", "F", uniqueSlots.filter((id) => slotIds.filter((other) => other === id).length > 1).length);
    findings.add("FORM_SLOT_NOT_EMPTY", "F", slotNotEmpty);

    const formElements = $("form").length;
    const textLike = $("input, textarea, select").toArray().filter((el) => {
        const element = el as Element;
        if ($(element).closest("[data-andy-form], [data-pf-form-id]").length > 0) return false;
        if (element.tagName.toLowerCase() !== "input") return true;
        const type = (attrsOf(element).type ?? "text").toLowerCase();
        return ["text", "email", "tel", "url", "number", "date"].includes(type);
    }).length;
    const looseControls = formElements === 0 && textLike >= 2 ? 1 : 0;
    const submitHandlers = countMatches(view.stripped, /addEventListener\s*\(\s*['"`]submit['"`]/) + countMatches(view.stripped, /\.onsubmit\s*=(?!=)/);
    const unmanaged = formElements + looseControls;
    findings.add("FORM_UNMANAGED", "F", unmanaged + submitHandlers);
    const managed = uniqueSlots.filter((id) => manifestFormIds.includes(id)).length;
    if (managed > 0 && unmanaged > 0) findings.add("MIXED_FORM", "F");
    if (input.manifestRepaired) findings.add("FORM_MANIFEST_REPAIRED", "I");
    if (uniqueSlots.length > 0) {
        const watched = new Set([...uniqueSlots, ...fieldIds].filter(Boolean));
        let queried = 0;
        for (const literal of view.strings) {
            if (/data-(?:andy-form|pf-form-id)/.test(literal)) { queried++; continue; }
            const trimmed = literal.trim();
            if (watched.has(trimmed) && /getElementById|getElementsByName/.test(view.stripped)) { queried++; continue; }
            for (const id of watched) {
                if (new RegExp(`#${id}(?![\\w-])|\\[name=['"]?${id}['"]?\\]`).test(literal)) { queried++; break; }
            }
        }
        findings.add("FORM_SLOT_QUERIED", "W", queried);
    }
    if (managed > 0) capabilities.add("forms");

    // ── 5.4 Site, pages (Andy.site, ANDY_RUNTIME.md §7), data (PENDING D3b: contract markers) ──
    const menuToggles = $("[data-andy-menu-toggle]").toArray() as Element[];
    const navScope = $("header, nav");
    const navToggleInJs = /classList\s*\.\s*(?:toggle|add|remove)\s*\(|setAttribute\s*\(\s*['"]aria-expanded|\.hidden\s*=|style\s*\.\s*display\s*=/.test(view.stripped)
        && view.strings.some((literal) => /(?:^|[\s.#-])(?:nav|menu|burger|hamburger|navbar|mobile-menu|nav-toggle|menu-toggle|nav-links|menu-btn|nav-menu)\b/i.test(literal));
    const customToggle = navScope.length > 0 && navToggleInJs && navScope.find("button, [role='button'], .hamburger, .burger, .menu-toggle, .nav-toggle").length > 0;
    if (customToggle && menuToggles.length === 0) {
        findings.add("NAV_TOGGLE_CUSTOM", "W");
        if (!/aria-expanded/.test(html) && !/aria-expanded/.test(view.stripped)) findings.add("NAV_TOGGLE_NO_ARIA", "W");
    }
    if (menuToggles.length > 0) {
        capabilities.add("ui");
        const sameControl = menuToggles.some((el) => {
            const attrs = attrsOf(el);
            const handles = [attrs.id ? `#${attrs.id}` : "", ...(attrs.class ?? "").split(/\s+/).filter(Boolean).map((c) => `.${c}`)].filter(Boolean);
            return handles.some((handle) => view.strings.some((literal) => literal.includes(handle)) || (handle.startsWith("#") && view.strings.includes(handle.slice(1))));
        });
        if (sameControl && navToggleInJs) findings.add("MIXED_MENU", "F");
    }
    if (/\b(?:scrollIntoView|scrollTo)\s*\(/.test(view.code) && view.strings.some((literal) => /href|^a\[|^#/.test(literal))) {
        findings.add("SCROLL_JS_REDUNDANT", "I");
    }

    const pageElements = $("[data-andy-page]").toArray() as Element[];
    const pageIds = pageElements.map((el) => attrsOf(el)["data-andy-page"] ?? "");
    findings.add("SITE_PAGE_ID_INVALID", "F", pageIds.filter((id) => !ANDY_SITE_PAGE_ID_PATTERN.test(id) || id.length > ANDY_SITE_PAGE_ID_MAX).length);
    // At most ANDY_SITE_MAX_PAGES: the runtime refuses the rest (SITE_PAGE_INVALID).
    findings.add("ANDY_VALUE_INVALID", "F", Math.max(0, pageElements.length - ANDY_SITE_MAX_PAGES));
    findings.add("SITE_PAGE_DUPLICATED", "F", [...new Set(pageIds)].filter((id) => pageIds.filter((other) => other === id).length > 1).length);
    const parents = new Set(pageElements.map((el) => el.parent as AnyNode | null));
    const nested = pageElements.filter((el) => $(el).parents("[data-andy-page]").length > 0).length;
    // Pages are sections of <main> sharing one parent; a page inside a page is refused.
    const outsideMain = pageElements.length > 0 && pageElements.some((el) => (el.parent as Element | null)?.tagName?.toLowerCase() !== "main") ? 1 : 0;
    const looseParents = nested === 0 && (parents.size > 1 || outsideMain === 1) ? 1 : 0;
    findings.add("SITE_PAGE_NESTED", "F", nested + looseParents);
    if (pageElements.length === 1) findings.add("SITE_PAGE_SINGLE", "W");
    const pageLinks = $("a[href^='#/']").toArray().map((el) => (attrsOf(el as Element).href ?? "").trim());
    let unknownPageLinks = 0;
    const linkedPages = new Set<string>();
    for (const href of pageLinks) {
        const match = PAGE_HASH.exec(href);
        if (!match || !pageIds.includes(match[1]!)) { unknownPageLinks++; continue; }
        linkedPages.add(match[1]!);
    }
    findings.add("SITE_LINK_UNKNOWN_PAGE", "F", unknownPageLinks);
    findings.add("SITE_PAGE_UNREACHABLE", "W", pageIds.slice(1).filter((id) => !linkedPages.has(id)).length);
    if (pageElements.length > 0) {
        capabilities.add("site-pages");
        // "write no routing, no show/hide code, and never hide a page in CSS" (ANDY_SITE_PROMPT_BLOCK).
        const pageClasses = new Set(pageElements.flatMap((el) => (attrsOf(el).class ?? "").split(/\s+/).filter(Boolean)));
        const hidesPageInCss = rules.some((rule) => HIDES.test(rule.body) && rule.selectors.some((selector) =>
            (/data-andy-page/.test(selector) && !/\[hidden\]/.test(selector))
            || [...pageClasses].some((name) => new RegExp(`^\\.${name}(?:\\:not\\([^)]*\\))?$`).test(selector))));
        const showHideJs = view.strings.some((literal) => /data-andy-page/.test(literal)) && /\.hidden\s*=|style\s*\.\s*display\s*=|classList\s*\.\s*(?:add|remove|toggle)\s*\(/.test(view.stripped);
        if (/\blocation\s*\.\s*hash\b/.test(view.code) || /['"`](?:hashchange|popstate)['"`]/.test(view.stripped) || /\bon(?:hashchange|popstate)\s*=/.test(view.code)
            || hidesPageInCss || showHideJs) {
            findings.add("MIXED_ROUTING", "F");
        }
    }

    const collections = readCollections(manifest?.collections);
    const lists = $("[data-andy-list]").toArray() as Element[];
    if (lists.length > 0) capabilities.add("data-lists");
    for (const list of lists) {
        const attrs = attrsOf(list);
        const collection = collections.get(attrs["data-andy-list"] ?? "");
        if (!collection) { findings.add("DATA_LIST_UNDECLARED", "F"); continue; }
        const templates = $(list).children("template");
        if (templates.length !== 1) findings.add("DATA_TEMPLATE_MISSING", "F");
        const checks: Array<{ path: string; needsIndex: boolean }> = [];
        if (attrs["data-andy-sort"]) checks.push({ path: attrs["data-andy-sort"].replace(/^-/, ""), needsIndex: true });
        for (const [name] of Object.entries(attrs)) if (WHERE_MARKER.test(name)) checks.push({ path: name.slice("data-andy-where-".length), needsIndex: true });
        const inner = cheerio.load(templates.first().html() ?? "", null, false);
        inner("[data-andy-field], [data-andy-if]").each((_, node) => {
            const a = attrsOf(node as Element);
            if (a["data-andy-field"]) checks.push({ path: a["data-andy-field"], needsIndex: false });
            if (a["data-andy-if"]) checks.push({ path: a["data-andy-if"], needsIndex: false });
        });
        for (const check of checks) {
            const verdict = resolveFieldPath(collections, collection, check.path);
            if (!verdict) findings.add("DATA_FIELD_UNKNOWN", "F");
            else if (check.needsIndex && !verdict.indexed) findings.add("DATA_NOT_INDEXED", "F");
        }
    }
    findings.add("DATA_SEED_INVALID", "F", seedProblems(collections));
    if (lists.length > 0 && /\[\s*\{[^\]]*\}\s*,\s*\{[^\]]*\}\s*,\s*\{/.test(view.stripped) && /\binnerHTML\b|\bappendChild\s*\(|\binsertAdjacentHTML\s*\(/.test(view.code)) {
        findings.add("MIXED_DATA", "W");
    }

    // ── 5.5 Arcade ──
    const arcadeCode = /\bAndyArcade\b|\bAndy\s*\.\s*arcade\b/.test(view.code);
    const arcadeApplies = arcadeCode || (input.presetId !== undefined && (ARCADE_GAME_PRESET_IDS as readonly string[]).includes(input.presetId));
    let arcade: ArtifactProfile["arcade"];
    const api = String.raw`(?:AndyArcade|Andy\s*\.\s*arcade)\s*\.\s*`;
    if (arcadeApplies) {
        capabilities.add("arcade");
        const configureAt = view.stripped.search(new RegExp(`${api}configure\\s*\\(`));
        let touch: string | null = null;
        if (configureAt < 0) {
            findings.add("ARCADE_CONFIGURE_MISSING", "F");
        } else {
            const args = view.stripped.slice(configureAt, configureAt + 600);
            const touchValue = /touch\s*:\s*['"`]([^'"`]*)['"`]/.exec(args)?.[1];
            const orientation = /orientation\s*:\s*['"`]([^'"`]*)['"`]/.exec(args)?.[1];
            const buttons = /buttons\s*:\s*\[([^\]]*)\]/.exec(args)?.[1];
            let invalid = 0;
            if (touchValue !== undefined && !(ARCADE_TOUCH_LAYOUTS as readonly string[]).includes(touchValue)) invalid++;
            if (orientation !== undefined && !(ARCADE_ORIENTATIONS as readonly string[]).includes(orientation)) invalid++;
            if (buttons !== undefined) {
                const values = [...buttons.matchAll(/['"`]([^'"`]*)['"`]/g)].map((m) => m[1]!);
                if (values.length > 4 || values.some((value) => !(ARCADE_TOUCH_BUTTONS as readonly string[]).includes(value))) invalid++;
            }
            findings.add("ARCADE_CONFIG_INVALID", "F", invalid);
            touch = touchValue ?? "dpad";
        }
        const usesLoop = new RegExp(`${api}loop\\s*\\(`).test(view.stripped);
        arcade = { touch, usesLoop };

        const touchListeners = countMatches(view.stripped, /['"`]touch(?:start|move|end)['"`]/) + countMatches(view.code, /\bontouch(?:start|move|end)\s*=/);
        const touchElements = $("[id], [class]").toArray().filter((el) => {
            const a = attrsOf(el as Element);
            return /(?:^|[\s_-])(?:d-?pad|joystick|touch-?(?:btn|button|control|controls|pad)|virtual-?(?:pad|button|joystick)|mobile-?controls?)(?:$|[\s_-])/i.test(`${a.id ?? ""} ${a.class ?? ""}`);
        }).length;
        if (touch !== "pointer") findings.add("TOUCH_CONTROLS_CUSTOM", "F", touchListeners + touchElements);
        findings.add("GAMEPAD_API_USED", "F", countMatches(view.code, /\bgetGamepads\b/) + countMatches(view.stripped, /['"`]gamepad(?:dis)?connected['"`]/));

        const keyText = `${view.strings.join(" ")}`;
        const has = (pattern: RegExp) => pattern.test(keyText);
        const movement = has(/\bArrow(?:Up|Down|Left|Right)\b|\bKey[WASD]\b/);
        const missingKeys = (movement && !(has(/\bArrowLeft\b/) && has(/\bArrowRight\b/) && has(/\bKey[AD]\b|^[ad]$/m)))
            || !(/(^|\s)Space(\s|$)/.test(keyText) || view.strings.includes(" "))
            || !has(/\bEnter\b/)
            || !(has(/\bKeyP\b/) || view.strings.includes("p") || view.strings.includes("P"))
            || !/\bwindow\s*\.\s*(?:addEventListener\s*\(\s*['"`]keydown|onkeydown\s*=)/.test(view.stripped);
        if (missingKeys) findings.add("ARCADE_KEYS_INCOMPLETE", "W");
        const onPause = new RegExp(`${api}on\\s*\\(\\s*['"\`]pause['"\`]`).test(view.stripped);
        const onResume = new RegExp(`${api}on\\s*\\(\\s*['"\`]resume['"\`]`).test(view.stripped);
        if (!onPause || !onResume) findings.add("ARCADE_PAUSE_HOOK_MISSING", "W");
        if (!usesLoop && !/['"`]visibilitychange['"`]/.test(view.stripped)) findings.add("ARCADE_NO_VISIBILITY_PAUSE", "W");

        const engines = [...loaded.keys()].filter((id) => LIBRARIES.find((library) => library.id === id)?.engine);
        if (/getContext\s*\(\s*['"`]2d['"`]/.test(view.stripped) && engines.length === 0 && !new RegExp(`${api}fit\\s*\\(`).test(view.stripped)) {
            findings.add("ARCADE_FIT_MISSING", "W");
        }

        const submitCalls = countMatches(view.stripped, new RegExp(`${api}submitScore\\s*\\(`));
        if (submitCalls > 0) capabilities.add("leaderboard");
        if (submitCalls === 0 && /\bscore\b/i.test(view.code)) findings.add("ARCADE_SCORE_SUBMIT", "W");
        else if (submitCalls > 1) findings.add("ARCADE_SCORE_SUBMIT", "I");

        const saveCalls = [...view.stripped.matchAll(new RegExp(`${api}(?:save|load|remove)\\s*\\(`, "g"))];
        if (saveCalls.length > 0) capabilities.add("saves");
        let uncaught = 0;
        for (const call of saveCalls) {
            const at = call.index ?? 0;
            const after = view.stripped.slice(at, at + 500);
            const before = view.stripped.slice(Math.max(0, at - 2_000), at);
            const caught = /\.catch\s*\(/.test(after.split(/;\s*\n/)[0] ?? after)
                || /\.then\s*\([^;]*,[^;]*\)/.test(after.split(";")[0] ?? "")
                || (/await\s*$/.test(before) && /\btry\s*\{/.test(before) && /\bcatch\b/.test(after));
            if (!caught) uncaught++;
        }
        findings.add("ARCADE_SAVE_NO_CATCH", "W", uncaught);

        if (/\brequestAnimationFrame\s*\(/.test(view.code) && !usesLoop && engines.length === 0
            && !/\baccumulator\b|\bacc\s*[+-]=|while\s*\(\s*\w+\s*>=\s*\w+/.test(view.code)) {
            findings.add("LOOP_NO_FIXED_STEP", "W");
        }

        findings.add("AUDIO_FILE_USED", "F",
            $("audio").length + countMatches(view.code, /\bnew\s+Audio\s*\(/) + view.strings.filter((literal) => AUDIO_EXT.test(literal.trim())).length);
        if (SOUND_CATALOGUE) {
            // PENDING S1 — literal names passed to the platform sound API.
            for (const call of view.stripped.matchAll(new RegExp(`${api}sfx\\s*\\(\\s*['"\`]([^'"\`]+)['"\`]`, "g"))) {
                capabilities.add("sound");
                if (!SOUND_CATALOGUE.has(call[1]!)) findings.add("SOUND_UNKNOWN", "F");
            }
        }

        const foreign = libraryUrls.some((url) => FOREIGN_ENGINE.test(url));
        const enginePinnedWrong = engines.some((id) => (loaded.get(id) ?? []).some((url) => !LIBRARIES.find((library) => library.id === id)!.urls.includes(url)));
        if (engines.length > 1 || engines.includes("p5") || foreign || enginePinnedWrong) findings.add("ENGINE_INVALID", "F");
        for (const id of engines) {
            const global = ENGINE_GLOBAL[id];
            if (!global || id === "aframe") continue;
            const guarded = new RegExp(`typeof\\s+${global}\\b|window\\s*\\.\\s*${global}\\b|!\\s*${global}\\b|${global}\\s*===?\\s*undefined`).test(view.code);
            if (!guarded) findings.add("ENGINE_NO_GUARD", "W");
        }

        const chrome = $("nav, footer, form, iframe, input").length
            + $("a[href]").toArray().filter((el) => !(attrsOf(el as Element).href ?? "").trim().startsWith("#")).length;
        findings.add("ARCADE_PAGE_CHROME", "F", chrome);
        if ($("noscript").length === 0) findings.add("ARCADE_NOSCRIPT_MISSING", "I");
    }

    // ── Profile ──
    const globals: Array<"Andy" | "AndyArcade"> = [];
    if (/\bAndy\s*\.\s*[A-Za-z_$]/.test(view.code)) globals.push("Andy");
    if (/\bAndyArcade\b/.test(view.code)) globals.push("AndyArcade");
    const usesMarkers = uniqueSlots.length > 0 || pageElements.length > 0 || lists.length > 0 || menuToggles.length > 0;
    const sdk = globals.length > 0 || usesMarkers ? { major: ANDY_SDK_VERSION, globals } : null;

    const diagnostics = findings.all();
    const counts = { fail: 0, warn: 0, info: 0 };
    for (const entry of diagnostics) {
        if (entry.severity === "F") counts.fail += entry.count;
        else if (entry.severity === "W") counts.warn += entry.count;
        else counts.info += entry.count;
    }

    return {
        version: ARTIFACT_PROFILE_VERSION,
        scannerVersion: ARTIFACT_SCANNER_VERSION,
        sdk,
        capabilities: [...capabilities],
        forms: { managed, unmanaged },
        pages: pageElements.length,
        ...(arcade ? { arcade } : {}),
        bytes,
        counts,
        score: artifactProfileScore(diagnostics),
        diagnostics: diagnostics.slice(0, ARTIFACT_PROFILE_MAX_DIAGNOSTICS),
    };
}

// ── D3b manifest v2 collections (PENDING D3b: read when present, never required) ─────────────

interface CollectionField { id: string; type: string; indexed: boolean; required: boolean; options: string[] | null; collection: string | null }
interface Collection { id: string; fields: Map<string, CollectionField>; seed: Array<Record<string, unknown>> }

function readCollections(raw: unknown): Map<string, Collection> {
    const map = new Map<string, Collection>();
    if (!Array.isArray(raw)) return map;
    for (const entry of raw) {
        const candidate = entry as { id?: unknown; fields?: unknown; seed?: unknown };
        if (typeof candidate?.id !== "string") continue;
        const fields = new Map<string, CollectionField>();
        if (Array.isArray(candidate.fields)) {
            for (const field of candidate.fields as Array<Record<string, unknown>>) {
                if (typeof field?.id !== "string") continue;
                fields.set(field.id, {
                    id: field.id,
                    type: typeof field.type === "string" ? field.type : "text",
                    indexed: field.indexed === true,
                    required: field.required === true,
                    options: Array.isArray(field.options) ? field.options.map(String) : null,
                    collection: typeof field.collection === "string" ? field.collection : null,
                });
            }
        }
        // Stored seeds are `{ key, values: [{ field, value }] }` (service-manifest-v2); read them flat.
        const seed = (Array.isArray(candidate.seed) ? candidate.seed as Array<Record<string, unknown>> : []).map((record) => {
            if (!record || !Array.isArray(record.values)) return record;
            const flat: Record<string, unknown> = { key: record.key };
            for (const pair of record.values as Array<{ field?: unknown; value?: unknown }>) {
                if (typeof pair?.field === "string") flat[pair.field] = pair.value;
            }
            return flat;
        });
        map.set(candidate.id, { id: candidate.id, fields, seed });
    }
    return map;
}

/** `field` or `ref.field` (one level, only through a `ref`); `key` is always a field. */
function resolveFieldPath(collections: Map<string, Collection>, collection: Collection, path: string): { indexed: boolean } | null {
    const parts = path.split(".");
    if (parts.length > 2) return null;
    if (parts.length === 1) {
        if (parts[0] === "key") return { indexed: true };
        const field = collection.fields.get(parts[0]!);
        return field ? { indexed: field.indexed } : null;
    }
    const ref = collection.fields.get(parts[0]!);
    if (!ref || ref.type !== "ref" || !ref.collection) return null;
    const target = collections.get(ref.collection);
    if (!target) return null;
    if (parts[1] === "key") return { indexed: false };
    return target.fields.has(parts[1]!) ? { indexed: false } : null;
}

function seedProblems(collections: Map<string, Collection>): number {
    let problems = 0;
    for (const collection of collections.values()) {
        const keys = new Set<string>();
        for (const record of collection.seed) {
            const key = record?.key;
            if (typeof key !== "string" || !KEBAB_ID.test(key) || key.length > 48 || keys.has(key)) { problems++; continue; }
            keys.add(key);
        }
        for (const record of collection.seed) {
            for (const field of collection.fields.values()) {
                const value = record?.[field.id];
                if (value === undefined || value === null || value === "") {
                    if (field.required) problems++;
                    continue;
                }
                const ok = (() => {
                    switch (field.type) {
                        case "number": return typeof value === "number";
                        case "boolean": return typeof value === "boolean";
                        case "date": return typeof value === "string" && !Number.isNaN(Date.parse(value));
                        case "enum": return typeof value === "string" && (field.options ?? []).includes(value);
                        case "url": return typeof value === "string" && /^https?:\/\//.test(value);
                        case "ref": {
                            const target = field.collection ? collections.get(field.collection) : undefined;
                            return typeof value === "string" && !!target && target.seed.some((other) => other?.key === value);
                        }
                        default: return typeof value === "string" && value.length <= 2_000;
                    }
                })();
                if (!ok) problems++;
            }
            for (const name of Object.keys(record ?? {})) if (name !== "key" && !collection.fields.has(name)) problems++;
        }
    }
    return problems;
}

/** Convenience for callers that hold a JsSourceView already (tests). */
export type { JsSourceView };
