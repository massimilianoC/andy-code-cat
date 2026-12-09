# Multi-Domain Publication

**Status:** Proposal (2026-12-09). Nothing in this document is built yet; §1 describes the code as it is.
**Supersedes:** [MULTIDOMAINS_IMPLEMENTATION_PLAN.md](MULTIDOMAINS_IMPLEMENTATION_PLAN.md) (April 2026).
**Owner's model:** 2026-12-09 (below). **Risk tier:** critical (publish/serving, host routing,
registration, outgoing e-mail; AGENTS.md "Proportional Spec-First Delivery").
**Related, and kept consistent with:** [SEO_PUBLISHED_SITES.md](SEO_PUBLISHED_SITES.md) (one indexed
address per site), [KIOSK_MODE.md](KIOSK_MODE.md) §13 (kiosk third-level address),
[PUBLISHED_SITE_ADDRESSES.md](../guides/PUBLISHED_SITE_ADDRESSES.md) (how addresses work today),
[MONTHLY_BILLING_SPEC.md](MONTHLY_BILLING_SPEC.md) (statements, e-mail on close),
[PROJECT_HUB_SPEC.md](PROJECT_HUB_SPEC.md) §6 (outgoing e-mail), [SUPER_ADMIN_SPEC.md](SUPER_ADMIN_SPEC.md),
[FIRST_INSTALL_SETUP_SPEC.md](FIRST_INSTALL_SETUP_SPEC.md) (public domain at install),
[ARTIFACT_LIFECYCLE_SPEC.md](ARTIFACT_LIFECYCLE_SPEC.md) AL-021–AL-024.

Placeholders: `<domain-a>` is today's publication domain, `<domain-b>` a second one,
`<app-origin>` today's single app origin, `app.<domain>` an app entry per domain. Real hostnames,
addresses and the hosting side's tooling are kept out of this repository.

## 0. The owner's model (2026-12-09)

1. **One installation, several publication domains.** A user who registers from domain A publishes on
   A; a user who registers from domain B publishes on B.
2. **The superadmin can move a user** to another domain from the user's settings, choosing:
   (a) only new sites go to the new domain; (b) everything moves, and the old addresses answer **301**
   to the new ones.
3. **Third level only:** `{label}.<domain>`, never `{label}.demo.<domain>`. Each site has exactly one
   indexed address (SEO decisions). Kiosks share the label namespace and follow their owner's domain.
4. **From the infrastructure team:** a sender per domain (`support@<domain>`) so that each domain keeps
   its own mail reputation; the app reachable at `app.<domain>` for each domain once port 443 is
   available (today the app has a single origin); SMTP secrets only in the server's mail env file,
   written by the operator.

**Division of work (unchanged):** the infrastructure team owns DNS, certificates, the edge proxy and
the redirects of the hosting-side short links. This repository owns the code, `platform_config`, the
stack's own nginx file and the published content. The app generates no proxy configuration and
manages no certificate.

---

## 1. What exists today, and what happens to the April plan

### 1.1 Verified in code (develop, 2026-12-09)

**One publication domain, one setting.** `PlatformConfig.publicSites`
(`apps/api/src/domain/entities/PlatformConfig.ts:299-312`, field at `:318`) holds `urlMode`,
`publicDomain`, `publicPort?`, `shortLinkLabels?`, `reservedLabels?`, `sitesOrigin`. Its contract is
`publicSitesConfigSchema` (`packages/contracts/src/admin.ts:70-117`; a bare domain,
`PUBLIC_SITES_DOMAIN_RE` at `:53`), saved by `PATCH /v1/admin/config`
(`adminRoutes.ts:254`, stored whole at `MongoPlatformConfigRepository.ts:187-188`) or by
`apps/api/src/scripts/set-public-sites.ts`.

**One resolver for addresses** — `apps/api/src/application/publish/publicSiteAddress.ts`:

| Function | Lines | Role today |
|---|---|---|
| `resolvePublicSitesConfig` | 17-29 | normalises the stored setting (absent → path mode, `:15`) |
| `resolvePublicSiteUrl` | 52-60 | the shown address: `https://{slug or publishId}.{publicDomain}[:{port}]`; a reserved slug falls back to the publishId label |
| `thirdLevelAddress` | 63-67 | adds the port except for `shortLinkLabels` |
| `resolveKioskPublicUrl`, `kioskHostRedirect` | 82-99 | a kiosk label's root → `{appOrigin}/k/{slug}` |
| `resolveBetaSiteUrl` | 112-115 | the path address on `sitesOrigin` as beta link |
| `subdomainSiteLabel` | 122-129 | host → label, only for `*.{publicDomain}` (one domain) |
| `appHostnames` | 139-148 | the app hosts = hostnames in `CORS_ORIGIN` |
| `decideSiteRequest` | 159-203 | site content never runs on an app host (302 or 404) |

Its callers: `publishRoutes.ts:89-90` (publish DTO), `projectRoutes.ts:144` (project list),
`adminRoutes.ts:615` (superadmin registry), `ReadPublicKiosk.ts:201`, `composeKiosk.ts:93`,
`composeBackgroundRunSteps.ts:77`. Nothing stores an absolute address: a deployment keeps
`url: /p/{publishId}` and `customSlug` (`apps/api/src/domain/entities/SiteDeployment.ts`).

**The host gate** — `apps/api/src/presentation/http/routes/publishRoutes.ts`:
`siteHostGate` (`:863-877`, mounted before every router at `app.ts:84`) lets a site host reach only
`SITE_HOST_PATHS` (`:850-861`); the label router (`:638-664`) serves the site at the root via
`siteForLabel` (`:844-848`, slug or publishId, **domain-agnostic**) or redirects a kiosk label;
`isSiteHost` (`:706`) binds form submits and data reads to the label's site; `divertFromAppOrigin`
(`:385-410`) keeps site content off app hosts. `publicSites()` reads the config per request (`:149`).

**One label namespace.** `isPublicSlugTaken` (`apps/api/src/infra/repositories/publicSlugNamespace.ts:31-37`)
checks sites (`site_deployments.customSlug`, deploying/live) and kiosks (`projects.kiosk.slug`)
together; the unique partial index `customSlug_unique_active`
(`MongoSiteDeploymentRepository.ts:206`) is the lock; slug copies live in `data/www/{slug}/`
(`PublishProject.ts:398-401`). The namespace is global: there is no domain in it.

**Publish.** `PublishProject.execute` (`PublishProject.ts:306`) checks the slug (`:329-334`),
republishes an existing active deployment **in place** (`:337-341`, same deployment record, same
publishId) or creates a new one (`:344`). `publish_history.action` is `"publish" | "republish"`
(`domain/entities/PublishHistory.ts:1`).

**Users.** `User` (`apps/api/src/domain/entities/User.ts:29-44`) has no domain field.
`RegisterUser` (`application/use-cases/RegisterUser.ts:13-47`) takes e-mail, password and names only;
`POST /v1/auth/register` (`authRoutes.ts:71-79`) checks `registrationOpen` and reads nothing of the
request's host or origin.

**The app's public origin is known in three different ways** (a finding of this analysis):

| Source | Read by | Notes |
|---|---|---|
| first `https://` entry of `CORS_ORIGIN` (`appHttpsOrigin`, `application/forms/defaultFormSettings.ts:34-36`) | kiosk redirect (`publishRoutes.ts:630`, `composeKiosk.ts:77`), platform privacy URL in default form settings (`composeDefaultFormSettings.ts:12`) | one origin only |
| `PUBLIC_API_BASE_URL` (`config.ts:21`, default `http://localhost:{API_PORT}` at `:213`) | links in e-mails (`composeEmail.ts:15` → `ProjectDataNotifier.ts:65`, `CloseCostStatements.ts:113`), media URLs written into artifact HTML (`ResolveAndPersistHtmlImages.ts:36`, `RegenerateStockProjectImage.ts:32`) | an **API** base used as the **app** base for links. `install.sh` writes it since 2026-12-09 (`http://localhost` local, `https://api.<domain>` domain mode); before, a fresh install linked e-mails to `http://localhost:4000`. In domain mode app-page links still land on the API host until §3.7 |
| `NEXT_PUBLIC_API_URL` (build time; read only in `apps/web/lib/api/apiBase.ts`) | every browser call to the API | an absolute value bakes one API origin into the bundle. Since 2026-12-09 `same-origin` (the Dockerfile and deploy-compose default) makes the browser call its own origin, which is §3.8 for hosts that route `/v1` and `/p/`; `install.sh` domain mode still writes `https://api.<domain>` |

`CORS_ORIGIN` (`config.ts:88`, `app.ts:54-73`) is also the list of app hosts for the
site/app separation (`appHostnames`) and for `frame-ancestors` of published pages
(`application/publish/publishedFraming.ts:11-29`).

**Host trust.** `app.set("trust proxy", TRUST_PROXY_HOPS)` (`app.ts:50`): Express 4 then reads
`req.hostname` from the first `X-Forwarded-Host` value when the peer is trusted. The web middleware
sets `x-forwarded-host` for site paths it forwards (`apps/web/middleware.ts:18`).

**E-mail.** One SMTP transport from env (`config.ts:146-165`: `MAIL_TRANSPORT`, `SMTP_HOST`, `SMTP_PORT`,
`SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_REPLY_TO`), loaded from the
server's mail env file by the api and the worker; nodemailer in
`apps/api/src/infra/email/SmtpEmailSender.ts:21-42`; display name forced by `senderWithName`
(`infra/email/senderAddress.ts:2-6`); one drainer and one queue (`composition/composeEmail.ts:11-33`)
over `email_outbox`. Types: `form_owner_notice`, `cost_statement_closed`
(`domain/email/Email.ts:28`). No account e-mail (verification, password reset) exists yet.

**QR codes** are drawn in the browser from the `publicUrl` the API returns
(`apps/web/components/shell/QrCodeMenu.tsx`), so they follow the resolver.

**Audit.** `admin_audit_logs` exists (`domain/entities/AdminAuditLog.ts`), with one action today
(`admin_viewed_project_snapshot`, `:11`).

**The stack's nginx (private deploy file, not in this repository)** accepts site hosts with one
`server_name` regex of the shape `~^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:demo\.)?<domain-a>$`
and forwards them, `Host` unchanged, to the API with an allow-list of paths mirroring
`SITE_HOST_PATHS`; the app has its own server block (web, `/v1`, `/p/`) on a single host.

### 1.2 The April plan: kept, dropped, changed

| April plan item | Fate | Why |
|---|---|---|
| Existing domain becomes the default, zero data migration | **Kept** | §2.4 |
| `registrationDomainId` + assigned domain on the user, "missing = default" | **Changed** | Same two fields; "missing" resolves to the *first* domain, not to whatever is default later (§2.2) |
| `domainId` + stored `publishUrl` on the deployment | **Changed** | The domain is recorded; the URL is **not** stored (the resolver computes it, as today) |
| `domains` collection with nginx and SSL metadata, counters | **Changed** | A short list inside `platform_config.publicSites`; no proxy or certificate data; counts are queries (§2.1) |
| Nunjucks vhost generation, `nginx -s reload` via Docker socket | **Dropped** | The infrastructure team owns the edge proxy; the stack's nginx is a static file edited by the operator |
| `SslRenewalWorker`, certbot, DNS-provider keys | **Dropped** | Certificates are the infrastructure team's |
| `app.` and `api.` subdomains per domain as app features | **Dropped** | Routing is infrastructure; the app only knows each domain's `appOrigin` as a parameter (§3.8) |
| Domain suspension answering 503 | **Changed** | `active: false` stops new registrations and new publications on it; serving of existing sites is unchanged until they are moved (§2.1) |
| `AssignUserToDomain` with `migratePublishedUrls` | **Changed** | Two explicit modes (§3.5) plus the 301 at serving time |
| Hard-coded absolute URLs only logged | **Kept, extended** | Counted and shown before a move; fixed by republishing (§5.4) |
| Admin domains CRUD API + tab | **Changed** | Read-mostly list in /admin/config; edits through the existing config save (§4) |

The ROADMAP R3 items "nginx dynamic vhost generation" and "SSL automation" are dropped with it.

---

## 2. Data model (minimal, backward compatible)

### 2.1 Domains: a list inside `platform_config.publicSites`

```ts
interface PublicationDomain {
    id: string;              // immutable, [a-z][a-z0-9-]{1,23}; the legacy domain is "primary"
    apex: string;            // bare domain, PUBLIC_SITES_DOMAIN_RE; unique in the list
    publicPort?: number;     // as today, per domain (absent = 443)
    sitesOrigin: string;     // beta / path origin for this domain ("" = none), as today
    appOrigin: string;       // https origin of the app for this domain's users; must be in CORS_ORIGIN
    reservedLabels?: string[];
    shortLinkLabels?: string[];
    mail: {
        smtpKey: string;     // which env key set sends for this domain ("" = the unsuffixed SMTP_* keys)
        fromName: string;    // display name of account e-mails, e.g. "Andy Code Cat"
        replyTo?: string;    // non-secret
    };
    active: boolean;         // false: no new registration or first publication lands here
    default: boolean;        // exactly one: where a registration without a derivable domain lands
    label?: string;          // display name in the admin (an edition name later, M4)
}

interface PublicSitesConfig {
    urlMode: "path" | "subdomain";
    domains: PublicationDomain[];   // path mode: exactly one
}
```

**Why a list in the singleton and not a collection:** two or three entries, read together on every
site request (the gate already loads `publicSites` per request), edited rarely and as a whole, backed
up and restored with one document (the transition plan asks for a copy of `platform_config` before
each switch). A collection adds a second authority and a join for no gain. Counts (users, live sites
per domain) are `countDocuments` on indexed fields when the admin list is opened.

**Legacy shape, read once.** `resolvePublicSitesConfig` remains the only reader. A stored document
with the flat fields (`publicDomain`, `publicPort`, `shortLinkLabels`, `reservedLabels`,
`sitesOrigin`) and no `domains` is read as one domain `{ id: "primary", default: true, active: true,
appOrigin: <first https CORS_ORIGIN entry>, mail: { smtpKey: "", fromName: SMTP_FROM_NAME } }`. Every
writer writes the list; the first save removes the flat fields. Nothing else reads the flat fields,
so there is one in-memory shape and no second path.

**Contract rules** (`publicSitesConfigSchema`): unique `id` and `apex`; exactly one `default`, which
must be `active`; `appOrigin` must be an https origin listed in `CORS_ORIGIN` (refused with
`APP_ORIGIN_NOT_ALLOWED` — `CORS_ORIGIN` stays the operator-owned authority on which hosts are app
hosts); when `appOrigin`'s host is under the domain's apex, its first label must be in that domain's
`reservedLabels`; no apex may be a suffix of another (`<x>.<domain-a>` and `<domain-a>` together would
make a host ambiguous); `id` is immutable and a domain still referenced by a user or a deployment
cannot be removed (`PUBLICATION_DOMAIN_IN_USE`). Path mode accepts one domain only.

### 2.2 User

Two optional fields on `users`:

- `registrationDomainId?: string` — where the account was created; written once, never changed.
- `publicationDomainId?: string` — where the user's **new** sites go; changed only by the superadmin.

**Missing = `"primary"`**, the legacy domain, not "the current default". Every account created before
this ships therefore stays where its sites are when the default later changes; the default only
decides where *new* registrations land. Index `{ publicationDomainId: 1 }` for the admin counts.

### 2.3 Deployment

One optional field on `site_deployments`: `publicationDomainId?: string`, written when the
deployment is **created** (first publication, or publication after an unpublish) from the owner's
`publicationDomainId`, and changed only by a move in mode (b) (§3.5). Missing = `"primary"`. A
republish keeps it (it is the same deployment record, `PublishProject.ts:337-341`), so a site's
address never changes because its owner was moved in mode (a). The address itself stays computed by
the resolver, never stored.

Kiosks get no field: a kiosk follows its owner's `publicationDomainId` (owner's model, point 3).
Kiosk items are published as the owner, so they take the owner's domain like any site.

### 2.4 Label namespace: global across domains

The namespace stays global — one `{label}` names at most one site or kiosk on all domains together.

- **Moves never collide.** Mode (b) keeps every label; with per-domain namespaces a label free on A
  may be taken on B, and the move would have to fail or rename (breaking printed QR codes).
- **The storage key is global.** Slug copies live in `data/www/{slug}/`, the unique index is on
  `customSlug`, and `/{slug}/` path addresses on the app and beta hosts carry no domain. A per-domain
  namespace needs domain-qualified directories and indexes, i.e. a data migration.
- **Kiosks already share it** (`publicSlugNamespace.ts`), and `siteForLabel` is domain-agnostic.
- **The cost:** a name used on A cannot be used on B. At today's scale this is accepted; decision 6
  keeps the question open for the editions (M4).

**Reserved labels:** each domain keeps its own list (the hosting side reserves names per zone).
The resolver and the slug check apply the **union** of all domains' lists, so a site's label never
depends on its domain and a move cannot change it (decision 5).

---

## 3. Flows

### 3.1 Registration — which domain

1. **When `app.<domain>` exists for each domain:** the domain is the one whose `appOrigin` equals the
   request's app origin — the `Origin` header for a cross-origin call, otherwise the `Host` (after
   §6.1). The value is a request, not an authority (AGENTS.md, Rule Zero's second corollary): it is
   resolved against the domain list, and an origin that matches no **active** domain is refused with
   `PUBLICATION_DOMAIN_UNKNOWN` (no silent fallback to the default). Both fields are written to that
   domain.
2. **Until then (one app origin for all):** every registration lands on the `default` domain; the
   superadmin moves the account (§3.5, mode (a) — nothing published yet, so nothing to redirect).
3. **A signup parameter** (`?domain=b` on `/register`) was evaluated and is **not recommended**
   (decision 3): it is a value chosen by the client, so it is only acceptable if every active domain
   is open to anyone — then it adds nothing over visiting `app.<domain-b>` — and once domains differ in
   price or openness (M4) it is a bypass. It would also be a second derivation path that has to be
   removed when `app.<domain>` arrives (Rule Zero 4).

`registrationOpen` stays installation-wide until M4 (per-domain openness belongs to the editions).

### 3.2 Publish

`PublishProject.execute` creates a new deployment with `publicationDomainId` = the owner's resolved
`publicationDomainId`; it refuses with `PUBLICATION_DOMAIN_INACTIVE` when that domain is not active
(the superadmin moves the user first). The slug check stays global (§2.4). A republish does not touch
the field. `publicUrl`/`betaUrl` come from the resolver with the deployment's domain.

### 3.3 Serving and the host gate

`subdomainSiteLabel(host, config)` becomes `siteHostOf(host, config) → { label, domainId } | null`,
matching the host against **every** domain's apex (active or not: a deactivated domain still serves
the sites that live on it). App hosts are never site hosts (unchanged). Then, for a site label:

| Request | Answer |
|---|---|
| label of a site whose domain is this host's domain | served as today (gate allow-list unchanged) |
| `GET`/`HEAD` page or file (`/`, `/{file}`, `/data/{file}`) of a site whose domain is **another** one | **301** to `https://{label}.{its apex}[:{its port}]{original path and query}` |
| `/p/{id}/_pf/…` (form submit, events, data, legal) on any domain where the label is the site's | accepted as today: the binding is label → site, and a POST cannot follow a 301 |
| kiosk label (no site holds it) | `302` to `{owner's domain appOrigin}/k/{slug}`, as today (KIOSK_MODE §13), on any domain |
| unknown label | 404 |

The 301 is computed **only** from the deployment record and the domain list — never from the `Host`
or any header (§6.2). It carries `Cache-Control: public, max-age=3600` so that a move back is honoured
within an hour (decision 8). It covers moved sites (mode (b)) and any other domain the label is
requested on (decision 2), so no history of former domains is stored.

The nginx `server_name` regex lists every apex (third level only):
`~^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:<domain-a>|<domain-b>)$`. The `(?:demo\.)?` fourth level
is dropped when the infrastructure team confirms it has no traffic (owner, 2026-12-07).

### 3.4 Canonical and noindex: one resolver shared with SEO

`resolvePublicSiteUrl` stays the one function; with domains it reads the deployment's
`publicationDomainId`. The SEO work ([SEO_PUBLISHED_SITES.md](SEO_PUBLISHED_SITES.md) decision 2) uses
the same function for the canonical (HTML and `Link` header), so "the one indexed address" is, by
construction, `{label}.<the site's own domain>`. Every other address — `/p/{id}/`, `/{slug}/`, the beta
host — keeps the SEO rule (noindex + canonical, no redirect). The domain move is the one place a 301 is
used, because it is the owner's explicit choice for legacy addresses (§0 point 2) and it is what
carries a site's ranking to its new address. When a site moves, the canonical written into its HTML
at publish is stale until it is re-rendered: the move triggers SEO's `rerenderDeployment` (SEO phase 2)
for each moved deployment; until that exists, the `Link` header (computed at serving) is already right
and the HTML canonical is corrected at the next republish.

### 3.5 Moving a user: the two modes

One use case, `MoveUserPublicationDomain { userId, targetDomainId, mode: "new-sites-only" | "everything" }`,
superadmin only:

1. Resolve the target against the domain list; it must be active (`PUBLICATION_DOMAIN_INACTIVE`).
   Same domain → no-op.
2. Set `users.publicationDomainId` (first, so a publication racing the move lands on the target).
3. **Mode (a) `new-sites-only`:** done. Existing sites keep their domain and address; the user's
   kiosks follow the owner at once (their labels only redirect to the app, on any domain).
4. **Mode (b) `everything`:** set `publicationDomainId` on every deploying or live deployment of the
   user; write one `publish_history` entry per deployment with a new action `domain_moved`
   (from/to domain, actor; AL-024: the resulting URL changes, so it is recorded like a publication
   event); queue SEO re-render (§3.4). The old addresses answer 301 from that moment (§3.3).
5. Write one `admin_audit_logs` entry, action `admin_moved_user_domain`, metadata
   `{ fromDomainId, toDomainId, mode, deploymentIds }`.

The operation is idempotent (re-running with the same target changes nothing) and reversible (move
back; cached 301s expire within the hour). Files are not touched: `data/www/` is domain-agnostic.

### 3.6 E-mail: a sender per domain

- **Env keys per sender.** `smtpKey: ""` uses today's `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`,
  `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (zero change for the existing installation). `smtpKey: "B"`
  uses `SMTP_B_HOST`, `SMTP_B_PORT`, `SMTP_B_SECURE`, `SMTP_B_USER`, `SMTP_B_PASS`, `SMTP_B_FROM`. All
  of them stay in the server's mail env file, written by the operator. `SMTP_*_FROM` stays in env next
  to the credentials because providers refuse a `From` other than the authenticated mailbox; the
  database holds only the key name, the display name and the reply-to.
- **The outbox records the sender.** `email_outbox` items get `senderDomainId` at enqueue (missing =
  `"primary"`); the drainer holds one `SmtpEmailSender` per configured key and sends each item with
  its domain's sender. A domain whose key set is incomplete fails its items with
  `MAIL_DOMAIN_NOT_CONFIGURED` (visible in the e-mail log) and is shown as "posta non configurata"
  ("mail not configured") in the admin list. **Never** sent through another domain's sender: that
  would defeat the reputation isolation and be a silent fallback.
- **Which domain sends what:** account e-mails and cost statements (`cost_statement_closed`) → the
  recipient's `publicationDomainId`; form notifications (`form_owner_notice`) → the **site's**
  deployment domain, because they are triggered by the site's visitors, the abuse vector the
  isolation exists for (decision 10). The form-specific sender rules of the hosting brief (site name
  as display name, the visitor as Reply-To when valid, "notification only" by default, per-site and
  per-IP limits) belong to the form e-mail work in PROJECT_HUB_SPEC §6 and apply per domain unchanged.

### 3.7 Links in e-mails and QR codes

- E-mail links into the app (workspace, report page) use the recipient's domain `appOrigin` — not
  `PUBLIC_API_BASE_URL`, which is an API base. This also fixes the `localhost` links of a fresh domain
  install (§1.1). `PUBLIC_API_BASE_URL` keeps its other role (media URLs in artifact HTML) unchanged.
- Site links in e-mails come from `resolvePublicSiteUrl`, like every other shown address.
- QR codes need nothing: the browser draws them from `publicUrl`. A QR printed before a mode (b) move
  keeps working through the 301.

### 3.8 The app origin as a parameter per domain

`appOrigin` per domain replaces the three ways of knowing the app's origin (§1.1) for everything that
**builds a link for a user**: kiosk redirect (owner's domain), platform privacy URL in default form
settings (owner's domain), e-mail links (recipient's domain). `CORS_ORIGIN` remains the list of app
hosts the API trusts (site/app separation, `frame-ancestors`, CORS) and must contain every
`appOrigin` (§2.1).

The browser's API base: with several app hosts, one `NEXT_PUBLIC_API_URL` baked into the bundle sends
every host's calls to one origin. Each app host must call the API on **its own origin** (the layout the
current deployment already uses: `/v1` and `/p/` proxied on the app host). The web resolves the API
base from `window.location.origin` (built: `NEXT_PUBLIC_API_URL=same-origin`, `apps/web/lib/api/apiBase.ts`); `install.sh`'s split
`app.`/`api.` layout gains `/v1` and `/p/` on the app host (decision 9). Until a second app host
exists this changes nothing observable.

---

## 4. Superadmin UI

Built from the existing admin components (`components/admin/AdminUi.tsx`, `components/ui/dialog.tsx`),
in the admin's Italian copy; no new page.

**/admin/config → Siti pubblicati ("Published sites") becomes a domain list, read-mostly.** One row per
domain: apex, port, app origin, sites origin, mail ("configurata"/"non configurata", from the
presence of the env keys — never a value), active, default, users and live sites (counts). Edit opens
the same fields as today's form for that row; "Rendi predefinito" ("make default") and "Disattiva"
("deactivate") ask for confirmation by typing the apex, and say what changes ("new registrations
land here" / "no new registration or first publication here; existing sites keep answering"). Adding
a domain is the same form, empty. The script `set-public-sites.js` gains `--domain <id>` for the
shell path the hosting runbook uses.

**/admin/users → user sidebar, tab "Identità" ("identity"): section "Dominio di pubblicazione"
("publication domain").** Shows the registration domain (read-only) and the current publication
domain; "Sposta" ("move") opens a dialog with the target domain and two choices:

- "Solo i nuovi siti" ("only new sites") — mode (a);
- "Tutto, con redirect 301 dai vecchi indirizzi" ("everything, with a 301 from the old addresses") — mode (b).

Before confirming, the dialog lists what changes: the user's live sites with old → new address
(mode (b)), the kiosks whose address follows, and, per site, the count of absolute URLs to the old
domain found in its published files (§5.4). The result shows the audit entry. Every change is in
`admin_audit_logs` and, for mode (b), in each site's publication history.

---

## 5. Migration and transition

### 5.1 Today's domain becomes the default, with zero data migration

The stored flat `publicSites` is read as domain `"primary"`, default, active (§2.1). Users and
deployments without the new fields resolve to `"primary"`. The mail sender `smtpKey: ""` is today's env.
Nothing is rewritten; every address stays identical (tested by the existing resolver and route tests
running unchanged against the legacy document).

### 5.2 Dual-domain acceptance (activity 1 of the hosting brief)

1. Add `<domain-b>` as a second, active, non-default domain (its `appOrigin` = `<app-origin>` until
   `app.<domain-b>` exists; `reservedLabels` as agreed with the infrastructure team, `demo` included).
2. The operator extends the stack nginx `server_name` regex to both apexes (§3.3).
3. The gate accepts both. No site lives on `<domain-b>` yet, so `{label}.<domain-b>` answers 301 to
   `{label}.<domain-a>` (§3.3): the whole chain (DNS, tunnel or 443, edge proxy, stack nginx, API) is
   verified with real labels and no behaviour change on `<domain-a>`.
4. Serving on `<domain-b>` is tested by moving a test account (mode (b)) with three or four test sites.

### 5.3 The switch of the default, and today's sites

- **Switch of the default:** set `<domain-b>` default when it has its own `appOrigin` and a configured
  sender. Effect: only new registrations without a derivable domain land there. Existing accounts
  (missing field = `"primary"`) and their sites do not move.
- **Whole-installation move (the hosting brief's phase 2):** if the owner wants every existing account
  on `<domain-b>`, a script runs §3.5 mode (b) for all accounts on `"primary"` (`--dry-run` lists what
  would move). This replaces "change `publicDomain`": with two editions, `<domain-a>` stays a live
  publication domain, so the **edge-level blanket 301 `*.<domain-a>` → `*.<domain-b>` must not be
  installed** — it would redirect `<domain-a>`'s own sites. The app's per-site 301 does the same job
  for moved sites only. The hosting-side short links that never reach this server keep pointing at the
  `<domain-a>` address; the app redirects them if their site moved (decision 1).
- `shortLinkLabels` are per domain; `<domain-b>` needs none (every name reaches the server).

### 5.4 Sites with absolute old-domain URLs in their files

The hosting brief counts 12 live sites whose published files contain `https://…<domain-a>…`
addresses (links to themselves or to other sites, some with the old port). They keep working: the
old addresses either still serve or answer 301. To clean them:

1. A read-only scan script lists, per live deployment, the absolute URLs to any configured apex in
   the **published version** (`snapshotId`) and in `data/www/{publishId}/`; the same count feeds the
   move dialog (§4).
2. The fix is a **new version** through the normal editing path, then a republish: what is live stays
   exactly the recorded version (AL-021, AL-024). Rewriting deployed files in place, as the brief
   suggests as an alternative, would make the live files differ from their recorded version and is
   not recommended (decision 7).

---

## 6. Security

### 6.1 Host header trust

- The domain of a request is only ever **one of the configured apexes**: `siteHostOf` matches
  against the list; an unknown host is never a site host and never selects a domain.
- With `trust proxy` on, Express takes the first `X-Forwarded-Host`. Every server block of the stack
  nginx must **overwrite** `X-Forwarded-Host` with `$host` (or clear it) so a client cannot choose
  it; the web middleware keeps setting it for the paths it forwards. Test: a request to an app host
  with `X-Forwarded-Host: {label}.<domain-a>` is not treated as a site host.
- Registration reads `Origin`/`Host` only to choose among configured app origins (§3.1); a forged
  value can at most choose another open domain, which visiting that domain's app also does.

### 6.2 No open redirect on the 301

The `Location` is `https://` + a validated label + `.` + an apex from the list + an optional
configured port + the request's original path, which must start with a single `/` (Express
`originalUrl`; CR/LF are refused upstream). No part of the target authority comes from the request.
The kiosk redirect keeps its rule: root only, no path or query carried (`kioskHostRedirect`).

### 6.3 Reserved labels

The union of all domains' `reservedLabels` is applied by the resolver and the slug check, and each
domain's `app` label (when its `appOrigin` is `app.<apex>`) must be reserved (§2.1). App hosts are
excluded from site-host matching before any label is read (unchanged).

### 6.4 Cookies and sessions

Sessions live in `localStorage` (`apps/web/lib/token-store.ts`), which is per origin: a login on
`app.<domain-a>` is not a login on `app.<domain-b>`. Sites on `{label}.<domain>` share the registrable
domain with `app.<domain>` (same-site, not same-origin): a site can set a cookie for `.<domain>`. The
app therefore must not authenticate with cookies scoped to the apex; any future cookie is host-only
(`__Host-` prefix). The Public Suffix List entry the infrastructure team prepares for each apex
isolates sites from each other and from the app at the browser level. Logging in on another
domain's app host is allowed (one installation, one account); decision 4 covers what the UI does.

### 6.5 CORS per app origin

`CORS_ORIGIN` lists every `appOrigin`; with the API same-origin on each app host (§3.8) CORS is
needed only for the remaining cross-origin callers. `frame-ancestors` of published pages already
lists every entry, so a kiosk on any app host can frame its items.

### 6.6 E-mail reputation isolation

One sender per domain, with its own SPF/DKIM/DMARC (infrastructure team); items never cross senders
(§3.6); form notifications go out under the site's domain, so abuse on one edition's sites cannot
block the other's account mail. The per-project owner-notice limit (`MAIL_OWNER_NOTICES_PER_PROJECT_HOUR`)
applies unchanged.

---

## 7. Phases

| Phase | Content | Size | Depends on |
|---|---|---|---|
| **M1** — dual-domain acceptance | `domains` list in `publicSites` with legacy read (§2.1, §5.1); `siteHostOf` over all apexes; 301 from a non-home domain to the site's domain (home = `"primary"` for all); `appOrigin` per domain replacing `appHttpsOrigin` and `PUBLIC_API_BASE_URL` for links (§3.8); SMTP key sets from env, `senderDomainId` on the outbox, one sender per key (§3.6); read-mostly domain list in /admin/config; `X-Forwarded-Host` overwrite in the stack nginx; tests for both domains, the 301 target, forged hosts | 3–4 d | Routing of `*.<domain-b>` to the stack (tunnel or port 443) for the end-to-end check only; code ships before |
| **M2** — per-user domain | `registrationDomainId`/`publicationDomainId` on users; registration derivation (§3.1; default + superadmin assignment while there is one app origin); `publicationDomainId` on new deployments; resolver, gate and 301 use the deployment's domain; kiosk redirect and form privacy URL use the owner's domain; e-mail sender and links by recipient or site domain; web API base from the page origin (§3.8) | 3–4 d | `app.<domain-b>` (port 443 or tunnel) for derivation from the host; without it, assignment by the superadmin |
| **M3** — moves | `MoveUserPublicationDomain` (two modes), `publish_history` action `domain_moved`, audit action, user sidebar section and dialog, absolute-URL scan (§5.4), whole-installation script with `--dry-run` | 3 d | SEO phase 2 (`rerenderDeployment`) for the HTML canonical of moved sites; without it, `Link` header only until republish |
| **M4** — editions (later) | Per-domain registration openness, default limits and plan, price list; statements and reports branded per domain; payment webhook per edition (infrastructure §9 of the hosting brief) | to size | MONTHLY_BILLING B2–B3, owner's pricing |

The 301 lands in M1, not M3: it is the serving rule from the moment two domains are accepted (it is
what makes `{label}.<domain-b>` safe to route before anything lives there). M3 only adds the ways a
site's domain changes.

**Observable acceptance (per phase, on a test stack):**

- M1: `curl -sI https://{label}.<domain-a>/` → 200 as before; `curl -sI https://{label}.<domain-b>/x.css?v=1`
  → 301, `Location: https://{label}.<domain-a>/x.css?v=1`; `curl -sI https://{label}.<domain-b>/v1/health`
  → 404; a request to `<app-origin>` with a forged `X-Forwarded-Host` is not served as a site; an e-mail
  link points to the domain's `appOrigin`; with `SMTP_B_*` missing, a `<domain-b>` item fails with
  `MAIL_DOMAIN_NOT_CONFIGURED` and nothing is sent.
- M2: a user assigned to `<domain-b>` publishes; `publicUrl` is `https://{label}.<domain-b>`; the
  same label on `<domain-a>` answers 301; their kiosk label redirects to `<domain-b>`'s `appOrigin`.
- M3: mode (a) leaves every existing address unchanged and puts the next new site on the target;
  mode (b) turns every old address into a 301 to the new one, writes one history entry per site and
  one audit entry; moving back restores the addresses.

---

## 8. Owner decisions still open

1. **Today's accounts and their ~45 live sites:** stay on `<domain-a>` and move per account
   (recommended: zero change, `<domain-a>` stays a live edition, first adopters moved with mode (b) one
   by one), or all move to `<domain-b>` with the script (the hosting brief's phase 2)? In both cases
   the edge-level blanket 301 of the old domain is dropped in favour of the app's per-site 301.
2. **A label requested on a domain that is not its site's:** 301 to the site's address (recommended:
   no history to keep, QR codes always land, no duplicate content), 404, or 301 only from domains the
   site was moved from (needs a stored history)?
3. **Registration before `app.<domain-b>` exists:** default domain + superadmin assignment
   (recommended), or a signup parameter (client-chosen; see §3.1)?
4. **Login on another domain's app host:** allowed, with a notice and a link to the account's own app
   origin (recommended), silently allowed, or refused?
5. **A slug equal to a reserved label of any domain:** refused by the slug check as `reserved`
   (recommended: the user picks another name and sees it), or today's silent fallback to the
   publishId label?
6. **Label namespace:** global across domains (recommended, §2.4), or per domain (allows the same
   name on two editions; needs domain-qualified storage and makes moves fallible)?
7. **The 12 sites with absolute old-domain URLs:** fixed by a new version and a republish
   (recommended), or by a script rewriting the deployed files with a backup (faster, but the live
   files then differ from the recorded version)?
8. **Caching of the 301:** `max-age=3600` (recommended), longer (fewer hits, slower move-back), or a
   302 for domains the site never lived on?
9. **API base in the browser:** each app host calls the API on its own origin and `install.sh`'s split
   layout proxies `/v1` on the app host (recommended), or a runtime map app origin → API origin?
10. **Sender of form notifications:** the site's domain (recommended, isolates abuse), or the owner's
    current domain?
11. **The April plan file:** it is marked superseded and kept for now, as requested; AGENTS.md
    ("Documentation Rules") says a superseded document is removed and its mentions become
    "(retired)". Recommended: remove it when this proposal is approved.
