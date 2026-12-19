/**
 * Step zero: send every page of a test set to a model and record what it
 * says, how long it takes and what it costs. Then write the comparison page.
 *
 *   npm run eval                          the samples, with MODEL from worker/.dev.vars
 *   npm run eval -- --model fake          no network, no key
 *   npm run eval -- --set data --runs 3   the real test set, three runs per page
 *
 * Results go to evals/data/runs/, which is never committed.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { checkFeedback, parseFeedback, shapeOf } from "worker/src/app/feedback-format";
import { lookRequest, readLookBefore } from "worker/src/app/look";
import { splitLookAnswer } from "worker/src/app/noticing";
import { loadConfig } from "worker/src/config";
import { type ManifestItem, mediaTypeOf, photosOf, readManifest, ruledOf } from "./manifest";
import { buildReport } from "./report";

const here = dirname(fileURLToPath(import.meta.url));

export interface RunResult {
  item: ManifestItem;
  /** 1 for the first run of this page, 2 for the second, and so on. */
  run: number;
  /** What the student is shown. For a sample with a list, the answer without its lines for the list. */
  answer: string;
  /** For a sample with a list: the lines the answer ended with for the list, as written. */
  forList?: string;
  shape: ReturnType<typeof shapeOf>;
  problems: ReturnType<typeof checkFeedback>;
  /** From sending the request to the first piece of the answer. */
  firstTextMs: number | null;
  totalMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  /** Set when the model call failed; the other fields are then empty. */
  error: string | null;
}

export interface RunFile {
  id: string;
  model: string;
  reasoning: string;
  set: string;
  startedAt: string;
  instructionsSha256: string;
  /** companion/list.md, which follows the instruction file for a sample with a list. */
  listSha256?: string;
  results: RunResult[];
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function main() {
  const { values } = parseArgs({
    options: {
      set: { type: "string" },
      model: { type: "string" },
      reasoning: { type: "string" },
      runs: { type: "string", default: "1" },
      only: { type: "string" },
      "pace-ms": { type: "string" },
    },
  });

  // The same file local development reads. Keys never appear on the command line.
  const secretsFile = join(here, "../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);

  const setName = values.set ?? "samples";
  const setDir = resolve(here, setName);
  const manifest = await readManifest(setDir);
  // `--only` takes one page's id, or a scenario such as S21 for all of its pages.
  const items = values.only
    ? manifest.items.filter((item) => item.id === values.only || item.scenario === values.only)
    : manifest.items;
  if (items.length === 0) throw new Error(`No item with the id or scenario "${values.only}" in ${setDir}.`);

  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  const runs = Number(values.runs);

  // Workers AI allows 20 requests a minute for this kind of model.
  const paceMs = Number(values["pace-ms"] ?? (modelName.startsWith("workers-ai:") ? 3100 : 0));

  const system = await readFile(join(here, "../companion/instructions.md"), "utf8");
  const listSystem = await readFile(join(here, "../companion/list.md"), "utf8");
  const startedAt = new Date();
  const stamp = startedAt.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const runId = `${stamp}-${modelName.replace(/[^a-zA-Z0-9.]+/g, "-")}`;

  console.log(
    `set: ${setName} (${items.length} pages) · model: ${model.id} · reasoning: ${reasoning} · runs: ${runs}`,
  );

  const results: RunResult[] = [];
  let lastStart = 0;

  for (const item of items) {
    // Built by the same function the website uses, so the evals measure what students get.
    // Photographed working goes as the website sends it: every photo, each with its rulers.
    const photos = photosOf(item);
    for (const photo of photos) {
      if (!existsSync(join(setDir, ruledOf(photo)))) {
        throw new Error(
          `${ruledOf(photo)} is missing. Make it with evals/photos/rule.py (see evals/README.md).`,
        );
      }
    }
    const working =
      photos.length > 0
        ? {
            photos: await Promise.all(
              photos.map(async (photo) => ({
                mediaType: "image/jpeg" as const,
                data: await readFile(join(setDir, ruledOf(photo))),
              })),
            ),
          }
        : { mediaType: mediaTypeOf(item.working), data: await readFile(join(setDir, item.working)) };
    const request = lookRequest(
      system,
      { mediaType: mediaTypeOf(item.question), data: await readFile(join(setDir, item.question)) },
      working,
      item.before && "photographedAgain" in item.before ? item.before : readLookBefore(item.before),
      item.parts ? { parts: item.parts, current: item.current ?? null } : null,
      item.scheme ?? null,
      item.earlier
        ? {
            when: item.earlier.when,
            pages: await Promise.all(
              item.earlier.pages.map(async (page) => ({
                mediaType: mediaTypeOf(page),
                data: await readFile(join(setDir, page)),
              })),
            ),
            reply: item.earlier.reply ?? null,
          }
        : null,
      item.list
        ? {
            instructions: listSystem,
            lines: item.list.map((line) => ({
              entered: null,
              spoken: false,
              showedLast: false,
              ...line,
            })),
          }
        : null,
      item.numbersLeft ?? null,
    );

    for (let run = 1; run <= runs; run++) {
      const wait = lastStart + paceMs - Date.now();
      if (wait > 0) await new Promise((done) => setTimeout(done, wait));
      lastStart = Date.now();

      const result: RunResult = {
        item,
        run,
        answer: "",
        shape: null,
        problems: [],
        firstTextMs: null,
        totalMs: 0,
        inputTokens: null,
        outputTokens: null,
        costUsd: null,
        error: null,
      };
      const started = performance.now();
      try {
        for await (const event of model.stream(request)) {
          if (event.type === "text") {
            result.firstTextMs ??= Math.round(performance.now() - started);
            result.answer += event.text;
          } else {
            result.inputTokens = event.usage.inputTokens;
            result.outputTokens = event.usage.outputTokens;
            if (price) {
              result.costUsd =
                (event.usage.inputTokens * price.inputUsdPerMTok +
                  event.usage.outputTokens * price.outputUsdPerMTok) /
                1e6;
            }
          }
        }
        if (item.list) {
          const whole = result.answer;
          result.answer = splitLookAnswer(whole, item.list.length).reply;
          result.forList = whole
            .split("\n")
            .filter((line) => !result.answer.split("\n").includes(line))
            .join("\n")
            .trim();
        }
        result.shape = shapeOf(parseFeedback(result.answer));
        result.problems = checkFeedback(
          result.answer,
          photos.length > 0 ? { photos: photos.length } : item.printedLines,
          item.earlier !== undefined,
          item.list?.some((line) => line.spoken) ?? false,
        );
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
      }
      result.totalMs = Math.round(performance.now() - started);
      results.push(result);

      const form = result.problems.filter((problem) => problem.kind === "form").length;
      const review = result.problems.filter((problem) => problem.kind === "review").length;
      console.log(
        result.error
          ? `  ${item.id} #${run}: FAILED  ${result.error}`
          : `  ${item.id} #${run}: ${result.shape ?? "no shape"} · first text ${result.firstTextMs} ms · ` +
              `total ${result.totalMs} ms · form ${form} · review ${review}`,
      );
    }
  }

  const runFile: RunFile = {
    id: runId,
    model: model.id,
    reasoning,
    set: setName,
    startedAt: startedAt.toISOString(),
    instructionsSha256: await sha256(system),
    listSha256: await sha256(listSystem),
    results,
  };

  const outDir = join(here, "data/runs", runId);
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "results.json"), `${JSON.stringify(runFile, null, 2)}\n`);
  await writeFile(join(outDir, "report.html"), await buildReport(runFile, setDir));

  const finished = results.filter((result) => !result.error);
  const firsts = finished.flatMap((result) => (result.firstTextMs === null ? [] : [result.firstTextMs]));
  const median = (numbers: number[]) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];
  const cost = finished.reduce((sum, result) => sum + (result.costUsd ?? 0), 0);
  console.log(
    `\n${finished.length} of ${results.length} calls finished` +
      (firsts.length > 0 ? ` · median time to first text ${median(firsts)} ms` : "") +
      (price ? ` · cost $${cost.toFixed(4)}` : ""),
  );
  console.log(`comparison page: ${join(outDir, "report.html")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
