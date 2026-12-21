/**
 * The pages a person reads to judge a reading run.
 *
 * For the parts test: each question's picture with the parts the model read
 * beside it, and what the paper prints where that is known.
 *
 * For the mark scheme test: the mark scheme's pages with each question's
 * strips drawn on them, then each question's piece of the mark scheme with
 * the marking points the model copied out beside it.
 *
 * The pages refer to the images where the scripts put them, so they have to
 * stay inside evals/data/runs/.
 */
import type { Strip } from "worker/src/app/cut";
import type { QuestionPart, ReadQuestion } from "worker/src/app/parts";
import type { SchemePart } from "worker/src/app/scheme";
import { findTopic, type SyllabusGroup } from "worker/src/syllabus";
import type { PageInfo } from "../cut/report";

export interface PartsResult {
  /** The folder's name under evals/data/read/. */
  paper: string;
  /** From the report's folder to the folder that holds the question pictures. */
  imagesFrom: string;
  number: string;
  file: string;
  run: number;
  seconds: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  /** The model's reply, as it came. */
  answer: string;
  /** Null when the reply could not be read, or the call failed. */
  read: ReadQuestion | null;
  /** What the paper prints, or null when that is not known. */
  printed: QuestionPart[] | null;
  error?: string;
}

export interface PartsRun {
  id: string;
  model: string;
  reasoning: string;
  results: PartsResult[];
  /** The syllabus the topics were chosen from. Runs from before step eleven have none. */
  syllabus?: SyllabusGroup[];
}

interface Call {
  answer: string;
  seconds: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  error?: string;
}

export interface SchemeQuestion extends Call {
  number: string;
  strips: Strip[];
  /** Null when the reply could not be read, or the call failed. */
  parts: SchemePart[] | null;
}

export interface SchemeResult {
  /** The folder's name under evals/data/scheme/. */
  name: string;
  imagesFrom: string;
  pages: PageInfo[];
  /** The first go: finding each question. `questions` is null when the reply could not be read. */
  cut: Call & { questions: number | null };
  questions: SchemeQuestion[];
  /** Both goes together, as a student would wait for them. */
  seconds: number;
  /** The parts the paper prints, by question number, or null when that is not known. */
  truth: Record<string, QuestionPart[]> | null;
}

export interface SchemeRun {
  id: string;
  model: string;
  reasoning: string;
  schemes: SchemeResult[];
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function hue(index: number): number {
  return (index * 67) % 360;
}

function marksOf(marks: number | null): string {
  return marks === null ? "no marks" : `${marks} ${marks === 1 ? "mark" : "marks"}`;
}

const STYLE = `
body{margin:0;padding:24px 32px 80px;background:#F6F4EE;color:#1D2026;font:15px/1.5 system-ui,sans-serif}
h1{font-size:22px;margin:0 0 4px}
h2{font-size:19px;margin:40px 0 4px;padding-top:20px;border-top:1px solid #C9C4B6}
h3{font-size:16px;font-weight:600;margin:0 0 6px}
small{font-weight:400;color:#5B606B}
summary{cursor:pointer;margin:14px 0 10px;font-weight:600}
.facts{margin:0;color:#4A4F5A}
.row{display:grid;grid-template-columns:minmax(0,560px) minmax(0,1fr);gap:24px;margin:26px 0 0;align-items:start}
.picture{background:#fff;border:1px solid #C9C4B6}
.picture img{display:block;width:100%}
.strip{position:relative;overflow:hidden;background:#fff;border:1px solid #C9C4B6}
.strip img{position:absolute;left:0;width:100%}
table{border-collapse:collapse;margin:6px 0 10px}
td,th{border:1px solid #C9C4B6;padding:3px 10px;text-align:left;background:#fff;vertical-align:top}
.differs td{background:#FBE3E0}
.same{color:#1E6B3A;font-weight:600}
.wrong{color:#A32A2A;font-weight:600}
.pages{display:flex;flex-wrap:wrap;gap:14px}
.page{margin:0;width:300px}
.page figcaption{font-size:13px;color:#5B606B;text-align:center}
.sheet{position:relative;background:#fff;border:1px solid #C9C4B6}
.sheet img{display:block;width:100%}
.box{position:absolute;left:0;right:0;border:2px solid;box-sizing:border-box}
.box span{position:absolute;left:0;top:0;color:#fff;font-size:12px;padding:0 5px}
.number{color:#fff;border-radius:3px;padding:1px 7px}
ol{margin:2px 0 12px;padding-left:22px}
pre{white-space:pre-wrap;word-break:break-word;background:#fff;border:1px solid #C9C4B6;padding:12px;font-size:12px}
`;

function page(title: string, body: string): string {
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`
  );
}

/** A topic by its name and what it is part of, or a dash for a part left without one. */
function topicName(id: string | undefined, syllabus: SyllabusGroup[]): string {
  const found = id ? findTopic(syllabus, id) : null;
  return found ? escapeHtml(`${found.name} (${found.within[0] ?? ""})`) : "—";
}

/** The parts read, one per row, each beside what the paper prints at that place, and the topic named for it. */
function partsTable(
  read: QuestionPart[],
  printed: QuestionPart[] | null,
  topics: Record<string, string>,
  syllabus: SyllabusGroup[],
): string {
  const rows = Array.from({ length: Math.max(read.length, printed?.length ?? 0) }, (_, index) => {
    const mine = read[index];
    const theirs = printed?.[index];
    const differs =
      printed !== null &&
      (mine?.label !== theirs?.label || (mine?.marks ?? null) !== (theirs?.marks ?? null));
    return (
      `<tr${differs ? ' class="differs"' : ""}><td>${mine ? escapeHtml(mine.label) : "—"}</td>` +
      `<td>${mine ? marksOf(mine.marks) : "—"}</td>` +
      (printed === null
        ? ""
        : `<td>${theirs ? escapeHtml(theirs.label) : "—"}</td><td>${theirs ? marksOf(theirs.marks) : "—"}</td>`) +
      `<td>${mine ? topicName(topics[mine.label], syllabus) : "—"}</td></tr>`
    );
  }).join("");
  return (
    `<table><tr><th colspan="2">read</th>${printed === null ? "" : `<th colspan="2">printed</th>`}<th>topic</th></tr>` +
    `${rows || `<tr><td colspan="${printed === null ? 2 : 4}">no parts</td><td>${topicName(topics[""], syllabus)}</td></tr>`}</table>`
  );
}

function isSame(read: QuestionPart[], printed: QuestionPart[]): boolean {
  return (
    read.length === printed.length &&
    read.every((part, index) => part.label === printed[index]?.label && part.marks === printed[index]?.marks)
  );
}

export function buildPartsReport(run: PartsRun): string {
  const compared = run.results.filter((result) => result.printed !== null);
  const right = compared.filter((result) => result.read && isSame(result.read.parts, result.printed ?? []));
  const cost = run.results.reduce((sum, result) => sum + (result.costUsd ?? 0), 0);
  const rows = run.results
    .map((result) => {
      const verdict =
        result.read === null
          ? `<span class="wrong">no usable reply${result.error ? `: ${escapeHtml(result.error)}` : ""}</span>`
          : result.printed === null
            ? "nothing printed to compare with: read it against the picture"
            : isSame(result.read.parts, result.printed)
              ? `<span class="same">as printed</span>`
              : `<span class="wrong">differs from the print</span>`;
      const read = result.read;
      return (
        `<section class="row"><div class="picture"><img loading="lazy" ` +
        `src="${escapeHtml(`${result.imagesFrom}/${result.file}`)}" alt="Question ${escapeHtml(result.number)}"></div>` +
        `<div><h3>${escapeHtml(result.paper)} · question ${escapeHtml(result.number)} <small>run ${result.run}</small></h3>` +
        `<p class="facts">${verdict} · ${result.seconds.toFixed(1)} s` +
        `${result.inputTokens === null ? "" : ` · ${result.inputTokens} tokens in, ${result.outputTokens ?? "?"} out`}` +
        `${result.costUsd === null ? "" : ` · $${result.costUsd.toFixed(4)}`}</p>` +
        (read
          ? `<p>Number read: <b>${read.number === null ? "none" : escapeHtml(read.number)}</b> · ` +
            `name: <b>${escapeHtml(read.title) || "none"}</b>${read.unsure ? " · the model was unsure" : ""}</p>` +
            partsTable(read.parts, result.printed, read.topics ?? {}, run.syllabus ?? [])
          : "") +
        `<details><summary>The reply as it came</summary><pre>${escapeHtml(result.answer)}</pre></details></div></section>`
      );
    })
    .join("");
  return page(
    `Parts: ${run.id}`,
    `<h1>Reading a question's parts and marks</h1>` +
      `<p class="facts">${escapeHtml(run.model)} · reasoning ${escapeHtml(run.reasoning)} · ${escapeHtml(run.id)}</p>` +
      `<p class="facts">${right.length} of ${compared.length} questions read as printed: the same parts, in order, ` +
      `with the same marks · ${run.results.length} calls · $${cost.toFixed(3)}</p>${rows}`,
  );
}

function schemePages(scheme: SchemeResult): string {
  return scheme.pages
    .map((sheet) => {
      const boxes = scheme.questions
        .flatMap((question, index) =>
          question.strips
            .filter((strip) => strip.page === sheet.page)
            .map(
              (strip) =>
                `<div class="box" style="top:${strip.from}%;height:${strip.to - strip.from}%;` +
                `border-color:hsl(${hue(index)} 70% 40%);background:hsl(${hue(index)} 70% 50% / 0.10)">` +
                `<span style="background:hsl(${hue(index)} 70% 40%)">${escapeHtml(question.number)}</span></div>`,
            ),
        )
        .join("");
      return (
        `<figure class="page"><div class="sheet">` +
        `<img loading="lazy" src="${escapeHtml(`${scheme.imagesFrom}/${sheet.file}`)}" alt="Page ${sheet.page}">` +
        `${boxes}</div><figcaption>page ${sheet.page}</figcaption></figure>`
      );
    })
    .join("");
}

function schemeQuestion(scheme: SchemeResult, question: SchemeQuestion, index: number): string {
  const strips = question.strips
    .map((strip) => {
      const sheet = scheme.pages.find((candidate) => candidate.page === strip.page);
      if (!sheet) return "";
      const share = (strip.to - strip.from) / 100;
      return (
        `<div class="strip" style="aspect-ratio:${sheet.width} / ${sheet.height * share}">` +
        `<img loading="lazy" src="${escapeHtml(`${scheme.imagesFrom}/${sheet.file}`)}" alt="" ` +
        `style="top:${(-strip.from / (strip.to - strip.from)) * 100}%"></div>`
      );
    })
    .join("");
  const printed = scheme.truth?.[question.number] ?? null;
  const parts = (question.parts ?? [])
    .map((part) => {
      const theirs = printed?.find((candidate) => candidate.label === part.label);
      const note =
        printed === null
          ? ""
          : theirs === undefined
            ? ` <span class="wrong">the paper has no such part</span>`
            : theirs.marks !== part.marks
              ? ` <span class="wrong">the paper prints ${marksOf(theirs.marks)}</span>`
              : "";
      return (
        `<p><b>${escapeHtml(part.label) || "(no parts)"}</b> · ${marksOf(part.marks)} · ` +
        `${part.points.length} ${part.points.length === 1 ? "point" : "points"}${note}</p>` +
        `<ol>${part.points.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}</ol>`
      );
    })
    .join("");
  const missing = (printed ?? []).filter(
    (part) => !(question.parts ?? []).some((read) => read.label === part.label),
  );
  return (
    `<section class="row"><div>${strips}</div><div>` +
    `<h3><span class="number" style="background:hsl(${hue(index)} 70% 40%)">${escapeHtml(question.number)}</span> ` +
    `<small>${question.seconds.toFixed(1)} s` +
    `${question.inputTokens === null ? "" : ` · ${question.inputTokens} tokens in, ${question.outputTokens ?? "?"} out`}` +
    `${question.costUsd === null ? "" : ` · $${question.costUsd.toFixed(4)}`}</small></h3>` +
    (question.parts === null
      ? `<p class="wrong">no usable reply${question.error ? `: ${escapeHtml(question.error)}` : ""}</p>`
      : parts) +
    (missing.length > 0
      ? `<p class="wrong">Parts of the paper with no marking read: ${missing.map((part) => escapeHtml(part.label)).join(", ")}</p>`
      : "") +
    `<details><summary>The reply as it came</summary><pre>${escapeHtml(question.answer)}</pre></details></div></section>`
  );
}

export function buildSchemeReport(run: SchemeRun): string {
  const schemes = run.schemes
    .map((scheme) => {
      const cost =
        (scheme.cut.costUsd ?? 0) +
        scheme.questions.reduce((sum, question) => sum + (question.costUsd ?? 0), 0);
      return (
        `<article><h2>${escapeHtml(scheme.name)}</h2>` +
        `<p class="facts">${scheme.pages.length} pages · ` +
        (scheme.cut.questions === null
          ? `the first reply could not be read${scheme.cut.error ? `: ${escapeHtml(scheme.cut.error)}` : ""}`
          : `${scheme.cut.questions} questions found in ${scheme.cut.seconds.toFixed(1)} s`) +
        ` · everything read in ${scheme.seconds.toFixed(1)} s · $${cost.toFixed(3)}</p>` +
        `<details><summary>The pages, with each question's strips drawn on them</summary>` +
        `<div class="pages">${schemePages(scheme)}</div></details>` +
        scheme.questions.map((question, index) => schemeQuestion(scheme, question, index)).join("") +
        `<details><summary>The first reply as it came</summary><pre>${escapeHtml(scheme.cut.answer)}</pre></details>` +
        `</article>`
      );
    })
    .join("");
  return page(
    `Mark schemes: ${run.id}`,
    `<h1>Reading mark schemes</h1>` +
      `<p class="facts">${escapeHtml(run.model)} · reasoning ${escapeHtml(run.reasoning)} · ${escapeHtml(run.id)}</p>` +
      `<p class="facts">On the left, a question's piece of the mark scheme as the student would see it. ` +
      `On the right, the marking points copied out of it, part by part.</p>${schemes}`,
  );
}
