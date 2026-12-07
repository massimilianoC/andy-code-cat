import { describe, expect, it } from "vitest";
import type { WysiwygEditOp } from "@andy-code-cat/contracts";
import { applyEditOps, mergeEditOps } from "../applyEditOps";
import { ingestArtifactSource } from "../ingestArtifactSource";

/** A source as stored: ingested, with stable ids. */
const SOURCE = [
    "<!doctype html><html><head><link rel=\"stylesheet\" href=\"style.css\"></head><body>",
    "<main id=\"home\" data-pf-id=\"m1\">",
    "<h1 data-pf-id=\"h1\">Cooperativa</h1>",
    "<p data-pf-id=\"p1\">Testo <strong>forte</strong> iniziale</p>",
    "<div data-pf-id=\"d1\"><button type=\"button\">Chiamaci</button></div>",
    "<section data-pf-id=\"s1\"><div data-andy-form=\"contact\" data-pf-id=\"f1\"></div></section>",
    "</main><script src=\"script.js\"></script></body></html>",
].join("");

const op = (over: Partial<WysiwygEditOp> & Pick<WysiwygEditOp, "target" | "before" | "html">): WysiwygEditOp => ({ kind: "text", ...over });

describe("applyEditOps — a visual edit is an operation on the source", () => {
    it("writes the new text into the source element, and nothing else", () => {
        const result = applyEditOps(SOURCE, [op({ target: { anchor: "h1", path: [], tag: "h1" }, before: "Cooperativa", html: "Cooperativa Sinergia" })]);
        expect(result.rejected).toEqual([]);
        expect(result.applied).toBe(1);
        expect(result.html).toContain("<h1 data-pf-id=\"h1\">Cooperativa Sinergia</h1>");
        // The rest of the source is untouched: references, slot, scripts.
        expect(result.html).toContain("<link rel=\"stylesheet\" href=\"style.css\">");
        expect(result.html).toContain("<div data-andy-form=\"contact\" data-pf-id=\"f1\"></div>");
        expect(result.html).toContain("<script src=\"script.js\"></script>");
    });

    it("reaches an element without its own id through its anchor and child path", () => {
        const result = applyEditOps(SOURCE, [op({ target: { anchor: "d1", path: [0], tag: "button" }, before: "Chiamaci", html: "Scrivici" })]);
        expect(result.html).toContain("<button type=\"button\">Scrivici</button>");
    });

    it("keeps inline formatting, removes scripts, handlers and the editor's outline", () => {
        const result = applyEditOps(SOURCE, [op({
            target: { anchor: "p1", path: [], tag: "p" },
            before: "Testo forte iniziale",
            html: "Testo <em onclick=\"x()\" style=\"outline: 2px dashed red; color: red\" contenteditable=\"true\">nuovo</em><script>alert(1)</script> <a href=\"javascript:alert(1)\">link</a>",
        })]);
        expect(result.html).toContain("<p data-pf-id=\"p1\">Testo <em style=\"color: red\">nuovo</em> <a>link</a></p>");
    });

    it("refuses, never guesses: element moved, text changed, unknown anchor, wrong tag", () => {
        const result = applyEditOps(SOURCE, [
            op({ target: { anchor: "d1", path: [3], tag: "button" }, before: "Chiamaci", html: "x" }),
            op({ target: { anchor: "h1", path: [], tag: "h1" }, before: "Un altro titolo", html: "x" }),
            op({ target: { anchor: "zz", path: [], tag: "h1" }, before: "Cooperativa", html: "x" }),
            op({ target: { anchor: "h1", path: [], tag: "h2" }, before: "Cooperativa", html: "x" }),
        ]);
        expect(result.applied).toBe(0);
        expect(result.rejected.map((item) => item.reason)).toEqual(["path_missing", "text_changed", "anchor_missing", "tag_mismatch"]);
        expect(result.html).toBe(SOURCE);
    });

    it("refuses an edit inside a platform-owned region (the form is rendered from the manifest)", () => {
        const result = applyEditOps(SOURCE, [op({ target: { anchor: "f1", path: [], tag: "div" }, before: "", html: "<label>Nome</label>" })]);
        expect(result.rejected).toEqual([{ target: { anchor: "f1", path: [], tag: "div" }, reason: "platform_owned" }]);
    });

    it("is deterministic and idempotent through the ingress: same source and edits, same version", () => {
        const source = ingestArtifactSource({ html: SOURCE, css: "", js: "" }).artifacts.html;
        const ops = [op({ target: { anchor: "h1", path: [], tag: "h1" }, before: "Cooperativa", html: "Cooperativa Sinergia" })];
        const once = ingestArtifactSource({ html: applyEditOps(source, ops).html, css: "", js: "" }).artifacts.html;
        const again = ingestArtifactSource({ html: applyEditOps(source, ops).html, css: "", js: "" }).artifacts.html;
        expect(once).toBe(again);
        expect(ingestArtifactSource({ html: once, css: "", js: "" }).artifacts.html).toBe(once);
    });
});

describe("mergeEditOps", () => {
    it("keeps one edit per element, the last text, and the origin's `before`", () => {
        const target = { anchor: "h1", path: [], tag: "h1" };
        const merged = mergeEditOps(
            [op({ target, before: "Cooperativa", html: "Primo" })],
            [op({ target, before: "Primo", html: "Secondo" }), op({ target: { anchor: "p1", path: [], tag: "p" }, before: "Testo forte iniziale", html: "Altro" })],
        );
        expect(merged).toHaveLength(2);
        expect(merged[0]).toMatchObject({ before: "Cooperativa", html: "Secondo" });
        expect(applyEditOps(SOURCE, merged).rejected).toEqual([]);
    });
});
