import { describe, expect, it } from "vitest";
import { PF_EDIT_SCRIPT, PF_INSPECT_SCRIPT } from "../iframe-scripts";

/** The scripts are strings injected into the preview: the compiler never sees their syntax. */
function body(script: string): string {
    return script.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "");
}

describe("visual editor iframe script", () => {
    it("is valid JavaScript", () => {
        expect(() => new Function(body(PF_EDIT_SCRIPT))).not.toThrow();
        expect(() => new Function(body(PF_INSPECT_SCRIPT))).not.toThrow();
    });

    it("saves edits as operations, never as a serialised document (WYSIWYG_EDIT_MODE_SPEC.md)", () => {
        expect(PF_EDIT_SCRIPT).toContain("type:'pf-edit-save',ops:buildOps()");
        expect(PF_EDIT_SCRIPT).not.toContain("documentElement.cloneNode");
        expect(PF_EDIT_SCRIPT).not.toMatch(/pf-edit-save',html:/);
    });
});
