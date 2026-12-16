# Phase 5 review: roles, ownership and audit log

## What I built

- **Roles:** a `@Roles()` decorator and a global `RolesGuard`. `AdminController` has `@Roles('ADMIN')` on the class, so every admin route (now and later) is admin-only.
- **Ownership:** one helper, `visibleTo(auth)`, used by every `:id` lookup. Members and viewers only match their own rows; admins may open any.
- **Viewer limits:** 3 scans per UTC day, counted in the database under a lock; no uploads (403). `GET /api/scans/quota` shows what is left. The seed adds 3 sample scans dated in the past.
- **Admin endpoints:**
  - `GET /api/admin/users`;
  - `PATCH /api/admin/users/:id/role` (not your own role, never the last admin, both checked inside a database lock);
  - `GET /api/admin/audit-log` (filter by event).
- **`AuditLog` table** with 8 events. The details shape is typed per event. Entries older than 90 days are deleted on write (at most once an hour).
- **Vue:**
  - the Admin page: a users table with a role dropdown, and an audit log with an event filter and links to the scans and reports it mentions;
  - the viewer sees how many scans are left today, and no upload form.
- **Separate test database** (`securescan_test`): the e2e tests never touch your data. This was an open question since phase 2, and the "last admin" test needs it.

## How to run it

```sh
docker compose up -d
npm run db:migrate -w api       # adds the AuditLog table
npm run db:seed -w api          # now also gives the viewer 3 sample scans
npm run dev
npm run lint && npm test
npm run test:e2e                # creates/migrates securescan_test automatically
```

New in `api/.env` (already added to yours, documented in `api/.env.example`):

```
TEST_DATABASE_URL=postgresql://securescan:…@localhost:5432/securescan_test
```

Try it:
- Sign in as a member and type `/admin`: you land on `/`. `curl` the admin API with the member's cookie: 403.
- Get a password wrong, then sign in as admin → Admin → Audit log → filter `LOGIN_FAILURE`.
- Sign in as the viewer: New scan shows "3 of 3 scans left today", and npm audits has no upload form.

## Files to read first

| File | What it does |
| --- | --- |
| `api/src/auth/roles.guard.ts` | The role check, and why the role is always fresh |
| `api/src/auth/ownership.ts` | `visibleTo()`: the one IDOR rule every `:id` route uses |
| `api/src/admin/admin.service.ts` | `changeRole()`: own-role rule, last-admin rule, the lock |
| `api/src/audit-log/audit-log.service.ts` | What each event may store, `urlForLog()`, 90-day cleanup |
| `api/src/scans/scans.service.ts` | Viewer quota, counted under a lock |

## Security decisions

### The RolesGuard, and why hiding the menu item is not security

- **Hiding is comfort.** `AppLayout.vue` shows the Admin link only when `auth.isAdmin`, and the router guard sends members away from `/admin`. All of that is JavaScript in the user's browser. A member can:
  - set `role = 'ADMIN'` in the Pinia store from DevTools: the link appears and the page opens;
  - skip the UI entirely: `curl -b 'sid=…' https://…/api/admin/users`.

  Either way they reach the **API**, and only the API decides.
- **What the code does:**
  - `RolesGuard` is a global guard that runs after the `AuthGuard` (who are you?) and the `CsrfGuard` (did our page send this?). It reads `@Roles()` from the route or class. No `@Roles()` means any signed-in user; `@Roles('ADMIN')` means everyone else gets **403**.
  - It's on the `AdminController` **class**, so a route added there later is protected without anyone remembering to add it.
- **Always fresh:** the role comes from the database on every request (the session lookup loads the user), never from the cookie or the browser. A demoted admin loses access on their **very next request**, with no re-login. A test proves it with the same cookie: 200, demote, then 403.
- **Example:** a member who changes their role in DevTools sees the Admin page, but its tables stay empty: `GET /api/admin/users` → `403 "You do not have access to this"`. On the real stack, the member's `PATCH …/role` with a valid CSRF token also got 403.
- **Other role rules:**
  - Viewer uploads: `@Roles('ADMIN', 'MEMBER')` on `POST /api/audits` gives the viewer 403, before Multer reads the file.
  - Your own role: an admin can't change it (400), which prevents locking yourself out by accident.
  - The last admin: can't be demoted (400). Two admins demoting each other at the same moment would each see "2 admins left" and both succeed, leaving **none**. So every role change takes one PostgreSQL advisory lock (`pg_advisory_xact_lock`), and the count happens inside it. The e2e test holds that lock, fires both requests, waits until both are queued, then releases. The result is always one 200 and one 400, with 1 admin left (5/5 runs).

### Ownership table: every `:id` route (IDOR protection)

IDOR (Insecure Direct Object Reference): changing an id in the URL to read someone else's data. `/api/scans/3f2a…` → `/api/scans/3f2b…`. UUIDs are hard to guess, but ids leak (logs, shared links, screenshots), so guessing is not the protection. The query is.

| Route | Query | Member / viewer | Admin | Not visible → |
| --- | --- | --- | --- | --- |
| `GET /api/scans/:id` | `findFirst({ where: { id, ...visibleTo(auth) } })` | own only (`userId`) | any | 404 |
| `GET /api/audits/:id` | `findFirst({ where: { id, ...visibleTo(auth) } })` | own only (`userId`) | any | 404 |
| `PATCH /api/admin/users/:id/role` | `findUnique({ where: { id } })` inside the lock | 403 (RolesGuard) | any user except themselves | 404 / 400 for self |

The list routes (`GET /api/scans`, `GET /api/audits`) always filter by `userId: auth.user.id`, for admins too: the dashboard is personal. Admins reach other users' scans and reports through the links in the audit log (`SCAN_CREATED`, `AUDIT_UPLOADED`).

Why 404 and not 403 for someone else's item: 403 would confirm "this id exists, it's just not yours". 404 gives the same answer as a made-up id. Tests compare the bodies of "theirs", "missing" and "malformed" and require them to be identical.

The one rule lives in `auth/ownership.ts`. Removing it (`return {}`) makes the IDOR test fail.

### What the audit log stores, and what it must never store

| Event | `actorId` | `details` |
| --- | --- | --- |
| `LOGIN_SUCCESS` | the user | `{}` |
| `LOGIN_FAILURE` | null | `{ email }`: the typed email (lower-cased), to spot attacks on one account |
| `LOGOUT` | the user | `{}` |
| `REGISTER` | the new user | `{ email }` |
| `ROLE_CHANGED` | the admin | `{ userId, email, from, to }` |
| `SCAN_CREATED` | the user | `{ scanId, url, grade }` |
| `SCAN_BLOCKED` | the user | `{ url, reason }` (SSRF refusals) |
| `AUDIT_UPLOADED` | the user | `{ reportId, fileName, total }` |

Every entry also has `at` and `ip`.

**Never stored:** passwords (not even wrong ones), session tokens, CSRF tokens, cookies, password hashes, file contents.

How the code makes that hard to get wrong:

- **Typed details per event** (`AuditDetails` in the service). `record('LOGIN_FAILURE', …, { email, password })` doesn't compile: there's no field for a password.
- **`urlForLog()`** strips URLs before logging: no `user:password@`, no query string, no `#fragment`, at most 500 characters. Text that isn't a URL becomes `(not a URL)`. Example: `http://user:hunter2@10.0.0.1/?token=abc` is logged as `http://10.0.0.1/`.
- **Proof:** an e2e test runs every kind of event, then searches the whole table for the real password, the wrong password, `hunter2`, `token=abc`, the CSRF token and both session tokens, plus the words `password`, `cookie` and `sid=`. None are found. On the real stack, the guessed passwords appeared nowhere on the admin page.

Other choices:

- **90 days:** `deleteExpired()` runs on a write, at most once an hour (no separate scheduler to deploy). The test inserts entries at 91, 89 and 0 days old, and only the 91-day one goes.
- **The history outlives the user:** `onDelete: SetNull`. Deleting a user keeps their entries, with `actorId` set to null.
- **Fail open:** if writing a log entry fails, the request still succeeds, and the failure is logged on the server (without the details). The alternative, nobody can log in while the log table has a problem, seemed worse. This is your call (open question 1).

### Viewer daily limit

- Counted in the database (`createdAt >= today 00:00 UTC`), not in memory, so it survives restarts and works with several servers.
- Checked twice:
  1. before the network call, so a viewer over the limit costs nothing;
  2. inside a transaction with a per-user advisory lock, before saving, so two scans finishing at the same moment can't both slip in as number 3.
- SSRF refusals and failed scans don't count; only saved scans do.
- The seed's sample scans are dated 1–3 days ago, so they never use up today's 3.

## Review closely

- `auth/roles.guard.ts`: `getAllAndOverride(ROLES, [handler, class])`, and the comment on why the role is fresh.
- `auth/auth.module.ts`: the global guard order (Auth → CSRF → Roles).
- `admin/admin.controller.ts`: `@Roles('ADMIN')` on the class.
- `auth/ownership.ts` and its two callers (`scans.service.ts`, `audits.service.ts` → `findVisible()`).
- `admin/admin.service.ts`, `changeRole()`: the self check, `pg_advisory_xact_lock`, the admin count inside the lock, and the actor re-check.
- `audit-log/audit-log.service.ts`: the `AuditDetails` interface and `urlForLog()`.
- `auth/auth.controller.ts`, `login()`: `LOGIN_FAILURE` is written in the `catch` with `body.email` only.
- `test/roles.e2e-spec.ts`, "demoting the last admin": how the test makes a race happen the same way every time.

## Test results

| Suite | Result |
| --- | --- |
| `npm run lint` (oxlint + ESLint + Prettier, both apps) | ✅ passes |
| Type-check (`vue-tsc --build`, `tsc --noEmit`) | ✅ passes |
| `npm test` with PostgreSQL **stopped** | ✅ 122 web + 188 API |
| ↳ API: `RolesGuard` (no `@Roles`, allowed roles, member/viewer → 403, no user → 403); `urlForLog` (credentials, query, fragment, not-a-URL, length); UTC day start | ✅ 11 new |
| ↳ Web: **Admin menu item hidden for members** (and viewers), shown for admins; admin page (own row locked, role change, refusal puts the dropdown back and shows the reason, event filter, hostile email shown as text, scan link); viewer: no upload form, "2 of 3 left", daily-limit message; members: no counter | ✅ 12 new |
| `npm run test:e2e` with PostgreSQL up (test database) | ✅ 78 API + 14 Playwright |
| ↳ **Member opening another user's scan or report → 404** (viewer too); admin may open both | ✅ |
| ↳ **Member and viewer calling every `/api/admin/*` route → 403**; no session → 401; user list has no hashes | ✅ |
| ↳ Role change works and is logged; **own role → 400**; **last admin → 400** (lock-forced race, 5/5 runs); demoted admin → 403 on the next request; bad role / extra field → 400; unknown user → 404 | ✅ |
| ↳ **Viewer's 4th scan of the day → 429**, older scans don't count, quota endpoint; members: no limit; **viewer upload → 403** before reading | ✅ |
| ↳ **Failed login → `LOGIN_FAILURE` with the typed email and no password**; no secret of any kind in the whole table; all 8 events recorded; `SCAN_BLOCKED` URL normalised; admin filter and order; member can't read the log; 90-day cleanup; history kept after a user is deleted | ✅ 20 new |

**Mutation checks:**

| Broken on purpose | Tests that failed |
| --- | --- |
| `@Roles('ADMIN')` removed from the admin controller | 4 |
| Last-admin check removed | 1 |
| Ownership filter returns `{}` for everyone | 1 |
| Viewer upload restriction removed | 1 |
| Admin menu item always shown | 2 web |

**On the real stack** (`npm run dev`, real Chromium):

- A new member typed `/admin`: landed on `/`, no Admin link. `GET /api/admin/users` with the member's cookie → `403 {"message":"You do not have access to this"}`. `PATCH …/role` with a valid CSRF token → 403. ✅
- Two wrong passwords for `admin@securescan.local`, then as admin → Admin → filter `LOGIN_FAILURE`: 2 rows (time, IP `127.0.0.1`, the typed email). The guessed passwords appear nowhere on the page. ✅
- Viewer: the dashboard shows the 3 sample scans, New scan says "3 of 3 scans left today", and npm audits has no upload picker. ✅
- The screenshot showed event names and IPs broken mid-word in the log table. I set those columns to `nowrap`.
- I deleted the throwaway member that check registered. Your dev database has only the seeded admin and viewer again.

## Changes outside the phase prompt

- **Separate test database** (`TEST_DATABASE_URL`):
  - `vitest.config.e2e.ts` points every e2e test at it, and a global setup runs `prisma migrate deploy` (which also creates the database).
  - It refuses to run if the URL equals `DATABASE_URL` or the database name doesn't end in `_test`.
  - Needed so the role tests can delete all users and count admins exactly.
- **Pagination schema** moved to `common/pagination.ts` (scans, audits and admin all use it).
- **`GET /api/scans/quota`** for the viewer counter. It's declared before `:id`, so `quota` is never taken for an id.

## Open questions

1. **Audit log fail-open vs fail-closed:** if the log can't be written, should the action (e.g. login) still succeed (current), or fail?
2. **Admin "see all scans":** admins can open any scan or report (by id, linked from the audit log), but the dashboard lists only their own. Do you want an "everyone's scans" list for admins?
3. **The viewer's day is UTC** ("resets at midnight UTC" is shown). Fine, or should it follow the user's time zone?
4. **Still open:** focus after navigation (phase 1), certificate errors and long CSP values (phase 3), Multer messages and our own `npm audit` findings (phase 4, the latter for phase 6).

## Dependencies added

None.
