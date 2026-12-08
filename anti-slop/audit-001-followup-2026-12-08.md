# Evidence provenance implementation follow-up

Date: 2026-12-08  
Related audit: `anti-slop/audit-001-2026-12-08.md`

## Correction to the audit

The original audit stated that no `DESIGN.md` was found. That statement was incorrect. The repository contains `DESIGN.md`, which establishes the Sembang direction as a private portfolio-management workspace with a calm portfolio-journal visual language, ENERGY 1, RHYTHM 2 and MOTION 1.

The implementation follows that direction:
- Keep the established deep-navy and muted-teal analyst workspace.
- Use concise, text-labelled provenance states. Do not rely on colour alone.
- Preserve the mobile-first vertical reading order and existing evidence panel.
- Add no new visual assets or animation.

## Implemented

Approved findings 001, 002 and 003 were implemented in PR #197:
- Added a typed provenance record to each evidence dimension.
- Added the states available, stale, missing, estimated, partial, fetch_failed, fallback and not_supported.
- Kept missing evidence separate from adverse market evidence.
- Added deterministic tests for the provenance-state mapping.
- Updated the holding evidence panel to show a provenance state, source and observation date for each dimension.
- Made stale evidence visibly distinct without presenting it as a bearish market signal.
- Preserved the existing evidence score semantics. It remains a data-quality measure, not a profit probability.

## Known integration boundary

The current report composer exposes position-level source, observation date and freshness. It does not expose a per-position fetch-attempt outcome. Therefore, an unavailable source is labelled `missing`, not guessed to be `fetch_failed`. The assessment model supports an explicit fetch-failure state when the acquisition layer supplies that outcome, but the current live report cannot reliably distinguish a failed request from a request skipped because of the Worker request budget.

Manual prices are labelled as partial evidence, not estimated prices. The application does not currently identify a measured input as estimated, so that state is supported by the model but is not assigned to existing manual prices.

These are explicit data-acquisition follow-up items, not hidden assumptions in the UI.

## Validation and delivery

- PR: https://github.com/fizminho/chatbot/pull/197
- Merge commit: `ec920d3f7a6b9fc1ade4f69e727476c5fe47684d`
- GitHub CI: passed, including TypeScript build, browser ES-module validation, unit tests and Cloudflare deployment dry run.
- Merged to `main`.
- Production deployment was not triggered by this PR.
