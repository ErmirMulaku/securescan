# Phase 5 — Roles, ownership and audit log

**Goal:** every user sees only what their role and ownership allow, and every security event is
recorded.

Read `CLAUDE.md` first and follow its rules. Build only this phase.

## Roles

| Role | Can do |
| --- | --- |
| `ADMIN` | Manage users and roles, see all scans and reports, read the audit log |
| `MEMBER` | Run scans and uploads, see only their own |
| `VIEWER` (demo account) | See its own sample scans; run 3 scans a day; no uploads |

## API (`api/`)

1. A `@Roles()` decorator and a `RolesGuard`. Every admin route uses it.
2. **Ownership review:** go through every route that takes an `:id` and confirm it queries by
   `id` and `userId` (admins may see all). List each route in the review file.
3. **Viewer limits:** 3 scans per calendar day (counted in the database), no uploads (403).
   The seed script adds 3 sample scans to the viewer account.
4. **Admin endpoints**
   - `GET /api/admin/users` (paginated).
   - `PATCH /api/admin/users/:id/role`. An admin cannot change their own role, and the last
     admin cannot be demoted.
   - `GET /api/admin/audit-log` (paginated, filter by event).
5. **`AuditLog` model**: `id`, `at`, `actorId` (nullable), `event`, `ip`, `details` (JSON).
   Events: `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `LOGOUT`, `REGISTER`, `ROLE_CHANGED`,
   `SCAN_CREATED`, `SCAN_BLOCKED` (SSRF refusals), `AUDIT_UPLOADED`.
   - For `LOGIN_FAILURE`, store the email that was typed (to spot attacks on one account).
   - **Never store passwords, tokens, session ids or cookies.**
   - Delete entries older than 90 days (a scheduled job or a check on write).

## Vue (`web/`)

1. Route `meta.roles` and an Admin menu item shown only to admins. This is only for the user's
   comfort; the API is the real check.
2. Admin page: a users table with a role dropdown, and an audit log table with an event filter.
3. Viewer: the upload button is hidden and the daily scans left are shown.

## Tests

- API (e2e): a member opening another user's scan or report → 404; a member calling any
  `/api/admin/*` route → 403; an admin changing their own role → 400; demoting the last admin
  → 400; the viewer's 4th scan of the day → 429; a viewer upload → 403; a failed login creates a
  `LOGIN_FAILURE` entry with no password in it.
- Web (unit): the Admin menu item is hidden for members.

## Done when

- [ ] Signed in as a member, typing `/admin` in the address bar sends you back, and calling the
      admin API directly returns 403
- [ ] Failed logins appear in the audit log
- [ ] All tests pass; `docs/phases/phase-5-review.md` written; one local commit; nothing pushed

## Review closely (put these in the review file)

- The `RolesGuard`, and why hiding the menu item is not security.
- The ownership table of every `:id` route (this is IDOR protection).
- What the audit log stores, and what it must never store.

When done, stop and write: "Phase 5 is ready for review."
