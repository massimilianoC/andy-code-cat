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

| Platform default | Superadmin → Config → Accessibility → "On by default for new projects" | `platform_config.accessibility.defaultOnNewProjects` | off |

**On by default for new projects.** When the superadmin turns it on, every project created from
then on — Vibe draft (`ensureVibeProject`), Auto/background run and manual creation
(`ManageProject.create`) — starts with `{ layer: true, companion: true, byDefault: true }`
(`applyAccessibilityDefaults`; an error never fails the creation). A `byDefault` project gets
both features only on the formats the companion supports (sites, landing pages, forms, manifesto,
no preset yet), so a game created by Vibe gets neither, and the hub shows its switches off. When
the owner changes a switch, both become the owner's choice (`byDefault: false`) and the layer then
applies on any format. Projects created before the default was on do not change.

Effective value = available AND chosen; for the companion also AND supported by the format
(`resolveAccessibilitySwitches` in `packages/contracts/src/accessibility.ts`). Withdrawing
availability turns the feature off everywhere without erasing the owner's choice.

API:

- `PATCH /v1/admin/config` `{ accessibility: { layerAvailable?, companionAvailable?, contrastTarget?, defaultOnNewProjects? } }`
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

## 3. Visitor companion — the `a11y` runtime module

A floating accessibility panel for visitors, kept deliberately small and written in this
repository: `packages/contracts/src/andyA11y.ts`, the `a11y` module of the platform runtime
(`docs/specs/ANDY_RUNTIME.md`). About 12 KB, no dependencies, no network, maintained and tested
with the platform.

Why our own module. The open-source widgets reviewed in 2026-12 were either unmaintained or
risky to depend on: Sienna Accessibility Widget moved to a proprietary licence from 2.2.0 (its
last MIT release, 2.1.0, gets no fixes); `ranbuch/accessibility` has had no commit since 2025-05;
`accessible-web-widget` is active but has a single maintainer, weighs about 127 KB gzip and loads
fonts and axe-core from third-party hosts. An unmaintained third-party script on every published
site is a security risk, so the platform ships only code it maintains.

References (feature set only, no code taken): Sienna Accessibility Widget 2.1.0 by Benny Luk
(MIT) and accessible-web-widget by Frederico (MIT).

Features:

| Control | Effect |
|---|---|
| Text size A− / A+ | 100, 115, 130, 150% of each text element's own size (inline `font-size`, restored on reset) |
| Dark contrast / Light contrast | white on black with yellow links, or black on white with blue links; background images removed, media untouched; mutually exclusive |
| Text spacing | WCAG 1.4.12 values: line height 1.8, letter spacing 0.12em, word spacing 0.16em, paragraph spacing 2em |
| Readable font | Verdana/Tahoma/Segoe UI/Arial system stack; icon fonts left alone |
| Stop animations | CSS animations and transitions cut to ~0, smooth scroll off, playing video and audio paused |
| Highlight links | underline and outline on every link |
| Reset | everything back to the page as published |

Behaviour:

- Button bottom-left, 52 px, `aria-expanded`/`aria-controls`; the panel is a labelled non-modal
  dialog, toggles are `aria-pressed` buttons, the size level is announced (`aria-live`). Escape and
  the close button return focus to the button; a click outside closes it. Hidden when printing.
- The panel lives in an open shadow root: page styles do not reach it and the adjustments
  (`body *:not(#andy-a11y)`) do not touch it.
- Language: Italian when `<html lang>` starts with `it`, English otherwise.
- The visitor's choices are kept in `localStorage` (`andy-a11y-v1`): no identifier, nothing sent,
  a functional preference the visitor sets. In path mode sites share one origin, so the choice
  follows the visitor across `/p/` sites.
- Limits: JavaScript-driven animations (GSAP, carousels' own autoplay) are not stopped; text added
  later by scripts is resized at the next size change or `andy:site-page` event.

Delivery: never picked from the document (activation pattern that never matches).
`prepareArtifactServices({ accessibilityCompanion: true })` forces it for the `external-files`
delivery of a publish (new and republish, also from background runs) and of the ZIP; it travels in
the hashed `pf-runtime.<hash12>.js` bundle like every module. Never in previews, screenshots or the
Arcade. Supported formats (`companionSupportedFor`): scrollable documents (sites, multipage sites,
landing pages, forms, manifesto, no preset); not Arcade games, full-screen apps, VR, slide decks or
print canvases. A switch change takes effect at the next publish or export.

## 4. Tests

- `apps/api/src/application/accessibility/__tests__/accessibility.test.ts`: switch matrix,
  supported formats, Layer W text and position, the `a11y` module (valid, no network, budget,
  never from the document), delivery limits, publish wiring.
- Browser behaviour was checked in Chrome (each control, keyboard, persistence, no requests); there
  is no DOM test environment in the unit suites.
- `apps/api/src/presentation/http/routes/__tests__/accessibilityRoutes.e2e.test.ts`: superadmin
  config, project switches and 409s, Layer W in prompt-preview only when both levels agree.
- `projectPathScope.e2e.test.ts` covers the new project routes for the double sandbox.

## 5. Later

- Optional automatic contrast check of the generated palette (scanner diagnostic) to verify Layer W.
- More languages for the panel (it, en today).
- Companion position (left/right) from the project settings.
