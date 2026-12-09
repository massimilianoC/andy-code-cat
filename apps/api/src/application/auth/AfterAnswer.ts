/**
 * Work that must not shape an answer: it starts on the next turn of the event loop, after the
 * route has written its response, so the response time says nothing about what the work found (an
 * account behind an address, a token issued, a mail queued). A failure is logged without the
 * address and never reaches the caller, who already has the answer.
 *
 * `idle()` waits for everything scheduled so far: tests use it to read what the work did.
 */
export class AfterAnswer {
    private readonly pending = new Set<Promise<void>>();

    constructor(private readonly failureLabel: string) { }

    run(task: () => Promise<unknown>): void {
        const job: Promise<void> = new Promise<void>((resolve) => setImmediate(resolve))
            .then(task)
            .then(
                () => undefined,
                (error: unknown) => {
                    console.error(this.failureLabel, { error: error instanceof Error ? error.message : String(error) });
                },
            )
            .finally(() => {
                this.pending.delete(job);
            });
        this.pending.add(job);
    }

    async idle(): Promise<void> {
        while (this.pending.size > 0) await Promise.all([...this.pending]);
    }
}

/** The account e-mails asked by address (registration, verification resend, reset request). */
export const accountMailWork = new AfterAnswer("[auth] account e-mail not queued");
