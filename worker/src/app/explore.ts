import type { ModelRequest } from "../ports";

/**
 * Exploring a topic (docs/milestones.md, step ten; docs/spec.md, "探一探";
 * boards: ExploreText, ExploreEnd).
 *
 * A student picks a topic and the companion asks a few questions, one on
 * each screen, each with a few answers to pick from. Every question is
 * written when it is needed, from the topic and the answers so far. After
 * the last answer the companion writes how the student pictures the topic
 * right now, and what that rests on.
 *
 * This file holds what the backend and the eval script have to agree on:
 * what the model is sent, and how its answer is read. The instructions are
 * companion/explore.md.
 */

/** The limit covers the model's thinking as well as its answer. */
export const EXPLORE_MAX_OUTPUT_TOKENS = 2500;

/** A question offers at least and at most this many answers. */
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;

/** The topic, as the companion is told of it. */
export interface ExploreTopic {
  name: string;
  /** What it is part of in the syllabus, the nearest first. */
  within: string[];
  /** Taught at the higher level only. */
  higher: boolean;
}

/** One question of an exploration and what the student answered. */
export interface ExploreTurn {
  question: string;
  options: string[];
  /** Which option the student picked, counted from 0. */
  picked: number;
  /** The sentence they added, when they added one. */
  sentence: string | null;
}

export interface Exploring {
  topic: ExploreTopic;
  /** How many questions this exploration has. */
  total: number;
  /** The questions answered so far, in order. */
  turns: ExploreTurn[];
  /** The picture from the student's last exploration of this topic, with the day as the page writes it. */
  last: { picture: string; when: string } | null;
  /** What the companion has noticed in the student's working and may speak of (app/notice-store.ts). */
  noticed: string[];
}

/** The first words of a request. The fake model knows an exploration by them. */
export const EXPLORE_OPENING = "The student is exploring: ";
/** The last line of a request for the picture. The fake model tells the two requests apart by it. */
export const PICTURE_LINE = "The student has answered every question. Write the picture.";

/** The letter the page puts before an option. */
export const letterOf = (index: number) => String.fromCharCode(65 + index);

function told(exploring: Exploring): string[] {
  const { topic, total, turns, last, noticed } = exploring;
  const within = topic.within.length > 0 ? `, part of ${topic.within.join(", in ")}` : "";
  const blocks = [
    `${EXPLORE_OPENING}${topic.name}${within}${topic.higher ? " (Higher)" : ""}.\nThis exploration has ${total} questions.`,
  ];
  if (last) {
    blocks.push(`The picture you gave them last time, on ${last.when}:\n${last.picture}`);
  }
  if (noticed.length > 0) {
    blocks.push(
      `What you have noticed in their working on practice questions:\n${noticed.map((line) => `- ${line}`).join("\n")}`,
    );
  }
  turns.forEach((turn, index) => {
    const lines = [`Question ${index + 1}, as you asked it:`, turn.question];
    lines.push(...turn.options.map((option, at) => `${letterOf(at)}. ${option}`));
    lines.push(`The student picked ${letterOf(turn.picked)}.`);
    lines.push(turn.sentence ? `They added: "${turn.sentence}"` : "They added no sentence.");
    blocks.push(lines.join("\n"));
  });
  return blocks;
}

/** What the model is sent for the next question. `instructions` is companion/explore.md, whole. */
export function questionRequest(instructions: string, exploring: Exploring): ModelRequest {
  const place = exploring.turns.length + 1;
  const blocks = [...told(exploring), `Write question ${place} of ${exploring.total}.`];
  return {
    system: instructions,
    content: [{ type: "text", text: blocks.join("\n\n") }],
    maxOutputTokens: EXPLORE_MAX_OUTPUT_TOKENS,
  };
}

/** What the model is sent for the picture, once every question is answered. */
export function pictureRequest(instructions: string, exploring: Exploring): ModelRequest {
  return {
    system: instructions,
    content: [{ type: "text", text: [...told(exploring), PICTURE_LINE].join("\n\n") }],
    maxOutputTokens: EXPLORE_MAX_OUTPUT_TOKENS,
  };
}

export interface AskedQuestion {
  question: string;
  options: string[];
}

export interface ReadAsked {
  /** Null when the answer cannot be shown: no question, or too few or too many answers to pick from. */
  asked: AskedQuestion | null;
  /** What is off about the answer, for the eval report. */
  problems: string[];
}

const TAGGED = /^(ask|option|picture|from):\s*(.*)$/;

/** Reads the model's answer to a request for a question. */
export function readAsked(answer: string): ReadAsked {
  const problems: string[] = [];
  let question: string | null = null;
  const options: string[] = [];
  for (const raw of answer.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    const tagged = TAGGED.exec(line);
    const text = (tagged?.[2] ?? "").trim();
    if (tagged?.[1] === "ask" && text !== "") {
      if (question !== null) problems.push("There is more than one ask line.");
      question ??= text;
    } else if (tagged?.[1] === "option" && text !== "") {
      options.push(text);
    } else {
      problems.push(`A line is not part of a question: "${line}"`);
    }
  }
  if (question === null) problems.push("There is no ask line.");
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
    problems.push(`There are ${options.length} options; ${MIN_OPTIONS} to ${MAX_OPTIONS} are allowed.`);
  }
  const shown = question !== null && options.length >= MIN_OPTIONS && options.length <= MAX_OPTIONS;
  return { asked: shown && question !== null ? { question, options } : null, problems };
}

export interface Picture {
  /** How the student pictures the topic right now, as one paragraph. */
  text: string;
  /** What it rests on: things the student picked or wrote in this exploration. */
  basis: string[];
}

export interface ReadPicture {
  /** Null when the answer cannot be shown: there is no picture line. */
  picture: Picture | null;
  problems: string[];
}

/** Reads the model's answer to a request for the picture. */
export function readPicture(answer: string): ReadPicture {
  const problems: string[] = [];
  let text: string | null = null;
  const basis: string[] = [];
  for (const raw of answer.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    const tagged = TAGGED.exec(line);
    const said = (tagged?.[2] ?? "").trim();
    if (tagged?.[1] === "picture" && said !== "") {
      if (text !== null) problems.push("There is more than one picture line.");
      text ??= said;
    } else if (tagged?.[1] === "from" && said !== "") {
      basis.push(said);
    } else {
      problems.push(`A line is not part of a picture: "${line}"`);
    }
  }
  if (text === null) problems.push("There is no picture line.");
  if (basis.length === 0) problems.push("The picture says nothing of what it rests on.");
  return { picture: text !== null ? { text, basis } : null, problems };
}
