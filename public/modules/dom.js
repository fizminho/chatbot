import { statusClass } from "./format.js";

export const $ = selector => document.querySelector(selector);
export const $$ = selector => Array.from(document.querySelectorAll(selector));

export function chip(status) {
  const node = document.createElement("span");
  node.className = "status-chip " + statusClass(status);
  const labels = {
    limited_history: "Limited history", ipo_early_stage: "IPO early stage", review_risk: "Review risk",
    stop_watch: "Stop watch", stop_breached: "Stop breached", tp1_reached: "TP1 reached",
    tp2_reached: "TP2 reached", protect_gains: "Protect gains", cash_equivalent: "Cash equivalent",
  };
  node.textContent = labels[status] || String(status || "unknown").replaceAll("_", " ");
  return node;
}

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
