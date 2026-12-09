import { DEFAULT_PLATFORM_SEO_SETTINGS, type PlatformSeoSettings } from "@andy-code-cat/contracts";
import type { PlatformConfig } from "../../domain/entities/PlatformConfig";

/**
 * Installation-wide indexing (PlatformConfig.seo, SEO_PUBLISHED_SITES.md "As built"). Absent fields
 * take the default (indexing on). `indexing: false` makes a whole instance non-indexable (staging);
 * it is read at every use, so a superadmin's change applies at the next request.
 */
export function resolvePlatformSeoSettings(config: Pick<PlatformConfig, "seo"> | null | undefined): PlatformSeoSettings {
    return { ...DEFAULT_PLATFORM_SEO_SETTINGS, ...(config?.seo ?? {}) };
}
