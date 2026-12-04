import type { MarketLoser } from "../data/movers";
import { getGeminiModelCandidates } from "./gemini";
type Selection={tickers:string[];provider?:"gemini"|"ilmu";model?:string;reason?:string;candidateCount?:number;eligibleCount?:number};
function parseSelection(text:string,candidates:MarketLoser[]):string[]|null{
 const cleaned=text.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");
 let value:unknown;try{value=JSON.parse(cleaned)}catch{return null}
 const rows=Array.isArray(value)?value:(value&&typeof value==="object"&&Array.isArray((value as {tickers?:unknown}).tickers)?(value as {tickers:unknown[]}).tickers:null);
 if(!rows)return null;
 const allowed=new Set(candidates.map(item=>item.ticker)),seen=new Set<string>(),tickers:string[]=[];
 for(const row of rows){const ticker=typeof row==="string"?row:row&&typeof row==="object"?String((row as {ticker?:unknown}).ticker??""):"";const normalized=ticker.trim().toUpperCase();if(allowed.has(normalized)&&!seen.has(normalized)){seen.add(normalized);tickers.push(normalized);}if(tickers.length===20)break;}
 return tickers.length?tickers:null;
}
function promptFor(candidates:MarketLoser[],market:"US"|"MY"):string{
 const rows=candidates.filter(item=>item.changePercent<0&&item.tradedValue!==null).map(item=>({ticker:item.ticker,name:item.name,close:item.price,change_pct:item.changePercent,volume:item.volume,traded_value:item.tradedValue}));
 return ["Select up to 20 strongest liquid declining ordinary shares for a watchlist, not a buy recommendation.","Market: "+market,"Prioritise the highest traded value (close × volume) among negative daily performers. Consider decline magnitude and traded value; do not promote illiquid names solely for a large percentage loss.","Only choose tickers present in the supplied JSON. Never invent symbols, prices, volumes, values or facts. Do not claim net institutional selling or infer buy pressure. Return JSON only: {\"tickers\":[\"SYMBOL\",...]} with no markdown.",JSON.stringify(rows)].join("\n");
}
async function geminiSelect(candidates:MarketLoser[],market:"US"|"MY",apiKey:string,model?:string,fallbacks?:string,fetcher:typeof fetch=fetch):Promise<Selection|null>{
 const prompt=promptFor(candidates,market);
 for(const candidateModel of getGeminiModelCandidates(model,fallbacks)){
  try{
   const response=await fetcher("https://generativelanguage.googleapis.com/v1beta/interactions",{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},body:JSON.stringify({model:candidateModel,store:false,system_instruction:"Rank only the supplied market-data universe. Output strict JSON only. Never create or alter market facts.",input:prompt,generation_config:{temperature:0,max_output_tokens:500}}),signal:AbortSignal.timeout(12000)});
   if(!response.ok)continue;
   const data=await response.json() as {output_text?:string;steps?:Array<{type?:string;content?:Array<{type?:string;text?:string}>}>};
   const text=data.output_text??data.steps?.flatMap(step=>step.type==="model_output"?(step.content??[]).filter(block=>block.type==="text"||block.type==="output_text").map(block=>block.text??[]):[]).join("\n")??"";
   const tickers=parseSelection(text,candidates);if(tickers)return {tickers,provider:"gemini",model:candidateModel,reason:"Gemini ranked the verified candidate pool by traded value and decline."};
  }catch{/* try next permitted Gemini free model */}
 }
 return null;
}
async function ilmuNanoSelect(candidates:MarketLoser[],market:"US"|"MY",apiKey:string,fetcher:typeof fetch=fetch):Promise<Selection|null>{
 try{
  const response=await fetcher("https://api.ilmu.ai/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+apiKey},body:JSON.stringify({model:"ilmu-nemo-nano",messages:[{role:"system",content:"Rank only supplied verified market candidates. Return strict JSON only. Never invent or alter market facts."},{role:"user",content:promptFor(candidates,market)}],temperature:0,max_tokens:500}),signal:AbortSignal.timeout(12000)});
  if(!response.ok)return null;
  const data=await response.json() as {choices?:Array<{message?:{content?:unknown}}>},content=data.choices?.[0]?.message?.content;
  const text=typeof content==="string"?content:Array.isArray(content)?content.map(item=>item&&typeof item==="object"&&"text" in item?String((item as {text:unknown}).text):"").join("\n"):"";
  const tickers=parseSelection(text,candidates);return tickers?{tickers,provider:"ilmu",model:"ilmu-nemo-nano",reason:"ILMU Nano ranked the verified candidate pool after Gemini was unavailable.",candidateCount:candidates.length,eligibleCount:candidates.length}:null;
 }catch{return null}
}
export async function selectTradedValueShortlist(candidates:MarketLoser[],market:"US"|"MY",options:{geminiApiKey?:string;geminiModel?:string;geminiFallbacks?:string;ilmuApiKey?:string}={},fetcher:typeof fetch=fetch):Promise<Selection>{
 const eligible=candidates.filter(item=>item.changePercent<0&&item.price>0&&item.volume!==null&&item.volume>0&&item.tradedValue!==null);
 if(!eligible.length)return {tickers:[],reason:"No candidates had complete positive traded-value evidence.",candidateCount:candidates.length,eligibleCount:0};
 if(options.geminiApiKey){const result=await geminiSelect(eligible,market,options.geminiApiKey,options.geminiModel,options.geminiFallbacks,fetcher);if(result)return {...result,candidateCount:candidates.length,eligibleCount:eligible.length};}
 if(options.ilmuApiKey){const result=await ilmuNanoSelect(eligible,market,options.ilmuApiKey,fetcher);if(result)return result;}
 return {tickers:[...eligible].sort((a,b)=>(b.tradedValue??0)-(a.tradedValue??0)).slice(0,20).map(item=>item.ticker),reason:"AI providers unavailable; deterministic fallback sorted verified declining shares by traded value.",candidateCount:candidates.length,eligibleCount:eligible.length};
}
