import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const files = readdirSync(new URL("../migrations/", import.meta.url)).filter(name => name.endsWith(".sql")).sort();
// These shared prefixes already exist in applied migrations. Never rename them; reject any new duplicate.
const KNOWN_SHARED_PREFIXES = new Set(["0005", "0013"]);

describe("migration files", () => {
  it("uses unique numeric prefixes except the two known applied pairs", () => {
    const counts = new Map();
    for (const name of files) {
      const prefix = name.slice(0, 4);
      expect(prefix).toMatch(/^[0-9]{4}$/);
      counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
    }
    const duplicated = [...counts].filter(([, count]) => count > 1).map(([prefix]) => prefix);
    expect(duplicated.every(prefix => KNOWN_SHARED_PREFIXES.has(prefix))).toBe(true);
    for (const prefix of KNOWN_SHARED_PREFIXES) expect(counts.get(prefix)).toBe(2);
  });

  it("has no gaps in the numeric sequence", () => {
    const prefixes = [...new Set(files.map(name => Number(name.slice(0, 4))))];
    for (let index = 1; index < prefixes.length; index++) {
      expect(prefixes[index] - prefixes[index - 1]).toBe(1);
    }
  });
});
