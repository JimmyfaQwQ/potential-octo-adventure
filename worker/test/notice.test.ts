import { beforeEach, describe, expect, it } from "vitest";
import { FAKE_ABOUT_YOU, FAKE_OBSERVATION, fakeNoticed } from "../src/adapters/model/fake";
import { dayWords } from "../src/app/notice";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG or a PNG; the rest is filler.
const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const page = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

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

describe("what the companion notices", () => {
  it("keeps every reply, and gathers nothing while the student has not been asked", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    const id = await slipped(t, cookie);
    await look(t, cookie, id);

    expect(await count("looks")).toBe(2);
    expect(await count("observations")).toBe(0);
    expect(await you(t, cookie)).toEqual({ remembers: null, ask: true, observations: [], early: [] });
  });

  it("is not due to ask before the companion has replied to anything", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await bring(t, cookie);
    expect(await you(t, cookie)).toEqual({ remembers: null, ask: false, observations: [], early: [] });
  });

  it("goes through the question the student was asked on once they say yes", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await slipped(t, cookie);

    expect((await remember(t, cookie, true)).status).toBe(200);
    expect(await count("observations")).toBe(1);
    // One question is something that happened, not yet a habit: the line is listed apart, as early.
    expect(await you(t, cookie)).toEqual({
      remembers: true,
      ask: false,
      observations: [],
      early: [expect.objectContaining({ text: FAKE_OBSERVATION, questions: 1, fading: false })],
    });
  });

  it("shows a line once it has been seen in two questions, with where it came from", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    const first = await slipped(t, cookie);
    await remember(t, cookie, true);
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
    // Each try was paid for once, by the model that does the plain reading.
    const calls = await testEnv.DB.prepare(
      `SELECT counts_toward_ceiling FROM model_calls WHERE purpose = 'notice'`,
    ).all();
    expect(calls.results).toEqual([{ counts_toward_ceiling: 0 }, { counts_toward_ceiling: 0 }]);
  });

  it("goes through a try once, however often the job is delivered", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    await slipped(t, cookie);
    await t.runJob({ kind: "notice", userId: await userIdOf("ada@example.com") });
    await t.runJob({ kind: "notice", userId: await userIdOf("ada@example.com") });

    expect(await count("noticed_tries")).toBe(1);
    expect(await count("observation_evidence")).toBe(1);
  });

  it("goes through a try the student walked away from, once it has been left a while", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await bring(t, cookie);
    await look(t, cookie, id);
    const userId = await userIdOf("ada@example.com");

    // The companion looked a moment ago: the student may still be working.
    expect(await count("noticed_tries")).toBe(0);
    t.advance(2 * HOUR);
    await t.runJob({ kind: "notice", userId });
    expect(await count("noticed_tries")).toBe(0);

    t.advance(HOUR + 60 * 1000);
    await t.runJob({ kind: "notice", userId });
    expect(await count("noticed_tries")).toBe(1);
    expect(await count("observations")).toBe(1);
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

  it("deletes everything it knows when asked, and does not go back over the tries so far", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    await slipped(t, cookie);
    await slipped(t, cookie);
    const id = await bring(t, cookie);
    await look(t, cookie, id);

    t.advance(1000);
    expect((await send(t, cookie, "DELETE", "/you/observations")).status).toBe(200);
    expect(await you(t, cookie)).toEqual({ remembers: true, ask: false, observations: [], early: [] });

    // The try that was open when the list was cleared is over now. It was looked at before, so it stays out.
    t.advance(1000);
    await done(t, cookie, id);
    expect(await count("observations")).toBe(0);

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
    expect(await you(t, cookie)).toEqual({ remembers: false, ask: false, observations: [], early: [] });
    expect(await count("observations")).toBe(0);

    // Working goes on as before; nothing is gathered from it.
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
    await t.runJob({ kind: "notice", userId: await userIdOf("ada@example.com") });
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

  it("needs a session", async () => {
    const t = setupApp();
    expect((await t.get("/you")).status).toBe(401);
  });
});

describe("the fake model, asked what a try adds", () => {
  const aTry = (replies: string) =>
    `\n\nThe try:\nQuestion: x\nYour replies to it, in order:\nLook 1:\n${replies}`;

  it("writes its one line, then counts questions for it", () => {
    expect(fakeNoticed(`The list is empty.${aTry("good: a\ntry: b")}`)).toBe(
      `new: ${FAKE_OBSERVATION}\nhere: the 85 went in as centimetres`,
    );
    const list = `The list as it stands:\n1. Something else. Seen in 1 question: x.\n2. ${FAKE_OBSERVATION} Seen in 1 question: y.`;
    expect(fakeNoticed(list + aTry("good: a\ntry (b): b"))).toBe("seen 2: the 85 went in as centimetres");
    expect(fakeNoticed(list + aTry("complete: Nothing I'd change."))).toBe(
      "gone 2: the height went in as metres",
    );
    expect(fakeNoticed(`The list is empty.${aTry("complete: Nothing I'd change.")}`)).toBe("nothing:");
  });
});

describe("the day of a try, in words", () => {
  it("is the student's own day", () => {
    const instant = Date.UTC(2026, 10, 3, 23, 30);
    expect(dayWords(instant, "Europe/Dublin")).toBe("3 November");
    expect(dayWords(instant, "Asia/Tokyo")).toBe("4 November");
    expect(dayWords(instant, "Nowhere/Nothing")).toBe("3 November");
  });
});

describe("a new try, with what the companion has noticed", () => {
  /** The words of a look's answer, as they were streamed. */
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

  /** Starts a new try at a question that is done. */
  const again = async (t: App, cookie: string, id: string) =>
    send(t, cookie, "POST", `/questions/${id}/tries`, { after: 1 });

  it("lets the companion say that a thing it has noticed did not happen this time", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await slipped(t, cookie);
    t.advance(1000);
    await slipped(t, cookie);

    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(2000);
    await again(right, cookie, id);
    expect(await said(right, cookie, id)).toContain(FAKE_ABOUT_YOU);
  });

  it("says nothing about the student on a first try, or of a line seen in one question only", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await slipped(t, cookie);

    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(2000);
    // A first try at another question: what is known did not come from it.
    const other = await bring(right, cookie);
    expect(await said(right, cookie, other)).not.toContain("about_you:");
    // A new try at the question, while its line has been seen in this one question only.
    await again(right, cookie, id);
    expect(await said(right, cookie, id)).not.toContain("about_you:");
  });

  it("says nothing about the student when they have not asked it to remember", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    await remember(t, cookie, true);
    const id = await slipped(t, cookie);
    t.advance(1000);
    await slipped(t, cookie);
    await remember(t, cookie, false);

    const right = setupApp({ MODEL: "fake:complete" });
    right.advance(2000);
    await again(right, cookie, id);
    expect(await said(right, cookie, id)).not.toContain("about_you:");
  });
});
