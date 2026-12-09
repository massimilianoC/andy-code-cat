/**
 * Display of statement figures. Amounts come as integer micro-euros and are formatted with integer
 * arithmetic (packages/contracts formatMicroEur), so the same statement always reads the same.
 */
import { COST_STATEMENT_TIME_ZONE, formatMicroEur } from "@andy-code-cat/contracts";

function isItalian(lang: string): boolean {
    return lang.toLowerCase().startsWith("it");
}

/** 1_750_000 µ€ → "1,75 €" (it) or "€1.75" (en). */
export function formatEur(micro: number, lang: string, decimals = 2): string {
    const value = formatMicroEur(micro, decimals, isItalian(lang) ? "," : ".");
    return isItalian(lang) ? `${value} €` : `€${value}`;
}

/** Cents → "1,75 €". */
export function formatCents(cents: number, lang: string): string {
    return formatEur(cents * 10_000, lang, 2);
}

/** "2026-12" → "dicembre 2026". */
export function monthLabel(period: string, lang: string): string {
    const year = Number(period.slice(0, 4));
    const month = Number(period.slice(5, 7));
    return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString(lang || undefined, { month: "long", year: "numeric", timeZone: "UTC" });
}

/** An instant as a date in the statements' time zone. */
export function formatDate(iso: string, lang: string): string {
    return new Date(iso).toLocaleDateString(lang || undefined, { day: "numeric", month: "long", year: "numeric", timeZone: COST_STATEMENT_TIME_ZONE });
}

/** An instant as date and time in the statements' time zone. */
export function formatDateTime(iso: string, lang: string): string {
    return new Date(iso).toLocaleString(lang || undefined, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: COST_STATEMENT_TIME_ZONE });
}

/** "2026-12-05" → "5 dic". */
export function formatDay(day: string, lang: string): string {
    return new Date(`${day}T12:00:00Z`).toLocaleDateString(lang || undefined, { day: "numeric", month: "short", weekday: "short", timeZone: "UTC" });
}

/** i18n key of a resource type ("llm.chat" → "costReports.kinds.llm_chat"). */
export function kindKey(resourceType: string): string {
    return `costReports.kinds.${resourceType.replace(/\./g, "_")}`;
}

const ROME_MONTH = new Intl.DateTimeFormat("en-CA", { timeZone: COST_STATEMENT_TIME_ZONE, year: "numeric", month: "2-digit" });

/** The month running now in the statements' time zone, "YYYY-MM". */
export function currentPeriod(now: Date = new Date()): string {
    const parts = Object.fromEntries(ROME_MONTH.formatToParts(now).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}`;
}

/** `period` moved by `months` (negative goes back). */
export function shiftPeriod(period: string, months: number): string {
    const index = Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1 + months;
    return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}
