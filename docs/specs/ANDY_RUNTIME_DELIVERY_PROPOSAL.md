# AL-032 proposal "AL-P" — one platform runtime, delivered the same way everywhere

> **Status:** proposed 2026-11-30. Points **b** and **c** are implemented by slice P2
> (`feat/andy-core-runtime`) and take effect when that branch is merged, which is the owner's
> acceptance. Points **a**, **d** and **e** are argued here so the whole delivery model is decided
> once; each is implemented by its own slice (M2, L1, D3b) and changes nothing until then.
> Points **f** and **g** (the export kit's layout and standalone server) are implemented by
> `feat/export-kit` and take effect when that branch is merged.
> **Rule it is filed under:** [ARTIFACT_LIFECYCLE_SPEC.md](ARTIFACT_LIFECYCLE_SPEC.md) AL-031/AL-032.
> **Source:** [SDK_PLAN_REVIEW_2026-11-30.md](../research/SDK_PLAN_REVIEW_2026-11-30.md) §3
> ("AL-032 proposal AL-P — draft points"), on the owner decisions of 2026-11-30.
> **Runtime reference:** [ANDY_RUNTIME.md](ANDY_RUNTIME.md).

## Why this is an AL-031 change

AL-025 says export follows the same version semantics as publication. Today the *output* of the
two diverges for the same version: publish writes several `pf-*.v1.js` files plus the Arcade SDK
inline in `index.html`; the ZIP writes the form files but never the Arcade SDK. What a version
becomes when it is delivered is part of the artifact lifecycle, so changing it is proposed here
rather than made as a side effect of the SDK work.

## Points

| Point | Rule touched | Today | Proposed | Value not available today | Slice |
|---|---|---|---|---|---|
| a | AL-021, AL-024 | deployment and publish event record the version id only | they also record the resolved runtime plan: SDK version, module ids, versions and hashes, capabilities, legal template version | "which runtime is live" is answerable from a stored record without re-running anything (Rule Zero point 5); enables "da aggiornare" warnings | M2 |
| b | AL-025 and the publish/export output | several `pf-*.v1.js` files plus `pf-runtime-config.v1.js`; the Arcade SDK inline in `index.html` | **one** hashed bundle `pf-runtime.<hash12>.js`, identical in publish and ZIP, loaded by **one** tag right after `<head>`; the public config travels in that tag's `data-andy-config` attribute, so the file depends only on the module set | long-lived caching (content-addressed name), CSP `script-src 'self'` with no platform inline script, one file to reason about, the same plan computed by API and web | P2 |
| c | AL-025 | the ZIP never contains the Arcade runtime | the ZIP contains the bundle the plan requires, Arcade included | an exported game has touch controls, canvas fit and audio unlock; today it silently degrades to keyboard only | P2 |
| d | publish/export output | one HTML document plus assets | plus platform-owned `legal/*.html`, never part of a version | legal text readable without scripts and identical in every delivery | L1 |
| e | AL-025 | the ZIP holds the artifact and the opt-in data dump | plus a frozen, dated copy of the published public records when the plan includes `data` | an exported site shows its content offline instead of an empty list | D3b |
| f | AL-025 and the export output | `index.html`, the runtime, `data/` and the README share one root, so uploading the extracted ZIP also publishes the data dump (which may hold form submissions) | the site moves into `site/` (the only folder to upload); `data/` and `server/` sit next to it and are never under a web root; the runtime config of the ZIP names `transport: "kit"` and the export date — the bundle bytes stay those of the publish | an exported package can be uploaded as is without exposing personal data; the owner can tell at a glance what is public | export kit step 1 |
| g | AL-025 | an exported capture form or game save can only say "not available" | `server/server.mjs` (Node ≥ 18, built-ins only) and `server/site.json` ship when the version has capture forms or Arcade saves; the page probes for it once and otherwise refuses with a visible notice | an exported site keeps working forms and saves on the owner's own host, writing the dump's own line format, with the platform's validator | export kit step 1 |

## What does not change (stated explicitly)

- **Versions stay immutable and store the canonical artifact only.** The runtime is never written
  into a version; it is applied when a version is delivered (preview, Arcade shell, publish, ZIP,
  capture). Runtime tags that reach the read path are stripped before the plan is resolved again.
- **No new save path** (AL-047). Nothing in this proposal persists an artifact.
- **Published copies are never rewritten by a release.** A site published before P2 keeps its own
  files (`pf-*.v1.js`, `window.PageForgeRuntime`, the inline Arcade SDK) until the owner republishes
  it. Only an explicit republish replaces them with the bundle.
- `artifactProfile` (M1) is metadata written by the single write path (AL-047) and declared once in
  contracts (AL-046). The runtime plan is **not** stored in the snapshot: it depends on settings
  that change (form mode, publishId) and belongs to the delivery (point a).

## Delivery rules introduced by P2 (points b and c)

1. **One resolver.** `resolveAndyRuntimePlan` in `packages/contracts` decides the module set from
   the artifact sources (identifier references), the owner's form settings and the delivery context
   (the Arcade shell forces `arcade`). API (preview, publish, ZIP, capture) and web (workspace
   preview, Arcade shell) call the same function; a plan-parity test pins it.
2. **One injection point.** `applyAndyRuntime` strips every platform runtime tag (current and
   legacy spellings), resolves the plan and inserts one tag right after `<head>`. Inline (the
   bundle source in the tag) in `srcdoc` contexts; external (`src="pf-runtime.<hash12>.js"`) in
   publish and ZIP.
3. **No module, no tag.** A document that references no platform capability gets nothing — not
   even the core — so a site without forms or games is delivered byte-for-byte as before.
4. **Activation by reference, not by preset.** A game without any `AndyArcade` reference (G0)
   keeps getting no SDK on preview and publish, exactly as today; the Arcade shell keeps forcing it.
   Activation by preset (C-11) is deferred: it would add a "tap to play" splash and scroll lock to
   G0 games on their next republish without the owner asking for it.

## Export kit rules (points f and g)

1. **Same bundle, different config.** The ZIP is prepared with `transport: "kit"`; the
   `kit-transport` module is in every bundle that carries capture forms or the Arcade and is inert
   unless the config names it, so publish and ZIP ship identical runtime bytes (a test pins it).
2. **One discovery, never a substitute.** A `file:` page has no server (no request is made);
   otherwise one `GET ./_pf/health` decides, for the page's life, between "works" and "refused with
   a visible notice". It never selects between two implementations of the same behaviour.
3. **One validator.** The server embeds the compiled source of the platform's
   `validateFormSubmission`; it carries no second validator.
4. **Nothing private in `site/`.** `data/` and `server/` are siblings of `site/`; the server serves
   `site/` only.
5. **Versions untouched.** The kit is a delivery: nothing in it is stored in a version (AL-047).

## Acceptance (P2)

- Plan parity: same plan from the API and from the web entry point; same plan for preview,
  publish and ZIP of one version.
- Arcade compatibility suite: G0 (no SDK), G1 (`submitScore`), G2 (`configure`/`fit`), G3
  (`save/load/remove`) on the new runtime; each call behaves as its version documented.
- `Andy.arcade === AndyArcade`; `AndyArcade` frozen; the error model of
  [ANDY_RUNTIME.md](ANDY_RUNTIME.md) §4 (rejection with `error.code` from a closed list, plus the
  `andy:refused` event).
- A frozen published directory written before P2 is served unchanged and its form still submits to
  `POST /p/{publishId}/_pf/forms/{formId}/submit`.
- Published output carries no platform inline script (CSP `script-src 'self'`).
- Weight budget per module.
