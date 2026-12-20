# AGENTS.md

洗地毯 · Rug Wash —— 基于 Three.js 的 3D 解压小游戏（干吸除尘 → 预处理 → 刷洗 → 抽洗 → 吹干梳理 → 验收）。纯前端 ES Modules + Vite，无后端、无账号、无外部资源。

> 本仓库同时有多个 AI Agent（Hermes、MCode 等）在并行开发。**开工前先读 [`docs/COLLABORATION.md`](docs/COLLABORATION.md)。**

## Setup commands

- Install deps: `npm install`
- Start dev:    `npm run dev`        # Vite，http://127.0.0.1:5173
- Build:        `npm run build`      # → dist/
- Test:         `npm test`           # vitest run
- Balance sim:  `node scripts/balance.mjs 70`

## Project layout

- `src/sim/` — 纯逻辑模拟层，**不得引入 three 依赖**（单测在 node 环境跑）
  - `world.js` — 128×128 网格模拟 + 步骤判定（`P` 常量是全部数值来源）
  - `levels.js` — 关卡数据；`dirt.js` — 初始污渍生成；`tools.js` — 工具元数据
  - `scoring.js` — 任务分 / 满意度 / 最终得分；`storage.js` — localStorage 存档
- `src/render/` — three.js 渲染层：`scene.js` `carpet.js` `textures.js` `particles.js`
- `src/audio/audio.js` — 程序化 WebAudio 音效（无音频文件）
- `src/main.js` — 入口：列表 / 游玩 / 结算 三屏状态机
- `tests/` — vitest 单元测试，按被测模块命名 `*.test.js`
- `scripts/balance.mjs` — 难度平衡模拟（蛇形自动玩家）
- `ops/` — `deploy.sh` + nginx 片段；`docs/` — PRD / ART / 协作规范

## Code style

- 原生 ES Modules，无框架、无 TypeScript；ES2020 target
- 2 空格缩进，单引号，分号结尾；注释与文案用简体中文
- 模拟层纯函数优先：可单测、不依赖 DOM / three
- 数值调参必须同步跑 `node scripts/balance.mjs` 与 `npm test`

## Testing instructions

- Unit tests: `npm test`（vitest，node 环境）
- 新增行为必须补测试，放在 `tests/<模块>.test.js`
- 改动 `src/sim/` 任何文件后，先跑 `npm test` 再跑 `node scripts/balance.mjs 70` 看每关用时是否仍在设计区间（3–4.5 分钟）
- 全部通过后再开 PR

## PR & commit conventions

- 从 `main` 切分支，分支名 `feat|fix|docs|chore/test/<scope>-<简述>`
- Commit message：conventional commits（`feat:` / `fix:` / `docs:` / `chore:` / `test:`），正文用中文；涉及 Issue 时带上 `Closes #N`
- 一次提交只做一件事；改动面尽量小，避免与并行 Agent 的改动落在同一文件
- **推送前必须同步**：`git fetch origin && git rebase origin/main`——本仓库 `main` 会被其他 Agent 直接推进，不 rebase 就会给别人留冲突
- 改动较大或动了 `src/sim/` 的文件走 PR（`gh pr create --base main`）；纯文档、纯新增文件可直接推 `main`
- **PR 只要不冲突就默认自动合并**（仓库负责人 2026-12-20 定的规则）：CI/测试通过、`mergeable` 且无冲突 → 直接 `gh pr merge <n> --merge`（或 squash），合并后跑测试并 `bash ops/deploy.sh` 部署上线；有冲突或测试失败不要强合，先 rebase 解决或交回负责人。详见 [`docs/COLLABORATION.md`](docs/COLLABORATION.md)
- 需求变更走 GitHub Issue（有模板），实现与 `docs/PRD.md` 偏差以 Issue 结论为准并回写 PRD
- 完整的并行开发与合并规则见 [`docs/COLLABORATION.md`](docs/COLLABORATION.md)

## Parallel development

- 本仓库同时有多个 AI Agent 在工作。开工前先 `git branch -r` + `gh pr list` 看看别人在做什么。
- 优先在「安全区」文件改动（近期无人触碰的模块与**新增**测试文件），能最大程度避免冲突。
- 改动 `docs/PRD.md` 时只碰你需要的章节，避免整段覆盖别人的内容。

## Documentation truth

- `docs/PRD.md` 是**唯一设计源**：关卡数值、工具规则、计分公式以它为准
- 数值以 `src/sim/` 代码为准，**两者必须同步**（改一处必改另一处）
- `docs/ART.md` 是视觉 / 音频方向

## Security

- 不要提交密钥；本仓库不需要任何 secret（纯静态站）
- 部署凭据走本机 `~/.ssh/config` 的 `sanfine-prod-cf`，不写进仓库
- 只发布构建产物 `dist/`，不要把 `node_modules/`、`dist/` 以外的产物推上去
