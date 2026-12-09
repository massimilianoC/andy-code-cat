# Project Hub — PROGETTO tab, owner notifications, form e-mail, anonymous analytics

Status: **approved direction (owner, 2026-12-01)** — phases H1…A2 below; each phase ships on its own
`feat/*` branch into `develop`. Supersedes the modal layout of `ProjectConfigPopup` and
`ProjectDataDialog`; the data contract in [PROJECT_DATA_PANEL.md](PROJECT_DATA_PANEL.md) and the
store model in [PROJECT_DATA_STORE.md](PROJECT_DATA_STORE.md) stay valid.

## 1. Owner decisions (2026-12-01)

1. **The workspace stays the single design environment.** The hub is a tab, `PROGETTO`, at the
   right end of the workspace tab bar (`PREVIEW · HTML · CSS · JS · PROMPT · … · PROGETTO`). It
   uses the preview area, like the other workspace-internal views. No modal from the workspace.
2. **From the library** the same component opens in a large dialog (near full screen):
   - a **gear icon** next to the cost badge on the project card, and the same entry in the card's
     context menu;
   - a **database icon** on the card when the project has collected data; it opens the hub on DATI.
3. Inside the hub: **tabs and sub-tabs, no nested popups.** A record's detail opens in a side
   panel (master–detail), not in another dialog. Confirmations for destructive actions stay as
   small confirm dialogs.
4. Form e-mail is sent from a real, dedicated no-reply mailbox of the operator.
5. Sites stay on the port-8443 addresses during the test phase; serving them on 443 is decided
   later, outside this spec.
6. New data (form submissions, leaderboard entries, …) raises **internal notifications**, configurable
   per project.

## 2. Layout

```
┌ Workspace ───────────────────────────────────────────────────────────────────────────┐
│ chat │ PREVIEW  HTML  CSS  JS  🔍PROMPT  ⫼                              ⚙ PROGETTO │
│      │ ┌ INFO │ MEDIA │ DATI │ ANALYTICS │ BRIEF ───────────────────────────────────┐ │
│      │ │ DATI ▸  Moduli · Arcade · Record · Export                                 │ │
│      │ │ ┌ table (columns = form fields) ───────────────┐ ┌ detail ─────────────┐ │ │
│      │ │ │ …                                           │ │ key: value  ⧉      │ │ │
└──────┴─┴─┴─────────────────────────────────────────────┴─┴─────────────────────┴─┴─┘
```

- Component: `components/projectHub/ProjectHub.tsx`, props `{ projectId, surface: "workspace" | "dialog", initialTab?, onClose? }`.
- Workspace: hub state lives in the URL query (`?hub=dati.moduli`) so a view can be linked and
  the browser back button works. Dialog (library): local state, same tab ids.
- Tab ids are stable: `info`, `media`, `dati` (`moduli`, `arcade`, `record`, `export`),
  `analytics` (`visite`, `errori`, `costi`), `brief`, `seo`.

## 3. Tabs

### INFO
- Name, preset, created/updated, output language, published addresses (path, subdomain, short
  link if any), current version.
- **Featured image** (phase H3): automatic = latest snapshot thumbnail (existing
  `SnapshotThumbnailJob`); override = pick a MEDIA asset or upload; *Generate* = `GenerateProjectImage`
  with a prompt built from name + brief, saved as an asset and set as cover. *Reset to automatic*.
  Stored as `Project.coverAssetId` (optional). Used by library cards and INFO.
- **Project notifications** (phase N1): the per-project switches of §5.

### MEDIA
The asset grid of today's `ProjectConfigPopup` right column, with sub-filters
*Caricati · Da web · Generati*, preview, label, "use in project", delete.

### DATI
Replaces `ProjectDataDialog` and the form settings dialog.

- **Moduli** (phase H2): one table per form (`groupId` = form id).
  - Columns = the form's declared fields in declared order, then any extra key seen in the data;
    fixed columns *Data/ora* and *Pagina*. The API returns the column list (catalogue from the
    backend, never copied in the frontend).
  - Filters: text, date range; sort by date. Detail in a side panel with a copy button.
  - Export of **the current filter**: CSV (separator `;` by default for Excel in Italian, `,` as
    option; UTF-8 BOM; existing formula-injection guard; format name `andy-form-csv/1` in the
    filename) and JSON.
  - **Data-subject tool**: find a person's submissions by e-mail → export or delete them
    (GDPR arts. 15–17). Implemented as `POST /v1/projects/:id/data-subject/forms/{find,export,erase}`
    (address in the body only, exact case-insensitive match on any string field, erase needs the
    address typed again); the export is registered as `forms-subject` with `filter.subject: true`,
    never the address.
  - Inline *Impostazioni modulo* panel (today's `FormSettingsDialog`) and the notification switch
    for this project's forms.
- **Arcade**: leaderboards and saves (existing capabilities).
- **Record**: existing `RecordsPanel`.
- **Export**: ZIP with project data (existing `ExportZipDialog` flow), per-capability JSON
  (Extended JSON lines), and the **export register** (below).
- **Export register**: every export writes an event
  `{ userId, projectId, capability, groupId?, filter, format, rows, sha256, at }` — never the
  content. Shown in DATI → Export and to the superadmin.
  Implemented: collection `project_data_exports` (TTL 400 days), written before the file is
  returned — a register that cannot be written refuses the export. Capability exports, the ZIP
  with data (`capability: "zip"`) and data-subject copies are recorded. Owner API
  `GET /v1/projects/:id/data-exports`, superadmin `GET /v1/admin/data-exports` (cursor pages).
- **Filters**: lists and exports take group, plain-text search and an inclusive date range
  (`from`/`to`, ISO instants; the UI sends the owner's local day bounds) for every capability —
  forms and records on `createdAt`, scores on `createdAt`, saves on `updatedAt`; search on saves
  matches the player key.

### ANALYTICS (phases A1, A2)
- *Visite*: views and unique visitors per day and per page, referrer domains, mobile/desktop.
- *Errori*: runtime errors of the published site (A2).
- *Costi AI*: the project's AI usage (reuse `AiUsageSummaryPanel` with a project filter).

### BRIEF
Brief, style notes, style tags, inherit-from-user, project brand assets (left column of today's
`ProjectConfigPopup`). The workspace `🔍 PROMPT` tab (prompt preview) is unchanged.

### On a kiosk (KIOSK_MODE.md §11, 2026-12-09)
The Kiosk Hub reuses BRIEF, MEDIA, ANALYTICS and Costi on the kiosk's project id, in a second
sidebar group (*Progetto*). Their routes accept a kiosk through a kiosk-aware sandbox; the artifact
routes (workspace, generation, publish, export) still refuse it. Props specialise the components:
`HubCover` `allowGenerate={false}` and `autoHint` (a kiosk has no screenshot); `HubAnalyticsTab`
`kiosk={{ activity, visitsHint }}` shows the kiosk page's visits and the kiosk's activity (plays per
game, guest creations, leaderboard entries) in place of runtime events and AI costs; `HubCostsTab`
shows the kiosk's month against the guests' caps when the summary carries `kiosk`, and marks guest
rows. The kiosk's visits and plays come from the kiosk page's beacon into the anonymous counters of §7.

### SEO
What the published site carries in its head (SEO_PUBLISHED_SITES.md, "As built"): a search-result and
a social-card preview, the indexable switch and the canonical address, the owner's overrides for
title, description and social image (empty = computed, with the source of each computed value), the
language, every tag of the live page and whether the live page is in sync, and the action
"Aggiorna metadati pubblicati". Built from `hub-v2/HubControls`; query value `?hub=seo`.

## 4. Library card

- Gear icon beside `CostBadge` → hub dialog on INFO. Context menu entry *Impostazioni progetto*.
- Database icon with count when `dataRecords > 0` → hub dialog on DATI.
- The project list response gains `dataRecords` (one aggregate per collection over the user's
  project ids, not one query per card).

## 5. Notifications (phase N1)

Uses the existing `SystemNotification` store and bell panel.

- New domain `data`, events `form_submission_received`, `leaderboard_entry_received`
  (later `record_created` when visitors can write records).
- Per-project settings `Project.notificationSettings`:
  `{ formSubmissions: { inApp, email }, leaderboard: { inApp, email } }`.
  Defaults: forms in-app **on**, e-mail **on** once E1 is live; leaderboard in-app **off**, e-mail **off**.
- Flood control: in-app notifications are coalesced per project + event in a 10-minute window
  ("3 nuovi invii su *Contatti*"), updating the open notification instead of adding new ones.
- Clicking the notification opens the workspace on `?hub=dati.moduli` for that form.

## 6. Form e-mail (phase E1)

Design agreed with the operator (deployment details kept in private notes, not in this repository).

- Domain port `EmailSender`; infra `SmtpEmailSender` (nodemailer), SMTP over implicit TLS (465),
  `From` = the authenticated no-reply mailbox, `Reply-To` = the visitor's
  e-mail field when the form has one.
- Outbox collection `email_outbox` (status `queued|sent|failed|suppressed`, attempts, idempotency
  key per submission) drained by the worker with retry; `email_log` keeps metadata only
  (`toMasked`, `toHash`, type, project, messageId, status, SMTP code) with TTL 90 days; no body.
  `mail_suppressions` holds hashed addresses (manual unsuppress).
- Owner notification per submission (form name, site, field values — the owner is the
  controller of that data). Cap per project per hour (default 30, `MAIL_OWNER_NOTICES_PER_PROJECT_HOUR`);
  past it the in-app notice still counts the submissions (no digest e-mail yet).
- Implementation: `domain/email/Email.ts`, `application/email/` (queue, drainer with retries at
  1 min / 5 min / 30 min / 2 h, owner e-mail text), `infra/repositories/MongoEmailOutboxRepository.ts`
  (collection `email_outbox` = queue and log, TTL 90 days, body removed once final),
  `infra/email/SmtpEmailSender.ts` (nodemailer 10.6.0), `composition/composeEmail.ts`. The api
  queues; the worker drains every 15 s. A final failure keeps its body 14 days (manual retry),
  then only metadata remains.
- Config: `SMTP_*` and `MAIL_TRANSPORT=smtp|disabled` from `.env.mail`, loaded only by api and
  worker. No silent "log" transport in production.
- Superadmin page *Admin → Records → E-mail log*: filterable by status, project, date range,
  Message-ID and exact recipient (hashed server-side; searched with `POST /v1/admin/emails/search`
  so the address never appears in a URL); cursor pages; retry of a failed e-mail
  (`POST /v1/admin/emails/:id/retry`, 10/min) while its body is kept. Never a body in the log.

### 6.1 Daily cap and priorities (2026-12-09)

The sending mailbox's plan allows a fixed number of outgoing messages per day; past it the provider
refuses them. The platform stops below that allowance, and the mails that matter most are never
starved by reports or notices.

- **Cap.** At most `dailyCap` messages are handed to the transport per **Europe/Rome** calendar day.
  Default **90** (headroom under a 100/day allowance). Set by the superadmin in PlatformConfig
  `email.dailyCap` through the usual `PATCH /v1/admin/config` (`{ email: { dailyCap: 80 } }`;
  integer 0–100000, validated by `emailSendingSettingsSchema`). **0 or absent = the default**;
  `GET /v1/admin/config` returns the effective value with `source: "config" | "default"`. The
  drainer reads it at every tick: a change applies without a restart.
- **Priorities.** Every kind has an explicit priority in `EMAIL_TYPE_PRIORITY`
  (`packages/contracts/src/emailLog.ts`), next to the one list of kinds (`EMAIL_TYPES`); a kind
  without a priority does not compile and fails the contract test.
  - `critical`: verification, one-time codes, password reset, account security:
    `account_verify_email`, `account_signup_existing`, `account_password_reset`,
    `account_password_changed` (SERVICE_PLANS_AND_PAYMENTS.md SP1). A mail carrying a token stores
    `secretExpiresAt`: its body is removed when handed over and on final failure (no manual retry),
    and once the token has expired it becomes `expired` instead of being sent.
  - `transactional`: `form_owner_notice` (owner's notice of a form submission); approval notices
    when they exist.
  - `bulk`: `cost_statement_closed` (monthly statement link); reports and digests.
- **Reserves.** Each tier keeps back `min(20, floor(cap / 4))` slots from the tier below it. With
  the default cap: bulk goes out while fewer than **50** messages went out that day, transactional
  while fewer than **70**, critical up to **90** — the last 20 slots are critical only, so bulk
  stops first, then transactional (`emailDailyLimits`, `application/email/emailDailyCap.ts`).
- **Counting.** A durable counter per day (`email_daily_sends`, `_id` = the Europe/Rome day) is
  incremented with one conditional update *before* each hand-off to the transport
  (`total < limit` of the item's priority). It survives restarts and is shared by every process that
  sends, so two senders never overshoot. Every hand-off counts, whatever the provider answers: a
  refused or retried message may have counted on its side too.
- **Order and deferral.** Each item stores `priorityRank` (0 critical, 1 transactional, 2 bulk;
  items queued before the cap get theirs when a process first opens the collection). The drainer
  claims only the priorities still under their limit, sorted by rank then creation time: a critical
  mail never waits behind a lower one, and within a priority the oldest goes first. Nothing is
  dropped: what does not fit stays `queued` (a claim refused by the counter is given back with its
  attempt undone) and goes out from the next Europe/Rome midnight, in the same order.
- **Critical held.** When a critical mail is due and even the reserve is used up, the worker logs
  an error (`[email] daily cap reached: critical e-mails held until the next day`, once per change
  of the count) and records the largest count of the day on the counter (`criticalHeld`).
- **Superadmin view.** `GET /v1/admin/emails/quota` (`EmailDailyQuotaDto`): today's count against
  the cap and per priority, the limits, the queue by priority, critical held, the reset time.
  Shown above the e-mail log (*Admin → E-mail in uscita*), where the cap can also be changed; the
  overview's *Da guardare* list shows held critical mail and a full day.

## 7. Anonymous analytics (phases A1, A2)

Practice reviewed with the SinergyMES session (2026-12-01).

- **A1 — server-side counting, no script, no cookie.** The published-site router counts HTML
  document requests (GET, 2xx, `text/html`; not `/p/media`, not known bots).
  - A random **daily salt kept only in memory**; `sha256(salt | ip | user-agent | publishId)` lives
    only in an in-memory set used to count unique visitors of the day. Neither salt nor hash is
    ever written. A restart starts a new salt (uniques of that day may be over-counted —
    acceptable).
  - Persisted: aggregates only — `site_analytics_daily { projectId, publishId, day, path, views,
    uniques, referrers{domain:n} (top 20), devices{mobile,desktop} }`, flushed every 60 s with
    `$inc`. Paths without query string. TTL 400 days.
  - No consent banner needed (no cookie, no device identifier); the platform privacy page gets a
    paragraph describing the counting.
  - Implemented: `application/analytics/SiteVisitCounter.ts` (in the api process, counted in
    `sendSiteIndex` for 200 and 304), `MongoSiteVisitRepository` (document key includes the owner),
    owner API `GET /v1/projects/:id/analytics/visits?from&to` (UTC days, ≤ 400), ANALYTICS → Visite.
    Sites are single documents with hash routing today, so the path is always `/`. Counts not yet
    flushed are lost if the api process stops (≤ 60 s).
- **A1b/A2 — runtime statistics (done 2026-12-01)**: the `analytics` runtime module
  (`packages/contracts/src/andyAnalytics.ts`) is forced by publish (`prepareArtifactServices`) with
  its endpoint; the ZIP export carries it inert (no endpoint, same bundle as the publish); never in
  previews, never written by the model. It sends `navigator.sendBeacon` to
  `POST /p/{publishId}/_pf/events` (text, 2 KB, 120/min per address, always 204): page changes of
  multi-page sites, form outcomes, refused runtime calls, JavaScript errors (message ≤160 chars,
  file name without query, line; at most 5 errors and 60 events per page view). The API keeps
  daily totals only in `site_events_daily` (TTL 400 days): pages and forms of visitors (pages opened
  from Andy excluded), errors and refusals of everyone. Owner report:
  `GET /v1/projects/:id/analytics/events`; shown in ANALYTICS → "Pagine, moduli ed errori".
  Sites published before this release get the module at their next publication.

## 8. Phases

Status on 2026-12-01: **H1, H2 (table, CSV `;`, filters, export register, data-subject tool),
N1 (forms), E1 (with superadmin log), A1 done** — H1/H2-table/N1/E1 released in 2026.12.01.2,
the rest on `feat/project-hub-data`. N1 for leaderboards waits for public score submit (scores
are owner-written today); H3 and A2 not started.

| Phase | Content | Needs |
|---|---|---|
| **H1** | `ProjectHub` shell; workspace tab PROGETTO; library gear + DB icons + dialog; INFO (base), MEDIA, BRIEF, DATI wrapping the existing panels; old popups removed | — |
| **H2** | DATI → Moduli as a real table (columns from the form), filters, CSV `;`, side detail, export register, data-subject tool | — |
| **N1** | In-app notifications for new data + per-project switches | — |
| **E1** | E-mail sender + owner e-mail per submission + superadmin log | operator: `.env.mail` with the mailbox credentials on the server |
| **H3** | Featured image: cover override + generate | — |
| **A1** | Server-side visit analytics + ANALYTICS → Visite, Costi AI | privacy page paragraph |
| **A2** | Runtime error telemetry + ANALYTICS → Errori | — |

Out of scope here: per-site origins for visitor/member credentials (D4/D5 in PROJECT_DATA_STORE),
site-mirror to Hostinger.

### Internal visits (owner decision, 2026-12-01)

A view is **internal** when the page was opened from a link inside Andy: every "open the site"
link of the app carries `?from=andy` (`ownerSiteLink`). Typing the address, a shared link or another
site is external, whatever the network. (The first rule — the address the owner used the app from
that day — made every visit from a shared office router internal and was dropped.) The ANALYTICS
tab has a Refresh button and an opt-in live mode (every 15 s, the server's flush period).

### Form notice e-mail beside each submission (owner request, 2026-12-01)

DATI → Moduli shows, for each submission, the e-mail the owner received for it ("E-mail a te":
sent / queued / failed, local time, masked address). It is read from the e-mail log by the
submission's idempotency key (`form-submission:<id>`, `EmailOutboxRepository.deliveriesByKeys`),
never stored on the submission; CSV and JSON exports carry it too. Submissions from before the
notices existed, or with notices off, have no value. AI costs: every request has "Copia prompt",
which copies the whole prompt the model received (the optimised one when optimisation ran,
bounded at 20,000 characters).
