import { beforeEach, describe, expect, it } from "vitest";
import type { LookEvent } from "../src/app/look";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG; the rest is filler.
const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, fill, fill, fill, fill]);

type App = ReturnType<typeof setupApp>;

interface Question {
  onPaper: boolean;
  skippedAt: number | null;
  working: {
    pages: { number: number; width: number; height: number; at: number }[];
    look: { answer: string; current: boolean } | null;
  };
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

function pageForm(fill: number) {
  const form = new FormData();
  form.set("page", new Blob([jpeg(fill)], { type: "image/jpeg" }), "page.jpg");
  form.set("ruled", new Blob([jpeg(100 + fill)], { type: "image/jpeg" }), "ruled.jpg");
  form.set("width", "1200");
  form.set("height", "1600");
  return form;
}

const start = (t: App, cookie: string, id: string, pages: number, replace = false) =>
  t.post(`/questions/${id}/working`, { pages, replace }, { Cookie: cookie });

const sendPage = (t: App, cookie: string, id: string, number: number, fill = number) =>
  t.request(`/questions/${id}/working/pages/${number}`, {
    method: "PUT",
    headers: { Cookie: cookie },
    body: pageForm(fill),
  });

const questionOf = async (t: App, cookie: string, id: string) =>
  (await (await t.get(`/questions/${id}`, cookie)).json()) as Question;

/** Brings `pages` photos of the working, one after another. */
async function bring(t: App, cookie: string, id: string, pages: number, replace = false) {
  expect((await start(t, cookie, id, pages, replace)).status).toBe(201);
  const from = replace ? 1 : (await questionOf(t, cookie, id)).working.pages.length + 1;
  for (let number = from; number < from + pages; number++) {
    expect((await sendPage(t, cookie, id, number)).status).toBe(200);
  }
}

function lookOnPaper(t: App, cookie: string, id: string) {
  const form = new FormData();
  form.set("paper", "1");
  return t.request(`/questions/${id}/look`, { method: "POST", headers: { Cookie: cookie }, body: form });
}

async function answerOf(response: Response): Promise<string> {
  const events = (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LookEvent);
  expect(events.at(-1)?.type).toBe("done");
  return events.map((event) => (event.type === "text" ? event.text : "")).join("");
}

const filesNow = async () => (await testEnv.FILES.list()).objects.map((object) => object.key);

describe("working on paper or on screen", () => {
  it("is on screen until the student says otherwise, and the question remembers", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    expect(await questionOf(t, cookie, id)).toMatchObject({
      onPaper: false,
      working: { pages: [], look: null },
    });

    const put = (onPaper: unknown, as = cookie) =>
      t.request(`/questions/${id}/on-paper`, {
        method: "PUT",
        headers: { Cookie: as, "Content-Type": "application/json" },
        body: JSON.stringify({ onPaper }),
      });
    expect((await put(true)).status).toBe(200);
    expect((await questionOf(t, cookie, id)).onPaper).toBe(true);
    expect((await put(false)).status).toBe(200);
    expect((await questionOf(t, cookie, id)).onPaper).toBe(false);

    expect((await put("yes")).status).toBe(400);
    expect((await put(true, await t.signIn("grace@example.com"))).status).toBe(404);
  });
});

describe("bringing photos of the working", () => {
  it("keeps each page with its ruled copy, in order, and serves the page as brought", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await bring(t, cookie, id, 2);

    const { working } = await questionOf(t, cookie, id);
    expect(working.pages.map((page) => [page.number, page.width, page.height])).toEqual([
      [1, 1200, 1600],
      [2, 1200, 1600],
    ]);
    const served = await t.get(`/questions/${id}/working/pages/2`, cookie);
    expect(served.status).toBe(200);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(jpeg(2));
    expect((await t.get(`/questions/${id}/working/pages/3`, cookie)).status).toBe(404);
    expect((await filesNow()).filter((key) => key.includes("/working-")).length).toBe(4);
  });

  it("adds a page after the ones there are, and takes them again from the first", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await bring(t, cookie, id, 2);

    expect(await (await start(t, cookie, id, 1)).json()).toEqual({ first: 3 });
    await sendPage(t, cookie, id, 3);
    expect((await questionOf(t, cookie, id)).working.pages.length).toBe(3);

    expect(await (await start(t, cookie, id, 1, true)).json()).toEqual({ first: 1 });
    expect((await questionOf(t, cookie, id)).working.pages).toEqual([]);
    await sendPage(t, cookie, id, 1, 7);
    expect((await questionOf(t, cookie, id)).working.pages.length).toBe(1);
    const served = await t.get(`/questions/${id}/working/pages/1`, cookie);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(jpeg(7));
  });

  it("refuses a page out of place, more pages than a question may have, and what is not a page", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);

    // Nothing there yet: only page 1 can come.
    expect((await sendPage(t, cookie, id, 2)).status).toBe(400);
    expect((await sendPage(t, cookie, id, 0)).status).toBe(400);

    const tooMany = await start(t, cookie, id, 7);
    expect(tooMany.status).toBe(413);
    expect(await tooMany.json()).toEqual({ error: "too_many_pages", max: 6, limit: 6 });
    await bring(t, cookie, id, 5);
    expect(await (await start(t, cookie, id, 2)).json()).toEqual({
      error: "too_many_pages",
      max: 1,
      limit: 6,
    });
    // Taken again, all six places are free.
    expect((await start(t, cookie, id, 6, true)).status).toBe(201);

    const notAPage = new FormData();
    notAPage.set("page", new Blob(["hello"], { type: "text/plain" }), "page.txt");
    notAPage.set("ruled", new Blob(["hello"], { type: "text/plain" }), "ruled.txt");
    notAPage.set("width", "10");
    notAPage.set("height", "10");
    const sent = await t.request(`/questions/${id}/working/pages/1`, {
      method: "PUT",
      headers: { Cookie: cookie },
      body: notAPage,
    });
    expect(sent.status).toBe(400);
  });

  it("counts the photos toward the pages a student may bring in a day", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await testEnv.DB.prepare(
      `INSERT INTO page_days (user_id, day, pages) SELECT id, '2026-12-07', 119 FROM users`,
    ).run();
    expect((await start(t, cookie, id, 1)).status).toBe(201);
    const full = await start(t, cookie, id, 1);
    expect(full.status).toBe(429);
    expect(await full.json()).toMatchObject({ error: "day_full" });
  });

  it("takes a skipped question up again", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await t.post(`/questions/${id}/skip`, {}, { Cookie: cookie });
    expect((await questionOf(t, cookie, id)).skippedAt).not.toBeNull();
    await bring(t, cookie, id, 1);
    expect((await questionOf(t, cookie, id)).skippedAt).toBeNull();
  });

  it("belongs to one student", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await bring(t, cookie, id, 1);
    const grace = await t.signIn("grace@example.com");

    expect((await start(t, grace, id, 1)).status).toBe(404);
    expect((await sendPage(t, grace, id, 1)).status).toBe(404);
    expect((await t.get(`/questions/${id}/working/pages/1`, grace)).status).toBe(404);
    expect((await lookOnPaper(t, grace, id)).status).toBe(404);
    expect((await t.request(`/questions/${id}/working/pages/1`)).status).toBe(401);
  });

  it("says which way up the photos are before they are sent", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    const form = new FormData();
    form.set("small-1", new Blob([jpeg(1)], { type: "image/jpeg" }), "small.jpg");
    form.set("small-2", new Blob([jpeg(2)], { type: "image/jpeg" }), "small.jpg");
    const asked = await t.request(`/questions/${id}/working/turns`, {
      method: "POST",
      headers: { Cookie: cookie },
      body: form,
    });
    expect(asked.status).toBe(200);
    const { pages } = (await asked.json()) as { pages: Record<string, { turn: number }> };
    expect(Object.keys(pages)).toEqual(["1", "2"]);
    expect(pages["1"]?.turn).toBe(0);
  });

  it("goes with its question when the question is deleted", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await bring(t, cookie, id, 2);
    await t.request(`/questions/${id}`, { method: "DELETE", headers: { Cookie: cookie } });
    expect(await filesNow()).toEqual([]);
    const { results } = await testEnv.DB.prepare(`SELECT 1 FROM working_pages`).all();
    expect(results).toEqual([]);
  });
});

describe("the companion looking at photographed working", () => {
  it("needs a photo to look at", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    const response = await lookOnPaper(t, cookie, id);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "no_working" });
  });

  it("points at places on the photos, and keeps what it said with the question", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await bring(t, cookie, id, 1);

    const answer = await answerOf(await lookOnPaper(t, cookie, id));
    expect(answer).toContain("try: check the unit on that 85.");
    expect(answer).toContain("note 1 18 62: what unit is this?");

    const { working } = await questionOf(t, cookie, id);
    expect(working.look).toEqual({ answer, current: true });
    const { results } = await testEnv.DB.prepare(`SELECT to_look_at FROM questions`).all();
    expect(results).toEqual([{ to_look_at: "the unit on the height" }]);
  });

  it("knows when the photos are no longer the ones it saw", async () => {
    const t = setupApp();
    const { cookie, id } = await withQuestion(t);
    await bring(t, cookie, id, 1);
    await answerOf(await lookOnPaper(t, cookie, id));

    // A page added.
    t.advance(1000);
    await bring(t, cookie, id, 1);
    expect((await questionOf(t, cookie, id)).working.look?.current).toBe(false);
    await answerOf(await lookOnPaper(t, cookie, id));
    expect((await questionOf(t, cookie, id)).working.look?.current).toBe(true);

    // The same place taken again.
    t.advance(1000);
    await sendPage(t, cookie, id, 2, 8);
    expect((await questionOf(t, cookie, id)).working.look?.current).toBe(false);

    // Taken again from the first, with nothing in yet.
    await start(t, cookie, id, 1, true);
    expect((await questionOf(t, cookie, id)).working.look?.current).toBe(false);
  });

  it("does not keep an answer the companion could not finish", async () => {
    const t = setupApp({ MODEL: "fake:fail" });
    const { cookie, id } = await withQuestion(t);
    await bring(t, cookie, id, 1);
    await (await lookOnPaper(t, cookie, id)).text();
    expect((await questionOf(t, cookie, id)).working.look).toBeNull();
  });
});
