# Platform runtime — `window.Andy`

> **Status:** core, registry, bundle and Arcade module built (slice P2 of
> SDK_PLAN_REVIEW_2026-11-30.md (retired)); `site` module
> (`Andy.site`, pages and mobile menu, §7) built on contract (a) of
> PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md (retired). Delivery decided in
> the AL-032 proposal [ANDY_RUNTIME_DELIVERY_PROPOSAL.md](ANDY_RUNTIME_DELIVERY_PROPOSAL.md).
> **Code:** `packages/contracts/src/andyRuntime.ts` (registry, plan, bundle, injection),
> `andyRuntimeModules.ts` (core and form sources), `arcade.ts` (the `arcade` module),
> `andyRuntimeErrors.ts` (error codes), `runtimePlan.ts` (plan schema), `sha256.ts`, `andySite.ts`
> (the `site` module, its markers, page anchors and prompt block), `andyRuntimeKit.ts` (the export
> kit's `kit` transport, EXPORT_AND_PUBLISH_SPEC §B1.7).
> **Next slices on top of it:** `data` (D3b, `Andy.data`), `sound` (S1).

## 1. What it is

One platform-owned script per document, made of modules. Generated code uses public objects —
today `window.AndyArcade` (also `Andy.arcade`) and the form slot — and never reimplements touch
controls, form delivery, saves or anything else a module owns.

```text
window.Andy        frozen; { version, modules[], arcade? }       ← public, generated code may read it
core (closure)     config, modules, adapters, transports, refuse  ← platform only, never on window
```

Every module is the body of a `(core, Andy)` function. The bundle is:

```text
/*! Andy runtime v1 | core,forms-ui,forms-capture,arcade */
;(function () {
if (window.Andy) return;          // one runtime per document
var SDK_VERSION = 1; var MODULE_IDS = [...];
<core>                            // reads data-andy-config from its own <script>
(function (core, Andy) { <module> })(core, Andy);   // one per module, dependencies first
core.seal();                      // freezes Andy, mounts modules once the DOM is parsed
})();
```

## 2. Registry and plan

`ANDY_RUNTIME_MODULES` lists each module once: id, version, dependencies, activation rule, source,
weight budget. Adding a module is one entry.

| Module | Version | Activation | Budget |
|---|---|---|---|
| `core` | 1 | whenever any other module is in the plan | 4 KB |
| `forms-ui` | 1 | the owner's form settings are enabled | 6 KB |
| `forms-mailto` | 1 | forms enabled, mode `mailto` | 4 KB |
| `forms-capture` | 1 | forms enabled, mode `capture` | 9 KB |
| `arcade` | 4 | the artifact names `AndyArcade` or `Andy.arcade`; the Arcade shell forces it | 24 KB |
| `site` | 1 | the artifact carries a marker: `data-andy-page` or `data-andy-menu-toggle` (activation kind `marker`) | 10 KB |
| `kit-transport` | 1 | whenever `forms-capture` or `arcade` is in the plan (inert unless the config names `kit`) | 6 KB |
| `analytics` | 1 | never from the document: publish forces it with `config.analytics.endpoint` (statistics beacons, PROJECT_HUB_SPEC.md §7); the ZIP forces it inert, without endpoint | 3 KB |
| `a11y` | 1 | never from the document: publish and the ZIP force it when the visitor accessibility companion applies (ACCESSIBILITY_LAYER_SPEC.md §3) | 12 KB |

`resolveAndyRuntimePlan({ sources, forms, force })` is pure: same inputs, same plan, in the API
and in the browser. It ignores the platform's own tags when it reads the sources, so a delivered
document never activates a module by containing the runtime. No module → no plan → no tag.

The plan (`runtime-plan-v2`) lists the SDK version, the transport, each module with version and
sha256, the capabilities served and the bundle file (`pf-runtime.<hash12>.js`). It is returned on
API responses that prepare a version; it is not stored in the version.

## 3. Transports — the seam for the export kit

A module that reaches a server never calls it directly: it asks `core.transport(capability)` and
gets the transport the delivery names in `config.transport` (`"platform"` when absent), or `null`.
There is no fallback to another transport: `null` is a refusal (`<CAP>_UNAVAILABLE`).

| Capability | Transport interface | `platform` implementation |
|---|---|---|
| `forms` | `canSubmit(formId, settings)`, `submit(formId, body, settings, signal) → Response` | `forms-capture`: `fetch` to `/p/{publishId}/_pf/forms/{formId}/submit`, the path the publish wrote in the config |
| `state` | `available()`, `request(op, key, value) → Promise` rejecting `{ code }` | `arcade`: the Arcade shell bridge (`postMessage`); unavailable outside the shell |

| Capability | `kit` implementation (`kit-transport`) |
|---|---|
| `forms` | `fetch` to `./_pf/forms/{formId}/submit` of the kit server; `canSubmit` false without the server |
| `state` | `./_pf/state/{key}` with the revision the transport last read (the shell bridge's rule), one request at a time |

The export kit's transport is `kit` (`ANDY_TRANSPORTS` in `runtimePlan.ts`, module `kit-transport`
in `andyRuntimeKit.ts`, EXPORT_AND_PUBLISH_SPEC §B1.7). The ZIP writes `transport: "kit"` and
`exportedAt` in the config. The server's presence is established once at boot (`file:` → absent
with no request; otherwise one `GET ./_pf/health` answering `{ andyKit: 1 }`) and exposed as
`Andy.capabilities` (`transport`, `server`, `exportedAt`, `ready`). A transport that has to find out
first exposes a `ready` promise; `forms-capture` waits for it before showing the "not available"
notice or submitting. That hook and the kit's own unavailable text are the only changes to the form
module; the Arcade module is unchanged.

## 4. Error model

Decided in SDK_PLAN_REVIEW §2.4; codes in `andyRuntimeErrors.ts`.

- Asynchronous operations **reject** with an `Error` whose `code` is in `ANDY_ERROR_CODES`
  (`STATE_*`, `FORMS_UNAVAILABLE`, `SITE_*`; later `DATA_*`, `SOUND_*`). They never resolve a
  failure object. A code outside the list coming from a transport becomes `<CAP>_UNAVAILABLE`.
- Invalid arguments are **rejected**, not thrown (`STATE_INVALID`), so one `.catch` covers all.
- Synchronous operations do not throw (`Andy.site.go()` returns `false`).
- Fire-and-forget calls return `undefined` (`submitScore`, `vibrate`).
- Every refusal emits `andy:refused` on `document` with `{ capability, op, code }` — never values.
  Forwarding it to the workspace inspector in preview is still to do.
- A contract test enumerates the public async methods and checks every rejection against the list.

## 5. Delivery — one injection point

`applyAndyRuntime(html, { js, forms, force, delivery })` strips every platform runtime tag (current
`data-andy-runtime`, legacy `data-pf-runtime-module` and `data-andy-arcade-runtime`), resolves the
plan and inserts **one** tag right after `<head>`. The public config (forms definitions, submit
paths; never a secret) is JSON in the tag's `data-andy-config` attribute, so the bundle file
depends only on the module set.

| Delivery | Tag | Used by |
|---|---|---|
| `inline-preview` | `<script data-andy-runtime=… data-andy-config=…>bundle</script>` | web `buildPreviewDoc` (workspace, admin versions, Arcade shell with `force: ["arcade"]`); API thumbnails, PDF/JPG capture |
| `external-files` | `<script src="pf-runtime.<hash12>.js" …></script>` + the file | publish, republish, ZIP export |
| `reference` | `<script data-andy-runtime=… data-andy-config=…></script>` (no code) | API responses to the workspace: the browser fills it in |

Versions never store the runtime: the write path (`CommitArtifactVersion`) strips any runtime tag
before normalising, so a version saved from a prepared view stays canonical. The same strip removes
the page anchors of `site` (§7.3), which `applyAndyRuntime` adds in `inline-preview` and
`external-files` and never in `reference`.

The form compiler (`FormRuntimeCompiler`) only compiles markup and returns the `forms` config;
`prepareArtifactServices` (API) and `buildPreviewDoc` (web) are the only callers of
`applyAndyRuntime`.

Form slot: `<div data-andy-form="contact"></div>` is taught (Layer V); `data-pf-form-id` is still
read, because versions generated before keep it.

## 6. Compatibility

- **Published copies are never rewritten.** A site published before P2 keeps its `pf-*.v1.js` files
  and `window.PageForgeRuntime`, or its inline Arcade SDK, until it is republished. The form submit
  path is unchanged (`POST /p/{publishId}/_pf/forms/{formId}/submit`); a test serves a frozen pre-P2
  directory byte-for-byte and submits its form.
- **Games:** G0 (no SDK) gets nothing outside the shell, as before; G1–G3 behave as their SDK version
  documented (browser suite `andyRuntimeBrowser.test.ts`). `AndyArcade` stays frozen and additive;
  `Andy.arcade === AndyArcade`.
- **ZIP:** an exported game carries the runtime: touch controls and canvas fit work offline. Saves
  and capture forms use the `kit` transport: they work with the kit's `server/server.mjs` and are
  refused otherwise (`STATE_UNAVAILABLE`, already handled by the `.catch` every game was told to
  write; a visible notice on the form).
- **CSP:** a published page carries no platform inline script; the browser suite serves a capture
  form under `Content-Security-Policy: script-src 'self'` and submits it.

## 7. `Andy.site` — pages and the mobile menu

Contract (a) of PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30 §7; code in `andySite.ts`.

### 7.1 Markers

| Marker | On | Rule |
|---|---|---|
| `data-andy-page="id"` | a section of `<main>` | id `^[a-z0-9]+(?:-[a-z0-9]+)*$`, ≤ 32 chars, unique, all pages share one parent, no page in a page, at most 12. The first is home. A marker breaking a rule is not a page and is refused with `SITE_PAGE_INVALID` |
| `data-andy-title="…"` | a page | optional; otherwise the text of the page's first `h1`/`h2` |
| `href="#/id"` | any link | goes to page `id`; the runtime keeps `aria-current="page"` on every link to the current page |
| `data-andy-menu-toggle` + `aria-controls` | a `button` | sets `aria-expanded` and `data-andy-open` on the controlled element; closes on Escape, on a link inside it, on a page change. No controlled element: `SITE_MENU_INVALID` |

### 7.2 Routing

Hash grammar `#/id` (one more `/segment` is reserved for record detail). Empty hash: home. On every
change: the other pages get `hidden` (the module's stylesheet makes `[data-andy-page][hidden]`
`display:none!important`), `document.title` becomes `<page title> — <site title>`, focus moves to
the page heading (not on first load), the window scrolls to the top, open menus close, and
`andy:site-page` fires on `document` with `{ id, from }` (`from` is `null` on first load). A plain
`#id` whose element sits in another page opens that page and scrolls to it; other plain anchors are
left to the browser.

Unknown page: the page does not change, the hash is restored with `history.replaceState`, then
`andy:refused` fires with `SITE_PAGE_NOT_FOUND`; on first load the home page shows a one-line notice
("Pagina non trovata." / "Page not found.") until the next navigation. Never another page.

Fragment link clicks (`href="#…"`, longer than `#`) are handled by the module through
`location.hash`: in a srcdoc frame the browser resolves a fragment link against the parent page and
would navigate the preview away. Modified clicks and `target` links are left alone.

Until the module has mounted, pages are `visibility:hidden` (no flash of every page); the module
sets `data-andy-site-ready` on `<html>` when done, also if mounting fails.

API: `Andy.site.go(id) → boolean`, `Andy.site.current() → id | null`, `Andy.site.pages() →
[{ id, title }]`, `Andy.site.onPage(fn) → unsubscribe`. The core has no generic `Andy.on`; the
document event `andy:site-page` serves code that prefers events.

### 7.3 Without JavaScript

Nothing is hidden by the model or the platform: every page is visible, in order. At delivery
`applyAndyRuntime` inserts `<a data-andy-anchor id="/{id}"></a>` as the first child of each page,
so a `#/id` link lands on its page. The closed menu is hidden only under
`html[data-andy-js] #site-menu:not([data-andy-open])`, a flag the module sets.

### 7.4 Contexts

Client-only, no transport: the same in the workspace preview, the published site and the ZIP.
Measured in Chrome: inside the sandboxed srcdoc preview a fragment navigation adds no history entry,
so Back and Forward are not part of the preview; links and `go()` are. Published and exported sites
have full history.

### 7.5 What the model is taught

When the preset's `pageModel` is `multi_page`, `buildPresetLayerFromPreset` adds
`ANDY_SITE_PROMPT_BLOCK` (PAGES + MOBILE MENU, about 170 tokens) to Layer B after VIEWPORT MODE.
Catalogue preset: `website-multipage` (skill folder
`docs/skills/template-skills/by-template/website-multipage/`). The one-page `website` preset is
unchanged and keeps its anchor navigation. A document with page markers is served by `Andy.site`
whatever its preset.

## 8. `Andy.data` — lists and detail pages from project records (D3b)

Contract (b) of PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30 §8; code in `siteData.ts` (markers,
query, module, prompt lines), owner side in PROJECT_DATA_STORE.md §9.2.

### 8.1 Markers

| Marker | On | Rule |
|---|---|---|
| `data-andy-list="collection"` | a container with exactly one direct `<template>` | one clone of the template per record, inserted after it, each with `data-andy-item="<key>"` |
| `data-andy-sort="field"` / `"-field"`, `data-andy-limit="n"` | the container | indexed, non-ref field; 1..50 (default 20). A list holding a nested list reads at most 12 parents |
| `data-andy-where-<field>="value"` | the container | equality on an indexed field; `{key}` inside a template means the key of the record being rendered (parent → children) |
| `data-andy-field="field"` / `"ref.field"` | inside a template or a detail page | `textContent` (numbers through `Intl.NumberFormat`), `<time>` gets `datetime` + a localised date, `<a>` gets `href` for http(s) values. Never `innerHTML`. A dot path expands the ref (one level) |
| `data-andy-if="field"` | idem | removed when the value is empty, `false` or missing |
| `data-andy-empty` | a direct child of the container | shown when the list has no record |
| `data-andy-record="collection"` | a `data-andy-page` | on `#/<page>/<key>` the record fills the page's fields; nested lists may use `{key}` |
| `data-andy-link="page"` | an `<a>` in a template | `href="#/<page>/<key>"` |

Rendering sets `aria-busy` during a read. A failure is never an empty list: the container gets
`data-andy-state="error"` and a one-line notice (`data-andy-notice`, "Contenuti non disponibili." /
"Contenuto non trovato."), and `andy:refused` fires with the code. A list naming a collection the
delivered version does not declare is refused before any read (`DATA_COLLECTION_NOT_FOUND`).
Without JavaScript lists show nothing (records are read at run time; search indexing is not a goal).

### 8.2 API and transports

`Andy.data.list(collection, { where, sort, limit, cursor, expand }) → { items, next }` and
`Andy.data.get(collection, key) → record`; rejections carry `DATA_UNAVAILABLE`,
`DATA_COLLECTION_NOT_FOUND`, `DATA_RECORD_NOT_FOUND` or `DATA_QUERY_INVALID`. A record is
`{ key, ...public fields }`; a ref is the target's key, or the target's fields without its own refs
when expanded, `null` when the target is missing or not published.

Reads go through `core.transport("data")`, registered by the module under `platform` from the
config the delivery writes (`data-andy-config` → `data`):

| Delivery | `data` config | Transport |
|---|---|---|
| published site | `{ collections, base: "/p/{publishId}/_pf/data" }` | `httpData(base)`: `GET {base}/{collection}?…`, `GET {base}/{collection}/{key}` |
| workspace preview | `{ collections, dataset }` (the workspace fetches it, PROJECT_DATA_STORE §9.2) | `localData(dataset)`: `ANDY_DATA_QUERY_SOURCE` in memory |
| server preview, ZIP (today) | `{ collections }` | none: lists show the notice until the export kit adds its transport |

`core.localData(dataset)` is exposed to other modules: the export kit's `data` transport (kit step 2,
`site/andy-data.js`) is one `core.registerTransport("data", "kit", core.localData(…))`. The
in-memory query and the public route follow one rule set (`normalizeSiteDataQuery`): filter, stable
sort with missing values lowest, creation order otherwise, pages with an opaque cursor; one table of
queries runs against both in `siteData.e2e.test.ts`.

### 8.3 What the model is taught

Presets in `SITE_DATA_PRESET_IDS` (`website-multipage`) get `ANDY_DATA_PROMPT_BLOCK` (about 370
tokens) at the end of Layer V, and the manifest line of Layer V says `service-manifest-v2`. The
preset module no longer asks for hand-written cards: repeated items are a data list.

## 9. Tests

| Test | What it pins |
|---|---|
| `packages/contracts/src/__tests__/andyRuntime.contract.test.ts` | sha256 vs node:crypto, plan resolution, bundle determinism, budgets, one injection point, strip round-trip, legacy tags replaced, config round-trip, reference fill-in, plan parity API ↔ web ↔ publish ↔ ZIP, `Andy` frozen, error model |
| `packages/contracts/src/__tests__/arcade.contract.test.ts` | the Arcade SDK behaviour, run as the bundled module |
| `apps/api/.../platform-runtime/__tests__/andyRuntimeBrowser.test.ts` | real Chrome: G0–G3, saves through a shell frame, capture form under CSP `script-src 'self'` (skipped, with the reason printed, when no Chrome binary exists) |
| `apps/api/.../routes/__tests__/formsCapture.e2e.test.ts` | published bundle on disk and served; frozen pre-P2 copy served unchanged and still submitting |
| `apps/api/.../forms/__tests__/*` | form compiler and capture adapter through the transport |
| `apps/web/lib/arcade/__tests__/arcade.test.ts` | the shell's forced Arcade module, one tag, idempotent |
| `packages/contracts/src/__tests__/andySite.contract.test.ts` | `site` activation by marker, capability in the plan, page anchors per delivery (none in `reference`), strip round-trip, refusal codes in the closed list, prompt block |
| `packages/contracts/src/__tests__/siteData.contract.test.ts` | manifest v2 parse and repairs, store definition of an approved declaration, in-memory query (filter, sort, page, expand, codes) against the server's normalizer, `data` activation, config round-trip, module codes, prompt block |
| `apps/api/.../routes/__tests__/siteData.e2e.test.ts` | publish gate, approval (ref order, seed import, idempotent), public read (published only, public fields only, refs, cursor, invalid queries), undeclared collection, cross-project, schema conflict, preview data, parity with the in-memory query |
| `apps/api/.../platform-runtime/__tests__/siteDataBrowser.test.ts` | real Chrome: category → events lists with `{key}`, detail page from a list item, record not found, undeclared list, route failure as notice, scripts off, sandboxed srcdoc preview with examples and drafts marked |
| `apps/api/.../platform-runtime/__tests__/andySiteBrowser.test.ts` | real Chrome: published multi-page site under CSP `script-src 'self'` (pages, title, focus, `aria-current`, event, back/forward, unknown page, plain anchors, menu, form in a hidden page submitted), scripts off (every page visible, `#/id` lands), sandboxed srcdoc preview (links, `go`, refusal) |
| `apps/api/.../llm/__tests__/promptContradictions.test.ts` | PAGES block only for `multi_page` presets; no anchor, scroll or menu rule taught to them |
| `packages/contracts/src/__tests__/andyRuntimeKit.contract.test.ts` | the `kit` transport: same bundle as publish, inert on a site, no request from disk, one probe, saves with revisions |
| `apps/api/.../exportKit/__tests__/kitServer.test.ts`, `exportKitBrowser.test.ts` | the kit server run with `node`; the ZIP in real Chrome from disk, a static host and its server |

## 9. Legal links — `data-andy-legal` (owner, 2026-12-01)

Contract `packages/contracts/src/siteLegal.ts`. Every published site has ONE policy page, written
and hosted by the platform on the site's own origin: `GET /p/{publishId}/_pf/legal` (sections
`#privacy`, `#cookie`, `#stats`, `#ai`), built by `application/legal/siteLegalPage.ts` from what the
deployed version does (declared forms and fields, Arcade, data lists, third-party hosts the pages
load resources from) — light, no script, strict CSP, Italian or English from `<html lang>` or
`?lang=`. It names nobody: the controller is "the operator of this site", unless the owner set a
policy of their own in the form settings (then their name, contact and URL are shown).

The SDK side is a marker, not a runtime module: `<a data-andy-legal="privacy|cookie|stats|ai|all">`.
`prepareArtifactServices` rewrites it deterministically for each delivery — published: the policy
address (`target=_blank`); ZIP: the bundled `site/legal.html`; preview: inert `href="#"`. Works
without JavaScript; no footer is imposed (the model is told to place the links in its footer or a
game's menu, `ANDY_LEGAL_PROMPT_BLOCK`, and to write no policy text, cookie banner or consent popup).
Platform forms use the same marker for their privacy line ("trattati dal gestore di questo sito").
Sites published before 2026-12-01 keep their old link to the app's `/privacy/moduli` (now light and
name-free) until they are published again.
