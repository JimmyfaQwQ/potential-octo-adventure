import type { Config } from "../config";
import type { Database, SqlStatement } from "../ports";
import { type ListedObservation, listForLook, MAX_FRESH, type Noticed } from "./noticing";

/**
 * What is kept of what the companion notices about a student
 * (migrations/0014_noticing.sql): whether the student asked it to remember,
 * its replies to each try, and the observations with their evidence. The
 * look keeps the list (./questions.ts, ./noticing.ts) and the student reads
 * and corrects it (./you.ts); this file is what the two share.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** One try that showed an observation, or gave it its chance and did not. */
export interface Evidence {
  questionId: string;
  try: number;
  /** The question's short name, or null when none was read. */
  title: string | null;
  kind: "seen" | "gone";
  /** A few words on what stood on the page. */
  what: string;
  /** When the companion last looked at that try. Unix milliseconds. */
  at: number;
}

/** An observation as it is kept, with all of its evidence, oldest first. */
export interface Stored {
  id: string;
  text: string;
  evidence: Evidence[];
}

/** An observation as the student's page is told of it. */
export interface Observation extends Stored {
  /** In how many questions it has been seen. */
  questions: number;
  /** It has not been seen for a while and will be taken down unless it is seen again. */
  fading: boolean;
}

/** Whether the student asked the companion to remember: null while they have not been asked. */
export async function remembersOf(db: Database, userId: string): Promise<boolean | null> {
  const { rows } = await db.query<{ remembers: number | null }>(`SELECT remembers FROM users WHERE id = ?`, [
    userId,
  ]);
  const remembers = rows[0]?.remembers ?? null;
  return remembers === null ? null : remembers === 1;
}

/**
 * Keeps the student's answer to "shall I remember how you work?".
 *
 * Yes counts from the next look on: only a look that carries the list adds
 * to it, so everything the companion writes down about a student is written
 * after they said yes (docs/decisions.md, 2026-12-18). No deletes what is
 * known (docs/spec.md, "设置": "关闭即清空").
 */
export async function setRemembers(db: Database, userId: string, remembers: boolean) {
  if (remembers) {
    await db.query(`UPDATE users SET remembers = 1 WHERE id = ?`, [userId]);
    return;
  }
  await db.batch([
    { sql: `UPDATE users SET remembers = 0 WHERE id = ?`, params: [userId] },
    { sql: `DELETE FROM observations WHERE user_id = ?`, params: [userId] },
    { sql: `DELETE FROM calculations WHERE user_id = ?`, params: [userId] },
  ]);
}

/**
 * "Delete everything you know about me": the list goes. The companion goes
 * on remembering, and the list starts again with the next look.
 */
export async function forgetAll(db: Database, userId: string) {
  await db.batch([
    { sql: `DELETE FROM observations WHERE user_id = ?`, params: [userId] },
    { sql: `DELETE FROM calculations WHERE user_id = ?`, params: [userId] },
  ]);
}

/** "Not right": the line is taken down and its evidence with it. True when there was such a line. */
export async function takeDown(db: Database, userId: string, observationId: string): Promise<boolean> {
  const { changes } = await db.query(`DELETE FROM observations WHERE id = ? AND user_id = ?`, [
    observationId,
    userId,
  ]);
  return changes > 0;
}

/** Keeps one reply of the companion about a try's working. */
export async function keepLook(
  db: Database,
  look: { questionId: string; tryNumber: number; answer: string; at: number },
) {
  await db.query(`INSERT INTO looks (id, question_id, try_number, at, answer) VALUES (?, ?, ?, ?, ?)`, [
    crypto.randomUUID(),
    look.questionId,
    look.tryNumber,
    look.at,
    look.answer,
  ]);
}

/** Every observation kept for a student with its evidence, the oldest observation first. */
export async function storedOf(db: Database, userId: string): Promise<Stored[]> {
  const { rows } = await db.query<{
    id: string;
    text: string;
    question_id: string | null;
    try_number: number | null;
    title: string | null;
    kind: "seen" | "gone" | null;
    what: string | null;
    at: number | null;
  }>(
    `SELECT observations.id, observations.text, evidence.question_id, evidence.try_number, questions.title,
            evidence.kind, evidence.what, evidence.at
     FROM observations
     LEFT JOIN observation_evidence AS evidence ON evidence.observation_id = observations.id
     LEFT JOIN questions ON questions.id = evidence.question_id
     WHERE observations.user_id = ?
     ORDER BY observations.created_at, observations.id, evidence.at, evidence.question_id`,
    [userId],
  );
  const stored: Stored[] = [];
  for (const row of rows) {
    let last = stored.at(-1);
    if (last?.id !== row.id) {
      last = { id: row.id, text: row.text, evidence: [] };
      stored.push(last);
    }
    if (row.question_id !== null && row.kind !== null) {
      last.evidence.push({
        questionId: row.question_id,
        try: row.try_number ?? 1,
        title: row.title,
        kind: row.kind,
        what: row.what ?? "",
        at: row.at ?? 0,
      });
    }
  }
  return stored;
}

const seenIn = (stored: Stored) =>
  new Set(stored.evidence.filter((entry) => entry.kind === "seen").map((entry) => entry.questionId));

const lastSeen = (stored: Stored) =>
  Math.max(0, ...stored.evidence.filter((entry) => entry.kind === "seen").map((entry) => entry.at));

/**
 * The observations seen in enough questions to be called a habit, and seen
 * recently enough, each with whether it is fading. These head the student's
 * page, and those of them that are not fading are the ones the companion
 * may speak of (`listOf`).
 */
export function shownOf(stored: Stored[], noticing: Config["noticing"], now: Date): Observation[] {
  return listed(stored, noticing, now).filter((each) => each.questions >= noticing.shownFromQuestions);
}

/**
 * The observations seen in fewer questions than that. The student reads
 * these too, in a part of the page that says so: everything that is kept
 * can be read, called wrong and deleted (docs/decisions.md, 2026-12-18).
 */
export function earlyOf(stored: Stored[], noticing: Config["noticing"], now: Date): Observation[] {
  return listed(stored, noticing, now).filter((each) => each.questions < noticing.shownFromQuestions);
}

/** Every observation that has been seen somewhere and not run out, with whether it is fading. */
function listed(stored: Stored[], noticing: Config["noticing"], now: Date): Observation[] {
  const time = now.getTime();
  return stored.flatMap((observation) => {
    const questions = seenIn(observation).size;
    const since = time - lastSeen(observation);
    if (questions === 0 || since >= noticing.goesAfterDays * DAY_MS) return [];
    return [{ ...observation, questions, fading: since >= noticing.fadesAfterDays * DAY_MS }];
  });
}

/**
 * The list as a look at one try is told of it (./noticing.ts): every line
 * that is kept, with which ones the companion may speak of. Call `dropFaded`
 * first, so that a line that has run out is not on it.
 */
export function listOf(
  stored: Stored[],
  look: { questionId: string; tryNumber: number },
  noticing: Config["noticing"],
  now: Date,
): ListedObservation[] {
  const time = now.getTime();
  return listForLook(
    stored.map((observation) => ({
      text: observation.text,
      fading: time - lastSeen(observation) >= noticing.fadesAfterDays * DAY_MS,
      entries: observation.evidence.map((entry) => ({
        question: entry.questionId,
        thisTry: entry.questionId === look.questionId && entry.try === look.tryNumber,
        kind: entry.kind,
        what: entry.what,
        at: entry.at,
      })),
    })),
    { spokenFromQuestions: noticing.shownFromQuestions, spokenAtMost: noticing.spokenAtMost },
  );
}

/**
 * Keeps what a look's answer says its working adds to the list. `stored` is
 * the list the look was told of, in the same order, so that "line 2" is the
 * line the companion meant.
 *
 * - A line has one entry for a try, however often the try is looked at. A
 *   try that showed a thing stays a try that showed it: what the student
 *   did before the companion pointed at it is how they work on their own.
 *   An entry of "not shown" becomes "seen" when a later look sees it.
 * - A try adds `MAX_FRESH` new lines at most over all its looks.
 * - Nothing is kept unless the student still has the companion remember: a
 *   look that was under way when they switched it off, or took a line down,
 *   leaves nothing behind.
 */
export async function enterNoticed(
  db: Database,
  userId: string,
  stored: Stored[],
  noticed: Noticed,
  look: { questionId: string; tryNumber: number; at: number },
) {
  const asked = `EXISTS (SELECT 1 FROM users WHERE id = ? AND remembers = 1)`;
  const evidence = (observationId: string, kind: "seen" | "gone", what: string): SqlStatement => ({
    sql: `INSERT INTO observation_evidence (observation_id, question_id, try_number, kind, what, at)
          SELECT ?, ?, ?, ?, ?, ?
          WHERE ${asked}
            AND EXISTS (SELECT 1 FROM observations WHERE id = ? AND user_id = ?)
            AND EXISTS (SELECT 1 FROM questions WHERE id = ? AND user_id = ?)
          ON CONFLICT (observation_id, question_id, try_number) DO UPDATE
            SET kind = excluded.kind, what = excluded.what, at = excluded.at
            WHERE observation_evidence.kind = 'gone' AND excluded.kind = 'seen'`,
    params: [
      observationId,
      look.questionId,
      look.tryNumber,
      kind,
      what,
      look.at,
      userId,
      observationId,
      userId,
      look.questionId,
      userId,
    ],
  });

  const statements: SqlStatement[] = [];
  for (const again of noticed.again) {
    const observation = stored[again.index];
    if (observation) statements.push(evidence(observation.id, again.kind, again.what));
  }
  // The lines this try has already added: those whose first entry is from it.
  const added = stored.filter((observation) => {
    const first = observation.evidence[0];
    return first?.questionId === look.questionId && first.try === look.tryNumber;
  }).length;
  noticed.fresh.slice(0, Math.max(0, MAX_FRESH - added)).forEach((fresh, index) => {
    const id = crypto.randomUUID();
    statements.push({
      sql: `INSERT INTO observations (id, user_id, text, created_at) SELECT ?, ?, ?, ? WHERE ${asked}`,
      // Two lines from one look keep the order the companion gave them.
      params: [id, userId, fresh.text, look.at + index, userId],
    });
    statements.push(evidence(id, "seen", fresh.what));
  });
  if (statements.length > 0) await db.batch(statements);
}

/**
 * How a student's calculations have come out lately
 * (migrations/0016_calculations.sql).
 */
export interface Calculations {
  /** In how many tries in a row, counted back from the latest, the numbers the student worked out were right. */
  rightInARow: number;
  /** The latest try with a worked-out number had a wrong one. */
  lastWrong: boolean;
}

/** Counts back over the student's latest tries with a worked-out number, `over` of them at most. */
export async function calculationsOf(db: Database, userId: string, over = 50): Promise<Calculations> {
  const { rows } = await db.query<{ result: string }>(
    `SELECT result FROM calculations WHERE user_id = ? ORDER BY at DESC, question_id, try_number LIMIT ?`,
    [userId, over],
  );
  const firstWrong = rows.findIndex((row) => row.result !== "right");
  return {
    rightInARow: firstWrong < 0 ? rows.length : firstWrong,
    lastWrong: firstWrong === 0,
  };
}

/**
 * Keeps what a look saw of the numbers a try's working reaches. A try has
 * one entry. "Right" gives way to "wrong" when a later look at the try sees
 * a wrong number, and "wrong" stays: a number the student put right after
 * the companion pointed at it was put right with its help (docs/decisions.md,
 * 2026-12-20: "一次作答里以伴侣第一次看到他自己算出的结果为准"). Like the list,
 * nothing is kept unless the student still has the companion remember.
 */
export async function enterNumber(
  db: Database,
  userId: string,
  number: "right" | "wrong",
  look: { questionId: string; tryNumber: number; at: number },
) {
  await db.query(
    `INSERT INTO calculations (question_id, try_number, user_id, result, at)
     SELECT ?, ?, ?, ?, ?
     WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND remembers = 1)
       AND EXISTS (SELECT 1 FROM questions WHERE id = ? AND user_id = ?)
     ON CONFLICT (question_id, try_number) DO UPDATE
       SET result = excluded.result, at = excluded.at
       WHERE calculations.result = 'right' AND excluded.result = 'wrong'`,
    [look.questionId, look.tryNumber, userId, number, look.at, userId, look.questionId, userId],
  );
}

/**
 * Deletes the observations that have run out: not seen for longer than an
 * observation is kept, or left with no question that showed them (their
 * questions were deleted).
 */
export async function dropFaded(db: Database, userId: string, noticing: Config["noticing"], now: Date) {
  await db.query(
    `DELETE FROM observations
     WHERE user_id = ?
       AND COALESCE((SELECT MAX(at) FROM observation_evidence
                     WHERE observation_id = observations.id AND kind = 'seen'), 0) <= ?`,
    [userId, now.getTime() - noticing.goesAfterDays * DAY_MS],
  );
}
