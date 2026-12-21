import type { ModelRequest } from "../ports";
import { sentencesOf } from "./feedback-format";

/**
 * The review of a whole paper (docs/milestones.md, step nine; docs/spec.md,
 * "整张卷子": "做完后的回顾分三层"; board: WholeReview).
 *
 * A student who worked through a paper in one sitting says they are done.
 * The companion then looks at each question that was written on, with the
 * same look as "Show my working" (./look.ts), and its replies are kept with
 * the questions. After that it is asked once more, here, with nothing but
 * those replies in front of it, for the page the student sees first: one
 * sentence about the whole paper, the few questions most worth going back
 * to, and one line on each of the others.
 *
 * It is told the topic of the syllabus each question is on, as read with
 * the question (./parts.ts). When an idea is what went wrong, it names the
 * topic that idea belongs to, and the page offers to explore it
 * (docs/milestones.md, step eleven; board: WholeReview, "Want me to help?").
 *
 * This file holds what the backend and the eval script have to agree on:
 * what the model is sent, and how its answer is read. The instructions are
 * companion/review.md.
 */

/** The limit covers the model's thinking as well as its answer. */
export const REVIEW_MAX_OUTPUT_TOKENS = 3000;

/** How many questions the review may pick out as most worth going back to. */
export const MAX_LOOKS = 3;

/** One question of the paper, as the companion is told of it. */
export interface ReviewQuestion {
  /** Its place in the paper, counted from 1. The companion names it "Q<place>". */
  place: number;
  /** The question's short name, when it has been read. */
  title: string | null;
  /** The student flagged it while working, to come back to. */
  flagged: boolean;
  /** The topics of the syllabus its parts are on, each once; empty when none were read. */
  topics: { id: string; name: string }[];
  /**
   * What there is of the working: the companion's reply to it, in the format
   * of ./feedback-format.ts; "blank" when nothing was written; "unread" when
   * something was written and the companion did not get to read it.
   */
  working: { reply: string } | "blank" | "unread";
}

/** The first line of a request. The fake model knows a review by it. */
export const REVIEW_OPENING = "The paper the student worked through has ";

/** What the model is sent. `instructions` is companion/review.md, whole. */
export function reviewRequest(instructions: string, questions: readonly ReviewQuestion[]): ModelRequest {
  const blocks = [`${REVIEW_OPENING}${questions.length} questions.`];
  for (const question of questions) {
    const lines = [question.title ? `Q${question.place}, "${question.title}"` : `Q${question.place}`];
    if (question.topics.length > 0) {
      const named = question.topics.map((topic) => `${topic.name} (${topic.id})`);
      lines.push(`${named.length === 1 ? "Topic" : "Topics of its parts"}: ${named.join("; ")}`);
    }
    if (question.flagged) lines.push("The student flagged it to come back to.");
    if (question.working === "blank") lines.push("The student wrote nothing for it.");
    else if (question.working === "unread") lines.push("You did not get to read the working for it.");
    else lines.push(`Your reply to the working:\n${sentencesOf(question.working.reply)}`);
    blocks.push(lines.join("\n"));
  }
  return {
    system: instructions,
    content: [{ type: "text", text: blocks.join("\n\n") }],
    maxOutputTokens: REVIEW_MAX_OUTPUT_TOKENS,
  };
}

/**
 * The sentence about the whole paper is one of three (docs/decisions.md,
 * "伴侣"): "You're good with this"; "You're mostly good to go, just keep in
 * mind …"; "Maybe look closer into …". The model says which and fills in the
 * rest; the page has the fixed words. With an idea to look closer into it
 * can name the topic of the syllabus the idea belongs to, which is where
 * "Yes, help me" leads.
 */
export type Whole =
  | { kind: "good" }
  | { kind: "mostly"; text: string }
  | { kind: "closer"; text: string; topic?: string };

export interface Review {
  whole: Whole;
  /** The questions most worth going back to, the most worth first. */
  look: { place: number; kind: string; text: string }[];
  /** Every other question, one sentence each; questions that get the same sentence share it. */
  rest: { places: number[]; text: string }[];
}

export interface ReadReview {
  /** Null when the answer cannot be shown: no line about the whole paper, or a line the page cannot place. */
  review: Review | null;
  /** What is off about the answer, for the eval report. */
  problems: string[];
}

const WHOLE = /^(all_good|mostly|closer):\s*(.*)$/;
const LOOK = /^look\s+Q(\d+):\s*([^|]+?)\s*\|\s*(.+)$/;
const REST = /^rest((?:\s+Q\d+)+):\s*(.+)$/;
const TOPIC = /^topic:\s*(\S*)\s*$/;

/** Takes off the full stop a phrase was given: the page writes the phrase into its own sentence. */
const phrase = (text: string) => text.trim().replace(/[.。]$/, "");

/**
 * Reads the model's answer. `places` are the places of the paper's
 * questions, `topics` the ids of the topics those questions are on. An
 * answer is shown when it says how the whole paper stands and every line
 * is one the page can place; a question it left out or named twice is
 * reported and does not stop it, and neither does a topic that none of the
 * paper's questions is on: that line is left out.
 */
export function readReview(
  answer: string,
  places: readonly number[],
  topics: readonly string[] = [],
): ReadReview {
  const problems: string[] = [];
  let whole: Whole | null = null;
  const look: Review["look"] = [];
  const rest: Review["rest"] = [];
  /** The topic the answer names for its idea, when the paper has a question on it. */
  let topic: string | null = null;
  let broken = false;
  const known = (place: number) => places.includes(place);

  for (const raw of answer.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    const first = WHOLE.exec(line);
    if (first) {
      if (whole) problems.push("There is more than one line about the whole paper.");
      const text = phrase(first[2] ?? "");
      if (first[1] === "all_good") whole ??= { kind: "good" };
      else if (text === "") {
        problems.push(`The ${first[1]} line is empty.`);
        broken = true;
      } else whole ??= { kind: first[1] as "mostly" | "closer", text };
      continue;
    }
    const picked = LOOK.exec(line);
    if (picked) {
      const place = Number(picked[1]);
      if (!known(place)) {
        problems.push(`A look line names Q${place}, which the paper does not have.`);
        broken = true;
      } else look.push({ place, kind: (picked[2] ?? "").trim(), text: (picked[3] ?? "").trim() });
      continue;
    }
    const others = REST.exec(line);
    if (others) {
      const named = [...(others[1] ?? "").matchAll(/Q(\d+)/g)].map((match) => Number(match[1]));
      const unknown = named.filter((place) => !known(place));
      if (unknown.length > 0) {
        problems.push(`A rest line names Q${unknown.join(", Q")}, which the paper does not have.`);
        broken = true;
      } else rest.push({ places: named, text: (others[2] ?? "").trim() });
      continue;
    }
    const about = TOPIC.exec(line);
    if (about) {
      const id = (about[1] ?? "").toLowerCase();
      if (topics.includes(id)) topic ??= id;
      else if (id !== "")
        problems.push(`The topic line names "${id}", which no question of the paper is on.`);
      continue;
    }
    problems.push(`A line has no known tag: "${line}"`);
    broken = true;
  }

  if (!whole) problems.push("There is no line about the whole paper.");
  if (look.length > MAX_LOOKS) {
    problems.push(`There are ${look.length} look lines; at most ${MAX_LOOKS} are allowed.`);
    broken = true;
  }
  const named = [...look.map((each) => each.place), ...rest.flatMap((each) => each.places)];
  for (const place of places) {
    const times = named.filter((each) => each === place).length;
    if (times === 0) problems.push(`Q${place} is not spoken of.`);
    if (times > 1) problems.push(`Q${place} is spoken of ${times} times.`);
  }
  if (whole?.kind === "good" && look.length > 0) {
    problems.push("The paper is said to be good, and there are look lines.");
  }
  if (topic && whole?.kind !== "closer")
    problems.push("A topic is named without an idea to look closer into.");
  if (topic && whole?.kind === "closer") whole = { ...whole, topic };
  return { review: whole && !broken ? { whole, look, rest } : null, problems };
}
