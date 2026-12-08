import { describe, expect, it } from "vitest";
import { buildChatCompletionRequestBody } from "../chatRequestAdapter";

describe("buildChatCompletionRequestBody", () => {
    const baseInput = {
        provider: "siliconflow",
        model: "Qwen/Qwen3-8B",
        messages: [{ role: "user", content: "hello" }],
        maxTokens: 256,
        temperature: 0.4,
    };

    it("adds SiliconFlow thinking controls with the provider-native fields", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            thinkingBudget: 2048,
        });

        expect(body).toMatchObject({
            model: "Qwen/Qwen3-8B",
            max_tokens: 256,
            enable_thinking: true,
            thinking_budget: 2048,
        });
        expect(body).not.toHaveProperty("thinking");
    });

    it("sends an explicit disable, because silence lets a hybrid model reason by default", () => {
        // The section fan-out needs reasoning off for the calls that only execute a decided plan;
        // omitting the field would leave the model's own default in charge, and for a hybrid model
        // that default spends the section's budget thinking before it emits any HTML.
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            enableThinking: false,
        });

        expect(body).toMatchObject({ enable_thinking: false });
        expect(body).not.toHaveProperty("thinking_budget");
    });

    it("says nothing about thinking when the caller expressed no preference", () => {
        const body = buildChatCompletionRequestBody(baseInput);

        expect(body).not.toHaveProperty("enable_thinking");
        expect(body).not.toHaveProperty("thinking_budget");
    });

    it("admits the GLM 5.x text models, whose absence made run f51ee098 uncontrollable", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            model: "zai-org/GLM-5.3",
            enableThinking: false,
        });

        expect(body).toMatchObject({ enable_thinking: false });
    });

    it("stays silent for a model the provider does not accept the field for", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            model: "Qwen/Qwen2.5-72B-Instruct",
            enableThinking: false,
        });

        expect(body).not.toHaveProperty("enable_thinking");
    });

    it("does not emit unsupported custom thinking payloads for OpenRouter", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            provider: "openrouter",
            model: "openai/gpt-4o-mini",
            thinkingBudget: 2048,
        });

        expect(body).toMatchObject({
            model: "openai/gpt-4o-mini",
            max_tokens: 256,
        });
        expect(body).not.toHaveProperty("thinking");
        expect(body).not.toHaveProperty("thinking_budget");
    });

    it("omits SiliconFlow thinking fields for models that do not support them", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            model: "Qwen/Qwen3-VL-32B-Instruct",
            thinkingBudget: 2048,
        });

        expect(body).toMatchObject({
            model: "Qwen/Qwen3-VL-32B-Instruct",
            max_tokens: 256,
        });
        expect(body).not.toHaveProperty("enable_thinking");
        expect(body).not.toHaveProperty("thinking_budget");
    });

    it("does not infer thinking support from the model name suffix alone", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            model: "Qwen/Qwen3-VL-32B-Thinking",
            thinkingBudget: 2048,
        });

        expect(body).toMatchObject({
            model: "Qwen/Qwen3-VL-32B-Thinking",
            max_tokens: 256,
        });
        expect(body).not.toHaveProperty("enable_thinking");
        expect(body).not.toHaveProperty("thinking_budget");
    });

    it("uses strict JSON schema for OpenRouter models that advertise structured outputs", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            provider: "openrouter",
            model: "openai/gpt-4o-mini",
            structuredOutputMode: "artifact",
            supportedParameters: ["structured_outputs"],
        });

        expect(body).toMatchObject({
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "andy_artifact_response",
                    strict: true,
                },
            },
            provider: { require_parameters: true },
        });

        const responseFormat = body.response_format as {
            json_schema: { schema: { properties: Record<string, any> } };
        };
        const serviceSchema = responseFormat.json_schema.schema.properties.serviceManifest.anyOf[0];
        const formsSchema = serviceSchema.properties.forms.anyOf[0];
        const fieldSchema = formsSchema.items.properties.steps.items.properties.fields.items;
        expect(formsSchema.maxItems).toBe(5);
        expect(fieldSchema.additionalProperties).toBe(false);
        expect(fieldSchema.required).toContain("dataCategory");
        expect(fieldSchema.properties.type.enum).toContain("email");
        // v2: data collections, every object closed and every property required (strict providers).
        expect(serviceSchema.properties.version.enum).toEqual(["service-manifest-v1", "service-manifest-v2"]);
        expect(serviceSchema.required).toEqual(["version", "forms", "collections"]);
        const collectionSchema = serviceSchema.properties.collections.anyOf[0].items;
        expect(collectionSchema.additionalProperties).toBe(false);
        expect(collectionSchema.properties.seed.items.properties.values.items.additionalProperties).toBe(false);
    });

    it("falls back to JSON mode for OpenRouter models that only advertise response_format", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            provider: "openrouter",
            model: "some/model",
            structuredOutputMode: "artifact",
            supportedParameters: ["response_format"],
        });

        expect(body).toMatchObject({
            response_format: { type: "json_object" },
            provider: { require_parameters: true },
        });
    });

    it("keeps unsupported OpenRouter models selectable without forcing response_format", () => {
        const body = buildChatCompletionRequestBody({
            ...baseInput,
            provider: "openrouter",
            model: "legacy/model",
            structuredOutputMode: "artifact",
        });

        expect(body).not.toHaveProperty("response_format");
        expect(body).not.toHaveProperty("provider");
    });

    it("uses SiliconFlow JSON mode conservatively for compatible artifact models", () => {
        const compatible = buildChatCompletionRequestBody({
            ...baseInput,
            model: "MiniMaxAI/MiniMax-M2.5",
            structuredOutputMode: "artifact",
        });
        const excluded = buildChatCompletionRequestBody({
            ...baseInput,
            model: "deepseek-ai/DeepSeek-V3.2",
            structuredOutputMode: "artifact",
        });

        expect(compatible).toMatchObject({ response_format: { type: "json_object" } });
        expect(excluded).not.toHaveProperty("response_format");
    });
});

describe("buildChatCompletionRequestBody — reasoning effort", () => {
    const input = { model: "google/gemini-3.8-flash", messages: [{ role: "user" as const, content: "hi" }], maxTokens: 100, temperature: 0.5 };

    it("sends OpenRouter's reasoning.effort only when asked", () => {
        expect(buildChatCompletionRequestBody({ ...input, provider: "openrouter", reasoningEffort: "low" })).toMatchObject({ reasoning: { effort: "low" } });
        expect(buildChatCompletionRequestBody({ ...input, provider: "openrouter" })).not.toHaveProperty("reasoning");
    });

    it("never sends it to another provider", () => {
        expect(buildChatCompletionRequestBody({ ...input, provider: "siliconflow", reasoningEffort: "low" })).not.toHaveProperty("reasoning");
    });
});
