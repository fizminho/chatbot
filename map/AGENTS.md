# Sembang system map

This folder is the navigable change map for the Sembang repository. It describes the code that exists; source files remain authoritative.

## Routes
- Understand a domain noun: start at [objects/CONTEXT.md](objects/CONTEXT.md), then open the relevant cluster index.
- Trace a real workflow: start at [processes/CONTEXT.md](processes/CONTEXT.md).
- Estimate change blast radius: use [effects/CONTEXT.md](effects/CONTEXT.md), then verify each linked source.
- Check node vocabulary: [_meta/schema.md](_meta/schema.md).
- Create or update a card: copy [_templates/object.md](_templates/object.md) or [_templates/process.md](_templates/process.md).
- Validate links and regenerate indexes: run `python -I map/_tools/links.py` and `python -I map/_tools/index.py` from the repository root.

## Guardrails
- Treat source code, migrations, workflows and runtime configuration as the source of truth.
- Universes: `live`, `leftover`, `ghost`. Do not implement against leftover or ghost paths unless explicitly in scope.
- This map does not authorize behaviour, trading-policy, schema or infrastructure changes.
- Keep one home per fact. Add links rather than copying specifications.
- Verified cards state the audited commit and cite source paths with line anchors.
