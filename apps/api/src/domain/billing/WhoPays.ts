/**
 * Who pays for a provider attempt (owner, 2026-12-10; ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §4, §9.3).
 *
 * - An attempt that fails, or is retried, because of Andy is not charged.
 * - A generation stopped mid-stream (by the user, the caller or a budget) is charged for what it consumed.
 * - An image request the provider accepted and that then failed is charged at the estimate.
 *
 * A row's `charge` is `prepaid && chargeable`: an `unlimited` account is never charged against a
 * balance, whatever the attempt.
 */

/** How the gateway saw an attempt end. */
export type AttemptEnding =
    /** 2xx and the whole body read. */
    | "completed"
    /** Stopped after the response by the caller's stop flag, a budget, or an abort signal. */
    | "stopped"
    /** The body or stream broke off after a 2xx (not a stop): the provider or the network, not the user. */
    | "read-error"
    /** Non-2xx, network error, or aborted before any response. Nothing measurable consumed. */
    | "failed"
    /** Refused before the provider. */
    | "rejected";

export type AttemptPricing = "chat" | "image";

export function isChargeableEnding(ending: AttemptEnding, pricing: AttemptPricing): boolean {
    switch (ending) {
        case "completed":
        case "stopped":
            return true;
        case "read-error":
            // An image the provider accepted is paid at the estimate; a broken text reply is on Andy.
            return pricing === "image";
        case "failed":
        case "rejected":
            return false;
    }
}

/**
 * The `charge` of a row: the account was prepaid when the attempt was admitted, the ending is
 * chargeable, and the row priced something (`none`/`unknown` bases price nothing).
 */
export function chargeOf(args: { prepaid: boolean; ending: AttemptEnding; pricing: AttemptPricing; unpriced: boolean }): boolean {
    return args.prepaid && !args.unpriced && isChargeableEnding(args.ending, args.pricing);
}
