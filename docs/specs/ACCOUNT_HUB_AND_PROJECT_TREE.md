# Account Hub and the Project Tree: Platform → Account → Kiosk → Project

**Status:** AH0 and AH1 built (2026-12-11, branch `feat/b3-account-hub`, §9.2), awaiting
independent review; AH2–AH5 Proposal. Two of the §10 questions were taken by default for AH1 and
need the owner's confirmation (§10).
**Risk tier:** high (data model, inheritance of style and limits, permissions, every surface that
shows costs).

**Merges and supersedes:**
- [USER_SETTINGS_AND_API_KEYS_SPEC.md](USER_SETTINGS_AND_API_KEYS_SPEC.md) Part 3: the `/settings`
  page becomes the Account Hub. The API keys of Parts 1–2 stay, with the shared token format (§6.3).
- [STYLE_CARD_AND_BRAND_ASSETS.md](STYLE_CARD_AND_BRAND_ASSETS.md): the "account page" with the
  account's card, and the levels platform → account → guide → project.
- [SITE_ADDRESS_TIERS.md](SITE_ADDRESS_TIERS.md) §4: where the nickname is chosen and managed.
- [SERVICE_PLANS_AND_PAYMENTS.md](SERVICE_PLANS_AND_PAYMENTS.md) SP2–SP4: where security, plan,
  wallet and subscriptions are shown.
- [MONTHLY_BILLING_SPEC.md](MONTHLY_BILLING_SPEC.md): statements and thresholds.

**Builds on:** [KIOSK_MODE.md](KIOSK_MODE.md) §12.4 (a kiosk is a project of kind `kiosk`) and
[PROJECT_HUB_SPEC.md](PROJECT_HUB_SPEC.md).

## 0. Owner direction (2026-12-09)

- An **Account Hub**, like the Project Hub: one place for the account's configuration, metrics and
  usage. It is also where user management, payments, subscriptions, sub-users and guests will go.
- **The account is a project** (kind `account`), as the kiosk became one. Brand, graphics, brief,
  configuration and limits are set on it and **inherited downstream**.
- **The platform is a project too** (kind `platform`, one per installation). It holds many accounts;
  an account holds kiosks (collections of projects) and loose projects.
- Simplify. Specify first, analyse reuse thoroughly, build nothing yet.

## 1. The model: one tree, one link

```
platform            kind "platform"   one per installation; the superadmin edits it
└─ account          kind "account"    one per user (later: per organisation); slug = nickname
   ├─ kiosk         kind "kiosk"      a shelf of projects, with its own brief, brand, limits
   │  └─ project                      created in the kiosk
   ├─ guide project                   an ordinary project other projects follow
   │  └─ project
   └─ project                         a loose project
```

**One link: `parentProjectId`, "inherits from".** It exists today with exactly this meaning:
- a project created in a kiosk has the kiosk as parent;
- a kiosk's guide project is the kiosk's parent (KIOSK_MODE §12.4);
- a project that follows a guide has the guide as parent.

The change:
- A project with no parent inherits from its **account project**, and the account project inherits
  from the **platform project**. Today these two levels are special cases inside the resolvers.
- The rule "a guide has no guide of its own, one level" is replaced by a chain with a depth bound (6)
  and a cycle guard. The resolver walks up the parents until it reaches the platform.

**Inheritance, not containment.** What a kiosk *shows* stays its shelf (`kiosk.itemIds` or its shelf
source), not its children. The tree decides only what is inherited. This is why one link is enough:
a project can follow a guide and still sit on a kiosk's shelf.

**Today's resolution is already this chain, hardcoded.** `ResolveGuideContext` resolves kiosk →
kiosk's guide project → account → platform, and ResolveBrandContext does the same for brand assets
(platform → user → guide → project). The unification turns three special cases into one walk.

## 2. Two inheritance rules, nothing else

| What | Rule | Examples |
|---|---|---|
| Identity, style, content defaults | **The child overrides the parent**, field by field (what the child leaves empty, the parent fills) | brand assets, palette, fonts, logo, brief and guidelines (moodboard fields), tone, audience, language, SEO defaults (indexable, default image), form notification address |
| Limits, entitlements, permissions | **The child can only narrow** (the effective value is the minimum along the chain; a switch is on only if every level allows it) | spending caps, credit, monthly runs, max projects and sites, storage, kiosk guest caps, address tiers allowed (SITE_ADDRESS_TIERS), features unlocked by a plan |

- **Platform level:**
  - **Overrides:** what is today's platform brand (`/admin/brand`) and the platform style defaults.
  - **Narrowing:** the platform's ceilings (the default plan and installation caps).
- **Account level:** the plan and credit (SP3/SP4) are its narrowing values. The account's brand and
  card replace today's user-scope brand assets and the onboarding style profile.
- **Kiosk and project levels:** what they already have (kiosk caps, project brief and brand).

**One resolver per rule**, both walking the same chain:
- `resolveInherited(projectId)`: overrides;
- `resolveEffectiveLimits(projectId)`: narrowing.

Every flow reads them (PP-025: resolved once, given to every flow; no new prompt builder, PP-024). The
GUIDELINES and ASSETS prompt blocks keep their shape: only where their data comes from changes.

**Technical configuration is not inherited and does not move.** `PlatformConfig` keeps SMTP, models,
providers, publicSites, the e-mail cap and indexing. The platform project holds only what flows down
the tree.

## 3. What is not a project: the account's identity and money

The `User` record keeps what belongs to the person or the paying customer:
- e-mail, password, `tokenVersion` sessions, 2FA (SP2);
- roles, block status;
- payment method, wallet, subscription and invoices (SP4);
- members and their roles (§6).

The Account Hub shows these next to the account project's sections. The account project points to its
user (`ownerUserId`), and is created with the user, or lazily at first open for existing users, as
Arcade is today.

## 4. The Account Hub

**One component.** The Account Hub is `ProjectHub` with `sections`, exactly as `KioskHubDialog` builds
the Kiosk Hub: its own sections plus Project Hub sections on the account project's id. The same Hub
opens on the platform project (Platform Hub, superadmin) and, for the superadmin, on any account.

| Group | Section | Reuses | New |
|---|---|---|---|
| Spazio (the account project) | Info: name, nickname, address `nick.<d>`, cover | Hub Info | nickname field and availability check (the publish dialog's) |
| | Brief e stile: the account's card, inherited downstream | Hub Brief and style card | replaces `/onboarding?edit=1`, as STYLE_CARD plans |
| | Media e brand | Hub Media and `BrandAssetsManager` | replaces the dashboard's brand dialog (scope `user`) |
| | Pagina e SEO: the page at `nick.<d>/` | Hub SEO | the account project's site: a list of sites by default, or a page made with Andy |
| | Analytics: visits across all the account's sites | Hub Analytics | aggregation by account |
| | Costi: all projects, by month | HubCostsTab (made scope-aware) | replaces the dashboard's Consumi tab |
| Account (the user record) | Profilo: name, e-mail (change with verification) | SP1 e-mail flows | — |
| | Sicurezza: change password, active sessions ("log out everywhere"), 2FA | `PasswordChangeDialog` (today only when forced), `tokenVersion` | a voluntary entry point; 2FA in SP2 |
| | Preferenze: language, notifications | `UserPreferences` | language saved (today client-only) |
| | Piano e crediti | — | SP3 "Il tuo piano", SP4 wallet and top-ups |
| | Fatture e report | `MonthlyCostReports`, `CostReportPage` | invoices in SP4 |
| | Membri | — | later (§6) |
| | Chiavi API | — | USER_SETTINGS Part 1, shared token format |
| Superadmin only (on any account) | Ruoli, blocco, limiti, reset password, statistiche | the `admin/users` tabs and endpoints | `admin/users` becomes the list that opens this Hub |

**Entry points:**
- The account menu's items (Consumi, Identità del brand, Preferenze, the language toggle) become one
  "Account" item that opens the Hub on the right section, plus a quick language switch that saves.
- `/dashboard?tab=usage` redirects to the Hub's Costi.

## 5. Reuse map and cleanups (inventory 2026-12-09)

| Exists today | Becomes |
|---|---|
| `AccountMenu` items: Consumi, Brand, Preferenze, language | one "Account" entry and a saved language switch |
| Dashboard Consumi tab: `UsageDashboard` + `MonthlyCostReports` | Hub Costi + Fatture e report |
| `KpiStrip`, a second fetch of `/users/me/usage` | reads the same hook as Hub Costi |
| `CostDetailDrawer`, user branch unreachable | removed |
| `AiUsageSummaryPanel` / `UserAnalyticsPanel` vs `UsageDashboard`, the same use case drawn twice | one panel, used by the Hub and by the superadmin |
| Brand dialog on the dashboard, title in English, not i18n | Hub Media e brand |
| `/onboarding` questionnaire (`UserStyleProfile`) | Hub Brief e stile on the account project; the questionnaire is removed (STYLE_CARD §6.4) |
| `PasswordChangeDialog`, forced only | Sicurezza, always reachable |
| `UserPreferences.preferredLanguage`, unused; `User.llmPreferences` duplicating `UserPreferences` model fields | one preferences record |
| `admin/users/page.tsx`, one 855-line file | the list stays; the detail is the Account Hub with superadmin sections |
| `/admin/brand` | Platform Hub, Media e brand |
| `kiosk_editors`, retired (0 rows) | replaced by members (§6); the collection is dropped after the owner confirms the deletion |
| KIOSK_MODE.md:467 says the editor routes are served | corrected: they are retired (code and :401 agree) |

## 6. Members, guests, organisations (later, the model is ready)

1. **Members** are a role on a tree level, inherited downward: `owner`, `editor` (creates and edits,
   spends within the level's limits) and `viewer`.
   - Granted on the account, a role covers everything below it. Granted on a kiosk, it covers that
     kiosk only. This replaces the retired kiosk editors.
   - The spend goes to the level's owner, inside the narrowing limits, and the member may get a
     narrower cap of their own.
2. **Guests** stay as today: anonymous kiosk guests within the kiosk's caps. They are not accounts.
3. **Organisations** are an account project whose members include several users. Billing goes to the
   account; one organisation may own several nicknames later (SITE_ADDRESS_TIERS §4.6). This is the
   same shape as Grrag's organisations, shared with the sibling product.
4. **API keys** use the shared token format `<instancePrefix>_<type>_<base62>_<crc32>` (shared
   package with Grrag) and are scoped to a tree level.

## 7. Costs and limits along the tree

- **Costs:** the cost ledger rows carry `userId` and `projectId` (plus the kiosk id for runs started
  in a kiosk), and account totals exist (`/users/me/cost`). Aggregation by tree level is a group-by
  on the chain. Rows without a `projectId` count at the account level. This is the ROADMAP TODO
  "cost ledger completeness", a prerequisite.
- **Limits:** the spend check (today: kiosk caps, platform cost policy) becomes one
  `resolveEffectiveLimits` call before each run. The first level that would be exceeded is named in
  the refusal: "the kiosk's monthly cap" or "your credit". `User.limits` (today "not enforced") moves
  into the account project's narrowing values and becomes enforced by this same check (SP3).

## 8. Migration and risks

- **Accounts:** one account project per user, created on first need or by a migration script.
  Existing user-scope brand assets and the style profile move onto it.
- **Platform:** one platform project. The platform brand and style defaults move onto it, and
  `PlatformConfig` keeps the rest.
- **Existing parents:** unchanged. A kiosk keeps its guide as parent, and a project in a kiosk keeps
  the kiosk. A project without a parent implicitly inherits from its account, with no write needed.
- **Lists and guards:** the `account` and `platform` kinds are excluded where `kiosk` already is:
  dashboard lists, admin lists, the artifact guard `assertArtifactProject`, and counts toward
  `maxProjects`.
- **Risks:**
  - **Longer chains read more records:** the walk is cached per request, with depth bound 6.
  - **A wrong narrowing could block every run:** behind a flag, with an "effective limits" view in
    the superadmin.
  - **Permissions mistakes when members come:** only after §6 has its own review.
  - **Prompt drift:** the GUIDELINES and ASSETS blocks keep their shape; a characterization test
    compares prompts before and after for a project, a kiosk item and a guide follower.

## 9. Phases (proposal)

| Phase | Content | Estimate |
|---|---|---|
| AH0 | Cleanups that need no new model: voluntary password change, saved language, unreachable `CostDetailDrawer` branch removed, English brand dialog i18n, KIOSK_MODE contradiction fixed | 1 day |
| AH1 | Account project (kind, lazy creation, exclusions) + Account Hub shell with the reused sections (Info, Brief e stile, Media e brand, Costi, Fatture e report, Profilo, Sicurezza, Preferenze); the menu's single entry; the superadmin opens it on any account | 4–5 days |
| AH2 | One tree walk: `resolveInherited` / `resolveEffectiveLimits`; platform project; ResolveGuideContext and ResolveBrandContext on the walk; prompt characterization unchanged | 4–6 days |
| AH3 | Nickname in Info + registration field + superadmin controls (SITE_ADDRESS_TIERS) | with that spec |
| AH4 | Piano e crediti, wallet, subscriptions (SP3/SP4) as Hub sections | with SP3/SP4 |
| AH5 | Members and organisations (§6) | later |

**Order:** AH0 any time. AH1 before SP3, because the plan needs a home. AH2 before SP3's enforcement.

**Decided order (owner, 2026-12-10):** AH0 and AH1 are completed next, as a prerequisite for costing
and paid accounts (the wallet and the store connector of
[ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md](../architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md) C3 need
the Hub's "Piano e crediti" home). AH2 and the later phases keep the order above.

### 9.1 AH0 and AH1: acceptance (phase B3, 2026-12-11)

Risk tier **critical** (authorization of a new superadmin view, session revocation, a new project
kind). Observable acceptance, each pinned by a test:

- **AH0.** A signed-in user changes their password from the Hub without being forced, and every
  session ends; the language they pick is saved on the account and applied at the next sign-in on
  any browser; `CostDetailDrawer` has only its project branch; the brand dialog reads in English when
  the interface is English; KIOSK_MODE says the editor routes are retired, in one voice.
- **Account project.** `GET /v1/users/me/account` creates the caller's account project on first call
  and returns the same one afterwards, also under concurrent first calls (one record, a unique
  index). It never appears where projects are enumerated: project lists, the admin list and counts,
  Arcade shelves, kiosk shelves, guides, publication, export, the workspace, analytics totals. The
  account deletion removes it.
- **Account Hub.** The Project Hub dialog with the account's sections; every section is an existing
  component given props. The credits section appears only for a prepaid account. The menu has one
  "Account" entry; `/dashboard?tab=usage` opens the Hub's Costi.
- **Authorization.** Another user gets nothing of an account (the `/users/me` routes read only the
  caller); a superadmin opens any account through `/v1/admin/users/:userId/account`; an `admin`
  without `superadmin` gets 403 there, as on every `/admin` route.
- **No prompt change.** No prompt builder, layer or resolver is touched (PP-024..029); the account
  project carries no data any prompt reads.

### 9.2 AH0 and AH1 as built (2026-12-11)

**AH0.** None of the five items was already done.
- *Voluntary password change:* `PasswordChangeDialog` takes `voluntary={{ onCancel }}` (closable,
  its own title, "Annulla" instead of logout); the API already ended every session on a change.
- *Saved language:* `UserPreferences.preferredLanguage` is optional (no more "en" default written
  on first read); `lib/language.ts` is the one way to change the language (i18n + localStorage +
  `PUT /v1/users/me/preferences` when signed in) and applies the saved one after sign-in. Used by
  the account menu, the language switcher and the Hub's Preferenze.
- *`CostDetailDrawer`:* the user branch (unreachable) and `getUserCostSummary` removed; the
  `/v1/users/me/cost` endpoint is untouched.
- *Brand dialog:* in i18n (`accountHub.brand.*`), then replaced by the Hub's Media e brand.
- *KIOSK_MODE:* :401 and :467 now say the same thing (records kept, no route serves them).

**Account project.** A record in `projects` with `kind: "account"`, `ownerUserId`, `name`,
`createdAt` (DATA_MODEL.md). `MongoAccountProjectRepository` is the only reader and writer.
- *Lazy, idempotent, race-safe:* the first `GET /v1/users/me/account` creates it; a unique partial
  index `projects_account_owner_unique` (ownerUserId where kind is `account`, ensured at boot) makes
  concurrent first calls end with one record (insert, on duplicate key read the winner: the default
  kiosk's pattern). Default name: the person's name, else the e-mail's local part.
- *Excluded everywhere projects are enumerated:* every project read already filtered artifact
  projects (`projectKinds.ts`) except `findIdentityForUser` (kiosk-aware sandbox, guides, moodboard),
  which took any kind and mapped an unknown one to "artifact". It now reads artifact projects and
  kiosks only, so every project route answers 403 for the account project, it cannot be a guide nor
  sit on a shelf, it is not published, exported, counted in `/v1/admin/stats` nor in usage. Pinned by
  `accountHub.e2e.test.ts` (and the test fails without the filter). The account deletion removes it.
- *What it holds:* only its name in AH1. No prompt reads it; the Hub's Brief e stile and Media e
  brand still edit the account-level records they edited before (`UserStyleProfile`, brand assets
  scope `user`). Moving them onto the account project is AH2 (`resolveInherited`), not done.

**Routes.** `GET` / `PATCH /v1/users/me/account` (the caller only; PATCH takes `name`, `firstName`,
`lastName`, `.strict()`: never the e-mail or roles), `POST /v1/users/me/sessions/revoke` (bumps
`tokenVersion`, deletes the refresh sessions: "Esci da tutti i dispositivi"). Superadmin:
`GET /v1/admin/users/:userId/account`, `POST /v1/admin/users/:userId/sessions/revoke`, behind the
`/admin` router's `requireSuperAdmin` (an `admin` gets 403; a malformed or unknown id 404).

**The Hub.** `components/account/AccountHubDialog.tsx`: `ProjectHubDialog` with `sections`, as the
Kiosk Hub. Every section is an existing component given props (`accountSectionBody`):

| Section | Owner | Superadmin on any account |
|---|---|---|
| Info | space name (editable), address "not available yet" (AH3), since | read-only, roles and state, link to Utenti |
| Brief e stile | `HubBriefTab scope="account"`: the style profile's ten tag categories (the questionnaire's data) and a link to `/onboarding?edit=1` | — |
| Media e brand | `BrandAssetsManager scope="user"` | — |
| Costi | `UsageDashboard` | `UserAnalyticsPanel` |
| Fatture e report | `MonthlyCostReports` | — |
| Crediti di servizio | `ServiceCreditsCard`, only when `GET /v1/users/me/credits` says prepaid; no top-up | `UserCreditsPanel` (B1), always |
| Profilo | first and last name; e-mail read-only with its verified state | read-only |
| Sicurezza | change password (voluntary dialog), sign out of all devices | sign the account out of all devices |
| Preferenze | language (saved) | — |

The superadmin's view shows what the admin routes can read and act on; Brief, Media, Fatture and
Preferenze read `/users/me` and stay the owner's (a superadmin route for them is AH2 work).

**Entry points.** The account menu has one "Account" entry and the saved quick language switch;
Consumi, Identità del brand and Preferenze di stile are gone from it. The Hub opens on the dashboard
at `/dashboard?account=<section>[&user=<id>]` (`lib/account/accountHub.ts`); other pages' menus go
there. The dashboard's Consumi tab and brand dialog are removed; `?tab=usage` opens Costi; the KPI
strip opens Costi. Utenti's user panel has "Apri Account Hub".

**Found, fixed only for the account.** `HubBriefTab` looks the style-tag catalog up by "visual" while
`GET /v1/style-tags` keys it "TC-VISUAL", so the Project Hub has never offered a style tag. The account's
card reads the real keys (`catalogTags`). The Project Hub keeps its old behaviour (`hubCatalogTags`)
because offering project tags would widen what reaches generation and image prompts
(`styleContextBuilder`, `buildImagePromptContext`): **owner decision pending** (B3 review, 2026-12-11).
The five-tag cap per category now applies in both scopes, matching `UpdateProjectMoodboard`.

**Not done in AH1 (left as written above):** the e-mail change (SP1 has no user e-mail change: the
field is read-only with a hint), 2FA (SP2, no UI promise), the nickname (AH3), Pagina e SEO and
Analytics sections, one cost panel instead of `UsageDashboard` / `UserAnalyticsPanel` /
`AiUsageSummaryPanel`, the KPI strip's own fetch, `User.llmPreferences` folded into `UserPreferences`,
`/admin/brand` as Platform Hub, dropping `kiosk_editors`.

## 10. Owner decisions needed

**Taken 2026-12-10:** only the order of work (AH0 + AH1 next, §9).

**Taken by default for AH1 (2026-12-11), owner to confirm:**
- **Q3, not retired.** The onboarding questionnaire stays: the Hub's Brief e stile shows and edits
  the same `UserStyleProfile` and links to `/onboarding?edit=1`, which keeps working. Retiring it is
  a one-line removal once the owner confirms (the recommendation below is unchanged).
- **Q5, not replaced.** The `admin/users` detail panel stays as it is (with B1's Credits tab); it
  gains "Apri Account Hub", which opens the superadmin's view of that account.
- **Q1, Q2, Q4** are AH2/AH3 matters and stay open.

The five questions:

1. **Platform as a project** (inheritable data only, `PlatformConfig` stays for technical settings),
   or the platform level as a Hub over today's config with no project record? Recommended: a
   project, for one walk and one Hub.
2. **The page at `nick.<d>/`:** the account project's site, by default an automatic list of the
   account's public sites, editable with Andy like any site? Recommended: yes.
3. **Retire the onboarding questionnaire** in AH1 (its data moves into the account's card)?
   Recommended: yes, as STYLE_CARD already decided.
4. **Limits narrowing everywhere,** including a member's own cap below the level's? Recommended: yes.
5. **`admin/users` detail replaced by the Account Hub** with superadmin sections? Recommended: yes,
   so there is one place to maintain.
