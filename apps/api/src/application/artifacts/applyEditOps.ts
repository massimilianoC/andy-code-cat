import * as cheerio from "cheerio";
import type { WysiwygEditOp, WysiwygRejectedOp } from "@andy-code-cat/contracts";

/**
 * The visual editor's engine: applies edit operations to a version's SOURCE html.
 *
 * Pure and deterministic — same source, same operations, same result — and the only way a visual
 * edit reaches a version. The editor shows the delivered page (compiled forms, platform runtime,
 * the site's own scripts), so it never sends that page back: it sends "the text of this element is
 * now X", located by the stable `data-pf-id` the platform gave the source. Here each operation is
 * checked against the source before it writes:
 *
 * - the anchor id names exactly one element, the child path exists, the tag matches;
 * - the element's text in the source is the text the editor saw before the edit (`before`);
 * - the element is not inside a platform-owned region (a form slot, a data list): those are
 *   rendered from the manifest and edited from their settings.
 *
 * An operation that fails a check is refused with its reason, never applied approximately.
 */

/** Regions rendered by the platform at delivery: their content in the source is not the user's. */
const PLATFORM_OWNED = "[data-andy-form],[data-pf-form-id],[data-andy-list]";

/** Attributes the editor or a browser adds while editing, never content. */
const EDITING_ATTRIBUTES = ["contenteditable", "data-pf-h", "data-pf-s", "data-pf-e", "spellcheck"];

/** Elements an edited text may not carry: inline formatting is the editor's whole vocabulary. */
const FORBIDDEN_IN_EDIT = "script,style,iframe,object,embed,link,meta,base,form,input,textarea,select,button";

function collapse(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

/** The new inner html, reduced to content: no scripts, no handlers, no editing residue. */
function sanitiseEditHtml(html: string): string {
    const $ = cheerio.load(`<div id="__edit">${html}</div>`, null, false);
    const root = $("#__edit");
    root.find(FORBIDDEN_IN_EDIT).remove();
    root.find("*").each((_, el) => {
        const $el = $(el);
        for (const name of Object.keys((el as { attribs?: Record<string, string> }).attribs ?? {})) {
            const lower = name.toLowerCase();
            const value = $el.attr(name) ?? "";
            if (lower.startsWith("on") || EDITING_ATTRIBUTES.includes(lower) || /^\s*javascript:/i.test(value)) {
                $el.removeAttr(name);
            }
        }
        const style = $el.attr("style");
        if (style !== undefined) {
            // The editor outlines the element being edited; that outline is not content.
            const kept = style.split(";").map((part) => part.trim())
                .filter((part) => part && !/^outline(-offset)?\s*:/i.test(part)).join("; ");
            if (kept) $el.attr("style", kept); else $el.removeAttr("style");
        }
    });
    return root.html() ?? "";
}

export interface ApplyEditOpsResult {
    html: string;
    applied: number;
    rejected: WysiwygRejectedOp[];
}

export function applyEditOps(sourceHtml: string, ops: readonly WysiwygEditOp[]): ApplyEditOpsResult {
    if (ops.length === 0) return { html: sourceHtml, applied: 0, rejected: [] };
    const $ = cheerio.load(sourceHtml);
    const rejected: WysiwygRejectedOp[] = [];
    let applied = 0;

    ops.forEach((op) => {
        const refuse = (reason: WysiwygRejectedOp["reason"]) => { rejected.push({ target: op.target, reason }); };
        let node;
        if (op.target.anchor === null) {
            node = $("body").first();
        } else {
            const anchors = $("[data-pf-id]").filter((_, el) => $(el).attr("data-pf-id") === op.target.anchor);
            if (anchors.length === 0) return refuse("anchor_missing");
            if (anchors.length > 1) return refuse("anchor_ambiguous");
            node = anchors.first();
        }
        for (const step of op.target.path) {
            node = node.children().eq(step);
            if (node.length === 0) return refuse("path_missing");
        }
        const element = node.get(0) as { tagName?: string } | undefined;
        if (!element || (element.tagName ?? "").toLowerCase() !== op.target.tag) return refuse("tag_mismatch");
        if (node.is(PLATFORM_OWNED) || node.closest(PLATFORM_OWNED).length > 0) return refuse("platform_owned");
        if (collapse(node.text()) !== collapse(op.before)) return refuse("text_changed");
        node.html(sanitiseEditHtml(op.html));
        applied += 1;
    });

    return { html: applied > 0 ? $.html() : sourceHtml, applied, rejected };
}

/** One operation per element, the last one winning: what a session keeps between saves. */
export function mergeEditOps(previous: readonly WysiwygEditOp[], next: readonly WysiwygEditOp[]): WysiwygEditOp[] {
    const key = (op: WysiwygEditOp) => `${op.target.anchor ?? ""}|${op.target.path.join(".")}|${op.target.tag}`;
    const merged = new Map<string, WysiwygEditOp>();
    for (const op of previous) merged.set(key(op), op);
    for (const op of next) {
        const earlier = merged.get(key(op));
        // `before` is the text of the ORIGIN version: the first edit of an element saw it.
        merged.set(key(op), earlier ? { ...op, before: earlier.before } : op);
    }
    return [...merged.values()];
}
