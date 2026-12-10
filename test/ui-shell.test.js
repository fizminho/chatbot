import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const overhaulCss = readFileSync(new URL("../public/ui-overhaul.css", import.meta.url), "utf8");
const domJs = readFileSync(new URL("../public/modules/dom.js", import.meta.url), "utf8");
const formatJs = readFileSync(new URL("../public/modules/format.js", import.meta.url), "utf8");
const markdownJs = readFileSync(new URL("../public/modules/markdown.js", import.meta.url), "utf8");
const decisionJs = readFileSync(new URL("../public/modules/decision.js", import.meta.url), "utf8");
const positionJs = readFileSync(new URL("../public/modules/position.js", import.meta.url), "utf8");
const researchArtifactJs = readFileSync(new URL("../public/modules/research-artifact.js", import.meta.url), "utf8");
const opportunityJs = readFileSync(new URL("../public/modules/opportunities.js", import.meta.url), "utf8");
const dashboardJs = readFileSync(new URL("../public/modules/dashboard.js", import.meta.url), "utf8");
const newsJs = readFileSync(new URL("../public/modules/news.js", import.meta.url), "utf8");
const holdingsJs = readFileSync(new URL("../public/modules/holdings.js", import.meta.url), "utf8");
const chatJs = readFileSync(new URL("../public/modules/chat.js", import.meta.url), "utf8");

describe("calm mobile-first visual layer", () => {
  it("loads the dedicated visual layer after the established stylesheet", () => {
    expect(html.indexOf("/styles.css")).toBeLessThan(html.indexOf("/ui-overhaul.css"));
    expect(html).toContain('id="main-content" class="main-content" tabindex="-1"');
    expect(html).toContain('class="skip-link" href="#main-content"');
  });

  it("defines phone, compact-tablet and desktop layouts with safe-area spacing", () => {
    expect(overhaulCss).toContain("@media (max-width: 520px)");
    expect(overhaulCss).toContain("@media (min-width: 521px) and (max-width: 759px)");
    expect(overhaulCss).toContain("@media (min-width: 760px)");
    expect(overhaulCss).toContain("env(safe-area-inset-bottom)");
    expect(overhaulCss).toMatch(/\.bottom-nav\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/s);
    expect(overhaulCss).toMatch(/\.bottom-nav \.nav-item\s*\{[^}]*min-height:\s*52px/s);
  });

  it("keeps motion immediate and provides a visible keyboard focus treatment", () => {
    expect(overhaulCss).toContain("transition: none !important");
    expect(overhaulCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(overhaulCss).toContain("button:focus-visible");
    expect(overhaulCss).toContain(".skip-link:focus");
  });
});

describe("mobile navigation shell", () => {
  it("keeps five primary destinations in one bottom-navigation row", () => {
    const nav = html.match(/<nav class="bottom-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    expect([...nav.matchAll(/class="nav-item(?: active)?"/g)]).toHaveLength(5);
    expect(css).toMatch(/\.bottom-nav\{[^}]*grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  });

  it("keeps every view reachable from the primary navigation or More hub", () => {
    const destinations = ["overview", "holdings", "analysis", "activity", "more", "movers", "performance", "assistant", "opportunities"];
    for (const destination of destinations) {
      expect(html).toContain(`data-view="${destination}"`);
      expect(html).toContain(`id="view-${destination}"`);
    }
  });
});

const appJs = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

describe("v2 UX additions", () => {
  it("exposes news panels, holdings sort/filter and keeps five nav destinations", () => {
    for (const id of ["news-content", "news-refresh", "position-news", "holding-sort", "holding-status", "holding-reset", "holdings-count"]) {
      expect(html).toContain(`id="${id}"`);
    }
    const nav = html.match(/<nav class="bottom-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    expect([...nav.matchAll(/class="nav-item(?: active)?"/g)]).toHaveLength(5);
  });

  it("only links https headlines with noopener and uses text nodes for feed content", () => {
    expect(newsJs).toContain("safeHttps");
    expect(newsJs).toContain("export function renderNewsInto");
    expect(newsJs).toContain("export function renderHoldingAnalyses");
    expect(newsJs).not.toContain("innerHTML");
    expect(newsJs).toContain("noopener noreferrer");
    expect(appJs).not.toMatch(/news[\s\S]{0,200}innerHTML/);
  });

  it("renders collapsed decision panels with text nodes rather than HTML", () => {
    expect(appJs).not.toMatch(/decision.*innerHTML/i);
  });
  it("supports deep links via the URL hash", () => {
    expect(appJs).toContain("popstate");
    expect(appJs).toContain("routeFromLocation");
  });
});


describe("Decision V2 position interface", () => {
  it("shows the deterministic decision panel and its explanatory sections", () => {
    expect(html).toContain('id="decision-panel"');
    expect(html).toContain('id="decision-chip"');
    expect(html).toContain('id="decision-content"');
    for (const label of ["What supports it","What argues against it","Invalidation","Safety gates active","Why adding is not supported"]) {
      expect(decisionJs).toContain(label);
    }
    expect(decisionJs).toContain("function renderDecisionPanel(summary)");
    expect(decisionJs).toContain("function decisionChip(d)");
  });
  it("renders the deterministic structured research artifact without HTML injection", () => {
    expect(html).toContain('id="position-research-artifact"');
    expect(html).toContain('id="position-research-content"');
    expect(positionJs).toContain("export function renderResearchArtifact");
    expect(positionJs).not.toContain("innerHTML");
    expect(researchArtifactJs).not.toContain("innerHTML");
    expect(researchArtifactJs).toContain('epistemicLabels={observed:"Observed",derived:"Derived",inferred:"Inferred",unknown:"Unknown"}');
    expect(html).toContain('id="opportunity-research-content"');
    expect(opportunityJs).toContain("renderResearchArtifactInto");
    expect(appJs).toContain("renderResearchArtifact(summary.researchArtifact)");
  });
  it("uses the decision action queue for attention and keeps dynamic content in text nodes", () => {
    expect(dashboardJs).toContain("report.actionQueue||[]");
    expect(dashboardJs).toContain("decisionNeedsAttention(p)");
    expect(decisionJs).not.toContain("innerHTML");
    expect(decisionJs).toContain("Why adding is not supported");
    expect(appJs).not.toMatch(/decision-content[\\s\\S]{0,500}innerHTML/);
  });
});

describe("accounting V2 interface", () => {
  it("exposes per-currency TWR and XIRR without a combined return label", () => {
    expect(appJs).toContain("Time-weighted return");
    expect(appJs).toContain("Money-weighted return (XIRR)");
    expect(appJs).toContain("Unavailable");
  });

  it("captures ticker-linked dividend details and offers manual historical FX rates", () => {
    for (const label of ["Ticker", "Gross amount (optional)", "Tax withheld (optional)", "Pay date (optional)"]) {
      expect(appJs).toContain(label);
    }
    expect(appJs).toContain("/fxrate ");
    expect(appJs).toContain("usd_myr_rate");
  });
});

describe("transaction action modal", () => {
  it("restores the form fields whenever a new action is opened", () => {
    const openAction = appJs.slice(appJs.indexOf("function openAction("), appJs.indexOf("\nfunction closeAction("));
    expect(openAction).toContain('fields.hidden=false;');
    expect(openAction).toMatch(/fields\.hidden=false;fields\.replaceChildren\(\)/);
    for (const mode of ['"trade"', '"edit"']) expect(openAction).toContain(mode);
  });
});

describe("Daily Losers full-universe potential setup screen",()=>{
 it("keeps the existing US and Bursa providers and removes the top-20 presentation",()=>{
  for(const id of ["losers-us-refresh","losers-my-refresh","losers-status","losers-results","losers-run-baseline"])expect(html).toContain(`id="${id}"`);
  expect(html).toContain("Refresh US list + V1");
  expect(html).toContain("Refresh Bursa list + V1");
  expect(html).toContain("Potential Setups");
  expect(html).toContain("Potential buys and confirmed setups");
  expect(html).toContain("Process all remaining V2 queue");
  expect(html).not.toContain("Top 20 Losers");
  expect(html).toContain('id="losers-us-budget"');
  expect(appJs).toContain("/api/opportunities/losers");
  expect(opportunityJs).toContain("candidate_stabilising");
  expect(opportunityJs).toContain("V1 Potential Buy / V2 Research");
 });
 it("keeps the shared basket and live evaluation while hiding non-setup watchlists",()=>{
  for(const id of ["losers-basket-budget","losers-basket-currency","losers-basket-max-names","losers-basket-plan","losers-basket-result","losers-evaluation-load","losers-evaluation-result"])expect(html).toContain(`id="${id}"`);
  expect(html).not.toContain('id="losers-triggered"');
  expect(html).toContain("How to read this:");
  expect(appJs).toContain("/api/opportunities/losers/plan");
  expect(appJs).toContain("/api/opportunities/losers/evaluation");
  expect(opportunityJs).not.toContain("Triggered since last visit");
  expect(opportunityJs).toContain("candidate_stabilising");
  expect(appJs).not.toContain("shadow");
  expect(appJs).toContain("saved.version!==2");
  expect(appJs).not.toContain("Potential Buy");
  const basketUi=opportunityJs.slice(opportunityJs.indexOf("function renderLoserBasketPlan"),opportunityJs.indexOf("function renderLoserEvaluation"));
  const evaluationUi=opportunityJs.slice(opportunityJs.indexOf("function renderLoserEvaluation"),opportunityJs.indexOf("function showLoserFailure"));
  expect(basketUi).not.toContain("innerHTML");
  expect(evaluationUi).not.toContain("innerHTML");
 });
 it("runs the original V1 opportunity analysis separately from the V2 research queue",()=>{
  expect(html).toContain('id="losers-us-budget"');
  expect(html).toContain('id="losers-my-budget"');
  expect(appJs).toContain("async function runLegacyV1Market(market,button=null)");
  expect(appJs).toContain('fetch("/api/opportunities/analyse"');
  expect(appJs).toContain("spend:budget");
  expect(appJs).toContain("candidate.yahooSymbol=analysis.yahooSymbol||candidate.yahooSymbol");
  expect(appJs).not.toContain("candidate.symbolResolutionError||!candidate.yahooSymbol");
  expect(appJs).toContain("candidate.analysisResult=");
  expect(appJs).toContain("await runLegacyV1Market(updated)");
  const v1Refresh=appJs.slice(appJs.indexOf("async function refreshLoserList("),appJs.indexOf("async function refreshLoserV2("));
  expect(v1Refresh).not.toContain("drainLoserQueue");
  expect(v1Refresh).toContain("V2 queue processing is separate");
  expect(appJs).toContain('fetchLoserList(market,"assessments")');
  expect(html).toContain('id="losers-us-v2-refresh"');
  expect(html).toContain('id="losers-my-v2-refresh"');
  expect(opportunityJs).toContain('candidate.analysisResult.verdict==="potential_setup"');
  expect(opportunityJs).toContain('candidate.losersV2?.plan?.losersVerdict==="candidate_stabilising"');
  expect(opportunityJs).toContain('renderSavedLoserResult(v1Cell,candidate.analysisResult,market)');
  expect(opportunityJs).toContain("renderLoserV2Result(v2Cell,candidate.losersV2,market)");
  expect(opportunityJs).toContain("V1 Potential Buy");
  expect(appJs).toContain('const LOSER_SNAPSHOT_KEY="sembang-losers-snapshot-v2"');
  expect(appJs).toContain("restoreLoserSnapshot();");
  expect(appJs).toContain("budget.value=String(market.v1AnalysisBudget)");
  expect(appJs).toContain('refreshLoserList("US")');
  expect(appJs).toContain('refreshLoserList("MY")');
  expect(appJs).toContain('"/api/opportunities/losers?market="+market+"&refresh="+encodeURIComponent(refreshMode)');
 });
});


describe("frontend ES module boundary", () => {
  it("loads the app as browser modules and keeps shared view helpers outside the entry point", () => {
    expect(html).toContain('<script type="module" src="/app.js?v=20261209-v1-v2"></script>');
    expect(appJs).toContain('from "./modules/dom.js"');
    expect(appJs).toContain('from "./modules/format.js"');
    expect(chatJs).toContain('from "./markdown.js"');
    expect(newsJs).toContain('from "./markdown.js"');
    expect(appJs).toContain('from "./modules/decision.js"');
    expect(appJs).toContain('from "./modules/position.js?v=20261208-shared-research"');
    expect(appJs).toContain('from "./modules/opportunities.js?v=20261209-v1-v2"');
    expect(appJs).toContain('from "./modules/dashboard.js?v=20261208-v3-triggers"');
    expect(appJs).toContain('from "./modules/news.js"');
    expect(appJs).toContain('from "./modules/holdings.js"');
    expect(appJs).toContain('from "./modules/chat.js"');
    expect(chatJs).toContain("export function initChat");
    expect(chatJs).toContain("Copy all");
    expect(chatJs).toContain("portfolio-advisor-session-v1");
    expect(chatJs).not.toContain("innerHTML");
    expect(holdingsJs).toContain("export function renderHoldingsView");
    expect(holdingsJs).not.toContain("innerHTML");
    expect(dashboardJs).toContain("function renderAnalysis(report)");
    expect(dashboardJs).toContain("function renderDataQuality(report)");
    expect(dashboardJs).toContain("export function renderDashboard");
    expect(html).toContain('id="decision-trigger-content"');
    expect(dashboardJs).toContain("/api/decision-triggers");
    expect(dashboardJs).toContain("/api/decision-triggers/ack");
    expect(dashboardJs).not.toContain("innerHTML");
    for (const name of ["renderLoserMarkets","renderLoserBasketPlan","renderLoserEvaluation","renderOpportunityWallets","renderOpportunity"]) expect(opportunityJs).toContain("export function "+name);
    expect(opportunityJs).not.toContain("innerHTML");
    for (const name of ["renderPositionLevels","renderIndicators","renderEvidenceImprovement","renderPositionHistory"]) expect(positionJs).toContain("export function "+name);
    expect(positionJs).not.toContain("innerHTML");
    expect(decisionJs).toContain("export function renderDecisionPanel");
    expect(domJs).toContain("export const $ =");
    expect(domJs).toContain("export const $$ =");
    expect(domJs).toContain("export function chip(");
    expect(domJs).toContain("export function el(");
    expect(markdownJs).toContain("function appendInline(");
    expect(markdownJs).toContain("function renderTable(");
    expect(markdownJs).toContain("export function renderMarkdown(");
    expect(markdownJs).toContain("noopener noreferrer");
    expect(formatJs).toContain("export function number(");
    expect(formatJs).toContain("export function money(");
    expect(formatJs).toContain("export function signedMoney(");
    expect(appJs).not.toContain("function signedMoney(");
  });
});


describe("UI-12 anti-slop navigation and hierarchy", () => {
  it("keeps the primary navigation to five destinations and moves secondary tools into More", () => {
    const nav = html.match(/<nav class="bottom-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    expect([...nav.matchAll(/class="nav-item(?: active)?"/g)]).toHaveLength(5);
    for (const view of ["performance", "movers", "opportunities", "assistant"]) {
      expect(html).toContain(`data-view="${view}"`);
    }
    expect(html).toContain('id="view-more"');
    expect(appJs).toContain('["performance","movers","assistant","opportunities"].includes(name)?"more":name');
  });

  it("keeps native-currency summaries ahead of the smaller indicative FX view", () => {
    expect(html.indexOf('id="currency-cards"')).toBeLessThan(html.indexOf('class="hero-card fx-summary"'));
    expect(html).toContain('class="overview-actions"');
    expect(overhaulCss).toContain(".hero-card.fx-summary");
    expect(overhaulCss).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
  });
});


describe("UI-12B holdings scan", () => {
  it("keeps search, currency, status and sort controls available with touch-sized targets", () => {
    for (const id of ["holding-search", "currency-filter", "holding-status", "holding-sort", "holding-reset", "holdings-count", "holdings-list"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(overhaulCss).toContain("#view-holdings .toolbar-secondary");
    expect(overhaulCss).toContain("min-height: 44px");
    expect(overhaulCss).toContain("@media (max-width: 520px)");
  });
  it("preserves currency, price freshness, decision context and trade actions in each holding", () => {
    expect(holdingsJs).toContain('v.currency+" · "+number(v.quantity,4)+" units"');
    expect(holdingsJs).toContain('(p.source||"unavailable")+" · "+(p.asOf||"undated")');
    expect(holdingsJs).toContain('["Stop",b.stopLoss],["TP1",b.takeProfit1],["TP2",b.takeProfit2]');
    expect(holdingsJs).toContain('trade.dataset.action="trade"');
  });
});


describe("UI-12C position decision-first hierarchy", () => {
  it("places the deterministic decision and current risk levels before the price chart", () => {
    const position = html.slice(html.indexOf('id="view-position"'), html.indexOf('id="view-activity"'));
    expect(position.indexOf('id="decision-panel"')).toBeLessThan(position.indexOf('id="position-levels"'));
    expect(position.indexOf('id="position-levels"')).toBeLessThan(position.indexOf('class="panel chart-panel"'));
    expect(position).toContain('id="position-research-artifact"');
    expect(position).toContain('id="evidence-improvement"');
  });
  it("keeps invalidation and chart timeframe controls readable and touch accessible", () => {
    expect(decisionJs).toContain('section("Invalidation"');
    expect(overhaulCss).toContain("#view-position .decision-cell");
    expect(overhaulCss).toContain("#view-position .chart-ranges button");
    expect(overhaulCss).toContain("min-height: 44px");
  });
  it("preserves price-source disclaimers and the distinction between levels and broker orders", () => {
    expect(html).toContain("Stop and target overlays are calculated reference levels, not broker orders");
    expect(positionJs).toContain("Touching a target does not record a sale or place an order");
    expect(positionJs).toContain("Evidence quality, not probability of profit");
  });
});


describe("UI-12D analysis and research separation",()=>{
 it("separates portfolio risk, evidence quality and market discovery into named tasks",()=>{
  const analysis=html.slice(html.indexOf('id="view-analysis"'),html.indexOf('id="view-opportunities"'));
  expect(analysis).toContain('aria-label="Analysis sections"');
  expect(analysis).toContain('id="risk-section-title"');
  expect(analysis).toContain('id="quality-section-title"');
  expect(analysis).toContain('id="discovery-section-title"');
  expect(analysis.indexOf('id="risk-section-title"')).toBeLessThan(analysis.indexOf('id="quality-section-title"'));
  expect(analysis.indexOf('id="quality-section-title"')).toBeLessThan(analysis.indexOf('id="discovery-section-title"'));
 });
 it("labels Daily Losers as discovery and Opportunities as a separate hypothetical assessment",()=>{
  const analysis=html.slice(html.indexOf('id="view-analysis"'),html.indexOf('id="view-opportunities"'));
  expect(analysis).toContain('data-view="movers"');
  expect(analysis).toContain('data-view="opportunities"');
  expect(analysis).toContain("not evidence of net selling or a buy signal");
  expect(analysis).toContain("hypothetical and read-only");
  expect(opportunityJs).toContain("V1 Potential Buy uses the original opportunity, portfolio-fit and budget sizing calculation.");
  expect(html).toContain("separate technical setup and portfolio-fit simulation");
 });
 it("styles the three analysis tasks responsively without changing calculations",()=>{
  expect(overhaulCss).toContain("#view-analysis .analysis-task-intro");
  expect(overhaulCss).toContain("#view-analysis .analysis-discovery-links");
  expect(overhaulCss).toContain("@media(min-width:760px)");
  expect(overhaulCss).toContain("min-height:120px");
 });
});


describe("UI-12F markup integrity and structured research hierarchy",()=>{
 it("opens every view with a section tag so HTML attributes cannot leak into page text",()=>{
  const viewOpenings=[...html.matchAll(/<section\b[^>]*id="view-[^"]+"[^>]*>/g)];
  const viewIds=[...html.matchAll(/id="(view-[^"]+)"/g)].map(match=>match[1]);
  expect(viewOpenings).toHaveLength(viewIds.length);
  expect(html).not.toMatch(/\nid="view-[^"]+" class="view"/);
  expect(html).toContain('<section id="view-assistant" class="view" aria-labelledby="assistant-title">');
 });
 it("groups structured research into investment case, review framework and research integrity",()=>{
  for(const label of ["Investment case","Review framework","Research integrity"])expect(researchArtifactJs).toContain('group("'+label+'"');
  expect(researchArtifactJs).toContain("research-artifact-change-grid");
  expect(researchArtifactJs).toContain("research-artifact-provenance-list");
  expect(overhaulCss).toContain(".research-artifact-group");
  expect(overhaulCss).toContain("@media(max-width:520px)");
  expect(researchArtifactJs).not.toContain("innerHTML");
 });
});

describe("UI-12E activity, performance and assistant workflows",()=>{
 it("puts the unified ledger first and keeps cash balances and backup tools as separate sections",()=>{
  const activity=html.slice(html.indexOf('id="view-activity"'),html.indexOf('id="view-assistant"'));
  expect(activity.indexOf('id="ledger-section-title"')).toBeLessThan(activity.indexOf('id="cash-section-title"'));
  expect(activity.indexOf('id="cash-section-title"')).toBeLessThan(activity.indexOf('id="backup-section-title"'));
  for(const id of ["activity-type-filter","activity-currency-filter","activity-search","activity-list","activity-load-more","cash-balance-cards","export-backup","confirm-restore"])expect(activity).toContain('id="'+id+'"');
  expect(activity).toContain("Trades and cash movements remain separate source records");
  expect(appJs).toContain("/api/activity?limit=50");
  expect(appJs).toContain("/api/cash-movements?limit=50");
 });
 it("places per-currency and incomplete-snapshot guidance beside the performance controls",()=>{
  const performance=html.slice(html.indexOf('id="view-performance"'),html.indexOf('id="view-position"'));
  expect(performance.indexOf('class="performance-methodology"')).toBeLessThan(performance.indexOf('class="performance-controls"'));
  expect(performance).toContain("USD and MYR histories are shown separately");
  expect(performance).toContain("Snapshots can contain gaps");
  expect(performance).toContain("TWR uses period-end external-flow timing");
  expect(performance).toContain("XIRR uses dated external cash flows");
  expect(appJs).toContain("Time-weighted return");
  expect(appJs).toContain("Money-weighted return (XIRR)");
 });
 it("groups assistant prompts by task while keeping chat optional and read-only",()=>{
  const assistant=html.slice(html.indexOf('id="view-assistant"'),html.indexOf('id="view-more"'));
  for(const label of ["Portfolio review","Setup & position planning","Reports"])expect(assistant).toContain('aria-label="'+label+'"');
  expect([...assistant.matchAll(/data-prompt=/g)]).toHaveLength(8);
  expect(assistant).toContain("Chat is optional");
  expect(assistant).toContain("Read-only analysis. No trades or orders are placed.");
  expect(chatJs).toContain('$$("[data-prompt]")');
  expect(overhaulCss).toContain("#view-assistant .quick-action-group");
  expect(overhaulCss).toContain("#view-assistant .composer");
 });
});


describe("Daily Losers live queue progress",()=>{
 it("loads per-market queue status independently from the saved provider snapshot",()=>{
  expect(appJs).toContain("/api/opportunities/losers/queue-status");
  expect(appJs).toContain("data.markets?.[market]");
  expect(appJs).toContain("startLoserQueuePolling");
  expect(appJs).toContain("60000");
  expect(appJs).toContain("deferred");
  expect(appJs).toContain("no recent heartbeat");
  expect(html).toContain('data-market-progress="US"');
  expect(html).toContain('data-market-progress="MY"');
 });
 it("does not display the historical all-session pending count as the current market queue",()=>{
  expect(opportunityJs).not.toContain('" · Pending "+processing.pendingCandidates');
  expect(opportunityJs).toContain("V1 Potential Buy uses the original opportunity, portfolio-fit and budget sizing calculation.");
 });
});
