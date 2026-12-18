import type { Config } from "../config";
import type { Database, JobQueue, SqlStatement } from "../ports";
import type { ModelEntry } from "./model-entry";
import { dropFaded, knownOf, storedOf } from "./notice-store";
import { type NoticedTry, noticingRequest, parseNoticed, type TryEnding } from "./noticing";
import { storedParts } from "./questions";

/**
 * Goes through a student's tries that are over and keeps what the companion
 * noticed in them (docs/milestones.md, step six).
 *
 * This runs as a background job (ports/queue.ts, `notice`). It is sent when
 * a try ends, and again, delayed, after every look, so that a try the
 * student simply walked away from is gone through too. One run takes the
 * tries in the order the companion last looked at them, one model call
 * each, because what a try adds depends on the list the tries before it
 * left.
 *
 * - Nothing happens unless the student asked the companion to remember, and
 *   only tries looked at since then count (migrations/0014_noticing.sql).
 * - A try is over when it was put away, when it is done, or when the
 *   companion last looked at it some hours ago.
 * - A try is gone through once. The row that says so is written before the
 *   model is asked, so a second delivery of the job does not pay for it
 *   again. A model that fails, or says something that cannot be used, does
 *   not throw: the try is marked 'failed' and left out.
 * - One job at a time adds to a student's list. A second job that arrives
 *   meanwhile does nothing; the first one takes every try that is ready.
 */

export interface NoticeDeps {
  db: Database;
  jobs: JobQueue;
  entry: ModelEntry;
  /** companion/noticing.md, whole. */
  noticing: string;
  config: Config;
  now: () => Date;
}

/** A job that has held a student's list this long has died, and another may take over. */
const STALE_MS = 10 * 60 * 1000;
/** How many tries one job goes through before it hands over to the next. */
const TRIES_A_JOB = 10;
/** The most replies of one try the model is shown: the latest ones. */
const REPLIES_SHOWN = 12;

const HOUR_MS = 60 * 60 * 1000;

interface ReadyTry {
  question_id: string;
  try_number: number;
  last_at: number;
  current_try: number;
  done_at: number | null;
  done_by: string | null;
  skipped_at: number | null;
  title: string | null;
  parts: string | null;
  ended_by: string | null;
}

/** The day of an instant in a time zone, in words: "3 November". */
export function dayWords(instant: number, timezone: string): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "long" }).format(
      new Date(instant),
    );
  try {
    return format(timezone);
  } catch {
    // A zone name this runtime does not know.
    return format("UTC");
  }
}

function endingOf(ready: ReadyTry): TryEnding {
  const by = ready.try_number < ready.current_try ? ready.ended_by : ready.done_at ? ready.done_by : null;
  if (by === "mark_scheme" || by === "nothing_to_change" || by === "set_aside") return by;
  return ready.skipped_at !== null && ready.try_number === ready.current_try ? "skipped" : "left";
}

export async function noticeTries(userId: string, deps: NoticeDeps): Promise<void> {
  const { db, jobs, entry, noticing, config, now } = deps;

  const { rows: users } = await db.query<{
    remembers: number | null;
    remembers_from: number;
    timezone: string;
  }>(`SELECT remembers, remembers_from, timezone FROM users WHERE id = ?`, [userId]);
  const user = users[0];
  if (user?.remembers !== 1) return;

  const started = now().getTime();
  const claimed = await db.query(
    `UPDATE users SET noticing_since = ?
     WHERE id = ? AND (noticing_since IS NULL OR noticing_since <= ?) RETURNING id`,
    [started, userId, started - STALE_MS],
  );
  if (claimed.rows.length === 0) return;

  let more = false;
  try {
    await dropFaded(db, userId, config.noticing, now());
    for (let count = 0; ; count++) {
      const { rows } = await db.query<ReadyTry>(
        `SELECT looks.question_id, looks.try_number, MAX(looks.at) AS last_at,
                questions.try_number AS current_try, questions.done_at, questions.done_by,
                questions.skipped_at, questions.title, questions.parts, tries.ended_by
         FROM looks
         JOIN questions ON questions.id = looks.question_id
         LEFT JOIN question_tries AS tries
           ON tries.question_id = looks.question_id AND tries.number = looks.try_number
         WHERE questions.user_id = ?
           AND NOT EXISTS (SELECT 1 FROM noticed_tries
                           WHERE noticed_tries.question_id = looks.question_id
                             AND noticed_tries.try_number = looks.try_number)
         GROUP BY looks.question_id, looks.try_number
         HAVING MAX(looks.at) >= ?
            AND (tries.ended_by IS NOT NULL
                 OR (looks.try_number = questions.try_number
                     AND (questions.done_at IS NOT NULL OR MAX(looks.at) <= ?)))
         ORDER BY last_at, looks.question_id
         LIMIT 1`,
        [userId, user.remembers_from, now().getTime() - config.noticing.leftAfterHours * HOUR_MS],
      );
      const ready = rows[0];
      if (!ready) break;
      if (count === TRIES_A_JOB) {
        more = true;
        break;
      }
      await noticeOne(ready);
    }
  } finally {
    await db.query(`UPDATE users SET noticing_since = NULL WHERE id = ? AND noticing_since = ?`, [
      userId,
      started,
    ]);
  }
  if (more) await jobs.send({ kind: "notice", userId });

  async function noticeOne(ready: ReadyTry) {
    const key = [ready.question_id, ready.try_number] as const;
    const taken = await db.query(
      `INSERT INTO noticed_tries (question_id, try_number, status, at) VALUES (?, ?, 'noticing', ?)
       ON CONFLICT DO NOTHING`,
      [...key, now().getTime()],
    );
    if (taken.changes === 0) return;
    const finish = (status: "done" | "failed") =>
      db.query(`UPDATE noticed_tries SET status = ? WHERE question_id = ? AND try_number = ?`, [
        status,
        ...key,
      ]);

    try {
      const { rows: looks } = await db.query<{ answer: string }>(
        `SELECT answer FROM looks WHERE question_id = ? AND try_number = ? ORDER BY at, id`,
        [...key],
      );
      const stored = await storedOf(db, userId);
      const noticed: NoticedTry = {
        title: ready.title,
        parts: storedParts(ready.parts) ?? [],
        when: dayWords(ready.last_at, user?.timezone ?? "UTC"),
        tryNumber: ready.try_number,
        replies: looks.slice(-REPLIES_SHOWN).map((look) => look.answer),
        ending: endingOf(ready),
      };

      let answer = "";
      const events = entry.stream(
        { userId, timezone: user?.timezone ?? "UTC" },
        { purpose: "notice", prepared: false, request: noticingRequest(noticing, knownOf(stored), noticed) },
      );
      for await (const event of events) {
        if (event.type === "text") answer += event.text;
      }

      const said = parseNoticed(answer, stored.length);
      if (said.unknown.length > 0) console.error("lines about a try could not be used", key, said.unknown);

      // Kept only while the student still has the companion remember, from the same moment on:
      // had they cleared the list or switched remembering off meanwhile, this try adds nothing.
      // An observation taken down meanwhile, or a question deleted, takes its evidence with it.
      const stillAsked = `EXISTS (SELECT 1 FROM users WHERE id = ? AND remembers = 1 AND remembers_from = ?)`;
      const asked = [userId, user?.remembers_from ?? 0];
      const evidence = (observationId: string, kind: "seen" | "gone", what: string): SqlStatement => ({
        sql: `INSERT INTO observation_evidence (observation_id, question_id, try_number, kind, what, at)
              SELECT ?, ?, ?, ?, ?, ?
              WHERE ${stillAsked}
                AND EXISTS (SELECT 1 FROM observations WHERE id = ?)
                AND EXISTS (SELECT 1 FROM questions WHERE id = ?)
              ON CONFLICT DO NOTHING`,
        params: [
          observationId,
          ...key,
          kind,
          what,
          ready.last_at,
          ...asked,
          observationId,
          ready.question_id,
        ],
      });
      const statements: SqlStatement[] = [];
      for (const again of said.again) {
        const observation = stored[again.index];
        if (observation) statements.push(evidence(observation.id, again.kind, again.what));
      }
      said.fresh.forEach((fresh, index) => {
        const id = crypto.randomUUID();
        statements.push({
          sql: `INSERT INTO observations (id, user_id, text, created_at) SELECT ?, ?, ?, ? WHERE ${stillAsked}`,
          // Two lines from one try keep the order the model gave them.
          params: [id, userId, fresh.text, now().getTime() + index, ...asked],
        });
        statements.push(evidence(id, "seen", fresh.what));
      });
      if (statements.length > 0) await db.batch(statements);
      await finish("done");
    } catch (error) {
      // The entry point has already recorded a failed model call.
      console.error("a try could not be gone through", key, error);
      await finish("failed");
    }
  }
}
