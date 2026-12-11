import type { AccountProject } from "../entities/AccountProject";

/**
 * The account project, stored in the projects collection with `kind: "account"` and read only
 * here: the project repository never returns it (infra/repositories/projectKinds.ts), so no list,
 * guard or artifact action can reach it.
 */
export interface AccountProjectRepository {
    /**
     * The owner's account project, created with `name` when there is none. Idempotent and safe under
     * concurrent first calls: one record per owner (a unique index), the losers read the winner's.
     */
    ensureForOwner(ownerUserId: string, name: string): Promise<AccountProject>;
    findByOwner(ownerUserId: string): Promise<AccountProject | null>;
    /** Renames it; null when the owner has none. */
    rename(ownerUserId: string, name: string): Promise<AccountProject | null>;
    /** Account deletion. */
    deleteByOwner(ownerUserId: string): Promise<number>;
}
