# CLAUDE.md — SecureScan

SecureScan is a Vue 3 web app that grades a website's security headers and reads `npm audit`
reports. It is Ermir's portfolio project for a Frontend Developer role with a cybersecurity
focus, so **security decisions matter more than features**, and Ermir must be able to explain
every line in an interview.

## How we work: one phase at a time

The build is split into 9 phases (0–8). The phase prompts live in `docs/phases/phase-N.md`.

1. Build **only** the phase you were asked to build. Never start the next phase.
2. When the phase is done, run lint and all tests, fix what fails, then write
   `docs/phases/phase-N-review.md` (format below) and make one local commit:
   `feat: phase N <short name>` (`chore:` for phase 0).
3. **Do not push.** Ermir reviews and pushes himself.
4. **Stop and wait.** End your reply with: "Phase N is ready for review." Do nothing else until
   Ermir approves.
5. If something in a phase prompt is unclear or looks unsafe, ask before building it.

### The review file (`docs/phases/phase-N-review.md`)

Ermir learns best from simple explanations with small examples, not dense text. Write it that way:

- **What I built**: 3–6 bullets.
- **How to run it**: exact commands.
- **Files to read first**: the 3–5 most important files, one line each on what they do.
- **Security decisions**: for each one, what the risk is, what the code does about it,
  and a one-line simple example (e.g. "If someone sends `http://169.254.169.254`, the scanner
  refuses it because…").
- **Review closely**: the exact functions or lines that are likely interview questions.
- **Test results**: what was tested and the result.
- **Open questions**: anything Ermir should decide.

## Stack

| Part | Choice |
| --- | --- |
| Repo | One git repo, npm workspaces: `web/` and `api/` |
| Node | 22 (`.nvmrc`) |
| Frontend | Vue 3 + Vite + TypeScript, Vue Router, Pinia, Axios |
| Frontend tests | Vitest (unit), Playwright (end-to-end) |
| Linting | oxlint + ESLint + Prettier, same setup in both apps |
| Backend | NestJS + TypeScript |
| Database | PostgreSQL 16 via Prisma |
| Local DB | `docker-compose.yml`, port bound to `127.0.0.1` only |
| Backend tests | Vitest + Supertest |
| Production | One AWS Lambda function (container image + Lambda Web Adapter, Function URL): NestJS serves the built Vue files and `/api` (phase 7b) |

Ports in development: web `5173`, API `3000`, database `5432`, all bound to `127.0.0.1`.
The Vite dev server proxies `/api` to `http://127.0.0.1:3000`, so the browser always sees **one
origin**. No CORS configuration anywhere.

## Security rules (always, in every phase)

- **No secrets in code or git.** Use `.env` (git-ignored) and commit only `.env.example`.
- **Validate every input on the API** (Zod or class-validator), even if Vue already checked it.
- **Sessions live in an httpOnly cookie.** Never put a token in `localStorage`,
  `sessionStorage` or a JS-readable cookie.
- **Never use `v-html`** with data from users or scanned sites. Show it as `{{ }}` text.
- **Access rules live on the API.** Hiding something in Vue is only for comfort.
- **Ownership on every record**: query by `id` and `userId` together; answer 404 when it is
  not theirs.
- **Database access only through Prisma**: no raw SQL built from strings.
- **Errors never leak internals**: no stack traces, tokens, emails or SQL in responses.
- **Logs never contain passwords, tokens or session ids.**
- TypeScript `strict` everywhere; no `any`.

## Code style

- Small, readable functions with clear names. Comments explain **why**, not what.
- Keep dependencies few; explain in the review file why each new one was added.
- Prettier, oxlint and ESLint must pass.

## Commands (keep this list up to date)

| Command | What it does |
| --- | --- |
| `docker compose up -d` | Start PostgreSQL |
| `npm run db:migrate -w api` | Apply database migrations (creates new ones after a schema change) |
| `npm run db:seed -w api` | Create the admin and viewer accounts from `api/.env` |
| `npm run dev` | Start web and API together |
| `npm run build` | Build both apps (`web/dist`, `api/dist`) |
| `npm run start:prod` | Production mode: NestJS serves the built Vue app and `/api` on one port (after `npm run build`) |
| `docker build -t securescan .` | Build the production image (deploying: `docs/deploy.md`) |
| `npm run lint` | Lint both apps |
| `npm test` | Run all unit tests (no database needed) |
| `npm run test:e2e` | Builds, then API tests against a separate test database (`TEST_DATABASE_URL`), Playwright against the dev server, and Playwright against the production server (needs `docker compose up -d`) |
