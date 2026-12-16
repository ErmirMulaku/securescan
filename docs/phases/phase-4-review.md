# Phase 4 review: npm audit upload

## What I built

- **`AuditReport` table** (migration `…_audit_reports`): `fileName`, `counts` and `packages` (5 fields each). Never the raw file.
- **`POST /api/audits`**: multipart upload, field `report`. Three checks in order: **size** (Multer, 1 MB → 413), **JSON** (`JSON.parse` in `try/catch` → 400), **shape** (Zod schema for npm audit v2, ≤ 5000 packages → 400).
- **`GET /api/audits`** (own reports, newest first, paginated, without the package lists) and **`GET /api/audits/:id`** (`id` **and** `userId`, 404 otherwise).
- **Rate limit:** 5 uploads a minute per user (`@RateLimit('upload')`, the helper from phase 3).
- **Vue:**
  - an upload form that checks `.json` and size first, plus a list of past reports;
  - a report page with an SVG bar chart (no chart library) and a sortable package table;
  - names and ranges shown as `{{ }}` text.

## How to run it

```sh
docker compose up -d
npm run db:migrate -w api      # adds the AuditReport table
npm run dev
npm audit --json > audit.json  # in any project, e.g. this one
# sign in → npm audits → choose audit.json → Upload
npm run lint && npm test && npm run test:e2e
```

## Files to read first

| File | What it does |
| --- | --- |
| `api/src/audits/audit-parser.ts` | Checks 2 and 3, the Zod schema, the 5000 limit, `safeFileName()` |
| `api/src/audits/audits.controller.ts` | Check 1 (Multer limits) and the order guards → upload → parse |
| `api/src/audits/audits.service.ts` | Saves the summary; `findOwn()` with `id` + `userId` |
| `web/src/components/SeverityChart.vue` | The SVG chart: one `<rect>` per severity |
| `web/src/components/PackageTable.vue` | Sortable table with `aria-sort`, file values as text |

## Security decisions

### The three checks, in order (and why the order matters)

Each check is cheaper than the next, and each one only runs if the previous one passed. Even before check 1, the **guards** run: a stranger (401), a request without the CSRF token (403) or a 6th upload in a minute (429) is refused **before a single byte of the file is read**.

**Check 1: size (Multer, `limits.fileSize = 1 MB`)**

- Risk: memory exhaustion (a denial of service). The upload is held in memory, so without a limit a 2 GB upload would sit in server RAM, and a few at once would crash the server for everyone.
- What the code does: Multer counts bytes **while they arrive** and stops at 1 MB, and Nest answers 413. The file is never written to disk. Further limits: `files: 1`, `fields: 0`, `parts: 1`, so one file and nothing else; a second file or an extra field gets 400.
- Example: a 5 MB file gets `413 Payload Too Large`, and nothing is saved. A real report of this project is 7 KB, so 1 MB leaves lots of room.

**Check 2: is it JSON? (`JSON.parse` in `try/catch`)**

- Risk: without the `try/catch`, a broken file throws, Nest answers 500, and the error could carry parser details. With it, a renamed `.js`, a binary or a cut-off file all get one clean 400.
- Example: a `.ts` source file renamed `evil.json` passes the browser's `.json` check, but the API answers `400 "The file is not valid JSON"`.
- Also handled: a UTF-8 byte-order mark, and UTF-16 (what Windows PowerShell's `>` writes). 1 MB of `[[[[…` fails cleanly as invalid JSON instead of crashing.

**Check 3: is it an npm audit v2 report? (Zod)**

- Risk: valid JSON can still be anything. Without a shape check, `{"vulnerabilities": "lol"}` would crash the code that reads it, and `{"name": {"$gt": ""}}`-style objects would end up wherever names are used.
- What the code does:
  - `auditReportVersion` must be `2`.
  - `metadata.vulnerabilities` must be non-negative whole numbers, and `total` must equal the sum.
  - Every entry needs `name` (≤ 214 characters, npm's own limit), `severity` from the five allowed words, `isDirect` as a boolean, `range` (≤ 1000 characters) and `fixAvailable` (boolean or npm's fix object). The answer is a 400 with a fixed sentence, and nothing from the file is echoed back.
  - More than 5000 packages → 400. They're counted **before** each entry is validated, so a huge list is refused without the work.
- **Prototype pollution:** a hostile report can use `"__proto__"` as a package key. The parser never builds objects keyed by names from the file: it takes `Object.values()` and makes **new** objects with exactly five fields. A test uploads that key and checks that `Object.prototype` stays clean.
- Example: an npm 6 report (`auditReportVersion: 1`, `advisories`) gets `400 "The file is not an npm audit --json report (npm 7 or newer)"`.

### Why only a summary is stored

- **Less to leak.** A full audit report lists the project's dependency tree, internal paths (`node_modules/…` locations) and sometimes private package names (`@acme/billing-core`). If our database ever leaked, a summary reveals far less about our users' projects.
- **Less hostile data kept.** Everything we store, we later show. Keeping only five fields per package, in a fixed shape, means a crafted file can't sneak extra content into later pages.
- **Smaller and predictable.** A summary has a fixed size per package, and the 5000 limit caps it.
- What the code does: the file only exists in Multer's memory buffer during the request. It's never written to disk or the database, and never logged. The log line is just `Audit upload refused for user <id>: INVALID_JSON`. Tests check that the saved row contains none of `via`, `nodes`, `advisories`, `GHSA` or `node_modules/`.
- Example: removing the "only these five fields" line makes 3 unit tests fail.

### Why the browser check is not enough

- The `.json` and 1 MB checks in `AuditsPage.vue` only save the user a wasted upload. They run in the user's browser, so the user controls them. Anyone can:
  - skip the page entirely: `curl -F report=@evil.bin https://…/api/audits` with their cookie and CSRF token;
  - rename any file to `.json` (the browser only sees the name);
  - edit the check away in DevTools.
- So the API repeats every check, and more: it reads the actual **content**, not the name or the `Content-Type` the browser claims.
- Example: the browser accepted `evil.json` (really a TypeScript file); the API refused it.

### Other decisions

- **The file name is cleaned:** folders are stripped (`../../etc/passwd` → `passwd`, `C:\…\report.json` → `report.json`), control characters are removed, and it's cut at 255 characters. It's read as UTF-8, so `réport.json` stays readable. It's still shown only as `{{ }}` text.
- **Names and ranges from the file are text only.** A package named `<img src=x onerror=alert(1)>` is visible as characters and never becomes an element (unit test, plus a Playwright test checking the script never ran).
- **Ownership:** `findFirst({ where: { id, userId } })`. Another user's report, a missing one and a malformed id all get the same 404 body.
- **The list endpoint doesn't send the package lists**, which keeps it small even with many big reports.
- **CSRF matters here:** an HTML form on another site *can* send `multipart/form-data` (unlike JSON), so JSON-only parsing wouldn't protect this route. The CSRF token does: a request without it gets 403 before the file is read.

## Review closely

- `audits.controller.ts`, `upload()`: the decorator order and what runs first (guards, then Multer, then the handler), and `limits: { fileSize, files, fields, parts }`.
- `audit-parser.ts`, `parseAuditReport()`: the three `throw new AuditParseError(...)` lines, one per check; `Object.values()` instead of keys; and the `return { name, severity, isDirect, range, fixAvailable }` line that decides what is stored.
- `audit-parser.ts`, `countsSchema.refine(...)` (total = sum) and `decode()` (BOM and UTF-16).
- `SeverityChart.vue`, the `bars` computed: `Math.round((count / largest) * CHART_HEIGHT)`, and the `largest === 0` guard against dividing by zero.
- `PackageTable.vue`: `sortBy()` and `aria-sort`.
- `AuditsPage.vue`, `checkFile()`: comfort only.

## Test results

| Suite | Result |
| --- | --- |
| `npm run lint` (oxlint + ESLint + Prettier, both apps) | ✅ passes |
| Type-check (`vue-tsc --build`, `tsc --noEmit`) | ✅ passes |
| `npm test` with PostgreSQL **stopped** | ✅ 110 web + 177 API |
| ↳ Parser: valid report → five fields, most severe first; extra fields dropped; empty report; UTF-8 BOM and UTF-16 | ✅ |
| ↳ Parser, check 2: empty file, **renamed .js**, truncated, binary, 1 MB of nested brackets | ✅ |
| ↳ Parser, check 3: 12 wrong shapes (npm 6 report, array, unknown severity, wrong types, 300-char name, negative count, wrong total, …); 5000 packages OK, 5001 refused; **`__proto__` key doesn't pollute** | ✅ |
| ↳ `safeFileName`: folders, Windows paths, control characters, empty, 255 limit | ✅ 30 parser tests total |
| ↳ Web: **package named `<img src=x onerror=alert(1)>` shown as text**; **chart bar heights** (60/120/30/0/90, rounding, all zero, common baseline, screen-reader title); table sort by severity/name/fix with `aria-sort`; page refuses `.js`, `.txt`, empty and > 1 MB **without calling the API**; upload → report page; the API's 400 reason shown; 413/429 messages; list with links (file name as text); report page 404 | ✅ |
| `npm run test:e2e` with PostgreSQL up | ✅ 58 API + 14 Playwright |
| ↳ **Valid report → 201**; only the summary saved; **5 MB → 413**; **invalid JSON → 400**; renamed `.js` → 400; **wrong shape → 400** without echo; 5001 packages → 400; no file / second file / extra field / wrong field name → 400; file name cleaned; 401 and 403 before reading; **6th upload → 429** | ✅ |
| ↳ List: own only, newest first, no package lists; own report with packages; **another user's report → 404**, same body as missing and malformed | ✅ 14 |
| ↳ Playwright: upload → chart + table, hostile name visible as text and never ran, sort by name, report in the list; `.js` refused in the browser, renamed file refused by the API | ✅ 2 |

**Mutation checks:**

| Broken on purpose | Tests that failed |
| --- | --- |
| 1 MB limit removed | "5 MB → 413" (the file then failed later, as invalid JSON, with 400) |
| Whole entry saved instead of five fields | 3 unit tests |

**On the real stack** (`npm run dev`, seeded admin, real Chromium):

- This project's own `npm audit --json` (7 KB) → `201`, 9 packages, 1 low / 5 moderate / 3 high. Bar heights `0, 72, 120, 24, 0` (moderate is the largest, high is 3/5 of it), table with 9 rows, no page errors. ✅
- `web/vite.config.ts` copied to `evil.json` → `400`, page says "The file is not valid JSON.", and the server log says only `INVALID_JSON` and the user id. ✅

## Open questions

1. **Our own `npm audit` shows 9 findings** (3 high: `prisma`, `@prisma/config`, `effect`; 5 moderate in test/dev tools; 1 low in `@nestjs/cli`). All of them are build or test tools. None are in the code that runs in the browser, and the API's runtime dependencies aren't affected. `npm audit fix --force` would jump major versions (Prisma 8 is still an RC), so I didn't touch them. Phase 6, step 6 requires fixing every high and critical finding, so I've left them for that phase. OK?
2. **Multer's own 400 messages** (e.g. "Unexpected field - other") pass through as they are. They only repeat the form field name the uploader chose, nothing internal. Should they get our own fixed sentences instead?
3. **Still open from earlier phases:** focus after navigation (1), separate test database (2), certificate errors and long CSP values (3).

## Dependencies added

None. Multer ships with `@nestjs/platform-express`. I briefly added `@types/multer` and removed it again: a three-field interface in the controller was simpler than loading global types.
