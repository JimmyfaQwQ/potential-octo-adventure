import type { Config } from "../config";
import type { Database } from "../ports";
import type { KnownObservation } from "./noticing";

/**
 * What is kept of what the companion notices about a student
 * (migrations/0014_noticing.sql): whether the student asked it to remember,
 * its replies to each try, and the observations with their evidence. This
 * file is what the routes (./you.ts, ./questions.ts) and the background job
 * (./notice.ts) share about them.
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
 * Yes the first time they are asked counts everything so far, which is the
 * question they were asked on. Yes after a no counts from now: what they
 * did while the companion was told to start fresh each time stays out. No
 * deletes what is known (docs/spec.md, "设置": "关闭即清空").
 */
export async function setRemembers(db: Database, userId: string, remembers: boolean, at: number) {
  if (remembers) {
    await db.query(
      `UPDATE users
       SET remembers_from = CASE WHEN remembers IS NULL THEN remembers_from ELSE ? END, remembers = 1
       WHERE id = ? AND (remembers IS NULL OR remembers = 0)`,
      [at, userId],
    );
    return;
  }
  await db.batch([
    { sql: `UPDATE users SET remembers = 0 WHERE id = ?`, params: [userId] },
    { sql: `DELETE FROM observations WHERE user_id = ?`, params: [userId] },
  ]);
}

/**
 * "Delete everything you know about me": the list goes, and the tries so far
 * are not gone through again. The companion goes on remembering from now.
 */
export async function forgetAll(db: Database, userId: string, at: number) {
  await db.batch([
    { sql: `DELETE FROM observations WHERE user_id = ?`, params: [userId] },
    { sql: `UPDATE users SET remembers_from = ? WHERE id = ?`, params: [at, userId] },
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
 * page, and they are what the companion is told of on a new try
 * (./questions.ts).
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
 * The list as the model is told of it (./noticing.ts): for each observation,
 * what showed it in each question, the latest try of a question standing
 * for the question, and in how many questions it had its chance and did not
 * show.
 */
export function knownOf(stored: Stored[]): KnownObservation[] {
  return stored.map((observation) => {
    const seen = new Map<string, string>();
    const gone = new Set<string>();
    for (const entry of observation.evidence) {
      if (entry.kind === "seen") seen.set(entry.questionId, entry.what);
      else gone.add(entry.questionId);
    }
    return { text: observation.text, seen: [...seen.values()], gone: gone.size };
  });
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
