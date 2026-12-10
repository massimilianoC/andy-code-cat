import type { SpendMode } from "../billing/SpendMode";

/**
 * The spend mode of each account (`account_spend_modes`, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4).
 * A setting, not money: it is overwritten in place, and every change is audited by the superadmin
 * route that makes it. No record means `unlimited`.
 */
export interface SpendModeRepository {
    /** The stored mode, or null when the account has no record (= unlimited). */
    get(accountId: string): Promise<SpendMode | null>;
    set(accountId: string, mode: SpendMode, updatedByUserId: string): Promise<void>;
    /** Account deletion. */
    deleteByAccount(accountId: string): Promise<void>;
}
