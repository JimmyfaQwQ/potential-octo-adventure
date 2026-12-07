/**
 * Everything docs/open.md marks as a placeholder, plus the few settings that
 * differ between local development, staging and production. Nothing else in
 * the backend writes these values down.
 */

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
   * looks. Not decided yet. It defaults to true because the ceiling exists to
   * guard the pool against scripts, and a script could otherwise cancel every
   * call just before it ends.
   */
  cancelledLooksCount: boolean;

  /** Fixed at "on_tap" for the first milestone: nothing is prepared ahead. */
  eagerness: Eagerness;

  /**
   * Which model answers: "fake", "fake:<script>", or "<provider>:<model id>"
   * such as "workers-ai:@cf/deepseek-ai/deepseek-v4.1-flash-1017". The names
   * are listed in src/adapters/model/index.ts.
   */
  model: string;

  /** Prices by model name as written in `model`. Unlisted models cost 0. */
  prices: Record<string, ModelPrice>;

  /** Placeholder sender for the site's mail. */
  mailFrom: string;

  /**
   * When set, the /api/dev routes exist and require this token. Unset in
   * production.
   */
  devToken?: string;
}

/** The settings that come from the environment (wrangler vars and secrets). */
export interface ConfigVars {
  MODEL?: string;
  MAIL_FROM?: string;
  DEV_TOKEN?: string;
}

export function loadConfig(vars: ConfigVars): Config {
  return {
    productName: "[Name]",
    dailyLookLimit: 120,
    nearCeilingRemaining: 5,
    cancelledLooksCount: true,
    eagerness: "on_tap",
    model: vars.MODEL || "fake",
    prices: {
      // Workers AI pricing page, 2026-12-07. Input that hits the cache is far
      // cheaper (0.006), so this never understates the cost.
      "workers-ai:@cf/deepseek-ai/deepseek-v4.1-flash-1017": {
        inputUsdPerMTok: 0.3,
        outputUsdPerMTok: 1.2,
      },
      // api-docs.deepseek.com, 2026-12-07, peak hours and cache miss.
      "deepseek:deepseek-flash": { inputUsdPerMTok: 0.3, outputUsdPerMTok: 1.2 },
    },
    mailFrom: vars.MAIL_FROM || "hello@example.org",
    devToken: vars.DEV_TOKEN || undefined,
  };
}
