/**
 * What the companion notices about a student (docs/spec.md, "Profile";
 * docs/milestones.md, steps six and seven).
 *
 * The companion keeps a list about a student who asked it to remember how
 * they work: one line for each thing noticed, with the tries that showed it.
 * The list is kept inside the look, the call that answers "Show my working"
 * (docs/decisions.md, "伴侣对学生的了解", 2026-12-18). The request ends with
 * the list, and the companion ends its answer with what the working adds:
 * more evidence for a line, a line that had its chance and did not show, or
 * a new line. It sees the page, so its evidence is the page itself. A second
 * call that read the companion's replies once a try was over did this in
 * step six; it could only know what the replies happened to say, and it
 * judged "is this the same thing?" a second time, apart from the companion.
 *
 * This file holds what more than one place has to agree on: how the list is
 * written into a request, and how the lines for it are read out of an
 * answer. The tests in evals/noticing/ use both, so that what is measured
 * there is what the product does. The instructions the companion follows
 * are companion/list.md.
 */

/** One line of the list as a look is told of it. */
export interface ListedObservation {
  text: string;
  /** What showed it, question by question, oldest first: the words of a `seen` or `here:` line. */
  seen: string[];
  /** In how many questions it had its chance and did not show. */
  gone: number;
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
  /** When the companion looked at that try. Unix milliseconds. */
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

/** How many of a line's pieces of evidence the model is reminded of. */
const SEEN_SHOWN = 4;

/** How the list opens in a look's request. The fake model knows it by this. */
export const LOOK_LIST_OPENING = "Your list about this student";

/**
 * How a line the companion may speak of is marked, and how one whose latest
 * entry is "seen". companion/list.md quotes both.
 */
export const SPOKEN_MARK = "You can speak of this one.";
export const SHOWED_LAST_MARK = "It showed the last time it had its chance.";

/** How a line that this try already has an entry for is marked. companion/list.md quotes these too. */
export const ENTERED_MARK = {
  seen: "This try is entered as seen.",
  gone: "This try is entered as not shown.",
};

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
    const entered = observation.entered === null ? "" : ` ${ENTERED_MARK[observation.entered]}`;
    const spoken = !observation.spoken
      ? ""
      : ` ${SPOKEN_MARK}${observation.showedLast ? ` ${SHOWED_LAST_MARK}` : ""}`;
    return `${index + 1}. ${observation.text}${seen}${gone}${entered}${spoken}`;
  });
  return [`${LOOK_LIST_OPENING}, as it stands:`, ...lines].join("\n");
}

/** What an answer says the working adds to the list. */
export interface Noticed {
  /** Evidence for lines already on the list. `index` counts from 0. */
  again: { index: number; kind: "seen" | "gone"; what: string }[];
  /** New lines, each with what showed it. */
  fresh: { text: string; what: string }[];
  /**
   * Whether the working carries a calculation through to a number, and
   * whether that number is right (docs/decisions.md, 2026-12-20): null when
   * the answer does not say, which is how a page with no worked-out number
   * is told.
   */
  number: "right" | "wrong" | null;
  /** Lines for the list that could not be used. */
  unknown: string[];
}

/** The longest sentence and the longest "what showed it" that are kept. */
const MAX_TEXT = 160;
const MAX_WHAT = 140;
/** An answer adds two new lines at most (companion/list.md). */
export const MAX_FRESH = 2;

const clean = (words: string, limit: number) => words.trim().replace(/\s+/g, " ").slice(0, limit);
/** What showed a thing is quoted inside a sentence of the list, so it is kept without its full stop. */
const cleanWhat = (words: string) => clean(words, MAX_WHAT).replace(/[.\s]+$/, "");

/**
 * Reads lines for the list against a list of `listed` lines. A line that
 * cannot be used is set aside and the rest still stands: a number that is
 * not on the list, a second line for the same observation, a `new:` without
 * its `here:`.
 */
export function parseNoticed(answer: string, listed: number): Noticed {
  const noticed: Noticed = { again: [], fresh: [], number: null, unknown: [] };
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

    const number = /^number:\s*(right|wrong)\b/.exec(line);
    if (number) {
      // One wrong number on the page makes the page's numbers wrong.
      if (noticed.number !== "wrong") noticed.number = number[1] as "right" | "wrong";
      continue;
    }

    if (/^(nothing|number):/.test(line)) continue;
    noticed.unknown.push(line);
  }
  dropPending();
  return noticed;
}

/** A line of a look's answer that is for the list and not for the student. */
const LIST_LINE = /^(?:(?:seen|gone)\s+\d+:|new:|here:|nothing:|number:)/;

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

/** How the tags of the lines for the list open. A line that starts like one of these is held back until it is clear which it is. */
const LIST_OPENINGS = ["seen ", "gone ", "new:", "here:", "nothing:", "number:"];

/** Whether the start of a line is a line for the list, is not one, or could still become one. */
function listLineSoFar(start: string): "is" | "is not" | "open" {
  const text = start.trimStart();
  if (LIST_LINE.test(text)) return "is";
  for (const opening of LIST_OPENINGS) {
    if (opening.startsWith(text)) return "open";
    // "seen " and "gone " are followed by the line's number and a colon.
    if (opening.endsWith(" ") && text.startsWith(opening) && /^\s*\d*$/.test(text.slice(opening.length))) {
      return "open";
    }
  }
  return "is not";
}

/**
 * Passes on a look's answer as it arrives, without the lines for the list:
 * the page shows the student the reply, and the list has a page of its own.
 * The start of each line is held back for the few characters it takes to
 * tell which kind of line it is, so nothing meant for the list is shown and
 * taken away again.
 */
export function listLineFilter() {
  let state: "start" | "pass" | "drop" = "start";
  let held = "";
  return {
    /** Takes the next piece of the answer and returns what of it, and of what was held, the student is shown. */
    push(piece: string): string {
      let out = "";
      for (const character of piece) {
        if (state === "pass") {
          out += character;
        } else if (state === "start") {
          held += character;
          const so = character === "\n" ? "is not" : listLineSoFar(held);
          if (so === "is") {
            state = "drop";
            held = "";
          } else if (so === "is not") {
            out += held;
            held = "";
            state = "pass";
          }
        }
        if (character === "\n") state = "start";
      }
      return out;
    },
    /** What is left when the answer has ended: the start of a line that never became one for the list. */
    end(): string {
      const left = state === "start" && listLineSoFar(held) === "is not" ? held : "";
      held = "";
      return left;
    },
  };
}
