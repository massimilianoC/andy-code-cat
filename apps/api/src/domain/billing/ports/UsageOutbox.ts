/**
 * The safety net beside the ledger (C0 append-only design).
 *
 * Before calling a provider the gateway opens a marker for the attempt; once the attempt's row is
 * stored (or safely spooled) the marker is settled. A marker that outlives its deadline means the
 * process died between the call and the row: a reconciler writes one `interrupted`/`unknown` row for
 * it. A row whose ledger write failed or timed out goes to the spool and is replayed idempotently.
 */

import type { UsageAttemptRow, UsageSink } from "./UsageSink";

export interface AttemptMarker {
    attemptId: string;
    openedAt: Date;
    /** After this instant, a marker still open is an orphan. */
    deadlineAt: Date;
    ctx: {
        userId: string;
        projectId: string;
        actorUserId?: string;
        kioskId?: string;
        actionId: string;
        resourceType: string;
        provider: string;
        model: string;
        sourceRef?: Record<string, unknown>;
    };
}

export interface UsageOutbox {
    /** Records that an attempt is about to leave. */
    open(marker: AttemptMarker): Promise<void>;
    /** The attempt's row is stored or spooled: the marker is no longer needed. */
    settle(attemptId: string): Promise<void>;
    /** Keeps a row whose ledger write did not complete, for a later replay. */
    spool(row: UsageAttemptRow): Promise<void>;
    /** Replays every spooled row through `sink`; returns how many were written and dropped from the spool. */
    drain(sink: UsageSink): Promise<number>;
}
