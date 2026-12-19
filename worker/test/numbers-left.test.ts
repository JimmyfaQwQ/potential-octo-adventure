import { beforeEach, describe, expect, it } from "vitest";
import { FAKE_FINISH_LATELY, FAKE_NEXT } from "../src/adapters/model/fake";
import { checkFeedback, parseFeedback, shapeOf } from "../src/app/feedback-format";
import { listLineFilter, splitLookAnswer } from "../src/app/noticing";
import { testEnv } from "./env";
import { emptyDatabase, setupApp } from "./helpers";

/**
 * A page on which the method is whole and only the numbers are left
 * (docs/milestones.md, step eight; docs/decisions.md, 2026-12-20): the
 * companion lets the student go on once it has lately seen them carry
 * enough calculations through to a right number, and asks for the number
 * until then.
 */

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG or a PNG; the rest is filler.
const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const page = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

type App = ReturnType<typeof setupApp>;

interface You {
  calculations: { rightInARow: number; lastWrong: boolean; goesOnAfter: number } | null;
}

async function bring(t: App, cookie: string) {
  const response = await t.request("/questions", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
    body: photo,
  });
  return ((await response.json()) as { id: string }).id;
}

/** The words of a look's answer, as they were streamed to the page. */
const said = async (t: App, cookie: string, id: string) => {
  const response = await t.request(`/questions/${id}/look`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: page,
  });
  expect(response.status).toBe(200);
  return (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { type: string; text?: string })
    .map((event) => event.text ?? "")
    .join("");
};

const send = (t: App, cookie: string, method: string, path: string, body?: unknown) =>
  t.request(path, {
    method,
    headers: { Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const remember = (t: App, cookie: string, remembers: boolean) =>
  send(t, cookie, "PUT", "/you/remembers", { remembers });
const you = async (t: App, cookie: string) => (await (await t.get("/you", cookie)).json()) as You;

const results = async () =>
  (
    await testEnv.DB.prepare(`SELECT result FROM calculations ORDER BY at, question_id`).all<{
      result: string;
    }>()
  ).results.map((row) => row.result);

/**
 * Three apps over one database, each with the fake model on another page:
 * one that ends on a right number, one that ends on a wrong one, and one
 * with only the numbers left.
 */
async function student(remembers: boolean | null) {
  const right = setupApp({ MODEL: "fake:complete" });
  const wrong = setupApp({ MODEL: "fake:off_track" });
  const left = setupApp({ MODEL: "fake:numbers_left" });
  const cookie = await right.signIn("ada@example.com");
  if (remembers !== null) await remember(right, cookie, remembers);
  // Each app has a clock of its own: every look moves the one it uses to a second after the last look anywhere.
  let time = 0;
  const moved = new Map<App, number>();
  /** A look at a new question, or at `id`, with the page that `t` gives. */
  const lookWith = async (t: App, id?: string) => {
    time += 1000;
    t.advance(time - (moved.get(t) ?? 0));
    moved.set(t, time);
    const question = id ?? (await bring(t, cookie));
    return { id: question, said: await said(t, cookie, question) };
  };
  return { right, wrong, left, cookie, lookWith };
}

describe("a page with only the numbers left", () => {
  it("asks a student the companion does not remember for the number, every time", async () => {
    const { right, left, lookWith } = await student(null);
    await lookWith(right);
    await lookWith(right);
    await lookWith(right);
    const { said: reply } = await lookWith(left);

    expect(reply).toContain("finish:");
    expect(reply).not.toContain("Lately");
    // Nothing is counted for them.
    expect(await results()).toEqual([]);
  });

  it("asks for the number until three tries in a row have ended on a right one, then lets the student go on", async () => {
    const { right, left, cookie, lookWith } = await student(true);
    expect((await lookWith(left)).said).toContain("finish:");

    await lookWith(right);
    await lookWith(right);
    expect((await lookWith(left)).said).toContain("finish:");

    await lookWith(right);
    expect(await results()).toEqual(["right", "right", "right"]);
    expect((await lookWith(left)).said).toBe(FAKE_NEXT);
    expect((await you(right, cookie)).calculations).toEqual({
      rightInARow: 3,
      lastWrong: false,
      goesOnAfter: 3,
    });
  });

  it("starts counting again after a wrong number", async () => {
    const { right, wrong, left, cookie, lookWith } = await student(true);
    await lookWith(right);
    await lookWith(right);
    await lookWith(right);
    await lookWith(wrong);

    expect((await lookWith(left)).said).toContain("finish:");
    expect((await you(right, cookie)).calculations).toMatchObject({ rightInARow: 0, lastWrong: true });

    await lookWith(right);
    await lookWith(right);
    expect((await lookWith(left)).said).toContain("finish:");
    await lookWith(right);
    expect((await lookWith(left)).said).toBe(FAKE_NEXT);
  });

  it("keeps a try that showed a wrong number as wrong, and lets a right one give way to a wrong one", async () => {
    const { right, wrong, lookWith } = await student(true);
    // Put right after the companion pointed at it: what the student reached alone was wrong.
    const first = await lookWith(wrong);
    await lookWith(right, first.id);
    expect(await results()).toEqual(["wrong"]);

    // Right at the first look, and a wrong number further down the page at the second.
    const second = await lookWith(right);
    await lookWith(wrong, second.id);
    expect(await results()).toEqual(["wrong", "wrong"]);
  });

  it("gives the reason when the companion may speak of a slip it has noticed", async () => {
    const slips = setupApp();
    const left = setupApp({ MODEL: "fake:numbers_left" });
    const cookie = await slips.signIn("ada@example.com");
    await remember(slips, cookie, true);
    // Seen in two questions, the one line the fake model knows is one to speak of.
    await said(slips, cookie, await bring(slips, cookie));
    slips.advance(1000);
    await said(slips, cookie, await bring(slips, cookie));

    left.advance(2000);
    expect(await said(left, cookie, await bring(left, cookie))).toBe(FAKE_FINISH_LATELY);
  });

  it("keeps the reply with its try, and leaves nothing to look at on the desk", async () => {
    const { left, lookWith } = await student(true);
    const { id } = await lookWith(left);
    const kept = await testEnv.DB.prepare(`SELECT answer FROM looks WHERE question_id = ?`)
      .bind(id)
      .all<{ answer: string }>();
    expect(kept.results.map((row) => row.answer)).toEqual([
      "finish: The thinking is right. Take this one all the way to a number.",
    ]);
    const row = await testEnv.DB.prepare(`SELECT to_look_at FROM questions WHERE id = ?`)
      .bind(id)
      .first<{ to_look_at: string | null }>();
    expect(row?.to_look_at).toBeNull();
  });

  it("forgets how the calculations came out with everything else it knows", async () => {
    const { right, cookie, lookWith } = await student(true);
    await lookWith(right);
    await lookWith(right);
    expect(await results()).toEqual(["right", "right"]);

    await send(right, cookie, "DELETE", "/you/observations");
    expect(await results()).toEqual([]);

    await lookWith(right);
    await remember(right, cookie, false);
    expect(await results()).toEqual([]);
    expect((await you(right, cookie)).calculations).toBeNull();
  });
});

describe("the two replies in the reply format", () => {
  it("reads each as a reply of its own, about the working", () => {
    expect(shapeOf(parseFeedback(FAKE_NEXT))).toBe("next");
    expect(shapeOf(parseFeedback(FAKE_FINISH_LATELY))).toBe("finish");
    expect(checkFeedback(FAKE_NEXT, 3)).toEqual([]);
    expect(checkFeedback(FAKE_FINISH_LATELY, 3)).toEqual([]);
    // One of them is the whole reply about the working.
    expect(shapeOf(parseFeedback(`${FAKE_NEXT}\ntry: check the unit.`))).toBeNull();
  });

  it("takes the line about the numbers out of what the student is shown", () => {
    const answer = "complete: Nothing I'd change. It all holds.\nnumber: right";
    expect(splitLookAnswer(answer, 0)).toMatchObject({
      reply: "complete: Nothing I'd change. It all holds.",
      noticed: { number: "right", unknown: [] },
    });
    const filter = listLineFilter();
    expect(filter.push(answer) + filter.end()).toBe("complete: Nothing I'd change. It all holds.\n");
    // A note is still the student's, though it starts with the same letter.
    const notes = listLineFilter();
    expect(notes.push("note 2: here\nnumber: wrong\n") + notes.end()).toBe("note 2: here\n");
  });

  it("counts a page as wrong when any of its numbers is", () => {
    expect(splitLookAnswer("number: right\nnumber: wrong\nnumber: right", 0).noticed.number).toBe("wrong");
    expect(splitLookAnswer("good: Fine.\ntry: look.\ndesk: this", 0).noticed.number).toBeNull();
  });
});
