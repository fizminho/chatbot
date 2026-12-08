# Evidence provenance implementation follow-up

Date: 2026-12-08  
Related audit: `anti-slop/audit-001-2026-12-08.md`

## Correction to the audit

The original audit stated that no `DESIGN.md` was found. That statement was incorrect. The repository contains `DESIGN.md`, which establishes the Sembang direction as a private portfolio-management workspace with a calm portfolio-journal visual language, ENERGY 1, RHYTHM 2 and MOTION 1.

The implementation therefore follows the existing direction:
- Keep the established deep-navy and muted-teal analyst workspace.
- Use concise, text-labelled provenance states. Do not rely on colour alone.
- Preserve the mobile-first vertical reading order and existing evidence panel.
- Add no new visual assets or animation.

## Implementation status

Approved findings 001, 002 and 003 are being addressed on branch `feat/evidence-provenance`.

Completed in this branch so far:
- Added a typed provenance model to evidence dimensions.
- Added explicit states for available, stale, missing, estimated, partial, fetch_failed, fallback and not_supported.
- Kept missing evidence distinct from adverse market evidence.
- Added deterministic tests for the provenance-state mapping.
- Updated the holding evidence panel to show a state label, source and observation date for each dimension.
- Made stale data a visible state without treating it as a bearish market signal.

## Known integration boundary

The current report composer exposes position-level source, observation date and freshness. It does not currently expose a per-position fetch-attempt outcome. Therefore, an unavailable source is correctly labelled `missing`, not guessed to be `fetch_failed`. The assessment model supports an explicit fetch-failure state when the acquisition layer supplies that outcome, and the UI supports the label. A follow-up change to the data-acquisition path is required before the live report can reliably distinguish a failed request from a request skipped because of the Worker request budget.

Manual prices are labelled as partial evidence, not estimated prices. The application does not currently identify a measured input as estimated, so that state is supported by the model but is not assigned to existing manual prices.

## Delivery status

This is a follow-up implementation note, not a claim that the feature has passed CI or been deployed. The branch still requires the GitHub workflow checks and a review of the resulting PR diff.
