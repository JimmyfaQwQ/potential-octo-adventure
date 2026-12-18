/**
 * The noticing test, the replies without a list: what the companion says
 * about each look of the made-up students when it is shown the working and
 * nothing about the student.
 *
 * Every look of every made-up try is sent exactly as the website sends a
 * look for a student who has not asked to be remembered (worker/src/app/
 * look.ts, companion/instructions.md), and the replies are kept. inlook.ts
 * and speak.ts set their replies beside these: with the list in the
 * request, the student should be told of as many things as without it.
 *
 * First draw the pages with make_pages.py (see its header). Then:
 *
 *   npm run eval:looks --workspace evals -- --model "openai:<id>"
 *
 * `--model` and `--reasoning` work as in run.ts; the key is read from
 * worker/.dev.vars. A try that already has its replies is skipped, unless
 * `--fresh` is given. The replies go to evals/data/noticing/looks.json,
 * which stays on this machine.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { parseFeedback, shapeOf } from "worker/src/app/feedback-format";
import { lookRequest, readEarlierReply, readLookBefore } from "worker/src/app/look";
import { loadConfig } from "worker/src/config";
import { dataDir, picture, readStudents, type Student } from "./students";

const here = dirname(fileURLToPath(import.meta.url));

export interface LooksFile {
  model: string;
  reasoning: string;
  /** The companion's replies to each try, look by look. */
  replies: Record<string, string[]>;
  costUsd: number;
}

export const looksPath = join(dataDir, "looks.json");

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      reasoning: { type: "string" },
      fresh: { type: "boolean", default: false },
    },
  });
  const secretsFile = join(here, "../../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);

  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const model = selectModel(modelName, { ...process.env, MODEL_REASONING: reasoning });
  const price = loadConfig({}).prices[model.id];
  const system = await readFile(join(here, "../../companion/instructions.md"), "utf8");

  const file: LooksFile =
    !values.fresh && existsSync(looksPath)
      ? (JSON.parse(await readFile(looksPath, "utf8")) as LooksFile)
      : { model: model.id, reasoning, replies: {}, costUsd: 0 };
  if (file.model !== model.id) throw new Error(`looks.json holds replies of ${file.model}. Add --fresh.`);

  const ask = async (request: ReturnType<typeof lookRequest>) => {
    let answer = "";
    for await (const event of model.stream(request)) {
      if (event.type === "text") answer += event.text;
      else if (price) {
        file.costUsd +=
          (event.usage.inputTokens * price.inputUsdPerMTok +
            event.usage.outputTokens * price.outputUsdPerMTok) /
          1e6;
      }
    }
    return answer.trim();
  };

  // A student's tries go in order, because a new try at a question is shown the reply to the earlier one.
  const oneStudent = async (student: Student) => {
    for (const entry of student.tries) {
      if (file.replies[entry.id]) continue;
      const question = await picture(`${entry.id}-question`);
      const earlierTry = entry.again ? student.tries.find((other) => other.id === entry.again) : undefined;
      const earlier = earlierTry
        ? {
            when: `on ${earlierTry.day}`,
            pages: [await picture(`${earlierTry.id}-plain`)],
            reply: readEarlierReply(file.replies[earlierTry.id]?.at(-1)),
          }
        : null;
      const replies: string[] = [];
      for (const [index, look] of entry.looks.entries()) {
        const before =
          index === 0
            ? null
            : readLookBefore({ answer: replies[index - 1], changed: look.changed ?? [], removed: false });
        const answer = await ask(
          lookRequest(
            system,
            question,
            await picture(`${entry.id}-look${index + 1}`),
            before,
            null,
            null,
            earlier,
          ),
        );
        replies.push(answer);
        console.log(`  ${entry.id} look ${index + 1}: ${shapeOf(parseFeedback(answer)) ?? "no shape"}`);
      }
      file.replies[entry.id] = replies;
    }
  };

  const students = await readStudents();
  console.log(`model: ${model.id} · reasoning: ${reasoning}`);
  await Promise.all(students.map(oneStudent));
  await writeFile(looksPath, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`replies: ${looksPath}${price ? ` · cost so far $${file.costUsd.toFixed(4)}` : ""}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
