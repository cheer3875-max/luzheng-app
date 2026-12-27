# 更新日志（CHANGELOG）

## 2026-12-27 · `v137`
- **新增 6 大轻量提效模块（零底部 Tab 膨胀、完全向后兼容旧数据）**（[quick-report.js](js/modules/quick-report.js)、[emergency-assets.js](js/modules/emergency-assets.js)、[tunnel-check.js](js/modules/tunnel-check.js)、[law-cards.js](js/modules/law-cards.js)、[squad-dashboard.js](js/modules/squad-dashboard.js)、[issues.js](js/modules/issues.js)、[routine.js](js/modules/routine.js)、[study.js](js/modules/study.js)、[shift-stats.js](js/modules/shift-stats.js)、[storage.js](js/storage.js)、[app.js](js/app.js)、[index.html](index.html)、[sw.js](sw.js)）
  - **突发事件 / 恶劣天气一键快报**（「当班情况」顶部快捷栏与待接班页直达）：内置事故占道、抛洒物、积水/塌方、团雾、车辆自燃、临时封闭、施工异常 7 类模板，支持初报/续报/终报，自动带入时间、当班车牌与附近枢纽/隧道/桥梁地标。
  - **整改前后双图对比 + 7 天快捷限期**（`issues.js`）：兼容原有 `remindAt` 倒计时徽章并新增 `7天后` 预设；新增可选字段 `afterImageIds`，卡片支持「整改前 / 整改后」并排双图留档对比。
  - **应急 / 潮汐物资盘点台账**（「固定工作」顶部快捷入口）：按站点记录沙桶、水马、交通锥、黄闪灯、防汛沙袋与潮汐物资，支持 1 秒打卡齐全或登记缺损同步转事件跟踪，并支持复制汇总与导出 CSV。
  - **全线 15 座隧道专项快查卡**（「固定工作」顶部快捷入口）：直连 `stake-library.js` 自动按中队筛选（可切全线 15 座），支持「全部正常 ✓」打卡、勾选异常项直转事件报修、复制汇总与导出 CSV。
  - **高频执法口径口袋速查卡**（「文件通知」顶部入口）：内置 14 张常见现场执法依据一问一答卡片，支持关键词秒搜与一键复制发给当事人/负责人。
  - **零服务器多中队数据合并看板**（「设置」弹窗内）：纯内存多选合并各中队导出的 JSON 备份（不覆盖本机数据），生成全线总览 KPI、各中队对比、Top 8 高频热点路段及可导入 Excel 的汇总 CSV。
  - `sw.js` 缓存版本号由 `v136` 递增至 `v137`（同步 `app.js` 为 `v1.137.0`）。

## 2026-12-27 · `v136`
- **重点桩号/桥梁升级为独立二级弹窗原地修改**（[patrol-checks.js](js/modules/patrol-checks.js)、[app.js](js/app.js)、[sw.js](sw.js)）
  - 「重点管控桩号段管理」每条卡片的 **`修改`** 按钮升级为直接弹出独立二级修改弹窗（`openEditKeyStakeModal`），支持即时修正桥梁/点位名称、精确桩号、风险类型标签与备注，按回车或点保存即刻生效，解决长列表滑到底部编辑看不到顶部输入框的问题。
  - `sw.js` 缓存版本号由 `v135` 递增至 `v136`（同步 `app.js` 为 `v1.136.0`）。

## 2026-12-27 · `v135`
- **内置《二广高速（怀集至三水段）分中队全线桩号库》与多模块联动**（[stake-library.js](js/data/stake-library.js)、[patrol-checks.js](js/modules/patrol-checks.js)、[construction-audit.js](js/modules/construction-audit.js)、[squad-settings.js](js/modules/squad-settings.js)、[index.html](index.html)、[app.js](js/app.js)、[sw.js](sw.js)）
  - 新增静态数据模块 [stake-library.js](js/data/stake-library.js)，完整收录一中队（怀集南互通 `K2590+709`～古水互通 `K2619+008`，41 处，含犁公顶/护坑岭/石川岭/猫儿岭 4 座隧道）、二中队（古水互通 `K2619+008`～黄田收费站 `K2659+073`，41 处，含文村隧道、`迳塘天桥 K2651+299`、`石寨渡槽 K2653+790`）、三中队（黄田互通 `K2658+639`～云东海站 `K2706+000`，60 处）全部枢纽、收费站、服务区、全线 15 座隧道起止区间、特大桥、西气东输管线、潮汐借道开口及沿线大中桥/高架/分离立交。
  - 「重点管控桩号段管理」升级为分中队选择 + 双粒度一键导入（**`导入核心点位`** / **`导入全部构造物`**），去重追加并自动校准旧估算点位桩号；同步增加快速搜索框、**`一键清空`** 与 **`删当前筛选`** 批量清理按钮（带二次确认，防止误导其他中队桩号）。
  - 施工审核助手隧道识别升级为读取全线 15 座隧道精确起止区间，一/二/三中队审施工均可精准命中隧道高风险提醒。
  - 「中队设置 → 路段基础属性」新增「一键套用：一中队 / 二中队 / 三中队」快捷按钮，一键填入辖区起止桩号与默认限速分界点。
  - `sw.js` 缓存列表纳入 `./js/data/stake-library.js`，版本号由 `v134` 递增至 `v135`（同步 `app.js` 为 `v1.135.0`）。

## 2026-12-27 · `v134`
- **跨模块联动增强与全仓代码瘦身**（[utils.js](js/utils.js)、[contacts.js](js/modules/contacts.js)、[control-zone.js](js/modules/control-zone.js)、[under-bridge.js](js/modules/under-bridge.js)、[construction-audit.js](js/modules/construction-audit.js)、[routine.js](js/modules/routine.js)、[patrol-checks.js](js/modules/patrol-checks.js)、[shift-stats.js](js/modules/shift-stats.js)、[app.js](js/app.js)、[sw.js](sw.js)）
  - **桥下空间联动本班巡查路线**：存在隐患的桥下空间（以及开启「雨天防汛」场景时本月未查的桥下空间）按桩号自动排入「当班情况 → 本班路线 → 事件跟踪」，支持顺路一键「已清理销号」或「本月无异常 ✓」。
  - **施工审核自动推荐布设规范图**：审核结果卡片新增 **`看推荐规范图`** 按钮，结合施工车道、120/100 限速分界点、隧道/立交/移动作业特征自动匹配 18 张官方布设规范图并一键大图核对。
  - **26 项外业清单台账进度联动**：每月 25 日前清单中的桥下空间、建控区、服务区条目自动显示本月台账参考徽章（仅只读参考，不自动打勾）。
  - **全仓代码精简**：公共桩号解析/格式化/区间/HTML 转义/计数值清洗统一收口至 `utils.js`；通讯录选人弹窗统一收口至 `contacts.js`；抽离 `patrol-checks.js` 公共施工操作按钮与 `shift-stats.js` 合并历史台账函数 `getMergedShiftHistory`；清理零调用死代码（`renderRouteLineView`、`saveRoute`、`openReminderEditor`）及重复导出键。
  - `sw.js` 缓存版本号由 `v133` 递增为 `v134`（同步 `app.js` 为 `v1.134.0`）。

## 2026-12-27 · `v133`
- **新增「工作亮点分析（当前班组最近 6 班 / 月度复盘）」**（[work-highlights.js](js/modules/work-highlights.js)、[shift-stats.js](js/modules/shift-stats.js)、[index.html](index.html)、[app.js](js/app.js)、[sw.js](sw.js)）
  - 默认按所选班组抓取最近归档的 **6 个班次**作为本轮班（第 7–12 班自动作为上一轮班计算环比），同时支持切换自然月复盘及全部班组。
  - 离线整合班次归档、事件跟踪、赔补偿、施工与服务区、桥下空间/建控区及通讯稿灵感：生成非零硬核成绩单、自动提炼工作亮点标签、识别 Top 3 热点路段与高发类型、归集典型案例素材池。
  - 提供 **复制群简报 / 复制汇报总结 / 复制 AI 素材包** 三种一键复制出口；在待接班页底部、历史台账弹窗及执勤页历史台账中均提供快捷入口。
  - `sw.js` 缓存列表纳入 `./js/modules/work-highlights.js`，版本号递增至 `v133`（同步 `app.js` 为 `v1.133.0`）。

## 2026-12-27 · `v132`
- **「当班情况」新增「待接班 → 开班配置 → 执勤中」三态流转**（[shift-stats.js](js/modules/shift-stats.js)、[styles.css](css/styles.css)、[app.js](js/app.js)、[sw.js](sw.js)）
  - `localStorage` 新增 `dutyStatus` 状态标记（`'idle'` / `'setup'` / `'active'`）；老用户存在未归档在班数据时默认保持 `'active'`，不影响执勤。
  - `'idle'` 待接班态渲染蓝白/深色双主题蓝色空白页：显示待接班状态与待移交施工/事件提示、居中圆形大号 **`开始接班`** 按钮、下方 **`粘贴导入交办/交班`** 与 **`查看历史台账`** 轻量文字入口；顶部栏与底部 5 Tab 保持正常可点击。
  - `'setup'` 开班配置态仅展示开班设定卡片（班组、班次、车辆、接班公里数、本班路线），底部提供 **`返回`** + **`开始巡查`** 双按钮。
  - `'active'` 执勤态折叠开班信息为顶部摘要条（右侧带 `修改`），完整展开施工/事件、里程、23 项统计与交班区；点击 **`归档本班并复制交班报告`** 后自动切回 `'idle'` 待接班页。
  - `sw.js` 缓存版本号由 `v131` 递增为 `v132`（同步 `app.js` 为 `v1.132.0`）。

## 2026-12-27 · `v131`
- **第二批核心减负新模块与提效升级**（[under-bridge.js](js/modules/under-bridge.js)、[compensation.js](js/modules/compensation.js)、[patrol-checks.js](js/modules/patrol-checks.js)、[routine.js](js/modules/routine.js)、[shift-stats.js](js/modules/shift-stats.js)、[squad-settings.js](js/modules/squad-settings.js)、[storage.js](js/storage.js)、[app.js](js/app.js)、[index.html](index.html)、[sw.js](sw.js)）
  - **新增「桥下空间」月度巡查台账**（挂载于「固定工作」第 3 栏）：一次录入桥梁底数与村道入口/村委电话，跨自然月自动重置本月进度，现场 1 秒打卡「本月无异常 ✓」自动联动当班 `检查桥涵 +1`、「发现隐患」支持同步转事件跟踪、「已清理销号」自动联动当班 `清理桥下杂物 +1`；支持复制本月汇总、导出 CSV 及随中队配置包共享。
  - **新增「赔补偿案件材料时间轴推算防错器」**：输入案发时间自动按中队规范推算清单、勘验起止、勘验图与询问笔录时间，支持手动微调与实时逻辑冲突红字拦截、一键复制规范时间表。
  - **新增「雨天防汛 / 节假日潮汐」顺路重点点位开关**：重点管控桩号标签新增 `雨天防汛`、`节假日/潮汐`，在「本班路线 → 事件跟踪」一键开启后将高危点位按桩号顺序自动插入当班路线，平时关闭零干扰。
  - **服务区双幅防漏状态条 + 7 天备份提醒**：服务区页顶部展示各区本班已查/待查胶囊（点待查一键打卡）；单机值班手机定期备份提醒阈值由 14 天调整为 7 天。
  - `sw.js` 缓存列表纳入 `under-bridge.js`，版本号递增至 `v131`（同步 `app.js` 为 `v1.131.0`）。

## 2026-12-27 · `v130`
- **第一批全站体验清理与规范统一**（[routine.js](js/modules/routine.js)、[control-zone.js](js/modules/control-zone.js)、[storage.js](js/storage.js)、[shift-stats.js](js/modules/shift-stats.js)、[app.js](js/app.js)、[sw.js](sw.js)）
  - 移除「固定工作」中与底部「文件通知」主 Tab 重复的 `文件学习` 子 Tab，精简为 `外业清单 / 建控区` 两栏（旧状态自动回退至 `checklist`）。
  - 统一「建控区」方向选项读取中队方向称谓映射（默认 `广州方向 / 广西方向 / 双向`），兼容旧数据 `上行/下行/两侧` 自动显示；同步放宽 `storage.js` 方向清洗，避免导入备份时被重置。
  - 「当班数据统计」顶部 5 张自动联动卡片优化为 **`路产赔补偿` 通栏置顶 + 下方 4 张 2×2 对称网格**，消除第 5 张落单留白。
  - 同步 `app.js` 的 `APP_VERSION` 与更新记录时间轴至 `v1.130.0`，`sw.js` 缓存版本号由 `v129` 递增为 `v130`。

## 2026-12-27 · `v129`
- **优化按钮文案使其更贴合值班手机辅助模式**（[issues.js](js/modules/issues.js)、[shift-stats.js](js/modules/shift-stats.js)、[handover-sync.js](js/modules/handover-sync.js)、[sw.js](sw.js)）
  - 「粘贴导入交班」按钮与弹窗标题统一改名为 **`粘贴速录/导入`**，同步更新事件跟踪空状态引导文案。
  - 「当班情况」顶部 **`灵感`** 按钮改名为 **`通讯稿灵感`**。
  - `sw.js` 缓存版本号由 `v128` 递增为 `v129`。

## 2026-12-27 · `v128`
- **新增「120 / 100 限速分界点」配置与布设限速牌自动匹配**（[storage.js](js/storage.js)、[squad-settings.js](js/modules/squad-settings.js)、[construction-audit.js](js/modules/construction-audit.js)、[sw.js](sw.js)）
  - 中队「路段基础属性」新增选填项：`speedSplitStake`（分界点桩号，如三中队四会西站附近 `K2671+580`）、`speedBeforeSplit`（小桩号侧限速，默认 `100`）、`speedAfterSplit`（大桩号侧限速，默认 `120`）。
  - 「标准布设桩号核对器」按当前施工桩号自动对比分界点，动态匹配 `限速120牌` / `限速100牌` / `限速80牌`。
  - `sw.js` 缓存版本号由 `v127` 递增为 `v128`。

## 2026-12-27 · `v127`
- **常用服务区新增自动生成南区 / 北区**（[patrol-checks.js](js/modules/patrol-checks.js)、[sw.js](sw.js)）
  - 添加服务区时默认勾选 **`自动生成南区、北区`**，如输入「龙甫服务区」自动生成 `龙甫服务区（南区）`（广州方向）和 `龙甫服务区（北区）`（广西方向），并自动去重防止重复添加。
  - 若取消勾选或名称中已包含南/北/东/西区，则按单条正常添加。
  - `sw.js` 缓存版本号由 `v126` 递增为 `v127`。

## 2026-12-27 · `v126`
- **常用车辆管理统一归入「中队设置」**（[app.js](js/app.js)、[squad-settings.js](js/modules/squad-settings.js)、[sw.js](sw.js)）
  - 移除「设置」弹窗中重复的独立「常用车辆管理」卡片，统一收口至「中队与路段设置 → 中队作业资源管理」。
  - 将按钮文案统一为 **`常用车辆管理（N）`**，并支持新增/删除后即时刷新数量。
  - `sw.js` 缓存版本号由 `v125` 递增为 `v126`。

## 2026-12-27 · `v125`
- **重构「设置」入口与「中队与路段设置」布局**（[index.html](index.html)、[app.js](js/app.js)、[squad-settings.js](js/modules/squad-settings.js)、[sw.js](sw.js)）
  - 顶部右上角按钮与弹窗标题由「备份/恢复 / 数据备份与恢复」统一改为 **`设置`**（图标更新为设置齿轮）。
  - 「中队与路段设置」弹窗中，将 **`中队作业资源管理`** 置顶，**`路段基础属性`** 移入其中并默认收起折叠；**`方向称谓统一映射`** 同步改为默认收起折叠。
  - `sw.js` 缓存版本号由 `v124` 递增为 `v125`。

## 2026-12-27 · `v124`
- **新增「服务区整改通知书」自动联动**（[patrol-checks.js](js/modules/patrol-checks.js)、[shift-stats.js](js/modules/shift-stats.js)、[sw.js](sw.js)）
  - 「服务区问题整改登记」弹窗新增默认勾选的 **`开具服务区整改通知书`** 选项，保存后自动调用 `adjustServiceAreaNotices` 联动当班 **`发送服务区整改通知 +1 份`**。
  - 当班数据统计顶部自动联动区新增 **`服务区整改通知`** 卡片；下方常驻手动步进器精简为最纯粹的 2 项：`处理路面障碍物`、`检查桥涵`。
  - 「手动微调自动联动项」中同步补充 `服务区整改通知（微调）`。
  - `sw.js` 缓存版本号由 `v123` 递增为 `v124`。

## 2026-12-27 · `v123`
- **将「开停工整改通知书」提至当班统计顶部 2×2 自动联动区**（[shift-stats.js](js/modules/shift-stats.js)、[sw.js](sw.js)）
  - 顶部自动联动卡片升级为整齐 2×2 布局：`事故（宗）` / `路产赔补偿` / `开施工整改通知书` / `开停工整改通知书`（点击直达对应子页）。
  - 下方常驻手动步进器精简保留 3 项：`处理路面障碍物`、`检查桥涵`、`发送服务区整改通知`。
  - 在「手动微调自动联动项」中补充 `开停工整改通知书（微调）`。
  - `sw.js` 缓存版本号由 `v122` 递增为 `v123`。

## 2026-12-27 · `v122`
- **新增「施工整改 / 停工整改」联动闭环**（[patrol-checks.js](js/modules/patrol-checks.js)、[shift-stats.js](js/modules/shift-stats.js)、[sw.js](sw.js)）
  - 「施工现场问题整改」弹窗新增 2 选 1 类型切换：**`施工整改`** / **`停工整改`**。
  - 选择 **`停工整改`** 时自动展开 **`同步标记施工点为「正在撤场」`**（默认勾选，可选取消）并自动勾选在「事件跟踪」中生成 **`[停工整改·跟进回执]`** 跟踪事项。
  - 保存停工整改记录时自动调用 `adjustStopWorkNotices` 累加当班 **`开停工整改通知书 +1 份`**。
  - 整改明细卡片对停工整改自动标注 `[停工整改]` 前缀。
  - `sw.js` 缓存版本号由 `v121` 递增为 `v122`。

## 2026-12-27 · `v121`
- **紧急修复「当班情况」空白报错并完善「文件通知」加号映射**（[shift-stats.js](js/modules/shift-stats.js)、[study.js](js/modules/study.js)、[sw.js](sw.js)）
  - 修复 `refreshMoreStatsBadge()` 中 `currentRushes` 在声明前被读取导致的 `ReferenceError` 白屏问题。
  - 为 `study.js` 补充导出 `getFabConfig()`，使「文件通知」页面右下角 `+` 按钮正确打开「添加文件」（`openDocModal`）。
  - `sw.js` 缓存版本号由 `v120` 递增为 `v121`。

## 2026-12-27 · `v120`
- **精简并去重「当班情况」数据统计项（以系统 23 项为准）**（[shift-stats.js](js/modules/shift-stats.js)、[sw.js](sw.js)）
  - 将不常用的 **`劝离路肩停放车辆`** 移入默认收起的「展开更多系统统计项」折叠区；常驻高频区精简保留为：`处理路面障碍物`、`检查桥涵`、`开停工整改通知书`、`发送服务区整改通知`。
  - 彻底移除旧版折叠区中与「展开更多系统统计项」重复的 10 个输入框（交通事故、路产保险理赔金额/宗数、违法行为、帮助故障车、告知执法局、法律文书、劝离行人、栏杆、分流等），统一以系统 23 项为准。
  - 原下方折叠区精简为 **`特殊记录（冲卡车处置 · 撞障碍物记录）`**，仅保留新系统 23 项以外的「冲卡车处置」计数与撞障碍物 / 冲卡车处置明细记录。
  - 所有字段键名与历史 `localStorage` 数据完全向后兼容。
  - `sw.js` 缓存版本号由 `v119` 递增为 `v120`。

## 2026-12-27 · `v119`
- **收紧「转场」按钮仅对长期施工显示**（[patrol-checks.js](js/modules/patrol-checks.js)、[sw.js](sw.js)）
  - 仅当施工点标记为 `isLongTerm`（或 `termType` 含“长期”）时，才在施工卡片及巡查路线施工项中显示 **`转场`** 按钮；非长期施工仅保留撤场闭环流程。
  - `openRelocateConstructionModal` 同步增加非长期施工守卫提示。
  - `sw.js` 缓存版本号由 `v118` 递增为 `v119`。

## 2026-12-27 · `v118`
- **重排「当班情况」常驻数据统计项**（[shift-stats.js](js/modules/shift-stats.js)、[sw.js](sw.js)）
  - 常驻高频区调整为：`处理路面障碍物`、`检查桥涵`、`劝离路肩停放车辆`、`开停工整改通知书`、`发送服务区整改通知`（直接由 `STAT_SCHEMA` 驱动渲染）。
  - 将不常用的 `帮助救障车` 与 `劝离行人(人)/(次)` 移入默认收起的「展开更多系统统计项」折叠区，字段键名与历史数据完全兼容。
  - `sw.js` 缓存版本号由 `v117` 递增为 `v118`。

## 2026-12-27 · `v117`
- **新增「长期施工一键转场（更新桩号并保留轨迹）」**（[patrol-checks.js](js/modules/patrol-checks.js)、[storage.js](js/storage.js)、[sw.js](sw.js)）
  - 施工记录对象兼容扩展 `isLongTerm`（默认 `false`）与 `relocationHistory`（数组元素：`{ time, oldDirection, oldStake, newDirection, newStake, note }`）。
  - 新建/编辑施工弹窗新增 **`长期施工`** 显式勾选开关（与「施工周期」下拉框双向联动），卡片徽章精简显示 **`长期`**。
  - 在施/待查施工卡片及「当班情况 → 本班路线 → 施工」分栏操作区新增 **`转场`** 按钮，弹窗支持只读对照当前位置、选择新方向（默认同当前，可选广州方向/广西方向/双向）、输入新起止桩号（必填）与备注（选填）；确认后自动追加 `relocationHistory`、更新当前方向与桩号，并触发巡查路线分段视图自动重新归属路段。
  - 存在转场记录的卡片底部新增可折叠 **`转场记录 (X)`**（按时间倒序展示）。
  - 交接班报告与复制汇总默认输出最新桩号，长期施工自动附带 **`[长期]`** 标识。
  - `storage.js` 的 `normalizeConstructionSites` 同步兼容并保留 `lanes`、`termType`、`isLongTerm`、`relocationHistory` 字段。
  - `sw.js` 缓存版本号由 `v116` 递增为 `v117`。
