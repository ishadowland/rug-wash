# 多 Agent 协作与合并规则（COLLABORATION）

> 本仓库同时有多个 AI Agent 与人类开发者在并行工作（Hermes、MCode、产品经理 Gitncoding 等）。
> 本文是**并行开发时的合并规则**，配合 [`AGENTS.md`](../AGENTS.md) 使用。
> 目标：让任何一方都能独立推进一个 Issue，并且**几乎不产生合并冲突**。

---

## 1. 基本原则

1. **一个 Issue = 一个分支 = 一个 PR（或一组连续 commit）。** 不把两件事塞进同一次推送。
2. **仓库现状：`main` 是直接推送的**（截至目前 4 次提交都直接落在 `main`，仓库里还没有过 PR）。
   既然 `main` 会被别的 Agent 随时推进，**每一次推送前都必须重新同步**：
   ```bash
   git fetch origin && git rebase origin/main
   ```
   跳过这一步的后果很具体：别人的 commit 改了 `src/sim/world.js`，你基于旧版本 push，
   下一位合并者就要手工解冲突——而这种冲突**本可以完全避免**。
3. **动手前先同步。** 认领任务前先看仓库里有没有别人已经开了分支：
   ```bash
   git fetch origin
   git branch -r                      # 看别人在做什么
   gh pr list --state open           # 看有没有在途 PR
   gh issue list --state open         # 看有没有人已经认领
   ```
4. **Issue 是唯一的领单机制。** 在 Issue 下留言认领（写清计划改哪些文件），再动手。

---

## 2. 分支规范

| 类型 | 分支名 | 例子 |
|---|---|---|
| 功能 | `feat/<scope>-<简述>` | `feat/detergents-hp` |
| 修复 | `fix/<scope>-<简述>` | `fix/step-freeze` |
| 文档 | `docs/<简述>` | `docs/prd-cleanup` |
| 测试 / 基建 | `chore/<简述>` | `chore/ci-workflow` |

- 从**最新的 `origin/main`** 切分支：`git fetch origin && git checkout -b feat/xxx origin/main`
- 分支存活期尽量短（建议 ≤ 3 天）。长期未合并且改动面变大时，冲突成本指数上升。

---

## 3. Commit 规范

Conventional Commits，正文用简体中文：

```
feat: 增加三种清洁剂与地毯 HP 体系
fix: 修复步骤判定卡死与悬浮污渍边界
docs: 同步 PRD §3.1 关卡表的 HP 列
test: 补充 world 的 HP 磨损用例
```

- 一个 commit 只做一件事；不要把「格式化全仓」和「功能改动」混在一起（后者会制造假冲突）。
- 改动 `src/sim/` 的**数值**时，同一个 commit 内一并更新 `docs/PRD.md` 对应章节与 `tests/`，否则 PR 会被打回。

---

## 4. 降低冲突概率：改动面选择

本仓库冲突高发的文件（多人同时改就会冲突）：

| 文件 | 为什么高发 |
|---|---|
| `src/sim/world.js` | 网格模拟与 `P` 常量，功能改动几乎都碰 |
| `src/sim/levels.js` | 关卡数据，加关卡就碰 |
| `src/sim/scoring.js` | 计分公式 |
| `src/main.js` | 三屏状态机、事件绑定、键盘 |
| `index.html` / `src/style.css` | HUD / 工具栏 / 结算页结构 |
| `tests/world.test.js` `tests/scoring.test.js` | 大家都在同一文件追加用例 |
| `docs/PRD.md` | 需求变更都要回写 |
| `scripts/balance.mjs` | 加数值报表 |

**降冲突手法（按优先级）：**

1. **新开文件而不是往老文件里塞。** 新增用例写进 `tests/<新模块>.test.js`，不要都追加到 `tests/world.test.js`。
2. **纯新增模块放新文件。** 例如 `src/sim/detergents.js`，而不是把常量硬塞进 `src/sim/tools.js`。
3. **UI 改动尽量只碰 CSS。** 能用 class 解决就不要改 `index.html` 的结构。
4. **一次只动一类文件。** 逻辑、渲染、文案分开 commit。
5. **改数值优先改数据而不是改逻辑。** 例如新增关卡优先在 `levels.js` 追加一条记录，而不是给 `levels.js` 里的既有分支打补丁。

---

## 5. 冲突高发场景与处理

### 5.1 两个人同时改了 `world.js` 的同一段

- **预防**：开工前先看 `git branch -r`，若发现他人分支已改同一文件，在 Issue 里协调归属。
- **发生时**：**不要**用 `git checkout --ours/--theirs` 硬解。
  1. `git fetch origin && git rebase origin/main`
  2. 逐个 hunk 人工合并，保留双方语义
  3. 合并后**必须**跑 `npm test` 与 `node scripts/balance.mjs 70`
  4. 若双方语义确实互斥（例如同一常量取不同值），**不要自行取舍**——回到 Issue 让负责人拍板。

### 5.2 数值冲突（同一个 `P` 常量两人都改了）

- 先看两边改动的**意图**（Issue 里会写），取更合理的一组，并在 commit message 里写清楚为什么。
- 数值改动必须附 `node scripts/balance.mjs 70` 的输出对比（每关用时、清洁率、损伤率）。

### 5.3 文档冲突（`docs/PRD.md`）

- 以 **Issue 结论**为准：Issue 里定了的数值/规则，写进 PRD；PRD 里没写但 Issue 定了的，补写。
- 冲突时保留两边新增章节，**不要**整段覆盖。

---

## 6. PR 流程

改动较大、或改动了 §4 列出的高发文件时，**开 PR**；纯文档、纯新增文件的小改动可以直接推 `main`。

```bash
# 1. 同步 + rebase（推送前必做，冲突最小）
git fetch origin
git rebase origin/main

# 2. 推送分支
git push -u origin feat/<scope>-<简述>

# 3. 开 PR
gh pr create --base main --fill
```

PR 描述必须包含：

- [ ] 关联的 Issue（`Closes #N`）
- [ ] **本 PR 改动了哪些文件**（便于对方判断是否与自己的改动重叠）
- [ ] 改了哪些数值，以及 `node scripts/balance.mjs 70` 的前后对比
- [ ] `npm test` 与 `npm run build` 均通过
- [ ] 若改动了 `src/sim/`，说明 `docs/PRD.md` 是否已同步

**Agent 不自行合并。** PR 保持 open，由仓库负责人或 PR 作者确认后合并。合并方式优先 **Squash merge**（保持 `main` 线性、commit message 干净）。

> 直接推 `main` 时，commit message 同样要带 `Closes #N`，方便回溯。

---

## 7. 合并顺序建议

并行推进时，按依赖关系合并，避免后合的那个 PR 需要大改：

```
CI / 文档 / 规范        ← 任何时候可合，不依赖别人
纯新增模块（无改动老文件）← 随时可合
改 UI / 事件绑定           ← 依赖 sim 层接口定稿后合
改 sim 数值 / 计分公式      ← 依赖其他 sim 改动合完后合
```

---

## 8. 当前在途工作（自动维护）

> 认领任务时在此登记，避免撞车。**以 `git branch -r` 与 `gh pr list` 的实时结果为准**，本表只是快照。

| 分支 | Issue | 负责方 | 状态 | 主要改动文件 |
|---|---|---|---|---|
| `feat/ci-tests-collab-rules` | — | MCode | 🟡 PR #3 待合并 | `.github/workflows/ci.yml`、`.github/pull_request_template.md`、`AGENTS.md`、`docs/COLLABORATION.md`、`docs/KNOWN_ISSUES.md`、`tests/dirt.test.js`、`tests/playthrough.test.js`、`src/sim/storage.js`、`tests/storage.test.js`、`ops/deploy.sh` |
| `feat/car-pressure-washer` | `#2` | MCode | 🟡 PR #8 待合并 | `src/sim/{mats,steps}.js`（新）、`src/sim/{dirt,levels,materials,tools,world}.js`、`src/render/{carpet,scene,textures}.js`、`src/audio/audio.js`、`src/main.js`、`scripts/balance.mjs`、`tests/car.test.js`（新）、`tests/levels.test.js`、`docs/PRD.md`、`README.md` |
| `feat/issue-4-camera-controls` | `#4` | Hermes | 🟡 分支已推送 | `src/render/cameraRig.js`（新）、`src/render/scene.js`、`src/main.js`、`index.html`、`src/style.css`、`tests/cameraRig.test.js`（新）、`docs/{ART,PRD}.md`、`README.md` |
| `feat/issue-5-audio-realism` | `#5` | Hermes | 🟡 分支已推送 | `src/audio/audio.js`、`tests/audio.test.js`（新）、`docs/{ART,PRD}.md`、`README.md` |
| — | `#1` | Hermes | ✅ 已合入 `main`（`e880b25`） | `src/sim/{detergents,materials}.js`（新）、`src/sim/{levels,world,scoring}.js`、`src/main.js`、`src/render/scene.js`、`index.html`、`src/style.css`、`tests/detergents.test.js`（新）、`scripts/balance.mjs`、`docs/PRD.md`、`README.md` |

### 已知的跨分支冲突点（2026-12-20 实测）

`git merge-tree --write-tree --name-only <A> <B>` 的实测结果：

| 组合 | 冲突文件 | 解法 |
|---|---|---|
| PR #8 ↔ `feat/issue-4-camera-controls` | `src/main.js` | 双方都在 `startLevel()` 加了一行，**两句都保留** |
| PR #8 ↔ `feat/issue-5-audio-realism` | `src/audio/audio.js` | #5 重写了音效配方表（`CFG` → `VOICES`），**按新格式补一条 washer 配方** |
| PR #3 ↔ 其它任何分支 | 无 | — |

> `README.md` 与 `docs/PRD.md` 是最容易撞车的文件。改之前先看一眼上面的表：
> 正在被别人改的文件，尽量换段落写；实在躲不开就在 PR 里写清楚解法。

### #1 已合入后，仍然**很少被并行改动**的文件

`#1` 之后，下列文件基本是"安全区"——把改动放这里可以最大限度避免冲突：

```
src/sim/dirt.js        src/sim/tools.js        src/sim/storage.js
src/render/textures.js src/render/carpet.js    src/render/particles.js
src/audio/audio.js     ops/deploy.sh           vite.config.js
tests/dirt.test.js     tests/storage.test.js   tests/world.test.js
tests/scoring.test.js  tests/levels.test.js    .github/**
docs/ART.md
```
