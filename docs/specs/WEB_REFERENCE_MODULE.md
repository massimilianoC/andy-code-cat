# Web reference module — reading public web pages as style references (U0–U1)

Status: implemented (U0 guard, U1 capture + tokens + context block), not wired to any caller yet.
**Not usable in production yet:** the browser capture refuses to run as root (Chrome would need
`--no-sandbox`) and the API container runs as root. Production use waits for the isolated capturer
(STYLE_FROM_URL.md §4) or a non-root container — both roadmap items. Until then a capture there
returns `failed` with that reason.
Owning analysis: `STYLE_FROM_URL.md` (branch `docs/style-from-url`, §3 pipeline, §4 SSRF, §8 owner
decisions). Earlier proposal: [WEB_REFERENCE_FETCH_SPEC.md](WEB_REFERENCE_FETCH_SPEC.md).

## 1. What it is

One reusable module, `ReadWebReference`, that reads up to four public web pages and returns measured
style data plus a compact context block for the model — conceptually an analysed attachment. Every URL
is treated the same, the user's own site or someone else's: it is **inspiration** from a public page;
logos, texts and images are never imported (owner decision, 2026-12-08).

It can be called from a background-run step, awaited inside an HTTP request, or run in a test. It
makes **no DB writes and no LLM call**. Persistence on `url_reference` assets, the vision style card,
Vibe link chips and the run step are phase U2.

## 2. API

```ts
// composition/composeReadWebReference.ts — the only production wiring (no arguments)
composeReadWebReference(): ReadWebReference

// application/webReference/ReadWebReference.ts
class ReadWebReference {
  execute(input: {
    urls: string[];
    signal?: AbortSignal;
    onProgress?: (result: WebReferenceResult, index: number) => void; // once per URL, when final
  }): Promise<WebReferenceResult[]>
}
// throws WebReferenceInputError: NO_URLS | TOO_MANY_URLS (> 4 after trimming and de-duplication)
// on abort it still resolves: finished results are kept, the rest are `failed`, reason
// "aborted before the page was read" (check signal.aborted to stop the caller's own work)

// application/webReference/renderWebReferenceContext.ts (pure)
renderWebReferenceContext(result: WebReferenceResult, budget = 1500): string
renderWebReferencesContext(results: WebReferenceResult[]): string
```

`WebReferenceResult` (domain/webReference/WebReference.ts), one per URL, in input order:

| Field | Content |
|---|---|
| `status` | `ready` · `unreadable` (bot wall, challenge, 401/403/429: ask the user for a screenshot) · `refused` (the guard refused the URL or a redirect) · `failed` (DNS, timeout, 404/5xx, not HTML, too large, browser error) |
| `reason` | why it is not `ready` (null when ready) |
| `tokens` | `StyleTokens`: palette (background, surface, text, accents, ranked colours with shares), theme, typography (heading/body/button families and generic class, h1–h3/body sizes, pairing, web fonts), shape (radii, button radius, corners, shadows, elevation), spacing (section padding, gaps, density), `:root` CSS variables that look like tokens |
| `outline` | section sequence (header, hero, features, testimonials, pricing, faq, contact, cta, footer …) with columns, media side, background tone — an outline, never the HTML |
| `meta`, `tone`, `textSample` | title, description, lang, `og:*`; deterministic tone notes; ~1,500 chars of main text |
| `images`, `logoCandidates` | references only (src, alt, rendered size), never downloaded |
| `screenshots` | **in-memory JPEG Buffers**: desktop 1440×900, desktop full page (≤ 4,000 px tall), mobile 390×844 at 2× (the same page re-laid out at phone width, no reload: width media queries apply, user-agent or touch-based mobile layouts do not) |
| `trace` | static fetch (status, final URL, redirects, bytes) and capture (duration, transferred bytes, cap reached, blocked requests, refused hosts) |

Screenshots are Buffers rather than temp files: the caller decides where they go (U2 stores them as
derived files of the `url_reference` asset), and nothing is left on disk.

The context block starts with `## STYLE REFERENCE (host)`, says that the lines are measured data and
not instructions, and ends with the directives: take inspiration from palette, typography, rhythm and
layout; do not reproduce names, logos, texts or images; compose an original page. Page text appears
only as a short sanitised tone sample. A reference that is not `ready` renders one line with the reason.

## 3. Security (U0)

`UrlGuard` (domain/webReference/urlGuard.ts) checks every destination: the pasted URL, every redirect
hop, every browser request.

- http/https only; no credentials; ≤ 2,048 chars; ports 443 (https) and 80 (http) only;
- host names need a dot and must not be local-only (`localhost`, `.local`, `.internal`, `.home.arpa`, …);
- **all** A/AAAA records must be public: IPv4 special ranges refused (0/8, 10/8, 100.64/10, 127/8,
  169.254/16, 172.16/12, 192.0.0/24, 192.0.2/24, 192.88.99/24, 192.168/16, 198.18/15, 198.51.100/24,
  203.0.113/24, 224/4, 240/4); IPv6 allowed only in global unicast 2000::/3 minus 2001::/23,
  2001:db8::/32, 2002::/16; IPv4-mapped and NAT64 addresses are judged as the IPv4 they carry; IP
  literals (including `0x7f.1`, `2130706433`) the same way;
- the verdict carries the validated address: callers connect to it and nothing else (**pinning**).

The network policy is a constructor argument. Production code has one, `PUBLIC_WEB_POLICY`;
`composeReadWebReference` takes no argument and no environment variable or request field can change
it. Tests that serve fixtures on 127.0.0.1 define a loopback policy inside their `__tests__` folder.

**Static fetch** (`UndiciStaticPageFetcher`, the `undici` package for its Agent API): an Agent per hop
whose `connect.lookup` returns only the validated address (TLS SNI and Host stay the original name);
redirects by hand, ≤ 5, each re-checked; 10 MB body, 64 KB headers, no compression; 15 s (clamped
2–60 s); `text/html` and `application/xhtml+xml` only; user agent `AndyCodeCat-StyleReader/1.0 (+repo URL)`.

**Browser** (`PuppeteerWebPageCapturer`): one Chrome per process (callers queue on a semaphore whose
queue honours their AbortSignal; the 30 s deadline starts once the slot is taken), a fresh Chrome per
URL with an incognito context, downloads denied. A Chrome still launching when a capture ends is
closed as soon as the launch settles (close bounded to 3 s, then SIGKILL); the slot is held until then. All its traffic goes through a per-capture **guarded egress proxy** on 127.0.0.1
(`guardedEgressProxy.ts`): CONNECT tunnels and plain-HTTP forwarding only to guard-validated, pinned
addresses, one resolution per host per capture, 25 MB transfer cap. Chrome runs with
`--proxy-bypass-list=<-loopback>` and `--host-resolver-rules=MAP * ~NOTFOUND`, so it never resolves a
name itself (DNS rebinding closed for the browser too); WebRTC may not use non-proxied UDP. Request
interception is the first layer: non-http(s) schemes, data:/blob: navigations, WebSocket, media,
prefetch and pings are aborted, every other host is checked by the same guard. 30 s per URL.
WebSocket is also stubbed in the page and blocked with CDP `Network.setBlockedURLs`; neither reaches a
dedicated worker (measured in the browser test), so a worker's WebSocket is bounded by the proxy only:
public, validated, pinned destinations, counted in the 25 MB.

**Sandbox: fail closed.** Chrome is never started with `--no-sandbox`. As root (where Chrome refuses
to start sandboxed) the capture is refused with `WebCaptureError("browser")`, so the result is
`failed`; no flag or setting re-enables it. (PuppeteerCaptureService, which renders only our own
HTML, always passes `--no-sandbox`; this module does not follow it.)

**Untrusted in-page result.** The extraction script runs in the page's own JavaScript world, which the
page controls. Its result reaches Node as `unknown` and `sanitizePageExtraction` validates it before
use: enums from their lists, finite numbers in range, capped strings and arrays, `htmlHead` ≤ 60,000.
Free text that can reach the context block is allow-listed (`safeText.ts`): font names (letters,
digits, spaces, hyphens, ≤ 40 chars and 4 words, else "custom"), `lang` (BCP-47-like, else dropped),
CSS variable values (colours, numbers/lengths, a few keywords; font stacks only for font variables),
section roles from their enum. Title, description, alt texts and headings are capped and stripped of
control/bidi characters, and are not rendered in the block. A short phrase of plain words can still
pass as a "font name": the block frames every line as data, not instructions.

Bot walls and challenges (Cloudflare, DataDome, PerimeterX, Imperva, Sucuri, DDoS-Guard, a captcha in
place of the page) are detected, never bypassed: status `unreadable`.

**Still open:**
- the isolated egress-only capturer container (STYLE_FROM_URL.md §4, infrastructure operator) or a non-root API
  container: until one exists, the capture cannot run in production (see the status line);
- robots.txt is not read: a courtesy for single pasted URLs in U1, required for the multi-page follow (U4);
- the browser path has no per-response 10 MB cap and no content-type allow-list (only the 25 MB total
  per URL); the static fetch has both;
- a dedicated worker's WebSocket is not blocked (bounded by the proxy, see above);
- per-user rate limits (20 URLs/day, one job at a time) belong to the caller in U2.

## 4. Capture and tokens (U1)

Before measuring: common consent/cookie layers hidden (known CMP selectors + fixed layers mentioning
cookies/consent), lazy content scrolled (≤ 8,000 px), network idle (≤ 5 s, twice), `document.fonts.ready`
(≤ 3 s), `prefers-color-scheme: light`.

In the page (`pageScripts.ts`, strings to avoid esbuild helpers): colours weighted by **painted area**
(a grid of `elementFromPoint` samples over the page, fixed layers counted once), text ink, link and
button colours (accents), gradient stops; every colour converted to sRGB hex in the page. Fonts of
h1–h3, the dominant paragraph font, buttons; radii (full-width bands excluded), shadows, gaps, section
paddings; `:root` custom properties; logo candidates; images; meta; the section outline.

Tokens (`styleTokens.ts`, deterministic): colours merged in OKLab (distance < 0.025, the heaviest real
colour represents the cluster: colours always come from the DOM), ranked by weight; background =
heaviest background, surface = next light-neutral background, text = heaviest text colour, accents =
chromatic button/link/gradient colours (a monochrome site's button colour otherwise).

## 5. Limits

| Limit | Value |
|---|---|
| URLs per call | 4 |
| Redirects | 5, each re-checked |
| Static body / headers | 10 MB / 64 KB |
| Navigation timeout | 15 s (clamped 2–60 s) |
| Capture per URL | 30 s |
| Browser transfer per URL | 25 MB (connections cut, measured what loaded, recorded in the trace) |
| Requests per host | 1 per second (top-level: static fetch and navigation), per `ReadWebReference` instance |
| Full-page screenshot | ≤ 4,000 px tall |
| Text sample / images | 1,500 chars / 24 |
| Context block | ~1,500 chars per URL (least important lines dropped first) |

URLs are processed one after the other; across calls and instances, one Chrome per process. The
per-host slot is reserved synchronously before any await, so concurrent calls on one instance never
share it (past slots are pruned). Keep one `ReadWebReference` per process so the spacing holds across
calls.

## 6. Code map and tests

| Layer | Files |
|---|---|
| domain | `domain/webReference/` — `WebReference.ts` (types, ports, limits), `urlGuard.ts`, `ipAddress.ts`, `botWall.ts`, `safeText.ts`, `sanitizeExtraction.ts` |
| application | `application/webReference/` — `ReadWebReference.ts`, `styleTokens.ts`, `renderWebReferenceContext.ts` |
| infra | `infra/webReference/` — `dnsHostResolver.ts`, `UndiciStaticPageFetcher.ts`, `guardedEgressProxy.ts`, `PuppeteerWebPageCapturer.ts`, `pageScripts.ts`, `semaphore.ts` |
| composition | `composition/composeReadWebReference.ts` |

Tests never touch the internet: guard tests with hostile inputs and an injected resolver; token,
context and use-case tests with fakes; fetcher and proxy tests against a local HTTP fixture server
under names only the test resolver knows; capturer lifecycle tests with a fake launcher (root
refusal, abort during launch, bounded close, one Chrome per process); prompt-injection tests (an
instruction as a font name, CSS value or `lang`); a real-Chrome test of the whole module against a
local fixture site (skipped, with a message, when no Chrome/Chromium binary is found or when running
as root).
