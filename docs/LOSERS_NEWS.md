# Daily Losers news evidence overlay

This module reuses the existing free Google News and Bing News RSS discovery code. It does not use an LLM and cannot create or promote a candidate.

## Budget

- Only `gap_event`, `capitulation` and `drift_selloff` candidates are checked.
- Provider shortlist order is preserved. At most ten names per market are checked per invocation.
- Each ticker is limited to Google + Bing RSS (at most two provider calls); Yahoo RSS fallback is disabled for this high-volume path. This caps the news discovery work at 40 feed requests for a combined US + Bursa run.
- Results are cached in the existing KV namespace: 15 minutes when articles exist, 5 minutes when no recent articles exist, and 2 minutes after retrieval failure.

## Evidence rules

- Only dated articles marked fresh or recent can affect the material-news and earnings flags. Stale/undated headlines may remain visible as context but do not change the deterministic verdict.
- Capital raising/dilution, debt/liquidity and regulatory/legal headlines are treated as material risk categories even when the headline wording is neutral.
- An unavailable feed is `unavailable`, never `no_recent_articles`; material-negative status remains unknown.
- A gap event with residual z-score ≤ -2 and no recent coverage is labelled `unexplainedGap` and requires at least five sessions of waiting. Earnings-related gap events also require five sessions; other gap events require three.
- Market-wide declines skip this news path unless a later user-opened detail flow explicitly requests it.

## Limitations

RSS is discovery, not primary-source verification. Headline keyword classification can be wrong. Before the verdict integration, callers must pass the material-negative, earnings and unexplained-gap fields into the deterministic plan as evidence, not as a replacement for technical or liquidity gates.
