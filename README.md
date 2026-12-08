# potential-octo-adventure

仓库名和产品名都是占位，界面里写作 `[Name]`。

一个给中学物理学生用的学习伴侣网站：学生带自己的题来，在屏幕或纸上写，伴侣看他写的过程，说哪里成立、哪里要再看。免费，开源，靠捐款运行。

现在的状态：第一步（一道题，在屏幕上，走通）的功能已经做完，部署在测试站上，正在做实测。学生可以用邮箱验证码登录、带一道题的照片来、在点阵纸上手写或打字、点 Show my working 让伴侣看。

- 要做什么：[docs/spec.md](docs/spec.md)，画板在 [docs/mockup/](docs/mockup/boards.md)。
- 已经定下的事：[docs/decisions.md](docs/decisions.md)。
- 做到哪了、还要定什么：[PROGRESS.md](PROGRESS.md)。
- 伴侣收到的指令原文：[companion/instructions.md](companion/instructions.md)。

## 开发

需要 Node 22.12 以上、Rust（版本见 `rust-toolchain.toml`）和 wasm-pack 0.15.1。

```bash
npm install
npm run build:core   # 把 core/ 编成 wasm，改了 Rust 之后要重跑
npm run dev          # 页面和 /api 都在 http://localhost:5173
npm test
npm run eval -- --model fake   # 第零步的评测脚本，见 evals/README.md
```

密钥放在 `worker/.dev.vars`（照 `worker/.dev.vars.example` 填），这个文件不进仓库。

四块：`core/`（笔迹核心，Rust → wasm）、`web/`（前端）、`worker/`（后端）、`evals/`（模型测试）。

协议：AGPL-3.0。
