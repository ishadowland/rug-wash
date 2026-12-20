# 视觉与音频设计（ART.md）

> 配套 `docs/PRD.md`。所有资源优先**程序化生成**（Canvas / Shader / WebAudio），保证零外链、零版权风险、离线可玩。
> MiniMax 生图 / 生视频能力**用量非常有限**，仅在关键宣传/氛围素材上按需一点点用，不进入游戏运行路径。

## 1. 视觉方向

- **气质**：北欧居家图录 + 手作织物的暖意。奶油白留白、暖木地板、柔和窗光。
- **镜头**：俯视 60° 斜角透视相机，地毯居中；游戏过程中可缩放（0.4×–2.0×）、旋转（俯角 11°–83°，方位角 360°）与平移（限地毯范围内），随时可重置回初始视角。
- **场景道具**：木地板（带拼缝与木纹）、踢脚线、窗格投影、角落水桶（水位随操作变化）、水杯/清洁剂瓶、绿植、猫爪印小装饰（可选）。
- **光影**：一盏暖色主光（从左上）+ 半球环境光；阴影柔和，不追求写实 PBR。

### 1.1 色彩系统

| 角色 | 色值 | 用途 |
|---|---|---|
| 奶油白 | `#F6F1E8` | 页面底色、玻璃感面板 |
| 深咖 | `#3B2F2A` | 正文、标题 |
| 陶土橙 | `#C96F4A` | 主按钮、强调、进度 |
| 墨绿 | `#3F5B4A` | 完成态、辅助按钮 |
| 芥末黄 | `#E8B54D` | 星星、高亮 |
| 湿蓝 | `#3E6E8E` | 水/湿度指示 |

### 1.2 六种地毯纹样（程序化 Canvas 生成）

| 关卡 | 纹样 | 主色 | 材质感 |
|---|---|---|---|
| 1 玄关除尘 | 平织剑麻 · 细密横纹 + 墨绿包边 | `#C9B48C` / `#2F4A3A` | 粗麻颗粒 |
| 2 客厅日常 | 羊毛人字纹（herringbone） | `#D8D2C6` / `#B9B0A0` | 短绒麻灰 |
| 3 下午茶渍 | 复古几何（菱格 + 阶梯边） | `#D9A441` / `#B5523B` / `#F0E4C9` | 平织 |
| 4 宠物乐园 | 长毛 Shag：竖向毛簇噪点 | `#F1E8D8` / `#E2D4BC` | 长绒蓬松 |
| 5 波斯国宝 | 中央团花 + 多层边框 | `#7A2C33` / `#1E2B4A` / `#D9B06A` | 手工结 |
| 6 全屋大扫除 | 深蓝底象牙边 + 菱格纹 | `#22344F` / `#EFE6D2` | 厚羊毛 |

纹样生成用 Canvas 2D 绘制到 512×512 贴图（可平铺 / 按地毯比例放大），同时提供 `renderThumb(canvas, level)` 用于任务卡片缩略图。

### 1.3 状态着色（Shader）

| 状态 | 视觉表现 |
|---|---|
| `dust` | 偏灰黄细噪点，半透明，像表面积灰 |
| `stain` | 深棕/茶色油亮斑块，边缘略深 |
| `loosen`（泡开） | stain 颜色变浅、饱和度降低 |
| `wet` | 毯面变深 15–25%，出现湿润高光 |
| `foam` | 白色细泡，叠在表面 |
| `damage` | 细微泛白/起毛斑 |

## 2. 参考来源（设计参考，不直接使用版权图片）

- **IKEA 官网**（平织 / 羊毛地毯的产品图与材料说明）：
  - STOCKHOLM 平织羊毛地毯：https://ikea.com/us/en/p/stockholm-rug-flatwoven-handmade-stripe-black-off-white-90103254
  - TANNISBY 平织羊毛地毯：https://ikea.com/us/en/p/tannisby-rug-flatwoven-handmade-gray-black-70494710
  - TIDTABELL 平织灰羊毛毯：https://ikea.com/us/en/p/tidtabell-rug-flatwoven-gray-20578849
  - RÅVAROR 手织条纹羊毛毯：https://ikea.com/us/en/p/ravaror-rug-flatwoven-handwoven-black-brown-gray-20611033
  - 用途：材质说明、产品命名、色卡灵感、清洁常识（“先吸尘、干刷、别搓湿渍”）。
- **The Home Depot 官网**（Shag 长毛地毯分类）：https://www.homedepot.com/b/Flooring-Rugs-Area-Rugs/Shag/N-5yc1vZcc7f
  - 用途：长毛 Shag 绒面观感、厚度与阴影参考。
- **Google Arts & Culture**（地毯与织物馆藏）：
  - Azerbaijan Carpet Museum：https://artsandculture.google.com/partner/azerbaijan-carpet-museum
  - Ottoman Carpets 专题：https://artsandculture.google.com/story/woven-wonders-the-art-of-ottoman-carpets-the-directorate-general-of-cultural-assets-and-museums-of-t%C3%BCrkiye/0AXRPF7xZCaWnQ
  - Traditional Azerbaijani carpet weaving art：https://artsandculture.google.com/story/traditional-azerbaijani-carpet-weaving-art-heydar-aliyev-center/XQXBfww0vbLpKQ
  - 用途：波斯/安纳托利亚地毯的团花、边框、配色与纹样结构参考。

> 结论：**纹样全部自绘程序化生成**，上面链接仅作为设计研究与文字依据，不下载、不热链、不打包进仓库。

### 2.1 MiniMax 生图 / 生视频（限量）

- 策略：默认**不用**。只有当需要宣传头图 / 分享卡片时，才用 MiniMax 生成 1–2 张并记录用量；产物放在 `docs/media/`，不阻塞游戏构建。
- 约束：不在运行时请求外部生成；生成内容需人工检查无文字错误与版权风险再入库。

## 3. 音频设计（WebAudio 程序化合成）

无外部音频文件。全部由噪声源 + 滤波器 + 振荡器 + 包络组成，首次用户手势后启动。

每件工具是**多层叠加**的独立音轨（配方在 `src/audio/audio.js` 的 `VOICES`，issue #5 拟真重做）：
噪声层（气流 / 摩擦 / 水声，可选高通 + 带通 / 低通 + 振幅调制）× 振荡器层（电机 / 涡轮 / 泵机，按下升频 + 颤音 / 咕噜）× 起音瞬态（开关 / 扳机 / 电机启动的短促点击）。各层白噪按随机偏移播放，互相不相关，避免「一片白噪」的听感。

| 音效 | 合成思路（issue #5 起） | 触发 / 响应 |
|---|---|---|
| 吸尘器 | 无刷数字电机：720Hz 锯齿 + 2160Hz 正弦哨音（带通 1.15kHz 塑形）+ 2.5kHz 宽带气流 + 185Hz 机身共鸣；起音 0.06s、停转 0.1s，6.1Hz 轻微颤音；按下瞬间「咔」 | 按住吸尘时持续；强度越高越响、电机升频 |
| 清洁喷雾 | 触发式喷壶：5.2kHz 高压雾化嘶声（6.4Hz 脉冲调制，一下一下的「噗嗤」）+ 1.35kHz 泵芯机械声 + 420Hz 瓶内液体晃动；按下瞬间扳机「嗒」 | 按住喷雾时持续；强度决定音量 |
| 刷洗 | 硬毛刷：1.25kHz 刷毛摩擦 + 3.4kHz 尖端沙沙 + 260Hz 毯面推挤，三层都带 55% 随机抖动，随拖动速度（intensity）变响 | 与拖动速度挂钩，越快越响 |
| 抽洗机 | 泵机 92Hz 三角波 + 184Hz 谐波低鸣 + 380Hz 吸口气流 + 310Hz 污水咕噜（8.7Hz 调幅 + 3.4Hz 频率漂移）+ 2kHz 泡沫破裂细碎声 | 持续「咕噜吸」，按下升频、强度越高越响 |
| 吹梳机 | 1.15kHz 宽频主气流（13.5Hz 扇叶颤振）+ 4.2kHz 出风口哨声 + 240Hz 机身低频 + 330Hz 小型涡轮 | 持续「呼——」，按下升频 |
| 环境底噪 | 极轻的粉噪（低通 170Hz，-26dB 左右） | 始终（静音关闭），`silence()` 不影响它 |
| 完成提示 | 四音上行正弦琶音（C-E-G-C） | 验收时 |
| 工具切换 | 短促点击音（方波，0.05s） | 切换工具 |
| 污渍“泡开”提示 | 柔和“啵”声（正弦下滑） | 首次 loosen 跨阈值时 |

- 所有音效经过一个总 GainNode（静音即 0）；`master` 默认 0.5，避免刺耳。
- 切换工具时上一件工具音轨在 0.05s 内收掉；暂停 / 验收 / 切屏调用 `silence()` 只收工具音，环境底噪保留。
- 未按下的工具音轨增益为 0，只有 `ensure()` 时建好节点（约 30 个常驻节点，开销可忽略）。
- 音频节点在暂停时全部衰减，切到后台 `visibilitychange` 时停止。

## 4. 动效

- 载入：地毯从中心展开（scale 0.9→1，0.4s），污渍按半径显现。
- 工具：3D 模型跟随指针，移动有轻微倾斜（根据速度）；按下时下沉一点。
- 粒子：见 PRD §4.1。
- 结算：分数数字滚动（0.8s），星星依次弹出（间隔 0.15s），清洁前后图像交叉淡入。
- 偏好 `prefers-reduced-motion: reduce` 时：所有粒子数量减半、关闭数字滚动与星星弹跳、缩短过渡。
