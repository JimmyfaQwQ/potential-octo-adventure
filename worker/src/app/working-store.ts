import type { Database } from "../ports";

/**
 * What the routes of a question need to know about its photographed working
 * (migrations/0012_working_on_paper.sql) without knowing how the photos are
 * brought: which pages there are, what the companion last said about them,
 * and which files go when the question is deleted. The routes that bring
 * the photos are in ./working.ts.
 *
 * Each try of a question has its own photos (migrations/0013_tries.sql).
 * The first try's files are where every question's were before there were
 * tries.
 */

const folderOf = (userId: string, questionId: string, tryNumber: number) =>
  tryNumber === 1
    ? `users/${userId}/questions/${questionId}`
    : `users/${userId}/questions/${questionId}/try-${tryNumber}`;

export const workingPageKey = (userId: string, questionId: string, number: number, tryNumber = 1) =>
  `${folderOf(userId, questionId, tryNumber)}/working-${number}`;
export const workingRuledKey = (userId: string, questionId: string, number: number, tryNumber = 1) =>
  `${folderOf(userId, questionId, tryNumber)}/working-ruled-${number}`;

/**
 * Every file one try's photographed working could have, given the most
 * pages it may have. A page taken again is written over the one it replaces,
 * and when a set of three is replaced by one, the other two files stay until
 * the question goes. So the files are named by place and all of them are
 * listed here: none is found only through a row.
 */
export const workingKeys = (userId: string, questionId: string, maxPages: number, tryNumber = 1) =>
  Array.from({ length: maxPages }, (_, index) => [
    workingPageKey(userId, questionId, index + 1, tryNumber),
    workingRuledKey(userId, questionId, index + 1, tryNumber),
  ]).flat();

export interface WorkingPage {
  number: number;
  /** Pixels of the page image, without the rulers. */
  width: number;
  height: number;
  /** When it arrived, in Unix milliseconds. A page taken again has a later time. */
  at: number;
}

export interface WorkingView {
  pages: WorkingPage[];
  /**
   * What the companion said when it last looked at the photos, in the format
   * of ./feedback-format.ts, and whether the photos are still the ones it
   * saw. Null when it has not looked.
   */
  look: { answer: string; current: boolean } | null;
}

interface PageRow {
  number: number;
  image_key: string;
  ruled_key: string;
  width: number;
  height: number;
  arrived_at: number;
}

/** The pages as the companion would see them now: what `paper_seen` is compared with. */
const seenOf = (pages: readonly { number: number; arrived_at: number }[]) =>
  pages.map((page) => `${page.number}:${page.arrived_at}`).join(",");

/**
 * The photographed working of one try of a question, with what a look needs
 * besides: where each page and its ruled copy are, and the mark that says
 * which pages these are. `tryNumber` left out means the current try. The
 * caller has checked that the question is the student's.
 */
export async function workingOf(
  db: Database,
  questionId: string,
  tryNumber?: number,
): Promise<WorkingView & { imageKeys: string[]; ruledKeys: string[]; seen: string; tryNumber: number }> {
  const { rows: questions } = await db.query<{
    try_number: number;
    paper_answer: string | null;
    paper_seen: string | null;
  }>(`SELECT try_number, paper_answer, paper_seen FROM questions WHERE id = ?`, [questionId]);
  const current = questions[0]?.try_number ?? 1;
  const which = tryNumber ?? current;
  // What the companion said about a try that was put away went with it.
  const said =
    which === current
      ? questions[0]
      : (
          await db.query<{ paper_answer: string | null; paper_seen: string | null }>(
            `SELECT paper_answer, paper_seen FROM question_tries WHERE question_id = ? AND number = ?`,
            [questionId, which],
          )
        ).rows[0];
  const { rows: pages } = await db.query<PageRow>(
    `SELECT number, image_key, ruled_key, width, height, arrived_at FROM working_pages
     WHERE question_id = ? AND try_number = ? ORDER BY number`,
    [questionId, which],
  );
  const seen = seenOf(pages);
  return {
    pages: pages.map((page) => ({
      number: page.number,
      width: page.width,
      height: page.height,
      at: page.arrived_at,
    })),
    look:
      said?.paper_answer != null
        ? { answer: said.paper_answer, current: pages.length > 0 && said.paper_seen === seen }
        : null,
    imageKeys: pages.map((page) => page.image_key),
    ruledKeys: pages.map((page) => page.ruled_key),
    seen,
    tryNumber: which,
  };
}
