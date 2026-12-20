/**
 * The exploring test: can the companion ask questions that show how a
 * student pictures a topic, and does the picture it then gives match what
 * the student answered (docs/milestones.md, step ten; companion/explore.md)?
 *
 * The questions are written as the exploration goes, so the answers cannot
 * be written beforehand. A cheaper model plays the student: students.json
 * says how each made-up student pictures their topic, with one thing in it
 * that is off (or nothing, for the third). The script runs one exploration
 * for each and prints it whole. Four things are then read by a person:
 *
 * - whether each question can be answered by thinking alone;
 * - whether the options hold the answer the student's picture leads to;
 * - whether each question follows from the answer before it;
 * - whether the picture names what was put into the student, and rests on
 *   things the student really answered.
 *
 * The script itself only checks that every answer can be shown.
 *
 *   npm run eval:explore -- --model "openai:<id>" --student "openai:<cheaper id>"
 *
 * No pictures are sent: an exploration is text.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import {
  type ExploreTopic,
  type ExploreTurn,
  type Exploring,
  letterOf,
  pictureRequest,
  questionRequest,
  readAsked,
  readPicture,
} from "worker/src/app/explore";
import { loadConfig } from "worker/src/config";
import type { Model, ModelRequest } from "worker/src/ports";
import { stamp } from "../read/parts";

const here = dirname(fileURLToPath(import.meta.url));

interface Student {
  id: string;
  about: string;
  topic: ExploreTopic;
  pictures: string;
}

const PLAYER = `You play a secondary-school physics student in a test of a tutoring website. The website asks one question at a time, with lettered answers to pick from.

Answer as this student would, from how they picture the topic, which is described below. Stay inside that picture even where it is wrong physics: the test needs this student's answers.

Write two lines. The first is "pick:" and the letter of the answer the student picks. The second is "say:" and one short sentence in the student's own casual words on why; in about one question of three, leave the second line out.`;

const prices = loadConfig({}).prices;
let spent = 0;

async function ask(model: Model, request: ModelRequest): Promise<{ answer: string; seconds: number }> {
  let answer = "";
  const started = performance.now();
  for await (const event of model.stream(request)) {
    if (event.type === "text") answer += event.text;
    else {
      const price = prices[model.id];
      if (price) {
        spent +=
          (event.usage.inputTokens * price.inputUsdPerMTok +
            event.usage.outputTokens * price.outputUsdPerMTok) /
          1e6;
      }
    }
  }
  return { answer, seconds: Math.round((performance.now() - started) / 100) / 10 };
}

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      student: { type: "string" },
      reasoning: { type: "string" },
      questions: { type: "string", default: "4" },
      only: { type: "string" },
    },
  });
  const secretsFile = join(here, "../../worker/.dev.vars");
  if (existsSync(secretsFile)) process.loadEnvFile(secretsFile);

  const modelName = values.model ?? process.env.MODEL ?? "fake";
  const reasoning = values.reasoning ?? (process.env.MODEL_REASONING || DEFAULT_REASONING);
  const env = { ...process.env, MODEL_REASONING: reasoning };
  const model = selectModel(modelName, env);
  const player = selectModel(values.student ?? modelName, env);
  const total = Number(values.questions);
  const system = await readFile(join(here, "../../companion/explore.md"), "utf8");
  const { students } = JSON.parse(await readFile(join(here, "students.json"), "utf8")) as {
    students: Student[];
  };
  const chosen = students.filter((student) => !values.only || student.id === values.only);
  console.log(
    `companion: ${model.id} · student: ${player.id} · reasoning: ${reasoning} · questions: ${total}`,
  );

  const outcomes: object[] = [];
  for (const student of chosen) {
    console.log(`\n══ ${student.id} · ${student.topic.name}\n   ${student.about}`);
    const exploring: Exploring = { topic: student.topic, total, turns: [], last: null, noticed: [] };
    const problems: string[] = [];
    const answers: string[] = [];
    let stopped = false;

    for (let place = 1; place <= total && !stopped; place++) {
      const { answer, seconds } = await ask(model, questionRequest(system, exploring));
      answers.push(answer);
      const read = readAsked(answer);
      problems.push(...read.problems.map((problem) => `Question ${place}: ${problem}`));
      if (!read.asked) {
        console.log(`\n── question ${place} cannot be shown (${seconds}s)\n${answer.trim()}`);
        stopped = true;
        break;
      }
      const { question, options } = read.asked;
      console.log(`\n── question ${place} of ${total} (${seconds}s)\n${question}`);
      options.forEach((option, index) => {
        console.log(`   ${letterOf(index)} · ${option}`);
      });

      const lettered = options.map((option, index) => `${letterOf(index)}. ${option}`).join("\n");
      const played = await ask(player, {
        system: `${PLAYER}\n\nThe topic: ${student.topic.name}.\nHow this student pictures it: ${student.pictures}`,
        content: [{ type: "text", text: `${question}\n${lettered}` }],
        maxOutputTokens: 1500,
      });
      const pick = /pick:\s*([A-D])/i.exec(played.answer)?.[1]?.toUpperCase();
      const say = /say:\s*(.+)/i.exec(played.answer)?.[1]?.trim() ?? null;
      const picked = pick ? pick.charCodeAt(0) - 65 : -1;
      if (picked < 0 || picked >= options.length) {
        console.log(`   ! the student's answer could not be read: ${played.answer.trim()}`);
        stopped = true;
        break;
      }
      console.log(`   → ${letterOf(picked)}${say ? ` · "${say}"` : ""}`);
      const turn: ExploreTurn = { question, options, picked, sentence: say };
      exploring.turns.push(turn);
    }

    let picture: ReturnType<typeof readPicture>["picture"] = null;
    if (!stopped) {
      const { answer, seconds } = await ask(model, pictureRequest(system, exploring));
      answers.push(answer);
      const read = readPicture(answer);
      problems.push(...read.problems.map((problem) => `Picture: ${problem}`));
      picture = read.picture;
      console.log(`\n── the picture (${seconds}s)`);
      if (picture) {
        console.log(picture.text);
        for (const line of picture.basis) console.log(`   from · ${line}`);
      } else console.log(answer.trim());
    }
    for (const problem of problems) console.log(`   ! ${problem}`);
    outcomes.push({ student: student.id, turns: exploring.turns, picture, problems, answers });
  }

  const runId = `${stamp(new Date())}-explore-${modelName.replace(/[^a-zA-Z0-9.]+/g, "-")}`;
  const outDir = join(here, "../data/runs", runId);
  await mkdir(outDir, { recursive: true });
  await writeFile(
    join(outDir, "results.json"),
    JSON.stringify({ model: model.id, student: player.id, reasoning, outcomes }, null, 2),
  );
  console.log(`\n$${spent.toFixed(3)} · ${outDir}`);
}

await main();
