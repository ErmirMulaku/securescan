# Phase 0 review: project setup

## What I built

- One git repo with npm workspaces: `web/` (Vue 3) and `api/` (NestJS), started together with `npm run dev`.
- `GET /api/health`: runs `SELECT 1` through Prisma and answers `{ "ok": true, "db": "up" }`, or `503 { "ok": false, "db": "down" }`.
- A home page that calls the health endpoint and shows **API connected** or **API not reachable**.
- A Zod check of `DATABASE_URL`, `PORT` and `HOST` at startup: the API refuses to start if one is missing or wrong.
- The API listens on `127.0.0.1` by default, so it is not reachable from other machines in development.
- `docker-compose.yml` with PostgreSQL 16, published on `127.0.0.1` only.
- Same tooling in both apps: Vitest for tests, oxlint + ESLint + Prettier for lint.
- Tests split in two: `npm test` (unit, no database: 3 web + 8 API) and `npm run test:e2e` (3 API tests against PostgreSQL + 2 Playwright).

## How to run it

```sh
nvm use                          # Node 22
cp .env.example .env             # then change the password
cp api/.env.example api/.env     # same password inside DATABASE_URL
npm install                      # also runs `prisma generate`
docker compose up -d
npm run dev                      # open http://localhost:5173
npm run lint
npm test                         # unit tests, no database needed
npm run test:e2e                 # API against PostgreSQL + Playwright (first time: npx playwright install chromium)
```

## Files to read first

| File | What it does |
| --- | --- |
| `api/src/config/env.ts` | Zod schema for the environment; error lists names, never values |
| `api/src/main.ts` | Loads `.env`, validates it, refuses to start if invalid, listens on `HOST` |
| `api/src/health/health.controller.ts` | The health check: `SELECT 1`, 200 or 503 |
| `web/vite.config.ts` | The `/api` proxy, the reason there is no CORS |
| `web/src/views/HomeView.vue` | Calls the API and shows the result as plain text |

## Security decisions

**1. One origin through the Vite proxy (no CORS)**

- Risk: CORS is easy to get wrong. A loose rule like `origin: *` with credentials lets other websites call the API as the logged-in user.
- What the code does: the browser only ever talks to `localhost:5173`. Vite forwards `/api/*` to `127.0.0.1:3000` on the server side. The browser sees one origin, so no CORS headers are needed and the API sends none. In production NestJS serves the Vue files itself (phase 7), so it stays one origin.
- Example: `fetch('/api/health')` from the page goes to `localhost:5173/api/health`. Vite passes it on to Nest, and the browser never knows port 3000 exists. A script on `evil.com` calling `localhost:3000` gets no `Access-Control-Allow-Origin` header, so the browser does not let it read the answer.

**2. Database port bound to `127.0.0.1`**

- Risk: `ports: "5432:5432"` publishes Postgres on **every** network interface. Anyone on the same café Wi-Fi could try passwords against it. Docker also writes its own firewall rules, which can bypass the OS firewall.
- What the code does: `'127.0.0.1:5432:5432'` publishes it on loopback only.
- Example: from your own laptop, `psql -h localhost` works. From another laptop on the Wi-Fi, `psql -h 192.168.1.20` gets "connection refused".

**3. API bound to `127.0.0.1` in development (`HOST`)**

- Risk: Nest's default `app.listen(3000)` listens on **all** interfaces. Anyone on the same Wi-Fi can call the API. Today that is only `/api/health`, but from phase 1 it will have login and user data.
- What the code does: `HOST` is validated by Zod as an IPv4 or IPv6 address and defaults to `127.0.0.1`. `main.ts` calls `app.listen(env.PORT, env.HOST)`. Production (Cloud Run, phase 7) sets `HOST=0.0.0.0` on purpose, because there the container must accept traffic from Google's front end.
- Why an IP only: a hostname like `example.com` is refused, so the bind address never depends on DNS.
- Example: `curl 127.0.0.1:3000/api/health` works. `curl 192.168.0.102:3000/api/health` (your LAN address) is refused.
- Side effect: the Vite proxy now targets `http://127.0.0.1:3000` instead of `localhost`. `localhost` can resolve to IPv6 `::1`, where nothing listens any more.

**4. Zod environment check at startup**

- Risk: a missing or typo'd variable lets the server start and then fail later in confusing ways, e.g. on the first request, or by quietly using a default like port 3000 or a wrong database.
- What the code does: `parseEnv()` checks that `DATABASE_URL` is a `postgres://` or `postgresql://` URL, `PORT` is an integer from 1 to 65535, and `HOST` is an IP address. If not, `main.ts` prints the problems and exits with code 1. The rest of the app gets the checked values through the `ENV` token and never reads `process.env` directly.
- Example: start with `PORT=99999` and the output is `PORT: Too big: expected number to be <=65535`, then exit 1. The error lists **names and reasons only**, because `DATABASE_URL` contains the password. A unit test checks that the password never appears in the message.

**5. `.gitignore` keeps secrets out**

```gitignore
.env
.env.*
!.env.example
```

- `.env` and every variant (`.env.local`, `.env.production`, …) are ignored, and only `.env.example` is allowed back in with `!`. The rules have no leading `/`, so they apply in every folder, including `api/.env`.
- Example: `git add -A` picks up `api/.env.example` but skips `api/.env`.

**6. Smaller decisions**

- **The health check never leaks internals.** On failure it logs only the error type (`PrismaClientKnownRequestError`), not the driver message, which can contain host and user names. The client only gets `{ ok: false, db: "down" }`.
- **`$queryRaw` with a tagged template.** `` $queryRaw`SELECT 1` `` is sent as a parameterized query. The unsafe form would be `$queryRawUnsafe('... ' + input)`, which the rules forbid.
- **3-second connection timeout** (`connectionTimeoutMillis`). If Postgres hangs instead of refusing, `/api/health` answers 503 instead of hanging every request.
- **No connection at startup.** Prisma connects on the first query, so the API boots and reports `db: down` instead of crash-looping.
- **`docker-compose.yml` uses `${POSTGRES_PASSWORD:?…}`.** Compose stops with an error if `.env` is missing, instead of starting Postgres with an empty password.
- **The page shows the status with `{{ }}`**, never `v-html`.

## Review closely

- `web/vite.config.ts`, the `server.proxy` block: why one origin means no CORS.
- `docker-compose.yml`, `'127.0.0.1:5432:5432'`: what happens without the `127.0.0.1:` part.
- `api/src/config/env.ts`, `parseEnv()`: why `safeParse` plus a message built from `issue.path` and `issue.message` (never `issue.input`).
- `api/src/main.ts`, the `try/catch` around `parseEnv`: why exit instead of falling back to defaults.
- `api/src/config/env.ts`, `HOST: z.union([z.ipv4(), z.ipv6()]).default('127.0.0.1')`: why loopback in development and `0.0.0.0` only in production.
- `api/src/health/health.controller.ts`, `check()`: `ServiceUnavailableException({ ok: false, db: 'down' })` sets the 503 status *and* the exact body.
- `api/src/app.module.ts`, `AppModule.forRoot(env)`: the module cannot be built without a validated env.
- `.gitignore`, the three `.env` lines.

## Test results

| Suite | Result |
| --- | --- |
| `npm run lint` (oxlint + ESLint + Prettier, both apps) | ✅ passes |
| Type-check (`vue-tsc`, `tsc --noEmit`) | ✅ passes |
| `npm test`, run with PostgreSQL **stopped** | ✅ passes |
| ↳ Web unit (Vitest): connected / not reachable / checking | ✅ 3/3 |
| ↳ API unit (Vitest): `parseEnv` valid, missing, wrong, `HOST` default / `0.0.0.0` / not an IP, no password leak | ✅ 8/8 |
| `npm run test:e2e`, run with PostgreSQL up | ✅ passes |
| ↳ API e2e (Supertest): 200 `db: up`, 503 when DB unreachable, `/health` without prefix is 404 | ✅ 3/3 |
| ↳ Web e2e (Playwright, API mocked): both states | ✅ 2/2 |

Checked by hand:

- API started with no env, and with a bad URL plus `PORT=99999`: exits with code 1 and a clear message, no password shown. ✅
- `npm run dev` with the DB down: `curl localhost:3000/api/health` and `curl localhost:5173/api/health` (through the proxy) both give `503 {"ok":false,"db":"down"}`. A real Chromium shows **API not reachable**. ✅
- With the DB up: `curl localhost:5173/api/health` gives `200 {"ok":true,"db":"up"}` and a real Chromium shows **API connected**. ✅
- `docker compose ps` shows the port as `127.0.0.1:5432->5432/tcp`. ✅
- `lsof` shows the API on `127.0.0.1:3000`. A request to the laptop's LAN address (`192.168.0.102:3000`) is refused, and the Vite proxy still answers `{"ok":true,"db":"up"}`. ✅
- ESLint really lints the API: it checks 14 files. ✅

## Decisions (open questions answered by Ermir)

1. **Vitest in both apps, and the same linter setup as `web/`.** `api/` now has oxlint + ESLint + Prettier, run through `run-s "lint:*"` like web. Jest is not used anywhere. `CLAUDE.md` is updated (stack table, code style, commands).
2. **Nest's telemetry stays removed.** The Nest CLI wired in `@nestjs/observe` (sends traces, logs and errors to an outside service) and `@nestjs/mau`, plus a generated `AGENTS.md`/`CLAUDE.md` telling AI agents to promote it. None of it is in the code or `package-lock.json`.
3. **Tests split.** `npm test` needs no database. `npm run test:e2e` runs the API tests against PostgreSQL, then Playwright.
4. **`HOST` added now**, default `127.0.0.1`, validated with Zod (security decision 3). Phase 7 sets `0.0.0.0`.

Still open:

- **Vitest versions differ:** web uses Vitest 5 (create-vue), api uses Vitest 4 (Nest CLI). Both work. Upgrading api to 5 is a small follow-up if you want one version.
- **Prisma's generated client** goes to `api/src/generated/prisma` (git-ignored, recreated by `npm install` through `postinstall`), so `nest build` compiles it with the rest of the code. No action needed, just so you know where it is.

## Dependencies added (beyond what create-vue and the Nest CLI install)

| Package | Why |
| --- | --- |
| `concurrently` (root) | `npm run dev` starts web and API in one terminal |
| `axios` (web) | Required by the stack; one shared instance in `src/api/http.ts` |
| `zod` (api) | Validates env now, request bodies in later phases |
| `prisma`, `@prisma/client` (api) | Required by the stack |
| `@prisma/adapter-pg` (api) | Prisma 7 talks to PostgreSQL through this driver adapter |
| `eslint`, `typescript-eslint`, `eslint-plugin-oxlint`, `eslint-config-prettier`, `@vitest/eslint-plugin`, `jiti`, `npm-run-all2` (api) | Same lint setup as web (decision 1). Same versions as web, so npm installs them once. `jiti` lets ESLint read `eslint.config.ts`. |

`.env` loading uses Node's built-in `process.loadEnvFile()`, so `dotenv` is not needed.
