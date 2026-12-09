/**
 * Asks a model which way up each page is, on the test set from make_set.py.
 *
 * It sends the pages exactly as the product does (worker/src/app/turn.ts,
 * companion/turning.md): small copies, a batch to a call. It measures how
 * often the model is right, how long it takes and what it costs.
 *
 * Each page of the set is shown once, at one of its four turns, so the model
 * sees every kind of page and every turn without seeing a page twice.
 *
 *   npm run eval:orient -- --model "openai:<id>"
 *
 * The key is read from worker/.dev.vars.
 *
 * What was learned getting here: asked for "degrees clockwise", the smallest
 * model tried saw that a page was on its side but mixed up which way; the
 * instructions now ask where the top of the page is, which needs no
 * convention kept in mind. The other way to do this, from the pixels alone,
 * is in find_turn.py.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { parseTurns, TURN_BATCH, turnRequest } from "worker/src/app/turn";
import { loadConfig } from "worker/src/config";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "../data/orient");

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      reasoning: { type: "string" },
    },
  });
  const secretsFile = join(here, "../../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);
  if (!existsSync(join(dataDir, "truth.json"))) {
    throw new Error("No test set yet. Run evals/orient/make_set.py first (see its header).");
  }
  const truth = JSON.parse(await readFile(join(dataDir, "truth.json"), "utf8")) as Record<string, number>;
  const instructions = await readFile(join(here, "../../companion/turning.md"), "utf8");
  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];

  // One turn per page, cycling through the four.
  const pages = [...new Set(Object.keys(truth).map((name) => name.replace(/-\d+\.jpg$/, "")))].sort();
  const shown = pages.map((page, index) => `${page}-${[0, 90, 180, 270][index % 4]}.jpg`);
  console.log(
    `model: ${model.id} · reasoning: ${reasoning} · ${shown.length} pages, ${TURN_BATCH} to a call`,
  );

  let right = 0;
  let cost = 0;
  let seconds = 0;
  let inputTokens = 0;
  const misses: string[] = [];
  for (let start = 0; start < shown.length; start += TURN_BATCH) {
    const batch = shown.slice(start, start + TURN_BATCH);
    const copies = await Promise.all(
      batch.map(async (name) => ({
        mediaType: "image/jpeg" as const,
        data: new Uint8Array(await readFile(join(dataDir, "small", name))),
      })),
    );
    const started = performance.now();
    let answer = "";
    for await (const event of model.stream(turnRequest(instructions, copies))) {
      if (event.type === "text") answer += event.text;
      else {
        inputTokens += event.usage.inputTokens;
        if (price) {
          cost +=
            (event.usage.inputTokens * price.inputUsdPerMTok +
              event.usage.outputTokens * price.outputUsdPerMTok) /
            1_000_000;
        }
      }
    }
    const took = (performance.now() - started) / 1000;
    seconds += took;
    const turns = parseTurns(answer, batch.length);
    if (!turns) console.log(`  a reply could not be read: ${answer.slice(0, 80)}`);
    let batchRight = 0;
    for (const [index, name] of batch.entries()) {
      if (turns?.[index]?.turn === truth[name]) batchRight += 1;
      else misses.push(`${name}: is ${truth[name]}, said ${String(turns?.[index]?.turn)}`);
    }
    right += batchRight;
    console.log(
      `  pages ${start + 1} to ${start + batch.length}: ${batchRight} of ${batch.length} right, ${took.toFixed(1)} s`,
    );
  }
  console.log(
    `\n${right} of ${shown.length} right. ${seconds.toFixed(1)} s in all, ${Math.round(inputTokens / shown.length)} input tokens a page, $${cost.toFixed(3)} in all.`,
  );
  for (const miss of misses) console.log(`  miss ${miss}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
