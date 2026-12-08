# System map schema

Closed node types for this repository map.

## Object cards
Required frontmatter:
- `type: object`
- `status: stub | verified | stale`
- `universe: live | leftover | ghost`
- `audited_at: YYYY-MM-DD` when verified
- `audited_commit: full Git SHA` when verified
- `area: kebab-case cluster`

Required sections: Why this shape; Shape; Connected to; If you change this (Hits / Does not hit); Surfaces; See.

## Process cards
Required frontmatter:
- `type: process`
- `status: stub | verified | stale`
- `universe: live | leftover | ghost`
- `audited_at:` and `audited_commit:` when verified
- `consumes:` and `produces:` relative links to object cards

Required sections: Input; Movement; Output; numbered steps; Hits / Does not hit; Check.

## Rules
- `verified` requires an audit date, full commit SHA and direct source citations.
- Relative links resolve from the file containing the link.
- Object cards describe nouns; process cards describe movements. Do not put proposed features in either as live.
- External consumers are named on the affected card because they cannot be found by walking the repository alone.
