import { Hono } from "hono";
import type { Database } from "../ports";
import { CeilingReached, type ModelEntry } from "./model-entry";

/**
 * Developer-only routes. They exist only when a DEV_TOKEN is configured and
 * every request must carry it.
 *
 * They are scaffolding: until a student can sign in and tap "Show my
 * working" (T8), `POST /api/dev/look` is the only way to drive a model call
 * over HTTP. It is used by the integration tests, and on staging to check
 * that the configured model can be reached from Cloudflare at all. Remove it
 * when T8 lands.
 */

const DEV_USER = { userId: "dev", timezone: "UTC" } as const;

async function sameToken(given: string, expected: string): Promise<boolean> {
  // Compare digests so the time taken does not depend on where the strings
  // first differ.
  const digest = async (value: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}

export function createDevRoutes(deps: { db: Database; entry: ModelEntry; token: string; now: () => Date }) {
  const { db, entry, token, now } = deps;

  return new Hono()
    .use(async (c, next) => {
      const given = c.req.header("Authorization")?.replace(/^Bearer /, "") ?? "";
      if (!(await sameToken(given, token))) return c.json({ error: "unauthorized" as const }, 401);
      await next();
    })
    .post("/look", async (c) => {
      await db.query(`INSERT OR IGNORE INTO users (id, email, timezone, created_at) VALUES (?, ?, ?, ?)`, [
        DEV_USER.userId,
        "dev@localhost",
        DEV_USER.timezone,
        now().getTime(),
      ]);

      let text = "";
      let usage: { inputTokens: number; outputTokens: number } | undefined;
      const started = now().getTime();
      try {
        const events = entry.stream(DEV_USER, {
          purpose: "look",
          prepared: false,
          request: {
            system: "This is a connectivity check. Answer in one short sentence.",
            content: [{ type: "text", text: "Say that you can read this." }],
            maxOutputTokens: 200,
          },
        });
        for await (const event of events) {
          if (event.type === "text") text += event.text;
          else usage = event.usage;
        }
      } catch (error) {
        if (error instanceof CeilingReached) return c.json({ error: "ceiling_reached" as const }, 429);
        console.error("dev look failed", error);
        return c.json({ error: "model_failed" as const, message: String(error) }, 502);
      }
      return c.json({ text, usage, milliseconds: now().getTime() - started });
    });
}
