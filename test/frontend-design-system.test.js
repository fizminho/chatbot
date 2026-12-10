import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Sembang frontend design system", () => {
  const components = read("../frontend/src/components/ui.tsx");
  const componentStyles = read("../frontend/src/components/components.css");
  const tokens = read("../frontend/src/styles.css");
  const preview = read("../frontend/src/App.tsx");

  it("provides reusable primitives for actions, surfaces, status, metrics and empty states", () => {
    for (const name of ["Button", "Card", "StatusBadge", "MetricCard", "SectionHeading", "EmptyState"]) {
      expect(components).toContain(`function ${name}`);
    }
    expect(componentStyles).toContain(".ds-button--primary");
    expect(componentStyles).toContain(".ds-badge[data-tone=\"positive\"]");
    expect(componentStyles).toContain(".ds-metric-value");
    expect(componentStyles).toContain(".ds-empty-state");
  });

  it("defines shared semantic tokens and responsive small-screen layouts", () => {
    for (const token of ["--color-canvas", "--color-surface", "--color-text", "--color-muted", "--color-accent", "--color-positive", "--color-caution", "--color-negative", "--space-4", "--radius-card"]) {
      expect(tokens).toContain(token);
    }
    expect(tokens).toContain("@media (max-width: 760px)");
    expect(tokens).toContain("@media (max-width: 480px)");
    expect(tokens).toContain("@media (prefers-reduced-motion: reduce)");
    expect(tokens).toContain(":focus-visible");
  });

  it("keeps the design preview disconnected from live portfolio APIs", () => {
    expect(preview).toContain("No live portfolio data or actions are connected");
    expect(preview).not.toContain("fetch(");
    expect(preview).not.toContain("/api/");
  });
});
