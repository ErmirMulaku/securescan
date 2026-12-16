# Phase 7 — Deploy to Google Cloud Run

**Goal:** a live HTTPS link, deployed the way a security company expects: no stored keys,
least privilege, secrets in Secret Manager.

Read `CLAUDE.md` first and follow its rules. Build only this phase.

**Important:** do **not** run any `gcloud` command or create anything in Google Cloud yourself.
Ermir runs those steps. Write the code and the step-by-step guide only.

## Build

1. **`Dockerfile`** (multi-stage)
   - Build stage: install, build web and API, generate the Prisma client.
   - Run stage: `node:22-slim`, production dependencies only, `web/dist` and the API build
     copied in, runs as the non-root `node` user, `NODE_ENV=production`, `HOST=0.0.0.0`,
     listens on `$PORT`.
   - On start: `prisma migrate deploy`, then start the API.
   - A `.dockerignore` that keeps out `node_modules`, `.env*`, `.git`, tests and docs.

2. **`.github/workflows/deploy.yml`**, on push to `main`:
   lint and test → build the image → push to Artifact Registry → deploy to Cloud Run.
   Authentication with **Workload Identity Federation** (`google-github-actions/auth`), so no
   JSON key exists anywhere. The project, region and service names come from GitHub repository
   variables, not from the code.

3. **Cloud Run settings** (in the workflow): region `europe-west1`, min instances 0,
   max instances 2, `TRUST_PROXY=true`, `DATABASE_URL` and `SESSION_SECRET` read from
   **Secret Manager**, and the dedicated runtime service account.

4. **`docs/deploy.md`**: the exact commands Ermir runs, in order, each with one line on what it
   does and why:
   1. Create the project and turn on Cloud Run, Artifact Registry, Secret Manager and IAM
      Credentials.
   2. Create the Artifact Registry repository.
   3. Create the Neon database and save `DATABASE_URL` (with `sslmode=require`) and a random
      `SESSION_SECRET` in Secret Manager.
   4. A **runtime** service account that can only read those two secrets.
   5. A **deployer** service account with only what deploying needs (Cloud Run admin, Artifact
      Registry writer, and "act as" the runtime account only).
   6. The Workload Identity pool and provider, limited to the repository
      `ErmirMulaku/securescan`.
   7. The GitHub repository variables to set.
   8. A budget alert at 10 EUR a month.
   9. Seed the admin and demo viewer accounts against the production database.
   10. Optional, later: a custom domain through Cloudflare.

## Done when

- [ ] `docker build` works locally and the container starts with a local `.env`
- [ ] `git grep` finds no secrets in the repo
- [ ] `docs/deploy.md` is complete and in order
- [ ] `docs/phases/phase-7-review.md` written; one local commit; nothing pushed

## Review closely (put these in the review file)

- How Workload Identity Federation works, in 4 simple steps.
- Why two service accounts, and what each one can and cannot do.
- Why the container runs as a non-root user.

When done, stop and write: "Phase 7 is ready for review."
