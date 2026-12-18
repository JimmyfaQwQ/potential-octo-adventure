import type { Gathered, NoticingRun, StudentRun } from "./gather";
import type { LooksFile } from "./looks";
import type { Student } from "./students";

/**
 * The page a person reads after a run of gather.ts: for each made-up
 * student, the habits planted in their tries, the list that was gathered,
 * which tries each line has as its evidence, and under that every try with
 * what the companion said about it and what the model made of it.
 */

const asText = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STYLE = `
body { font: 15px/1.5 system-ui, sans-serif; color: #1D2026; background: #F6F4EE; margin: 0; padding: 24px 32px 80px; }
h1 { font-size: 22px; margin: 0 0 4px; }
h2 { font-size: 18px; margin: 40px 0 4px; }
h3 { font-size: 15px; margin: 24px 0 6px; }
p { margin: 0 0 8px; max-width: 900px; }
.meta { color: #636878; }
table { border-collapse: collapse; margin: 8px 0 16px; background: #FFFFFF; }
th, td { border: 1px solid #E3DFD4; padding: 6px 10px; text-align: left; vertical-align: top; }
th { background: #FBFAF6; font-weight: 600; }
.ok { color: #2E6B3F; } .bad { color: #A23B2A; } .quiet { color: #636878; }
pre { white-space: pre-wrap; margin: 0; font: 13px/1.45 ui-monospace, monospace; }
details { margin: 4px 0; } summary { cursor: pointer; }
.try { background: #FFFFFF; border: 1px solid #E3DFD4; border-radius: 8px; padding: 10px 14px; margin: 8px 0; max-width: 1000px; }
`;

function evidenceCell(line: Gathered, kind: "seen" | "gone"): string {
  return line.evidence
    .filter((entry) => entry.kind === kind)
    .map((entry) => `<b>${asText(entry.tryId)}</b> ${asText(entry.what)}`)
    .join("<br>");
}

function studentRun(run: StudentRun, student: Student, looks: LooksFile): string {
  const habitOf = new Map(run.habits.flatMap((entry) => (entry.line === null ? [] : [[entry.line, entry]])));
  const habitRows = run.habits
    .map((entry) => {
      const found = entry.line === null ? '<span class="bad">no line</span>' : `line ${entry.line + 1}`;
      const seen = `${entry.hits.length} of ${entry.habit.seen.length}`;
      const gone =
        entry.habit.gone.length === 0 ? "" : `${entry.goneHits.length} of ${entry.habit.gone.length}`;
      const wrong = [...entry.wrong, ...entry.goneWrong.map((id) => `${id} (gone)`)].join(", ");
      return (
        `<tr><td>${asText(entry.habit.id)}<br><span class="quiet">${asText(entry.habit.what)}</span></td>` +
        `<td>${found}${entry.shown ? "" : ' <span class="bad">not shown</span>'}</td>` +
        `<td>${seen}<br><span class="quiet">${asText(entry.habit.seen.join(", "))}</span></td>` +
        `<td>${gone}<br><span class="quiet">${asText(entry.habit.gone.join(", "))}</span></td>` +
        `<td class="${wrong ? "bad" : ""}">${asText(wrong)}</td>` +
        `<td>${entry.alsoIn.map((index) => `line ${index + 1}`).join(", ")}</td></tr>`
      );
    })
    .join("");
  const listRows = run.list
    .map((line, index) => {
      const habit = habitOf.get(index);
      const unplanted = run.unplanted.find((entry) => entry.line === index);
      const what = habit
        ? `<span class="ok">${asText(habit.habit.id)}</span>`
        : unplanted?.shown
          ? '<span class="bad">not planted, shown</span>'
          : '<span class="quiet">not planted, not shown</span>';
      return (
        `<tr><td>${index + 1}</td><td>${asText(line.text)}</td><td>${what}</td>` +
        `<td>${evidenceCell(line, "seen")}</td><td>${evidenceCell(line, "gone")}</td></tr>`
      );
    })
    .join("");
  const tries = run.steps
    .map((step) => {
      const entry = student.tries.find((other) => other.id === step.tryId);
      const once = student.once.find((other) => other.try === step.tryId);
      const planted = student.habits
        .flatMap((habit) =>
          habit.seen.includes(step.tryId)
            ? [`${habit.id}: seen`]
            : habit.gone.includes(step.tryId)
              ? [`${habit.id}: gone`]
              : [],
        )
        .concat(once ? [`once: ${once.what}`] : [])
        .join(" · ");
      const replies = (looks.replies[step.tryId] ?? [])
        .map(
          (reply, index) =>
            `<details><summary>look ${index + 1}</summary><pre>${asText(reply)}</pre></details>`,
        )
        .join("");
      const lines = (entry?.looks ?? [])
        .map(
          (look, index) =>
            `<span class="quiet">page at look ${index + 1}:</span> ${asText(look.lines.join(" / "))}`,
        )
        .join("<br>");
      return (
        `<div class="try"><b>${asText(step.tryId)}</b> ${asText(entry?.title ?? "")} ` +
        `<span class="quiet">· ${asText(entry?.day ?? "")} · ${asText(entry?.ending ?? "")}${planted ? ` · planted: ${asText(planted)}` : ""}</span>` +
        `<br>${lines}${replies}` +
        `<pre class="${step.error || step.noticed.unknown.length > 0 ? "bad" : ""}">${asText(step.error ?? step.answer)}</pre>` +
        `<details><summary>what was sent</summary><pre>${asText(step.sent)}</pre></details></div>`
      );
    })
    .join("");
  return (
    `<h3>${asText(student.id)}, run ${run.run}</h3>` +
    (run.habits.length > 0
      ? `<table><tr><th>planted</th><th>found as</th><th>seen</th><th>gone</th><th>tries that are not its own</th><th>also in</th></tr>${habitRows}</table>`
      : '<p class="quiet">No habit is planted in this student.</p>') +
    `<table><tr><th>#</th><th>the line</th><th>is</th><th>seen in</th><th>gone in</th></tr>${listRows}</table>` +
    `<details><summary>the tries, one by one</summary>${tries}</details>`
  );
}

export function buildNoticingReport(file: NoticingRun, students: Student[], looks: LooksFile): string {
  const sections = students
    .filter((student) => file.runs.some((run) => run.student === student.id))
    .map((student) => {
      const runs = file.runs
        .filter((run) => run.student === student.id)
        .sort((a, b) => a.run - b.run)
        .map((run) => studentRun(run, student, looks))
        .join("");
      return `<h2>${asText(student.id)}</h2><p>${asText(student.about)}</p>${runs}`;
    })
    .join("");
  const steps = file.runs.flatMap((run) => run.steps);
  const cost = steps.reduce((sum, step) => sum + (step.costUsd ?? 0), 0);
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${asText(file.id)}</title>` +
    `<style>${STYLE}</style></head><body><h1>What was noticed</h1>` +
    `<p class="meta">${asText(file.model)} · reasoning ${asText(file.reasoning)} · ` +
    `${file.pictures ? "words and pictures" : "words only"} · replies by ${asText(file.looksModel)} · ` +
    `${steps.length} calls · $${cost.toFixed(4)} · ${asText(file.startedAt)}</p>` +
    `<p>A line is shown to the student once it has been seen in two questions. "Found as" is the line that shares ` +
    `the most tries with a planted habit; read its sentence to see whether it says the habit.</p>` +
    `${sections}</body></html>\n`
  );
}
