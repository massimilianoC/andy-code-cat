import type { BrandAssetRepository } from "../../domain/repositories/BrandAssetRepository";
import type { BrandAsset, BrandAssetScope, BrandAssetPolicy, BrandAssetRole } from "../../domain/entities/BrandAsset";

export interface ResolvedBrandEntry {
    id: string;
    scope: BrandAssetScope;
    role: BrandAssetRole;
    customRoleLabel?: string;
    policy: BrandAssetPolicy;
    valueType: BrandAsset["valueType"];
    displayValue: string;
    originalName?: string;
    description?: string;
    /** From the guide project (KIOSK_MODE.md §9.1), not the project's own. */
    fromGuide?: boolean;
}

export interface ResolvedBrandContext {
    entries: ResolvedBrandEntry[];
    hasMustUse: boolean;
}

const SCOPE_ORDER: Record<BrandAssetScope, number> = { platform: 0, user: 1, project: 3 };
/**
 * The guide chain's assets sit between the user's and the project's own, outer first: a kiosk's
 * guide project, then the kiosk (KIOSK_MODE.md §11, kiosk as guide), so the nearer one reads last.
 */
const GUIDE_ORDER = 2;

export class ResolveBrandContext {
    constructor(private readonly brandAssetRepository: BrandAssetRepository) {}

    async execute(
        opts: { userId?: string; projectId?: string; guideProjectIds?: readonly string[] },
        baseUrl?: string,
    ): Promise<ResolvedBrandContext> {
        const assets = await this.brandAssetRepository.resolveForContext(opts);
        const guides = opts.guideProjectIds ?? [];
        const guideIndex = (asset: BrandAsset) => (asset.scope === "project" && asset.projectId ? guides.indexOf(asset.projectId) : -1);
        const isGuide = (asset: BrandAsset) => guideIndex(asset) >= 0;
        const order = (asset: BrandAsset) => (isGuide(asset) ? GUIDE_ORDER + guideIndex(asset) / (guides.length + 1) : SCOPE_ORDER[asset.scope]);

        const entries: ResolvedBrandEntry[] = assets
            .sort((a, b) => order(a) - order(b) || a.priority - b.priority)
            .map((asset) => {
                let displayValue = "";
                if (asset.valueType === "asset_ref") {
                    displayValue = buildDownloadUrl(asset, baseUrl);
                } else {
                    displayValue = asset.textValue ?? "";
                }
                return {
                    id: asset.id,
                    scope: asset.scope,
                    role: asset.role,
                    customRoleLabel: asset.customRoleLabel,
                    policy: asset.policy,
                    valueType: asset.valueType,
                    displayValue,
                    originalName: asset.originalName,
                    description: asset.description,
                    ...(isGuide(asset) ? { fromGuide: true } : {}),
                };
            });

        return {
            entries,
            hasMustUse: entries.some((e) => e.policy === "must_use"),
        };
    }
}

function buildDownloadUrl(asset: BrandAsset, baseUrl?: string): string {
    const prefix = baseUrl?.replace(/\/$/, "") ?? "";
    if (asset.scope === "platform") return `${prefix}/v1/admin/brand-assets/${asset.id}/download`;
    if (asset.scope === "user") return `${prefix}/v1/users/me/brand-assets/${asset.id}/download`;
    return `${prefix}/v1/projects/${asset.projectId}/brand-assets/${asset.id}/download`;
}
