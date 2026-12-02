# News Reliability and Decision Confidence

## Purpose
Improve the news-aware portfolio explanation without allowing external headlines or AI output to override deterministic portfolio risk controls.

## News discovery
- Google News RSS is the primary free, keyless discovery provider.
- Bing News RSS is always queried alongside Google and the results are merged.
- Yahoo Finance RSS is a third, fallback provider, queried only when Google and Bing together yield no articles.
- Every feed request sends browser-style headers (User-Agent, Accept-Language) and is retried once after HTTP 429/5xx or a network timeout. This addresses the recurring HTTP 503 responses.
- If all providers still fail, the last successful headlines for that ticker (up to 24 hours old) are served and flagged as cached.
- All feeds use the same bounded RSS parser, HTTPS-only article links, 14-day publication window, deduplication and response-size limit.
- Provider failures are recorded per ticker with a bounded diagnostic (provider and HTTP/network reason).
- Provider failures are not cached. Successful results are cached for 15 minutes and successful empty results for 5 minutes.
- Successful empty feeds are classified as no recent articles, not provider failures.
- Headlines remain unverified discovery evidence. Open the publisher's original source before acting.

## Technical level confidence
Every news-aware position carries:
- `verified`: standard technical mode and a valid stop.
- `provisional`: limited-history or lower-confidence technical mode. The available bar count is included.
- `unavailable`: insufficient bracket data or no valid stop.

A provisional level is never upgraded by positive news. Existing stop, freshness and IPO/limited-history gates remain authoritative.

## Concentration
- Native currency calculations remain unchanged.
- When both USD and MYR valuations are complete and a fresh Yahoo USD/MYR daily rate is available, the overlay calculates a combined MYR position weight for concentration review.
- The FX quote date and rate are included with the combined concentration result.
- If FX or either currency valuation is unavailable, the overlay falls back to the position's existing native-currency sleeve weight and explicitly labels it as such. It does not present a sleeve percentage as whole-portfolio concentration.
- The optional combined MYR denominator is used only for concentration comparison. Cash, exposure, P/L and risk remain separately reported by currency.

## Gemini diagnostics
The deterministic report and news assessment remain available when Gemini fails. The fallback now includes provider HTTP status and a bounded, sanitized provider message when available. No API response body, credential or secret is exposed.

## Safety
- No broker connection or order execution.
- No automated buy/sell decision from headline sentiment.
- No changes to computed SL, TP1, TP2, trailing stops or exit quantities.
- 18003765.FD remains non-sellable and excluded from equity-style exit advice.
