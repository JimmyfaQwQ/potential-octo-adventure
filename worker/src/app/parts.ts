import type { ModelPart, ModelRequest } from "../ports";

/**
 * Reading what a question is called and which parts it has (docs/milestones.md,
 * step three; docs/spec.md, "带题来": "把上传的内容转成结构化数据：小问、分值").
 *
 * The model is shown the question's picture, the same one the student sees,
 * and replies with a short name, the parts and the marks of each. The
 * instructions it follows are companion/parts.md.
 *
 * This file holds what more than one place has to agree on: what the model
 * is sent and how its reply is read. The test in evals/read/ uses both, so
 * that what is measured there is what the product does.
 */

type Image = Extract<ModelPart, { type: "image" }>;

/** The limit covers the model's thinking as well as its reply, which is a few hundred tokens. */
export const PARTS_MAX_OUTPUT_TOKENS = 4000;

export interface QuestionPart {
  /** As printed, each level in its brackets: "(a)", "(b)(ii)". */
  label: string;
  /** The marks printed for this part, or null when none are. */
  marks: number | null;
}

export interface ReadQuestion {
  /** The question's main number as printed, or null when the picture shows none. */
  number: string | null;
  /** A short name for the desk's list. Empty when the model gave none. */
  title: string;
  /** In the order printed. Empty for a question that asks for one answer. */
  parts: QuestionPart[];
  /** The model had to guess a label or a number of marks. */
  unsure: boolean;
}

/** What the model is sent. `instructions` is companion/parts.md, whole. */
export function partsRequest(instructions: string, question: Omit<Image, "type">): ModelRequest {
  return {
    system: instructions,
    content: [{ type: "image", ...question }],
    maxOutputTokens: PARTS_MAX_OUTPUT_TOKENS,
  };
}

/** The JSON object in a reply, or null. Some models wrap JSON in a code fence however they are asked. */
export function jsonObjectIn(answer: string): Record<string, unknown> | null {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(answer.slice(start, end + 1));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * A label in the one spelling the product keeps: every level in round
 * brackets, lower case, no spaces. "a (i)", "(A)(i)" and "a.i" all become
 * "(a)(i)". The label of a question's part and the label of the same part in
 * its mark scheme have to meet, so both are read through this.
 */
export function readLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const levels = value.toLowerCase().match(/[a-z0-9]+/g);
  if (!levels) return value.trim() === "" ? "" : null;
  return levels.map((level) => `(${level})`).join("");
}

export function readMarks(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function readPart(value: unknown): QuestionPart | null {
  if (typeof value !== "object" || value === null) return null;
  const { label, marks } = value as Record<string, unknown>;
  const read = readLabel(label);
  if (read === null || read === "") return null;
  return { label: read, marks: readMarks(marks) };
}

/**
 * Reads the model's reply, or returns null when it is not the JSON object
 * the instructions ask for. A part that cannot be used is left out; the
 * rest of the reply still stands.
 */
export function parseParts(answer: string): ReadQuestion | null {
  const parsed = jsonObjectIn(answer);
  if (!parsed || !Array.isArray(parsed.parts)) return null;
  const { number, title, parts, unsure } = parsed;
  const label = typeof number === "number" ? String(number) : typeof number === "string" ? number.trim() : "";
  return {
    number: label === "" ? null : label.replace(/\.$/, ""),
    title: typeof title === "string" ? title.trim().replace(/\.$/, "") : "",
    parts: parts.map(readPart).filter((part) => part !== null),
    unsure: unsure === true,
  };
}
