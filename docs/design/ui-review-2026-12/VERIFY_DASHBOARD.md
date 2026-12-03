# Dashboard — feature parity check (classic → new interface)

Phase 2 of the rollout (`docs/guides/UI_DESIGN_SYSTEM.md` §10). Checked on 2026-12-04 against
`apps/web/app/dashboard/page.tsx` and `apps/web/components/ProjectCard.tsx`, with the new interface
switched on (`?ui=beta`) and API answers simulated in the browser.

| Classic | New interface | Verified |
| --- | --- | --- |
| Brand + version badge | AppBar, left | ✓ |
| Language flags | Account menu → Lingua IT/EN | ✓ |
| Brand (brand identity dialog) | Account menu → Identità del brand (same dialog) | ✓ |
| Preferenze (style onboarding) | Account menu → Preferenze | ✓ |
| Arcade | AppBar → Arcade (joystick) | ✓ |
| Superadmin (superadmins only) | Account menu → Superadmin (same condition) | ✓ |
| Modalità Guidata | Home mode bar → Guidata (same create dialog, guided destination) | ✓ |
| Nuovo progetto | Esperto → Nuovo progetto vuoto; home mode bar → Esperto | ✓ |
| Logout | Account menu → Logout | ✓ |
| ⌘K / Ctrl+K focuses the Vibe prompt | ⌘K focuses the global search (projects, templates); the Vibe prompt is the first field of the page | ✓ (changed on purpose) |
| Floating notifications trigger | AppBar bell → same panel (empty state added) | ✓ |
| Vibe entry (prompt, attach, voice, Auto, model override, Crea con AI) | Unchanged, Andy + mode bar above; still background instead of animated blobs (owner) | ✓ |
| Hero "I tuoi progetti (n)" | Tab "I tuoi progetti" with count | ✓ |
| Usage dashboard (full) | Tab Consumi (same component) + KPI recap strip that opens it | ✓ |
| Guide banner / video | Tab Guida (same component) | ✓ |
| Template catalogue (blank + categories accordion, recommended model, tags) | Tab Template (same view) + Esperto top 10 + search | ✓ |
| Projects grid, newest first | Tab I tuoi progetti, 4 columns from 1280 px | ✓ |
| Card: open (thumbnail, name, menu) | Whole card opens; ⋯ → Apri | ✓ |
| Card: duplicate, settings (Hub info), data (Hub dati), copy prompt, copy brief, delete | ⋯ menu; settings and data also as hover buttons | ✓ |
| Card: picture priority cover → screenshot → legacy HTML → gradient | Same sources (useProjectPreview) | ✓ |
| Card: relative date, template badge | Footer line "template · time" | ✓ |
| Card: version count, artifact badges (SDK, forms, arcade, pages…), prompt excerpt, LLM cost | ⓘ details popover (+ created date) | ✓ |
| Card: forms not configured / not delivering (red badge) | Warning icon on the card, explained on hover | ✓ |
| Card: data records shortcut | Data count button on the card | ✓ |
| Card: published link | Status "Online" + globe button + ⋯ → Apri il sito pubblicato | ✓ |
| Footer project count | Tab count | ✓ |
| Tips FAB, toasts, password-change, welcome-preferences, create and Project Hub dialogs | Shared, unchanged | ✓ |

Real-API pass (local stack, 2026-12-04): login, legacy-password dialog, home with Andy and mode bar,
search, Esperto (templates counted from the user's projects), KPI strip, all four tabs, card hover
→ Project Hub, card → workspace, back to classic with `?ui=classic`. Fixed during the pass: ⌘K
taken by the Vibe prompt; identical gradients for projects without a picture.
