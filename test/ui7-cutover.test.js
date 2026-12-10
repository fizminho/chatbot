import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

describe("UI-7 React production asset cutover", () => {
  const workerConfig = read("../wrangler.toml");
  const packageJson = JSON.parse(read("../package.json"));
  const appDocument = read("../frontend/index.html");
  const appShell = read("../frontend/src/App.tsx");

  it("serves the built React application through the existing Worker asset binding", () => {
    expect(workerConfig).toContain('directory = "./dist/frontend"');
    expect(workerConfig).toContain('binding = "ASSETS"');
    expect(workerConfig).toContain("run_worker_first = true");
    expect(workerConfig).not.toContain('directory = "./public"');
  });

  it("builds frontend assets before Worker dev, deploy and dry-run commands", () => {
    for (const scriptName of ["dev", "cf:deploy", "cf:deploy:dry-run"]) {
      const script = packageJson.scripts[scriptName];
      expect(script, scriptName).toContain("npm run ui:build");
      expect(script.indexOf("npm run ui:build"), scriptName)
        .toBeLessThan(script.indexOf("wrangler"));
    }
  });

  it("does not expose preview-only labels or metadata in the production shell", () => {
    expect(appDocument).toContain("<title>Sembang · Portfolio workspace</title>");
    expect(appDocument).not.toContain("preview");
    expect(appShell).toContain("Portfolio advisor");
    expect(appShell).not.toContain("React migration preview");
    expect(appShell).not.toContain("Existing production screens remain unchanged");
  });

  it("keeps the legacy frontend files available for the documented rollback", () => {
    for (const path of ["../public/index.html", "../public/app.js", "../public/styles.css"]) {
      expect(read(path).length, path).toBeGreaterThan(0);
    }
  });
});
