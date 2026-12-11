import type { Database, FileStore, JobQueue } from "../ports";
import { cutRequest, parseCut, type Strip } from "./cut";
import type { ModelEntry } from "./model-entry";
import { matchScheme, parsePoints, pointsRequest } from "./scheme";

/**
 * Reads a mark scheme a student brought (docs/milestones.md, step three).
 * What the model is sent and how its replies are read is in ./scheme.ts and
 * ./cut.ts; both goes were measured in evals/read/ before this was built.
 *
 * It is two kinds of background job (ports/queue.ts):
 *
 * - `read_scheme`, once per mark scheme: the model is shown every page with
 *   its ruler and says which strips mark each question. Those are matched to
 *   the student's questions by number, and each question that was found
 *   gets a row in `question_schemes`.
 * - `read_scheme_points`, once per question found: the model is shown the
 *   pages that question's marking is on and copies out the marking points
 *   of each part.
 *
 * The queue delivers a job at least once and retries it when it throws, so
 * each job takes its row with one statement that only succeeds from the
 * waiting state, and a model that fails does not throw: the row is marked
 * and the student is offered another try. Retrying by itself would pay for
 * the same pages again, up to five times, with nobody having asked.
 */

export interface ReadSchemeDeps {
  db: Database;
  files: FileStore;
  jobs: JobQueue;
  entry: ModelEntry;
  /** companion/scheme-cutting.md, whole. */
  schemeCutting: string;
  /** companion/scheme-points.md, whole. */
  schemePoints: string;
  now: () => Date;
}

type ImageType = "image/jpeg" | "image/png" | "image/webp";

async function imageAt(files: FileStore, key: string) {
  const file = await files.get(key);
  if (!file) throw new Error(`A page of the mark scheme is not in storage: ${key}`);
  return {
    mediaType: file.contentType as ImageType,
    data: new Uint8Array(await new Response(file.body).arrayBuffer()),
  };
}

export async function readScheme(schemeId: string, deps: ReadSchemeDeps): Promise<void> {
  const { db, files, entry, schemeCutting, now } = deps;

  const taken = await db.query<{ user_id: string; paper_id: string | null; question_id: string | null }>(
    `UPDATE schemes SET status = 'reading', read_started_at = ?
     WHERE id = ? AND status = 'arrived'
     RETURNING user_id, paper_id, question_id`,
    [now().getTime(), schemeId],
  );
  const scheme = taken.rows[0];
  if (!scheme) return;

  /** Writes how the reading ended, unless the mark scheme was deleted or taken again meanwhile. */
  const finish = (status: "read" | "none" | "unread") =>
    db.query(`UPDATE schemes SET status = ? WHERE id = ? AND status = 'reading'`, [status, schemeId]);

  try {
    const [{ rows: users }, { rows: pages }, { rows: questions }] = await Promise.all([
      db.query<{ timezone: string }>(`SELECT timezone FROM users WHERE id = ?`, [scheme.user_id]),
      db.query<{ number: number; ruled_key: string }>(
        `SELECT number, ruled_key FROM scheme_pages WHERE scheme_id = ? ORDER BY number`,
        [schemeId],
      ),
      // The questions the mark scheme was brought for: a paper's, in its order, or the one question.
      scheme.paper_id
        ? db.query<{ id: string; number: string | null }>(
            `SELECT id, number FROM questions WHERE paper_id = ? ORDER BY position`,
            [scheme.paper_id],
          )
        : db.query<{ id: string; number: string | null }>(`SELECT id, number FROM questions WHERE id = ?`, [
            scheme.question_id,
          ]),
    ]);
    if (pages.length === 0) throw new Error("The mark scheme has no pages.");
    const images = [];
    for (const page of pages) images.push(await imageAt(files, page.ruled_key));

    let answer = "";
    const events = entry.stream(
      { userId: scheme.user_id, timezone: users[0]?.timezone ?? "UTC" },
      { purpose: "scheme", prepared: false, request: cutRequest(schemeCutting, images) },
    );
    for await (const event of events) {
      if (event.type === "text") answer += event.text;
    }

    const cut = parseCut(answer, pages.length);
    if (!cut) {
      console.error("a mark scheme's reply could not be read", schemeId);
      await finish("unread");
      return;
    }
    // The model counts the pages it was shown: 1, 2, 3. Keep the mark scheme's own page numbers.
    const found = cut.questions.map((question) => ({
      number: question.number,
      strips: question.strips.map((strip) => ({
        ...strip,
        page: pages[strip.page - 1]?.number ?? strip.page,
      })),
    }));
    const matched = matchScheme(found, questions, scheme.paper_id === null);
    if (matched.size === 0) {
      await finish("none");
      return;
    }

    // A question that had a piece of another mark scheme now has this one's.
    await db.batch(
      [...matched].map(([questionId, piece]) => ({
        sql: `INSERT INTO question_schemes (question_id, scheme_id, number, strips, parts, status)
              VALUES (?, ?, ?, ?, NULL, 'waiting')
              ON CONFLICT (question_id) DO UPDATE SET
                scheme_id = excluded.scheme_id, number = excluded.number, strips = excluded.strips,
                parts = NULL, status = 'waiting'`,
        params: [questionId, schemeId, piece.number.slice(0, 16), JSON.stringify(piece.strips)],
      })),
    );
    await finish("read");
    for (const questionId of matched.keys()) {
      await queuePoints(deps, schemeId, questionId);
    }
  } catch (error) {
    // The entry point has already recorded a failed model call.
    console.error("a mark scheme could not be read", schemeId, error);
    await finish("unread");
  }
}

/** Puts the reading of one question's marking points in the queue. One that cannot be queued is marked, so the student can ask again. */
export async function queuePoints(
  { db, jobs }: Pick<ReadSchemeDeps, "db" | "jobs">,
  schemeId: string,
  questionId: string,
) {
  try {
    await jobs.send({ kind: "read_scheme_points", schemeId, questionId });
  } catch (error) {
    console.error("could not queue the reading of a question's marking points", questionId, error);
    await db.query(
      `UPDATE question_schemes SET status = 'failed'
       WHERE question_id = ? AND scheme_id = ? AND status = 'waiting'`,
      [questionId, schemeId],
    );
  }
}

export async function readSchemePoints(
  schemeId: string,
  questionId: string,
  deps: ReadSchemeDeps,
): Promise<void> {
  const { db, files, entry, schemePoints } = deps;

  const taken = await db.query<{ number: string; strips: string }>(
    `UPDATE question_schemes SET status = 'reading'
     WHERE question_id = ? AND scheme_id = ? AND status = 'waiting'
     RETURNING number, strips`,
    [questionId, schemeId],
  );
  const piece = taken.rows[0];
  if (!piece) return;

  /** Unless the question was deleted or given another mark scheme meanwhile. */
  const fail = () =>
    db.query(
      `UPDATE question_schemes SET status = 'failed'
       WHERE question_id = ? AND scheme_id = ? AND status = 'reading'`,
      [questionId, schemeId],
    );

  try {
    const { rows: owners } = await db.query<{ user_id: string; timezone: string }>(
      `SELECT schemes.user_id, users.timezone FROM schemes
       JOIN users ON users.id = schemes.user_id WHERE schemes.id = ?`,
      [schemeId],
    );
    const owner = owners[0];
    if (!owner) throw new Error("The mark scheme is gone.");

    // The pages the question's marking is on, whole and without the ruler, as the student brought them.
    const numbers = [...new Set((JSON.parse(piece.strips) as Strip[]).map((strip) => strip.page))].sort(
      (a, b) => a - b,
    );
    const { rows: pages } = await db.query<{ number: number; image_key: string }>(
      `SELECT number, image_key FROM scheme_pages WHERE scheme_id = ? ORDER BY number`,
      [schemeId],
    );
    const images = [];
    for (const page of pages.filter((each) => numbers.includes(each.number))) {
      images.push(await imageAt(files, page.image_key));
    }
    if (images.length === 0) throw new Error("The question's marking is on no page that is here.");

    let answer = "";
    const events = entry.stream(
      { userId: owner.user_id, timezone: owner.timezone },
      { purpose: "points", prepared: false, request: pointsRequest(schemePoints, piece.number, images) },
    );
    for await (const event of events) {
      if (event.type === "text") answer += event.text;
    }

    const parts = parsePoints(answer);
    if (!parts) {
      console.error("a question's marking points could not be read", questionId);
      await fail();
      return;
    }
    await db.query(
      `UPDATE question_schemes SET parts = ?, status = 'read'
       WHERE question_id = ? AND scheme_id = ? AND status = 'reading'`,
      [JSON.stringify(parts), questionId, schemeId],
    );
  } catch (error) {
    // The entry point has already recorded a failed model call.
    console.error("a question's marking points could not be read", questionId, error);
    await fail();
  }
}
