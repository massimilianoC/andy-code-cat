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
| New-game screen (wheels, idea, model, Shuffle, Surprise me, Create) | unchanged, opened from "Scelgo io" | unchanged |
| "Comandi" tile and screen (key table, pads, remap wizard, touch note) | header button and SELECT; the same screen | the same screen; with no controller connected, from the menu |
| Game tiles with thumbnail | rows with thumbnail; the focused one shows it large | store rows with icon and "GIOCA" |
| "NUOVO" badge (made in the last 3 days, never played here) | badge on the row | badge on the row and on the featured card |
| Best score on the tile | top 5 in the detail; Y shows the full board | "Classifica" section of the sheet |
| Artifact chips (SDK vN, Classico, Salva i progressi, Suoni) | chips under the title | chips under the title |
| Order: played on this device first, then newest | default order "Giocati di recente"; X cycles Nuovi / A–Z / Record | chips under the header |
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
- **A featured card** at the top shows the latest game, with its synopsis and "GIOCA".
- **The detail is the same panel, shown as a bottom sheet,** in store-page order: media, title
  and chips, "Gioca" and "Classifica", synopsis, leaderboard, information (created, last played,
  cost).
- **The sort order becomes a row of chips** under the header. It is the same choice X cycles on
  the large layout.
- **The button legend shows only when a controller is connected.**
- **Play stays landscape,** with today's rotate prompt and the in-game touch controls of the SDK.

Later, still within this adaptation: sections such as "Continua a giocare" and per-genre rows can
appear in the phone list without changing the large layout.

## 5. Proposal: metadata written with every version (all projects, not only games)

The library needs a synopsis and tags. Published sites need the same: a meta description, social
cards, `llms.txt`, `robots.txt` and a sitemap for multipage sites.

**Proposal.** The generation writes, next to `chat` and `artifacts`, a short free-text `meta`
block. It is loose on purpose:

- **Format.** Labelled lines rather than strict JSON or XML: `synopsis:` (one or two sentences),
  `tags:` (a comma list), `audience:`, `keywords:`.
- **Parsing.** It is tolerant. A missing or malformed block never fails a turn.
- **Storage.** It is kept on the version as metadata. It is source (AL-048): the text is stored,
  never the tags it produces.
- **Head tags at delivery.** Publish writes `<meta name="description">`, Open Graph and Twitter
  cards from it, deterministically. Their inverse goes into `stripPlatformDelivery`, and their case
  into the round-trip test.
- **Files at delivery.** Publish writes `llms.txt` (title, synopsis, pages) and `robots.txt`, and a
  `sitemap.xml` when the site has several pages.
- **Readers.** Arcade (synopsis, genre tags), dashboard cards, the Project Hub's Info section and
  search.
- **Cost.** A few dozen output tokens per turn.
- **Existing projects.** A background task on their active version fills the block, with the model
  configured for pipeline tasks. It runs once, and only for projects without metadata.

Open for the owner: whether the block is written on every turn or only when the content changes
materially, and whether the owner can edit the synopsis by hand in the Project Hub (which would make
it user source, kept across turns).
