import { useState } from "react";
import { confirmImport, confirmRestore, exportPortfolioBackup, previewImport, previewRestore } from "../api/portfolio-data";
import type { ImportPosition, ImportPreview, RestorePreview } from "../api/portfolio-data";
import { Button, Card, EmptyState, SectionHeading, StatusBadge } from "../components/ui";
import "../workspace-parity.css";

function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === ",") { row.push(cell.trim()); cell = ""; }
    else if (char === "\n") { row.push(cell.trim()); if (row.some(value => value.length)) rows.push(row); row = []; cell = ""; }
    else if (char !== "\r") cell += char;
  }
  row.push(cell.trim()); if (row.some(value => value.length)) rows.push(row);
  if (quoted) throw new Error("The CSV contains an unclosed quoted field.");
  return rows;
}
function parsePositionCsv(text: string): ImportPosition[] {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("The CSV needs a header row and at least one holding row.");
  const headers = rows[0].map(value => value.replace(/^\uFEFF/, "").trim().toLowerCase());
  const required = ["ticker", "name", "assettype", "currency"];
  const missing = required.filter(key => !headers.includes(key));
  if (missing.length) throw new Error("Missing CSV columns: " + missing.join(", ") + ". Required: ticker, name, assetType, currency.");
  const index = (key: string) => headers.indexOf(key);
  return rows.slice(1).map((values, rowIndex) => {
    const get = (key: string) => index(key) < 0 ? "" : values[index(key)] ?? "";
    const assetType = (get("assettype") || "equity").toLowerCase();
    const currency = get("currency").toUpperCase();
    const volClass = (get("volclass") || "normal").toLowerCase();
    if (!["equity", "etf", "mmf"].includes(assetType)) throw new Error("Row " + (rowIndex + 2) + ": assetType must be equity, etf or mmf.");
    if (!["MYR", "USD"].includes(currency)) throw new Error("Row " + (rowIndex + 2) + ": currency must be MYR or USD.");
    if (!["low", "normal", "high"].includes(volClass)) throw new Error("Row " + (rowIndex + 2) + ": volClass must be low, normal or high.");
    const row: ImportPosition = { ticker: get("ticker").toUpperCase(), name: get("name"), assetType: assetType as ImportPosition["assetType"], currency: currency as ImportPosition["currency"], volClass: volClass as ImportPosition["volClass"] };
    if (get("yahoosymbol")) row.yahooSymbol = get("yahoosymbol").toUpperCase();
    return row;
  });
}
const template = "ticker,name,assetType,currency,yahooSymbol,volClass\n";
export function PortfolioDataWorkspace() {
  const [positions, setPositions] = useState<ImportPosition[]>([]);
  const [importPreviewData, setImportPreviewData] = useState<ImportPreview | null>(null);
  const [backup, setBackup] = useState<unknown>(null);
  const [restorePreviewData, setRestorePreviewData] = useState<RestorePreview | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function readImport(file?: File) {
    setError(""); setNotice(""); setImportPreviewData(null); setPositions([]);
    if (!file) return;
    try {
      const parsed = parsePositionCsv(await file.text());
      if (parsed.length > 50) throw new Error("Import is limited to 50 positions per run.");
      setBusy("import-preview");
      const result = await previewImport(parsed);
      setPositions(parsed); setImportPreviewData(result);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "CSV preview failed."); }
    finally { setBusy(""); }
  }
  async function submitImport() {
    if (!importPreviewData?.valid || !positions.length || busy) return;
    if (!window.confirm("Import " + positions.length + " zero-quantity position drafts? Existing tickers will not be overwritten.")) return;
    setBusy("import-confirm"); setError(""); setNotice("");
    try { const result = await confirmImport(positions); setNotice(result.message); setPositions([]); setImportPreviewData(null); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Import failed. Refresh the preview."); }
    finally { setBusy(""); }
  }
  async function exportBackup() {
    setBusy("export"); setError(""); setNotice("");
    try {
      const blob = await exportPortfolioBackup(), url = URL.createObjectURL(blob), anchor = document.createElement("a");
      anchor.href = url; anchor.download = "sembang-portfolio-backup.json"; anchor.click(); URL.revokeObjectURL(url);
      setNotice("Backup export started. Store the file securely.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Backup export failed."); }
    finally { setBusy(""); }
  }
  async function readRestore(file?: File) {
    setError(""); setNotice(""); setRestorePreviewData(null); setBackup(null); setConfirmation("");
    if (!file) return;
    setBusy("restore-preview");
    try {
      if (file.size > 5_000_000) throw new Error("Backup files must be smaller than 5 MB.");
      const parsed: unknown = JSON.parse(await file.text());
      const result = await previewRestore(parsed);
      setBackup(parsed); setRestorePreviewData(result);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Backup validation failed."); }
    finally { setBusy(""); }
  }
  async function restore() {
    if (!backup || !restorePreviewData?.valid || confirmation !== restorePreviewData.confirmation || busy) return;
    if (!window.confirm("This replaces the current portfolio financial records. Chat history and audit records remain. Continue with restore?")) return;
    setBusy("restore-confirm"); setError(""); setNotice("");
    try {
      const result = await confirmRestore(backup, confirmation);
      setNotice(result.message + " Refreshing the workspace…");
      window.setTimeout(() => window.location.reload(), 900);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Restore failed. The previous portfolio should remain intact."); }
    finally { setBusy(""); }
  }
  function downloadTemplate() {
    const blob = new Blob([template], { type: "text/csv;charset=utf-8" }), url = URL.createObjectURL(blob), anchor = document.createElement("a");
    anchor.href = url; anchor.download = "sembang-position-import-template.csv"; anchor.click(); URL.revokeObjectURL(url);
  }
  return <section className="tools-workspace">
    <SectionHeading eyebrow="11 / Portfolio data" title="Import, export and restore" description="Move position drafts or create a complete backup. Full restore replaces financial records and requires an explicit confirmation phrase." />
    <Card>
      <div className="tools-panel-heading"><div><h3>Export a complete backup</h3><p className="muted">Includes holdings, trades, cash, dividends, settings and portfolio history.</p></div><StatusBadge>JSON backup</StatusBadge></div>
      <p className="tools-warning">Backup files contain private portfolio financial records. Store them securely. Chat history, authentication credentials, API keys and mutation audit records are not included.</p>
      <div className="tools-actions"><Button onClick={exportBackup} disabled={!!busy}>{busy === "export" ? "Preparing backup…" : "Download portfolio backup"}</Button></div>
    </Card>
    <Card>
      <div className="tools-panel-heading"><div><h3>Import new position drafts</h3><p className="muted">CSV import creates zero-quantity positions only. Existing tickers are never overwritten.</p></div><StatusBadge>Up to 50 rows</StatusBadge></div>
      <div className="tools-actions tools-actions-start"><Button variant="secondary" onClick={downloadTemplate}>Download CSV template</Button></div>
      <label className="tools-file">Choose positions CSV<input type="file" accept=".csv,text/csv" onChange={event => void readImport(event.target.files?.[0])} /></label>
      {busy === "import-preview" ? <p className="workspace-feedback">Validating CSV and resolving Bursa symbols…</p> : null}
      {importPreviewData ? <>
        <div className="tools-facts"><div><span>Rows</span><strong>{importPreviewData.rows.length}</strong></div><div><span>New drafts</span><strong>{importPreviewData.createdCount}</strong></div><div><span>Conflicts</span><strong>{importPreviewData.conflicts.length}</strong></div><div><span>Preview</span><strong>{importPreviewData.valid ? "Ready" : "Blocked"}</strong></div></div>
        {importPreviewData.errors.length ? <ul className="tools-notes">{importPreviewData.errors.map(item => <li key={item}>{item}</li>)}</ul> : null}
        <div className="tools-table-wrap"><table className="tools-table"><thead><tr><th>Ticker</th><th>Name</th><th>Type</th><th>Currency</th><th>Yahoo symbol</th></tr></thead><tbody>{importPreviewData.rows.map(row => <tr key={row.ticker}><td>{row.ticker}</td><td>{row.name}</td><td>{row.assetType}</td><td>{row.currency}</td><td>{row.yahooSymbol ?? "Auto / N/A"}</td></tr>)}</tbody></table></div>
        <div className="tools-actions"><Button onClick={submitImport} disabled={!importPreviewData.valid || !!busy}>{busy === "import-confirm" ? "Importing…" : "Confirm import"}</Button></div>
        <p className="tools-hint">Imported positions start with zero quantity and zero average cost. Record purchases from Holdings to establish the transaction ledger.</p>
      </> : <EmptyState title="No CSV selected" description="Download the template, fill in the position details, then preview before importing." />}
    </Card>
    <Card>
      <div className="tools-panel-heading"><div><h3>Restore a complete backup</h3><p className="muted">Replaces current financial records with the selected Sembang backup.</p></div><StatusBadge tone="caution">Destructive</StatusBadge></div>
      <p className="tools-warning">Export a fresh backup first. Restore replaces holdings, trades, cash movements, dividends, settings and portfolio history. Chat history and audit records are retained. The Worker validates the full backup and applies it as an atomic database batch.</p>
      <label className="tools-file">Choose Sembang JSON backup<input type="file" accept=".json,application/json" onChange={event => void readRestore(event.target.files?.[0])} /></label>
      {busy === "restore-preview" ? <p className="workspace-feedback">Validating backup and comparing current records…</p> : null}
      {restorePreviewData ? <>
        <div className="tools-facts">{Object.entries(restorePreviewData.counts).map(([key,value]) => <div key={key}><span>{key}</span><strong>{value}</strong></div>)}</div>
        <div className="tools-facts">{Object.entries(restorePreviewData.current).map(([key,value]) => <div key={key}><span>Current {key}</span><strong>{value}</strong></div>)}</div>
        <p className="tools-warning">{restorePreviewData.warning}</p>
        <label className="tools-confirm">Type {restorePreviewData.confirmation} to confirm<input value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" autoCapitalize="characters" placeholder={restorePreviewData.confirmation} /></label>
        <div className="tools-actions"><Button variant="danger" onClick={restore} disabled={confirmation !== restorePreviewData.confirmation || !!busy}>{busy === "restore-confirm" ? "Restoring…" : "Restore portfolio"}</Button></div>
      </> : <EmptyState title="No backup selected" description="Select a Sembang JSON backup to validate it before the replacement step." />}
    </Card>
    {error ? <p className="workspace-error" role="alert">{error}</p> : null}
    {notice ? <p className="tools-success" role="status">{notice}</p> : null}
  </section>;
}
