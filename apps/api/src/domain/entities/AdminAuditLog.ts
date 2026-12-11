/**
 * AdminAuditLog — accountability record for superadmin actions that view or affect
 * another user's data across tenant boundaries.
 *
 * Stored in the `admin_audit_logs` MongoDB collection. Unlike `execution_logs`, there is
 * no TTL — this is an accountability trail, not operational telemetry, and is meant to
 * persist indefinitely.
 */

/** Stable action identifiers. Extend as more admin actions gain audit coverage. */
export type AdminAuditAction =
    | "admin_viewed_project_snapshot"
    /** An account's spend mode changed (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4). */
    | "admin_set_spend_mode"
    /** Credit granted or adjusted by hand (§9.5). */
    | "admin_granted_credits"
    /** A grant cancelled (reversible soft delete, §9.5). */
    | "admin_cancelled_credit"
    /** A cancelled grant restored (§9.5). */
    | "admin_restored_credit"
    /**
     * The prepaid cache (`credit_accounts`) corrected from the ledger by the reconciler (C2, §10.1):
     * old value, new value, reason. The actor is `system:credit-reconciler`, not a person.
     */
    | "system_corrected_credit_cache";

export interface AdminAuditLog {
    /** UUID primary key. */
    id: string;

    /** The superadmin who performed the action. */
    actorUserId: string;

    /** Denormalized for readability when inspecting the collection directly. */
    actorEmail?: string;

    /** What was done. */
    action: AdminAuditAction;

    /** Optional FKs — whichever apply to the action. */
    targetProjectId?: string;
    targetUserId?: string;
    targetSnapshotId?: string;

    /** Action-specific payload — keep it small, enough to reconstruct context. */
    metadata: Record<string, unknown>;

    /** ISO timestamp. */
    createdAt: Date;
}
