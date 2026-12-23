import { beforeEach, describe, expect, it } from "vitest";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG; the rest is filler.
const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, fill, fill, fill, fill]);

type App = ReturnType<typeof setupApp>;

const start = (t: App, cookie: string, pages: number) => t.post("/papers", { pages }, { Cookie: cookie });

function sendPage(
  t: App,
  cookie: string,
  id: string,
  number: number,
  page = jpeg(number),
  ruled = jpeg(100 + number),
) {
  const form = new FormData();
  form.set("page", new Blob([page], { type: "image/jpeg" }), "page.jpg");
  form.set("ruled", new Blob([ruled], { type: "image/jpeg" }), "ruled.jpg");
  form.set("width", "1131");
  form.set("height", "1600");
  return t.request(`/papers/${id}/pages/${number}`, {
    method: "PUT",
    headers: { Cookie: cookie },
    body: form,
  });
}

const stored = async () => (await testEnv.FILES.list()).objects.map((object) => object.key).sort();

async function paperOf(t: App, cookie: string, pages: number): Promise<string> {
  const response = await start(t, cookie, pages);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

describe("bringing several pages", () => {
  it("takes the pages one at a time and settles when the last one comes", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 2);

    const first = await sendPage(t, ada, id, 1);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      pageCount: 2,
      status: "arriving",
      pages: [{ number: 1, width: 1131, height: 1600 }],
    });

    const second = await sendPage(t, ada, id, 2);
    // Every page is in, so the paper was read on the spot (the tests run jobs at once).
    expect(await second.json()).toMatchObject({ status: "cut", pages: [{ number: 1 }, { number: 2 }] });

    const image = await t.get(`/papers/${id}/pages/2/image`, ada);
    expect(image.status).toBe(200);
    expect(image.headers.get("Cache-Control")).toContain("private");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(jpeg(2));
    // The page and its ruled copy are both kept.
    expect(await stored()).toHaveLength(4);
  });

  it("lets a page be sent again while the paper is arriving", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 2);

    await sendPage(t, ada, id, 1, jpeg(1));
    expect((await sendPage(t, ada, id, 1, jpeg(9))).status).toBe(200);
    const image = await t.get(`/papers/${id}/pages/1/image`, ada);
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(jpeg(9));
    expect(((await (await t.get(`/papers/${id}`, ada)).json()) as { pages: unknown[] }).pages).toHaveLength(
      1,
    );
  });

  it("carries on without the pages that never came, and then takes no more", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 3);

    // Nothing has arrived yet: there is nothing to carry on with.
    expect((await t.post(`/papers/${id}/carry-on`, {}, { Cookie: ada })).status).toBe(409);

    await sendPage(t, ada, id, 1);
    await sendPage(t, ada, id, 3);
    const carried = await t.post(`/papers/${id}/carry-on`, {}, { Cookie: ada });
    expect(await carried.json()).toMatchObject({ status: "cut", pages: [{ number: 1 }, { number: 3 }] });

    const late = await sendPage(t, ada, id, 2);
    expect(late.status).toBe(409);
    expect(await late.json()).toEqual({ error: "settled" });
  });

  it("refuses what is not a page of this paper", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 2);

    expect((await sendPage(t, ada, id, 3)).status).toBe(400);
    expect((await sendPage(t, ada, id, 0)).status).toBe(400);
    const text = new Uint8Array(new TextEncoder().encode("%PDF-1.7 not an image"));
    expect((await sendPage(t, ada, id, 1, text)).status).toBe(400);
    expect((await sendPage(t, ada, id, 1, jpeg(1), text)).status).toBe(400);
    expect(await stored()).toEqual([]);
  });

  it("keeps a paper to the student who brought it", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const bob = await t.signIn("bob@example.com");
    const id = await paperOf(t, ada, 1);
    await sendPage(t, ada, id, 1);

    expect((await t.get(`/papers/${id}`, bob)).status).toBe(404);
    expect((await t.get(`/papers/${id}/pages/1/image`, bob)).status).toBe(404);
    expect((await sendPage(t, bob, id, 1)).status).toBe(404);
    expect((await t.request(`/papers/${id}`, { method: "DELETE", headers: { Cookie: bob } })).status).toBe(
      404,
    );
    expect((await t.get(`/papers/${id}`)).status).toBe(401);
  });

  it("deletes a paper with every image of it", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 2);
    await sendPage(t, ada, id, 1);
    expect(await stored()).toHaveLength(2);

    const gone = await t.request(`/papers/${id}`, { method: "DELETE", headers: { Cookie: ada } });
    expect(gone.status).toBe(200);
    expect((await t.get(`/papers/${id}`, ada)).status).toBe(404);
    expect(await stored()).toEqual([]);
  });
});

describe("how many pages can be brought", () => {
  it("refuses more pages in one go than the limit", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");

    const tooMany = await start(t, ada, 41);
    expect(tooMany.status).toBe(413);
    expect(await tooMany.json()).toEqual({ error: "too_many_pages", max: 40 });
    expect((await start(t, ada, 0)).status).toBe(400);
    expect((await start(t, ada, 2.5)).status).toBe(400);
  });

  it("counts a day's pages by the student's own day, and deleting a paper does not hand them back", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");

    const first = await paperOf(t, ada, 40);
    await paperOf(t, ada, 40);
    await paperOf(t, ada, 40);
    await t.request(`/papers/${first}`, { method: "DELETE", headers: { Cookie: ada } });

    const full = await start(t, ada, 1);
    expect(full.status).toBe(429);
    expect(await full.json()).toEqual({ error: "day_full", max: 120 });

    // Another student has their own count.
    const bob = await t.signIn("bob@example.com");
    expect((await start(t, bob, 1)).status).toBe(201);

    // The next day starts a new count.
    t.advance(24 * 60 * 60 * 1000);
    expect((await start(t, ada, 1)).status).toBe(201);
  });
});

describe("reading a paper", () => {
  const calls = async () =>
    (
      await testEnv.DB.prepare(
        `SELECT purpose, status, counts_toward_ceiling AS counts FROM model_calls ORDER BY started_at`,
      ).all<{ purpose: string; status: string; counts: number }>()
    ).results;

  it("reads the pages once they are all in, without using up a look", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 2);
    await sendPage(t, ada, id, 1);
    expect(t.jobs).toEqual([]);
    await sendPage(t, ada, id, 2);
    expect(t.jobs).toEqual([{ kind: "read_paper", paperId: id }]);

    const paper = (await (await t.get(`/papers/${id}`, ada)).json()) as {
      status: string;
      questions: { number: string; words: string; marks: number; strips: unknown[]; unsure: boolean }[];
    };
    expect(paper.status).toBe("cut");
    expect(paper.questions).toEqual([
      {
        number: "1",
        words: "A ball is thrown horizontally from",
        marks: 6,
        strips: [{ page: 1, from: 10, to: 88 }],
        unsure: false,
      },
      {
        number: "2",
        words: "A gas is held in a cylinder by",
        marks: 7,
        strips: [{ page: 2, from: 10, to: 88 }],
        unsure: false,
      },
    ]);
    expect(await calls()).toEqual([{ purpose: "cut", status: "finished", counts: 0 }]);
  });

  it("gives the paper's own page numbers when it was read without some pages", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 3);
    await sendPage(t, ada, id, 1);
    await sendPage(t, ada, id, 3);
    const carried = await t.post(`/papers/${id}/carry-on`, {}, { Cookie: ada });
    const { questions } = (await carried.json()) as { questions: { strips: { page: number }[] }[] };
    // The model was shown two pages and called them 1 and 2.
    expect(questions.map((question) => question.strips[0]?.page)).toEqual([1, 3]);
  });

  it("says so when no question is found", async () => {
    const t = setupApp({ MODEL: "fake:no_questions" });
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 1);
    const read = await sendPage(t, ada, id, 1);
    expect(await read.json()).toMatchObject({ status: "none", questions: [] });
  });

  it("offers another try when the model fails, and does not retry by itself", async () => {
    const t = setupApp({ MODEL: "fake:fail" });
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 1);
    const read = await sendPage(t, ada, id, 1);
    expect(await read.json()).toMatchObject({ status: "unread", questions: [] });
    expect(await calls()).toEqual([{ purpose: "cut", status: "failed", counts: 0 }]);

    const again = await t.post(`/papers/${id}/read`, {}, { Cookie: ada });
    expect(await again.json()).toMatchObject({ status: "unread" });
    expect(await calls()).toHaveLength(2);
  });

  it("does nothing when the queue delivers the same job twice", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 1);
    await sendPage(t, ada, id, 1);
    await t.runJob({ kind: "read_paper", paperId: id });
    expect(await calls()).toHaveLength(1);
    expect(await (await t.get(`/papers/${id}`, ada)).json()).toMatchObject({ status: "cut" });
  });

  it("offers another try for a read that never finished", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 1);
    t.holdJobs();
    const waiting = await sendPage(t, ada, id, 1);
    expect(await waiting.json()).toMatchObject({ status: "arrived" });

    // The job took the paper and then died.
    await testEnv.DB.prepare(`UPDATE papers SET status = 'reading', read_started_at = ? WHERE id = ?`)
      .bind(new Date("2026-12-07T12:00:00Z").getTime(), id)
      .run();
    expect(await (await t.get(`/papers/${id}`, ada)).json()).toMatchObject({ status: "reading" });
    // Asking again while it may still be under way changes nothing.
    await t.post(`/papers/${id}/read`, {}, { Cookie: ada });
    expect(t.jobs).toHaveLength(1);

    t.advance(6 * 60 * 1000);
    expect(await (await t.get(`/papers/${id}`, ada)).json()).toMatchObject({ status: "unread" });
    const again = await t.post(`/papers/${id}/read`, {}, { Cookie: ada });
    expect(await again.json()).toMatchObject({ status: "arrived" });
    expect(t.jobs).toHaveLength(2);

    await t.runJob({ kind: "read_paper", paperId: id });
    expect(await (await t.get(`/papers/${id}`, ada)).json()).toMatchObject({ status: "cut" });
  });
});

describe("keeping a paper", () => {
  function sendQuestion(
    t: App,
    cookie: string,
    id: string,
    position: number,
    fields: Record<string, string>,
  ) {
    const form = new FormData();
    form.set("image", new Blob([jpeg(50 + position)], { type: "image/jpeg" }), "question.jpg");
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    return t.request(`/papers/${id}/questions/${position}`, {
      method: "PUT",
      headers: { Cookie: cookie },
      body: form,
    });
  }

  /** A paper of three pages, read: the fake model finds four questions on it. */
  async function cutPaper(t: App, cookie: string): Promise<string> {
    const id = await paperOf(t, cookie, 3);
    for (const page of [1, 2, 3]) await sendPage(t, cookie, id, page);
    return id;
  }

  it("turns the questions into questions of the student's, in order, and lets the pages go", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await cutPaper(t, ada);

    const ids: string[] = [];
    for (const [index, words] of ["A ball", "A gas", "Two charges"].entries()) {
      const sent = await sendQuestion(t, ada, id, index + 1, {
        number: String(index + 1),
        words,
        marks: index === 2 ? "" : "6",
      });
      expect(sent.status).toBe(200);
      ids.push(((await sent.json()) as { id: string }).id);
    }

    const kept = await t.post(`/papers/${id}/keep`, { name: " Mock paper ", questions: 3 }, { Cookie: ada });
    expect(kept.status).toBe(200);
    expect(await kept.json()).toMatchObject({
      status: "kept",
      name: "Mock paper",
      pages: [],
      questions: [],
      kept: [
        { id: ids[0], position: 1, number: "1", words: "A ball", marks: 6 },
        { id: ids[1], position: 2, number: "2", words: "A gas", marks: 6 },
        { id: ids[2], position: 3, number: "3", words: "Two charges", marks: null },
      ],
    });

    // Only the three pictures are left in storage: the pages are gone.
    expect(await stored()).toHaveLength(3);
    // Each kept question has its name and parts read, and keeps the number the cutting gave it.
    expect(t.jobs.filter((job) => job.kind === "read_question")).toHaveLength(3);
    expect(await (await t.get(`/questions/${ids[1]}`, ada)).json()).toMatchObject({
      number: "2",
      title: "Block on a rough incline",
      parts: [{ label: "(a)" }, { label: "(b)" }],
      read: "read",
    });
    // A question of a paper is a question like any other...
    const image = await t.get(`/questions/${ids[1]}/image`, ada);
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(jpeg(52));
    // ...but the desk lists it under its paper, not on its own.
    expect(await (await t.get("/questions", ada)).json()).toEqual({ questions: [] });
    expect(await (await t.get("/papers", ada)).json()).toEqual({
      papers: [
        {
          id,
          name: "Mock paper",
          kept: true,
          pageCount: 3,
          questionCount: 3,
          savedForMock: false,
          doneCount: 0,
          createdAt: expect.any(Number),
        },
      ],
    });
    // Keeping it again changes nothing.
    expect(
      (await t.post(`/papers/${id}/keep`, { name: "Other", questions: 3 }, { Cookie: ada })).status,
    ).toBe(200);
    expect(await (await t.get(`/papers/${id}`, ada)).json()).toMatchObject({ name: "Mock paper" });
  });

  it("replaces a place sent twice, and drops places beyond the count", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await cutPaper(t, ada);

    const first = (await (await sendQuestion(t, ada, id, 1, { number: "1", words: "First try" })).json()) as {
      id: string;
    };
    const again = (await (await sendQuestion(t, ada, id, 1, { number: "1", words: "A ball" })).json()) as {
      id: string;
    };
    expect(again.id).toBe(first.id);
    await sendQuestion(t, ada, id, 2, { number: "2", words: "A gas" });
    // Sent before the student said two blocks were one question.
    await sendQuestion(t, ada, id, 3, { number: "3", words: "Left over" });

    const kept = await t.post(`/papers/${id}/keep`, { name: "Paper", questions: 2 }, { Cookie: ada });
    const { kept: questions } = (await kept.json()) as { kept: { words: string }[] };
    expect(questions.map((question) => question.words)).toEqual(["A ball", "A gas"]);
    expect(await stored()).toHaveLength(2);
    // The one left over is gone, so nothing reads it.
    expect(t.jobs.filter((job) => job.kind === "read_question")).toHaveLength(2);
  });

  it("does not keep a paper with a question missing, a blank name, or one that was not cut", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await cutPaper(t, ada);
    await sendQuestion(t, ada, id, 1, { number: "1", words: "A ball" });

    const missing = await t.post(`/papers/${id}/keep`, { name: "Paper", questions: 2 }, { Cookie: ada });
    expect(missing.status).toBe(409);
    expect(await missing.json()).toEqual({ error: "questions_missing" });
    expect((await t.post(`/papers/${id}/keep`, { name: "  ", questions: 1 }, { Cookie: ada })).status).toBe(
      400,
    );

    const arriving = await paperOf(t, ada, 2);
    expect((await sendQuestion(t, ada, arriving, 1, { number: "1", words: "" })).status).toBe(409);
    expect(
      (await t.post(`/papers/${arriving}/keep`, { name: "Paper", questions: 1 }, { Cookie: ada })).status,
    ).toBe(409);

    const bob = await t.signIn("bob@example.com");
    expect((await sendQuestion(t, bob, id, 1, { number: "1", words: "" })).status).toBe(404);
    expect(
      (await t.post(`/papers/${id}/keep`, { name: "Paper", questions: 1 }, { Cookie: bob })).status,
    ).toBe(404);
  });

  it("deletes a kept paper with its questions and the working on them", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await cutPaper(t, ada);
    const { id: question } = (await (
      await sendQuestion(t, ada, id, 1, { number: "1", words: "A ball" })
    ).json()) as {
      id: string;
    };
    await t.post(`/papers/${id}/keep`, { name: "Paper", questions: 1 }, { Cookie: ada });
    const ink = await t.request(`/questions/${question}/page`, {
      method: "PUT",
      headers: { Cookie: ada },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(ink.status).toBe(200);
    expect(await stored()).toHaveLength(2);

    expect((await t.request(`/papers/${id}`, { method: "DELETE", headers: { Cookie: ada } })).status).toBe(
      200,
    );
    expect((await t.get(`/questions/${question}`, ada)).status).toBe(404);
    expect(await (await t.get("/papers", ada)).json()).toEqual({ papers: [] });
    expect(await stored()).toEqual([]);
  });
});

describe("which way up the pages are", () => {
  function ask(t: App, cookie: string, id: string, smalls: Record<number, Uint8Array<ArrayBuffer>>) {
    const form = new FormData();
    for (const [number, bytes] of Object.entries(smalls)) {
      form.set(`small-${number}`, new Blob([bytes], { type: "image/jpeg" }), "small.jpg");
    }
    return t.request(`/papers/${id}/turns`, { method: "POST", headers: { Cookie: cookie }, body: form });
  }

  const calls = async () =>
    (
      await testEnv.DB.prepare(
        `SELECT purpose, model, status, counts_toward_ceiling AS counts FROM model_calls ORDER BY started_at`,
      ).all<{ purpose: string; model: string; status: string; counts: number }>()
    ).results;

  it("says what each page sent needs, with the reading model, without using up a look", async () => {
    const t = setupApp({ MODEL: "fake:complete", MODEL_READING: "fake" });
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 3);

    const asked = await ask(t, ada, id, { 1: jpeg(1), 3: jpeg(3) });
    expect(asked.status).toBe(200);
    // The fake model calls every page upright, and the sheet as large as the image.
    const whole = [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ];
    expect(await asked.json()).toEqual({
      pages: { 1: { turn: 0, corners: whole }, 3: { turn: 0, corners: whole } },
    });
    expect(await calls()).toEqual([{ purpose: "turn", model: "fake", status: "finished", counts: 0 }]);
  });

  it("asks in several calls when there are more pages than go in one", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 25);
    const smalls = Object.fromEntries(Array.from({ length: 25 }, (_, index) => [index + 1, jpeg(index)]));

    const asked = await ask(t, ada, id, smalls);
    const { pages } = (await asked.json()) as { pages: Record<string, unknown> };
    expect(Object.keys(pages)).toHaveLength(25);
    // Ten pages to a call.
    expect(await calls()).toHaveLength(3);
  });

  it("answers 502 when the model fails, so the browser can carry on with the pages as they came", async () => {
    const t = setupApp({ MODEL_READING: "fake:fail" });
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 1);

    const asked = await ask(t, ada, id, { 1: jpeg(1) });
    expect(asked.status).toBe(502);
    expect(await asked.json()).toEqual({ error: "read_failed" });
    // The paper is untouched: its pages can still be sent.
    expect((await sendPage(t, ada, id, 1)).status).toBe(200);
  });

  it("refuses what is not a small copy of a page of this paper", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const bob = await t.signIn("bob@example.com");
    const id = await paperOf(t, ada, 1);

    const text = new Uint8Array(new TextEncoder().encode("%PDF-1.7 not an image"));
    expect((await ask(t, ada, id, { 1: text })).status).toBe(400);
    expect((await ask(t, ada, id, {})).status).toBe(400);
    // A copy for a page the paper does not have is not looked at.
    expect((await ask(t, ada, id, { 2: jpeg(2) })).status).toBe(400);
    expect((await ask(t, bob, id, { 1: jpeg(1) })).status).toBe(404);

    await sendPage(t, ada, id, 1);
    expect((await ask(t, ada, id, { 1: jpeg(1) })).status).toBe(409);
  });
});

describe("which model reads a paper", () => {
  it("cuts with the reading model, not the one that speaks to the student", async () => {
    const t = setupApp({ MODEL: "fake", MODEL_READING: "fake:no_questions" });
    const ada = await t.signIn("ada@example.com");
    const id = await paperOf(t, ada, 1);
    const read = await sendPage(t, ada, id, 1);
    // Only the reading model was told to find nothing.
    expect(await read.json()).toMatchObject({ status: "none" });
    const { results } = await testEnv.DB.prepare(`SELECT purpose, model FROM model_calls`).all();
    expect(results).toEqual([{ purpose: "cut", model: "fake:no_questions" }]);
  });
});
