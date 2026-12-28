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
  并把三张 128×128 RGBA 纹理标 `needsUpdate`。

**2026-12-28 实测修正**：`carpet.update` 的 JS 侧耗时只有 **0.138 ms/帧**
（32768 格 × 60 fps ≈ **200 万格/秒**的浮点写 + 取整），不是瓶颈；
真正的开销在 GPU 侧纹理上传，且**内容本来就每帧都在变**，没有"没变化就不必重传"的空间：

- `world.update(dt)` 里泡沫每帧自然消退（`P.foamDecay`）、湿度每帧蒸发（`P.evap`）、`loosen` 每帧累积；
- 因此纹理像素每帧都不同，**按 `world.version`（仅在 `applyTool` 里自增）跳过重算会让泡沫消退与湿度蒸发动画冻住**，
  属于会引入可见 bug 的错误优化。

> 结论：**不要**按"加版本号跳过重算"的方向改。若要优化，只有一条安全的路：
> 把 `foamKind` 这类低频量从每帧重写的 3 张纹理里拆出去、或降低上传分辨率，
> 但这会牵动 `carpet.js` 的着色器与 issue #10 的泡沫形态渲染，属于独立一轮评估。

### A2. 任务卡缩略图每次都重新绘制（MINOR，性能）—— ✅ 已修

- `src/render/textures.js` 的 `renderCarpetPreview` 每次调用都新建一张 128×128 canvas
  并从零重绘纹样（`drawShag` 单次就要 9000 次 stroke）。
- 任务列表每次渲染要画 7 张卡片，返回列表时又画一遍。

**2026-12-28 实测**（Chrome / Metal）：从关卡返回任务列表的整段重绘约 **174 ms**，其中
`buildDirt` 7 关合计 **54 ms**（`car` 单关 **32 ms**，其余 6 关都在 3 ms 以内），纹样描边本身只有 ~5 ms。
真正贵的是 `car` 关的泥沙/轮廓生成，不是 canvas 描边。

**2026-12-29 定位到真正的根因**（比「缓存 buildDirt」更靠底层）：
`buildDirt(car)` 的耗时几乎全部花在 `maskToMats()` → `cellInMats()` 上——
它对**每一个网格格**都调一次 `cellInMat()`，而 `cellInMat()` 每次都重跑一遍
`matOutline()` 的**贝塞尔倒角重采样**（12 个顶点 × 7 段采样）。
汽车脚垫关卡 16384 格 × 3 块脚垫 → 上万次重采样，
单是 `matOutline()` 就要 37.6 ms / 16384 次。

→ 已修：轮廓与区域都做了缓存（见 §E），`car` 关 `buildDirt` **28.5 ms → 6.7 ms**（快 4.3×），
7 关合计 54 ms → 29 ms。

> 原先的备选方案「缓存 `buildDirt(level)` 的结果」**没有采用**：
> 它返回的是 `Float32Array`，而 `world.js` 会 `set()` 进网格、`textures.js` 直接读，
> 要缓存就得返回副本或加冻结约定，徒增耦合；
> 而缓存轮廓本身是**纯几何计算**、无副作用，缓存它更安全也更彻底。

> 剩余可做（未做，收益小）：按 `style` 缓存 canvas pattern（纹样描边 ~5 ms）。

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

### B2. 白噪声缓冲区首尾不连续（MINOR，听感）—— **2026-12-28 实测后判定为不成立**

- 2 秒的白噪声 buffer 直接循环播放，原以为接缝处会有周期性的"咔哒"。
- **实测结论**：接缝跳变 `|d[0] - d[len-1]|` 实测 **0.185**，而 buffer **内部相邻样本的平均跳变就有 0.669**、
  最大 1.99。白噪相邻样本本就相互独立，接缝处的跳变与普通样本无异，
  经带通/低通滤波后更不可能形成可听的瞬态——**不存在"咔哒"**。
- 因此**不需要**做首尾交叉淡化；那反而会引入低频调制。若日后仍听到规律咔哒，
  应查 `src/audio/audio.js` 的振荡器层（`VOICES` 的 `osc`）或增益包络，而不是噪声 buffer。

### B3. 未知工具 id 会留下上一个工具的增益（MINOR，当前不可达）

- `update()` 先赋值 `this.tool = toolId`，再 `if (!cfg) return;`，
  所以传入未知 id 时旧工具的滤波与增益不会被归零。
- 目前 `TOOLS` 是穷举的，走不到；但 #2 要加第 6 件工具时容易踩到。

---

## C. 工具与脚本

### C1. `scripts/balance.mjs` 的速度参数只认位置参数（MINOR，开发体验）—— ✅ 已修

- 旧写法 `const SPEED = Number(process.argv[2]) || 70;`
- `node scripts/balance.mjs --verbose 100` 会**静默地**按 70 跑（`Number('--verbose')` → NaN → 70）。
- `Number('0') || 70` 同样回落到 70，所以也测不出 0 速。

**已修**（2026-12-28）：参数解析抽到 `scripts/balanceArgs.mjs`（新增），`balance.mjs` 改为调用它。
开关与位置参数分开解析；速度必须 > 0；清洁剂必须是已知 id；非法输入打印用法并以退出码 2 结束。
补 `tests/balanceArgs.test.js`（9 条）。`node scripts/balance.mjs 70` 输出与改动前逐字节一致。

### C2. `src/style.css` 的 `.hint-bubble.fade` 是死规则（MINOR）

- `src/style.css` 有 `.hint-bubble.fade { opacity: 0; }`，但 JS 从来不给提示气泡加 `fade` class
  （`src/main.js` 的 `setHint()` 只切换 `warn`）。要么删掉这条规则，要么把淡出逻辑补上。
- 注：2026-12-28 实测该规则所在行号已不是 310（样式文件被 issue #19 的胶片分级改动过），
  按类名搜索即可定位。

---

## D. 文档漂移（`docs/PRD.md`、`README.md`）

> ✅ 本节已于 2026-12-28 全部回写（见 §E）。下面是当时的清单，留档备查。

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

- [x] **HUD 的 HP 条「画了但没人写」——HP 永远是初始的 100%**（issue #1）
  → 2026-12-29 修：`index.html` 里一直有 `#bar-hp` / `#val-hp` 两个元素，
  PRD §4.0「HUD 的 HP 条实时显示剩余 HP%」与 §8 验收标准「HUD 显示 HP」也都写了，
  但 `src/main.js` 的 `updateHud()` 只写洁净 / 损伤 / 湿度三条，
  **`src/` 下没有任何一处引用过 HP 那两个 id** → HUD 上的 HP 永远停在初始值 100%，
  玩家把地毯磨成什么样都看不见（只有结算页的备注里有 HP）。
  真实浏览器实测确认：波斯关用爆炸盐猛刷后 sim 层 hp 78.5/80（ratio 0.981），
  HUD 仍显示 100% 且 `#bar-hp` 的 `style.width` 为空串。
  → 新增 `src/render/hud.js`：`hudMeters()`（纯函数，取值 + 告警判定）
  与 `applyHud()`（写 DOM）；`main.js` 的 `updateHud()` 改为统一调 `applyHud(hudMeters(s))`。
  → HP 低于 `HP_PENALTY_START`（70%，开始扣满意度）时，HP 条与数字转为红色告警
  （`src/style.css` 新增 `.meter-bar i.hp.warn` / `#val-hp.warn`）。
  → 补 `tests/hud.test.js`（13 条）：HP 写入 / 满格 / 告警阈值 / 告警可撤销 /
  夹紧 / 缺失容错 / 其余三条仪表不回归，外加一条**契约测试**——
  核对 `index.html` 里 8 个仪表元素在 `src/` 下都有引用，防止「画了但没人写」再犯。
  → 实测：磨损后 HUD 从 100% → 98%（与 sim 的 ratio 0.981 一致），HP 归零时显示红色 0%，
  复位后回到 100% 且红色撤销。`npm test` 223/223 通过，`npm run build` 通过，
  `node scripts/balance.mjs 70` 输出与 main 逐字节相同（未动任何数值）。
- [x] **A2：脚垫轮廓逐格重算（`matOutline()` 的贝塞尔倒角被跑了上万次）**
  → 2026-12-29 修：根因是 `cellInMat()` 每判定一格就重跑一遍 `matOutline()` 的
  贝塞尔倒角重采样（汽车脚垫关卡 16384 格 × 3 块脚垫 → 上万次，`matOutline()` 单价 37.6 ms/16384 次）。
  → `src/sim/mats.js` 加两层缓存：轮廓按（外形名 + 长宽比 + 内缩量）缓存，
  区域按 level 对象身份（WeakMap）缓存；`cellInMat()` / `cellInMats()` 走内部只读版本。
  对外的 `matOutline()` / `matRegions()` **仍返回新数组/新对象**，调用方随意改都不会污染缓存。
  → 实测 `car` 关 `buildDirt` **28.5 ms → 6.7 ms**（4.3×），7 关合计 54 ms → 29 ms。
  → 补 `tests/matsCache.test.js`（10 条）：缓存命中与未命中结果一致、缓存不互相污染、
  不同长宽比不串用轮廓、逐格判定与逐格重算逐格相同。
  → **行为零变化**：7 关 `buildDirt` 输出（dust/stain/mud/pawMask）与改动前**逐位相同**；
  `node scripts/balance.mjs 70` 输出**逐字节相同**；3D 轮廓与缩略图像素校验和也相同。
- [x] **文档漂移（D 段全部条目）**
  → 2026-12-28 回写：PRD §3.4 三条步骤阈值改为直接引用 `P` 常量（12% / 0.35 / 1.5%+0.03+已抽水）；
  §5 的 `D0` / `D(t)` 补上 `mud`（汽车脚垫关卡，issue #2）；
  §2 F8 与 §8 改为「6 件工具 / 快捷键 1–6」；§7 技术方案改为 Vite 8 并补齐 `toolRig.js`、`cameraRig.js`、
  `materials.js`、`propPhysics.js`；§7.1 目录补上这 4 个 render 文件与 `src/sim/pawTrail.js`；
  §10 里程碑 M1/M3 去掉会随时变陈旧的硬编码数字与「6 关」；
  README 目录同步补文件、测试条数改为「以 `npm test` 输出为准」，并补 `docs/RENDER_STYLE.md`。
- [x] **`scripts/balance.mjs`：开关在前时速度被静默降级**
  旧写法直接取 `argv[2]`：`node scripts/balance.mjs --verbose 100` 会把 `--verbose` 当速度
  （`Number` → `NaN` → 回落 70）、把 `100` 当清洁剂 id（`setDetergent` 对未知 id 静默忽略），
  于是「按 100 格/秒跑」被悄悄降级成 70，平衡数据不可信。
  → 参数解析抽到 `scripts/balanceArgs.mjs`：开关与位置参数分开解析，速度必须 > 0，
  清洁剂必须是已知 id，非法输入打印用法并以退出码 2 结束；补 `tests/balanceArgs.test.js`（9 条）。
  `node scripts/balance.mjs 70` 的输出与改动前**逐字节一致**。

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
