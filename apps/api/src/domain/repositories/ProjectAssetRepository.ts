import type { AssetScope, AssetSource, AssetStyleRole, ProjectAsset, AssetSemanticMetadata, AssetGenerationStatus, AssetGenerationMetadata, AssetGenerationUsageSummary, ProjectAssetWebReference } from "../entities/ProjectAsset";
import type { AssetEnrichmentTrace } from "../entities/AssetEnrichmentTrace";

export interface ProjectAssetRepository {
    create(input: {
        projectId: string;
        userId: string;
        originalName: string;
        storedFilename: string;
        mimeType: string;
        fileSize: number;
        source: AssetSource;
        scope?: AssetScope;
        label?: string;
        useInProject?: boolean;
        styleRole?: AssetStyleRole;
        descriptionText?: string;
        externalUrl?: string;
        generationStatus?: AssetGenerationStatus;
        generationPrompt?: string;
        generationMetadata?: AssetGenerationMetadata;
        semanticMetadata?: AssetSemanticMetadata;
    }): Promise<ProjectAsset>;

    listByProject(projectId: string, userId: string, source?: AssetSource): Promise<ProjectAsset[]>;

    /** All assets owned by the user across all projects (for the user media library). */
    listByUser(userId: string): Promise<ProjectAsset[]>;

    findById(id: string, projectId: string, userId: string): Promise<ProjectAsset | null>;

    /** Lookup by ID only — no ownership check. Used exclusively by the public media serve route. */
    findByIdPublic(id: string): Promise<ProjectAsset | null>;

    delete(id: string, projectId: string, userId: string): Promise<boolean>;

    /**
     * Assets owned exclusively by this project — scope `"project"` (or a legacy row predating the
     * `scope` field, which defaults the same way `create()` does). Excludes `"user"` and `"global"`
     * scoped assets even when their `projectId` matches: those are the user's reusable media
     * library (see `listByUser`) and must survive the project that first created them.
     *
     * Used by the delete-project cascade to know which files to remove before `deleteByProject`
     * removes the rows — the same set, by construction.
     */
    listOwnedByProject(projectId: string, userId: string): Promise<ProjectAsset[]>;

    /**
     * Delete-project cascade — removes every row `listOwnedByProject` would return. Returns the
     * number removed. DB-only: the caller (`DeleteProject`) deletes each asset's file first via
     * `IFileStorage.deleteUpload`, the same call `DeleteProjectAsset` makes for a single asset —
     * one file-deletion path, reused rather than duplicated.
     */
    deleteByProject(projectId: string, userId: string): Promise<number>;

    /** Total size in bytes for all assets in the project (user uploads only, for quota). */
    totalProjectSize(projectId: string, userId: string): Promise<number>;

    countByProject(projectId: string, userId: string): Promise<number>;

    summarizeGenerationByProject(projectId: string, userId: string): Promise<AssetGenerationUsageSummary>;

    /** Returns a map of projectId -> total image generation cost (EUR) for all assets of a user. */
    summarizeGenerationCostsByUser(userId: string): Promise<Record<string, number>>;

    listRecentGeneratedByProject(projectId: string, userId: string, limit?: number): Promise<ProjectAsset[]>;

    summarizeGenerationAll(): Promise<AssetGenerationUsageSummary>;

    listRecentGeneratedAll(limit?: number): Promise<ProjectAsset[]>;

    /** Persists an enrichment trace produced by the Document Context Layer pipeline. Ownership enforced via projectId. */
    saveEnrichmentTrace(
        id: string,
        projectId: string,
        trace: AssetEnrichmentTrace,
    ): Promise<ProjectAsset | null>;

    /** Partial update of user-editable metadata fields. Enforces ownership via projectId/userId. */
    update(
        id: string,
        projectId: string,
        userId: string,
        data: Partial<{
            originalName: string;
            storedFilename: string;
            label: string;
            useInProject: boolean;
            styleRole: AssetStyleRole;
            descriptionText: string;
            mimeType: string;
            fileSize: number;
            generationStatus: AssetGenerationStatus;
            generationPrompt: string;
            generationMetadata: AssetGenerationMetadata;
            semanticMetadata: AssetSemanticMetadata;
        }>
    ): Promise<ProjectAsset | null>;

    /** Stores what a `url_reference` asset's page gave (STYLE_FROM_URL.md U2). Ownership enforced. */
    saveWebReference(id: string, projectId: string, userId: string, webReference: ProjectAssetWebReference): Promise<ProjectAsset | null>;

    /**
     * The owner's most recent reading of `externalUrl` that went to the network (`webReference.fetched`)
     * at or after `since`, in any of their projects; `excludeId` is skipped. Basis of the 24 h reuse.
     */
    findLatestWebReading(userId: string, externalUrl: string, since: Date, excludeId?: string): Promise<ProjectAsset | null>;

    /** Readings that went to the network for this owner at or after `since` (the daily limit). */
    countWebReadingsSince(userId: string, since: Date): Promise<number>;

    /** Remove every asset row an account owns, library assets included (account deletion). */
    deleteByUser(userId: string): Promise<number>;
}
