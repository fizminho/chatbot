export type ResidualDropCause = "market_wide" | "gap_event" | "drift_selloff" | "capitulation" | "unclassified";
export interface ResidualDropEvidence { residualZ:number|null; gapShare:number|null; relVolume:number|null; closeInLowerQuarter:boolean }
/** Classifies residual severity independently from candle parsing so threshold behaviour is property-testable. */
export function classifyResidualDropCause(evidence:ResidualDropEvidence):ResidualDropCause {
 const {residualZ,gapShare,relVolume,closeInLowerQuarter}=evidence;
 if(residualZ===null||!Number.isFinite(residualZ))return "unclassified";
 if(residualZ> -1.5)return "market_wide";
 if(residualZ<=-2&&gapShare!==null&&gapShare>=0.7&&relVolume!==null&&relVolume>=2)return "gap_event";
 if(residualZ<=-2&&relVolume!==null&&relVolume>=3&&closeInLowerQuarter)return "capitulation";
 if(residualZ<=-2&&gapShare!==null&&gapShare<0.5&&relVolume!==null&&relVolume<1.5)return "drift_selloff";
 return "unclassified";
}
