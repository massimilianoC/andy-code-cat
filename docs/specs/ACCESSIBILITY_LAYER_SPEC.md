# Accessibility layer and visitor companion

Status: implemented on `feat/accessibility-layer` (2026-12). Owner decisions of 2026-12-02: both
features are optional, the superadmin makes them available and each project turns them on; the
companion is limited to sites, landing pages and forms.

Neither feature certifies WCAG conformance. The layer steers the model towards an accessible page;
the companion lets visitors adapt the page. A conformance claim still needs an audit of the result
(automatic checks plus manual review).

## 1. Switches

| Level | Where | Field | Default |
|---|---|---|---|
| Platform | Superadmin → Config → Accessibility | `platform_config.accessibility.{layerAvailable, companionAvailable, contrastTarget}` | off, off, `AA` |
| Project | Project hub → INFO → Accessibility (shown only when something is available) | `projects.accessibility.{layer, companion}` | off |

Effective value = available AND chosen; for the companion also AND supported by the format
(`resolveAccessibilitySwitches` in `packages/contracts/src/accessibility.ts`). Withdrawing
availability turns the feature off everywhere without erasing the owner's choice.

API:

- `PATCH /v1/admin/config` `{ accessibility: { layerAvailable?, companionAvailable?, contrastTarget? } }`
  (superadmin; partial updates merge).
- `GET /v1/projects/:projectId/accessibility` → `{ accessibility: ProjectAccessibilityDto }`.
- `PUT /v1/projects/:projectId/accessibility` `{ layer?, companion? }`; `409 ACCESSIBILITY_NOT_AVAILABLE`
  when turning on a feature that is not available, or the companion on an unsupported format.

## 2. Layer W — accessibility rules in the prompt

`apps/api/src/application/llm/accessibilityLayer.ts`, registered in `PROMPT_LAYER_DESCRIPTORS`
after V and before S, `editableBy: "none"`. Source label `platform-accessibility:<target>`; an
empty row otherwise (like every layer). About 3 KB.

Content, written as checkable rules:

- Colour and contrast: 4.5:1 text / 3:1 large text and non-text UI (AAA target: 7:1 / 4.5:1);
  palette declared as CSS custom-property pairs; an HSL lightness recipe; text over images on a
  panel or overlay; no information by colour alone.
- Structure and ARIA: `lang`, one `h1`, ordered headings, landmarks, skip link, native elements
  first, `aria-label` on icon-only controls, `aria-expanded`/`aria-controls`, `aria-current`,
  `aria-live`, `alt` rules, SVG icons.
- Keyboard, motion, text: visible `:focus-visible`, no positive tabindex, 24/44 px targets,
  animations only under `prefers-reduced-motion: no-preference`, pause controls, rem units,
  line-height 1.5, reflow at 320 px and 200% zoom.

The layer applies from the next generation. Whether it pays for its tokens is part of the layer
ablation TODO in `docs/ROADMAP.md`.

## 3. Visitor companion

A floating accessibility panel (contrast modes, text size and spacing, readable font, hide images,
stop animations, reading guide, highlight links and titles), as offered by WordPress accessibility
plugins.

- Upstream: **Sienna Accessibility Widget 2.1.0**, MIT. From 2.2.0 (April 2026) the npm package
  ships a proprietary LICENSE file (paid per-domain key, no modification) even though its npm
  metadata still says MIT. Never upgrade past 2.1.x without a new licence review.
- Vendored by `scripts/vendor-a11y-companion.mjs` into
  `apps/api/src/application/platform-runtime/a11yCompanion.generated.ts` (committed): pinned
  SHA-256 of the bundle and of the LICENSE, patches that must match exactly once, minified with
  esbuild, the MIT notice kept at the top of the served file. Patches: no OpenDyslexic font from a
  third-party host (the readable-font option falls back to the rest of its font stack), no vendor
  link on the menu button, no "Web Accessibility By Sienna" footer, no source map. The script fails
  if any external URL is left in the code.
- Size: about 296 KB raw, 63 KB gzip (about 50 built-in languages). Loaded with `defer` at the end
  of `<body>`; the language follows `<html lang>`.
- Delivery: `prepareArtifactServices({ accessibilityCompanion })` adds
  `<script src="andy-a11y.<hash12>.js" defer data-andy-a11y="sienna-accessibility@2.1.0">` before
  `</body>` and returns the file in `runtimeFiles`, for the `external-files` delivery only — publish
  (new and republish, also from background runs) and the ZIP (`site/`). Never in previews,
  screenshots or the Arcade. Preparing twice never adds two tags; turning it off removes it.
- Supported formats (`companionSupportedFor`): scrollable documents (sites, multipage sites,
  landing pages, forms, manifesto, no preset). Not Arcade games, full-screen apps, VR, slide decks
  or print canvases.
- A switch change takes effect at the next publish or export; live sites are not rewritten.

## 4. Tests

- `apps/api/src/application/accessibility/__tests__/accessibility.test.ts`: switch matrix,
  supported formats, Layer W text and position, vendored file (licence, hash, no external URL),
  idempotent injection, delivery limits, publish wiring.
- `apps/api/src/presentation/http/routes/__tests__/accessibilityRoutes.e2e.test.ts`: superadmin
  config, project switches and 409s, Layer W in prompt-preview only when both levels agree.
- `projectPathScope.e2e.test.ts` covers the new project routes for the double sandbox.

## 5. Later

- Optional automatic contrast check of the generated palette (scanner diagnostic) to verify Layer W.
- Self-hosted OpenDyslexic (SIL OFL) if owners ask for the readable font.
- Companion position/offset from the project settings.
