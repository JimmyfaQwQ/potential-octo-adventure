/**
 * The noticing test, kept inside the look: does the companion, shown its
 * list with a student's working, keep the list as well as a second call
 * that reads its replies did?
 *
 * Step seven (docs/milestones.md) has the companion keep what it notices in
 * the Show my working call itself. This script measures that before the
 * product changes. For each made-up student (students.json) it goes through
 * their tries in order, look by look, sending each look exactly as the
 * website will (worker/src/app/look.ts with the list, companion/
 * instructions.md, "Your list"), and carries the list from one look to the
 * next the way the backend will: one entry for a line in a try, and a try
 * that showed a thing stays a try that showed it.
 *
 * It answers two questions. The list at the end is set against the planted
 * habits, with the same scoring as gather.ts, so the numbers stand beside
 * the ones the second call had. And each reply to the student is set beside
 * the reply the same page got without a list (looks.json): its shape and how
 * many things it points at.
 *
 * First draw the pages (make_pages.py) and have looks.json (looks.ts). Then:
 *
 *   npm run eval:inlook -- --model "openai:<id>" --runs 2
 *
 * `--model` and `--reasoning` work as in run.ts; the key is read from
 * worker/.dev.vars. The result goes to evals/data/runs/, which stays on
 * this machine.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { checkFeedback, parseFeedback, shapeOf } from "worker/src/app/feedback-format";
import { lookRequest, readEarlierReply, readLookBefore } from "worker/src/app/look";
import { type ListedObservation, listForLook, splitLookAnswer } from "worker/src/app/noticing";
import { loadConfig } from "worker/src/config";
import { stamp } from "../read/parts";
import {
  type Evidence,
  type Gathered,
  type NoticingRun,
  questionsSeen,
  SHOWN_FROM,
  type Step,
  type StudentRun,
  score,
} from "./gather";
import { type LooksFile, looksPath } from "./looks";
import { buildNoticingReport } from "./report";
import { picture, questionOf, readStudents, type Student } from "./students";

const here = dirname(fileURLToPath(import.meta.url));

/** One look, with what the student was shown and how that compares with the same page without a list. */
interface LookStep extends Step {
  look: number;
  /** The answer without its lines for the list. */
  reply: string;
  shape: string | null;
  tries: number;
  /** Format problems of the reply, as the checker of run.ts words them. */
  problems: string[];
  /** The same page's reply in looks.json: its shape and how many things it points at. */
  without: { shape: string | null; tries: number } | null;
  /** Milliseconds until the first words arrived. */
  firstMs: number | null;
}

const triesIn = (reply: string) => parseFeedback(reply).lines.filter((line) => line.tag === "try").length;

/** The list as a look in try `tryId` is told of it. */
function listed(student: Student, list: Gathered[], tryId: string): ListedObservation[] {
  const order = new Map(student.tries.map((entry, index) => [entry.id, index]));
  return listForLook(
    list.map((line) => ({
      text: line.text,
      fading: false,
      entries: line.evidence.map((entry) => ({
        question: questionOf(student, entry.tryId),
        thisTry: entry.tryId === tryId,
        kind: entry.kind,
        what: entry.what,
        at: order.get(entry.tryId) ?? 0,
      })),
    })),
    { spokenFromQuestions: SHOWN_FROM, spokenAtMost: SPOKEN_AT_MOST },
  );
}

/** Keeps one entry for a line in a try: the first, except that "seen" replaces "not shown". */
function enter(line: Gathered | undefined, entry: Evidence) {
  if (!line) return;
  const held = line.evidence.find((other) => other.tryId === entry.tryId);
  if (!held) line.evidence.push(entry);
  else if (held.kind === "gone" && entry.kind === "seen") Object.assign(held, entry);
}

/** The companion speaks of three lines at most (docs/decisions.md, 2026-12-18). */
const SPOKEN_AT_MOST = 3;

/** A try adds two new lines at most, however many looks it has. */
const MAX_NEW_A_TRY = 2;

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      reasoning: { type: "string" },
      runs: { type: "string", default: "1" },
      only: { type: "string" },
    },
  });
  const secretsFile = join(here, "../../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);

  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  const runs = Number(values.runs);
  const system = await readFile(join(here, "../../companion/instructions.md"), "utf8");
  const listSystem = await readFile(join(here, "../../companion/list.md"), "utf8");
  if (!existsSync(looksPath)) throw new Error("No replies yet. Run looks.ts first (see its header).");
  const looks = JSON.parse(await readFile(looksPath, "utf8")) as LooksFile;
  const students = (await readStudents()).filter((student) => !values.only || student.id === values.only);

  const startedAt = new Date();
  const runId = `${stamp(startedAt)}-inlook-${modelName.replace(/[^a-zA-Z0-9.]+/g, "-")}`;
  console.log(`model: ${model.id} · reasoning: ${reasoning} · runs: ${runs}`);

  const oneRun = async (
    student: Student,
    run: number,
  ): Promise<StudentRun & { replies: Record<string, string[]> }> => {
    const list: Gathered[] = [];
    const steps: LookStep[] = [];
    const replies: Record<string, string[]> = {};
    for (const entry of student.tries) {
      const question = await picture(`${entry.id}-question`);
      const earlierTry = entry.again ? student.tries.find((other) => other.id === entry.again) : undefined;
      const earlier = earlierTry
        ? {
            when: `on ${earlierTry.day}`,
            pages: [await picture(`${earlierTry.id}-plain`)],
            reply: readEarlierReply(replies[earlierTry.id]?.at(-1)),
          }
        : null;
      const said: string[] = [];
      let added = 0;
      for (const [index, look] of entry.looks.entries()) {
        const before =
          index === 0
            ? null
            : readLookBefore({ answer: said[index - 1], changed: look.changed ?? [], removed: false });
        const told = listed(student, list, entry.id);
        const request = lookRequest(
          system,
          question,
          await picture(`${entry.id}-look${index + 1}`),
          before,
          null,
          null,
          earlier,
          null,
          { instructions: listSystem, lines: told },
        );
        const last = request.content.at(-1);
        const old = looks.replies[entry.id]?.[index];
        const step: LookStep = {
          tryId: entry.id,
          look: index + 1,
          sent: last?.type === "text" ? last.text : "",
          answer: "",
          reply: "",
          shape: null,
          tries: 0,
          problems: [],
          without: old === undefined ? null : { shape: shapeOf(parseFeedback(old)), tries: triesIn(old) },
          noticed: { again: [], fresh: [], unknown: [] },
          inputTokens: null,
          outputTokens: null,
          costUsd: null,
          ms: 0,
          firstMs: null,
          error: null,
        };
        const started = performance.now();
        try {
          for await (const event of model.stream(request)) {
            if (event.type === "text") {
              step.firstMs ??= Math.round(performance.now() - started);
              step.answer += event.text;
            } else {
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
          const split = splitLookAnswer(step.answer, told.length);
          step.reply = split.reply;
          step.noticed = split.noticed;
          const parsed = parseFeedback(split.reply);
          step.shape = shapeOf(parsed);
          step.tries = parsed.lines.filter((line) => line.tag === "try").length;
          step.problems = checkFeedback(
            split.reply,
            look.lines.length,
            earlier !== null,
            told.some((line) => line.spoken),
          ).map((problem) => problem.message);
          for (const again of split.noticed.again) {
            enter(list[again.index], { tryId: entry.id, kind: again.kind, what: again.what });
          }
          for (const fresh of split.noticed.fresh) {
            if (added >= MAX_NEW_A_TRY) break;
            added += 1;
            list.push({ text: fresh.text, evidence: [{ tryId: entry.id, kind: "seen", what: fresh.what }] });
          }
        } catch (error) {
          step.error = error instanceof Error ? error.message : String(error);
        }
        step.ms = Math.round(performance.now() - started);
        said.push(step.reply);
        steps.push(step);
      }
      replies[entry.id] = said;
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
                ? `, gone ${entry.goneHits.length}/${entry.habit.gone.length}` +
                  (entry.goneWrong.length > 0 ? ` (+${entry.goneWrong.length} wrong)` : "")
                : "") +
              (entry.alsoIn.length > 0 ? `, also in ${entry.alsoIn.length} more` : ""),
          )
          .join(" · ") +
        ` · unplanted shown ${scored.unplanted.filter((entry) => entry.shown).length}`,
    );
    return { student: student.id, run, steps, list, ...scored, replies };
  };

  const jobs: ReturnType<typeof oneRun>[] = [];
  for (const student of students) {
    for (let run = 1; run <= runs; run++) jobs.push(oneRun(student, run));
  }
  const done = await Promise.all(jobs);
  const file: NoticingRun = {
    id: runId,
    model: model.id,
    reasoning,
    pictures: true,
    looksModel: model.id,
    startedAt: startedAt.toISOString(),
    instructionsSha256: Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${system}\n${listSystem}`)),
      ),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join(""),
    runs: done,
  };

  const outDir = join(here, "../data/runs", runId);
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "results.json"), `${JSON.stringify(file, null, 2)}\n`);
  // The page shows each try with the replies of the first run of its student.
  const shownReplies: LooksFile = { model: model.id, reasoning, replies: {}, costUsd: 0 };
  for (const entry of done) if (entry.run === 1) Object.assign(shownReplies.replies, entry.replies);
  await writeFile(join(outDir, "report.html"), buildNoticingReport(file, await readStudents(), shownReplies));

  const steps = done.flatMap((entry) => entry.steps as LookStep[]);
  const failed = steps.filter((step) => step.error).length;
  const unknown = steps.reduce((sum, step) => sum + step.noticed.unknown.length, 0);
  const cost = steps.reduce((sum, step) => sum + (step.costUsd ?? 0), 0);
  const mean = (numbers: number[]) => Math.round(numbers.reduce((a, b) => a + b, 0) / (numbers.length || 1));
  const median = (numbers: number[]) =>
    [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0;
  const compared = steps.filter((step) => step.without && !step.error);
  const sameShape = compared.filter((step) => step.shape === step.without?.shape);
  const sameCount = sameShape.filter((step) => step.tries === step.without?.tries);
  console.log(
    `\n${steps.length - failed} of ${steps.length} looks finished · lines for the list that could not be used: ${unknown}` +
      ` · replies with a format problem: ${steps.filter((step) => step.problems.length > 0).length}` +
      ` · mean input ${mean(steps.flatMap((step) => (step.inputTokens === null ? [] : [step.inputTokens])))} tokens` +
      ` · mean output ${mean(steps.flatMap((step) => (step.outputTokens === null ? [] : [step.outputTokens])))} tokens` +
      ` · first words after ${median(steps.flatMap((step) => (step.firstMs === null ? [] : [step.firstMs])))} ms (median)` +
      (price ? ` · cost $${cost.toFixed(4)} ($${(cost / (steps.length || 1)).toFixed(4)} a look)` : ""),
  );
  console.log(
    `against the same pages without a list: same shape in ${sameShape.length} of ${compared.length} looks, ` +
      `same shape and as many things to look at in ${sameCount.length}`,
  );
  for (const step of compared) {
    if (step.shape === step.without?.shape && step.tries === step.without?.tries) continue;
    console.log(
      `  ${step.tryId} look ${step.look}: ${step.without?.shape}/${step.without?.tries} without, ${step.shape}/${step.tries} with`,
    );
  }
  console.log(`page: ${join(outDir, "report.html")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
