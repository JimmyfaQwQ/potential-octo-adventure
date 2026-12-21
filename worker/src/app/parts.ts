import type { ModelPart, ModelRequest } from "../ports";
import { findTopic, type SyllabusGroup } from "../syllabus";

/**
 * Reading what a question is called and which parts it has (docs/milestones.md,
 * step three; docs/spec.md, "带题来": "把上传的内容转成结构化数据：小问、分值").
 *
 * The model is shown the question's picture, the same one the student sees,
 * and replies with a short name, the parts and the marks of each. The
 * instructions it follows are companion/parts.md.
 *
 * In the same reply it says which topic of the syllabus each part is on
 * (docs/milestones.md, step eleven). The syllabus is a list that will be
 * corrected (docs/open.md), so it is sent with the request and kept out of
 * the instruction file.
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
  /**
   * The topic each part is on: a part's label to a topic's id. A question
   * without parts has its topic under "". A part is left out when the model
   * named no topic for it, or one the syllabus does not have.
   */
  topics: Record<string, string>;
}

/** Where the topic of a question without parts is kept in `topics`. */
export const WHOLE_QUESTION = "";

/** The heading the syllabus is sent under, after the instructions. */
export const SYLLABUS_HEADING = "# The syllabus";

/** The syllabus as the model reads it: a line for each topic, its id first; narrower topics set in under theirs. */
export function syllabusList(syllabus: readonly SyllabusGroup[]): string {
  return syllabus
    .map((group) =>
      [
        `${group.name}:`,
        ...group.topics.flatMap((topic) => [
          `- ${topic.id}: ${topic.name}${topic.higher ? " (higher level only)" : ""}`,
          ...(topic.parts ?? []).map((part) => `  - ${part.id}: ${part.name}`),
        ]),
      ].join("\n"),
    )
    .join("\n\n");
}

/**
 * What the model is sent. `instructions` is companion/parts.md, whole; the
 * syllabus follows it, so everything before the picture is the same from
 * one question to the next.
 */
export function partsRequest(
  instructions: string,
  question: Omit<Image, "type">,
  syllabus: readonly SyllabusGroup[],
): ModelRequest {
  return {
    system: `${instructions.trimEnd()}\n\n${SYLLABUS_HEADING}\n\n${syllabusList(syllabus)}\n`,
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

function readPart(value: unknown): (QuestionPart & { topic: unknown }) | null {
  if (typeof value !== "object" || value === null) return null;
  const { label, marks, topic } = value as Record<string, unknown>;
  const read = readLabel(label);
  if (read === null || read === "") return null;
  return { label: read, marks: readMarks(marks), topic };
}

/** A topic's id as the syllabus has it, or null for anything else. */
function readTopic(value: unknown, syllabus: readonly SyllabusGroup[]): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return findTopic(syllabus, id) ? id : null;
}

/**
 * Reads the model's reply, or returns null when it is not the JSON object
 * the instructions ask for. A part that cannot be used is left out; the
 * rest of the reply still stands. A topic is kept only when it is one of
 * the syllabus's.
 */
export function parseParts(answer: string, syllabus: readonly SyllabusGroup[]): ReadQuestion | null {
  const parsed = jsonObjectIn(answer);
  if (!parsed || !Array.isArray(parsed.parts)) return null;
  const { number, title, parts, unsure, topic } = parsed;
  const read = parts.map(readPart).filter((part) => part !== null);
  const topics: Record<string, string> = {};
  for (const part of read) {
    const on = readTopic(part.topic, syllabus);
    if (on) topics[part.label] = on;
  }
  const whole = read.length === 0 ? readTopic(topic, syllabus) : null;
  if (whole) topics[WHOLE_QUESTION] = whole;
  const label = typeof number === "number" ? String(number) : typeof number === "string" ? number.trim() : "";
  return {
    number: label === "" ? null : label.replace(/\.$/, ""),
    title: typeof title === "string" ? title.trim().replace(/\.$/, "") : "",
    parts: read.map(({ label, marks }) => ({ label, marks })),
    unsure: unsure === true,
    topics,
  };
}
