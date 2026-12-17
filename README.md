# SecureScan

SecureScan grades a website's security headers from A to F and turns an `npm audit` report into a
readable summary, and it is built to be as safe as the advice it gives.

- **Live:** _the link goes here after the first deploy ([`docs/deploy.md`](docs/deploy.md))_
- **Demo login (viewer, 3 scans a day, no uploads):** _email and password go here after the
  production seed_

![The scan result for github.com: grade B, 80/100, one card per check](docs/images/scan-result.png)

| Dashboard                                                                            | npm audit report                                                                                           |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| ![The dashboard with three recent scans and their grades](docs/images/dashboard.png) | ![An uploaded npm audit report: a bar chart by severity and a package table](docs/images/audit-report.png) |

## Features

- **Header scan:** enter a URL and get a grade (A–F), a score out of 100, and one card per check
  (CSP, HSTS, framing, `nosniff`, Referrer-Policy, Permissions-Policy, cookie flags, server version)
  with a plain-language explanation and a fix tip.
- **SSRF-safe fetching:** the scanner refuses private, loopback, link-local and cloud metadata
  addresses, also through DNS tricks and redirects.
- **npm audit reader:** upload `npm audit --json`, see a severity chart and a sortable package
  table. Only a summary is stored, never the file.
- **Accounts and roles:** admin, member and viewer. Everyone sees only their own scans and reports.
- **Admin page:** change roles (never the last admin) and read the audit log of security events.
- **Our own grade:** SecureScan's own production headers score A (100/100) on its own grader, and a
  test checks it on every run.

## Architecture

```mermaid
flowchart LR
  browser["Browser"]
  furl["Lambda Function URL (HTTPS)"]

  subgraph lambda["AWS Lambda: one container image, one origin"]
    adapter["Lambda Web Adapter"]
    vue["Vue 3 app (static files)"]
    api["NestJS API /api"]
    guard["SSRF guard"]
    adapter --> vue
    adapter --> api
    api --> guard
  end

  db[("Neon PostgreSQL (Frankfurt)")]
  ssm["SSM Parameter Store: DATABASE_URL, SESSION_SECRET"]
  sites["Outside websites"]
  private["Private and AWS internal: 10.x, 127.0.0.1:9001, 169.254.169.254, 169.254.170.2, ..."]

  browser -- "HTTPS, session cookie" --> furl
  furl --> adapter
  api -- "Prisma, TLS" --> db
  ssm -. "read at start" .-> api
  guard -- "headers only" --> sites
  guard -. "blocked" .-x private
```

The browser only ever talks to one origin, so there is no CORS configuration anywhere. The same
image runs locally with `docker run`; on Lambda the adapter turns each request into a normal HTTP
call to NestJS. GitHub Actions deploys on every push to `main`, after lint, tests and `npm audit`
pass, and signs in to AWS without a stored key (GitHub OIDC → a short-lived IAM role).

## Tech stack

| Part     | Choice                                                                                       |
| -------- | -------------------------------------------------------------------------------------------- |
| Frontend | Vue 3, Vite, TypeScript, Vue Router, Pinia, Axios                                            |
| Backend  | NestJS, TypeScript, Zod, Helmet, argon2                                                      |
| Database | PostgreSQL 16 through Prisma (Neon in production, Docker locally)                            |
| Tests    | Vitest (unit, both apps), Supertest (API against a real test database), Playwright (browser) |
| Linting  | oxlint, ESLint, Prettier                                                                     |
| Hosting  | AWS Lambda (Function URL), ECR, SSM Parameter Store, GitHub Actions                          |

## Run it locally

Requires Node 22 (`nvm use`) and Docker.

```sh
cp .env.example .env            # database credentials for docker compose
cp api/.env.example api/.env    # DATABASE_URL must match the credentials above; set SESSION_SECRET
npm install
docker compose up -d            # PostgreSQL on 127.0.0.1:5432
npm run db:migrate -w api       # create the tables
npm run db:seed -w api          # admin + viewer accounts (set SEED_* in api/.env first)
npm run dev                     # web on http://localhost:5173, API on http://127.0.0.1:3000
```

Open http://localhost:5173 and sign in with a seeded account, or create one on the register page.

### Production mode, locally

```sh
npm run build
npm run start:prod              # http://127.0.0.1:3000: the app and /api on one origin
docker build -t securescan .    # the production image (for Lambda: see docs/deploy.md)
```

### Commands

| Command                     | What it does                                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `docker compose up -d`      | Start PostgreSQL                                                                                     |
| `npm run db:migrate -w api` | Apply database migrations                                                                            |
| `npm run db:seed -w api`    | Create the admin and viewer accounts from `api/.env`                                                 |
| `npm run dev`               | Start web and API together                                                                           |
| `npm run build`             | Build both apps                                                                                      |
| `npm run start:prod`        | Run the production build: one server, one port, full security headers                                |
| `npm run lint`              | Lint and format-check both apps                                                                      |
| `npm test`                  | Run all unit tests (no database needed)                                                              |
| `npm run test:e2e`          | Build, then API tests (separate test database) and Playwright against the dev and production servers |
| `npm run format`            | Format everything with Prettier                                                                      |

Deploying to AWS Lambda, step by step: [`docs/deploy.md`](docs/deploy.md).

## Security

| Threat               | Where it could happen                     | How SecureScan stops it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SSRF**             | The scanner fetching URLs                 | Only `http`/`https` on ports 80 and 443, no `user:pass@`. Every DNS answer is checked, and any address that is not public unicast is refused (private, loopback, link-local such as `169.254.169.254`, IPv4-mapped IPv6, …), which covers AWS's own internal endpoints too: the Lambda Runtime API on `127.0.0.1:9001` and the credentials endpoint `169.254.170.2`. The connection is pinned to the checked IP, so DNS rebinding cannot swap it. Redirects are followed by hand (at most 3), each one checked again. 5-second timeout, and the body is never read. [`ssrf-guard.ts`](api/src/scanner/ssrf-guard.ts)                                                                                             |
| **XSS**              | Showing scanned headers and package names | No `v-html` anywhere: header values, cookie names and package names are shown as `{{ }}` text, which Vue escapes. A strict CSP (`script-src 'self'`, no inline scripts) blocks injected scripts even if a bug slipped through. [`ScanResultPage.vue`](web/src/pages/ScanResultPage.vue), [`PackageTable.vue`](web/src/components/PackageTable.vue), [`security-headers.ts`](api/src/security-headers.ts)                                                                                                                                                                                                                                                                                                         |
| **CSRF**             | Every form                                | The session cookie is `SameSite=Lax`, so other sites' POSTs arrive without it. Every POST, PATCH and DELETE must also carry an `X-CSRF-Token` header that matches the session (compared in constant time); another site cannot read the token. [`csrf.guard.ts`](api/src/auth/csrf.guard.ts), [`interceptors.ts`](web/src/api/interceptors.ts)                                                                                                                                                                                                                                                                                                                                                                   |
| **Session theft**    | Login                                     | The session id is 32 random bytes in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie: JavaScript cannot read it, and it never goes over plain HTTP. Nothing is stored in `localStorage`. The database keeps only an HMAC of the token, so a database leak gives no usable sessions. A new token on every login (no session fixation), 30-minute idle and 8-hour absolute limits. [`session-cookie.ts`](api/src/auth/session-cookie.ts), [`session.service.ts`](api/src/auth/session.service.ts), [`session-token.ts`](api/src/auth/session-token.ts)                                                                                                                                                              |
| **IDOR**             | `/scans/:id`, `/audits/:id`               | Every lookup filters by `id` **and** `userId` (admins excepted) through one helper. Someone else's record gets the same 404 as one that does not exist, so ids cannot be probed. [`ownership.ts`](api/src/auth/ownership.ts), [`scans.service.ts`](api/src/scans/scans.service.ts), [`audits.service.ts`](api/src/audits/audits.service.ts)                                                                                                                                                                                                                                                                                                                                                                      |
| **Brute force**      | Login                                     | 5 login attempts a minute per IP (3 registrations an hour), counted in PostgreSQL so every server instance shares one count and a restart doesn't reset it. On Lambda the IP is the one AWS saw, never a client-supplied `X-Forwarded-For`. Passwords are hashed with argon2id. Unknown emails still run a password check against a dummy hash and get the same message, so response time and text do not reveal who has an account. [`rate-limit.ts`](api/src/common/rate-limit.ts), [`rate-limit-storage.ts`](api/src/common/rate-limit-storage.ts), [`lambda-client-ip.ts`](api/src/common/lambda-client-ip.ts), [`auth.service.ts`](api/src/auth/auth.service.ts), [`password.ts`](api/src/auth/password.ts) |
| **Open redirect**    | `/login?redirect=`                        | After login the app only goes to a path inside itself. `//evil.example`, `/\evil.example`, `https://…` and tab or newline tricks all fall back to `/`; the browser's own URL parser makes the final decision. [`safeRedirect.ts`](web/src/router/safeRedirect.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Malicious upload** | npm audit upload                          | Checked in order, after sign-in, CSRF, role and rate limit: size (1 MB, read in memory, never written to disk → 413), JSON (→ 400), then a strict schema (npm audit v2, at most 5000 packages → 400). Only a summary is stored, built with `Object.values`, so a package called `__proto__` stays harmless. Error messages never echo the file. [`audits.controller.ts`](api/src/audits/audits.controller.ts), [`audit-parser.ts`](api/src/audits/audit-parser.ts)                                                                                                                                                                                                                                               |
| **Leaked secrets**   | Code and deploy                           | Every `.env` file is git-ignored and kept out of the Docker image; only `.env.example` files are committed. Production secrets live encrypted in SSM Parameter Store, readable only by the function's own role, and never in its environment variables. GitHub Actions signs in to AWS with short-lived tokens (OIDC), so no access key exists. The API refuses to start with a missing or short `SESSION_SECRET`, and logs never contain passwords, tokens or session ids. [`.gitignore`](.gitignore), [`.dockerignore`](.dockerignore), [`deploy.yml`](.github/workflows/deploy.yml), [`ssm-secrets.ts`](api/src/config/ssm-secrets.ts), [`env.ts`](api/src/config/env.ts)                                     |

More hardening: Helmet security headers (CSP, HSTS, `nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, `Permissions-Policy`), a 10 kB JSON-only request body limit, input
validation with Zod on every endpoint, a non-root container, and `npm audit` in CI.

## How this was built

Built with Claude Code as an assistant; every phase was reviewed by me. The phase notes are in
[`docs/phases/`](docs/phases/), with a one-page overview in
[`docs/phases/summary.md`](docs/phases/summary.md).
