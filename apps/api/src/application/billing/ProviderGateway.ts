/**
 * ProviderGateway — every call to a paid provider, and exactly one ledger row per attempt (C0
 * "Ledger completeness", COST_TRANSACTION_LEDGER_SPEC.md).
 *
 * An attempt is one request that left for a paid provider (or a refusal before it). Whatever
 * happens to it, its row is written before the caller hears the result:
 *
 * | what happened                                     | outcome     | basis                           | amount   |
 * |---------------------------------------------------|-------------|---------------------------------|----------|
 * | 2xx                                               | succeeded   | provider / price-table / estimate | as priced |
 * | 2xx, nothing priced, 0 effective tokens           | succeeded   | unknown (no usage) / none (usage 0) | 0     |
 * | non-2xx, or network error before the response     | failed      | none                            | 0        |
 * | abort or timeout before the response              | interrupted | unknown                         | 0        |
 * | stopped, aborted or read error after the response | interrupted | priced on partial usage or fallback | as priced |
 * | refused before the provider (`recordRejection`)   | rejected    | none                            | 0        |
 *
 * Before any of that, the attempt is admitted by the spend gate (C1 minimal,
 * ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.6): the paying account (`ctx.userId`) is `unlimited`
 * (admitted, no balance read), `prepaid` with credit (admitted), or refused — `blocked`, no credit,
 * or a check that could not be made. A refused attempt never reaches the provider: it writes one
 * `rejected` row at zero cost and throws `SpendRefusedError`. Each row then says whether it
 * consumes prepaid credit (`charge`): the account was prepaid when the attempt was admitted and is
 * still prepaid when the row is written, and the ending is chargeable (domain/billing/WhoPays.ts).
 *
 * A `prepaid` account's attempt also runs inside a credit action (C2, §10): the action of the user
 * action in progress (`runInCreditAction`), or one of its own. Before the call the action's hold
 * must cover what is known of its cost (the prompt, or the image price: the pre-call check); a
 * chat call's `max_tokens` is clamped to what the credit can pay; a stream is metered live and
 * grows the hold step by step, and is stopped (`meta.stopReason: "budget"`, `budgetLimit:
 * "credit"`) only when the hold can grow no more. An `unlimited` account touches none of it.
 *
 * The flow per attempt: choose the `attemptId`, open an outbox marker (best effort), call the
 * provider, write the row through the UsageSink bounded by `ledgerDeadlineMs`, settle the marker. A
 * row the sink did not store in time goes to the outbox spool and is replayed idempotently; a
 * marker never settled (the process died) is turned into an `interrupted`/`unknown` row by the
 * reconciler. Pricing is the cost service's, unchanged; the cost is read by `readProviderCost`
 * (or the per-image price table), unchanged.
 */

import { randomUUID } from "crypto";
import { env } from "../../config";
import { CostTransactionService, type PricedCost, type RecordCostInput } from "../cost/CostTransactionService";
import { currentCostAttribution } from "../cost/costAttribution";
import { currentSpendBudget, type SpendBudget } from "../cost/spendBudget";
import { readProviderCost, type LlmTokenUsage, type ProviderCost } from "../cost/resolveLlmCallCost";
import { resolveUsageWithFallback, type LlmMessage } from "../llm/llmMessageBuilder";
import { getSiliconFlowPrice } from "../llm/siliconflowPricing";
import { chargeOf, type AttemptEnding, type AttemptPricing } from "../../domain/billing/WhoPays";
import type { AttemptOutcome, CostSourceRef, ResourceType } from "../../domain/entities/CostTransaction";
import type { ProviderTransport } from "../../domain/billing/ports/ProviderTransport";
import type { AttemptMarker, UsageOutbox } from "../../domain/billing/ports/UsageOutbox";
import type { UsageAttemptInput, UsageAttemptRow, UsageSink } from "../../domain/billing/ports/UsageSink";
import { isAbortError, readChatCompletionStream } from "./chatCompletionStream";
import { estimatePromptTokens, SpendMeter, type TokenPricePerM } from "./SpendMeter";
import { costLedgerUsageSink } from "./costLedgerUsageSink";
import { fetchProviderTransport } from "./fetchProviderTransport";
import { MemoryUsageOutbox } from "./MemoryUsageOutbox";
import { providerGatewayDefaults } from "./providerGatewayDefaults";
import { SpendRefusedError, type Admission, type SpendRefusalReason } from "./SpendGate";
import { spendControl } from "./SpendControl";
import type { CreditAction, CreditClaim, CreditHolds } from "./CreditHolds";
import { currentCreditActionScope } from "./creditActionScope";
import { estimateChatCall, estimateImageCall, reasoningRequested, type ChatPriceEstimate } from "./callPricing";
import { clampOutputTokens, minOutputTokens, UNCLAMPED_OUTPUT_TOKENS } from "../../domain/billing/CreditHold";

export type { AttemptOutcome } from "../../domain/entities/CostTransaction";

/** A priced attempt: a cost-service `PricedCost` whose input carries the attempt's identity and outcome. */
export type PricedAttempt = UsageAttemptRow;

// A priced attempt is a PricedCost: `costEstimateOf` and `recordAttempt` take it as it is.
const _attemptIsPricedCost: PricedAttempt extends PricedCost ? true : never = true;
void _attemptIsPricedCost;

export interface ProviderCallContext {
    /**
     * The account that pays, and the one the spend gate admits: the project's owner; the kiosk owner
     * for a kiosk guest's work; the run's owner for a background run.
     */
    userId: string;
    projectId: string;
    /** Default: the cost attribution of the work in progress (stamped by the ledger writer). */
    actorUserId?: string;
    kioskId?: string;
    /** Default: the attribution's action, else the attempt itself. */
    actionId?: string;
    resourceType: ResourceType;
    /** Default: the model. */
    resourceSubtype?: string;
    provider: string;
    model: string;
    sourceRef?: CostSourceRef;
    meta?: Record<string, unknown>;
    /** The attempt this one retries (VibePrefill re-sends). */
    retryOf?: string;
}

export interface ProviderHttpRequest {
    endpoint: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
    signal?: AbortSignal;
}

/** How to count tokens when the provider reports none. */
export type UsageFallback =
    | { kind: "estimate"; messages: LlmMessage[]; outputText?: string }
    | { kind: "zero" };

export interface JsonCallOptions {
    /** Default: a chat completion without fallback (the reported usage, else zero). */
    pricing?: { kind: "chat"; usageFallback?: UsageFallback } | { kind: "image"; images: number };
    /** Extra `meta` for the row, read from the 2xx response. */
    describe?: (json: unknown) => Record<string, unknown>;
}

export interface ProviderJsonResult {
    attemptId: string;
    status: number;
    ok: boolean;
    /** The parsed body; `undefined` when it is not JSON. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    json: any;
    text: string;
    /** The usage the provider reported, as tokens. */
    usage?: LlmTokenUsage;
    /** The provider's `usage` object as returned. */
    providerUsage?: unknown;
    outcome: AttemptOutcome;
    priced: PricedAttempt;
}

export interface ProviderStreamSink {
    opened?(): void;
    thinking?(chunk: string): void;
    answer?(chunk: string): void;
}

export interface StreamCallOptions {
    usageFallback?: UsageFallback;
    isStopped?: () => boolean;
    /** Aborts the call when no response has arrived within this time. */
    connectTimeoutMs?: number;
    /**
     * What the work may still spend (EUR, the ledger's total). Default: the ambient budget of the
     * work in progress (`runWithSpendBudget`, opened by a background run's engine); none = no limit
     * and no meter, byte-identical to a call without this option. With one, a live SpendMeter runs
     * on the streamed text and the stream is stopped, as `isStopped` stops it, once the running
     * cost comes within SPEND_MARGIN_EUR of `remainingEur`; the row says `meta.stopReason: "budget"`.
     * The gateway lowers `remainingEur` by each row it writes and sets `exhausted` on a budget stop.
     */
    budget?: SpendBudget;
    /**
     * Per-token price of the model for the meter (the catalog's, discovered from the provider). When
     * absent SiliconFlow's price table is used; with neither the meter is inactive.
     */
    tokenPricePerM?: TokenPricePerM;
}

export type ProviderStreamResult = {
    attemptId: string;
    outcome: AttemptOutcome;
    priced: PricedAttempt;
    content: string;
    thinking: string;
    finishReason?: string;
    usage?: LlmTokenUsage;
    providerUsage?: unknown;
    providerRequestId?: string;
    /**
     * Set on a `stopped` stream that a spending limit stopped: the run's cost ceiling, or the
     * prepaid account's credit (its hold could grow no more). The caller keeps the partial as a
     * failed attempt or draft, never as the current version.
     */
    budgetStop?: "run-ceiling" | "credit";
} & (
    | { kind: "completed" }
    | { kind: "stopped" }
    | { kind: "aborted-before-response" }
    | { kind: "http-error"; status: number; errorBody: string }
    | { kind: "read-error"; error: unknown }
);

export interface ProviderGateway {
    /**
     * fetch + body read. ok:false on non-2xx; rethrows fetch's own error (network/abort) AFTER writing the row.
     * Throws `SpendRefusedError` before any provider contact when the spend gate refuses the account.
     */
    callJson(ctx: ProviderCallContext, req: ProviderHttpRequest, opts?: JsonCallOptions): Promise<ProviderJsonResult>;
    /**
     * Streaming chat completion through the one parser. Never throws for HTTP or stream errors (they
     * are result kinds); a network error before the response is rethrown after its row is written.
     * Throws `SpendRefusedError` before any provider contact when the spend gate refuses the account.
     */
    callStream(ctx: ProviderCallContext, req: ProviderHttpRequest, sink: ProviderStreamSink, opts?: StreamCallOptions): Promise<ProviderStreamResult>;
    /** Refusal before the provider: outcome rejected, basis none, `meta.rejectionReason`. */
    recordRejection(ctx: ProviderCallContext, reason: string): Promise<void>;
}

export interface ProviderGatewayDeps {
    transport: ProviderTransport;
    sink: UsageSink;
    outbox: UsageOutbox;
    newId(): string;
    now(): Date;
    /** How long the caller waits for the ledger write before the row goes to the spool (3000). */
    ledgerDeadlineMs: number;
    /** env PROVIDER_USAGE_ACCOUNTING (default false): ask OpenRouter for usage on every call. */
    usageAccounting: boolean;
    /** The cost service's pricing, unchanged. */
    price(input: RecordCostInput): PricedCost;
    /** The spend gate (C1 minimal): every attempt is admitted by it before the provider is contacted. */
    spend: SpendCheck;
    /**
     * The prepaid holds (C2, §10). Absent: a prepaid account is admitted by the gate alone (C1);
     * the API and the worker always install them. Never read for an `unlimited` account.
     */
    credit?: CreditHolds;
}

/** The credit side of one prepaid attempt: its action, and whether the attempt opened it alone. */
interface CreditLease {
    action: CreditAction;
    /** Opened for this attempt only (no action in progress): closed when the attempt ends. */
    own: boolean;
    /** What this call spends, uncharged, among the action's calls in flight (released after its row). */
    claim: CreditClaim;
    estimate?: ChatPriceEstimate;
    promptTokens: number;
    /** The request body to send (its `max_tokens` clamped when the credit asks for it). */
    body: Record<string, unknown>;
    /** What the clamp did, for the row's meta. */
    clamp?: { requested: number | null; sent: number };
}

/** What the gateway asks of the spend control. */
export interface SpendCheck {
    /** May the account start a paid attempt, and is it prepaid? A check that throws refuses. */
    admit(accountId: string, options?: { holdsDecide?: boolean }): Promise<Admission>;
    /** Is the account prepaid now? Read when a row is written, so a row is charged only while it is. */
    isPrepaidNow(accountId: string): Promise<boolean>;
}

/** A marker still open this long after the call started is an orphan for the reconciler. */
export const ATTEMPT_MARKER_ORPHAN_AFTER_MS = 60 * 60 * 1000;

interface Attempt {
    attemptId: string;
    actionId: string;
    ctx: ProviderCallContext;
    /** The account was prepaid when the attempt was admitted. */
    prepaid: boolean;
    /** The prepaid credit action the attempt spends from (C2). */
    creditActionId?: string;
    /** Facts of the credit check for the row's meta (`maxTokensClamped`). */
    creditMeta?: ObservedMeta;
}

type ObservedMeta = Record<string, unknown>;

function definedEntries(values: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

function tokenCount(value: unknown): number {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
}

/** The `usage` object of a non-streaming completion, as tokens. */
function reportedUsage(providerUsage: unknown): LlmTokenUsage | undefined {
    if (!providerUsage || typeof providerUsage !== "object") return undefined;
    const usage = providerUsage as Record<string, unknown>;
    const promptTokens = tokenCount(usage.prompt_tokens);
    const completionTokens = tokenCount(usage.completion_tokens);
    return {
        promptTokens,
        completionTokens,
        totalTokens: usage.total_tokens !== undefined && usage.total_tokens !== null
            ? tokenCount(usage.total_tokens)
            : promptTokens + completionTokens,
    };
}

function reasoningTokensOf(providerUsage: unknown): number | undefined {
    const details = (providerUsage as { completion_tokens_details?: { reasoning_tokens?: unknown } } | undefined)
        ?.completion_tokens_details;
    return typeof details?.reasoning_tokens === "number" ? details.reasoning_tokens : undefined;
}

/** Settles with "done" when `work` resolves in time, "timeout" otherwise; rejects when it rejects in time. */
function withDeadline(work: Promise<unknown>, ms: number): Promise<"done" | "timeout"> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), ms);
        timer.unref?.();
    });
    return Promise.race([work.then(() => "done" as const), deadline]).finally(() => clearTimeout(timer));
}

/** The request's output ceiling (`max_tokens`, else `max_completion_tokens`), when it names one. */
function requestedMaxTokens(body: Record<string, unknown>): number | undefined {
    const value = Number(body.max_tokens ?? body.max_completion_tokens);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

export class ProviderGatewayService implements ProviderGateway {
    constructor(private readonly deps: ProviderGatewayDeps) { }

    async callJson(ctx: ProviderCallContext, req: ProviderHttpRequest, opts: JsonCallOptions = {}): Promise<ProviderJsonResult> {
        const admission = await this.admit(ctx);
        const pricing = opts.pricing ?? { kind: "chat" as const };
        const credit = await this.creditFor(ctx, admission, req, pricing.kind === "image"
            ? { kind: "image", images: pricing.images }
            : { kind: "chat", streaming: false });
        try {
            return await this.callJsonAdmitted(ctx, credit ? { ...req, body: credit.body } : req, opts, this.begin(ctx, admission, credit));
        } finally {
            credit?.claim.release();
            if (credit?.own) await this.closeOwnAction(credit.action);
        }
    }

    private async callJsonAdmitted(ctx: ProviderCallContext, req: ProviderHttpRequest, opts: JsonCallOptions, attempt: Attempt): Promise<ProviderJsonResult> {
        await this.openMarker(attempt);

        let response;
        try {
            response = await this.deps.transport.send(this.transportRequest(ctx, req, req.signal));
        } catch (error) {
            const aborted = isAbortError(error) || req.signal?.aborted === true;
            await this.writeRow(aborted
                ? this.unpricedRow(attempt, "interrupted", "unknown", { streaming: false, errorKind: "aborted" })
                : this.unpricedRow(attempt, "failed", "none", { streaming: false, errorKind: "network" }));
            throw error;
        }

        if (!response.ok) {
            const text = await response.text().catch(() => "");
            const json = this.parseJson(text);
            const row = this.unpricedRow(attempt, "failed", "none", {
                streaming: false,
                httpStatus: response.status,
                errorKind: "http",
            }, this.requestIdOf(json));
            await this.writeRow(row);
            return { attemptId: attempt.attemptId, status: response.status, ok: false, json, text, outcome: "failed", priced: row };
        }

        const pricing = opts.pricing ?? { kind: "chat" as const };
        let text: string;
        try {
            text = await response.text();
        } catch (error) {
            // The provider answered and the body broke off: the work may be paid, nothing says how much.
            // Aborted by the caller (a stop) is paid for; a read error is not, except for an image the
            // provider accepted, paid at the estimate (who pays, §9.3).
            const ending: AttemptEnding = isAbortError(error) ? "stopped" : "read-error";
            const row = pricing.kind === "image"
                ? this.priceImage(attempt, "interrupted", undefined, pricing.images, {
                    streaming: false, httpStatus: response.status, errorKind: isAbortError(error) ? "aborted" : "read-error",
                }, undefined, ending)
                : this.priceTokens(attempt, {
                    outcome: "interrupted",
                    ending,
                    fallback: pricing.usageFallback,
                    outputText: "",
                    meta: { streaming: false, httpStatus: response.status, errorKind: isAbortError(error) ? "aborted" : "read-error", interrupted: true },
                });
            await this.writeRow(row);
            throw error;
        }

        const json = this.parseJson(text);
        const providerUsage = (json as { usage?: unknown } | undefined)?.usage ?? undefined;
        const usage = reportedUsage(providerUsage);
        const providerRequestId = this.requestIdOf(json);
        let described: Record<string, unknown> = {};
        if (opts.describe) {
            try {
                described = opts.describe(json) ?? {};
            } catch {
                described = {};
            }
        }
        const finishReason = (json as { choices?: Array<{ finish_reason?: unknown }> } | undefined)?.choices?.[0]?.finish_reason;
        const observed: ObservedMeta = {
            ...described,
            streaming: false,
            httpStatus: response.status,
            finishReason: finishReason ? String(finishReason) : undefined,
            reasoningTokens: reasoningTokensOf(providerUsage),
        };

        const row = pricing.kind === "image"
            ? this.priceImage(attempt, "succeeded", providerUsage, pricing.images, observed, providerRequestId, "completed")
            : this.priceTokens(attempt, {
                outcome: "succeeded",
                ending: "completed",
                reported: usage,
                providerUsage,
                fallback: pricing.usageFallback,
                outputText: String((json as { choices?: Array<{ message?: { content?: unknown } }> } | undefined)?.choices?.[0]?.message?.content ?? ""),
                meta: observed,
                providerRequestId,
            });
        await this.writeRow(row);
        return {
            attemptId: attempt.attemptId,
            status: response.status,
            ok: true,
            json,
            text,
            ...(usage ? { usage } : {}),
            ...(providerUsage !== undefined ? { providerUsage } : {}),
            outcome: "succeeded",
            priced: row,
        };
    }

    async callStream(
        ctx: ProviderCallContext,
        req: ProviderHttpRequest,
        sink: ProviderStreamSink,
        opts: StreamCallOptions = {},
    ): Promise<ProviderStreamResult> {
        const admission = await this.admit(ctx);
        const credit = await this.creditFor(ctx, admission, req, { kind: "chat", streaming: true, tokenPricePerM: opts.tokenPricePerM });
        try {
            return await this.callStreamAdmitted(ctx, credit ? { ...req, body: credit.body } : req, sink, opts, this.begin(ctx, admission, credit), credit);
        } finally {
            credit?.claim.release();
            if (credit?.own) await this.closeOwnAction(credit.action);
        }
    }

    private async callStreamAdmitted(
        ctx: ProviderCallContext,
        req: ProviderHttpRequest,
        sink: ProviderStreamSink,
        opts: StreamCallOptions,
        attempt: Attempt,
        credit: CreditLease | undefined,
    ): Promise<ProviderStreamResult> {
        await this.openMarker(attempt);

        // Aborted by the caller's signal or by the connect ceiling, whichever comes first.
        const controller = new AbortController();
        const onExternalAbort = () => controller.abort();
        if (req.signal?.aborted) controller.abort();
        req.signal?.addEventListener("abort", onExternalAbort);
        const connectTimer = opts.connectTimeoutMs !== undefined
            ? setTimeout(() => controller.abort(), opts.connectTimeoutMs)
            : undefined;

        try {
            let response;
            try {
                response = await this.deps.transport.send(this.transportRequest(ctx, req, controller.signal));
            } catch (error) {
                clearTimeout(connectTimer);
                if (isAbortError(error) || controller.signal.aborted) {
                    const row = this.unpricedRow(attempt, "interrupted", "unknown", { streaming: true, errorKind: "aborted" });
                    await this.writeRow(row);
                    return {
                        kind: "aborted-before-response",
                        attemptId: attempt.attemptId,
                        outcome: "interrupted",
                        priced: row,
                        content: "",
                        thinking: "",
                    };
                }
                await this.writeRow(this.unpricedRow(attempt, "failed", "none", { streaming: true, errorKind: "network" }));
                throw error;
            }
            clearTimeout(connectTimer);

            if (!response.ok || !response.body) {
                const errorBody = await response.text().catch(() => "");
                const row = this.unpricedRow(attempt, "failed", "none", {
                    streaming: true,
                    httpStatus: response.status,
                    errorKind: "http",
                });
                await this.writeRow(row);
                return {
                    kind: "http-error",
                    status: response.status,
                    errorBody,
                    attemptId: attempt.attemptId,
                    outcome: "failed",
                    priced: row,
                    content: "",
                    thinking: "",
                };
            }

            sink.opened?.();
            const budget = opts.budget ?? currentSpendBudget();
            // A prepaid account's stream is metered with its credit estimate (active for every priced
            // model, flat rate included); otherwise only a run's budget meters it, as before C2.
            const metered = credit?.estimate
                ? this.creditMeter(credit.estimate, credit.promptTokens)
                : budget ? this.meterFor(ctx, req, opts) : undefined;
            let tripped: "run-ceiling" | "credit" | undefined;
            const handlers = metered
                ? {
                    thinking: (chunk: string) => { metered.add(chunk); sink.thinking?.(chunk); },
                    answer: (chunk: string) => { metered.add(chunk); sink.answer?.(chunk); },
                }
                : { thinking: sink.thinking, answer: sink.answer };
            const creditCheck = credit?.estimate && metered ? this.creditStop(credit, metered, () => { tripped = "credit"; }) : undefined;
            const isStopped = metered && (budget || creditCheck)
                ? (): boolean | Promise<boolean> => {
                    if (opts.isStopped?.() === true) return true;
                    // The narrower limit wins: the run's ceiling, then the account's credit.
                    if (budget && metered.shouldStop(budget.remainingEur)) {
                        tripped = "run-ceiling";
                        return true;
                    }
                    return creditCheck ? creditCheck() : false;
                }
                : opts.isStopped;
            const read = await readChatCompletionStream(response.body, { handlers, isStopped });
            const stopped = read.ended === "stopped" || (read.ended === "done" && opts.isStopped?.() === true);
            const budgetStop = tripped && read.ended === "stopped" && opts.isStopped?.() !== true ? tripped : undefined;
            if (budgetStop && budget) {
                budget.exhausted = true;
                budget.exhaustedBy = budgetStop === "credit" ? "credit" : "ceiling";
            }
            const interrupted = stopped || read.ended === "error";
            const outcome: AttemptOutcome = interrupted ? "interrupted" : "succeeded";
            const row = this.priceTokens(attempt, {
                outcome,
                ending: read.ended === "error" ? "read-error" : stopped ? "stopped" : "completed",
                reported: read.usage,
                providerUsage: read.providerUsage,
                explicitCostUsd: read.costUsd,
                fallback: opts.usageFallback,
                outputText: read.content,
                providerRequestId: read.providerRequestId,
                meta: {
                    streaming: true,
                    httpStatus: response.status,
                    finishReason: read.finishReason ?? (interrupted ? "interrupted" : undefined),
                    reasoningTokens: read.reasoningTokens,
                    ...(interrupted ? { interrupted: true } : {}),
                    ...(read.ended === "error" ? { errorKind: "read-error" } : {}),
                    ...(budgetStop ? { stopReason: "budget" } : {}),
                    ...(budgetStop === "credit" ? { budgetLimit: "credit" } : {}),
                    ...(metered && !metered.active ? { meterInactive: metered.inactiveReason } : {}),
                },
            });
            await this.writeRow(row, budget);

            const base = {
                attemptId: attempt.attemptId,
                outcome,
                priced: row,
                content: read.content,
                thinking: read.thinking,
                ...(budgetStop ? { budgetStop } : {}),
                ...(read.finishReason ? { finishReason: read.finishReason } : {}),
                ...(read.usage ? { usage: read.usage } : {}),
                ...(read.providerUsage ? { providerUsage: read.providerUsage } : {}),
                ...(read.providerRequestId ? { providerRequestId: read.providerRequestId } : {}),
            };
            if (read.ended === "error") return { ...base, kind: "read-error", error: read.error };
            if (stopped) return { ...base, kind: "stopped" };
            return { ...base, kind: "completed" };
        } finally {
            clearTimeout(connectTimer);
            req.signal?.removeEventListener("abort", onExternalAbort);
        }
    }

    /** The live meter of a call that has a budget: the model's per-token price, and the prompt as estimated. */
    private meterFor(ctx: ProviderCallContext, req: ProviderHttpRequest, opts: StreamCallOptions): SpendMeter {
        let price = opts.tokenPricePerM;
        if (!price && ctx.provider === "siliconflow") {
            const table = getSiliconFlowPrice(ctx.model);
            if (table?.priceUnit === "per_m_tokens") price = { inputUsdPerM: table.input, outputUsdPerM: table.output };
        }
        return new SpendMeter({
            ...(price ? { price } : {}),
            promptTokens: estimatePromptTokens(req.body.messages),
            // The ledger's own pricing of a measured provider cost: FX, infra share, markup, fixed fee.
            toEur: (usd) => this.deps.price({
                userId: ctx.userId,
                projectId: ctx.projectId,
                resourceType: ctx.resourceType,
                providerCostUsd: usd,
                providerCostSource: "price-table",
            }).totalEur,
        });
    }

    /** A prepaid stream's meter: the credit estimate's figure, the ledger's own pricing (callPricing.ts). */
    private creditMeter(estimate: ChatPriceEstimate, promptTokens: number): SpendMeter {
        return new SpendMeter({
            promptTokens,
            toEur: () => 0,
            costEurOf: (prompt, output) => Number(estimate.costMicro(prompt, output)) / 100_000_000,
        });
    }

    /**
     * The credit check of a prepaid stream, before each read: while what **all** the action's calls in
     * flight are spending stays a margin below what the hold covers, go on; when it comes close, grow
     * the hold by a step and go on; stop only when the hold cannot grow (`tripped`). Concurrent
     * streams of one action compare their sum, so together they never spend beyond the credit
     * (review B2). A check that fails stops too (fail closed).
     */
    private creditStop(credit: CreditLease, meter: SpendMeter, tripped: () => void): () => boolean | Promise<boolean> {
        const holds = this.deps.credit!;
        const estimate = credit.estimate!;
        return () => {
            credit.claim.raise(estimate.costMicro(credit.promptTokens, meter.outputTokens));
            // One margin per call in flight: each may read one more chunk after this check.
            const margins = holds.marginMicro * BigInt(Math.max(1, credit.action.inFlightCount));
            if (credit.action.inFlightMicro + margins < credit.action.remainingMicro) return false;
            return credit.action.extend().then(
                (grown) => {
                    if (grown) return false;
                    tripped();
                    return true;
                },
                (error: unknown) => {
                    console.error("[ProviderGateway] credit hold could not grow; the stream is stopped", { actionId: credit.action.id, error: errorMessage(error) });
                    tripped();
                    return true;
                },
            );
        };
    }

    /**
     * The credit side of a prepaid attempt (C2, §10): the action it spends from, the pre-call check on
     * known cost and the `max_tokens` clamp. Nothing for an unlimited account (no read, no write) or
     * without holds installed. Refuses (one zero-cost rejected row, then `SpendRefusedError`) when the
     * credit cannot pay what is known of the call, when nothing prices it, or when the check fails.
     */
    private async creditFor(
        ctx: ProviderCallContext,
        admission: Admission & { admitted: true },
        req: ProviderHttpRequest,
        call: { kind: "chat"; streaming: boolean; tokenPricePerM?: TokenPricePerM } | { kind: "image"; images: number },
    ): Promise<CreditLease | undefined> {
        const holds = this.deps.credit;
        if (!admission.prepaid || !holds) return undefined;
        let opened: { action: CreditAction; own: boolean };
        try {
            opened = await this.openCreditAction(ctx, holds);
        } catch (error) {
            console.error("[ProviderGateway] credit action could not be opened; the call is refused", { userId: ctx.userId, error: errorMessage(error) });
            return this.refuse(ctx, "rejected_check_failed");
        }
        try {
            return await this.checkCredit(ctx, req, call, opened, holds);
        } catch (error) {
            if (opened.own) await this.closeOwnAction(opened.action);
            if (error instanceof SpendRefusedError) throw error;
            console.error("[ProviderGateway] credit check failed; the call is refused", { userId: ctx.userId, error: errorMessage(error) });
            return this.refuse(ctx, "rejected_check_failed");
        }
    }

    /** The action of the user action in progress for this account (opened at its first attempt), else one of its own. */
    private async openCreditAction(ctx: ProviderCallContext, holds: CreditHolds): Promise<{ action: CreditAction; own: boolean }> {
        const scope = currentCreditActionScope();
        if (!scope || scope.ended) {
            return { action: await holds.start({ accountId: ctx.userId, feature: `attempt:${ctx.resourceType}` }), own: true };
        }
        const existing = scope.opened.get(ctx.userId);
        if (existing) {
            const action = await existing.catch(() => undefined);
            if (action?.isOpen) return { action, own: false };
        }
        const opening = holds.start({
            accountId: ctx.userId,
            feature: scope.feature,
            // The entry point's id goes to the scope's first action; any later one gets its own.
            ...(scope.actionId && scope.opened.size === 0 ? { actionId: scope.actionId } : {}),
            ...(scope.ref ? { ref: scope.ref } : {}),
        });
        scope.opened.set(ctx.userId, opening);
        return { action: await opening, own: false };
    }

    private async checkCredit(
        ctx: ProviderCallContext,
        req: ProviderHttpRequest,
        call: { kind: "chat"; streaming: boolean; tokenPricePerM?: TokenPricePerM } | { kind: "image"; images: number },
        opened: { action: CreditAction; own: boolean },
        holds: CreditHolds,
    ): Promise<CreditLease> {
        const { action } = opened;
        const margin = holds.marginMicro;
        // Nothing could ever be held: the account has no credit. Something was: not enough for this.
        const shortOf = (): SpendRefusalReason => (action.heldMicro === 0n ? "rejected_balance" : "rejected_insufficient_credit");
        const priceInput = { userId: ctx.userId, projectId: ctx.projectId, resourceType: ctx.resourceType, provider: ctx.provider, model: ctx.model, price: this.deps.price };

        if (call.kind === "image") {
            const cost = estimateImageCall(priceInput, call.images);
            if (cost === null) return this.refuse(ctx, "rejected_not_priced");
            // The image's price is known: the hold covers it, beyond what the action's other calls in
            // flight are spending, before the request leaves.
            if (!(await action.cover(cost + margin))) return this.refuse(ctx, shortOf());
            return { ...opened, claim: action.claim(cost), promptTokens: 0, body: req.body };
        }

        const estimate = estimateChatCall({ ...priceInput, usageAccounting: this.deps.usageAccounting, ...(call.tokenPricePerM ? { tokenPricePerM: call.tokenPricePerM } : {}) });
        if (!estimate.priced) return this.refuse(ctx, "rejected_not_priced");
        const promptTokens = estimatePromptTokens(req.body.messages);
        const promptMicro = estimate.costMicro(promptTokens, 0);
        const requested = requestedMaxTokens(req.body);
        // What the request says wins; only a request silent on it takes the catalogue's fact.
        const reasoning = reasoningRequested(req.body) ?? estimate.reasoning === true;
        // A single answer cannot be stopped half-way, and a reasoning stream spends hidden tokens the
        // live meter never sees (review should-fix 5): both hold their whole clamped cost before the
        // request leaves, beyond what the action's other calls in flight spend.
        const upFront = !call.streaming || reasoning;
        let affordable: bigint;
        if (upFront) {
            await action.cover(estimate.costMicro(promptTokens, requested ?? UNCLAMPED_OUTPUT_TOKENS) + margin);
            affordable = action.uncommittedMicro - promptMicro - margin;
        } else {
            // Pre-call check on known cost: the prompt and the smallest useful answer must be held now;
            // the stream grows the hold as it goes, so the clamp reads what the action can reach.
            if (!(await action.cover(estimate.costMicro(promptTokens, minOutputTokens(reasoning, requested)) + margin))) {
                return this.refuse(ctx, shortOf());
            }
            affordable = (await action.reachableMicro()) - promptMicro - margin;
        }
        const clamp = clampOutputTokens({ requested, affordableMicro: affordable, outputMicroPerToken: estimate.outputMicroPerToken, reasoning });
        if (clamp.kind === "refused") return this.refuse(ctx, shortOf());
        let sent = clamp.kind === "clamped" ? clamp.maxTokens : requested;
        // A call held up front that names no `max_tokens` is sent with the figure its hold covers:
        // without it the provider's own default (often far larger) could spend past the hold
        // (review should-fix 6).
        if (sent === undefined && upFront && estimate.outputMicroPerToken > 0) sent = UNCLAMPED_OUTPUT_TOKENS;
        const claim = action.claim(upFront ? estimate.costMicro(promptTokens, sent ?? UNCLAMPED_OUTPUT_TOKENS) : promptMicro);
        if (sent === undefined || sent === requested) return { ...opened, claim, estimate, promptTokens, body: req.body };
        const key = req.body.max_tokens === undefined && req.body.max_completion_tokens !== undefined ? "max_completion_tokens" : "max_tokens";
        return {
            ...opened,
            claim,
            estimate,
            promptTokens,
            body: { ...req.body, [key]: sent },
            clamp: { requested: requested ?? null, sent },
        };
    }

    private async refuse(ctx: ProviderCallContext, reason: SpendRefusalReason): Promise<never> {
        await this.recordRejection(ctx, reason);
        throw new SpendRefusedError(reason);
    }

    private async closeOwnAction(action: CreditAction): Promise<void> {
        await action.close().catch((error: unknown) => {
            console.warn("[ProviderGateway] credit action not closed; the sweeper will release its hold", { actionId: action.id, error: errorMessage(error) });
        });
    }

    async recordRejection(ctx: ProviderCallContext, reason: string): Promise<void> {
        const attempt = this.begin(ctx, { admitted: true, prepaid: false });
        await this.writeRow(this.unpricedRow(attempt, "rejected", "none", { rejectionReason: reason }));
    }

    /**
     * The spend gate: admitted → whether the account is prepaid; refused → one zero-cost `rejected`
     * row, then `SpendRefusedError`. The provider is never contacted for a refused attempt.
     */
    private async admit(ctx: ProviderCallContext): Promise<Admission & { admitted: true }> {
        let admission: Admission;
        try {
            admission = await (this.deps.credit ? this.deps.spend.admit(ctx.userId, { holdsDecide: true }) : this.deps.spend.admit(ctx.userId));
        } catch (error) {
            console.error("[ProviderGateway] spend check failed; the call is refused", { userId: ctx.userId, error: errorMessage(error) });
            admission = { admitted: false, reason: "rejected_check_failed" };
        }
        if (admission.admitted) return admission;
        await this.recordRejection(ctx, admission.reason);
        throw new SpendRefusedError(admission.reason);
    }

    /** Replays the spooled rows through the sink; returns how many were written. */
    drainSpool(): Promise<number> {
        return this.deps.outbox.drain(this.deps.sink);
    }

    // ── attempt ───────────────────────────────────────────────────────────────

    private begin(ctx: ProviderCallContext, admission: Admission & { admitted: true }, credit?: CreditLease): Attempt {
        const attemptId = this.deps.newId();
        // `actionId` joins the attribution with slice A; read structurally until then.
        const attribution = currentCostAttribution() as { actionId?: string; kioskId?: string; actorUserId?: string } | undefined;
        return {
            attemptId,
            actionId: ctx.actionId ?? attribution?.actionId ?? attemptId,
            ctx,
            prepaid: admission.prepaid,
            ...(credit ? { creditActionId: credit.action.id } : {}),
            ...(credit?.clamp ? { creditMeta: { maxTokensClamped: credit.clamp } } : {}),
        };
    }

    private async openMarker(attempt: Attempt): Promise<void> {
        const { ctx } = attempt;
        const attribution = currentCostAttribution() as { kioskId?: string; actorUserId?: string } | undefined;
        const openedAt = this.deps.now();
        const marker: AttemptMarker = {
            attemptId: attempt.attemptId,
            openedAt,
            deadlineAt: new Date(openedAt.getTime() + ATTEMPT_MARKER_ORPHAN_AFTER_MS),
            ctx: {
                userId: ctx.userId,
                projectId: ctx.projectId,
                ...definedEntries({
                    actorUserId: ctx.actorUserId ?? attribution?.actorUserId,
                    kioskId: ctx.kioskId ?? attribution?.kioskId,
                    sourceRef: ctx.sourceRef,
                }),
                actionId: attempt.actionId,
                resourceType: ctx.resourceType,
                provider: ctx.provider,
                model: ctx.model,
            },
        };
        // Fail-open: a marker that cannot be written must not stop the user's call.
        try {
            if (await withDeadline(this.deps.outbox.open(marker), this.deps.ledgerDeadlineMs) === "timeout") {
                console.warn("[ProviderGateway] attempt marker not written in time", { attemptId: attempt.attemptId });
            }
        } catch (error) {
            console.warn("[ProviderGateway] attempt marker not written", { attemptId: attempt.attemptId, error: errorMessage(error) });
        }
    }

    private transportRequest(ctx: ProviderCallContext, req: ProviderHttpRequest, signal: AbortSignal | undefined) {
        return { endpoint: req.endpoint, headers: req.headers, body: JSON.stringify(this.requestBody(ctx, req.body)), signal };
    }

    /** With the flag on, OpenRouter is asked to report usage and cost (SiliconFlow is left as is). */
    private requestBody(ctx: ProviderCallContext, body: Record<string, unknown>): Record<string, unknown> {
        if (!this.deps.usageAccounting || ctx.provider !== "openrouter") return body;
        const existing = body.usage && typeof body.usage === "object" ? body.usage as Record<string, unknown> : {};
        return { ...body, usage: { ...existing, include: true } };
    }

    private parseJson(text: string): unknown {
        if (!text) return undefined;
        try {
            return JSON.parse(text);
        } catch {
            return undefined;
        }
    }

    private requestIdOf(json: unknown): string | undefined {
        const id = (json as { id?: unknown } | undefined)?.id;
        return typeof id === "string" && id ? id : undefined;
    }

    // ── pricing ───────────────────────────────────────────────────────────────

    private input(
        attempt: Attempt,
        outcome: AttemptOutcome,
        observed: ObservedMeta,
        cost: Pick<RecordCostInput, "providerCostUsd" | "providerCostSource" | "units" | "forcedBasis">,
        providerRequestId?: string,
        charge = false,
    ): UsageAttemptInput {
        const { ctx } = attempt;
        return {
            userId: ctx.userId,
            projectId: ctx.projectId,
            ...(ctx.actorUserId ? { actorUserId: ctx.actorUserId } : {}),
            ...(ctx.kioskId ? { kioskId: ctx.kioskId } : {}),
            resourceType: ctx.resourceType,
            resourceSubtype: ctx.resourceSubtype ?? ctx.model,
            ...cost,
            ...(ctx.sourceRef ? { sourceRef: ctx.sourceRef } : {}),
            meta: {
                provider: ctx.provider,
                model: ctx.model,
                ...ctx.meta,
                ...(ctx.retryOf ? { retryOf: ctx.retryOf } : {}),
                ...(attempt.creditActionId ? { creditActionId: attempt.creditActionId } : {}),
                ...attempt.creditMeta,
                ...definedEntries(observed),
            },
            attemptId: attempt.attemptId,
            outcome,
            actionId: attempt.actionId,
            ...(attempt.creditActionId ? { creditActionId: attempt.creditActionId } : {}),
            ...(providerRequestId ? { providerRequestId } : {}),
            occurredAt: this.deps.now(),
            charge,
        };
    }

    /** Priced by the cost service, unchanged; a forced basis prices every amount at zero. */
    private row(input: UsageAttemptInput): PricedAttempt {
        return { ...this.deps.price(input), input };
    }

    private unpricedRow(attempt: Attempt, outcome: AttemptOutcome, basis: "none" | "unknown", observed: ObservedMeta, providerRequestId?: string): PricedAttempt {
        return this.row(this.input(attempt, outcome, observed, { forcedBasis: basis }, providerRequestId));
    }

    private priceTokens(attempt: Attempt, args: {
        outcome: AttemptOutcome;
        ending: AttemptEnding;
        reported?: LlmTokenUsage;
        providerUsage?: unknown;
        explicitCostUsd?: number;
        fallback?: UsageFallback;
        outputText: string;
        meta: ObservedMeta;
        providerRequestId?: string;
    }): PricedAttempt {
        const usage = this.effectiveUsage(args.reported, args.fallback, args.outputText);
        const cost = readProviderCost({
            provider: attempt.ctx.provider,
            modelId: attempt.ctx.model,
            providerUsage: args.providerUsage,
            usage,
            explicitCostUsd: args.explicitCostUsd,
        });
        // Nothing priced and nothing consumed: "none" when the provider said zero, "unknown" when it
        // said nothing. A price-table figure computed from zero tokens prices nothing either; a
        // cost the provider itself reported (even 0) is its claim and stands.
        const unpriced = usage.totalTokens <= 0 && (!cost || cost.source === "price-table");
        return this.row(this.input(attempt, args.outcome, args.meta, {
            ...this.costFields(cost),
            units: { promptTokens: usage.promptTokens, completionTokens: usage.completionTokens, totalTokens: usage.totalTokens },
            ...(unpriced ? { forcedBasis: args.reported ? "none" as const : "unknown" as const } : {}),
        }, args.providerRequestId, this.charge(attempt, args.ending, "chat", unpriced)));
    }

    private priceImage(
        attempt: Attempt,
        outcome: AttemptOutcome,
        providerUsage: unknown,
        images: number,
        observed: ObservedMeta,
        providerRequestId: string | undefined,
        ending: AttemptEnding,
    ): PricedAttempt {
        // The provider's own figure when it reports one, else the per-image price table.
        let cost: ProviderCost | undefined = readProviderCost({
            provider: "",
            modelId: attempt.ctx.model,
            providerUsage,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        });
        if (!cost) {
            const price = getSiliconFlowPrice(attempt.ctx.model);
            if (price?.priceUnit === "per_image") cost = { usd: price.input * images, source: "price-table" };
        }
        const unpriced = !cost && images <= 0;
        return this.row(this.input(attempt, outcome, observed, {
            ...this.costFields(cost),
            units: { imageCount: images },
            ...(unpriced ? { forcedBasis: "none" as const } : {}),
        }, providerRequestId, this.charge(attempt, ending, "image", unpriced)));
    }

    /** Whether the row consumes prepaid credit, as far as the attempt knows (re-checked at write). */
    private charge(attempt: Attempt, ending: AttemptEnding, pricing: AttemptPricing, unpriced: boolean): boolean {
        return chargeOf({ prepaid: attempt.prepaid, ending, pricing, unpriced });
    }

    private costFields(cost: ProviderCost | undefined): Pick<RecordCostInput, "providerCostUsd" | "providerCostSource"> {
        return cost ? { providerCostUsd: cost.usd, providerCostSource: cost.source } : {};
    }

    private effectiveUsage(reported: LlmTokenUsage | undefined, fallback: UsageFallback | undefined, outputText: string): LlmTokenUsage {
        if (reported && reported.totalTokens > 0) return reported;
        if (fallback?.kind === "estimate") {
            return resolveUsageWithFallback({ usage: reported, messages: fallback.messages, outputText: fallback.outputText ?? outputText });
        }
        return reported ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    }

    // ── ledger write ──────────────────────────────────────────────────────────

    /**
     * A row is charged only while the account is prepaid: admitted as prepaid and still prepaid now.
     * Consumption made while the account was unlimited is never deducted, whatever the mode becomes.
     * A mode that cannot be read now keeps what the admission said.
     */
    private async confirmCharge(row: PricedAttempt): Promise<PricedAttempt> {
        if (row.input.charge !== true) return row;
        let prepaidNow = true;
        try {
            prepaidNow = await this.deps.spend.isPrepaidNow(row.input.userId);
        } catch (error) {
            console.warn("[ProviderGateway] spend mode unreadable at write; keeping the admission's", { attemptId: row.input.attemptId, error: errorMessage(error) });
        }
        return prepaidNow ? row : { ...row, input: { ...row.input, charge: false } };
    }

    /**
     * The row is stored, or spooled, before the caller goes on. A sink that fails or is slower than
     * the deadline does not fail the user's call: the row goes to the spool (a late first write and
     * the replay collapse into one row, the sink being idempotent on attemptId). Only a row stored
     * or spooled settles its marker; otherwise the reconciler will find it.
     */
    private async writeRow(proposed: PricedAttempt, budget: SpendBudget | undefined = currentSpendBudget()): Promise<void> {
        const row = await this.confirmCharge(proposed);
        // What the attempt cost comes off the budget of the work it belongs to, stored or not.
        if (budget && Number.isFinite(row.totalEur)) budget.remainingEur -= row.totalEur;
        let safe = false;
        try {
            safe = await withDeadline(this.deps.sink.write(row), this.deps.ledgerDeadlineMs) === "done";
            if (!safe) console.warn("[ProviderGateway] ledger write past its deadline, spooled", { attemptId: row.input.attemptId });
        } catch (error) {
            console.error("[ProviderGateway] ledger write failed, spooled", { attemptId: row.input.attemptId, error: errorMessage(error) });
        }
        if (!safe) {
            try {
                await this.deps.outbox.spool(row);
                safe = true;
            } catch (error) {
                console.error("[ProviderGateway] spool write failed; the marker stays for the reconciler", {
                    attemptId: row.input.attemptId,
                    totalEur: row.totalEur,
                    error: errorMessage(error),
                });
            }
        }
        if (!safe) return;
        try {
            await withDeadline(this.deps.outbox.settle(row.input.attemptId), this.deps.ledgerDeadlineMs);
        } catch (error) {
            console.warn("[ProviderGateway] attempt marker not settled", { attemptId: row.input.attemptId, error: errorMessage(error) });
        }
    }
}

function builtInDeps(): ProviderGatewayDeps {
    return {
        transport: fetchProviderTransport,
        // In production composeProviderGateway installs the durable outbox (Mongo markers + JSONL spool).
        sink: costLedgerUsageSink(),
        outbox: new MemoryUsageOutbox(),
        newId: () => randomUUID(),
        now: () => new Date(),
        ledgerDeadlineMs: 3000,
        usageAccounting: env.providerUsageAccounting,
        price: (input) => CostTransactionService.instance.price(input),
        spend: {
            admit: (accountId, options) => spendControl().gate.admit(accountId, options),
            isPrepaidNow: async (accountId) => (await spendControl().modes.effective(accountId)) === "prepaid",
        },
        // The prepaid holds (C2) are installed by composeProviderGateway (API and worker).
    };
}

let instance: ProviderGatewayService | null = null;

/** The process's gateway (built on first use, like `CostTransactionService.instance`). */
export function providerGateway(): ProviderGatewayService {
    if (!instance) instance = new ProviderGatewayService({ ...builtInDeps(), ...providerGatewayDefaults() });
    return instance;
}

/** Rebuilds the process's gateway with `deps` over the defaults; the composition root and tests call it. */
export function configureProviderGateway(deps: Partial<ProviderGatewayDeps> = {}): ProviderGatewayService {
    instance = new ProviderGatewayService({ ...builtInDeps(), ...providerGatewayDefaults(), ...deps });
    return instance;
}
