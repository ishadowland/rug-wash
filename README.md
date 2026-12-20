# 洗地毯 · Rug Wash

一款基于 **Three.js** 的 3D 解压小游戏：选一块脏地毯，按照真实的清洗步骤——**干吸除尘 → 预处理 → 刷洗 → 抽洗 → 吹干梳理 → 验收**——把它洗得干净又不损伤纤维。

> 线上地址（上线后）：https://sanfine.art/weegames/

## 状态

| 阶段 | 状态 |
|---|---|
| 产品需求 / 关卡 / 交互设计 | ✅ `docs/PRD.md` |
| 视觉与音频方向 | ✅ `docs/ART.md` |
| 核心实现 | 🚧 进行中 |
| 自动化测试 | 🚧 进行中 |
| 上线 sanfine.art/weegames/ | ⏳ 待部署 |

**进度与需求变更**：所有需求变更请在本仓库的 **Issues** 中提出；进度会在会话中同步，本仓库的 issue 会被定时关注。

## 玩法一句话

进入游戏 → 从任务列表选一块地毯（风格、脏污程度、建议时长各不相同）→ 用 5 件工具把它洗干净 → 验收得分：

- **任务分**：按清除掉的污渍总量累计（0–1000）
- **满意度**：由最终剩余污渍量、地毯损坏程度（纤维损伤 + 潮湿残留）计算（0–100）
- **最终得分** = 60% 任务分 + 40% 满意度×10（0–1000）

单局时长 5–10 分钟。详细规则见 [`docs/PRD.md`](docs/PRD.md)。

## 本地开发

```bash
npm install
npm run dev        # 本地开发
npm test           # 单元测试（vitest）
npm run build      # 构建到 dist/
```

## 部署

独立静态站，通过 sanfine.art nginx 的 `/etc/nginx/locations.d/` 挂载到 `/weegames/`：

```bash
bash ops/deploy.sh --dry-run   # 预检
bash ops/deploy.sh             # 发布并做线上自检
```

## 目录

```
docs/PRD.md          产品需求文档（特性分解 / 关卡 / 玩法 / UIUX）
docs/ART.md          视觉、参考与音频设计
src/                 游戏源码（sim 纯逻辑 / render 渲染 / audio 声音 / ui 界面）
tests/               单元测试
ops/                 部署脚本与 nginx 片段
```
