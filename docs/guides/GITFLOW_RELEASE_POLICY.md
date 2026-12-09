# Gitflow Release Policy

This repository uses full Gitflow for branch governance and a date-based release identifier for published releases.

## Canonical Release Version

The canonical release version is stored in the root `RELEASE_VERSION` file.

- Format: `YYYY.MM.DD.N`
- Example: `2026.04.12.6`
- Meaning:
  - `YYYY` = four-digit year
  - `MM` = two-digit month
  - `DD` = two-digit day
  - `N` = incremental integer for the same day

Examples:

- `2026.04.12.1` = first release cut on 12 April 2026
- `2026.04.12.6` = sixth release cut on 12 April 2026

## Why This Does Not Replace npm Package Versions

The repository keeps `package.json` versions on SemVer-compatible values for Node.js and npm tooling.

The release identifier `YYYY.MM.DD.N` is the repository publication version, not the npm package version.
This avoids breaking npm parsing rules, because zero-padded numeric identifiers such as `04` are not valid in SemVer numeric segments.

## Branch Model

### Permanent branches

| Branch | Purpose | Direct push |
|---|---|---|
| `main` | Stable released code | Never |
| `develop` | Integration branch for upcoming work | Never |

### Temporary branches

| Prefix | Base branch | Purpose | Example |
|---|---|---|---|
| `feat/<name>` | `develop` | New feature | `feat/export-domain-binding` |
| `fix/<name>` | `develop` | Bug fix | `fix/session-refresh-loop` |
| `docs/<name>` | `develop` | Documentation only | `docs/gitflow-policy` |
| `chore/<name>` | `develop` | Tooling/config/deps | `chore/add-release-scripts` |
| `refactor/<name>` | `develop` | Internal restructuring | `refactor/project-service-split` |
| `release/<version>` | `develop` | Release stabilization branch | `release/2026.04.12.6` |
| `hotfix/<name>` | `main` | Urgent production fix | `hotfix/login-regression` |

## Gitflow Semantics

### Feature flow

1. Branch from `develop` using one of: `feat/`, `fix/`, `docs/`, `chore/`, `refactor/`.
2. Open the PR against `develop`.
3. Merge only after checks and review pass.

### Release flow

1. Validate the current release identifier in `RELEASE_VERSION`.
2. Create `release/<RELEASE_VERSION>` from `develop`.
3. Allow only release-hardening changes on that branch:
   - bug fixes
   - documentation adjustments
   - release notes
   - final config alignment
4. **Staging gate:** deploy the release branch to the staging instance and run the smoke checklist
   (see "Staging Before Production" below). Fixes found there land on the release branch and are
   deployed to staging again.
5. Merge the release branch into `main`.
6. Tag the merge commit on `main` with the same release identifier.
7. Merge the same release branch back into `develop` so stabilization fixes are preserved.
8. Deploy the tagged release to production — the same source that passed staging.

### Hotfix flow

1. Branch from `main` as `hotfix/<name>`.
2. Apply the minimal production fix.
3. Merge into `main`.
4. Tag a new release version if the fix is published.
5. Merge the same hotfix back into `develop`.

## Staging Before Production

Owner decision, 2026-12-09. A hosted production instance serves paying clients, so every release is
proven end to end on a separate **staging instance** before it reaches production.

- **Two instances, fully separate:** staging (the beta app host, with its own sites domain) and
  production. Each has its own database, object storage, secrets, LLM keys and mail settings.
  Staging is noindex everywhere and never mails real users; it holds test accounts and test data
  only, never a copy of production data.
- **Staging is end to end:** app, background runs, publishing, sites on their own third-level
  addresses, forms, kiosks, e-mail to a test inbox.
- **Order:** `release/*` → staging → smoke checklist green → merge to `main`, tag → production.
  A release that has not passed staging is not deployed to production.
- **Hotfixes** go to staging first as well; only an outage or a security incident may go straight to
  production, and the operator is told so explicitly; the hotfix is then deployed to staging too.
- **Smoke checklist** (minimum, extend per release): health and version; signup/login; a Vibe
  generation that completes in the background; publish and open the site on its address; a form
  submission received; a kiosk opened by a guest; the cost ledger row of the generation; the
  release's own new features.
- **Until the staging instance exists**, releases follow the previous flow and the release notes say
  that staging was skipped.
- **Prerequisites (built):** the web image is built with `NEXT_PUBLIC_API_URL=same-origin`, so the same image moves from staging to production; staging sets `PlatformConfig.seo.indexing` to false in /admin/config (Motori di ricerca), which makes the whole instance noindex (SEO_PUBLISHED_SITES.md).

## Allowed Commits On Release Branches

Allowed:

- `fix(...)`
- `docs(...)`
- `chore(...)`

Not allowed on `release/*` unless explicitly approved:

- new features
- broad refactors
- speculative cleanup

## Pull Request Targets

| Source branch | Target branch |
|---|---|
| `feat/*` | `develop` |
| `fix/*` | `develop` |
| `docs/*` | `develop` |
| `chore/*` | `develop` |
| `refactor/*` | `develop` |
| `release/*` | `main`, then back-merge to `develop` |
| `hotfix/*` | `main`, then back-merge to `develop` |

## Preventing Commit Regressions

Two failure modes were found in production during the 2026-08-31 session and are now hard rules,
not suggestions.

### Always fetch before trusting local branch state

A local `main`/`develop` ref can silently go stale for weeks — nothing in normal usage forces a
`git fetch`. Comparing local refs without fetching first produces confidently wrong conclusions
("production is still on last month's release") that lead to wasted remediation work or, worse,
a real regression getting re-applied on top of a fix that already shipped.

**Rule**: before any git-log comparison, deploy-status claim, or release decision, run
`git fetch origin --prune` first. Never state what is/isn't merged or deployed from a local ref
you haven't just fetched.

### Private, deploy-critical files

Some files are deliberately excluded from this (public) repo's git history — see
`docs/guides/PUBLIC_REPO_CHECKLIST.md` for the full list and rationale (live
server IPs, real domain layout). This includes production `nginx/sites-enabled/*.conf` vhosts,
host-specific compose overrides, live `.env*` files, and anything under `.deploy/`.

Being gitignored does **not** mean these files are exempt from version control — it means they
must go through the owner's **private** remote, not `origin`. A
live edit made directly on a server (or locally, then deployed) with no corresponding commit
anywhere is a silent regression waiting to happen: the next full deploy that rsyncs from a clean
checkout of this repo will overwrite the live fix with the old, un-fixed version, with no diff to
review and no way to tell afterwards that it happened.

**Rule**: any edit to a private/gitignored deploy-critical file must be committed to the private
remote (`git push private <branch>`) in the same session it is made, before or immediately after
deploying it live. If the private remote is not yet set up, treat setting it up as a prerequisite,
not an optional follow-up — ask the repository owner rather than leaving the edit uncommitted
anywhere. Record what changed and why in `docs/project/KNOWN_ISSUES.md` or the relevant runbook
even when the diff itself can't live in the public repo, so a reader here still has the trail.

## Local Validation Commands

```bash
npm run release:version
npm run release:version:validate
npm run gitflow:guard
```

## Release Checklist

1. Update `RELEASE_VERSION` to the target `YYYY.MM.DD.N` value.
2. Run `npm run release:version:validate`.
3. Create `release/<RELEASE_VERSION>` from `develop`.
4. Stabilize and review.
5. Merge to `main`.
6. Tag `main` with the same `RELEASE_VERSION`.
7. Back-merge to `develop`.

For an agent-oriented operational checklist, see `docs/guides/AGENT_RELEASE_CHECKLIST.md`.

## Guidance For Bots

Bots must:

- treat `RELEASE_VERSION` as the single source of truth for publication version
- never propose direct pushes to `main` or `develop`
- never open feature work directly from `main`
- use `release/<RELEASE_VERSION>` when preparing a release
- preserve Gitflow semantics in all suggestions involving branches, PRs, tags, and cherry-picks
