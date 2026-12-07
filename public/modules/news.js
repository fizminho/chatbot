import { $, el } from "./dom.js";
import { renderMarkdown } from "./markdown.js";

function relativeAge(iso){if(!iso)return"undated";const ms=Date.now()-Date.parse(iso);if(!Number.isFinite(ms)||ms<0)return"undated";const h=Math.floor(ms/3600000);if(h<1)return"under 1h ago";if(h<48)return h+"h ago";return Math.floor(h/24)+"d ago"}
function safeHttps(url){try{const parsed=new URL(url);return parsed.protocol==="https:"?parsed.toString():null}catch{return null}}
export function renderNewsInto(root,news,{limit=3,onRetry}={}){
 root.replaceChildren();
 if(!news||!Array.isArray(news.positions)||!news.positions.length){root.append(el("p","empty-note","No held equities or ETFs to look up headlines for."));return}
 const cov=news.coverage||{requested:news.positions.length,successful:0};
 root.append(el("p","muted news-coverage","Headlines loaded for "+cov.successful+" of "+cov.requested+" holding"+(cov.requested===1?"":"s")+". Open the publisher before acting; headlines do not change stops or targets."));
 for(const position of news.positions){
  const block=el("article","news-block"),head=el("div","news-head");
  head.append(el("strong","",position.ticker),el("span","muted",position.name&&position.name!==position.ticker?position.name:""));
  if(position.newsStatus==="unavailable"){head.append(el("span","status-chip danger","Unavailable"));block.append(head);block.append(el("p","news-empty","News providers did not respond for this ticker. This is not evidence of no news."));if(onRetry){const retry=el("button","secondary-button news-retry","Retry");retry.type="button";retry.addEventListener("click",()=>onRetry(position.ticker));block.append(retry)}root.append(block);continue}
  if(position.retrievalError)head.append(el("span","status-chip warning","Cached"));
  block.append(head);
  if(position.retrievalError)block.append(el("p","news-empty",position.retrievalError));
  if(!position.articles.length){block.append(el("p","news-empty","No recent headlines found (not evidence of no material news)."));root.append(block);continue}
  const list=el("ul","news-list");
  for(const article of position.articles.slice(0,limit)){
   const item=el("li","news-item"),href=safeHttps(article.url);
   if(href){const link=el("a","news-link",article.title);link.href=href;link.target="_blank";link.rel="noopener noreferrer";item.append(link)}else item.append(el("span","news-link",article.title));
   const meta=el("div","news-meta");meta.append(el("span","muted",article.publisher+" · "+relativeAge(article.publishedAt)));
   if(article.materiality==="high")meta.append(el("span","status-chip warning","Verify first"));
   if(article.headlineTone==="potentially_negative")meta.append(el("span","status-chip danger","Negative wording"));else if(article.headlineTone==="potentially_positive")meta.append(el("span","status-chip positive","Positive wording"));
   item.append(meta);list.append(item);
  }
  block.append(list);root.append(block);
 }
}

export function renderHoldingAnalyses(rows){
 const root=$("#holding-ai-results");root.replaceChildren();
 if(!rows.length){root.append(el("p","empty-note","No saved AI analysis for this holding yet. Select Analyse with AI to create the first saved review."));$("#holding-ai-updated").textContent="No saved analysis yet.";$("#holding-ai-run").textContent="Analyse with AI";return}
 const latest=rows[0];$("#holding-ai-updated").textContent="Last saved "+new Date(latest.createdAt).toLocaleString("en-MY")+" · "+(latest.model||"Gemini");
 $("#holding-ai-run").textContent="Refresh AI analysis";
 rows.forEach((record,index)=>{
  const card=el("article","holding-analysis-record"),details=document.createElement("details");details.open=index===0;
  const summary=document.createElement("summary");summary.append(el("strong","",index===0?"Latest saved review":"Previous review"),el("span","muted",new Date(record.createdAt).toLocaleString("en-MY")+" · "+(record.model||"Gemini")));details.append(summary);
  const content=el("div","holding-analysis-copy");content.append(renderMarkdown(record.text||"No analysis text was saved."));
  const snapshot=record.newsSnapshot||{},positions=Array.isArray(snapshot.positions)?snapshot.positions:[],position=positions[0],articles=Array.isArray(position?.articles)?position.articles:[];
  const news=el("section","holding-ai-sources"),heading=el("div","holding-ai-sources-heading");
  heading.append(el("strong","","Saved source headlines"),el("span","muted",snapshot.retrievedAt?"Retrieved "+new Date(snapshot.retrievedAt).toLocaleString("en-MY"):"Retrieval time unavailable"));news.append(heading);
  if(position?.retrievalError)news.append(el("p","news-empty",position.retrievalError));
  if(position?.newsStatus==="unavailable")news.append(el("p","news-empty","News retrieval unavailable. This is not evidence that no news exists."));
  else if(!articles.length)news.append(el("p","news-empty","No usable headlines were saved for this run. This is not evidence that no material news exists."));
  else{
   const list=el("ul","news-list");
   articles.forEach(article=>{
    const item=el("li","news-item"),href=safeHttps(article.url);
    if(href){const link=el("a","news-link",article.title);link.href=href;link.target="_blank";link.rel="noopener noreferrer";item.append(link)}else item.append(el("span","news-link",article.title));
    const meta=el("div","news-meta");meta.append(el("span","muted",(article.publisher||"Unknown publisher")+" · "+(article.publishedAt?new Date(article.publishedAt).toLocaleString("en-MY"):"undated")+" · "+(article.source||"RSS")));
    if(article.materiality==="high")meta.append(el("span","status-chip warning","Verify first"));item.append(meta);list.append(item);
   });news.append(list);
  }
  if(snapshot.coverage?.partialTickers?.length)news.append(el("p","form-warning","Partial provider coverage: Google News was in cooldown for this result."));
  content.append(news);details.append(content);card.append(details);root.append(card);
 });
}
