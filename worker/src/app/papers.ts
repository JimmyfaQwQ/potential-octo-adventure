import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import type { Database, FileStore, JobQueue } from "../ports";
import { requireSession, type SessionEnv } from "./auth";
import type { Cut } from "./cut";
import { localDay, type ModelEntry } from "./model-entry";
import { sniff } from "./questions";
import { type PageFix, parseTurns, TURN_BATCH, turnRequest } from "./turn";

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
  config: Config;
  now: () => Date;
}

const startRequest = z.object({ pages: z.number().int().min(1) });

/** A guard, not a design limit: a multiple-choice paper has 25 to 40 questions. */
const MAX_QUESTIONS = 200;
const keepRequest = z.object({
  name: z.string().trim().min(1).max(80),
  /** How many questions the paper has, now that the student has checked the cuts. */
  questions: z.number().int().min(1).max(MAX_QUESTIONS),
});

/** The largest small copy taken for the turning question. The browser sends about 40 KB; this is a guard. */
const MAX_SMALL_BYTES = 400 * 1024;

/** A side of a page in pixels. The browser sends pages no larger than 1600; this is a guard. */
const MAX_SIDE = 10000;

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
}

export function createPaperRoutes(deps: PaperDeps) {
  const { db, files, jobs, entry, turning, config, now } = deps;
  const limits = config.upload;

  const pageKey = (userId: string, id: string, number: number) =>
    `users/${userId}/papers/${id}/page-${number}`;
  const ruledKey = (userId: string, id: string, number: number) =>
    `users/${userId}/papers/${id}/ruled-${number}`;

  async function find(userId: string, id: string): Promise<PaperRow | null> {
    const { rows } = await db.query<PaperRow>(
      `SELECT id, page_count, status, created_at, cut, read_started_at, name
       FROM papers WHERE id = ? AND user_id = ?`,
      [id, userId],
    );
    return rows[0] ?? null;
  }

  // The same keys as app/questions.ts uses, so that a question cut from a
  // paper is served, shown to the companion and written on like any other.
  const questionKey = (userId: string, questionId: string) =>
    `users/${userId}/questions/${questionId}/question`;
  const inkKey = (userId: string, questionId: string) => `users/${userId}/questions/${questionId}/page`;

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
      paper.status === "kept"
        ? (
            await db.query<{
              id: string;
              position: number;
              number: string | null;
              words: string | null;
              marks: number | null;
            }>(
              `SELECT id, position, number, words, marks FROM questions WHERE paper_id = ? ORDER BY position`,
              [paper.id],
            )
          ).rows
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
      /** The paper's questions once it is kept, in its order. */
      kept,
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
        }>(
          `SELECT id, name, status, page_count, created_at,
                  (SELECT COUNT(*) FROM questions WHERE questions.paper_id = papers.id) AS question_count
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
          if (pages > limits.maxPagesPerUpload) {
            return c.json({ error: "too_many_pages" as const, max: limits.maxPagesPerUpload }, 413);
          }

          // The check and the count are one statement, so two uploads starting
          // together cannot both take the last pages of the day.
          const user = c.var.user;
          const counted = await db.query(
            `INSERT INTO page_days (user_id, day, pages) VALUES (?, ?, ?)
           ON CONFLICT (user_id, day) DO UPDATE SET pages = pages + excluded.pages
             WHERE pages + excluded.pages <= ?
           RETURNING pages`,
            [user.userId, localDay(now(), user.timezone), pages, limits.maxPagesPerDay],
          );
          if (counted.rows.length === 0) {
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

      // One page: a form with `page` (the page as brought), `ruled` (the same
      // page with the ruler) and the page's `width` and `height` in pixels.
      // Sending a page again replaces it, so a retry is safe.
      .put("/:id/pages/:number", async (c) => {
        const userId = c.var.user.userId;
        const paper = await find(userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.status !== "arriving") return c.json({ error: "settled" as const }, 409);

        const number = Number(c.req.param("number"));
        if (!Number.isInteger(number) || number < 1 || number > paper.page_count) {
          return c.json({ error: "no_such_page" as const }, 400);
        }

        const form = await c.req.formData().catch(() => null);
        const page = form?.get("page");
        const ruled = form?.get("ruled");
        if (!form || !page || !ruled || typeof page === "string" || typeof ruled === "string") {
          return c.json({ error: "not_a_page" as const }, 400);
        }
        const width = Number(form.get("width"));
        const height = Number(form.get("height"));
        const whole = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX_SIDE;
        if (!whole(width) || !whole(height)) return c.json({ error: "not_a_page" as const }, 400);
        if (page.size > limits.maxImageBytes || ruled.size > limits.maxImageBytes) {
          return c.json({ error: "too_large" as const, maxBytes: limits.maxImageBytes }, 413);
        }

        const pageBytes = new Uint8Array(await page.arrayBuffer());
        const ruledBytes = new Uint8Array(await ruled.arrayBuffer());
        const pageType = sniff(pageBytes);
        const ruledType = sniff(ruledBytes);
        if (!pageType || !ruledType) return c.json({ error: "not_a_page" as const }, 400);

        // Files first: a row must never point at an image that is not there.
        const keys = [pageKey(userId, paper.id, number), ruledKey(userId, paper.id, number)] as const;
        await files.put(keys[0], pageBytes, { contentType: pageType, size: pageBytes.length });
        await files.put(keys[1], ruledBytes, { contentType: ruledType, size: ruledBytes.length });
        await db.query(
          `INSERT INTO paper_pages (paper_id, number, image_key, ruled_key, width, height, arrived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (paper_id, number) DO UPDATE SET
             width = excluded.width, height = excluded.height, arrived_at = excluded.arrived_at`,
          [paper.id, number, keys[0], keys[1], width, height, now().getTime()],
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

      // What each page needs to be put right, asked before any page is sent:
      // a form with one small copy per page, `small-1`, `small-2` and so on.
      // The reply gives, for each page sent, how far it has been turned
      // clockwise and, when they could be found, the corners of the sheet.
      .post("/:id/turns", async (c) => {
        const paper = await find(c.var.user.userId, c.req.param("id"));
        if (!paper) return c.json({ error: "not_found" as const }, 404);
        if (paper.status !== "arriving") return c.json({ error: "settled" as const }, 409);

        const form = await c.req.formData().catch(() => null);
        if (!form) return c.json({ error: "not_a_page" as const }, 400);
        const copies: {
          number: number;
          mediaType: NonNullable<ReturnType<typeof sniff>>;
          data: Uint8Array;
        }[] = [];
        for (let number = 1; number <= paper.page_count; number++) {
          const small = form.get(`small-${number}`);
          if (!small || typeof small === "string") continue;
          if (small.size > MAX_SMALL_BYTES) {
            return c.json({ error: "too_large" as const, maxBytes: MAX_SMALL_BYTES }, 413);
          }
          const data = new Uint8Array(await small.arrayBuffer());
          const mediaType = sniff(data);
          if (!mediaType) return c.json({ error: "not_a_page" as const }, 400);
          copies.push({ number, mediaType, data });
        }
        if (copies.length === 0) return c.json({ error: "not_a_page" as const }, 400);

        // A few calls side by side, each with as many pages as were measured to a call.
        const batches: (typeof copies)[] = [];
        for (let start = 0; start < copies.length; start += TURN_BATCH) {
          batches.push(copies.slice(start, start + TURN_BATCH));
        }
        try {
          const answers = await Promise.all(
            batches.map(async (batch) => {
              let answer = "";
              const events = entry.stream(c.var.user, {
                purpose: "turn",
                prepared: false,
                request: turnRequest(turning, batch),
              });
              for await (const event of events) {
                if (event.type === "text") answer += event.text;
              }
              const fixes = parseTurns(answer, batch.length);
              if (!fixes) throw new Error("The reply about the pages' way up and corners could not be read.");
              return fixes;
            }),
          );
          const pages: Record<number, PageFix> = {};
          answers.flat().forEach((fix, index) => {
            pages[(copies[index] as (typeof copies)[number]).number] = fix;
          });
          return c.json({ pages });
        } catch (error) {
          // The entry point has recorded a failed call. The browser carries
          // on with the pages as they came: a paper that arrives is worth
          // more than a paper held back until every page is surely upright.
          console.error("could not find a paper's pages' way up and corners", paper.id, error);
          return c.json({ error: "read_failed" as const }, 502);
        }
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
            ...extra.flatMap((question) => [question.image_key, inkKey(userId, question.id)]),
          ]);
          // Each kept question's name, parts and marks are read in the background
          // (./read-question.ts). One that could not be queued still works, without parts.
          for (const question of made.filter((each) => each.position <= questions)) {
            await jobs.send({ kind: "read_question", questionId: question.id }).catch((error) => {
              console.error("could not queue the reading of a question", question.id, error);
            });
          }
          return c.json(await describe({ ...paper, status: "kept", name, cut: null }));
        },
      )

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
        // Its pages, and the picture and the working of every question cut from it.
        const { rows: questions } = await db.query<{ id: string; image_key: string }>(
          `SELECT id, image_key FROM questions WHERE paper_id = ?`,
          [paper.id],
        );
        const keys = [
          ...pageKeys(userId, paper),
          ...questions.flatMap((question) => [question.image_key, inkKey(userId, question.id)]),
        ];
        await db.query(`DELETE FROM papers WHERE id = ? AND user_id = ?`, [paper.id, userId]);
        await removeFiles(keys);
        return c.json({ ok: true as const });
      })
  );
}
