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
  /**
   * For a new try at a question (migrations/0013_tries.sql): one thing that
   * stood in the try before it and what stands in its place now. The first
   * line of a reply, when the reply has one.
   */
  | { tag: "last_time"; text: string }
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
  /**
   * The method is whole and only the numbers are left, and the student can
   * go on (board: FeedbackNext; docs/milestones.md, step eight).
   */
  | { tag: "next"; text: string }
  /**
   * The same page, for a student the companion asks to take it all the way
   * to a number (board: FeedbackFinish).
   */
  | { tag: "finish"; text: string }
  /**
   * A short remark beside one place in the working. On a page written on
   * screen the place is the line with this printed number. On photographed
   * working `line` is 0 and `spot` says where: the page, and the marks on
   * the rulers beside it.
   */
  | { tag: "note"; line: number; text: string; spot?: Spot }
  /**
   * A few words that name what is left to look at, for the student's desk
   * ("To look at: the unit on the height"). The last line of a reply with
   * try lines. The question page does not show it.
   */
  | { tag: "desk"; text: string }
  /**
   * For a request that holds what the companion has noticed about the
   * student (migrations/0014_noticing.sql): how the new try bears on one of
   * those lines ("Units used to go wrong for you. Not lately."). After the
   * reply's sentences about the working.
   */
  | { tag: "about_you"; text: string }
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

/** A place on photographed working. */
export interface Spot {
  /** Which photo, counted from 1. */
  page: number;
  /** The mark on the ruler down the left edge, level with the place: 0 at the top, 100 at the bottom. */
  y: number;
  /** The mark on the ruler along the top edge, above the place: 0 at the left, 100 at the right. */
  x: number;
}

export type FeedbackShape =
  | "direction"
  | "complete"
  | "next"
  | "finish"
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

const TAGGED =
  /^(last_time|good|complete|next|finish|more|desk|about_you|unclear|empty|answer_only|off_subject):\s*(.*)$/;
// "try: ..." or, with the part of the question, "try (ii): ..." and "try (a)(i): ...".
const TRY = /^try((?:\s*\([^()\s]{1,6}\)){0,3}):\s*(.*)$/;
// "note 3: ..." beside a printed line number; "note 1 46 47: ..." at a place
// on a photo: the page, then the two ruler marks. Two numbers are read as the
// two marks on page 1: a reply about a single photo sometimes leaves the page out.
const NOTE = /^note\s+(\d+)(?:\s+(\d+))?(?:\s+(\d+))?:\s*(.*)$/;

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
      const numbers = [note[1], note[2], note[3]].filter((each) => each !== undefined).map(Number);
      const text = note[4] ?? "";
      if (numbers.length === 1) {
        lines.push({ tag: "note", line: numbers[0] as number, text });
      } else {
        const [page, y, x] = numbers.length === 3 ? numbers : [1, ...numbers];
        lines.push({
          tag: "note",
          line: 0,
          text,
          spot: { page: page as number, y: y as number, x: x as number },
        });
      }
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
  // Notes, the line for the desk, the line about the earlier try and the line about the
  // student go with a reply; they do not make it one kind or another.
  const tags = parsed.lines
    .filter((line) => !["note", "desk", "last_time", "about_you"].includes(line.tag))
    .map((line) => line.tag);
  const key = tags.join(" ");
  // One thing that works, then one to four things to look at, then
  // possibly the line that says there are more.
  if (/^good( try){1,4}( more)?$/.test(key)) return "direction";
  if (key === "complete") return "complete";
  if (key === "next" || key === "finish") return key;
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

/**
 * Whether a reply of this shape is feedback on the working: something to
 * look at, nothing to change, or only the numbers left. These are the
 * replies that are kept with a try and that the next look is told of.
 */
export function aboutWorking(shape: FeedbackShape | null): boolean {
  return shape === "direction" || shape === "complete" || shape === "next" || shape === "finish";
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

const WORD_LIMITS = {
  last_time: 30,
  good: 30,
  try: 40,
  complete: 30,
  next: 30,
  finish: 30,
  note: 8,
  desk: 8,
  about_you: 16,
  unclear: 25,
  off_subject: 25,
} as const;
/** How many things to look at one reply may list, and how many notes it may put on the paper. */
const MAX_TRIES = 4;
const MAX_NOTES = 6;
const TRY_WORDS_WHEN_SEVERAL = 25;
/** The fixed sentence that ends a reply which could not list everything. The page shows it as written. */
export const MORE_REPLY = "There is more to look at after these.";
export const EMPTY_REPLY = "I can't see any working on this page yet.";
/**
 * The one sentence for a page that holds only a result where the question asks
 * for working (docs/decisions.md). A result that is all the question asks for,
 * such as an option letter, is read like any other page and does not get this
 * line. The page shows it as the companion's words, so changing it is changing
 * interface copy.
 */
export const ANSWER_ONLY_REPLY =
  "I can only see your answer on this page. I look at the working that leads to an answer, so write a line on how you got there and I'll look at that.";

// How the companion encourages, and whether it says a step is right, are its
// own to choose (docs/spec.md, "反馈"), so no word of praise or verdict is
// flagged here. Whether a verdict matches the page is for a person to judge.
// "2/3", "2 out of 3", "3 marks", "70%", "grade", "score".
const MARK_PATTERNS = /\b\d+\s*\/\s*\d+\b|\b\d+\s+out of\s+\d+\b|\bmarks?\b|\d\s*%|\bgrades?\b|\bscores?\b/i;
const TICKS_AND_EMOJI = /[✓✔✕✖✗✘☑☒]|\p{Extended_Pictographic}/u;

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Checks an answer against the format. `working` says what the notes may
 * point at: for a page written on screen, how many numbered lines it has;
 * for photographed working, how many photos. Leave it out when unknown.
 * `earlier` says whether the request held an earlier try of the question,
 * and `known` whether it held what the companion has noticed about the
 * student, when those are known.
 */
export function checkFeedback(
  answer: string,
  working?: number | { photos: number },
  earlier?: boolean,
  known?: boolean,
): FeedbackProblem[] {
  const printedLines = typeof working === "number" ? working : undefined;
  const photos = typeof working === "object" ? working.photos : undefined;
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
  if (notes.length > 0 && !aboutWorking(shape)) {
    form("Notes are only allowed with a reply about the working.");
  }
  if (parsed.lines[0]?.tag === "note") form("A note comes before the line it belongs to.");
  const compared = parsed.lines.filter((line) => line.tag === "last_time");
  if (compared.length > 1) form(`There are ${compared.length} last_time lines; a reply has at most one.`);
  if (compared.length > 0 && parsed.lines[0]?.tag !== "last_time")
    form("The last_time line is the first line.");
  if (compared.length > 0 && !aboutWorking(shape)) {
    form("A last_time line is only for a reply with feedback on the new try.");
  }
  if (compared.length > 0 && earlier === false) {
    form("A last_time line is only for a request that holds an earlier try.");
  }
  const abouts = parsed.lines.filter((line) => line.tag === "about_you");
  if (abouts.length > 1) form(`There are ${abouts.length} about_you lines; a reply has at most one.`);
  if (abouts.length > 0 && !aboutWorking(shape)) {
    form("An about_you line is only for a reply with feedback on the working.");
  }
  if (abouts.length > 0 && known === false) {
    form("An about_you line is only for a request that holds what you have noticed about the student.");
  }
  const lastSentence = parsed.lines.findLastIndex((line) =>
    ["good", "try", "more", "complete", "next", "finish"].includes(line.tag),
  );
  if (abouts.length > 0 && parsed.lines.findIndex((line) => line.tag === "about_you") < lastSentence) {
    form("The about_you line comes after the sentences about the working.");
  }
  const desks = parsed.lines.filter((line) => line.tag === "desk");
  if (desks.length > 1) form(`There are ${desks.length} desk lines; a reply has one.`);
  if (desks.length > 0 && shape !== "direction") form("A desk line is only for a reply with try lines.");
  if (desks.length === 0 && shape === "direction") form("A reply with try lines ends with a desk line.");
  if (desks.length > 0 && parsed.lines.at(-1)?.tag !== "desk") form("The desk line is the last line.");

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
    if (line.tag === "desk" && /^[A-Z][a-z]/.test(line.text)) {
      form("The desk line must start with a lower-case letter: it follows “To look at:”.");
    }
    if (line.tag === "desk" && /[.?!]$/.test(line.text)) {
      form("The desk line is a phrase: it ends without a full stop or a question mark.");
    }
    if (line.tag === "note" && line.spot) {
      const { page, y, x } = line.spot;
      if (printedLines !== undefined) form("A note gives ruler marks for a page written on screen.");
      else if (page < 1 || (photos !== undefined && page > photos)) {
        form(`A note points at page ${page}, which is not among the photos.`);
      }
      if (y > 100 || x > 100) form(`A note gives the marks ${y} and ${x}; the rulers end at 100.`);
    } else if (line.tag === "note") {
      if (photos !== undefined) form("A note gives a printed line number for photographed working.");
      else if (line.line < 1 || (printedLines !== undefined && line.line > printedLines)) {
        form(`A note points at line ${line.line}, which is not printed on the page.`);
      }
    }

    if (TICKS_AND_EMOJI.test(line.text)) form(`The ${line.tag} line has a tick, a cross or an emoji.`);

    const mark = MARK_PATTERNS.exec(line.text);
    if (mark) review(`Possible mark or score: "${mark[0]}" in the ${line.tag} line.`);
  }

  return problems;
}

/**
 * What the student's desk says is left to look at in the question, after
 * the words "To look at:" (board: PracticeHome): the reply's desk line, or
 * null when the reply has none. A full stop the model put after it is left
 * off, since the desk shows a phrase.
 */
export function deskOf(lines: FeedbackLine[]): string | null {
  const line = lines.find((each) => each.tag === "desk");
  const text = line?.text.replace(/\.$/, "").trim();
  return text ? text : null;
}

/** The reply's line about what the companion knows of the student, or null when it has none. */
export function aboutYouOf(lines: FeedbackLine[]): string | null {
  const line = lines.find((each) => each.tag === "about_you");
  return line && "text" in line && line.text !== "" ? line.text : null;
}

/** The reply's line about the earlier try, or null when it has none. */
export function comparisonOf(lines: FeedbackLine[]): string | null {
  const line = lines.find((each) => each.tag === "last_time");
  return line && "text" in line && line.text !== "" ? line.text : null;
}

/**
 * A reply as it is told again beside a try that has been put away: its
 * sentences about the working, without the notes (which point at numbers and
 * marks of a page that is no longer shown that way), the line for the desk,
 * what it said of the try before that one and what it said of the student.
 */
export function sentencesOf(answer: string): string {
  return answer
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^(note\b|desk:|last_time:|about_you:)/.test(line))
    .join("\n");
}

/** One thing to look at, with the notes that point at it on the paper. */
export interface Direction {
  /** 1 for the first thing listed, 2 for the second, and so on. The page shows it when there are several. */
  number: number;
  text: string;
  part?: string;
  notes: { line: number; text: string; spot?: Spot }[];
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
      current?.notes.push(
        line.spot
          ? { line: line.line, text: line.text, spot: line.spot }
          : { line: line.line, text: line.text },
      );
    } else {
      current = null;
    }
  }
  return directions;
}
