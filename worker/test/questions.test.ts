import { beforeEach, describe, expect, it } from "vitest";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG, a PNG or a WebP; the rest is filler.
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

type App = ReturnType<typeof setupApp>;

const upload = (t: App, cookie: string, bytes: Uint8Array, type = "image/jpeg") =>
  t.request("/questions", { method: "POST", headers: { Cookie: cookie, "Content-Type": type }, body: bytes });

const stored = async () => (await testEnv.FILES.list()).objects.map((object) => object.key);

describe("bringing a question", () => {
  it("stores the photo and puts the question on the desk", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");

    const response = await upload(t, ada, jpeg);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };

    const desk = await t.get("/questions", ada);
    expect(await desk.json()).toEqual({
      questions: [
        {
          id,
          createdAt: expect.any(Number),
          title: "Block on a rough incline",
          skippedAt: null,
          doneAt: null,
          toLookAt: null,
          tries: 1,
          back: null,
        },
      ],
    });

    const image = await t.get(`/questions/${id}/image`, ada);
    expect(image.status).toBe(200);
    expect(image.headers.get("Content-Type")).toBe("image/jpeg");
    expect(image.headers.get("Cache-Control")).toContain("private");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(jpeg);
  });

  it("lists the newest question first", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const first = ((await (await upload(t, ada, jpeg)).json()) as { id: string }).id;
    t.advance(1000);
    const second = ((await (await upload(t, ada, png)).json()) as { id: string }).id;

    const { questions } = (await (await t.get("/questions", ada)).json()) as { questions: { id: string }[] };
    expect(questions.map((question) => question.id)).toEqual([second, first]);
  });

  it("goes by what the file is, not what the request says it is", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");

    const mislabelled = await upload(t, ada, png, "image/jpeg");
    const { id } = (await mislabelled.json()) as { id: string };
    expect((await t.get(`/questions/${id}/image`, ada)).headers.get("Content-Type")).toBe("image/png");
    expect((await upload(t, ada, webp)).status).toBe(201);

    const text = await upload(t, ada, new TextEncoder().encode("%PDF-1.7 not a photo"), "image/jpeg");
    expect(text.status).toBe(400);
    expect(await text.json()).toEqual({ error: "not_an_image" });
    expect((await upload(t, ada, new Uint8Array())).status).toBe(400);
  });

  it("refuses a photo over the size limit and stores nothing", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const big = new Uint8Array(8 * 1024 * 1024 + 1);
    big.set(jpeg);

    const response = await upload(t, ada, big);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "too_large", maxBytes: 8 * 1024 * 1024 });
    expect(await stored()).toEqual([]);
  });

  it("needs a signed-in student", async () => {
    const t = setupApp();
    expect((await t.get("/questions")).status).toBe(401);
    expect((await upload(t, "session=made-up", jpeg)).status).toBe(401);
  });
});

describe("a question belongs to one student", () => {
  it("hides it from everyone else, as if it did not exist", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    t.advance(2 * 60 * 1000);
    const eve = await t.signIn("eve@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };

    expect(await (await t.get("/questions", eve)).json()).toEqual({ questions: [] });
    expect((await t.get(`/questions/${id}`, eve)).status).toBe(404);
    expect((await t.get(`/questions/${id}/image`, eve)).status).toBe(404);
    expect((await t.request(`/questions/${id}`, { method: "DELETE", headers: { Cookie: eve } })).status).toBe(
      404,
    );

    // Still there for its owner.
    expect((await t.get(`/questions/${id}`, ada)).status).toBe(200);
  });
});

describe("the page of ink that goes with a question", () => {
  const savePage = (t: App, cookie: string, id: string, bytes: Uint8Array) =>
    t.request(`/questions/${id}/page`, { method: "PUT", headers: { Cookie: cookie }, body: bytes });

  it("is empty at first, then comes back exactly as saved, and the latest save wins", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };

    expect((await t.get(`/questions/${id}/page`, ada)).status).toBe(204);

    expect((await savePage(t, ada, id, new Uint8Array([1, 10, 20, 30]))).status).toBe(200);
    expect((await savePage(t, ada, id, new Uint8Array([1, 40, 50]))).status).toBe(200);

    const page = await t.get(`/questions/${id}/page`, ada);
    expect(page.status).toBe(200);
    expect(page.headers.get("Cache-Control")).toBe("no-store");
    expect(new Uint8Array(await page.arrayBuffer())).toEqual(new Uint8Array([1, 40, 50]));
  });

  it("cannot be read or written by another student", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    t.advance(2 * 60 * 1000);
    const eve = await t.signIn("eve@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };
    await savePage(t, ada, id, new Uint8Array([1, 2, 3]));

    expect((await t.get(`/questions/${id}/page`, eve)).status).toBe(404);
    expect((await savePage(t, eve, id, new Uint8Array([9, 9]))).status).toBe(404);
    expect(new Uint8Array(await (await t.get(`/questions/${id}/page`, ada)).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });

  it("refuses an empty or oversized page", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };
    expect((await savePage(t, ada, id, new Uint8Array())).status).toBe(400);
    expect((await savePage(t, ada, id, new Uint8Array(2 * 1024 * 1024 + 1))).status).toBe(413);
  });

  it("is deleted together with its question", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };
    await savePage(t, ada, id, new Uint8Array([1, 2, 3]));
    expect(await stored()).toHaveLength(2);

    await t.request(`/questions/${id}`, { method: "DELETE", headers: { Cookie: ada } });
    expect(await stored()).toEqual([]);
  });
});

describe("deleting a question", () => {
  it("removes the row at once and the photo through a background job", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };
    expect(await stored()).toHaveLength(1);

    const response = await t.request(`/questions/${id}`, { method: "DELETE", headers: { Cookie: ada } });
    expect(response.status).toBe(200);

    expect(await (await t.get("/questions", ada)).json()).toEqual({ questions: [] });
    expect((await t.get(`/questions/${id}/image`, ada)).status).toBe(404);
    expect(t.jobs).toEqual([
      { kind: "read_question", questionId: id },
      // The photo, the page of ink, and every place a photo of the working could be in.
      {
        kind: "delete_files",
        keys: expect.arrayContaining([
          expect.stringContaining(`${id}/question`),
          expect.stringContaining(`${id}/page`),
          expect.stringContaining(`${id}/working-1`),
          expect.stringContaining(`${id}/working-ruled-6`),
        ]),
      },
    ]);
    expect(await stored()).toEqual([]);
  });

  it("answers 404 for a question that is already gone", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const gone = await t.request("/questions/no-such-id", { method: "DELETE", headers: { Cookie: ada } });
    expect(gone.status).toBe(404);
  });
});

describe("reading a question's parts", () => {
  const partsOf = async (t: App, cookie: string, id: string) =>
    (await (await t.get(`/questions/${id}`, cookie)).json()) as Record<string, unknown>;

  const setParts = (t: App, cookie: string, id: string, parts: unknown) =>
    t.request(`/questions/${id}/parts`, {
      method: "PUT",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ parts }),
    });

  it("reads the name, the number, the parts and their marks in the background", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    t.holdJobs();
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };

    // The question is open before anything has been read.
    expect(await partsOf(t, ada, id)).toMatchObject({ title: null, parts: null, read: "waiting" });

    await t.runJob({ kind: "read_question", questionId: id });
    expect(await partsOf(t, ada, id)).toMatchObject({
      number: "4",
      title: "Block on a rough incline",
      parts: [
        { label: "(a)", marks: 3 },
        { label: "(b)", marks: 3 },
      ],
      read: "read",
    });

    // It is a call of its own in the accounts, made by the reading model, and uses up no look.
    const { results } = await testEnv.DB.prepare(
      `SELECT purpose, status, counts_toward_ceiling AS counts FROM model_calls`,
    ).all();
    expect(results).toEqual([{ purpose: "parts", status: "finished", counts: 0 }]);

    // Delivered a second time, the job finds the question read and pays for nothing.
    await t.runJob({ kind: "read_question", questionId: id });
    expect((await testEnv.DB.prepare(`SELECT id FROM model_calls`).all()).results).toHaveLength(1);
  });

  it("marks the question for checking when the model was unsure", async () => {
    const t = setupApp({ MODEL_READING: "fake:unsure_parts" });
    const ada = await t.signIn("ada@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };
    expect(await partsOf(t, ada, id)).toMatchObject({
      read: "unsure",
      parts: [{ label: "(a)", marks: 3 }, {}],
    });
  });

  it("leaves the question as it was when the model fails", async () => {
    const t = setupApp({ MODEL_READING: "fake:fail" });
    const ada = await t.signIn("ada@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };
    expect(await partsOf(t, ada, id)).toMatchObject({ title: null, parts: null, read: "failed" });
    expect((await t.get(`/questions/${id}/image`, ada)).status).toBe(200);
  });

  it("keeps the parts the student sends, in one spelling, over what was read", async () => {
    const t = setupApp({ MODEL_READING: "fake:unsure_parts" });
    const ada = await t.signIn("ada@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };

    const response = await setParts(t, ada, id, [
      { label: "a", marks: 2 },
      { label: "(b) (i)", marks: null },
    ]);
    expect(response.status).toBe(200);
    expect(await partsOf(t, ada, id)).toMatchObject({
      parts: [
        { label: "(a)", marks: 2 },
        { label: "(b)(i)", marks: null },
      ],
      read: "read",
    });
  });

  it("does not let a reading that finishes late replace what the student sent", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    t.holdJobs();
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };
    await setParts(t, ada, id, [{ label: "(a)", marks: 6 }]);

    await t.runJob({ kind: "read_question", questionId: id });
    expect(await partsOf(t, ada, id)).toMatchObject({ parts: [{ label: "(a)", marks: 6 }], read: "read" });
  });

  it("refuses parts that are not parts, and another student's question", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const eve = await t.signIn("eve@example.com");
    const { id } = (await (await upload(t, ada, jpeg)).json()) as { id: string };

    expect((await setParts(t, ada, id, [{ label: "", marks: 2 }])).status).toBe(400);
    expect((await setParts(t, ada, id, [{ label: "(a)", marks: 0 }])).status).toBe(400);
    expect((await setParts(t, ada, id, "two parts")).status).toBe(400);
    expect((await setParts(t, eve, id, [{ label: "(a)", marks: 2 }])).status).toBe(404);
  });
});
