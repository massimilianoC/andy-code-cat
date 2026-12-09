import type { ProjectAsset } from "../../domain/entities/ProjectAsset";
import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import type { SiteSeoImageSource } from "@andy-code-cat/contracts";

/**
 * The og:image of a published site (SEO_PUBLISHED_SITES.md): the owner's override → the project's
 * cover → the version's screenshot → none (twitter card `summary`). Only image assets of the project
 * itself; the chosen image is copied into the site as `og-image.{ext}`, so it is served by the site's
 * own address and survives a later change of the asset.
 */

/** Formats social networks read; anything else (SVG, AVIF…) falls back to the next source. */
const OG_IMAGE_TYPES: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
};

/** Larger files are skipped: social networks refuse them anyway (8 MB on the strictest). */
export const OG_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export interface SeoImageFiles {
    /** The bytes of a stored project asset file, or null when missing or larger than `maxBytes`. */
    readAsset(asset: ProjectAsset, maxBytes: number): Promise<Buffer | null>;
    /** The bytes of a version screenshot, or null when missing. */
    readThumbnail(storedPath: string, maxBytes: number): Promise<Buffer | null>;
}

export interface SeoImageDeps {
    assets: Pick<ProjectAssetRepository, "findById">;
    files?: SeoImageFiles;
}

export interface SeoImageChoice {
    source: SiteSeoImageSource;
    mimeType: string;
    fileName: string;
    assetId?: string;
    snapshotId?: string;
    /** Present when bytes were read (publish); absent for a view. */
    bytes?: Buffer;
}

function ogFileName(mimeType: string): string | null {
    const ext = OG_IMAGE_TYPES[mimeType.toLowerCase().split(";")[0]!.trim()];
    return ext ? `og-image.${ext}` : null;
}

/**
 * The image to use. With `read`, the bytes are read and a source whose file cannot be read falls
 * through to the next one (the reason is returned in `skipped`, for the log).
 */
export async function chooseSeoImage(
    deps: SeoImageDeps,
    input: {
        projectId: string;
        userId: string;
        imageAssetId?: string;
        coverAssetId?: string;
        snapshot: { id: string; thumbnailPath?: string };
        read: boolean;
    },
): Promise<{ choice: SeoImageChoice | null; skipped: string[] }> {
    const skipped: string[] = [];
    const candidates: Array<{ source: SiteSeoImageSource; assetId: string }> = [];
    if (input.imageAssetId) candidates.push({ source: "override", assetId: input.imageAssetId });
    if (input.coverAssetId && input.coverAssetId !== input.imageAssetId) candidates.push({ source: "cover", assetId: input.coverAssetId });

    for (const candidate of candidates) {
        const asset = await deps.assets.findById(candidate.assetId, input.projectId, input.userId).catch(() => null);
        const fileName = asset && !asset.externalUrl ? ogFileName(asset.mimeType) : null;
        if (!asset || !fileName) {
            skipped.push(`${candidate.source}: not an image of the project in a supported format`);
            continue;
        }
        const choice: SeoImageChoice = { source: candidate.source, mimeType: asset.mimeType.toLowerCase().split(";")[0]!.trim(), fileName, assetId: asset.id };
        if (!input.read) return { choice, skipped };
        const bytes = deps.files ? await deps.files.readAsset(asset, OG_IMAGE_MAX_BYTES).catch(() => null) : null;
        if (bytes) return { choice: { ...choice, bytes }, skipped };
        skipped.push(`${candidate.source}: file not readable or too large`);
    }

    if (input.snapshot.thumbnailPath) {
        const choice: SeoImageChoice = { source: "thumbnail", mimeType: "image/jpeg", fileName: "og-image.jpg", snapshotId: input.snapshot.id };
        if (!input.read) return { choice, skipped };
        const bytes = deps.files ? await deps.files.readThumbnail(input.snapshot.thumbnailPath, OG_IMAGE_MAX_BYTES).catch(() => null) : null;
        if (bytes) return { choice: { ...choice, bytes }, skipped };
        skipped.push("thumbnail: file not readable");
    }
    return { choice: null, skipped };
}
