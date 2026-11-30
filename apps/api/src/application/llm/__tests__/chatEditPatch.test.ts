import { describe, expect, it } from "vitest";
import {
    applyChatEdits,
    buildChatEditRepairMessage,
    buildCurrentCodeBlock,
    editViewOf,
    readChatEdits,
} from "../chatEditPatch";

const base = {
    html: "<section><h1>Ciao</h1><p>uno</p><p>uno</p></section>",
    css: "h1 { color: red; }\np { margin: 0; }",
    js: "const score = 0;\nfunction tick() { return score; }",
};

describe("applyChatEdits", () => {
    it("replaces a search that occurs exactly once", () => {
        const result = applyChatEdits(base, [{ file: "css", search: "color: red;", replace: "color: blue;" }]);
        expect(result).toEqual({ ok: true, artifacts: { ...base, css: "h1 { color: blue; }\np { margin: 0; }" } });
    });

    it("fails a search that is not in the file", () => {
        const result = applyChatEdits(base, [{ file: "js", search: "let lives = 3;", replace: "" }]);
        expect(result).toMatchObject({ ok: false, failures: [{ index: 0, file: "js", reason: "not_found", matches: 0 }] });
    });

    it("fails a search that occurs more than once, never picking one", () => {
        const result = applyChatEdits(base, [{ file: "html", search: "<p>uno</p>", replace: "<p>due</p>" }]);
        expect(result).toMatchObject({ ok: false, failures: [{ index: 0, reason: "ambiguous", matches: 2 }] });
        if (!result.ok) expect(result.partial).toEqual(base);
    });

    it("counts overlapping occurrences as ambiguous", () => {
        const result = applyChatEdits({ html: "aaa", css: "", js: "" }, [{ file: "html", search: "aa", replace: "b" }]);
        expect(result).toMatchObject({ ok: false, failures: [{ reason: "ambiguous" }] });
    });

    it("applies in order: a later edit sees the earlier ones", () => {
        const result = applyChatEdits(base, [
            { file: "html", search: "<h1>Ciao</h1>", replace: "<h1>Salve</h1><h2>Sotto</h2>" },
            { file: "html", search: "<h2>Sotto</h2>", replace: "<h2>Sottotitolo</h2>" },
        ]);
        expect(result.ok && result.artifacts.html).toBe("<section><h1>Salve</h1><h2>Sottotitolo</h2><p>uno</p><p>uno</p></section>");
    });

    it("fails an edit whose search was consumed by an earlier overlapping edit, and keeps the others in partial", () => {
        const result = applyChatEdits(base, [
            { file: "css", search: "h1 { color: red; }", replace: "h1 { color: green; }" },
            { file: "css", search: "color: red;", replace: "color: pink;" },
            { file: "js", search: "const score = 0;", replace: "let score = 0;" },
        ]);
        expect(result).toMatchObject({ ok: false, failures: [{ index: 1, file: "css", reason: "not_found" }] });
        if (!result.ok) {
            expect(result.partial.css).toContain("color: green;");
            expect(result.partial.js).toContain("let score = 0;");
        }
    });

    it("applies nothing when the list has an unreadable entry", () => {
        const result = applyChatEdits(base, [{ file: "css", search: "color: red;", replace: "x" }], [{ index: 1, reason: "invalid", detail: "bad" }]);
        expect(result).toEqual({ ok: false, partial: base, failures: [{ index: 1, reason: "invalid", detail: "bad" }] });
    });
});

describe("readChatEdits", () => {
    it("reads valid entries and reports invalid ones by their position", () => {
        const read = readChatEdits([
            { file: "html", search: "a", replace: "b" },
            { file: "php", search: "a", replace: "b" },
            { file: "css", search: "", replace: "b" },
            { file: "js", search: "a" },
        ]);
        expect(read?.edits).toEqual([{ file: "html", search: "a", replace: "b" }]);
        expect(read?.issues.map((issue) => issue.index)).toEqual([1, 2, 3]);
    });

    it("is undefined when the reply has no edits field, and an issue when it is not a list", () => {
        expect(readChatEdits(undefined)).toBeUndefined();
        expect(readChatEdits("x")?.issues[0]?.reason).toBe("invalid");
    });
});

describe("what the model sees", () => {
    it("strips platform ids and sends every file whole, however long", () => {
        const long = "x".repeat(120_000);
        const view = editViewOf({ html: `<div data-pf-id="a1b2c3">${long}</div>`, css: "", js: "let a;" });
        expect(view.html).toBe(`<div>${long}</div>`);
        const block = buildCurrentCodeBlock(view);
        expect(block).toContain(long);
        expect(block).toContain("=== js ===\nlet a;\n=== end js ===");
        expect(block).not.toContain("=== css ===");
        expect(block).not.toMatch(/troncat|truncat\w*\]/);
    });

    it("the repair message names each failure and shows only the files the applied edits changed", () => {
        const edits = [
            { file: "css" as const, search: "color: red;", replace: "color: blue;" },
            { file: "js" as const, search: "missing();", replace: "" },
        ];
        const result = applyChatEdits(base, edits);
        if (result.ok) throw new Error("expected a failure");
        const message = buildChatEditRepairMessage(edits, result.failures, result.partial, base);
        expect(message).toContain("edit 1 (js): search text not found");
        expect(message).toContain('"missing();"');
        expect(message).toContain("=== css ===\nh1 { color: blue; }");
        expect(message).not.toContain("=== js ===");
    });
});
