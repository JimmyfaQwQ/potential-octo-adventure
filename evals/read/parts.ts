/**
 * The parts test: can a model read which parts a question has and how many
 * marks each carries?
 *
 * Step three (docs/milestones.md) shows a question's parts under its
 * picture and files each marking point of a mark scheme under a part. This
 * script measures the reading before any of that interface exists: it sends
 * each question's picture to the model exactly as the product will
 * (worker/src/app/parts.ts, companion/parts.md), records the reply, the time
 * and the cost, compares the reply with what the paper prints (truth.json,
 * made by truth.py) and writes a page for a person to look through.
 *
 * Since step eleven the same reply names the topic of the syllabus each
 * part is on. Nothing printed says which topic is right, so the page shows
 * each part's topic beside the picture for a person to judge.
 *
 * First make the pictures with questions.py and the truth with truth.py
 * (see their headers). Then:
 *
 *   npm run eval:parts -- --set data/read/<short-name> --set data/read/<another>
 *   npm run eval:parts -- --set data/read/<short-name> --model "openai:<id>" --runs 2
 *
 * `--model` and `--reasoning` work as in run.ts. The key is read from
 * worker/.dev.vars. The result goes to evals/data/runs/, which stays on
 * this machine.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { parseParts, partsRequest, type QuestionPart } from "worker/src/app/parts";
import { loadConfig } from "worker/src/config";
import { buildPartsReport, type PartsResult, type PartsRun } from "./report";

const here = dirname(fileURLToPath(import.meta.url));
const evalsDir = join(here, "..");
/** How many questions are read side by side. */
const SIDE_BY_SIDE = 4;

export function stamp(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-` +
    `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
  );
}

/** Whether two lists of parts are the same: labels and marks, in order. */
export function sameParts(read: QuestionPart[], printed: QuestionPart[]): boolean {
  return (
    read.length === printed.length &&
    read.every((part, index) => part.label === printed[index]?.label && part.marks === printed[index]?.marks)
  );
}

interface Listed {
  number: string;
  file: string;
  width: number;
  height: number;
}

async function main() {
  const { values } = parseArgs({
    options: {
      set: { type: "string", multiple: true },
      model: { type: "string" },
      reasoning: { type: "string" },
      runs: { type: "string", default: "1" },
    },
  });
  const sets = values.set ?? [];
  if (sets.length === 0) throw new Error("Name at least one paper: --set data/read/<short-name>");

  const secretsFile = join(evalsDir, "../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);

  const modelName = values.model ?? process.env.MODEL_READING ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const { prices, syllabus } = loadConfig({});
  const price = prices[model.id];
  const runs = Number(values.runs);
  const instructions = await readFile(join(evalsDir, "../companion/parts.md"), "utf8");

  const id = `parts-${stamp(new Date())}-${model.id.replace(/[^a-zA-Z0-9.]+/g, "-")}`;
  const outDir = join(evalsDir, "data/runs", id);
  await mkdir(outDir, { recursive: true });
  console.log(`model: ${model.id} · reasoning: ${reasoning} · runs per question: ${runs}`);

  const results: PartsResult[] = [];
  for (const set of sets) {
    const dir = join(evalsDir, set);
    const { questions } = JSON.parse(await readFile(join(dir, "questions.json"), "utf8")) as {
      questions: Listed[];
    };
    const truthFile = join(dir, "truth.json");
    const truth = existsSync(truthFile)
      ? (JSON.parse(await readFile(truthFile, "utf8")) as { questions: Record<string, QuestionPart[]> })
          .questions
      : {};

    const waiting = questions.flatMap((question) =>
      Array.from({ length: runs }, (_, index) => ({ question, run: index + 1 })),
    );
    const readOne = async ({ question, run }: (typeof waiting)[number]) => {
      const result: PartsResult = {
        paper: basename(dir),
        imagesFrom: relative(outDir, dir),
        number: question.number,
        file: question.file,
        run,
        seconds: 0,
        inputTokens: null,
        outputTokens: null,
        costUsd: null,
        answer: "",
        read: null,
        printed: truth[question.number] ?? null,
      };
      const started = performance.now();
      try {
        const image = {
          mediaType: "image/jpeg" as const,
          data: new Uint8Array(await readFile(join(dir, question.file))),
        };
        for await (const event of model.stream(partsRequest(instructions, image, syllabus))) {
          if (event.type === "text") {
            result.answer += event.text;
          } else {
            result.inputTokens = event.usage.inputTokens;
            result.outputTokens = event.usage.outputTokens;
            if (price) {
              result.costUsd =
                (event.usage.inputTokens * price.inputUsdPerMTok +
                  event.usage.outputTokens * price.outputUsdPerMTok) /
                1_000_000;
            }
          }
        }
        result.read = parseParts(result.answer, syllabus);
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
      }
      result.seconds = (performance.now() - started) / 1000;
      const verdict =
        result.read === null
          ? `no usable reply (${result.error ?? "not JSON"})`
          : result.printed === null
            ? `${result.read.parts.length} parts, nothing to compare with`
            : sameParts(result.read.parts, result.printed)
              ? `${result.read.parts.length} parts, as printed`
              : `DIFFERS from the print`;
      console.log(
        `  ${result.paper} q${result.number} run ${run}: ${verdict}, ${result.seconds.toFixed(1)} s` +
          (result.costUsd === null ? "" : `, $${result.costUsd.toFixed(4)}`),
      );
      results.push(result);
    };
    for (let start = 0; start < waiting.length; start += SIDE_BY_SIDE) {
      await Promise.all(waiting.slice(start, start + SIDE_BY_SIDE).map(readOne));
      // Written after every few, so a later failure does not lose what is already paid for.
      const record: PartsRun = { id, model: model.id, reasoning, results, syllabus };
      await writeFile(join(outDir, "results.json"), `${JSON.stringify(record, null, 2)}\n`);
      await writeFile(join(outDir, "report.html"), buildPartsReport(record));
    }
  }

  const compared = results.filter((result) => result.printed !== null);
  const right = compared.filter(
    (result) => result.read && sameParts(result.read.parts, result.printed ?? []),
  );
  const parts = compared.flatMap((result) =>
    (result.printed ?? []).map((printed) =>
      Boolean(
        result.read?.parts.some((part) => part.label === printed.label && part.marks === printed.marks),
      ),
    ),
  );
  const cost = results.reduce((sum, result) => sum + (result.costUsd ?? 0), 0);
  console.log(
    `\n${right.length} of ${compared.length} questions read as printed · ` +
      `${parts.filter(Boolean).length} of ${parts.length} parts found with the right marks · $${cost.toFixed(3)}`,
  );
  console.log(`Open ${join(outDir, "report.html")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
