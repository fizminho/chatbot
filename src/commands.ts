export type AssetType = "equity" | "etf" | "mmf";
export type Currency = "USD" | "MYR";
export type VolClass = "low" | "normal" | "high";
export type Command =
  | { kind: "help" | "holdings" | "report" }
  | { kind: "newpos"; ticker: string; yahooSymbol: string | null; assetType: AssetType; currency: Currency; name: string }
  | { kind: "add" | "sell"; ticker: string; qty: number; price: number; fee: number }
  | { kind: "nav"; ticker: string; price: number }
  | { kind: "cash"; currency: Currency; amount: number }
  | { kind: "exitpolicy"; ticker: string; action: "show" | "clear" | "set" | "mark_tp1_filled" | "reset_tp1"; tp1Fraction?: number; lotSize?: number }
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
  let policyMatch = text.match(/^\/exitpolicy\s+([A-Z0-9.^_-]{1,24})(?:\s+(clear))?$/i);
  if (policyMatch) return { kind: "exitpolicy", ticker: policyMatch[1].toUpperCase(), action: policyMatch[2] ? "clear" : "show" };
  policyMatch = text.match(/^\/exitpolicy\s+([A-Z0-9.^_-]{1,24})\s+(tp1-filled|tp1-pending)$/i);
  if (policyMatch) return { kind: "exitpolicy", ticker: policyMatch[1].toUpperCase(), action: policyMatch[2].toLowerCase() === "tp1-filled" ? "mark_tp1_filled" : "reset_tp1" };
  policyMatch = text.match(/^\/exitpolicy\s+([A-Z0-9.^_-]{1,24})\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/i);
  if (policyMatch) {
    const percent = number(policyMatch[2], "TP1 percentage", Number.MIN_VALUE);
    const lotSize = number(policyMatch[3], "Lot size", Number.MIN_VALUE);
    if (percent >= 100) throw new CommandInputError("TP1 percentage must be greater than 0 and less than 100.");
    return { kind: "exitpolicy", ticker: policyMatch[1].toUpperCase(), action: "set", tp1Fraction: percent / 100, lotSize };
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

  m = text.match(/^\/cash\s+(USD|MYR)\s+(\S+)$/i);
  if (m) return { kind: "cash", currency: m[1].toUpperCase() as Currency, amount: number(m[2], "Cash balance") };

  return { kind: "unknown" };
}
