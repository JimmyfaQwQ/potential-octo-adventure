/**
 * The mark scheme test: can a model find each question's marking in a mark
 * scheme, and copy out the marking points part by part?
 *
 * Step three (docs/milestones.md) lets a student bring a mark scheme. This
 * script measures the two goes of reading it before any of the interface
 * exists, sending the model what the product will (worker/src/app/cut.ts
 * with companion/scheme-cutting.md, then worker/src/app/scheme.ts with
 * companion/scheme-points.md). It records the replies, the time and the
 * cost, compares the parts and their marks with what the paper prints
 * (truth.json of the paper, made by truth.py) and writes a page on which a
 * person reads the points beside the mark scheme itself.
 *
 * First turn each mark scheme into ruled page images with ../cut/pages.py.
 * Then:
 *
 *   npm run eval:scheme -- --set data/scheme/<short-name> --truth data/read/<short-name>/truth.json
 *
 * `--set` and `--truth` may be given several times, in the same order.
 * `--model` and `--reasoning` work as in run.ts. The result goes to
 * evals/data/runs/, which stays on this machine.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { cutRequest, parseCut } from "worker/src/app/cut";
import type { QuestionPart } from "worker/src/app/parts";
import { parsePoints, pointsRequest } from "worker/src/app/scheme";
import { loadConfig } from "worker/src/config";
import type { ModelRequest } from "worker/src/ports";
import type { PageInfo } from "../cut/report";
import { stamp } from "./parts";
import { buildSchemeReport, type SchemeQuestion, type SchemeResult, type SchemeRun } from "./report";

const here = dirname(fileURLToPath(import.meta.url));
const evalsDir = join(here, "..");
/** How many questions' points are read side by side. */
const SIDE_BY_SIDE = 4;

async function main() {
  const { values } = parseArgs({
    options: {
      set: { type: "string", multiple: true },
      truth: { type: "string", multiple: true },
      model: { type: "string" },
      reasoning: { type: "string" },
    },
  });
  const sets = values.set ?? [];
  const truths = values.truth ?? [];
  if (sets.length === 0) throw new Error("Name at least one mark scheme: --set data/scheme/<short-name>");

  const secretsFile = join(evalsDir, "../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);

  const modelName = values.model ?? process.env.MODEL_READING ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  const cutting = await readFile(join(evalsDir, "../companion/scheme-cutting.md"), "utf8");
  const points = await readFile(join(evalsDir, "../companion/scheme-points.md"), "utf8");

  const id = `scheme-${stamp(new Date())}-${model.id.replace(/[^a-zA-Z0-9.]+/g, "-")}`;
  const outDir = join(evalsDir, "data/runs", id);
  await mkdir(outDir, { recursive: true });
  console.log(`model: ${model.id} · reasoning: ${reasoning}`);

  /** One call: the reply, how long it took and what it cost. */
  const ask = async (request: ModelRequest) => {
    const call = {
      answer: "",
      seconds: 0,
      inputTokens: null as number | null,
      outputTokens: null as number | null,
      costUsd: null as number | null,
      error: undefined as string | undefined,
    };
    const started = performance.now();
    try {
      for await (const event of model.stream(request)) {
        if (event.type === "text") {
          call.answer += event.text;
        } else {
          call.inputTokens = event.usage.inputTokens;
          call.outputTokens = event.usage.outputTokens;
          if (price) {
            call.costUsd =
              (event.usage.inputTokens * price.inputUsdPerMTok +
                event.usage.outputTokens * price.outputUsdPerMTok) /
              1_000_000;
          }
        }
      }
    } catch (error) {
      call.error = error instanceof Error ? error.message : String(error);
    }
    call.seconds = (performance.now() - started) / 1000;
    return call;
  };

  const schemes: SchemeResult[] = [];
  for (const [index, set] of sets.entries()) {
    const dir = join(evalsDir, set);
    const { pages } = JSON.parse(await readFile(join(dir, "pages.json"), "utf8")) as { pages: PageInfo[] };
    const truthFile = truths[index] ? join(evalsDir, truths[index]) : null;
    const truth =
      truthFile && existsSync(truthFile)
        ? (JSON.parse(await readFile(truthFile, "utf8")) as { questions: Record<string, QuestionPart[]> })
            .questions
        : null;
    const image = async (file: string) => ({
      mediaType: "image/jpeg" as const,
      data: new Uint8Array(await readFile(join(dir, file))),
    });

    const started = performance.now();
    const found = await ask(cutRequest(cutting, await Promise.all(pages.map((page) => image(page.ruled)))));
    const cut = found.error ? null : parseCut(found.answer, pages.length);
    const result: SchemeResult = {
      name: basename(dir),
      imagesFrom: relative(outDir, dir),
      pages,
      cut: { ...found, questions: cut?.questions.length ?? null },
      questions: [],
      seconds: 0,
      truth,
    };
    console.log(
      `  ${result.name}: ${pages.length} pages, ` +
        (cut ? `${cut.questions.length} questions found` : `no usable reply (${found.error ?? "not JSON"})`) +
        `, ${found.seconds.toFixed(1)} s` +
        (found.costUsd === null ? "" : `, $${found.costUsd.toFixed(3)}`),
    );

    const waiting = cut?.questions ?? [];
    const readOne = async (question: (typeof waiting)[number]): Promise<SchemeQuestion> => {
      // The pages the question's marking is on, whole and without the ruler, as the student brought them.
      const numbers = [...new Set(question.strips.map((strip) => strip.page))];
      const sent = await Promise.all(
        numbers.map((number) => image((pages.find((page) => page.page === number) as PageInfo).file)),
      );
      const call = await ask(pointsRequest(points, question.number, sent));
      const parts = call.error ? null : parsePoints(call.answer);
      console.log(
        `    q${question.number}: ` +
          (parts
            ? `${parts.length} parts, ${parts.reduce((sum, part) => sum + part.points.length, 0)} points`
            : `no usable reply (${call.error ?? "not JSON"})`) +
          `, ${call.seconds.toFixed(1)} s` +
          (call.costUsd === null ? "" : `, $${call.costUsd.toFixed(4)}`),
      );
      return { number: question.number, strips: question.strips, ...call, parts };
    };
    for (let start = 0; start < waiting.length; start += SIDE_BY_SIDE) {
      result.questions.push(...(await Promise.all(waiting.slice(start, start + SIDE_BY_SIDE).map(readOne))));
    }
    result.seconds = (performance.now() - started) / 1000;
    schemes.push(result);

    // Written after every mark scheme, so a later failure does not lose what is already paid for.
    const record: SchemeRun = { id, model: model.id, reasoning, schemes };
    await writeFile(join(outDir, "results.json"), `${JSON.stringify(record, null, 2)}\n`);
    await writeFile(join(outDir, "report.html"), buildSchemeReport(record));

    if (truth) {
      const printed = Object.entries(truth).flatMap(([number, parts]) =>
        parts.map((part) => ({ number, ...part })),
      );
      const met = printed.filter((part) =>
        result.questions
          .find((question) => question.number === part.number)
          ?.parts?.some((read) => read.label === part.label && read.marks === part.marks),
      );
      const extra = result.questions.flatMap((question) =>
        (question.parts ?? []).filter(
          (read) => !(truth[question.number] ?? []).some((part) => part.label === read.label),
        ),
      );
      console.log(
        `    ${met.length} of ${printed.length} parts of the paper have their marking, with the right marks` +
          (extra.length > 0 ? ` · ${extra.length} parts read that the paper does not have` : ""),
      );
    }
    const cost =
      (result.cut.costUsd ?? 0) +
      result.questions.reduce((sum, question) => sum + (question.costUsd ?? 0), 0);
    console.log(`    in all ${result.seconds.toFixed(1)} s, $${cost.toFixed(3)}`);
  }
  console.log(`\nOpen ${join(outDir, "report.html")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
