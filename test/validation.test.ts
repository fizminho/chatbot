import{describe,expect,it}from"vitest";import{isSameOriginRequest,isValidSessionId,parseChatPayload}from"../src/validation";
describe("chat validation",()=>{
 it("trims messages",()=>expect(parseChatPayload({message:" hi "})).toEqual({message:"hi"}));
 it("rejects empty and oversized messages",()=>{expect(parseChatPayload({message:"  "})).toBeNull();expect(parseChatPayload({message:"x".repeat(4001)})).toBeNull()});
 it("rejects invalid message/session types",()=>{expect(parseChatPayload({message:123})).toBeNull();expect(parseChatPayload({message:"hi",session_id:"bad"})).toBeNull()});
 it("accepts UUID sessions",()=>{const id="9b2f7c50-9a8a-4b6c-8a3b-8c1a2b3c4d5e";expect(isValidSessionId(id)).toBe(true);expect(parseChatPayload({message:"hi",session_id:id})).toEqual({message:"hi",session_id:id})});
 it("requires exact same-origin Origin",()=>{expect(isSameOriginRequest(new Request("https://app.test/api/chat",{method:"POST",headers:{Origin:"https://app.test"}}))).toBe(true);expect(isSameOriginRequest(new Request("https://app.test/api/chat",{method:"POST",headers:{Origin:"https://evil.test"}}))).toBe(false);expect(isSameOriginRequest(new Request("https://app.test/api/chat",{method:"POST"}))).toBe(false)});
});
