/**
 * The durable outbox of the provider gateway (C0 append-only design).
 *
 * Markers live in `cost_attempt_markers` (`_id` = attempt id): opened before a provider call, deleted
 * once the attempt's ledger row is stored or spooled. A marker that outlives its deadline is an orphan
 * the reconciler (ReconcileCostAttempts) turns into one `interrupted`/`unknown` row.
 *
 * The spool holds the priced rows whose ledger write did not complete: an in-process retry queue
 * mirrored to one JSONL file per process under `os.tmpdir()/andy-cost-outbox/`. `drain` replays the
 * queue through the sink (idempotent on the attempt id, so a row whose first write did land is a
 * no-op), then rewrites the file with what is still pending. Files left by processes that no longer
 * run are replayed and removed too. `occurredAt` is restored as a Date on replay.
 */

import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import type { Collection } from "mongodb";
import { getDb } from "../db/mongo";
import type { AttemptMarker, UsageOutbox } from "../../domain/billing/ports/UsageOutbox";
import type { UsageAttemptRow, UsageSink } from "../../domain/billing/ports/UsageSink";

const COLLECTION = "cost_attempt_markers";
const STALE_BATCH = 500;

interface MarkerDocument {
    _id: string;
    openedAt: Date;
    deadlineAt: Date;
    ctx: AttemptMarker["ctx"];
}

export function defaultSpoolDir(): string {
    return path.join(os.tmpdir(), "andy-cost-outbox");
}

/** One spool line back to a row; `occurredAt` is the one Date a row carries. */
function reviveRow(line: string): UsageAttemptRow | null {
    try {
        const row = JSON.parse(line) as UsageAttemptRow;
        if (!row?.input?.attemptId) return null;
        if (typeof row.input.occurredAt === "string") row.input.occurredAt = new Date(row.input.occurredAt);
        return row;
    } catch {
        return null;
    }
}

function processIsAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
    }
}

export class MongoUsageOutbox implements UsageOutbox {
    private readonly queue = new Map<string, UsageAttemptRow>();
    private readonly file: string;
    private fileWork: Promise<unknown> = Promise.resolve();
    private indexed: Promise<unknown> | null = null;

    constructor(private readonly spoolDir: string = defaultSpoolDir(), private readonly pid: number = process.pid) {
        this.file = path.join(spoolDir, `spool-${pid}-${randomUUID().slice(0, 8)}.jsonl`);
    }

    private async col(): Promise<Collection<MarkerDocument>> {
        const col = (await getDb()).collection<MarkerDocument>(COLLECTION);
        this.indexed ??= col.createIndex({ openedAt: 1 }).catch(() => { this.indexed = null; });
        await this.indexed;
        return col;
    }

    async open(marker: AttemptMarker): Promise<void> {
        const col = await this.col();
        await col.replaceOne(
            { _id: marker.attemptId },
            { openedAt: marker.openedAt, deadlineAt: marker.deadlineAt, ctx: marker.ctx },
            { upsert: true },
        );
    }

    async settle(attemptId: string): Promise<void> {
        const col = await this.col();
        await col.deleteOne({ _id: attemptId });
    }

    /** Markers opened before `olderThan`, oldest first. */
    async listStale(olderThan: Date, limit: number = STALE_BATCH): Promise<AttemptMarker[]> {
        const col = await this.col();
        const docs = await col.find({ openedAt: { $lt: olderThan } }).sort({ openedAt: 1 }).limit(limit).toArray();
        return docs.map((doc) => ({ attemptId: doc._id, openedAt: doc.openedAt, deadlineAt: doc.deadlineAt, ctx: doc.ctx }));
    }

    // ── spool ─────────────────────────────────────────────────────────────────

    async spool(row: UsageAttemptRow): Promise<void> {
        // The in-process queue is what keeps the row safe while this process lives; the file is the
        // best-effort copy for a restart, so a file error is logged, not raised.
        this.queue.set(row.input.attemptId, row);
        await this.onFile(async () => {
            await fs.mkdir(this.spoolDir, { recursive: true });
            await fs.appendFile(this.file, `${JSON.stringify(row)}\n`, "utf8");
        }).catch((error: unknown) => {
            console.warn("[MongoUsageOutbox] spool file not written", { error: error instanceof Error ? error.message : String(error) });
        });
    }

    async drain(sink: UsageSink): Promise<number> {
        let written = await this.replayDeadProcessFiles(sink);
        for (const [attemptId, row] of [...this.queue]) {
            try {
                await sink.write(row);
            } catch {
                continue; // stays queued for the next drain
            }
            this.queue.delete(attemptId);
            written += 1;
        }
        await this.rewriteFile();
        return written;
    }

    /** Spool files of processes that are gone: their rows were never replayed. */
    private async replayDeadProcessFiles(sink: UsageSink): Promise<number> {
        let names: string[];
        try {
            names = await fs.readdir(this.spoolDir);
        } catch {
            return 0;
        }
        let written = 0;
        for (const name of names) {
            const match = /^spool-(\d+)-[0-9a-f]+\.jsonl$/.exec(name);
            const full = path.join(this.spoolDir, name);
            if (!match || full === this.file) continue;
            if (Number(match[1]) !== this.pid && processIsAlive(Number(match[1]))) continue;
            const text = await fs.readFile(full, "utf8").catch(() => "");
            const pending: UsageAttemptRow[] = [];
            for (const line of text.split("\n")) {
                if (!line.trim()) continue;
                const row = reviveRow(line);
                if (!row) continue;
                try {
                    await sink.write(row);
                    written += 1;
                } catch {
                    pending.push(row);
                }
            }
            if (pending.length === 0) await fs.rm(full, { force: true });
            else await fs.writeFile(full, pending.map((row) => `${JSON.stringify(row)}\n`).join(""), "utf8");
        }
        return written;
    }

    /** The file mirrors the queue: removed when empty, rewritten with the pending rows otherwise. */
    private async rewriteFile(): Promise<void> {
        try {
            await this.onFile(async () => {
                if (this.queue.size === 0) {
                    await fs.rm(this.file, { force: true });
                    return;
                }
                await fs.mkdir(this.spoolDir, { recursive: true });
                await fs.writeFile(this.file, [...this.queue.values()].map((row) => `${JSON.stringify(row)}\n`).join(""), "utf8");
            });
        } catch (error) {
            console.warn("[MongoUsageOutbox] spool file not rewritten", { error: error instanceof Error ? error.message : String(error) });
        }
    }

    /** File operations run one after another: an append never interleaves with a rewrite. */
    private onFile<T>(work: () => Promise<T>): Promise<T> {
        const run = this.fileWork.then(work, work);
        this.fileWork = run.catch(() => undefined);
        return run;
    }

    /** Where this process's spool file is (the file exists only while rows are pending). */
    get spoolFile(): string {
        return this.file;
    }
}
