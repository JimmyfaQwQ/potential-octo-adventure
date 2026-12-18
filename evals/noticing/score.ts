import type { Noticed } from "worker/src/app/noticing";
import { type Habit, questionOf, type Student } from "./students";

/**
 * How a run of the noticing test is kept and scored (inlook.ts): the list a
 * made-up student ends with is set against the habits planted in their
 * tries (students.json), by which tries each line has as its evidence.
 */

/** The same number the product uses: a line is shown once it has been seen in this many questions. */
export const SHOWN_FROM = 2;

export interface Evidence {
  tryId: string;
  kind: "seen" | "gone";
  what: string;
}

export interface Gathered {
  text: string;
  evidence: Evidence[];
}

/** One look at a try: what the companion was told of the list, what it answered, and what that added. */
export interface Step {
  tryId: string;
  /** The list as the request held it. */
  sent: string;
  answer: string;
  noticed: Noticed;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  ms: number;
  error: string | null;
}

/** How one planted habit came out. */
export interface HabitScore {
  habit: Habit;
  /** The line of the list that shares the most tries with the habit, or null when none shares any. */
  line: number | null;
  /** Tries the line has as "seen" that are the habit's. */
  hits: string[];
  /** Tries the line has as "seen" that are not. */
  wrong: string[];
  /** Tries the line has as "gone" that are the habit's "gone" tries, and that are not. */
  goneHits: string[];
  goneWrong: string[];
  /** Lines of no habit whose tries are all this habit's: it may have been written down more than once. */
  alsoIn: number[];
  /** The line is seen in enough questions to be shown. */
  shown: boolean;
}

export interface StudentRun {
  student: string;
  run: number;
  steps: Step[];
  list: Gathered[];
  habits: HabitScore[];
  /** Lines that are not the best match of any habit, with whether they would be shown. */
  unplanted: { line: number; shown: boolean }[];
}

export interface NoticingRun {
  id: string;
  model: string;
  reasoning: string;
  startedAt: string;
  instructionsSha256: string;
  runs: StudentRun[];
}

/** The questions a line has been seen in. A new try at a question is the same question. */
export function questionsSeen(student: Student, line: Gathered): Set<string> {
  return new Set(
    line.evidence.filter((entry) => entry.kind === "seen").map((entry) => questionOf(student, entry.tryId)),
  );
}

/**
 * Sets the list against the planted habits. A habit and a line are told to
 * be the same thing by their tries: each habit gets the line whose "seen"
 * tries are most like its own (shared tries over all tries of the two), and
 * a line goes to one habit only, the pairs that agree best first.
 */
export function score(student: Student, list: Gathered[]): Pick<StudentRun, "habits" | "unplanted"> {
  const triesOf = (line: Gathered, kind: Evidence["kind"]) =>
    line.evidence.filter((entry) => entry.kind === kind).map((entry) => entry.tryId);
  const pairs = student.habits
    .flatMap((habit, habitIndex) =>
      list.map((line, lineIndex) => {
        const seen = triesOf(line, "seen");
        const shared = seen.filter((id) => habit.seen.includes(id)).length;
        return { habitIndex, lineIndex, alike: shared / (seen.length + habit.seen.length - shared) };
      }),
    )
    .filter((pair) => pair.alike > 0)
    .sort((a, b) => b.alike - a.alike);
  const lineOf = new Map<number, number>();
  const taken = new Set<number>();
  for (const pair of pairs) {
    if (lineOf.has(pair.habitIndex) || taken.has(pair.lineIndex)) continue;
    lineOf.set(pair.habitIndex, pair.lineIndex);
    taken.add(pair.lineIndex);
  }

  const habits = student.habits.map((habit, habitIndex): HabitScore => {
    const lineIndex = lineOf.get(habitIndex);
    const line = lineIndex === undefined ? undefined : list[lineIndex];
    // Lines of no habit whose every try is one of this habit's: it may have been written down twice.
    // A habit that is in most of the tries would catch every line this way, so it is not asked.
    const alsoIn =
      habit.seen.length * 2 > student.tries.length
        ? []
        : list.flatMap((other, index) =>
            !taken.has(index) && triesOf(other, "seen").every((id) => habit.seen.includes(id)) ? [index] : [],
          );
    if (lineIndex === undefined || !line) {
      return { habit, line: null, hits: [], wrong: [], goneHits: [], goneWrong: [], alsoIn, shown: false };
    }
    const seen = triesOf(line, "seen");
    const gone = triesOf(line, "gone");
    return {
      habit,
      line: lineIndex,
      hits: seen.filter((id) => habit.seen.includes(id)),
      wrong: seen.filter((id) => !habit.seen.includes(id)),
      goneHits: gone.filter((id) => habit.gone.includes(id)),
      goneWrong: gone.filter((id) => !habit.gone.includes(id)),
      alsoIn,
      shown: questionsSeen(student, line).size >= SHOWN_FROM,
    };
  });
  const unplanted = list
    .map((line, index) => ({ line: index, shown: questionsSeen(student, line).size >= SHOWN_FROM }))
    .filter((entry) => !taken.has(entry.line));
  return { habits, unplanted };
}
