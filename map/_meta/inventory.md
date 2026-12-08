# Repository inventory

Initial System Map inventory for `fizminho/chatbot`. This classifies the repository by working area and records the source relationships used to choose map nouns. It does not move, rename or delete subject files.

## Snapshot

- Audited branch: `main`
- Audited commit: `ecf079494d3d165a2d0b259aaeb1d1d103c09d82`
- Audit date: 2026-12-08
- Tree size observed: 435 paths
- Area counts observed: `src/` 114, `test/` 116, `python/` 64, `docs/` 38, `migrations/` 22, `public/` 20, `.agents/` 44, `.github/` 4. Counts are path counts from the recursive tree, not LOC.

## Area classification

| Area | ICM role | Universe | What it owns | Important referrers / consumers |
|---|---|---|---|---|
| `AGENTS.md` | Catalog | live | Repository routing and agent guardrails | Agent sessions; now routes architecture work to `map/AGENTS.md` |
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
- **Dead:** no file or folder is classified as dead in this pass. Apparent age or a planning label is not proof of no consumers.

## Referrer findings

- `src/index.ts` imports route dispatch and scheduled dispatch.
- `src/routes/api.ts` delegates to research, decision, assistant, opportunity and portfolio route modules.
- `src/calc/report.ts` is the deterministic report aggregation boundary.
- `public/app.js` imports feature modules and consumes API contracts.
- `test/` and `python/` validate the corresponding calculation and route behaviour.
- `wrangler.toml` points to Cloudflare Worker bindings and cron configuration; Cloudflare dashboard settings are external.
- GitHub Actions validates source; Cloudflare Workers Builds performs the separately configured production deployment.

## Limits

The audit did not assign per-file last-commit dates or exhaustive symbol-level referrer graphs for all 435 paths. Source citations on verified cards identify the load-bearing entry points, not every internal call site. Re-run the inventory and expand a card when a change reaches a lower-level module not yet named here.
