# Phase 7b — Move the deploy from Google Cloud Run to AWS Lambda

**Goal:** the same app, deployed on **AWS Lambda** with the **Lambda Web Adapter** and a
**Function URL** (free HTTPS, scales to zero), with the same security standard as phase 7: no
stored keys, least privilege, secrets outside the code. This replaces the Google Cloud setup.

Read `CLAUDE.md` first and follow its rules. Build only this phase.

**Important:** do **not** run any `aws` command or create anything in AWS yourself. Ermir runs
those steps. Write the code and the step-by-step guide only.

## Decisions (already made)

| Topic | Choice | Why |
| --- | --- | --- |
| Compute | AWS Lambda from the existing container image + Lambda Web Adapter | Scales to zero; the NestJS app runs unchanged |
| HTTPS | Lambda Function URL, auth type `NONE` | Free HTTPS URL, no API Gateway or load balancer |
| Region | `eu-central-1` (Frankfurt) | Same region as the Neon database, low latency |
| Architecture | `x86_64` | Simplest with the native `argon2` module |
| Secrets | SSM Parameter Store `SecureString` under `/securescan/prod/` | Encrypted with KMS, free for standard parameters |
| Images | ECR, with a lifecycle policy keeping the newest 3 | Keeps storage cost near zero |
| Deploy auth | GitHub OIDC → an IAM role, no access keys | Same idea as Workload Identity in phase 7 |

## Build

1. **`Dockerfile`**
   - Add the Lambda Web Adapter to the run stage:
     `COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:<version> /lambda-adapter /opt/extensions/lambda-adapter`.
     Look up the latest release, **pin that exact version** (no `latest`), and say which one in
     the review file.
   - Port `8080`; `AWS_LWA_READINESS_CHECK_PATH=/api/health`.
   - The image must still run normally with `docker run` (outside Lambda the adapter does not
     start). Keep the non-root `node` user and everything else from phase 7.
   - Keep `prisma migrate deploy` on start (Prisma takes a database lock, so parallel cold starts
     are safe). Note the cold-start cost of this in the review file.

2. **Secrets from SSM**
   - In `api/src/config/`, when `SSM_PARAMETER_PREFIX` is set (e.g. `/securescan/prod/`), load
     `DATABASE_URL` and `SESSION_SECRET` from SSM Parameter Store with decryption
     (`@aws-sdk/client-ssm`, one `GetParameters` call) **before** the Zod validation runs.
   - Locally (no prefix set), nothing changes: values still come from `.env`.
   - Never log the values. A failed load stops the app with a clear message that contains no secret.
   - Unit tests with the SSM client mocked.

3. **Proxy setting**: `TRUST_PROXY=1` on Lambda (the Function URL front end is one trusted hop).
   Confirm in the review file which header carries the client IP behind a Function URL, and that
   rate limits see the real IP.

4. **SSRF note**: on AWS the internal addresses an attacker would target are the Lambda Runtime
   API on `127.0.0.1:9001`, the EC2 metadata service `169.254.169.254` and the container
   credentials endpoint `169.254.170.2`. Confirm the SSRF guard already blocks all three
   (loopback and link-local ranges) and add a unit test for each.

5. **`.github/workflows/deploy.yml`**, replacing the Google Cloud deploy job:
   - The `test` job stays as it is.
   - The `deploy` job: `permissions: id-token: write, contents: read`;
     `aws-actions/configure-aws-credentials` with `role-to-assume` (OIDC, no keys);
     log in to ECR; build and push the image tagged with the commit SHA;
     `aws lambda update-function-code --image-uri …`; then `aws lambda wait function-updated`;
     then call `/api/health` on the Function URL and fail if it is not 200.
   - All names come from GitHub repository variables: `AWS_REGION`, `AWS_DEPLOY_ROLE_ARN`,
     `ECR_REPOSITORY`, `LAMBDA_FUNCTION`, `FUNCTION_URL`. None are secrets.
   - Pin third-party actions to a release.

6. **`docs/deploy.md`**, rewritten for AWS: the exact commands Ermir runs, in order, each with
   one line on what it does and why. Use `read -rs` for every secret, so nothing lands in shell
   history or on a command line.
   1. Set the shell variables (region, account id, names).
   2. **ECR repository** with image scanning on push, and a **lifecycle policy** keeping the
      newest 3 images.
   3. **Neon**: create the database in AWS Europe Central (Frankfurt), direct connection (pooling
      off), `sslmode=require`.
   4. **SSM parameters**: `/securescan/prod/DATABASE_URL` and `/securescan/prod/SESSION_SECRET`
      (from `openssl rand -base64 48`), both `SecureString`.
   5. **Lambda execution role**: CloudWatch Logs plus `ssm:GetParameters` on
      `/securescan/prod/*` only (and `kms:Decrypt` only if the key setup needs it — explain).
      Nothing else.
   6. **GitHub OIDC provider** in IAM (if not already there from TutorHub — show how to check).
   7. **Deploy role** for GitHub: the trust policy allows only
      `repo:ErmirMulaku/securescan:ref:refs/heads/main` with audience `sts.amazonaws.com`.
      Permissions: push to **this** ECR repository only; `lambda:UpdateFunctionCode` and
      `lambda:GetFunction` on **this** function only. No `iam:PassRole`, no wildcards on resources.
   8. **First image and the function** (the chicken-and-egg step): build and push the first
      image once from Ermir's machine, then create the function from it: image package,
      `x86_64`, 1024 MB memory (Lambda gives CPU in proportion to memory; argon2 needs it),
      30-second timeout, the execution role, environment variables `NODE_ENV=production`,
      `HOST=0.0.0.0`, `PORT=8080`, `TRUST_PROXY=1`, `COOKIE_SECURE=true`,
      `SSM_PARAMETER_PREFIX=/securescan/prod/`, `AWS_LWA_READINESS_CHECK_PATH=/api/health`.
      Then a Function URL with auth type `NONE` (no CORS settings: same origin).
   9. **Cost guard**: reserved concurrency of 2 if the account allows it (explain the account
      limit if not), CloudWatch Logs retention of 30 days, and an **AWS Budget** of 5 USD a month
      with email alerts at 50%, 90% and 100%.
   10. **GitHub variables** to set with `gh variable set`, and the optional `production`
       environment with Ermir as required reviewer.
   11. **Seed** the admin and demo viewer against the Neon database from Ermir's machine.
   12. **Checks afterwards**: no IAM access keys exist for the deploy role; the function runs as
       the execution role; `curl -sI <Function URL>` shows the security headers; scanning the
       Function URL in SecureScan returns an **A**.

7. **Remove Google Cloud** references: the old workflow steps, the Cloud Run notes in
   `README.md`, `CLAUDE.md` (stack table: Production = AWS Lambda) and the architecture diagram
   in the README. Add a short note at the top of `docs/phases/phase-7-review.md`:
   "Superseded by phase 7b (AWS Lambda)."

## Done when

- [ ] `docker build` works and the container still starts locally with `docker run`
- [ ] All tests pass, including the new SSM and SSRF tests
- [ ] `git grep` finds no secrets and no Google Cloud deploy leftovers
- [ ] `docs/deploy.md` is complete and in order
- [ ] `docs/phases/phase-7b-review.md` written; one local commit; nothing pushed

## Review closely (put these in the review file)

- How GitHub OIDC gets a short-lived AWS role, in 4 simple steps, and what the trust policy
  allows and refuses.
- The three IAM permission sets (execution role, deploy role, Ermir) and why each is minimal.
- How the Lambda Web Adapter lets the same image run on Lambda and locally.
- Why SSM Parameter Store instead of plain Lambda environment variables for the two secrets.
- The AWS internal addresses the SSRF guard blocks.

When done, stop and write: "Phase 7b is ready for review."
