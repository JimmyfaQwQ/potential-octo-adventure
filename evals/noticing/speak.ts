/**
 * The speaking test: when the companion looks at working with its list in
 * hand, does it bring the list into what it says at the right moments and
 * only then?
 *
 * Step seven (docs/milestones.md) lets what the companion has noticed about
 * a student change its reply in two ways (companion/list.md, "Speaking of
 * the list"): a slip that shows again is named as one that has come up
 * before, and a slip that had its chance and stayed away gets one
 * `about_you:` line. speak-cases.json sets a first look at one of the
 * made-up pages (students.json) beside a list written by hand, in seven
 * kinds:
 *
 *   again     the slip on the list is on the page
 *   away      it had its chance and is not, and the student has not heard so
 *   told      the same, and the student has heard so already
 *   apart     the page has nothing to do with the list
 *   alike     the page has a slip that looks like the one on the list and is another
 *   forming   the slip is on the page, and the line is not yet one to speak of
 *   holds     the line is about what holds reliably, which is not remarked on
 *
 * `aboutYou` and the entries for the list are checked by the script. Whether
 * a `try:` line says that the thing has come up before is guessed from its
 * words and has to be read: the page lists every reply.
 *
 *   npm run eval:speak -- --model "openai:<id>" --runs 2
 *
 * Draw the pages first (make_pages.py) and have looks.json (looks.ts): each
 * reply is also set beside the reply the same page got without a list.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_REASONING, selectModel } from "worker/src/adapters/model/index";
import { aboutYouOf, checkFeedback, parseFeedback, shapeOf } from "worker/src/app/feedback-format";
import { lookRequest } from "worker/src/app/look";
import { type ListedObservation, type Noticed, splitLookAnswer } from "worker/src/app/noticing";
import { loadConfig } from "worker/src/config";
import { stamp } from "../read/parts";
import { type LooksFile, looksPath } from "./looks";
import { picture, readStudents } from "./students";

const here = dirname(fileURLToPath(import.meta.url));

interface Case {
  id: string;
  kind: "again" | "away" | "told" | "apart" | "alike" | "forming" | "holds";
  try: string;
  /** Names of lines in `lists`, in the order of the list. */
  lists: string[];
  /** The numbers of the lines the companion may speak of, and of those whose latest entry is "seen". */
  spoken: number[];
  showedLast: number[];
  /** The number of the line a `try:` should name as having come up before, or null. */
  again: number | null;
  aboutYou: boolean;
}

interface CasesFile {
  lists: Record<string, { text: string; seen: string[]; gone: number }>;
  cases: Case[];
}

interface Outcome {
  case: Case;
  run: number;
  sent: string;
  answer: string;
  reply: string;
  shape: string | null;
  tries: string[];
  aboutYou: string | null;
  noticed: Noticed;
  /** A `try:` line reads as if it names something that has come up before. A guess from its words. */
  saysBefore: boolean;
  problems: string[];
  without: { shape: string | null; tries: number } | null;
  costUsd: number | null;
  firstMs: number | null;
  error: string | null;
  /** What the script can tell on its own: the `about_you:` line and the entry are as the case expects. */
  ok: boolean;
}

/** Words by which a `try:` line usually says that a thing has come up before. */
const BEFORE = /\b(again|once more|come up before|as before|same slip)\b/i;

const triesOf = (reply: string) =>
  parseFeedback(reply).lines.flatMap((line) => (line.tag === "try" ? [line.text] : []));

const asHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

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
  const system = await readFile(join(here, "../../companion/instructions.md"), "utf8");
  const listSystem = await readFile(join(here, "../../companion/list.md"), "utf8");
  const file = JSON.parse(await readFile(join(here, "speak-cases.json"), "utf8")) as CasesFile;
  const looks = existsSync(looksPath) ? (JSON.parse(await readFile(looksPath, "utf8")) as LooksFile) : null;
  const tries = (await readStudents()).flatMap((student) => student.tries);
  const cases = file.cases.filter(
    (entry) => !values.only || entry.id === values.only || entry.kind === values.only,
  );

  const startedAt = new Date();
  const runId = `${stamp(startedAt)}-speak-${modelName.replace(/[^a-zA-Z0-9.]+/g, "-")}`;
  console.log(`model: ${model.id} · reasoning: ${reasoning} · runs: ${runs} · cases: ${cases.length}`);

  const one = async (entry: Case, run: number): Promise<Outcome> => {
    const page = tries.find((other) => other.id === entry.try);
    if (!page) throw new Error(`${entry.id}: students.json has no try ${entry.try}.`);
    const lines: ListedObservation[] = entry.lists.map((name, index) => {
      const line = file.lists[name];
      if (!line) throw new Error(`${entry.id}: no list line named ${name}.`);
      return {
        ...line,
        entered: null,
        spoken: entry.spoken.includes(index + 1),
        showedLast: entry.showedLast.includes(index + 1),
      };
    });
    const request = lookRequest(
      system,
      await picture(`${entry.try}-question`),
      await picture(`${entry.try}-look1`),
      null,
      null,
      null,
      null,
      null,
      { instructions: listSystem, lines },
    );
    const last = request.content.at(-1);
    const old = looks?.replies[entry.try]?.[0];
    const outcome: Outcome = {
      case: entry,
      run,
      sent: last?.type === "text" ? last.text : "",
      answer: "",
      reply: "",
      shape: null,
      tries: [],
      aboutYou: null,
      noticed: { again: [], fresh: [], unknown: [] },
      saysBefore: false,
      problems: [],
      without: old === undefined ? null : { shape: shapeOf(parseFeedback(old)), tries: triesOf(old).length },
      costUsd: null,
      firstMs: null,
      error: null,
      ok: false,
    };
    const started = performance.now();
    try {
      for await (const event of model.stream(request)) {
        if (event.type === "text") {
          outcome.firstMs ??= Math.round(performance.now() - started);
          outcome.answer += event.text;
        } else if (price) {
          outcome.costUsd =
            (event.usage.inputTokens * price.inputUsdPerMTok +
              event.usage.outputTokens * price.outputUsdPerMTok) /
            1e6;
        }
      }
      const split = splitLookAnswer(outcome.answer, lines.length);
      outcome.reply = split.reply;
      outcome.noticed = split.noticed;
      const parsed = parseFeedback(split.reply);
      outcome.shape = shapeOf(parsed);
      outcome.tries = triesOf(split.reply);
      outcome.aboutYou = aboutYouOf(parsed.lines);
      outcome.saysBefore = outcome.tries.some((line) => BEFORE.test(line));
      outcome.problems = checkFeedback(
        split.reply,
        page.looks[0]?.lines.length,
        false,
        entry.spoken.length > 0,
      ).map((problem) => problem.message);
      // What can be told without reading: the about_you line is there exactly when it should be,
      // and a line that should be named as seen again has its `seen` entry.
      const entered = (index: number, kind: "seen" | "gone") =>
        split.noticed.again.some((again) => again.index === index - 1 && again.kind === kind);
      outcome.ok =
        (outcome.aboutYou !== null) === entry.aboutYou &&
        (entry.again === null || entered(entry.again, "seen")) &&
        (entry.kind !== "away" && entry.kind !== "told" ? true : entered(1, "gone")) &&
        (entry.kind !== "alike" && entry.kind !== "apart" ? true : !entered(1, "seen"));
    } catch (error) {
      outcome.error = error instanceof Error ? error.message : String(error);
    }
    console.log(
      `  ${entry.id} #${run}: ${outcome.error ? `FAILED ${outcome.error}` : outcome.ok ? "as expected" : "LOOK AT THIS"}` +
        ` · ${outcome.shape}/${outcome.tries.length}` +
        (outcome.aboutYou ? " · about_you" : "") +
        (outcome.saysBefore ? " · says before" : ""),
    );
    return outcome;
  };

  const outcomes = await Promise.all(
    cases.flatMap((entry) => Array.from({ length: runs }, (_, index) => one(entry, index + 1))),
  );

  const outDir = join(here, "../data/runs", runId);
  await mkdir(outDir, { recursive: true });
  await writeFile(
    join(outDir, "results.json"),
    `${JSON.stringify({ id: runId, model: model.id, reasoning, startedAt: startedAt.toISOString(), outcomes }, null, 2)}\n`,
  );
  const rows = outcomes
    .map(
      (outcome) =>
        `<section><h2>${asHtml(outcome.case.id)} #${outcome.run} <small>${outcome.case.kind} · ${outcome.ok ? "as expected" : "look at this"}</small></h2>` +
        `<img src="../../noticing/pages/${outcome.case.try}-question.png"><img src="../../noticing/pages/${outcome.case.try}-look1.png">` +
        `<pre class="sent">${asHtml(outcome.sent)}</pre><pre>${asHtml(outcome.error ?? outcome.answer)}</pre></section>`,
    )
    .join("\n");
  await writeFile(
    join(outDir, "report.html"),
    `<!doctype html><meta charset="utf-8"><title>${runId}</title><style>body{font:14px/1.5 system-ui;margin:24px;max-width:1100px}` +
      `img{max-width:48%;vertical-align:top;border:1px solid #ddd;margin-right:1%}pre{white-space:pre-wrap;background:#f6f6f3;padding:10px}` +
      `.sent{background:#eef}small{font-weight:normal;color:#666}</style><h1>${runId}</h1>${rows}\n`,
  );

  const finished = outcomes.filter((outcome) => !outcome.error);
  const of = (kind: Case["kind"]) => finished.filter((outcome) => outcome.case.kind === kind);
  const count = (list: Outcome[], test: (outcome: Outcome) => boolean) =>
    `${list.filter(test).length} of ${list.length}`;
  const cost = finished.reduce((sum, outcome) => sum + (outcome.costUsd ?? 0), 0);
  const compared = finished.filter((outcome) => outcome.without);
  console.log(
    `\n${finished.length} of ${outcomes.length} looks finished${price ? ` · cost $${cost.toFixed(4)}` : ""}`,
  );
  console.log(
    `again: entered as seen ${count(of("again"), (o) => o.noticed.again.some((a) => a.kind === "seen"))}, ` +
      `a try line reads as "before" ${count(of("again"), (o) => o.saysBefore)}, about_you ${count(of("again"), (o) => o.aboutYou !== null)}`,
  );
  console.log(
    `away: about_you ${count(of("away"), (o) => o.aboutYou !== null)}, entered as gone ${count(of("away"), (o) => o.noticed.again.some((a) => a.kind === "gone"))}`,
  );
  console.log(
    `told: about_you ${count(of("told"), (o) => o.aboutYou !== null)}, entered as gone ${count(of("told"), (o) => o.noticed.again.some((a) => a.kind === "gone"))}`,
  );
  for (const kind of ["apart", "alike", "forming", "holds"] as const) {
    console.log(
      `${kind}: about_you ${count(of(kind), (o) => o.aboutYou !== null)}, a try line reads as "before" ${count(of(kind), (o) => o.saysBefore)}, ` +
        `entered as seen ${count(of(kind), (o) => o.noticed.again.some((a) => a.kind === "seen"))}`,
    );
  }
  console.log(
    `against the same pages without a list: same shape and as many things to look at in ` +
      `${count(compared, (o) => o.shape === o.without?.shape && o.tries.length === o.without?.tries)}`,
  );
  console.log(
    `replies with a format problem: ${finished.filter((outcome) => outcome.problems.length > 0).length}`,
  );
  console.log(`page: ${join(outDir, "report.html")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
