import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";
});

import {
    artifactViewOf,
    assertArtifactContextFits,
    buildMessagesWithHistory,
    buildWholeArtifactBlock,
    dedupeHistory,
} from "../llmMessageBuilder";

describe("whole-version context", () => {
    it("sends every file whole, platform ids removed, empty files omitted", () => {
        const long = "x".repeat(120_000);
        const view = artifactViewOf({ html: `<div data-pf-id="a1b2c3">${long}</div>`, css: "", js: "let a;" });
        expect(view.html).toBe(`<div>${long}</div>`);
        const block = buildWholeArtifactBlock(view);
        expect(block).toContain(long);
        expect(block).toContain("=== js ===\nlet a;\n=== end js ===");
        expect(block).not.toContain("=== css ===");
    });

    it("puts the whole version at the head of the last message and keeps the history whatever its size", () => {
        const huge = "y".repeat(300_000);
        const { messages } = buildMessagesWithHistory(
            "SYSTEM",
            "Cambia",
            [{ role: "user", content: "prima" }, { role: "assistant", content: "fatto" }],
            { html: "<p>ignored</p>" },
            undefined,
            undefined,
            { html: huge, css: "", js: "" },
        );
        expect(messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"]);
        expect(messages.at(-1)!.content).toContain(huge);
        expect(messages.at(-1)!.content).not.toContain("ignored");
        expect(messages.at(-1)!.content.endsWith("---\nCambia")).toBe(true);
    });

    it("drops repeated history entries and a last entry equal to the message being sent", () => {
        expect(dedupeHistory([
            { role: "assistant", content: "Fatto" },
            { role: "user", content: "Fatto" },
            { role: "user", content: "Cambia il titolo" },
        ], "Cambia il titolo")).toEqual([{ role: "assistant", content: "Fatto" }]);
    });
});

describe("assertArtifactContextFits", () => {
    const messages = [{ role: "user" as const, content: "x".repeat(30_000) }];

    it("uses the model's own context window when the catalog knows it", () => {
        expect(assertArtifactContextFits({ messages, maxCompletionTokens: 1_000, provider: "p", model: "m", contextWindowTokens: 20_000 }))
            .toEqual({ requiredTokens: 11_000, estimatedPromptTokens: 10_000, maxCompletionTokens: 1_000, availableTokens: 20_000, availableSource: "catalog" });
    });

    it("assumes the platform default for a model whose window is unknown", () => {
        expect(assertArtifactContextFits({ messages, maxCompletionTokens: 1_000, provider: "p", model: "m" }))
            .toMatchObject({ availableTokens: 200_000, availableSource: "platform-default" });
    });

    it("refuses with the tokens needed and available, never cutting the version", () => {
        expect(() => assertArtifactContextFits({ messages, maxCompletionTokens: 15_000, provider: "p", model: "m", contextWindowTokens: 20_000 }))
            .toThrowError(expect.objectContaining({
                code: "ARTIFACT_CONTEXT_TOO_LARGE",
                statusCode: 413,
                details: expect.objectContaining({ requiredTokens: 25_000, availableTokens: 20_000, provider: "p", model: "m" }),
            }));
    });
});
