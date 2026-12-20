# 已知问题与待办缺陷（KNOWN ISSUES）

> 记录**已定位但尚未修复**的缺陷，供后续认领。
> 放在这里是为了避免"查一遍、再花一遍时间"，也避免多人同时修同一个问题。
>
> 修复时请把对应条目勾掉并注明 PR 号。

## 领取规则

- 认领前先在 GitHub Issue 里留言，避免和其他 Agent 撞车（见 [`COLLABORATION.md`](COLLABORATION.md)）。
- **改动前先确认文件是否落在「安全区」**——如果目标文件正被别的 Agent 改动，先协调。

---

## A. 渲染性能（文件：`src/render/carpet.js`、`src/render/scene.js`）

### A1. 地毯状态纹理每帧重传（MINOR，性能）

- `src/render/scene.js` 每帧调用 `carpet.update(world)`（含暂停时也不停）；
- `src/render/carpet.js` 每次都遍历 2 × 128 × 128 = 32768 个格子写 `Uint8Array`，
  并把两张 128×128 RGBA 纹理标 `needsUpdate`。
- 合计约 **100 万次/秒**的格子写入 + **约 7.7 MB/s**的纹理上传，
  而这些数组其实只在「工具作用到网格」时才变化。

**建议改法**：给 `World` 加一个自增的 `version`（在 `applyTool` 里 `++`），
`carpet.update()` 只在 `world.version` 变化时才重算纹理。

> 风险提示：`src/sim/world.js` 与 `src/render/scene.js` 都是 issue #2 的预计改动文件，
> 要么等 #2 合并后再动，要么在动手前先看 `git branch -r` 确认没人正在改。

### A2. 任务卡缩略图每次都重新绘制（MINOR，性能）

- `src/render/textures.js` 的 `renderCarpetPreview` 每次调用都新建一张 128×128 canvas
  并从零重绘纹样（`drawShag` 单次就要 9000 次 stroke）。
- 任务列表每次渲染要画 6 张卡片，返回列表时又画一遍。

**建议改法**：按 `style` 缓存生成好的 pattern / 离屏 canvas，复用即可。

### A3. 粒子数组用 `shift()` 出队（MINOR，性能）

- `src/render/particles.js` 的 `spawn()` 用 `items.shift()` 移除最旧粒子，
  到达 900 上限后每次生成都是 O(n) 搬移，喷雾 110 粒/秒时会持续触发。
- 同文件的 `clear()` 目前是死代码（每次进关都新建 `Particles` 实例）。

**建议改法**：改成 ring buffer（`head` 索引 + 定长数组），或直接删掉 `clear()`。

---

## B. 音频（文件：`src/audio/audio.js`）

### B1. 环境底噪在切屏后仍然播放（待确认是否有意为之）

- `silence()` 只把 `noiseGain` / `oscGain` 归零，**没有碰 `ambGain`**（初值 0.05）。
- 因此首次用户手势之后，任务列表、暂停遮罩、结算页都会一直有一层很轻的底噪。
- PRD §F8 明确要求「环境底噪」是正式特性，`silence()` 的注释也只说「停止所有**工具**声」，
  所以**这更像是设计如此而非 bug**——需要产品确认。

**如果判定为 bug**：`silence()` 里加一行
`this.ambGain.gain.setTargetAtTime(0, t, 0.08);`，
并在需要恢复的地方（进关 / `update()` 里 `active` 为真时）重新抬起来。

### B2. 白噪声缓冲区首尾不连续（MINOR，听感）

- 2 秒的白噪声 buffer 直接循环播放，接缝处会有周期性的"咔哒"。
- 建议做首尾交叉淡化，或改用可无缝循环的噪声生成方式。

### B3. 未知工具 id 会留下上一个工具的增益（MINOR，当前不可达）

- `update()` 先赋值 `this.tool = toolId`，再 `if (!cfg) return;`，
  所以传入未知 id 时旧工具的滤波与增益不会被归零。
- 目前 `TOOLS` 是穷举的，走不到；但 #2 要加第 6 件工具时容易踩到。

---

## C. 工具与脚本

### C1. `scripts/balance.mjs` 的速度参数只认位置参数（MINOR，开发体验）

- `const SPEED = Number(process.argv[2]) || 70;`
- `node scripts/balance.mjs --verbose 100` 会**静默地**按 70 跑（`Number('--verbose')` → NaN → 70）。
- `Number('0') || 70` 同样回落到 70，所以也测不出 0 速。

**建议改法**：遍历 `argv`，把 `--verbose` 之类的开关摘掉，剩下的第一个位置参数才当速度。

> 风险提示：`scripts/balance.mjs` 是 issue #1 改过的文件，#2 也可能再改。
> 建议等 #2 合并后再动，避免同名行冲突。

### C2. `src/style.css` 的 `.hint-bubble.fade` 是死规则（MINOR）

- `src/style.css:310` 有 `.hint-bubble.fade { opacity: 0; }`，但 JS 从来不给提示气泡加 `fade` class
  （`src/main.js` 的 `setHint()` 只切换 `warn`）。要么删掉这条规则，要么把淡出逻辑补上。

---

## D. 文档漂移（`docs/PRD.md`、`README.md`）

以下几处文档与代码已经对不上，建议由熟悉 PRD 的人统一回写：

| 位置 | 文档写的 | 代码实际 |
|---|---|---|
| PRD §3.4 步骤 1 | 「干燥可吸灰尘 ≤ 初始的 8%」 | `P.step1VacuumFrac = 0.88` → 剩 **12%**（§5 的注脚写的是 88%，与 §3.4 表自相矛盾） |
| PRD §3.4 步骤 2 | 「喷到（sol ≥ 0.4）」 | `P.step2SolLevel = 0.35` → **0.35** |
| PRD §3.4 步骤 4 | 「泡沫 ≤ 初始峰值的 25%」 | `P.step4FoamAvg = 0.03`（绝对值阈值，不是初始值的 25%） |
| PRD §7.1 目录 | 列了 `src/render/tools.js` | 该文件不存在，5 件工具的模型在 `src/render/scene.js` 里 |
| PRD §7.1 目录 | 未列 `src/sim/dirt.js`、`src/sim/tools.js` | 两个文件都存在且是核心模块 |
| README「目录」 | 「tests/ vitest 单元测试（45 条）」 | 实际条数更多，且每次提交都在变，建议改成"见 `npm test`" |

> 风险提示：`docs/PRD.md` 与 `README.md` 都被 issue #1 / #2 改动过。
> 修文档时**只改需要的那几行**，不要整段重写——整段覆盖是并行开发里最常见的冲突来源。

---

## E. 已确认并修复

- [x] **`src/sim/storage.js`：best 条目损坏会永久锁死纪录**
  旧存档里 `best: {"entrance": 812}`（值不是对象）会让 `prev.finalScore` 变成 `undefined`，
  于是 `newBest` 永远为 `false`，该关再也无法刷新纪录；任务卡还会渲染成「最佳 undefined 分」。
  → 已加 `sanitizeBest()` 逐条校验，并补了回归测试。
- [x] **`ops/deploy.sh`：先删线上目录再解包，解包失败会导致站点 404**
  → 改为「解到暂存目录 → 校验 → 改名切换 → 失败自动回滚」。
- [x] **`ops/deploy.sh`：参数拼错会触发真实线上部署**
  → 改为解析全部参数，未知参数直接报错退出；补 `--help`。
- [x] **`ops/deploy.sh`：每次运行泄漏一个 0 字节临时文件**
  → 改用 `mktemp -d` + 目录级 trap。
- [x] **`ops/deploy.sh`：curl 失败时 HTTP 码显示成 `000000`**
  → 去掉 `|| echo 000`（`-w` 自己就会输出 000）。
- [x] **`ops/deploy.sh`：`shasum` 在 Linux 上不存在**
  → 增加 `sha256sum` / `shasum` 自动选择。
