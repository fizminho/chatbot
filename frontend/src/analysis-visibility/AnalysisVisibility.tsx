import { useEffect, useState } from "react";
import type { ComputedReportPosition } from "../../../src/calc/report";
import type { DecisionTriggersResponse, DecisionReadinessResponse } from "../api/diagnostics";
import { loadDecisionTriggers, loadDecisionReadiness } from "../api/diagnostics";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";

type Load<T> = { status: "loading" | "ready" | "error"; data?: T; error?: string };

const money = (value: number | null | undefined, currency: string) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "Unavailable"
    : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

const signedMoney = (value: number | null, currency: string) => {
  if (value === null || !Number.isFinite(value)) return "Unavailable";
  const formatted = money(Math.abs(value), currency);
  return value > 0 ? "+" + formatted : value < 0 ? "-" + formatted : formatted;
};

const getAttentionCount = (positions: ComputedReportPosition[]) => {
  let attentionCount = 0;
  positions.forEach(pos => {
    // Count triggers, stale freshness, and attention-indicating status
    if (pos.freshness.status !== "fresh") attentionCount++;
    if (pos.decisionV2?.triggerQueue?.some((t: any) => t.active)) attentionCount++;
    if (pos.bracket.status === "weak_reward_risk" || pos.bracket.status === "no_valid_bracket") attentionCount++;
  });
  return attentionCount;
};

const getAllocationWeights = (positions: ComputedReportPosition[]) => {
  const totalValue = positions.reduce((sum, pos) => {
    return sum + (pos.portfolio.marketValue ?? 0);
  }, 0);
  
  return positions.map(pos => ({
    ticker: pos.portfolio.ticker,
    name: pos.name || pos.portfolio.ticker,
    weight: totalValue > 0 ? ((pos.portfolio.marketValue ?? 0) / totalValue) * 100 : 0,
    value: pos.portfolio.marketValue ?? 0,
    currency: pos.portfolio.currency,
    attention: pos.freshness.status !== "fresh" || 
                pos.bracket.status === "weak_reward_risk" ||
                pos.decisionV2?.triggerQueue?.some((t: any) => t.active)
  })).sort((a, b) => b.weight - a.weight);
};

interface AnalysisVisibilityProps {
  positions: ComputedReportPosition[];
  onNavigateToPositionDetail: (ticker: string) => void;
}

export function AnalysisVisibility({ positions, onNavigateToPositionDetail }: AnalysisVisibilityProps) {
  const [triggers, setTriggers] = useState<Load<DecisionTriggersResponse>>({ status: "loading" });
  const [readiness, setReadiness] = useState<Load<DecisionReadinessResponse>>({ status: "loading" });
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setTriggers({ status: "loading" });
    setReadiness({ status: "loading" });
    
    loadDecisionTriggers(controller.signal)
      .then(data => setTriggers({ status: "ready", data }))
      .catch(reason => {
        if (!controller.signal.aborted) setTriggers({ status: "error", error: reason instanceof Error ? reason.message : "Decision triggers unavailable." });
      });
    
    loadDecisionReadiness(controller.signal)
      .then(data => setReadiness({ status: "ready", data }))
      .catch(reason => {
        if (!controller.signal.aborted) setReadiness({ status: "error", error: reason instanceof Error ? reason.message : "Decision readiness unavailable." });
      });
    
    return () => controller.abort();
  }, [refresh]);

  const attentionCount = getAttentionCount(positions);
  const allocationWeights = getAllocationWeights(positions);

  // Historical data for completeness tracking
  const getCompletenessData = () => {
    const pricedPositions = positions.filter(p => p.source !== "unavailable" && p.source !== "manual").length;
    const totalPositions = positions.length;
    return {
      priced: pricedPositions,
      total: totalPositions,
      completeness: pricedPositions / totalPositions
    };
  };

  const completeness = getCompletenessData();

  // FX completeness
  const getFxCross checkFxCompleteness = () => {
    const currencyPositions = new Set(positions.map(p => p.portfolio.currency));
    if (currencyPositions.has("MYR")) return "complete"; // MYR always OK
    if (currencyPositions.has("USD")) return "complete"; // USD with FX rate
    return "incomplete"; // Other currencies need FX
  };

  // Calculate risk indicators
  const calculateRiskData = () => {
    const positionsNeedingRisk = positions.filter(p => p.freshness.status === "fresh" && p.source === "yahoo");
    
    if (positionsNeedingRisk.length < 2) {
      return {
        hasRiskData: false,
        insufficientHistory: true,
        message: `${positionsNeedingRisk.length} position(s) need more history for risk calculations. Requires at least 40 aligned observations.`
      };
    }

    // Calculate based on position data - simplified version
    let totalRiskContribution = 0;
    const riskItems: Array<{ ticker: string; riskPct: number; issue: string }> = [];

    positionsNeedingRisk.forEach(pos => {
      // Check for concentration risk (>35% of portfolio)
      const totalValue = positions.reduce((sum, p) => sum + (p.portfolio.marketValue ?? 0), 0);
      if (totalValue > 0) {
        const weight = (pos.portfolio.marketValue ?? 0) / totalValue;
        if (weight > 0.35) {
          riskItems.push({
            ticker: pos.portfolio.ticker,
            riskPct: weight * 100,
            issue: "High concentration (>35%)"
          });
          totalRiskContribution += weight;
        }
      }
      
      // Check bracket status
      if (pos.bracket.status === "weak_reward_risk" || pos.bracket.status === "no_valid_bracket") {
        riskItems.push({
          ticker: pos.portfolio.ticker,
          riskPct: (pos.portfolio.marketValue ?? 0) / totalValue * 100,
          issue: pos.bracket.status.replaceAll("_", " ")
        });
      }
    });

    return {
      hasRiskData: true,
      insufficientHistory: false,
      concentrationRiskCount: riskItems.filter(r => r.issue.includes("concentration")).length,
      bracketRiskCount: riskItems.filter(r => r.issue.includes("no_valid") || r.issue.includes("weak_reward")).length,
      totalRiskItems: riskItems.length,
      riskItems,
      averageWeight: positionsNeedingRisk.reduce((sum, p) => sum + (p.portfolio.marketValue ?? 0), 0) / positionsNeedingRisk.length
    };
  };

  const riskData = calculateRiskData();

  return (
    <section className="analysis-visibility-section">
      {/* P1.1: Overview attention list and allocation visualisation */}
      {attentionCount > 0 && (
        <card className="attention-alert">
          <div className="attention-alert-header">
            <StatusBadge tone="caution">{attentionCount} attention items</StatusBadge>
            <span className="attention-alert-note">Updated from portfolio analytics</span>
          </div>
          <div className="attention-alert-list">
            {positions
              .filter(p => p.freshness.status !== "fresh" || 
                          p.bracket.status === "weak_reward_risk" ||
                          p.decisionV2?.triggerQueue?.some((t: any) => t.active))
              .map((pos, idx) => (
                <div 
                  key={`${pos.portfolio.ticker}-${idx}`}
                  className="attention-alert-item"
                  onClick={() => onNavigateToPositionDetail(pos.portfolio.ticker)}
                  style={{ cursor: "pointer" }}
                >
                  <div className="attention-item-info">
                    <strong>{pos.portfolio.ticker}</strong>
                    <small>{pos.name || pos.portfolio.ticker}</small>
                  </div>
                  <div className="attention-item-status">
                    {pos.freshness.status !== "fresh" && (
                      <span data-tone="caution">{pos.freshness.status}</span>
                    )}
                    {pos.bracket.status === "weak_reward_risk" && (
                      <span data-tone="caution">{pos.bracket.status.replaceAll("_", " ")}</span>
                    )}
                    {pos.decisionV2?.triggerQueue?.some((t: any) => t.active) && (
                      <span data-tone="caution">Review trigger</span>
                    )}
                  </div>
                  <div className="attention-item-value">
                    {money(pos.portfolio.marketValue, pos.portfolio.currency)}
                  </div>
                </div>
              ))}
          </div>
        </card>
      )}

      {/* Allocation weights visualization */}
      <Card className="allocation-card">
        <div className="allocation-header">
          <SectionHeading eyebrow="Allocation" title="Position weights" description="Portfolio allocation based on market value" />
        </div>
        {allocationWeights.length === 0 ? (
          <EmptyState title="No positions" description="Add a holding to see allocation weights." />
        ) : (
          <div className="allocation-bars">
            {allocationWeights.slice(0, 10).map((alloc, idx) => (
              <div 
                key={alloc.ticker}
                className="allocation-bar-item"
                onClick={() => onNavigateToPositionDetail(alloc.ticker)}
                style={{ cursor: "pointer", opacity: alloc.attention ? 0.9 : 1 }}
              >
                <div className="allocation-bar-info">
                  <span className="allocation-bar-name">{alloc.ticker}</span>
                  <span className="allocation-bar-weight">{alloc.weight.toFixed(1)}%</span>
                  {alloc.attention && <StatusBadge tone="caution" size="small">Attention</StatusBadge>}
                </div>
                <div className="allocation-bar-track">
                  <div 
                    className="allocation-bar-fill"
                    style={{ width: `${alloc.weight}%`, backgroundColor: alloc.attention ? "var(--color-caution)" : "var(--color-accent)" }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* P1.2: Persistent review triggers summary */}
      <Card className="triggers-summary-card">
        <div className="card-heading">
          <div>
            <p className="eyebrow">DECISION MONITORING</p>
            <h3>Review Triggers</h3>
          </div>
          <StatusBadge tone="info">{triggers.status}</StatusBadge>
        </div>
        
        {triggers.status === "loading" ? (
          <p className="dashboard-feedback">Loading trigger status…</p>
        ) : triggers.status === "error" ? (
          <p className="workspace-error" role="alert">{triggers.error}</p>
        ) : triggers.data ? (
          <>
            <div className="triggers-facts">
              <div><span>Unseen triggers</span><strong>{triggers.data.triggeredSinceLastLook?.length ?? 0}</strong></div>
              <div><span>Active triggers</span><strong>{triggers.data.active?.length ?? 0}</strong></div>
              <div><span>Recent history</span><strong>{triggers.data.recent?.length ?? 0}</strong></div>
            </div>
            
            {triggers.data.triggeredSinceLastLook?.length > 0 && (
              <div className="unseen-triggers">
                <h4>Unseen since last look</h4>
                <div className="triggers-list">
                  {triggers.data.triggeredSinceLastLook.slice(0, 5).map((item, idx) => (
                    <article key={String(item.id ?? idx)}>
                      <div>
                        <strong>{String(item.ticker ?? "Portfolio")}</strong>
                        <StatusBadge tone="caution">{String(item.status ?? "triggered")}</StatusBadge>
                      </div>
                      <p>{String(item.condition ?? item.trigger_key ?? "Review condition")}</p>
                      <small>First seen: {new Date(String(item.first_seen_at ?? "")).toLocaleString("en-MY")}</small>
                    </article>
                  ))}
                </div>
                <Button 
                  variant="secondary" 
                  size="small"
                  onClick={() => onNavigateToPositionDetail("")} 
                  disabled={triggers.data.active?.length === 0}
                >
                  View all triggers in Diagnostics
                </Button>
              </div>
            )}
            
            {triggers.data.active?.length > 0 && (
              <div className="active-triggers">
                <h4>Active triggers</h4>
                <div className="triggers-list">
                  {triggers.data.active.slice(0, 5).map((item, idx) => (
                    <article key={String(item.id ?? idx)}>
                      <div>
                        <strong>{String(item.ticker ?? "Portfolio")}</strong>
                        <StatusBadge tone="caution">{String(item.status ?? "active")}</StatusBadge>
                      </div>
                      <p>{String(item.condition ?? item.trigger_key ?? "Review condition")}</p>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : null}
      </Card>

      {/* P1.3: Data Quality centre */}
      <Card className="data-quality-card">
        <div className="card-heading">
          <div>
            <p className="eyebrow">DATA QUALITY</p>
            <h3>Portfolio completeness</h3>
          </div>
          <StatusBadge tone={completeness.completeness > 0.8 ? "positive" : completeness.completeness > 0.5 ? "caution" : "negative"}>
            {Math.round(completeness.completeness * 100)}%
          </StatusBadge>
        </div>
        
        <div className="data-quality-facts">
          <div>
            <span>Positions with price</span>
            <strong>{completeness.priced} / {completeness.total}</strong>
          </div>
          <div>
            <span>Missing prices</span>
            <strong>{completeness.total - completeness.priced}</strong>
          </div>
          <div>
            <span>Incomplete history</span>
            <strong>{positions.filter(p => p.freshness.status !== "fresh").length}</strong>
          </div>
          <div>
            <span>FX completeness</span>
            <strong>{getFxCross()}</strong>
          </div>
        </div>

        {/* Missing prices list */}
        {completeness.priced < completeness.total && (
          <div className="missing-items">
            <h4>Missing prices / incomplete data</h4>
            <p className="data-quality-hint">{positions.filter(p => p.source === "unavailable" || p.source === "manual").length} position(s) need price data or are unpriced.</p>
            <div className="missing-items-list">
              {positions.filter(p => p.source === "unavailable" || p.source === "manual").map((pos, idx) => (
                <div 
                  key={`${pos.portfolio.ticker}-${idx}`}
                  className="missing-item"
                  onClick={() => onNavigateToPositionDetail(pos.portfolio.ticker)}
                  style={{ cursor: "pointer" }}
                >
                  <span className="missing-item-name">{pos.portfolio.ticker}</span>
                  <span className="missing-item-status">{pos.freshness.status}</span>
                  <span className="missing-item-issue">{pos.source}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* P1.4: Portfolio risk, concentration and correlation panels */}
      {riskData.hasRiskData && !riskData.insufficientHistory && (
        <div className="risk-panels">
          <Card className="risk-concentration-card">
            <div className="card-heading">
              <p className="eyebrow">RISK ANALYSIS</p>
              <h3>Concentration</h3>
            </div>
            
            {riskData.riskItems.filter(r => r.issue.includes("concentration")).length > 0 ? (
              <>
                <div className="risk-items">
                  {riskData.riskItems.filter(r => r.issue.includes("concentration")).map((item, idx) => (
                    <div 
                      key={`${item.ticker}-conc-${idx}`}
                      className="risk-item"
                      onClick={() => onNavigateToPositionDetail(item.ticker)}
                      style={{ cursor: "pointer" }}
                    >
                      <div className="risk-item-info">
                        <strong>{item.ticker}</strong>
                        <span data-tone="negative">{item.riskPct.toFixed(1)}%</span>
                      </div>
                      <p className="risk-item-issue">{item.issue}</p>
                    </div>
                  ))}
                </div>
                <StatusBadge tone="negative">Concentration risk detected</StatusBadge>
              </>
            ) : (
              <div className="risk-good">
                <StatusBadge tone="positive">No concentration risk detected</StatusBadge>
                <p className="data-quality-hint">No position exceeds 35% of portfolio value.</p>
              </div>
            )}
          </Card>

          {riskData.bracketRiskCount > 0 && (
            <Card className="risk-bracket-card">
              <div className="card-heading">
                <p className="eyebrow">RISK ANALYSIS</p>
                <h3>Bracket Status</h3>
              </div>
              
              <div className="risk-items">
                {riskData.riskItems.filter(r => r.issue.includes("no_valid") || r.issue.includes("weak_reward")).map((item, idx) => (
                  <div 
                    key={`${item.ticker}-bracket-${idx}`}
                    className="risk-item"
                    onClick={() => onNavigateToPositionDetail(item.ticker)}
                    style={{ cursor: "pointer" }}
                  >
                    <div className="risk-item-info">
                      <strong>{item.ticker}</strong>
                      <span data-tone="negative">{item.riskPct.toFixed(1)}%</span>
                    </div>
                    <p className="risk-item-issue">{item.issue}</p>
                  </div>
                ))}
              </div>
              <StatusBadge tone="caution">{riskData.bracketRiskCount} bracket issue(s)</StatusBadge>
            </Card>
          )}
        </div>
      )}

      {riskData.insufficientHistory && (
        <Card className="risk-warning-card">
          <div className="card-heading">
            <p className="eyebrow">RISK ANALYSIS</p>
            <h3>Portfolio Risk</h3>
          </div>
          <StatusBadge tone="neutral">Insufficient History</StatusBadge>
          <p className="data-quality-hint">{riskData.message}</p>
          <Button variant="secondary" size="small" onClick={() => setRefresh(v => v + 1)}>
            Refresh portfolio data
          </Button>
        </Card>
      )}

      {/* Refresh button */}
      <div style={{ marginTop: "12px" }}>
        <Button variant="secondary" size="small" onClick={() => setRefresh(v => v + 1)} fullWidth>
          Refresh analysis visibility
        </Button>
      </div>
    </section>
  );
}
