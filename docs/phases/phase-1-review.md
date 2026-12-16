# Phase 1 review: Vue pages, router and layout

## What I built

- 7 routes: `/login`, `/`, `/scans/new`, `/scans/:id`, `/audits`, `/admin` (admins only) and a "page not found" for anything else.
- Two layouts: `AppLayout` (top bar, user menu, side menu, API status) and `AuthLayout` (centered card for `/login`). Below 768 px the side menu becomes a row of links under the top bar.
- A Pinia store `useAuthStore` with a **fake** login: an email starting with `admin` signs in as admin, anything else as member.
- A router guard: signed out → `/login?redirect=…`, wrong role → `/`, and a redirect check that blocks open redirects.
- `ScanForm.vue`: URL input with `v-model`, a `computed` check, an error under the input, and `emit('submit', url)`.
- Pages with fake data. The scan result includes a header value that is an XSS attack on purpose, to show `{{ }}` keeps it harmless.

## How to run it

```sh
npm run dev                  # open http://localhost:5173 → you land on /login
                             # sign in as member@example.com or admin@example.com (any password)
npm run lint
npm test                     # 58 web + 8 API unit tests, no database needed
npm run test:e2e             # API tests (needs docker compose up -d) + 8 Playwright tests
```

Try these by hand:

- `http://localhost:5173/admin` as a member → you land on `/`.
- `http://localhost:5173/login?redirect=https://evil.example` → sign in → you land on `/`.
- Make the window narrow → the side menu moves to the top.

## Files to read first

| File | What it does |
| --- | --- |
| `web/src/router/guard.ts` | The `beforeEach` logic: login needed? right role? |
| `web/src/router/safeRedirect.ts` | Decides if `?redirect=` is safe to follow |
| `web/src/router/routes.ts` | All routes, with `meta: { requiresAuth, roles }` |
| `web/src/stores/auth.ts` | The Pinia store: `user`, `isLoggedIn`, `isAdmin`, fake `login`/`logout` |
| `web/src/components/ScanForm.vue` | `v-model` + `computed` + `emit` |

## Security decisions

**1. The router guard is comfort, not security**

- Risk: thinking "the admin page is protected" because Vue won't show it. All the code runs in the user's browser. Anyone can open dev tools, set `user.role = 'admin'` in the Pinia store, and the guard lets them in.
- What the code does: the guard only decides **which screen to show**. It saves honest users from seeing pages they can't use. Real protection comes in phase 2: the API checks the session and role on **every request**, so a faked admin page would get `403` for every piece of data.
- Example: a member hides the guard with dev tools and opens `/admin`. In phase 1 they see a placeholder. From phase 2 on they see an empty page, because `GET /api/admin/...` answers `403`.

**2. Open redirect check (`safeRedirect`)**

- Risk: `/login?redirect=…` is built from the URL, and anyone can write the URL. An attacker sends `https://securescan.app/login?redirect=https://evil.example` by email. The victim sees the real domain and signs in. Without a check, the app forwards them to a fake copy that says "wrong password, try again" and steals it.
- What the code does: two layers.
  1. Quick, readable rules: must be a string, must start with `/`, must not start with `//` or `/\`.
  2. The real check: `new URL(value, base)` and the result must have **the same origin** as the base. The URL parser handles tricks the rules might miss. It removes tabs and newlines exactly like the browser does, so `"/\t/evil.example"` becomes `//evil.example` and is caught.
- Example: `?redirect=/audits` → `/audits`. `?redirect=//evil.example` → `/`. `?redirect=javascript:alert(1)` → `/`. `?redirect=a&redirect=b` (an array) → `/`.
- Bonus: after login, the role check still runs. A member with `?redirect=/admin` lands on `/`.
- Honest note: `router.replace()` itself can only change the path inside the app, so it would not jump to `evil.example` on its own. The check still matters, because later code may use `window.location.href = redirect` (e.g. a full reload after a real login), and that **would** leave the site. The check makes the value safe no matter how it is used. I confirmed the tests catch the bug: with the check removed, all 4 open-redirect tests fail.

**3. Protected by default**

- Risk: in phase 5 someone adds a new page and forgets `requiresAuth: true`, so the page is open to everyone.
- What the code does: `requiresAuth: true` sits **once on the parent** `AppLayout` route. Vue Router merges parent `meta` into `to.meta`, so every child page is protected automatically. Public pages live under `AuthLayout`.
- Example: adding `{ path: 'reports', component: ReportsPage }` under `AppLayout` is protected without writing anything.

**4. No `v-html`: data from scanned sites is shown as text**

- Risk: a scanned site controls its own header values. A header like `<img src=x onerror="alert(document.cookie)">` shown with `v-html` runs the script in **our** page (stored XSS).
- What the code does: every value uses `{{ }}`. Vue turns `<` into `&lt;`, so the browser shows the characters and never creates an `<img>`.
- Example: the fake scan `demo-1` has exactly this header. A test checks that the text is on the page **and** that no `<img>` element exists.

**5. The scan form uses an allow-list of schemes**

- Risk: a block-list like "refuse `javascript:`" misses `data:`, `file:`, `vbscript:` and anything invented later.
- What the code does: the URL is parsed with `new URL()`, and only `http:` and `https:` are accepted. It also needs a host and at most 2048 characters. The length is checked **before** parsing, so a huge string is refused straight away.
- Example: `ftp://x`, `javascript:alert(1)`, `file:///etc/passwd`, `http://` and `example.com` are all refused, with a message under the field.
- This is comfort too. The API (later phase) must check the URL again, plus things Vue cannot judge, like `http://169.254.169.254` (cloud metadata) or `http://localhost` (SSRF).

**6. The fake user lives in memory only**

- The store keeps `user` in a `ref`, never in `localStorage` or `sessionStorage`. A reload signs you out. This is on purpose: phase 2 puts the session in an httpOnly cookie, which JavaScript can't read, so an XSS bug can't steal it.
- The password field is ignored and never stored.

## Accessibility

- Real `<a>` (via `RouterLink`) and `<button>` elements, never a clickable `<div>`.
- Every input has a `<label for>`. Errors are linked with `aria-describedby` and `aria-invalid`, and use `role="alert"` so screen readers read them out.
- `:focus-visible` shows a 3 px ring for keyboard users. A "Skip to main content" link is the first focusable element.
- The user menu button has `aria-expanded`, and Escape closes it.
- The current menu item is styled from `aria-current="page"`, which `RouterLink` sets automatically.
- Header statuses are words ("Pass", "Warning", "Missing"), not just colours.
- Each route has a `document.title` (`Dashboard · SecureScan`), which screen readers announce.
- Dark mode follows the system setting.

## Review closely

- `router/guard.ts`, `authGuard()`: why it returns a route instead of calling `next()`, why `to.meta` (merged) works for nested routes, and **why it is not security** (decision 1).
- `router/safeRedirect.ts`: the two layers and the `url.origin !== BASE` line. Be ready to explain `//evil.example` (protocol-relative URL) and `/\evil.example` (browsers treat `\` like `/`).
- `pages/LoginPage.vue`, `onSubmit()`: `router.replace(safeRedirect(route.query.redirect))`. Why `replace` and not `push`: the login page leaves the history, so Back doesn't return to it.
- `components/ScanForm.vue`:
  - `v-model="url"` keeps the input and the `url` ref in sync, both ways.
  - `error` is a `computed`: it recalculates only when `url` changes, and the template just reads it.
  - `defineEmits<{ submit: [url: string] }>()` gives a typed event. The parent listens with `@submit="startScan"`. The form doesn't know what happens next, so it stays reusable.
- `stores/auth.ts`: a "setup store". `ref` = state, `computed` = getters, functions = actions. A component reads it with `const auth = useAuthStore()` and then `auth.isAdmin`. See `AppLayout.vue` (Admin link) and `UserMenu.vue` (email and sign-out).
- `main.ts`: why `app.use(createPinia())` comes **before** `app.use(router)` (the guard reads the store during the very first navigation).
- `router/meta.ts`: TypeScript module augmentation, so `meta: { requireAuth: true }` (typo) is a compile error.

## Test results

| Suite | Result |
| --- | --- |
| `npm run lint` (oxlint + ESLint + Prettier, both apps) | ✅ passes |
| Type-check (`vue-tsc --build`) | ✅ passes |
| Auth store: starts signed out, member, admin (any case), `notadmin@` is member, logout | ✅ 5/5 |
| `safeRedirect`: 4 good paths kept; 10 bad strings and 3 bad types → `/` | ✅ 17/17 |
| Router guard (real routes, in-memory history): 5 pages → login with redirect, public pages, member, member on `/admin` → `/`, admin on `/admin` | ✅ 9/9 |
| `ScanForm`: 3 valid URLs, trimming, 7 invalid (incl. `ftp://x`, `javascript:alert(1)`, no host, 3000 chars), exactly 2048 OK, no error before typing | ✅ 13/13 |
| `LoginPage`: back to wanted page, default `/`, 4 open redirects → `/`, member + `?redirect=/admin` → `/`, empty email | ✅ 8/8 |
| `ScanResultPage`: grade and headers, XSS value shown as text with no `<img>`, unknown id | ✅ 3/3 |
| `ApiStatus` (moved from phase 0's home page) | ✅ 3/3 |
| API unit + e2e (unchanged) | ✅ 8/8 + 3/3 |
| Playwright: every page from the menu, member hidden link + `/admin` → `/`, evil redirect → `/`, come back after login, narrow window, scan form | ✅ 8/8 |

Also checked:

- **Mutation check:** with `safeRedirect` removed from `LoginPage`, all 4 open-redirect tests fail. ✅
- **Screenshots** at 1280 px (light) and 375 px (dark): menu at the top on the phone, no sideways scroll, the XSS header value shows as text, no console errors. ✅
- I first wrote the redirect assertion in a helper function. oxlint flagged those tests as having no assertions, so I moved `expect` back into each test.
- `vue-tsc` first failed: the Vitest type project didn't see the `RouteMeta` types. Fixed by importing `./meta` from `guard.ts` and `routes.ts`.

## Changes outside the phase prompt

- Phase 0's home page (`HomeView.vue`) became the `ApiStatus` component, shown in the footer of both layouts. `/` now needs a login, so the phase 0 Playwright tests now check `/login`.
- `src/utils/formatDate.ts`: one date format for the dashboard and the result page.
- `src/assets/base.css`: colour variables (light and dark), focus ring, form, button and table styles.

## Open questions

1. **A reload signs you out** (the fake user is only in memory). Fine until phase 2, when the cookie session fixes it. OK?
2. **Focus after navigation:** when you click a menu link, keyboard focus stays on the link instead of moving to the new page. Screen readers do hear the new `document.title`. Moving focus to the `<h1>` would be a small add-on. Now, or with a later polish phase?
3. **Branch:** this is `feature/phase-1-pages`, created from `feature/phase-0-setup`, because `main` has no commits yet and your global rules block commits to `main`. When you merge phase 0, this branch follows on top.

## Dependencies added

None.
