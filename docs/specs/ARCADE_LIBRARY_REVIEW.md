# Arcade library — review and proposal (2026-12-07)

> Status: proposal from the owner's review of 2026-12-07. Mockup:
> [docs/design/ui-review-2026-12/arcade.html](../design/ui-review-2026-12/arcade.html) (button
> "📱 Vista telefono" shows the phone layout). Related: [ARCADE_MODE_MVP.md](ARCADE_MODE_MVP.md),
> [ARCADE_SDK.md](ARCADE_SDK.md).

## 1. Decisions taken in the review

- The shelf grid becomes a **library**: one screen, a vertical list of titles on the left and the
  focused game on the right: preview, leaderboard, title, chips, synopsis, date and cost.
- It is **full screen and fluid**, from a 7" tablet (1024×600) to a monitor and a TV. Sizes are in
  `rem` and the base follows the screen height, so the same page reads from a sofa. It is not a box
  at a fixed size.
- **Every input works.** Controller (d-pad, A/B/X/Y, START/SELECT), keyboard, mouse and touch go
  through one action handler. The pointer hides while a controller or the keyboard is in use.
- **Wording follows Andy:** a game is "in scrittura" ("Andy sta scrivendo"), never "in forgiatura".
- **Previews stay as they are for now.** The recorded preview, an independent background run that
  plays the game and stores stills and a clip, is filed as a TODO in ARCADE_MODE_MVP.md.
- **The phone layout is an adaptation, not a second design.** The same elements are moved (§4).

## 2. Nothing is lost: where each part of today's Arcade goes

| Today | Library (tablet → TV) | Phone |
|---|---|---|
| "Nuovo gioco" tile | first row of the list; START anywhere | "＋ Nuovo" in the header, plus the first row with "CREA" |
| New-game screen (wheels, idea, model, Shuffle, Surprise me, Create) | the **composer** in the detail pane (§6): same wheels, idea and model; Shuffle and Surprise me become one "Sorprendimi" | the composer in the sheet |
| "Comandi" tile and screen (key table, pads, remap wizard, touch note) | header button and SELECT; the same screen | the same screen; with no controller connected, from the menu |
| Game tiles with thumbnail | rows with thumbnail; the focused one shows it large | store rows with icon and "GIOCA" |
| "NUOVO" badge (made in the last 3 days, never played here) | badge on the row | badge on the row and on the featured card |
| Best score on the tile | top 5 in the detail; Y shows the full board | "Classifica" section of the sheet |
| Artifact chips (SDK vN, Classico, Salva i progressi, Suoni) | chips under the title | chips under the title |
| Order: played on this device first, then newest | default order "Giocati di recente"; X cycles Nuovi / A–Z / Record | chips under the header |
| — (new) | genre-family filters in the header, L/R or Q/E | filter chips under the header |
| Games being made, with progress | rows at the top, Andy typing, step and ETA | same rows |
| Failed run ("Un gioco non è stato creato") | its own row, with "Riprova" | same row |
| "«…» è pronto!" with "Gioca ora" | notice top right, "Gioca ora" / "Dopo" | notice at the bottom |
| Empty state | the "Nuovo gioco" row plus the empty-state text | same |
| Back to the dashboard (B on the shelf) | header "Esci" and B | header "Esci" |
| Play view: pause menu, game over and initials, hang detection, error count, save bridge, rotate prompt, fullscreen | unchanged | unchanged (rotate prompt in portrait) |
| Shelf hints (pad and touch) | the button legend, which can also be clicked | the legend appears only when a controller is connected |

## 3. Data the library shows

| Field | Source | State |
|---|---|---|
| Title, genre, created | project (`name`, `presetId`, `createdAt`); genre from the recipe once stored | available; the genre needs the recipe kept on the project |
| Thumbnail | active version's thumbnail | available |
| Generation cost | project `cost` (sum of its runs) | available; it can be hidden by a setting |
| Published | project `publishedUrl` | available |
| Best scores, board | leaderboard capability | available |
| Last played | `rememberPlayedGame` (this device) | available |
| Synopsis, tags | — | **missing**: see §5 |
| Number of plays | — | not tracked; "Più giocati" was dropped, "Giocati di recente" replaces it |

## 4. Phone: the same screen, moved like a store page

Patterns borrowed from the games sections of the app stores and from game subscription catalogues,
applied to the same elements:

- **The list scrolls natively.** Each row has its action button ("GIOCA", "CREA", "RIPROVA"),
  like a store's "Get" button: one tap to play, no detour through the detail.
- **Every input is touch-ready:** rows, row buttons, chips and the composer's reels (tap the
  arrows or swipe a reel sideways).
- **A featured card** at the top shows the latest game, with its synopsis and "GIOCA".
- **The detail is the same panel, shown as a bottom sheet,** in store-page order: media, title
  and chips, "Gioca" and "Classifica", synopsis, leaderboard, information (created, last played,
  cost).
- **The sort order becomes a row of chips** under the header. It is the same choice X cycles on
  the large layout.
- **The sheet closes with ✕, with B, or by dragging it down** from its handle, or from anywhere
  in it when its content is scrolled to the top. Below a threshold it springs back.
- **The button legend shows only when a controller is connected.**
- **Play stays landscape,** with today's rotate prompt and the in-game touch controls of the SDK.

Later, still within this adaptation: sections such as "Continua a giocare" and per-genre rows can
appear in the phone list without changing the large layout.

## 5. Metadata: synopsis and tags, written once (all projects, not only games)

The library needs a synopsis and tags. Dashboard cards, the Project Hub and published sites (meta
description, social cards, `llms.txt`) need the same.

**Owner decisions (2026-12-07).**

- Metadata is written **at the first generation only**. Later turns never rewrite it.
- Tags come from that first run too; after that the owner edits them by hand in the Project Hub.
- The format may be loose (labelled lines), not strict JSON.
- A review comes first, so that nothing changes how the model writes the artifact JSON.

**Review findings (2026-12-07, read-only, on the code).**

| Finding | Where |
|---|---|
| The `{chat, artifacts}` shape is told to the model in Layer E (`DEFAULT_PRE_PROMPT`). Projects that saved a prompt config keep their own frozen copy; focused edits and the sectioned fan-out use other shapes. A new key would need four texts kept in step, and a project with a frozen copy would never get it | `GetLlmPromptConfig.ts`, `ResolvePromptExecution.ts`, `focusedPrompt.ts`, `sectionPlan.ts` |
| An unknown key in the reply is dropped silently, but a failed parse loses the whole version. A new string field on the longest reply (the first run) adds escaping risk where a failure costs the most | `llmParser.ts` (`assembleResult`, `tryParseStructuredJson`), `GenerateArtifact.ts` |
| Placed after `artifacts`, a `meta` key is the first thing lost when a reply is cut at the token limit; placed before, it costs tokens from the page | `resolveChatPreviewMaxTokens` |
| The brief the first run already writes holds almost everything: `businessName`, `audience`, `tone`, `projectSummary` (250–900 chars), `styleAttributes`, the preset. It is stored on the pipeline run (`canonicalBrief.sourceFields`) and, for background runs, in the run outputs | `VibePrefill.ts`, `vibecore.ts` (`guidedIntakeFromDraft`), `buildCanonicalGenerationBrief.ts` |
| That brief exists for vibe, zero-effort, workspace launch and Arcade (background runs). It does **not** exist for a chat-first project | `GenerateArtifact.ts` |
| The content hash covers html, css and js only, so metadata cannot affect AL-045 wherever it lives. Version metadata is not carried to the next version, so it is the wrong home for a once-written value. `Project` has no description field today | `artifactContentHash.ts`, `CommitArtifactVersion.ts`, `Project.ts` |
| Publish and ZIP each have their own `postProcess`; governance injections into `<head>` have no inverse today. Multipage is one page with `#/` routes, and `robots.txt` means something only at a host root (subdomain mode) | `PublishProject.ts`, `ExportLayer1Zip.ts`, `andyRuntime.ts` |

**Design: nothing changes in the artifact JSON or in any generation prompt.**

1. **Home.** A `Project.siteMeta` field: `synopsis`, `tags`, `audience`, `keywords`,
   `source: "brief" | "task" | "user"`, `fromSnapshotId`. It is project data, not version data.
2. **When.** Once, after the first committed version of a project that has none.
3. **Source, first choice: the brief, with no model call.** When the project has a pipeline run,
   `siteMeta` is derived deterministically from its brief: the synopsis from the first sentences of
   `projectSummary`, the tags from the preset (for a game, its genre) and `styleAttributes`, the
   audience from `audience`. Arcade adds the recipe (genre, style, world, hero, twist) as tags.
4. **Source, fallback: one small background task.** For a chat-first project, and once for every
   existing project, a task registered in `taskPromptRegistry` with the pipeline-task model reads
   the first prompt plus the page's title and headings and answers in labelled lines (`synopsis:`,
   `tags:`, `audience:`, `keywords:`), parsed tolerantly. It never blocks anything, and a missing
   or malformed answer leaves the field empty.
5. **Later.** No turn touches `siteMeta`. The owner edits synopsis and tags in the Project Hub,
   which sets `source: "user"`.
6. **Delivery (a later step, own review).** Publish and ZIP use one shared helper: head tags
   marked `data-andy-meta`, written only when the page has no description or `og:` tags of its
   own; their inverse in `stripPlatformDelivery` with a round-trip fixture case; `llms.txt` as a
   file; `robots.txt` and a sitemap only in subdomain mode, listing the root and pages that are not
   `noindex`.

**Implemented (step 1, 2026-12-07).** Points 1–3 and 5, with nothing else touched:

- `Project.siteMeta` (entity, Mongo document, `ProjectSiteMetaDto` in the contracts). The project
  list returns it with the rest of the project.
- `deriveSiteMetaFromBrief` (`apps/api/src/application/siteMeta/`): pure, model-free.
- `recordFirstSiteMeta`: called by `CommitArtifactVersion` after a **new** version is stored, for a
  project without metadata, never awaited by the save and never throwing. It writes through
  `setSiteMetaIfAbsent`, whose filter (`siteMeta` absent) makes "once" atomic even when two saves
  race. The execution log records `project_site_meta_recorded`.
- `PUT /v1/projects/:projectId/site-meta`: the owner's edit (`source: "user"`), validated by
  `updateProjectSiteMetaSchema`; no brief overwrites it afterwards.
- Tests: derivation and tag rules, the record-once helper (latest brief, no brief, errors
  swallowed), and the repository on a real MongoDB (two racing writes → one wins; the owner's edit
  survives a later brief; another owner's project is never written).

Not yet: the fallback task (point 4), the Project Hub editor, the dashboard and Arcade readers, and
delivery (point 6). Existing projects get their metadata at their next stored version, when they
have a brief.

Regressions this design avoids, ranked: a parse failure losing a first version; prompt texts out
of step; a page's own `<title>`/description duplicated or stripped; an injection present in publish
but not in ZIP; metadata lost on the next version; robots or sitemap wrong for path mode or `#/`
routes.

## 6. New game: one composer, not a second screen

The "Nuovo gioco" row is the first row of the list. Its detail pane is the composer: there is no
Sorprendimi / Scelgo io choice, no separate page, and on a tablet nothing scrolls.

- **The reels are the selector.** Six reels fill the preview window: genre, style, world, hero,
  twist (today's wheels) and the model. With a controller ◀▶ picks a reel and ▲▼ turns it; with
  touch or mouse, tap above or below the centre line, drag the reel, or use the wheel. There are
  no other selectors.
- **On the right, where the leaderboard sits for a game, the instructions** ("Come funziona"),
  worded for the controller when one is in use.
- **Below, the brief:** one free text field. The owner writes an idea there, or leaves it empty.
- **Sorprendimi (X)** spins the five recipe reels (the model stays as chosen). While they spin,
  Andy writes the title and the brief; **Crea is disabled until the brief arrives**, with a loading
  state in the field. The brief can then be edited. Turning a reel by hand afterwards clears a
  brief written by Andy (it described the old values); a brief written by the owner stays.
- **Crea (START)** starts the background run. The composer becomes the "in scrittura" row at the top
  of the list, with the title and the first line of the brief.
- **Cost: the brief call is moved, not added.** The run already writes a brief before generating
  (`VibePrefill`, the "briefing" step). With Sorprendimi that same call runs earlier, from the
  composer, with the chosen model; Crea passes its result to the run, which then skips its own
  briefing step. Without Sorprendimi the run briefs as today.

  **Superseded 2026-12-08 (light proposal, approved by the owner):** Sorprendimi no longer writes the
  brief. It asks the prefill for a title and a short story only (`variant: "proposal"`: a short system
  prompt, at most 1,500 output tokens, OpenRouter `reasoning.effort: "low"`, retried once without it on
  a 400). Measured 2.7–3.1 s and about €0.0016, against 26–37 s and €0.045 for the full brief. Crea
  passes title and story as the player's idea and the draft project to the run, which writes the full
  brief in its own briefing step. So the brief call is not moved: the proposal is a small extra call.
  An abandoned proposal's draft is discarded through the guarded discard on exit.

**Implemented (2026-12-07), web only.** `components/arcade/ArcadeLibrary.tsx` (with
`ArcadeLibrary.module.css`) replaces the shelf grid and the new-game screen; the page keeps playing,
pause, score entry, saves, the leaderboard sheet and the controls screen unchanged, and drives the
library with `handle(action)`. Order, rows and selection are pure functions in
`lib/arcade/library.ts`, tested. The run is the same background Vibe run, with the model of the
model reel; "Riprova" starts the failed run's own prompt again.

Differences from the mockup, on purpose (least impact):

- **No genre filters and no genre chip yet.** A game's recipe is not stored on the project; rows
  show the date and the SDK chip instead. The first `#tag` and the synopsis appear when a project
  has `siteMeta`.
- **Sorprendimi spins the reels but writes no brief before Crea.** The title and the story are
  written by the run's own brief step, as before; the brief field stays the player's idea. Moving
  the brief call into the composer (§6, last point) is the next step.
- The preview is the active version's thumbnail; the run being written shows Andy typing as text.

**TODO (owner, 2026-12-07): synopsis and tags.** For now they come from what exists (the brief, via
`siteMeta`, and the templates). If that proves too thin, the additional metadata layer (§5 point 4,
the fallback task) follows.

## 7. Tags in the other views, without clutter

| View | What shows | Rule |
|---|---|---|
| Arcade list | genre · style · first tag, record on the right | one line, no sentences |
| Arcade detail | chips, then `#tags` in faint text, then the synopsis | — |
| Dashboard card | the first two tags as faint `#tag` text under the name; the synopsis as the card's tooltip | no chips, no new row when there are no tags |
| Dashboard search | matches name, tags and synopsis | — |
| Project Hub, Info | synopsis and tags, editable (sets `source: "user"`) | the only place they are edited |
| Workspace | nothing | the workspace is for editing the page |
| Published page | meta description and social cards from the synopsis (§5.6) | only when the page has none of its own |

## 8. Open proposals (2026-12-07)

**The model reel.** The reel shows a short list, not the whole catalogue:
- "Automatico" (the platform default) first;
- then the models most used for games on this platform, ranked by measured facts the platform
  already records: runs that ended with a playable version (no `generatedJavaScriptError`, a
  conformance verdict that passes), their count, and their average cost;
- only models the superadmin has active;
- last, "Altro…", which opens the standard model picker of Vibe mode for an explicit choice.

The ranking is the objective criterion that "latest" lacks: a new model enters the reel once it
has produced working games, and the superadmin's switch stays the only hard limit.

**Writing the brief.**
- **Phone and tablet:** the system keyboard, plus the dictation button the workspace already has
  (the browser's speech recognition).
- **Kiosk with a controller (Raspberry):** a keyboard icon (on/off) opens a compact on-screen
  QWERTY keyboard. It takes the lower half of the detail pane, the brief stays visible above it,
  and the reels shrink to one line while it is open. The keyboard works with the d-pad as well as
  touch.
- **Voice on the Raspberry:** Chromium builds usually ship without the speech service the browser
  API relies on. This needs testing on the device. If it does not work there, voice needs a
  transcription call on the server, which is a separate decision.

**Play while you wait (proposal, 2026-12-07).** A generation takes minutes. Where the person waits,
offer a game, in the spirit of the browser's offline runner:

- **Workspace (expert mode), preview area while the first version is being written:** a card
  "Mentre Andy scrive: gioca" with the owner's Arcade games (or a small built-in game of the
  platform, an Andy runner) played *inside the preview area*. When the version arrives, a banner
  "La tua pagina è pronta: guarda" appears; the game is replaced only when the person asks, or at
  their game over, never mid-play.
- **Vibe home and background runs:** the progress view gets a "Gioca in Arcade" link. The Arcade
  already shows the run as "in scrittura" and announces "è pronto".
- **Tips:** short static tips from Andy on the waiting card (how to edit by chat, focus mode,
  publish), no model call.

Web only: the games are listed and played with the existing endpoints and the Arcade SDK, scores go
to the existing leaderboards, the built-in game is a static asset. No new data, no backend change.
To watch: keyboard focus between the game and the chat box, and the preview frame's sandbox.
