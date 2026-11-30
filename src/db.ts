import type {D1Database} from "./types";
export interface ChatMessage{role:"user"|"assistant";content:string;ts:string}
export async function saveMessage(db:D1Database,sessionId:string,role:ChatMessage["role"],content:string,ts:string):Promise<void>{await db.prepare("INSERT INTO chat_messages(session_id,role,content,ts) VALUES(?,?,?,?)").bind(sessionId,role,content,ts).run()}
export async function getRecentMessages(db:D1Database,sessionId:string,limit=30):Promise<ChatMessage[]>{const result=await db.prepare("SELECT role,content,ts FROM chat_messages WHERE session_id=? ORDER BY id DESC LIMIT ?").bind(sessionId,limit).all<ChatMessage>();return(result.results??[]).reverse()}
