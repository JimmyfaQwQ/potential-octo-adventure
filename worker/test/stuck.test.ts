import { beforeEach, describe, expect, it } from "vitest";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG; the rest is filler.
const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, fill, fill, fill, fill]);

type App = ReturnType<typeof setupApp>;
interface Question {
  skippedAt: number | null;
  done: { at: number; by: string } | null;
  schemeFound: boolean;
}

/** A question brought as one photo. The fake model reads it as question 4, with parts (a) and (b). */
async function questionOf(t: App, cookie: string): Promise<string> {
  const response = await t.request("/questions", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
    body: jpeg(9),
  });
  return ((await response.json()) as { id: string }).id;
}

/** Brings a mark scheme of one page for the question; the fake model finds the question on it. */
async function bringScheme(t: App, cookie: string, questionId: string) {
  const started = await t.post("/schemes", { pages: 1, questionId }, { Cookie: cookie });
  const { id } = (await started.json()) as { id: string };
  const form = new FormData();
  form.set("page", new Blob([jpeg(1)], { type: "image/jpeg" }), "page.jpg");
  form.set("ruled", new Blob([jpeg(101)], { type: "image/jpeg" }), "ruled.jpg");
  form.set("width", "1131");
  form.set("height", "1600");
  const sent = await t.request(`/schemes/${id}/pages/1`, {
    method: "PUT",
    headers: { Cookie: cookie },
    body: form,
  });
  expect(sent.status).toBe(200);
}

const questionAs = async (t: App, cookie: string, id: string) =>
  (await (await t.get(`/questions/${id}`, cookie)).json()) as Question;

const send = (t: App, cookie: string, method: string, path: string) =>
  t.request(path, { method, headers: { Cookie: cookie } });

describe("skipping a question", () => {
  it("marks it as skipped, and Undo takes the mark off", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await questionOf(t, ada);
    expect((await questionAs(t, ada, id)).skippedAt).toBeNull();

    const skipped = await send(t, ada, "POST", `/questions/${id}/skip`);
    expect(skipped.status).toBe(200);
    const { skippedAt } = (await skipped.json()) as { skippedAt: number };
    expect((await questionAs(t, ada, id)).skippedAt).toBe(skippedAt);

    expect((await send(t, ada, "DELETE", `/questions/${id}/skip`)).status).toBe(200);
    expect((await questionAs(t, ada, id)).skippedAt).toBeNull();
  });

  it("leaves another student's question alone", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const grace = await t.signIn("grace@example.com");
    const id = await questionOf(t, ada);

    expect((await send(t, grace, "POST", `/questions/${id}/skip`)).status).toBe(404);
    expect((await send(t, grace, "DELETE", `/questions/${id}/skip`)).status).toBe(404);
    expect((await send(t, grace, "POST", `/questions/${id}/end`)).status).toBe(404);
    expect((await questionAs(t, ada, id)).skippedAt).toBeNull();
  });
});

describe("the mark scheme from the Stuck menu", () => {
  it("has nothing to show for a question without one, and cannot end the try", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await questionOf(t, ada);

    expect((await questionAs(t, ada, id)).schemeFound).toBe(false);
    expect((await t.get(`/questions/${id}/scheme`, ada)).status).toBe(404);
    expect((await t.get(`/questions/${id}/scheme/pages/1`, ada)).status).toBe(404);
    const ended = await send(t, ada, "POST", `/questions/${id}/end`);
    expect(ended.status).toBe(409);
    expect(await ended.json()).toEqual({ error: "no_mark_scheme" });
    expect((await questionAs(t, ada, id)).done).toBeNull();
  });

  it("gives the marking points part by part, and where the marking is on the pages brought", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await questionOf(t, ada);
    await bringScheme(t, ada, id);
    expect((await questionAs(t, ada, id)).schemeFound).toBe(true);

    const shown = (await (await t.get(`/questions/${id}/scheme`, ada)).json()) as {
      parts: { label: string; points: string[] }[];
      strips: { page: number; from: number; to: number; width: number; height: number }[];
    };
    expect(shown.parts.map((part) => part.label)).toEqual(["(a)", "(b)"]);
    expect(shown.parts[0]?.points).toHaveLength(3);
    expect(shown.strips).toEqual([
      { page: 1, from: expect.any(Number), to: expect.any(Number), width: 1131, height: 1600 },
    ]);

    const page = await t.get(`/questions/${id}/scheme/pages/1`, ada);
    expect(page.status).toBe(200);
    expect(page.headers.get("Cache-Control")).toContain("private");
    expect(new Uint8Array(await page.arrayBuffer())).toEqual(jpeg(1));
    expect((await t.get(`/questions/${id}/scheme/pages/2`, ada)).status).toBe(404);
  });

  it("still shows the pages when the marking points could not be read", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await questionOf(t, ada);
    await bringScheme(t, ada, id);
    await testEnv.DB.prepare(`UPDATE question_schemes SET status = 'failed', parts = NULL`).run();

    const shown = (await (await t.get(`/questions/${id}/scheme`, ada)).json()) as {
      parts: unknown;
      strips: unknown[];
    };
    expect(shown.parts).toBeNull();
    expect(shown.strips).toHaveLength(1);
  });

  it("is not shown to another student", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const grace = await t.signIn("grace@example.com");
    const id = await questionOf(t, ada);
    await bringScheme(t, ada, id);

    expect((await t.get(`/questions/${id}/scheme`, grace)).status).toBe(404);
    expect((await t.get(`/questions/${id}/scheme/pages/1`, grace)).status).toBe(404);
  });

  it("ends the try once the student asks for the whole of it, and a skip is over with it", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await questionOf(t, ada);
    await bringScheme(t, ada, id);
    await send(t, ada, "POST", `/questions/${id}/skip`);

    expect((await send(t, ada, "POST", `/questions/${id}/end`)).status).toBe(200);
    const first = await questionAs(t, ada, id);
    expect(first.done).toEqual({ at: expect.any(Number), by: "mark_scheme" });
    expect(first.skippedAt).toBeNull();

    // Asked again later, the try ended when it ended; and a question that is done is not skipped.
    t.advance(60_000);
    expect((await send(t, ada, "POST", `/questions/${id}/end`)).status).toBe(200);
    expect((await questionAs(t, ada, id)).done).toEqual(first.done);
    expect((await send(t, ada, "POST", `/questions/${id}/skip`)).status).toBe(404);
  });
});
