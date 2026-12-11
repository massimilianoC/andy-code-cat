# Release Notes

Andy Code Cat uses date-based release identifiers (`YYYY.MM.DD.N`, see
[`RELEASE_VERSION`](../../RELEASE_VERSION)). Every release is a git tag on `main`. Newest first.

Upgrading an existing installation: read the **Upgrade notes** of every release between yours and
the target. Rebuild and restart only the application services
(`docker compose -f docker-compose.deploy.yml up -d --build --no-deps api worker web`), never the
database.

---

## 2026.12.11.3 — Account Hub, sign-in home, hardening (deps, capture as non-root, SSRF guard), SSOT fixes

**What changes**
- **Account Hub (AH0, AH1).** One "Account" entry in the menu opens the account's Hub. It has these sections:
  - Info;
  - Brief and style;
  - Media and brand;
  - Costs;
  - Invoices;
  - Profile;
  - Security: change password, sign out everywhere;
  - Preferences: language, saved on the account;
  - Service credits, shown to prepaid accounts only.

  A superadmin can open any account's Hub.
- **Home.** `/` opens straight on sign-in, with Andy's 8-bit cat above it.
- **Workspace.**
  - A save that does not happen now always says why: a failed code save, no open conversation, or a preview that does not hand over its edits.
  - The Hub's Brief tab saves again on guided and Vibe projects (contract limits raised; one brief).
- **"Automatico"** is decided by the server only.
- **Security.**
  - Dependency fixes for 21 high advisories and the mongodb driver critical. The unused GrapesJS panel is removed.
  - The cost-report pages are behind the auth gate.
  - Page capture goes through the guarded egress proxy: generated pages can no longer reach loopback, private or metadata addresses.
- **Terms acceptance at registration.** The mechanism is in place behind `PlatformConfig.terms`, which is **off**.

**Upgrade notes**
- **API and worker images run as the `node` user (uid 1000).** The new entrypoint gives the six storage folders under `DATA_DIR` to `node`, then drops root. No compose change is needed.
  - Check `docker top` shows uid 1000.
  - Check that a thumbnail is generated.
  - See LOCAL_DOCKER_START, "Non-root API image".
- **Chromium sandbox.** It runs `--no-sandbox` under Docker's default seccomp, as non-root, and refuses root in production.
- **Captures** take a few seconds longer (egress proxy).
- **Upgrade steps.** Rebuild api, worker and web. There is no migration.
- **Staging.** No staging instance exists yet; this release goes straight to production with the post-deploy checks.

---

## 2026.12.11.2 — Service credits C2: budget and stop for prepaid accounts, neutral kiosk guest refusal

> Staging was skipped for this release: the staging instance does not exist yet
> (docs/guides/GITFLOW_RELEASE_POLICY.md, "Staging Before Production").

### Budget and stop (B2 = C2)

Specified in §10 of `docs/architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md`. It applies only to
accounts whose effective spend mode is `prepaid`: an `unlimited` account makes no read or write on the
new collections and its requests are sent exactly as before.

- **Credit cache:** `credit_accounts` keeps each prepaid account's balance and what its open actions
  hold. The ledger stays the truth: the worker reconciles the cache with it every 15 minutes, corrects
  only a drift confirmed twice, records an audit event and never writes a credit movement.
- **Holds per action:** every paid user action of a prepaid account holds credit before spending it
  (`credit_actions`), a step at a time, with a lease renewed while it runs. The worker releases the
  holds of expired leases every minute.
- **Pre-call check and `max_tokens` clamp:** the known part of a call (prompt, image price, the
  whole cost of a single answer or a reasoning stream) is held before the request leaves; an answer
  is clamped to what the credit covers, and a call that cannot afford a useful answer is refused
  (`CREDIT_INSUFFICIENT`, `CREDIT_EXHAUSTED`, `MODEL_NOT_PRICED` for an unpriced model).
- **Mid-stream stop:** a prepaid stream stops when its hold can no longer grow. The partial is kept
  as a failed attempt, never as the current version, and the user reads
  `CREDIT_EXHAUSTED_DURING_ACTION`.
- **Kiosk caps as ledger sums:** the kiosk monthly spending cap and the monthly creation count use the
  Europe/Rome month; an optional per-network daily cap across kiosks (off by default). Each refusal
  writes one zero-cost `rejected` ledger row on the owner, and guest rows carry a daily network key
  (`guestIpKey`, an HMAC; the IP itself is never stored).

### Behaviour change for kiosk guests

This affects every kiosk, including those of unlimited owners:

- When a kiosk cap (monthly spending, monthly creations) or the owner's credit refuses a guest, the guest
  now reads a neutral answer, 503 `KIOSK_GUEST_UNAVAILABLE` («Il servizio è momentaneamente non
  disponibile, riprova più tardi.»), instead of 429 `KIOSK_GUEST_QUOTA_REACHED` or
  `KIOSK_GUEST_SPEND_CAP_REACHED`. The old codes stay in the contracts for pages opened before the
  update and show the same neutral text.
- The kiosk owner gets the real reason as a notification (`kiosk_guest_refused`), at most one per
  kiosk and reason per hour.
- The kiosk month now starts at 00:00 Europe/Rome on the first of the month (it was UTC).

### Tests

- API test servers listen on 127.0.0.1 (`loopbackListenSetup.ts`), ending the port collisions behind
  the e2e 404 flakes.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration.
- **No new setting is required.** New variables, all with safe defaults; leave them unset:
  `CREDIT_HOLD_STEP_EUR` (0.2, range 0.01–5), `CREDIT_ACTION_LEASE_MS` (120000, range
  30000–1800000), `KIOSK_GUEST_IP_DAILY_CAP_EUR` (0 = off; a totem, a school or an office behind one
  NAT is one network, so set a value only when the owner decides one). A value out of range stops
  the boot.
- New collections, created on first use by a prepaid account: `credit_accounts`, `credit_actions`.
  With every account unlimited they stay empty.
- New indexes, created at boot: `credit_actions_open_lease` (partial), `credit_actions_account_status`
  and `credit_actions_closed_ttl` (30 days) on `credit_actions`; `notification_throttles_ttl` on
  `notification_throttles`.
- The worker starts two new timers: `credit-holds` (every minute) and `credit-cache` (every 15
  minutes). They log only when they release a hold or correct the cache.
- Manual reconcile, if ever needed: `node apps/api/dist/scripts/reconcile-credit-cache.js`.

---

## 2026.12.11.1 — Service credits (C1 minimal): spend modes, credit grants, versioned rate card

> Staging was skipped for this release: the staging instance does not exist yet
> (docs/guides/GITFLOW_RELEASE_POLICY.md, "Staging Before Production").

### Service credits (B1 = C1 minimal)

Specified in §9 of `docs/architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md`.

- **Spend modes per account:** `unlimited`, `prepaid` or `blocked`, set by the superadmin in
  Admin → Utenti → user panel → *Crediti*. An account without a mode of its own takes the
  installation default; with nothing configured that default is `unlimited`, so every existing
  account keeps working exactly as before.
- **Installation default:** the superadmin's choice in Admin → Configurazione → *Crediti di servizio*,
  else `DEFAULT_SPEND_MODE` in the environment, else `unlimited`.
- **Kill switch:** `SPEND_ENFORCEMENT_FORCE_PREPAID=true` treats every unlimited account as prepaid
  (an emergency brake; accounts without credit are refused).
- **Credit movements:** an append-only wallet (`credit_movements`). The superadmin grants credit
  (top-up, gift, trial, promo, adjustment), idempotently; a grant can be cancelled and restored as
  many times as needed, without editing or deleting anything.
- **Spend gate:** every paid provider call is admitted by the provider gateway first. A prepaid
  account with no credit is refused (`CREDIT_EXHAUSTED`), a blocked account too (`SPEND_BLOCKED`); a
  refused call never reaches the provider and leaves a zero-cost `rejected` ledger row. Money checks
  fail closed.
- **Versioned rate card:** `rate_card_versions` replaces `PlatformConfig.costRates`. Version 1 is
  written at the first boot from the stored Cost Policy, so prices do not change; each save of the
  Cost Policy appends a new version. New ledger rows carry `rateCardVersion`, `creditsMicro` and
  `charge`.
- **Customer view:** prepaid accounts see their service credits (balance and movements) in the
  dashboard and in *Consumi*; unlimited accounts see what they saw before.

### Kiosk, sign-in, admin help

- A kiosk with the slug `arcade` now answers on `arcade.<domain>`.
- One sign-in gate: no page shell flashes before the redirect to /login.
- The superadmin published-sites settings explain each field in plain words.

### Docs

- Owner decisions, and the specification of the gift-card redeem module (TODO).

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration.
- **No new setting is required.** Leave `DEFAULT_SPEND_MODE` and `SPEND_ENFORCEMENT_FORCE_PREPAID`
  unset to keep today's behaviour (every account unlimited). `DEFAULT_SPEND_MODE` accepts only
  `unlimited` or `prepaid`: any other value stops the boot. `PAID_CREDIT_VALIDITY_YEARS` (default 100)
  sets the recorded validity of granted credit.
- At the first boot the API (or the worker, whichever starts first) seeds rate card version 1 from
  `PlatformConfig.costRates`, falling back to the `COST_POLICY_*` environment only when no Cost
  Policy was ever saved. It logs `[rate-card] version 1 seeded` with its source: check it. From then
  on `PlatformConfig.costRates` is no longer read or written.
- New indexes, created at boot: `credit_movements_account_created` and `credit_movements_chain_step`
  (unique, partial) on `credit_movements`, `rate_card_versions_version` (unique) on
  `rate_card_versions`, `cost_transactions_charged_by_user` (partial) on `cost_transactions`.

---

## 2026.12.10.2 — Every paid provider call on the cost ledger, run cost ceiling enforced mid-stream

> Staging was skipped for this release: the staging instance does not exist yet
> (docs/guides/GITFLOW_RELEASE_POLICY.md, "Staging Before Production").

### Cost ledger (C0)

- Every paid provider call (generation, Vibe classify and prefill, prompt optimisation, enrichment,
  image generation, the small text calls, the didactic calls) goes through one provider gateway that
  writes one ledger row per attempt, before the caller hears the result.
- Rows that were missing now exist: a non-2xx or network error, an abort, a paid reply with empty
  content, a mid-stream read error, every earlier attempt of a retried call. Rows without a known
  cost are labelled `none` or `unknown` at EUR 0 and stay out of every customer figure, so totals,
  statements and reports are unchanged; the superadmin ledger list shows them with new filters.
- A durable outbox keeps a row from being lost when the process stops mid-call: an attempt marker in
  Mongo (`cost_attempt_markers`), a local JSONL spool as a fallback, and a reconciler in the worker
  that writes the interrupted row of an orphaned attempt.

### Background runs (C2, step 1)

- A background run with a cost ceiling is stopped while the provider is still streaming, once the
  step reaches the ceiling, and fails with the existing cost-ceiling error; the check after each step
  stays as a backstop.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration.
- New indexes, created on first use: `attemptId_1` on `cost_transactions` (unique, partial: only rows
  that carry an attempt id) and `openedAt_1` on the new `cost_attempt_markers` collection.
- New optional setting `PROVIDER_USAGE_ACCOUNTING` (default `false`): leave it off until the cost
  basis of OpenRouter streaming rows has been checked.

---

## 2026.12.10.1 — Kiosk fixes, responsive Arcade games, refused versions said aloud

> Staging was skipped for this release: the staging instance does not exist yet
> (docs/guides/GITFLOW_RELEASE_POLICY.md, "Staging Before Production").

### Kiosk

- A kiosk may be named `arcade` (the name stays reserved for sites).
- Shelf cards show the site's preview image when no featured image is set.
- *Sorprendimi* follows the theme and brief the kiosk inherits from its guide project.
- The owner sees their work in progress ("In sviluppo") in both views, Libreria and Arcade; it opens
  the project's workspace. Guests never see it.
- The guest per-IP limits use an IPv6-safe key.

### Arcade

- **Rotate hint:** a game that declares landscape or portrait asks phone and tablet players to turn the
  device, and pauses until they do ("Gioca comunque" skips it).
- **Fit or fill:** the pause menu switches between keeping the game's proportions and filling the
  screen; the choice is remembered on the device. Arcade SDK version 5 (backward compatible): games
  published before it offer the switch once republished.

### Workspace

- A background turn whose new version is refused now ends as a failed run with the plain reason, in
  the workspace and in the notifications, instead of finishing silently with no new version.
- The brief and chips of the generator composer are readable on the dark theme.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration.

---

## 2026.12.09.8 — Account basics for a public service, staging prerequisites

> Staging was skipped for this release: the staging instance does not exist yet
> (docs/guides/GITFLOW_RELEASE_POLICY.md, "Staging Before Production").

### Accounts

- **E-mail verification at sign-up**, with "send again" on the login page; the requirement is the
  platform setting *e-mail verification required* (on by default). The superadmin can still verify by hand.
- **Password reset by e-mail** ("Password dimenticata?"): a single-use link valid 30 minutes; the reset
  ends every open session.
- **Nothing reveals whether an address has an account:** sign-up, resend and reset always give the same
  answer (an existing owner receives an "account already exists" e-mail instead), and login takes the
  same time for unknown addresses.
- **Blocked accounts get no session**, at login or refresh; a password change, reset or block ends
  every session at once.
- Account e-mails are sent with the highest priority of the daily e-mail cap.

### Operations

- **Instance-wide noindex** (admin → configuration → search engines), for a staging instance.
- The web image can read the API from its own origin (`NEXT_PUBLIC_API_URL=same-origin`), so the same
  image can be promoted from staging to production.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration; existing sessions stay valid.
- Account e-mails need a configured mail sender.

---

## 2026.12.09.7 — Daily e-mail cap with priorities, kiosk addresses with copy

### E-mail

- **Daily cap on outgoing e-mail** (default 90 a day, superadmin setting): mail is handed to the
  transport in priority order — critical (account security), then transactional (form notices), then
  bulk (statements, reports) — and each tier keeps a reserve from the one below. Over the cap mail
  stays queued and goes out after midnight (Europe/Rome). The admin e-mail page shows today's count,
  the queue by priority and held critical mail; the overview lists a full day under *Da guardare*.
- `install.sh` now writes `PUBLIC_API_BASE_URL`, so links in e-mails no longer point to localhost.

### Kiosk

- The Kiosk Hub shows both kiosk addresses in full, each with a copy button.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration.

---

## 2026.12.09.6 — Kiosk totem, the Kiosk Hub's project sections, SEO for published sites

### Kiosk

- **Totem mode** (Hub → *Experience*, off by default): an attract screen cycling the shelf's covers
  after a period of inactivity; after a few minutes without input in a game or dialog, a 10-second
  countdown and back to the shelf (unsent text discarded); fullscreen button; screen kept on.
- **Installable** as a fullscreen app (a web app manifest per kiosk).
- **Third-level address** `{slug}.<sites domain>` in subdomain mode: it redirects to the kiosk page on
  the app's address. One slug belongs to either a site or a kiosk.
- **Brief and style, Media, Analytics and Costs in the Kiosk Hub.** The kiosk acts as the guide of
  everything created in it (kiosk → its guide project → account → platform, through the existing
  resolver). Analytics: visits, plays per game, guest creations and outcomes, leaderboard entries.
  Costs: the kiosk's rows, guests apart, the month against the guest caps.

### SEO for published sites

- The platform writes canonical, Open Graph, Twitter, robots and JSON-LD at publication; the model
  writes the title and description. One indexed address per site, on its publication domain; every
  other address answers `noindex` with the canonical. `robots.txt` and `sitemap.xml` per site.
- **SEO tab in the Project Hub:** search and social previews, the indexable switch, overrides for
  title, description and social image, every tag of the live page, and "update published metadata".
- Already published sites get the new head at their next publish or update.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration. In path mode nothing is indexable until a
  publication domain (subdomain mode) is configured.

---

## 2026.12.09.5 — Monthly cost reports; kiosk loose ends closed

### Monthly cost reports

- **A statement per account and month**, built only from the cost ledger: totals (exact and the
  amount to charge, rounded to the cent), by project (deleted projects stay readable), by kind, by
  model, by day, kiosk guest spending per kiosk, the rates found on the rows and the rows themselves.
  Months follow Europe/Rome. Same rows, same statement: its canonical JSON carries a sha256.
- **Draft and closed.** The current month is a draft computed on the fly; the worker closes each
  month on day 3 of the next one into `cost_monthly_statements`, never rewritten afterwards and
  checked against its hash on every read.
- **Where:** dashboard → *Usage* → *Monthly reports* (open in a new tab, print, CSV, Excel with seven
  sheets); the superadmin's *Cost reports* lists every account for a month.
- **E-mail on close** with the report link, off by default (superadmin switch).

### Kiosk

- A rejection is recorded: an approved item later taken off the shelf reads "unavailable" to its
  guest, not "rejected".
- The guest's run ticket travels in a header (`X-Kiosk-Ticket`); the query parameter is still
  accepted for one release and redacted from the API access log.
- The Arcade recognises its own runs by its kiosk, not by the prompt's wording, and "Guidelines:
  none" is honoured inside a kiosk.
- A guest's creation shows in the Arcade list as "being written", with Andy's proposed title; each
  visitor sees only their own.
- The controls remap of the Arcade is available in every kiosk (stored per device).

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration; the worker creates the
  `cost_monthly_statements` indexes and closes past months at start.

---

## 2026.12.09.4 — Kiosks ready for a demo

### Changes

- **Every function on in a new kiosk** (leaderboards, Surprise me, Create, Improve, saves, controls).
  Guests still create only once *Access* is set to "guests too". Kiosks with no saved settings,
  migrated ones included, read the new defaults.
- **Surprise me says what it costs:** every roll is one light call to Andy (a few cents, on the
  owner's account; for guests it counts toward the kiosk's spending cap).

### Fixes

- The Library view of a kiosk showed list bullets beside the cards.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration.

---

## 2026.12.09.3 — A new Andy: one interface, Kiosk and Arcade

This is a major release. It gathers the work shipped since 2026.12.07.5 (2026.12.07.6, 2026.12.08.1,
2026.12.09.1 and 2026.12.09.2 went out without their own notes) and the new interface, which is now
the only one.

### Highlights

- **One interface.** The interface introduced behind a switch in 2026.12.04.1 is now the only one.
  The dashboard, the workspace and the administration all use it; the classic header, project list
  and footer are gone, and so is the switch (`?ui=` is no longer read).
- **Kiosk.** A kiosk is a shelf of your published projects with its own address (`/k/{slug}`), a QR
  code, an access policy and a "Create" button. Put it on a screen in a hall, a classroom or a shop:
  visitors play, browse and, if you allow it, create their own projects at your expense, within
  limits you set.
- **Arcade is your default kiosk.** Every account has one. The Arcade gains a library with a
  focused detail view, "Surprise me" with Andy's proposal for title and story, "Improve this game",
  controller and keyboard navigation, and reels that are now data you can configure.
- **Generators.** The reels behind the Arcade are a general engine. The same composer, with dice and
  chips, opens from Vibe ("Sites"), from a kiosk's Create button and from the Arcade ("Games"); a
  slides generator is included.

### Kiosk

- **Dashboard.** A *Kiosk* tab lists your kiosks as cards of uniform size, the Arcade first. The
  Arcade button in the top bar is a split button: a click starts the Arcade, the menu opens its
  Kiosk Hub, the arrow opens the kiosk in a new tab. Every published project and kiosk card has a
  QR menu (public or preview address).
- **Kiosk Hub.** The Project Hub, specialised for kiosks:
  - *Info*: name, address, online or paused, link and QR, delete (the default kiosk cannot be
    deleted).
  - *Experience*: the view guests see (Arcade or Library), whether guests may switch view, which
    fields each card shows (description, tags, record, author, "new" badge, cost, date), and the
    functions on or off (leaderboards, surprise me, create, improve, saves, controls).
  - *Projects*: a hand-picked shelf, or every published game.
  - *Access*: who can create (only you, or guests too); for guests, publish on approval (default) or
    at once, a monthly number of creations and a monthly spending cap; the approval queue.
  - *Create*: the button's text, the generator (Games, Sites, Slides) and the kiosk's own copy of
    its reels (at most six on, each option on or off).
- **Guest views.** *Arcade* keeps today's look, fed by the kiosk's shelf and functions. *Library*
  is a grid of cards in the dashboard's style, navigable with arrows and a gamepad.
- **Guest creation.** Anonymous visitors create through the kiosk's generator only: the server
  builds the request from the reels and the visitor's brief, and pins the project type. Every guest
  route is rate-limited per address and per kiosk before any work, accepts only JSON from the app's
  own origin, caps the body size and checks signed, expiring tickets. The monthly number of
  creations is a hard limit, reserved atomically; the spending cap is read from the cost ledger at
  start. With "approve", a guest's creation is not published until you approve it; rejected
  creations stay among your projects, unpublished.
- **Retired.** Kiosk editors (accounts invited to create inside a kiosk) are replaced by the
  access setting; their records are left untouched.

### Arcade

- Library with a vertical list, a focused detail and the reel composer; Enter plays the selected
  game; a game still being written is not on the shelf until it has a version.
- "Surprise me" draws the reels, then Andy proposes a title and a story in a few seconds, in the
  interface language; the draft takes the proposed title and is discarded if you leave without
  creating.
- "Improve this game" turns a report from the pause menu into a background workspace turn.
- Thumbnails frame a game on its canvas; cards show a spinner while Andy works on a project.
- Keys reach a running game even when its frame lost the focus.

### Projects, style and costs

- **Guide project.** A project can inherit the guidelines and brand of a guide project (Project
  Hub guide card, Arcade "Guidelines").
- **Style from a link.** Links in a Vibe prompt are read as style references: colours, fonts and
  layout tokens from the site's HTML and CSS (with a sandboxed browser capture when needed), shown
  as a card with what each link gave, and re-readable.
- **Soft delete.** A deleted project disappears for its owner and the public; its costs stay in
  the ledger.
- **Cost ledger as the single source of truth** for every figure shown; an account deletion
  anonymizes its rows.
- **Vibe composer.** The dice in Vibe open the Sites composer: brief first, then feature chips;
  "Surprise me" always draws, then Andy writes or improves the brief, and your own text can be
  restored.

### Fixes

- A generated game was silently refused when the model escaped a quote the way JavaScript does
  (`\'`) inside a JSON answer: the repair kept two backslashes and broke the code. It now keeps the
  escape the model meant (2026.12.09.2).
- Capture proxy socket errors can no longer end the process; a page the server could not render is
  not reused for 24 hours.

### Upgrade notes

- Rebuild `api`, `worker` and `web`.
- **Kiosk migration (required once).** Kiosks moved from the `kiosks` collection into `projects`
  (a kiosk is a project of kind `kiosk`). With `api` and `worker` stopped and the new images
  deployed, run inside the `api` container:

  ```bash
  node apps/api/dist/scripts/migrate-kiosks-to-projects.js          # dry run: prints what it would move
  node apps/api/dist/scripts/migrate-kiosks-to-projects.js --apply  # writes
  ```

  It is idempotent (matched by the legacy id), never takes an address already in use (such kiosks
  move without an address, listed under `slugConflicts`), and rewrites the kiosk references in
  costs, background runs and scores. The old `kiosks` and `kiosk_editors` collections are left in
  place; drop them by hand once you are satisfied. The default Arcade kiosk is created on first use.
- The interface switch is gone: bookmarks with `?ui=classic` open the new interface.
- Guest creation is off on every kiosk until its owner turns it on in *Access* and *Create*.

---

## 2026.12.07.5 — One source of truth for artifacts: edits as operations, a publish gate

### Why

A visual-editor save stored the *executed* preview as a version: the platform runtime, a form already
compiled and mounted, the page state of the site module, a copy of the whole CSS, and content the
site's own scripts had generated. On the published site the form submitted by GET and saved nothing.
Two independent reviews traced it to a missing boundary between an artifact's **source** and its
**delivery** ([ARTIFACT_SOURCE_DELIVERY_SSOT.md](../specs/ARTIFACT_SOURCE_DELIVERY_SSOT.md),
AL-048 to AL-051).

### Changes

- **Visual edits are operations.** The editor sends "the text of this element is now X", located
  by the platform's stable ids. The server applies it to the version's stored source and refuses,
  saying why, what it cannot apply exactly. The page shown in the editor is never sent back. Form
  regions are not editable in the page (they come from the form settings).
- **One ingress for every input path** (generation, focused edit, code editor, media, visual
  editor). The visual-editor commit now goes through the same version pipeline as everything else.
- **One inverse of delivery.** Forms are rendered inside their slot, and everything the platform
  adds (runtime, forms, legal links, form stylesheet) has its inverse in one place. Rendering a
  version and taking the platform's additions back out gives the version exactly, in every delivery
  mode.
- **Legal links on published sites** no longer carry the preview's "disabled" marks.
- **Conformance gate.** Every version gets a deterministic verdict when it is stored. Publish,
  republish and ZIP export refuse a version whose source holds the state of an executed page,
  does not survive the round trip, misses a form slot, or has invalid JavaScript
  (`422 ARTIFACT_NONCONFORMANT`, with the reasons). Saving is never refused.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No data migration.
- Versions saved by the old visual editor from an executed page are refused at publish. Activate
  the previous version and redo the edit in the new editor.
- Visual-edit sessions left open across the upgrade are refused at commit
  (`409 WYSIWYG_SESSION_OUTDATED`): reopen the visual edit.

---

## 2026.12.07.4 — Forms saved from the visual editor, real names for Vibe projects

### Fixes

- **Forms saved from the visual editor.** A visual-editor save stored the preview's live page: the
  runtime tag and the contact form already compiled and marked as mounted. On the published site the
  runtime skipped that form, and the browser submitted it by itself, by GET: nothing was saved and
  the visitor's answers ended up in the address bar. Every save now stores the empty form slot
  (the form is rendered from the manifest at each delivery), versions already stored that way are
  healed when delivered, the runtime's "bound" marker can no longer be saved into a page, and the
  compiled form declares `method='post'` as a native fallback.
- **Vibe projects get a real name.** The brief prefill was told to fall back to "Project" when the
  request named nothing, and the project was renamed to it. The prefill now invents a short name
  that fits (a title for a game, a brand for a business), and a generic name ("Project", "Nuovo
  progetto", "Sito") never renames a project.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. **Republish sites with forms** that were edited in the visual
  editor: the form is rendered fresh from the manifest at publish.

---

## 2026.12.07.3 — Forms send even when the browser says offline

### Fixes

- A published form said "Sei offline" and sent nothing whenever the browser reported
  `navigator.onLine === false`, which some browsers do on a working network (observed in Chrome on
  macOS). The submission is now always attempted; the offline message appears only when the request
  actually fails and the device reports offline.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. The platform runtime is written into a site when it is
  published: **republish sites with forms** to give them the fix.

---

## 2026.12.07.2 — README: Andy animated, what's new

### Documentation

- The README opens with Andy animated as on the home (`docs/brand/andy.gif`, rendered from the
  sprite's own drawing code by `scripts/make-andy-gif.mjs`) and lists the highlights of
  2026.12.02 – 2026.12.07; release notes for 2026.12.02.2 to 2026.12.07.1 added.
- `.env.example`: the Pixabay key line had a stray prefix that broke the variable name; it reads
  `PIXABAY_API_KEY=` again.

### Upgrade notes

- No rebuild needed. If you copied `.env.example` after 2026.06.02, check that your Pixabay line is
  named `PIXABAY_API_KEY`.

---

## 2026.12.07.1 — Forms survive the model's mistakes

### Fixes

- A data collection the model described wrongly no longer drops the form declared beside it: forms
  and collections are validated independently and the valid part is kept. Collection fields are
  read leniently (a missing `indexed` or `required` is false, `"true"`/`"false"` are booleans, type
  synonyms such as `string` or `integer` are mapped).
- The reason a manifest was refused is stored on the version and shown in the notification
  ("Modulo non valido" / "Raccolta dati non valida").
- Follow-ups and focused edits receive the version's `serviceManifest`, the refusal reason and the
  form slots that have no form, so asking to fix a form gives the model what it needs. A focused
  edit on a form is told the form lives in the manifest; a reply that changes only the manifest is
  saved as a new version.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. No migration. Versions saved before keep an empty form slot
  until the owner asks again for the form.

---

## 2026.12.04.2 — The model you see is the model that runs

### Fixes

- The whole Vibe pipeline — classification, brief and generation — runs on the model shown in the
  box. With *Automatico* the platform default model is pinned for the run, instead of each step
  falling back to its own task setting.
- A provider error during the brief is retried once, then reported with the provider's reason and
  the other active models to choose from.
- Pages with lazily loaded images get their preview thumbnail.
- Back from a project, its card scrolls into view on the dashboard.

### Upgrade notes

- Rebuild `api`, `worker` and `web`. Check the pipeline task settings in the superadmin prompts page (`/admin/prompts`):
  each task uses the provider and model set there.

---

## 2026.12.04.1 — A new interface behind a switch

### Features

- New interface, opt-in from the header or with `?ui=beta` (`?ui=classic` goes back): new home with
  Andy and usage figures, workspace with rail, versions panel and preview dock (Preview | Code |
  Prompt, side by side or full screen), Project Hub sidebar with a Costs section, superadmin console
  with every page in Italian, phone layouts. See
  [UI_DESIGN_SYSTEM.md](../guides/UI_DESIGN_SYSTEM.md).
- The API refuses a background run with its reason (worker offline, provider key missing) instead
  of queuing it for nobody; the worker writes a heartbeat.

### Fixes

- Forms the model named loosely (keys, kinds, ids in another case style) are read leniently and the
  slot is paired with its form.
- A missing image never fails a generation: it becomes a neutral placeholder, replaceable one by
  one; stock searches always use an English query.
- Two versions of a project never share a number; overview costs open on the last 30 days.
- A validation error names the field and the rule.

### Upgrade notes

- Rebuild `api`, `worker` **and** `web` together: an older worker writes no heartbeat and the new
  API would refuse every background run.

---

## 2026.12.03.2 — Accessibility on by default

### Features

- Superadmin → Config → Accessibility → "On by default for new projects": every new project,
  Vibe and auto-mode included, starts with the WCAG layer and the visitor companion on.

### Upgrade notes

- Rebuild `api` and `web`. Off until the superadmin turns it on; existing projects do not change.

---

## 2026.12.03.1 — Accessibility layer and visitor companion

### Features

- Optional WCAG layer in the generation prompt (contrast target AA or AAA, structure, keyboard,
  motion) and Andy's own accessibility companion for visitors of published sites: text size,
  dark/light contrast, text spacing, readable font, stop animations, highlighted links. No
  third-party widget. See [ACCESSIBILITY_LAYER_SPEC.md](../specs/ACCESSIBILITY_LAYER_SPEC.md).

### Upgrade notes

- Rebuild `api` and `web`. Both switches are off at platform level until the superadmin enables
  them.

---

## 2026.12.02.2 — Leaner prompts, whole-version focused edits

### Changes

- The system prompt states each rule once; library and canvas rules are sent only to the format
  family that uses them.
- Focused edits read the whole stored version, with the same context-size check as ordinary
  follow-ups.

### Upgrade notes

- Rebuild `api`.

---

## 2026.12.02.1 — README: what's new

### Documentation

- The README opens with the highlights of the latest releases and links the data model and the
  roadmap.

### Upgrade notes

- Documentation only: no rebuild needed.

---

## 2026.12.01.22 — Clean public documentation

### Fixes

- The artifact scanner knows the legal-link marker (`data-andy-legal`) and no longer reports
  legal links as dead links.
- The context labels the model receives with the current code ("the complete version, not cut",
  "focus context", "truncated") are in English like the rest of the prompt.

### Documentation

- One current set of documents: superseded plans and specs, progress logs, hand-off notes, dated
  reports and research are removed from the repository (git history keeps them; tag
  `2026.12.01.21` is the last that contains them). The agent index, `AGENTS.md`, the README and
  the testing runbook describe the platform as it is; `docs/architecture/DATA_MODEL.md` maps every
  MongoDB collection, kept in sync by a test.
- Skills: only the Layer S manuals the generation uses (`docs/skills/template-skills/by-template/`)
  remain; the portable porting kits, the seed catalogue and the documentation-only maps are gone.

### Upgrade notes

- No configuration or data change. Rebuild `api`, `worker` and `web`.

---

## 2026.12.01.21 — Forms survive a wrong form type

### Fixes

- A generated form whose type was not one of the platform's (e.g. "lead") was dropped and the
  site showed an empty contact form; such values are now repaired to the nearest type, and the
  instructions list the allowed values.

---

## 2026.12.01.20 — Attachments in auto-mode

### Features

- Vibe auto-mode accepts attachments: the files are uploaded to the new project, analysed, and
  used by the brief and the generation as in the guided flow; a file that cannot be analysed is
  left out instead of stopping the run.

---

## 2026.12.01.19 — Data files: one engine, a sharper digest

### Changes

- Removed the unused publish-time dataset bindings, the dataset query routes and the superadmin
  experimental data dashboard (superseded by record collections; see DATA_IMPORT_ENGINE.md).
- Data files in MEDIA (CSV, Excel, JSON, XML, SQL) show what the platform extracted; the model
  reads a per-column digest (ranges, medians, frequent values, categories, identifiers) instead
  of rows, once per file; the extra analytical LLM call runs only from 200 rows.

### Fixes

- Excel parsing library updated (known security advisories); large files are read within bounds;
  very large numeric columns no longer break the profile; numeric ids are not taken for dates;
  spreadsheet dates no longer shift to the previous day; SQL dumps are analysed.

---

## 2026.12.01.18 — Hotfix: the platform is not a third party

### Fixes

- The site policy no longer lists the platform's own hosts (app, sites origin) among the external
  services a site loads resources from.

---

## 2026.12.01.17 — Site policy page and legal links, live refresh everywhere

### Features

- Every published site has one policy page on its own address (privacy, cookies, statistics,
  AI-generated content), written from what the site actually does and naming nobody. The SDK marker
  `data-andy-legal` links it from footers, game menus and forms; the ZIP carries it as `legal.html`.
- Forms say "trattati dal gestore di questo sito" instead of the account owner's name; the platform
  forms policy page is light and readable.
- One Refresh button and an opt-in live switch (every 5 s, changed numbers flash) on the home usage
  dashboard and in the Project Hub (DATI and ANALYTICS share it); visit counts are written every 5 s.
- Data tables: long values on two lines, wide tables scroll sideways.

### Fixes

- E-mails are sent as "Andy Code Cat".

---

## 2026.12.01.16 — Form e-mail status, copy the AI prompt

### Features

- DATI → Moduli: an "E-mail a te" column shows the notice e-mail sent for each submission (status,
  time, masked address); exports carry it too.
- AI costs: "Copia prompt" copies the whole prompt each request sent to the model.

---

## 2026.12.01.15 — Internal visits by link, live analytics

### Fixes

- A visit is internal only when the site was opened from a link inside Andy (`?from=andy`); a
  visitor on the same network as the owner is external.

### Features

- ANALYTICS: Refresh button and an opt-in live mode (every 15 s); counts are written every 15 s.

---

## 2026.12.01.14 — Project Hub as a popup everywhere, simpler

### Features

- The workspace **PROGETTO** button opens the same popup as the library; title and tabs share
  one bar.
- Less to read and scroll: INFO without duplicated details, DATI with one row of filters and an
  Export menu, form settings grouped in one closed panel, no scroll inside tables, four visit tiles.

---

## 2026.12.01.13 — Runtime statistics of published sites

### Features

- Published sites report, anonymously, page changes (multi-page sites), form outcomes and
  JavaScript errors through a platform runtime module added at publish (never written by the
  model, inert in the ZIP, absent from previews). **ANALYTICS → Pagine, moduli ed errori** shows
  them for the last 30 days.

### Upgrade notes

- Sites get the module at their next publication.
- A reverse proxy with a path allow-list on site hosts must let `POST /p/{publishId}/_pf/events`
  through.
- New collection `site_events_daily` (TTL index created on first use).

---

## 2026.12.01.12 — One-page analytics

### Features

- **ANALYTICS** is one page: site visits, then project AI costs (no sub-tabs).
- **Your usage** says how many of your own visits were left out of the site visits.
- Visit counts still in memory are written when the API stops, so deploys no longer lose them.

---

## 2026.12.01.11 — Site visits next to spend

### Features

- **Your usage** adds external visits to your sites over the same 30 days under spend and
  generations; the model ranking shows five models; the value table under the trends is removed.

---

## 2026.12.01.10 — Usage trends stacked

### Features

- **Your usage**: 30-day spend and generations stacked as horizontal rows in one block, giving
  the project and model rankings more room (four blocks on desktop).

---

## 2026.12.01.9 — Typical cost per model, data at a glance

### Features

- **Most used models** shows the typical call (median) and how far the large calls go (90th
  percentile) instead of a mean that blends short and long calls; **most expensive projects**
  draw one tick per generation inside the bar.
- **DATI**: record counters on the sub-tabs, a pointer to where data is when a sub-tab is empty,
  the table first in Moduli, and a bolder table (coloured header, cell borders, zebra rows).

### Upgrade notes

- The per-model median uses `$percentile`/`$median`: MongoDB 7.0 or later.

---

## 2026.12.01.8 — Template and badges on project cards, self-healing previews

### Features

- Project cards show the template and its category, plus **Arcade** and **Multi-page** badges;
  versions not analysed yet no longer show "Legacy".
- A project whose latest preview capture failed gets a new screenshot when its owner opens the
  library.

### Upgrade notes

- Run `node apps/api/dist/scripts/backfill-artifact-profiles.js` once to give older active
  versions their badges (deterministic, no model calls; `--dry-run` counts only).

---

## 2026.12.01.7 — Usage against cost per model

### Features

- **Most used models** shows four models, each with calls, average cost per call and (text
  models) average tokens per call under its name.

---

## 2026.12.01.6 — Compact usage row

### Features

- **Your usage** takes one compact row on desktop: spend and generations with shorter charts,
  all-time total, images, live sites and form submissions as a 2×2 block in the centre, then the
  project and model rankings; larger text.

---

## 2026.12.01.5 — Your usage on the home page, clearer Project Hub, visit breakdown

### Features

- **Your usage** on the home page (before the templates, below the full-screen Vibe entry):
  30-day spend and generations as rounded bar charts, most expensive projects and most used
  models as ranked bars, plus all-time total, images, live sites and form submissions.
- **Project Hub redesign**: glowing dialog from the library, segmented tabs with icons in the
  order INFO, BRIEF, DATI, ANALYTICS, MEDIA, key figures at the top of INFO, sections as cards,
  data types named in the interface language.
- **Visits**: views from the network the owner uses Andy from are counted as internal and kept
  out of the other numbers; distinct addresses, repeat views and returning visitors per day;
  sources tell the site itself and the Andy app apart from direct traffic. Still anonymous: all
  of it relies on the daily in-memory salt, nothing identifying is stored.

### Upgrade notes

- No migration; days counted before this release show zero internal views and addresses.

---

## 2026.12.01.4 — Data filters, export register, GDPR requests, visits

### Features

- **Filtered views and exports**: every data tab filters by group, text and date range; an export
  covers exactly the current view.
- **Export register**: each download of project data (per type, ZIP with data, data-subject copy)
  records who, which view, how many rows and the file's SHA-256 — never the content. Shown in
  PROGETTO → Dati → Export and to the superadmin; kept 400 days.
- **Data-subject requests (GDPR arts. 15–17)**: in Dati → Moduli, find a person's submissions by
  their e-mail address, hand them a JSON copy or erase them (typed confirmation).
- **Superadmin → Records**: e-mail log (status, project, dates, Message-ID, exact recipient by
  hash; masked addresses, no bodies; retry for failed ones) and the export register.
- **Visits (ANALYTICS → Visite)**: anonymous server-side counting of published-site page views —
  no cookies, daily in-memory salt for unique visitors, daily totals only, kept 400 days; chart,
  referring sites, mobile share. The forms privacy page describes it.
- A held background run that later publishes no longer shows "awaiting approval".

### Upgrade notes

- New collections `project_data_exports` and `site_analytics_daily` (TTL indexes created on first
  use) and two new indexes on `email_outbox`.
- An export is refused when its register entry cannot be written.

---

## 2026.12.01.3 — Site data lists, slimmer prompts, featured image

### Features

- **Site data (D3b)**: a version can declare data collections (service-manifest-v2, with example
  records); publishing asks the owner to approve them once (`DATA_COLLECTIONS_NOT_APPROVED`, or
  `DATA_SCHEMA_CONFLICT` when a field would change type), then creates them and imports the
  examples. Published sites read published records through
  `GET /p/{publishId}/_pf/data/{collection}[/{key}]` (declared collections, public fields only);
  the runtime fills `data-andy-list` / `data-andy-record`. The multi-page template now writes
  repeated content as data lists. A background run that needs this approval ends ready, not
  failed, and its notification opens the approval dialog.
- **Slimmer generation prompt**: no Alpine, GSAP or Chart.js; vanilla CSS by default and Tailwind
  only on explicit request; charts as inline SVG; JSON escaping rules written as the model must
  produce them; duplicated lines removed (about 15% shorter).
- **Featured image**: PROGETTO → Info lets the owner pick an image from the media, upload one or
  generate it from the brief; library cards show it (the screenshot stays the automatic choice).

### Upgrade notes

- Reseed presets after the upgrade (`docs/runbooks/PRESET_RESEED.md`).
- A reverse proxy with a path allow-list on site hosts must let
  `GET /p/{publishId}/_pf/data/{collection}[/{key}]` through, like the form submit path.
- Projects with a saved custom prompt template keep their old text until it is reset.

---

## 2026.12.01.2 — Project Hub, form data as tables, owner e-mail

### Features

- **Project Hub**: the workspace gets a **PROGETTO** tab (right end of the tab bar) with INFO,
  MEDIA, DATI, ANALYTICS and BRIEF; the library opens the same hub in a large dialog from a gear
  next to the cost badge, and a data badge on cards with collected data. Each view has its own
  address (`?hub=dati.moduli`). The old project configuration popup is gone; the edit-mode media
  picker stays a dialog.
- **Form data as a table**: one column per form field (in form order, from the published
  manifest), the record detail beside the table with copy per value, CSV export with the form
  fields as columns and `;` as separator for Excel (comma still available).
- **Data notifications**: a new form submission adds to one in-app notification per form
  (counted over 10 minutes, link to PROGETTO → Dati → Moduli, never the submitted values);
  per-project switches for in-app and e-mail.
- **Owner e-mail per submission**: one plain-text e-mail to the account owner with the values in
  form order, Reply-To the visitor's e-mail field; queued by the API, sent by the worker with
  retries, capped per project per hour, 90-day metadata-only log (`email_outbox`).
- **Follow-up chat turns** see the whole current version (no 16k truncation) and are refused with
  a model choice when it does not fit; a turn waits while the code editor has unsaved changes.
- **Artifact scanner (M1)**: every new version gets a deterministic profile (runtime, forms,
  pages, games) shown as shelf badges.

### Upgrade notes

- E-mail is off unless `MAIL_TRANSPORT=smtp` with `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` and
  `SMTP_FROM` (see `.env.example`); keep them in a file loaded only by `api` and `worker`.
- New collection `email_outbox` (indexes created on first use, TTL 90 days).
- No preset reseed needed.

---

## 2026.12.01.1 — Multi-page sites, one platform runtime, export kit

### Features

- **Multi-page site** template (`website-multipage`): the model writes the pages
  (`data-andy-page`) and `#/page` links; the platform runtime does routing, back/forward, page
  title, focus, `aria-current` and the mobile menu (`data-andy-menu-toggle`). An unknown page is
  refused (`SITE_PAGE_NOT_FOUND`) and the current page stays; with scripts off every page is
  visible.
- **One platform runtime, `window.Andy`**: a single hashed `pf-runtime.<hash>.js`, the same file in
  the published site and in the ZIP, inline in previews; Arcade is one of its modules
  (`Andy.arcade === AndyArcade`). Failures reject with a code and fire `andy:refused`. The form
  slot is taught as `data-andy-form` (`data-pf-form-id` still read). AL-032 proposal:
  `docs/specs/ANDY_RUNTIME_DELIVERY_PROPOSAL.md`.
- **Export kit**: the ZIP holds `site/` (the only folder to upload), `data/` (opt-in dump) and,
  when the version has capture forms or Arcade saves, `server/server.mjs` (Node 18+, no
  dependencies) that serves the site, receives form submissions and saves and appends them to
  `data/` in the dump format. Opened from disk, forms show a notice and saves are refused with a
  code. Exported games now include the Arcade runtime.
- **Project records (owner side)**: content collections (news, catalogue, events, or custom) with
  drafts and published records, references between collections, an editor in the data panel,
  quotas, and inclusion in the data dump. Not yet readable by sites.
- **Superadmin → Users → Analytics**: cost and tokens, models, latest requests, by project and by
  month, last 30 days, activity, projects, live sites, form submissions, background runs.

### Upgrade notes

- Reseed presets after the upgrade (`docs/runbooks/PRESET_RESEED.md`), otherwise the multi-page
  template does not appear.
- At first boot the API creates `project_capabilities` and `project_records` with a JSON-schema
  validator; the application's MongoDB user needs to be allowed to create collections.
- Sites already published keep their frozen files; republishing moves them to the new runtime
  file.

---

## 2026.11.30.11 — Live token counter of background turns

### Fixes

- While a Workspace turn runs in the background, the live token counter shows the tokens actually
  generated; it stopped at about 300 because it counted only the preview text on screen.

### Upgrade notes

- None.

---

## 2026.11.30.10 — Forms no longer vanish when the model over-fills a step

### Fixes

- A form step with more than five fields is split into consecutive steps (same fields, same
  order) instead of making the whole form invalid; before, the form description was dropped
  silently and the page showed an empty space where the form should be.
- Any other invalid form description is reported to the owner ("Modulo non valido", with the
  reason) instead of disappearing.

### Upgrade notes

- None. Versions generated before keep their empty form: ask the chat to regenerate the form.

---

## 2026.11.30.9 — Arcade exit and errors, forms always active

### Features

- Arcade (SDK v4): an ✕ button leaves a game at any time; a game silent for 5 seconds gets the
  "Il gioco non risponde" screen (restart, exit, wait — also from the controller); script errors and
  links or popups blocked in the Arcade are listed behind a ⚠ chip. New games are one full screen
  with no page, chat, text field, form, link or iframe around them.
- Forms are always active: every non-game preset gets the platform form contract, and a version that
  declares a form turns capture on by itself (submissions in the data panel), with the account owner
  as controller and the platform privacy page `/privacy/moduli`. Settings the owner already chose are
  never changed. Fixes sites whose hand-written form posted to a non-existent endpoint (404).

### Upgrade notes

- **Reseed presets** (Arcade module changed).
- `CORS_ORIGIN` must contain the app's https origin: it builds the privacy link of default forms.
  Without one, a declared form is not activated and the owner is notified.
- The privacy page text needs a legal review before production use.

---

## 2026.11.30.8 — Workspace turns in the background

### Features

- A chat turn in the Workspace is carried by the background worker: you can change page, close
  the tab or open another project, and the answer is ready when you come back (in-app notice
  "Risposta pronta"). While you stay, the Workspace shows the progress and the latest generated
  text, refreshed every 2 seconds; Stop cancels the turn. Opening a conversation whose turn is
  still running follows it. One turn at a time per conversation; workspace turns are served before
  new-project runs and do not count against the per-user limit. Spec: BACKGROUND_RUNS.md §8.

### Upgrade notes

- The `worker` service must run the new image (same image as the API). New collection
  `background_run_results` (TTL 24 h), indexes created by the worker at boot.
- Live word-by-word streaming in the Workspace is replaced by the 2-second preview.

---

## 2026.11.30.7 — Arcade score entry that cannot be skipped by accident

### Fixes

- After a game over only START (Enter) saves the score; A (Space) moves to the next letter, B to the
  previous one, SELECT (Escape) skips. Input in the first 700 ms after the screen opens is ignored
  and held keys do not repeat, so the button the game is played with no longer skips the entry.

### Upgrade notes

- None.

---

## 2026.11.30.6 — Consistent generation instructions

### Fixes

- The instructions given to the model no longer contradict each other (SDK plan review, slice P0):
  games are told once how controls (AndyArcade.configure), saves (AndyArcade.save/load) and
  storage work; AOS has a single rule; the form preset and its skill no longer ask for hand-made
  validation or a backend-less prototype. A test fails on any reintroduced contradiction.
- Research documents: artifact patterns analysis and SDK plan review (docs/research).

### Upgrade notes

- **Reseed presets** (`docs/runbooks/PRESET_RESEED.md`). Only new generations change; existing
  versions and published sites are untouched.

---

## 2026.11.30.5 — Arcade saves

### Features

- Games in the Arcade can keep the player's progress: `AndyArcade.save(key, value)`,
  `load(key)`, `remove(key)` (SDK v3). The shell stores them per player and game, refuses a write
  over a newer save (`STATE_REVISION_STALE`), 64 KB per value, 20 keys per player. Outside the Arcade
  the calls reject and the game plays on. The data panel shows them as "Arcade saves" (limits
  included) and project deletion removes them. Spec: ARCADE_SDK.md "Saves", PROJECT_DATA_STORE.md D2.
- Data panel: the policy line also shows per-record size and per-player limits.

### Upgrade notes

- **Reseed presets** (`docs/runbooks/PRESET_RESEED.md`): the Arcade playability module gained the
  saves line. New games use it; existing games are unchanged.
- New collection `project_state` with its indexes, created by the boot index step.

---

## 2026.11.30.4 — Project data in the ZIP export

### Features

- The ⬇ ZIP button opens a choice: the site alone, or the site with the project's data. With the
  data, the ZIP carries `data/<capability>.json` (one MongoDB Extended JSON document per line,
  importable with `mongoimport`), `data/manifest.json` and `data/README.md`, rebuilt at every export.
  Including the data requires accepting a responsibility declaration (the owner, as data controller,
  takes charge of the exported copy); its version and time are recorded on the project before any
  data is read. Spec: EXPORT_AND_PUBLISH_SPEC.md §B1.6.

### Upgrade notes

- None: the site-only export is unchanged and remains the default.

---

## 2026.11.30.3 — Temporary redirects for site addresses

### Fixes

- Site links that arrive on the app host, and `/{slug}` → `/{slug}/`, now redirect with **302**
  instead of 301. Browsers remember a 301 for good, so removing a short link or changing the public
  domain would have left visitors on the old address; site addresses are configurable.
- Tests: the asynchronous admin audit row is awaited for up to 5 s, and the rate-limit tests keep
  one listening server for the whole test (`withServer`) instead of one per request — under the
  full suite a reused ephemeral port sent requests to a closed server or another worker's app.

### Upgrade notes

- None. A reverse proxy in front of the stack that issues its own 301s for site paths should be
  switched to 302 as well.

---

## 2026.11.30.2 — Short links and hosting-reserved names for subdomain addresses

### Features

- Subdomain mode: `shortLinkLabels` (sites whose name is kept on the hosting side as a link on
  port 443 — addressed without the port) and `reservedLabels` (names the hosting side uses for
  itself — a site with such a slug is addressed by its publishId). In /admin/config and in
  `set-public-sites.js … --short a,b --reserved c,d`.

### Upgrade notes

- None: both lists are empty until set, and path mode is untouched.

---

## 2026.11.30.1 — Project data foundation, one origin per site on subdomains

### Features

- **One origin per site** (subdomain mode): `https://{slug}.{domain}[:port]` serves that site at
  its root and nothing else — no other site by path, no `/v1`, only its own form submit. New
  `publicPort` for addresses behind a proxy that does not own 443, and a sites origin kept next to
  the domain gives every site a **beta** path address (`betaUrl`, shown in the publish bar). See
  [PUBLISHED_SITE_ADDRESSES.md](../guides/PUBLISHED_SITE_ADDRESSES.md).
- **Project data panel shows each capability's limits** ("Limits: each record is deleted after 365
  days · up to 5,000 per group · …"): retention, quotas and behaviour at the limit are part of the
  capability contract.
- **Project Data Store** proposal and owner decisions:
  [PROJECT_DATA_STORE.md](../specs/PROJECT_DATA_STORE.md) (records, per-subject state, closed
  access policies, sector blueprints, member sign-in per project, phases D0–D5).

### Security and robustness

- Scope-isolation contract test for every capability repository: every method, called for one
  tenant, returns only its records and leaves every other tenant's documents unchanged.
- Superadmin project list: filters validated, search matched literally.
- `migrate:db` requires `MONGODB_URI` and never drops the source database.
- Form and leaderboard indexes are created by the boot index step only.

### Upgrade notes

- No data migration. At the first start the boot step creates (or finds) the
  `leaderboard_scores` and `form_submissions` indexes; check the `[db-indexes]` log lines.
- To use subdomain addresses: wildcard DNS and certificate for `*.{domain}` routed to the API with
  the `Host` unchanged, then
  `set-public-sites.js subdomain <domain> [<port> [<beta sites origin>]]`. Until then nothing
  changes: path mode is untouched.

---

## 2026.11.28.3 — Arcade and forms on phones, security hardening

### Features

- **Arcade SDK v2** (`window.AndyArcade`): generated games call `configure({ touch, buttons,
  orientation })` and the platform draws the touch controls (d-pad, joystick, swipe or tap), locks
  the page against scrolling and zoom, fits the canvas to any screen, unlocks audio, and sends
  pause/resume and haptics. Injected in the Arcade, in the workspace preview and on published
  sites of games that use it. See [ARCADE_SDK.md](../specs/ARCADE_SDK.md).
- **Arcade on phones:** pause menu (⏸, SELECT, double Escape), shelf with best scores and a 🏆
  leaderboard on every game (tap, long-press or gamepad X), score entry with letter wheels, keypad
  and recent players, back buttons on every screen, full screen and a rotate hint, a toast when a
  game being forged is ready. The notification bell is hidden in the Arcade.
- `GET /v1/leaderboards/summary`: the best score of each of the caller's games in one request.
- **Forms on phones:** the right keyboard and autofill per field type, 16px inputs and 44px touch
  targets, focus and scroll on each step, it/en runtime messages, an offline notice and a 20 s
  submit timeout. See [FORMS_CAPTURE.md](../specs/FORMS_CAPTURE.md).

### Security

- **Account and project deletion are complete:** deleting a user blocks the account, revokes its
  sessions and deletes every project through the same path as a project deletion; a project
  deletion removes every record and file of every capability and keeps the project when any purge
  step fails (`PROJECT_DELETE_INCOMPLETE`) instead of leaving orphans. The site of a deleted
  account answers 410.
- **Database invariants at boot** (`ensureDatabaseIndexes`): unique `users.email` (concurrent
  registrations cannot create duplicates; a duplicate email answers 409), unique session token ids,
  session and form-submission expiry by TTL. Existing duplicates are logged and the index is
  skipped instead of blocking boot.
- **Rate limits on authentication:** login (per email and per IP), registration, refresh and
  password change answer `429 AUTH_RATE_LIMITED` past their budget.
- **Public media** serves images, video and audio only, and no longer redirects off-site.
- **Form storage is bounded:** per-form and per-project quotas in records and bytes
  (`507 FORM_QUOTA_EXCEEDED`), and a retention period after which submissions expire.
- **Roles are read from the database** on every request; changing a user's role revokes their
  sessions.
- Remaining hardening items are listed in `docs/project/KNOWN_ISSUES.md`.

### Upgrade notes

- **Reseed presets** (`docs/runbooks/PRESET_RESEED.md`): the game playability block now tells the
  model to use the Arcade SDK instead of hand-written touch controls.
- **New optional settings** (defaults are safe): `FORM_SUBMISSION_RETENTION_DAYS`,
  `FORM_SUBMISSIONS_MAX_PER_FORM`, `FORM_SUBMISSIONS_MAX_PER_PROJECT`,
  `FORM_SUBMISSIONS_MAX_BYTES_PER_PROJECT` (see `.env.example`).
- The first boot creates the new indexes and backfills the expiry of stored form submissions;
  check the API log for `ensureDatabaseIndexes` warnings (duplicate emails are reported there).

---

## 2026.11.28.2 — Security hotfix

- **Security:** published-site file serving answers only for regular files inside the site's own
  folder, and a read error on any file sent to a client can no longer stop the API process.
- **Security:** a route that names a project in its path now requires it to be the project the
  request is authorised for (`403 PROJECT_SCOPE_MISMATCH` otherwise), enforced once in the project
  sandbox middleware.
- The API and the background worker log stray promise rejections instead of stopping, and exit
  cleanly (for the container to restart) on an uncaught exception.
- **Every installation should take this release** (it includes 2026.11.28.1).

---

## 2026.11.28.1 — Hotfix

- **Security:** a request with a malformed `x-project-id` header could stop the API process
  (an unhandled rejection in the project sandbox middleware). Malformed ids are now refused with
  403 before they reach the database, and database failures there go to the error handler.
  **Every installation should take this release.**

---

## 2026.11.25.7 — Hotfix

- **The API image of 2026.11.25.6 does not start** (`MODULE_NOT_FOUND: puppeteer`): a dependency
  pinned for the API alone is installed under `apps/api/node_modules`, which the Dockerfile did not
  copy. Both images now include their workspace-nested dependencies, and the API build fails when
  a runtime dependency is missing. **Do not deploy 2026.11.25.6; deploy this release.**

---

## 2026.11.25.6 — Saved forms, project data panel, arcade quality

### Features

- **Saved form submissions:** form settings gain a `capture` mode next to `mailto`. Forms on a
  published site post to the site's own address (`/p/{publishId}/_pf/forms/{formId}/submit`); the
  server checks the live deployment, the owner, the settings and the deployed manifest, validates
  every field, stores the submission (no raw IP), and refuses anything else. Preview and ZIP say
  that the form saves only on the published site. Settings: **Forms** button in the project
  configuration. See [FORMS_CAPTURE.md](../specs/FORMS_CAPTURE.md).
- **Project data panel:** **Data** button in the project configuration: every record the platform
  stored for the project (form submissions, arcade leaderboards), as JSON, with delete, clear with
  typed confirmation, and JSON/CSV export. Project deletion purges every capability through one
  registry. See [PROJECT_DATA_PANEL.md](../specs/PROJECT_DATA_PANEL.md).
- **Arcade quality pass:** the game playability block now asks for levels or escalating tiers,
  fair and solvable levels, a fixed-timestep loop, game feel, accessibility, combo scoring and
  procedural audio, with pinned libraries; five new genres, three styles and four twists on the
  wheels. Research: `ARCADE_GAMES_RESEARCH_2026-11-25.md` (retired).
- Recovered work: RTF/ODT/legacy DOC parsing, shared model cascade for image prompts, `;` repair in
  model JSON, CI workflow (already in 2026.11.25.3).

### Upgrade notes

- **Reseed presets** (`seed-presets.js`) for the new game block.
- **`TRUST_PROXY_HOPS`**: set it to the number of reverse proxies in front of the API (1 = the
  stack's nginx, the default; 2 when Caddy, Traefik or a load balancer sits in front of nginx).
  Otherwise every visitor shares that proxy's IP and per-IP limits (form submissions, login) apply
  to everyone at once.
- Sites with subdomain addresses need their wildcard vhost to proxy `/p/` to the API for forms to
  submit.
- New collections `form_submissions` (and a new index on `leaderboard_scores`) are created on first
  use; no migration. Existing mailto form settings keep working unchanged.

---

## 2026.11.25.5 — Hotfix

- Deleting a project now also deletes its leaderboard scores. In 2026.11.25.4 they were left
  behind in `leaderboard_scores`. Scores already orphaned by a deletion on 2026.11.25.4 can be
  removed with `db.leaderboard_scores.deleteMany({ projectId: { $nin: <ids of existing projects> } })`.

---

## 2026.11.25.4 — Andy Arcade (MVP)

### Features

- **Arcade mode at `/arcade`:** the platform as a game console. A shelf of the user's games
  (projects made with the game presets), played full screen from their active version, with
  keyboard and USB controller support, controller remapping, and a high-score table per game.
  **New game** builds a prompt from five wheels (genre, style, world, hero, twist) or a dice roll
  and makes the game in the background. See [ARCADE_MODE_MVP.md](../specs/ARCADE_MODE_MVP.md).
- **Leaderboard capability:** `GET/POST/DELETE /v1/projects/:projectId/leaderboard`, the first
  persistent platform capability — one shared collection, every entry scoped to
  owner + project + board, owner-only in this version.
- **Game presets** (`videogame`, `freerunner`, `seriousgame`, `game3d`) share a playability
  contract: WASD and arrows, Space/Shift/Enter/P, a controls legend, three or more levels, the
  score reported through `window.AndyArcade.submitScore`, and original characters when a request
  cites an existing game.

### Upgrade notes

- **Reseed presets** (`docs/runbooks/PRESET_RESEED.md`): the catalog in MongoDB wins over the
  static one, and the new game block only reaches generation after the reseed.
- `arcade` is now a reserved root segment: an existing published site with the custom slug
  `arcade` stops answering at `/arcade/` (it stays reachable at `/p/{publishId}/`).

---

## 2026.11.25.3 — Work recovered from stale branches

The branches that had sat unmerged for months were reviewed against the current code. What was still
valid was ported and tested; the remaining ideas are recorded as nice-to-haves in the
[roadmap](../project/ROADMAP.md#nice-to-have--ideas-from-retired-branches-2026-11-25).

### Features

- **More document formats as project context:** legacy Word `.doc`, OpenDocument `.odt` and `.rtf`
  attachments are parsed and enriched like the others. Legacy `.doc` files were previously sent to
  the DOCX parser, which cannot read them.

### Fixes

- **Model selection:** the image-prompt optimizer, the image-direction suggester and the admin
  template drafter now choose their model through the same catalog cascade as all other generation.
  A model the operator switched off is no longer dispatched, and no hardcoded model id is sent.
- **Malformed model replies:** a reply that separates its JSON fields with `;` instead of `,` is
  repaired instead of failing to parse.
- **Superadmin:** "View owner in Users" on the projects page opens that user's detail.

### Repository

- **CI:** every pull request into `develop` or `main` runs the gitflow and version checks, `tsc` and
  the api and web test suites (`.github/workflows/ci.yml`).
- The pull-request template asks for the risk tier, acceptance and verification evidence.

### Upgrade notes

- No configuration change. `npm ci` installs two new parser dependencies (`rtf-parser`,
  `word-extractor`); rebuild the api and worker images.

---

## 2026.11.25.2 — Public-release readiness

A hygiene and hardening release: no product feature changes. It makes the repository safe to
publish and the default Docker stack safe to run on a public server.

### Security

- **Internal services are no longer exposed on the network.** Both compose files bound MongoDB
  (no authentication), the API, the web server, MinIO and Redis to every interface. Docker bypasses
  host firewalls, so on a public server the database was reachable from the internet. Every port
  except nginx's is now bound to `127.0.0.1`.
- **No public default credentials.** `install.sh` now generates MinIO credentials instead of
  writing `minioadmin` / `minioadmin`.
- **Insecure production settings are reported at boot.** With `NODE_ENV=production` the API logs
  `[config] INSECURE PRODUCTION SETTING` for a wildcard `CORS_ORIGIN` (published sites could then
  run on the app's origin), the public `EXPORT_JWT_SECRET` default, and default MinIO credentials.
- **Dependencies:** `npm audit fix` (non-breaking) closes 12 of 39 production advisories,
  including the critical one in `proxy-addr`. The remaining ones need major upgrades (Next.js 16,
  zod 4, puppeteer 25, a maintained `xlsx` build) and are listed in
  [KNOWN_ISSUES.md](../project/KNOWN_ISSUES.md).

### Deployment

- **Redis removed.** No code used it; the service, its volume and `REDIS_URL` are gone.
- **MinIO is optional.** The API stores files on local disk by default (`STORAGE_ADAPTER=local`).
  MinIO starts only with `--profile minio`.
- **`install.sh`** picks the default LLM provider from the key you set (OpenRouter-only installs
  no longer default to SiliconFlow) and keeps document parsing on, with LLM enrichment off, when
  there is no SiliconFlow key.
- **First superadmin: documented as it actually works.** The `/install` wizard the docs pointed
  to was never implemented. The installer, README and guides now give the working path: register,
  then verify and promote the account with one `mongosh` command.
- Domain mode needs DNS records for `app` and `api` only; the wildcard is optional (subdomain site
  addresses).
- The dev stack's `workspace` container moves from Node 20 (EOL) to `node:22.23.5-alpine`.

### Repository

- Removed operator-specific material: deploy scripts and runbooks for one particular server, its
  DNS-provider certificate hooks, a session handoff log, `droplet:*` npm scripts, and real domain
  names, hostnames and LAN addresses in tests, docs and UI examples (replaced by `example.com`,
  `example.test` and RFC 5737 addresses).
- The 25 specification and archive documents still in Italian are now in English. The repository
  documentation is English throughout.
- `.gitignore` ignores every `.env.*` file except the two templates.

### Upgrade notes

- If you ran the deploy stack and reached MongoDB, the API or MinIO directly from **another
  machine**, that stops working: use an SSH tunnel, or publish the port in a
  `docker-compose.override.yml` you control.
- If you use MinIO, start the stack with `--profile minio` and make sure `STORAGE_ADAPTER=minio`
  and real `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` values are set.
- Remove `REDIS_URL` from your `.env.docker` (harmless if left). The old `redis_data` volume can be
  deleted with `docker volume rm andy-code-cat_redis_data` once you no longer need it.
- Check the API log after the upgrade for `INSECURE PRODUCTION SETTING` lines.

---

## 2026.11.25.1

- Deploy: certificate-hook scripts are committed executable.

## 2026.11.24.5 — Superadmin reorganised

- The superadmin area is organised around five sections, lighter and clearer.
- Inspecting a user's project version records a reason in the audit log.

## 2026.11.24.4 — Background-run limits

- Vibe runs in **Auto** mode by default, with **Review** as the alternative. "Create with AI" waits
  when the user's run limit is reached.
- Run limits are a superadmin setting (Admin → Platform), read at every use.

## 2026.11.24.3 — Background Vibe runs

- The home Vibe chat can generate a site in the background: the run continues when the browser
  is closed and reports progress in the notification manager, with a duration estimate.
- Classify, prefill and launch stages share one wiring between the API and the worker.

## 2026.11.24.2 — Worker service

- New `worker` service and a MongoDB-backed run queue (`BackgroundRun` aggregate).
  **Upgrade:** the deploy stack has a new service; rebuild with `--build` so it starts.

## 2026.11.24.1

- The generation engine persists the chat turn it produces on the server, instead of relying on
  the browser to save it. Characterisation tests cover the generation core before it was moved.

## 2026.11.23.5

- A live site whose owner account no longer exists keeps being served (and is logged).

## 2026.11.23.4 — Security review of published sites

- `/p/media/` never serves uploads in an executable form; only passive types are inline.
- Slugs shaped like a publish id are reserved; `/p/{x}` serves live deployments only.
- A unique index locks a slug before any site directory is written.
- The sites origin is an allow-list; preview asset ids are validated; the workspace accepts
  `postMessage` only from its own preview iframe.

## 2026.11.23.3 — Sites never run on the app origin

- Published-site content requested on an app host (a hostname in `CORS_ORIGIN`) is redirected to
  the site's own address, or refused when there is none. **Upgrade:** a single-host installation
  must configure a separate sites origin first — see
  [PUBLISHED_SITE_ADDRESSES.md](../guides/PUBLISHED_SITE_ADDRESSES.md).

## 2026.11.23.2 — Published-site addresses

- Sites answer at `/{slug}/` as well as `/p/{publishId}/`. The address shown to users (path or
  subdomain) is a superadmin setting. **Upgrade:** `PUBLIC_DOMAIN` is removed; set the address
  mode with `set-public-sites.js` or in Admin → Config.

## 2026.11.23.1 — Node 22

- API and web images move off EOL Node 20 to `node:22.23.5-alpine`.
- The composed system prompt no longer depends on the host locale or line endings.

## 2026.10.02.1

- Zero Effort generation gets a larger reasoning budget (24k floor, 32k ceiling).

## 2026.10.01.1

- The default model no longer depends on the order of the provider list.
- Style onboarding is offered in a dialog instead of being imposed.
- New accounts start without a default project.

## Earlier releases

Releases from `2026.04.10` (initial public release) to `2026.09.11.4` are recorded in the git
history: `git log --oneline <previous-tag>..<tag>` lists the changes of any release.
