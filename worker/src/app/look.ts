import type { ModelPart, ModelRequest } from "../ports";
import { parseFeedback, sentencesOf, shapeOf } from "./feedback-format";
import { describeLookList, type ListedObservation } from "./noticing";
import type { QuestionPart } from "./parts";
import type { SchemePart } from "./scheme";

/**
 * One look: the companion is shown a question and the student's working,
 * which is one page written on screen (docs/decisions.md, "给伴侣看一页") or
 * photos of pages written on paper (docs/milestones.md, step four).
 *
 * This file holds the two things about a look that more than one place has
 * to agree on: what the model is sent, which the eval scripts must send in
 * exactly the same way, and the lines the backend streams to the page.
 */

type Image = Extract<ModelPart, { type: "image" }>;

/**
 * The limit covers the model's thinking as well as its answer: a reply of 60
 * tokens has been seen to use over 500 with thinking set to low.
 */
export const LOOK_MAX_OUTPUT_TOKENS = 2000;

/**
 * What a second look carries besides the two images: what the companion said
 * the last time it saw this page, and what the student changed since. Each
 * look is otherwise on its own, and without this the companion would repeat
 * a direction the student had already followed.
 */
export interface LookBefore {
  /** The companion's last answer, in the format of app/feedback-format.ts. */
  answer: string;
  /** The numbers printed beside the lines that are new or were rewritten, in the image sent now. */
  changed: number[];
  /** A line the companion saw then is gone or reads differently now. */
  removed: boolean;
}

/**
 * The same for photographed working. Photos have no lines the page can
 * compare, so the companion is told what it said and that the working has
 * been photographed again; what changed it reads off the photos.
 */
export interface LookBeforePhotos {
  answer: string;
  photographedAgain: true;
}

/** The words before a page of working. The fake model knows photographed working by them. */
export const PHOTOGRAPHED = "photographed on paper";

/**
 * The try before this one, for a question the student is trying again
 * (migrations/0013_tries.sql; docs/spec.md, "我的题": "重做的反馈拿两次做一次对比").
 * The companion is shown what stood on it, so that it can say one true
 * thing about how the two tries differ. Its own last reply alone was
 * measured too: it has nothing to go by for a try it never looked at
 * (PROGRESS.md, X1).
 */
export interface LookEarlier {
  /** When that try was, in words that follow a comma: "on Tuesday" (./tries-store.ts, `dayPhrase`). */
  when: string;
  /**
   * Its working: the page written on screen, drawn without line numbers, or
   * its photos as they were brought, without rulers. Nothing in a reply
   * points at a place on it.
   */
  pages: readonly Omit<Image, "type">[];
  /** What the companion last said about it, or null when it was never shown it. */
  reply: string | null;
}

/**
 * What the companion has noticed about the student that this question was
 * part of (migrations/0014_noticing.sql; board: PracticeRedoFeedback, "Units
 * used to go wrong for you. Not lately."). It goes along on a new try at the
 * question, so that the companion can say how the try bears on it.
 */
export interface LookKnown {
  /** The observation, as the student reads it on "What I know about you". */
  text: string;
  /** What showed it in an earlier try at this question. */
  here: string;
}

/**
 * The companion's list about a student who asked it to remember how they
 * work (./noticing.ts; docs/milestones.md, step seven). `instructions` is
 * companion/list.md, whole: how to keep the list. It follows the instruction
 * file only in a request that carries a list, so a student who did not ask
 * to be remembered gets the companion exactly as it is without one.
 */
export interface LookList {
  instructions: string;
  lines: readonly ListedObservation[];
}

/** How the part of a request about what is known of the student opens. The fake model knows it by this. */
export const KNOWN_OPENING = "What you have noticed about this student";

/** How the part of a request about an earlier try opens. The fake model knows a new try by it. */
export const EARLIER_OPENING = "The student has tried this question before, ";

/**
 * Reads what the page sent as the companion's last reply to the earlier
 * try, or returns null when it is not usable. Like `before`, it comes from
 * the student's own browser, and has to be a reply the companion is allowed
 * to give before it is handed back to the model.
 */
export function readEarlierReply(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_ANSWER_LENGTH) return null;
  const parsed = parseFeedback(value);
  const shape = shapeOf(parsed);
  if (parsed.unknown.length > 0 || (shape !== "direction" && shape !== "complete")) return null;
  return value.trim();
}

const MAX_ANSWER_LENGTH = 1500;
const MAX_CHANGED_LINES = 200;

/**
 * Reads what the page sent as `before`, or returns null when it is not
 * usable. The page keeps the last answer in the student's own browser, so it
 * is checked here like anything else a browser sends: it has to be an answer
 * the companion is allowed to give, in its format, or it does not reach the
 * model. A look without it is simply a first look.
 */
export function readLookBefore(value: unknown): LookBefore | null {
  if (typeof value !== "object" || value === null) return null;
  const { answer, changed, removed } = value as Record<string, unknown>;
  if (typeof answer !== "string" || answer.length > MAX_ANSWER_LENGTH) return null;
  const parsed = parseFeedback(answer);
  if (parsed.unknown.length > 0 || shapeOf(parsed) === null) return null;
  if (!Array.isArray(changed) || changed.length > MAX_CHANGED_LINES) return null;
  if (!changed.every((line) => Number.isInteger(line) && line >= 1 && line <= 1000)) return null;
  return { answer: answer.trim(), changed: changed as number[], removed: removed === true };
}

/** Says in a sentence which lines changed, the way the instruction file expects to be told. */
function describeChanges({ changed, removed }: LookBefore): string {
  if (changed.length === 0) {
    return removed
      ? "Since then some writing was removed, and no line is new or changed."
      : "Since then nothing on the page has changed.";
  }
  const numbers =
    changed.length === 1
      ? `the line numbered ${changed[0]} is`
      : `the lines numbered ${changed.slice(0, -1).join(", ")} and ${changed.at(-1)} are`;
  return `Since then ${numbers} new or changed.`;
}

/**
 * The question's parts, once they have been read off it (./read-question.ts),
 * and the part the student is on (docs/decisions.md: the companion reads the
 * whole page and is told which part is the current one).
 */
export interface LookParts {
  parts: QuestionPart[];
  /** Null when the page did not say. */
  current: string | null;
}

/** Says the parts and the current one in words, the way the instruction file expects to be told. */
function describeParts({ parts, current }: LookParts): string {
  const listed = parts
    .map((part) => (part.marks === null ? part.label : `${part.label} [${part.marks}]`))
    .join(", ");
  return (
    `The question's parts, with their marks: ${listed}.` +
    (current ? ` The student is working on part ${current} now.` : "")
  );
}

/** The line that opens the mark scheme in a request. The instruction file names it. */
export const SCHEME_OPENING = "The student's mark scheme for this question, part by part:";

/**
 * Writes out the marking points of the question's mark scheme
 * (./read-scheme.ts), the way the instruction file expects to be told: a
 * line for each part with its marks, then its points, one to a line.
 */
function describeScheme(scheme: readonly SchemePart[]): string {
  const lines = [SCHEME_OPENING];
  for (const part of scheme) {
    const marks = part.marks === null ? "" : `[${part.marks}]`;
    const head = [part.label, marks].filter((piece) => piece !== "").join(" ");
    if (head !== "") lines.push(head);
    for (const point of part.points) lines.push(`- ${point}`);
  }
  return lines.join("\n");
}

/**
 * What the model is sent for one look. `instructions` is
 * companion/instructions.md, whole. `working` is the page written on screen,
 * or the photos of the working with their rulers, in order. `before` is
 * there on a second look;
 * `parts` when the question's parts have been read and it has any; `scheme`
 * when the student has brought the question's mark scheme and its marking
 * points have been read (docs/spec.md, "反馈": "学生附了评分标准时，伴侣对照它来看
 * 思路是否完整"); `earlier` when this is a new try and the try before it has
 * something to show; `known` when the companion has noticed something about
 * the student that an earlier try at this question showed; `list` when the
 * student asked the companion to remember how they work: its whole list, so
 * that it can say what this working adds (./noticing.ts).
 */
export function lookRequest(
  instructions: string,
  question: Omit<Image, "type">,
  working: Omit<Image, "type"> | { photos: readonly Omit<Image, "type">[] },
  before?: LookBefore | LookBeforePhotos | null,
  parts?: LookParts | null,
  scheme?: readonly SchemePart[] | null,
  earlier?: LookEarlier | null,
  known?: readonly LookKnown[] | null,
  list?: LookList | null,
): ModelRequest {
  const content: ModelPart[] = [
    { type: "text", text: "The question:" },
    { type: "image", ...question },
  ];
  if ("photos" in working) {
    const total = working.photos.length;
    working.photos.forEach((photo, index) => {
      content.push({
        type: "text",
        text: `Page ${index + 1} of ${total} of the student's working, ${PHOTOGRAPHED}:`,
      });
      content.push({ type: "image", ...photo });
    });
  } else {
    content.push({ type: "text", text: "One page of the student's working:" });
    content.push({ type: "image", ...working });
  }
  if (parts && parts.parts.length > 0) content.push({ type: "text", text: describeParts(parts) });
  if (scheme?.some((part) => part.points.length > 0)) {
    content.push({ type: "text", text: describeScheme(scheme) });
  }
  if (before && "photographedAgain" in before) {
    content.push({
      type: "text",
      text: [
        "This is another look at working you have replied to before.",
        "Your last reply was:",
        before.answer,
        "Since then the student has photographed the working again.",
      ].join("\n"),
    });
  } else if (before) {
    content.push({
      type: "text",
      text: [
        "This is another look at a page you have replied to before.",
        "Your last reply was:",
        before.answer,
        describeChanges(before),
      ].join("\n"),
    });
  }
  if (earlier && earlier.pages.length > 0) {
    const opening = `${EARLIER_OPENING}${earlier.when}. That try is put away; the working above is a new try on a clean page.`;
    const total = earlier.pages.length;
    earlier.pages.forEach((page, index) => {
      const which =
        total === 1 ? "The page of the earlier try:" : `Page ${index + 1} of ${total} of the earlier try:`;
      content.push({ type: "text", text: index === 0 ? `${opening}\n${which}` : which });
      content.push({ type: "image", ...page });
    });
    content.push({
      type: "text",
      text: earlier.reply
        ? `Your last reply to the earlier try was:\n${sentencesOf(earlier.reply)}`
        : "You were not shown the earlier try.",
    });
  }
  if (known && known.length > 0) {
    content.push({
      type: "text",
      text: [
        `${KNOWN_OPENING}, in this question among others. The student can read these lines:`,
        ...known.map((line) => `- ${line.text} In an earlier try at this question: ${line.here}.`),
      ].join("\n"),
    });
  }
  // The list comes last and is there, empty or not, for every student who
  // asked the companion to remember: an empty list is where it starts.
  if (list) content.push({ type: "text", text: describeLookList(list.lines) });
  const system = list ? `${instructions.trimEnd()}\n\n${list.instructions}` : instructions;
  return { system, content, maxOutputTokens: LOOK_MAX_OUTPUT_TOKENS };
}

/**
 * What `POST /api/questions/:id/look` streams back: one of these per line,
 * as JSON. The page shows the companion's words as they arrive, so the
 * answer cannot wait to be sent whole.
 */
export type LookEvent =
  /** The next piece of the companion's answer, in the format of app/feedback-format.ts. */
  | { type: "text"; text: string }
  /**
   * The answer is complete. `near` is true on the one look of the day after
   * which the site gives its heads-up (board: CeilingNear); `reached` is
   * true when this was the day's last look.
   */
  | { type: "done"; near: boolean; reached: boolean }
  /** The companion could not finish. This look does not count (docs/spec.md, "出错时"). */
  | { type: "failed" };
