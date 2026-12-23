/**
 * Placeholders from docs/open.md that the frontend shows. They live here so
 * that replacing one before launch is a one-line change.
 */

/** The product name is not decided. The interface writes it as "[Name]". */
export const PRODUCT_NAME = "[Name]";

/** Where the code lives. The repository name is a placeholder too. */
export const SOURCE_URL = "https://github.com/JimmyfaQwQ/potential-octo-adventure";

/**
 * When the companion asks "How's it going?" (./pages/check-in.ts): after this
 * long without a key or a press, or sooner once the student has rubbed things
 * out several times in a short while.
 */
export const CHECK_IN = {
  /** Working on screen. */
  pauseMs: 3 * 60_000,
  /** Working on paper, where the companion cannot see the pauses. */
  onPaperPauseMs: 10 * 60_000,
  /** Rubbing out this many times within `erasingWithinMs`, */
  erasings: 5,
  erasingWithinMs: 2 * 60_000,
  /** and then stopping for this long. */
  afterErasingMs: 5_000,
};
