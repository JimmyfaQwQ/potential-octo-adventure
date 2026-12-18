import { beforeEach, describe, expect, it } from "vitest";
import { dayPhrase } from "../src/app/tries-store";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG; the rest is filler.
const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, fill, fill, fill, fill]);
const DAY = 24 * 60 * 60 * 1000;

type App = ReturnType<typeof setupApp>;

interface Question {
  try: number;
  skippedAt: number | null;
  done: { at: number; by: string } | null;
  onPaper: boolean;
  working: {
    pages: { number: number; at: number }[];
    look: { answer: string; current: boolean } | null;
  };
  earlier: {
    number: number;
    endedBy: string;
    endedAt: number;
    onPaper: boolean;
    pages: { number: number }[];
    answer: string | null;
  } | null;
  back: { from: number; until: number } | null;
}

interface Row {
  id: string;
  doneAt: number | null;
  toLookAt: string | null;
  tries: number;
  back: { from: number; until: number } | null;
}

async function withQuestion(t: App, email = "ada@example.com") {
  const cookie = await t.signIn(email);
  const response = await t.request("/questions", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
    body: jpeg(9),
  });
  const { id } = (await response.json()) as { id: string };
  return { cookie, id };
}

const questionOf = async (t: App, cookie: string, id: string) =>
  (await (await t.get(`/questions/${id}`, cookie)).json()) as Question;

const rowOf = async (t: App, cookie: string, id: string) =>
  ((await (await t.get("/questions", cookie)).json()) as { questions: Row[] }).questions.find(
    (question) => question.id === id,
  ) as Row;

const send = (t: App, cookie: string, method: string, path: string, body?: Uint8Array) =>
  t.request(path, { method, headers: { Cookie: cookie }, body });

const savePage = (t: App, cookie: string, id: string, bytes: number[], tryNumber?: number) =>
  send(
    t,
    cookie,
    "PUT",
    `/questions/${id}/page${tryNumber ? `?try=${tryNumber}` : ""}`,
    new Uint8Array(bytes),
  );

const pageOf = async (t: App, cookie: string, id: string, tryNumber?: number) => {
  const response = await t.get(`/questions/${id}/page${tryNumber ? `?try=${tryNumber}` : ""}`, cookie);
  return response.status === 200 ? [...new Uint8Array(await response.arrayBuffer())] : response.status;
};

const startTry = (t: App, cookie: string, id: string, after: number) =>
  t.post(`/questions/${id}/tries`, { after }, { Cookie: cookie });

/** Brings a mark scheme of one page for the question; the fake model finds the question on it. */
async function bringScheme(t: App, cookie: string, questionId: string) {
  const started = await t.post("/schemes", { pages: 1, questionId }, { Cookie: cookie });
  const { id } = (await started.json()) as { id: string };
  const form = new FormData();
  form.set("page", new Blob([jpeg(1)], { type: "image/jpeg" }), "page.jpg");
  form.set("ruled", new Blob([jpeg(101)], { type: "image/jpeg" }), "ruled.jpg");
  form.set("width", "1131");
  form.set("height", "1600");
  await t.request(`/schemes/${id}/pages/1`, { method: "PUT", headers: { Cookie: cookie }, body: form });
}

/** Brings one photo of the working for the question's current try. */
async function bringPhoto(t: App, cookie: string, id: string, fill: number, tryNumber?: number) {
  const started = await t.post(
    `/questions/${id}/working`,
    { pages: 1, replace: true, ...(tryNumber ? { try: tryNumber } : {}) },
    { Cookie: cookie },
  );
  if (started.status !== 201) return started.status;
  const form = new FormData();
  form.set("page", new Blob([jpeg(fill)], { type: "image/jpeg" }), "page.jpg");
  form.set("ruled", new Blob([jpeg(100 + fill)], { type: "image/jpeg" }), "ruled.jpg");
  form.set("width", "1200");
  form.set("height", "1600");
  const sent = await t.request(`/questions/${id}/working/pages/1`, {
    method: "PUT",
    headers: { Cookie: cookie },
    body: form,
  });
  return sent.status;
}

function lookOnPaper(t: App, cookie: string, id: string) {
  const form = new FormData();
  form.set("paper", "1");
  return t.request(`/questions/${id}/look`, { method: "POST", headers: { Cookie: cookie }, body: form });
}

const photoOf = async (t: App, cookie: string, id: string, tryNumber?: number) => {
  const response = await t.get(
    `/questions/${id}/working/pages/1${tryNumber ? `?try=${tryNumber}` : ""}`,
    cookie,
  );
  return response.status === 200 ? [...new Uint8Array(await response.arrayBuffer())] : response.status;
};

describe("trying a question again", () => {
  it("is on its first try until the student starts on a clean page", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    const question = await questionOf(t, cookie, id);
    expect(question.try).toBe(1);
    expect(question.earlier).toBeNull();
    expect((await rowOf(t, cookie, id)).tries).toBe(1);
  });

  it("puts the finished try away as it stood and starts the next with nothing in it", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await savePage(t, cookie, id, [1, 2, 3]);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    const done = (await questionOf(t, cookie, id)).done;

    t.advance(2 * DAY);
    const started = await startTry(t, cookie, id, 1);
    expect(started.status).toBe(201);
    expect(await started.json()).toEqual({ try: 2, started: true });

    const question = await questionOf(t, cookie, id);
    expect(question.try).toBe(2);
    expect(question.done).toBeNull();
    expect(question.earlier).toEqual({
      number: 1,
      endedBy: "nothing_to_change",
      endedAt: done?.at,
      onPaper: false,
      pages: [],
      answer: null,
    });
    // The new try's page is empty; the first try's is still there, and is read by its number.
    expect(await pageOf(t, cookie, id)).toBe(204);
    expect(await pageOf(t, cookie, id, 1)).toEqual([1, 2, 3]);
    expect((await rowOf(t, cookie, id)).tries).toBe(2);

    // What is written now is the second try's.
    await savePage(t, cookie, id, [7, 7], 2);
    expect(await pageOf(t, cookie, id)).toEqual([7, 7]);
    expect(await pageOf(t, cookie, id, 2)).toEqual([7, 7]);
    expect(await pageOf(t, cookie, id, 1)).toEqual([1, 2, 3]);
  });

  it("starts a try once, however often it is asked", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await savePage(t, cookie, id, [1]);
    await send(t, cookie, "POST", `/questions/${id}/done`);

    expect(await (await startTry(t, cookie, id, 1)).json()).toEqual({ try: 2, started: true });
    // The same request again, from a browser that did not hear the answer.
    const again = await startTry(t, cookie, id, 1);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ try: 2, started: false });
    expect((await questionOf(t, cookie, id)).try).toBe(2);
  });

  it("has nothing to put away while the current try is not done and holds nothing", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    expect(await (await startTry(t, cookie, id, 1)).json()).toEqual({ try: 1, started: false });
    expect((await questionOf(t, cookie, id)).try).toBe(1);
  });

  it("sets an unfinished try aside when the student starts on a clean page instead", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await savePage(t, cookie, id, [4, 5]);
    await send(t, cookie, "POST", `/questions/${id}/skip`);
    const { skippedAt } = await questionOf(t, cookie, id);

    t.advance(DAY);
    expect((await startTry(t, cookie, id, 1)).status).toBe(201);
    const question = await questionOf(t, cookie, id);
    expect(question.skippedAt).toBeNull();
    expect(question.earlier).toMatchObject({ number: 1, endedBy: "set_aside", endedAt: skippedAt });
  });

  it("refuses a save that is for a try the question has moved on from", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await savePage(t, cookie, id, [1]);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    await startTry(t, cookie, id, 1);

    const late = await savePage(t, cookie, id, [9, 9], 1);
    expect(late.status).toBe(409);
    expect(await late.json()).toEqual({ error: "not_current" });
    expect(await pageOf(t, cookie, id, 1)).toEqual([1]);
    // A try the question has not reached has no page.
    expect(await pageOf(t, cookie, id, 3)).toBe(404);
  });

  it("starts afresh what the desk says is left to look at", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    await (await send(t, cookie, "POST", `/questions/${id}/look`, png)).text();
    expect((await rowOf(t, cookie, id)).toLookAt).toBe("the unit on the height");
    await savePage(t, cookie, id, [1]);

    await startTry(t, cookie, id, 1);
    expect((await rowOf(t, cookie, id)).toLookAt).toBeNull();
  });

  it("keeps each try's photos, and what the companion said about them, with that try", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await t.request(`/questions/${id}/on-paper`, {
      method: "PUT",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ onPaper: true }),
    });
    expect(await bringPhoto(t, cookie, id, 3)).toBe(200);
    await (await lookOnPaper(t, cookie, id)).text();
    const said = (await questionOf(t, cookie, id)).working.look?.answer;
    expect(said).toContain("try:");
    await send(t, cookie, "POST", `/questions/${id}/done`);

    await startTry(t, cookie, id, 1);
    const fresh = await questionOf(t, cookie, id);
    expect(fresh.working).toEqual({ pages: [], look: null });
    expect(fresh.earlier).toMatchObject({ number: 1, onPaper: true, answer: said });
    expect(fresh.earlier?.pages).toHaveLength(1);
    expect(await photoOf(t, cookie, id)).toBe(404);
    expect(await photoOf(t, cookie, id, 1)).toEqual([...jpeg(3)]);

    // A photo for the second try does not touch the first try's.
    expect(await bringPhoto(t, cookie, id, 5, 2)).toBe(200);
    expect(await photoOf(t, cookie, id)).toEqual([...jpeg(5)]);
    expect(await photoOf(t, cookie, id, 1)).toEqual([...jpeg(3)]);
    // One sent for the try that was put away is refused.
    expect(await bringPhoto(t, cookie, id, 6, 1)).toBe(409);
  });

  it("belongs to one student", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await savePage(t, cookie, id, [1]);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    const eve = await t.signIn("eve@example.com");
    expect((await startTry(t, eve, id, 1)).status).toBe(404);
    expect((await questionOf(t, cookie, id)).try).toBe(1);
    await startTry(t, cookie, id, 1);
    expect(await pageOf(t, eve, id, 1)).toBe(404);
  });

  it("goes with its question, every try of it, when the question is deleted", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await savePage(t, cookie, id, [1]);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    await startTry(t, cookie, id, 1);
    await savePage(t, cookie, id, [2], 2);
    await bringPhoto(t, cookie, id, 5, 2);

    await send(t, cookie, "DELETE", `/questions/${id}`);
    expect((await testEnv.FILES.list()).objects).toEqual([]);
    expect((await testEnv.DB.prepare(`SELECT * FROM question_tries`).all()).results).toEqual([]);
    expect((await testEnv.DB.prepare(`SELECT * FROM working_pages`).all()).results).toEqual([]);
  });
});

describe("a question whose mark scheme was read", () => {
  it("is back on the desk a few days later, once, and for two weeks", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await bringScheme(t, cookie, id);
    await savePage(t, cookie, id, [1]);
    await send(t, cookie, "POST", `/questions/${id}/end`);
    const ended = (await questionOf(t, cookie, id)).done?.at as number;

    const back = { from: ended + 3 * DAY, until: ended + 17 * DAY };
    expect((await rowOf(t, cookie, id)).back).toEqual(back);
    expect((await questionOf(t, cookie, id)).back).toEqual(back);

    // Taken up: the new try is an ordinary question on the desk.
    t.advance(4 * DAY);
    await startTry(t, cookie, id, 1);
    expect((await rowOf(t, cookie, id)).back).toBeNull();

    // Read again on the second try: it does not come back a second time.
    await savePage(t, cookie, id, [2], 2);
    await send(t, cookie, "POST", `/questions/${id}/end`);
    expect((await questionOf(t, cookie, id)).done?.by).toBe("mark_scheme");
    expect((await rowOf(t, cookie, id)).back).toBeNull();
  });

  it("says beforehand whether reading the mark scheme would bring it back", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    const would = async () =>
      ((await (await t.get(`/questions/${id}`, cookie)).json()) as { wouldComeBack: boolean }).wouldComeBack;
    await bringScheme(t, cookie, id);
    await savePage(t, cookie, id, [1]);
    expect(await would()).toBe(true);
    await send(t, cookie, "POST", `/questions/${id}/end`);
    await startTry(t, cookie, id, 1);
    // It has come back once.
    expect(await would()).toBe(false);
  });

  it("is worth a fresh try in its paper's list, when it was cut from a paper", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.com");
    const started = await t.post("/papers", { pages: 1 }, { Cookie: cookie });
    const { id: paperId } = (await started.json()) as { id: string };
    const page = new FormData();
    page.set("page", new Blob([jpeg(1)], { type: "image/jpeg" }), "page.jpg");
    page.set("ruled", new Blob([jpeg(101)], { type: "image/jpeg" }), "ruled.jpg");
    page.set("width", "1131");
    page.set("height", "1600");
    await t.request(`/papers/${paperId}/pages/1`, { method: "PUT", headers: { Cookie: cookie }, body: page });
    const cut = new FormData();
    cut.set("image", new Blob([jpeg(51)], { type: "image/jpeg" }), "question.jpg");
    cut.set("number", "1");
    cut.set("words", "A ball");
    const made = await t.request(`/papers/${paperId}/questions/1`, {
      method: "PUT",
      headers: { Cookie: cookie },
      body: cut,
    });
    const { id } = (await made.json()) as { id: string };
    await t.post(`/papers/${paperId}/keep`, { name: "Mock paper", questions: 1 }, { Cookie: cookie });
    const listed = async () =>
      (
        (await (await t.get(`/papers/${paperId}`, cookie)).json()) as {
          kept: { state: string | null; back: { from: number; until: number } | null }[];
        }
      ).kept[0];

    expect(await listed()).toMatchObject({ state: null, back: null });
    await bringScheme(t, cookie, id);
    await send(t, cookie, "POST", `/questions/${id}/end`);
    const ended = (await questionOf(t, cookie, id)).done?.at as number;
    expect(await listed()).toEqual(
      expect.objectContaining({ state: "done", back: { from: ended + 3 * DAY, until: ended + 17 * DAY } }),
    );
  });

  it("does not come back when the try ended another way", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    expect((await rowOf(t, cookie, id)).back).toBeNull();
  });
});

describe("how the companion is told when the earlier try was", () => {
  const now = new Date("2026-12-18T10:00:00Z");
  const at = (iso: string) => new Date(iso).getTime();

  it("names the day while that means one day, then the date", () => {
    expect(dayPhrase(at("2026-12-18T08:00:00Z"), now, "UTC")).toBe("earlier today");
    expect(dayPhrase(at("2026-12-15T08:00:00Z"), now, "UTC")).toBe("on Tuesday");
    expect(dayPhrase(at("2026-12-12T08:00:00Z"), now, "UTC")).toBe("on Saturday");
    expect(dayPhrase(at("2026-12-11T08:00:00Z"), now, "UTC")).toBe("on 11 December");
  });

  it("goes by the student's own day", () => {
    // 23:30 on the 17th in UTC is already the 18th in Shanghai.
    expect(dayPhrase(at("2026-12-17T23:30:00Z"), now, "UTC")).toBe("on Thursday");
    expect(dayPhrase(at("2026-12-17T23:30:00Z"), now, "Asia/Shanghai")).toBe("earlier today");
    expect(dayPhrase(at("2026-12-17T23:30:00Z"), now, "Not/AZone")).toBe("on Thursday");
  });
});

describe("the companion looking at a new try", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

  /** A look at a page written on screen, with what the browser sends of the try before it. */
  function look(t: App, cookie: string, id: string, extra: Record<string, string | Blob> = {}) {
    const form = new FormData();
    form.set("page", new Blob([png], { type: "image/png" }), "page.png");
    for (const [name, value] of Object.entries(extra)) form.set(name, value);
    return t.request(`/questions/${id}/look`, { method: "POST", headers: { Cookie: cookie }, body: form });
  }

  const answerOf = async (response: Response) =>
    (await response.text())
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type: string; text?: string })
      .map((event) => event.text ?? "")
      .join("");

  const earlierPage = { earlier: new Blob([png], { type: "image/png" }) };

  it("is shown the earlier try's page, and says how the two differ", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await savePage(t, cookie, id, [1]);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    t.advance(3 * DAY);
    await startTry(t, cookie, id, 1);

    const answer = await answerOf(await look(t, cookie, id, earlierPage));
    // 2026-12-07 is a Monday.
    expect(answer.split("\n")[0]).toBe(
      "last_time: On Monday the 85 went in as centimetres. This time you turned it into metres before anything else.",
    );
    expect(answer).toContain("try: check the unit on that 85.");
    // The desk still hears what is left to look at.
    expect((await rowOf(t, cookie, id)).toLookAt).toBe("the unit on the height");
  });

  it("has nothing to set the new try against without the earlier try's page, or on a first try", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    expect(await answerOf(await look(t, cookie, id, earlierPage))).not.toContain("last_time:");
    await savePage(t, cookie, id, [1]);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    await startTry(t, cookie, id, 1);
    expect(await answerOf(await look(t, cookie, id))).not.toContain("last_time:");
    // What is not a picture of a page is not shown to it.
    const text = { earlier: new Blob(["not a page"], { type: "image/png" }) };
    expect(await answerOf(await look(t, cookie, id, text))).not.toContain("last_time:");
  });

  it("sets the two side by side once", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await savePage(t, cookie, id, [1]);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    await startTry(t, cookie, id, 1);

    const first = await answerOf(await look(t, cookie, id, earlierPage));
    expect(first).toContain("last_time:");
    // The next look on this try carries that reply, and the earlier try is left out of it.
    const before = JSON.stringify({ answer: first, changed: [2], removed: false });
    expect(await answerOf(await look(t, cookie, id, { ...earlierPage, before }))).not.toContain("last_time:");
  });

  it("is shown the photos of an earlier try on paper, which are kept here", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await t.request(`/questions/${id}/on-paper`, {
      method: "PUT",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ onPaper: true }),
    });
    await bringPhoto(t, cookie, id, 3);
    await send(t, cookie, "POST", `/questions/${id}/done`);
    await startTry(t, cookie, id, 1);
    await bringPhoto(t, cookie, id, 5, 2);

    const first = await answerOf(await lookOnPaper(t, cookie, id));
    expect(first.split("\n")[0]).toContain("last_time: Earlier today the 85 went in as centimetres.");
    expect(first).toContain("note 1 18 62: what unit is this?");
    expect((await questionOf(t, cookie, id)).working.look?.answer).toBe(first);

    // Photographed again: the reply that is kept has the comparison, so it is not made again.
    t.advance(1000);
    await bringPhoto(t, cookie, id, 6, 2);
    expect(await answerOf(await lookOnPaper(t, cookie, id))).not.toContain("last_time:");
  });
});
