/**
 * The installation's billing settings (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4), as the superadmin
 * sees them: the stored default spend mode, the one applied, and where it comes from.
 */
import type { PlatformBillingSettingsDto } from "@andy-code-cat/contracts";
import type { PlatformConfig } from "../../domain/entities/PlatformConfig";
import { asInstallationSpendMode, resolveInstallationDefault, type InstallationSpendMode } from "../../domain/billing/SpendMode";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";

export function resolveBillingSettings(config: Pick<PlatformConfig, "billing"> | null | undefined, environmentDefault: InstallationSpendMode | null | undefined): PlatformBillingSettingsDto {
    // A value the API would refuse (written straight into Mongo) is no setting: the next source applies.
    const stored = asInstallationSpendMode(config?.billing?.defaultSpendMode);
    const applied = resolveInstallationDefault(stored, environmentDefault);
    return { defaultSpendMode: stored, effectiveDefaultSpendMode: applied.mode, source: applied.source };
}

/**
 * The superadmin's default as the spend modes read it. A stored value that is not `unlimited` or
 * `prepaid` (e.g. `blocked` written straight into Mongo) is ignored with a warning: the environment
 * default, else `unlimited`, applies.
 */
export function adminDefaultSpendModeReader(repository: Pick<PlatformConfigRepository, "get">): () => Promise<InstallationSpendMode | null> {
    return async () => {
        const raw: unknown = (await repository.get())?.billing?.defaultSpendMode ?? null;
        const mode = asInstallationSpendMode(raw);
        if (raw !== null && mode === null) {
            console.warn("[billing] PlatformConfig.billing.defaultSpendMode is not unlimited or prepaid: ignored", { value: raw });
        }
        return mode;
    };
}
