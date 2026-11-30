/**
 * Turns the model's reply to a chat follow-up into the version it describes
 * (FOCUSED_EDIT_SPEC.md "Chat edit patches"): edits applied to the base, a declared rewrite, or no
 * version at all. At most ONE repair call is made for edits that did not apply; if the repaired
 * edits fail too, the turn fails with the reasons and produces nothing.
 *
 * The provider call is injected (`repair`), so this decides and GenerateArtifact dispatches.
 */
import type { LlmChatEditOutcome, LlmStructuredResponse } from "@andy-code-cat/contracts";
import {
    applyChatEdits,
    buildChatEditRepairMessage,
    type ChatEditArtifacts,
} from "./chatEditPatch";
import { tryParseStructuredJson } from "./llmParser";
import type { LlmMessage } from "./llmMessageBuilder";

export interface ChatEditBase {
    /** The version the edits apply to, as the model saw it. */
    view: ChatEditArtifacts;
    snapshotId?: string;
}

export interface ChatEditTurnResult {
    structured: LlmStructuredResponse;
    outcome: LlmChatEditOutcome;
    /** The repair call's raw reply, when one was made. */
    repairRawReply?: string;
}

const EMPTY: ChatEditArtifacts = { html: "", css: "", js: "" };

function reasonText(failure: NonNullable<LlmChatEditOutcome["failures"]>[number]): string {
    const where = `modifica ${failure.index + 1}${failure.file ? ` (${failure.file})` : ""}`;
    if (failure.reason === "not_found") return `${where}: il testo da sostituire non esiste nel codice attuale`;
    if (failure.reason === "ambiguous") return `${where}: il testo da sostituire compare più volte`;
    return `${where}: voce non valida${failure.detail ? ` (${failure.detail})` : ""}`;
}

/** The chat shown when the edits failed: the model's own summary describes a change that did not happen. */
function failureChat(failures: NonNullable<LlmChatEditOutcome["failures"]>): LlmStructuredResponse["chat"] {
    return {
        summary: "Le modifiche non sono state applicate: il modello ha indicato parti di codice che non corrispondono alla versione attuale. Nessuna nuova versione è stata salvata.",
        bullets: [...failures.slice(0, 5).map(reasonText), "La pagina resta quella precedente."],
        nextActions: ["Riprova la richiesta, magari descrivendo la modifica in modo più preciso.", "Se l'errore si ripete, prova un altro modello."],
    };
}

export async function resolveChatEditReply(input: {
    structured: LlmStructuredResponse;
    rawReply: string;
    base: ChatEditBase;
    messages: LlmMessage[];
    repair: (messages: LlmMessage[]) => Promise<{ rawReply: string }>;
}): Promise<ChatEditTurnResult> {
    const { structured, base } = input;
    const baseSnapshotId = base.snapshotId;
    const editCount = structured.edits?.length ?? 0;

    // Declared rewrite with a page: the whole artifact replaces the version.
    if (structured.rewrite && structured.artifacts.html) {
        return {
            structured,
            outcome: { mode: "rewrite", edits: editCount, applied: true, repairUsed: false, rewriteDeclared: true, rewriteReason: structured.rewriteReason, baseSnapshotId },
        };
    }

    const hasEditList = structured.edits !== undefined || Boolean(structured.editIssues?.length);
    if (!hasEditList) {
        // Undeclared full artifacts: the reply is a complete version, as every follow-up was before
        // this protocol. Kept (discarding it would throw away paid work) and recorded as undeclared.
        if (structured.artifacts.html) {
            return {
                structured,
                outcome: { mode: "rewrite", edits: 0, applied: true, repairUsed: false, rewriteDeclared: false, baseSnapshotId },
            };
        }
        return {
            structured: { ...structured, artifacts: { ...EMPTY } },
            outcome: { mode: "none", edits: 0, applied: true, repairUsed: false, baseSnapshotId },
        };
    }

    const edits = structured.edits ?? [];
    const issues = structured.editIssues ?? [];
    if (edits.length === 0 && issues.length === 0) {
        return {
            structured: { ...structured, artifacts: { ...EMPTY } },
            outcome: { mode: "none", edits: 0, applied: true, repairUsed: false, baseSnapshotId },
        };
    }

    const first = applyChatEdits(base.view, edits, issues);
    if (first.ok) {
        return {
            structured: { ...structured, artifacts: first.artifacts },
            outcome: { mode: "patch", edits: editCount, applied: true, repairUsed: false, baseSnapshotId },
        };
    }

    // ONE repair: the failed edits and why, against the code as it now stands.
    const repairMessages: LlmMessage[] = [
        ...input.messages,
        { role: "assistant", content: input.rawReply },
        { role: "user", content: buildChatEditRepairMessage(edits, first.failures, first.partial, base.view) },
    ];
    const repairReply = await input.repair(repairMessages);
    const repaired = tryParseStructuredJson(repairReply.rawReply);
    const repairedEdits = repaired.structured?.edits;
    const second = repaired.parseValid && repaired.structured && (repairedEdits?.length || repaired.structured.editIssues?.length)
        ? applyChatEdits(first.partial, repairedEdits ?? [], repaired.structured.editIssues ?? [])
        : null;

    if (second?.ok) {
        return {
            structured: { ...structured, artifacts: second.artifacts },
            outcome: { mode: "patch", edits: editCount, applied: true, repairUsed: true, baseSnapshotId },
            repairRawReply: repairReply.rawReply,
        };
    }

    const failures = second && !second.ok
        ? second.failures
        : [{ index: 0, reason: "invalid" as const, detail: repaired.parseValid ? "the repair returned no edits" : "the repair reply could not be parsed" }];
    return {
        structured: { ...structured, chat: failureChat(failures), artifacts: { ...EMPTY } },
        outcome: { mode: "patch", edits: editCount, applied: false, repairUsed: true, failures, baseSnapshotId },
        repairRawReply: repairReply.rawReply,
    };
}
