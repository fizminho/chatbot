import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

describe("isolated React/Vite migration shell", () => {
  const config = read("../vite.config.ts");
  const html = read("../frontend/index.html");
  const app = read("../frontend/src/App.tsx");
  const dashboard = read("../frontend/src/dashboard/Dashboard.tsx");
  const holdings = read("../frontend/src/dashboard/HoldingsWorkspace.tsx");
  const client = read("../frontend/src/api/dashboard.ts");
  const packageJson = JSON.parse(read("../package.json"));

  it("builds outside the production Worker asset directory", () => {
    expect(config).toContain('resolve(projectRoot, "dist/frontend")');
    expect(config).not.toContain('resolve(projectRoot, "public")');
    expect(packageJson.scripts["ui:build"]).toContain("vite build");
  });

  it("keeps the migration read-only and does not change production assets", () => {
    expect(html).toContain("/src/main.tsx");
    expect(app).toContain("<Dashboard onOpenPosition={openPosition} />");
    expect(client).toContain('fetch("/api/dashboard"');
    expect(dashboard).not.toContain('method: "POST"');
    expect(dashboard).not.toContain("tradePosition");
  });

  it("declares React and Vite without replacing the existing Worker build", () => {
    expect(packageJson.dependencies.react).toBeDefined();
    expect(packageJson.dependencies["react-dom"]).toBeDefined();
    expect(packageJson.devDependencies.vite).toBeDefined();
    expect(packageJson.scripts.build).toBe("tsc --noEmit");
  });
});
