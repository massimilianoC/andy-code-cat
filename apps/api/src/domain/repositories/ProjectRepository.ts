import type { Project, ProjectFormSettings, ProjectNotificationSettings, ProjectSeo, ProjectSiteMeta, ProjectTemplateResolution } from "../entities/Project";

export interface AdminProjectFilters {
    search?: string;   // matches project name (case-insensitive)
    ownerId?: string;  // filter by ownerUserId
    presetId?: string; // filter by presetId
}

export interface AdminProjectListResult {
    projects: Project[];
    total: number;
}

/** The two kinds of project (docs/specs/KIOSK_MODE.md §12.4): one with an artifact, or a kiosk. */
export type ProjectKind = "artifact" | "kiosk";

/**
 * What every kind of project shares: its identity (name, guide, cover) and its owner. Read by the
 * routes and resolvers that work on a kiosk as on any project (brief and style, media, analytics,
 * costs, the guide chain); every artifact action keeps reading `findByIdForUser`, which never
 * returns a kiosk.
 */
export interface ProjectIdentity {
    id: string;
    name: string;
    kind: ProjectKind;
    parentProjectId?: string;
    coverAssetId?: string;
}

export interface ProjectRepository {
    create(ownerUserId: string, name: string, presetId?: string): Promise<Project>;
    /** The owner's projects; deleted ones only with `includeDeleted` (costs, account deletion). */
    listForUser(userId: string, options?: { includeDeleted?: boolean }): Promise<Project[]>;
    findByIdForUser(projectId: string, userId: string, options?: { includeDeleted?: boolean }): Promise<Project | null>;
    /** A live project of the owner of either kind (artifact or kiosk); null otherwise. */
    findIdentityForUser(projectId: string, userId: string): Promise<ProjectIdentity | null>;
    /** A project that was not deleted. */
    findById(projectId: string): Promise<Project | null>;
    /** Sets or clears (null) the guide project; false if not found or not owned. Validation is ManageProject's. */
    setParent(projectId: string, userId: string, parentProjectId: string | null): Promise<boolean>;
    /** Whether any live project of the owner has this one as its guide. */
    isGuide(projectId: string, userId: string): Promise<boolean>;
    /** Soft delete (owner, 2026-12-07): marks the project deleted; false if not found, not owned or already deleted. */
    softDeleteById(projectId: string, userId: string, at?: Date): Promise<boolean>;
    /** Removes the row for good (account deletion only); returns false if not found or not owned by userId. */
    deleteById(projectId: string, userId: string): Promise<boolean>;
    /** Rename a project; returns updated project or null if not found / not owned. */
    rename(projectId: string, userId: string, name: string): Promise<Project | null>;
    /** Update mutable project metadata; returns updated project or null if not found / not owned. */
    update(projectId: string, userId: string, input: { name?: string; presetId?: string; templateResolution?: ProjectTemplateResolution; outputLanguage?: string }): Promise<Project | null>;
    /** Updates only owner-managed form delivery configuration. Auth/sandbox stays in the presentation layer. */
    updateFormSettings(projectId: string, userId: string, settings: ProjectFormSettings): Promise<Project | null>;
    updateNotificationSettings(projectId: string, userId: string, settings: ProjectNotificationSettings): Promise<Project | null>;
    /**
     * null goes back to the automatic featured image (the active version's screenshot). A kiosk's
     * cover only with `kind: "kiosk"`, which the kiosk-aware route passes after its own check.
     */
    setCover(projectId: string, userId: string, assetId: string | null, kind?: ProjectKind): Promise<Project | null>;
    /** Owner's accessibility switches (ACCESSIBILITY_LAYER_SPEC.md); fields left undefined are kept. */
    setAccessibility(projectId: string, userId: string, settings: { layer?: boolean; companion?: boolean; byDefault?: boolean }): Promise<Project | null>;
    /** Writes the synopsis and tags only when the project has none (atomic): true when written. */
    setSiteMetaIfAbsent(projectId: string, userId: string, meta: ProjectSiteMeta): Promise<boolean>;
    /** The owner's edit: replaces the synopsis and tags. */
    setSiteMeta(projectId: string, userId: string, meta: ProjectSiteMeta): Promise<Project | null>;
    /** The owner's SEO overrides, replaced as a whole (SEO_PUBLISHED_SITES.md). */
    setSeo(projectId: string, userId: string, seo: ProjectSeo): Promise<Project | null>;
    /** Records the owner's acceptance of the data export declaration; false when the project is not theirs. */
    recordDataExportResponsibility(projectId: string, userId: string, acceptance: { noticeVersion: string; acceptedAt: Date }): Promise<boolean>;
    // ── Admin ops ─────────────────────────────────────────────────────────────
    /** Superadmin list: deleted projects included, with their `deletedAt`. */
    listAllPaginated(page: number, limit: number, filters?: AdminProjectFilters): Promise<AdminProjectListResult>;
    countAll(): Promise<number>;
    adminDeleteById(projectId: string): Promise<boolean>;
}
