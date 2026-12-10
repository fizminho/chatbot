import { useEffect, useState } from "react";
import { HoldingsWorkspace } from "./HoldingsWorkspace";
import type { DashboardResponse } from "../api/contracts";
import { loadDashboard } from "../api/dashboard";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";\nimport "./overview-parity.css";

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: DashboardResponse };

const money = (value: number | null | undefined, currency: string) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "Unavailable"
    : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

const signedMoney = (value: number | null, currency: string) => {
  if (value === null || !Number.isFinite(value)) return "Unavailable";
  const formatted = money(Math.abs(value), currency);
  return value > 0 ? "+" + formatted : value < 0 ? "-" + formatted : formatted;
};

const percent = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value) ? "Unavailable" : value.toFixed(2) + "%";

export function Dashboard({ onOpenPosition }: { onOpenPosition: (ticker: string) => void }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    loadDashboard(controller.signal)
      .then(data => setState({ status: "ready", data }))
      .catch(error => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "The dashboard could not be loaded.",
        });
      });
    return () => controller.abort();
  }, [refreshKey]);

  if (state.status === "loading") {
    return <main className="dashboard-main"><Card><p className="dashboard-feedback" role="status">Loading portfolio dashboard…</p></Card></main>;
  }

  if (state.status === "error") {
    return (
      <main className="dashboard-main">
        <Card>
          <EmptyState
            title="Dashboard unavailable"
            description={state.message}
            action={<Button onClick={() => setRefreshKey(value => value + 1)}>Retry</Button>}
          />
          <p className="dashboard-hint">This preview calls the dashboard API on its own origin. It does not redirect to or read data from the production site.</p>
        </Card>
      </main>
    );
  }

  const { report, generatedAt, fx } = state.data;
  const combined = report.combinedPortfolio;
  const combinedReady = combined.valuationComplete && combined.totalValueMyr !== null;
  const pnl = report.combinedPerformance?.unrealizedPnlMyr ?? null;
  const currencies = report.currencies;
  const freshnessTone = report.freshness.status === "fresh" ? "positive" : report.freshness.status === "stale" ? "caution" : "neutral";

  return (
    <main className="dashboard-main">
      <div className="dashboard-heading">
        <div>
          <p className="eyebrow">PRIVATE PORTFOLIO ADVISOR</p>
          <h1>Portfolio overview</h1>
          <p className="muted">A consolidated view of holdings, cash and portfolio freshness.</p>
        </div>
        <div className="dashboard-heading-actions">
          <StatusBadge tone={freshnessTone}>{report.freshness.status.toUpperCase()}</StatusBadge>
          <Button variant="secondary" size="small" onClick={() => setRefreshKey(value => value + 1)}>Refresh</Button>
        </div>
      </div>

      <section id="overview" className="dashboard-section" aria-label="Combined portfolio summary">
        <SectionHeading eyebrow="01 / Combined portfolio" title="MYR overview" description="USD and MYR positions and cash are combined only when the report has a complete valuation and validated FX." />
        <div className="dashboard-metrics">
          <MetricCard label="Combined portfolio value" value={combinedReady ? money(combined.totalValueMyr, "MYR") : "Unavailable"} detail={combinedReady ? "Combined NAV in MYR" : "A holding price or required FX value is missing"} />
          <MetricCard label="Invested value" value={combinedReady ? money(combined.investedValueMyr, "MYR") : "Unavailable"} detail="Market value of holdings" />
          <MetricCard label="Combined cash" value={combinedReady ? money(combined.cashValueMyr, "MYR") : "Unavailable"} detail={combinedReady ? "Both native cash wallets converted for display" : "Withheld with incomplete valuation"} />
          <MetricCard label="Unrealised P/L" value={signedMoney(pnl, "MYR")} detail={percent(report.combinedPerformance?.unrealizedReturnPct)} tone={pnl === null ? "default" : pnl >= 0 ? "positive" : "negative"} />
        </div>
      </section>

      <section id="wallets" className="dashboard-section">
        <SectionHeading eyebrow="02 / Wallets" title="Native currency balances" description="Balances remain in their original currency. No wallet conversion or transfer is implied." />
        <div className="dashboard-wallets">
          {currencies.map(item => (
            <Card key={item.currency}>
              <div className="dashboard-wallet-heading"><h3>{item.currency}</h3><StatusBadge>{item.positionsWithoutPrices ? item.positionsWithoutPrices + " unpriced" : "Prices complete"}</StatusBadge></div>
              <dl className="dashboard-definition-list">
                <div><dt>Cash</dt><dd>{money(item.cash, item.currency)}</dd></div>
                <div><dt>Invested value</dt><dd>{money(item.investedValue, item.currency)}</dd></div>
                <div><dt>Total value</dt><dd>{money(item.totalValue, item.currency)}</dd></div>
                <div><dt>Unrealised P/L</dt><dd>{signedMoney(item.unrealizedPnl, item.currency)}</dd></div>
              </dl>
            </Card>
          ))}
        </div>
      </section>


      <section className="dashboard-section overview-attention">
        <SectionHeading eyebrow="03 / What needs attention" title="Position review queue" description="Worker-generated deterministic actions and active review triggers. This is a review queue, not an instruction to trade." />
        {report.actionQueue.length ? <div className="overview-attention-list">
          {report.actionQueue.map(item => {
            const position = report.positions.find(row => row.portfolio.ticker === item.ticker);
            const decision = position?.decisionV2;
            return <Card key={item.ticker}>
              <div className="overview-attention-row">
                <div><strong>{item.ticker}</strong><StatusBadge tone={item.action.includes("EXIT") || item.action.includes("REDUCE") || item.action.includes("TRIM") ? "caution" : "neutral"}>{item.action.replaceAll("_"," ")}</StatusBadge></div>
                <Button size="small" variant="secondary" onClick={() => onOpenPosition(item.ticker)}>Review position</Button>
              </div>
              <p>{item.reasons.join(" · ")}</p>
              {decision?.reviewTriggers?.length ? <ul className="overview-trigger-list">{decision.reviewTriggers.map((trigger,index)=><li key={index}>{trigger.condition}{trigger.level !== null ? " · level "+trigger.level : ""}</li>)}</ul> : null}
            </Card>;
          })}
        </div> : <Card><EmptyState title="No queued position reviews" description="The Worker has not returned any positions requiring an explicit action review." /></Card>}
        {report.freshness.staleTickers.length || report.freshness.undatedTickers.length || report.completeness.unpricedPositions
          ? <Card><div className="overview-data-flags"><strong>Data freshness and completeness</strong><span>{report.freshness.staleTickers.length} stale · {report.freshness.undatedTickers.length} undated · {report.completeness.unpricedPositions} unpriced</span></div>
            {[...new Set([...report.freshness.staleTickers,...report.freshness.undatedTickers,...report.completeness.positionsWithoutBrackets])].map(ticker=><button className="overview-flag-link" key={ticker} onClick={()=>onOpenPosition(ticker)}>{ticker} · review evidence</button>)}
          </Card> : null}
      </section>

      <section className="dashboard-section overview-allocation">
        <SectionHeading eyebrow="04 / Portfolio composition" title="Combined allocation" description="Weights are returned by the Worker on the combined MYR portfolio basis. The allocation is withheld when combined valuation is incomplete." />
        {combinedReady ? report.combinedConcentration.length ? <Card>
          {report.combinedConcentration.slice().sort((a,b)=>b.weightPct-a.weightPct).map(item=><div className="overview-allocation-row" key={item.ticker}>
            <div><strong>{item.ticker}</strong><span>{item.currency}</span><b>{item.weightPct.toFixed(2)}%</b></div>
            <div className="overview-allocation-track" role="img" aria-label={item.ticker+" allocation "+item.weightPct.toFixed(2)+" percent"}><span style={{width:Math.max(0,Math.min(100,item.weightPct))+"%"}} /></div>
          </div>)}
        </Card> : <Card><EmptyState title="No allocation data" description="The Worker returned no combined position weights." /></Card>
          : <Card><EmptyState title="Combined allocation unavailable" description="A complete valuation and validated FX rate are required before showing cross-currency portfolio weights." /></Card>}
      </section>
\n      <HoldingsWorkspace positions={report.positions} onTradeSaved={() => setRefreshKey(value => value + 1)} onOpenPosition={onOpenPosition} />

      <footer className="dashboard-footer">
        <span>Report generated {new Date(generatedAt).toLocaleString("en-MY")}</span>
        <span>{fx ? "USD/MYR " + fx.rate.toFixed(4) + " · " + fx.source : "FX unavailable"}</span>
        <span>{report.completeness.pricedPositions} of {report.completeness.positionCount} positions priced</span>
      </footer>
    </main>
  );
}
