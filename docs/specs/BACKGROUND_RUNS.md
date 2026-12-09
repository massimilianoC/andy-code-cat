# Background runs — spec

**Status: MVP delivered (phases 0–3) and workspace turns (§8); phase 4 (e-mail, Telegram) waits for the platform sender.** Written 2026-11-23 from the code on `develop` (release
2026.11.23.5); decisions in §6 taken by the product owner on 2026-11-23. Delivery state per phase
in §7.

---

## 1. The idea

A user starts a Vibe session, ticks **"Run in background"**, writes the prompt and clicks once.
From there the platform carries the whole flow on its own — classify, brief (auto-approved),
workspace launch, generation, snapshot, publish under a temporary slug — and **notifies the user
when the site is ready** (in-app, e-mail, Telegram). The user does not wait in front of the screen:
they can start other projects, run several background runs at once, or close the browser.

A background run must be:

- **detached** from the browser: closing the tab must not stop it;
- **re-attachable** by ID: the user opens the run's project and finds the same state the workspace
  would have produced;
- **isolated** per customer: a run works only in its owner's project context;
- **the same pipeline** as the interactive one (Rule Zero): a background run is the interactive
  flow with the clicks taken out, never a second implementation.

---

## 2. What the flow is today

Every step is driven by the browser. Measured in the code:

| # | Step | Endpoint | Driven by | Survives a closed tab? |
|---|---|---|---|---|
| 1 | Intent classification | `POST /v1/vibecore/classify` (`VibeClassify`) | `VibeCoreEntry.tsx` | the call yes; the flow no |
| 2 | Brief prefill | `POST /v1/vibecore/prefill` (`VibePrefill`) | `VibeCoreEntry.tsx` | idem |
| 3 | User reviews and confirms the brief form | — | **the user** | — |
| 4 | Workspace launch: conversation, moodboard, `PipelineRun` with model lock and canonical brief | `POST /v1/projects/:id/pipeline/launch-workspace` (`LaunchWorkspacePipeline`) | browser | yes |
| 5 | Prompt optimisation | `POST /v1/projects/:id/llm/optimize-prompt[/stream]` | workspace auto-send | **no** |
| 6 | **Artifact generation** | `POST /v1/projects/:id/llm/chat-preview/stream` | workspace auto-send | **no** — `res.on("close")` aborts the provider fetch (`llmRoutes.ts`, ~L1192) |
| 7 | Preview snapshot + activation | `POST /v1/projects/:id/preview-snapshots`, `…/activate` | workspace | only if the browser gets there |
| 8 | Publish (optional slug) | `POST /v1/projects/:id/publish` (`PublishProject`) | **the user** | yes |
| 9 | Notification | `system_notifications` (in-app only) | — | — |

So the only steps a server can already run without a browser are 1, 2, 4 and 8. Generation (6) and
the snapshot (7) live in the route handler and in the client respectively — that is the real work.

### What already exists and is reused

| Piece | Gives a background run |
|---|---|
| `PipelineRun` (`modelLock`, `canonicalBrief`) | the frozen model and brief a run must not drift from |
| `WorkSession` | one intent = one session, so a run is traceable end to end |
| `prompt_execution_logs` journal (pending before dispatch, idempotency key) | every LLM call recorded and replay-safe |
| Interrupted-run recovery (`INTERRUPTED_RUN_RECOVERY.md`) | partial output and reasoning kept when a call dies — the resume point for a restarted worker |
| `boundedPool.ts` | bounded concurrency with per-task ceilings |
| Unique slug index `customSlug_unique_active` (2026.11.23.4) | an atomic temporary-slug reservation |
| `PublishProject`, `system_notifications` | publish and in-app notice, already server-side |

### What does not exist

- **No queue and no worker.** Redis/BullMQ was removed ("until BullMQ workers are implemented");
  `boundedPool` runs inside the request.
- **Generation is not a use case.** `chat-preview` is ~800 lines in `llmRoutes.ts`, bound to the HTTP
  response.
- **Snapshot creation is client-side.**
- **No e-mail** (no SMTP/provider configured) and **no Telegram** channel in this product.

---

## 3. Design

### 3.1 Phase 0 — one generation path (prerequisite, valuable on its own)

Extract the generation core of `chat-preview[/stream]` into an application use case
(`GenerateArtifact`) that takes the run context and an output sink:

- the interactive route becomes a thin adapter: SSE sink, abort on client close (unchanged behaviour);
- the background worker uses the same use case with a persistence sink and **no** client-close abort
  (its own ceiling instead).

Move snapshot creation and activation to the server as part of the same use case (the client keeps
calling it in interactive mode, so the two paths cannot diverge).

This is the Rule Zero requirement: a background run that re-implemented generation would be a second
pipeline nobody can tell apart from the first. It is also the riskiest part (prompt composition, media
manifest, cost ledger, journal, recovery all pass through it) and must ship behind the existing
golden-snapshot and e2e tests before anything else is built on it.

### 3.2 The `BackgroundRun` aggregate

One document per run, owned by `(userId, projectId)`, linked to `workSessionId` and `pipelineRunId`.

```
queued ─▶ reading_links ─▶ classifying ─▶ briefing ─▶ launching ─▶ generating ─▶ snapshotting ─▶ publishing ─▶ done
   │             │               │            │            │             │              │              │
   └─────────────┴───────────────┴────────────┴────────────┴─────────────┴──────────────┴──────────────┴─▶ failed | cancelled
```

**Reading the links (2026-12-08, STYLE_FROM_URL.md §8).** The first step reads the http(s) links of
the prompt (at most 4) as style references through `ReadProjectWebReferences` and stores each reading
on the project's `url_reference` asset; the brief and every generation render it from there. Without
links it completes at once and stores nothing. A link that cannot be read never fails the run: its
status and reason go to `outputs.webReferences` (shown on the run's notification) and the brief says
the reference was not available. No model is called in this step.

Each transition is written before the step starts and after it ends (same rule as the journal: a
record written only on success cannot explain a run that never came back). Each step stores its
output reference (classification, brief draft, pipelineRunId, snapshotId, deploymentId), so a
restarted worker resumes at the first step without one.

**Publishing held for the owner (D3b, 2026-12-01).** When the generated site reads data
collections the owner has not approved (`DATA_COLLECTIONS_NOT_APPROVED`), or would retype a stored
field (`DATA_SCHEMA_CONFLICT`), the `publishing` step completes without publishing and stores
`outputs.publishHeld = { code, snapshotId, collections }`; the run is `done`, without `site`. The
generation succeeded and is kept; nothing is published, created or imported. The DTO carries
`publishHeld`; the notice says "Approva i dati per pubblicare" with `approveDataPath`, the Workspace
deep link `?approveData=<snapshotId>` that opens the approval dialog (`GET …/data/collections/pending`),
whose approval publishes. The notification manager shows the run as ready, waiting for data
approval, never as an error. Any other publish error still fails the run.

### 3.3 Queue and worker

- **Queue in MongoDB**, no new infrastructure at our volume: the worker claims a run with an atomic
  `findOneAndUpdate({ status: "queued" | lease expired }, { $set: { lease, workerId } })`, renews the
  lease with a heartbeat, and releases it on each transition. An expired lease (crashed or restarted
  worker) makes the run claimable again; the step resumes from the stored outputs and the journal's
  idempotency key prevents a double LLM call.
- **A separate `worker` container**, same image as the API, different command: long runs never compete
  with API requests, and the API can be redeployed without killing work in flight (and vice versa).
- **Concurrency limits**: per user (e.g. 2 runs at once), global pool (e.g. 4), per provider rate.
- **Cancel**: the user can cancel; the worker checks the flag between steps and aborts the provider
  call in flight.

**Readiness at start (2026-12-04).** A run is refused at once, with the reason, instead of queued
for nobody: the worker writes a heartbeat to `worker_heartbeats` every 10 s, and the API answers
`503 BACKGROUND_WORKER_OFFLINE` when it is older than 90 s; it answers `503
LLM_PROVIDER_API_KEY_MISSING` when the provider the generation would use (same cascade as the
generation) has no key. Runs already queued while no worker beats carry `waitingForWorker: true`,
and the notification says so instead of "parte tra pochi secondi".

### 3.4 Brief auto-approval and the temporary slug

- The prefill draft is accepted as-is and stored on the run; the user can edit it later and regenerate
  from the workspace.
- The temporary slug is generated (`{brand}-{4 chars}`) and reserved through the unique slug index
  (retry on 409). Publish uses the normal `PublishProject`.
- Proposed: background publishes carry `noindex` and are marked "draft" until the user confirms the
  final slug — path-mode sites are public as soon as they are published.

### 3.5 API and UI

- `POST /v1/background-runs` (authenticated, sandboxed on the project) — start;
  `GET /v1/background-runs` (mine), `GET /v1/background-runs/:id`, `POST /v1/background-runs/:id/cancel`.
- Vibe: a "Run in background" toggle next to the prompt; the click creates the project and the run and
  returns at once.
- A "My runs" panel (state, step, elapsed, cost so far, link to the site) and a badge in the header;
  "Open in workspace" re-attaches to the project the run produced.

### 3.6 Notifications

| Channel | Exists | Needs |
|---|---|---|
| In-app (`system_notifications`) | yes | a notice type for "run done / failed" |
| E-mail | no | a transactional provider (SMTP or API), per-user opt-in, templates IT/EN |
| Telegram | no | a bot, an account-linking flow (one-time code sent to the bot), per-user opt-in |

The notification contains the site link and a link to the run; never the brief or any content.

---

## 4. Security model

**An ID is not a credential.** Re-attaching to a run always requires the logged-in owner:
`GET /v1/background-runs/:id` filters by `userId` from the token, exactly like `sandboxMiddleware`
does for projects. Knowing an ID gives nothing.

**The worker holds no user token.** Authority is established once, when the run is created by an
authenticated, sandbox-checked request. The worker then acts as a **run principal**
`(userId, projectId, runId)`:

- every repository read and write is scoped by those three values — the worker gets scoped repositories,
  not the raw ones;
- before every step it re-checks: user not blocked, project still owned by the user, run not cancelled,
  plan limits (monthly tokens, published sites) not exceeded;
- the LLM context is built only from that project's data (brief, moodboard, assets, brand documents of
  that owner), through the same builders as the interactive path.

**Isolation level.** Logical, per document and per scoped repository — not OS-level. That is adequate
here because the worker never executes model output: generated HTML/JS is stored and served only on the
sites origin (see `PUBLISHED_SITE_ADDRESSES.md`), never run server-side.

**Cost.** A run nobody watches spends money: a per-run cost ceiling (checked against the journal after
each call), the per-user concurrency limit, and the ledger entries attributed to the run.

**Abuse.** Background runs make it cheap to publish many sites: the per-user limits and the existing
`maxPublishedSites` apply; draft/noindex publishing (3.4) limits exposure until the user confirms.

---

## 5. Effort

| Phase | Content | Days |
|---|---|---|
| 0 | `GenerateArtifact` use case (from `llmRoutes`), server-side snapshot, both paths on it, tests | 4–6 |
| 1 | `BackgroundRun` aggregate, Mongo queue with leases, `worker` container, resume, cancel | 3–4 |
| 2 | Orchestrator (steps 1–8), brief auto-approval, temporary slug, draft publish | 2–3 |
| 3 | API + UI (toggle, "My runs", re-attach) | 2–3 |
| 4 | Notifications: in-app 1, e-mail 1–2, Telegram 2 | 1–5 |
| — | e2e on the whole chain, security tests (cross-user access, blocked user, cancelled run) | 2–3 |

**MVP** (phases 0–3, in-app notice, publish confirmed by the user): about **8–10 days**.
**Complete** (all phases, e-mail and Telegram, draft publish): about **15–20 days**.

---

## 6. Decisions (product owner, 2026-11-23)

These replace the open questions of the first draft.

1. **Auto-publish, without a custom slug.** A background run auto-approves the Zero Effort brief and
   publishes on its own at the site's permanent address `/p/{publishId}/` (shown as `publicUrl`,
   `resolvePublicSiteUrl`). No temporary slug is reserved. The completion notification carries the
   public link **and a proposed slug** derived from the project/brief, validated with
   `classifySlugFormat`/`isPublicSiteSlug` and checked free with `isCustomSlugTaken`; the user accepts
   it with one click, which calls the existing `PATCH /v1/projects/:projectId/publish/slug`. Nothing
   is reserved until the user accepts (so §3.4's temporary-slug reservation is not built).
2. **No draft/noindex** handling in the MVP.
3. **Limits:** at most **2 concurrent runs per user**, a **global pool of 2**, and a **per-run cost
   ceiling** read from configuration (`BACKGROUND_RUN_MAX_COST_EUR`, conservative default, see
   `.env.example`) checked against the journal after each LLM call.
4. **Notifications: in-app only** (`system_notifications`). No e-mail, no Telegram in this release.
5. **Queue in MongoDB** (atomic `findOneAndUpdate` claim with lease and heartbeat). No Redis.

Added by the product owner on 2026-11-24, after the first live run:

6. **Auto is the default** in the home Vibe chat; switched off it reads **Review** (the guided flow,
   brief confirmed by the user). The choice is remembered per browser.
7. **At the per-user limit, auto-mode waits**: "Crea con AI" is disabled while the user has
   `maxPerUser` runs in flight and unlocks as soon as one finishes; Review stays available.
8. **The limits are a superadmin setting** (Admin → Config → Background runs: runs per user,
   parallel runs, cost ceiling per run), stored in `PlatformConfig.backgroundRuns` and read at every
   use by the start route, the worker pool and the engine. The `BACKGROUND_RUN_*` environment values
   are only the defaults until the setting is saved; the config answer names which applies
   (`source: "config" | "environment"`).

---

## 7. Delivery

| Phase | State | Notes |
|---|---|---|
| 0 | ✅ built | `GenerateArtifact` (application) is the one generation engine; `/llm/chat-preview` and `/stream` are transport adapters (SSE, abort on `res.on("close")`). The turn is persisted server-side: assistant message via `AddMessage`, version via `CommitArtifactVersion` → `CreatePreviewSnapshot` (AL-047). The workspace declares its base (`artifactBase`) and reads `result.persisted`. Characterisation suites: `llmChatPreview.characterization.e2e.test.ts`, `previewSnapshotCommit.e2e.test.ts`, `llmGenerateTurnPersistence.e2e.test.ts`; golden prompt-preview snapshot unchanged |
| 1 | ✅ built | `BackgroundRun` (domain, state machine `stepToRun`/`statusAfter`/`canTransition`), `MongoBackgroundRunRepository` (`background_runs`: atomic claim with lease, heartbeat renewal, release with `notBefore`, every write conditional on holding the lease and on the expected status), `BackgroundRunEngine` (guard → started → execute → cost → completed+next in one write; cost ceiling; cancel/shutdown/lease-lost/deferred endings), `BackgroundRunWorker` (pool, heartbeat that turns a cancel flag or a lost lease into an abort, graceful shutdown that gives leases back), `src/worker.ts` (separate container, same image). Tests: `BackgroundRunQueue.integration.test.ts`, `BackgroundRun.test.ts` |
| 2 | ✅ built | `VibeBackgroundRunSteps` (application) runs each step through what the interactive flow calls: `VibeClassifyStage` (+ the classified preset via `ManageProject`, as the home applies it), `VibePrefillStage` → `guidedIntakeFromDraft` (contracts; the same mapping the launch page fills its form with) → `launchWorkspacePipelineSchema` with `optimizationPolicy: "skip"`, `WorkspaceLaunchStage`, the workspace auto-send (`AddMessage` of the run's canonical brief + `GenerateArtifact`, stream transport, model lock, `CHAT_TURN_DEFAULTS`, idempotency key `bgrun-<runId>-generate`), the version `GenerateArtifact` committed and activated (verified against `preview_snapshots`), `PublishProject`. One composition for API and worker: `composeVibeEntryStages.ts`, `composeGenerationEngine.ts`. Run principal: `guard` re-checks owner (exists, not blocked) and project ownership before every step; every read is scoped by `(userId, projectId)`. Resume: launch reuses a PipelineRun already on the run's project; generation reuses a persisted turn, defers while the journal row is pending, refuses a succeeded-but-unsaved turn; publish reuses a live deployment of the same version. A draft too thin to launch fails as `BACKGROUND_RUN_BRIEF_INCOMPLETE`, a skipped prefill as `BACKGROUND_RUN_BRIEF_UNAVAILABLE` — never invented. Slug proposal: `slugCandidateFrom(project name)` checked with `classifySlugFormat`/`isPublicSiteSlug`/`isCustomSlugTaken`, nothing reserved. Notice: `background_run_done` / `background_run_failed` in `system_notifications` with `workspacePath`, `publicUrl`, `proposedSlug`. Live progress: the worker writes the streamed size (`progress.generatedChars`) every 2 s. Estimate: `EstimateBackgroundRunDuration` — per-step medians of completed runs (≥3), else of the journal (`vibe_intent_classify`, `vibe_intent_prefill`, `chat`/`generate`), else a named default; cached 10 min. Not covered: plan limits (`maxMonthlyTokensK`, `maxPublishedSites`) are not enforced by any path today, background or interactive; the cost ceiling counts succeeded journal rows only |
| 3 | ✅ built | API: `POST/GET /v1/background-runs`, `GET /v1/background-runs/:id`, `POST /v1/background-runs/:id/cancel` (`backgroundRunRoutes.ts`), per-user limit 429 `BACKGROUND_RUN_LIMIT_REACHED`. Web: **Auto** toggle in the home Vibe chat (`VibeCoreEntry`, remembered per browser, off until switched on; attachments not supported in auto-mode yet, refused with a message) — the click queues the run and returns. The notification manager (`lib/notifications.tsx`) polls the runs (4 s while one is in flight, 30 s otherwise) and shows each as one entry (`BackgroundRunNotification.tsx`): step n/6 with its name, a progress bar and the estimated time to go (`computeBackgroundRunProgress`, labelled as an estimate), cancel; once done, **Apri nel Workspace** (`/workspace/{projectId}?conv=…`, same window) and **Apri il sito** (new window), the proposed address with one-click adoption (`PATCH …/publish/slug`); once failed, the reason by code and **Completa il brief** (`/launch/{projectId}`) or the Workspace. The persistent `background_run_*` notice is merged into the same entry and marked read when dismissed. The home reloads its project list on `andy:projects-changed`, fired when a run is started, renamed or finishes — no page refresh. The launch page fills its form through `guidedIntakeFromDraft`, the same mapping the worker launches |
| 3.1 | ✅ built | Decisions 6–8: Auto default / Review, "Crea con AI" disabled at the limit (`GET /v1/background-runs` returns `limits: { maxPerUser, active }`), limits in `PlatformConfig.backgroundRuns` via `resolveBackgroundRunLimits` (start route, `BackgroundRunWorker` pool per claim pass, `BackgroundRunEngine` ceiling per run), superadmin card "Background runs". First live run in production (2026-11-24, release 2026.11.24.3): done in 2 min 52 s — classify 7 s, brief 36 s, launch 4 s, generation 124 s (21.8k completion tokens), version and publish < 1 s — €0.093 |

---

## 8. Workspace turns in the background (2026-11-30)

**Owner decision (2026-11-30):** a chat turn in an existing project must survive leaving the page.
The workspace shows a progress state and the latest generated text, refreshed every 2 s; the
in-app notification says when the answer is ready.

- **Kind.** A run is `vibe` (a new project, the six steps above) or `turn` (one chat turn on a
  project and conversation that exist): steps `generating → snapshotting`, no publish
  (`backgroundRunStepsOf`, `stepToRun/statusAfter/canTransition(…, kind)`). Runs stored before
  kinds existed are `vibe`.
- **One engine, one transport for the workspace.** `POST /v1/projects/:projectId/background-runs/turn`
  takes `{ request, userMessageId }`: `request` is the chat-preview request (same schema, strict,
  without `idempotencyKey`, which is the run's `bgturn-<runId>`). The worker
  (`WorkspaceTurnRunSteps`) runs `GenerateArtifact` with it — the engine the interactive route
  uses — and keeps the result (`background_run_results`, JSON text, TTL 24 h, removed with the
  project or account). The workspace follows the run (`lib/workspace/backgroundTurn.ts`), shows
  `progress.previewText` (last 1,200 characters of the stream) and, when done, reads
  `GET /v1/background-runs/:id/result` and applies it with its existing post-processing. The
  chat-preview routes stay for API clients; the workspace no longer calls them.
- **One turn per conversation** (`409 BACKGROUND_RUN_TURN_IN_FLIGHT`). Re-attach:
  `GET /v1/projects/:projectId/background-runs/turn?conversationId=` — a workspace opened while a
  turn runs follows it and reloads the conversation and the versions when it ends.
- **Claim order:** turns before new-project runs (someone is waiting in the page). The per-user
  limit counts new-project runs only. Cost of a turn = its own journal row.
- **Failure** is written in the conversation by the worker (role `error`), so the user finds it
  whether or not the page was open; cancel = the Stop button, which cancels the run.
- **Refused version (2026-12-10).** When the commit refuses the version the turn generated
  (`persisted.snapshotError`: invalid JavaScript, sandbox, stale base…), the run fails with the
  refusal's code and its normalized user message, and `error.details.versionRefused = true`
  (`isBackgroundTurnVersionRefused`); never the refusal's internal details. The answer stays in the
  conversation and the result is kept, so an open workspace applies it as any turn (answer in the
  chat, refusal notified, stale base re-read); the notice is titled "Nuova versione non salvata". A
  turn that answered without a site (no version, no refusal) is still a valid, done turn.
- **Not carried:** media-resolution progress events (the version arrives with its media resolved).
- **Next (E1):** e-mail notification of a finished run, per-user opt-in in the profile, once the
  platform sender exists.

## 9. Auto-mode with attachments (2026-12-01)

Auto-mode used to refuse files ("In auto-mode gli allegati non sono ancora supportati"): the run
created its own project on the server, so files had nowhere to go before it existed. Now:

- The home creates the project, uploads the files to it (their analysis starts at once, in the
  attachment enrichment pipeline) and starts the run with `projectId` and `attachmentAssetIds`
  (≤ 10). The route checks the project belongs to the caller and every asset is in it
  (`404 PROJECT_NOT_FOUND`, `400 ATTACHMENT_NOT_FOUND`); ids without a project are refused. A
  project made for a run that did not start is deleted by the home.
- `classifying` names the files to the classifier; `briefing` waits (≤ 120 s, polling every 2 s,
  interruptible) until each file has its extracted context — the rule the prefill enforces
  (`assetHasResolvedContext`, else `ATTACHMENT_CONTEXT_NOT_READY`) — or its analysis ended without
  one (failed, skipped). Only files with context are named to the prefill, so one file that cannot
  be analysed never blocks the brief (it is logged); Layer D carries their content as in the
  guided flow.
