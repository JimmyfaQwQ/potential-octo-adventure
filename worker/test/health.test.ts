import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("the API", () => {
  it("answers the health check", async () => {
    const response = await exports.default.fetch("https://example.test/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("answers unknown API paths with JSON, not the single-page app", async () => {
    const response = await exports.default.fetch("https://example.test/api/nope");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  });
});
