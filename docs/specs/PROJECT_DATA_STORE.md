# Project Data Store — one data layer for N services per project

**Status:** accepted direction (owner, 2026-11-30); D0, D1, D2, D3a (records, owner side) and D3b (records read by published sites) implemented, D4 next. Decisions in §10;
the hosting of public addresses (§10.1) waits for the infrastructure plan.
**Owning architecture:** [PLATFORM_CAPABILITY_RUNTIME.md](../architecture/PLATFORM_CAPABILITY_RUNTIME.md)
(phases C4 "Structured Collections" and C5 "Broader app capabilities"). This document details those
two phases; where it and that document disagree, that document wins until this one is accepted.
**Builds on:** [FORMS_CAPTURE.md](FORMS_CAPTURE.md), [ARCADE_SDK.md](ARCADE_SDK.md),
[PROJECT_DATA_PANEL.md](PROJECT_DATA_PANEL.md),
[analysis of 2026-11-27](../archive/research/PLATFORM_DATA_SDK_ANALYSIS_2026-11-27.md).

## 1. Why

Today a project can store two kinds of records: form submissions (`form_submissions`) and arcade
scores (`leaderboard_scores`). Each one has its own repository, its own runtime and its own public
path. The services we want next need more than that, and several at once in the same project:

| Service | What it has to store | Who writes | Who reads |
|---|---|---|---|
| Multi-page site with editable content ("WordPress-like") | pages, posts, events, products: typed records with a draft/published state | owner | anyone, only what is published |
| Several forms on one site | one inbox per form | anonymous visitors (append) | owner |
| Arcade: leaderboards | scores | the player, through the shell | everyone on the shelf |
| Arcade: saves, progress, achievements | one state per player and slot | the player | that player only |
| Mini management apps / multi-user PWA | tables of records (customers, bookings, tasks), roles | members of the project | members, by role |
| Future micro-apps | some combination of the above | | |

Building each service with its own collection, routes and runtime would repeat the same scope,
quota, retention, export and deletion code every time, and every repetition is a place where an
isolation check can be forgotten. Instead, the platform provides a small number of storage
building blocks with one scope, one policy model and one contract test. A new service then mostly
declares what it needs.

## 2. Decisions

1. **Shared collections, scoped documents. No database or collection per project.** Confirmed by
   the 2026-11-27 analysis (§3) and PLATFORM_CAPABILITY_RUNTIME.md. "A database per project" is
   implemented logically: every document carries `{ ownerUserId, projectId, collectionId }` and
   every query is built from that full scope. A dedicated database stays an optional enterprise
   tier behind the same ports.
2. **Three storage building blocks, not a generic database:**
   - **records**: typed collections with a schema (content, catalogue, management tables);
   - **state** (key/value): one small JSON document per *subject* and key (saves, progress,
     preferences);
   - **append-only inboxes**: the existing forms and leaderboards, which stay specialised.
3. **The model declares, the platform decides.** The LLM proposes collections and fields in the
   `serviceManifest`; the server validates them against the contract, binds them to the project at
   publish time and applies platform policy. The model never picks collection names, filters,
   access rules, quotas or retention.
4. **Access is a closed list of policies, never a query language.** See §5.
5. **One path per behaviour (Rule Zero).** Forms stay the only way to store a form submission and
   leaderboards the only way to store a score. `records` does not offer an anonymous append policy
   while forms cover it; if forms are ever moved onto `records`, the forms path is removed in the
   same change.
6. **A standard data model, not a database designed by the model.** Platform core (members,
   roles, project, media, audit) + generic primitives (typed items, categories and tags, relations,
   bounded custom fields) + sector blueprints built on them (§7.1). The model picks a blueprint and
   adds fields; it does not design tables, relations or access rules.
7. **Visitor and member credentials only after per-site origins.** Any policy that needs a
   credential in the visitor's browser (§5, `visitor_own` and the member policies) is blocked until
   each published site has its own origin (KNOWN_ISSUES, "One origin for every site in path mode").
   On a shared origin, one site's script can read another site's storage.

## 3. Subjects: who is calling

| Subject | How it is identified | Available |
|---|---|---|
| `owner` | platform JWT + double sandbox (`x-project-id`, ownership check) | now |
| `player` | platform JWT of the user playing in the Arcade shell; the game talks only to the shell through `postMessage`, the shell calls the API | now: the shelf shows the user's own games |
| `visitor` | anonymous token issued by the server to a browser of one published site, stored only as a hash | after per-site origins (D4) |
| `member` | account of the project's own users (not platform accounts), token bound to the site | after D4, in D5 |

A subject id is always resolved by the server (from the JWT, from a hashed token). It is never
read from the request body.

## 4. Storage model

### 4.1 Collections

| Collection | Holds | Scope of every document |
|---|---|---|
| `project_capabilities` | one document per declared instance: kind (`records` or `state`), schema and version, policy, quota, retention | `ownerUserId, projectId, instanceId` |
| `project_records` | records of every `records` instance | `ownerUserId, projectId, instanceId` |
| `project_state` | state documents of every `state` instance | `ownerUserId, projectId, instanceId, subjectKey` |
| `form_submissions`, `leaderboard_scores` | unchanged | unchanged |

### 4.2 Record document

```ts
interface ProjectRecordDocument {
    _id: string;                 // UUID
    ownerUserId: string;
    projectId: string;
    instanceId: string;          // e.g. "posts", "bookings"
    schemaVersion: number;
    status?: "draft" | "published";            // content collections only
    data: Record<string, RecordValue>;         // validated against the instance schema
    idx: Array<{ k: string; v: string | number | boolean | Date }>; // copies of indexed fields
    createdBy: { kind: "owner" | "member"; id: string };
    sizeBytes: number;
    createdAt: Date;
    updatedAt: Date;
    expiresAt?: Date;            // retention, when the instance declares one
}
```

`idx` is MongoDB's attribute pattern: up to three fields per instance are marked `indexed` in the
schema and copied into `idx` on every write. One compound index then serves filtering and sorting
on any instance without creating indexes per project:

```text
{ ownerUserId: 1, projectId: 1, instanceId: 1, updatedAt: -1 }
{ ownerUserId: 1, projectId: 1, instanceId: 1, "idx.k": 1, "idx.v": 1 }
{ expiresAt: 1 }  expireAfterSeconds: 0
```

### 4.3 State document

```ts
interface ProjectStateDocument {
    _id: string;
    ownerUserId: string;
    projectId: string;
    instanceId: string;          // e.g. "saves", "progress"
    subjectKey: string;          // "user:<id>" or "visitor:<hash>"; never a raw token
    key: string;                 // e.g. "slot-1", "achievements"
    value: unknown;              // JSON, size-capped
    revision: number;            // optimistic concurrency: a write names the revision it read
    sizeBytes: number;
    updatedAt: Date;
    expiresAt?: Date;            // anonymous visitors' state expires; a player's does not by default
}
```

Unique index `{ ownerUserId, projectId, instanceId, subjectKey, key }`. A write with a stale
`revision` is refused (`STATE_REVISION_STALE`), so two tabs cannot silently overwrite a save.

### 4.4 Schemas

Field types: `text` (max length), `richtext` (sanitised HTML, owner only), `number`, `boolean`,
`date`, `enum`, `email`, `url`, `image` (an asset id of the project), `ref` (id of a record of
another instance of the same project). Each field: `required`, `indexed` (max 3), `public` (may be
returned by a public read).

Evolution: adding an optional field or widening a limit is free. Removing or retyping a field
creates a new `schemaVersion`; records keep the version they were written with and are read
through the declared defaults. Nothing is rewritten in place without the owner's confirmation.

### 4.5 Quotas and retention (beta defaults, superadmin-configurable)

| Limit | Default |
|---|---|
| instances per project | 20 |
| records per project, all instances | 10,000 |
| bytes per project, all instances | 50 MB |
| record size | 32 KB |
| state value size | 64 KB |
| state keys per subject and instance | 20 |
| anonymous visitor state retention | 90 days from the last write |

A refused write answers a dedicated code (`PROJECT_DATA_QUOTA_EXCEEDED`) and the owner is told in
the data panel when a project passes 80 % of a limit.

## 5. Access policies

Each instance picks one policy per operation from a closed list. The server enforces it; the
manifest can only request it, and the owner can tighten it.

| Policy | Read | Write | Use |
|---|---|---|---|
| `owner_only` | owner | owner | private tables, drafts |
| `public_read` | anyone, `status: published` and `public` fields only | owner | site content (pages, posts, catalogue) |
| `player_own` | the player, own state only | the player | Arcade saves and progress in the shell |
| `visitor_own` | the visitor, own state only | the visitor | saves of a published game, cart, preferences (needs D4) |
| `member_own` | the member, own records | the member | personal records in a PWA (D5) |
| `member_role` | by role (`viewer`, `editor`, `admin`) | by role | shared management tables (D5) |

The owner always reads, exports and deletes everything through the data panel. No policy lets one
project read another project's data, and no policy accepts a filter written by the caller beyond
equality on indexed fields, a sort on an indexed field and a page.

## 6. Surfaces

- **Owner:** the existing data panel (`/v1/projects/:projectId/data/...`) gains the two new
  kinds through `ProjectDataRegistry`, plus create and edit for `records` instances (a form built
  from the schema). Deletion of a project or an account purges them through the same registry.
- **Arcade shell:** new game → shell messages (`stateGet`, `stateSet`) validated by
  `parseArcadeGameMessage()`; the shell calls the API with the player's JWT.
- **Published site:** same-origin routes under `/p/{publishId}/_pf/{capability}/{instanceId}/…`,
  with the scope derived from the live deployment, as forms already do.
- **Browser runtime:** one `window.Andy` object with one module per capability, chosen by the
  `runtimePlan` (analysis §1.4). `AndyArcade` stays as an alias for the games already generated.

## 7. Multi-page sites

Content collections are the data half of multi-page sites. The page half follows the analysis
§5.4 (F0 one-document site with sections → F1 navigation manifest → F2 one file per page, which
needs an AL-031 proposal). Until F2, a site reads published records at run time
(`Andy.records.list("posts")`), which is enough for news, events and catalogues but not indexed by
search engines. With F2, records can be rendered into the static pages at publish time; that
choice belongs to the F2 proposal.

### 7.1 Sector blueprints

A blueprint is a named set of `records` instances with fixed core fields, the policies they use
and the server-side rules no generic CRUD can guarantee. The model chooses blueprints and may add
custom fields (typed, bounded in number) and labels; the owner approves.

| Blueprint | Instances | Server-side rules (platform code, not generated) |
|---|---|---|
| News / blog | articles, categories | slug unique per project; only `published` is public |
| Catalogue / shop | products, categories, orders | stock never below zero; an order is immutable once confirmed |
| Events | events, registrations | capacity not exceeded; one registration per e-mail and event |
| Appointments | services, resources (staff, rooms), availability, bookings | no two bookings overlap on one resource, checked atomically |
| Light CRM | contacts, notes, tasks | contact e-mail unique per project |

A collection outside every blueprint stays possible as a bounded custom `records` instance,
approved by the owner, with `owner_only` or `public_read` policies only.

## 8. Database hardening that comes with it

1. **Isolation contract test for every capability repository** — implemented (D0):
   `apps/api/src/infra/repositories/__tests__/capabilityScopeIsolation.test.ts`. A new repository
   adds a suite; a method without a case fails the test.
2. **Indexes created by the boot step** (`infra/db/ensureDatabaseIndexes.ts`), not by lazy
   `createIndex` calls in each repository — done for the capability collections (D1); the other
   repositories still to move.
3. **`$jsonSchema` validators** on the new collections from day one (scope fields required and
   typed); on the existing capability collections first with `validationAction: "warn"`, then
   `"error"` once the logs are clean.
4. **Least-privilege MongoDB users** (`andy_app` readWrite on its database only, a separate user
   for migrations and backups) — an operator change on each server.
5. **Per-project export and restore** of every capability, from the same registry.

## 9. Phases

| Phase | Delivers | Observable acceptance |
|---|---|---|
| **D0** (done) | isolation contract test; migration script with no default URI and no automatic drop; typed admin project filters | the test fails if any repository method leaks or touches another tenant's documents |
| **D1** (done) | every capability declares its `policy` (retention, quotas, behaviour at the limit) in `ProjectDataCapability`, shown in the data panel; form limits read once (`composition/formSubmissionLimits.ts`) for the submit path and the panel; capability indexes created by the boot step only | no change to what is stored or refused; the panel shows "Limits: …" per capability; the boot index report lists `leaderboard_scores` and `form_submissions` |
| **D2** (done, 2026-11-30) | `state` kind with `player_own`: Arcade saves, progress, achievements — `project_state` instance `arcade`, ARCADE_SDK.md "Saves" | a game saves and restores a slot in the shell; two users never see each other's state; the data panel lists and deletes it |
| **D3a** (done, 2026-11-30) | `records` kind, owner side: collections from blueprints or defined by hand, edited in the data panel; references, unique values, quotas, purge, ZIP dump — §9.1 | the owner creates a category and a product pointing to it; deleting the category is refused while the product points to it; another project or account never reaches them |
| **D3b** (done, 2026-12-01) | public read of `public_read` collections by published sites (`Andy.data`, `data-andy-list`, `service-manifest-v2`), after the P2 core runtime | the owner edits a post, the published site shows it after publish of the record, drafts are never returned |
| **D4** | per-site origins, visitor tokens, `visitor_own` | a published game keeps a visitor's save across reloads; another site cannot read it |
| **D5** | members (`auth.members`), `member_own`, `member_role`, PWA manifest | a member of one project cannot sign in to another; roles enforced server-side |

Each phase ships with its isolation suite, quota and deletion tests, and a data panel view.

### 9.1 D3a as implemented

Contract `packages/contracts/src/projectRecords.ts`; domain `ProjectRecord.ts`,
`ProjectRecordRepository`, `RecordCollectionRepository`; infra `MongoProjectRecordRepository`
(`project_records`), `MongoRecordCollectionRepository` (`project_capabilities`, kind `records`);
application `projectRecords/ManageProjectRecords.ts` and `projectData/RecordsProjectData.ts`;
routes `projectRecordsRoutes.ts`; web `components/projectData/RecordsPanel.tsx`.

| Route (owner, double sandbox) | Does |
|---|---|
| `GET /v1/projects/:projectId/records` | collections with counts, usage, limits |
| `POST …/records/collections` body `{ blueprint }` or `{ collection }` | creates a blueprint's collections, all or none, or one collection |
| `PUT …/records/collections/:collectionId` body `{ definition }` | replaces the definition; a breaking change raises `schemaVersion` |
| `DELETE …/records/collections/:collectionId?confirm=<id>` | removes the collection and its records |
| `GET / POST …/collections/:collectionId/records` | lists (`page`, `limit`, `status`, `search`) / creates |
| `GET / PUT / DELETE …/collections/:collectionId/records/:recordId` | reads / updates with the `revision` read / deletes |

What differs from, or adds to, §4–§7:

- **Field types:** `richtext` is not offered yet; `longtext` is plain multi-line text (no HTML), so
  nothing needs sanitising until a published site renders it (D3b decides the rendering).
- **Collections have a kind:** `content` (draft / published, `publishedAt` set at the first
  publish) or `table` (no status, always `owner_only`). `access` (`owner_only` / `public_read`) and
  each field's `public` flag are stored now and enforced by D3b's public read; nothing is public in
  D3a.
- **Unique values** are a field flag (`unique`, requires `indexed`; text, e-mail, URL),
  case-insensitive, enforced by a partial unique index on `uniq` — the blueprints' "slug unique
  per project" rule. Turning `unique` on is refused while two records hold the same value.
- **References** (`ref`) name a collection of the same project; the target record must exist when
  written. A record another record points to cannot be deleted, a collection whose records are
  pointed to cannot be emptied or deleted, and a collection another collection's field points to
  cannot be deleted (`409`, in the editor and in the data panel alike). Project deletion removes
  everything regardless.
- **Images** name an asset the owner can use in the project (project or own library).
- **Blueprints:** `news` (articles, article categories), `catalogue` (products, product
  categories), `events` (events). Orders, registrations and bookings carry server rules on
  visitor writes (stock, capacity, overlaps) and arrive with the public track (D4).
- **Derived fields:** `idx`, `uniq`, `refs` and `searchText` are computed by the server from the
  definition at every write, and recomputed for every record when the definition changes (which
  increments each record's `revision`).
- **Quotas (§4.5) enforced:** collections per project (all capability instances count), records
  and bytes per project, record size; refused with `PROJECT_DATA_QUOTA_EXCEEDED` /
  `PROJECT_RECORD_TOO_LARGE`; the panel warns at 80 %. The record and byte counts are read before
  the insert, so two concurrent writes at the very limit can both pass (bounded by one record).
- **No retention:** records stay until the owner deletes them.
- **Validators (§8.3):** both collections get a `$jsonSchema` validator (scope fields required) at
  boot, `validationAction: "error"`.
- **Export:** the ZIP dump (EXPORT_AND_PUBLISH_SPEC.md §B1.6) carries `data/records.json` and
  `data/records.definitions.json`; references keep the target's `_id`.

### 9.2 D3b as implemented

Contract `packages/contracts/src/siteData.ts` (declaration, query, codes, runtime module, prompt
lines) and `serviceManifest.ts` (`service-manifest-v2`, `parseServiceManifest`); application
`siteData/SiteDataCollections.ts` (review, publish gate, approval, preview data) and
`siteData/ReadPublishedSiteData.ts`; routes `siteDataRoutes.ts` (owner) and
`publishedSiteDataRoutes.ts` (public); web `components/siteData/SiteDataApprovalDialog.tsx`,
`workspace/features/preview/useSiteDataPreview.ts`. Runtime side: ANDY_RUNTIME.md §8.

| Route | Does |
|---|---|
| `POST /v1/projects/:projectId/data/collections/approve` body `{ snapshotId, collections: [{ id, publicFields, importSeed }] }` (owner, double sandbox) | re-reads the version's declaration, creates (with its example records) or widens each approved collection, in ref order; idempotent |
| `GET /v1/projects/:projectId/data/preview?snapshotId=` (owner) | the preview's data: project records (drafts marked, public fields) for collections that exist, the version's examples for the others |
| `GET /p/{publishId}/_pf/data/{collectionId}[/{key}]` (public, same origin as the site) | rate limit → host rule → live deployment, owner not blocked, project of that owner → declared by the **deployed** version → public-read content collection → query on public indexed fields → published records, public fields |

- **Record key:** every record has a `key` (`^[a-z0-9]+(?:-[a-z0-9]+)*$`, ≤ 48, unique per
  collection, immutable): given at creation or derived from the title (`-2`, `-3`… on collision),
  shown in the records editor. It is the only identifier a site sees; refs are stored as record ids
  and returned as keys.
- **Lifecycle:** a version never writes project data. Publish refuses with
  `409 DATA_COLLECTIONS_NOT_APPROVED` (details: the collections, `change` `new` / `fields_added` /
  `made_public`, fields, seed count) or `409 DATA_SCHEMA_CONFLICT` (a declared field retypes a
  stored one; a `table` collection cannot be public). The workspace shows the approval dialog
  (public fields ticked by default, examples imported by default for new collections) and publishes
  again. Examples are imported only when the approval creates the collection; a later version's
  examples are reported in the publish response (`seedIgnored`), never imported. Widening adds the
  missing fields as optional, sets declared indexes (at most 3), the public flags and
  `public_read`.
- **Vibe background runs** publish through the same gate. A run whose site waits for approval (or
  has a schema conflict) ends `done` without a site, `publishHeld` set, never failed; its notice and
  the notification manager link to the Workspace with the approval dialog open
  (`?approveData=<snapshotId>`, `GET /v1/projects/:projectId/data/collections/pending?snapshotId=`).
  BACKGROUND_RUNS.md §3.2.
- **Public fields only:** the public shape of a collection is its `public` fields; `where`, `sort`
  and `expand` may name only those. Drafts are never returned, also not as the key of a ref.
- **Default order:** creation order (seed order for imported examples), ties broken the same way.
- **Proxy:** on subdomain sites `siteHostGate` lets `GET /p/{publishId}/_pf/data/…` through; a
  proxy with its own path allow-list in front of the API must forward it too
  (PUBLISHED_SITE_ADDRESSES.md).
- **Not yet:** the "PROJECT DATA" line of Layer X for later turns (§8.3.7 of the review), `image`
  fields on the site, the ZIP's `site/andy-data.js` (export kit step 2).

## 10. Owner decisions (2026-11-30)

### 10.1 Addresses: two tracks

- **Beta track:** path addresses on the existing sites origin (`/{slug}/`, `/p/{publishId}/`), for
  testing before a release. Sites there share one origin, so capabilities that keep a credential
  in the browser (`visitor_own`, member policies) are refused on it — refused, not substituted.
- **Public track:** one subdomain per site under a wildcard zone served by the same installation
  (the zone and the port are fixed by the infrastructure plan; demo use, search indexing is not a
  goal), and later customers' own domains. Every site there has its own origin and can use every
  capability.
- A short link on port 443 may redirect to the public address when the server answers on a
  non-standard port; the redirect lives on the DNS/hosting side, not in this application.
- Application change this needs — **implemented 2026-11-30**: path and subdomain addresses valid
  at the same time (`betaUrl`), a subdomain address that may carry a port (`publicPort`), and a
  site host that serves only its own site ([Published site addresses](../guides/PUBLISHED_SITE_ADDRESSES.md)).

### 10.2 Members: our own e-mail sign-in, one membership per project

- **Mechanism shared, membership separate.** One sign-in service for every PWA, but a person
  registers to each project on its own: a member record per project, even for the same e-mail.
  **No single sign-on across projects.** The project owner is the controller of their members'
  data; deleting the project deletes its members; no profile follows a person from one customer's
  site to another.
- **Sign-in by e-mail link or one-time code**, no passwords stored: single-use tokens kept only as
  hashes, short expiry, attempt limits, session in an `HttpOnly; Secure; SameSite` cookie on the
  site's own origin (which is why it needs the public track).
- **Abuse controls centralised at platform level, identity not.** What protects the platform and
  its sending reputation is shared across projects without sharing identities: sending rate
  limits per address, per IP and per project; a suppression list of bounced, complained and
  abusive addresses keyed by an HMAC of the e-mail (no readable address, no link to the projects
  it came from); a disposable-domain list; one transactional e-mail provider whose bounce and
  complaint feedback feeds the suppression list. Legal basis: security and abuse prevention, kept
  separate from project data and retention.
- **Google sign-in later, in parallel:** OpenID Connect per project as a second way to prove the
  same e-mail, without Firebase. Not in the first member release.
- Until D5, services stay open (no member sign-in): content, forms, Arcade state of the platform
  user.

### 10.3 Order

D1 → D2 (Arcade saves) → D3 (site content with blueprints) → D4 (public track, visitor state) →
D5 (members). An e-mail provider is chosen before D5 (cost decision).

### 10.4 Still open

- Quota defaults in §4.5.
- Wildcard zone name and port of the public track (infrastructure plan).

## 11. Out of scope

- A database, a collection or a MongoDB user per project.
- Any query language, aggregation or free-form filter exposed to the model, a site or a member.
- Backend code generated by the model and run by the platform.
- PostgreSQL: to be evaluated in its own decision only if relational features (joins across
  tables, row-level security in the database) become necessary.
