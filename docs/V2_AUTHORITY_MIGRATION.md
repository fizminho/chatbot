# V2 authority migration

This branch will remove shadow-only behaviour and make V2 the authoritative
calculation path while retaining V1 implementation fields for rollback and
comparison.

## Scope

- Decision Engine V2 is the user-facing decision policy.
- Daily Losers V2 is authoritative.
- V2 structural brackets and trailing levels replace V1 levels in live reports.
- Accounting V2 and portfolio-risk V2 become primary report diagnostics.
- AI structured output validation and AI news classification are enabled.
- Missing, stale, incomplete, or unknown evidence fails closed.
- No trade execution or broker integration is introduced.

Implementation will proceed in small tested commits.
