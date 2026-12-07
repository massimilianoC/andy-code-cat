import { SITE_META_LIMITS, normaliseSiteMetaTags } from "@andy-code-cat/contracts";
import type { ProjectSiteMeta } from "../../domain/entities/Project";

/**
 * A project's synopsis and tags from the brief its first run wrote (the guided intake stored as
 * `canonicalBrief.sourceFields`). Deterministic and model-free: no call, no cost, nothing in the
 * generation changes. Returns null when the brief says too little to describe the project.
 */
export function deriveSiteMetaFromBrief(
    fields: Record<string, unknown>,
    context: { snapshotId?: string; now: Date },
): ProjectSiteMeta | null {
    const text = (key: string): string => {
        const value = fields[key];
        return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
    };
    const synopsis = firstSentences(text("projectSummary") || text("primaryGoal") || text("sourceRequest"), SITE_META_LIMITS.synopsis);
    const styleAttributes = Array.isArray(fields.styleAttributes)
        ? fields.styleAttributes.filter((value): value is string => typeof value === "string")
        : [];
    const presetId = text("presetId");
    const tags = normaliseSiteMetaTags([...(presetId ? [presetId.replace(/[_-]+/g, " ")] : []), ...styleAttributes]);
    if (!synopsis && tags.length === 0) return null;
    const audience = text("audience").slice(0, SITE_META_LIMITS.audience).trim();
    const language = text("outputLanguage");
    return {
        synopsis,
        tags,
        ...(audience ? { audience } : {}),
        ...(language ? { language } : {}),
        source: "brief",
        ...(context.snapshotId ? { fromSnapshotId: context.snapshotId } : {}),
        updatedAt: context.now,
    };
}

/** At most two sentences, cut at a sentence end when one falls within the limit, else at a word. */
export function firstSentences(text: string, limit: number): string {
    if (!text) return "";
    const sentences = text.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? [text];
    let out = "";
    for (const sentence of sentences.slice(0, 2)) {
        const next = (out + " " + sentence.trim()).trim();
        if (next.length > limit) break;
        out = next;
    }
    if (out) return out;
    const cut = text.slice(0, limit - 1);
    return cut.slice(0, Math.max(cut.lastIndexOf(" "), Math.floor(limit / 2))).trim() + "…";
}
