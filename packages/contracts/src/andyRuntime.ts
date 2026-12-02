/**
 * The platform runtime: one module registry, one plan resolver, one bundle, one injection point
 * (docs/specs/ANDY_RUNTIME.md, AL-032 proposal docs/specs/ANDY_RUNTIME_DELIVERY_PROPOSAL.md).
 *
 * Every delivery of an artifact — workspace preview, Arcade shell, server-side preview and
 * capture, publish, ZIP — goes through `applyAndyRuntime`. It strips whatever platform runtime the
 * document already carries (current and legacy spellings), resolves the plan from the artifact
 * itself plus the owner's settings, and inserts ONE script tag right after `<head>`:
 *
 * - `inline-preview`: the bundle source inside the tag (srcdoc frames have no file to load);
 * - `external-files`: `src="pf-runtime.<hash12>.js"`, the file returned in `files`;
 * - `reference`: the tag without source — modules and config only. The API answers the workspace
 *   with it: the browser fills it in (`inline-preview`) when it builds the frame, and the html the
 *   owner reads and edits does not carry the runtime's code.
 *
 * The public config travels in the tag's `data-andy-config` attribute (JSON, never executed), so
 * the bundle depends only on the module set and a published page carries no platform inline
 * script. A document that needs no module gets no tag at all.
 *
 * Adding a module (`site`, `data`, the export kit's `local` transport) is one entry in
 * `ANDY_RUNTIME_MODULES` with its activation rule; nothing else changes.
 */
import { ARCADE_MODULE_SOURCE } from "./arcade";
import { ANDY_KIT_TRANSPORT_SOURCE } from "./andyRuntimeKit";
import {
    ANDY_CORE_SOURCE, ANDY_FORMS_CAPTURE_SOURCE, ANDY_FORMS_MAILTO_SOURCE, ANDY_FORMS_UI_SOURCE, ANDY_SDK_VERSION,
} from "./andyRuntimeModules";
import { ANDY_SITE_ACTIVATION, ANDY_SITE_SOURCE, addSitePageAnchors, stripSitePageAnchors } from "./andySite";
import { ANDY_DATA_ACTIVATION, ANDY_DATA_SOURCE, type AndyDataRuntimeConfig } from "./siteData";
import { ANDY_ANALYTICS_SOURCE } from "./andyAnalytics";
import { ANDY_A11Y_SOURCE } from "./andyA11y";
import { ANDY_RUNTIME_PLAN_VERSION, type AndyTransportName, type RuntimeCapability, type RuntimePlan } from "./runtimePlan";
import { sha256Hex } from "./sha256";

export { ANDY_SDK_VERSION } from "./andyRuntimeModules";

export const ANDY_MODULE_IDS = ["core", "forms-ui", "forms-mailto", "forms-capture", "arcade", "site", "kit-transport", "data", "analytics", "a11y"] as const;
export type AndyModuleId = (typeof ANDY_MODULE_IDS)[number];

export type AndyRuntimeDelivery = "inline-preview" | "external-files" | "reference";
export type AndyFormsMode = "mailto" | "capture";

/** The `forms` part of the public config, as the form compiler writes it. */
export interface AndyFormsRuntimeConfig {
    enabled: boolean;
    mode: AndyFormsMode;
    definitions: unknown[];
    [key: string]: unknown;
}

/** What the page reads from `data-andy-config`. Public: never a secret. */
export interface AndyRuntimeConfig {
    version: "andy-config-v1";
    /** Absent: `platform`. The ZIP export writes `kit` (export kit, §3 of ANDY_RUNTIME.md). */
    transport?: AndyTransportName;
    /** Export kit only: when the ZIP was built (ISO), readable as `Andy.capabilities.exportedAt`. */
    exportedAt?: string;
    forms?: AndyFormsRuntimeConfig;
    /** Site data (D3b): the declared collections and where records are read from. */
    data?: AndyDataRuntimeConfig;
    /** Published sites only: where the statistics beacons go (andyAnalytics.ts). */
    analytics?: { endpoint: string };
}

/** When the plan includes a module. One rule per module; no module is ever added by guess. */
export type AndyModuleActivation =
    /** Present whenever any other module is. */
    | { kind: "core" }
    /** The artifact names the module's public identifier. */
    | { kind: "reference"; pattern: RegExp }
    /** The artifact's markup carries one of the module's markers (`data-andy-page`, …). */
    | { kind: "marker"; pattern: RegExp }
    /** The owner's form settings are enabled; `mode` restricts it to one delivery mode. */
    | { kind: "forms"; mode?: AndyFormsMode }
    /**
     * Present whenever one of `modules` is: a transport that serves them. It travels in every
     * such bundle (inert unless the config names it), so publish and ZIP ship the same bytes.
     */
    | { kind: "with"; modules: readonly AndyModuleId[] };

export interface AndyModuleDefinition {
    id: AndyModuleId;
    /** Bumps whenever the module's behaviour changes; recorded in the plan. */
    version: number;
    dependencies: readonly AndyModuleId[];
    activation: AndyModuleActivation;
    /** Body of a `(core, Andy)` function (the core: the bundle prologue). */
    source: string;
    /** Weight budget of the source, bytes; a test enforces it. */
    budgetBytes: number;
}

export const ANDY_RUNTIME_MODULES: readonly AndyModuleDefinition[] = [
    { id: "core", version: 1, dependencies: [], activation: { kind: "core" }, source: ANDY_CORE_SOURCE, budgetBytes: 4_096 },
    { id: "forms-ui", version: 1, dependencies: ["core"], activation: { kind: "forms" }, source: ANDY_FORMS_UI_SOURCE, budgetBytes: 6_144 },
    { id: "forms-mailto", version: 1, dependencies: ["core", "forms-ui"], activation: { kind: "forms", mode: "mailto" }, source: ANDY_FORMS_MAILTO_SOURCE, budgetBytes: 4_096 },
    { id: "forms-capture", version: 1, dependencies: ["core", "forms-ui"], activation: { kind: "forms", mode: "capture" }, source: ANDY_FORMS_CAPTURE_SOURCE, budgetBytes: 9_216 },
    {
        id: "arcade",
        version: 4,
        dependencies: ["core"],
        activation: { kind: "reference", pattern: /\bAndyArcade\b|\bAndy\s*\.\s*arcade\b/ },
        source: ARCADE_MODULE_SOURCE,
        budgetBytes: 24_576,
    },
    { id: "site", version: 1, dependencies: ["core"], activation: { kind: "marker", pattern: ANDY_SITE_ACTIVATION }, source: ANDY_SITE_SOURCE, budgetBytes: 10_240 },
    {
        id: "kit-transport",
        version: 1,
        dependencies: ["core"],
        activation: { kind: "with", modules: ["forms-capture", "arcade"] },
        source: ANDY_KIT_TRANSPORT_SOURCE,
        budgetBytes: 6_144,
    },
    { id: "data", version: 1, dependencies: ["core"], activation: { kind: "marker", pattern: ANDY_DATA_ACTIVATION }, source: ANDY_DATA_SOURCE, budgetBytes: 20_480 },
    // Never picked from the document: publish forces it (prepareArtifactServices), with its endpoint.
    { id: "analytics", version: 1, dependencies: ["core"], activation: { kind: "reference", pattern: /(?!)/ }, source: ANDY_ANALYTICS_SOURCE, budgetBytes: 3_072 },
    // Never picked from the document: publish and ZIP force it when the visitor companion applies
    // (ACCESSIBILITY_LAYER_SPEC.md §3).
    { id: "a11y", version: 1, dependencies: ["core"], activation: { kind: "reference", pattern: /(?!)/ }, source: ANDY_A11Y_SOURCE, budgetBytes: 12_288 },
];

const MODULE_BY_ID = new Map(ANDY_RUNTIME_MODULES.map((module) => [module.id, module]));

export interface AndyRuntimePlanInput {
    /** The artifact as the model wrote it: html, css, js. Platform runtime tags are ignored. */
    sources: ReadonlyArray<string | null | undefined>;
    /** The owner's form config; null or absent: no forms. */
    forms?: AndyFormsRuntimeConfig | null;
    /** Modules the delivery context always loads (the Arcade shell forces `arcade`). */
    force?: readonly AndyModuleId[];
    /** The transport the delivery names; `platform` when absent. Only the ZIP export writes `kit`. */
    transport?: AndyTransportName;
}

function refuse(message: string): Error {
    return Object.assign(new Error(message), { statusCode: 422, code: "ANDY_RUNTIME_PLAN_INVALID" });
}

function moduleSource(module: AndyModuleDefinition): string {
    return module.id === "core" ? module.source : `(function (core, Andy) {\n${module.source}\n})(core, Andy);\n`;
}

const moduleHash = new Map<AndyModuleId, string>();
function hashOf(module: AndyModuleDefinition): string {
    let hash = moduleHash.get(module.id);
    if (!hash) {
        hash = sha256Hex(moduleSource(module));
        moduleHash.set(module.id, hash);
    }
    return hash;
}

/** Dependencies first, registry order otherwise. */
function ordered(ids: ReadonlySet<AndyModuleId>): AndyModuleDefinition[] {
    const result: AndyModuleDefinition[] = [];
    const seen = new Set<AndyModuleId>();
    const visit = (id: AndyModuleId) => {
        if (seen.has(id)) return;
        const module = MODULE_BY_ID.get(id);
        if (!module) throw refuse(`Unknown platform runtime module '${id}'`);
        seen.add(id);
        module.dependencies.forEach(visit);
        result.push(module);
    };
    ANDY_RUNTIME_MODULES.filter((module) => ids.has(module.id)).forEach((module) => visit(module.id));
    return result;
}

/**
 * The plan for one document, or null when it needs no platform module. Pure and deterministic:
 * the API and the web call it with the same inputs and get the same plan.
 */
export function resolveAndyRuntimePlan(input: AndyRuntimePlanInput): RuntimePlan | null {
    const text = input.sources
        .filter((source): source is string => typeof source === "string" && source.length > 0)
        .map(stripAndyRuntime)
        .join("\n");
    const forms = input.forms && input.forms.enabled ? input.forms : null;
    if (forms && forms.mode !== "mailto" && forms.mode !== "capture") {
        throw refuse(`Unsupported form runtime mode '${String((forms as { mode?: unknown }).mode)}'`);
    }
    const forced = new Set(input.force ?? []);
    const wanted = new Set<AndyModuleId>();
    const capabilities: RuntimeCapability[] = [];

    for (const module of ANDY_RUNTIME_MODULES) {
        const activation = module.activation;
        if (activation.kind === "forms" && forms && (!activation.mode || activation.mode === forms.mode)) wanted.add(module.id);
        if (activation.kind === "reference" && (forced.has(module.id) || activation.pattern.test(text))) wanted.add(module.id);
        if (activation.kind === "marker" && activation.pattern.test(text)) wanted.add(module.id);
    }
    for (const id of forced) {
        if (!MODULE_BY_ID.has(id)) throw refuse(`Unknown platform runtime module '${id}'`);
        wanted.add(id);
    }
    for (const module of ANDY_RUNTIME_MODULES) {
        const activation = module.activation;
        if (activation.kind === "with" && activation.modules.some((id) => wanted.has(id))) wanted.add(module.id);
    }
    if (wanted.size === 0) return null;
    wanted.add("core");

    if (forms) capabilities.push({ id: "forms", mode: forms.mode, manifestVersion: "service-manifest-v1" });
    if (wanted.has("arcade")) capabilities.push({ id: "arcade", activation: forced.has("arcade") ? "forced" : "reference" });
    if (wanted.has("site")) capabilities.push({ id: "site" });
    if (wanted.has("data")) capabilities.push({ id: "data" });

    const modules = ordered(wanted);
    const bundle = buildAndyRuntimeBundle(modules.map((module) => module.id));
    return {
        version: ANDY_RUNTIME_PLAN_VERSION,
        sdkVersion: ANDY_SDK_VERSION,
        transport: input.transport ?? "platform",
        modules: modules.map((module) => ({ id: module.id, version: module.version, sha256: hashOf(module) })),
        capabilities,
        bundle: { fileName: bundle.fileName, sha256: bundle.sha256 },
    };
}

export interface AndyRuntimeBundle {
    fileName: string;
    sha256: string;
    source: string;
}

const bundles = new Map<string, AndyRuntimeBundle>();

/** One file for a module set, content-addressed. Same ids, same bytes, everywhere. */
export function buildAndyRuntimeBundle(moduleIds: readonly AndyModuleId[]): AndyRuntimeBundle {
    const modules = ordered(new Set<AndyModuleId>(["core", ...moduleIds]));
    const key = modules.map((module) => module.id).join(",");
    const cached = bundles.get(key);
    if (cached) return cached;
    const source = [
        `/*! Andy runtime v${ANDY_SDK_VERSION} | ${key} */`,
        ";(function () {",
        "if (window.Andy) return;",
        `var SDK_VERSION = ${ANDY_SDK_VERSION};`,
        `var MODULE_IDS = ${JSON.stringify(modules.map((module) => module.id))};`,
        ...modules.map(moduleSource),
        "core.seal();",
        "})();",
        "",
    ].join("\n");
    const sha256 = sha256Hex(source);
    const bundle = { fileName: `pf-runtime.${sha256.slice(0, 12)}.js`, sha256, source };
    bundles.set(key, bundle);
    return bundle;
}

const HEAD_TAG = /<head(?:\s[^>]*)?>/i;
const HTML_TAG = /<html(?:\s[^>]*)?>/i;
const DOCTYPE = /<!doctype[^>]*>/i;
/** The current tag: removed exactly, so stripping a delivered document gives back its input. */
const ANDY_RUNTIME_TAG = /<script\b(?=[^>]*\bdata-andy-runtime\s*=)[^>]*>[\s\S]*?<\/script>/gi;
/** Legacy spellings (pf-*.v1.js files, the inline Arcade SDK): removed with surrounding blanks. */
const LEGACY_RUNTIME_TAG = /[ \t\r\n]*<script\b(?=[^>]*\b(?:data-pf-runtime-module|data-andy-arcade-runtime)\s*=)[^>]*>[\s\S]*?<\/script>\s*/gi;
const CONFIG_ATTRIBUTE = /\bdata-andy-config\s*=\s*"([^"]*)"/i;

function removeAll(html: string, pattern: RegExp): string {
    let stripped = html;
    let previous: string;
    do {
        previous = stripped;
        stripped = previous.replace(pattern, "");
    } while (stripped !== previous);
    return stripped;
}

/** Removes every platform runtime tag, current and legacy, and the page anchors of `site`; nothing else. */
export function stripAndyRuntime(html: string): string {
    return stripSitePageAnchors(removeAll(removeAll(html, ANDY_RUNTIME_TAG), LEGACY_RUNTIME_TAG));
}

function escapeAttribute(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function unescapeAttribute(value: string): string {
    return value.replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

/** The config a delivered document carries, or null. */
export function readAndyRuntimeConfig(html: string): AndyRuntimeConfig | null {
    const tag = html.match(new RegExp(ANDY_RUNTIME_TAG.source, "i"))?.[0];
    const raw = tag?.slice(0, tag.indexOf(">") + 1).match(CONFIG_ATTRIBUTE)?.[1];
    if (raw === undefined) return null;
    try {
        const parsed = JSON.parse(unescapeAttribute(raw)) as AndyRuntimeConfig;
        return parsed && parsed.version === "andy-config-v1" ? parsed : null;
    } catch {
        return null;
    }
}

export function assertInlineRuntimeSource(source: string): string {
    if (/<\/script/i.test(source)) {
        throw Object.assign(new Error("Platform runtime source contains a closing script tag"), {
            statusCode: 422,
            code: "UNSAFE_INLINE_RUNTIME_MODULE",
        });
    }
    return source;
}

function injectAtHead(html: string, tag: string): string {
    if (HEAD_TAG.test(html)) return html.replace(HEAD_TAG, (head) => `${head}${tag}`);
    if (HTML_TAG.test(html)) return html.replace(HTML_TAG, (open) => `${open}${tag}`);
    if (DOCTYPE.test(html)) return html.replace(DOCTYPE, (doctype) => `${doctype}${tag}`);
    return `${tag}${html}`;
}

export interface AndyRuntimeDeliveryInput {
    /** Generated JavaScript delivered next to the html (script.js); read for references only. */
    js?: string | null;
    /**
     * The owner's form config. `undefined`: keep the one the document already carries (a preview
     * the API compiled); `null`: no forms.
     */
    forms?: AndyFormsRuntimeConfig | null;
    force?: readonly AndyModuleId[];
    delivery: AndyRuntimeDelivery;
    /**
     * The transport capabilities that reach a server use; `platform` when absent. The ZIP export
     * passes `kit` with `exportedAt` (the bundle bytes do not change, only the config).
     */
    transport?: AndyTransportName;
    exportedAt?: string;
    /**
     * Site data (D3b). `undefined`: keep what the document carries; `null`: none. Written only when
     * the plan has the `data` module.
     */
    data?: AndyDataRuntimeConfig | null;
    /** Published sites only: the statistics endpoint; written when the plan has `analytics`. */
    analytics?: { endpoint: string } | null;
}

export interface AndyRuntimeDeliveryResult {
    html: string;
    plan: RuntimePlan | null;
    /** `external-files` only: the bundle to write next to index.html. */
    files: Record<string, string>;
}

/** The one injection point. See the module comment. */
export function applyAndyRuntime(html: string, input: AndyRuntimeDeliveryInput): AndyRuntimeDeliveryResult {
    const carried = input.forms === undefined || input.data === undefined ? readAndyRuntimeConfig(html) : null;
    const clean = stripAndyRuntime(html);
    const forms = input.forms === undefined ? carried?.forms ?? null : input.forms;
    const transport = input.transport && input.transport !== "platform" ? input.transport : undefined;
    const plan = resolveAndyRuntimePlan({ sources: [clean, input.js], forms, force: input.force, transport });
    if (!plan) return { html: clean, plan: null, files: {} };

    const bundle = buildAndyRuntimeBundle(plan.modules.map((module) => module.id as AndyModuleId));
    const enabledForms = forms && forms.enabled ? forms : null;
    const dataConfig = plan.modules.some((module) => module.id === "data")
        ? (input.data === undefined ? carried?.data ?? null : input.data)
        : null;
    const analyticsConfig = plan.modules.some((module) => module.id === "analytics") && input.analytics ? input.analytics : null;
    const config: AndyRuntimeConfig | null = enabledForms || transport || dataConfig || analyticsConfig
        ? {
            version: "andy-config-v1",
            ...(transport ? { transport } : {}),
            ...(transport && input.exportedAt ? { exportedAt: input.exportedAt } : {}),
            ...(enabledForms ? { forms: enabledForms } : {}),
            ...(dataConfig ? { data: dataConfig } : {}),
            ...(analyticsConfig ? { analytics: { endpoint: analyticsConfig.endpoint } } : {}),
        }
        : null;
    const attributes = [
        `data-andy-runtime="${bundle.sha256.slice(0, 12)}"`,
        `data-andy-modules="${plan.modules.map((module) => module.id).join(",")}"`,
        ...(config ? [`data-andy-config="${escapeAttribute(JSON.stringify(config))}"`] : []),
    ].join(" ");
    const tag = input.delivery === "inline-preview"
        ? `<script ${attributes}>${assertInlineRuntimeSource(bundle.source)}</script>`
        : input.delivery === "external-files"
            ? `<script src="${bundle.fileName}" ${attributes}></script>`
            : `<script ${attributes}></script>`;
    // Page anchors make `#/id` links work without JS. Not in `reference`: that html is what the
    // owner reads and edits, and the browser adds them when it builds the frame.
    const body = input.delivery !== "reference" && plan.modules.some((module) => module.id === "site")
        ? addSitePageAnchors(clean)
        : clean;
    return {
        html: injectAtHead(body, tag),
        plan,
        files: input.delivery === "external-files" ? { [bundle.fileName]: bundle.source } : {},
    };
}
