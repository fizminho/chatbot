import { el } from "./dom.js";
import { money, number } from "./format.js";

const epistemicLabels={observed:"Observed",derived:"Derived",inferred:"Inferred",unknown:"Unknown"};

export function renderResearchArtifactInto(root,artifact){
 if(!root)return;
 root.replaceChildren();
 if(!artifact){root.append(el("p","empty-note","A structured research record is unavailable because a deterministic assessment could not be assembled."));return}
 const section=(title)=>{const node=el("section","research-artifact-section");node.append(el("h3","",title));root.append(node);return node};
 const thesis=section("Thesis");
 thesis.append(el("p","",artifact.thesis?.reason||"No thesis context is available."));
 const evidenceList=(title,items,emptyText)=>{
  const node=section(title);
  if(!Array.isArray(items)||!items.length){node.append(el("p","empty-note",emptyText));return}
  const list=el("div","research-artifact-evidence");
  for(const item of items){
   const row=el("article","research-artifact-item"),top=el("div","research-artifact-item-top");
   top.append(el("strong","",item.key||"Evidence"),el("span","muted",item.contribution===null||item.contribution===undefined?"":number(item.contribution,3)));
   row.append(top,el("p","",item.text||""));
   row.append(el("small","muted",(item.source||"Source unavailable")+(item.asOf?" · "+item.asOf:" · undated")));
   list.append(row);
  }
  node.append(list);
 };
 evidenceList("Supporting evidence",artifact.supportingEvidence,"No supporting driver is currently available from the deterministic assessment.");
 evidenceList("Counter-evidence and risks",artifact.counterEvidence,"No counter-evidence item was recorded. This does not prove the absence of risk.");
 const invalidation=section("Invalidation"),level=artifact.invalidation?.level;
 invalidation.append(el("p","",level===null||level===undefined
  ? "No numeric invalidation level can be determined from the available evidence."
  : "Invalidation reference: "+money(level,artifact.currency,artifact.currency==="MYR"&&level<1?3:2)));
 invalidation.append(el("p","muted",artifact.invalidation?.basis||"Invalidation basis unavailable."));
 const next=section("Next action and review trigger");
 next.append(el("div","research-artifact-action",artifact.nextAction?.label||artifact.nextAction?.action||"Unavailable"));
 next.append(el("p","", "Next review: "+(artifact.nextAction?.reviewAt||"not specified")));
 for(const trigger of artifact.nextAction?.triggers||[]){
  next.append(el("p","research-artifact-trigger",trigger.condition+(trigger.level===null||trigger.level===undefined?"":" · "+money(trigger.level,artifact.currency,artifact.currency==="MYR"&&trigger.level<1?3:2))));
 }
 const changed=section("What changed");
 changed.append(el("p","",artifact.whatChanged?.summary||"No journal comparison is available."));
 const changeLists=[
  ["Gates added",artifact.whatChanged?.addedGates||[]],
  ["Gates cleared",artifact.whatChanged?.removedGates||[]],
  ["Evidence drivers added",artifact.whatChanged?.addedDrivers||[]],
  ["Evidence drivers removed",artifact.whatChanged?.removedDrivers||[]],
  ["Counter-evidence added",artifact.whatChanged?.addedCounterEvidence||[]],
  ["Counter-evidence cleared",artifact.whatChanged?.removedCounterEvidence||[]],
 ];
 for(const [label,values] of changeLists)if(values.length)changed.append(el("p","muted",label+": "+values.join(", ")));
 const changedDrivers=artifact.whatChanged?.changedDrivers||[];
 if(changedDrivers.length)changed.append(el("p","muted","Evidence-driver strength changed: "+changedDrivers.map(value=>value.key).join(", ")));
 const quality=section("Data quality and provenance");
 quality.append(el("p","",artifact.dataQuality?.source||"Source unavailable"));
 quality.append(el("p","muted","News assessment: "+(artifact.newsAssessment?.status||"unknown")+" · "+(artifact.newsAssessment?.signal||"unavailable")+(artifact.newsAssessment?.checkedAt?" · "+artifact.newsAssessment.checkedAt:"")));
 if(artifact.newsAssessment?.note)quality.append(el("p","research-artifact-limitation",artifact.newsAssessment.note));
 quality.append(el("p","muted","As of "+(artifact.dataQuality?.asOf||"unknown")+" · freshness "+(artifact.dataQuality?.freshness||"unknown")));
 quality.append(el("p","muted","Evidence quality "+number(artifact.dataQuality?.evidenceScore,0)+"/100 · "+(artifact.dataQuality?.evidenceConfidence||"unknown")+" confidence. This is not a probability of profit."));
 for(const dimension of artifact.dataQuality?.provenance||[])quality.append(el("p","research-artifact-provenance",dimension.label+": "+(epistemicLabels[dimension.epistemic]||"Unknown")+" · "+dimension.state+" · "+dimension.source+(dimension.observedAt?" · "+dimension.observedAt:" · undated")+". "+dimension.detail));
 for(const flag of artifact.dataQuality?.flags||[])quality.append(el("p","research-artifact-flag","Flag: "+flag));
 for(const limitation of artifact.dataQuality?.limitations||[])quality.append(el("p","research-artifact-limitation",limitation));
}
