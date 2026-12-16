# Phase 4 — npm audit upload

**Goal:** upload the JSON from `npm audit --json` and see the vulnerabilities by severity. Every
uploaded file is treated as hostile.

Read `CLAUDE.md` first and follow its rules. Build only this phase.

## API (`api/`)

1. **Prisma model `AuditReport`**: `id` (uuid), `userId`, `fileName` (max 255 characters),
   `counts` (JSON: info, low, moderate, high, critical, total), `packages` (JSON list:
   name, severity, isDirect, range, fixAvailable as a boolean), `createdAt`.

2. **`POST /api/audits`** (multipart, field `report`):
   - One file, **1 MB at most** (Multer limits) → otherwise 413.
   - `JSON.parse` inside `try/catch` → invalid JSON is 400.
   - Check the shape with a Zod schema for npm audit v2: `auditReportVersion: 2`, a
     `vulnerabilities` object (each with `name`, `severity` in `info|low|moderate|high|critical`,
     `isDirect`, `range`, `fixAvailable`), and `metadata.vulnerabilities` counts. Wrong shape → 400.
   - At most 5000 packages.
   - Save **only the summary** above. The raw file is never stored or logged.

3. **`GET /api/audits`** (own, newest first, paginated) and **`GET /api/audits/:id`**
   (query by `id` and `userId`; 404 when it is not theirs).

4. Rate limit: 5 uploads per minute per user.

## Vue (`web/`)

1. `AuditsPage`: a file picker that checks type (`.json`) and size before upload (for the user's
   comfort; the API checks again), then the list of past reports.
2. A report view: a bar chart of the counts by severity, drawn as a small SVG component
   (no chart library), and a sortable table of packages.
3. Package names and ranges shown as `{{ }}` text only.

## Tests

- API (e2e): a valid report → 201; 5 MB → 413; invalid JSON → 400; valid JSON with the wrong
  shape → 400; another user's report → 404.
- Web (unit): a package named `<img src=x onerror=alert(1)>` is shown as plain text; the chart
  shows the right bar heights.

## Done when

- [ ] Uploading your own project's `npm audit --json` output shows the chart and the table
- [ ] A `.js` file renamed to `.json` is refused
- [ ] All tests pass; `docs/phases/phase-4-review.md` written; one local commit; nothing pushed

## Review closely (put these in the review file)

- The three checks in order: size, JSON, shape. Why each one exists.
- Why only a summary is stored.
- Why the browser check is not enough.

When done, stop and write: "Phase 4 is ready for review."
