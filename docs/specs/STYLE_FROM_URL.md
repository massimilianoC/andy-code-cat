# Style from URL — "copia questo stile" and the Brand page

Status: analysis (2026-12-08), owner request. Not implemented.
Related: [KIOSK_MODE.md](KIOSK_MODE.md) §9.1 (guide project), [GLOBAL_BRAND_IDENTITY_SPEC.md](GLOBAL_BRAND_IDENTITY_SPEC.md),
[BRAND_REUSABLE_CONTEXT_IMPLEMENTATION.md](BRAND_REUSABLE_CONTEXT_IMPLEMENTATION.md), [ONBOARDING_AND_STYLE_PROFILING_SPEC.md](ONBOARDING_AND_STYLE_PROFILING_SPEC.md).

## 1. What the owner asked

1. **"Copia questo stile" in Vibe mode.** The user pastes one or more links in the prompt. Andy reads
   those pages (fetch + headless browser: screenshots, CSS, structure) and takes inspiration from their
   style in the generation.
2. **Brand page.** "Here is my brand, with 3–4 links." Andy extracts what can be learned: palette,
   fonts, logo, page structures, graphic style, tone of voice. The result becomes the brand that every
   project (and every kiosk guide project) inherits.

Same engine, two consumers.

## 2. What already exists (reuse map)

| Piece | Where | Reuse |
|---|---|---|
| URL reference assets | `AddUrlReference.ts`, source `url_reference`, `styleRole` `reference`/`inspiration`, Hub media tab filter | **The input.** Today they store only the address: nobody opens them. They get an analysis. |
| Asset analysis ("extract once") | `AssetEnrichmentPipeline` (images through `analyzeImage`, a vision model from task settings, cost ledger), `enrichmentTrace.renderedFragment` | **The analysis.** A `url_reference` gets an enrichment like an image does. |
| The run waits for attachment analysis | `VibeBackgroundRunSteps` (`waitForAnalysis`), attachments seen by classify and prefill | **Vibe "copia stile".** A pasted link becomes an attachment. Nothing new in the run. |
| Layer D context, ranked inspiration first | `systemPromptLayers.ts` | **The generation.** The style card enters as context. |
| Brand assets (platform → user → project; `must_use`/`prefer`/`optional`; `brand_color_palette`, `brand_logo`, `brand_font_sample`, `brand_tagline`, contacts, socials) | `SetBrandAsset`, `ResolveBrandContext`, brand UI | **The Brand page output.** Extraction proposes assets, the user accepts them. |
| Brand documents analysed once and cached | `EnrichBrandDocument`, `documentFragment` | A brand book PDF keeps going through this path (no new code). |
| Moodboard tags (visual, palette, typography, layout, tone…) | `updateProjectMoodboardSchema` | Deterministic tokens map to tags. |
| Headless Chrome | `PuppeteerCaptureService` (thumbnails; renders our own HTML with `setContent`) | Browser launch and screenshot code. **Not** its network posture: see §4. |

## 3. The pipeline

All work runs in the worker, never inside an HTTP request.

1. **URL guard** (§4). Up to 4 URLs per request. MVP: only the pasted pages, no crawling.
2. **Capture**, per URL, in a fresh incognito browser context:
   - screenshots: desktop 1440×900 (first view + full page capped at ~4000 px), mobile 390×844;
   - computed styles read in the page:
     - colours by area (backgrounds, text, buttons and links = accents);
     - `:root` CSS variables (often the brand tokens);
     - font families and sizes of h1/h2/body/button;
     - border radius, spacing, shadows;
   - logo candidates: `<svg>`/`<img>` in the header with "logo" in class, alt or src; favicon; `og:image`;
   - meta: title, description, `og:*`, `lang`;
   - structure outline: landmarks and the sequence of sections (header, hero, features, testimonials,
     pricing, CTA, footer), from the cleaned DOM — an outline, never the HTML itself;
   - text sample for the tone (~1,500 chars of main content).
3. **Deterministic tokens** (no LLM): palette (CSS colours weighted by area, cross-checked with the
   screenshot pixels), font pairing, radius/spacing scale → JSON `styleTokens`.
4. **One vision call** per URL: screenshots + tokens + outline → the **style card**:
   - ≤ 300 words: mood, layout patterns, typography, imagery, density, tone of voice, do/don't;
   - moodboard tags mapped to the existing taxonomy.
   Same task setting and cost ledger as the image analysis.
5. **Store** on the `url_reference` asset (extract once): screenshots as derived files, `styleTokens`,
   style card as `renderedFragment`, status pending → ready/failed. A re-fetch is an explicit button.
6. **Use:**
   - **Vibe:** the card enters the generation as inspiration context;
   - **Brand page:** tokens and card become a *proposal* of brand assets, and the user accepts item by
     item with a policy (palette `must_use`, font `prefer`…).

**Why no PDF of the page:** a PDF adds nothing that screenshot + computed styles + outline do not
already give, and costs time. A brand book PDF that the user uploads keeps its existing path.

**"Structure" means an outline, not a template:** we tell the model "hero with left text and right
image, three feature cards, a testimonial strip", never paste the other site's HTML/CSS. It is
cheaper in tokens, generalises better, and copies no one's code.

## 4. Security: SSRF first

The worker on office-01 can reach the stack's internal network (MongoDB), the `llm` network (Ollama)
and, through the host, the office LAN. A pasted URL like `http://mongodb:27017`, `http://192.168.1.1`
or a cloud metadata address must never be fetched. The guard alone in Node is not enough, because the
headless browser resolves DNS and follows sub-requests by itself.

- **Isolation (recommended, needs IT-Manager):** a dedicated `fetcher` container on an egress-only
  network: internet yes, no `interna`, no `llm`, RFC 1918 / loopback / link-local / CGNAT / metadata
  blocked by firewall. The worker sends it a job and gets files back.
- **Guard in code (always, also as a second layer):**
  - only `http`/`https`, ports 80/443, no credentials in the URL;
  - DNS resolved and every address checked (IPv4 and IPv6 private ranges), redirects ≤ 3, each hop
    re-checked;
  - Puppeteer request interception: every sub-request checked; downloads, WebSocket, `file:` and
    `data:` navigations blocked;
  - limits: 15 s navigation, 5 MB HTML, 25 MB total transfer, 30 s per URL, images only for the
    screenshot.
- **Identity:** honest user agent `AndyCodeCat-StyleReader/1.0`. Fetches are one user's explicit
  request (like opening the page in a browser), not crawling: robots.txt is not a gate for the MVP, but
  is respected for any later multi-page follow.
- **Rate:** per-user limit (e.g. 20 URLs/day), one job at a time per user.

## 5. Copying a style vs copying a site

- **Someone else's site → inspiration only:** palette, typography, rhythm, layout patterns. Logos,
  images and texts are not imported, and the generation prompt says so ("do not reproduce names,
  logos, texts or images of the reference").
- **The user's own brand → import.** A checkbox, "è il mio sito / ho i diritti", lets logo, tagline,
  contacts and texts become brand assets.
- **Never produce a look-alike** of a third-party site (phishing risk): the inspiration instruction
  also asks for an original composition. The publish-side checks already in place stay the backstop.

## 6. UX

**Vibe mode:**
- Links in the prompt are detected as chips, "🎨 Stile da example.com", which can be removed.
- Run step: "Leggo lo stile di 2 siti…" (~20–40 s). The run already waits for attachments.
- The workspace and Hub show the card and screenshots on the reference asset.

**Brand page** (user scope; the same panel in a kiosk guide project, G2):
1. Paste 1–4 links, optionally upload the logo or a brand book.
2. Press "Analizza".
3. A proposal table: palette chips, fonts, logo candidates, tagline, contacts, tone, style card.
4. Accept or discard each item, with its policy → saved as brand assets.

The existing brand UI is the base; nothing becomes brand without the user's click.

## 7. Phases

| Phase | Content | Size |
|---|---|---|
| U0 | URL guard + tests with hostile URLs; fetcher isolation with IT-Manager | 1–2 d |
| U1 | Capture service + deterministic tokens + outline, tested on local fixture pages | 2–3 d |
| U2 | `url_reference` enrichment (vision style card, ledger), Vibe chips, run wait, Layer D | 2–3 d |
| U3 | Brand page: proposal → brand assets (user scope and guide project) | 3 d |
| U4 | Multi-page (nav links, ≤ 3, robots.txt), refresh, cache | 1–2 d |

U3 pairs with kiosk G2: the guide project's brand is exactly what the Brand page writes.

## 8. Decisions for the owner

1. Third-party sites: inspiration only, nothing imported (recommended)?
2. Import of logo and texts only with the "my site" declaration (recommended)?
3. MVP: only the pasted pages, no crawling (recommended)?
4. Fetcher isolated on its own egress-only network via IT-Manager (recommended), or the in-code guard
   only for the first tests on localhost?
5. Cost: one vision call per URL (estimate €0.01–0.03), charged to the user like the image analysis?

## 9. Input from llmserver

Pending: tips on fetch/cleaning, SSRF, page selection, visual extraction, caching and reusable
services were asked to the llmserver session on 2026-12-08.
