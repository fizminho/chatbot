import type {KVNamespace} from "./types";

export interface CachedChatMessage { role: "user" | "assistant"; content: string; ts: string }
const CHAT_CONTEXT_TTL_SECONDS = 6 * 60 * 60;
const MAX_CHAT_CONTEXT_MESSAGES = 12;
const MAX_CHAT_CONTEXT_CHARS = 24_000;

async function cacheKey(subject:string,sessionId:string):Promise<string>{
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(subject+":"+sessionId));
 const token=Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");
 return "chat-context:v1:"+token;
}

export async function readChatContext(cache:KVNamespace|undefined,subject:string,sessionId:string):Promise<CachedChatMessage[]>{
 if(!cache)return [];
 try{
  const raw=await cache.get(await cacheKey(subject,sessionId));
  if(!raw)return [];
  const parsed:unknown=JSON.parse(raw);
  if(!Array.isArray(parsed))return [];
  return parsed.filter((item):item is CachedChatMessage=>!!item&&typeof item==="object"&&((item as CachedChatMessage).role==="user"||(item as CachedChatMessage).role==="assistant")&&typeof (item as CachedChatMessage).content==="string"&&typeof (item as CachedChatMessage).ts==="string").slice(-MAX_CHAT_CONTEXT_MESSAGES);
 }catch(error){console.warn("Ephemeral chat context cache read failed",{reason:error instanceof Error?error.message:"unknown"});return []}
}

export async function writeChatContext(cache:KVNamespace|undefined,subject:string,sessionId:string,messages:CachedChatMessage[]):Promise<void>{
 if(!cache)return;
 const bounded=messages.slice(-MAX_CHAT_CONTEXT_MESSAGES);
 let total=0;
 const compact:CachedChatMessage[]=[];
 for(const item of [...bounded].reverse()){
  if(total+item.content.length>MAX_CHAT_CONTEXT_CHARS)break;
  compact.unshift(item);total+=item.content.length;
 }
 await cache.put(await cacheKey(subject,sessionId),JSON.stringify(compact),{expirationTtl:CHAT_CONTEXT_TTL_SECONDS});
}
