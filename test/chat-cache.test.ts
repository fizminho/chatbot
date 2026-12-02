import {describe,expect,it} from "vitest";
import {readChatContext,writeChatContext} from "../src/chat-cache";
import type {KVNamespace} from "../src/types";

function memoryCache():KVNamespace{
 const values=new Map<string,string>();
 return {async get(key){return values.get(key)??null},async put(key,value){values.set(key,value)}};
}

describe("ephemeral chat context cache",()=>{
 it("round-trips recent messages without D1 persistence",async()=>{
  const cache=memoryCache();
  const messages=[{role:"user" as const,content:"Review my portfolio",ts:"2026-12-02T12:00:00.000Z"},{role:"assistant" as const,content:"Here is the report",ts:"2026-12-02T12:00:01.000Z"}];
  await writeChatContext(cache,"access-user","session-uuid",messages);
  await expect(readChatContext(cache,"access-user","session-uuid")).resolves.toEqual(messages);
 });
 it("isolates cache entries by user and session",async()=>{
  const cache=memoryCache();
  await writeChatContext(cache,"user-a","session-a",[{role:"user",content:"private",ts:"now"}]);
  await expect(readChatContext(cache,"user-b","session-a")).resolves.toEqual([]);
  await expect(readChatContext(cache,"user-a","session-b")).resolves.toEqual([]);
 });
 it("keeps only the latest twelve messages",async()=>{
  const cache=memoryCache();
  const messages=Array.from({length:16},(_,i)=>({role:i%2===0?"user" as const:"assistant" as const,content:String(i),ts:"now"}));
  await writeChatContext(cache,"user","session",messages);
  const actual=await readChatContext(cache,"user","session");
  expect(actual).toHaveLength(12);
  expect(actual[0].content).toBe("4");
  expect(actual.at(-1)?.content).toBe("15");
 });
});
