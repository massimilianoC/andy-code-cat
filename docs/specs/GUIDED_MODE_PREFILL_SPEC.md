# Guided Mode LLM Prefill — Specification

**Version:** 1.1
**Status:** Implemented baseline; browser storage/query handoff, fallback behavior and any second brief construction are superseded by the 2026-08-18 SSOT implementation program.
**Date:** 2026-07-13
**Branch:** `feat/dashboard-lovable-chat`

> Active Vibe → Zero Effort → GodMode work must follow [SSOT_PROMPTING_AND_MODEL_ROUTING_IMPLEMENTATION_PROGRAM_2026-08-18.md](../archive/ssot/SSOT_PROMPTING_AND_MODEL_ROUTING_IMPLEMENTATION_PROGRAM_2026-08-18.md). This document remains the reference for the implemented prefill domain and fields.

---

## 1. Problem Statement

The existing Guided Mode wizard (`/launch/[projectId]`) requires the user to manually
fill in three steps (brand name, site type, objective, audience, style, contacts) before
the AI can generate anything.  Users who arrive from the VibeCore entry box have already
described their idea in free-form text — and optionally attached reference documents.  
That information is enough for an LLM to pre-populate the entire wizard automatically.

---

## 2. Goals

| Goal | Description |
|---|---|
| **Prefill** | Use one structured LLM call to extract all `GuidedLaunchInput` fields from the user's prompt + attachment metadata |
| **Feedback** | Show an animated token counter + spinner during the LLM analysis so the user perceives processing |
| **Single CTA** | When arriving from prefill, the wizard opens in "AI review" mode with a single "Process Project" button |
| **Document carry-through** | Attached files are uploaded to the project; their metadata is forwarded to the prefill LLM; the workspace can access them as project assets |
| **Linked modes** | Vibe, Guided and Project modes all share the same prompt and attachment state |
| **Graceful fallback** | If the prefill LLM call fails or is skipped, the wizard opens in its normal manual mode |

---

## 3. Architecture

```
VibeCoreEntry.tsx
 │
 ├─ Phase 1: classifying  →  POST /v1/vibecore/classify      (existing)
 ├─ Phase 2: prefilling   →  POST /v1/vibecore/prefill       (NEW)
 │   └─ animated token counter shown below form
 ├─ Phase 3: creating     →  createProject()                 (existing)
 ├─ Phase 4: uploading    →  uploadProjectAsset() × N        (existing)
 └─ Phase 5: redirecting  →  /launch/[projectId]?prefilled=1
                              └─ sessionStorage: guided_prefill_${projectId}

/launch/[projectId]
 ├─ On mount: reads guided_prefill_${projectId} from sessionStorage
 ├─ Applies draft to all form fields (all 3 steps)
 ├─ Shows "AI Pre-compiled" review card
 └─ CTA: "Process Project"  →  handleSubmit() → handleGoToWorkspace()
```

---

## 4. New Contract — `VibePrefillRequest` / `VibePrefillResponse`

Location: `packages/contracts/src/vibecore.ts`

```ts
export interface VibePrefillRequest {
    prompt: string;               // user's free-form prompt, max 2000 chars
    attachmentMeta?: AttachmentMeta[];
    templateId?: string | null;   // from VibeClassify
    formatHint?: FormatHint | null;
}

export interface VibePrefillResponse {
    draft: GuidedLaunchInput; // validated against existing zod schema
    confidence: number;           // 0.0–1.0
    skipped: boolean;             // true when classifier/LLM is disabled
}
```

`GuidedLaunchInput` is the existing schema from `packages/contracts/src/pipeline.ts`.

---

## 5. Backend — `VibePrefill` Use-Case

Location: `apps/api/src/application/use-cases/VibePrefill.ts`

### 5.1 Task key

```
vibe_intent_prefill
```

Uses the same `resolvePromptTaskSettingFromConfig` + `GetLlmCatalog` pattern as `VibeClassify`.

### 5.2 System prompt

```
You are a web project brief extractor.
Given a user's free-form description of a website project, return a
JSON object that populates a structured project brief.

Required JSON shape:
{
  "businessName": "brand or project name",
  "siteType": "landing_page|portfolio|showcase|business_site",
  "primaryGoal": "full project description and main objective (min 20 chars)",
  "audience": "target audience description (min 10 chars)",
  "tone": "communication tone (e.g. professional, playful) or null",
  "primaryCta": "main call-to-action button text or null",
  "styleHint": "visual style notes or null",
  "contactInfo": [{"key": "Email", "value": "..."}] or [],
  "styleAttributes": [] // subset of: minimal, premium, dark, bright, bold,
                        //  elegant, corporate, playful, tech, artisan, luxury, eco
}

Rules:
- Extract businessName from the prompt or use "Progetto" as fallback.
- siteType: infer from context; default to "landing_page".
- Expand primaryGoal from the prompt into a detailed description.
- contactInfo: extract any contact data mentioned (email, phone, address, social).
- styleAttributes: pick 1–3 matching attributes from the allowed list.
- Return ONLY valid JSON — no markdown fences, no extra text.
```

### 5.3 Max tokens

~~512 — the structured JSON is small and bounded.~~ Superseded: the JSON is bounded, the
reasoning a thinking model spends before it is not.

Since 2026.10.02 both calls of this layer — `vibe_intent_classify` and `vibe_intent_prefill` —
send `max_tokens = clamp(task setting, 24 000, 32 000)` (`apps/api/src/application/llm/zeroEffortBudget.ts`).
It is a ceiling, not a spend: a model without reasoning still stops after its few hundred or few
thousand tokens of JSON. The floor sits over the operator setting because task settings saved by
older releases (256 for classify, 6 000 for prefill, from the admin Guided Mode page) override the
code defaults. An answer cut off by `max_tokens` is still parsed: the prefill closes the truncated
JSON and flags the brief as partial, the classifier repairs it with `jsonrepair`.

### 5.4 Validation

The raw LLM output is parsed and validated against `guidedLaunchSchema` (zod).
If validation fails, default fallback values are applied so the call never hard-fails.

---

## 6. Route

```
POST /v1/vibecore/prefill    (auth-protected)

Body: VibePrefillRequest
Response: VibePrefillResponse
```

---

## 7. Frontend — Token Counter

Location: `VibeCoreEntry.tsx`

During `phase === "prefilling"`, a `setInterval` increments a fake `tokenCount` state every
80 ms by a random amount (8–45), simulating active token consumption. Shown as:

```
● Analisi AI in corso…   ~1,234 token
```

Light grey text (`rgba(255,255,255,0.38)`), 11px, below the submit button, disappears
when the phase ends.

---

## 8. Frontend — Launch Page AI Review Mode

Location: `/launch/[projectId]`

When `?prefilled=1` is present in the query:

1. Read `guided_prefill_${projectId}` from `sessionStorage`.
2. Parse → apply to form state (all fields including `contactFields` and `styleAttributes`).
3. Set `isPrefilled = true`.
4. Render a compact AI review card instead of the step wizard, showing:
   - Brand name, site type badge, style attributes
   - Primary goal (truncated to 3 lines)
   - Audience
   - Contact fields (if any)
5. Two CTAs:
   - **"Process Project"** (primary): calls `handleSubmit()` then `handleGoToWorkspace()`
   - **"Modifica"** (outline): sets `isPrefilled = false` to fall back to the step wizard

---

## 9. Session-Storage Key Contract

```
guided_prefill_${projectId}   →   JSON.stringify(GuidedLaunchInput)
```

- Scope: `sessionStorage` (cleared on tab close; no cross-tab leakage).
- The launch page removes the key after reading it to prevent stale data.

---

## 10. Document Carry-Through

Files attached in `VibeCoreEntry`:

1. Their metadata (filename, mimeType, sizeBytes) is forwarded to the prefill LLM call.
2. The actual files are uploaded to the project via `uploadProjectAsset` (existing).
3. The workspace (`/workspace/[projectId]`) can then access them through the project's
   asset library (`listProjectAssets`).

No additional piping is needed — the LLM workspace context already includes project assets.

---

## 11. Fallback Behaviour

| Condition | Behaviour |
|---|---|
| Prefill LLM disabled in config | Skip prefill; navigate directly to `/launch` without `?prefilled=1` |
| Prefill returns `skipped: true` | Same as above |
| JSON parse / zod validation fails | Log warning; use partial defaults; proceed |
| `sessionStorage` unavailable | Navigate to `/launch` without `?prefilled=1` |
| No prefill data on launch page | Show normal manual wizard |

---

## 12. Non-Functional

- The prefill LLM call is fire-and-forget safe: if it takes > 8 s, the UI still shows
  the token counter and waits.
- No new DB collections or domain entities needed.
- The feature is additive: Guided Mode's manual mode is untouched.

---

## 13. Canonical preset context and expressive brief contract (v1.1)

`VibeClassify` and `VibePrefill` consume the same canonical context generated from
`PRESET_CATALOG` by `application/prompting/vibePresetCatalog.ts`. The AI selection catalog
contains every censused preset, including specialist presets hidden from ordinary catalog UI.
UI visibility (`isActive`) must not be reused as an intent-matching policy.

Persisted superadmin system-template overrides are customization prefixes. The API always appends
the current canonical catalog and output contract, so a legacy override cannot silently restore an
obsolete website-only schema or remove newly supported presets and fields.

The Guided Mode draft additionally carries:

- `sourceRequest` — verbatim authority boundary for the original request;
- `projectSummary`, `contentStructure`, `contentRequirements`;
- `functionalRequirements`, `interactionModel`, `visualDirection`;
- `successCriteria`, `constraints`, `mustAvoid`.

The normalized brief emits these as separate semantic sections. Inferred content is additive only:
it may clarify incomplete information but cannot weaken, remove, or contradict explicit user facts,
preferences, requirements, or prohibitions. If a conflict exists, `[SOURCE_REQUEST]` wins.
The `zero_effort_optimize` task (storage key frozen — see `PlatformConfig.ts`) always appends the
same preservation contract even when an operator has configured a custom system template,
preventing the optimization pass from degrading the brief.

Template and preset selection is performed exclusively by the LLM configured for
`vibe_intent_classify` and `vibe_intent_prefill`. There is no keyword, regex or
deterministic matcher anywhere in the selection path, and no post-hoc override of the
model's answer.

Both tasks receive the same CANONICAL PRESET SELECTION CONTRACT, built by
`application/prompting/vibePresetCatalog.ts` and appended AFTER any superadmin
`systemTemplate` override so a persisted legacy override cannot restore obsolete
selection semantics. The contract carries: an ordered five-step selection procedure,
attachment signal rules, and one annotated rendering of the complete preset catalog with
per-preset SELECT WHEN / DO NOT SELECT WHEN / NOT TO BE CONFUSED WITH clauses.

A game or XR preset requires concrete gameplay mechanic evidence (score, lives, HUD,
player character, controls, win/lose, retry, core loop). Marketing-website craft
vocabulary — interactive, micro-interactions, kinetic, animated, immersive, engaging,
Awwwards-level — never selects a game or XR preset on its own. Symmetrically, an
explicitly named web deliverable and a web production stack (React, Tailwind, Framer
Motion, GSAP, Lenis) anchor toward the web presets and are not downgraded by animation
language.

In VibePrefill the prefill LLM's own `presetId` is trusted directly once validated
against the catalog. The upstream VibeClassify result is injected as authoritative
context via the `Detected template` block and is used as a code-level fallback only when
the prefill LLM emits nothing usable or collapses a specific classification into the
generic `neutral` preset. Missing or invalid classification falls back to `neutral`,
never `landing`.

When no LLM call is possible (no active provider, missing API key, provider error,
network exception) the classifier returns `templateId: null, skipped: true`. It never
guesses a template.

---

## 14. Terminology (2026-08-18 rebrand)

"Zero Effort" is now branded **Guided Mode**; "God Mode" (the destination editing screen) is now
branded **Workspace** (route `/workspace/[projectId]`, unchanged); a third entry mode, **Project
Mode**, maps onto the app's existing blank-project-creation path. See
`docs/project/PRODUCT_VISION.md` for the full Vibe / Guided / Project terminology. Three
`PlatformConfig` storage keys (`zero_effort_optimize`, `zero_effort_generate`,
`god_mode_generate`) are intentionally NOT renamed — they are live production Mongo keys; only
their surrounding labels and the local TypeScript constant names referencing them changed.
