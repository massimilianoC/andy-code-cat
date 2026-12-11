/**
 * The gate before every paid provider call (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rule 10, §9.6).
 *
 * - `unlimited` → admitted; the balance is not read.
 * - `prepaid`   → admitted while the balance is above zero; the attempt's row may be charged. With
 *                 credit holds (C2, §10) the gate reads no balance: the gateway's hold decides.
 * - `blocked`   → refused.
 * A mode or a balance that cannot be read refuses as well: money checks fail closed. Both reads have
 * a short deadline (`SPEND_CHECK_DEADLINE_MS`), so a database that hangs refuses in seconds, not
 * after the driver's 30 s; the mode alone may fall back to a recent last-known value (SpendModes).
 */
import type { MicroCredits } from "../../domain/billing/Money";
import type { SpendMode } from "../../domain/billing/SpendMode";
import { withinDeadline } from "./deadline";
import { SPEND_CHECK_DEADLINE_MS } from "./SpendModes";

export type SpendRefusalReason =
    | "rejected_blocked"
    | "rejected_balance"
    | "rejected_check_failed"
    /** C2 (§10.5): the credit left cannot pay even the smallest useful call (prompt + minimum output). */
    | "rejected_insufficient_credit"
    /** C2 (§10.9): nothing prices the call (no provider, table or catalogue price, flat rate 0). */
    | "rejected_not_priced";

export type Admission =
    | { admitted: true; prepaid: boolean }
    | { admitted: false; reason: SpendRefusalReason };

export interface SpendGateDeps {
    modes: { effective(accountId: string): Promise<SpendMode> };
    /**
     * The balance read of a prepaid account. Absent with credit holds (C2): a prepaid account is
     * admitted here and its first hold, in the gateway, refuses it when it has no credit.
     */
    balance?(accountId: string): Promise<MicroCredits>;
    /** The balance read's deadline; past it a prepaid call is refused (fail closed, no last-known balance). */
    balanceDeadlineMs?: number;
}

const REFUSALS: Record<SpendRefusalReason, { statusCode: number; code: string; userMessage: string }> = {
    rejected_blocked: {
        statusCode: 403,
        code: "SPEND_BLOCKED",
        userMessage: "Le operazioni a pagamento sono sospese per questo account. Per informazioni contatta l'assistenza.",
    },
    rejected_balance: {
        statusCode: 402,
        code: "CREDIT_EXHAUSTED",
        userMessage: "Crediti di servizio esauriti: per continuare serve una ricarica. Contatta l'assistenza.",
    },
    rejected_check_failed: {
        statusCode: 503,
        code: "SPEND_CHECK_FAILED",
        userMessage: "Non è stato possibile verificare i crediti di servizio. Riprova tra poco.",
    },
    rejected_insufficient_credit: {
        statusCode: 402,
        code: "CREDIT_INSUFFICIENT",
        userMessage: "I crediti di servizio rimasti non bastano per questa operazione: per continuare serve una ricarica. Contatta l'assistenza.",
    },
    rejected_not_priced: {
        statusCode: 422,
        code: "MODEL_NOT_PRICED",
        userMessage: "Questo modello non ha un prezzo configurato e non si può usare con i crediti di servizio. Scegli un altro modello o contatta l'assistenza.",
    },
};

/** A paid call refused before the provider; carries what the HTTP error handler and the run engine surface. */
export class SpendRefusedError extends Error {
    readonly statusCode: number;
    readonly code: string;
    readonly userMessage: string;

    constructor(readonly reason: SpendRefusalReason) {
        const refusal = REFUSALS[reason];
        super(`Paid provider call refused: ${reason}`);
        this.name = "SpendRefusedError";
        this.statusCode = refusal.statusCode;
        this.code = refusal.code;
        this.userMessage = refusal.userMessage;
    }
}

export function isSpendRefusal(error: unknown): error is SpendRefusedError {
    return error instanceof SpendRefusedError;
}

export class SpendGate {
    constructor(private readonly deps: SpendGateDeps) { }

    /**
     * `holdsDecide`: the caller takes a prepaid hold right after (C2), which refuses an account
     * without credit; the balance is then not read here.
     */
    async admit(accountId: string, options: { holdsDecide?: boolean } = {}): Promise<Admission> {
        let mode: SpendMode;
        try {
            mode = await this.deps.modes.effective(accountId);
        } catch (error) {
            console.error("[SpendGate] spend mode unreadable; the call is refused", { accountId, error: error instanceof Error ? error.message : String(error) });
            return { admitted: false, reason: "rejected_check_failed" };
        }
        if (mode === "unlimited") return { admitted: true, prepaid: false };
        if (mode === "blocked") return { admitted: false, reason: "rejected_blocked" };
        if (options.holdsDecide || !this.deps.balance) return { admitted: true, prepaid: true };
        let balance: MicroCredits;
        try {
            balance = await withinDeadline(this.deps.balance(accountId), this.deps.balanceDeadlineMs ?? SPEND_CHECK_DEADLINE_MS, "balance read");
        } catch (error) {
            console.error("[SpendGate] balance unreadable; the call is refused", { accountId, error: error instanceof Error ? error.message : String(error) });
            return { admitted: false, reason: "rejected_check_failed" };
        }
        return balance > 0n ? { admitted: true, prepaid: true } : { admitted: false, reason: "rejected_balance" };
    }
}

/**
 * A prepaid action stopped mid-stream because its credit ran out (C2, §10.6): the partial work is
 * kept as a failed attempt or draft and never replaces the current version.
 */
export class CreditStoppedError extends Error {
    readonly statusCode = 402;
    readonly code = "CREDIT_EXHAUSTED_DURING_ACTION";
    /**
     * What the user reads (the workspace shows it for a background turn, the notification for a run).
     * No screen shows the partial yet: the text says only what is true (review should-fix 4).
     */
    readonly userMessage = "I crediti di servizio sono finiti durante l'operazione: il lavoro parziale non è stato applicato "
        + "e la versione attuale non è cambiata. Per continuare serve una ricarica: contatta l'assistenza.";

    constructor() {
        super("Prepaid action stopped: credit ran out mid-stream");
        this.name = "CreditStoppedError";
    }
}
