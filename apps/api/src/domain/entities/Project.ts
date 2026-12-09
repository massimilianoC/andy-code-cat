/**
 * Layer T resolution persisted on the project when Layer Φ (VibeClassify) resolves a
 * formatHint but no presetId (presetId already covers Layer B and is stored separately —
 * this field only carries the residual formatHint signal). Reused verbatim as
 * systemPromptLayers.TemplateResolution when composing subsequent turns, so Layer T stays
 * live across the whole conversation instead of only the first Vibe classify call.
 */
export interface ProjectTemplateResolution {
    formatHint?: string | null;
    confidence: number;
    reasoning: string;
    source: "layer_phi" | "user_explicit" | "guided_form";
}

/**
 * The project-owned BaaS configuration is deliberately separate from the LLM
 * manifest. Future service adapters may extend this object without changing
 * the immutable artifact contract.
 */
export interface ProjectFormPrivacyNotice {
    version: string;
    url: string;
    controllerName: string;
    contactEmail: string;
}

/** `mailto`: local hand-off to the visitor's email client; nothing is stored. */
export interface ProjectMailtoFormSettings {
    enabled: boolean;
    mode: "mailto";
    recipientEmail: string;
    privacyNotice: ProjectFormPrivacyNotice;
}

/** `capture`: validated server-side and stored in `form_submissions` (FORMS_CAPTURE.md). */
export interface ProjectCaptureFormSettings {
    enabled: boolean;
    mode: "capture";
    /** Kept from an earlier mailto configuration, never used by capture. */
    recipientEmail?: string;
    privacyNotice: ProjectFormPrivacyNotice;
}

export type ProjectFormSettings = ProjectMailtoFormSettings | ProjectCaptureFormSettings;

/** Where the owner hears about one kind of new project data (PROJECT_HUB_SPEC.md §5). */
export interface ProjectNotificationChannels {
    inApp: boolean;
    email: boolean;
}

export interface ProjectNotificationSettings {
    formSubmissions: ProjectNotificationChannels;
}

export interface ProjectServiceConfig {
    forms?: ProjectFormSettings;
    /** Absent until the owner changes it: the defaults of resolveProjectNotificationSettings apply. */
    notifications?: ProjectNotificationSettings;
}

/**
 * Synopsis and tags (ARCADE_LIBRARY_REVIEW.md §5): written once after the first version, from the
 * first run's brief; afterwards only the owner changes them. Never part of a version.
 */
export interface ProjectSiteMeta {
    synopsis: string;
    tags: string[];
    audience?: string;
    language?: string;
    source: "brief" | "user";
    /** Brief-derived only: the brief field the synopsis came from (`sourceRequest` is never published). */
    synopsisFrom?: "projectSummary" | "primaryGoal" | "sourceRequest";
    fromSnapshotId?: string;
    updatedAt: Date;
}

/**
 * The owner's SEO overrides of the published site (SEO_PUBLISHED_SITES.md): project data, never
 * version data. Absent fields are computed at publish; `indexable` absent means true.
 */
export interface ProjectSeo {
    title?: string;
    description?: string;
    imageAssetId?: string;
    indexable?: boolean;
}

export interface Project {
    id: string;
    ownerUserId: string;
    name: string;
    /** Optional preset ID from the PRESET_CATALOG. Undefined for fast-created projects. */
    presetId?: string;
    /** Layer T resolution when no preset matched — see ProjectTemplateResolution. */
    templateResolution?: ProjectTemplateResolution;
    /**
     * Resolved BCP-47 output language (e.g. "it", "en") persisted at Guided Mode launch /
     * Vibe intake. This is the explicit, highest-priority source for Layer L (OUTPUT LANGUAGE)
     * at generation time; when absent, the composer falls back to the client UI language sent
     * with the request, and finally to English. See OUTPUT_LANGUAGE_CONTROL_SPEC.md.
     */
    outputLanguage?: string;
    serviceConfig?: ProjectServiceConfig;
    /** Latest acceptance of the data responsibility declaration for ZIP exports with data. */
    dataExportResponsibility?: DataExportResponsibility;
    /** Image asset chosen as featured image; absent = the active version's screenshot. */
    coverAssetId?: string;
    /** The owner's accessibility switches; effective only where the superadmin made them available. */
    accessibility?: { layer?: boolean; companion?: boolean; byDefault?: boolean };
    /** Absent until the first version of a project with a brief, or the owner's first edit. */
    siteMeta?: ProjectSiteMeta;
    /** The owner's SEO overrides; absent until the owner edits them in the Hub's SEO tab. */
    seo?: ProjectSeo;
    createdAt: Date;
    /**
     * Set when the owner deleted the project (soft delete, owner 2026-12-07): it is gone from every
     * screen and every read of the owner and the public; its content is purged; the row stays for its
     * costs and for the superadmin. An account deletion removes it for good.
     */
    deletedAt?: Date;
    /**
     * The guide project this one inherits from (docs/specs/KIOSK_MODE.md §9.1): its moodboard
     * (brief, style notes, audience, tags) becomes the GUIDELINES of every brief and generation, and
     * its project-scope brand assets join the brand chain (platform → user → guide → project). Same
     * owner, one level: a guide has no guide of its own.
     */
    parentProjectId?: string;
}

/**
 * The owner declared, before exporting the project's data in a ZIP, that they take responsibility
 * as controller for it. Kept on the project (the export record expires after 24 h) and removed
 * with it.
 */
export interface DataExportResponsibility {
    noticeVersion: string;
    acceptedAt: Date;
    userId: string;
}
