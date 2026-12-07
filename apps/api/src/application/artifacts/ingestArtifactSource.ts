import { stripPlatformDelivery } from "@andy-code-cat/contracts";
import type { PreviewSnapshotArtifacts } from "../../domain/entities/PreviewSnapshot";
import { stripPlatformFormCss } from "../forms/FormRuntimeCompiler";
import { repairArtifactsForVisibility } from "../llm/artifactSafetyRepair";
import { injectStableIds, normalizeStoredHtml } from "../llm/htmlIdInjector";

/**
 * The one ingress of an artifact SOURCE (AL-009, AL-047): what every input path — a generation, a
 * focused patch, the code editor, a media save, the visual editor — becomes before it is stored.
 *
 * 1. Platform delivery removed (stripPlatformDelivery): runtime tag, compiled forms back to their
 *    slots, legal links back to bare markers, the platform's form stylesheet out of the css.
 *    A source holds what the delivery renders from.
 * 2. Known generation defects repaired (repairArtifactsForVisibility).
 * 3. Normalised (comments, blank lines, empty style attributes).
 * 4. Stable `data-pf-id` on every editing target, kept where present.
 *
 * Pure and idempotent: `ingest(ingest(x))` equals `ingest(x)` (tested), so a version saved back
 * unchanged — from any editor — hashes to its base and adds nothing (AL-045).
 */
export interface IngestedArtifactSource {
    artifacts: PreviewSnapshotArtifacts;
    /** Repairs applied in step 2, for the execution log. */
    repairs: string[];
    /** What step 1 had to take out: non-empty means the input was a delivered page, not a source. */
    deliveryRemoved: { runtime: boolean; forms: string[]; legal: boolean; formCss: boolean };
}

export function ingestArtifactSource(input: PreviewSnapshotArtifacts): IngestedArtifactSource {
    const rawHtml = input.html ?? "";
    if (!rawHtml) {
        return { artifacts: { html: "", css: input.css ?? "", js: input.js ?? "" }, repairs: [], deliveryRemoved: { runtime: false, forms: [], legal: false, formCss: false } };
    }
    const source = stripPlatformDelivery(rawHtml);
    const css = stripPlatformFormCss(input.css ?? "");
    const repaired = repairArtifactsForVisibility({ html: source.html, css, js: input.js ?? "" });
    return {
        artifacts: {
            html: injectStableIds(normalizeStoredHtml(repaired.html)),
            css: repaired.css,
            js: repaired.js,
        },
        repairs: repaired.repairs,
        deliveryRemoved: { ...source.removed, formCss: css !== (input.css ?? "") },
    };
}
