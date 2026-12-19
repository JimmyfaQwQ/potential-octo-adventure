/**
 * The review test: given its own replies to the questions of a paper, does
 * the companion write the page about the whole paper rightly
 * (docs/milestones.md, step nine; companion/review.md)?
 *
 * papers.json holds made-up papers: for each question a reply written by
 * hand in the companion's format, or that it was left blank or not read.
 * Each paper says which of the three sentences about the whole paper fits
 * and which questions should be among those picked out. The script checks
 * those two things and that the answer can be shown; whether the sentences
 * are true to the replies has to be read, so every answer is printed.
 *
 *   npm run eval:review -- --model "openai:<id>" --runs 2
 *
 * No pictures are sent: the review reads replies, and those are text.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { type ReviewQuestion, readReview, reviewRequest } from "worker/src/app/review";
import { loadConfig } from "worker/src/config";
import { stamp } from "../read/parts";

const here = dirname(fileURLToPath(import.meta.url));

interface Paper {
  id: string;
  about: string;
  expect: { whole: string[]; look: number[] };
  questions: { title: string; flagged?: boolean; reply?: string; blank?: boolean; unread?: boolean }[];
}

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
  const system = await readFile(join(here, "../../companion/review.md"), "utf8");
  const { papers } = JSON.parse(await readFile(join(here, "papers.json"), "utf8")) as { papers: Paper[] };
  const chosen = papers.filter((paper) => !values.only || paper.id === values.only);
  console.log(`model: ${model.id} · reasoning: ${reasoning} · runs: ${runs} · papers: ${chosen.length}`);

  const outcomes: object[] = [];
  let spent = 0;
  let fine = 0;
  for (const paper of chosen) {
    const questions: ReviewQuestion[] = paper.questions.map((question, index) => ({
      place: index + 1,
      title: question.title,
      flagged: question.flagged === true,
      working: question.blank ? "blank" : question.unread ? "unread" : { reply: question.reply ?? "" },
    }));
    const places = questions.map((question) => question.place);
    const request = reviewRequest(system, questions);
    for (let run = 1; run <= runs; run++) {
      let answer = "";
      let costUsd: number | null = null;
      let tokens: { inputTokens: number; outputTokens: number } | null = null;
      let error: string | null = null;
      const started = performance.now();
      try {
        for await (const event of model.stream(request)) {
          if (event.type === "text") answer += event.text;
          else {
            tokens = event.usage;
            if (price) {
              costUsd =
                (event.usage.inputTokens * price.inputUsdPerMTok +
                  event.usage.outputTokens * price.outputUsdPerMTok) /
                1e6;
            }
          }
        }
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      const seconds = Math.round((performance.now() - started) / 100) / 10;
      const { review, problems } = readReview(answer, places);
      const picked = review?.look.map((each) => each.place) ?? [];
      const wholeOk = review !== null && paper.expect.whole.includes(review.whole.kind);
      const lookOk =
        paper.expect.look.every((place) => picked.includes(place)) &&
        (paper.expect.look.length > 0 || picked.length === 0);
      const ok = error === null && wholeOk && lookOk && problems.length === 0;
      if (ok) fine += 1;
      spent += costUsd ?? 0;
      outcomes.push({ paper: paper.id, run, answer, review, problems, ok, costUsd, tokens, seconds, error });
      console.log(`\n── ${paper.id} · run ${run} · ${ok ? "ok" : "LOOK AT THIS"} · ${seconds}s`);
      console.log(`   ${paper.about}`);
      console.log(answer.trim());
      if (!wholeOk) console.log(`   ! whole: expected ${paper.expect.whole.join(" or ")}`);
      if (!lookOk) console.log(`   ! look: expected Q${paper.expect.look.join(", Q")} among those picked`);
      for (const problem of problems) console.log(`   ! ${problem}`);
      if (error) console.log(`   ! ${error}`);
    }
  }

  const runId = `${stamp(new Date())}-review-${modelName.replace(/[^a-zA-Z0-9.]+/g, "-")}`;
  const outDir = join(here, "../data/runs", runId);
  await mkdir(outDir, { recursive: true });
  await writeFile(
    join(outDir, "results.json"),
    JSON.stringify({ model: model.id, reasoning, outcomes }, null, 2),
  );
  console.log(`\n${fine} of ${outcomes.length} as expected · $${spent.toFixed(3)} · ${outDir}`);
}

await main();
