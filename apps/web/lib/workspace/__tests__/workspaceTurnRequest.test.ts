import { describe, expect, it } from "vitest";
import type { LlmProviderCatalogDto, MessageDto } from "@/lib/api";
import { buildTurnHistory, buildWorkspaceTurnRequest, defaultChatModel, FALLBACK_CHAT_DEFAULTS } from "../workspaceTurnRequest";

const message = (role: MessageDto["role"], content: string, metadata?: MessageDto["metadata"]): MessageDto =>
    ({ id: `${role}-${content.slice(0, 8)}`, role, content, metadata, timestamp: "2026-12-07T00:00:00.000Z" }) as unknown as MessageDto;

describe("buildTurnHistory (the workspace's recent memory, unchanged by the move)", () => {
    it("keeps the last 8 user and assistant messages, 6 for a focused edit", () => {
        const messages = Array.from({ length: 12 }, (_, i) => message(i % 2 ? "assistant" : "user", `m${i}`));
        expect(buildTurnHistory(messages, FALLBACK_CHAT_DEFAULTS).map((m) => m.content)).toEqual(["m4", "m5", "m6", "m7", "m8", "m9", "m10", "m11"]);
        expect(buildTurnHistory(messages, FALLBACK_CHAT_DEFAULTS, true)).toHaveLength(6);
    });

    it("uses a smaller window when the backend asks for it, never under 2", () => {
        const messages = Array.from({ length: 6 }, (_, i) => message("user", `m${i}`));
        expect(buildTurnHistory(messages, { historyMaxMessages: 3, historyMessageMaxChars: 2000 })).toHaveLength(3);
        expect(buildTurnHistory(messages, { historyMaxMessages: 0, historyMessageMaxChars: 2000 })).toHaveLength(2);
    });

    it("drops other roles and empty messages, trims, cuts at 1200 chars (900 focused, never under 300)", () => {
        const long = "x".repeat(3000);
        const history = buildTurnHistory([message("system", "s"), message("error", "e"), message("user", "  "), message("user", ` ${long} `)], FALLBACK_CHAT_DEFAULTS);
        expect(history).toEqual([{ role: "user", content: "x".repeat(1200) }]);
        expect(buildTurnHistory([message("user", long)], FALLBACK_CHAT_DEFAULTS, true)[0]!.content).toHaveLength(900);
        expect(buildTurnHistory([message("user", long)], { historyMaxMessages: 8, historyMessageMaxChars: 10 })[0]!.content).toHaveLength(300);
    });

    it("reduces an assistant turn to its structured summary and bullets", () => {
        const assistant = message("assistant", "the whole long answer", { chatStructured: { summary: "Fatto", bullets: ["salto più alto", "meno nemici"] } } as MessageDto["metadata"]);
        expect(buildTurnHistory([assistant], FALLBACK_CHAT_DEFAULTS)).toEqual([{ role: "assistant", content: "Fatto | salto più alto | meno nemici" }]);
    });
});

describe("buildWorkspaceTurnRequest", () => {
    it("carries the chat defaults, the base version and leaves empty values out", () => {
        const request = buildWorkspaceTurnRequest({
            message: "il salto è troppo corto",
            conversationId: "conv-1",
            previousMessages: [message("user", "prima")],
            chatDefaults: FALLBACK_CHAT_DEFAULTS,
            provider: "",
            model: "",
            uiLanguage: "it",
            artifactBase: { parentSnapshotId: "snap-1", baseContentHash: "a".repeat(64) },
            assetIds: [],
            pipelineRunId: "",
        });
        expect(request).toEqual({
            message: "il salto è troppo corto",
            assetIds: undefined,
            provider: undefined,
            model: undefined,
            capability: "chat",
            pipelineRole: "dialogue",
            temperature: 0.4,
            uiLanguage: "it",
            history: [{ role: "user", content: "prima" }],
            currentArtifacts: undefined,
            focusContext: undefined,
            pipelineRunId: undefined,
            conversationId: "conv-1",
            artifactBase: { parentSnapshotId: "snap-1", baseContentHash: "a".repeat(64) },
        });
    });
});

describe("defaultChatModel", () => {
    const provider = (name: string, models: Array<Partial<LlmProviderCatalogDto["models"][number]>>, isActive = true) =>
        ({ provider: name, isActive, models }) as unknown as LlmProviderCatalogDto;

    it("takes the active provider's dialogue default", () => {
        const providers = [
            provider("siliconflow", [{ id: "s1", isActive: true, isDefault: true, role: "dialogue" }]),
            provider("openrouter", [{ id: "coder", isActive: true, isDefault: true, role: "coding" }, { id: "gemini", isActive: true, isDefault: true, role: "dialogue" }]),
        ];
        expect(defaultChatModel(providers, "openrouter")).toEqual({ provider: "openrouter", model: "gemini" });
    });

    it("falls back to the first active provider and its first active model; null without providers", () => {
        const providers = [provider("off", [{ id: "x", isActive: true }], false), provider("openrouter", [{ id: "old", isActive: false }, { id: "m", isActive: true }])];
        expect(defaultChatModel(providers, "missing")).toEqual({ provider: "openrouter", model: "m" });
        expect(defaultChatModel([], "openrouter")).toBeNull();
    });
});
