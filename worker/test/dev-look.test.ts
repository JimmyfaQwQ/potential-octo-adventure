import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { testEnv } from "./env";

const look = (token?: string) =>
  exports.default.fetch("https://example.test/api/dev/look", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

describe("POST /api/dev/look, from HTTP request to the accounts", () => {
  it("refuses a request without the developer token", async () => {
    expect((await look()).status).toBe(401);
    expect((await look("wrong")).status).toBe(401);
  });

  it("runs the fake model through the entry point and records the call", async () => {
    const response = await look(testEnv.DEV_TOKEN);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      text: expect.stringContaining("try: check the unit on that 85."),
      usage: { inputTokens: 1200 },
    });

    const row = await testEnv.DB.prepare(`SELECT * FROM model_calls WHERE user_id = 'dev'`).first();
    expect(row).toMatchObject({
      purpose: "look",
      model: "fake",
      status: "finished",
      counts_toward_ceiling: 1,
    });
  });

  it("answers 429 once the day's looks are used up", async () => {
    await look(testEnv.DEV_TOKEN);
    // Fill the rest of the day's 120 looks directly.
    await testEnv.DB.prepare(
      `INSERT INTO model_calls (id, user_id, purpose, model, counts_toward_ceiling, ceiling_day, status, started_at)
       SELECT 'fill-' || value, 'dev', 'look', 'fake', 1, ceiling_day, 'finished', 0
       FROM json_each(?), (SELECT ceiling_day FROM model_calls WHERE user_id = 'dev' LIMIT 1)`,
    )
      .bind(JSON.stringify(Array.from({ length: 119 }, (_, i) => i)))
      .run();

    const response = await look(testEnv.DEV_TOKEN);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "ceiling_reached" });
  });
});
