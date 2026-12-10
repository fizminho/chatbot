import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read=(p)=>readFileSync(new URL(p,import.meta.url),"utf8");
describe("React AI chat and portfolio news migration",()=>{
 const api=read("../frontend/src/api/assistant.ts"),chat=read("../frontend/src/chat/ChatWorkspace.tsx"),news=read("../frontend/src/news/NewsWorkspace.tsx"),app=read("../frontend/src/App.tsx"),docs=read("../docs/WORKSTREAM_B_ANALYSER_OPPORTUNITIES.md");
 it("uses existing chat and cache-history contracts",()=>{
  expect(api).toContain("/api/history?session_id=");
  expect(api).toContain("/api/chat");
  expect(api).toContain("session_id: sessionId");
  expect(chat).toContain("portfolio-advisor-session-v1");
  expect(chat).toContain("copyReply");
  expect(chat).toContain("Copy reply");
  expect(chat).toContain("Latest news & portfolio decision");
  expect(chat).toContain('["Full portfolio report", "/report"]');
 });
 it("uses the existing portfolio news endpoint and exposes coverage limitations",()=>{
  expect(api).toContain("/api/news");
  expect(api).toContain("?refresh=1");
  expect(news).toContain("const coverage=news?.coverage");
  expect(news).toContain("news.limitations");
  expect(news).toContain("Headlines do not change stops, targets or deterministic decisions.");
 });
 it("adds the screens to React navigation without introducing Worker mutations",()=>{
  expect(app).toContain("<ChatWorkspace />");
  expect(app).toContain("<NewsWorkspace />");
  expect(chat).not.toContain("/api/positions/");
  expect(news).not.toContain("/api/positions/");
  expect(docs).toContain("No Worker routes");
 });
});
