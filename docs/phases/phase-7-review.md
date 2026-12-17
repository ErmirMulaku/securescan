# Phase 7 review: deploy to Google Cloud Run

> **Superseded by phase 7b (AWS Lambda).** See [phase-7b-review.md](phase-7b-review.md) and [`docs/deploy.md`](../deploy.md).

**I didn't run any `gcloud` command and didn't create anything in Google Cloud.** This phase is code plus a guide (`docs/deploy.md`) that you follow yourself.

## What I built

- **`Dockerfile`** (multi-stage, `node:22-slim`):
  - The build stage compiles both apps and generates the Prisma client.
  - The run stage has production dependencies only, runs as the non-root `node` user, sets `NODE_ENV=production`, `HOST=0.0.0.0` and `PORT=8080`, and at start runs `prisma migrate deploy` then the API.
  - **`.dockerignore`** keeps out `node_modules`, every `.env*`, `.git`, tests and docs.
- **`.github/workflows/deploy.yml`**: on push to `main`, a **test** job, then a **deploy** job.
  - **Test:** lint, type-check, unit tests, the full e2e run against a throwaway Postgres, and `npm audit`.
  - **Deploy:** Workload Identity Federation (no key) → build → push to Artifact Registry → `gcloud run deploy`.
  - All names come from GitHub repository variables.
- **Cloud Run settings** in the workflow: `europe-west1` (via the variable), min 0 / max 2 instances, `TRUST_PROXY=1`, `DATABASE_URL` and `SESSION_SECRET` from Secret Manager, the dedicated runtime service account.
- **`docs/deploy.md`**: all 10 steps in order, each command with one line on what it does and why.
- **`SESSION_SECRET` is now used:** session tokens are hashed with HMAC-SHA-256 keyed by it, which gives an "everyone out" switch.

## How to run it

```sh
docker build -t securescan:local .
# run it against the local database (Compose network), with your api/.env
docker run --rm --network securescan_default -p 127.0.0.1:18080:8080 \
  --env-file api/.env -e HOST=0.0.0.0 -e PORT=8080 \
  -e DATABASE_URL="postgresql://securescan:<password>@db:5432/securescan" \
  securescan:local
# → http://127.0.0.1:18080
```

`HOST`, `PORT` and the database host are overridden because `api/.env` is written for your laptop (`127.0.0.1`, `localhost`), not for a container. Port 8080 on your Mac is already taken by another web server (an Apache answered), hence 18080.

Deploying: follow `docs/deploy.md` from step 1.

## Files to read first

| File | What it does |
| --- | --- |
| `Dockerfile` | Two stages; the comments explain every step |
| `api/docker-start.sh` | Migrations, then `exec node`, so Node is PID 1 and gets the stop signal |
| `.github/workflows/deploy.yml` | Test job, then the keyless deploy job |
| `docs/deploy.md` | The 10 steps you run |
| `api/src/auth/session-token.ts` | `hashToken(token, secret)`: HMAC with `SESSION_SECRET` |

## Security decisions

### How Workload Identity Federation works, in 4 simple steps

The old way: create a service account **JSON key** and paste it into GitHub secrets. That key works from anywhere, for anyone who copies it, until someone remembers to delete it. With WIF, **no key exists at all**:

1. **GitHub vouches for the run.** When the deploy job starts, GitHub gives it a short-lived **OIDC token**, a signed note saying "this is a workflow run of `ErmirMulaku/securescan`, branch `main`". Only jobs with `permissions: id-token: write` can ask for one, and only the deploy job has that.
2. **Google checks the note.** `google-github-actions/auth` sends it to Google's Security Token Service.
   - Google checks GitHub's signature, then our **provider's condition**: `repository_id` must be our repository's numeric id **and** `ref` must be `refs/heads/main`.
   - A fork, a pull-request run, another repository, or a re-created repository with the same name is refused here.
3. **Google swaps it for a short-lived token.** The pool trusts that repository to act as **one** service account, the deployer. The run gets a Google access token for it that **expires within the hour**.
4. **The job deploys with that token, then it's gone.** Nothing is stored. A leaked token dies on its own within the hour, and there's no key to rotate, leak or forget.

Example: if someone copied every GitHub secret and variable in the repository, they still couldn't deploy. The variables aren't secrets, and there's nothing else.

### Why two service accounts, and what each can and cannot do

| | **Runtime** (`securescan-runtime`) | **Deployer** (`securescan-deployer`) |
| --- | --- | --- |
| Who uses it | The running container, every request | The GitHub deploy job, a few minutes per deploy |
| Can | Read the secrets `database-url` and `session-secret` (granted on those two secrets, not the project) | Deploy Cloud Run services (`run.admin`); push images to **one** Artifact Registry repository; "act as" **the runtime account only** |
| Cannot | Deploy, push images, read other secrets, change IAM, see other projects | Read the secrets, create keys, touch the database, IAM or billing, act as any other account |

- **Why split them:** each account has only the permissions its own job needs.
  - **App taken over** (for example through a bug like SSRF): the attacker gets the runtime account. That can read two values the app already knows, and nothing more: no redeploying, no new images, no reaching into the rest of the project.
  - **Deploy pipeline taken over:** the attacker can ship a new version, which is bad but visible in the history. They still can't read the database password or the session key from Secret Manager.
- **The default account isn't used:** without `--service-account`, Cloud Run uses the default compute account, which usually has **Editor** on the whole project. Naming the runtime account explicitly avoids that.

### Why the container runs as a non-root user

- **Inside a container, root is still root.** Container isolation is a wall, not a vault, and kernel or runtime bugs that let a process climb out of a container are found regularly. They're far easier to use as root.
- **What a non-root process can't do:** install tools (`apt-get`), change system files, bind to low ports, or **rewrite the app's own code** so an attack survives a restart.
- **Proof** on the image I built (`id` and `touch` inside the running container):
  - The process runs as `uid=1000(node)`, and PID 1 is `node` (via `exec` in `docker-start.sh`), not a shell.
  - `touch /app/api/dist/x` gives "Permission denied", and so does `touch /app/node_modules/x`. The code and dependencies are owned by root and read-only for `node`.
- **A side effect that shows the point:** the first image failed to start. Prisma wanted to download its migration engine **at startup**, into `node_modules`, and the `node` user wasn't allowed to write there. The fix was to download it **at build time**, as root, so it's baked into the image. A running app shouldn't be able to change its own files.

### Other decisions

- **Secrets never pass through GitHub:** `--set-secrets DATABASE_URL=database-url:latest,…`. Cloud Run reads them from Secret Manager at start, as the runtime account. The deploy guide stores them with `read -s` and pipes, so they never appear on screen, in shell history or in a file.
- **`.dockerignore`:** no `.env` file can end up in an image (`**/.env`, `**/.env.*`). Checked inside the running container: no `.env` anywhere, no test files.
- **Production dependencies only** in the run stage: no Vite, Playwright, ESLint or Vitest in production. Less code means fewer CVEs to care about.
- **Native modules match:** the run stage installs its own dependencies on the same `node:22-slim` system, so argon2's native binary matches what the container runs.
- **`concurrency`** in the workflow: two pushes never deploy at the same time.
- **`permissions: contents: read`** by default. Only the deploy job may request the OIDC token.
- **Optional `production` environment** with you as required reviewer (described in `docs/deploy.md`): every deploy then waits for your approval.
- **`512Mi` memory:** argon2 uses 64 MiB per hash, and Node runs at most 4 at once (libuv thread pool), so logins can't run the instance out of memory.

## Where I changed the plan (please check)

1. **`TRUST_PROXY=1` instead of `TRUST_PROXY=true`.**
   - Phase 6 deliberately refuses `true`. Express would then take the **first** address in `X-Forwarded-For`, which the **client** writes, so anyone could fake their IP and get around the login and scan rate limits.
   - Cloud Run has exactly one trusted proxy in front of the container (Google's front end), which appends the real client IP. `1` means "trust that one hop", which is the correct and safe value.
   - With Cloudflare's proxy turned on later, it would be `2` (`docs/deploy.md`, step 10).
2. **`SESSION_SECRET` became the HMAC key for session tokens.** Until now the app had no such secret: session tokens are 256-bit random values stored as SHA-256 hashes. Rather than store an unused secret, the hashes are now `HMAC-SHA-256(SESSION_SECRET, token)`. What that adds:
   - **A kill switch:** set a new `SESSION_SECRET` and redeploy, and every stored hash stops matching, so everyone is signed out at once (e.g. after an incident). An e2e test proves it: the old cookie works, the app restarts with a new secret, the same cookie gets 401.
   - A copy of the database alone can't be used to check a guessed token.
   - The env check requires at least 32 characters and never prints the value.
   - Side effect: your existing local sessions became invalid once, so you need to sign in again.
3. **`prisma` moved from devDependencies to dependencies,** because the container runs `prisma migrate deploy` at start.
4. **`npm run build-only -w web` in the image** (no type-check). Type-checking runs in CI and `npm run lint`, and the image build leaves the test files out, so type-checking them there can't work.

## Review closely

- `Dockerfile`: the stage split, `npm ci --omit=dev --workspace api` (and why install scripts are on there), `USER node`, `CMD`.
- `api/docker-start.sh`: `set -e` (no start with failed migrations) and `exec`.
- `.dockerignore`: `**/.env`, `**/.env.*`.
- `deploy.yml`:
  - the `permissions` blocks;
  - `google-github-actions/auth` with `vars.WIF_PROVIDER` / `vars.DEPLOYER_SERVICE_ACCOUNT`;
  - the `--set-secrets` and `--service-account` flags;
  - `TRUST_PROXY=1`.
- `docs/deploy.md`:
  - step 4 (secret-level binding);
  - step 5 (`serviceAccountUser` on the runtime account only);
  - step 6 (the `--attribute-condition`).
- `session-token.ts` / `session.service.ts`: `hashToken(token, this.env.SESSION_SECRET)`.

## Test results

| Check | Result |
| --- | --- |
| `docker build -t securescan:local .` | ✅ builds (607 MB) |
| Container starts with the local `.env` | ✅ migrations ran ("No pending migrations to apply"), Nest started, `/api/health` → `{"ok":true,"db":"up"}`, `/` has the full CSP and HSTS |
| Login through the container | ✅ 200, `sid` is `HttpOnly` and `Secure` (production), `/api/auth/me` → ADMIN |
| Non-root | ✅ `uid=1000(node)`, PID 1 is `node`, writing to `dist/` or `node_modules/` → Permission denied |
| Image contents | ✅ no `.env` anywhere, no test files |
| **`git grep` for secrets** | ✅ only `.env.example` files tracked; real `.env` files ignored; no private keys, AWS/Google/GitHub/Slack/Stripe tokens; no connection string with a real password; the real `SESSION_SECRET` and seed passwords appear nowhere in Git |
| `npm run lint`, type-checks | ✅ |
| `npm test` (PostgreSQL stopped) | ✅ 122 web + 192 API (new: HMAC with secret, rotation, env check for `SESSION_SECRET`) |
| `npm run test:e2e` | ✅ 92 API (new: **secret rotation signs everyone out**) + 14 Playwright + 2 Playwright (production) |
| **CI simulation:** all suites with `api/.env` moved away, only the workflow's environment variables | ✅ same results; `api/.env` restored, byte-for-byte identical |
| `npm audit --audit-level=high` | ✅ exit 0 |

Not tested, because it can't be without Google Cloud: the deploy job itself. It runs the first time you push to `main` after following `docs/deploy.md`.

## Open questions

1. **Pin GitHub Actions to commit SHAs?** The workflow uses version tags (`actions/checkout@v4`, `google-github-actions/auth@v2`). A tag can be moved by whoever controls that action's repository. A full commit SHA can't. Supply-chain best practice is SHAs (with Dependabot keeping them current). I didn't want to write SHAs from memory, so they should be looked up when you set up the repository.
2. **Rate limits per instance:** with up to 2 instances, a client can get up to twice the limit if its requests reach both. OK for a portfolio site, or should the limits move to a shared store later?
3. **Neon direct vs pooled connection:** the guide uses the direct connection (Prisma migrations need it, and 2 instances × 10 connections stays well under Neon's limit). Fine?
4. **Still open from earlier phases:**
   - phase 1: focus after navigation;
   - phase 3: certificate errors, long CSP values;
   - phase 4: Multer messages;
   - phase 5: audit-log fail-open, admin "all scans", UTC day;
   - phase 6: Zod vs `ValidationPipe`, 10 KB body limit, moderate audit findings.

## Dependencies added

None new. `prisma` moved from `devDependencies` to `dependencies` (needed at container start for migrations).
