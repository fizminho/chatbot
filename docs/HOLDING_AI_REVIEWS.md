# Per-holding AI reviews and saved news

Each positive-quantity equity or ETF holding can have its own AI review. Money-market funds are excluded because they use manual NAV valuation rather than equity technical indicators.

## User flow

1. Open Holdings and tap **AI review**, or open a position and choose **Analyse with AI**.
2. Sembang refreshes the holding's news discovery results, then asks the configured Gemini model to write a standalone review of that holding.
3. The review and the exact retrieved news snapshot are saved as a new D1 record.
4. Reopen Position detail to view the latest result and up to 12 previous runs. **Reload saved** reads D1 without calling Gemini. **Refresh AI analysis** creates a new saved run.
5. The Overview and Position news panels also offer manual refresh. `refresh=1` bypasses the short-lived per-ticker KV article cache. The shared Google provider cooldown still applies; when a provider fails, the last-good snapshot may be shown with its cached/partial status.

## Storage

Migration: `0005_holding_ai_analyses.sql`

The `holding_ai_analyses` table is intentionally separate from `chat_messages`. Each row stores:
- holding ticker and creation time;
- model label and deterministic report timestamp;
- news retrieval timestamp and a JSON snapshot containing coverage, original articles, publishers, dates, source URLs and limitations;
- the deterministic news decision snapshot;
- the AI-generated analysis text and authenticated Access subject.

Each run is append-only. A refresh creates a new record rather than overwriting the previous analysis.

## API

- `GET /api/positions/:ticker/analyses`: returns up to 12 saved runs for an existing holding.
- `POST /api/positions/:ticker/analyse`: refreshes news, generates a one-holding AI review and persists the result.

Both routes require Cloudflare Access. The POST route also requires a same-origin request, D1, the configured Gemini API key and the existing request rate limit.

## Guardrails

- The review receives only the selected holding in its report context.
- The deterministic decision overlay and calculated SL, TP1, TP2 and trailing stop remain authoritative.
- Headlines are discovery evidence, not verified primary-source facts. Source links and coverage limitations remain visible beside the saved AI brief.
- AI output is commentary only. It cannot update portfolio quantities, cash, brackets or place trades.
- The configured Gemini free-model allowlist and API key are reused; no additional paid news or AI provider is introduced.
- The D1 migration is applied through the repository's existing deployment workflow after merge. No production migration or deployment is performed by this PR.
