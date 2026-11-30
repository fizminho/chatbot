# Portfolio Bracket Advisor

Mobile-first, read-only portfolio assistant on Cloudflare Workers. One Worker serves UI and API.

## Foundation status

Implemented: Worker/static assets, mobile chat shell, Cloudflare Access JWT verification, same-origin POST validation, D1 schema and chat persistence layer, KV hourly rate-limit integration, history API, unit tests, GitHub Actions validation and Wrangler migration-before-deploy script.

Holdings commands and a native-currency portfolio calculation report are implemented. The report uses manual prices where present, verifies realised P/L only when transaction history reconciles, and keeps USD and MYR separate. Live Yahoo Finance data, FX conversion, technical indicators, bracket recommendations and Gemini commentary are not implemented yet. Do not treat the current report as investment advice.

## Calculation engine status\n\nThe pure calculation core is in `src/calc/portfolio.ts` with Vitest coverage in `test/portfolio-calculation.test.ts`. `/report` currently produces a partial native-currency snapshot. Missing prices remain `N/A`; no cross-currency totals or stop-loss/take-profit levels are fabricated.\n\n## Local development

Requires Node.js 22.

```sh
npm install
cp .dev.vars.example .dev.vars
npm run build
npm test
npm run dev
```

Static UI and /health work before resources are connected. Authenticated API routes fail closed until Access, D1 and KV are configured.

## Cloudflare provisioning

Create this project's own Worker, D1 database named `chatbot-db`, KV namespace and Cloudflare Access application named `sembang`. The project-specific D1 and KV IDs, plus the Access audience tag, are configured in `wrangler.toml`. Configure `ACCESS_TEAM_DOMAIN` as a Worker variable in Cloudflare using the exact team domain shown in Zero Trust. `ACCESS_AUD` is already configured in `wrangler.toml`. Never commit API tokens or other secrets. Never reuse KitaNotes resource IDs.

## Workers Builds

Connect this repository in Workers & Pages → Workers Builds: production branch `main`, root directory repository root, build command `npm run build`, deploy command `npm run cf:deploy`.

The deploy script runs typecheck/tests, applies remote D1 migrations, then deploys. It deliberately fails until the D1 binding is configured. GitHub Actions validates; Cloudflare Workers Builds performs production deployment.

## Security

Every API endpoint requires a valid Access JWT. Chat writes require a same-origin Origin header. Messages are capped at 4,000 characters. KV's read/modify/write rate counter is best-effort under concurrent requests and should be strengthened before material multi-user traffic. Message bodies are not logged. UI uses textContent, not HTML. No trades are placed.
