/**
 * The installation's billing settings (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4), as the superadmin
 * sees them: the stored default spend mode, the one applied, and where it comes from.
 */
import type { PlatformBillingSettingsDto } from "@andy-code-cat/contracts";
import type { PlatformConfig } from "../../domain/entities/PlatformConfig";
import { resolveInstallationDefault, type InstallationSpendMode } from "../../domain/billing/SpendMode";

export function resolveBillingSettings(config: Pick<PlatformConfig, "billing"> | null | undefined, environmentDefault: InstallationSpendMode | null | undefined): PlatformBillingSettingsDto {
    const stored = config?.billing?.defaultSpendMode ?? null;
    const applied = resolveInstallationDefault(stored, environmentDefault);
    return { defaultSpendMode: stored, effectiveDefaultSpendMode: applied.mode, source: applied.source };
}
