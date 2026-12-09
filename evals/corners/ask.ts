/**
 * Asks a model for the four corners of each photographed page, on the test
 * set from make_set.py, and writes its answers down for check.py.
 *
 * Pulling a photographed page flat needs its four corners. This measures
 * whether a model can give them, and whether it gives them better when the
 * picture carries a ruler along its top and its left edge to read positions
 * off, as the ruler down a page helped it say where a question starts and
 * ends (evals/cut/).
 *
 *   npm run eval:corners -- --model "openai:<id>" --ruler yes
 *   npm run eval:corners -- --model "openai:<id>" --ruler no
 *
 * The key is read from worker/.dev.vars. Answers go to
 * evals/data/corners/answers-<model>-<ruled or plain>.json.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { loadConfig } from "worker/src/config";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "../data/corners");
const BATCH = 9;

function instructions(ruler: boolean): string {
  return [
    "You are shown photos a student took of printed pages, one sheet of paper in each. The sheet is never quite square to the camera: it shows as a lopsided four-sided shape on a desk.",
    'Before each image there is a line of text, "Photo 1:", "Photo 2:" and so on.',
    "For each photo, give the four corners of the sheet of paper, so that the page can be pulled flat.",
    ruler
      ? "Each photo has a ruler along its top edge and one down its left edge, both running from 0 to 100, with a faint line across the photo at every tenth mark. Read each corner's position off the rulers: x along the top one, y down the left one. The rulers and their lines were added for you; they are not part of the photo."
      : "Give each corner as x and y in percent of the photo: x from 0 at its left edge to 100 at its right edge, y from 0 at its top edge to 100 at its bottom edge.",
    "Give the corners in this order: the page's top-left, top-right, bottom-right, bottom-left, as a reader of the page would name them.",
    "A corner can lie outside the photo when the sheet fills the frame. Then follow the two edges that meet there to where they would cross, and give that point: a number below 0 or above 100 is expected in that case.",
    "Give the corners of the sheet itself, not of the print on it and not of the desk.",
    'Reply with one JSON object and nothing else, one entry per photo, in order: {"pages":[{"corners":[[x,y],[x,y],[x,y],[x,y]]}]}. Numbers may have one decimal place.',
  ].join("\n");
}

type Corners = [number, number][];

function readCorners(answer: string, count: number): (Corners | null)[] {
  const empty = Array.from({ length: count }, () => null);
  try {
    const parsed = JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)) as {
      pages: { corners: unknown }[];
    };
    return empty.map((_, index) => {
      const corners = parsed.pages[index]?.corners;
      const good =
        Array.isArray(corners) &&
        corners.length === 4 &&
        corners.every(
          (corner) =>
            Array.isArray(corner) &&
            corner.length === 2 &&
            corner.every((value) => typeof value === "number"),
        );
      return good ? (corners as Corners) : null;
    });
  } catch {
    return empty;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      reasoning: { type: "string" },
      ruler: { type: "string", default: "yes" },
    },
  });
  const secretsFile = join(here, "../../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);
  if (!existsSync(join(dataDir, "truth.json"))) {
    throw new Error("No test set yet. Run evals/corners/make_set.py first (see its header).");
  }
  const names = Object.keys(JSON.parse(await readFile(join(dataDir, "truth.json"), "utf8")) as object).sort();
  const ruler = values.ruler !== "no";
  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  console.log(
    `model: ${model.id} · reasoning: ${reasoning} · ${ruler ? "with rulers" : "no rulers"} · ${names.length} photos`,
  );

  const answers: Record<string, Corners | null> = {};
  let cost = 0;
  let seconds = 0;
  let inputTokens = 0;
  for (let start = 0; start < names.length; start += BATCH) {
    const batch = names.slice(start, start + BATCH);
    const content = [];
    for (const [index, name] of batch.entries()) {
      content.push({ type: "text" as const, text: `Photo ${index + 1}:` });
      content.push({
        type: "image" as const,
        mediaType: "image/jpeg" as const,
        data: new Uint8Array(await readFile(join(dataDir, ruler ? "ruled" : "plain", name))),
      });
    }
    const started = performance.now();
    let answer = "";
    for await (const event of model.stream({ system: instructions(ruler), content, maxOutputTokens: 6000 })) {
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
    const corners = readCorners(answer, batch.length);
    batch.forEach((name, index) => {
      answers[name] = corners[index] ?? null;
    });
    console.log(
      `  photos ${start + 1} to ${start + batch.length}: ${corners.filter(Boolean).length} of ${batch.length} answered, ${took.toFixed(1)} s`,
    );
  }
  const file = join(
    dataDir,
    `answers-${model.id.replace(/[^a-zA-Z0-9.]+/g, "-")}-${ruler ? "ruled" : "plain"}.json`,
  );
  await writeFile(file, `${JSON.stringify(answers, null, 1)}\n`);
  console.log(
    `\n${seconds.toFixed(1)} s in all, ${Math.round(inputTokens / names.length)} input tokens a photo, $${cost.toFixed(3)} in all.\nAnswers in ${file}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
