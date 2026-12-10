/**
 * How an account may spend on paid providers (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4).
 *
 * - `unlimited`: measured, never refused. Fully supported: the default of an installation that
 *   sets nothing.
 * - `prepaid`: paid calls are admitted only while the wallet balance is above zero.
 * - `blocked`: no paid call.
 */
import { INSTALLATION_SPEND_MODES, SPEND_MODES, type InstallationDefaultSourceDto, type InstallationSpendModeDto, type SpendModeDto } from "@andy-code-cat/contracts";

export type SpendMode = SpendModeDto;
export type InstallationSpendMode = InstallationSpendModeDto;
export type InstallationDefaultSource = InstallationDefaultSourceDto;
export { INSTALLATION_SPEND_MODES, SPEND_MODES };

/** The mode of accounts without a record, and where it comes from. */
export interface InstallationDefault {
    mode: InstallationSpendMode;
    source: InstallationDefaultSource;
}

/**
 * The installation default (§9.4): the superadmin's setting (PlatformConfig.billing.defaultSpendMode)
 * over the environment's (DEFAULT_SPEND_MODE) over `unlimited`.
 */
export function resolveInstallationDefault(adminSetting: InstallationSpendMode | null | undefined, environment: InstallationSpendMode | null | undefined): InstallationDefault {
    if (adminSetting) return { mode: adminSetting, source: "admin" };
    if (environment) return { mode: environment, source: "environment" };
    return { mode: DEFAULT_SPEND_MODE as InstallationSpendMode, source: "builtin" };
}

/** A stored default that is a known installation mode, else null (`blocked`, a typo, a wrong type). */
export function asInstallationSpendMode(value: unknown): InstallationSpendMode | null {
    return (INSTALLATION_SPEND_MODES as readonly unknown[]).includes(value) ? value as InstallationSpendMode : null;
}

/** An account's mode with its provenance, for the superadmin view. */
export interface ResolvedSpendMode {
    /** Enforced now: record or installation default, kill switch applied. */
    mode: SpendMode;
    source: "account" | "installation";
    stored: SpendMode | null;
    installationDefault: InstallationDefault;
}

/** account record > installation default; then the kill switch, which only tightens. */
export function resolveSpendMode(stored: SpendMode | null, installationDefault: InstallationDefault, forcePrepaid: boolean): ResolvedSpendMode {
    return {
        mode: effectiveSpendMode(stored ?? installationDefault.mode, forcePrepaid),
        source: stored ? "account" : "installation",
        stored,
        installationDefault,
    };
}

export const DEFAULT_SPEND_MODE: SpendMode = "unlimited";

/**
 * The mode enforced for an account: the stored one (missing = unlimited), with the installation's
 * kill switch (`SPEND_ENFORCEMENT_FORCE_PREPAID`) turning `unlimited` into `prepaid`. The switch only
 * tightens: it never relaxes `blocked`.
 */
export function effectiveSpendMode(stored: SpendMode | null | undefined, forcePrepaid: boolean): SpendMode {
    // `stored` here is the record, or the installation default when the caller resolved it first.
    const mode = stored ?? DEFAULT_SPEND_MODE;
    if (forcePrepaid && mode === "unlimited") return "prepaid";
    return mode;
}
