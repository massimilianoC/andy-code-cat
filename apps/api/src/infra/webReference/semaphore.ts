/**
 * A counting semaphore whose queue honours an AbortSignal: an aborted waiter leaves the queue and its
 * acquire rejects. Used to allow one headless Chrome per process for web references.
 */
export class Semaphore {
    private active = 0;
    private readonly waiters: Array<() => void> = [];

    constructor(private readonly size: number, private readonly abortError: () => Error) { }

    /** Resolves with a release function (idempotent) once a slot is free. */
    acquire(signal?: AbortSignal): Promise<() => void> {
        return new Promise((resolve, reject) => {
            if (signal?.aborted) {
                reject(this.abortError());
                return;
            }
            const onAbort = () => {
                const index = this.waiters.indexOf(grant);
                if (index >= 0) this.waiters.splice(index, 1);
                reject(this.abortError());
            };
            const grant = () => {
                signal?.removeEventListener("abort", onAbort);
                this.active++;
                let released = false;
                resolve(() => {
                    if (released) return;
                    released = true;
                    this.active--;
                    this.waiters.shift()?.();
                });
            };
            if (this.active < this.size) {
                grant();
            } else {
                this.waiters.push(grant);
                signal?.addEventListener("abort", onAbort, { once: true });
            }
        });
    }

    get pending(): number {
        return this.waiters.length;
    }
}
