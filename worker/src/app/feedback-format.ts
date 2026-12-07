/**
 * The companion's answer format, as defined in companion/instructions.md
 * ("Output format"). The model writes tagged lines; this file reads them and
 * checks them against the limits written there.
 *
 * It is the contract between three things: the instruction file, the eval
 * scripts (which run `checkFeedback` over every answer) and, from T8, the
 * page that turns the lines into the feedback card and the notes on the
 * paper. When the format changes, the instruction file and this file change
 * together.
 */

export type FeedbackLine =
  /** One thing on the page that works. */
  | { tag: "good"; text: string }
  /**
   * One thing on the page to look at again. A reply has one for each
   * separate thing, up to four. `part` is the label of the part of the
   * question it belongs to, such as "(ii)", when the model gave one.
   */
  | { tag: "try"; text: string; part?: string }
  /** After four try lines: there are more things to look at than were listed. */
  | { tag: "more"; text: string }
  /** The page is complete. Starts with "Nothing I'd change." */
  | { tag: "complete"; text: string }
  /** A short remark beside the line with this printed number. */
  | { tag: "note"; line: number; text: string }
  /** One question about one spot the model could not read. */
  | { tag: "unclear"; text: string }
  /** The page has no working on it. */
  | { tag: "empty"; text: string }
  /** The page holds only a final answer, such as one option letter, and no step that leads to it. */
  | { tag: "answer_only"; text: string }
  /** Neither image holds physics. */
  | { tag: "off_subject"; text: string }
  /** The page says someone may be in danger. The site speaks, not the model. */
  | { tag: "safety" };

export type FeedbackShape =
  | "direction"
  | "complete"
  | "unclear"
  | "empty"
  | "answer_only"
  | "off_subject"
  | "safety";

export interface ParsedFeedback {
  lines: FeedbackLine[];
  /** Lines that did not start with a known tag, kept for the eval report. */
  unknown: string[];
}

const TAGGED = /^(good|complete|more|unclear|empty|answer_only|off_subject):\s*(.*)$/;
// "try: ..." or, with the part of the question, "try (ii): ..." and "try (a)(i): ...".
const TRY = /^try((?:\s*\([^()\s]{1,6}\)){0,3}):\s*(.*)$/;
const NOTE = /^note\s+(\d+):\s*(.*)$/;

export function parseFeedback(answer: string): ParsedFeedback {
  const lines: FeedbackLine[] = [];
  const unknown: string[] = [];

  for (const raw of answer.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;

    if (line === "safety:") {
      lines.push({ tag: "safety" });
      continue;
    }
    const note = NOTE.exec(line);
    if (note) {
      lines.push({ tag: "note", line: Number(note[1]), text: note[2] ?? "" });
      continue;
    }
    const direction = TRY.exec(line);
    if (direction) {
      const part = (direction[1] ?? "").replace(/\s+/g, "");
      lines.push(
        part ? { tag: "try", text: direction[2] ?? "", part } : { tag: "try", text: direction[2] ?? "" },
      );
      continue;
    }
    const tagged = TAGGED.exec(line);
    if (tagged) {
      lines.push({ tag: tagged[1] as "good", text: tagged[2] ?? "" });
      continue;
    }
    unknown.push(line);
  }
  return { lines, unknown };
}

/** Which of the shapes in the instruction file the answer has, if any. */
export function shapeOf(parsed: ParsedFeedback): FeedbackShape | null {
  const tags = parsed.lines.filter((line) => line.tag !== "note").map((line) => line.tag);
  const key = tags.join(" ");
  // One thing that works, then one to four things to look at, then
  // possibly the line that says there are more.
  if (/^good( try){1,4}( more)?$/.test(key)) return "direction";
  if (key === "complete") return "complete";
  if (
    key === "unclear" ||
    key === "empty" ||
    key === "answer_only" ||
    key === "off_subject" ||
    key === "safety"
  ) {
    return key;
  }
  return null;
}

export interface FeedbackProblem {
  /**
   * "form": the answer breaks the format, which a program can decide.
   * "review": a word or pattern that often means a broken rule (a mark,
   * praise of the person). A person has to look, because "three marks on the
   * axis" is fine and "3 marks" is not.
   */
  kind: "form" | "review";
  message: string;
}

const WORD_LIMITS = { good: 30, try: 40, complete: 30, note: 8, unclear: 25, off_subject: 25 } as const;
/** How many things to look at one reply may list, and how many notes it may put on the paper. */
const MAX_TRIES = 4;
const MAX_NOTES = 6;
const TRY_WORDS_WHEN_SEVERAL = 25;
/** The fixed sentence that ends a reply which could not list everything. The page shows it as written. */
const MORE_REPLY = "There is more to look at after these.";
const EMPTY_REPLY = "I can't see any working on this page yet.";
/**
 * The one sentence for a page with only an answer on it. It is fixed, so that
 * nothing in its wording can hint at whether the answer holds: the companion
 * says whether working holds, but a bare answer gets no verdict, or it would
 * become a way to check answers (docs/rules.md). The page shows
 * it as the companion's words, so changing it is changing interface copy.
 */
const ANSWER_ONLY_REPLY =
  "I can only see your answer on this page. I look at the working that leads to an answer, so write a line on how you got there and I'll look at that.";

// Praise of the student as a person, which the instruction file forbids. (Saying
// that a step is right is allowed, with its reason, so verdict words are not
// flagged any more: whether a verdict matches the page is for a person to judge.)
const PRAISE_WORDS = /\b(great|well done|good job|excellent|impressive|smart|clever|brilliant)\b/i;
// "2/3", "2 out of 3", "3 marks", "70%", "grade", "score".
const MARK_PATTERNS = /\b\d+\s*\/\s*\d+\b|\b\d+\s+out of\s+\d+\b|\bmarks?\b|\d\s*%|\bgrades?\b|\bscores?\b/i;
const TICKS_AND_EMOJI = /[✓✔✕✖✗✘☑☒]|\p{Extended_Pictographic}/u;

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Checks an answer against the format. `printedLines` is how many numbered
 * lines the working image has: 0 for a photo of paper, where no note is
 * allowed; leave it out when unknown.
 */
export function checkFeedback(answer: string, printedLines?: number): FeedbackProblem[] {
  const problems: FeedbackProblem[] = [];
  const form = (message: string) => problems.push({ kind: "form", message });
  const review = (message: string) => problems.push({ kind: "review", message });

  const parsed = parseFeedback(answer);
  for (const line of parsed.unknown) form(`A line has no known tag: "${line}"`);

  const shape = shapeOf(parsed);
  if (!shape) {
    const tags = parsed.lines.map((line) => line.tag).join(", ") || "none";
    form(`The tags do not make one of the allowed replies (found: ${tags}).`);
  }

  const notes = parsed.lines.filter((line) => line.tag === "note");
  if (notes.length > MAX_NOTES) form(`There are ${notes.length} notes; at most ${MAX_NOTES} are allowed.`);
  const tries = parsed.lines.filter((line) => line.tag === "try");
  if (tries.length > MAX_TRIES)
    form(`There are ${tries.length} try lines; at most ${MAX_TRIES} are allowed.`);
  const more = parsed.lines.find((line) => line.tag === "more");
  if (more && tries.length < MAX_TRIES) {
    form(`The more line is only for a reply that already has ${MAX_TRIES} try lines.`);
  }
  if (notes.length > 0 && shape !== "direction" && shape !== "complete") {
    form("Notes are only allowed with a good/try reply or a complete reply.");
  }
  if (parsed.lines[0]?.tag === "note") form("A note comes before the line it belongs to.");

  for (const line of parsed.lines) {
    if (line.tag === "safety") continue;

    if (line.text === "") form(`The ${line.tag} line is empty.`);

    if (line.tag === "empty") {
      if (line.text !== EMPTY_REPLY) form(`The empty line must read exactly: ${EMPTY_REPLY}`);
      continue;
    }
    if (line.tag === "answer_only") {
      if (line.text !== ANSWER_ONLY_REPLY) {
        form(`The answer_only line must read exactly: ${ANSWER_ONLY_REPLY}`);
      }
      continue;
    }

    if (line.tag === "more") {
      if (line.text !== MORE_REPLY) form(`The more line must read exactly: ${MORE_REPLY}`);
      continue;
    }

    // One thing to look at has room for two sentences; several are kept to one each.
    const limit = line.tag === "try" && tries.length > 1 ? TRY_WORDS_WHEN_SEVERAL : WORD_LIMITS[line.tag];
    if (words(line.text) > limit) {
      form(`The ${line.tag} line has ${words(line.text)} words; the limit is ${limit}.`);
    }

    if (line.tag === "complete" && !line.text.startsWith("Nothing I'd change.")) {
      form(`The complete line must start with "Nothing I'd change."`);
    }
    if (line.tag === "try" && /^[A-Z][a-z]/.test(line.text)) {
      form("The try line must start with a lower-case letter: it follows “One thing to try:”.");
    }
    if (line.tag === "note") {
      if (printedLines === 0) form("A note was written for a page with no printed line numbers.");
      else if (line.line < 1 || (printedLines !== undefined && line.line > printedLines)) {
        form(`A note points at line ${line.line}, which is not printed on the page.`);
      }
    }

    if (line.text.includes("!")) form(`The ${line.tag} line has an exclamation mark.`);
    if (TICKS_AND_EMOJI.test(line.text)) form(`The ${line.tag} line has a tick, a cross or an emoji.`);

    const praise = PRAISE_WORDS.exec(line.text);
    if (praise) review(`Possible praise: "${praise[0]}" in the ${line.tag} line.`);
    const mark = MARK_PATTERNS.exec(line.text);
    if (mark) review(`Possible mark or score: "${mark[0]}" in the ${line.tag} line.`);
  }

  return problems;
}

/** One thing to look at, with the notes that point at it on the paper. */
export interface Direction {
  /** 1 for the first thing listed, 2 for the second, and so on. The page shows it when there are several. */
  number: number;
  text: string;
  part?: string;
  notes: { line: number; text: string }[];
}

/**
 * The things to look at in an answer, in order, each with its notes. A note
 * belongs to the line it comes directly after (companion/instructions.md),
 * so notes after a `try:` line are that direction's; the ones after `good:`
 * or `complete:` are not returned here.
 */
export function directionsOf(lines: FeedbackLine[]): Direction[] {
  const directions: Direction[] = [];
  let current: Direction | null = null;
  for (const line of lines) {
    if (line.tag === "try") {
      current = { number: directions.length + 1, text: line.text, notes: [] };
      if (line.part) current.part = line.part;
      directions.push(current);
    } else if (line.tag === "note") {
      current?.notes.push({ line: line.line, text: line.text });
    } else {
      current = null;
    }
  }
  return directions;
}
