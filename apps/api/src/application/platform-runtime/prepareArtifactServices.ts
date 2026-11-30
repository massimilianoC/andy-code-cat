import { applyAndyRuntime, type AndyModuleId, type AndyTransportName, type ProjectFormSettingsInput, type ServiceManifestV1 } from "@andy-code-cat/contracts";
import type { FormRuntimeArtifacts, FormRuntimeCompileResult, PlatformRuntimeDelivery } from "../forms/FormRuntimeAdapter";
import { compileConfiguredForms } from "../forms/FormRuntimeCompiler";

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
    serviceManifest?: ServiceManifestV1;
    formSettings?: ProjectFormSettingsInput;
    delivery: PlatformRuntimeDelivery;
    /**
     * Set by publish only: the site's publishId, from which capture forms get their same-origin
     * submit path. Preview and ZIP have no backend and pass none (FORMS_CAPTURE.md).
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
}): FormRuntimeCompileResult {
    const compiled = compileConfiguredForms(input.artifacts, input.serviceManifest, input.formSettings, { publishId: input.publishId });
    const runtime = applyAndyRuntime(compiled.artifacts.html, {
        js: compiled.artifacts.js,
        forms: compiled.formsConfig,
        force: input.force,
        delivery: input.delivery,
        transport: input.transport,
        exportedAt: input.exportedAt,
    });
    return {
        artifacts: { ...compiled.artifacts, html: runtime.html },
        compiledFormIds: compiled.compiledFormIds,
        ...(runtime.plan ? { runtimePlan: runtime.plan } : {}),
        runtimeFiles: runtime.files,
    };
}
