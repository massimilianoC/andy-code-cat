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
    // The visitor accessibility companion (`a11y` module): publish and ZIP only, when it applies.
    const companion = input.delivery === "external-files" && input.accessibilityCompanion === true;
    const runtime = applyAndyRuntime(compiled.artifacts.html, {
        js: compiled.artifacts.js,
        forms: compiled.formsConfig,
        force: published || exported
            ? [...(input.force ?? []), "analytics", ...(companion ? ["a11y" as const] : [])]
            : input.force,
        analytics: published ? { endpoint: siteEventsPath(input.publishId!) } : null,
        delivery: input.delivery,
        transport: input.transport,
        exportedAt: input.exportedAt,
        data: siteDataRuntimeConfig(input.serviceManifest, input.publishId),
    });
    // Legal links (siteLegal.ts): the published site's policy, the ZIP's bundled copy, or inert.
    const legalBase = published ? sitePolicyPath(input.publishId!) : exported ? SITE_POLICY_EXPORT_FILE : null;
    return {
        artifacts: { ...compiled.artifacts, html: applySiteLegalLinks(runtime.html, legalBase) },
        compiledFormIds: compiled.compiledFormIds,
        ...(runtime.plan ? { runtimePlan: runtime.plan } : {}),
        runtimeFiles: runtime.files,
    };
}
