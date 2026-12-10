import type { ComputedReportPosition } from "../../../src/calc/report";
import { Card, SectionHeading } from "../components/ui";
import "./position-diagnostics.css";

const money = (value: number | null | undefined, currency: string) => value == null || !Number.isFinite(value)
  ? "Unavailable" : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 3 }).format(value);
const number = (value: number | null | undefined, decimals = 2) => value == null || !Number.isFinite(value)
  ? "Unavailable" : value.toFixed(decimals);
const pct = (value: number | null | undefined) => value == null || !Number.isFinite(value)
  ? "Unavailable" : (value > 0 ? "+" : "") + value.toFixed(2) + "%";
const label = (value: string | null | undefined) => value ? value.replaceAll("_", " ") : "Unavailable";

export function PositionDiagnosticsPanel({ position }: { position: ComputedReportPosition }) {
  const currency = position.portfolio.currency;
  const bracket = position.bracket;
  const v2 = position.indicatorsV2;
  const sizing = position.sizing;
  const stop = position.stopProtection;
  return <section className="dashboard-section">
    <SectionHeading eyebrow="Risk and evidence" title="Detailed holding diagnostics" description="Full technical, bracket, trailing-stop and position-sizing evidence from the deterministic portfolio report." />
    <Card>
      <div className="position-diagnostics-group">
        <h3>Bracket and target structure</h3>
        <div className="position-diagnostics-grid">
          <div><span>Bracket status</span><strong>{label(bracket.status)}</strong></div>
          <div><span>Level authority</span><strong>{position.levelsAuthority.toUpperCase()}</strong></div>
          <div><span>TP1 reward / risk</span><strong>{number(bracket.riskReward1)}R</strong></div>
          <div><span>TP2 reward / risk</span><strong>{number(bracket.riskReward2)}R</strong></div>
          <div><span>TP1 return vs cost</span><strong>{pct(bracket.takeProfit1PctFromAverageCost)}</strong></div>
          <div><span>TP2 return vs cost</span><strong>{pct(bracket.takeProfit2PctFromAverageCost)}</strong></div>
          <div><span>Stop vs average cost</span><strong>{pct(bracket.stopPctFromAverageCost)}</strong></div>
          <div><span>Stop vs latest close</span><strong>{pct(bracket.stopPctFromLast)}</strong></div>
          <div><span>TP1 target method</span><strong>{label(bracket.takeProfit1Method)}</strong></div>
          <div><span>TP2 target method</span><strong>{label(bracket.takeProfit2Method)}</strong></div>
          <div><span>TP1 reference</span><strong>{money(bracket.takeProfit1Reference,currency)}</strong></div>
          <div><span>TP2 reference</span><strong>{money(bracket.takeProfit2Reference,currency)}</strong></div>
          <div><span>Support</span><strong>{money(bracket.support,currency)}</strong></div>
          <div><span>Resistance</span><strong>{money(bracket.resistance,currency)}</strong></div>
        </div>
        <p className="position-diagnostics-note">{bracket.note}</p>
      </div>
      <div className="position-diagnostics-group">
        <h3>Trailing stop and gain protection</h3>
        <div className="position-diagnostics-grid">
          <div><span>Trailing stop</span><strong>{money(position.trailing?.effectiveStop ?? position.trailingV2?.effectiveStop ?? null,currency)}</strong></div>
          <div><span>Technical stop</span><strong>{money(position.trailing?.technicalStop ?? bracket.stopLoss,currency)}</strong></div>
          <div><span>Gain-lock floor</span><strong>{money(stop.gainLockFloor,currency)}</strong></div>
          <div><span>Distance to stop</span><strong>{money(stop.distanceToStopPerShare,currency)} / {pct(stop.distanceToStopPct)}</strong></div>
          <div><span>Floor-to-stop gap</span><strong>{money(stop.floorToStopGapPerShare,currency)}</strong></div>
          <div><span>Total floor-to-stop gap</span><strong>{money(stop.floorToStopGapTotal,currency)}</strong></div>
          <div><span>Protection status</span><strong>{label(stop.status)}</strong></div>
          <div><span>Stop source</span><strong>{label(position.trailing?.stopSource)}</strong></div>
          <div><span>Trailing reset reason</span><strong>{label(position.trailing?.resetReason ?? position.trailingV2?.resetReason)}</strong></div>
          <div><span>Trailing time-stop flag</span><strong>{position.trailingV2?.timeStopAdvisory ? "Review flagged" : "Not flagged"}</strong></div>
          <div><span>Intraday stop warning</span><strong>{position.trailingV2?.intradayStopBreachPossible ? "Possible breach" : "Not flagged"}</strong></div>
        </div>
        <p className="position-diagnostics-note">Gain-lock and stop-protection comparisons are advisory references. They do not modify the persisted stop or place orders.</p>
      </div>
      <div className="position-diagnostics-group">
        <h3>Evidence quality</h3>
        <div className="position-diagnostics-grid">
          <div><span>Evidence quality</span><strong>{position.evidence.score}/100</strong></div>
          <div><span>Evidence confidence</span><strong>{label(position.evidence.confidence)}</strong></div>
          <div><span>History bars</span><strong>{bracket.barsAvailable}</strong></div>
          <div><span>Technical maturity</span><strong>{label(bracket.maturityStage)}</strong></div>
          <div><span>Technical confidence</span><strong>{label(bracket.confidence)}</strong></div>
          <div><span>Analysis mode</span><strong>{label(bracket.analysisMode)}</strong></div>
        </div>
        <p className="position-diagnostics-note">Evidence quality measures input completeness and quality. It is not a probability of profit or a forecast.</p>
        <details className="position-diagnostics-details" open>
          <summary>Evidence dimensions and limitations</summary>
          {position.evidence.dimensions.map(item=><div className="position-evidence-row" key={item.key}><div><strong>{item.label}</strong><span>{label(item.level)} · {item.points}/{item.maxPoints}</span></div><p>{item.detail}</p><small>{item.provenance.source} · {label(item.provenance.state)} · {item.provenance.detail}</small></div>)}
          {position.evidence.limitations.map((item,index)=><p className="position-diagnostics-note" key={index}>{item}</p>)}
        </details>
      </div>
      <div className="position-diagnostics-group">
        <h3>Extended technical indicators</h3>
        {v2 ? <div className="position-diagnostics-grid">
          <div><span>ADX (14)</span><strong>{number(v2.adx14)}</strong></div>
          <div><span>MACD histogram</span><strong>{number(v2.macd.histogram,4)}</strong></div>
          <div><span>MACD signal</span><strong>{number(v2.macd.signal,4)}</strong></div>
          <div><span>SMA20 slope / ATR</span><strong>{number(v2.sma20SlopeAtr,4)}</strong></div>
          <div><span>Distance from SMA20</span><strong>{number(v2.distanceSma20Atr)} ATR</strong></div>
          <div><span>Distance from SMA60</span><strong>{number(v2.distanceSma60Atr)} ATR</strong></div>
          <div><span>ATR percentile</span><strong>{pct(v2.atrPctPercentile)}</strong></div>
          <div><span>Bollinger width percentile</span><strong>{pct(v2.bbWidthPercentile)}</strong></div>
          <div><span>Volume ratio</span><strong>{number(v2.volumeRatio)}</strong></div>
          <div><span>Up / down volume</span><strong>{number(v2.upDownVolumeRatio)}</strong></div>
          <div><span>Relative strength vs benchmark</span><strong>{pct(v2.relativeStrength60 === null ? null : v2.relativeStrength60 * 100)}</strong></div>
          <div><span>Donchian 20 position</span><strong>{pct(v2.donchian20.position === null ? null : v2.donchian20.position * 100)}</strong></div>
          <div><span>Donchian 55 position</span><strong>{pct(v2.donchian55.position === null ? null : v2.donchian55.position * 100)}</strong></div>
          <div><span>52-week high / low</span><strong>{money(v2.high52Week,currency)} / {money(v2.low52Week,currency)}</strong></div>
          <div><span>Median absolute gap</span><strong>{pct(v2.medianAbsGapPct)}</strong></div>
          <div><span>95th percentile gap</span><strong>{pct(v2.p95AbsGapPct)}</strong></div>
        </div> : <p className="position-diagnostics-note">Extended indicators are unavailable for this report snapshot.</p>}
      </div>
      <div className="position-diagnostics-group">
        <h3>Position sizing and stop exposure</h3>
        {sizing ? <div className="position-diagnostics-grid">
          <div><span>Sizing status</span><strong>{label(sizing.status)}</strong></div>
          <div><span>Risk budget</span><strong>{money(sizing.riskBudget,sizing.riskCurrency)}</strong></div>
          <div><span>Current stop exposure</span><strong>{money(sizing.currentStopExposure,sizing.currency)}</strong></div>
          <div><span>Per-share risk</span><strong>{money(sizing.perShareRisk,sizing.currency)}</strong></div>
          <div><span>Maximum quantity by risk</span><strong>{number(sizing.maximumQuantityByRisk,4)}</strong></div>
          <div><span>Maximum quantity by allocation</span><strong>{number(sizing.maximumQuantityByAllocation,4)}</strong></div>
          <div><span>Maximum allowed quantity</span><strong>{number(sizing.maximumAllowedQuantity,4)}</strong></div>
          <div><span>Maximum additional quantity</span><strong>{number(sizing.maximumAdditionalQuantity,4)}</strong></div>
          <div><span>Recommended additional quantity</span><strong>{number(sizing.recommendedAdditionalQuantity,4)}</strong></div>
          <div><span>Excess quantity</span><strong>{number(sizing.excessQuantity,4)}</strong></div>
        </div> : <p className="position-diagnostics-note">Position sizing is unavailable because one or more required risk, market-data, cash or portfolio inputs are incomplete.</p>}
        {sizing?.reason ? <p className="position-diagnostics-note">{sizing.reason}</p> : null}
      </div>
    </Card>
  </section>;
}
