/**
 * Chat edit patches (docs/specs/FOCUSED_EDIT_SPEC.md "Chat edit patches").
 *
 * A chat follow-up on an existing version sends the WHOLE current artifact to the model and asks
 * for exact search/replace edits instead of the full page. The server applies them here, in order,
 * deterministically: a `search` that does not occur exactly once is a failure, never a guess. The
 * result then goes through the one commit path like any other version (AL-047).
 *
 * Pure module: no I/O, no provider calls.
 */
import {
    LLM_CHAT_EDIT_FILES,
    type LlmChatEdit,
    type LlmChatEditFailure,
} from "@andy-code-cat/contracts";

export type ChatEditArtifacts = { html: string; css: string; js: string };

export type ChatEditApplyResult =
    | { ok: true; artifacts: ChatEditArtifacts }
    | {
        ok: false;
        /** The text after the edits that did apply; the base for a repair attempt. */
        partial: ChatEditArtifacts;
        failures: LlmChatEditFailure[];
    };

/**
 * `data-pf-id` attributes are platform annotations on stored HTML (htmlIdInjector). The model
 * sees, searches and edits the HTML without them; the commit path re-annotates the result.
 */
export function stripPlatformIds(html: string): string {
    return html.replace(/ data-pf-id="[^"]*"/g, "");
}

/** The artifact exactly as the model sees it, and as the edits are applied to. */
export function editViewOf(artifacts: { html?: string; css?: string; js?: string }): ChatEditArtifacts {
    return {
        html: stripPlatformIds(artifacts.html ?? ""),
        css: artifacts.css ?? "",
        js: artifacts.js ?? "",
    };
}

/** Occurrences of `needle` in `haystack`, overlapping ones included, stopping at 2. */
function countUpToTwo(haystack: string, needle: string): number {
    const first = haystack.indexOf(needle);
    if (first < 0) return 0;
    return haystack.indexOf(needle, first + 1) < 0 ? 1 : 2;
}

/**
 * Applies `edits` in order to `base`. Every edit sees the result of the previous ones. An edit
 * whose `search` occurs 0 or 2+ times (overlapping occurrences count) is a failure; the remaining
 * edits are still tried so that every failure is reported at once, but a failed list never yields
 * artifacts — only `partial`, the text a repair attempt continues from.
 *
 * `invalid` are entries the parser could not read. A list with any of them is not applied at all
 * (applying the readable part would make a different change than the one described), so their
 * indexes — positions in the model's list — are the only failures and `partial` is the base.
 */
export function applyChatEdits(
    base: ChatEditArtifacts,
    edits: readonly LlmChatEdit[],
    invalid: readonly LlmChatEditFailure[] = [],
): ChatEditApplyResult {
    if (invalid.length > 0) {
        return { ok: false, partial: { ...base }, failures: [...invalid].sort((a, b) => a.index - b.index) };
    }
    const current: ChatEditArtifacts = { ...base };
    const failures: LlmChatEditFailure[] = [];
    edits.forEach((edit, index) => {
        const text = current[edit.file];
        const matches = countUpToTwo(text, edit.search);
        if (matches !== 1) {
            failures.push({ index, file: edit.file, reason: matches === 0 ? "not_found" : "ambiguous", matches });
            return;
        }
        const at = text.indexOf(edit.search);
        current[edit.file] = text.slice(0, at) + edit.replace + text.slice(at + edit.search.length);
    });
    if (failures.length > 0) {
        return { ok: false, partial: current, failures: failures.sort((a, b) => a.index - b.index) };
    }
    return { ok: true, artifacts: current };
}

/**
 * Reads the `edits` field of a parsed reply. Entries that are not `{file, search, replace}` with a
 * known file and a non-empty search are reported as invalid (by their position), not dropped:
 * dropping one would apply a different change than the one the model described.
 */
export function readChatEdits(raw: unknown): { edits: LlmChatEdit[]; issues: LlmChatEditFailure[] } | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (!Array.isArray(raw)) {
        return { edits: [], issues: [{ index: 0, reason: "invalid", detail: "edits is not an array" }] };
    }
    const edits: LlmChatEdit[] = [];
    const issues: LlmChatEditFailure[] = [];
    raw.forEach((entry, index) => {
        const candidate = entry as Partial<Record<keyof LlmChatEdit, unknown>> | null;
        const file = candidate?.file;
        if (typeof file !== "string" || !(LLM_CHAT_EDIT_FILES as readonly string[]).includes(file)) {
            issues.push({ index, reason: "invalid", detail: `file must be one of ${LLM_CHAT_EDIT_FILES.join(", ")}` });
            return;
        }
        if (typeof candidate?.search !== "string" || candidate.search.length === 0) {
            issues.push({ index, file: file as LlmChatEdit["file"], reason: "invalid", detail: "search must be a non-empty string" });
            return;
        }
        if (typeof candidate.replace !== "string") {
            issues.push({ index, file: file as LlmChatEdit["file"], reason: "invalid", detail: "replace must be a string" });
            return;
        }
        edits.push({ file: file as LlmChatEdit["file"], search: candidate.search, replace: candidate.replace });
    });
    return { edits, issues };
}

/**
 * Layer Q text for a chat follow-up on an existing version. Kept short: the model needs the shape,
 * the exactness rule and when a rewrite is allowed; everything else (media, forms, escaping) is
 * already in the layers above.
 */
export function buildChatEditSystemAddendum(): string {
    return [
        "## EDIT MODE — change the current version (its full code is in the user message)",
        "Return exact search/replace edits, not the whole page:",
        '{"chat":{"summary":"...","bullets":[],"nextActions":[]},"edits":[{"file":"html|css|js","search":"<text copied exactly from CURRENT CODE>","replace":"<new text>"}]}',
        "- search: copied character for character from that file, a few lines long, occurring exactly once. Never search text you did not see.",
        "- Edits apply in order; a later edit sees the earlier ones. Delete = replace with \"\". Insert = search a neighbouring line and repeat it with the new code.",
        "- New images: asset://media/<key> + mediaManifest. Forms changed: the full new serviceManifest.",
        "- Only when the request asks to rebuild or restructure most of the page: \"rewrite\": true, \"rewriteReason\": \"...\" and full \"artifacts\" {html, css, js} instead of edits.",
        "- No code change needed: \"edits\": [] and the answer in chat.",
    ].join("\n");
}

/** Heading of each file block in the user message; the model copies `search` from inside them. */
export function buildCurrentCodeBlock(view: ChatEditArtifacts): string {
    const parts = ["CURRENT CODE — the version your edits apply to (complete, not truncated)"];
    for (const file of LLM_CHAT_EDIT_FILES) {
        if (!view[file]) continue;
        parts.push(`=== ${file} ===\n${view[file]}\n=== end ${file} ===`);
    }
    return parts.join("\n\n");
}

/**
 * The one repair turn: names each failed edit and why, and asks for replacements of those edits
 * only, against the code as it now stands (the base plus the edits that applied).
 */
export function buildChatEditRepairMessage(
    edits: readonly LlmChatEdit[],
    failures: readonly LlmChatEditFailure[],
    partial: ChatEditArtifacts,
    base: ChatEditArtifacts,
): string {
    const lines = [
        "Some edits could not be applied. The others were applied.",
        ...failures.map((failure) => {
            // Invalid entries are not in `edits` (and stop the whole list), so only an apply failure
            // indexes into it.
            const edit = failure.reason === "invalid" ? undefined : edits[failure.index];
            const why = failure.reason === "not_found"
                ? "search text not found"
                : failure.reason === "ambiguous"
                    ? "search text occurs more than once — include more surrounding lines"
                    : `invalid entry (${failure.detail ?? "malformed"})`;
            const search = edit ? `\n  search was: ${JSON.stringify(edit.search.slice(0, 400))}` : "";
            return `- edit ${failure.index}${failure.file ? ` (${failure.file})` : ""}: ${why}${search}`;
        }),
    ];
    const changedFiles = LLM_CHAT_EDIT_FILES.filter((file) => partial[file] !== base[file]);
    if (changedFiles.length > 0) {
        lines.push(
            "",
            "Files changed by the applied edits, as they are now:",
            buildCurrentCodeBlock(Object.fromEntries(
                LLM_CHAT_EDIT_FILES.map((file) => [file, changedFiles.includes(file) ? partial[file] : ""]),
            ) as ChatEditArtifacts),
        );
    }
    lines.push(
        "",
        'Return ONLY {"chat":{"summary":"...","bullets":[],"nextActions":[]},"edits":[...]} with corrected edits for the failed ones, searching the code as it is now.',
    );
    return lines.join("\n");
}
