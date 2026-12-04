# Daily Losers basket planner

The basket planner is a deterministic, read-only greedy allocator. It accepts only `candidate_stabilising` rows, sorts by a research priority score (not probability), and returns allocations plus explicit exclusion reasons.

## Constraints

- Default maximum three names, 25% of basket budget per name, 25% combined portfolio weight per name, 0.5% combined NAV stop risk per idea, and 5% aggregate stop exposure.
- Quantity is bounded by the remaining basket budget, remaining combined buying power, native-currency wallet cash, per-name weight room, per-idea risk and aggregate stop-risk room, then rounded down to the supplied instrument lot size.
- At most one selected name per supplied sector/correlation cluster.
- USD amounts are converted to MYR only with a valid fresh `MYR=X` rate. Missing or stale FX withholds the entire combined basket; no native-sleeve substitute is presented.
- Native USD and MYR wallets remain separate and are independently debited in the illustrative cash-after values.

## Limitations

The caller must supply a fresh combined NAV, stop exposure, instrument lot sizes, cluster mapping and candidate confidence factor from deterministic sources. This module does not discover sectors, infer correlations, fetch FX, create orders or mutate portfolio state. All initial limits are research defaults, not investment recommendations.
