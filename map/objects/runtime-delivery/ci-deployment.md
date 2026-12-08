---
type: object
status: verified
universe: live
area: runtime-delivery
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# CI and deployment

GitHub Actions validates build, browser modules, tests, Python references, security audit and Cloudflare dry-run; Cloudflare Workers Builds owns production deployment.

## Why this shape
Validation and deployment are deliberately separate. A green CI run does not itself deploy production.

## Shape
- CI build/test/dry-run: `.github/workflows/ci.yml#L19`
- Validation workflow and Python suite: `.github/workflows/validate.yml#L29`
- Worker build/deploy config: `wrangler.toml#L1`
- Production Workers Builds settings are configured externally in Cloudflare.

## Connected to
- Validates [API routing](api-routing.md), [Worker and scheduled jobs](worker-scheduled-jobs.md), migrations and all calculation modules.
- Production Workers Builds watches `main`; this branch's PR must not deploy.

## If you change this
**Hits**
- CI workflow triggers/commands, package scripts, build/test dependencies, Wrangler dry-run and external Workers Builds expectations.

**Does not hit**
- Runtime behaviour unless build/deploy config or deployed Worker code changes.

## Surfaces
- GitHub Actions, Cloudflare Workers Builds, Wrangler, D1 migrations and operators.

## See
- [CI workflow](../../../.github/workflows/ci.yml)
- [Validation workflow](../../../.github/workflows/validate.yml)
- [Worker configuration](../../../wrangler.toml)
