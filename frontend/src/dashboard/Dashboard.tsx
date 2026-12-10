import { useEffect, useState } from "react";
import type { DashboardResponse } from "../api/contracts";
import { loadDashboard } from "../api/dashboard";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";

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

export function Dashboard() {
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

      <section id="holdings" className="dashboard-section">
        <SectionHeading eyebrow="03 / Holdings" title="Position snapshot" description="Read-only values from the deterministic dashboard report." />
        {report.positions.length === 0 ? (
          <Card><EmptyState title="No holdings yet" description="Positions will appear here when they are present in the portfolio report." /></Card>
        ) : (
          <Card padding="compact">
            <div className="dashboard-table-wrap">
              <table className="dashboard-table">
                <thead><tr><th>Holding</th><th>Quantity</th><th>Last price</th><th>Market value</th><th>Unrealised P/L</th><th>Data</th></tr></thead>
                <tbody>{report.positions.map(position => (
                  <tr key={position.portfolio.ticker}>
                    <td><strong>{position.portfolio.ticker}</strong><small>{position.name} · {position.portfolio.currency}</small></td>
                    <td>{new Intl.NumberFormat("en-MY", { maximumFractionDigits: 4 }).format(position.portfolio.quantity)}</td>
                    <td>{money(position.portfolio.marketPrice, position.portfolio.currency)}</td>
                    <td>{money(position.portfolio.marketValue, position.portfolio.currency)}</td>
                    <td data-tone={position.portfolio.unrealizedPnl === null ? "neutral" : position.portfolio.unrealizedPnl >= 0 ? "positive" : "negative"}>{signedMoney(position.portfolio.unrealizedPnl, position.portfolio.currency)}</td>
                    <td><StatusBadge tone={position.source === "yahoo" ? "positive" : position.source === "cache" ? "info" : "caution"}>{position.source}</StatusBadge></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Card>
        )}
      </section>

      <footer className="dashboard-footer">
        <span>Report generated {new Date(generatedAt).toLocaleString("en-MY")}</span>
        <span>{fx ? "USD/MYR " + fx.rate.toFixed(4) + " · " + fx.source : "FX unavailable"}</span>
        <span>{report.completeness.pricedPositions} of {report.completeness.positionCount} positions priced</span>
      </footer>
    </main>
  );
}
