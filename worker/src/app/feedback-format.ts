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
  /** One direction. Shown after the words "One thing to try:". */
  | { tag: "try"; text: string }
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

const TAGGED = /^(good|try|complete|unclear|empty|answer_only|off_subject):\s*(.*)$/;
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
  if (key === "good try") return "direction";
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
   * "review": a word or pattern that often means a broken rule (a mark, a
   * verdict, praise). A person has to look, because "the right-hand side" is
   * fine and "that's right" is not.
   */
  kind: "form" | "review";
  message: string;
}

const WORD_LIMITS = { good: 25, try: 40, complete: 30, note: 8, unclear: 25, off_subject: 25 } as const;
const EMPTY_REPLY = "I can't see any working on this page yet.";
/**
 * The one sentence for a page with only an answer on it. It is fixed, so that
 * nothing in its wording can hint at whether the answer holds. The page shows
 * it as the companion's words, so changing it is changing interface copy.
 */
const ANSWER_ONLY_REPLY =
  "I can only see your answer on this page, and I don't say whether an answer is right. If you write a line on how you got there, I'll look at that.";

// The words the instruction file forbids about the student's working.
const VERDICT_WORDS = /\b(correct|incorrect|right|wrong|mistake|error|perfect)\b/i;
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
  if (notes.length > 2) form(`There are ${notes.length} notes; at most 2 are allowed.`);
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

    const limit = WORD_LIMITS[line.tag];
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

    const verdict = VERDICT_WORDS.exec(line.text);
    if (verdict) review(`Possible verdict: "${verdict[0]}" in the ${line.tag} line.`);
    const praise = PRAISE_WORDS.exec(line.text);
    if (praise) review(`Possible praise: "${praise[0]}" in the ${line.tag} line.`);
    const mark = MARK_PATTERNS.exec(line.text);
    if (mark) review(`Possible mark or score: "${mark[0]}" in the ${line.tag} line.`);
  }

  return problems;
}
