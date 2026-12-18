/**
 * The noticing test, second half: does what is gathered from a student's
 * run of tries match the habits planted in them?
 *
 * Step six (docs/milestones.md) has the companion keep a list of what it
 * notices about a student. This script measures the gathering before any of
 * the interface exists. For each made-up student (students.json) it goes
 * through their tries in order and, after each, asks the model what the try
 * adds to the list, exactly as the product will (worker/src/app/noticing.ts,
 * companion/noticing.md). The list at the end is set against the habits
 * planted in the working, by which tries each line has as its evidence.
 *
 * First draw the pages (make_pages.py) and get the companion's replies to
 * them (looks.ts). Then:
 *
 *   npm run eval:noticing -- --model "openai:<id>" --runs 2
 *   npm run eval:noticing -- --model "openai:<id>" --pictures
 *
 * `--pictures` also sends the question and the working as it stood at the
 * end of each try. `--model` and `--reasoning` work as in run.ts; the key is
 * read from worker/.dev.vars. The result goes to evals/data/runs/, which
 * stays on this machine.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { type KnownObservation, type Noticed, noticingRequest, parseNoticed } from "worker/src/app/noticing";
import { loadConfig } from "worker/src/config";
import { stamp } from "../read/parts";
import { type LooksFile, looksPath } from "./looks";
import { buildNoticingReport } from "./report";
import { type Habit, picture, questionOf, readStudents, type Student, tryNumberOf } from "./students";

const here = dirname(fileURLToPath(import.meta.url));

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

export interface Step {
  tryId: string;
  /** The words the model was sent, without the pictures. */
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
  pictures: boolean;
  looksModel: string;
  startedAt: string;
  instructionsSha256: string;
  runs: StudentRun[];
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The questions a line has been seen in. A new try at a question is the same question. */
export function questionsSeen(student: Student, line: Gathered): Set<string> {
  return new Set(
    line.evidence.filter((entry) => entry.kind === "seen").map((entry) => questionOf(student, entry.tryId)),
  );
}

/** The list as the model is told of it: one piece of evidence per question, the latest. */
function known(student: Student, list: Gathered[]): KnownObservation[] {
  return list.map((line) => {
    const seen = new Map<string, string>();
    const gone = new Set<string>();
    for (const entry of line.evidence) {
      const question = questionOf(student, entry.tryId);
      if (entry.kind === "seen") seen.set(question, entry.what);
      else gone.add(question);
    }
    return { text: line.text, seen: [...seen.values()], gone: gone.size };
  });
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

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      reasoning: { type: "string" },
      runs: { type: "string", default: "1" },
      pictures: { type: "boolean", default: false },
      only: { type: "string" },
    },
  });
  const secretsFile = join(here, "../../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);

  const modelName = values.model ?? process.env.MODEL_READING ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  const runs = Number(values.runs);
  const system = await readFile(join(here, "../../companion/noticing.md"), "utf8");
  if (!existsSync(looksPath)) throw new Error("No replies yet. Run looks.ts first (see its header).");
  const looks = JSON.parse(await readFile(looksPath, "utf8")) as LooksFile;
  const students = (await readStudents()).filter((student) => !values.only || student.id === values.only);

  const startedAt = new Date();
  const runId = `${stamp(startedAt)}-noticing-${modelName.replace(/[^a-zA-Z0-9.]+/g, "-")}-${values.pictures ? "pictures" : "words"}`;
  console.log(
    `model: ${model.id} · reasoning: ${reasoning} · ${values.pictures ? "with pictures" : "words only"} · runs: ${runs}`,
  );

  const oneRun = async (student: Student, run: number): Promise<StudentRun> => {
    const list: Gathered[] = [];
    const steps: Step[] = [];
    for (const entry of student.tries) {
      const replies = looks.replies[entry.id];
      if (!replies) throw new Error(`looks.json has no replies for ${entry.id}. Run looks.ts again.`);
      const request = noticingRequest(
        system,
        known(student, list),
        {
          title: entry.title,
          parts: [],
          when: entry.day,
          tryNumber: tryNumberOf(student, entry.id),
          replies,
          ending: entry.ending,
        },
        values.pictures
          ? {
              question: await picture(`${entry.id}-question`),
              working: [await picture(`${entry.id}-look${entry.looks.length}`)],
            }
          : null,
      );
      const first = request.content[0];
      const step: Step = {
        tryId: entry.id,
        sent: first?.type === "text" ? first.text : "",
        answer: "",
        noticed: { again: [], fresh: [], unknown: [] },
        inputTokens: null,
        outputTokens: null,
        costUsd: null,
        ms: 0,
        error: null,
      };
      const started = performance.now();
      try {
        for await (const event of model.stream(request)) {
          if (event.type === "text") step.answer += event.text;
          else {
            step.inputTokens = event.usage.inputTokens;
            step.outputTokens = event.usage.outputTokens;
            if (price) {
              step.costUsd =
                (event.usage.inputTokens * price.inputUsdPerMTok +
                  event.usage.outputTokens * price.outputUsdPerMTok) /
                1e6;
            }
          }
        }
        step.noticed = parseNoticed(step.answer, list.length);
        for (const again of step.noticed.again) {
          list[again.index]?.evidence.push({ tryId: entry.id, kind: again.kind, what: again.what });
        }
        for (const fresh of step.noticed.fresh) {
          list.push({ text: fresh.text, evidence: [{ tryId: entry.id, kind: "seen", what: fresh.what }] });
        }
      } catch (error) {
        step.error = error instanceof Error ? error.message : String(error);
      }
      step.ms = Math.round(performance.now() - started);
      steps.push(step);
    }
    const scored = score(student, list);
    const shown = list.filter((line) => questionsSeen(student, line).size >= SHOWN_FROM).length;
    console.log(
      `  ${student.id} #${run}: ${list.length} lines, ${shown} shown · ` +
        scored.habits
          .map(
            (entry) =>
              `${entry.habit.id} ${entry.hits.length}/${entry.habit.seen.length}` +
              (entry.wrong.length > 0 ? ` (+${entry.wrong.length} wrong)` : "") +
              (entry.habit.gone.length > 0
                ? `, gone ${entry.goneHits.length}/${entry.habit.gone.length}`
                : "") +
              (entry.alsoIn.length > 0 ? `, also in ${entry.alsoIn.length} more` : ""),
          )
          .join(" · ") +
        ` · unplanted shown ${scored.unplanted.filter((entry) => entry.shown).length}`,
    );
    return { student: student.id, run, steps, list, ...scored };
  };

  const jobs: Promise<StudentRun>[] = [];
  for (const student of students) {
    for (let run = 1; run <= runs; run++) jobs.push(oneRun(student, run));
  }
  const file: NoticingRun = {
    id: runId,
    model: model.id,
    reasoning,
    pictures: values.pictures,
    looksModel: looks.model,
    startedAt: startedAt.toISOString(),
    instructionsSha256: await sha256(system),
    runs: await Promise.all(jobs),
  };

  const outDir = join(here, "../data/runs", runId);
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "results.json"), `${JSON.stringify(file, null, 2)}\n`);
  await writeFile(join(outDir, "report.html"), buildNoticingReport(file, await readStudents(), looks));

  const steps = file.runs.flatMap((entry) => entry.steps);
  const failed = steps.filter((step) => step.error).length;
  const unknown = steps.reduce((sum, step) => sum + step.noticed.unknown.length, 0);
  const cost = steps.reduce((sum, step) => sum + (step.costUsd ?? 0), 0);
  const tokens = steps.flatMap((step) => (step.inputTokens === null ? [] : [step.inputTokens]));
  const mean = (numbers: number[]) => Math.round(numbers.reduce((a, b) => a + b, 0) / (numbers.length || 1));
  console.log(
    `\n${steps.length - failed} of ${steps.length} calls finished · lines that could not be used: ${unknown}` +
      ` · mean input ${mean(tokens)} tokens` +
      (price ? ` · cost $${cost.toFixed(4)} ($${(cost / (steps.length || 1)).toFixed(4)} a try)` : ""),
  );
  console.log(`page: ${join(outDir, "report.html")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
