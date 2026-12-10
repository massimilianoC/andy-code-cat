/**
 * At most one notice per key and window, across processes (the API and the worker): the kiosk
 * owner's "guests refused" notice (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.8).
 */
export interface NotificationThrottleRepository {
    /**
     * Takes the key until `until` when it is free (never taken, or its window ended before `now`),
     * in one atomic write. False when another notice holds it.
     */
    tryAcquire(key: string, until: Date, now: Date): Promise<boolean>;
}
