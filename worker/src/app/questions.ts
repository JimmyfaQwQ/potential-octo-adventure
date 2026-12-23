import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import type { Database, FileStore, JobQueue, ModelEvent } from "../ports";
import { requireSession, type SessionEnv } from "./auth";
import { aboutWorking, deskOf, directionsOf, parseFeedback, shapeOf } from "./feedback-format";
import {
  type LookBefore,
  type LookBeforePhotos,
  type LookEarlier,
  type LookEvent,
  type LookList,
  lookRequest,
  type NumbersLeft,
  readEarlierReply,
  readLookBefore,
} from "./look";
import { CeilingReached, type ModelEntry } from "./model-entry";
import {
  calculationsOf,
  dropFaded,
  enterNoticed,
  enterNumber,
  keepLook,
  listOf,
  type Stored,
  storedOf,
} from "./notice-store";
import { listLineFilter, splitLookAnswer } from "./noticing";
import { type QuestionPart, readLabel } from "./parts";
import { storedTopics, topicOfPart } from "./question-topics";
import {
  schemeKeysOf,
  schemeOfQuestion,
  schemePageOfQuestion,
  schemePointsOf,
  schemeShownOf,
} from "./scheme-store";
import { backOnDesk, dayPhrase, earlierTryOf, namedTry, pageKey, READ_BEFORE, tryKeys } from "./tries-store";
import { workingOf } from "./working-store";

/**
 * The questions a student brought (docs/spec.md, "带题来" and "我的题").
 *
 * A question is one picture, shown as the student brought it. It opens at
 * once; a background job then reads a short name, the parts and their
 * marks off the picture (./read-question.ts), and the student can put
 * right what was read.
 *
 * A question can be tried more than once (migrations/0013_tries.sql). What
 * its row says about skipping, being done and what is left to look at is
 * about the current try; the tries before it are put away (./tries-store.ts).
 *
 * A question belongs to one student. Every route here looks rows up by id
 * and owner together, so another student's id answers "not found" exactly
 * like an id that does not exist.
 */

export interface QuestionDeps {
  db: Database;
  files: FileStore;
  jobs: JobQueue;
  /** The only way to the model. */
  entry: ModelEntry;
  /** companion/instructions.md, whole. */
  instructions: string;
  /** companion/list.md, whole: how the companion keeps its list about a student who asked it to remember. */
  listInstructions: string;
  config: Config;
  now: () => Date;
}

/** How the reading of a question's parts stands (migrations/0007_question_parts.sql). */
export type ReadStatus = "waiting" | "reading" | "read" | "unsure" | "failed";

/** The parts kept for a question, or null when none have been read. */
export function storedParts(json: string | null): QuestionPart[] | null {
  if (json === null) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as QuestionPart[]) : null;
  } catch {
    return null;
  }
}

/** How long a direction kept for the desk may be: its row shows one line of it. */
const TO_LOOK_AT_MAX = 200;

/** "Flag to come back", while a paper is worked straight through (migrations/0017_whole_paper.sql). */
const flagRequest = z.object({ flagged: z.boolean() });

/** Ending a try by the mark scheme: the part the student was on, when the page knows it. */
const endRequest = z.object({ part: z.string().max(24).optional() });

/** The try the browser saw as the current one when the student started on a clean page. */
const tryRequest = z.object({ after: z.number().int().min(1) });

/** The parts a student sends when they put right what was read: at most 40, each a label and its marks. */
const partsRequest = z.object({
  parts: z
    .array(z.object({ label: z.string().max(24), marks: z.number().int().min(1).max(99).nullable() }))
    .max(40),
});

export type ImageType = "image/jpeg" | "image/png" | "image/webp";

/** The image type the bytes really are, whatever the request claimed. */
export function sniff(bytes: Uint8Array): ImageType | null {
  const starts = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  // "RIFF" then four size bytes then "WEBP".
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42) {
    return "image/webp";
  }
  return null;
}

export function createQuestionRoutes(deps: QuestionDeps) {
  const { db, files, jobs, entry, instructions, listInstructions, config, now } = deps;
  const maxBytes = config.upload.maxImageBytes;

  /** How long after its mark scheme was read a question is back on the desk, and how long it stays there. */
  const back = { after: config.tries.comesBackAfterDays, stays: config.tries.staysBackDays };

  /** The question's current try, or null when the question is not this student's. */
  async function currentTry(userId: string, id: string): Promise<number | null> {
    const { rows } = await db.query<{ try_number: number }>(
      `SELECT try_number FROM questions WHERE id = ? AND user_id = ?`,
      [id, userId],
    );
    return rows[0]?.try_number ?? null;
  }

  async function owns(userId: string, id: string): Promise<boolean> {
    const { rows } = await db.query(`SELECT 1 FROM questions WHERE id = ? AND user_id = ?`, [id, userId]);
    return rows.length > 0;
  }

  return (
    new Hono<SessionEnv>()
      .use(requireSession({ db, now }))

      // The desk: this student's questions, newest first, each with what the
      // desk says about it (board: PracticeHome). The questions of a paper
      // are listed under the paper (app/papers.ts), not here.
      .get("/", async (c) => {
        const { rows } = await db.query<{
          id: string;
          created_at: number;
          title: string | null;
          skipped_at: number | null;
          done_at: number | null;
          done_by: string | null;
          to_look_at: string | null;
          try_number: number;
          read_before: number;
        }>(
          `SELECT id, created_at, title, skipped_at, done_at, done_by, to_look_at, try_number,
                  ${READ_BEFORE} AS read_before
           FROM questions
           WHERE user_id = ? AND paper_id IS NULL ORDER BY created_at DESC, id`,
          [c.var.user.userId],
        );
        return c.json({
          questions: rows.map((row) => ({
            id: row.id,
            createdAt: row.created_at,
            title: row.title,
            /** When the student skipped it, or null (migrations/0010_question_tries.sql). */
            skippedAt: row.skipped_at,
            /** When its try ended, or null while it is being worked on. */
            doneAt: row.done_at,
            /** The first thing the companion gave to try when it last looked, or null (migrations/0011_question_look.sql). */
            toLookAt: row.to_look_at,
            /** How many times the question has been tried, the current try included. */
            tries: row.try_number,
            /** From when until when the question is back on the desk after its mark scheme was read, or null (./tries-store.ts). */
            back: backOnDesk(
              { doneAt: row.done_at, doneBy: row.done_by, readBefore: row.read_before === 1 },
              back,
            ),
          })),
        });
      })

      // Bring a question: the request body is the photo itself.
      .post("/", async (c) => {
        // Refuse an oversized upload before reading it, when its size is declared.
        const declared = Number(c.req.header("Content-Length") ?? 0);
        if (declared > maxBytes) return c.json({ error: "too_large" as const, maxBytes }, 413);

        const bytes = new Uint8Array(await c.req.arrayBuffer());
        if (bytes.length === 0) return c.json({ error: "not_an_image" as const }, 400);
        if (bytes.length > maxBytes) return c.json({ error: "too_large" as const, maxBytes }, 413);

        const type = sniff(bytes);
        if (!type) return c.json({ error: "not_an_image" as const }, 400);

        const id = crypto.randomUUID();
        const key = `users/${c.var.user.userId}/questions/${id}/question`;
        const time = now().getTime();

        // File first: a row must never point at a photo that is not there.
        await files.put(key, bytes, { contentType: type, size: bytes.length });
        try {
          await db.query(
            `INSERT INTO questions (id, user_id, image_key, image_type, image_bytes, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, c.var.user.userId, key, type, bytes.length, time],
          );
        } catch (error) {
          await files.delete([key]).catch(() => undefined);
          throw error;
        }
        // Its name, parts and marks are read in the background. A question whose
        // reading could not be queued still opens and works, without parts.
        await jobs.send({ kind: "read_question", questionId: id }).catch((error) => {
          console.error("could not queue the reading of a question", id, error);
        });
        return c.json({ id, createdAt: time }, 201);
      })

      .get("/:id", async (c) => {
        const { rows } = await db.query<{
          id: string;
          created_at: number;
          number: string | null;
          title: string | null;
          parts: string | null;
          topics: string | null;
          on_part: string | null;
          read_status: ReadStatus;
          paper_id: string | null;
          no_scheme: number | null;
          skipped_at: number | null;
          done_at: number | null;
          done_by: string | null;
          on_paper: number;
          try_number: number;
          read_before: number;
          position: number | null;
          flagged: number;
          way: string | null;
          paper_done_at: number | null;
          checked_in_at: number | null;
          checks_in: number;
        }>(
          `SELECT questions.id, questions.created_at, questions.number, questions.title, questions.parts,
                  questions.topics, questions.on_part,
                  questions.read_status, questions.paper_id, papers.no_scheme,
                  questions.skipped_at, questions.done_at, questions.done_by, questions.on_paper,
                  questions.try_number, ${READ_BEFORE} AS read_before,
                  questions.position, questions.flagged, papers.way, papers.done_at AS paper_done_at,
                  questions.checked_in_at, users.checks_in
           FROM questions JOIN users ON users.id = questions.user_id
                LEFT JOIN papers ON papers.id = questions.paper_id
           WHERE questions.id = ? AND questions.user_id = ?`,
          [c.req.param("id"), c.var.user.userId],
        );
        const row = rows[0];
        if (!row) return c.json({ error: "not_found" as const }, 404);
        // The page shows the companion's dot hollow once the day's looks are
        // used up. It is told only that, never a count (docs/decisions.md).
        const { reached } = await entry.allowance(c.var.user);
        const scheme = await schemeOfQuestion(db, c.var.user.userId, row.id, now());
        const found = await db.query(`SELECT 1 FROM question_schemes WHERE question_id = ?`, [row.id]);
        const { pages, look } = await workingOf(db, row.id);
        const earlier = await earlierTryOf(db, row.id, row.try_number);
        // A paper that is being worked straight through (board: WholeScreen):
        // the page shows the paper's questions in a row, and the companion
        // keeps quiet. Null for every other question.
        const sitting =
          row.paper_id && row.way === "through" && row.paper_done_at === null
            ? {
                place: row.position ?? 1,
                flagged: row.flagged === 1,
                questions: (
                  await db.query<{
                    id: string;
                    position: number;
                    number: string | null;
                    written_at: number | null;
                    flagged: number;
                  }>(
                    `SELECT id, position, number, written_at, flagged FROM questions
                     WHERE paper_id = ? ORDER BY position`,
                    [row.paper_id],
                  )
                ).rows.map((each) => ({
                  id: each.id,
                  place: each.position,
                  number: each.number,
                  written: each.written_at !== null,
                  flagged: each.flagged === 1,
                })),
              }
            : null;
        return c.json({
          id: row.id,
          createdAt: row.created_at,
          ceilingReached: reached,
          number: row.number,
          title: row.title,
          /** Null until the question has been read; empty for a question without parts. */
          parts: storedParts(row.parts),
          /** The topic of the syllabus each part is on, by the part's label (./question-topics.ts). */
          topics: storedTopics(row.topics),
          /** The part the student was on when the companion last looked, or when they asked for the mark scheme. */
          onPart: row.on_part,
          read: row.read_status,
          /** How the question's mark scheme stands, or null when it has none (./scheme-store.ts). */
          scheme,
          /**
           * The question's marking has been found on the pages of a mark
           * scheme, so those pages can be shown, also while its marking
           * points are still being copied out or could not be.
           */
          schemeFound: found.rows.length > 0,
          /** When the student skipped the question, or null (migrations/0010_question_tries.sql). */
          skippedAt: row.skipped_at,
          /** When and how this try ended, or null while the question is being worked on. */
          done: row.done_at !== null && row.done_by !== null ? { at: row.done_at, by: row.done_by } : null,
          /** The paper the question was cut from, and whether the student has said they have no mark scheme for it. */
          paper: row.paper_id ? { id: row.paper_id, noScheme: row.no_scheme === 1 } : null,
          sitting,
          /** The student is working on this question on paper, not on screen (migrations/0012_working_on_paper.sql). */
          onPaper: row.on_paper === 1,
          /** The photos of the working that were brought, and what the companion last said about them (./working-store.ts). */
          working: { pages, look },
          /** Which try this is, counted from 1 (migrations/0013_tries.sql). */
          try: row.try_number,
          /** The try before this one, which is put away; null on a first try (./tries-store.ts). */
          earlier,
          /** From when until when the question is back on the desk after its mark scheme was read, or null. */
          back: backOnDesk(
            { doneAt: row.done_at, doneBy: row.done_by, readBefore: row.read_before === 1 },
            back,
          ),
          /** Reading the whole mark scheme on this try would bring the question back in a few days: it has not come back before. */
          wouldComeBack: row.read_before !== 1,
          /**
           * Whether the companion may still ask "How's it going?" here: at most
           * once a question, not while a paper is worked straight through, and
           * not when the student has switched it off in Settings.
           */
          checkIn: row.checks_in === 1 && row.checked_in_at === null && sitting === null,
        });
      })

      // The student starts on a clean page (boards: EarlierOpen, "Try it again
      // on a clean page"; PracticeReturn, "Start on a clean page instead").
      // The current try is put away as it stands and the next one becomes the
      // current one, with nothing in it. The browser asks when the student
      // first writes on the clean page, or brings a photo for it, and not
      // before: a clean page that was only looked at changes nothing.
      //
      // `after` is the try the browser saw as the current one. When the
      // question has moved on from it, the try was started already (this
      // request is a second try at sending it), and when the current try is
      // not done and holds nothing, there is nothing to put away: both answer
      // with the current try as it is.
      .post(
        "/:id/tries",
        zValidator("json", tryRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const userId = c.var.user.userId;
          const id = c.req.param("id");
          const { after } = c.req.valid("json");
          const { rows } = await db.query<{ try_number: number; done_at: number | null }>(
            `SELECT try_number, done_at FROM questions WHERE id = ? AND user_id = ?`,
            [id, userId],
          );
          const row = rows[0];
          if (!row) return c.json({ error: "not_found" as const }, 404);
          if (after !== row.try_number) return c.json({ try: row.try_number, started: false });
          if (row.done_at === null) {
            const working = await workingOf(db, id, row.try_number);
            const page =
              working.pages.length > 0 ? null : await files.get(pageKey(userId, id, row.try_number));
            await page?.body.cancel();
            if (working.pages.length === 0 && !page) return c.json({ try: row.try_number, started: false });
          }

          const time = now().getTime();
          // Both or neither, and only while the question is still on the try that was seen.
          const [, moved] = await db.batch([
            {
              sql: `INSERT INTO question_tries
                      (question_id, number, ended_by, ended_at, on_paper, paper_answer, paper_seen)
                    SELECT id, try_number, COALESCE(done_by, 'set_aside'), COALESCE(done_at, skipped_at, ?),
                           on_paper, paper_answer, paper_seen
                    FROM questions WHERE id = ? AND user_id = ? AND try_number = ?`,
              params: [time, id, userId, after],
            },
            {
              sql: `UPDATE questions
                    SET try_number = try_number + 1, try_started_at = ?, skipped_at = NULL, done_at = NULL,
                        done_by = NULL, to_look_at = NULL, paper_answer = NULL, paper_seen = NULL
                    WHERE id = ? AND user_id = ? AND try_number = ?`,
              params: [time, id, userId, after],
            },
          ]);
          const started = (moved?.changes ?? 0) > 0;
          // The try that was put away is over.
          return c.json(
            { try: started ? after + 1 : ((await currentTry(userId, id)) ?? after), started },
            201,
          );
        },
      )

      // The student has checked the parts that were read, and corrected them
      // where needed (UploadConfirm). What they send is the question's parts
      // from now on, also when a reading is still on its way.
      .put(
        "/:id/parts",
        zValidator("json", partsRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const parts: QuestionPart[] = [];
          for (const part of c.req.valid("json").parts) {
            const label = readLabel(part.label);
            if (!label) return c.json({ error: "bad_request" as const }, 400);
            parts.push({ label, marks: part.marks });
          }
          const saved = await db.query(
            `UPDATE questions SET parts = ?, read_status = 'read' WHERE id = ? AND user_id = ? RETURNING id`,
            [JSON.stringify(parts), c.req.param("id"), c.var.user.userId],
          );
          if (saved.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
          return c.json({ parts, read: "read" as const });
        },
      )

      // "Flag to come back", and taking the flag off again.
      .put(
        "/:id/flag",
        zValidator("json", flagRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const { flagged } = c.req.valid("json");
          const kept = await db.query(
            `UPDATE questions SET flagged = ? WHERE id = ? AND user_id = ? RETURNING id`,
            [flagged ? 1 : 0, c.req.param("id"), c.var.user.userId],
          );
          if (kept.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
          return c.json({ flagged });
        },
      )

      // "Skip for now" (docs/spec.md, "卡住了": "题目连同草稿原样回到桌面"). Nothing
      // about the question changes but that it is marked as skipped.
      .post("/:id/skip", async (c) => {
        const time = now().getTime();
        const skipped = await db.query(
          `UPDATE questions SET skipped_at = ? WHERE id = ? AND user_id = ? AND done_at IS NULL RETURNING id`,
          [time, c.req.param("id"), c.var.user.userId],
        );
        if (skipped.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
        return c.json({ skippedAt: time });
      })

      // "Undo" after a skip, and the student writing on a skipped question again.
      .delete("/:id/skip", async (c) => {
        const back = await db.query(
          `UPDATE questions SET skipped_at = NULL WHERE id = ? AND user_id = ? RETURNING id`,
          [c.req.param("id"), c.var.user.userId],
        );
        if (back.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
        return c.json({ ok: true as const });
      })

      // The companion has just asked "How's it going?" (migrations/0021_check_in.sql).
      .post("/:id/checked-in", async (c) => {
        const asked = await db.query(
          `UPDATE questions SET checked_in_at = COALESCE(checked_in_at, ?) WHERE id = ? AND user_id = ? RETURNING id`,
          [now().getTime(), c.req.param("id"), c.var.user.userId],
        );
        if (asked.rows.length === 0) return c.json({ error: "not_found" as const }, 404);
        return c.json({ ok: true as const });
      })

      // The student asked to see the whole mark scheme, which ends this try
      // ("看完整评分标准：先确认，结束本次作答"). Refused while the question's
      // marking has not been found on any pages: there is nothing to show.
      // Asking again for a try that has ended changes nothing.
      .post(
        "/:id/end",
        zValidator("json", endRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const id = c.req.param("id");
          if (!(await owns(c.var.user.userId, id))) return c.json({ error: "not_found" as const }, 404);
          if (!(await schemeShownOf(db, c.var.user.userId, id))) {
            return c.json({ error: "no_mark_scheme" as const }, 409);
          }
          // The page says which part the student was on, when it knows: the page
          // beside the mark scheme offers a closer look at that part's topic.
          const part = readLabel(c.req.valid("json").part) || null;
          await db.query(
            `UPDATE questions
           SET done_at = ?, done_by = 'mark_scheme', skipped_at = NULL, on_part = COALESCE(?, on_part)
           WHERE id = ? AND user_id = ? AND done_at IS NULL`,
            [now().getTime(), part, id, c.var.user.userId],
          );
          return c.json({ ok: true as const });
        },
      )

      // "That's it for now", pressed after the companion said there was
      // nothing to change in the question's last part: the question is done
      // (docs/decisions.md). Asking again changes nothing, and a try that
      // ended with the mark scheme stays ended that way.
      .post("/:id/done", async (c) => {
        const id = c.req.param("id");
        if (!(await owns(c.var.user.userId, id))) return c.json({ error: "not_found" as const }, 404);
        await db.query(
          `UPDATE questions SET done_at = ?, done_by = 'nothing_to_change', skipped_at = NULL
           WHERE id = ? AND user_id = ? AND done_at IS NULL`,
          [now().getTime(), id, c.var.user.userId],
        );
        return c.json({ ok: true as const });
      })

      // What the Stuck menu shows of the question's mark scheme: its marking
      // points, and where its marking is on the pages the student brought
      // (./scheme-store.ts).
      .get("/:id/scheme", async (c) => {
        const shown = await schemeShownOf(db, c.var.user.userId, c.req.param("id"));
        if (!shown) return c.json({ error: "not_found" as const }, 404);
        return c.json(shown);
      })

      // One page of the question's mark scheme, as the student brought it.
      .get("/:id/scheme/pages/:number", async (c) => {
        const key = await schemePageOfQuestion(
          db,
          c.var.user.userId,
          c.req.param("id"),
          Number(c.req.param("number")),
        );
        const file = key ? await files.get(key) : null;
        if (!file) return c.json({ error: "not_found" as const }, 404);
        return new Response(file.body, {
          headers: {
            "Content-Type": file.contentType,
            "Content-Length": String(file.size),
            // Only this student's browser may keep a copy, and not for long: another mark scheme can take this one's place.
            "Cache-Control": "private, max-age=300",
            "X-Content-Type-Options": "nosniff",
          },
        });
      })

      // "Show my working". The request is a form with the page of working as
      // a PNG, which the browser rendered (docs/decisions.md, "给伴侣看一页"),
      // and on a second look a `before` field: what the companion said last
      // time and which lines changed since. A body that is just the PNG is
      // accepted too. For working on paper the form has `paper` and no page:
      // the companion is shown the photos that were brought, and told what
      // it said about them last time, which is kept here. The companion is
      // also told the question's parts and, when the student brought its
      // mark scheme, the marking points. On a new try at the question it is
      // also shown the try before it, until it has said how the two differ:
      // that try's photos are kept here; a page written on screen is drawn
      // by the browser, which sends it as `earlier`, with what the companion
      // last said about it as `earlierSaid`. For a student who asked it to
      // remember how they work, the companion is shown its list about them
      // too, and ends its answer with what this working adds to it; those
      // lines are kept here and are not passed on (./noticing.ts). The
      // reply streams back as one LookEvent per line.
      .post("/:id/look", async (c) => {
        const { rows } = await db.query<{
          image_key: string;
          parts: string | null;
          topics: string | null;
          try_number: number;
        }>(`SELECT image_key, parts, topics, try_number FROM questions WHERE id = ? AND user_id = ?`, [
          c.req.param("id"),
          c.var.user.userId,
        ]);
        const topics = storedTopics(rows[0]?.topics ?? null);
        const photo = rows[0] ? await files.get(rows[0].image_key) : null;
        if (!photo) return c.json({ error: "not_found" as const }, 404);

        let page: Uint8Array | null = null;
        let before: LookBefore | LookBeforePhotos | null = null;
        /** For working on paper: the photos the companion is shown, and the mark that says which they are. */
        let photos: { mediaType: ImageType; data: Uint8Array }[] | null = null;
        let seen = "";
        // The question's parts as they are kept, and the one the page says the student is on.
        const parts = storedParts(rows[0]?.parts ?? null) ?? [];
        let current: string | null = null;
        /** What the browser sent of the try before this one. */
        let earlierPage: Uint8Array | null = null;
        let earlierSaid: string | null = null;
        if ((c.req.header("Content-Type") ?? "").startsWith("multipart/form-data")) {
          const form = await c.req.formData();
          const drawn = form.get("earlier");
          if (drawn !== null && typeof drawn !== "string") {
            const bytes = new Uint8Array(await drawn.arrayBuffer());
            if (sniff(bytes) === "image/png" && bytes.length <= maxBytes) earlierPage = bytes;
          }
          earlierSaid = readEarlierReply(form.get("earlierSaid"));
          const part = readLabel(form.get("part"));
          if (part && parts.some((each) => each.label === part)) current = part;
          const file = form.get("page");
          const sent = form.get("before");
          if (form.get("paper") !== null) {
            const working = await workingOf(db, c.req.param("id"));
            if (working.pages.length === 0) return c.json({ error: "no_working" as const }, 409);
            photos = [];
            for (const key of working.ruledKeys) {
              const ruled = await files.get(key);
              if (!ruled) return c.json({ error: "no_working" as const }, 409);
              photos.push({
                mediaType: ruled.contentType as ImageType,
                data: new Uint8Array(await new Response(ruled.body).arrayBuffer()),
              });
            }
            seen = working.seen;
            if (working.look) before = { answer: working.look.answer, photographedAgain: true };
          } else if (typeof file === "string" || file === null) {
            return c.json({ error: "not_a_page" as const }, 400);
          } else {
            page = new Uint8Array(await file.arrayBuffer());
          }
          if (page && typeof sent === "string") {
            try {
              before = readLookBefore(JSON.parse(sent));
            } catch {
              // Not JSON: the look goes ahead as a first look.
            }
          }
        } else {
          page = new Uint8Array(await c.req.arrayBuffer());
        }
        if (page) {
          if (sniff(page) !== "image/png") return c.json({ error: "not_a_page" as const }, 400);
          if (page.length > maxBytes) return c.json({ error: "too_large" as const, maxBytes }, 413);
        }
        const working = photos ? { photos } : page ? { mediaType: "image/png" as const, data: page } : null;
        if (!working) return c.json({ error: "not_a_page" as const }, 400);
        // The marking points of the question's mark scheme, when the student brought one and it has been read.
        const scheme = await schemePointsOf(db, c.var.user.userId, c.req.param("id"));

        // The try before this one, while the companion has not yet set the two side by side on this try.
        let earlier: LookEarlier | null = null;
        const put = await earlierTryOf(db, c.req.param("id"), rows[0]?.try_number ?? 1);
        if (put && !(before && /^last_time:/m.test(before.answer))) {
          const pages: { mediaType: ImageType; data: Uint8Array }[] = [];
          if (put.onPaper) {
            const { imageKeys } = await workingOf(db, c.req.param("id"), put.number);
            for (const key of imageKeys) {
              const file = await files.get(key);
              if (!file) continue;
              pages.push({
                mediaType: file.contentType as ImageType,
                data: new Uint8Array(await new Response(file.body).arrayBuffer()),
              });
            }
          } else if (earlierPage) {
            pages.push({ mediaType: "image/png", data: earlierPage });
          }
          if (pages.length > 0) {
            earlier = {
              when: dayPhrase(put.endedAt, now(), c.var.user.timezone),
              pages,
              reply: put.onPaper ? put.answer : earlierSaid,
            };
          }
        }

        // The companion's list about the student, for one who asked it to
        // remember how they work (docs/decisions.md, "伴侣对学生的了解"): the
        // whole of it, from the first look after they said yes. `stored` is
        // kept as it was sent, because the answer names lines by number.
        const onTry = rows[0]?.try_number ?? 1;
        let stored: Stored[] | null = null;
        let list: LookList | null = null;
        if (c.var.user.remembers === true) {
          await dropFaded(db, c.var.user.userId, config.noticing, now());
          stored = await storedOf(db, c.var.user.userId);
          list = {
            instructions: listInstructions,
            lines: listOf(
              stored,
              { questionId: c.req.param("id"), tryNumber: onTry },
              config.noticing,
              now(),
            ),
          };
        }
        const listed = stored?.length ?? 0;

        // What the companion does with a page on which only the numbers are
        // left (docs/decisions.md, 2026-12-20): the student can go on once
        // it has lately seen them carry enough calculations through to a
        // right number. For a student who did not ask to be remembered
        // nothing is counted, so it asks for the number every time.
        let numbersLeft: NumbersLeft = "finish";
        if (c.var.user.remembers === true) {
          const needed = config.noticing.goesOnAfterRight;
          const { rightInARow } = await calculationsOf(db, c.var.user.userId, needed);
          if (rightInARow >= needed) numbersLeft = "next";
        }

        const events = entry.stream(c.var.user, {
          purpose: "look",
          prepared: false,
          request: lookRequest(
            instructions,
            {
              mediaType: photo.contentType as ImageType,
              data: new Uint8Array(await new Response(photo.body).arrayBuffer()),
            },
            working,
            before,
            { parts, current },
            scheme,
            earlier,
            list,
            numbersLeft,
          ),
          // The student pressing Cancel closes the request, which stops the model.
          signal: c.req.raw.signal,
          // The same test the page uses before it shows a reply (web/src/look.ts).
          accept: (answer) => shapeOf(parseFeedback(splitLookAnswer(answer, listed).reply)) !== null,
        });

        // The first event is awaited before anything is sent, so that the two
        // refusals a look can meet at its start have a proper status.
        let waiting: IteratorResult<ModelEvent> | null;
        try {
          waiting = await events.next();
        } catch (error) {
          if (error instanceof CeilingReached) return c.json({ error: "ceiling_reached" as const }, 429);
          console.error("a look failed before its first word", error);
          return c.json({ error: "read_failed" as const }, 502);
        }

        const encoder = new TextEncoder();
        const line = (event: LookEvent) => encoder.encode(`${JSON.stringify(event)}\n`);
        const user = c.var.user;
        const questionId = c.req.param("id");
        const tryNumber = onTry;
        /** The answer as it arrives: the reply to the student, and after it the lines for the list. */
        let answered = "";
        /** Holds the lines for the list back from the page. Without a list every line is the student's. */
        const shown = stored ? listLineFilter() : null;

        const body = new ReadableStream<Uint8Array>({
          async pull(controller) {
            try {
              let next = waiting ?? (await events.next());
              waiting = null;
              // A piece of the answer can be all held back: the start of a
              // line that may be one for the list. A pull that passes
              // nothing on is not asked again, so it reads on until it has
              // something for the page.
              while (!next.done && next.value.type === "text") {
                answered += next.value.text;
                const text = shown ? shown.push(next.value.text) : next.value.text;
                if (text !== "") {
                  controller.enqueue(line({ type: "text", text }));
                  return;
                }
                next = await events.next();
              }
              if (next.done) {
                controller.close();
              } else {
                const rest = shown?.end() ?? "";
                if (rest !== "") controller.enqueue(line({ type: "text", text: rest }));
                // What the student was shown, and what the answer says the working adds to the list.
                const { reply: said, noticed } = stored
                  ? splitLookAnswer(answered, stored.length)
                  : { reply: answered, noticed: null };
                // The answer is whole. Let the entry point write it to the
                // accounts before asking how many looks are left.
                await events.next();
                // The desk says what is left to look at in the question
                // (board: PracticeHome): the few words the companion wrote
                // for it, or nothing once the companion would change
                // nothing. A reply that came without those words still has
                // its first thing to try, which is better than a row that
                // says nothing. Other replies (an empty page, safety) say
                // nothing about the working.
                const feedback = parseFeedback(said);
                const shape = shapeOf(feedback);
                if (aboutWorking(shape)) {
                  const first =
                    shape === "direction"
                      ? (deskOf(feedback.lines) ?? directionsOf(feedback.lines)[0]?.text)
                      : undefined;
                  // The part the student is on is kept with it, and, when the
                  // companion pointed at something, the topic of that part and
                  // the time (migrations/0019_question_topics.sql).
                  const pointed = shape === "direction" ? topicOfPart(topics, current) : null;
                  await db
                    .query(
                      `UPDATE questions
                       SET to_look_at = ?, on_part = ?,
                           pointed_topic = COALESCE(?, pointed_topic),
                           pointed_at = COALESCE(?, pointed_at)
                       WHERE id = ? AND user_id = ?`,
                      [
                        first?.slice(0, TO_LOOK_AT_MAX) ?? null,
                        current,
                        pointed,
                        pointed ? now().getTime() : null,
                        questionId,
                        user.userId,
                      ],
                    )
                    .catch((error) => console.error("could not keep what is left to look at", error));
                  // Every reply about the working is kept with its try: the page that
                  // asks whether to remember waits for the first one, and a try that
                  // is put away is read again with what was said about it.
                  const at = now().getTime();
                  await keepLook(db, { questionId, tryNumber, answer: said.trim(), at }).catch((error) =>
                    console.error("could not keep a reply with its try", error),
                  );
                  // What the working adds to the list is kept with the same look. A
                  // reply that is not about the working adds nothing.
                  if (stored && noticed) {
                    if (noticed.unknown.length > 0) {
                      console.error("lines for the list could not be used", questionId, noticed.unknown);
                    }
                    await enterNoticed(db, user.userId, stored, noticed, { questionId, tryNumber, at }).catch(
                      (error) => console.error("could not keep what a look adds to the list", error),
                    );
                    // And whether the numbers the working reaches are right, which the
                    // next page with only the numbers left is answered by.
                    if (noticed.number) {
                      await enterNumber(db, user.userId, noticed.number, { questionId, tryNumber, at }).catch(
                        (error) => console.error("could not keep how a calculation came out", error),
                      );
                    }
                  }
                }
                // What the companion said about the photos is kept with the
                // question, with which photos they were: the page shows its
                // notes on them again, and the next look is told of it. What
                // the site says about safety is not something to say again,
                // and a page read as empty leaves nothing to compare with.
                if (photos && shape !== null && shape !== "safety" && shape !== "empty") {
                  await db
                    .query(
                      `UPDATE questions SET paper_answer = ?, paper_seen = ? WHERE id = ? AND user_id = ?`,
                      [said.trim(), seen, questionId, user.userId],
                    )
                    .catch((error) => console.error("could not keep the answer about the photos", error));
                }
                const allowance = await entry.allowance(user);
                controller.enqueue(line({ type: "done", near: allowance.near, reached: allowance.reached }));
                controller.close();
              }
            } catch (error) {
              // The entry point has already recorded the failure, and that this look does not count.
              console.error("a look failed partway", error);
              try {
                controller.enqueue(line({ type: "failed" }));
                controller.close();
              } catch {
                // The student cancelled: nobody is reading any more.
              }
            }
          },
          async cancel() {
            await events.return(undefined);
          },
        });

        return new Response(body, {
          headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
        });
      })

      // The photo, as it was uploaded.
      .get("/:id/image", async (c) => {
        const { rows } = await db.query<{ image_key: string }>(
          `SELECT image_key FROM questions WHERE id = ? AND user_id = ?`,
          [c.req.param("id"), c.var.user.userId],
        );
        const file = rows[0] ? await files.get(rows[0].image_key) : null;
        if (!file) return c.json({ error: "not_found" as const }, 404);
        return new Response(file.body, {
          headers: {
            "Content-Type": file.contentType,
            "Content-Length": String(file.size),
            // Only this student's browser may keep a copy. A question's photo never changes.
            "Cache-Control": "private, max-age=86400, immutable",
            "X-Content-Type-Options": "nosniff",
          },
        });
      })

      // The student's page of ink for this question, as the ink core saved it:
      // of the current try, or with `?try=` of that try, which may be one that
      // was put away. The backend stores the bytes without reading them.
      .get("/:id/page", async (c) => {
        const id = c.req.param("id");
        const current = await currentTry(c.var.user.userId, id);
        const named = namedTry(c.req.query("try"));
        if (current === null || (named !== null && (named < 1 || named > current))) {
          return c.json({ error: "not_found" as const }, 404);
        }
        const file = await files.get(pageKey(c.var.user.userId, id, named ?? current));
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

      // Saving goes to the current try. A save that says which try it is of
      // is refused when the question has moved on from that try: the tab it
      // comes from is behind, and its page must not land on the new try.
      .put("/:id/page", async (c) => {
        const id = c.req.param("id");
        const current = await currentTry(c.var.user.userId, id);
        if (current === null) return c.json({ error: "not_found" as const }, 404);
        const named = namedTry(c.req.query("try"));
        if (named !== null && named !== current) return c.json({ error: "not_current" as const }, 409);
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        if (bytes.length === 0) return c.json({ error: "empty" as const }, 400);
        if (bytes.length > config.upload.maxPageBytes) {
          return c.json({ error: "too_large" as const, maxBytes: config.upload.maxPageBytes }, 413);
        }
        await files.put(pageKey(c.var.user.userId, id, current), bytes, {
          contentType: "application/octet-stream",
          size: bytes.length,
        });
        // From the first save on, the question has something written for it.
        await db.query(`UPDATE questions SET written_at = ? WHERE id = ? AND written_at IS NULL`, [
          now().getTime(),
          id,
        ]);
        return c.json({ ok: true as const });
      })

      // "学生随时可以删除一道题": the row goes now, the photo and the ink right after.
      .delete("/:id", async (c) => {
        // Asked first: the rows of the question's mark schemes go with the question.
        const schemes = await schemeKeysOf(db, c.var.user.userId, { questionId: c.req.param("id") });
        const deleted = await db.query<{ image_key: string; try_number: number }>(
          `DELETE FROM questions WHERE id = ? AND user_id = ? RETURNING image_key, try_number`,
          [c.req.param("id"), c.var.user.userId],
        );
        const row = deleted.rows[0];
        if (!row) return c.json({ error: "not_found" as const }, 404);

        // The queue retries a failed delete, so the photo is not left behind
        // by one bad call. If even queueing fails, try once directly.
        const keys = [
          row.image_key,
          // The working of every try, on screen and photographed.
          ...tryKeys(c.var.user.userId, c.req.param("id"), row.try_number, config.upload.maxWorkingPages),
          ...schemes,
        ];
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
