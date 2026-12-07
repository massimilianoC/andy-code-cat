import {
    stripPlatformDelivery,
    type ArtifactConformance,
    type ProjectFormSettingsInput,
    type ServiceManifest,
} from "@andy-code-cat/contracts";
import type { PreviewSnapshotArtifacts } from "../../domain/entities/PreviewSnapshot";
import type { PlatformRuntimeDelivery } from "../forms/FormRuntimeAdapter";
import { prepareArtifactServices } from "../platform-runtime/prepareArtifactServices";
import { HttpError } from "../../presentation/http/errors/httpError";
import { stripPlatformFormCss } from "../forms/FormRuntimeCompiler";
import { assertGeneratedJavaScriptSyntax } from "./generatedJavaScriptSyntax";

/**
 * The conformance gate of a version (ARTIFACT_LIFECYCLE_SPEC.md §"Conformance gate"): deterministic,
 * model-free, milliseconds. Computed when a version is stored (recorded, never blocking the save:
 * a work in progress may be incomplete) and again before publish and ZIP, which refuse a version
 * with a `block` failure.
 *
 * What it guarantees for a version that passes: its source holds no state of an executed page, the
 * platform can render it in every delivery mode and get exactly the source back, every declared
 * form has its slot, and its JavaScript parses.
 */

/** Written only by the platform runtime in a running page (andySite, siteData, forms): never source. */
const RUNTIME_STATE = /\sdata-(?:andy-(?:js|site-ready|open|state|notice|item|draft|key|code|source)|pf-(?:mounted|state|manual-copy))(?=[\s=>/])|<style\b[^>]*\bdata-andy-(?:site|data)\b/i;

/** Settings that make every delivery compile the forms: the gate checks the markup, not an inbox. */
const GATE_FORM_SETTINGS: ProjectFormSettingsInput = {
    enabled: true,
    mode: "capture",
    recipientEmail: "conformance@example.invalid",
    privacyNotice: { version: "conformance", url: "https://example.invalid/privacy", controllerName: "conformance", contactEmail: "conformance@example.invalid" },
} as ProjectFormSettingsInput;

const MODES: ReadonlyArray<{ delivery: PlatformRuntimeDelivery; publishId?: string }> = [
    { delivery: "reference" },
    { delivery: "inline-preview" },
    { delivery: "external-files", publishId: "conform0" },
];

function inlineCopy(html: string, field: string, tag: "style" | "script"): boolean {
    const probe = field.trim().slice(0, 200);
    if (probe.length < 80) return false;
    const blocks = html.match(tag === "style" ? /<style\b[^>]*>[\s\S]*?<\/style>/gi : /<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    return blocks.some((block) => block.includes(probe));
}

export function checkArtifactConformance(
    artifacts: PreviewSnapshotArtifacts,
    serviceManifest: ServiceManifest | undefined,
): ArtifactConformance {
    const failures: ArtifactConformance["failures"] = [];
    const html = artifacts.html ?? "";
    const fail = (code: ArtifactConformance["failures"][number]["code"], severity: "block" | "warn", detail: string) => {
        if (failures.length < 20) failures.push({ code, severity, detail: detail.slice(0, 300) });
    };

    const runtimeState = html.match(RUNTIME_STATE);
    if (runtimeState) {
        fail("SOURCE_HAS_RUNTIME_STATE", "block", `La versione contiene lo stato di una pagina eseguita (${runtimeState[0].trim().slice(0, 60)}): è stata salvata dall'anteprima, non dal sorgente.`);
    }
    const source = stripPlatformDelivery(html);
    const sourceCss = stripPlatformFormCss(artifacts.css ?? "");
    if (sourceCss !== (artifacts.css ?? "")) {
        fail("SOURCE_HAS_DELIVERY", "warn", "Il CSS dei form della piattaforma è copiato nel CSS della versione: rimosso a ogni salvataggio.");
    }
    if (source.html !== html) {
        const parts = [source.removed.runtime && "runtime", source.removed.forms.length > 0 && `form ${source.removed.forms.join(", ")}`, source.removed.legal && "link legali"].filter(Boolean);
        fail("SOURCE_HAS_DELIVERY", "warn", `Prodotti della consegna nel sorgente (${parts.join(", ")}): rimossi a ogni consegna.`);
    }
    if (inlineCopy(html, artifacts.css ?? "", "style") || inlineCopy(html, artifacts.js ?? "", "script")) {
        fail("SOURCE_HAS_INLINE_COPY", "warn", "L'HTML contiene una copia inline del CSS o del JS della versione.");
    }

    for (const mode of MODES) {
        try {
            const rendered = prepareArtifactServices({
                artifacts: { html: source.html, css: sourceCss, js: artifacts.js ?? "" },
                serviceManifest,
                formSettings: GATE_FORM_SETTINGS,
                delivery: mode.delivery,
                publishId: mode.publishId,
            });
            if (stripPlatformDelivery(rendered.artifacts.html).html !== source.html || stripPlatformFormCss(rendered.artifacts.css).trim() !== sourceCss.trim()) {
                fail("ROUND_TRIP", "block", `Consegna "${mode.delivery}": togliendo ciò che la piattaforma aggiunge non si riottiene il sorgente.`);
            }
        } catch (error) {
            fail("FORM_SLOTS", "block", `Consegna "${mode.delivery}" rifiutata: ${error instanceof Error ? error.message : String(error)}`);
            break;
        }
    }

    try {
        assertGeneratedJavaScriptSyntax(artifacts.js ?? "");
    } catch (error) {
        fail("JS_SYNTAX", "block", error instanceof Error ? error.message : String(error));
    }

    return { version: 1, passed: !failures.some((failure) => failure.severity === "block"), failures };
}

/**
 * The gate itself: publish and ZIP refuse a version with a `block` failure, saying why. A version
 * stored from an executed page (2026-12-07) is refused here instead of being published as is.
 */
export function assertArtifactConformance(
    artifacts: PreviewSnapshotArtifacts,
    serviceManifest: ServiceManifest | undefined,
): ArtifactConformance {
    const verdict = checkArtifactConformance(artifacts, serviceManifest);
    if (!verdict.passed) {
        const reasons = verdict.failures.filter((failure) => failure.severity === "block").map((failure) => failure.detail);
        throw new HttpError("Artifact version is not conformant", {
            statusCode: 422,
            code: "ARTIFACT_NONCONFORMANT",
            userMessage: `Questa versione non supera i controlli di pubblicazione: ${reasons.join(" ")}`.slice(0, 600),
            details: { failures: verdict.failures },
        });
    }
    return verdict;
}
