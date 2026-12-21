import type { Database, FileStore } from "../ports";
import type { SyllabusGroup } from "../syllabus";
import type { ModelEntry } from "./model-entry";
import { parseParts, partsRequest } from "./parts";

/**
 * Reads a question once it has been brought: shows its picture to the model
 * and keeps the short name, the parts and the marks it reads
 * (docs/milestones.md, step three), and the topic of the syllabus each
 * part is on (step eleven).
 *
 * This runs as a background job (ports/queue.ts, `read_question`), so the
 * question opens at once and what is read arrives a few seconds later. The
 * queue delivers a job at least once and retries it when it throws, so:
 *
 * - The question is taken with one statement that only succeeds while it is
 *   'waiting'. A second delivery finds it already taken and does nothing.
 * - A model that fails, or answers with something that cannot be used, does
 *   not throw. The question is marked 'failed' and works as it did before
 *   there were parts. Retrying by itself would pay for the same picture
 *   again, up to five times, with nobody having asked.
 */

export interface ReadQuestionDeps {
  db: Database;
  files: FileStore;
  entry: ModelEntry;
  /** companion/parts.md, whole. */
  parts: string;
  /** The syllabus the topics are chosen from. */
  config: { syllabus: readonly SyllabusGroup[] };
}

type ImageType = "image/jpeg" | "image/png" | "image/webp";

export async function readQuestion(questionId: string, deps: ReadQuestionDeps): Promise<void> {
  const { db, files, entry, parts, config } = deps;

  const taken = await db.query<{ user_id: string; image_key: string }>(
    `UPDATE questions SET read_status = 'reading'
     WHERE id = ? AND read_status = 'waiting'
     RETURNING user_id, image_key`,
    [questionId],
  );
  const question = taken.rows[0];
  if (!question) return;

  /** Writes how the reading ended, unless the question was deleted or the student has set its parts meanwhile. */
  const fail = () =>
    db.query(`UPDATE questions SET read_status = 'failed' WHERE id = ? AND read_status = 'reading'`, [
      questionId,
    ]);

  try {
    const [{ rows: users }, picture] = await Promise.all([
      db.query<{ timezone: string }>(`SELECT timezone FROM users WHERE id = ?`, [question.user_id]),
      files.get(question.image_key),
    ]);
    if (!picture) throw new Error("The question's picture is not in storage.");

    let answer = "";
    const events = entry.stream(
      { userId: question.user_id, timezone: users[0]?.timezone ?? "UTC" },
      {
        purpose: "parts",
        prepared: false,
        request: partsRequest(
          parts,
          {
            mediaType: picture.contentType as ImageType,
            data: new Uint8Array(await new Response(picture.body).arrayBuffer()),
          },
          config.syllabus,
        ),
      },
    );
    for await (const event of events) {
      if (event.type === "text") answer += event.text;
    }

    const read = parseParts(answer, config.syllabus);
    if (!read) {
      console.error("a question's parts could not be read", questionId);
      await fail();
      return;
    }
    // A question cut from a paper already has the number the cutting read; a lone photo gets this one.
    await db.query(
      `UPDATE questions
       SET title = ?, parts = ?, topics = ?, number = COALESCE(NULLIF(number, ''), ?), read_status = ?
       WHERE id = ? AND read_status = 'reading'`,
      [
        read.title === "" ? null : read.title.slice(0, 120),
        JSON.stringify(read.parts),
        JSON.stringify(read.topics),
        read.number,
        read.unsure ? "unsure" : "read",
        questionId,
      ],
    );
  } catch (error) {
    // The entry point has already recorded a failed model call.
    console.error("a question could not be read", questionId, error);
    await fail();
  }
}
