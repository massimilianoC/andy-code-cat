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

import { type LlmFocusContext, type LlmStructuredResponse } from "@andy-code-cat/contracts";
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
        "- Return ONLY one raw JSON object — no markdown fences, no prose before or after the JSON.",
        "- Required keys: chat (with summary, bullets, nextActions) and artifacts (with html, css, js).",
        "- For every new image/background/logo/avatar/decorative visual, use asset://media/<lowercase-kebab-key> in HTML/CSS and add a matching mediaManifest request.",
        "- Add data-media-key=\"<same-key>\" to the HTML element that owns each media placeholder. For CSS backgrounds, put data-media-key on the element targeted by the background rule.",
        "- mediaManifest.version must be media-manifest-v1. Each request needs key, kind, role, sourceStrategy, semanticQuery, alt, and priority.",
        "- Keep mediaManifest semantic and provider-agnostic: write search intent and optional generationPrompt, never provider API syntax.",
        "- Never emit random/provider image URLs such as loremflickr.com, picsum.photos, pexels.com, pixabay.com, or unsplash.com in new artifacts.",
        "- These media placeholder rules are non-editable platform rules and override any earlier editable project template, model template, governance prompt, or request prompt that suggests direct stock/provider image URLs.",
        "",
        "## MEDIA CONTRACT (how to declare images)",
        "For EVERY image, background, logo, avatar, or decorative visual the page needs:",
        "1. In HTML/CSS, reference it ONLY via the placeholder asset://media/<key> and add data-media-key=\"<key>\" to the owning element. The backend replaces the placeholder with a real persisted image URL — never invent a URL.",
        "2. Add ONE matching entry in mediaManifest.requests[] that describes WHAT the image must represent (its intent), so the backend can fetch a relevant stock photo.",
        "Each manifest request fields:",
        "- key: same kebab-case key used in asset://media/<key> and data-media-key.",
        "- kind: image | background | logo | icon | avatar | decorative.",
        "- role: hero | section | card | gallery | testimonial | avatar | background | logo | icon | decorative.",
        "- sourceStrategy: use \"stock\" (or \"auto\"). Other strategies are not active yet.",
        "- semanticQuery: a short, provider-agnostic search phrase describing the subject (e.g. \"modern acoustic panels on studio wall\"). This is the MOST important field — it drives the actual fetch.",
        "- alt: human-readable accessible description of the image.",
        "- priority: integer; higher = more important (hero first).",
        "- width/height or aspectRatio: include when the layout implies a specific shape.",
        "- context (optional): { pageSection, nearbyHeading, nearbyText, brandTone } to sharpen relevance.",
        "Quality rules: prefer a few strong, intentful images over many vague ones. Mark purely ornamental images as decorative. Do not request text-in-image.",
        "Minimal example (shape only):",
        '{ "version": "media-manifest-v1", "requests": [ { "key": "hero-main", "kind": "background", "role": "hero", "sourceStrategy": "stock", "semanticQuery": "bright modern design studio workspace", "alt": "Bright modern design studio", "priority": 10, "width": 1600, "height": 900 } ] }',
        "Place mediaManifest at the TOP LEVEL of the JSON, as a sibling of chat and artifacts — NOT inside artifacts.",
        "",
        `- TOTAL OUTPUT MUST stay under ${maxTok.toLocaleString("en-US")} tokens. Target 8000–32000 tokens for typical requests, up to budget for large/complex outputs. Never repeat the entire artifact if only a small change is needed.`,
        "- For chat-preview artifact generation, target roughly 24000–32000 completion tokens total (thinking + final JSON/artifacts) for most requests. Use larger budgets only when artifact complexity genuinely requires it.",
        "- HTML target: under 30 KB. Factor repeated visual blocks into CSS classes rather than duplicating markup.",
        "- Keep artifacts concise and functional; avoid unnecessary boilerplate.",
        "- artifacts.css and artifacts.js must be plain code strings without <style> or <script> wrappers.",
        "- Use standard single-backslash JSON escaping: \\\" for quotes inside HTML, \\n for newlines. Never double-escape.",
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

export type ArtifactView = { html: string; css: string; js: string };

/**
 * The version as the model sees it: `data-pf-id` annotations are platform attributes on stored
 * HTML (htmlIdInjector), which the model must not echo back.
 */
export function artifactViewOf(artifacts: { html?: string; css?: string; js?: string }): ArtifactView {
    return {
        html: (artifacts.html ?? "").replace(/ data-pf-id="[^"]*"/g, ""),
        css: artifacts.css ?? "",
        js: artifacts.js ?? "",
    };
}

/**
 * The whole current version for a follow-up (FOCUSED_EDIT_SPEC.md "Whole-version context"): every
 * file in full, plain text, one labelled block each. Never cut — a version too large for the
 * model is refused by assertArtifactContextFits instead.
 */
export function buildWholeArtifactBlock(view: ArtifactView): string {
    const parts = ["[Codice attuale — versione COMPLETA, non troncata: evolvila e restituisci l'artifact intero aggiornato]"];
    for (const file of ["html", "css", "js"] as const) {
        if (!view[file]) continue;
        parts.push(`=== ${file} ===\n${view[file]}\n=== end ${file} ===`);
    }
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
     * A follow-up on an existing version: that version, whole, as the model sees it. When set it is
     * sent in full at the head of the last user message and `currentArtifacts` is ignored.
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
            "[Focus Context — modifica solo il target indicato e preserva il resto]",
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
        artifactBlock = buildWholeArtifactBlock(wholeArtifact);
    } else if (sectionContextOpts) {
        // SECTION-AWARE path: send only the containing section + page map + filtered CSS.
        const jsRaw = currentArtifacts?.js ?? "";
        const MAX_JS_CHARS = 4000;
        const jsContext = jsRaw.length > MAX_JS_CHARS
            ? jsRaw.slice(0, MAX_JS_CHARS) + "\n// [js-troncato]"
            : jsRaw;

        // Strip data-pf-id from the section HTML: they are server-infrastructure
        // annotations that the LLM must not echo back, and they waste ~4 tokens each.
        const sectionHtmlForLlm = sectionContextOpts.sectionHtml.replace(/ data-pf-id="[^"]*"/g, "");

        const parts: string[] = [
            "[Sezione target — contesto ottimizzato per focused-edit]",
            `Mappa struttura pagina: ${serializePageMap(sectionContextOpts.pageMap)}`,
            `\nHTML sezione target (NON modificare altri elementi fuori da questa sezione):\n${sectionHtmlForLlm}`,
        ];
        if (sectionContextOpts.filteredCss) {
            parts.push(`CSS rilevante per questa sezione:\n${sectionContextOpts.filteredCss}`);
        }
        if (jsContext) {
            parts.push(`JS pagina (riferimento):\n${jsContext}`);
        }
        artifactBlock = parts.join("\n\n");
    } else if (currentArtifacts && (currentArtifacts.html || currentArtifacts.css || currentArtifacts.js)) {
        // FULL-ARTIFACT path: strip data-pf-id annotations before sending to the LLM.
        // They are server-infrastructure attributes the LLM must not echo back,
        // and removing them saves ~300–600 prompt tokens on typical pages.
        const htmlForLlm = (currentArtifacts.html ?? "").replace(/ data-pf-id="[^"]*"/g, "");
        const parts: string[] = ["[Codice attualmente generato — usalo come base per evoluzioni]"];
        if (htmlForLlm) parts.push(`HTML:\n${htmlForLlm}`);
        if (currentArtifacts.css) parts.push(`CSS:\n${currentArtifacts.css}`);
        if (currentArtifacts.js) parts.push(`JS:\n${currentArtifacts.js}`);
        const full = parts.join("\n\n");
        artifactBlock = full.length > MAX_ARTIFACT_CHARS
            ? full.slice(0, MAX_ARTIFACT_CHARS) + "\n...[troncato]"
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
