# Change impact index

Start with the change surface, open only the listed cards, then verify source and tests. This index is a routing aid, not a transitive dependency report.

| If you change… | Open these cards first | First-order checks |
|---|---|---|
| Holdings, cash, transactions or imports | [Portfolio state](../objects/product-portfolio/portfolio-state.md), [Accounting and cash](../objects/product-portfolio/accounting-cash.md), [Portfolio mutation](../processes/portfolio-mutation.md) | D1 queries/migrations, API contracts, replay, import/export, portfolio tests |
| Report fields or aggregation | [Computed report](../objects/product-portfolio/computed-report.md), [Portfolio report](../processes/portfolio-report.md), [Browser UI](../objects/runtime-delivery/browser-ui.md), [AI advice](../objects/runtime-delivery/ai-advice.md) | TS report tests, Python parity, response consumers, structured AI context |
| Yahoo, FX, freshness or cache | [Market data](../objects/product-portfolio/market-data.md), [Portfolio report](../processes/portfolio-report.md), [Scheduled jobs](../processes/scheduled-jobs.md) | 12-symbol budget, cache TTL/keys, stale/missing data, indicator/report tests |
| Decision gates, score, regime or hysteresis | [Decision Engine](../objects/decision-research/decision-engine.md), [Decision journal](../objects/decision-research/decision-journal.md), [Decision evaluation](../processes/decision-evaluation.md) | Hard-gate precedence, backward compatibility, TS + Python tests, journal idempotency |
| Decision outcome evaluation | [Decision journal](../objects/decision-research/decision-journal.md), [Scheduled jobs](../processes/scheduled-jobs.md) | Horizons, backfill bounds, dedupe keys, sample sufficiency |
| Daily Losers pool or liquidity | [Daily Losers discovery](../objects/decision-research/daily-losers-discovery.md), [Loser assessment](../objects/decision-research/loser-assessment.md), [Daily Losers process](../processes/daily-losers-research.md) | Source mapping, market-specific liquidity gates, budget and candidate count |
| Loser stabilisation/verdict/plan | [Loser assessment](../objects/decision-research/loser-assessment.md), [News evidence](../objects/decision-research/news-evidence.md), [Daily Losers process](../processes/daily-losers-research.md) | Benchmark alignment, no look-ahead, news gating, journal/outcome tests |
| News classification or RSS | [News evidence](../objects/decision-research/news-evidence.md), [AI advice](../objects/runtime-delivery/ai-advice.md), [Daily Losers process](../processes/daily-losers-research.md) | Cache TTL, bounded article metadata, classifier schema, deterministic fallback |
| AI prompts, providers or numeric validation | [AI advice](../objects/runtime-delivery/ai-advice.md), [News evidence](../objects/decision-research/news-evidence.md), [AI advice process](../processes/ai-advice.md) | Unsupported numeric rejection, provider fallback, budget accounting, secret hygiene |
| API routes or auth | [API routing](../objects/runtime-delivery/api-routing.md), [HTTP dispatch](../processes/http-api-dispatch.md) | Route order, Access enforcement, same-origin writes, route tests |
| Browser views or API field use | [Browser UI](../objects/runtime-delivery/browser-ui.md), [API routing](../objects/runtime-delivery/api-routing.md) | Module syntax/import checks, response compatibility, responsive/accessibility checks |
| D1 schema or persistence | [Persistence and migrations](../objects/runtime-delivery/persistence-migrations.md), affected domain card, [CI/deployment](../objects/runtime-delivery/ci-deployment.md) | Append-only migrations, readiness checks, D1 consumers, deployment dry-run |
| Cron, Worker bindings or runtime | [Worker and scheduled jobs](../objects/runtime-delivery/worker-scheduled-jobs.md), [Scheduled jobs](../processes/scheduled-jobs.md), [CI/deployment](../objects/runtime-delivery/ci-deployment.md) | Cron schedule, refresh budget, binding names, job idempotency |
| CI or release workflow | [CI/deployment](../objects/runtime-delivery/ci-deployment.md), [CI/deployment process](../processes/ci-deployment.md) | GitHub Actions status, Wrangler dry-run, external Workers Builds config |

## External consumers and blind spots

These are outside the repository and cannot be discovered by an internal link scan:

- **Cloudflare Workers Builds**: production branch `main`, repository root, build command `npm run build`, deploy command `npm run cf:deploy`. Changes to build/deploy assumptions require checking the Cloudflare dashboard configuration.
- **Cloudflare Worker `sembang`**: production runtime, Worker variables/secrets, D1 database `chatbot-db`, KV namespace, Access application and Cron Triggers. The repo records resource bindings/configuration but not secret values or every dashboard setting.
- **Yahoo Finance and Oanor**: upstream market-data providers; their availability, quotas and response changes are external.
- **ILMU and Gemini**: optional AI providers configured by Worker secrets and model/task settings.
- **GitHub Actions**: repository workflows execute in GitHub-hosted runners; workflow permissions and repository secrets are configured outside source files.

Before changing an external integration, inspect the live provider/dashboard configuration. Never infer secret values from the repository.
