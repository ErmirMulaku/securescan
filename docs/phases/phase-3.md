# Phase 3 — Header scanner and SSRF protection

**Goal:** enter a URL, get a grade from A to F with a plain explanation per header. The server
fetches the URL, so it must never be tricked into calling internal addresses (SSRF).

Read `CLAUDE.md` first and follow its rules. Build only this phase.

## API (`api/`)

1. **Prisma model `Scan`**: `id` (uuid), `userId`, `url`, `finalUrl`, `score`, `grade`,
   `results` (JSON: one entry per check), `createdAt`.

2. **SSRF guard** (`src/scanner/ssrf-guard.ts`), the most important code of the project:
   1. Parse with `new URL()`. Allow only `http:` and `https:`, ports 80 and 443 (or none).
      No username or password in the URL.
   2. Resolve the hostname with `dns.promises.lookup(host, { all: true })`.
   3. Refuse if **any** resolved address is in a blocked range. Use `ipaddr.js`:
      `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`,
      `169.254.0.0/16` (includes Google Cloud's metadata server `169.254.169.254`), `0.0.0.0/8`,
      `224.0.0.0/4`, `240.0.0.0/4`, `::1`, `::`, `fc00::/7`, `fe80::/10`, and IPv4-mapped IPv6
      (`::ffff:127.0.0.1`), checked by converting to IPv4 first.
   4. **Connect to the address you checked**, not to the hostname again (stops DNS rebinding):
      pass a custom `lookup` to the HTTP agent that returns only the validated address, and keep
      the original hostname for the `Host` header and TLS `servername`.
   5. Redirects: `redirect: 'manual'`, follow at most 3 yourself, run steps 1–4 again for every
      new address.
   6. Stop after 5 seconds in total. Read the headers only; drop the body (never read more than
      100 KB).
   7. Design it so tests can inject a fake DNS resolver. **Never add a setting that switches the
      guard off.**

3. **Grader** (`src/scanner/grader.ts`), a pure function from headers to results:

   | Check | Points | Full points when |
   | --- | --- | --- |
   | Content-Security-Policy | 25 | Present, no `unsafe-inline` or `unsafe-eval` in `script-src` |
   | Strict-Transport-Security | 20 | `max-age` of at least 15552000 (6 months) |
   | Framing | 15 | `X-Frame-Options: DENY`/`SAMEORIGIN` or CSP `frame-ancestors` |
   | X-Content-Type-Options | 10 | `nosniff` |
   | Referrer-Policy | 10 | Present and not `unsafe-url` |
   | Permissions-Policy | 10 | Present |
   | Cookies | 10 | Every `Set-Cookie` has `Secure`, `HttpOnly` and `SameSite` (full points if none) |

   Minus 5 when `Server` or `X-Powered-By` shows a version number. Grades: A ≥ 90, B ≥ 75,
   C ≥ 60, D ≥ 40, F below. Every result has a short plain-English explanation and a fix tip,
   kept in one constants file.

4. **Endpoints**
   - `POST /api/scans` `{ url }` → runs the scan, saves it, returns it.
   - `GET /api/scans` → the user's own scans, newest first, paginated.
   - `GET /api/scans/:id` → query by `id` **and** `userId`; 404 when it is not theirs.
   - Rate limit: 10 scans per minute per user.
   - Errors are short and generic: "This address is not allowed", "The site did not respond in
     time", "The site could not be reached". No internal details.

## Vue (`web/`)

1. `NewScanPage`: `ScanForm` → `POST /api/scans` → go to `/scans/:id`. Loading and error states.
2. `ScanResultPage`: the grade badge, then one card per check (status, value, explanation, fix
   tip). Every value from the scanned site shown as `{{ }}` text, **never `v-html`**.
3. Dashboard: the real list of recent scans.

## Tests

- SSRF guard (unit, with a fake resolver): every blocked range, `::ffff:127.0.0.1`,
  `http://2130706433` and `http://0x7f.0.0.1` (decimal and hex forms of 127.0.0.1),
  `ftp://`, `http://user:pass@host`, port 8080, a public address that is allowed, and a
  redirect from a public address to a private one (refused).
- Grader (unit): each rule, the version penalty, each grade boundary.
- API (e2e): `POST /api/scans` with `http://localhost` → 400; another user's scan → 404.
- Web (unit): a header value containing `<script>` is shown as text.

## Done when

- [ ] `http://localhost`, `http://169.254.169.254` and `http://10.0.0.1` are refused
- [ ] Scanning `https://github.com` in the browser returns a grade
- [ ] All tests pass; `docs/phases/phase-3-review.md` written; one local commit; nothing pushed

## Review closely (put these in the review file)

- Each step of the SSRF guard, with a one-line attack example for each.
- DNS rebinding and how connecting to the checked address stops it.
- Why `169.254.169.254` matters on Google Cloud.
- Why header values are never shown with `v-html`.

When done, stop and write: "Phase 3 is ready for review."
