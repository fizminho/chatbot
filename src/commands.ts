export type AssetType = "equity" | "etf" | "mmf";
export type Currency = "USD" | "MYR";
export type VolClass = "low" | "normal" | "high";
import type { InstrumentConfigUpdate } from "./calc/instrument-config";
export type Command =
  | { kind: "help" | "holdings" | "report" }
  | { kind: "newpos"; ticker: string; yahooSymbol: string | null; assetType: AssetType; currency: Currency; name: string }
  | { kind: "add" | "sell"; ticker: string; qty: number; price: number; fee: number }
  | { kind: "nav"; ticker: string; price: number }
  | { kind: "cash"; currency: Currency; amount: number }
  | { kind: "fxrate"; transactionId: number; rate: number }
  | { kind: "instrument"; ticker: string; updates: InstrumentConfigUpdate }
  | { kind: "import"; rows: Array<{ ticker: string; yahooSymbol: string | null; name: string; assetType: AssetType; currency: Currency; qty: number; avgCost: number; volClass: VolClass }> }
  | { kind: "unknown" };

export class CommandInputError extends Error {}

function number(value: string, label: string, min = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min) throw new CommandInputError(`${label} must be a number greater than or equal to ${min}.`);
  return n;
}

function symbol(value: string, ticker: string, type: AssetType): string | null {
  if (type === "mmf") return null;
  const raw = value === "-" || value.toLowerCase() === "none" ? ticker : value;
  return raw.toUpperCase().replace(/\.BMS$/, ".KL");
}

function csv(line: string): string[] {
  const out: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (c === "," && !quoted) { out.push(value.trim()); value = ""; }
    else value += c;
  }
  if (quoted) throw new CommandInputError("CSV contains an unclosed quoted field.");
  out.push(value.trim());
  return out;
}

function parseImport(text: string): Extract<Command, { kind: "import" }> {
  const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (lines.length < 2) throw new CommandInputError("Use /import followed by a CSV header and at least one holding row.");
  if (lines.length > 101) throw new CommandInputError("Import is limited to 100 holdings per request.");
  const expected = ["ticker", "yahoo_symbol", "name", "type", "ccy", "qty", "avg_cost", "vol_class"];
  const header = csv(lines[0]).map(x => x.toLowerCase());
  if (header.join("|") !== expected.join("|")) throw new CommandInputError(`CSV header must be: ${expected.join(",")}`);
  const rows = lines.slice(1).map((line, index) => {
    const c = csv(line);
    if (c.length !== 8) throw new CommandInputError(`CSV row ${index + 2} must contain 8 columns.`);
    const ticker = c[0].toUpperCase();
    const assetType = c[3].toLowerCase() as AssetType;
    const currency = c[4].toUpperCase() as Currency;
    const volClass = c[7].toLowerCase() as VolClass;
    if (!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)) throw new CommandInputError(`Invalid ticker on row ${index + 2}.`);
    if (!c[2]) throw new CommandInputError(`Name is required on row ${index + 2}.`);
    if (!["equity", "etf", "mmf"].includes(assetType)) throw new CommandInputError(`Invalid type on row ${index + 2}.`);
    if (!["USD", "MYR"].includes(currency)) throw new CommandInputError(`Invalid currency on row ${index + 2}.`);
    if (!["low", "normal", "high"].includes(volClass)) throw new CommandInputError(`Invalid volatility class on row ${index + 2}.`);
    return { ticker, yahooSymbol: symbol(c[1], ticker, assetType), name: c[2], assetType, currency, qty: number(c[5], "Quantity"), avgCost: number(c[6], "Average cost"), volClass };
  });
  return { kind: "import", rows };
}

export function parseCommand(input: string): Command {
  const text = input.trim();
  if (text === "/help") return { kind: "help" };
  if (text === "/holdings") return { kind: "holdings" };
  if (text === "/report") return { kind: "report" };
  const instrumentMatch = text.match(/^\/instrument\s+(\S+)(?:\s+(.+))?$/i);
  if (instrumentMatch) {
    const ticker = instrumentMatch[1].toUpperCase();
    if (!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)) throw new CommandInputError("Ticker format is invalid.");
    const updates: InstrumentConfigUpdate = {};
    const raw = instrumentMatch[2]?.trim();
    if (raw) {
      const tokens = raw.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
      for (const token of tokens) {
        const separator = token.indexOf("=");
        if (separator < 1) throw new CommandInputError("Instrument settings must use key=value pairs. Use /instrument TICKER to view the current configuration.");
        const key = token.slice(0, separator).toLowerCase();
        const value = token.slice(separator + 1).replace(/^"(.*)"$/, "$1");
        const cleared = value === "-";
        switch (key) {
          case "sellable":
            if (!["true", "false"].includes(value.toLowerCase())) throw new CommandInputError("sellable must be true or false.");
            updates.sellable = value.toLowerCase() === "true"; break;
          case "lot_size": updates.lotSize = cleared ? null : number(value, "Lot size", Number.MIN_VALUE); break;
          case "fractional":
            if (!["true", "false"].includes(value.toLowerCase())) throw new CommandInputError("fractional must be true or false.");
            updates.fractional = value.toLowerCase() === "true"; break;
          case "min_order_value": updates.minOrderValue = cleared ? null : number(value, "Minimum order value"); break;
          case "strategy": updates.strategy = value.toLowerCase() as InstrumentConfigUpdate["strategy"]; break;
          case "sector": updates.sector = cleared ? null : value; break;
          case "benchmark": updates.benchmark = cleared ? null : value.toUpperCase(); break;
          case "next_event_date": updates.nextEventDate = cleared ? null : value; break;
          case "notes": updates.notes = cleared ? null : value; break;
          default: throw new CommandInputError("Unknown instrument setting: " + key + ".");
        }
      }
    }
    return { kind: "instrument", ticker, updates };
  }
  if (text.startsWith("/import")) return parseImport(text.slice(7).trim());

  let m = text.match(/^\/newpos\s+(\S+)\s+(\S+)\s+(equity|etf|mmf)\s+(USD|MYR)\s+(.+)$/i);
  if (m) {
    const ticker = m[1].toUpperCase();
    const type = m[3].toLowerCase() as AssetType;
    if (!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)) throw new CommandInputError("Ticker format is invalid.");
    return { kind: "newpos", ticker, yahooSymbol: symbol(m[2], ticker, type), assetType: type, currency: m[4].toUpperCase() as Currency, name: m[5].trim() };
  }

  m = text.match(/^\/(add|sell)\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+(\S+))?$/i);
  if (m) {
    const ticker = m[2].toUpperCase();
    if (!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)) throw new CommandInputError("Ticker format is invalid.");
    return { kind: m[1].toLowerCase() as "add" | "sell", ticker, qty: number(m[3], "Quantity", Number.MIN_VALUE), price: number(m[4], "Price"), fee: number(m[5] ?? "0", "Fee") };
  }

  m = text.match(/^\/nav\s+(\S+)\s+(\S+)$/i);
  if (m) return { kind: "nav", ticker: m[1].toUpperCase(), price: number(m[2], "NAV", Number.MIN_VALUE) };

  m = text.match(/^\/fxrate\s+(\d+)\s+(\S+)$/i);
  if (m) return { kind: "fxrate", transactionId: number(m[1], "Transaction ID", 1), rate: number(m[2], "USD/MYR rate", Number.MIN_VALUE) };

  m = text.match(/^\/cash\s+(USD|MYR)\s+(\S+)$/i);
  if (m) return { kind: "cash", currency: m[1].toUpperCase() as Currency, amount: number(m[2], "Cash balance") };

  return { kind: "unknown" };
}
