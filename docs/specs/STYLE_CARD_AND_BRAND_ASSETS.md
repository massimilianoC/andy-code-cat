# Style card and brand assets — one formalised brief, style and brand (analysis, 2026-12-08)

> Status: **analysis, TODO**, owner decisions in §6 (2026-12-08).
> Not started. Related: [STYLE_FROM_URL.md](STYLE_FROM_URL.md), [WEB_REFERENCE_MODULE.md](WEB_REFERENCE_MODULE.md),
> [KIOSK_MODE.md](KIOSK_MODE.md) (guide project, generator engine), [GLOBAL_BRAND_IDENTITY_SPEC.md](GLOBAL_BRAND_IDENTITY_SPEC.md),
> [ONBOARDING_AND_STYLE_PROFILING_SPEC.md](ONBOARDING_AND_STYLE_PROFILING_SPEC.md),
> [PROMPT_FLOW_MAP.md](../architecture/PROMPT_FLOW_MAP.md) (single pipeline, PP-024–PP-029).

## 1. The owner's request

Brief, style and brand of a project as one thing, filled like the Arcade's "Sorprendimi": reels, not
the onboarding questionnaire ("census"), which is uncomfortable.

- **Expert:** "Nuovo" opens the workspace with the Project Hub on this card, with a guided overlay, as
  the first step before writing in chat; generation then starts from what is set.
- **Guided and Vibe:** the same reels; Vibe fills them automatically (the quick prefill already runs in
  background) and shows them.
- **One formalised context**, structured or fully automatic, that generalises as brief and brand style
  of the account and of an organisation, with levels and one priority rule.
- **Inputs:** one or more links to ingest and analyse, and brand logos and images to use as
  inspiration **or as graphic elements** in the generations of the project, globally or inherited
  (guide project). Example: a character PNG set on a guide project, used by an Arcade game as its
  protagonist.

Why: the existing tools (style tags, moodboard, style profile, brand assets) are too open and too
little useful, so nobody uses them. One standard card gives them a purpose, coherence and clarity.

## 2. State today (verified in code, 2026-12-08)

| Piece | Where | What it does today |
|---|---|---|
| Style catalogue | `apps/api/src/domain/entities/StyleTag.ts` | 92 tags in 11 categories (identity 6, sector 12, audience 7, visual 11, palette 10, typography 6, layout 7, tone 6, reference 7, feature 10, era 10), with emoji and `incompatibleWith`. Used by the onboarding wizard (`apps/web/app/onboarding`) and the Hub Brief tab (`HubBriefTab.tsx`) as tag lists |
| Reels engine | `packages/contracts/src/generator.ts` (G1) | wheels and options as data, seeded draws, prompt builder; only the Arcade uses it |
| Project store | `ProjectMoodboard` | brief, audience, style notes, tags per category |
| Account store | `UserStyleProfile` | the same tags for the user (inherited when the project allows it) |
| Brand | `BrandAsset` (`packages/contracts/src/brandAssets.ts`) | scopes platform, user, project (+ the guide's project scope since G2); roles: logos (3), client logo, hero, pattern, font sample, palette, name, tagline, contacts, socials, VAT, document, custom; policies must_use / prefer / optional |
| Guide | `Project.parentProjectId`, `ResolveGuideContext` (G2) | guidelines block (identity and style of the guide's brief), guide's brand assets in the brand chain, guide style in image prompts |
| Links | `AddUrlReference` + web reference module (U0/U1) | `url_reference` assets were never read; the module now reads a page into style tokens (palette, typography, shape, outline, tone); U2 (Vibe link step) in progress on `feat/style-from-url-vibe`. Images of a site are kept as references only, never downloaded (inspiration, not copy) |

**Graphic assets do not reach the artifact today:**

1. **Brand images** (`valueType: "asset_ref"`) enter the prompt as authenticated download URLs
   (`ResolveBrandContext.ts:70-72`), with "use this URL as the src attribute"
   (`systemPromptLayers.ts:853-855`). The preview frame and published sites cannot send a token, so a
   brand logo does not show. Known defect, recorded in KIOSK_MODE.md §11.
2. **Images uploaded to a project** have a public route (`/p/media/:assetId`, `publicMediaRoutes.ts`,
   images, video and audio only), but no prompt lists them as usable: the model sees at most a text
   description in the document layer. The media manifest declares `project_asset` and `user_library`
   strategies (`mediaManifest.ts:9-14`), but the resolver downgrades every strategy to stock
   (`ResolveArtifactMedia.ts:315-319`).
3. **No role for a character, mascot, sprite, icon or product photo** in `BRAND_ASSET_ROLES`.
4. **Guide → child:** the guide's brand assets are inherited (with defect 1); the guide's uploaded
   images are not.

So today a PNG given as a character is not used: the game draws its own graphics, or the page takes
stock images. A logo appears only as a broken image.

## 3. Target: the style card

One schema, the same at every level:

| Part | Content | Source of values |
|---|---|---|
| Brief | identity, audience, purpose (short text) | typed, prefill, guide |
| Style reels | one value (or a few) per category of the catalogue: visual, palette, typography, layout, tone, era, audience, sector | reels by hand or "Sorprendimi", prefill, a link, an image |
| Brand | assets with role and policy: logos, character, colours (hex), fonts, phrases | upload, link (tokens: hex, fonts), platform/account/guide |
| References | analysed links (web reference results) | links pasted in Vibe or in the card |

**Levels and one priority rule:** platform → account → guide → project (organisation: not now, see
§6.1). The
closest level wins; `must_use` locks a value at its level, and a locked reel shows a lock and does not
spin. This is the brand chain that exists (`ResolveBrandContext` order) extended to the style values.

**No new store:** project = moodboard + project brand assets; account = `UserStyleProfile` + user
brand assets; guide = its own project's card; platform = the superadmin's direction (platform brand
assets and defaults). An organisation level is not planned now (§6.1).

**One component, many entries:** the reels (G1 engine, wheels from the catalogue's categories, options
from its tags, `incompatibleWith` honoured) in:

- the Project Hub (Brief tab becomes "Scheda stile");
- **Expert "Nuovo"**: workspace opens with the Hub on the card and an overlay tutorial; the chat is
  enabled after the card (skippable);
- Guided mode (the style step);
- the Arcade composer (its style reel becomes the card's reels; genre, world, hero, twist stay game
  reels);
- Vibe: the prefill maps its draft to tag ids and the card is shown for review; links fill it through
  the web reference tokens (hex palette, fonts → nearest tags as suggestions, never silent overwrites);
- the account page: the account's card, set the same way. **The onboarding questionnaire is removed**
  (§6.4): style lives only in project and brand configuration.

**Prompt side (fits the single pipeline):** the card is the data of one style layer (today's
STYLE CONTEXT C and GUIDELINES U, built from 4 builders, PROMPT_FLOW_MAP.md §5.1) and of one
**ASSETS** block. Both are resolved once and given to every flow (PP-025); no new builder (PP-024).

## 4. Graphic assets in generations

1. **Public, embeddable copies.** Every image used by a generation, brand asset of any level or
   project upload, is served as public media of the project (`/p/media/{assetId}`, same type rules:
   images only), copied from the brand scope when first used. This also fixes defect 1.
2. **Roles:** add `character` (mascot or protagonist), `sprite`, `icon`, `product_photo`, alongside
   logos, hero and pattern. The upload form asks the role.
3. **ASSETS block** in the prompt: per image, role, public URL, size, transparency, policy; and
   directives per output family:
   - site: logo in header and footer, hero as hero, product photos in their sections;
   - game: the `character` image is the protagonist: placed as is (`drawImage` with that URL, scaled,
     flipped, bobbing) **or reinterpreted** in the game's own style, since the context is playful
     (§6.2); icons as pickups; the logo on the title screen.
4. **Manifest strategy `project_asset`** implemented in `ResolveArtifactMedia`: the model can request
   "use asset X" for a slot and the resolver places the public URL; unknown ids are refused, not
   replaced.
5. **Inheritance:** the guide's images join the chain like its brand assets; `must_use` applies.
   Arcade: a guide with a character PNG → every game of that guide uses it as protagonist.
6. **Links stay inspiration:** images seen on a linked site are never downloaded or embedded (owner
   decision, STYLE_FROM_URL.md §8). Only what the user uploads is used as a graphic element.

7. **Preparing a character image** (§6.3): a transparent PNG is the requirement for `character` and
   `sprite`. An image that is not suitable (background, size, photo) can be turned into one by a
   **"prepare character" step** on the existing image generation path (`GenerateProjectImage`, PP-024:
   no new LLM path): the image goes in with a fixed, purpose-written prompt (cut-out, transparent
   background, sprite proportions, the game's style) and the result is stored as the role's asset, the
   original kept.

Limits to state in the UI: one PNG is one pose (no animation frames); size cap. Animated sprite
sheets are a later step.

## 5. Phases (TODO)

| Step | What | Value |
|---|---|---|
| S1 | Public embeddable copies of brand images + ASSETS block + `project_asset` strategy | "use my logo / my PNG" works in sites and games; fixes the broken logo |
| S2 | New roles (character, sprite, icon, product photo), game directives (as is or reinterpreted), "prepare character" image step, guide inheritance of images, Arcade check | a guide's mascot becomes the protagonist of its games |
| S3 | Style card component in the Hub: **few, high-value selectors** (compact; random, or step by step), each value chosen because it gives the model a clear, coherent instruction; catalogue reduced and reviewed accordingly (typography and tone are thin, palettes are names, not colours) | one place to set brief, style and brand |
| S4 | Vibe prefill and links fill the card (suggestions); Arcade style reel = card reels | automatic mode writes the same card |
| S5 | Expert "Nuovo": Hub on the card with overlay tutorial, first step | expert users start from a formal brief |
| S6 | Account card; the onboarding questionnaire and its route are removed | account brand and style, one way to set them |

**Why it is behind (owner, 2026-12-10: stays TODO).** It is an old requirement (the brand inside games, asked on
2026-12-04) and it waits on three things, each stated in the documents:
1. **The style card itself is not started** (this document, status "Not started"; steps S1–S6 are all TODO).
2. **It needs the account → project inheritance walk** (AH2 in
   [ACCOUNT_HUB_AND_PROJECT_TREE.md](ACCOUNT_HUB_AND_PROJECT_TREE.md): the account project from AH1, then one
   walk with `ResolveBrandContext` and `ResolveGuideContext`), because the card lives at account level and
   the brand reaches a game through the chain. The guide → project part of the chain already exists (G2).
3. **No new prompt paths until the single pipeline is done:** new code follows PP-024–PP-029
   ([guardrails §10](../agents/PROMPTING_PIPELINE_AGENT_GUARDRAILS.md)); the single pipeline itself is a
   ROADMAP TODO ([PROMPT_FLOW_MAP.md](../architecture/PROMPT_FLOW_MAP.md) §7). Each step here must reuse the
   existing flows and resolvers.

HTML mockups for approval before S3 and S5 (method of `docs/design/ui-review-2026-12/`). S1–S2 come
first: they are what the owner expects to already work. Each step follows PP-024–PP-029.

## 6. Owner decisions (2026-12-08)

1. **Levels: per account, not per organisation, for now.** The level above the account is the
   platform direction set by the superadmin.
2. **A game may use a brand image as a guideline:** placed as is, or reinterpreted, both fine in a
   playful context.
3. **Characters:** a transparent PNG may be the requirement, or a generation step prepares an image for
   the purpose with purpose-written prompts (§4.7).
4. **Remove the onboarding questionnaire.** Style is set only in project and brand configuration, in a
   compact way: random, or step by step with optimised selectors — not many, each one of value, to
   give the model clear indications and coherent results.
