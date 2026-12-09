FROM node:22.23.5-alpine AS base

WORKDIR /workspace
COPY package*.json ./
COPY apps/api/package*.json ./apps/api/
COPY apps/web/package*.json ./apps/web/
COPY packages/contracts/package*.json ./packages/contracts/
RUN npm install

FROM base AS dev
COPY . .
WORKDIR /workspace/apps/web
EXPOSE 8081
CMD ["npm", "run", "dev"]

FROM base AS build
COPY . .
# NEXT_PUBLIC_* vars must be available at build time to be baked into the JS bundle.
# Pass via the compose file build.args (docker-compose.deploy.yml reads them from .env.docker)
# "same-origin" (the default): the browser calls the API on its own origin, so one image serves any
# instance — the image that passed staging is the one deployed to production (apps/web/lib/api/apiBase.ts).
ARG NEXT_PUBLIC_API_URL=same-origin
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# Same RELEASE_VERSION the API bakes in — NEXT_PUBLIC_ so the header can render it in the
# browser and compare it against what /v1/version reports.
ARG RELEASE_VERSION=unknown
ENV NEXT_PUBLIC_RELEASE_VERSION=$RELEASE_VERSION
RUN npm install
RUN npm run build -w packages/contracts && npm run build -w apps/web
# Workspace-nested dependencies (not hoisted to the root) live here; see apps/api/Dockerfile.
RUN mkdir -p apps/web/node_modules

FROM node:22.23.5-alpine AS prod
WORKDIR /workspace
ENV NODE_ENV=production
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/apps/web/node_modules ./apps/web/node_modules
COPY --from=build /workspace/apps/web/package.json ./apps/web/package.json
COPY --from=build /workspace/apps/web/.next ./apps/web/.next
COPY --from=build /workspace/apps/web/next.config.mjs ./apps/web/next.config.mjs
COPY --from=build /workspace/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /workspace/packages/contracts/dist ./packages/contracts/dist
EXPOSE 8081
CMD ["node", "node_modules/next/dist/bin/next", "start", "apps/web", "-p", "8081"]
