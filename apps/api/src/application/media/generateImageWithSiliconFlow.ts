import { env } from "../../config";
import { getSiliconFlowPrice } from "../llm/siliconflowPricing";
import { ResourceType, type CostSourceRef } from "../../domain/entities/CostTransaction";
import { providerGateway, type PricedAttempt } from "../billing/ProviderGateway";
import { fetchGeneratedImageBytes } from "./fetchGeneratedImageBytes";

export interface ImageProviderTokenUsage {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
}

/** Who pays for a generated image and what its ledger row is attributed to. */
export interface ImageLedgerContext {
    userId: string;
    projectId: string;
    sourceRef: CostSourceRef;
    /** Extra `meta` for the row (the caller's targetMode). */
    meta?: Record<string, unknown>;
}

export interface SiliconFlowImageGenerationResult {
    provider: "siliconflow";
    model: string;
    imageSize: string;
    numInferenceSteps: number;
    requestedAt: Date;
    completedAt: Date;
    latencyMs: number;
    providerRequestId?: string;
    revisedPrompt?: string;
    finishReason?: string;
    sourceUrl?: string;
    outputMimeType: string;
    width?: number;
    height?: number;
    providerCostUsd?: number;
    tokenUsage?: ImageProviderTokenUsage;
    providerResponse?: Record<string, unknown>;
    /** The attempt's ledger row, written before the image bytes were downloaded. */
    priced: PricedAttempt;
    buffer: Buffer;
}

function parseTokenUsage(value: unknown): ImageProviderTokenUsage | undefined {
    if (!value || typeof value !== "object") return undefined;
    const usage = value as Record<string, unknown>;
    const promptTokens = typeof usage["prompt_tokens"] === "number" ? usage["prompt_tokens"] : undefined;
    const completionTokens = typeof usage["completion_tokens"] === "number" ? usage["completion_tokens"] : undefined;
    const totalTokens = typeof usage["total_tokens"] === "number"
        ? usage["total_tokens"]
        : ((promptTokens ?? 0) + (completionTokens ?? 0)) || undefined;

    if (promptTokens === undefined && completionTokens === undefined && totalTokens === undefined) {
        return undefined;
    }

    return { promptTokens, completionTokens, totalTokens };
}

/**
 * Strips the provider's response down to fields safe to keep around — most importantly, never the
 * `b64_json` image payload. This shape is reused verbatim as the prompt-execution journal's
 * `rawResponse` (see GenerateProjectImage), so it doubles as the guarantee that image bytes never
 * land in the journal: the journal is a record of what prompt produced an asset, not a second copy
 * of the asset, which already has its own storage. Where a base64 payload existed, a short marker
 * says so instead of silently dropping the field.
 */
function sanitizeProviderResponse(body: unknown): Record<string, unknown> | undefined {
    if (!body || typeof body !== "object") return undefined;
    const source = body as Record<string, unknown>;
    const data = Array.isArray(source["data"])
        ? (source["data"] as Array<Record<string, unknown>>).map((item) => ({
            url: typeof item?.["url"] === "string" ? item["url"] : undefined,
            image: typeof item?.["b64_json"] === "string" && item["b64_json"]
                ? "[base64 image payload omitted — asset bytes live in project asset storage]"
                : undefined,
            revised_prompt: typeof item?.["revised_prompt"] === "string" ? item["revised_prompt"] : undefined,
            width: typeof item?.["width"] === "number" ? item["width"] : undefined,
            height: typeof item?.["height"] === "number" ? item["height"] : undefined,
        }))
        : undefined;

    return {
        created: source["created"],
        data,
        usage: source["usage"],
    };
}

/**
 * The exact URL the image-generation call is dispatched to. Exported so callers that need to
 * journal a pending prompt-execution row BEFORE this function is invoked (the row must exist
 * before the fetch is dispatched, not after) can record the same endpoint this function actually
 * calls, instead of duplicating the URL-construction logic.
 */
export function resolveSiliconFlowImageEndpoint(): string {
    return `${env.SILICONFLOW_BASE_URL.replace(/\/$/, "")}/images/generations`;
}

function parseImageSize(imageSize: string): { width?: number; height?: number } {
    const match = imageSize.match(/^(\d+)x(\d+)$/);
    if (!match) return {};
    return { width: Number(match[1]), height: Number(match[2]) };
}

export async function generateImageWithSiliconFlow(input: {
    prompt: string;
    model?: string;
    imageSize?: string;
    numInferenceSteps?: number;
}, ledger: ImageLedgerContext): Promise<SiliconFlowImageGenerationResult> {
    if (!env.SILICONFLOW_API_KEY?.trim()) {
        throw Object.assign(new Error("SiliconFlow API key not configured"), { statusCode: 503 });
    }

    const model = input.model?.trim() || env.SILICONFLOW_IMAGE_MODEL;
    const imageSize = input.imageSize?.trim() || env.SILICONFLOW_IMAGE_SIZE;
    const numInferenceSteps = input.numInferenceSteps ?? env.SILICONFLOW_IMAGE_STEPS;
    const requestedAt = new Date();
    const t0 = Date.now();

    // One request for one image: the gateway prices it and writes its row, whatever its end, before
    // the image bytes (if the response names a URL rather than carrying them) are downloaded.
    const call = await providerGateway().callJson({
        userId: ledger.userId,
        projectId: ledger.projectId,
        resourceType: ResourceType.IMAGE_GEN,
        resourceSubtype: model,
        provider: "siliconflow",
        model,
        sourceRef: ledger.sourceRef,
        meta: { ...ledger.meta, imageSize },
    }, {
        endpoint: resolveSiliconFlowImageEndpoint(),
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.SILICONFLOW_API_KEY.trim()}`,
        },
        body: {
            model,
            prompt: input.prompt,
            n: 1,
            image_size: imageSize,
            num_inference_steps: numInferenceSteps,
        },
    }, { pricing: { kind: "image", images: 1 } });

    const completedAt = new Date();
    const latencyMs = Date.now() - t0;
    const body = (call.json && typeof call.json === "object" ? call.json : {}) as Record<string, unknown>;

    if (!call.ok) {
        throw Object.assign(new Error(`SiliconFlow image generation failed (${call.status})`), {
            statusCode: call.status,
            details: body,
        });
    }

    const first = Array.isArray(body["data"])
        ? (body["data"] as Array<Record<string, unknown>>)[0]
        : undefined;

    let buffer: Buffer | null = null;
    let outputMimeType = "image/png";
    let sourceUrl: string | undefined;

    if (typeof first?.["b64_json"] === "string" && first["b64_json"]) {
        buffer = Buffer.from(String(first["b64_json"]), "base64");
    } else if (typeof first?.["url"] === "string" && first["url"]) {
        sourceUrl = String(first["url"]);
        const downloaded = await fetchGeneratedImageBytes(sourceUrl);
        outputMimeType = downloaded.outputMimeType;
        buffer = downloaded.buffer;
    }

    if (!buffer) {
        throw Object.assign(new Error("SiliconFlow returned no usable image payload"), { statusCode: 502, details: body });
    }

    const usage = parseTokenUsage(body["usage"]);
    const price = getSiliconFlowPrice(model);
    const providerCostUsd = price?.priceUnit === "per_image" ? price.input : undefined;
    const size = parseImageSize(imageSize);

    return {
        provider: "siliconflow",
        model,
        imageSize,
        numInferenceSteps,
        requestedAt,
        completedAt,
        latencyMs,
        providerRequestId: typeof body["id"] === "string" ? body["id"] : undefined,
        revisedPrompt: typeof first?.["revised_prompt"] === "string" ? String(first["revised_prompt"]) : undefined,
        finishReason: "completed",
        sourceUrl,
        outputMimeType,
        width: typeof first?.["width"] === "number" ? Number(first["width"]) : size.width,
        height: typeof first?.["height"] === "number" ? Number(first["height"]) : size.height,
        providerCostUsd,
        tokenUsage: usage,
        providerResponse: sanitizeProviderResponse(body),
        priced: call.priced,
        buffer,
    };
}
