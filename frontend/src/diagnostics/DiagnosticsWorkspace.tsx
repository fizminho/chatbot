import { useEffect, useState } from "react";
import { acknowledgeDecisionTriggers, loadDecisionReadiness, loadDecisionTriggers, loadDiagnostics, runDecisionBackfill } from "../api/diagnostics";
import type { DecisionReadinessResponse, DecisionTriggersResponse, DiagnosticsResponse } from "../api/diagnostics";
import { Button, Card, EmptyState, SectionHeading, StatusBadge } from "../components/ui";

type Load<T> = { status: "loading" | "ready" | "error"; data?: T; error?: string };
const stamp = (value?: string) => value ? new Date(value).toLocaleString("en-MY") : "Not supplied";
function PanelStatus({ state }: { state: Load<unknown> }) {
  return <StatusBadge tone={state.status === "ready" ? "positive" : state.status === "error" ? "negative" : "neutral"}>{state.status}</StatusBadge>;
}
export function DiagnosticsWorkspace() {
  const [schema, setSchema] = useState<Load<DiagnosticsResponse>>({ status: "loading" });
  const [readiness, setReadiness] = useState<Load<DecisionReadinessResponse>>({ status: "loading" });
  const [triggers, setTriggers] = useState<Load<DecisionTriggersResponse>>({ status: "loading" });
  const [refresh, setRefresh] = useState(0);
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setSchema({ status: "loading" }); setReadiness({ status: "loading" }); setTriggers({ status: "loading" });
    loadDiagnostics(controller.signal).then(data => setSchema({ status: "ready", data })).catch(reason => { if (!controller.signal.aborted) setSchema({ status: "error", error: reason instanceof Error ? reason.message : "Diagnostics unavailable." }); });
    loadDecisionReadiness(controller.signal).then(data => setReadiness({ status: "ready", data })).catch(reason => { if (!controller.signal.aborted) setReadiness({ status: "error", error: reason instanceof Error ? reason.message : "Decision readiness unavailable." }); });
    loadDecisionTriggers(controller.signal).then(data => setTriggers({ status: "ready", data })).catch(reason => { if (!controller.signal.aborted) setTriggers({ status: "error", error: reason instanceof Error ? reason.message : "Decision triggers unavailable." }); });
    return () => controller.abort();
  }, [refresh]);
  async function acknowledge() {
    if (!window.confirm("Mark all currently active decision triggers as seen? This does not clear or resolve them.")) return;
    setAction("ack"); setError("");
    try { await acknowledgeDecisionTriggers(); setRefresh(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not acknowledge triggers."); }
    finally { setAction(""); }
  }
  async function backfill() {
    if (!window.confirm("Run the measurement-only decision outcome backfill now? This refreshes the portfolio report first and may use market-data requests. It does not change decisions.")) return;
    setAction("backfill"); setError("");
    try { await runDecisionBackfill(); setRefresh(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Decision backfill failed."); }
    finally { setAction(""); }
  }
  const tables = schema.data?.database?.tables ?? [];
  const active = triggers.data?.active ?? [];
  const unseen = triggers.data?.triggeredSinceLastLook ?? [];
  return <section className="tools-workspace">
    <SectionHeading eyebrow="09 / System health" title="Diagnostics" description="Worker deployment, database schema readiness and deterministic decision monitoring." action={<Button variant="secondary" onClick={() => setRefresh(value => value + 1)}>Refresh</Button>} />
    <Card>
      <div className="tools-panel-heading"><div><h3>Worker and database</h3><p className="muted">Read-only readiness checks from the live Worker.</p></div><PanelStatus state={schema} /></div>
      {schema.status === "loading" ? <p className="workspace-feedback">Checking Worker and schema…</p> : null}
      {schema.status === "error" ? <p className="workspace-error" role="alert">{schema.error}</p> : null}
      {schema.data ? <>
        <div className="tools-facts"><div><span>Worker version</span><strong>{schema.data.workerVersion}</strong></div><div><span>Deployment ID</span><strong>{schema.data.deployment?.versionId ?? "Not supplied"}</strong></div><div><span>Checked</span><strong>{stamp(schema.data.checkedAt)}</strong></div><div><span>Schema status</span><strong>{schema.data.database?.ready ? "All required tables ready" : schema.data.status}</strong></div></div>
        <div className="tools-table-wrap"><table className="tools-table"><thead><tr><th>Database table</th><th>Status</th><th>Missing fields</th></tr></thead><tbody>{tables.map(row => <tr key={row.table}><td>{row.table}</td><td><StatusBadge tone={row.ready ? "positive" : "negative"}>{row.ready ? "Ready" : "Incomplete"}</StatusBadge></td><td>{row.missingTable ? "Table missing" : row.missingColumns.join(", ") || "None"}</td></tr>)}</tbody></table></div>
      </> : null}
    </Card>
    <Card>
      <div className="tools-panel-heading"><div><h3>Decision measurement readiness</h3><p className="muted">Outcome journal status. Measurement-only, not a trading signal.</p></div><PanelStatus state={readiness} /></div>
      {readiness.data ? <div className="tools-facts"><div><span>Worker version</span><strong>{readiness.data.workerVersion}</strong></div><div><span>Policy version</span><strong>{readiness.data.policyVersion}</strong></div><div><span>Mode</span><strong>{readiness.data.mode}</strong></div><div><span>Measurement only</span><strong>{readiness.data.measurementOnly ? "Yes" : "No"}</strong></div></div> : null}
      {readiness.error ? <p className="workspace-error" role="alert">{readiness.error}</p> : null}
      <p className="tools-hint">The manual backfill refreshes the normal report/cache path before resolving eligible forward outcomes. It does not change V1/V2 decision logic or active recommendations.</p>
      <div className="tools-actions"><Button variant="secondary" onClick={backfill} disabled={!!action}>{action === "backfill" ? "Running…" : "Run measurement backfill"}</Button></div>
    </Card>
    <Card>
      <div className="tools-panel-heading"><div><h3>Decision monitoring triggers</h3><p className="muted">Review conditions are not trade orders. Acknowledging marks them seen, it does not resolve them.</p></div><PanelStatus state={triggers} /></div>
      {triggers.data ? <>
        <div className="tools-facts"><div><span>Unseen triggers</span><strong>{unseen.length}</strong></div><div><span>Active triggers</span><strong>{active.length}</strong></div><div><span>Recent history</span><strong>{triggers.data.recent.length}</strong></div><div><span>Checked</span><strong>{stamp(triggers.data.checkedAt)}</strong></div></div>
        {active.length ? <div className="tools-trigger-list">{active.map((item,index) => <article key={String(item.id ?? index)}><div><strong>{String(item.ticker ?? "Portfolio")}</strong><StatusBadge>{String(item.status ?? "active")}</StatusBadge></div><p>{String(item.condition ?? item.trigger_key ?? "Review condition")}</p><small>{String(item.level ?? "No numeric level")} · First seen {stamp(String(item.first_seen_at ?? ""))}</small></article>)}</div> : <EmptyState title="No active triggers" description="No active decision-monitoring conditions were returned." />}
        <div className="tools-actions"><Button variant="secondary" onClick={acknowledge} disabled={!unseen.length || !!action}>{action === "ack" ? "Acknowledging…" : "Mark unseen triggers as seen"}</Button></div>
        <p className="tools-hint">{triggers.data.note}</p>
      </> : null}
      {triggers.error ? <p className="workspace-error" role="alert">{triggers.error}</p> : null}
    </Card>
    {error ? <p className="workspace-error" role="alert">{error}</p> : null}
  </section>;
}
