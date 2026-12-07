<p align="center">
  <img src="docs/brand/andy.gif" width="144" height="120" alt="Andy, the 8-bit cat, licking a paw and then typing on a typewriter">
</p>

<h1 align="center">Andy Code Cat</h1>

> **Open-source AI builder for websites, multi-page sites and browser games.**  
> Turn a plain-language idea into a published site with working forms, its own data and anonymous
> statistics — refined in chat, edited visually, exported or published in one click.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-green)](https://nodejs.org)
[![Next.js](https://img.shields.io/badge/Next.js-14-black)](https://nextjs.org)
[![Docker](https://img.shields.io/badge/Docker-required-blue)](https://docs.docker.com)

---

> **Status: beta.** Used in production, still moving: APIs and the data model can change between
> releases. The current release is in [`RELEASE_VERSION`](RELEASE_VERSION); what changed is in the
> [release notes](docs/releases/RELEASE_NOTES.md).

## What's New

Highlights of the latest releases (2026.12.02 – 2026.12.07); details and upgrade notes in the
[release notes](docs/releases/RELEASE_NOTES.md).

- **Accessible sites.** A WCAG layer in the generation prompt and Andy's own accessibility
  companion for visitors (text size, contrast, text spacing, readable font, stop animations,
  highlighted links). The superadmin can switch both on by default for every new project, Vibe and
  auto-mode included. No third-party widget.
- **A new interface, behind a switch.** New home, workspace (rail, versions panel, preview dock with
  Preview | Code | Prompt), Project Hub sidebar with a Costs section, superadmin console in Italian,
  phone layouts. Try it from the header or with `?ui=beta`; the classic interface stays the default
  for now.
- **The model you see is the model that runs.** The whole Vibe pipeline (brief, generation) uses
  the model shown in the box, *Automatico* included; a provider failure is named, with the other
  active models to try.
- **Forms that survive the model's mistakes.** The form description is read leniently; a wrong data
  collection no longer drops the form beside it; follow-ups and focused edits see the form
  definition and why it was refused, so "fix the form" works.
- **Focused edits on the whole version.** Picking an element sends the whole stored version, with
  the same context-size check as ordinary follow-ups.
- **Images never break a generation.** A missing image becomes a neutral placeholder, replaceable
  one by one; stock searches use English queries.
- **Clearer errors and history.** A validation error names the field and the rule; two versions of
  a project never share a number; returning from a project scrolls its card into view.

## What Andy Code Cat Helps You Do

| Capability | Outcome |
| --- | --- |
| Three ways to start | **Vibe**: describe the site and attach documents or data files; with **auto-mode** the whole flow (brief, generation, publish) runs in the background. **Zero Effort**: answer a short guided form. **Project**: start from a template or a blank workspace |
| Sites, pages and games | One-page and **multi-page** sites, presentations, infographics, and **Arcade** browser games with leaderboards and saves |
| Live iteration | Refine in chat with the whole current version in context, live preview, version history |
| Visual editing | Pick an element in the preview and edit it, or ask the model to change only that part |
| Working forms and data | Forms store submissions for the owner and notify by e-mail; sites can list the owner's own records (products, events, news); everything is visible, filterable and exportable in the **project hub** |
| Anonymous statistics | Visits, sources, pages, form outcomes and JavaScript errors of each published site — no cookies, no identifiers; your usage and AI cost per model on the home page |
| Publishing and export | Each site on its own address (subdomain or path), a policy page written from what the site does, or a ZIP with an optional zero-dependency server for forms and saves |
| Accessible sites | A WCAG layer in generation and a visitor accessibility companion (text size, contrast, spacing, readable font, stop animations), per project or on by default |
| Learn from the result | **Didactic Mode** explains the generated code in topics and quizzes, and answers questions about it |
| Open architecture | Self-hosted stack, multi-provider LLM support |

---

## Core Strengths

- **Multi-provider generation**: OpenRouter, SiliconFlow, or LM Studio for local inference
- **The model you pick is the model that runs**: a model the catalog cannot serve is refused
  with an error, never silently swapped for another
- **Full prompt transparency**: every model call is journalled. The **Prompt** tab shows, per work
  session, the system prompt split by layer, the prompt actually sent, the raw reply, duration and
  cost
- **Real cost accounting**: the cost the provider reports for each call where it exposes one, a
  price table or flat-rate estimate otherwise, in one ledger per project
- **Documents and data as context**: PDF, DOCX, legacy DOC, ODT, RTF, PPTX, TXT and Markdown
  attachments feed the brief; CSV, Excel, JSON, XML and SQL files are digested into a per-column
  summary instead of raw rows
- **One platform runtime in every artifact** (`window.Andy`): forms, pages, data lists, Arcade,
  statistics and legal links are platform code injected at delivery — the model writes markers, not
  plumbing
- **Working forms in generated sites**: submissions stored for the owner, e-mailed through a
  persistent outbox, exportable, with GDPR access and erasure requests (or a mailto hand-off)
- **Focused editing** for targeted HTML, CSS and JS changes, with recovery of interrupted runs
- **JWT auth and tenant isolation** with double-sandbox enforcement
- **Docker-first self-hosting** for local and domain deployments

---

## Architecture at a Glance

```text
apps/
  api/        Express API with Clean Architecture layers
  web/        Next.js App Router UI with Tailwind and shadcn/ui
packages/
  contracts/  Shared Zod schemas and API contracts
```

Supporting services: **MongoDB**, **nginx** as the reverse proxy, a background **worker** for
detached generation runs, and optional **MinIO** object storage (files are stored on local disk
by default).

Start from [AGENTS.md](AGENTS.md) and [docs/INDEX.md](docs/INDEX.md) for the full repository contract and documentation map.

---

## Quick Start — Self-Hosted Deployment

### Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) or Docker Engine + Compose v2
- `openssl` (pre-installed on Linux/macOS; available via Git Bash on Windows)
- At least one LLM API key — [OpenRouter](https://openrouter.ai/keys) or
  [SiliconFlow](https://cloud.siliconflow.com/account/ak). SiliconFlow keys are bound to their
  region: the platform calls `api.siliconflow.com`, so the key must come from the international
  console linked here, not from `siliconflow.cn`

### Step 1 — Clone and configure

```bash
git clone https://github.com/massimilianoC/andy-code-cat.git
cd andy-code-cat
```

Open `install.sh` and edit the **CONFIGURATION block at the top** (lines 29–43).
Nothing else needs to be changed.

**Local testing** — edit these two lines:

```bash
MODE="local"
SILICONFLOW_API_KEY="sk-..."      # or OPENROUTER_API_KEY
```

**Public domain with HTTPS** — edit all four lines:

```bash
MODE="domain"
DOMAIN="yourdomain.com"           # app.yourdomain.com  api.yourdomain.com
CERTBOT_EMAIL="admin@yourdomain.com"
SILICONFLOW_API_KEY="sk-..."
```

> **Domain mode prerequisite:** before running the script, create DNS A records for `app` and
> `api` pointing to your server, and wait for propagation. Ports 80 and 443 must reach the server
> (certificates are issued with the HTTP-01 challenge). A wildcard record (`*`) is needed only if
> you later switch published sites to subdomain addresses — see
> [docs/guides/PUBLISHED_SITE_ADDRESSES.md](docs/guides/PUBLISHED_SITE_ADDRESSES.md).

### Step 2 — Run the installer

```bash
bash install.sh
```

The script generates secrets, builds Docker images, starts all containers, and (in domain mode)
obtains SSL certificates automatically via Let's Encrypt. It prints the URL at the end.

### Step 3 — Create the first superadmin

A fresh installation has no administrator. The installer prints these steps at the end:

1. Register an account at `/register` (e.g. `http://localhost/register`).
2. Verify and promote it from the server:

   ```bash
   docker exec andy-code-cat-mongodb mongosh andy-code-cat --quiet --eval \
     'db.users.updateOne({ email: "you@example.com" }, { $set: { roles: ["superadmin"], emailVerified: true } })'
   ```

3. Log in at `/login` and open `/admin` to review models, limits and the published-site address.

No verification e-mail is sent: accounts registered later can log in once a superadmin marks them
verified in `/admin/users`. A guided `/install` wizard is planned
([spec](docs/specs/FIRST_INSTALL_SETUP_SPEC.md)) but not implemented yet.

### Network exposure

Only nginx listens on public interfaces. MongoDB, the API, the web server and MinIO are bound to
`127.0.0.1`; keep it that way — MongoDB runs without authentication inside the stack, and Docker
bypasses host firewalls such as ufw. See
[docs/security/SECURITY_BASELINE.md](docs/security/SECURITY_BASELINE.md).

---

## AI-Assisted Deployment

You can delegate the entire deployment to a coding agent (Claude, Cursor, Copilot, etc.).
Paste one of the prompts below into the agent chat.

### Prompt — local deployment

```
I want to deploy Andy Code Cat locally using Docker.

1. Open `install.sh` and set MODE="local" and SILICONFLOW_API_KEY="<my-key>".
2. Run `bash install.sh` and confirm it completes without errors.
3. Open http://localhost/register, register my account, then promote it to superadmin with the
   mongosh command install.sh prints at the end.

My SiliconFlow API key: <paste key here>
```

### Prompt — domain deployment (on a Linux VPS)

```
I want to deploy Andy Code Cat on this server with HTTPS.

1. Open `install.sh` and configure:
   - MODE="domain"
   - DOMAIN="<my-domain>"
   - CERTBOT_EMAIL="<my-email>"
   - SILICONFLOW_API_KEY="<my-key>"
2. Confirm that DNS A records for app.<my-domain> and api.<my-domain> point to this server's
   public IP, and that ports 80 and 443 reach it.
3. Run `bash install.sh` and confirm certificates are issued.
4. Tell me when https://app.<my-domain>/register is reachable, then promote my account to
   superadmin with the mongosh command install.sh prints at the end.

Domain: <my-domain>
Server IP: <IP>
SiliconFlow key: <paste key>
```

For more details see [docs/guides/LOCAL_DOCKER_START.md](docs/guides/LOCAL_DOCKER_START.md)
and [docs/specs/FIRST_INSTALL_SETUP_SPEC.md](docs/specs/FIRST_INSTALL_SETUP_SPEC.md).

---

## Development Commands

| Command | Purpose |
| --- | --- |
| `docker compose up -d` | Start the hot-reload dev stack (bind-mounted source) |
| `docker compose down` | Stop the dev stack |
| `npm run local:logs` | Tail all service logs |
| `npm run local:logs:api` | Tail API logs only |
| `npm run local:restart:api` | Restart the API without a full rebuild |

> Do not run the dev `docker compose up` on a machine already running the deploy stack. Update
> deploy services with `docker compose -f docker-compose.deploy.yml up -d --no-deps api web`.

See [docs/guides/LOCAL_DOCKER_START.md](docs/guides/LOCAL_DOCKER_START.md) for the full dev workflow,
safe rebuild commands, and emergency mongosh promotion steps.

### Release gates

A change reaches `main` only through Gitflow, and only with all of these green:

| Command | Checks |
| --- | --- |
| `npx vitest run` in `apps/api` and `apps/web` | Unit suites |
| `npx tsc --noEmit -p .` in `apps/api`, `apps/web`, `packages/contracts` | Types |
| `npm run gitflow:guard` | Branch naming and merge direction |
| `npm run release:version:validate` | `RELEASE_VERSION` format (`YYYY.MM.DD.N`) |
| `npm run guard:public-repo` | No secrets, private keys, private infrastructure details or stray files in the public tree |

Every pull request into `develop` or `main` runs the first four in CI
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) and the public-repo guard in its own
workflow. End-to-end specs in [`tests/e2e/`](tests/e2e/) run against a live stack and call real
providers, so they spend real money and are not part of CI.

---

## Minimum Configuration Reference

`install.sh` generates `.env.docker` automatically. The minimum required settings are:

| Variable | Required | Description |
| --- | --- | --- |
| `SILICONFLOW_API_KEY` | One of the two | SiliconFlow LLM API key |
| `OPEN_ROUTER_API_KEY` | One of the two | OpenRouter LLM API key (`OPENROUTER_API_KEY` in the `install.sh` configuration block) |
| `DOMAIN` | Domain mode only | Base domain (e.g. `example.com`) |
| `CERTBOT_EMAIL` | Domain mode only | Email for Let's Encrypt |

All other secrets (JWT, export token, MinIO credentials) are generated automatically by the
installer. The default LLM provider follows the key you set.
Full variable reference: [`.env.deploy.example`](.env.deploy.example).

---

## Documentation Map

| Entry point | Purpose |
| --- | --- |
| [docs/INDEX.md](docs/INDEX.md) | Full documentation index |
| [docs/releases/RELEASE_NOTES.md](docs/releases/RELEASE_NOTES.md) | Release notes, newest first |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability |
| [docs/agents/CODE_AGENT_INDEX.md](docs/agents/CODE_AGENT_INDEX.md) | Agent-oriented codebase map |
| [docs/architecture/BOOTSTRAP_ARCHITECTURE.md](docs/architecture/BOOTSTRAP_ARCHITECTURE.md) | Platform structure and runtime overview |
| [docs/architecture/DATA_MODEL.md](docs/architecture/DATA_MODEL.md) | Every MongoDB collection, its repository and its spec |
| [docs/project/ROADMAP.md](docs/project/ROADMAP.md) | What is being built and what is pending |
| [docs/specs/](docs/specs/) | Technical and feature specifications |
| [docs/guides/](docs/guides/) | Operational guides and policies |
| [docs/runbooks/](docs/runbooks/) | Testing steps, preset reseed, CDN compatibility |

---

## Contributing

Contributions are welcome.

- Branch from `develop`, not `main`
- Follow Gitflow and Conventional Commits
- Update [docs/INDEX.md](docs/INDEX.md) whenever documentation moves or new docs are added
- Read [CONTRIBUTING.md](CONTRIBUTING.md), [AGENTS.md](AGENTS.md), and [docs/guides/GITFLOW_RELEASE_POLICY.md](docs/guides/GITFLOW_RELEASE_POLICY.md) before opening a PR

---

## License

Copyright (c) 2026 Massimiliano Camillucci

This project is licensed under the **GNU Affero General Public License v3.0**.
See [LICENSE](LICENSE) for the full text.
