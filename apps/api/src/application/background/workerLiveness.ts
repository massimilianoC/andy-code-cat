/** Whether a background worker is running, from its last heartbeat (pure: no config, no I/O). */

/** A worker beats every few seconds; a deploy restart stays well under this. */
export const WORKER_STALE_MS = 90_000;

export function isWorkerOnline(lastSeen: Date | null, now: Date, staleMs = WORKER_STALE_MS): boolean {
    return lastSeen !== null && now.getTime() - lastSeen.getTime() <= staleMs;
}
