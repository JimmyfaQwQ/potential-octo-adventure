import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import type { Database, FileStore, JobQueue } from "../ports";
import { requireSession, type SessionEnv } from "./auth";
import type { ModelEntry } from "./model-entry";
import { askTurns, MAX_SMALL_BYTES, readPageUpload, takePages } from "./pages-in";
import { queuePoints } from "./read-scheme";
import {
  POINTS_GIVEN_UP_MS,
  SCHEME_GIVEN_UP_MS,
  type SchemeStatus,
  schemeKeys,
  schemePageKey,
  schemeRuledKey,
} from "./scheme-store";

/**
 * Bringing a mark scheme (docs/milestones.md, step three: "带评分标准";
 * docs/decisions.md: "评分标准从 'Add the mark scheme' 带进来，一道题上和一张卷子上
 * 各有一个入口；从这个入口带进来的页就当评分标准").
 *
 * The pages come in exactly as the pages of a paper do (./papers.ts): the
 * browser makes one image per page, asks here which way up they are, and
 * sends them one at a time, each with its ruled copy. When the last page is
 * in, a background job reads them (./read-scheme.ts).
 *
 * How a question's or a paper's mark scheme stands is told by the question
 * and the paper themselves (./scheme-store.ts), so the pages that show it
 * ask in one place.
 *
 * A mark scheme belongs to one student. Every route here looks rows up by
 * id and owner together, so another student's id answers "not found"
 * exactly like an id that does not exist.
 */

export interface SchemeDeps {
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

/** What the mark scheme is for: a question, or a paper that has been kept. Exactly one. */
const startRequest = z
  .object({
    pages: z.number().int().min(1),
    questionId: z.string().min(1).max(64).optional(),
    paperId: z.string().min(1).max(64).optional(),
  })
  .refine((request) => (request.questionId === undefined) !== (request.paperId === undefined));

interface SchemeRow {
  id: string;
  page_count: number;
  status: SchemeStatus;
  read_started_at: number | null;
}

export function createSchemeRoutes(deps: SchemeDeps) {
  const { db, files, jobs, entry, turning, config, now } = deps;
  const limits = config.upload;

  async function find(userId: string, id: string): Promise<SchemeRow | null> {
    const { rows } = await db.query<SchemeRow>(
      `SELECT id, page_count, status, read_started_at FROM schemes WHERE id = ? AND user_id = ?`,
      [id, userId],
    );
    return rows[0] ?? null;
  }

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

  /** Puts a mark scheme whose pages are all in the queue to be read. */
  async function queueRead(schemeId: string) {
    try {
      await jobs.send({ kind: "read_scheme", schemeId });
    } catch (error) {
      // Nothing will read it now, so say so: the student can ask again.
      console.error("could not queue the reading of a mark scheme", schemeId, error);
      await db.query(`UPDATE schemes SET status = 'unread' WHERE id = ? AND status = 'arrived'`, [schemeId]);
    }
  }

  return (
    new Hono<SessionEnv>()
      .use(requireSession({ db, now }))

      // Start a mark scheme: the browser says what it is for and how many
      // pages it is about to send. One brought earlier for the same question
      // or paper is let go: this one takes its place.
      .post(
        "/",
        zValidator("json", startRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const user = c.var.user;
          const { pages, questionId, paperId } = c.req.valid("json");
          const owned = questionId
            ? await db.query(`SELECT 1 FROM questions WHERE id = ? AND user_id = ?`, [
                questionId,
                user.userId,
              ])
            : await db.query(`SELECT 1 FROM papers WHERE id = ? AND user_id = ? AND status = 'kept'`, [
                paperId ?? "",
                user.userId,
              ]);
          if (owned.rows.length === 0) return c.json({ error: "not_found" as const }, 404);

          const taken = await takePages(db, user, pages, limits, now);
          if (taken === "too_many_pages") {
            return c.json({ error: "too_many_pages" as const, max: limits.maxPagesPerUpload }, 413);
          }
          if (taken === "day_full") {
            return c.json({ error: "day_full" as const, max: limits.maxPagesPerDay }, 429);
          }

          const { rows: earlier } = await db.query<{ id: string; page_count: number }>(
            questionId
              ? `DELETE FROM schemes WHERE user_id = ? AND question_id = ? RETURNING id, page_count`
              : `DELETE FROM schemes WHERE user_id = ? AND paper_id = ? RETURNING id, page_count`,
            [user.userId, questionId ?? paperId ?? ""],
          );
          await removeFiles(earlier.flatMap((scheme) => schemeKeys(user.userId, scheme)));

          // A student who brings one for a paper has one after all.
          if (paperId) await db.query(`UPDATE papers SET no_scheme = 0 WHERE id = ?`, [paperId]);

          const id = crypto.randomUUID();
          await db.query(
            `INSERT INTO schemes (id, user_id, paper_id, question_id, page_count, status, created_at)
             VALUES (?, ?, ?, ?, ?, 'arriving', ?)`,
            [id, user.userId, paperId ?? null, questionId ?? null, pages, now().getTime()],
          );
          return c.json({ id }, 201);
        },
      )

      // What each page needs to be put right, asked before any page is sent (./pages-in.ts).
      .post("/:id/turns", async (c) => {
        const scheme = await find(c.var.user.userId, c.req.param("id"));
        if (!scheme) return c.json({ error: "not_found" as const }, 404);
        if (scheme.status !== "arriving") return c.json({ error: "settled" as const }, 409);
        const form = await c.req.formData().catch(() => null);
        const turns = await askTurns({ entry, turning }, c.var.user, form, scheme.page_count);
        if (turns === "not_a_page") return c.json({ error: "not_a_page" as const }, 400);
        if (turns === "too_large") {
          return c.json({ error: "too_large" as const, maxBytes: MAX_SMALL_BYTES }, 413);
        }
        if (turns === "read_failed") return c.json({ error: "read_failed" as const }, 502);
        return c.json(turns);
      })

      // One page (./pages-in.ts). Sending a page again replaces it, so a retry is safe.
      .put("/:id/pages/:number", async (c) => {
        const userId = c.var.user.userId;
        const scheme = await find(userId, c.req.param("id"));
        if (!scheme) return c.json({ error: "not_found" as const }, 404);
        if (scheme.status !== "arriving") return c.json({ error: "settled" as const }, 409);

        const number = Number(c.req.param("number"));
        if (!Number.isInteger(number) || number < 1 || number > scheme.page_count) {
          return c.json({ error: "no_such_page" as const }, 400);
        }
        const upload = await readPageUpload(await c.req.formData().catch(() => null), limits.maxImageBytes);
        if (upload === "not_a_page") return c.json({ error: "not_a_page" as const }, 400);
        if (upload === "too_large") {
          return c.json({ error: "too_large" as const, maxBytes: limits.maxImageBytes }, 413);
        }

        // Files first: a row must never point at an image that is not there.
        const keys = [
          schemePageKey(userId, scheme.id, number),
          schemeRuledKey(userId, scheme.id, number),
        ] as const;
        await files.put(keys[0], upload.page, {
          contentType: upload.pageType,
          size: upload.page.length,
        });
        await files.put(keys[1], upload.ruled, {
          contentType: upload.ruledType,
          size: upload.ruled.length,
        });
        await db.query(
          `INSERT INTO scheme_pages (scheme_id, number, image_key, ruled_key, width, height, arrived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (scheme_id, number) DO UPDATE SET
             width = excluded.width, height = excluded.height, arrived_at = excluded.arrived_at`,
          [scheme.id, number, keys[0], keys[1], upload.width, upload.height, now().getTime()],
        );

        // The last page to come settles the set, and the reading starts.
        const settled = await db.query(
          `UPDATE schemes SET status = 'arrived'
           WHERE id = ? AND status = 'arriving'
             AND page_count = (SELECT COUNT(*) FROM scheme_pages WHERE scheme_id = ?)
           RETURNING id`,
          [scheme.id, scheme.id],
        );
        if (settled.rows.length > 0) await queueRead(scheme.id);
        return c.json({ ok: true as const });
      })

      // "Try again", after a reading that did not finish: the whole mark
      // scheme when the questions were never found in it, otherwise the
      // questions whose marking points were not copied out.
      .post("/:id/read", async (c) => {
        const scheme = await find(c.var.user.userId, c.req.param("id"));
        if (!scheme) return c.json({ error: "not_found" as const }, 404);
        const time = now().getTime();
        const givenUp =
          scheme.status === "reading" && time - (scheme.read_started_at ?? 0) > SCHEME_GIVEN_UP_MS;
        if (scheme.status === "unread" || givenUp) {
          const again = await db.query(
            `UPDATE schemes SET status = 'arrived' WHERE id = ? AND status IN ('unread', 'reading') RETURNING id`,
            [scheme.id],
          );
          if (again.rows.length > 0) await queueRead(scheme.id);
        } else if (scheme.status === "read") {
          // Those that failed, and those that have waited too long to still be on their way.
          const waited = time - (scheme.read_started_at ?? 0) > POINTS_GIVEN_UP_MS;
          const { rows } = await db.query<{ question_id: string }>(
            `UPDATE question_schemes SET status = 'waiting'
             WHERE scheme_id = ? AND (status = 'failed' OR (? = 1 AND status IN ('waiting', 'reading')))
             RETURNING question_id`,
            [scheme.id, waited ? 1 : 0],
          );
          if (rows.length > 0) {
            // The wait is counted from now.
            await db.query(`UPDATE schemes SET read_started_at = ? WHERE id = ?`, [time, scheme.id]);
          }
          for (const row of rows) await queuePoints({ db, jobs }, scheme.id, row.question_id);
        }
        return c.json({ ok: true as const });
      })

      // The rows go now, the images right after.
      .delete("/:id", async (c) => {
        const userId = c.var.user.userId;
        const scheme = await find(userId, c.req.param("id"));
        if (!scheme) return c.json({ error: "not_found" as const }, 404);
        await db.query(`DELETE FROM schemes WHERE id = ? AND user_id = ?`, [scheme.id, userId]);
        await removeFiles(schemeKeys(userId, scheme));
        return c.json({ ok: true as const });
      })
  );
}
