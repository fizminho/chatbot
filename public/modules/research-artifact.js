import { el } from "./dom.js";
import { money, number } from "./format.js";

const epistemicLabels={observed:"Observed",derived:"Derived",inferred:"Inferred",unknown:"Unknown"};

export function renderResearchArtifactInto(root,artifact){
 if(!root)return;
 root.replaceChildren();
 if(!artifact){root.append(el("p","empty-note","A structured research record is unavailable because a deterministic assessment could not be assembled."));return}

 const group=(title,description)=>{
  const node=el("section","research-artifact-group");
  const heading=el("div","research-artifact-group-heading");
  heading.append(el("h3","",title),el("p","muted",description));
  node.append(heading);root.append(node);return node;
 };
 const section=(parent,title)=>{
  const node=el("section","research-artifact-section");
  node.append(el("h4","",title));parent.append(node);return node;
 };
 const caseGroup=group("Investment case","The evidence supporting the thesis, the evidence that challenges it, and the condition that would invalidate it.");
 const thesis=section(caseGroup,"Thesis");
 thesis.append(el("p","research-artifact-lead",artifact.thesis?.reason||"No thesis context is available."));
 const evidenceList=(parent,title,items,emptyText)=>{
  const node=section(parent,title);
  if(!Array.isArray(items)||!items.length){node.append(el("p","empty-note",emptyText));return}
  const list=el("div","research-artifact-evidence");
  for(const item of items){
   const row=el("article","research-artifact-item"),top=el("div","research-artifact-item-top");
   top.append(el("strong","",item.key||"Evidence"),el("span","research-artifact-contribution",item.contribution===null||item.contribution===undefined?"Not scored":number(item.contribution,3)));
   row.append(top,el("p","",item.text||""));
   row.append(el("small","muted",(item.source||"Source unavailable")+(item.asOf?" · "+item.asOf:" · undated")));
   list.append(row);
  }
  node.append(list);
 };
 evidenceList(caseGroup,"Supporting evidence",artifact.supportingEvidence,"No supporting driver is currently available from the deterministic assessment.");
 evidenceList(caseGroup,"Counter-evidence and risks",artifact.counterEvidence,"No counter-evidence item was recorded. This does not prove the absence of risk.");
 const invalidation=section(caseGroup,"Invalidation");
 const level=artifact.invalidation?.level;
 invalidation.append(el("p","research-artifact-lead",level===null||level===undefined
  ? "No numeric invalidation level can be determined from the available evidence."
  : "Reference level: "+money(level,artifact.currency,artifact.currency==="MYR"&&level<1?3:2)));
 invalidation.append(el("p","muted",artifact.invalidation?.basis||"Invalidation basis unavailable."));

 const decisionGroup=group("Review framework","What the deterministic assessment says to monitor next. These are review references, not trading instructions.");
 const next=section(decisionGroup,"Next action and review trigger");
 next.append(el("div","research-artifact-action",artifact.nextAction?.label||artifact.nextAction?.action||"Unavailable"));
 next.append(el("p","muted","Next review: "+(artifact.nextAction?.reviewAt||"Not specified")));
 const triggers=artifact.nextAction?.triggers||[];
 if(triggers.length){
  const triggerList=el("ul","research-artifact-trigger-list");
  for(const trigger of triggers){
   const text=trigger.condition+(trigger.level===null||trigger.level===undefined?"":" · "+money(trigger.level,artifact.currency,artifact.currency==="MYR"&&trigger.level<1?3:2));
   triggerList.append(el("li","research-artifact-trigger",text));
  }
  next.append(triggerList);
 }else next.append(el("p","empty-note","No explicit review trigger was recorded."));
 const changed=section(decisionGroup,"What changed");
 changed.append(el("p","",artifact.whatChanged?.summary||"No journal comparison is available."));
 const changeLists=[
  ["Gates added",artifact.whatChanged?.addedGates||[]],
  ["Gates cleared",artifact.whatChanged?.removedGates||[]],
  ["Evidence drivers added",artifact.whatChanged?.addedDrivers||[]],
  ["Evidence drivers removed",artifact.whatChanged?.removedDrivers||[]],
  ["Counter-evidence added",artifact.whatChanged?.addedCounterEvidence||[]],
  ["Counter-evidence cleared",artifact.whatChanged?.removedCounterEvidence||[]],
 ];
 const changes=changeLists.filter(([,values])=>values.length);
 const changedDrivers=artifact.whatChanged?.changedDrivers||[];
 if(changedDrivers.length)changes.push(["Evidence-driver strength changed",changedDrivers.map(value=>value.key)]);
 if(changes.length){
  const changeGrid=el("div","research-artifact-change-grid");
  for(const [label,values] of changes){
   const item=el("div","research-artifact-change");
   item.append(el("strong","",label),el("p","",values.join(", ")));
   changeGrid.append(item);
  }
  changed.append(changeGrid);
 }else changed.append(el("p","empty-note","No recorded changes from the previous research snapshot."));

 const integrityGroup=group("Research integrity","Source, freshness, confidence and known limitations of this assessment.");
 const quality=section(integrityGroup,"Data quality and provenance");
 quality.append(el("p","research-artifact-lead",artifact.dataQuality?.source||"Source unavailable"));
 quality.append(el("p","muted","News assessment: "+(artifact.newsAssessment?.status||"unknown")+" · "+(artifact.newsAssessment?.signal||"unavailable")+(artifact.newsAssessment?.checkedAt?" · "+artifact.newsAssessment.checkedAt:"")));
 if(artifact.newsAssessment?.note)quality.append(el("p","research-artifact-limitation",artifact.newsAssessment.note));
 quality.append(el("p","muted","As of "+(artifact.dataQuality?.asOf||"unknown")+" · freshness "+(artifact.dataQuality?.freshness||"unknown")));
 quality.append(el("p","muted","Evidence quality "+number(artifact.dataQuality?.evidenceScore,0)+"/100 · "+(artifact.dataQuality?.evidenceConfidence||"unknown")+" confidence. This is not a probability of profit."));
 const provenance=artifact.dataQuality?.provenance||[];
 if(provenance.length){
  const provenanceList=el("div","research-artifact-provenance-list");
  for(const dimension of provenance){
   const item=el("article","research-artifact-provenance");
   item.append(el("strong","",dimension.label),el("span","muted",(epistemicLabels[dimension.epistemic]||"Unknown")+" · "+dimension.state));
   item.append(el("p","",dimension.source+(dimension.observedAt?" · "+dimension.observedAt:" · undated")+". "+dimension.detail));
   provenanceList.append(item);
  }
  quality.append(provenanceList);
 }
 const flags=artifact.dataQuality?.flags||[],limitations=artifact.dataQuality?.limitations||[];
 if(flags.length||limitations.length){
  const caveats=el("div","research-artifact-caveats");
  for(const flag of flags)caveats.append(el("p","research-artifact-flag","Flag: "+flag));
  for(const limitation of limitations)caveats.append(el("p","research-artifact-limitation",limitation));
  quality.append(caveats);
 }
}
