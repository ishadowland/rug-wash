# 洗地毯 · Rug Wash

一款基于 **Three.js** 的 3D 解压小游戏：选一块脏地毯，按照真实的清洗步骤——**干吸除尘 → 预处理 → 刷洗 → 抽洗 → 吹干梳理 → 验收**——把它洗得干净又不损伤纤维。

**在线玩：** https://sanfine.art/weegames/

![状态](https://img.shields.io/badge/status-live-brightgreen) ![tests](https://img.shields.io/badge/tests-151%20passed-brightgreen)

## 状态

| 阶段 | 状态 |
|---|---|
| 产品需求 / 关卡 / 交互设计 | ✅ [`docs/PRD.md`](docs/PRD.md) |
| 视觉与音频方向 | ✅ [`docs/ART.md`](docs/ART.md) |
| 核心实现（模拟 / Three.js / 音效 / UI） | ✅ |
| 自动化测试 | ✅ 单元测试 151/151；真实浏览器端到端冒烟通过 |
| 上线 sanfine.art/weegames/ | ✅ 2026-12-20 上线，HTTP 200，三方 sha256 一致 |

**进度与需求变更**：需求变更请在本仓库 **Issues** 提出（有模板）；仓库 issue 被每 30 分钟定时巡检，进度也会在交付会话中同步。

## 玩法一句话

进入游戏 → 从任务列表选一块地毯（风格、脏污程度、建议时长各不相同）→ 用 5–6 件工具把它洗干净 → 验收得分：

- **任务分**（0–1000）= 清除掉的污渍总量占比 × 1000
- **满意度**（0–100）= 洁净度 × 完好度（剩余污渍、纤维损伤、潮湿残留）
- **最终得分** = 60% 任务分 + 40% 满意度×10（0–1000）

单局 5–10 分钟。完整规则见 [`docs/PRD.md`](docs/PRD.md)。

另有第 7 关「CARpet 脚垫」：一关三块带高边/脚跟垫/中央通道隆起的脚垫（前排两块 + 后排一整块连体），材质 PET（HP 170）。
脏污是**固态泥沙**——吸尘器和刷子都弄不动：标准流程为**高压冲洗泥沙 → 任意清洁剂 → 刷洗 → 二次高压冲洗 → 吹干 → 验收**（抽洗机可选）；
高压冲洗会把部分泥沙随泥水冲下脚垫（泥水沿边缘流到车厢地板，纯视觉），清洁度真实上升。
脚垫的**轮廓与纹样**参考实物商品建模：前排是「脚跟端宽、脚尖端窄 + 内侧让位缺口」的异形，
纹样是红底波斯印花（黑包边 / 米金边框带 / 菱形团花 / 满地碎花 / 防滑钉），
规格见 [`docs/CARPET_ART.md`](docs/CARPET_ART.md)。
### 操作

- 按住鼠标左键 / 手指在地毯上拖动使用当前工具
- 数字键 `1`–`6` 或点底部工具栏切换工具：吸尘器 / 清洁喷雾 / 刷子 / 抽洗机 / 吹梳机 / 高压洗车机（仅「CARpet 脚垫」关卡出现）
- 清洁喷雾下可选三种清洁剂：**通用清洁剂 / 大力橙 / 爆炸盐**（点选自动切到喷雾，`Q`/`E` 轮换）；清洁力越强越快，但会磨损地毯的物理抗性 **HP**
- 每块地毯有材质与 HP（剑麻 90 / 羊毛 110 / 混纺 100 / 化纤长毛绒 120 / 老羊毛 80 / 加厚羊毛 140 / PET 170），低于 70% 开始扣满意度
- 视角：鼠标右键拖动旋转、滚轮缩放、中键或 `Shift+右键` 拖动平移（触屏：双指旋转 / 捏合缩放 / 三指平移）；`方向键` / `Shift+方向键` / `+` `-` / `R`（重置）
- `空格` / `Esc` 暂停；`完成验收` 可随时提前结束（清洁率 < 50% 会二次确认）
- 声音开关在右上角（默认开启，程序化 WebAudio，无音频文件；每件工具多层叠加拟真音效，配方见 `src/audio/audio.js` 的 `VOICES`）

## 本地开发

```bash
npm install
npm run dev        # Vite 开发服务器
npm test           # 单元测试（vitest，151 条）
npm run build      # 构建到 dist/
node scripts/balance.mjs 70   # 难度平衡模拟（蛇形自动玩家）
```

## 部署

独立静态站，通过 sanfine.art nginx 的 `/etc/nginx/locations.d/weegames.conf` 挂载到 `/weegames/`，不参与艺术站 Astro 构建，不重启艺术站 Node：

```bash
npm run build
bash ops/deploy.sh --dry-run   # 本地预检
bash ops/deploy.sh             # 上传 /opt/weegames/ + nginx -t + reload + 线上 sha256 自检
```

前置：本机 `~/.ssh/config` 有 `sanfine-prod-cf`（Cloudflare 命名隧道）。

## 目录

```
docs/PRD.md          产品需求文档（特性分解 / 关卡 / 玩法 / 计分 / UIUX / 验收）
docs/ART.md          视觉、参考与音频设计
docs/CARPET_ART.md   汽车脚垫的外形与纹样规格（issue #2，参考实物商品提取）
docs/RENDER_STYLE.md 渲染风格方法论与落地记录（issue #19）
docs/COLLABORATION.md 多 Agent 协作与合并规则（并行开发必读）
docs/KNOWN_ISSUES.md 已定位但未修复的缺陷清单
src/
  main.js            入口：列表 / 游玩 / 结算 三屏状态机
  style.css          全部样式（响应式，手机竖屏可用）
  sim/               纯逻辑（无 three 依赖，可单测）
    world.js         128×128 网格模拟 + 步骤判定（P 常量是全部数值）
    levels.js        7 个关卡数据
    dirt.js          关卡初始污渍生成（灰尘/茶渍/爪印/酒渍/泥沙…）
    pawTrail.js      猫爪印解剖结构 + 足迹线布局（issue #24）
    tools.js         工具元数据与半径（5 件基础 + 高压洗车机）
    mats.js          脚垫区域与外形（网格坐标 ↔ 世界坐标 + 轮廓多边形）
    steps.js         步骤表定义（默认 / 汽车脚垫）
    materials.js     材质与 HP / 清洁剂敏感度
    detergents.js    三种清洁剂
    scoring.js       任务分 / 满意度 / 最终得分 / 星级
    storage.js       localStorage 存档
  render/
    textures.js      7 种程序化地毯纹样 + 缩略图/前后对比
    carpet.js        地毯 ShaderMaterial + 三张状态 DataTexture + 多块脚垫 mesh
    scene.js         相机 / 灯光 / 木地板 / 道具 / 6 件工具 3D 模型
    particles.js     轻量粒子系统（灰尘/水雾/气泡/污水/气流/高压水柱）
    cameraRig.js     视角轨道（缩放 / 旋转 / 平移）
    toolRig.js       工具朝向随相机旋转
    materials.js     程序化法线 / 粗糙度贴图 + 室内环境贴图
    propPhysics.js   工具与周边道具的碰撞交互
  audio/audio.js     WebAudio 程序化音效 + 环境底噪 + 提示音
tests/               vitest 单元测试（条数随开发变化，以 npm test 输出为准）
scripts/balance.mjs  难度平衡自动模拟（按关卡步骤跑）
ops/                 deploy.sh + weegames.conf（nginx 片段）
```

## 设计参考

纹样全部程序化生成；以下仅作设计研究（详见 [`docs/ART.md`](docs/ART.md)）：
[IKEA 平织羊毛地毯](https://ikea.com/us/en/p/stockholm-rug-flatwoven-handmade-stripe-black-off-white-90103254)、
[The Home Depot Shag](https://www.homedepot.com/b/Flooring-Rugs-Area-Rugs/Shag/N-5yc1vZcc7f)、
[Google Arts & Culture · Azerbaijan Carpet Museum](https://artsandculture.google.com/partner/azerbaijan-carpet-museum)。

## License

MIT
