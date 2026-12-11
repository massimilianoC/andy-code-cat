# UI Design System — manual for new features and redesigns

> Status: **adopted as direction, 2026-12-03** (owner review of the dashboard, workspace, Project Hub and
> Superadmin mockups). The mockups that define this system live in
> [`docs/design/ui-review-2026-12/`](../design/ui-review-2026-12/README.md). The React implementation
> follows in phases (see §10); until a phase ships, the rules below apply to **new** code and to any
> screen being touched.
>
> Companion rules: [AGENTS.md → Frontend UI Framework](../../AGENTS.md) (shadcn primitives, Tailwind
> only, no inline styles, semantic tokens) and [I18N.md](I18N.md) (no hardcoded copy).

**Reference screen: the Project Hub mockup** (`hub.html`). Owner decision 2026-12-03: its look —
sidebar with coloured section tiles, prominent labels, pill counters, one accent for the active item —
is the line every other screen follows, Superadmin and workspace included. When in doubt, open the
Project Hub mockup and do what it does.

This manual answers three questions for anyone adding a feature, a setting or a button:

1. **Where does it go?** (§3, placement)
2. **What does it look like?** (§4 tokens, §5 components, §6 page templates)
3. **How do I change a screen without losing anything?** (§8, the no-feature-loss protocol)

---

## 1. Principles

1. **Nothing is lost, everything has one home.** A redesign moves features; it never drops them. Every
   control has exactly one canonical place. Shortcuts (⌘K, a hover action on a card) may point to it,
   but a second full copy of the same control is a bug.
2. **Unify, don't differentiate.** A piece of information is presented in one way, in one place.
   If it must appear elsewhere (in focus, in a notification, in a modal), it is the **same container
   component** reused, never a second rendering. Example: *Info* and *Impostazioni* in the workspace
   open the Project Hub itself, at that section — there is no workspace-only info panel.
3. **Frequent in sight, rare one click away.** What a user does every session is visible. What they do
   occasionally sits in a menu (⋯, ▾). Diagnostic and technical data sits behind ⓘ.
4. **One primary action per area.** Each bar, panel or dialog has at most one filled (`primary`)
   button. Everything else is ghost, outline or icon.
5. **Show state, not controls.** Prefer a status (`Online · v11`, `Da aggiornare`, `3 nuovi`) that opens
   the controls, over a row of buttons that are always there (example: the publish banner became the
   *Pubblica* button with a status dot).
6. **Small, calm, legible.** Compact controls (28–32 px) with readable text (≥ 12 px, body 13–14 px).
   Density comes from removing things, never from shrinking text below the scale.
7. **Same thing, same component.** Project actions, publish status, the model picker, mode switches:
   one component each, reused across dashboard, workspace, hub and admin.
8. **Andy is the voice of waiting.** The mascot signals the app is working (generation); it is not
   decoration elsewhere.

---

## 2. Information architecture

```
Global app bar (every page)  ─ Andy · release · search ⌘K · Arcade ▾ · Esperto ▾ · 🔔 · avatar ▾
│
├─ Home / Dashboard
│    Vibe full screen (mode bar: Vibe · Guidata · Esperto · …)  ← sticky, content slides over it
│    Usage recap strip  → Account Hub, Costi
│    Tabs: Progetti · Template · Kiosk · Guida
│    Account Hub (dialog, `?account=<section>`): Spazio (Info · Brief e stile · Media e brand ·
│      Costi · Fatture e report · Crediti) · Account (Profilo · Sicurezza · Preferenze)
│
├─ Workspace (one project)
│    Workspace bar ─ ← · Project ▾ · Build/Didattica · [versions v12 ▾] · € · Export ▾ · [Pubblica ●]
│    Chat panel (conversation + composer)  │  Preview panel (toolbar + canvas)
│
├─ Project Hub (dialog, from card or Project ▾)
│    Sidebar: Info · Brief e stile · Dati (Moduli, Arcade, Record, Export) · Analytics · Media · Impostazioni
│
├─ Arcade
│
└─ Superadmin (console)
     Sidebar groups: Panoramica · Utenti e progetti · AI · Piattaforma · Registri
```

Scopes, from widest to narrowest: **platform** (Superadmin) → **account** (avatar menu) → **project**
(Project Hub) → **version** (workspace bar) → **prompt** (composer) → **preview** (preview toolbar).
A control lives at the narrowest scope that fully contains what it changes.

---

## 3. Placement — where does a new feature go?

| The feature changes or shows… | Its home | Never put it in |
|---|---|---|
| The user's account, preferences, language, brand, billing/usage | Avatar menu → one "Account" entry, the Account Hub (ACCOUNT_HUB_AND_PROJECT_TREE.md §9.2) | Global bar as its own button, a dashboard tab, a separate dialog per setting |
| A way to start something new | Home mode bar (a new **mode**) or *Esperto ▾* | A new header button |
| Background activity (runs, publishes, failures) | Notifications 🔔 | Toasts only, or a banner |
| A project's settings, data, analytics, media, accessibility | Project Hub, as a section or a settings row | Workspace toolbar, dashboard card |
| The version being edited (history, export, publish) | Workspace bar | Chat panel |
| What is sent to the model (model, attachments, optimizer, voice) | Composer row (chip) or composer ⋯ | Above the conversation |
| How the preview is displayed or edited (view, viewport, inspect/edit) | Preview toolbar | Workspace bar |
| Technical/diagnostic facts (format, provider, quality, traces) | ⓘ popover next to the thing it describes | Always-visible badges |
| Platform configuration | Superadmin section → settings row | Any user-facing screen |
| A destructive action | The ⋯ menu of the object, with confirmation | A visible button next to safe actions |

**Budgets** (visible controls, not counting menus' contents):

| Area | Max | Notes |
|---|---|---|
| Global app bar | 6 | logo, search, Arcade, Esperto, bell, avatar |
| Workspace bar | 8 | one primary (*Pubblica*) |
| Preview toolbar | 3 groups | view · viewport · mode, + ⓘ |
| Composer row | 6 | + ⋯ |
| Project card | 1 status + 1 title line + 1 meta line + ≤ 3 signal icons | details in ⓘ |
| Settings row | 1 label (+ hint) + 1 control | |

Exceeding a budget means something moves into a menu or a deeper scope. Record the decision in the PR.

---

## 4. Foundations (tokens)

Tokens are the Tailwind theme in `apps/web/tailwind.config.ts`. The mockup CSS
(`docs/design/ui-review-2026-12/mockup.css`) approximates them for prototyping only.

### 4.1 Color

| Role | Tailwind | Value | Use |
|---|---|---|---|
| Page | `bg-background` | `#0f1117` | app background |
| Surface | `bg-card` | `#1a1d27` | panels, cards, dialogs |
| Raised | `bg-secondary` / `bg-muted` | `#22263a` | hover, selected, chips |
| Border | `border-border` | `#2e3248` | 1 px dividers |
| Border, strong | **to add**: `border-strong` `#434a64` | | outlines of panels that must read as boxes (composer, dock, cards on the canvas) |
| Text | `text-foreground` | `#e8eaf0` | primary text |
| Text, secondary | `text-muted-foreground` | `#7c82a0` | meta, hints |
| Primary | `bg-primary` | `#6366f1` | the one primary action, active nav, focus ring |
| Success | `text-success` | `#22c55e` | Online, delivered |
| Warning | **to add**: `warning` `#f59e0b` | | Da aggiornare, dati di esempio, search highlight |
| Destructive | `text-destructive` | `#ef4444` | errors, delete |

Contrast rule (owner review 2026-12-03): boxes must be readable as boxes. Panels that the user works
in (composer, dock, side panel, cards) use `border-strong`; secondary text is never darker than
`muted-foreground`.

Rules: status colors are used as **text + 12 % tinted background** (pill), never as large fills.

Form controls: Tailwind's preflight is off (`tailwind.config.ts`), so a raw `<textarea>` or a
`<button>` keeps the browser's own text colour (dark), border style and font unless it names them.
A control written without `components/ui` states `text-foreground`, `placeholder:text-muted-foreground`,
`border-solid` and `font-sans` (the GeneratorComposer's brief read as dark text on the dark field
until 2026-12-09; `components/generator/__tests__/GeneratorComposer.test.tsx`). Small hints on a card
use `text-muted-strong`; a primary-hued text line uses `text-accent` (`text-primary` is below 4.5:1 on
`bg-card` at caption size).

### 4.1b Section accents (from the Project Hub)

Every navigable section has a fixed accent used **only** for its icon tile (24 px rounded square,
`bg-secondary`, icon in the accent colour). The same section keeps the same colour everywhere: the hub
sidebar, the workspace *Project ▾* menu, the Superadmin sidebar, search results. The active item turns
the tile `bg-primary` with a white icon, plus a 3 px primary bar on the left edge and a 14 % primary
background on the row.

| Accent | Value | Sections |
|---|---|---|
| sky | `#7dd3fc` | Info · Utenti · Email in uscita · Accesso (kiosk) |
| amber | `#fbbf24` | Brief e stile · Costi e tariffe · Report costi |
| emerald | `#34d399` | Dati / Moduli · Progetti |
| pink | `#f472b6` | Arcade · Prompt e pipeline · Brand · Esperienza (kiosk) |
| violet | `#a78bfa` | Record · Modelli · Crea (kiosk) |
| blue | `#60a5fa` | Analytics · Panoramica · Pubblicazione |
| orange | `#fb923c` | Media · Preset · Media e chiavi API |
| slate | `#94a3b8` / `#cbd5e1` | Export · Esportazioni dati · Impostazioni |

Accents are for recognition, not meaning: never use them for status, and never on text or large areas.
A new section picks the accent of its closest sibling; add it to this table.

### 4.2 Type scale

| Token (to add to Tailwind as `fontSize`) | px / line | Use |
|---|---|---|
| `caption` | 12 / 16 | meta lines, counters, table headers (uppercase, +0.06em) |
| `label` | 13 / 18 | buttons, menu items, table cells, settings hints |
| `body` | 14 / 21 | default text, settings labels, chat |
| `title-sm` | 15 / 20 | panel and dialog titles |
| `title` | 20 / 26 | page titles |
| `hero` | 34 / 40 | home heading only |

Minimum anywhere: **12 px**. Font: Inter. Numbers in tables and KPIs: `tabular-nums`.

### 4.3 Size and spacing

| Element | Height | Tailwind |
|---|---|---|
| Icon button | 28 | `h-7 w-7` |
| Button (compact, default in bars) | 28–30 | `h-7 px-2.5 text-[13px]` |
| Button (dialogs, forms) | 32 | `h-8` |
| Input / select | 32 | `h-8` |
| Segmented control item | 24–26 inside a 30 container | |
| Table row | 40–44 (admin lists) / 32 (dense data tables) | |
| List item with two lines | ≥ 46 | |
| Settings row | padding 13 px 16 px | |
| App bar / workspace bar | 48 / 44 | |

Spacing on a 4 px grid; gaps inside bars 4–6 px, between groups a 1 px separator.
Radius: 6 px controls, 8–10 px panels, 12–14 px dialogs and cards.

### 4.4 Icons

`lucide-react` only, stroke 1.8–2, sizes 13 (inline), 15 (buttons), 16 (sidebar). An icon-only button
**must** have a tooltip and an `aria-label`. Emoji are not icons (exception: Andy's 🐱 in the brand).

---

## 5. Component catalog

Each component is built once under `apps/web/components/ui/` (primitives) or
`apps/web/components/shell/` (app-level), and reused. The mockup class is given for reference.

| Component | Purpose | Mockup reference |
|---|---|---|
| `AppBar` | global bar on every page (logo+release, search, Arcade, Esperto, bell, avatar) | `.dh` |
| `AccountMenu` | one "Account" entry (opens the Account Hub), the quick language switch that saves, Superadmin, logout | `#m-acc` |
| `NotificationBell` | today's `NotificationPanel` content in a popover | `#m-notif` |
| `ModeBar` | extensible list of creation modes; config-driven (`id, label, hint, icon, route`) | `.modes` |
| `GeneratorComposer` | brief first (*La tua idea* + 🎲 *Sorprendimi*), then *Scegli le caratteristiche*: one row per reel, accent icon tile + label + chips (emoji + text, chosen = primary); every word from the `GeneratorConfig`; popup or inline; lock state when a run already used the choices. Used by kiosk, Vibe, Guided, Expert (new project) and as **the** Project Hub *Brief e stile* panel; style rows = the moodboard's style-tag categories (KIOSK_MODE §12.7) | kiosk mockup `.cdlg` |
| `IconButton` | `Button` variant `size="icon-sm"` 28 px, ghost, tooltip required | `.ib` |
| `SegmentedControl` | 2–5 mutually exclusive options (Build/Didattica, Anteprima/Codice/Prompt, viewport, modes) | `.seg` |
| `StatusPill` | publish status (Online / Bozza / Da aggiornare / Da sistemare) — card **and** Pubblica button | `.pill` |
| `KpiStrip` | 3–5 metrics, whole strip clickable to its detail | `.recap` |
| `QrCodeMenu` | QR ▾: QR code of the public address, or of the beta address when there is one, as SVG; copy the public link. One component for project cards, kiosk cards and the Kiosk Hub (`components/shell/QrCodeMenu.tsx`) | kiosk mockup `#qr2` |
| `ArcadeMenu` | the app bar's Arcade split button: Arcade, recent kiosks, *Nuovo kiosk*, *Tutti i kiosk*; a row opens the Kiosk Hub, ↗ starts the kiosk in a new tab (`components/shell/ArcadeMenu.tsx`) | kiosk mockup `#m-arc` |
| `AuthGate` | the one sign-in check of the signed-in pages: renders nothing until the stored token (and an optional role) is checked, else goes to /login, so no page shell flashes before the redirect. Wraps the admin layout (`role="superadmin"`) and every app page; pages never redirect to /login on a missing token themselves (a test enforces it) (`components/shell/AuthGate.tsx`) | — |
| `ProjectCard` | full-bleed image, gradient, status, title, meta, signals, hover actions, ⓘ details | `.pc` |
| `ProjectActionsMenu` | single list of project actions used by card ⋯ and workspace *Project ▾* | `#c0m`, `#m-proj` |
| `ModelChip` + `ModelPickerDialog` | compact model selector (Automatico + 5 recent) + full picker dialog | `.model`, `#modelModal` |
| `ToolDock` | floating, lockable (default locked), draggable by its grip when unlocked; centred on the visible preview; compacts to icons when the preview is narrow; larger on screens ≥ 1600 px | `workspace-alt.html` `.dock` |
| `PendingChangesPopover` | save / discard (reload) / stay, anchored to the control that triggered it | `.pendpop` |
| `LeaveGuardDialog` | exit with unsaved changes; mentions background work | `#md-leave` |
| `ImagesPanel` + `ImageSheet` | page images as large thumbnails + queue; image sheet with AI/gallery/stock/style tabs and review of results | `.imgpanel`, `#md-img` |
| `CodeDrawer` | Monaco + prompt; position below / right / full / separate window | `.drawer` |
| `ChatMessage` | user bubble (*Tu*, primary tint, right) vs Andy card (avatar, name, left) | `workspace-alt.html` `.um` / `.am` |
| `PublishMenu` | publish status, URL, beta URL, copy, slug, update, unpublish | `#m-pub` |
| `VersionMenu` | version list, activate, recover, delete | `#m-ver` |
| `SidebarNav` | **reference component.** `HubSidebar` takes its groups of sections from the caller; `ProjectHub`/`ProjectHubDialog` take a `sections` prop (rows + panels), so the Kiosk Hub is the Project Hub with the kiosk's sections (KIOSK_MODE §12.1.4) and the Account Hub with the account's (`components/account/AccountHubDialog.tsx`, ACCOUNT_HUB_AND_PROJECT_TREE.md §9.2: every section an existing component given props). Icon tile in section accent (§4.1b) + label 13–13.5 px medium + pill counter (primary pill = new items, red pill = failures), group labels 11.5 px uppercase, active = primary tile + left bar | hub `.nav`, admin `.nav a` |
| `FindInPage` | "Cerca una funzione": lights matching sections, highlights rows, Enter = next | `findhl.js` |
| `SettingsGroup` / `SettingsRow` | label (+hint) left, control right; one save bar per page. Built for the Hub panels as `HubSettingsGroup`, `HubSettingsRows`, `HubSettingRow`, with `HubSwitch`, `HubSegmented`, `HubChoiceCards` and `HubTextSetting` (own *Salva*, reports unsaved input to the Hub's guard) in `components/hub-v2/HubControls.tsx` | `.sg`, `.row` |
| `SaveBar` | appears only when there are unsaved changes | `.savebar` |
| `DataTable` | compact rows, chip filters, row ⋯ menu, export in a menu | `.tb` |
| `SidePanel` | detail/editor of a row without leaving the table | admin/hub side panels |
| `InfoPopover` | ⓘ technical details | `.det` |
| `CostReportActions` + `CostStatementReport` | a monthly cost report's actions (↗ report in a new tab, CSV, Excel), the same in Consumi, the superadmin's Report costi and the report page; the printable report itself (`components/cost-reports/`, MONTHLY_BILLING_SPEC.md §8) | — |
| `AndySprite` | mascot states: `idle` (lick paw, blink), `working` (typewriter) | `andy.js` |

New UI that needs one of these uses it; new UI that needs something else adds it here first.

---

## 6. Page templates

1. **Launcher (home).** App bar → full-screen sticky hero (Andy, heading, mode bar, composer) → content
   sheet sliding over it (KPI strip, tabs). No animated backgrounds.
2. **Workspace** (base: `workspace-alt.html`, owner review 2026-12-03). App bar → workspace bar →
   icon rail (Chat · Versioni · Impara) → resizable side panel → canvas. All panels keep their resize
   handles.
   - **Canvas:** the generated site fills the whole available area, edge to edge, no box. Fixed sizes
     (tablet, mobile, A4 or any fixed format) are centred on the neutral platform background
     (`bg-background`), with a frame and shadow — the neutral background means "not the site".
   - **Canvas header:** a browser-style bar (page, version, address, *Dati di esempio*, ⓘ) clearly
     visible, not faint.
   - **Tool dock:** floating at the bottom centre of the canvas, large (34 px controls, 13 px labels):
     Naviga / Seleziona / Modifica, devices, code, prompt; edit-only tools appear in Modifica. A lock
     button: **locked by default** in its default place; unlocked shows a grip (six dots) on the left to
     drag it anywhere; locking again returns it to the default place.
   - **Code and prompt** (Monaco + composed prompt) open in a drawer with a DevTools-like position
     control: below · right side · code only · separate window (second screen, "Riporta qui" to dock
     it back).
   - **Rail:** 64 px, 20 px icons with a label under each (Chat · Versioni · Impara), then a separator
     and **Progetto** (opens the Project Hub) — prominent, near the top; collapse at the bottom.
   - **Images in Modifica:** the dock's *Immagini* button is always visible; outside Modifica it is
     shown locked and one click enters Modifica. It opens a panel of large thumbnails (filters, re-scan,
     generation queue). Clicking an image — in the panel or on the page — opens the **image sheet**:
     large preview + tabs *Genera con AI* (suggested, editable description; model; size; steps; save
     to) · *Galleria* (recent, project, mine, global, other projects, upload) · *Foto stock* · *Stile*
     (fit, repeat, filter, opacity, apply current styles). Generation is asynchronous: it continues if
     the sheet is closed, shows in the panel queue and in notifications, and its result is reviewed
     side by side (*Approva e applica* · *Rigenera* · *Scarta*). Tools never appear by surprise.
   - **Chat:** the two voices must be unmistakable — the user's messages right-aligned in a primary-tinted
     bubble labelled *Tu*; Andy's replies left-aligned in a surface card with Andy's avatar and name.
     Message text 13.5–14 px. Per-message tools (copy, ⓘ, details) small and secondary.
3. **Sidebar dialog (Project Hub) — the reference template.** Large dialog; sidebar with find box, grouped sections; header with
   section title, sub-tabs as segmented control, contextual actions; content in settings groups or tables.
4. **Console (Superadmin).** Collapsible sidebar with find box and ⌘K; per-page sticky header with
   breadcrumb and actions; overview with KPI tiles; tables with side panels.
5. **Settings page.** Settings groups with an index; a single save bar; destructive settings at the end.

---

## 7. Behaviour patterns

- **Progressive disclosure:** chip → menu → dialog. The chip shows the current value; the menu offers
  the frequent choices; the dialog offers everything.
- **Recents first:** pickers list the last-used items (models, templates) before the full catalog.
- **Modes, not toggles:** mutually exclusive states (navigate / select / edit text) are one segmented
  control, and the action that only makes sense in a mode (*Salva versione*) appears only in that mode.
- **Find before navigate:** every screen with more than ~6 sections has `FindInPage`.
- **Pending changes guard:** leaving a mode or a place with unsaved changes never loses them silently
  and never forces a save. In context (a popover anchored to the control that was clicked):
  *Salva come versione* · *Annulla le modifiche* (reloads the artifact without them) · *Resta*.
  No changes → switch immediately, no question.
- **Leaving the project:** any exit (breadcrumb, logo, *Esperto → Nuovo progetto vuoto*, logout) with
  unsaved changes opens *Stai uscendo dal progetto* (*Salva ed esci* · *Esci senza salvare* · *Resta
  qui*), and says that running generations continue in the background (notifications). Labels that
  leave the current project say so ("Nuovo progetto vuoto — esci da questo progetto").
- **Asynchronous work** (generation, image generation, publish, export): starts, then lives in the
  notifications and in the queue of the panel where it began; its result asks for review when it
  replaces something the user made.
- **Dismissing overlays:** a menu, popover, sheet or dialog closes on click outside and on Esc **only
  when it holds no unsaved input**; otherwise the same guard as above asks first (*Salva e chiudi* ·
  *Chiudi senza salvare* · *Resta*). Never close and lose silently.
- **Fixed overlay size:** a dialog with tabs keeps one size for all its tabs (content scrolls inside
  the active tab); it never resizes when the user switches tab.
- **One scroll per screen:** a page or overlay fits the viewport; only one region scrolls (the main
  content). No nested scrollbars except data tables wider than the area (horizontal only) and long
  code. Check heights at 1440×900 and 1280×720.
- **Alignment:** items in a bar share one vertical centre and one height (chips 24 px, controls 32 px).
- **Leaving the context:** a link that opens the site from inside the workspace or the hub opens a
  new tab (`↗`), the published URL if published, otherwise the internal preview. In the dashboard it
  may open in place.
- **Destructive actions:** in the object's ⋯ menu, red, with a confirmation (typed confirmation for
  irreversible data loss).
- **Empty and error states:** say what happened and the one next step; never a blank panel.
- **Copy:** Italian first, sentence case, verbs on buttons ("Pubblica", "Aggiorna a v12"); all strings
  through i18n keys.

---

## 8. Protocol — changing a screen without losing features

Every redesign (and every new feature that moves existing controls) ships with:

1. **Inventory.** List every control of the current screen (label, file:line).
2. **"Dove è finito cosa" map.** Old control → new place. Anything without a place is marked
   **DA DECIDERE** and goes to the owner; it is never dropped silently. Template: the *Dove è finito
   cosa* views in the review mockups.
3. **Parallel rollout.** The new UI ships behind a per-user switch ("Nuova interfaccia (beta)") next to
   the old one, until the owner has tested it on real projects. Then the old UI is removed in a
   separate change.
4. **PR checklist** (add to the description):
   - [ ] Placement follows §3; budgets of §3 respected (or exception explained)
   - [ ] Only tokens of §4; no inline styles, no hex values, no raw `<button>`/`<input>`
   - [ ] Reuses §5 components; new component added to §5
   - [ ] Icon-only controls have tooltip + `aria-label`; text ≥ 12 px; focus visible
   - [ ] Copy via i18n (IT + EN)
   - [ ] Map of moved controls attached; DA DECIDERE items listed
   - [ ] Mobile checked (until §9 is defined: no horizontal overflow at 390 px)

### 7.1 Single home for each kind of information

| Information | Its only home | Entry points (all open the home, never a copy) |
| --- | --- | --- |
| Project info, brief, data, analytics, media, settings | Project Hub sections | rail *Progetto*, project-name menu, dashboard card |
| Costs and request log (per-request outcome, trace, tokens, cost) | Project Hub → **Costi** | workspace € chip, *Dettagli* under each chat answer, Analytics cost card |
| Notifications and background work | Notification bell panel | toasts link to it |
| Image replace/edit | Image sheet | *Modifica o sostituisci* on hover over an image in Modifica, Images panel |

### 7.2 Image sheet — sources and engines

*Sostituisci* has four sources, each with dedicated controls: **Libreria** (recent, project, mine,
global, other projects) · **Foto libere** (licensed stock provider chosen among the configured ones:
Pexels, Pixabay, Unsplash, LoremFlickr, Picsum; author and licence stored with the asset; *Trova
un'altra foto*) · **Genera con AI** (engine: SiliconFlow, OpenRouter, and — when available — ComfyUI
cloud and a local engine; model, size, steps, editable AI-suggested description, save scope) ·
**Carica**. *Modifica* holds fit, repeat, filter, opacity and *Applica gli stili attuali*. Every new
image is shown before/after with *Approva e applica* · *Rigenera / Un'altra* · *Scarta*.

### 7.3 Composer copy

The composer shows only what the user acts on: attach, voice, model chip, send. The model chip's
**Automatico** means "the models configured by the administrator for each step (superadmin preset)";
its menu states that as a subtitle. No internal terms in the UI ("pipeline" → not shown; the prompt
optimiser is called *Ottimizzatore*). Counters and hints live in tooltips, not under the box.

---

## 9. Open items

- **Mobile:** first pass done behind the switch (2026-12-04: app bar, dashboard, Project Hub, workspace
  one pane at a time, Superadmin drawer); a dedicated design review is still open.
- **Andy sprite:** final art as a transparent PNG sprite sheet — 64×64 frames, flat colours, `idle`
  strip 12–16 frames (first = last, sitting), `working` strip 6–8 frames (typewriter), same pose at
  frame 0. Reference look: [`docs/brand/andy.jpg`](../brand/andy.jpg) (orange tabby, grey inner ears and
  paws, half-closed eyes, cream muzzle and chest, teal neckerchief, tail on the left).
- **Image engines:** ComfyUI cloud and a local engine are shown in the mockup as *nuovo*; they need a
  backend connector before they appear in the product. Hide engines that are not configured.
- **Guide and tutorials (owner, 2026-12-04):** "Consigli & Novità" moved into the dashboard *Guida*
  tab (tutorial video, four steps, tips / shortcuts / news). Next: the tutorials become **links to
  short videos or step-by-step guides captured from the real UI**, not an interactive tutorial mode
  built into the app. Pick a lightweight tool that is easy to set up. Candidates found:
  - *Captured guides shared as a link/embed* (no code in the app): Supademo, Arcade, Scribe, Tango,
    Guidde — free or low tiers; vendor-published comparisons, prices to verify.
  - *In-app tours on the live UI* (only if wanted later): Driver.js (MIT, ~5 KB, tours + hints +
    checklists), React Joyride (MIT), Shepherd.js (AGPL / commercial); no-code and self-hosted:
    Usertour (AGPL, Docker); SaaS: Userflow, Product Fruits, Usetiful.
  Constraint for in-app tours: a third-party widget is a security and maintenance risk (same
  reasoning as the accessibility decision of 2026-12-02); prefer a small MIT library in our bundle.
- **Last-modified date for projects:** the API exposes only `createdAt`; sorting by last change needs
  an `updatedAt`.

## 10. Rollout order

1. Shell: `AppBar`, `AccountMenu`, `NotificationBell`, tokens (§4) — no behaviour change.
2. Dashboard: launcher template, `ModeBar`, `KpiStrip`, `ProjectCard`, `ProjectActionsMenu`, `ModelChip`.
3. Workspace: workspace bar, `PublishMenu`, `VersionMenu`, composer, preview toolbar — behind the beta
   switch; `page.tsx` split into components.
4. Project Hub: `SidebarNav`, `FindInPage`, settings page consolidation.
5. Superadmin: console template, single save bar, side panels.

## 11. Building the new interface

- **One interface (2026-12-09).** The new interface is the only one: the beta switch (`useUiBeta`,
  `?ui=beta|classic`, the account-menu entry) is gone, and the workspace, the dashboard and the
  superadmin keep only their new-interface branches. Classic-only CSS and components still in the tree
  are dead code to remove as they are found.
- **Tokens in code.** `tailwind.config.ts` carries the §4 tokens as utilities: `bg-surface-2/3`,
  `border-border-strong`, `text-faint`, `text-muted-strong`, `bg-warning`, `text-section-<name>`, and the
  type scale `text-caption | text-label | text-body | text-title-sm | text-title | text-hero`. `Button`
  adds sizes `xs` (28 px), `bar` (32 px, bar controls) and `icon-sm` (32 px square).
- **Global CSS caveat.** `app/globals.css` styles every `<button>` with a background; ghost buttons of
  the new interface add `bg-transparent`. The legacy rule goes when the classic interface does.
- **Where the code lives.** Shell: `apps/web/components/shell/` (`AppBar`, `AppSearch`, `ExpertMenu`,
  `NotificationBell`, `AccountMenu`). Each redesigned area gets its own folder.
- **Rules are tested.** `apps/web/lib/__tests__/uiDesignRules.test.ts` fails on raw `<button>`,
  `<input>`, `<label>`, `<select>`, inline `style={{}}` and hex colours in every governed folder.
  Add a folder to `GOVERNED_DIRS` when it is created or migrated.
- **Status (2026-12-04).** Behind the switch: the shell (phase 1), the dashboard content
  (`KpiStrip`, tabs, `ProjectCard`, quiet mode selector under the Vibe prompt) and the Project Hub
  sidebar layout with the Costi section (phase 4, from both dashboard and workspace). In the
  workspace so far: the global bar above the project bar, cost → Costi, and the leave guard
  ("Stai uscendo dal progetto") on every exit. Next: the rest of the workspace (§10). Parity
  tables: `docs/design/ui-review-2026-12/VERIFY_*.md`.

