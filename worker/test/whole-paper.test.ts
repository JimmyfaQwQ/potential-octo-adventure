import { beforeEach, describe, expect, it } from "vitest";
import { readReview, reviewRequest } from "../src/app/review";
import { emptyDatabase, setupApp } from "./helpers";

/**
 * A whole paper worked straight through, and the companion's review of it
 * (docs/milestones.md, step nine; migrations/0017_whole_paper.sql).
 */

beforeEach(emptyDatabase);

// The first bytes are what make a file a JPEG or a PNG; the rest is filler.
const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, fill, fill, fill, fill]);
const page = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

type App = ReturnType<typeof setupApp>;

interface Paper {
  way: string | null;
  sitting: { place: number } | null;
  doneAt: number | null;
  kept: { id: string; position: number; written: boolean; flagged: boolean; looked: boolean }[];
  review: {
    whole: { kind: string; text?: string };
    look: { place: number; kind: string; text: string }[];
    rest: { places: number[]; text: string }[];
  } | null;
}

/** A kept paper of three questions, and the ids of the questions in its order. */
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
  await t.post(`/papers/${id}/keep`, { name: "Paper", questions: 3 }, { Cookie: cookie });
  return { id, questions };
}

const paper = async (t: App, cookie: string, id: string) =>
  (await (await t.get(`/papers/${id}`, cookie)).json()) as Paper;

const write = (t: App, cookie: string, questionId: string) =>
  t.request(`/questions/${questionId}/page`, {
    method: "PUT",
    headers: { Cookie: cookie },
    body: new Uint8Array([1, 2, 3]),
  });

const look = async (t: App, cookie: string, questionId: string) => {
  const response = await t.request(`/questions/${questionId}/look`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: page,
  });
  expect(response.status).toBe(200);
  await response.text();
};

describe("a paper worked straight through", () => {
  it("asks once what to do with a kept paper, and keeps the answer", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const { id } = await paperOf(t, ada);
    expect(await paper(t, ada, id)).toMatchObject({ way: null, sitting: null, review: null });

    expect((await t.post(`/papers/${id}/way`, { way: "sideways" }, { Cookie: ada })).status).toBe(400);
    const chosen = await t.post(`/papers/${id}/way`, { way: "through" }, { Cookie: ada });
    expect(await chosen.json()).toMatchObject({ way: "through", sitting: { place: 1 }, doneAt: null });

    // Another student's paper answers as one that does not exist.
    const bob = await t.signIn("bob@example.com");
    expect((await t.post(`/papers/${id}/way`, { way: "steps" }, { Cookie: bob })).status).toBe(404);
  });

  it("tells a question's page of the sitting: the paper's questions, which have working, which are flagged", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const { id, questions } = await paperOf(t, ada);
    const [first, second] = questions as [string, string, string];

    // Not straight through: an ordinary question.
    const before = (await (await t.get(`/questions/${second}`, ada)).json()) as {
      sitting: unknown;
      checkIn: boolean;
    };
    expect(before.sitting).toBeNull();
    expect(before.checkIn).toBe(true);

    await t.post(`/papers/${id}/way`, { way: "through" }, { Cookie: ada });
    await write(t, ada, first);
    await t.request(`/questions/${second}/flag`, {
      method: "PUT",
      headers: { Cookie: ada, "Content-Type": "application/json" },
      body: JSON.stringify({ flagged: true }),
    });
    const told = (await (await t.get(`/questions/${second}`, ada)).json()) as {
      sitting: unknown;
      checkIn: boolean;
    };
    // The companion says nothing until the student is done.
    expect(told.checkIn).toBe(false);
    expect(told.sitting).toMatchObject({
      place: 2,
      flagged: true,
      questions: [
        { id: first, place: 1, written: true, flagged: false },
        { id: second, place: 2, written: false, flagged: true },
        { place: 3, written: false, flagged: false },
      ],
    });

    // The place that was open last is where the student is put back.
    expect((await t.post(`/papers/${id}/place`, { place: 2 }, { Cookie: ada })).status).toBe(200);
    expect((await paper(t, ada, id)).sitting).toEqual({ place: 2 });
  });

  it("ends the quiet with I'm done, and writes the review from the replies", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const { id, questions } = await paperOf(t, ada);
    const [first, second] = questions as [string, string, string];
    await t.post(`/papers/${id}/way`, { way: "through" }, { Cookie: ada });

    // Before the student is done there is no review to ask for.
    expect((await t.post(`/papers/${id}/review`, {}, { Cookie: ada })).status).toBe(409);

    await write(t, ada, first);
    await write(t, ada, second);
    const done = (await (await t.post(`/papers/${id}/done`, {}, { Cookie: ada })).json()) as Paper;
    expect(done.sitting).toBeNull();
    expect(done.doneAt).not.toBeNull();
    // The questions are ordinary questions again.
    const after = (await (await t.get(`/questions/${first}`, ada)).json()) as { sitting: unknown };
    expect(after.sitting).toBeNull();

    // Nothing has been read yet: there is nothing to write a review from.
    expect((await t.post(`/papers/${id}/review`, {}, { Cookie: ada })).status).toBe(409);

    // The companion looks at one of the two questions with working; the other it did not get to.
    await look(t, ada, first);
    expect((await paper(t, ada, id)).kept.map((question) => question.looked)).toEqual([true, false, false]);

    const reviewed = await t.post(`/papers/${id}/review`, {}, { Cookie: ada });
    expect(reviewed.status).toBe(200);
    const { review } = (await reviewed.json()) as Paper;
    // The fake model's look gives something to try, so that question is picked out.
    expect(review?.whole).toEqual({ kind: "mostly", text: "the units when you put numbers in" });
    expect(review?.look.map((each) => each.place)).toEqual([1]);
    expect(review?.rest).toEqual([
      { places: [2], text: "I didn't get to read this one." },
      { places: [3], text: "left blank." },
    ]);

    // The review is kept: asking again returns it without another call to the model.
    const calls = async () => (await (await t.get(`/papers/${id}`, ada)).json()) as Paper;
    expect((await calls()).review).toEqual(review);
    const again = await t.post(`/papers/${id}/review`, {}, { Cookie: ada });
    expect(((await again.json()) as Paper).review).toEqual(review);
  });
});

describe("a paper saved for a mock", () => {
  const onDesk = async (t: App, cookie: string) =>
    ((await (await t.get("/papers", cookie)).json()) as { papers: { savedForMock: boolean }[] }).papers;

  /** How many of the student's questions a topic's page names. The fake model reads one on Newton's laws in each. */
  const onTopic = async (t: App, cookie: string) =>
    ((await (await t.get("/learn/topics/newtons-laws", cookie)).json()) as { questions: unknown[] }).questions
      .length;

  it("tells nothing of its questions until it is opened, and opening it starts it straight through", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.com");
    const { id } = await paperOf(t, ada);
    expect((await onDesk(t, ada))[0]?.savedForMock).toBe(false);
    expect(await onTopic(t, ada)).toBe(3);

    const saved = await t.post(`/papers/${id}/way`, { way: "mock" }, { Cookie: ada });
    expect(await saved.json()).toMatchObject({ way: "mock", kept: [], sitting: null });
    expect(await paper(t, ada, id)).toMatchObject({ way: "mock", kept: [] });
    expect((await onDesk(t, ada))[0]?.savedForMock).toBe(true);
    expect(await onTopic(t, ada)).toBe(0);

    const opened = await t.post(`/papers/${id}/way`, { way: "through" }, { Cookie: ada });
    const after = (await opened.json()) as Paper;
    expect(after).toMatchObject({ way: "through", sitting: { place: 1 } });
    expect(after.kept).toHaveLength(3);
    expect(await onTopic(t, ada)).toBe(3);
    expect((await onDesk(t, ada))[0]?.savedForMock).toBe(false);

    // It has been seen: it cannot be put away as unseen again.
    expect((await t.post(`/papers/${id}/way`, { way: "mock" }, { Cookie: ada })).status).toBe(409);
    expect((await paper(t, ada, id)).way).toBe("through");
  });
});

describe("reading a review", () => {
  const places = [1, 2, 3, 4];

  it("reads the three kinds of line", () => {
    const { review, problems } = readReview(
      [
        "closer: the direction of a field.",
        "look Q3: Field direction | Try the arrow at P again for a negative test charge.",
        "rest Q1 Q2: nothing I'd change.",
        "rest Q4: left blank.",
      ].join("\n"),
      places,
    );
    expect(problems).toEqual([]);
    expect(review).toEqual({
      // The full stop is the page's to write.
      whole: { kind: "closer", text: "the direction of a field" },
      look: [
        { place: 3, kind: "Field direction", text: "Try the arrow at P again for a negative test charge." },
      ],
      rest: [
        { places: [1, 2], text: "nothing I'd change." },
        { places: [4], text: "left blank." },
      ],
    });
  });

  it("does not show an answer without a line about the whole paper, or with a line it cannot place", () => {
    expect(readReview("rest Q1 Q2 Q3 Q4: nothing I'd change.", places).review).toBeNull();
    expect(readReview("all_good:\nrest Q1 Q2 Q3 Q9: nothing I'd change.", places).review).toBeNull();
    expect(readReview("all_good:\nYou did well.", places).review).toBeNull();
  });

  it("shows an answer that leaves a question out, and says so", () => {
    const { review, problems } = readReview("all_good:\nrest Q1 Q2 Q3: nothing I'd change.", places);
    expect(review?.whole).toEqual({ kind: "good" });
    expect(problems).toEqual(["Q4 is not spoken of."]);
  });

  it("keeps the topic named for an idea when a question of the paper is on it", () => {
    const answer = [
      "closer: the direction of a field",
      "topic: electric-and-magnetic-fields",
      "look Q3: Field direction | Try the arrow at P again for a negative test charge.",
      "rest Q1 Q2 Q4: nothing I'd change.",
    ].join("\n");
    const named = readReview(answer, places, ["kinematics", "electric-and-magnetic-fields"]);
    expect(named.problems).toEqual([]);
    expect(named.review?.whole).toEqual({
      kind: "closer",
      text: "the direction of a field",
      topic: "electric-and-magnetic-fields",
    });

    // A topic no question is on is left out, and the review is still shown without the offer.
    const elsewhere = readReview(answer, places, ["kinematics"]);
    expect(elsewhere.review?.whole).toEqual({ kind: "closer", text: "the direction of a field" });
    expect(elsewhere.problems).toHaveLength(1);

    // A slip is not an idea to explore: a topic after `mostly:` is not kept.
    const slip = readReview(answer.replace("closer:", "mostly:"), places, ["electric-and-magnetic-fields"]);
    expect(slip.review?.whole).toEqual({ kind: "mostly", text: "the direction of a field" });
  });

  it("tells the companion which topic each question is on", () => {
    const request = reviewRequest("the instructions", [
      {
        place: 1,
        title: "Field between two charges",
        flagged: false,
        topics: [{ id: "electric-and-magnetic-fields", name: "Electric and magnetic fields" }],
        working: "blank",
      },
      {
        place: 2,
        title: "Block on a rough incline",
        flagged: false,
        topics: [
          { id: "newtons-laws", name: "Newton's laws" },
          { id: "work-energy-and-power", name: "Work, energy and power" },
        ],
        working: "blank",
      },
      { place: 3, title: null, flagged: false, topics: [], working: "blank" },
    ]);
    const [text] = request.content.flatMap((part) => (part.type === "text" ? [part.text] : []));
    expect(text).toContain(
      'Q1, "Field between two charges"\nTopic: Electric and magnetic fields (electric-and-magnetic-fields)\n',
    );
    expect(text).toContain(
      "Topics of its parts: Newton's laws (newtons-laws); Work, energy and power (work-energy-and-power)",
    );
    expect(text).toContain("Q3\nThe student wrote nothing for it.");
  });
});

describe("the review's offer to explore an idea", () => {
  it("is put away with Not now", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.org");
    const bob = await t.signIn("bob@example.org");
    const made = await t.post("/papers", { pages: 1 }, { Cookie: ada });
    const { id } = (await made.json()) as { id: string };

    expect(((await (await t.get(`/papers/${id}`, ada)).json()) as { helpPutAway: boolean }).helpPutAway).toBe(
      false,
    );
    expect((await t.post(`/papers/${id}/review/not-now`, {}, { Cookie: bob })).status).toBe(404);
    expect((await t.post(`/papers/${id}/review/not-now`, {}, { Cookie: ada })).status).toBe(200);
    expect(((await (await t.get(`/papers/${id}`, ada)).json()) as { helpPutAway: boolean }).helpPutAway).toBe(
      true,
    );
  });
});
