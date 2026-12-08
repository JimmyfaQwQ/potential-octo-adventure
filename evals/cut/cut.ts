/**
 * The cutting test: can a model split the pages of a paper into questions?
 *
 * Step two (docs/milestones.md) lets a student bring a whole paper, and the
 * rest of that step is built on where the model says each question starts
 * and ends. This script measures that before any of the interface exists:
 * it sends the pages of each paper to the model exactly as the product will
 * (worker/src/app/cut.ts, companion/cutting.md), records the reply, the time
 * and the cost, and writes a page on which a person judges every question.
 *
 * First turn each paper into ruled page images with pages.py (see its
 * header). Then:
 *
 *   npm run eval:cut -- --set data/cut/<short-name> --set data/cut/<another>
 *   npm run eval:cut -- --set data/cut/<short-name> --model "openai:<id>" --runs 2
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
import { cutRequest, parseCut } from "worker/src/app/cut";
import { loadConfig } from "worker/src/config";
import { buildCutReport, type CutRun, type PageInfo, type PaperResult } from "./report";

const here = dirname(fileURLToPath(import.meta.url));
const evalsDir = join(here, "..");

function stamp(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-` +
    `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
  );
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
  if (sets.length === 0) throw new Error("Name at least one paper: --set data/cut/<short-name>");

  const secretsFile = join(evalsDir, "../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);

  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  const runs = Number(values.runs);
  const instructions = await readFile(join(evalsDir, "../companion/cutting.md"), "utf8");

  const id = `cut-${stamp(new Date())}-${model.id.replace(/[^a-zA-Z0-9.]+/g, "-")}`;
  const outDir = join(evalsDir, "data/runs", id);
  await mkdir(outDir, { recursive: true });
  console.log(`model: ${model.id} · reasoning: ${reasoning} · runs per paper: ${runs}`);

  const papers: PaperResult[] = [];
  for (const set of sets) {
    const dir = join(evalsDir, set);
    const listFile = join(dir, "pages.json");
    if (!existsSync(listFile))
      throw new Error(`${set} has no pages.json. Run evals/cut/pages.py on the paper first.`);
    const { pages } = JSON.parse(await readFile(listFile, "utf8")) as { pages: PageInfo[] };
    const images = await Promise.all(
      pages.map(async (page) => ({
        mediaType: "image/jpeg" as const,
        data: new Uint8Array(await readFile(join(dir, page.ruled))),
      })),
    );

    for (let run = 1; run <= runs; run++) {
      const result: PaperResult = {
        name: basename(dir),
        imagesFrom: relative(outDir, dir),
        pages,
        run,
        seconds: 0,
        inputTokens: null,
        outputTokens: null,
        costUsd: null,
        answer: "",
        cut: null,
      };
      const started = performance.now();
      try {
        for await (const event of model.stream(cutRequest(instructions, images))) {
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
        result.cut = parseCut(result.answer, pages.length);
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
      }
      result.seconds = (performance.now() - started) / 1000;
      papers.push(result);
      console.log(
        `  ${result.name} run ${run}: ${pages.length} pages, ` +
          (result.cut
            ? `${result.cut.questions.length} questions`
            : `no usable reply (${result.error ?? "not JSON"})`) +
          `, ${result.seconds.toFixed(1)} s` +
          (result.costUsd === null ? "" : `, $${result.costUsd.toFixed(3)}`),
      );
      // Written after every paper, so a later failure does not lose what is already paid for.
      const record: CutRun = { id, model: model.id, reasoning, papers };
      await writeFile(join(outDir, "results.json"), `${JSON.stringify(record, null, 2)}\n`);
      await writeFile(join(outDir, "report.html"), buildCutReport(record));
    }
  }
  console.log(`\nOpen ${join(outDir, "report.html")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
