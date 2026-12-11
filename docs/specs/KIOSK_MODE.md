# KIOSK — one foundation for Arcade and every hosted experience (analysis, 2026-12-07)

> Status: **analysis, partly built**: G1 (generator engine), G2 (guide project) and the kiosk MVP (G3,
> released in 2026.12.09.1, editor "Migliora" excluded) exist, see §11. **Next: §12** (Kiosk Hub, Arcade
> as the default kiosk, one guest renderer; proposal 2026-12-09). Owner's brief of 2026-12-07, revised the same day
> ("three roles only; reuse every existing engine; Arcade is a kiosk, the leaderboard does not define
> it; minimal MVP, compromises accepted"). It answers the ROADMAP item "KIOSK mode".
> Related: [ARCADE_MODE_MVP.md](ARCADE_MODE_MVP.md), [ARCADE_LIBRARY_REVIEW.md](ARCADE_LIBRARY_REVIEW.md),
> [ARCADE_SDK.md](ARCADE_SDK.md), [PUBLISHED_SITE_ADDRESSES.md](../guides/PUBLISHED_SITE_ADDRESSES.md),
> [GLOBAL_BRAND_IDENTITY_SPEC.md](GLOBAL_BRAND_IDENTITY_SPEC.md), [BACKGROUND_RUNS.md](BACKGROUND_RUNS.md),
> [COST_TRANSACTION_LEDGER_SPEC.md](COST_TRANSACTION_LEDGER_SPEC.md).

## 1. The idea

A **kiosk is a curated shelf of published artifacts** with an address, a brand and three roles.
Guests open it and use what is on it; editors and the owner fill it. Whatever the platform can publish
(a game, a deck, a site) can sit on a kiosk shelf, because the shelf shows **the published version**:
publishing stays the one way something becomes public.

**Arcade is a kiosk.** It is the owner's own kiosk with every capability on: creating games,
"Migliora", the gamepad console, scores. The leaderboard is a **capability of an item** (a game that
declares `leaderboard`), not of the kiosk: a kiosk of slides simply has no item with scores. Nothing
Arcade-specific moves into the kiosk; the kiosk reuses the Arcade's shell.

## 2. Roles (the whole sharing model)

| Role | Who | Can | Cannot | Costs |
|---|---|---|---|---|
| **Guest** | anyone with the link or the QR, no account | open the shelf, play, view, leave a score (initials) | create, change anything | none: nothing is generated |
| **Editor** | a signed-in user the owner added to the kiosk | create items for the kiosk, improve them, put them on the shelf or take them off | delete items or the kiosk; change roles, address, brand | within a limit the owner sets |
| **Owner** | the kiosk's creator | everything, including delete; no cost limit | — | owner's account |

Items created for a kiosk belong to the **owner** (one owner, one ledger, one place to delete), with
the editor recorded as their author. Guests never generate: that removes the anonymous-cost and
content-moderation problems from the MVP entirely.

## 3. Reuse map (verified in code, 2026-12-07)

| Need | Reused as is | New |
|---|---|---|
| Public pages that run artifacts | the **published site** (`PublishProject`, `/p/{publishId}/`, slug, subdomain, runtime bundle with `arcade`, `analytics`, `a11y`) — publish = "may go on a shelf" | allow framing of published pages by the app origin (`frame-ancestors`; today `X-Frame-Options: SAMEORIGIN` from helmet and nginx) |
| Console, list, detail, gamepad, keyboard, fullscreen | the **Arcade shell** (`app/arcade/page.tsx`, `ArcadeLibrary`, gamepad bindings, pause menu, score entry) | a guest mode: no create, no improve, items from the kiosk |
| Game ↔ shell protocol | the **Arcade SDK** postMessage protocol (scores, saves, keys, pause): it already talks to any parent frame (`arcade.ts`, `"*"` target), so a published game inside a cross-origin frame works as in the Arcade | nothing |
| Card data | `siteMeta` (title, synopsis, tags), cover asset on `/p/media/:assetId` (public), published URL | a public thumbnail: copy it into the published folder at publish (the SEO plan's `og.jpg`, phase 3) — one change serves both |
| Address | slug rules and reserved segments (`contracts/publish.ts`), `publicSiteAddress.ts`, subdomain gate | the `/k/` segment in `RESERVED_ROOT_SEGMENTS`; kiosk slugs in the same namespace as site slugs |
| Scores from guests | `ManageLeaderboard.submit` (owner scope), and the **anonymous form-submit hardening stack** (`publishedFormSubmitRoutes.ts`: per-IP and per-site rate limits, Origin check, body cap, honeypot, hashed IP) as the template | one public score route per kiosk item |
| Creating items | the **background vibe run** and the **workspace turn** ("Migliora"), started with `userId = owner` | a kiosk route that checks the editor's membership and starts the run on the owner's behalf, with `origin {kioskId, editorUserId}` |
| Brand | `BrandAsset` scopes and Layer G | MVP: the kiosk points to the owner's brand (user scope), no new scope |
| Surprise | `arcadeRecipe` wheels (§6) | MVP: reused as is for game kiosks |
| Costs | the ledger (`cost_transactions`, never deleted since 2026-12-07) | editor limit (§4) |
| Delete | `DeleteProject`, `DiscardPendingProject` | kiosk delete = delete the kiosk row; items stay the owner's projects |

What does not exist and cannot be avoided: the `Kiosk` entity with its public read, membership
(editors) and on-behalf run start, the public score route, the framing header, QR.

## 4. Editor limit: the compromise

A euro budget per editor needs the kiosk and the author on every ledger row and a per-run cost cap
(today the cap is one global `maxCostEur`, and a run's cost is measured from the journal, not the
ledger). **MVP compromise: a count, not euros.** The owner sets *N creations and M improvements per
editor per month*; the kiosk counts the runs it started (`origin.editorUserId`). With the global
per-run cap (0.50 € by default) the worst case is known: N × 0.50 €. Euros per editor come after
the cost unification (ledger as the only source, `kioskId`/`actorUserId` on rows).

## 5. MVP (one release, minimal)

1. **`Kiosk`**: `ownerUserId, slug, title, itemIds[] (ordered), editors[{userId, monthlyCreations,
   monthlyImprovements}], brand: "owner", skin: "console", status`. Owner screens: create, address,
   shelf (pick from the owner's published projects), editors by email of an existing account.
2. **Public read** `GET /v1/kiosks/{slug}`: title, brand colours/logo, items (title, synopsis, tags,
   cover or published thumbnail, published URL, `leaderboard` capability).
3. **Guest page `/k/{slug}`**: the Arcade library in guest mode; the frame loads the **published
   URL** (needs the framing header); scores through the public route; phone layout already exists.
4. **Public scores** for items that declare `leaderboard`, read and write, behind the form-submit
   protections, scoped to the kiosk owner.
5. **Editors**: `/k/{slug}` signed in as an editor shows "Nuovo gioco" and "Migliora"; runs start on
   the owner's behalf with the count limit; new items go on the shelf only when published.
6. **QR** of the kiosk link in the owner screen (a small dependency or a server-rendered SVG).

**Compromises accepted:**
- path address only (`/k/{slug}`), no third-level subdomain;
- one skin (console + phone);
- owner's brand applied as theme colours of the shell, not to the games;
- editor limits by count, not euros;
- no attract loop or idle reset;
- Arcade itself is not migrated: it keeps working as today and shares components with the kiosk.

## 6. After the MVP

| Step | What | Builds on |
|---|---|---|
| A | Arcade becomes the owner's private kiosk (`/arcade` = owner view of a kiosk) | MVP components |
| B | third-level address `{slug}.<sites host>`, PWA manifest, attract loop and idle reset (physical totem) — **done** (`feat/kiosk-totem`, §11) | subdomain gate, Arcade fullscreen |
| C | euro budgets per kiosk and per editor | cost unification (ledger only, `kioskId`/`actorUserId`) |
| D | kiosk brief and instructions inherited by every item (layer K), brand scope `kiosk`, brand applied after generation. **Stays TODO (owner, 2026-12-10)** for the brand inside games: it is an old requirement, held back because the style card ([STYLE_CARD_AND_BRAND_ASSETS.md](STYLE_CARD_AND_BRAND_ASSETS.md)) is not started, it needs the account → project inheritance walk (AH2, [ACCOUNT_HUB_AND_PROJECT_TREE.md](ACCOUNT_HUB_AND_PROJECT_TREE.md)), and no new prompt paths may be added until the single pipeline (PP-024–PP-029, [PROMPT_FLOW_MAP.md](../architecture/PROMPT_FLOW_MAP.md)) is done. The inheritance of brief and brand through the kiosk as guide is built (§11) | BrandAsset, prompt layers |
| E | style wheels in the surprise engine (visual, palette, typography, layout, tone, era from `StyleTag.ts`; brand locks wheels; `incompatibleWith` honoured) | arcadeRecipe, styleContextBuilder |
| F | guests who create (fair stands): moderation, per-device limits, bot check | form-submit stack, budgets |
| G | other shelves: slides for events, opinions wall, microsite of experiences, weekly game by QR with weekly leaderboard reset | published artifacts on the shelf |

## 7. The owner's use cases against this model

| Use case | MVP? | How |
|---|---|---|
| A new game every week tied to products, QR | yes | owner publishes the game, puts it first on the shelf; guests play by QR; scores per game |
| Branded casual games at a fair | mostly | MVP covers play + scores + owner brand on the shell; brand inside games needs step D, a totem needs step B (step B done) |
| Slides on the fly in a startup | yes, as editor | editors create decks (slides preset), the shelf shows the published decks |
| Slides from speakers at an event | partly | speakers as editors; voice and presenter view later |
| Opinions or ideas mailbox during an event | no | needs guests who submit (forms exist on published sites: a published "mailbox" page on the shelf is the cheap path), digest later |
| Microsite of many interactive experiences | yes | the shelf is the index; each experience is a published artifact |

## 8. Risks

- **Framing published sites** from the app origin changes a security header: allow exactly the app
  origin (`frame-ancestors`), never `*`, and keep the published CSP.
- **Editors spend the owner's money**: count limit plus the global per-run cap bound it.
- **Shared slug namespace** with published sites: one uniqueness check, or a kiosk can shadow a site.
- **Behaviour of published games in a frame** must be verified (touch controls, focus, saves via
  postMessage across origins): today the Arcade frames the snapshot as `srcdoc`, not the published URL.

## 9. Configuration: guidelines and generators (owner, 2026-12-07)

The owner's direction: a kiosk has its own guidelines (brand, brief, style) that every project born
inside it inherits by default, managed with the project brand and style tools that already exist; and
the Arcade's reels become a configurable generator, possibly drafted by the model from the kiosk's
brief and brand. Answer: **abstract the configuration and the engine now, with the Arcade as their
first instance; keep game-only code (SDK, scores, touch layouts) as Arcade capabilities; do not
separate Kiosk from Arcade.**

### 9.1 Guidelines = a guide project

A kiosk points to a **guide project** (`guideProjectId`), an ordinary project the owner edits with the
existing Project Hub: brief, moodboard (style tags, `styleNotes`, `targetBusiness`), project-scope
brand assets (logo, palette, fonts, phrases), preset. Nothing new to design or to maintain on the UI.

Every project created inside the kiosk gets `parentProjectId = guideProjectId`. The table below is
the first design; **as built (G2, §11)** the moodboard is not merged into the project's: the guide adds
its own GUIDELINES block after the project's STYLE CONTEXT, and image prompts take the guide's style
only where the project's moodboard is silent. The guide's brief passes on identity and style only.

First design:

| Resolver | Today | With a parent |
|---|---|---|
| `ResolveBrandContext` | platform → user → project | platform → user → **parent** → project |
| `styleContextBuilder` (moodboard) | user → project (`inheritFromUser`) | user → **parent** → project |
| brief | project brief | parent brief as the default of the project brief |

Inheritance is live (a change to the guide reaches the next generation of every item), and an item
can override as a project overrides the user profile today. A brand asset with policy `must_use` on
the guide is a lock. The same guide colours and logo theme the kiosk shell (CSS variables).

The Arcade gets a guide project too: "always pixel art, always my mascot" becomes data instead of a
reel choice.

### 9.2 The generator: today's reels as data

Today: the composer already renders the reels from a list (`ARCADE_WHEELS`), so the number of reels
and options is data; what is hardcoded is the recipe keys, the prompt lines
(`buildArcadeGamePrompt`), the genre's touch fields, and the prompt prefix the shell uses to
recognise its runs. The general form:

```
GeneratorConfig {
  id, version, kind,                     // kind: arcade | slides | site …
  wheels: Wheel[]                        // ≤ 8 for a gamepad
  lines: { intro, perWheel: "Visual style: {prompt}.", footer: string[], surprise }
}
Wheel  { key, label{it,en}, role: "format" | "content" | "style", locked?, weights? , options: Option[] } // ≤ 24 options
Option { id, label{it,en}, prompt?,              // content: a prompt line
         presetId?,                              // format: pins the preset (no classification guess)
         styleTags?: {visual?, palette?, …},     // style: moodboard tags (data, not text)
         incompatibleWith?: string[],            // honoured by the draw
         kindData?: { touch, buttons, orientation } } // arcade only
```

- **format** wheel picks the preset (and for the Arcade the touch layout): the run gets the preset
  pinned instead of classified.
- **content** wheels write prompt lines, as today.
- **style** wheels write moodboard tags, which the generation already reads; the guide's brand locks
  them (palette `must_use` → palette wheel locked).
- The run records `origin.generatorId` instead of relying on a prompt prefix.
- Schema in `packages/contracts` (zod), limits enforced; the Arcade's five reels become the default
  config `arcade-default`, with a golden test that the prompt is byte-identical to today's.

**State (2026-12-07, branch `feat/generator-config`): G1 done.**

- Schema and engine in `packages/contracts/src/generator.ts`: `generatorConfigSchema` (≤ 8 wheels, ≤ 24
  options, placeholders checked against the wheels, one format wheel at most, locks on known options),
  `drawGeneratorSelection` (incompatibilities, locked wheels, fixed choices),
  `buildGeneratorPrompt`, `generatorPresetId` and `generatorStyleTags`.
- The Arcade is the config `ARCADE_GENERATOR` (`apps/web/lib/arcade/arcadeRecipe.ts`).
  `buildArcadeGamePrompt` and `randomArcadeRecipe` are thin wrappers. A golden test compares them
  with the frozen pre-engine builder on all 52,416 combinations, with surprise and the player's idea,
  and on 500 seeded draws.
- Background runs take `presetId`: it is set on the project at start (unknown → 400 `UNKNOWN_PRESET`),
  the classification step asks no model, and the brief cannot change it.
- The Arcade's genres carry no `presetId` yet, on purpose: the classifier also reads the style reel
  (low-poly 3D → `game3d`), so pinning by genre alone would change which preset some games get. Decided
  2026-12-08 (§10): genres stay unpinned.
- Still open from §9.2: `origin.generatorId` on runs (the shell still recognises its runs by the
  prompt prefix), and style tags written to the moodboard.

### 9.3 Generators drafted by the model

From the guide's brief and brand, one call proposes a `GeneratorConfig` (precedent:
`DraftProjectTemplate`, which already drafts a preset with the model): wheels and options that fit the
event or the product, style options limited to what the brand allows. The owner reviews it in a table
editor (one wheel per column), regenerates a single wheel, saves. Option texts are owner-approved and
go into the user message, never the system prompt, so editors cannot widen them. Cost: one call on the
owner.

### 9.4 Order

| Step | What | Visible change | Size |
|---|---|---|---|
| G1 | `GeneratorConfig` schema + engine + Arcade default config, golden prompt test; preset pinning on runs | none | 2–3 d |
| G2 | guide project + `parentProjectId` + resolver steps; Arcade guide project | Arcade games follow the owner's guidelines | 2–3 d |
| G3 | kiosk MVP (§5) on the engine and the guide | first public kiosk | §5 |
| G4 | model-drafted generators + table editor | owner designs a kiosk's reels from its brief | 3–4 d |

## 10. Decisions (owner, 2026-12-08)

1. **Guests see only published items.** Publishing is the consent to be public.
2. **Editor limits by count**, for creations *and* improvements. The limits are **global per editor**,
   not per kiosk, so an editor plays wherever they like.
   Direction: prepaid credits sold in packs, one of the first monetisation offers. Estimate: €0.50 per
   generation, €0.50 per improvement. Euro budgets wait for the cost unification.
3. **Address:** `/k/{slug}` in the MVP. The owner also wants a **third-level address like published
   sites**, competing for the same slug reservation as publications: one slug, one owner, either a site
   or a kiosk.
4. **Guest scores are on** by default for games that declare a leaderboard.
5. **Order:** G2 first (most short-term value), then the kiosk MVP; SEO phase 1 and the cost
   unification after.
6. **Arcade genres do not pin a preset** for now. Brand customisation through the guide is the priority.

## 11. State

- **G1 done** (`feat/generator-config`, merged into develop 2026-12-08).
- **G2 backend done** (`feat/kiosk-guide-project`, 2026-12-08):
  - **Data:** `Project.parentProjectId`, same owner, one level (`GUIDE_NOT_FOUND`, `GUIDE_INVALID`,
    `GUIDE_NESTED`). It can be set on create, by PATCH (set or clear), at run start and at prefill.
  - **Guidelines:** `ResolveGuideContext` turns the guide's moodboard into a GUIDELINES block, read by
    the brief (light proposal included) and by every page generation. The block is bounded (brief and
    notes ≤ 1,200 characters each). From a guide made with Vibe (a structured "# PROJECT BRIEF") only
    the brand name, audience, visual direction, style and exclusions pass; its request, goal, structure,
    content, functions, CTA and contacts are that site's own and stay there. "CTA: …" is dropped from
    the notes too.
  - **Images:** AI image prompts read the project's moodboard with the guide's style tags and notes
    filling the fields the project leaves empty (`withGuideStyle`); never the guide's brief. Image idea
    suggestion and prompt optimisation read only what that packet carries.
  - **Brand chain:** platform → user → guide → project, with the guide's entries marked `Guide`. The
    guide's brand documents reach the brief and the generation; the light proposal does not wait for
    them (it sends no document layer).
  - **Prefill:** the guide is checked before a draft is created (a refused guide leaves no draft);
    `parentProjectId: null` clears the guide of the draft passed in, so a new Sorprendimi proposal
    without a guide is not written under the previous one.
  - **Guards:** a project that is someone's guide cannot be discarded as a pending draft
    (`PROJECT_IS_GUIDE`, 409). Deleting a guide from the dashboard is allowed; its children keep
    working without guidelines (no warning yet: to add with the kiosk).
  - **Tests:** end to end through a background run: brief and generation carry the guide's brief,
    notes and a `must_use` tagline.
  - **Known defect, older than G2:** every brand logo (`asset_ref`, of any scope) enters the prompt as
    an authenticated download URL (`/v1/…/brand-assets/{id}/download`, behind auth and sandbox), and
    nothing rewrites it. An `<img>` in a published site cannot send the token, so the logo does not show.
    Fix: give brand images a public media copy when they are used. To be done with the brand page.
- **G2 UI** (`feat/kiosk-guide-ui`, 2026-12-08):
  - **Project Hub, INFO tab:** a "Progetto guida" card (`HubGuideCard`). It offers the owner's other
    live projects without a guide of their own, or none, and saves on change (PATCH). A project that
    is itself a guide shows "È la guida di N progetti" and offers nothing. Refusals show the
    localised `GUIDE_*` message.
  - **Arcade composer:** a "Linee guida" select (Tab to reach it, arrows to choose) with "Nessuna" and
    the owner's non-game projects without a guide. Stored in `localStorage` (`andy-arcade-guide`),
    dropped when that project is gone. Sent as `parentProjectId` to the Sorprendimi prefill and to the
    run start, retry included. When "Nessuna" is chosen after a proposal had a guide, the draft's guide
    is cleared before Crea.
  - **Helpers:** `apps/web/lib/projectGuide.ts` (leftover "Vibe draft — …" projects are never offered,
    in the Hub nor in the Arcade), `arcadeGuideOptions` in `arcadeRecipe.ts`, with tests.
  - **Known limits:** the select is not reachable with a gamepad; "Riprova" uses the guide selected now.
- **G3 kiosk MVP** (`feat/kiosk-mvp`, 2026-12-08). §5 as built, with the §10 decisions:
  - **Data** (`apps/api/src/domain/entities/Kiosk.ts`): `kiosks` holds `ownerUserId, slug, title,
    itemIds[] (ordered, ≤ 48), guideProjectId, status (active|paused), skin "console", brand "owner"`;
    at most 20 kiosks per account. Editors are **not** stored on the kiosk: `kiosk_editors` holds one
    grant per (owner, editor) with `monthlyCreations`, `monthlyImprovements` and the usage of the
    current UTC month, valid in **every** kiosk of the owner (§10.2: global per editor). At most 50
    editors per owner, counts 0..100. Deleting an account removes its kiosks and every grant it gave
    or holds; deleting a kiosk removes the shelf only.
  - **Address** `/k/{slug}`: the slug rules of published sites (`customSlugSchema`), `k` reserved in
    `RESERVED_ROOT_SEGMENTS`, and **one namespace** with site slugs (`publicSlugNamespace.ts`): a kiosk
    and a live or deploying site never share a slug. Each side checks the other before writing and
    again after (a kiosk insert or slug change that finds a site with the slug, or a deployment create
    or slug change that finds a kiosk, undoes itself and answers 409), so a race cannot leave two
    holders. `check-slug`, publish, the PATCH slug route and the Vibe auto-slug all see kiosks.
  - **Owner screens** (`/dashboard/kiosks`, from the account menu; `components/kiosk/KioskOwnerPanel`):
    create with title and address; shelf from the owner's projects (add, remove, move up; projects not
    published are marked and stay hidden from guests); guide project (the G2 rule, `GUIDE_*` codes);
    pause/resume; delete; the link with a **QR code** drawn in the browser (`uqr`, MIT, no
    dependencies; downloadable SVG); editors by the e-mail of an existing account with their monthly
    creations. API: `/v1/users/me/kiosks[/:id]`, `/v1/users/me/kiosk-editors[/:editorUserId]`. Every
    shelf id and the guide are resolved against the owner's live projects on write.
  - **Public read** `GET /v1/kiosks/:slug` (`ReadPublicKiosk`): 404 for an unknown or paused kiosk or
    a blocked or deleted owner. Items: only the owner's live projects with a **live, unblocked**
    deployment, in shelf order: title, synopsis and tags (`siteMeta`), cover (`/p/media/{id}`, public
    for images), the published address (`resolvePublicSiteUrl`), and `leaderboard` from the published
    version's `artifactProfile` (a version without a profile has none). Theme: the guide's colour
    palette, else the owner's account palette (≤ 5 hex). The logo is **not** sent (known defect above).
  - **Guest page** `/k/{slug}` (`apps/web/app/k/[slug]/page.tsx`): the shelf (`KioskShelf`, touch,
    arrows, gamepad) and the Arcade shell pieces in guest mode — pause menu without "Migliora",
    initials entry, leaderboard sheet, gamepad forwarding, hang detection. The frame loads the
    **published URL** (never a draft). Its sandbox keeps the page's origin only when it is not the app
    origin (`kioskFrameSandbox`); messages are accepted only from that frame and that origin, and the
    shell posts only to it (`kioskFrame.ts`). Saves answer `STATE_UNAVAILABLE`: guests have none.
    The shelf refreshes every minute.
  - **Framing** (§8): every published page now sends `frame-ancestors 'self' <CORS_ORIGIN origins>`
    in its CSP (never `*`; with `CORS_ORIGIN="*"` only `'self'`), the rest of the published CSP is
    unchanged, and `X-Frame-Options` is removed from published responses (helmet keeps it on the app's
    own responses). `nginx/sites-enabled/local.conf` and the api server block written by `install.sh`
    no longer add `X-Frame-Options` on `/p/`. An installation whose nginx was written before this
    keeps `X-Frame-Options: DENY` on `/p/`; current browsers let `frame-ancestors` win, but the
    server config should be aligned.
  - **Guest scores** `POST /v1/kiosks/:slug/items/:itemId/scores` and `GET …/leaderboard`
    (`kioskRoutes.ts`, `KioskScores`): the form-submit stack on one number — per-IP (60/10 min) and
    per-kiosk (600/10 min) limits before any work, JSON only (415), Origin or Referer of an app host
    (403; the published sites cannot post), 2 KB body (413) parsed before the global JSON parser, a
    strict envelope (player as in the Arcade, integer score), a honeypot answered 202 and dropped. The
    score lands on the **owner's** board (`ManageLeaderboard`, scope `{owner, project, board}`), the
    same board the owner's Arcade shows, with a stored `source {kioskId, ipHash}` (salted with the
    form-submission salt) that no read returns. Only items a guest may see and that declare a
    leaderboard have scores.
  - **Editors** (`KioskEditorRuns`): `GET /v1/kiosks/:slug/viewer` tells a signed-in visitor their
    role (owner, editor, guest), their monthly counts and their kiosk runs of the last 14 days.
    `POST /v1/kiosks/:slug/runs` ("Nuovo gioco", `KioskEditorBar`): refused for non-editors (403) and
    on a paused kiosk (409); for an editor the creation is **reserved atomically** against the monthly
    count (429 `KIOSK_EDITOR_QUOTA_REACHED`) and given back if the start is refused. The run starts
    through `StartVibeBackgroundRun` — extracted from `POST /v1/background-runs`, so both routes
    refuse and create a run the same way — with `userId = owner` (billed, notified, deleted as the
    owner's), `origin {kioskId, editorUserId}`, `generationMode: auto` and the kiosk's guide as
    `parentProjectId`. The prompt is the Arcade's own (`kioskGamePrompt`: a random recipe, the
    editor's idea as the player's own idea, or the surprise line): no new prompt builder (PP-024).
    The new project joins the end of the shelf at once; guests see it once the run has published it.
  - **Not built — "Migliora" for editors.** An improvement is a workspace turn, whose request is
    assembled in the browser (`startProjectChatTurn`, `workspaceTurnRequest.ts`); building it on the
    server for the kiosk would be a second assembly of the same turn (Rule Zero, PP-024). It needs an
    owner decision: move the turn assembly server-side as the single path, or let the kiosk page reuse
    the workspace assembly. Also, a turn does not republish, so the shelf would keep showing the old
    published version until a publish. The improvement count is stored (0 from the owner screen) and
    shown, but nothing spends it.
  - **Tests:** contracts (`kiosk.contract.test.ts`); api unit (`kioskHelpers.test.ts`) and e2e on
    MongoMemoryServer (`kioskRoutes.e2e.test.ts`: owner screens, slug namespace both ways, public
    read filtering, framing headers, every score refusal, rate limits, editors;
    `kioskEditorRuns.e2e.test.ts`: refused start gives the unit back, owner's run with origin and
    guide, shelf append hidden until published, quota, paused kiosk); web (`kioskFrame.test.ts`,
    `kioskOwnerAndEditor.test.ts`; `components/kiosk` is governed by `uiDesignRules.test.ts`).
  - **Known limits:** in-memory rate-limit counters (one API instance, as the form route); a guest's
    initials are remembered on the device (shared kiosk screens show recent players); no attract loop
    or idle reset; the owner's colours theme the shell only; adding an editor tells the owner whether
    an e-mail has an account (`KIOSK_EDITOR_ACCOUNT_NOT_FOUND`), behind auth and the write limiter.
- **K1 entry points and K2 Kiosk Hub, owner side** (`feat/kiosk-owner-hub`, 2026-12-09), §12.6:
  - **Arcade ▾** (`components/shell/ArcadeMenu.tsx`, in `AppBar`): "Arcade" opens `/arcade` as
    before; the arrow lists Arcade, the 5 most recently updated other kiosks (`arcadeMenuEntries`),
    *Nuovo kiosk*, *Tutti i kiosk*. A row opens that kiosk's Hub; ↗ opens `/arcade` (default kiosk) or
    `/k/{slug}` in a new tab, disabled for a paused kiosk or one without an address
    (`kioskLaunchHref`). On the dashboard the Hub opens in place; elsewhere the bar goes to
    `/dashboard?tab=kiosks&kiosk={id|new}`. Menu items are keyboard reachable (↗ is its own item).
  - **Dashboard Kiosk tab** between Template and Consumi (`components/kiosk/KioskTab.tsx`,
    `KioskCard.tsx`): cards in the project card's language and height (4:3, `auto-rows-fr`, title and
    meta one line each, signals — approvals waiting, access — in a fixed slot), Arcade first, a
    *Nuovo kiosk* placeholder (title + address, then the Hub opens). Hover: QR ▾ (only with an
    address) and *Apri come ospite*. `/dashboard/kiosks` redirects to the tab; the account-menu entry
    is gone.
  - **QR ▾** (`components/shell/QrCodeMenu.tsx`, replaces `KioskQrCode`): public address, beta
    address when there is one, as SVG; copy the public link. On kiosk cards, in the Hub's Info and on
    every published project card. The project list now carries `betaUrl` (`resolveBetaSiteUrl`,
    additive).
  - **Kiosk Hub** (`components/kiosk/KioskHubDialog.tsx`): `ProjectHubDialog`/`ProjectHub` take a
    `sections` prop (sidebar rows + panels); without it the project's sections are unchanged.
    Sections: **Info** (name; address set, change, remove with `slug: null` — Arcade is published by
    giving it one; status; guide project with the G2 candidates; link and QR; delete, not for Arcade),
    **Esperienza** (view, guest view switch, card fields, the six function switches), **Progetti**
    (shelf source; manual shelf add / remove / ▲ ▼; *tutti i miei giochi* shown read-only),
    **Accesso** (*Solo io* / *Anche gli ospiti*, *La approvo io* / *Subito*, monthly creations, spending
    cap, the approval queue with the pending projects' name and picture read from the owner's
    projects), **Crea** (button text and the `create` switch; library Giochi / Siti / Presentazioni;
    the reel editor; *torna all'originale*; the `surprise` switch). Settings controls are shared:
    `components/hub-v2/HubControls.tsx`.
  - **Not shown for kiosks yet:** Brief e stile, Analytics, Costi, Media. The project routes' sandbox
    answers 403 for a kiosk project by design (`projectKinds.ts`), so those sections need their own
    kiosk-aware reads first.
  - **Generator library** (`apps/web/lib/generators/library.ts`, `slides.ts`): Giochi =
    `ARCADE_GENERATOR`, Siti = `SITE_GENERATOR`, Presentazioni = `SLIDES_GENERATOR` (format row
    `slideshow` / `keynote`, then topic, audience, length, style). Picking one saves a copy in
    `settings.generator`. The reel editor (`reelEditor.ts`) always recomposes the copy from the
    original: a reel off leaves the copy and its sentences leave the template lines (the rest of a
    line stays); the format reel stays on; at most `KIOSK_MAX_REELS_ON` reels on; one option at least;
    a locked option stays on. A copy whose id is not in the library cannot be edited (none exist yet).
  - **Approval API:** `POST /v1/users/me/kiosks/:kioskId/pending/:itemId/approve` (`:itemId`, not `:projectId`: that name marks the project-sandboxed routes, `projectPathScope.e2e`) moves the id from
    `pendingItemIds` to the end of `itemIds` in one conditional write (`$pull` + `$addToSet`, only
    while queued and below `KIOSK_MAX_ITEMS`: `KIOSK_SHELF_FULL` 409); the project must still be a live
    project of the owner (`KIOSK_ITEM_INVALID` 400). `…/reject` takes it off the queue and records the
    rejection in `kiosk.rejectedItemIds` (same write; see "Pending items closed" below). Unknown or
    not queued: `KIOSK_PENDING_NOT_FOUND` 404. Repository methods in the "Approval (owner side)" block.
  - **Editor grants retired (owner side):** the editors UI, `/v1/users/me/kiosk-editors*` and
    `ManageKioskEditors` are removed; the `kiosk_editors` data is untouched. The guest side then
    retired `KioskEditorRuns` too (below, K3/K4): no route reads the records any more.
  - **Tests:** contracts `kioskOwnerHub.contract.test.ts`; api `kioskOwnerHub.e2e.test.ts` (approve,
    reject, ownership, shelf limit, address removal and Arcade's address, generator validation,
    `betaUrl`); web `library.test.ts` (library, slides, reel editor) and `kioskHub.test.ts` (menu
    order, launch links, shelf source, links to the Hub).

- **K3 + K4 guest side done** (`feat/kiosk-guest-views`, 2026-12-09; the owner side — Hub, approval
  queue — is a separate branch):
  - **Public read (`ReadPublicKiosk`):** the shelf follows `settings.shelfSource`: `manual` = the
    kiosk's `itemIds` in order; `allGames` = every live project of the owner with a game preset
    (`ARCADE_GAME_PRESET_IDS`, the Arcade's filter) and a live, unblocked deployment, newest first,
    at most `KIOSK_MAX_ITEMS`. An item in `pendingItemIds` is never returned, nor scored. The optional
    card fields are read and sent only when `cardFields` shows them: `author` (the owner's first and
    last name, never the e-mail), `publishedAt` (`date`, the live deployment's date), `record` (best on
    the default board, only for an item with a leaderboard), `isNew` (`newBadge`, published in the
    last 7 days), `costEur` (`cost`, the ledger's total for the project).
  - **Guest creation (critical tier):** `POST /v1/kiosks/:slug/guest-proposals` (Sorprendimi:
    `{values, seed, uiLanguage?, proposalTicket?}`; the server builds the request with the kiosk's
    generator, `generatorProposalPrompt`, and runs the Guided prefill's `proposal` variant as the
    owner), `POST /v1/kiosks/:slug/guest-runs` (`{values, brief, surprised, proposed, uiLanguage?,
    proposalTicket?}`: the composer's state, never a prompt; the server composes the prompt with the
    kiosk's generator through the contracts' `generatorRun`, the one composition the web composer uses
    too, and pins the preset of the format row; started through `StartVibeBackgroundRun` with
    `userId = owner`, `origin {kioskId, guest: true}`, `generationMode: auto`, the kiosk's guide as
    `parentProjectId`), `GET /v1/kiosks/:slug/guest-runs/:runId` with the ticket in `X-Kiosk-Ticket`
    (the phase only: `working`, `pending` while queued, `ready` only when guests see the item —
    resolved as the public read resolves it —, `rejected` only when recorded, `unavailable`, `failed`,
    and the title: the proposal's while it is made, then the brief's). `KioskGuestCreation`
    holds the rules; refusal codes are `KIOSK_GUEST_*` (contracts, "Guest creation" block).
  - **Placement and publishing (review fix, 2026-12-09):** the run's project (the proposal's draft,
    or a new draft) is placed before the run starts: publish mode `approve` puts it in
    `pendingItemIds`, `immediate` appends it to a hand-picked shelf (an automatic shelf needs no
    placement). No room → `409 KIOSK_GUEST_QUEUE_FULL`, nothing started, the count given back. In
    `approve` the run is started with publishing held (`input.publish: false`, set by the server
    only; the publishing step then publishes nothing and the run ends `done`): an unapproved or
    rejected creation is never published, so it can appear on no shelf, automatic ones included.
    The owner's approval publishes the project's active version through `PublishProject` (the
    dashboard's publish, auto slug) and only then moves it to the end of a hand-picked shelf (or just
    off the queue on an automatic shelf, whose size is not the hand-picked list's); a refused publish
    leaves it queued and answers `409 KIOSK_APPROVAL_PUBLISH_FAILED` with `details.reason`.
    `immediate` publishes as any Vibe run.
  - **Owner inside the kiosk:** `POST /v1/background-runs` with `kioskId` (owner only, kiosk active):
    the normal start without guest caps, origin `{kioskId, editorUserId: owner}`, the kiosk's guide,
    appended to a hand-picked shelf.
  - **Ledger attribution:** ledger rows had a `kioskId` field nothing filled. `costAttribution.ts`
    (AsyncLocalStorage) now stamps `kioskId` (and the actor) on every row written inside a kiosk run
    (the worker wraps `engine.process`) or a guest proposal, in the one writer
    (`CostTransactionService`). A guest's work (the run of an `origin.guest` run, a guest proposal)
    also stamps `kioskGuest: true`; `sumCost({kioskId, kioskGuest: true, since})` reads the guests'
    monthly spending, so the owner's own runs inside the kiosk are not the guests' budget.
  - **Web:** `/k/[slug]` shows the Arcade view (`ArcadeLibrary` fed by the items through
    `kioskItemAsProject`, the kiosk's functions as `features`, never improve or saves) or the
    Libreria view (`KioskShelf` in the ProjectCardV2 look, the card fields, arrows and gamepad); the
    switch only with `guestCanSwitchView`. Crea (guests when `guestCanCreate`, or the signed-in owner)
    is in the header, the first card and the Arcade composer, with `createLabel` or "Crea nuovo" and
    `experience.generator ?? ARCADE_GENERATOR`; a banner follows the run ("Andy lo sta preparando",
    then one line per server phase — waiting for approval, on the shelf, not approved, done but not
    on the shelf, failed: `kioskGuestRunBanner`), tickets kept in `sessionStorage`. The
    reels are `ArcadeReels`, driven by a `GeneratorConfig` (the Arcade's prompt stays byte-identical:
    golden test). `/arcade` reads `GET /v1/users/me/kiosks/default` for functions, generator and
    button text, and falls back to today's behaviour on error. Sorprendimi now sends the player's text
    as the seed (`composerProposalPrompt`) and offers "↩ Ripristina il mio testo".
  - **Retired:** the editors' `GET /v1/kiosks/:slug/viewer`, `POST /v1/kiosks/:slug/runs`,
    `KioskEditorRuns`, `KioskEditorBar` and `kioskGamePrompt`. The `kiosk_editors` records are kept
    untouched and are served by no route (the owner's `/v1/users/me/kiosk-editors*` routes went with
    the owner side, above); only the account deletion removes them. The collection is dropped after
    the owner confirms the deletion (ACCOUNT_HUB_AND_PROJECT_TREE.md §5).
  - **Security notes:**
    - Guards in front of any work, in this order: per-IP limit (proposals 20/h, runs 5/h), per-kiosk
      limit (120/h, proposals and runs together, keyed by slug), path shape, JSON only (415), an app
      Origin or Referer (403), a 16 KB body (413), a strict envelope (400), a honeypot `hp` (202,
      nothing done). Refusals answer a code, never what was sent; logs carry slug and code only.
    - Then `KioskGuestCreation`: the kiosk must be active, access `guests`, `create` on (Sorprendimi
      also needs `surprise`); every reel value must be an option of the kiosk's generator (an
      unknown reel or option → `400 KIOSK_GUEST_INVALID`; a free `prompt` or `presetId` field is
      refused by the strict envelope); the preset only from the generator's format row; the monthly
      spending cap from the guests' ledger rows (`kioskGuest`) carrying the kiosk's id since 00:00
      Europe/Rome of the first of the month (proposals count; UTC until C2, R1 closed 2026-12-11);
      the **per-network daily cap** (C2, `KIOSK_GUEST_IP_DAILY_CAP_EUR`, default 0 = off, since a
      totem or a school behind one NAT is one network; TODO: a per-kiosk override of the installation
      value):
      the guest rows carrying the network's `guestIpKey` (a day key: HMAC of the Rome day and the
      network as the rate limiter groups it, under a key derived for kiosk guests; never the IP) since 00:00 Europe/Rome, across kiosks; the owner's prepaid
      credit before a run is queued; the monthly count reserved atomically on the kiosk
      (`kiosk.guestUsage {month, creations}`, Rome month, one conditional update) and given back
      when the start is refused. A 429 from the run start (the owner's runs in flight) reads
      `KIOSK_GUEST_BUSY`, never the owner's limits.
    - **Refusals at a cap or for credit (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.8):** each
      writes one zero-cost `rejected` ledger row on the owner (`meta.rejectionReason`:
      `rejected_kiosk_spend_cap`, `rejected_ip_spend_cap`, `rejected_kiosk_quota`, or the spend
      gate's reason) carrying the kiosk and the guest's `guestIpKey`. The guest reads only
      `503 KIOSK_GUEST_UNAVAILABLE`, «Il servizio è momentaneamente non disponibile, riprova più
      tardi.», never that the operator ran out (`KIOSK_GUEST_QUOTA_REACHED` and
      `KIOSK_GUEST_SPEND_CAP_REACHED` are no longer sent). The owner gets the real reason as a
      notification (`kiosk_guest_refused`), at most one per kiosk and reason per hour (`notification_throttles`).
      The in-memory rate limiters write no row.
    - **The spending caps are soft, the count is hard:** the caps are checked at each start and
      proposal, against what the ledger holds then; runs already in flight keep spending, so a month
      may close above the cap by what those runs cost. The monthly count of creations is reserved
      atomically and never exceeded: it bounds what guests can start.
    - Drafts: a proposal creates (or reuses) an owner draft named "Vibe draft — …", tracked in
      `kiosk.guestDrafts` with a 30-minute expiry **before** the paid call. A run takes it only with
      the signed ticket the proposal returned (HMAC-SHA256, key derived from `EXPORT_JWT_SECRET`,
      bound to kind, kiosk, id and expiry, compared in constant time) and only once (atomic pull). A
      failed proposal removes its draft at once; an expired one is removed on the kiosk's next guest
      request or read, through the guarded discard (never a project with a version, never a guide).
      When the owner pauses the kiosk, takes its address away or deletes it, every draft goes at
      once, through the same discard. No prompt, of a proposal or of a run, ever comes from the browser.
    - Scores: submit and leaderboard read honour the kiosk's `leaderboards` function on the server
      (off → `403 KIOSK_LEADERBOARDS_OFF`); pending items are never scored nor listed.
    - Public read load: `GET /v1/kiosks/:slug` has a per-kiosk limit (600/min, any IP) besides the
      per-IP one; an automatic shelf is cut to the newest `KIOSK_MAX_ITEMS` games before any
      deployment or version is read.
    - Hub shelf edits carry `itemIdsBase` (the shelf they were made on): the PATCH writes only while
      the stored shelf still equals it (one conditional update), else `409 KIOSK_SHELF_CHANGED` and
      the Hub reloads the kiosk, so a guest's item appended meanwhile is never overwritten. A PATCH
      without `itemIdsBase` keeps the old last-write behaviour.
    - Run tickets (24 h) only read the phase and title of that run of that kiosk; a run of another
      kiosk or an owner's run answers 404. The ticket travels in the `X-Kiosk-Ticket` request header,
      which no access log format prints (morgan's and nginx's print the URL, Referer and User-Agent
      only). `?ticket=` is still read for one release, for pages opened before (the header wins);
      the API's access log prints it as `ticket=[redacted]` (`accessLog.ts`, `:safe-url`), while
      nginx's `main` format still prints the full request line: to remove with the parameter.
    - Known limits: in-memory rate-limit counters (one API instance); a guest's ledger rows written
      before `kioskGuest` existed do not count toward the cap.
  - **Tests:** api `kioskGuest.e2e.test.ts` (allGames shelf, card fields only when on, no pending
    item or score, every refusal, honeypot, preset, forged and reused tickets, quota, spending cap,
    concurrent reservation, pending vs immediate, drafts removed, progress view, owner's start, ledger
    attribution); `kioskRoutes.e2e.test.ts` (editor routes retired, grants kept); web
    `kioskGuest.test.ts` (adapter, gating, view, errors, stored runs), `library.test.ts`, golden.

- **Pending items closed** (`fix/kiosk-pending-items`, 2026-12-09). The open points of the K1–K4
  review, as built; no new prompt path (PP-024..029), no migration (a missing field reads as empty):
  - **"Rejected" is recorded, not inferred.** `POST …/pending/:itemId/reject` pulls the id from
    `pendingItemIds` and pushes it onto `kiosk.rejectedItemIds` in the same conditional write
    (`$push` with `$slice: -KIOSK_MAX_REJECTED_ITEMS`, 100: the newest kept; a run ticket lives a
    day, so only recent rejections are ever asked about). An approval pulls the id from that list.
    A guest's run reads `rejected` only when its project is in it (`guestRunPhase`); an approved
    item the owner later takes off the shelf, or one gone, reads `unavailable`; put back on the
    shelf it reads `ready` again. The list is internal (not in `KioskDto`).
  - **Run ticket in a header.** See the security notes above: `KIOSK_GUEST_TICKET_HEADER`
    (contracts), read by the route before the deprecated query parameter, allowed by CORS
    (`allowedHeaders`), sent by `getKioskGuestRun` (web). Remove `?ticket=` in the next release.
  - **/arcade knows its runs by the default kiosk's id.** `BackgroundRunDto.kioskId` carries a
    run's `origin.kioskId` (the owner's own list only). `/arcade` starts its runs (and "Riprova")
    with `kioskId` = the default kiosk's id while that kiosk is active, through the owner's kiosk
    start (`KioskGuestCreation.ownerStart`); `isArcadeRun` (`arcadeRecipe.ts`) matches a run by that
    id, and by `ARCADE_PROMPT_PREFIX` only for a run without a kiosk (older runs, a paused or
    unreadable default kiosk). A run of another kiosk is never the Arcade's, whatever its prompt.
    Since inside a kiosk the kiosk's guide applies when the request names none, the "Linee guida"
    choice is now sent explicitly: `parentProjectId: null` (newly accepted by
    `createBackgroundRunSchema`) means "Nessuna" and the kiosk's guide is not applied over it.
  - **Retired i18n keys.** `kiosk.owner.*`, `kiosk.editor.*`, `kiosk.status.*` and
    `kiosk.runStatus.*` (the owner panel and editor bar retired in K2/K3) removed from `it.json` and
    `en.json`; a web test checks that every kiosk key the code names exists in both languages.
  - **Guest runs "being written" in the Arcade view.** The run state DTO stays minimal (`runId`,
    `phase`, `title`), read only with the run's ticket, so a page lists only the runs it started.
    A guest proposal now names its draft after the proposed title (as `/arcade` names its own;
    the run renames it from the brief later), so `title` is known while the run is made. The page
    keeps each run's start time in its `sessionStorage` entry; `kioskGuestRunsAsWriting` turns the
    working runs into the `BackgroundRunDto` rows `ArcadeLibrary` reads as `writing` (title, a
    progress estimated over `KIOSK_GUEST_RUN_EXPECTED_MS` from that start; no prompt, cost or
    project). In the Arcade view the banner leaves working runs to those rows.
  - **Kiosk controls screen = the Arcade's.** `components/arcade/ArcadeControls.tsx` (extracted from
    `/arcade`, which now uses it too): keyboard and default gamepad bindings, connected pads, remap
    one action at a time (`lib/arcade/remap.ts`) and reset. Bindings are stored per device in
    `localStorage` (`gamepad.ts`), shared by `/arcade` and every kiosk on that browser; nothing on
    the server. The gamepad stops driving the page while a pad is remapped.
  - **Tests:** api `kioskGuest.e2e.test.ts` (rejection recorded and bounded, approved-then-removed
    reads `unavailable`, header and legacy query, CORS preflight, both access log formats never
    print the ticket, the proposal's title while working, `kioskId` on the owner's run and in the
    list, `parentProjectId: null` inside a kiosk); web `kioskPendingItems.test.ts` (header client,
    writing rows, stored start time, `isArcadeRun`, remap steps, kiosk dictionary).
  - **Open questions:** none left from K1–K4. Still open by design: "Migliora" for editors/guests
    (above). The Hub's Brief/Analytics/Costi/Media sections for kiosks: done, below.
- **Hub project sections for kiosks** (`feat/kiosk-hub-project-sections`, 2026-12-09). The Kiosk
  Hub gains a second group, *Progetto*: Brief e stile, Media, Analytics, Costi. They are the Project
  Hub's own components (`HubBriefTab`, `HubMediaTab`, `HubCover`, `HubAnalyticsTab`, `HubCostsTab`) on
  the kiosk's id, specialised by props; `lib/kiosk/kioskHubSections.ts` holds the section list and the
  pure gating (web test `kioskHubSections.test.ts`).
  - **Routes accept a kiosk explicitly.** `createKioskAwareSandboxMiddleware` (same header, path and
    owner checks as the artifact sandbox) resolves the project of either kind through
    `ProjectRepository.findIdentityForUser` and sets `req.sandbox.kind`. Only these routes use it:
    moodboard GET/PUT, cover PUT, assets (upload, URL, list, read, update, delete, download,
    web-reference read/screenshot), every `/brand-assets` route, `/analytics/visits`,
    `/analytics/events`, `/analytics/kiosk`, `/cost` and `/cost/transactions`. Everything else keeps
    the artifact sandbox, so reading a kiosk as a project, the workspace (conversation, chat-preview),
    image generation, publish, export and duplicate still answer 403 (e2e
    `kioskHubSections.e2e.test.ts`). The repository's artifact filter (`projectKinds.ts`) is
    unchanged.
  - **Brief e stile: the kiosk is the guide of what is created in it** (decision, 2026-12-09). A
    project created inside a kiosk (a guest's run, the owner's run with `kioskId`, a guest proposal's
    draft) gets `parentProjectId` = the kiosk's id, no longer the kiosk's guide project. The one
    resolver, `ResolveGuideContext`, chains: when the guide is a kiosk with a guide project of its
    own, the two moodboards merge field by field (`mergeGuideMoodboards`: the kiosk's own brief,
    audience, notes and each tag list win; what it leaves empty comes from its guide project), and
    the GUIDELINES block names the kiosk. The brand chain reads `guideProjectIds` in order — account,
    the kiosk's guide project, the kiosk, the project — so the kiosk's brand outranks its guide
    project's. Resolution order: the kiosk's own → its guide project → the account → the platform.
    No new prompt builder or path (PP-024–029): the same block reaches the brief and every
    generation, and `withGuideStyle` the image prompts. `assertGuide` accepts a kiosk as a project's
    guide, refuses it as a kiosk's own guide (`GUIDE_INVALID`). Limits: `/arcade` sends its "Linee
    guida" choice explicitly (a project, or `null` for "Nessuna"), and an explicit choice still wins
    over the kiosk; deleting a kiosk leaves its projects without guidelines, as deleting a guide does.
    Tests: `ResolveGuideContext.test.ts` (merge, chain order), `VibeBackgroundRun.e2e.test.ts` (a run
    in a kiosk carries the kiosk's brief and brand and its guide project's style, in the brief call and
    the generation), `kioskGuest.e2e.test.ts` (the kiosk as `parentProjectId`).
  - **Sorprendimi follows the kiosk's theme** (owner report, 2026-12-09: a kiosk guided by a social
    cooperative's café site proposed an unrelated game). Three gaps, fixed: (1) the owner's proposal
    on `/k/{slug}` sent the kiosk's *guide project* as `parentProjectId`, so the kiosk's own brief was
    skipped and a kiosk without a guide project cleared the guidelines (`null`); it now sends the
    kiosk's id, as the guest's draft and the run already do. (2) From a guide made with Vibe only the
    brand name, audience, visual direction, style and exclusions passed: what the site is about
    (`[CONCEPT]`) now passes too (`guideBriefText`), the goal, CTA, structure and contents still do
    not. (3) The block's own rule ("the request wins for the content") let a reels draw replace the
    theme: the proposal, when GUIDELINES follow, adds `PROPOSAL_GUIDELINES_RULE` (the idea belongs to
    their world; the reels vary genre, mechanics and mood inside it). Same prompt, same resolver
    (PP-024/025). The run that follows already had the kiosk as guide (guest start, `ownerStart`).
    Test: `VibeBackgroundRun.e2e.test.ts` (owner's prefill and guest proposal in a kiosk with a guide
    made with Vibe carry its concept and the rule, never its CTA).
  - **"In sviluppo": the owner's work in progress on the shelf** (owner report, 2026-12-09). The
    public read shows only live versions, so the owner did not see what they were developing in the
    kiosk. `GET /v1/users/me/kiosks/:kioskId/in-progress` (`ReadKioskInProgress`, owner only: another
    account or an unknown id answers 404, no session 401) lists the kiosk's projects — created in it
    (`parentProjectId` = the kiosk) or on its shelf (the hand-picked list, or every game on an
    "allGames" shelf) — whose active version guests do not see: `draft` (never live) or `update`
    (live, a newer version since). Never a guest creation waiting for approval (the Hub's queue) or
    rejected, a project without a version (a proposal's draft, a run still writing: the run banners
    show those), or an admin-blocked one; at most `KIOSK_MAX_ITEMS`, newest version first.
    `KioskInProgressItemDto` is its own type: `KioskPublicDto` is unchanged and guests never call the
    route. The Libreria view (`KioskShelf`) shows them after Crea and before the published items with
    the same card (`KioskShelfCard`, prop `inProgress`): a "In sviluppo" badge, the state line, a
    dashed border, none of a published game's fields; it opens `/workspace/{id}`. The page asks only
    once it knows the visitor is the owner, and refreshes with the shelf. Editors were retired
    (§12.1.9), so the owner is the only account with creation rights on a kiosk. The Arcade view
    shows the same items (2026-12-10): `ArcadeLibrary` takes `drafts` and `onOpenDraft` (optional,
    passed by the page for the owner only), and lists them as rows of their own kind (`draft` in
    `buildArcadeRows`, after the runs and before the games, under an "In sviluppo · n" separator) with
    the same badge and state line, a dashed gold mark and a detail pane whose action opens the
    workspace; A, START, Enter or a click on the focused row open it (`arcadeRowIntent`), never a game,
    and the selection follows the row across refreshes (`keepSelection`). Tests:
    `kioskGuest.e2e.test.ts` (owner sees draft and update, not the queue, a versionless draft or
    another kiosk's; stranger 404; public read unchanged), web `KioskShelf.test.tsx`,
    `kioskGuest.test.ts`, `library.test.ts` and `ArcadeLibrary.test.tsx`.
  - **Media:** the kiosk's library (logo, mascot, any image) is the project media of the kiosk's id.
    The cover is the project document's `coverAssetId` (set only through the kiosk-aware cover route,
    which passes the kind to `setCover`), exposed as `KioskDto.coverAssetId` for the kiosk card and,
    later, the attract screen (the public DTO is unchanged for now). `HubCover` without "Genera"
    (`allowGenerate={false}`): image generation is an artifact's.
  - **Analytics:** the kiosk page sends a beacon (`POST /v1/kiosks/:slug/beacon`,
    `kioskBeaconRoutes.ts`, text body ≤ 256 bytes, always 204): `{t:"visit"}` once per page load and
    `{t:"play",i}` when a guest opens an item. Same anonymous counters as published sites
    (`SiteVisitCounter`, `SiteEventCounter` with the item id as the "page"), keyed on the kiosk's
    project id and `publishId` `kiosk-<id>`; dropped when not from an app page, for an unknown or
    paused kiosk, or for an item guests cannot open; `?from=andy` counts as internal; per-IP rate
    limit, flushed every minute and on SIGTERM. `GET /projects/:id/analytics/kiosk`
    (`KioskActivityReport`, `MongoKioskActivitySource`) adds plays per game, guest creations (this
    month's proposals — a counter `kiosk.guestUsage.proposals` — and runs, run outcomes, pending,
    approved, rejected), the owner's runs in the kiosk, and leaderboard entries per item
    (`source.kioskId`). A kiosk without a public page (the personal Arcade, a paused kiosk) says that
    visits and plays are not counted.
  - **Costi:** `/cost` and `/cost/transactions` on a kiosk read the rows with `projectId` or `kioskId`
    = the kiosk (`ProjectCostRows.withKioskRows`), so the owner's runs inside it and the guests'
    spending show; guest rows are marked (`kioskGuest`). The summary adds `kiosk`
    (`KioskCostMonthDto`, `readKioskCostMonth`): month to date, guests vs owner, against the guests'
    monthly spending cap and creation count (the same ledger scope the caps enforce), with a link to
    `/dashboard/reports/costs/[period]`.

- **Step B, physical totem** (`feat/kiosk-totem`, 2026-12-09), §6 step B and §10.3:
  - **Third-level address.** In subdomain mode a kiosk with a slug has `https://{slug}.{publicDomain}`
    (with `publicPort`, short links on 443, as sites: `resolveKioskPublicUrl` in
    `publicSiteAddress.ts`), returned as `KioskDto.publicUrl` (null in path mode, without a slug,
    for a label in `reservedLabels`, or when `CORS_ORIGIN` names no https app origin). Every
    `*.{publicDomain}` request already reaches the API with its Host (PUBLISHED_SITE_ADDRESSES.md);
    the API's site-host route looks the label up as a site first and, only when no site holds it,
    as an **active** kiosk (`ReadPublicKiosk.kiosk`: paused kiosks and blocked owners have none).
    The kiosk host answers `GET /` with `302` to `{app https origin}/k/{slug}` (`kioskHostRedirect`,
    `Cache-Control: no-store`; nothing of the request — path, query, Host — shapes the target, so it
    is no open redirect). Any other path on that host is 404 (the site-host gate is unchanged: no
    `/v1`). **Decision: the kiosk page is not served on the kiosk host.** It runs on the app origin,
    which is the origin published games allow as a framer (`frame-ancestors`), the origin the
    kiosk's score and guest routes accept (Origin/Referer check), the origin CORS knows and the one
    where the owner is signed in (owner preview, Crea without guest caps). Serving it on
    `{slug}.{publicDomain}` would need a framing rule for every site host, CORS and Origin
    exceptions per kiosk host, and a proxy that tells kiosk labels from site labels; the redirect
    needs none of these. Path mode keeps `/k/{slug}` only. Slugs: one namespace with sites, checked
    both ways (`isPublicSlugTaken`), reserved names (`SLUG_BLACKLIST`, publishId shape) are never
    slugs; a publishId label is never looked up as a kiosk.
  - **Address in the Hub and QR ▾:** with a third-level address, Info shows it as the link (copy)
    and `/k/{slug}` as "Nell'app"; QR ▾ (Hub and kiosk card) draws the third-level address as the
    public QR and `/k/{slug}` as the second one (`kioskShareLinks`, `QrCodeMenu.betaLabel`).
  - **PWA:** `app/k/[slug]/layout.tsx` links `/k/{slug}/manifest.webmanifest` (route: the kiosk's
    title read from `GET /v1/kiosks/:slug` at `API_INTERNAL_URL`, the slug when that fails;
    `display: "fullscreen"`, `start_url` and `scope` `/k/{slug}`, background and theme `#0f1117`
    from the design tokens) and the platform icon (`/k/{slug}/icon/svg`, PNG 192 and 512 rendered
    from the same SVG with `next/og`; the 512 also as `maskable`), plus iOS home-screen settings.
    **No service worker**: current Chromium browsers install without one and Safari never needed
    one; nothing of the API is cached (`lib/kiosk/kioskPwa.ts`).
  - **Totem settings** (`kioskSettingsSchema.totem`: `enabled` false, `attractAfterSec` 60 in
    15–600, `resetAfterMin` 3 in 1–30, `wakeLock` true; a kiosk stored before reads as off through
    `kioskSettingsOf`; patched as a whole object), edited in **Esperienza → Modalità totem** with
    `HubSwitch` and `HubTextSetting`; sent to guests in `KioskExperienceDto.totem`.
  - **On the page** (`/k/[slug]`, both views, guests and the signed-in owner alike;
    `lib/kiosk/kioskTotem.ts` rules and timer, `useKioskTotem.ts`, `components/kiosk/KioskTotem.tsx`):
    on the shelf, no input for `attractAfterSec` → **attract screen** (the shelf's covers through
    `KioskItemCover`, extracted from the Libreria card, title, synopsis, the kiosk's name, "Tocca o
    premi un tasto per giocare"; movement only under `motion-safe`); its click, any key, mouse
    movement or gamepad press ends it, and that input does nothing else. In a game, a leaderboard,
    the controls screen, the Crea composer or the Arcade view's composer/sheet
    (`ArcadeLibrary.onBusyChange`), no input for `resetAfterMin` → a **10-second countdown**
    ("C'è ancora qualcuno?", Continua), then everything closes (`ArcadeLibrary` handle `reset()`
    drops the composer's text and reels; the GeneratorComposer unmounts; the owner's proposal draft
    is discarded as on close) and the kiosk's own view comes back. **Fullscreen** button in the
    Libreria header and in the Arcade view's top bar; a totem stays full screen when a game is left.
    An **install hint** (the browser's install prompt when offered) while the page does not run as
    an installed app. **Screen Wake Lock** while totem mode and `wakeLock` are on, taken again when
    the page becomes visible.
  - **Input the page sees:** keys, pointer, touch, wheel and mouse movement on the page, the gamepad
    (the page's polling), every game message except the `alive` heartbeat, and focus moving into the
    game's frame. Keys and touches inside a running game stay in its cross-origin frame and are not
    seen: the countdown is the check (keys come back to the page while it shows; any input keeps
    playing). A game that sends nothing for `resetAfterMin` while played only by touch shows the
    countdown once per period.
  - **Tests:** contracts `kioskTotem.contract.test.ts`; api `publicSiteAddress.test.ts` (address,
    host → kiosk) and `kioskTotem.e2e.test.ts` (redirect, other paths and `/v1` refused on the
    host, site and publishId labels, reserved label, paused kiosk, port, namespace, settings saved,
    validated and read as off when missing); web `kioskTotem.test.ts` (phases, the watcher with fake
    timers, Hub helpers, share links, manifest, icon sizes).
  - **Not built:** a kiosk's own logo as app icon (the brand logo defect above); per-device totem
    settings; `/arcade` (the owner's console) has no totem mode — a kiosk with an address is the
    totem.

**2026-12-09 — defaults of a new kiosk:** every function on (leaderboards, Sorprendimi, Crea, improve, saves, controls), so a kiosk is demo-ready; guests still create only once Accesso is set to "Anche gli ospiti". The Sorprendimi switch says what it costs (one light call to Andy per roll, a few cents, counted in the guest spending cap).

## 12. Kiosk Hub and one experience (owner, 2026-12-09) — proposal

Owner's review after trying the MVP in production. The kiosk guest page looked like the project
dashboard, not like Arcade; the owner screens are a separate page with their own look. The direction:
**one experience, one set of components, one data model**. Reference mockup:
[docs/design/kiosk-2026-12/kiosk.html](../design/kiosk-2026-12/kiosk.html) (views: dashboard tab
Kiosk, Kiosk Hub, guest view in both modes).

### 12.1 What the owner asked

1. **Name:** "Kiosk" everywhere in the interface, never "Chioschi".
2. **Arcade is inside Kiosk.** Arcade is the account's **default kiosk**: personal, always present,
   with every function on. It is configured from the same Kiosk Hub as any other kiosk.
3. **Entry points:**
   - the app bar's *Arcade* becomes a **split button**: a click on *Arcade* starts Arcade as today;
     the arrow opens a menu with Arcade, the 5 most recent kiosks, *Nuovo kiosk* and *Tutti i kiosk*.
     **One rule for every row:** a click opens that kiosk's Kiosk Hub; the **↗ icon** on the right
     starts the kiosk in a new browser tab (disabled for a paused kiosk). The bar stays at six
     controls;
   - the **dashboard gets a Kiosk tab**, after Template and before Consumi, with the kiosk cards and a
     *Nuovo kiosk* placeholder card. **Cards have one uniform height**, as project cards: title on one
     line and meta on one line, both truncated; signals in a fixed slot. It replaces today's separate `/dashboard/kiosks` page.
4. **A kiosk is a super-project.** Its home is the **Project Hub, declined for kiosks** (Kiosk Hub):
   the same dialog and sidebar. The kiosk-only sections are Esperienza, Progetti, Accesso and
   Crea (§12.7). Info, Brief e stile, Analytics, Costi and Media are the project sections, reused.
   A kiosk has its own brief, or inherits one from a guide project, like any project.
5. **A click on a kiosk card opens its Kiosk Hub**, the only place to edit. No summary expands in
   place. On hover the card shows quick actions only: **QR ▾** (public address or beta address, as SVG;
   copy the public link) and *Apri come ospite*. Arcade, which is personal, has no QR.
   **The same QR ▾ goes on every published project card** in the dashboard: one shared QR component
   (today's `KioskQrCode`, generalised), fed by the deployment's `publicUrl` and `betaUrl`
   ([PUBLISHED_SITE_ADDRESSES.md](../guides/PUBLISHED_SITE_ADDRESSES.md)).
6. **Two guest views** for the same shelf, chosen in Esperienza (the view the kiosk opens with):
   - **Arcade:** **today's Arcade shelf view, unchanged** (covers, pause menu, initials and
     leaderboard, gamepad and keyboard). No visual redesign: the kiosk only feeds it its shelf and
     which functions are on;
   - **Libreria:** a grid of cards like the dashboard, also navigable by arrows and gamepad.

   An optional switch lets the guest change view inside the kiosk. It appears only when the owner
   turns it on and when the Libreria view is fully usable with controller and keyboard.

   **The card fields shown are configurable:** cover and title are always shown; description, tags,
   record, author, the NUOVO badge, cost and date can each be switched on or off.
7. **Arcade's functions become per-kiosk switches:** Classifiche, Sorprendimi, Crea un gioco, Migliora
   questo gioco, Salvataggi, Comandi e gamepad. Arcade is the preset with all of them on. Another kiosk
   can, for example, keep Sorprendimi and leave Classifiche off. The leaderboard does not define a
   kiosk (already decided in §1).
8. **Creating in a kiosk (§12.7):** the call to action is configurable (default *Crea nuovo*); the
   kiosk's reels come from a generator (§9.2) it picks from a library and edits; Sorprendimi draws
   from them. In the Libreria view, *Crea nuovo* opens a popup with the same reels.
9. **Access, simplified for now:** *Solo io* or *Anche gli ospiti* (guests create at the owner's
   expense, within a monthly count and a spending cap per kiosk, with optional approval before
   publishing). **No editor level, no registration.** Per-person access (*Su invito*) arrives with
   the members of generated apps (see 12.3). The editor grants built in G3 are retired in K1.

### 12.2 Reuse map (what each piece is built from)

| Piece | Built from | Change |
|---|---|---|
| Kiosk tab of the dashboard | `DashboardTabs`, `ProjectCardV2` | new tab; the card takes a cover collage and a mode badge |
| Kiosk Hub | `ProjectHubDialog`, `ProjectHub`, `HubSidebar`, settings rows | sections list as a prop (project vs kiosk) |
| Info, Brief e stile, Analytics, Costi, Media | the Hub sections | read a kiosk as a project |
| Progetti section | the list rows of *Dati → Moduli* | reorderable shelf, "Nuovo progetto nel kiosk" opens Vibe with the kiosk's guide and templates |
| Arcade view | `ArcadeLibrary`, `ArcadeSheets`, pause menu, initials entry: **unchanged look** | fed by the kiosk shelf instead of the account's game list; functions read from the kiosk |
| Libreria view | `KioskShelf` grid → `ProjectCardV2` look, with the Arcade input layer (arrows, gamepad) | card fields from the kiosk configuration |
| Sorprendimi, Crea, Migliora | the existing Arcade flows and the one run-start path (`StartVibeBackgroundRun`) | no new prompt path (PP-024..029) |
| Costs | the cost ledger (`kioskId` and `actorUserId` already on every row) | none |
| Address | `publicSlugNamespace` | none |
| QR ▾ on kiosk and project cards | `KioskQrCode` → a shared `QrCodeMenu` (`uqr`) | public or beta address, from `publicUrl` / `betaUrl` |

### 12.3 Pending analyses this joins (AGENTS.md, spec-first point 6)

- **Members of generated apps** ([PROJECT_DATA_STORE.md](PROJECT_DATA_STORE.md) §10.2, phase D5):
  sign-in by e-mail link or code, one membership per project, no single sign-on. This is the
  "User SDK" for kiosks, the Project Hub and generated apps alike. Kiosk *Su invito* waits for it
  and does not get its own user system.
- **Style card and brand assets** ([STYLE_CARD_AND_BRAND_ASSETS.md](STYLE_CARD_AND_BRAND_ASSETS.md)):
  the kiosk's brief, style and brand inheritance is the same card (platform → account → guide →
  project). Kiosk logos and characters need S1–S2 (usable brand images).
- **One modular prompt pipeline** ([PROMPT_FLOW_MAP.md](../architecture/PROMPT_FLOW_MAP.md)):
  *Migliora* for guests needs the workspace-turn request assembled on the server. That is a step of
  the pipeline migration, not a kiosk-only builder.
- **Generators** (§9.2): the templates of a kiosk are generator records, not a new catalogue.

### 12.4 Data model: a kiosk is a project (owner, 2026-12-09)

**Decision.** A kiosk *is* a project, of type `kiosk`: a super-project. In Andy a project is a thing
with an identity (name, brief, style, brand, guide, media, cover), an owner and its permissions, an
address, analytics and costs. What differs between projects is their **content**: a site has
generated versions, a game has generated versions and the SDK, **a kiosk has a shelf of other
projects and its configuration**. Arcade games are already projects told apart by their preset; the
kiosk is told apart by its type.

A *companion project* (a kiosk record plus a hidden project) was considered and dropped: two records
for one thing, and the hidden project would still need the same exclusions as a project type.

What it means in the code (evolution, not rebuild):

- **Data:** `Project.kind?: "kiosk"` (absent = every project of today) and `Project.kiosk`, the kiosk
  configuration: slug, status, view, guest switch, card fields, functions, access, limits, templates,
  shelf and shelf source. The guide is the project's `parentProjectId` (one field).
  The `kiosks` collection is merged into it: **1 kiosk in production, 0 editors** (read 2026-12-09),
  so the migration is one record. Slug uniqueness keeps sharing the published-site namespace through
  an index on `kiosk.slug`.
- **Permissions:** ownership, sandbox and soft delete are the project's, unchanged. Deleting a kiosk
  deletes its project, never the projects on its shelf.
- **Lists:** they pass through few points (`listForUser`, the admin list). The dashboard sorts
  projects into tabs by type, as Arcade already filters its games by preset; the admin list shows the
  type.
- **Artifact actions:** generating, publishing, exporting or opening the workspace on a kiosk project
  are refused by one guard (`assertArtifactProject`) in those use cases; the web app opens the Kiosk
  Hub instead of the workspace.
- **Hub sections:** Info, Brief e stile, Media, Analytics and Costi work on the kiosk's project id as
  they are. Costi also adds the rows that carry the kiosk's id (runs started from it). As built (§11):
  their routes accept a kiosk explicitly (kiosk-aware sandbox); Info is the kiosk's own section.
- **Arcade:** the account's default kiosk project (`kiosk.isDefault`, no slug, personal), created the
  first time its Hub is opened. Shelf source *automatic: all my games* (today's `isArcadeProject`
  filter); other kiosks use a hand-picked shelf.

### 12.5 Coherence review: the proposal on today's system (2026-12-09)

Read against the code as released in 2026.12.09.1. The rule: evolve what exists, rebuild nothing.

| Proposal | Exists today | Evolution | Size |
|---|---|---|---|
| Libreria view | **It is today's kiosk page**: `/k/[slug]` with `KioskShelf`, already navigable with arrows and gamepad, plus the Arcade pause menu and leaderboard sheet. It is the "dashboard-like" view the owner saw | card fields from the kiosk; nothing else | S |
| Arcade view | `ArcadeLibrary` on `/arcade`, fed with `Project[]` of the owner and their token | an adapter from the kiosk's public items to the library's item shape; owner-only controls (composer, model, guide, Migliora) shown only by the kiosk's functions and access | M |
| Choice of view, guest switch | `KIOSK_SKINS = ["console"]` and `Kiosk.skin`: a field reserved for exactly this | `skin` → `view: "arcade" \| "libreria"`, plus `guestCanSwitch` | S |
| Kiosk Hub | `ProjectHubDialog` + `ProjectHub` with the fixed `HUB_TABS`; `KioskOwnerPanel` (shelf editor, editors, QR) on `/dashboard/kiosks` | `ProjectHub` takes its sections as a prop; the kiosk sections reuse `KioskOwnerPanel`'s pieces (shelf → Progetti, QR → Info); project sections work on the kiosk's project | M |
| Kiosk as a project | `kiosks` collection (1 record in production) | `Project.kind = "kiosk"` + `Project.kiosk`; one guard for artifact actions; merge the record | M |
| Dashboard Kiosk tab | `DashboardTabs` with projects · templates · usage · guide; kiosk list on `/dashboard/kiosks`, entry in the account menu | add the `kiosks` tab between templates and usage; card in the `ProjectCardV2` style; `/dashboard/kiosks` redirects to the tab; the account-menu entry goes | S |
| Arcade split button and menu | `AppBar` link to `/arcade` | split button + menu (recent kiosks by `updatedAt`, ↗ = `/k/{slug}` or `/arcade` in a new tab) | S |
| QR ▾ on every published card | `KioskQrCode` (uqr); cards know `publishedUrl` only | a shared `QrCodeMenu`; the project list DTO also carries `betaUrl` (already on the deployment, `publish.ts`) | S |
| Functions per kiosk | Arcade features always on; the kiosk page shows pause menu and leaderboard | a `functions` set on the kiosk read by both views; Arcade's record has all on | S |
| Access: owner only or guests too | editor grants with an atomic monthly reservation per editor (`KioskEditorRuns`, `kiosk_editors`) | the same reservation moves to the kiosk (`monthlyCreations` per kiosk) plus a spending cap read from the ledger (`kioskId` on every row); grants retired | M |
| Guest creation | runs start only for a signed-in editor, as the owner (`StartVibeBackgroundRun`) | an anonymous start on the kiosk route with the score route's guards (rate limits before work, app origin, body cap) and the kiosk caps; **critical tier** (unauthenticated paid calls): owner approval before publishing by default | M |
| Crea, reels, Sorprendimi | generators (G1, `packages/contracts/src/generator.ts`: ≤ 8 wheels, roles format/content/style, `locked`, `incompatibleWith`); the reels inside `ArcadeLibrary`, bound to the Arcade's wheels | the kiosk keeps its own `GeneratorConfig` (a copy of a library generator); the Arcade reels move to a `GeneratorConfig`-driven core (Arcade keeps its look); **GeneratorComposer** (brief first, then the feature rows) serves the kiosk popup, Vibe, Guided and the Project Hub's Brief e stile (§12.7) | M |
| Kiosk costs in the Hub | ledger rows carry `kioskId` and `actorUserId` | the Costi section filters by `kioskId` when the project is a kiosk's companion | S |

Findings:

1. **The view the owner called "dashboard-like" is the Libreria view, already built.** The missing
   piece is only the Arcade view on a kiosk.
2. **One guide field:** `Kiosk.guideProjectId` becomes the kiosk project's `parentProjectId`.
3. **Guest creation is the one critical change**: it is the first place where someone without an
   account starts paid generations. It ships with the caps, the guards of the score route, and
   approval on by default.
4. **Nothing in the prompt path changes**: kiosk runs keep the single run start and the guide and
   template inputs that already exist (PP-024..029).

### 12.6 Phases

- **K1 — model and entry points:**
  - **done (`feat/kiosk-is-a-project`):** kiosk = project of kind `kiosk`. `MongoKioskRepository`
    stores it in `projects` (title = `name`, guide = `parentProjectId`, the rest in `kiosk`; unique
    partial index on `kiosk.slug`); the `KioskRepository` port and every use case are unchanged.
    The one guard for artifact actions is the project repository's filter (`projectKinds.ts`): it
    reads only projects without `kind`, so the sandbox of every project route answers 403 for a
    kiosk. **Release step:** run `node apps/api/dist/scripts/migrate-kiosks-to-projects.js` (dry run), then
    with `--apply`, in the API container right after the deploy (owner's OK: it writes production);
    until then the old kiosk is not visible. The `kiosks` collection stays, unread;
  - Arcade as the default kiosk project (`isDefault`, automatic shelf);
  - the access switch replaces editor grants (owner side done in `feat/kiosk-owner-hub`: grant routes
    and UI removed);
  - **done (`feat/kiosk-owner-hub`, §11):** Arcade ▾ menu and dashboard Kiosk tab;
  - **done (`feat/kiosk-owner-hub`, §11):** QR ▾ (public or beta) on every published project card and
    kiosk card.
- **K2 — Kiosk Hub:** the sections list in the Hub, the kiosk sections (Esperienza, Progetti, Accesso,
  Crea), with the project sections reused. Crea: button text, generator library (Giochi =
  `arcade-default`, Siti, Presentazioni), the kiosk's copy, the reel editor (≤ 6 on, options on/off).
  **Done (`feat/kiosk-owner-hub`, §11)** with the owner's approval queue. The project sections
  (Brief e stile, Media, Analytics, Costi): **done (`feat/kiosk-hub-project-sections`, §11)**, behind
  a kiosk-aware sandbox on their routes only; the kiosk is the guide of what is created in it.
- **K3 — guest views (done, `feat/kiosk-guest-views`, see §11):** today's Arcade view fed by the kiosk shelf and functions, look unchanged;
  the Libreria view with card fields and controller navigation; the optional view switch; `/arcade`
  stays the default kiosk's Arcade view plus the owner's controls. The reels component extracted
  from `ArcadeLibrary` (golden test: Arcade's prompt byte-identical) and the Libreria popup.
- **K4 — guest creation with caps (guest side done, `feat/kiosk-guest-views`, see §11):** count and
  spending cap per kiosk from the ledger, approval queue (the queue's owner screens are the owner side).
- **Later:** *Su invito* with D5 members; *Migliora* for guests after the server-side turn assembly.

### 12.7 Creating in a kiosk: button, reels, Sorprendimi (owner, 2026-12-09)

The owner asked how Sorprendimi and the reels work outside the world of games. Answer: the game
attributes (genre, hero, twist) are not generalised; the **structure** is, and it already exists.

- **Button.** Each kiosk sets the text of its call to action in Crea; empty means *Crea nuovo*. One
  switch hides it (a kiosk only to play). Who may press it is decided in Accesso.
- **Generator library.** Ready generators, one per category, all `GeneratorConfig` data: *Giochi*
  (`arcade-default`, unchanged), *Siti* (type, theme, tone, style), *Presentazioni* (topic,
  audience, length, style), and *Proposto da Andy* from the kiosk's brief and brand (§9.3). New
  categories are data, not code.
- **The kiosk's copy.** Picking a generator saves a copy on the kiosk: switching reels and options
  on or off, a reel locked by the guide's brand, a reel of its own. Editing never touches the library
  or other kiosks; *torna all'originale* restores the copy.
- **At most 6 reels on** per kiosk (gamepad use; the Arcade has 5). The schema keeps 8 as the hard
  limit.
- **One list, not two.** The options of the first reel (role *format*) are the templates Vibe may
  use in the kiosk; there is no separate template list (this replaces `templateIds`). A kiosk with
  several categories uses the format reel as the category; `incompatibleWith` keeps the other reels
  sensible for each.
- **Sorprendimi** = the dice, always both steps (owner, 2026-12-09):
  1. **random draw** of every reel that is on (a reel locked by the brand never moves), in the
     browser, no model;
  2. **Andy writes the brief** in field 1 with one short call, the one Arcade already makes (Guided
     prefill, `variant: "proposal"`, the single pipeline): with an empty field, from the drawn
     features and the templates of the mode; with text written by the player ("negozio di gatti"),
     **improving that text** with the drawn features.

  Today the Arcade sends the proposal an empty idea (`extra: ""`), so the player's text is ignored by
  the proposal: this changes to pass it. "↩ Ripristina il mio testo" brings back what the player
  wrote; editing the brief makes it the player's again. There is one brief field: no separate
  "Andy propone" box.
- **Guest side.** Arcade view: today's composer, same look, fed by the kiosk's generator and button
  text. Libreria view: *Crea nuovo* in the header and as the first card opens the
  **GeneratorComposer** popup (below). After *Crea*: "Andy lo sta preparando", appearing on the
  shelf after approval, or at once with *Subito*.

#### GeneratorComposer: one component, four places (owner, 2026-12-09)

Layout, brief first: **1 · La tua idea** (one sentence, with 🎲 *Sorprendimi* beside it), then
**2 · Scegli le caratteristiche del tuo …** (one row per reel: an accent icon tile, the label, the
options as chips with emoji and text; the chosen one in primary), Andy's proposal after the dice,
then the CTA. Keyboard and gamepad: ▲ ▼ row, ◀ ▶ option, Y dice, A create, B close. Every word
comes from the generator, so the same component reads "gioco", "sito" or "presentazione":

| Place | Generator | CTA | What happens |
|---|---|---|---|
| Kiosk, Libreria view (popup) | the kiosk's copy | *Crea il gioco* (the kiosk's button text) | a guest run, approval per kiosk |
| Vibe mode (popup from the prompt) | a library generator, picked by category | *Avvia Vibe* | today's Vibe run, preset pinned by the format row |
| Guided mode (first step) | same | *Continua con la Guidata* | the Guided questions open already filled (prefill) |
| Expert mode, new project (before the workspace) | same | *Apri il workspace* · *Salta* | the workspace opens with brief and style set; *Salta* = today's empty workspace |
| Project Hub, **Brief e stile** (inline) | the project's category | *Salva nel brief* | **it becomes this panel** (below) |

**It becomes the project's Brief e stile panel** (owner, 2026-12-09). `HubBriefTab` today is a brief
textarea, style notes, "eredita dal profilo", Brand identity and ten groups of style-tag chips
(era, visual, palette, typography, layout, tone, audience, feature, sector, reference). The panel is
rebuilt as the GeneratorComposer, inline, on the same data:

- field 1 = `projectBrief`; the style rows of the generator **are** the moodboard's tag categories
  (the style-tag catalog, `*Tags` fields): one list of style chips, not two;
- up to 6 rows visible (the generator's); the other tag categories under *Altre caratteristiche*;
  style notes, inherit and Brand identity unchanged under *Note di stile e brand*;
- the store stays `ProjectMoodboard`; the content rows' selection is added to it.

**Lock.** In the Project Hub, choices that a run already used show **locked** ("Scelte usate per
generare la versione 3"): the chips are read-only and the next generation reuses them. *Sblocca
per cambiarle* opens them; new choices apply from the next generation, past versions keep theirs.
The selection is stored with the brief (`ProjectMoodboard`) with the id of the run that used it;
no new store.

Order of work: the GeneratorComposer and the Brief e stile panel come first (they touch every
project), then Vibe, Guided and Expert, then the kiosk popup in K3.

Contract additions to `GeneratorConfig` (data only): `icon` on the generator, wheels and options;
`copy` on the generator (`title`, `briefPlaceholder`, `featuresTitle`, `cta`, localized). The engine
and the prompt path are unchanged.
- **Pipeline.** The selection becomes a prompt through the generator engine already shared by web and
  API, and starts the one run (`StartVibeBackgroundRun`); no new prompt path (PP-024..029).

### 12.8 Decisions and open questions

- **Publishing guest creations (owner, 2026-12-09): a setting of each kiosk**, in Accesso:
  *La approvo io* (approval, the default) or *Subito* (published at once, automatic approval).
  Later, for *Subito*: content guards in the kiosk's system prompts against unsuitable content, or a
  background LLM review that sends suspicious creations to the approval queue instead of the shelf.
  Both go through the single prompt pipeline (a profile and a layer, PP-024..029), not a new path.

- **Arcade is a kiosk like the others (owner, 2026-12-09), only preconfigured:** automatic shelf
  (all my games), Arcade view, every function on, generator `arcade-default`. `isDefault` only says
  which kiosk the app bar's Arcade button starts. It is published like any kiosk, by giving it an
  address; no copy, no special case.
- **Sorprendimi is a function of every kiosk, not of Arcade.** It already runs on a generator
  (`ARCADE_GENERATOR`, id `arcade-default`, §9.2): Sorprendimi draws a combination from the
  generator's wheels and adds its surprise line. Each kiosk picks its generators in the Template
  section; the Sorprendimi switch uses them. A games kiosk uses `arcade-default`; a kiosk of school
  sites uses a generator with other wheels. One mechanism, one prompt pipeline.

No open questions for K1.


## 13. Deploy: third-level kiosk address

**No reverse-proxy change is needed.** The third-level address rides on the routing subdomain mode
already requires ([PUBLISHED_SITE_ADDRESSES.md](../guides/PUBLISHED_SITE_ADDRESSES.md)): wildcard DNS
and a wildcard certificate for `*.{publicDomain}`, every such host routed to the **API** with the
`Host` header unchanged. The API answers a kiosk label's root with a redirect to the kiosk page on
the app origin (§11, step B), so nginx, Caddy or Traefik keep forwarding `*.{publicDomain}` exactly
as they do for sites. A proxy that keeps its own allow-list of site paths already lets `GET /` through.

What the installation needs, and how to check it:

1. **Subdomain mode** set in /admin/config → Published sites (or `set-public-sites.js subdomain …`).
   In path mode kiosks have `/k/{slug}` only and the Hub shows no third-level address.
2. **`CORS_ORIGIN` names the app's https origin** (its first `https://` entry is the redirect
   target, e.g. `https://app.example.com`). Without one the API offers no third-level address and
   the kiosk host answers 404; `/k/{slug}` keeps working.
3. **Labels kept by the hosting side** (`reservedLabels`) never become a kiosk address, as for sites.
4. Check, with a kiosk `fiera` active on `example.com`:

   ```bash
   curl -sI https://fiera.example.com/          # 302, Location: https://app.example.com/k/fiera
   curl -sI https://fiera.example.com/v1/health  # 404 (the site-host gate: no /v1 on a label host)
   curl -sI https://app.example.com/k/fiera/manifest.webmanifest  # 200, application/manifest+json
   ```

5. **Web container:** the manifest route reads the kiosk's title from `API_INTERNAL_URL`
   (default `http://api:4000`, the compose service name, as `middleware.ts`). Outside compose, set
   it in the web container's environment; when it is unreachable the manifest names the app by slug.

Nothing to change when the operator does not touch the proxy: the code works on `/k/{slug}` in every
mode, and the third-level address appears in the Hub only when the API can answer it.
