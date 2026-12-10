import { useEffect, useState } from "react";
import type { ActivityResponse, ActivityTransaction } from "../api/contracts";
import { loadActivity } from "../api/activity";
import { Button, Card, EmptyState, SectionHeading, StatusBadge } from "../components/ui";
import "../workspace-parity.css";

const money = (value: number, currency: string | null) => currency
  ? new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 2 }).format(value)
  : value.toFixed(2);
const date = (value: string) => new Date(value).toLocaleString("en-MY", { dateStyle: "medium", timeStyle: "short" });
function TransactionRow({ row }: { row: ActivityTransaction }) {
  const gross = row.qty * row.price;
  return <tr>
    <td><strong>{row.ticker}</strong><small>{date(row.ts)}</small></td>
    <td><StatusBadge tone={row.side === "buy" ? "info" : "positive"}>{row.side.toUpperCase()}</StatusBadge></td>
    <td>{new Intl.NumberFormat("en-MY", { maximumFractionDigits: 6 }).format(row.qty)}</td>
    <td>{money(row.price, row.currency)}</td>
    <td>{money(gross, row.currency)}</td>
    <td>{money(row.fee, row.currency)}</td>
    <td>{row.usd_myr_rate ? row.usd_myr_rate.toFixed(4) : "N/A"}</td>
  </tr>;
}
export function ActivityWorkspace() {
  const [state, setState] = useState<{ status: "loading" | "ready" | "error"; data?: ActivityResponse; error?: string }>({ status: "loading" });
  const [loadingMore, setLoadingMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [search,setSearch]=useState("");
  const [side,setSide]=useState<"all"|"buy"|"sell">("all");
  const [currency,setCurrency]=useState<"all"|"USD"|"MYR">("all");
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    loadActivity(undefined, controller.signal).then(data => setState({ status: "ready", data }))
      .catch(error => { if (!controller.signal.aborted) setState({ status: "error", error: error instanceof Error ? error.message : "Activity is unavailable." }); });
    return () => controller.abort();
  }, [refresh]);
  async function more() {
    const cursor = state.data?.nextCursor;
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await loadActivity(undefined, undefined, cursor);
      setState(current => current.data ? { status: "ready", data: { transactions: [...current.data.transactions, ...next.transactions], nextCursor: next.nextCursor } } : current);
    } catch (error) { setState(current => ({ ...current, error: error instanceof Error ? error.message : "More activity could not be loaded." })); }
    finally { setLoadingMore(false); }
  }
  const rows = state.data?.transactions ?? [];
  const filteredRows = rows.filter(row => (side==="all"||row.side===side) && (currency==="all"||row.currency===currency) && (!search.trim()||row.ticker.toLowerCase().includes(search.trim().toLowerCase())));
  return <section className="ledger-workspace">
    <SectionHeading eyebrow="06 / Ledger" title="Activity" description="A chronological record of recorded buys and sells across the portfolio." action={<Button variant="secondary" onClick={() => setRefresh(value => value + 1)}>Refresh</Button>} />
    <Card>
      <div className="ledger-summary"><div><span>Transactions loaded</span><strong>{rows.length}</strong></div><div><span>Matching filters</span><strong>{filteredRows.length}</strong></div><div><span>Scope</span><strong>All holdings</strong></div></div>
      <div className="activity-filter-bar"><label>Search ticker<input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Ticker"/></label><label>Side<select value={side} onChange={event=>setSide(event.target.value as "all"|"buy"|"sell")}><option value="all">All sides</option><option value="buy">Buy</option><option value="sell">Sell</option></select></label><label>Currency<select value={currency} onChange={event=>setCurrency(event.target.value as "all"|"USD"|"MYR")}><option value="all">All currencies</option><option value="USD">USD</option><option value="MYR">MYR</option></select></label><Button size="small" variant="secondary" onClick={()=>{setSearch("");setSide("all");setCurrency("all")}}>Reset filters</Button></div>
      {state.status === "loading" ? <p className="workspace-feedback">Loading transaction history…</p> : null}
      {state.status === "error" ? <div className="workspace-feedback" role="alert">{state.error}<Button variant="secondary" size="small" onClick={() => setRefresh(value => value + 1)}>Retry</Button></div> : null}
      {state.status === "ready" && rows.length === 0 ? <EmptyState title="No transactions recorded" description="Recorded buys and sells will appear here." /> : null}
      {filteredRows.length > 0 ? <div className="ledger-table-wrap"><table className="ledger-table"><thead><tr><th>Holding / Date</th><th>Side</th><th>Qty</th><th>Price</th><th>Gross value</th><th>Fee</th><th>USD/MYR</th></tr></thead><tbody>{filteredRows.map(row => <TransactionRow key={row.id} row={row} />)}</tbody></table></div> : state.status==="ready"&&rows.length>0?<EmptyState title="No matching transactions" description="Change or reset the activity filters to see more records."/>:null}
      {state.data?.nextCursor ? <div className="ledger-more"><Button variant="secondary" onClick={more} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load older transactions"}</Button></div> : null}
      {state.error && state.status === "ready" ? <p className="workspace-feedback" role="alert">{state.error}</p> : null}
    </Card>
  </section>;
}
