import type { Config } from "../config";
import type { Database, Model, ModelEvent, ModelRequest } from "../ports";

/**
 * The single entry point for model calls (docs/decisions.md, "模型").
 *
 * Nothing else in the backend may call a `Model`. Every call passes through
 * here so that three things always happen: the call is written to the
 * accounts with its token counts and cost, the student's daily ceiling is
 * checked first, and the "how eagerly to prepare ahead" setting is obeyed.
 *
 * The ceiling counts looks. Reading the pages a student brings ('cut') is
 * written to the accounts like any call but is counted apart, by pages
 * (docs/decisions.md, "钱和账号"; the limits are in app/papers.ts), so it
 * neither uses up a look nor is stopped by the ceiling.
 */

/** Who the call is for. The time zone decides when their day starts. */
export interface Caller {
  userId: string;
  timezone: string;
}

export interface EntryCall {
  /**
   * What the call is for. 'look' is a tap on "Show my working"; 'cut' is
   * reading the pages of a paper to find its questions; 'turn' is finding
   * which way up its pages are; 'parts' is reading a question's name, parts
   * and marks off its picture; 'scheme' is finding each question's marking
   * in a mark scheme, and 'points' is copying out one question's marking
   * points; 'review' is the companion writing about a whole paper from its
   * own replies to the questions (app/review.ts); 'explore' is the
   * companion writing the next question of an exploration, and 'picture'
   * is it writing how the student pictures the topic (app/explore.ts).
   */
  purpose: "look" | "cut" | "turn" | "parts" | "scheme" | "points" | "review" | "explore" | "picture";
  /** True when the call is made ahead of a tap, to have feedback ready. */
  prepared: boolean;
  request: ModelRequest;
  signal?: AbortSignal;
  /**
   * Says whether a whole answer is one the page can show. An answer it turns
   * down is recorded like a look the companion could not finish: the student
   * can try again and it does not use up a look (docs/spec.md, "出错时").
   */
  accept?: (answer: string) => boolean;
}

/** The model answered, but not in a form the page can show. */
export class AnswerNotShowable extends Error {
  constructor() {
    super("The model's answer was not in a form the page can show.");
    this.name = "AnswerNotShowable";
  }
}

/** The student has used all of today's looks. The site says so, not the companion. */
export class CeilingReached extends Error {
  constructor() {
    super("The daily ceiling has been reached.");
    this.name = "CeilingReached";
  }
}

/** A prepared-ahead call was asked for while the setting is "only on tap". */
export class PreparingAheadIsOff extends Error {
  constructor() {
    super("Preparing ahead is switched off.");
    this.name = "PreparingAheadIsOff";
  }
}

export interface Allowance {
  used: number;
  limit: number;
  /** True when the site should give its one heads-up (the CeilingNear board). */
  near: boolean;
  reached: boolean;
}

export interface ModelEntry {
  /**
   * Streams an answer. Throws `CeilingReached` or `PreparingAheadIsOff`
   * before any model call is made; throws the model's own error if it fails
   * partway, after recording the failure.
   */
  stream(caller: Caller, call: EntryCall): AsyncGenerator<ModelEvent>;

  /** How many of today's looks the student has used. */
  allowance(caller: Caller): Promise<Allowance>;
}

export interface ModelEntryDeps {
  db: Database;
  /** The model that speaks to the student: a look. */
  model: Model;
  /** The model for plain reading: cutting a paper, finding which way up a page is. */
  readingModel: Model;
  config: Config;
  now: () => Date;
}

/**
 * The calendar date at `instant` in an IANA time zone, as YYYY-MM-DD. An
 * unknown zone name falls back to UTC rather than failing the call.
 */
export function localDay(instant: Date, timezone: string): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(instant);
  try {
    return format(timezone);
  } catch {
    return format("UTC");
  }
}

export function createModelEntry({ db, model, readingModel, config, now }: ModelEntryDeps): ModelEntry {
  async function used(caller: Caller, day: string): Promise<number> {
    const { rows } = await db.query<{ used: number }>(
      `SELECT COUNT(*) AS used FROM model_calls
       WHERE user_id = ? AND ceiling_day = ? AND counts_toward_ceiling = 1`,
      [caller.userId, day],
    );
    return rows[0]?.used ?? 0;
  }

  function cost(used: Model, inputTokens: number, outputTokens: number): number {
    const price = config.prices[used.id];
    if (!price) return 0;
    // Dollars per million tokens is the same number as micro-dollars per token.
    return Math.round(inputTokens * price.inputUsdPerMTok + outputTokens * price.outputUsdPerMTok);
  }

  async function close(
    used: Model,
    id: string,
    status: "finished" | "failed" | "cancelled",
    counts: boolean,
    usage?: { inputTokens: number; outputTokens: number },
  ) {
    await db.query(
      `UPDATE model_calls
       SET status = ?, counts_toward_ceiling = ?, input_tokens = ?, output_tokens = ?,
           cost_micro_usd = ?, finished_at = ?
       WHERE id = ?`,
      [
        status,
        counts ? 1 : 0,
        usage?.inputTokens ?? null,
        usage?.outputTokens ?? null,
        usage ? cost(used, usage.inputTokens, usage.outputTokens) : null,
        now().getTime(),
        id,
      ],
    );
  }

  return {
    async allowance(caller) {
      const count = await used(caller, localDay(now(), caller.timezone));
      const limit = config.dailyLookLimit;
      return {
        used: count,
        limit,
        near: count < limit && limit - count <= config.nearCeilingRemaining,
        reached: count >= limit,
      };
    },

    async *stream(caller, call) {
      if (call.prepared && config.eagerness === "on_tap") throw new PreparingAheadIsOff();

      const id = crypto.randomUUID();
      const day = localDay(now(), caller.timezone);

      // Only a look uses up one of the day's looks.
      const isLook = call.purpose === "look";
      // The student is spoken to by one model; plain reading is done by another.
      // A review speaks to the student too. It uses up no look: the looks it
      // is written from have each been counted. So do the questions and the
      // picture of an exploration, which have a limit of their own
      // (app/learn.ts).
      const speaks = isLook || ["review", "explore", "picture"].includes(call.purpose);
      const used = speaks ? model : readingModel;

      // The check and the reservation are one statement, so two requests
      // arriving together cannot both take the last look of the day. A call
      // that is not a look is let through by the first half of the WHERE.
      const reserved = await db.query(
        `INSERT INTO model_calls
           (id, user_id, purpose, model, prepared, counts_toward_ceiling, ceiling_day, status, started_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, 'started', ?
         WHERE ? = 0 OR (SELECT COUNT(*) FROM model_calls
                WHERE user_id = ? AND ceiling_day = ? AND counts_toward_ceiling = 1) < ?`,
        [
          id,
          caller.userId,
          call.purpose,
          used.id,
          call.prepared ? 1 : 0,
          isLook ? 1 : 0,
          day,
          now().getTime(),
          isLook ? 1 : 0,
          caller.userId,
          day,
          config.dailyLookLimit,
        ],
      );
      if (reserved.changes === 0) throw new CeilingReached();

      let outcome: "finished" | "failed" | "cancelled" = "cancelled";
      let usage: { inputTokens: number; outputTokens: number } | undefined;
      let answer = "";
      try {
        for await (const event of used.stream(call.request, call.signal)) {
          if (event.type === "text") answer += event.text;
          if (event.type === "finish") {
            usage = event.usage;
            outcome = "finished";
          }
          yield event;
        }
        // A stream that ends without a "finish" event was cut off.
        if (outcome !== "finished") throw new Error("The model's answer ended early.");
        if (call.accept && !call.accept(answer)) throw new AnswerNotShowable();
      } catch (error) {
        // An abort is the student pressing Cancel; anything else is a failure.
        outcome = call.signal?.aborted ? "cancelled" : "failed";
        throw error;
      } finally {
        // Reached on success, on failure, and when the caller stops reading
        // the stream early (which is also a cancel).
        const counts =
          isLook && (outcome === "finished" || (outcome === "cancelled" && config.cancelledLooksCount));
        await close(used, id, outcome, counts, usage);
      }
    },
  };
}
