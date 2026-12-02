import { applySiteLegalLinks, sitePolicyPath, SITE_POLICY_EXPORT_FILE,
    applyAndyRuntime,
    siteEventsPath,
    collectionsOf,
    formsManifestOf,
    type AndyDataRuntimeConfig,
    type AndyModuleId,
    type AndyTransportName,
    type ProjectFormSettingsInput,
    type ServiceManifest,
} from "@andy-code-cat/contracts";
import type { FormRuntimeArtifacts, FormRuntimeCompileResult, PlatformRuntimeDelivery } from "../forms/FormRuntimeAdapter";
import { compileConfiguredForms } from "../forms/FormRuntimeCompiler";
import { A11Y_COMPANION_FILE, A11Y_COMPANION_SOURCE, A11Y_COMPANION_UPSTREAM } from "./a11yCompanion.generated";

/** The tag as inserted (followed by one newline), so removing it restores the page byte for byte. */
const A11Y_COMPANION_TAG = /<script\b[^>]*\bdata-andy-a11y\b[^>]*>\s*<\/script>\n?/gi;

/**
 * The visitor accessibility companion (ACCESSIBILITY_LAYER_SPEC.md §4): a self-hosted copy of
 * Sienna 2.1.0 (MIT), linked before </body> and returned as a file of the delivery. Only files
 * deliveries (publish, ZIP) carry it — never a preview or a screenshot. Any earlier tag is removed
 * first, so preparing twice never adds two.
 */
export function applyAccessibilityCompanion(html: string, enabled: boolean): { html: string; files: Record<string, string> } {
    const clean = html.replace(A11Y_COMPANION_TAG, "");
    if (!enabled) return { html: clean, files: {} };
    const tag = `<script src="${A11Y_COMPANION_FILE}" defer data-andy-a11y="${A11Y_COMPANION_UPSTREAM}"></script>`;
    const closeBody = clean.search(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i);
    const next = closeBody >= 0 ? `${clean.slice(0, closeBody)}${tag}\n${clean.slice(closeBody)}` : `${clean}\n${tag}`;
    return { html: next, files: { [A11Y_COMPANION_FILE]: A11Y_COMPANION_SOURCE } };
}

/** Same-origin base of a published site's data reads (`GET /p/{publishId}/_pf/data/{collection}`). */
export function siteDataBase(publishId: string): string {
    return `/p/${publishId}/_pf/data`;
}

/**
 * The `data` runtime config of a delivery: the collections the version declares, and, on a
 * published site, where they are read. Preview and ZIP get the declaration only: the workspace adds
 * the dataset when it builds the frame, and the export kit its own transport.
 */
export function siteDataRuntimeConfig(manifest: ServiceManifest | undefined, publishId?: string): AndyDataRuntimeConfig | null {
    const collections = collectionsOf(manifest).map((collection) => collection.id);
    if (collections.length === 0) return null;
    return { collections, ...(publishId ? { base: siteDataBase(publishId) } : {}) };
}

/**
 * Prepares a version for one delivery — server-side preview, capture, publish, ZIP — the only way
 * the API does it: the owner's forms compiled into the markup, then the platform runtime applied
 * by the one injection point shared with the web (`applyAndyRuntime`, docs/specs/ANDY_RUNTIME.md).
 *
 * `inline-preview` puts the bundle in the document (srcdoc, screenshot); `external-files` links
 * `pf-runtime.<hash12>.js` and returns it in `runtimeFiles`. A document that uses no platform
 * capability is returned as compiled, with no runtime.
 */
export function prepareArtifactServices(input: {
    artifacts: FormRuntimeArtifacts;
    serviceManifest?: ServiceManifest;
    formSettings?: ProjectFormSettingsInput;
    delivery: PlatformRuntimeDelivery;
    /**
     * Set by publish only: the site's publishId, from which capture forms get their same-origin
     * submit path and data lists their read path. Preview and ZIP have no backend and pass none
     * (FORMS_CAPTURE.md).
     */
    publishId?: string;
    /** Modules the delivery context always loads; no API delivery forces one today. */
    force?: readonly AndyModuleId[];
    /**
     * The ZIP export only: `kit`, so forms and saves go to the standalone server of the kit
     * (`server/server.mjs`) and are refused when it is absent; with the export date.
     */
    transport?: AndyTransportName;
    exportedAt?: string;
    /** Adds the visitor accessibility companion; honoured by the `external-files` delivery only. */
    accessibilityCompanion?: boolean;
}): FormRuntimeCompileResult {
    const compiled = compileConfiguredForms(input.artifacts, formsManifestOf(input.serviceManifest), input.formSettings, { publishId: input.publishId });
    // A published site (platform transport) always carries the statistics module, with its
    // same-origin endpoint. The ZIP export carries the same module INERT (no endpoint: it sends
    // nothing), so its bundle stays the publish bundle byte for byte. Previews never do.
    const published = Boolean(input.publishId) && !input.transport;
    const exported = input.transport === "kit";
    const runtime = applyAndyRuntime(compiled.artifacts.html, {
        js: compiled.artifacts.js,
        forms: compiled.formsConfig,
        force: published || exported ? [...(input.force ?? []), "analytics"] : input.force,
        analytics: published ? { endpoint: siteEventsPath(input.publishId!) } : null,
        delivery: input.delivery,
        transport: input.transport,
        exportedAt: input.exportedAt,
        data: siteDataRuntimeConfig(input.serviceManifest, input.publishId),
    });
    // Legal links (siteLegal.ts): the published site's policy, the ZIP's bundled copy, or inert.
    const legalBase = published ? sitePolicyPath(input.publishId!) : exported ? SITE_POLICY_EXPORT_FILE : null;
    const companion = applyAccessibilityCompanion(
        applySiteLegalLinks(runtime.html, legalBase),
        input.delivery === "external-files" && input.accessibilityCompanion === true,
    );
    return {
        artifacts: { ...compiled.artifacts, html: companion.html },
        compiledFormIds: compiled.compiledFormIds,
        ...(runtime.plan ? { runtimePlan: runtime.plan } : {}),
        runtimeFiles: { ...runtime.files, ...companion.files },
    };
}
