# Known Issues — Next Review / Refactor / Fix Pass

Cross-cutting defects and small feature gaps that were found during real use and are not yet
scheduled into a specific increment. This file exists so the next agent that touches these
areas — human or automated — starts from what is already known instead of rediscovering it.

Add an entry here instead of only a local task tracker item: task trackers are per-session,
this file is tracked in git and visible to every future agent and contributor.

When an item is picked up, move it into a real fix/PR and delete the entry here rather than
marking it done in place — this file is a queue, not a changelog.

---

## Security hardening — open items (review of 2026-11-28)

Found by the 2026-11-28 security review and not closed by the fixes that followed it. Each needs
its own change and, where noted, an operator decision.

- **Page capture still shares the API container (narrowed by B4b, 2026-12-11).** Done: the API
  and worker images run as the non-root `node` user (entrypoint `apps/api/docker-entrypoint.sh`;
  page capture refuses root in production), every capture request goes through the web-reference
  guarded egress proxy and a request screen (public `http(s)` only, plus the API's own public
  origin; `infra/capture/captureNetwork.ts`), and Chromium starts with its sandbox when the runtime
  grants user namespaces (`infra/capture/captureBrowser.ts`). Left: under Docker's default seccomp
  profile the sandbox is unavailable, so production captures run `--no-sandbox` as `node` (a
  renderer exploit reaches uid 1000 in the API container, which can still read the env and write
  `./data`); enabling it needs a seccomp profile that adds user namespaces (operator decision,
  `docs/guides/LOCAL_DOCKER_START.md`, "Non-root API image"). Also left: a time and memory ceiling
  per capture, and ideally a separate capture container with no secrets and no database access.
- **Production accepts placeholder secrets and a wildcard CORS origin.** `config.ts` only warns
  when `JWT_*`/`EXPORT_JWT_SECRET` are short or equal to the example values, or `CORS_ORIGIN` is
  `*`. `install.sh` generates proper values, a hand-copied `.env.example` does not. Needed: refuse
  to start in production on a known placeholder, a secret shorter than 32 characters, equal JWT
  secrets or a wildcard origin (one shared placeholder list with `.env.example`); validate the ids
  inside download tokens before building a path; pin `algorithms: ["HS256"]` on every
  `jwt.verify`. Check the live environment before shipping, or the API will not restart.
- **MongoDB authentication** — see "Deploy stack — MongoDB without authentication" below; also an
  application user with `readWrite` on its own database only, and encrypted backups with a tested
  restore.
- **One origin for every site in path mode.** All `/p/{publishId}/` and `/{slug}/` sites share one
  origin and a permissive CSP, so one site's script can reach another's storage and submit its
  forms. Today no credential lives there; before any SDK keeps a token or private state on a site,
  give each site its own subdomain or serve pages with `CSP: sandbox allow-scripts allow-forms
  allow-popups` (and a submit binding that does not rely on `Origin`). See "two CSPs" below.
- **Rate limits are per process and per IP.** Counters live in memory and reset on restart; users
  behind one NAT share a budget. Key authenticated routes by user id, use a shared store if the API
  ever runs more than one instance, set `X-Forwarded-Host` explicitly in every vhost, and verify on
  each server that `req.ip` is the client address and not a header the client can supply.
- **Web app surface.** `next` 14 (see "Dependencies" below); no CSP on the app (at least
  `script-src 'self'`, `frame-ancestors 'self'`, `object-src 'none'`); access and refresh tokens in `localStorage` — consider a refresh
  token in an `HttpOnly; Secure; SameSite=Strict` cookie scoped to `/v1/auth`.
- **Session binding of access tokens.** Roles are now read from the account record on every
  request and a role change revokes the sessions, but an access token stays valid until it expires
  (2 h) after a password change, reset or session revocation: its `sid` is not checked, and there is
  no server-side logout route. Checking `sid` costs one session read per request and, because
  refresh rotates the token id, would also invalidate in-flight requests of other tabs at every
  refresh: it needs a design (a session id that does not rotate, kept separate from the refresh
  token id) before it is switched on.
- **Public media of unpublished projects.** `/p/media/:assetId` now serves only images, video and
  audio, but still any such asset by id, published or not: workspace previews (sandboxed frames
  without credentials) load media from it. Restricting it to assets of live deployments needs a
  credential-free alternative for previews first (for example short-lived signed URLs).
- **Form quota refusal.** A submission past the quota answers `FORM_RATE_LIMITED`; a dedicated
  code in `packages/contracts` and a notice to the owner when a project nears its quota are still to
  do. Anyone who can reach a site can fill its quota, as with the per-site rate limit; a proof of
  interaction issued with the page would raise the cost.
- **Didactic Q&A listing** filters by project only; adding the owner to the repository filter would
  make it independent of the route check.

## Dependencies — advisories left open (B4a, 2026-12-11)

Re-measured on 2026-12-11 against the 105 open Dependabot alerts of `main` (6 critical, 49 high).
Phase B4a fixed every critical and high alert that closes without a breaking major upgrade:
`adm-zip` 0.6.1, `sharp` 0.35.6 (optional dependency of the api), `postcss` 8.5.34 (the api's own
copy and, through a root `overrides` entry, the copy `next` 14 pins), `basic-ftp` 6.2.6 (root
`overrides`; its 6.0 break is only a safer FTP default), `cross-spawn` 7.1.2, `underscore` 1.13.8
and `mongodb` 6.22.0 (closes the critical GHSA-77w5, "timeout can expose other users' replies").
The unused GrapesJS component, its stylesheet and the `grapesjs` dependency were removed. `adm-zip`
0.6 and `sharp` 0.35 list breaking changes; none touches the calls Andy makes (`getEntries` /
`getData`; `resize`, `jpeg`, `toBuffer`), and both are covered by the parser tests and a sharp smoke run.

`npm audit --omit=dev`: **before** 32 (3 critical, 18 high, 11 moderate) → **after** 22 (2 critical,
9 high, 11 moderate). Dependabot counts drop when the branch reaches `main`.

What is left, critical and high only (Dependabot alert numbers in brackets):

| Package | Manifests (alerts) | Severity | Why it is left | Exposure today, mitigation |
| --- | --- | --- | --- | --- |
| `next` 14.2.35 | `apps/web/package.json` (4, 19, 30, 31, 33, 83, 91, 95, 128, 129, 195, 197), `package-lock.json` (10, 20, 44, 45, 47, 84, 92, 96, 134, 142, 196, 198) | 6 critical, 18 high | The 14 line gets no fixes; first patched 15.5.28 (major, App Router and middleware migration) | The app uses no `next/image`: B4a sets `images.unoptimized`, so `/_next/image` answers 404 and the optimizer advisories (RCE via AVIF/SVG, DoS, disk cache) are closed in practice. No Server Actions, no `rewrites`, no i18n Pages Router; the middleware rewrites only to the fixed internal API address. Server Components DoS and cache advisories remain. |
| `zod` 3.25.76 | `apps/api/package.json` (191), `packages/contracts/package.json` (192), `package-lock.json` (193) | high | Fixed only in 4.6.6 (major; every schema in `packages/contracts`) | Memory exhaustion on oversized collections: request bodies are capped (`express.json` 8 MB, upload limits). |
| `extract-zip` 2.0.1 | `package-lock.json` (110, 127) | high | No patched version | Used only by `@puppeteer/browsers` to unpack a downloaded browser; images use the system Chromium with the download skipped. Closes with `puppeteer` 26 (major). |
| `decode-uri-component` 0.2.2 | `package-lock.json` (225) | high | Fixed in 0.5.1, ESM-only; `query-string` 7 (CJS) under `minio` 8.0.7, the latest, requires 0.2 | `minio` calls only `stringify`, which never decodes: unreachable. |
| `xlsx` | `apps/api/package.json` (28, 29), `package-lock.json` (39, 40) | high | **Already fixed**: installed 0.20.3 from the SheetJS CDN tarball; Dependabot cannot read a tarball version | None. The owner can dismiss these four as "inaccurate". |

Also reported by `npm audit` but not by Dependabot, all needing a major upgrade:

- **`mongodb`** (critical): GHSA-qmhq (SRV record validation, matters only with `mongodb+srv://`; the
  stacks use `mongodb://`) and GHSA-c5cf (OIDC, not used) close in 7.9 (major).
- **`puppeteer` 24 → 26** (high: `puppeteer`, `puppeteer-core`, `@puppeteer/browsers`,
  `chromium-bidi`, `proxy-agent` chain): belongs with the capture-sandbox slice (see "Page capture"
  above). Held at 24.40 because 24.43 types drop `networkidle0` for `page.setContent`.
- **`minio`** / **`query-string`**: the `decode-uri-component` chain above.

Follow-ups, each with its own regression pass: `next` 15.5.x (or 16), `zod` 4, `puppeteer` 26,
`mongodb` 7, then the moderates (`qs` under `express` 4, `css-what` under `cheerio`, `glob`,
`minimatch`, `stream-json` under `minio`). No major upgrade of `next`, `react`, `express`, `mongodb`
or `vitest` was made in B4a.

## First install — no guided wizard yet

`docs/specs/FIRST_INSTALL_SETUP_SPEC.md` (status: Planned) describes a `/install` wizard. It does not
exist: the first superadmin is created by registering and promoting the account with `mongosh`
(`install.sh` prints the command; see `docs/guides/LOCAL_DOCKER_START.md`). Later accounts confirm
their address from the verification e-mail when `MAIL_TRANSPORT=smtp` is configured; without a mail
transport they wait for a superadmin to mark them verified in `/admin/users`.

## Deploy stack — MongoDB without authentication

Both compose files run MongoDB without authentication. Since 2026-11-25 every non-nginx port is
bound to `127.0.0.1`, which keeps it private on a single host; a shared or multi-host setup should
add `MONGO_INITDB_ROOT_*` and credentials in `MONGODB_URI`. In domain mode the stack still mounts
`nginx/sites-enabled/local.conf` (see "two CSPs" below, item 2).

## Admin — LLM Model Console (`/admin/models`)

Reported by the account owner during production use, 2026-08-28.

1. ~~**Activating/deactivating a model does not update the displayed state.**~~ **Fixed**,
   `origin/develop@872c4b7` / released `2026.08.28.2`. Root cause was two-fold, not a display
   bug: `SeedLlmCatalog` was wiping operator activations on every restart whenever a provider's
   live discovery returned a different model set (SiliconFlow especially — 13 vs 77 models
   between restarts), and a deprecated-but-still-selected model was silently skipped rather than
   activated. See `docs/specs/ADMIN_MODEL_CONSOLE_UX_SPEC.md` for what was actually broken vs.
   what remains a genuine UX gap.
2. **No search field**, and **the model list scrolls with the page instead of independently.**
   Still open — recorded as UX requests, not bugs, in
   `docs/specs/ADMIN_MODEL_CONSOLE_UX_SPEC.md`. Explicitly deferred at the owner's request
   ("non strafare, usa componenti esistenti"); reuse `ProviderModelPicker.tsx` rather than
   building a second filtering surface.

## Model routing — three call sites still bypass the operator's catalog choice

Found during the 2026-08-31 SSOT consolidation review (`SSOT_STATUS.md` (retired)), not yet fixed.
`OptimizeImagePrompt.ts`, `SuggestProjectImageIdea.ts`, and `DraftProjectTemplate.ts` each pick
their own model independently, with a hardcoded `MiniMaxAI/MiniMax-M3` fallback, instead of going
through the shared cascade/lock the rest of the programme now enforces. An operator switching a
model off in `/admin/models` does not govern these three paths. Same bug class the SSOT programme
existed to eliminate — see `SSOT_STATUS.md` (retired) §"Top open items" for the full citation trail.

## Billing — SiliconFlow dialogue default has no price (B5 audit B3, 2026-12-11)

The SiliconFlow catalogue's dialogue default `MiniMaxAI/MiniMax-M3`
(`apps/api/src/application/llm/defaultSiliconFlowCatalog.ts`) has no row in
`application/llm/siliconflowPricing.ts`. Neither do the supplemental `moonshotai/Kimi-K3`,
`Qwen/Qwen3.6-35B-A3B`, `Qwen/Qwen3.5-397B-A17B` and `Qwen/Qwen3.5-122B-A10B`. Without a table or
catalogue price, a prepaid call's pre-call estimate falls back to the rate card's flat rate
(`application/billing/callPricing.ts`, `estimateChatCall`), and the ledger row is priced `estimate`.

Where production sends dialogue: the hosted deploy runs LLM work on OpenRouter, with
`gemini-3.8-flash` as the default (`docs/specs/SERVICE_PLANS_AND_PAYMENTS.md` §10.3). SiliconFlow
stays on for FLUX images. SiliconFlow dialogue is still reachable, though. It is
`LLM_DEFAULT_PROVIDER` whenever `install.sh` gets a SiliconFlow key, it is the hard-coded fallback
in six use cases (audit P4), and MiniMax-M3 appears in the production ledger sample of §10.3.

The fix is left open on purpose. The table's source CSV (`docs/cost-providers/siliconflow_pricing.csv`,
named in the table's header) is not in this repository, and no other file holds a per-token price for
these models. §10.3 gives only a ledger average per call, which is not a provider price. Nobody may
invent a price. Until the table is refreshed from SiliconFlow's pricing page, the operator can set
the model's `priceInputUsdPerM` and `priceOutputUsdPerM` through the admin model route
(`adminRoutes.ts`, model PATCH). No admin screen shows these fields yet. A generation call then
passes that catalogue price to the gateway (`GenerateArtifact.ts`, `catalogTokenPrice`), and
`estimateChatCall` uses it when the table has no row.

## Publishing — media resolution on the published site

Root cause found and mitigated 2026-08-31 (see `docs/guides/GITFLOW_RELEASE_POLICY.md` §"Private,
deploy-critical files" for why the fix isn't a normal PR).

- Some published artifacts had `/p/media/:assetId` baked into their stored HTML as a **relative**
  URL instead of an absolute `https://api.<your-domain>/p/media/:assetId` one — a symptom of
  `PUBLIC_API_BASE_URL` being unset or wrong at the moment that specific project's HTML was
  generated (`ResolveAndPersistHtmlImages.ts:36`, `assetPublicUrl()`). Because the URL is
  persisted, not recomputed, fixing today's env value does not retroactively repair already-baked
  artifacts.
- A scan of one production installation (`data/www/*/index.html`, 2026-08-31) found **10 of 88**
  published sites affected.
- **Mitigated**, not root-caused: add a `location /p/media/ { proxy_pass ...; }` block to the
  wildcard-subdomain vhost of the production nginx (a host-specific, untracked file) so a relative
  `/p/media/:id` request now reaches the API instead of silently falling through to the SPA
  `index.html` fallback (previously: 200 text/html for every path, including binary asset
  requests — no console/network error, images just never decoded). Verify with `curl` against
  `<publishId>.<your-domain>/p/media/<assetId>`: it must return the real image type, not the index
  page. Production vhosts are not tracked in this repository (see
  `docs/guides/GITFLOW_RELEASE_POLICY.md`).
- **Still open**: no startup-time guard exists to catch `PUBLIC_API_BASE_URL` being unset/wrong
  again before it bakes a bad URL into new artifacts. Worth a fail-fast check in
  `apps/api/src/config.ts` (reject boot in `production` if the var is unset, rather than silently
  defaulting to `http://localhost:${API_PORT}`) as a real fix, separate from the nginx mitigation.
- **Re-measured 2026-09-11**: 12 of 92 published sites still carry
  `http://localhost:4000/p/media/:id` absolute URLs in their stored HTML — the same default the
  bullet above describes. The newest was published 2026-07-02; nothing published since is
  affected, so the env is right today and the damage is historical. The browser blocks these as
  mixed content under the published CSP, and they would not resolve for a visitor anyway. They
  need a republish or a one-off rewrite of the stored HTML.

## Publishing — two CSPs for the same published site

Found 2026-09-11 from a user report: an A-Frame site worked in preview and failed published with
`EvalError … 'unsafe-eval' is not an allowed source of script`, then `AFRAME is not defined`.

- A published site is reachable two ways with **different** headers. The public subdomain is
  served statically by nginx from a hand-written wildcard vhost on the production host
  (untracked); `/p/:publishId/` is served by the API with
  `PUBLISHED_PAGE_CSP` (`publishRoutes.ts`). The API's policy allowed `'unsafe-eval'`; nginx's did
  not. Preview runs under no CSP, so nothing surfaced before publishing.
- It was not only A-Frame. A survey of the live sites found **every Alpine.js site** broken on the
  public URL (`Alpine Expression Error … unsafe-eval`) — 18 of 92 use Alpine. Tailwind (play CDN),
  GSAP, AOS, Lucide, Phaser and Matter.js were unaffected.
- **Hotfixed live the same day**: `'unsafe-eval'` added to that one directive, nothing else.
  Before/after header snapshots of every host (app, api, `/p/`, subdomains, HTTP redirect) differ
  only in that directive; a re-run of the survey shows Alpine and A-Frame working and every other
  site with exactly the errors it had before. `'unsafe-eval'` adds little exposure here: the policy
  already allows `'unsafe-inline'` and any `https:` script, and the isolation that matters is the
  separate origin.
- If you run a hand-written publish vhost, apply the same directive there and keep the file under
  your own private version control (see `GITFLOW_RELEASE_POLICY.md`).

**For the cumulative fix** (not done yet):

1. Version the wildcard publish vhost as a domain-parameterised template in the repo, with the CSP
   defined once and shared with `PUBLISHED_PAGE_CSP` — `install.sh` does not generate a publish
   vhost at all today, so a fresh domain install serves published sites only under `/p/`.
2. Stop shipping `nginx/sites-enabled/local.conf` to production hosts. Deploys copy it and `nginx.conf`
   includes `sites-enabled/*.conf`, so production answers `Host: localhost` over plain HTTP,
   outside the `/v1/auth/` rate limit the production vhost applies.
3. In the publish vhost, the `location ~* \.(css|js|…)$` block sets its own `add_header`, which in
   nginx discards every server-level `add_header` — static assets are served without the security
   headers. Harmless for the CSP (it governs documents), not for the rest.
4. Generated-code errors seen in the survey, independent of routing: `missing ) after argument
   list` in two sites, a duplicate `const Engine` declaration in one.
