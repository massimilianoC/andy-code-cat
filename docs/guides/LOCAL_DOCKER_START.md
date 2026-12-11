# Local Docker Start

## Prerequisites

- Docker Desktop
- Node.js 20+

---

## Recommended: Self-Configuring Installer (`install.sh`)

For **new deployments** (local or domain), use the one-file installer at the repo root:

1. Open `install.sh` and edit the `CONFIGURATION` block at the top:
   - Set `MODE="local"` or `MODE="domain"`
   - Set `DOMAIN` and `CERTBOT_EMAIL` (domain mode only)
   - Set at least one LLM API key (`SILICONFLOW_API_KEY` or `OPENROUTER_API_KEY`)
2. Run: `bash install.sh`

The script generates `.env.docker`, starts all containers, and (in domain mode) obtains SSL
certificates automatically via certbot. When done it prints the URL to the setup wizard.

**Local mode** → <http://localhost/install>
**Domain mode** → `https://app.DOMAIN/install`

See the inline comments at the top of `install.sh` for DNS record requirements in domain mode.

---

## Mode 1: Dev Containers (live code, hot-reload)

Use this mode while developing. Source files are bind-mounted; no image rebuild needed for
code changes.

```bash
docker compose up -d
```

Check API: <http://localhost:4000/health>
Check Web: <http://localhost:8081>

---

## Mode 2: Self-contained Deploy Stack

Use this for isolated runtime testing or a prod-like image.

```bash
docker compose -f docker-compose.deploy.yml up --build -d
```

### The web image and the API address (promotable images)

`NEXT_PUBLIC_API_URL` is baked into the web image at build time and read in one place only
(`apps/web/lib/api/apiBase.ts`):

| Value | The browser calls | Use |
|---|---|---|
| `same-origin` (Dockerfile and deploy-compose default) | its own origin (`window.location.origin`) | deployed stacks: one image serves any host, so the image proven on staging is the one deployed to production |
| an absolute URL | that URL | local development (`http://localhost:4000`, dev compose), a split `api.` host (`install.sh` domain mode) |
| unset or empty | `http://localhost:4000` | local development |

With `same-origin` the reverse proxy in front of the app host must route `/v1`, `/version`,
`/health` and `/p/` to the API (`nginx/sites-enabled/local.conf` does; so must a production host's
own config). The server-side render never carries an origin: URLs it renders are origin-relative.
The web server itself (middleware, kiosk manifest, instance indexing) reaches the API at
`API_INTERNAL_URL` (default `http://api:4000`, the compose service name).

---

## Safe Rebuild (after Dockerfile or dependency changes)

**Rebuilds only the web and API images, leaves MongoDB / MinIO untouched.**
Data is stored in `./data/` bind mounts and is never affected by image rebuilds.

```bash
# Rebuild images (does NOT touch data volumes)
docker compose build web api

# Restart only those containers with the new images
docker compose up -d --force-recreate --no-deps web api
```

If only one service changed:

```bash
docker compose build web && docker compose up -d --force-recreate --no-deps web
docker compose build api && docker compose up -d --force-recreate --no-deps api
```

---

## Non-root API image (upgrade from a root image, B4b)

The production API image (`apps/api/Dockerfile`, target `prod`; the `api` and `worker` services)
no longer runs as root. Its entrypoint (`apps/api/docker-entrypoint.sh`) starts as root, gives the
API's own storage folders under `DATA_DIR` (default `/workspace/data`, the `./data` bind mount) to
the image's `node` user (uid/gid 1000), and drops to that user with `su-exec`. Only `uploads`,
`exports`, `workspaces`, `www`, `profiles` and `thumbnails` are touched; the data root itself and
anything else in it (a `mongodb/`, `minio/` or `certs/` folder) are left alone. Only the owner
changes: modes and contents stay, so nginx keeps reading `www/`. The dev target (`docker-compose.yml`)
is unchanged and still runs as root.

Page capture (thumbnails, JPG/PDF exports) refuses to start Chromium as root when
`NODE_ENV=production`, and every request of a captured page goes through the guarded egress proxy:
public `http(s)` destinations on ports 80/443 only, plus the API's own `PUBLIC_API_BASE_URL` origin
(where saved pages load `/p/media/...`). Loopback, private, link-local (169.254.169.254) and
docker-network names are refused.

**No compose change is needed.** Upgrade an existing deployment:

1. Back up as usual (MongoDB dump and the `./data` folders).
2. Optional, to know how long the first start takes: count what will change owner (on the host,
   from the stack directory):
   `sudo find data/uploads data/exports data/workspaces data/www data/profiles data/thumbnails ! -user 1000 | wc -l`
   The first start re-owns those entries (seconds for tens of thousands of files); later starts
   find nothing to do.
3. Build and recreate `api` and `worker` the usual way (`build api` → `up -d --no-deps api worker`).
4. Check:
   - `docker top andy-code-cat-api` and `docker top andy-code-cat-worker`: the `node` process runs
     as uid `1000` (`docker exec` itself still enters as root, so do not judge by `docker exec … id`);
   - `curl -s localhost:4000/health`;
   - save a version in a project and check that its thumbnail appears; the API log then shows once
     `[capture] Chromium's sandbox is not available in this runtime …` under Docker's default
     seccomp profile (see below);
   - `ls -ln data/` on the host: the six folders belong to `1000:1000`, any other folder keeps its owner.
5. Rollback: the previous (root) image reads and writes node-owned files as before; nothing to undo.

Notes for the operator:

- On the host, uid 1000 now owns those folders. If a host account has uid 1000
  (`getent passwd 1000`), it can write them without sudo.
- Scripts run with `docker exec andy-code-cat-api node apps/api/dist/scripts/…` still run as root;
  prefer `docker exec -u node …`. Files a root script leaves in the storage folders are given back to
  `node` at the next start.
- A compose `user:` on api or worker is honoured: the entrypoint then changes nothing, and the
  folders must already be writable by that user.

**Chromium's sandbox.** It needs unprivileged user namespaces, which Docker's default seccomp
profile refuses (measured with Docker 29 on arm64 and on amd64 under emulation). The capture then
runs `--no-sandbox` as `node`, never as root. The web-reference capture never runs unsandboxed and
reports "capture unavailable" (links are read statically), as before. Check a server's runtime:

```bash
docker exec -u node andy-code-cat-api sh -c 'chromium-browser --headless=new --disable-gpu --dump-dom about:blank >/dev/null 2>&1 && echo sandbox: available || echo sandbox: unavailable'
```

Enabling the sandbox is an owner decision, not part of this upgrade: it needs a seccomp profile that
is Docker's default plus user namespaces (`clone`/`unshare`/`setns` with namespace flags), applied
with `security_opt: ["seccomp=<profile>.json"]` on api and worker. The code detects it by itself
(no flag). Do not use `cap_add: [SYS_ADMIN]` (worse than no sandbox), and do not use
`seccomp=unconfined` on the API (it removes the syscall filter from the process that holds the
secrets). On amd64 with user namespaces allowed, the sandboxed capture was measured working; on
arm64 Alpine Chromium crashes its GPU process inside the sandbox (see WEB_REFERENCE_MODULE.md §8).

---

## Data Storage

All persistent data lives in bind mounts under `./data/`:

| Service | Host path | Container path |
|---|---|---|
| MongoDB | `./data/mongodb` | `/data/db` |
| MinIO | `./data/minio` | `/data` |

`docker compose up`, `docker compose build`, and `docker compose up --build` **never delete**
bind-mount data. Only `rm -rf ./data/` would erase it.

---

## First Run — Create the First Superadmin

On a fresh deployment (empty database) there is no superadmin account. Register an account at
`/register`, then verify and promote it with `mongosh` as shown below. `install.sh` prints the
one-line version of this command at the end of its output.

E-mail verification is on by default (Admin → Configurazione). With `MAIL_TRANSPORT=smtp`
configured, a new account receives a verification link; without a mail transport nothing is sent
and an account can log in only once it is marked verified — by the command below for the first
superadmin, and in `/admin/users` for everyone after that. `AUTH_BYPASS_EMAIL_VERIFICATION=true` is
a development override only.

A guided `/install` wizard is specified in
[docs/specs/FIRST_INSTALL_SETUP_SPEC.md](../specs/FIRST_INSTALL_SETUP_SPEC.md) but is not
implemented yet.

---

## Promote a User to Superadmin via mongosh

```bash
# 1. Open a mongosh session inside the container
docker exec -it andy-code-cat-mongodb mongosh

# 2. Switch to the app database
use andy-code-cat

# 3. Find the user (verify email)
db.users.findOne({ email: "your@email.com" }, { email: 1, roles: 1 })

# 4. Promote
db.users.updateOne(
    { email: "your@email.com" },
    { $set: { roles: ["superadmin"], emailVerified: true } }
)

# 5. Confirm
db.users.findOne({ email: "your@email.com" }, { email: 1, roles: 1 })
# Expected: { email: "...", roles: ["superadmin"] }
```

After promotion the user must **log out and log back in** to get a new JWT with the
`superadmin` role claim. Access tokens expire in 15 minutes naturally; force-expiry is not
required unless you need immediate effect.

---

## Useful Commands

```bash
# Stop the stack (data untouched)
docker compose down

# Tail logs for a specific service
docker compose logs -f web
docker compose logs -f api

# Open a shell in the API container
docker exec -it andy-code-cat-api sh

# Check MongoDB document counts
docker exec -it andy-code-cat-mongodb mongosh --eval \
  'use("andy-code-cat"); ["users","projects","sessions"].forEach(c => print(c, db[c].countDocuments()))'
```
