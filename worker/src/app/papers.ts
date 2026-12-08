import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import type { Database, FileStore, JobQueue } from "../ports";
import { requireSession, type SessionEnv } from "./auth";
import type { Cut } from "./cut";
import { localDay } from "./model-entry";
import { sniff } from "./questions";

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
 * Once the set of pages is settled, a background job reads them
 * (app/read-paper.ts) and the paper's page asks here how that went.
 *
 * A paper belongs to one student. Every route here looks rows up by id and
 * owner together, so another student's id answers "not found" exactly like
 * an id that does not exist.
 */

export interface PaperDeps {
  db: Database;
  files: FileStore;
  jobs: JobQueue;
  config: Config;
  now: () => Date;
}

const startRequest = z.object({ pages: z.number().int().min(1) });

/** A side of a page in pixels. The browser sends pages no larger than 1600; this is a guard. */
const MAX_SIDE = 10000;

/**
 * A read that has run this long is taken to have died with its job, and the
 * student is offered another try. A paper of 25 pages was read in 26 seconds
 * when cutting was measured.
 */
const READ_GIVEN_UP_MS = 5 * 60 * 1000;

/** See migrations 0004 and 0005 for what each status means. */
type PaperStatus = "arriving" | "arrived" | "reading" | "cut" | "none" | "unread";

interface PaperRow {
  id: string;
  page_count: number;
  status: PaperStatus;
  created_at: number;
  cut: string | null;
  read_started_at: number | null;
}

export function createPaperRoutes(deps: PaperDeps) {
  const { db, files, jobs, config, now } = deps;
  const limits = config.upload;

  const pageKey = (userId: string, id: string, number: number) =>
    `users/${userId}/papers/${id}/page-${number}`;
  const ruledKey = (userId: string, id: string, number: number) =>
    `users/${userId}/papers/${id}/ruled-${number}`;

  async function find(userId: string, id: string): Promise<PaperRow | null> {
    const { rows } = await db.query<PaperRow>(
      `SELECT id, page_count, status, created_at, cut, read_started_at
       FROM papers WHERE id = ? AND user_id = ?`,
      [id, userId],
    );
    return rows[0] ?? null;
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
    return {
      id: paper.id,
      createdAt: paper.created_at,
      pageCount: paper.page_count,
      status: givenUp(paper) ? ("unread" as const) : paper.status,
      pages: rows,
      questions: paper.status === "cut" && paper.cut ? (JSON.parse(paper.cut) as Cut).questions : [],
    };
  }

  return (
    new Hono<SessionEnv>()
      .use(requireSession({ db, now }))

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
        // Every page the paper could have, so that an image whose row was
        // never written is removed as well.
        const keys = Array.from({ length: paper.page_count }, (_, index) => [
          pageKey(userId, paper.id, index + 1),
          ruledKey(userId, paper.id, index + 1),
        ]).flat();
        await db.query(`DELETE FROM papers WHERE id = ? AND user_id = ?`, [paper.id, userId]);
        try {
          await jobs.send({ kind: "delete_files", keys });
        } catch (error) {
          console.error("could not queue the file delete, deleting directly", error);
          await files.delete(keys);
        }
        return c.json({ ok: true as const });
      })
  );
}
