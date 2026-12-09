import { z } from "zod";

/**
 * A project's synopsis and tags (docs/specs/ARCADE_LIBRARY_REVIEW.md §5): written once, after the
 * project's first version, from the brief its first run already wrote; afterwards only the owner
 * changes them. Project data, never version data: no turn rewrites it and the content hash of a
 * version never depends on it.
 */
export interface ProjectSiteMetaDto {
    /** One or two sentences. */
    synopsis: string;
    /** Short lowercase labels, without "#". */
    tags: string[];
    audience?: string;
    /** BCP-47 language of the synopsis (the project's output language). */
    language?: string;
    /** brief = derived from the first run's brief; user = edited by the owner. */
    source: "brief" | "user";
    /**
     * Brief-derived only: the brief field the synopsis was taken from. `sourceRequest` is the user's
     * raw prompt and is never published as a description (SEO_PUBLISHED_SITES.md, owner decision 3).
     */
    synopsisFrom?: SiteMetaSynopsisField;
    /** The version that was current when the brief-derived value was written. */
    fromSnapshotId?: string;
    updatedAt: string;
}

/** The brief fields a synopsis is derived from, in order of preference. */
export const SITE_META_SYNOPSIS_FIELDS = ["projectSummary", "primaryGoal", "sourceRequest"] as const;
export type SiteMetaSynopsisField = (typeof SITE_META_SYNOPSIS_FIELDS)[number];

export const SITE_META_LIMITS = { synopsis: 400, tags: 10, tag: 32, audience: 200 } as const;

/** One tag as stored: lowercase, no "#", spaces collapsed, at most SITE_META_LIMITS.tag chars. */
export function normaliseSiteMetaTag(raw: string): string {
    return raw.replace(/^#+/, "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, SITE_META_LIMITS.tag).trim();
}

/** Tags as stored: normalised, non-empty, without duplicates, at most SITE_META_LIMITS.tags. */
export function normaliseSiteMetaTags(raw: readonly string[]): string[] {
    const seen = new Set<string>();
    for (const tag of raw.map(normaliseSiteMetaTag)) {
        if (tag && !seen.has(tag)) seen.add(tag);
        if (seen.size === SITE_META_LIMITS.tags) break;
    }
    return [...seen];
}

/** PUT /v1/projects/:projectId/site-meta — the owner's edit. */
export const updateProjectSiteMetaSchema = z.object({
    synopsis: z.string().trim().max(SITE_META_LIMITS.synopsis),
    tags: z.array(z.string().max(80)).max(30).transform(normaliseSiteMetaTags),
    audience: z.string().trim().max(SITE_META_LIMITS.audience).optional(),
}).strict();
export type UpdateProjectSiteMetaInput = z.infer<typeof updateProjectSiteMetaSchema>;
