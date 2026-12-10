# Workstream B: Hono Worker routing foundation

## Scope

This slice introduces Hono at the Cloudflare Worker HTTP boundary. It does not replace or rewrite the existing domain route dispatchers yet. Hono owns the health, API catch-all and static-asset fallback; the existing domain dispatcher continues to select every API endpoint and invoke the same handler functions.

This staged boundary migration is intentional: it lets the Worker adopt Hono without changing endpoint contracts or mixing route-framework work with portfolio logic.

## Compatibility guarantees

- Existing `/health` payload, version metadata and JSON response headers are retained.
- All existing `/api/*` requests are passed as the original `Request` to `dispatchApiRoute`.
- Existing domain route dispatchers, endpoint handlers, authentication checks, same-origin checks and rate limits remain unchanged.
- Unknown API paths remain JSON `404 { "error": "not_found" }`.
- Non-API GET/HEAD requests continue to use the Cloudflare `ASSETS` binding and `secureAsset`.
- Other non-API methods remain JSON `405 { "error": "method_not_allowed" }`.
- Unexpected handler exceptions continue to escape to the Worker platform error boundary.
- Scheduled event handling is unchanged.

## Deliberately not included

No endpoint path/method changes, response-envelope changes, CORS/auth middleware changes, D1/KV changes, migrations, financial calculations, AI behaviour, cron changes or production asset changes.

## Next migration slice

Move one domain route group at a time from the existing manual dispatcher to explicit Hono routes. Preserve the current endpoint functions and add request/response parity tests before removing each legacy dispatch branch. Do not add global authentication or CORS middleware without first proving that it exactly preserves the route-specific current behaviour.
