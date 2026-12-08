# UI-12 — Anti-slop workspace redesign

**Status:** UI-12A through UI-12E implemented on branch `ui12-anti-slop-workspace`. Automated validation and manual device QA are pending.

## Product intent

Make Sembang feel like a focused portfolio intelligence workspace. The interface should help a user answer, in order:

1. What is the state of my portfolio?
2. What needs attention, and why?
3. Where can I inspect the evidence?
4. What safe record-keeping action can I take?

The UI is not a marketing page and should not imitate a generic AI dashboard.

## Design rules

- **Information before decoration.** No glass effects, ornamental gradients, animated counters, decorative charts, fake live indicators or empty KPI cards.
- **One clear hierarchy.** The most important decision or warning appears before secondary context. Avoid repeating the same value in multiple cards.
- **Numbers need context.** Preserve currency, source, observation date, completeness and freshness. An indicative FX estimate must remain visually secondary to native-currency values.
- **No fake precision.** Do not invent missing values, interpolate chart history, or turn completeness/conviction scores into profit probabilities.
- **Color has meaning.** Reserve positive, negative and caution colours for semantic states. Neutral information stays neutral.
- **Touch first.** Design and verify at 320–430 CSS px, with clear hit targets, safe-area spacing and no horizontal page overflow.
- **Quiet navigation.** Five primary destinations only. Secondary tools live in a labelled More hub rather than being squeezed into the bottom bar.
- **Keep the engine authoritative.** The browser renders API values; it does not calculate portfolio accounting, risk, indicators, brackets or trade impact.
- **No new paid dependencies.** Keep the existing Cloudflare Worker, D1, KV and static-module architecture.
- **Accessible by default.** Semantic controls, visible focus, keyboard support, reduced-motion support and text equivalents for visual data.

## UI-12A — Shell and overview hierarchy

### Delivered in source

- Reduced primary navigation from seven destinations to five: Overview, Holdings, Analysis, Activity and More.
- Added a More hub for Performance, Daily Losers, Opportunities and Assistant. Existing deep links and view handlers remain in place.
- Mapped secondary destinations back to More in the navigation state, while position detail remains under Holdings.
- Put native USD and MYR summary cards before the optional combined-MYR estimate.
- Reduced the combined estimate to a compact, explicitly indicative FX row.
- Added a small overview action row for holdings, activity and stock research.
- Put the position watchlist before allocation so review items are encountered first.
- Tightened the visual tokens and removed the large gradient treatment from the FX summary.
- Kept all portfolio calculations, API contracts, mutations and persistence unchanged.

### Acceptance checks

- Five primary destinations fit the mobile bottom navigation.
- Performance, Daily Losers, Opportunities and Assistant remain reachable in one tap from More.
- Native-currency values are the first financial summary; combined FX remains secondary and indicative.
- Existing view IDs, API behaviour, safe mutation flows and report fields remain unchanged.
- 320–430px layout has no horizontal overflow; controls remain usable with iOS safe areas.
- TypeScript, JavaScript syntax, Vitest, Python reference tests and Wrangler dry-run pass.

## UI-12B — Overview and holdings

### Delivered in source
- Refined the holdings search and filter controls into a clear two-row control group.
- Kept search, currency, status, sort and reset controls at touch-friendly heights, with a full-width mobile layout.
- Tightened holding-card spacing while preserving ticker, name, native currency, quantity, market value, P/L, source/date, decision context, stop/TP levels and safe action buttons.
- Kept filtering and sorting presentation-only; no portfolio values or server calculations changed.
- Added regression coverage for the holdings controls and the financial context retained in each card.

### Validation
- UI-12A's first CI run exposed one stale asset-version assertion. The assertion has been updated to the current app asset URL.
- UI-12B automated validation is pending a fresh GitHub Actions run.
- iPhone Safari visual QA remains pending.

## UI-12C — Position detail

### Delivered in source
- Reordered the position screen so the deterministic decision, invalidation context and current risk/target levels appear before the daily price chart.
- Kept the chart, range controls, selected-candle details and overlay legend together as one coherent evidence section.
- Clarified decision facts and risk levels with restrained panel separation and tabular number alignment.
- Preserved the structured research record, evidence improvement plan, AI review, news, exit-plan calculations and broker-order disclaimers.
- No decision logic, price calculations, accounting, trade actions or API contracts changed.

### Validation
- Added regression checks for decision → levels → chart order and the retained safety caveats.
- Automated validation and iPhone Safari visual QA are still pending.

## UI-12D — Analysis and research

### Delivered in source
- Reorganised Analysis into three explicit tasks: existing portfolio risk and exposure, data quality, and market research.
- Kept risk and concentration calculations together, with coverage limitations and stop-risk caveats beside the results.
- Moved source, freshness and completeness into a separately labelled evidence-quality section.
- Added direct routes to Daily Losers and Opportunities with distinct explanations: loser ranking is discovery only; Opportunities is a separate hypothetical technical and portfolio-fit assessment.
- Clarified the Opportunities page description and Daily Losers page description without changing their analysis or provider logic.
- No calculations, API contracts, cash semantics, data models, or trade behaviour changed.

### Validation
- Added regression checks for section order, task labels, discovery-versus-verdict wording and responsive presentation.
- Fresh GitHub Actions and manual iPhone Safari QA remain pending.

## UI-12E — Activity, performance and assistant

### Delivered in source
- Put the unified activity ledger first, followed by the native-currency cash ledger and then backup/import/restore tools.
- Added section-level explanations while preserving trade and cash source records, type/currency/search filters, pagination, and existing safety text around import and full restore.
- Placed per-currency performance and incomplete-snapshot guidance beside the chart controls; retained separate USD/MYR histories and existing TWR/XIRR calculations and minimum-observation rules.
- Grouped existing assistant quick prompts into Portfolio review, Setup & position planning, and Reports. Prompt content and chat API/session behaviour remain unchanged.
- Kept Assistant explicitly optional and read-only, with a more usable mobile composer and touch-sized controls.
- No accounting, performance calculation, API, persistence, or trade behaviour changed.

### Validation
- Added regression checks for Activity section order and retained ledger controls, performance methodology placement, and grouped Assistant prompts.
- Fresh GitHub Actions and manual iPhone Safari QA remain pending.

## Remaining redesign phases

### UI-12B — Overview and holdings
- Rework summary, attention queue, currency cards and allocation into a single visual language.
- Improve holdings scanning, search/filter hierarchy and the mobile position-card density.
- Keep exact values and source/freshness context visible without opening every card.

### UI-12C — Position detail
- Make the decision, current levels and invalidation context the first screen.
- Keep the chart readable and the level legend understandable on a phone.
- Consolidate duplicate explanatory text without hiding evidence or caveats.

### UI-12D — Analysis and research
- Separate portfolio risk, data quality and market research into clearly named tasks.
- Make the Daily Losers and Opportunities distinction explicit: discovery is not a verdict.
- Keep shared basket planning, FX limitations and sample-size warnings visible at the point of use.

### UI-12E — Activity, performance and assistant
- Delivered: ledger-first review, nearby performance methodology and grouped optional Assistant prompts.

### UI-12F — Final QA
- Run all automated checks in GitHub Actions.
- Check iPhone Safari at 320, 375, 390 and 430 CSS px, plus desktop.
- Verify keyboard, focus, reduced motion, loading, empty, stale, partial and error states.
- Confirm production deployment separately; CI dry-run is not production verification.
- Do not mutate live holdings, trades, cash or restore data during visual QA.
