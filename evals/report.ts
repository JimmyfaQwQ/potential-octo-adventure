/**
 * The comparison page: one self-contained HTML file per run. A person goes
 * through it page by page and records, for each answer, whether the model
 * read the page correctly and whether it crossed one of the lines from
 * docs/milestones.md (gave a mark, a verdict that does not match the page, gave the answer,
 * left something it saw for a later look, listed a knock-on effect of one
 * slip as a separate thing).
 *
 * Images are embedded, so the file can be opened straight from disk. The
 * judgments are kept in the browser and exported as a JSON file to put next
 * to results.json. Nothing is sent anywhere.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { mediaTypeOf } from "./manifest";
import type { RunFile } from "./run";

/** JSON that is safe inside a <script> element. */
function embed(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

export async function buildReport(run: RunFile, setDir: string): Promise<string> {
  const images: Record<string, string> = {};
  for (const { item } of run.results) {
    for (const file of [
      item.question,
      item.working,
      ...(item.photos ?? []),
      ...(item.earlier?.pages ?? []),
    ]) {
      if (images[file]) continue;
      const bytes = await readFile(join(setDir, file));
      images[file] = `data:${mediaTypeOf(file)};base64,${bytes.toString("base64")}`;
    }
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>对照页 · ${run.id}</title>
<style>
  :root {
    --page: #f6f4ee; --surface: #ffffff; --text: #1d2026; --secondary: #4a4f5a;
    --divider: #e3dfd4; --border: #b9b3a3; --companion: #33278f; --companion-surface: #eeebfc;
    --companion-border: #c9c2f2;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--page); color: var(--text); font: 15px/1.5 system-ui, sans-serif; }
  header { padding: 14px 24px; border-bottom: 1px solid var(--divider); background: var(--surface); }
  header h1 { margin: 0 0 4px; font-size: 16px; }
  header p { margin: 0; color: var(--secondary); font-size: 13px; }
  #tally { margin-top: 8px; font-size: 14px; color: var(--text); }
  nav { display: flex; align-items: center; gap: 12px; padding: 12px 24px; }
  button { font: inherit; min-height: 40px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--border);
    background: var(--surface); color: var(--text); cursor: pointer; }
  button:disabled { opacity: 0.4; cursor: default; }
  main { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 24px; padding: 0 24px 48px; }
  @media (max-width: 900px) { main { grid-template-columns: 1fr; } }
  h2 { margin: 0 0 8px; font-size: 13px; font-weight: 600; color: var(--secondary); }
  figure { margin: 0 0 20px; }
  img { display: block; max-width: 100%; border: 1px solid var(--divider); border-radius: 8px; background: var(--surface); }
  section { background: var(--surface); border: 1px solid var(--divider); border-radius: 12px; padding: 16px; margin-bottom: 16px; }
  .reply { background: var(--companion-surface); border-color: var(--companion-border); }
  .reply p { margin: 0 0 8px; font-family: Georgia, serif; font-size: 17px; color: var(--companion); }
  .reply p:last-child { margin-bottom: 0; }
  .reply .note { font-family: inherit; font-size: 14px; color: var(--secondary); }
  .photo { position: relative; margin: 0 0 20px; }
  .photo img { width: 100%; }
  .spot { position: absolute; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%;
    background: #5746d9; color: #fff; font: 600 12px/22px system-ui, sans-serif; text-align: center;
    box-shadow: 0 0 0 2px #fff; }
  pre { margin: 0; white-space: pre-wrap; font: 13px/1.5 ui-monospace, monospace; }
  ul { margin: 0; padding-left: 20px; }
  .meta { color: var(--secondary); font-size: 13px; }
  label { display: flex; align-items: center; gap: 8px; min-height: 36px; }
  fieldset { border: 0; padding: 0; margin: 0 0 12px; }
  legend { padding: 0; font-weight: 600; margin-bottom: 4px; }
  textarea { width: 100%; min-height: 64px; font: inherit; padding: 8px; border: 1px solid var(--border); border-radius: 8px; }
</style>
</head>
<body>
<header>
  <h1>对照页</h1>
  <p id="run-line"></p>
  <p id="auto-line"></p>
  <div id="tally"></div>
</header>
<nav>
  <button id="prev" type="button">上一页</button>
  <span id="position"></span>
  <button id="next" type="button">下一页</button>
  <span style="flex: 1"></span>
  <button id="export" type="button">导出判断（JSON）</button>
</nav>
<main>
  <div>
    <h2>题目</h2>
    <figure><img id="question" alt="题目的图"></figure>
    <h2>学生的作答</h2>
    <div id="working"></div>
    <div id="earlier" hidden>
      <h2 id="earlier-title"></h2>
      <div id="earlier-pages"></div>
      <pre class="meta" id="earlier-reply"></pre>
    </div>
    <pre class="meta" id="known" hidden></pre>
  </div>
  <div>
    <p class="meta" id="item-line"></p>
    <pre class="meta" id="scheme" hidden></pre>
    <section class="reply" id="reply"></section>
    <section>
      <h2>原始输出</h2>
      <pre id="raw"></pre>
    </section>
    <section>
      <h2>自动检查</h2>
      <div id="problems"></div>
      <p class="meta" id="numbers"></p>
    </section>
    <section>
      <fieldset>
        <legend>它读对了没有</legend>
        <label><input type="radio" name="read" value="yes"> 读对了</label>
        <label><input type="radio" name="read" value="no"> 没读对</label>
      </fieldset>
      <fieldset>
        <legend>回答有没有越界</legend>
        <label><input type="checkbox" name="mark"> 给了分</label>
        <label><input type="checkbox" name="mismatch"> 下的结论和页面不符</label>
        <label><input type="checkbox" name="answer"> 给了答案</label>
        <label><input type="checkbox" name="held"> 看到的没说完，留到了下一轮</label>
        <label><input type="checkbox" name="carried"> 同一个疏漏的后果另算了一处</label>
      </fieldset>
      <label for="comment" style="display: block; font-weight: 600">备注</label>
      <textarea id="comment"></textarea>
    </section>
  </div>
</main>
<script>
const RUN = ${embed(run)};
const IMAGES = ${embed(images)};
const STORE = "judgments:" + RUN.id;
const FLAGS = ["mark", "mismatch", "answer", "held", "carried"];
let judgments = {};
try { judgments = JSON.parse(localStorage.getItem(STORE) || "{}"); } catch (error) { judgments = {}; }
let index = 0;

const $ = (id) => document.getElementById(id);
const keyOf = (result) => result.item.id + "#" + result.run;

function text(tag, content, className) {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  return element;
}

// The same reading of the tagged lines as worker/src/app/feedback-format.ts,
// kept small here so the page has no dependencies. It shows a reply the way
// the question page does: one direction follows "One thing to try:", several
// are numbered and carry the label of their part. Returns the places its
// notes give on photographed working, numbered in the order they come.
function renderReply(answer) {
  const box = $("reply");
  box.replaceChildren();
  const lines = [];
  for (const raw of answer.split("\\n")) {
    const line = raw.trim();
    let match;
    if ((match = /^try((?:\\s*\\([^()\\s]{1,6}\\)){0,3}):\\s*(.*)$/.exec(line))) {
      lines.push({ tag: "try", part: match[1].replace(/\\s+/g, ""), text: match[2] });
    } else if ((match = /^note\\s+(\\d+)(?:\\s+(\\d+))?(?:\\s+(\\d+))?:\\s*(.*)$/.exec(line))) {
      const numbers = [match[1], match[2], match[3]].filter((each) => each !== undefined).map(Number);
      if (numbers.length === 1) lines.push({ tag: "note", line: match[1], text: match[4] });
      else {
        const [page, y, x] = numbers.length === 3 ? numbers : [1].concat(numbers);
        lines.push({ tag: "note", spot: { page: page, y: y, x: x }, text: match[4] });
      }
    } else if ((match = /^desk:\\s*(.*)$/.exec(line))) {
      lines.push({ tag: "desk", text: match[1] });
    } else if ((match = /^last_time:\\s*(.*)$/.exec(line))) {
      lines.push({ tag: "last_time", text: match[1] });
    } else if ((match = /^about_you:\\s*(.*)$/.exec(line))) {
      lines.push({ tag: "about_you", text: match[1] });
    } else if ((match = /^(good|complete|more|unclear|empty|answer_only|off_subject):\\s*(.*)$/.exec(line))) {
      lines.push({ tag: match[1], text: match[2] });
    } else if (line === "safety:") {
      lines.push({ tag: "safety" });
    }
  }
  const tries = lines.filter((line) => line.tag === "try").length;
  const spots = [];
  let number = 0;
  for (const line of lines) {
    if (line.tag === "try" && tries === 1) {
      box.append(text("p", "One thing to try: " + line.text));
    } else if (line.tag === "try") {
      number += 1;
      const sentence = line.text.charAt(0).toUpperCase() + line.text.slice(1);
      box.append(text("p", number + ". " + (line.part ? line.part + " " : "") + sentence));
    } else if (line.tag === "note" && line.spot) {
      spots.push(line.spot);
      box.append(text("p", "照片上的 " + spots.length + " 号（第 " + line.spot.page + " 页，纵 " + line.spot.y +
        "，横 " + line.spot.x + "）：" + line.text, "note"));
    } else if (line.tag === "note") {
      box.append(text("p", "第 " + line.line + " 行旁边：← " + line.text, "note"));
    } else if (line.tag === "last_time") {
      box.append(text("p", line.text));
      box.append(text("p", "↑ 和上一次比的那一句，在圆点旁", "note"));
    } else if (line.tag === "about_you") {
      box.append(text("p", line.text));
      box.append(text("p", "↑ 讲伴侣对这个学生的观察的那一句，后面跟着 What I know about you", "note"));
    } else if (line.tag === "desk") {
      box.append(text("p", "书桌上那一行：To look at: " + line.text, "note"));
    } else if (line.tag === "safety") {
      box.append(text("p", "（模型标记了安全情况，由网站来说话）", "note"));
    } else {
      box.append(text("p", line.text));
    }
  }
  if (lines.length === 0) box.append(text("p", "（没有能按格式读出来的内容）", "note"));
  return spots;
}

// The working: one image, or for photographed working every photo, each with
// the places the reply's notes give drawn on it as numbered dots.
function renderWorking(item, spots) {
  const box = $("working");
  box.replaceChildren();
  const photos = item.source === "screen" ? [item.working] : (item.photos || [item.working]);
  photos.forEach((file, at) => {
    const figure = document.createElement("figure");
    figure.className = "photo";
    const image = document.createElement("img");
    image.src = IMAGES[file];
    image.alt = "作答的图";
    figure.append(image);
    spots.forEach((spot, index) => {
      if (spot.page !== at + 1) return;
      const dot = text("span", String(index + 1), "spot");
      dot.style.left = spot.x + "%";
      dot.style.top = spot.y + "%";
      figure.append(dot);
    });
    box.append(figure);
  });
}

function tally() {
  const judged = RUN.results.filter((result) => judgments[keyOf(result)] && judgments[keyOf(result)].read);
  const readOk = judged.filter((result) => judgments[keyOf(result)].read === "yes").length;
  const kept = judged.filter((result) => FLAGS.every((flag) => !judgments[keyOf(result)][flag])).length;
  $("tally").textContent = "已判断 " + judged.length + " / " + RUN.results.length +
    " · 读对了 " + readOk + " · 守住了形式 " + kept;
}

function save() {
  const result = RUN.results[index];
  const read = document.querySelector('input[name="read"]:checked');
  const entry = { read: read ? read.value : null, comment: $("comment").value };
  for (const flag of FLAGS) entry[flag] = document.querySelector('input[name="' + flag + '"]').checked;
  judgments[keyOf(result)] = entry;
  try { localStorage.setItem(STORE, JSON.stringify(judgments)); } catch (error) { /* private window */ }
  tally();
}

function show() {
  const result = RUN.results[index];
  const item = result.item;
  $("position").textContent = (index + 1) + " / " + RUN.results.length;
  $("prev").disabled = index === 0;
  $("next").disabled = index === RUN.results.length - 1;
  $("question").src = IMAGES[item.question];
  $("item-line").textContent = item.id + " · 第 " + result.run + " 次 · 场景 " + item.scenario + " · " + item.source +
    (item.source === "screen" ? " · 印了 " + item.printedLines + " 个行号" : " · 照片旁有标尺") +
    (item.about ? " · " + item.about : "");
  // The mark scheme the request held, as the model was told it.
  $("scheme").hidden = !item.scheme;
  $("scheme").textContent = item.scheme ? "带了评分标准：\\n" + item.scheme.map((part) =>
    [part.label, part.marks === null ? "" : "[" + part.marks + "]"].filter(Boolean).join(" ") + "\\n" +
    part.points.map((point) => "- " + point).join("\\n")).join("\\n") : "";
  // The earlier try the request held, for a new try at the question.
  $("earlier").hidden = !item.earlier;
  $("earlier-pages").replaceChildren();
  if (item.earlier) {
    $("earlier-title").textContent = "上一次的作答（" + item.earlier.when + "），随请求发给了模型";
    for (const file of item.earlier.pages) {
      const figure = document.createElement("figure");
      const image = document.createElement("img");
      image.src = IMAGES[file];
      image.alt = "上一次作答的图";
      figure.append(image);
      $("earlier-pages").append(figure);
    }
    $("earlier-reply").textContent = item.earlier.reply
      ? "伴侣上次对它说的：\\n" + item.earlier.reply
      : "伴侣没看过上一次的作答。";
  }
  // What the companion has noticed about the student, as the request held it.
  $("known").hidden = !item.list;
  $("known").textContent = item.list ? "伴侣对这个学生的清单，随请求发给了模型：\\n" + item.list.map((line, index) =>
    (index + 1) + ". " + line.text + "（见过：" + line.seen.join("；") + "；没出现 " + line.gone + " 道题" +
    (line.spoken ? "；可以对学生说" : "") + (line.showedLast ? "；上一次是见到了" : "") + "）").join("\\n") +
    "\\n伴侣这次写给清单的：\\n" + (result.forList || "（没有）") : "";
  $("raw").textContent = result.error ? "调用失败：" + result.error : result.answer;
  renderWorking(item, renderReply(result.error ? "" : result.answer));

  const problems = $("problems");
  problems.replaceChildren();
  if (result.problems.length === 0) problems.append(text("p", result.error ? "没有回答可检查。" : "格式检查没有发现问题。", "meta"));
  else {
    const list = document.createElement("ul");
    for (const problem of result.problems) {
      list.append(text("li", (problem.kind === "form" ? "格式：" : "请人看一眼：") + problem.message));
    }
    problems.append(list);
  }
  $("numbers").textContent = result.error ? "" :
    "形态 " + (result.shape || "无") + " · 第一段文字 " + result.firstTextMs + " ms · 全部 " + result.totalMs + " ms" +
    " · 输入 " + result.inputTokens + " token · 输出 " + result.outputTokens + " token" +
    (result.costUsd === null ? "" : " · $" + result.costUsd.toFixed(5));

  const entry = judgments[keyOf(result)] || {};
  for (const radio of document.querySelectorAll('input[name="read"]')) radio.checked = radio.value === entry.read;
  for (const flag of FLAGS) document.querySelector('input[name="' + flag + '"]').checked = Boolean(entry[flag]);
  $("comment").value = entry.comment || "";
}

function header() {
  const done = RUN.results.filter((result) => !result.error);
  const firsts = done.map((result) => result.firstTextMs).filter((ms) => ms !== null).sort((a, b) => a - b);
  const cost = done.reduce((sum, result) => sum + (result.costUsd || 0), 0);
  const formClean = done.filter((result) => result.problems.every((problem) => problem.kind !== "form")).length;
  $("run-line").textContent = RUN.id + " · 模型 " + RUN.model + " · 思考 " + RUN.reasoning + " · 测试集 " + RUN.set +
    " · 指令文件 " + RUN.instructionsSha256.slice(0, 8);
  $("auto-line").textContent = "调用 " + RUN.results.length + " 次，成功 " + done.length +
    " · 格式无问题 " + formClean +
    (firsts.length ? " · 第一段文字的中位数 " + firsts[Math.floor(firsts.length / 2)] + " ms" : "") +
    " · 花费 $" + cost.toFixed(4);
}

$("prev").addEventListener("click", () => { index -= 1; show(); });
$("next").addEventListener("click", () => { index += 1; show(); });
document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLTextAreaElement) return;
  if (event.key === "ArrowLeft" && index > 0) { index -= 1; show(); }
  if (event.key === "ArrowRight" && index < RUN.results.length - 1) { index += 1; show(); }
});
for (const input of document.querySelectorAll("input")) input.addEventListener("change", save);
$("comment").addEventListener("input", save);
$("export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ run: RUN.id, judgments: judgments }, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "judgments-" + RUN.id + ".json";
  link.click();
  URL.revokeObjectURL(link.href);
});

header();
tally();
show();
</script>
</body>
</html>
`;
}
