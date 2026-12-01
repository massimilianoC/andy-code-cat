import { describe, expect, it } from "vitest";
import { DEFAULT_PRE_PROMPT } from "../../use-cases/GetLlmPromptConfig";

/**
 * DEFAULT_PRE_PROMPT is a template literal: a single backslash in its source is consumed before
 * the text reaches the model. Until 2026-11-30 that turned the JSON ENCODING RULES upside down
 * (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md (retired), Part 1). Since 2026-12-01 the block is the
 * short form of item M-1: one rule line, no WRONG/RIGHT examples. These assertions are on the
 * composed text, i.e. what the provider actually receives.
 */
describe("DEFAULT_PRE_PROMPT JSON encoding rule", () => {
    const rule = DEFAULT_PRE_PROMPT.split("\n").find((line) => line.startsWith("- Inside JSON strings escape once:"));

    it("shows each escape sequence as the two characters the model must write", () => {
        expect(rule).toBe("- Inside JSON strings escape once: \\\" for a double quote, \\n for a line break, \\\\ for a backslash. Never double-escape (\\\\n shows a literal \\n in the page).");
    });

    it("parses the sequences it teaches to the characters they stand for", () => {
        // \" → quote, \n → line break, \\ → one backslash; \\n → backslash + n (the mistake it names).
        expect(JSON.parse('"a\\"b"')).toBe("a\"b");
        expect(JSON.parse('"a\\nb"')).toBe("a\nb");
        expect(JSON.parse('"a\\\\b"')).toBe("a\\b");
        expect(JSON.parse('"a\\\\nb"')).toBe("a\\nb");
        expect(rule).toContain("\\\" for a double quote");
        expect(rule).toContain("\\n for a line break");
    });

    it("keeps the block free of raw tabs and of the removed example lines", () => {
        expect(DEFAULT_PRE_PROMPT).not.toContain("\t");
        expect(DEFAULT_PRE_PROMPT).not.toContain("line1");
        expect(DEFAULT_PRE_PROMPT).not.toMatch(/onclick/i);
    });
});
