FROM node:22.23.5-alpine AS base

# Install Chromium for Puppeteer — official guide: https://pptr.dev/guides/docker
# Using system Chromium on Alpine to avoid downloading a full bundled Chrome.
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont

# Tell Puppeteer to use the system-installed Chromium and skip the npm bundled download.
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser

WORKDIR /workspace
COPY package*.json ./
COPY apps/api/package*.json ./apps/api/
COPY apps/web/package*.json ./apps/web/
COPY packages/contracts/package*.json ./packages/contracts/
RUN npm install

FROM base AS dev
COPY . .
# Build the contracts package so @andy-code-cat/contracts resolves at runtime.
# (node_modules are excluded from the build context via .dockerignore, so Linux-native
# workspace symlinks created by RUN npm install in the base stage are preserved.)
RUN npm run build -w packages/contracts
WORKDIR /workspace/apps/api
EXPOSE 4000
CMD ["npm", "run", "dev"]

FROM base AS build
COPY . .
RUN npm install
RUN npm run build -w packages/contracts && npm run build -w apps/api
# npm workspaces install a dependency under apps/api/node_modules when it cannot be hoisted (a
# version pinned for the API alone, e.g. puppeteer). Make sure the folder exists so the prod stage
# can always copy it.
RUN mkdir -p apps/api/node_modules

FROM node:22.23.5-alpine AS prod
# Chromium needed for Puppeteer at runtime — https://pptr.dev/guides/docker
# su-exec: the entrypoint drops from root to the `node` user (see docker-entrypoint.sh).
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
    su-exec
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
WORKDIR /workspace
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /workspace/apps/api/package.json ./apps/api/package.json
COPY --from=build /workspace/apps/api/dist ./apps/api/dist
COPY --from=build /workspace/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /workspace/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /workspace/docs/skills/template-skills ./docs/skills/template-skills
# Fail the build, not the first start in production, when a runtime dependency of the API is
# missing from the image (release 2026.11.25.6 shipped without puppeteer this way).
RUN node -e "const fs=require('fs');const deps=Object.keys(require('./apps/api/package.json').dependencies||{});const missing=deps.filter((d)=>!fs.existsSync('apps/api/node_modules/'+d)&&!fs.existsSync('node_modules/'+d));if(missing.length){console.error('Missing API runtime dependencies: '+missing.join(', '));process.exit(1)}"
# Baked at build time from the repo-root RELEASE_VERSION (SSOT, see CLAUDE.md). A running
# container reports the version of the code inside it, so API and web cannot silently drift.
ARG RELEASE_VERSION=unknown
ENV RELEASE_VERSION=$RELEASE_VERSION
# The API and the worker never run as root: the entrypoint gives the data directory to `node`
# (uid 1000) and drops to it. Page capture renders untrusted HTML in Chromium inside this container,
# which holds the database URI and the provider keys (docs/project/KNOWN_ISSUES.md, "Page capture").
COPY apps/api/docker-entrypoint.sh /usr/local/bin/andy-entrypoint.sh
RUN chmod 0755 /usr/local/bin/andy-entrypoint.sh
ENTRYPOINT ["/usr/local/bin/andy-entrypoint.sh"]
EXPOSE 4000
CMD ["node", "apps/api/dist/index.js"]
