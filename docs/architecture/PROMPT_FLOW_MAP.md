# Prompt flow map: every path to an LLM, and is it one pipeline?

Scope: `apps/api`, `apps/web`, `packages/contracts` at `feat/kiosk-guide-project`. Read-only review on
2026-12-08. While I was reading, the uncommitted edits were committed as `c2d8d29`. The line numbers
below are from the files as they now stand. Every claim carries a `file:line`. Paths are relative to
`apps/api/src` unless they start with `apps/web` or `docs`.

> **Re-measured 2026-12-11** in [SSOT_REAUDIT_2026-12-11.md](../audits/SSOT_REAUDIT_2026-12-11.md) §2, at
> `develop` `13598044`. No new path or builder was added. All 16 provider calls now go through
> `ProviderGateway`, which applies the spend gate and writes one ledger row per attempt. The §7.2 steps 2–6 are
> still open. One correction to §0 point 5: didactic still hard-codes a `Bearer` header and does not use
> `providerAuth`. The line numbers below are those of 2026-12-08.

## 0. Verdict in five lines

1. **There is one real layered pipeline, and only one.** `ResolvePromptExecution` builds the layers
   and `composeSystemPromptWithLayers` joins them in registry order
   (`application/use-cases/ResolvePromptExecution.ts:425`, `application/llm/systemPromptComposer.ts:31`).
   It serves the workspace chat turn, the focused edit, the background generate step, the background
   workspace turn, the Arcade "improve" turn and the prompt-preview dry run. For those flows the
   documented sequence is the sequence that runs, and every layer is recorded in the trace.
2. **Every other LLM call builds its own system prompt.** That is 11 builders and 15 distinct
   system-prompt texts. None of them touches the registry, so none produces a layer trace.
3. **Model routing is decided in 7 places**, using 3 cascade algorithms, a run lock, 2 env- or
   task-only resolvers and the browser.
4. **The same layer is built differently depending on the flow.** Layer D has 3 budgets and 2
   builders. Layer X has 2 gating rules. Style (C) has 4 builders. The brief has 2 copies that can
   differ. The guidelines are placed in 3 different ways.
5. **Journal and cost ledger are per-flow code.** Five call sites write the journal after the
   call. Two flows (suggest-image, the free-text half of the image packet) write no ledger entry,
   and seven private `resolveAuthHeader` copies exist.
   *Resolved 2026-12-08 (§7.2 step 1, `feat/cost-ledger-ssot`): every call journals with
   `createPending` before dispatch (a post-call `create` remains only for refusals that dispatch
   nothing), every call writes one ledger row through `CostTransactionService`, the ledger is the
   only cost source (COST_TRANSACTION_LEDGER_SPEC.md §0), and every flow uses `providerAuth`. The
   calls are still per-flow code: one dispatch for all flows is §7.2 step 8.*

So the owner's concern holds outside the generation core. The generation core itself was cleaned up
by the SSOT program (I0–I15).

## 1. Inventory of LLM call sites

There are 17 `fetch` calls to a provider, in 12 use cases. All text calls share only
`buildChatCompletionRequestBody` (`application/llm/chatRequestAdapter.ts`).

| # | Flow | UI trigger | Route | Use case | fetch |
|---|---|---|---|---|---|
| 1 | Vibe classify | Home composer `apps/web/components/dashboard/VibeCoreEntry.tsx:688`; background run step | `POST /vibecore/classify` (`presentation/http/routes/vibecoreRoutes.ts:209`) | `VibeClassifyStage` → `VibeClassify` | `application/use-cases/VibeClassify.ts:292` |
| 2 | Vibe prefill (brief) | `VibeCoreEntry.tsx:782`; background run step | `POST /vibecore/prefill` (`vibecoreRoutes.ts:261`) | `VibePrefillStage` → `VibePrefill` | `VibePrefill.ts:798` |
| 3 | Vibe prefill "proposal" | Arcade "Sorprendimi" `apps/web/app/arcade/page.tsx:504` (`variant: "proposal"`); kiosk owner `apps/web/app/k/[slug]/page.tsx` (the kiosk as guide); kiosk guest `POST /kiosks/:slug/guest-proposals` (`KioskGuestCreation.propose`, the server composes the request) | same | same, `variant` | same |
| 4 | Background Vibe run: read links (no LLM) → classify → brief → launch → generate | Home `VibeCoreEntry.tsx:407`, Arcade `arcade/page.tsx:540` | `POST /background-runs` (`backgroundRunRoutes.ts:127`) | `application/background/VibeBackgroundRunSteps.ts:211,250,316,337` | rows 1, 2 and 5 |
| 5 | Workspace chat turn (generate / evolve) | Workspace send; auto-send of the canonical brief | `POST /llm/chat-preview[/stream]` (`llmRoutes.ts:357,376`) | `GenerateArtifact` → `ResolvePromptExecution` | `GenerateArtifact.ts:580,675` |
| 6 | Focused edit / locate | Workspace element or code selection (`focusContext.mode ≠ project`) | same | same; Layer Q on | same |
| 7 | Background workspace turn / Arcade improve | `apps/web/lib/workspace/workspaceTurnRequest.ts:75`; `components/arcade/ArcadeImproveSheet.tsx:21` | `POST /projects/:id/background-runs/turn` (`backgroundRunRoutes.ts:221`) | `WorkspaceTurnRunSteps.ts:134` → `GenerateArtifact` | same |
| 8 | Prompt preview (dry run, no call) | Workspace Prompt tab | `GET /llm/prompt-preview` (`llmRoutes.ts:297`) | `ResolvePromptExecution` | — |
| 9 | Optimize user prompt (initial / follow-up) | Workspace "optimize" `apps/web/app/workspace/[projectId]/page.tsx:2969` | `POST /llm/optimize-prompt[/stream]` (`llmRoutes.ts:156,208`) | `OptimizeUserPrompt` | `OptimizeUserPrompt.ts:633,731` |
| 10 | Didactic knowledge | Workspace didactic panel | `POST /didactic/knowledge/generate` (`didacticRoutes.ts:167`) | `GenerateDidacticKnowledge` | `GenerateDidacticKnowledge.ts:203` |
| 11 | Didactic ask | same | `POST /didactic/ask/stream` (`didacticRoutes.ts:204`) | `AskDidacticQuestion.streamTokens` | `AskDidacticQuestion.ts:174` (`:91` is an unused non-stream copy) |
| 12 | Image idea suggestion | Asset panel | `POST /assets/suggest-image` (`projectAssetRoutes.ts:461`) | `SuggestProjectImageIdea` | `application/prompting/SuggestProjectImageIdea.ts:195` |
| 13 | Image prompt optimisation | Inside image generation | `POST /assets/generate-image` (`projectAssetRoutes.ts:513`) | `GenerateProjectImage` → `OptimizeImagePrompt` | `OptimizeImagePrompt.ts:187` |
| 14 | Image generation (images endpoint) | same | same | `GenerateProjectImage` → `generateImageWithSiliconFlow` | `application/media/generateImageWithSiliconFlow.ts:118` |
| 15 | Document enrichment (brief, dataset appendix) | Asset upload, brand document upload | `projectAssetRoutes.ts:367`, `:880`; `userProfileRoutes.ts:271`; `adminRoutes.ts:981` | `AssetEnrichmentPipeline` / `EnrichBrandDocument` → `DocumentBriefExtractor` | `DocumentBriefExtractor.ts:385,478` |
| 16 | Image enrichment (vision) | same | same | `AssetEnrichmentPipeline` → `ImageAnalyzer` | `ImageAnalyzer.ts:147` |
| 17 | Template draft | Admin preset workbench | `POST /admin/preset-registry/draft` (`adminRoutes.ts:353`) | `DraftProjectTemplate` | `DraftProjectTemplate.ts:153` |

Beyond the expected list:

- **Image vision analysis** (row 16) and the **dataset appendix** (inside row 15).
- **`GenerateSectionedArtifact`** (plan → per-section fan-out). It is wired only from
  `scripts/fanout-probe.ts:195` and is not a live path. It is a future second generation engine with
  its own `SectionLlmDispatcher`.
- **Zero Effort and God mode have no LLM call of their own.** Zero Effort is prefill, then the
  launch wizard (`apps/web/app/launch/[projectId]/page.tsx:869,916` → `POST
  /pipeline/launch-workspace`), then row 5. God / Project Mode is row 5 on a blank project. The task
  keys `zero_effort_optimize`, `zero_effort_generate`, `vibe_mode_generate` and `god_mode_generate`
  are never read by the server as prompts (`application/prompting/taskPromptRegistry.ts:163,282,292`).
  `zero_effort_optimize` has no live caller: `launch/page.tsx:11` imports `optimizePrompt` and never
  calls it.
- **The background run has no "review" step.** Its steps are reading_links, classifying, briefing,
  launching, generating, snapshotting and publishing (`VibeBackgroundRunSteps.ts:6-12`).
- **Web references ("copia questo stile", added 2026-12-08, no LLM call).** The links of a Vibe
  prompt are read first: the run's `reading_links` step, and in the interactive flow
  `POST /vibecore/read-links` (awaited, 45 s), both `ReadProjectWebReferences`
  (`application/webReference/ReadProjectWebReferences.ts`). The prefill stage calls it again before
  the brief; it is a no-op once the links are stored. The reading is stored on the project's
  `url_reference` assets and rendered by **one** resolver, `buildWebReferenceContext`
  (`application/webReference/ResolveWebReferenceContext.ts`), into the STYLE REFERENCE block; the
  same text goes to the brief (row 2) and to every generation (rows 5–8, inside the style block C).
  No new builder, model routing, journal or ledger: the two existing flows carry it (PP-024/PP-025).
  Where no browser can run (production today), the tokens come from the site's declared CSS and the
  block says so ("read from its HTML and CSS without rendering it (approximate)"); measured tokens
  read "by painted area". Same block, same resolver, same position.
- **Orphan endpoint that accepts a client cost.** `PATCH …/messages/:messageId/tasks/:taskId`
  writes `ResourceType.LLM_BACKGROUND` with `precomputedTotalEur` taken from the request body
  (`conversationRoutes.ts:189-194`). No web caller was found.
  *Resolved 2026-12-08: the route no longer writes to the ledger. It still stores the reported
  figure on the task record, as display data only.*

## 2. Routing flowchart

```mermaid
flowchart TD
  subgraph UI[apps/web]
    HOME[Home VibeCoreEntry]
    ARC[Arcade page]
    LAUNCH[Launch wizard]
    WS[Workspace page]
    ASSET[Asset panel]
    ADMIN[Admin workbench]
  end

  HOME -->|classify| VC[/vibecore/classify/]
  HOME -->|read links| RL[/vibecore/read-links/]
  HOME -->|prefill| VP[/vibecore/prefill/]
  ARC -->|proposal| VP
  HOME -->|start run| BR[/background-runs/]
  ARC -->|create| BR
  ARC -->|improve| BT[/background-runs/turn/]
  LAUNCH --> LW[/pipeline/launch-workspace/] --> LOCK[(PipelineRun modelLock + canonical brief)]
  WS --> CP[/llm/chat-preview/]
  WS --> OP[/llm/optimize-prompt/]
  WS --> DI[/didactic/*/]
  ASSET --> SI[/assets/suggest-image/]
  ASSET --> GI[/assets/generate-image/]
  ASSET --> UP[/assets upload, brand docs/]
  ADMIN --> TD[/admin/preset-registry/draft/]

  BR --> W1[VibeBackgroundRunSteps] --> RW[ReadProjectWebReferences, no LLM] & VC2[VibeClassifyStage] & VP2[VibePrefillStage] & LW2[WorkspaceLaunchStage] & GA
  RL --> RW --> WR[(url_reference assets: webReference)]
  WR --> WB[buildWebReferenceContext: STYLE REFERENCE block]
  WB --> P2
  WB --> COMP
  VC --> VC2 --> M1{{vibe-cascade}} --> P1[classify prompt: hard-coded + catalog]
  VP --> VP2 --> M1 --> P2[prefill prompt: hard-coded + D + X + GUIDELINES + STYLE REFERENCE]
  LW2 --> LOCK
  BT --> W2[WorkspaceTurnRunSteps] --> GA
  CP --> GA[GenerateArtifact] --> RPE[ResolvePromptExecution]
  RPE --> M2{{lock dispatch, else composer cascade}}
  RPE --> COMP[composeSystemPromptWithLayers A L B V W S T C G D X E F P R Q]
  OP --> M3{{optimizer-cascade or lock}} --> P3[optimize builder]
  DI --> M4{{composer cascade + user prefs, in route}} --> P4[didactic builder]
  SI --> M5{{composer cascade, task setting as request}} --> P5[suggest builder]
  GI --> M5 --> P6[image-prompt builder] --> IMG[(images endpoint: request or env model)]
  UP --> M6{{task setting or env, model unchecked}} --> P7[enrichment prompts]
  TD --> M5 --> P8[template-draft builder]

  COMP --> J1[createPending → fetch → complete → ledger]
  P1 & P2 --> J1
  P3 & P5 & P6 & P8 --> J2[fetch → journal create after the call]
  P4 & P7 --> J1
```

## 3. Per-flow record

### 3.1 Generation core (rows 5–8): the one composed path

- **Model.** A run lock comes first. `ResolvePipelineModelLock.dispatch` is single-use: it applies to
  the run's own generation, after which the selector governs (`ResolvePromptExecution.ts:246-268`).
  Otherwise `resolveComposerCascade` decides (`ResolvePromptExecution.ts:295`). The provider order is
  request → `LLM_DEFAULT_PROVIDER` → first provider. The model order is explicit → capability
  default → role default → role fallback → dialogue default → first active
  (`application/llm/catalogModels.ts:95-140`). A requested model that is unavailable is refused
  with 409 (`ResolvePromptExecution.ts:319-333`). Task settings are not consulted.
- **System prompt.** Built by `composeSystemPromptWithLayers` (`systemPromptComposer.ts:137`) in
  registry order A, L, B, V, W, S, T, C, G, D, X, E, F, P, R, Q (`systemPromptComposer.ts:31-48`),
  each layer with a PF_LAYER marker. Where each input comes from:
  - A: base constraints; since 2026-12-09 one line asks for a specific `<title>` and meta
    description in `<head>` and leaves canonical, robots, Open Graph, Twitter and JSON-LD to the
    platform (SEO_PUBLISHED_SITES.md).
  - L: project language, then UI language (`ResolvePromptExecution.ts:372`).
  - B: preset (`:169`).
  - V: forms on (`:429`).
  - W: platform switch plus the project's choice (`:396-403`).
  - S: the preset's skill folder (`:376`).
  - T: the persisted classify hint (`:353-362`).
  - C: style block **plus the guide's GUIDELINES** (`:166`), **then the STYLE REFERENCE block** of
    the project's read links (`buildWebReferenceContext` over the assets the resolver already
    listed: stored readings only, never a fetch).
  - G: brand chain, 4,000 characters (`:367`).
  - D: brand documents first, then project assets, within `ENRICHMENT_LAYER_D_MAX_CHARS`, 21,000 by
    default (`:204-223`, `config.ts:124`).
  - X: only when `presetId === "data-dashboard"` (`:226`).
  - E: project pre-prompt plus the model template (`:340`).
  - F: governance `generationSystem` (`:156`).
  - P: output budget (`:437`).
  - R: request override (`:438`).
  - Q: focus addendum plus governance `focusedEditSystem` (`:385-393`).
- **User message.** `buildMessagesWithHistory`: the message, history, and the whole stored version
  with its services manifest on a follow-up or focused edit (`GenerateArtifact.ts:419-446`).
  Context overflow is refused before anything is spent (`:451`). Parity between trace and payload
  is asserted (`:472`).
- **Parsing.** `tryParseStructuredJson`, then focus patch merge, safety repair and media resolution
  (`GenerateArtifact.ts:1067,1217`).
- **Journal.** `createPending` before dispatch (`GenerateArtifact.ts:506`), with
  `taskKey:"chat"`, `pipelineStage:"generate"` **also for focused edits** (`:507,513`), and
  `contextMeta.usedMoodboard:false` and `usedUserProfile:false` hard-coded although Layer C used them
  (`:522-524`). `complete` at `:1333`. *Fixed 2026-12-08: focused edits are journalled as
  `pipelineStage:"focused_edit"`, and `usedMoodboard`/`usedUserProfile` say whether Layer C was built
  from them (`ResolvePromptExecution`).*
- **Ledger.** `LLM_CHAT` (`GenerateArtifact.ts`, `finalize`), written as soon as the provider answers;
  an interrupted stream also writes its row.

### 3.2 Vibe classify (row 1)

- **Model.** `resolveModelSelection` with the "vibe-cascade" profile (`VibeClassify.ts:212-229`).
  Order: request, then task setting `vibe_intent_classify`, then hard-coded
  `siliconflow`/`MiniMax-M3` (`:21-22`), then the first non-LM Studio provider. Strict only when the
  user chose a model.
- **System prompt.** The hard-coded `buildClassifySystemPrompt()` or the task `systemTemplate`, plus
  `buildCanonicalPresetSelectionRules()` (`:200-205`). No registry layers.
- **User message.** The prompt (2,000 characters) plus attachment names (`:63-70`).
- **Parsing.** `parseClassifyResponse` (`:127`). The `formatHint` is persisted as the source for
  Layer T (`VibeEntryStages.ts:102-111`).
- **Journal.** `createPending`, stage `vibe_classify` (`:274-280`).
- **Ledger.** `LLM_PREPROMPT` (`:359-362`).

### 3.3 Vibe prefill, brief and proposal (rows 2–3)

- **Model.** Same vibe-cascade, with task `vibe_intent_prefill` (`VibePrefill.ts:662-683`).
- **System prompt** (`VibePrefill.ts:747-767`).
  - Brief: hard-coded `SYSTEM_PROMPT` plus preset rules. The operator template is an "advisory
    suffix" for websites, but **replaces** the base for data dashboards (`:752`). Then the Layer D
    and X text, then GUIDELINES, then the STYLE REFERENCE block (`ResolveWebReferenceContext`, the
    same text as generation's C), appended at the end without markers. `VibePrefillStage` first
    makes sure the prompt's links were read (`ReadProjectWebReferences`, bounded at 45 s; a no-op
    when the reading step already stored them).
  - Proposal: `PROPOSAL_SYSTEM_PROMPT` (`:553`) plus GUIDELINES; with GUIDELINES, also
    `PROPOSAL_GUIDELINES_RULE` (the idea belongs to the guide's world, the request varies it inside;
    KIOSK_MODE.md §11). Context layers are dropped; links are neither read nor rendered.
  - Layer D is built in `VibeEntryStages.ts`: project assets capped at 8,000 characters (`:164`) and
    brand documents at 6,000 (`:211`). For the proposal, brand documents are skipped (`:208`), but
    project Layer D is still built (and may wait for enrichment), then discarded.
  - Layer X is gated on mode, template or formatHint (`:189-191`).
  - There is no Layer A, L, B, C, G, S, W or F.
- **User message.** The prompt, attachments, a preset "Detected template" block and the format hint
  (`VibePrefill.ts:239-270`).
- **Parsing.** `parsePrefillResponse` with truncated-JSON repair (`:379,399`).
- **Journal.** `createPending`, stage `vibe_prefill` or `vibe_prefill_proposal` (`:776-782`).
- **Ledger.** `LLM_BACKGROUND` (`:949-952`).

### 3.4 Background run (row 4)

The background run reuses rows 1, 2 and 5 exactly (`VibeBackgroundRunSteps.ts:219,255,402`), after
a first `reading_links` step that calls no model (the prompt's links, stored on `url_reference`
assets for the brief and the generation to render). The
PipelineRun lock is created **at launch** (`LaunchWorkspacePipeline.ts:60-66`), after classify and
brief have already chosen their model through the vibe-cascade.

With a user choice, all three stages receive the same strict request. **With no choice ("Automatico")
the route pins the platform default before the run is created** (`backgroundRunRoutes.ts:130-138`,
owner decision of 2026-12-04), so classify, brief and generate also receive one strict request.
*Correction by the reviewer of this map: the first draft said an unattended run used task-setting
models for classify and brief; that holds only for callers that reach VibeClassify/VibePrefill
without a model — the interactive Vibe prefill with "Automatico" in the browser, which sends the
platform default too (`pipelineOverride ?? platformDefaultModel`), and any internal caller.* The lock
itself is still created late (`LaunchWorkspacePipeline.ts:60-66`): the model is the same, but PP-023
is held by the route, not by the lock.

*Update 2026-12-11 (B5 audit P6):* the browser no longer sends the default it computed. With
"Automatico" the Vibe home, its composer proposal and the Arcade send no model. The server pins the
platform default with one function, `pinAutomaticModel` (`application/llm/catalogModels.ts`), used by
`StartVibeBackgroundRun` and by the `/vibecore/classify` and `/vibecore/prefill` routes. The
browser's copy (`apps/web/components/dashboard-v2/modelChoice.ts`) only names the default in the
label. Internal callers that name no model (the kiosk guest proposal) still cascade as before.

**One behaviour change (independent review S1).** The kiosk owner's "Sorprendimi" calls
`/vibecore/prefill` with no model (`apps/web/app/k/[slug]/page.tsx`). It used to cascade from the
`vibe_intent_prefill` task setting; now it gets the platform dialogue default, as the Arcade proposal
and every kiosk run do. The kiosk guest's proposal (`composeKiosk.ts`) calls the stage directly and
still cascades from the task setting, so in one kiosk the owner's and the guest's proposals can run on
different models and prices. Accepted as intended for P6. **Owner decision pending:** pin the guest
proposal too, which is best done by moving the pin into the stages (review N1, audit P7).

### 3.5 Optimize (row 9)

- **Model.** The run lock when one is present (`OptimizeUserPrompt.ts:483-494`). Otherwise
  `resolveModelSelection` with the "optimizer-cascade" profile (`:496-519`).
- **System prompt.** `buildOptimizeUserPromptRequest`: task `systemTemplate` or the default, plus the
  brief-preservation contract. Follow-up mode uses a fixed template and ignores the override
  (`application/prompting/optimizeUserPromptInstruction.ts:109-128`).
- **User message.** Style is rendered here as its **own moodboard and profile lines** (`:81-101`).
  Layer D comes from `buildProjectLayerDContext` (6,000 characters) or, when storage is missing, from
  `buildProjectKnowledgeLayer` directly (`OptimizeUserPrompt.ts:403-421`). There is no guide and no
  brand.
- **Journal.** `promptExecutionLogRepository.create` **after** the call (`:249`). *Since
  2026-12-08: `createPending` before dispatch, `complete` after.*
- **Ledger.** `LLM_PROMPT_OPT` (`:277-280`).

### 3.6 Didactic (rows 10–11)

- **Model.** Resolved **in the route**, with a `GetLlmCatalog` built inline: `resolveComposerCascade`
  plus the user's stored `llmPreferences`, which no other flow reads (`didacticRoutes.ts:62-121`).
  The task keys `didactic_*` are registered but marked "unused" (`taskPromptRegistry.ts:299-314`).
- **Auth.** Always `Bearer` (`AskDidacticQuestion.ts:88`).
- **System prompt.** Hard-coded `buildDidacticPrompt` (`application/llm/didacticPrompts.ts:47`).
- **Journal.** `createPending` (`AskDidacticQuestion.ts:156`, `GenerateDidacticKnowledge.ts:181`).
- **Ledger.** In the route for ask (`didacticRoutes.ts:285`) and in the use case for knowledge
  (`GenerateDidacticKnowledge.ts:343`). *Since 2026-12-08 both in the use case, at the provider's
  cost (`LLM_DIDACTIC_ASK` was recorded at 0 before); the dead non-stream ask path is deleted.*

### 3.7 Image flows (rows 12–14)

- **Model.** `resolveComposerCascade` with the **task setting passed as if it were the user
  request** (`OptimizeImagePrompt.ts:144-148`, `SuggestProjectImageIdea.ts:154`).
- **Prompts.** Task-template builders over an image packet. The packet's "brand" is moodboard and
  profile text, not the brand chain (`application/prompting/buildImagePromptContext.ts:155-172`).
- **Guide.** Generate-image applies `withGuideStyle` (`GenerateProjectImage.ts:145-150`). The
  suggest-image route builds the packet from the raw moodboard, so it gets **no guide**
  (`projectAssetRoutes.ts:473-490`).
- **Image model.** Taken from the request, otherwise `SILICONFLOW_IMAGE_MODEL`, never checked
  against the catalog (`GenerateProjectImage.ts:128-129`).
- **Journal.** Written after the call (`OptimizeImagePrompt.ts:103,224`,
  `SuggestProjectImageIdea.ts:112`). The image call itself uses `createPending`
  (`GenerateProjectImage.ts:291`).
- **Ledger.** `IMAGE_PROMPT_OPT` (`OptimizeImagePrompt.ts:250`) and `IMAGE_GEN`
  (`GenerateProjectImage.ts:481`). **Suggest-image has none** (`SuggestProjectImageIdea.ts` has no
  `CostTransactionService`). *Since 2026-12-08: both text calls journal with `createPending`
  before dispatch; suggest-image writes `IMAGE_SUGGEST`; `IMAGE_GEN` is written when the provider
  answers, and a local placeholder image writes none.*

### 3.8 Enrichment (rows 15–16)

- **Model.** Task setting, otherwise env (`AssetEnrichmentPipeline.ts:458-460,629-631`). The env
  fallback is dead: `resolvePromptTaskSettingFromConfig` always returns a code-default provider and
  model (`PlatformConfig.ts:403-425`, `:80-95`). The provider comes from `resolveProvider`, which
  falls back to an *inactive* provider, then to any active one, **while keeping the configured model
  id** (`AssetEnrichmentPipeline.ts:68-72`). The model is never checked against the catalog.
- **Prompt.** User-only messages, no system message (`DocumentBriefExtractor.ts:364,457`,
  `ImageAnalyzer.ts:103-105`).
- **Journal.** `createPending` only when the asset carries a project and a user
  (`DocumentBriefExtractor.ts:61-71`). Brand documents get the pseudo project id
  `brand-doc:<userId>` (`EnrichBrandDocument.ts:85`), so their journal rows land under a project that
  does not exist.
- **Ledger.** `recordEnrichmentCost` → `LLM_BACKGROUND` (`AssetEnrichmentPipeline.ts:119,487`).
  *Since 2026-12-08 priced like every other call (provider cost, then price table, then the one rate
  table), no longer from the `.env` flat rate, and linked to the journal row.*

### 3.9 Template draft (row 17)

- **Model.** `resolveComposerCascade`, with the task setting as the request
  (`DraftProjectTemplate.ts:116-128`).
- **Journal.** Written after the call (`:205`). *Since 2026-12-08: `createPending` before dispatch.*
- **Ledger.** `LLM_TEMPLATE_DRAFT` (`:234`).

## 4. Matrix: layers × flows

Key: ● built by the composer. ◐ present but built by another function or placed elsewhere.
— absent.

| Layer | Gen / turn / focused (5–8) | Classify | Prefill brief | Prefill proposal | Optimize | Didactic | Image opt / suggest | Enrichment | Template draft |
|---|---|---|---|---|---|---|---|---|---|
| A base constraints | ● | — | — | — | — | — | — | — | — |
| L output language | ● | — | ◐ asked of the model | ◐ asked | — | ◐ UI language in the system text | — | — | — |
| B preset | ● | ◐ catalog rules | ◐ catalog rules + "Detected template" in the user message | — | ◐ preset label | — | — | — | — |
| V services | ● | — | — | — | — | — | — | — | — |
| W accessibility | ● (flag) | — | — | — | — | — | — | — | — |
| S skills | ● | — | — | — | — | — | — | — | — |
| T format hint | ● | produces it | ◐ "Format hint:" in the user message | — | — | — | — | — | — |
| C style | ● `buildStyleContextBlock` | — | — | — | ◐ own lines in the user message | — | ◐ image packet | — | — |
| GUIDELINES (guide) | ◐ inside C, no own id | — | ◐ appended after D/X, no marker | ◐ appended | — | — | ◐ `withGuideStyle` on generate; **— on suggest** | — | — |
| STYLE REFERENCE (prompt links) | ◐ inside C after GUIDELINES, no own id | — | ◐ appended last, no marker; same text | — | — | — | — | — | — |
| G brand chain | ● 4k | — | — | — | — | — | ◐ moodboard text only | — | — |
| D documents | ● brand + project ≤21k | — | ◐ project 8k + brand 6k | — (built, then dropped) | ◐ project 6k, no brand | — | ◐ asset hints | produces it | — |
| X grounded data | ● preset = data-dashboard | — | ◐ mode/template/hint, 5k | — | — | — | — | produces it | — |
| E pre-prompt + model template | ● | — | — | — | — | ◐ quoted from the trace | ◐ pre-prompt in the packet | — | — |
| F governance | ● | — | — | — | — | — | — | — | — |
| P budget / media | ● | — | — | — | — | — | — | — | — |
| Q focus | ● (focused) | — | — | — | — | ◐ focus block | — | — | — |
| Task template (`systemTemplate`) | — | ◐ | ◐ advisory or replacing | — | ◐ | — | ◐ | — | ◐ |
| Layer trace persisted | ● `promptLayers` | — | — | — | — | — | — | — | — |

## 5. Divergences

### 5.1 The same layer built by two or more functions

- **Layer D, three budgets and two entry points.**
  - Generation: brand documents claim 21,000 characters first, then project assets
    (`ResolvePromptExecution.ts:207-218`).
  - Prefill: 8,000 for project assets plus 6,000 for brand documents, budgeted separately
    (`VibeEntryStages.ts:164,211`).
  - Optimize: 6,000, no brand documents, with a direct `buildProjectKnowledgeLayer` fallback
    (`OptimizeUserPrompt.ts:411-418`).

  The brief and the page are therefore written from different cuts of the same documents.
- **Layer X gating.** Prefill gates on `generationMode`, `templateId` or `formatHint`
  (`VibeEntryStages.ts:189`). Generation gates only on `presetId === "data-dashboard"`
  (`ResolvePromptExecution.ts:226`).
- **Style (C), four builders.** `buildStyleContextBlock` (`application/llm/styleContextBuilder.ts:60`);
  the optimize lines (`optimizeUserPromptInstruction.ts:81-101`); the image packet
  (`buildImagePromptContext.ts:155`); `buildGuidelinesBlock` (`application/guide/ResolveGuideContext.ts:63`).
- **Guidelines, three placements.**
  - Generation: concatenated into Layer C (`ResolvePromptExecution.ts:166`). The trace labels it C,
    with source "runtime", because `layerSources` has no C entry (`:404-424`).
  - Prefill: appended after everything else, outside any marker (`VibePrefill.ts:760-767`).
  - Images: merged into the moodboard (`ResolveGuideContext.ts:102`).

  `ResolveGuideContext` is also instantiated inline twice (`ResolvePromptExecution.ts:163`,
  `GenerateProjectImage.ts:145`) instead of being injected, as it is in
  `composition/composeVibeEntryStages.ts:58`.
- **Auth header, seven private copies** (`VibeClassify.ts:28`, `VibePrefill.ts:122`,
  `OptimizeUserPrompt.ts:106`, `OptimizeImagePrompt.ts:43`, `SuggestProjectImageIdea.ts:34`,
  `DraftProjectTemplate.ts:35`, `AssetEnrichmentPipeline.ts:45`), next to the shared
  `application/llm/providerAuth.ts` that only `GenerateArtifact` uses. Didactic hard-codes `Bearer`.

### 5.2 Flows that bypass the shared assembler

All flows except 5–8 bypass it. Classify, prefill, optimize, didactic, the image prompts, enrichment
and template draft each concatenate strings. Their journal row stores `renderedSystemPrompt` without
`promptLayers`, so Rule Zero ("what was sent is knowable") holds for them only as a flat string.

### 5.3 Hard-coded prompts outside the governance or task registry

| Prompt | Location |
|---|---|
| Classify | `VibeClassify.ts:37` |
| Prefill `SYSTEM_PROMPT` and data-dashboard prompt | `VibePrefill.ts:131,208` |
| `PROPOSAL_SYSTEM_PROMPT`, not in the task registry | `VibePrefill.ts:553` |
| Optimize follow-up, which ignores the override | `optimizeUserPromptInstruction.ts:38,109-116` |
| Didactic, with dead task keys | `didacticPrompts.ts:47` |
| Enrichment prompts | `DocumentBriefExtractor.ts:126-318`, `ImageAnalyzer.ts:42` |
| Layer A and P, by design non-editable | `application/llm/systemPromptLayers.ts:294`, `application/llm/llmMessageBuilder.ts:66` |

Only Layer F is editable from governance: `generationSystem` and `focusedEditSystem`
(`PlatformConfig.ts:389-401`).

### 5.4 Model routing decided in seven places

1. `resolveComposerCascade`: generation (`ResolvePromptExecution.ts:295`), and readiness
   (`application/background/backgroundReadiness.ts:25`).
2. The same cascade with the task setting used as the "request": image optimise and suggest, and
   template draft (`OptimizeImagePrompt.ts:144`, `SuggestProjectImageIdea.ts:154`,
   `DraftProjectTemplate.ts:128`).
3. The same cascade plus user `llmPreferences`, resolved in a route (`didacticRoutes.ts:85`).
4. "vibe-cascade" (`VibeClassify.ts:229`, `VibePrefill.ts:683`). The lock creation uses the same
   profile with `platformDefault` and **without** task settings (`ResolvePipelineModelLock.ts:102`).
5. "optimizer-cascade" (`OptimizeUserPrompt.ts:519`).
6. Task setting or env with an unchecked model: enrichment (`AssetEnrichmentPipeline.ts:458,629`);
   request or env: image generation (`GenerateProjectImage.ts:128`).
7. **The browser.** It takes the God-mode model from task settings echoed by
   `/pipelines/guided/config` (`pipelineRoutes.ts:74-90` → `apps/web/components/dashboard/VibeCoreEntry.tsx:570-574`)
   and sends it as a request override. The server never reads `god_mode_generate`,
   `vibe_mode_generate` or `zero_effort_generate`.

The hard-coded `siliconflow`/`MiniMaxAI/MiniMax-M3` fallback is repeated in six files (`VibeClassify.ts:21`,
`VibePrefill.ts:25`, `OptimizeUserPrompt.ts:33`, `OptimizeImagePrompt.ts:16`,
`SuggestProjectImageIdea.ts:14`, `ResolvePipelineModelLock.ts:14`), and `LLM_DEFAULT_PROVIDER`
defaults to `siliconflow` (`config.ts:31`).

### 5.5 Context resolved twice or inconsistently

- **Two briefs on a guided first turn when the user edited it.**
  - The moodboard stores the brief derived **without** the override (`LaunchGuidedProject.ts:46,51`).
  - The canonical brief that becomes the user message is built **with** `briefOverride`
    (`LaunchWorkspacePipeline.ts:94`).
  - Layer C's M-8 deduplication matches only when the message contains the stored brief
    (`styleContextBuilder.ts:84`).

  An edited brief therefore produces two versions in one prompt: the old one in the system prompt
  and the edited one in the user message.
- **Documents paid twice in Vibe.** Prefill digests Layer D into the brief, then generation injects
  Layer D again with a different cut. `GenerateSectionedArtifact.ts:57-60` names this cost.
- **The preview is not the next send.** The dry run passes no `userMessage`, `assetIds`,
  `pipelineRunId` or focus (`llmRoutes.ts:309-317`). On a guided first turn the preview shows the
  brief in C while the real send omits it, and the preview can resolve a different model than the
  lock.
- **The journal stage disagrees with the lock stage.** The lock uses `focused_edit`
  (`ResolvePromptExecution.ts:247`). The journal says `generate` (`GenerateArtifact.ts:513`).

### 5.6 Layers silently dropped

- Brand chain G is absent from the brief. The e2e test asserts the must_use tagline only on
  generation (`application/background/__tests__/VibeBackgroundRun.e2e.test.ts:561-567`).
- The guide is absent from suggest-image and from optimize.
- Language (L) is absent from classify, optimize and the image prompts.
- The proposal builds project Layer D and drops it.

## 6. Code versus documentation

| Document says | Code does |
|---|---|
| `docs/specs/PROMPT_LAYER_SSOT_SPEC.md:223` "Never add a composition call site outside `resolveContext`"; §7 "single composition path" | True for the layered composer (one call site, `ResolvePromptExecution.ts:425`). False for "what is sent": 11 other builders send system prompts. The spec never scoped them. |
| `PROMPT_LAYER_SSOT_SPEC.md:225` "Never add a layer without registering it" | GUIDELINES travels unregistered inside C (`ResolvePromptExecution.ts:166`). |
| `PROMPT_LAYER_SSOT_SPEC.md` §4: per-layer overrides through `resolvePromptLayersFromConfig` | Not built. Only F is overridable (§10 admits it is deferred). |
| `PROMPT_LAYER_SSOT_SPEC.md` §7: the preview shows exactly what the next request sends | Only partly true (§5.5). |
| `docs/agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md:178` and `docs/specs/DOCUMENT_CONTEXT_LAYER_SPEC.md:670`: "D between B and C" | D comes after C and G (`systemPromptComposer.ts:39-41`). |
| `docs/specs/PROMPTING_SERVICE_PLATFORM_SPEC.md:17-18`: D = pre-prompt, E = governance | Stale letters: today E = pre-prompt, F = governance. |
| `PROMPTING_SERVICE_PLATFORM_SPEC.md:143`: fallback MiniMax-M2.5 | Code uses MiniMax-M3 (§5.4). Memory says LLM work moved to OpenRouter; the code defaults still say SiliconFlow. |
| `PROMPTING_PIPELINE_AGENT_GUARDRAILS.md:149` PP-023: "every text-model dispatch in that run must receive the resolved decision" | Classify and brief run before the lock exists, on their own cascade (§3.4). |
| `docs/project/ROADMAP.md:105-107` R1: one "layered prompt composition", style "feeds the prompt context" | Layered only for generation. Style feeds four builders. |
| `ROADMAP.md:139` "Resume point: implementation is not yet started" | Contradicted by `:153` ("I0-I15 landed") and by the code. |
| `ROADMAP.md:151` gate "VibeCore and Guided Mode flows expose prompt/model/cost lineage consistently" (open) | Still open: no layer trace outside generation. |
| `ROADMAP.md:193` Layer S "selected by preset, viewport model, and tags" | Selected by `presetId` only (`application/llm/templateSkillsLayer.ts:69-80`). |
| `docs/specs/KIOSK_MODE.md:136` "GUIDELINES block after the project's STYLE CONTEXT" | True in generation, but as part of C. In prefill it comes after D/X. `KIOSK_MODE.md:251` "brand documents reach the brief" is true, but brand **identity** (G) does not. |
| `docs/_archive/research/PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md` §2.2: brief sent twice | Fixed by M-8 for the unedited brief. Still happens for an edited brief (§5.5). |

## 7. Target design: one modular pipeline

Reuse what exists. `PROMPT_LAYER_DESCRIPTORS`, `composeSystemPromptWithLayers`,
`resolveModelSelection`, `buildChatCompletionRequestBody`, `providerAuth`, the journal repository
and `CostTransactionService` already exist. What is missing is one place that wires them per flow.

1. **One ordered registry.** Extend `PROMPT_LAYER_DESCRIPTORS` with:
   - **K, task contract**: the flow's own instruction, with source `task-setting:<key>` or
     `code-default`;
   - **U, guidelines**: guide project, between C and G, with source `guide:<id>`.

   The non-generation prompts (classify, prefill, proposal, optimize, didactic, image, enrichment,
   draft) become Layer K text. They are not deleted; they are registered.
2. **Profiles.** Each flow declares a profile, keyed by `taskKey` and owned by
   `taskPromptRegistry.ts`, which already lists every task:
   `{ layers: {A:"off", L:"auto", B:"auto", …, K:"on", U:"auto"}, budgets: {D: 8000}, role, parser, resourceType, journalStage }`.
   - "auto" means present when the data exists. The composer already omits empty layers.
   - "manual" means an operator switch, stored in `governanceByProduct.promptLayers` exactly as
     SSOT spec §4 already designs.
   - Example profiles:
     - generation: A L B V W S T C U G D X E F P R (+Q when focused);
     - prefill: K L B-catalog U G D X;
     - proposal: K U;
     - classify: K B-catalog;
     - optimize: K C U D;
     - image: K C U G;
     - enrichment: K only.
3. **One assembler.** Turn `ResolvePromptExecution` into `ResolvePromptContext(profile, input)`.
   - It resolves each needed source once: project, moodboard, guide, brand chain, brand documents,
     Layer D with the profile's budget, and X with one gating rule (the resolved preset or format).
   - It calls `composeSystemPromptWithLayers` and returns the layers and the trace.
4. **One model router.** `resolveModelSelection` is the single entry point, with the precedence
   *run lock → user request (strict) → task setting → platform dialogue default → fail closed*.
   - The composer cascade becomes its capability- and role-aware profile.
   - The hard-coded MiniMax fallback is removed (Rule Zero corollary: refuse, do not substitute).
   - Enrichment and image models are checked against the catalog.
   - The browser stops reading task settings: the server applies them.
5. **One dispatch.** An `LlmGateway.dispatch(profile, context, messages)` does `createPending` →
   `buildChatCompletionRequestBody` → `providerAuth` → fetch, stream or single → `complete` →
   `CostTransactionService.record(profile.resourceType)`. `GenerateArtifact` keeps its parsing,
   patching and media logic but calls the gateway for the wire.

### 7.1 Which flows fit already

These already fit: workspace chat turn, focused edit, background generate, workspace turn, Arcade
improve and prompt preview. They need only the U layer and the journal fixes.

These would move: classify, prefill (brief and proposal), optimize, didactic (two flows), image
optimise and suggest, template draft and enrichment (three calls).

### 7.2 Migration steps, ranked (lowest risk and highest value first)

1. **Journal and ledger hygiene. No prompt change.** *Done 2026-12-08 (`feat/cost-ledger-ssot`),
   all items below, together with the single cost source (COST_TRANSACTION_LEDGER_SPEC.md §0). The
   task-cost PATCH keeps updating the task record but no longer writes to the ledger.*
   - Add the missing ledger entry for suggest-image.
   - Switch the five post-call `create` writes to `createPending`.
   - Fix `usedMoodboard`/`usedUserProfile` (`GenerateArtifact.ts:522-524`).
   - Use `pipelineStage:"focused_edit"` for focused edits.
   - Delete the seven `resolveAuthHeader` copies in favour of `providerAuth`.
   - Delete the dead `AskDidacticQuestion` non-stream path and the unused import at `launch/page.tsx:11`.
   - Decide what happens to the orphan task-cost PATCH.
2. **Fix the edited-brief duplication.** `LaunchGuidedProject` should store the same envelope content
   `LaunchWorkspacePipeline` certifies, override included. This is a one-line data-source change
   with a measurable token saving.
3. **Register U (guidelines) as its own layer.** Move the generation path to it, and use the same
   block and placement in prefill. Apply `withGuideStyle` in suggest-image. The trace then shows
   "guide:<id>".
4. **One Layer D/X resolver** with a profile budget, used by generation, prefill and optimize. Pick
   one X gate.
5. **One model router.**
   - Fold the three cascades into `resolveModelSelection` profiles.
   - Create the PipelineRun lock at background-run start, so classify, brief and generate share it
     by construction (PP-023 is held today by the route pinning the default, §3.4).
   - Remove the hard-coded fallbacks.
   - Make the server read, or delete, the generate task keys.
   - Check enrichment and image models against the catalog.

   This step changes which model answers in unattended runs, so it is behaviour-visible. Ship it
   behind a characterization test, not a flag.
6. **Move the remaining flows onto profiles with Layer K.** Start with classify and proposal (small,
   JSON, well-tested). Then prefill (keep the "schema first, operator advisory" order inside K), then
   optimize, the image prompts, didactic and draft. Each move keeps its prompt text byte-identical
   inside K first, then changes content separately.
7. **Fix the docs in the same changes:**
   - PP-008 and the Layer D order;
   - the letters in `PROMPTING_SERVICE_PLATFORM_SPEC`;
   - the ROADMAP resume point;
   - Layer S selection;
   - KIOSK §11 (G does not reach the brief).
8. **Last:** if `GenerateSectionedArtifact` is ever wired, it should take its child prompts from the
   same assembler, as a "section" profile, rather than its own dispatcher.

## 8. What I could not determine from code

- **Live model routing.** It depends on Mongo `PlatformConfig.governanceByProduct.*.promptTaskSettings`,
  the active catalog and the deploy env (`LLM_DEFAULT_PROVIDER`, enrichment env). Memory says all LLM
  tasks are on OpenRouter; the code defaults say SiliconFlow. I did not read the database.
- **Live prompt content.** Whether any project stores `llm_prompt_configs` (Layer E), or the
  governance F text, in production. The archived review measured 0 documents on 2026-11-30.
- **Brand-document journalling.** Whether project-scoped readers (analytics, Workshop) ever surface
  the rows filed under `brand-doc:<userId>`. I did not trace them at runtime.
- **The task-cost PATCH.** Who, if anyone, still calls it (no caller found in `apps/web`). Since
  2026-12-08 it no longer writes to the ledger, so the question is only whether to delete it.
- **Measurements.** Actual token or cost impact of the divergences (no LLM calls, no DB reads, by
  instruction).
