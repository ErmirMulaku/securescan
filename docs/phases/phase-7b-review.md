# Phase 7b review: deploy to AWS Lambda

Replaces phase 7 (Google Cloud Run). The app is the same; only where and how it runs changed.

## What I built

- **`Dockerfile`**: adds the **Lambda Web Adapter 1.1.0** (the latest release, published 18 September 2026), pinned to the tag **and** its digest. The image still runs normally with `docker run`, as the non-root `node` user, exactly as in phase 7.
- **Secrets from SSM Parameter Store** (`api/src/config/ssm-secrets.ts`):
  - When `SSM_PARAMETER_PREFIX` is set, `DATABASE_URL` and `SESSION_SECRET` are read in one decrypted `GetParameters` call, **before** the Zod check.
  - Locally nothing changes: the values still come from `.env`.
- **The real client IP on Lambda** (`api/src/common/lambda-client-ip.ts`):
  - A new setting `CLIENT_IP_SOURCE=lambda-url`, which replaces the planned `TRUST_PROXY=1` (see "Plan changes").
  - The API refuses to start with it outside Lambda.
- **Migrations on start, with secrets from SSM** (`api/src/migrate.ts`): `docker-start.sh` runs it first, then `main.js`.
- **`.github/workflows/deploy.yml`**: the test job is unchanged. The deploy job is new:
  1. GitHub OIDC gets the deploy role, with no keys.
  2. It logs in to ECR, then builds and pushes the image tagged with the commit SHA.
  3. `update-function-code`, then `wait function-updated-v2`.
  4. `/api/health` must answer 200.
- **`docs/deploy.md`**: rewritten for AWS, 12 steps.
- **Google Cloud removed** from the workflow, README (diagram, stack, security table), `CLAUDE.md`, `.env.example` and `summary.md`. `phase-7-review.md` now starts with "Superseded by phase 7b".

## How to run it

```sh
npm test                                   # unit tests, incl. the new SSM, client IP and SSRF tests
npm run test:e2e                           # needs docker compose up -d
docker build -t securescan .               # local image (your Mac's architecture)
docker build --platform linux/amd64 --provenance=false -t securescan .   # exactly what Lambda gets
```

Deploying: follow `docs/deploy.md` from step 1. **I ran no `aws` command and created nothing in AWS.**

## Files to read first

- `api/src/config/ssm-secrets.ts`: loads the two secrets from Parameter Store; every error message is value-free.
- `api/src/common/lambda-client-ip.ts`: where the client IP comes from on Lambda, and why not `X-Forwarded-For`.
- `api/src/config/env.ts`: the new `CLIENT_IP_SOURCE` setting and its two safety rules.
- `Dockerfile` and `api/docker-start.sh`: the adapter, and what happens at a cold start.
- `docs/deploy.md`, steps 5 and 7: the two IAM roles.

## Plan changes (please check)

1. **`CLIENT_IP_SOURCE=lambda-url` instead of `TRUST_PROXY=1`** (you chose this during the build).
   - The prompt asked me to confirm which header carries the client IP behind a Function URL. It is **not** safe to use `X-Forwarded-For` there.
   - A Function URL does not append the real address the way a normal proxy does. When a client sends its own header, AWS passes it through (cut to its first value) ([source](https://speedrun.nobackspacecrew.com/blog/2026/03/06/obtaining-caller-ip-address-with-lambda-furls.html)).
   - With `TRUST_PROXY=1`, `curl -H 'X-Forwarded-For: 1.2.3.4'` would give every request a new "IP". The 5-logins-a-minute limit would then mean nothing.
   - **What the code does instead:**
     - The Lambda Web Adapter puts the Lambda event's `requestContext` in the `x-amzn-request-context` header. It uses `insert`, which **replaces** any header of that name the client sent (I checked this in the adapter's source, v1.1.0, `src/lib.rs`).
     - `requestContext.http.sourceIp` is the address AWS itself saw.
     - The middleware puts that into `req.ip`, which the rate limits and the audit log already use.
   - Two safety rules in `env.ts`:
     - `lambda-url` is refused unless `AWS_LAMBDA_RUNTIME_API` is set. Lambda sets it; nothing else does. Outside Lambda no adapter overwrites the header, so a client could fake it.
     - `TRUST_PROXY` must stay `false` alongside it, so there is never more than one source of the IP.
2. **No `environment: production` in the deploy job** (it was there in phase 7).
   - With an environment, GitHub's OIDC token says `sub = repo:…:environment:production`. The trust policy the prompt specified (`…:ref:refs/heads/main`) would then refuse every deploy.
   - Step 10 of the guide shows the three changes that add the reviewer gate safely: the environment limited to `main`, the new `sub`, and the workflow line.
3. **`ecr:GetAuthorizationToken` has `"Resource": "*"`.** The prompt said no wildcards on resources, but AWS does not allow this one action to be limited. It is only the registry login; pushing still needs the permissions scoped to the one repository.
4. **`migrate.ts` instead of `npx prisma migrate deploy`.**
   - On Lambda, `DATABASE_URL` is only in Parameter Store, and the Prisma CLI reads it from the environment. `migrate.ts` loads it and passes it to the CLI through the child process's environment, never as a command-line argument.
   - It also starts the CLI with `node` directly: `npx` could try to write a cache, and on Lambda the file system is read-only.
5. **Two extra deploy permissions:** `ecr:BatchGetImage` and `ecr:GetDownloadUrlForLayer`, on the one repository. Lambda checks that whoever calls `UpdateFunctionCode` can read the new image.
6. **New dependency: `@aws-sdk/client-ssm`** (required by the prompt).
   - Loaded only when `SSM_PARAMETER_PREFIX` is set (a dynamic `import()`), so local development never loads it.
   - `npm audit --omit=dev`: 0 findings.

## Security decisions

- **No AWS keys anywhere.**
  - Risk: a long-lived access key in GitHub secrets can leak (logs, a compromised action, a fork) and works until someone notices.
  - What the code does: OIDC. GitHub signs a short token for each run; AWS swaps it for a 1-hour role session.
  - Example: even someone who copies the role ARN from the repository variables can't use it. They have no GitHub token from `ErmirMulaku/securescan` on `main`.
- **Secrets in Parameter Store, not in Lambda environment variables.**
  - Risk: environment variables are shown in plain text in the Lambda console and by `get-function-configuration` to anyone with read access to the function. They are also copied into every deploy record.
  - What the code does: only the *prefix* is in the environment. The values are read at start with `WithDecryption`, then exist only in memory, never in `process.env`.
  - Example: `aws lambda get-function-configuration --query Environment` shows `SSM_PARAMETER_PREFIX=/securescan/prod/`, never the database password.
- **Error messages never contain a secret.**
  - Risk: a failed start writes its error to CloudWatch, and logs are read by more people and tools than secrets are.
  - What the code does:
    - Messages name the parameter and the AWS error *type* only (`AccessDeniedException`), never AWS's own message, which can echo inputs.
    - The tests check every failure message for the secret values.
  - Example: a missing parameter logs `Missing SSM parameters: /securescan/prod/SESSION_SECRET`.
- **The client IP comes from AWS, not the client** (see "Plan changes" 1).
  - Example: someone sends 100 logins, each with a different `X-Forwarded-For`. After 5 they get `429`, because all 100 have the same `sourceIp`.
- **SSRF on AWS.** No new rule was needed: the guard already refuses loopback and link-local. New tests prove it for each AWS internal address (see "Review closely").

## Review closely

**1. How GitHub OIDC gets a short-lived AWS role, in 4 steps**

1. The deploy job has `id-token: write`, so it may ask GitHub for an **OIDC token**: a signed note that says, for example, `repo:ErmirMulaku/securescan:ref:refs/heads/main`, audience `sts.amazonaws.com`.
2. `configure-aws-credentials` sends that token to **AWS STS** (`AssumeRoleWithWebIdentity`) and names the deploy role.
3. AWS checks the signature against the **OIDC provider** (step 6: "trust GitHub's signing keys"), then the role's **trust policy** (step 7): `aud` must be `sts.amazonaws.com` and `sub` must be exactly that repository and branch.
4. STS answers with **temporary credentials** that expire after one hour. The workflow uses them for ECR and Lambda; nothing is stored.

- **Allows:** a workflow run of this repository on `main`.
- **Refuses:**
  - forks and other repositories (a different `repo:`);
  - feature branches (`ref:refs/heads/feature/x`);
  - pull requests (`pull_request`);
  - a job with an environment (`environment:…`);
  - tokens meant for another service (a different `aud`).

**2. The three IAM permission sets**

| Who | Can do | Why it's minimal |
| --- | --- | --- |
| **Execution role** (`securescan-lambda`): what the function runs as | Write to its own log group; `ssm:GetParameters` on `/securescan/prod/*` | If someone takes over the running app (say through an SSRF bypass), they get these two permissions: reading the app's own two secrets (which the process already holds) and writing logs. No S3, no other functions, no IAM. No `kms:Decrypt`: the AWS-managed key `aws/ssm` allows decryption through SSM for the account by its own key policy. No ECR: Lambda pulls the image itself. |
| **Deploy role** (`securescan-github-deploy`): what GitHub deploys as | Log in to ECR; push to the one repository; `UpdateFunctionCode` and `GetFunction` on the one function | It can change *which image* runs, nothing else. It can't change the function's role (no `iam:PassRole`), environment, Function URL or permissions. It can't read Parameter Store, so a compromised workflow can't print the database password. |
| **You** (an admin, signed in with `aws login` or SSO) | Everything in `docs/deploy.md` | You create the resources, so you need broad rights for one evening. Use short-lived sign-ins, not an access key in `~/.aws/credentials`; no automated identity gets these rights. |

**3. How the Lambda Web Adapter lets one image run in both places**

- Lambda doesn't speak HTTP to the app; it hands over **events** (JSON) through the Runtime API on `127.0.0.1:9001`.
- The adapter is a small program in `/opt/extensions/`. **Lambda starts everything in that folder automatically**; `docker run` doesn't know the folder means anything.
- **On Lambda:**
  1. The adapter starts with the app and polls `/api/health` until it answers. Only then does it tell Lambda it is ready.
  2. For each event it sends a normal HTTP request to `localhost:8080`.
  3. It turns the response back into the event format.
- **Locally:** the adapter never starts. Node listens on `8080` and answers directly.
- Example: the same image answered `GET /api/health` with `{"ok":true,"db":"up"}` locally. On Lambda the adapter does the same request first, as its readiness check.

**4. Why SSM Parameter Store, not plain Lambda environment variables**

- **Who can read it:**
  - Environment variables can be read by anyone with `lambda:GetFunctionConfiguration`.
  - Parameter Store values can only be read with `ssm:GetParameters` on that exact path, plus decrypt rights. Only the execution role has that.
- **Encryption:** both are encrypted at rest, but the console *shows* environment variables in plain text. A `SecureString` must be asked for with decryption.
- **Deploys:** environment variables are part of the function's configuration, so a deploy role able to change them could also read them. Our deploy role can't read Parameter Store at all.
- **Rotation:** change the parameter; new cold starts pick it up. No redeploy of configuration.
- **Cost:** free (standard parameters).

**5. The AWS internal addresses the SSRF guard blocks** (`ssrf-guard.spec.ts`, "AWS internal addresses")

| Address | What an attacker wants there | Why it's refused |
| --- | --- | --- |
| `127.0.0.1:9001` (Lambda Runtime API) | Read other invocations' events or fake responses | Loopback range, and port 9001 isn't 80/443 |
| `169.254.169.254` (EC2 metadata) | Instance details, role credentials | Link-local range |
| `169.254.170.2` (container credentials) | **The function's own temporary AWS keys** | Link-local range |
| `fd00:ec2::254` (EC2 metadata over IPv6) | Same as above | Unique-local range |

For each of the first three, the tests check it **as an IP in the URL**, **behind a harmless DNS name**, and **as a redirect target from a public site**, and that nothing was ever sent to it. The IPv6 address is checked with `isBlockedAddress`.

**6. Cold-start cost of `prisma migrate deploy`**
- Each cold start:
  1. reads Parameter Store twice (once in `migrate.js`, once in `main.js`, about 50–100 ms each);
  2. starts the Prisma migration engine and asks Neon whether there is anything to apply. That takes about 1–2 s, more if Neon itself is waking up from scale-to-zero;
  3. starts Nest.
- I'd estimate **2–4 s** for the first request after a pause. Requests to a warm instance pay none of this.
- The alternative is running migrations in the deploy job, which would put a database credential in GitHub. I kept the prompt's choice.

## Test results

- **Unit tests:** 122 web + **219 API** (was 192), all passing. The 27 new tests:
  - `ssm-secrets.spec.ts`, 9 tests:
    - no prefix → nothing loaded, AWS never called;
    - one decrypted call with both names;
    - 4 bad prefixes refused before any call;
    - a missing parameter, an empty value, and an AWS error. Every failure message is checked not to contain the secrets.
  - `lambda-client-ip.spec.ts`, 13 tests: `http.sourceIp` and `identity.sourceIp`; 10 bad inputs (missing, two headers, not JSON, a list of IPs, a hostname…); the middleware ignores `X-Forwarded-For` and gives `undefined` without the header.
  - `env.spec.ts`: `lambda-url` accepted on Lambda; refused outside it; refused together with `TRUST_PROXY`.
  - `ssrf-guard.spec.ts`: the 3 AWS internal IPv4 addresses, each in 3 ways, plus the IPv6 metadata address.
- **API e2e: 94** (was 92), against the test database:
  - a faked `X-Forwarded-For` doesn't get around the login limit in `lambda-url` mode;
  - the audit log records `sourceIp`, not the header.
- **Playwright:** 14 (dev server) + 2 (production build), passing.
- **Lint and types:** oxlint, ESLint, Prettier and `vue-tsc`, all clean. `actionlint` passes on the workflow.
- **Mutation check:** I broke 6 safeguards on purpose (sending no names, ignoring missing parameters, leaking AWS's message, allowing `lambda-url` outside Lambda, accepting a non-IP, reading `X-Forwarded-For`). The tests caught every one.
- **The image** (`--platform linux/amd64 --provenance=false`, 599 MB):
  - `docker run`: migrations ran, `/api/health` → `{"ok":true,"db":"up"}`, all security headers present, user `node`, the adapter at `/opt/extensions/lambda-adapter`.
  - **Like Lambda:** read-only file system, `/tmp` only, an unknown user (`993:990`), `HOME` not writable. It still started, migrated and answered health.
  - `CLIENT_IP_SOURCE=lambda-url` under plain `docker run`: it refuses to start with `CLIENT_IP_SOURCE: lambda-url only works on AWS Lambda`.
  - `SSM_PARAMETER_PREFIX` set without AWS credentials: it stops with `Could not load secrets from SSM Parameter Store (CredentialsProviderError)`, and no value is shown.
- **Not tested:** a run through AWS's Lambda Runtime Interface Emulator, which would send a real Function URL event through the adapter. The command was blocked by the permission check in this session, so I didn't retry it. The first real check is step 8 of the guide (`curl …/api/health`), then the "real client IP" check in step 12.
- **`npm audit --audit-level=high`:** passes. The same 6 low or moderate findings in development tools as in phase 8; 0 in production dependencies.
- **`git grep`:** no AWS keys, private keys or real `.env` values, and no Google Cloud deploy leftovers. Only the historical phase files and the summary mention Google.
- **README diagram:** renders without errors with `mermaid` v11; all 43 relative links in the changed docs point to real files.

## Open questions

1. **Rate limits on Lambda are weaker than on a server.** Counters live in memory, per instance:
   - Lambda replaces idle instances, and a replaced instance starts from zero.
   - Without reserved concurrency (likely on a new account, see step 9), up to 10 instances each count separately.
   - Moving the login and register counters to PostgreSQL would fix both, with one small table. Worth a follow-up phase?
2. **Neon from Lambda, after a pause.** A frozen Lambda instance keeps its open database connections. If Neon closed them in the meantime, the first query after a long pause could fail once. Want me to set a short idle timeout on the connection pool, as a small follow-up?
3. **The reviewer gate** (step 10, optional) needs a change to the trust policy and the workflow together. Do you want it now, or keep "every push to `main` deploys"?
4. **The phase 7 review and summary** still describe Google Cloud as history, marked "superseded". Keep them, or remove phase 7's files entirely?
