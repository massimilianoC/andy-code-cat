/**
 * A tiny in-process hook: the auth middleware reports each authenticated request (user, client
 * address) and the visit counter uses it to tell the owner's own visits to their site apart
 * (SiteVisitCounter.rememberOwnerNetwork). Nothing is stored here; listeners must not throw.
 */
type Listener = (userId: string, ip: string) => void;

let listener: Listener | null = null;

export function onAuthenticatedRequest(next: Listener | null): void {
    listener = next;
}

export function reportAuthenticatedRequest(userId: string, ip: string | undefined): void {
    if (!listener || !ip) return;
    try {
        listener(userId, ip);
    } catch {
        // statistics never break a request
    }
}
