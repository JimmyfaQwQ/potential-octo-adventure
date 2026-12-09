import { describe, expect, it } from "vitest";
import { d1Database } from "../src/adapters/cloudflare/d1";
import { fakeModel } from "../src/adapters/model/fake";
import {
  type Caller,
  CeilingReached,
  createModelEntry,
  localDay,
  PreparingAheadIsOff,
} from "../src/app/model-entry";
import { type Config, loadConfig } from "../src/config";
import type { Model, ModelRequest } from "../src/ports";
import { testEnv } from "./env";

const db = d1Database(testEnv.DB);
const request: ModelRequest = { system: "s", content: [{ type: "text", text: "t" }], maxOutputTokens: 100 };

async function student(id: string, timezone = "UTC"): Promise<Caller> {
  await db.query(`INSERT INTO users (id, email, timezone, created_at) VALUES (?, ?, ?, 0)`, [
    id,
    `${id}@example.test`,
    timezone,
  ]);
  return { userId: id, timezone };
}

function entryWith(options: { model?: Model; config?: Partial<Config>; now?: () => Date } = {}) {
  return createModelEntry({
    db,
    model: options.model ?? fakeModel(),
    readingModel: options.model ?? fakeModel(),
    config: { ...loadConfig({}), ...options.config },
    now: options.now ?? (() => new Date("2026-12-07T12:00:00Z")),
  });
}

async function look(entry: ReturnType<typeof entryWith>, caller: Caller, signal?: AbortSignal) {
  let text = "";
  for await (const event of entry.stream(caller, { purpose: "look", prepared: false, request, signal })) {
    if (event.type === "text") text += event.text;
  }
  return text;
}

async function calls(userId: string) {
  const { rows } = await db.query<{
    status: string;
    counts_toward_ceiling: number;
    input_tokens: number | null;
    cost_micro_usd: number | null;
    model: string;
    ceiling_day: string;
  }>(`SELECT * FROM model_calls WHERE user_id = ? ORDER BY started_at, rowid`, [userId]);
  return rows;
}

describe("the model entry point", () => {
  it("records a finished call with its tokens and cost", async () => {
    const caller = await student("ada");
    const entry = entryWith({
      config: { prices: { fake: { inputUsdPerMTok: 2, outputUsdPerMTok: 10 } } },
    });

    expect(await look(entry, caller)).toContain("energy balance");

    const [row] = await calls("ada");
    expect(row).toMatchObject({
      status: "finished",
      counts_toward_ceiling: 1,
      model: "fake",
      input_tokens: 1200,
      ceiling_day: "2026-12-07",
    });
    // 1200 input tokens at $2 per million is 2400 millionths of a dollar.
    expect(row?.cost_micro_usd).toBeGreaterThan(2400);
  });

  it("refuses the call after the daily ceiling, before reaching the model", async () => {
    const caller = await student("ben");
    const entry = entryWith({ config: { dailyLookLimit: 2 } });

    await look(entry, caller);
    await look(entry, caller);
    await expect(look(entry, caller)).rejects.toBeInstanceOf(CeilingReached);

    expect(await calls("ben")).toHaveLength(2);
    expect(await entry.allowance(caller)).toMatchObject({ used: 2, limit: 2, reached: true, near: false });
  });

  it("gives the looks back the next day, by the student's own clock", async () => {
    const caller = await student("cai", "Pacific/Auckland");
    let now = new Date("2026-12-07T10:30:00Z"); // 23:30 on the 7th in Auckland
    const entry = entryWith({ config: { dailyLookLimit: 1 }, now: () => now });

    await look(entry, caller);
    await expect(look(entry, caller)).rejects.toBeInstanceOf(CeilingReached);

    now = new Date("2026-12-07T11:30:00Z"); // 00:30 on the 8th in Auckland, still the 7th in UTC
    await look(entry, caller);
    expect((await calls("cai")).map((row) => row.ceiling_day)).toEqual(["2026-12-07", "2026-12-08"]);
  });

  it("does not count a look the companion could not finish", async () => {
    const caller = await student("dee");
    const failing = entryWith({ model: fakeModel({ script: "fail" }), config: { dailyLookLimit: 1 } });

    await expect(look(failing, caller)).rejects.toThrow("asked to fail");

    expect(await calls("dee")).toMatchObject([{ status: "failed", counts_toward_ceiling: 0 }]);
    // The one look of the day is still there.
    await look(entryWith({ config: { dailyLookLimit: 1 } }), caller);
  });

  it("does not count a look whose answer the page cannot show", async () => {
    const caller = await student("hal");
    const entry = entryWith({ config: { dailyLookLimit: 1 } });

    const reading = (async () => {
      const call = { purpose: "look", prepared: false, request, accept: () => false } as const;
      for await (const _ of entry.stream(caller, call)) {
        // Read to the end, as the route does.
      }
    })();
    await expect(reading).rejects.toThrow("not in a form the page can show");

    expect(await calls("hal")).toMatchObject([{ status: "failed", counts_toward_ceiling: 0 }]);
    // The one look of the day is still there.
    await look(entry, caller);
  });

  it("records a cancelled look, and counts it while that is the setting", async () => {
    const caller = await student("eli");
    const abort = new AbortController();
    const entry = entryWith();

    const events = entry.stream(caller, { purpose: "look", prepared: false, request, signal: abort.signal });
    await events.next();
    abort.abort();
    await expect(events.next()).rejects.toThrow();

    expect(await calls("eli")).toMatchObject([{ status: "cancelled", counts_toward_ceiling: 1 }]);
  });

  it("says when the student is near the ceiling", async () => {
    const caller = await student("fay");
    const entry = entryWith({ config: { dailyLookLimit: 3, nearCeilingRemaining: 1 } });

    await look(entry, caller);
    expect(await entry.allowance(caller)).toMatchObject({ used: 1, near: false, reached: false });
    await look(entry, caller);
    expect(await entry.allowance(caller)).toMatchObject({ used: 2, near: true, reached: false });
  });

  it("refuses to prepare ahead while the setting is 'only on tap'", async () => {
    const caller = await student("gus");
    const events = entryWith().stream(caller, { purpose: "look", prepared: true, request });

    await expect(events.next()).rejects.toBeInstanceOf(PreparingAheadIsOff);
    expect(await calls("gus")).toHaveLength(0);
  });
});

describe("localDay", () => {
  it("gives the calendar date in the named time zone", () => {
    const instant = new Date("2026-12-07T23:30:00Z");
    expect(localDay(instant, "UTC")).toBe("2026-12-07");
    expect(localDay(instant, "Asia/Shanghai")).toBe("2026-12-08");
    expect(localDay(instant, "America/New_York")).toBe("2026-12-07");
  });

  it("falls back to UTC for a zone name it does not know", () => {
    expect(localDay(new Date("2026-12-07T23:30:00Z"), "Mars/Olympus")).toBe("2026-12-07");
  });
});
