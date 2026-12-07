import { $, el } from "./dom.js";
import { number, money } from "./format.js";

const ACTION_LABELS={ADD_CANDIDATE:"Add candidate (research)",HOLD:"Hold",HOLD_NO_ADD:"Hold, no adding",WATCH:"Watch",TRIM_REVIEW:"Trim review",REDUCE_RISK:"Reduce risk",EXIT_REVIEW:"Exit review",WAIT:"Wait",WAIT_DATA:"Waiting for data"};
const ACTION_TONES={ADD_CANDIDATE:"positive",HOLD:"neutral",HOLD_NO_ADD:"neutral",WATCH:"warning",TRIM_REVIEW:"warning",REDUCE_RISK:"danger",EXIT_REVIEW:"danger",WAIT:"warning",WAIT_DATA:"warning"};
const CODE_TEXT={
 invalid_or_insufficient_position_data:"Position data is incomplete.",stop_breached:"The latest close is at or below the stop.",market_data_stale:"Market data is stale.",market_data_unknown:"Market data is undated, so freshness cannot be confirmed.",
 ipo_or_limited_history:"Too little price history for a mature assessment.",concentration_over_25:"The position is above 25% of the combined portfolio.",combined_nav_or_weight_incomplete:"Combined portfolio value or weight is incomplete.",
 projected_add_risk_unavailable:"The risk of an added purchase cannot be sized.",projected_concentration_over_25:"An addition would take the position above 25% of the portfolio.",projected_stop_exposure_over_5:"An addition would push total stop exposure above 5% of the portfolio.",
 portfolio_stop_exposure_over_5:"Total stop exposure is above 5% of the portfolio.",portfolio_stop_exposure_over_5_top_contributor:"This position is a top contributor to total stop exposure, which is above 5%.",portfolio_stop_exposure_unavailable:"Total stop exposure cannot be calculated.",
 next_event_date_invalid_or_expired:"The recorded next-event date is invalid or in the past.",known_event_within_3_trading_days:"A known event is within three trading days.",negative_material_news:"Recent material negative news.",negative_news_tone:"Recent headlines are negative in tone.",news_assessment_unavailable:"News has not been checked yet.",
 v2_features_or_regime_unavailable:"Indicators or market regime are unavailable.",structural_bracket_unavailable:"Structural stop and targets are unavailable.",score_below_0_45:"The evidence score is below the 0.45 needed to add.",evidence_coverage_below_0_7:"Evidence coverage is below 70%.",indicators_unavailable:"Indicators are unavailable.",
 reward_risk_below_2:"Reward to the first target is under 2R.",fee_estimate_incomplete:"The fee estimate is incomplete, so net reward/risk is unknown.",regime_not_trend_up_or_range:"The market regime is neither an uptrend nor a range.",relative_strength_unavailable_or_negative:"Relative strength versus the benchmark is negative or unavailable.",
 stop_distance_over_3_atr:"The stop is more than 3 ATR away.",extended_above_sma20:"Price is extended more than 2.5 ATR above its 20-day average.",no_pullback_or_breakout_setup:"No pullback or volume-confirmed breakout setup.",range_not_near_higher_low:"Price is not near a higher low inside the range.",atr_unavailable:"ATR is unavailable.",
 sizing_or_portfolio_fit_unavailable:"Sizing or portfolio fit is unavailable or outside the limits.",stalled_position:"No meaningful progress for 30+ sessions with a non-positive score.",limited_history_provisional:"Levels are provisional because of limited history."
};
function codeText(code){return CODE_TEXT[code]||String(code).replaceAll("_"," ")}
function decisionActionLabel(d){return ACTION_LABELS[d.action]||String(d.action).replaceAll("_"," ")}
export function decisionChip(d){return el("span","status-chip "+(ACTION_TONES[d.action]||"neutral"),decisionActionLabel(d)+(d.conviction&&d.conviction!=="none"?" · "+d.conviction+" conviction":""))}
export function decisionNeedsAttention(p){return!!p.decisionV2&&["TRIM_REVIEW","REDUCE_RISK","EXIT_REVIEW","ADD_CANDIDATE","WAIT_DATA"].includes(p.decisionV2.action)}
export function renderDecisionPanel(summary){
 const root=$("#decision-content"),chipNode=$("#decision-chip"),d=summary?.decisionV2;
 if(!root||!chipNode)return;
 root.replaceChildren();chipNode.replaceChildren();
 if(!d){chipNode.className="status-chip neutral";chipNode.textContent="Not available";root.append(el("p","empty-note","A deterministic decision is not available for this position yet. It needs dated daily price history and a complete portfolio report."));return}
 chipNode.className="status-chip "+(ACTION_TONES[d.action]||"neutral");chipNode.textContent=decisionActionLabel(d);
 const facts=el("div","decision-grid");
 for(const [label,value] of [["Action",decisionActionLabel(d)],["Conviction",d.conviction==="none"?"None":d.conviction],["Evidence score",d.score===null?"N/A":number(d.score,3)],["Evidence coverage",number(d.coverage*100,0)+"%"],["Market regime",String(d.regime||"UNKNOWN").replaceAll("_"," ").toLowerCase()+(d.highVol?" · high volatility":"")],["Next review",d.nextReview||"Next daily close"]]){
  const cell=el("div","decision-cell");cell.append(el("span","",label),el("strong","",value));facts.append(cell);
 }
 root.append(facts);
 const section=(title,items,empty)=>{if(!items.length&&!empty)return;const box=el("div","decision-section");box.append(el("h3","",title));if(!items.length)box.append(el("p","muted",empty));else{const list=el("ul","decision-list");for(const value of items)list.append(el("li","",value));box.append(list)}root.append(box)};
 section("What supports it",(d.drivers||[]).map(item=>item.text),"No single factor stands out.");
 section("What argues against it",(d.counterEvidence||[]).map(item=>item.text),"No material counter-evidence in the available data.");
 const level=d.invalidation?.level,currency=summary.portfolio.currency;
 section("Invalidation",[level===null||level===undefined?"No validated stop level is available.":"The case is invalidated at or below "+money(level,currency,currency==="MYR"&&level<1?3:2)+" ("+d.invalidation.basis+")."]);
 section("Review triggers",(d.reviewTriggers||[]).map(item=>item.condition+(item.level===null||item.level===undefined?"":" ("+money(item.level,currency,currency==="MYR"&&item.level<1?3:2)+")")));
 section("Safety gates active",(d.gatesTriggered||[]).map(codeText));
 if(d.action!=="ADD_CANDIDATE"&&Number(summary.portfolio.quantity)>0)section("Why adding is not supported",(d.addBlockers||[]).map(codeText));
 section("Notes",[...(d.advisories||[]),...(d.dataQualityFlags||[])].map(codeText));
 root.append(el("p","disclaimer","The evidence score and conviction summarise available evidence. They are not a probability of profit. Thresholds are documented defaults, not backtested performance claims. Levels are references, not broker orders."));
}
