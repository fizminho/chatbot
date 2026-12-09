import { describe, expect, it } from "vitest";

const workerFiles = import.meta.glob(["../src/index.ts", "../src/routes/decision.ts", "../src/routes/opportunities.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const uiFiles = import.meta.glob("../public/index.html", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("API and UI compatibility contracts", () => {
  it("keeps legacy mode fields beside the explicit policy version", () => {
    const worker = Object.values(workerFiles).join("\n");
    expect(worker).toBeDefined();
    expect(worker).toContain('mode:"on",policyVersion:"losers_v2.0"');
    expect(worker).toContain('mode:"on",policyVersion:"decision_v2.0"');
    expect((worker.match(/mode:"on",policyVersion:"losers_v2\.0"/g) ?? [])).toHaveLength(4);
    expect((worker.match(/mode:"on",\s*policyVersion:"decision_v2\.0"/g) ?? [])).toHaveLength(3);
  });

  it("does not reintroduce the duplicated v2 label", () => {
    const html = uiFiles["../public/index.html"];
    expect(html).toBeDefined();
    expect(html).not.toContain("v2 v2 research panel");
    expect(html).toContain("V1 is the original portfolio-fit and sizing assessment. V2 is the separate full-universe stabilisation assessment.");
  });
});
