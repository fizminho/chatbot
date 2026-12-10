import { useEffect, useRef, useState, type ReactNode } from "react";
import { loadChatHistory, sendChatMessage, type ChatMessage } from "../api/assistant";
import { Button, Card, SectionHeading } from "../components/ui";
import "../workspace-parity.css";

const SESSION_KEY = "portfolio-advisor-session-v1";
const INTRO: ChatMessage = { role: "assistant", content: "Your portfolio workspace is ready. Ask a question or choose a focused prompt below." };
const PROMPTS = [
  { group: "Portfolio review", items: [
    ["Latest news & portfolio decision", "Review my entire portfolio using the latest available report and related company or market news. Use combined MYR NAV for cross-currency weights, concentration, portfolio stop-risk and performance across USD and MYR. Compare each holding with its technical indicators, freshness, SL, TP1, TP2, trailing stop and deterministic decision overlay. Explain facts, risks, uncertainty and review triggers. Do not invent figures or create trade instructions."],
    ["Review my holdings", "Review all current holdings and rank which need attention first. Use the latest available market data, freshness, indicators, news, deterministic decision overlay, SL, TP1, TP2 and trailing stop. Use combined MYR portfolio weights and risk across USD and MYR. Explain why each position needs attention and what evidence would change the assessment. Do not invent figures or override deterministic risk gates."],
    ["Portfolio risk & available cash", "Review portfolio risk using combined MYR NAV across USD and MYR holdings: position weights, concentration, stop-loss exposure, cash weight and performance. Separately show each native-currency wallet and only assess affordability using cash in the trade currency. Flag missing FX, stale prices and incomplete valuations. Do not imply wallets are converted or transferred."],
    ["Deep-dive one holding", "Deep-dive [TICKER] using validated market data, freshness, relevant dated news and available indicators. Compare price with average cost, deterministic decision overlay, SL, TP1, TP2, trailing stop, combined MYR portfolio weight and native-currency cash constraints. Separate confirmed facts from unverified headlines and explain what would change the thesis. Never override the deterministic decision or invent a trade instruction."],
  ]},
  { group: "Setup & position planning", items: [
    ["Should I buy more?", "Assess whether any existing holding has a valid add-more setup. Check latest price freshness, news, technical setup, average cost, native-currency wallet cash, fees, lot size, combined MYR concentration and downside risk. Use only a supplied sized scenario; if purchase size is missing, say add-more is not assessed. Never invent a budget or quantity, and do not recommend adding when a deterministic risk gate blocks it."],
    ["Analyse a potential buy", "Analyse [TICKER] as a hypothetical opportunity using the latest validated market data. Use the deterministic Potential Buy engine for entry, SL, TP1, TP2, reward/risk, fees, lot size, native-currency cash affordability and combined MYR portfolio impact. Clearly distinguish Potential Setup, Wait for Entry, Avoid Adding Risk and unavailable/incomplete data. Ask only for essential missing inputs. Do not turn a loser-list ranking into a buy signal or invent a budget, quantity or price."],
    ["Show TP1 / TP2 / SL quantities", "Explain the deterministic exit plan for each eligible sellable holding. Show supplied TP1 partial-sale quantity, TP2 remaining quantity after TP1, and SL quantity for the current holding. Respect actual recorded TP1 completion, broker/security increments, non-sellable holdings and unknown broker rules. Do not invent allocations or imply an order was placed."],
  ]},
  { group: "Reports", items: [["Full portfolio report", "/report"]] },
] as const;

function sessionId() {
  let id = window.localStorage.getItem(SESSION_KEY);
  if (!id) { id = window.crypto.randomUUID(); window.localStorage.setItem(SESSION_KEY, id); }
  return id;
}
function safeLink(value: string) {
  try { const url = new URL(value); return url.protocol === "https:" ? url.toString() : null; } catch { return null; }
}
function inlineMarkdown(value: string): ReactNode[] {
  const pattern = /(\[[^\]]+\]\(https:\/\/[^)\s]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  const nodes: ReactNode[] = [];
  let at = 0, index = 0;
  for (const match of value.matchAll(pattern)) {
    const raw = match[0], start = match.index ?? 0;
    if (start > at) nodes.push(value.slice(at, start));
    if (raw.startsWith("[")) {
      const parsed = raw.match(/^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/);
      const href = parsed ? safeLink(parsed[2]) : null;
      nodes.push(href ? <a key={index++} href={href} target="_blank" rel="noopener noreferrer">{parsed?.[1]}</a> : raw);
    } else if (raw.startsWith("**")) nodes.push(<strong key={index++}>{raw.slice(2, -2)}</strong>);
    else if (raw.startsWith("`")) nodes.push(<code key={index++}>{raw.slice(1, -1)}</code>);
    else nodes.push(<em key={index++}>{raw.slice(1, -1)}</em>);
    at = start + raw.length;
  }
  if (at < value.length) nodes.push(value.slice(at));
  return nodes;
}
function Markdown({ content }: { content: string }) {
  const lines = content.replace(/\r/g, "").split("\n");
  const output: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i], trimmed = line.trim();
    if (!trimmed) { i++; continue; }
    if (trimmed.startsWith(":::details ")) {
      const title = trimmed.slice(11), body: string[] = []; i++;
      while (i < lines.length && lines[i].trim() !== ":::") body.push(lines[i++]);
      if (i < lines.length) i++;
      output.push(<details key={i}><summary>{title}</summary><Markdown content={body.join("\n")} /></details>);
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const rows = [line, ...[]]; i += 2;
      while (i < lines.length && lines[i].includes("|")) rows.push(lines[i++]);
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map(v => v.trim());
      output.push(<div className="chat-table-scroll" key={i}><table><thead><tr>{cells(rows[0]).map((v,j)=><th key={j}>{inlineMarkdown(v)}</th>)}</tr></thead><tbody>{rows.slice(1).map((row,j)=><tr key={j}>{cells(row).map((v,k)=><td key={k}>{inlineMarkdown(v)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (heading) { const level = heading[1].length; const text = inlineMarkdown(heading[2]); output.push(level===1?<h2 key={i}>{text}</h2>:level===2?<h3 key={i}>{text}</h3>:<h4 key={i}>{text}</h4>); i++; continue; }
    if (/^[-*]\s/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*]\s/, ""));
      output.push(<ul key={i}>{items.map((item,j)=><li key={j}>{inlineMarkdown(item)}</li>)}</ul>); continue;
    }
    if (/^\d+\.\s/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+\.\s/, ""));
      output.push(<ol key={i}>{items.map((item,j)=><li key={j}>{inlineMarkdown(item)}</li>)}</ol>); continue;
    }
    output.push(<p key={i}>{inlineMarkdown(trimmed)}</p>); i++;
  }
  return <div className="chat-markdown">{output}</div>;
}
export function ChatWorkspace() {
  const [messages,setMessages]=useState<ChatMessage[]>([INTRO]),[session,setSession]=useState(""),[value,setValue]=useState(""),[loading,setLoading]=useState(false),[historyLoading,setHistoryLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const endRef=useRef<HTMLDivElement|null>(null),inputRef=useRef<HTMLTextAreaElement|null>(null);
  useEffect(()=>{const id=sessionId();setSession(id);const controller=new AbortController();loadChatHistory(id,controller.signal).then(data=>{if(data.messages?.length)setMessages(data.messages.filter(m=>["user","assistant"].includes(m.role)&&typeof m.content==="string"));}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Chat history is temporarily unavailable.")}).finally(()=>{if(!controller.signal.aborted)setHistoryLoading(false)});return()=>controller.abort()},[]);
  useEffect(()=>{endRef.current?.scrollIntoView({behavior:"smooth",block:"end"})},[messages,loading]);
  function insertPrompt(prompt: string) { setValue(prompt); requestAnimationFrame(()=>{inputRef.current?.focus();const end=inputRef.current?.value.length??prompt.length;inputRef.current?.setSelectionRange(end,end);}); }
  async function copyReply(content: string) { try { await navigator.clipboard.writeText(content);setNotice("Assistant reply copied."); } catch { setNotice("Copy is unavailable in this browser. Select the reply text and copy it manually."); } }
  async function copyConversation() { try { await navigator.clipboard.writeText(messages.map(message=>(message.role==="user"?"You":"Assistant")+":\n"+message.content).join("\n\n"));setNotice("Conversation copied."); } catch { setNotice("Copy is unavailable in this browser. Select the conversation text and copy it manually."); } }
  async function submit(message = value.trim()) {
    if (!message || loading || !session) return;
    setError("");setNotice("");setMessages(rows=>[...rows,{role:"user",content:message}]);setValue("");setLoading(true);
    try { const response=await sendChatMessage(message,session);setMessages(rows=>[...rows,{role:"assistant",content:response.reply}]); }
    catch(e) { setError(e instanceof Error?e.message:"The message could not be sent. Check your connection and try again."); }
    finally { setLoading(false);inputRef.current?.focus(); }
  }
  return <main className="dashboard-main chat-workspace"><div className="dashboard-heading"><div><p className="eyebrow">ASK YOUR PORTFOLIO</p><h1>AI Chat</h1><p className="muted">Portfolio-aware questions, deterministic report context and read-only analysis. No trades or orders are placed.</p></div></div>
    <section className="dashboard-section"><SectionHeading eyebrow="01 / Suggested prompts" title="Start with a focused review" description="Prompts use the current portfolio direction and keep native-currency cash separate from combined MYR valuation."/><div className="chat-prompt-grid">{PROMPTS.map(group=><Card key={group.group}><h3>{group.group}</h3><div className="chat-prompt-list">{group.items.map(([label,prompt])=><button type="button" className="chat-prompt" key={label} onClick={()=>insertPrompt(prompt)}>{label}<span aria-hidden="true">↗</span></button>)}</div></Card>)}</div></section>
    <section className="dashboard-section"><SectionHeading eyebrow="02 / Conversation" title="Portfolio assistant" description={historyLoading?"Loading cached conversation…":"Conversation context is held in the existing short-lived Worker cache."} action={<Button size="small" variant="secondary" disabled={!messages.length} onClick={()=>void copyConversation()}>Copy conversation</Button>}/><Card className="chat-panel"><div className="chat-messages" role="log" aria-live="polite" aria-relevant="additions text">{messages.map((message,index)=><article className={"chat-message "+message.role} key={index}><div className="chat-avatar" aria-hidden="true">{message.role==="user"?"Y":"S"}</div><div className="chat-message-body"><div className="chat-bubble"><Markdown content={message.content}/></div>{message.role==="assistant"&&<div className="chat-message-actions"><Button size="small" variant="quiet" onClick={()=>void copyReply(message.content)}>Copy reply</Button></div>}</div></article>)}{loading&&<article className="chat-message assistant"><div className="chat-avatar" aria-hidden="true">S</div><div className="chat-bubble chat-typing" role="status">Preparing portfolio response…</div></article>}<div ref={endRef}/></div>
      <form className="chat-composer" onSubmit={e=>{e.preventDefault();void submit()}}><label className="sr-only" htmlFor="react-chat-input">Your message</label><textarea ref={inputRef} id="react-chat-input" value={value} maxLength={4000} rows={2} placeholder="Ask about your portfolio…" onChange={e=>setValue(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();void submit()}}}/><Button type="submit" disabled={!value.trim()||loading||!session}>{loading?"Sending…":"Send"}</Button></form>
      {error&&<p className="form-warning" role="alert">{error}</p>}{notice&&<p className="muted" role="status">{notice}</p>}<p className="muted chat-footnote">Session continuity uses the existing chat session key. Message history remains in the Worker cache and is not added to the portfolio ledger.</p>
    </Card></section></main>;
}
