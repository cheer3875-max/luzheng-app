/**
 * 应用统一版本号与历次更新记录（CHANGELOG）。
 * 遵循语义化版本：大版本 X.0.0（major: true 弹一次 What's New）/ 中版本 X.Y.0 / 小版本 X.Y.Z。
 * 与 sw.js CACHE_NAME 尾号保持同步。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  App.Data = App.Data || {};

  const APP_VERSION = "v2.6.187";
  const CHANGELOG = [
    {
      version: "v2.6.187",
      date: "2027-01-03",
      type: "patch",
      major: false,
      items: [
        "站点间专项支持纯数字桩号简输，按行驶方向自动归属相邻站点。",
        "新建专项默认单向，单向提醒校验实际行驶方向，双向专项支持折返触发。"
      ]
    },
    {
      version: "v2.6.186",
      date: "2027-01-03",
      type: "patch",
      major: false,
      items: [
        "巡查站点库统一设置收费站与服务区默认时长，自动推算保留手动锁定时间。",
        "区间专项支持桩号和可选到达、结束时间，已完成专项随巡查记录导出。"
      ]
    },
    {
      version: "v2.6.185",
      date: "2027-01-03",
      type: "patch",
      major: false,
      items: [
        "新增巡查站点与专项库，可按中队配置站点描述、检查时长、收费站动作和站点间专项。",
        "巡查时间轴支持专项勾选与备注，到站、归队及交班时提醒未完成项。"
      ]
    },
    {
      version: "v2.6.184",
      date: "2027-01-02",
      type: "patch",
      major: false,
      items: [
        "情报板点位和提醒班次可按中队配置，班次状态栏支持查看进度并直接打卡。",
        "巡查时间轴摘要右上角提供更多操作，非提醒班次也可从菜单补查情报板。"
      ]
    },
    {
      version: "v2.6.172",
      date: "2027-01-02",
      type: "patch",
      major: false,
      items: ["巡查服务区默认检查 30 分钟，可自定义时长并保存为本站默认值。"]
    },
    {
      version: "v2.6.171",
      date: "2027-01-02",
      type: "patch",
      major: false,
      items: ["监控群快发支持公路左右侧和自定义位置，补录时可保留原方向继续提交。"]
    },
    {
      version: "v2.6.169",
      date: "2027-01-02",
      type: "patch",
      major: false,
      items: ["施工检查表导出照片统一为宽 8.4 厘米、高 6.3 厘米。"]
    },
    {
      version: "v2.6.168",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: ["施工检查表导出照片固定宽度为 6.24 厘米，高度按原图比例计算。"]
    },
    {
      version: "v2.6.167",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: ["涉路施工支持导入日养和专项检查表母版，按槽位选图、互换与核对，离线导出或分享 Word 检查表。"]
    },
    {
      version: "v2.6.166",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: [
        "监控群快发支持多车协同、车道封控、时效记录和草稿保护。",
        "个人机动班可从待接班页独立填报驻点和归队汇报，值班机可粘贴识别里程与码表。"
      ]
    },
    {
      version: "v2.6.165",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: ["机动班事故处置区默认折叠。快发车道胶囊统一显示选中和禁用状态，并遵循自定义词库排序。"]
    },
    {
      version: "v2.6.164",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: [
        "机动班工作台按出发驻点、事故处置、归队汇报排列，联动车辆、人员、联系电话与里程。",
        "新增可自定义的驻点报备发群模板。归队汇报统一复制入口，按需附归队码表。"
      ]
    },
    {
      version: "v2.6.163",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: [
        "个人手机可从待接班页直接进入机动班填报，无需开启巡查班次。",
        "机动班支持按出发与结束码表计算里程、双通道复制，以及独立草稿和本机记录。"
      ]
    },
    {
      version: "v2.6.162",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: [
        "个人模式可在接班时开启机动班填报。模板与常用人员归入自定义库，并联动当前班组成员。",
        "机动班默认仅保存本班数据，按需同步事件。修复重复车牌提取与带车况标记的车辆匹配。"
      ]
    },
    {
      version: "v2.6.161",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: [
        "机动班支持日常、节假日保畅模板和事故快报补录，值班机专用文本可附显式结束码表。",
        "粘贴机动班描述可识别里程、事故与时效。同步更新原记录，重复粘贴不会重复累加。"
      ]
    },
    {
      version: "v2.6.160",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: [
        "监控群快发支持多辆联动车、车道封控和解封、单位到离场及本班四项时效。",
        "手编正文可追加变动或撤销重新生成，未发草稿可恢复，发群历史支持带原记录转终报。"
      ]
    },
    {
      version: "v2.6.159",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: [
        "新增可变情报板登记。可按点位、巡查日和班次配置顺路提醒，并在巡查卡片登记或从总览补录。",
        "启用点位当天全部登记后自动勾核固定工作，撤销时仅回退自动勾核，保留手动完结与已有台账。",
        "固定工作可直接打开情报板总览、复制文本或离线导出 Word，支持本机自定义模板和系统分享。"
      ]
    },
    {
      version: "v2.6.158",
      date: "2027-01-01",
      type: "patch",
      major: false,
      items: [
        "修复巡查掉头端点无法继续的问题，支持连续续排补查、跳过推进和提前归队，并放大底部操作按钮。",
        "接班页补齐出发方向选择，开巡前可切换方向，首趟待办和出发文案同步更新。",
        "支持快捷插入跨高速掉头位及配置服务区掉头，按识别的主线桩号连续排出反向前方站点。",
        "修复同步重载时节假日模式检查引用未定义变量的问题。"
      ]
    },
    {
      version: "v2.6.157",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复「固定工作 → 外业清单」雷达概览条在浅色模式下背景串为深灰且胶囊文字对比度偏低的问题，完成浅色/深色双主题适配"
      ]
    },
    {
      version: "v2.6.156",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "「当班数据统计」顶部恢复「报修缺陷」卡片并与「服务区」并排两列，「检查服务区（自动）」简化为「服务区」"
      ]
    },
    {
      version: "v2.6.155",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "收紧「当班数据统计」顶部「路产赔补偿」卡片为左右并列紧凑排版（左侧数据、右侧「去记录」按钮），并将「事故（宗）」一并合入该卡片；下方「检查服务区」与「检查施工点 / 纠正违规」并排两列"
      ]
    },
    {
      version: "v2.6.154",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复点选首站后顶栏巡查状态未即时刷新、及结束态误计全历史趟次显示「第20趟」的问题（改为严格按本班趟次计数并实时更新状态胶囊）；移除事故卡片「快报 ›」小按钮；将「发出法律文书」并入「路产赔补偿」通栏卡片并将「去登记」升级为大按钮「去记录」"
      ]
    },
    {
      version: "v2.6.153",
      date: "2026-12-31",
      type: "minor",
      major: false,
      items: [
        "巡查流程与状态精简：① 移除「闭环跟踪」按钮与清单，班组卡片「事件 N」改为「跟进闭环（N）」（统计本班组未闭环事件）；② 趟次状态上移至班组行右侧显示「第N趟巡查未开始/进行中/已结束」；③ 时序校验改按上一站最晚结束/打卡时间比较，修复结束晚于下一站开始漏报；④ 点击「确认归队并复制」默认结束本趟，并在下方显示「开始第N趟 · 往广州/往广西」两大按钮"
      ]
    },
    {
      version: "v2.6.152",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "巡查打卡支持自定义「开始 + 结束」双时间段场景：服务区与非直行/非纯掉头的收费站检查自动显示开始与结束双时间选择（带快捷微调），移除「固定」按钮改为服务区「报到」；并在自定义库「收费站与调头位规则」中支持自由配置哪些场景显示起止时间段"
      ]
    },
    {
      version: "v2.6.151",
      date: "2026-12-31",
      type: "minor",
      major: false,
      items: [
        "优化「当班巡查」打卡卡片单手操作与紧凑布局：① 底部改为通栏 48px「确认到达并复制」主按钮、移除独立「复制本条」；②「掉头」降级为浅灰描边胶囊、「插入/跳过」移至卡片右上角物理隔离；③ 移除重复蓝色状态条、进度条最新打卡节点下标出时间、话术默认折叠为单行预览；④ 时间旁新增 -5m/-1m/此刻 快捷微调、「记结束时间」收进「更多 ▾」；⑤ 修复顶部班组栏方向与进行中巡查实时同步"
      ]
    },
    {
      version: "v2.6.150",
      date: "2026-12-31",
      type: "minor",
      major: false,
      items: [
        "取消「当班快速登记」弹窗，恢复原「监控群快发」页面并移除「正式快报（事故）」「简明突发快报」页签；发报类型接入自定义数据库（monitorSendTypes），默认「清障、报修、事故」，支持增删改与排序"
      ]
    },
    {
      version: "v2.6.149",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复安卓新机导入配置后接班选车导致后续输入框无响应的问题：① reloadStateFromStorage 在输入框/下拉框聚焦态跳过全量重绘，避免同步回拉打断输入；② 接班选车回调增加异常兜底与静默暂存，接班公里数改为 type=text + inputMode=numeric（≥16px）"
      ]
    },
    {
      version: "v2.6.148",
      date: "2026-12-31",
      type: "minor",
      major: false,
      items: [
        "重构当班页面右下角「+」快速登记弹窗：聚焦「事故 / 清障碍物 / 报修」三类核心录入；默认先录入保存，录入完毕再按需点击「生成快报」（支持切换监控群初报/解封终报/正式快报并一键复制），原故障车/劝离/桥涵保留在底部「其他类型」入口"
      ]
    },
    {
      version: "v2.6.147",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "精简「当班数据统计」首屏：右上角收拢为「更多 ▾」（含「粘贴统计（清洗）」「复制填报清单」「节假日数据统计」）；将低频的「出动人数」「联合巡查」「+ 疏导拥堵」移入「更多统计项」折叠区内"
      ]
    },
    {
      version: "v2.6.146",
      date: "2026-12-31",
      type: "minor",
      major: false,
      items: [
        "新增通用「节假日 / 专项巡查日报（22:30 报送）」模块：跨班次聚合 13 项指标、5 条逻辑校验、Tab 分隔一键粘贴 Excel、精简文本快报及纯前端 .xlsx 合并日期行模板回填导出；补齐出动人数、路警联合巡查、疏导拥堵及事故接报/到场时间可选字段"
      ]
    },
    {
      version: "v2.6.145",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复「继续巡查下一站（允许重复过站）」点击无效：recomputeDynamicNextEntry 补齐 allowRevisitOnRemaining 透传并在边界异常时自动补挂未遍历站点"
      ]
    },
    {
      version: "v2.6.144",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "将「各班次收费站按钮定制（早/中/晚班）」从巡查路线「更多 ▾」移入「自定义数据库 → 巡查与专项 → 收费站与调头位规则」卡片内，点击即保存并与打卡按钮实时联动"
      ]
    },
    {
      version: "v2.6.143",
      date: "2026-12-31",
      type: "minor",
      major: false,
      items: [
        "新增「收费站按钮定制（按班次）」：可在「更多 ▾」内分别勾选早/中/晚班经过收费站时显示的动作按钮（直行/入口拒超/外广场+拒超/掉头/协助拒超）；并为「到达 / 归队」增加卡片收缩成圆点上移汇入上方路线图的过渡动画"
      ]
    },
    {
      version: "v2.6.142",
      date: "2026-12-31",
      type: "minor",
      major: false,
      items: [
        "完善 Offline-First 全量离线就绪体验：SW 支持 SKIP_WAITING 与 GET_CACHE_STATUS 通信，启动期主动申请 navigator.storage.persist() 并以 requestIdleCallback（Safari setTimeout 兜底）后台静默预热静态资源；「设置」新增「本地离线就绪状态」卡片（状态显示 / 检查更新 / 重建本地静态缓存，绝不触碰 IndexedDB 业务数据）"
      ]
    },
    {
      version: "v2.6.141",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "服务区卡片时间行新增「固定开始 / 已固定」按钮：支持选择并一键固定开始时间（持久化 pinnedArrivedHHMM），同步复制「到达{服务区名称}开始对服务区进行检查。」"
      ]
    },
    {
      version: "v2.6.140",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "重构巡查路线打卡卡片按钮布局：移除顶部「到达」并将「复制本条」上移至时间行同行；底部左侧主按钮改为「到达」（终点回到驻地/中心站时自动显示为「归队」，未手动改时间点击时自动刷新为最新时刻），底部右侧左右对齐放置「插入」与「跳过」"
      ]
    },
    {
      version: "v2.6.139",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "「设置」新增「自动更新新版本」开关（默认关闭）：关闭时保留在当前版本，不自动检测更新或弹窗；开启后联网切回前台自动检测，空闲无弹窗时自动刷新升级，填写表单时改为温和提示条"
      ]
    },
    {
      version: "v2.6.138",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "精简巡查路线最近位置栏为单行「站点-实时方向」（如 云东海站-往广西），移除时间与「上次更新于 X 分钟前」占位行"
      ]
    },
    {
      version: "v2.6.137",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "将当班巡查班组卡片内的固定日提醒胶囊移至「桩号(N)」右侧同行显示，进一步压缩头部垂直高度"
      ]
    },
    {
      version: "v2.6.136",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "精简当班巡查头部与路线顶部栏：固定日提醒胶囊收进班组卡片内部作为紧凑分隔次行；移除路线顶部栏的「掉头」与「复制整趟」按钮（仅留「进行中 / 闭环跟踪 / 更多 ▾」），并将「复制整趟」保留在「更多 ▾」菜单内"
      ]
    },
    {
      version: "v2.6.135",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复巡查路线已打卡卡片 4 项问题：① 拆分「修改」与「撤销」，新增 sharedEditingCheckedId 锁定编辑态（不再自动收起或跳去下一站）；② 撤销时保留原时间草稿并定位回当前卡片；③ 修复已打卡预览露出 {节点}/{卫生范围}/{停放前缀}/{服务区施工句} 占位符及浅色模式深灰底串色；④ 收费站默认动作改为「直行」，掉头位保持默认「掉头」"
      ]
    },
    {
      version: "v2.6.134",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "巡查路线「此刻」按钮改为「到达」；在服务区点击「到达」自动保存并固定到达时间，并复制「到达{服务区名称}开始对服务区进行检查。」及弹出提示"
      ]
    },
    {
      version: "v2.6.133",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "优化当班巡查头部与详情区：① 新接班按 shiftId 默认自动展开详情区（本班手动收起后保持尊重不强弹）；② 固定日提醒胶囊始终置顶显示于班次头部与展开路线之间；③ 移除头部「全部施工」与「修改」胶囊，将「修改班次信息」迁入「更多 ▾」菜单"
      ]
    },
    {
      version: "v2.6.132",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复当班巡查路线 3 项问题：① 浅色模式下 .pr-site-card-v2 因缺失 --surface 变量误用深灰底配深色字，现已双主题显式高对比适配；② 沿线未进场施工主按钮改为「已进场 → 检查 / 已查 ✓」（复用 confirmConstructionEntry 与原正常已查弹窗）；③ 服务区卡片「掉头」按钮移至标题行右侧同行，不再单独占行"
      ]
    },
    {
      version: "v2.6.131",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复检查服务区及站点的到达时间修改后无法固定保留：修改到站时间立即持久化 pinnedArrivedHHMM（已打卡节点同步更新 arrivedAt），刷新/切换/点记结束时间均保持该到达时间，点「此刻」可恢复当前时间"
      ]
    },
    {
      version: "v2.6.130",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "巡查路线「在此后插一条」按钮精简为「插入」，并改为插入在当前待办站之前（先处理临时插入点，再继续原下一站）"
      ]
    },
    {
      version: "v2.6.129",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复快报弹窗「涉事车牌 / 拯救车牌」在 iOS 中文输入法下拼音变大写乱码无法选字：移除 autocapitalize=\"characters\" 与 input 同步 toUpperCase()，新增 IME 合成态安全绑定 bindImeSafePlateInput() 与 normalizePlateInput()（保留汉字、清理残留撇号、支持多车牌）；并修复弹窗顶部安全区留白与右下角 + 悬浮按钮遮挡问题"
      ]
    },
    {
      version: "v2.6.128",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复赔补偿标准库卡片实时小计与底部合计不一致：移除 refreshEditorSubtotal() 对中间工程量及金额的 roundMoney 舍入，统一改用 BigInt exactMul / formatExactDecimal（如 0.5×0.8×0.06×680 精确显示 0.024m³ 与 ¥16.32，无浮点尾数）；并抬高右下角 + 悬浮按钮避免遮挡赔补偿底部悬浮栏"
      ]
    },
    {
      version: "v2.6.127",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "赔补偿计算器新增「金额微调（可选）」功能：支持 ±1/±10/±100 快捷步进、去零（抹角分）、自定义精确正负小数与微调说明；采用 BigInt exactAdd 严防浮点误差且绝不进位，同步呈现在合计条、悬浮条、保存记录与复制汇总中"
      ]
    },
    {
      version: "v2.6.126",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复当班巡查下方待检/长期施工卡片区漏显跨日待进场施工的问题，并新增「前方即将到达 · 优先检查」自动置顶分组：随当前巡查站点与方向动态推进，轮到检查的施工自动置顶至卡片最前"
      ]
    },
    {
      version: "v2.6.125",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "施工「布设中 / 正在撤场 / 已撤场」发群话术自动提取锥头桩号（往广州取较小端、往广西取较大端，不再输出整段起止区间）"
      ]
    },
    {
      version: "v2.6.124",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "点击施工「已撤场」时新增确认弹窗：提供「计入当班检查次数」勾选框（默认读取「设置」开关，可单次临时调整）、发群话术预览及「仅确认撤场 / 撤场并复制发群」双按钮"
      ]
    },
    {
      version: "v2.6.123",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "将「撤场计次」开关从施工页面移入「设置」，并使已撤场统计严格受该开关控制；为「布设中」「正在撤场」「已撤场」新增标准发群话术模板，点击状态后弹窗提示是否复制发群"
      ]
    },
    {
      version: "v2.6.122",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复施工统计自动生成数据偶尔丢失：补齐 storage.js normalizeData() 与 realtime-sync.js 对 constructionActionLogs 的持久化与同步支持，并在无本班动作流水时防止 recomputeShiftConstructionStat() 误将既有统计覆盖清零"
      ]
    },
    {
      version: "v2.6.121",
      date: "2026-12-31",
      type: "patch",
      major: false,
      items: [
        "修复巡查路线掉头后方向冲突、后续站点折叠卡再次堆叠及序号跳变（如 (2) 跳到 (10)）：固定单下一站动态模式，移除被旧缓存开关阻塞的 recomputeDynamicNextEntry 拦截，自动检测并重算与上一打卡站方向冲突的下一站，并修正待办序号计算"
      ]
    },
    {
      version: "v2.6.120",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复巡查路线出现重复站点及归队门控：创建趟次与打卡后按站点自动去重（每站每侧服务区仅遍历一次），关闭 recomputeDynamicNextEntry 自动重复过站；遍历完自动衔接回站归队，未遍历完时点击归队或结束本趟均弹出确认框列出未查站点"
      ]
    },
    {
      version: "v2.6.119",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "优化「当前待接班 · 上一班已归档」首页为单屏紧凑布局：压缩标题/日期/待移交间距、收紧上一班摘要卡与班组/班次按钮高度，防止顶栏副标题换行，确保「开始巡查」按钮完整呈现在手机一屏内"
      ]
    },
    {
      version: "v2.6.118",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "施工审核配置改为按项目/中队隔离读取与保存（辖区桩号、风险规则、人工复核均绑定 projectId::squadId），缺失时不静默套用他队硬编码桩号，并在审核助手与规则设置中给出安全提示"
      ]
    },
    {
      version: "v2.6.117",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "「固定工作 → 外业清单」升级为「防遗忘与特别交办雷达」：修复 storage.js 缺失 special 导致 #28/#31/#32 误落每日重置的问题；新增多节点专项解析（跨年推断）与独立节点勾选胶囊；日常项默认静默不计红点（支持手动钉选 📌 易忘）；重构顶部雷达胶囊筛选栏、+ 记交办与管理菜单、4 视角切换及卡片 ⋯ 菜单；新增底栏固定工作角标与可配置提前提醒参数"
      ]
    },
    {
      version: "v2.6.116",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "优化「查看全文 ›」归档报告抽屉：顶部锚点胶囊区分有数据高亮与 0 项弱化、概览区改为 4 格 KPI 汇总卡 + 默认折叠原始纯文本报告、待移交/施工/报修/案件/服务区/障碍物全面升级为结构化胶囊卡并支持安全员 tel: 一键拨号，案件合计金额右对齐高亮，空板块改为紧凑单行弱化显示"
      ]
    },
    {
      version: "v2.6.115",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "施工列表卡片全面胶囊化（统一 4 行布局，共用待进场/计划、在施/待查、待整改、已撤场）：复用 App.ConstructionRiskEngine 呈现 P1-P4 左侧色条、微型车道槽位图、作业长度/反向桩号、真实道路特征胶囊、动态时间状态（替代僵硬明日计划）、班次重叠标签、合规与冲突警示胶囊及安全员 tel: 一键拨号胶囊；并在列表上方新增「出发前速览」横向筛选胶囊栏"
      ]
    },
    {
      version: "v2.6.114",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "施工计划审核助手升级为智能风险预警系统：新增顶部可点击风险概览 KPI 与 8 项筛选胶囊、可配置规则引擎（交通组织/真实桩号特殊区域/跨午夜多时段夜间作业/资料待核实）、两两关联分析（时间冲突/距离过近/交通叠加/夜间集中自动合并并定位卡片）、4 区可折叠卡片（高/中风险默认展开，常规收起）及人工复核与规则变更日志"
      ]
    },
    {
      version: "v2.6.113",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复施工计划审核助手上传 Excel/CSV 后无反应：正确 await 异步 readWorkbookSafely()、改用 App.ProjectConfig.getActiveProjectContext() 读取配置，并从 dataStartRowIndex 开始解析跳过表头与横幅行"
      ]
    },
    {
      version: "v2.6.112",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "施工计划审核助手新增本地 Excel / WPS / CSV 上传审核（纯离线复用 App.ConstructionExcelImport）：支持点击与拖拽上传、Sheet 切换、同文件重选解析、辖区外统计折叠与清空，归一化结果汇入同一 TSV 审核管线"
      ]
    },
    {
      version: "v2.6.111",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复「查看全文 ›」本班新增报修混入历史 9 月单号与已闭环记录（如 83 条）：抽离 getShiftNewOpenRepairs() 并在写入快照与读取旧快照时双重过滤，严禁放行缺 reportedShiftDate 的历史全量及已闭环终态，支持从单号 YYYYMMDD 兜底解析业务日期"
      ]
    },
    {
      version: "v2.6.110",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复归档后重新开班巡查路线未重置 Bug：为 patrolRouteRuns 增加可选 shiftId 绑定，归档时封存当前活跃路线（archiveActiveRunsForShift），新开班创建绑定新 shiftId 的全新 0 站路线（startFreshRunForShift），同 shiftId 刷新续巡完整保留进度"
      ]
    },
    {
      version: "v2.6.109",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "将「事件跟踪」记录从「待移交跟进」默认解耦：新增可选字段 needShiftHandover（默认关闭），仅显式勾选且未闭环事件进入待移交汇总与「查看全文 ›」待移交清单；其余未闭环事件统一保留在「事件跟踪」并在待接班页提供「事件跟踪待办 N 条 ›」直达入口",
        "事件新增/编辑弹窗补充「需移交下班」开关，开启且未闭环时卡片显示「移交下班」徽章；[事件·状态] 展示层去重重复的方向/桩号前缀"
      ]
    },
    {
      version: "v2.6.108",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "新增施工审核纯函数引擎 js/modules/construction-risk-engine.js（App.ConstructionRiskEngine）：字段归一化（车道/时间/过夜/桩号反向）、可扩展 3/4 车道区段（laneCountZones，唐家收费站 K2705+942 后配置为 4 车道）、四维视觉风险评分（P1–P4 可解释明细）、时空冲突检测及批量体检分析（预留 riskTagIds[]）"
      ]
    },
    {
      version: "v2.6.107",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "升级「待接班 → 查看全文 ›」为全屏深色归档详情抽屉（含吸顶概要/分类锚点胶囊、待移交/施工/报修/案件精准明细/文书/服务区/障碍物分区及底部固定操作栏），与「交接班报告已复制」同源",
        "归档时保存可选结构化明细快照 detailSnapshot，兼容历史旧归档无快照回退提示"
      ]
    },
    {
      version: "v2.6.106",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复施工归档后重新导入不显示 Bug：去重升级为 4 态（忽略软删墓碑 deleted/deletedAt；仅命中归档/已撤场时若日期不重合则判为 new 新建，日期重合则判为 matched_archived；活跃同项为 duplicate_active）",
        "commitConstructionImportBatch() 新增 archivedStrategy（create_new 新建记录默认 / restore 恢复原记录并清除 archived/exitStatus / skip 跳过），支持一键回滚完整还原归档状态并返回 breakdown 落位分布"
      ]
    },
    {
      version: "v2.6.105",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复 Excel 导入施工时段出现 5 位序列号（如「46384 7：00-24：00」）的问题：先分别转换 dateStart/dateEnd/time 再拼接，同时兼容内嵌 Excel 日期序列号转换与全角冒号规整为半角（如「2026-12-28 7:00-24:00」）"
      ]
    },
    {
      version: "v2.6.104",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "定位并修复 .xlsx XML 解析致命 Bug：parseXlsxXmlSheet() 单元格正则 /<c\\b([^>]*)(?:\\/>|>/ 因贪婪匹配吃掉自闭合空单元格（如 <c r=\"I5\" s=\"12\"/>）末尾斜杠，导致紧邻的 J5/J6/J7 桩号列被整格吞噬为空；改为非贪婪 /<c\\b([^>]*?)(?:\\/>|>/ 彻底恢复",
        "导入预览弹窗新增「解析异常诊断（已脱敏 · 一键复制）」面板：出现 0 条或缺有效桩号时自动输出版本号、表头/起始行、各列映射与首行命中状态，便于秒级定位问题"
      ]
    },
    {
      version: "v2.6.103",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复 Excel 导入仍偶发显示「无桩号」：新增数据行桩号正则自动反探列（autoDetectStakeColIfMissing）与行级桩号兜底识别，并清洗不可见空白字符（\\u00A0/\\u200B/\\uFEFF），兼容异常列名或旧表头映射记忆缓存"
      ]
    },
    {
      version: "v2.6.102",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复真实施工报备表导入 5 项缺陷：扩充通用词典（施工区域 / 占用路面情况 / 作业内容 / 施工单位（标段） / 施工现场负责人）与项目配置方向别名（南行=广州方向、北行=广西方向）",
        "识别并跳过表头纵向合并延续行（如「交警已同意」所在行），增加疑似表头行拦截；兼容小写与全角桩号（如 k2692+000-k2689+800）；重复项「跳过已存在」默认不勾选并联动禁用「确认导入（0 条）」"
      ]
    },
    {
      version: "v2.6.101",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "扩展 project-config.js 支持 squads[].turnaroundEndpoints[] 与 routePolicy（三中队预设云东海站/黄田站为掉头位端点，一/二中队留空自动降级 ordered_stops）",
        "新增零硬编码纯规划函数 planRemainingPatrolNodes()：实现「掉头位到掉头位」spanStatus 判定与三段式智能排序（顺路段 → 折返段 → 折返衔接标记 need_reverse），严格去重且不提前解锁回站终点"
      ]
    },
    {
      version: "v2.6.100",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "重构 Excel 施工导入表头识别（detectSheetAndHeader）：在 !merges 横向铺满之前按原始非空列数与合并跨度排除顶部横幅大标题与填报说明行，支持双层合并表头自动拼接与下方数据行桩号/日期前瞻加分，禁止超过 20 字长句模糊误命中表头",
        "导入预览弹窗新增工作表与表头行切换器、0 条/缺桩号时自动展开列映射与可点选的前 8 行原始预览；将「线路」纳入列映射面板使「已识别 N 列」与下拉框一致；修复「重复项：跳过已存在」文字截断及 0 条时禁用「确认导入」按钮"
      ]
    },
    {
      version: "v2.6.99",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "彻底修复「中途掉头后仍弹出回四会中心站」缺陷：createRunFromTemplate() 启动即快照全量 requiredStopKeys（存量趟次从模板推导，绝不用截断后的 entries）；当仍有未巡查站点时，predictNextNode() 允许沿新行驶方向重复过站（如龙甫北区掉头往广州后正常推导出大旺站），且空队列兜底卡严禁在未遍历完成前显示「回四会中心站」与「结束本趟」"
      ]
    },
    {
      version: "v2.6.98",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "新增配置驱动的「路线遍历完成才解锁回站终点」纯门控 evaluateReturnToBaseGate() 与 requiredStopKeys 快照（支持 featureFlags.hasServiceArea: false 与 rules.requireFullTraversalBeforeReturn: false）",
        "新增「更多 ▾ → 提前返站（应急出口）」二次确认解锁；统一顶条「最近位置」与轨内标题时间字段（均为 arrivedAt），消除 1 分钟差值"
      ]
    },
    {
      version: "v2.6.97",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "在「当班巡查 → 交接班备注」上方新增通用配置驱动「移交事项」模块（js/modules/handover.js），内置 未撤场施工 / 赔补偿案件 / 违法案件 / 其他 4 套可编辑模板（支持自定义类别与 LWW 墓碑软删、恢复默认）",
        "支持勾选本班未撤场施工自动汇总文案、案号自动补齐「号」（防「号号」）、跨班次 pending→received→done 闭环、以及「填入移交汇总」按行追加且不覆盖/不重复写入手写备注"
      ]
    },
    {
      version: "v2.6.96",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "新增配置层 js/config/project-config.js（DEFAULT_PROJECT_CONFIG，一/二中队 segments 保持 [] 留空）与零硬编码通用离线解析引擎 js/modules/construction-excel-import.js（支持 .xlsx / .xls / .csv 自动 UTF-8/GBK 编码检测、Sheet 择优、合并单元格展开、列映射记忆、5 态管段归属判定、作用域内去重与批次一键回滚）",
        "施工子页签新增「上传 Excel」与「导入记录」入口（含预览弹窗、XSS/公式注入防护、重复项跳过或覆盖策略）"
      ]
    },
    {
      version: "v2.6.95",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复「掉头」后剩余站点与「下一站」操作卡消失：recomputeDynamicNextEntry() 自动保底补挂回程「四会中心站」（baseRole: 'end'），visitedTollGates/visitedServiceAreas 绝不删空基地站；存量空队列活跃趟次自动提供「回四会中心站 / + 临时下收费站 / 结束本趟」操作卡",
        "取消预设总站数分母（如 7/7、9/9）与百分比（100%），删除标题右侧重复进度胶囊；统一改为开放式动态文案「已打卡 X 站 · 途经 Y 项（施工 A · 事件 B）· 最近：...」"
      ]
    },
    {
      version: "v2.6.94",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "抽离单一进度口径纯函数 computePatrolProgress()，统一驱动顶条「最近位置」、轨内标题「已完成 X/T 站（P%）· 途经 Y 项（施工 A · 事件 B）」及右侧紧凑进度胶囊",
        "采用方案 A 连线进度轨：圆点轨完整渲染全部真实站点（绿实心=已完成、亮蓝虚环=下一站、暗灰空心=待到站、灰虚环=跳过），连线区分已完成绿实线 / 当前行驶段亮蓝虚线 / 后续灰细线 / 跳过灰虚线，消除孤立进度条与节点错位"
      ]
    },
    {
      version: "v2.6.93",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "紧急修复 v2.6.92 巡查路线渲染报错「curShiftDate is not defined」：将 curShiftDate 提升回 renderAccordionTimeline() 顶层作用域，恢复当班巡查与施工 3 段分组渲染"
      ]
    },
    {
      version: "v2.6.92",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "打通「障碍物/清障」全入口上巡查路线轨：修复 buildPatrolTimelineItems() 未接入渲染及 classifyIssueEventKind() 将「撞障碍物」误判为事故的缺陷；快报器（+）与「在此后插一条」新增障碍物自动关联 issues（sourceRunId），路线轨实时显示青蓝菱形「障」与「已完成 X 站 · 途经 Y 项」+ 细进度条",
        "升级「闭环跟踪 (N)」与「事件跟踪」双向联动：仅统计本趟关联的未闭环事件（不混入跨日旧账），开启后高亮轨道未闭环点位并展开联动清单（支持定位 / 推进状态 / 办结确认 / 去事件跟踪并定位高亮），修复「在此前插一条」笔误为「在此后插一条」"
      ]
    },
    {
      version: "v2.6.91",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "保留服务区卡片「掉头」按钮：点选后幂等切换至反方向并写入「，掉头往{新方向}继续巡查。」描述，同步更新实时预览（调整时间或点「此刻」不再丢失），取消掉头时自动恢复驶入方向与原描述",
        "优化当班巡查「交接班备注」保存机制：改为 IME 安全的 800 ms 静默防抖写入，并在失焦 / 切后台 / pagehide 时兜底落盘，避免打字过程中弹出「数据已暂存」提示抢焦点或收起键盘"
      ]
    },
    {
      version: "v2.6.90",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "扩展 custom-db.js 支持按 slotKey 逐槽 LWW 合并的 squadLiveStatuses 映射（兼容旧单值 squadLiveStatus）；realtime-sync.js 推送遇 HTTP 409/412 并发冲突自动执行 1 次 pull → 合并 → push",
        "patrol-route-ui.js 抽离并导出纯函数 groupConstructionsInto3Legs() 与 deriveSquadLiveStatus()，同时修复未结束服务区预览提前将开始时间误填为结束时间（改为 --时--分）"
      ]
    },
    {
      version: "v2.6.89",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "抽离统一施工状态话术确认弹窗（openConstructionStatusCopyDialog）与话术生成纯函数（buildConstructionGroupMessage），覆盖 布设中 / 检查 / 撤场中 / 已撤场 / 整改 全部 5 种状态（先落盘再询复制，支持 ±1/±5 微调与整改说明实时预览）",
        "新增 buildPatrolTimelineItems() 与彩色事件点样式（施/障/故/车/急/超，颜色+形状+单字标三重区分）；关闭施工状态弹窗自动写入 collapsedConstructionIds 收起入轨（零重复）",
        "扩展 squadLiveStatuses.nodesSummary[] 轻量 kind/label/stakeText 字段（严格隐私白名单），同步适配实时看板「车辆巡查路段」只读彩色点"
      ]
    },
    {
      version: "v2.6.88",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "班组顶卡第一行升级为紧凑语义方向胶囊（「往广州 ↑」蓝 / 「往广西 ↓」青绿，支持点击弹窗一键切换本趟出发方向，适配深浅双主题与 360px 窄屏）",
        "移除「详情」内重复的「出发方向：XX」整行；原「掉头」按钮紧凑迁至「进行中 | 闭环跟踪」行内，保留完整接报置顶与掉头功能"
      ]
    },
    {
      version: "v2.6.87",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "彻底修复「掉头后重复出现已去过的大旺站」与「点跳过连出 8 个灰色虚环」死循环：新增 buildVisitedSets()，predictNextNode() 自动跳过已打卡收费站、同侧服务区与已跳过站",
        "强化 relocateSkippedEntry() 4 条不变式（严格向后搜未打卡掉头点、禁止重排已搬移节点/已去收费站），新增 800ms 跳过防抖、skipped 虚线连线及「更多 ▾ → 清理重复跳过节点」"
      ]
    },
    {
      version: "v2.6.86",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复施工状态全显示「在施」的根因：storage.js normalizeConstructionSites() 补齐持久化 stage 字段（保留 布设中 / 在施 / 撤场中 / 待整改 / 已撤场 真实状态）",
        "施工列表恢复按行程 3 段分组（以龙甫服务区 K2677+790 为中界，随往广州/往广西动态翻转顺序并严格段内排序，消除跨方向混排；跨段标「跨段」、异常记录单列尾组）",
        "施工卡片恢复左侧 3.5px 状态竖条 + 完整信息胶囊栏（方向、占用车道、施工时间、安全员电话可点拨号、跨段/越界提醒）+ 4 按钮操作组（正常已查 / 问题整改 / 发群 / 更多 ▾）"
      ]
    },
    {
      version: "v2.6.85",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "完成全库数字/时间输入审计（31 处 type=number、13 处 type=time、12 处 type=datetime-local），新增公共输入模块 js/modules/numeric-inputs.js（App.NumericInputs）统一封装 5 类标准输入绑定器",
        "在根目录 AGENTS.md 沉淀《数字与时间输入规范》长期门禁；同步注册 index.html 与 sw.js（共 63 脚本）并新增专项单元测试 test-numeric-inputs.cjs"
      ]
    },
    {
      version: "v2.6.84",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "精简开班页路线选择为「出发方向：往广州 / 往广西」（等宽两列紧凑按钮，保留底层 route_demo_1 / route_demo_2 存储键不变）",
        "统一顶卡与巡查路线详情栏显示口径为「往广州 / 往广西」，并对历史含「路线一：北往南 / 路线二：南往北 / 先云东海后黄田」的记录做只读映射展示"
      ]
    },
    {
      version: "v2.6.83",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "在「更多 ▾」菜单恢复「结束本趟」（仅进行中趟次显示，点击后全部收起并置为待命）",
        "巡查路线下方直接呈现「本班待检施工」列表（长期施工三班全显、含待整改与早班待查施工），按当前巡查方向与上一站桩号智能排序（往广州递增、往广西递减），下一处即将轮到的施工自动升到最前并标「即将到达」"
      ]
    },
    {
      version: "v2.6.82",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "精简「更多 ▾」菜单：移除「交班装备（选填）」与「重开本趟 / 结束本趟」两项",
        "将「改方向」改为「掉头」，新增「掉头 / 监控接报」弹窗：粘贴监控群故障车/事故/障碍物等消息自动识别类型、方向、桩号、车牌，支持「识别并置顶提醒」（顶部高亮条提供「复制发巡查」与「已到场/已清理」，点击完成自动移除提醒、插入巡查记录并联动记账统计），同时保留「仅掉头往对向」"
      ]
    },
    {
      version: "v2.6.81",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「在此前插一条」弹窗：收费站默认动作改为「掉头」（uturn），专项检查默认「直行」（pass）且点选常用工作词条时正确隐藏收费站选项区"
      ]
    },
    {
      version: "v2.6.80",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复掉头站标题与正文方向前后矛盾的 Bug（如标题「掉头→往广州」、正文「掉头往广西方向巡查」）：改为严格基于上一站方向幂等计算 e.direction，并在圆点详情展示/复制时通过 alignUturnNoteDirection() 自动对齐历史记录文案"
      ]
    },
    {
      version: "v2.6.79",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「结束本趟」后自动全部收起（仅保留已完成圆点轨摘要，隐藏未打卡待办卡）",
        "下一站（未打卡）操作卡移除「收起 ▴」按钮，保持操作卡常驻",
        "「在此后插一条」改为「在此前插一条」，插入位置调整到当前站之前（应对不去下一站直接转场/插单场景）"
      ]
    },
    {
      version: "v2.6.78",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复展开站卡修改时间或点击「此刻」后下方描述文案不实时更新的问题：引入 syncTextareaFromTime()，实时将所选 HH:mm 渲染为中文「HH时mm分」填入预览文本框（含初始展开即显示真实时间）"
      ]
    },
    {
      version: "v2.6.77",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复动态生成的「下一站」（如（12）黄田站）默认折叠为单行的 Bug：将 sharedExpandedEntryId 默认展开逻辑移至 predictNextNode() 追加节点之后，并自动跳过已打卡/已跳过节点"
      ]
    },
    {
      version: "v2.6.76",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "精简「当班巡查 → 详情」顶部：移除重复的路线大下拉框与「线路抬头」编辑栏，改为单行方向提示 +「改方向」弹窗（旧 headerRouteLines 静默兼容）",
        "「下一站」默认直接展开操作卡，新增可修改到站时间（<input type=\"time\"> + 「此刻」按钮 + timeDirty 防覆盖）并恢复「一键打卡并复制」（仍接入 80 km/h 校验并更新 squadLiveStatus）",
        "修复圆点展开区裸露 {结束时间} 占位符：引入 sanitizeNoteForDisplay() 兜底显示与复制，并新增「结束并复制」按钮"
      ]
    },
    {
      version: "v2.6.75",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "实时看板 V2.0（realtime-dashboard.js）在 KPI 区下方、「事件业务闭环进度」上方新增只读「车辆巡查路段」卡片（默认三中队，可切全部中队；按打卡节点更新、无地图、零操作按钮）",
        "扩展 squadLiveStatus 轻量节点摘要 nodesSummary[] 与领导快照白名单（strict whitelist：无 lat/lng、无姓名手机号、无 note 原文、无 AK；plateNo 单独开关控制）"
      ]
    },
    {
      version: "v2.6.74",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "仅移除施工模块中的「日常 / 专项 / 未分类」UI 分类角标与切换控件（完整保留独立施工 tab、站间内嵌施工卡及旧记录字段兼容性，总数不受影响）",
        "巡查路线连续已完成/已跳过节点压缩为「patrol-dot-chain」圆点串联轨（>=36px 热区、掉头环、跳过虚环、自动换行，夹在两完成点间的施工折叠为「施工·N」胶囊可点开，当前待打卡段施工保持展开）",
        "修复非掉头站（如大旺站、龙甫服务区北区）误标「掉头→...」问题：抽离 isRealUturnNode()，仅真实掉头动作节点显示掉头标记，service_area 默认禁止显示掉头标记"
      ]
    },
    {
      version: "v2.6.73",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「事件跟踪」新建事件弹窗接入同款巡查方向徽标（「已按当前巡查带入：{方向}」）、IME 安全防抖桩号行内提示与提交确认（支持一键切换建议方向或确认越界补录）"
      ]
    },
    {
      version: "v2.6.72",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "默认巡查路线精简为 9 节点（5 个收费站各 1 次、龙甫南/北服务区各 1 次），旧模板检测重复站时显示「含重复停靠站 · 一键去重」（不静默覆写）",
        "修复跳过重排：service_area / base 原地灰显不跨掉头；收费站跳过使用固定 origOrder 降序稳定排列，消除多站跳过乱序 Bug",
        "强化「临时下收费站」快捷添加：置于「在此后插一条」首项与「更多 ▾」菜单，支持快捷选站/动作、自动继承当前方向、标「临时下站」及二次确认删除"
      ]
    },
    {
      version: "v2.6.71",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "新增统一巡查区间上下文与桩号校验（deriveCurrentPatrolContext / validateStakeAgainstLeg）：掉头后自动取新方向；上一站后方容差 300 m、掉头位与管段边界容差 0 m（严格拦截 K2658+000 越界）",
        "右下角「+」快报器支持默认方向自动继承（不覆盖用户手动切换），并接入 IME 安全防抖行内提示与提交确认弹窗（可一键切换建议方向或确认越界补录）",
        "补充专项测试 test-stake-leg-guard.cjs 覆盖往广西/往广州双向边界、反向建议、缺桩号回退及区间桩号方向倒置校验"
      ]
    },
    {
      version: "v2.6.70",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「当班巡查」页顶部新增并列等宽双页签「当班巡查情况 | 施工 (X)」（复用 .comp-mode-switch，含 ARIA tablist/tabpanel 与键盘左右键切换，待整改时显示红点提示）",
        "「施工」tab 复用既有施工管理面板并补齐方向筛选（全部/往广州/往广西）与桩号/单位关键词搜索；班次卡「全部施工 X」改为直达「施工」tab",
        "双面板通过 hidden 显隐切换（不销毁 DOM），切前静默暂存「交接班备注」不弹 Toast，切回保留备注、展开节点与滚动位置并双向同步站间内嵌施工卡状态；补足底部避让留白"
      ]
    },
    {
      version: "v2.6.69",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "自定义数据库「巡查与专项」新增「收费站与调头位规则」（tollGateRules）：默认黄田站/云东海站仅掉头，仅唐家站启用「外广场+拒超」，支持后续新增跨高速调头位及同步合并（不计入 getSummaryStats）",
        "服务区卡片新增「掉头」开关（切换后立即翻转方向并重算下一站），移除「含 LNG加气站建设施工已围蔽」复选框（模板改动统一在自定义数据库维护）",
        "补齐展开卡片全部打卡按钮的时间校验：一键打卡、完成并收起、记结束时间均接入 validatePatrolCheckinGuard / validateEndTimeGuard（顺序、80 km/h 最小耗时、时间倒流拦截）"
      ]
    },
    {
      version: "v2.6.68",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "巡查路线升级为「动态下一站」模式（predictNextNode）：默认仅展示已打卡站与唯一预测的「下一站」卡片，不再提前堆砌掉头后可能作废的旧后续站点",
        "在任意收费站切换「掉头 / 协助拒超」后，立即翻转驶离方向并动态重算下一站（如大旺站掉头往广西 → 下一站立即变为龙甫服务区北区，而非唐家站）；「更多 ▾」内保留「显示全部预设站点」切换"
      ]
    },
    {
      version: "v2.6.67",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复「当班巡查」右下角悬浮「+」快报器未显示的问题（activeTab 键名修正为 shift-stats）"
      ]
    },
    {
      version: "v2.6.66",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "新增「80 km/h 站间防误点双重校验」（validatePatrolCheckinGuard）：顺序防跳站提醒 + 基于秒级 ISO 时间戳的物理最小耗时校验（45s/km，同址豁免 0s，无桩号异址 30s 冷却，时间倒流拦截）",
        "修复施工检查连点重复写入 3 条（增加 800ms 防抖与同施工 ID 原位更新）及大旺站误显「掉头→往广州」徽章，并增加底部防悬浮圆钮遮挡留白",
        "「当班巡查」右下角启用悬浮「+」监控发群快报器（复用既有 8 类模板与记账映射，替代原冗余「监控发群（记账）」大按钮）"
      ]
    },
    {
      version: "v2.6.65",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "规范车道枚举描述格式（formatLaneEnum）：完整写出每条车道名称并用「和」连接最后两条（如「第一车道和第二车道」「第三车道和紧急停车带」「第一车道、第二车道和第三车道」）"
      ]
    },
    {
      version: "v2.6.64",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复站间施工卡片「更多 ▾」显示「暂无安全员电话」的 Bug：补充扫描 unit/company/contractor 等字段中嵌写的「安全员:姓名:手机号」并支持一键 tel: 拨号",
        "点击施工卡片「检查」恢复调起原版「记录施工正常检查」弹窗（可设置开始时间与时长并无缝衔接「施工检查 · 发群信息」），「更多 ▾」同步补挂「施工检查 · 发群信息」快捷入口"
      ]
    },
    {
      version: "v2.6.63",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "升级站间施工检查卡片为两层操作逻辑：第一层显示「进场 / 不进场」（不进场直接归档）；进场后显示「布设中 / 检查 / 撤场中 / 已撤场」",
        "右侧固定「整改」与「更多 ▾」（支持一键 tel: 拨打现场安全员电话、插入巡查记录与重选进场状态），卡片完整显示桩号、施工单位、施工内容与时段"
      ]
    },
    {
      version: "v2.6.62",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "放大站间施工与闭环事件卡片样式（去除双层缩进细框，升级为与原施工模块一致的宽大圆角卡片、14.5px 标题及 36px 高触控按钮，优先展示真实施工内容标题与时段）"
      ]
    },
    {
      version: "v2.6.61",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "移除班组详情下方重复的「施工 (X) | 事件跟踪 (Y)」双 tab 模块，施工卡片统一直接展示在巡查路线站点之间",
        "巡查路线顶部「进行中」旁新增「闭环跟踪」开关按钮（本地记忆状态）：开启后将未闭环事件按桩号区间与行驶方向直接放在相邻两站之间，支持一键「查看/闭环」与「插入记录」"
      ]
    },
    {
      version: "v2.6.60",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修正「先往广州（云东海→黄田）」路线顺序：从四会中心站出发往南行先检查「龙甫服务区南区」，再到「大旺站」",
        "自定义数据库新增「每班路线跟进工作词库」（routeRoutineTasks），在巡查路线「在此后插一条」弹窗中可一键快捷插入每班必查工作",
        "站间施工升级为完整可操作卡片（含桩号徽章、时段、在施状态与「正常已查 / 问题整改 / 插入检查」按钮），直接上移渲染在相邻站点之间"
      ]
    },
    {
      version: "v2.6.59",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "精简「当班巡查」入口：移除顶部「巡查路线」按钮与底部「服务区南/北区/台账」栏（保留全部底层服务区历史数据与同步字段），在「详情」顶部新增路线选择器并与顶卡班次路线实时联动",
        "施工卡片按站间桩号区间与行驶方向精确落位至相邻两站之间（无桩号站点归入底部「待定位施工」）；修正「当班事件」计数口径与顶卡一致",
        "新增跳过智能重排：跳过站点自动移至下一掉头节点后并翻转方向标记「补查」（支持多站连续跳过逆序、返程同名防重、一键「放回原位」撤销）；修复掉头方向写反及未打卡文本框裸露 {占位符} 问题"
      ]
    },
    {
      version: "v2.6.58",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "路产赔（补）偿模块升级为 BigInt 精确十进制计算引擎（exactMul / exactAdd / formatExactDecimal）：消除 JS 浮点误差，全过程不进位、不截断为两位小数（支持最多 6 位有效小数）",
        "统一导出函数 formatCompensationItemExport()：强制输出项目单位与长/宽/高尺寸，多维之间统一使用标准乘号 ×（U+00D7），覆盖单条、整案汇总与损坏清单导出"
      ]
    },
    {
      version: "v2.6.57",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "巡查路线新增轻量「班组当前进度条」（squadLiveStatus 单条覆盖，零连续 GPS、不累积历史轨迹、不污染 getSummaryStats()）",
        "仅在主动点击打卡/记开始/完成并收起/结束本趟时更新最新节点位置与状态，超过 30 分钟弱化提示「上次更新于 X 分钟前」，并提供 buildLeaderLiveSnapshot() 白名单脱敏导出（不含个人设备经纬度）"
      ]
    },
    {
      version: "v2.6.56",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "统一重构「巡查路线打卡与记录」为单一数据源紧凑手风琴时间线：主页班组详情与弹窗共用同一 active 趟次，消除状态分叉与臃肿弹窗",
        "自动对齐当前班次路线（路线一先云东海后黄田 -> 先往广州；先黄田后云东海 -> 先往广西），去掉「示例①/②」前缀与「到达并隐藏」误导文案，改为「完成并收起」/「打卡」/「掉头→往广州(广西)」",
        "施工与事件不再全堆在 (1) 四会中心站下方：收拢至顶部「在施施工 (X) · 当班事件 (Y)」折叠条，往广西按桩号降序、往广州升序，标注管段外桩号并支持一键插入检查记录"
      ]
    },
    {
      version: "v2.6.55",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "隧道弱网/离线秒开优化（Local-First）：sw.js 改为 Cache-First + ignoreSearch:true 导航秒开（未缓存时 2s 超时兜底），安装改用 Promise.allSettled 容错防单文件失败回滚",
        "取消 SW controllerchange 自动强刷页面（改为底部轻量提示条「发现新版本，空闲时点此刷新」），避免打断正在填写的表单",
        "realtime-sync.js 全量 fetch 增加 5.5s AbortController 超时保护、指数退避冷却（10s–120s）与本地脏标记 luzheng_sync_dirty_local，断网/超时静默降级不丢数据，联网恢复自动补传"
      ]
    },
    {
      version: "v2.6.54",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "巡查路线打卡直接内嵌至「当班巡查 → 班组详情」区域内，方便边巡查边打卡复制",
        "每过一个节点（点击「到达并隐藏」）自动收起隐藏进顶部「已过节点 (N)」折叠条并自动复制记录文案，聚焦下一待过节点",
        "期间在施施工直接展开显示在相邻节点之间，支持一键复制施工检查文案"
      ]
    },
    {
      version: "v2.6.53",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "新增「巡查路线打卡与记录」（js/modules/patrol-route-ui.js）：数据独立存放在 customDb.patrolRouteTemplates / patrolRouteRuns 并支持墓碑增量合并，零污染业务统计与交班报告",
        "支持按需导入「先往广州 / 先往广西」示例路线框架、收费站 5 种句式切换、服务区 LNG 施工围蔽开关、三类专项检查点、任意位置插入「机动班组补记」与跨午夜路段施工/事件去重吸附",
        "支持按《广东省公路路政巡查记录表》内部口径一键导出单条/整趟/整班合并记录（连续全角序号、HH时mm分、保留抬头巡查线路、可选交班装备附表手动复制上一班）"
      ]
    },
    {
      version: "v2.6.52",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "恢复「事件跟踪」页面右下角悬浮新增「+」按钮（自动适配「道路事件 / 司机索赔」两个子页签）",
        "优化「事件跟踪」顶部深蓝操作条：移除冗余「+ 新增」，将文案精简为单行「复制汇总 | 粘贴导入 | 导出报修 | 热力图 | 路产汇总」并保证热力图入口始终可见"
      ]
    },
    {
      version: "v2.6.51",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复卫星热力图与离线线性热力条严重漏数根因：旧版 Number(null)===0 导致缺失 stakeM 的历史事件全部被误判为 K0+000 而被丢弃",
        "统一 resolveIssueStakeMeters() 支持回退解析 stake/pileNo 及区间桩号取中点（不篡改原记录）；拆清「无桩号」与「超锚点范围」计数并支持只读查看抽样明细",
        "卫星图默认按落图热点/锚点中位数居中缩放（修复固定停在首端黄田镇的问题），新增「锚点圆点预览」开关与单点核心高亮，锚点管理内补充只读覆盖范围与重复坐标对数"
      ]
    },
    {
      version: "v2.6.50",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "新增「司机涉赔跟进（防漏回访与跨班接力）」：数据独立存储于 customDb.driverClaims 并随云端墓碑增量合并，零污染 issues / getSummaryStats() / 实时看板 KPI",
        "「事件跟踪」顶部新增「道路事件 | 司机索赔 (X)」分段条（带逾期红点）；「当班巡查」仅在有逾期或 2 小时内到期索赔单时展示条件预警条",
        "支持跨午夜绝对时间戳倒计时、高投诉倾向置顶排序、快捷回访时间预设、材料布尔标签、脱敏手机号/车牌及一键「复制交班待回访」清单"
      ]
    },
    {
      version: "v2.6.49",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "服务区快捷打卡支持两步流程：首次点击记录「到达时间」（胶囊显示「检查中」），第二次点击弹出复制发群页面并记录结束时间",
        "胶囊下方实时展示当前状态时间/检查时间段（如「到达 11:09」或「11:09–11:25」），弹窗内同步显示检查时段与撤销/新一轮打卡入口"
      ]
    },
    {
      version: "v2.6.48",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "服务区检查发群模板统一迁入「自定义数据库 → 描述库」（一次性无损迁移旧 localStorage 模板，服务区「管理/新增模板」直接跳入描述库单源管理）",
        "描述库分类规范化：「结案说明」归属并更名为「事故处理 · 结束发群」；「施工复查」更名为「施工检查」；「病害处置」拆分为「病害处置 · 报修」与「病害处置 · 通知养护处置」（兼容历史 disease 枚举）"
      ]
    },
    {
      version: "v2.6.47",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "将「勘验笔录模板」从「中队与路段自定义设置」收起迁入「描述库」顶部折叠区（直接读写同一套 squadSettings 唯一数据源，零数据丢失，中队设置界面更紧凑）"
      ]
    },
    {
      version: "v2.6.46",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "优化施工现场问题整改联动口径：未开具整改/停工通知书的小问题现场整改，不再自动计入「纠正公路违法行为」+1 次（仅勾选开具整改通知书或选择停工整改时计入）"
      ]
    },
    {
      version: "v2.6.45",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "加固锚点 GPS 采集防重复与防漂移：getCurrentPosition 超时提升至 15s（保持 maximumAge: 0），表单新增 ±XX m 精度与秒级更新时间展示（精度 >50m 提示）及可选「实时刷新 GPS」开关（关弹窗自动 clearWatch）",
        "保存后立即清空旧经纬度防连点复用；新增 checkAnchorAnomalies() 检测疑似重复坐标（<15m 且桩号差 >=50m）与里程严重失真（如 200m 跳变 4.55km / 6.21km 仅 2.33km），弹窗确认核对后方可保存"
      ]
    },
    {
      version: "v2.6.44",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复「总体施工详情」弹窗内「未分类 · 点此归类」点击无反应 bug（根因：提交后未调用 rerenderActiveHost() 重绘弹窗容器），并统一文案为「专项 / 日养」",
        "「施工 → 更多 ▾」弹窗顶部新增施工方/联系人信息与一键拨号按钮（自动提取手机号/座机生成 tel: 拨打按钮）",
        "「当班巡查」内嵌施工卡片及「总体施工详情」卡片在施工内容标题前清晰标注「专项」/「日养」徽章"
      ]
    },
    {
      version: "v2.6.43",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「处理路面障碍物」与「检查桥涵」右侧按钮文案由「统计(N) / 统计」统一精简为「导入」（去除括号数字，避免挤压减号按钮）"
      ]
    },
    {
      version: "v2.6.42",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复「卫星热力图」及「路段特征库」弹窗内桩号输入框不失焦直接保存时跳过补 +000 / 左补零的问题（提交前强制执行 formatStakeInput(..., { mode: 'single', stage: 'blur' }) 并回写）",
        "road-features.js 中 bindStakeAutoFormat 由 blur 升级为可冒泡的 focusout，并加固 getDefaultKmDigits() 异常值兜底为 4"
      ]
    },
    {
      version: "v2.6.41",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "统一桩号自动格式化（road-features.js 新增 formatStakeInput 与 bindStakeAutoFormat）：键入纯数字自动补 K 与 +、失焦补零、退格防死循环、IME 组合安全、光标保持、支持全角/前缀/区间不交换与中文原样保留",
        "分级挂载至 road-features-ui.js、satellite-map-ui.js、patrol-service-areas.js（single + inputmode=numeric）及 patrol-checks.js（hybrid + inputmode=text）",
        "加固 issues.js 快照保护：改用规范化 stakeM 数值比对，避免 k2674+50 规整为 K2674+050 时误刷新历史 autoTagIds 快照"
      ]
    },
    {
      version: "v2.6.40",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「事件跟踪」顶部操作条新增「热力图」快捷入口胶囊，一键直达卫星热力图 / 离线线性桩号热力条"
      ]
    },
    {
      version: "v2.6.39",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「卫星热力图」解除宽屏 760px 窄栏限制（放宽至 max-width: min(1440px, 100%)），并新增 CSS 全视口「全屏展开 / 退出全屏」切换（适配 safe-area 与 ESC 仅退全屏，保留弹窗高层级不遮挡锚点拾取/确认框/事件登记）",
        "接入 DPR 高清自适应 ResizeObserver（降级 window.resize）：切换全屏、缩放窗口或横竖屏后自动按 devicePixelRatio 重置 <canvas> 并调用 map.checkResize() 实时重绘热力光斑",
        "离线线性桩号热力条同步支持放大全屏（增大公里柱高度与点击热区，横屏可一览更长里程）"
      ]
    },
    {
      version: "v2.6.38",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "完成第 5 步「PWA 实时 GPS 巡查监测、电子围栏、屏幕常亮与语音接近提醒」：geo-utils.js 新增 projectCoordToStake 反向投影（垂距 >200m 偏离主线判定）、detectTravelDirection 行驶方向识别（>=50m 且 >=15km/h）、evaluateApproachZones 区间感知电子围栏（支持环境权重置顶与未闭环事件汇总）",
        "satellite-map-ui.js 新增紧凑监测栏（开始/停止监测、方向/环境模式、内存「模拟测试」）、高对比接近提示卡（正常已观察写入独立本机留痕不污染统计 / 发现问题登记联动 issues 自动填桩号与打标）、Wake Lock 屏幕常亮、iOS 音频手势解锁及 GPS 错误码 1/2/3 与弱网/隧道降级提示",
        "核查确认百度 JSAPI 动态加载器已携带唯一 &callback= 与 9s 超时清理，index.html 与 sw.js 零百度脚本/缓存"
      ]
    },
    {
      version: "v2.6.37",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "新增纯前端地理工具与锚点插值引擎（js/modules/geo-utils.js）：WGS-84↔GCJ-02↔BD-09 往返转换、haversineMeters 测距、stakeAnchors 分段线性插值（超首尾返回 null 禁止外推）、sampleZoneCoords 弯道多锚点采样及 CSV/GeoJSON (RFC 7946 [lng,lat]) 导入导出",
        "新增「卫星热力图 + 离线线性桩号热力条」（js/modules/satellite-map-ui.js）：百度 AK 仅存本机 luzheng_bmap_ak_local 绝不入备份/Gist，首页零百度请求，按需动态注入 JSAPI + 自研 <canvas> 高斯热斑叠加层，弱网/无 AK 自动降级线性热力条",
        "custom-db.js 纳入 stakeAnchors（WGS-84、id+updatedAt+deleted 墓碑合并，不计入 getSummaryStats()）；支持地图点击拾取、单次 GPS 校准与 CSV/GeoJSON 导入导出"
      ]
    },
    {
      version: "v2.6.36",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "完成第 3 步「路段特征库 ↔ 事件跟踪（issues）」双向联动：新建事件自动匹配桩号+方向写入 stakeM / matchedZoneIds / autoTagIds，编辑旧事件仅修改非位置字段时严禁覆盖原历史快照（改桩号/方向或点「重新匹配」才刷新）",
        "事件弹窗新增默认折叠的「+ 补充路段标签 / 天气环境」（manualTagIds 不与 autoTagIds 重复，停用/已删标签安全降级不报错）",
        "事件跟踪列表卡片轻量展示彩色特征标签胶囊（单次渲染缓存 roadTagDefs）并支持特征标签交叉筛选；路段特征区间卡片展示「关联事件 X 条（未闭环 Y · 逾期 Z）」支持反查与一键打开事件编辑弹窗"
      ]
    },
    {
      version: "v2.6.35",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "新增「路段特征库」UI 管理界面（js/modules/road-features-ui.js），挂载于「设置」弹窗与自定义数据库同级，含「区间与观察点」与「标签字典」双子页签",
        "标签字典支持内置标签编辑（写 userModified: true）/停用/恢复默认（无删除按钮）与自定义标签增删改排（带区间引用计数确认提示与软墓碑删除）",
        "区间与观察点支持单点/区间切换、自动升序交换桩号、整数米排序、缓冲距离校验 (0–1000m)、停用标签兼容保留、重叠与越界非阻断提醒，零假数据与零百度地图 SDK 依赖"
      ]
    },
    {
      version: "v2.6.34",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复「三中队路政实时看板 V2.0」手机端横向溢出与左侧裁切 bug（根因：.rd-bento-grid 使用 1fr 而非 minmax(0, 1fr)，导致闭环 5 步条与监控宽表撑爆屏幕并使蓝色头图右侧留白）",
        "全面优化 <=767px 手机布局：头图标题/圆环紧凑缩放、5 指标卡 2×2+通栏、闭环进度 3 列折行去箭头、快捷操作 2 列+通栏导出按钮，表格独立横向滚动不撑破页面"
      ]
    },
    {
      version: "v2.6.33",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "预留「路段特征标签字典 (roadTagDefs) + 路段特征区间库 (roadFeatureZones) + 事件关联基座」（js/modules/road-features.js），内置 7 个确定性固定 ID 种子标签（急弯/长下坡/易积水/易团雾/桥隧衔接/高边坡/横向渗水），零地图 SDK 依赖",
        "抽离 parseStakeToMeters、parseStakeRangeToMeters、matchZonesByStake、buildZoneEventSummary 与 GeoJSON（Point/LineString）导出适配函数，兼容既有方向称谓映射与 id + updatedAt + deleted 墓碑增量合并，零业务统计污染",
        "storage.js normalizeIssues() 向后兼容可选字段 stakeM / matchedZoneIds / autoTagIds / manualTagIds / weatherContext"
      ]
    },
    {
      version: "v2.6.32",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "「三中队路政实时看板 V2.0」升级（无地图、纯真实数据）：新增顶部 5 核心指标卡（路段总数/待处理/超期/已办结/路段正常率，支持钻取与周期对比）、事件业务闭环进度条（发现→已派单→处理中→待复核→已办结）",
        "趋势分析新增待处理积压虚线；新增路段健康分布 Donut、右侧独立「最新预警」面板（高红/中橙/低黄、超期高亮）、养护任务完成率环形图、路段风险等级分布联动筛选、重点路段实时监控表格（替代地图，含搜索/筛选/钻取）及风险事件排行榜",
        "智能分析引擎升级为【高风险预警】/【超期督办】/【管理建议】结构化研判；新增顶部自动刷新间隔选择器与底部快捷操作栏（待处理/超期工单、新增养护任务、巡查记录、CSV 报表导出）"
      ]
    },
    {
      version: "v2.6.31",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "移除日期栏右上角重复的「全部施工N」胶囊按钮（保留班组卡下方「全部施工N」作为唯一入口，顶栏更简洁）",
        "班组卡下方「事件 X」胶囊点击改为直接跳转至底部导航「事件跟踪」Tab"
      ]
    },
    {
      version: "v2.6.30",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "「总体施工详情」全面对齐「当班巡查」视觉风格与组件层级：顶栏合并副标题摘要（省去多余矩形框），复用同款 max-width: 760px 居中容器与安全区固定底栏",
        "重构施工工具栏为克制 3 层：紧凑「+ 登记施工点 / 粘贴施工报备计划」+ 单行轻量「施工汇总 · 已查 X / 未进场 Y（月度 ›）」，状态栏复用同款暗底分段 bar（comp-mode-switch），排序与「仅看本中队 / 撤场计次」弱化为轻量小胶囊与绿点开关",
        "施工点位卡还原青蓝圆角桩号胶囊（route-stake-pill）+ 简洁标题，操作栏左侧主操作、右侧弱化次操作（复制 / 编辑 / 删除），底部「返回当班巡查」去霓虹阴影改为沉稳次级主按钮（保留唯一退出入口）"
      ]
    },
    {
      version: "v2.6.29",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「总体施工详情」全屏视图对齐主页面布局（内容区居中 max-width: 760px，左右留白均匀美观，保留顶栏与底栏固定及安全区适配）",
        "日期栏与班组卡施工胶囊文案统一更名为「全部施工N」（实时显示全量未撤场施工数）",
        "主导航及各模块界面文案「当班情况」统一更名为「当班巡查」（保留历史交班报告导入兼容正则）"
      ]
    },
    {
      version: "v2.6.28",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「总体施工详情」升级为全屏铺满视图（App.UI.openModal 新增 fullscreen 模式，自适应手机 100dvh 与顶部/底部安全区，顶栏与底部「返回当班巡查」固定，中间列表独立滚动）"
      ]
    },
    {
      version: "v2.6.27",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复服务区「台账 ›」按钮点击无响应 bug（根因：toDateTimeLocalStr / resolveLogFoundAtLocal / formatDisplayDateTime 误放在弹窗函数内部，导致 renderServiceAreaView() 抛出 ReferenceError），并修复弹窗内切换筛选胶囊时刷新背景页面的问题",
        "日期栏加回紧凑型「施工」胶囊按钮（位于星期与导入/通讯稿之间），与班组卡「施工 X」共用同一「总体施工详情」全量视图及未撤场计数源，适配 360px 窄屏自动收紧不截断",
        "重构服务区打卡行：移除左侧「服务区」文字标签，两个打卡按钮改为等宽自适应网格（去全角括号显示「龙甫 · 南区 / 北区」），修正色彩层级为「已查翡翠绿确认 > 待查克制低强调」，浅色/深色双主题清晰可辨"
      ]
    },
    {
      version: "v2.6.26",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复「总体施工详情」弹窗内「已撤场」等全部筛选/排序/折叠按钮失效 bug（根因：patrol-checks 按钮调用 App.renderCurrentTab() 只刷新背景页面，未重绘弹窗容器）",
        "弹窗精简与退出锁定：移除非施工的「服务区」整行（主页面服务区完全保留），禁止点空白遮罩/按 ESC 退出并隐藏右上角 ×，仅保留固定底部「返回当班巡查」主按钮（退出后精准恢复滚动位置）",
        "修复筛选/排序栏右侧「按桩号 ↑」截断问题：改为 flex-wrap 整齐换行，桌面端与 360px 窄屏均完整可见"
      ]
    },
    {
      version: "v2.6.25",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "「服务区问题整改登记」两个复选框（「开具服务区整改通知书」「同步转入事件跟踪」）默认改为不勾选，移除诱导文案",
        "服务区整改台账升级为「发现时间 + 闭环时间」双字段（datetime-local 手动可调、待整改置空禁用、切已整改自动填充、闭环早于发现行内红字拦截，兼容旧记录回退）",
        "彻底修复弹窗内「删除服务区巡查记录」看似无效的 bug（根因：删除后只刷新背景主页面未重绘弹窗列表）；补齐自定义二次确认、String ID 安全比对、删除墓碑防复活、实时重绘与关联通知书/事件扣减重算"
      ]
    },
    {
      version: "v2.6.24",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "修复班组卡与服务区条之间的重复平行分割线：移除 .shift-route-expanded-body 冗余 border-top 并追加 :empty { display: none; }",
        "「施工 X」胶囊改为直开「总体施工详情」全量弹窗（直接复用 patrol-checks 完整视图，彻底解耦 SHOW_CONSTRUCTION_CHECK_TAB = false），胶囊角标对齐全量未撤场施工数，顶部明示「当班沿路命中 / 其他时段路线 / 已撤场」分布；「事件 X」胶囊与下方沿路列表保持不变"
      ]
    },
    {
      version: "v2.6.23",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "顶部「施工检查」独立 Tab 改为可恢复式隐藏（SHOW_CONSTRUCTION_CHECK_TAB = false），旧状态自动安全回退至主视图「当班巡查」，不删除任何施工数据与业务代码",
        "原「当班台账」更名为「当班巡查」，仅剩单个主视图时自动收起孤立的双列 Tab 外壳，直达日期栏节省首屏高度",
        "班组行下方「施工 X / 事件 X」升级为可点击快捷跳转胶囊，联动切换内嵌「施工 (X) | 事件跟踪 (X)」视图、同步高亮并平滑滚动定位"
      ]
    },
    {
      version: "v2.6.22",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "「方向称谓统一映射」改为语义化 <details> 默认折叠，单行摘要实时显示升/降序方向与别名总数",
        "将「勘验笔录模板」统一收口至「中队作业资源管理」（唯一数据源，零数据丢失、无重复独立入口）",
        "升级自定义数据库「描述库（事件处理与群发描述模板）」：内置增补病害处置 / 施工复查 / 结案说明共 9 套固定 ID 模板，并在中队资源管理中新增直达按钮（完全隔离业务统计与实时看板 KPI）"
      ]
    },
    {
      version: "v2.6.21",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "彻底修复「施工检查 · 发群信息」封闭第三车道却把「紧急停车带」误算为可通行车道的 bug：抽象统一纯函数 resolveLaneClosureState()（最外侧行车道封闭默认联动封闭紧急停车带、紧急停车带严禁混入普通可通行车道、全幅封闭提示暂无法通行）",
        "发群信息弹窗新增多选车道胶囊（动态适配 2/3/4 车道 + 紧急停车带）与「借用应急车道」开关；手改预览文案后自动保护防覆盖并提供「按上方条件重新生成」按钮"
      ]
    },
    {
      version: "v2.6.20",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "性能优化：「施工布设图」改用独立持久缓存（luzheng-layout-images-v1 + Cache-First），发版升级不重复下载，全部布设图 <img> 开启 loading=lazy 与 decoding=async",
        "渲染与滚动减负：为事件/施工/历史归档/布设图长列表启用 content-visibility: auto 与 contain-intrinsic-size；移除驾驶舱卡片层冗余 backdrop-filter: blur(12px)，降低低配安卓值班机 GPU 合成开销"
      ]
    },
    {
      version: "v2.6.19",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "新增「施工日常/专项分类 + 按中队可配置施工统计口径」（App.ConstructionStatRules）：支持在「中队与路段自定义设置」独立配置计入类别、触发时机、去重模式与未分类旧记录兜底（三中队默认「仅专项 + 仅撤场 + 单班去重」，一/二中队默认兼容历史全计）",
        "施工点位卡片新增一键「日常 / 专项 / 未分类」切换胶囊与「已计入统计 / 仅记录」徽章；动作日志全量留痕，支持修改分类、切换规则与撤销撤场时纯函数无漂移派生重算",
        "归档快照保存 statRuleSummary 口径说明并在实时看板「施工风险占比」卡片下方透出，防止跨中队误读等量对比"
      ]
    },
    {
      version: "v2.6.18",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "精简「交接班备注 / 归档交班」区域：移除「一键填入未撤场施工」按钮以及「附带未闭环事件清单 / 在施待查施工点」两个勾选项及报告拼接逻辑，收紧间距",
        "「填交班 km」支持实时计算并醒目展示「巡查 XX km」（防浮点误差、0 km 正常、小于接班提示异常不显负数、超 500 km 轻提示）",
        "交接班报告与历史归档快照统一新增「检查服务区：X 次」（复用 getAutoServiceAreaChecks / stats23.检查服务区 单一口径）"
      ]
    },
    {
      version: "v2.6.17",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "将「监控群发报 & 突发快报」所有话术模板（含 6 套固定 ID 内置默认话术与自定义模板）统一收口至「自定义数据库」独立集合 reportTemplates（完全隔离业务统计与实时看板 KPI）",
        "支持一次性无损迁移旧键 luzheng_monitor_templates_v1（保留旧键作只读备份）、幂等初始化内置模板（不覆盖 userModified 修改）、云同步 id + updatedAt + deleted 墓碑合并",
        "自定义数据库新增「发报话术」页签：内置模板支持编辑/排序/停用/恢复默认（无删除按钮），自定义模板支持完整增删改排，并附变量占位符点选插入与安全纯字符串渲染"
      ]
    },
    {
      version: "v2.6.16",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "精简并重排「设置」弹窗：移除「多中队数据合并看板（大队汇总）」旧入口按钮与「本机数据概览」折叠卡（不触碰任何业务数据与新版实时看板）",
        "将「页面显示比例」压缩为紧凑三段式（去掉冗长说明，5 档预设 85%/90%/100%/110%/120% 单行均分防折行）",
        "将「↻ 检查更新并刷新缓存」上移至设置弹窗最顶部；将「版本与更新记录」卡片移至最底部并在展开时自动 scrollIntoView 滚动可见"
      ]
    },
    {
      version: "v2.6.15",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "彻底移除只读实时看板底部的「一键复制催办单」悬浮栏与相关文案（单中队主工作台复制功能完整保留），将调度建议改为纯查看型表述并收紧底部留白",
        "兼容旧版缓存：桩号热点密度矩阵无 stakeSamples 时自动从 allIssues/activeSites/topHotspot 回填；三班里程无 shiftCounts 时显示明确提示，不再误显「早 0 / 中 0 / 晚 0 班」"
      ]
    },
    {
      version: "v2.6.14",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "升级「三中队数据看板」为高密度精密遥测 Bento 驾驶舱（>=1024px 12 栅格宽屏多列布局 + 手机端单列流畅滑动，深岩蓝玻璃质感暗底兼容浅色模式，零第三方图表库）",
        "新增纯内联 SVG 精密图表：右上角 48 刻度三环同心仪表盘（闭环率/分派率/按期率）、事件趋势双折线发光面积图（7/14/30日 + 十字准星 Tooltip）、运行态势六维雷达图、三班累计/近7日柱线复合图（明确标出累计班次数口径）、辖区桩号热点密度矩阵条",
        "动效与降噪优化：60ms 错峰入场、750ms rAF 数字滚升、SVG 线条绘出、2.8s 呼吸圆点、10s Hero 微光线扫过（全面遵守 prefers-reduced-motion）；报错横幅收敛为可点击展开的紧凑「离线缓存」微胶囊"
      ]
    },
    {
      version: "v2.6.13",
      date: "2026-12-30",
      type: "minor",
      major: false,
      items: [
        "全面移除业务图片上传、压缩、Base64 存储、缩略图与预览弹窗功能，应用回归纯文本轻量化（保留 PWA 图标、内联 SVG 图标与看板纯 SVG/CSS 图表）",
        "云同步上传与导出 JSON 备份自动递归剔除残留图片大字段（images/photos/photoData/imgBase64/imageUrls/imageIds 等及 data:image/ 字符串），杜绝撑爆 Gist 导致截断",
        "在「设置 / 备份」中新增一次性「清理残留图片缓存」按钮（二次确认，仅清理历史图片字段与 IndexedDB 图片库，绝不影响文字记录）"
      ]
    },
    {
      version: "v2.6.12",
      date: "2026-12-30",
      type: "patch",
      major: false,
      items: [
        "精简「中队实时看板（只读试点版）」：移除下方未闭环具体事件明细列表，替换为纯基于同步缓存研判的「智能分析引擎」卡片（综合健康度评分 + 交叉研判发现 + 智能调度建议），底部「一键复制催办单」保持正常使用"
      ]
    },
    {
      version: "v2.6.11",
      date: "2026-12-29",
      type: "minor",
      major: false,
      items: [
        "重构升级「中队实时看板（只读试点版）」为渐变蓝政企数据化占比驾驶舱（纯内联 SVG + CSS，零第三方图表库，蓝白/深色双主题适配）",
        "新增顶部弧线渐变 Hero（闭环率 SVG 进度环 + 刷新/设置/关闭按钮）、跨缝悬浮 3 列汇总卡、责任部门占比 SVG 圆环与进度条（支持全部/未闭环切换）、滞留账龄 100% 堆叠条、施工风险互斥占比、三班巡查里程竖柱图、服务区/高发桩号状态条与底部悬浮一键复制脱敏催办单",
        "严格遵循真实缓存口径（绝无演示假数据），完善全空 / 单条 / 多条三种状态的百分比与 SVG 安全降级，避免 NaN% / Infinity%"
      ]
    },
    {
      version: "v2.6.10",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "修复归档前自检误报「本班未核查施工点」的问题：与「施工检查 · 在施/待查」严格对齐口径，排除不占道/移动作业、非本中队辖区桩号与未进场/计划中的施工点"
      ]
    },
    {
      version: "v2.6.9",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "彻底修复实时云同步下「删除当班归档 / 施工点 / 服务区检查 / 赔补偿记录后又重新出现」的 bug：此前仅事件跟踪接入了删除墓碑，现已在 5 处高频删除入口统一补齐 App.Sync.recordTombstone(id)"
      ]
    },
    {
      version: "v2.6.8",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "修复交班归档后偶发「重新跳回未归档执勤页面」的严重 bug：根因是归档清空本机草稿后，云同步拉取将远端旧 liveShiftDraft 当作新草稿写回并覆盖 dutyStatus",
        "归档时立即同步写入 luzheng_shift_draft_cleared_at_v1 墓碑时间戳并上报 idle 空草稿态，云同步合并严格校验 remTs > max(localDraftTs, clearedAt)，杜绝旧班次复活"
      ]
    },
    {
      version: "v2.6.7",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "大幅优化首屏加载速度：Service Worker 由「网络优先」升级为「缓存秒开 + 后台静默更新（Stale-While-Revalidate）」，二次打开无需等待 60+ 文件网络往返",
        "延后 1.5 秒启动云端同步与只读看板后台轮询，避免与首屏渲染抢占带宽"
      ]
    },
    {
      version: "v2.6.6",
      date: "2026-12-29",
      type: "minor",
      major: false,
      items: [
        "新增「中队实时看板（只读试点版）」模块：默认仅启用三中队试点，底层按 squadSources 多中队扩展架构实现，支持 GitHub Gist（自动兼容 truncated/raw_url）、Raw URL 与通用只读 REST 免 Token 拉取",
        "严格隔离：拉取缓存独立存入 dashboardOverviewCache（不覆盖本机业务数据、不触发上传队列、不提供写 Token 输入框），支持 Promise.allSettled 并发、7 秒超时、弱网沿用上次缓存与切回前台低频刷新",
        "自适应单队/多队界面：单队直显「三中队实时看板」（4 张 KPI、部门催办/在施施工双 Tab、一键复制脱敏催办单）；多队自动显示汇总条、中队筛选胶囊与纯 CSS 横向对比条形图",
        "在同步中心与设置面板新增「实时看板」入口及「启动时默认打开实时看板」开关"
      ]
    },
    {
      version: "v2.6.5",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "新增服务区检查发群模板库（内置「怀城服务区北区（现场整改）」与「龙甫服务区北区（正常）」两套模板），支持打卡弹窗一键套用、自动按服务区名匹配与自定义增删",
        "优化「涉路施工汇总」与「施工检查日报/月报」复制输出模板：补齐日期与班次标题、筛选范围说明，改为分方向编号排版并精简冗长施工单位/安全员信息"
      ]
    },
    {
      version: "v2.6.4",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "修复「实时数据同步中心」GitHub Gist 模式留空 Token 时报错问题，正式放通「主控端带 Token 读写 / 查看端无 Token 只读」流程",
        "拆分为 canPull / canWrite / isReadOnly 三级校验：仅填 Gist ID 留空 Token 可保存为只读模式并支持无认证 GET 拉取（自动处理 truncated 文件读取 raw_url），写入/建库/1.8s 自动上云与离线重传队列均严格拦截并明确提示",
        "只读模式防限流与防误操作：自动将低于 120 秒的轮询频率降级为「仅切回前台拉取」，新增 120 秒选项，顶栏与弹窗明确显示「只读模式」"
      ]
    },
    {
      version: "v2.6.3",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "精简交接班报告模板为「X班数据：\\nYYYY-MM-DD  车牌，公里数XX；\\n· 各项非零数据」，默认不再输出正常服务区巡查行与待维修车辆冗余行（有服务区问题仍保留输出）；同步升级粘贴导入识别规则兼容新旧格式"
      ]
    },
    {
      version: "v2.6.2",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "修复执勤态底部「未填交班公里数」输入框在填入任意数字、误填小于接班值或触发刷新后消失的问题：现始终常驻底部归档按钮上方（未填显示「未填交班公里数」，已填显示「交班公里数」），拦截失败时自动红框聚焦方便立即修正"
      ]
    },
    {
      version: "v2.6.1",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "取消交班归档时「服务区未打卡」软拦截提醒：服务区默认按正常检查处理，如有问题直接点击服务区胶囊进去新增整改即可"
      ]
    },
    {
      version: "v2.6.0",
      date: "2026-12-29",
      type: "minor",
      major: false,
      items: [
        "新增「自定义数据库与全局标签中心」（设置页直达 + 各模块管理标签打通）：集中管理 19 类核心业务动态标签（事件类型、描述快捷词、责任部门、来源、清障物品、车型、故障原因、协同单位、重点桩号风险、隧道检查项、桥下隐患、建控区、赔补、文件/通讯录/通讯稿分类）并支持自建速查资料表、置顶重命名与 JSON 导入导出",
        "打通全站同效按钮（统一动作总线 App.ActionBus）：施工/服务区/事件/桥下/建控区发群统一写入「最近发群历史」；隧道/桥下/服务区/建控区转事件自动补齐班组、责任部门与 3 天修复时限；修复新版「当班数据」交接班粘贴识别与跨 Tab「去算赔补偿」跳转，并实现全站各粘贴入口智能互跳分流",
        "升级 AI 多源智能数据分析引擎：新增「近 30 天全量研判」模式，空间热点聚类全面融合清障明细、桥涵异常、隧道与桥下隐患并自动标注最近枢纽地标；新增运行健康度评分、施工点周边 1.5km 次生风险与重复病害交叉挖掘、部门催办矩阵及一键复制《靶向巡查指令卡》",
        "新增「实时数据同步中心」（App.Sync）：支持同机多窗口 BroadcastChannel 毫秒级同步、跨设备免建服云同步（GitHub 私有 Gist 一键建库 / 通用 REST KV 接口，记录级增量无损合并 + 删除墓碑防复活 + 1.8s 防抖推送 + 离线待同步队列 + 顶栏状态胶囊），以及免配置微信群一键分享 24h 增量包 / 同步码"
      ]
    },
    {
      version: "v2.5.29",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "优化界面可读性与车载单手触控：放大紧凑计步器按钮（30→36px）、数字框与补填交班公里数输入框（统一 16px 防 iOS 聚焦放大），待接班班组胶囊与路线卡片操作按钮提升至 ≥38–44px，关键数值统一等宽对齐（tabular-nums）",
        "提升横向滑选与列表可读性：为所有横向胶囊滚动栏增加右侧渐隐提示与流畅滑动；巡查路线卡片标题支持最多 2 行完整展示不再单行截断，监控群发报正文预览提升至 16px；「此刻」/数量快捷键对齐 44px 并为车牌与数字项启用大写/数字键盘",
        "修复浅色与深色双主题残留对比度问题：抽离「上次交班公里数提示」「未备份提醒」「交班硬拦截错误条」「服务区单行打卡条」「桩号地标提示」为自适应双主题样式"
      ]
    },
    {
      version: "v2.5.28",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "全面升级待接班页「上一班交接摘要卡」：补齐 4 格核心数据（检查施工/障碍物/服务区/赔补或事故）、其他非零业务标签、接班→交班公里数与归档时间，并新增「查看全文 ›」弹窗查看与复制完整交班报告",
        "修复浅色（蓝白）主题下「上一班交接卡」与「未备份提醒黄条」文字对比度过低问题，抽离为双主题自适应样式"
      ]
    },
    {
      version: "v2.5.27",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "将「服务区打卡」收敛为紧凑单行胶囊条，直接置入「当班情况」（施工/事件切换条上方）与「施工检查」页顶部，支持一键正常打卡、打卡发群、问题整改与打开台账弹窗",
        "移除多余的独立「服务区」子 Tab，原「施工/服务区」子 Tab 正式重命名为「施工检查」；点击「检查服务区（自动）」统计卡直达服务区巡查与整改台账弹窗"
      ]
    },
    {
      version: "v2.5.26",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "进一步细化发群信息：监控群快发新增一键「此刻」时间、检查桥涵结论胶囊、记忆上次粤运拯救车牌及「最近发群历史」（支持重发复制与故障车/事故初报一键转终报）",
        "服务区检查卡片新增「打卡发群」按钮（自动记录巡查正常并复制标准服务区巡查群消息）",
        "施工检查「发群信息」弹窗关闭误点空白处自动退出（closeOnBackdrop: false）"
      ]
    },
    {
      version: "v2.5.25",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "【防漏填硬校验与公里数顺延】开班配置选中巡查车辆时自动从最近归档带出上次交班公里数并提示「上次交班：XXXX km」（支持手动修改）",
        "「开始巡查」新增开班必填硬拦截（班组/班次/车辆/路线/正整数接班公里数），缺失时高亮字段并提示",
        "「归档本班并复制交班报告」新增硬拦截（未填交班公里数或小于接班公里数禁止归档）与 4 项软拦截弹窗（未打卡服务区/未核查施工点/缺项新增事件/异常里程），选填跳过原因后自动在交接班报告末尾追加【待核查/异常备注】"
      ]
    },
    {
      version: "v2.5.24",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "【值班手机试运行全套升级】补全全量 JSON 备份与恢复（新增障碍物明细、桥涵明细与监控群自定义话术模板 dutyExtras，支持增量合并与覆盖恢复）",
        "待接班页新增「上一班交接摘要卡」（展示交班班组、车辆/交班公里数、备注、未修故障与待跟进施工/事件），值班手机模式下归档后自动清空预选班组防混班并记录交接时间",
        "新增交班前「4 项自检清单」弹窗（公里数完整性、与上班衔接断档检查、闭环报修填表提醒、未修车辆故障），并新增超 3 天/10 班未备份提醒黄条",
        "值班手机模式下删除历史归档记录需密码/二次确认防误删；「工作亮点分析」新增第 6 板块「试运行交接班质量」（归档率、漏归档班次、里程断档预警及各班组使用统计）"
      ]
    },
    {
      version: "v2.5.23",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "全面升级「监控群快发」录入逻辑：按类型动态切换输入项（清障/桥涵显示对应物品胶囊，故障车与事故分离「涉事车牌 + 车型」并补充故障原因、司乘人数/状态及处置情况）",
        "新增「协同/联动单位」多选胶囊（粤运拯救/高速交警/养护单位/120/消防），勾选粤运拯救自动展开本中队拯救车牌快选（三中队优先）",
        "新增「自定义话术模板」管理（支持 {时间}{方向}{桩号}{车道}{车牌}{车型}{原因}{人员}{联动}{拯救车牌}{处置} 等占位符，独立持久化至 luzheng_monitor_templates_v1）"
      ]
    },
    {
      version: "v2.5.22",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "修复事件跟踪照片大图预览无法触控/关闭/切换的 Bug（补齐 .lightbox-backdrop pointer-events: auto 并新增左右滑动切图，删除确认框置顶至 z-index 1300）",
        "修复「监控群发报 & 突发快报」弹窗误点空白处自动退出的问题（新增 closeOnBackdrop: false 配置），并优化顶部三栏切换标签单行等宽排布"
      ]
    },
    {
      version: "v2.5.21",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "精简「监控群快发」面板：移除冗余的「回复监控派单」输入区，直接聚焦主动发监控群（清障/故障车/事故初终报/行人/违停/桥涵）",
        "将「监控发群（记账）」独立为「当班数据统计」顶部的并排快捷按钮（与「粘贴统计（清洗）」并列），事故卡右侧恢复「快报 ›」专用于正式事故快报"
      ]
    },
    {
      version: "v2.5.20",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "新增「监控群快发/回复」高频面板（并入事故卡右侧「发群/快报 ›」抽屉）：支持粘贴监控派单自动提取并一键复制核查回复+入账，以及日常巡查（清障/故障车/劝离行人/劝离违停/检查桥涵）胶囊点选生成话术并同步计入当班统计",
        "新增桩号「纯数字极速补全」（如输 688 / 26688 / 7005 自动补全为 K2668+800 / K2700+500），免切换英文大写 K 与 + 号",
        "升级「粘贴统计」支持微信监控群多选聊天记录整段清洗（自动剔除姓名时间头、[图片]、监控派单原话与空跑回复，支持施工检查话术识别与同班防重跳过）"
      ]
    },
    {
      version: "v2.5.19",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "「当班数据统计」顶栏新增统一「粘贴统计」按钮，一次粘贴多行巡查话语自动分流识别：障碍物清理、检查桥涵、桥下杂物、劝离行人、违停劝离、故障车、恢复栏杆、分流",
        "新增「桥涵统计」独立标签页与明细台账（luzheng_bridge_logs_v1），障碍物与桥涵行均保留 -/+ 手动计次并简化右侧为「统计(N)」直达入口"
      ]
    },
    {
      version: "v2.5.18",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "「整改通知书」改为直接分列「施工 / 停工 / 服务区 / 拯救」四项，不再汇总相加；手动微调补充「拯救整改通知」",
        "「处理路面障碍物」新增「粘贴/统计」入口：支持粘贴清障话语（自动识别方向/桩号/位置/障碍物类型/数量）或手动记明细，并按 2km 路段区间与障碍物类型生成 Top 5 统计图；原有 -/+ 手动计次保留不变"
      ]
    },
    {
      version: "v2.5.17",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "「添加机动班 → 直接输入车辆公里数」新增车辆下拉选择（自动读取已维护车辆并标注[存在问题]），同时保留「手动输入其他车牌…」入口"
      ]
    },
    {
      version: "v2.5.16",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "当班巡查路线卡片全面升级（6 项体验优化）：去掉双层套娃边框、将「撤场/转场」收进「更多 ▾」防车载误触、单行排开「桩号+标题+状态」、清洗时段脏格式并简写今日/去掉重复「长期」、强化本班已查绿色状态与「未到点」提示、精简分段标题"
      ]
    },
    {
      version: "v2.5.15",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "「+ 机动」按钮常驻提至「当班里程数」顶栏（收起/展开均可点），点击弹出双模式窗口：支持「粘贴信息识别」或「直接输入车辆公里数」，并移除展开态内重复的粘贴按钮"
      ]
    },
    {
      version: "v2.5.14",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "「快报」移至「当班数据统计 → 事故（宗）」卡片右侧（点击直达快报弹窗），顶栏日期行仅留「导入 / 通讯稿」更清爽对称",
        "上方蓝色班次卡片移除重复的车牌与接班公里数（统一在下方「当班里程数」展示）",
        "「当班里程数」展开态紧凑化：机动人次/趟次改 2 列并排，巡查车辆仅留「接班公里数」（交班公里数统一在页面底部填写）"
      ]
    },
    {
      version: "v2.5.13",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "精简当班路线卡片：移除冗余路段区间胶囊（如「肇庆佛山分界点 ↔ 唐家互通」），保留桩号、状态、内容与时段等关键信息",
        "收紧「施工 / 事件跟踪」切换条与上方蓝色班次卡片间距，进一步提升首屏利用率"
      ]
    },
    {
      version: "v2.5.12",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "统一蓝色班次卡片内「施工 / 事件 / 修改 / 桩号 / 详情」全部胶囊高度与字号样式（30px 等高圆角居中对齐）",
        "优化点开「修改」态时的巡查车辆与接班公里数表单：改为全宽等高单列舒展排布（42px 高），收起态保持紧凑省空间"
      ]
    },
    {
      version: "v2.5.11",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "顶栏「一键快报 / 粘贴速录/导入 / 通讯稿灵感」精简为「快报 / 导入 / 通讯稿」，右对齐与日期星期同行左右对称，再省一整行高度",
        "点开「修改」后展示班组选择行（默认锁定，二次确认解锁修改，改完自动重锁）"
      ]
    },
    {
      version: "v2.5.10",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "当班卡片「桩号(N)」弹窗改为纯净只读点位列表（禁止横向溢出滑动），导入与增删改功能统一保留在「设置 → 中队与路段设置 → 重点管控桩号段」内"
      ]
    },
    {
      version: "v2.5.9",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "紧急修复 v2.5.7/v2.5.8 在执勤态触发「Cannot access 'isShiftLocked' before initialization」的渲染报错"
      ]
    },
    {
      version: "v2.5.8",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "执勤锁定态移除「路线设置」和「复制本趟重点」按钮，并将「桩号(N)」移至蓝色班次卡片「修改」右侧空白处，再省一整行高度"
      ]
    },
    {
      version: "v2.5.7",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "执勤锁定态隐藏重复的「当前班组 / 记录人」行（班组信息已集中显示在下方蓝色班次卡片中，点「修改」即可调整），再省出一整行空间"
      ]
    },
    {
      version: "v2.5.6",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "全站移除右下角悬浮「+」按钮，彻底避免遮挡页面内容",
        "「事件跟踪」顶部操作栏新增常驻「+ 新增」按钮，与联系人/固定工作/文件通知保持统一"
      ]
    },
    {
      version: "v2.5.5",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "班次顺序调整为按自然日先后排列：晚班（00:00–08:00）→ 早班（08:00–16:00）→ 中班（16:00–24:00）",
        "隐藏「当班情况」页面右下角悬浮「+」按钮，避免遮挡按钮与统计项"
      ]
    },
    {
      version: "v2.5.4",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "待接班首页视觉焕新（浅/深双主题玻璃拟态）：班组改为对称 2×2 网格，班次改为单行 3 列等宽卡片，「开始接班」升级为高质感渐变胶囊按钮并彻底消除底部链接被底栏遮挡问题"
      ]
    },
    {
      version: "v2.5.3",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "「历史班次台账」支持点击任意班次卡片弹出本班完整详情（报告预览 + 全部非零统计双列网格 + 一键复制报告）",
        "交接班报告排版优化：「当班数据」单独占第一行，第二行展示日期/班次/巡查车/公里数，下方各项统一圆点对齐"
      ]
    },
    {
      version: "v2.5.2",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "交接班复制格式首行改为单行紧凑格式：「当班数据 2026-12-28 中班 粤HCF410，公里数650」，去掉冗余分隔标题，直接紧跟各项非零数据与非空备注"
      ]
    },
    {
      version: "v2.5.1",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "交接班复制格式调整：恢复显示巡查车辆与公里数（不含机动班）；占道施工移交改为仅在手动勾选「附带在施/未撤场施工」时输出"
      ]
    },
    {
      version: "v2.5.0",
      date: "2026-12-29",
      type: "minor",
      major: false,
      items: [
        "新增报修「附表排查清单 / 批量销号」模块（issues-checklist-modal.js）：支持在汇总报修单下批量粘贴导入桩号明细、双侧自动计 2 块、逐项勾选已修复并统计进度/剩余件数、搜索筛选、一键复制催修进度、全部修完一键闭环"
      ]
    },
    {
      version: "v2.4.23",
      date: "2026-12-29",
      type: "patch",
      major: false,
      items: [
        "精简「交接班报告」复制格式：移除巡查车辆、公里数与机动班明细行，仅保留日期/班次、非零统计、移交事项及非空交接班备注"
      ]
    },
    {
      version: "v2.4.22",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "修复「施工计划录入（原审核助手）」construction-audit.js 解析器同样未合并无引号单元格换行（如 “2026/12/28-\\n2026/12/29”、“张博\\n13756424302”）导致该条施工识别错位失败的问题",
        "「施工计划录入」支持逐条录入时自动与系统内已登记占道施工校验同方向间距与重叠冲突（常规 ≥5km，抢修 ≥3km）"
      ]
    },
    {
      version: "v2.4.21",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "修复 WPS/微信粘贴含单元格内无引号换行的施工计划行（如 “2026/12/28-\\n2026/12/29”、“张博\\n13756424302”）导致的列错位识别失败问题",
        "单条新增/编辑占道施工后自动校验同方向施工间距与重叠冲突（常规 ≥5km，抢修 ≥3km），有冲突立即弹窗提示"
      ]
    },
    {
      version: "v2.4.20",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "「当班里程数」新增「粘贴机动班信息」智能识别录入：粘贴机动班汇报文本后自动添加车牌、巡查里程、人次、趟次(+1)并联动识别故障车/障碍物/劝离行人等处置统计"
      ]
    },
    {
      version: "v2.4.19",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "「一键填入未撤场施工」文案统一使用上游过渡区第一个锥头桩号（与发群信息规则一致：广州方向取最小、广西方向取最大）"
      ]
    },
    {
      version: "v2.4.18",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "报修事件「一键闭环」后弹窗提醒前往在线表格填写相关资料，并提供「复制表行」快捷按钮",
        "「当班情况」交班归档按钮上方新增提示条：若今日有已闭环报修，自动提醒填写在线表格"
      ]
    },
    {
      version: "v2.4.17",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "精简「当班里程数」顶栏：移除「车辆设置」按钮，「记录车辆问题」改为「报修」，「+ 新增机动班车辆」改为「+ 机动」，全部单行整齐排布不再竖排挤压",
        "班次卡片的「详情 ▾ / 收起 ▴」移至右侧按钮行最右空白处，省出一行高度"
      ]
    },
    {
      version: "v2.4.16",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "优化当班巡查路线分段空间利用率：精简分段标题（去掉冗余长桩号），0 处分段自动压缩为单行紧凑条且去掉空占位文案",
        "中班「施工计划录入」按钮并入当班班次卡片右侧空白处（与「修改」同行），不再单独占一行"
      ]
    },
    {
      version: "v2.4.15",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "执勤锁定态展开路线详情时隐藏「路线一 / 路线二」大号切换卡片，直接展示重点桩号/路线设置/施工与事件列表，节省手机首屏空间"
      ]
    },
    {
      version: "v2.4.14",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "移除低频「发现/纠正违法行为」固定卡片（改以「发出法律文书」卡片占位，违法案件保持在低频折叠项中）",
        "中班重点提示卡片精简为单个「施工计划录入」按钮（原施工审核助手）",
        "「当班里程数」顶栏按钮改为单行不换行布局，移除「下班前45分钟自动展开」提示与逻辑",
        "未填写交班公里数时，点击「归档本班并复制交班报告」新增双重确认提醒防误归档"
      ]
    },
    {
      version: "v2.4.13",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "重构「当班数据统计」固定卡片：新增「检查施工点 / 纠正违规」与「发现 / 纠正违法行为」固定卡片；施工整改/停工整改/服务区整改合并为「整改通知书汇总」一类",
        "「手动微调」模块提前至固定卡片正下方（位于路面障碍物/桥涵之前），并补充发现/纠正违法行为微调项"
      ]
    },
    {
      version: "v2.4.12",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "修复顶部「施工/服务区 (N)」Tab 角标仍计入不占道施工的问题（改用 isNonLaneWork 统一过滤，仅统计占道施工）",
        "施工检查发群信息桩号自动取「上游过渡区第一个锥头」桩号（广州方向取最小桩号、广西方向取最大桩号），并新增「第四车道 / 四车道」识别"
      ]
    },
    {
      version: "v2.4.11",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "机动班统计升级为「人次 + 趟次」双计数器，并实时叠加巡查班默认值（早班 4 人/2 趟，中/晚班 2 人/1 趟）展示本班总人次/总趟次，同步更新交接文案与历史归档汇总"
      ]
    },
    {
      version: "v2.4.10",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "当班巡查路线自动过滤「明日/未来日期计划施工」与「已标不进场」施工（仅保留今日及已手动确认进场的占道施工）"
      ]
    },
    {
      version: "v2.4.9",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "排除不占道/移动作业施工计入施工日汇总、月汇总及当班检查统计次数（仅统计占道施工）"
      ]
    },
    {
      version: "v2.4.8",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "施工整改/停工整改弹窗新增「开具施工整改 / 停工整改通知书（计入发出法律文书 +1 份）」勾选项（停工整改默认勾选），并统一将停工整改与施工整改均计入当班「检查施工点 / 纠正违规」次数",
        "shift-stats.js 新增 adjustLegalDocsManual()，同步更新当班草稿与归档台账的法律文书份数"
      ]
    },
    {
      version: "v2.4.7",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "精简当班卡片固定日提醒胶囊：点开路线详情后自动隐藏，并移除重复的「固定日设置」按钮（统一在中队设置内维护）"
      ]
    },
    {
      version: "v2.4.6",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "修复施工「已进场」刷新后变回「未进场」的重大存储 Bug：storage.js 规范化时完整保留 entryStatus / exitStatus / manualEnteredAt / enteredAt / lastCheckDuration 等字段",
        "固定日工作提醒升级为「区分班次 + 紧凑胶囊」：设置弹窗支持选择全部班次/早班/中班/晚班，当班页按当前班次以单行胶囊展示并大大节省空间",
        "当班班组修改改用统一 App.UI.confirmDialog 二次确认弹窗；路线锁定态非当前路线按钮弱化显示并需二次确认切换"
      ]
    },
    {
      version: "v2.4.5",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "施工检查发群信息修复：自动剔除「安全员/负责人/电话」等后缀，仅保留纯施工单位名称；按施工报备车道字段（含 title/note 兜底）更准确识别封闭与可通行车道",
        "「正常已查」支持自选检查开始时间与时长（默认 15 分钟），可一键「仅记录检查」或「记录并生成发群」"
      ]
    },
    {
      version: "v2.4.4",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "「当前班组 / 记录人」改为默认锁定，点击右侧「修改」弹出二次确认后解锁，选完新班组自动重新锁定",
        "「设置 → 页面显示比例」新增「锁定比例」开关（持久化保存），锁定后禁用滑块与预设按钮防止误触"
      ]
    },
    {
      version: "v2.4.3",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "修复当班巡查路线施工卡片按钮栏在手机窄屏下横向溢出裁切且无法滑动的问题（改用自适应宽度自动换行布局，全部按钮完整可见）"
      ]
    },
    {
      version: "v2.4.2",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "解锁当班页面「当前班组 / 记录人」下拉切换：上到一半选错班组可直接修改，不重置已录数据，并同步更新班次卡片、沿线事件与事件跟踪筛选（值班手机模式下仍锁定班组名单维护）"
      ]
    },
    {
      version: "v2.4.1",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "施工检查操作栏新增「发群信息」按钮（施工检查卡片与当班路线均可用）：按标准模板一键生成含方向/桩号/施工单位/封闭与可通行车道/检查结论的群消息，支持自定义检查开始时间与时长（默认 15 分钟，自动推算结束时间）"
      ]
    },
    {
      version: "v2.4.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「设置」新增「页面显示比例」调节功能（80%–120% 滑块 + 6 档快捷预设：紧凑/偏小/标准/偏大/大字），仅缩放内容与弹窗，顶栏/底栏保持固定贴边，实时生效并自动保存"
      ]
    },
    {
      version: "v2.3.8",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "修复「当班情况」路线摘要与「事件跟踪」未联动导致显示「施工 0 · 事件 0」的问题：resolveRouteNode 新增默认核心桩号库兜底匹配，当班锁定态自动同步当前班组至全局筛选键 luzheng_last_crew_name_v1",
        "统一 getActiveRouteSummary() 与路线规划面板的场景开关参数（雨天防汛/节假日）"
      ]
    },
    {
      version: "v2.3.7",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "彻底修复模块拆解后遗留的 10 处跨文件函数调用报错（含 patrol-route-planner 的 collectRouteWaypoints 导致当班执勤页白屏，以及 shift-vehicles / shift-obstacles-rush / shift-range-summary / patrol-construction-summary / compensation-* 对应引用）",
        "新增页面渲染异常保护边界（Error Boundary）：后续若任意模块渲染异常将直接展示报错信息与「刷新重试」按钮，不再静默白屏"
      ]
    },
    {
      version: "v2.3.6",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "紧急修复 v2.3.5 模块拆分后 patrol-checks.js 遗漏 activeView 等 5 个状态变量导致的白屏问题",
        "「事件占比分析」弹窗新增「闭环对比」环形图（已闭环 vs 未闭环占比与闭环率），并修复手机端手指在图表上滑动卡顿的问题（开启 touch-action: pan-y 与 SVG 穿透滚动）"
      ]
    },
    {
      version: "v2.3.5",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "第三轮模块精简瘦身：再拆出 5 个独立子模块（shift-crew / patrol-paste-modal / compensation-tags / compensation-saved-records / issues-ratio-modal）并合并服务区视图至 patrol-service-areas.js；patrol-checks.js 累计瘦身 61%、shift-stats.js 瘦身 41%"
      ]
    },
    {
      version: "v2.3.4",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "第二轮模块精简瘦身：再拆出 5 个独立子模块（shift-obstacles-rush / patrol-construction-summary / patrol-service-areas / patrol-rectify-pdf / issues-submodals），patrol-checks.js 累计瘦身 53%、shift-stats.js 累计瘦身 39%，功能与数据 100% 兼容"
      ]
    },
    {
      version: "v2.3.3",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "代码结构深度瘦身：新增 5 个独立子模块（shift-range-summary / shift-weekday-reminders / patrol-route-planner / issues-repair-tools / compensation-timeline），4 大核心文件累计精简逾 5,400 行，功能与数据 100% 向后兼容"
      ]
    },
    {
      version: "v2.3.2",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "代码结构轻量重构：将巡查车辆管理、车辆故障报修与里程计算引擎（约 1,300 行）从 shift-stats.js 独立拆出至 js/modules/shift-vehicles.js，shift-stats.js 瘦身 17%，零功能变动"
      ]
    },
    {
      version: "v2.3.1",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "精简「事件跟踪」卡片标签去重：已筛选「本班」时卡片不再重复显示班组徽章（切至「全部班组」时正常显示）；下方「桩号/位置」已含方向时，标签栏不再重复显示「广州方向 / 广西方向 / 双向」"
      ]
    },
    {
      version: "v2.3.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「事件跟踪」点击顶部「未闭环 N」大数字，弹出纯离线 SVG 环形比例图弹窗：支持按类型占比 / 按班组对比 / 按方向分布一键切换，点击分类行可直接筛选，并支持一键复制占比汇总"
      ]
    },
    {
      version: "v2.2.7",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "修复「事件跟踪」顶部未闭环总数、待处理/逾期/到期角标及「未修复报修 / 已催修 / 已归档待修」计数未随当前班组筛选同步的问题，确保数字与下方列表严格一致"
      ]
    },
    {
      version: "v2.2.6",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "「事件跟踪」卡片时间改为「初次登记」（优先显示初次报修日期），并移除卡片上的「来源」显示与折叠筛选区的「全部来源」行，界面更精简"
      ]
    },
    {
      version: "v2.2.5",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "「事件跟踪」将班组切换（本班 / 全部班组 / 批量归入本班）整体移入「更多筛选 / 排序」折叠区，默认仅看本班并在折叠标题提示当前范围，节省一整行屏幕空间"
      ]
    },
    {
      version: "v2.2.4",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "代码结构轻量重构：将 WPS 18/19 列施工报备表与微信纯文本解析引擎从 patrol-checks.js 独立拆出至 js/modules/wps-parser.js，零功能变动、便于独立维护测试"
      ]
    },
    {
      version: "v2.2.3",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "代码结构轻量重构：将约 900 行历史版本记录（CHANGELOG）从 app.js 独立拆出至 js/data/changelog.js，后续发版维护更清爽，零功能变动"
      ]
    },
    {
      version: "v2.2.2",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "「事件跟踪」默认仅显示当前班组（本班），并将「全部班组 / 批量归入本班」收起为可折叠胶囊，节省手机屏幕空间"
      ]
    },
    {
      version: "v2.2.1",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "报修事件卡片新增「发群」一键复制按钮，自动生成简洁报修群消息（含中队、方向桩号、报修内容、单号、催修标记与 @养护经办人）"
      ]
    },
    {
      version: "v2.2.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「中队与路段设置」新增自定义项：默认快报单位、报修单号前缀、常用养护经办人快捷标签、本中队粤运拯救车牌与常用人员",
        "「一键快报」接入默认快报单位、自定义拯救车牌及「特殊事件描述模板」一键填入胶囊",
        "「事件跟踪」新增「未修复报修 / 已催修」快捷筛选、养护经办人点选标签，以及路产损坏事件卡片「去算赔补偿 ›」直达按钮",
        "「设置 → 备份/恢复」导出胶囊显示实时条数预估；「路政智能分析与汇报引擎」新增「导出 Markdown」文件按钮"
      ]
    },
    {
      version: "v2.1.2",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "「当班情况」双 Tab 文案精简为「当班台账 / 施工/服务区 (N)」，并在「路产赔补偿」统计卡片右上角增加「去登记 ›」跳转提示（方案 A+C）"
      ]
    },
    {
      version: "v2.1.1",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "「当班情况」顶部改为精简双 Tab（班次与交接 / 施工与服务区 (N)），实时显示当前待查/在施占道施工数",
        "移除顶部「赔补偿计算」Tab，从「路产赔补偿」统计卡片进入二级页面，并新增顶部「← 返回班次与交接」快捷栏"
      ]
    },
    {
      version: "v2.1.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「设置 → 备份/恢复」新增按模块选择导出：支持「全部数据 / 事件跟踪 / 当班情况 / 通讯录」一键分模块导出 JSON",
        "导出「通讯录」自动附带本地公司通讯录、自定义修改与中队班组配置，换机增量导入一步还原"
      ]
    },
    {
      version: "v2.0.3",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "修复「事件跟踪」卡片备注重复显示「备注：备注：」的问题；无归属班组/已调动人员的记录不再显示班组徽章",
        "优化 9-12 月报修导入包：含「预算不足/列入专项/暂不处理」的记录自动标记为「已归档待修」，已调动人员不挂班组"
      ]
    },
    {
      version: "v2.0.2",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "通讯录「中队班组」按一班至四班更新责任路段与隧道（补齐四班罗志锋班组 K2658+639-K2672+000 · 大崛岭2号隧道、英兴隧道），并移除「专项任务」字段与展示"
      ]
    },
    {
      version: "v2.0.1",
      date: "2026-12-28",
      type: "patch",
      major: false,
      items: [
        "扩充「事件跟踪」报修自动分类标签：新增「声屏障/隔音屏」「黄闪灯」「防撞桶/防撞垫」「防坠绳/防抛网」「绿化/遮挡」「盖板/排水槽」，完善「百米桩/防眩网/诱导牌/拥包/隆起」识别，适配 GH-LZ-5-006 报修登记表导入与路产汇总统计"
      ]
    },
    {
      version: "v2.0.0",
      date: "2026-12-28",
      type: "major",
      major: true,
      items: [
        "【重大升级】「工作亮点分析」升级为「路政智能分析与汇报引擎」：2 列 KPI 网格、5 大本地诊断（热点聚类 / 超期催办 / 施工画像 / CSS+SVG 图表 / 数据自检）、结论规则引擎及 4 套脱敏导出模板",
        "【一键快报全面升级】正式快报支持大群初报智能粘贴识别、全线桩号自动推算区间站段与属地、粤运拯救本中队优先/跨中队支援选车、自定义多行处置节点，以及「事件跟踪 → 续报/完善快报」原位更新闭环",
        "【安全与效率】公司通讯录改为纯本地导入防外泄；支持过期未进场施工自动归档、值班手机模式密码锁与班次归档防混"
      ]
    },
    {
      version: "v1.175.1",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「正式快报」处置时间轴节点默认改为空列表（不再预填交警/拯救默认条目），新增「+ 添加自定义节点」按钮与多行「自定义处置动态」输入框（支持直接手写或粘贴多行到场/处置语句，并随草稿保存）"
      ]
    },
    {
      version: "v1.175.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "打通「一键快报 → 事件跟踪 → 续报/完善快报」闭环：转入事件跟踪时自动保存完整结构化草稿（日期、桩号、区间站段、属地、时间轴、涉事车辆及路产明细），并修复正式模式下转入事件描述错误读取简明输入框的问题",
        "「事件跟踪」卡片新增「续报/完善快报」按钮，点开直接回填上次内容继续追加处置节点或修改调查信息，保存后原位更新并复制最新快报（不重复新建事件）"
      ]
    },
    {
      version: "v1.174.2",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "优化「正式快报」智能粘贴识别与预览拼接：自动提取日期时间、挂车组合（如粤F98325（粤F8159挂））、货物与总重、损坏路产明细，补全「小型轿车/轻型厢式货车」等车型识别，并消除「经现场了解：经了解…」及日期桩号/路产明细重复"
      ]
    },
    {
      version: "v1.174.1",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "修复「一键快报」弹窗打开时因变量名拼写错误（quickParseWrap → quickPasteWrap）导致点击无反应的 bug"
      ]
    },
    {
      version: "v1.174.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「正式快报」填写桩号或智能粘贴初报后，自动按二广高速 G55 全线桩号库识别并填入「区间站段」（随方向自动排序）和「属地」（含肇庆/佛山 K2699+100 分界）"
      ]
    },
    {
      version: "v1.173.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "录入广东粤运交通拯救有限公司一/二/三中队拯救车牌与常用拯救班组人员",
        "「正式快报」新增拯救车牌快捷选择：默认优先显示本中队车辆，一键展开「其他中队支援」选调跨中队拯救车"
      ]
    },
    {
      version: "v1.172.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「正式快报（一般事故）」顶部新增「智能粘贴识别」框：粘贴大群初报消息自动识别并填入方向、桩号、车道位置、路产损坏、多辆涉事车（车牌+车型+伤亡）与处置动态节点"
      ]
    },
    {
      version: "v1.171.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "修复「正式快报 → 接报巡查人员」自动带入：直接读取当前接班班组（如潘晓东班组）并自动填入该班组全部成员姓名"
      ]
    },
    {
      version: "v1.170.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "补齐施工日期过期校验：报备日期早于今天且从未进场的施工点，自动归档为「已过期（自动归档）」，不再混入今日巡查路线与在施列表（已进场未撤场的仍保留跟进移交）"
      ]
    },
    {
      version: "v1.169.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "移除「清空草稿」按钮（所有当班数据默认实时保存，仅在归档后清空，防止误操作丢失）",
        "在「当班数据统计」顶部自动汇总区恢复显示「检查服务区（自动）」次数"
      ]
    },
    {
      version: "v1.168.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "参考全部 5 份《广贺高速一般事故信息快报》PDF 完善正式快报模板：新增区间站段、路产损坏字段，扩充 18 个高频处置时间轴快捷节点（含救出被困人员、勘验完毕、吊正事故车、确认伤亡、殡葬车到达等）",
        "「经现场调查」升级为多车结构化录入（车牌/车型/入口时间站名/总重/货物/人数/伤亡），一键自动编号排版"
      ]
    },
    {
      version: "v1.167.0",
      date: "2026-12-28",
      type: "major",
      major: true,
      items: [
        "「一键快报」新增《广贺高速一般事故信息快报》正式模板（默认选中）：完整对齐接报段、到场围蔽段、处置时间轴节点（支持快捷一键追加交警/拯救/120/消防/养护/解封）与「经现场调查」自动编号",
        "保留原有「简明群快报」模式，顶部双 Tab 一键切换"
      ]
    },
    {
      version: "v1.166.0",
      date: "2026-12-28",
      type: "major",
      major: true,
      items: [
        "隐私安全升级：从仓库彻底移除明文公司通讯录（data/company-contacts.js 与 .json），改为纯本机「导入通讯录」模式，数据仅存各自手机 localStorage",
        "支持点击「导入通讯录」一键加载本地 JSON 包（导入后路政大队置顶展开、其他部门默认收起及增删改功能完整保留）"
      ]
    },
    {
      version: "v1.165.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "从「待接班」首页移除「一键快报」（仅保留接班前/历史只读入口，快报仅在接班后当班内使用）",
        "「事件跟踪」新增「路产汇总」报表：自动按设施部位（编织网/护栏/排水/伸缩缝/泄水孔/瓷砖/标志/坑槽）与原因状态统计本月/全部宗数及闭环率，一键复制月报文本"
      ]
    },
    {
      version: "v1.164.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "参考《路政管理文件汇编》新增 4 张口袋速查卡：高速巡查管理规定、路政勘验图与取证要素、执法记录仪使用规定、路政养护联合协作巡查机制"
      ]
    },
    {
      version: "v1.163.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "彻底修复「当班情况」白屏问题（调整 dutyStatus 初始化顺序，已通过 Node VM 全状态 idle / setup / active 渲染验证）"
      ]
    },
    {
      version: "v1.162.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "修复开班页渲染白屏问题（将不存在的 getShiftMeta 修正为 SHIFT_MAP[current.shiftKey] || SHIFTS[0]）"
      ]
    },
    {
      version: "v1.161.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "待接班首页新增今日日期/星期显示及「选择接班班次（早班/中班/晚班）」胶囊",
        "开班页省去重复的「当前班组 / 记录人」与 3 个大号班次按钮，合并为顶部一行紧凑徽章，直接聚焦选车、接班公里数与路线"
      ]
    },
    {
      version: "v1.160.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "设置/备份弹窗中的 10 行「本机数据统计」改为默认折叠的单行概览，点击展开查看明细，界面更清爽"
      ]
    },
    {
      version: "v1.159.0",
      date: "2026-12-28",
      type: "major",
      major: true,
      items: [
        "「中队与路段自定义设置」统一平铺为一页：取消路段基础属性、方向称谓映射、勘验笔录模板的默认折叠，打开即直接编辑",
        "新增「特殊事件描述模板」功能（预置编织网/隔离栅报修、路面坑槽、排水沟/泄水孔堵塞、隧道壁瓷砖脱落、桥梁伸缩缝、事故逃逸 6 套模板），支持自定义新增/编辑/删除/一键复制与恢复默认"
      ]
    },
    {
      version: "v1.158.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "值班手机模式下新增「强制先接班」门禁：未完成接班并开始巡查前，底部其余 Tab 与「施工与服务区 / 赔补偿计算」子页均锁定不可进入；个人手机模式不受限制"
      ]
    },
    {
      version: "v1.157.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "从待接班首页选定班组进入开班页后，固定「当前班组」与「班次（早班/中班/晚班）」不可误点；巡查车辆、接班公里数与本班路线保持可自由修改"
      ]
    },
    {
      version: "v1.156.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「+ 自定义/维护名单…」升级为可视化弹窗，支持添加和直接删除多余班组（如误加的班组名）",
        "值班手机模式下全量锁定中队基础设置与班组维护入口（含通讯录班组增删改、当班下拉维护名单及中队设置表单），验证密码切回个人手机后自动解锁"
      ]
    },
    {
      version: "v1.155.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "待接班首页新增「选择接班班组」胶囊按钮（同步中队班组分组），先点选班组再点击「开始接班」自动带入开班表单"
      ]
    },
    {
      version: "v1.154.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "隧道限速默认值调整为 100 km/h",
        "自动清理「当前班组 / 记录人」下拉中残留的旧占位项（A班/B班/C班）"
      ]
    },
    {
      version: "v1.153.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "打通「中队班组分组」与「当班情况 → 当前班组 / 记录人」及「事件跟踪 → 归属班组」下拉同步，自动显示罗志锋班组 / 钱大勋班组 / 潘晓东班组 / 罗业友班组"
      ]
    },
    {
      version: "v1.152.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "扩充事件智能标签库（新增隔离栅/编织网、护栏、排水设施、伸缩缝、泄水孔、隧道壁/瓷砖、交安标志、坑槽、自然损坏、脱落、堵塞及车道标签），方便周报/月报分类汇报",
        "快速录入「已智能识别」新增工程量（如 13.5平方米、0.15立方米、3处等）自动提取预览"
      ]
    },
    {
      version: "v1.151.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「中队与路段自定义设置」新增「设备使用模式：个人手机 / 值班手机模式」",
        "开启值班手机模式需设置管理密码，开启后自动锁定「我的班组」防止轮班误改；切回个人手机需验证密码，个人手机无需密码自由修改"
      ]
    },
    {
      version: "v1.150.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "报修单号支持按所填「报修日期」自动预生成（格式 TZS-GH-YYYYMMDD-XXX，同日自动递增 001/002/…），并附一键「自动生成」按钮"
      ]
    },
    {
      version: "v1.149.0",
      date: "2026-12-28",
      type: "major",
      major: true,
      items: [
        "「联系人 → 公司通讯录」新增「中队班组分组」区块，按排班表预置路政三中队 4 个班组（罗志锋/钱大勋/潘晓东/罗业友班组）及责任路段、专项任务",
        "成员胶囊自动关联通讯录手机号支持一键拨号，支持新增/编辑/删除班组、复制本班信息及一键恢复默认"
      ]
    },
    {
      version: "v1.148.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "补全路政三中队杨佳琪手机号（17680476850），路政大队 55 人联系方式已全部齐备"
      ]
    },
    {
      version: "v1.147.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "补全路政通讯录：严琳（内业员 18318195624）、胡可（路政员 13929870898）、潘晓东（路政员 18316023709）"
      ]
    },
    {
      version: "v1.146.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "按最新系统人员架构重新调整「广贺路政大队 / 一中队 / 二中队 / 三中队」通讯录（共 55 人），自动从原部门去重（区芷欣、苏斌、刘华能、谭启宏）并保留已有手机号"
      ]
    },
    {
      version: "v1.145.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "「公司通讯录」支持本地新增人员、修改姓名/职务/部门/电话、移除离职人员及一键「恢复默认」（仅存差异，持久化于 localStorage）"
      ]
    },
    {
      version: "v1.144.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "修复本地 file:// 直接打开时「公司通讯录」报 Failed to fetch 的问题，新增 company-contacts.js 离线直载（与邮编库一致）"
      ]
    },
    {
      version: "v1.143.0",
      date: "2026-12-28",
      type: "minor",
      major: false,
      items: [
        "事件快速录入智能识别报修信息：自动提取 @养护经办人（兼容 @昵称（姓名）与微信空格）、自动提取单/区间桩号（无 K 自动补 K）",
        "扩充设施报修自动标签词库（编织网、刺铁丝网、隔离栅、排水沟、瓷砖脱落、伸缩缝、泄水孔/泄水空等），识别到自动展开报修字段并默认 3 天时限",
        "修复快速录入「+ 广州方向 / + 广西方向」胶囊按钮在窄屏被压扁竖排的样式问题"
      ]
    },
    {
      version: "v1.142.0",
      date: "2026-12-28",
      type: "major",
      major: true,
      items: [
        "联系人新增「公司通讯录」子标签（共 545 人，仅保留姓名/职务/电话，离线可用）",
        "「路政大队」及一/二/三中队（53人）单独置顶展开，支持一键拨号与复制",
        "其余 20 个部门及收费站（492人）默认折叠收起，搜索时自动展开匹配部门"
      ]
    },
    {
      version: "v1.141.0",
      date: "2026-12-28",
      type: "major",
      major: true,
      items: [
        "打通《路产设施报修情况登记表（GH-LZ-5-006）》12 列 WPS 联动",
        "勾选「计入设施缺陷/报修」时按需展开「报修单号 / 报修人 / 养护经办人 / 催修」字段（经办人自动记忆）",
        "报修卡片新增一键「复制表行（12 列 Tab）」直贴 WPS，顶部新增「导出报修表」CSV（UTF-8 BOM）"
      ]
    },
    {
      version: "v1.140.0",
      date: "2026-12-28",
      type: "minor",
      items: [
        "事件卡片「已逾期」红色徽章移至标题正前方更醒目；移除「日历(.ics)」按钮；「顺延」更名为更直观的「改期」"
      ]
    },
    {
      version: "v1.139.0",
      date: "2026-12-28",
      type: "minor",
      items: [
        "「事件跟踪」页面瘦身：移除顶部重复的红色预警大卡片与重复的「剪贴板速录」按钮，搜索框拉宽更好输",
        "将排序/自动标签/来源筛选统一折叠进「更多筛选 / 排序」，卡片来源与逾期徽章并入时间行，首屏直接展示完整事件卡片"
      ]
    },
    {
      version: "v1.138.0",
      date: "2026-12-28",
      type: "major",
      major: true,
      items: [
        "「赔补偿计算 → 已存记录」新增结案状态一键切换与「案件/结案/索赔率/结案率」小看板",
        "赔补偿案件新增「转保险理赔」勾选与已理赔状态切换，自动汇总并联动新系统 23 项「保险案件宗数」",
        "「历史班次台账与汇总」顶部升级轻量驾驶舱（累计巡查里程、人次、事故/路损与赔补偿结案率）",
        "「中队与路段自定义设置」新增「重大节假日 / 保通模式」开关（开启时置顶提示，平时自动隐藏）"
      ]
    },
    {
      version: "v1.137.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "新增「突发事件/恶劣天气一键快报」：7 类模板 + 初报/续报/终报，自动带入当前时间、车牌与附近地标，一键复制发群或转事件跟踪",
        "新增「整改前后双图对比 + 7天快捷限期」：事件录入支持一键设 7 天期限并折叠上传整改后照片，卡片并排展示整改前后对比图",
        "新增「应急/潮汐物资盘点台账」与「全线 15 座隧道专项快查卡」（固定工作顶部快捷入口），支持一键打卡正常、异常转报修与导出 CSV",
        "新增「高频执法口径口袋速查卡」（文件通知顶部入口，14 张常用依据一问一答秒搜）与「零服务器多中队数据合并看板」（设置内多选 JSON 备份本地合并出大队简报/CSV）"
      ]
    },
    {
      version: "v1.136.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "「重点管控桩号段管理」优化为原地弹窗修改：点击任意桥梁/隧道/桩号卡片上的「修改」直接弹出独立编辑弹窗，可即时修正名称、精确桩号、风险标签与备注，保存后原地刷新不丢失长列表滚动位置"
      ]
    },
    {
      version: "v1.135.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "内置《二广高速（怀集至三水段）分中队全线桩号库》：覆盖一中队（怀集南—古水）、二中队（古水—黄田）、三中队（黄田—云东海）共 142 项精准构造物（去重 139 处）与全线 15 座隧道精确起止桩号",
        "「重点管控桩号段管理」升级为分中队双粒度一键导入（核心点位 / 全部构造物）并新增快速搜索框；施工审核助手同步接入全线 15 座隧道精准区间识别；中队设置新增「一/二/三中队辖区一键套用」"
      ]
    },
    {
      version: "v1.134.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "跨模块联动增强：桥下空间隐患点与雨天防汛下本月未查点接入「本班路线 → 事件跟踪」，支持顺路一键销号或打卡；施工审核助手结合车道、120/100 限速分界点与隧道特征自动推荐对应布设规范图；26 项外业清单自动参考展示桥下空间、建控区与服务区本月台账进度",
        "代码架构精简（全仓净减约 500+ 行重复与死代码）：桩号解析/格式化/HTML 转义统一收口至 utils.js，通讯录选人弹窗统一收口至 contacts.js，施工卡片按钮与历史班次台账逻辑复用抽离，清理零调用死代码与重复导出键"
      ]
    },
    {
      version: "v1.133.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "新增「工作亮点分析」模块（支持按当前班组最近归档 6 个班次 / 月度复盘自动汇总）",
        "自动整合 6 套本地台账：输出硬核成绩单与上轮班环比变化、提炼亮点标签、识别高发热点路段、归集典型案例与通讯稿素材，支持一键复制「群简报 / 汇报总结 / AI 润色素材包」"
      ]
    },
    {
      version: "v1.132.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "「当班情况」新增「待接班（蓝色空白页）→ 开班配置 → 执勤中」三态流转（dutyStatus 持久化，老用户在班数据自动兼容保持执勤中）",
        "归档本班并复制交接班报告后自动切回待接班蓝色空白页，居中展示大号「开始接班」按钮与待移交跟进提示，下方保留「粘贴导入交办/交班」和「查看历史台账」快捷入口"
      ]
    },
    {
      version: "v1.131.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "新增「桥下空间」月度巡查台账（位于固定工作第 3 栏）：一次建底数、跨月自动重置进度、1 秒打卡联动当班「检查桥涵 +1」与「清理桥下杂物 +1」，支持一键复制汇总与导出 CSV 及中队配置包共享",
        "赔补偿新增「案件材料时间轴推算防错器」：填案发时间自动推算合规的清单/勘验起止/勘验图/询问笔录时间，实时拦截时间顺序冲突",
        "「本班路线 → 事件跟踪」新增「雨天防汛重点 / 节假日潮汐重点」场景开关，一键将高边坡/易积水/潮汐/隧道点位顺路插入清单",
        "服务区页面顶部新增双幅本班防漏状态条（点待查一键打卡）；单机值班手机备份提醒由 14 天优化为 7 天"
      ]
    },
    {
      version: "v1.130.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "移除「固定工作」中与底部「文件通知」重复的「文件学习」子 Tab，精简为「外业清单 / 建控区」两栏",
        "统一「建控区」方向称谓随中队设置自动映射（默认广州方向/广西方向/双向），修复旧备份导入覆盖方向的问题",
        "「当班数据统计」顶部 5 张自动联动卡片优化为「路产赔补偿」通栏 + 下方 2×2 对称排版",
        "同步版本号与更新记录时间轴至 v1.130.0"
      ]
    },
    {
      version: "v1.129.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "「粘贴导入交班」按钮与弹窗改名「粘贴速录/导入」，「灵感」按钮改名「通讯稿灵感」",
        "支持中队 120/100 限速分界点配置，标准布设核对器自动按桩号匹配限速牌；常用服务区支持自动生成南区/北区",
        "重构右上角「设置」入口与中队设置布局（作业资源管理置顶，基础属性/方向称谓默认收起，常用车辆统一收口）"
      ]
    },
    {
      version: "v1.124.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "长期施工新增「一键转场」并保留历次方向/桩号转场记录轨迹，转场后自动重算巡查路线归属路段",
        "「施工现场问题整改」新增「施工整改 / 停工整改」切换，停工整改联动正在撤场、开停工统计 +1 及跟踪整改回执事件",
        "「服务区问题整改」默认勾选开具服务区整改通知书，自动联动当班统计；当班统计以系统 23 项为准彻底去重精简",
        "修复「当班情况」空白报错，并将「文件通知」页面右下角 + 号正确映射为添加文件"
      ]
    },
    {
      version: "v1.116.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "架构轻量化：在 ui.js 新增通用 DOM 辅助函数 App.UI.el()，减少后续功能开发的样板代码",
        "抽离当班统计单一配置表 STAT_SCHEMA，统一驱动初始化、数据清洗与低频折叠渲染，新增统计项只需加一行"
      ]
    },
    {
      version: "v1.115.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "「事件跟踪」新增「批量归入本班（N）」按钮，一键将历史未分配事件归属至当前班组",
        "「当班情况」已开始巡查且未填交班公里数时，在「归档本班并复制交班报告」上方直显「补填交班公里数」快捷框"
      ]
    },
    {
      version: "v1.114.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "打通「当班情况」路线分段与「事件跟踪」Tab 的班组筛选联动（共享全局筛选状态，数量角标实时同步）",
        "所有事件卡片（含路线分段视图）显式标注「归属班组」徽章（历史旧数据标示「未分配」）"
      ]
    },
    {
      version: "v1.113.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "修复「展开更多系统统计项」窄屏文字与步进器重叠问题，改为单列紧凑行并优化「劝离行人」双步进器间距",
        "取消左右滑动切换底部 Tab 手势，仅允许点击导航按钮切换，避免误触",
        "新增/编辑事件弹窗增加「归属班组」下拉选择（新建默认当前班组，旧数据默认未指定/通用）"
      ]
    },
    {
      version: "v1.112.0",
      date: "2026-12-27",
      type: "major",
      major: true,
      items: [
        "开班流程整合：先选班组 / 班次 / 车辆与接班公里数 / 本班路线，点击「开始巡查」收起为摘要条并自动展开施工与事件",
        "事件跟踪新增「全部班组 / 本班」筛选，各班在值班手机上各自留存跟进与报修记录，互不混淆",
        "交班底部按钮三合一：仅保留「归档本班并复制交接班报告」，一步完成入账、复制报告并仅归零当班统计与里程",
        "当班数据统计对齐新系统 23 项口径，新增「复制填报清单」（每日事件固定 0、检查服务区自动计算）",
        "历史台账合并为单一「历史班次台账与汇总」卡片，支持按班组筛选、月度汇总与导出 CSV"
      ]
    },
    {
      version: "v1.111.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "开班卡片整合「班组 → 班次 → 车辆/接班公里数 → 本班路线（路线一/路线二）」并统一由「开始巡查」收起摘要条并展开施工/事件",
        "交班底部按钮三合一：仅保留「归档本班并复制交班报告」，一步完成入账、复制报告与仅归零当班统计/里程",
        "合并重复的「历史台账与汇总」与「历史当班情况台账」为单一卡片（兼容显示全部旧记录，保留月度汇总与导出 CSV）"
      ]
    },
    {
      version: "v1.110.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "「班次与交接」开班区合并「巡查班车辆 + 接班公里数」，按钮改为「开始巡查」（点击前隐藏施工/事件列表，点击后收起摘要并自动展开）",
        "「事件跟踪」新增 shiftTeam 班组归属字段及顶部「全部班组 / 本班」快捷筛选胶囊（完全兼容历史无班组旧数据）"
      ]
    },
    {
      version: "v1.109.0",
      date: "2026-12-27",
      type: "minor",
      items: [
        "优化开班交互：取消点选班次即自动锁定，改为选完班次/路线/起始公里数后点击「确认开班并收起」折叠为摘要条，随时点「修改」展开调整"
      ]
    },
    {
      version: "v1.108.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "对齐新系统 23 项统计口径：分层布局（核心联动区 + 高频单行步进器 + 默认折叠低频 14 项 2 列网格）",
        "新增「劝离行人（人 / 次）」同行双步进器与「复制填报清单」按钮（严格按 3 列网格顺序输出）",
        "隐藏「每日事件」（填报清单固定为 0）与「检查服务区」（早班二中队默认 8 / 其他 4，中晚班默认 2，自动计算）"
      ]
    },
    {
      version: "v1.107.0",
      date: "2026-12-27",
      type: "major",
      items: [
        "新增「班次归档与个人/班组统计台账」：支持当前班组/记录人选择与自定义名单",
        "新增「归档本班并开启下一班」：写入独立 shiftHistory 台账并仅归零当班统计/里程（不清除未撤场施工、服务区隐患与交办任务）",
        "新增「历史台账与汇总」折叠视图（支持日期范围/班组/班次筛选、汇总卡片、复制单班清单与导出 CSV）",
        "shiftHistory 已纳入备份/恢复 JSON 导出与增量合并（按 id 去重）"
      ]
    },
    {
      version: "v1.106.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "取消顶部栏与底部 5 Tab 导航栏滚动自动隐藏，改为固定常驻显示"
      ]
    },
    {
      version: "v1.105.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "「赔补偿计算」现场车辆位置标签新增「第四车道」「紧急停车带」"
      ]
    },
    {
      version: "v1.104.0",
      date: "2026-12-26",
      type: "major",
      items: [
        "「备份/恢复」导入默认为「增量合并恢复（非全量覆盖）」，支持按 id / 业务键去重、保留较新修改与结果统计提示",
        "保留「全量覆盖恢复」作为可选兜底（需二次确认）"
      ]
    },
    {
      version: "v1.103.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "统一对齐「车辆撞障碍物记录」「冲卡车处置记录」「交接班备注」左右边缘与标题栏 Flex 排版"
      ]
    },
    {
      version: "v1.102.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "「备份/恢复」弹窗新增当前版本号显示与可折叠「更新记录」时间轴"
      ]
    },
    {
      version: "v1.101.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "加固不占道/移动作业识别，复制交接班报告、复制汇总与施工角标均自动排除不占道施工点"
      ]
    },
    {
      version: "v1.100.0",
      date: "2026-12-26",
      type: "major",
      items: [
        "「中队与路段自定义设置」新增「方向称谓统一映射」，全站自动将南行/北行/上行/下行/怀集方向等别名统一转换并用于升降序汇总排序"
      ]
    },
    {
      version: "v1.99.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "「班次与交接」紧凑化车辆撞障碍物记录、冲卡车处置记录与 0 起极简提示",
        "「交接班备注」新增「一键填入未撤场施工」，自动生成移交文案并与手写备注分离去重"
      ]
    },
    {
      version: "v1.98.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "修复「一键复制交接班报告」按钮报错失效问题（补齐 patrolMod 引用并增加异常提示）"
      ]
    },
    {
      version: "v1.97.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "「当班数据统计」中的「处理路面障碍物」卡片压缩为单行紧凑横排布局"
      ]
    },
    {
      version: "v1.96.0",
      date: "2026-12-26",
      type: "minor",
      items: [
        "「文件通知」新增零依赖浏览器原生打印「导出 PDF」与顶部「导出汇总 PDF」"
      ]
    },
    {
      version: "v1.95.0",
      date: "2026-12-26",
      type: "major",
      items: [
        "「施工检查」新增默认折叠的「不占道 / 移动作业（备查）」独立区域",
        "WPS 18/19 列粘贴自动分流不占道作业并提取作业人员、车牌与备注，支持搜车牌和一键拨号"
      ]
    },
    {
      version: "v1.94.0",
      date: "2026-12-26",
      type: "major",
      items: [
        "新增中队辖区桩号范围自动过滤（跨界交集防漏 + 仅看本中队开关）",
        "修复施工默认状态为「未进场」、未来日期自动归入「待进场/计划」，并补齐分步按钮（已进场/不进场）",
        "重构 WPS 表格带换行双引号 TSV 解析引擎，修复 4 行误切成 8 行问题",
        "优化「勘验笔录模板」为默认折叠与双模板 Tab 切换"
      ]
    },
    {
      version: "v1.84.0",
      date: "2026-12-26",
      type: "major",
      items: [
        "「交通事故 / 涉及路产」改为与本班赔补偿案件宗数自动联动，消除重复录入",
        "底部 5 个对称 Tab 定型为：事件跟踪 / 固定工作 / 当班情况（C 位）/ 文件通知 / 联系人"
      ]
    },
    {
      version: "v1.53.0–v1.83.0",
      date: "2026-12-26",
      type: "major",
      items: [
        "「施工检查」新增整改通知书 PDF 拍照扫描归档（jsPDF 按需加载 + 文档增强）与导入已扫描 PDF",
        "新增「中队与路段自定义设置」（限速、辖区、车辆、路线、服务区、固定日工作提醒、我的班组与重点桩号风险标签）",
        "新增「冲卡车处置记录」统计与标准话术生成器、「车辆维修档案」（已解决归档而非删除）",
        "「赔补偿计算」补全当事人/车辆信息、身份证自动推算性别年龄、证件照 IndexedDB 存档与本地 OCR、全国离线邮编校验、勘验笔录双模板"
      ]
    },
    {
      version: "v1.52.0",
      date: "2026-12-26",
      type: "major",
      items: [
        "「文件学习」接入 PDF.js 按需解析与 IndexedDB pdf_text_index 分页全文关键词高亮检索"
      ]
    },
    {
      version: "v1.51.0",
      date: "2026-12-26",
      type: "major",
      items: [
        "合并锁定当班班次与巡查路线（下班前 45 分钟自动展开里程）、升级施工布设审核与报修归档"
      ]
    },
    {
      version: "v1.47.0–v1.48.0",
      date: "2026-12-25",
      type: "minor",
      items: [
        "「专项工作」新增导入图片/读取剪贴板文字识别拆解，并收录中队内部通知"
      ]
    },
    {
      version: "v1.45.0",
      date: "2026-12-25",
      type: "minor",
      items: [
        "优化施工审核/进撤场计次汇总及早班界面精简"
      ]
    },
    {
      version: "v1.40.0",
      date: "2026-12-25",
      type: "major",
      items: [
        "新增「中班施工审核助手」（5km/3km 间距核查 + 高风险高亮）、布设桩号核对器与规范图库"
      ]
    },
    {
      version: "v1.35.0–v1.38.0",
      date: "2026-12-25",
      type: "major",
      items: [
        "固定路线一键切换与重点桩号事件深度联动（支持 2 个调头位、精确到米排序与简报复制）",
        "简化顶栏支持点击回首页"
      ]
    },
    {
      version: "v1.28.0–v1.34.0",
      date: "2026-12-24",
      type: "major",
      items: [
        "新增施工检查、服务区整改、沿线顺路视图（移至事件跟踪）与清单全选完成",
        "新增离线 PDF 文件学习、月度区间汇总、建控区转事件、自动深色模式与 14 天备份提醒",
        "重构建控区为全类型隐患动态巡查台账；合并车辆里程卡片与机动班直填、新增车辆待维修与自定义固定日提醒"
      ]
    },
    {
      version: "v1.18.0–v1.27.0",
      date: "2026-12-24",
      type: "major",
      items: [
        "集成外业清单、重构事件跟踪与当班情况并联动赔补偿与车辆管理"
      ]
    },
    {
      version: "v1.10.0–v1.17.0",
      date: "2026-12-22",
      type: "minor",
      items: [
        "精简问题录入自动生成分类标签与当班结束前提醒；升级液态玻璃样式",
        "新增「通讯稿灵感」模块、动态悬浮按钮与本地 IndexedDB 图片存储"
      ]
    },
    {
      version: "v1.0.0–v1.9.0",
      date: "2026-12-22",
      type: "major",
      items: [
        "「路政工作台」初始上线：事件跟踪闭环、中队交接去重导入、基础赔补偿与联系人管理"
      ]
    }
  ];

  App.Data.Changelog = {
    APP_VERSION: APP_VERSION,
    CHANGELOG: CHANGELOG
  };
  App.APP_VERSION = APP_VERSION;
  App.CHANGELOG = CHANGELOG;
})(window);
