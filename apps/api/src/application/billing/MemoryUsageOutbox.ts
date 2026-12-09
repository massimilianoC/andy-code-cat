/**
 * The in-process outbox: markers and spool in memory. The gateway's default until the durable
 * outbox (Mongo markers + JSONL spool, slice S3) is composed in; the one the unit tests use.
 *
 * Nothing here survives a restart, so it only covers a ledger write that fails or is slow while the
 * process lives: the spooled row is replayed by `drain`.
 */

import type { AttemptMarker, UsageOutbox } from "../../domain/billing/ports/UsageOutbox";
import type { UsageAttemptRow, UsageSink } from "../../domain/billing/ports/UsageSink";

export class MemoryUsageOutbox implements UsageOutbox {
    readonly markers = new Map<string, AttemptMarker>();
    readonly spooled = new Map<string, UsageAttemptRow>();

    async open(marker: AttemptMarker): Promise<void> {
        this.markers.set(marker.attemptId, marker);
    }

    async settle(attemptId: string): Promise<void> {
        this.markers.delete(attemptId);
    }

    async spool(row: UsageAttemptRow): Promise<void> {
        this.spooled.set(row.input.attemptId, row);
    }

    async drain(sink: UsageSink): Promise<number> {
        let written = 0;
        for (const [attemptId, row] of [...this.spooled]) {
            try {
                await sink.write(row);
            } catch {
                continue; // stays spooled for the next drain
            }
            this.spooled.delete(attemptId);
            written += 1;
        }
        return written;
    }
}
