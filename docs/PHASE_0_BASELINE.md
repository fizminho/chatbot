# Phase 0 baseline

Baseline captured against `main` at commit `6078e2b6dfaa7e96ed7522faff976dd0b3cbee5f` (2026-12-04).

## CI baseline

| Workflow | Run | Result | Coverage |
|---|---:|---|---|
| CI | 593 | Passed | TypeScript build, Vitest, Cloudflare deploy dry run |
| Validate | 937 | Passed | npm audit, TypeScript build, browser JS syntax, Vitest, Python unittest, Cloudflare deploy dry run |

The workflows already cover both TypeScript and Python suites. No workflow changes are needed.

## Regression goldens

`test/report-golden.test.ts` adds eight deterministic report scenarios using synthetic candles and a fixed report timestamp:

1. Mixed-currency baseline with an unpriced holding
2. Advisory stop-protection review
3. MMF allocation and stop-risk eligibility
4. Unpriced holding completeness
5. Trailing-stop propagation into management and risk
6. Combined MYR valuation with complete versus missing FX
7. TP1 sizing and fee-independent position allocation
8. Early IPO history and unconfirmed stop coverage

These tests intentionally assert stable, externally meaningful report fields rather than serializing volatile/internal implementation details. They contain no user portfolio data or secrets.

## Execution note

The baseline workflow runs are green. This agent environment could not clone the repository over the network, so the new branch must be validated by the repository's GitHub Actions before Phase 0 is considered complete. No production deployment or database migration is part of this phase.
