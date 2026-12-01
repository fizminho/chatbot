import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => null),
}));

describe("Cloudflare Access boundary", () => {
  it("rejects unauthenticated dashboard reads before touching portfolio data", async () => {
    const response = await worker.fetch(
      new Request("https://sembang.example/api/dashboard"),
      { ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as never,
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "unauthorized" });
  });
});
