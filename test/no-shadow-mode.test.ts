/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";

/**
 * Guards the "standardise on v2" decision: shadow rollout modes and the retired
 * per-feature flags must not reappear in runtime code, UI, config or operator docs.
 * Historical design notes and the source brief are intentionally excluded.
 *
 * File contents are bundled at build time with Vite's raw glob, so no Node typings
 * or filesystem dependency are needed.
 */
const RETIRED_FLAGS = ["DECISION_ENGINE_V2", "ACCOUNTING_V2", "AI_OUTPUT_VALIDATION", "AI_OUTPUT_FORMAT_V2"];

// Paths are relative to this test file (test/), so ../ reaches the repo root.
const runtimeFiles = import.meta.glob(["../src/**/*.{ts,js}", "../python/**/*.py", "../public/**/*.{js,html,css}"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const configAndDocFiles = import.meta.glob(["../wrangler.toml", "../README.md", "../.dev.vars.example", "../docs/**/*.md"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

// Source brief and dated/historical design records keep their original wording on purpose.
const HISTORICAL_DOCS = new Set([
  "../docs/AGENT_IMPROVEMENT_BRIEFv2.md",
  "../docs/ARCHITECTURE_DECISIONS.md",
  "../docs/DECISION_V2_SWITCHOVER.md",
  "../docs/DAILY_LOSERS.md",
  "../docs/PHASE_2_INDICATORS_V2.md",
  "../docs/PHASE_3_BRACKETS_TRAILING_V2.md",
  "../docs/PHASE_4_DECISION_ENGINE.md",
  "../docs/LOSERS_DROP_CAUSE.md",
  "../docs/LOSERS_JOURNAL.md",
  "../docs/DECISION_OUTCOME_BACKFILL.md",
  "../docs/LOSERS_NEWS.md",
  "../docs/LOSER_BASELINE_QUEUE_RETRY_POLICY.md",
  "../docs/MULTI_TICKER_HISTORICAL_RESEARCH.md",
  "../docs/DECISION_V2_NOTES.md",
]);

const SHADOW_WORDING = /shadow (mode|research|only|comparison|field|panel|assessment)|· shadow|"shadow"|'shadow'|\(shadow\)|shadow[- ]only|Shadow mode/i;

describe("standardised on Decision/AI v2 (no shadow modes)", () => {
  it("contains no retired rollout flags in runtime, config or operator docs", () => {
    const offenders: string[] = [];
    for (const [path, text] of Object.entries({ ...runtimeFiles, ...configAndDocFiles })) {
      if (HISTORICAL_DOCS.has(path)) continue;
      for (const flag of RETIRED_FLAGS) {
        if (text.includes(flag)) offenders.push(path + " -> " + flag);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("contains no shadow-mode wording in runtime UI or the Worker", () => {
    const offenders = Object.entries(runtimeFiles)
      .filter(([, text]) => SHADOW_WORDING.test(text))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
