import { useEffect, useState } from "react";
import type { ActivityResponse, ActivityTransaction } from "../api/contracts";
import { loadActivity } from "../api/activity";
import { Button, Card, EmptyState, SectionHeading, StatusBadge } from "../components/ui";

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
  return <section className="ledger-workspace">
    <SectionHeading eyebrow="06 / Ledger" title="Activity" description="A chronological record of recorded buys and sells across the portfolio." action={<Button variant="secondary" onClick={() => setRefresh(value => value + 1)}>Refresh</Button>} />
    <Card>
      <div className="ledger-summary"><div><span>Transactions loaded</span><strong>{rows.length}</strong></div><div><span>Scope</span><strong>All holdings</strong></div></div>
      {state.status === "loading" ? <p className="workspace-feedback">Loading transaction history…</p> : null}
      {state.status === "error" ? <div className="workspace-feedback" role="alert">{state.error}<Button variant="secondary" size="small" onClick={() => setRefresh(value => value + 1)}>Retry</Button></div> : null}
      {state.status === "ready" && rows.length === 0 ? <EmptyState title="No transactions recorded" description="Recorded buys and sells will appear here." /> : null}
      {rows.length > 0 ? <div className="ledger-table-wrap"><table className="ledger-table"><thead><tr><th>Holding / Date</th><th>Side</th><th>Qty</th><th>Price</th><th>Gross value</th><th>Fee</th><th>USD/MYR</th></tr></thead><tbody>{rows.map(row => <TransactionRow key={row.id} row={row} />)}</tbody></table></div> : null}
      {state.data?.nextCursor ? <div className="ledger-more"><Button variant="secondary" onClick={more} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load older transactions"}</Button></div> : null}
      {state.error && state.status === "ready" ? <p className="workspace-feedback" role="alert">{state.error}</p> : null}
    </Card>
  </section>;
}
