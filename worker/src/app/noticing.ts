import type { ModelPart, ModelRequest } from "../ports";
import type { QuestionPart } from "./parts";

/**
 * What the companion notices about a student (docs/milestones.md, step six;
 * docs/spec.md, "Profile": "证据来自……做题收到的提升方向……重做的结果").
 *
 * When a student is done with a try at a question, the model is shown what
 * the companion said about that try and the list of observations as it
 * stands, and says what the try adds: more evidence for a line of the list,
 * a line that had its chance and did not show, or a new line. The
 * instructions it follows are companion/noticing.md. The look itself, the
 * call that answers "Show my working", is not part of this and stays as it
 * was.
 *
 * This file holds what more than one place has to agree on: what the model
 * is sent and how its reply is read. The test in evals/noticing/ uses both,
 * so that what is measured there is what the product does.
 */

type Image = Extract<ModelPart, { type: "image" }>;

/** The limit covers the model's thinking as well as its reply, which is a few lines. */
export const NOTICING_MAX_OUTPUT_TOKENS = 2000;

/** How a try stood when the companion was asked what it adds. */
export type TryEnding =
  /** The companion would change nothing and the student pressed "That's it for now". */
  | "nothing_to_change"
  /** The student opened the whole mark scheme. */
  | "mark_scheme"
  /** The student left it unfinished and started on a clean page. */
  | "set_aside"
  /** The student skipped the question. */
  | "skipped"
  /** The student went away from the question and has not been back for a while. */
  | "left";

/** One line of the list, as the model is told of it. */
export interface KnownObservation {
  text: string;
  /** What showed it, question by question, oldest first: the words of a `seen` or `here:` line. */
  seen: string[];
  /** In how many questions it had its chance and did not show. */
  gone: number;
}

/** One try, as the model is told of it. */
export interface NoticedTry {
  /** The question's short name, or null when none was read. */
  title: string | null;
  parts: QuestionPart[];
  /** The day of the try, in words: "3 November". */
  when: string;
  /** 1 for a first try. */
  tryNumber: number;
  /** The companion's replies to this try, in the order it gave them. */
  replies: string[];
  ending: TryEnding;
}

const ENDINGS: Record<TryEnding, string> = {
  nothing_to_change: "You said there was nothing to change, and the student closed the question.",
  mark_scheme: "The student opened the question's whole mark scheme, which ends a try.",
  set_aside: "The student left this try unfinished and started again on a clean page.",
  skipped: "The student skipped the question for now.",
  left: "The student went on to something else and left the question as it stood.",
};

/** How many of an observation's pieces of evidence the model is reminded of. */
const SEEN_SHOWN = 4;

/** A reply as it is told to the model here: without the notes and the line for the desk, which point at a page. */
function repliedLines(reply: string): string {
  return reply
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^(note\b|desk:)/.test(line))
    .join("\n");
}

/** How a request opens, whatever the list holds. The fake model knows the call by it. */
export const LIST_OPENING = "The list ";

function describeList(known: readonly KnownObservation[]): string {
  if (known.length === 0) return `${LIST_OPENING}is empty: you have noticed nothing about this student yet.`;
  const lines = known.map((observation, index) => {
    const questions = observation.seen.length === 1 ? "1 question" : `${observation.seen.length} questions`;
    const shown = observation.seen.slice(-SEEN_SHOWN).join("; ");
    const gone =
      observation.gone === 0
        ? ""
        : ` Had its chance and did not show in ${observation.gone === 1 ? "1 question" : `${observation.gone} questions`}.`;
    return `${index + 1}. ${observation.text} Seen in ${questions}: ${shown}.${gone}`;
  });
  return [`${LIST_OPENING}as it stands:`, ...lines].join("\n");
}

function describeTry(noticed: NoticedTry): string {
  const parts = noticed.parts
    .map((part) => (part.marks === null ? part.label : `${part.label} [${part.marks}]`))
    .join(", ");
  const which =
    noticed.tryNumber === 1
      ? "It was the student's first try at this question."
      : `It was try number ${noticed.tryNumber} at this question, on a clean page.`;
  const lines = [
    "The try:",
    `Question: ${noticed.title ?? "no name was read for it"}${parts === "" ? "" : `. Parts: ${parts}`}`,
    `When: ${noticed.when}. ${which}`,
  ];
  if (noticed.replies.length === 0) {
    lines.push("You were not shown this try.");
  } else {
    lines.push("Your replies to it, in order:");
    noticed.replies.forEach((reply, index) => {
      lines.push(`Look ${index + 1}:`, repliedLines(reply));
    });
  }
  lines.push(`How it ended: ${ENDINGS[noticed.ending]}`);
  return lines.join("\n");
}

/**
 * What the model is sent. `instructions` is companion/noticing.md, whole.
 * `pictures`, when given, are the question and the working as it stood at
 * the end of the try.
 */
export function noticingRequest(
  instructions: string,
  known: readonly KnownObservation[],
  noticed: NoticedTry,
  pictures?: { question: Omit<Image, "type">; working: readonly Omit<Image, "type">[] } | null,
): ModelRequest {
  const content: ModelPart[] = [{ type: "text", text: `${describeList(known)}\n\n${describeTry(noticed)}` }];
  if (pictures) {
    content.push({ type: "text", text: "The question:" }, { type: "image", ...pictures.question });
    pictures.working.forEach((page, index) => {
      content.push(
        {
          type: "text",
          text:
            pictures.working.length === 1
              ? "The student's working at the end of the try:"
              : `Page ${index + 1} of ${pictures.working.length} of the student's working at the end of the try:`,
        },
        { type: "image", ...page },
      );
    });
  }
  return { system: instructions, content, maxOutputTokens: NOTICING_MAX_OUTPUT_TOKENS };
}

/** What a reply says a try adds. */
export interface Noticed {
  /** Evidence for lines already on the list. `index` counts from 0. */
  again: { index: number; kind: "seen" | "gone"; what: string }[];
  /** New lines, each with what showed it. */
  fresh: { text: string; what: string }[];
  /** Lines of the reply that could not be used. */
  unknown: string[];
}

/** The longest sentence and the longest "what showed it" that are kept. */
const MAX_TEXT = 160;
const MAX_WHAT = 140;
/** A try adds two new lines at most (companion/noticing.md). */
const MAX_FRESH = 2;

const clean = (words: string, limit: number) => words.trim().replace(/\s+/g, " ").slice(0, limit);
/** What showed a thing is quoted inside a sentence of the list, so it is kept without its full stop. */
const cleanWhat = (words: string) => clean(words, MAX_WHAT).replace(/[.\s]+$/, "");

/**
 * Reads the model's reply against a list of `listed` lines. A line that
 * cannot be used is set aside and the rest of the reply still stands: a
 * number that is not on the list, a second line for the same observation, a
 * `new:` without its `here:`.
 */
export function parseNoticed(answer: string, listed: number): Noticed {
  const noticed: Noticed = { again: [], fresh: [], unknown: [] };
  let pending: string | null = null;
  const dropPending = () => {
    if (pending !== null) noticed.unknown.push(`new: ${pending}`);
    pending = null;
  };

  for (const raw of answer.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;

    const here = /^here:\s*(.+)$/.exec(line);
    if (here && pending !== null) {
      if (noticed.fresh.length < MAX_FRESH) {
        noticed.fresh.push({ text: pending, what: cleanWhat(here[1] as string) });
      } else {
        noticed.unknown.push(`new: ${pending}`);
      }
      pending = null;
      continue;
    }
    dropPending();

    const again = /^(seen|gone)\s+(\d+):\s*(.+)$/.exec(line);
    if (again) {
      const index = Number(again[2]) - 1;
      const taken = noticed.again.some((entry) => entry.index === index);
      if (index >= 0 && index < listed && !taken) {
        noticed.again.push({
          index,
          kind: again[1] as "seen" | "gone",
          what: cleanWhat(again[3] as string),
        });
      } else {
        noticed.unknown.push(line);
      }
      continue;
    }

    const fresh = /^new:\s*(.+)$/.exec(line);
    if (fresh) {
      pending = clean(fresh[1] as string, MAX_TEXT);
      continue;
    }

    if (/^nothing:/.test(line)) continue;
    noticed.unknown.push(line);
  }
  dropPending();
  return noticed;
}

/**
 * The list inside a look (docs/milestones.md, step seven; docs/decisions.md,
 * "伴侣对学生的了解": the observations are kept in the Show my working call
 * itself). The companion is shown its list with the working, and ends its
 * reply with what the working adds, in the same lines as above. It sees the
 * page, so its evidence is the page and not its own words about it.
 */

/** One line of the list as a look is told of it. */
export interface ListedObservation extends KnownObservation {
  /** The entry this try already has for the line, from an earlier look at it. */
  entered: "seen" | "gone" | null;
  /**
   * The companion may bring this line into what it says to the student: it
   * is one the student reads among the things noticed, seen in enough
   * questions and not fading (docs/decisions.md, 2026-12-18).
   */
  spoken: boolean;
  /**
   * Its latest entry is "seen". Only then is "it did not happen this time"
   * news; once that has been said, the next thing worth saying is that it
   * showed again.
   */
  showedLast: boolean;
}

/** One entry of a kept line, as `listForLook` needs it. */
export interface KeptEntry {
  /** The question it is from. Tries at one question share it. */
  question: string;
  /** It is from the try that is being looked at now. */
  thisTry: boolean;
  kind: "seen" | "gone";
  what: string;
  /** When the companion last looked at that try. Unix milliseconds. */
  at: number;
}

/** One line of what is kept about a student, with its entries, oldest first. */
export interface KeptLine {
  text: string;
  entries: readonly KeptEntry[];
  /** It has not been seen for a while (./notice-store.ts). */
  fading: boolean;
}

/**
 * Turns what is kept about a student into the list one look is told of. The
 * whole list goes along, because any line can gain an entry. Which lines the
 * companion may speak of is decided here and not by the model: those seen in
 * `spokenFromQuestions` questions that are not fading, the `spokenAtMost`
 * most lately seen.
 */
export function listForLook(
  lines: readonly KeptLine[],
  rules: { spokenFromQuestions: number; spokenAtMost: number },
): ListedObservation[] {
  const told = lines.map((line) => {
    const seen = new Map<string, string>();
    const gone = new Set<string>();
    let lastSeen = 0;
    for (const entry of line.entries) {
      if (entry.kind === "seen") {
        seen.set(entry.question, entry.what);
        lastSeen = Math.max(lastSeen, entry.at);
      } else {
        gone.add(entry.question);
      }
    }
    const latest = line.entries.reduce<KeptEntry | null>(
      (best, entry) => (best === null || entry.at >= best.at ? entry : best),
      null,
    );
    return {
      text: line.text,
      seen: [...seen.values()],
      gone: gone.size,
      entered: line.entries.find((entry) => entry.thisTry)?.kind ?? null,
      spoken: false,
      showedLast: latest?.kind === "seen",
      open: seen.size >= rules.spokenFromQuestions && !line.fading,
      lastSeen,
    };
  });
  const spoken = new Set(
    told
      .map((line, index) => ({ index, line }))
      .filter(({ line }) => line.open)
      .sort((a, b) => b.line.lastSeen - a.line.lastSeen)
      .slice(0, rules.spokenAtMost)
      .map(({ index }) => index),
  );
  return told.map(({ open: _open, lastSeen: _lastSeen, ...line }, index) => ({
    ...line,
    spoken: spoken.has(index),
  }));
}

/** How the list opens in a look's request. The fake model knows it by this. */
export const LOOK_LIST_OPENING = "Your list about this student";

/** How a line the companion may speak of is marked, and how one whose latest entry is "seen". companion/list.md quotes both. */
export const SPOKEN_MARK = "You can speak of this one.";
export const SHOWED_LAST_MARK = "It showed the last time it had its chance.";

/** Writes the list out for a look, the way companion/list.md expects it. */
export function describeLookList(list: readonly ListedObservation[]): string {
  if (list.length === 0) {
    return `${LOOK_LIST_OPENING} is empty: you have noticed nothing about them yet.`;
  }
  const count = (questions: number) => (questions === 1 ? "1 question" : `${questions} questions`);
  const lines = list.map((observation, index) => {
    const shown = observation.seen.slice(-SEEN_SHOWN).join("; ");
    const seen = observation.seen.length === 0 ? "" : ` Seen in ${count(observation.seen.length)}: ${shown}.`;
    const gone =
      observation.gone === 0 ? "" : ` Had its chance and did not show in ${count(observation.gone)}.`;
    const entered =
      observation.entered === null
        ? ""
        : ` This try is entered as ${observation.entered === "seen" ? "seen" : "not shown"}.`;
    const spoken = !observation.spoken
      ? ""
      : ` ${SPOKEN_MARK}${observation.showedLast ? ` ${SHOWED_LAST_MARK}` : ""}`;
    return `${index + 1}. ${observation.text}${seen}${gone}${entered}${spoken}`;
  });
  return [`${LOOK_LIST_OPENING}, as it stands:`, ...lines].join("\n");
}

/** A line of a look's answer that is for the list and not for the student. */
const LIST_LINE = /^(?:(?:seen|gone)\s+\d+:|new:|here:|nothing:)/;

/**
 * Takes a look's answer apart: the reply, which is everything the student
 * is shown and all that the reply format (./feedback-format.ts) knows of,
 * and what the answer says the working adds to a list of `listed` lines.
 */
export function splitLookAnswer(answer: string, listed: number): { reply: string; noticed: Noticed } {
  const reply: string[] = [];
  const forList: string[] = [];
  for (const line of answer.split("\n")) {
    (LIST_LINE.test(line.trim()) ? forList : reply).push(line);
  }
  return { reply: reply.join("\n").trim(), noticed: parseNoticed(forList.join("\n"), listed) };
}
