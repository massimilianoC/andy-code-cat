# SSOT re-audit, 2026-12-11 (B5)

Scope: `apps/api`, `apps/web` and `packages/contracts` at `origin/develop` `13598044`. This is a read-only review: no code
was changed. Every finding below cites a `file:line` that was read for this audit. Paths are relative to the
repository root. The previous measurement is [PROMPT_FLOW_MAP.md](../architecture/PROMPT_FLOW_MAP.md) (2026-12-08,
`c2d8d29`). This audit re-measures it and adds the data, UI and documentation areas.

Since that measurement, the following landed: kiosk as a project (K1), the Arcade as the default kiosk, one UI, Vibe
mode, the accessibility layer W, multipage, web references, billing C0/B1/B2 (the provider gateway, statements,
spend modes, credit holds), the account project and Account Hub (B3/AH1), and B4a hardening.

## 0. Verdict

1. **The prompt pipeline held.** No new LLM call path and no new system-prompt builder appeared: 9 system-message
   sites, 16 provider calls and 7 routing points. All 16 provider calls in application code go through
   `ProviderGateway`, and so get the spend gate, one ledger row per attempt and the credit hold. The kiosk,
   Arcade, account, accessibility, SEO and web-reference modules added no LLM call. The divergences of the map's
   §7.2 steps 2–6 are all still open. One "resolved" claim in the map is not true: didactic still builds its own
   auth header.
2. **The money core is single-sourced:** one spend-mode enum, one rate card, one ledger writer
   (`costLedgerUsageSink`). Around it there are copies of constants, a dead rate-card option and an unpriced
   default model.
3. **The data SSOT has one user-visible defect.** Every Vibe or guided launch writes a brief of thousands of
   characters into `moodboard.projectBrief`. The contract caps that field at 500 characters, and the Hub's Brief
   tab sends the whole moodboard back, so the save is refused. The same launch stores the un-edited brief
   while the run certifies the edited one.
4. **UI reuse:** the Hub shell is reused correctly (the Kiosk Hub and the Account Hub are both `ProjectHubDialog`
   with `sections`). The largest copy is the game-player logic shared by `/arcade` and `/k/[slug]`.
5. **Docs:** INDEX has no broken links. The guardrails (PP-020, PP-027), `CODE_AGENT_INDEX.md` and
   `PROMPT_LAYER_SSOT_SPEC.md` describe names and places that no longer exist, and none of them names
   `ProviderGateway`.

## 1. Summary table

Status: **ok**, **drift** (a second copy or a stale description, no wrong behaviour yet) or **violation** (wrong
behaviour, or a rule broken). Severity: H (fix before the beta), M, L. Size: S (≤ ½ day), M (1–2 days), L (more).

| # | Area | Status | Evidence | Sev. | Proposed fix | Size |
|---|---|---|---|---|---|---|
| P1 | Provider calls through `ProviderGateway` | ok | 16 call sites, e.g. `apps/api/src/application/use-cases/GenerateArtifact.ts:633,698`, `VibePrefill.ts:818`, `application/media/generateImageWithSiliconFlow.ts:125`; the only provider `fetch` is `application/billing/fetchProviderTransport.ts:13`; admission at `ProviderGateway.ts:315,431` before `transport.send` at `:333,463`; one ledger writer `application/billing/costLedgerUsageSink.ts:28` | — | — | — |
| P2 | New prompt paths since 2026-12-08 | ok | `role: "system"` built in the same 9 places (§2.1); kiosk guest proposal reuses Vibe prefill with the contracts builder `packages/contracts/src/generator.ts:212` (shared by `apps/api/src/application/kiosk/KioskGuestCreation.ts:309` and `apps/web/lib/generators/composer.ts:30`) | — | — | — |
| P3 | Auth header outside `providerAuth` | drift | `apps/api/src/application/use-cases/AskDidacticQuestion.ts:96`, `GenerateDidacticKnowledge.ts:177` hard-code `Bearer`; `application/media/generateImageWithSiliconFlow.ts:138` uses the env key; the map says this is resolved (`PROMPT_FLOW_MAP.md:26-30`) | L | `resolveProviderAuthHeader` in didactic; correct the map | S |
| P4 | Hard-coded fallback model | violation (PP-026) | `FALLBACK_MODEL = "MiniMaxAI/MiniMax-M3"` in `VibeClassify.ts:26`, `VibePrefill.ts:31`, `OptimizeUserPrompt.ts:37`, `ResolvePipelineModelLock.ts:15`, `prompting/OptimizeImagePrompt.ts:20`, `prompting/SuggestProjectImageIdea.ts:20`; also `use-cases/admin/GetPlatformConfig.ts:48`, `packages/contracts/src/admin.ts:31` | M | Map §7.2 step 5: one router, refuse instead of substituting | M |
| P5 | Model routing in 7 places | drift (unchanged) | `resolveComposerCascade` at `ResolvePromptExecution.ts:302`, `DraftProjectTemplate.ts:114`, `OptimizeImagePrompt.ts:132`, `SuggestProjectImageIdea.ts:144`, `presentation/http/routes/didacticRoutes.ts:83`; `resolveModelSelection` at `VibeClassify.ts:229`, `VibePrefill.ts:700`, `OptimizeUserPrompt.ts:519`, `ResolvePipelineModelLock.ts:102`; the browser at `apps/web/components/dashboard/VibeCoreEntry.tsx:674-680` | M | Map §7.2 step 5 | L |
| P6 | Web chooses the model it sends | **fixed** 2026-12-11 (was: violation) | `apps/web/components/dashboard-v2/modelChoice.ts:15-18` says "for the label only… the choice itself is never made here"; its result is sent as the run's model: `VibeCoreEntry.tsx:355,441-442`, `apps/web/lib/arcade/arcadeRecipe.ts:107`. The server pins the same default itself (`apps/api/src/application/background/StartVibeBackgroundRun.ts:42-50`) | M | Send no model for "Automatico" and let the server pin it; keep the web copy for the label only | S |
| P7 | Didactic model resolved in a route | drift (unchanged) | `didacticRoutes.ts:60-122` builds `GetLlmCatalog` and `MongoUserRepository` inline and reads `llmPreferences` | L | Move into the use case, or into the one router | S |
| P8 | Layer D budgets / X gate / proposal D | drift (unchanged) | 21k `ResolvePromptExecution.ts:215`; 8k + 6k `application/vibe/VibeEntryStages.ts:185,233`; 6k `OptimizeUserPrompt.ts:411,418`; X gate `VibeEntryStages.ts:210` vs `ResolvePromptExecution.ts:233`; project D still built for the proposal (`VibeEntryStages.ts:178-203`, gated only at `:228`) | M | Map §7.2 step 4 | M |
| P9 | Guidelines not a registered layer | drift (unchanged) | `ResolvePromptExecution.ts:167-174` joins style, GUIDELINES and STYLE REFERENCE into C; registry `application/llm/systemPromptComposer.ts:31-48` has no U; `layerSources` has no C/G/D/X (`ResolvePromptExecution.ts:411-431`) | M | Map §7.2 step 3 | M |
| P10 | Suggest-image ignores the guide | drift (unchanged) | `presentation/http/routes/projectAssetRoutes.ts:484-492` (raw moodboard) vs `GenerateProjectImage.ts:146-153` (`withGuideStyle`) | L | Apply `withGuideStyle` in the route | S |
| P11 | Paid probes outside the gateway | drift | `apps/api/src/scripts/sf-probe.ts:165,206,230`, `fanout-probe.ts:136`, `prefill-fanout-probe.ts:110`, exposed as `sf:probe`, `fanout:probe` (`apps/api/package.json:17-18`) | L | State in the scripts that their cost is outside the ledger, or route through the gateway | S |
| D1 | Brief: moodboard vs contract limit | **fixed** 2026-12-11 (was: **violation**) | `LaunchGuidedProject.ts:46-51` writes the canonical brief (2,591 characters measured, comment `:59`) into `projectBrief`; `packages/contracts/src/moodboard.ts:19` `projectBrief: z.string().max(500)`, parsed at `UpdateProjectMoodboard.ts:21`; `apps/web/components/projectHub/HubBriefTab.tsx:124,162` loads the whole moodboard and sends it back | **H** | Raise the limit to the brief override's (`packages/contracts/src/pipelineRun.ts:257`, 40,000), or keep the generated brief out of the moodboard | S |
| D2 | Brief: two copies on an edited launch | **fixed** 2026-12-11 (was: violation (unchanged)) | `LaunchGuidedProject.ts:46` `buildNormalizedBrief(input.intake)` (no override) vs `LaunchWorkspacePipeline.ts:94` `buildCanonicalGenerationBrief(input.intake, input.intake.briefOverride)` | M | Pass the override to `LaunchGuidedProject` (map §7.2 step 2); same change as D1 | S |
| D3 | Style inheritance order and merges | drift | Spec order project → guide → account (`docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md` §1–2); the code fills project gaps from the account profile first (`buildStyleContextBlock`) and appends the guide block after (`ResolvePromptExecution.ts:170-174`). Five merge functions: `application/llm/styleContextBuilder.ts:19`, `application/guide/ResolveGuideContext.ts:43,134`, `application/prompting/buildImagePromptContext.ts:121-167`, `application/prompting/optimizeUserPromptInstruction.ts:81-100` | M | One `resolveInherited` (AH2), used by every flow | M |
| D4 | Project kind | drift | Owner: `projects.kind` via `apps/api/src/infra/repositories/projectKinds.ts:13-26`. Retyped: `domain/repositories/ProjectRepository.ts:15` (no `"account"`), `domain/repositories/ProjectNameDirectory.ts:8` (`"project"`), `presentation/http/types.ts:13`, `middlewares/sandboxMiddleware.ts:8` | L | One `PROJECT_KINDS` in the domain | S |
| D5 | "Is a game" rule | drift | `ARCADE_GAME_PRESET_IDS` (`packages/contracts/src/arcade.ts:44`, 4 presets) vs the web launch list putting `vr-aframe` and `interactive-story` in "game" (`apps/web/app/launch/[projectId]/page.tsx:115-120`); the `includes` check is repeated, e.g. `ResolvePromptExecution.ts:416` | L | `isArcadeGamePresetId()` in contracts; preset `family` served by the API | S |
| D6 | Draft status from the project name | drift | `"Vibe draft — "` in `apps/web/lib/projectGuide.ts:14`, `presentation/http/routes/vibecoreRoutes.ts:190`, `application/kiosk/KioskGuestCreation.ts:94` | L | One constant in contracts, later a `draft` flag | S |
| D7 | Kiosk configuration | ok | `projects.kiosk` on a `kind: "kiosk"` project; defaults only in `packages/contracts/src/kiosk.ts` (`DEFAULT_KIOSK_SETTINGS`, `kioskSettingsOf`). Leftovers: unused editor-grant schemas and constants (`kiosk.ts:333-347`), "UTC month" comments vs Europe/Rome | L | Delete the dead grant code; fix comments | S |
| D8 | Slug rules | **fixed** 2026-12-11 (was: ok, 2 copies) | Owner `packages/contracts/src/publish.ts:14-88` (`isPublicSiteSlug` :50, `isKioskSlug` :78, `KIOSK_ALLOWED_RESERVED` :71). Copies: the regex literal in `apps/web/app/workspace/features/header/usePublish.ts:232`; kiosk address inputs `maxLength={63}` (`apps/web/components/kiosk/KioskHubInfo.tsx:39`, `KioskTab.tsx:78`) where the rule allows 30 (the site input has 30, `components/workspace-v2/PublishMenu.tsx:160`) | M | Import `SLUG_FORMAT_RE`; export `SLUG_MAX` from contracts | S |
| D9 | Language | drift | UI list `["it","en"]` in `apps/web/lib/language.ts:10` and `apps/web/lib/i18n.ts:17`; brief says "Output language: en" when none is set (`application/prompting/buildCanonicalGenerationBrief.ts:46`), Layer L falls back to the request UI language (`ResolvePromptExecution.ts:379`) | M | `UI_LANGUAGES` in contracts; one language resolver for brief and Layer L | S |
| B1 | Spend mode | ok, 3 retypes | Owner `packages/contracts/src/credits.ts` → `apps/api/src/domain/billing/SpendMode.ts`. Retyped: `apps/api/src/config.ts:109`, `domain/entities/PlatformConfig.ts:329`, `apps/web/components/admin-v2/UserCreditsPanel.tsx:22` | L | Use the contracts enums | S |
| B2 | Credit units in the web | drift | `apps/web/lib/credits.ts:7-8` redeclares `MICRO_PER_CREDIT` / per-cent units of `domain/billing/Money.ts` | L | Export the units from contracts | S |
| B3 | Unpriced default models | **open, documented** 2026-12-11 (was: violation) | `defaultSiliconFlowCatalog.ts:8` dialogue default `MiniMaxAI/MiniMax-M3`; `application/llm/siliconflowPricing.ts` has only `MiniMax-M2.5` (`:81`); without a table or catalogue price, the pre-call estimate falls to the flat rate (`application/billing/callPricing.ts:69-91`) and the row is priced `estimate` (`application/cost/CostTransactionService.ts:208-217`) | M | Add the missing SiliconFlow prices; one `providerPriceOf` resolver | S |
| B4 | Dead rate-card option | **fixed** 2026-12-11 (was: violation) | `perType.useProviderCost` validated (`domain/billing/RateCard.ts:124,155`) and saved (`presentation/http/routes/costRoutes.ts:224`), never read by pricing (`CostTransactionService.ts:200-217`) | M | Implement it or remove it from the editor and contracts | S |
| B5 | Rates shown from env | **fixed** 2026-12-11 (was: violation) | `projectAssetRoutes.ts:420-424` reports `unitRates` from `env.COST_POLICY_*`, not from the active rate card | L | `CostTransactionService.instance.activeRateCard()` | S |
| B6 | User limits | violation | `User.limits` is written by `SetUserLimits.ts:17` and `AdminCreateUser.ts:35-36` and read only by admin listings (`ListUsers.ts:24`, `GetUserDetail.ts:28`); no quota check reads it | M | Enforce, or label it "not enforced" in the admin UI | S / M |
| B7 | Limits copied in web and env | drift | Attachment policy: API `PlatformConfig.ts:365-369` (12 files, 20 MB, 50 MB) vs the web start-up fallback `VibeCoreEntry.tsx:32-37` (10, 10 MB, 100 MB); multer `projectAssetRoutes.ts:80` hard-caps 20 MB whatever `UPLOAD_MAX_SIZE_BYTES` says | L | Serve the policy; derive multer's cap from env | S |
| B8 | Model catalogue defaults | drift | Task max-tokens: contract max 32,000, default 1,200 (`packages/contracts/src/admin.ts:33`) vs API defaults 64,000 (`PlatformConfig.ts:76,131,141`); dead env `ENRICHMENT_*_MODEL` (`config.ts:155-159`) behind a task setting that always resolves (`AssetEnrichmentPipeline.ts:407-409`); image model from env `SILICONFLOW_IMAGE_MODEL` (`GenerateProjectImage.ts:132`) while the catalogue's `image_gen` default (`defaultSiliconFlowCatalog.ts:13`) is never read | M | Contract max 64,000; drop the dead env; image model from the catalogue | S / M |
| U1 | Arcade player copied | violation | `apps/web/app/arcade/page.tsx` vs `apps/web/app/k/[slug]/page.tsx`: 128 lines identical in runs of 5 or more (e.g. arcade `:644-659` = kiosk `:626-641`, arcade `:957-975` = kiosk `:867-885`), with more near-identical code around them | M | `useArcadePlayer` hook and `<ArcadePlayView>` in `components/arcade` | L |
| U2 | Settings rows bypass `HubControls` | violation | Raw checkboxes in `apps/web/components/projectHub/AccessibilitySettings.tsx:75` and `DataNotificationSettings.tsx:59`; `components/projectHub` is absent from `GOVERNED_DIRS` (`apps/web/lib/__tests__/uiDesignRules.test.ts:10`) | L | `HubSettingRow` + `HubSwitch`; add the folder to the rule test | S |
| U3 | EUR formatters | drift | 11 local formatters, e.g. `components/dashboard-v2/format.ts:2-7` = `components/dashboard/UsageDashboard.tsx:22-27`; others round differently | M | One `formatCostEur` in `lib/format` | M |
| U4 | Cover/screenshot loader ×3 | drift | `components/projectHub/HubCover.tsx`, `components/projectHub/HubSeoTab.tsx:12,63`, `components/dashboard-v2/useProjectPreview.ts:7,42`, all importing `fetchThumbnailBlobUrl` from the otherwise unused classic `components/ProjectCard.tsx` | L | `useCoverImage` in `lib/thumbnail.ts` | S |
| U5 | Language selectors ×3 | drift | `components/LanguageSwitcher.tsx:8` (own `LANGS`), `components/shell/AccountMenu.tsx`, `components/account/AccountHubSections.tsx` | L | One `LanguageChoice` on `UI_LANGUAGES` | S |
| U6 | Hub shell reuse | ok | `components/kiosk/KioskHubDialog.tsx` and `components/account/AccountHubDialog.tsx:8,154` are `ProjectHubDialog` with `sections` | — | — | — |
| R1 | Guardrails name removed code | **fixed** 2026-12-11 (was: drift) | PP-020 places composition in "`resolveContext()` in `llmRoutes.ts`" (`docs/agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md:304`); it is `ResolvePromptExecution.ts:432` and `llmRoutes.ts` has no `resolveContext`. PP-027 (`:369`) says "record cost through `CostTransactionService`"; the only correct route is now `ProviderGateway` | M | Rewrite PP-020/PP-027 around `ResolvePromptExecution` and `ProviderGateway` | S |
| R2 | Code map stale | **fixed** 2026-12-11 (was: drift) | `docs/agents/CODE_AGENT_INDEX.md` (last changed 2026-12-01) lists 6 of 36 `application/` folders; it has no `billing`, `kiosk`, `account`, `guide`, `vibe` or `webReference` | M | Add the folders, and the "all provider calls through `ProviderGateway`" rule | S |
| R3 | Specs that say "built" | drift | `docs/specs/PROMPT_LAYER_SSOT_SPEC.md:85,163,223` (`PROMPT_LAYER_REGISTRY`, `promptLayerRegistry.ts`, `resolveContext` in llmRoutes: none exist; the registry is `PROMPT_LAYER_DESCRIPTORS`, no Layer W); `docs/specs/KIOSK_MODE.md:3-4` header "Next: §12" and §2 "Guest … cannot create, costs none" while guest creation is built (§11, `:419`); `docs/specs/MONTHLY_BILLING_SPEC.md:172` "spend modes (B3)" while they exist (C1). Unchanged from the map: PP-008 "D between B and C" (`GUARDRAILS.md:178`), stale letters and M2.5 in `docs/specs/PROMPTING_SERVICE_PLATFORM_SPEC.md:17-18,143`, `docs/project/ROADMAP.md:139` resume point, `:193` Layer S selection | L | Fix in one docs change | S |
| R4 | INDEX | ok | No broken relative link in `docs/INDEX.md` or the other live docs (the 4 regex hits are code in `FOCUSED_EDIT_SPEC.md` and `MULTI_DOMAIN_PUBLICATION.md`); every spec, architecture and guide file is linked. `PLATFORM_CAPABILITY_RUNTIME.md` has two rows (`INDEX.md:37-38`) | L | Merge the two rows | S |

## 2. Prompt paths against PROMPT_FLOW_MAP

### 2.1 Inventory

The map counted 17 provider `fetch` calls in 12 use cases, 11 builders and 15 system-prompt texts, and 7 routing
points. Today there are 16 calls: the 17th was the dead didactic non-stream path, removed on 2026-12-08. All of
them are `providerGateway().callJson/callStream`, and the transport is the only `fetch`.

| Map row | Flow | Call site today | Gateway | Journal | Ledger type | Change since the map |
|---|---|---|---|---|---|---|
| 1 | Vibe classify | `VibeClassify.ts:295` | yes | `createPending` | `LLM_PREPROMPT` | gateway (C0 M3) |
| 2–3 | Vibe prefill brief / proposal; kiosk guest proposal | `VibePrefill.ts:818` | yes | `createPending` | `LLM_BACKGROUND` | gateway; kiosk guest goes through `KioskGuestCreation.propose`, its refusals through `recordRejection` (`composition/composeKiosk.ts:161`) |
| 4 | Background run | rows 1, 2, 5 | yes | — | — | the "Automatico" pin moved from the route to `StartVibeBackgroundRun.ts:42-50`; the lock is still created at launch |
| 5–7 | Chat turn, focused edit, background turn / Arcade improve | `GenerateArtifact.ts:633` (JSON), `:698` (stream) | yes | `createPending` | `LLM_CHAT` | gateway (C0 M1), credit hold and live stop |
| 8 | Prompt preview | no call | — | — | — | — |
| 9 | Optimize prompt | `OptimizeUserPrompt.ts:638,737` | yes | `createPending`; `create` only for a refusal (`:316`) | `LLM_PROMPT_OPT` | gateway |
| 10 | Didactic knowledge | `GenerateDidacticKnowledge.ts:211` | yes | `createPending` | `LLM_DIDACTIC_KNOWLEDGE` | gateway; auth still hard-coded `Bearer` (`:177`) |
| 11 | Didactic ask | `AskDidacticQuestion.ts:129` | yes | `createPending` | `LLM_DIDACTIC_ASK` | gateway; dead copy gone; auth `Bearer` (`:96`) |
| 12 | Image idea | `prompting/SuggestProjectImageIdea.ts:203` | yes | `createPending`; `create` for refusals | `IMAGE_SUGGEST` | gateway; still no guide (P10) |
| 13 | Image prompt optimisation | `prompting/OptimizeImagePrompt.ts:202` | yes | `createPending` | `IMAGE_PROMPT_OPT` | gateway |
| 14 | Image generation | `media/generateImageWithSiliconFlow.ts:125` | yes | `createPending` in `GenerateProjectImage` | `IMAGE_GEN` | gateway; model still env (B8) |
| 15 | Document enrichment | `documents/enrichment/DocumentBriefExtractor.ts:403,501` | yes | `createPending` | `LLM_BACKGROUND` | gateway; brand docs still journal under `brand-doc:<userId>` (`EnrichBrandDocument.ts:87`) |
| 16 | Image vision | `documents/image/ImageAnalyzer.ts:160` | yes | `createPending` | `LLM_BACKGROUND` | gateway |
| 17 | Template draft | `DraftProjectTemplate.ts:175` | yes | `createPending` | `LLM_TEMPLATE_DRAFT` | gateway |
| — | `GenerateSectionedArtifact` | `scripts/fanout-probe.ts:195` only | no (script) | — | — | unchanged, not live |
| — | Probes `sf:probe`, `fanout:probe`, prefill probe | `scripts/*.ts` direct `fetch` | **no** | no | none | P11 |

System messages are built in the same 9 places as on 2026-12-08:
- `application/llm/llmMessageBuilder.ts:462` (the composer);
- `VibeClassify.ts:262`, `VibePrefill.ts:848`, `OptimizeUserPrompt.ts:436`;
- `GenerateDidacticKnowledge.ts:167`, `AskDidacticQuestion.ts:86`;
- `SuggestProjectImageIdea.ts:181`, `OptimizeImagePrompt.ts:171`;
- `DraftProjectTemplate.ts:135`.

Enrichment sends user-only messages. The hard-coded prompt texts are the ones the map lists (§5.3): no new
constant, and the task defaults in `PlatformConfig.ts` carry empty `systemTemplate`s. The web holds no prompt
text, and no provider URL.

### 2.2 Divergences of the map, re-measured

| Map ref | Divergence | Today |
|---|---|---|
| §5.1 Layer D | 3 budgets | open (P8) |
| §5.1 Layer X | 2 gates | open (P8) |
| §5.1 Style C | 4 builders | open, and 5 merge functions (D3) |
| §5.1 Guidelines | 3 placements; `ResolveGuideContext` instantiated inline twice | open: `ResolvePromptExecution.ts:167`, `GenerateProjectImage.ts:148` inline; injected at `composition/composeVibeEntryStages.ts:61` |
| §5.1 Auth | 7 private helpers | 6 moved to `providerAuth`; **didactic still hard-codes `Bearer`** (P3), so the map's "resolved" note is wrong for that flow |
| §5.4 Routing | 7 places | open (P5); browser routing point still live (`VibeCoreEntry.tsx:674-680`), and a second one, the default model sent from the web (P6) |
| §5.4 Fallback | MiniMax in 6 files | open, same 6 files (P4) |
| §5.5 Edited brief | two briefs in one prompt | open (D2), and the moodboard copy now also blocks Hub saves (D1) |
| §5.5 Journal vs lock stage | `generate` vs `focused_edit` | fixed (map note of 2026-12-08) |
| §5.6 Proposal builds D and drops it | | open (P8) |
| §3.8 Enrichment model | env fallback dead, unchecked model | open (B8) |
| §3.7 Image model | env, never checked | open (B8) |
| §7.2 step 1 | journal, ledger, auth hygiene | done except didactic auth |
| §7.2 steps 2–6 | brief, U layer, one D/X resolver, one router, profiles | not started |

New since the map, and conforming (PP-024/PP-025):
- web references: one resolver, `ResolvePromptExecution.ts:172`;
- Layer W: registered, `systemPromptComposer.ts:36`;
- multipage and SEO head: inside Layer A;
- kiosk guest proposal: reuses prefill;
- the spend gate, credit holds and live meter: inside the gateway, not in the flows.

## 3. Data SSOT: owners

| Concept | Owner | Second copies |
|---|---|---|
| Project identity and kind | `projects.kind` through `infra/repositories/projectKinds.ts` (absent = artifact, `kiosk`, `account`); `AccountProject` via `MongoAccountProjectRepository` | D4, D5, D6 |
| Kiosk configuration | `projects.kiosk` on the kiosk project; defaults in `contracts/kiosk.ts` | D7 (dead grant code only) |
| Brief | `PipelineRun.canonicalBrief` (certified); `ProjectMoodboard.projectBrief` (a copy) | D1, D2 |
| Style and brand | `ProjectMoodboard` (project), `UserStyleProfile` (account; moves to the account project in AH2), brand chain `ResolveBrandContext` | D3 |
| Slugs and addresses | `contracts/publish.ts`; shared namespace `infra/repositories/publicSlugNamespace.ts` | D8 |
| Spend mode, credits, rate card | `contracts/credits.ts` + `domain/billing/SpendMode.ts`; wallet in the ledger; `rate_card_versions` | B1, B2, B4, B5 |
| Provider prices | none single: `siliconflowPricing.ts`, admin catalogue price, OpenRouter live price, rate-card flat rate | B3 |
| User limits | none: `User.limits` is not enforced; per-area limits (background runs, kiosk caps, e-mail, attachments) each have one owner | B6, B7 |
| Language | UI: `UserPreferences.preferredLanguage` via `apps/web/lib/language.ts`; content: `Project.outputLanguage` | D9 |
| Model catalogue | `GetLlmCatalog` + `liveProviderCatalog.ts`; default pick `catalogModels.ts` `resolvePlatformDefault` | P4, P6, B8 |

## 4. What to fix before the beta, and what can wait

**Before the beta (ranked):**

1. **D1 + D2: the brief in the moodboard.** One change in `LaunchGuidedProject` and the contract limit. It is
   user-visible: the Hub's Brief save is refused on every Vibe or guided project. Size S.
2. **P6: the web sends the default model.** Send nothing for "Automatico" so the server's pin is the only
   decision. Size S.
3. **B3: price the default SiliconFlow models.** Prepaid credit is otherwise charged on the flat estimate for the
   default dialogue model whenever SiliconFlow serves text. Size S.
4. **B6: user limits.** Label them "not enforced" in the admin UI now; enforcing them is a separate decision.
   Size S.
5. **R1 + R2: PP-020, PP-027 and the code map.** Agents writing beta fixes read them, and they point at code that
   no longer exists. Size S.
6. **D8: kiosk address inputs at 30 characters** and the shared slug regex. Size S.
7. **B4 + B5: rate-card option and displayed rates.** Remove `useProviderCost` from the editor or implement it;
   read the rates shown from the active card. Size S.

**Can wait (after the beta):**
- The map's §7.2 steps 3–6: the U layer, one D/X resolver, one router (P4, P5, P7, P8, P9), profiles.
- The kind, game and draft rules (D4–D6), language lists (D9), style merges (D3, with AH2).
- The billing retypes (B1, B2) and catalogue defaults (B8).
- The UI consolidation (U1–U5).
- The probes (P11), the dead kiosk grant code (D7), and the spec text (R3, R4).

Each of these is drift without wrong behaviour today, except P10 (suggest-image ignores the guide), which is a
quality defect, not a data one.

## 5. Method and limits

- Prompt paths: every `fetch`, every HTTP client import, every `role: "system"`, every `resolveComposerCascade` /
  `resolveModelSelection` call and every `providerGateway()` call in `apps/api/src`, plus a search for provider URLs
  and prompt text in `apps/web` and `packages/contracts`.
- Data, billing and UI were swept by area. Each finding kept here was re-read at the cited lines. Duplication counts
  for U1 come from a line-run comparison (runs of 5 or more identical trimmed lines).
- No database, server or LLM was queried. Live routing still depends on `PlatformConfig` and the deploy env, as
  the map's §8 says. D1 is established from the code path (writer, contract and Hub save), not reproduced on a
  running stack.

## 6. Fix status (2026-12-11, branch `fix/b5-ssot-findings`)

The before-beta rows below were fixed or settled on `fix/b5-ssot-findings`. The table in §1 marks
them. B6 (user limits) was not in that change's scope and is still open.

| # | What changed |
|---|---|
| D1 | `CANONICAL_BRIEF_MAX_CHARS` (40,000, `packages/contracts/src/pipelineRun.ts`) bounds both the edited brief and `moodboard.projectBrief`. `targetBusiness` and `styleNotes` get bounds that cover what the launch writes (`MOODBOARD_TARGET_BUSINESS_MAX_CHARS`, `MOODBOARD_STYLE_NOTES_MAX_CHARS`). Existing long moodboards save again. Test: `apps/api/src/application/use-cases/__tests__/LaunchGuidedProject.moodboard.test.ts`. |
| D2 | `LaunchWorkspacePipeline` builds the brief once, with `briefOverride`, and passes it to `LaunchGuidedProject`. The moodboard, the returned brief and the certified brief are the same text. |
| P6 | With "Automatico" the web sends no model (`VibeCoreEntry.tsx`, `arcadeRecipe.ts`). `pinAutomaticModel` (`application/llm/catalogModels.ts`) is the one server pin, used by `StartVibeBackgroundRun` and the `/vibecore/classify` and `/vibecore/prefill` routes. Guided launch already sent none (the lock pins it). The kiosk owner start sends none, and kiosk guests never send one. The kiosk owner's proposal (`/vibecore/prefill` from `/k/[slug]`) moves from the task setting to the pinned default; the guest's proposal still cascades from the task setting (`PROMPT_FLOW_MAP.md` §3.4 note; owner decision pending). |
| B3 | Not fixed: no file in the repository gives an authoritative per-token price for `MiniMaxAI/MiniMax-M3`. The table's source CSV is not in the repository, and the plans spec gives only ledger averages. Production runs dialogue on OpenRouter, but SiliconFlow dialogue stays reachable. Recorded in `docs/project/KNOWN_ISSUES.md`, with the operator's interim path (a catalogue price through the admin model route). |
| D8 | `SLUG_MAX_CHARS` (30) in `packages/contracts/src/publish.ts` bounds `SLUG_FORMAT_RE` and every address input (`KioskHubInfo.tsx`, `KioskTab.tsx`, `PublishMenu.tsx`). `usePublish.ts` imports `SLUG_FORMAT_RE`. |
| B4 | `perType.useProviderCost` is retired, not implemented: it is gone from the contract, the save route and the validation. Stored versions stay readable, and a new version built over one drops it. |
| B5 | `CostTransactionService.unitRates(resourceType)` reads the active card with the type's override. The asset route shows it instead of `env.COST_POLICY_*`. |
| R1 | PP-020 names `ResolvePromptExecution` (generation and preview), and PP-027 names `ProviderGateway` as the only cost path. |
| R2 | `docs/agents/CODE_AGENT_INDEX.md` maps every `application/` folder and states the gateway rule. |
