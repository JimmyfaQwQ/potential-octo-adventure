import { beforeEach, describe, expect, it } from "vitest";
import { d1Database } from "../src/adapters/cloudflare/d1";
import { schemePointsOf } from "../src/app/scheme-store";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG; the rest is filler.
const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, fill, fill, fill, fill]);

type App = ReturnType<typeof setupApp>;
interface View {
  id: string;
  state: string;
  pages: number;
}

function pageForm(number: number) {
  const form = new FormData();
  form.set("page", new Blob([jpeg(number)], { type: "image/jpeg" }), "page.jpg");
  form.set("ruled", new Blob([jpeg(100 + number)], { type: "image/jpeg" }), "ruled.jpg");
  form.set("width", "1131");
  form.set("height", "1600");
  return form;
}

const sendPage = (t: App, cookie: string, id: string, number: number, of = "schemes") =>
  t.request(`/${of}/${id}/pages/${number}`, {
    method: "PUT",
    headers: { Cookie: cookie },
    body: pageForm(number),
  });

/** A question brought as one photo. The fake model reads it as question 4, with parts (a) and (b). */
async function questionOf(t: App, cookie: string): Promise<string> {
  const response = await t.request("/questions", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
    body: jpeg(9),
  });
  return ((await response.json()) as { id: string }).id;
}

/** A kept paper with questions 1, 2 and 3. */
async function paperOf(t: App, cookie: string): Promise<{ id: string; questions: string[] }> {
  const started = await t.post("/papers", { pages: 3 }, { Cookie: cookie });
  const { id } = (await started.json()) as { id: string };
  for (const page of [1, 2, 3]) await sendPage(t, cookie, id, page, "papers");
  const questions: string[] = [];
  for (const position of [1, 2, 3]) {
    const form = new FormData();
    form.set("image", new Blob([jpeg(50 + position)], { type: "image/jpeg" }), "question.jpg");
    form.set("number", String(position));
    form.set("words", "A ball");
    const sent = await t.request(`/papers/${id}/questions/${position}`, {
      method: "PUT",
      headers: { Cookie: cookie },
      body: form,
    });
    questions.push(((await sent.json()) as { id: string }).id);
  }
  await t.post(`/papers/${id}/keep`, { name: "Mock paper", questions: 3 }, { Cookie: cookie });
  return { id, questions };
}

/** Starts a mark scheme and sends all of its pages. */
async function bring(
  t: App,
  cookie: string,
  target: { questionId: string } | { paperId: string },
  pages: number,
): Promise<string> {
  const started = await t.post("/schemes", { pages, ...target }, { Cookie: cookie });
  expect(started.status).toBe(201);
  const { id } = (await started.json()) as { id: string };
  for (let page = 1; page <= pages; page++) {
    expect((await sendPage(t, cookie, id, page)).status).toBe(200);
  }
  return id;
}

const schemeOfQuestion = async (t: App, cookie: string, id: string) =>
  ((await (await t.get(`/questions/${id}`, cookie)).json()) as { scheme: View | null }).scheme;

const schemeOfPaper = async (t: App, cookie: string, id: string) =>
  ((await (await t.get(`/papers/${id}`, cookie)).json()) as { scheme: View | null }).scheme;

const stored = async () => (await testEnv.FILES.list()).objects.map((object) => object.key).sort();

const purposes = async () =>
  (
    await testEnv.DB.prepare(`SELECT purpose FROM model_calls ORDER BY started_at, rowid`).all<{
      purpose: string;
    }>()
  ).results.map((row) => row.purpose);

describe("bringing a mark scheme for a question", () => {
  it("has none to begin with", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    expect(await schemeOfQuestion(t, ada, await questionOf(t, ada))).toBeNull();
  });

  it("reads the pages once the last is in, and keeps the question's marking points", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);

    const started = await t.post("/schemes", { pages: 3, questionId: question }, { Cookie: ada });
    const { id } = (await started.json()) as { id: string };
    await sendPage(t, ada, id, 1);
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id, state: "arriving", pages: 3 });
    await sendPage(t, ada, id, 2);
    await sendPage(t, ada, id, 3);

    // The fake model finds questions 1 to 4 on three pages; question 4 is on the last.
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id, state: "read", pages: 1 });
    const piece = await testEnv.DB.prepare(
      `SELECT number, strips, parts, status FROM question_schemes WHERE question_id = ?`,
    )
      .bind(question)
      .first<{ number: string; strips: string; parts: string; status: string }>();
    expect(piece).toMatchObject({ number: "4", status: "read" });
    expect(JSON.parse(piece?.strips ?? "")).toEqual([{ page: 3, from: 49, to: 88 }]);
    expect(JSON.parse(piece?.parts ?? "")).toMatchObject([
      { label: "(a)", marks: 3, points: [expect.any(String), expect.any(String), expect.any(String)] },
      { label: "(b)", marks: 3 },
    ]);
    // These are what a look at the question's working is read against.
    const user = await testEnv.DB.prepare(`SELECT id FROM users`).first<{ id: string }>();
    const points = await schemePointsOf(d1Database(testEnv.DB), user?.id ?? "", question);
    expect(points?.map((part) => part.label)).toEqual(["(a)", "(b)"]);
    expect(await schemePointsOf(d1Database(testEnv.DB), "someone-else", question)).toBeNull();
    // Reading the mark scheme is two kinds of call, neither of them a look.
    expect(await purposes()).toEqual(["parts", "scheme", "points"]);
    // The question's picture, and the three pages with their ruled copies: the pages are kept.
    expect(await stored()).toHaveLength(7);
  });

  it("takes a single marking on the pages as the question's, whatever its number", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);
    const id = await bring(t, ada, { questionId: question }, 1);
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id, state: "read", pages: 1 });
  });

  it("says so when the question's marking is not on the pages, and lets another be brought in its place", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);

    // Two pages: the fake model finds questions 1 and 2, and this is question 4.
    const first = await bring(t, ada, { questionId: question }, 2);
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id: first, state: "none", pages: 2 });

    const second = await bring(t, ada, { questionId: question }, 1);
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id: second, state: "read", pages: 1 });
    // The first one's pages are gone with it.
    expect((await stored()).filter((key) => key.includes(first))).toEqual([]);
    expect((await stored()).filter((key) => key.includes(second))).toHaveLength(2);
  });

  it("offers another try when the model fails, and does not retry by itself", async () => {
    const t = setupApp({ MODEL_READING: "fake:fail" });
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);
    const id = await bring(t, ada, { questionId: question }, 1);
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id, state: "unread", pages: 1 });
    expect(t.jobs.filter((job) => job.kind === "read_scheme")).toHaveLength(1);

    expect((await t.post(`/schemes/${id}/read`, {}, { Cookie: ada })).status).toBe(200);
    expect(t.jobs.filter((job) => job.kind === "read_scheme")).toHaveLength(2);
  });

  it("reads again the marking points that failed", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);
    const id = await bring(t, ada, { questionId: question }, 1);
    await testEnv.DB.prepare(`UPDATE question_schemes SET status = 'failed', parts = NULL`).run();
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id, state: "unread", pages: 1 });

    await t.post(`/schemes/${id}/read`, {}, { Cookie: ada });
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id, state: "read", pages: 1 });
  });

  it("shows a reading that is under way, and gives up on one that has taken too long", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);
    t.holdJobs();
    const id = await bring(t, ada, { questionId: question }, 1);
    expect(await schemeOfQuestion(t, ada, question)).toEqual({ id, state: "reading", pages: 1 });

    await testEnv.DB.prepare(`UPDATE schemes SET status = 'reading', read_started_at = ?`)
      .bind(new Date("2026-12-07T12:00:00Z").getTime())
      .run();
    expect((await schemeOfQuestion(t, ada, question))?.state).toBe("reading");
    t.advance(6 * 60 * 1000);
    expect((await schemeOfQuestion(t, ada, question))?.state).toBe("unread");
  });

  it("goes when the question is deleted, pages and all", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);
    await bring(t, ada, { questionId: question }, 2);

    await t.request(`/questions/${question}`, { method: "DELETE", headers: { Cookie: ada } });
    expect(await stored()).toEqual([]);
    expect((await testEnv.DB.prepare(`SELECT COUNT(*) AS n FROM schemes`).first<{ n: number }>())?.n).toBe(0);
  });

  it("can be taken back", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);
    const started = await t.post("/schemes", { pages: 2, questionId: question }, { Cookie: ada });
    const { id } = (await started.json()) as { id: string };
    await sendPage(t, ada, id, 1);

    expect((await t.request(`/schemes/${id}`, { method: "DELETE", headers: { Cookie: ada } })).status).toBe(
      200,
    );
    expect(await schemeOfQuestion(t, ada, question)).toBeNull();
    expect((await stored()).filter((key) => key.includes("schemes"))).toEqual([]);
  });
});

describe("bringing a mark scheme for a paper", () => {
  it("gives each question of the paper its own piece", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const paper = await paperOf(t, ada);
    expect(await schemeOfPaper(t, ada, paper.id)).toBeNull();

    const id = await bring(t, ada, { paperId: paper.id }, 3);
    expect(await schemeOfPaper(t, ada, paper.id)).toEqual({ id, state: "read", pages: 3 });
    for (const question of paper.questions) {
      expect(await schemeOfQuestion(t, ada, question)).toEqual({ id, state: "read", pages: 1 });
    }
    // One call to find the questions, then one per question found.
    expect((await purposes()).filter((purpose) => purpose === "points")).toHaveLength(3);
  });

  it("says so when none of the paper's questions is in it", async () => {
    const t = setupApp({ MODEL: "fake", MODEL_READING: "fake" });
    const ada = await t.signIn("ada@example.com");
    const paper = await paperOf(t, ada);
    await testEnv.DB.prepare(`UPDATE questions SET number = '9' WHERE paper_id = ?`).bind(paper.id).run();
    const id = await bring(t, ada, { paperId: paper.id }, 2);
    expect(await schemeOfPaper(t, ada, paper.id)).toEqual({ id, state: "none", pages: 2 });
    expect(await schemeOfQuestion(t, ada, paper.questions[0] as string)).toBeNull();
  });

  it("lets a question the paper's mark scheme left out have one of its own", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const paper = await paperOf(t, ada);
    // Two pages: questions 1 and 2 are found, question 3 is not.
    await bring(t, ada, { paperId: paper.id }, 2);
    const third = paper.questions[2] as string;
    expect(await schemeOfQuestion(t, ada, third)).toBeNull();

    const own = await bring(t, ada, { questionId: third }, 1);
    expect(await schemeOfQuestion(t, ada, third)).toEqual({ id: own, state: "read", pages: 1 });
  });

  it("goes when the paper is deleted, with the mark schemes of its questions", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const paper = await paperOf(t, ada);
    await bring(t, ada, { paperId: paper.id }, 2);
    await bring(t, ada, { questionId: paper.questions[2] as string }, 1);

    await t.request(`/papers/${paper.id}`, { method: "DELETE", headers: { Cookie: ada } });
    expect(await stored()).toEqual([]);
  });
});

describe("what a mark scheme may be brought for, and how much", () => {
  it("needs one question or one kept paper of the student's own", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const bob = await t.signIn("bob@example.com");
    const question = await questionOf(t, ada);
    const paper = await paperOf(t, ada);
    const status = async (body: unknown, cookie = ada) =>
      (await t.post("/schemes", body, { Cookie: cookie })).status;

    expect(await status({ pages: 1 })).toBe(400);
    expect(await status({ pages: 1, questionId: question, paperId: paper.id })).toBe(400);
    expect(await status({ pages: 0, questionId: question })).toBe(400);
    expect(await status({ pages: 1, questionId: "no-such-question" })).toBe(404);
    expect(await status({ pages: 1, questionId: question }, bob)).toBe(404);
    expect(await status({ pages: 1, paperId: paper.id }, bob)).toBe(404);

    // A paper that has not been kept has no questions to match yet.
    const arriving = await t.post("/papers", { pages: 2 }, { Cookie: ada });
    expect(await status({ pages: 1, paperId: ((await arriving.json()) as { id: string }).id })).toBe(404);
  });

  it("keeps a mark scheme to the student who brought it", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const bob = await t.signIn("bob@example.com");
    const started = await t.post(
      "/schemes",
      { pages: 2, questionId: await questionOf(t, ada) },
      { Cookie: ada },
    );
    const { id } = (await started.json()) as { id: string };

    expect((await sendPage(t, bob, id, 1)).status).toBe(404);
    expect((await t.post(`/schemes/${id}/read`, {}, { Cookie: bob })).status).toBe(404);
    expect((await t.request(`/schemes/${id}`, { method: "DELETE", headers: { Cookie: bob } })).status).toBe(
      404,
    );
    expect((await sendPage(t, ada, id, 3)).status).toBe(400);
  });

  it("counts its pages with the pages of papers, against one go and against the day", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const question = await questionOf(t, ada);

    const tooMany = await t.post("/schemes", { pages: 41, questionId: question }, { Cookie: ada });
    expect(tooMany.status).toBe(413);
    expect(await tooMany.json()).toEqual({ error: "too_many_pages", max: 40 });

    // 80 pages of papers and 40 of a mark scheme are the day's 120.
    expect((await t.post("/papers", { pages: 40 }, { Cookie: ada })).status).toBe(201);
    expect((await t.post("/papers", { pages: 40 }, { Cookie: ada })).status).toBe(201);
    expect((await t.post("/schemes", { pages: 40, questionId: question }, { Cookie: ada })).status).toBe(201);
    const full = await t.post("/schemes", { pages: 1, questionId: question }, { Cookie: ada });
    expect(full.status).toBe(429);
    expect(await full.json()).toEqual({ error: "day_full", max: 120 });
  });

  it("asks which way up the pages are, as for a paper", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const started = await t.post(
      "/schemes",
      { pages: 2, questionId: await questionOf(t, ada) },
      { Cookie: ada },
    );
    const { id } = (await started.json()) as { id: string };
    const form = new FormData();
    form.set("small-1", new Blob([jpeg(1)], { type: "image/jpeg" }), "small.jpg");
    form.set("small-2", new Blob([jpeg(2)], { type: "image/jpeg" }), "small.jpg");
    const asked = await t.request(`/schemes/${id}/turns`, {
      method: "POST",
      headers: { Cookie: ada },
      body: form,
    });
    expect(asked.status).toBe(200);
    expect(Object.keys(((await asked.json()) as { pages: object }).pages)).toEqual(["1", "2"]);
  });
});

describe("saying there is no mark scheme for a paper", () => {
  const paperOfQuestion = async (t: App, cookie: string, id: string) =>
    (
      (await (await t.get(`/questions/${id}`, cookie)).json()) as {
        paper: { id: string; noScheme: boolean } | null;
      }
    ).paper;

  it("is kept with the paper, and every question of the paper is told", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const paper = await paperOf(t, ada);
    expect(await paperOfQuestion(t, ada, paper.questions[0] as string)).toEqual({
      id: paper.id,
      noScheme: false,
    });

    expect((await t.post(`/papers/${paper.id}/no-scheme`, {}, { Cookie: ada })).status).toBe(200);
    for (const question of paper.questions) {
      expect(await paperOfQuestion(t, ada, question)).toEqual({ id: paper.id, noScheme: true });
    }
    // A question brought on its own belongs to no paper.
    expect(await paperOfQuestion(t, ada, await questionOf(t, ada))).toBeNull();
  });

  it("is the student's own to say, and is taken back when a mark scheme is brought for the paper", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const bob = await t.signIn("bob@example.com");
    const paper = await paperOf(t, ada);
    expect((await t.post(`/papers/${paper.id}/no-scheme`, {}, { Cookie: bob })).status).toBe(404);
    expect((await paperOfQuestion(t, ada, paper.questions[0] as string))?.noScheme).toBe(false);

    await t.post(`/papers/${paper.id}/no-scheme`, {}, { Cookie: ada });
    await bring(t, ada, { paperId: paper.id }, 3);
    expect((await paperOfQuestion(t, ada, paper.questions[0] as string))?.noScheme).toBe(false);
  });
});
