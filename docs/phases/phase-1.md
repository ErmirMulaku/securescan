# Phase 1 — Vue pages, router and layout

**Goal:** every screen exists and you can click between them, with fake data. No real login yet.

Read `CLAUDE.md` first and follow its rules. Build only this phase.

## Build (all in `web/`)

1. **Routes** in `src/router/index.ts`:

   | Path | Page | Meta |
   | --- | --- | --- |
   | `/login` | LoginPage | public |
   | `/` | DashboardPage | `requiresAuth` |
   | `/scans/new` | NewScanPage | `requiresAuth` |
   | `/scans/:id` | ScanResultPage | `requiresAuth` |
   | `/audits` | AuditsPage | `requiresAuth` |
   | `/admin` | AdminPage | `requiresAuth`, `roles: ['admin']` |
   | anything else | NotFoundPage | public |

2. **Layouts:** `AppLayout` (top bar with app name and user menu, side menu) for signed-in pages,
   `AuthLayout` for `/login`. Responsive: below 768 px the side menu becomes a top menu.
   Accessible: real `<button>` and `<a>` elements, labels on inputs, visible focus styles.

3. **Pinia store `useAuthStore`** with a **fake** user for now, clearly marked
   `// TODO phase 2: replace with the real API`. State: `user` (`id`, `email`, `role`) or `null`.
   Getters: `isLoggedIn`, `isAdmin`. Fake rule: an email starting with `admin` signs in as admin,
   anything else as member.

4. **Router guard** (`beforeEach`):
   - Not signed in on a `requiresAuth` page → `/login?redirect=<path>`.
   - Wrong role → `/`.
   - After login, go to `redirect` **only if it is a relative path inside the app**
     (starts with `/`, not `//`, no scheme). Otherwise go to `/`. This prevents an
     open redirect like `/login?redirect=https://evil.example`.

5. **`ScanForm.vue`**: a URL input with `v-model`, a `computed` that checks the URL
   (`http` or `https`, has a host, at most 2048 characters), an error message under the input,
   and `emit('submit', url)`. No network call yet.

6. **Pages with fake data:** Dashboard (list of recent scans), ScanResultPage (a fake grade and
   a list of headers, every value shown as `{{ }}` text), Audits and Admin as simple placeholders.

## Tests (Vitest)

- `ScanForm`: valid and invalid URLs (`ftp://x`, `javascript:alert(1)`, no host, 3000 characters).
- Router guard: redirect to login, wrong role, and the open-redirect cases
  (`https://evil.example`, `//evil.example`, `javascript:…`) all go to `/`.
- Auth store: fake login, logout, `isAdmin`.

## Done when

- [ ] Every page opens from the menu; the layout works on a narrow window
- [ ] `/admin` sends a member back to `/`
- [ ] `/login?redirect=https://evil.example` lands on `/` after login
- [ ] `npm run lint` and `npm test` pass
- [ ] `docs/phases/phase-1-review.md` written, one local commit, nothing pushed

## Review closely (put these in the review file)

- The router guard and the redirect check, and why the guard is **not** real security.
- `ScanForm.vue`: `v-model`, `computed`, `emit`.
- The Pinia store and how a component reads it.

When done, stop and write: "Phase 1 is ready for review."
