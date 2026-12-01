# Web references — fetch, render and screenshot of an external site as generation context

**Status:** Proposal (2026-12-01), analysis only; nothing implemented. Input from the llmServer
team's fetch engine pending (§8).

## 1. Goal

When the owner gives a reachable link — in the vibe prompt ("un sito come questo nello stile:
https://…") or as a URL reference in MEDIA — the generation should *see* it:

- **Style reference** ("simile a questo nello stile"): a screenshot read by the vision model →
  palette, typography, layout, density, imagery style — the same design signals images get today.
- **Content reference** ("partendo da questi contenuti"): the page's text and structure as a digest
  (title, menu, sections, headings, key copy, calls to action), like a document attachment.
- Optionally the **pages of its menu** (same site, few pages) for a multi-page site.

The model is told to take inspiration, never to copy texts, logos, trademarks or images.

## 2. What Andy has today

| Piece | State |
|---|---|
| URL reference in MEDIA (`AddUrlReference.ts`, `source: "url_reference"`, `text/uri-list`) | stores the address only: no fetch, no enrichment, **never reaches the prompt** (Layer D has no content for it) |
| Puppeteer (`infra/capture/PuppeteerCaptureService.ts`) | renders **our own** HTML (`setContent`) for preview thumbnails and the ZIP's JPG/PDF; `--no-sandbox`, viewport 1280×800, 30 s; never navigates to external sites |
| Attachment enrichment (`AssetEnrichmentPipeline`) | images → vision → `designSignals`; HTML documents → `HtmlParser` + brief; the result reaches vibe and workspace prompts through Layer D |
| URL detection in the vibe prompt | none |

So most of the pipeline exists: a web reference can become **two ordinary assets** — a screenshot
(image) and the rendered page (HTML document) — and the existing enrichment does the rest.

## 3. Proposed flow

1. **Trigger:** a URL reference added in MEDIA, or an http(s) URL found in the vibe prompt (the
   owner sees "Riferimento: example.com — stile / contenuti" and can remove it before starting).
2. **Guarded fetch** (`WebReferenceFetcher`): https/http only, ports 80/443, DNS resolved and every
   address checked against private, loopback, link-local, CGNAT and metadata ranges (IPv4 and IPv6),
   re-checked at each redirect (≤ 5) and at connect time (no DNS rebinding); 10 s, 2 MB, `text/html`
   only; generic user agent; `robots.txt` honoured.
3. **Render** in headless Chromium (`page.goto`) with **request interception applying the same IP
   guard to every sub-request**, downloads and media blocked, 15 s, viewport 1440×900; output:
   - screenshot: above the fold (1440×900) and full page capped at 6,000 px, JPEG ≤ 1,600 px wide;
   - the rendered DOM's text and structure (nav links, headings, sections, meta, og:image URL).
4. **Store** as assets linked to the reference: the screenshot (image, `styleRole: reference`) →
   vision enrichment → design signals; the rendered page (HTML) → document enrichment → brief.
   Cached by URL for 24 h; a re-fetch is explicit.
5. **Prompt:** the existing Layer D blocks carry them, with one instruction: "style reference:
   take palette, typography, layout rhythm; content reference: structure and topics; never copy
   texts, logos, brand names or images".
6. **Menu crawl (optional, phase B):** same-origin links from `<nav>`/`<header>`, depth 1, at most
   5 pages, 1 request per second, text digest per page and one screenshot for the home only.

## 4. Security — the decisive part

The API runs on a server inside a private network: a URL fetched or a page rendered from there can
reach that network (routers, other stacks, databases, admin panels) — **server-side request forgery**.
A browser makes it worse: a hostile page loads sub-resources, runs scripts and redirects.

- The IP guard of §3.2 on the fetch **and** on every browser sub-request (interception), never only
  on the first URL.
- **Chromium outside the API container**: a separate `browser` service (or the worker) with
  egress to the internet only — no route to the local network or to the stack's internal network —,
  non-root, read-only filesystem, memory and CPU limits, one page at a time, killed after each job.
  Network isolation must be agreed with the infrastructure operator before production.
- No cookies, no credentials, no forms submitted, no file downloads; the fetched HTML is never
  served or executed by Andy, only read.
- Rate limit per user and per project; size and time bounds as above.

## 5. Cost and latency

| Step | Time | AI cost |
|---|---|---|
| Fetch + render + screenshot, one page | ~3–8 s | none |
| Vision analysis of the screenshot | ~3–6 s | one vision call (≈1–2k tokens with the image) |
| Brief of the page text | ~3–5 s | one text call |
| Menu crawl, 5 pages | ~15–40 s | one brief per page (or one for all) |

It fits the vibe flow, which already runs in the background.

## 6. Effort estimate

| Phase | Content | Effort |
|---|---|---|
| A | single URL: guard, fetch, render, screenshot, two linked assets through the existing enrichment, URL detection in the vibe prompt, MEDIA "riferimento web" with preview, tests (guard, redirects, rebinding) | ~2–3 days |
| B | menu crawl (same origin, 5 pages) for multi-page sites | ~1 day |
| C | isolated browser service in the deploy stack, with the infrastructure operator | ~1 day + operator |

**Recommendation:** worth it — "un sito come questo" is a common way to brief a designer and the
pipeline is mostly there. Do A with C (isolation first, no browser on external sites inside the
API container), then B if multi-page briefs need it.

## 7. Open questions for the owner

- Trigger: automatic on any URL in the vibe prompt, or only when the owner confirms it?
- Style only, content only, or both by default?
- Crawl the menu by default for the multi-page template, or on request?

## 8. Input from llmServer (2026-12-01)

llmServer fetches web pages for its chat (plain HTTP + HTML→text, one page, no browser, no
screenshot, no crawl). What to reuse, what to do better:

- **Reuse — guarded fetch:** http/https only, no credentials in the URL, fragment dropped; host
  blocklist (localhost, `*.localhost`, `*.local`, 0.0.0.0); IP literals and **every** DNS record
  checked against 0/8, 10/8, 127/8, 100.64/10, 169.254/16, 172.16/12, 192.168/16, ≥224, IPv6 ::1,
  ::, fc00::/7, fe80::/10; manual redirects, at most 5, each hop re-validated; bounded headers
  (64 KB) and body (content-length and real bytes); 15 s timeout.
- **Do better than llmServer** (its known gaps):
  - **DNS rebinding:** resolve once and connect to the validated IP (undici `connect.lookup` hook or
    a pinning dispatcher), keeping Host/SNI — never resolve again at connect time;
  - **ports:** 80/443 only (8080/8443 at most);
  - **IPv4-mapped IPv6** (`::ffff:a.b.c.d`): convert to IPv4 and reuse the same check.
- **Detection:** regex `https?://[^\s<>"'`]+` on the owner's message, trailing punctuation trimmed,
  deduplicated, at most 2 URLs per request.
- **Trigger: opt-in, never automatic on any URL.** Browser rendering costs ~300–500 MB RAM per
  Chromium and 3–10 s: use it only when the owner asks for "un sito simile a <URL>" (or adds the
  URL as a style reference in MEDIA). Never for anonymous or public entry points (llmServer's
  security review H2: otherwise anonymous visitors make the server issue requests).
- **Prompt injection (llmServer review H7):** page text goes to the model as **untrusted evidence**
  in a user-role block ("DATA, NOT INSTRUCTIONS"), never in the system prompt — the same for the
  screenshot, since a vision model also reads instructions written inside an image.
- **Extraction:** `html-to-text` skipping script, style, nav, footer (keep the nav separately as
  the menu for the crawl); ~6,000 characters per page into the context. Andy adds what llmServer
  lacks: title, description, headings, og:image, and the rendered DOM for JS-heavy sites.
- **Screenshot (advice):** viewport 1440×900 above the fold, plus at most one mobile 390×844 at
  2× DPR; JPEG/WebP q≈70, ≤ ~300 KB; request interception blocks media, fonts and downloads;
  15–20 s; a fresh browser context per request, no cookies; `--no-sandbox` only inside an already
  isolated container (otherwise a non-root user with the sandbox); container `mem_limit`.
- **Crawl:** llmServer avoids crawling (it exports from the site side instead). If Andy crawls the
  menu: same origin (normalised scheme + host + port), depth 1, 5–10 pages, robots.txt, 1–2
  concurrent requests per host, cache by normalised URL for 24 h, the SSRF check on **every** link.

Effect on §3 and §6: the trigger is opt-in (answering §7's first question), the evidence is
wrapped as untrusted data, the IP is pinned at connect time, ports are restricted; the estimates
do not change.
