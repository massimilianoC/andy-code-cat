/**
 * What the shelves show about a project's active version: the stored profile (immutable) plus
 * the facts that change with settings, computed on read (SDK_PLAN_REVIEW_2026-11-30 §7.1, §7.5).
 */
import { summarizeArtifactProfile, type ArtifactProfile, type ArtifactProfileSummaryDto } from "@andy-code-cat/contracts";

/**
 * none — the version has no form; active — platform forms with settings; not_configured — platform
 * forms without settings (they do not deliver); unmanaged — a hand-made form that delivers nothing.
 */
export type ProjectFormsStatus = "none" | "active" | "not_configured" | "unmanaged";

export interface ProjectArtifactStatusDto {
    /** null = the active version predates the scanner (legacy, not analysed) or there is none. */
    artifact: ArtifactProfileSummaryDto | null;
    forms: ProjectFormsStatus | null;
}

export function describeProjectArtifactStatus(
    profile: ArtifactProfile | undefined,
    formsConfigured: boolean,
): ProjectArtifactStatusDto {
    const artifact = summarizeArtifactProfile(profile);
    if (!profile) return { artifact, forms: null };
    const forms: ProjectFormsStatus = profile.forms.managed > 0
        ? (formsConfigured ? "active" : "not_configured")
        : profile.forms.unmanaged > 0 ? "unmanaged" : "none";
    return { artifact, forms };
}
