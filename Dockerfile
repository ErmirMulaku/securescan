# syntax=docker/dockerfile:1

# ─── Build stage: everything needed to compile both apps ───────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app

# Package files first: this layer (npm ci) is reused as long as dependencies do not change
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
# --ignore-scripts: the Prisma client is generated below, once the schema is copied in
RUN npm ci --ignore-scripts

COPY api/ api/
COPY web/ web/
# Type-checking runs in CI (npm run lint, vue-tsc); the image only needs the compiled output
RUN npx -w api prisma generate \
 && npm run build-only -w web \
 && npm run build -w api

# ─── Lambda Web Adapter: one small binary, pinned to an exact release and its digest ──────
# A tag can be moved; the digest cannot. The digest is the multi-platform index of 1.1.0.
FROM public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0@sha256:17cfd08eff1dfea3f6a9a1e9c65fdac80aa4919b6085e746615530f43f57d2f1 AS lambda-adapter

# ─── Run stage: only what the server needs ─────────────────────────────────────────────────
FROM node:22-slim AS run
# AWS_LWA_*: read only by the Lambda Web Adapter. It waits until /api/health answers before
# Lambda sends the first request (the app listens on PORT, 8080, as everywhere else).
# CHECKPOINT_DISABLE: the Prisma CLI does not phone home for update checks (nor try to write
# its cache: on Lambda the file system is read-only).
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    AWS_LWA_READINESS_CHECK_PATH=/api/health \
    CHECKPOINT_DISABLE=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app

# OpenSSL: Prisma uses it to pick the right migration engine for this system
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Production dependencies of the API only (no Vite, Vitest, Playwright, ESLint …).
# Installed here, on the same base image, so native modules (argon2) match this system.
# Install scripts stay on: Prisma downloads its migration engine now, at build time, as root.
# Otherwise it would try at startup and fail, because the non-root user cannot write here.
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
COPY api/prisma api/prisma
COPY api/prisma.config.ts api/
RUN npm ci --omit=dev --workspace api \
 && rm -rf api/src \
 && npm cache clean --force

# The compiled API (it includes the generated Prisma client), migrations, and the built Vue app.
# api/dist/app.module.js serves ../../web/dist, i.e. /app/web/dist.
COPY --from=build /app/api/dist api/dist
COPY --from=build /app/web/dist web/dist
COPY api/docker-start.sh api/

# Lambda starts every executable in /opt/extensions next to the app. The adapter turns each
# Lambda event into a normal HTTP request to localhost:8080 and the answer back into a Lambda
# response, so NestJS runs unchanged. Outside Lambda (docker run, CI) nothing starts it: the
# image behaves exactly as before.
COPY --from=lambda-adapter /lambda-adapter /opt/extensions/lambda-adapter

# Never run as root: if someone breaks into the process, they are an ordinary user who cannot
# change the system, install tools or rewrite the app's own files (owned by root, read-only here).
# Lambda goes further: it runs the image as its own unprivileged user, on a read-only file system.
USER node
WORKDIR /app/api
EXPOSE 8080
CMD ["./docker-start.sh"]
