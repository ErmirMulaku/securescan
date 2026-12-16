# Phase 6 review: hardening and tests

## What I built

- **One server, one origin:** in production NestJS serves `web/dist` (`@nestjs/serve-static`).
  - Vue routes fall back to `index.html`, and `/api` is excluded, so an unknown `/api/...` gets a JSON 404.
  - New root scripts: `npm run build` and `npm run start:prod`.
- **Security headers (Helmet)** on every response: the exact CSP from the prompt, HSTS (production only), `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `X-Frame-Options: DENY`. No `X-Powered-By` and no `Server` header.
- **Our own grader rates us A (100/100).** An API test grades the production server's `/` response with the phase 3 grader.
- **`TRUST_PROXY`** (off by default; a number of proxy hops, never "true"), and **`NODE_ENV`**: `production` always sets the `Secure` cookie flag, sends HSTS and serves the Vue build.
- **`npm audit`: no high or critical findings.** The 3 high findings were one bug (`effect` ReDoS, inside the Prisma CLI), fixed with an npm override to the patched version.
- **Playwright against `npm run start:prod`:** register, log in, dashboard, a mocked scan, every page, log out, Back. It fails on any CSP violation or console error.

## How to run it

```sh
npm run build
npm run start:prod                 # http://127.0.0.1:3000, the app and the API on one port
curl -sI http://127.0.0.1:3000/    # see the headers
npm run lint && npm test
npm run test:e2e                   # now: build → API e2e → Playwright (dev) → Playwright (production)
npm audit --audit-level=high       # exits 0
```

## Files to read first

| File | What it does |
| --- | --- |
| `api/src/security-headers.ts` | The CSP, HSTS, Referrer-Policy, Permissions-Policy (Helmet) |
| `api/src/app.factory.ts` | Body limit, `x-powered-by` off, `trust proxy`, `/api` no-store |
| `api/src/app.module.ts` | Serving `web/dist` in production, `/api` excluded, cache rules |
| `api/test/production.e2e-spec.ts` | The self-grade test and the production behaviour |
| `web/e2e/prod/full-flow.spec.ts` | The whole user journey against the production server |

## Security decisions

### The CSP, one line per directive

`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`

| Directive | What it allows | What it stops |
| --- | --- | --- |
| `default-src 'self'` | Our own origin, for anything not listed below | A forgotten resource type loading from anywhere |
| `script-src 'self'` | Only `.js` files from our origin | **XSS:** an injected `<script>alert(1)</script>`, an `onerror=` attribute, `javascript:` links, `eval()` |
| `style-src 'self'` | Only `.css` files from our origin | Injected `<style>` blocks and `style="…"` attributes (CSS can leak data and fake UI) |
| `img-src 'self' data:` | Our images and `data:` URIs | Images used to send stolen data to `evil.example/?c=…` |
| `connect-src 'self'` | `fetch`/Axios only to our own API | Injected code sending data to another server |
| `font-src 'self'` | Our fonts only | Fonts from third parties (tracking) |
| `object-src 'none'` | Nothing | Old plugin content (`<object>`, `<embed>`), a classic XSS route |
| `frame-ancestors 'none'` | No site may frame us | **Clickjacking** (same as `X-Frame-Options: DENY`, which is also sent for older browsers) |
| `base-uri 'self'` | `<base href>` only to our origin | An injected `<base href="https://evil.example/">` that would redirect every relative URL |
| `form-action 'self'` | Forms submit only to us | An injected form posting a password to another site |

`upgrade-insecure-requests` is deliberately **not** included (Helmet adds it by default, so I turned off its defaults). On `http://localhost` it would make the browser try `https://localhost` and break `npm run start:prod`. On Cloud Run everything is HTTPS anyway, and HSTS covers that.

### How Vue works without inline scripts (no `unsafe-inline` needed)

- **Vite builds plain files.** `web/dist/index.html` contains exactly one `<script type="module" src="/assets/index-….js">` and one `<link rel="stylesheet" href="/assets/index-….css">`. There's no inline code, so `script-src 'self'` is enough.
- **Templates are compiled at build time.** Vue's template compiler runs inside Vite, and the browser gets render functions. The runtime never calls `eval` or `new Function`, so `'unsafe-eval'` isn't needed either.
- **Scoped styles are extracted into `.css` files** (one per page chunk), so `style-src 'self'` is enough. The app uses `:class`, never `:style`, and the SVG chart sets attributes (`height`, `y`, `fill` via CSS classes), not `style="…"`.
- **The dev-only Vue DevTools plugin** never reaches the build.
- **Proof:**
  - The production Playwright test counts inline `<script>`, `<style>` and `style=""` attributes in the live page: 0, 0, 0.
  - It records every console error while using every page: none.
  - On the real stack (seeded admin, real GitHub scan, real audit upload, admin page, 404 page, register page): no CSP violations.
  - Setting `style-src 'none'` on purpose made the test fail.

### Why the body size limit and "forbid non-whitelisted" matter

- **Body limit (10 KB, the prompt allows up to 100 KB):**
  - The server parses JSON **into memory** before any validation runs. Without a limit, a 500 MB `{"password": "aaaa…"}` would cost memory and CPU on every request, a cheap denial of service. It would also make argon2 hash a huge string.
  - With the limit, Express stops reading at 10 KB and answers **413** before parsing.
  - Why 10 KB: our biggest real body is a scan URL (2048 characters, about 2 KB). The upload route has its own 1 MB Multer limit.
- **Unknown fields refused ("forbidNonWhitelisted"):**
  - Mass assignment: if a body like `{"email": …, "password": …, "role": "ADMIN"}` were passed through to Prisma, the extra field could set the role. Rejecting unknown fields (instead of silently ignoring them) also exposes a client bug immediately.
  - **How it's done here:** the prompt names Nest's `ValidationPipe` (`whitelist` + `forbidNonWhitelisted`). That pipe works with `class-validator` DTO classes, and this project validates with **Zod** (allowed by `CLAUDE.md`). Every body and query schema is a `z.strictObject`, which is the same rule: unknown keys → 400. A global `ValidationPipe` would have nothing to check and would add two dependencies.
  - To give the same "everywhere" guarantee, a new e2e test sends an extra `isAdmin` field to **every** route that reads a body or a query string (register, login, scan, role change, and the four lists) and expects 400 from each. See open question 1.

### Why `TRUST_PROXY` must be off unless a trusted proxy is in front

- **The header is client-written.** `X-Forwarded-For` is just a request header. **Any client can write anything in it.** A proxy (like Cloud Run's front end) *appends* the real client IP; without a proxy there's nobody to append anything.
- **If the server trusted it with no proxy in front**, an attacker would send `X-Forwarded-For: 1.2.3.<n>` with a new `n` on every request:
  - **Rate limits** would see a "new client" each time: unlimited password guessing.
  - **The audit log** would record made-up IPs, hiding the attacker.
- **Off (default):** `req.ip` is the address of the TCP connection, which can't be faked. **On (`TRUST_PROXY=1` on Cloud Run, phase 7):** Express takes the client IP from the **last** hop the proxy added, and ignores anything the client put before it.
- **The value is a number of hops, never `true`:** `true` would trust the *first* address in the header, which the client controls. The env check refuses `true`, `0` and anything that isn't 1–5.
- **Proof (e2e):**
  - Off: 5 wrong logins with 5 different fake `X-Forwarded-For` values, then the 6th gets **429** anyway, and the audit log has the real address.
  - On: two clients behind the "proxy" get separate limits and separate log entries.
  - Hard-coding `trust proxy = true` makes 2 tests fail.

### Smaller decisions

- **HSTS only in production.** Browsers remember it for a year; sent from a dev machine it could pin `localhost` to HTTPS. (Browsers ignore it over plain HTTP anyway.)
- **`Secure` cookie whenever `NODE_ENV=production`**, even if `COOKIE_SECURE=false` (a test proves it). `COOKIE_SECURE` still exists for development. Chrome treats `127.0.0.1` as a secure context, so the production Playwright test can log in over `http://127.0.0.1` with a `Secure` cookie.
- **Caching:**
  - `/assets/*` (content-hashed names): one year, `immutable`;
  - `index.html`: `no-cache` (always rechecked, so a deploy reaches everyone);
  - `/api/*`: `no-store` (personal data, never cached).

  Before this phase the `no-store` middleware covered every response, which would have disabled asset caching in production.
- **Extra Helmet defaults kept:** `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `X-Permitted-Cross-Domain-Policies: none` and `X-DNS-Prefetch-Control: off`, plus `X-XSS-Protection: 0`, which switches off an old browser filter that itself caused bugs.

### Dependencies: `npm audit`

| Before | After |
| --- | --- |
| 3 high, 5 moderate, 1 low | **0 high, 0 critical**, 5 moderate, 1 low |

- **The 3 high findings were one bug:** `effect` ≤ 3.22.0, a ReDoS (regex denial of service) in `Schema.TemplateLiteral`. It's pulled in by `@prisma/config` (part of the Prisma **CLI**, a dev tool), which pins `effect` to exactly 3.20.0.
- **npm's suggested fix was wrong:** `npm audit fix --force` would **downgrade Prisma to 6.12.0**, a major version backwards.
- **What I did:** a root `overrides: { "effect": "3.22.6" }`, the patched release in the same major version. Then:
  - a clean `npm ci` from the new lockfile;
  - `prisma generate`, `migrate status`, `migrate deploy` (in the e2e setup) and the seed all still work;
  - every test passes.
- **How I got there:** it took a few tries. npm doesn't apply an override to a package the lockfile already pins, and `npm update effect` was what finally rewrote the lock entry.
- **Remaining 5 moderate + 1 low:** all in test and CLI tools (`@vue/test-utils` → `js-beautify` → `glob`/`minimatch`/`editorconfig`, and `@nestjs/cli` → `minimatch`). None ship to users or run in the server. Their "fixes" are major-version changes to test tooling, and the phase only requires high and critical. Open question 3.

## Review closely

- `api/src/security-headers.ts`: the `CONTENT_SECURITY_POLICY` object, `useDefaults: false`, and the production-only HSTS.
- `api/src/app.factory.ts`: `useBodyParser('json', { limit })`, `app.disable('x-powered-by')`, `app.set('trust proxy', env.TRUST_PROXY)`, and `no-store` scoped to `/api`.
- `api/src/config/env.ts`: the `TRUST_PROXY` schema (why `'true'` is refused).
- `api/src/app.module.ts`: `ServeStaticModule` only in production, `exclude: ['/api/{*rest}']`, `setHeaders`.
- `api/src/auth/session-cookie.ts`: `secure: env.NODE_ENV === 'production' || env.COOKIE_SECURE`.
- `api/test/production.e2e-spec.ts`: the self-grade test (it also requires *every* check to pass, not just grade A).
- `api/test/request-limits.e2e-spec.ts`: the unknown-field sweep and the two `TRUST_PROXY` cases.
- Root `package.json`: `overrides`.

## Test results

| Suite | Result |
| --- | --- |
| `npm run lint` (oxlint + ESLint + Prettier, both apps) | ✅ passes |
| Type-check (`vue-tsc --build`, `tsc --noEmit`) | ✅ passes |
| `npm audit --audit-level=high` | ✅ exit 0 (0 high, 0 critical) |
| `npm test` with PostgreSQL **stopped** | ✅ 122 web + 190 API (new: `NODE_ENV`, `TRUST_PROXY` env rules) |
| `npm run test:e2e` (build first) | ✅ 91 API + 14 Playwright (dev) + 2 Playwright (production) |
| ↳ **Self-grade: production `/` → grade A, 100/100, every check "pass"** | ✅ |
| ↳ Exact CSP, HSTS, Referrer-Policy, Permissions-Policy, nosniff; **no X-Powered-By, no Server** on `/`, `/api/health` and a 404; Vue route → `index.html`; unknown `/api` → JSON 404; cache rules; **Secure cookie in production even with `COOKIE_SECURE=false`**; dev: no HSTS, no `web/dist` | ✅ 7 |
| ↳ **Body over the limit → 413**; normal body OK; **extra field on all 8 body/query routes → 400**; **`TRUST_PROXY` off: faked IPs still hit 429**, log has the real IP; on: per-client limits and IPs | ✅ 6 |
| ↳ **Playwright production:** register → dashboard → `sid` is `httpOnly` + `secure` + `Lax`, not in `document.cookie` → log out/in → mocked scan → result → audits → `/admin` as member → `/` → 404 page → log out → **Back shows Sign in** → **no console errors or CSP violations**; live page has 0 inline scripts, styles and style attributes | ✅ 2 |

**Mutation checks:**

| Broken on purpose | Tests that failed |
| --- | --- |
| `'unsafe-inline'` added to `script-src` | 2 (self-grade, exact CSP) |
| `trust proxy` always `true` | 2 |
| `style-src 'none'` (stylesheets blocked) | the production Playwright flow |

**On the real stack** (`npm run start:prod` with your dev database, seeded admin, real Chromium):

- `curl -I /`: every header above, `Cache-Control: no-cache`; `/assets/…js` → `immutable`; `/api/health` → `no-store`; `/scans/abc` → `index.html`; `/api/nope` → JSON 404. ✅
- Pages visited: `/login /  /scans/new /scans/:id /audits /audits/:id /admin /nope /register`. A real GitHub scan (B, 80/100) and a real upload of this project's audit report (now 0 high). **No console errors or CSP violations.** ✅

## Changes outside the phase prompt

- **Body limit 10 KB instead of 100 KB** (stricter; the prompt says "at most 100 KB").
- **No global `ValidationPipe`:** Zod strict schemas plus a sweep test instead (open question 1).
- **`npm run test:e2e` now runs `npm run build` first**, then the production Playwright suite (`web/playwright.prod.config.ts`, port 3100, the test database).
- **`TRUST_PROXY` takes a hop count** (1–5) rather than true/false, so it can never trust the client-controlled part of the header.

## Open questions

1. **`ValidationPipe` vs Zod:** keep Zod strict schemas plus the sweep test (my recommendation, no new dependencies), or add `class-validator`/`class-transformer` and a global `ValidationPipe` as written in the prompt?
2. **10 KB vs 100 KB body limit:** keep the stricter 10 KB?
3. **Moderate/low `npm audit` findings in test tools:** leave them until their maintainers ship fixes within the current major versions, or plan a test-tooling upgrade?
4. **Still open from earlier phases:**
   - phase 1: focus after navigation;
   - phase 3: certificate errors, long CSP values;
   - phase 4: Multer messages;
   - phase 5: audit-log fail-open, an admin "all scans" list, the UTC day.

## Dependencies added

| Package | Why |
| --- | --- |
| `helmet` (api) | Required by the prompt: sets and maintains the security headers |
| `@nestjs/serve-static` (api) | Required by the prompt: NestJS serves `web/dist` |
| `overrides.effect = 3.22.6` (root) | Not a new dependency: forces the patched version of a transitive one (see above) |
