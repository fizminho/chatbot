---
type: process
status: verified
universe: live
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
consumes:
  - ../objects/runtime-delivery/ci-deployment.md
  - ../objects/runtime-delivery/persistence-migrations.md
produces:
  - ../objects/runtime-delivery/ci-deployment.md
---

# CI validation and production delivery

GitHub Actions validates source changes; Cloudflare Workers Builds separately builds, applies remote migrations and deploys production from the configured production branch.

## Input
- Working: pull request or push commit, package scripts, source and Wrangler config.
- Reference: `.github/workflows/ci.yml`, `.github/workflows/validate.yml`, `wrangler.toml`.

## Movement
1. GitHub Actions checks out the commit and installs dependencies.
2. CI runs build/typecheck, browser syntax checks, Vitest, Cloudflare dry-run and, in the validation workflow, Python reference tests and audit.
3. Cloudflare Workers Builds is configured externally with production branch `main`, build command `npm run build` and deploy command `npm run cf:deploy`.
4. Deploy command runs tests, remote D1 migrations and Wrangler deployment. This step is not triggered by a PR map-only change unless the external deployment configuration is changed.

## Output
- GitHub status checks; production Worker only after the separately configured Cloudflare deployment process runs.

## Hits / Does not hit
**Hits**
- Workflow triggers/commands, package scripts, test matrix, Wrangler settings and external Workers Builds assumptions.

**Does not hit**
- Production deployment from a pull request by itself.

## Check
- GitHub Actions workflow result for the PR. Do not merge or deploy without separate approval.

## See
- [CI workflow](../../.github/workflows/ci.yml)
- [Validation workflow](../../.github/workflows/validate.yml)
- [Deployment configuration](../../wrangler.toml)
