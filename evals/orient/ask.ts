/**
 * Asks a model which way up each page is, on the test set from make_set.py.
 *
 * This is the other way to turn a page upright: instead of working it out
 * from the pixels in the browser (find_turn.py), show the model small copies
 * of the pages and let it say. It measures how often the model is right,
 * how long it takes and what it costs, so the two ways can be compared.
 *
 * Each page of the set is shown once, at one of its four turns, so the model
 * sees every kind of page and every turn without seeing a page twice.
 *
 *   npm run eval:orient -- --model "openai:<id>"
 *   npm run eval:orient -- --model "openai:<id>" --batch 20
 *
 * The key is read from worker/.dev.vars.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { loadConfig } from "worker/src/config";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "../data/orient");

/**
 * The model is asked where the top of the page is, not how many degrees it
 * was turned. Asked for degrees clockwise, the smallest model tried saw that
 * a page was on its side but mixed up which way (12 of its 13 misses were
 * 270 called 90). "Where is the top" needs no convention to be kept in mind.
 */
const SYSTEM = [
  "You are shown pages a student photographed or scanned, one image per page. Some arrive on their side or upside down.",
  'Before each image there is a line of text, "Page 1:", "Page 2:" and so on.',
  "For each page, say where the top of the page is in the image as you are shown it: the edge a reader would call the top of the sheet, where a heading or a page number at the head of the page sits.",
  '"up" means the page reads normally. "right" means the top of the page is at the right edge of the image. "down" means the page is upside down. "left" means the top of the page is at the left edge of the image.',
  'Reply with one JSON object and nothing else: {"tops":["up","right",...]}, one word per page, in order.',
].join("\n");

/** How far a page has been turned clockwise when its top is at that edge. */
const TURN_OF: Record<string, number> = { up: 0, right: 90, down: 180, left: 270 };

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      reasoning: { type: "string" },
      batch: { type: "string", default: "21" },
    },
  });
  const secretsFile = join(here, "../../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);
  if (!existsSync(join(dataDir, "truth.json"))) {
    throw new Error("No test set yet. Run evals/orient/make_set.py first (see its header).");
  }
  const truth = JSON.parse(await readFile(join(dataDir, "truth.json"), "utf8")) as Record<string, number>;
  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  const batchSize = Number(values.batch);

  // One turn per page, cycling through the four.
  const pages = [...new Set(Object.keys(truth).map((name) => name.replace(/-\d+\.jpg$/, "")))].sort();
  const shown = pages.map((page, index) => `${page}-${[0, 90, 180, 270][index % 4]}.jpg`);
  console.log(`model: ${model.id} · reasoning: ${reasoning} · ${shown.length} pages, ${batchSize} to a call`);

  let right = 0;
  let cost = 0;
  let seconds = 0;
  let inputTokens = 0;
  const misses: string[] = [];
  for (let start = 0; start < shown.length; start += batchSize) {
    const batch = shown.slice(start, start + batchSize);
    const content = [];
    for (const [index, name] of batch.entries()) {
      content.push({ type: "text" as const, text: `Page ${index + 1}:` });
      content.push({
        type: "image" as const,
        mediaType: "image/jpeg" as const,
        data: new Uint8Array(await readFile(join(dataDir, "small", name))),
      });
    }
    const started = performance.now();
    let answer = "";
    for await (const event of model.stream({ system: SYSTEM, content, maxOutputTokens: 4000 })) {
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
    let turns: (number | undefined)[] = [];
    try {
      const reply = JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)) as {
        tops: unknown[];
      };
      turns = reply.tops.map((top) => TURN_OF[String(top)]);
    } catch {
      console.log(`  a reply could not be read: ${answer.slice(0, 80)}`);
    }
    let batchRight = 0;
    for (const [index, name] of batch.entries()) {
      if (turns[index] === truth[name]) batchRight += 1;
      else misses.push(`${name}: is ${truth[name]}, said ${String(turns[index])}`);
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
