import { useState } from "react";
import type { HistoricalSimulationResponse } from "../api/simulation";
import { runHistoricalSimulation } from "../api/simulation";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";

const dateValue = (date: Date) => date.toISOString().slice(0, 10);
const today = dateValue(new Date());
const yearAgo = dateValue(new Date(Date.now() - 365 * 24 * 60 * 60 * 1000));

const money = (value: number, currency: string) =>
  Number.isFinite(value)
    ? new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 2 }).format(value)
    : "Unavailable";

const pct = (value: number) => (Number.isFinite(value) ? (value >= 0 ? "+" : "") + value.toFixed(2) + "%" : "Unavailable");

export function HistoricalSimulationWorkspace() {
  const [market, setMarket] = useState<"US" | "MY">("MY");
  const [ticker, setTicker] = useState("");
  const [entryDate, setEntryDate] = useState(yearAgo);
  const [exitDate, setExitDate] = useState(today);
  const [quantity, setQuantity] = useState("1");
  const [result, setResult] = useState<HistoricalSimulationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    const normalized = ticker.trim().toUpperCase();
    const units = Number(quantity);
    if (!/^[A-Z0-9.^_-]{1,24}$/.test(normalized)) {
      setError("Enter a ticker using letters, numbers and . ^ _ - only.");
      return;
    }
    if (!entryDate || !exitDate || exitDate <= entryDate) {
      setError("Choose an entry date and a later exit date.");
      return;
    }
    if (!Number.isFinite(units) || units <= 0) {
      setError("Enter a positive quantity.");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);
    try {
      setResult(await runHistoricalSimulation({ market, ticker: normalized, entryDate, exitDate, quantity: units }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Historical simulation unavailable.");
    } finally {
      setLoading(false);
    }
  }

  const currency = result?.currency ?? (market === "MY" ? "MYR" : "USD");

  return (
    <section className="tools-workspace">
      <SectionHeading
        eyebrow="12 / Research lab"
        title="Historical price simulation"
        description="Replay a hypothetical buy-and-hold between two exact trading-session closes using daily Yahoo candles. Price-only research: it is not a portfolio decision and excludes fees, taxes and dividends."
      />
      <Card>
        <div className="research-form">
          <label>Market
            <select value={market} onChange={event => setMarket(event.target.value as "US" | "MY")}>
              <option value="MY">Bursa Malaysia</option><option value="US">United States</option>
            </select>
          </label>
          <label>Ticker<input value={ticker} onChange={event => setTicker(event.target.value.toUpperCase())} placeholder={market === "MY" ? "e.g. 0480" : "e.g. NVDA"} /></label>
          <label>Entry date<input type="date" value={entryDate} max={exitDate} onChange={event => setEntryDate(event.target.value)} /></label>
          <label>Exit date<input type="date" value={exitDate} min={entryDate} max={today} onChange={event => setExitDate(event.target.value)} /></label>
          <label>Quantity<input inputMode="decimal" type="number" min="0" step="any" value={quantity} onChange={event => setQuantity(event.target.value)} /></label>
        </div>
        <p className="tools-hint">Both dates must be completed trading sessions in the available Yahoo history. The Worker resolves the Bursa Yahoo symbol and verifies that the market currency matches.</p>
        <div className="tools-actions"><Button onClick={submit} disabled={loading}>{loading ? "Simulating…" : "Run simulation"}</Button></div>
        {error ? <p className="workspace-error" role="alert">{error}</p> : null}
      </Card>

      {result ? (
        <>
          <Card>
            <div className="tools-panel-heading">
              <div>
                <h3>{result.ticker} · {result.market}</h3>
                <p className="muted">{result.entryDate} → {result.exitDate} · {result.tradingSessions} close-to-close trading intervals (entry close excluded from interval count)</p>
              </div>
              <StatusBadge tone={result.returnPct >= 0 ? "positive" : "negative"}>{pct(result.returnPct)}</StatusBadge>
            </div>
            <p className="tools-hint">{result.yahooSymbol}{result.exchangeName ? " · " + result.exchangeName : ""} · {result.source} · history {result.historyRange.from ?? "unknown"} to {result.historyRange.to ?? "unknown"}</p>
            <div className="dashboard-metrics">
              <MetricCard label="Entry close" value={money(result.entryPrice, currency)} detail={result.entryDate} />
              <MetricCard label="Exit close" value={money(result.exitPrice, currency)} detail={result.exitDate} />
              <MetricCard label="Hypothetical capital" value={money(result.investedValue, currency)} detail={result.quantity + " units at entry close"} />
              <MetricCard label="Ending value" value={money(result.endingValue, currency)} detail={result.quantity + " units at exit close"} />
              <MetricCard label="Profit / loss" value={money(result.profitLoss, currency)} tone={result.profitLoss >= 0 ? "positive" : "negative"} detail="Excludes fees, taxes and dividends" />
            </div>
            <div className="tools-facts">
              <div><span>Maximum favourable excursion</span><strong>{pct(result.maxFavourableExcursionPct)}</strong></div>
              <div><span>Maximum adverse excursion</span><strong>{pct(result.maxAdverseExcursionPct)}</strong></div>
              <div><span>Peak-to-trough drawdown</span><strong>{pct(result.maxPeakToTroughDrawdownPct)}</strong></div>
              <div><span>Highest post-entry high</span><strong>{money(result.highestPrice, currency)}</strong></div>
              <div><span>Lowest post-entry low</span><strong>{money(result.lowestPrice, currency)}</strong></div>
              <div><span>Peak date</span><strong>{result.peakDate}</strong></div>
              <div><span>Drawdown trough date</span><strong>{result.troughDate}</strong></div>
            </div>
          </Card>

          <Card>
            <h3>Price simulation limitations</h3>
            <ul className="tools-list">{result.limitations.map(item => <li key={item}>{item}</li>)}</ul>
            <p className="tools-hint">
              Technical replay: {result.technicalTimeline.snapshots?.length ?? 0} point-in-time snapshots ·
              Research replay: {result.researchReplay.snapshotsEvaluated} sampled dates, {result.researchReplay.legacySignalSnapshots} legacy signals and {result.researchReplay.v2ScoreSnapshots} V2 scores.
              Forward outcome averages remain withheld until each bucket reaches the minimum sample count. This research is not a predictive performance claim.
            </p>
          </Card>
        </>
      ) : (
        <Card><EmptyState title="No simulation yet" description="Choose a market, ticker and two exact trading-session closes to replay a hypothetical buy-and-hold." /></Card>
      )}
    </section>
  );
}
