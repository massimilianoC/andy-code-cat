# KIOSK — one foundation for Arcade and every hosted experience (analysis, 2026-12-07)

> Status: **analysis and proposal**, no code yet. Owner's brief of 2026-12-07, revised the same day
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
| B | third-level address `{slug}.<sites host>`, PWA manifest, attract loop and idle reset (physical totem) | subdomain gate, Arcade fullscreen |
| C | euro budgets per kiosk and per editor | cost unification (ledger only, `kioskId`/`actorUserId`) |
| D | kiosk brief and instructions inherited by every item (layer K), brand scope `kiosk`, brand applied after generation | BrandAsset, prompt layers |
| E | style wheels in the surprise engine (visual, palette, typography, layout, tone, era from `StyleTag.ts`; brand locks wheels; `incompatibleWith` honoured) | arcadeRecipe, styleContextBuilder |
| F | guests who create (fair stands): moderation, per-device limits, bot check | form-submit stack, budgets |
| G | other shelves: slides for events, opinions wall, microsite of experiences, weekly game by QR with weekly leaderboard reset | published artifacts on the shelf |

## 7. The owner's use cases against this model

| Use case | MVP? | How |
|---|---|---|
| A new game every week tied to products, QR | yes | owner publishes the game, puts it first on the shelf; guests play by QR; scores per game |
| Branded casual games at a fair | mostly | MVP covers play + scores + owner brand on the shell; brand inside games needs step D, a totem needs step B |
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

## 9. Decisions for the owner

1. Guests on the shelf see only **published** items (recommended: publishing is the consent to be
   public), or any active version?
2. Editor limit by **count per month** in the MVP (recommended), accepting euros later?
3. Kiosk address: `/k/{slug}` on the app host in the MVP, third-level later (recommended)?
4. Scores from guests on the shelf: on by default for games that declare a leaderboard?
5. Order: kiosk MVP before or after the SEO phase 1 and the cost unification? (The published thumbnail
   is shared with SEO phase 3; euro budgets need the cost unification.)
