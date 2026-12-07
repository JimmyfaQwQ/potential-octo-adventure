/**
 * The line-number experiment: can a model tell which printed number is
 * beside which line?
 *
 * The companion's notes point at lines by number (docs/engineering.md,
 * "给伴侣看一页"). If a model reads the numbers unreliably, notes land on the
 * wrong line and the fallback in that document applies: notes are listed in
 * the feedback card instead. This script measures it.
 *
 * It asks the model to copy out every line with its number, and compares
 * that with what make_pages.py put on the page. A line counts as right when
 * the text the model gives for a number is the text printed beside that
 * number, allowing for small slips in reading the handwriting font.
 *
 *   npm run eval:lines                    MODEL from worker/.dev.vars
 *   npm run eval:lines -- --model deepseek:deepseek-flash --runs 3
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "../data/line-numbers");

const SYSTEM =
  "You are shown an image of a page of handwritten working. A small grey number is printed just to the left of each line.";
const TASK =
  "Copy out every numbered line. Write one line of output per numbered line: the printed number, a colon, a space, then the text of that line as written. Use each printed number once. Output nothing else.";

/** Lower case, with everything but letters and digits removed. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** How alike two strings are, from 0 to 1, by the edits needed to turn one into the other. */
function similarity(a: string, b: string): number {
  if (a === b) return 1;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        (previous[j] as number) + 1,
        (current[j - 1] as number) + 1,
        (previous[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return 1 - (previous[b.length] as number) / Math.max(a.length, b.length, 1);
}

const CLOSE_ENOUGH = 0.8;

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      reasoning: { type: "string" },
      runs: { type: "string", default: "3" },
    },
  });
  const secretsFile = join(here, "../../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);
  if (!existsSync(join(dataDir, "truth.json"))) {
    throw new Error("No pages yet. Run evals/line-numbers/make_pages.py first (see its header).");
  }

  const truth = JSON.parse(await readFile(join(dataDir, "truth.json"), "utf8")) as Record<
    string,
    Record<string, string>
  >;
  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const runs = Number(values.runs);
  const paceMs = modelName.startsWith("workers-ai:") ? 3100 : 0;
  console.log(`model: ${model.id} · reasoning: ${reasoning} · runs per page: ${runs}`);

  let right = 0;
  let total = 0;
  let onAnotherLine = 0;
  for (const [name, lines] of Object.entries(truth)) {
    const image = await readFile(join(dataDir, `${name}.png`));
    let pageRight = 0;
    const slips: string[] = [];
    for (let run = 1; run <= runs; run++) {
      if (paceMs > 0) await new Promise((done) => setTimeout(done, paceMs));
      let answer = "";
      for await (const event of model.stream({
        system: SYSTEM,
        content: [
          { type: "image", mediaType: "image/png", data: image },
          { type: "text", text: TASK },
        ],
        // The limit covers the model's thinking as well as its answer.
        maxOutputTokens: 8000,
      })) {
        if (event.type === "text") answer += event.text;
      }
      const said = new Map<string, string>();
      for (const line of answer.split("\n")) {
        const match = /^\s*(\d+)\s*:\s*(.*)$/.exec(line);
        if (match?.[1] && !said.has(match[1])) said.set(match[1], match[2] ?? "");
      }
      for (const [number, text] of Object.entries(lines)) {
        total += 1;
        const given = normalize(said.get(number) ?? "");
        if (similarity(given, normalize(text)) >= CLOSE_ENOUGH) {
          right += 1;
          pageRight += 1;
          continue;
        }
        // Wrong: was it some other line's text (a number mix-up) or a misreading?
        const other = Object.entries(lines).find(
          ([otherNumber, otherText]) =>
            otherNumber !== number && similarity(given, normalize(otherText)) >= CLOSE_ENOUGH,
        );
        if (other) onAnotherLine += 1;
        slips.push(
          `    run ${run}, line ${number}: expected "${text}", got "${said.get(number) ?? "(nothing)"}"` +
            (other ? ` (that is line ${other[0]})` : ""),
        );
      }
    }
    const count = Object.keys(lines).length * runs;
    console.log(`  ${name}: ${pageRight} of ${count} right`);
    for (const slip of slips) console.log(slip);
  }
  console.log(
    `\n${right} of ${total} lines given the right number (${((right / total) * 100).toFixed(1)}%). ` +
      `${onAnotherLine} of the misses were another line's text, which is a number mix-up; the rest were misreadings.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
