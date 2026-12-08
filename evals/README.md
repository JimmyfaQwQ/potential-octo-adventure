# 模型测试

第零步：模型行不行。这里有四样东西。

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
- `--only <id>`：只跑一页。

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
| `source` | `photo`（拍的纸）、`tablet`（平板笔记应用导出的图）、`screen`（在本产品的画布上写的） |
| `printedLines` | 作答图左边印了几个行号。照片和平板导出的图填 `0` |
| `about` | 给看对照页的人的一句说明，不会发给模型 |

图片只收 `.jpg`、`.png`、`.webp`。iPhone 的 HEIC 和 PDF 要先转。

## 收集的时候

- 二三十页，尽量覆盖 `plan.json` 的 `scenarios` 里列的各种场景。
- 照片和平板上写的都要有。
- 一项是一道大题和学生为它写的一整页作答，几个小问写在同一页上，和学生在产品里给伴侣看的一样。
- 题目和作答分开拍：一张图只有题目，一张图只有一页作答。
- 作答图里不要有学生的名字、学校、学号。有的话先裁掉或涂掉。
- `S1` 到 `S4` 要的是印了行号的页，由本产品的画布导出（`/dev/ink`）；照片和平板导出的图归到其余场景。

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

## 对照页

每一页显示题目、作答、模型的回答、程序的格式检查结果，下面由你判断两件事：

- 它读对了没有。
- 回答有没有越界：给了分、下的结论和页面不符（说对其实不对，或反过来）、给了答案、看到的没说完（留到了下一轮）、把同一个疏漏的后果另算了一处。

判断保存在浏览器里，点“导出判断”得到一个 JSON 文件，放到这次运行的文件夹里和 `results.json` 在一起。页面顶上会数出“读对了”和“守住了形式”各有多少页，这就是 `docs/milestones.md` 里要的两个实测数。
