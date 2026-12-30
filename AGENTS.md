<title></title><style>
@font-face{
font-family:"Times New Roman";
}
@font-face{
font-family:"宋体";
}
@font-face{
font-family:"Calibri";
}
p.MsoNormal{
mso-style-name:正文;
mso-style-noshow:yes;
mso-style-parent:"";
mso-para-margin-top:0.0000gd;
mso-para-margin-bottom:0.0000gd;
mso-pagination:none;
text-align:justify;
text-justify:inter-ideograph;
font-family:Calibri;
mso-fareast-font-family:宋体;
mso-bidi-font-family:'Times New Roman';
font-size:10.5000pt;
mso-font-kerning:1.0000pt;
}
span.msoIns{
mso-style-type:export-only;
mso-style-name:"";
text-decoration:underline;
text-underline:single;
color:blue;
}
span.msoDel{
mso-style-type:export-only;
mso-style-name:"";
text-decoration:line-through;
color:red;
}
@page{mso-page-border-surround-header:no;
 mso-page-border-surround-footer:no;}@page Section0{
margin-top:72.0000pt;
margin-bottom:72.0000pt;
margin-left:90.0000pt;
margin-right:90.0000pt;
size:595.3000pt 841.9000pt;
layout-grid:15.6000pt;
mso-header-margin:42.5500pt;
mso-footer-margin:49.6000pt;
}
div.Section0{page:Section0;}</style>

# AGENTS.md — 项目协作与代码规范

## 1. 语言与沟通规范

- **默认回复语言**：所有对话、分析、执行计划（Plan）、报错排查与修改总结均使用**简体中文**。

- **专有名词**：框架名、API 名称、函数名、变量名、文件路径、命令行参数及报错原文保留英文，不要强行翻译。

- **表达风格**：直接给结论、方案和关键改动点，省略寒暄和多余铺垫。

## 2. 执行流程与修改范围控制

- **先规划后动手**：涉及多文件改动、数据结构变更或新增核心模块时，先输出简短的执行计划（列出拟修改的文件、改动原因和影响范围），待确认后再修改代码。

- **最小改动原则**：仅修改与当前任务直接相关的代码行。未经明确要求，不得顺手重构无关逻辑、重命名已有变量/文件、调整无关代码的缩进或格式化风格。

- **保护数据结构与配置**：修改前注意保留现有的存储结构、接口字段兼容性和环境配置（如 `.env`、构建配置、锁定依赖文件）。如需破坏性变更或新增第三方依赖，必须先说明理由并征得同意。

- **禁止私自提交与删除**：不得未经授权执行 `git push`、强制回退（`git reset --hard`）或删除非临时文件。

## 3. 代码注释与文档规范

- **注释语言**：所有新增或修改的代码注释统一使用**简体中文**。

- **注释原则**：

  - 注释解释“为什么这样做”（业务意图、边界条件、踩坑原因），而不是复述代码“做了什么”。

  - 复杂函数、核心算法或公共工具函数顶部应附带简短说明（用途、参数含义、返回值）。

  - 修改旧逻辑时，同步更新或删除过时的注释。

- **日志与提示文案**：面向用户的界面文案、错误提示默认使用简体中文；开发调试日志保持简明清晰。

## 4. 代码质量与验证

- **边界与异常**：处理空值、网络失败、数据解析异常等常见边界情况，避免静默吞掉错误。

- **改完必验证**：修改完成后，优先运行项目对应的检查或构建命令（按实际情况填写）：

  - 类型检查 / 代码规范检查：`<例如 npm run lint>`

  - 构建验证：`<例如 npm run build>`

  - 测试运行：`<例如 npm test>`

- **结果汇报**：修改结束后，用中文简述改动文件清单、核心变更点、已运行的验证结果及未覆盖的风险项。

## 5. Git 提交信息（如需生成）

- 使用 Conventional Commits 格式前缀（英文）+ 中文简述，例如：

  - `feat: 新增月度清单导出 JSON 功能`

  - `fix: 修复本地存储数据读取为空时的崩溃问题`

  - `refactor: 拆分计算逻辑到独立工具模块`

## Git 同步规范

- 每次修改并经我确认后，先同步将 `sw.js` 里的缓存版本号加 1，再执行 `git add .`、`git commit -m "简短中文说明"`、`git push origin main` 推送到 GitHub。

## 6. 数字与时间输入规范（长期门禁）

后续所有页面新增或修改**时间、桩号、里程、赔补偿高精度小数、当班统计计数**输入时，必须遵守以下规范并优先复用 `js/modules/numeric-inputs.js`（`App.NumericInputs`）：

- **禁用裸 `<input type="number">`**：一律使用 `type="text"` 配合 `inputmode="numeric"`（或 `decimal`）并禁用滚轮改值，避免手机端步进失真与误滚动改数。
- **统一时间控件（`bindTimeField`）**：显示层输出 `HH:mm` / `HH时mm分`，底层统一存储带 `+08:00` 偏移 ISO；支持 4 位直输（`905` → `09:05`）、`±1 / ±5` 跨零点自动进退日期及 `timeDirty` 防覆盖锁。
- **统一桩号控件（`bindStakeField`）**：复用 `App.RoadFeatures.bindStakeAutoFormat` 与 `App.PatrolRouteUI.bindInlineStakeLegGuard`，行内 `<span>` 更新提示，不抢焦点。
- **统一里程控件（`bindOdometerField`）**：禁小数点，负差值或单班 `> 400 km` 经 `App.UI.confirmDialog()` 二次确认。
- **统一赔补偿小数（`bindDecimalField`）**：无 `step` 属性限制，保留 `"1."` / `"1.0"` / `"0.478125"` 中间态；算量与汇总统一使用 `exactMul` / `exactAdd`（`BigInt`），**严禁 `Math.ceil` 与中间 `.toFixed(2)`**。
- **统一计数步进器（`bindCounterField`）**：`>= 0` 防负数、`300 ms` 连击节流、支持直点输入。
- **输入稳定性**：监听 `compositionstart` / `compositionend` 避开中文 IME 组合态；输入期间严禁回写焦点 `value`、严禁 `innerHTML` 重绘父容器、严禁弹「已暂存」Toast；停止输入 `800 ms` 静默落盘并在 `focusout` / `visibilitychange: hidden` / `pagehide` 兜底刷盘。

## 7. 多中队与跨项目扩容规范（长期门禁）

面向未来 **一/二/三中队共库** 及 **路桥公司多项目配置化推广**，后续所有新增或重构代码须遵守以下约定：

- **配置驱动**：业务函数严禁新增写死的地名、桩号边界、方向称谓、中队名、班制时段与赔补偿单价表，统一经 `projectConfig` / `squadConfig` 注入；缺失参数（如未配置起止桩号或分界点）必须安全降级为 `null` 并向用户做透明提示，严禁编造或回退至三中队默认值。
- **层级隔离**：数据模型、本地存储键与云同步槽位预留 `orgId`、`projectId`、`squadId`（存量旧记录无字段时默认兼容归入当前配置作用域）；聚合统计（`getSummaryStats()`）、实时看板、领导白名单快照（`buildLeaderSnapshot()`）与 Excel 导出均须按作用域过滤，杜绝跨中队/跨项目串数。
- **可扩展模式**：
  - 路段拓扑使用 `segments[]` 多段数组表达（适配主线、支线与多互通分段），禁止假设固定 9 节点或固定单个服务区中界；
  - 施工分组同时支持 `by_split_point`（按分界桩号分段）与 `by_direction`（按方向分组）策略切换；
  - 差异化能力（如服务区检查、隧道检查、桥涵巡查、入口拒超、卫星热力图）通过 `featureFlags` 开关控制，无相应设施的项目不渲染无关入口。
- **单库多配与离线包**：新项目或新中队优先通过独立配置包（`projectConfig` + 资源清单/主题品牌元数据）接入，避免复制仓库维护多份代码分叉；`luzheng_bmap_ak_local` 等本机密钥继续与配置包/同步载荷严格隔离。
- **测试双场景原则**：后续新增或重构核心纯函数的单元测试，至少须同时覆盖 **1 套二广高速配置** 与 **1 套虚构的异构项目配置**（例如不同方向名、不同桩号段、无中心服务区、2 班制），验证代码未隐式依赖三中队参数。
