import { useState } from "react";
import type { ComputedReportPosition } from "../../../src/calc/report";
import type { CreateHoldingInput, UpdateHoldingMetadataInput } from "../api/holdings";
import { createHolding, deleteHolding, updateHoldingMetadata, updateHoldingNav } from "../api/holdings";
import { Button, Card, SectionHeading, StatusBadge } from "../components/ui";

type Pending =
  | { kind: "create"; input: CreateHoldingInput }
  | { kind: "edit"; ticker: string; input: UpdateHoldingMetadataInput; summary: string[] }
  | { kind: "nav"; ticker: string; price: number }
  | { kind: "delete"; ticker: string };

type Feedback = { tone: "positive" | "negative"; message: string } | null;

const TICKER_PATTERN = /^[A-Z0-9.^_-]{1,24}$/;

export function HoldingManager({
  positions, selectedTicker, onChanged,
}: {
  positions: ComputedReportPosition[];
  selectedTicker: string;
  onChanged: () => void;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);

  const [ticker, setTicker] = useState("");
  const [name, setName] = useState("");
  const [assetType, setAssetType] = useState<CreateHoldingInput["assetType"]>("equity");
  const [currency, setCurrency] = useState<CreateHoldingInput["currency"]>("MYR");

  const [editName, setEditName] = useState("");
  const [volClass, setVolClass] = useState<"unchanged" | "low" | "normal" | "high">("unchanged");
  const [navPrice, setNavPrice] = useState("");

  const selected = positions.find(item => item.portfolio.ticker === selectedTicker) ?? null;
  const isMmf = selected?.assetType === "mmf";
  const emptyDraft = selected !== null && Number(selected.portfolio.quantity) === 0;

  function resetTo(form: "create" | "details") {
    setPending(null);
    if (form === "create") {
      setTicker("");
      setName("");
      setAssetType("equity");
      setCurrency("MYR");
    } else {
      setEditName("");
      setVolClass("unchanged");
      setNavPrice("");
    }
  }

  function reviewCreate() {
    setFeedback(null);
    const normalized = ticker.trim().toUpperCase();
    const instrument = name.trim();
    if (!TICKER_PATTERN.test(normalized)) {
      setFeedback({ tone: "negative", message: "Enter a ticker using letters, numbers and . ^ _ - only." });
      return;
    }
    if (!instrument || instrument.length > 120) {
      setFeedback({ tone: "negative", message: "Enter an instrument name up to 120 characters." });
      return;
    }
    setPending({ kind: "create", input: { ticker: normalized, name: instrument, assetType, currency } });
  }

  function reviewEdit() {
    setFeedback(null);
    if (!selected) return;
    const input: UpdateHoldingMetadataInput = {};
    const summary: string[] = [];
    if (editName.trim()) {
      input.name = editName.trim();
      summary.push("Name → " + editName.trim());
    }
    if (volClass !== "unchanged") {
      input.volClass = volClass;
      summary.push("Volatility class → " + volClass);
    }
    if (!summary.length) {
      setFeedback({ tone: "negative", message: "Enter at least one metadata change." });
      return;
    }
    setPending({ kind: "edit", ticker: selected.portfolio.ticker, input, summary });
  }

  function reviewNav() {
    setFeedback(null);
    if (!selected) return;
    const price = Number(navPrice);
    if (!Number.isFinite(price) || price <= 0) {
      setFeedback({ tone: "negative", message: "Enter a valid NAV greater than zero." });
      return;
    }
    setPending({ kind: "nav", ticker: selected.portfolio.ticker, price });
  }

  async function confirm() {
    if (!pending || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (pending.kind === "create") {
        const result = await createHolding(pending.input);
        setPending(null);
        resetTo("create");
        setFeedback({ tone: "positive", message: result.message });
        onChanged();
      } else if (pending.kind === "edit") {
        const result = await updateHoldingMetadata(pending.ticker, pending.input);
        setPending(null);
        resetTo("details");
        setFeedback({ tone: "positive", message: result.message });
        onChanged();
      } else if (pending.kind === "nav") {
        const result = await updateHoldingNav(pending.ticker, pending.price);
        setPending(null);
        setNavPrice("");
        setFeedback({ tone: "positive", message: result.message });
        onChanged();
      } else {
        const result = await deleteHolding(pending.ticker);
        setPending(null);
        setFeedback({ tone: "positive", message: result.message });
        onChanged();
      }
    } catch (reason) {
      setFeedback({ tone: "negative", message: reason instanceof Error ? reason.message : "The portfolio change could not be saved." });
    } finally {
      setBusy(false);
    }
  }

  const confirmation = pending ? (
    <div className="holding-review" role="group" aria-label="Confirm portfolio change">
      <p className="eyebrow">CONFIRM THIS ACTION</p>
      <ul className="holding-review-list">
        {pending.kind === "create" ? (
          <>
            <li><span>Ticker</span><strong>{pending.input.ticker}</strong></li>
            <li><span>Name</span><strong>{pending.input.name}</strong></li>
            <li><span>Asset type</span><strong>{pending.input.assetType}</strong></li>
            <li><span>Currency</span><strong>{pending.input.currency}</strong></li>
            <li><span>Yahoo symbol</span><strong>Detected by the Worker</strong></li>
          </>
        ) : pending.kind === "edit" ? (
          pending.summary.map(line => <li key={line}><span>{pending.ticker}</span><strong>{line}</strong></li>)
        ) : pending.kind === "nav" ? (
          <li><span>{pending.ticker} NAV per unit</span><strong>{pending.price}</strong></li>
        ) : (
          <li><span>{pending.ticker}</span><strong>Delete this empty holding draft</strong></li>
        )}
      </ul>
      <p className="holding-review-warning">
        {pending.kind === "delete"
          ? "Only an empty holding draft with no transaction, cash or monitoring history can be deleted. Portfolio records cannot be restored from this form."
          : "This updates your portfolio records and cannot be undone from this form. If the connection fails during submission, check Holdings and Activity before trying again."}
      </p>
      <div className="holding-review-actions">
        <Button variant="primary" onClick={confirm} disabled={busy}>{busy ? "Saving…" : "Confirm and save"}</Button>
        <Button variant="secondary" onClick={() => setPending(null)} disabled={busy}>Back</Button>
      </div>
    </div>
  ) : null;

  return (
    <section id="manage-holdings" className="dashboard-section">
      <SectionHeading
        eyebrow="04 / Portfolio maintenance"
        title="Manage holdings"
        description="Create instruments, update MMF NAV and edit metadata. Quantity and average cost are never edited here: they change only through recorded transactions."
      />

      {feedback ? <p className="trade-message" data-tone={feedback.tone} role={feedback.tone === "negative" ? "alert" : "status"}>{feedback.message}</p> : null}

      <div className="manage-holdings-grid">
        <Card>
          <div className="holding-detail-heading">
            <div><p className="eyebrow">NEW HOLDING</p><h3>Add a position</h3></div>
            <StatusBadge tone="info">Review required</StatusBadge>
          </div>
          {pending?.kind === "create" ? confirmation : (
            <>
              <div className="trade-form-grid">
                <label>Ticker<input value={ticker} onChange={event => setTicker(event.target.value)} placeholder="e.g. 0480 or AAPL" /></label>
                <label>Instrument name<input value={name} onChange={event => setName(event.target.value)} placeholder="Full instrument name" /></label>
                <label>Asset type
                  <select value={assetType} onChange={event => setAssetType(event.target.value as CreateHoldingInput["assetType"])}>
                    <option value="equity">Equity</option><option value="etf">ETF</option><option value="mmf">Money market fund</option>
                  </select>
                </label>
                <label>Currency
                  <select value={currency} onChange={event => setCurrency(event.target.value as CreateHoldingInput["currency"])}>
                    <option value="MYR">MYR</option><option value="USD">USD</option>
                  </select>
                </label>
              </div>
              <p className="trade-assumptions">Yahoo Finance symbols are detected automatically by the Worker for Bursa Malaysia instruments. Bursa symbols that cannot be matched are rejected instead of being guessed.</p>
              <div className="trade-actions"><Button variant="primary" onClick={reviewCreate}>Review</Button></div>
            </>
          )}
        </Card>

        <Card>
          <div className="holding-detail-heading">
            <div><p className="eyebrow">SELECTED HOLDING</p><h3>{selected ? selected.portfolio.ticker : "No holding selected"}</h3></div>
            {selected ? <StatusBadge>{selected.assetType.toUpperCase()}</StatusBadge> : null}
          </div>
          {!selected ? (
            <p className="trade-assumptions">Select a holding from the list above to update its NAV, edit its details or delete an empty draft.</p>
          ) : pending && pending.kind !== "create" ? confirmation : (
            <>
              <div className="trade-form-grid">
                <label>New instrument name (optional)<input value={editName} onChange={event => setEditName(event.target.value)} placeholder={selected.name} /></label>
                <label>Volatility class
                  <select value={volClass} onChange={event => setVolClass(event.target.value as typeof volClass)}>
                    <option value="unchanged">Keep current</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option>
                  </select>
                </label>
                {isMmf ? <label>NAV per unit<input inputMode="decimal" type="number" min="0" step="any" value={navPrice} onChange={event => setNavPrice(event.target.value)} placeholder="Manual NAV" /></label> : null}
              </div>
              <div className="trade-actions">
                <Button variant="secondary" onClick={reviewEdit}>Review details change</Button>
                {isMmf ? <Button variant="secondary" onClick={reviewNav} disabled={!navPrice}>Review NAV update</Button> : null}
                {emptyDraft ? <Button variant="danger" onClick={() => { setFeedback(null); setPending({ kind: "delete", ticker: selected.portfolio.ticker }); }}>Delete empty draft</Button> : null}
              </div>
              {!isMmf ? <p className="trade-assumptions">NAV updates apply only to money market funds. Equities and ETFs use market prices.</p> : null}
              {!emptyDraft ? <p className="trade-assumptions">This holding has a non-zero quantity, so it cannot be deleted. Record a sell transaction to close it; the holding and its history are retained.</p> : null}
            </>
          )}
        </Card>
      </div>
    </section>
  );
}
