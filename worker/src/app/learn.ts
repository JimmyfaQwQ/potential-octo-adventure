import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import type { Database, FileStore } from "../ports";
import { findTopic, topicsWithin } from "../syllabus";
import { requireSession, type SessionEnv } from "./auth";
import {
  type ExploreTurn,
  type Exploring,
  pictureRequest,
  questionRequest,
  readAsked,
  readPicture,
} from "./explore";
import { localDay, type ModelEntry } from "./model-entry";
import { remembersOf, shownOf, storedOf } from "./notice-store";
import { storedTopics } from "./question-topics";

/**
 * Learn: the syllabus, exploring a topic, and the topic's page
 * (docs/milestones.md, step ten; docs/spec.md, "学习板块" and "探一探"; boards:
 * Learn, Syllabus, ExploreText, ExploreEnd, Topic).
 *
 * An exploration is a few questions, each written by the companion when the
 * one before it is answered (./explore.ts). After the last answer it writes
 * how the student pictures the topic. That picture is on the topic's page
 * from the moment it is given, and the student can take it down ("That's
 * not how I think about it"). A topic has a page once it has a picture that
 * stands, or once the student has written on it.
 *
 * Since step eleven a question the student brought is read with the topic
 * each of its parts is on (./parts.ts). The Learn page suggests the topics
 * the companion lately pointed at something in, and a topic's page lists
 * the questions brought on it.
 *
 * Everything here is the signed-in student's own: no route takes a user id.
 */

export interface LearnDeps {
  db: Database;
  files: FileStore;
  entry: ModelEntry;
  /** companion/explore.md, whole. */
  exploreInstructions: string;
  config: Config;
  now: () => Date;
}

interface ExplorationRow {
  id: string;
  topic: string;
  total: number;
  picture: string | null;
  basis: string | null;
  pictured_at: number | null;
  taken_down_at: number | null;
}

interface TurnRow {
  place: number;
  question: string;
  options: string;
  picked: number | null;
  sentence: string | null;
}

const startRequest = z.object({ topic: z.string().max(80) });
const answerRequest = z.object({
  place: z.number().int().min(1),
  picked: z.number().int().min(0),
  sentence: z.string().max(300).optional(),
});

/** Where a topic's page of ink is kept. */
const topicPageKey = (userId: string, topic: string) => `users/${userId}/topics/${topic}/page`;

/** A day as the companion is told of it: "7 December". */
function dayInWords(at: number, timezone: string): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "long" }).format(new Date(at));
  try {
    return format(timezone);
  } catch {
    return format("UTC");
  }
}

export function createLearnRoutes({ db, files, entry, exploreInstructions, config, now }: LearnDeps) {
  const { syllabus } = config;

  const find = async (userId: string, id: string) =>
    (
      await db.query<ExplorationRow>(
        `SELECT id, topic, total, picture, basis, pictured_at, taken_down_at
         FROM explorations WHERE id = ? AND user_id = ?`,
        [id, userId],
      )
    ).rows[0] ?? null;

  const turnsOf = async (id: string) =>
    (
      await db.query<TurnRow>(
        `SELECT place, question, options, picked, sentence
         FROM exploration_turns WHERE exploration_id = ? ORDER BY place`,
        [id],
      )
    ).rows;

  /** An exploration as the page is told of it: the question that waits for an answer, or the picture. */
  async function describe(row: ExplorationRow) {
    const turns = await turnsOf(row.id);
    const waiting = turns.find((turn) => turn.picked === null);
    return {
      id: row.id,
      topic: { id: row.topic, name: findTopic(syllabus, row.topic)?.name ?? row.topic },
      total: row.total,
      /** The question the student is on. Null once the last one is answered. */
      asked: waiting
        ? {
            place: waiting.place,
            question: waiting.question,
            options: JSON.parse(waiting.options) as string[],
          }
        : null,
      /** How many questions have been answered. */
      answered: turns.filter((turn) => turn.picked !== null).length,
      picture:
        row.picture !== null && row.pictured_at !== null
          ? {
              text: row.picture,
              basis: JSON.parse(row.basis ?? "[]") as string[],
              at: row.pictured_at,
              takenDown: row.taken_down_at !== null,
            }
          : null,
    };
  }

  /** The pictures of a topic that stand, the latest first. */
  const standing = async (userId: string, topic: string) =>
    (
      await db.query<{ id: string; picture: string; pictured_at: number }>(
        `SELECT id, picture, pictured_at FROM explorations
         WHERE user_id = ? AND topic = ? AND picture IS NOT NULL AND taken_down_at IS NULL
         ORDER BY pictured_at DESC`,
        [userId, topic],
      )
    ).rows;

  /** What the companion is told when it writes the next question or the picture. */
  async function exploringOf(
    user: { userId: string; timezone: string },
    row: ExplorationRow,
    turns: TurnRow[],
  ): Promise<Exploring> {
    const topic = findTopic(syllabus, row.topic);
    // The last picture that stands, from an exploration before this one.
    const last = (await standing(user.userId, row.topic)).find((each) => each.id !== row.id);
    // For a student who asked to be remembered: the habits the companion may speak of, the most lately seen first.
    const noticed = (await remembersOf(db, user.userId))
      ? shownOf(await storedOf(db, user.userId), config.noticing, now())
          .filter((each) => !each.fading)
          .map((each) => ({ text: each.text, at: Math.max(0, ...each.evidence.map((entry) => entry.at)) }))
          .sort((a, b) => b.at - a.at)
          .slice(0, config.noticing.spokenAtMost)
          .map((each) => each.text)
      : [];
    return {
      topic: {
        name: topic?.name ?? row.topic,
        within: topic?.within ?? [],
        higher: topic?.higher ?? false,
      },
      total: row.total,
      turns: turns.flatMap((turn): ExploreTurn[] =>
        turn.picked === null
          ? []
          : [
              {
                question: turn.question,
                options: JSON.parse(turn.options) as string[],
                picked: turn.picked,
                sentence: turn.sentence,
              },
            ],
      ),
      last: last ? { picture: last.picture, when: dayInWords(last.pictured_at, user.timezone) } : null,
      noticed,
    };
  }

  /** Asks the companion and returns its whole answer. Throws when it fails or the answer cannot be shown. */
  async function ask(
    user: { userId: string; timezone: string },
    purpose: "explore" | "picture",
    exploring: Exploring,
    signal: AbortSignal,
  ): Promise<string> {
    let answer = "";
    for await (const event of entry.stream(user, {
      purpose,
      prepared: false,
      request:
        purpose === "explore"
          ? questionRequest(exploreInstructions, exploring)
          : pictureRequest(exploreInstructions, exploring),
      signal,
      accept: (whole) =>
        purpose === "explore" ? readAsked(whole).asked !== null : readPicture(whole).picture !== null,
    })) {
      if (event.type === "text") answer += event.text;
    }
    return answer;
  }

  /**
   * Has the companion write what comes next for an exploration: the next
   * question while there are questions left, the picture after the last
   * answer. Nothing happens when a question is waiting or the picture is
   * there, so asking twice is safe.
   */
  async function goOn(user: { userId: string; timezone: string }, row: ExplorationRow, signal: AbortSignal) {
    const turns = await turnsOf(row.id);
    if (row.picture !== null || turns.some((turn) => turn.picked === null)) return;
    const exploring = await exploringOf(user, row, turns);
    if (turns.length < row.total) {
      const asked = readAsked(await ask(user, "explore", exploring, signal)).asked;
      if (!asked) throw new Error("The question cannot be shown.");
      await db.query(
        `INSERT OR IGNORE INTO exploration_turns (exploration_id, place, question, options)
         VALUES (?, ?, ?, ?)`,
        [row.id, turns.length + 1, asked.question, JSON.stringify(asked.options)],
      );
      return;
    }
    const picture = readPicture(await ask(user, "picture", exploring, signal)).picture;
    if (!picture) throw new Error("The picture cannot be shown.");
    await db.query(
      `UPDATE explorations SET picture = ?, basis = ?, pictured_at = ? WHERE id = ? AND picture IS NULL`,
      [picture.text, JSON.stringify(picture.basis), now().getTime(), row.id],
    );
  }

  return (
    new Hono<SessionEnv>()
      .use(requireSession({ db, now }))

      // The Learn page and the syllabus: every topic with whether the
      // student has a page for it, and their pages, the latest first, each
      // with the picture that stands on it.
      .get("/", async (c) => {
        const userId = c.var.user.userId;
        const [pictures, written, pointed, explored] = await Promise.all([
          db.query<{ topic: string; picture: string; pictured_at: number }>(
            `SELECT topic, picture, pictured_at FROM explorations
             WHERE user_id = ? AND picture IS NOT NULL AND taken_down_at IS NULL
             ORDER BY pictured_at DESC`,
            [userId],
          ),
          db.query<{ topic: string; written_at: number }>(
            `SELECT topic, written_at FROM topic_pages WHERE user_id = ?`,
            [userId],
          ),
          // The questions the companion pointed at something in, the latest first.
          db.query<{ pointed_topic: string; pointed_at: number; created_at: number }>(
            `SELECT pointed_topic, pointed_at, created_at FROM questions
             WHERE user_id = ? AND pointed_topic IS NOT NULL AND pointed_at IS NOT NULL
             ORDER BY pointed_at DESC`,
            [userId],
          ),
          // When the student last finished exploring each topic.
          db.query<{ topic: string; at: number }>(
            `SELECT topic, MAX(pictured_at) AS at FROM explorations
             WHERE user_id = ? AND pictured_at IS NOT NULL GROUP BY topic`,
            [userId],
          ),
        ]);
        // A topic is suggested once, by the latest question that points to
        // it, until the student has explored it since.
        const exploredAt = new Map(explored.rows.map((row) => [row.topic, row.at]));
        const suggested: { topic: string; name: string; broughtAt: number }[] = [];
        for (const row of pointed.rows) {
          const found = findTopic(syllabus, row.pointed_topic);
          if (!found || suggested.some((each) => each.topic === found.id)) continue;
          if ((exploredAt.get(found.id) ?? 0) > row.pointed_at) continue;
          suggested.push({ topic: found.id, name: found.name, broughtAt: row.created_at });
        }
        const pages = new Map<string, { picture: string | null; at: number }>();
        for (const row of pictures.rows) {
          // The first row of a topic is its latest picture.
          if (!pages.has(row.topic)) pages.set(row.topic, { picture: row.picture, at: row.pictured_at });
        }
        for (const row of written.rows) {
          const page = pages.get(row.topic);
          if (page) page.at = Math.max(page.at, row.written_at);
          else pages.set(row.topic, { picture: null, at: row.written_at });
        }
        return c.json({
          /** Topics from questions the student brought (board: Learn, "What do you want to look at?"). */
          suggested: suggested.slice(0, config.learn.suggestedTopics),
          groups: syllabus.map((group) => ({
            id: group.id,
            name: group.name,
            topics: group.topics.map((topic) => ({
              id: topic.id,
              name: topic.name,
              higher: topic.higher === true,
              page: pages.has(topic.id),
              parts: (topic.parts ?? []).map((part) => ({
                id: part.id,
                name: part.name,
                page: pages.has(part.id),
              })),
            })),
          })),
          pages: [...pages]
            .filter(([topic]) => findTopic(syllabus, topic) !== null)
            .map(([topic, page]) => ({
              topic,
              name: findTopic(syllabus, topic)?.name ?? topic,
              picture: page.picture,
              at: page.at,
            }))
            .sort((a, b) => b.at - a.at),
        });
      })

      // Starting an exploration: the companion writes its first question.
      // A day has a limit of explorations, said by the site when reached.
      .post(
        "/explorations",
        zValidator("json", startRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const user = c.var.user;
          const topic = findTopic(syllabus, c.req.valid("json").topic);
          if (!topic) return c.json({ error: "not_found" as const }, 404);
          const id = crypto.randomUUID();
          const day = localDay(now(), user.timezone);
          // The check and the row are one statement, so two taps arriving together cannot both take the last one of the day.
          const started = await db.query(
            `INSERT INTO explorations (id, user_id, topic, total, day, started_at)
             SELECT ?, ?, ?, ?, ?, ?
             WHERE (SELECT COUNT(*) FROM explorations WHERE user_id = ? AND day = ?) < ?`,
            [
              id,
              user.userId,
              topic.id,
              config.learn.questionsPerExploration,
              day,
              now().getTime(),
              user.userId,
              day,
              config.learn.explorationsPerDay,
            ],
          );
          if (started.changes === 0) {
            return c.json({ error: "enough_today" as const, limit: config.learn.explorationsPerDay }, 429);
          }
          const row = await find(user.userId, id);
          if (!row) return c.json({ error: "not_found" as const }, 404);
          try {
            await goOn(user, row, c.req.raw.signal);
          } catch (error) {
            // An exploration that never got its first question is not one: it does not count toward the day.
            console.error("an exploration could not be started", id, error);
            await db.query(`DELETE FROM explorations WHERE id = ?`, [id]);
            return c.json({ error: "read_failed" as const }, 502);
          }
          return c.json(await describe(row));
        },
      )

      .get("/explorations/:id", async (c) => {
        const row = await find(c.var.user.userId, c.req.param("id"));
        if (!row) return c.json({ error: "not_found" as const }, 404);
        return c.json(await describe(row));
      })

      // The student's answer to the question they are on. The answer is kept
      // first; then the companion writes the next question, or the picture.
      // When that fails the answer stays, and sending it again only asks the
      // companion again.
      .post(
        "/explorations/:id/answers",
        zValidator("json", answerRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const user = c.var.user;
          const row = await find(user.userId, c.req.param("id"));
          if (!row) return c.json({ error: "not_found" as const }, 404);
          const { place, picked, sentence } = c.req.valid("json");
          const turn = (await turnsOf(row.id)).find((each) => each.place === place);
          if (!turn) return c.json({ error: "not_found" as const }, 404);
          if (picked >= (JSON.parse(turn.options) as string[]).length) {
            return c.json({ error: "bad_request" as const }, 400);
          }
          await db.query(
            `UPDATE exploration_turns SET picked = ?, sentence = ?
             WHERE exploration_id = ? AND place = ? AND picked IS NULL`,
            [picked, sentence?.trim() || null, row.id, place],
          );
          try {
            await goOn(user, row, c.req.raw.signal);
          } catch (error) {
            console.error("an exploration could not go on", row.id, error);
            return c.json({ error: "read_failed" as const }, 502);
          }
          const after = await find(user.userId, row.id);
          return c.json(await describe(after ?? row));
        },
      )

      // "That's not how I think about it": the picture is off the page.
      .delete("/explorations/:id/picture", async (c) => {
        const taken = await db.query(
          `UPDATE explorations SET taken_down_at = ?
           WHERE id = ? AND user_id = ? AND picture IS NOT NULL AND taken_down_at IS NULL`,
          [now().getTime(), c.req.param("id"), c.var.user.userId],
        );
        if (taken.changes === 0 && !(await find(c.var.user.userId, c.req.param("id")))) {
          return c.json({ error: "not_found" as const }, 404);
        }
        return c.json({ ok: true as const });
      })

      // A topic's page: the picture that stands on it now, the ones before it,
      // and the questions the student brought on the topic or on a narrower
      // one inside it, the latest first.
      .get("/topics/:topic", async (c) => {
        const userId = c.var.user.userId;
        const topic = findTopic(syllabus, c.req.param("topic"));
        if (!topic) return c.json({ error: "not_found" as const }, 404);
        const [pictures, written, brought] = await Promise.all([
          standing(userId, topic.id),
          db.query(`SELECT 1 FROM topic_pages WHERE user_id = ? AND topic = ?`, [userId, topic.id]),
          db.query<{ id: string; title: string | null; created_at: number; topics: string }>(
            // A paper saved for a mock is unseen, so its questions are not named here.
            `SELECT id, title, created_at, topics FROM questions
             WHERE user_id = ? AND topics IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM papers WHERE papers.id = questions.paper_id AND papers.way = 'mock')
             ORDER BY created_at DESC, id`,
            [userId],
          ),
        ]);
        const within = new Set(topicsWithin(syllabus, topic.id));
        const [latest, ...before] = pictures;
        return c.json({
          topic: { id: topic.id, name: topic.name },
          picture: latest ? { exploration: latest.id, text: latest.picture, at: latest.pictured_at } : null,
          earlier: before.map((each) => ({ text: each.picture, at: each.pictured_at })),
          questions: brought.rows
            .filter((row) => Object.values(storedTopics(row.topics)).some((id) => within.has(id)))
            .map((row) => ({ id: row.id, title: row.title, broughtAt: row.created_at })),
          written: written.rows.length > 0,
        });
      })

      // What the student wrote on a topic's page, kept like a question's page.
      .get("/topics/:topic/page", async (c) => {
        const topic = findTopic(syllabus, c.req.param("topic"));
        if (!topic) return c.json({ error: "not_found" as const }, 404);
        const file = await files.get(topicPageKey(c.var.user.userId, topic.id));
        // Nothing written yet is an ordinary state, not an error.
        if (!file) return c.body(null, 204);
        return new Response(file.body, {
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(file.size),
            "Cache-Control": "no-store",
          },
        });
      })

      .put("/topics/:topic/page", async (c) => {
        const userId = c.var.user.userId;
        const topic = findTopic(syllabus, c.req.param("topic"));
        if (!topic) return c.json({ error: "not_found" as const }, 404);
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        if (bytes.length === 0) return c.json({ error: "empty" as const }, 400);
        if (bytes.length > config.upload.maxPageBytes) {
          return c.json({ error: "too_large" as const, maxBytes: config.upload.maxPageBytes }, 413);
        }
        await files.put(topicPageKey(userId, topic.id), bytes, {
          contentType: "application/octet-stream",
          size: bytes.length,
        });
        await db.query(
          `INSERT INTO topic_pages (user_id, topic, written_at) VALUES (?, ?, ?)
           ON CONFLICT (user_id, topic) DO UPDATE SET written_at = excluded.written_at`,
          [userId, topic.id, now().getTime()],
        );
        return c.json({ ok: true as const });
      })
  );
}

/**
 * "Delete everything you know about me" takes the pictures down too: a
 * picture is something the companion knows about the student
 * (docs/decisions.md, 2026-12-20). What the student wrote on their pages
 * is theirs and stays.
 */
export async function forgetPictures(db: Database, userId: string) {
  await db.query(`DELETE FROM explorations WHERE user_id = ?`, [userId]);
}
