/**
 * Signed, short-lived tickets of a kiosk's guests (docs/specs/KIOSK_MODE.md §12.6 K4). A guest has
 * no account, so what a guest may touch later is named by a ticket the server signed when it gave
 * the thing out:
 *
 * - `proposal`: the draft project a Sorprendimi proposal was billed to. A run (or the next
 *   proposal) may use that draft only with this ticket; without it the draft is removed.
 * - `run`: one guest run, for the guest's progress view.
 *
 * A ticket is `base64url(payload).base64url(HMAC-SHA256(payload))`, bound to one kiosk, one id and
 * an expiry. The key is derived from the server's existing EXPORT_JWT_SECRET, the way the
 * form-submission IP salt is (resolveFormIpHashSalt): no new secret, none in the code.
 */
import { createHash, createHmac, timingSafeEqual } from "crypto";

export type KioskGuestTicketKind = "proposal" | "run";

interface TicketPayload {
    /** Kind. */
    k: KioskGuestTicketKind;
    /** Kiosk id. */
    s: string;
    /** The draft project's id (proposal) or the run's id (run). */
    i: string;
    /** Expiry, epoch seconds. */
    e: number;
}

/** A proposal's draft waits this long for its run; after that it is removed. */
export const KIOSK_GUEST_PROPOSAL_TICKET_MS = 30 * 60_000;
/** A guest may follow a run for a day (a run takes minutes; the approval may take longer). */
export const KIOSK_GUEST_RUN_TICKET_MS = 24 * 60 * 60_000;

export function resolveKioskTicketKey(env: { EXPORT_JWT_SECRET: string }): string {
    return createHash("sha256").update(`andy-code-cat:kiosk-guest-ticket:v1:${env.EXPORT_JWT_SECRET}`, "utf8").digest("hex");
}

function sign(key: string, body: string): string {
    return createHmac("sha256", key).update(body, "utf8").digest("base64url");
}

export function signKioskGuestTicket(key: string, kind: KioskGuestTicketKind, kioskId: string, id: string, expiresAt: Date): string {
    const payload: TicketPayload = { k: kind, s: kioskId, i: id, e: Math.floor(expiresAt.getTime() / 1000) };
    const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    return `${body}.${sign(key, body)}`;
}

/**
 * The id a valid ticket names, or null: wrong signature, another kind or kiosk, expired, malformed.
 * The signature is compared in constant time before the payload is read.
 */
export function readKioskGuestTicket(key: string, ticket: string, kind: KioskGuestTicketKind, kioskId: string, now: Date): string | null {
    const [body, signature, extra] = ticket.split(".");
    if (!body || !signature || extra !== undefined) return null;
    const expected = Buffer.from(sign(key, body), "utf8");
    const given = Buffer.from(signature, "utf8");
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    try {
        const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<TicketPayload>;
        if (payload.k !== kind || payload.s !== kioskId || typeof payload.i !== "string" || typeof payload.e !== "number") return null;
        if (payload.e * 1000 <= now.getTime()) return null;
        return payload.i;
    } catch {
        return null;
    }
}
