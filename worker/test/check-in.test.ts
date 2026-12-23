import { beforeEach, describe, expect, it } from "vitest";
import { emptyDatabase, setupApp } from "./helpers";

beforeEach(emptyDatabase);

type App = ReturnType<typeof setupApp>;

async function questionOf(t: App, cookie: string): Promise<string> {
  const response = await t.request("/questions", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
    body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 9]),
  });
  return ((await response.json()) as { id: string }).id;
}

const mayAsk = async (t: App, cookie: string, id: string) =>
  ((await (await t.get(`/questions/${id}`, cookie)).json()) as { checkIn: boolean }).checkIn;

const asked = (t: App, cookie: string, id: string) =>
  t.request(`/questions/${id}/checked-in`, { method: "POST", headers: { Cookie: cookie } });

const switchTo = (t: App, cookie: string, checksIn: boolean) =>
  t.request("/you/checks-in", {
    method: "PUT",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ checksIn }),
  });

describe("How's it going?", () => {
  it("is asked at most once a question", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const first = await questionOf(t, ada);
    const second = await questionOf(t, ada);
    expect(await mayAsk(t, ada, first)).toBe(true);

    expect((await asked(t, ada, first)).status).toBe(200);
    expect(await mayAsk(t, ada, first)).toBe(false);
    expect(await mayAsk(t, ada, second)).toBe(true);
  });

  it("is not asked once the student has switched it off in Settings", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const id = await questionOf(t, ada);
    expect(await (await t.get("/you", ada)).json()).toMatchObject({ checksIn: true });

    expect((await switchTo(t, ada, false)).status).toBe(200);
    expect(await (await t.get("/you", ada)).json()).toMatchObject({ checksIn: false });
    expect(await mayAsk(t, ada, id)).toBe(false);

    await switchTo(t, ada, true);
    expect(await mayAsk(t, ada, id)).toBe(true);
  });

  it("leaves another student's question alone", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const grace = await t.signIn("grace@example.com");
    const id = await questionOf(t, ada);
    expect((await asked(t, grace, id)).status).toBe(404);
    expect(await mayAsk(t, ada, id)).toBe(true);
  });
});
