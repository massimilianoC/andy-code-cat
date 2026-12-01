/**
 * Prompt Task Registry — single source of truth for "what default text does task X run
 * with, and which part of it (if any) can a superadmin override".
 *
 * This is a READ-ONLY descriptive catalog, not a resolution engine: it never decides what
 * prompt actually runs at request time (that remains `resolvePromptTaskSettingFromConfig`
 * in PlatformConfig.ts). It exists so the admin UI can show operators the real default text
 * and a real default-text hash instead of a hand-maintained copy that drifts from the
 * backend (see ZERO_EFFORT_PREFILL_SPEC / two production incidents this PR fixes).
 *
 * HARD RULE: every `defaultText` below must resolve to a value imported from the file that
 * actually builds/owns that prompt. Never restate prompt text as a new string literal here —
 * a single violation of that rule defeats the entire purpose of this registry.
 */
import type { PipelineStage } from "@andy-code-cat/contracts";
import { DEFAULT_PROMPT_TASK_SETTINGS } from "../../domain/entities/PlatformConfig";
import { buildClassifySystemPrompt } from "../use-cases/VibeClassify";
import { VIBE_PREFILL_SYSTEM_PROMPT, VIBE_PREFILL_DATA_DASHBOARD_SYSTEM_PROMPT } from "../use-cases/VibePrefill";
import { DEFAULT_OPTIMIZE_USER_PROMPT_SYSTEM_TEMPLATE } from "./optimizeUserPromptInstruction";
import { DEFAULT_OPTIMIZE_IMAGE_PROMPT_SYSTEM_TEMPLATE } from "./optimizeImagePromptInstruction";
import { DEFAULT_SUGGEST_IMAGE_IDEA_SYSTEM_TEMPLATE } from "./buildSuggestImageIdeaInstruction";
import { DEFAULT_DRAFT_TEMPLATE_MODEL_SYSTEM_TEMPLATE } from "./draftProjectTemplateInstruction";

export type PromptSlotEditability =
    | "platform"
    | "superadmin"
    | "project-owner"
    | "model-catalog"
    | "preset-catalog"
    | "filesystem"
    | "request";

export type PromptSlotStore =
    | "code"
    | "governanceByProduct.promptTemplates"
    | "governanceByProduct.promptTaskSettings.systemTemplate"
    | "project_presets.outputSpec"
    | "llm_catalog.promptTemplate"
    | "llm_prompt_configs.prePromptTemplate"
    | "brand_assets"
    | "filesystem:docs/skills/template-skills"
    | "runtime";

export interface PromptSlotDescriptor {
    id: string;
    key: string;
    label: string;
    description: string;
    editableBy: PromptSlotEditability;
    store: PromptSlotStore;
}

/**
 * Describes how a task participates in model routing / the future `PipelineRun` model lock
 * (see docs/archive/ssot/SSOT_PROMPTING_AND_MODEL_ROUTING_IMPLEMENTATION_PROGRAM_2026-08-18.md).
 * Purely descriptive metadata today: nothing resolves against this yet (that's later SSOT
 * increments, U2 onward). `excludeProviders` mirrors what the real resolver call site already
 * does — it is not itself a new enforcement point.
 */
export interface PromptTaskRouting {
    /** true if a future PipelineRun model lock should govern this task's provider/model. */
    honoursPipelineLock: boolean;
    /** Matching PipelineStage (packages/contracts/src/pipelineRun.ts), when one exists today. */
    stage?: PipelineStage;
    requiredCapability?: "chat" | "vision" | "image_generation";
    /** true when this task's `systemTemplate` slot is never read to build an actual LLM
     *  prompt — the task key exists purely to carry provider/model routing settings. */
    routingOnly: boolean;
    /** Providers the real resolver call site excludes today, as observed in code. */
    excludeProviders?: readonly string[];
}

export interface PromptTaskDescriptor {
    key: string;
    label: string;
    group: "vibecore" | "guided" | "enrichment" | "authoring" | "media" | "didactic";
    slots: readonly PromptSlotDescriptor[];
    /** id of the slot in `slots` that maps to this task's `promptTaskSettings.systemTemplate`. Undefined when that field is never read by the backend for this task (routing-only task). */
    operatorSlotId?: string;
    defaultText: () => string;
    routing: PromptTaskRouting;
}

const CANONICAL_CATALOG_SLOT_DESCRIPTION =
    "The live annotated preset catalog and mandatory selection procedure (built by " +
    "buildCanonicalPresetSelectionRules in vibePresetCatalog.ts). Always appended after the " +
    "operator instruction above; it is the sole selection authority and cannot be removed or " +
    "reordered by an override.";

function instructionSlot(): PromptSlotDescriptor {
    return {
        id: "instruction",
        key: "systemTemplate",
        label: "System instruction",
        description: "Superadmin-editable system prompt override. Empty means the platform default (defaultText) is used verbatim.",
        editableBy: "superadmin",
        store: "governanceByProduct.promptTaskSettings.systemTemplate",
    };
}

export const PROMPT_TASK_REGISTRY: readonly PromptTaskDescriptor[] = [
    {
        key: "optimize_user_prompt",
        label: "Brief Optimization",
        group: "guided",
        operatorSlotId: "instruction",
        slots: [instructionSlot()],
        defaultText: () => DEFAULT_OPTIMIZE_USER_PROMPT_SYSTEM_TEMPLATE,
        // OptimizeUserPrompt.ts resolves via resolveModelSelection's "optimizer-cascade"
        // profile, which does not exclude lmstudio (unlike the vibe-cascade profile).
        routing: { honoursPipelineLock: true, stage: "optimize", routingOnly: false },
    },
    {
        key: "optimize_image_prompt",
        label: "Image Prompt Optimization",
        group: "media",
        operatorSlotId: "instruction",
        slots: [instructionSlot()],
        defaultText: () => DEFAULT_OPTIMIZE_IMAGE_PROMPT_SYSTEM_TEMPLATE,
        // OptimizeImagePrompt.ts hand-rolls its own cascade (not resolveModelSelection) and
        // bills against capability "chat" (text-only prompt rewriting, not real image
        // generation/vision) — standalone, not part of the Vibe -> GodMode text chain.
        routing: { honoursPipelineLock: false, routingOnly: false },
    },
    {
        key: "suggest_image_direction",
        label: "Image Direction Suggestion",
        group: "media",
        operatorSlotId: "instruction",
        slots: [instructionSlot()],
        defaultText: () => DEFAULT_SUGGEST_IMAGE_IDEA_SYSTEM_TEMPLATE,
        // SuggestProjectImageIdea.ts: same shape as optimize_image_prompt — standalone
        // cascade, capability "chat", not part of the Vibe -> GodMode chain.
        routing: { honoursPipelineLock: false, routingOnly: false },
    },
    {
        key: "draft_template_model",
        label: "AI Template Drafter",
        group: "authoring",
        operatorSlotId: "instruction",
        slots: [instructionSlot()],
        defaultText: () => DEFAULT_DRAFT_TEMPLATE_MODEL_SYSTEM_TEMPLATE,
        // DraftProjectTemplate.ts: standalone authoring tool, unrelated to Vibe -> GodMode.
        routing: { honoursPipelineLock: false, routingOnly: false },
    },
    {
        key: "zero_effort_optimize",
        label: "Zero Effort — Brief Optimization",
        group: "guided",
        operatorSlotId: "instruction",
        // Shares the exact same instruction builder/default text as optimize_user_prompt —
        // buildOptimizeUserPromptRequest() is invoked with whichever taskKey the caller
        // resolved settings against; the default text is identical either way.
        slots: [instructionSlot()],
        defaultText: () => DEFAULT_OPTIMIZE_USER_PROMPT_SYSTEM_TEMPLATE,
        // Same OptimizeUserPrompt.ts call site/cascade as optimize_user_prompt.
        routing: { honoursPipelineLock: true, stage: "optimize", routingOnly: false },
    },
    {
        key: "zero_effort_generate",
        label: "Zero Effort — Generation (routing only)",
        group: "guided",
        // Verified: `zero_effort_generate`'s systemTemplate is only ever echoed back by the
        // /pipelines/zero-effort/config route (provider/model routing info) and is never
        // read to build an actual LLM system prompt anywhere in apps/api/src.
        operatorSlotId: undefined,
        slots: [],
        defaultText: () => "",
        routing: { honoursPipelineLock: true, stage: "generate", routingOnly: true },
    },
    {
        key: "enrich_document",
        label: "Document Enrichment (routing only)",
        group: "enrichment",
        // Verified: AssetEnrichmentPipeline.ts reads this task's provider/model only; the
        // actual document-brief prompt is built by buildDocumentBriefPrompt() and never
        // consults taskSettings.systemTemplate.
        operatorSlotId: undefined,
        slots: [],
        defaultText: () => "",
        // Live enrichment call that a future pipeline lock would govern; no matching
        // PipelineStage exists in the current contract union — left undefined rather than
        // inventing one.
        routing: { honoursPipelineLock: true, routingOnly: true },
    },
    {
        key: "enrich_image",
        label: "Image Enrichment (routing only)",
        group: "enrichment",
        // Verified: same as enrich_document — provider/model routing only.
        operatorSlotId: undefined,
        slots: [],
        defaultText: () => "",
        routing: { honoursPipelineLock: true, routingOnly: true },
    },
    {
        key: "vibe_intent_classify",
        label: "VibeCore — Intent Classifier",
        group: "vibecore",
        operatorSlotId: "instruction",
        slots: [
            instructionSlot(),
            {
                id: "catalog",
                key: "catalog",
                label: "Canonical preset selection contract",
                description: CANONICAL_CATALOG_SLOT_DESCRIPTION,
                editableBy: "platform",
                store: "code",
            },
        ],
        defaultText: buildClassifySystemPrompt,
        // VibeClassify.ts resolves via resolveModelSelection's "vibe-cascade" profile, which
        // explicitly excludes lmstudio from its fallback chain (see modelSelection.ts).
        routing: {
            honoursPipelineLock: true,
            stage: "vibe_classify",
            routingOnly: false,
            excludeProviders: ["lmstudio"],
        },
    },
    {
        key: "vibe_intent_prefill",
        label: "VibeCore — Prefill Brief (website)",
        group: "vibecore",
        operatorSlotId: "shape",
        slots: [
            {
                id: "shape",
                key: "systemTemplate",
                label: "Brief JSON shape & rules",
                description: "Superadmin-editable system prompt override. The backend always prepends the authoritative JSON shape/schema first and demotes this override to an advisory suffix, so it can add emphasis but never narrow the required field list.",
                editableBy: "superadmin",
                store: "governanceByProduct.promptTaskSettings.systemTemplate",
            },
        ],
        defaultText: () => VIBE_PREFILL_SYSTEM_PROMPT,
        // VibePrefill.ts resolves via the same "vibe-cascade" profile as VibeClassify.ts
        // (byte-identical logic per modelSelection.ts's module doc) — same lmstudio exclusion.
        routing: {
            honoursPipelineLock: true,
            stage: "vibe_prefill",
            routingOnly: false,
            excludeProviders: ["lmstudio"],
        },
    },
    {
        // Not a real DEFAULT_PROMPT_TASK_SETTINGS key — a read-only sibling entry so the
        // data-dashboard prefill default text is reachable through the same registry without
        // inventing a parallel "variants" resolution engine for this PR.
        key: "vibe_intent_prefill:data_dashboard",
        label: "VibeCore — Prefill Brief (data dashboard variant)",
        group: "vibecore",
        operatorSlotId: undefined,
        // No operator-editable slot exists (this variant has no matching
        // promptTaskSettings key), but the text genuinely IS dispatched to the LLM — it is
        // not routing-only. A platform/code-owned slot makes that explicit instead of
        // leaving an empty `slots` array that would misrepresent it as routing-only.
        slots: [
            {
                id: "shape",
                key: "systemTemplate",
                label: "Brief JSON shape & rules (data dashboard)",
                description: "Platform-defined system prompt for the data-dashboard prefill variant. Not superadmin-editable — this variant has no matching promptTaskSettings key; the text is fixed in code (VIBE_PREFILL_DATA_DASHBOARD_SYSTEM_PROMPT).",
                editableBy: "platform",
                store: "code",
            },
        ],
        defaultText: () => VIBE_PREFILL_DATA_DASHBOARD_SYSTEM_PROMPT,
        // Same VibePrefill.ts call site/cascade as vibe_intent_prefill.
        routing: {
            honoursPipelineLock: true,
            stage: "vibe_prefill",
            routingOnly: false,
            excludeProviders: ["lmstudio"],
        },
    },
    {
        key: "vibe_mode_generate",
        label: "Vibe Mode — Final Generation (routing only)",
        group: "guided",
        // Verified: only echoed by /pipelines/zero-effort/config; never read as a prompt.
        operatorSlotId: undefined,
        slots: [],
        defaultText: () => "",
        routing: { honoursPipelineLock: true, stage: "generate", routingOnly: true },
    },
    {
        key: "god_mode_generate",
        label: "Guided Mode — Final Generation (routing only)",
        group: "guided",
        // Verified: only echoed by /pipelines/zero-effort/config; never read as a prompt.
        operatorSlotId: undefined,
        slots: [],
        defaultText: () => "",
        routing: { honoursPipelineLock: true, stage: "generate", routingOnly: true },
    },
    {
        key: "didactic_knowledge_generate",
        label: "Didactic — Knowledge Generation (unused)",
        group: "didactic",
        // Verified: no call site resolves promptTaskSettings for this key at all today.
        operatorSlotId: undefined,
        slots: [],
        defaultText: () => "",
        // Not a live call site today (dead/unused) — no future pipeline lock has anything
        // to govern yet.
        routing: { honoursPipelineLock: false, routingOnly: true },
    },
    {
        key: "didactic_ask",
        label: "Didactic — Ask (unused)",
        group: "didactic",
        // Verified: no call site resolves promptTaskSettings for this key at all today.
        operatorSlotId: undefined,
        slots: [],
        defaultText: () => "",
        routing: { honoursPipelineLock: false, routingOnly: true },
    },
];

// Fail loudly in dev/test if a DEFAULT_PROMPT_TASK_SETTINGS key is ever added without a
// matching registry entry — the anti-drift contract this file exists for.
const registeredKeys = new Set(PROMPT_TASK_REGISTRY.map((task) => task.key));
for (const taskKey of Object.keys(DEFAULT_PROMPT_TASK_SETTINGS)) {
    if (!registeredKeys.has(taskKey)) {
        throw new Error(`taskPromptRegistry.ts is missing a PROMPT_TASK_REGISTRY entry for DEFAULT_PROMPT_TASK_SETTINGS key "${taskKey}"`);
    }
}

/**
 * Fails loudly if a task's routing classification is internally inconsistent: a routingOnly
 * task must never carry an operator slot (nothing superadmin-editable can exist for a
 * settings field that is never read to build a prompt), and a non-routingOnly task must
 * always declare at least one slot (otherwise its default text is unreachable / unexplained
 * through the registry). Exported (not just run inline) so tests can exercise it against a
 * deliberately-broken array without mutating the real registry.
 */
export function assertRoutingConsistency(registry: readonly PromptTaskDescriptor[]): void {
    for (const task of registry) {
        if (task.routing.routingOnly && task.operatorSlotId !== undefined) {
            throw new Error(`taskPromptRegistry: "${task.key}" is routingOnly but declares operatorSlotId`);
        }
        if (!task.routing.routingOnly && task.slots.length === 0) {
            throw new Error(`taskPromptRegistry: "${task.key}" is not routingOnly but has no slots`);
        }
    }
}

assertRoutingConsistency(PROMPT_TASK_REGISTRY);

export function getTaskDescriptor(key: string): PromptTaskDescriptor | undefined {
    return PROMPT_TASK_REGISTRY.find((task) => task.key === key);
}
