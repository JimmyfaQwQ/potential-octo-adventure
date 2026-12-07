# potential-octo-adventure

仓库名和产品名都是占位，界面里写作 `[Name]`。

一个给中学物理学生用的学习伴侣网站：学生带自己的题来，在屏幕或纸上写，伴侣看他写的东西，说一处做得好的和一个可以改的方向。免费，开源，靠捐款运行。

现在的状态：交互设计已定，代码刚搭好骨架。设计从 [docs/README.md](docs/README.md) 读起，进度和计划在 [PROGRESS.md](PROGRESS.md)。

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
