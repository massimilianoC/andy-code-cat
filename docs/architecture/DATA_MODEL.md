# Data model — MongoDB collections

The collections the API uses, grouped by area, with the repository that owns each one and the
document that specifies it. The schemas themselves live in the code (`apps/api/src/domain/` for the
entities, `apps/api/src/infra/repositories/` for storage, `packages/contracts/` for the API shapes):
this page is the map, not a second copy. A test (`dataModelDoc.test.ts`) fails when a repository
uses a collection that is not listed here.

Every tenant-owned document carries its owner (`userId` / `ownerUserId`) and, when it belongs to a
project, its `projectId`; repositories filter on both (double sandbox, `AGENTS.md`).

## Accounts and access

| Collection | Repository | Holds | Reference |
| --- | --- | --- | --- |
| `users` | `MongoUserRepository` | accounts, roles, verification, `tokenVersion` (revocation) | `docs/security/SECURITY_BASELINE.md` |
| `sessions` | `MongoSessionRepository` | refresh-token sessions | `docs/guides/AUTH_HARDENING.md` |
| `auth_tokens` | `MongoAuthTokenRepository` | single-use e-mail verification and password-reset tokens, sha256 only, bound to the address hash, one unused per account and purpose (`slot`), TTL on expiry | `docs/specs/SERVICE_PLANS_AND_PAYMENTS.md` §2 |
| `user_preferences` | `MongoUserPreferencesRepository` | per-user UI and model preferences; `preferredLanguage` (the interface language, saved by `lib/language.ts`) is absent until the user picks one | `docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md` §9.2 |
| `user_style_profiles` | `MongoUserStyleProfileRepository` | the user's style profile | `docs/specs/ONBOARDING_AND_STYLE_PROFILING_SPEC.md` |
| `user_templates` | `MongoUserTemplateRepository` | templates saved by a user | — |
| `service_api_keys` | `MongoServiceApiKeyRepository` | keys for platform service calls | `docs/specs/USER_SETTINGS_AND_API_KEYS_SPEC.md` |
| `admin_audit_logs` | `MongoAdminAuditLogRepository` | superadmin actions with reasons | `docs/specs/SUPER_ADMIN_SPEC.md` |
| `platform_config` | `MongoPlatformConfigRepository` | platform settings (sites origin, limits, prompt tasks) | `docs/specs/SUPER_ADMIN_SPEC.md` |

## Projects, versions and generation

| Collection | Repository | Holds | Reference |
| --- | --- | --- | --- |
| `projects` | `MongoProjectRepository`, `MongoKioskRepository`, `MongoAccountProjectRepository` | projects, preset, form and notification settings, cover. A kiosk is a project with `kind: "kiosk"` and its configuration in `kiosk` (slug shared with published sites, shelf, status). The account project (`kind: "account"`, one per user: `ownerUserId`, `name`, `createdAt`) is created on the Account Hub's first open; unique partial index `projects_account_owner_unique` on `ownerUserId` where `kind` is `account` (created at boot). `MongoProjectRepository` reads only projects without `kind` (its identity lookup also kiosks), `MongoKioskRepository` only kiosks, `MongoAccountProjectRepository` only account projects (`projectKinds.ts`) | `docs/specs/PROJECT_HUB_SPEC.md`, `docs/specs/KIOSK_MODE.md` §12.4, `docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md` §9.2 |
| `project_presets` | `MongoProjectPresetRepository` | the preset catalogue (seeded) | `docs/specs/PRESET_TYPED_SPECS.md`, `docs/runbooks/PRESET_RESEED.md` |
| `project_moodboards` | `MongoProjectMoodboardRepository` | per-project style and brief | `docs/specs/ONBOARDING_AND_STYLE_PROFILING_SPEC.md` |
| `conversations` | `MongoConversationRepository` | workspace chat and its messages | `docs/specs/ARTIFACT_LIFECYCLE_SPEC.md` |
| `preview_snapshots` | `MongoPreviewSnapshotRepository` | artifact versions, their lineage and profile | `docs/specs/ARTIFACT_LIFECYCLE_SPEC.md`, `docs/specs/ARTIFACT_SCANNER.md` |
| `project_version_counters` | `MongoPreviewSnapshotRepository` | one document per project: the last version number given (`seq`); every version gets the next one atomically (`versionNumber`), unique and never reused | `docs/specs/ARTIFACT_LIFECYCLE_SPEC.md` |
| `pipeline_runs` | `MongoPipelineRunRepository` | generation pipeline runs, model lock, canonical brief | `docs/specs/PROMPT_LAYER_SSOT_SPEC.md` |
| `work_sessions` | `MongoWorkSessionRepository` | work sessions that group model calls | `docs/specs/WORK_SESSION_TRACING_SPEC.md` |
| `vibe_intakes` | `MongoVibeIntakeRepository` | Vibe entries and their classification | `docs/specs/GUIDED_MODE_PREFILL_SPEC.md` |
| `zero_effort_form_proposals` | `MongoZeroEffortFormProposalRepository` | Zero Effort guided forms | `docs/specs/GUIDED_MODE_PREFILL_SPEC.md` |
| `background_runs` | `MongoBackgroundRunRepository` | the worker's queue: Vibe runs and workspace turns; a kiosk editor's run keeps `origin` (kiosk, editor) | `docs/specs/BACKGROUND_RUNS.md` |
| `worker_heartbeats` | `MongoWorkerHeartbeat` | one document: the background worker's last sign of life; the API refuses new runs while it is stale (90 s) | `docs/specs/BACKGROUND_RUNS.md` |
| `wysiwyg_edit_sessions` | `MongoWysiwygEditSessionRepository` | visual edit sessions | `docs/specs/WYSIWYG_EDIT_MODE_SPEC.md` |
| `llm_providers` | `MongoLlmCatalogRepository` | dispatchable providers and models | `docs/specs/SUPER_ADMIN_SPEC.md` |
| `llm_prompt_configs` | `MongoLlmPromptConfigRepository` | per-project prompt template overrides | `docs/specs/PROMPT_LAYER_SSOT_SPEC.md` |
| `didactic_artifact_knowledge` | `MongoDidacticArtifactKnowledgeRepository` | Didactic Mode analysis per version | `docs/specs/DIDACTIC_MODE_SPEC.md` |
| `didactic_qna` | `MongoDidacticQnaRepository` | Didactic Mode questions and answers | `docs/specs/DIDACTIC_MODE_SPEC.md` |

## Media

| Collection | Repository | Holds | Reference |
| --- | --- | --- | --- |
| `project_assets` | `MongoProjectAssetRepository` | uploaded, generated and referenced media; attachment enrichment | `docs/specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md`, `docs/specs/DATA_IMPORT_ENGINE.md` |
| `brand_assets` | `MongoBrandAssetRepository` | the user's reusable brand files | `docs/specs/GLOBAL_BRAND_IDENTITY_SPEC.md` |
| `media_resolution_traces` | `MongoMediaResolutionTraceRepository` | how each media placeholder was resolved | `docs/specs/ARTIFACT_MEDIA_ORCHESTRATOR_SPEC.md` |

## Publishing and export

| Collection | Repository | Holds | Reference |
| --- | --- | --- | --- |
| `site_deployments` | `MongoSiteDeploymentRepository` | published sites, slugs, status | `docs/specs/EXPORT_AND_PUBLISH_SPEC.md`, `docs/guides/PUBLISHED_SITE_ADDRESSES.md` |
| `publish_history` | `MongoPublishHistoryRepository` | publish and unpublish events | `docs/specs/EXPORT_AND_PUBLISH_SPEC.md` |
| `export_records` | `MongoExportRepository` | ZIP exports and their download tokens | `docs/specs/EXPORT_AND_PUBLISH_SPEC.md` |

## Project data (what published sites collect and read)

| Collection | Repository | Holds | Reference |
| --- | --- | --- | --- |
| `form_submissions` | `MongoFormSubmissionRepository` | form submissions stored for the owner | `docs/specs/FORMS_CAPTURE.md` |
| `leaderboard_scores` | `MongoLeaderboardRepository` | Arcade leaderboards; a guest score from a kiosk also keeps `source` (kiosk id, salted IP hash) | `docs/specs/ARCADE_SDK.md`, `docs/specs/KIOSK_MODE.md` |
| `kiosks` | none (read only by `scripts/migrate-kiosks-to-projects.ts`) | **legacy**: kiosks of the MVP, moved into `projects`; kept until the owner drops it | `docs/specs/KIOSK_MODE.md` §12.4 |
| `kiosk_editors` | `MongoKioskEditorRepository` | editors an owner granted, with monthly counts and usage | `docs/specs/KIOSK_MODE.md` |
| `project_state` | `MongoArcadeStateRepository` | Arcade saves per player | `docs/specs/ARCADE_SDK.md` |
| `project_capabilities` | `MongoRecordCollectionRepository` | record collection definitions | `docs/specs/PROJECT_DATA_STORE.md` |
| `project_records` | `MongoProjectRecordRepository` | records (products, events, news…) | `docs/specs/PROJECT_DATA_STORE.md` |
| `project_data_exports` | `MongoProjectDataExportLogRepository` | the export register of project data | `docs/specs/PROJECT_HUB_SPEC.md` |
| `email_outbox` | `MongoEmailOutboxRepository` | outgoing e-mail and its delivery log; `priorityRank` orders the queue under the daily cap | `docs/specs/PROJECT_HUB_SPEC.md` |
| `email_daily_sends` | `MongoEmailDailySendRepository` | messages handed to the transport per Europe/Rome day, by priority (daily cap; TTL 400 days) | `docs/specs/PROJECT_HUB_SPEC.md` §6.1 |
| `system_notifications` | `MongoSystemNotificationRepository` | in-app notifications | `docs/specs/PROJECT_HUB_SPEC.md` |
| `notification_throttles` | `MongoNotificationThrottleRepository` | one document per throttled notice (`_id` = key, `until`), taken atomically; TTL on `until`. Today the kiosk owner's "guests refused" notice, at most one per kiosk and reason per hour (C2) | `docs/specs/KIOSK_MODE.md` |

## Statistics, logs and cost

| Collection | Repository | Holds | Reference |
| --- | --- | --- | --- |
| `site_analytics_daily` | `MongoSiteVisitRepository` | anonymous daily visit totals per site | `docs/specs/PROJECT_HUB_SPEC.md` |
| `site_events_daily` | `MongoSiteEventRepository` | daily totals of pages, form outcomes, JavaScript errors | `docs/specs/ANDY_RUNTIME.md` |
| `prompt_execution_logs` | `MongoPromptExecutionLogRepository` | every model call, its prompt, reply and cost | `docs/specs/EXECUTION_LOG_SPEC.md` |
| `execution_logs` | `MongoExecutionLogRepository` | technical execution log (TTL) | `docs/specs/EXECUTION_LOG_SPEC.md` |
| `cost_transactions` | `MongoCostTransactionRepository` | the cost ledger per project; rows from C1 on add `rateCardVersion`, `creditsMicro` (int64) and `charge`; a kiosk guest's rows from C2 on carry `guestIpKey` (a day key of the guest's network: HMAC of the Rome day and the network under a key derived for kiosk guests, never the IP). Partial indexes `{userId: 1}` where `charge: true` and `{guestIpKey: 1, createdAt: -1}` where `guestIpKey` exists | `docs/specs/COST_TRANSACTION_LEDGER_SPEC.md` |
| `rate_card_versions` | `MongoRateCardRepository` | the versioned rate card, append-only (`version` unique; the active one is the highest already effective); replaces `PlatformConfig.costRates` | `docs/architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md` §9.2 |
| `account_spend_modes` | `MongoSpendModeRepository` | the spend mode of an account (`_id` = account id; no record = `unlimited`) | `docs/architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md` §9.4 |
| `credit_movements` | `MongoCreditMovementRepository` | append-only movements of service credit (`_id` = idempotency key, signed int64 micro-credits, kind, `expiresAt` recorded not enforced; a cancel or restore of a grant carries `cancelsMovementId` or `restoresMovementId`, `chainOf`, `chainStep`, `cancelScope`). Indexes `{accountId: 1, createdAt: -1}`, unique partial `{chainOf: 1, chainStep: 1}` (created at boot) | `docs/architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md` §9.5 |
| `credit_accounts` | `MongoCreditAccountStore` (`infra/billing/MongoCreditHoldStore.ts`) | **a cache, mutable by design** (C2): per prepaid account (`_id` = account id) `balanceMicro` (Σ movements − Σ charged rows, int64) and `reservedMicro` (open holds, int64), `updatedAt`. Created lazily from the ledger; moved by `$inc` where a movement or charged row is written and by one conditional pipeline `findOneAndUpdate` per hold; corrected only by the reconciler (audit `system_corrected_credit_cache`), never by a movement. Removed with the account | `docs/architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md` §10.1 |
| `credit_actions` | `MongoCreditActionStore` (`infra/billing/MongoCreditHoldStore.ts`) | **mutable by design** (C2): one paid user action of a prepaid account (`_id` = action id) with `holdMicro`, `chargedMicro`, `releasedMicro`, `status` open/closed/expired, `leaseUntil`; every write is conditional on `status: "open"`, so the process and the sweeper never both release a hold. Indexes `{status: 1, leaseUntil: 1}` partial on open, `{accountId: 1, status: 1}`, TTL 30 days on `closedAt` | `docs/architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md` §10.2 |
| `cost_monthly_statements` | `MongoCostMonthlyStatementRepository` | closed monthly cost statements per account (canonical JSON + sha256, never updated) | `docs/specs/MONTHLY_BILLING_SPEC.md` |
| `cost_attempt_markers` | `MongoUsageOutbox` | one marker per provider call in flight (`_id` = attempt id, `openedAt`, `deadlineAt`, ctx); deleted once the attempt's `cost_transactions` row is stored, and turned by the worker into an `interrupted`/`unknown` row when older than 60 minutes. Index `{openedAt: 1}` | `docs/specs/COST_TRANSACTION_LEDGER_SPEC.md` |
