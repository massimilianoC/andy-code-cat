import { describe, expect, it } from "vitest";
import { hasUnsavedEditorChanges, planForUnsavedChoice } from "../unsavedEditor";

const base = { html: "<h1>Ciao</h1>", css: "h1{}", js: "" };

describe("hasUnsavedEditorChanges", () => {
    it("holds a chat turn when the editor differs from the saved version in any file", () => {
        expect(hasUnsavedEditorChanges({ editor: { ...base, css: "h1{color:red}" }, base, focused: false })).toBe(true);
        expect(hasUnsavedEditorChanges({ editor: { ...base, js: "let a;" }, base, focused: false })).toBe(true);
    });

    it("lets the turn go when the editor matches the saved version (a missing file counts as empty)", () => {
        expect(hasUnsavedEditorChanges({ editor: base, base: { html: base.html, css: base.css }, focused: false })).toBe(false);
    });

    it("lets a focused edit go: it carries the editor content in the request", () => {
        expect(hasUnsavedEditorChanges({ editor: { ...base, html: "<h1>Altro</h1>" }, base, focused: true })).toBe(false);
    });

    it("lets a turn without a saved version go: the editor content is its base", () => {
        expect(hasUnsavedEditorChanges({ editor: { ...base, html: "<h1>Altro</h1>" }, base: null, focused: false })).toBe(false);
    });

    it("ignores an editor that was never loaded", () => {
        expect(hasUnsavedEditorChanges({ editor: { html: "", css: "", js: "" }, base, focused: false })).toBe(false);
    });
});

describe("planForUnsavedChoice", () => {
    it("saves then sends, sends on the saved version, or does nothing", () => {
        expect(planForUnsavedChoice("save-and-send")).toEqual({ save: true, send: true });
        expect(planForUnsavedChoice("send-without")).toEqual({ save: false, send: true });
        expect(planForUnsavedChoice("cancel")).toEqual({ save: false, send: false });
    });
});
