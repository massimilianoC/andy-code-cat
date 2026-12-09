import { describe, expect, it } from "vitest";
import { tryParseStructuredJson } from "../llmParser";

/**
 * A model writing JavaScript inside a JSON string often escapes an apostrophe the JavaScript way,
 * `\'`, which JSON does not know. The repair must keep the backslash: without it 'L\'idea' becomes
 * 'L'idea' and the version is refused as invalid JavaScript (a school game's update, 2026-12-09).
 */
describe("llmParser: escapes JSON does not know", () => {
    const reply = (js: string) => '```json\n{"chat":{"summary":"ok","bullets":[],"nextActions":[]},"artifacts":{"html":"<!DOCTYPE html><html><body><canvas></canvas></body></html>","css":"","js":"' + js + '"}}\n```';

    it("keeps the backslash of a JavaScript \\' so the script still parses", () => {
        const { structured, parseValid } = tryParseStructuredJson(reply("const quotes = [\\n  '\\\"L\\'innovazione non sostituisce\\\"',\\n];"));
        expect(parseValid).toBe(true);
        const js = structured!.artifacts.js!;
        expect(js).toContain("'\"L\\'innovazione");
        expect(() => new Function(js)).not.toThrow();
    });

    it("keeps a stray backslash before a space as a backslash", () => {
        const { structured } = tryParseStructuredJson(reply("const s = 'a\\ b';"));
        expect(structured!.artifacts.js).toBe("const s = 'a\\ b';");
    });
});
