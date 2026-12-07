import { SERVICE_MANIFEST_JSON_SCHEMA } from "@andy-code-cat/contracts";

type ChatCompletionMessage = {
    role: string;
    content: string | Array<unknown>;
};

type StructuredOutputMode = "artifact";

const ARTIFACT_RESPONSE_SCHEMA = {
    type: "object",
    properties: {
        chat: {
            type: "object",
            properties: {
                summary: { type: "string" },
                bullets: { type: "array", items: { type: "string" } },
                nextActions: { type: "array", items: { type: "string" } },
            },
            required: ["summary", "bullets", "nextActions"],
            additionalProperties: false,
        },
        artifacts: {
            type: "object",
            properties: {
                html: { type: "string" },
                css: { type: "string" },
                js: { type: "string" },
            },
            required: ["html", "css", "js"],
            additionalProperties: false,
        },
        mediaManifest: {
            anyOf: [
                {
                    type: "object",
                    properties: {
                        version: { type: "string", enum: ["media-manifest-v1"] },
                        requests: {
                            type: "array",
                            items: {
                                type: "object",
                                properties: {
                                    key: { type: "string" },
                                    kind: { type: "string", enum: ["image", "background", "logo", "icon", "avatar", "decorative"] },
                                    role: { type: "string", enum: ["hero", "section", "card", "gallery", "testimonial", "avatar", "background", "logo", "icon", "decorative"] },
                                    sourceStrategy: { type: "string", enum: ["auto", "stock", "image_generation", "project_asset", "user_library"] },
                                    semanticQuery: { type: "string" },
                                    generationPrompt: { type: ["string", "null"] },
                                    alt: { type: "string" },
                                    width: { type: ["integer", "null"] },
                                    height: { type: ["integer", "null"] },
                                    aspectRatio: { type: ["number", "null"] },
                                    priority: { type: "integer" },
                                    constraints: {
                                        anyOf: [
                                            {
                                                type: "object",
                                                properties: {
                                                    noText: { type: ["boolean", "null"] },
                                                    noLogo: { type: ["boolean", "null"] },
                                                    safeCrop: { type: ["boolean", "null"] },
                                                    styleTags: { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] },
                                                    paletteHints: { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] },
                                                    avoid: { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] },
                                                },
                                                required: ["noText", "noLogo", "safeCrop", "styleTags", "paletteHints", "avoid"],
                                                additionalProperties: false,
                                            },
                                            { type: "null" },
                                        ],
                                    },
                                    context: {
                                        anyOf: [
                                            {
                                                type: "object",
                                                properties: {
                                                    pageSection: { type: ["string", "null"] },
                                                    nearbyHeading: { type: ["string", "null"] },
                                                    nearbyText: { type: ["string", "null"] },
                                                    brandTone: { type: ["string", "null"] },
                                                },
                                                required: ["pageSection", "nearbyHeading", "nearbyText", "brandTone"],
                                                additionalProperties: false,
                                            },
                                            { type: "null" },
                                        ],
                                    },
                                },
                                required: [
                                    "key", "kind", "role", "sourceStrategy", "semanticQuery",
                                    "generationPrompt", "alt", "width", "height", "aspectRatio",
                                    "priority", "constraints", "context",
                                ],
                                additionalProperties: false,
                            },
                        },
                    },
                    required: ["version", "requests"],
                    additionalProperties: false,
                },
                { type: "null" },
            ],
        },
        serviceManifest: {
            anyOf: [
                SERVICE_MANIFEST_JSON_SCHEMA,
                { type: "null" },
            ],
        },
        focusPatch: {
            anyOf: [
                {
                    type: "object",
                    properties: {
                        targetType: { type: "string", enum: ["html", "css", "js"] },
                        anchor: { type: ["string", "null"] },
                        replacement: { type: "string" },
                    },
                    required: ["targetType", "anchor", "replacement"],
                    additionalProperties: false,
                },
                { type: "null" },
            ],
        },
    },
    required: ["chat", "artifacts", "mediaManifest", "serviceManifest", "focusPatch"],
    additionalProperties: false,
};

function supportsSiliconFlowThinking(model: string) {
    return [
        /^Qwen\/Qwen3-(8B|14B|32B)(?:$|-)/i,
        /^Qwen\/Qwen3-30B-A3B(?:$|-)/i,
        /^Qwen\/Qwen3-235B-A22B(?:$|-)/i,
        /^tencent\/Hunyuan-A13B-Instruct$/i,
        /^zai-org\/GLM-5V-Turbo$/i,
        /^zai-org\/GLM-4\.6V$/i,
        /^zai-org\/GLM-4\.5V$/i,
        // The GLM 5.x text models are hybrid-reasoning too, and were missing here: run f51ee098
        // (zai-org/GLM-5.3) spent 10m29s and stopped at exactly 32,768 completion tokens with no
        // way for us to say anything about its thinking, because this list did not admit it.
        /^zai-org\/GLM-5(?:\.\d+)?$/i,
        /^MiniMaxAI\/MiniMax-M\d(?:\.\d+)?$/i,
        /^deepseek-ai\/DeepSeek-V3\.1$/i,
        /^deepseek-ai\/DeepSeek-V3\.1-Terminus$/i,
        /^deepseek-ai\/DeepSeek-V3\.2-Exp$/i,
        /^deepseek-ai\/DeepSeek-V3\.2$/i,
        /^deepseek-ai\/DeepSeek-V4(?:$|[.-])/i,
    ].some((pattern) => pattern.test(model));
}

function supportsSiliconFlowJsonObject(model: string) {
    return !/^deepseek-ai\/DeepSeek-(?:R1|V3)(?:$|[.-])/i.test(model);
}

function resolveStructuredOutputFields(input: {
    provider: string;
    model: string;
    mode?: StructuredOutputMode;
    supportedParameters?: string[];
}) {
    if (!input.mode) return {};

    const supported = new Set(input.supportedParameters ?? []);
    if (input.provider === "openrouter") {
        if (supported.has("structured_outputs")) {
            return {
                response_format: {
                    type: "json_schema",
                    json_schema: {
                        name: "andy_artifact_response",
                        strict: true,
                        schema: ARTIFACT_RESPONSE_SCHEMA,
                    },
                },
                provider: { require_parameters: true },
            };
        }
        if (supported.has("response_format")) {
            return {
                response_format: { type: "json_object" },
                provider: { require_parameters: true },
            };
        }
        return {};
    }

    if (input.provider === "siliconflow" && supportsSiliconFlowJsonObject(input.model)) {
        return { response_format: { type: "json_object" } };
    }

    return {};
}

export function buildChatCompletionRequestBody(input: {
    provider: string;
    model: string;
    messages: ChatCompletionMessage[];
    maxTokens: number;
    temperature: number;
    stream?: boolean;
    thinkingBudget?: number;
    /**
     * Explicitly turns the model's reasoning on or off, where the provider supports it.
     *
     * Distinct from `thinkingBudget`, which can only ever enable thinking: leaving both unset means
     * we say nothing and the model's own default applies — which for a hybrid-reasoning model is
     * generally "reason", spent from the same completion budget as the answer. The section fan-out
     * needs the opposite (docs/specs/PARALLEL_SECTION_GENERATION_SPEC.md §6): reasoning on for the
     * one call that decides the structure, off for the calls that merely execute it.
     */
    enableThinking?: boolean;
    /**
     * How much a reasoning model may think, where the provider takes it (OpenRouter's unified
     * `reasoning.effort`; ignored elsewhere). Opt-in per call: unset, nothing is sent. "low" rather
     * than disabling, which models with mandatory reasoning refuse with a 400.
     */
    reasoningEffort?: "minimal" | "low" | "medium" | "high";
    structuredOutputMode?: StructuredOutputMode;
    supportedParameters?: string[];
}) {
    const body: Record<string, unknown> = {
        model: input.model,
        messages: input.messages,
        max_tokens: input.maxTokens,
        temperature: input.temperature,
        ...(input.stream ? { stream: true } : {}),
        ...resolveStructuredOutputFields({
            provider: input.provider,
            model: input.model,
            mode: input.structuredOutputMode,
            supportedParameters: input.supportedParameters,
        }),
    };

    if (input.reasoningEffort && input.provider === "openrouter") {
        body.reasoning = { effort: input.reasoningEffort };
    }

    const providerHonoursThinking =
        input.provider === "siliconflow" && supportsSiliconFlowThinking(input.model);

    if (!providerHonoursThinking) {
        return body;
    }

    // An explicit `false` must reach the provider on its own: without it the model's default wins,
    // and a hybrid model's default is to reason.
    if (input.enableThinking === false) {
        return { ...body, enable_thinking: false };
    }

    if (input.thinkingBudget != null) {
        return {
            ...body,
            enable_thinking: true,
            thinking_budget: input.thinkingBudget,
        };
    }

    if (input.enableThinking === true) {
        return { ...body, enable_thinking: true };
    }

    return body;
}
