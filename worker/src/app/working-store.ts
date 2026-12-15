import type { Database } from "../ports";

/**
 * What the routes of a question need to know about its photographed working
 * (migrations/0012_working_on_paper.sql) without knowing how the photos are
 * brought: which pages there are, what the companion last said about them,
 * and which files go when the question is deleted. The routes that bring
 * the photos are in ./working.ts.
 */

export const workingPageKey = (userId: string, questionId: string, number: number) =>
  `users/${userId}/questions/${questionId}/working-${number}`;
export const workingRuledKey = (userId: string, questionId: string, number: number) =>
  `users/${userId}/questions/${questionId}/working-ruled-${number}`;

/**
 * Every file a question's photographed working could have, given the most
 * pages it may have. A page taken again is written over the one it replaces,
 * and when a set of three is replaced by one, the other two files stay until
 * the question goes. So the files are named by place and all of them are
 * listed here: none is found only through a row.
 */
export const workingKeys = (userId: string, questionId: string, maxPages: number) =>
  Array.from({ length: maxPages }, (_, index) => [
    workingPageKey(userId, questionId, index + 1),
    workingRuledKey(userId, questionId, index + 1),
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
  ruled_key: string;
  width: number;
  height: number;
  arrived_at: number;
}

/** The pages as the companion would see them now: what `paper_seen` is compared with. */
const seenOf = (pages: readonly { number: number; arrived_at: number }[]) =>
  pages.map((page) => `${page.number}:${page.arrived_at}`).join(",");

/**
 * A question's photographed working, with what a look needs besides: where
 * each page's ruled copy is, and the mark that says which pages these are.
 * The caller has checked that the question is the student's.
 */
export async function workingOf(
  db: Database,
  questionId: string,
): Promise<WorkingView & { ruledKeys: string[]; seen: string }> {
  const [{ rows: pages }, { rows: questions }] = await Promise.all([
    db.query<PageRow>(
      `SELECT number, ruled_key, width, height, arrived_at FROM working_pages
       WHERE question_id = ? ORDER BY number`,
      [questionId],
    ),
    db.query<{ paper_answer: string | null; paper_seen: string | null }>(
      `SELECT paper_answer, paper_seen FROM questions WHERE id = ?`,
      [questionId],
    ),
  ]);
  const seen = seenOf(pages);
  const said = questions[0];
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
    ruledKeys: pages.map((page) => page.ruled_key),
    seen,
  };
}
