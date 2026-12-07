export function number(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "N/A";
  return Number(value).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function money(value, currency, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "N/A";
  return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

export function signedMoney(value, currency) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "N/A";
  return (value > 0 ? "+" : "") + money(value, currency);
}

export function statusClass(status) {
  if (["stop_breached", "stale"].includes(status)) return "danger";
  if (["tp1_reached", "tp2_reached", "protect_gains", "fresh"].includes(status)) return "positive";
  if (["monitor", "cash_equivalent", "not_applicable"].includes(status)) return "neutral";
  return "warning";
}
