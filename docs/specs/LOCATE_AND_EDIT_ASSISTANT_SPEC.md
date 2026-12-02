# "Trova e modifica" — an inline assistant that locates, asks, then edits only there

**Status:** Proposal (2026-12-01). Nothing implemented. On the roadmap after the testing round.

## 1. Why

On 2026-11-30 three models failed, one after the other, to frame the camera of a 3D maze game:
each received a cut copy of the code and rewrote the whole game from memory (see
FOCUSED_EDIT_SPEC.md, "Whole-version context"). On 2026-12-01 a focused edit "fix the form so it
complies with the SDK" was applied correctly to the HTML panel and still could not work, because
the form had no definition: the problem was not where the edit could reach.

Both are **"where" problems**: the change was small, but finding the right place, and knowing whether
an edit there can solve it, is what failed. The owner asked for an assistant in the spirit of
Didactic Mode and of GitHub's inline chat: short, targeted questions, then a change confined to the
place agreed with the owner.

## 2. What already exists (and what does not)

| Piece | State | Used for |
|---|---|---|
| Didactic Mode (DIDACTIC_MODE_SPEC.md) | in production | instrumented HTML (`data-pf-id` on significant elements), numbered CSS/JS, anchors validated server-side, dual view with highlight, per-snapshot cache, SSE Q&A |
| Focused edit, code-selection mode (FOCUSED_EDIT_SPEC.md) | in production | `focusPatch { targetType, anchor, replacement }` applied by `llmPatchMerger.applyFocusPatch`; the rest of the version is untouched |
| Whole-version context | follow-ups and, since P0 (2026-12-02), focused edits | focused edits read the stored base whole, overlay the workspace's unsaved files, and get the same fit check |
| Search/replace edits chosen by the model | **rejected** by the owner (2026-12-01): not convinced the model targets the right place reliably | — |
| Artifact scanner (M1) | in production | diagnostics per version (e.g. `FORM_SLOT_ORPHAN`, `LINK_DEAD`, `ANDY_MARKER_UNKNOWN`) |
| Runtime error capture | published sites only (analytics module) | not in the workspace preview |

The design answers the rejection directly: **the model never chooses where to write**. It proposes
places; the owner confirms them; the server takes the exact text of the confirmed lines as the
anchor; the model only writes the replacement.

## 3. Flow

1. **Describe.** One line in the Didactic panel (or in chat with "Trova e modifica"): *"la visuale
   non mostra tutto il labirinto"*.
2. **Locate** (cheap model, read-only). Returns, in the UI language:
   - `diagnosis`: at most two sentences;
   - `candidates`: 1–4 places, each `{ file: html|css|js, lineRange | pfId, reason, confidence }`;
   - `questions`: 0–2 short questions with at most 4 options each, only when the answer changes the
     edit ("Tutto il labirinto sempre visibile, oppure segui la capra con zoom a rotella?" — the whole
maze always visible, or follow the goat with wheel zoom?);
   - `route`: `patch` (an edit there can solve it) · `regenerate` (it cannot — e.g. an orphan form
     slot needs a definition, a structural change spans the page) · `explain` (nothing to change).
   Anchors are validated with Didactic's validator; invalid ones are dropped and logged. Each
   candidate is highlighted in the code and, for HTML, in the preview.
3. **Clarify.** The owner ticks the candidates to touch and answers the questions (one click each).
   `route: regenerate` offers the ordinary chat turn with a prepared message instead of a patch.
4. **Patch.** One focused code-selection call with **several anchors** (new `focusPatches`, at
   most 4): for each confirmed candidate the **server** extracts the exact text of the confirmed
   lines from the stored version and sends it as the anchor; the model returns one `replacement`
   per anchor, guided by the owner's answers. The whole version is in the context (prerequisite P0).
   All patches apply or none (one miss → nothing applied, the owner is told which).
5. **Review.** Inline diff in the editor (Monaco diff), **Accetta / Rifiuta per blocco**. Nothing is
   saved until something is accepted; accepting commits one new version through
   `CommitArtifactVersion`, like any edit.
6. **Verify.** The scanner runs on the result and the preview reloads with an error relay (new:
   `window.onerror` / `unhandledrejection` posted to the workspace for 10 s). The owner sees what
   changed — new scanner failures, new console errors with file and line — and can undo at once.

## 4. Keeping the locate step cheap

The whole version of a game is 40–70K characters (15–25K tokens). Locating in two stages:

1. **Outline** (deterministic, cached per snapshot): HTML `data-pf-id` map with tag, classes and
   text snippet; CSS selectors with line ranges; JS functions, classes and top-level statements with
   line ranges (parsed, not by the model); scanner diagnostics; recent errors. Typically 2–4K tokens.
2. **Regions**: the model asks for (or the server sends) only the 1–4 regions it points at, in full,
   with ±20 lines around them, to confirm and explain the candidates.

The patch step then uses the workspace model on the whole version, as today's follow-ups do.

## 5. Contract sketch

- `POST /v1/projects/:id/assist/locate` `{ snapshotId, problem }` → `{ diagnosis, candidates,
  questions, route, outlineHash }` (SSE optional).
- `POST /v1/projects/:id/assist/patch` `{ snapshotId, candidates: [{ file, lineRange|pfId }],
  answers, problem }` → `{ patches: [{ file, lineRange, before, after }], applied: boolean }`
  (a proposal: no version written).
- Accepting reuses the commit path with the selected hunks.
- Journal task keys `assist_locate`, `assist_patch`; cost category "assist" (accordion like
  "didactic"); everything scoped by the project sandbox, read-only until accept.

## 6. Prerequisite P0 — focused mode on the whole version (done 2026-12-02)

Focused requests take their artifacts from the browser (unsaved editor and inspector edits included)
and are cut at 16K. P0 makes the server read the base version from storage (as follow-ups do),
merge the browser's unsaved edits explicitly, and apply the same fit check and "pick a larger model"
dialog. This also fixes today's focused edits on large games. Without P0 the assistant would
reproduce the 2026-11-30 failure.

**Implemented:** `GenerateArtifact.resolveFocusedBase` reads `artifactBase.parentSnapshotId` from
storage; the request's `currentArtifacts` now carries only the files the editor changed and has not
saved, whole (contract caps 1 MB / 500 K / 500 K), and each replaces the stored file of the same
name. The model sees the version through `buildWholeArtifactBlock(view, "focused")`, the fit check
(`assertArtifactContextFits`, 413 `ARTIFACT_CONTEXT_TOO_LARGE` → model dialog) applies, the focus
patch is merged into that whole base, and `artifactContext.source` records `stored-base`,
`stored-base+unsaved` or `request`. Tests: `wholeArtifactContext.e2e.test.ts` (focused cases).

## 7. Phases and effort

| Phase | Content | Effort |
|---|---|---|
| P0 | whole version and fit check in focused mode | ~1–1.5 days |
| P1 | outline, locate, questions, highlight (read-only, in the Didactic panel) | ~2 days |
| P2 | multi-anchor focused patch with server anchors, inline diff, accept/reject per block | ~2–3 days |
| P3 | verify: scanner delta and preview error relay, undo | ~1 day |

P1 alone is useful: it tells the owner where to look, at the cost of a few thousand tokens.

## 8. Open questions for the owner

- Locate model: the cheapest available, or the workspace model?
- Entry: Didactic panel only, or also a chat command / keyboard shortcut in the editor?
- When `route: regenerate`, send the prepared chat turn automatically or let the owner edit it?
- Limits: 4 candidates and 2 questions — enough?

## 9. Success measures

Accepted patches / proposals; patches undone within a session; versions with new scanner failures
or console errors after an accepted patch; tokens per resolved problem compared with a full
follow-up turn.
