# ICM migration map

Approved scope: full System Map. Migration policy: preserve existing files; add the map as a separate documentation layer. No application source, tests, migration history, runtime configuration or deployed resources are moved, renamed or deleted.

| Existing path / area | New map home | Role | Referrers found / action |
|---|---|---|---|
| `AGENTS.md` | `map/AGENTS.md` (routing target only) | Catalog | Root file retained; one architecture-routing sentence appended. Existing Antislop guidance preserved verbatim. |
| `src/` domain modules | `map/objects/*/*.md` | Product | Source files remain authoritative; cards cite owning entry points. |
| `src/routes/` and `src/index.ts` | `map/objects/runtime-delivery/api-routing.md`, `worker-scheduled-jobs.md` | Product / process | Imports and dispatch flow verified from entrypoint and route dispatch. |
| `src/calc/` | Portfolio, decision and loser object cards | Product | Pure calculations remain in place; cards point to calculation owners. |
| `src/jobs/` | Worker/scheduled object and scheduled process | Product / process | Scheduled dispatch and job entry points retained. |
| `public/` | `map/objects/runtime-delivery/browser-ui.md` | Product | Browser files remain in place; API compatibility is recorded as a dependency. |
| `migrations/` | `map/objects/runtime-delivery/persistence-migrations.md` | Contract / deployment history | Every migration remains at its original path. Duplicate historical numeric prefixes are not renamed. |
| `test/`, `python/` | Relevant object/process Check sections | Check | Test suites remain in place and continue to be invoked by CI. |
| `.github/workflows/`, `wrangler.toml` | `map/objects/runtime-delivery/ci-deployment.md` and `worker-scheduled-jobs.md` | Contract | Configuration stays in place; CI is updated only to validate the new map. |
| `docs/`, `.agents/` | `map/_meta/inventory.md` | Factory / contract | Existing docs and skills are retained; no stale-file deletion proposed. |

## New files

All new files are under `map/`, except the single root `AGENTS.md` routing addition and the two map-check steps in `.github/workflows/validate.yml`.

## External referrers

Cloudflare Workers Builds, Worker secrets, D1, KV, Access, Cron Triggers, Yahoo Finance, Oanor, ILMU and Gemini are external consumers/providers. Their configuration is documented as an external dependency; no secrets or dashboard resources are migrated.

## Verification rule

The map must not cause a source-path migration. If a future proposal moves any existing file, re-run referrer discovery, case-folded destination collision checks, content parity checks and external-consumer review, then obtain a separate approval before removal.
