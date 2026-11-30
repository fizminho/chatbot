# Portfolio Bracket Advisor

Mobile-first, read-only portfolio assistant on Cloudflare Workers. One Worker serves UI and API.

## Foundation status

Implemented: Worker/static assets, mobile chat shell, Cloudflare Access JWT verification, same-origin POST validation, D1 schema and chat persistence layer, KV hourly rate-limit integration, history API, unit tests, GitHub Actions validation and Wrangler migration-before-deploy script.

The chat response is intentionally echo-only. Gemini, Yahoo Finance, holdings commands, portfolio calculations and bracket recommendations are not implemented yet. Do not treat echo output as investment analysis.

## Local development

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
