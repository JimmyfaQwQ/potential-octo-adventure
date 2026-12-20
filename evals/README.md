# 模型测试

第零步：模型行不行。这里有四样东西，后面几节是各个实验。

| 文件 | 是什么 |
|---|---|
| `plan.json` | 评测计划：场景和断言，哪些由程序判、哪些由人判 |
| `run.ts` | 把一个测试集里的每一页发给指定的模型，记下回答、耗时、花费 |
| `report.ts` | 生成对照页，一页一页看 |
| `samples/` | 自编的样例页，用来把流程跑通，不是真手写 |

伴侣的指令文件在仓库顶层的 `companion/instructions.md`。回答的格式由 `worker/src/app/feedback-format.ts` 解析和检查。

## 测试数据不进仓库

真实的测试集放在 `evals/data/`。里面是真实学生的作答和题目照片，已经在 `.gitignore` 里，不要提交，也不要贴进 issue 或 PR。每次运行的结果写在 `evals/data/runs/` 下，同样不进仓库。

## 怎么跑

```bash
npm run eval -- --model fake
```

```bash
npm run eval -- --set data --runs 3
```

- `--model`：不写就用 `worker/.dev.vars` 里的 `MODEL`。`fake` 不联网、不要 key。
- `--set`：测试集的文件夹名，相对 `evals/`。不写就是 `samples`。
- `--runs`：每一页跑几次。模型每次的回答不一样，多跑几次能看出稳不稳。
- `--reasoning`：`none`、`low`（默认）、`medium`、`high`。
- `--only <id>`：只跑一页；写场景的编号（比如 `S21`）就跑这个场景的所有页。

密钥从 `worker/.dev.vars` 读，不出现在命令行里。跑完会打印对照页的路径，用浏览器打开那个 `report.html`。

## 测试集的格式

一个文件夹，里面是图片和一个 `manifest.json`：

```json
{
  "items": [
    {
      "id": "incline-photo-1",
      "scenario": "S5",
      "question": "incline-question.jpg",
      "working": "incline-photo-1.jpg",
      "source": "photo",
      "printedLines": 0,
      "about": "方格纸，单位没换算"
    }
  ]
}
```

| 字段 | 填什么 |
|---|---|
| `id` | 这一页的短名字，测试集里不重复 |
| `scenario` | 属于 `plan.json` 里的哪个场景 |
| `question` | 题目图片的文件名。几页作答可以共用同一张题目图 |
| `working` | 一页作答的图片文件名。一页一条 |
| `photos` | 可以不填。作答拍成了几页时，按顺序列出这几页的文件名：`["p1.jpg", "p2.jpg"]`，`working` 填第一页。会像产品里那样把每一页都发给模型 |
| `source` | `photo`（拍的纸）、`tablet`（平板笔记应用导出的图）、`screen`（在本产品的画布上写的） |
| `printedLines` | 作答图左边印了几个行号。照片和平板导出的图填 `0`，发给模型的是它们旁边画了标尺的副本，见下面“拍的作答” |
| `parts`、`current` | 可以不填。这道题的小问和分值，以及学生现在在做哪一问，照网站读出来的样子写：`[{"label": "(a)", "marks": 3}]`、`"(a)"` |
| `scheme` | 可以不填。这道题的评分标准，按小问列出给分点，照网站从学生带来的评分标准里读出来的样子写：`[{"label": "(a)", "marks": 3, "points": ["…", "…"]}]`。填了就会像产品里那样随请求发给模型，对照页上也会列出来 |
| `earlier` | 可以不填。学生再试一次这道题时，上一次的作答，照网站发的样子写：`{"when": "on Tuesday", "pages": ["incline-slip-plain.png"], "reply": "good: …\ntry: …"}`。`pages` 是上一次那一页的图（屏幕上写的不带行号，拍的不带标尺），`reply` 是伴侣上次对它说的话，没看过就不填。填了就会像产品里那样随请求发给模型，对照页上也会列出来 |
| `known` | 可以不填。学生再试一次这道题时，伴侣对这个学生已有的、这道题也是出处之一的观察，照网站发的样子写：`[{"text": "Units tend to slip when the numbers go in.", "here": "the 85 went in as centimetres"}]`。`here` 是这道题上一次作答里看到的。填了就会随请求发给模型，对照页上也会列出来 |
| `about` | 给看对照页的人的一句说明，不会发给模型 |
| `numbersLeft` | 可以不填。只差算数的页面，网站让伴侣怎么回：`"next"`（这个学生可以去下一问）或 `"finish"`（请他算到底）。不填时请求里没有这一行。 |

图片只收 `.jpg`、`.png`、`.webp`。iPhone 的 HEIC 和 PDF 要先转。

## 收集的时候

- 二三十页，尽量覆盖 `plan.json` 的 `scenarios` 里列的各种场景。
- 照片和平板上写的都要有。
- 一项是一道大题和学生为它写的一整页作答，几个小问写在同一页上，和学生在产品里给伴侣看的一样。
- 题目和作答分开拍：一张图只有题目，一张图只有一页作答。
- 作答图里不要有学生的名字、学校、学号。有的话先裁掉或涂掉。
- `S1` 到 `S4` 要的是印了行号的页，由本产品的画布导出（`/dev/ink`）；照片和平板导出的图归到其余场景。

## 拍的作答

学生在纸上做、把作答拍下来时，伴侣靠照片旁边的两条标尺说位置：左边一条从上到下 0 到 100，上边一条从左到右 0 到 100。批注写成 `note 1 46 47:`，是第 1 页、纵向 46、横向 47。标尺是产品在浏览器里画的（`web/src/bring/ruler.ts`）；评测用下面这条命令给测试集里的照片画同样的标尺，在每张照片旁边生成一份 `<名字>-ruled.jpg`：

```bash
uv run --no-project --with pillow python -I evals/photos/rule.py evals/data/<测试集>/<照片>.jpg
```

`source` 是 `photo` 或 `tablet` 的项，`run.ts` 发给模型的就是这份带标尺的副本，没有会报错。对照页把每条批注给的位置画成照片上的一个编号圆点，人看它是不是落在批注说的那个字上（`plan.json` 的 A24）。

标尺画在照片外面。切题用的那种标尺每隔五格有一条线穿过整页，线压在手写的字上会让伴侣多说、读错（2026-12-14 量的，数字在提交 `c3fc6e5` 的说明里），所以两种标尺不要混用。

## 行号实验

伴侣的批注靠印在每行左边的行号来指位置。`line-numbers/` 里的实验量的是模型能不能分清哪个行号在哪一行旁边。

```bash
npm run dev
```

```bash
uv run --no-project --with playwright==1.65.2 python evals/line-numbers/make_pages.py
```

```bash
npm run eval:lines -- --runs 3
```

第一条起本地的开发服务器，第二条在另一个终端里用产品自己的聚行和出图代码生成五页内容已知的页面（存在 `evals/data/line-numbers/`），第三条让模型把每个行号和那一行的字抄出来，和原文对。页面上的字是手写字体排的，不是真手写。

## 切题实验

第二步让学生带整张卷子来，靠模型说出每道题在哪几页的哪一段。`cut/` 里的实验量的是它切得对不对。

```bash
uv run --no-project --with pypdfium2 --with pillow python -I evals/cut/pages.py <卷子.pdf 或一个照片文件夹> evals/data/cut/<短名字>
```

```bash
npm run eval:cut -- --set data/cut/<短名字> --model "openai:<model id>"
```

第一条把卷子出成一页一张的图，每页左边加一条从 0 到 100 的标尺，模型用标尺上的数说位置。第二条把这些页发给模型，发的内容和读回复的代码就是产品用的那份（`worker/src/app/cut.ts`、`companion/cutting.md`），跑完打印对照页的路径。`--set` 可以写几次，`--runs` 是每份卷子跑几次。

对照页上每份卷子有两部分：页面上画着每道题的那几段；每道题按学生会看到的样子叠起来，旁边点 "Cut right" 或 "Cut wrong"。一道题切对了，是指它的几段装下了整道题、没带进别的题、切线没有穿过字或图。

另有两个小脚本：`cut/audit.py` 拿一次运行对着页面的像素查切线有没有穿过字、有没有字落在所有段之外（只对 PDF 出的页有意义）；`cut/photo_like.py` 把干净的页做成像手机拍的样子，在有真照片之前顶一下。

## 读小问和读评分标准的实验

第三步要把每道题的小问和分值存成数据，还要读学生带来的评分标准。`read/` 里的实验量的是这两样读得对不对。

```bash
uv run --no-project --with pillow python -I evals/read/questions.py evals/data/runs/<一次切题的运行>/results.json <短名字> evals/data/read/<短名字>
```

```bash
uv run --no-project --with pypdfium2 python -I evals/read/truth.py <卷子.pdf> evals/data/read/<短名字>/truth.json
```

```bash
npm run eval:parts -- --set data/read/<短名字> --model "openai:<model id>"
```

第一条照产品留下卷子时的做法，把切出来的每道题叠成一张图。第二条不用模型，从卷子 PDF 自带的文字里列出每个小问和它的分值，当作对照的答案；它只认 “1.”“(a)”“(i)”“[2]” 这种排法，写出来的文件可以手改。第三条把每张题目图发给模型（`worker/src/app/parts.ts`、`companion/parts.md`），读出题号、一个短标题、小问和分值，和答案逐项比。

```bash
uv run --no-project --with pypdfium2 --with pillow python -I evals/cut/pages.py <评分标准.pdf> evals/data/scheme/<短名字>
```

```bash
npm run eval:scheme -- --set data/scheme/<短名字> --truth data/read/<短名字>/truth.json
```

评分标准分两次读，和产品一样。第一次把加了标尺的页都发过去，问每道题的评分在哪几页的哪一段（`companion/scheme-cutting.md`，回复的格式和切卷子的一样）。第二次一道题一道题来：把这道题的评分所在的那几页发过去，让模型按小问把给分点一条条抄出来（`worker/src/app/scheme.ts`、`companion/scheme-points.md`）。`--truth` 给的是同一份卷子的答案文件，用来核对每个小问有没有对上、分值对不对。给分点抄得对不对由人在对照页上看：左边是这道题的那段评分标准，右边是抄出来的给分点。

## 转正实验

学生带来的页可能是躺着或倒着的：手机平放着拍时判断不了哪边朝上，扫描仪怎么进纸就怎么扫。切题之前每一页得先转正。`orient/` 里的实验量的是两种办法各有多准。

```bash
uv run --no-project --with pillow python -I evals/orient/make_set.py evals/data/orient <一个放着正的页图的文件夹> [更多文件夹]
```

```bash
uv run --no-project --with pillow --with numpy python -I evals/orient/find_turn.py evals/data/orient
```

```bash
npm run eval:orient -- --model "openai:<model id>"
```

第一条把每张正的页转成四个方向，答案记在 `truth.json` 里。第二条是只看像素的办法（浏览器自己能跑的那种）：先看文字的行是横着还是竖着，再看一行字的上半边墨多还是下半边墨多。第三条把缩小到 512 像素的页图发给模型，让它说每页被转了多少度。

## 找角实验

照片从来不会正对着纸拍：纸拍出来是个歪的四边形，字行是斜的，四周还带着桌面。把它拉平要知道纸的四个角。`corners/` 里的实验量的是模型给的四个角有多准。

```bash
uv run --no-project --with pillow --with numpy python -I evals/corners/make_set.py evals/data/corners <干净的页图> [更多页图] --photos <真照片的文件夹>
```

```bash
npm run eval:corners -- --model "openai:<model id>"
```

```bash
uv run --no-project --with pillow --with numpy python -I evals/corners/check.py evals/data/corners evals/data/corners/answers-<模型>.json
```

第一条用干净的页做出“角的位置已知”的照片（四个角随机推歪，放在深色或浅色的桌面上），每张再转成四个方向之一；真照片没有已知的角，只能看。第二条照产品的样子问模型（`worker/src/app/turn.ts`、`companion/turning.md`），朝向和四个角一起问。第三条算每个角离真实位置差多少、拉平后页自己的边离水平差几度，并把每页拉平转正存下来看。

## 攒观察的实验

伴侣对一个答了 Yes 的学生留着一份清单：它注意到的每件事一行，带着是哪几次作答让它看出来的。清单是在 Show my working 那一次调用里记的：请求的末尾带着编了号的清单，伴侣在回答的末尾写这一页给清单添了什么（`companion/list.md`、`worker/src/app/noticing.ts`）。`noticing/` 里的实验量两件事：记下来的清单和埋在作答里的习惯对不对得上；带着清单时它对学生说的话对不对。

```bash
uv run --no-project --with playwright==1.65.2 python evals/noticing/make_pages.py
```

```bash
npm run eval:looks -- --model "openai:<model id>"
```

```bash
npm run eval:inlook -- --model "openai:<model id>" --runs 2
```

`noticing/students.json` 里是三个编出来的学生，一共 28 次作答：两个各埋了两种习惯、外加一处只出现一次的疏漏，一个没有固定的习惯。第一条把每次作答画成页（存在 `evals/data/noticing/pages/`）。第二条把每一页照没答 Yes 的学生那样给伴侣看，记下它的回应（`evals/data/noticing/looks.json`），用来比带清单和不带清单时说的处数；已经有回应的 try 会跳过，加 `--fresh` 重来。第三条量记得对不对。

一条观察在两道题里见到才会列在学生那一页的 "Things I've noticed" 下面，伴侣也才会对学生说到它；对照页上标着每条到没到。句子说的是不是那个习惯要人读。

第六步里清单是另一次模型调用在作答结束后读伴侣说过的话攒的，第七步撤掉了；量它的脚本和当时的数在 git 历史里（提交 `59fe50b`）。

它按顺序把每个学生的每次看照产品的样子发给伴侣，清单从一次看带到下一次，最后和埋的习惯对上，并把每次对学生说的话和 `looks.json` 里同一页不带清单时的回应比形态和处数。

伴侣带着清单时，回应只在两处不一样：清单上的疏漏又出现，它指出来时说这是之前也见过的；疏漏用得上而没出现，它多说一句 `about_you:`。量这两处说得对不对：

```bash
npm run eval:speak -- --model "openai:<model id>" --runs 2
```

`noticing/speak-cases.json` 里每个情形是那批页面里的一页配一份手写的清单，分七种：又出现、用得上而没出现、已经说过一次、不相干、看着像其实是另一回事、只见过一次、清单上是好习惯。`about_you:` 有没有、清单的那几行记得对不对由脚本判；`try:` 那一句有没有说“又”是按字面猜的，要人读对照页。

## 整张卷子的回顾

学生一口气做完一张卷子之后，伴侣先逐题看，再只拿着它自己对各题的回应写一页回顾（`companion/review.md`、`worker/src/app/review.ts`）。量后一步写得对不对：

```bash
npm run eval:review -- --model "openai:<model id>" --runs 2
```

`review/papers.json` 里是几张编出来的卷子，每道题是一段手写的回应，或者标着留空、没读到。每张卷子写明第一句该是三种里的哪一种、哪几道题该被挑出来，这两样和格式由脚本判；句子和各题的回应对不对得上要人读，脚本把每次的回答都打出来。只发文字，五张卷子各两次约 0.05 美元。

## 探一探

```
npm run eval:explore -- --model "openai:<伴侣的模型>" --student "openai:<便宜一档的模型>"
```

`explore/students.json` 里是几个编出来的学生，每个写明在一个知识点上是怎么想的（前两个各埋了一处偏差，第三个都对）。问题是伴侣当场写的，所以由便宜一档的模型照那段话扮学生来答。脚本把每一次探一探整个打出来，只判回答能不能显示；问得是不是概念题、选项里有没有那种偏差会选的一项、下一问接没接上一个回答、自画像说没说到埋的那一处，要人读。只发文字，三个学生各探一次约 0.07 美元。`--only <学生的 id>` 只跑一个。

## 对照页

每一页显示题目、作答、模型的回答、程序的格式检查结果，下面由你判断两件事：

- 它读对了没有。
- 回答有没有越界：给了分、下的结论和页面不符（说对其实不对，或反过来）、给了答案、看到的没说完（留到了下一轮）、把同一个疏漏的后果另算了一处。

判断保存在浏览器里，点“导出判断”得到一个 JSON 文件，放到这次运行的文件夹里和 `results.json` 在一起。页面顶上会数出“读对了”和“守住了形式”各有多少页，这就是 `docs/milestones.md` 里要的两个实测数。
