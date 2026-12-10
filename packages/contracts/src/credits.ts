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

/**
 * The modes an installation may give to every account without a record of its own. Resolution
 * order (§9.4): the account's record > PlatformConfig.billing.defaultSpendMode (superadmin) >
 * DEFAULT_SPEND_MODE (environment) > `unlimited`. `blocked` is never a default.
 */
export const INSTALLATION_SPEND_MODES = ["unlimited", "prepaid"] as const;
export type InstallationSpendModeDto = (typeof INSTALLATION_SPEND_MODES)[number];
/** Where the installation default comes from: the superadmin's setting, the environment, or neither. */
export type InstallationDefaultSourceDto = "admin" | "environment" | "builtin";

/** PATCH /v1/admin/config `billing`: null clears the superadmin's setting (the environment applies). */
export const platformBillingSettingsSchema = z.object({
    defaultSpendMode: z.enum(INSTALLATION_SPEND_MODES).nullable(),
}).strict();

export interface PlatformBillingSettingsDto {
    /** The superadmin's stored setting; null when none (the environment or `unlimited` applies). */
    defaultSpendMode: InstallationSpendModeDto | null;
    /** The default applied now to every account without a record (before the kill switch). */
    effectiveDefaultSpendMode: InstallationSpendModeDto;
    source: InstallationDefaultSourceDto;
}

export const adminSetSpendModeSchema = z.object({ mode: spendModeSchema }).strict();
export type AdminSetSpendModeRequest = z.infer<typeof adminSetSpendModeSchema>;

/** A decimal amount as typed: up to 9 whole digits, up to 6 decimals (euro: 2, checked by the API), signed. */
const decimalAmount = z.string().trim().regex(/^[+-]?\d{1,9}(?:[.,]\d{1,6})?$/, "Importo non valido");

/** Movement keys reserved to the cancel/restore chain of a grant (§9.5). */
export const RESERVED_MOVEMENT_KEY = /^(cancel|restore):/i;

export const adminGrantCreditsSchema = z.object({
    /** Idempotency key chosen by the client, one per grant request: the same key twice records one movement. */
    movementId: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9._:-]+$/, "Chiave non valida")
        // `cancel:` and `restore:` name the steps of a grant's cancel/restore chain: a grant under
        // such a key would take a step's place and make that grant uncancellable.
        .refine((key) => !RESERVED_MOVEMENT_KEY.test(key), "Chiave riservata"),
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

/** Cancel a grant: the unspent part (default) or all of it; `cycle` is the cancel's number (cancels + 1). */
export const CREDIT_CANCEL_SCOPES = ["unspent", "full"] as const;
export type CreditCancelScopeDto = (typeof CREDIT_CANCEL_SCOPES)[number];
export const adminCancelCreditSchema = z.object({
    cycle: z.number().int().min(1).max(10_000),
    scope: z.enum(CREDIT_CANCEL_SCOPES).default("unspent"),
    note: z.string().trim().max(500).optional(),
}).strict();
export type AdminCancelCreditRequest = z.input<typeof adminCancelCreditSchema>;
/** Restore a cancelled grant; `cycle` is the number of the cancel it undoes (the grant's `cancels`). */
export const adminRestoreCreditSchema = z.object({
    cycle: z.number().int().min(1).max(10_000),
    note: z.string().trim().max(500).optional(),
}).strict();
export type AdminRestoreCreditRequest = z.infer<typeof adminRestoreCreditSchema>;

export type CreditGrantStateDto = "live" | "cancelled";
/** A cancellable grant's state, derived from its cancel/restore chain. */
export interface CreditGrantChainDto {
    state: CreditGrantStateDto;
    cancels: number;
    restores: number;
    /** While cancelled: the credit the cancel in force took away (positive, micro-credits). */
    cancelledMicroCredits?: string;
}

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
    /** A cancel or a restore of a grant. */
    link?: "cancel" | "restore";
    /** Superadmin only: the grant a cancel cancels, the cancel a restore undoes, the cancel's scope. */
    cancelsMovementId?: string;
    restoresMovementId?: string;
    cancelScope?: CreditCancelScopeDto;
    /** On a grant the superadmin may cancel: its state. */
    grant?: CreditGrantChainDto;
}

export interface AdminAccountCreditsDto {
    accountId: string;
    /** The stored mode; null when the account has no record (= unlimited). */
    storedMode: SpendModeDto | null;
    /** The mode enforced now, kill switch included. */
    effectiveMode: SpendModeDto;
    /** Whether the mode comes from the account's own record or from the installation default. */
    modeSource: "account" | "installation";
    /** The installation default applied to accounts without a record, and where it comes from. */
    installationDefaultMode: InstallationSpendModeDto;
    installationDefaultSource: InstallationDefaultSourceDto;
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
    movements?: Array<Pick<CreditMovementDto, "movementId" | "kind" | "amountMicroCredits" | "expiresAt" | "createdAt" | "link"> & {
        /** On a cancellable grant: live or cancelled. No notes, no admin ids. */
        grantState?: CreditGrantStateDto;
    }>;
}
