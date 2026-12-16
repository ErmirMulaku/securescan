# Phase 2 — Secure login

**Goal:** a real login where the session lives in an httpOnly cookie, so JavaScript never sees it.
Replace the fake auth store from phase 1.

Read `CLAUDE.md` first and follow its rules. Build only this phase.

## API (`api/`)

1. **Prisma models**
   - `User`: `id` (uuid), `email` (unique, stored lower-case), `passwordHash`, `role`
     (`ADMIN`, `MEMBER`, `VIEWER`), `createdAt`.
   - `Session`: `id` (uuid), `tokenHash` (SHA-256 of the session token, unique), `userId`,
     `csrfToken`, `createdAt`, `lastSeenAt`, `expiresAt`.
   - The raw session token is **never stored**: only its hash. A database leak then gives no
     usable sessions.

2. **Seed script**: one admin and one demo viewer. Emails and passwords come from `.env`
   (`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, …), never from code.

3. **Endpoints**
   - `POST /api/auth/register` → creates a `MEMBER`. Password at least 12 characters.
   - `POST /api/auth/login`
     - Passwords hashed with **argon2id**.
     - The same answer for a wrong email and a wrong password: `401 "Email or password is wrong"`.
     - When the email does not exist, still run a dummy argon2 verify, so the response time does
       not reveal which emails exist.
     - On success: a new random token (32 bytes, base64url), a new session row, and the cookie
       `sid` with `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production
       (from config), max age 8 hours. A new token on every login prevents session fixation.
   - `GET /api/auth/me` → the user (`id`, `email`, `role`) and the session's `csrfToken`.
   - `POST /api/auth/logout` → deletes the session row and clears the cookie.

4. **Session rules**: a session ends after 30 minutes without use or 8 hours in total.
   Update `lastSeenAt` at most once a minute.

5. **Guards**
   - A global `AuthGuard`; routes opt out with a `@Public()` decorator.
   - A `CsrfGuard`: every `POST`, `PUT`, `PATCH` and `DELETE` from a signed-in user must send
     `X-CSRF-Token` equal to the session's token, compared with `timingSafeEqual`. Otherwise 403.
   - Rate limit with `@nestjs/throttler`: 5 login attempts per minute per IP, 3 registrations
     per hour per IP. Too many → 429.

6. **Validation** on every body (email format, password length); unknown fields rejected.

## Vue (`web/`)

1. The shared Axios instance adds `X-CSRF-Token` from the auth store on unsafe methods. On a 401,
   clear the store and go to `/login`.
2. `useAuthStore`: `fetchMe()` on app start, real `login()`, `register()`, `logout()`. Remove the
   fake user. **No token is ever stored in JavaScript.**
3. The router guard waits for the first `fetchMe()` before deciding.
4. Login and register pages with clear, generic error messages.

## Tests

- API (e2e, needs the database):
  - Login sets a cookie with `HttpOnly` and `SameSite=Lax`.
  - Wrong email and wrong password give the same 401 body.
  - The 6th login attempt in a minute gets 429.
  - `GET /api/auth/me` without a cookie → 401.
  - A `POST` without the CSRF header → 403; with it → allowed.
  - After logout, the old cookie no longer works.
  - An expired session is refused.
- Web (unit): the Axios interceptor adds the header; the store clears on 401.

## Done when

- [ ] DevTools shows the `sid` cookie as HttpOnly
- [ ] `document.cookie` in the console does not show `sid`
- [ ] The 6th wrong login in a minute gets 429
- [ ] After logout, the Back button does not show the dashboard
- [ ] `npm run lint`, `npm test` and `npm run test:e2e` pass
- [ ] `docs/phases/phase-2-review.md` written, one local commit, nothing pushed

## Review closely (put these in the review file)

- Why the session token is stored only as a hash.
- The cookie flags, one line each: `HttpOnly`, `SameSite=Lax`, `Secure`.
- The CSRF guard, and why it is needed next to `SameSite`.
- The dummy verify for unknown emails (timing attack).
- Why the token changes on every login (session fixation).

When done, stop and write: "Phase 2 is ready for review."
