import { beforeEach, describe, expect, it } from "vitest";
import { d1Database } from "../src/adapters/cloudflare/d1";
import { FAKE_ABOUT_YOU, FAKE_OBSERVATION, fakeForList } from "../src/adapters/model/fake";
import { enterNoticed, storedOf } from "../src/app/notice-store";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG or a PNG; the rest is filler.
const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const page = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const DAY = 24 * 60 * 60 * 1000;

type App = ReturnType<typeof setupApp>;

interface Line {
  id: string;
  text: string;
  questions: number;
  fading: boolean;
  evidence: { questionId: string; try: number; title: string | null; kind: string; what: string }[];
}

interface You {
  remembers: boolean | null;
  ask: boolean;
  /** Seen in one question so far: listed apart on the page. */
  early: Line[];
  observations: {
    id: string;
    text: string;
    questions: number;
    fading: boolean;
    evidence: { questionId: string; try: number; title: string | null; kind: string; what: string }[];
  }[];
}

async function bring(t: App, cookie: string) {
  const response = await t.request("/questions", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
    body: photo,
  });
  return ((await response.json()) as { id: string }).id;
}

/** "Show my working", read to the end: what a look keeps is written as its answer finishes. */
const look = async (t: App, cookie: string, id: string) => {
  const response = await t.request(`/questions/${id}/look`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: page,
  });
  expect(response.status).toBe(200);
  await response.text();
};

const send = (t: App, cookie: string, method: string, path: string, body?: unknown) =>
  t.request(path, {
    method,
    headers: { Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const done = (t: App, cookie: string, id: string) => send(t, cookie, "POST", `/questions/${id}/done`);
const remember = (t: App, cookie: string, remembers: boolean) =>
  send(t, cookie, "PUT", "/you/remembers", { remembers });
const you = async (t: App, cookie: string) => (await (await t.get("/you", cookie)).json()) as You;

/** A question the companion gave something to look at in, closed by the student. */
async function slipped(t: App, cookie: string) {
  const id = await bring(t, cookie);
  await look(t, cookie, id);
  await done(t, cookie, id);
  return id;
}

const count = async (table: string) =>
  ((await testEnv.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()) as { n: number }).n;

const userIdOf = async (email: string) =>
  ((await testEnv.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(email).first()) as { id: string })
    .id;

/** The words of a look's answer, as they were streamed to the page. */
const said = async (t: App, cookie: string, id: string) => {
  const response = await t.request(`/questions/${id}/look`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: page,
  });
  return (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { type: string; text?: string })
    .map((event) => event.text ?? "")
    .join("");
};

const kinds = async () =>
  (
    await testEnv.DB.prepare(`SELECT kind FROM observation_evidence ORDER BY at, question_id`).all<{
      kind: string;
    }>()
  ).results.map((row) => row.kind);

describe("what the companion notices", () => {
  it("keeps every reply, and keeps nothing about a student who has not been asked", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    const id = await slipped(t, cookie);
    await look(t, cookie, id);

    expect(await count("looks")).toBe(2);
    expect(await count("observations")).toBe(0);
    expect(await you(t, cookie)).toMatchObject({ remembers: null, ask: true, observations: [], early: [] });
  });

  it("is not due to ask before the companion has replied to anything", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await bring(t, cookie);
    expect(await you(t, cookie)).toMatchObject({ remembers: null, ask: false, observations: [], early: [] });
  });

  it("starts its list with the first look after the student says yes", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await slipped(t, cookie);

    // The question they were asked on was looked at before they said yes: nothing is written down about it.
    expect((await remember(t, cookie, true)).status).toBe(200);
    expect(await you(t, cookie)).toMatchObject({ remembers: true, ask: false, observations: [], early: [] });

    t.advance(1000);
    await slipped(t, cookie);
    // One question is something that happened, not yet a habit: the line is listed apart, as early.
    expect(await you(t, cookie)).toMatchObject({
      remembers: true,
      ask: false,
      observations: [],
      early: [expect.objectContaining({ text: FAKE_OBSERVATION, questions: 1, fading: false })],
    });
  });

  it("shows a line once it has been seen in two questions, with where it came from", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const first = await slipped(t, cookie);
    t.advance(1000);
    const second = await slipped(t, cookie);

    const { observations } = await you(t, cookie);
    expect(observations).toHaveLength(1);
    expect(observations[0]).toMatchObject({ text: FAKE_OBSERVATION, questions: 2, fading: false });
    expect(observations[0]?.evidence).toEqual([
      expect.objectContaining({ questionId: first, try: 1, kind: "seen", title: "Block on a rough incline" }),
      expect.objectContaining({
        questionId: second,
        try: 1,
        kind: "seen",
        what: "the 85 went in as centimetres",
      }),
    ]);
    // The list is kept by the look itself: no other call to a model is made for it.
    const calls = await testEnv.DB.prepare(
      `SELECT purpose, COUNT(*) AS n FROM model_calls WHERE purpose NOT IN ('parts') GROUP BY purpose`,
    ).all();
    expect(calls.results).toEqual([{ purpose: "look", n: 2 }]);
  });

  it("shows the student the reply without the lines for the list, and keeps it so", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await bring(t, cookie);

    const shown = await said(t, cookie, id);
    expect(shown).toContain("try: check the unit on that 85.");
    expect(shown.trimEnd().endsWith("desk: the unit on the height")).toBe(true);
    expect(shown).not.toMatch(/^(new|here|seen|gone)\b/m);
    expect(await count("observations")).toBe(1);

    const kept = await testEnv.DB.prepare(`SELECT answer FROM looks`).first<{ answer: string }>();
    expect(kept?.answer).toBe(shown.trim());
    const desk = await testEnv.DB.prepare(`SELECT to_look_at FROM questions`).first<{ to_look_at: string }>();
    expect(desk?.to_look_at).toBe("the unit on the height");
  });

  it("keeps one entry for a line in a try, however often the try is looked at", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await bring(t, cookie);
    await look(t, cookie, id);
    t.advance(1000);
    await look(t, cookie, id);

    expect(await count("observations")).toBe(1);
    expect(await kinds()).toEqual(["seen"]);

    // The student puts it right and shows the page again: what they did on their own is what the first look saw.
    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(2000);
    await look(right, cookie, id);
    expect(await kinds()).toEqual(["seen"]);
  });

  it("turns an entry of not shown into seen when a later look at the try sees the thing", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    await slipped(t, cookie);

    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(1000);
    const id = await bring(right, cookie);
    await look(right, cookie, id);
    expect(await kinds()).toEqual(["seen", "gone"]);

    t.advance(2000);
    await look(t, cookie, id);
    expect(await kinds()).toEqual(["seen", "seen"]);
  });

  it("takes a line down when the student says it is not right, and gathers it from nothing after", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    await slipped(t, cookie);
    await slipped(t, cookie);
    const [line] = (await you(t, cookie)).observations;

    expect((await send(t, cookie, "DELETE", `/you/observations/${line?.id}`)).status).toBe(200);
    expect((await you(t, cookie)).observations).toEqual([]);
    expect(await count("observation_evidence")).toBe(0);

    // Seen again: one question is not enough to call it a habit, as for any new line.
    await slipped(t, cookie);
    const again = await you(t, cookie);
    expect(again.observations).toEqual([]);
    expect(again.early).toEqual([expect.objectContaining({ text: FAKE_OBSERVATION, questions: 1 })]);
    await slipped(t, cookie);
    expect((await you(t, cookie)).observations).toEqual([
      expect.objectContaining({ text: FAKE_OBSERVATION, questions: 2 }),
    ]);
  });

  it("answers not found for a line that is another student's", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    await remember(t, ada, true);
    await slipped(t, ada);
    await slipped(t, ada);
    const [line] = (await you(t, ada)).observations;

    const ben = await t.signIn("ben@example.com");
    expect((await send(t, ben, "DELETE", `/you/observations/${line?.id}`)).status).toBe(404);
    expect((await you(t, ada)).observations).toHaveLength(1);
  });

  it("deletes everything it knows when asked, and starts the list again with the next look", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    await slipped(t, cookie);
    await slipped(t, cookie);

    expect((await send(t, cookie, "DELETE", "/you/observations")).status).toBe(200);
    expect(await you(t, cookie)).toMatchObject({ remembers: true, ask: false, observations: [], early: [] });
    expect(await count("observation_evidence")).toBe(0);

    t.advance(1000);
    await slipped(t, cookie);
    expect(await count("observations")).toBe(1);
  });

  it("deletes what it knows when the student switches remembering off, and starts from then when it is switched on", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    await slipped(t, cookie);
    await slipped(t, cookie);

    await remember(t, cookie, false);
    expect(await you(t, cookie)).toMatchObject({ remembers: false, ask: false, observations: [], early: [] });
    expect(await count("observations")).toBe(0);

    // Working goes on as before; nothing is written down about it, and the reply says nothing of a list.
    t.advance(1000);
    await slipped(t, cookie);
    expect(await count("looks")).toBe(3);
    expect(await count("observations")).toBe(0);

    t.advance(1000);
    await remember(t, cookie, true);
    expect(await count("observations")).toBe(0);
    t.advance(1000);
    await slipped(t, cookie);
    expect(await count("observations")).toBe(1);
  });

  it("records a new try that goes right as the line's chance not to show", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await slipped(t, cookie);
    t.advance(1000);
    await slipped(t, cookie);

    // The second try, on a clean page, and the companion would change nothing.
    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(2000);
    await right.request(`/questions/${id}/page`, {
      method: "PUT",
      headers: { Cookie: cookie },
      body: new Uint8Array([1, 2, 3]),
    });
    await send(right, cookie, "POST", `/questions/${id}/tries`, { after: 1 });
    await look(right, cookie, id);
    await done(right, cookie, id);

    const [line] = (await you(t, cookie)).observations;
    expect(line?.questions).toBe(2);
    expect(line?.evidence.map((entry) => [entry.questionId === id, entry.try, entry.kind])).toEqual([
      [true, 1, "seen"],
      [false, 1, "seen"],
      [true, 2, "gone"],
    ]);
  });

  it("shows a line as fading when it has not been seen for a while, and takes it down later", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    await slipped(t, cookie);
    await slipped(t, cookie);

    // A session lasts 30 days, so the student signs in again each time.
    t.advance(43 * DAY);
    const later = await t.signIn("ada@example.com");
    expect((await you(t, later)).observations).toEqual([expect.objectContaining({ fading: true })]);

    t.advance(42 * DAY);
    const muchLater = await t.signIn("ada@example.com");
    expect((await you(t, muchLater)).observations).toEqual([]);
    // The next look lets go of it before it is told of the list.
    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(85 * DAY);
    await look(right, muchLater, await bring(right, muchLater));
    expect(await count("observations")).toBe(0);
  });

  it("lets go of a question's evidence when the question is deleted", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await slipped(t, cookie);
    await slipped(t, cookie);
    expect((await you(t, cookie)).observations).toHaveLength(1);

    await send(t, cookie, "DELETE", `/questions/${id}`);
    expect((await you(t, cookie)).observations).toEqual([]);
    expect(await count("looks")).toBe(1);
  });

  it("adds two new lines to the list in one try at most, and nothing once the student has switched it off", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await bring(t, cookie);
    const db = d1Database(testEnv.DB);
    const userId = await userIdOf("ada@example.com");
    const fresh = (text: string) => ({
      again: [],
      fresh: [{ text, what: "it was on the page" }],
      number: null,
      unknown: [],
    });
    const at = { questionId: id, tryNumber: 1, at: 1000 };

    await enterNoticed(
      db,
      userId,
      [],
      { ...fresh("One."), fresh: [...fresh("One.").fresh, ...fresh("Two.").fresh] },
      at,
    );
    await enterNoticed(db, userId, await storedOf(db, userId), fresh("Three."), { ...at, at: 2000 });
    expect((await storedOf(db, userId)).map((line) => line.text)).toEqual(["One.", "Two."]);

    // Another try is another two.
    const other = await bring(t, cookie);
    await enterNoticed(db, userId, await storedOf(db, userId), fresh("Four."), {
      ...at,
      questionId: other,
      at: 3000,
    });
    expect(await count("observations")).toBe(3);

    // A look that was under way when the student switched remembering off leaves nothing behind.
    const stored = await storedOf(db, userId);
    await remember(t, cookie, false);
    await enterNoticed(
      db,
      userId,
      stored,
      {
        again: [{ index: 0, kind: "seen", what: "again" }],
        fresh: fresh("Five.").fresh,
        number: null,
        unknown: [],
      },
      { ...at, questionId: other, at: 4000 },
    );
    expect(await count("observations")).toBe(0);
    expect(await count("observation_evidence")).toBe(0);
  });

  it("needs a session", async () => {
    const t = setupApp();
    expect((await t.get("/you")).status).toBe(401);
  });
});

describe("the fake model, with the list in a look", () => {
  const list = (marks = "") =>
    `Your list about this student, as it stands:\n1. Something else. Seen in 1 question: x.\n2. ${FAKE_OBSERVATION} Seen in 2 questions: y; z.${marks}`;
  const empty = "Your list about this student is empty: you have noticed nothing about them yet.";

  it("writes its one line, then counts questions for it", () => {
    expect(fakeForList(empty, true)).toEqual([
      `new: ${FAKE_OBSERVATION}`,
      "here: the 85 went in as centimetres",
    ]);
    expect(fakeForList(list(), true)).toEqual(["seen 2: the 85 went in as centimetres"]);
    expect(fakeForList(list(), false)).toEqual(["gone 2: the height went in as metres"]);
    expect(fakeForList(empty, false)).toEqual([]);
  });

  it("tells the student that the thing stayed away when the line is one to speak of that showed last time", () => {
    const marked = list(" You can speak of this one. It showed the last time it had its chance.");
    expect(fakeForList(marked, false)).toEqual([FAKE_ABOUT_YOU, "gone 2: the height went in as metres"]);
    expect(fakeForList(list(" You can speak of this one."), false)).toEqual([
      "gone 2: the height went in as metres",
    ]);
  });

  it("leaves a try that has its entry as it is, except that not shown gives way to seen", () => {
    expect(fakeForList(list(" This try is entered as seen."), true)).toEqual([]);
    expect(fakeForList(list(" This try is entered as seen."), false)).toEqual([]);
    expect(fakeForList(list(" This try is entered as not shown."), false)).toEqual([]);
    expect(fakeForList(list(" This try is entered as not shown."), true)).toEqual([
      "seen 2: the 85 went in as centimetres",
    ]);
  });
});

describe("what the companion says about the student", () => {
  /** A student whose list has the one line in two questions, and an app in which the companion would change nothing. */
  async function withHabit() {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await slipped(t, cookie);
    t.advance(1000);
    await slipped(t, cookie);
    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(2000);
    return { t, right, cookie, id };
  }

  it("says once that a thing it has noticed did not happen, in a question it has not seen before", async () => {
    const { t, right, cookie } = await withHabit();
    const first = await bring(right, cookie);
    expect(await said(right, cookie, first)).toContain(FAKE_ABOUT_YOU);
    expect(await kinds()).toEqual(["seen", "seen", "gone"]);

    // It stayed away again: the student has heard so already.
    right.advance(1000);
    const second = await bring(right, cookie);
    expect(await said(right, cookie, second)).not.toContain("about_you:");
    expect(await kinds()).toEqual(["seen", "seen", "gone", "gone"]);

    // Once it has shown again, its staying away is news again.
    t.advance(4000);
    await slipped(t, cookie);
    right.advance(2000);
    const third = await bring(right, cookie);
    expect(await said(right, cookie, third)).toContain(FAKE_ABOUT_YOU);
  });

  it("says it on a new try at a question too, and only once in that try", async () => {
    const { right, cookie, id } = await withHabit();
    await send(right, cookie, "POST", `/questions/${id}/tries`, { after: 1 });
    expect(await said(right, cookie, id)).toContain(FAKE_ABOUT_YOU);
    right.advance(1000);
    expect(await said(right, cookie, id)).not.toContain("about_you:");
  });

  it("says nothing of a line seen in one question only, and still keeps the entry", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    await slipped(t, cookie);

    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(2000);
    const other = await bring(right, cookie);
    expect(await said(right, cookie, other)).not.toContain("about_you:");
    expect(await kinds()).toEqual(["seen", "gone"]);
  });

  it("says nothing about the student when they have not asked it to remember", async () => {
    const { right, cookie } = await withHabit();
    await remember(right, cookie, false);
    const other = await bring(right, cookie);
    expect(await said(right, cookie, other)).not.toContain("about_you:");
    expect(await count("observations")).toBe(0);
  });
});
