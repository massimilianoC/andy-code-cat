/**
 * Service credits: spend modes, credit movements and balances (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §9, C1 minimal).
 *
 * Money crosses HTTP as integers in decimal strings: micro-credits (1 credit = 10^6, 1 € = 100
 * credits). Decimals belong to presentation only.
 */
import { z } from "zod";

/** How an account may spend on paid providers; a missing record means `unlimited`. */
export const SPEND_MODES = ["unlimited", "prepaid", "blocked"] as const;
export type SpendModeDto = (typeof SPEND_MODES)[number];
export const spendModeSchema = z.enum(SPEND_MODES);

/** What a credit movement is. `reversal` is written only by the store connector (C3). */
export const CREDIT_MOVEMENT_KINDS = ["topup", "gift", "trial", "promo", "adjustment", "reversal"] as const;
export type CreditMovementKindDto = (typeof CREDIT_MOVEMENT_KINDS)[number];

/** The kinds a superadmin may grant by hand. */
export const ADMIN_GRANT_KINDS = ["topup", "gift", "trial", "promo", "adjustment"] as const;
export type AdminGrantKindDto = (typeof ADMIN_GRANT_KINDS)[number];

export const adminSetSpendModeSchema = z.object({ mode: spendModeSchema }).strict();
export type AdminSetSpendModeRequest = z.infer<typeof adminSetSpendModeSchema>;

/** A decimal amount as typed: up to 9 whole digits, up to 6 decimals (euro: 2, checked by the API), signed. */
const decimalAmount = z.string().trim().regex(/^[+-]?\d{1,9}(?:[.,]\d{1,6})?$/, "Importo non valido");

export const adminGrantCreditsSchema = z.object({
    /** Idempotency key chosen by the client, one per grant request: the same key twice records one movement. */
    movementId: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9._:-]+$/, "Chiave non valida"),
    amount: z.object({
        unit: z.enum(["eur", "credits"]),
        value: decimalAmount,
    }).strict(),
    kind: z.enum(ADMIN_GRANT_KINDS),
    note: z.string().trim().max(500).optional(),
    /** Shorter validity than the installation's paid-credit validity (recorded, not enforced yet). */
    validityDays: z.number().int().min(1).max(36_500).optional(),
}).strict();
export type AdminGrantCreditsRequest = z.infer<typeof adminGrantCreditsSchema>;

export interface CreditMovementDto {
    movementId: string;
    kind: CreditMovementKindDto;
    /** Signed micro-credits, decimal string. */
    amountMicroCredits: string;
    /** Recorded, not enforced (C1 minimal). */
    expiresAt: string;
    createdAt: string;
    /** Superadmin only. */
    note?: string;
    /** Superadmin only. */
    createdByUserId?: string;
}

export interface AdminAccountCreditsDto {
    accountId: string;
    /** The stored mode; null when the account has no record (= unlimited). */
    storedMode: SpendModeDto | null;
    /** The mode enforced now, kill switch included. */
    effectiveMode: SpendModeDto;
    /** `SPEND_ENFORCEMENT_FORCE_PREPAID` is on in this installation. */
    forcePrepaid: boolean;
    /** Σ movements − Σ charged ledger rows, micro-credits. */
    balanceMicroCredits: string;
    /** Σ movements, micro-credits. */
    creditedMicroCredits: string;
    /** Σ charged ledger rows, micro-credits. */
    chargedMicroCredits: string;
    /** Newest first. */
    movements: CreditMovementDto[];
}

export interface AdminGrantCreditsResultDto {
    movement: CreditMovementDto;
    /** False when the same movementId had already been recorded (idempotent replay). */
    created: boolean;
    balanceMicroCredits: string;
}

/** The signed-in user's own credits; balance and movements only for a `prepaid` account. */
export interface MyCreditsDto {
    mode: SpendModeDto;
    balanceMicroCredits?: string;
    movements?: Array<Pick<CreditMovementDto, "movementId" | "kind" | "amountMicroCredits" | "expiresAt" | "createdAt">>;
}
