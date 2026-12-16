# Phase 6 — Hardening and tests

**Goal:** run SecureScan locally exactly as it will run in production (one server, one origin),
with strict security headers that SecureScan's own grader rates A.

Read `CLAUDE.md` first and follow its rules. Build only this phase.

## Build

1. **NestJS serves the built Vue app** in production mode (`@nestjs/serve-static`, serving
   `web/dist`, with `index.html` as the fallback for Vue routes and `/api` excluded).
   Root scripts: `npm run build` (both apps) and `npm run start:prod` (API serving the web build).

2. **Security headers with Helmet**, on every response:
   - CSP: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:;
     connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none';
     base-uri 'self'; form-action 'self'`. If the Vue build needs any change to this, explain
     why in the review file instead of adding `unsafe-inline`.
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains` (production only).
   - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
     `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
   - No `X-Powered-By`, no version in `Server`.

3. **Request limits**: JSON bodies at most 100 KB; a global `ValidationPipe` with
   `whitelist` and `forbidNonWhitelisted`.

4. **Proxy setting**: a `TRUST_PROXY` config value so rate limits see the real client IP behind
   Cloud Run (phase 7). Off by default.

5. **Cookies**: `Secure` is on whenever `NODE_ENV=production`.

6. **Dependencies**: run `npm audit` in both apps; fix every high and critical finding, or
   explain in the review file why one cannot be fixed yet.

7. **End-to-end test (Playwright)**, against `npm run start:prod`: register, log in, open the
   dashboard, open a scan page (mock the scan API response with `page.route`), log out, and check
   that the Back button does not show the dashboard.

8. **Self-grade test**: an API test that requests `/` from the production server, passes the
   response headers to the grader from phase 3, and expects grade **A**.
   (A real self-scan is blocked by the SSRF guard on localhost, which is correct; it happens
   after deploy.)

## Done when

- [ ] `npm run build && npm run start:prod` serves the whole app on one port
- [ ] No CSP errors in the browser console while using every page
- [ ] The self-grade test returns A
- [ ] `npm audit` shows no high or critical findings
- [ ] All tests pass; `docs/phases/phase-6-review.md` written; one local commit; nothing pushed

## Review closely (put these in the review file)

- Each CSP directive in one line, and how Vue works without inline scripts.
- Why the body size limit and `forbidNonWhitelisted` matter.
- Why `TRUST_PROXY` must be off unless a trusted proxy is in front.

When done, stop and write: "Phase 6 is ready for review."
