import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import type { IFileStorage } from "../../infra/storage/IFileStorage";

export class DeleteProjectAsset {
    constructor(
        private readonly assetRepository: ProjectAssetRepository,
        private readonly storage: IFileStorage
    ) { }

    async execute(input: { assetId: string; projectId: string; userId: string }): Promise<void> {
        const asset = await this.assetRepository.findById(input.assetId, input.projectId, input.userId);
        if (!asset) {
            throw Object.assign(new Error("Asset not found"), { statusCode: 404 });
        }

        // Delete from filesystem first; if DB delete fails the file is already gone —
        // orphaned records are harmless since storedFilename is system-generated.
        await this.storage.deleteUpload(input.userId, asset.projectId, asset.storedFilename);
        // A url_reference keeps its page's screenshots as uploads of its own (STYLE_FROM_URL.md U2).
        for (const screenshot of Object.values(asset.webReference?.screenshots ?? {})) {
            if (screenshot) await this.storage.deleteUpload(input.userId, asset.projectId, screenshot);
        }
        await this.assetRepository.delete(input.assetId, input.projectId, input.userId);
    }
}
