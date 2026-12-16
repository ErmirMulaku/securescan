# Deploying SecureScan to Google Cloud Run

You run every command here yourself, in order. Nothing in this repository creates cloud resources on its own: the GitHub workflow only deploys **after** these steps exist.

**What you end up with:**
- One Cloud Run service in `europe-west1` (scales to zero, at most 2 instances), serving the app and `/api` over HTTPS.
- A Neon PostgreSQL database.
- Two secrets in Secret Manager.
- Two service accounts with the least privilege each needs.
- GitHub deploys with **no stored key anywhere** (Workload Identity Federation).

**Before you start:**
- The [gcloud CLI](https://cloud.google.com/sdk/docs/install), signed in: `gcloud auth login`
- The [GitHub CLI](https://cli.github.com/), signed in: `gh auth login`
- A Google Cloud billing account: `gcloud billing accounts list` shows its id
- A [Neon](https://neon.tech) account (free tier is enough)
- The code on GitHub at `ErmirMulaku/securescan`, with this branch merged into `main` through a pull request

**Set these once per terminal session.** Every command below uses them:

```sh
export PROJECT_ID="securescan-$RANDOM"        # must be unique across all of Google Cloud
export REGION="europe-west1"                  # Belgium: close to you, low carbon, supports everything below
export REPOSITORY="securescan"                # Artifact Registry repository (holds the images)
export SERVICE="securescan"                   # Cloud Run service name
export GITHUB_REPO="ErmirMulaku/securescan"
export BILLING_ACCOUNT="XXXXXX-XXXXXX-XXXXXX" # from: gcloud billing accounts list
export RUNTIME_SA="securescan-runtime@${PROJECT_ID}.iam.gserviceaccount.com"
export DEPLOYER_SA="securescan-deployer@${PROJECT_ID}.iam.gserviceaccount.com"
echo "Project: $PROJECT_ID"                   # write this down: you need it again later
```

---

## 1. Create the project and turn on the APIs

```sh
gcloud projects create "$PROJECT_ID" --name="SecureScan"
```
A separate project keeps SecureScan's permissions and costs apart from anything else you have.

```sh
gcloud config set project "$PROJECT_ID"
```
Makes every following command act on this project, so nothing lands in the wrong one.

```sh
gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT"
```
Cloud Run, Artifact Registry and Secret Manager need billing on, even within the free tier.

```sh
gcloud services enable \
  run.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  iamcredentials.googleapis.com \
  iam.googleapis.com \
  sts.googleapis.com \
  billingbudgets.googleapis.com
```
Turns on only what is used:
- Cloud Run (hosting), Artifact Registry (images), Secret Manager (secrets);
- IAM Credentials + STS (swapping GitHub's token for a short-lived Google token);
- IAM (service accounts, the identity pool), Billing Budgets (step 8).

## 2. Create the Artifact Registry repository

```sh
gcloud artifacts repositories create "$REPOSITORY" \
  --repository-format=docker \
  --location="$REGION" \
  --description="SecureScan container images"
```
A private image registry in the same region as Cloud Run, so pulls are fast and free. GitHub pushes images here, and Cloud Run pulls from here.

## 3. Create the database and the two secrets

**Neon (in the browser):**
1. New project → name `securescan`, PostgreSQL 16, region **AWS Europe Central (Frankfurt)**, the closest to `europe-west1`.
2. Dashboard → **Connection string** → switch **off** "Connection pooling" (Prisma migrations need a direct connection).
3. Copy the string. It must end in `?sslmode=require`: the database password then always travels encrypted.

**Save the connection string in Secret Manager:**

```sh
read -rs DATABASE_URL    # paste the Neon string, press Enter (not shown, not saved in shell history)
printf '%s' "$DATABASE_URL" | gcloud secrets create database-url \
  --replication-policy=automatic --data-file=-
unset DATABASE_URL
```
- The database password goes to Secret Manager **only**. Not into Git, not into GitHub, not into a file.
- `--data-file=-` reads from the pipe, so the value never appears on a command line.

```sh
openssl rand -base64 48 | tr -d '\n' | gcloud secrets create session-secret \
  --replication-policy=automatic --data-file=-
```
- A random 64-character key that the API uses to hash session tokens (HMAC). Nobody ever sees it.
- To sign every user out at once (for example after an incident), add a new version: run the same command with `gcloud secrets versions add session-secret --data-file=-`, then redeploy.

## 4. The runtime service account (what the app runs as)

```sh
gcloud iam service-accounts create securescan-runtime --display-name="SecureScan runtime"
```
- The identity the running container gets.
- Without it, Cloud Run would use the project's default account, which has far too many permissions.

```sh
for SECRET in database-url session-secret; do
  gcloud secrets add-iam-policy-binding "$SECRET" \
    --member="serviceAccount:${RUNTIME_SA}" \
    --role="roles/secretmanager.secretAccessor"
done
```
- Read access to **these two secrets only**: the binding is on each secret, not on the project.
- That is the **only** permission this account has. If the app were taken over, the attacker's cloud powers would be "read two values the app already knows".

## 5. The deployer service account (what GitHub deploys as)

```sh
gcloud iam service-accounts create securescan-deployer --display-name="SecureScan GitHub deployer"
```
A separate identity for deploying, so the deploy powers and the runtime powers never sit in one place.

```sh
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${DEPLOYER_SA}" \
  --role="roles/run.admin" \
  --condition=None
```
- Create and update Cloud Run services.
- `run.admin` rather than `run.developer`, because `--allow-unauthenticated` (making the site public) needs the right to set the service's access policy.

```sh
gcloud artifacts repositories add-iam-policy-binding "$REPOSITORY" \
  --location="$REGION" \
  --member="serviceAccount:${DEPLOYER_SA}" \
  --role="roles/artifactregistry.writer"
```
Push images to **this one repository** only, not to any other registry in the project.

```sh
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
  --member="serviceAccount:${DEPLOYER_SA}" \
  --role="roles/iam.serviceAccountUser"
```
- "Act as" the runtime account: needed to start Cloud Run **with** that identity.
- It's granted on the runtime account only, so the deployer can't act as any other account in the project.

The deployer **cannot**:
- read the secrets;
- create keys;
- touch the database, IAM, billing, or other projects.

## 6. Workload Identity Federation (no JSON key, ever)

```sh
export PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
export GITHUB_REPO_ID="$(gh api "repos/${GITHUB_REPO}" --jq .id)"
```
- The project **number** goes into the provider path.
- The repository's numeric **id** stays the same even if the repository is renamed, or deleted and re-created by someone else under the same name.

```sh
gcloud iam workload-identity-pools create github \
  --location=global \
  --display-name="GitHub Actions"
```
A pool is a "trusted outside identity provider" list for this project; this one is only for GitHub.

```sh
gcloud iam workload-identity-pools providers create-oidc securescan-repo \
  --location=global \
  --workload-identity-pool=github \
  --display-name="securescan main branch" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository_id == '${GITHUB_REPO_ID}' && assertion.ref == 'refs/heads/main'"
```
- Google accepts GitHub's signed tokens, but **only** from your repository (matched by its numeric id) and **only** from the `main` branch.
- A pull request, a fork or any other repository gets refused before any permission is even looked at.

```sh
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER_SA" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository_id/${GITHUB_REPO_ID}"
```
Lets workflow runs from that repository (and nothing else) become the deployer account for a few minutes at a time.

## 7. The GitHub repository variables

```sh
gh variable set GCP_PROJECT_ID           --repo "$GITHUB_REPO" --body "$PROJECT_ID"
gh variable set GCP_REGION               --repo "$GITHUB_REPO" --body "$REGION"
gh variable set ARTIFACT_REPOSITORY      --repo "$GITHUB_REPO" --body "$REPOSITORY"
gh variable set CLOUD_RUN_SERVICE        --repo "$GITHUB_REPO" --body "$SERVICE"
gh variable set RUNTIME_SERVICE_ACCOUNT  --repo "$GITHUB_REPO" --body "$RUNTIME_SA"
gh variable set DEPLOYER_SERVICE_ACCOUNT --repo "$GITHUB_REPO" --body "$DEPLOYER_SA"
gh variable set WIF_PROVIDER             --repo "$GITHUB_REPO" \
  --body "projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/providers/securescan-repo"
```
- `.github/workflows/deploy.yml` reads these. None is a secret: knowing a project id or a service account's email gives no access.
- The workflow names no project, so the same code could deploy to a test project with different variables.

**Optional but recommended:** in GitHub → Settings → Environments → `production`, add yourself as a **required reviewer**. Every deploy then waits for your click.

**Now deploy:** merge into `main`, or re-run the workflow from the Actions tab. Then:

```sh
gcloud run services describe "$SERVICE" --region="$REGION" --format='value(status.url)'
curl -sI "$(gcloud run services describe "$SERVICE" --region="$REGION" --format='value(status.url)')"
```
- Prints the live HTTPS address.
- The `curl` should show the CSP, HSTS and the other headers from phase 6.

## 8. A budget alert at 10 EUR a month

```sh
gcloud billing budgets create \
  --billing-account="$BILLING_ACCOUNT" \
  --display-name="SecureScan 10 EUR" \
  --budget-amount=10EUR \
  --filter-projects="projects/${PROJECT_ID}" \
  --threshold-rule=percent=0.5 \
  --threshold-rule=percent=0.9 \
  --threshold-rule=percent=1.0
```
- Emails the billing admins at 5, 9 and 10 EUR, so a surprise (a traffic spike, a forgotten resource) shows up early.
- It's an **alert, not a cap**: Google keeps the service running. `--max-instances 2` and scale-to-zero are what keep the real cost low.
- If your billing account is not in EUR, use its currency (e.g. `--budget-amount=11USD`).

## 9. Seed the admin and the demo viewer

Run this **after the first deploy**: the container applies the migrations when it starts, so the tables exist by then.

```sh
cd api
read -rs DATABASE_URL          # the same Neon string as in step 3
read -rs SEED_ADMIN_PASSWORD   # a new, strong password (at least 12 characters)
read -rs SEED_VIEWER_PASSWORD  # the demo password you will publish in the README
export DATABASE_URL SEED_ADMIN_PASSWORD SEED_VIEWER_PASSWORD
export SEED_ADMIN_EMAIL="you@your-real-email.example"
export SEED_VIEWER_EMAIL="demo@securescan.example"
npm run db:seed
unset DATABASE_URL SEED_ADMIN_PASSWORD SEED_VIEWER_PASSWORD
cd ..
```
- Creates the admin and the demo viewer (with 3 sample scans) directly in the production database, from your machine.
- Values exported in the shell win over `api/.env`, so your local development passwords are never used in production.
- The viewer can only read its own scans, run 3 scans a day and never upload (phase 5), so publishing its password is acceptable.

## 10. Optional, later: a custom domain through Cloudflare

1. In Cloudflare, add your domain (e.g. `securescan.dev`).
2. Map it to the service:
   ```sh
   gcloud beta run domain-mappings create --service="$SERVICE" --domain="app.your-domain.dev" --region="$REGION"
   ```
   This tells Cloud Run to answer for that name and to issue its TLS certificate.
3. Add the DNS record it prints (a `CNAME` to `ghs.googlehosted.com`) in Cloudflare, with the proxy **off** ("DNS only", grey cloud).
   - Google can only issue the certificate if it sees its own record.
   - With Cloudflare's proxy **on**, every request would pass through two proxies. `TRUST_PROXY` would then have to be `2`, or rate limits would see Cloudflare's IPs instead of your users'.

---

## Afterwards: what to check

| Check | Command / place |
| --- | --- |
| The service runs as the runtime account | `gcloud run services describe "$SERVICE" --region="$REGION" --format='value(spec.template.spec.serviceAccountName)'` |
| No service account keys exist | `gcloud iam service-accounts keys list --iam-account="$DEPLOYER_SA" --managed-by=user` should list nothing (same for `$RUNTIME_SA`) |
| Secrets are only readable by the runtime account | `gcloud secrets get-iam-policy database-url` |
| The live grade | Scan your own Cloud Run URL in SecureScan: it should get an **A** |
| Logs | Cloud Console → Cloud Run → `securescan` → Logs |

## How it runs (for reference)

- **The image:** `Dockerfile`, multi-stage, `node:22-slim`.
  - It runs as the non-root `node` user.
  - On start, `api/docker-start.sh` runs `prisma migrate deploy`, then the API. If two instances start at once that's safe: Prisma takes a database lock while migrating.
- **Settings:** set in `.github/workflows/deploy.yml`.
  - `--min-instances 0` (no cost when idle; the first request after a pause takes a few seconds) and `--max-instances 2` (a hard cost ceiling).
  - `512Mi` memory: argon2 uses 64 MiB per hash, and Node runs at most 4 hashes at once.
  - `TRUST_PROXY=1`.
  - The two secrets.
- **Rate limits are counted per instance (in memory).** With 2 instances, a client could get up to twice the limit if its requests land on both. For a portfolio site that's acceptable; a shared store such as Redis would fix it.
