# Superadmin — feature parity check (classic console → new console)

Phase 5 of the rollout (UI_DESIGN_SYSTEM.md §10). Behind the beta switch (`useUiBeta()`, `?ui=beta`):
the admin layout renders the new frame (`components/admin-v2/AdminFrame.tsx`) — global app bar,
sidebar with the mockup's five groups, a section header with breadcrumb, hint and the page's actions,
one scrolling content area. The pages are the same components as before; they switch their header
with `AdminHeader` (classic: the old `AdminPageHeader`; new: actions move into the frame header).
With the switch off the console renders exactly as before.

Checked on 2026-12-04 on the local stack (`next dev`), 1440×900 and 390×844, every section opened
from the sidebar, no page error. The local login user is not a superadmin, so the check used a test
browser with a forged client-side role and fixtures for `/v1/admin/*` (Playwright route mocks, no
database change); endpoints without a fixture (LLM, prompt and preset registries, project AI usage)
answered with an error, so those pages were seen in their error state only. Legend: ✓ verified in the
browser · ✓ code = same component, unchanged, not exercised with data · new = not in the classic console.

| Classic | New interface | Verified |
| --- | --- | --- |
| **Structure** | | |
| Sidebar groups Manage / AI / collapsible Advanced (6 hidden items) | Five groups always visible: Panoramica · Utenti e progetti (Utenti, Progetti) · AI (Modelli, Prompt e pipeline, Preset di progetto) · Piattaforma (Impostazioni, Costi e tariffe, Pubblicazione, Media e chiavi API, Brand di piattaforma) · Registri (Email in uscita, Esportazioni dati); coloured tiles, active = primary tile + left bar | ✓ |
| "Superadmin" label + VersionBadge | Label at the top of the sidebar; the version is in the global bar | ✓ |
| "Back to the app" | Sidebar footer "Torna all'app"; also the logo of the global bar | ✓ |
| Mobile top bar + drawer (Menu, Close) | Menu button in the section header, sidebar as a drawer below the global bar | ✓ |
| — | ⇤ collapses the sidebar to tiles (remembered per browser) | new ✓ |
| — | Counters next to Utenti and Progetti (stats API, refreshed every 5 min) | new ✓ |
| — | "Cerca una funzione": highlights matches in the open section (Enter → next, Esc → clear) and marks the sections whose name or keywords match | new ✓ |
| — | Global app bar (search ⌘K for projects and templates, Arcade, Esperto, notifications, account menu with the beta switch) | new ✓ |
| Role guard (redirect to /login) | Unchanged (same layout check, before either frame) | ✓ code |
| Redirects /admin/guided-mode, /admin/governance → Prompts | Unchanged; both highlight "Prompt e pipeline" | ✓ code + unit test |
| Tab kept in `?tab=` (useTabParam) | Unchanged | ✓ |
| Page header (eyebrow, title, description, actions) | Section header: breadcrumb (Superadmin › group), Italian title and hint, the page's actions on the right | ✓ |
| **Panoramica (/admin)** | | |
| StatCards Total users, Blocked (attention/all clear), Projects, Live deployments, Tokens lifetime | One row of KPI tiles, all clickable; Bloccati red when > 0 and opens Utenti filtered on blocked (`?blocked=true`) | ✓ |
| AI monitoring panel (AiUsageSummaryPanel: cost, LLM, images, tokens, top models, recent requests, copy, details dialog) | Same component, Italian title | ✓ |
| Roles distribution | "Ruoli": one pill per role with a coloured dot | ✓ |
| Cost Ledger (4 KPIs, breakdown by type, top projects) | Moved to **Costi e tariffe → Registro costi**; the overview keeps a "Costo (registro)" tile linking there | ✓ |
| Quick access cards (Users, Projects, Models, Prompts, Platform) | Not repeated: the sidebar and "Cerca una funzione" reach every section | ✓ |
| Loading / error states | Unchanged | ✓ code |
| **Utenti (/admin/users)** | Same page | |
| Create user button + dialog | Button in the section header, same dialog | ✓ |
| Filters (search, role, status), table, pagination, total | Unchanged | ✓ |
| `?highlight=<userId>` from Projects | Unchanged | ✓ code |
| User side panel (Identity, Permissions, Projects & usage, Analytics; block, reset, profile, roles, password, limits read-only, delete, confirmations) | Same panel, now placed under the global bar (not hidden behind it); Esc closes it (not while a confirmation is open) | ✓ |
| **Progetti (/admin/projects)** | Same page | |
| Refresh, search, owner filter chip, table, pagination | Unchanged; Refresh in the section header | ✓ |
| Project side panel (Overview, Content + inspect + versions, AI usage, Site block/unblock, Danger zone, confirmations, version preview) | Same panel, under the global bar; Esc closes it | ✓ |
| **Modelli (/admin/models)** | Same page | |
| "Open Prompts" | Section header action | ✓ |
| Runtime source, sync seed, refresh live models, new model, provider/model picker, toggles, editor, templates, save, delete | Unchanged | ✓ code (registry mocked as error) |
| **Prompt e pipeline (/admin/prompts)** | Same page, tabs Pipeline tasks / System prompts / Attachments & context | ✓ code (registry mocked as error) |
| **Preset di progetto (/admin/presets)** | Same page (library, AI workbench, editor, templates, save, delete) | ✓ code (registry mocked as error) |
| **Impostazioni (/admin/config)** | Same cards | |
| Published sites, Background runs, Access control, Accessibility — each with its own Save button; "Save Configuration" at the bottom | One save bar: "Modifiche non salvate · <changed groups> · Annulla · Salva" appears only when something changed; Salva saves only the changed groups (same API calls as the classic buttons), Annulla restores the loaded values; per-card errors stay in their card | ✓ (dirty, discard) |
| Default user limits (read-only, Not enforced) | Unchanged | ✓ |
| Last updated | Unchanged | ✓ |
| Cost Policy at the bottom of the page | Moved to **Costi e tariffe**; a link points there | ✓ |
| **Costi e tariffe (/admin/costs, new route)** | | |
| Cost Ledger (from the overview) | "Registro costi": 4 KPIs, Per tipo, Progetti più costosi | ✓ |
| Cost Policy: global defaults (6 fields) | "Valori globali", settings rows | ✓ |
| Per-type overrides in 5 cards (LLM, Image, Video, Compute, Platform fees) × Markup / Infra / Fixed / rate; placeholder shows the inherited global | One table with a header row per group (Italian names and notes), same fields, same placeholders | ✓ |
| Save Cost Policy | Save bar (same API, same cleaning of empty fields — unit test) | ✓ (render); save not exercised |
| **Pubblicazione (/admin/publishing)** | Same page (GDPR to-do notice, scope selector, Analytics / HTML / JS / Cookie & legal tabs, save) | ✓ |
| **Media e chiavi API (/admin/integrations)** | Same page (env keys, stored keys, seed from env, add/re-key/delete, stock policy) | ✓ |
| **Brand di piattaforma (/admin/brand)** | Same page (assets manager, upload, brand document); the "Must use" explanation is in the section hint | ✓ |
| **Registri (/admin/records)** | | |
| Tab "E-mail log" (filters, status line, table, retry, load more) | Sidebar item "Email in uscita" (same panel; the tab strip is hidden, the sidebar chooses) | ✓ |
| Tab "Export register" (filter, table, load more) | Sidebar item "Esportazioni dati" (`?tab=exports`) | ✓ |

## Open

- **Pages not restyled yet.** The section contents are the classic components inside the new frame,
  now in Italian (i18n `adminPages.*`, 2026-12-04; the classic console shows the same texts). Still
  in English: the classic admin sidebar, the shared `BrandAssetsManager` and `ProviderModelPicker`
  empty state. Still to do per the mockup: users and projects tables at 32 px rows with row
  ⋯ menus and chip filters (today they are squeezed when a side panel is open and overflow at 390 px);
  user/project panels with settings rows, ⋯ menu for delete, toast instead of the message box; models
  as list + editor with Tutti/Attivi/Spenti filter; prompts as a task table with expandable rows and a
  save bar; presets with a tabbed editor and "Bozza con AI" dialog; publishing with a language
  selector; media keys as a table with ⋯ menu; brand assets as a table; records with chip filters and
  32 px rows.
- **Single save bar** done for Impostazioni and Costi e tariffe only. Pipeline tasks, system prompts,
  publishing, presets, models and media policy keep their own save buttons.
- **⌘K** (done 2026-12-04): for superadmins the global search also lists the console sections (name
  and keywords). Settings and single users/projects are not indexed yet.
- **Counters** for "Modelli N attivi" and "Email 3 fallite": need a count from the API (the e-mail
  search is paged, the registry is loaded only by its page).
- **Overview extras** (done 2026-12-04): cost period 7 g / 30 g / Sempre — applies to the cost ledger
  only, the one overview source with a date range (stats and AI usage have none); "Da guardare" with
  real data only: active providers without an API key, failed e-mails, blocked users, sites blocked by
  the admin, failed image runs. Not built: recent requests as a dense table.
- **Top projects by cost** shows the project id only (the API returns no name) — as in the classic.
- **Classic → beta entry point**: the classic console has no "Prova la nuova interfaccia" link; the
  switch is in the account menu of the new interface and `?ui=beta`.
- **Not verified with real data**: models, prompts and presets registries and the project AI usage
  (no fixture), and the save calls (sent to a mock). Re-check with a real superadmin account.
- DA DECIDERE items of the mockup map are unchanged (two cost totals, user limits enforcement,
  E″ review layer, enrich_* tasks, CSS injection tab).
