import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import type { Database, FileStore, JobQueue } from "../ports";
import { findTopic } from "../syllabus";
import { requireSession, type SessionEnv } from "./auth";
import type { Cut } from "./cut";
import type { ModelEntry } from "./model-entry";
import { askTurns, MAX_SMALL_BYTES, readPageUpload, takePages } from "./pages-in";
import { storedTopics } from "./question-topics";
import { sniff } from "./questions";
import { type ReviewQuestion, readReview, reviewRequest } from "./review";
import { schemeKeysOf, schemeOfPaper } from "./scheme-store";
import { backOnDesk, pageKey as inkKey, LOOKED, READ_BEFORE, tryKeys } from "./tries-store";

/**
 * Several pages brought in one go: photos of a paper, or the pages of a PDF
 * (docs/milestones.md, step two; docs/spec.md, "带题来" and "整张卷子").
 *
 * The browser turns whatever the student chose into one image per page and
 * sends the pages one at a time, so that a page that fails can be sent again
 * without the rest (docs/spec.md, "出错时": "部分页面没传到：列出缺的页，可以重传").
 * Each page comes as two images: the page itself, and the same page with the
 * ruler the model reads positions from (worker/src/app/cut.ts).
 *
 * Before the pages are sent, the browser asks here, showing small copies,
 * which way up each one is and where the corners of a photographed sheet
 * are; it then pulls photos flat and turns pages upright (app/turn.ts). The
 * backend cannot redraw an image, and the ruler has to go on a flat, upright
 * page.
 *
 * Once the set of pages is settled, a background job reads them
 * (app/read-paper.ts) and the paper's page asks here how that went.
 *
 * When the student has checked where the paper was cut, the browser sends
 * each question's picture, cut out of the pages, and the paper is kept: its
 * questions are rows in `questions` like any other, in the paper's order,
 * and the pages are deleted.
 *
 * A kept paper is then used in one of three ways, which the student picks
 * once (migrations/0017_whole_paper.sql; board: WholeKeep). A bit at a time
 * is the list of its questions. Straight through, the questions are worked
 * one after another with the companion quiet, until the student says they
 * are done; the companion then looks at each question, and writes about the
 * whole paper from its replies (./review.ts; board: WholeReview). Saved for
 * a mock, the paper is put away unseen: until the student opens it, which
 * is choosing Straight through for it, nothing here tells what its
 * questions are (docs/milestones.md, step thirteen; board: MockSaved).
 *
 * A paper belongs to one student. Every route here looks rows up by id and
 * owner together, so another student's id answers "not found" exactly like
 * an id that does not exist.
 */

export interface PaperDeps {
  db: Database;
  files: FileStore;
  jobs: JobQueue;
  /** The only way to the model. */
  entry: ModelEntry;
  /** companion/turning.md, whole. */
  turning: string;
  /** companion/review.md, whole. */
  reviewInstructions: string;
  config: Config;
  now: () => Date;
}

const startRequest = z.object({ pages: z.number().int().min(1) });

/**
 * What the student does with a kept paper: the two ways of
 * migrations/0017_whole_paper.sql, and "mock", saved unseen for later.
 */
const wayRequest = z.object({ way: z.enum(["through", "steps", "mock"]) });
const placeRequest = z.object({ place: z.number().int().min(1) });

/** A guard, not a design limit: a multiple-choice paper has 25 to 40 questions. */
const MAX_QUESTIONS = 200;
const keepRequest = z.object({
  name: z.string().trim().min(1).max(80),
  /** How many questions the paper has, now that the student has checked the cuts. */
  questions: z.number().int().min(1).max(MAX_QUESTIONS),
});

/**
 * A read that has run this long is taken to have died with its job, and the
 * student is offered another try. A paper of 25 pages was read in 26 seconds
 * when cutting was measured.
 */
const READ_GIVEN_UP_MS = 5 * 60 * 1000;

/** See migrations 0004 to 0006 for what each status means. */
type PaperStatus = "arriving" | "arrived" | "reading" | "cut" | "none" | "unread" | "kept";

interface PaperRow {
  id: string;
  page_count: number;
  status: PaperStatus;
  created_at: number;
  cut: string | null;
  read_started_at: number | null;
  name: string | null;
  way: "through" | "steps" | "mock" | null;
  place: number | null;
  done_at: number | null;
  review: string | null;
  help_put_away_at: number | null;
}

export function createPaperRoutes(deps: PaperDeps) {
  const { db, files, jobs, entry, turning, reviewInstructions, config, now } = deps;
  const limits = config.upload;

  const pageKey = (userId: string, id: string, number: number) =>
    `users/${userId}/papers/${id}/page-${number}`;
  const ruledKey = (userId: string, id: string, number: number) =>
    `users/${userId}/papers/${id}/ruled-${number}`;

  async function find(userId: string, id: string): Promise<PaperRow | null> {
    const { rows } = await db.query<PaperRow>(
      `SELECT id, page_count, status, created_at, cut, read_started_at, name, way, place, done_at, review,
              help_put_away_at
       FROM papers WHERE id = ? AND user_id = ?`,
      [id, userId],
    );
    return rows[0] ?? null;
  }

  // The same keys as app/questions.ts uses, so that a question cut from a
  // paper is served, shown to the companion and written on like any other.
  const questionKey = (userId: string, questionId: string) =>
    `users/${userId}/questions/${questionId}/question`;

  /** Every page image a paper could have, so that one whose row was never written is removed as well. */
  const pageKeys = (userId: string, paper: PaperRow) =>
    Array.from({ length: paper.page_count }, (_, index) => [
      pageKey(userId, paper.id, index + 1),
      ruledKey(userId, paper.id, index + 1),
    ]).flat();

  /** Deletes files after their rows are gone. The queue retries; if even queueing fails, try once directly. */
  async function removeFiles(keys: string[]) {
    if (keys.length === 0) return;
    try {
      await jobs.send({ kind: "delete_files", keys });
    } catch (error) {
      console.error("could not queue the file delete, deleting directly", error);
      await files.delete(keys);
    }
  }

  /** Whether a paper marked 'reading' has been so for too long to still be under way. */
  const givenUp = (paper: PaperRow) =>
    paper.status === "reading" && now().getTime() - (paper.read_started_at ?? 0) > READ_GIVEN_UP_MS;

  /** Puts a settled paper in the queue to be read. */
  async function queueRead(paperId: string) {
    try {
      await jobs.send({ kind: "read_paper", paperId });
    } catch (error) {
      // Nothing will read it now, so say so: the student can ask again.
      console.error("could not queue the reading of a paper", paperId, error);
      await db.query(`UPDATE papers SET status = 'unread' WHERE id = ? AND status = 'arrived'`, [paperId]);
    }
  }

  /** What the page shows of a paper: which pages are here, how the reading stands, and what was found. */
  async function describe(paper: PaperRow) {
    const { rows } = await db.query<{ number: number; width: number; height: number }>(
      `SELECT number, width, height FROM paper_pages WHERE paper_id = ? ORDER BY number`,
      [paper.id],
    );
    const kept =
      paper.status === "kept" && paper.way !== "mock"
        ? (
            await db.query<{
              id: string;
              position: number;
              number: string | null;
              words: string | null;
              marks: number | null;
              skipped_at: number | null;
              done_at: number | null;
              done_by: string | null;
              read_before: number;
              written_at: number | null;
              flagged: number;
              looked: number;
              /** Its current try, counted from 1. */
              try: number;
              topics: string | null;
            }>(
              `SELECT id, position, number, words, marks, skipped_at, done_at, done_by,
                      ${READ_BEFORE} AS read_before, written_at, flagged, ${LOOKED} AS looked,
                      try_number AS try, topics
               FROM questions WHERE paper_id = ? ORDER BY position`,
              [paper.id],
            )
          ).rows.map(
            ({
              skipped_at,
              done_at,
              done_by,
              read_before,
              written_at,
              flagged,
              looked,
              topics,
              ...question
            }) => ({
              ...question,
              /** The topics of the syllabus its parts are on, each once (./question-topics.ts). */
              topics: [...new Set(Object.values(storedTopics(topics)))],
              /** Something has been written for it (migrations/0017_whole_paper.sql). */
              written: written_at !== null,
              /** The student flagged it to come back to. */
              flagged: flagged === 1,
              /** The companion has replied to the working of its current try. */
              looked: looked === 1,
              /** Where the question stands, for its row in the paper's list (migrations/0010_question_tries.sql). */
              state: done_at !== null ? ("done" as const) : skipped_at !== null ? ("skipped" as const) : null,
              /** From when until when it is worth a fresh try, after its mark scheme was read (./tries-store.ts). */
              back: backOnDesk(
                { doneAt: done_at, doneBy: done_by, readBefore: read_before === 1 },
                { after: config.tries.comesBackAfterDays, stays: config.tries.staysBackDays },
              ),
            }),
          )
        : [];
    return {
      id: paper.id,
      createdAt: paper.created_at,
      pageCount: paper.page_count,
      status: givenUp(paper) ? ("unread" as const) : paper.status,
      name: paper.name,
      pages: rows,
      /** What the model found, while the student is checking it. */
      questions: paper.status === "cut" && paper.cut ? (JSON.parse(paper.cut) as Cut).questions : [],
      /** The paper's questions once it is kept, in its order. None while it is saved for a mock: it is unseen. */
      kept,
      /** What the student chose to do with the kept paper, or null while they have not said. */
      way: paper.way,
      /** Being worked straight through: the place of the question that was open last. Null otherwise. */
      sitting: paper.way === "through" && paper.done_at === null ? { place: paper.place ?? 1 } : null,
      /** When the student said they were done with a paper worked straight through. */
      doneAt: paper.done_at,
      /** The companion's review of the whole paper, once it is written. */
      review: paper.review
        ? readReview(
            paper.review,
            kept.map((question) => question.position),
            kept.flatMap((question) => question.topics),
          ).review
        : null,
      /** The student answered "Not now" to the review's offer to explore an idea (migrations/0020_review_help.sql). */
      helpPutAway: paper.help_put_away_at !== null,
      /** How the mark scheme brought for a kept paper stands, or null when none was (./scheme-store.ts). */
      scheme: paper.status === "kept" ? await schemeOfPaper(db, paper.id, now()) : null,
    };
  }

  return (
    new Hono<SessionEnv>()
      .use(requireSession({ db, now }))

      // The desk's papers, newest first.
      .get("/", async (c) => {
        const { rows } = await db.query<{
          id: string;
          name: string | null;
          status: PaperStatus;
          page_count: number;
          created_at: number;
          question_count: number;
          done_count: number;
          way: PaperRow["way"];
        }>(
          `SELECT id, name, status, page_count, created_at, way,
                  (SELECT COUNT(*) FROM questions WHERE questions.paper_id = papers.id) AS question_count,
                  (SELECT COUNT(*) FROM questions
                   WHERE questions.paper_id = papers.id AND questions.done_at IS NOT NULL) AS done_count
           FROM papers WHERE user_id = ? ORDER BY created_at DESC, id`,
          [c.var.user.userId],
        );
        return c.json({
          papers: rows.map((row) => ({
            id: row.id,
            name: row.name,
            kept: row.status === "kept",
            pageCount: row.page_count,
            questionCount: row.question_count,
            /** How many of its questions are done (board: DeskPaper, "4 of 9 done."). */
            doneCount: row.done_count,
            /** Put away unseen until the student opens it (board: PracticeHome, "Saved for a mock"). */
            savedForMock: row.way === "mock",
            createdAt: row.created_at,
          })),
        });
      })

      // Start a paper: the browser says how many pages it is about to send.
      .post(
        "/",
        zValidator("json", startRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const { pages } = c.req.valid("json");
          const user = c.var.user;
          const taken = await takePages(db, user, pages, limits, now);
          if (taken === "too_many_pages") {
            return c.json({ error: "too_many_pages" as const, max: limits.maxPagesPerUpload }, 413);
          }
          if (taken === "day_full") {
            return c.json({ error: "day_full" as const, max: limits.maxPagesPerDay }, 429);
          }

          const id = crypto.randomUUID();
          const time = now().getTime();
          await db.query(
            `INSERT INTO papers (id, user_id, page_count, status, created_at) VALUES (?, ?, ?, 'arriving', ?)`,
            [id, user.userId, pages, time],
          );
          return c.json({ id, createdAt: time }, 201);
        },
      )

      .get("/:id", async (c) => {
        const paper = await find(c.var.user.userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        return c.json(await describe(paper));
      })

      // One page (./pages-in.ts). Sending a page again replaces it, so a retry is safe.
      .put("/:id/pages/:number", async (c) => {
        const userId = c.var.user.userId;
        const paper = await find(userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.status !== "arriving") return c.json({ error: "settled" as const }, 409);

        const number = Number(c.req.param("number"));
        if (!Number.isInteger(number) || number < 1 || number > paper.page_count) {
          return c.json({ error: "no_such_page" as const }, 400);
        }

        const upload = await readPageUpload(await c.req.formData().catch(() => null), limits.maxImageBytes);
        if (upload === "not_a_page") return c.json({ error: "not_a_page" as const }, 400);
        if (upload === "too_large") {
          return c.json({ error: "too_large" as const, maxBytes: limits.maxImageBytes }, 413);
        }

        // Files first: a row must never point at an image that is not there.
        const keys = [pageKey(userId, paper.id, number), ruledKey(userId, paper.id, number)] as const;
        await files.put(keys[0], upload.page, { contentType: upload.pageType, size: upload.page.length });
        await files.put(keys[1], upload.ruled, { contentType: upload.ruledType, size: upload.ruled.length });
        await db.query(
          `INSERT INTO paper_pages (paper_id, number, image_key, ruled_key, width, height, arrived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (paper_id, number) DO UPDATE SET
             width = excluded.width, height = excluded.height, arrived_at = excluded.arrived_at`,
          [paper.id, number, keys[0], keys[1], upload.width, upload.height, now().getTime()],
        );

        // The last page to come settles the set, and the reading starts.
        const settled = await db.query(
          `UPDATE papers SET status = 'arrived'
           WHERE id = ? AND status = 'arriving'
             AND page_count = (SELECT COUNT(*) FROM paper_pages WHERE paper_id = ?)
           RETURNING id`,
          [paper.id, paper.id],
        );
        if (settled.rows.length > 0) await queueRead(paper.id);
        const after = await find(userId, paper.id);
        return c.json(await describe(after ?? paper));
      })

      // What each page needs to be put right, asked before any page is sent (./pages-in.ts).
      .post("/:id/turns", async (c) => {
        const paper = await find(c.var.user.userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.status !== "arriving") return c.json({ error: "settled" as const }, 409);

        const form = await c.req.formData().catch(() => null);
        const turns = await askTurns({ entry, turning }, c.var.user, form, paper.page_count);
        if (turns === "not_a_page") return c.json({ error: "not_a_page" as const }, 400);
        if (turns === "too_large") {
          return c.json({ error: "too_large" as const, maxBytes: MAX_SMALL_BYTES }, 413);
        }
        if (turns === "read_failed") return c.json({ error: "read_failed" as const }, 502);
        return c.json(turns);
      })

      // "Carry on without them": the pages that came are the paper.
      .post("/:id/carry-on", async (c) => {
        const userId = c.var.user.userId;
        const paper = await find(userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.status === "arriving") {
          const settled = await db.query(
            `UPDATE papers SET status = 'arrived'
             WHERE id = ? AND status = 'arriving'
               AND EXISTS (SELECT 1 FROM paper_pages WHERE paper_id = ?)
             RETURNING id`,
            [paper.id, paper.id],
          );
          if (settled.rows.length === 0) return c.json({ error: "no_pages" as const }, 409);
          await queueRead(paper.id);
        }
        const after = await find(userId, paper.id);
        return c.json(await describe(after ?? paper));
      })

      // "Try again", after a reading that did not finish.
      .post("/:id/read", async (c) => {
        const userId = c.var.user.userId;
        const paper = await find(userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.status === "unread" || givenUp(paper)) {
          const again = await db.query(
            `UPDATE papers SET status = 'arrived' WHERE id = ? AND status IN ('unread', 'reading') RETURNING id`,
            [paper.id],
          );
          if (again.rows.length > 0) await queueRead(paper.id);
        }
        const after = await find(userId, paper.id);
        return c.json(await describe(after ?? paper));
      })

      // One question of a paper that has been cut: a form with `image` (its
      // strips, stacked into one picture by the browser), `number`, `words`
      // and, when the paper prints them, `marks`. Sending a place again
      // replaces what was there, so a retry is safe.
      .put("/:id/questions/:position", async (c) => {
        const userId = c.var.user.userId;
        const paper = await find(userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.status !== "cut") return c.json({ error: "not_cut" as const }, 409);

        const position = Number(c.req.param("position"));
        if (!Number.isInteger(position) || position < 1 || position > MAX_QUESTIONS) {
          return c.json({ error: "no_such_place" as const }, 400);
        }
        const form = await c.req.formData().catch(() => null);
        const image = form?.get("image");
        if (!form || !image || typeof image === "string") {
          return c.json({ error: "not_an_image" as const }, 400);
        }
        if (image.size > limits.maxImageBytes) {
          return c.json({ error: "too_large" as const, maxBytes: limits.maxImageBytes }, 413);
        }
        const bytes = new Uint8Array(await image.arrayBuffer());
        const type = sniff(bytes);
        if (!type) return c.json({ error: "not_an_image" as const }, 400);

        const text = (name: string, max: number) => {
          const value = form.get(name);
          return typeof value === "string" ? value.trim().slice(0, max) : "";
        };
        const marks = Number(form.get("marks"));
        const details = [
          text("number", 16),
          text("words", 200),
          Number.isInteger(marks) && marks > 0 && marks < 1000 ? marks : null,
        ];

        const { rows } = await db.query<{ id: string }>(
          `SELECT id FROM questions WHERE paper_id = ? AND position = ?`,
          [paper.id, position],
        );
        const id = rows[0]?.id ?? crypto.randomUUID();
        const key = questionKey(userId, id);
        // File first: a row must never point at a picture that is not there.
        await files.put(key, bytes, { contentType: type, size: bytes.length });
        if (rows[0]) {
          await db.query(
            `UPDATE questions SET image_type = ?, image_bytes = ?, number = ?, words = ?, marks = ? WHERE id = ?`,
            [type, bytes.length, ...details, id],
          );
        } else {
          await db.query(
            `INSERT INTO questions
               (id, user_id, image_key, image_type, image_bytes, created_at, paper_id, position, number, words, marks)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, userId, key, type, bytes.length, now().getTime(), paper.id, position, ...details],
          );
        }
        return c.json({ id });
      })

      // "Looks right": the paper is kept under its name with the questions
      // that were sent, and the pages they were cut from are let go.
      .post(
        "/:id/keep",
        zValidator("json", keepRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const userId = c.var.user.userId;
          const paper = await find(userId, c.req.param("id"));
          if (!paper) return c.json({ error: "not_found" as const }, 404);
          // Asked twice: the first time did it.
          if (paper.status === "kept") return c.json(await describe(paper));
          if (paper.status !== "cut") return c.json({ error: "not_cut" as const }, 409);

          const { name, questions } = c.req.valid("json");
          const { rows: made } = await db.query<{ id: string; image_key: string; position: number }>(
            `SELECT id, image_key, position FROM questions WHERE paper_id = ?`,
            [paper.id],
          );
          const places = new Set(made.map((question) => question.position));
          for (let place = 1; place <= questions; place++) {
            if (!places.has(place)) return c.json({ error: "questions_missing" as const }, 409);
          }
          // A place beyond the count was sent before the student joined two questions into one.
          const extra = made.filter((question) => question.position > questions);

          await db.query(`DELETE FROM questions WHERE paper_id = ? AND position > ?`, [paper.id, questions]);
          await db.query(`DELETE FROM paper_pages WHERE paper_id = ?`, [paper.id]);
          await db.query(`UPDATE papers SET status = 'kept', name = ?, cut = NULL WHERE id = ?`, [
            name,
            paper.id,
          ]);
          await removeFiles([
            ...pageKeys(userId, paper),
            ...extra.flatMap((question) => [question.image_key, inkKey(userId, question.id, 1)]),
          ]);
          // Each kept question's name, parts and marks are read in the background
          // (./read-question.ts). One that could not be queued still works, without parts.
          for (const question of made.filter((each) => each.position <= questions)) {
            await jobs.send({ kind: "read_question", questionId: question.id }).catch((error) => {
              console.error("could not queue the reading of a question", question.id, error);
            });
          }
          const after = await find(userId, paper.id);
          return c.json(await describe(after ?? { ...paper, status: "kept", name, cut: null }));
        },
      )

      // What to do with the kept paper (board: WholeKeep). It can be said
      // again until the paper has been worked straight through. Saving it
      // for a mock is only for a paper whose questions were not opened yet;
      // "Open it and start" (board: MockSaved) says "through" here.
      .post(
        "/:id/way",
        zValidator("json", wayRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const userId = c.var.user.userId;
          const paper = await find(userId, c.req.param("id"));
          if (!paper) return c.json({ error: "not_found" as const }, 404);
          if (paper.status !== "kept") return c.json({ error: "not_kept" as const }, 409);
          const { way } = c.req.valid("json");
          if (way === "mock" && paper.way !== null && paper.way !== "mock") {
            return c.json({ error: "already_open" as const }, 409);
          }
          await db.query(`UPDATE papers SET way = ? WHERE id = ? AND done_at IS NULL`, [way, paper.id]);
          const after = await find(userId, paper.id);
          return c.json(await describe(after ?? paper));
        },
      )

      // The question that is open, while the paper is worked straight
      // through: where "Leave, keep my place" brings the student back to.
      .post(
        "/:id/place",
        zValidator("json", placeRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const kept = await db.query(
            `UPDATE papers SET place = ?
             WHERE id = ? AND user_id = ? AND way = 'through' AND done_at IS NULL RETURNING id`,
            [c.req.valid("json").place, c.req.param("id"), c.var.user.userId],
          );
          if (kept.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
          return c.json({ ok: true as const });
        },
      )

      // "I'm done": the quiet is over. Asked twice, the first time did it.
      .post("/:id/done", async (c) => {
        const userId = c.var.user.userId;
        const paper = await find(userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.way !== "through") return c.json({ error: "not_straight_through" as const }, 409);
        await db.query(`UPDATE papers SET done_at = ? WHERE id = ? AND done_at IS NULL`, [
          now().getTime(),
          paper.id,
        ]);
        const after = await find(userId, paper.id);
        return c.json(await describe(after ?? paper));
      })

      // The review of the whole paper (./review.ts). The page asks once the
      // companion has looked at each question that was written on; what it
      // is told of a question is its latest reply to the current try. A
      // review that is written is kept, and asking again returns it.
      .post("/:id/review", async (c) => {
        const user = c.var.user;
        const paper = await find(user.userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.done_at === null) return c.json({ error: "not_done" as const }, 409);
        if (paper.review) return c.json(await describe(paper));

        const { rows } = await db.query<{
          position: number;
          title: string | null;
          flagged: number;
          written_at: number | null;
          reply: string | null;
          topics: string | null;
        }>(
          `SELECT position, title, flagged, written_at, topics,
                  (SELECT answer FROM looks
                   WHERE looks.question_id = questions.id AND looks.try_number = questions.try_number
                   ORDER BY at DESC LIMIT 1) AS reply
           FROM questions WHERE paper_id = ? ORDER BY position`,
          [paper.id],
        );
        const questions: ReviewQuestion[] = rows.map((row) => ({
          place: row.position,
          title: row.title,
          flagged: row.flagged === 1,
          topics: [...new Set(Object.values(storedTopics(row.topics)))].flatMap((id) => {
            const found = findTopic(config.syllabus, id);
            return found ? [{ id, name: found.name }] : [];
          }),
          working: row.reply ? { reply: row.reply } : row.written_at !== null ? "unread" : "blank",
        }));
        // With no reply to go by there is nothing to write a review from.
        if (!questions.some((question) => typeof question.working === "object")) {
          return c.json({ error: "nothing_read" as const }, 409);
        }
        const places = questions.map((question) => question.place);
        const topics = questions.flatMap((question) => question.topics.map((topic) => topic.id));
        let answer = "";
        try {
          for await (const event of entry.stream(user, {
            purpose: "review",
            prepared: false,
            request: reviewRequest(reviewInstructions, questions),
            signal: c.req.raw.signal,
            accept: (whole) => readReview(whole, places, topics).review !== null,
          })) {
            if (event.type === "text") answer += event.text;
          }
        } catch (error) {
          console.error("a review could not be written", paper.id, error);
          return c.json({ error: "read_failed" as const }, 502);
        }
        await db.query(`UPDATE papers SET review = ?, reviewed_at = ? WHERE id = ? AND review IS NULL`, [
          answer.trim(),
          now().getTime(),
          paper.id,
        ]);
        const after = await find(user.userId, paper.id);
        return c.json(await describe(after ?? paper));
      })

      // "Not now", to the review's offer to explore the idea that went wrong:
      // the offer is put away for this review.
      .post("/:id/review/not-now", async (c) => {
        const put = await db.query(
          `UPDATE papers SET help_put_away_at = COALESCE(help_put_away_at, ?)
           WHERE id = ? AND user_id = ? RETURNING id`,
          [now().getTime(), c.req.param("id"), c.var.user.userId],
        );
        if (put.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
        return c.json({ ok: true as const });
      })

      // "I don't have one for this paper": the paper's questions stop saying
      // that there is no mark scheme with them (migrations/0009_paper_no_scheme.sql).
      .post("/:id/no-scheme", async (c) => {
        const said = await db.query(
          `UPDATE papers SET no_scheme = 1 WHERE id = ? AND user_id = ? RETURNING id`,
          [c.req.param("id"), c.var.user.userId],
        );
        if (said.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
        return c.json({ ok: true as const });
      })

      // A page, as it was brought.
      .get("/:id/pages/:number/image", async (c) => {
        const { rows } = await db.query<{ image_key: string }>(
          `SELECT paper_pages.image_key FROM paper_pages
           JOIN papers ON papers.id = paper_pages.paper_id
           WHERE papers.id = ? AND papers.user_id = ? AND paper_pages.number = ?`,
          [c.req.param("id"), c.var.user.userId, Number(c.req.param("number"))],
        );
        const file = rows[0] ? await files.get(rows[0].image_key) : null;
        if (!file) return c.json({ error: "not_found" as const }, 404);
        return new Response(file.body, {
          headers: {
            "Content-Type": file.contentType,
            "Content-Length": String(file.size),
            // Only this student's browser may keep a copy. A page can be sent
            // again while the paper is arriving, so the copy is checked each time.
            "Cache-Control": "private, no-cache",
            "X-Content-Type-Options": "nosniff",
          },
        });
      })

      // The rows go now, the images right after.
      .delete("/:id", async (c) => {
        const userId = c.var.user.userId;
        const paper = await find(userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        // Its pages, and the picture and the working of every question cut from it, on screen and photographed.
        const { rows: questions } = await db.query<{ id: string; image_key: string; try_number: number }>(
          `SELECT id, image_key, try_number FROM questions WHERE paper_id = ?`,
          [paper.id],
        );
        const keys = [
          ...pageKeys(userId, paper),
          ...questions.flatMap((question) => [
            question.image_key,
            ...tryKeys(userId, question.id, question.try_number, limits.maxWorkingPages),
          ]),
          // And the pages of every mark scheme brought for it or for one of its questions.
          ...(await schemeKeysOf(db, userId, { paperId: paper.id })),
        ];
        await db.query(`DELETE FROM papers WHERE id = ? AND user_id = ?`, [paper.id, userId]);
        await removeFiles(keys);
        return c.json({ ok: true as const });
      })
  );
}
