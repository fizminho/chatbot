import { useEffect, useState } from "react";
import type { CashMovementInput, CashMovementsResponse } from "../api/contracts";
import { createCashMovement, loadCashMovements } from "../api/cash";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";

const fmt = (value: number, currency: string) => new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
const types: CashMovementInput["type"][] = ["deposit", "withdrawal", "dividend", "interest", "fee", "adjustment"];
export function CashWorkspace() {
  const [data, setData] = useState<CashMovementsResponse | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [currency, setCurrency] = useState<"MYR" | "USD">("MYR");
  const [type, setType] = useState<CashMovementInput["type"]>("deposit");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [ticker, setTicker] = useState("");
  const [gross, setGross] = useState("");
  const [tax, setTax] = useState("0");
  const [saving, setSaving] = useState(false);\n  const [loadingMore, setLoadingMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    loadCashMovements(null, controller.signal).then(result => { setData(result); setStatus("ready"); })
      .catch(reason => { if (!controller.signal.aborted) { setError(reason instanceof Error ? reason.message : "Cash ledger unavailable."); setStatus("error"); } });
    return () => controller.abort();
  }, [refresh]);
  const numericAmount = Number(amount);
  const numericGross = Number(gross);
  const numericTax = Number(tax);
  const isDividendWithTicker = type === "dividend" && ticker.trim().length > 0;
  const valid = Number.isFinite(numericAmount) && numericAmount !== 0 && description.trim().length > 0 &&
    (type === "adjustment" || numericAmount > 0) &&
    (!isDividendWithTicker || Number.isFinite(numericGross) && numericGross >= 0 && Number.isFinite(numericTax) && numericTax >= 0 && Math.abs(numericGross - numericTax - numericAmount) <= 0.02);
  async function save() {
    if (!valid || saving) return;
    setSaving(true); setError("");
    const input: CashMovementInput = { currency, type, amount: numericAmount, description: description.trim() };
    if (isDividendWithTicker) Object.assign(input, { ticker: ticker.trim().toUpperCase(), grossAmount: numericGross, taxAmount: numericTax });
    try {
      await createCashMovement(input);
      setAmount(""); setDescription(""); setTicker(""); setGross(""); setTax("0"); setRefresh(value => value + 1);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Cash movement could not be recorded."); }
    finally { setSaving(false); }
  }
  const movements = data?.movements ?? [];\n  async function loadMore() {\n    if (!data?.nextCursor || loadingMore) return;\n    setLoadingMore(true);\n    try { const next = await loadCashMovements(data.nextCursor); setData(current => current ? { ...current, movements: [...current.movements, ...next.movements], nextCursor: next.nextCursor } : current); }\n    catch (reason) { setError(reason instanceof Error ? reason.message : "Older cash movements could not be loaded."); }\n    finally { setLoadingMore(false); }\n  }
  return <section className="ledger-workspace">
    <SectionHeading eyebrow="07 / Cash" title="Cash movements" description="Track deposits, withdrawals, dividends, interest, fees and adjustments in each wallet." action={<Button variant="secondary" onClick={() => setRefresh(value => value + 1)}>Refresh</Button>} />
    <div className="ledger-metrics">
      <MetricCard label="MYR wallet" value={data ? fmt(data.wallets.MYR, "MYR") : "—"} detail="Recorded cash ledger" />
      <MetricCard label="USD wallet" value={data ? fmt(data.wallets.USD, "USD") : "—"} detail="Recorded cash ledger" />
      <MetricCard label="Combined MYR" value={data?.combinedMyr === null || data?.combinedMyr === undefined ? "Unavailable" : fmt(data.combinedMyr, "MYR")} detail={data?.usdMyrRate ? "FX " + data.usdMyrRate.toFixed(4) + " · " + (data.fxAsOf ?? "dated rate") : "Requires validated FX"} />
    </div>
    <Card>
      <SectionHeading eyebrow="New entry" title="Record a cash movement" />
      <div className="ledger-form">
        <label>Wallet<select value={currency} onChange={event => setCurrency(event.target.value as "MYR" | "USD")}><option value="MYR">MYR</option><option value="USD">USD</option></select></label>
        <label>Movement type<select value={type} onChange={event => setType(event.target.value as CashMovementInput["type"])}>{types.map(item => <option key={item} value={item}>{item.replace("_", " ")}</option>)}</select></label>
        <label>Amount ({currency})<input type="number" min={type === "adjustment" ? undefined : "0.01"} step="any" value={amount} onChange={event => setAmount(event.target.value)} /></label>
        <label>Description<input maxLength={120} value={description} onChange={event => setDescription(event.target.value)} placeholder="e.g. Monthly top-up" /></label>
        {type === "dividend" ? <label>Holding ticker (optional)<input value={ticker} onChange={event => setTicker(event.target.value.toUpperCase())} placeholder="e.g. NVDA" /></label> : null}
        {isDividendWithTicker ? <><label>Gross dividend ({currency})<input type="number" min="0" step="any" value={gross} onChange={event => setGross(event.target.value)} /></label><label>Tax ({currency})<input type="number" min="0" step="any" value={tax} onChange={event => setTax(event.target.value)} /></label><p className="ledger-hint">Gross dividend less tax must equal the net amount above.</p></> : null}
      </div>
      <div className="ledger-actions"><Button onClick={save} disabled={!valid || saving}>{saving ? "Recording…" : "Record movement"}</Button></div>
      {error ? <p className="workspace-error" role="alert">{error}</p> : null}
      <p className="ledger-hint">Withdrawals and fees reduce wallet cash. Use a negative amount only for an adjustment. Recording a movement changes the cash ledger, not a broker order.</p>
    </Card>
    <Card>
      <div className="ledger-heading"><div><h3>Recent movements</h3><p className="muted">Newest entries first.</p></div><StatusBadge>{movements.length} loaded</StatusBadge></div>
      {status === "loading" ? <p className="workspace-feedback">Loading cash ledger…</p> : null}
      {status === "error" ? <p className="workspace-error" role="alert">{error}</p> : null}
      {status === "ready" && !movements.length ? <EmptyState title="No cash movements yet" description="Opening balances and later cash entries will appear here." /> : null}
      {movements.length ? <div className="ledger-table-wrap"><table className="ledger-table"><thead><tr><th>Date</th><th>Type</th><th>Description</th><th>Reference</th><th>Amount</th></tr></thead><tbody>{movements.map(row => <tr key={row.id}><td>{new Date(row.ts).toLocaleDateString("en-MY")}</td><td>{row.movement_type.replace("_", " ")}</td><td>{row.description}</td><td>{row.reference_ticker ?? "—"}</td><td data-tone={row.amount < 0 ? "negative" : "positive"}>{fmt(row.amount, row.currency)}</td></tr>)}</tbody></table></div> : null}
      {data?.nextCursor ? <div className="ledger-more"><Button variant="secondary" onClick={loadMore} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load older movements"}</Button></div> : null}
    </Card>
  </section>;
}
