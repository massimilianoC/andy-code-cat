/**
 * Integer money (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rule 2, §9.1).
 *
 * - Credits are counted in micro-credits: 1 credit = 10^6 micro-credits.
 * - Euro typed by a person is counted in cents.
 * - 1 € = 100 credits (owner), so 1 cent = 1 credit = 10^6 micro-credits.
 *
 * Decimals exist only in presentation: amounts are parsed from decimal strings and formatted back to
 * them, never carried as floats.
 */

declare const microCreditsBrand: unique symbol;
declare const centsBrand: unique symbol;

export type MicroCredits = bigint & { readonly [microCreditsBrand]: true };
export type Cents = bigint & { readonly [centsBrand]: true };

export const MICRO_PER_CREDIT = 1_000_000n;
export const CREDITS_PER_EUR = 100n;
/** 1 cent = 1 credit. */
export const MICRO_CREDITS_PER_CENT = MICRO_PER_CREDIT * CREDITS_PER_EUR / 100n;

export function microCredits(value: bigint): MicroCredits {
    return value as MicroCredits;
}

export function cents(value: bigint): Cents {
    return value as Cents;
}

export const ZERO_MICRO_CREDITS = microCredits(0n);

export function centsToMicroCredits(amount: Cents): MicroCredits {
    return microCredits(amount * MICRO_CREDITS_PER_CENT);
}

/** 1 micro-credit = 10^-8 €. */
const MICRO_CREDITS_PER_EUR = 100_000_000;

/**
 * A customer price in euro as micro-credits, rounded once to the nearest micro-credit (10^-8 €).
 * Pass the **unrounded** price: the ledger's `totalEur` is rounded to micro-euro (10^-6 €), which
 * would turn a sub-micro-euro call (an embedding, ~2·10^-7 €) into 0, while a micro-credit keeps it.
 * Exact for any amount below about 9·10^7 € per call.
 */
export function microCreditsFromEur(eur: number): MicroCredits {
    if (!Number.isFinite(eur) || eur <= 0) return ZERO_MICRO_CREDITS;
    return microCredits(BigInt(Math.round(eur * MICRO_CREDITS_PER_EUR)));
}

export class MoneyFormatError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "MoneyFormatError";
    }
}

/** `"-12.345"` → integer in units of 10^-scale; throws on anything that is not a plain decimal. */
function parseScaledDecimal(text: string, scale: number): bigint {
    const match = /^([+-]?)(\d+)(?:[.,](\d+))?$/.exec(text.trim());
    if (!match) throw new MoneyFormatError(`Not a decimal amount: "${text}"`);
    const [, sign, whole, fraction = ""] = match;
    if (fraction.length > scale) throw new MoneyFormatError(`At most ${scale} decimals: "${text}"`);
    const magnitude = BigInt(whole!) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale, "0") || "0");
    return sign === "-" ? -magnitude : magnitude;
}

/** Euro typed by a person ("5", "12.50", "-1,5") → cents. At most 2 decimals. */
export function parseEuroToCents(text: string): Cents {
    return cents(parseScaledDecimal(text, 2));
}

/** Credits typed by a person ("100", "0.5") → micro-credits. At most 6 decimals. */
export function parseCreditsToMicro(text: string): MicroCredits {
    return microCredits(parseScaledDecimal(text, 6));
}

/** An amount typed in euro or in credits → micro-credits. */
export function parseAmountToMicroCredits(amount: { unit: "eur" | "credits"; value: string }): MicroCredits {
    return amount.unit === "eur" ? centsToMicroCredits(parseEuroToCents(amount.value)) : parseCreditsToMicro(amount.value);
}

/** Micro-credits as a decimal string of credits, trailing zeros trimmed ("-12.5", "100"). Presentation only. */
export function formatMicroCredits(amount: MicroCredits): string {
    const negative = amount < 0n;
    const magnitude = negative ? -amount : amount;
    const whole = magnitude / MICRO_PER_CREDIT;
    const fraction = (magnitude % MICRO_PER_CREDIT).toString().padStart(6, "0").replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}
