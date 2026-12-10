/**
 * Holds on prepaid credit (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rules 8–10, §10 "C2 as built").
 *
 * A prepaid account's paid action reserves credit before it spends it: a **hold** taken in steps
 * from what the account has free (`balance − reserved`), grown while the action runs and released
 * when it ends. Pure arithmetic only: the conditional update that takes a hold lives in the store
 * (one `findOneAndUpdate` with a pipeline update, ports/CreditHoldStore.ts).
 *
 * All amounts are micro-credits (`bigint`): 1 credit = 10^6, 1 € = 100 credits, so 1 micro-credit =
 * 10^-8 €. Per-token prices are fractional micro-credits and stay `number` until a count of tokens
 * turns them into an amount.
 */
import { microCreditsFromEur } from "./Money";

/** One hold step, by default 0.20 € (`CREDIT_HOLD_STEP_EUR`). */
export const DEFAULT_HOLD_STEP_MICRO = microCreditsFromEur(0.2) as bigint;
/** The margin kept below a hold, 0.02 €: `SPEND_MARGIN_EUR` of the live meter, in micro-credits. */
export const CREDIT_MARGIN_MICRO = microCreditsFromEur(0.02) as bigint;
/** How long an action's hold lives without a renewal (`CREDIT_ACTION_LEASE_MS`). */
export const DEFAULT_ACTION_LEASE_MS = 2 * 60_000;

/** The smallest `max_tokens` a clamped call is sent with: below it the answer is useless. */
export const MIN_OUTPUT_TOKENS = 256;
/**
 * The smallest `max_tokens` for a reasoning model: it spends its allowance thinking before the
 * first character of the answer (zeroEffortBudget.ts measured 6–8k), so a few hundred tokens buy
 * only an empty, paid answer.
 */
export const REASONING_MIN_OUTPUT_TOKENS = 4_096;
/**
 * A call that names no `max_tokens` gets one only when the credit cannot pay for this many output
 * tokens: above it the provider's own default stands (the catalog does not record per-model output
 * limits, and a `max_tokens` above what a model accepts can be refused).
 */
export const UNCLAMPED_OUTPUT_TOKENS = 8_192;

export function minOutputTokens(reasoning: boolean, requested?: number): number {
    const minimum = reasoning ? REASONING_MIN_OUTPUT_TOKENS : MIN_OUTPUT_TOKENS;
    return requested !== undefined && requested < minimum ? requested : minimum;
}

/**
 * What a call may still ask for as output (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.5):
 * `min(requested, floor(affordable / output price per token))`.
 *
 * - `affordableMicro`: what the action can still spend on this call's output (its hold, or what it
 *   can reach, minus the prompt and the margin).
 * - `outputMicroPerToken`: the output price of one token; 0 or less means output is free (no clamp).
 * - `requested`: the caller's `max_tokens`; absent → clamped only below `UNCLAMPED_OUTPUT_TOKENS`.
 *
 * `refused` when even the minimum (`minOutputTokens`) is not affordable: the call is not made.
 */
export function clampOutputTokens(args: {
    requested: number | undefined;
    affordableMicro: bigint;
    outputMicroPerToken: number;
    reasoning: boolean;
}): { kind: "unchanged" } | { kind: "clamped"; maxTokens: number } | { kind: "refused"; affordableTokens: number } {
    const { requested, affordableMicro, outputMicroPerToken } = args;
    if (!(outputMicroPerToken > 0) || !Number.isFinite(outputMicroPerToken)) return { kind: "unchanged" };
    const affordableTokens = affordableMicro <= 0n ? 0 : Math.floor(Number(affordableMicro) / outputMicroPerToken);
    // A call that asks for less than the minimum needs only what it asks for.
    const minimum = minOutputTokens(args.reasoning, requested);
    if (affordableTokens < minimum) return { kind: "refused", affordableTokens };
    const ceiling = requested ?? UNCLAMPED_OUTPUT_TOKENS;
    if (affordableTokens >= ceiling) return { kind: "unchanged" };
    return { kind: "clamped", maxTokens: affordableTokens };
}

/** The part of a charge that comes off a hold: `min(charge, what is left of the hold)`, never negative. */
export function releaseForCharge(chargeMicro: bigint, holdLeftMicro: bigint): bigint {
    if (chargeMicro <= 0n || holdLeftMicro <= 0n) return 0n;
    return chargeMicro < holdLeftMicro ? chargeMicro : holdLeftMicro;
}

/** An EUR amount (the ledger's figure) as micro-credits, rounded up: a hold covers what it is meant to. */
export function microCreditsCeilFromEur(eur: number): bigint {
    if (!Number.isFinite(eur) || eur <= 0) return 0n;
    return BigInt(Math.ceil(eur * 100_000_000));
}
