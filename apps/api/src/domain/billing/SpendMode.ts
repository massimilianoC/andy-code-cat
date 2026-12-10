/**
 * How an account may spend on paid providers (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4).
 *
 * - `unlimited`: measured, never refused. The default: a missing record means `unlimited`.
 * - `prepaid`: paid calls are admitted only while the wallet balance is above zero.
 * - `blocked`: no paid call.
 */
import { SPEND_MODES, type SpendModeDto } from "@andy-code-cat/contracts";

export type SpendMode = SpendModeDto;
export { SPEND_MODES };

export const DEFAULT_SPEND_MODE: SpendMode = "unlimited";

/**
 * The mode enforced for an account: the stored one (missing = unlimited), with the installation's
 * kill switch (`SPEND_ENFORCEMENT_FORCE_PREPAID`) turning `unlimited` into `prepaid`. The switch only
 * tightens: it never relaxes `blocked`.
 */
export function effectiveSpendMode(stored: SpendMode | null | undefined, forcePrepaid: boolean): SpendMode {
    const mode = stored ?? DEFAULT_SPEND_MODE;
    if (forcePrepaid && mode === "unlimited") return "prepaid";
    return mode;
}
