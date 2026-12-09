import type { ModelPart, ModelRequest } from "../ports";

/**
 * Finding which way up the pages of a paper are, so that each can be turned
 * upright before the paper is cut into questions (docs/milestones.md, step
 * two; docs/decisions.md, "推进").
 *
 * The model is shown a small copy of every page and says where the top of
 * each one is. The instructions it follows are companion/turning.md. Two
 * ways of doing this were measured (evals/orient/): working it out in the
 * browser from the pixels costs nothing but is wrong, and sure of itself, on
 * pages with almost nothing on them; asking a model was right on all 84
 * pages of the test set.
 *
 * This file holds what more than one place has to agree on: what the model
 * is sent and how its reply is read. The test in evals/orient/ uses both.
 */

type Image = Extract<ModelPart, { type: "image" }>;

/** How far a page has been turned clockwise from upright. */
export type Turn = 0 | 90 | 180 | 270;

/** How many pages go to the model in one call. The test set was measured at 21 to a call. */
export const TURN_BATCH = 20;

/** The first thing the model is sent. The fake model knows a turning request by it. */
export const TURN_OPENING = "Which way up is each of these pages?";

/** The limit covers the model's thinking as well as its reply, which is a word a page. */
export const TURN_MAX_OUTPUT_TOKENS = 4000;

/** Where the top of the page is in the image, and how far the page was turned for it to be there. */
const TURN_OF: Record<string, Turn> = { up: 0, right: 90, down: 180, left: 270 };

/** What the model is sent. `instructions` is companion/turning.md, whole; `pages` are the small copies. */
export function turnRequest(instructions: string, pages: Omit<Image, "type">[]): ModelRequest {
  const content: ModelPart[] = [{ type: "text", text: TURN_OPENING }];
  pages.forEach((page, index) => {
    content.push({ type: "text", text: `Page ${index + 1}:` });
    content.push({ type: "image", ...page });
  });
  return { system: instructions, content, maxOutputTokens: TURN_MAX_OUTPUT_TOKENS };
}

/**
 * Reads the model's reply: one turn per page, in order. Returns null when
 * the reply is not the JSON object asked for or does not cover every page.
 * A word that is none of the four counts as "up": a page left as it came is
 * a smaller harm than a page turned on a guess.
 */
export function parseTurns(answer: string, pageCount: number): Turn[] | null {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(answer.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const tops = (parsed as Record<string, unknown>).tops;
  if (!Array.isArray(tops) || tops.length !== pageCount) return null;
  return tops.map((top) => (typeof top === "string" ? (TURN_OF[top.trim().toLowerCase()] ?? 0) : 0));
}
