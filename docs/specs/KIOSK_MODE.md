# KIOSK — one foundation for Arcade and every hosted experience (analysis, 2026-12-07)

> Status: **analysis and proposal**, no code yet. Owner's brief of 2026-12-07. It answers the
> ROADMAP item "KIOSK mode" and widens it: KIOSK is the parent, the Arcade is one of its kinds.
> Related: [ARCADE_MODE_MVP.md](ARCADE_MODE_MVP.md) (§7, how to build another mode),
> [ARCADE_LIBRARY_REVIEW.md](ARCADE_LIBRARY_REVIEW.md), [ARCADE_SDK.md](ARCADE_SDK.md),
> [GLOBAL_BRAND_IDENTITY_SPEC.md](GLOBAL_BRAND_IDENTITY_SPEC.md),
> [ONBOARDING_AND_STYLE_PROFILING_SPEC.md](ONBOARDING_AND_STYLE_PROFILING_SPEC.md),
> [BACKGROUND_RUNS.md](BACKGROUND_RUNS.md).

## 1. The idea in one paragraph

A **Kiosk** is a configured, shareable space where an audience views, plays or creates artifacts
under rules the owner sets: brand, brief and instructions, which kinds of artifact, who may do what,
which screen layout, how much it may spend. The **kind** of a kiosk is code (it brings its own
runtime, data and screens); everything else is **configuration** (data). The Arcade is the kiosk
kind `arcade`: games, the gamepad SDK, the leaderboard, the console UI. A slides kiosk, an ideas
mailbox, a microsite of experiences are other kinds on the same foundation. Configuring a kiosk
never turns it into an Arcade: what makes the Arcade an Arcade is its kind, not its settings.

```
Kiosk core (shared)          Kind (code module)           Kiosk (data, one per use)
─────────────────────        ───────────────────          ─────────────────────────
identity + slug + QR         arcade  · games, SDK,         "Fiera Milano 2027"
access modes + audience               leaderboard, pad     kind=arcade, skin=totem,
budget ledger + caps         slides  · keynote preset,     mode=play+create, budget 80 €
brand + brief inheritance             export PDF           brand=Acme, presets=[runner,puzzle]
skins (3–4 layouts)          mailbox · ideas in, batch
surprise engine (wheels)              digest out           "Il mio Arcade" (today's /arcade)
moderation + gallery         microsite · many items,       kind=arcade, skin=console,
public routes + rate limits           one index            mode=editor (owner only)
```

Today's `/arcade` becomes the owner's personal kiosk of kind `arcade` in editor mode: the
migration has no visible change, and it is the first regression test of the core.

## 2. What already exists (verified 2026-12-07)

| Foundation piece | Exists today | Gap for KIOSK |
|---|---|---|
| Brand | `BrandAsset` with scope platform → user → project, merged by `ResolveBrandContext`; Layer G in the prompt (`systemPromptLayers.ts` `buildGlobalBrandLayer`) | no `kiosk` scope; brand reaches the model as text, never applied after generation (ROADMAP asks for that) |
| Style | `UserStyleProfile` + `ProjectMoodboard` (inherit from user), 11 tag categories in `StyleTag.ts`, used by `styleContextBuilder` | `identityTags`/`sectorTags` not in the generation block; `incompatibleWith` read by nothing |
| Presets | 18 presets, 6 macro categories, `outputSpec`, admin overrides | no inheritance; `defaultTags`, `briefTemplate`, `styleTemplate` stored but never used in prompts; a run cannot pin a preset |
| Surprise engine | `arcadeRecipe.ts`: 5 wheels of `{id, en, it, prompt}`, uniform draw, line template | game-only; options are prompt text, not data |
| Runs | `vibe` and `turn` background runs, per-run `maxCostEur`, per-user concurrency | all runs belong to a signed-in user; no per-kiosk or per-month cap |
| Costs | `CostTransaction` ledger (user, project) | `UserLimits` (`maxProjects`, `maxMonthlyTokensK`, `plan`…) stored, enforced nowhere |
| Sharing | published sites on `/p/{id}`, `/{slug}`, third-level subdomain; anonymous form submit, data read, media | owner-only projects: no collaborators, teams, guests; no anonymous play or create |
| Arcade data | leaderboard, saves (`ArcadeState`) | auth + owner sandbox only; no anonymous scores |

The foundation is mostly there for the **owner** side. What is missing is the **audience** side
(anonymous visitors, public routes, budgets per space) and the **inheritance** of brand, brief and
style into a space.

## 3. Access modes (the sharing axis)

One kiosk can combine modes; each is a switch with its own audience and cost.

| Mode | The visitor can | Identity | Who pays | Cost risk |
|---|---|---|---|---|
| **Vetrina** (play / view) | open the curated items, play, leave a score | anonymous device session; initials for scores | nobody (no generation) | none |
| **Partecipa** (create) | create an item inside the guardrails: wheels, brief template, allowed presets | anonymous session, optional light identity (name, email opt-in) | the kiosk budget | bounded by caps (§5) |
| **Cassetta** (ideas mailbox) | drop an idea or an opinion, text or voice; nothing is generated live | anonymous | the kiosk budget, in batches the owner triggers or schedules | low and predictable |
| **Redazione** (editor) | edit, curate, publish, moderate | signed-in members invited by the owner | the kiosk budget or the member | as today |

Distribution of a kiosk: a public link on a third-level slug (`fiera-acme.<sites host>`, same
machinery as published sites), a **QR** that points to it, and the **physical kiosk** (full screen,
attract loop, idle reset after N seconds, on-screen keyboard, locked exit).

The owner's question "can visitors create, or only play?" is exactly *Vetrina* alone vs *Vetrina +
Partecipa*. A kiosk in *Partecipa* with nobody watching is the risky one: it needs the budget caps,
moderation before anything reaches a shared screen, and rate limits per device.

## 4. Inheritance: one preset for all the kiosk's items

```
Platform brand ─► Owner brand + style profile ─► KIOSK (brand, brief, instructions,
                                                  style lock, allowed presets) ─► item (project)
```

- **Brand:** add `scope: "kiosk"` to `BrandAsset`; `ResolveBrandContext` gains one step. Policy
  `must_use` on a kiosk asset is a **lock** (§6).
- **Brief and instructions:** a kiosk brief (event, audience, tone, product names, do/don't) becomes
  a prompt layer between the brand layer and the preset layer (call it Layer K). It is the owner's
  text, never the visitor's: the visitor's input stays in the user message, so a visitor cannot
  rewrite the kiosk's rules.
- **Templates:** a kiosk allows a **macro category** (e.g. game-xr, presentation) or an explicit
  list of presets, and pins the preset on the run (today a run cannot: `createBackgroundRunSchema`
  has no `presetId`; the run classifies the prompt).
- **Style:** a kiosk moodboard (same entity as the project moodboard, owned by the kiosk) that every
  item inherits, as projects inherit the user profile today.
- **Brand after generation** (ROADMAP): colours, logo, names applied by the platform on the output
  (CSS variables, asset substitution, text tokens), so prompt injection cannot remove the brand. This
  is the hardest piece and the one a branded fair kiosk cannot ship without.

## 5. Budget: a mailbox with a spending limit

The owner sets **two numbers** and the kiosk derives the rest:

| Setting | Example | Use |
|---|---|---|
| Kiosk budget (total, or per month) | 80 € | hard stop: no new run once spent |
| Target cost per creation | 0.25 € | picks the model tier and the per-run `maxCostEur` |
| → creations possible | ≈ 320 | shown in the configuration, live as it is spent |
| Per visitor | 2 creations / day | fairness and abuse |
| Iterations per item | 1 improvement | "Migliora" for visitors, counted against the budget |

Enforcement is server-side and ledger-based: every `CostTransaction` of a kiosk item carries
`kioskId`; the run start checks *spent + reserved (estimate of runs in flight) ≤ budget*. The
estimate already exists (`EstimateBackgroundRunDuration`, run `estimate`), and the per-run cap
already stops runs (`BackgroundRunEngine` `maxCostEur`). The same mechanism finally gives a reader
to the dormant `UserLimits`.

## 6. The surprise engine, standardised

Today "Sorprendimi" draws one option per wheel from five game wheels and writes a prompt line. The
same engine can drive **style**, using the style catalog the onboarding board already has and that
generation only partly uses.

- **Generic wheels:** `Wheel<O extends { id; en; it }>` with an optional weight and an optional
  `incompatibleWith`. A **wheel set** is declared by a kind (game: genre, style, setting, hero,
  twist) or by the core (style: visual, palette, typography, layout, tone, era — straight from
  `StyleTag.ts`).
- **Output is data, not text:** a style draw produces moodboard tags; `styleContextBuilder` already
  turns them into the STYLE CONTEXT block. No new prompt text, no new path.
- **Locks:** a wheel locked by the brand (palette `must_use`, a fixed font) does not turn; the kiosk
  owner can lock any wheel ("always pixel art", "always our palette"). The visitor spins the rest.
- **Coherence:** `incompatibleWith` (unused today) is honoured by the draw; preset `defaultTags`
  (unused today) become the wheel weights for that preset.
- **Where it pays off:** the home ("Sorprendimi" on the style of a new site, no configuration
  needed), the Arcade (game wheels + style wheels), every kiosk (only the unlocked wheels), and the
  workspace ("rimescola lo stile" on an existing project as a turn).
- **The light proposal** (title + story in 2–4 s instead of the full brief, measured 26–37 s) is part
  of this engine: one short call per draw, no draft project.

## 7. Screen layouts (skins)

Three or four layouts cover the cases; a kind declares which it supports.

| Skin | Shape | Fits |
|---|---|---|
| **Console** | list + detail, gamepad and keyboard first (today's Arcade library) | arcade, personal use, TV |
| **Totem** | portrait, big touch tiles, attract loop, idle reset | fairs, shops, physical kiosk |
| **Wall** | live gallery for a big screen: new items appear after moderation, QR in a corner | events, opinions, slides from the audience |
| **Pocket** | phone, one column, reached by QR | any kiosk's public link |

Each skin is themed by the kiosk brand (colours, logo, typeface) through CSS variables, the same way
for every kind. The Arcade keeps its own console art as the default theme of the Console skin.

## 8. The owner's use cases, mapped

| Use case | Kind | Modes | Skin | New pieces beyond the core |
|---|---|---|---|---|
| Slides for talks at an event | slides | Redazione (+ Partecipa for speakers) | Pocket, Wall | voice → deck, PDF export, presenter view |
| Opinions during an event | mailbox | Cassetta | Wall, Pocket | batch digest → summary slide or infographic |
| Slides on the fly, startup | slides | Redazione | Console/desktop | brand lock, deck from brief |
| Branded casual games at a fair | arcade | Vetrina + Partecipa | Totem, Pocket | public scores, brand after generation, attract loop |
| A new game every week tied to products (QR) | arcade | Vetrina | Pocket | schedule ("game of the week"), weekly leaderboard reset, stable QR |
| Deep dives: a microsite of many experiences | microsite | Vetrina | Pocket, Console | index of items, one published address (see the multipage analysis) |
| Ideas mailbox with a budget | mailbox | Cassetta (+ Redazione) | Pocket | budget §5, batch generation, owner review |

The game-of-the-week and the fair cases are the closest to what exists: they are the Arcade plus
public access, brand and budget. They are the natural first public kiosk.

## 9. Architecture sketch

- **Entity `Kiosk`** (API domain): `ownerUserId`, `kind`, `slug`, `skin`, `modes`, `brief`,
  `instructions`, `allowedPresets`, `styleLocks`, `budget {totalEur, period, targetPerItemEur,
  perVisitor, iterations}`, `schedule`, `moderation`, `status`. Brand and moodboard reuse the
  existing entities with the kiosk as owner.
- **Items stay projects** owned by the kiosk owner (billing and data stay in one place), with
  `origin {kioskId, visitorSessionId?}`. Deleting a kiosk uses the one `DeleteProject` per item.
- **Kind registry** (like `ProjectDataRegistry`): a kind declares presets, wheel sets, skins,
  runtime modules (`arcade`), data capabilities (leaderboard), visitor actions. Arcade is the first
  registration; nothing Arcade-specific moves into the core.
- **Public routes** under the kiosk slug, own rate limiter, device session cookie, no access to the
  owner's account. Creation goes through the same background runs, started on the owner's behalf
  with the kiosk's pinned preset, layer K and budget check.
- **Moderation:** items created by visitors are private until approved (or auto-approved by a
  classifier the owner turns on); the Wall shows only approved items.

## 10. Risks

- **Anonymous creation = cost and content abuse.** Budget caps, per-device limits, moderation, a
  bot check on the public create route, logs per kiosk. Never on by default.
- **Prompt injection against the brand.** Visitor text in the user message only; brand applied
  after generation (§4).
- **Privacy.** Visitors are anonymous by default; any email is opt-in with a purpose; fairs may have
  minors. Legal pages and cookie notice already exist for published sites and must cover kiosks.
- **Scope creep.** Each kind is real product work. The core is worth it only if the second kind
  (after Arcade) arrives soon; otherwise build the public Arcade first and extract the core when the
  second kind starts.

## 11. Phases (proposal)

| Phase | Content | Visible result |
|---|---|---|
| 0 | done: personal Arcade | `/arcade` |
| 1 | generic wheels + style wheels (home "Sorprendimi" on style), light proposal, preset pinning on runs | faster Sorprendimi; style surprise on the home |
| 2 | `Kiosk` entity + kind registry; today's Arcade reads its config (no UI change) | none (regression gate) |
| 3 | public **Vetrina** for arcade: slug + QR + Pocket skin + anonymous scores; game-of-the-week schedule | first public kiosk |
| 4 | budget ledger per kiosk + **Partecipa** with moderation; Totem skin; brand scope `kiosk` + layer K | fair kiosk |
| 5 | brand after generation; Wall skin; mailbox and slides kinds | events |

## 12. Decisions for the owner

1. Name: "Kiosk" for the product, or something that fits phones and links too (the same thing runs on a
   phone via QR)?
2. First public case: **game of the week (Vetrina only, zero cost risk)** or the **fair kiosk
   (Partecipa, budget, moderation)**?
3. Visitors who create: anonymous by default, or a light identity (name, optional email)?
4. Moderation default for visitor creations: approval by the owner, or published at once?
5. Billing: always the kiosk owner, or may members spend their own credit?
6. Build the core now, or the public Arcade first and extract the core when the second kind
   starts (§10, last risk)?
