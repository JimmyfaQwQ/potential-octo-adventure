/**
 * Everything docs/open.md marks as a placeholder, plus the few settings that
 * differ between local development, staging and production. Nothing else in
 * the backend writes these values down.
 */

import { SYLLABUS, type SyllabusGroup } from "./syllabus";

/** How eagerly feedback is prepared ahead of a tap (docs/spec.md, "等待"). */
export type Eagerness = "on_tap" | "frugal" | "eager";

export interface ModelPrice {
  /** US dollars per million tokens. */
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
}

export interface Config {
  /** Placeholder. The interface writes the product name as "[Name]". */
  productName: string;

  /** Placeholder (open.md: 120). Looks a student gets per day. */
  dailyLookLimit: number;

  /**
   * Placeholder, and not in open.md at all: with this many looks left, the
   * site gives its one heads-up (the CeilingNear board).
   */
  nearCeilingRemaining: number;

  /**
   * Whether a look the student cancelled still uses up one of the day's
   * looks. Decided on 2026-12-07: it does. The request has already gone to
   * the model and been paid for, and a script could otherwise cancel every
   * call just before it ends and never reach the ceiling.
   */
  cancelledLooksCount: boolean;

  /**
   * Development only: the pause between the fake model's words, so that the
   * page's "the companion is reading" state can be seen. 0 in tests.
   */
  fakeWordDelayMs: number;

  /** Fixed at "on_tap" for the first milestone: nothing is prepared ahead. */
  eagerness: Eagerness;

  /**
   * Which model answers: "fake", "fake:<script>", or "<provider>:<model id>"
   * such as "workers-ai:@cf/deepseek-ai/deepseek-v4.1-flash-1017". The names
   * are listed in src/adapters/model/index.ts.
   *
   * This is the model that speaks to the student: the companion looking at
   * their working (docs/decisions.md, "模型").
   */
  model: string;

  /**
   * The model for the plain reading that goes on before the companion
   * speaks: cutting a paper into questions, finding which way up a page is.
   * A middle-tier model did both as well as the top one when they were
   * measured, at half the price (evals/cut/, evals/orient/). When it is not
   * set, `model` does this work too.
   */
  readingModel: string;

  /** Prices by model name as written in `model`. Unlisted models cost 0. */
  prices: Record<string, ModelPrice>;

  /** Placeholder sender for the site's mail. */
  mailFrom: string;

  /**
   * Signing in with an emailed code. None of these numbers come from the
   * design documents; they are first values to be reviewed.
   */
  signIn: {
    /** How long a code works. */
    codeMinutes: number;
    /** Wrong guesses allowed before a code stops working. */
    triesPerCode: number;
    /** How soon "Send it again" may send another code to the same address. */
    resendAfterSeconds: number;
    /** Codes one email address can be sent in an hour. */
    codesPerEmailPerHour: number;
    /**
     * Codes one network address can request in an hour, across all emails.
     * It stops one visitor from making the site mail many strangers, which
     * would also get the site's mail blocked.
     */
    codesPerAddressPerHour: number;
    /** How long a browser stays signed in. */
    sessionDays: number;
    /**
     * When not null, codes are only sent to these addresses. Staging sets it:
     * its "Send the code" is a public endpoint, and without a list anyone
     * could use it to make the site mail strangers, which would harm the
     * sending domain. Production leaves it null.
     */
    allowedEmails: string[] | null;
  };

  /** Bringing a question. Not from the design documents; a first value. */
  upload: {
    /**
     * The largest photo the backend accepts. The page shrinks a photo before
     * sending it, so this is a guard, not something a student should meet.
     */
    maxImageBytes: number;
    /**
     * The largest saved page of ink. A page of a few thousand strokes is some
     * hundreds of kilobytes.
     */
    maxPageBytes: number;
    /**
     * How many pages can be brought in one go, and in one of the student's
     * days. Reading pages costs the pool money and is counted apart from
     * "Show my working" (docs/decisions.md). Both are placeholders
     * (docs/open.md): a paper is 13 to 25 pages.
     */
    maxPagesPerUpload: number;
    maxPagesPerDay: number;
    /**
     * How many photographed pages of working one question can have
     * (docs/milestones.md, step four). Not from the design documents; a
     * first value. All of them are shown to the companion at every look.
     */
    maxWorkingPages: number;
  };

  /** Trying a question again (docs/milestones.md, step five). */
  tries: {
    /**
     * Placeholder (docs/open.md). This many days after the student read a
     * question's whole mark scheme, the question is back on their desk, once
     * ("几天后这道题回到桌面一次").
     */
    comesBackAfterDays: number;
    /**
     * How many days it stays on the desk when nobody takes it up, before it
     * goes back under Earlier: the two weeks a skipped question stays
     * (docs/decisions.md, 2026-12-18).
     */
    staysBackDays: number;
  };

  /** What the companion notices about a student (docs/milestones.md, steps six and seven). */
  noticing: {
    /**
     * Placeholder (docs/open.md). An observation is shown to the student
     * among the things noticed once it has been seen in this many questions
     * (docs/decisions.md, 2026-12-18), and from then on the companion may
     * speak of it. One question is something that happened; two is the
     * start of a habit.
     */
    shownFromQuestions: number;
    /**
     * How many lines the companion may bring into what it says to the
     * student in one look: the most lately seen of those shown as habits
     * that are not fading (docs/decisions.md, 2026-12-18).
     */
    spokenAtMost: number;
    /**
     * Placeholders (docs/open.md). An observation not seen again for the
     * first number of days is shown as fading; after the second it is taken
     * down (docs/spec.md, "Profile": "一段时间没有新证据的观察自动淡出").
     */
    fadesAfterDays: number;
    goesAfterDays: number;
    /**
     * Placeholder (docs/open.md). When only the numbers are left on a page,
     * the companion lets a student go on once it has seen them carry a
     * calculation through to a right number in this many tries in a row,
     * counted back from the latest; until then it asks them to take it all
     * the way to a number (docs/decisions.md, 2026-12-20).
     */
    goesOnAfterRight: number;
  };

  /** Exploring a topic (docs/milestones.md, step ten). */
  learn: {
    /**
     * Placeholder (docs/open.md). How many questions an exploration has. The
     * design says three to five; the page shows "2 of 4" from the first
     * question on, so the number is fixed before it starts.
     */
    questionsPerExploration: number;
    /**
     * Placeholder (docs/open.md). How many explorations a student can start
     * in one of their days. Exploring is counted apart from the day's looks
     * (docs/decisions.md, 2026-12-20).
     */
    explorationsPerDay: number;
    /**
     * Placeholder (docs/open.md). How many topics the Learn page suggests at
     * most from the questions the student brought (docs/milestones.md, step
     * eleven). The board shows three.
     */
    suggestedTopics: number;
  };

  /** Placeholder (docs/open.md): the topics a student picks from, as drawn on the Syllabus board. */
  syllabus: SyllabusGroup[];
}

/** The settings that come from the environment (wrangler vars and secrets). */
export interface ConfigVars {
  MODEL?: string;
  /** See `readingModel`. */
  MODEL_READING?: string;
  MAIL_FROM?: string;
  /** Addresses separated by commas or spaces. See `signIn.allowedEmails`. */
  SIGN_IN_ALLOWED_EMAILS?: string;
  /** Milliseconds. See `fakeWordDelayMs`. */
  FAKE_WORD_DELAY_MS?: string;
}

export function loadConfig(vars: ConfigVars): Config {
  return {
    productName: "[Name]",
    dailyLookLimit: 120,
    nearCeilingRemaining: 10,
    cancelledLooksCount: true,
    fakeWordDelayMs: Number(vars.FAKE_WORD_DELAY_MS) || 0,
    eagerness: "on_tap",
    model: vars.MODEL || "fake",
    readingModel: vars.MODEL_READING || vars.MODEL || "fake",
    prices: {
      // Workers AI pricing page, 2026-12-07. Input that hits the cache is far
      // cheaper (0.006), so this never understates the cost.
      "workers-ai:@cf/deepseek-ai/deepseek-v4.1-flash-1017": {
        inputUsdPerMTok: 0.3,
        outputUsdPerMTok: 1.2,
      },
      // api-docs.deepseek.com, 2026-12-07, peak hours and cache miss.
      "deepseek:deepseek-flash": { inputUsdPerMTok: 0.3, outputUsdPerMTok: 1.2 },
      // Given by the project owner on 2026-12-08. Not checked against
      // OpenAI's price list, which could not be opened from here.
      "openai:gpt-6.1-terra": { inputUsdPerMTok: 1, outputUsdPerMTok: 5 },
      "openai:gpt-6.2-sol": { inputUsdPerMTok: 2, outputUsdPerMTok: 10 },
    },
    mailFrom: vars.MAIL_FROM || "hello@example.org",
    signIn: {
      codeMinutes: 10,
      triesPerCode: 5,
      resendAfterSeconds: 60,
      codesPerEmailPerHour: 5,
      codesPerAddressPerHour: 20,
      sessionDays: 30,
      // Set but empty still means a list: nobody is on it.
      allowedEmails:
        vars.SIGN_IN_ALLOWED_EMAILS === undefined
          ? null
          : vars.SIGN_IN_ALLOWED_EMAILS.toLowerCase()
              .split(/[\s,]+/)
              .filter(Boolean),
    },
    upload: {
      maxImageBytes: 8 * 1024 * 1024,
      maxPageBytes: 2 * 1024 * 1024,
      maxPagesPerUpload: 40,
      maxPagesPerDay: 120,
      maxWorkingPages: 6,
    },
    tries: { comesBackAfterDays: 3, staysBackDays: 14 },
    noticing: {
      shownFromQuestions: 2,
      spokenAtMost: 3,
      fadesAfterDays: 42,
      goesAfterDays: 84,
      goesOnAfterRight: 3,
    },
    learn: { questionsPerExploration: 4, explorationsPerDay: 10, suggestedTopics: 3 },
    syllabus: SYLLABUS,
  };
}
