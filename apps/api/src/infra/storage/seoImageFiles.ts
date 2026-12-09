import type { SeoImageFiles } from "../../application/seo/seoImage";
import type { IFileStorage } from "./IFileStorage";

/** Reads a stream to a buffer, giving up (null) past `maxBytes`. */
async function readBounded(stream: NodeJS.ReadableStream, maxBytes: number): Promise<Buffer | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream as AsyncIterable<Buffer | string>) {
        const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        size += buffer.length;
        if (size > maxBytes) {
            (stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
            return null;
        }
        chunks.push(buffer);
    }
    return Buffer.concat(chunks);
}

/** The og:image sources of a published site, read from the configured storage (local or MinIO). */
export function createSeoImageFiles(storage: Pick<IFileStorage, "uploadFilePath" | "fileExists" | "createReadStream" | "getThumbnailStream">): SeoImageFiles {
    return {
        async readAsset(asset, maxBytes) {
            const filePath = storage.uploadFilePath(asset.userId, asset.projectId, asset.storedFilename);
            if (!(await storage.fileExists(filePath))) return null;
            return readBounded(await storage.createReadStream(filePath), maxBytes);
        },
        async readThumbnail(storedPath, maxBytes) {
            return readBounded(await storage.getThumbnailStream(storedPath), maxBytes);
        },
    };
}
