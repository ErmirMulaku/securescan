# Phase 2 review: secure login

## What I built

- `User` and `Session` tables (Prisma migration `20261216171430_auth`), and a seed script for one admin and one viewer, from `api/.env`.
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`.
- The session is a random token in an **httpOnly** cookie `sid`. The database only keeps its SHA-256 hash.
- A global `AuthGuard` (opt out with `@Public()`), a global `CsrfGuard`, and rate limits: 5 logins/minute and 3 registrations/hour per IP.
- In Vue, the fake login is gone. The store calls the real API, Axios adds `X-CSRF-Token` and handles 401s, the router waits for `/api/auth/me` on start, and there are login and register pages.

## How to run it

```sh
docker compose up -d
# in api/.env: COOKIE_SECURE=false and the four SEED_* values (see api/.env.example)
npm run db:migrate -w api      # creates the User and Session tables
npm run db:seed -w api         # admin + viewer from api/.env
npm run dev                    # http://localhost:5173 → sign in with SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD
npm run lint
npm test                       # unit tests, no database needed
npm run test:e2e               # API against PostgreSQL + Playwright
```

I wrote random 24-character seed passwords into your local `api/.env` (git-ignored). Read them there, or set your own and run the seed again: it resets both accounts.

Check it in the browser:

- DevTools → Application → Cookies → `sid`: the **HttpOnly** box is ticked.
- Console: `document.cookie` → `sid` is not there.
- Enter a wrong password 6 times → the 6th says "Too many attempts".
- Sign out, then press Back → you see "Sign in", not the dashboard.

## Files to read first

| File | What it does |
| --- | --- |
| `api/src/auth/auth.service.ts` | Register and login: argon2id, the dummy verify, a new session on each login |
| `api/src/auth/session.service.ts` | Create, check and delete sessions: hash lookup, 30-minute idle, 8-hour limit |
| `api/src/auth/session-cookie.ts` | The cookie flags, one comment each |
| `api/src/auth/csrf.guard.ts` | The CSRF check with `timingSafeEqual` |
| `web/src/api/interceptors.ts` | Adds `X-CSRF-Token`; on 401 clears the store and goes to `/login` |

## Security decisions

**1. The session token is stored only as a hash**

- Risk: if the `Session` table leaks (a backup, a SQL injection somewhere, a careless log), every row with a raw token is a ready-to-use login for that user.
- What the code does: the cookie holds a random 32-byte token. The database stores `SHA-256(token)`. On each request the API hashes the cookie and looks up the hash. The raw token only ever exists in the browser cookie and for a moment in API memory.
- Why SHA-256 and not argon2: argon2 is slow on purpose, to protect **weak human passwords**. A 256-bit random token can't be guessed, so a fast hash is enough. It must also be fast, because it runs on every request.
- Example: an attacker with a database copy sees `tokenHash = 3f9a…`. To use it they need a cookie whose SHA-256 is `3f9a…`, which is impossible to find.

**2. Cookie flags, one line each**

- `HttpOnly`: JavaScript can't read the cookie, so an XSS bug can't steal the session. Proof: `document.cookie` doesn't show `sid`.
- `SameSite=Lax`: the browser doesn't send the cookie with requests started by another site (forms, `fetch`, images). It still does on a normal link click to our site, so links from email keep working.
- `Secure`: the cookie is only sent over HTTPS, so nobody on café Wi-Fi can read it. It comes from config (`COOKIE_SECURE`), and the default is **true**: forgetting to set it in production can't turn it off. Local development sets `false`, because `http://localhost` isn't HTTPS.
- Also `Path=/` and `Max-Age=28800` (8 hours). The 30-minute idle limit is enforced on the server, because a cookie can't know when it was last used.

**3. The CSRF guard, and why it is needed next to SameSite**

- Risk (CSRF): another site makes **your** browser send a request to our API. The browser adds your cookie, so the request runs as you. Example: `evil.example` auto-submits a hidden form to `/api/auth/logout`, or later to "delete my scans".
- `SameSite=Lax` already blocks most of this, but it isn't enough alone:
  - Older browsers ignore `SameSite`.
  - "Same site" includes sibling subdomains: if `blog.securescan.app` were ever hacked, it counts as the same site.
  - It's one setting: a future change to `SameSite=None` (e.g. for an embed) would silently remove all protection.
- What the code does: on login, the API makes a second random value, the **CSRF token**, stores it with the session and returns it in the JSON body. Vue keeps it in memory and sends it as `X-CSRF-Token` on every POST, PUT, PATCH and DELETE. `CsrfGuard` compares it with the session's token.
- Why it works: another site can make the browser *send* our cookie, but it can't *read* our responses (same-origin policy), so it never learns the token to put in the header.
- `timingSafeEqual`: a normal `===` stops at the first wrong character, so its timing leaks how much of a guess was right. `timingSafeEqual` always compares every byte.
- Example: `POST /api/auth/logout` with the cookie but no header → `403 Missing or wrong CSRF token`, and the session keeps working. With the right header → `204`.
- Is the CSRF token in JavaScript a problem, given "no token in JS"? No. It's not a session token: on its own it signs nobody in. An attacker who can run JavaScript in our page (XSS) can already send requests as you, so hiding it would gain nothing.

**4. The dummy verify for unknown emails (timing attack)**

- Risk: the 401 message is the same for "no such email" and "wrong password". But if the API answered an unknown email almost instantly (no hash to check) and a known email only after a slow argon2 check, an attacker could time the answers and learn which emails have an account. Those addresses are then good targets for phishing or password-guessing.
- What the code does: for an unknown email, `verifyAgainstDummy()` still runs a full argon2 verify against a hash of a random password, made once with the same settings. Both paths do the same slow work.
- Example: `nobody@x.com` and `real-user@x.com` with a wrong password both cost one full argon2 verify and both get `401 {"message":"Email or password is wrong"}`. A unit test checks that the dummy verify runs. The e2e test checks that the two bodies are identical.

**5. A new token on every login (session fixation)**

- Risk (session fixation): an attacker gets a session id into the victim's browser *before* login, e.g. on a shared computer or via a sibling subdomain that can set cookies. If login kept that same id, the attacker would be signed in as the victim the moment the victim logs in.
- What the code does: login **never reuses** a session. It always creates a new random token, and if the request already carried a `sid` cookie, that old session row is deleted.
- Example: an e2e test logs in while sending an old cookie, then shows that the old cookie gets `401`.

**6. Smaller decisions**

- **argon2id** with 64 MiB memory, 3 passes and 4 threads (the library defaults, written out). Memory-hard, so GPU cracking of a stolen hash is slow.
- **Generic messages everywhere on login.** The 400 for a missing password is generic too, and login doesn't apply the 12-character rule, so a short wrong password still gets the same 401.
- **Only JSON bodies are read** (`bodyParser: false` + `useBodyParser('json', { limit: '10kb' })`). An HTML form on another site can't send `Content-Type: application/json`, so a cross-site form POST to `/api/auth/login` arrives with an empty body and gets 400. This blocks **login CSRF**: logging a victim into the *attacker's* account so the victim's scans land there. `CsrfGuard` can't cover this, because there is no session yet at login.
- **Unknown fields are rejected** (`z.strictObject`): `{"email":…, "password":…, "role":"ADMIN"}` → 400. The role is always set to `MEMBER` in code.
- **Validation errors never echo values**: only field names and rule messages, so a password never comes back in a response.
- **`Cache-Control: no-store` on every API response**: the browser never keeps a copy of `/api/auth/me`. Together with the router guard, Back after logout can't show old data.
- **Protected by default on the API too**: the `AuthGuard` is global. A new controller without `@Public()` answers 401, never "open to everyone".
- **Logout deletes the session row**, not just the cookie. Someone who copied the cookie earlier can't use it after logout. An e2e test checks this.
- **Seed credentials come only from `api/.env`**, validated with Zod. The script prints the email, never the password.
- **Passwords are cleared from the form** after each submit, so they don't stay in memory.

## Review closely

- `api/src/auth/session-token.ts`: `newRandomToken()`, `hashToken()`, `tokensMatch()`. Why the `a.length === b.length &&` check comes first (`timingSafeEqual` throws on different lengths, and the length isn't secret).
- `api/src/auth/session.service.ts`, `validate()`: hash, look up, check the idle and absolute limits (delete if ended), touch `lastSeenAt` at most once a minute.
- `api/src/auth/auth.service.ts`, `login()`: the `user ? verifyPassword : verifyAgainstDummy` line, and the `deleteByToken(previousToken)` line.
- `api/src/auth/session-cookie.ts`: the four flags.
- `api/src/auth/csrf.guard.ts`: why `!request.auth` lets login through, and why login is protected differently (JSON-only bodies).
- `api/src/auth/auth.module.ts`: the guard order (`AuthGuard`, then `CsrfGuard`) and the two named throttlers. `auth.controller.ts`: `@SkipThrottle({ login: true })` on register and the reverse on login, so each route counts only its own limit.
- `web/src/api/interceptors.ts`: why the redirect on 401 only happens if we *were* signed in (a wrong password is also a 401).
- `web/src/stores/auth.ts`: `ready()` runs `fetchMe()` once, and the router `beforeEach` awaits it. Without that, a reload on `/admin` would bounce to `/login` before the cookie was checked.

## Test results

| Suite | Result |
| --- | --- |
| `npm run lint` (oxlint + ESLint + Prettier, both apps) | ✅ passes |
| Type-check (`vue-tsc --build`, `tsc --noEmit`) | ✅ passes |
| `npm test` with PostgreSQL **stopped** | ✅ 79 web + 37 API |
| ↳ API: token helpers (random, hash, `tokensMatch`, idle/expiry/touch timing) | ✅ 9/9 |
| ↳ API: schemas (lower-case, 12–256 chars, bad email, `role` rejected, login min 1) | ✅ 5/5 |
| ↳ API: `AuthService.login` (dummy verify for unknown email, same error, old session deleted) | ✅ 3/3 |
| ↳ API: `CsrfGuard` (safe methods, no session, 4 unsafe methods, wrong/short token, right token) | ✅ 10/10 |
| ↳ Web: interceptors (header on POST/PUT/PATCH/DELETE, not GET, none when signed out, 401 → clear + `/login?redirect`, 401 on login page, 500 untouched) | ✅ 9/9 |
| ↳ Web: store (fetchMe ok/401, `ready()` once, login, register, logout clears on failure, **no storage/cookie written**) | ✅ 8/8 |
| ↳ Web: guard (+ waits for slow `/auth/me`, guest-only pages), LoginPage (+ 401/429 messages), RegisterPage | ✅ 11 + 11 + 4 |
| `npm run test:e2e` with PostgreSQL up | ✅ 30 API + 11 Playwright |
| ↳ Login: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=28800`; `Secure` when configured; only the hash stored; same 401 body; **6th attempt → 429**; new token per login; old cookie dropped; form body → 400; unknown field → 400 | ✅ 11/11 |
| ↳ Register: MEMBER + lower-case + argon2id; short password (not echoed); `role: ADMIN` → 400; duplicate → 409; 4th → 429 | ✅ 5/5 |
| ↳ `/me`: **no cookie → 401**; made-up cookie → 401; valid → user + CSRF; `no-store` | ✅ 4/4 |
| ↳ Logout: **no header → 403**; wrong → 403; another session's token → 403; **right → 204, then old cookie → 401** | ✅ 4/4 |
| ↳ Lifetime: **past 8 h → 401 and row deleted**; idle 31 min → 401; `lastSeenAt` at most once a minute | ✅ 3/3 |
| ↳ Playwright (fake API in the browser): all phase 1 flows, generic wrong-password message, sign-out sends the CSRF token and Back shows Sign in, reload keeps the session | ✅ 11/11 |

**Mutation checks:** I broke each control on purpose to prove the tests notice:

| Broken on purpose | Tests that failed |
| --- | --- |
| `CsrfGuard` always allows | 3 API e2e |
| `httpOnly: false` | 1 API e2e |
| Old session kept on login | 1 API e2e |
| No `X-CSRF-Token` header in Vue | 4 web |
| Guard doesn't wait for `/auth/me` | 5 web |
| 401 doesn't clear the store | 1 web |

**On the real stack** (`npm run dev`, real API and PostgreSQL, the seeded admin, real Chromium):

- `sid` cookie: `httpOnly: true`, `sameSite: Lax`, `path: /`, 8 hours. `secure: false` because `COOKIE_SECURE=false` locally. ✅
- `document.cookie` doesn't contain `sid`. ✅
- Signed out, `/admin` → `/login?redirect=/admin` → after login back on `/admin` → after a reload still on `/admin`. ✅
- Sign out sent `X-CSRF-Token`, the cookie was removed, and **Back showed "Sign in" on `/login`**. ✅
- 5 wrong passwords → `401 "Email or password is wrong."`, **6th → `429 "Too many attempts…"`**. ✅
- localStorage/sessionStorage hold only dev-tool keys (Vue DevTools settings, Vue Router scroll positions), present before login. No tokens. ✅

## Open questions

1. **Registration reveals which emails exist.** Login hides it carefully, but register answers 409 for a taken email, so an attacker could check emails there (slowly: 3 per hour per IP). The real fix is email verification ("if this email is free, we sent you a link"), which needs an email service. Keep the 409 for now, or plan verification for a later phase?
2. **Rate limits are per IP and in memory.** Fine on one server. On Cloud Run (phase 7) two things change: with more than one instance each keeps its own count, and behind Google's proxy every request seems to come from the proxy's IP unless Express `trust proxy` is set correctly. I suggest handling both in phase 7.
3. **`__Host-sid` cookie name in production.** The `__Host-` prefix makes the browser refuse the cookie unless it is `Secure`, `Path=/` and has no `Domain`. That blocks a sibling subdomain from planting a session cookie (fixation). It can't work on plain-http localhost, so it would be production-only. Add in phase 7?
4. **E2E tests use the development database.** They only create `…@e2e.test` users and delete them after each test, but a separate test database (`securescan_test`) would be cleaner. Worth doing now?
5. **The VIEWER role** exists (the seed creates one) but nothing treats it differently from MEMBER yet. I assume later phases define what a viewer can't do.
6. **From phase 1, still open:** move keyboard focus to the `<h1>` after navigation?

## Dependencies added

| Package | Why |
| --- | --- |
| `argon2` (api) | Required argon2id password hashing. Ships prebuilt native binaries. Node 22 has no built-in argon2. |
| `@nestjs/throttler` (api) | Required rate limiting, the official Nest package |
| `cookie-parser` + `@types/cookie-parser` (api) | Reads the `sid` cookie. Express 5 doesn't parse cookies itself. |
| `tsx` (api, dev) | Runs `prisma/seed.ts` directly. Node's built-in TypeScript support can't follow the generated client's `.js` imports. |
