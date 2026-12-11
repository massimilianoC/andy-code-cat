# Documentation Index

This repository keeps the root intentionally small. Long-form documentation, specifications, and runbooks live under `docs/` and are linked here for both humans and coding agents.

## Agent-First Reading Order

Read in this order before making changes:

1. [AGENTS.md](../AGENTS.md) — repository contract, architecture rules, sandbox requirements
2. [docs/agents/CODE_AGENT_INDEX.md](agents/CODE_AGENT_INDEX.md) — codebase map and implementation boundaries
3. [docs/architecture/BOOTSTRAP_ARCHITECTURE.md](architecture/BOOTSTRAP_ARCHITECTURE.md) — current platform shape
4. [docs/security/SECURITY_BASELINE.md](security/SECURITY_BASELINE.md) — security, auth, and isolation baseline
5. [docs/guides/GITFLOW_RELEASE_POLICY.md](guides/GITFLOW_RELEASE_POLICY.md) — branch and release governance
6. [docs/runbooks/TESTABLE_STEPS.md](runbooks/TESTABLE_STEPS.md) — verification path for current milestones

---

## Product & Project

| Document | Description |
| --- | --- |
| [README.md](../README.md) | Public project overview, quick start, and positioning |
| [docs/project/PRODUCT_VISION.md](project/PRODUCT_VISION.md) | Current product vision: interactive artifact platform, VibeCore/Workspace/Didactic modes, Layer S direction, deferred BaaS boundary |
| [docs/project/ROADMAP.md](project/ROADMAP.md) | Project roadmap and release direction |
| [docs/releases/RELEASE_NOTES.md](releases/RELEASE_NOTES.md) | Release notes, newest first, with upgrade notes per release |
| [docs/project/KNOWN_ISSUES.md](project/KNOWN_ISSUES.md) | Cross-cutting defects and small gaps found in real use, queued for the next review/refactor/fix pass |

---

## Architecture

| Document | Description |
| --- | --- |
| [docs/architecture/PROMPT_FLOW_MAP.md](architecture/PROMPT_FLOW_MAP.md) | Every LLM call path measured from the code (2026-12-08): routing, model choice, layers per flow, divergences, and the plan to one modular pipeline |
| [docs/architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md](architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md) | Account, cost and payments module architecture (local first): one row per provider attempt, integer money, versioned rate card, spend modes and wallet, live meter and stop, store connector (WooCommerce + TassoPay, no payment code in Andy; no refunds, subscriptions or auto-recharge; owner decisions 2026-12-10), statements, flat-rate invoices; phases C0–C5. C0 and C1 minimal (§9: rate card, spend modes, credit wallet, gate) built 2026-12-10; C2 budget and stop (§10: prepaid holds `credit_accounts` / `credit_actions`, live meter and stop, `max_tokens` clamp, kiosk caps as ledger sums) built 2026-12-11 |
| [docs/audits/SSOT_REAUDIT_2026-12-11.md](audits/SSOT_REAUDIT_2026-12-11.md) | B5 single-source-of-truth re-audit (2026-12-11, read-only): prompt paths re-measured against the flow map (all provider calls through `ProviderGateway`, no new path), data owners and second copies, UI reuse, docs drift; ranked fixes before the beta |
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
| [docs/agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md](agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md) | Layer ownership map and collision-prevention rules for parallel agents |

---

## Guides & Runbooks

| Document | Description |
| --- | --- |
| [docs/guides/UI_DESIGN_SYSTEM.md](guides/UI_DESIGN_SYSTEM.md) | **UI design system manual** — placement rules (where a new feature goes), budgets, tokens, section accents, component catalog, page templates, and the no-feature-loss protocol for redesigns; Project Hub is the reference screen |
| [docs/design/ui-review-2026-12/README.md](design/ui-review-2026-12/README.md) | Reference mockups of the 2026-12 UI review (dashboard, workspace, Project Hub, Superadmin) with *Dove è finito cosa* maps |
| [docs/design/kiosk-2026-12/README.md](design/kiosk-2026-12/README.md) | Kiosk proposal mockup (2026-12-09): Arcade ▾ menu, dashboard Kiosk tab, Kiosk Hub (Project Hub declined), guest view (Arcade unchanged, Libreria) |
| [docs/runbooks/TESTABLE_STEPS.md](runbooks/TESTABLE_STEPS.md) | Baseline checks plus current active validation tracks, including local publish persistence, Tailwind artifact-repair, and nginx-recreation checks |
| [docs/runbooks/PRESET_RESEED.md](runbooks/PRESET_RESEED.md) | Local, deploy-stack, and remote-server procedure for reseeding project template models from the static preset catalog |
| [docs/runbooks/CDN_COMPATIBILITY.md](runbooks/CDN_COMPATIBILITY.md) | Verified CDN whitelist and compatibility notes for generated interactive, game, 3D, and VR artifacts |
| [install.sh](../install.sh) | Self-configuring one-file installer — local and domain modes, auto SSL via certbot |
| [docs/guides/LOCAL_DOCKER_START.md](guides/LOCAL_DOCKER_START.md) | Local Docker workflow for dev and deploy-like stacks |
| [docs/specs/PROJECT_DATA_STORE.md](specs/PROJECT_DATA_STORE.md) | Proposal: one data layer for N services per project — records, per-subject state, closed access policies, subjects (owner, player, visitor, member), quotas, isolation contract test, phases D0–D5 and owner decisions |
| [docs/specs/ARCADE_MODE_MVP.md](specs/ARCADE_MODE_MVP.md) | Andy Arcade: game-console mode over the shared core — shelf, gamepad runtime, playability prompt block, leaderboard capability, and how to build another mode |
| [docs/specs/KIOSK_MODE.md](specs/KIOSK_MODE.md) | KIOSK analysis (2026-12-07), state as built (§11: G1, G2, kiosk MVP G3) and the Kiosk Hub proposal (§12, 2026-12-09): a kiosk is a curated shelf of published artifacts with three roles (guest, editor, owner); Arcade is a kiosk; reuse map of publish, Arcade shell and SDK, leaderboard, background runs; minimal MVP and accepted compromises |
| [docs/specs/STYLE_CARD_AND_BRAND_ASSETS.md](specs/STYLE_CARD_AND_BRAND_ASSETS.md) | Style card analysis (2026-12-08, TODO): brief, style reels and brand as one formalised card at every level (platform → account → guide → project), filled by reels, prefill or links; brand images and uploads usable as graphic elements (logo, character) in sites and games |
| [docs/specs/GIFT_CARD_REDEEM_MODULE.md](specs/GIFT_CARD_REDEEM_MODULE.md) | Gift cards and codes (TODO, owner idea 2026-12-10, after B1–B5): store-issued unbound codes redeemed and authenticated on an account; one RedeemCode use case (server-to-server with the store, idempotent on the code id, brute-force limits) and one RedeemCodePanel for the Account Hub and the kiosk (typed, barcode reader, camera); purchases by deep link to the store; open questions on kiosk redemption |
| [docs/specs/STYLE_FROM_URL.md](specs/STYLE_FROM_URL.md) | Style from URL analysis (2026-12-08): "copia questo stile" in Vibe and the Brand page from 1–4 links; url_reference assets get an extract-once analysis (capture, deterministic tokens, vision style card); SSRF isolation; inspiration vs import of the user's own brand |
| [docs/specs/ARCADE_LIBRARY_REVIEW.md](specs/ARCADE_LIBRARY_REVIEW.md) | Arcade library proposal (2026-12-07): fluid full-screen library from 7" tablet to TV, phone adaptation as a store page, parity with today's Arcade, and artifact metadata (synopsis, tags, meta tags, llms.txt) written with every version |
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
| [docs/specs/COST_TRANSACTION_LEDGER_SPEC.md](specs/COST_TRANSACTION_LEDGER_SPEC.md) | Centralized cost-transaction ledger — atomic per-event billing, configurable rates (the versioned rate card since C1 minimal), policy enforcement, and SuperAdmin cost UI |
| [docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md](specs/ACCOUNT_HUB_AND_PROJECT_TREE.md) | Account Hub and the project tree (proposal 2026-12-09; AH0 + AH1 built 2026-12-11, §9.2): platform → account → kiosk → project as projects, one inheritance link, override vs narrowing rules, reuse map |
| [docs/specs/SITE_ADDRESS_TIERS.md](specs/SITE_ADDRESS_TIERS.md) | Site address tiers (planned 2026-12-09; owner decisions §4): customer nickname as third level, sites and kiosks in folders, dedicated third level as an entitlement, address policy per installation; registry of paid entitlements (TODO, 2026-12-10) |
| [docs/specs/SEO_PUBLISHED_SITES.md](specs/SEO_PUBLISHED_SITES.md) | SEO of published sites: one indexed address per site on the installation's publication domain, metadata recomputed on save, SEO tab in the Project Hub; owner decisions 2026-12-09; phase 1 as built |
| [docs/specs/MULTI_DOMAIN_PUBLICATION.md](specs/MULTI_DOMAIN_PUBLICATION.md) | Multi-domain publication (proposal 2026-12-09): several publication domains on one installation, user registration and publication domain, superadmin moves (new sites only, or everything with a 301 from the old addresses), a sender and an app origin per domain, global label namespace; phases M1–M4 and open owner decisions |
| [docs/specs/MONTHLY_BILLING_SPEC.md](specs/MONTHLY_BILLING_SPEC.md) | Monthly billing: B1 built (monthly cost statements per account from the ledger: draft/closed, report page, CSV/Excel, admin Report costi, e-mail on close off by default); B2–B3 proposal (spend modes, 50/80/100 % alerts) |
| [docs/specs/SERVICE_PLANS_AND_PAYMENTS.md](specs/SERVICE_PLANS_AND_PAYMENTS.md) | Service plans, limits and payments (proposal 2026-12-09; SP1 account basics built 2026-12-09): account basics for a public service (verification e-mail, password reset, e-mail 2FA), plan catalogue as data in PlatformConfig with enforcement of every user limit and a monthly cost cap, payment-provider port with Stripe first (superseded 2026-12-10 by the store connector: WooCommerce + TassoPay; D4–D11 decided), pricing page, terms and abuse handling; off by default; phases SP1–SP6 and open owner decisions. Revised 2026-12-09: prepaid credit (wallet of funding lots over the ledger, top-up packs, free grant with abuse controls) replaces the subscription as the target; §10 market and fee analysis (competitors, Stripe/PayPal/Satispay/merchants of record, recurring payments, EU/Italian VAT, billing platforms, recommendation and owner decisions) |
| [docs/specs/COST_ANALYTICS_DASHBOARDS_SPEC.md](specs/COST_ANALYTICS_DASHBOARDS_SPEC.md) | User Usage tab and Admin Cost Intelligence dashboard — multi-dimensional cost explorer across providers, models, users, and projects |
| [docs/specs/DIDACTIC_MODE_SPEC.md](specs/DIDACTIC_MODE_SPEC.md) | Didactic Mode — read-only artifact interrogation layer: knowledge generation, Q&A, quizzes, dual-view, and cost tracking |
| [docs/specs/PROMPT_LAYER_SSOT_SPEC.md](specs/PROMPT_LAYER_SSOT_SPEC.md) | Prompt Layer SSOT — canonical layer registry, MongoDB override chain, self-describing markers, persisted trace, 1:1 superadmin/sent/stored/displayed correspondence |
| [docs/specs/PROMPT_LAYER_COMPACTION_SPEC.md](specs/PROMPT_LAYER_COMPACTION_SPEC.md) | ⏸️ Specified, not implemented — Layer K context compaction: binary threshold on the composed system prompt, contract/evidence layers preserved, deferred with measured evidence |
| [docs/specs/EXECUTION_LOG_SPEC.md](specs/EXECUTION_LOG_SPEC.md) | Structured operational audit logging |
| [docs/specs/ARTIFACT_LIFECYCLE_SPEC.md](specs/ARTIFACT_LIFECYCLE_SPEC.md) | **Binding** — artifact versioning, seed/branching, activation, publication, traceability (`AL-NNN`) |
| [docs/specs/ARTIFACT_SOURCE_DELIVERY_SSOT.md](specs/ARTIFACT_SOURCE_DELIVERY_SSOT.md) | Source vs delivery: one inverse (`stripPlatformDelivery`), one ingress, visual edits as operations, conformance gate on publish/ZIP, phases 2–5 |
| [docs/specs/FOCUSED_EDIT_SPEC.md](specs/FOCUSED_EDIT_SPEC.md) | Focused editing behavior and constraints |
| [docs/specs/OUTPUT_LANGUAGE_CONTROL_SPEC.md](specs/OUTPUT_LANGUAGE_CONTROL_SPEC.md) | Output language control — Layer L, per-mode resolution chain, contract changes, UI selector, Workspace fallback |

---

## Feature Specifications

| Document | Description |
| --- | --- |
| [docs/specs/EXPORT_AND_PUBLISH_SPEC.md](specs/EXPORT_AND_PUBLISH_SPEC.md) | ZIP export and web publishing model |
| [docs/specs/ACCESSIBILITY_LAYER_SPEC.md](specs/ACCESSIBILITY_LAYER_SPEC.md) | Optional accessibility: Layer W (WCAG 2.1 AA rules in the prompt) and the visitor companion (`a11y` runtime module, our own code) on published sites and ZIPs; superadmin availability and per-project switches; why no third-party widget |
| [docs/specs/PROJECT_HUB_SPEC.md](specs/PROJECT_HUB_SPEC.md) | Project Hub: PROGETTO tab in the workspace and large dialog from the library (INFO, MEDIA, DATI, ANALYTICS, BRIEF), form tables with CSV `;`, export register, per-project notifications, form e-mail via noreply, anonymous server-side analytics; phases H1–A2 |
| [docs/specs/PROJECT_DATA_PANEL.md](specs/PROJECT_DATA_PANEL.md) | Owner's project data panel: every record a platform capability stored (leaderboards, …) — browse, JSON view, delete, typed-confirmation clear, JSON/CSV export; the capability contract and how to add one |
| [docs/specs/GENERATION_PROGRESS_INSPECTOR_PLAN.md](specs/GENERATION_PROGRESS_INSPECTOR_PLAN.md) | **Proposed, not implemented** — why the first generation feels silent, and an incremental plan for real progress events and an inspector panel |
| [docs/specs/SESSION_INSPECTOR_SPEC.md](specs/SESSION_INSPECTOR_SPEC.md) | **Feature B, ready to implement** — the Prompt view becomes three collapsible blocks (Vibe / Zero Effort / Generation) reading only what the database already owns |
| [docs/specs/PREFILL_PARALLELISATION_FINDINGS.md](specs/PREFILL_PARALLELISATION_FINDINGS.md) | **Tested and rejected** — splitting the Zero Effort prefill across parallel calls is slower, costlier and less complete; why, and what would change the answer |
| [docs/specs/INTERRUPTED_RUN_RECOVERY.md](specs/INTERRUPTED_RUN_RECOVERY.md) | Resume a broken generation from its own partial answer and reasoning instead of restarting — prerequisite built, offer not |
| [docs/specs/BACKGROUND_RUNS.md](specs/BACKGROUND_RUNS.md) | **In delivery (MVP)** — Vibe runs in background: detached from the browser, auto-approved brief, auto-publish at /p/{publishId}/ with a proposed slug, in-app notice; decisions (§6), delivery per phase (§7): one generation engine (`GenerateArtifact`), Mongo queue + `worker` process, orchestrator, API/UI |
| [docs/specs/MULTI_MODEL_PARALLEL_RUNS.md](specs/MULTI_MODEL_PARALLEL_RUNS.md) | **Parked idea** — one input, several models at once, three versioned artifacts to choose from; what already exists for it and what makes it hard |
| [docs/specs/SESSION_RECONSTRUCTION_CERTIFICATE.md](specs/SESSION_RECONSTRUCTION_CERTIFICATE.md) | **The checkable claim** — eight questions the database must answer from a workSessionId alone, the verification query, and the holes still open |
| [docs/specs/WORK_SESSION_TRACING_SPEC.md](specs/WORK_SESSION_TRACING_SPEC.md) | **Proposed** — one work-session id spanning every prompt, response, cost and endpoint of a run; audit of what the 13 LLM call sites record today |
| [docs/specs/PARALLEL_SECTION_GENERATION_SPEC.md](specs/PARALLEL_SECTION_GENERATION_SPEC.md) | **Proposed, not implemented** — splitting the monolithic `generate` stage into a planned, per-section parallel fan-out; model-lock, cost and coherence constraints |
| [docs/specs/I18N_ARTIFACTS_SPEC.md](specs/I18N_ARTIFACTS_SPEC.md) | Multilingual support for LLM-generated artifact websites — post-publication translation pipeline |
| [docs/specs/WYSIWYG_EDIT_MODE_SPEC.md](specs/WYSIWYG_EDIT_MODE_SPEC.md) | WYSIWYG editor architecture and milestones |
| [docs/specs/ONBOARDING_AND_STYLE_PROFILING_SPEC.md](specs/ONBOARDING_AND_STYLE_PROFILING_SPEC.md) | Onboarding, style profiling, and Layer 0 context |
| [docs/specs/PRESET_TYPED_SPECS.md](specs/PRESET_TYPED_SPECS.md) | Preset catalog, output contracts, and prompt modules |
| [docs/specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md](specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md) | Target architecture for structured LLM media manifests, deterministic backend media resolution, provider policy, asset persistence, notifications, and snapshot/publish guardrails |
| [docs/specs/MEDIA_STRATEGY_RESOLVER_PIPELINE_SPEC.md](specs/MEDIA_STRATEGY_RESOLVER_PIPELINE_SPEC.md) | Proposed next evolution for frontend-selectable media strategies: stock search, AI image generation, project/user assets, hybrid context planning, structured JSON planner outputs, failure traces, admin UI, and Playwright E2E |
| [docs/specs/PROMPT_OPTIMIZER_SPEC.md](specs/PROMPT_OPTIMIZER_SPEC.md) | Prompt optimizer UX and guardrails — explicit user action only; not for runs with skip policy |
| [docs/specs/PROMPTING_SERVICE_PLATFORM_SPEC.md](specs/PROMPTING_SERVICE_PLATFORM_SPEC.md) | Internal prompting platform and audit model |
| [docs/specs/TEMPLATE_SKILLS_LAYER_S_POLICY.md](specs/TEMPLATE_SKILLS_LAYER_S_POLICY.md) | Project policy for filesystem-first Layer S: ownership, source-of-truth files, selection rules, validation workflow, impact evaluation, and rollback |
| [docs/specs/TEMPLATE_SKILLS_LAYER_S_IMPLEMENTATION.md](specs/TEMPLATE_SKILLS_LAYER_S_IMPLEMENTATION.md) | Implemented filesystem resolver for Layer S: by-template folder loading, env controls, prompt trace, DB logging, Docker packaging, and validation |
| [docs/specs/ZERO_EFFORT_MEDIA_ASYNC_EVOLUTION_SPEC.md](specs/ZERO_EFFORT_MEDIA_ASYNC_EVOLUTION_SPEC.md) | Evoluzione Zero Effort: media upload step, Layer F media context nel prompt, async job tracking, notifiche email/Telegram |
| [docs/specs/ASSET_AWARE_CONTEXT_ENRICHMENT_SPEC.md](specs/ASSET_AWARE_CONTEXT_ENRICHMENT_SPEC.md) | Asset-aware prompt enrichment plan |
| [docs/specs/DOCUMENT_CONTEXT_LAYER_SPEC.md](specs/DOCUMENT_CONTEXT_LAYER_SPEC.md) | Document Context Layer — PDF/DOCX parsing, image vision analysis, AssetEnrichmentTrace envelope, and Layer D prompt injection |
| [docs/specs/IMAGE_PROMPTING_PIPELINE_SPEC.md](specs/IMAGE_PROMPTING_PIPELINE_SPEC.md) | Structured image prompting, context enrichment, and versioning-aligned pipeline |
| [docs/specs/BAAS_SERVICES_SPEC.md](specs/BAAS_SERVICES_SPEC.md) | Broad BaaS capability catalog; historical SDK sketches are superseded by the Platform Capability Runtime decision and event-driven security model |
| [docs/specs/FORM_RUNTIME_BAAS_IMPLEMENTATION_PLAN.md](specs/FORM_RUNTIME_BAAS_IMPLEMENTATION_PLAN.md) | Agent-executable first capability: declarative forms, mailto/relay/capture, scoped Forms Inbox persistence, Layer V/runtime parity, privacy policy, tests and delivery waves |
| [docs/specs/FORM_RUNTIME_MAILTO_FOUNDATION.md](specs/FORM_RUNTIME_MAILTO_FOUNDATION.md) | Definitive mailto v1 form runtime: Layer V ownership, canonical snapshots, owner configuration, deterministic multi-step compilation, and isolated E2E |
| [docs/specs/FORMS_CAPTURE.md](specs/FORMS_CAPTURE.md) | Saved form submissions (`capture` mode): same-origin public submit path, server-side manifest validation, trust boundary, `form_submissions` data, project data capability, retention and GDPR notes |
| [docs/specs/RAG_CHATBOT_SPEC.md](specs/RAG_CHATBOT_SPEC.md) | RAG chatbot integration for generated sites |
| [docs/specs/SUPER_ADMIN_SPEC.md](specs/SUPER_ADMIN_SPEC.md) | Superadmin controls and platform governance |
| [docs/specs/ADMIN_MODEL_CONSOLE_UX_SPEC.md](specs/ADMIN_MODEL_CONSOLE_UX_SPEC.md) | Recorded, not implemented: a clearer superadmin console for models, providers and routing |
| [docs/specs/FIRST_INSTALL_SETUP_SPEC.md](specs/FIRST_INSTALL_SETUP_SPEC.md) | First-install wizard, guided server config, superadmin seed, emergency DB promotion |
| [docs/specs/MULTIDOMAINS_IMPLEMENTATION_PLAN.md](specs/MULTIDOMAINS_IMPLEMENTATION_PLAN.md) | **Superseded 2026-12-09** by MULTI_DOMAIN_PUBLICATION.md (April 2026 plan: nginx vhost generation, SSL automation, domains collection) — kept for reference only |
| [docs/specs/USER_SETTINGS_AND_API_KEYS_SPEC.md](specs/USER_SETTINGS_AND_API_KEYS_SPEC.md) | R3.5 — User-owned API keys (programmatic access) and unified role-scoped settings panel |
| [docs/specs/DATA_IMPORT_ENGINE.md](specs/DATA_IMPORT_ENGINE.md) | Data files in MEDIA (CSV, Excel, JSON, XML, SQL): the same attachment enrichment flow, the tabular knowledge digest the model reads instead of rows, bounds, when it is worth it, and the planned read-only dataset SDK (phases 3–5) |
| [docs/specs/WEB_REFERENCE_FETCH_SPEC.md](specs/WEB_REFERENCE_FETCH_SPEC.md) | Proposal: a link in the vibe prompt or a MEDIA URL reference fetched, rendered and screenshotted as style/content context (existing enrichment pipeline), SSRF guard and isolated browser, optional menu crawl, cost, effort |
| [docs/specs/WEB_REFERENCE_MODULE.md](specs/WEB_REFERENCE_MODULE.md) | Implemented (U0–U2): `ReadWebReference` reads up to 4 public pages as style inspiration — a static reading of the HTML and linked CSS that always runs, refined by a browser capture when available; wired into Vibe (links read first, stored on `url_reference` assets, one STYLE REFERENCE block for brief and generation, a card of what was extracted, Rileggi; `web-reference:try` and how to try the capture locally) — SSRF guard with pinned IPs, static fetch, Chrome capture through a guarded egress proxy, deterministic style tokens and outline, the context block with directives; API, limits, tests. The capture refuses to run as root, so production reads links statically (approximate tokens) until the isolated capturer or a non-root container |
| [docs/specs/LOCATE_AND_EDIT_ASSISTANT_SPEC.md](specs/LOCATE_AND_EDIT_ASSISTANT_SPEC.md) | Proposal: "Trova e modifica" — from Didactic Mode, locate 1–4 places with a short diagnosis, ask 1–2 targeted questions, patch only the confirmed lines (server-taken anchors, focused mode on the whole version), inline diff accept/reject, verify with scanner and preview errors |
| [docs/specs/GUIDED_MODE_PREFILL_SPEC.md](specs/GUIDED_MODE_PREFILL_SPEC.md) | Guided Mode LLM Prefill — one-pass LLM pre-population of all Guided Mode wizard fields, token counter, AI review card, Workspace one-click generation; legacy storage/handoff and fallback details are superseded by the SSOT program |
| [docs/specs/GEN_AI_MEDIA_MODE_SPEC.md](specs/GEN_AI_MEDIA_MODE_SPEC.md) | Gen AI Media Mode — extension of Vibe/Guided Mode/Workspace to support podcast, video, and music generation via external engine REST APIs, async job tracking, and HTML artifact containers |
| [docs/specs/GEN_AI_MEDIA_MODE_INTERFACE_STANDARDS.md](specs/GEN_AI_MEDIA_MODE_INTERFACE_STANDARDS.md) | Interface standards analysis (MCP, A2A, OpenAPI, CLI) and REST contract for external podcast/video/music engines; dual-mode integration strategy (Direct API + Standard Adapter) |
| [docs/specs/GLOBAL_BRAND_IDENTITY_SPEC.md](specs/GLOBAL_BRAND_IDENTITY_SPEC.md) | Global Brand Identity System (Layer G) — ✅ delivered (PR #26, release 2026.06.10.1); hierarchical (platform → user → project) additive brand-asset injection; reuses existing storage, auth, and route infrastructure; retrocompatible new layer |
| [docs/specs/BRAND_REUSABLE_CONTEXT_IMPLEMENTATION.md](specs/BRAND_REUSABLE_CONTEXT_IMPLEMENTATION.md) | Reusable brand context — wave-based plan extending Layer G/D so brand books & guidelines are LLM-analysed once and injected as Layer D development context into every project |
| [docs/specs/DIDACTIC_MODE_SPEC.md](specs/DIDACTIC_MODE_SPEC.md) | Didactic Mode — parallel, additive, read-only artifact-interrogation layer over the workstation: per-snapshot LLM-generated knowledge (overview, topics, quizzes) cached by `groundingHash`, click-to-ask via the existing inspect engine and Monaco, standalone reusable dual-view; reuses snapshots, prompting trace, and the LLM engine without touching the generation pipeline |

## VibeCore Components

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

## Template Skills (Layer S)

| Document | Description |
| --- | --- |
| [docs/skills/template-skills/](skills/template-skills/README.md) | The manuals Layer S injects per preset, read at run time from `by-template/<presetId>/` |
| [docs/skills/template-skills/EXTERNAL_SKILL_SELECTION_2026-07-08.md](skills/template-skills/EXTERNAL_SKILL_SELECTION_2026-07-08.md) | Sources (MIT) the manuals were distilled from, with attribution |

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

## Retired documents

Superseded plans, progress logs, hand-off notes, dated reports and research were removed from the
repository on 2026-12-01. They remain in the git history (release tag `2026.12.01.21` is the last
that contains them); a mention "(retired)" in a document points there. A retired document is never
an authority for current behaviour.
