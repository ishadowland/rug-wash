## 关联 Issue

<!-- Closes #N  （不关联可写「无，本 PR 为工程/文档改进」） -->

## 改动内容

<!-- 一到三句话说清这个 PR 做了什么 -->

## 改动文件清单

<!--
列出本 PR 改动的文件与目录，方便其他并行 Agent 判断是否与自己的改动重叠：

- `src/xxx.js` — 原因
- `tests/yyy.test.js` — 新增用例
-->

## 数值改动

- [ ] 本 PR **没有**改动 `src/sim/` 中的数值常量
- [ ] 本 PR 改动了数值 → 已同步更新 `docs/PRD.md` 对应章节
- [ ] 本 PR 改动了数值 → 已附 `node scripts/balance.mjs 70` 的前后对比

<!-- 若未改动数值，本项可留空 -->

## 检查项

- [ ] `npm test` 全绿
- [ ] `npm run build` 成功
- [ ] 新增行为已补单测（`tests/*.test.js`）
- [ ] 已 `git rebase origin/main`，diff 与 main 无冲突

## 合并注意

<!--
如本 PR 与其他并行 Agent 的改动落在同一文件，请在下方点名，
以便合并时人工确认语义：
-->
