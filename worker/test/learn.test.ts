import { beforeEach, describe, expect, it } from "vitest";
import { emptyDatabase, setupApp } from "./helpers";

/**
 * Learn: exploring a topic, the picture at the end, and the topic's page
 * (docs/milestones.md, step ten; migrations/0018_learn.sql).
 */

beforeEach(emptyDatabase);

type App = ReturnType<typeof setupApp>;

interface Exploration {
  id: string;
  topic: { id: string; name: string };
  total: number;
  asked: { place: number; question: string; options: string[] } | null;
  answered: number;
  picture: { text: string; basis: string[]; at: number; takenDown: boolean } | null;
}

interface Learn {
  suggested: { topic: string; name: string; broughtAt: number }[];
  groups: {
    id: string;
    topics: { id: string; page: boolean; parts: { id: string; page: boolean }[] }[];
  }[];
  pages: { topic: string; name: string; picture: string | null; at: number }[];
}

interface Topic {
  topic: { id: string; name: string };
  picture: { exploration: string; text: string; at: number } | null;
  earlier: { text: string; at: number }[];
  questions: { id: string; title: string | null; broughtAt: number }[];
  written: boolean;
}

const start = (t: App, cookie: string, topic: string) =>
  t.post("/learn/explorations", { topic }, { Cookie: cookie });

/** Explores a topic to its end, picking the first answer each time, and returns the exploration with its picture. */
async function explore(t: App, cookie: string, topic: string): Promise<Exploration> {
  let exploration = (await (await start(t, cookie, topic)).json()) as Exploration;
  while (exploration.asked) {
    const answered = await t.post(
      `/learn/explorations/${exploration.id}/answers`,
      { place: exploration.asked.place, picked: 0, sentence: "because it feels colder" },
      { Cookie: cookie },
    );
    expect(answered.status).toBe(200);
    exploration = (await answered.json()) as Exploration;
  }
  return exploration;
}

const learn = async (t: App, cookie: string) => (await (await t.get("/learn", cookie)).json()) as Learn;
const topicOf = async (t: App, cookie: string, id: string) =>
  (await (await t.get(`/learn/topics/${id}`, cookie)).json()) as Topic;

describe("exploring a topic", () => {
  it("asks one question at a time and ends with a picture that is on the topic's page", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.org");

    const before = await learn(t, cookie);
    expect(before.pages).toEqual([]);
    expect(before.groups).toHaveLength(5);

    const started = (await (await start(t, cookie, "circular-motion")).json()) as Exploration;
    expect(started.topic.name).toBe("Circular motion");
    expect(started.total).toBe(4);
    expect(started.asked?.place).toBe(1);
    expect(started.asked?.options.length).toBeGreaterThanOrEqual(2);
    expect(started.picture).toBeNull();

    // Opening it again gives the same question: nothing is asked twice.
    const again = (await (await t.get(`/learn/explorations/${started.id}`, cookie)).json()) as Exploration;
    expect(again.asked).toEqual(started.asked);

    const second = (await (
      await t.post(`/learn/explorations/${started.id}/answers`, { place: 1, picked: 2 }, { Cookie: cookie })
    ).json()) as Exploration;
    expect(second.asked?.place).toBe(2);
    expect(second.answered).toBe(1);

    const done = await explore(t, cookie, "circular-motion");
    expect(done.asked).toBeNull();
    expect(done.answered).toBe(4);
    expect(done.picture?.text).toContain("straight line");
    expect(done.picture?.basis.length).toBeGreaterThan(0);

    const after = await learn(t, cookie);
    expect(after.pages.map((page) => page.topic)).toEqual(["circular-motion"]);
    expect(after.pages[0]?.picture).toBe(done.picture?.text);
    const forces = after.groups[0]?.topics.find((topic) => topic.id === "forces-and-momentum");
    expect(forces?.page).toBe(false);
    expect(forces?.parts.find((part) => part.id === "circular-motion")?.page).toBe(true);

    const page = await topicOf(t, cookie, "circular-motion");
    expect(page.picture?.exploration).toBe(done.id);
    expect(page.earlier).toEqual([]);
  });

  it("puts the picture before under the earlier ones when the topic is explored again", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.org");
    const first = await explore(t, cookie, "gas-laws");
    t.advance(60_000);
    const second = await explore(t, cookie, "gas-laws");
    // The fake model gives a different picture once it is told of the one before.
    expect(second.picture?.text).not.toBe(first.picture?.text);

    const page = await topicOf(t, cookie, "gas-laws");
    expect(page.picture?.exploration).toBe(second.id);
    expect(page.earlier.map((each) => each.text)).toEqual([first.picture?.text]);
  });

  it("takes a picture off the page when the student says it is not how they think", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.org");
    const done = await explore(t, cookie, "kinematics");

    const taken = await t.request(`/learn/explorations/${done.id}/picture`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    expect(taken.status).toBe(200);

    const shown = (await (await t.get(`/learn/explorations/${done.id}`, cookie)).json()) as Exploration;
    expect(shown.picture?.takenDown).toBe(true);
    expect((await topicOf(t, cookie, "kinematics")).picture).toBeNull();
    // With nothing else on it, the topic has no page.
    expect((await learn(t, cookie)).pages).toEqual([]);
  });

  it("keeps what the student writes on a topic's page", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.org");
    expect((await t.get("/learn/topics/fission/page", cookie)).status).toBe(204);

    const saved = await t.request("/learn/topics/fission/page", {
      method: "PUT",
      headers: { Cookie: cookie },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(saved.status).toBe(200);
    const read = await t.get("/learn/topics/fission/page", cookie);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect((await topicOf(t, cookie, "fission")).written).toBe(true);
    expect((await learn(t, cookie)).pages.map((page) => page.topic)).toEqual(["fission"]);

    expect((await t.get("/learn/topics/no-such-topic", cookie)).status).toBe(404);
  });

  it("stops at the day's limit of explorations, and uses up none of the day's looks", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.org");
    for (let count = 0; count < 10; count++) {
      expect((await start(t, cookie, "kinematics")).status).toBe(200);
    }
    const refused = await start(t, cookie, "kinematics");
    expect(refused.status).toBe(429);
    expect(((await refused.json()) as { error: string }).error).toBe("enough_today");

    // The next day there is room again.
    t.advance(24 * 60 * 60 * 1000);
    expect((await start(t, cookie, "kinematics")).status).toBe(200);
  });

  it("does not count an exploration whose first question could not be written", async () => {
    const failing = setupApp({ MODEL: "fake:fail" });
    const cookie = await failing.signIn("ada@example.org");
    expect((await start(failing, cookie, "kinematics")).status).toBe(502);
    expect((await learn(failing, cookie)).pages).toEqual([]);
    // The same student, with a model that answers: all ten of the day are still there.
    const t = setupApp();
    for (let count = 0; count < 10; count++) {
      expect((await start(t, cookie, "kinematics")).status).toBe(200);
    }
  });

  it("takes the pictures down with everything else the companion knows", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.org");
    await explore(t, cookie, "kinematics");
    await t.request("/learn/topics/kinematics/page", {
      method: "PUT",
      headers: { Cookie: cookie },
      body: new Uint8Array([1, 2, 3]),
    });

    await t.request("/you/observations", { method: "DELETE", headers: { Cookie: cookie } });

    const page = await topicOf(t, cookie, "kinematics");
    expect(page.picture).toBeNull();
    // What the student wrote is theirs and stays.
    expect(page.written).toBe(true);
  });

  it("is the student's own", async () => {
    const t = setupApp();
    const ada = await t.signIn("ada@example.org");
    const bob = await t.signIn("bob@example.org");
    const done = await explore(t, ada, "kinematics");
    expect((await t.get(`/learn/explorations/${done.id}`, bob)).status).toBe(404);
    expect((await topicOf(t, bob, "kinematics")).picture).toBeNull();
    expect((await t.get("/learn")).status).toBe(401);
  });
});

describe("the topic a brought question is on", () => {
  // The first bytes are what make a file a JPEG or a PNG; the rest is filler.
  const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const page = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

  it("is read with its parts, suggested once the companion points at something, and listed on the topic's page", async () => {
    const t = setupApp();
    const cookie = await t.signIn("ada@example.org");
    const brought = await t.request("/questions", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
      body: photo,
    });
    const { id } = (await brought.json()) as { id: string };

    // The fake model reads two parts, each on a topic of its own.
    const question = (await (await t.get(`/questions/${id}`, cookie)).json()) as {
      topics: Record<string, string>;
      onPart: string | null;
    };
    expect(question.topics).toEqual({ "(a)": "newtons-laws", "(b)": "work-energy-and-power" });
    expect((await learn(t, cookie)).suggested).toEqual([]);

    // The companion points at something while the student is on (b).
    t.advance(60_000);
    const form = new FormData();
    form.set("page", new Blob([page], { type: "image/png" }), "page.png");
    form.set("part", "(b)");
    const looked = await t.request(`/questions/${id}/look`, {
      method: "POST",
      headers: { Cookie: cookie },
      body: form,
    });
    expect(looked.status).toBe(200);
    await looked.text();

    const after = (await (await t.get(`/questions/${id}`, cookie)).json()) as { onPart: string | null };
    expect(after.onPart).toBe("(b)");
    expect((await learn(t, cookie)).suggested.map((each) => [each.topic, each.name])).toEqual([
      ["work-energy-and-power", "Work, energy and power"],
    ]);

    // A wider topic's page lists a question on a narrower topic inside it.
    expect((await topicOf(t, cookie, "forces-and-momentum")).questions.map((each) => each.id)).toEqual([id]);
    expect((await topicOf(t, cookie, "work-energy-and-power")).questions).toEqual([
      { id, title: "Block on a rough incline", broughtAt: expect.any(Number) },
    ]);
    expect((await topicOf(t, cookie, "fission")).questions).toEqual([]);

    // Once the student has explored the topic since, it is no longer suggested.
    t.advance(60_000);
    await explore(t, cookie, "work-energy-and-power");
    expect((await learn(t, cookie)).suggested).toEqual([]);
  });
});
