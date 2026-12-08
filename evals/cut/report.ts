/**
 * The page a person reads to judge a cutting run: for each paper, its pages
 * with the strips drawn on them, and each question as the student would see
 * it, the strips stacked. Beside each question are two buttons, "Cut right"
 * and "Cut wrong". The judgements are kept in this browser, under the run's
 * name, and the count at the top of each paper follows them.
 *
 * The page refers to the page images where pages.py put them, so it has to
 * stay inside evals/data/runs/.
 */
import type { Cut } from "worker/src/app/cut";

export interface PageInfo {
  page: number;
  file: string;
  ruled: string;
  width: number;
  height: number;
}

export interface PaperResult {
  /** The folder's name under evals/data/cut/. */
  name: string;
  /** From the report's folder to the folder that holds the page images. */
  imagesFrom: string;
  pages: PageInfo[];
  run: number;
  seconds: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  /** The model's reply, as it came. */
  answer: string;
  /** Null when the reply could not be read, or the call failed. */
  cut: Cut | null;
  error?: string;
}

export interface CutRun {
  id: string;
  model: string;
  reasoning: string;
  papers: PaperResult[];
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** A colour for the nth question, far enough from its neighbours to tell strips apart. */
function hue(index: number): number {
  return (index * 67) % 360;
}

function pagesOf(paper: PaperResult): string {
  const questions = paper.cut?.questions ?? [];
  return paper.pages
    .map((page) => {
      const boxes = questions
        .flatMap((question, index) =>
          question.strips
            .filter((strip) => strip.page === page.page)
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
        `<img loading="lazy" src="${escapeHtml(`${paper.imagesFrom}/${page.file}`)}" alt="Page ${page.page}">` +
        `${boxes}</div><figcaption>page ${page.page}</figcaption></figure>`
      );
    })
    .join("");
}

function questionsOf(paper: PaperResult, runId: string): string {
  const questions = paper.cut?.questions ?? [];
  return questions
    .map((question, index) => {
      const strips = question.strips
        .map((strip) => {
          const page = paper.pages.find((candidate) => candidate.page === strip.page);
          if (!page) return "";
          const share = (strip.to - strip.from) / 100;
          return (
            `<div class="strip" style="aspect-ratio:${page.width} / ${page.height * share}">` +
            `<img loading="lazy" src="${escapeHtml(`${paper.imagesFrom}/${page.file}`)}" alt="" ` +
            `style="top:${(-strip.from / (strip.to - strip.from)) * 100}%"></div>` +
            `<p class="where">page ${strip.page}, marks ${strip.from} to ${strip.to}</p>`
          );
        })
        .join("");
      const pages = [...new Set(question.strips.map((strip) => strip.page))];
      const where = pages.length === 1 ? `page ${pages[0]}` : `pages ${pages[0]}–${pages.at(-1)}`;
      const key = `cut:${runId}:${paper.name}:${paper.run}:${index}`;
      return (
        `<section class="question" data-key="${escapeHtml(key)}">` +
        `<h3><span class="number" style="background:hsl(${hue(index)} 70% 40%)">${escapeHtml(question.number)}</span> ` +
        `${escapeHtml(question.words)}… <small>${question.marks === null ? "no marks read" : `${question.marks} marks`} · ${where}` +
        `${question.unsure ? " · unsure whether this and the one before are one question" : ""}</small></h3>` +
        `<p class="judge"><button type="button" data-verdict="right">Cut right</button> ` +
        `<button type="button" data-verdict="wrong">Cut wrong</button></p>` +
        `${strips}</section>`
      );
    })
    .join("");
}

function paperOf(paper: PaperResult, runId: string): string {
  const cost = paper.costUsd === null ? "cost unknown" : `$${paper.costUsd.toFixed(3)}`;
  const tokens =
    paper.inputTokens === null ? "" : ` · ${paper.inputTokens} tokens in, ${paper.outputTokens ?? "?"} out`;
  const found = paper.cut
    ? `${paper.cut.questions.length} questions found` +
      (paper.cut.dropped > 0 ? `, ${paper.cut.dropped} more listed but unusable` : "")
    : `the reply could not be read${paper.error ? `: ${escapeHtml(paper.error)}` : ""}`;
  return (
    `<article class="paper" data-paper>` +
    `<h2>${escapeHtml(paper.name)} <small>run ${paper.run}</small></h2>` +
    `<p class="facts">${paper.pages.length} pages · ${found} · ${paper.seconds.toFixed(1)} s${tokens} · ${cost}` +
    ` · <span class="tally"></span></p>` +
    `<details open><summary>The pages, with the strips drawn on them</summary><div class="pages">${pagesOf(paper)}</div></details>` +
    `<details open><summary>Each question as the student would see it</summary>${questionsOf(paper, runId)}</details>` +
    `<details><summary>The reply as it came</summary><pre>${escapeHtml(paper.answer)}</pre></details>` +
    `</article>`
  );
}

const STYLE = `
body{margin:0;padding:24px 32px 80px;background:#F6F4EE;color:#1D2026;font:15px/1.5 system-ui,sans-serif}
h1{font-size:22px;margin:0 0 4px}
h2{font-size:19px;margin:40px 0 4px;padding-top:20px;border-top:1px solid #C9C4B6}
h3{font-size:16px;font-weight:600;margin:0 0 6px}
small{font-weight:400;color:#5B606B}
summary{cursor:pointer;margin:14px 0 10px;font-weight:600}
.facts{margin:0;color:#4A4F5A}
.pages{display:flex;flex-wrap:wrap;gap:14px}
.page{margin:0;width:250px}
.page figcaption{font-size:13px;color:#5B606B;text-align:center}
.sheet{position:relative;background:#fff;border:1px solid #C9C4B6}
.sheet img{display:block;width:100%}
.box{position:absolute;left:0;right:0;border:2px solid;box-sizing:border-box}
.box span{position:absolute;left:0;top:0;color:#fff;font-size:12px;padding:0 5px}
.question{margin:26px 0 0;max-width:700px}
.number{color:#fff;border-radius:3px;padding:1px 7px}
.strip{position:relative;overflow:hidden;background:#fff;border:1px solid #C9C4B6}
.strip img{position:absolute;left:0;width:100%}
.where{margin:2px 0 8px;font-size:12px;color:#5B606B}
.judge{margin:0 0 8px}
button{font:inherit;padding:4px 12px;border:1px solid #8B8FA0;border-radius:6px;background:#fff;cursor:pointer}
button[aria-pressed="true"][data-verdict="right"]{background:#1E6B3A;border-color:#1E6B3A;color:#fff}
button[aria-pressed="true"][data-verdict="wrong"]{background:#A32A2A;border-color:#A32A2A;color:#fff}
pre{white-space:pre-wrap;word-break:break-word;background:#fff;border:1px solid #C9C4B6;padding:12px;font-size:12px}
`;

/** Runs in the report: remembers each judgement in this browser and keeps the counts. */
const SCRIPT = `
function read(key){try{return localStorage.getItem(key)}catch{return null}}
function write(key,value){try{value===null?localStorage.removeItem(key):localStorage.setItem(key,value)}catch{}}
function show(question){
  const verdict=read(question.dataset.key);
  for(const button of question.querySelectorAll("button"))button.setAttribute("aria-pressed",String(button.dataset.verdict===verdict));
}
function tally(paper){
  const questions=[...paper.querySelectorAll(".question")];
  const verdicts=questions.map((question)=>read(question.dataset.key));
  const right=verdicts.filter((verdict)=>verdict==="right").length;
  const judged=verdicts.filter((verdict)=>verdict!==null).length;
  paper.querySelector(".tally").textContent=judged===0?"not judged yet":right+" of "+judged+" judged were cut right ("+(questions.length-judged)+" still to judge)";
}
for(const paper of document.querySelectorAll("[data-paper]")){
  for(const question of paper.querySelectorAll(".question")){
    show(question);
    for(const button of question.querySelectorAll("button"))button.addEventListener("click",()=>{
      write(question.dataset.key,read(question.dataset.key)===button.dataset.verdict?null:button.dataset.verdict);
      show(question);tally(paper);
    });
  }
  tally(paper);
}
`;

export function buildCutReport(run: CutRun): string {
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>Cutting: ${escapeHtml(run.id)}</title><style>${STYLE}</style></head><body>` +
    `<h1>Cutting papers into questions</h1>` +
    `<p class="facts">${escapeHtml(run.model)} · reasoning ${escapeHtml(run.reasoning)} · ${escapeHtml(run.id)}</p>` +
    `<p class="facts">A question is cut right when its strips hold all of it and nothing of another question, and no cut goes through text or a diagram.</p>` +
    run.papers.map((paper) => paperOf(paper, run.id)).join("") +
    `<script>${SCRIPT}</script></body></html>`
  );
}
