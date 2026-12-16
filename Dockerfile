# TURHC Connect (Q-NXUS) — production multi-stage image for Portainer / Docker Compose.
# Build context: repository root. Target: linux/amd64 (Ubuntu server via Portainer Git build).
# Do not bake Mac host node_modules / .next — deps install and build inside this image.
# See PORTAINER_DEPLOYMENT.md.

# Pin the exact Node release: a floating "22" lets Docker keep reusing an old
# cached base image, so security releases never arrive. Bump this when Node
# publishes a 22.x security release (https://nodejs.org/en/blog/vulnerability).
ARG NODE_VERSION=22.24.0

# -----------------------------------------------------------------------------
# Dependencies (linux/amd64 — Ubuntu deploy host 10.1.1.40 via Portainer)
# -----------------------------------------------------------------------------
FROM --platform=linux/amd64 node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
# Fresh Linux install — never copy host (darwin) node_modules into the image.
RUN npm ci

# -----------------------------------------------------------------------------
# Build
# -----------------------------------------------------------------------------
FROM --platform=linux/amd64 node:${NODE_VERSION}-bookworm-slim AS builder
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
# Large Prisma schema + Next typecheck needs more than default ~2GB heap in Docker.
# Build limits (deploy/host-guard/safe-build.sh may lower them on a busy host):
#   BUILD_HEAP_MB   — Node heap cap for prisma generate / next build
#   NEXT_BUILD_CPUS — parallel workers for `next build` (default 4: on this 16-core host
#                     Next would start ~15 workers of 200–450 MB each; 0 = Next default)
ARG BUILD_HEAP_MB=6144
ARG NEXT_BUILD_CPUS=4
ENV NODE_OPTIONS="--max-old-space-size=${BUILD_HEAP_MB}"
ENV NEXT_BUILD_CPUS=${NEXT_BUILD_CPUS}
# Placeholder only for `next build` page collection (runtime overrides via compose).
ENV DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build"
ENV DATABASE_SSL_ALLOW_INSECURE="true"
ENV AUTH_SECRET="build-time-only-change-me-16"
ENV BANK_ACCOUNT_ENCRYPTION_KEY="build-time-only-bank-key-16"
ENV APP_BASE_URL="http://127.0.0.1:3000"

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Portainer leaves files a release deleted in its folder; take them out, or they
# can break the build or keep a deleted page working (npm run changelog lists them).
RUN tr -d '\r' < deploy/removed-files.txt | while IFS= read -r file; do [ -z "$file" ] || rm -f -- "./$file"; done

# Prisma client is generated into ./generated/prisma (see prisma/schema.prisma).
RUN npx prisma generate
RUN npm run build
# Start-up scripts for a brand-new install (deploy/first-run/first-run.mjs).
RUN node scripts/build-first-run.mjs

# -----------------------------------------------------------------------------
# Production runner
# -----------------------------------------------------------------------------
FROM --platform=linux/amd64 node:${NODE_VERSION}-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV UPLOADS_DIR=/app/uploads
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV PLAYWRIGHT_DOCKER=true

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    openssl \
    util-linux \
    curl \
    libnss3 \
    libnspr4 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libdrm2 \
    libdbus-1-3 \
    libxkbcommon0 \
    libatspi2.0-0 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxrandr2 \
    libgbm1 \
    libasound2 \
    libpango-1.0-0 \
    libcairo2 \
    fonts-liberation \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs \
  && mkdir -p /app/uploads /app/restore-incoming /ms-playwright \
  && chown -R nextjs:nodejs /app /ms-playwright

# Next.js standalone server (includes traced runtime deps)
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Schema + generated client for migrate / runtime
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nodejs /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder --chown=nextjs:nodejs /app/generated ./generated
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/package-lock.json ./package-lock.json

# Install Prisma CLI (+ engines) and Playwright's headless Chromium as root, then
# drop perms. Payslip PDFs launch headless, which uses only the headless shell
# (--only-shell skips the 414 MB full browser). Re-own only the files this step
# made: chown -R on all of /app would copy every file above into a new layer.
# Standalone tracing alone is not enough for `prisma migrate deploy`.
# Keep this layer before copying entrypoint scripts so script edits stay cheap.
RUN mkdir -p /home/nextjs \
  && chown nextjs:nodejs /home/nextjs \
  && npm install --omit=dev --no-audit --no-fund \
      prisma@7.10.1 \
      dotenv@17.4.2 \
      playwright@1.65.1 \
      playwright-core@1.65.1 \
  && npx playwright install --only-shell chromium \
  && npm cache clean --force \
  && find /app /ms-playwright /home/nextjs ! -user nextjs -exec chown -h nextjs:nodejs {} +

# Entrypoint (migrate-once + start)
COPY --chown=nextjs:nodejs deploy/docker-entrypoint.sh deploy/wait-for-db.mjs ./deploy/
COPY --from=builder --chown=nextjs:nodejs /app/deploy/first-run/first-run.mjs ./deploy/first-run/
COPY --from=builder --chown=nextjs:nodejs /app/deploy/first-run/dist ./deploy/first-run/dist
COPY --chown=nextjs:nodejs deploy/edge/edge-proxy.mjs ./deploy/edge/
RUN chmod +x /app/deploy/docker-entrypoint.sh

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=5 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" || exit 1

ENTRYPOINT ["/app/deploy/docker-entrypoint.sh"]
