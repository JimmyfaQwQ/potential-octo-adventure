import { beforeEach, describe, expect, it } from "vitest";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG or a PNG; the rest is filler.
const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, fill, fill, fill, fill]);
const page = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

type App = ReturnType<typeof setupApp>;
interface Row {
  id: string;
  skippedAt: number | null;
  doneAt: number | null;
  toLookAt: string | null;
}

async function questionOf(t: App, cookie: string): Promise<string> {
  const response = await t.request("/questions", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
    body: jpeg(9),
  });
  return ((await response.json()) as { id: string }).id;
}

const send = (t: App, cookie: string, path: string, body?: Uint8Array) =>
  t.request(path, { method: "POST", headers: { Cookie: cookie }, body });

/** The question's row on the desk. */
const rowOf = async (t: App, cookie: string, id: string) =>
  ((await (await t.get("/questions", cookie)).json()) as { questions: Row[] }).questions.find(
    (question) => question.id === id,
  ) as Row;

/** A kept paper of three questions, by their ids. */
async function paperOf(t: App, cookie: string): Promise<{ id: string; questions: string[] }> {
  const started = await t.post("/papers", { pages: 3 }, { Cookie: cookie });
  const { id } = (await started.json()) as { id: string };
  for (const number of [1, 2, 3]) {
    const form = new FormData();
    form.set("page", new Blob([jpeg(number)], { type: "image/jpeg" }), "page.jpg");
    form.set("ruled", new Blob([jpeg(100 + number)], { type: "image/jpeg" }), "ruled.jpg");
    form.set("width", "1131");
    form.set("height", "1600");
    await t.request(`/papers/${id}/pages/${number}`, {
      method: "PUT",
      headers: { Cookie: cookie },
      body: form,
    });
  }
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

describe("what the desk says about a question", () => {
  it("is the first thing the companion gave to try, once it has looked", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await questionOf(t, ada);
    expect((await rowOf(t, ada, id)).toLookAt).toBeNull();

    await (await send(t, ada, `/questions/${id}/look`, page)).text();
    expect((await rowOf(t, ada, id)).toLookAt).toBe("check the unit on that 85.");
  });

  it("is nothing once the companion would change nothing", async () => {
    const before = setupApp();
    const ada = await before.signIn("ada@example.com");
    const id = await questionOf(before, ada);
    await (await send(before, ada, `/questions/${id}/look`, page)).text();

    // The same student and question, with a model that now finds nothing to change. The session is in the database both share.
    const after = setupApp({ MODEL: "fake:complete" });
    await (await send(after, ada, `/questions/${id}/look`, page)).text();
    expect((await rowOf(after, ada, id)).toLookAt).toBeNull();
  });

  it("keeps what was said when a later look could not finish", async () => {
    const before = setupApp();
    const ada = await before.signIn("ada@example.com");
    const id = await questionOf(before, ada);
    await (await send(before, ada, `/questions/${id}/look`, page)).text();

    const failing = setupApp({ MODEL: "fake:fail" });
    await (await send(failing, ada, `/questions/${id}/look`, page)).text();
    expect((await rowOf(failing, ada, id)).toLookAt).toBe("check the unit on that 85.");
  });
});

describe("a question that is done", () => {
  it('is done from "That\'s it for now" on, and is no longer skipped', async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await questionOf(t, ada);
    await send(t, ada, `/questions/${id}/skip`);

    expect((await send(t, ada, `/questions/${id}/done`)).status).toBe(200);
    const row = await rowOf(t, ada, id);
    expect(row.doneAt).toEqual(expect.any(Number));
    expect(row.skippedAt).toBeNull();
    const question = (await (await t.get(`/questions/${id}`, ada)).json()) as { done: unknown };
    expect(question.done).toEqual({ at: row.doneAt, by: "nothing_to_change" });

    // Asked again later, it was done when it was done.
    t.advance(60_000);
    await send(t, ada, `/questions/${id}/done`);
    expect((await rowOf(t, ada, id)).doneAt).toBe(row.doneAt);
  });

  it("cannot be marked by another student", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const grace = await t.signIn("grace@example.com");
    const id = await questionOf(t, ada);

    expect((await send(t, grace, `/questions/${id}/done`)).status).toBe(404);
    expect((await rowOf(t, ada, id)).doneAt).toBeNull();
  });
});

describe("a paper on the desk", () => {
  it("counts its questions that are done, and its own list says where each stands", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const paper = await paperOf(t, ada);
    const [first, second] = paper.questions as [string, string, string];

    const counted = async () =>
      ((await (await t.get("/papers", ada)).json()) as { papers: { doneCount: number }[] }).papers[0]
        ?.doneCount;
    expect(await counted()).toBe(0);

    await send(t, ada, `/questions/${first}/done`);
    await send(t, ada, `/questions/${second}/skip`);
    expect(await counted()).toBe(1);

    const { kept } = (await (await t.get(`/papers/${paper.id}`, ada)).json()) as {
      kept: { state: string | null }[];
    };
    expect(kept.map((question) => question.state)).toEqual(["done", "skipped", null]);
  });
});
