# Deploying SecureScan to AWS Lambda

You run every command here yourself, in order. Nothing in this repository creates cloud resources on its own: the GitHub workflow only deploys **after** these steps exist.

**What you end up with:**
- One Lambda function in `eu-central-1` (Frankfurt), running the same container image as `docker run`, behind a **Function URL**: free HTTPS, scales to zero.
- A Neon PostgreSQL database, also in Frankfurt.
- Two encrypted secrets in SSM Parameter Store.
- Two IAM roles, each with the least privilege it needs.
- GitHub deploys with **no stored access key anywhere** (GitHub OIDC).
- A 5 USD monthly budget with email alerts.

**Before you start:**
- The [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), recent (`aws --version`; step 8 uses `--invoked-via-function-url`, added in late 2025), signed in as yourself, for example with `aws login` or `aws sso login`.
- The [GitHub CLI](https://cli.github.com/), signed in: `gh auth login`
- Docker
- A [Neon](https://neon.tech) account (free tier is enough)
- The code on GitHub at `ErmirMulaku/securescan`

**Set these once per terminal session.** Every command below uses them:

```sh
export AWS_REGION="eu-central-1"            # Frankfurt: same region as the Neon database
export AWS_PAGER=""                         # print results instead of opening a pager
export ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
export REPOSITORY="securescan"              # ECR repository (holds the images)
export FUNCTION="securescan"                # Lambda function name
export GITHUB_REPO="ErmirMulaku/securescan"
export PREFIX="/securescan/prod/"           # where the two secrets live in Parameter Store
export EXEC_ROLE="securescan-lambda"        # what the function runs as
export DEPLOY_ROLE="securescan-github-deploy"  # what GitHub deploys as
export ALERT_EMAIL="you@example.com"        # where budget alerts go (your real address)
export POLICY_DIR="$(mktemp -d)"            # scratch folder for the policy files below
echo "Account: $ACCOUNT_ID"                 # check this is the account you mean
```

---

## 1. Check you are in the right account

```sh
aws sts get-caller-identity
```
Shows the account and the identity your commands run as. Everything below is created there.

## 2. The ECR repository (holds the images)

```sh
aws ecr create-repository \
  --repository-name "$REPOSITORY" \
  --image-scanning-configuration scanOnPush=true
```
- Creates the private image registry the function pulls from.
- `scanOnPush=true`: every pushed image is checked for known vulnerabilities in its system packages (basic scanning, free).

```sh
cat > "$POLICY_DIR/ecr-lifecycle.json" <<'EOF'
{
  "rules": [
    {
      "rulePriority": 1,
      "description": "Keep only the newest 3 images",
      "selection": { "tagStatus": "any", "countType": "imageCountMoreThan", "countNumber": 3 },
      "action": { "type": "expire" }
    }
  ]
}
EOF
aws ecr put-lifecycle-policy \
  --repository-name "$REPOSITORY" \
  --lifecycle-policy-text "file://$POLICY_DIR/ecr-lifecycle.json"
```
Every deploy pushes a new image (~200 MB). This deletes all but the newest 3, so storage stays near zero and you can still roll back two versions.

## 3. Create the database (Neon, in the browser)

1. New project → name `securescan`, PostgreSQL 16, region **AWS Europe Central 1 (Frankfurt)**: the same data centre region as the function, so every query is a short trip.
2. Dashboard → **Connect** → switch **off** "Connection pooling". Prisma migrations need a direct connection.
3. Copy the string. It must contain `sslmode=require`, so the database password always travels encrypted.

## 4. The two secrets in SSM Parameter Store

```sh
read -rs DATABASE_URL    # paste the Neon string, press Enter (not shown, not saved in shell history)
printf '%s' "$DATABASE_URL" | aws ssm put-parameter \
  --name "${PREFIX}DATABASE_URL" --type SecureString --value file:///dev/stdin
unset DATABASE_URL
```
- `SecureString`: stored encrypted with KMS (the AWS-managed key `aws/ssm`). Standard parameters are free.
- `printf` is built into the shell, and `--value file:///dev/stdin` reads the pipe. So the password is never on a command line, where other programs (`ps`) could see it.

```sh
openssl rand -base64 48 | tr -d '\n' | aws ssm put-parameter \
  --name "${PREFIX}SESSION_SECRET" --type SecureString --value file:///dev/stdin
```
- A random 64-character key that the API uses to hash session tokens (HMAC). Nobody ever sees it.
- To sign every user out at once (for example after an incident), run it again with `--overwrite`. New cold starts then use the new key; to switch running instances at once, redeploy.

```sh
aws ssm get-parameters --names "${PREFIX}DATABASE_URL" "${PREFIX}SESSION_SECRET" \
  --query 'Parameters[].[Name,Type]' --output table
```
Checks both exist and are `SecureString`. It doesn't decrypt them, so no value is printed.

## 5. The execution role (what the function runs as)

```sh
aws logs create-log-group --log-group-name "/aws/lambda/$FUNCTION"
```
The function's log group, created now so the role below can be limited to exactly this group.

```sh
cat > "$POLICY_DIR/exec-trust.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Service": "lambda.amazonaws.com" },
    "Action": "sts:AssumeRole",
    "Condition": { "StringEquals": { "aws:SourceAccount": "$ACCOUNT_ID" } }
  }]
}
EOF
aws iam create-role --role-name "$EXEC_ROLE" \
  --assume-role-policy-document "file://$POLICY_DIR/exec-trust.json"
```
- Only the Lambda service may use this role, and only for functions in your own account.
- The `aws:SourceAccount` condition stops a function in another account from borrowing the role (the "confused deputy" problem).

```sh
cat > "$POLICY_DIR/exec-permissions.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "WriteOwnLogs",
      "Effect": "Allow",
      "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
      "Resource": "arn:aws:logs:$AWS_REGION:$ACCOUNT_ID:log-group:/aws/lambda/$FUNCTION:*"
    },
    {
      "Sid": "ReadOwnSecrets",
      "Effect": "Allow",
      "Action": "ssm:GetParameters",
      "Resource": "arn:aws:ssm:$AWS_REGION:$ACCOUNT_ID:parameter${PREFIX}*"
    }
  ]
}
EOF
aws iam put-role-policy --role-name "$EXEC_ROLE" --policy-name securescan-runtime \
  --policy-document "file://$POLICY_DIR/exec-permissions.json"
```
- **Logs:** write to its own log group only. It cannot create log groups or read anyone's logs.
- **Secrets:** read the parameters under `/securescan/prod/` only. Nothing else in Parameter Store.
- **No `kms:Decrypt`:** the secrets use the AWS-managed key `aws/ssm`. That key's own policy already allows decryption for anyone in your account *through SSM*, so the role only needs the SSM permission. You would add `kms:Decrypt` on one specific key only if you switched to a key of your own.
- **No ECR permission:** Lambda pulls the image with its own service permissions, which it sets up on the repository when you create the function (step 8).
- Nothing else: no S3, no other functions, no IAM.

## 6. The GitHub OIDC provider (once per AWS account)

```sh
aws iam list-open-id-connect-providers --output text | grep token.actions.githubusercontent.com
```
- If this prints a line, the provider already exists (for example from TutorHub). Skip the next command.
- Check that its audience list includes `sts.amazonaws.com`:
  ```sh
  aws iam get-open-id-connect-provider \
    --open-id-connect-provider-arn "arn:aws:iam::$ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com" \
    --query ClientIDList
  ```

```sh
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com
```
Tells AWS to trust tokens signed by GitHub Actions. Trusting the token is not enough to get in: only a role whose trust policy names your repository accepts it (next step).

## 7. The deploy role (what GitHub deploys as)

```sh
cat > "$POLICY_DIR/deploy-trust.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::$ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:$GITHUB_REPO:ref:refs/heads/main"
      }
    }
  }]
}
EOF
aws iam create-role --role-name "$DEPLOY_ROLE" --max-session-duration 3600 \
  --assume-role-policy-document "file://$POLICY_DIR/deploy-trust.json"
```
- **Allows:** a GitHub Actions run of `ErmirMulaku/securescan` on the `main` branch, with a token meant for AWS STS.
- **Refuses:**
  - other repositories (including forks);
  - other branches and pull requests (`sub` would be `…:ref:refs/heads/feature/x` or `…:pull_request`);
  - tokens meant for another service (`aud`).
- Sessions last at most one hour, and there is no access key to steal.

```sh
cat > "$POLICY_DIR/deploy-permissions.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "LogInToEcr",
      "Effect": "Allow",
      "Action": "ecr:GetAuthorizationToken",
      "Resource": "*"
    },
    {
      "Sid": "PushToThisRepository",
      "Effect": "Allow",
      "Action": [
        "ecr:BatchCheckLayerAvailability",
        "ecr:InitiateLayerUpload",
        "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload",
        "ecr:PutImage",
        "ecr:BatchGetImage",
        "ecr:GetDownloadUrlForLayer"
      ],
      "Resource": "arn:aws:ecr:$AWS_REGION:$ACCOUNT_ID:repository/$REPOSITORY"
    },
    {
      "Sid": "UpdateThisFunction",
      "Effect": "Allow",
      "Action": ["lambda:UpdateFunctionCode", "lambda:GetFunction"],
      "Resource": "arn:aws:lambda:$AWS_REGION:$ACCOUNT_ID:function:$FUNCTION"
    }
  ]
}
EOF
aws iam put-role-policy --role-name "$DEPLOY_ROLE" --policy-name securescan-deploy \
  --policy-document "file://$POLICY_DIR/deploy-permissions.json"
```
- **Push images to this one repository**:
  - the five upload actions;
  - `BatchGetImage` and `GetDownloadUrlForLayer`, which Lambda checks the caller has when it is given a new image.
- **Update this one function:** replace its image (`UpdateFunctionCode`), and read its state (`GetFunction`, used by `aws lambda wait function-updated-v2`).
- **No `iam:PassRole`:** the deploy can't change which role the function runs as, or its settings, environment variables or Function URL.
- **The one `"Resource": "*"`:** `ecr:GetAuthorizationToken` is an account-level login that AWS does not allow to be limited to a repository. On its own it can't read or push anything.

## 8. The first image and the function

The workflow can only *update* a function, so the first image is built and the function created once, by hand.

```sh
aws ecr get-login-password | docker login --username AWS --password-stdin \
  "$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"
export IMAGE="$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPOSITORY:first"
docker build --platform linux/amd64 --provenance=false --tag "$IMAGE" .
docker push "$IMAGE"
```
- `--password-stdin`: the 12-hour registry password goes through a pipe, not the command line.
- `--platform linux/amd64`: the function is `x86_64`. On an Apple-silicon Mac Docker builds it through emulation, so the build takes a few minutes.
- `--provenance=false`: Lambda only accepts a plain image manifest, not the multi-part index that BuildKit writes when it adds provenance data.

```sh
aws lambda create-function \
  --function-name "$FUNCTION" \
  --package-type Image \
  --code ImageUri="$IMAGE" \
  --architectures x86_64 \
  --memory-size 1024 \
  --timeout 30 \
  --role "arn:aws:iam::$ACCOUNT_ID:role/$EXEC_ROLE" \
  --environment "Variables={NODE_ENV=production,HOST=0.0.0.0,PORT=8080,CLIENT_IP_SOURCE=lambda-url,COOKIE_SECURE=true,SSM_PARAMETER_PREFIX=$PREFIX,AWS_LWA_READINESS_CHECK_PATH=/api/health}"
aws lambda wait function-active-v2 --function-name "$FUNCTION"
```
- **`x86_64`:** the native `argon2` module is built for it in the image.
- **`1024` MB:** Lambda gives CPU in proportion to memory. argon2 needs 64 MiB and real CPU for each password hash, so logins stay fast.
- **`30` seconds:** enough for a cold start plus a scan (the scanner gives up after 5 seconds).
- **The environment holds only settings, never secrets.** The two secrets come from Parameter Store at start (`SSM_PARAMETER_PREFIX`).
- **`CLIENT_IP_SOURCE=lambda-url` instead of `TRUST_PROXY=1`:**
  - A Function URL passes a client's own `X-Forwarded-For` through unchanged, so `TRUST_PROXY=1` would let anyone pick their IP and get around the login rate limit.
  - The app reads the real address from the Lambda Web Adapter instead (see `docs/phases/phase-7b-review.md`).
- **If it fails** with "The role defined for the function cannot be assumed by Lambda", the new role from step 5 has not reached every AWS region server yet. Wait 10 seconds and run it again.

```sh
aws lambda create-function-url-config --function-name "$FUNCTION" --auth-type NONE
```
- A permanent `https://….lambda-url.eu-central-1.on.aws/` address with a free TLS certificate.
- `NONE` means no IAM signature is needed, because the app has its own login. No CORS settings: the browser only talks to this one origin.

```sh
aws lambda add-permission --function-name "$FUNCTION" --statement-id FunctionUrlPublicAccess \
  --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE
aws lambda add-permission --function-name "$FUNCTION" --statement-id FunctionUrlInvoke \
  --action lambda:InvokeFunction --principal '*' --invoked-via-function-url
```
- Since October 2025 a public Function URL needs both statements.
- `--invoked-via-function-url` limits the second one to requests that come through the URL. Nobody can call the function directly with the Lambda API.

```sh
export FUNCTION_URL="$(aws lambda get-function-url-config --function-name "$FUNCTION" --query FunctionUrl --output text)"
echo "$FUNCTION_URL"
curl -s "${FUNCTION_URL}api/health"
```
- Should print `{"ok":true,"db":"up"}`.
- The first call is a cold start: the container starts, reads the secrets, applies the migrations and starts Nest, which takes a few seconds.

## 9. Cost guard

```sh
aws lambda get-account-settings --query 'AccountLimit.[ConcurrentExecutions,UnreservedConcurrentExecutions]'
aws lambda put-function-concurrency --function-name "$FUNCTION" --reserved-concurrent-executions 2
```
- **Reserved concurrency 2:** at most 2 copies of the function run at once. A flood of requests gets `429` from AWS instead of a bill.
- **It may be refused.** AWS always keeps 100 executions unreserved for the rest of the account. New accounts often start with a total limit of 10 (the first command shows it), which leaves nothing to reserve.
  - Then skip it: the account limit of 10 is already a hard ceiling, and the budget below still warns you.
  - You can ask for a higher limit in Service Quotas ("Concurrent executions") and add the reservation later.

```sh
aws logs put-retention-policy --log-group-name "/aws/lambda/$FUNCTION" --retention-in-days 30
```
Logs older than 30 days are deleted. Without this they are kept forever, and you pay for the storage.

```sh
cat > "$POLICY_DIR/budget.json" <<'EOF'
{
  "BudgetName": "securescan-monthly",
  "BudgetLimit": { "Amount": "5", "Unit": "USD" },
  "TimeUnit": "MONTHLY",
  "BudgetType": "COST"
}
EOF
cat > "$POLICY_DIR/budget-alerts.json" <<EOF
[
  { "Notification": { "NotificationType": "ACTUAL", "ComparisonOperator": "GREATER_THAN", "Threshold": 50, "ThresholdType": "PERCENTAGE" },
    "Subscribers": [{ "SubscriptionType": "EMAIL", "Address": "$ALERT_EMAIL" }] },
  { "Notification": { "NotificationType": "ACTUAL", "ComparisonOperator": "GREATER_THAN", "Threshold": 90, "ThresholdType": "PERCENTAGE" },
    "Subscribers": [{ "SubscriptionType": "EMAIL", "Address": "$ALERT_EMAIL" }] },
  { "Notification": { "NotificationType": "ACTUAL", "ComparisonOperator": "GREATER_THAN", "Threshold": 100, "ThresholdType": "PERCENTAGE" },
    "Subscribers": [{ "SubscriptionType": "EMAIL", "Address": "$ALERT_EMAIL" }] }
]
EOF
aws budgets create-budget --region us-east-1 --account-id "$ACCOUNT_ID" \
  --budget "file://$POLICY_DIR/budget.json" \
  --notifications-with-subscribers "file://$POLICY_DIR/budget-alerts.json"
```
- An email at 2.50, 4.50 and 5 USD of real spending in a month.
- A budget only *warns*: it does not stop anything. The concurrency limit above is what actually caps usage.
- Budgets is a global service, hence `--region us-east-1`.

## 10. The GitHub repository variables

```sh
gh variable set AWS_REGION          --repo "$GITHUB_REPO" --body "$AWS_REGION"
gh variable set AWS_DEPLOY_ROLE_ARN --repo "$GITHUB_REPO" --body "arn:aws:iam::$ACCOUNT_ID:role/$DEPLOY_ROLE"
gh variable set ECR_REPOSITORY      --repo "$GITHUB_REPO" --body "$REPOSITORY"
gh variable set LAMBDA_FUNCTION     --repo "$GITHUB_REPO" --body "$FUNCTION"
gh variable set FUNCTION_URL        --repo "$GITHUB_REPO" --body "$FUNCTION_URL"
```
- **Variables, not secrets.** None of them grants anything on its own: the role ARN is useless without a GitHub token from this repository's `main` branch.
- The workflow reads them as `vars.…`, so no account id or name is written in the code.

**Optional: approve each deploy yourself** (a GitHub `production` environment with you as required reviewer). This needs three changes together, because with an environment GitHub's token says `environment:production` instead of `ref:refs/heads/main`:

1. Create the environment, limited to `main`, with you as reviewer:
   ```sh
   gh api -X PUT "repos/$GITHUB_REPO/environments/production" --input - <<EOF
   {
     "reviewers": [{ "type": "User", "id": $(gh api user --jq .id) }],
     "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true }
   }
   EOF
   gh api -X POST "repos/$GITHUB_REPO/environments/production/deployment-branch-policies" \
     -f name=main -f type=branch
   ```
2. In the trust policy (step 7), change the `sub` value to `repo:ErmirMulaku/securescan:environment:production` and run `aws iam update-assume-role-policy --role-name "$DEPLOY_ROLE" --policy-document "file://$POLICY_DIR/deploy-trust.json"`.
3. In `.github/workflows/deploy.yml`, add `environment: production` to the `deploy` job, in a pull request.

The branch policy in step 1 matters. Without it, the environment could also be used from other branches, and the new `sub` would no longer prove that the code came from `main`.

## 11. Seed the admin and the demo viewer

Run this **after step 8**: the container applies the migrations when it starts, so the tables exist by then.

```sh
cd api
read -rs DATABASE_URL          # the same Neon string as in step 4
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

## 12. Checks afterwards

| Check | Command / place |
| --- | --- |
| No access keys for deploying | Roles cannot have access keys at all, so the deploy role has none by design. Check no deploy *user* was ever made: `aws iam list-users --query 'Users[].UserName'` shows no CI or GitHub user. |
| The function runs as the execution role | `aws lambda get-function-configuration --function-name "$FUNCTION" --query Role` ends in `role/securescan-lambda` |
| The environment holds no secrets | `aws lambda get-function-configuration --function-name "$FUNCTION" --query Environment` shows settings only, no `DATABASE_URL` or `SESSION_SECRET` |
| Security headers | `curl -sI "$FUNCTION_URL"` shows `content-security-policy`, `strict-transport-security`, `x-frame-options: DENY`, `x-content-type-options: nosniff` |
| The live grade | Scan your own Function URL in SecureScan: it should get an **A** |
| The real client IP | `curl -s -X POST "${FUNCTION_URL}api/auth/login" -H 'content-type: application/json' -H 'X-Forwarded-For: 203.0.113.9' -d '{"email":"nobody@example.com","password":"wrong password"}'`, then the Admin page → audit log: the failed login shows *your* IP, not `203.0.113.9` |
| Image scan results | `aws ecr describe-image-scan-findings --repository-name "$REPOSITORY" --image-id imageTag=first --query 'imageScanFindings.findingSeverityCounts'` |
| Logs | `aws logs tail "/aws/lambda/$FUNCTION" --since 1h` |

Finally, delete the scratch folder: `rm -rf "$POLICY_DIR"`. It holds only policies, no secrets.

---

## How it runs (for reference)

- **One image, two places.** `Dockerfile` adds the [Lambda Web Adapter](https://github.com/awslabs/aws-lambda-web-adapter) as a Lambda extension (`/opt/extensions/lambda-adapter`).
  - On Lambda, the adapter turns each event into a normal HTTP request to `localhost:8080` and the answer back into a Lambda response.
  - With `docker run` nothing starts the adapter, and the image is a normal web server.
- **Start-up (every cold start)**, from `api/docker-start.sh`:
  1. `dist/migrate.js` reads the secrets from Parameter Store and runs `prisma migrate deploy`. It's safe with two instances at once, because Prisma takes a database lock.
  2. `dist/main.js` reads them again, checks every setting with Zod, and starts Nest.
  3. The adapter waits until `/api/health` answers, then passes the first request on.
- **Cold starts** cost a few seconds: two Parameter Store calls, a migration check against Neon (which may itself be waking up), and starting Nest. The function scales to zero after a few minutes without traffic.
- **One request at a time per instance.** Lambda never sends a second request to a busy instance, so 2 instances (reserved concurrency) means at most 2 requests in progress.
- **Rate limits:** login and register attempts are counted in PostgreSQL (table `RateLimitCounter`), so every instance shares one count, and a new or restarted instance does not reset it. Scans and uploads are counted per instance in memory; they only limit cost for signed-in users.
- **Database connections:** on Lambda, idle connections close after 2 seconds (`api/src/prisma/pool-config.ts`). A frozen instance then seldom wakes up holding a connection that Neon has already closed.
- **Limits that matter:** at most 6 MB per request and response (uploads stop at 1 MB), and 30 seconds per request (scans stop at 5).
- **A custom domain later** means putting CloudFront in front of the Function URL. Then `sourceIp` becomes CloudFront's address, and the client IP has to come from CloudFront's own header instead. Plan that change before adding the domain.
