# Production deployment

Sembang production deployments are handled by GitHub Actions. The workflow is intentionally restricted to the `main` branch.

## When deployment runs

- Pull requests and non-main branches run validation only.
- A push to `main` (including a merged pull request) runs the CI validation job first.
- Only after that job succeeds does the production deployment job run.
- A manual `workflow_dispatch` from `main` also validates and then deploys.
- Production deployments are serialized so two releases cannot deploy at the same time.

The deployment job runs the existing `npm run cf:deploy` script. That script builds the Worker, runs the Vitest suite, applies pending remote D1 migrations, and deploys the Worker using `wrangler.toml`.

## One-time GitHub setup

Before the first production deployment:

1. Open the repository **Settings → Environments**.
2. Create an environment named **production**.
3. Add these two environment secrets:
   - `CLOUDFLARE_API_TOKEN`: an account-scoped Cloudflare API token.
   - `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID that owns the existing `sembang` Worker and `chatbot-db` D1 database.
4. Optionally configure required reviewers on the `production` environment if you want a manual approval gate before each deployment.

Create a narrowly scoped Cloudflare token for the account that hosts Sembang. It needs permission to deploy the existing Worker (Workers Scripts: Edit) and to apply the D1 migrations (D1: Edit). Do not put the token in source files, workflow YAML, or repository variables.

Cloudflare's current GitHub Actions guidance explains the account ID and API token setup:
- https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/
- https://developers.cloudflare.com/workers/authorization/

## Safety boundaries

- No deployment is attempted for pull requests, feature branches, or pushes to `master`.
- The production job depends on the successful CI validation job.
- Missing credentials fail with an explicit message before the deployment command runs.
- Pending D1 migrations are applied before the Worker deployment, using the existing project script.
- The workflow does not print or expose credential values.
- Database migrations are not automatically rolled back if a later Worker deployment fails. Keep migrations backward-compatible with the currently deployed Worker.

## First-run check

After adding the two environment secrets, merge the workflow change to `main`. Open **Actions → CI** and inspect the `Deploy Sembang to Cloudflare` job. A successful job confirms the workflow deployed the Worker. Then verify the app at https://sembang.binalah.com.
