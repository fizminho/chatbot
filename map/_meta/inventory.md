# Repository inventory

Initial System Map inventory for `fizminho/chatbot`. This classifies the repository by working area and records the source relationships used to choose map nouns. It does not move, rename or delete subject files.

## Snapshot

- Original inventory snapshot: `main` at `ecf079494d3d165a2d0b259aaeb1d1d103c09d82` (2026-12-08).
- The route-dispatch architecture was subsequently migrated to explicit Hono registrations; see the routing update below.
- Original area counts are historical path counts, not current LOC or a current tree inventory.

## Area classification

| Area | ICM role | Universe | What it owns | Important referrers / consumers |
|---|---|---|---|---|
| `AGENTS.md` | Catalog | live | Repository routing and agent guardrails | Agent sessions; routes architecture work to `map/AGENTS.md` |
| `README.md` | Catalog / contract | live | Product orientation, runtime and operational facts | Developers, agents, Cloudflare setup |
| `src/` | Product | live | Worker runtime, domain routes, calculations, providers, data and jobs | `public/`, tests, Python references, D1/KV, Cloudflare runtime |
| `test/` | Check | live | Vitest behaviour and regression coverage | CI workflows; source modules |
| `python/` | Check / reference | live | Standard-library reference calculations and unittest coverage | CI validation workflow; corresponding TypeScript calculations |
| `public/` | Product | live | Browser HTML/CSS/ES modules and user-facing workflows | Worker static assets; API response contracts; browser checks |
| `migrations/` | Contract / deployment history | live | Append-only D1 schema evolution | D1, Worker SQL consumers, Wrangler deployment |
| `docs/` | Factory / contract | live | As-built explanations, plans, audits and operational notes | Developers and agents; verify each doc against source before relying on it |
| `.agents/` | Factory | live | Agent skills and repository-specific guidance | Coding agents; root `AGENTS.md` routes selected tasks |
| `.github/workflows/` | Contract / automation | live | CI and validation automation | GitHub Actions runners; branch protection/status checks |
| `wrangler.toml` | Contract / runtime config | live | Worker name, bindings, vars and cron triggers | Wrangler, Cloudflare Workers Builds and runtime |
| `package.json` / lockfile | Factory / automation | live | Dependencies and build/test/deploy scripts | Local development and GitHub/Cloudflare build jobs |

## File-role findings

- **Catalogs:** root `AGENTS.md`, `README.md`, and this map's `AGENTS.md` / `CONTEXT.md` files.
- **Contracts:** route/type interfaces, SQL migrations, Wrangler configuration, CI workflows and domain `CONTEXT.md`/schema files.
- **Factory:** `.agents/` skills, reusable calculation/provider modules, templates and Python reference helpers.
- **Products:** runtime code, browser assets, persistent application records and run-specific reports/journal rows.
- **Dead:** no file or folder is classified as dead in the original inventory. Apparent age or a planning label is not proof of no consumers.

## Referrer findings

- `src/index.ts` imports the existing domain endpoint handlers, assembles `apiHandlers`, creates the Hono Worker app through `createWorkerApp`, and retains scheduled-job dispatch.
- `src/worker-app.ts` owns the Worker HTTP boundary and registers API routes explicitly through the assistant, decision, research, portfolio and opportunity Hono registration modules.
- Domain endpoint implementations remain in `src/routes/assistant.ts`, `decision.ts`, `opportunities.ts`, `portfolio.ts` and `research.ts`; Hono registration is separate from their business logic.
- `src/calc/report.ts` is the deterministic report aggregation boundary.
- `public/app.js` imports feature modules and consumes API contracts.
- `test/` and `python/` validate the corresponding calculation and route behaviour.
- `wrangler.toml` points to Cloudflare Worker bindings and cron configuration; Cloudflare dashboard settings are external.
- GitHub Actions validates source; Cloudflare Workers Builds performs the separately configured production deployment.

## Limits

The original audit did not assign per-file last-commit dates or exhaustive symbol-level referrer graphs for all paths. Source citations on verified cards identify the load-bearing entry points, not every internal call site. Re-run the inventory and expand a card when a change reaches a lower-level module not yet named here.
