# Daily Losers news evidence overlay

> **Standardisation note:** Shadow-mode rollout flags have been removed. Decision Engine v2, Accounting V2 and the Daily Losers v2 research label are now authoritative (Daily Losers is switched by `LOSERS_PIPELINE_V2=on|off`). Where this historical design note says "shadow", read it as the reference or comparison output described in `docs/ARCHITECTURE_DECISIONS.md`.


This module reuses the existing free Google News and Bing News RSS discovery code. It does not use an LLM and cannot create or promote a candidate.

## Budget

- Only `gap_event`, `capitulation` and `drift_selloff` candidates are checked.
- Provider shortlist order is preserved. At most ten names per market are checked per invocation.
- Each ticker is limited to one provider call. Google is preferred; after a Google failure the Worker stores a short cooldown and uses Bing for subsequent tickers. Yahoo RSS fallback is disabled. This caps discovery at 20 feed requests for a combined US + Bursa run.
- Results are cached in the existing KV namespace: 15 minutes when articles exist, 5 minutes when no recent articles exist, and 2 minutes after retrieval failure.

## Evidence rules

- Only dated articles marked fresh or recent can affect the material-news and earnings flags. Stale/undated headlines may remain visible as context but do not change the deterministic verdict.
- Capital raising/dilution, debt/liquidity and regulatory/legal headlines are treated as material risk categories even when the headline wording is neutral.
- An unavailable feed is `unavailable`, never `no_recent_articles`; material-negative status remains unknown.
- A gap event with residual z-score ≤ -2 and no recent coverage is labelled `unexplainedGap` and requires at least five sessions of waiting. Earnings-related gap events also require five sessions; other gap events require three.
- Market-wide declines skip this news path unless a later user-opened detail flow explicitly requests it.

## Limitations

RSS is discovery, not primary-source verification. Headline keyword classification can be wrong. The shadow endpoint passes material-negative, earnings and unexplained-gap fields into the deterministic plan as evidence, not as a replacement for technical or liquidity gates. Missing or unqueried news remains unknown and cannot create a candidate.
