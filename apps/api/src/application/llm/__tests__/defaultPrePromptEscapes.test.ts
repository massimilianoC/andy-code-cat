import { describe, expect, it } from "vitest";
import { DEFAULT_PRE_PROMPT } from "../../use-cases/GetLlmPromptConfig";

/**
 * DEFAULT_PRE_PROMPT is a template literal: a single backslash in its source is consumed before
 * the text reaches the model. Until 2026-11-30 that turned the JSON ENCODING RULES upside down —
 * the example labelled WRONG became valid JSON and the one labelled RIGHT carried a raw newline
 * (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md, Part 1). These assertions are on the
 * composed text, i.e. what the provider actually receives.
 */
describe("DEFAULT_PRE_PROMPT JSON encoding examples", () => {
    const lines = DEFAULT_PRE_PROMPT.split("\n");
    const line = (prefix: string) => lines.find((candidate) => candidate.trimStart().startsWith(prefix) && candidate.includes("line1"));

    it("shows the escape sequences as the model must write them", () => {
        expect(DEFAULT_PRE_PROMPT).toContain("- HTML attribute quotes  ->  \\\"  (one backslash + quote)");
        expect(DEFAULT_PRE_PROMPT).toContain("- Line break             ->  \\n  (one backslash + n)");
        expect(DEFAULT_PRE_PROMPT).toContain("- Literal backslash      ->  \\\\  (two backslashes");
        expect(DEFAULT_PRE_PROMPT).toContain("WRONG:  \"html\": \"<html lang=\\\\\\\"it\\\\\\\">\"");
    });

    it("labels as RIGHT the line break that parses to a newline, and as WRONG the one that does not", () => {
        const right = line("RIGHT:")!;
        const wrong = line("WRONG:")!;
        const jsonOf = (text: string) => JSON.parse(`{${text.slice(text.indexOf("\"html\""), text.indexOf("<-")).trim()}}`) as { html: string };
        expect(jsonOf(right).html).toBe("line1\nline2");
        expect(jsonOf(wrong).html).toBe("line1\\nline2");
    });

    it("keeps every example on one line (no raw newline or tab inside an example)", () => {
        expect(DEFAULT_PRE_PROMPT).not.toContain("\t");
        expect(lines.some((candidate) => candidate.trim() === "line2\"             <- produces an actual line break")).toBe(false);
    });
});
