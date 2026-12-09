import type { ArtifactProfileSummaryDto, ProjectAccessibilityDto, ProjectSiteMetaDto } from "@andy-code-cat/contracts";
import { call } from "./call";

/** Shelf facts of the active version (M1): the stored profile summary plus the forms status computed on read. */
export interface ProjectArtifactStatus {
    /** null = the version predates the scanner (legacy, not analysed) or there is no version. */
    artifact: ArtifactProfileSummaryDto | null;
    forms: "none" | "active" | "not_configured" | "unmanaged" | null;
}

export interface Project {
    id: string;
    name: string;
    ownerUserId: string;
    presetId?: string;
    createdAt: string;
    /** Total LLM cost in EUR for this project (sum of succeeded runs). */
    totalCostEur?: number;
    /** Relative URL of the live published site, e.g. /p/{publishId}. Null if not published. */
    publishedUrl?: string | null;
    /** The same site by path, in subdomain mode only (PUBLISHED_SITE_ADDRESSES.md); null otherwise. */
    betaUrl?: string | null;
    /**
     * Snapshot ID of the active snapshot that has a ready Puppeteer thumbnail.
     * Present only after the background job completes. Used to build the thumbnail URL.
     */
    activeThumbnailSnapshotId?: string;
    /** Snapshot ID of the active version, with or without a thumbnail. */
    activeSnapshotId?: string;
    artifactStatus?: ProjectArtifactStatus;
    /** Records collected by the project's services (form submissions, scores, saves, records). */
    dataRecords?: number;
    /** Image asset chosen as featured image; absent = the active version's screenshot. */
    coverAssetId?: string;
    /** Synopsis and tags, written once from the first run's brief, then the owner's (ARCADE_LIBRARY_REVIEW.md §5). */
    siteMeta?: ProjectSiteMetaDto;
    /** The guide project this one inherits brief, style and brand from (KIOSK_MODE.md §9.1). */
    parentProjectId?: string;
}

export interface PresetOutputSpec {
    pageModel: 'single_page' | 'multi_page' | 'slide_deck' | 'print_a4';
    sectionModel: 'scroll' | 'paginated' | 'masonry' | 'stepped_form';
    recommendedPageCount?: number;
    aspectRatio?: '16:9' | '4:3' | 'A4_portrait' | 'A4_landscape' | 'free';
    cssConstraints?: string;
    printReady: boolean;
    systemPromptModule: string;
}

export interface PresetTagDefaults {
    visualTags?: string[];
    paletteTags?: string[];
    typographyTags?: string[];
    layoutTags?: string[];
    toneTags?: string[];
    featureTags?: string[];
    audienceTags?: string[];
    sectorTags?: string[];
}

export interface PresetRecommendedModelDto {
    provider: string;
    modelId: string;
    label?: string;
}

export interface ProjectPreset {
    id: string;
    label: string;
    labelIt: string;
    labelEn: string;
    hint: string;
    icon: string;
    category?: string;
    categoryLabel?: string;
    categoryHint?: string;
    tags?: string[];
    sortOrder?: number;
    isActive?: boolean;
    scope?: "global" | "user" | "project";
    status?: "draft" | "pending_review" | "published" | "archived";
    ownerUserId?: string;
    recommendedModel?: PresetRecommendedModelDto;
    outputSpec: PresetOutputSpec;
    defaultTags: PresetTagDefaults;
    briefTemplate: string;
    styleTemplate: string;
    briefGuideQuestions: string[];
}

export function getPresets() {
    return call<{ presets: ProjectPreset[] }>("GET", "/v1/presets");
}

export function listProjects(token: string) {
    return call<{ projects: Project[] }>("GET", "/v1/projects", undefined, {
        Authorization: `Bearer ${token}`,
    });
}

export function createProject(token: string, name: string, presetId?: string) {
    return call<{ project: Project }>("POST", "/v1/projects", { name, ...(presetId ? { presetId } : {}) }, {
        Authorization: `Bearer ${token}`,
    });
}

export function createSession(token: string, projectId: string) {
    return call<{ message: string; projectId: string }>(
        "POST",
        `/v1/projects/${projectId}/sessions`,
        {},
        {
            Authorization: `Bearer ${token}`,
            "x-project-id": projectId,
        }
    );
}

export function getProject(token: string, projectId: string) {
    return call<{ project: Project }>(
        "GET",
        `/v1/projects/${projectId}`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

/** Featured image: an image asset of the project, or null for the automatic screenshot. */
export function setProjectCover(token: string, projectId: string, assetId: string | null) {
    return call<{ project: Project }>(
        "PUT",
        `/v1/projects/${projectId}/cover`,
        { assetId },
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function renameProject(token: string, projectId: string, name: string) {
    return updateProject(token, projectId, { name });
}

/** `parentProjectId`: set the guide project, or clear it with null. */
export function updateProject(token: string, projectId: string, input: { name?: string; presetId?: string; parentProjectId?: string | null }) {
    return call<{ project: Project }>(
        "PATCH",
        `/v1/projects/${projectId}`,
        input,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function deleteProject(token: string, projectId: string) {
    return call<void>(
        "DELETE",
        `/v1/projects/${projectId}`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function duplicateProject(token: string, projectId: string, name?: string) {
    return call<{ project: Project }>(
        "POST",
        `/v1/projects/${projectId}/duplicate`,
        name ? { name } : {},
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export interface ProjectSessionSummary {
    userPrompt?: string;
    brief?: string;
    briefContentHash?: string;
    attachments: Array<{
        assetId?: string;
        filename?: string;
        mimeType?: string;
        sizeBytes?: number;
    }>;
}

/**
 * What is worth copying out of a project: the user's own words and the brief they became.
 *
 * Replaces reading `prePromptTemplate`, which is the same template for every project, and the
 * 250-char excerpt cached in localStorage, which is per-browser and vanishes on another device.
 */
export function getProjectSessionSummary(token: string, projectId: string): Promise<ProjectSessionSummary> {
    return call<ProjectSessionSummary>("GET", `/v1/projects/${projectId}/session-summary`, undefined, {
        Authorization: `Bearer ${token}`,
        "x-project-id": projectId,
    });
}

/** Accessibility switches of a project (ACCESSIBILITY_LAYER_SPEC.md). */
export function getProjectAccessibility(token: string, projectId: string) {
    return call<{ accessibility: ProjectAccessibilityDto }>(
        "GET",
        `/v1/projects/${projectId}/accessibility`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function setProjectAccessibility(token: string, projectId: string, settings: { layer?: boolean; companion?: boolean }) {
    return call<{ accessibility: ProjectAccessibilityDto }>(
        "PUT",
        `/v1/projects/${projectId}/accessibility`,
        settings,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

/** The owner's edit of the synopsis and tags; from then on no brief overwrites them. */
export function setProjectSiteMeta(token: string, projectId: string, input: { synopsis: string; tags: string[]; audience?: string }) {
    return call<{ siteMeta: ProjectSiteMetaDto }>(
        "PUT",
        `/v1/projects/${projectId}/site-meta`,
        input,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}
