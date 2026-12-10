/**
 * One append-only movement of an account's service credit (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.5).
 *
 * No wallet lots in C1 minimal: the balance is the sum of the movements minus the charged ledger
 * rows. Each movement keeps its `kind` and `expiresAt`, so lots with expiring-first consumption can
 * be rebuilt from this history later. Expiry is recorded, not enforced.
 */
import type { CreditMovementKindDto } from "@andy-code-cat/contracts";
import type { MicroCredits } from "./Money";

export type CreditMovementKind = CreditMovementKindDto;

export interface CreditMovement {
    /** The idempotency key chosen by the caller; the movement's identity. */
    movementId: string;
    /** The account that owns the credit: the user that pays. */
    accountId: string;
    kind: CreditMovementKind;
    /** Signed: positive credits the account, negative takes credit away. */
    amountMicroCredits: MicroCredits;
    /** Recorded, not enforced (C1 minimal). */
    expiresAt: Date;
    note?: string;
    createdAt: Date;
    /** The superadmin who granted it; absent for a store grant (C3). */
    createdByUserId?: string;
    /** Who wrote it: a superadmin by hand, or (C3) the store connector. */
    source: "superadmin" | "store";
    /** A cancel (GrantChain.ts): the grant it cancels. */
    cancelsMovementId?: string;
    /** A restore: the cancel it undoes. */
    restoresMovementId?: string;
    /** Cancel and restore: the grant whose chain they belong to, and their step in it (unique pair). */
    chainOf?: string;
    chainStep?: number;
    /** A cancel: whether it took the unspent part (default) or the whole grant. */
    cancelScope?: "unspent" | "full";
}

export class CreditMovementError extends Error {
    readonly statusCode = 400;
    constructor(readonly code: string, message: string, readonly userMessage: string) {
        super(message);
        this.name = "CreditMovementError";
    }
}

/** The sign each kind must carry: grants credit, reversals take it back, adjustments go either way. */
export function assertMovementSign(kind: CreditMovementKind, amount: MicroCredits): void {
    if (amount === 0n) {
        throw new CreditMovementError("CREDIT_AMOUNT_ZERO", "A movement of zero", "L'importo non può essere zero.");
    }
    if (kind === "reversal" && amount > 0n) {
        throw new CreditMovementError("CREDIT_AMOUNT_SIGN", "A reversal must be negative", "Uno storno deve essere negativo.");
    }
    if (kind !== "reversal" && kind !== "adjustment" && amount < 0n) {
        throw new CreditMovementError("CREDIT_AMOUNT_SIGN", `A ${kind} must be positive`, "Questo tipo di movimento deve essere positivo.");
    }
}

/** `from` plus whole UTC years (100 years by default for paid credit). */
export function addYears(from: Date, years: number): Date {
    const at = new Date(from.getTime());
    at.setUTCFullYear(at.getUTCFullYear() + years);
    return at;
}

export function addDays(from: Date, days: number): Date {
    return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}
