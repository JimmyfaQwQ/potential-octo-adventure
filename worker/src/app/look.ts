import type { ModelPart, ModelRequest } from "../ports";

/**
 * One look: the companion is shown a question and one page of working
 * (docs/engineering.md, "给伴侣看一页").
 *
 * This file holds the two things about a look that more than one place has
 * to agree on: what the model is sent, which the eval scripts must send in
 * exactly the same way, and the lines the backend streams to the page.
 */

type Image = Extract<ModelPart, { type: "image" }>;

/**
 * The limit covers the model's thinking as well as its answer: a reply of 60
 * tokens has been seen to use over 500 with thinking set to low.
 */
export const LOOK_MAX_OUTPUT_TOKENS = 2000;

/** What the model is sent for one look. `instructions` is companion/instructions.md, whole. */
export function lookRequest(
  instructions: string,
  question: Omit<Image, "type">,
  working: Omit<Image, "type">,
): ModelRequest {
  return {
    system: instructions,
    content: [
      { type: "text", text: "The question:" },
      { type: "image", ...question },
      { type: "text", text: "One page of the student's working:" },
      { type: "image", ...working },
    ],
    maxOutputTokens: LOOK_MAX_OUTPUT_TOKENS,
  };
}

/**
 * What `POST /api/questions/:id/look` streams back: one of these per line,
 * as JSON. The page shows the companion's words as they arrive, so the
 * answer cannot wait to be sent whole.
 */
export type LookEvent =
  /** The next piece of the companion's answer, in the format of app/feedback-format.ts. */
  | { type: "text"; text: string }
  /**
   * The answer is complete. `near` is true on the one look of the day after
   * which the site gives its heads-up (board: CeilingNear); `reached` is
   * true when this was the day's last look.
   */
  | { type: "done"; near: boolean; reached: boolean }
  /** The companion could not finish. This look does not count (docs/spec.md, "出错时"). */
  | { type: "failed" };
