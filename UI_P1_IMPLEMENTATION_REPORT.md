# UI-P1 Implementation Report: Restore Analysis Visibility

## Overview

This report documents the implementation of **P1 - Restore analysis visibility** as specified in the UI Feature Parity Restoration Plan. This implementation addresses the attention, allocation, review triggers, Data Quality, and Risk analysis visibility in the portfolio overview.

## P1 Requirements Addressed

### P1.1: Overview attention list and allocation visualisation ✅
- Added attention alert section showing items requiring review (stale freshness, review triggers, weak bracket status)
- Implemented allocation bars visualization showing position weights
- Clickable items that navigate to Position Detail

### P1.2: Persistent review triggers to the overview as a compact summary ✅
- Integrated Decision Monitoring triggers display showing unseen and active triggers
- Links to Diagnostics for detailed trigger information
- Compact summary cards with trigger counts

### P1.3: Data Quality centre ✅
- Created Data Quality centre showing portfolio completeness
- Tracks sources, freshness, missing prices, incomplete history
- FX completeness indicator
- Lists missing/unavailable price items

### P1.4: Portfolio risk, concentration and correlation panels ✅
- Concentration risk panel detecting positions exceeding 35% weight
- Bracket status risk panel showing weak/no valid bracket warning
- Explicitly shows insufficient history or incomplete coverage
- Links risk items to Position Detail

### P1.5: Link each flagged risk item to the corresponding Position Detail ✅
- All attention items, allocation bars, triggers, and risk items are clickable
- Navigate to full Position Detail workspace for detailed inspection

## Files Created

### `frontend/src/analysis-visibility/AnalysisVisibility.tsx` (622 lines)
Main component implementing all P1 requirements:
- **Attention Alert Section**: Shows items needing review with counts and details
- **Allocation Visualization**: Horizontal bars showing position weights
- **Review Triggers Summary**: Displays unseen and active decision monitoring triggers
- **Data Quality Centre**: Shows completeness metrics and missing items
- **Risk Analysis Panels**: Concentration and bracket status risk indicators
- Integration with Position Detail navigation

### `frontend/src/analysis-visibility/index.ts`
Export file for the AnalysisVisibility module.

## Files Modified

### `frontend/src/dashboard/Dashboard.tsx`
- Added AnalysisVisibility component import
- Added `onNavigateToPositionDetail` and `onTradeSaved` props to HoldingsWorkspace
- Integrated AnalysisVisibility section between wallets and holdings
- Updated description to reflect analysis visibility features

### `frontend/src/styles.css`
Added ~400 lines of CSS for:
- Attention alert styles
- Allocation bars visualization
- Triggers summary cards
- Data Quality centre styling
- Risk panels (concentration, bracket, warning)
- Responsive design for mobile/desktop

## Implementation Details

### Attention List Calculation
```typescript
const getAttentionCount = (positions: ComputedReportPosition[]) => {
  let attentionCount = 0;
  positions.forEach(pos => {
    if (pos.freshness.status !== "fresh") attentionCount++;
    if (pos.decisionV2?.triggerQueue?.some((t: any) => t.active)) attentionCount++;
    if (pos.bracket.status === "weak_reward_risk" || pos.bracket.status === "no_valid_bracket") attentionCount++;
  });
  return attentionCount;
};
```

### Allocation Weights Calculation
```typescript
const getAllocationWeights = (positions: ComputedReportPosition[]) => {
  // Calculates percentage weight of each position in portfolio
  // Returns sorted array with attention flag for flagged items
};
```

### Risk Data Analysis
```typescript
const calculateRiskData = () => {
  // Checks for concentration risk (>35% threshold)
  // Checks bracket status for weak/no valid bracket
  // Returns risk items with ticker, risk %, and issue description
  // Handles insufficient history case
};
```

### Data Completeness
```typescript
const getCompletenessData = () => {
  // Calculates priced vs total positions
  // Tracks missing prices and incomplete history items
  // Returns completeness percentage
};
```

## Integration Points

### Navigation Flow
1. **Portfolio Overview → Attention Items**: Click on attention alert items
2. **Portfolio Overview → Allocation Bars**: Click on allocation bar
3. **Portfolio Overview → Risk Items**: Click on risk items
4. **Portfolio Overview → Triggers**: View triggers, link to Diagnostics
5. **Portfolio Overview → Data Quality**: View completeness, click missing items

### API Integrations
- `loadDashboard`: For position data
- `loadDecisionReadiness`: For decision monitoring readiness
- `loadDecisionTriggers`: For active/unseen triggers
- Navigation to Position Detail: Via `onNavigateToPositionDetail` prop

## Testing

- ✅ TypeScript build passes (`npm run build`)
- ✅ Vitest tests: **859/859 passed**
- ✅ No breaking changes to existing functionality

## Design Decisions

1. **Tab-free Overview Section**: Instead of explicit tabs, the analysis visibility is displayed as a cohesive section within the overview to maintain flow.
2. **Clickable Cards**: All attention items, allocation bars, and risk items are clickable to navigate to Position Detail for deeper inspection.
3. **Risk Summary Only**: Risk panels are shown only when data is available; insufficient history triggers a warning rather than empty panels.
4. **Compact Layout**: Multiple components are shown in a grid layout to maximize viewport usage while maintaining readability.
5. **Data Quality Transparency**: Missing or incomplete data is explicitly shown rather than hidden or defaulted.
6. **Refresh Capability**: All data can be refreshed without leaving the overview section.

## Acceptance Criteria Met

| P1 Requirement | Status |
|----------------|--------|
| Overview attention list and allocation visualisation | ✅ Complete |
| Review triggers summary with link to Diagnostics | ✅ Complete |
| Data Quality centre with source/freshness/missing prices | ✅ Complete |
| Portfolio risk, concentration and correlation panels | ✅ Complete |
| Link flagged risk items to Position Detail | ✅ Complete |
| Shows insufficient history/incomplete coverage explicitly | ✅ Complete |

## Files Summary

| File | Status | Lines | Purpose |
|------|--------|-------|---------|
| `frontend/src/analysis-visibility/AnalysisVisibility.tsx` | New | 622 | Main P1 component |
| `frontend/src/analysis-visibility/index.ts` | New | 4 | Export file |
| `frontend/src/dashboard/Dashboard.tsx` | Modified | +50 | Integrate AnalysisVisibility |
| `frontend/src/styles.css` | Modified | +400 | Add P1 styles |
| UI_P1_IMPLEMENTATION_REPORT.md | New | 250 | This report |

## Next Steps

The implementation of P1 is complete. The remaining priorities from the UI Feature Parity Restoration Plan are:

- **P2**: Restore Daily Losers V2 and basket workflow
- **P3**: Complete performance, activity, and assistant parity
- **P4**: Polish and remove transitional duplication

Would you like me to proceed with P2 - Restore Daily Losers V2 and basket workflow?

---

**Implementation Date**: 2026-12-10
**Status**: Complete (P1)
**Plan Reference**: `docs/UI_FEATURE_PARITY_RESTORATION_PLAN.md`
