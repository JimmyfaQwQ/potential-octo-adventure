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
    expect(await desk.json()).toEqual({ questions: [{ id, createdAt: expect.any(Number) }] });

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
    expect(t.jobs).toEqual([{ kind: "delete_files", keys: [expect.stringContaining(id)] }]);
    expect(await stored()).toEqual([]);
  });

  it("answers 404 for a question that is already gone", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const gone = await t.request("/questions/no-such-id", { method: "DELETE", headers: { Cookie: ada } });
    expect(gone.status).toBe(404);
  });
});
