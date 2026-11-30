# Artifact scanner and profile (M1)

> Status: implemented 2026-12-01 (branch `feat/artifact-scanner-m1`).
> Design: [SDK_PLAN_REVIEW_2026-11-30.md](../research/SDK_PLAN_REVIEW_2026-11-30.md) §7 and
> [PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md](../research/PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md) §5–§6.

## 1. What it is

A deterministic, pure scanner that reads one artifact version (html, css, js, its service manifest)
and states what it contains and asks for: SDK use, capabilities, forms, pages, Arcade settings, sizes,
and a list of diagnostics with a severity. It never calls a model and never reads project settings.

| Piece | Where |
|---|---|
| Profile schema, closed code list, score | `packages/contracts/src/artifactProfile.ts` |
| Scanner | `apps/api/src/application/artifacts/scanner/scanArtifact.ts` (+ `jsSource.ts`, a lexical JS view) |
| Shelf status (computed on read) | `apps/api/src/application/artifacts/scanner/artifactStatus.ts` |
| Stored | `preview_snapshots.metadata.artifactProfile`, written by `CreatePreviewSnapshot` |

## 2. The profile

- Computed once, when the version is written, over the canonical artifacts — like `contentHash`. A
  client value is discarded. It is not part of the hash and is never recomputed when the scanner
  improves: `scannerVersion` says which rules applied.
- Versions written before M1 have no profile: "legacy, not analysed". No backfill.
- `score = max(0, 100 − 15 × F − 4 × W)`; info is ignored. `counts` holds the exact totals by
  severity even though at most 20 diagnostic entries are stored (F first).
- A scanner crash never blocks a write: the version is stored without a profile and the failure is
  logged (`artifact_scan_failed` in the execution log, plus the API log).
- The preset id is used only to decide that the Arcade checks apply; the parser's form-step repair is
  passed in and recorded as `FORM_MANIFEST_REPAIRED` (info).

## 3. Rules

The 66 codes of the review §5, grouped: structure and delivery, visibility/links/media, forms,
site/pages/data, Arcade. Notes on the implementation:

- JS is read through a lexical view (comments removed, string contents kept apart), never as raw
  text, so an identifier inside a string does not count as code.
- Page and menu rules follow `Andy.site` as built ([ANDY_RUNTIME.md](ANDY_RUNTIME.md) §7): page ids,
  at most 12 pages, pages are sections of `<main>` sharing one parent, `#/id` links, no routing or
  show/hide code and no page hidden in CSS (`MIXED_ROUTING`), menu toggle is a `button` whose
  `aria-controls` names an existing element. Delivery-time page anchors are stripped before scanning.
- Rules for slices not built yet are written against the contract markers and marked `PENDING` in
  the code: data lists (D3b, manifest v2 `collections`), legal links (L1: `LINK_DEAD` stays W),
  sounds (S1: `SOUND_UNKNOWN` waits for the catalogue).

## 4. Read API and badges

- Owner: `GET /v1/projects/:projectId/artifact-profile[?snapshotId=]` (sandboxed) →
  `{ snapshotId, profile | null }`.
- Superadmin: `GET /v1/admin/projects/:projectId/artifact-profile[?snapshotId=]` (metadata only, no
  audit entry).
- Project list: each project carries `artifactStatus = { artifact: summary | null, forms }`, where
  `forms` is computed now from the profile and the project's form settings: `none`, `active`,
  `not_configured`, `unmanaged`.
- Project card: `SDK n` or `Legacy`, forms badge, up to three capability chips, `n issues`
  (fail + warn). Arcade cartridge: `SDK vN` or `Classic`, save and sound icons. The score is not shown.

## 5. Stress batch

`apps/api/src/scripts/stress-batch.ts` (pure logic in `application/stress/stressBatch.ts`, headless
probes in `infra/capture/stressProbes.ts`, 15 briefs in `scripts/stress-batch/briefs.v1.json`):

1. Prints a cost estimate from the prompt-execution journal of the last 60 days: per model, the
   median cost of a full generation (`chat` with ≥ 4,000 completion tokens; all models' median when
   the model has fewer than 3 samples), plus the medians of the classify and prefill calls.
2. Refuses to start without `--confirm-cost=<max EUR>`, when the estimate exceeds it, or when a model
   has no samples at all. The owner approves the amount.
3. Logs in as a dedicated test account (`STRESS_EMAIL`, `STRESS_PASSWORD`) and creates background
   Vibe runs through the API (the normal path), with bounded concurrency; waits for each, reads the
   stored version, takes its profile, runs the five probes (`BOOT_CLEAN`, `FORM_COMPILED`,
   `PAGES_SWITCH`, `LIST_RENDERS`, `GAME_RUNS`) on the inline-preview delivery, and unpublishes the
   test site unless `--keep-sites`.
4. Writes `<label>.json` and `<label>.md` after every job, with the per-family criteria of the
   review §6 (failing results named, never averaged away), the median score, the median completion
   tokens per model, and the estimated versus measured cost. The multipage briefs also report
   whether the classifier picked `website-multipage` (reported, not gating: a run cannot force a
   preset).
