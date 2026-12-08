# 给 Claude Code

开工前按顺序读：

1. `docs/rules.md`：不能破的规矩。
2. `docs/milestones.md`：现在该做哪一步、做到哪算完。
3. `docs/engineering.md`：已经定下的工程决定。
4. `docs/spec.md`：要做什么，按板块列。
5. `docs/mockup/boards.md`：每个界面长什么样，对应的 HTML 在 `docs/mockup/boards/`。

三者冲突时：`spec.md` 优先，其次是画板，最后是画板索引里的便签。

做事的约定：

- 界面文案是英文，照画板里的原文写；改文案要先问。用语见 `docs/spec.md` 的“用语”一节。
- 新写的界面句子用平实的完整句子，不写对仗短句和排比。
- 首页这类对外介绍：说清伴侣是什么、做什么，用产品画面代替使用步骤。不把伴侣守的规矩（不给分、不给答案）当卖点，不写“陪着你”这类口号。（2026-12-08 重做首页时用户否掉了这几种写法。）
- `docs/open.md` 里标着占位的名字和数字，写成配置，不写死在代码里。
- 后端只通过 `docs/engineering.md` 里列的六个接口碰外部服务，不直接调用 Cloudflare 的 API，不用 Node 专有的库。
- 真实学生的作答和题目照片不进仓库。测试数据放 `evals/data/`，已经在 `.gitignore` 里。
- 每个里程碑之外的功能不提前做。发现 spec 没覆盖的情况，停下来问，不自己补设计。
- 改了 `companion/instructions.md`，要在 staging 正在用的模型上重跑 `npm run eval`，确认原有样例的回答形态没变，再部署。指令文件是打进 Worker 的，不部署不生效。
- 伴侣的固定句子在 `companion/instructions.md` 和 `worker/src/app/feedback-format.ts` 里各有一份，改的时候两处要一字不差。

Fluent 2（2026-12-07 定）：

- UI: Fluent 2 否。界面只照 `docs/design.md` 和画板。
- Prompt: Fluent 2 是。伴侣的指令文件和第零步的评测用 fluent-prompt-eval；和 `docs/rules.md` 冲突时以 `rules.md` 为准。
