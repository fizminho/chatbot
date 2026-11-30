# KitaNotes Wrangler and GitHub CI/CD Reference

**Purpose:** Record the deployment architecture actually implemented in `fizminho/kitanotes`, so it can be evaluated and reused when building `fizminho/chatbot`.

**Source reviewed:** KitaNotes default branch (`main`), including `wrangler.toml`, `package.json`, `.github/workflows/build.yml`, `vite.config.ts`, and `docs/DEPLOYMENT.md`.

**Important distinction:** KitaNotes uses two separate systems:
- GitHub Actions validates changes. It does not publish the production Worker.
- Cloudflare Workers Builds is connected to the GitHub repository and performs production deployment on pushes to `main`.

Do not describe this as a GitHub Actions deployment workflow. The actual production deploy is initiated by Cloudflare's Git integration.

---

## 1. Architecture at a glance

```text
Developer pushes commit / merges PR
                 |
                 v
          GitHub repository
                 |
        +--------+---------+
        |                  |
        v                  v
 GitHub Actions       Cloudflare Workers Builds
 validation            production branch: main
        |                  |
        |                  +--> npm run build
        |                  |
        |                  +--> npm run cf:deploy
        |                          |
        |                          +--> wrangler d1 migrations apply
        |                          |       --remote
        |                          |
        |                          +--> wrangler deploy
        |                                  |
        |                                  v
        |                           Cloudflare Worker
        |                           + Vite static assets
        |                           + API routes
        |                           + D1 binding
        |                           + Cron trigger
        |
        +--> build, tests, migration validation,
             Wrangler dry-run (no production deploy)
```

KitaNotes is deployed as one Cloudflare Worker serving both the Vite-built frontend and API routes through Workers Static Assets. It is not a separate Pages frontend plus Worker API deployment.

## 2. Wrangler configuration

Source: `wrangler.toml`.

The configuration establishes:

- Worker name: `kitanotes`
- Worker entry point: `worker/index.ts`
- Compatibility date and `nodejs_compat` flag
- Static asset directory: `./dist`
- Asset binding: `ASSETS`
- SPA fallback: `single-page-application`
- Worker-first request handling: `run_worker_first = true`
- D1 binding: `DB`
- D1 migrations directory: `./migrations`
- Scheduled Cron: `*/5 * * * *`

The `[assets]` section lets the Worker serve the built frontend while the Worker entry point handles API and application routes. `run_worker_first` ensures requests are evaluated by the Worker before static asset fallback, which matters when API and SPA routes share the same origin.

The D1 binding is configured in the Wrangler file. Each application must have its own database binding and database ID. Never copy KitaNotes' database ID into another project.

The five-minute Cron is an application runtime trigger. It is independent of GitHub Actions and independent of the deployment schedule.

### Configuration hygiene

The source Wrangler file contains public runtime configuration and resource identifiers. Treat these as project-specific, not reusable constants. Keep private credentials out of the file.

Use Cloudflare Worker runtime Secrets for private values. Do not put secrets in `VITE_*` variables because those can be embedded into browser assets.

## 3. Package scripts and deployment order

Source: `package.json`.

Relevant KitaNotes scripts:

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "cf:dev": "npm run build && wrangler dev",
    "cf:deploy": "npm run cf:migrate:remote && wrangler deploy",
    "cf:typegen": "wrangler types",
    "test": "node --experimental-strip-types --experimental-sqlite --test worker/*.test.mjs",
    "cf:migrate:remote": "wrangler d1 migrations apply kitanotes-db --remote"
  }
}
```

The critical production command is:

```bash
npm run cf:deploy
```

It executes sequentially:

1. `wrangler d1 migrations apply kitanotes-db --remote`
2. `wrangler deploy`

This order is deliberate. The remote schema is updated before the new Worker code is published. Wrangler tracks applied migrations in D1's `d1_migrations` table and skips migrations already recorded as applied. If migration execution fails, the shell command chain stops and the new Worker is not deployed.

### Schema compatibility rule

Because migrations run immediately before the new Worker is deployed, migrations must be compatible with the currently running Worker during that interval.

Prefer expand-and-contract changes:
1. Add new nullable columns/tables/indexes without breaking old code.
2. Deploy code that can work with both old and new schema shapes.
3. Backfill or transition data safely.
4. Remove obsolete schema only in a later release after old code no longer depends on it.

Do not make a destructive schema change that breaks the currently deployed Worker before the replacement Worker is live.

Do not paste migration SQL into the Cloudflare D1 console for normal releases. Keep migrations versioned in the repository and apply them with Wrangler.

## 4. GitHub Actions: validation workflow

Source: `.github/workflows/build.yml`.

The workflow is named `Build and validate`.

Triggers:
- Push to `main`
- Pull request targeting `main`
- Manual `workflow_dispatch`

Permissions:
- `contents: read`

Runner:
- `ubuntu-latest`
- 15-minute job timeout
- Node.js 22

Steps, in order:
1. Checkout repository.
2. Set up Node.js 22.
3. Install dependencies with `npm install --no-audit --no-fund`.
4. Run `npm audit --audit-level=high`.
5. Run `npm run build`.
6. Run `npm test`.
7. Run `python3 scripts/validate_migration.py` to validate D1 migration SQL and important database invariants using SQLite.
8. Run `npx wrangler deploy --dry-run` to validate the Worker bundle/configuration without publishing it.

This workflow is a quality gate, not the production deployment mechanism. A green workflow proves that the checked-in source passed these checks. It does not prove that Cloudflare deployed that commit, that remote D1 migrations ran, or that production authentication and data flows work.

### Recommended CI improvements to consider separately

These are recommendations, not claims about the current KitaNotes implementation:

- Prefer `npm ci` when a committed lockfile is available and maintained.
- Pin third-party GitHub Actions to reviewed immutable commit SHAs.
- Keep the dependency audit and test gates.
- Add explicit migration ordering and compatibility checks as the migration set grows.
- Add a post-deployment smoke test that checks the deployed Worker and critical authenticated flows.
- Avoid placing production credentials in pull-request workflows.

## 5. Cloudflare Workers Builds configuration

Source: `docs/DEPLOYMENT.md`.

Cloudflare Dashboard path:

**Workers & Pages → kitanotes → Settings → Builds**

KitaNotes production settings:

| Setting | Value |
|---|---|
| Git repository | `fizminho/kitanotes` |
| Production branch | `main` |
| Root directory | Repository root |
| Build command | `npm run build` |
| Deploy command | `npm run cf:deploy` |
| Build output directory | Not required as a separate setting; Wrangler reads `dist` from its assets configuration |

The Worker name in Cloudflare must match the `name` in the Wrangler configuration.

Workers Builds uses the Wrangler version installed from the project's package configuration. KitaNotes currently declares Wrangler in `devDependencies`.

Workers Builds provides deployment authentication for the connected project. The documented KitaNotes setup does not require a Cloudflare API token to be stored in GitHub Actions. Do not create or copy a token into repository secrets merely to imitate this architecture.

Cloudflare's own documentation describes the build and deploy commands as separate steps and supports configuring a package script as the deploy command:
- https://developers.cloudflare.com/workers/ci-cd/builds/
- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
- https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/

## 6. Runtime variables and secrets

KitaNotes configures runtime values in:

**Workers & Pages → kitanotes → Settings → Variables and Secrets**

The deployment guide identifies these categories:

Runtime variables:
- `APP_BASE_URL`
- `GOOGLE_CLIENT_ID`
- `VAPID_PUBLIC_KEY` (when push is enabled)
- `VAPID_SUBJECT` (when push is enabled)

Runtime secrets:
- `GOOGLE_CLIENT_SECRET`
- `SESSION_SECRET`
- `GEMINI_API_KEY` (optional, only when enabling Gemini functionality)
- `VAPID_PRIVATE_KEY` (optional, when push is enabled)

The exact values are specific to KitaNotes and must not be reused for another application.

Security rules:
- Never commit secret values.
- Never expose secrets in browser code or `VITE_*` variables.
- Never paste secret values into chat, issues, logs or screenshots.
- Keep preview and production runtime configuration appropriately separated.
- Rotate credentials if exposure is suspected.

Build-time variables and runtime Worker variables are different. Workers Builds build variables are only for the build process; Worker runtime variables/secrets belong in the Worker settings.

## 7. D1 provisioning and migrations

Before the first deployment:
1. Create a dedicated D1 database for the application.
2. Record its database name and ID in that application's Wrangler configuration.
3. Set the correct binding name and migrations directory.
4. Ensure the Cloudflare deployment identity has access to the required resources.
5. Run the first deployment using the migration-aware deploy command.

For KitaNotes:
- Database name: `kitanotes-db`
- Binding: `DB`
- Migration directory: `./migrations`

The database ID is deliberately not repeated here. Read the source Wrangler configuration when maintaining KitaNotes itself. A new project must provision its own D1 database.

Migration files are ordered SQL files in `migrations/`. Wrangler's migration history is the source of truth for which migrations have been applied remotely.

For an application with many migrations, do not hardcode a migration count in long-lived deployment instructions. Verify the current repository migration files and the remote D1 migration history instead. The KitaNotes deployment document has historical release-verification text referring to early migration numbers; treat that as a snapshot of that release, not a permanent migration ceiling.

## 8. Local developer commands

The following commands are present in KitaNotes:

```bash
npm install
npm run dev
npm run build
npm test
npx wrangler deploy --dry-run
npm run cf:dev
npm run cf:migrate:remote
npm run cf:deploy
```

For local Worker development:
- Copy `.dev.vars.example` to `.dev.vars`.
- Put local-only placeholder/test values in `.dev.vars`.
- Never commit `.dev.vars`.
- Use `npm run cf:dev` to build and run Wrangler locally.
- Use `npx wrangler d1 migrations apply <database-name> --local` for local D1 migrations.

The remote migration command affects the remote database. Use it intentionally and only with the correct Wrangler project configuration.

## 9. Release verification

After a production deployment, verify each layer independently:

1. **GitHub validation:** confirm the intended commit passed the Build and validate workflow.
2. **Cloudflare build:** confirm Workers Builds ran for the intended commit on `main`.
3. **Migration step:** confirm `npm run cf:deploy` completed the remote D1 migration command successfully.
4. **Worker publish:** confirm the deployment record shows the expected successful Worker deployment.
5. **Health check:** request the application's production health endpoint (KitaNotes: `/api/health`).
6. **Database:** verify the expected migration versions are present in the target D1 database.
7. **Application smoke tests:** exercise sign-in, session persistence, core API writes/reads and other critical product-specific flows.
8. **Scheduled work:** where Cron is used, verify the trigger configuration and observe the resulting application behavior.

A green GitHub Actions run alone is not a production deployment check. A successful Cloudflare build alone is not proof that every user-facing workflow works.

For KitaNotes, the deployment guide calls for production health, Google sign-in, D1-backed sessions, notes and invitation tests using two Google test accounts. Push functionality additionally needs VAPID binding and real-device delivery checks.

## 10. Reusing this pattern for chatbot

This is a reference architecture, not a copy-and-paste deployment configuration. First inspect the chatbot application's framework, entry point, output directory, APIs, storage needs and current Cloudflare resources.

If chatbot is also a Vite SPA plus Worker API, the KitaNotes pattern may be adapted:

- One Worker serves static assets and API routes.
- A project-specific Wrangler configuration declares the Worker entry point, assets and bindings.
- A project-specific `package.json` contains build, test, local Worker and deploy scripts.
- A migration-aware deploy script applies that application's remote D1 migrations before `wrangler deploy`, if it uses D1.
- GitHub Actions validates pull requests and main-branch changes.
- Cloudflare Workers Builds connects to the GitHub repository and deploys from the production branch.
- Runtime secrets are configured in Cloudflare, not committed to source.

If chatbot does not need D1, do not add a database or migration step just because KitaNotes uses one. If it uses a different frontend framework or Worker entry point, configure the assets and build output for that actual framework.

### Suggested baseline files for a future implementation

```text
wrangler.toml (or wrangler.jsonc)
package.json
.github/
  workflows/
    build.yml
src/ or worker/
dist/ (generated; do not commit unless the project requires it)
```

Suggested scripts for a Vite + Worker + D1 application (adapt names and paths to the actual code):

```json
{
  "scripts": {
    "build": "tsc -b && vite build",
    "test": "node --test",
    "cf:dev": "npm run build && wrangler dev",
    "cf:migrate:remote": "wrangler d1 migrations apply <database-name> --remote",
    "cf:deploy": "npm run cf:migrate:remote && wrangler deploy"
  }
}
```

Do not add a dummy migration script or D1 binding if the chatbot architecture does not use D1.

## 11. Operational boundaries and cost guardrails

The KitaNotes deployment documentation explicitly targets Cloudflare Free plans and avoids paid infrastructure such as S3/CloudFront and automatic paid AI fallbacks.

For a new project:
- Check current Cloudflare plan limits before provisioning.
- Do not assume Free means unlimited capacity.
- Do not enable paid services or automatic billing without explicit approval.
- Keep each application's Worker, D1 database, domain bindings and secrets isolated.
- Prefer the built-in Cloudflare Git integration when it meets the project's needs.
- Keep deployment and migration steps reproducible in version-controlled scripts.

## 12. Source files reviewed

KitaNotes:
- `wrangler.toml`
- `package.json`
- `.github/workflows/build.yml`
- `vite.config.ts`
- `docs/DEPLOYMENT.md`
- `scripts/validate_migration.py`
- `migrations/` (referenced by Wrangler and deployment scripts)

Official Cloudflare documentation:
- Workers Builds: https://developers.cloudflare.com/workers/ci-cd/builds/
- Workers Builds configuration: https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
- Workers Builds branches: https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/
- Wrangler deploy command: https://developers.cloudflare.com/workers/wrangler/commands/workers/

---

**Maintenance note:** Update this reference when KitaNotes changes its Wrangler config, package scripts, GitHub Actions checks, Cloudflare Workers Builds settings or D1 migration strategy. Dashboard-only settings cannot be fully verified from repository source; confirm them in Cloudflare before relying on them.
