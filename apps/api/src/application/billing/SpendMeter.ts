/**
 * SpendMeter — the running cost of one streaming call, from its streamed text
 * (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rule 9, §3).
 *
 * Pure: no clock, no I/O. It is given the per-token price of the call and the size of the prompt,
 * counts the streamed answer and reasoning as the gateway's estimate fallback counts them
 * (characters / 4, rounded up, at least one token for the prompt), and says whether the call must
 * stop so that the cost stays under a budget.
 *
 * The figure is the one the ledger will write: USD from the per-token price (SiliconFlow's price
 * table, or the catalog price discovered from OpenRouter), converted to EUR by the caller's
 * `toEur`, which is the cost service's pricing (FX, infra share, markup, fixed fee). A model with
 * no known per-token price gets an inactive meter: it never says stop, and `inactiveReason` says why.
 *
 * It is an estimate: the real figure arrives with the provider's usage at the end of the stream,
 * and OpenRouter's own cost can differ from list price (caching). `SPEND_MARGIN_EUR` is kept below
 * the budget so that the tokens in flight when the stop is requested do not cross it.
 */

/** The stop is requested this far below the budget (EUR). Overshoot stays within a few cents. */
export const SPEND_MARGIN_EUR = 0.02;

const CHARS_PER_TOKEN = 4;

export interface TokenPricePerM {
    /** USD per million input tokens. */
    inputUsdPerM: number;
    /** USD per million output tokens. */
    outputUsdPerM: number;
}

export interface SpendMeterInit {
    /** Per-token price of the model; absent or not finite makes the meter inactive. */
    price?: TokenPricePerM;
    /** The prompt's size in tokens (the estimate). */
    promptTokens: number;
    /** USD of provider cost to EUR as the ledger will price it. */
    toEur(usd: number): number;
    /**
     * The ledger's EUR for a call of these token counts, when the caller prices it itself (a prepaid
     * account's estimate, callPricing.ts, which also covers models with only the flat rate). Wins over
     * `price` + `toEur` and makes the meter active.
     */
    costEurOf?(promptTokens: number, outputTokens: number): number;
    marginEur?: number;
}

function usable(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export class SpendMeter {
    private streamedChars = 0;
    private readonly marginEur: number;

    constructor(private readonly init: SpendMeterInit) {
        this.marginEur = init.marginEur ?? SPEND_MARGIN_EUR;
    }

    get active(): boolean {
        if (this.init.costEurOf) return true;
        return usable(this.init.price?.inputUsdPerM) && usable(this.init.price?.outputUsdPerM);
    }

    get inactiveReason(): string | undefined {
        return this.active ? undefined : "no known per-token price for the model";
    }

    /** Counts streamed answer or reasoning text. */
    add(chunk: string): void {
        this.streamedChars += chunk.length;
    }

    get outputTokens(): number {
        return Math.ceil(this.streamedChars / CHARS_PER_TOKEN);
    }

    /** Provider cost so far, USD; 0 when inactive. */
    get costUsd(): number {
        const price = this.init.price;
        if (!this.active || !price) return 0;
        const promptTokens = Math.max(1, this.init.promptTokens);
        return (promptTokens / 1_000_000) * price.inputUsdPerM + (this.outputTokens / 1_000_000) * price.outputUsdPerM;
    }

    /** What the ledger would write for the call so far, EUR; 0 when inactive. */
    get costEur(): number {
        if (this.init.costEurOf) return this.init.costEurOf(Math.max(1, this.init.promptTokens), this.outputTokens);
        return this.active ? this.init.toEur(this.costUsd) : 0;
    }

    /** True once the running cost has come within the margin of `budgetEur`. Never true when inactive. */
    shouldStop(budgetEur: number): boolean {
        return this.active && this.costEur + this.marginEur >= budgetEur;
    }
}

/**
 * Tokens one image in a prompt is counted as, before the call (review should-fix 3). Providers bill
 * an image by its size, not by its encoding: OpenAI about 85-1105 tokens by detail and tiles,
 * Anthropic about (width x height) / 750 up to about 1600, Gemini 258. 1600 is the upper end of what
 * the vision models in use bill for one image; a base64 `data:` URL counted as text read a 1 MB
 * image as about 330k tokens and refused prepaid image analysis.
 */
export const IMAGE_PROMPT_TOKENS = 1_600;

const IMAGE_PART_TYPES = new Set(["image_url", "input_image", "image"]);

/** Characters of one content part: its text, a fixed figure for an image, else its JSON. */
function partChars(part: unknown): number {
    if (typeof part === "string") return part.length;
    if (!part || typeof part !== "object") return 0;
    const typed = part as { type?: unknown; text?: unknown };
    if (typeof typed.type === "string" && IMAGE_PART_TYPES.has(typed.type)) return IMAGE_PROMPT_TOKENS * CHARS_PER_TOKEN;
    if (typed.type === "text" && typeof typed.text === "string") return typed.text.length;
    return JSON.stringify(part).length;
}

/** Prompt size in tokens from the request's messages: text by its length, each image at `IMAGE_PROMPT_TOKENS`. */
export function estimatePromptTokens(messages: unknown): number {
    if (!Array.isArray(messages)) return 1;
    let chars = 0;
    for (const message of messages) {
        const content = (message as { content?: unknown } | null)?.content;
        if (typeof content === "string") chars += content.length;
        else if (Array.isArray(content)) for (const part of content) chars += partChars(part);
        else if (content !== undefined && content !== null) chars += JSON.stringify(content).length;
    }
    return Math.max(1, Math.ceil(chars / CHARS_PER_TOKEN));
}
