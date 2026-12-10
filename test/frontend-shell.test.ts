import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("isolated React/Vite migration shell", () => {
  const config = read("../vite.config.ts");
  const html = read("../frontend/index.html");
  const app = read("../frontend/src/App.tsx");
  const packageJson = JSON.parse(read("../package.json")) as {
    scripts: Record<string, string>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };

  it("builds outside the production Worker asset directory", () => {
    expect(config).toContain('resolve(projectRoot, "dist/frontend")');
    expect(config).not.toContain('resolve(projectRoot, "public")');
    expect(packageJson.scripts["ui:build"]).toContain("vite build");
  });

  it("keeps the scaffold isolated from live API and portfolio behaviour", () => {
    expect(html).toContain("/src/main.tsx");
    expect(app).toContain("This is an isolated shell");
    expect(app).not.toContain("/api/");
    expect(app).not.toContain("fetch(");
  });

  it("declares React and Vite without replacing the existing Worker build", () => {
    expect(packageJson.dependencies.react).toBeDefined();
    expect(packageJson.dependencies["react-dom"]).toBeDefined();
    expect(packageJson.devDependencies.vite).toBeDefined();
    expect(packageJson.scripts.build).toBe("tsc --noEmit");
  });
});
