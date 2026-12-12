# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Build stage: install the pnpm workspace, generate the Prisma client, compile
# the API (tsc -> dist) and the web app (vite -> dist).
# ---------------------------------------------------------------------------
FROM node:24-bookworm-slim AS build

RUN corepack enable \
 && corepack prepare pnpm@12.23.0 --activate \
 && apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build

# ---------------------------------------------------------------------------
# Shared runtime base. We copy the installed workspace node_modules (pnpm
# symlinks included) so module resolution behaves exactly like a local install.
# This keeps the image simple and portable at the cost of some extra size.
# ---------------------------------------------------------------------------
FROM node:24-bookworm-slim AS runtime

RUN corepack enable \
 && corepack prepare pnpm@12.23.0 --activate \
 && apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=build /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=build /app/.npmrc ./.npmrc
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
COPY --from=build /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts
COPY --from=build /app/apps/api/package.json ./apps/api/package.json

# Express + Socket.IO API. Health: /api/v1/health, readiness: /api/v1/health/ready
FROM runtime AS api
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "dist/server.js"]

# BullMQ worker (same image/code as API, different entrypoint).
FROM runtime AS worker
WORKDIR /app/apps/api
CMD ["node", "dist/worker.js"]

# One-shot migration task. Calls the workspace-local Prisma CLI directly so no
# package manager download is needed at container start.
FROM runtime AS migrate
WORKDIR /app/apps/api
CMD ["/app/apps/api/node_modules/.bin/prisma", "migrate", "deploy"]

# ---------------------------------------------------------------------------
# Web edge: Caddy serves the static Vite build, reverse-proxies /api and
# /socket.io to the API, and provisions/renews HTTPS automatically.
# Set DOMAIN and API_UPSTREAM as environment variables at runtime.
# ---------------------------------------------------------------------------
FROM caddy:2-alpine AS web
COPY --from=build /app/apps/web/dist /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile
EXPOSE 80 443
