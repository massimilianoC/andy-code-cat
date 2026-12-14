# Project Roadmap

Andy Code Cat is developed in iterative releases. Each release is a shippable, testable increment.

_Last review: 2026-08-18_

> **Cross-cutting features delivered outside the R-numbered milestones** (recorded here so they
> are no longer mistaken for unbuilt work):
>
> - **Global Brand Identity System (Layer G)** — ✅ delivered, merged via PR #26, release
>   `2026.06.10.1`. Hierarchical platform → user → project brand atoms (logo, colour palette,
>   contacts, tagline) auto-injected into every generation. Spec:
>   [GLOBAL_BRAND_IDENTITY_SPEC.md](../specs/GLOBAL_BRAND_IDENTITY_SPEC.md).
>   Active extension: reusable brand *documents* injected into Layer D of every project —
>   [BRAND_REUSABLE_CONTEXT_IMPLEMENTATION.md](../specs/BRAND_REUSABLE_CONTEXT_IMPLEMENTATION.md).
> - **Didactic Mode** — ✅ live (read-only artifact interrogation: knowledge, Q&A, quizzes).
>   Spec: [DIDACTIC_MODE_SPEC.md](../specs/DIDACTIC_MODE_SPEC.md); progress:
>   DIDACTIC_MODE_PROGRESS.md (retired).
> - **Template Skills / Layer S** — filesystem resolver is implemented and injects selected
>   manuals into the canonical prompt pipeline. Selection/content-governance hardening remains
>   deferred until the R2/R3 verification gate.
>   Research: AGENT_SKILLS_TREND_REPORT_2026-07-08.md (retired);
>   seed catalog: [docs/skills/template-skills/](../skills/template-skills/README.md).

---

## Current Status: R1 largely delivered, R2–R3 active

The product is now **beyond the original bootstrap phase**. The core platform is stable, the prompt architecture is substantially implemented, and the current focus is shifting toward **observability, publishing hardening, and domain management**.

### Delivery Snapshot

| Release | Status | Notes |
|---|---|---|
| R0 | ✅ Complete | Core AI loop, auth, WYSIWYG, export, publish, onboarding, i18n, preset catalog |
| R0.5 | 🔲 Planned | First-install wizard (`/install`), guided server config, superadmin seed, emergency DB promotion docs |
| R1 | ✅ Functionally delivered | Layered prompting, preset-aware generation, style propagation, provider/model selector, prompt optimization |
| R2 | 🟡 In progress | Execution log infrastructure and prompt usage summaries exist; needs verification gate and dashboard completion |
| R3 | 🟡 Started | Path publish and slug foundations exist; needs verification gate, wildcard/custom domains, nginx/SSL completion |
| R3-QA | 🔎 Active verification gate | Proves VibeCore -> enrichment -> workspace -> export/publish plus observability before widening runtime scope |
| Layer S | ✅ Filesystem resolver implemented | Template Skills manuals are loaded from `docs/skills/template-skills/by-template/<presetId>/*.md` into the canonical prompt pipeline |
| R4 | ⏸ Postponed | Deferred until R2/R3 stabilization is complete |
| R5 | ⏸ Postponed | Deferred until the BaaS layer is ready |

### Core platform already operational

- [x] Docker Compose stack (API + Web + MongoDB + Redis + nginx)
- [x] JWT authentication (register / login / refresh)
- [x] Project CRUD with owner isolation (double sandbox)
- [x] Multi-provider LLM catalog (SiliconFlow, OpenRouter, LM Studio)
- [x] AI page generation via chat (Layer 1 — Chat Preview)
- [x] GrapesJS visual editor (WYSIWYG): retired, the unused panel was removed in B4a (2026-12-11)
- [x] Focused edit — AI edits a selected section within the full page context
- [x] Section-aware context optimization (40–60% token reduction)
- [x] Export to static HTML (ZIP download)
- [x] Path-based publish (/p/{publishId})
- [x] Per-session cost tracking (EUR, with USD→EUR conversion)
- [x] Per-project cost aggregation — LLM prompt costs + image generation costs summed in project list API (commit 9c97dea)
- [x] Project card published URL display — live deployment URL surfaced from API and shown as badge in dashboard (commit 9c97dea)
- [x] Puppeteer thumbnail screenshots — background job renders active snapshot to JPEG, stored in MinIO/filesystem, streamed back with long-lived cache headers (immutable per snapshotId); ProjectCard displays JPEG → legacy HTML iframe → gradient fallback
- [x] Guided Mode pipeline — `/v1/pipeline/launch` and `/v1/pipeline/config` endpoints for guided single-step site generation with normalized brief and pre-seeded workspace (commit eff9e9b)
- [x] Guided Mode auto-send — frontend prompt pre-fill with auto-submit on workspace entry for frictionless launch (commit b4eb3f5)
- [x] Onboarding wizard (style profiling, tag taxonomy)
- [x] Prompt optimizer (inline enrichment)
- [x] i18n foundation (IT/EN)
- [x] Typed preset catalog (A4, slide, form, infographic...)

---

## R0.5 — First Install & Guided Setup Wizard

**Status: 🔲 Planned — self-hosting readiness milestone.**

The platform currently requires manual env-var configuration and a seed script to bootstrap a
superadmin account. This is not usable by self-hosters and makes first deployment error-prone.

See [docs/specs/FIRST_INSTALL_SETUP_SPEC.md](../specs/FIRST_INSTALL_SETUP_SPEC.md) for the full spec.

### Deliverables

- [ ] `GET /v1/install` — detect installed/not-installed state
- [ ] `POST /v1/install` — create first superadmin + seed `PlatformConfig` singleton
- [ ] Install-state guard: redirect all routes to `/install` when not installed
- [ ] Multi-step web wizard at `/install` (4 steps: credentials, server config, storage, review)
- [ ] Parametric server config collected at wizard: public domain, app name, registration policy, email verification
- [ ] Optional custom MinIO config (endpoint, bucket, credentials) — advanced step, collapsed by default
- [ ] Permanent lock after first completion (idempotent: `existsWithRole("superadmin")` check)
- [ ] Emergency manual promotion documented: `mongosh` commands in `FIRST_INSTALL_SETUP_SPEC.md`
- [ ] i18n keys for all wizard copy (IT + EN)
- [ ] Rate-limit on `/v1/install` (5 req/min/IP)

### Why this release exists

- Self-hosting requires a usable first-run experience — env-var-only setup is too fragile
- The wizard is the natural entry point for the `appName`, `publicDomain`, and registration policy
  that governance already models in `PlatformConfig` but currently seeds only via the seed script
- The emergency DB promotion path (mongosh) is documented here for existing deployments and CI

---

## R1 — Prompt Architecture & Preset Layer

**Status: ✅ Delivered in production code, with room for further refinement rather than first-time implementation.**

- [x] Layered prompt composition implemented through modular system prompt assembly (constraints, preset layer, style layer, project template, governance layer)
- [x] Preset-aware generation — output specs and prompt modules exist for typed preset types
- [x] Style context propagation — user profile + moodboard feed the prompt context
- [x] Extended model selector UI (provider + model per session)
- [x] Superadmin template-model registry — Mongo-backed project-type catalog with categories, sort order, recommended runtime hints, and static fallback
- [x] Dashboard start UX by category, with preserved blank option and recommended-model badges
- [x] Optimized preprompting controls exposed in the governance area for template-driven prompt rewriting
- [x] AI template workbench in superadmin for drafting/refining template models from short instructions using the shared prompting service
- [x] Asset-aware context enrichment for prompt optimization using project assets and prompt execution summaries

**Notes**

- The original “PrepromptEngine” objective has effectively been delivered through the current layered prompt composer and prompt preview/debug flows.
- The preset/model governance wave is now implemented end-to-end in code and admin UI.
- Remaining work in this area is mostly **validation, polish, and future modularization**, not a missing MVP feature.

---

## R2 — Execution Logging & Observability

**Status: 🟡 Cost data foundation complete; verification gate and dashboard UI still pending.**

### Immediate implementation program — SSOT prompting and model routing

**Status: 🔴 P0 first implementation/review gate.** Before expanding prompting, guided entry, or
Template Skills, implement the unified SSOT Prompting and Model Routing Program (retired): user model lock, canonical
brief, no silent fallback, no implicit optimizer for skip runs, immutable prompt execution, and
explicit model feedback in Workshop.

1. P0-A: contracts, PipelineRun model lock, single resolver, fail-closed dispatch.
2. P0-B: server canonical brief and direct Vibe/Zero Effort → GodMode handoff.
3. P1-A: immutable execution/snapshot/cost trace and Workshop read model.
4. P1-B: browser-state migration, notification UX and Docker E2E regression gate.

**Resume point:** implementation is not yet started. Next session begins with U0 → U1/U2:
define PipelineRun/PipelineExecution boundaries and contracts, then implement the single
server-side resolver with user override precedence and fail-closed tests. See
SSOT_REFACTOR_PROGRESS.md (retired).

- [x] execution_logs collection (MongoDB TTL 90d)
- [x] Admin/owner log query endpoint
- [x] Prompt execution logging and usage summary endpoints
- [x] Per-project cost aggregation API — LLM prompt costs + image generation costs summed and exposed in `GET /v1/projects` (foundation for cost dashboard)
- [ ] Full per-operation log coverage for every export/publish/UI workflow
- [ ] Dedicated cost dashboard UI per project (data is now fully available from the API)
- [ ] Verification gate: generate -> media resolution -> snapshot -> export -> publish emits enough execution/cost/notification data to debug failures without reading raw container logs
- [ ] Verification gate: VibeCore and Guided Mode flows expose prompt/model/cost lineage consistently with Workspace generation
- [x] Prompt Execution SSOT remediation: server-owned immutable trace of the complete provider
  payload; snapshot/execution linkage; Workshop projection of the selected execution. I0-I15
  landed (see SSOT_REFACTOR_PROGRESS.md (retired)); I16-I20 remain. See
  PROMPT_EXECUTION_SSOT_REFACTOR_ANALYSIS_2026-08-18.md (retired).
- [x] **P0 regression gate — Vibe → Guided Mode → Workspace model SSOT:** a user-selected
  provider/model is a server-owned strict lock for every text stage; the canonical server brief
  reaches Workspace without implicit optimization or browser-owned fallback. Live end-to-end on
  the sole server-owned PipelineRun path; the temporary runtime flags were removed on 2026-08-28. See
  VIBE_TO_GODMODE_MODEL_SSOT_REGRESSION_ANALYSIS_2026-08-18.md (retired).

**Notes**

- Observability has already advanced ahead of the original roadmap thanks to structured execution logging and prompt usage tracking.
- The next step is to turn these backend signals into a more complete **owner-facing dashboard and filtering UI**.

---

## R3 — Subdomain Publishing & Domain Management

**Status: 🟡 Foundation in place, verification and rollout not complete.**

- [x] Path-based publish is live and stable
- [x] Custom slug availability check and slug update flow
- [ ] Wildcard subdomain publish ({slug}.yourdomain.com) end-to-end hardening
- [ ] Custom domain mapping (BYOD — bring your own domain)
- Dropped 2026-12-09: nginx dynamic vhost generation (the infrastructure team owns the edge proxy; see [MULTI_DOMAIN_PUBLICATION.md](../specs/MULTI_DOMAIN_PUBLICATION.md))
- Dropped 2026-12-09: SSL automation (certificates are the infrastructure team's)
- [ ] Verification gate: path publish remains stable from a freshly generated VibeCore/Guided Mode project
- [ ] Verification gate: unresolved media placeholders block publish/export and emit user/admin notifications

**Notes**

- The publish layer already exposes the right primitives for deployment IDs, slugs, and public URLs.
- The remaining work is mainly **infrastructure automation and ops hardening**, not the base publish capability itself.

---

## Layer S — Template Skills Quality Layer

**Status: 🟡 Filesystem runtime baseline implemented; governance/content hardening follows the R2/R3 verification gate.**

Template Skills are Markdown manuals selected by preset, viewport model, and tags, then injected
beside Layer B to improve artifact-specific craft. This is the preferred next quality lever before
expanding into full backend services.

Already in place:

- [x] `Layer S` implemented through a filesystem resolver and injected via the canonical prompt composer
- [x] implementation plan: TEMPLATE_SKILLS_INJECTION_PLAN.md (retired)
- [x] online research report: AGENT_SKILLS_TREND_REPORT_2026-07-08.md (retired)
- [x] first seed manuals under [docs/skills/template-skills/](../skills/template-skills/README.md)

Deferred hardening:

- [ ] `TemplateSkill` entity, contract, Mongo repository, and static seed catalog
- [ ] resolver by `presetId`, `viewportModel`, and tags
- [ ] `buildTemplateSkillsLayer()` with whole-skill budget dropping
- [ ] composer wiring and prompt-preview trace visibility
- [ ] admin CRUD/reseed flow
- [ ] browser E2E comparing game/slideshow/dataviz outputs before and after skills

Non-goal for this track:

- arbitrary tool execution from skill files
- user-uploaded unreviewed skill manuals
- backend service generation

---

## R3.5 — User Settings Panel & API Key Management

> **2026-12-09:** the settings panel becomes the **Account Hub** on the project tree (platform → account → kiosk → project), proposal in [ACCOUNT_HUB_AND_PROJECT_TREE.md](../specs/ACCOUNT_HUB_AND_PROJECT_TREE.md), phases AH0–AH5. **AH0 + AH1 built 2026-12-11** (§9.2); AH2–AH5 TODO, owner decisions §10 open.


**Status: 🔲 Planned — prerequisite for R4 BaaS integrations.**

Introduces user-owned API keys for programmatic/server-to-server access, and a unified `/settings` panel where both regular users and superadmins manage configuration within their own data domain — no duplicate interfaces, role-scoped tabs.

See [docs/specs/USER_SETTINGS_AND_API_KEYS_SPEC.md](../specs/USER_SETTINGS_AND_API_KEYS_SPEC.md) for the full spec.

### Phase 1 — API Key Backend

- [ ] `ApiKey` entity + `MongoApiKeyRepository`
- [ ] Auth middleware extension: detects `acc_` prefix, validates key, populates `req.auth` identically to JWT path
- [ ] `POST /v1/me/api-keys` — create key (full key returned once)
- [ ] `GET /v1/me/api-keys` — list own keys (prefix only, never hash)
- [ ] `PATCH /v1/me/api-keys/:id` — rename, change expiry, suspend/unsuspend
- [ ] `DELETE /v1/me/api-keys/:id` — revoke (irreversible)
- [ ] `GET /v1/admin/api-keys` — superadmin list all keys with filters
- [ ] `DELETE /v1/admin/api-keys/:id` — superadmin revoke any key + audit log

### Phase 2 — Settings Panel Shell + API Keys Tab

- [ ] `/settings` route and tabbed shell (Next.js)
- [ ] Profile tab, API Keys tab (list, create with copy-once modal, revoke, suspend)
- [ ] Tab visibility matrix enforced by role
- [ ] i18n keys IT + EN

### Phase 3 — Superadmin Tabs in Settings Shell

- [ ] Superadmin-only tabs in settings: All API Keys, Users & Roles, Platform Config, LLM Models
- [ ] Legacy `/admin` routes kept alive (not removed) — parallel transition period

### Why this release exists

- API keys unlock clean server-to-server integrations without exposing user passwords or managing JWT refresh flows in client services.
- The settings panel establishes the "one URL, role-scoped data" governance pattern that prevents interface proliferation as the platform grows.
- API keys are a prerequisite for R4 BaaS BYOK secrets model.

---

## R4 — BaaS Services Layer

**Status: ⏸ Postponed until observability and publishing are fully stabilized.**

- [ ] Forms service (collect form submissions from published pages)
- [ ] Payments BYOK (Stripe Connect passthrough)
- [ ] Webhook relay
- [ ] Shared service catalog (injectable into published pages as vanilla JS)
- [ ] Envelope encryption for BYOK API secrets (AES-256-GCM)

**Notes**

- This release is still aligned with the long-term product direction.
- It is intentionally deferred to avoid expanding surface area before R2/R3 are fully hardened.

---

## R5 — RAG Chatbot Integration

**Status: ⏸ Postponed.**

- [ ] RAG chatbot for landing pages (BYOK Flowise/n8n/generic)
- [ ] Document ingestion from asset manager
- [ ] Secure BaaS proxy
- [ ] Visitor rate limiting

**Notes**

- This remains a valuable extension, but it should come **after** the services layer and publication governance are mature.
- Direction (owner, 2026-12-14), no hurry: the first adapter is **Grrag** (RAG text chat). **Voice comes
  later** from the segreteria-ai service, as a second adapter behind the same port. See
  [RAG_CHATBOT_SPEC.md](../specs/RAG_CHATBOT_SPEC.md) §0.

---

## Product Direction Lock — 2026-04-27

The primary product direction is now explicitly locked on **project-type template models** and **optimized preprompting**.

This means:

- the main superadmin governance surface is the editable catalog of project templates
- each template model represents a project type, not an LLM
- each template model carries its own descriptive metadata and its own prompt module to inject into the preprompting flow already in place
- the low-level LLM runtime catalog is kept available only as a paused/secondary infrastructure track and is not the current product center

Examples of target template families include:

- layout, landing, website, keynote
- casual game, serious game, 3D game, VR game with A-Frame
- A4 onepager, poster 70×100 cm, infographic, manifesto

## Immediate Validation and Next Proposals

The latest delivery wave is **already implemented**. The three immediate follow-up proposals should be read as follows:

| Proposal | Nature | Needed for current UX/E2E test? | Why |
|---|---|---|---|
| Visual/authenticated QA of Template Models, Dashboard, Governance, and Workspace flow | Validation activity | **Yes** | This is the step that proves the delivered template-driven UX really works end-to-end in the browser |
| Drag-and-drop or richer reorder UX for presets | Product polish | **No** | Current numeric `sortOrder` already allows ordering and does not block the present test cycle |
| User-owned private/pending presets with superadmin approval | Future governance extension | **No** | The data model is prepared, but this is an additive feature and not required for current validation |

### Broader roadmap focus

1. Complete the R2/R3 verification gate: observability, VibeCore -> workspace -> export/publish, unresolved-media guardrails, and publish smoke coverage.
2. Implement Layer S Template Skills as the next quality track.
3. Finish R3 domain automation (wildcard subdomain, SSL, custom domains).
4. Re-open R4 BaaS only after publishing and observability are operationally solid.
5. Keep async project-generation orchestration in the documented backlog until R2/R3 are hardened.

### Consolidation fixes — 2026-04-27

Targeted robustness pass on existing implementations (no new features):

- `previewSnapshotRoutes.ts`: thumbnail re-render guard — `SnapshotThumbnailJob.schedule()` on activate endpoint now skips re-render when `thumbnailPath` is already set, preventing redundant Puppeteer jobs on every re-activate
- `previewSnapshotRoutes.ts`: storage stream error propagation — thumbnail GET endpoint now forwards stream errors to Express `next()` to prevent hung HTTP responses on storage failures

---

## Active Backlog — 2026-12-01

Order agreed with the owner on 2026-12-01: first the Project Hub track, then a review of the pending list.

**Now — Project Hub track** ([PROJECT_HUB_SPEC.md](../specs/PROJECT_HUB_SPEC.md)):
H1 hub shell (workspace tab PROGETTO + library dialog) → H2 form tables and CSV → N1 in-app data
notifications → E1 form e-mail via noreply (waits for the mail credentials file on the server) →
H3 featured image → A1 visit analytics → A2 runtime errors.

**Hub track: delivered** (2026.12.01.2 – .19, see RELEASE_NOTES.md).

**Now (owner, 2026-12-01): extensive testing** of multi-page sites and of everything shipped from
2026.11.30 to 2026.12.01.19, before new features.

**Pending — to review after the hub track:**
- "Trova e modifica" inline assistant — spec written: [LOCATE_AND_EDIT_ASSISTANT_SPEC.md](../specs/LOCATE_AND_EDIT_ASSISTANT_SPEC.md) (owner 2026-12-01); prerequisite P0 = focused mode on the whole version — done 2026-12-02. Summary: from Didactic Mode (instrumented HTML, numbered CSS/JS, validated anchors), the owner names a problem → a cheap model locates 2–4 candidate places with a short diagnosis and asks 1–2 targeted questions → the generation model patches only those places (search/replace on the whole version) → inline diff with accept/reject per hunk → verify with scanner and preview console errors. Scanner findings feed the locate step (e.g. an orphan form slot needs a regeneration, not an HTML patch). Phases: locate (~2 d), scoped patch + diff (~2–3 d), verify (~1 d).
- Dataset SDK, not urgent (owner 2026-12-01): phases 3–5 of [DATA_IMPORT_ENGINE.md](../specs/DATA_IMPORT_ENGINE.md) — read-only dataset source in `Andy.data`, `data/<id>.json` in publish and `site/data/` in the ZIP, column allow-list approval, optional import into DATI.
- Release gate: the owner tests multipage (2026.12.01.1) before anything newer ships.
- D3b site data (`feat/site-data-d3b`): pushed and green, plus uncommitted, unreviewed work in an agent worktree.
- TODO (owner 2026-12-02, parked): layer-value analysis for prompt optimisation — ablation batch (6 fixed briefs × variants full / without S / without C / without the preset module, ~24 generations, ~€2–3), scored by the M1 scanner plus a blind owner comparison; a layer that moves neither is removed. Also: prompt-caching order test (fixed layers first).
- Prompt slimming: done 2026-12-01 (Alpine/GSAP/Chart.js out, Tailwind on request, top-10) and 2026-12-02 (M-5 one visual-direction skill, M-8 brief once per turn, D-2 one media contract, F-1/F-2 libraries and canvas rules by format family): system prompt −24% to −38% per preset (`apps/api/src/scripts/measure-system-prompt.ts`). Still open from the review: M-2/M-3/M-4/M-6/M-7, D-7/D-9/D-10, and the prompt-caching order test (fixed layers first).
- Export kit step 2 (`andy-data.js`); browser checks of the model-fit and unsaved-editor dialogs.
- Legal: site policy page and `data-andy-legal` links delivered (2026.12.01.17); terms acceptance at registration built as a mechanism, off until the owner supplies the texts (B4a, SERVICE_PLANS_AND_PAYMENTS.md §2.7); still open: platform terms and privacy texts, the registration checkbox, GDPR art. 30 register, legal review of the default texts.
- Superadmin backend fixes ([SUPER_ADMIN_SPEC.md](../specs/SUPER_ADMIN_SPEC.md) TODO list); real-cost ledger.
- Container hardening (non-root, `cap_drop`, `no-new-privileges`).
- Artifact scanner stress batch (not a priority); site-mirror to Hostinger (last).
- DONE (2026-12-04, release 2026.12.04.1): **the contact form did not work** on a generated site. The
  model's manifest was refused for a `purposeKey` in snake_case and its slot was named `contact` for
  the form `contatto`, so the page had an empty slot and no runtime. Now the manifest is read
  leniently and the slot is paired with its form ([FORM_RUNTIME_MAILTO_FOUNDATION.md](../specs/FORM_RUNTIME_MAILTO_FOUNDATION.md)).
  A local stack without an https app origin cannot build the default form settings (privacy page
  URL), so locally the form activates only with an https origin in `CORS_ORIGIN`.
- Done 2026.12.07.1: a refused data collection no longer drops the form beside it (forms and
  collections read independently, collection fields read leniently), and follow-ups/focused edits
  see the version's serviceManifest and why it was refused ([FOCUSED_EDIT_SPEC.md](../specs/FOCUSED_EDIT_SPEC.md)).
  Versions stored before keep their empty slot until the owner asks again (two projects in
  production at release time).
- TODO: **provider-side JSON schema for generation.** `structuredOutputMode: "artifact"` exists in
  chatRequestAdapter but no generation passes it, and the OpenRouter catalog rows carry no
  `supportedParameters`; the manifest reader is the only shape enforcement. Evaluate strict
  `json_schema` on Gemini 3.8 Flash (size of the schema, effect on quality and latency) before
  turning it on.
- TODO (owner 2026-12-04): **leave SiliconFlow entirely.** Since 2026.12.04.2 every text and vision
  task runs on OpenRouter (Gemini 3.8 Flash, Qwen 3.8) and the SiliconFlow text models are off; AI
  image generation still goes through SiliconFlow FLUX (`generateImageWithSiliconFlow`). Next: an
  OpenRouter image path (e.g. Gemini 3.1 Flash Image via chat completions with image output), then
  switch SiliconFlow off. Embeddings: Gemini Embedding 2 is in the catalog, but no feature calls
  embeddings yet — a semantic search over attachments/brand documents would be the first consumer.
- TODO (owner 2026-12-04): **Arcade graphic review** — a more 8/16-bit look for casual games, with a nod
  to retro consoles and the open-source Raspberry Pi retro-console projects (RetroPie, Batocera,
  Recalbox, EmulationStation themes). First step: two or three HTML mockup proposals of the shelf, the
  game card and the pause menu, before any code. References collected: EmulationStation themes
  (Batocera wiki "Themes"; RetroPie `es-theme-pixel`; "Art Book Next" for RetroPie/Batocera/ES-DE);
  NES.css (MIT, CSS only; its pixel icons are Nintendo-owned, so not reusable; Press Start 2P covers
  Latin only). Constraint: own art and names only, no recreation of an existing console UI.
- TODO (owner 2026-12-08): **style card and usable brand images.** Brief, style and brand as one
  card filled by reels like "Sorprendimi" (Hub, Expert "Nuovo" with an overlay tutorial, Guided, Vibe
  automatic, Arcade), at the levels platform → account → guide → project (no organisation for now), removing the
  onboarding questionnaire. Verified gap: a logo or a character PNG is not used in generations today
  (brand images enter as authenticated URLs; uploads are never listed; `project_asset` media is
  downgraded to stock). Analysis and phases S1–S6:
  [STYLE_CARD_AND_BRAND_ASSETS.md](../specs/STYLE_CARD_AND_BRAND_ASSETS.md) — S1–S2 (usable logos and
  characters, guide inheritance) first.
- TODO (owner 2026-12-09): **multi-domain publication.** One installation, several publication
  domains: users publish on the domain they registered from; the superadmin moves a user with "only new
  sites" or "everything, with a 301 from the old addresses"; third level only, one indexed address per
  site, kiosks follow their owner; a mail sender and an app origin per domain. Proposal with phases
  M1 (dual-domain acceptance, app origin per domain, SMTP key sets) → M2 (per-user domain) → M3 (moves
  and superadmin UI) → M4 (editions, later) and open owner decisions:
  [MULTI_DOMAIN_PUBLICATION.md](../specs/MULTI_DOMAIN_PUBLICATION.md). Supersedes the April
  multi-domain plan; DNS, certificates and the edge proxy stay with the infrastructure team.
- TODO (2026-12-09, prerequisite of prepaid credit): **cost ledger completeness** = phase C0 of [ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md](../architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md) (C0 ledger → C1 money module → C2 budget and stop → C3 Stripe top-ups → C4 statements → C5 invoices; local first, no external billing service). **Status 2026-12-10:** C0 built; **C1 minimal built**
  (beta-hardening B1: rate card, spend modes with kill switch, credit wallet, gate before the
  provider, superadmin "Crediti" tab, customer "Crediti di servizio"; architecture §9). **B2 done
  2026-12-11** (C2 budget and stop, architecture §10, branch `feat/b2-budgets-holds` awaiting
  independent review: prepaid holds with reservation and lease, cache reconciled with the ledger,
  pre-call known-cost check, `max_tokens` clamp, live meter and stop with draft for every prepaid
  stream, kiosk caps per kiosk and per guest network as ledger sums in the Rome window, neutral guest
  refusal and throttled owner notice; R1 closed). **B3 done 2026-12-11** (Account Hub AH0 + AH1,
branch `feat/b3-account-hub` awaiting independent review; see the Account Hub entry below). **B4a done
  2026-12-11** (branch `feat/b4a-hardening` awaiting review: non-major advisories closed, cost-report
  pages gated, terms acceptance mechanism off by default, `UserLimits` notices; SERVICE_PLANS_AND_PAYMENTS.md
  §2.7, left advisories in KNOWN_ISSUES.md). Left from C2:
  persisted sessions for runs. The text below is the original 2026-12-09 inventory. Today 17 provider
  calls in 12 use cases each call `CostTransactionService.record()` by hand; the gaps, also found while
  comparing notes with a sibling product: (1) one provider adapter that does not return a response
  until its cost row exists, and a CI architecture test that fails on any provider call outside it;
  (2) `record()` is fire-and-forget — make the write awaited (or outboxed) so a row cannot be lost;
  (3) always request usage from the provider, streams included; (4) record failed attempts and
  retries (outcome, €0 or the known cost); (5) daily reconciliation of the ledger against the
  provider's credit consumption, with an alert threshold; (6) use `voidTransaction` for corrections.
  Then the credit ledger of [SERVICE_PLANS_AND_PAYMENTS.md](../specs/SERVICE_PLANS_AND_PAYMENTS.md)
  (reserve before the call, settle on the real cost, release on failure) builds on it. A shared
  library with the sibling product (pricing snapshot, canonical statement + hash, credit ledger
  schema) is under discussion.
- TODO (owner 2026-12-09): **monthly billing for first adopters** (no top-up yet): a statement per
  account and month closed from the ledger, postpaid/blocked spend modes, soft thresholds with
  50/80/100 % alerts. Proposal with owner decisions: [MONTHLY_BILLING_SPEC.md](../specs/MONTHLY_BILLING_SPEC.md)
  (phases B1–B3; depends on the ledger gaps of the next item). **B1 built 2026-12-09** (statements,
  report page, CSV/Excel, admin Report costi; defaults in the spec §7); B2–B3 open.
- TODO (owner 2026-12-09): **service plans and payments.** The hosted service is one instance of the
  app on `<service-domain>`; plans, limits, usage, subscriptions and payments are an open-source module
  configured as data (catalogue in PlatformConfig, keys in the environment), off by default, usable by
  any self-hoster. Covers verification e-mail, password reset and e-mail 2FA (critical e-mail tier),
  enforcement of every `UserLimits` field plus a monthly cost cap, a payment-provider port with Stripe
  first (statements charged monthly, grace then suspension), pricing page, terms and abuse handling;
  today's users move to a `first-adopter` plan. Proposal with phases SP1–SP6 and open owner decisions:
  [SERVICE_PLANS_AND_PAYMENTS.md](../specs/SERVICE_PLANS_AND_PAYMENTS.md). **SP1 built 2026-12-09**
  (verification e-mail, password reset, enumeration-safe answers, blocked sign-in, the verification
  switch read from PlatformConfig); SP2–SP6 open.
- TODO (owner 2026-12-08): **one modular prompt pipeline.** Measured in
  [PROMPT_FLOW_MAP.md](../architecture/PROMPT_FLOW_MAP.md): only the generation family uses the layer
  composer; classify, prefill, proposal, optimize, didactic, image prompts, enrichment and template
  draft build 15 system prompts in 11 builders; the model is chosen in 7 places; journal and ledger are
  written per flow; an edited brief can reach the model twice. Target (§7): one ordered layer registry
  (plus K task contract and U guidelines), each flow a profile that turns layers on, off or auto, one
  assembler, one model router, one dispatch that writes journal and ledger. Migration in 8 steps
  (§7.2: journal hygiene and the brief fix first). Not started: features ship first; meanwhile new
  code follows PP-024–PP-029 ([guardrails §10](../agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md)) so
  no new divergence is added.
- TODO (owner 2026-12-07): **one source of truth for costs.** The ledger (`cost_transactions`,
  never deleted since 2026-12-07) becomes the only place costs are read from: "Spesa AI", Consumi,
  the background-run cost cap and the superadmin views. Review of 2026-12-07 found: two sources
  (journal and ledger, 1.74 € vs 1.99 € locally), the run cap measured on the journal, journal mixing
  provider costs and flat-rate estimates, calls missing from the ledger (image idea suggestion;
  didactic ask recorded at provider cost 0), a task cost written as the client reports it
  (`conversationRoutes` task completion), two rate tables (`.env` for asset enrichment,
  `PlatformConfig.costRates` elsewhere), a possible double count of chat tasks. Add the actor and the
  kiosk to every row (needed by KIOSK euro budgets). Spec: [COST_TRANSACTION_LEDGER_SPEC.md](../specs/COST_TRANSACTION_LEDGER_SPEC.md).
  **Implemented 2026-12-08 on `feat/cost-ledger-ssot`, awaiting merge** (spec §0): every reader
  (Spesa AI, Consumi, project analytics, workspace header, superadmin views, run cap) sums the
  ledger; every call writes one row as soon as the provider answers, marked `costBasis`
  provider / price-table / estimate; one rate table (`PlatformConfig.costRates`, env as defaults);
  the task route writes no cost; `actorUserId` and `kioskId` on every row; journal hygiene of
  [PROMPT_FLOW_MAP.md](../architecture/PROMPT_FLOW_MAP.md) §7.2 step 1 done. Old rows stay valid;
  optional backfill `apps/api/src/scripts/backfill-cost-ledger-fields.ts` (dry run by default),
  not run anywhere. Open: the workspace-turn cap counts the turn's latest journal row only.
  (`perType.useProviderCost` was retired, not implemented, on 2026-12-11, B5 audit B4.)
- TODO (owner 2026-12-04): **KIOSK mode** — a branded Arcade for in-store or trade-fair experiences.
  Same dynamics as the Arcade (shelf, gamepad/touch runtime, leaderboard), but every game carries the
  customer's brand: characters, PNG assets, colours, template, phrases, product and character names,
  themes. Game types to be defined (short casual formats suited to a stand). Game development stays
  free-form, but the brand kit overrides the generated theme and is protected against prompt
  injection: brand values are data the platform applies after generation, never instructions the
  model may rewrite. A KIOSK configuration panel per signed-in user (each user owns their kiosk:
  brand kit, game list, kiosk lock/attract screen). Analysis written 2026-12-07
  ([`docs/specs/KIOSK_MODE.md`](../specs/KIOSK_MODE.md)): KIOSK is the parent, the Arcade one of its
  kinds; owner decisions pending (§12). Market references: white-label trade-show game vendors (Interacty,
  Peek & Poke, Made for Arcade, BeeLiked) and the Rive/Blynk airport kiosk case.

- **Owner decisions of 2026-12-10 (credits, payments, addresses, account).**
  - **Payments:** delegated to WooCommerce, its plugins and the TassoPay plugin; the open-source app
    ships only the store connector (C3). Paid credit does not expire for now (an installation
    parameter, default 100 years, keeps the control); no refunds (the credit is a service credit; the
    lawyer confirms the EU withdrawal-right handling); no subscriptions and no auto-recharge for now;
    EU sales only; the free plan stays €1 one-time. Records: [SERVICE_PLANS_AND_PAYMENTS.md](../specs/SERVICE_PLANS_AND_PAYMENTS.md)
    §10.9 (D4–D11) and [ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md](../architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md).
  - **Order of work:** Account Hub AH0 + AH1 next, as a prerequisite for costing and paid accounts
    ([ACCOUNT_HUB_AND_PROJECT_TREE.md](../specs/ACCOUNT_HUB_AND_PROJECT_TREE.md) §9). **Done
    2026-12-11 (B3)**, as built in that spec §9.2: account project (kind `account`, lazy and
    race-safe, excluded from every enumeration), the Account Hub from the Project Hub shell, the menu's
    one "Account" entry, the superadmin's view of any account, saved language, voluntary password
    change, sign out of all devices. Taken by default, owner to confirm: the onboarding questionnaire
    stays (§10 Q3) and the `admin/users` detail stays with an "Apri Account Hub" link (§10 Q5).
  - **Addresses:** multi-domain stays postponed; only the per-installation switch (nickname + folders,
    or a third level per project). TODO: a registry of paid entitlements, for example a dedicated
    third-level label sold as a WooCommerce product, granted as a quota of N labels by `order.paid` and
    consumed one per project ([SITE_ADDRESS_TIERS.md](../specs/SITE_ADDRESS_TIERS.md) §4b).
  - **Brand inside games and the style card** stay TODO: the style card is not started, it needs the
    account → project inheritance walk (AH2), and no new prompt paths until the single pipeline
    ([STYLE_CARD_AND_BRAND_ASSETS.md](../specs/STYLE_CARD_AND_BRAND_ASSETS.md), [KIOSK_MODE.md](../specs/KIOSK_MODE.md) step D).
- TODO (owner 2026-12-10): **switch e-mail verification on at sign-up in production.** The code is
  ready (SP1, `PlatformConfig.emailVerificationRequired`, [SERVICE_PLANS_AND_PAYMENTS.md](../specs/SERVICE_PLANS_AND_PAYMENTS.md)
  §2.6). Activation steps: (1) the operator provides a mailbox and SMTP credentials; (2) set
  `MAIL_TRANSPORT=smtp` and the mail variables on the production stack, and send a test mail;
  (3) check that `AUTH_BYPASS_EMAIL_VERIFICATION` is not `true`; (4) turn `emailVerificationRequired` on in the
  superadmin settings; (5) check the sign-up, resend and password-reset flows on staging first, then in
  production. Existing unverified accounts can then verify themselves from the sign-in page.
- TODO (owner 2026-12-10): **password policy aligned with the sibling product**: minimum 12 characters
  and a bundled list of common passwords. **Today:** registration, password change and reset enforce
  `strongPasswordSchema` (`packages/contracts/src/auth.ts`): 12 to 128 characters with at least one
  lowercase, one uppercase, one digit and one symbol; there is no common-passwords check. Login
  accepts 8 or more characters (so older accounts can still sign in), and the superadmin
  create-user form (`adminCreateUserSchema`) accepts 8 or more. To do: add the bundled common-passwords
  list (and decide whether to keep the character-class rules), apply the same check to the admin
  create-user form, keep `CURRENT_PASSWORD_POLICY_VERSION` coherent.
- TODO (owner 2026-12-14, priority: reliability of the live sites): **atomic publish switch.**
  **Today:** `PublishProject` renders the chosen snapshot and `LocalFileStorage.writePublishFiles`
  rewrites the files one by one in place, in `<wwwRoot>/<publishId>/` and in the custom-slug
  directory. While a publish, republish or rollback runs, a visitor can receive the new HTML with the old
  CSS or JS (the content-hash asset names reduce this but do not prevent it). A failed write leaves
  a half-written site. A file the new version no longer has (a removed page) stays online.
  **To do:** render each publish into a new immutable directory keyed by render (for example
  `<publishId>/.r/<snapshotId>-<contentHash>/`), then make it live with one atomic step: a symlink
  swap (`rename` of a temporary link over the live one), or a pointer read by the server. Keep the
  previous N renders so that a rollback is only the pointer moving back (instant, no re-render), then
  remove the older ones. Also record the rollback as its own `publish_history` action
  (`rollback`, with an optional reason), next to `publish` and `republish`. Check the nginx and
  sites routing for symlinks (`disable_symlinks`, path bounds in `resolvePublishFile`) and the
  `rerenderLive` / `rerenderAllLive` paths. Origin: a design comparison with a sibling voice
  project, 2026-12-14.

## Future Candidate Backlog

### Gift cards and one redeem module (owner idea, 2026-12-10)

Store-issued codes that belong to no account until they are redeemed, then bound and authenticated on
the account that redeems them. One server use case, and one front-end panel reused in the Account
Hub and the kiosk: typed code, barcode reader or camera. Purchases open the store through a deep link.
After the beta-hardening plan (B1–B5), with C3. Spec:
[GIFT_CARD_REDEEM_MODULE.md](../specs/GIFT_CARD_REDEEM_MODULE.md).

### Async Project Orchestration & Resumable Generation

**Status: partly delivered.** The Vibe flow runs in the background since releases
2026.11.24.2–2026.11.24.4 (worker service, MongoDB queue, progress in the notification manager, run
limits): see [BACKGROUND_RUNS.md](../specs/BACKGROUND_RUNS.md). Still open for the workspace's own
generations:

- [ ] Project-level background job orchestration for long-running prompt/artifact generation
- [ ] Dashboard project-card running state (spinner/badge)
- [ ] Global progress events aligned with ZIP/publish notifications
- [ ] Resume/re-entry support so the user can leave the workspace and later recover task progress

**Why deferred now**

- High UX value, but also high regression risk around concurrency, snapshot ordering, cancel/resume semantics, and state consistency between workspace, dashboard, and persisted jobs.

### Nice to have — ideas from retired branches (2026-11-25)

Branches that sat unmerged for months were reviewed against `develop` on 2026-11-25. What was still
valid and tested was ported; what follows was not worth porting as written, but the idea stands.

- [ ] **User model preference as a selection tier.** `UserPreferences.preferredProvider/preferredModel`
  is stored (`PUT /v1/users/me/preferences`) but nothing reads it. Wire it between an explicit
  per-call choice and the per-task platform default, once a settings UI lets users set it — and
  decide how it applies to background runs. (From `fix/model-selection-ssot-consolidation`.)
- [ ] **Live URL in the superadmin projects table.** Show each project's public site address in the
  list, not only in the side panel, using `resolvePublicSiteAddress`. (From
  `copilot/link-full-slug-url-superadmin`, written for the old `subdomainUrl` model.)
- [ ] **Lighter dashboard background.** The VibeCore background animates 16 blurred orbs: fewer
  orbs, pausing when off-screen (`IntersectionObserver`) and honouring `prefers-reduced-motion`
  would cut GPU load on low-end devices. (From `copilot/fix-dashboard-performance-issues`.)
- [ ] **Icon clear button inside the workspace chat input**, next to the existing text "Clear"
  action. Cosmetic. (From `copilot/add-clear-in-chat-input`.)

Retired without a note, because develop already does it another way: the active-version
precondition of `fix/preview-snapshot-concurrency-guard` (covered by AL-041 stale-base refusal on
every write path, WYSIWYG included), the Redis removals, the translation branch, and two old release
branches whose commits are all on `develop`.

---

## Out of Scope (for now)

- Mobile app
- Real-time collaboration

---

## Contributing

See [CONTRIBUTING.md](../../CONTRIBUTING.md) to get involved.
Detailed specs for each feature are in [docs/specs/](../specs/).
