/**
 * The reconciler of the provider gateway's markers (C0 append-only design).
 *
 * A marker older than the orphan age whose attempt has no ledger row means the process died between
 * the provider call and the row. Exactly one `interrupted` row is written for it, at 0 EUR with the
 * basis `unknown` (nobody can say what the provider charged), through the same idempotent sink as the
 * gateway; then the marker is deleted. A marker whose row exists is only deleted. A second run finds
 * nothing left to do.
 */

import type { ResourceType } from "../../domain/entities/CostTransaction";
import type { AttemptMarker } from "../../domain/billing/ports/UsageOutbox";
import type { UsageAttemptInput, UsageAttemptRow, UsageSink } from "../../domain/billing/ports/UsageSink";
import { ATTEMPT_MARKER_ORPHAN_AFTER_MS } from "./ProviderGateway";

export interface ReconcileCostAttemptsDeps {
    markers: {
        listStale(olderThan: Date): Promise<AttemptMarker[]>;
        settle(attemptId: string): Promise<void>;
    };
    /** Read-only: an attempt's ledger row is stored under its attempt id. */
    ledger: { findById(id: string): Promise<unknown | null> };
    sink: UsageSink;
    /** The cost service's pricing: a forced basis prices every amount at zero. */
    price(input: UsageAttemptInput): Omit<UsageAttemptRow, "input">;
    now(): Date;
    orphanAfterMs?: number;
}

export interface ReconcileReport {
    /** Orphans that got their `interrupted` row. */
    interrupted: number;
    /** Markers whose row already existed. */
    alreadyRecorded: number;
    /** Markers left for the next run (the ledger could not be read or written). */
    failed: number;
}

export class ReconcileCostAttempts {
    constructor(private readonly deps: ReconcileCostAttemptsDeps) { }

    async run(): Promise<ReconcileReport> {
        const report: ReconcileReport = { interrupted: 0, alreadyRecorded: 0, failed: 0 };
        const olderThan = new Date(this.deps.now().getTime() - (this.deps.orphanAfterMs ?? ATTEMPT_MARKER_ORPHAN_AFTER_MS));
        for (const marker of await this.deps.markers.listStale(olderThan)) {
            try {
                if (await this.deps.ledger.findById(marker.attemptId)) {
                    report.alreadyRecorded += 1;
                } else {
                    await this.deps.sink.write(this.interruptedRow(marker));
                    report.interrupted += 1;
                }
                await this.deps.markers.settle(marker.attemptId);
            } catch (error) {
                report.failed += 1;
                console.warn("[ReconcileCostAttempts] marker left for the next run", {
                    attemptId: marker.attemptId,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
        return report;
    }

    private interruptedRow(marker: AttemptMarker): UsageAttemptRow {
        const { ctx } = marker;
        const input: UsageAttemptInput = {
            userId: ctx.userId,
            projectId: ctx.projectId,
            ...(ctx.actorUserId ? { actorUserId: ctx.actorUserId } : {}),
            ...(ctx.kioskId ? { kioskId: ctx.kioskId } : {}),
            resourceType: ctx.resourceType as ResourceType,
            resourceSubtype: ctx.model,
            forcedBasis: "unknown",
            ...(ctx.sourceRef ? { sourceRef: ctx.sourceRef } : {}),
            meta: { provider: ctx.provider, model: ctx.model, errorKind: "process-died", interrupted: true, reconciled: true },
            attemptId: marker.attemptId,
            outcome: "interrupted",
            actionId: ctx.actionId,
            occurredAt: marker.openedAt,
        };
        return { ...this.deps.price(input), input };
    }
}
