import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const smokeScript = readFileSync(
  fileURLToPath(new URL("../scripts/ui8-production-smoke.sh", import.meta.url)),
  "utf8",
);
const workflow = readFileSync(
  fileURLToPath(new URL("../.github/workflows/ci.yml", import.meta.url)),
  "utf8",
);

describe("UI-8 production smoke checks", () => {
  it("checks health, the unauthenticated API boundary and React asset delivery", () => {
    expect(smokeScript).toContain("Checking production health endpoint");
    expect(smokeScript).toContain("Checking unauthenticated API boundary");
    expect(smokeScript).toContain("Checking production React asset delivery");
    expect(smokeScript).toContain("X-Content-Type-Options");
    expect(smokeScript).toContain("CF_ACCESS_CLIENT_SECRET");
  });

  it("runs the smoke checks only after a successful production deployment", () => {
    expect(workflow).toContain("Smoke-test production URL");
    expect(workflow).toContain("bash ./scripts/ui8-production-smoke.sh");
    expect(workflow.indexOf("Build, test, apply pending D1 migrations and deploy"))
      .toBeLessThan(workflow.indexOf("Smoke-test production URL"));
  });
});
