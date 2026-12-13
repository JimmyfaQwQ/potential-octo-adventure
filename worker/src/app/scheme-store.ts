import type { Database } from "../ports";
import type { Strip } from "./cut";
import type { SchemePart } from "./scheme";

/**
 * What the pages of a question and of a paper need to know about mark
 * schemes (migrations/0008_schemes.sql) without knowing how one is brought
 * or read: how a question's or a paper's mark scheme stands, and which files
 * go when a question or a paper is deleted. The routes that bring a mark
 * scheme are in ./schemes.ts, the reading in ./read-scheme.ts.
 */

/** See migrations/0008_schemes.sql for what each means. */
export type SchemeStatus = "arriving" | "arrived" | "reading" | "read" | "none" | "unread";

/**
 * How a mark scheme stands, as a page shows it:
 *   'arriving'  its pages are on their way in
 *   'reading'   it is being read
 *   'read'      it is with the question
 *   'none'      the question's marking was not found on its pages
 *   'unread'    the reading did not finish; the student can ask again
 */
export type SchemeState = "arriving" | "reading" | "read" | "none" | "unread";

export interface SchemeView {
  id: string;
  state: SchemeState;
  /** For a question with its mark scheme, the pages its marking is on; otherwise the pages brought. */
  pages: number;
}

/**
 * A mark scheme marked 'reading' for this long is taken to have died with
 * its job, and the student is offered another try. Finding the questions in
 * a mark scheme of 25 pages took under a minute when it was measured.
 */
export const SCHEME_GIVEN_UP_MS = 5 * 60 * 1000;

/**
 * The same for the marking points of one question. They are read one
 * question after another, so the last question of a long paper waits for
 * all the others.
 */
export const POINTS_GIVEN_UP_MS = 15 * 60 * 1000;

export const schemePageKey = (userId: string, id: string, number: number) =>
  `users/${userId}/schemes/${id}/page-${number}`;
export const schemeRuledKey = (userId: string, id: string, number: number) =>
  `users/${userId}/schemes/${id}/ruled-${number}`;

/** Every page image a mark scheme could have, so that one whose row was never written is removed as well. */
export const schemeKeys = (userId: string, scheme: { id: string; page_count: number }) =>
  Array.from({ length: scheme.page_count }, (_, index) => [
    schemePageKey(userId, scheme.id, index + 1),
    schemeRuledKey(userId, scheme.id, index + 1),
  ]).flat();

/**
 * The files of every mark scheme brought for a question, or for a paper and
 * its questions. Asked before the question or the paper is deleted: the
 * rows of its mark schemes go with it, and the files are then removed.
 */
export async function schemeKeysOf(
  db: Database,
  userId: string,
  target: { questionId: string } | { paperId: string },
): Promise<string[]> {
  const { rows } = await ("paperId" in target
    ? db.query<{ id: string; page_count: number }>(
        `SELECT id, page_count FROM schemes
         WHERE user_id = ?
           AND (paper_id = ? OR question_id IN (SELECT id FROM questions WHERE paper_id = ?))`,
        [userId, target.paperId, target.paperId],
      )
    : db.query<{ id: string; page_count: number }>(
        `SELECT id, page_count FROM schemes WHERE user_id = ? AND question_id = ?`,
        [userId, target.questionId],
      ));
  return rows.flatMap((scheme) => schemeKeys(userId, scheme));
}

interface SchemeRow {
  id: string;
  status: SchemeStatus;
  page_count: number;
  read_started_at: number | null;
}

/** How a mark scheme that has no piece for the question yet stands. */
function stateOf(scheme: SchemeRow, now: Date): SchemeState {
  if (scheme.status === "arrived") return "reading";
  if (scheme.status === "reading") {
    return now.getTime() - (scheme.read_started_at ?? 0) > SCHEME_GIVEN_UP_MS ? "unread" : "reading";
  }
  return scheme.status;
}

/** How many pages the strips are on. */
function pagesOf(strips: string): number {
  try {
    return new Set((JSON.parse(strips) as Strip[]).map((strip) => strip.page)).size;
  } catch {
    return 0;
  }
}

/**
 * How the mark scheme of one question stands, or null when it has none.
 *
 * A question gets its mark scheme in two ways: from one brought for it, or
 * from one brought for its paper in which its marking was found. One on its
 * way in for the question comes first, since it is the latest thing the
 * student did; then the piece the question has; then a mark scheme brought
 * for it that did not work out.
 */
export async function schemeOfQuestion(
  db: Database,
  userId: string,
  questionId: string,
  now: Date,
): Promise<SchemeView | null> {
  const [{ rows: brought }, { rows: pieces }] = await Promise.all([
    db.query<SchemeRow>(
      `SELECT id, status, page_count, read_started_at FROM schemes
       WHERE question_id = ? AND user_id = ? ORDER BY created_at DESC, id LIMIT 1`,
      [questionId, userId],
    ),
    db.query<{ scheme_id: string; strips: string; status: string; read_started_at: number | null }>(
      `SELECT question_schemes.scheme_id, question_schemes.strips, question_schemes.status,
              schemes.read_started_at
       FROM question_schemes JOIN schemes ON schemes.id = question_schemes.scheme_id
       WHERE question_schemes.question_id = ? AND schemes.user_id = ?`,
      [questionId, userId],
    ),
  ]);
  const own = brought[0];
  const piece = pieces[0];
  if (own && ["arriving", "arrived", "reading"].includes(own.status)) {
    return { id: own.id, state: stateOf(own, now), pages: own.page_count };
  }
  if (piece) {
    const waited = now.getTime() - (piece.read_started_at ?? 0) > POINTS_GIVEN_UP_MS;
    const state: SchemeState =
      piece.status === "read"
        ? "read"
        : piece.status === "failed" || waited
          ? "unread"
          : // Found in the mark scheme; its marking points are still being copied out.
            "reading";
    return { id: piece.scheme_id, state, pages: pagesOf(piece.strips) };
  }
  if (own && (own.status === "none" || own.status === "unread")) {
    return { id: own.id, state: own.status, pages: own.page_count };
  }
  return null;
}

/**
 * The marking points of a question's mark scheme, part by part, or null
 * when it has none or they have not been read yet. They are what the
 * companion reads a page of working against (./look.ts).
 */
export async function schemePointsOf(
  db: Database,
  userId: string,
  questionId: string,
): Promise<SchemePart[] | null> {
  const { rows } = await db.query<{ parts: string | null }>(
    `SELECT question_schemes.parts
     FROM question_schemes JOIN schemes ON schemes.id = question_schemes.scheme_id
     WHERE question_schemes.question_id = ? AND schemes.user_id = ? AND question_schemes.status = 'read'`,
    [questionId, userId],
  );
  try {
    const parts: unknown = JSON.parse(rows[0]?.parts ?? "null");
    return Array.isArray(parts) && parts.length > 0 ? (parts as SchemePart[]) : null;
  } catch {
    return null;
  }
}

/** A strip of a mark scheme's page, with the page's size so it can be shown cut out of the page image. */
export interface ShownStrip extends Strip {
  /** Pixels of the page image. */
  width: number;
  height: number;
}

/**
 * What a student is shown of a question's mark scheme from the Stuck menu
 * (docs/spec.md, "卡住了"): `parts` are its marking points, shown one line at
 * a time, or null while they have not been read; `strips` are where the
 * question's marking is on the pages the student brought, which is what
 * "the full mark scheme" shows (board: MarkSchemeView, "as you uploaded
 * it"). Null when the question's marking has not been found on any pages.
 */
export async function schemeShownOf(
  db: Database,
  userId: string,
  questionId: string,
): Promise<{ parts: SchemePart[] | null; strips: ShownStrip[] } | null> {
  const { rows } = await db.query<{
    scheme_id: string;
    strips: string;
    parts: string | null;
    status: string;
  }>(
    `SELECT question_schemes.scheme_id, question_schemes.strips, question_schemes.parts,
            question_schemes.status
     FROM question_schemes JOIN schemes ON schemes.id = question_schemes.scheme_id
     WHERE question_schemes.question_id = ? AND schemes.user_id = ?`,
    [questionId, userId],
  );
  const piece = rows[0];
  if (!piece) return null;
  const { rows: pages } = await db.query<{ number: number; width: number; height: number }>(
    `SELECT number, width, height FROM scheme_pages WHERE scheme_id = ?`,
    [piece.scheme_id],
  );
  let strips: Strip[] = [];
  let parts: SchemePart[] | null = null;
  try {
    strips = JSON.parse(piece.strips) as Strip[];
    const read: unknown = piece.status === "read" ? JSON.parse(piece.parts ?? "null") : null;
    if (Array.isArray(read) && read.length > 0) parts = read as SchemePart[];
  } catch {
    // What cannot be read is left out: the page then says less, not something wrong.
  }
  return {
    parts,
    strips: strips.flatMap((strip) => {
      const page = pages.find((each) => each.number === strip.page);
      return page ? [{ ...strip, width: page.width, height: page.height }] : [];
    }),
  };
}

/** Where one page of the question's mark scheme is in file storage, or null when the question has no such page. */
export async function schemePageOfQuestion(
  db: Database,
  userId: string,
  questionId: string,
  number: number,
): Promise<string | null> {
  const { rows } = await db.query<{ image_key: string }>(
    `SELECT scheme_pages.image_key
     FROM question_schemes
       JOIN schemes ON schemes.id = question_schemes.scheme_id
       JOIN scheme_pages ON scheme_pages.scheme_id = question_schemes.scheme_id
     WHERE question_schemes.question_id = ? AND schemes.user_id = ? AND scheme_pages.number = ?`,
    [questionId, userId, number],
  );
  return rows[0]?.image_key ?? null;
}

/** How the mark scheme brought for a paper stands, or null when none was. */
export async function schemeOfPaper(db: Database, paperId: string, now: Date): Promise<SchemeView | null> {
  const { rows } = await db.query<SchemeRow>(
    `SELECT id, status, page_count, read_started_at FROM schemes
     WHERE paper_id = ? ORDER BY created_at DESC, id LIMIT 1`,
    [paperId],
  );
  const scheme = rows[0];
  return scheme ? { id: scheme.id, state: stateOf(scheme, now), pages: scheme.page_count } : null;
}
