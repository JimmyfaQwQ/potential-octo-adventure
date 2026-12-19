import type { Database } from "../ports";
import { type WorkingPage, workingKeys, workingOf } from "./working-store";

/**
 * A question's tries (migrations/0013_tries.sql; docs/spec.md, "我的题").
 * One try is the current one; the ones before it are put away and only read.
 * This file is what the routes share about them: where a try's page of ink
 * is kept, which files a question's tries have, and what is told of the try
 * before the current one. Starting a try is a route of ./questions.ts.
 */

export type EndedBy = "mark_scheme" | "nothing_to_change" | "set_aside";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Where the page of ink of one try is kept. The first try's page is where
 * every question's page was before there were tries.
 */
export const pageKey = (userId: string, questionId: string, tryNumber: number) =>
  tryNumber === 1
    ? `users/${userId}/questions/${questionId}/page`
    : `users/${userId}/questions/${questionId}/try-${tryNumber}/page`;

/** Every file the working of a question's tries could have: each try's page of ink and its photos. */
export const tryKeys = (userId: string, questionId: string, tries: number, maxPages: number) =>
  Array.from({ length: tries }, (_, index) => [
    pageKey(userId, questionId, index + 1),
    ...workingKeys(userId, questionId, maxPages, index + 1),
  ]).flat();

/**
 * The try a request names in `?try=`, or null when it names none. A number
 * that is not a try the question could have is 0, which no question has.
 */
export function namedTry(value: string | undefined): number | null {
  if (value === undefined) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 ? number : 0;
}

/** The try before the current one, as the question's page is told of it. */
export interface EarlierTry {
  number: number;
  endedBy: EndedBy;
  /** Unix milliseconds. */
  endedAt: number;
  /** It was worked on paper: `pages` are its photos. Otherwise it is a page of ink. */
  onPaper: boolean;
  pages: WorkingPage[];
  /** What the companion last said about the photos, when they were the ones it saw. */
  answer: string | null;
}

/** The try before the question's current one, or null on a first try. The caller has checked the owner. */
export async function earlierTryOf(
  db: Database,
  questionId: string,
  current: number,
): Promise<EarlierTry | null> {
  if (current <= 1) return null;
  const { rows } = await db.query<{ ended_by: EndedBy; ended_at: number; on_paper: number }>(
    `SELECT ended_by, ended_at, on_paper FROM question_tries WHERE question_id = ? AND number = ?`,
    [questionId, current - 1],
  );
  const row = rows[0];
  if (!row) return null;
  const working = await workingOf(db, questionId, current - 1);
  return {
    number: current - 1,
    endedBy: row.ended_by,
    endedAt: row.ended_at,
    onPaper: row.on_paper === 1,
    pages: working.pages,
    answer: working.look?.current ? working.look.answer : null,
  };
}

/**
 * When a question whose mark scheme was read is back on the desk, and until
 * when (docs/spec.md, "卡住了": "几天后这道题回到桌面一次"; docs/decisions.md,
 * 2026-12-18). It comes back once: only after the first try that ended with
 * the mark scheme, and it goes back under Earlier when nobody takes it up.
 * Null for a question that does not come back.
 */
export function backOnDesk(
  question: { doneAt: number | null; doneBy: string | null; readBefore: boolean },
  days: { after: number; stays: number },
): { from: number; until: number } | null {
  if (question.doneAt === null || question.doneBy !== "mark_scheme" || question.readBefore) return null;
  const from = question.doneAt + days.after * DAY_MS;
  return { from, until: from + days.stays * DAY_MS };
}

/** In SQL: 1 when an earlier try of the question ended with the mark scheme. Goes in a SELECT over `questions`. */
export const READ_BEFORE = `EXISTS (SELECT 1 FROM question_tries
  WHERE question_tries.question_id = questions.id AND question_tries.ended_by = 'mark_scheme')`;

/** In SQL: 1 when the companion has replied to the working of the question's current try. Goes in a SELECT over `questions`. */
export const LOOKED = `EXISTS (SELECT 1 FROM looks
  WHERE looks.question_id = questions.id AND looks.try_number = questions.try_number)`;

/**
 * How the companion is told when the earlier try was, in the student's own
 * day: "earlier today", "on Tuesday" while that names one day, then the date
 * ("on 7 December"), as the site itself says it (web/src/when.ts).
 */
export function dayPhrase(then: number, now: Date, timezone: string): string {
  const format = (zone: string) => {
    const parts = (instant: Date, options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...options }).format(instant);
    const dayNumber = (instant: Date) => {
      const [day, month, year] = parts(instant, { day: "2-digit", month: "2-digit", year: "numeric" })
        .split("/")
        .map(Number);
      return Math.round(Date.UTC(year as number, (month as number) - 1, day as number) / DAY_MS);
    };
    const date = new Date(then);
    const days = dayNumber(now) - dayNumber(date);
    if (days <= 0) return "earlier today";
    if (days <= 6) return `on ${parts(date, { weekday: "long" })}`;
    return `on ${parts(date, { day: "numeric", month: "long" })}`;
  };
  try {
    return format(timezone);
  } catch {
    // A zone name this runtime does not know.
    return format("UTC");
  }
}
