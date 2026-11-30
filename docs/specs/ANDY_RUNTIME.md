# Platform runtime — `window.Andy`

> **Status:** core, registry, bundle and Arcade module built (slice P2 of
> [SDK_PLAN_REVIEW_2026-11-30.md](../research/SDK_PLAN_REVIEW_2026-11-30.md)). Delivery decided in
> the AL-032 proposal [ANDY_RUNTIME_DELIVERY_PROPOSAL.md](ANDY_RUNTIME_DELIVERY_PROPOSAL.md).
> **Code:** `packages/contracts/src/andyRuntime.ts` (registry, plan, bundle, injection),
> `andyRuntimeModules.ts` (core and form sources), `arcade.ts` (the `arcade` module),
> `andyRuntimeErrors.ts` (error codes), `runtimePlan.ts` (plan schema), `sha256.ts`,
> `andyRuntimeKit.ts` (the export kit's `kit` transport, EXPORT_AND_PUBLISH_SPEC §B1.7).
> **Next slices on top of it:** `site` (P4a, `Andy.site`), `data` (D3b, `Andy.data`), `sound` (S1).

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
| `kit-transport` | 1 | whenever `forms-capture` or `arcade` is in the plan (inert unless the config names `kit`) | 6 KB |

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
  (`STATE_*`, `FORMS_UNAVAILABLE`; later `DATA_*`, `SITE_*`, `SOUND_*`). They never resolve a
  failure object. A code outside the list coming from a transport becomes `<CAP>_UNAVAILABLE`.
- Invalid arguments are **rejected**, not thrown (`STATE_INVALID`), so one `.catch` covers all.
- Synchronous operations do not throw (`Andy.site.go()` will return `false`).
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
before normalising, so a version saved from a prepared view stays canonical.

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

## 7. Tests

| Test | What it pins |
|---|---|
| `packages/contracts/src/__tests__/andyRuntime.contract.test.ts` | sha256 vs node:crypto, plan resolution, bundle determinism, budgets, one injection point, strip round-trip, legacy tags replaced, config round-trip, reference fill-in, plan parity API ↔ web ↔ publish ↔ ZIP, `Andy` frozen, error model |
| `packages/contracts/src/__tests__/arcade.contract.test.ts` | the Arcade SDK behaviour, run as the bundled module |
| `apps/api/.../platform-runtime/__tests__/andyRuntimeBrowser.test.ts` | real Chrome: G0–G3, saves through a shell frame, capture form under CSP `script-src 'self'` (skipped, with the reason printed, when no Chrome binary exists) |
| `apps/api/.../routes/__tests__/formsCapture.e2e.test.ts` | published bundle on disk and served; frozen pre-P2 copy served unchanged and still submitting |
| `apps/api/.../forms/__tests__/*` | form compiler and capture adapter through the transport |
| `apps/web/lib/arcade/__tests__/arcade.test.ts` | the shell's forced Arcade module, one tag, idempotent |
| `packages/contracts/src/__tests__/andyRuntimeKit.contract.test.ts` | the `kit` transport: same bundle as publish, inert on a site, no request from disk, one probe, saves with revisions |
| `apps/api/.../exportKit/__tests__/kitServer.test.ts`, `exportKitBrowser.test.ts` | the kit server run with `node`; the ZIP in real Chrome from disk, a static host and its server |
