# Phase 0 — Project setup

**Goal:** an empty app that runs: Vue, a NestJS API and PostgreSQL talking to each other, with
the home page showing "API connected".

Read `CLAUDE.md` first and follow its rules. Build only this phase.

## Build

1. **Repo root**
   - `git init`, a root `package.json` with npm workspaces `web` and `api`.
   - `.gitignore` (node_modules, dist, coverage, `.env`, `.env.*` except `.env.example`),
     `.nvmrc` (22), `.editorconfig`, a short `README.md`.
   - Root scripts: `dev` (web and API together, e.g. with `concurrently`), `lint`, `test`.

2. **`web/`** — create with `create-vue`: TypeScript, Vue Router, Pinia, Vitest, Playwright,
   ESLint + Prettier.
   - Add Axios with one shared instance in `src/api/http.ts` (base URL `/api`).
   - Vite proxy: `/api` → `http://localhost:3000`.
   - Home page: call `GET /api/health` and show **"API connected"** or **"API not reachable"**.
   - Remove the create-vue demo content.

3. **`api/`** — create with the Nest CLI (npm, no git), TypeScript strict.
   - Global prefix `api`.
   - Environment variables validated at startup with Zod (`DATABASE_URL`, `PORT`); the app
     refuses to start if one is missing or wrong.
   - Prisma with PostgreSQL. No tables yet.
   - `GET /api/health` returns `{ "ok": true, "db": "up" }` after running `SELECT 1` through
     Prisma, or `{ "ok": false, "db": "down" }` with status 503.

4. **`docker-compose.yml`** — `postgres:16-alpine`, credentials from `.env`, a named volume, and
   the port published as `127.0.0.1:5432:5432` (not reachable from the network).

5. **`.env.example`** files for the root and `api/`, with placeholder values only.

## Tests

- API: an end-to-end test (Supertest) for `GET /api/health`.
- Web: a Vitest unit test for the home page showing both states (connected / not reachable),
  with the HTTP call mocked.

## Done when

- [ ] `docker compose up -d` and `npm run dev` start everything
- [ ] `http://localhost:5173` shows "API connected"
- [ ] Stopping the database makes the page show "API not reachable" and the API return 503
- [ ] `npm run lint` and `npm test` pass
- [ ] `git status` shows no `.env` file tracked
- [ ] `docs/phases/phase-0-review.md` written, one local commit made, nothing pushed

## Review closely (put these in the review file)

- The Vite proxy, and why one origin means no CORS.
- Why the database port is bound to `127.0.0.1`.
- The Zod environment check, and why the app should refuse to start without it.
- The `.gitignore` rules that keep secrets out of git.

When done, stop and write: "Phase 0 is ready for review."
