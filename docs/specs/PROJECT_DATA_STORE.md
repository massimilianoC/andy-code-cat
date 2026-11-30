# Project Data Store — one data layer for N services per project

**Status:** proposal (2026-11-30). D0 is implemented; D1–D5 wait for the owner's go and the
decisions in §10.
**Owning architecture:** [PLATFORM_CAPABILITY_RUNTIME.md](../architecture/PLATFORM_CAPABILITY_RUNTIME.md)
(phases C4 "Structured Collections" and C5 "Broader app capabilities"). This document details those
two phases; where it and that document disagree, that document wins until this one is accepted.
**Builds on:** [FORMS_CAPTURE.md](FORMS_CAPTURE.md), [ARCADE_SDK.md](ARCADE_SDK.md),
[PROJECT_DATA_PANEL.md](PROJECT_DATA_PANEL.md),
[analysis of 2026-11-27](../research/PLATFORM_DATA_SDK_ANALYSIS_2026-11-27.md).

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
6. **Visitor and member credentials only after per-site origins.** Any policy that needs a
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

## 8. Database hardening that comes with it

1. **Isolation contract test for every capability repository** — implemented (D0):
   `apps/api/src/infra/repositories/__tests__/capabilityScopeIsolation.test.ts`. A new repository
   adds a suite; a method without a case fails the test.
2. **Indexes, TTLs and validators declared in one registry** read by the boot step
   (`infra/db/ensureDatabaseIndexes.ts`), instead of lazy `createIndex` calls in each repository.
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
| **D1** | `PlatformCapability` contract (scope, quota, retention, purge, export) implemented by forms and leaderboards; central index registry | no behaviour change; boot log lists every capability collection with its indexes |
| **D2** | `state` kind with `player_own`: Arcade saves, progress, achievements | a game saves and restores a slot in the shell; two users never see each other's state; the data panel lists and deletes it |
| **D3** | `records` kind with `owner_only` and `public_read`: content collections edited in the data panel, read by published sites | the owner edits a post, the published site shows it after publish of the record, drafts are never returned |
| **D4** | per-site origins, visitor tokens, `visitor_own` | a published game keeps a visitor's save across reloads; another site cannot read it |
| **D5** | members (`auth.members`), `member_own`, `member_role`, PWA manifest | a member of one project cannot sign in to another; roles enforced server-side |

Each phase ships with its isolation suite, quota and deletion tests, and a data panel view.

## 10. Decisions needed from the owner

1. **Order after D1:** Arcade saves (D2) or site content (D3) first? Recommendation: D2, because it
   needs no new authentication and reuses the shell.
2. **Per-site origins (D4):** one subdomain per site under the sites domain (wildcard DNS and
   certificate on the reverse proxy) or the CSP `sandbox` directive with server-issued nonces?
   Recommendation: subdomains; they also prepare custom domains.
3. **Members (D5):** project-scoped accounts with e-mail and password, or magic links only?
   Recommendation: magic links first (no passwords stored per project), which needs an e-mail
   provider — a cost decision.
4. **Quota defaults** in §4.5: confirm or change.

## 11. Out of scope

- A database, a collection or a MongoDB user per project.
- Any query language, aggregation or free-form filter exposed to the model, a site or a member.
- Backend code generated by the model and run by the platform.
- PostgreSQL: to be evaluated in its own decision only if relational features (joins across
  tables, row-level security in the database) become necessary.
