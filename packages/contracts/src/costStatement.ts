import { z } from "zod";

/**
 * Monthly cost statements (docs/specs/MONTHLY_BILLING_SPEC.md, phase B1).
 *
 * A statement is a deterministic view of one account's `cost_transactions` rows in one calendar
 * month (Europe/Rome). It is computed on the fly while the month is open ("draft", shown as
 * "bozza") and frozen once closed, on day 3 of the next month.
 *
 * Rounding, stated once (every reader and writer follows it):
 * - every ledger amount (EUR, a float on the row) becomes an integer number of micro-euros
 *   (µ€ = 0.000001 €): `eurToMicro`, half away from zero after removing binary noise;
 * - every total is an integer sum of µ€, so it is exact and does not depend on the order of rows;
 * - the amount to charge is the statement total rounded to the cent, half away from zero
 *   (`chargeCents`); group lines are shown rounded on their own, so they may differ from the total
 *   by a cent — the exact µ€ figures are in the JSON and in the exports.
 */

export const COST_STATEMENT_TIME_ZONE = "Europe/Rome";
/** Day of the next month on which a month closes (00:00 Europe/Rome): late rows of its last runs are in by then. */
export const COST_STATEMENT_CLOSE_DAY = 3;
/** The first month that has statements; earlier months stay visible as live totals in Consumi (spec §6). */
export const COST_STATEMENT_FIRST_PERIOD = "2026-12";
/** Shape of the statement JSON; a change of shape is a new schema version, never a silent edit. */
export const COST_STATEMENT_SCHEMA_VERSION = 1;

export const costStatementPeriodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Period must be YYYY-MM");

export type CostStatementStatus = "draft" | "closed";

/** Amounts of a group of rows, in micro-euros (integers). */
export interface CostStatementAmounts {
    providerMicroEur: number;
    infraMicroEur: number;
    markupMicroEur: number;
    totalMicroEur: number;
    txCount: number;
    totalTokens: number;
}

export interface CostStatementTotals extends CostStatementAmounts {
    /** The amount to charge: the total rounded to the cent. */
    chargeCents: number;
    /** The part of the total priced at the flat rate (`costBasis: "estimate"`). */
    estimatedMicroEur: number;
    imageCount: number;
    /** Voided rows of the month, left out of every figure. */
    voidedRowsExcluded: number;
}

/** The account's own use, per project (kiosk guests are in `byKiosk`, not here). */
export interface CostStatementProjectLine extends CostStatementAmounts {
    projectId: string;
    name: string | null;
    deleted: boolean;
}

/** Spending of a kiosk's anonymous guests, paid by the kiosk owner (KIOSK_MODE.md §12.6). */
export interface CostStatementKioskLine extends CostStatementAmounts {
    kioskId: string;
    name: string | null;
    deleted: boolean;
}

export interface CostStatementKindLine extends CostStatementAmounts {
    resourceType: string;
}

export interface CostStatementModelLine extends CostStatementAmounts {
    /** The row's `resourceSubtype`; null when the row named no model. */
    model: string | null;
}

export interface CostStatementDayLine extends CostStatementAmounts {
    /** "YYYY-MM-DD", Europe/Rome. Every day of the month is listed, empty ones at 0. */
    day: string;
}

/** A rate snapshot found on the rows (PlatformConfig.costRates at the time of each call). */
export interface CostStatementRateLine {
    usdToEurRate: number;
    platformMarkupPct: number;
    infraCostPct: number;
    txCount: number;
}

export interface CostStatementRow {
    txId: string;
    createdAt: string;
    day: string;
    projectId: string;
    kioskId: string | null;
    kioskGuest: boolean;
    resourceType: string;
    model: string | null;
    costBasis: string | null;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    imageCount: number;
    providerMicroEur: number;
    infraMicroEur: number;
    markupMicroEur: number;
    totalMicroEur: number;
}

/**
 * What the hash certifies: everything derived from the ledger rows, the account and the period.
 * Status, version and close date are outside it, so a draft and the statement closed from the same
 * rows carry the same hash.
 */
export interface CostStatementContent {
    schemaVersion: number;
    accountId: string;
    account: { email: string | null; name: string | null };
    period: string;
    timeZone: string;
    /** UTC instants of the month's bounds: `from` inclusive, `to` exclusive. */
    from: string;
    to: string;
    closesAt: string;
    currency: "EUR";
    totals: CostStatementTotals;
    byProject: CostStatementProjectLine[];
    byKiosk: CostStatementKioskLine[];
    byKind: CostStatementKindLine[];
    byModel: CostStatementModelLine[];
    byDay: CostStatementDayLine[];
    rates: CostStatementRateLine[];
    rows: CostStatementRow[];
}

export interface CostStatementDto extends CostStatementContent {
    status: CostStatementStatus;
    /** 0 while draft; 1 for the first close (a later version only by an explicit superadmin correction). */
    version: number;
    closedAt: string | null;
    /** sha256 (hex) of the canonical JSON of the content. */
    contentHash: string;
}

/** One month of an account, as the lists show it. */
export interface CostStatementSummaryDto {
    accountId: string;
    period: string;
    status: CostStatementStatus;
    version: number;
    totalMicroEur: number;
    chargeCents: number;
    txCount: number;
    closesAt: string;
    closedAt: string | null;
    contentHash: string;
}

export interface MyCostStatementsDto {
    statements: CostStatementSummaryDto[];
}

export interface AdminCostStatementAccountDto extends CostStatementSummaryDto {
    email: string | null;
    name: string | null;
}

export interface AdminCostStatementsDto {
    period: string;
    /** "open": the month is running or not yet due; "due": past its close date; closed ones show per account. */
    periodState: "open" | "due";
    closesAt: string;
    accounts: AdminCostStatementAccountDto[];
    totals: { totalMicroEur: number; chargeCents: number; txCount: number };
}

/** Superadmin settings of statements, stored in PlatformConfig.costStatements. */
export const costStatementSettingsSchema = z.object({
    /** When a statement closes, e-mail the account a short message with the link to its report. */
    emailOnClose: z.boolean(),
}).strict();

export type CostStatementSettings = z.infer<typeof costStatementSettingsSchema>;

export const DEFAULT_COST_STATEMENT_SETTINGS: CostStatementSettings = { emailOnClose: false };

// ── Amounts ──────────────────────────────────────────────────────────────────────────────────────

const MICRO = 1_000_000;

function roundHalfAwayFromZero(value: number): number {
    return Math.sign(value) * Math.round(Math.abs(value));
}

/** EUR (a float on a ledger row) to integer micro-euros; 15 significant digits drop binary noise first. */
export function eurToMicro(eur: number | null | undefined): number {
    if (typeof eur !== "number" || !Number.isFinite(eur)) return 0;
    const result = roundHalfAwayFromZero(Number((eur * MICRO).toPrecision(15)));
    return result === 0 ? 0 : result; // never -0
}

/** Micro-euros to cents, half away from zero. */
export function microToCents(micro: number): number {
    const sign = micro < 0 ? -1 : 1;
    const abs = Math.abs(micro);
    const cents = Math.floor((abs + 5_000) / 10_000);
    return cents === 0 ? 0 : sign * cents;
}

/**
 * Micro-euros as a plain decimal string with `decimals` digits (0–6), integer arithmetic only:
 * 1234 µ€ → "0.001234" (6) or "0.00" (2). `decimalMark` "," for Italian spreadsheets.
 */
export function formatMicroEur(micro: number, decimals = 2, decimalMark: "." | "," = "."): string {
    const digits = Math.max(0, Math.min(6, Math.trunc(decimals)));
    const step = 10 ** (6 - digits);
    const abs = Math.abs(micro);
    const scaled = Math.floor((abs + Math.floor(step / 2)) / step);
    const unit = 10 ** digits;
    const whole = Math.floor(scaled / unit);
    const fraction = digits > 0 ? String(scaled % unit).padStart(digits, "0") : "";
    const sign = micro < 0 && scaled !== 0 ? "-" : "";
    return `${sign}${whole}${digits > 0 ? decimalMark + fraction : ""}`;
}

/** The value in EUR as a number (for spreadsheets); exact to the µ€. */
export function microToEur(micro: number): number {
    return Number(formatMicroEur(micro, 6));
}

// ── Canonical JSON ───────────────────────────────────────────────────────────────────────────────

/**
 * JSON with object keys sorted at every level and no whitespace: the same value always gives the
 * same bytes, whatever order its keys were written or stored in. `undefined` members are dropped
 * (as JSON.stringify does); numbers must be finite.
 */
export function canonicalJson(value: unknown): string {
    if (value === null) return "null";
    if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",")}]`;
    switch (typeof value) {
        case "number":
            if (!Number.isFinite(value)) throw new Error("canonicalJson: non-finite number");
            return JSON.stringify(value);
        case "string":
        case "boolean":
            return JSON.stringify(value);
        case "object": {
            const record = value as Record<string, unknown>;
            const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
            return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
        }
        default:
            throw new Error(`canonicalJson: unsupported ${typeof value}`);
    }
}
