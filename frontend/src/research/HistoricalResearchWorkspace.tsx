import { useState } from "react";
import { runHistoricalResearch } from "../api/historical-research";
import type { HistoricalResearchResponse } from "../api/historical-research";
import { Button, Card, EmptyState, SectionHeading, StatusBadge } from "../components/ui";

const dateValue = (date: Date) => date.toISOString().slice(0, 10);
const today = dateValue(new Date());
const yearAgo = dateValue(new Date(Date.now() - 365 * 24 * 60 * 60 * 1000));
const pct = (value: number | null) => value === null ? "Withheld" : (value >= 0 ? "+" : "") + value.toFixed(2) + "%";
export function HistoricalResearchWorkspace() {
  const [market, setMarket] = useState<"US" | "MY">("MY");
  const [fromDate, setFromDate] = useState(yearAgo);
  const [toDate, setToDate] = useState(today);
  const [tickersText, setTickersText] = useState("");
  const [result, setResult] = useState<HistoricalResearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    const tickers = [...new Set(tickersText.toUpperCase().split(/[\s,;]+/).map(value => value.trim()).filter(Boolean))];
    if (!tickers.length || tickers.length > 8) { setError("Enter between 1 and 8 unique ticker symbols."); return; }
    if (fromDate > toDate) { setError("The start date must not be after the end date."); return; }
    setLoading(true); setError(""); setResult(null);
    try { setResult(await runHistoricalResearch({ market, fromDate, toDate, tickers })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Historical research failed."); }
    finally { setLoading(false); }
  }
  return <section className="tools-workspace">
    <SectionHeading eyebrow="10 / Research lab" title="Historical technical research" description="Pool point-in-time technical observations across up to eight symbols. This is not a full historical decision-policy replay." />
    <Card>
      <div className="research-form">
        <label>Market<select value={market} onChange={event => setMarket(event.target.value as "US" | "MY")}><option value="MY">Bursa Malaysia</option><option value="US">United States</option></select></label>
        <label>From<input type="date" value={fromDate} max={toDate} onChange={event => setFromDate(event.target.value)} /></label>
        <label>To<input type="date" value={toDate} min={fromDate} max={today} onChange={event => setToDate(event.target.value)} /></label>
        <label className="research-tickers">Tickers<textarea rows={3} value={tickersText} onChange={event => setTickersText(event.target.value)} placeholder={market === "MY" ? "e.g. 0480, 0482, 0483" : "e.g. NVDA, SPUS, MSFT"} /></label>
      </div>
      <p className="tools-hint">Use 1 to 8 comma-, space- or line-separated symbols. The Worker resolves Bursa Yahoo symbols and validates market currency. Each research run loads historical daily candles.</p>
      <div className="tools-actions"><Button onClick={submit} disabled={loading}>{loading ? "Researching…" : "Run historical research"}</Button></div>
      {error ? <p className="workspace-error" role="alert">{error}</p> : null}
    </Card>
    {result ? <>
      <Card>
        <div className="tools-panel-heading"><div><h3>Research summary</h3><p className="muted">{result.fromDate} to {result.toDate}</p></div><StatusBadge tone={result.status === "available" ? "positive" : result.status === "partial" ? "warning" : "negative"}>{result.status}</StatusBadge></div>
        <div className="tools-facts"><div><span>Tickers successful</span><strong>{result.successfulTickerCount} / {result.requestedTickerCount}</strong></div><div><span>Snapshots evaluated</span><strong>{result.totalSnapshotsEvaluated}</strong></div><div><span>Legacy signal snapshots</span><strong>{result.legacySignalSnapshots}</strong></div><div><span>V2 technical scores</span><strong>{result.v2ScoreSnapshots}</strong></div></div>
      </Card>
      <Card>
        <h3>Grouped forward observations</h3>
        <p className="tools-hint">Average return, MAE and MFE are withheld until each group and horizon has at least {result.minimumSampleCount} completed observations.</p>
        <div className="tools-table-wrap"><table className="tools-table"><thead><tr><th>Basis / bucket</th><th>Horizon</th><th>Completed</th><th>Pending</th><th>Tickers / dates</th><th>Avg forward</th><th>MAE</th><th>MFE</th></tr></thead><tbody>{result.groups.flatMap(group => group.horizons.map(row => <tr key={group.basis + group.bucket + row.horizonDays}><td>{group.basis === "legacy_technical_signal" ? "Legacy signal" : "V2 research score"} · {group.bucket}</td><td>{row.horizonDays} sessions</td><td>{row.sampleCount}</td><td>{row.pendingObservations}</td><td>{row.distinctTickerCount} / {row.distinctDateCount}</td><td>{row.status === "ready" ? pct(row.averageForwardReturnPct) : "Withheld"}</td><td>{row.status === "ready" ? pct(row.averageMaePct) : "Withheld"}</td><td>{row.status === "ready" ? pct(row.averageMfePct) : "Withheld"}</td></tr>))}</tbody></table></div>
        {!result.groups.length ? <EmptyState title="No grouped observations" description="No eligible technical buckets were generated for this date range." /> : null}
      </Card>
      <Card>
        <h3>Ticker coverage</h3>
        <div className="tools-table-wrap"><table className="tools-table"><thead><tr><th>Ticker</th><th>Yahoo symbol</th><th>Data source</th><th>History</th><th>Status</th><th>Snapshots</th></tr></thead><tbody>{result.tickers.map(row => <tr key={row.ticker}><td>{row.ticker}</td><td>{row.yahooSymbol}</td><td>{row.source ?? "Unavailable"}</td><td>{row.historyFrom ?? "N/A"} to {row.historyTo ?? "N/A"}</td><td>{row.status}{row.error ? " · " + row.error : ""}</td><td>{row.snapshotsEvaluated}</td></tr>)}</tbody></table></div>
      </Card>
      <Card><h3>Research limitations</h3><ul className="tools-notes">{result.notes.map(note => <li key={note}>{note}</li>)}</ul></Card>
    </> : null}
  </section>;
}
