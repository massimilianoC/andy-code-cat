/**
 * llmMessageBuilder.ts
 *
 * Pure message-building utilities for the LLM chat pipeline.
 * No infrastructure dependencies — all functions are stateless
 * and can be tested in isolation without a running server.
 *
 * Exported surface:
 *   buildOutputBudgetPolicy()      — system-prompt budget policy string
 *   buildParseFailureStructured()  — empty-artifact response when the completion can't be parsed
 *   isGenerationParseFailure()     — whether a parse failure must be surfaced as a generation failure
 *   tryBuildSectionContextOpts()   — extract section-aware focused-edit context
 *   resolveUsageWithFallback()     — normalise token usage from provider or estimate
 *   buildMessagesWithHistory()     — assemble final message array for the provider
 *   artifactViewOf()               — the version as the model sees it (no platform ids)
 *   buildWholeArtifactBlock()      — the whole version, one labelled block per file
 *   dedupeHistory()                — drop repeated history entries
 *   assertArtifactContextFits()    — refuse a turn whose whole version would not fit the model
 *
 * Types:
 *   HistoryMessage                 — { role, content } pair from chat history
 *   LlmMessage                    — role-stamped message for the provider API
 *   SectionContextOpts            — focused-edit section context options
 */

import {
    formSlotIds,
    formsManifestOf,
    type LlmFocusContext,
    type LlmStructuredResponse,
    type ServiceManifest,
} from "@andy-code-cat/contracts";
import {
    extractSectionForElement,
    filterCssForSection,
    serializePageMap,
    type PageSection,
} from "./sectionContextExtractor";
import { env } from "../../config";
import { HttpError } from "../../presentation/http/errors/httpError";

// ── Public types ──────────────────────────────────────────────────────────────

export type HistoryMessage = { role: "user" | "assistant"; content: string };
export type LlmMessage = { role: "system" | "user" | "assistant"; content: string };

/** Opts passed to buildMessagesWithHistory when section-context mode is active. */
export interface SectionContextOpts {
    sectionHtml: string;
    sectionPfId: string | undefined;
    pageMap: PageSection[];
    filteredCss: string;
    historyMode: "full" | "user_only" | "none";
}

// ── Context budget constants (resolved from env at module load) ───────────────

const MAX_CONTEXT_CHARS = env.LLM_CONTEXT_MAX_CHARS;
const MAX_ARTIFACT_CHARS = env.LLM_ARTIFACT_CONTEXT_MAX_CHARS;
const MAX_HISTORY_MESSAGES = env.LLM_MAX_HISTORY_MESSAGES;
const MAX_HISTORY_MESSAGE_CHARS = env.LLM_HISTORY_MESSAGE_MAX_CHARS;
const MAX_HISTORY_CHARS = env.LLM_HISTORY_MAX_CHARS;

// ── Exported helpers ──────────────────────────────────────────────────────────

export function buildOutputBudgetPolicy(): string {
    const maxTok = env.LLM_DEFAULT_MAX_COMPLETION_TOKENS;
    return [
        "## OUTPUT BUDGET POLICY",
        "Keep outputs compact and parse-safe — but COMPLETENESS COMES FIRST: always ship a fully functional, publish-ready result (see Layer A completeness contract). Compact means efficient markup and no repetition, never partial scope, truncated code, or deferring work to 'next steps'.",
        "",
        // D-2 (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §4.1): the only statement of the media
        // contract; the default pre-prompt no longer repeats it.
        "## MEDIA CONTRACT (every image, background, logo, avatar or decorative visual)",
        "- These media placeholder rules are non-editable platform rules and override any earlier editable project template, model template, governance prompt, or request prompt that suggests direct stock/provider image URLs.",
        "- In HTML/CSS reference it ONLY as asset://media/<lowercase-kebab-key> and add data-media-key=\"<same-key>\" to the owning element; for a CSS background, put data-media-key on the element the background rule targets. The backend replaces the placeholder with a persisted image URL.",
        "- Never emit random/provider image URLs such as loremflickr.com, picsum.photos, pexels.com, pixabay.com, or unsplash.com in new artifacts.",
        "- Add ONE matching entry per key in the top-level mediaManifest (a sibling of chat and artifacts, never inside artifacts). mediaManifest.version must be media-manifest-v1.",
        "- Request fields: key; kind (image | background | logo | icon | avatar | decorative); role (hero | section | card | gallery | testimonial | avatar | background | logo | icon | decorative); sourceStrategy \"stock\"; semanticQuery — a short provider-agnostic phrase describing the subject, the field that drives the fetch, ALWAYS in English whatever the site language (stock libraries search best in English); alt; priority (higher = more important, hero first); width/height or aspectRatio when the layout implies a shape; optional context { pageSection, nearbyHeading, nearbyText, brandTone }.",
        "- Prefer a few strong, intentful images over many vague ones; no text-in-image; use object-fit: cover on <img> inside fixed containers.",
        'Example: { "version": "media-manifest-v1", "requests": [ { "key": "hero-main", "kind": "background", "role": "hero", "sourceStrategy": "stock", "semanticQuery": "bright modern design studio workspace", "alt": "Bright modern design studio", "priority": 10, "width": 1600, "height": 900 } ] }',
        "",
        `- TOTAL OUTPUT MUST stay under ${maxTok.toLocaleString("en-US")} tokens.`,
        "- Keep artifacts concise and functional; avoid unnecessary boilerplate.",
        "",
        "## REASONING / THINKING BUDGET (critical)",
        "- Keep internal reasoning brief (target under 2000 tokens).",
        "- Plan once, then produce the JSON output immediately. Do not enumerate rejected alternatives or re-check the same constraint list repeatedly.",
        "- Favor pragmatic execution over exhaustive deliberation: once you have enough information to build the artifact safely, stop analyzing and emit the result.",
        "- Never restate the entire user request in your reasoning. Summarize intent in one sentence, then code.",
    ].join("\n");
}

/**
 * Structured response used when the model's completion cannot be parsed into the
 * artifact contract. It carries EMPTY artifacts on purpose: a parse failure must never
 * be persisted as content. The previous implementation echoed the user's raw brief back
 * as literal HTML, which produced non-empty-but-garbage artifacts that defeated the
 * client's non-empty-html guard and were activated as the project's live snapshot.
 */
export function buildParseFailureStructured(): LlmStructuredResponse {
    return {
        chat: {
            summary: "Il modello ha prodotto una risposta non interpretabile (JSON malformato). Nessuna versione è stata salvata.",
            bullets: [
                "Il progetto non è stato modificato.",
                "I token della richiesta sono stati comunque consumati dal provider.",
            ],
            nextActions: [
                "Riprova la stessa richiesta.",
                "Se l'errore si ripete, seleziona un modello diverso.",
            ],
        },
        artifacts: { html: "", css: "", js: "" },
    };
}

/**
 * True when a failed structured parse must be surfaced as a generation failure rather
 * than absorbed. Focused edits that already have current artifacts are excluded: that
 * case is handled by the focusPatchParseError branch, which preserves the live artifact.
 */
export function isGenerationParseFailure(input: {
    parseValid: boolean;
    isFocusedMode: boolean;
    hasCurrentArtifacts: boolean;
}): boolean {
    return !input.parseValid && !(input.isFocusedMode && input.hasCurrentArtifacts);
}

/**
 * Attempts to build section-context opts for a focused-edit request.
 *
 * Returns undefined when:
 *  - LLM_FOCUS_SECTION_CONTEXT is not enabled
 *  - the request is not in focused mode
 *  - the element has no data-pf-id or can't be found in the current HTML
 *
 * The caller MUST treat undefined as "use full artifact path" (graceful degradation).
 */
export function tryBuildSectionContextOpts(
    isFocusedMode: boolean,
    body: { currentArtifacts?: { html?: string; css?: string; js?: string } | null; focusContext?: LlmFocusContext },
): SectionContextOpts | undefined {
    if (!env.focusSectionContext || !isFocusedMode) return undefined;

    const outerHtml = body.focusContext?.selectedElement?.outerHtml;
    const fullHtml = body.currentArtifacts?.html;
    if (!outerHtml || !fullHtml) return undefined;

    const maxSectionChars = env.LLM_FOCUS_SECTION_HTML_MAX_CHARS;
    const extracted = extractSectionForElement(fullHtml, outerHtml, maxSectionChars);
    if (!extracted) return undefined; // element not found → full path fallback

    const rawCss = body.currentArtifacts?.css ?? "";
    const filteredCss = filterCssForSection(rawCss, extracted.classNames, extracted.elementIds);

    return {
        sectionHtml: extracted.sectionHtml,
        sectionPfId: extracted.sectionPfId,
        pageMap: extracted.pageMap,
        filteredCss,
        historyMode: env.LLM_FOCUS_HISTORY_MODE,
    };
}

export function resolveUsageWithFallback(input: {
    usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
    messages: LlmMessage[];
    outputText: string;
}) {
    if (input.usage && input.usage.totalTokens > 0) {
        return input.usage;
    }

    const promptChars = input.messages.reduce((sum, message) => sum + message.content.length, 0);
    const promptTokens = estimateTokensFromChars(promptChars);
    const completionTokens = estimateTokensFromChars(input.outputText.length);

    return {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
    };
}

/**
 * The platform services of a version: its service manifest (forms and data collections) and, when
 * the manifest the model returned for it was refused, why. Part of the version as the model must
 * see it: the page holds only the empty slot of a form, its fields live in the manifest.
 */
export type ArtifactServices = { manifest?: ServiceManifest; issues?: string[] };

export type ArtifactView = { html: string; css: string; js: string; services?: ArtifactServices };

/**
 * The version as the model sees it: `data-pf-id` annotations are platform attributes on stored
 * HTML (htmlIdInjector), which the model must not echo back.
 */
export function artifactViewOf(artifacts: { html?: string; css?: string; js?: string }, services?: ArtifactServices): ArtifactView {
    return {
        html: (artifacts.html ?? "").replace(/ data-pf-id="[^"]*"/g, ""),
        css: artifacts.css ?? "",
        js: artifacts.js ?? "",
        ...(services && (services.manifest || services.issues?.length) ? { services } : {}),
    };
}

/**
 * The services block of a follow-up: the current manifest, whole, and what the platform found
 * wrong with the version's forms — a slot with no definition, the reason a manifest was refused.
 * Without it the model sees an empty `<div data-andy-form>` and cannot know, or fix, the form
 * (production, 2026-12-07: "fix the form" asked twice on a page whose form had been refused).
 * Empty when the version has no slot and no manifest.
 */
export function buildServicesBlock(view: ArtifactView): string {
    const manifest = view.services?.manifest;
    const declared = new Set((formsManifestOf(manifest)?.forms ?? []).map((form) => form.id));
    const orphans = [...new Set(formSlotIds(view.html))].filter((id) => !declared.has(id));
    const issues = view.services?.issues ?? [];
    if (!manifest && orphans.length === 0 && issues.length === 0) return "";

    const parts: string[] = [];
    if (manifest) {
        parts.push([
            "=== serviceManifest (the forms and data collections of this version; the page holds only their empty slots) ===",
            JSON.stringify(manifest),
            "=== end serviceManifest ===",
        ].join("\n"));
    }
    const checks: string[] = [];
    if (issues.length > 0) {
        checks.push(`- The serviceManifest returned for this version was refused by the platform: ${issues.join("; ")}.`);
    }
    if (orphans.length > 0) {
        checks.push(`- Form slot(s) ${orphans.map((id) => `'${id}'`).join(", ")} have no valid form in serviceManifest, so the page shows nothing there. Declare each form in serviceManifest with the slot's id.`);
    }
    parts.push([
        "[Platform services — rules for this turn]",
        ...checks,
        "- A form's fields, labels, steps and messages live ONLY in serviceManifest: to change or fix a form, return serviceManifest whole (every form and collection, changed or not), never form controls in HTML or JS.",
        "- Return serviceManifest null to keep it exactly as it is.",
    ].join("\n"));
    return parts.join("\n\n");
}

/**
 * The whole current version for a follow-up (FOCUSED_EDIT_SPEC.md "Whole-version context"): every
 * file in full, plain text, one labelled block each. Never cut — a version too large for the
 * model is refused by assertArtifactContextFits instead.
 */
export function buildWholeArtifactBlock(view: ArtifactView, purpose: "evolve" | "focused" = "evolve"): string {
    const parts = [purpose === "focused"
        ? "[Current code — the COMPLETE version, not cut, for reference: change only the focus target and answer with focusPatch]"
        : "[Current code — the COMPLETE version, not cut: evolve it and return the whole updated artifact]"];
    for (const file of ["html", "css", "js"] as const) {
        if (!view[file]) continue;
        parts.push(`=== ${file} ===\n${view[file]}\n=== end ${file} ===`);
    }
    const services = buildServicesBlock(view);
    if (services) parts.push(services);
    return parts.join("\n\n");
}

/**
 * Drops history entries that repeat the one before them, and a last entry that repeats the message
 * being sent: the same text twice costs tokens and tells the model nothing (13 of 24 stored
 * follow-ups carried such a pair, PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §3.5).
 */
export function dedupeHistory(history: HistoryMessage[], userMessage: string): HistoryMessage[] {
    const out: HistoryMessage[] = [];
    for (const msg of history) {
        const previous = out[out.length - 1];
        if (previous && previous.content.trim() === msg.content.trim()) continue;
        out.push(msg);
    }
    const last = out[out.length - 1];
    if (last?.role === "user" && last.content.trim() === userMessage.trim()) out.pop();
    return out;
}

/** Characters per token assumed when checking that a prompt fits: code tokenizes densely. */
export const CONTEXT_CHARS_PER_TOKEN = 3;

export interface ArtifactContextBudget {
    /** Estimated prompt tokens plus the output reserve requested from the provider. */
    requiredTokens: number;
    estimatedPromptTokens: number;
    maxCompletionTokens: number;
    /** The selected model's context window. */
    availableTokens: number;
    /** Where availableTokens comes from: the catalog, or the platform default for an unknown model. */
    availableSource: "catalog" | "platform-default";
}

/**
 * A follow-up sends the whole version. When prompt + output reserve exceeds the selected model's
 * context window, the turn is refused here, before anything is spent, with the numbers the
 * workspace needs to offer a model that fits — the version is never cut to make it fit (Rule Zero).
 */
export function assertArtifactContextFits(input: {
    messages: LlmMessage[];
    maxCompletionTokens: number;
    provider: string;
    model: string;
    contextWindowTokens?: number;
}): ArtifactContextBudget {
    const availableTokens = input.contextWindowTokens ?? env.LLM_MODEL_CONTEXT_TOKENS;
    const chars = input.messages.reduce((sum, message) => sum + message.content.length, 0);
    const estimatedPromptTokens = Math.ceil(chars / CONTEXT_CHARS_PER_TOKEN);
    const budget: ArtifactContextBudget = {
        requiredTokens: estimatedPromptTokens + input.maxCompletionTokens,
        estimatedPromptTokens,
        maxCompletionTokens: input.maxCompletionTokens,
        availableTokens,
        availableSource: input.contextWindowTokens ? "catalog" : "platform-default",
    };
    if (budget.requiredTokens > availableTokens) {
        throw new HttpError("Artifact too large for the model context", {
            statusCode: 413,
            code: "ARTIFACT_CONTEXT_TOO_LARGE",
            userMessage: `Il progetto è troppo grande per il contesto del modello selezionato: servono circa ${budget.requiredTokens.toLocaleString("it-IT")} token, il modello ne accetta ${availableTokens.toLocaleString("it-IT")}. Scegli un modello con un contesto più ampio e invia di nuovo.`,
            details: { ...budget, provider: input.provider, model: input.model },
        });
    }
    return budget;
}

export function buildMessagesWithHistory(
    systemPrompt: string,
    userMessage: string,
    history: HistoryMessage[] = [],
    currentArtifacts?: { html?: string; css?: string; js?: string } | null,
    focusContext?: LlmFocusContext,
    sectionContextOpts?: SectionContextOpts,
    /**
     * A follow-up or a focused edit on an existing version: that version, whole, as the model sees
     * it. When set it is sent in full at the head of the last user message and `currentArtifacts`
     * is ignored (it still drives the section map of a focused edit).
     */
    wholeArtifact?: ArtifactView,
): { messages: LlmMessage[]; historyIncluded: number } {
    // ── History normalisation ────────────────────────────────────────────────
    let normalizedHistory = dedupeHistory(history, userMessage)
        .slice(-MAX_HISTORY_MESSAGES)
        .map((msg) => ({
            ...msg,
            content: msg.content.length > MAX_HISTORY_MESSAGE_CHARS
                ? `${msg.content.slice(0, MAX_HISTORY_MESSAGE_CHARS)}\n...[history-compact]`
                : msg.content,
        }));

    // Focused-edit mode: apply history reduction strategy (active even without section context).
    // LLM_FOCUS_HISTORY_MODE defaults to "none" so focused queries never pay for prior history
    // unless explicitly configured (full | user_only).
    const focusHistoryMode = sectionContextOpts?.historyMode ?? (
        focusContext && focusContext.mode !== "project" ? env.LLM_FOCUS_HISTORY_MODE : "full"
    );
    if (focusHistoryMode === "none") {
        normalizedHistory = [];
    } else if (focusHistoryMode === "user_only") {
        normalizedHistory = normalizedHistory.filter((m) => m.role === "user");
    }

    // ── Focus context block ──────────────────────────────────────────────────
    let focusBlock = "";
    if (focusContext && focusContext.mode !== "project") {
        focusBlock = [
            "[Focus context — change only the given target and keep everything else]",
            `mode: ${focusContext.mode}`,
            `targetType: ${focusContext.targetType}`,
            focusContext.userIntent ? `userIntent: ${focusContext.userIntent}` : "",
            focusContext.selectedElement
                ? (() => {
                    // Exclude outerHtml from the user-message focusBlock: it is already injected
                    // verbatim in the system-prompt addendum (buildFocusedModeSystemAddendum).
                    // Removing it here eliminates ~8 000 chars (~2 000 tokens) of duplication.
                    const { outerHtml: _omit, ...elementMeta } = focusContext.selectedElement;
                    return `selectedElement: ${JSON.stringify(elementMeta)}`;
                })()
                : "",
            focusContext.codeSelection
                ? `codeSelection: ${JSON.stringify(focusContext.codeSelection)}`
                : "",
        ].filter(Boolean).join("\n");
    }

    // ── Artifact / section context block ────────────────────────────────────
    let artifactBlock = "";

    if (wholeArtifact) {
        // WHOLE-VERSION path (follow-ups): every file in full, never truncated.
        artifactBlock = buildWholeArtifactBlock(
            wholeArtifact,
            focusContext && focusContext.mode !== "project" ? "focused" : "evolve",
        );
    } else if (sectionContextOpts) {
        // SECTION-AWARE path: send only the containing section + page map + filtered CSS.
        const jsRaw = currentArtifacts?.js ?? "";
        const MAX_JS_CHARS = 4000;
        const jsContext = jsRaw.length > MAX_JS_CHARS
            ? jsRaw.slice(0, MAX_JS_CHARS) + "\n// [js-truncated]"
            : jsRaw;

        // Strip data-pf-id from the section HTML: they are server-infrastructure
        // annotations that the LLM must not echo back, and they waste ~4 tokens each.
        const sectionHtmlForLlm = sectionContextOpts.sectionHtml.replace(/ data-pf-id="[^"]*"/g, "");

        const parts: string[] = [
            "[Target section — context reduced for a focused edit]",
            `Page structure map: ${serializePageMap(sectionContextOpts.pageMap)}`,
            `\nTarget section HTML (do NOT change elements outside this section):\n${sectionHtmlForLlm}`,
        ];
        if (sectionContextOpts.filteredCss) {
            parts.push(`CSS relevant to this section:\n${sectionContextOpts.filteredCss}`);
        }
        if (jsContext) {
            parts.push(`Page JS (reference):\n${jsContext}`);
        }
        artifactBlock = parts.join("\n\n");
    } else if (currentArtifacts && (currentArtifacts.html || currentArtifacts.css || currentArtifacts.js)) {
        // FULL-ARTIFACT path: strip data-pf-id annotations before sending to the LLM.
        // They are server-infrastructure attributes the LLM must not echo back,
        // and removing them saves ~300–600 prompt tokens on typical pages.
        const htmlForLlm = (currentArtifacts.html ?? "").replace(/ data-pf-id="[^"]*"/g, "");
        const parts: string[] = ["[Current code — use it as the base for the change]"];
        if (htmlForLlm) parts.push(`HTML:\n${htmlForLlm}`);
        if (currentArtifacts.css) parts.push(`CSS:\n${currentArtifacts.css}`);
        if (currentArtifacts.js) parts.push(`JS:\n${currentArtifacts.js}`);
        const full = parts.join("\n\n");
        artifactBlock = full.length > MAX_ARTIFACT_CHARS
            ? full.slice(0, MAX_ARTIFACT_CHARS) + "\n...[truncated]"
            : full;
    }

    const contextBlocks = [focusBlock, artifactBlock].filter(Boolean);
    const finalUserContent = contextBlocks.length > 0
        ? `${contextBlocks.join("\n\n")}\n\n---\n${userMessage}`
        : userMessage;

    // ── History budget selection ─────────────────────────────────────────────
    const fixedChars = systemPrompt.length + finalUserContent.length + 100;
    // With the whole version the size check is assertArtifactContextFits (tokens against the
    // model's context); the version must not squeeze the history to nothing, so history keeps
    // its own cap.
    const budgetForHistory = wholeArtifact
        ? MAX_HISTORY_CHARS
        : Math.min(MAX_HISTORY_CHARS, MAX_CONTEXT_CHARS - fixedChars);

    const selected: HistoryMessage[] = [];
    let usedChars = 0;
    for (let i = normalizedHistory.length - 1; i >= 0; i--) {
        const msg = normalizedHistory[i]!;
        const cost = msg.content.length + 20;
        if (budgetForHistory > 0 && usedChars + cost > budgetForHistory) break;
        selected.unshift(msg);
        usedChars += cost;
    }

    return {
        messages: [
            { role: "system", content: systemPrompt },
            ...selected,
            { role: "user", content: finalUserContent },
        ],
        historyIncluded: selected.length,
    };
}

// ── Module-private helpers ────────────────────────────────────────────────────

function estimateTokensFromChars(chars: number): number {
    return Math.max(1, Math.ceil(chars / 4));
}
