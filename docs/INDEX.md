# Documentation Index

This repository keeps the root intentionally small. Long-form documentation, specifications, and runbooks live under `docs/` and are linked here for both humans and coding agents.

## Agent-First Reading Order

Read in this order before making changes:

1. [AGENTS.md](../AGENTS.md) — repository contract, architecture rules, sandbox requirements
2. [docs/agents/CODE_AGENT_INDEX.md](agents/CODE_AGENT_INDEX.md) — codebase map and implementation boundaries
3. [docs/architecture/BOOTSTRAP_ARCHITECTURE.md](architecture/BOOTSTRAP_ARCHITECTURE.md) — current platform shape
4. [docs/archive/specs/PIPELINE_LAYERS.md](archive/specs/PIPELINE_LAYERS.md) — generation pipeline and layer model
5. [docs/security/SECURITY_BASELINE.md](security/SECURITY_BASELINE.md) — security, auth, and isolation baseline
6. [docs/guides/GITFLOW_RELEASE_POLICY.md](guides/GITFLOW_RELEASE_POLICY.md) — branch and release governance
7. [docs/runbooks/TESTABLE_STEPS.md](runbooks/TESTABLE_STEPS.md) — verification path for current milestones
8. [docs/SSOT_STATUS.md](SSOT_STATUS.md) — required before touching model selection, prompt composition, or the artifact write path; it supersedes the older SSOT trackers and analyses that `CODE_AGENT_INDEX.md` still lists

---

## Product & Project

| Document | Description |
| --- | --- |
| [README.md](../README.md) | Public project overview, quick start, and positioning |
| [docs/project/PRODUCT_VISION.md](project/PRODUCT_VISION.md) | Current product vision: interactive artifact platform, VibeCore/Workspace/Didactic modes, Layer S direction, deferred BaaS boundary |
| [docs/project/ROADMAP.md](project/ROADMAP.md) | Project roadmap and release direction |
| [docs/releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) | Release notes, newest first, with upgrade notes per release |
| [docs/project/KNOWN_ISSUES.md](project/KNOWN_ISSUES.md) | Cross-cutting defects and small gaps found in real use, queued for the next review/refactor/fix pass |
| [docs/SSOT_STATUS.md](SSOT_STATUS.md) | **Start here for model routing, prompt composition and artifact versioning:** the single consolidated status of the SSOT programme — what is actually live in code, what is genuinely still open, and which older documents it retires |
| [docs/project/WORKFLOW_PIPELINE_MODULARIZATION_PLAN.md](project/WORKFLOW_PIPELINE_MODULARIZATION_PLAN.md) | ⚠️ Deferred architecture reference for future generic/node workflows; not the current implementation plan |
| [docs/PRIVATE_CONFIG_GUIDE.md](PRIVATE_CONFIG_GUIDE.md) | Owner-only guidance for public/private repo hygiene |

---

## Architecture

| Document | Description |
| --- | --- |
| [docs/architecture/DATA_MODEL.md](architecture/DATA_MODEL.md) | The MongoDB collections by area, with their repository and specification (kept in sync by a test) |
| [docs/architecture/BOOTSTRAP_ARCHITECTURE.md](architecture/BOOTSTRAP_ARCHITECTURE.md) | Current implementation shape: services, route surface, frontend modes, media/storage, and governance baseline |
| [docs/architecture/PLATFORM_CAPABILITY_RUNTIME.md](architecture/PLATFORM_CAPABILITY_RUNTIME.md) | Declarative capability boundary, runtimePlan registry, separate browser assets, generated-JS gate, and mailto privacy contract |
| [docs/architecture/PLATFORM_CAPABILITY_RUNTIME.md](architecture/PLATFORM_CAPABILITY_RUNTIME.md) | Current deferred-R4 architecture decision for declarative capabilities, Layer V/runtime separation, tenant/project/capability data scope, Forms Inbox, GDPR tooling, secure automations and service roadmap |
| [docs/security/SECURITY_BASELINE.md](security/SECURITY_BASELINE.md) | Auth baseline, tenant isolation, and operational security rules |
| [docs/security/NODE22_RUNTIME_UPGRADE.md](security/NODE22_RUNTIME_UPGRADE.md) | Node 20 (EOL) → Node 22 runtime upgrade for CVE-2026-111497: images on `node:22.23.5-alpine` |

---

## Agent Navigation

| Document | Description |
| --- | --- |
| [docs/agents/CODE_AGENT_INDEX.md](agents/CODE_AGENT_INDEX.md) | Primary entry point for coding agents |
| [docs/agents/LLM_PROVIDER_HANDOFF_RECAP.md](agents/LLM_PROVIDER_HANDOFF_RECAP.md) | LLM provider and chat-preview implementation notes |
| [docs/agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md](agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md) | Layer ownership map and collision-prevention rules for parallel agents |
| [docs/reports/PROMPT_LAYER_DEDUP_2026-07-02.md](reports/PROMPT_LAYER_DEDUP_2026-07-02.md) | Prompt-layer dedup note: single-source ownership for high-salience rules to reduce reasoning self-loops in Layer 1 generation |

---

## Guides & Runbooks

| Document | Description |
| --- | --- |
| [docs/runbooks/TESTABLE_STEPS.md](runbooks/TESTABLE_STEPS.md) | Baseline checks plus current active validation tracks, including local publish persistence, Tailwind artifact-repair, and nginx-recreation checks |
| [docs/runbooks/PRESET_RESEED.md](runbooks/PRESET_RESEED.md) | Local, deploy-stack, and remote-server procedure for reseeding project template models from the static preset catalog |
| [docs/runbooks/CDN_COMPATIBILITY.md](runbooks/CDN_COMPATIBILITY.md) | Verified CDN whitelist and compatibility notes for generated interactive, game, 3D, and VR artifacts |
| [docs/runbooks/PRODUCTION_HARDENING_PLAN.md](runbooks/PRODUCTION_HARDENING_PLAN.md) | Production hardening and deployment safety guidance |
| [docs/runbooks/BETA_LAUNCH_HARDENING_PLAN.md](runbooks/BETA_LAUNCH_HARDENING_PLAN.md) | Beta-readiness checklist |
| [install.sh](../install.sh) | Self-configuring one-file installer — local and domain modes, auto SSL via certbot |
| [docs/guides/LOCAL_DOCKER_START.md](guides/LOCAL_DOCKER_START.md) | Local Docker workflow for dev and deploy-like stacks |
| [docs/research/ARCADE_GAMES_RESEARCH_2026-11-25.md](research/ARCADE_GAMES_RESEARCH_2026-11-25.md) | Arcade research: genres by generation reliability, quality dynamics, verified CDN game libraries, allowlist problems and backlog |
| [docs/research/SDK_PLAN_REVIEW_2026-11-30.md](research/SDK_PLAN_REVIEW_2026-11-30.md) | Review (dated) of the SDK plan against the owner decisions of 2026-11-30: coherence findings, revised slices (P0, M1, P1, L1, E1, R0, P2, M2, S1, P4, D3, E2) with gates, compatibility matrix, e-mail, legal pages and metadata/badge designs, owner questions |
| [docs/research/PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md](research/PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md) | Review (dated): system prompt size per layer and preset, measured adherence rule by rule, redundancy and contradictions with proposed cuts and token savings, M1 scanner rule set and stress batch criteria; contracts for `Andy.site` pages, site-declared records (manifest v2, D3b) and the export kit (ZIP layout, kit transport, standalone server), with dependency order |
| [docs/specs/PROJECT_DATA_STORE.md](specs/PROJECT_DATA_STORE.md) | Proposal: one data layer for N services per project — records, per-subject state, closed access policies, subjects (owner, player, visitor, member), quotas, isolation contract test, phases D0–D5 and owner decisions |
| [docs/specs/ARCADE_MODE_MVP.md](specs/ARCADE_MODE_MVP.md) | Andy Arcade: game-console mode over the shared core — shelf, gamepad runtime, playability prompt block, leaderboard capability, and how to build another mode |
| [docs/specs/ARCADE_SDK.md](specs/ARCADE_SDK.md) | Arcade SDK (`window.AndyArcade` v4, the `arcade` module of the platform runtime): touch controls, gestures, page lock, canvas fit, pause, haptics, audio unlock, saves, exit and error reporting, delivered in the Arcade, the preview, published sites and ZIP exports |
| [docs/specs/ANDY_RUNTIME.md](specs/ANDY_RUNTIME.md) | Platform runtime `window.Andy`: module registry, plan resolver, one hashed bundle and one injection point for preview, Arcade, publish and ZIP; transports (seam for the export kit); error model and `andy:refused` |
| [docs/specs/ARTIFACT_SCANNER.md](specs/ARTIFACT_SCANNER.md) | M1 deterministic artifact scanner: `artifactProfile` stored with every new version, diagnostic codes and score, read API, shelf badges, the stress-batch harness and its cost gate |
| [docs/specs/ANDY_RUNTIME_DELIVERY_PROPOSAL.md](specs/ANDY_RUNTIME_DELIVERY_PROPOSAL.md) | AL-032 proposal "AL-P": one platform runtime bundle delivered the same way in preview, Arcade, publish and ZIP; what changes for published copies (nothing until republish) |
| [docs/guides/PUBLISHED_SITE_ADDRESSES.md](guides/PUBLISHED_SITE_ADDRESSES.md) | Published site addresses: `/p/{id}/` and `/{slug}/`, the superadmin publish URL mode (path or subdomain), server and domain moves |
| [docs/guides/AGENT_RELEASE_CHECKLIST.md](guides/AGENT_RELEASE_CHECKLIST.md) | Release and branch checklist for agents |
| [docs/guides/GITFLOW_RELEASE_POLICY.md](guides/GITFLOW_RELEASE_POLICY.md) | Gitflow branch semantics and release policy |
| [docs/guides/AUTH_HARDENING.md](guides/AUTH_HARDENING.md) | Authentication hardening notes: tokens, refresh, rate limits |
| [docs/guides/PUBLIC_REPO_CHECKLIST.md](guides/PUBLIC_REPO_CHECKLIST.md) | Public repository safety and sanitization checklist |
| [docs/guides/OPENROUTER_INTEGRATION_GUIDE.md](guides/OPENROUTER_INTEGRATION_GUIDE.md) | OpenRouter setup and multi-provider notes |
| [docs/guides/I18N.md](guides/I18N.md) | Internationalization guide and translation workflow |
| [docs/guides/LLM_JSON_PARSING_GUIDELINES.md](guides/LLM_JSON_PARSING_GUIDELINES.md) | Reusable guide: parsing, repair, and normalization of LLM JSON output |
| [docs/guides/MULTIPROVIDER_LLM_BEST_PRACTICES.md](guides/MULTIPROVIDER_LLM_BEST_PRACTICES.md) | Best practices for multi-provider LLM systems: catalog, routing, cost, background tasks, image gen |

---

## Core Technical Specifications

| Document | Description |
| --- | --- |
| [docs/specs/COST_TRANSACTION_LEDGER_SPEC.md](specs/COST_TRANSACTION_LEDGER_SPEC.md) | Centralized cost-transaction ledger — atomic per-event billing, configurable rates, policy enforcement, and SuperAdmin cost UI |
| [docs/specs/COST_PRICING_SSOT_SIMPLIFICATION_PLAN.md](specs/COST_PRICING_SSOT_SIMPLIFICATION_PLAN.md) | Low-overhead implementation plan to standardize pricing around `CostTransactionService`, `PlatformConfig.costRates`, and the `cost_transactions` ledger as the single source of truth |
| [docs/specs/COST_ANALYTICS_DASHBOARDS_SPEC.md](specs/COST_ANALYTICS_DASHBOARDS_SPEC.md) | User Usage tab and Admin Cost Intelligence dashboard — multi-dimensional cost explorer across providers, models, users, and projects |
| [docs/specs/DIDACTIC_MODE_SPEC.md](specs/DIDACTIC_MODE_SPEC.md) | Didactic Mode — read-only artifact interrogation layer: knowledge generation, Q&A, quizzes, dual-view, and cost tracking |
| [docs/specs/PROMPT_LAYER_SSOT_SPEC.md](specs/PROMPT_LAYER_SSOT_SPEC.md) | Prompt Layer SSOT — canonical layer registry, MongoDB override chain, self-describing markers, persisted trace, 1:1 superadmin/sent/stored/displayed correspondence |
| [docs/specs/PROMPT_LAYER_COMPACTION_SPEC.md](specs/PROMPT_LAYER_COMPACTION_SPEC.md) | ⏸️ Specified, not implemented — Layer K context compaction: binary threshold on the composed system prompt, contract/evidence layers preserved, deferred with measured evidence |
| [docs/specs/EXECUTION_LOG_SPEC.md](specs/EXECUTION_LOG_SPEC.md) | Structured operational audit logging |
| [docs/specs/ARTIFACT_LIFECYCLE_SPEC.md](specs/ARTIFACT_LIFECYCLE_SPEC.md) | **Binding** — artifact versioning, seed/branching, activation, publication, traceability (`AL-NNN`) |
| [docs/specs/FOCUSED_EDIT_SPEC.md](specs/FOCUSED_EDIT_SPEC.md) | Focused editing behavior and constraints |
| [docs/specs/OUTPUT_LANGUAGE_CONTROL_SPEC.md](specs/OUTPUT_LANGUAGE_CONTROL_SPEC.md) | Output language control — Layer L, per-mode resolution chain, contract changes, UI selector, Workspace fallback |

---

## Feature Specifications

| Document | Description |
| --- | --- |
| [docs/specs/EXPORT_AND_PUBLISH_SPEC.md](specs/EXPORT_AND_PUBLISH_SPEC.md) | ZIP export and web publishing model |
| [docs/specs/PROJECT_HUB_SPEC.md](specs/PROJECT_HUB_SPEC.md) | Project Hub: PROGETTO tab in the workspace and large dialog from the library (INFO, MEDIA, DATI, ANALYTICS, BRIEF), form tables with CSV `;`, export register, per-project notifications, form e-mail via noreply, anonymous server-side analytics; phases H1–A2 |
| [docs/specs/PROJECT_DATA_PANEL.md](specs/PROJECT_DATA_PANEL.md) | Owner's project data panel: every record a platform capability stored (leaderboards, …) — browse, JSON view, delete, typed-confirmation clear, JSON/CSV export; the capability contract and how to add one |
| [docs/specs/GENERATION_PROGRESS_INSPECTOR_PLAN.md](specs/GENERATION_PROGRESS_INSPECTOR_PLAN.md) | **Proposed, not implemented** — why the first generation feels silent, and an incremental plan for real progress events and an inspector panel |
| [docs/specs/SESSION_INSPECTOR_SPEC.md](specs/SESSION_INSPECTOR_SPEC.md) | **Feature B, ready to implement** — the Prompt view becomes three collapsible blocks (Vibe / Zero Effort / Generation) reading only what the database already owns |
| [docs/specs/PROMPT_LAYER_REDUNDANCY_ANALYSIS.md](specs/PROMPT_LAYER_REDUNDANCY_ANALYSIS.md) | **Feature C** — measured on real runs: no literal redundancy exists, 25% of the prompt is static boilerplate that caching handles for free, and the question worth asking instead |
| [docs/specs/PREFILL_PARALLELISATION_FINDINGS.md](specs/PREFILL_PARALLELISATION_FINDINGS.md) | **Tested and rejected** — splitting the Zero Effort prefill across parallel calls is slower, costlier and less complete; why, and what would change the answer |
| [docs/specs/INTERRUPTED_RUN_RECOVERY.md](specs/INTERRUPTED_RUN_RECOVERY.md) | Resume a broken generation from its own partial answer and reasoning instead of restarting — prerequisite built, offer not |
| [docs/specs/BACKGROUND_RUNS.md](specs/BACKGROUND_RUNS.md) | **In delivery (MVP)** — Vibe runs in background: detached from the browser, auto-approved brief, auto-publish at /p/{publishId}/ with a proposed slug, in-app notice; decisions (§6), delivery per phase (§7): one generation engine (`GenerateArtifact`), Mongo queue + `worker` process, orchestrator, API/UI |
| [docs/specs/MULTI_MODEL_PARALLEL_RUNS.md](specs/MULTI_MODEL_PARALLEL_RUNS.md) | **Parked idea** — one input, several models at once, three versioned artifacts to choose from; what already exists for it and what makes it hard |
| [docs/specs/SESSION_REDUNDANCY_ANALYSIS.md](specs/SESSION_REDUNDANCY_ANALYSIS.md) | Measured on a real exported session — which duplications are harmless, which one diverges, and the two references that were missing |
| [docs/specs/SESSION_RECONSTRUCTION_CERTIFICATE.md](specs/SESSION_RECONSTRUCTION_CERTIFICATE.md) | **The checkable claim** — eight questions the database must answer from a workSessionId alone, the verification query, and the holes still open |
| [docs/specs/SESSION_TRACING_EXECUTION_PLAN.md](specs/SESSION_TRACING_EXECUTION_PLAN.md) | **Assignment brief for implementing agents** — six work packages closing the artifact SSOT violation, unifying cost into one referential record, completing the journal, and enabling replay experiments |
| [docs/specs/WORK_SESSION_TRACING_SPEC.md](specs/WORK_SESSION_TRACING_SPEC.md) | **Proposed** — one work-session id spanning every prompt, response, cost and endpoint of a run; audit of what the 13 LLM call sites record today |
| [docs/specs/PARALLEL_SECTION_GENERATION_SPEC.md](specs/PARALLEL_SECTION_GENERATION_SPEC.md) | **Proposed, not implemented** — splitting the monolithic `generate` stage into a planned, per-section parallel fan-out; model-lock, cost and coherence constraints |
| [docs/specs/I18N_ARTIFACTS_SPEC.md](specs/I18N_ARTIFACTS_SPEC.md) | Multilingual support for LLM-generated artifact websites — post-publication translation pipeline |
| [docs/specs/UX_REVIEW_AND_PUBLISH_SPEC.md](specs/UX_REVIEW_AND_PUBLISH_SPEC.md) | Review workspace and publish flow |
| [docs/specs/WYSIWYG_EDIT_MODE_SPEC.md](specs/WYSIWYG_EDIT_MODE_SPEC.md) | WYSIWYG editor architecture and milestones |
| [docs/specs/ONBOARDING_AND_STYLE_PROFILING_SPEC.md](specs/ONBOARDING_AND_STYLE_PROFILING_SPEC.md) | Onboarding, style profiling, and Layer 0 context |
| [docs/specs/PRESET_TYPED_SPECS.md](specs/PRESET_TYPED_SPECS.md) | Preset catalog, output contracts, and prompt modules |
| [docs/specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md](specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md) | Target architecture for structured LLM media manifests, deterministic backend media resolution, provider policy, asset persistence, notifications, and snapshot/publish guardrails |
| [docs/specs/ARTIFACT_MEDIA_ORCHESTRATOR_GAPS.md](specs/ARTIFACT_MEDIA_ORCHESTRATOR_GAPS.md) | Implementation-ready backlog of remaining gaps against the Artifact Media Orchestrator spec (per-gap files, fix, acceptance, effort) |
| [docs/specs/MINIMAX_M3_CONVERSATION_MEDIA_PARITY_SPEC.md](specs/MINIMAX_M3_CONVERSATION_MEDIA_PARITY_SPEC.md) | Local Docker + MongoDB analysis of a successful MiniMax M3 media-bearing run: snapshot/media success, conversation parity gap, traceability deficits, and operational plan for manual or automatic keyed media replay |
| [docs/specs/MEDIA_STRATEGY_RESOLVER_PIPELINE_SPEC.md](specs/MEDIA_STRATEGY_RESOLVER_PIPELINE_SPEC.md) | Proposed next evolution for frontend-selectable media strategies: stock search, AI image generation, project/user assets, hybrid context planning, structured JSON planner outputs, failure traces, admin UI, and Playwright E2E |
| [docs/specs/IMAGE_FETCH_PERSISTENCE_REFACTOR_PROPOSAL.md](specs/IMAGE_FETCH_PERSISTENCE_REFACTOR_PROPOSAL.md) | ⚠️ DEPRECATED / historical — Wave-1 analysis, superseded by [ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md](specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md). Kept for context only. |
| [docs/specs/SECTION_CONTEXT_OPT_SPEC.md](specs/SECTION_CONTEXT_OPT_SPEC.md) | Section-aware context optimization |
| [docs/specs/PROMPT_OPTIMIZER_SPEC.md](specs/PROMPT_OPTIMIZER_SPEC.md) | Prompt optimizer UX and guardrails — explicit user action only; not for runs with skip policy |
| [docs/specs/PROMPTING_SERVICE_PLATFORM_SPEC.md](specs/PROMPTING_SERVICE_PLATFORM_SPEC.md) | Internal prompting platform and audit model |
| [docs/specs/TEMPLATE_SKILLS_INJECTION_PLAN.md](specs/TEMPLATE_SKILLS_INJECTION_PLAN.md) | ⚠️ Historical implementation plan for Layer S; runtime is implemented and active policy/implementation specs govern future work |
| [docs/specs/TEMPLATE_SKILLS_LAYER_S_POLICY.md](specs/TEMPLATE_SKILLS_LAYER_S_POLICY.md) | Project policy for filesystem-first Layer S: ownership, source-of-truth files, selection rules, validation workflow, impact evaluation, and rollback |
| [docs/specs/TEMPLATE_SKILLS_LAYER_S_IMPLEMENTATION.md](specs/TEMPLATE_SKILLS_LAYER_S_IMPLEMENTATION.md) | Implemented filesystem resolver for Layer S: by-template folder loading, env controls, prompt trace, DB logging, Docker packaging, and validation |
| [docs/specs/LLM_PROVIDER_CATALOG_ALIGNMENT_SPEC.md](specs/LLM_PROVIDER_CATALOG_ALIGNMENT_SPEC.md) | Summary spec for provider compatibility fixes, single-source catalog alignment, shared picker UI, validation status, and review perimeter |
| [docs/specs/MULTIMODE_UX_MVP_EXECUTION_SPEC.md](specs/MULTIMODE_UX_MVP_EXECUTION_SPEC.md) | ⚠️ Historical Guided Mode/Workspace MVP execution reference; superseded for implementation sequencing by the SSOT program |
| [docs/specs/ZERO_EFFORT_MEDIA_ASYNC_EVOLUTION_SPEC.md](specs/ZERO_EFFORT_MEDIA_ASYNC_EVOLUTION_SPEC.md) | Evoluzione Zero Effort: media upload step, Layer F media context nel prompt, async job tracking, notifiche email/Telegram |
| [docs/specs/ASSET_AWARE_CONTEXT_ENRICHMENT_SPEC.md](specs/ASSET_AWARE_CONTEXT_ENRICHMENT_SPEC.md) | Asset-aware prompt enrichment plan |
| [docs/specs/DOCUMENT_CONTEXT_LAYER_SPEC.md](specs/DOCUMENT_CONTEXT_LAYER_SPEC.md) | Document Context Layer — PDF/DOCX parsing, image vision analysis, AssetEnrichmentTrace envelope, and Layer D prompt injection |
| [docs/specs/DOCUMENT_FORMAT_COVERAGE_EXTENSION_PLAN.md](specs/DOCUMENT_FORMAT_COVERAGE_EXTENSION_PLAN.md) | Proposed additive extension of document-format coverage in the enrichment pipeline — legacy `.doc` (OLE), RTF and ODT parsers inside the existing `DocumentParser` pattern, four-map mime synchronization, package research and tests |
| [docs/specs/IMAGE_PROMPTING_PIPELINE_SPEC.md](specs/IMAGE_PROMPTING_PIPELINE_SPEC.md) | Structured image prompting, context enrichment, and versioning-aligned pipeline |
| [docs/specs/BAAS_SERVICES_SPEC.md](specs/BAAS_SERVICES_SPEC.md) | Broad BaaS capability catalog; historical SDK sketches are superseded by the Platform Capability Runtime decision and event-driven security model |
| [docs/specs/FORM_RUNTIME_BAAS_IMPLEMENTATION_PLAN.md](specs/FORM_RUNTIME_BAAS_IMPLEMENTATION_PLAN.md) | Agent-executable first capability: declarative forms, mailto/relay/capture, scoped Forms Inbox persistence, Layer V/runtime parity, privacy policy, tests and delivery waves |
| [docs/specs/FORM_RUNTIME_MAILTO_FOUNDATION.md](specs/FORM_RUNTIME_MAILTO_FOUNDATION.md) | Definitive mailto v1 form runtime: Layer V ownership, canonical snapshots, owner configuration, deterministic multi-step compilation, and isolated E2E |
| [docs/specs/FORMS_CAPTURE.md](specs/FORMS_CAPTURE.md) | Saved form submissions (`capture` mode): same-origin public submit path, server-side manifest validation, trust boundary, `form_submissions` data, project data capability, retention and GDPR notes |
| [docs/specs/RAG_CHATBOT_SPEC.md](specs/RAG_CHATBOT_SPEC.md) | RAG chatbot integration for generated sites |
| [docs/specs/SUPER_ADMIN_SPEC.md](specs/SUPER_ADMIN_SPEC.md) | Superadmin controls and platform governance |
| [docs/specs/ADMIN_MODEL_CONSOLE_UX_SPEC.md](specs/ADMIN_MODEL_CONSOLE_UX_SPEC.md) | Recorded, not implemented: a clearer superadmin console for models, providers and routing |
| [docs/specs/FIRST_INSTALL_SETUP_SPEC.md](specs/FIRST_INSTALL_SETUP_SPEC.md) | First-install wizard, guided server config, superadmin seed, emergency DB promotion |
| [docs/specs/MULTIDOMAINS_IMPLEMENTATION_PLAN.md](specs/MULTIDOMAINS_IMPLEMENTATION_PLAN.md) | Multi-domain deployment implementation plan — R3.1–R3.4, nginx vhost generation, SSL automation, domain admin API/UI |
| [docs/specs/USER_SETTINGS_AND_API_KEYS_SPEC.md](specs/USER_SETTINGS_AND_API_KEYS_SPEC.md) | R3.5 — User-owned API keys (programmatic access) and unified role-scoped settings panel |
| [docs/specs/DATA_IMPORT_ENGINE.md](specs/DATA_IMPORT_ENGINE.md) | Data files in MEDIA (CSV, Excel, JSON, XML, SQL): the same attachment enrichment flow, the tabular knowledge digest the model reads instead of rows, bounds, when it is worth it, and the planned read-only dataset SDK (phases 3–5) |
| [docs/specs/WEB_REFERENCE_FETCH_SPEC.md](specs/WEB_REFERENCE_FETCH_SPEC.md) | Proposal: a link in the vibe prompt or a MEDIA URL reference fetched, rendered and screenshotted as style/content context (existing enrichment pipeline), SSRF guard and isolated browser, optional menu crawl, cost, effort |
| [docs/specs/LOCATE_AND_EDIT_ASSISTANT_SPEC.md](specs/LOCATE_AND_EDIT_ASSISTANT_SPEC.md) | Proposal: "Trova e modifica" — from Didactic Mode, locate 1–4 places with a short diagnosis, ask 1–2 targeted questions, patch only the confirmed lines (server-taken anchors, focused mode on the whole version), inline diff accept/reject, verify with scanner and preview errors |
| [docs/specs/GUIDED_MODE_PREFILL_SPEC.md](specs/GUIDED_MODE_PREFILL_SPEC.md) | Guided Mode LLM Prefill — one-pass LLM pre-population of all Guided Mode wizard fields, token counter, AI review card, Workspace one-click generation; legacy storage/handoff and fallback details are superseded by the SSOT program |
| [docs/specs/GEN_AI_MEDIA_MODE_SPEC.md](specs/GEN_AI_MEDIA_MODE_SPEC.md) | Gen AI Media Mode — extension of Vibe/Guided Mode/Workspace to support podcast, video, and music generation via external engine REST APIs, async job tracking, and HTML artifact containers |
| [docs/specs/GEN_AI_MEDIA_MODE_INTERFACE_STANDARDS.md](specs/GEN_AI_MEDIA_MODE_INTERFACE_STANDARDS.md) | Interface standards analysis (MCP, A2A, OpenAPI, CLI) and REST contract for external podcast/video/music engines; dual-mode integration strategy (Direct API + Standard Adapter) |
| [docs/specs/GLOBAL_BRAND_IDENTITY_SPEC.md](specs/GLOBAL_BRAND_IDENTITY_SPEC.md) | Global Brand Identity System (Layer G) — ✅ delivered (PR #26, release 2026.06.10.1); hierarchical (platform → user → project) additive brand-asset injection; reuses existing storage, auth, and route infrastructure; retrocompatible new layer |
| [docs/specs/BRAND_REUSABLE_CONTEXT_IMPLEMENTATION.md](specs/BRAND_REUSABLE_CONTEXT_IMPLEMENTATION.md) | Reusable brand context — wave-based plan extending Layer G/D so brand books & guidelines are LLM-analysed once and injected as Layer D development context into every project |
| [docs/specs/DIDACTIC_MODE_SPEC.md](specs/DIDACTIC_MODE_SPEC.md) | Didactic Mode — parallel, additive, read-only artifact-interrogation layer over the workstation: per-snapshot LLM-generated knowledge (overview, topics, quizzes) cached by `groundingHash`, click-to-ask via the existing inspect engine and Monaco, standalone reusable dual-view; reuses snapshots, prompting trace, and the LLM engine without touching the generation pipeline |

## Research

| Document | Description |
| --- | --- |
| [docs/research/template-skills/AGENT_SKILLS_TREND_REPORT_2026-07-08.md](research/template-skills/AGENT_SKILLS_TREND_REPORT_2026-07-08.md) | Online research summary for agent skills and declarative manuals; maps current trends to Andy Code Cat Layer S |

## VibeCore Components (feat/dashboard-lovable-chat)

| Path | Description |
| --- | --- |
| `apps/web/components/dashboard/VibeCoreEntry.tsx` | Full-screen glass card entry — classifier-led textarea intake, file drag-drop, phase state machine, Layer Φ classify → createProject → upload → redirect |
| `apps/web/components/dashboard/VibeCoreBackground.tsx` | CSS-only SVG blob background (4 ellipses, 45–60 s drift, feGaussianBlur) |
| `apps/web/components/dashboard/ModeSelector.tsx` | Segmented EASY / MEDIUM / HARD pill with per-mode glow ring |
| `apps/web/components/dashboard/ScrollBlurOverlay.tsx` | Fixed overlay that fades + blurs the VibeCore section as user scrolls down |
| `apps/web/hooks/useScrollRatio.ts` | Hook returning scroll progress ratio (0–1) between two pixel offsets |
| `apps/web/lib/api/vibecore.ts` | Web client for `GET /v1/vibecore/config`, `POST /v1/vibecore/classify`, and `POST /v1/vibecore/prefill` |
| `packages/contracts/src/vibecore.ts` | Shared VibeCore types: `FormatHint`, `AttachmentMeta`, `VibeClassifyRequest/Response` |
| `apps/api/src/application/use-cases/VibeClassify.ts` | Layer Φ intent + format classifier use-case (LLM call, confidence threshold, graceful skip) |
| `apps/api/src/application/use-cases/VibePrefill.ts` | Structured Guided Mode brief prefill use-case with optional Layer D document context |
| `apps/api/src/application/prompting/vibePresetCatalog.ts` | Canonical full-preset descriptive context shared by Vibe classification and Guided Mode prefill |
| `apps/api/src/application/prompting/formatHintRules.ts` | Format hint catalog (7 categories) and template list block builder |
| `apps/api/src/presentation/http/routes/vibecoreRoutes.ts` | `GET /v1/vibecore/config` + `POST /v1/vibecore/classify` + `POST /v1/vibecore/prefill` — auth-protected, project-aware vibe entry surface |

---

## Reusable Agent Skills

Self-contained, portable knowledge packages (`SKILL.md` + `AGENTS.md` + reference docs/code
templates) meant to be copied into *other* projects to teach a coding agent an implementation
pattern proven in this codebase.

| Document | Description |
| --- | --- |
| [docs/skills/screenshot-pdf-export/](skills/screenshot-pdf-export/README.md) | Server-side headless-Chromium (Puppeteer) pattern for capturing an HTML/CSS/JS artifact, a live URL, or iframe content as a JPEG screenshot and/or paginated PDF — on-demand, background-thumbnail, and export-embedded flows, with framework-agnostic code templates |
| [docs/skills/zip-export-module/](skills/zip-export-module/README.md) | Post-processing + packaging pattern for turning LLM/coding-agent HTML(+CSS/JS) output into a downloadable, deploy-ready ZIP (inline-style/script extraction, dedup, placeholder detection, README generation, signed download tokens) behind a single one-click export button, with framework-agnostic code templates |
| [docs/skills/template-skills/](skills/template-skills/README.md) | Template skill workspace for future Layer S: ingestion inbox, canonical seed manuals, by-template distribution, and JSON association map |
| [docs/skills/template-skills/EXTERNAL_SKILL_SELECTION_2026-07-08.md](skills/template-skills/EXTERNAL_SKILL_SELECTION_2026-07-08.md) | Curated external skill import from GitHub sources, with selected files, skipped sources, and candidate template injection relationships |

---

## Test Reports

| Document | Description |
| --- | --- |
| [docs/reports/E2E_DCL_REPORT_2026-05-14.md](reports/E2E_DCL_REPORT_2026-05-14.md) | Autonomous E2E session — DCL pipeline, Zero Effort flow, Layer D verification, 5 bugs found and fixed |
| [docs/reports/ARTIFACT_MEDIA_IMPLEMENTATION_STATUS_2026-05-29.md](reports/ARTIFACT_MEDIA_IMPLEMENTATION_STATUS_2026-05-29.md) | Current implementation certification for Artifact Media Orchestrator: verified defaults, Docker smoke status, file map, human-test path, open gaps, and future development anchors |
| [docs/reports/MINIMAX_M3_PARITY_IMPLEMENTATION_2026-06-02.md](reports/MINIMAX_M3_PARITY_IMPLEMENTATION_2026-06-02.md) | Wave-1 implementation report for MiniMax M3 conversation/media parity: message-to-snapshot linkage, first-class asset lineage, MongoDB query paths, and audit correlation strategy |
| [docs/reports/WORKSPACE_REFACTORING_REPORT_2026-07-13.md](reports/WORKSPACE_REFACTORING_REPORT_2026-07-13.md) | No-regression workspace refactor review: retained incremental boundaries, rejected the all-at-once chat/context extraction, and defined the runtime verification gate |

---

## Governance Controls

| Document | Description |
| --- | --- |
| [AGENTS.md](../AGENTS.md) | Binding project and agent contract, including Rule Zero and proportional spec-first delivery |
| [.github/PULL_REQUEST_TEMPLATE.md](../.github/PULL_REQUEST_TEMPLATE.md) | Lightweight capture of owning contract, observable acceptance, risk tier, and verification evidence |
| [docs/specs/SUPER_ADMIN_SPEC.md](specs/SUPER_ADMIN_SPEC.md) | Product-level prompt, injection, and runtime governance model |
| [docs/specs/FIRST_INSTALL_SETUP_SPEC.md](specs/FIRST_INSTALL_SETUP_SPEC.md) | First-install wizard and initial platform configuration |
| [docs/governance/PLATFORM_GOVERNANCE_POLICY.md](governance/PLATFORM_GOVERNANCE_POLICY.md) | Governance ownership, approval flow, and audit expectations |

> If you add, move, or retire documentation, update this index in the same change.

---

## Archive — historical, not current

Documents kept for their decisions and history. They do not describe the current platform; each starts with a line naming what to read instead. Policy: [archive/README.md](archive/README.md).

| Document | Replacement |
| --- | --- |
| [docs/archive/plans/PROMPT_LAYER_RESTRUCTURE_PLAN.md](archive/plans/PROMPT_LAYER_RESTRUCTURE_PLAN.md) | Implemented in July 2026. Read instead: [specs/PROMPT_LAYER_SSOT_SPEC.md](specs/PROMPT_LAYER_SSOT_SPEC.md) |
| [docs/archive/specs/PIPELINE_LAYERS.md](archive/specs/PIPELINE_LAYERS.md) | Two-layer architecture with an OpenCode 'Layer 2' that was never built. Read instead: [architecture/BOOTSTRAP_ARCHITECTURE.md](architecture/BOOTSTRAP_ARCHITECTURE.md), [specs/BACKGROUND_RUNS.md](specs/BACKGROUND_RUNS.md) |
| [docs/archive/specs/DB_PLATFORM_SPEC.md](archive/specs/DB_PLATFORM_SPEC.md) | Schema and platform design of the original MVP plan (credit system, quality-check loop, nginx publication through dockerode, plans): mostly never built. Read instead: [architecture/DATA_MODEL.md](architecture/DATA_MODEL.md), [architecture/BOOTSTRAP_ARCHITECTURE.md](architecture/BOOTSTRAP_ARCHITECTURE.md) |
| [docs/archive/specs/PROVIDER_SPEC.md](archive/specs/PROVIDER_SPEC.md) | Provider design of the original MVP plan (OpenCode, credit estimates). Read instead: [specs/LLM_PROVIDER_CATALOG_ALIGNMENT_SPEC.md](specs/LLM_PROVIDER_CATALOG_ALIGNMENT_SPEC.md), [guides/MULTIPROVIDER_LLM_BEST_PRACTICES.md](guides/MULTIPROVIDER_LLM_BEST_PRACTICES.md) |
| [docs/archive/specs/PREPROMPT_ENGINE_SPEC.md](archive/specs/PREPROMPT_ENGINE_SPEC.md) | The PrepromptEngine of the original plan (Nunjucks, OpenCode CLI); prompt composition is the registry-driven composer. Read instead: [specs/PROMPT_LAYER_SSOT_SPEC.md](specs/PROMPT_LAYER_SSOT_SPEC.md), [agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md](agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md) |
| [docs/archive/specs/UX_SPEC.md](archive/specs/UX_SPEC.md) | UX flow of the original plan (credits, billing, plans): not the product's flows. Read instead: [project/PRODUCT_VISION.md](project/PRODUCT_VISION.md), [specs/PROJECT_HUB_SPEC.md](specs/PROJECT_HUB_SPEC.md) |
| [docs/archive/plans/DEVELOPMENT_PLAN.md](archive/plans/DEVELOPMENT_PLAN.md) | Status view of August 2026, no longer maintained. Read instead: [project/ROADMAP.md](project/ROADMAP.md), [releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) |
| [docs/archive/ssot/PROMPT_EXECUTION_SSOT_REFACTOR_ANALYSIS_2026-08-18.md](archive/ssot/PROMPT_EXECUTION_SSOT_REFACTOR_ANALYSIS_2026-08-18.md) | Historical diagnosis of the SSOT refactor, since remediated. Read instead: [SSOT_STATUS.md](SSOT_STATUS.md) |
| [docs/archive/ssot/SSOT_PROMPTING_AND_MODEL_ROUTING_IMPLEMENTATION_PROGRAM_2026-08-18.md](archive/ssot/SSOT_PROMPTING_AND_MODEL_ROUTING_IMPLEMENTATION_PROGRAM_2026-08-18.md) | The U0–U5 programme of the SSOT refactor, kept for design rationale. Read instead: [SSOT_STATUS.md](SSOT_STATUS.md) |
| [docs/archive/ssot/SSOT_REFACTOR_PROGRESS.md](archive/ssot/SSOT_REFACTOR_PROGRESS.md) | Progress tracker of the August 2026 SSOT refactor; the live status is elsewhere. Read instead: [SSOT_STATUS.md](SSOT_STATUS.md) |
| [docs/archive/research/PLATFORM_DATA_SDK_ANALYSIS_2026-11-27.md](archive/research/PLATFORM_DATA_SDK_ANALYSIS_2026-11-27.md) | Preparatory analysis (written in Italian); its conclusions are implemented and specified in English. Read instead: [specs/PROJECT_DATA_STORE.md](specs/PROJECT_DATA_STORE.md), [specs/ANDY_RUNTIME.md](specs/ANDY_RUNTIME.md) |
| [docs/archive/research/ARTIFACT_PATTERNS_SDK_ANALYSIS_2026-11-30.md](archive/research/ARTIFACT_PATTERNS_SDK_ANALYSIS_2026-11-30.md) | Preparatory analysis (written in Italian); its conclusions are reviewed and specified in English. Read instead: [research/SDK_PLAN_REVIEW_2026-11-30.md](research/SDK_PLAN_REVIEW_2026-11-30.md), [specs/ANDY_RUNTIME.md](specs/ANDY_RUNTIME.md) |
| [docs/archive/specs/SPEC.md](archive/specs/SPEC.md) | The original MVP plan (BullMQ, OpenCode CLI, a local Gitea): never the platform that shipped. Read instead: [architecture/BOOTSTRAP_ARCHITECTURE.md](architecture/BOOTSTRAP_ARCHITECTURE.md), [specs/ARTIFACT_LIFECYCLE_SPEC.md](specs/ARTIFACT_LIFECYCLE_SPEC.md) |
| [docs/archive/plans/DIDACTIC_MODE_PROGRESS.md](archive/plans/DIDACTIC_MODE_PROGRESS.md) | Progress log of June 2026; the feature is in production. Read instead: [specs/DIDACTIC_MODE_SPEC.md](specs/DIDACTIC_MODE_SPEC.md) |
| [docs/archive/ssot/PROMPT_LAYER_SSOT_EXECUTION_PLAN.md](archive/ssot/PROMPT_LAYER_SSOT_EXECUTION_PLAN.md) | Execution record of the first prompt-layer SSOT wave. Read instead: [SSOT_STATUS.md](SSOT_STATUS.md), [specs/PROMPT_LAYER_SSOT_SPEC.md](specs/PROMPT_LAYER_SSOT_SPEC.md) |
| [docs/archive/specs/WORKFLOWS.md](archive/specs/WORKFLOWS.md) | Workflows of the original MVP plan (BullMQ workers, OpenCode): never the platform that shipped. Read instead: [specs/BACKGROUND_RUNS.md](specs/BACKGROUND_RUNS.md), [specs/ARTIFACT_LIFECYCLE_SPEC.md](specs/ARTIFACT_LIFECYCLE_SPEC.md) |
| [docs/archive/plans/ARTIFACT_LIFECYCLE_EXECUTION_PLAN.md](archive/plans/ARTIFACT_LIFECYCLE_EXECUTION_PLAN.md) | Wave-by-wave plan; both batches landed. Read instead: [specs/ARTIFACT_LIFECYCLE_SPEC.md](specs/ARTIFACT_LIFECYCLE_SPEC.md) |
| [docs/archive/ssot/VIBE_TO_GODMODE_MODEL_SSOT_REGRESSION_ANALYSIS_2026-08-18.md](archive/ssot/VIBE_TO_GODMODE_MODEL_SSOT_REGRESSION_ANALYSIS_2026-08-18.md) | Analysis of a model-substitution regression, since fixed. Read instead: [SSOT_STATUS.md](SSOT_STATUS.md) |
| [docs/archive/specs/MULTIPROVIDER_MULTIMODEL_PLATFORM_PLAYBOOK.md](archive/specs/MULTIPROVIDER_MULTIMODEL_PLATFORM_PLAYBOOK.md) | A generic playbook, not the product's routing contract. Read instead: [guides/MULTIPROVIDER_LLM_BEST_PRACTICES.md](guides/MULTIPROVIDER_LLM_BEST_PRACTICES.md), [specs/PROVIDER_SPEC.md](archive/specs/PROVIDER_SPEC.md) |
| [docs/archive/specs/DASHBOARD_LOVABLE_CHAT_SPEC.md](archive/specs/DASHBOARD_LOVABLE_CHAT_SPEC.md) | Historical design reference for the home chat. Read instead: [project/PRODUCT_VISION.md](project/PRODUCT_VISION.md) |
| [docs/archive/specs/DATA_DASHBOARD_NATIVE_INTEGRATION_STRATEGY.md](archive/specs/DATA_DASHBOARD_NATIVE_INTEGRATION_STRATEGY.md) | The experimental data dashboard was removed in release 2026.12.01.19. Read instead: [specs/DATA_IMPORT_ENGINE.md](specs/DATA_IMPORT_ENGINE.md) |
| [docs/archive/specs/PUBLISHED_DATASET_BINDINGS_SPEC.md](archive/specs/PUBLISHED_DATASET_BINDINGS_SPEC.md) | The dataset bindings were removed in release 2026.12.01.19. Read instead: [specs/DATA_IMPORT_ENGINE.md](specs/DATA_IMPORT_ENGINE.md) |
| [docs/archive/reports/DATA_DASHBOARD_ARCHITECTURAL_STATUS_2026-06-04.md](archive/reports/DATA_DASHBOARD_ARCHITECTURAL_STATUS_2026-06-04.md) | The experimental data dashboard was removed in release 2026.12.01.19. Read instead: [specs/DATA_IMPORT_ENGINE.md](specs/DATA_IMPORT_ENGINE.md) |
| [docs/archive/reports/DATA_DASHBOARD_ALPHA_RESCOPING_2026-06-05.md](archive/reports/DATA_DASHBOARD_ALPHA_RESCOPING_2026-06-05.md) | The experimental data dashboard was removed in release 2026.12.01.19. Read instead: [specs/DATA_IMPORT_ENGINE.md](specs/DATA_IMPORT_ENGINE.md) |
| [docs/archive/handoff/INSPECTOR_BACKEND_PROGRESS.md](archive/handoff/INSPECTOR_BACKEND_PROGRESS.md) | Session hand-off note of September 2026; the work is merged. Read instead: [releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) |
| [docs/archive/handoff/INSPECTOR_FRONTEND_PROGRESS.md](archive/handoff/INSPECTOR_FRONTEND_PROGRESS.md) | Session hand-off note of September 2026; the work is merged. Read instead: [releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) |
| [docs/archive/handoff/WP1_ARTIFACT_SSOT_PROGRESS.md](archive/handoff/WP1_ARTIFACT_SSOT_PROGRESS.md) | Session hand-off note of September 2026; the work is merged. Read instead: [releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) |
| [docs/archive/handoff/WP4B_DIDACTIC_PROGRESS.md](archive/handoff/WP4B_DIDACTIC_PROGRESS.md) | Session hand-off note of September 2026; the work is merged. Read instead: [releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) |
| [docs/archive/handoff/WP4B_ENRICHMENT_PROGRESS.md](archive/handoff/WP4B_ENRICHMENT_PROGRESS.md) | Session hand-off note of September 2026; the work is merged. Read instead: [releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) |
| [docs/archive/handoff/WP4B_IMAGEGEN_PROGRESS.md](archive/handoff/WP4B_IMAGEGEN_PROGRESS.md) | Session hand-off note of September 2026; the work is merged. Read instead: [releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) |
| [docs/archive/handoff/WP4C_GENERATE_CORRELATION_PROGRESS.md](archive/handoff/WP4C_GENERATE_CORRELATION_PROGRESS.md) | Session hand-off note of September 2026; the work is merged. Read instead: [releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) |
| [docs/archive/specs/IMAGE_PICKER_SPEC.deprecated.md](archive/specs/IMAGE_PICKER_SPEC.deprecated.md) | Superseded by [docs/specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md](specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md) |
| [docs/archive/specs/EXTERNAL_API_KEYS_PLATFORM_SPEC.deprecated.md](archive/specs/EXTERNAL_API_KEYS_PLATFORM_SPEC.deprecated.md) | Image-provider governance superseded by [docs/specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md](specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md); general API-key/BYOK ideas are historical only |
| [docs/archive/vision/TARGET-VISION_2026-05-14.md](archive/vision/TARGET-VISION_2026-05-14.md) | Historical product/vertical vision; superseded by [docs/project/PRODUCT_VISION.md](project/PRODUCT_VISION.md) and current roadmap |
