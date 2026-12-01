# CODE_AGENT_INDEX

## What To Read Before Coding

1. `AGENTS.md` — non-negotiable rules, layer boundaries, isolation model
2. `docs/project/ROADMAP.md` — **Active Backlog**: what is being built now and what is pending
3. `docs/releases/RELEASE_NOTES.md` — what shipped, newest first
4. `docs/specs/ARTIFACT_LIFECYCLE_SPEC.md` — **binding** `AL-NNN` rules for versions, activation, publication and traceability; read before adding any save, publish or export path (AL-031)
5. `docs/agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md` — layer ownership, frozen zones, `PP-NNN` rules for anyone touching the prompting pipeline
6. `docs/SSOT_STATUS.md` — live status of the prompt and model-routing single sources of truth
7. `docs/architecture/BOOTSTRAP_ARCHITECTURE.md` — codebase structure and runtime overview
8. `docs/specs/ANDY_RUNTIME.md` — the platform runtime `window.Andy` in generated artifacts: modules, markers (`data-andy-*`), delivery (preview, publish, ZIP kit)
9. `docs/specs/BACKGROUND_RUNS.md` — the worker and its MongoDB queue: Vibe auto-mode runs and workspace turns
10. `docs/specs/PROJECT_DATA_STORE.md`, `docs/specs/PROJECT_DATA_PANEL.md`, `docs/specs/PROJECT_HUB_SPEC.md` — project data (forms, Arcade, records), the owner's data panel, the project hub
11. `docs/specs/FORMS_CAPTURE.md` — forms stored for the owner, owner e-mail, GDPR requests
12. `docs/specs/EXPORT_AND_PUBLISH_SPEC.md` and `docs/guides/PUBLISHED_SITE_ADDRESSES.md` — ZIP export kit, publishing, site addresses (path and subdomain modes)
13. `docs/specs/FOCUSED_EDIT_SPEC.md` — focused edits and the whole-version context of follow-ups
14. `docs/specs/ARTIFACT_SCANNER.md` — deterministic profile and diagnostics of every version
15. `docs/security/SECURITY_BASELINE.md` — auth and isolation baseline
16. `docs/guides/GITFLOW_RELEASE_POLICY.md`, `docs/guides/AGENT_RELEASE_CHECKLIST.md`, `docs/guides/PUBLIC_REPO_CHECKLIST.md` — branches, releases, what never goes into this public repository
17. `docs/runbooks/TESTABLE_STEPS.md` — testable steps per milestone
18. `docs/specs/PRESET_TYPED_SPECS.md`, `docs/specs/PROMPTING_SERVICE_PLATFORM_SPEC.md`, `docs/specs/TEMPLATE_SKILLS_LAYER_S_POLICY.md` — presets, prompt tasks, template skills
19. `docs/project/PRODUCT_VISION.md` — product direction

Documents under `docs/archive/` are historical and never authoritative.

---

## Active Development Focus

Beta, deployed and in daily use (see `RELEASE_VERSION`). Shipped from 2026.11.30 to 2026.12.01:

- **One platform runtime, `window.Andy`**, injected deterministically at every delivery: forms
  (capture and mailto), multi-page sites (`Andy.site`), data lists from project records
  (`Andy.data`), Arcade games, anonymous runtime statistics, legal links (`data-andy-legal`).
- **Project data**: form submissions, Arcade scores and saves, owner-edited records; the project
  hub (INFO, BRIEF, DATI, ANALYTICS, MEDIA) with filters, exports, export register, GDPR requests.
- **Owner e-mail** for each form submission through a persistent outbox; in-app notifications.
- **Anonymous site analytics** (visits, sources, pages, form outcomes, JavaScript errors).
- **Background runs**: Vibe auto-mode (with attachments) and workspace chat turns on the worker.
- **Publishing** on one origin per site (subdomain mode), the export kit, the site policy page.
- **Data files** (CSV, Excel, JSON, XML, SQL) digested as attachment context.

Now: an extensive testing round of the above. Next, in the roadmap's pending list: the
"Trova e modifica" assistant (prerequisite: focused edits on the whole version), the read-only
dataset SDK, web references as generation context, platform terms and the GDPR register.

When touching prompting code, treat the prompt architecture as an implemented foundation to extend
carefully, not as an unbuilt milestone.

---

## Current Codebase State

### Already implemented (do not change without a good reason)

```text
apps/api/src/
  domain/entities/
    User.ts                  ← user with llmPreferences
    Project.ts               ← project with ownerUserId + presetId
    Session.ts               ← refresh token session
    Conversation.ts          ← messages, MessageMetadata, backgroundTasks
    LlmCatalog.ts            ← provider/model catalog
    LlmPromptConfig.ts       ← project-level prePromptTemplate
    StyleTag.ts              ← static catalog of 82 tags + VALID_TAG_IDS + MAX_TAGS_PER_CATEGORY
    UserStyleProfile.ts      ← user style profile (10 tag categories + brandBio)
    ProjectMoodboard.ts      ← per-project moodboard (style override + project brief)
    ProjectPreset.ts         ← static catalog of 16 presets (14 active, 2 hidden: freerunner, data-dashboard) with outputSpec + systemPromptModule
    ProjectAsset.ts          ← uploaded asset with source user_upload/platform_generated
    PreviewSnapshot.ts       ← artifact versioning for assistant responses
    MediaResolutionTrace.ts  ← mediaManifest resolution audit records linked to ProjectAsset/PreviewSnapshot
    SystemNotification.ts    ← persistent user/superadmin notifications for media, publish, export, system events
    ExportRecord.ts          ← ZIP export record with TTL
    GenerationWorkspace.ts   ← generation workspace for the pipeline
    ExecutionLog.ts          ← execution log with TTL 90 days
    SiteDeployment.ts        ← Level 3 publish deployment
    WysiwygEditSession.ts    ← WYSIWYG Edit Light sessions

  application/use-cases/
    RegisterUser.ts / LoginUser.ts
    CreateConversation.ts / AddMessage.ts / GetConversation.ts / GetConversations.ts
    GetLlmCatalog.ts / SeedLlmCatalog.ts
    VibeClassify.ts          ← filters PRESET_CATALOG by isActive !== false before building the template list; inactive presets MUST NOT appear in the classifier (they split probability mass below the 0.65 confidence threshold, causing templateId: null and Layer B empty)
    GetLlmPromptConfig.ts / SetLlmPromptConfig.ts
    LogBackgroundTask.ts
    GetUserStyleProfile.ts / UpdateUserStyleProfile.ts
    GetProjectMoodboard.ts / UpdateProjectMoodboard.ts
    DeleteProject.ts / DuplicateProject.ts
    UploadProjectAsset.ts / ListProjectAssets.ts / DeleteProjectAsset.ts
    ExportLayer1Zip.ts / GetExport.ts
    PrepareGenerationWorkspace.ts
    PublishProject.ts / UnpublishProject.ts
    RegenerateMediaByKey.ts ← regenerates keyed artifact media from persisted MediaResolutionTrace

  application/projectData/   ← owner's data panel over every record-storing capability (docs/specs/PROJECT_DATA_PANEL.md)
    ProjectDataRegistry.ts / ManageProjectData.ts / projectDataCsv.ts / LeaderboardProjectData.ts
    (wired once in composition/composeProjectData.ts; DeleteProject purges through the same registry)
    Project, superadmin-project and account deletion are wired once in composition/composeDeletion.ts

  application/media/
    ResolveArtifactMedia.ts  ← validates mediaManifest, resolves asset://media keys, persists ProjectAsset + MediaResolutionTrace
    assertResolvedMediaPlaceholders.ts ← publish/export/snapshot activation unresolved-media guard
    mediaNotifications.ts              ← persistent notification emit helpers for media fallback/failure
    replaceMediaPlaceholders.ts / validateMediaManifest.ts

  application/llm/
    styleContextBuilder.ts   ← merge profile+moodboard → "## STYLE CONTEXT" block (Layer C)
    sectionContextExtractor.ts ← section-aware token optimization (40-60% reduction)
    focusedPrompt.ts         ← focused-mode system prompt addendum
    llmPatchMerger.ts        ← 4 merge strategies for focused edit

  presentation/http/routes/
    authRoutes.ts            ← register / login / refresh
    projectRoutes.ts         ← CRUD + sandbox middleware + DELETE + duplicate + moodboard
    conversationRoutes.ts    ← message CRUD + background tasks
    llmRoutes.ts             ← chat-preview + stream + prompt-config + catalog
    previewSnapshotRoutes.ts ← snapshot CRUD + activate + capture
    wysiwygRoutes.ts         ← WYSIWYG edit sessions (create/resume, autosave, commit)
    userProfileRoutes.ts     ← GET /v1/style-tags (public) + GET|PUT /v1/users/me/profile
    publishRoutes.ts         ← Level 3 path-based publish (/p/{publishId})
    assetRoutes.ts           ← upload/list/delete/download asset with double sandbox
    exportRoutes.ts          ← ZIP export Layer 1 + download token
    healthRoutes.ts

  presentation/http/middlewares/
    authMiddleware.ts        ← JWT verify
    sandboxMiddleware.ts     ← x-project-id + ownership check
    errorHandler.ts

  infra/repositories/
    MongoUserStyleProfileRepository.ts
    MongoProjectMoodboardRepository.ts
    MongoProjectAssetRepository.ts
    MongoMediaResolutionTraceRepository.ts
    MongoExportRepository.ts
    MongoSiteDeploymentRepository.ts

  infra/storage/
    IFileStorage.ts          ← port interface
    LocalFileStorage.ts      ← disk-based adapter (DEV)
    MinioFileStorage.ts      ← MinIO/S3 adapter (PROD)
    StorageFactory.ts        ← selects adapter from STORAGE_DRIVER env

  infra/capture/
    PuppeteerCaptureService.ts ← Chromium screenshot JPG/PDF

packages/contracts/src/
  auth.ts / conversation.ts / llm.ts   ← shared Zod schemas
  mediaManifest.ts / mediaResolution.ts ← artifact media requests + snapshot trace metadata
  notifications.ts                     ← persistent notification schemas and DTOs
  preview.ts                           ← PreviewSnapshot schemas
  wysiwyg.ts                           ← WysiwygEditSession schemas + DTO
  userProfile.ts                       ← updateUserStyleProfileSchema + UserStyleProfileDto
  moodboard.ts                         ← updateProjectMoodboardSchema + ProjectMoodboardDto

apps/web/app/
  login / register / dashboard / workspace/[projectId]
  onboarding/                          ← 3-step wizard (TagPicker, skip flows, redirect)

apps/web/components/
  TagPicker.tsx                        ← multi-select tag grid by category
  ProjectCard.tsx                      ← project card with thumbnail + ⋮ menu (open/duplicate/delete)
  TipsPanel.tsx                        ← collapsible sidebar with suggestions
  GuideBanner.tsx                      ← onboarding banner with guide videos
  NotificationPanel.tsx                ← Chrome-download style notification panel

apps/web/lib/
  api.ts                               ← all API helper functions
  api/notifications.ts                 ← backend notification polling + mark-read calls
  notifications.tsx                    ← NotificationsProvider + useNotifications(), merges local and persisted notifications
```

⚠️ **Route ordering in app.ts**: `createUserProfileRoutes()` MUST be registered BEFORE `createProjectRoutes()` — the `projectRoutes` router has a global `router.use(authMiddleware)` that blocks `/v1/style-tags` (public route) if it comes first.

## Artifact Media Orchestrator Continuation Notes

Primary handoff: `docs/specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md`, especially Section 18.
Next-strategy roadmap: `docs/specs/MEDIA_STRATEGY_RESOLVER_PIPELINE_SPEC.md`.
Current-state certification: `docs/reports/ARTIFACT_MEDIA_IMPLEMENTATION_STATUS_2026-05-29.md`.

Current implemented baseline:

- Chat-preview and stream routes call `ResolveArtifactMedia` before snapshot save.
- Preview snapshots carry `metadata.mediaResolution` and active snapshots are blocked if unresolved `asset://media/*` remains.
- When a preview snapshot is created from `sourceMessageId`, the backend patches the source assistant message with `metadata.snapshotId` and `metadata.mediaResolution` for conversation-first parity.
- `media_resolution_traces` links media requests to assets and later snapshots.
- `project_assets.generationMetadata` now persists first-class lineage for generated media (`conversationId`, `parentSnapshotId`, `mediaKey`, `semanticQuery`, `resolutionRoute`, `fallbackUsed`) so runtime/UI and operators do not need to parse provider-specific payloads for core joins.
- `system_notifications` persists user/superadmin media fallback/failure and publish/export block events.
- Publish/export guardrails block unresolved placeholders before provider calls, storage writes, export record creation, or ZIP generation.
- Edit regeneration uses `POST /v1/projects/:projectId/media/:mediaKey/regenerate` when `data-media-key` exists and is primary-provider-only (`allowFallback: false`). Full artifact generation may still use configured fallback to complete the initial artifact.

When resuming work, check these likely gap areas first:

- Browser E2E for prompt -> media manifest -> resolved snapshot -> edit regenerate -> publish/export.
- Failure `MediaResolutionTrace` rows for provider exceptions.
- Dedicated resolvers for `image_generation`, `project_asset`, and `user_library` manifest strategies.
- Frontend media strategy selector for Auto Mix, Stock, AI Generate, and Project Assets, backed by strategy-specific JSON planner prompts.
- Admin notification dashboard/filter UI.
- Media inspector trace/media-key picker when the selected DOM node no longer has `data-media-key`.

---

## Implementation Boundaries

- **Architecture:** Clean Architecture — required flow `presentation → application → domain`, `infra → domain`
- **Contracts:** every HTTP input must be validated with a Zod schema in `packages/contracts/`
- **Isolation:** every mutable operation must pass through `authMiddleware` + `sandboxMiddleware`
- **Secrets:** no hardcoded secrets — use only `process.env.*` via `apps/api/src/config.ts`
- **Delivery evidence:** non-trivial changes identify the owning spec/rules, risk tier, observable
  acceptance and relevant verification in the existing PR path; do not create parallel trackers
- **Queue:** workers must never call HTTP routes directly — they use domain/application use-cases
- **LLM providers:** adding a new provider means adding a `default<Name>Catalog.ts`, updating `GetLlmCatalog`, `SeedLlmCatalog`, `index.ts`, `seed-llm.ts`, and `.env.example`. See `defaultOpenRouterCatalog.ts` as the example.
- **Gitflow:** every git operation must follow `docs/guides/GITFLOW_RELEASE_POLICY.md`; release versioning uses `RELEASE_VERSION`, not `package.json`.

## Do Not Do

- Do not bypass `authMiddleware` in protected routes
- Do not access MongoDB directly from routes (use repositories)
- Do not mix domain logic into infra adapters
- Do not create global state for tenant context
- Do not hardcode secrets in source code

## CRITICAL: Docker Stack Safety (read before any Docker command)

There are TWO compose stacks with DIFFERENT MongoDB storage:

- `docker-compose.yml` (dev) → bind mount `./data/mongodb` → separate empty database
- `docker-compose.deploy.yml` (deploy/test) → named volume `site-builder_mongodb_data` → real data

**Absolute rules:**

1. Before any `docker compose` command, verify which stack is active: `docker ps --format '{{.Names}}'`
2. To update env without touching MongoDB/Redis, ALWAYS use `--no-deps`:
   - Deploy stack: `docker compose -f docker-compose.deploy.yml up -d --no-deps api`
   - Dev stack: `docker compose up -d --no-deps api`
3. NEVER use `docker compose up -d api` without `--no-deps` — it recreates all dependencies.
4. NEVER mix the dev compose file with the deploy stack, or vice versa.
5. `npm run docker:test` / `docker:test:nocache` rebuild the deploy stack — DO NOT run them without explicit user confirmation.

## LLM Provider Config - Runtime Only, No Seed Required

With `LLM_CATALOG_SOURCE=env` (active by default), the provider/model catalog is read from env at runtime.
`seed-llm.ts` is not needed unless you explicitly switch to `LLM_CATALOG_SOURCE=mongo`.
To change token limits or API keys: edit `.env.docker` + run `docker compose -f docker-compose.deploy.yml up -d --no-deps api`.

---

## Patterns To Follow For New Modules

### New entity (for example, Job)

```text
domain/entities/Job.ts                    ← pure TypeScript interface
domain/repositories/JobRepository.ts     ← repository interface
infra/repositories/MongoJobRepository.ts ← MongoDB driver implementation
application/use-cases/CreateJob.ts       ← use case
presentation/http/routes/jobRoutes.ts    ← HTTP route
packages/contracts/src/job.ts            ← Zod schema
```

### New background work

There is no separate queue service: background work is a `BackgroundRun` of a new kind, carried by
the worker (`apps/api/src/worker.ts`) through the MongoDB queue (`docs/specs/BACKGROUND_RUNS.md`).

```text
application/background/<Kind>RunSteps.ts   ← the steps of the kind (one use case per step)
application/background/BackgroundRunStepsByKind.ts ← registers the kind
background/composeBackgroundRunSteps.ts    ← wires repositories and use cases
```

Steps must be resumable (a step can run again after a lease is lost), act only inside the run's
project (`run.userId`, `run.projectId`), honour the abort signal, and record failures with a code.

---

## Seed Requirements

The seed script (`npm run seed`) is for development stacks only and must remain idempotent: a
default owner user and a default project for that user. Never run it on a deploy stack.
