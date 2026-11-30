export interface ChatPayload{message:string;session_id?:string}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function parseChatPayload(value:unknown):ChatPayload|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const input=value as Record<string,unknown>;if(typeof input.message!=="string")return null;
 const message=input.message.trim();if(message.length<1||message.length>4000)return null;
 if(input.session_id!==undefined){if(typeof input.session_id!=="string"||!UUID.test(input.session_id))return null;return{message,session_id:input.session_id}}
 return{message};
}
export function isSameOriginRequest(request:Request):boolean{
 const origin=request.headers.get("Origin");if(!origin)return false;
 try{return new URL(origin).origin===new URL(request.url).origin}catch{return false}
}
export function isValidSessionId(value:string):boolean{return UUID.test(value)}
