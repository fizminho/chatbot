import { json } from "./http";
import type { Env } from "./types";

export async function auditedMutation(request:Request,env:Env,actor:string,operation:string,ticker:string|null,payload:unknown,action:()=>Promise<Response>):Promise<Response>{
 if(!env.DB)return json({error:"database_not_configured"},503);
 const key=request.headers.get("Idempotency-Key")??"";
 if(!/^[A-Za-z0-9._:-]{16,128}$/.test(key))return json({error:"idempotency_key_required",message:"Refresh the review step and confirm again to create a safe request key."},400);
 let requestJson:string;
 try{requestJson=JSON.stringify({method:request.method,path:new URL(request.url).pathname,payload});if(requestJson.length>12000)return json({error:"mutation_payload_too_large"},413)}catch{return json({error:"invalid_request"},400)}
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(requestJson));
 const requestHash=Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");
 const createdAt=new Date().toISOString();
 try{
  const inserted=await env.DB.prepare("INSERT OR IGNORE INTO portfolio_mutations (actor,idempotency_key,request_hash,operation,ticker,request_json,status,created_at) VALUES (?,?,?,?,?,?,'processing',?)").bind(actor,key,requestHash,operation,ticker,requestJson,createdAt).run();
  if((inserted.meta?.changes??0)!==1){
   const existing=await env.DB.prepare("SELECT request_hash,status,response_status,response_body FROM portfolio_mutations WHERE actor=? AND idempotency_key=?").bind(actor,key).first<{request_hash:string;status:string;response_status:number|null;response_body:string|null}>();
   if(!existing)return json({error:"mutation_state_unavailable"},503);
   if(existing.request_hash!==requestHash)return json({error:"idempotency_key_conflict",message:"This request key was already used for different portfolio details."},409);
   if(existing.status==="completed"&&existing.response_status!==null&&existing.response_body!==null)return new Response(existing.response_body,{status:existing.response_status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Idempotency-Replayed":"true"}});
   return json({error:"mutation_in_progress",message:"This action is already being processed. Check Holdings and Activity before trying again."},409);
  }
  const response=await action();
  const responseBody=await response.text();
  await env.DB.prepare("UPDATE portfolio_mutations SET status='completed',response_status=?,response_body=?,completed_at=? WHERE actor=? AND idempotency_key=? AND status='processing'").bind(response.status,responseBody,new Date().toISOString(),actor,key).run();
  return new Response(responseBody,{status:response.status,headers:response.headers});
 }catch(error){
  console.error("Portfolio mutation audit failed",{operation,ticker,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"mutation_audit_unavailable",message:"The action could not be safely confirmed. Check Holdings and Activity before retrying."},503);
 }
}
