import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import type { Database } from "../ports";
import { requireSession, type SessionEnv } from "./auth";
import { forgetPictures } from "./learn";
import {
  calculationsOf,
  earlyOf,
  forgetAll,
  type Observation,
  remembersOf,
  setRemembers,
  shownOf,
  storedOf,
  takeDown,
} from "./notice-store";

/**
 * What the companion knows about a student, as the student reads and
 * changes it (docs/spec.md, "Profile": "每条观察附带证据次数、“Why?”和“Not right”，
 * 学生可以查看和否定"; "profile 只有本人可见，可以清空"; boards: AboutYou,
 * ProfileAsk, Settings).
 *
 * Everything here is the signed-in student's own: no route takes a user id.
 */

export interface YouDeps {
  db: Database;
  config: Config;
  now: () => Date;
}

const remembersRequest = z.object({ remembers: z.boolean() });
const checksInRequest = z.object({ checksIn: z.boolean() });

export function createYouRoutes({ db, config, now }: YouDeps) {
  return (
    new Hono<SessionEnv>()
      .use(requireSession({ db, now }))

      // Whether the companion remembers, and everything it has noticed, each
      // line with the tries it comes from: first what it has seen in enough
      // questions to call a habit, then what it has seen in fewer.
      .get("/", async (c) => {
        const userId = c.var.user.userId;
        const remembers = await remembersOf(db, userId);
        const stored = remembers ? await storedOf(db, userId) : [];
        const told = (observation: Observation) => ({
          id: observation.id,
          text: observation.text,
          /** In how many questions it has been seen. */
          questions: observation.questions,
          /** Not seen for a while: it is taken down unless it is seen again. */
          fading: observation.fading,
          /** The tries it comes from, oldest first: where it was seen, and where it had its chance and did not show. */
          evidence: observation.evidence,
        });
        // The question is due once the companion has replied to some working of theirs (board: ProfileAsk).
        const replied =
          remembers === null
            ? await db.query(
                `SELECT 1 FROM looks JOIN questions ON questions.id = looks.question_id
                 WHERE questions.user_id = ? LIMIT 1`,
                [userId],
              )
            : null;
        const { rows } = await db.query<{ checks_in: number }>(`SELECT checks_in FROM users WHERE id = ?`, [
          userId,
        ]);
        return c.json({
          /** "Check in when I pause" in Settings (migrations/0021_check_in.sql). */
          checksIn: rows[0]?.checks_in !== 0,
          /** Null while the student has not been asked. */
          remembers,
          /** The student has not been asked yet, and it is time to: the page asks when they leave a question. */
          ask: (replied?.rows.length ?? 0) > 0,
          /** What the companion has noticed in enough questions to call it a habit. */
          observations: shownOf(stored, config.noticing, now()).map(told),
          /** What it has seen in fewer questions than that. The page lists these apart. */
          early: earlyOf(stored, config.noticing, now()).map(told),
          /**
           * How the student's calculations have come out lately, which is
           * kept too and so is theirs to read (docs/decisions.md,
           * 2026-12-20): in how many tries in a row the numbers were right,
           * whether the latest had a wrong one, and after how many right in
           * a row the companion stops asking for the number.
           */
          calculations: remembers
            ? { ...(await calculationsOf(db, userId)), goesOnAfter: config.noticing.goesOnAfterRight }
            : null,
        });
      })

      // The student's answer to "shall I remember how you work?" (ProfileAsk),
      // and the same switch in Settings. Yes counts from the next look on; no
      // deletes what is known.
      .put(
        "/remembers",
        zValidator("json", remembersRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const userId = c.var.user.userId;
          const { remembers } = c.req.valid("json");
          await setRemembers(db, userId, remembers);
          return c.json({ remembers });
        },
      )

      // "Check in when I pause" in Settings: whether the companion asks "How's it going?".
      .put(
        "/checks-in",
        zValidator("json", checksInRequest, (result, c) => {
          if (!result.success) return c.json({ error: "bad_request" as const }, 400);
        }),
        async (c) => {
          const { checksIn } = c.req.valid("json");
          await db.query(`UPDATE users SET checks_in = ? WHERE id = ?`, [
            checksIn ? 1 : 0,
            c.var.user.userId,
          ]);
          return c.json({ checksIn });
        },
      )

      // "Not right": the line is taken down with its evidence. Seen again
      // later, it is gathered from nothing (docs/decisions.md).
      .delete("/observations/:id", async (c) => {
        const gone = await takeDown(db, c.var.user.userId, c.req.param("id"));
        if (!gone) return c.json({ error: "not_found" as const }, 404);
        return c.json({ ok: true as const });
      })

      // "Delete everything you know about me".
      .delete("/observations", async (c) => {
        await forgetAll(db, c.var.user.userId);
        // The pictures from exploring are things the companion knows too.
        await forgetPictures(db, c.var.user.userId);
        return c.json({ ok: true as const });
      })
  );
}
