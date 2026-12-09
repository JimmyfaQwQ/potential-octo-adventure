/**
 * Asks a model for each photographed page's way up and four corners, on the
 * test set from make_set.py, and writes its answers down for check.py.
 *
 * It sends the photos exactly as the product does (worker/src/app/turn.ts,
 * companion/turning.md): small copies, a batch to a call, both things asked
 * at once.
 *
 *   npm run eval:corners -- --model "openai:<id>"
 *
 * The key is read from worker/.dev.vars. Answers go to
 * evals/data/corners/answers-<model>.json.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { type PageFix, parseTurns, TURN_BATCH, turnRequest } from "worker/src/app/turn";
import { loadConfig } from "worker/src/config";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "../data/corners");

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
    throw new Error("No test set yet. Run evals/corners/make_set.py first (see its header).");
  }
  const names = Object.keys(JSON.parse(await readFile(join(dataDir, "truth.json"), "utf8")) as object).sort();
  const instructions = await readFile(join(here, "../../companion/turning.md"), "utf8");
  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  console.log(
    `model: ${model.id} · reasoning: ${reasoning} · ${names.length} photos, ${TURN_BATCH} to a call`,
  );

  const answers: Record<string, PageFix | null> = {};
  let cost = 0;
  let seconds = 0;
  let inputTokens = 0;
  for (let start = 0; start < names.length; start += TURN_BATCH) {
    const batch = names.slice(start, start + TURN_BATCH);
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
    const fixes = parseTurns(answer, batch.length);
    if (!fixes) console.log(`  a reply could not be read: ${answer.slice(0, 80)}`);
    batch.forEach((name, index) => {
      answers[name] = fixes?.[index] ?? null;
    });
    console.log(
      `  photos ${start + 1} to ${start + batch.length}: ${fixes?.filter((fix) => fix.corners).length ?? 0} of ${batch.length} with usable corners, ${took.toFixed(1)} s`,
    );
  }
  const file = join(dataDir, `answers-${model.id.replace(/[^a-zA-Z0-9.]+/g, "-")}.json`);
  await writeFile(file, `${JSON.stringify(answers, null, 1)}\n`);
  console.log(
    `\n${seconds.toFixed(1)} s in all, ${Math.round(inputTokens / names.length)} input tokens a photo, $${cost.toFixed(3)} in all.\nAnswers in ${file}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
