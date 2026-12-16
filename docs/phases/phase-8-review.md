# Phase 8 review: README and documentation

## What I built

- **`README.md`**, rewritten: one sentence on what SecureScan is, places for the live link and the
  demo login, 3 screenshots, features, a Mermaid architecture diagram, the tech stack, how to run
  it locally, the security table and the note on how it was built.
- **The security table**: 9 threats (SSRF, XSS, CSRF, session theft, IDOR, brute force, open
  redirect, malicious upload, leaked secrets). Each row says what the code really does and links to
  the files that do it.
- **3 screenshots** in `docs/images/`, taken with Playwright from the real production build
  (`npm run build` + `start:prod`) against the test database: a scan result, the dashboard, and an
  npm audit report.
- **`docs/phases/summary.md`**: one paragraph per phase, with links to each review file.
- No code changes in `web/` or `api/`.

## How to run it

Nothing to run: open `README.md` in a Markdown preview, or on GitHub after you push.

To check the diagram yourself before pushing: paste the `mermaid` block from the README into
https://mermaid.live.

## Files to read first

- `README.md`: everything a visitor sees first. The security table is the part to know by heart.
- `docs/phases/summary.md`: the whole project in 9 paragraphs, good preparation for "walk me
  through how you built it".
- `docs/images/`: the 3 screenshots.

## Security decisions

- **No real credentials in the README.**
  - Risk: a demo password in a public README is fine *only* for an account that can do nothing
    harmful. Putting the wrong password there (say the admin's) would hand over the app.
  - What I did: left placeholders for the live link and the demo login. You fill them in after the
    first deploy and the production seed, with the **viewer** account only.
  - Example: the viewer can make 3 scans a day and cannot upload, so a stranger who copies the
    login from GitHub can't do much with it.
- **Screenshots from the test database, not your real data.**
  - Risk: a screenshot can leak an email address, a URL you scanned, or a session id in the address
    bar.
  - What I did: a throwaway account `demo@securescan.test` on `securescan_test`, scans of public
    sites only (google.com, wikipedia.org, github.com), and an invented audit report. Screenshots
    cover the page only, no browser address bar.
  - Example: the email in the top-right corner of each screenshot is `demo@securescan.test`, not
    yours.
- **The table only claims what the code does.**
  - Risk: a security table that promises more than the code does is worse than none, because an
    interviewer will check.
  - What I did: re-read each file before writing its row, and linked the row to that file.
  - Example: the CSRF row says "constant time" because `csrf.guard.ts` calls `tokensMatch`, which
    uses `timingSafeEqual`.

## Review closely

- **Each row of the security table.** Interviewers often pick one row and ask "show me". For each
  row, open the linked file and find the lines that do it. Hardest to explain, so practise these:
  - SSRF: why checking the URL text alone is not enough (DNS, redirects, rebinding, `pinnedLookup`
    in `ssrf-guard.ts`).
  - Session theft: why the database stores an HMAC of the token and not the token (`hashToken` in
    `session-token.ts`).
  - Brute force: why unknown emails still check a dummy hash (`verifyAgainstDummy` in
    `password.ts`).
- **The architecture diagram**: be ready to say why the SSRF guard sits *inside* the API, between
  it and the internet (every fetch goes through it; there is no other way out).
- **The note** "Built with Claude Code as an assistant; every phase was reviewed by me": it is in
  the README exactly as the prompt asked. Check you are happy with the wording.

## Test results

- **Diagram:** rendered with the real `mermaid` library (v11) in headless
  Chromium: it parses with no errors and draws browser → Cloud Run (Vue, API, SSRF guard) → Neon,
  Secret Manager, outside websites, and the blocked private networks.
- **Links:** a script checked every relative link in `README.md` and `summary.md`: all 38 point to
  real files (the security table alone has 22 links).
- **Screenshots:** taken by a temporary Playwright script (register, 3 real scans, 1 upload) against
  `npm run start:prod`. I deleted the script afterwards so it isn't in the commit; I can add it back
  as `npm run screenshots` if you want.
- **Lint and tests (no code changed, run anyway), all passing:**
  - `npm run lint`: both apps clean.
  - `npm test`: 122 web + 192 API unit tests.
  - `npm run test:e2e`: 92 API tests, 14 Playwright (dev server), 2 Playwright (production build).
  - `npm audit --audit-level=high`: passes (no high or critical). It now lists 6 low/moderate
    findings published since phase 6, all in development tools (`glob` and `minimatch` under
    `@vue/test-utils`, `editorconfig` and `@nestjs/cli`). None of them is in the production image.

## Open questions

1. **Live link and demo login:** fill in the two placeholder lines at the top of the README after
   the first deploy and `db:seed` in production. Use the viewer account and a password you don't
   use anywhere else.
2. **GitHub rendering:** I checked the diagram with the same library, but I can't open GitHub
   without pushing. After you push, check the diagram and the 3 images once on the repository page.
3. **example.com doesn't answer from this network**, so the dashboard shows google.com and
   wikipedia.org getting an F. Fair (they send few of the checked headers on their home page), but
   if you'd rather not show well-known sites failing, I can retake the screenshots with other sites.
4. **The phase prompts** (`phase-0.md` … `phase-8.md`) are committed next to the reviews. Keep them
   public, or remove them and keep only the reviews and the summary?
5. **The new moderate `npm audit` findings** (dev tools only, see Test results): the suggested
   `npm audit fix --force` downgrades `@vue/test-utils`, so I left them. Fix them in a small
   follow-up branch (probably an `overrides` entry, like `effect` in phase 6), or wait for upstream
   releases?
