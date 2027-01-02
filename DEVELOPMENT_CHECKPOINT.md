# DEVELOPMENT_CHECKPOINT.md

> **更新约定**：每完成一个重要开发阶段、准备切换模型/档位、或触发提交前，必须先更新本文件。后续新会话或额度耗尽恢复时，先读取本文件再继续改动。

---

## 原始开发目标

在主仓库 `D:\Projects\luzheng-workbench` 的 `feat/patrol-engine-v2` 分支（严禁在 `luzheng-workbench-ui` 操作）重写巡查路线核心状态推导引擎，解决跳过站点误标「续巡补查」、掉头/枢纽互通转线后重复回显已查/已跳站点、中心站 `depart` 误判归队、事故现场交接班无法直接闭环等问题，并保持多中队配置驱动、零硬编码真实地名/站名/中队名、纯渲染零写盘及现有巡查功能不回退。

---

## 已确认的技术方案

1. **纯函数核心引擎（`js/patrol-engine.js`）**
   - 无 DOM 依赖、无 `localStorage` / `sessionStorage` / `indexedDB` 读写、无正则后行断言 `(?<!` / `(?<=`。
   - 导出 `derivePatrolState(routeConfig, logs)`（同时支持 CommonJS 与 `window.LuzhengApp.PatrolEngine`）。
   - 返回结构：`{ currentDir, nextStop, nodeStates, skippedList, canReturnBase, isEnded }`。
   - 核心规则：
     - 跳过不豁免，常规站推进保持 `mode: 'normal'`；常规站清空后按序输出 `skippedList` 中的站点（`mode: 'resume_skip'`）；再次手动跳过传入 `confirmSkip: true` 解除阻塞。
     - 中心站 `baseNodeId` 的 `depart` 仅表示出发；未触发 `return_base` / `handover_end` 前，清空常规与待补查站后必输出 `mode: 'return_base'` 兜底卡。
     - 支持非 `baseNodeId` 起点（事故现场锚点/桩号序位）出发续巡及 `handover_end` 现场直接闭环。
     - 支持 `uturnType: 'normal' | 'hub_transfer'`，换向/转线后按新方向过滤已查/已跳站点。
2. **薄层适配器接入（`js/modules/patrol-route-ui.js`）**
   - 在 `index.html` 中于 `js/modules/patrol-route-ui.js` 之前引入 `js/patrol-engine.js`。
   - 新增适配器函数：`resolveBaseStationMeta`、`buildEngineRouteConfig`、`buildEngineLogsFromRun`、`deriveRunPatrolEngineState`、`syncNextPendingEntryFromEngine`、`handoverEndPatrolRun`。
   - 仅消费引擎返回值驱动下一站、圆点轨状态、`resume_skip` 提示与 `return_base` 兜底卡，不递增 `sw.js` 缓存版本号，不修改 CSS。

---

## 已完成任务

1. **Step 1 — 纯函数引擎与 TDD 定向单测**（已并入提交 `f0577f6`）
   - 新建 `js/patrol-engine.js` 与 `test-patrol-engine.cjs`（2 套全虚构异构中队配置，覆盖跳过推进/补查/二次跳过、枢纽互通转线掉头、连续掉头 2 次归队兜底、事故现场出发与 `handover_end` 闭环）。
2. **Step 2 — 薄层接入 `patrol-route-ui.js`、定点复核与提交**（提交 `f0577f6`）
   - `index.html` 按序引入 `js/patrol-engine.js`。
   - `js/modules/patrol-route-ui.js` 完成适配器接入及草稿时间字段清理、260ms 收起动效 `renderToken` 并发守卫。
   - 同步更新 `test-patrol-route-continuation.cjs`、`test-service-area-duration.cjs`、`test-vms-patrol-match.cjs` 加载顺序与断言。
   - 全部 6 项语法与单测命令通过并提交至 `feat/patrol-engine-v2`。
3. **后续修复提交**（提交 `c90f350`）
   - `fix: 修复巡查服务区与返程补查推进`（改动 `js/modules/patrol-route-ui.js`、`js/patrol-engine.js`、`test-patrol-engine.cjs`、`test-patrol-route-continuation.cjs`）。

---

## 当前开发任务

建立并维护根目录 `DEVELOPMENT_CHECKPOINT.md` 检查点文件，锁定当前分支 `feat/patrol-engine-v2`（HEAD `c90f350`）的开发基线与后续恢复入口。本次不修改业务代码、不递增 `sw.js` 版本号、不合并 `main`。

---

## 已修改的文件

**提交 `f0577f6`（`7 files changed, 2072 insertions(+), 618 deletions(-)`）**：

- `index.html`（`+1`）
- `js/patrol-engine.js`（新建，`+668`）
- `js/modules/patrol-route-ui.js`（`+956 / -514`）
- `test-patrol-engine.cjs`（新建，`+232`）
- `test-patrol-route-continuation.cjs`（`+213 / -102`）
- `test-service-area-duration.cjs`（`+1 / -1`）
- `test-vms-patrol-match.cjs`（`+1 / -1`）

**提交 `c90f350`（`4 files changed, 181 insertions(+), 56 deletions(-)`）**：

- `js/modules/patrol-route-ui.js`
- `js/patrol-engine.js`
- `test-patrol-engine.cjs`
- `test-patrol-route-continuation.cjs`

**本次新增**：

- `DEVELOPMENT_CHECKPOINT.md`

**工作区未跟踪文件（未暂存、未改动）**：

- `.compact-worktree/`
- `.patrol-direction-worktree/`
- `AGENTS.txt`
- `DESIGN.md`
- `js/case-doc-builder.js`
- `新建 RTF 文件.rtf`

---

## 剩余待办事项

1. 在提交 `c90f350` 之后重新执行一次全套巡查语法与单元测试，确认最新 HEAD 全部通过。
2. 在真实浏览器/真机 390×844 环境下验证巡查服务区、返程补查、跳过二次跳过、枢纽转线掉头及现场交接结束完整流程。
3. 确认无需继续修改后，按仓库 `AGENTS.md` 规范决定是否将 `feat/patrol-engine-v2` 合并回 `main` 及递增 `sw.js` 缓存版本号。
4. 独立确认工作区未跟踪的 `js/case-doc-builder.js` 归属，避免误提交。

---

## 已知问题及风险

- 提交 `c90f350` 是在 `f0577f6` 之后的新提交，本检查点创建期间未重新执行测试命令，需在下次恢复开发时优先重跑单测验证。
- 暂未将 `feat/patrol-engine-v2` 合并到 `main`，也未递增 `sw.js` 缓存版本号，生产/主分支仍为旧逻辑。
- 工作区存在未跟踪文件 `js/case-doc-builder.js` 及其他外部目录/草稿文件，执行 `git add` 时严禁盲目 `git add .` 或 `git add -A`。

---

## 测试与验证结果

**已验证通过（基于提交 `f0577f6` 实测输出）**：

- `node --check js/patrol-engine.js`：通过
- `node --check js/modules/patrol-route-ui.js`：通过
- `node test-patrol-engine.cjs`：PASS
- `node test-patrol-route-continuation.cjs`：PASS
- `node test-service-area-duration.cjs`：PASS
- `node test-vms-patrol-match.cjs`：PASS

**待重跑验证（基于当前 HEAD `c90f350`）**：

- 上述 6 条命令在 `c90f350` 上尚未于本回合复核执行，不作为已通过结果记录。

---

## 下一次恢复开发的具体入口

1. 切换至主仓库 `D:\Projects\luzheng-workbench`，确认当前分支为 `feat/patrol-engine-v2`（严禁操作 `luzheng-workbench-ui`）。
2. 先读取本文件 `DEVELOPMENT_CHECKPOINT.md`，再检查 `git status -s` 与 `git log -n 3 --oneline`。
3. 立即重跑以下验证命令确认 `c90f350` 基线全绿：
   - `node --check js/patrol-engine.js`
   - `node --check js/modules/patrol-route-ui.js`
   - `node test-patrol-engine.cjs`
   - `node test-patrol-route-continuation.cjs`
   - `node test-service-area-duration.cjs`
   - `node test-vms-patrol-match.cjs`
4. 全部通过后，推进真机验收或按用户指令处理合并 `main` 与 `sw.js` 版本号递增。

# DEVELOPMENT_CHECKPOINT

- 更新时间：2027-01-02
- 仓库路径：`D:\Projects\luzheng-workbench`
- 当前分支：`feat/patrol-engine-v2`（未合并 `main`）
- 严禁操作目录：`luzheng-workbench-ui`

## 1. 原始开发目标

- 完成巡查引擎（`patrol-engine.js`）与薄层 UI（`patrol-route-ui.js`）接入，覆盖跳过补查、掉头隔离、归队兜底、现场交接结束等状态机链路。
- 准备路产赔（补）偿案件文书模块 `case-doc-builder.js` 的落盘与语法验证，为后续 7 份模板导出做准备。
- 保持纯函数引擎与存储层物理隔离，全部单测与浏览器冒烟通过后再合并 `main`。

## 2. 已确认的技术方案

- **架构分层**：`js/patrol-engine.js` 负责纯函数状态推导（零 `localStorage` 写入、零正则后行断言）；`js/modules/patrol-route-ui.js` 作为薄层适配器消费 `derivePatrolState` 与 `nextStop.mode`。
- **多档位模型协同**：
  - 高档/架构审查：仅在定方案、关键状态机合入前、跨模块联调前介入。
  - 中档（Carbon 中强度 / Codex Medium）：主力实现与跨文件根因排查。
  - 低档/辅助（Neon / Helium）：纯核对、`git status` 检查、文档与收尾维护。
- **分支策略**：所有本阶段修复与收口均留在 `feat/patrol-engine-v2`，不切新分支，暂不合并 `main`。

## 3. 已完成任务

- 完成 `feat/patrol-engine-v2` 核心引擎接入与代码审查。
- 本地静态语法检查通过：`js/patrol-engine.js`、`js/modules/patrol-route-ui.js`。
- 4 组单元测试全部通过（`test-patrol-engine.cjs`、`test-patrol-route-continuation.cjs`、`test-service-area-duration.cjs`、`test-vms-patrol-match.cjs`）。
- 解决本地静态服务启动问题（PowerShell 拦截 `npx.ps1`，改用 `npx.cmd --yes http-server -p 4173 -a 127.0.0.1`）。
- 确立只读排查指令，锁定 3 个实测缺陷的排查文件与函数范围。

## 4. 当前开发任务

- 对 `feat/patrol-engine-v2` 浏览器实测暴露的 3 个缺陷做只读根因定位（Codex Medium），尚未改代码。

## 5. 已修改的文件

（据最近一次工作区快照，提交前以 `git status` / `git diff --stat` 为准）

- `index.html`（+1 / -0）
- `js/patrol-engine.js`（+3 / -1）
- `js/modules/patrol-route-ui.js`（+1043 / -458）
- `test-patrol-route-continuation.cjs`（+145 / -192）
- `test-service-area-duration.cjs`（+1 / -1）
- `test-vms-patrol-match.cjs`（+1 / -1）

## 6. 剩余待办事项

1. 完成 Codex 只读根因排查，拿到 3 个缺陷的精确行号与最小修复方案。
2. 在 `feat/patrol-engine-v2` 完成最小修复并补充对应回归断言。
3. 重跑语法检查与 4 组 `.cjs` 单测，确认全绿。
4. 浏览器 `390×844`（深浅双主题）复测 6 条关键链路及 `localStorage.setItem` 零写盘检查。
5. 核对 `index.html` 加载顺序（`patrol-engine.js` 在 `patrol-route-ui.js` 之前）及 `sw.js` 版本策略，提交并合并 `main`。
6. 将 `case-doc-builder.js` 放入 `D:\Projects\luzheng-workbench\js\` 并执行 `node --check js/case-doc-builder.js`。

## 7. 已知问题及风险

- **浏览器实测缺陷 1**：`龙甫服务区南区` 在巡查路线或待办中丢失（疑似 `buildEngineRouteConfig` / `pruneDuplicatePendingEntries` 去重或方向过滤问题）。
- **浏览器实测缺陷 2**：跳过某个站点后，不是在回程经过该站时弹出补查，而是其余站全部遍历完才吐出（`derivePatrolState` 对 `skip` / `resume_skip` 触发条件 + UI 单卡投影叠加）。
- **浏览器实测缺陷 3**：补查之前跳过的站点时，卡片首选项不是「掉头」而是「直行」，随后跳到「直行回反方向中心站」（`createPendingEntryFromEngineStop` 的 `autoUturn` 限制与 `return_base` 方向来源脱节）。
- **代码隐患**：`patrol-route-ui.js` 仍保留旧 `relocateSkippedEntry` / `undoRelocatedEntry` / `waivedSkipKeys` 路径及三中队硬编码常量；`fillDetailBatch` 异步渲染与 `260ms` 收起动效存在并发竞态风险。
- **环境问题**：`js/case-doc-builder.js` 尚未落盘（`MODULE_NOT_FOUND`）；PowerShell 默认拦截 `npx.ps1`，需用 `npx.cmd`。

## 8. 测试与验证结果

- `node --check js/patrol-engine.js`：PASS
- `node --check js/modules/patrol-route-ui.js`：PASS
- `node --check js/case-doc-builder.js`：FAIL（`MODULE_NOT_FOUND`，文件尚未放入 `/js/`）
- `node test-patrol-engine.cjs`：PASS（全部 4 大核心场景与工程红线断言通过）
- `node test-patrol-route-continuation.cjs`：PASS（跳过不豁免与续巡补查、二次跳过、动态中心站归队兜底、现场交接结束、插入与恢复及保存失败重试等）
- `node test-service-area-duration.cjs`：PASS（服务区无时长和报到行、双项目配置、跨午夜、时间锁、零残留写盘等）
- `node test-vms-patrol-match.cjs`：PASS（双项目配置、跨班隔离、情报板切换与连录、时序和跳过门禁、零残留写盘、390×844 双主题及缩放）

## 9. 下一次恢复开发的具体入口

1. 先执行 `git status` 与 `git diff --stat` 确认分支仍为 `feat/patrol-engine-v2` 且工作区无越界改动。
2. 直接读取 Codex 返回的 3 个实测缺陷根因报告，定位：
   - `js/modules/patrol-route-ui.js`：`buildEngineRouteConfig`、`buildEngineLogsFromRun`、`deriveRunPatrolEngineState`、`createPendingEntryFromEngineStop`、`syncNextPendingEntryFromEngine`、`pruneDuplicatePendingEntries`
   - `js/patrol-engine.js`：`derivePatrolState`
3. 修复后在 `D:\Projects\luzheng-workbench` 启动测试服务：
   `npx.cmd --yes http-server -p 4173 -a 127.0.0.1`
   打开 `http://127.0.0.1:4173/`（`F12` 设 `390×844`）复测南区展示、回程补查与补查掉头首选项。
   
   

# DEVELOPMENT_CHECKPOINT（更新补丁）

- 更新时间：2027-01-02
- 仓库路径：`D:\Projects\luzheng-workbench`
- 当前分支：`feat/patrol-engine-v2`（待提交并合并 `main`）
- 严禁操作目录：`luzheng-workbench-ui`

## 3. 已完成任务（新增）

- 已解决巡查模块浏览器实测暴露的 3 项缺陷：
  1. 龙甫服务区南区丢失问题已修复；
  2. 跳过站点后非回程顺路弹出补查问题已修复；
  3. 补查站点首选项误为“直行”及归队方向脱节问题已修复。

## 4. 当前开发任务（更新）

- 执行 `feat/patrol-engine-v2` 收口前最终核对（语法检查、4 组单测、`git status` / `git diff --stat`、`index.html` 加载顺序），确认无越界改动后提交并合并 `main`。
- 待办衔接：将 `case-doc-builder.js` 放入 `D:\Projects\luzheng-workbench\js\` 并执行语法验证。

## 5. 已修改的文件（提交前按实际输出覆盖）

- （在此填入本次修复新增/变更的文件列表，如 `js/patrol-engine.js`、`js/modules/patrol-route-ui.js` 及测试文件）

## 6. 剩余待办事项（更新）

1. 在 `feat/patrol-engine-v2` 复跑语法检查与 4 组 `.cjs` 单测，确认全绿。
2. 执行 `git status` 与 `git diff --stat` 核对变更边界，确认未混入 `luzheng-workbench-ui` 越界改动。
3. 确认 `index.html` 中 `js/patrol-engine.js` 位于 `js/modules/patrol-route-ui.js` 之前。
4. 提交当前分支（记录 `commit hash`：`<填入>`），切回 `main` 合并，按联调计划核对 `sw.js` 版本号后再推远端。
5. 将 `case-doc-builder.js` 放入 `D:\Projects\luzheng-workbench\js\` 并执行 `node --check js/case-doc-builder.js`。

## 7. 已知问题及风险（更新）

- 原浏览器实测的 3 项巡查缺陷：已解决（待最终回归验证）。
- `js/case-doc-builder.js` 尚未落盘（`MODULE_NOT_FOUND`）。
- PowerShell 默认拦截 `npx.ps1`，本地起静态服务需用 `npx.cmd --yes http-server -p 4173 -a 127.0.0.1`。

## 8. 测试与验证结果（修复后待复跑更新）

- `node --check js/patrol-engine.js`：PASS
- `node --check js/modules/patrol-route-ui.js`：PASS
- `node test-patrol-engine.cjs`：<待复跑/PASS>
- `node test-patrol-route-continuation.cjs`：<待复跑/PASS>
- `node test-service-area-duration.cjs`：<待复跑/PASS>
- `node test-vms-patrol-match.cjs`：<待复跑/PASS>
- `node --check js/case-doc-builder.js`：FAIL（`MODULE_NOT_FOUND`，文件尚未放入 `/js/`）

## 9. 下一次恢复开发的具体入口（更新）

1. 若已完成提交合并，直接进入 `js/case-doc-builder.js` 落盘与语法/导出联调。
2. 若尚未提交，在 `D:\Projects\luzheng-workbench` 执行：
   `git status` → 复跑 4 组单测 → `git add -A && git commit -m "feat(patrol-engine-v2): 修复巡查实测3项缺陷并收口"`。

## 检查点记录（基线收口与远端推送）

- **仓库路径**：`D:\Projects\luzheng-workbench`
- **归属辖区与队伍**：广东交通集团广贺分公司 / 路政三中队（四会路段、龙甫服务区）
- **当前状态**：`main` 分支已合入 `feat/patrol-engine-v2`（本地 `ahead 7`，合并提交 `2e04ff9`），已执行远端推送
- **检查项核对**：
  - [x] 巡查缺陷修复落地：`f0577f6`、`c90f350`、`3c41e0d`（龙甫服务区南区补齐、跳过后回程顺路补查、补查首选项与归队方向修正）
  - [x] 规范提交与合并：`d8643d2`（`DEVELOPMENT_CHECKPOINT.md`、`js/case-doc-builder.js`）合入 `main` 为 `2e04ff9`
  - [x] 仓内 worktree 清理：移除 `.compact-worktree`、`.patrol-direction-worktree` 并撤销误提交 `397d664`
  - [x] 根目录杂项处理：`DESIGN.md` 迁往 `D:\Projects\luzheng-workbench-ui`；`AGENTS.txt` 与 `新建 RTF 文件.rtf` 已核对清理
  - [x] 远端同步：已推送至云端（建议复核 `origin/main` 与 `origin/feat/patrol-engine-v2` 一致性及 `sw.js` 版本号）
  - [ ] 语法与联调：执行 `node --check js/case-doc-builder.js`，推进路产赔（补）偿案件文书导出联调
  - [ ] 接班页 UI 改造：在独立分支（如 `feat/ui-handover-page`）按方案 H 推进纯 CSS 液态玻璃改造，不改动 `js/patrol-engine.js`

## 接班页 UI 改造检查清单

- [ ] 只读确认接班页 HTML/渲染/CSS 文件清单

- [ ] 保持业务逻辑、事件绑定、数据结构与 `js/patrol-engine.js` 不变

- [ ] 去除多层外框、增强半透明玻璃质感与留白，统一底栏与加号按钮

- [ ] 全文展示施工单位、桩号、内容、时段、检查问题、新增报修、案件详情（无截断/折叠漏看）

- [ ] 胶囊化突出高危施工（占第一/二车道、隧道、长期/过夜施工）与关键状态

- [ ] 完成深色/浅色双模式对比度与移动端滚动遮挡自检

- **接班页 UI 改造（方案 A 封板）**：
  
  - 仓库与分支：`D:\Projects\luzheng-workbench-ui`（`feat/ui-design-tokens`），单文件纯 CSS 改动 `css/styles.css`，未触碰 HTML/JS 及主仓。
  - 已完成：浅色/深色液态玻璃质感、班组/班次胶囊对齐、Toast 遮挡主标题修复、深色底栏激活态统一、390×844 安全区与全文无截断核对（`localStorage.setItem === 0`）。
  - 暂缓项：主副标题双行拆分与顶部独立玻璃主卡（受限于现有 DOM 结构，留待后续需要重构模板时再处理）。

- **下一步**：回到主仓 `D:\Projects\luzheng-workbench`，执行 `node --check js/case-doc-builder.js`，正式推进路产赔（补）偿案件文书导出联调。



# DEVELOPMENT_CHECKPOINT — 路政工作台 (`luzheng-workbench`)

> 更新日期：2027-01-02  
> 适用分支：`feat/case-doc-export`（文书导出与表单优化） / `feat/data-desensitize`（静默沙箱与自动消去）

---

## 一、已完成功能 (`feat/case-doc-export`)

### 1. 7 份案件文书导出与照片规范

- **现场照片**：`现场照片张贴表模板.docx` 锁定导出尺寸为宽 `9.50 cm` × 高 `14.61 cm`（`3420000 × 5259600` EMU）。
- **批量选图**：`js/modules/case-doc-export-modal.js` 支持「批量选择照片（最多 4 张）」按序填满空槽及「清空全部」，保留单格预览、替换与清空，压缩 4 格卡片高度适配 `390×844`。
- **防误触机制**：禁用点击空白遮罩层关闭导出弹窗；表单或照片存在修改（`isDirty`）时，点击「取消」/`×` 或按 `Esc` 触发二次确认。

### 2. 赔补偿录入与勘验笔录优化

- **自定义勘验笔录模板库**：`js/modules/compensation.js` 新增模板管理与初稿生成（内置车辆在现场/不在现场 2 套模板），支持 `{事发时间}`、`{路产明细}`、`{总金额}` 等中文占位符与手改防覆盖（`isDirty`）。
- **尺寸乘号可配置**：新增 `dimensionMultiplySymbol` 配置项（默认 `×`，支持 `X` / `x` / `*`），界面初稿与导出文书统一读取。
- **金额微调与落库一致**：微调支持直接修改最终金额，`BigInt` 精确计算；`js/case-doc-builder.js` 导出 `totalAmountNum`、`reportBodyText`、`closeDecisionText` 及笔录 `{总金额}` 均优先采用微调后最终金额。
- **保存 Bug 修复**：修复 `{事发时间}` 缺失显示 `___`、修改微调金额后保存未更新、手改勘验笔录保存未落库的问题。

### 3. 文书文案与排版对齐

- `squadFullName` 优先级修正为 `用户手填 > squadConfig.squadFullName > squadConfig.name`，并在本地记忆上次填写的中队全称。
- 执法员与记录人「单位及职务」自动拼接 `${squadFullName}${职务}`（已含单位前缀时不重复）；当事人无单位时仅输出 `司机`。
- `inquiryA1` 补齐高速路名与编号前缀、衔接语及车损描述；优化 `splitTextByLines()` 避免跨行劈开「路产」等双字词。
- 全仓 `index.html` 与 `js/` 的 `placeholder` 及示例文案完成脱敏替换。

---

## 二、当前进行中 / 待实施 (`feat/data-desensitize`)

### 1. 默认静默沙箱模式（仅锁定事故涉事信息）

- **默认态**：启动默认处于静默沙箱，零提示横幅/徽章；仅隐藏 `[data-sensitive-accident]`（赔补偿当事人/证件/车牌/涉事单位/照片、事件涉事隐私）；放行中队配置、执法员、通讯录、巡查、施工、服务区与纯路产算量。
- **隐蔽解锁**：设置页 `versionBadge` 3 秒内连点 5 次切入完整模式（存 `sessionStorage`，关闭页面自动回锁；再连点 5 次手动锁回，不破坏本地真实数据）。
- **定向拦截**：`js/storage.js` 与 `js/modules/realtime-sync.js` 在沙箱态拦截 `issues`、`compensations`、`lastCompensationPlate` 的落盘与 Gist 同步；历史列表隔离真实数据，仅展示 1 条虚构示例。

### 2. 3 天 / 结案自动消去 (`purgeExpiredCasePII`)

- **触发条件**：仅在完整模式下，满足「录入超 72 小时」或「已赔付结案 / 已闭环」时静默执行（启动、进入模块、切换结案状态时触发）。
- **擦除范围**：彻底置空当事人/单位/车辆隐私字段、`note` 备注、`customInspectResultText` 及清理照片缓存，写入 `piiPurgedAt`；保留时间、地点、车型、明细、金额与状态骨架；`issues.js` 仅擦除事故隐私，不误伤普通施工/报修描述。
- **导出防呆**：含 `piiPurgedAt` 的记录禁用「导出文书 (.zip)」按钮，弹窗入口加兜底拦截。

---

## 三、下一步与发布门禁

1. 确认 `feat/case-doc-export` 干净提交后，在 `feat/data-desensitize` 落地上述沙箱与自动消去代码。
2. 新建并跑通 `node test-pii-sandbox.cjs`，同步回归 `node test-case-doc-builder.cjs`、`node test-case-doc-export-e2e.cjs` 及全改动文件 `node --check`。
3. 移动端 `390×844` 视口冒烟验证通过后，合并至 `main`。
4. 合并完成后统一递增 `sw.js` 缓存版本号并推送部署。
