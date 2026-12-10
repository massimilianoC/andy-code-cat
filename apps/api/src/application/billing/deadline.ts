/**
 * A read that must answer within a deadline (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.6): during a
 * Mongo election a read can hang for the driver's whole server-selection timeout (30 s), and every
 * paid call would hang with it. Past the deadline the read is given up (the driver's own operation
 * is left to finish or fail on its own) and the caller decides: money checks fail closed.
 */
export class DeadlineExceededError extends Error {
    constructor(readonly label: string, readonly deadlineMs: number) {
        super(`${label} did not answer within ${deadlineMs} ms`);
        this.name = "DeadlineExceededError";
    }
}

export function withinDeadline<T>(read: Promise<T>, deadlineMs: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DeadlineExceededError(label, deadlineMs)), deadlineMs);
        // Never keeps the process alive on its own.
        (timer as { unref?: () => void }).unref?.();
    });
    return Promise.race([read, deadline]).finally(() => clearTimeout(timer));
}
