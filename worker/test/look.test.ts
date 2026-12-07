import { beforeEach, describe, expect, it } from "vitest";
import type { LookEvent } from "../src/app/look";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG or a PNG; the rest is filler.
const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const page = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

type App = ReturnType<typeof setupApp>;

/** Signs a student in and brings one question. */
async function withQuestion(t: App, email = "ada@example.com") {
  const cookie = await t.signIn(email);
  const response = await t.request("/questions", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
    body: photo,
  });
  const { id } = (await response.json()) as { id: string };
  return { cookie, id };
}

const look = (t: App, cookie: string, id: string, body: Uint8Array = page) =>
  t.request(`/questions/${id}/look`, { method: "POST", headers: { Cookie: cookie }, body });

/** The events of a streamed answer. */
async function eventsOf(response: Response): Promise<LookEvent[]> {
  return (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LookEvent);
}

const calls = async () =>
  (await testEnv.DB.prepare(`SELECT status, counts_toward_ceiling, purpose FROM model_calls`).all()).results;

/** Uses up `count` of the student's looks for today, directly in the accounts. */
async function useUp(email: string, count: number) {
  await testEnv.DB.prepare(
    `INSERT INTO model_calls (id, user_id, purpose, model, counts_toward_ceiling, ceiling_day, status, started_at)
     SELECT 'fill-' || value, users.id, 'look', 'fake', 1, '2026-12-07', 'finished', 0
     FROM json_each(?), users WHERE users.email = ?`,
  )
    .bind(JSON.stringify(Array.from({ length: count }, (_, i) => i)), email)
    .run();
}

describe("Show my working", () => {
  it("streams the companion's answer and counts the look", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);

    const response = await look(t, cookie, id);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/x-ndjson");

    const events = await eventsOf(response);
    const text = events.map((event) => (event.type === "text" ? event.text : "")).join("");
    expect(text).toContain("good: You wrote the energy balance before touching the numbers.");
    expect(text).toContain("note 1: what unit is this?");
    expect(events.at(-1)).toEqual({ type: "done", near: false, reached: false });

    expect(await calls()).toEqual([{ status: "finished", counts_toward_ceiling: 1, purpose: "look" }]);
  });

  it("says so when the companion could not finish, and does not count that look", async () => {
    const t = setupApp({ MODEL: "fake:fail" });
    const { cookie, id } = await withQuestion(t);

    const events = await eventsOf(await look(t, cookie, id));
    expect(events[0]?.type).toBe("text");
    expect(events.at(-1)).toEqual({ type: "failed" });

    expect(await calls()).toEqual([{ status: "failed", counts_toward_ceiling: 0, purpose: "look" }]);
  });

  it("gives the heads-up when few looks are left, and refuses once none are", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);

    // 120 a day, heads-up with 10 or fewer left: the 110th look is the first to carry it.
    await useUp("ada@example.com", 108);
    expect((await eventsOf(await look(t, cookie, id))).at(-1)).toEqual({
      type: "done",
      near: false,
      reached: false,
    });
    expect((await eventsOf(await look(t, cookie, id))).at(-1)).toEqual({
      type: "done",
      near: true,
      reached: false,
    });

    await emptyModelCalls();
    await useUp("ada@example.com", 119);
    expect((await eventsOf(await look(t, cookie, id))).at(-1)).toEqual({
      type: "done",
      near: false,
      reached: true,
    });

    const refused = await look(t, cookie, id);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "ceiling_reached" });

    const question = await t.get(`/questions/${id}`, cookie);
    expect(await question.json()).toMatchObject({ ceilingReached: true });
  });

  it("gives the looks back the next morning, by the student's own clock", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await useUp("ada@example.com", 120);
    expect((await look(t, cookie, id)).status).toBe(429);

    t.advance(24 * 60 * 60 * 1000);
    expect((await look(t, cookie, id)).status).toBe(200);
  });

  it("only reads a page, and only for the student whose question it is", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    const grace = await t.signIn("grace@example.com");

    expect((await look(t, grace, id)).status).toBe(404);
    expect((await look(t, cookie, "no-such-question")).status).toBe(404);
    expect((await look(t, cookie, id, photo)).status).toBe(400);
    expect((await t.request(`/questions/${id}/look`, { method: "POST", body: page })).status).toBe(401);
    expect(await calls()).toEqual([]);
  });
});

async function emptyModelCalls() {
  await testEnv.DB.prepare(`DELETE FROM model_calls`).run();
}
