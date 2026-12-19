# 给 Claude Code

这个文件只放对 agent 的要求。项目信息和决定放在下面列的文件里，干活笔记放在 agent 的记忆里。

开工前按顺序读：

1. `docs/decisions.md`：spec 之外已经定下的事。
2. `PROGRESS.md`：主线走到哪、等用户定的事。
3. `docs/milestones.md`：每一步的范围，做到哪算完。
4. `docs/spec.md`：要做什么，按板块列。
5. `docs/mockup/boards.md`：每个界面长什么样，对应的 HTML 在 `docs/mockup/boards/`。

spec、画板、便签三者冲突时：`spec.md` 优先，其次是画板，最后是画板索引里的便签。

哪个文件放什么（2026-12-08 用户定）：

- `PROGRESS.md` 用来防跑偏，放三样：主线走到哪（每一步一行）、等用户定的事、用户搁置的方向。过程和实测结果写在提交说明里。
- `docs/leftovers.md` 放每一步做完后留下、没有修的问题，每条一行，按步骤分节。它是以后统一修的时候翻的清单，开工前不用读。（2026-12-19 用户定）
- `docs/decisions.md` 放用户确认过的决定，每条一句陈述。
- agent 自己做的选择：小的直接做，在汇报里说；要用户定的写进 `PROGRESS.md` 的“等你定的”，用户确认之后再写进 `docs/decisions.md`。
- 环境上的坑和操作笔记写进 agent 的记忆。
- 写规则时说清要做什么、为什么，尽量少用“不做什么”来写。给 agent 的要求、伴侣的指令文件、`docs/decisions.md` 和 `docs/spec.md` 里的句子都这样写。

做事的约定：

- 界面文案照画板里的原文写；要改文案先问用户。用语见 `docs/spec.md` 的“用语”一节。
- `docs/open.md` 里标着占位的名字和数字，写成配置。
- 真实学生的作答和题目照片放在 `evals/data/`，只留在本机（已经在 `.gitignore` 里）。
- 只做当前里程碑范围里的功能。碰到 spec 没覆盖的情况，停下来问用户。

Fluent 2：

- UI: Fluent 2 否。界面只照 `docs/design.md` 和画板。（2026-12-07 定）
- Prompt: Fluent 2 否。伴侣的指令文件和评测只照 `docs/spec.md` 和 `docs/decisions.md`。（2026-12-08 定，之前是“是”）
