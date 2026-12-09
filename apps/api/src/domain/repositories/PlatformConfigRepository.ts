import type { PlatformConfig } from "../entities/PlatformConfig";
import type { ProductGovernanceConfig } from "../entities/PlatformConfig";
import type { PlatformCostRates } from "../entities/PlatformConfig";
import type { MediaProviderPolicy } from "../entities/PlatformConfig";
import type { PublicSitesConfig } from "../entities/PlatformConfig";
import type { UserLimits } from "../entities/User";

export interface UpdatePlatformConfigInput {
    /** Replaced as a whole: urlMode and publicDomain are validated together. */
    publicSites?: PublicSitesConfig;
    /** Merged field by field into the stored limits. */
    backgroundRuns?: Partial<{ maxPerUser: number; poolSize: number; maxCostEur: number }>;
    /** Merged field by field into the stored accessibility settings. */
    accessibility?: PlatformConfig["accessibility"];
    /** Merged field by field into the stored statement settings. */
    costStatements?: PlatformConfig["costStatements"];
    /** Merged field by field into the stored outgoing e-mail settings. */
    email?: PlatformConfig["email"];
    /** Merged field by field into the stored installation-wide SEO settings. */
    seo?: PlatformConfig["seo"];
    registrationOpen?: boolean;
    emailVerificationRequired?: boolean;
    defaultUserLimits?: Partial<UserLimits>;
    governanceByProduct?: Record<string, Partial<{
        promptTemplates: Partial<ProductGovernanceConfig["promptTemplates"]>;
        promptTaskSettings: Partial<Record<string, Partial<NonNullable<ProductGovernanceConfig["promptTaskSettings"]>[string]>>>;
        injections: Partial<ProductGovernanceConfig["injections"]>;
        cookieBanner: Partial<NonNullable<ProductGovernanceConfig["cookieBanner"]>>;
        legal: Partial<NonNullable<ProductGovernanceConfig["legal"]>>;
        nginx: Partial<ProductGovernanceConfig["nginx"]>;
        attachmentPolicy: Partial<NonNullable<ProductGovernanceConfig["attachmentPolicy"]>>;
        documentContextPolicy: Partial<NonNullable<ProductGovernanceConfig["documentContextPolicy"]>>;
    }>>;
    updatedByUserId?: string;
    costRates?: Partial<Omit<PlatformCostRates, "updatedAt" | "updatedByUserId">> & { updatedByUserId?: string };
    mediaProviderPolicy?: Partial<{
        stockImage: Partial<MediaProviderPolicy["stockImage"]>;
    }>;
}

export interface PlatformConfigRepository {
    get(): Promise<PlatformConfig | null>;
    upsert(input: UpdatePlatformConfigInput): Promise<PlatformConfig>;
}
