import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import type { Database, FileStore } from "../ports";
import { requireSession, type SessionEnv } from "./auth";
import type { ModelEntry } from "./model-entry";
import { askTurns, MAX_SMALL_BYTES, readPageUpload, takePages } from "./pages-in";
import { namedTry } from "./tries-store";
import { workingPageKey, workingRuledKey } from "./working-store";

/**
 * Working on paper (docs/milestones.md, step four; docs/spec.md, "在纸上做"):
 * the student says a question is being worked on paper, and brings photos of
 * the working.
 *
 * The photos come in as the pages of a paper do (./papers.ts): the browser
 * makes one image per page, asks here which way up they are and where the
 * sheet's corners are, and sends them one at a time, each with the copy the
 * companion will be shown. That copy differs from a paper's: its rulers lie
 * outside the photo, beside its left edge and above its top edge, because
 * lines drawn across handwriting changed how the companion read it
 * (PROGRESS.md, W1).
 *
 * The browser knows when its pages are all in, and then asks for a look
 * (./questions.ts): nothing here waits for a set to be whole. A page that
 * did not arrive is simply not among the question's pages.
 *
 * The photos belong to the question's current try (migrations/0013_tries.sql).
 * A page that says which try it is for is refused when that is not the
 * current one: it was sent from a tab that is behind. The photos of a try
 * that was put away are still served, and nothing else is done with them.
 *
 * Every route looks the question up by id and owner together, so another
 * student's id answers "not found" exactly like an id that does not exist.
 */

export interface WorkingDeps {
  db: Database;
  files: FileStore;
  /** The only way to the model. */
  entry: ModelEntry;
  /** companion/turning.md, whole. */
  turning: string;
  config: Config;
  now: () => Date;
}

const modeRequest = z.object({ onPaper: z.boolean() });

/** `replace`: these pages take the place of the ones there are ("Retake"); otherwise they follow them ("Add a page"). */
const startRequest = z.object({
  pages: z.number().int().min(1),
  replace: z.boolean(),
  /** The try the browser is working on, when it says. */
  try: z.number().int().min(1).optional(),
});

export function createWorkingRoutes(deps: WorkingDeps) {
  const { db, files, entry, turning, config, now } = deps;
  const limits = config.upload;

  /** The question's current try, or null when the question is not this student's. */
  async function currentTry(userId: string, id: string): Promise<number | null> {
    const { rows } = await db.query<{ try_number: number }>(
      `SELECT try_number FROM questions WHERE id = ? AND user_id = ?`,
      [id, userId],
    );
    return rows[0]?.try_number ?? null;
  }

  async function pageCount(questionId: string, tryNumber: number): Promise<number> {
    const { rows } = await db.query<{ pages: number }>(
      `SELECT COUNT(*) AS pages FROM working_pages WHERE question_id = ? AND try_number = ?`,
      [questionId, tryNumber],
    );
    return rows[0]?.pages ?? 0;
  }

  return (
    new Hono<SessionEnv>()
      .use(requireSession({ db, now }))

      // "On paper" or "On screen", kept with the question.
      .put(
        "/:id/on-paper",
        zValidator("json", modeRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const { onPaper } = c.req.valid("json");
          const saved = await db.query(
            `UPDATE questions SET on_paper = ? WHERE id = ? AND user_id = ? RETURNING id`,
            [onPaper ? 1 : 0, c.req.param("id"), c.var.user.userId],
          );
          if (saved.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
          return c.json({ onPaper });
        },
      )

      // The browser is about to send this many photos of the working. They
      // count toward what the student may bring today, like any pages: each
      // is shown to the model to find its way up and its corners. The answer
      // says which place the first of them takes.
      .post(
        "/:id/working",
        zValidator("json", startRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const user = c.var.user;
          const id = c.req.param("id");
          const { pages, replace, try: named } = c.req.valid("json");
          const current = await currentTry(user.userId, id);
          if (current === null) return c.json({ error: "not_found" as const }, 404);
          if (named !== undefined && named !== current) return c.json({ error: "not_current" as const }, 409);

          const kept = replace ? 0 : await pageCount(id, current);
          const room = limits.maxWorkingPages - kept;
          // `limit` is what a question may hold, for the site to say; `max` is how many more would fit now.
          if (pages > room) {
            return c.json(
              { error: "too_many_pages" as const, max: room, limit: limits.maxWorkingPages },
              413,
            );
          }
          const taken = await takePages(db, user, pages, limits, now);
          if (taken === "too_many_pages") {
            return c.json({ error: "too_many_pages" as const, max: limits.maxPagesPerUpload }, 413);
          }
          if (taken === "day_full") {
            return c.json({ error: "day_full" as const, max: limits.maxPagesPerDay }, 429);
          }

          // The pages that are replaced go now. Their files are written over
          // as the new pages arrive, or stay until the question is deleted
          // (./working-store.ts): removing them here could take a new page
          // that has just been put in the same place.
          if (replace) {
            await db.query(`DELETE FROM working_pages WHERE question_id = ? AND try_number = ?`, [
              id,
              current,
            ]);
          }
          // Bringing working takes a skipped question up again, as writing on it does.
          await db.query(`UPDATE questions SET skipped_at = NULL WHERE id = ? AND user_id = ?`, [
            id,
            user.userId,
          ]);
          return c.json({ first: kept + 1 }, 201);
        },
      )

      // What each photo needs to be put right, asked before any is sent (./pages-in.ts).
      .post("/:id/working/turns", async (c) => {
        if ((await currentTry(c.var.user.userId, c.req.param("id"))) === null) {
          return c.json({ error: "not_found" as const }, 404);
        }
        const form = await c.req.formData().catch(() => null);
        const turns = await askTurns({ entry, turning }, c.var.user, form, limits.maxWorkingPages);
        if (turns === "not_a_page") return c.json({ error: "not_a_page" as const }, 400);
        if (turns === "too_large") {
          return c.json({ error: "too_large" as const, maxBytes: MAX_SMALL_BYTES }, 413);
        }
        if (turns === "read_failed") return c.json({ error: "read_failed" as const }, 502);
        return c.json(turns);
      })

      // One page (./pages-in.ts). Sending a page again replaces it, so a
      // retry is safe. A page takes a place that is filled already or the
      // one after the last: the pages are numbered without gaps.
      .put("/:id/working/pages/:number", async (c) => {
        const userId = c.var.user.userId;
        const id = c.req.param("id");
        const current = await currentTry(userId, id);
        if (current === null) return c.json({ error: "not_found" as const }, 404);
        const named = namedTry(c.req.query("try"));
        if (named !== null && named !== current) return c.json({ error: "not_current" as const }, 409);

        const number = Number(c.req.param("number"));
        const last = await pageCount(id, current);
        if (!Number.isInteger(number) || number < 1 || number > last + 1 || number > limits.maxWorkingPages) {
          return c.json({ error: "no_such_page" as const }, 400);
        }
        const upload = await readPageUpload(await c.req.formData().catch(() => null), limits.maxImageBytes);
        if (upload === "not_a_page") return c.json({ error: "not_a_page" as const }, 400);
        if (upload === "too_large") {
          return c.json({ error: "too_large" as const, maxBytes: limits.maxImageBytes }, 413);
        }

        // Files first: a row must never point at an image that is not there.
        const keys = [
          workingPageKey(userId, id, number, current),
          workingRuledKey(userId, id, number, current),
        ] as const;
        await files.put(keys[0], upload.page, { contentType: upload.pageType, size: upload.page.length });
        await files.put(keys[1], upload.ruled, { contentType: upload.ruledType, size: upload.ruled.length });
        const at = now().getTime();
        await db.query(
          `INSERT INTO working_pages
             (question_id, try_number, number, image_key, ruled_key, width, height, arrived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (question_id, try_number, number) DO UPDATE SET
             width = excluded.width, height = excluded.height, arrived_at = excluded.arrived_at`,
          [id, current, number, keys[0], keys[1], upload.width, upload.height, at],
        );
        return c.json({ number, width: upload.width, height: upload.height, at });
      })

      // One page of the working, as the student brought it: of the current
      // try, or with `?try=` of a try that was put away.
      .get("/:id/working/pages/:number", async (c) => {
        const named = namedTry(c.req.query("try"));
        const { rows } = await db.query<{ image_key: string }>(
          `SELECT working_pages.image_key FROM working_pages
           JOIN questions ON questions.id = working_pages.question_id
           WHERE questions.id = ? AND questions.user_id = ? AND working_pages.number = ?
             AND working_pages.try_number = COALESCE(?, questions.try_number)`,
          [c.req.param("id"), c.var.user.userId, Number(c.req.param("number")), named],
        );
        const file = rows[0] ? await files.get(rows[0].image_key) : null;
        if (!file) return c.json({ error: "not_found" as const }, 404);
        return new Response(file.body, {
          headers: {
            "Content-Type": file.contentType,
            "Content-Length": String(file.size),
            // Only this student's browser may keep a copy. A page can be taken
            // again in the same place, so the copy is checked each time.
            "Cache-Control": "private, no-cache",
            "X-Content-Type-Options": "nosniff",
          },
        });
      })
  );
}
