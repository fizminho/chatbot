import { describe, expect, it } from "vitest";
import { json, secureAsset } from "../src/http";

describe("HTTP response helpers", () => {
  it("returns non-cacheable JSON with a safe content type", async () => {
    const response = json({ ok: true });
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await response.json()).toEqual({ ok: true });
  });

  it("adds browser security headers and a restrictive CSP to HTML assets", async () => {
    const response = secureAsset(new Response("<main>ok</main>", { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect(response.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(response.headers.get("Permissions-Policy")).toContain("geolocation=()");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(await response.text()).toContain("<main>ok</main>");
  });

  it("does not add an HTML CSP to non-HTML assets", () => {
    const response = secureAsset(new Response("body", { headers: { "Content-Type": "application/javascript" } }));
    expect(response.headers.get("Content-Security-Policy")).toBeNull();
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});
