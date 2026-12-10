import { useEffect, useState } from "react";
import type { ComputedReportPosition } from "../../../src/calc/report";
import type { ActivityResponse, TradeFeeEstimateResponse } from "../api/contracts";
import { loadActivity } from "../api/activity";
import { HoldingManager } from "./HoldingManager";
import { estimateTradeFees, submitTrade } from "../api/trades";
import { Button, Card, EmptyState, SectionHeading, StatusBadge } from "../components/ui";

type FeeState = { status: "idle" | "loading" | "error" | "ready"; data?: TradeFeeEstimateResponse; message?: string };
type ActivityState = { status: "loading" | "error" | "ready"; data?: ActivityResponse; message?: string };
type NavToPositionDetail = (ticker: string) => void;

const formatMoney = (value: number | null | undefined, currency: string) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "Unavailable"
    : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

const formatQuantity = (value: number) => new Intl.NumberFormat("en-MY", { maximumFractionDigits: 6 }).format(value);

export function HoldingsWorkspace({
  positions, onTradeSaved,
  onNavigateToPositionDetail,
}: {
  positions: ComputedReportPosition[];
  onTradeSaved: () => void;
  onNavigateToPositionDetail?: (ticker: string) => void;
}) {
  const [ticker, setTicker] = useState(positions[0]?.portfolio.ticker ?? "");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [feeOverride, setFeeOverride] = useState("");
  const [feeTouched, setFeeTouched] = useState(false);
  const [feeState, setFeeState] = useState<FeeState>({ status: "idle" });
  const [activity, setActivity] = useState<ActivityState>({ status: "loading" });
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activityRefresh, setActivityRefresh] = useState(0);

  const position = positions.find(item => item.portfolio.ticker === ticker) ?? positions[0];
  const selectedTicker = position?.portfolio.ticker ?? "";
  const current = position?.portfolio;
  const numericQuantity = Number(quantity);
  const numericPrice = Number(price);
  const validInputs = !!position && Number.isFinite(numericQuantity) && numericQuantity > 0 &&
    Number.isFinite(numericPrice) && numericPrice > 0;
  const estimate = feeState.status === "ready" ? feeState.data?.estimate ?? null : null;
  const estimatedFee = estimate?.completeness === "complete" ? estimate.totalKnownFees : null;
  const effectiveFee = feeTouched ? Number(feeOverride) : estimatedFee;
  const feeValid = effectiveFee !== null && Number.isFinite(effectiveFee) && effectiveFee >= 0;
  const gross = validInputs ? numericQuantity * numericPrice : null;
  const buy = side === "buy";
  const remainingQuantity = current ? current.quantity + (buy ? numericQuantity : -numericQuantity) : null;
  const enoughShares = buy || (!!current && numericQuantity <= current.quantity + 1e-8);
  const sellAllowed = buy || position?.sellable === true;
  const previewAverageCost = current && gross !== null && feeValid
    ? buy && remainingQuantity !== null && remainingQuantity > 0
      ? ((current.quantity * current.averageCost) + gross + effectiveFee) / remainingQuantity
      : current.averageCost
    : null;
  const realisedPnl = current && gross !== null && feeValid && !buy
    ? numericQuantity * (numericPrice - current.averageCost) - effectiveFee
    : null;
  const cashChange = gross !== null && feeValid ? (buy ? -(gross + effectiveFee) : gross - effectiveFee) : null;
  const cashAfter = feeState.status === "ready" && cashChange !== null
    ? feeState.data!.wallets[position!.portfolio.currency] + cashChange
    : null;
  const combinedBuyingPowerAfter = feeState.status === "ready" && feeState.data!.buyingPower !== null && cashChange !== null
    ? feeState.data!.buyingPower + cashChange
    : null;

  useEffect(() => {
    if (!selectedTicker) return;
    const controller = new AbortController();
    setActivity({ status: "loading" });
    loadActivity(selectedTicker, controller.signal)
      .then(data => setActivity({ status: "ready", data }))
      .catch(reason => {
        if (!controller.signal.aborted) setActivity({ status: "error", message: reason instanceof Error ? reason.message : "Transaction history unavailable." });
      });
    return () => controller.abort();
  }, [selectedTicker, activityRefresh]);

  useEffect(() => {
    if (!selectedTicker || !validInputs) {
      setFeeState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setFeeState({ status: "loading" });
    estimateTradeFees({ ticker: selectedTicker, side, quantity: numericQuantity, price: numericPrice }, controller.signal)
      .then(data => {
        setFeeState({ status: "ready", data });
        if (!feeTouched && data.estimate?.completeness === "complete") setFeeOverride(data.estimate.totalKnownFees.toString());
      })
      .catch(reason => {
        if (!controller.signal.aborted) setFeeState({ status: "error", message: reason instanceof Error ? reason.message : "Fee estimate unavailable." });
      });
    return () => controller.abort();
  }, [selectedTicker, side, quantity, price]);

  useEffect(() => {
    setFeeTouched(false);
    setFeeOverride("");
    setQuantity("");
    setPrice(current?.marketPrice === null || current?.marketPrice === undefined ? "" : String(current.marketPrice));
    setMessage(null);
    setError(null);
  }, [selectedTicker]);

  const canSubmit = validInputs && feeValid && enoughShares && sellAllowed && !submitting &&
    ((feeState.status === "ready" && (!!estimate && estimate.completeness === "complete" || feeTouched)) ||
      (feeState.status === "error" && feeTouched));
  const tradePreviewReady = canSubmit && gross !== null && cashChange !== null;

  async function confirmTrade() {
    if (!position || !tradePreviewReady || effectiveFee === null) return;
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const result = await submitTrade({ ticker: selectedTicker, side, quantity: numericQuantity, price: numericPrice, fee: effectiveFee });
      setMessage(result.message);
      setQuantity("");
      setPrice(current?.marketPrice === null || current?.marketPrice === undefined ? "" : String(current.marketPrice));
      setFeeOverride("");
      setFeeTouched(false);
      setActivityRefresh(value => value + 1);
      onTradeSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Trade could not be recorded.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!positions.length) {
    return (
      <>
        <section id="holdings" className="dashboard-section"><SectionHeading eyebrow="03 / Portfolio" title="Holdings and trades" /><Card><EmptyState title="No holdings yet" description="Add a holding before recording a buy or sell transaction." /></Card></section>
        <HoldingManager positions={positions} selectedTicker="" onChanged={onTradeSaved} />
      </>
    );
  }

  return (
    <section id="holdings" className="dashboard-section">
      <SectionHeading eyebrow="03 / Portfolio" title="Holdings and trades" description="Select a position to review its cost basis, transaction history and the full cash and position impact before recording a trade." />
      <div className="holdings-layout">
        <Card className="holdings-list-card" padding="compact">
          <div className="holdings-list-heading"><span>POSITIONS</span><span>{positions.length}</span></div>
          <div className="holdings-list">
            {positions.map(item => {
              const p = item.portfolio;
              return (
                <button className="holding-select" data-selected={p.ticker === selectedTicker} key={p.ticker} onClick={() => setTicker(p.ticker)}>
                  <span className="holding-select-main"><strong>{p.ticker}</strong><small>{item.name}</small></span>
                  <span className="holding-select-value"><strong>{formatMoney(p.marketValue, p.currency)}</strong><small>{formatQuantity(p.quantity)} shares</small></span>
                </button>
              );
            })}
          </div>
        </Card>
        {position && current ? (
          <div className="holding-detail-column">
            <Card>
              <div className="holding-detail-heading">
                <div><p className="eyebrow">POSITION DETAIL</p><h3>{position.name}</h3><p className="muted">{selectedTicker} · {current.currency} · {position.assetType.toUpperCase()}</p></div>
                <StatusBadge tone={position.freshness.status === "fresh" ? "positive" : position.freshness.status === "stale" ? "caution" : "neutral"}>{position.freshness.status}</StatusBadge>
              </div>
              <div className="holding-detail-metrics">
                <div><span>Quantity</span><strong>{formatQuantity(current.quantity)}</strong></div>
                <div><span>Average cost</span><strong>{formatMoney(current.averageCost, current.currency)}</strong></div>
                <div><span>Last price</span><strong>{formatMoney(current.marketPrice, current.currency)}</strong></div>
                <div><span>Market value</span><strong>{formatMoney(current.marketValue, current.currency)}</strong></div>
                <div><span>Unrealised P/L</span><strong data-tone={current.unrealizedPnl === null ? "neutral" : current.unrealizedPnl >= 0 ? "positive" : "negative"}>{formatMoney(current.unrealizedPnl, current.currency)}</strong></div>
                <div><span>Realised P/L</span><strong>{current.realizedPnl === null ? "Incomplete history" : formatMoney(current.realizedPnl, current.currency)}</strong></div>
              </div>
              <p className="holding-detail-footnote">Market data: {position.source} · {position.asOf ?? "No dated quote"}</p>
            </Card>

            <Card>
              <div className="trade-panel-heading"><div><p className="eyebrow">TRADE TICKET</p><h3>Record a transaction</h3></div><StatusBadge tone="info">Confirmation required</StatusBadge></div>
              <div className="trade-form-grid">
                <label>Action<select value={side} onChange={event => { setSide(event.target.value as "buy" | "sell"); setFeeTouched(false); setFeeOverride(""); }}><option value="buy">Buy</option><option value="sell" disabled={!position.sellable}>Sell</option></select></label>
                <label>Quantity<input inputMode="decimal" type="number" min="0" step="any" value={quantity} onChange={event => setQuantity(event.target.value)} placeholder="Shares / units" /></label>
                <label>Price ({current.currency})<input inputMode="decimal" type="number" min="0" step="any" value={price} onChange={event => setPrice(event.target.value)} placeholder="Price per share" /></label>
                <label>Broker fee ({current.currency})<input inputMode="decimal" type="number" min="0" step="any" value={feeTouched ? feeOverride : estimatedFee === null ? feeOverride : String(estimatedFee)} onChange={event => { setFeeTouched(true); setFeeOverride(event.target.value); }} placeholder={estimatedFee === null ? "Enter actual fee" : "Estimated fee"} /></label>
              </div>
              <div className="fee-status">
                {feeState.status === "loading" ? "Calculating Moomoo fee and combined buying power…" :
                  feeState.status === "error" ? <span data-tone="caution">{feeState.message} Enter the actual fee to continue.</span> :
                  estimate ? <><StatusBadge tone={estimate.completeness === "complete" ? "positive" : "caution"}>{estimate.completeness === "complete" ? "Fee estimate complete" : "Partial fee estimate"}</StatusBadge><span>{estimate.profileId} · effective {estimate.effectiveFrom}</span></> :
                  "Enter quantity and price to request a fee estimate."}
              </div>
              {estimate?.assumptions?.length ? <p className="trade-assumptions">{estimate.assumptions.join(" ")}</p> : null}
              {tradePreviewReady ? (
                <div className="trade-impact">
                  <p className="eyebrow">TRADE IMPACT PREVIEW</p>
                  <div className="trade-impact-grid">
                    <div><span>Gross trade value</span><strong>{formatMoney(gross, current.currency)}</strong></div>
                    <div><span>Fee</span><strong>{formatMoney(effectiveFee, current.currency)}</strong></div>
                    <div><span>Cash impact</span><strong data-tone={cashChange! < 0 ? "negative" : "positive"}>{formatMoney(cashChange, current.currency)}</strong></div>
                    <div><span>Wallet after trade</span><strong>{formatMoney(cashAfter, current.currency)}</strong></div>
                    <div><span>Combined buying power after</span><strong>{formatMoney(combinedBuyingPowerAfter, current.currency)}</strong></div>
                    <div><span>Quantity after trade</span><strong>{formatQuantity(remainingQuantity ?? current.quantity)}</strong></div>
                    {buy ? <div><span>Average cost after buy</span><strong>{formatMoney(previewAverageCost, current.currency)}</strong></div> : <div><span>Realised P/L estimate</span><strong data-tone={realisedPnl !== null && realisedPnl < 0 ? "negative" : "positive"}>{formatMoney(realisedPnl, current.currency)}</strong></div>}
                  </div>
                  {!buy && numericQuantity === current.quantity ? <p className="trade-assumptions">This closes the remaining position. The holding record and transaction history are retained.</p> : null}
                </div>
              ) : (
                <p className="trade-assumptions">{!enoughShares ? "Sell quantity exceeds the current holding." : !sellAllowed ? "This instrument is marked as not sellable." : feeState.status === "ready" && estimate?.completeness === "partial" && !feeTouched ? "Fee estimate is partial. Enter the actual broker fee before continuing." : "Complete the trade details to see the full impact preview."}</p>
              )}
              {error ? <p className="trade-message" data-tone="negative" role="alert">{error}</p> : null}
              {message ? <p className="trade-message" data-tone="positive" role="status">{message}</p> : null}
              <div className="trade-actions"><Button variant="primary" disabled={!tradePreviewReady} onClick={confirmTrade}>{submitting ? "Recording…" : "Confirm and record trade"}</Button></div>
            </Card>

            <Card>
              <div className="activity-heading"><div><p className="eyebrow">LEDGER</p><h3>Recent transactions</h3></div><Button size="small" variant="secondary" onClick={() => setActivityRefresh(value => value + 1)}>Refresh</Button></div>
              {activity.status === "loading" ? <p className="dashboard-feedback">Loading transactions…</p> :
                activity.status === "error" ? <EmptyState title="History unavailable" description={activity.message ?? "Transaction history could not be loaded."} /> :
                !activity.data?.transactions.length ? <EmptyState title="No transactions yet" description="Buy and sell transactions for this holding will appear here." /> :
                <div className="activity-table-wrap"><table className="activity-table"><thead><tr><th>Date</th><th>Side</th><th>Quantity</th><th>Price</th><th>Fee</th><th>Total</th></tr></thead><tbody>
                  {activity.data.transactions.map(row => {
                    const currency = row.currency ?? current.currency;
                    const total = row.qty * row.price + (row.side === "buy" ? row.fee : -row.fee);
                    return <tr key={row.id}><td>{new Date(row.ts).toLocaleString("en-MY")}</td><td><StatusBadge tone={row.side === "buy" ? "info" : "caution"}>{row.side}</StatusBadge></td><td>{formatQuantity(row.qty)}</td><td>{formatMoney(row.price, currency)}</td><td>{formatMoney(row.fee, currency)}</td><td>{formatMoney(total, currency)}</td></tr>;
                  })}
                </tbody></table></div>}
            </Card>
          </div>
        ) : null}
      </div>
      
      {/* Add a hint to navigate to position detail when a holding is already selected */}
      {position && (
        <div className="position-detail-hint" style={{ marginTop: "12px", padding: "10px", background: "var(--color-surface-raised)", borderRadius: "9px" }}>
          <p className="muted" style={{ marginBottom: "6px" }}><strong>Position Detail:</strong> This view shows comprehensive position information including chart, brackets, indicators, AI reviews and trade history.</p>
          <Button variant="secondary" size="small" onClick={() => onNavigateToPositionDetail?.(selectedTicker)}>Open full Position Detail</Button>
        </div>
      )}
      
      <HoldingManager positions={positions} selectedTicker={selectedTicker} onChanged={onTradeSaved} />
    </section>
  );
}
