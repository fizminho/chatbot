# Workstream B: frontend design system

The React/Vite preview now includes the first shared design-system layer. It is presentation-only and is not connected to the production Worker.

## Design principles

- Mobile-first layouts, including a 320px minimum viewport.
- Dense financial information should remain scannable: clear labels, tabular numeric values and consistent spacing.
- Semantic status colours always pair with text labels. Colour is never the only signal.
- Touch controls have comfortable minimum heights, visible keyboard focus and reduced-motion support.
- Empty, unavailable and unassessed states remain distinct. Missing financial values are not replaced with zero.
- Keep the interface quiet and analyst-oriented. Avoid decorative charts, gradients and attention-grabbing colour where they do not carry information.

## Tokens

Defined in `frontend/src/styles.css`:

- Semantic colours: canvas, surface, raised surface, text, muted text, accent, positive, caution, negative, info and borders.
- Spacing scale: 4px through 32px.
- Radius tokens for controls, cards and larger panels.
- Shared card elevation.

Legacy shell aliases remain temporarily to avoid a broad unrelated stylesheet rewrite.

## Components

Defined in `frontend/src/components/ui.tsx`, styled in `components.css`:

| Component | Purpose |
|---|---|
| `Button` | Primary, secondary, quiet and destructive action hierarchy; small and medium sizes. |
| `Card` | Shared bordered surface with compact or comfortable padding. |
| `StatusBadge` | Neutral, positive, caution, negative and informational states. |
| `MetricCard` | Label, tabular value and optional detail for portfolio metrics. |
| `SectionHeading` | Consistent section title, optional eyebrow, description and action slot. |
| `EmptyState` | Accessible no-data presentation with optional next action. |

## Responsive and accessibility behaviour

- Main shell navigation collapses into a compact horizontal row below 760px.
- Metric cards stack below 480px.
- Sample controls remain touch-friendly.
- `:focus-visible` is defined globally.
- Reduced-motion preferences disable component transitions and non-essential scrolling animation.
- Badge tones retain explicit labels, for example “Review” or “Unavailable”.

## Preview boundary

The component gallery uses em-dash placeholders, not fabricated portfolio figures. It performs no API calls and exposes no live portfolio actions. The Worker continues to serve `public/`; the Vite preview builds into `dist/frontend/`.

## Next

Use these primitives when migrating Dashboard/Portfolio first. Add new components only when a real screen requires them. Capture any additional endpoint fields and error cases in the relevant screen's contract tests before wiring the screen to live data.
