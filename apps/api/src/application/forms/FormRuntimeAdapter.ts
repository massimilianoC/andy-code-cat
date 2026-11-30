import type { AndyFormsRuntimeConfig, AndyRuntimeDelivery, ProjectFormSettingsInput, RuntimePlan, ServiceManifestV1 } from "@andy-code-cat/contracts";

export interface FormRuntimeArtifacts {
    html: string;
    css: string;
    js: string;
}

/** An artifact prepared for one delivery: forms compiled, the platform runtime applied. */
export interface FormRuntimeCompileResult {
    artifacts: FormRuntimeArtifacts;
    compiledFormIds: string[];
    /** Absent when the document needs no platform module. */
    runtimePlan?: RuntimePlan;
    /** `external-files` only: the runtime bundle to write next to index.html. */
    runtimeFiles: Record<string, string>;
}

export type PlatformRuntimeDelivery = AndyRuntimeDelivery;

export interface FormRuntimeMarkupResult {
    artifacts: FormRuntimeArtifacts;
    compiledFormIds: string[];
    /** The `forms` part of the runtime's public config; null when no form is compiled. */
    formsConfig: AndyFormsRuntimeConfig | null;
}

/**
 * Where the compiled artifact will run. Only a publish knows its publishId, so only a published
 * site gets a submit URL; preview and ZIP compile the same markup without one.
 */
export interface FormRuntimeContext {
    publishId?: string;
}

/**
 * Application boundary for artifact-side form delivery modes. Future modes
 * must implement this interface and be registered explicitly; generated code
 * never selects an arbitrary endpoint or adapter.
 */
export interface FormRuntimeAdapter<TSettings extends ProjectFormSettingsInput = ProjectFormSettingsInput> {
    readonly mode: TSettings["mode"];
    compileMarkup(
        artifacts: FormRuntimeArtifacts,
        manifest: ServiceManifestV1 | undefined,
        settings: TSettings,
        context: FormRuntimeContext,
    ): FormRuntimeMarkupResult;
}
