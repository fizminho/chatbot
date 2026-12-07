# Sembang design direction

## Reading

Reading this as: a private portfolio-management application for an individual investor, in a calm portfolio-journal visual language, with ENERGY 1, RHYTHM 2, MOTION 1.

## Product character

Sembang is a personal portfolio workspace. It should feel composed, legible and trustworthy during routine portfolio reviews. The interface should help the user answer, in order:

1. What is the current state of my portfolio?
2. Which holding or risk deserves attention?
3. What evidence supports that assessment?
4. What action can I review, without implying an order has been placed?

Use plain, specific language. Avoid promotional claims, decorative AI language and invented activity or performance data.

## Visual direction

- Keep the established deep navy and muted teal identity for continuity with the existing product.
- Use dark surfaces because this is an established analyst workspace and the existing product identity already uses them. Do not add a gratuitous light/dark toggle as part of this overhaul.
- Use teal sparingly for primary actions, selected navigation and meaningful positive/active states.
- Reserve red and amber for actual negative and caution states. Never communicate status by colour alone.
- Prefer solid, quiet surfaces and restrained borders. Avoid page-wide glow, decorative gradients, glass layers, decorative status dots and excessive shadows.
- Use the existing system font stack unless a measured reason supports changing it. Use tabular numerals for prices, quantities, returns and other financial values.
- Use a restrained radius scale: tighter for controls and data rows, slightly larger for major content surfaces. Avoid making every element a pill.

## Layout and hierarchy

- Mobile is the primary layout, not a compressed desktop layout.
- Keep the existing destinations and feature access intact. Do not rename, remove or invent navigation destinations in this redesign.
- On phones, keep the current primary destinations reachable through the existing bottom navigation. Reserve safe-area space so it never covers the last content or form controls.
- On wider screens, retain the side navigation and use the additional width for readable two-column compositions, not denser decoration.
- Let content determine the layout. Prefer a clear vertical reading order on phones, compact decision summaries, and expandable detail for technical evidence.
- Portfolio state and decisions take priority over secondary diagnostics. Deep analysis remains available inside a holding.
- Use spacing to separate major decisions from their supporting evidence. RHYTHM 2 means modest variation, not a repeated card grid.
- Keep financial tables readable. On narrow screens, reflow rows into labelled data groups or use a clearly bounded horizontal scroll region only when the columns genuinely require it.

## Interaction

- MOTION 1: no choreographed entrance, parallax, looping animation or animation-dependent interaction. Use brief state transitions only where they clarify feedback, and honour reduced-motion preferences.
- All controls must have visible hover, active, focus and disabled states.
- All interactive targets must be at least 44px in their touch area, with enough separation for thumb use.
- Use native controls where practical. Every input needs a visible associated label.
- Every data surface must explain loading, empty and error states, including the next useful action.
- Preserve keyboard navigation, visible focus, zoom and screen-reader semantics.

## Data integrity and product boundaries

- Do not change backend calculations, API contracts, portfolio accounting, cash settlement, FX treatment, market-data logic, fees, lot sizing, risk rules or AI-provider behaviour as part of a visual overhaul.
- Do not fabricate holdings, balances, performance, market data, activity, testimonials or status.
- Preserve the distinction between indicative combined MYR buying power and separately recorded USD/MYR wallets.
- Keep analysis read-only unless the existing explicit transaction workflow is used. Never imply that a trade or broker order has been placed.
- Preserve existing empty, loading, error, stale-data and incomplete-data distinctions.

## Purpose notes

- Navy surfaces preserve the established product identity and keep chart/data contrast consistent.
- Teal marks the primary action and selected state, so it remains an accent rather than wallpaper.
- Tabular numerals make financial values easier to compare vertically.
- Bottom navigation keeps the existing primary destinations within thumb reach.
- Progressive disclosure keeps routine portfolio review readable without removing detailed evidence.
