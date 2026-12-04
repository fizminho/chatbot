#!/usr/bin/env node
import { createRequire } from "node:module";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DATA_DIR = resolve(ROOT, "data/backtest");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const Module = require("node:module");

// Load the repository's actual TypeScript calculation modules without adding a runtime dependency.
Module._extensions[".ts"] = (module, filename) => {
  const source = require("node:fs").readFileSync(filename, "utf8");
  const output = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true });
  module._compile(output, filename);
};

const { calculateIndicators } = require("../../src/calc/indicators.ts");
const { calculateIndicatorsV2 } = require("../../src/calc/indicators-v2.ts");
const { calculateBracket } = require("../../src/calc/brackets.ts");
const { calculateBracketV2 } = require("../../src/calc/brackets-v2.ts");
const { calculateV2Features } = require("../../src/calc/features.ts");
const { classifyRegime, regimeInputFromIndicators } = require("../../src/calc/regime.ts");
const { decidePosition } = require("../../src/calc/decision/index.ts");
const { analyseOpportunity } = require("../../src/calc/opportunity.ts");
const { advisePosition } = require("../../src/calc/management.ts");
const { estimateMoomooMyBuyFees, estimateMoomooMySellFees } = require("../../src/calc/fees.ts");
const { classifyTickMarket } = require("../../src/calc/ticks.ts");
const { summarizeTrades, maximumDrawdownPct, decisionFlipsPer20Bars } = require("../../src/calc/backtest-metrics.ts");

const DEFAULT_MAX_LOSS = 20;
const REL_STRENGTH_SCALE_GRID = [0.75, 1, 1.25];
const STARTING_CAPITAL = 100000;
const ALLOCATION_PCT = 10;
const BASE_SLIPPAGE_BPS = 5;

function args(argv) {
  const out = { input: "data/backtest/dataset.json", download: false, years: 8 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--download") out.download = true;
    else if (argv[i] === "--input") out.input = argv[++i];
    else if (argv[i] === "--years") out.years = Number(argv[++i]);
    else if (argv[i] === "--help") out.help = true;
    else throw new Error("Unknown argument: " + argv[i]);
  }
  if (!Number.isInteger(out.years) || out.years < 8 || out.years > 10) throw new Error("--years must be an integer from 8 to 10.");
  return out;
}

function usage() {
  console.log("Offline V1/V2 backtest (Node 22)\n  node scripts/backtest/run.mjs --download --years 8\n  node scripts/backtest/run.mjs --input data/backtest/dataset.json\nNetwork access is used only with the explicit --download flag. No data is fetched in CI.");
}

async function loadJson(path) { return JSON.parse(await readFile(path, "utf8")); }
async function saveJson(path, value) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, JSON.stringify(value, null, 2) + "\n"); }

async function yahooSeries(symbol, start, end) {
  const url = new URL("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(symbol));
  url.searchParams.set("period1", String(Math.floor(start.getTime() / 1000)));
  url.searchParams.set("period2", String(Math.floor(end.getTime() / 1000)));
  url.searchParams.set("interval", "1d");
  url.searchParams.set("events", "div,splits");
  const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 Sembang-Offline-Research/1.0" } });
  if (!response.ok) throw new Error("Yahoo download failed for " + symbol + ": HTTP " + response.status);
  const body = await response.json();
  const result = body?.chart?.result?.[0];
  if (body?.chart?.error || !result?.timestamp?.length) throw new Error("Yahoo returned no daily history for " + symbol + ".");
  const quote = result.indicators?.quote?.[0] ?? {};
  const adjusted = result.indicators?.adjclose?.[0]?.adjclose ?? [];
  const candles = [];
  for (let i = 0; i < result.timestamp.length; i++) {
    const close = quote.close?.[i], factor = Number.isFinite(adjusted[i]) && Number.isFinite(close) && close > 0 ? adjusted[i] / close : 1;
    const open = quote.open?.[i], high = quote.high?.[i], low = quote.low?.[i];
    if (![close, high, low].every(Number.isFinite) || close <= 0 || high <= 0 || low <= 0) continue;
    const candle = {
      date: new Date(result.timestamp[i] * 1000).toISOString().slice(0, 10),
      timestamp: result.timestamp[i], high: high * factor, low: low * factor, close: close * factor,
    };
    if (Number.isFinite(open) && open > 0 && open >= low && open <= high) candle.open = open * factor;
    const volume = quote.volume?.[i];
    if (Number.isFinite(volume) && volume >= 0) candle.volume = volume;
    candles.push(candle);
  }
  const timezone = result.meta?.exchangeTimezoneName ?? "UTC";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  const exchangeToday = parts.year + "-" + parts.month + "-" + parts.day;
  // Exclude the exchange-local current date so a still-forming daily candle never enters the test.
  const completedCandles = candles.filter(candle => candle.date < exchangeToday);
  return { candles: completedCandles, exchangeName: result.meta?.exchangeName ?? null,
    fullExchangeName: result.meta?.fullExchangeName ?? null, currency: result.meta?.currency ?? null,
    exchangeTimezoneName: timezone };
}

async function downloadDataset(years) {
  const universePath = resolve(DATA_DIR, "universe.json");
  if (!existsSync(universePath)) throw new Error("Missing data/backtest/universe.json. Copy scripts/backtest/universe.example.json and edit it first.");
  const config = await loadJson(universePath);
  if (!Array.isArray(config.universe) || config.universe.length < 30 || config.universe.length > 60) {
    throw new Error("The fixed universe must contain 30–60 instruments. Do not silently test a tiny convenience sample.");
  }
  const universe = config.universe.map(item => ({
    ...item,
    benchmark: item.benchmark ?? (item.market === "MY" ? "^KLSE" : "SPY"),
    strategy: item.strategy ?? "trend",
    lotSize: item.lotSize ?? (item.currency === "MYR" ? 100 : 1),
  }));
  const start = new Date(); start.setUTCFullYear(start.getUTCFullYear() - years); start.setUTCHours(0, 0, 0, 0);
  const end = new Date();
  const symbols = [...new Set([...universe.map(item => item.symbol), ...universe.map(item => item.benchmark).filter(Boolean), "SPY", "^KLSE", "MYR=X"])];
  const series = {}, metadata = {};
  for (const symbol of symbols) {
    console.log("Downloading " + symbol);
    const result = await yahooSeries(symbol, start, end);
    series[symbol] = result.candles;
    metadata[symbol] = { exchangeName: result.exchangeName, fullExchangeName: result.fullExchangeName, currency: result.currency, exchangeTimezoneName: result.exchangeTimezoneName };
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const dataset = { schemaVersion: 1, source: "Yahoo Finance chart API", generatedAt: new Date().toISOString(), completedBarsOnly: true,
    universe, metadata, series, newsEvidence: [], universeSelectionDate: config.universeSelectionDate ?? new Date().toISOString().slice(0, 10) };
  await saveJson(resolve(DATA_DIR, "dataset.json"), dataset);
  console.log("Saved " + symbols.length + " series to data/backtest/dataset.json");
}

function isIsoDate(value) {
  return typeof value === "string" && value.length === 10 && value[4] === "-" && value[7] === "-" &&
    [...value].every((character, index) => index === 4 || index === 7 || (character >= "0" && character <= "9"));
}

function latestOnOrBefore(candles, date, maxCalendarDays = 5) {
  let found = null;
  for (const candle of candles ?? []) {
    if (candle.date <= date) found = candle;
    else break;
  }
  if (!found) return null;
  const age = (Date.parse(date + "T00:00:00Z") - Date.parse(found.date + "T00:00:00Z")) / 86400000;
  return age <= maxCalendarDays ? found : null;
}

function roundLot(value, lot) { return Math.floor((value + 1e-9) / lot) * lot; }
function slipRate(open, previousClose) {
  const gapBps = previousClose > 0 ? Math.abs(open / previousClose - 1) * 10000 : 0;
  return (BASE_SLIPPAGE_BPS + Math.min(50, gapBps * 0.1)) / 10000;
}
function feeEstimate(side, instrument, quantity, price, fx) {
  const market = instrument.currency === "MYR" ? "MY" : "US";
  const fn = side === "buy" ? estimateMoomooMyBuyFees : estimateMoomooMySellFees;
  return fn({ market, instrument: instrument.assetType === "etf" ? "etf" : "equity", quantity, price, usdMyr: fx });
}
function applyRelativeStrengthScale(features, scale) {
  const families = { ...features.families };
  let totalWeight = 0, activeWeight = 0, weightedTotal = 0;
  for (const [name, family] of Object.entries(families)) {
    const multiplier = name === "relative_strength" ? scale : 1;
    const weight = family.weight * multiplier;
    const contribution = family.contribution === null ? null : family.contribution * multiplier;
    families[name] = { ...family, weight, contribution };
    totalWeight += weight;
    if (contribution !== null) {
      activeWeight += weight * family.coverage;
      weightedTotal += contribution;
    }
  }
  return {
    ...features, families,
    researchComposite: activeWeight > 0 ? Math.max(-1, Math.min(1, weightedTotal / activeWeight)) : null,
    weightCoverage: totalWeight > 0 ? activeWeight / totalWeight : 0,
  };
}

function dateIndex(candles, date) {
  let lo = 0, hi = candles.length - 1, result = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (candles[mid].date <= date) { result = mid; lo = mid + 1; } else hi = mid - 1; }
  return result;
}

function signalFor(engine, instrument, candles, index, dataset, state, relStrengthScale) {
  const history = candles.slice(0, index + 1);
  const bar = candles[index], close = bar.close;
  const fxBar = latestOnOrBefore(dataset.series["MYR=X"], bar.date);
  const fx = fxBar?.close ?? null;
  const benchmarkSymbol = instrument.benchmark ?? (instrument.market === "MY" ? "^KLSE" : "SPY");
  const benchmark = (dataset.series[benchmarkSymbol] ?? []).filter(item => item.date <= bar.date);
  const v1 = calculateIndicators(history);
  const averageCost = state.qty > 0 ? state.averageCost : close;
  const v1Bracket = calculateBracket({
    assetType: instrument.assetType, currency: instrument.currency, last: close, averageCost,
    volatilityClass: "normal", atr14: v1.atr14, swingLow20: v1.swing20.low,
    bollingerUpper20: v1.bollinger20.upper, sma30: v1.sma[30],
    high52Week: history.length >= 200 ? Math.max(...history.map(item => item.high)) : null,
    maxLossPct: DEFAULT_MAX_LOSS, adaptive: { ...v1.adaptive, barsAvailable: v1.barsAvailable },
  });
  let v1Action = "WAIT";
  let v1Quantity = 0;
  if (state.qty === 0) {
    const budget = Math.min(state.cash, (state.cash + state.qty * close) * ALLOCATION_PCT / 100);
    const proposedQty = roundLot(budget / close, instrument.lotSize);
    const buyFee = proposedQty > 0 ? feeEstimate("buy", instrument, proposedQty, close, fx) : null;
    const equity = state.cash + state.qty * close;
    const equityMyr = instrument.currency === "MYR" ? equity : fx !== null ? equity * fx : null;
    const opportunity = analyseOpportunity({
      currency: instrument.currency, entry: close, quantity: proposedQty, spend: null,
      fee: buyFee?.totalKnownFees ?? 0, lotSize: instrument.lotSize, cash: state.cash,
      cashComplete: buyFee?.completeness === "complete", existingQuantity: 0,
      existingAverageCost: close, existingMarketValue: 0, portfolioValueMyr: equityMyr,
      usdMyrRate: fx, bracket: v1Bracket, freshnessStatus: "fresh",
    });
    if (opportunity.verdict === "potential_setup") { v1Action = "ADD_CANDIDATE"; v1Quantity = proposedQty; }
    else v1Action = opportunity.verdict.toUpperCase();
  } else {
    const stop = state.stop === null ? v1Bracket.stopLoss : Math.max(state.stop, v1Bracket.stopLoss ?? state.stop);
    const management = advisePosition({
      assetType: instrument.assetType, quantity: state.qty, averageCost: state.averageCost, last: close,
      atr14: v1.adaptive.atr ?? v1.atr14, stopLoss: stop, takeProfit1: state.tp1 ?? v1Bracket.takeProfit1,
      takeProfit2: state.tp2 ?? v1Bracket.takeProfit2, stopAboveCost: stop !== null && stop > state.averageCost,
      bracketStatus: v1Bracket.status, signal: v1.signal.label, rsi14: v1.adaptive.rsi ?? v1.rsi14,
      analysisMode: v1.adaptive.mode, confidence: v1.adaptive.confidence, barsAvailable: v1.barsAvailable,
      atrPeriod: v1.adaptive.atrPeriod, rsiPeriod: v1.adaptive.rsiPeriod, swingPeriod: v1.adaptive.swingPeriod,
      anchoredVwap: v1.adaptive.anchoredVwap, aboveVwapSessions: v1.adaptive.aboveVwapSessions,
      higherSwingLow: v1.adaptive.higherSwingLow,
    });
    v1Action = management.actionLabel === "Exit Review" ? "EXIT_REVIEW" : management.status.toUpperCase();
  }

  if (engine === "v1") return { v1Action, v1Quantity, stop: v1Bracket.stopLoss, tp1: v1Bracket.takeProfit1, tp2: v1Bracket.takeProfit2, atr: v1.adaptive.atr ?? v1.atr14, fx };
  const v2 = calculateIndicatorsV2(history, benchmark);
  const priorV2 = index > 0 ? calculateIndicatorsV2(candles.slice(0, index), benchmark.filter(item => item.date < bar.date)) : null;
  const regime = classifyRegime(regimeInputFromIndicators(v2), priorV2 ? regimeInputFromIndicators(priorV2) : null);
  const tickMarket = instrument.currency === "MYR" ? "BURSA"
    : (instrument.tickMarket ?? (dataset.metadata?.[instrument.symbol]?.exchangeName ? classifyTickMarket("USD", dataset.metadata[instrument.symbol].exchangeName, dataset.metadata[instrument.symbol].fullExchangeName) : "UNKNOWN"));
  const v2Bracket = calculateBracketV2({
    assetType: instrument.assetType, currency: instrument.currency, market: tickMarket,
    last: close, averageCost, atr14: v1.atr14, swingLow20: v1.swing20.low, candles: history,
    indicatorsV2: v2, regime: regime.regime, atrPctPercentile: v2.atrPctPercentile,
    p95AbsGapPct: v2.p95AbsGapPct, high52Week: v2.high52Week,
    bollingerUpper20: v1.bollinger20.upper, maxLossPct: DEFAULT_MAX_LOSS, usdMyrRate: fx,
    feeQuantity: instrument.lotSize,
  });
  const features = applyRelativeStrengthScale(calculateV2Features({ indicators: v2, regime: regime.regime, stopLoss: v2Bracket.stopLoss, riskReward1: v2Bracket.riskReward1 }), relStrengthScale);
  const probeQty = state.qty > 0 ? state.qty : instrument.lotSize;
  const equity = state.cash + state.qty * close;
  const fxComplete = instrument.currency === "MYR" || fx !== null;
  const navMyr = instrument.currency === "MYR" ? equity : fx !== null ? equity * fx : null;
  const weightPct = equity > 0 ? probeQty * close / equity * 100 : null;
  const stopExposurePct = v2Bracket.stopLoss !== null && equity > 0
    ? Math.max(0, close - v2Bracket.stopLoss) * probeQty / equity * 100 : null;
  const projectedQty = state.cash >= instrument.lotSize * close ? instrument.lotSize : null;
  const projectedWeightPct = projectedQty !== null && equity > 0 ? (probeQty + projectedQty) * close / equity * 100 : null;
  const projectedStopPct = projectedQty !== null && v2Bracket.stopLoss !== null && equity > 0
    ? Math.max(0, close - v2Bracket.stopLoss) * (probeQty + projectedQty) / equity * 100 : null;
  const newsRow = (dataset.newsEvidence ?? []).find(item => item.symbol === instrument.symbol && item.date === bar.date);
  const negativeMaterialNews = newsRow ? newsRow.negativeMaterialNews : null;
  const decision = decidePosition({
    ticker: instrument.symbol, asOfDate: bar.date, quantity: probeQty, close,
    stopLoss: state.stop ?? v1Bracket.stopLoss,
    freshness: "fresh", managementStatus: state.qty > 0 && state.stop !== null && close <= state.stop ? "stop_breached" : "monitor",
    analysisMode: v1.adaptive.mode, barsAvailable: v2.barsAvailable,
    strategy: instrument.strategy ?? "trend", regime: regime.regime, indicators: v2,
    features, bracketV2, combinedNavComplete: fxComplete && navMyr !== null,
    combinedWeightPct: weightPct, aggregateStopExposurePct: stopExposurePct,
    projectedAddQuantity: projectedQty, projectedCombinedWeightPct: projectedWeightPct,
    projectedStopExposurePct: projectedStopPct, riskContributionRank: 1, nextEventDate: null,
    negativeMaterialNews, previousDecisions: state.history,
  });
  state.history.unshift({
    action: decision.action, score: decision.score, asOfDate: bar.date,
    entryQualityMet: decision.entryQualityMet, hasActiveGate: decision.gatesTriggered.length > 0,
  });
  state.history = state.history.slice(0, 2);
  return {
    action: decision.action, conviction: decision.conviction, score: decision.score,
    entryQualityMet: decision.entryQualityMet, v1Action, v1Quantity,
    stop: engine === "v1" ? v1Bracket.stopLoss : v2Bracket.stopLoss,
    tp1: engine === "v1" ? v1Bracket.takeProfit1 : v2Bracket.takeProfit1,
    tp2: engine === "v1" ? v1Bracket.takeProfit2 : v2Bracket.takeProfit2,
    atr: v2.atr14 ?? v1.atr14, fx,
  };
}

function closePosition(state, instrument, price, date, reason, fx, trades) {
  const sell = feeEstimate("sell", instrument, state.qty, price, fx);
  const fee = sell?.totalKnownFees ?? 0;
  const pnl = state.realisedPnl + state.qty * price - fee - state.averageCost * state.qty;
  const netR = sell?.completeness === "complete" && state.initialRisk > 0 ? pnl / state.initialRisk : null;
  if (sell?.completeness !== "complete") state.incompleteFeeExits++;
  if (netR !== null && Number.isFinite(netR)) trades.push({
    symbol: instrument.symbol, market: instrument.market, entryDate: state.entryDate, exitDate: date,
    exitReason: reason, exitPrice: price, atrAtExit: state.atr ?? null, netPnl: pnl, netR,
  });
  state.cash += state.qty * price - fee;
  state.qty = 0; state.averageCost = 0; state.stop = null; state.tp1 = null; state.tp2 = null;
  state.initialRisk = 0; state.realisedPnl = 0; state.entryDate = null; state.tp1Done = false;
}

function buyPosition(state, instrument, bar, previousClose, levels, fx, trades) {
  const budget = Math.min(state.cash, STARTING_CAPITAL * ALLOCATION_PCT / 100);
  const slip = slipRate(bar.open, previousClose);
  const price = bar.open * (1 + slip);
  const quantity = roundLot(budget / price, instrument.lotSize);
  if (quantity <= 0) return;
  const fee = feeEstimate("buy", instrument, quantity, price, fx);
  if (!fee || fee.completeness !== "complete" || quantity * price + fee.totalKnownFees > state.cash) return;
  const stop = levels.stop;
  if (stop === null || stop <= 0 || stop >= price) return;
  state.cash -= quantity * price + fee.totalKnownFees;
  state.qty = quantity;
  state.averageCost = (quantity * price + fee.totalKnownFees) / quantity;
  state.stop = stop;
  state.tp1 = levels.tp1;
  state.tp2 = levels.tp2;
  state.initialRisk = (price - stop) * quantity + fee.totalKnownFees;
  state.atr = levels.atr ?? null;
  state.realisedPnl = 0;
  state.entryDate = bar.date;
  state.tp1Done = false;
}

function trimAtTarget(state, instrument, bar, target, fx) {
  if (state.qty <= instrument.lotSize || target === null) return;
  if (bar.high < target) return;
  const quantity = roundLot(state.qty / 2, instrument.lotSize);
  if (quantity <= 0) return;
  const price = Math.max(bar.open, target);
  const fee = feeEstimate("sell", instrument, quantity, price, fx);
  if (!fee || fee.completeness !== "complete") return;
  state.cash += quantity * price - fee.totalKnownFees;
  state.realisedPnl += quantity * price - fee.totalKnownFees - state.averageCost * quantity;
  state.qty -= quantity;
  state.tp1Done = true;
  state.tp1 = null;
}

function simulate(instrument, dataset, startDate, endDate, engine, relStrengthScale = 1) {
  const candles = dataset.series[instrument.symbol] ?? [];
  const dates = candles.filter(c => c.date >= startDate && c.date <= endDate);
  const startIndex = dateIndex(candles, startDate);
  const endIndex = dateIndex(candles, endDate);
  const state = { cash: STARTING_CAPITAL, qty: 0, averageCost: 0, stop: null, tp1: null, tp2: null,
    initialRisk: 0, realisedPnl: 0, entryDate: null, tp1Done: false, history: [], pendingEntry: null, pendingExit: false, atr: null, incompleteFeeExits: 0 };
  // Prime two prior V2 decisions so each validation window starts with genuine hysteresis context.
  if (engine === "v2") {
    for (let warm = Math.max(260, startIndex - 2); warm <= startIndex && warm < candles.length; warm++) {
      signalFor(engine, instrument, candles, warm, dataset, state, relStrengthScale);
    }
  }
  const trades = [], equity = [], actions = [], defensiveEvents = [], convictionForward = [];
  let investedBars = 0;
  for (let i = Math.max(260, startIndex + 1); i <= endIndex && i < candles.length; i++) {
    const bar = candles[i], previous = candles[i - 1];
    const fx = latestOnOrBefore(dataset.series["MYR=X"], bar.date)?.close ?? null;
    if (state.qty > 0 && state.stop !== null && bar.low <= state.stop) {
      const raw = Math.min(bar.open, state.stop);
      closePosition(state, instrument, raw * (1 - slipRate(bar.open, previous.close)), bar.date, "stop", fx, trades);
      state.pendingExit = false;
    } else if (state.qty > 0 && state.pendingExit) {
      closePosition(state, instrument, bar.open * (1 - slipRate(bar.open, previous.close)), bar.date, "exit_review", fx, trades);
      state.pendingExit = false;
    }
    if (state.qty === 0 && state.pendingEntry) {
      buyPosition(state, instrument, bar, previous.close, state.pendingEntry, fx, trades);
      state.pendingEntry = null;
      if (state.qty > 0 && state.stop !== null && bar.low <= state.stop) {
        const raw = Math.min(bar.open, state.stop);
        closePosition(state, instrument, raw * (1 - slipRate(bar.open, previous.close)), bar.date, "stop", fx, trades);
      }
    }
    if (state.qty > 0 && !state.tp1Done) trimAtTarget(state, instrument, bar, state.tp1, fx);

    const signal = signalFor(engine, instrument, candles, i, dataset, state, relStrengthScale);
    const action = engine === "v1" ? signal.v1Action : signal.action;
    actions.push(action);
    if (state.qty > 0) investedBars++;
    if (engine === "v2" && ["TRIM_REVIEW", "REDUCE_RISK", "EXIT_REVIEW"].includes(action) && signal.atr) {
      defensiveEvents.push({ index: i, close: bar.close, atr: signal.atr });
    }
    if (engine === "v2" && (signal.conviction === "high" || signal.conviction === "low") && i + 20 <= endIndex) {
      convictionForward.push({ conviction: signal.conviction, returnPct: (candles[i + 20].close / bar.close - 1) * 100 });
    }
    if (state.qty > 0) {
      state.atr = signal.atr;
      if (signal.stop !== null) state.stop = state.stop === null ? signal.stop : Math.max(state.stop, signal.stop);
      if (state.tp1 === null && !state.tp1Done && signal.tp1 !== null) state.tp1 = signal.tp1;
      if (action === "EXIT_REVIEW") state.pendingExit = true;
    } else if (action === "ADD_CANDIDATE" && signal.stop !== null && signal.tp1 !== null) {
      state.pendingEntry = { stop: signal.stop, tp1: signal.tp1, tp2: signal.tp2, atr: signal.atr };
    }
    equity.push({ date: bar.date, value: state.cash + state.qty * bar.close });
  }
  if (state.qty > 0 && equity.length) {
    const lastBar = candles[endIndex], endFx = latestOnOrBefore(dataset.series["MYR=X"], lastBar.date)?.close ?? null;
    closePosition(state, instrument, lastBar.close * (1 - BASE_SLIPPAGE_BPS / 10000), lastBar.date, "window_end", endFx, trades);
    equity[equity.length - 1].value = state.cash;
  }
  const finalValue = equity.length ? equity[equity.length - 1].value : STARTING_CAPITAL;
  const firstDate = equity[0]?.date ?? null, lastDate = equity[equity.length - 1]?.date ?? null;
  const years = firstDate && lastDate ? Math.max(1 / 252, (Date.parse(lastDate) - Date.parse(firstDate)) / (365.25 * 86400000)) : null;
  const cagrPct = years && finalValue > 0 ? (Math.pow(finalValue / STARTING_CAPITAL, 1 / years) - 1) * 100 : null;
  const maxDd = maximumDrawdownPct(equity.map(item => item.value));
  const stopTrades = trades.filter(item => item.exitReason === "stop");
  let stopRegret = 0;
  for (const trade of stopTrades) {
    const exitIndex = dateIndex(candles, trade.exitDate);
    const future = candles.slice(exitIndex + 1, Math.min(endIndex + 1, exitIndex + 6));
    if (future.some(item => item.close >= trade.exitPrice + (trade.atrAtExit ?? 0))) stopRegret++;
  }
  let defensiveFollow = 0;
  for (const event of defensiveEvents) {
    const future = candles.slice(event.index + 1, Math.min(endIndex + 1, event.index + 6));
    if (future.some(item => item.close <= event.close - event.atr)) defensiveFollow++;
  }
  let baselineDown1Atr = 0, baselineCount = 0;
  for (let i = Math.max(260, startIndex + 1); i < endIndex; i++) {
    const atr = calculateIndicators(candles.slice(0, i + 1)).atr14;
    if (atr === null) continue;
    const future = candles.slice(i + 1, Math.min(endIndex + 1, i + 6));
    if (!future.length) continue;
    baselineCount++;
    if (future.some(item => item.close <= candles[i].close - atr)) baselineDown1Atr++;
  }
  return {
    symbol: instrument.symbol, market: instrument.market, engine, maxLossPct: DEFAULT_MAX_LOSS, relStrengthScale,
    trades, tradeSummary: summarizeTrades(trades), finalValue, returnPct: (finalValue / STARTING_CAPITAL - 1) * 100,
    cagrPct, maxDrawdownPct: maxDd, mar: cagrPct !== null && maxDd !== null && maxDd < 0 ? cagrPct / Math.abs(maxDd) : null,
    timeInMarketPct: equity.length ? investedBars / equity.length * 100 : 0,
    flipsPer20Bars: decisionFlipsPer20Bars(actions),
    stopOutRegretPct: stopTrades.length ? stopRegret / stopTrades.length * 100 : null,
    defensiveFollowThroughPct: defensiveEvents.length ? defensiveFollow / defensiveEvents.length * 100 : null,
    baselineDown1AtrPct: baselineCount ? baselineDown1Atr / baselineCount * 100 : null, baselineDown1AtrCount: baselineCount,
    defensiveEventCount: defensiveEvents.length, stopTradeCount: stopTrades.length, incompleteFeeExits: state.incompleteFeeExits,
    convictionForward: ["high", "low"].map(level => {
      const rows = convictionForward.filter(item => item.conviction === level);
      return { conviction: level, count: rows.length, meanForward20Pct: rows.length ? rows.reduce((sum, item) => sum + item.returnPct, 0) / rows.length : null };
    }),
    equity,
  };
}

function simulateBaselines(instrument, dataset, startDate, endDate) {
  const candles = dataset.series[instrument.symbol] ?? [];
  const startIndex = Math.max(260, dateIndex(candles, startDate) + 1);
  const endIndex = dateIndex(candles, endDate);
  const fxAt = date => latestOnOrBefore(dataset.series["MYR=X"], date)?.close ?? null;
  const baseline = kind => {
    let cash = STARTING_CAPITAL, qty = 0, equity = [], invested = 0;
    for (let i = startIndex; i <= endIndex && i < candles.length; i++) {
      const bar = candles[i], prev = candles[i - 1];
      const closes = candles.slice(0, i + 1).map(item => item.close);
      const priorCloses = candles.slice(0, i).map(item => item.close);
      const priorSma200 = priorCloses.length >= 200 ? priorCloses.slice(-200).reduce((sum, value) => sum + value, 0) / 200 : null;
      const previousShouldHold = kind === "buy_hold" ? i === startIndex + 1 : priorSma200 !== null && prev.close > priorSma200;
      if (qty === 0 && previousShouldHold) {
        const price = bar.open * (1 + slipRate(bar.open, prev.close));
        const count = roundLot(cash / price, instrument.lotSize);
        const fee = feeEstimate("buy", instrument, count, price, fxAt(bar.date));
        if (count > 0 && fee?.completeness === "complete" && count * price + fee.totalKnownFees <= cash) {
          qty = count; cash -= count * price + fee.totalKnownFees;
        }
      } else if (qty > 0 && kind === "sma200" && !previousShouldHold) {
        const price = bar.open * (1 - slipRate(bar.open, prev.close));
        const fee = feeEstimate("sell", instrument, qty, price, fxAt(bar.date));
        if (fee?.completeness === "complete") { cash += qty * price - fee.totalKnownFees; qty = 0; }
      }
      if (qty > 0) invested++;
      equity.push({ date: bar.date, value: cash + qty * bar.close });
    }
    if (qty > 0 && equity.length) {
      const lastBar = candles[endIndex];
      const price = lastBar.close * (1 - BASE_SLIPPAGE_BPS / 10000);
      const fee = feeEstimate("sell", instrument, qty, price, fxAt(lastBar.date));
      if (fee?.completeness === "complete") { cash += qty * price - fee.totalKnownFees; qty = 0; equity[equity.length - 1].value = cash; }
    }
    const finalValue = equity.at(-1)?.value ?? STARTING_CAPITAL;
    const years = equity.length > 1 ? (Date.parse(equity.at(-1).date) - Date.parse(equity[0].date)) / (365.25 * 86400000) : null;
    const cagrPct = years && years > 0 && finalValue > 0 ? (Math.pow(finalValue / STARTING_CAPITAL, 1 / years) - 1) * 100 : null;
    const dd = maximumDrawdownPct(equity.map(item => item.value));
    return { symbol: instrument.symbol, market: instrument.market, engine: kind, finalValue,
      returnPct: (finalValue / STARTING_CAPITAL - 1) * 100, cagrPct, maxDrawdownPct: dd,
      mar: cagrPct !== null && dd !== null && dd < 0 ? cagrPct / Math.abs(dd) : null,
      timeInMarketPct: equity.length ? invested / equity.length * 100 : 0, equity };
  };
  return [baseline("buy_hold"), baseline("sma200")];
}

function dateWindows(dataset) {
  const dates = Object.values(dataset.universe).flatMap(item => dataset.series[item.symbol] ?? []).map(item => item.date).sort();
  const unique = [...new Set(dates)];
  if (unique.length < 800) throw new Error("At least 800 unique sessions are required for a meaningful 3–10 year walk-forward sample.");
  const a = Math.floor(unique.length * 0.6), b = Math.floor(unique.length * 0.8);
  return [
    { name: "calibration_A", start: unique[0], end: unique[a - 1] },
    { name: "validation_B", start: unique[a], end: unique[b - 1] },
    { name: "untouched_holdout", start: unique[b], end: unique.at(-1) },
  ];
}

function summarizeWindow(results) {
  const groups = {};
  for (const row of results) {
    const key = row.market + "/" + row.engine;
    (groups[key] ??= []).push(row);
  }
  return Object.fromEntries(Object.entries(groups).map(([key, rows]) => {
    const tradeRows = rows.flatMap(row => row.trades ?? []);
    const summaries = rows.filter(row => row.cagrPct !== null);
    const high = rows.flatMap(row => row.convictionForward ?? []).filter(item => item.conviction === "high");
    const low = rows.flatMap(row => row.convictionForward ?? []).filter(item => item.conviction === "low");
    const stopCount = rows.reduce((sum, row) => sum + (row.stopTradeCount ?? 0), 0);
    const stopRegretCount = rows.reduce((sum, row) => sum + (row.stopOutRegretPct ?? 0) * (row.stopTradeCount ?? 0) / 100, 0);
    const defensiveCount = rows.reduce((sum, row) => sum + (row.defensiveEventCount ?? 0), 0);
    const defensiveSuccessCount = rows.reduce((sum, row) => sum + (row.defensiveFollowThroughPct ?? 0) * (row.defensiveEventCount ?? 0) / 100, 0);
    return [key, {
      symbols: rows.length, tradeSummary: summarizeTrades(tradeRows),
      meanReturnPct: rows.length ? rows.reduce((sum, row) => sum + row.returnPct, 0) / rows.length : null,
      meanCagrPct: summaries.length ? summaries.reduce((sum, row) => sum + row.cagrPct, 0) / summaries.length : null,
      meanMaxDrawdownPct: summaries.length ? summaries.reduce((sum, row) => sum + (row.maxDrawdownPct ?? 0), 0) / summaries.length : null,
      worstMaxDrawdownPct: summaries.length ? Math.min(...summaries.map(row => row.maxDrawdownPct ?? 0)) : null,
      meanMar: summaries.length ? summaries.reduce((sum, row) => sum + (row.mar ?? 0), 0) / summaries.length : null,
      meanTimeInMarketPct: rows.length ? rows.reduce((sum, row) => sum + row.timeInMarketPct, 0) / rows.length : null,
      meanFlipsPer20Bars: rows.some(row => row.flipsPer20Bars !== null && row.flipsPer20Bars !== undefined) ? rows.reduce((sum, row) => sum + (row.flipsPer20Bars ?? 0), 0) / rows.filter(row => row.flipsPer20Bars !== null && row.flipsPer20Bars !== undefined).length : null,
      stopOutRegretPct: stopCount ? stopRegretCount / stopCount * 100 : null,
      stopTradeCount: stopCount,
      defensiveFollowThroughPct: defensiveCount ? defensiveSuccessCount / defensiveCount * 100 : null,
      defensiveEventCount: defensiveCount,
      highConvictionForward20Pct: high.length ? high.reduce((sum, item) => sum + item.returnPct, 0) / high.length : null,
      highConvictionSamples: high.length,
      lowConvictionForward20Pct: low.length ? low.reduce((sum, item) => sum + item.returnPct, 0) / low.length : null,
      lowConvictionSamples: low.length,
    }];
  }));
}
function markdownReport(report) {
  const lines = [
    "# Offline decision backtest",
    "",
    "- Dataset SHA-256: `" + report.datasetSha256 + "`",
    "- Universe selection date: " + (report.universeSelectionDate ?? "not supplied"),
    "- Symbols: " + report.symbolCount + " | Source: " + report.source,
    "- Windows: A " + report.windows[0].start + " to " + report.windows[0].end + "; B " + report.windows[1].start + " to " + report.windows[1].end + "; hold-out " + report.windows[2].start + " to " + report.windows[2].end,
    "- Fixed max-loss cap: " + DEFAULT_MAX_LOSS + "%; relative-strength weight scale: " + report.selectedRelStrengthScale + " (selected on A only)",
    "- Stress-year slices: 2020 and 2022 (diagnostic only; they overlap calibration A)",
    "- Slippage: 5 bps + 10% of overnight gap, capped at 50 bps",
    "- Missing historical news remains unknown and blocks V2 candidate qualification.",
    "",
    "## Results by window and market",
    "",
    "| Window | Market/engine | Symbols | Trades | Expectancy R | 90% lower R | Mean return | Mean CAGR | Mean max DD | Worst max DD | Flip/20 bars | Stop regret | Defensive follow | High fwd20 (n) | Low fwd20 (n) |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  for (const window of report.results) for (const [key, value] of Object.entries(window.summary)) {
    const f = n => n === null || n === undefined ? "n/a" : Number(n).toFixed(2);
    lines.push("| " + window.name + " | " + key + " | " + value.symbols + " | " + value.tradeSummary.count + " | " +
      f(value.tradeSummary.expectancyR) + " | " + f(value.tradeSummary.bootstrapLower90R) + " | " +
      f(value.meanReturnPct) + "% | " + f(value.meanCagrPct) + "% | " + f(value.meanMaxDrawdownPct) + "% | " +
      f(value.worstMaxDrawdownPct) + "% | " + f(value.meanFlipsPer20Bars) + " | " +
      f(value.stopOutRegretPct) + "% | " + f(value.defensiveFollowThroughPct) + "% | " +
      f(value.highConvictionForward20Pct) + "% (" + value.highConvictionSamples + ") | " +
      f(value.lowConvictionForward20Pct) + "% (" + value.lowConvictionSamples + ") |");
  }
  lines.push("", "## 2020 and 2022 stress-year slices", "",
    "These diagnostic slices overlap calibration A and are not independent hold-out evidence.",
    "", "| Stress slice | Market/engine | Trades | Expectancy R | Mean CAGR | Mean max DD |",
    "|---|---|---:|---:|---:|---:|");
  for (const stress of report.stressTests) for (const [key, value] of Object.entries(stress.summary)) {
    const f = n => n === null || n === undefined ? "n/a" : Number(n).toFixed(2);
    lines.push("| " + stress.name + " | " + key + " | " + value.tradeSummary.count + " | " +
      f(value.tradeSummary.expectancyR) + " | " + f(value.meanCagrPct) + "% | " + f(value.meanMaxDrawdownPct) + "% |");
  }
  lines.push("", "## Acceptance gate", "", report.acceptance.recommendation, "",
    "- Hold-out V2 expectancy lower bound: " + (report.acceptance.v2Lower90R ?? "not measurable"),
    "- Hold-out V1/V2 trade samples: " + report.acceptance.v1Trades + " / " + report.acceptance.v2Trades,
    "- Decision: " + report.acceptance.status, "");
  return lines.join("\n");
}

async function main() {
  const options = args(process.argv.slice(2));
  if (options.help) return usage();
  if (options.download) { await downloadDataset(options.years); return; }
  const inputPath = resolve(ROOT, options.input);
  const dataset = await loadJson(inputPath);
  if (dataset.schemaVersion !== 1 || !Array.isArray(dataset.universe) || !dataset.series || dataset.completedBarsOnly !== true) throw new Error("Unsupported dataset schema or completedBarsOnly must be true.");
  dataset.universe = dataset.universe.map(item => ({
    ...item,
    benchmark: item.benchmark ?? (item.market === "MY" ? "^KLSE" : "SPY"),
    strategy: item.strategy ?? "trend",
    lotSize: item.lotSize ?? (item.currency === "MYR" ? 100 : 1),
  }));
  for (const item of dataset.universe) {
    if (!item.symbol || !["US", "MY"].includes(item.market) ||
        !((item.market === "US" && item.currency === "USD") || (item.market === "MY" && item.currency === "MYR")) ||
        !["equity", "etf"].includes(item.assetType) || !["trend", "pullback", "value", "income"].includes(item.strategy) ||
        !Number.isFinite(item.lotSize) || item.lotSize <= 0 || !item.benchmark) {
      throw new Error("Invalid universe config for " + (item.symbol ?? "unknown") + ".");
    }
  }
  if (dataset.universe.length < 30 || dataset.universe.length > 60) throw new Error("Backtest requires a fixed universe of 30–60 symbols.");
  const yearCoverage = new Set(dataset.universe.flatMap(item => (dataset.series[item.symbol] ?? []).map(bar => bar.date.slice(0, 4))));
  for (const requiredYear of ["2020", "2022"]) {
    if (!yearCoverage.has(requiredYear)) throw new Error("The historical sample must include " + requiredYear + " to cover the brief's stress-regime requirement. Download at least eight years.");
  }
  const missing = dataset.universe.filter(item => !Array.isArray(dataset.series[item.symbol]) || dataset.series[item.symbol].length < 800);
  if (missing.length) throw new Error("Missing at least 800 daily bars for: " + missing.map(item => item.symbol).join(", "));
  const benchmarkSymbols = [...new Set(dataset.universe.map(item => item.benchmark ?? (item.market === "MY" ? "^KLSE" : "SPY")))];
  for (const symbol of benchmarkSymbols) {
    if (!Array.isArray(dataset.series[symbol]) || dataset.series[symbol].length < 800) {
      throw new Error("Missing at least 800 daily benchmark bars for " + symbol + ".");
    }
  }
  for (const [symbol, candles] of Object.entries(dataset.series)) {
    if (!Array.isArray(candles)) throw new Error("Series " + symbol + " must be an array.");
    for (let i = 0; i < candles.length; i++) {
      const bar = candles[i];
      if (!isIsoDate(bar.date) || (i > 0 && candles[i - 1].date >= bar.date) ||
          !Number.isFinite(bar.close) || bar.close <= 0) {
        throw new Error("Invalid or unsorted date/close in series " + symbol + " at row " + i + ".");
      }
    }
  }
  for (const row of dataset.newsEvidence ?? []) {
    if (!row || typeof row.symbol !== "string" || !row.symbol || !isIsoDate(row.date) ||
        typeof row.negativeMaterialNews !== "boolean" || typeof row.source !== "string" || !row.source.trim() ||
        !dataset.universe.some(item => item.symbol === row.symbol)) {
      throw new Error("Each historical news row must have a known symbol, ISO date, boolean verdict and non-empty source.");
    }
  }
  for (const instrument of dataset.universe) {
    const candles = dataset.series[instrument.symbol];
    for (let i = 0; i < candles.length; i++) {
      const bar = candles[i];
      if (!isIsoDate(bar.date) || (i > 0 && candles[i - 1].date >= bar.date) ||
          ![bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) ||
          bar.open < bar.low || bar.open > bar.high ||
          bar.low <= 0 || bar.low > bar.high || bar.close < bar.low || bar.close > bar.high) {
        throw new Error("Invalid or unsorted OHLC data for " + instrument.symbol + " at row " + i + ".");
      }
    }
  }
  if (dataset.universe.some(item => item.currency === "USD")) {
    const fx = dataset.series["MYR=X"] ?? [];
    if (!fx.length) throw new Error("MYR=X history is required for USD fee completeness; no USD/MYR fallback is permitted.");
    for (const instrument of dataset.universe.filter(item => item.currency === "USD")) {
      for (const bar of dataset.series[instrument.symbol]) {
        if (!latestOnOrBefore(fx, bar.date)) throw new Error("Missing date-aligned MYR=X FX for " + instrument.symbol + " on " + bar.date + ".");
      }
    }
  }
  const allDates = dataset.universe.flatMap(item => dataset.series[item.symbol].map(item => item.date)).sort();
  const windows = dateWindows(dataset);
  const a = windows[0];
  let selectedRelStrengthScale = 1, bestA = null;
  for (const candidate of REL_STRENGTH_SCALE_GRID) {
    const rows = dataset.universe.map(instrument => simulate(instrument, dataset, a.start, a.end, "v2", candidate));
    const trades = rows.flatMap(row => row.trades);
    const summary = summarizeTrades(trades);
    if (trades.length >= 30 && (bestA === null || (summary.expectancyR ?? -Infinity) > bestA.expectancyR)) {
      bestA = { candidate, expectancyR: summary.expectancyR, trades: trades.length };
      selectedRelStrengthScale = candidate;
    }
  }
  const results = [];
  for (const window of windows) {
    const rows = [];
    for (const instrument of dataset.universe) {
      rows.push(simulate(instrument, dataset, window.start, window.end, "v1", 1));
      rows.push(simulate(instrument, dataset, window.start, window.end, "v2", selectedRelStrengthScale));
      rows.push(...simulateBaselines(instrument, dataset, window.start, window.end));
    }
    results.push({ name: window.name, start: window.start, end: window.end, summary: summarizeWindow(rows), perSymbol: rows });
  }
  const stressTests = [];
  for (const stressYear of ["2020", "2022"]) {
    const stressStart = stressYear + "-01-01", stressEnd = stressYear + "-12-31";
    const rows = [];
    for (const instrument of dataset.universe) {
      rows.push(simulate(instrument, dataset, stressStart, stressEnd, "v1", 1));
      rows.push(simulate(instrument, dataset, stressStart, stressEnd, "v2", selectedRelStrengthScale));
      rows.push(...simulateBaselines(instrument, dataset, stressStart, stressEnd));
    }
    stressTests.push({ name: stressYear + "_stress_slice", start: stressStart, end: stressEnd,
      overlapsCalibration: true, summary: summarizeWindow(rows), perSymbol: rows });
  }
  const holdout = results[2].summary;
  const v1AllTrades = results[2].perSymbol.filter(row => row.engine === "v1").flatMap(row => row.trades ?? []);
  const v2AllTrades = results[2].perSymbol.filter(row => row.engine === "v2").flatMap(row => row.trades ?? []);
  const v1Aggregate = summarizeTrades(v1AllTrades);
  const v2Aggregate = summarizeTrades(v2AllTrades);
  const v1Trades = v1Aggregate.count, v2Trades = v2Aggregate.count;
  const v2Lower90R = v2Trades >= 30 ? v2Aggregate.bootstrapLower90R : null;
  const meanFor = (engine, field) => {
    const rows = results[2].perSymbol.filter(row => row.engine === engine && row[field] !== null && row[field] !== undefined);
    return rows.length ? rows.reduce((sum, row) => sum + row[field], 0) / rows.length : null;
  };
  const worstFor = (engine, field) => {
    const rows = results[2].perSymbol.filter(row => row.engine === engine && row[field] !== null && row[field] !== undefined);
    return rows.length ? Math.min(...rows.map(row => row[field])) : null;
  };
  const v1Flips = meanFor("v1", "flipsPer20Bars");
  const v2Flips = meanFor("v2", "flipsPer20Bars");
  const v1MeanDrawdown = meanFor("v1", "maxDrawdownPct");
  const v2MeanDrawdown = meanFor("v2", "maxDrawdownPct");
  const v1WorstDrawdown = worstFor("v1", "maxDrawdownPct");
  const v2WorstDrawdown = worstFor("v2", "maxDrawdownPct");
  const v2DefensiveRows = results[2].perSymbol.filter(row => row.engine === "v2" && row.defensiveEventCount > 0);
  const defensiveCount = v2DefensiveRows.reduce((sum, row) => sum + row.defensiveEventCount, 0);
  const defensiveRate = defensiveCount ? v2DefensiveRows.reduce((sum, row) => sum + row.defensiveFollowThroughPct * row.defensiveEventCount, 0) / defensiveCount : null;
  const baselineRows = results[2].perSymbol.filter(row => row.engine === "v2" && row.baselineDown1AtrPct !== null);
  const baselineCount = baselineRows.reduce((sum, row) => sum + (row.baselineDown1AtrCount ?? 0), 0);
  const baselineRate = baselineCount ? baselineRows.reduce((sum, row) => sum + row.baselineDown1AtrPct * (row.baselineDown1AtrCount ?? 0), 0) / baselineCount : null;
  const newsCoverage = (dataset.newsEvidence ?? []).length;
  const criteria = {
    candidateExpectancyPositive: v2Aggregate.expectancyR !== null && v2Aggregate.expectancyR > 0,
    candidateLower90AtLeastMinusPointOneR: v2Lower90R !== null && v2Lower90R >= -0.1,
    expectancyAboveV1: v2Aggregate.expectancyR !== null && v1Aggregate.expectancyR !== null && v2Aggregate.expectancyR > v1Aggregate.expectancyR,
    flipRateReducedAtLeast40Pct: v1Flips !== null && v1Flips > 0 && v2Flips !== null && v2Flips <= v1Flips * 0.6,
    noWorseWorstMaxDrawdown: v1WorstDrawdown !== null && v2WorstDrawdown !== null && v2WorstDrawdown >= v1WorstDrawdown,
    defensiveFollowThroughBeatsUnconditional: defensiveRate !== null && baselineRate !== null && defensiveRate >= baselineRate,
    atLeast30V2HoldoutTrades: v2Trades >= 30,
    historicalNewsCoveragePresent: newsCoverage > 0,
  };
  const acceptance = {
    status: Object.values(criteria).every(Boolean) ? "review_required" : "stay_shadow",
    recommendation: "No automatic authority switch. Even if every numeric gate passes, review data quality, universe bias and the full §10.3 evidence before any separate Phase 6 change.",
    v1Trades, v2Trades, v1ExpectancyR: v1Aggregate.expectancyR, v2ExpectancyR: v2Aggregate.expectancyR,
    v2Lower90R, v1FlipRate: v1Flips, v2FlipRate: v2Flips, v1MeanMaxDrawdownPct: v1MeanDrawdown,
    v2MeanMaxDrawdownPct: v2MeanDrawdown, v1WorstMaxDrawdownPct: v1WorstDrawdown, v2WorstMaxDrawdownPct: v2WorstDrawdown, defensiveFollowThroughPct: defensiveRate,
    unconditionalDown1AtrPct: baselineRate, historicalNewsRows: newsCoverage, criteria,
  };
  if (newsCoverage === 0 || v2Trades === 0) acceptance.status = "stay_shadow";
  const datasetText = await readFile(inputPath);
  const report = {
    generatedAt: new Date().toISOString(), source: dataset.source, datasetSha256: createHash("sha256").update(datasetText).digest("hex"),
    universeSelectionDate: dataset.universeSelectionDate ?? null, symbolCount: dataset.universe.length,
    windows, stressTests, selectedRelStrengthScale, calibration: { parameter: "rel_strength global weight multiplier from §4.5", candidates: REL_STRENGTH_SCALE_GRID, selectedOnA: bestA, minimumTrades: 30, fixedMaxLossPct: DEFAULT_MAX_LOSS },
    assumptions: { startingCapitalPerSymbol: STARTING_CAPITAL, allocationPct: ALLOCATION_PCT, baseSlippageBps: BASE_SLIPPAGE_BPS,
      overnightGapSlippage: "10% of absolute gap, capped at 50 bps", feeProfile: "Current Moomoo MY fee profile applied across all years",
      calibrationParameter: "rel_strength global multiplier, one free parameter from §4.5; all other weights fixed", missingNews: "null; blocks V2 ADD_CANDIDATE", probePosition: "one lot when flat; production decision function is position-based",
      volatilityClassV1: "normal", v1Stop: "daily recalculated bracket ratcheted upward; not a replay of persisted D1 trailing state",
      currencyAggregation: "Separate native-currency US and MY sleeves; no combined USD/MYR totals" },
    acceptance, results,
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputDir = resolve(DATA_DIR, "runs", stamp);
  await mkdir(outputDir, { recursive: true });
  await saveJson(resolve(outputDir, "report.json"), report);
  await writeFile(resolve(outputDir, "report.md"), markdownReport(report) + "\n");
  console.log("Report written to " + outputDir);
  console.log("Acceptance: " + acceptance.status + ". V2 remains shadow-only.");
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
