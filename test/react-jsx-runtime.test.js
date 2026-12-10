import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const viteConfig = readFileSync(
  fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
  "utf8",
);

describe("production React JSX runtime", () => {
  it("forces Vite to use the automatic JSX runtime", () => {
    expect(viteConfig).toMatch(/esbuild\s*:\s*\{\s*jsx\s*:\s*["']automatic["']/s);
  });

  it("does not depend on a browser-global React variable for JSX", () => {
    expect(viteConfig).toContain('jsx: "automatic"');
  });
});
