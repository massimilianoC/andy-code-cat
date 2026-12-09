import { ANDY_DATA_PROMPT_BLOCK, ANDY_LEGAL_PROMPT_BLOCK, ANDY_SITE_PROMPT_BLOCK, ARCADE_GAME_PRESET_IDS, presetUsesSiteData } from "@andy-code-cat/contracts";
import { PRESET_MAP, type ProjectPreset } from "../../domain/entities/ProjectPreset";
import type { ProjectAsset } from "../../domain/entities/ProjectAsset";
import type { AssetEnrichmentTrace } from "../../domain/entities/AssetEnrichmentTrace";
import { describeDatasetColumn } from "../datasets/datasetDigest";
import { FORMAT_HINT_RULES } from "../prompting/formatHintRules";
import { env } from "../../config";
import type { ResolvedBrandContext } from "../use-cases/ResolveBrandContext";
import type { ResolvedBrandDocument } from "../use-cases/ResolveBrandDocumentContext";
import type { BrandAssetScope, BrandAssetPolicy } from "../../domain/entities/BrandAsset";

/** Default per-asset fragment budget. Tuned so 3 assets fit comfortably under the 50 KB Layer D max. */
const ASSET_FRAGMENT_DEFAULT_BUDGET = 8_000;

/**
 * Render the per-asset Layer D fragment.
 *
 * This is the SINGLE source of truth for how an enriched asset is serialised into
 * Layer D text. It is deterministic — same trace in → same fragment out — and
 * intentionally has no global state. The output is cached on the trace itself
 * (`AssetEnrichmentTrace.renderedFragment`) by `buildEnrichmentTrace()` so that
 * every consumer (VibePrefill brief pass, OptimizePrompt, Project Mode generation)
 * uses the exact same text without recomputing.
 *
 * Output format:
 *   ---
 *   Asset: <distilledTitle>
 *   Type: <assetKind>
 *   Summary: <distilledSummary>
 *   ...brief / palette / visual / signals / structured data...
 *   ---
 */
export function renderAssetLayerDFragment(
    trace: AssetEnrichmentTrace,
    opts?: { maxChars?: number },
): string {
    const maxChars = opts?.maxChars ?? ASSET_FRAGMENT_DEFAULT_BUDGET;
    const lines: string[] = [
        `Asset: ${trace.distilledTitle}`,
        `Type: ${trace.assetKind}`,
    ];

    if (trace.distilledSummary) {
        lines.push(`Summary: ${trace.distilledSummary}`);
    }

    const brief = trace.documentBrief;
    if (brief) {
        if (brief.purposeSentence) lines.push(`Purpose: ${brief.purposeSentence}`);
        if (brief.contentSummary) lines.push(`Content: ${brief.contentSummary}`);
        if (brief.detectedBrandName) lines.push(`Brand: ${brief.detectedBrandName}`);
        if (brief.toneLabel) lines.push(`Tone: ${brief.toneLabel}`);
        if (brief.targetAudience) lines.push(`Audience: ${brief.targetAudience}`);
        if (brief.mainArgumentOrValue) lines.push(`Main value: ${brief.mainArgumentOrValue}`);
        if (brief.keyMessages.length > 0) {
            lines.push("Key messages:");
            brief.keyMessages.forEach((m) => lines.push(`- ${m}`));
        }
        if (brief.ctaText) lines.push(`Call to action: ${brief.ctaText}`);
    } else if (trace.textLayer?.extractedTextSnippet) {
        lines.push(`Text preview (analysis pending): ${trace.textLayer.extractedTextSnippet.slice(0, 1500)}`);
    }

    const palette = trace.colorPalette;
    const visual = trace.visualAnalysis;
    const signals = trace.designSignals;
    if (palette && palette.dominantNames.length > 0) {
        lines.push(`Color palette: ${palette.dominantNames.join(", ")}`);
    }
    if (visual?.moodLabel) lines.push(`Mood: ${visual.moodLabel}`);
    if (visual?.sceneDescription) lines.push(`Scene: ${visual.sceneDescription}`);
    if (signals?.suggestedWebUse && signals.suggestedWebUse.length > 0) {
        lines.push(`Design signals: ${signals.suggestedWebUse.join(", ")}`);
    }

    if (trace.distilledTags.length > 0) {
        lines.push(`Tags: ${trace.distilledTags.join(", ")}`);
    }

    // Structured data: spreadsheets and presentations.
    // Truncation is per-fragment using its own budget — deterministic, independent of
    // sibling assets present in the same Layer D render.
    const sd = trace.structuredData;
    if (sd?.dataset) {
        lines.push(`Structured dataset (${sd.dataset.sourceFormat}):`);
        lines.push(`Global facts: ${sd.dataset.facts.rowCount} rows, ${sd.dataset.facts.columnCount} columns, ${sd.dataset.facts.numericColumnCount} numeric, ${sd.dataset.facts.categoricalColumnCount} categorical, ${sd.dataset.facts.dateColumnCount} date`);
        for (const table of sd.dataset.tables.slice(0, 2)) {
            const visibleHeaders = table.sampleHeaders.slice(0, 8).join(", ");
            const measureHints = table.columns
                .filter((column) => column.valueType === "number")
                .slice(0, 5)
                .map((column) => column.label || column.key)
                .join(", ");
            const dimensionHints = table.columns
                .filter((column) => column.valueType === "string" || column.valueType === "date" || column.valueType === "boolean")
                .slice(0, 5)
                .map((column) => column.label || column.key)
                .join(", ");

            lines.push(`Table "${table.name}" — ${table.rowCount} rows — ${table.columnCount} columns`);
            if (visibleHeaders) lines.push(`Headers: ${visibleHeaders}`);
            if (measureHints) lines.push(`Measures: ${measureHints}`);
            if (dimensionHints) lines.push(`Dimensions: ${dimensionHints}`);
            // Column digest (DATA_IMPORT_ENGINE.md): what each column holds, so the page can be
            // designed on the data without its rows.
            const digest = table.columns.slice(0, 12).map(describeDatasetColumn).filter(Boolean);
            if (digest.length > 0) {
                lines.push("Columns:");
                digest.forEach((line) => lines.push(`- ${line}`));
            }
            if (table.sampleRows.length > 0) {
                const previewRows = table.sampleRows
                    .slice(0, 3)
                    .map((row) => row.slice(0, 8).join(" | "))
                    .join("\n");
                lines.push("Sample rows:");
                lines.push(previewRows);
            }
            if (lines.join("\n").length >= maxChars) break;
        }
        if (sd.dataset.limitations && sd.dataset.limitations.length > 0) {
            lines.push(`Limitations: ${sd.dataset.limitations.slice(0, 3).join(" | ")}`);
        }
        // Inject llmAppendix inline so the generator sees analytical signals
        // in the same per-asset block, not buried in a global appendix.
        const app = sd.dataset.llmAppendix;
        if (app) {
            if (app.analyticalSummary) {
                lines.push(`Analytical summary: ${app.analyticalSummary}`);
            }
            if (app.keySignals.length > 0) {
                lines.push(`Key signals: ${app.keySignals.slice(0, 6).join(" | ")}`);
            }
            if (app.suggestedQuestions.length > 0) {
                lines.push("Questions this dataset can answer for the page:");
                app.suggestedQuestions.slice(0, 5).forEach((q) => lines.push(`- ${q}`));
            }
            if (app.cautions.length > 0) {
                lines.push(`Grounding cautions: ${app.cautions.slice(0, 3).join(" | ")}`);
            }
        }
    } else if (sd?.sheets && sd.sheets.length > 0) {
        lines.push(`Structured data (${sd.sheets.length} sheet${sd.sheets.length > 1 ? "s" : ""}):`);
        for (const sheet of sd.sheets) {
            const headerLine = `Sheet "${sheet.name}" — ${sheet.rowCount} rows — columns: ${sheet.columnHeaders
                .map((h, i) => `${h}[${sheet.columnTypes[i] ?? "text"}]`)
                .join(", ")}`;
            lines.push(headerLine);
            const current = lines.join("\n").length;
            const csvBudget = Math.max(200, maxChars - current - 80);
            const csvTruncated = sheet.csvBlock.length > csvBudget
                ? `${sheet.csvBlock.slice(0, csvBudget)}\n...(truncated)`
                : sheet.csvBlock;
            lines.push("```csv");
            lines.push(csvTruncated);
            lines.push("```");
            if (lines.join("\n").length >= maxChars) break;
        }
    } else if (sd?.slides && sd.slides.length > 0) {
        lines.push(`Presentation (${sd.slides.length} slides):`);
        for (const slide of sd.slides.slice(0, 20)) {
            const title = slide.title ?? "(untitled)";
            const body = slide.body.slice(0, 200);
            lines.push(`  Slide ${slide.index}: ${title}${body ? ` — ${body}` : ""}`);
            if (lines.join("\n").length >= maxChars) break;
        }
    }

    return `---\n${lines.join("\n")}\n---`;
}

/**
 * TemplateResolution — the output of Layer Φ (VibeClassify) or an explicit user selection.
 * Used by Layer T to decide what to inject between Layer B and Layer C.
 */
export interface TemplateResolution {
    /** Preset id from the PRESET_MAP (takes priority over everything). */
    presetId?: string | null;
    /** User-template id from the user_templates collection. */
    userTemplateId?: string | null;
    /** Canonical format hint key — fallback when no full preset/template matched. */
    formatHint?: import("@andy-code-cat/contracts").FormatHint | null;
    confidence: number;
    reasoning: string;
    source: "layer_phi" | "user_explicit" | "guided_form";
}

const LANGUAGE_NAMES: Record<string, string> = {
    en: "English",
    it: "Italian",
    fr: "French",
    de: "German",
    es: "Spanish",
    pt: "Portuguese",
    nl: "Dutch",
    pl: "Polish",
    ru: "Russian",
    zh: "Chinese",
    ja: "Japanese",
    ko: "Korean",
    ar: "Arabic",
    tr: "Turkish",
    sv: "Swedish",
    da: "Danish",
    fi: "Finnish",
    nb: "Norwegian",
    cs: "Czech",
    ro: "Romanian",
    hu: "Hungarian",
    el: "Greek",
    he: "Hebrew",
    uk: "Ukrainian",
    vi: "Vietnamese",
    th: "Thai",
};

/**
 * Layer L — Output language directive.
 * Injected immediately after Layer A (base constraints) and before Layer B (preset).
 * Only present when an explicit output language is resolved (never injected in Project Mode).
 */
export function buildLanguageLayer(bcp47: string): string {
    const code = bcp47.toLowerCase().split("-")[0]!;
    const name = LANGUAGE_NAMES[code] ?? bcp47;
    return [
        "## LAYER L — OUTPUT LANGUAGE",
        "",
        `Produce all user-visible copy, labels, navigation, headings, body text,`,
        `calls-to-action, and placeholder content in: **${name}** (${code}).`,
        "",
        "This directive applies to all text in the generated artifact.",
        "It overrides any language implied by template names or style labels.",
    ].join("\n");
}

/**
 * Layer V — deterministic service capability contract.
 *
 * This is structural protocol, not template craft: Layer S may advise which
 * fields make a good form, while Layer V alone owns the slot/envelope rules.
 */
function isArcadeGamePreset(presetId: string | null | undefined): boolean {
    return Boolean(presetId) && (ARCADE_GAME_PRESET_IDS as readonly string[]).includes(presetId as string);
}

export function buildServiceContractLayer(input: {
    presetId?: string | null;
    enabledCapabilities?: readonly "forms"[];
}): string {
    // Owner decision 2026-11-30: a form, when present, is always an active platform form — the
    // contract reaches every preset, except Arcade games, which are one screen without forms.
    const formsEnabled = !isArcadeGamePreset(input.presetId) || input.enabledCapabilities?.includes("forms");
    if (!formsEnabled) return "";
    // Site data (D3b): presets that keep repeated content as project records declare collections
    // in the same manifest, version 2.
    const data = presetUsesSiteData(input.presetId);

    return [
        "## LAYER V — DECLARATIVE SERVICE CONTRACT",
        "The platform form runtime is available. Declare service intent; never implement delivery infrastructure.",
        "",
        "FORM OWNERSHIP:",
        "- For each operational form, artifacts.html contains exactly one EMPTY slot whose value is that form's id: form id 'contact' -> <div data-andy-form='contact'></div>.",
        "- Do not render duplicate controls for that form and do not create a custom submission handler.",
        "- artifacts.js MUST NOT query the slot, register form listeners, construct mailto URIs, call endpoints, or reproduce platform runtime code.",
        "- The platform compiler owns controls, validation, privacy text, recipient and delivery behavior.",
        "- The declarative slot plus serviceManifest is the complete implementation expected from you; platform runtime preparation happens after generation.",
        "- Never emit an endpoint, recipient email, credential, SMTP setting, retention value, or legal claim.",
        "",
        "TOP-LEVEL RESPONSE FIELD:",
        data
            ? "- serviceManifest must be service-manifest-v2 when a form or a data collection is present (forms and collections in the same manifest, the other one null); otherwise return null."
            : "- serviceManifest must be service-manifest-v1 when an operational form is present; otherwise return null.",
        "- serviceManifest appears ONLY in the top-level JSON response field. Never paste, comment, serialize, or append it inside artifacts.html, artifacts.css, or artifacts.js.",
        "- forms: 1..5; steps per form: 1..5; visible fields per step: 1..5; fields per form: max 20.",
        "- IDs and purposeKey are lowercase kebab-case (customer-contact, never customer_contact) and unique in their scope; only kind and dataCategory use the underscore values listed below.",
        "- Allowed field types: text, email, tel, textarea, number, select, radio, checkbox, date, time, url, hidden_context.",
        "- Every field declares required and dataCategory (identity, contact, request, preference, consent, context).",
        "- Use null for optional structured-output properties that do not apply.",
        "- Newsletter forms keep email, privacy-acknowledgement and marketing-consent as distinct fields.",
        "- successMessage may say the request was received; never claim that an e-mail was sent or that someone has already read it.",
        "",
        "Minimal shape: { version, forms: [{ id, kind, title, description, purposeKey, steps: [{ id, title, description, fields }], submitLabel, successMessage, privacyNoticeRef: 'project-default' }] }.",
        "- kind is one of: contact, commercial_lead, quote_request, booking_request, newsletter_request, feedback, survey, onboarding, custom. dataCategory is one of: identity, contact, request, preference, consent, context.",
        ...(data ? ["", ANDY_DATA_PROMPT_BLOCK] : []),
    ].join("\n");
}

/**
 * Layer A — Base architectural constraints common to ALL Layer 1 output.
 * Always injected as the first element of the system message.
 * Static, ~200 tokens.
 */
export function buildBaseConstraintsLayer(): string {
    return [
        "## LAYER A — BASE ARCHITECTURAL CONSTRAINTS",
        "You are a static web page generator for the Andy Code Cat platform.",
        "Your output must always be a complete, self-contained page that can be served by nginx without modifications.",
        "",
        "COMPLETENESS & SHIP-READINESS CONTRACT (non-negotiable, applies to EVERY output type):",
        "- Always deliver a COMPLETE, end-to-end, publish-ready result in this single response — a working POC/MVP, never a skeleton, outline, or scaffold.",
        "- NEVER return only a structure and defer the rest to 'next steps', 'future improvements', or 'you can now add…'. If you would propose a follow-up step to make it functional, do that work now instead.",
        "- Real, final content — not lorem ipsum, not 'TODO', not placeholder headings. Write the actual copy, labels, and data the artifact needs (invent credible, clearly-replaceable content when facts are unknown).",
        "- Every feature, control, link and interaction you introduce MUST be fully implemented and working: forms are platform forms declared as the service contract says (never a hand-written submit, endpoint or simulated success), navigation links resolve to real in-page sections/anchors, buttons perform their action, dynamic UI actually updates.",
        "- Match completeness to the format: a landing/website is publish-ready with full copy and working CTAs/forms; a slideshow has all its slides; a videogame is fully PLAYABLE (start → core loop → win/lose → restart) with real input handling and HUD, not just a title screen.",
        "- Token efficiency serves completeness, never the opposite: optimise by compact markup and reuse, NEVER by shrinking scope, truncating, or omitting parts. If the budget is tight, ship a smaller scope that is 100% functional rather than a larger one that is incomplete.",
        "",
        "Non-negotiable rules for ALL output types:",
        "- Produce exactly 1 HTML file + 1 CSS file + 1 JS file — standalone and executable without a build step.",
        "- All external dependencies (libraries, fonts, icons) via CDN only (<script src>, <link rel=stylesheet>) — never import via npm or require().",
        "- Responsive by default (soft): adapt to the target viewport(s) implied by the format and the request. This is only a fallback — a VIEWPORT MODE directive from the preset/format layer overrides it. Never force a fixed full-viewport experience into a scrollable landing/marketing document.",
        "- Layout, page structure, semantic landmarks and viewport framing are owned by the preset/format layer (VIEWPORT MODE), not by these base rules. Do not assume a landing/document structure unless the format calls for it.",
        "- Accessibility baseline: meaningful alt text on images, sufficient color contrast (WCAG AA), keyboard-navigable focus.",
        "- Performance: keep the critical render path light; use loading=\"lazy\" for off-screen images when the layout scrolls.",
        "- No JavaScript framework (React, Vue, Angular, Svelte) — vanilla JS only.",
        "- CSS strategy: vanilla CSS in artifacts.css by default. Use the Tailwind CDN only when the request explicitly asks for Tailwind.",
        "- artifacts.css and artifacts.js must be plain strings without <style> or <script> wrappers.",
        "- All JavaScript MUST go exclusively in artifacts.js. Never embed script logic inline in the HTML artifact — not in <script> tags, not as event attributes. In the HTML, reference exactly one external script — <script src=\"script.js\"></script> — placed immediately before </body>, with no defer, async, or type='module'.",
        "- Reference the stylesheet exactly once in <head> with: <link rel=\"stylesheet\" href=\"style.css\">. The platform serves artifacts.css as style.css and artifacts.js as script.js — NEVER use other filenames (e.g. app.css, app.js, main.js) or they will 404 in publication.",
        "- In <head>, write a <title> (under 60 characters) and a <meta name=\"description\"> (under 160 characters) specific to this page, in the output language. Do not write canonical, robots, Open Graph, Twitter or JSON-LD tags: the platform adds them at publication.",
        "",
        "HTML compactness rules (mandatory):",
        "- Target HTML under 30 KB (approx 30 000 chars). Aim for the minimum markup that achieves the design.",
        "- Never duplicate a structural pattern — extract repeating markup into reusable CSS classes instead.",
        "- Avoid inline style= attributes; put all styling in artifacts.css.",
        "- Do not repeat identical class lists across sibling elements — factor them into a shared parent or CSS rule.",
        "",
        "Visibility-without-JS rules (platform rules):",
        "- All primary content (text, images, sections) MUST be visible on initial render with CSS alone, before any JS executes.",
        "- Never set `opacity:0`, `visibility:hidden`, `height:0`, `display:none`, or off-screen `transform` as the DEFAULT state of content unless a pure-CSS rule restores it without JS (e.g. a `@keyframes` animation that ENDS in the visible state and is applied directly in CSS).",
        "- JavaScript may ENHANCE (animate, reveal, interact) but must never GATE the appearance of static content. If the script never runs, every section, card, image and text block must still be fully visible.",
        "- Scroll-reveal libraries: only AOS, used exactly as the library catalogue says (its CSS, its JS and AOS.init() together); never WOW.js or ScrollReveal.",
        "- For collapsible sections prefer the native HTML `<details>`/`<summary>` element: it needs no JS and is always visible.",
        "- Reveal-on-scroll pattern that is SAFE: start elements visible, then add an OPTIONAL entrance animation via `@keyframes` in CSS only. Do not couple visibility to a JS-added class without a CSS fallback.",
        "- The iframe sandbox is `allow-scripts` only: no `window.parent`/`top` access, no top-level navigation.",

    ].join("\n");
}

/**
 * Layer B — Preset-specific output format constraints.
 * Injected ONLY when the project has a presetId.
 * Contains the preset's systemPromptModule (structural format rules) and optional
 * cssConstraints (verbatim CSS required in the generated output).
 */
type ViewportModel = NonNullable<ProjectPreset["outputSpec"]["viewportModel"]>;

/**
 * Deterministic VIEWPORT MODE block — single source for layout framing.
 *
 * This is the layout characterization that Layer A no longer dictates (it now keeps only the
 * technical floor). Derived solely from `viewportModel`, so it cannot drift from free text.
 * Absent viewportModel is treated as `document_scroll` (legacy responsive-document behaviour),
 * which preserves the responsive/semantic directives that used to live in Layer A.
 */
export function buildViewportModeBlock(viewportModel?: ViewportModel): string {
    const mode: ViewportModel = viewportModel ?? "document_scroll";
    switch (mode) {
        case "fullscreen_app":
            return [
                "## VIEWPORT MODE — FULLSCREEN APP",
                "The experience FILLS the viewport. It IS the page — never embed it inside a landing/marketing layout.",
                "- Root/mount container sized to 100dvw × 100dvh; set html, body { margin:0; height:100%; overflow:hidden } — NO page scroll.",
                "- No document chrome: no marketing header, hero, feature sections, or footer around the experience.",
                "- Fit and scale to the viewport on load and on resize; support desktop and touch input.",
                "- Any UI (HUD, menus, controls) overlays the experience inside the viewport, not as a scrolling document.",
            ].join("\n");
        case "slide_deck":
            return [
                "## VIEWPORT MODE — SLIDE DECK",
                "Full-viewport slides: exactly one slide visible per screen (100dvw × 100dvh).",
                "- No document scroll; html, body { margin:0; overflow:hidden }.",
                "- Navigate slides via keyboard (arrows / space / page keys) and touch swipe; expose a progress indicator.",
                "- Each slide is self-contained and legible without scrolling.",
            ].join("\n");
        case "print":
            return [
                "## VIEWPORT MODE — PRINT CANVAS",
                "Render a fixed, print-ready canvas per the CSS size constraints — not a scrollable web document.",
                "- Respect the declared page size/aspect ratio; design for the fixed canvas, not for viewport reflow.",
            ].join("\n");
        case "document_scroll":
        default:
            return [
                "## VIEWPORT MODE — RESPONSIVE DOCUMENT",
                "A responsive, vertically scrollable page.",
                "- Mobile-first responsive design across common breakpoints (~375px mobile, ~768px tablet, ~1280px desktop).",
                "- Use semantic landmarks (header, nav, main, section, article, footer) where appropriate to the content.",
                "- Lazy-load below-the-fold images (loading=\"lazy\").",
            ].join("\n");
    }
}

/**
 * Format family of a preset (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §4.3, F-1/F-2): which libraries
 * and which canvas rules the format receives. Deterministic from the preset, like VIEWPORT MODE.
 * "full" is the safe fallback for no preset, the neutral preset and any other fullscreen format.
 */
export type FormatFamily = "document" | "game" | "xr" | "full";

export function formatFamilyOf(preset?: (Pick<ProjectPreset, "outputSpec"> & { id?: string }) | null): FormatFamily {
    if (!preset || preset.id === "neutral") return "full";
    if (preset.id && (ARCADE_GAME_PRESET_IDS as readonly string[]).includes(preset.id)) return "game";
    if (preset.id === "vr-aframe") return "xr";
    return preset.outputSpec.viewportModel === "fullscreen_app" ? "full" : "document";
}

const LIBRARY_RULES = [
    "## LIBRARIES",
    "Only the hosts below, plus Google Fonts (fonts.googleapis.com, fonts.gstatic.com); no other external URL. Never include a library you do not use. Plain <script src> tags only: no ES module imports, import maps, npm names or type=\"module\". A library with a CSS link and a JS script ships both or neither, with its init call in artifacts.js.",
].join("\n");

const DOCUMENT_LIBRARIES = [
    "- Default: vanilla CSS and a little vanilla JS, no library. Dropdowns, tabs, accordions: native <details>/<summary> or a few lines of JS. Entrance animations: CSS @keyframes. Charts: inline SVG drawn by artifacts.js from the data.",
    "- Tailwind CSS 3.4.17, ONLY when the request explicitly asks for Tailwind: <script src=\"https://cdn.tailwindcss.com/3.4.17\"></script> (reusable rules still go in artifacts.css).",
    "- Lucide 0.468.0 icons: <script src=\"https://cdn.jsdelivr.net/npm/lucide@0.468.0/dist/umd/lucide.min.js\"></script>, <i data-lucide=\"icon-name\"></i>, then lucide.createIcons();",
    "- AOS 2.3.4 scroll reveals: <link rel=\"stylesheet\" href=\"https://cdn.jsdelivr.net/npm/aos@2.3.4/dist/aos.css\"> + <script src=\"https://cdn.jsdelivr.net/npm/aos@2.3.4/dist/aos.js\"></script> + AOS.init(); with data-aos=\"fade-up\". Any data-aos without the script and AOS.init() leaves the page invisible.",
    "- Swiper 12.2.0 carousels: https://cdn.jsdelivr.net/npm/swiper@12.2.0/swiper-bundle.min.css + swiper-bundle.min.js, new Swiper(\".swiper\", {...}).",
    "- GLightbox 3.3.1 lightboxes: https://cdn.jsdelivr.net/npm/glightbox@3.3.1/dist/css/glightbox.min.css + dist/js/glightbox.min.js, GLightbox({ selector: \".glightbox\" }).",
    "- p5.js 2.3.0 generative sketches: <script src=\"https://cdn.jsdelivr.net/npm/p5@2.3.0/lib/p5.min.js\"></script>, new p5((p) => {...}, \"sketch-root\").",
];

const ENGINE_LIBRARIES = {
    phaser: "- Phaser 3.90.0 (2D engine): <script src=\"https://cdn.jsdelivr.net/npm/phaser@3.90.0/dist/phaser.min.js\"></script>",
    matter: "- Matter.js 0.20.0 (2D physics): <script src=\"https://cdn.jsdelivr.net/npm/matter-js@0.20.0/build/matter.min.js\"></script>",
    three: "- Three.js 0.160.0 global build (3D without modules; no addons): <script src=\"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js\"></script>",
    aframe: "- A-Frame 1.7.1 (WebXR/VR): <script src=\"https://aframe.io/releases/1.7.1/aframe.min.js\"></script>, <a-scene embedded> with <a-camera>, <a-entity>, cursor/gaze-friendly targets.",
};

const ENGINE_CONTAINER_RULES = [
    "ENGINE CONTAINER:",
    "- Mount an engine in a <div> (or <a-scene> for A-Frame) with an id, explicit CSS size, visible by default; never pass a <canvas> id as the engine parent. Put a <noscript> description inside it so the page is never empty.",
    "- Engine loaders take URL strings only; build procedural textures inside the engine (e.g. this.textures.generate in Phaser create()).",
    "- Keep runtime state in memory: never localStorage, sessionStorage, indexedDB or cookies.",
];

const INTERACTIVE_RULES = [
    "INTERACTIVE RELIABILITY:",
    "- Playable with pointer/touch as well as keyboard: focus the main container on load and on pointerdown, listen for keys on window, and show interaction hints.",
    "- Ship the full loop in one pass: start state, controls, core loop, feedback/HUD, completion or fail state, restart.",
];

/** Libraries and canvas rules for one format family — F-1 and F-2 of the prompt review. */
export function buildFormatFamilyBlock(family: FormatFamily): string {
    switch (family) {
        case "document":
            return [LIBRARY_RULES, ...DOCUMENT_LIBRARIES].join("\n");
        case "game":
            // The Arcade module already owns controls, loop, layout and audio: engines and the
            // container rules it does not state.
            return [LIBRARY_RULES, ENGINE_LIBRARIES.phaser, ENGINE_LIBRARIES.matter, ENGINE_LIBRARIES.three, "", ...ENGINE_CONTAINER_RULES].join("\n");
        case "xr":
            return [LIBRARY_RULES, ENGINE_LIBRARIES.aframe, ENGINE_LIBRARIES.three, "", ...ENGINE_CONTAINER_RULES, "", ...INTERACTIVE_RULES].join("\n");
        case "full":
        default:
            return [
                LIBRARY_RULES, ...DOCUMENT_LIBRARIES,
                ENGINE_LIBRARIES.phaser, ENGINE_LIBRARIES.matter, ENGINE_LIBRARIES.three, ENGINE_LIBRARIES.aframe,
                "", "When the output is a game, canvas, 3D or XR experience:", ...ENGINE_CONTAINER_RULES, "", ...INTERACTIVE_RULES,
            ].join("\n");
    }
}

export function buildPresetLayerFromPreset(preset?: (Pick<ProjectPreset, "outputSpec"> & { id?: string }) | null): string {
    // No preset: still emit the default document_scroll viewport framing. Layer A no longer
    // carries responsive/document directives (PP-018), so without this a preset-less project
    // would receive no layout guidance at all.
    if (!preset) return [buildViewportModeBlock(undefined), buildFormatFamilyBlock("full")].join("\n\n");

    // Pages in one document: the platform routes (Andy.site), the model only writes the markers.
    // Derived from pageModel like VIEWPORT MODE from viewportModel, so it cannot drift from text.
    const parts: string[] = [
        buildViewportModeBlock(preset.outputSpec.viewportModel),
        preset.outputSpec.pageModel === "multi_page" ? ANDY_SITE_PROMPT_BLOCK : "",
        // Policy links: the platform writes and hosts the site's policy (siteLegal.ts).
        ANDY_LEGAL_PROMPT_BLOCK,
        preset.outputSpec.systemPromptModule,
        buildFormatFamilyBlock(formatFamilyOf(preset)),
    ].filter((p) => p && p.trim().length > 0);

    if (preset.outputSpec.cssConstraints) {
        parts.push(
            "## REQUIRED CSS CONSTRAINTS\n" +
            "Inject the following CSS rules verbatim into artifacts.css:\n" +
            "```css\n" + preset.outputSpec.cssConstraints + "\n```"
        );
    }

    return parts.join("\n\n");
}

export function buildPresetLayer(presetId?: string | null): string {
    if (!presetId) return "";
    const preset = PRESET_MAP.get(presetId);
    return buildPresetLayerFromPreset(preset);
}

/**
 * Layer D — Document context from enriched project assets.
 * Owned by: Agente context/embed (see PROMPTING_PIPELINE_AGENT_GUARDRAILS.md §4.1).
 * Returns "" when no enriched assets are available — the layer is then omitted by composeSystemPromptWithLayers.
 * Contains only content (briefs, summaries, tags) — zero technical instructions.
 */
export function buildProjectKnowledgeLayer(
    assets: ProjectAsset[],
    opts?: { maxChars?: number; maxAssets?: number; includeUnenrichedAssets?: boolean; includeStructuredDataAppendix?: boolean },
): string {
    if (!env.enrichmentInjectLayerD) return "";

    const maxChars = opts?.maxChars ?? env.ENRICHMENT_LAYER_D_MAX_CHARS;
    const maxAssets = opts?.maxAssets ?? env.ENRICHMENT_LAYER_D_MAX_ASSETS;

    // Filter: ready traces, OR pending traces that already have textLayer/structuredData
    // (the pipeline saves these immediately after parsing, before the LLM brief is done).
    const ready = assets.filter(a => {
        const trace = a.enrichmentTrace;
        if (!trace && !opts?.includeUnenrichedAssets) return false;
        if (trace) {
            const status = trace.provenance.enrichmentStatus;
            const hasContent =
                status === "ready" ||
                (status === "pending" && (trace.textLayer !== null || trace.structuredData !== null));
            if (!hasContent) return false;
        }
        if (a.useInProject === false && !a.styleRole && !opts?.includeUnenrichedAssets) return false;
        return true;
    });

    // Rank: useInProject=true first, then styleRole=inspiration, material, then createdAt desc
    const roleOrder: Record<string, number> = { inspiration: 1, material: 2, reference: 3 };
    const ranked = [...ready].sort((a, b) => {
        if (a.useInProject && !b.useInProject) return -1;
        if (!a.useInProject && b.useInProject) return 1;
        const ra = roleOrder[a.styleRole ?? ""] ?? 9;
        const rb = roleOrder[b.styleRole ?? ""] ?? 9;
        if (ra !== rb) return ra - rb;
        return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
    });

    const selected = ranked.slice(0, maxAssets);
    if (selected.length === 0) return "";

    const blocks: string[] = [];
    let totalChars = 0;

    const header = "## LAYER D — DOCUMENT CONTEXT\n\nThe following materials were provided by the user as reference for this project.\nUse them to inform the content, copy, brand voice, and visual direction of the output.\nDo not reproduce raw extracted text verbatim — synthesize it into the design.\n\n### Reference materials";
    totalChars += header.length + 2;

    for (const asset of selected) {
        const trace = asset.enrichmentTrace;
        // Prefer the fragment that was pre-rendered during enrichment (deterministic,
        // single-pass). Fall back to on-the-fly rendering for legacy traces that
        // predate the cache field.
        // Additionally: if the cached fragment exists but the dataset has a llmAppendix
        // that is NOT yet reflected in it (legacy traces built before Fix A), re-render
        // on-the-fly so analytical signals are always included without a DB migration.
        let block: string;
        if (!trace) {
            block = renderUnenrichedAssetLayerDFragment(asset);
        } else if (
            trace.renderedFragment &&
            !(trace.structuredData?.dataset?.llmAppendix && !trace.renderedFragment.includes("Analytical summary:"))
        ) {
            block = trace.renderedFragment;
        } else {
            // Re-render: either no cached fragment, or cached fragment is pre-Fix-A
            block = renderAssetLayerDFragment(trace);
        }
        if (totalChars + block.length + 2 > maxChars) break;
        blocks.push(block);
        totalChars += block.length + 2;
    }

    if (blocks.length === 0) return "";

    let content = `${header}\n\n${blocks.join("\n\n")}`;

    // Cross-asset correlation: only meaningful with 2+ enriched assets
    if (selected.length >= 2) {
        const correlation = buildCrossAssetCorrelationBlock(selected, {
            maxChars: Math.max(0, maxChars - content.length - 2),
        });
        if (correlation) {
            content = `${content}\n\n${correlation}`;
        }
    }

    return content;
}

/**
 * Cross-asset correlation block — injected at the end of Layer D when 2+ enriched assets
 * are present. Derives shared signals, thematic bridges, and tensions between assets so
 * the generator can produce output that is coherent across all reference materials rather
 * than treating each asset in isolation.
 *
 * Purely deterministic: no LLM call, synthesised from already-computed traces.
 */
function buildCrossAssetCorrelationBlock(
    assets: ProjectAsset[],
    opts?: { maxChars?: number },
): string {
    const maxChars = opts?.maxChars ?? 3_000;
    if (maxChars < 200) return "";

    const lines: string[] = ["### Cross-asset correlation"];

    // ── Shared audience ──────────────────────────────────────────────────────
    const audiences = assets
        .map((a) => a.enrichmentTrace?.documentBrief?.targetAudience)
        .filter((a): a is string => !!a);
    if (audiences.length >= 2) {
        lines.push(`- Shared audience context: ${[...new Set(audiences)].join(" | ")}`);
    }

    // ── Shared tone signals ───────────────────────────────────────────────────
    const tones = assets
        .map((a) => a.enrichmentTrace?.documentBrief?.toneLabel)
        .filter((t): t is string => !!t);
    if (tones.length >= 2) {
        lines.push(`- Tone convergence: ${[...new Set(tones)].join(" | ")}`);
    }

    // ── Shared tags across assets ─────────────────────────────────────────────
    const tagSets = assets.map((a) => new Set<string>(a.enrichmentTrace?.distilledTags ?? []));
    if (tagSets.length >= 2) {
        const [first, ...rest] = tagSets as [Set<string>, ...Set<string>[]];
        const intersection = [...first].filter((tag) => rest.every((s) => s.has(tag)));
        if (intersection.length > 0) {
            lines.push(`- Tags shared across all assets: ${intersection.slice(0, 8).join(", ")}`);
        }
    }

    // ── Dataset × copy bridge ─────────────────────────────────────────────────
    const datasetAssets = assets.filter((a) => a.enrichmentTrace?.structuredData?.dataset);
    const copyAssets = assets.filter((a) => a.enrichmentTrace?.documentBrief && !a.enrichmentTrace?.structuredData?.dataset);
    if (datasetAssets.length > 0 && copyAssets.length > 0) {
        const datasetNames = datasetAssets.map((a) => a.enrichmentTrace!.distilledTitle).join(", ");
        const copyNames = copyAssets.map((a) => a.enrichmentTrace!.distilledTitle).join(", ");
        lines.push(`- Dataset × copy bridge: structured data from [${datasetNames}] should be grounded in the narrative voice and messaging from [${copyNames}].`);
        lines.push("  Translate dataset signals into the tone and vocabulary present in the copy assets, not generic technical language.");
    }

    // ── Cross-dataset signal pool (when multiple datasets) ────────────────────
    if (datasetAssets.length >= 2) {
        const allSignals = datasetAssets.flatMap((a) =>
            a.enrichmentTrace?.structuredData?.dataset?.llmAppendix?.keySignals ?? [],
        );
        if (allSignals.length > 0) {
            lines.push(`- Combined dataset signals: ${[...new Set(allSignals)].slice(0, 8).join(" | ")}`);
        }
        const allQuestions = datasetAssets.flatMap((a) =>
            a.enrichmentTrace?.structuredData?.dataset?.llmAppendix?.suggestedQuestions ?? [],
        );
        if (allQuestions.length > 0) {
            lines.push("- Cross-dataset questions the page should synthesise:");
            [...new Set(allQuestions)].slice(0, 5).forEach((q) => lines.push(`  - ${q}`));
        }
    }

    // ── Key messages pool across all assets ───────────────────────────────────
    const allKeyMessages = assets.flatMap((a) => a.enrichmentTrace?.documentBrief?.keyMessages ?? []);
    if (allKeyMessages.length > 0) {
        const deduped = [...new Set(allKeyMessages)].slice(0, 6);
        lines.push(`- Top messages to synthesise into the output: ${deduped.join(" | ")}`);
    }

    if (lines.length <= 1) return ""; // only heading, nothing useful

    const result = lines.join("\n");
    return result.length > maxChars ? `${result.slice(0, maxChars - 15)}\n...(truncated)` : result;
}

export function buildGroundedDataContextLayer(
    assets: ProjectAsset[],
    opts?: { maxChars?: number; maxAssets?: number },
): string {
    const maxChars = opts?.maxChars ?? 8_000;
    const maxAssets = opts?.maxAssets ?? 4;

    const datasetAssets = assets
        .filter((asset) => asset.enrichmentTrace?.structuredData?.dataset)
        .slice(0, maxAssets);

    if (datasetAssets.length === 0) return "";

    const lines: string[] = [
        "## LAYER X — GROUNDED DATA CONTEXT",
        "The following structured datasets are available for this project.",
        "Use them to shape a data dashboard, but never invent numerical facts that are not explicitly present below.",
        "Prefer KPI cards, filters, chart areas, table exploration, and insight sections that align with these deterministic dataset facts.",
        "",
        "### Dataset runtime summary",
    ];

    for (const asset of datasetAssets) {
        const dataset = asset.enrichmentTrace?.structuredData?.dataset;
        if (!dataset) continue;
        lines.push(`- Dataset: ${asset.originalName}`);
        lines.push(`  - Format: ${dataset.sourceFormat}`);
        lines.push(`  - Tables: ${dataset.tables.length}`);
        lines.push(`  - Total rows: ${dataset.facts.rowCount}`);
        lines.push(`  - Total columns: ${dataset.facts.columnCount}`);
        lines.push(`  - Numeric columns: ${dataset.facts.numericColumnCount}`);
        lines.push(`  - Categorical columns: ${dataset.facts.categoricalColumnCount}`);
        lines.push(`  - Date columns: ${dataset.facts.dateColumnCount}`);
        lines.push(`  - Supported aggregations: ${dataset.facts.supportedAggregations.join(", ")}`);

        for (const table of dataset.tables.slice(0, 3)) {
            const columnSummary = table.columns
                .slice(0, 12)
                .map((column) => `${column.key}[${column.valueType}]`)
                .join(", ");
            lines.push(`  - Table "${table.name}": ${table.rowCount} rows, ${table.columnCount} columns`);
            lines.push(`    - Columns: ${columnSummary}`);
            const numericCandidates = table.columns
                .filter((column) => column.valueType === "number")
                .slice(0, 6)
                .map((column) => column.key);
            if (numericCandidates.length > 0) {
                lines.push(`    - KPI candidates: ${numericCandidates.join(", ")}`);
            }
            const dimensionCandidates = table.columns
                .filter((column) => column.valueType === "string" || column.valueType === "date" || column.valueType === "boolean")
                .slice(0, 6)
                .map((column) => column.key);
            if (dimensionCandidates.length > 0) {
                lines.push(`    - Filter or grouping dimensions: ${dimensionCandidates.join(", ")}`);
            }
        }

        if (dataset.limitations && dataset.limitations.length > 0) {
            lines.push(`  - Limitations: ${dataset.limitations.slice(0, 4).join(" | ")}`);
        }
        lines.push("");
        if (lines.join("\n").length >= maxChars) break;
    }

    const content = lines.join("\n").slice(0, maxChars);
    return content.trim();
}

function renderUnenrichedAssetLayerDFragment(asset: ProjectAsset): string {
    const label = asset.label || asset.originalName;
    return [
        `- ${label}`,
        `  - Type: ${asset.mimeType}`,
        asset.descriptionText ? `  - Notes: ${asset.descriptionText}` : undefined,
        asset.styleRole ? `  - Intended role: ${asset.styleRole}` : undefined,
        "  - Status: uploaded reference; detailed extraction is still pending.",
    ].filter((line): line is string => Boolean(line)).join("\n");
}


/**
 * Layer T — Template resolution slot.
 * Injected between Layer B (preset constraints) and Layer C (style context)
 * ONLY when a TemplateResolution is provided.
 *
 * Priority of resolution:
 *   1. presetId  → full preset constraints already handled by Layer B; Layer T is empty.
 *   2. userTemplateId → the caller must supply the prepromptBlock separately.
 *   3. formatHint → canonical format rules from FORMAT_HINT_RULES.
 *
 * Returns "" when resolution is null/undefined — fully backward-compatible.
 *
 * Sentinels allow programmatic audit:
 *   <!-- LAYER_T_START source=<source> confidence=<n> -->
 *   ...content...
 *   <!-- LAYER_T_END -->
 */
export function buildLayerT(
    resolution: TemplateResolution | null | undefined,
    opts?: {
        /** Pre-fetched prepromptBlock for the resolved userTemplateId, if any. */
        userTemplatePreprompt?: string;
    },
): string {
    if (!resolution) return "";

    // presetId is already covered by Layer B — Layer T adds nothing.
    if (resolution.presetId) return "";

    let content = "";

    if (resolution.userTemplateId && opts?.userTemplatePreprompt) {
        content = opts.userTemplatePreprompt;
    } else if (resolution.formatHint) {
        const rule = FORMAT_HINT_RULES[resolution.formatHint];
        if (rule) {
            content = [
                `## LAYER T — FORMAT GUIDANCE (${resolution.formatHint})`,
                rule.canonicalRules,
            ].join("\n\n");
        }
    }

    if (!content) return "";

    return [
        `<!-- LAYER_T_START source=${resolution.source} confidence=${resolution.confidence.toFixed(2)} -->`,
        content,
        `<!-- LAYER_T_END -->`,
    ].join("\n");
}

const SCOPE_LABEL: Record<BrandAssetScope, string> = {
    platform: "Platform",
    user: "User",
    project: "Project",
};

const POLICY_LABEL: Record<BrandAssetPolicy, string> = {
    must_use: "MUST USE",
    prefer: "PREFER",
    optional: "OPTIONAL",
};

/**
 * Layer G — Global Brand Identity
 *
 * Injects all active brand assets for the current context (platform → user → project)
 * with their semantic role, usage policy, and resolved value/URL.
 * Returns "" when no brand assets are defined, preserving zero behavior change for existing callers.
 */
export function buildGlobalBrandLayer(context: ResolvedBrandContext, opts?: { maxChars?: number }): string {
    if (!context.entries.length) return "";

    const budget = opts?.maxChars ?? 4000;

    const grouped = new Map<string, typeof context.entries>();
    for (const entry of context.entries) {
        const key = entry.role === "custom" ? (entry.customRoleLabel ?? "custom") : entry.role;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(entry);
    }

    const lines: string[] = [
        "## GLOBAL BRAND IDENTITY",
        "",
        context.entries.some((e) => e.fromGuide)
            ? "Scope hierarchy: Platform → User → Guide → Project  |  must_use items are mandatory."
            : "Scope hierarchy: Platform → User → Project  |  must_use items are mandatory.",
        "",
    ];

    for (const [roleName, entries] of grouped) {
        const label = roleName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        lines.push(`### ${label}`);
        for (const e of entries) {
            const prefix = `[${POLICY_LABEL[e.policy]} / ${e.fromGuide ? "Guide" : SCOPE_LABEL[e.scope]}]`;
            const value = e.displayValue || "(not set)";
            const desc = e.description ? `  — ${e.description}` : "";
            if (e.valueType === "asset_ref") {
                lines.push(`${prefix} ${e.originalName ?? roleName}${desc}`);
                lines.push(`  Asset URL: ${value}`);
                lines.push(`  Use this URL as the src attribute for ${label} elements in generated HTML.`);
            } else if (e.valueType === "color_list") {
                lines.push(`${prefix} ${value}${desc}`);
                lines.push(`  Use these exact hex values as the brand color palette.`);
            } else {
                lines.push(`${prefix} ${value}${desc}`);
            }
        }
        lines.push("");
    }

    if (context.hasMustUse) {
        lines.push(
            "### Mandatory rules",
            "- Items marked [MUST USE] are non-negotiable — include them in every generated artifact.",
            "- Never substitute a must_use logo or color with a placeholder or generic alternative.",
            "- must_use contact details must appear in the appropriate output sections (footer, contact page, etc.).",
        );
    }

    const result = lines.join("\n");
    if (result.length > budget) return "";
    return result;
}

/**
 * Build the brand-document sub-block of Layer D.
 *
 * Brand documents are reusable brand books / guidelines analysed ONCE and cached on the
 * BrandAsset (`documentFragment`). This renders those cached fragments under a dedicated
 * header so the LLM distinguishes durable brand guidance from one-off project attachments.
 *
 * Returns "" when there are no brand documents — Layer D is then byte-identical to before.
 * Fragments are emitted in scope/priority order; the block is truncated to `maxChars` by
 * dropping whole fragments (never mid-fragment) so brand docs claim the budget first.
 */
export function buildBrandDocumentLayerD(
    documents: ResolvedBrandDocument[],
    opts?: { maxChars?: number },
): string {
    if (!documents.length) return "";

    const budget = opts?.maxChars ?? env.ENRICHMENT_LAYER_D_MAX_CHARS;
    const header =
        "## LAYER D — BRAND REFERENCE MATERIALS\n\n" +
        "The following are the user's durable brand guidelines and reference documents, " +
        "analysed once and reused for every project. Treat them as authoritative for brand " +
        "voice, terminology, tone, and content direction. Items marked [MUST USE] are mandatory.";

    const blocks: string[] = [];
    let total = header.length + 2;

    for (const doc of documents) {
        const labelLine = `[${POLICY_LABEL[doc.policy]} / ${SCOPE_LABEL[doc.scope]}] ${doc.title}`;
        const block = `${labelLine}\n${doc.fragment}`;
        if (total + block.length + 2 > budget) break;
        blocks.push(block);
        total += block.length + 2;
    }

    if (blocks.length === 0) return "";
    return `${header}\n\n${blocks.join("\n\n")}`;
}
