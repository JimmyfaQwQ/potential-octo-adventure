import type { ModelPart, ModelRequest } from "../ports";
import type { CutQuestion, Strip } from "./cut";
import { jsonObjectIn, readLabel, readMarks } from "./parts";

/**
 * Reading a mark scheme a student brought (docs/milestones.md, step three;
 * docs/spec.md, "带题来": "评分标准的给分点").
 *
 * It is read in two goes. First every page is shown with a ruler and the
 * model says which strips of which pages mark each question. That is the
 * same request and the same reply as cutting a paper (./cut.ts) with other
 * instructions, companion/scheme-cutting.md, so `cutRequest` and `parseCut`
 * are used for it as they are. Then, one question at a time, the model is
 * shown the pages that question's marking is on and copies out the marking
 * points of each part (companion/scheme-points.md). One question at a time
 * keeps each reply short, lets the questions be read side by side, and
 * leaves a reply that failed to cost one question, not the mark scheme.
 *
 * This file holds the second go: what the model is sent and how its reply
 * is read. The test in evals/read/ uses both. It also holds how the entries
 * found in the first go are matched to the student's questions.
 */

type Image = Extract<ModelPart, { type: "image" }>;

/** The limit covers the model's thinking as well as its reply. A long question's points are about 1,500 tokens. */
export const POINTS_MAX_OUTPUT_TOKENS = 8000;

export interface SchemePart {
  /** In the spelling of ./parts.ts: "(a)", "(b)(ii)". Empty for a question without parts. */
  label: string;
  /** The total printed for this part, or null when none is. */
  marks: number | null;
  /** One line each, in the mark scheme's words and order. */
  points: string[];
}

/**
 * What the model is sent. `instructions` is companion/scheme-points.md,
 * whole; `pages` are the pages the question's marking is on, as the student
 * brought them.
 */
export function pointsRequest(
  instructions: string,
  number: string,
  pages: Omit<Image, "type">[],
): ModelRequest {
  const content: ModelPart[] = [{ type: "text", text: `Question ${number}` }];
  for (const page of pages) content.push({ type: "image", ...page });
  return { system: instructions, content, maxOutputTokens: POINTS_MAX_OUTPUT_TOKENS };
}

function readPart(value: unknown): SchemePart | null {
  if (typeof value !== "object" || value === null) return null;
  const { label, marks, points } = value as Record<string, unknown>;
  const read = readLabel(label);
  if (read === null || !Array.isArray(points)) return null;
  const lines = points
    .filter((point) => typeof point === "string")
    .map((point) => point.trim())
    .filter((point) => point !== "");
  if (lines.length === 0) return null;
  return { label: read, marks: readMarks(marks), points: lines };
}

/** The piece of a mark scheme that marks one question. */
export interface SchemePiece {
  /** The question's number as the mark scheme prints it. */
  number: string;
  /** In reading order, with the mark scheme's page numbers. */
  strips: Strip[];
}

/** A question's number in one spelling, so "Q3.", "3" and "Question 3" meet. */
function sameNumber(value: string): string {
  return value
    .toLowerCase()
    .replace(/^\s*(question|q)\s*/, "")
    .replace(/[\s.]+$/, "")
    .trim();
}

/**
 * Gives each question the strips of the mark scheme that mark it. The
 * questions and the mark scheme's entries meet by the number printed on
 * both; two questions with one number (a paper in two sections) take the
 * entries in order.
 *
 * `alone` is a mark scheme brought for one question. When its pages hold
 * the marking of a single question, that marking is the question's, whatever
 * number is printed: a student who photographs one question often leaves its
 * number out of the frame.
 */
export function matchScheme(
  found: readonly Pick<CutQuestion, "number" | "strips">[],
  questions: readonly { id: string; number: string | null }[],
  alone: boolean,
): Map<string, SchemePiece> {
  const matched = new Map<string, SchemePiece>();
  for (const entry of found) {
    const number = sameNumber(entry.number);
    const same = questions.filter(
      (question) => question.number !== null && sameNumber(question.number) === number,
    );
    const next = same.find((question) => !matched.has(question.id));
    if (next) {
      matched.set(next.id, { number: entry.number, strips: [...entry.strips] });
    } else {
      // The mark scheme lists the question in two entries: both are its marking.
      const last = same.at(-1);
      matched.get(last?.id ?? "")?.strips.push(...entry.strips);
    }
  }
  const [only] = questions;
  const [single] = found;
  if (alone && only && single && matched.size === 0 && found.length === 1) {
    matched.set(only.id, { number: single.number, strips: [...single.strips] });
  }
  return matched;
}

/**
 * Reads the model's reply, or returns null when it is not the JSON object
 * the instructions ask for. A part without a usable point is left out.
 */
export function parsePoints(answer: string): SchemePart[] | null {
  const parsed = jsonObjectIn(answer);
  if (!parsed || !Array.isArray(parsed.parts)) return null;
  return parsed.parts.map(readPart).filter((part) => part !== null);
}
