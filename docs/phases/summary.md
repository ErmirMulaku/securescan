# SecureScan: how it was built

SecureScan was built in 9 phases, plus phase 7b, which moved the deploy from Google Cloud to AWS. Each phase had a prompt (`phase-N.md`), was built with Claude
Code, and was reviewed by me before the next one started. Each review file explains what was built,
the security decisions with small examples, and the test results.

**Phase 0: project setup** ([review](phase-0-review.md)). One repository with two npm workspaces,
`web/` (Vue 3) and `api/` (NestJS), started together with `npm run dev`. PostgreSQL 16 runs in
Docker, bound to `127.0.0.1` only, and the API also listens on `127.0.0.1`, so nothing is reachable
from other machines in development. The API checks its settings with Zod at startup and refuses to
start if one is missing. A `/api/health` endpoint and a home page that shows whether the API is up
proved the whole chain worked. Tests were split into `npm test` (no database) and `npm run test:e2e`.

**Phase 1: pages, router and layout** ([review](phase-1-review.md)). All Vue pages with fake data,
two layouts, a Pinia store and a router guard. The guard sends signed-out users to
`/login?redirect=…`, and `safeRedirect` makes sure that redirect can only point inside the app (no
open redirect). The fake scan result included an XSS payload on purpose, to show that `{{ }}` text
keeps it harmless.

**Phase 2: secure login** ([review](phase-2-review.md)). Real accounts: register, login, logout and
`/me`. Passwords are hashed with argon2id, and the session is a random token in an `HttpOnly`,
`SameSite=Lax` cookie, with only a hash of it in the database. A global auth guard protects every
route unless it is marked public, a CSRF guard checks an `X-CSRF-Token` header on every change, and
login is limited to 5 attempts a minute. The Vue store moved from fake data to the real API.

**Phase 3: header scanner and SSRF protection** ([review](phase-3-review.md)). The core feature. The
SSRF guard checks every URL before the server fetches it: scheme, port, every DNS answer, a
connection pinned to the checked address, and each redirect again. A pure grader turns the response
headers into a score, a grade and one card per check, with plain-language explanations. Scans are
saved per user, and the dashboard lists them.

**Phase 4: npm audit upload** ([review](phase-4-review.md)). Upload an `npm audit --json` report and
see a severity chart and a sortable package table. The file goes through three checks (size, JSON,
schema) and is never saved: only a short summary is stored. The chart is plain SVG, so no chart
library was added.

**Phase 5: roles, ownership and audit log** ([review](phase-5-review.md)). Three roles: admin,
member and viewer. Every `:id` lookup goes through one ownership helper and answers 404 for
someone else's record. Viewers get 3 scans a day and no uploads. Admins can change roles (never
their own, never the last admin) and read an audit log of security events. The e2e tests moved to a
separate test database.

**Phase 6: hardening and tests** ([review](phase-6-review.md)). In production NestJS serves the
built Vue app and the API from one origin. Helmet adds a strict CSP and the other security headers,
and SecureScan's own grader rates SecureScan A (100/100). `npm audit` was brought to zero high or
critical findings, and Playwright tests the production build, failing on any CSP violation.

**Phase 7: deploy to Google Cloud Run** ([review](phase-7-review.md)), later replaced by phase 7b. A multi-stage Docker image
that runs as a non-root user, a GitHub Actions workflow that tests and then deploys on every push to
`main`, and a step-by-step guide. GitHub signs in to Google with
Workload Identity Federation (no key file), secrets live in Secret Manager, and each service account
has only the permissions it needs. `SESSION_SECRET` became the key for hashing session tokens.

**Phase 7b: move the deploy to AWS Lambda** ([review](phase-7b-review.md)). The same image now
runs on AWS Lambda behind a Function URL, through the Lambda Web Adapter, and still runs locally
with `docker run`. The two secrets moved to SSM Parameter Store, read at start-up before the Zod
check, and GitHub deploys through OIDC and an IAM role limited to one repository and one function
([`docs/deploy.md`](../deploy.md)). Checking the plan found that a Function URL passes a client's own
`X-Forwarded-For` through, so the API reads the client IP from the adapter's request context
instead. Tests also prove the SSRF guard refuses AWS's internal endpoints. After the first review, the login and register counters moved to PostgreSQL, so every Lambda instance shares one count, and idle database connections now close after 2 seconds on Lambda.

**Phase 8: README and documentation** ([review](phase-8-review.md)). The README with screenshots, an
architecture diagram and a security table that links every threat to the code that stops it, and
this summary.
