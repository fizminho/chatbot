import { useEffect, useState } from "react";
import type { DecisionOutcomesEvaluationResponse, PortfolioHistoryResponse } from "../api/contracts";
import { loadDecisionOutcomes, loadPortfolioHistory } from "../api/performance";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";

type LoadState<T> = { status: "loading" | "ready" | "error"; data?: T; error?: string };
const fmt = (value: number | null | undefined, currency: string) => value === null || value === undefined || !Number.isFinite(value)
  ? "Unavailable" : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
const pct = (value: number | null | undefined) => value === null || value === undefined || !Number.isFinite(value) ? "N/A" : (value >= 0 ? "+" : "") + value.toFixed(2) + "%";
function HistoryPanel({ currency, state }: { currency: "MYR" | "USD"; state: LoadState<PortfolioHistoryResponse> }) {
  const summary = state.data?.summary, points = state.data?.points ?? [];
  return <Card>
    <div className="ledger-heading"><div><h3>{currency} portfolio history</h3><p className="muted">Up to 180 daily snapshots.</p></div><StatusBadge tone={state.status === "ready" ? "positive" : state.status === "error" ? "negative" : "neutral"}>{state.status}</StatusBadge></div>
    {state.status === "loading" ? <p className="workspace-feedback">Loading {currency} history…</p> : null}
    {state.status === "error" ? <p className="workspace-error" role="alert">{state.error}</p> : null}
    {state.status === "ready" && !points.length ? <EmptyState title="No snapshots yet" description="Portfolio history appears after daily snapshots have been recorded." /> : null}
    {summary ? <div className="ledger-metrics compact">
      <MetricCard label="Latest value" value={fmt(summary.latestValue, currency)} detail={summary.latestDate} />
      <MetricCard label="Change excluding flows" value={fmt(summary.changeExcludingExternalFlows, currency)} detail="Absolute currency change, not a return percentage" />
      <MetricCard label="Time-weighted return" value={pct(state.data?.performance.twr?.annualizedReturnPct ?? state.data?.performance.twr?.totalReturnPct)} detail={(state.data?.performance.twr?.status ?? "Unavailable") + (state.data?.performance.twr?.annualizedReturnPct === null ? " · total return shown" : " · annualised")} />
      <MetricCard label="XIRR" value={pct(state.data?.performance.xirr?.annualizedReturnPct)} detail={(state.data?.performance.xirr?.status ?? "Unavailable") + " · annualised"} />
    </div> : null}
    {points.length ? <div className="ledger-table-wrap"><table className="ledger-table"><thead><tr><th>Date</th><th>Total value</th><th>Invested</th><th>Cash</th><th>External flow</th><th>Completeness</th></tr></thead><tbody>{points.slice(-12).reverse().map(point => <tr key={point.snapshotDate}><td>{point.snapshotDate}</td><td>{fmt(point.totalValue, currency)}</td><td>{fmt(point.investedValue, currency)}</td><td>{fmt(point.cashBalance, currency)}</td><td>{fmt(point.netExternalFlow, currency)}</td><td>{point.completeness.replace("_", " ")}</td></tr>)}</tbody></table></div> : null}
    <p className="ledger-hint">Returns are shown only when the Worker has enough valid snapshots and cash-flow data. Missing values are not treated as zero.</p>
  </Card>;
}
export function PerformanceWorkspace() {
  const [myr, setMyr] = useState<LoadState<PortfolioHistoryResponse>>({ status: "loading" });
  const [usd, setUsd] = useState<LoadState<PortfolioHistoryResponse>>({ status: "loading" });
  const [decisions, setDecisions] = useState<LoadState<DecisionOutcomesEvaluationResponse>>({ status: "loading" });
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setMyr({ status: "loading" }); setUsd({ status: "loading" }); setDecisions({ status: "loading" });
    loadPortfolioHistory("MYR", controller.signal).then(data => setMyr({ status: "ready", data })).catch(error => { if (!controller.signal.aborted) setMyr({ status: "error", error: error instanceof Error ? error.message : "MYR history unavailable." }); });
    loadPortfolioHistory("USD", controller.signal).then(data => setUsd({ status: "ready", data })).catch(error => { if (!controller.signal.aborted) setUsd({ status: "error", error: error instanceof Error ? error.message : "USD history unavailable." }); });
    loadDecisionOutcomes(controller.signal).then(data => setDecisions({ status: "ready", data })).catch(error => { if (!controller.signal.aborted) setDecisions({ status: "error", error: error instanceof Error ? error.message : "Decision outcomes unavailable." }); });
    return () => controller.abort();
  }, [refresh]);
  const rows = decisions.data?.byPolicyVersion ?? [];
  const sampleMinimum = decisions.data?.performance.minimumSample ?? 30;
  return <section className="ledger-workspace">
    <SectionHeading eyebrow="08 / Measurement" title="Performance" description="Portfolio returns and descriptive decision-journal outcomes. These are measurements, not proof of predictive edge." action={<Button variant="secondary" onClick={() => setRefresh(value => value + 1)}>Refresh</Button>} />
    <HistoryPanel currency="MYR" state={myr} />
    <HistoryPanel currency="USD" state={usd} />
    <Card>
      <div className="ledger-heading"><div><h3>Decision outcome observations</h3><p className="muted">V1 and V2 journal comparison by forward trading-session horizon.</p></div><StatusBadge tone={decisions.status === "ready" ? "info" : decisions.status === "error" ? "negative" : "neutral"}>{decisions.status}</StatusBadge></div>
      {decisions.status === "loading" ? <p className="workspace-feedback">Loading decision outcomes…</p> : null}
      {decisions.status === "error" ? <p className="workspace-error" role="alert">{decisions.error}</p> : null}
      {decisions.data ? <>
        <p className="ledger-hint">{decisions.data.note}</p>
        <div className="ledger-table-wrap"><table className="ledger-table"><thead><tr><th>Policy</th><th>Horizon</th><th>Sample</th><th>Avg forward return</th><th>MAE</th><th>MFE</th><th>Stop hit</th></tr></thead><tbody>{rows.map(row => {
          const ready = row.sampleCount >= sampleMinimum;
          return <tr key={row.policyVersion + row.horizonDays}><td>{row.policyVersion}</td><td>{row.horizonDays} sessions</td><td>{row.sampleCount}{ready ? "" : " / " + sampleMinimum}</td><td>{ready ? pct(row.avgForwardReturnPct) : "Withheld"}</td><td>{ready ? pct(row.avgMaePct) : "Withheld"}</td><td>{ready ? pct(row.avgMfePct) : "Withheld"}</td><td>{ready ? pct(row.stopHitRatePct) : "Withheld"}</td></tr>;
        })}</tbody></table></div>
        <div className="ledger-summary"><div><span>Paired V1/V2 decisions</span><strong>{decisions.data.pairedDecisions.pairedCount}</strong></div><div><span>Changed action count</span><strong>{decisions.data.pairedDecisions.changedActionCount}</strong></div><div><span>Measurement only</span><strong>{decisions.data.measurementOnly ? "Yes" : "No"}</strong></div></div>
        <p className="ledger-hint">All outcome percentages are withheld below {sampleMinimum} resolved observations. The Worker remains the source of calculations; this screen does not recalculate or alter decisions.</p>
      </> : null}
    </Card>
  </section>;
}
