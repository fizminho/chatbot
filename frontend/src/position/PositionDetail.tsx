import { useEffect, useState, useCallback } from "react";
import type { ComputedReportPosition } from "../../../src/calc/report";
import type { PositionChartResponse, HoldingAnalysisRecord, NewsResponse, ActivityResponse, TradeFeeEstimateResponse } from "../api/contracts";
import { loadActivity } from "../api/activity";
import { HoldingManager } from "../dashboard/HoldingManager";
import { estimateTradeFees, submitTrade } from "../api/trades";
import { createHoldingAnalysis, loadHoldingAnalyses, loadPositionChart, loadPositionNews, type PositionChartResponse } from "../api/research";
import { loadDashboard } from "../api/dashboard";
import { Button, Card, EmptyState, SectionHeading, StatusBadge, MetricCard } from "../components/ui";

type FeeState = { status: "idle" | "loading" | "error" | "ready"; data?: TradeFeeEstimateResponse; message?: string };
type ActivityState = { status: "loading" | "error" | "ready"; data?: ActivityResponse; message?: string };
type ChartState = { status: "loading" | "error" | "ready"; data?: PositionChartResponse; message?: string };
type NewsState = { status: "loading" | "error" | "ready"; data?: NewsResponse; message?: string };
type AnalysesState = { status: "loading" | "error" | "ready"; data?: HoldingAnalysisRecord[]; message?: string };
type DashboardState = { status: "loading" | "error" | "ready"; data?: Awaited<ReturnType<typeof loadDashboard>>; message?: string };

const money = (value: number | null | undefined, currency: string) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "Unavailable"
    : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

const formatQuantity = (value: number) => new Intl.NumberFormat("en-MY", { maximumFractionDigits: 6 }).format(value);
const percent = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value) ? "Unavailable" : value.toFixed(2) + "%";

export interface PositionDetailProps {
  position: ComputedReportPosition | null;
  currency: "USD" | "MYR";
  refreshPositions: () => void;
}

export function PositionDetail({ position, currency: parentCurrency, refreshPositions }: PositionDetailProps) {
  const [ticker, setTicker] = useState(position?.portfolio.ticker ?? "");
  const [activityState, setActivityState] = useState<ActivityState>({ status: "loading" });
  const [feeState, setFeeState] = useState<FeeState>({ status: "idle" });
  const [chartState, setChartState] = useState<ChartState>({ status: position ? "loading" : "idle" });
  const [newsState, setNewsState] = useState<NewsState>({ status: position ? "loading" : "idle" });
  const [analysesState, setAnalysesState] = useState<AnalysesState>({ status: position ? "loading" : "idle" });
  const [dashboardState, setDashboardState] = useState<DashboardState>({ status: "loading" });
  const [chartPeriod, setChartPeriod] = useState<"1D" | "1W" | "1M" | "3M" | "1Y">("1M");
  const [chartSelectedCandle, setChartSelectedCandle] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load dashboard for related info
  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(controller.signal)
      .then(data => setDashboardState({ status: "ready", data }))
      .catch(err => {
        if (!controller.signal.aborted) setDashboardState({ status: "error", message: err instanceof Error ? err.message : "Dashboard unavailable" });
      });
    return () => controller.abort();
  }, []);

  // Load position chart when ticker changes and position is MMF
  useEffect(() => {
    if (!ticker || !position) {
      setChartState({ status: "idle" });
      return;
    }

    // MMF assets don't have a chart
    if (position.assetType === "mmf") {
      setChartState({ status: "ready", data: null });
      return;
    }

    const controller = new AbortController();
    setChartState({ status: "loading" });
    loadPositionChart(ticker, controller.signal)
      .then(data => {
        setChartState({ status: "ready", data });
      })
      .catch(err => {
        if (!controller.signal.aborted) setChartState({ status: "error", message: err instanceof Error ? err.message : "Market data unavailable" });
      });
    return () => controller.abort();
  }, [ticker, position]);

  // Load position news
  useEffect(() => {
    if (!ticker) return;
    const controller = new AbortController();
    setNewsState({ status: "loading" });
    loadPositionNews(ticker, false, controller.signal)
      .then(data => setNewsState({ status: "ready", data }))
      .catch(err => {
        if (!controller.signal.aborted) setNewsState({ status: "error", message: err instanceof Error ? err.message : "News unavailable" });
      });
    return () => controller.abort();
  }, [ticker]);

  // Load holding analyses
  useEffect(() => {
    if (!ticker) return;
    const controller = new AbortController();
    setAnalysesState({ status: "loading" });
    loadHoldingAnalyses(ticker, controller.signal)
      .then(data => setAnalysesState({ status: "ready", data }))
      .catch(err => {
        if (!controller.signal.aborted) setAnalysesState({ status: "error", message: err instanceof Error ? err.message : "Saved reviews unavailable" });
      });
    return () => controller.abort();
  }, [ticker]);

  // Load activity (transaction history)
  useEffect(() => {
    if (!ticker) return;
    const controller = new AbortController();
    setActivityState({ status: "loading" });
    loadActivity(ticker, controller.signal)
      .then(data => setActivityState({ status: "ready", data }))
      .catch(err => {
        if (!controller.signal.aborted) setActivityState({ status: "error", message: err instanceof Error ? err.message : "Transaction history unavailable" });
      });
    return () => controller.abort();
  }, [ticker]);

  const positionData = position ?? dashboardState.status === "ready" && dashboardState.data
    ? dashboardState.data.report.positions.find(p => p.portfolio.ticker === ticker)
    : null;

  if (!positionData) {
    return (
      <main className="dashboard-main">
        <div className="dashboard-heading">
          <div>
            <p className="eyebrow">POSITION DETAIL</p>
            <h1>Position</h1>
            <p className="muted">Select a holding from portfolio overview or holdings workspace.</p>
          </div>
        </div>
        <Card>
          <EmptyState
            title="No position selected"
            description="Click on a holding in the portfolio overview or Holdings workspace to view its details."
            action={<Button variant="secondary" onClick={refreshPositions}>Refresh Portfolio</Button>}
          />
        </Card>
      </main>
    );
  }

  const p = positionData.portfolio;
  const currentPos = positionData;
  const curr = p;
  const ccy = curr.currency ?? parentCurrency;
  const chart = chartState.data;
  const headline = newsState.data?.news?.positions?.find((pos: any) => pos.ticker === ticker);
  const analyses = analysesState.data || [];

  // Chart interaction: find candle closest to click
  const handleCandleClick = (date: string) => {
    setChartSelectedCandle(date);
  };

  // Extract chart candles for display
  const chartCandles = chart?.candles || [];

  // Format date range label
  const getPeriodLabel = () => {
    switch (chartPeriod) {
      case "1D": return "Latest close";
      case "1W": return "1 week";
      case "1M": return "1 month";
      case "3M": return "3 months";
      case "1Y": return "1 year";
    }
  };

  // Estimate trade details
  const [tradeSide, setTradeSide] = useState<"buy" | "sell">("buy");
  const [tradeQuantity, setTradeQuantity] = useState("");
  const [tradePrice, setTradePrice] = useState(curr.marketPrice !== null && curr.marketPrice !== undefined ? String(curr.marketPrice) : "");
  const [tradeFeeOverride, setTradeFeeOverride] = useState("");
  const [tradeFeeTouched, setTradeFeeTouched] = useState(false);

  const numericQuantity = Number(tradeQuantity);
  const numericPrice = Number(tradePrice);
  const validInputs = !!positionData && Number.isFinite(numericQuantity) && numericQuantity > 0 &&
    Number.isFinite(numericPrice) && numericPrice > 0;

  const estimate = feeState.status === "ready" ? feeState.data?.estimate ?? null : null;
  const estimatedFee = estimate?.completeness === "complete" ? estimate.totalKnownFees : null;
  const effectiveFee = tradeFeeTouched ? Number(tradeFeeOverride) : estimatedFee;
  const feeValid = effectiveFee !== null && Number.isFinite(effectiveFee) && effectiveFee >= 0;

  const gross = validInputs ? numericQuantity * numericPrice : null;
  const buy = tradeSide === "buy";
  const remainingQuantity = curr ? curr.quantity + (buy ? numericQuantity : -numericQuantity) : null;
  const enoughShares = buy || (!!curr && numericQuantity <= curr.quantity + 1e-8);
  const sellAllowed = buy || positionData.sellable === true;
  
  const previewAverageCost = curr && gross !== null && feeValid
    ? buy && remainingQuantity !== null && remainingQuantity > 0
      ? ((curr.quantity * curr.averageCost) + gross + effectiveFee) / remainingQuantity
      : curr.averageCost
    : null;
  
  const realisedPnl = curr && gross !== null && feeValid && !buy
    ? numericQuantity * (numericPrice - curr.averageCost) - effectiveFee
    : null;
  
  const cashChange = gross !== null && feeValid ? (buy ? -(gross + effectiveFee) : gross - effectiveFee) : null;

  const canSubmit = validInputs && feeValid && enoughShares && sellAllowed && !submitting &&
    ((feeState.status === "ready" && (!!estimate && estimate.completeness === "complete" || tradeFeeTouched)) ||
      (feeState.status === "error" && tradeFeeTouched));
  const tradePreviewReady = canSubmit && gross !== null && cashChange !== null;

  async function confirmTrade() {
    if (!positionData || !tradePreviewReady || effectiveFee === null) return;
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const result = await submitTrade({ ticker: ticker, side: tradeSide, quantity: numericQuantity, price: numericPrice, fee: effectiveFee });
      setMessage(result.message);
      setTradeQuantity("");
      setTradePrice(curr.marketPrice !== null && curr.marketPrice !== undefined ? String(curr.marketPrice) : "");
      setTradeFeeOverride("");
      setTradeFeeTouched(false);
      refreshPositions();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Trade could not be recorded.");
    } finally {
      setSubmitting(false);
    }
  }

  // Refresh AI analysis
  const handleRefreshAI = async () => {
    if (!ticker) return;
    setAnalysesState({ status: "loading" });
    try {
      const row = await createHoldingAnalysis(ticker);
      setAnalysesState(prev => ({
        status: "ready",
        data: [row, ...prev.data?.filter((x: HoldingAnalysisRecord) => x.id !== row.id)] || [row]
      }));
      setNewsState(prev => ({
        ...prev,
        data: await loadPositionNews(ticker, false)
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI review failed");
      setAnalysesState(prev => ({
        ...prev,
        status: "error",
        message: err instanceof Error ? err.message : "AI review failed"
      }));
    }
  };

  // Reset trade form
  const resetTradeForm = () => {
    setTradeQuantity("");
    setTradePrice(curr.marketPrice !== null && curr.marketPrice !== undefined ? String(curr.marketPrice) : "");
    setTradeFeeOverride("");
    setTradeFeeTouched(false);
    setMessage(null);
    setError(null);
  };

  // Check if position has review triggers
  const hasReviewTriggers = positionData.stopProtection?.reviewTriggers?.length > 0 || 
                            positionData.decisionV2?.triggerQueue?.some((t: any) => t.active);

  return (
    <main className="dashboard-main">
      {/* Header with back button and ticker selection */}
      <div className="dashboard-heading">
        <div>
          <p className="eyebrow">POSITION DETAIL</p>
          <h1>{positionData.name || ticker}</h1>
          <p className="muted">{ticker} · {curr.currency} · {positionData.assetType.toUpperCase()}</p>
        </div>
        <Card className="position-header-actions" padding="compact">
          <StatusBadge tone={positionData.freshness.status === "fresh" ? "positive" : positionData.freshness.status === "stale" ? "caution" : "neutral"}>
            {positionData.freshness.status.toUpperCase()}
          </StatusBadge>
          <span className="position-sourcemark">{positionData.source} · {positionData.asOf ?? "No dated quote"}</span>
        </Card>
      </div>

      {/* Tabs or sections navigation */}
      <nav className="position-detail-tabs" aria-label="Position detail sections">
        <button className="position-tab active" data-tab="overview">Overview</button>
        <button className="position-tab" data-tab="chart">Price Chart</button>
        <button className="position-tab" data-tab="analysis">Technical</button>
        <button className="position-tab" data-tab="brackets">Brackets & Stops</button>
        <button className="position-tab" data-tab="decision">Decision</button>
        <button className="position-tab" data-tab="accounting">Accounting</button>
        <button className="position-tab" data-tab="ai">AI Review</button>
        <button className="position-tab" data-tab="history">History</button>
      </nav>

      {/* Tab content */}
      <div className="position-detail-content">

        {/* TAB: Overview - Position summary metrics */}
        {(() => {
          const tabs = document.querySelectorAll('.position-tab');
          return (
            <section id="overview-tab" className="position-tab-content active">
              <div className="position-overview-grid">
                {/* Position metrics */}
                <div className="position-metrics-column">
                  <Card>
                    <div className="position-metrics-heading"><span>POSITION METRICS</span></div>
                    <div className="position-metrics-grid">
                      <div><span>Quantity</span><strong>{formatQuantity(curr.quantity)}</strong></div>
                      <div><span>Average cost</span><strong>{money(curr.averageCost, curr.currency)}</strong></div>
                      <div><span>Last price</span><strong>{money(curr.marketPrice, curr.currency)}</strong></div>
                      <div><span>Market value</span><strong>{money(curr.marketValue, curr.currency)}</strong></div>
                      <div>
                        <span>Unrealised P/L</span>
                        <strong data-tone={positionData.portfolio.unrealizedPnl === null ? "neutral" : positionData.portfolio.unrealizedPnl >= 0 ? "positive" : "negative"}>
                          {money(positionData.portfolio.unrealizedPnl, curr.currency)}
                        </strong>
                      </div>
                      <div>
                        <span>Realised P/L</span>
                        <strong>{positionData.portfolio.realizedPnl === null ? "Incomplete history" : money(positionData.portfolio.realizedPnl, curr.currency)}</strong>
                      </div>
                    </div>
                    <p className="position-metrics-footnote">
                      Valuation: {positionData.evidence?.score !== undefined ? `Evidence score ${positionData.evidence.score}/100` : "Not assessed"} · 
                      Confidence: {positionData.evidence?.confidence || "Not assessed"}
                    </p>
                  </Card>
                </div>

                {/* Decision and triggers */}
                <div className="position-decision-column">
                  <Card>
                    <div className="position-metrics-heading"><span>DECISION & REVIEW STATUS</span></div>
                    <div className="position-decision-grid">
                      <div>
                        <span>Management status</span>
                        <strong data-tone="info">{currentPos.management.status.replaceAll("_", " ")}</strong>
                        <small>{currentPos.management.action}</small>
                      </div>
                      <div>
                        <span>Bracket status</span>
                        <strong data-tone={currentPos.bracket.status === "ready" ? "positive" : currentPos.bracket.status === "weak_reward_risk" ? "caution" : "neutral"}>
                          {currentPos.bracket.status.replaceAll("_", " ")}
                        </strong>
                      </div>
                      <div>
                        <span>Stop loss</span>
                        <strong data-tone={currentPos.bracket.stopLoss !== null ? "caution" : "neutral"}>
                          {currentPos.bracket.stopLoss ? money(currentPos.bracket.stopLoss, curr.currency) : "Not set"}
                        </strong>
                      </div>
                      <div>
                        <span>Take profit 1</span>
                        <strong data-tone={currentPos.bracket.takeProfit1 ? "positive" : "neutral"}>
                          {currentPos.bracket.takeProfit1 ? money(currentPos.bracket.takeProfit1, curr.currency) : "Not set"}
                        </strong>
                      </div>
                      <div>
                        <span>Take profit 2</span>
                        <strong data-tone={currentPos.bracket.takeProfit2 ? "positive" : "neutral"}>
                          {currentPos.bracket.takeProfit2 ? money(currentPos.bracket.takeProfit2, curr.currency) : "Not set"}
                        </strong>
                      </div>
                    </div>
                    {hasReviewTriggers && (
                      <div className="position-review-triggers">
                        <StatusBadge tone="caution">Review triggers active</StatusBadge>
                        <small className="muted">Triggers from stop protection or decision review</small>
                      </div>
                    )}
                  </Card>
                </div>

                {/* Indicators */}
                <div className="position-indicators-column">
                  <Card>
                    <div className="position-metrics-heading"><span>INDICATORS</span></div>
                    <div className="position-indicators-grid">
                      <div>
                        <span>RSI (14)</span>
                        <strong>{chart?.indicators?.rsi14 !== null ? `${chart.indicators.rsi14.toFixed(2)}` : currentPos.indicators?.rsi14 !== null ? `${currentPos.indicators.rsi14.toFixed(2)}` : "N/A"}</strong>
                        {chart?.indicators?.signal && <small>Signal: {chart.indicators.signal.label}</small>}
                      </div>
                      <div>
                        <span>ATR (14)</span>
                        <strong>{chart?.indicators?.atr14 !== null ? currentPos.indicators?.atr14 ? `${currentPos.indicators.atr14.toFixed(2)}` : "N/A" : "N/A"}</strong>
                      </div>
                      <div>
                        <span>ATR %</span>
                        <strong>{chart?.indicators?.atrPct !== null ? `${(chart.indicators.atrPct * 100).toFixed(2)}%` : currentPos.indicators?.atrPct ? `${(currentPos.indicators.atrPct * 100).toFixed(2)}%` : "N/A"}</strong>
                      </div>
                      <div>
                        <span>Volatility class</span>
                        <strong>{currentPos.instrumentConfig?.volatilityClass || "Not assigned"}</strong>
                      </div>
                    </div>
                  </Card>
                </div>
              </div>

              {/* Trading form */}
              <Card className="trade-panel-card">
                <div className="trade-panel-heading">
                  <div>
                    <p className="eyebrow">TRADE TICKET</p>
                    <h3>Record a transaction</h3>
                  </div>
                  <StatusBadge tone="info">Confirmation required</StatusBadge>
                </div>
                <div className="trade-form-grid">
                  <label>Action
                    <select value={tradeSide} onChange={event => { setTradeSide(event.target.value as "buy" | "sell"); setTradeFeeTouched(false); setTradeFeeOverride(""); }}>
                      <option value="buy">Buy</option>
                      <option value="sell" disabled={!positionData.sellable}>Sell</option>
                    </select>
                  </label>
                  <label>Quantity
                    <input inputMode="decimal" type="number" min="0" step="any" value={tradeQuantity} onChange={event => setTradeQuantity(event.target.value)} placeholder="Shares / units" />
                  </label>
                  <label>Price ({curr.currency})
                    <input inputMode="decimal" type="number" min="0" step="any" value={tradePrice} onChange={event => setTradePrice(event.target.value)} placeholder="Price per share" />
                  </label>
                  <label>Broker fee ({curr.currency})
                    <input inputMode="decimal" type="number" min="0" step="any" value={tradeFeeTouched ? tradeFeeOverride : estimatedFee === null ? tradeFeeOverride : String(estimatedFee)} onChange={event => { setTradeFeeTouched(true); setTradeFeeOverride(event.target.value); }} placeholder={estimatedFee === null ? "Enter actual fee" : "Estimated fee"} />
                  </label>
                </div>
                <div className="fee-status">
                  {feeState.status === "loading" ? "Calculating Moomoo fee and combined buying power…" :
                    feeState.status === "error" ? <span data-tone="caution">{feeState.message} Enter the actual fee to continue.</span> :
                    estimate ? <>
                      <StatusBadge tone={estimate.completeness === "complete" ? "positive" : "caution"}>{estimate.completeness === "complete" ? "Fee estimate complete" : "Partial fee estimate"}</StatusBadge>
                      <span>{estimate.profileId} · effective {estimate.effectiveFrom}</span>
                    </> :
                    "Enter quantity and price to request a fee estimate."}
                </div>
                {estimate?.assumptions?.length ? <p className="trade-assumptions">{estimate.assumptions.join(" ")}</p> : null}
                {tradePreviewReady ? (
                  <div className="trade-impact">
                    <p className="eyebrow">TRADE IMPACT PREVIEW</p>
                    <div className="trade-impact-grid">
                      <div><span>Gross trade value</span><strong>{money(gross, curr.currency)}</strong></div>
                      <div><span>Fee</span><strong>{money(effectiveFee, curr.currency)}</strong></div>
                      <div><span>Cash impact</span><strong data-tone={cashChange! < 0 ? "negative" : "positive"}>{money(cashChange, curr.currency)}</strong></div>
                      <div><span>Wallet after trade</span><strong>{feeState.status === "ready" && cashChange !== null ? money(feeState.data!.wallets[curr.currency] + cashChange, curr.currency) : "Unavailable"}</strong></div>
                      <div><span>Quantity after trade</span><strong>{formatNumber(remainingQuantity ?? curr.quantity)}</strong></div>
                      {buy ? <div><span>Average cost after buy</span><strong>{money(previewAverageCost, curr.currency)}</strong></div> : <div><span>Realised P/L estimate</span><strong data-tone={realisedPnl !== null && realisedPnl < 0 ? "negative" : "positive"}>{money(realisedPnl, curr.currency)}</strong></div>}
                    </div>
                    {!buy && numericQuantity === curr.quantity ? <p className="trade-assumptions">This closes the remaining position. The holding record and transaction history are retained.</p> : null}
                  </div>
                ) : (
                  <p className="trade-assumptions">
                    {!enoughShares ? "Sell quantity exceeds the current holding." : 
                     !sellAllowed ? "This instrument is marked as not sellable." : 
                     feeState.status === "ready" && estimate?.completeness === "partial" && !tradeFeeTouched ? "Fee estimate is partial. Enter the actual broker fee before continuing." :
                     "Complete the trade details to see the full impact preview."}
                  </p>
                )}
                {error ? <p className="trade-message" data-tone="negative" role="alert">{error}</p> : null}
                {message ? <p className="trade-message" data-tone="positive" role="status">{message}</p> : null}
                <div className="trade-actions">
                  <Button variant="secondary" onClick={resetTradeForm}>Reset</Button>
                  <Button variant="primary" disabled={!tradePreviewReady} onClick={confirmTrade}>{submitting ? "Recording…" : "Confirm and record trade"}</Button>
                </div>
              </Card>
            </section>
          );
        })()}
      </div>

      {/* Activity transaction history (below tabs) */}
      <Card className="position-activity-card" style={{ marginTop: "12px" }}>
        <div className="activity-heading">
          <div>
            <p className="eyebrow">LEDGER</p>
            <h3>Transaction history</h3>
          </div>
          <Button size="small" variant="secondary" onClick={() => setActivityState(prev => ({ ...prev, status: "loading" }))}>Refresh</Button>
        </div>
        {activityState.status === "loading" ? <p className="dashboard-feedback">Loading transactions…</p> :
         activityState.status === "error" ? <EmptyState title="History unavailable" description={activityState.message ?? "Transaction history could not be loaded."} /> :
         !activityState.data?.transactions.length ? <EmptyState title="No transactions yet" description="Buy and sell transactions for this holding will appear here." /> :
         <div className="activity-table-wrap">
           <table className="activity-table">
             <thead>
               <tr><th>Date</th><th>Side</th><th>Quantity</th><th>Price</th><th>Fee</th><th>Total</th></tr>
             </thead>
             <tbody>
               {activityState.data.transactions.map(row => {
                 const rowCurrency = row.currency ?? curr.currency;
                 const total = row.qty * row.price + (row.side === "buy" ? row.fee : -row.fee);
                 return <tr key={row.id}>
                   <td>{new Date(row.ts).toLocaleString("en-MY")}</td>
                   <td><StatusBadge tone={row.side === "buy" ? "info" : "caution"}>{row.side}</StatusBadge></td>
                   <td>{formatNumber(row.qty)}</td>
                   <td>{money(row.price, rowCurrency)}</td>
                   <td>{money(row.fee, rowCurrency)}</td>
                   <td>{money(total, rowCurrency)}</td>
                 </tr>;
               })}
             </tbody>
           </table>
         </div>}
      </Card>

      {/* Saved AI reviews */}
      <Card className="position-ai-card" style={{ marginTop: "12px" }}>
        <div className="activity-heading">
          <div>
            <p className="eyebrow">AI REVIEW</p>
            <h3>Saved analysis</h3>
          </div>
          <Button onClick={handleRefreshAI} disabled={analysesState.status === "loading"} size="small">{analysesState.status === "loading" ? "Loading…" : analyses.length ? "Refresh" : "Analyse with AI"}</Button>
        </div>
        {analysesState.status === "loading" ? <p className="dashboard-feedback">Loading saved reviews…</p> :
         analysesState.status === "error" ? <p className="form-warning" role="alert">{analysesState.message}</p> :
         analyses.length ? analyses.map((a, i) => (
           <details className="saved-analysis" key={a.id} open={i === 0}>
             <summary>{i === 0 ? "Latest" : "Previous"} · {new Date(a.createdAt).toLocaleString("en-MY")} · {a.provider}/{a.model}</summary>
             <p>{a.text}</p>
             <small>News: {a.newsRetrievedAt} · Report: {a.reportGeneratedAt}</small>
           </details>
         )) : <p className="muted">Saved AI reviews will appear here.</p>}
      </Card>

      {/* Holdings manager for add/manage */}
      <div style={{ marginTop: "12px" }}>
        <HoldingManager positions={[positionData]} selectedTicker={ticker} onChanged={refreshPositions} />
      </div>
    </main>
  );
}

// Helper function to format numbers
function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "N/A";
  return new Intl.NumberFormat("en-MY", { maximumFractionDigits: 6 }).format(value);
}
