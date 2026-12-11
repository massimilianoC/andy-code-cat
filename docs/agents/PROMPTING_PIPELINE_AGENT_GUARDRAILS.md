# Prompting Pipeline — Agent Guardrails

> **Scope:** Operational rules for all agents working in parallel on the Andy Code Cat system-prompt compositing pipeline.
> Update this document whenever a new agent is added or layer ownership changes.
>
> **Rule IDs** (format `PP-NNN`) are stable identifiers. Cite them in commit messages and PR descriptions to prove compliance. Example: `fix(llm): remove duplicated budget section — PP-006`.
>
> **Language policy:** This document is in English. All additions must be in English.
>
> **Current planning status (2026-08-18):** registry-driven composition and the Prompt-tab
> foundation are implemented. For server-owned persistence, complete provider-payload
> transparency, snapshot linkage and application-layer extraction, follow
> `PROMPT_EXECUTION_SSOT_REFACTOR_ANALYSIS_2026-08-18.md` (retired). Do not use the historical
> `PROMPT_LAYER_SSOT_EXECUTION_PLAN.md` (retired) as a new implementation checklist. For Vibe, Zero Effort,
> model routing, optimization policy or GodMode handoff, also follow
> `VIBE_TO_GODMODE_MODEL_SSOT_REGRESSION_ANALYSIS_2026-08-18.md` (retired).

---

## 1. Layer Ownership Map

The Layer 1 (chat-preview) pipeline composes the system prompt in the following fixed order.
**Each agent has exclusive write ownership over its layer. No agent may modify another agent's layer.**

| Layer | Function / File | Owner | Authorised content |
|---|---|---|---|
| **A** | `buildBaseConstraintsLayer()` in `systemPromptLayers.ts` | **Architecture** (human maintainer or architecture agent) | Immutable **technical** floor: 1+1+1 output format, CDN-only, no framework, JS exclusively in artifacts.js, HTML compactness, visibility-without-JS, canvas/engine container safety, accessibility baseline, **completeness & ship-readiness contract** (every output a complete, publish-ready, fully-functional POC/MVP — never a skeleton or deferred-to-next-steps stub; token efficiency never reduces scope). **No layout/viewport/document-structure directives** (those belong to Layer B). Responsiveness is stated only as a soft, overridable default. |
| **B** | `buildPresetLayerFromPreset()` in `systemPromptLayers.ts` | **Preset agent** | `outputSpec.systemPromptModule` + `cssConstraints` + the deterministic **VIEWPORT MODE** block derived from `outputSpec.viewportModel` (`buildViewportModeBlock`). Owns all layout/viewport/document-structure framing — never free text |
| **V** | `buildServiceContractLayer()` in `systemPromptLayers.ts` | **Service-contract agent** | Non-editable, deterministic structural protocols for enabled artifact services: versioned JSON envelope, slots, limits and forbidden executable/configuration values. |
| **W** | `buildAccessibilityLayer()` in `accessibilityLayer.ts` | **Accessibility agent** | Optional, non-editable WCAG 2.1 AA rules (contrast pairs, landmarks, ARIA, keyboard, motion). Present only when the superadmin made it available and the project turned it on; empty row otherwise. See `docs/specs/ACCESSIBILITY_LAYER_SPEC.md`. |
| **S** | `resolveFilesystemTemplateSkills()` in `templateSkillsLayer.ts`, passed as `skillsLayer` to `composeSystemPromptWithLayers()` | **Template skills agent** | Curated Markdown manuals selected by current `ProjectPreset.id` from `docs/skills/template-skills/by-template/<presetId>/*.md`. Owns template-specific craft, UX, style, interaction, and review guidance. Must stay budget-capped and file-backed. |
| **C** | `buildStyleContextBlock()` in `styleContextBuilder.ts` | **Style / moodboard agent** | Visual tags, palette, typography, layout, tone — no technical rules |
| **D** | `buildProjectKnowledgeLayer()` in `systemPromptLayers.ts`, supplied by `buildProjectLayerDContext()` | **Context / embed agent** | Asset enrichment traces, document briefs, fetched resource snippets — pure content, no technical rules |
| **E** | `prePromptTemplate` via `GetLlmPromptConfig.ts` | **Encoding agent** | RESPONSE FORMAT, JSON ENCODING, a pointer to the LIBRARIES of Layer B, a pointer to the MEDIA CONTRACT of the budget policy, CONVERSATION CONTEXT (2026-12-02: catalogue and media rules moved out, prompt review F-1/D-2) |
| **F** | `governanceSystemPrompt` from `PlatformConfig` | **Superadmin operator** (parametric UI) | Product governance, operator policies, per-presetId overrides |
| **G** | `buildGlobalBrandLayer()` supplied as `brandContextLayer` | **Brand identity agent** | Hierarchical platform/user/project brand identity. Model-specific `roleModel.promptTemplate` is currently a sourced segment of Layer E, not Layer G. |
| **Budget** | `buildOutputBudgetPolicy()` in `llmMessageBuilder.ts` | **Infra / env agent** | OUTPUT BUDGET POLICY + REASONING BUDGET — dynamic from env, no duplication |
| **Req** | `requestSystemPrompt` | **Runtime** | Per-call override — never persisted |

---

## 2. Frozen Zones — No Agent Touches These Without Consensus

The following sections are **frozen**: modifying them requires explicit review from all active agents plus the human maintainer.

| File | Section / Constant | Reason |
|---|---|---|
| `systemPromptLayers.ts` — `buildBaseConstraintsLayer()` | Entire function | Layer A architectural rules. An error here breaks ALL presets. |
| `systemPromptComposer.ts` — `composeSystemPromptWithLayers()` | Layer order and separator `"\n\n---\n\n"` | Changing the order or separator invalidates the expected behaviour of all downstream layers. |
| `llmRoutes.ts` — `resolveContext()` | Current composition orchestration | Critical production pipeline. Its extraction into the application layer requires the staged plan and full E2E coverage. |
| `GetLlmPromptConfig.ts` — `DEFAULT_RESPONSE_FORMAT_VERSION` | The version constant | Increment only with a dedicated PR and explicit DB migration. |

---

## 3. Layer Interface Contracts

Every layer builder must respect these contracts to avoid corrupting the composed prompt.

### 3.1 Return value format (PP-001)

- Each layer returns a **UTF-8 string with no leading or trailing** `---` separators.
- The separator `"\n\n---\n\n"` is the exclusive responsibility of `composeSystemPrompt()`.
- A layer returning an empty string (`""`) is silently omitted by the composer — this is expected behaviour.
- **`PP-001` MUST NOT:** Add `---` at the start or end of any value returned by a layer builder.

### 3.2 Layer A — authoritative JS placement rule (PP-002)

The following statement in `buildBaseConstraintsLayer()` is the **single authoritative source** for where JavaScript must go:

> All JavaScript MUST go exclusively in artifacts.js. Never embed script logic inline in the HTML artifact.

- **`PP-002` MUST NOT:** Any other layer repeat or contradict this rule.
- **`PP-002` MUST NOT:** Any layer contain a directive placing JS inside a `<script>` tag in the HTML artifact.
- If a layer says "include JS in `<script>` in HTML" → direct conflict with Layer A → remove immediately.

### 3.3 Budget policy — single source of truth (PP-003)

`buildOutputBudgetPolicy()` in `llmMessageBuilder.ts` is the **only authoritative source** for:

- Token limits (read from `env.LLM_DEFAULT_MAX_COMPLETION_TOKENS` at runtime)
- REASONING / THINKING BUDGET rules
- "Return ONLY one raw JSON object" rule

- **`PP-003` MUST NOT:** Any other layer contain a section named `## OUTPUT` or `## REASONING`.
- **`PP-003` MUST NOT:** `DEFAULT_PRE_PROMPT` contain hardcoded token count values (they diverge from env).

### 3.5 Layout & viewport ownership (PP-018)

Layout, page structure, semantic landmarks, responsive breakpoints and viewport framing are
owned **exclusively by Layer B** (the preset), emitted deterministically by
`buildViewportModeBlock()` from `outputSpec.viewportModel`.

- **`PP-018` MUST NOT:** Layer A (`buildBaseConstraintsLayer`) contain layout/viewport/document
  directives (mobile-first breakpoints, `header/nav/section/footer` mandates, above/below-the-fold).
  It may state responsiveness only as a soft, explicitly-overridable default.
- **`PP-018` MUST NOT:** any preset assert a viewport framing in free text that contradicts its
  `viewportModel` (e.g. a `fullscreen_app` preset asking for a scrollable landing structure).
- A full-screen format (`fullscreen_app`, `slide_deck`) that renders as a scrollable landing is a
  `PP-018` regression — check Layer A did not reintroduce document framing.

### 3.4 Layer E — DEFAULT_PRE_PROMPT boundary (PP-004)

Layer E (`prePromptTemplate` default) contains **exclusively**:

- JSON response schema (`## RESPONSE FORMAT`)
- JSON encoding rules with examples (`## JSON ENCODING RULES`)
- HTML single-quote rule (`## HTML ATTRIBUTE QUOTING`)
- A pointer to the library list (`## LIBRARIES`); the catalogue itself is platform-owned, per format family, in Layer B (`buildFormatFamilyBlock()` in `systemPromptLayers.ts`, since 2026-12-02)
- artifacts.css / artifacts.js split rule (`## artifacts.css and artifacts.js`)
- A pointer to the media contract (`## IMAGES`); the contract itself is stated once, in `buildOutputBudgetPolicy()` (since 2026-12-02)
- Conversation context rule (`## CONVERSATION CONTEXT`)

- **`PP-004` MUST NOT** belong in Layer E: architectural rules about output files → Layer A; token/reasoning budget → `buildOutputBudgetPolicy()`; JS placement directives → Layer A; preset-specific sections → Layer B; project content (brief, links, assets) → Layer D.
- **`PP-004` MUST NOT:** `DEFAULT_PRE_PROMPT` include dynamic values read from `env` — use `buildOutputBudgetPolicy()` for those.

### 3.6 Anti-loop salience control (PP-019)

Prompt quality is not only about correctness. Repeating the same high-salience rule block across
multiple late layers causes some providers to spend reasoning budget re-auditing the prompt rather
than emitting the JSON artifact.

- **`PP-019` MUST:** keep each high-salience behavioural rule family in one authoritative layer.
  Examples: visibility-without-JS, script placement, game/input reliability, and reasoning-budget
  policy.
- **`PP-019` MUST NOT:** restate the same checklist with only cosmetic wording changes across
  Layer A, Layer E, model guidance, governance prompt, and budget policy.
- **`PP-019` SHOULD:** let later layers reference the owning layer briefly when needed, instead of
  reprinting the full rule block.
- **`PP-019` MUST NOT:** use the budget layer to repeat detailed architectural constraints already
  defined in Layer A. The budget layer may only set output-shape and reasoning-discipline rules.
- **`PP-019` SHOULD:** prefer compact imperative wording over anxious phrasing such as repeated
  "final authority", "non-editable", or multi-step self-audit instructions unless the rule must
  genuinely override an editable template.

### 3.7 Service contract ownership (PP-022)

- **`PP-022` MUST:** keep versioned service envelopes, slot syntax, field allowlists and limits in
  deterministic Layer V and the shared contracts package.
- **`PP-022` MUST NOT:** place recipients, endpoints, secrets, retention policy, tenant settings,
  or executable handlers in any prompt layer.
- **`PP-022` MUST NOT:** let Layer S redefine the service envelope. Layer S may provide only
  preset-specific craft and UX guidance within Layer V's capabilities.
- The provider structured-output schema and runtime validation must derive from the same shared
  contract version.

### 3.8 Pipeline model and brief authority (PP-023)

- **`PP-023` MUST:** treat a user model selection for a Vibe/Zero Effort/GodMode pipeline as a
  server-owned, immutable run decision. Every text-model dispatch in that run must receive the
  resolved decision through the application layer.
- **`PP-023` MUST NOT:** silently substitute a provider or model when a locked selection cannot be
  resolved. The run must fail closed or record an explicitly approved capability exception.
- **`PP-023` MUST:** build the canonical generation brief once on the server and dispatch that
  exact brief as the user contribution. Browser storage and URL parameters may aid navigation but
  must never be authoritative for the model lock or canonical prompt.
- **`PP-023` MUST NOT:** invoke implicit optimization for a run whose persisted optimization policy
  is `skip`.

---

## 4. Agent-Specific Guardrails

### 4.1 Context / embed injection agent (Layer D)

**Files in scope:**

- `apps/api/src/application/llm/systemPromptLayers.ts` — add `buildProjectKnowledgeLayer()`
- `apps/api/src/domain/entities/ProjectMoodboard.ts` — add `resourceLinks?: ResourceLink[]`
- `apps/api/src/domain/entities/AssetEnrichmentTrace.ts` *(new file)*
- `apps/api/src/infra/repositories/MongoProjectMoodboardRepository.ts` — add `resourceLinks` mapping
- Reference spec: `docs/specs/DOCUMENT_CONTEXT_LAYER_SPEC.md`

**Operational rules:**

1. **(PP-005)** Layer D returns **content only** (extracted text, briefs, URL snippets) — zero technical instructions to the LLM.
2. **(PP-006)** The total character length of Layer D content MUST NOT exceed `LLM_CONTEXT_MAX_CHARS / 3` (cap defined in `DOCUMENT_CONTEXT_LAYER_SPEC.md`).
3. **(PP-007)** Do NOT touch `buildStyleContextBlock()` in `styleContextBuilder.ts` — Layer C is owned by the style maintainer.
4. **(PP-008)** Do NOT modify `systemPromptComposer.ts` to wire Layer D without first agreeing on insertion order with the maintainer. According to the spec, Layer D is inserted between Layer B and Layer C.
5. **(PP-009)** The call to `buildProjectKnowledgeLayer()` in `llmRoutes.ts` must be added **only** inside `resolveContext()` — not in the focused-edit path unless explicitly requested.
6. **(PP-010)** Do NOT duplicate in Layer D any field already present in Layer C (visual tags, palette, typography).

**Files this agent MUST NEVER touch:**

- `buildBaseConstraintsLayer()` (Layer A)
- `composeSystemPrompt()` — only extend its input type to accept the new parameter
- `GetLlmPromptConfig.ts`
- `buildOutputBudgetPolicy()` in `llmMessageBuilder.ts`

---

### 4.2 CDN / API keys / stock images agent (Layer E)

**Files in scope:**

- `apps/api/src/application/use-cases/GetLlmPromptConfig.ts` — edit `DEFAULT_PRE_PROMPT`
- `apps/api/src/application/llm/systemPromptLayers.ts` — `buildFormatFamilyBlock()` (library catalogue by format family)

**Operational rules:**

1. **(PP-011)** Every new CDN entry in `buildFormatFamilyBlock()` (`## LIBRARIES`, Layer B) MUST include: exact URL with version (semver or `@latest` with frozen-version note), one-line use-case, and a 1–2 line usage pattern.
2. **(PP-012)** API keys MUST NEVER be injected into the system prompt. They belong in `env` and are consumed by service-layer adapters — not in prompt text.
3. **(PP-013)** New image sources in `## IMAGES` MUST be: free to use without authentication (no API key in the URL), HTTPS, and stable (no experimental or personal CDNs).
4. **(PP-014)** Do NOT add a new CDN not on the existing whitelist without a separate PR that also updates `docs/INDEX.md`.
5. **(PP-015)** Do NOT modify `## RESPONSE FORMAT`, `## JSON ENCODING RULES`, or `## HTML ATTRIBUTE QUOTING` — these sections are stable and tested.
6. **(PP-016)** Do NOT add any section named `## OUTPUT` or `## REASONING` — those are already emitted by `buildOutputBudgetPolicy()`.
7. **(PP-017)** `DEFAULT_PRE_PROMPT` MUST remain a static template string. Do NOT add dynamic values read from `env`.

**Files this agent MUST NEVER touch:**

- `buildBaseConstraintsLayer()` (Layer A)
- `systemPromptComposer.ts`
- `llmRoutes.ts` — no changes to the assembly pipeline
- `buildOutputBudgetPolicy()` in `llmMessageBuilder.ts`

---

## 5. Safe-Change Protocol

Before modifying any layer file:

```
1. Read this document to verify ownership of the target layer.
2. Verify the change does not duplicate content already present in another layer.
   → grep the first 3 words of the new directive across all other layer builder files.
3. Verify the change does not contradict Layer A architectural rules.
4. Verify the change does not add token budget or reasoning rules outside buildOutputBudgetPolicy().
5. If the target is a frozen zone → stop. Open an issue or discuss with the maintainer.
6. Commit on a separate feat/* branch per agent — do not mix changes from different layers in one commit.
7. If a rule is already present in Layer A or the budget policy, shorten the later layer instead of adding a paraphrased duplicate.
```

### 5.1 Pre-commit anti-conflict checklist

Answer each question before committing. A single "yes" is a blocker.

- [ ] Does my change introduce a section named `## OUTPUT` or `## REASONING`? → **PP-003 violation** — move it to `buildOutputBudgetPolicy()`
- [ ] Does my change specify where to place JS (inline, `<script>`, `artifacts.js`)? → **PP-002 violation** — belongs in Layer A
- [ ] Does my change replicate the JSON schema `{ chat, artifacts }`? → **PP-004 violation** — already in `## RESPONSE FORMAT` of Layer E
- [ ] Does my change restate a high-salience rule family already owned by another layer (visibility, script placement, game reliability, reasoning budget)? → **PP-019 violation** — keep one authoritative copy
- [ ] Does my change touch `composeSystemPrompt()` or the layer order? → **frozen zone** — consensus required
- [ ] Does my layer builder return a string that starts or ends with `---`? → **PP-001 violation** — remove the separator

---

## 6. Quick Navigation Index

| Purpose | File |
|---|---|
| Layer composer (structure) | `apps/api/src/application/llm/systemPromptComposer.ts` |
| Layer A + B builders | `apps/api/src/application/llm/systemPromptLayers.ts` |
| Layer C builder (style) | `apps/api/src/application/llm/styleContextBuilder.ts` |
| Layer D builder | `apps/api/src/application/llm/systemPromptLayers.ts` |
| Layer E default (DEFAULT_PRE_PROMPT) | `apps/api/src/application/use-cases/GetLlmPromptConfig.ts` |
| Budget policy (dynamic from env) | `apps/api/src/application/llm/llmMessageBuilder.ts` |
| Pipeline assembly (resolveContext) | `apps/api/src/presentation/http/routes/llmRoutes.ts` |
| Deterministic artifact safety repair | `apps/api/src/application/llm/artifactSafetyRepair.ts` |
| Layer D spec (document context) | `docs/specs/DOCUMENT_CONTEXT_LAYER_SPEC.md` |
| Preset structure spec | `apps/api/src/domain/entities/ProjectPreset.ts` |
| Moodboard entity (Layer C/D data) | `apps/api/src/domain/entities/ProjectMoodboard.ts` |
| Model guidance (Layer G) | `apps/api/src/application/llm/modelRegistryPresets.ts` |

---

## 7. Deterministic Post-Generation Safety Layer

In addition to the prompt-side rules above, the pipeline runs a deterministic
defense-in-depth pass on every generated artifact triple before it is stored as
a snapshot. This layer is owned by the **infra agent** and lives in
`apps/api/src/application/llm/artifactSafetyRepair.ts` (`repairArtifactsForVisibility`).

It must remain:

- **Idempotent** — re-running on a repaired artifact is a no-op.
- **No-LLM** — pure string transformations only; no second model call.
- **Conservative** — every repair triggers only on a verified failing pattern,
  never on borderline structures.

Current repairs (extend by adding a new `R-N` block plus a tag in the `repairs`
array; never remove an existing repair without consensus):

| Tag | Trigger | Action |
|---|---|---|
| `aos-script-injected` | `data-aos="..."` present, `aos.js` script tag missing | Inject the official AOS script tag before `</body>` |
| `aos-init-injected` | `data-aos` present, no `AOS.init()` call anywhere | Append a guarded `AOS.init()` to `artifacts.js` |
| `aos-orphan-css-stripped` | AOS stylesheet linked but no markers and no script | Remove the orphan stylesheet link |
| `aos-css-opacity-neutralized` | Inline `[data-aos]{opacity:0}` rule with no AOS JS at all | Remove the `opacity:0` declaration |
| `css-literal-escapes-unescaped` | Literal `\n` / `\t` / `\r` inside the CSS artifact | Convert to real whitespace |
| `phaser-parent-canvas-rewritten` | Phaser `parent: 'X'` while `<canvas id='X'>` exists | Rewrite that `<canvas>` element to a `<div>` with the same id |
| `tailwind-runtime-injected` | Three or more Tailwind utility classes, with neither Tailwind CDN nor compiled utility CSS | Inject pinned Tailwind 3.4.17 and a safe config for CSS custom-property colours |

When a repair fires, the route emits an `artifact_repaired` execution-log event
containing the list of triggered tags. Use those events as the canary metric for
prompt regressions: a sustained rise in any tag means the corresponding prompt
directive is losing effectiveness and should be revisited at the prompt layer
first, then strengthened in the repair if necessary.

---

## 8. Prompt Layer SSOT — Single Composition Path (PP-020)

Implemented per `docs/specs/PROMPT_LAYER_SSOT_SPEC.md` /
`PROMPT_LAYER_SSOT_EXECUTION_PLAN.md` (retired).

- **`PP-020` MUST:** the generation system prompt is composed ONLY inside
  `ResolvePromptExecution.execute()`
  (`apps/api/src/application/use-cases/ResolvePromptExecution.ts`), which calls
  `composeSystemPromptWithLayers()` (`application/llm/systemPromptComposer.ts`).
  One instance is wired by `composition/composeGenerationEngine.ts` for the API
  and the background worker. `GenerateArtifact` resolves every generation turn
  through it (chat, focused edit, background turn), and the
  `GET /projects/:projectId/llm/prompt-preview` dry run in `llmRoutes.ts` calls
  the same `resolvePromptExecution.execute()` without a provider call. Neither
  calls the composer directly. The old `resolveContext()` in `llmRoutes.ts` and
  the `composeSystemPrompt()` wrapper no longer exist.
- **`PP-020` MUST:** every new layer be registered in `PROMPT_LAYER_DESCRIPTORS`
  (`systemPromptComposer.ts`) — this is the only place layer order/identity is
  declared. Do not introduce a parallel registry.
- **`PP-020` MUST:** the frontend Prompt tab render ONLY from persisted
  `promptingTrace.layers` (real generations) or the `/llm/prompt-preview`
  dry-run response `layers[]` (next-request estimate) — via the single
  `apps/web/components/PromptLayersView.tsx` renderer. No client-side
  recomposition, heuristic text-splitting, or mock/fallback text.
- **`PP-020` MUST NOT:** Layer S (`template-skills`) be populated by ad-hoc
  route logic, database reads, raw ingestion files, or external source files.
  It is populated only by `resolveFilesystemTemplateSkills()` as described in
  `docs/specs/TEMPLATE_SKILLS_LAYER_S_IMPLEMENTATION.md` and governed by
  `docs/specs/TEMPLATE_SKILLS_LAYER_S_POLICY.md`.
- **`PP-020` MUST:** real generation, prompt preview, and persisted traces all
  use the same `ResolvePromptExecution` composition path. Do not add a second
  Layer S preview/composition path.

---

## 9. Exact Sent-Prompt Trace Parity (PP-021)

- **`PP-021` MUST:** `promptingTrace.messagesSentToLlm` persist the complete, ordered message array
  supplied to the provider. It is the authoritative audit record, not a reconstruction.
- **`PP-021` MUST:** `promptingTrace.effectiveSystemPrompt` be byte-identical to the system-message
  content in `messagesSentToLlm`.
- **`PP-021` MUST:** `promptingTrace.layers` contain every `PROMPT_LAYER_DESCRIPTORS` item in
  canonical order, including entries with `chars: 0` and source `empty`. Every non-empty span must
  slice the exact marker-wrapped segment from `effectiveSystemPrompt`.
- **`PP-021` MUST:** Layer V appear in every trace, including as an empty row when no capability is
  active. Missing Layer V, omitted layers, truncated prompt text, or a stored system prompt that
  differs from the provider message is a trace-integrity failure.
- **`PP-021` MUST:** the Prompt Inspector render persisted `promptingTrace` for a completed request
  and label `/llm/prompt-preview` only as a dry-run estimate for the next request.
- **`PP-021` MUST NOT:** focused-mode, governance, model, capability, or runtime prompt text be
  appended after `composeSystemPromptWithLayers()`. Register such text as a descriptor with a
  marker, source and span before provider send.
- **`PP-021` MUST:** use Layer Q (`focused-edit-protocol`) for focused edit instructions and
  focused governance. Layer Q remains present with `chars: 0` and source `empty` for normal
  generation.
- **`PP-021` MUST:** run `assertPromptTraceParity()` against the exact messages before the provider
  call. The frontend must not reconstruct missing legacy layers from prompt markers.

## 10. Until the single pipeline — new code must not add paths (PP-024 … PP-029)

Owner decision, 2026-12-08: the single modular pipeline of
[PROMPT_FLOW_MAP.md](../architecture/PROMPT_FLOW_MAP.md) §7 is a ROADMAP TODO, not current work.
Features keep shipping meanwhile, but **every change moves toward that design and none adds a new
divergence**. The map lists today's 15 assemblies, 7 routing points and per-flow logging; these
rules freeze that count.

- **`PP-024` MUST NOT:** add a new system-prompt builder or a new LLM call path. A new feature that
  needs the model extends an existing flow (prefer the generation composer, `ResolvePromptExecution`
  → `composeSystemPromptWithLayers`). If no flow fits, stop and ask the owner: the answer is a new
  profile in the target design, not a twelfth builder.
- **`PP-025` MUST:** add new context as a named block resolved **once** in a shared resolver (as
  `ResolveGuideContext` does) and pass the same text to every flow that needs it. Never rebuild the
  same context with a second function or a second budget. Untrusted text (web pages, user files)
  enters only as data under a header that says so, sanitised and bounded.
- **`PP-026` MUST:** choose models only through `resolveModelSelection` / the existing cascades.
  No new hard-coded provider or model fallback; refuse instead of substituting (Rule Zero).
- **`PP-027` MUST:** send every call to a paid provider through `ProviderGateway`
  (`apps/api/src/application/billing/ProviderGateway.ts`): `providerGateway().callJson(...)` or
  `.callStream(...)`, and `.recordRejection(...)` for a refusal before the provider. The gateway is
  the only cost path. It admits the attempt at the spend gate, holds and meters prepaid credit, and
  writes exactly one ledger row per attempt through `costLedgerUsageSink`, with pricing done by
  `CostTransactionService`. Its transport (`fetchProviderTransport.ts`) is the only provider
  `fetch`. Never call `fetch` on a provider, and never write a cost row yourself
  (`CostTransactionService.record*` is the sink's job, not a flow's). Journal before the call
  (`createPending` → `complete`/`fail`). Build the auth header with `providerAuth`
  (`resolveProviderAuthHeader`), never a private helper.
- **`PP-028` MUST:** when a change touches a flow, fix in the same change any divergence the map
  lists for the lines it touches, if it is small (step 1–3 items of §7.2); otherwise leave it and
  say so in the commit.
- **`PP-029` MUST:** update `PROMPT_FLOW_MAP.md` (inventory, matrix) in the same change whenever a
  flow, a layer or a routing point changes.
