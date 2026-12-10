import type { ComputedReportPosition } from "../../../src/calc/report";
import { Card, EmptyState, SectionHeading } from "../components/ui";
import "./exit-projection.css";

const money = (value: number | null | undefined, currency: string) => value == null || !Number.isFinite(value)
  ? "Unavailable" : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 3 }).format(value);
const quantity = (value: number) => new Intl.NumberFormat("en-MY", { maximumFractionDigits: 6 }).format(value);
const pct = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? "Unavailable" : value.toFixed(1) + "%";
const pnl = (value: number | null | undefined, currency: string) => value == null || !Number.isFinite(value)
  ? "Unavailable" : (value > 0 ? "+" : "") + money(value, currency);

export function ExitProjectionPanel({ position }: { position: ComputedReportPosition }) {
  const currency = position.portfolio.currency;
  const plan = position.exitPlan ?? null;
  const projection = plan?.projection ?? null;
  return <section className="dashboard-section">
    <SectionHeading eyebrow="Exit planning" title="Projected exit outcomes" description="Deterministic average-cost scenarios using the current TP1, TP2 and protective stop. TP2 assumes TP1 has filled first." />
    <Card>
      {position.assetType === "mmf" || !position.sellable
        ? <EmptyState title="Exit ladder not applicable" description="This instrument is not eligible for equity-style partial exit planning." />
        : !plan?.configured
          ? <EmptyState title="Partial exit sizing unavailable" description={plan?.decision.reason ?? "A clean target ladder or verified trading increment is required before TP allocations can be calculated."} />
          : <div className="exit-projection-wrap">
            <div className="exit-projection-summary">
              <div><span>TP1 allocation</span><strong>{pct(plan.tp1ActualFraction === null ? null : plan.tp1ActualFraction * 100)}</strong><small>{plan.tp1Quantity === null ? "Unavailable" : quantity(plan.tp1Quantity) + " units"}</small></div>
              <div><span>Remaining after TP1</span><strong>{plan.tp1Remaining === null ? "Unavailable" : quantity(plan.tp1Remaining)}</strong><small>{plan.tp1AlreadyFilled ? "TP1 already recorded" : "Held for TP2"}</small></div>
              <div><span>TP2 allocation</span><strong>{pct(projection?.tp2.sellPctOfCurrent)}</strong><small>{plan.tp2QuantityAfterTp1 === null ? "Unavailable" : quantity(plan.tp2QuantityAfterTp1) + " units · after TP1"}</small></div>
              <div><span>Combined P/L at TP2</span><strong>{pnl(projection?.tp2CumulativeNetPnl,currency)}</strong><small>Gross {pnl(projection?.tp2CumulativeGrossPnl,currency)} · fees {money(projection?.tp2CumulativeEstimatedFees ?? null,currency)}</small></div>
            </div>
            <div className="activity-table-wrap">
              <table className="activity-table exit-projection-table">
                <thead><tr><th>Scenario</th><th>Price</th><th>Units</th><th>Sell %</th><th>Gross P/L</th><th>Est. fees</th><th>Net P/L</th></tr></thead>
                <tbody>
                  {([
                    ["TP1", position.bracket.takeProfit1, projection?.tp1],
                    ["TP2 after TP1", position.bracket.takeProfit2, projection?.tp2],
                    ["Stop", position.bracket.stopLoss, projection?.stop],
                  ] as const).map(([label, price, leg]) => <tr key={label}>
                    <td><strong>{label}</strong></td><td>{money(price,currency)}</td>
                    <td>{leg?.quantity == null ? "Unavailable" : quantity(leg.quantity)}</td>
                    <td>{pct(leg?.sellPctOfCurrent)}</td>
                    <td>{pnl(leg?.grossPnl,currency)}</td>
                    <td>{leg?.estimatedFees ? money(leg.estimatedFees.totalKnownFees,leg.estimatedFees.currency) + (leg.estimatedFees.completeness === "partial" ? " · partial" : "") : "Unavailable"}</td>
                    <td>{pnl(leg?.netPnl,currency)}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
            <div className="exit-projection-notes">
              <p>{projection?.note ?? "Projected P/L is calculated by the Worker, not by AI."}</p>
              {plan.notes.map((note,index)=><small key={index}>{note}</small>)}
              {projection?.tp2.sellPctOfRemaining != null ? <small>TP2 is {pct(projection.tp2.sellPctOfRemaining)} of the post-TP1 remainder, and {pct(projection.tp2.sellPctOfCurrent)} of the currently recorded holding.</small> : null}
              <small>Hypothetical gross and net P/L are measured against the current average cost. Net P/L deducts estimated sell fees. A US net estimate is withheld if the required USD/MYR stamp-duty conversion is unavailable. This is a read-only scenario, not an order.</small>
            </div>
          </div>}
    </Card>
  </section>;
}
