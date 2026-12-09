import { z } from "zod";

/**
 * artifactProfile — what one artifact version contains and asks for, computed once by the
 * deterministic scanner when the version is written (M1, SDK_PLAN_REVIEW_2026-11-30 §7,
 * PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30 §5).
 *
 * Immutable like the version: server-computed (a client value is discarded), not part of
 * `contentHash`, never recomputed when the scanner improves — `scannerVersion` says which rules
 * applied. Versions written before M1 have no profile ("legacy, not analysed"); there is no
 * backfill. Mutable facts (forms operational, update available) are computed on read, never here.
 */

export const ARTIFACT_PROFILE_VERSION = "artifact-profile-v1" as const;
/** Bump when a rule is added or its criterion changes. */
export const ARTIFACT_SCANNER_VERSION = 2;

export const ARTIFACT_CAPABILITIES = [
    "forms",
    "site-pages",
    "ui",
    "data-lists",
    "arcade",
    "saves",
    "leaderboard",
    "sound",
] as const;
export type ArtifactCapability = (typeof ARTIFACT_CAPABILITIES)[number];

/** F = broken behaviour (or a publish refusal under the new contract), W = warn, I = info. */
export const ARTIFACT_DIAGNOSTIC_SEVERITIES = ["F", "W", "I"] as const;
export type ArtifactDiagnosticSeverity = (typeof ARTIFACT_DIAGNOSTIC_SEVERITIES)[number];

/**
 * The closed list of diagnostic codes (review §5). Grouped as in the review; a code's severity
 * is emitted with it because a few codes change severity with context (LINK_DEAD, REPEATED_BLOCKS,
 * ARCADE_SCORE_SUBMIT).
 */
export const ARTIFACT_DIAGNOSTIC_CODES = [
    // 5.1 Structure and delivery
    "STRUCT_SCRIPT_REF", "STRUCT_INLINE_SCRIPT", "STRUCT_STYLE_REF", "STRUCT_LOCAL_FILE",
    "STRUCT_EXTERNAL_HOST", "STRUCT_LIB_UNPINNED", "STRUCT_LIB_UNUSED", "STRUCT_MODULE", "JS_SYNTAX",
    "SDK_REDEFINED", "ANDY_MARKER_UNKNOWN", "ANDY_VALUE_INVALID", "STORAGE_USED", "SIZE_HTML",
    "CLASSLIST_REPEATED", "REPEATED_BLOCKS", "JS_COMMENT_SHARE",
    // 5.2 Visibility, links, media
    "REVEAL_JS_GATED", "AOS_ORPHAN", "LINK_DEAD", "LINK_ANCHOR_BROKEN", "IMG_ALT_MISSING",
    "MEDIA_PLACEHOLDER_UNRESOLVED", "MEDIA_PROVIDER_URL",
    // 5.3 Forms
    "FORM_UNMANAGED", "FORM_SLOT_MISSING", "FORM_SLOT_ORPHAN", "FORM_SLOT_DUPLICATED",
    "FORM_SLOT_NOT_EMPTY", "FORM_SLOT_QUERIED", "FORM_MANIFEST_REPAIRED", "MIXED_FORM",
    // 5.4 Site, pages, data
    "NAV_TOGGLE_CUSTOM", "NAV_TOGGLE_NO_ARIA", "MIXED_MENU", "SCROLL_JS_REDUNDANT",
    "SITE_PAGE_ID_INVALID", "SITE_PAGE_DUPLICATED", "SITE_PAGE_NESTED", "SITE_PAGE_SINGLE",
    "SITE_LINK_UNKNOWN_PAGE", "SITE_PAGE_UNREACHABLE", "MIXED_ROUTING", "DATA_LIST_UNDECLARED",
    "DATA_TEMPLATE_MISSING", "DATA_FIELD_UNKNOWN", "DATA_NOT_INDEXED", "DATA_SEED_INVALID", "MIXED_DATA",
    // 5.5 Arcade
    "ARCADE_CONFIGURE_MISSING", "ARCADE_CONFIG_INVALID", "TOUCH_CONTROLS_CUSTOM", "GAMEPAD_API_USED",
    "ARCADE_KEYS_INCOMPLETE", "ARCADE_PAUSE_HOOK_MISSING", "ARCADE_NO_VISIBILITY_PAUSE",
    "ARCADE_FIT_MISSING", "ARCADE_SCORE_SUBMIT", "ARCADE_SAVE_NO_CATCH", "LOOP_NO_FIXED_STEP",
    "AUDIO_FILE_USED", "SOUND_UNKNOWN", "ENGINE_INVALID", "ENGINE_NO_GUARD", "ARCADE_PAGE_CHROME",
    "ARCADE_NOSCRIPT_MISSING",
    // SEO (scanner v2, SEO_PUBLISHED_SITES.md): canonical, robots, Open Graph, twitter or JSON-LD
    // written by the model; the platform writes them at publish and its own win.
    "SEO_PLATFORM_TAG",
] as const;
export type ArtifactDiagnosticCode = (typeof ARTIFACT_DIAGNOSTIC_CODES)[number];

/** Entries kept in the stored profile; `counts` and `score` always cover every diagnostic. */
export const ARTIFACT_PROFILE_MAX_DIAGNOSTICS = 20;

export const artifactDiagnosticSchema = z.object({
    code: z.enum(ARTIFACT_DIAGNOSTIC_CODES),
    severity: z.enum(ARTIFACT_DIAGNOSTIC_SEVERITIES),
    count: z.number().int().positive(),
});
export type ArtifactDiagnostic = z.infer<typeof artifactDiagnosticSchema>;

export const artifactProfileSchema = z.object({
    version: z.literal(ARTIFACT_PROFILE_VERSION),
    scannerVersion: z.number().int().positive(),
    /** Major of the LLM contract the content follows, from the markers and globals found; null = no SDK use. */
    sdk: z.object({
        major: z.number().int().nonnegative(),
        globals: z.array(z.enum(["Andy", "AndyArcade"])).max(2),
    }).nullable(),
    capabilities: z.array(z.enum(ARTIFACT_CAPABILITIES)).max(ARTIFACT_CAPABILITIES.length),
    forms: z.object({ managed: z.number().int().nonnegative(), unmanaged: z.number().int().nonnegative() }),
    /** `data-andy-page` count; 0 for a single page. */
    pages: z.number().int().nonnegative(),
    arcade: z.object({ touch: z.string().max(20).nullable(), usesLoop: z.boolean() }).optional(),
    bytes: z.object({
        html: z.number().int().nonnegative(),
        css: z.number().int().nonnegative(),
        js: z.number().int().nonnegative(),
    }),
    /** Every diagnostic, by severity — exact even when `diagnostics` is capped. */
    counts: z.object({
        fail: z.number().int().nonnegative(),
        warn: z.number().int().nonnegative(),
        info: z.number().int().nonnegative(),
    }),
    /** max(0, 100 − 15×F − 4×W); I ignored. For the stress batch and the corpus report, not the shelf. */
    score: z.number().int().min(0).max(100),
    /** F first, then W, then I; within a severity by count. At most ARTIFACT_PROFILE_MAX_DIAGNOSTICS. */
    diagnostics: z.array(artifactDiagnosticSchema).max(ARTIFACT_PROFILE_MAX_DIAGNOSTICS),
});
export type ArtifactProfile = z.infer<typeof artifactProfileSchema>;

/** One occurrence per entry; `count` is how many times the code fired with that severity. */
export function artifactProfileScore(diagnostics: ReadonlyArray<Pick<ArtifactDiagnostic, "severity" | "count">>): number {
    let fail = 0;
    let warn = 0;
    for (const entry of diagnostics) {
        if (entry.severity === "F") fail += entry.count;
        else if (entry.severity === "W") warn += entry.count;
    }
    return Math.max(0, 100 - 15 * fail - 4 * warn);
}

/** Summary the shelves show; reads only the profile (review §5.6, plan review §7.6). */
export interface ArtifactProfileSummaryDto {
    /** "none" when the version uses no SDK, "legacy" when it has no profile. */
    sdk: string;
    capabilities: ArtifactCapability[];
    forms: { managed: number; unmanaged: number };
    pages: number;
    /** Fail + warn diagnostics: the "n issues" chip. */
    issues: number;
    score: number;
    scannerVersion: number;
}

export function summarizeArtifactProfile(profile: ArtifactProfile | undefined | null): ArtifactProfileSummaryDto | null {
    if (!profile) return null;
    return {
        sdk: profile.sdk ? `${profile.sdk.major}` : "none",
        capabilities: [...profile.capabilities],
        forms: { ...profile.forms },
        pages: profile.pages,
        issues: profile.counts.fail + profile.counts.warn,
        score: profile.score,
        scannerVersion: profile.scannerVersion,
    };
}
