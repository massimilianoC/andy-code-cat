import { setPlatformConfigSchema } from "@andy-code-cat/contracts";
import type { PlatformConfigRepository } from "../../../domain/repositories/PlatformConfigRepository";
import { resolveMediaProviderPolicy } from "../../media/mediaProviderPolicy";
import { resolvePublicSitesConfig } from "../../publish/publicSiteAddress";
import { resolveBackgroundRunLimits } from "../../background/backgroundRunLimits";
import { resolveAccessibilityPlatform } from "../../accessibility/accessibilitySettings";
import { resolveCostStatementSettings } from "../../cost/statements/costStatementSettings";
import { resolveBillingSettings } from "../../billing/billingSettings";
import { env } from "../../../config";
import { resolveEmailSendingSettings } from "../../email/emailDailyCap";
import { resolvePlatformSeoSettings } from "../../seo/platformSeoSettings";

export class SetPlatformConfig {
    constructor(private readonly configRepository: PlatformConfigRepository) { }

    async execute(callerUserId: string, rawInput: unknown) {
        const input = setPlatformConfigSchema.parse(rawInput);
        const updated = await this.configRepository.upsert({
            ...input,
            updatedByUserId: callerUserId,
        });
        return {
            publicSites: resolvePublicSitesConfig(updated),
            registrationOpen: updated.registrationOpen,
            emailVerificationRequired: updated.emailVerificationRequired,
            defaultUserLimits: {
                ...updated.defaultUserLimits,
                planExpiresAt: updated.defaultUserLimits.planExpiresAt?.toISOString(),
            },
            governanceByProduct: updated.governanceByProduct ?? {},
            mediaProviderPolicy: resolveMediaProviderPolicy(updated),
            backgroundRuns: resolveBackgroundRunLimits(updated),
            accessibility: resolveAccessibilityPlatform(updated),
            costStatements: resolveCostStatementSettings(updated),
            billing: resolveBillingSettings(updated, env.DEFAULT_SPEND_MODE),
            email: resolveEmailSendingSettings(updated),
            seo: resolvePlatformSeoSettings(updated),
            updatedAt: updated.updatedAt.toISOString(),
            updatedByUserId: updated.updatedByUserId,
        };
    }
}
