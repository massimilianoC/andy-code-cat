# AGENTS.md - Project Operating Contract

This file defines mandatory implementation rules for all coding agents working in this repository.

## Mission

Build and evolve a dockerized multi-service platform based on:

- Node.js
- Express API
- Next.js web app
- MongoDB (and optional MinIO object storage)

Architecture goals:

- Clean Architecture
- single responsibility
- clean code
- modern and proven design patterns
- single source of truth for contracts and docs

## Rule Zero — One Path, Always

**This project exists to make one thing knowable: exactly what is sent to the LLM to produce a
given result.** Everything else is secondary. A change that improves performance, safety, or
rollback while making the executed path harder to identify is a regression, no matter what it
optimizes.

Therefore:

1. **There is exactly one execution path for a given user action.** No feature flag, environment
   variable, build argument, or config value may select between two implementations of the same
   behaviour. If a second implementation exists, one of them is dead code and must be deleted in
   the same change.
2. **Do not add a flag to protect a deployment.** This system is alpha; a broken alpha is
   recoverable, an unknowable pipeline is not. The correct protections are tests, a revert, and a
   redeploy — not a parallel path that nobody exercises.
3. **"Behind a flag, default off" is not a safe way to ship.** It guarantees the code under
   development is not the code being run, which is strictly worse than not shipping it.
4. **Migration means replacing, not coexisting.** When a new path lands, the old one is removed in
   the same change. A deprecation that leaves both live is not a deprecation.
5. **Every stage of the prompt pipeline must be traceable after the fact**, from a stored record or
   a sequential log, without re-running anything. If you cannot reconstruct which layers were
   composed, which model was chosen and why, and what text reached the provider, the change is not
   finished.
6. **Never fail silently.** A fallback that returns a plausible result without recording that it
   fell back is forbidden. Log the reason, the provider's answer, and surface it to the caller.

### Why this rule is written this way

It was violated repeatedly by agent-driven development, always with a defensible-sounding local
reason: protecting production, keeping a rollback lever, staging a cutover. The cumulative result
was several hidden pipelines where nobody could say which one produced a given output.

The concrete case that produced this rule: `NEXT_PUBLIC_PIPELINE_RUN_UI` selected between a legacy
launch and the server-owned pipeline. Because Next inlines `NEXT_PUBLIC_*` at build time while
compose resolved the value from `env_file` (runtime only), the shipped bundle had the flag off
while the running container reported it on. For a full day, UI testing exercised the legacy path
and API testing exercised the strict one, and the code being developed was not the code being
used. The flag intended to protect the deploy is what made the system unknowable.

**Treat this rule as absolute. Do not weigh it against convenience, risk appetite, or delivery
pressure, and do not ask for an exception — there isn't one.**

## Rule Zero's corollary — the artifact lifecycle is architecture

The artifact system is the product; everything else exists to produce and refine artifacts. Its
rules are binding and written down in **`docs/specs/ARTIFACT_LIFECYCLE_SPEC.md`** (`AL-NNN`).

Read it before changing anything that creates, activates, publishes, exports or deletes a version.
In particular, AL-031: introducing a new save path, a new precedence between existing paths, or a
new way of persisting or activating an artifact is an architectural change. It may not be made as
an incidental part of another task — it has to be proposed and argued first, stating which rule it
alters and what value it delivers that the current design does not. "Simpler" and "faster" are not
values.

When the code and that document disagree, the document wins: restore the documented behaviour
rather than codifying whatever the code happens to do (AL-034).

## Rule Zero's corollary — a source of truth is verified, not trusted

Rule Zero says there is one path. This says there is one *authority*, and that consulting it is
not optional on any path.

1. **If something is the source of truth for a decision, every path that makes that decision
   verifies against it.** Not "reads it when convenient" — verifies. One path that accepts a
   caller-supplied value instead is enough to make the authority advisory, and an advisory source
   of truth is not one.
2. **A value that arrives in a request is a request, not an authority.** Ids, hashes, model names,
   version pointers: the server resolves them against the store before acting on them. "The UI
   only sends valid values" describes the UI, not the system — a cached bundle, a script, or a
   second client are all normal, and none of them are attacks.
3. **A gap in enforcement is a defect, not a backlog item.** It may not be recorded as "open" and
   left behind while other work continues. Either close it in the same change, or stop and report
   it as blocking. Writing it down accurately is not the same as handling it.
4. **Refuse, do not substitute.** When a supplied value does not resolve, answer with a distinct
   error code the client can act on, and re-synchronise. Silently falling back to something valid
   produces a result nobody asked for and a record that misattributes it — this is Rule Zero's
   "never fail silently" applied to identity rather than to output.

Current authorities, and what they are authoritative for:

| Source of truth | Authoritative for | Verified by |
|---|---|---|
| `llm_providers` (Mongo) | which provider/model may be dispatched to | `resolveComposerCascade`; refusal code `MODEL_NOT_AVAILABLE` |
| `preview_snapshots` (Mongo) | which artifact version an edit may be based on | `CreatePreviewSnapshot`; refusal code `ARTIFACT_BASE_STALE` |
| `packages/contracts` | the shape of every request and stored record | zod, at the HTTP boundary |
| `PipelineRun.modelLock` | the model a run's first generation uses | `ResolvePipelineModelLock` |
| `PipelineRun.canonicalBrief` | the text a run certifies | `contentHash` |

### Why this rule is written this way

`ResolvePromptExecution` carried a branch that returned the caller's model id verbatim for any
openai-compatible provider — the comment said "trust the requested id directly". Every other
resolution path in the codebase filtered on `isActive`; this one opted out. The effect was that an
operator switching a model off governed what the interface offered but not what the API accepted,
so the catalog was authoritative by convention and not by construction.

It was found, written up as a known gap, and left for later — which is the failure this rule
exists to prevent. The gap was a dozen lines wide and had no test; describing it accurately did
not make it any less of a hole.

## Non-Negotiable Rules

1. Never bypass security middleware in protected routes.
2. Never access MongoDB directly from presentation routes.
3. Never mix domain logic inside infrastructure adapters.
4. Never introduce project logic without user + project sandbox checks.
5. Never hardcode secrets in code.
6. Never break workspace contract paths without updating docs index.
7. Never introduce a second execution path for an existing behaviour — see Rule Zero.
8. Never act on a caller-supplied id, hash or name without resolving it against its source of
   truth — see Rule Zero's second corollary. Leaving such a check "for later" is not allowed.

## Source Of Truth

- API validation contracts: packages/contracts
- Dispatchable providers and models: the `llm_providers` collection — discovery reports what a
  provider offers, it does not decide what this platform may spend money on
- Artifact versions and their lineage: the `preview_snapshots` collection
- Runtime topology: docker-compose.yml
- Environment contract: .env.example and apps/api/src/config.ts
- Documentation index: docs/INDEX.md

Each entry above is authoritative, which per Rule Zero's second corollary means every path that
depends on it verifies against it. Adding a row here without adding the verification adds a claim,
not an authority.
- Agent navigation docs: docs/agents/CODE_AGENT_INDEX.md
- Artifact lifecycle (binding, AL-NNN): docs/specs/ARTIFACT_LIFECYCLE_SPEC.md
- Prompting pipeline guardrails: docs/agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md

When conflicts exist, apply this priority:

1. AGENTS.md
2. docs/INDEX.md and docs/agents/CODE_AGENT_INDEX.md
3. technical specs under docs/specs/ (especially ARTIFACT_LIFECYCLE_SPEC.md, ANDY_RUNTIME.md and
   BACKGROUND_RUNS.md) and the collection map docs/architecture/DATA_MODEL.md

Superseded documents are not kept in the repository: they are removed and live in the git history
only. A mention marked "(retired)" names such a document; it never decides anything.

## Documentation Layout Rules

The repository root should remain contributor-friendly and minimal.
Keep long-form documentation, architecture notes, specifications, and runbooks under `docs/`.
Only repository entry points should stay at the root, such as:

- AGENTS.md
- CLAUDE.md
- README.md
- CONTRIBUTING.md
- LICENSE
- Docker and package manifests

If you add or move documentation, update `docs/INDEX.md` in the same change.

## Required Architecture

### API Layering

apps/api/src is organized as:

- domain
  - entities
  - repositories (interfaces)
- application
  - use-cases
- infra
  - db adapters
  - repository implementations
  - security adapters
- presentation
  - http routes
  - middlewares

### Dependency Direction

Allowed direction only:

- presentation -> application -> domain
- infra -> domain

Forbidden:

- domain -> infra
- domain -> presentation
- application -> presentation

## Tenant Isolation Model (Double Sandbox)

Every user-facing mutable operation must enforce:

1. User sandbox:
   - resolve user identity from JWT subject.
2. Project sandbox:
   - resolve project from x-project-id.
   - verify ownership binding project.ownerUserId == jwt.sub.

If either check fails, deny access.

## Authentication Baseline

- JWT access token for API calls.
- JWT refresh token for session continuity.
- refresh token stored as hash only.
- registration + login routes are mandatory.
- email verification architecture is mandatory; bootstrap may bypass via env flag.

## Docker Baseline

The project must run from one docker-compose.yml with:

- web
- api
- mongodb
- workspace
- minio (optional, compose profile `minio`)

Mandatory networking rules:

- internal service communication on compose network.
- host mongo port mapped to non-default 27018 to avoid conflicts, bound to `127.0.0.1` only.
- every host port except nginx's is bound to `127.0.0.1`. Docker bypasses host firewalls, so a
  port published on `0.0.0.0` is reachable from the network whatever ufw says. MongoDB has no
  authentication in these stacks: never publish it on a public interface.

Runtime: Node.js base images must be a supported, patched release (>= 22.23.4, no EOL Node 20). See `docs/security/NODE22_RUNTIME_UPGRADE.md`.

## CRITICAL: Two Docker Compose Stacks — Never Mix

This project has TWO compose files with DIFFERENT MongoDB storage strategies:

| File | MongoDB volume | Usage |
|---|---|---|
| `docker-compose.yml` | bind mount `./data/mongodb` | dev stack |
| `docker-compose.deploy.yml` | named volume `andy-code-cat_mongodb_data` | production/test stack |

**Data in the named Docker volume `andy-code-cat_mongodb_data` is separate from the dev bind mount.**
**The dev bind mount `./data/mongodb` is a DIFFERENT database — do not mix them.**

Non-negotiable rules for agents:

1. NEVER run `docker compose up` (dev file) to apply env changes when the running stack is deploy.
2. To update env vars on the DEPLOY stack without touching MongoDB:

   ```
   docker compose -f docker-compose.deploy.yml up -d --no-deps api
   ```

3. To update env vars on the DEV stack without touching MongoDB:

   ```
   docker compose up -d --no-deps api
   ```

4. ALWAYS use `--no-deps` when targeting a single service. Without it, Docker recreates all dependency containers.
5. Before running ANY `docker compose` command, verify which stack is currently running:

   ```
   docker ps --format '{{.Names}}'
   ```

6. NEVER run `docker compose down` during a live session without explicit user confirmation.

## Resource Discipline

This runs on the owner's machine and the owner's provider accounts. Both are finite, and an agent
that treats them as free will exhaust them long before it notices.

### Builds

1. **One build per image at a time.** Before starting a build, check that no build of the same
   target is already running:

   ```
   docker ps --format '{{.Names}}'                 # what is up
   ```
   ```powershell
   Get-CimInstance Win32_Process -Filter "Name='docker.exe'" |
     Select-Object ProcessId, CommandLine          # what is building
   ```

   Two concurrent builds of the same image do not go faster. They contend for the same layer
   cache and the same CPU, and the loser's output is thrown away.

2. **Never launch a rebuild "to be safe" while one is in flight.** If you are unsure whether a
   build is progressing, look at the process and the image timestamp before concluding it is
   stuck. A Next build that prints nothing for six minutes is normal; buffered output is not
   evidence of a hang.

3. **`--no-cache` requires a stated reason.** It rebuilds every layer from scratch, costs minutes
   and gigabytes, and is justified only by a diagnosed cache problem — not by uncertainty about
   whether a change was picked up. To check that, compare the image timestamp with the edit.

4. **Verify that a stopped build actually stopped.** Stopping a background task kills the wrapper
   shell; the `docker` CLI child can survive it and keep the build running. Confirm no orphan
   remains before starting anything else.

5. **Do not poll.** Background work reports when it finishes. Waking up every few seconds to ask
   burns turns and tells you nothing the notification will not.

### Providers and paid APIs

6. **Live model calls spend the owner's money.** Only models listed in
   `tests/config/authorized-test-models.json` may be called without asking, and the run's cost is
   reported afterwards. Model quality is never a reason to reach outside that list.

7. **Discovery is a network call per provider.** Force-refreshing the catalog belongs at startup
   and on an explicit operator refresh — never in a loop, and never on a read path.

8. **Prefer one batched request to many small ones**, for providers and for the local API alike.
   A single decision that arrives as two hundred requests can half-fail, and leaves state nobody
   chose.

### Why this section exists

Two builds of the same web image ran concurrently, one of them `--no-cache`, because a rebuild
was launched while an earlier one was still going and neither was checked for. Separately, the
Docker engine had already crashed mid-build once that session, taking host port forwarding with
it — so the machine was being asked to compile the same target twice while it was still
recovering. The owner noticed before the agent did.

## Frontend UI Framework (apps/web)

### Stack

- **Next.js 14** — App Router, all pages `"use client"` (no SSR)
- **Tailwind CSS 3** — `@tailwind base/components/utilities` at top of `globals.css`; `preflight: false` to preserve existing workspace CSS vars
- **shadcn/ui** — primitive components pre-installed under `apps/web/components/ui/`
- **Radix UI** — underlying headless primitives (dialog, dropdown-menu, label, scroll-area, separator, slot)
- **lucide-react** — icon set
- **Path alias** — `@/*` maps to `apps/web/` in tsconfig

### UI Design System

Before adding or moving any UI control, read [docs/guides/UI_DESIGN_SYSTEM.md](docs/guides/UI_DESIGN_SYSTEM.md):
it decides where a feature goes (placement table and budgets), which tokens and components to use, and
requires a *Dove è finito cosa* map for every redesign so that no feature is lost.

### Reuse Before You Build (owner rule, 2026-12-09)

New features speak the new UI language and are built from what exists:

1. **Use the new interface's language.** Layout, placement, tokens and patterns come from
   [UI_DESIGN_SYSTEM.md](docs/guides/UI_DESIGN_SYSTEM.md) and the reference mockups in
   [docs/design/](docs/design/) (Project Hub, dashboard, Arcade). No screen invents its own.
2. **Reuse, then specialise, then (only then) create.** If a surface looks like an existing one, it
   *is* a variant of it: the Project Hub dialog and its sections, the dashboard tabs and project card,
   the settings rows, the Arcade library and sheets. Extend the shared component with props or
   configuration (a section list, a set of fields, a mode) instead of copying it. A new component is
   justified only when nothing existing fits, and is written to be reused by the next feature.
3. **The same rule holds for data and background work.** A new kind of thing that behaves like a
   project (has a brief, style, media, costs, analytics, a hub) is modelled on the project and its
   existing services, not as a parallel entity with its own copies of them.
4. **Record the reuse.** The PR names the components and services reused or generalised, and why
   anything new was needed.

### Non-Negotiable Rules

1. **Never use raw `<input>`, `<button>`, `<label>` elements** in page or component files — always use `Input`, `Button`, `Label` from `@/components/ui/`.
2. **Never use inline styles** (`style={{...}}`) in new UI code — use Tailwind utility classes only.
3. **Never use old CSS class names** (`.card`, `.form-group`, `.status`, `.link`, `.subtitle`) in new components — these are legacy public-layout globals; use shadcn Card, Badge, and Tailwind text utilities instead.
4. **Never add new light-theme color classes** (`bg-white`, `text-gray-*`, `border-gray-*`, `bg-indigo-*`) — use semantic tokens: `bg-card`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `border-border`.
5. **Dark theme palette** is defined in `tailwind.config.ts` under `theme.extend.colors` — never hardcode hex values.
6. **Do NOT touch** any workspace/Monaco editor component. (The GrapesJS panel was removed in B4a, 2026-12-11.)

### Available UI Primitives (`apps/web/components/ui/`)

| File | Component(s) | Use for |
|---|---|---|
| `button.tsx` | `Button` | All clickable actions; variants: default, outline, ghost, secondary, destructive, link |
| `input.tsx` | `Input` | All text/email/password inputs |
| `label.tsx` | `Label` | Form field labels |
| `card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter` | Content containers, auth forms |
| `dialog.tsx` | `Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter` | Modals, confirmations |
| `dropdown-menu.tsx` | `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuItem`, `DropdownMenuSeparator` | Context menus |
| `badge.tsx` | `Badge` | Status tags; variants: default, secondary, destructive, outline, success, accent |
| `separator.tsx` | `Separator` | Dividers |
| `scroll-area.tsx` | `ScrollArea` | Overflow containers |

### Shared Utilities

- `cn(...classes)` from `@/lib/utils` — always use for conditional class merging (replaces `clsx` / manual joins)

### Route Structure

| Route group | Layout | Purpose |
|---|---|---|
| `app/(public)/` | nav bar + 640px main | Landing, login, register |
| `app/dashboard/` | none (full-width) | Dashboard shell |
| `app/onboarding/` | none (full-width) | Onboarding wizard |
| `app/workspace/` | none (full-width) | AI editor workspace |

### Adding New Packages

Any new Radix/shadcn package requires:

1. `npm install <pkg> -w apps/web` on the host
2. Create the primitive in `apps/web/components/ui/`
3. Rebuild the deploy stack: `npm run docker:test:nocache` (or `docker:test` for cached)

## Repository Hygiene — Keep the Root Clean for Contributors

This project is open-source and regularly visited by external contributors ("ospiti") who clone, run, and explore the codebase. A clean root is a non-negotiable courtesy.

### Rules

1. **Never place temporary scripts, debug files, or one-off test files at the repository root.** Root-level files must be permanent fixtures: Docker configs, package manifests, documented specs, README, AGENTS.md.
2. **All test code belongs under `tests/`.** This includes manual debug scripts, Playwright feature tests, and integration helpers.
3. **All generated test artifacts are gitignored.** Playwright outputs go to `tests/test-results/` and `tests/e2e/report/` — both are in `.gitignore` and must never be committed.
4. **Scratch files and debug samples belong under `debug/`.** That folder is gitignored; use it for exploratory work that should not reach the repo.
5. **`health_test.json` and similarly named probe files are gitignored.** Do not let throwaway validation files accumulate at the root.
6. **When you finish a task, delete any temporary helper files you created.** Leave the tree in the same (or better) shape you found it.

> A contributor who clones this repo should see a self-explanatory, navigable structure — not a graveyard of experiments.

## Live LLM Calls In Tests — Spending Rule

Every live provider call bills the account owner. Agents do not get to decide how that money is
spent.

1. **Only models listed in `tests/config/authorized-test-models.json` may be called without
   asking.** Do not substitute an OpenRouter `:free` variant to save money — they are excluded
   because they do not work reliably. The ceiling is USD 1.50 per 1M input tokens.
2. **Anything above that ceiling requires the owner's explicit approval, per run** — including a
   single probe, and including "just to compare quality against a better model".
3. **Model quality is never a reason to reach for a premium model in a test.** If a test only
   passes on a frontier model, the test is measuring the model, not the code.
4. **Report what a test run cost** when you ran live calls. `cost_transactions` has the figures;
   see `tests/config/README.md` for the query.

Local models (LM Studio) carry no metered cost, but use only the ones LM Studio reports as
**loaded** — forcing a swap into memory disrupts whatever the owner had running.

## Coding Rules

- Keep functions small and focused.
- Validate all external input with shared contracts.
- Prefer explicit typing in API and use-cases.
- Use meaningful names; avoid abbreviations that hide intent.
- Add concise comments only where intent is non-obvious.

## Proportional Spec-First Delivery — No Parallel Process

This policy strengthens the existing specs, roadmap, runbooks and PR flow. It does **not** create a
second requirements registry, execution tracker, ADR ritual or agent workflow.

1. **Name the owning contract.** A non-trivial behaviour change must identify the existing spec
   and any applicable stable rule IDs (`AL-*`, `PP-*`, or another domain family). If no ID exists,
   cite the owning document and heading. Update the nearest existing spec instead of creating a
   parallel source of truth.
2. **State observable acceptance before implementation.** Record the intended outcome and how a
   reviewer can observe success. Add negative, boundary, security, tenant-isolation, cost or
   failure cases only when they are relevant. Typos and isolated mechanical edits are exempt.
3. **Use three risk tiers:**
   - `routine`: reversible, local, and no change to user behaviour, contracts, security, persisted
     data or prompt execution; run the smallest relevant check.
   - `material`: changes observable behaviour, a shared contract, persistence, dependencies or a
     prompt layer; add targeted tests plus the relevant type, lint or build checks.
   - `critical`: affects auth/authorization, tenant isolation, secrets, paid provider calls,
     irreversible data, artifact lifecycle, publish/export, or prompt/model authority; add the
     relevant negative/security/integration or E2E evidence and obtain an explicit human decision
     for unresolved outcome or risk trade-offs.
4. **Ask humans for decisions, not ceremony.** Agents execute routine, reversible work within the
   approved scope. Ask one focused question only when the answer changes product intent,
   architecture, security/privacy, external spending, compliance or an irreversible commitment.
   Record durable decisions in the owning spec or focused proposal, not only in chat.
5. **Keep documentation states knowable.** Binding contracts and current specs win over dated
   reports, plans and proposals. When live documents conflict, resolve the conflict in the same
   change by updating the current one and removing the stale one from the repository; do not leave
   two documents appearing current.
6. **Start from what is pending.** Before analysing a new feature, search the open analyses —
   `docs/project/ROADMAP.md` TODOs and specs whose status is TODO, Planned or Proposal — for the
   same or a neighbouring problem (for example: members of generated apps, the style card, the single
   prompt pipeline). When they overlap, extend that analysis and solve the problems together, or
   record in the spec why they stay apart. Do not open a second analysis of a problem already
   analysed.
7. **Close with evidence.** The PR records the owning spec/rules, risk tier, observable acceptance,
   commands or manual evidence, and any justified skipped check. `N/A` with a one-line reason is
   valid; empty ritual checklists are not.

## Documentation Rules

Any structural change must be reflected in:

- docs/INDEX.md
- docs/architecture/BOOTSTRAP_ARCHITECTURE.md
- docs/runbooks/TESTABLE_STEPS.md

New, moved or retired documentation must be reflected in `docs/INDEX.md` in the same
change. Do not duplicate a canonical contract merely to satisfy a template.

Documentation in this repository is written in English (it is public). Quoted product text in
Italian (UI strings, an owner's words) stays as quoted, with its meaning in English beside it. A
document that no longer describes the platform is removed (git history keeps it) and its mentions
become "(retired)"; it is not left in `docs/specs/` marked "superseded". Dated reports, progress
logs, hand-off notes and research do not belong in the repository once their conclusions are in a
spec.

## Stepwise Delivery Protocol

Always implement in testable increments:

1. Start service health.
2. auth register/login.
3. project CRUD minimal path.
4. session creation with double sandbox.
5. seed scripts for bootstrap users/projects.

## First-Install Bootstrap

New deployments require a two-step bootstrap that agents must understand and respect.

### Step 1 — Run `install.sh`

`install.sh` (repo root) is the single entry point for all new deployments:

- User edits the `CONFIGURATION` block at the top (MODE, DOMAIN, API keys).
- Running `bash install.sh` generates `.env.docker`, builds Docker images, starts all
  containers, and (in domain mode) obtains SSL certificates via certbot.
- Do NOT run this script in an existing deployment — it skips `.env.docker` generation if
  the file already exists but will rebuild and restart containers.

### Step 2 — Create the first superadmin

After `install.sh` completes, the system is in an **uninitialized** state: no superadmin exists.

- The operator registers an account at `/register`, then verifies and promotes it from the host:
  `docker exec andy-code-cat-mongodb mongosh andy-code-cat --eval 'db.users.updateOne({ email: "<email>" }, { $set: { roles: ["superadmin"], emailVerified: true } })'`.
  `install.sh` prints this command at the end.
- E-mail verification is on by default (`PlatformConfig.emailVerificationRequired`). With
  `MAIL_TRANSPORT=smtp` a later account verifies itself from the e-mailed link; without a mail
  transport it can log in only after a superadmin marks it verified in `/admin/users`.
  `AUTH_BYPASS_EMAIL_VERIFICATION=true` is a development override only.
- The guided `/install` wizard is specified but **not implemented yet**
  (`docs/specs/FIRST_INSTALL_SETUP_SPEC.md`, status Planned). Do not point operators to it.

### What agents must NOT do

- Do not create superadmin accounts via seed scripts on a production or deploy stack.
  The register-and-promote path above, run by the operator, is the supported one.
- Do not call `npm run seed` on a deploy stack without explicit operator instruction.
  `seed.ts` is for dev stacks only (creates a test user + project).
- Do not modify `.env.docker` after generation by `install.sh` without operator confirmation.

## LLM Provider Configuration — Runtime Only, No Seed Required

LLM providers, models, API keys, and token limits are fully resolved at runtime from environment variables.

- `LLM_CATALOG_SOURCE=env` (default and active in .env.docker) — the catalog is built from env, NOT from MongoDB.
- `LLM_CATALOG_SOURCE=mongo` — only in this mode does `seed-llm.ts` need to run to populate MongoDB.
- **Provider API keys** (`SILICONFLOW_API_KEY`, `OPEN_ROUTER_API_KEY`) are in `.env.docker` — never in code.
- **Token limits** (`LLM_DEFAULT_MAX_COMPLETION_TOKENS`, `LLM_MAX_COMPLETION_TOKENS`) are in `.env.docker`.
- To change any LLM setting: edit `.env.docker`, then run `docker compose -f docker-compose.deploy.yml up -d --no-deps api`.
- `seed.ts` seeds user + project only. `seed-llm.ts` seeds the catalog only when `LLM_CATALOG_SOURCE=mongo`.

## Git & Release Contract

This project follows full **Gitflow**. Agents must respect the following rules when proposing or executing any git-related operation.

### Canonical Release Version

The repository publication version is stored in the root `RELEASE_VERSION` file.

- Format: `YYYY.MM.DD.N`
- Example: `2026.04.12.6`
- Release branch example: `release/2026.04.12.6`
- Release tag example: `2026.04.12.6`

Important:

- This publication version is the source of truth for repository releases.
- `package.json` versions remain SemVer-compatible for npm/tooling stability and are NOT the authoritative release identifier.

### Branch model

| Branch | Base | Purpose | Push allowed |
|---|---|---|---|
| `main` | n/a | Stable, released code | No — PRs only |
| `develop` | n/a | Integration target for upcoming work | No — PRs only |
| `feat/<name>` | `develop` | New feature | Yes (via PR only) |
| `fix/<name>` | `develop` | Bug fix | Yes (via PR only) |
| `docs/<name>` | `develop` | Documentation-only change | Yes (via PR only) |
| `chore/<name>` | `develop` | Tooling, config, dependency work | Yes (via PR only) |
| `refactor/<name>` | `develop` | Internal restructuring with no behaviour change | Yes (via PR only) |
| `release/<version>` | `develop` | Release stabilization branch | Yes (via PR only) |
| `hotfix/<name>` | `main` | Critical production fix | Yes (via PR only) |

### Gitflow Semantics

1. **Feature flow**: branch from `develop`, open PR back into `develop`, merge only after review/checks.
2. **Release flow**: create `release/<RELEASE_VERSION>` from `develop`, stabilize, merge into `main`, tag `main` with the same release version, then merge the release branch back into `develop`.
3. **Hotfix flow**: create `hotfix/<name>` from `main`, merge into `main`, publish/tag if needed, then merge the fix back into `develop`.

### Non-Negotiable Rules

1. **Never propose a direct push to `main` or `develop`** — all shared-branch changes go through PRs.
2. **All feature, fix, docs, chore, and refactor branches must be created off `develop`**, not `main`.
3. **Release branches must be created as `release/<RELEASE_VERSION>` from `develop`**.
4. **Release branches are for stabilization only** — no new feature scope on `release/*`.
5. **Hotfix branches only**: base off `main`, merge back into both `main` and `develop`.
6. **One logical change per commit** — no "WIP" or stacked unrelated changes in a single commit.
7. **Commit messages must follow Conventional Commits**: `type(scope): description`.
8. **Never rewrite published history** — no `git push --force` or `--force-with-lease` on `main` or `develop`.
9. **PRs target `develop`** unless the branch is `release/*` or `hotfix/*`, which first target `main` and then must be back-merged into `develop`.
10. **Agents must treat `RELEASE_VERSION` as the single source of truth for publication versioning**.

### Commit message format

```
<type>(<scope>): <short imperative description>

[optional body — explain why, not what]

[optional footer — Closes #42 | Refs #17]
```

Valid types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `ci`.

## Guardrails For Agents

Before coding:

1. Read docs/agents/CODE_AGENT_INDEX.md.
2. Read docs/guides/GITFLOW_RELEASE_POLICY.md before proposing branch, PR, or tag operations.
3. Read docs/guides/AGENT_RELEASE_CHECKLIST.md before performing branch, commit, merge, or release actions.
4. Validate impact on layer boundaries.
5. Validate impact on sandbox and auth.
6. Check which Docker compose stack is running before any `docker compose` command.

After coding:

1. Run available checks and smoke tests.
2. If release/versioning rules were touched, update `RELEASE_VERSION`, README, CONTRIBUTING, and agent instructions consistently.
3. Update documentation index and runbooks when needed.
4. Report residual risks explicitly.
5. Never restart MongoDB to propagate env changes — use `--no-deps` on the correct compose file.
