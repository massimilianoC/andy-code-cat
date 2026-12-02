import { describe, expect, it, vi } from "vitest";
import { GetLlmPromptConfig } from "../GetLlmPromptConfig";

describe("GetLlmPromptConfig media placeholder defaults", () => {
    it("returns a default editable prompt aligned with artifact media placeholders", async () => {
        const useCase = new GetLlmPromptConfig({
            findByProjectId: vi.fn(async () => null),
            upsertForProject: vi.fn(),
        } as any);

        const config = await useCase.execute("project-1");

        // D-2: the media contract is stated once, in the non-editable budget policy; the editable
        // default only points to it and carries no provider URL pattern.
        expect(config.prePromptTemplate).toContain("## IMAGES");
        expect(config.prePromptTemplate).toContain("follow the MEDIA CONTRACT of the output budget policy");
        expect(config.prePromptTemplate).not.toContain("asset://media/hero-main");
        expect(config.prePromptTemplate).not.toContain("LoremFlickr — semantic keyword images");
        expect(config.prePromptTemplate).not.toContain("https://loremflickr.com/<width>/<height>/<keyword>");
        expect(config.prePromptTemplate).not.toContain("https://picsum.photos/seed/<keyword>/<width>/<height>");
    });
});