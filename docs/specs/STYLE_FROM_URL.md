# Style from URL — "copia questo stile" and the Brand page

Status: analysis (2026-12-08), owner request. U0–U1 implemented, plus a static style reading without a browser (HTML + linked CSS) as the base layer that always runs, the capture refining it when available ([WEB_REFERENCE_MODULE.md](WEB_REFERENCE_MODULE.md) §4.1); U2 wired into Vibe with the result shown at once (card in the composer, the run notification and the Project Hub, "Rileggi") without the vision style card (§7); U3–U4 not implemented.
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
2. **Static fetch first** (pinned-IP HTTP client, §4): meta, `lang`, nav links, main text for the
   tone. It is cheap, and it detects a bot wall or a block before the browser starts.
3. **Capture**, per URL, in a fresh incognito browser context with no persistent cookies:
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
   Before measuring and shooting (llmserver's pitfalls):
   - **cookie walls:** remove or hide the overlays with CSS;
   - **lazy loading:** scroll programmatically, then wait for network idle, with a cap;
   - **late web fonts:** wait for `document.fonts.ready`;
   - **an SPA with an empty static DOM:** rendering is what fixes it.
   **Bot walls / Cloudflare challenges are never bypassed:** the result is "sito non leggibile
   automaticamente", and the user is asked for a screenshot or an upload instead.
4. **Deterministic tokens** (no LLM): palette (CSS colours weighted by area, cross-checked with the
   screenshot pixels), font pairing, radius/spacing scale → JSON `styleTokens`.
5. **One vision call** per URL: screenshots + tokens + outline → the **style card**:
   - ≤ 300 words: mood, layout patterns, typography, imagery, density, tone of voice, do/don't;
   - moodboard tags mapped to the existing taxonomy.
   Same task setting and cost ledger as the image analysis. **Colours always come from the DOM**: a
   vision model gets hex values wrong, so it only describes layout, hierarchy and components.
6. **Store** on the `url_reference` asset (extract once): screenshots as derived files, `styleTokens`,
   style card as `renderedFragment`, status pending → ready/failed. A re-fetch is an explicit button;
   identical normalised URLs reuse the capture for 24 h (hash cache).
7. **Use:**
   - **Vibe:** the card enters the generation as inspiration context;
   - **Brand page:** tokens and card become a *proposal* of brand assets, and the user accepts item by
     item with a policy (palette `must_use`, font `prefer`…).

**Why no PDF of the page:** a PDF adds nothing that screenshot + computed styles + outline do not
already give, and costs time. A brand book PDF that the user uploads keeps its existing path.

**"Structure" means an outline, not a template:** we tell the model "hero with left text and right
image, three feature cards, a testimonial strip", never paste the other site's HTML/CSS. It is
cheaper in tokens, generalises better, and copies no one's code.

## 4. Security: SSRF first

The worker on the production server can reach the stack's internal network (MongoDB), the `llm` network (Ollama)
and, through the host, the office LAN. A pasted URL like `http://mongodb:27017`, `http://192.168.0.1`
or a cloud metadata address must never be fetched. The guard alone in Node is not enough, because the
headless browser resolves DNS and follows sub-requests by itself.

- **Isolation (recommended, needs the infrastructure operator):** a dedicated `fetcher` container on an egress-only
  network: internet yes, no `interna`, no `llm`, RFC 1918 / loopback / link-local / CGNAT / metadata
  blocked by firewall. The worker sends it a job and gets files back.
- **Guard in code (always, also as a second layer):**
  - only `http`/`https`, ports 80/443, no credentials in the URL;
  - DNS: every A/AAAA record checked (private, loopback, link-local, 169.254/16, ULA, IPv4-mapped
    IPv6), redirects followed by hand (≤ 5), each hop re-checked;
  - **DNS rebinding:** the HTTP client connects to the IP that was validated (a pinned lookup, as
    llmServer's `web-url-fetch.service.ts` does with undici). The browser cannot be pinned the same way,
    so it goes through an egress proxy applying the same rules (or `--host-resolver-rules`), and runs in
    the isolated container;
  - Puppeteer request interception: every sub-request checked; downloads, WebSocket, `file:` and
    `data:` navigations blocked;
  - limits:
    - 15 s navigation (clamped 2–60 s), 30 s per URL;
    - 10 MB per response, 64 KB of headers, 25 MB total transfer;
    - only allowed content types;
    - images only for the screenshot;
  - 1 request per second per host.
- **Identity:** an honest, generic user agent with an info URL (`AndyCodeCat-StyleReader/1.0 (+…)`).
  Pasted pages are one user's explicit request (like opening the page in a browser). robots.txt is
  respected as a courtesy, and always for the multi-page follow.
- **Reuse:** llmServer's SSRF guard (`src/common/services/web-url-fetch.service.ts`) is AGPL-3.0 like
  this repository: it can be adapted here, crediting its origin.
- **Rate:** per-user limit (e.g. 20 URLs/day), one job at a time per user.

## 5. Copying a style vs copying a site

- **Someone else's site → inspiration only:** palette, typography, rhythm, layout patterns. Logos,
  images and texts are not imported, and the generation prompt says so ("do not reproduce names,
  logos, texts or images of the reference").
- ~~The user's own brand → import~~ — dropped by the owner (§8): every URL is inspiration.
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
| U0 | URL guard + tests with hostile URLs; fetcher isolation with the infrastructure operator | 1–2 d |
| U1 | Capture service + deterministic tokens + outline, tested on local fixture pages | 2–3 d |
| U2 | `url_reference` enrichment (vision style card, ledger), Vibe chips, run wait, Layer D | 2–3 d |
| U3 | Brand page: proposal → brand assets (user scope and guide project) | 3 d |
| U4 | Multi-page: home + 2–4 pages from the main nav (same origin, one per template; sitemap only to pick different page types), refresh | 1–2 d |

U3 pairs with kiosk G2: the guide project's brand is exactly what the Brand page writes.

## 8. Decisions (owner, 2026-12-08)

1. **Same treatment for every URL.** The user's own site or someone else's, it is always *inspiration*
   from public web pages: there is no "my site" declaration, and the "import" path of §5 is dropped.
   Logos, texts and images of a page are never imported. The user uploads their own logo as a brand
   asset, as today.
2. **Extract what is reasonably possible, without overdoing it:** style, text style (tone, typography),
   CSS tokens, images (as references), brand colours, structure.
3. **Vibe:** when the prompt contains links, reading them is the first step of the run, right away.
4. **One reusable module** (`ReadWebReference`), callable in a background run step, awaited in a
   request, or synchronously. Its output is context + directives for the model, like an analysed
   attachment: it can add context to a brief, compile sections, or guide a single edit.
5. Still open: fetcher isolation on the production server (infrastructure operator), and the cost of the vision call per URL.

**Work started 2026-12-08:** U0–U1 (guard, static fetch, capture, tokens, context block) on
`feat/style-from-url`. U2 (Vibe wiring: `reading_links` run step, interactive reading, storage on
`url_reference` assets, one STYLE REFERENCE block for brief and generation, limits) on
`feat/style-from-url-vibe` — see [WEB_REFERENCE_MODULE.md](WEB_REFERENCE_MODULE.md) §7. On the same
branch: the static style reading "like curl" (HTML + linked CSS, never JavaScript; §4.1), so links are
read in production while the capture is refused; the card of what was extracted, shown at once; and
`npm run web-reference:try` to try any site from the terminal. The vision style card is not built yet.

## 9. Input from llmserver (2026-12-08)

Integrated above. In short:
- llmServer does no crawling: it prefers structured sources (sitemap, REST, Markdown export), and for
  single URLs uses a static fetch (undici, no JS). Headless is needed here anyway, because a style
  needs computed styles and screenshots.
- Pitfalls: SPA, cookie walls, lazy loading, late fonts, bot walls (§3). Never bypass a bot wall.
- SSRF with a pinned IP and an egress proxy for the browser (§4).
- 3–5 pages are enough for a style; home and "chi siamo" are enough for the tone (U4).
- Colours from the DOM, the vision model only for the description (§3).
- Cache 24 h, 1 req/s per host, no persistent cookies.
- No rendering or screenshot endpoint exists in the llm-runtime: the capture is ours.
