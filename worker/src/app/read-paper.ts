import type { Database, FileStore } from "../ports";
import { type Cut, cutRequest, parseCut } from "./cut";
import type { ModelEntry } from "./model-entry";

/**
 * Reads a paper: shows its pages to the model and keeps what it says about
 * where the questions are (docs/milestones.md, step two).
 *
 * This runs as a background job (ports/queue.ts, `read_paper`). The queue
 * delivers a job at least once and retries it when it throws, so:
 *
 * - The paper is taken with one statement that only succeeds while it is
 *   'arrived'. A second delivery finds it already taken and does nothing.
 * - A model that fails, or answers with something that cannot be used, does
 *   not throw. The paper is marked 'unread' and the student is offered
 *   another try. Retrying by itself would pay for the same pages again, up
 *   to five times, with nobody having asked.
 */

export interface ReadPaperDeps {
  db: Database;
  files: FileStore;
  entry: ModelEntry;
  /** companion/cutting.md, whole. */
  cutting: string;
  now: () => Date;
}

type ImageType = "image/jpeg" | "image/png" | "image/webp";

export async function readPaper(paperId: string, deps: ReadPaperDeps): Promise<void> {
  const { db, files, entry, cutting, now } = deps;

  const taken = await db.query<{ user_id: string }>(
    `UPDATE papers SET status = 'reading', read_started_at = ?
     WHERE id = ? AND status = 'arrived'
     RETURNING user_id`,
    [now().getTime(), paperId],
  );
  const userId = taken.rows[0]?.user_id;
  if (!userId) return;

  /** Writes how the reading ended, unless the paper was deleted or taken again meanwhile. */
  const finish = (status: "cut" | "none" | "unread", cut: Cut | null) =>
    db.query(`UPDATE papers SET status = ?, cut = ? WHERE id = ? AND status = 'reading'`, [
      status,
      cut ? JSON.stringify(cut) : null,
      paperId,
    ]);

  try {
    const [{ rows: users }, { rows: pages }] = await Promise.all([
      db.query<{ timezone: string }>(`SELECT timezone FROM users WHERE id = ?`, [userId]),
      db.query<{ number: number; ruled_key: string }>(
        `SELECT number, ruled_key FROM paper_pages WHERE paper_id = ? ORDER BY number`,
        [paperId],
      ),
    ]);

    const images = [];
    for (const page of pages) {
      const file = await files.get(page.ruled_key);
      if (!file) throw new Error(`The ruled image of page ${page.number} is not in storage.`);
      images.push({
        mediaType: file.contentType as ImageType,
        data: new Uint8Array(await new Response(file.body).arrayBuffer()),
      });
    }
    if (images.length === 0) throw new Error("The paper has no pages.");

    let answer = "";
    const events = entry.stream(
      { userId, timezone: users[0]?.timezone ?? "UTC" },
      { purpose: "cut", prepared: false, request: cutRequest(cutting, images) },
    );
    for await (const event of events) {
      if (event.type === "text") answer += event.text;
    }

    const cut = parseCut(answer, pages.length);
    if (!cut) {
      console.error("a paper's cut could not be read", paperId);
      await finish("unread", null);
      return;
    }
    // The model counts the pages it was shown: 1, 2, 3. When the student
    // carried on without some, those are not the paper's own page numbers.
    const numbered: Cut = {
      dropped: cut.dropped,
      questions: cut.questions.map((question) => ({
        ...question,
        strips: question.strips.map((strip) => ({
          ...strip,
          page: pages[strip.page - 1]?.number ?? strip.page,
        })),
      })),
    };
    await finish(numbered.questions.length > 0 ? "cut" : "none", numbered);
  } catch (error) {
    // The entry point has already recorded a failed model call.
    console.error("a paper could not be read", paperId, error);
    await finish("unread", null);
  }
}
