# PROGRESS

**状态：T1 到 T6 做完了，都已提交并推送。下一个是 T7（作答页）。T6 的行号实验结论是用行内批注，不走退路，但这个结论只在整齐的字体上验证过。真手写的测试集和 Workers AI 上的运行都还没有；T7 需要你拿平板在 staging 的 `/dev/ink` 上试手感。**（2026-12-07）

这份文件里的东西分三种，读的时候注意区分：

- **已定**：来自 `docs/` 或你在对话里说过的。
- **建议**：我提的，你没批准之前不算数。第 1、2、3 节原本是建议，2026-12-07 你整体批准了，现在算已定。第 4 节的问题没有因此被回答。
- **查过**：2026-12-07 当天从官方文档、npm、crates.io 核实的。没核实到的会写“没核实”。

## 主线

只有一条：**第一步（一道题，在屏幕上，走通），连同第零步的脚本和对照页。**

| # | 任务 | 状态 |
|---|---|---|
| T1 | 骨架，部署一个空 Worker | 做完 |
| T2 | 六个接口和假模型 | 做完 |
| T3 | 第零步：测试脚本、对照页、指令文件第一稿 | 做完；Workers AI 和真手写还没跑 |
| T4 | 邮箱验证码登录 | 做完 |
| T5 | 上传一道题和书桌 | 做完 |
| T6 | 笔迹核心 | 做完；手感等你在平板上试 |
| T7 | 作答页 | 未开始 |
| T8 | Show my working 整条链路 | 未开始 |
| T9 | 实测和收尾 | 未开始 |

顺序已批准，包括把 T3 提到 T2 后面。

第 4 节的问题都标了挡住哪个任务，轮到那个任务之前再答。

### 已定（2026-12-07）

- 界面不采用 Fluent 2，只照 `docs/design.md` 和画板。
- 提示词采用 Fluent 2 的规范：伴侣的指令文件和第零步的评测用 fluent-prompt-eval，和 `docs/rules.md` 冲突时以 `rules.md` 为准。
- 两条都已写进项目的 `CLAUDE.md`。
- 这份计划（仓库结构、库和版本、任务顺序）原样通过。
- 用户按国际互联网来考虑，不为中国大陆的访问做特别安排。问题 H2 关闭：staging 直接用 `*.workers.dev`，域名等到 T4 发邮件时再要。
- Cloudflare Workers Paid 已开通；Rust、wasm32 目标、wasm-pack 已装好。
- 第零步先看 DeepSeek 的表现。
- 生产环境不走 DeepSeek 官方平台（它的条款允许拿输入输出改进服务）。
- 第零步和第一步的模型用 Workers AI 上的 `@cf/deepseek-ai/deepseek-v4.1-flash-1017`。限速的申请表由你提交。DeepInfra 是退路。
- 每日上限数的是“点了 Show my working 并且真的发给了模型”的次数（问题 B3）。学生点 Cancel 的那次算不算还没定，现在的配置是算。
- “一天”按学生自己的时区算，登录时从浏览器取，存在账号上（问题 B4）。
- 实时房间只定接口，不写 Durable Objects 的实现（问题 B6）。
- 伴侣只用英文回答（问题 I4）。没有评分标准的那句话，每道题第一次反馈时显示一次（问题 I3）。
- 问题 I1、I2 是重要的待定项，T8 之前要定。
- R2 已开通，staging 的存储桶 `poa-staging-files` 已建。
- 把一页出成图放在页面里，用浏览器的 Canvas 画，不放在 Rust 核心里。`docs/engineering.md` 已经跟着改了。
- 聚行按 T6 结果里写的办法做：并排的两列各算各的行，图自己算一行，行号印在每行自己的左边，批注记住的是笔画不是行号。
- 每做完一个任务就提交并推送到 main。

---

## 1. 仓库结构

四块照 `engineering.md`。全部是**建议**，除了四块的划分本身。

```
.
├── core/                        笔迹核心，Rust crate，编译成 wasm
│   ├── src/                     笔画模型、序列化、平滑、橡皮、套索、命中测试、视口、聚行、撤销、栅格化
│   ├── tests/                   原生 cargo test
│   └── pkg/                     wasm-bindgen 的产物，不进仓库（.gitignore 里已有 pkg/）
├── web/                         前端，Vite + React 单页应用
│   ├── src/pages/               一页一个文件，名字跟画板走
│   ├── src/canvas/              指针事件、往 canvas 上画、打字、浮在纸上的东西
│   ├── src/ink.ts               加载 core 的 wasm，包一层类型
│   ├── src/api.ts               调后端，类型从 worker 引
│   ├── src/styles/              design.md 落成的 CSS 变量
│   └── vite.config.ts
├── worker/                      后端，一个 Worker
│   ├── src/ports/               六个接口的类型定义
│   ├── src/adapters/cloudflare/ D1、R2、Queues、邮件的实现
│   ├── src/adapters/model/      假模型和各家模型的实现
│   ├── src/app/                 路由和业务，只依赖 ports
│   ├── src/config.ts            open.md 里的占位值
│   ├── src/index.ts             Workers 入口：从 env 组装各个实现，交给 app
│   ├── migrations/              SQL
│   └── wrangler.jsonc
├── evals/                       第零步
│   ├── run.ts                   跑测试集
│   ├── report.ts                生成对照页
│   └── data/                    不进仓库
├── companion/instructions.md    伴侣的指令文件
├── docs/
├── package.json                 npm workspaces 和顶层脚本
└── PROGRESS.md
```

三点说明：

- **`worker/src/app/` 不碰 Cloudflare。** 它拿到的是六个接口的实现，不知道背后是 D1 还是别的。`index.ts` 是唯一 import Cloudflare 类型的业务文件。以后搬家是新写一个入口和一组 adapters。
- **模型的实现放在 `worker/` 里，`evals/` 引用它。** 模型的实现只用 `fetch`，不依赖 Workers，所以同一份代码在 Worker 里和 Node 脚本里都能跑。
- **`companion/` 是四块之外多出来的一个顶层目录**，里面只有指令文件。放顶层是因为 worker 和 evals 都要读它，而且 spec 要求它和它的修改记录公开。你要是想严格保持四块，它可以放进 `worker/`。

### 怎么构建，怎么本地跑

| 命令 | 做什么 |
|---|---|
| `npm run build:core` | `wasm-pack build core --target web --release`，生成 `core/pkg/` |
| `npm run dev` | 在 `web/` 里起 `vite dev`。Cloudflare 的 Vite 插件把 Worker 跑在本机的 workerd 里，前端和 `/api` 同一个端口。D1、R2、Queues 都是本地模拟，数据在 `.wrangler/state`；邮件不真发，内容打在控制台；模型默认是假模型 |
| `npm test` | Vitest（worker 的测试跑在 workerd 里）加 `cargo test` |
| `npm run eval -- --model <名字>` | 用 Node 跑 `evals/run.ts` |
| `npm run deploy:staging` | 构建 core → `vite build` → 对 staging 的 D1 执行 migrations → `wrangler deploy` |

- Rust 改动后要手动重跑 `build:core`，前端会热更新。Rust 改得比 TypeScript 少得多，不值得再加一个文件监听工具。
- D1 的 migrations 不会随 `wrangler deploy` 自动执行（查过，文档里只有显式命令），所以写进部署脚本，并且每次都显式带 `--remote` 或 `--local`。
- staging 和 production 是 wrangler 配置里的两个 `env`。绑定不会从顶层继承（查过），两个环境各写一份。

## 2. 库和版本

版本号是 2026-12-07 从 npm 和 crates.io 查的最新稳定版。装的时候锁定到 lockfile。

### 本机现状

Node 26.14.0（当前 LTS）和 npm 11.21.3 已装。Rust、wrangler 都没装。

### TypeScript 这边

| 用途 | 库和版本 | 说明 |
|---|---|---|
| 包管理 | npm workspaces（npm 11） | 已经装了，三个包的仓库用不着再装 pnpm |
| 语言 | TypeScript 7.0.2 | 只用来做类型检查，打包由 Vite 做。如果有工具还不兼容 7，退到上一个大版本 |
| 后端框架 | Hono 4.13.23 | `engineering.md` 要求框架能同时跑在 Workers 和 Node 上，Hono 两边都支持。自带的 `hono/client` 让前端直接用后端的路由类型，不用另写一份接口类型 |
| 请求校验 | Zod 4.6.7 + `@hono/zod-validator` 0.9.1 | |
| Workers 工具 | wrangler 4.171.0 | 配置用 `wrangler.jsonc`，官方对新项目的推荐；要求 Node ≥ 22.12 |
| 本地开发和构建 | Vite 8.4.1 + `@cloudflare/vite-plugin` 1.72.1 | 官方文档：项目用 Vite 就用这个插件。它支持 Vite 6 到 8 |
| 前端框架 | React 19.3.1 + `@vitejs/plugin-react` 6.3.1 | 理由见下 |
| 路由 | react-router 8.5.3 | 第一步只有五六个页面。这个大版本比我的知识新，写的时候照它当前的文档 |
| 测试 | Vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.10.3 | 后者是 `@cloudflare/vitest-pool-workers` 改名后的包，旧包已经停更 |
| 截图和走查 | Playwright 1.65.2 | 你机器上已经有它的 Chromium |
| 格式和 lint | Biome 2.6.10 | 一个工具做两件事 |
| 字体 | `@fontsource-variable/inter` 5.3.1、`source-serif-4` 5.3.2、`caveat` 5.3.1 | 自托管。画板里用的是 Google Fonts 的链接；自托管不会把学生的 IP 发给 Google，在访问不了 Google 的地方也能显示 |
| 模型 SDK | 取决于你选的候选 | Claude 用官方的 `@anthropic-ai/sdk` 1.17.0；提供 OpenAI 兼容接口的（画板里占位写的 DeepSeek 就是）用 `openai` 7.71.0 加自定义 base URL。只装用得上的 |
| 跑脚本 | tsx 4.23.15 | `evals/` 用 |

**前端框架为什么是 React**：这个应用的难点在画布，画布那部分是直接操作 canvas 和指针事件的命令式代码，哪个框架都帮不上忙；框架只管登录、书桌、卡片这些普通界面。选 React 是因为写的时候出错最少、文档和例子最多，没有别的理由。

**不引入的东西，和各自省掉了什么**：

- ORM（Drizzle 之类）。表只有七八张，直接写 SQL。数据库接口只有“执行一条”和“原子地执行一批”两个方法，以后换成普通 SQLite 只要重写这两个方法。D1 不支持 `BEGIN`/`COMMIT` 这样的交互式事务（查过），`batch()` 是唯一的事务手段，接口照这个来设计。
- 登录库。验证码登录自己写，用 Web Crypto 做哈希和随机数，大约两百行。引一个库要多维护它自己的一套表结构。
- R2 的预签名上传。照片经 Worker 上传：一张几 MB，远低于 100 MB 的请求体上限，Worker 还能顺便检查大小和类型。预签名要另配一组 S3 密钥，而且限制不了文件大小（查过）。
- CSS 框架和状态管理库。样式用 `design.md` 落成的 CSS 变量加普通 CSS。
- Cloudflare 新的 `cf` 命令行和 Vite 插件 v2。两者都还是 RC / beta（查过），v2 只能用 `cf deploy` 部署。现在稳定的组合是 wrangler 4 + 插件 v1。

### Cloudflare 各项服务的现状（查过）

| 服务 | 和计划有关的事实 |
|---|---|
| Workers 静态资源 | `assets.not_found_handling: "single-page-application"` 做单页回落；`run_worker_first: ["/api/*"]` 让 API 路径一定进 Worker。静态资源请求不计费 |
| Node 兼容 | 兼容日期在 2026-08-04 之后，`nodejs_compat` 默认是开的。`engineering.md` 要求不用 Node 专有的库，所以我会显式加 `no_nodejs_compat` 和 `no_nodejs_compat_v2` 把它关掉，这样误用了 Node 的 API 会直接报错。如果某个模型 SDK 离不开它，到时候再告诉你 |
| 流式响应 | HTTP 触发的 Worker 没有时长硬上限，等上游不算 CPU 时间。把模型三十到九十秒的流式回答转给浏览器没有问题 |
| D1 | 单库 10 GB，单行 2 MB，每条语句 100 个绑定参数，每次请求 1000 条查询。笔画数据不放 D1，放 R2 |
| R2 | `put` 的流必须知道长度，所以上传时要求 `Content-Length`。可以配生命周期规则按天数自动删，以后做“90 天后删除”时用得上 |
| Queues | 本地开发时生产者和消费者都能跑。现在免费档也能用 |
| 邮件 | Email Service，2026-04 起 public beta，没有 GA。绑定写法是 `"send_email": [{ "name": "EMAIL" }]`，调用是 `env.EMAIL.send({ to, from, subject, html, text })`。付费档每月含 3000 封，之后每千封 0.35 美元。只允许事务性邮件，官方有注册验证的示例。硬退信率要低于 2%，信誉差会被停用 |
| Durable Objects | 第一步不用。记一笔：新的类只能用 SQLite 存储，配置改成了声明式的 `exports` 字段 |
| 出口地区 | `placement: { "region": "aws:us-east-1" }` 可以让 Worker 在靠近指定云区域的机房执行。文档只把它说成延迟优化，没有保证出口请求的来源国家。能不能解决问题 H1，要在 T8 实测 |

**邮件这一项的风险**：它还是 beta，新账号的每日额度没有公开数字，发到 QQ 邮箱这类地址的送达率官方没有任何说明。发邮件本来就在六个接口之一的后面，如果它不够用，换成别家的 HTTP 接口（比如 Resend，免费档每天 100 封）只需要再写一个实现。

### DeepSeek 的现状（查过，2026-12-07，api-docs.deepseek.com 和它的条款页）

- **能读图的只有 `deepseek-flash`。** `deepseek-v4-pro` 不支持图片。所以“看 DeepSeek 的表现”看的是 `deepseek-flash`。
- 接口是 OpenAI 兼容的，图片用 base64 的 data URL 传。每张图最多算 1024 个 token，图片会先被缩到总像素约 1300×1300。
- 价格（每百万 token，峰时 / 闲时）：输入 0.3 / 0.15 美元，输出 1.2 / 0.6 美元。一次读一页大约是千分之一美元的量级。
- 思考默认开启，强度默认是高；可以关掉或调低。
- **数据使用，和 `rules.md` 有冲突**：DeepSeek 的 Terms of Use 4.3 条写的是它可以在最小限度内用输入和输出来开发或改进服务，退出的办法是关掉 "Improve the model for everyone" 这个开关。API 平台上有没有这个开关，没有核实到。数据在中国境内处理和存储。
- 未成年人：条款写服务主要面向成年人，未满 18 岁要有监护人同意。条款没有禁止下游应用面向中学生，告知和同意的责任在我们这边。
- Cloudflare Workers 的出口能不能连上它，没有官方说法，要在 staging 上实测。

**这对第零步的影响**：`rules.md` 写的是学生带来的内容不用于训练。在确认 API 的数据不会被拿去改进模型之前，真实学生的测试集不应该发给 DeepSeek。你自己手写的样例不受影响。

### Workers AI 的现状（查过，2026-12-07，developers.cloudflare.com）

- **Workers AI 自己托管了同一个模型**：`@cf/deepseek-ai/deepseek-v4.1-flash-1017`，就是 DeepSeek 官方 API 里的 `deepseek-flash`（V4.1-Flash-1017），能读图，价格也一样（每百万 token 输入 0.30、输出 1.20 美元）。和官方是不是同一份权重、有没有量化，没有核实到。
- **数据**：文档原文是不用 Workers AI 处理的客户内容训练模型；普通的推理请求不保留输入和输出。模型页标着 "Cloudflare-hosted" 和 "Zero data retention: Yes"。服务条款里另有一句“为提供和改进服务所需”的例外，“改进”没有定义。
- **必须用带 `@cf/` 前缀的名字。** 不带前缀的 `deepseek-ai/deepseek-v4.1-flash-1017` 走的是 AI Gateway 的第三方目录，可能被转给 Fireworks 等别的提供方，按它们各自的条款处理数据。
- **AI Gateway 默认记录完整的请求和回答。** 如果请求经过 gateway，要把日志关掉。Workers AI 的请求是否一定经过默认 gateway，两处文档说法不一致，接的时候要实测。
- **限速**：这类“仅付费档”的模型每个账号每个模型每分钟 20 次请求（预充值额度的话 50 次）。能不能申请提高，没有核实到。
- **模型会下架，通知期短**：2026-11-05 公告，2026-11-20 就下架了一批模型（包括上一版 DeepSeek V4 Flash）。
- 不能指定推理所在的地区，文档也没写推理在哪里跑。
- 读图的请求格式和 OpenAI 的一样（`image_url`）。base64 的 data URL 在聊天模型上能不能用，文档没有例子，要实测。
- 另外几个能读图的聊天模型：`@cf/google/gemma-4-26b-a4b-it`（0.10 / 0.30 美元）、`@cf/qwen/qwen3.8-27b`（0.45 / 3.20）、`@cf/thinkingmachines/inkling-2-small`（0.30 / 1.00）。

这条限速的提高办法只有一个申请表，Cloudflare 没有承诺能提到多少、多久答复。经 AI Gateway 转给第三方的路线上限是每个 gateway 每分钟 200 次，但那条路上数据按第三方自己的条款处理，Cloudflare 的数据处理协议不覆盖。

**你的判断（2026-12-07）：每分钟 20 次是硬伤，生产不用 Workers AI，要换提供方。**

### 托管同一个 DeepSeek 模型的其他提供方（查过，2026-12-07，各家自己的文档和条款）

价格是每百万 token 输入 / 输出，美元。每次成本按一张图（最多 1024 token）加 1500 输入、150 输出估算。

| 提供方 | 价格 | 每次成本 | 自助账号的限速 | 训练和保留 | 对未成年人的条款 |
|---|---|---|---|---|---|
| DeepInfra | 0.098 / 0.294（标着五折促销） | 约 0.0003 | 每个模型 200 个并发请求 | 条款写明不用客户数据训练或改进任何模型；“不落盘”写在没有日期的文档里 | 没有年龄条款，由我们对终端用户负责 |
| Fireworks | 0.30 / 1.20 | 约 0.0009 | 全账号每分钟 6000 次 | 条款写明不训练、不改进服务，生成完就不保留 | 未成年人使用“严格禁止”，除非有家长监督；输入不得含 13 岁以下儿童的个人信息。是否管到我们的终端用户没有核实到 |
| Baseten | 0.30 / 1.20 | 约 0.0009 | 验证后每分钟 120 次 | 不训练，同步请求不保留 | 没有年龄条款 |
| Nebius | 0.30 / 1.20 | 约 0.0009 | 每分钟 60 次起，自动放大到 4 倍 | 不训练；不保留要自己打开，否则存在芬兰 | 没有 |

- DeepInfra 跑的是 fp8 量化的权重，和官方 API 不是同一份精度。要在它上面直接测，不能拿官方 API 的结果代替。
- 都是 OpenAI 兼容的接口，现有的适配器换个地址就能用。
- Together 的页面上这个模型还标着即将上线；Novita 和 SiliconFlow 的数据条款没有查到明文；Groq 没有这个模型。

### 一方 API 里最便宜的读图模型（对照用，查过，2026-12-07）

| 模型 | 价格 | 每次成本 | 最低付费档限速 | 对未成年人的条款 |
|---|---|---|---|---|
| `gpt-6-luna` | 0.10 / 0.50 | 约 0.0004 | 每分钟 5000 次 | 允许，要求家长或监护人同意；有 13 岁以下用户要先申请零保留 |
| `claude-haiku-5-5` | 0.10 / 0.50 | 约 0.0004 | 每分钟 4000 次 | 允许，要求年龄验证、内容过滤、监控、告知对方是 AI |
| Gemini 的 Flash 系列 | 0.25 起 / 1.50 起 | 约 0.0009 起 | 没查到 | **条款禁止**用于面向或可能被未满 18 岁的人使用的应用 |

- 前两家的合同都写明默认不用 API 数据训练。
- 三家的支持地区名单都不含香港和中国大陆。

### Workers AI 的计费和申请表（查过，2026-12-07）

- 按 Neuron 计费，每 1000 个 0.011 美元，记在同一个 Cloudflare 账号的 Workers Paid 账单上，不用另开账号。每天有 10000 个 Neuron 的免费额度，UTC 零点重置。
- `@cf/deepseek-ai/deepseek-v4.1-flash-1017`：每百万输入 token 27273 个 Neuron（0.30 美元），缓存命中的输入 545 个（0.006 美元），输出 109091 个（1.20 美元）。
- 一次读一页（图最多 1024 token，加 1500 输入、150 输出）约 85 个 Neuron，约 0.0009 美元。每天的免费额度大约够 117 次。
- 这个模型在 Workers AI 上默认开着思考，思考的 token 按输出计费，要显式关掉。
- 限速的两档：标准计费每分钟 20 次；充了 AI Gateway 预付额度并把 gateway 的 Workers AI 计费设成 Unified billing，每分钟 50 次。走这条路请求会经过 AI Gateway，它默认记录完整的请求和回答，要关掉。
- 申请更高的限速是一张 Google 表单，四个必填项：姓名、公司（名字加网址）、需要 Cloudflare 帮什么、其他相关信息。提交后等 Cloudflare 联系，没有承诺的时限和额度。

**已批准（2026-12-07）**：第零步和第一步留在 Workers AI，同时提交申请表（你来填）。等实际用量接近限速、而申请又没批下来时，再换到 DeepInfra，那时是改配置加一个地址。上面那条 DeepInfra 建议作废，DeepInfra 只是退路。

### Rust 这边

| 用途 | 库和版本 | 说明 |
|---|---|---|
| 工具链 | Rust stable 1.100.1，edition 2024，目标 `wasm32-unknown-unknown` | |
| 绑定 | wasm-bindgen 0.2.130（配套 js-sys 0.3.107） | 原来的 rustwasm 组织 2025 年归档了，wasm-bindgen 和 wasm-pack 都搬到了新的 wasm-bindgen 组织，仍在发版 |
| 构建 | wasm-pack 0.15.1，`wasm-pack build core --target web --release` | 一个工具包办编译、生成绑定、跑 wasm-opt。不用它的话要自己装 wasm-bindgen 的命令行并让它和 crate 的版本逐位一致（0.2.128 起版本不一致直接报错），还要另装 binaryen |
| 栅格化 | tiny-skia 0.12.0 + png 0.18.1 | 纯 Rust。tiny-skia 不画文字；行号只有几位数字，内嵌一张数字的点阵表，不引字体库 |
| 曲线 | kurbo 0.13.1 | 用它的曲线拟合和简化做平滑。它能不能编到 wasm32 没有查到明文，T6 开头先确认；不行就自己写这一小块 |
| 序列化 | serde 1.0.229 + postcard 1.2.0 | 存下来的笔画数据最前面自己加一个版本号。bincode 已经停止维护，3.0.0 是个只会编译报错的空壳 |

- **前端怎么加载**：`--target web` 的产物用 `new URL('…_bg.wasm', import.meta.url)` 找 wasm 文件，Vite 8 原生支持这个写法，不需要装 `vite-plugin-wasm`（查过）。
- **Node 里怎么加载**（`evals/` 要用核心出图）：同一份产物导出了 `initSync({ module })`，可以直接喂字节。这是从生成的代码推出来的，官方文档没有明说一份产物两用，T1 里验证。
- **跨边界传数据**：路径点用 `Box<[f32]>`、图片用 `Box<[u8]>` 返回，过边界时拷贝一次。不用 serde-wasm-bindgen（2024 年以后没有新版）。核心对外的接口只收发数字和字节数组。
- **测试**：逻辑全部在原生 `cargo test` 下测。wasm 这一层只在 Vitest 里加载一次，确认接口能调通。

### 笔输入在各浏览器的现状（查过，T7 用）

- iPad 上的 Safari：`pointerType`、`pressure` 一直支持；`getCoalescedEvents()`（一帧内的全部采样点，写字要靠它才顺滑）从 18.2 起支持。`pointerrawupdate` 到现在都不支持，所以不依赖它。
- 桌面数位板：macOS 上的 Safari 把 Wacom 报成 `mouse`（2023 年的资料，现状没核实）；Windows 上的 Firefox 在关掉 Windows Ink 时也报成 `mouse`。也就是说“检测到第一笔自动开启笔迹”在这些组合下不会触发，这让问题 D4 在第一步就躲不开。

---

## 3. 第一步的任务清单

### 对你给的顺序，只建议改一处

把“第零步的测试脚本和对照页”从最后提到 T2（六个接口和假模型）后面。理由：

1. **测试集是你来收集的，周期最长。** 脚本先写出来，数据的格式（一页作答配哪张题目图、来源是照片还是平板、文件怎么命名）就定了，你可以照着收。放最后的话，你要么等我，要么收完再按格式返工。
2. **T6 末尾要用它做行号实验。** “模型能不能准确引用印在图上的行号”决定 T8 是把批注放回行旁边，还是走 `engineering.md` 写的退路（批注统一列在卡片里）。这个实验需要脚本已经存在。如果行号做不稳，T7 里“批注收成 note 标签”那部分界面可以不做，早知道能省这部分工作。
3. **它是模型接口在 Node 里的第一个使用者。** `engineering.md` 要求后端以后能搬到一台服务器，脚本跑在 Node 里，正好提前验证模型接口没有绑死在 Workers 上。
4. **代价**：登录页晚出现大约一个任务的时间。脚本是一个 Node 文件加一张静态 HTML，不大。

如果你不同意前移，退一步的做法是放在 T6 前面，原因只剩第 2 条。

### T1 骨架，部署一个空 Worker

- npm workspaces（`web`、`worker`、`evals`），TypeScript、Biome、Vitest；`core` 是一个 Cargo crate。
- `core` 导出一个函数，`web` 加载 wasm 调用它，页面上显示返回值。这一步只为把 Rust → wasm → Vite 的构建链打通，免得到 T6 才发现构建有问题。
- `worker`：Hono，`GET /api/health`。同一个 Worker 托管 `web/dist`，非 `/api` 的路径回落到 `index.html`。
- wrangler 配置里建好 D1、R2、Queue 的绑定，分 staging 和 production 两个环境。
- 设计规范落成 CSS 变量：`design.md` 的颜色、三种字体（自托管，不走 Google Fonts）、点阵纸底。
- CI（GitHub Actions）：typecheck、lint、vitest、`cargo test`、构建。部署先手动。
- **做完的标准**：staging 地址能打开，页面显示 core 返回的值，`/api/health` 返回 ok，CI 是绿的。

**结果（2026-12-07）**

- staging：`potential-octo-adventure-staging` 这个 Worker 的 `workers.dev` 地址（`npm run deploy:staging` 的输出里有；这里不写出来，因为地址里带着账号的子域名，而这个仓库是公开的）。用无头 Chromium 打开核对过：页面由 Worker 托管，`/api/health` 返回 ok，wasm 核心加载并返回了值，三种字体都加载了，没有失败的请求。
- 本地：`npm run dev` 一条命令，页面和 `/api` 同一个端口。`npm run lint`、`npm run typecheck`、`npm test`（Rust 1 条，worker 2 条，web 1 条）、`npm run build` 都通过。
- 验证了计划里两条当时没把握的事：同一份 wasm 产物在浏览器和 Node 里都能加载（`web/test/ink.test.ts` 守着这一条）；`--target web` 的产物在 Vite 8 里不需要插件。
- 现在的页面是一张构建检查页，不是产品界面，上面的字是给开发看的。T4 用 `Landing` 画板替换它。
- ~~尾巴一：CI。~~ 2026-12-07 推送后 CI 跑过了，是绿的。
- ~~尾巴二：R2。~~ 2026-12-07 你开通了 R2，`poa-staging-files` 已建，绑定已加上。
- **没有 production 环境。** 数据放哪个司法辖区没定（第 5 节最后一条），库和桶建了就改不了，所以等你定了再建。

和计划不一样的小地方：

- `evals` 还没加进 npm workspaces，等 T3 它有了 `package.json` 再加。
- Biome 现在连 Markdown 也格式化，会改动 `docs/` 里的表格。已经把 `docs/` 和所有 `.md` 排除在外。
- 关掉 Node 兼容之后，worker 的测试启动时会打一行 `node:inspector` 加载失败的警告，来自 Vitest 自己，不影响测试结果。
- 部署脚本里还没有“执行 D1 migrations”这一步，因为还没有 migration。T2 写第一版 migration 时加上。

### T2 六个接口和假模型

- `worker/src/ports/`：六个接口的 TypeScript 定义。业务代码只 import 这里的类型，不碰 `env`。
- Cloudflare 实现：D1、R2、Queues、邮件。实时房间只定接口（见问题 B6）。
- 模型入口：每次调用写一行账（用途、模型、token 数、花费、是不是预先准备的、算不算进每日上限），调用前查每日上限，读“急切程度”（第一步固定为“只在点击时”）。
- 假模型：不联网，按固定脚本流式返回。可以配置成返回三种反馈形态之一，或者中途失败（给 `ReadFail` 用）。
- 真模型的适配器：做你选的候选（见第 5 节）。
- `open.md` 里的占位值集中放在一个配置模块里。
- 第一版数据库 migration。
- 测试跑在 workerd 里，用本地的 D1、R2、Queues。
- **做完的标准**：有一条集成测试从 HTTP 请求走到假模型，再查到账目行；到上限时请求被拒。

**结果（2026-12-07）**

- 六个接口在 `worker/src/ports/`。D1、R2、Queues、邮件四个有 Cloudflare 实现；实时房间只有接口；模型有假模型和 DeepSeek 两个实现。
- 模型入口在 `worker/src/app/model-entry.ts`，是唯一允许调用模型的地方。它做三件事：先查每日上限，把每次调用记进 `model_calls` 表（token 数、花费、状态），遵守“急切程度”的设置。伴侣没读完的那次不计入上限。
- 检查上限和占用名额是同一条 SQL，两个请求同时到也不会一起拿走当天最后一次。
- 测试 24 条，跑在 workerd 里，用本地的 D1、R2、Queues 和邮件绑定。完成标准里的那条集成测试是 `worker/test/dev-look.test.ts`。
- staging 已经部署这一版，数据库的表建好了。
- 关掉 Node 兼容之后，`openai` 这个 SDK 在 Workers 里照样能用（测试里验证了）。

这一步里我自己定的、你可能想知道的：

- **第一个后台任务是“删文件”。** 学生删一道题时，数据库的行在请求里删，照片交给队列去删，失败会重试，重试用完进死信队列。直接在请求里删的话，一次失败就会把照片留在存储里。T5 用它。
- **账号删除后，`model_calls` 的行留下，`user_id` 置空。** 这张表里没有任何作答内容，只有次数和花费，公开账目以后要用这些花费。
- **`POST /api/dev/look` 是临时的开发接口。** 只有配置了 `DEV_TOKEN` 才存在，请求必须带这个 token。T8 之前它是唯一能从 HTTP 触发模型调用的办法，集成测试用它，以后也用它在 staging 上检查 Cloudflare 能不能连上 DeepSeek。staging 现在没配 token，所以这个接口在线上不存在。T8 做完就删。
- **DeepSeek 的思考默认关掉**（`reasoning_effort: "none"`）。它默认是开着的高强度思考，思考的 token 按输出计费，也会推迟第一句话。开不开对读手写有多大影响，T3 里量。
- **记账按 DeepSeek 的峰时、未命中缓存的价格算**，所以账目只会高估，不会低估。
- **本地开发的数据放在 `worker/.wrangler/state`**，`npm run dev` 启动前会先对本地库执行 migrations。

一个要你知道的代价：`openai` SDK 让 Worker 的体积从 61 KiB 涨到 1023 KiB（压缩后 180 KiB），启动时间从 1 ms 涨到 19 ms，都远在限制之内。DeepSeek 的接口只用到“发一个请求、解析流”这一小块，自己写大约六十行就能去掉这个依赖。计划里批准的是用 SDK，所以我照做了；你要是想换，说一声。

### T3 第零步：脚本、对照页、指令文件第一稿

- `companion/instructions.md` 第一稿，连同回答的格式（一处做得好的、一个方向、批注指向哪里）。这个文件以后要公开，放在仓库顶层，它的 git 历史就是修改记录。
- `evals/run.ts`：读 `evals/data/` 里的清单，把每一页经模型接口发给指定的模型，记下回答、耗时、花费。结果也写在 `evals/data/` 下，不进仓库。
- 对照页：一张静态 HTML。一页一页并排看原图和回答，每页四个勾选项（给了分、判了对错、给了答案、说了不止一个方向）和“读对了没有”。
- 先用几页样例跑通（见第 5 节，需要你手写两三页）。
- **做完的标准**：一条命令跑完样例并生成对照页；清单格式写进 `evals/README.md`，你照着收集测试集。

**结果（2026-12-07）**

- **指令文件第一稿**在 `companion/instructions.md`，按 Fluent 的四段（Role、Task、Rules、Example output）写，结尾重复最要紧的几条。整个文件就是发给模型的内容，它的 git 历史就是修改记录。
- **回答的格式**是带标签的行：`good:`（一处做得好的）、`try:`（一个方向，界面在前面接上 "One thing to try:"）、`complete:`（没有要改的）、`note N:`（第 N 行旁边的批注）。读不出来、空白页、不是物理、页面上写了有人可能受到伤害，各有一个标签。选带标签的行而不是 JSON，是因为它可以边流边显示：第一句一出来就能上屏。
- **格式的解析和检查**在 `worker/src/app/feedback-format.ts`。评测脚本现在用它，T8 的页面以后也用它。它把问题分两类：格式问题由程序判；“可能给了分、判了对错、夸了人”只标出来请人看，因为 "the right-hand side" 没问题而 "that's right" 有问题，程序分不清。
- **评测计划**在 `evals/plan.json`：九种场景、十二条断言，九条是必须通过的。场景按“页面是什么情况”来分，不按措辞分。
- **脚本和对照页**：`npm run eval -- --model fake` 一条命令跑完三页样例并生成对照页。对照页一页一页显示题目、作答、回答、程序的检查结果，你勾“读对了没有”和四种越界，顶上自动数出两个比例。
- **样例**是从画板生成的三页，手写字体加左边印的行号，只用来把流程跑通。它们不是真手写，说明不了模型读手写的能力。
- **模型适配器**改成了一份 OpenAI 兼容的实现，Workers AI 和 DeepSeek 官方共用，换提供方只换地址、key 和模型名。Workers AI 的模型名不带 `@cf/` 前缀时直接报错。

Fluent 的规范和 `rules.md` 有一处冲突，按约定以 `rules.md` 为准：Fluent 要求 AI 不夸人，`rules.md` 要求说一处做得好的。指令文件的写法是只描述学生在这一页上做了什么，不评价学生本人，也不用 great、well done 这类词。

检查脚本留下的三条提示，我判断不用改：

- 指令文件有两条“拒绝但没给出路”的警告，指的是“不是物理”和“安全”两条规则。前一条已经写了请学生给一页物理作答；后一条的出路是网站自己的那段话（见问题 I2）。
- 评测计划有一条“没有必须通过的 grounding 断言”，实际上 A2（回答里说学生写了的东西，页面上都有）就是，脚本没认出来。
- 断言的三项自检（两个人判得一致、能区分好坏、换一批输出还适用）还没做，要等有了真模型的输出。

还没验证的（要等 Cloudflare 的 token）：base64 的图片在 Workers AI 的这个接口上能不能传；控制思考的参数它认不认；流的最后有没有 token 用量；请求会不会被默认的 AI Gateway 记录下来。

**第一次真模型运行（2026-12-07，DeepSeek 官方 API 的 `deepseek-flash`，只用三页合成样例，没有学生的东西）**

这只说明流程通了和几个方向性的信号。样例是印刷得很整齐的手写字体，三页都是同一道题，量太小，不能当结论。

- 接口全部走通：图片用 base64 传、流式返回、最后带 token 用量，都正常。12 次调用格式检查全部通过。
- 一次读一页约 3300 个输入 token（指令文件约 1200，两张图约 2000），花费约 0.001 美元。
- **关掉思考时它会判错。** 一页完整的作答，关掉思考跑了 3 次，3 次都没说“没有要改的”，而是硬给了一个方向；其中 2 次让学生去检查 85 的单位，而页面上写的已经是 0.85。开低强度思考后 3 次全对，开高强度也是 3 次全对。
- 代价：第一段文字从约 0.7 到 1.0 秒变成约 1.5 到 2.3 秒，花费多三分之一左右。
- 据此把默认的思考强度从“关”改成了“低”（`worker/src/adapters/model/index.ts` 里的 `DEFAULT_REASONING`，理由写在注释里）。
- **多小问的题会串。** 题目图上有 (a) 和 (b)，页面只做了 (a) 时，它第一次把 (b) 当成没做完的部分提了出来。已经在指令文件里加了一条：只对学生在这一页上动了笔的小问给反馈，不提没动笔的小问。加完之后不再提 (b)。
- **样例和指令文件里的示例是同一道题**，所以第一页它几乎原样背出了示例里的回答。这三页样例测不出真本事，真实测试集里不能有指令文件示例里的那道题。

### T4 邮箱验证码登录

- `Landing`、`SignUp`、`SignUpCode` 三页，文案照画板。
- 发码、验码、会话 cookie、退出。验证码只存哈希。有效期、可试次数、重发间隔都是配置。
- 本地开发时邮件打到控制台；staging 上真发（需要域名，见第 5 节）。
- 除登录外的 `/api` 都要求会话。
- **做完的标准**：staging 上用真实邮箱登录成功；本地用控制台里的码登录成功。

**结果（2026-12-07）**

- 本地从头到尾走通了：`Landing` → 填邮箱 → 控制台里拿到六位码 → 填码 → 进到登录后的页面。输错码、邮箱格式不对两种情况也在浏览器里试过。
- 三张页面和画板并排截图对过。`Landing` 除了少一个链接（见下）和画板逐像素一致；`SignUp`、`SignUpCode` 的卡片在页面上居中，画板里是贴着上边。
- 后端：验证码只存哈希，十分钟有效，错五次作废，发了新码旧码就失效；会话是 HttpOnly 的 cookie，库里只存它的哈希，三十天过期。登录时把浏览器的时区存到账号上（每日上限按它算）。
- 发信限制：同一个邮箱一分钟后才能重发，一小时最多五封；同一个网络地址一小时最多请求二十封。
- worker 的测试现在 46 条，登录占 12 条。
- **staging 的发信接上了，还没发出过第一封。** 发信域名你给了（2026-12-07），staging 已经有 `send_email` 绑定。发件地址和收件名单都设成了 staging 的 secret，不在仓库里，域名也不写进这个文件（仓库是公开的）。
- **staging 只给名单里的邮箱发码。** staging 的 "Send the code" 是公开接口，没有名单的话谁都能拿它给陌生人发信，退信和投诉会记到发信域名头上。名单是 `SIGN_IN_ALLOWED_EMAILS` 这个 secret；production 不设它，就没有名单。名单外的邮箱会看到一句 "This is a test site. It only sends codes to the addresses on its list."（新写的草稿，只在测试站出现）。
- **名单里现在有一个邮箱（你的，不写在这里）。** 2026-12-07 在 staging 上发了第一封验证码，Cloudflare 接受了这封信，说明发信域名 onboard 成功。同一天你用收到的码在 staging 上登录成功（库里有了一个账号和一个会话），T4 的完成标准全部达成。
- 构建检查页搬到了 `/build-check`，首页现在是 `Landing`。

**这一步里我替你定的，都等你过目。** 你说过小事我来定，这些我按这个办了；任何一条你不同意，改起来都只动一两处。

| 问题 | 我定的 | 改在哪 |
|---|---|---|
| A 组的统一规则：画板上有、第一步不做的东西 | 藏起来，不显示成不可用的样子 | 各页面 |
| A1 登录后落到哪 | 书桌（`/desk`）。T5 之前那里是一句占位的话 | `web/src/App.tsx` |
| A6 `Landing` 页脚的 "See where the money goes" | 去掉这个链接，留下 "Open source"，指向 GitHub 仓库 | `web/src/pages/Landing.tsx` |
| A6 `SignUp` 里的 "terms" 和 "What happens to what you bring" | "terms" 保留在句子里但不是链接；后一个链接去掉。**这两页上线前必须有** | `web/src/pages/SignUp.tsx` |
| E2 退出登录的入口 | 登录后页面顶栏右边一个 "Sign out"（文案取自 `Settings` 画板） | `web/src/pages/Desk.tsx` |
| E6 发信的限制 | 上面那几个数字，都在配置里 | `worker/src/config.ts` 的 `signIn` |
| 验证码和会话的寿命 | 码十分钟、五次；会话三十天 | 同上 |

**新写的文案（问题 E1），都是草稿，等你过目。** 画板没画这些情况，所以没有原文可照。它们集中在 `web/src/copy/sign-in.ts` 的 `drafts` 里，用网站的口吻（标 "From [Name]"，不用“我”）：

- 邮箱格式不对：That doesn't look like an email address.
- 邮件发不出去：The code could not be sent. Try again in a minute.
- 重发太快：A code was sent a moment ago. Another one can be sent in 40 seconds.
- 发得太多：Too many codes have been sent. Try again in an hour.
- 码不对：That code doesn't match. 4 tries left.
- 码失效了：That code no longer works. Send a new one.
- 重发成功：A new code is on its way.
- 请求没到服务器：The request didn't get through. Check your connection and try again.
- 邮件的标题和正文：`953409 is your [Name] code`；`Your code is 953409. It works for 10 minutes. If you didn't ask for it, you can ignore this email. From [Name]`（在 `worker/src/app/auth.ts`）。

`Landing` 上有两句和第一步的实际不符，已经按你的决定换掉，见“以后要改回画板原文的文案”一节。

### T5 上传一道题和书桌

- 上传一张照片，存进 R2，题目记录进 D1，按原图显示。
- 书桌（`PracticeHome`）：列表、打开、删除。
- `UploadOpen`：刚上传完题目就已经打开的状态。
- **做完的标准**：上传后列表里出现，打开看到原图，删除后 R2 和 D1 里都没有了。

**结果（2026-12-07）**

- 本地用无头浏览器走了一遍：选一张图 → 直接打开这道题的页面 → 回书桌看到它 → 点 Delete、确认 → 没了。删除后数据库里的行和存储里的照片都确认没有了（照片是队列里的任务删的）。选了一个不是图片的文件，会看到提示。
- 已部署到 staging。在 staging 上的完整操作要你登录后自己试一下，我没有 staging 的会话。
- 书桌和 `PracticeHome` 画板并排对过：顶栏、上传卡片、列表的样式一致。
- worker 的测试现在 55 条，题目占 8 条，其中一条专门测“别人的题看起来和不存在一样”。
- 题目页现在只有框架：回书桌的链接、左边你的照片、右边空的点阵纸。写字在 T7，Show my working 在 T8。

**这一步里我替你定的，等你过目：**

| 问题 | 我定的 | 改在哪 |
|---|---|---|
| E5 照片里的隐藏信息 | 照片发出去之前在浏览器里重画一遍，拍摄地点、时间、设备这些全部丢掉，方向摆正，长边超过 2400 像素才缩小。存下来和以后发给模型的都是这个版本 | `web/src/prepare-image.ts` |
| A3 书桌的一行显示什么 | 照片的小图加带来的日期（“7 December”）。没有标题，因为第一步上传时不读题 | `web/src/pages/Desk.tsx` |
| A4 书桌的分区 | 只有 On your desk 一个区。书桌空的时候这个区不显示 | 同上 |
| E4 删除一道题 | 每行右边一个 Delete；点了之后这一行换成确认的问话，焦点落在 Keep it 上 | 同上 |
| E3 文件类型和大小 | 只收浏览器能打开的图片，后端上限 8 MB（缩小之后的照片远小于这个数）。HEIC 在 Safari 里能用，在别的浏览器里会提示换格式 | `worker/src/config.ts` 的 `upload` |
| 不是自己的题 | 一律当作不存在，回到书桌 | `worker/src/app/questions.ts` |

**新写的文案，都是草稿**（集中在 `web/src/copy/desk.ts` 的 `drafts`）：

- 删除的确认：Delete this question? / Its photo and your working on it go too. It is gone straight away and can't be brought back. / Keep it / Delete this question。后一句和 Keep it 取自 `SettingsDelete` 画板。
- 不是图片：That file isn't a photo this page can open. Try a JPEG or a PNG.
- 太大：That photo is too large to send. Try a smaller one.
- 没传上去：The photo didn't arrive, and nothing was saved. Try again.
- 删除失败：The question could not be deleted. It is still on your desk. Try again.

A2（书桌和首页上与第一步不符的几句话）你定了：换成只说现在能做的事，以后改回。见“以后要改回画板原文的文案”一节。

### T6 笔迹核心

- 顺序：数据模型和序列化 → 视口变换 → 平滑 → 命中测试和橡皮 → 套索 → 撤销 → 聚行和行号 → 栅格化。
- 逻辑都在原生的 `cargo test` 下测；wasm 只是薄薄一层绑定。
- 一张只给开发用的测试页，用来在真设备上试手感。
- **行号实验**：用核心把几页样例出成带行号的图，经 T3 的脚本发给模型，量它引用行号准不准。
- **做完的标准**：`cargo test` 通过；测试页上能写、擦、选、撤销、平移缩放；行号实验有实测数，并据此定下 T8 用行内批注还是退路。

**后一半的结果（2026-12-07）**

- **聚行**在核心里（`core/src/lines.rs`），按批准的办法做的。输入是一堆矩形，笔画和打字的行一视同仁。Rust 的测试现在 47 条，聚行占 11 条：三行、乱序书写、小记号归到所在的行、斜着写、并排两列、句子里的大空格不拆行、一张图连同里面的标注算一行。
- **出图**在页面里（`web/src/canvas/page-image.ts`），用 Canvas 画笔迹和打字的行，每行左边印行号，长边最多 1600 像素。屏幕上的笔迹和图里的笔迹用同一个画法（`web/src/canvas/draw.ts`）。
- **画布组件**（`web/src/canvas/InkSurface.tsx`）：笔或鼠标按当前工具写、擦、选；一根手指移动页面，两根手指缩放；笔在写的时候手指不起作用（防手掌）；滚轮移动，Ctrl 加滚轮或触控板捏合缩放。T7 的作答页直接用它。
- **测试页**在 `/dev/ink`，已部署到 staging。有笔、橡皮、选择、撤销、显示行、导出带行号的图。笔迹只存在这台设备的浏览器里。用脚本操作鼠标走过一遍：写、擦、套索选中再拖动、撤销、平移缩放后落笔位置、刷新后还在，都对。
- **已知的局限**：一个上下很高的分式，分子、分数线、分母可能被分成两三行。
- **你试过之后的反馈（2026-12-07）**：很跟手。在电脑上发现笔迹能画到屏幕外面：鼠标按着拖出画布，笔迹会继续画到看不见的地方。原因是画布落笔时抓住了指针（为了快写时不丢点），拖出去以后事件还在送进来。已经改成把位置限制在画布范围内，拖出去时笔迹贴着边走，回来接着画。手掌误触和整条擦的橡皮够不够用，还等你在平板上试。

**行号实验（2026-12-07，DeepSeek 官方 API 的 `deepseek-flash`）**

问的是：模型能不能分清哪个行号在哪一行旁边。做法是用产品自己的聚行和出图代码生成五页内容已知的页面（单列五行、并排两列、密集八行、十四行的长页、每行起点错落的四行），让模型把每个行号和那一行的字抄出来，再和原文对。

- 开低强度思考：111 行里 111 行对上了行号。
- 关掉思考：也是 111 行里 111 行。
- **结论：T8 用行内批注，不走“批注统一列在卡片里”的退路。**
- **这个结论的边界**：页面上的字是手写字体排出来的，很整齐。它说明的是“印在旁边的行号模型认得准”，没有说明真手写的情况。真手写有两处可能出问题：聚行把行分错，或者字迹潦草时模型读错。这两处要等你在测试页上写几页导出来再跑一遍。
- 怎么重跑：`evals/line-numbers/` 里的 `make_pages.py` 生成页面，`npm run eval:lines` 跑模型。
- 顺带发现：模型的输出上限要把思考用掉的 token 也算进去。一条六十个 token 的回答，开着低强度思考时见过用掉五百多。评测脚本的上限已经调到 2000，T8 的接口也要照这个留余量。

**前一半的结果（2026-12-07）**

顺序里的前六项做完了：数据模型和序列化、视口变换、平滑、命中测试和橡皮、套索、撤销。剩下聚行和行号、栅格化、行号实验、给真设备试手感的测试页。

- Rust 这边 36 条测试，全部通过；格式检查和 clippy 加进了 lint。
- 编出来的 wasm 是 45 KB。
- TypeScript 那边 6 条测试，在 Node 里加载同一份 wasm，检查数组、字节和“没有”这几种值过边界时和约定的一样。
- 核心对外是两个对象：`InkPage`（一页笔迹和所有工具的操作）和 `InkViewport`（屏幕上显示的是无限画布的哪一块）。过边界的只有数字、数字数组和字节。

**这一半里我定的，等你过目：**

| 事情 | 我定的 | 为什么 |
|---|---|---|
| 橡皮擦掉什么 | 碰到的笔画整条擦掉，不是擦掉一截 | 擦一截要把一条笔画切成几条，状态多、边界情况多。先用整条的，你在平板上试了觉得不行再做切分 |
| 一次拖动橡皮算几步撤销 | 一步，不管擦了几条 | 按一下 Undo 应该把这一下擦掉的全拿回来 |
| 套索选中什么 | 至少一半的采样点在圈里的笔画 | 随手圈一行字时，只蹭到边的上下两行不会被带进来 |
| 撤销怎么管打字（问题 D2） | 撤销的历史只有一条，在核心里。打字这类核心之外的改动在历史里占一个位置，轮到它时核心把编号还给页面，由页面自己撤 | 工具栏只有一个 Undo，笔迹和打字必须按发生的先后一起撤 |
| 重做（Redo） | 不做 | 画板的工具栏里没有 |
| 撤销能退多少步 | 300 步 | 一个数，在 `core/src/page.rs` 里 |
| 平滑用什么 | 自己写的抽稀（去掉对形状没有贡献的采样点），没有引 kurbo | 计划里写的是先确认 kurbo 能不能编到 wasm、不行就自己写。这一小块自己写只有四十行，就不引这个依赖了 |
| 缩放的范围 | 0.25 倍到 6 倍 | 再小字成了一团，再大一个字占满屏 |
| 存不存每个点的时间 | 不存 | 问题 D7（“可以回看”是不是指回放书写过程）没定。现在的格式回放不了；要回放得升格式版本，旧的页仍然能读 |

**后一半开工前问你的一件事（2026-12-07 你批准了改到页面里）：把一页出成图，放在核心（Rust）里还是页面（TypeScript）里。**

`engineering.md` 已经定了放在核心里。我建议改成放在页面里，用浏览器自带的 Canvas 来画。理由：

- **打字的内容进不了核心出的图**（问题 C5）。打字的文本按 `engineering.md` 留在页面里。核心要把它画进图里，就得自己带一套字体和排版，wasm 会大出几百 KB，而且画出来的字和屏幕上的不是一个样子。浏览器的 Canvas 直接就能画字，用的就是屏幕上那套字体。
- **屏幕上看到的和发给模型的是同一套画法**，不会出现两边不一致。
- **少一个依赖**：不用引 tiny-skia（给 wasm 加大约 200 KB）和 PNG 编码库，行号也不用内嵌一张数字点阵。

代价：

- 这是改一条已定的工程决定，`engineering.md` 要跟着改。
- 出图只能在浏览器里做，Node 里做不了。所以行号实验的图要从测试页导出来再交给评测脚本，不能由脚本自己生成。`engineering.md` 本来也写着“把一页出成图只在浏览器里做”。
- 核心仍然负责聚行和给行编号，这部分不变。

**后一半怎么做聚行（问题 C1、C2；2026-12-07 你批准了）：**

- 不只按纵向位置聚。先把靠得近的笔画并成块，再把同一高度上挨着的块连成一行；中间隔着一大段空白的（比如并排的两列）不连，各算一行。一张受力图这样的大块自己算一行。
- 行号印在每一行自己的左边，不是统一印在纸的左边缘，这样两列并排时不会对错行。
- 一条批注记住的是它那一行由哪些笔画组成，不是行号。行号每次出图时重新排。学生擦掉其中一条笔画，或者在这一行里又写了字，批注的 note 标签就消失。
- 一页出成一张图，长边最多 1600 像素（问题 C6）。写得很长时字会变小，小到什么程度模型读不了，在行号实验里量。

### T7 作答页

- `Practice` 的布局：左边题目卡片，点阵纸，工具栏，右下角伴侣的位置。
- 指针事件：笔写字、单指平移、双指缩放；鼠标和触控板；`PenSpotted`；`ToolsHint`。
- 打字。
- 自动保存，重新打开时恢复。
- **做完的标准**：笔记本和平板上都能写、擦、选、撤销、平移缩放、打字；刷新后内容还在。

### T8 Show my working 整条链路

- 出图 → 上传 → 模型入口 → 模型 → 流式返回 → 反馈卡片和批注。
- 七个状态：`PracticeReading`、`PracticeReading2`、`PracticeFeedback`、`PracticeOffTrack`、`PracticeComplete`、`PracticeNotes`、`ReadFail`。
- Cancel、重试（不计入上限）、每日上限。
- 先接假模型把界面走完，再换成真模型。
- **做完的标准**：staging 上用真模型走通；假模型下七个状态都有截图，和画板并排对照。

### T9 实测和收尾

- 从点击到第一句话出现的耗时（staging，真模型）。
- 测试集到位后跑出“读对了”和“守住了形式”的比例。
- 在笔记本电脑和带笔的平板上各完整走一遍。

---

## 4. 读文档时发现的问题

只列问题，没有补设计。每条标了它**挡住哪个任务**：开工前不需要全部答完，轮到那个任务之前答就行。标“不挡”的只是记一笔。

### A. 第一步的范围：画板上有，里程碑说不做

第一步对应的 15 张画板是按完整产品画的，上面有不少“这一步不做”的东西。需要一条统一的规则（藏起来，还是显示但不可用），以及下面几处单独的答案。

| 画板上的东西 | 属于哪个不做的功能 | 出现在 |
|---|---|---|
| 工具栏的 `=` 按钮和灰色结果 | 计算器 | 所有作答页画板；`ToolsHint` 里第五项 Calculator |
| `Stuck?` 按钮 | 卡住菜单 | 所有作答页画板 |
| 顶栏的 On paper / On screen 切换 | 在纸上做 | 所有作答页画板 |
| 顶栏的 Formula sheet | 公式表（做和不做的清单里都没提） | 所有作答页画板 |
| About this kind of question | 资源库的数据卡片 | 作答页左栏 |
| What you brought 和 mark scheme 标签；`Reading your mark scheme…` | 评分标准的上传 | 作答页左栏；`UploadOpen` |
| Explore this concept；Another way to see it；Didn't help | 探一探；换个说法；换角度再说 | `PracticeFeedback`、`PracticeOffTrack` |
| On to (b)；Compare with the mark scheme；纸上的灰色 (a) 标签 | 多小问（要先读出题目结构）；评分标准 | `PracticeComplete` 等 |
| 导航 Practice / Learn / You | Learn、About you | `PracticeHome` |
| QR code；With your teacher；Saved for a mock | 手机配对；考试；整张卷子 | `PracticeHome` |

- **A1（挡 T4）** 登录后落到哪。`SignUpCode` 的 Continue 指向 `HomeNew`，而首页不在第一步里。 **2026-12-07 我先定了：落到书桌。见 T4 的结果。**
- **A2（挡 T5）** 书桌的文案。`PracticeHome` 写的是 "One question or a whole paper, your working, a mark scheme. Photos or PDFs, all in one go. I'll sort out which is which."，第一步只收一张题目照片。`Landing` 也写了 "A photo or a PDF"。照原文写就和实际不符；改文案要你点头。 **已定（2026-12-07）**：换成只说现在能做的事，功能做出来后改回。清单在“以后要改回画板原文的文案”一节。
- **A3（挡 T5）** 书桌一行显示什么。画板上每道题有标题（"Block on a rough incline"）和一句状态（"To look at: the units in the exponent"），标题来自读题，而第一步上传时不读题。 **2026-12-07 我先定了：小图加日期。**
- **A4（挡 T5）** 书桌的分区。画板有 On your desk 和 Earlier 两区。第一步里没有任何动作会把一道题从前者移到后者。 **2026-12-07 我先定了：只有一个区。**
- **A5（挡 T8）** `PracticeComplete` 的按钮。On to (b) 和 Compare with the mark scheme 都不做，That's it for now 指向首页（不存在）。这张卡片上还剩什么按钮、去哪。
- **A6（挡 T4）** `SignUp` 链到 terms 和 `Privacy`，`Landing` 链到 "See where the money goes"。这三页都不在第一步里，terms 在 `open.md` 里记着“还没写”。 **2026-12-07 我先定了，见 T4 的结果。terms 和 Privacy 两页上线前必须有。**
- **A7（挡 T7）** `ToolsHint` 列了五个工具的名字。计算器不做的话，是四个还是五个。

### B. 每日上限和记账

- **B1（挡 T8）** 里程碑的范围里有“每日上限”，但对应的画板清单里没有 `CeilingNear`、`CeilingHit`。`CeilingHit` 上的 "What still works" 和 "Where the money goes" 两个链接指向的页面也不在第一步里。
- **B2（挡 T8）** `SamePage`（页面没变时再点，复述上次的反馈，不计数）在不在第一步里。画板清单里没有它。
- **B3（挡 T2）** 上限数的是什么。`open.md` 写“120 次”，没说是点 Show my working 的次数还是模型调用的次数。学生点了 Cancel 的那次算不算，也没写。 **已答（2026-12-07）**：数点了 Show my working 并且发给了模型的次数。Cancel 的那次算不算仍然没定，T8 之前要答。
- **B4（挡 T2）** “一天”按谁的时区算。`CeilingHit` 写 "Back tomorrow morning"，用户假定是全球的。 **已答（2026-12-07）**：按学生自己的时区。
- **B5（挡 T8）** 接近上限时提醒一次（"a few more times today"），“接近”是剩几次，`open.md` 的占位数字里没有这一项。
- **B6（挡 T2）** 第一步里没有功能用到任务队列和实时房间。队列的 Cloudflare 实现可以顺手做并在 staging 上验证配置；实时房间要用 Durable Objects，没有使用方就没法验证。你的顺序写的是“六个接口”，`milestones.md` 写的是“六个接口和它们的 Cloudflare 实现”。 **已答（2026-12-07）**：实时房间只定接口。

### C. 按行号放批注：我认为做不稳的地方

- **C1（挡 T6）** “按纵向位置聚成行”在这些情况下会错：两列并排写；受力图这类跨很多行高的图；分式、上下标、积分号这类比一行高的式子；字写斜了。纸是无限画布，没有横线约束学生怎么写。 **2026-12-07 按批准的办法做了：并排的两列各算各的行，图自己算一行。斜着写和小记号有测试覆盖；高分式是已知的局限。**
- **C2（挡 T6）** 行号不稳定。每次增删笔画后重新聚行，编号会变。“那一行改写后 note 标签消失”需要一行在编辑前后有同一个身份，而且要定义什么叫“改写”（在行尾接着写算不算）。 **2026-12-07 定了：批注记住的是笔画，不是行号。标签什么时候消失在 T8 实现。**
- **C3（挡 T8）** 从出图到回答回来这段时间，学生如果继续写，回答里的行号对应的是旧的一页。`PracticeReading` 画板上工具栏还在，没说这时候能不能写。
- **C4（挡 T8）** 画板上的批注比“行”更细。`PracticeFeedback` 在第一行的 "85" 这个数下面画了紫色下划线，行号指不到一行里的某个数。
- **C5（挡 T6）** 打字的文本。`engineering.md` 把“把一页栅格化成图片”放在核心里，把“打字的文本”留在 TypeScript 和 DOM 里。按这个分工，核心出的图里没有打字的内容，聚行时也不知道有打字的行。 **2026-12-07 解决：出图挪到了页面里，打字的行和笔迹一起聚行、一起画。**
- **C6（挡 T6）** “一页”是多大。无限画布出成一张图，没有定义范围。写得多的时候整页缩小，字会小到读不清；各家模型对图片尺寸也有上限。 **2026-12-07 先定了：一页一张图，范围是所有内容的外框，长边最多 1600 像素。写得很长时字会变小，这个界限还没量。**
- **C7（挡 T9）** 第零步的测试集量不了行号方案。测试集是照片和平板上写好的页，都是图片，没有笔画数据，核心没法给它们聚行、印行号。里程碑的完成标准只有“读对了”和“守住了形式”，没有“批注落对了行”。T6 末尾的行号实验是我为补这个洞加的，只能用我们自己画布上写的页来做。 **2026-12-07 做了行号实验，见 T6 的结果；只在整齐的字体上验证过。**
- **C8（不挡）** `engineering.md` 说屏幕上写的和拍照上传的走同一条读题链路，但照片上的行号从哪来没有写。这是第二步的事。
- **C9（挡 T8）** “圆点停在正在读的那一行”。模型不会告诉我们它读到哪一行了。这个位置是真实的还是示意的，spec 没说。
- **C10（挡 T8）** 批注放在一行的右边。无限画布上那一行右边可能已经有字；反馈卡片固定在右下角 380 像素宽，也会盖住那里的笔迹。

### D. 画布上 spec 没覆盖的情况

- **D1（挡 T7）** 打字的文本怎么存在于纸上：点哪里就在哪里打，还是从上往下排；用什么字体（画板上的样例全是 Caveat 手写体，分不出哪些是打的）；橡皮、选择、撤销对它起不起作用。
- **D2（已处理，2026-12-07，见 T6 的结果）** 撤销。`engineering.md` 把撤销放在核心里，打字又不在核心里。工具栏只有一个 Undo，需要一条包含笔迹和打字的历史。
- **D3（挡 T7）** 选中之后能做什么。`ToolsHint` 写 "to move something or ask about it"，后半句是怪问题和知识点页面的功能。作答页上选中后出现哪些按钮，没有画板。
- **D4（挡 T7）** 鼠标能不能画。spec 写“检测到第一笔时自动开启笔迹”，`Settings` 里有 Automatic / Always / Never 给“把自己报告成鼠标的数位板”用，但设置页不在第一步里。只有鼠标的笔记本用户点了 Pen 工具之后会怎样，没有写。
- **D5（挡 T7）** `PenSpotted` 上选 "Type only" 之后，这个选择记多久、在哪里改回来（设置页不在第一步里）。
- **D6（挡 T7）** “数位板用户有快捷键”，是哪些键，没有列。
- **D7（挡 T7）** “做题过程按题保存，可以回看”。回看是指重新打开看到最后的样子，还是能回放书写过程。
- **D8（挡 T7）** 同一个账号在两台设备上打开同一道题同时写（完成标准要求笔记本和平板都能走通）。
- **D9（挡 T7）** 保存失败或断网。`Offline` 画板不在第一步的清单里。
- **D10（挡 T8）** 第二次点 Show my working 时，上一次留下的批注和 note 标签怎么处理。
- **D11（挡 T8）** 只有触屏、没有笔的设备（没配笔的平板）：单指是平移，就没有办法写字。是否只能打字，没有写。

### E. 登录、上传、删除缺的状态和文案

界面文案要照画板原文，下面这些情况没有画板，也就没有文案：

- **E1（挡 T4）** 验证码错了、过期了、试了太多次、重发太频繁、邮箱格式不对、邮件没发出去。 **2026-12-07 写了草稿，等你过目，见 T4 的结果。**
- **E2（挡 T4）** 退出登录的入口。画板上只有 `Settings` 里有 Sign out，设置页不在第一步里。 **2026-12-07 我先定了：顶栏右边。**
- **E3（挡 T5）** 文件太大、格式不支持（iPhone 的 HEIC、PDF）、上传失败。`UploadFail` 讲的是多页里缺了几页，不是这种情况。 **2026-12-07 写了草稿，见 T5 的结果。**
- **E4（挡 T5）** 删除一道题。便签说“单道题在书桌上删”，但 `PracticeHome` 上没有画删除的控件，也没有确认的文案。 **2026-12-07 我先定了，文案是草稿。**
- **E5（挡 T5）** 照片里的 EXIF。手机照片通常带拍摄地点。“按原图显示”如果连同原文件一起存和发给模型提供方，位置信息也跟着走。 **2026-12-07 我先定了：发出去之前在浏览器里重画，隐藏信息全部丢掉。**
- **E6（挡 T4）** 发码接口的滥用。任何人可以反复填别人的邮箱让我们发信。spec 没提限制，Cloudflare 的邮件服务会因为退信率高而停用账号（见第 2 节）。 **2026-12-07 我先定了几个数字，见 T4 的结果。**

### F. 要先成真才能上线的话

- **F1（挡 T8 的真模型部署）** `SignUp` 上把 "It isn't used for training" 当事实写了。`open.md` 把核实模型提供方条款列在“上线前”，但第一步就会把真学生的作答发给真模型。哪个模型接到 staging 上，哪个就要先核实。 **2026-12-07 查了 DeepSeek 的条款，见第 2 节“DeepSeek 的现状”。结论是现在的条款不支持这句话。**
- **F2（不挡）** `Privacy` 和 `AboutCompanion` 两张画板里写死了 "DeepSeek"。`open.md` 的占位清单只提到了“关于伴侣”页上的模型名。

### G. 文档之间对不上的地方

- **G1（不挡）** 便签说批注收成 "small dots"，spec 和 `PracticeNotes` 画板是写着 "note" 的小标签。按 spec。
- **G2（不挡）** 便签说 "Never mind" 停止读取，spec 的用语一节规定取消都叫 Cancel，`PracticeReading` 画板也是 Cancel。按 spec。
- **G3（挡 T8）** `rules.md` 规定故障由网站来说，标 "From [Name]"，不用“我”。`ReadFail` 画板是伴侣的样式（紫色圆点、衬线字），说的是 "I couldn't finish reading that."。CLAUDE.md 定的优先级里没有 `rules.md` 的位置。
- **G4（不挡）** spec“新用户”一节前一句说四次回到首页各问一个，后一句说“这三问”。画板是四张卡片。
- **G5（不挡）** 问卷子是否发回：spec 没提大考，便签和 `Settings` 写的是大考从不问。
- **G6（不挡）** 画板文件引用了 `./support.js`，仓库里没有这个文件。直接用浏览器打开时，可以点的画板和带 `{{ }}` 空位的画板不会正常工作。第一步的 15 张都是静态的，影响不大。

### I. 写指令文件时冒出来的（都挡 T8）

- **I1（重要，待定）** 模型除了正常的反馈，还可能回四种东西：有一处读不清要问（`unclear`）、空白页（`empty`）、不是物理（`off_subject`）、安全情况（`safety`）。spec 里前三种都有对应的说法（`PhotoCheck`、`TapEmpty`、`OffSubject` 画板），但这三张都不在第一步的画板清单里。第一步的页面遇到这四种回答各显示什么，没有定。
- **I2（重要，待定）** 页面上写了学生可能伤害自己或正在被伤害时，指令文件让模型只回一个 `safety:` 标记，不给反馈，由网站来说话。网站那段话说什么、指向哪里的求助渠道，spec 完全没有覆盖，需要人来写。这个机制本身也是我为了满足提示词规范加的，你可以否掉。
- **I3** `NoScheme` 画板上，没有评分标准时伴侣会加一句 "There is no mark scheme with this one, so this is my own reading of what the question wants."。第一步里永远没有评分标准，这句话是每次都显示、只显示一次，还是不显示，没有定。`NoScheme` 也不在第一步的画板清单里。 **已定（2026-12-07，你交给我定）**：每道题第一次给反馈时显示这句话，之后同一道题不再显示；不带画板上的 Add the mark scheme 按钮。这样 spec 要求的“没有评分标准时说明这是它自己的理解”做到了，又不用每次都重复。是不是第一次，从这道题有没有过反馈就能看出来，不用多存东西。
- **I4** 指令文件规定伴侣只用英文回答，不管学生用什么语言写。这是我按“界面是英文”推的，spec 没有说。 **已定（2026-12-07）**：就这样。

### H. 地区

- **H1（挡 T8）** `engineering.md` 的“没定”里已经写了：有些模型提供方按请求来源地区拒绝，而 Worker 在离用户近的机房运行。第一步接真模型时就会碰到，取决于你和测试的学生在哪。处理办法见第 2 节。
- **H2（已关闭）** 用户按国际互联网来考虑，不为中国大陆的访问做特别安排。

---

## 5. 需要你做的事

密钥一律不进仓库，也不要贴在对话里。本地放 `.dev.vars`（已经在 `.gitignore` 里），staging 和 production 用 `wrangler secret put`，CI 用 GitHub 仓库的 Secrets。

### T1 之前

1. **Cloudflare 账号，开通 Workers Paid（每月 5 美元）。** `engineering.md` 已定用付费档；另外邮件服务在免费档只能发给账号里验证过的地址，发给任意学生邮箱必须是付费档（查过）。
2. **在这台机器上登录 wrangler。** 我装好 wrangler 之后，你运行一次 `npx wrangler login`，浏览器里授权。我替你做不了这一步。
3. **装 Rust。** 这台机器上没有 `rustc` 和 `cargo`。下载并运行安装程序这一步要你来做，或者你明确说让我做。三条命令，依次运行：

   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```

   ```bash
   rustup target add wasm32-unknown-unknown
   ```

   ```bash
   cargo install wasm-pack --version 0.15.1 --locked
   ```

### T2、T3 之前

4. ~~定第零步要比的模型~~ **已定：Workers AI 上的 DeepSeek V4.1 Flash。** 需要你做两件事。一，在 Cloudflare dashboard 里建一个 API token（My Profile → API Tokens → Create Token，用 Workers AI 的模板），填进 `worker/.dev.vars` 里 `CLOUDFLARE_API_TOKEN=` 的后面；account id 我已经替你填好了。评测脚本在你的笔记本上跑，要靠这个 token 调 Workers AI。二，提交限速的申请表（第 2 节有说明）。
5. **手写两三页样例。** 你自己做一道物理题，拍照一页、平板上写一页，连同题目的图放进 `evals/data/`。测试集到位之前脚本和对照页用它们跑通。我只能生成印刷体的假样例，测不出读手写的能力。
6. **开始收集测试集**（二三十页真实作答，照片和平板写的都要）。格式在 T3 做完后写进 `evals/README.md`。

### T4 之前

7. **一个域名，DNS 托管在 Cloudflare。** Cloudflare 的邮件服务要求发信域名用 Cloudflare DNS（查过）。域名加进账号后，在 dashboard 的 Email Service 里把它 onboard 成发信域名，SPF、DKIM、DMARC 记录会自动加上。产品名还是占位，可以先随便用一个你已有的域名的子域名。
8. **看一眼新账号的每日发信额度。** 文档只说“新账号从保守的额度开始”，没有给数字。onboard 之后在 dashboard 里能看到，告诉我一声。

### T7 之前

9. **告诉我你用来测试的带笔平板是哪一台**（iPad 配 Apple Pencil、安卓平板、Surface）。这决定重点适配哪个浏览器的笔输入。真机上的手感只能你来试，我在无头浏览器里模拟不了笔的压感和防误触。

### T8 接真模型之前

10. **核实所选模型提供方的条款**：API 数据是否用于训练（问题 F1）。

### 生产环境建库之前（不急）

11. **定数据放在哪个司法辖区。** D1 数据库和 R2 存储桶的 jurisdiction（`eu` 等）只能在创建时设，建好之后不能改（查过）。staging 的库可以随便建、随时重建，所以这件事不挡开发；production 的库建之前要定，它和 `open.md` 里“欧盟学生的数据跨境传输”是同一件事。

---

## 以后要改回画板原文的文案

第一步做出来的功能比画板上说的少，所以有几句话暂时换成了只说现在能做的事（2026-12-07 你批准直接应用）。画板的原文都还留在代码里，功能做出来之后要换回去。

| 在哪 | 画板原文 | 现在显示的 | 什么时候改回 |
|---|---|---|---|
| 书桌的标题 | Bring whatever you have | Bring a question | 能带整张卷子、作答、评分标准之后 |
| 书桌的说明 | One question or a whole paper, your working, a mark scheme. Photos or PDFs, all in one go. I'll sort out which is which. | Take a photo of the question you are working on and bring it here. | 同上 |
| 书桌的按钮 | Choose files | Choose a photo | 能一次选多个文件之后 |
| 首页第一步 | A photo or a PDF of whatever you are working on. | Take a photo of the question you are working on. | 能收 PDF 之后 |
| 首页第二步 | On your own paper, or on the page here. | Write your working on the page here. | “在纸上做”做出来之后（第二步里程碑） |

怎么改回：书桌的三句在 `web/src/copy/desk.ts` 的 `firstMilestone`，首页的两句在 `web/src/copy/sign-in.ts` 的 `firstMilestoneSteps`。删掉对应的条目，页面就会用回同一个文件里 `fromBoards` 的原文。

另外有三处是去掉了链接，页面做出来之后要加回（见 T4 的结果）：首页页脚的 "See where the money goes"，注册页的 "terms" 链接和 "What happens to what you bring"。

## 以后再说

不在主线上、读文档时冒出来的东西记在这里，不展开：

- 自动部署（合进 main 后自动发 staging）。
- 界面的端到端自动测试。第一步先靠截图对照和手动走查。
