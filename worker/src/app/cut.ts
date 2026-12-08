import type { ModelPart, ModelRequest } from "../ports";

/**
 * Cutting what a student brought into questions (docs/milestones.md, step
 * two; docs/spec.md, "整张卷子").
 *
 * The model is shown every page with a ruler down its left edge and says, in
 * ruler marks, which strips of which pages make up each question. The
 * instructions it follows are companion/cutting.md.
 *
 * This file holds the two things more than one place has to agree on: what
 * the model is sent and how its reply is read. The cutting test in
 * evals/cut/ uses both, so that what is measured there is what the product
 * does.
 */

type Image = Extract<ModelPart, { type: "image" }>;

/** The ruler runs from 0 at the top of a page to 100 at the bottom. */
export const RULER_MARKS = 100;

/**
 * The limit covers the model's thinking as well as its reply. A paper of
 * forty multiple-choice items is about 2,500 tokens of reply.
 */
export const CUT_MAX_OUTPUT_TOKENS = 12000;

/** One stretch of one page, across its full width. */
export interface Strip {
  /** Counted from 1, in the order the pages were brought. */
  page: number;
  /** Ruler marks, `from` above `to`. */
  from: number;
  to: number;
}

export interface CutQuestion {
  /** As printed, without its full stop: "1", "12". */
  number: string;
  /** The first few words, for the list the student reads. */
  words: string;
  /** Total marks, or null when the paper prints none for this question. */
  marks: number | null;
  /** In reading order; at least one. */
  strips: Strip[];
  /** The model could not tell whether this and the question before it are one question or two. */
  unsure: boolean;
}

export interface Cut {
  questions: CutQuestion[];
  /** Questions the reply listed that could not be used: no number, or no strip on a page that exists. */
  dropped: number;
}

/** What the model is sent. `instructions` is companion/cutting.md, whole; `pages` already carry the ruler. */
export function cutRequest(instructions: string, pages: Omit<Image, "type">[]): ModelRequest {
  const content: ModelPart[] = [];
  pages.forEach((page, index) => {
    content.push({ type: "text", text: `Page ${index + 1}:` });
    content.push({ type: "image", ...page });
  });
  return { system: instructions, content, maxOutputTokens: CUT_MAX_OUTPUT_TOKENS };
}

function readStrip(value: unknown, pageCount: number): Strip | null {
  if (typeof value !== "object" || value === null) return null;
  const { page, from, to } = value as Record<string, unknown>;
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > pageCount) return null;
  if (typeof from !== "number" || typeof to !== "number") return null;
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  // A reply a little outside the ruler is pulled back onto the page.
  const top = Math.max(0, Math.min(RULER_MARKS, from));
  const bottom = Math.max(0, Math.min(RULER_MARKS, to));
  if (bottom <= top) return null;
  return { page, from: top, to: bottom };
}

function readQuestion(value: unknown, pageCount: number): CutQuestion | null {
  if (typeof value !== "object" || value === null) return null;
  const { number, words, marks, strips, unsure } = value as Record<string, unknown>;
  const label = typeof number === "number" ? String(number) : typeof number === "string" ? number.trim() : "";
  if (label === "") return null;
  if (!Array.isArray(strips)) return null;
  const read = strips.map((strip) => readStrip(strip, pageCount)).filter((strip) => strip !== null);
  if (read.length === 0) return null;
  return {
    number: label.replace(/\.$/, ""),
    words: typeof words === "string" ? words.trim() : "",
    marks: typeof marks === "number" && Number.isInteger(marks) && marks > 0 ? marks : null,
    strips: read,
    unsure: unsure === true,
  };
}

/**
 * Reads the model's reply, or returns null when it is not the JSON object
 * the instructions ask for. A question that cannot be used is left out and
 * counted in `dropped`; the rest of the reply still stands.
 */
export function parseCut(answer: string, pageCount: number): Cut | null {
  // Some models wrap JSON in a code fence however they are asked.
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
  const listed = (parsed as Record<string, unknown>).questions;
  if (!Array.isArray(listed)) return null;
  const questions = listed
    .map((question) => readQuestion(question, pageCount))
    .filter((question) => question !== null);
  return { questions, dropped: listed.length - questions.length };
}
