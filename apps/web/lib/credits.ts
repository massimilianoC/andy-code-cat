/**
 * Service credits for presentation (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.1): the API sends
 * micro-credits as integer decimal strings (1 credit = 10^6 micro-credits, 1 € = 100 credits);
 * only here do they become numbers with decimals, and only to be shown.
 */

const MICRO_PER_CREDIT = BigInt(1_000_000);
const MICRO_PER_CENT_OF_CREDIT = BigInt(10_000);

/** Micro-credits (decimal string) → credits rounded to the hundredth, half away from zero. */
function hundredthsOfCredit(micro: string): bigint {
    const value = BigInt(micro);
    const negative = value < BigInt(0);
    const abs = negative ? -value : value;
    const rounded = (abs + MICRO_PER_CENT_OF_CREDIT / BigInt(2)) / MICRO_PER_CENT_OF_CREDIT;
    return negative ? -rounded : rounded;
}

/** "1.234,5" in it, "1,234.5" in en: credits with at most two decimals. */
export function formatCredits(micro: string, locale?: string): string {
    const hundredths = hundredthsOfCredit(micro);
    // Two decimals of a credit fit a double exactly up to 2^53 / 100 credits: far beyond any balance.
    return (Number(hundredths) / 100).toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/** The same amount in euro (100 credits = 1 €), for the superadmin's reference. */
export function formatCreditsAsEur(micro: string, locale?: string): string {
    const hundredths = hundredthsOfCredit(micro);
    return (Number(hundredths) / 10_000).toLocaleString(locale, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

/** True when the amount is zero or below (the gate refuses paid calls). */
export function isExhausted(micro: string): boolean {
    return BigInt(micro) <= BigInt(0);
}

/** Whole credits as micro-credits, for comparisons in tests and inputs. */
export function creditsToMicro(credits: number): string {
    return (BigInt(Math.round(credits * 100)) * MICRO_PER_CREDIT / BigInt(100)).toString();
}

/** A fresh idempotency key for one grant request (the same request retried keeps it). */
export function newMovementKey(now: Date = new Date()): string {
    const random = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
    return `grant-${now.toISOString().slice(0, 10)}-${random}`;
}
