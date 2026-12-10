# Phase 0 – Safety Net Baseline

Baseline recorded: 2026-12-10  
Repository: `fizminho/chatbot`  
Default branch: `main`  
Baseline commit: `5506c13ec8b252c38ae9ad1918bee54e9927f42d`

## Existing regression coverage

- `test/report-golden.test.ts` contains eight deterministic `computeReport` golden scenarios.
- The scenarios cover mixed-currency and incomplete-price handling, advisory stop protection, MMF allocation versus stop risk, trailing-stop coverage, validated combined MYR valuation, automatic TP1 sizing, and insufficient IPO history.
- Python reference implementations and standard-library tests already exist under `python/`.
- `python/test_report_reference.py` covers native-currency totals, missing market data, and MMF risk eligibility.

## Verified GitHub Actions baseline

Both workflows completed successfully for baseline commit `5506c13` on 2026-12-10.

| Workflow | Run | Result |
|---|---:|---|
| Validate | [#1746](https://github.com/fizminho/chatbot/actions/runs/48451936300) | Success |
| CI | [#1942](https://github.com/fizminho/chatbot/actions/runs/48451936207) | Success |

The Validate run completed these checks successfully:

- Dependency installation and `npm audit --audit-level=high`
- `npm run build`
- Browser JavaScript syntax checks, including `public/modules/*.js`
- `npm test`
- `python -m unittest discover -s python -p "test_*.py"`
- ICM map-link and generated-index checks
- `npx wrangler deploy --dry-run`

The CI run also completed its build, unit tests and Cloudflare dry-run. Its production deployment job completed successfully.

## Phase 0 decision

**Phase 0 acceptance criteria are already satisfied by the baseline.** No new test framework or duplicate golden suite is needed. Keep the existing eight golden scenarios and Python reference suite as the regression gate for subsequent phases.

No application code, database schema, portfolio data, or production configuration was changed to establish this baseline.
