(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const TAB_ORDER = ["issues", "routine", "shift-stats", "study", "contacts"];
  const THEME_MODE_KEY = "luzheng_theme_mode";
  const THEME_CYCLE = ["auto", "light", "dark"];

  const TAB_SUBTITLES = {
    issues: "事件跟踪 · 进展闭环与交接导入",
    routine: "固定工作 · 外业清单、建控区与桥下空间",
    "shift-stats": "当班情况 · 班次交接、施工与服务区",
    study: "文件通知 · 政策文件与 PDF 全文检索",
    contacts: "联系人 · 协作单位、公司通讯录与村委负责人"
  };

  // 定期备份提醒阈值（7 天，贴合值班手机单机流转安全留档节奏）
  const BACKUP_REMINDER_DAYS = 7;

  // 应用统一版本号（遵循语义化版本：大版本 X.0.0 / 中版本 X.Y.0 / 小版本 X.Y.Z，与 sw.js CACHE_NAME 保持同步）
  // major: true（或 type: "major"）= 大版本更新（首次升级后弹一次 What's New 提醒）；minor/patch 不弹窗
  const LAST_SEEN_VERSION_KEY = "luzheng_last_seen_version";
  const APP_VERSION = "v2.2.0";
  const CHANGELOG = [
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

  App.APP_VERSION = APP_VERSION;
  App.CHANGELOG = CHANGELOG;

  let state = {
    activeTab: "shift-stats",
    data: null,
    quickTags: [],
    shiftReminders: null,
    vehicles: [],
    serviceAreas: [],
    weekdayReminders: null,
    themeMode: "auto",
    deferredInstallPrompt: null
  };

  /**
   * 读取用户保存的主题模式偏好（auto / light / dark），默认 auto。
   * @returns {"auto"|"light"|"dark"} 主题模式
   */
  function loadThemeMode() {
    try {
      const saved = global.localStorage.getItem(THEME_MODE_KEY);
      if (saved === "light" || saved === "dark" || saved === "auto") {
        return saved;
      }
    } catch (_) {
      // 忽略隐私模式读取异常
    }
    return "auto";
  }

  /**
   * 根据主题模式与当前时间计算实际应用的主题（auto 模式下 07:00-18:59 浅色，19:00-次日06:59 深色）。
   * @param {"auto"|"light"|"dark"} mode - 主题模式
   * @param {Date} [nowDate=new Date()] - 参考时间
   * @returns {"light"|"dark"} 实际主题
   */
  function resolveTheme(mode, nowDate) {
    if (mode === "light" || mode === "dark") {
      return mode;
    }
    const d = nowDate instanceof Date ? nowDate : new Date();
    const hour = d.getHours();
    return hour >= 7 && hour < 19 ? "light" : "dark";
  }

  /**
   * 渲染顶部圆形主题切换按钮的图标与提示文案。
   * @param {"auto"|"light"|"dark"} mode - 当前主题模式
   * @param {"light"|"dark"} resolved - 实际生效主题
   * @returns {void}
   */
  function updateThemeToggleButton(mode, resolved) {
    const btn = document.getElementById("theme-toggle-btn");
    if (!btn) {
      return;
    }
    if (mode === "light") {
      btn.innerHTML =
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="4"/>' +
        '<line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/>' +
        '<line x1="4.93" y1="4.93" x2="7.05" y2="7.05"/><line x1="16.95" y1="16.95" x2="19.07" y2="19.07"/>' +
        '<line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/>' +
        '<line x1="4.93" y1="19.07" x2="7.05" y2="16.95"/><line x1="16.95" y1="7.05" x2="19.07" y2="4.93"/>' +
        "</svg>";
      btn.title = "主题：浅色模式（点击切换深色）";
      btn.setAttribute("aria-label", "当前浅色模式，点击切换深色模式");
    } else if (mode === "dark") {
      btn.innerHTML =
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>' +
        "</svg>";
      btn.title = "主题：深色模式（点击切换自动）";
      btn.setAttribute("aria-label", "当前深色模式，点击切换自动模式");
    } else {
      btn.innerHTML =
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="9"/>' +
        '<path d="M9 16l3-8 3 8"/>' +
        '<line x1="10.2" y1="13.2" x2="13.8" y2="13.2"/>' +
        "</svg>";
      btn.title = "主题：自动模式（当前" + (resolved === "dark" ? "深色" : "浅色") + "，07:00浅色/19:00深色）";
      btn.setAttribute("aria-label", "当前自动主题模式，点击切换浅色模式");
    }
  }

  /**
   * 应用主题至 documentElement[data-theme] 并同步浏览器状态栏 theme-color。
   * @param {Date} [nowDate=new Date()] - 可选参考时间
   * @returns {"light"|"dark"} 生效主题
   */
  function applyTheme(nowDate) {
    const resolved = resolveTheme(state.themeMode, nowDate);
    document.documentElement.setAttribute("data-theme", resolved);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", resolved === "dark" ? "#0F172A" : "#1D4ED8");
    }
    updateThemeToggleButton(state.themeMode, resolved);
    return resolved;
  }

  /**
   * 循环切换主题模式（auto -> light -> dark -> auto）并持久化至 localStorage。
   * @returns {void}
   */
  function cycleThemeMode() {
    const idx = THEME_CYCLE.indexOf(state.themeMode);
    const nextMode = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    state.themeMode = nextMode;
    try {
      global.localStorage.setItem(THEME_MODE_KEY, nextMode);
    } catch (_) {
      // 忽略写入异常
    }
    const resolved = applyTheme();
    const msgMap = {
      auto: "主题：自动模式（当前" + (resolved === "dark" ? "深色" : "浅色") + "）",
      light: "主题：强制浅色模式",
      dark: "主题：强制深色模式"
    };
    if (App.UI && typeof App.UI.showToast === "function") {
      App.UI.showToast(msgMap[nextMode], "info", { duration: 1600, key: "theme-mode-toast" });
    }
  }

  App.Theme = {
    THEME_MODE_KEY: THEME_MODE_KEY,
    resolveTheme: resolveTheme,
    applyTheme: applyTheme,
    cycleThemeMode: cycleThemeMode
  };

  /**
   * 获取当前内存中的全部业务数据。
   * @returns {object} 业务数据对象
   */
  App.getData = function () {
    return state.data;
  };

  /**
   * 获取当前自定义快捷标签列表。
   * @returns {string[]} 快捷标签数组
   */
  App.getQuickTags = function () {
    return state.quickTags;
  };

  /**
   * 更新并持久化自定义快捷标签（独立 localStorage 键）。
   * @param {string[]} nextTags - 新的标签列表
   * @returns {void}
   */
  App.setQuickTags = function (nextTags) {
    state.quickTags = nextTags;
    App.Storage.saveQuickTags(nextTags);
  };

  /**
   * 获取三班次自定义工作侧重点提醒。
   * @returns {{morning: string[], middle: string[], night: string[]}} 班次提醒对象
   */
  App.getShiftReminders = function () {
    if (!state.shiftReminders) {
      state.shiftReminders = App.Storage.createEmptyShiftReminders();
    }
    return state.shiftReminders;
  };

  /**
   * 更新并持久化三班次自定义工作侧重点提醒（独立 localStorage 键）。
   * @param {{morning: string[], middle: string[], night: string[]}} nextReminders - 新的提醒对象
   * @returns {void}
   */
  App.setShiftReminders = function (nextReminders) {
    state.shiftReminders = nextReminders;
    App.Storage.saveShiftReminders(nextReminders);
  };

  /**
   * 获取常用车辆列表（独立 localStorage 键 luzheng_vehicles）。
   * @returns {Array<{id: string, name: string}>} 常用车辆列表
   */
  App.getVehicles = function () {
    return Array.isArray(state.vehicles) ? state.vehicles : [];
  };

  /**
   * 更新并持久化常用车辆列表。
   * @param {Array<{id: string, name: string}>} nextVehicles - 新的车辆列表
   * @returns {void}
   */
  App.setVehicles = function (nextVehicles) {
    state.vehicles = Array.isArray(nextVehicles) ? nextVehicles : [];
    App.Storage.saveVehicles(state.vehicles);
  };

  /**
   * 获取常用服务区/停车区列表（独立 localStorage 键 luzheng_service_areas）。
   * @returns {Array<{id: string, name: string, stake: string, direction: string}>} 服务区列表
   */
  App.getServiceAreas = function () {
    return Array.isArray(state.serviceAreas) ? state.serviceAreas : [];
  };

  /**
   * 更新并持久化常用服务区列表。
   * @param {Array<object>} nextAreas - 新的服务区列表
   * @returns {void}
   */
  App.setServiceAreas = function (nextAreas) {
    state.serviceAreas = Array.isArray(nextAreas) ? nextAreas : [];
    if (App.Storage && App.Storage.saveServiceAreas) {
      App.Storage.saveServiceAreas(state.serviceAreas);
    }
  };

  /**
   * 获取星期一至星期日固定日工作提醒（独立 localStorage 键 luzheng_weekday_reminders）。
   * @returns {Record<string, string[]>} 固定日提醒对象
   */
  App.getWeekdayReminders = function () {
    if (!state.weekdayReminders) {
      state.weekdayReminders = App.Storage.createEmptyWeekdayReminders();
    }
    return state.weekdayReminders;
  };

  /**
   * 更新并持久化星期一至星期日固定日工作提醒。
   * @param {Record<string, string[]>} nextMap - 新的固定日提醒对象
   * @returns {void}
   */
  App.setWeekdayReminders = function (nextMap) {
    state.weekdayReminders = nextMap;
    App.Storage.saveWeekdayReminders(nextMap);
  };

  /**
   * 切换主视图到指定模块并回到页面顶部。
   * @param {string} tabName - 模块键名（含底部 5 Tab 及 shift-stats）
   * @returns {void}
   */
  function isDutyGateLocked() {
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    if (!cfg || !cfg.dutyPhoneMode) {
      return false;
    }
    try {
      return global.localStorage.getItem("dutyStatus") !== "active";
    } catch (_) {
      return false;
    }
  }

  App.navigateTo = function (tabName) {
    if (!tabName) {
      return;
    }
    if (tabName !== "shift-stats" && isDutyGateLocked()) {
      App.UI.showToast("值班手机模式：请先完成接班并开始巡查后再使用其他功能", "warning");
      return;
    }
    if (tabName !== state.activeTab) {
      state.activeTab = tabName;
      App.renderCurrentTab();
    }
    global.scrollTo(0, 0);
  };

  /**
   * 持久化业务数据并刷新当前页面、紧急角标与备份提醒红点。
   * @returns {void}
   */
  App.commitData = function () {
    App.Storage.saveData(state.data);
    updateUrgentBadge();
    updateBackupReminderDot();
    App.renderCurrentTab();
  };

  /**
   * 判断本机是否已有实质业务数据（空表启动时不打扰用户弹备份红点）。
   * @param {object} d - 主业务数据
   * @returns {boolean} 是否有实质数据
   */
  function hasSubstantialData(d) {
    if (!d || typeof d !== "object") {
      return false;
    }
    return (
      (Array.isArray(d.issues) && d.issues.length > 0) ||
      (Array.isArray(d.shiftLogs) && d.shiftLogs.length > 0) ||
      (Array.isArray(d.compensations) && d.compensations.length > 0) ||
      (Array.isArray(d.contacts) && d.contacts.length > 0) ||
      (d.controlZone && Array.isArray(d.controlZone.records) && d.controlZone.records.length > 0) ||
      (d.routine && Array.isArray(d.routine.items) && d.routine.items.length > 0) ||
      (Array.isArray(d.studyDocs) && d.studyDocs.length > 0) ||
      (Array.isArray(d.underBridgeSites) && d.underBridgeSites.length > 0) ||
      (Array.isArray(d.constructionSites) && d.constructionSites.length > 0) ||
      (Array.isArray(d.serviceAreaLogs) && d.serviceAreaLogs.length > 0)
    );
  }

  /**
   * 计算当前备份提醒状态（超过 14 天未导出备份，或已有实质数据且从未导出过备份）。
   * @returns {{needRemind: boolean, daysSince: number | null, lastBackupAt: number, label: string}} 备份状态
   */
  function getBackupReminderStatus() {
    const lastAt = App.Storage && App.Storage.loadLastBackupAt ? App.Storage.loadLastBackupAt() : 0;
    const hasData = hasSubstantialData(state.data);
    if (!hasData) {
      return {
        needRemind: false,
        daysSince: null,
        lastBackupAt: lastAt,
        label: lastAt ? "上次备份：" + App.Utils.formatDateTime(new Date(lastAt)) : "当前为空表，录入数据后建议定期导出 JSON 备份"
      };
    }
    if (!lastAt) {
      return {
        needRemind: true,
        daysSince: null,
        lastBackupAt: 0,
        label: "已有本地业务数据但尚未导出过备份，建议立即导出 JSON 留存"
      };
    }
    const days = Math.floor((Date.now() - lastAt) / (24 * 60 * 60 * 1000));
    if (days >= BACKUP_REMINDER_DAYS) {
      return {
        needRemind: true,
        daysSince: days,
        lastBackupAt: lastAt,
        label: "距离上次备份已过去 " + days + " 天（" + App.Utils.formatDateOnly(new Date(lastAt)) + "），建议立即导出备份防数据丢失"
      };
    }
    return {
      needRemind: false,
      daysSince: days,
      lastBackupAt: lastAt,
      label: "上次备份：" + App.Utils.formatDateTime(new Date(lastAt)) + "（" + days + " 天前，状态良好）"
    };
  }

  /**
   * 同步更新顶部「备份/恢复」按钮的 14 天备份提醒小红点。
   * @returns {void}
   */
  function updateBackupReminderDot() {
    const dot = document.getElementById("backup-reminder-dot");
    const btn = document.getElementById("data-backup-btn");
    const st = getBackupReminderStatus();
    if (dot) {
      dot.hidden = !st.needRemind;
    }
    if (btn) {
      btn.title = st.needRemind ? "建议导出备份：" + st.label : "设置与数据备份";
    }
  }

  /**
   * 刷新底部“事件跟踪”Tab 上的预警角标数量（逾期 + 24小时内到期）。
   * @returns {void}
   */
  function updateUrgentBadge() {
    const badge = document.getElementById("nav-issues-badge");
    if (!badge || !App.Modules || !App.Modules.issues) {
      return;
    }
    const urgent = App.Modules.issues.getUrgentIssues(state.data.issues);
    const count = urgent.overdue.length + urgent.soon.length;
    if (count > 0) {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  /**
   * 获取当前页面（含子 Tab 与通讯稿灵感子视图）对应的右下角悬浮 + 按钮配置。
   * @returns {{label: string, action: Function}} FAB 标签与触发回调
   */
  function getActiveFabConfig() {
    const mod = App.Modules && App.Modules[state.activeTab];
    if (mod && typeof mod.getFabConfig === "function") {
      return mod.getFabConfig();
    }
    return {
      label: "新增事件",
      action: function () {
        if (App.Modules && App.Modules.issues) {
          App.Modules.issues.openIssueModal(null);
        }
      }
    };
  }

  /**
   * 同步更新右下角悬浮 + 按钮的 title 与 aria-label，避免切换页面后误操作。
   * @returns {void}
   */
  App.updateFabState = function () {
    const fab = document.getElementById("global-fab");
    if (!fab) {
      return;
    }
    const cfg = getActiveFabConfig();
    fab.setAttribute("aria-label", cfg.label);
    fab.setAttribute("title", cfg.label);
  };

  /**
   * 按当前选中的底部 Tab 渲染对应模块内容。
   * @returns {void}
   */
  App.renderCurrentTab = function () {
    const main = document.getElementById("main-content");
    const subtitle = document.getElementById("top-subtitle");
    if (!main) {
      return;
    }

    if (subtitle) {
      subtitle.textContent = TAB_SUBTITLES[state.activeTab] || "外业巡查与日常协同";
    }

    const dutyLocked = isDutyGateLocked();
    if (dutyLocked && state.activeTab !== "shift-stats") {
      state.activeTab = "shift-stats";
    }
    const navTabs = document.querySelectorAll(".nav-tab");
    navTabs.forEach(function (btn) {
      const active = btn.dataset.tab === state.activeTab;
      const lockedOther = dutyLocked && btn.dataset.tab !== "shift-stats";
      btn.classList.toggle("is-active", active);
      btn.style.opacity = lockedOther ? "0.4" : "";
      if (lockedOther) {
        btn.title = "值班手机模式：请先完成接班";
      } else {
        btn.removeAttribute("title");
      }
      if (active) {
        btn.setAttribute("aria-current", "page");
        if (typeof btn.scrollIntoView === "function") {
          btn.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
        }
      } else {
        btn.removeAttribute("aria-current");
      }
    });

    main.textContent = "";
    const mod = App.Modules && App.Modules[state.activeTab];
    if (mod && typeof mod.render === "function") {
      mod.render(main);
    }

    App.updateFabState();
  };

  /**
   * 打开顶部“数据备份与恢复”弹窗，支持导出全部数据为 JSON 及从 JSON 导入恢复。
   * @returns {void}
   */
  function openDataBackupModal(opts) {
    const body = document.createElement("div");
    body.className = "section-stack";

    // 顶部紧凑版本信息栏 + 可折叠更新记录
    const versionCard = document.createElement("div");
    versionCard.className = "card version-bar-card";
    const latestEntry = CHANGELOG[0] || { version: APP_VERSION, date: "" };

    const versionHead = document.createElement("div");
    versionHead.className = "version-bar-head";

    const versionLeft = document.createElement("div");
    versionLeft.className = "version-bar-left";
    const versionBadge = document.createElement("span");
    versionBadge.className = "version-badge";
    versionBadge.textContent = "当前版本：" + APP_VERSION;
    versionLeft.appendChild(versionBadge);
    if (latestEntry.date) {
      const versionDate = document.createElement("span");
      versionDate.className = "version-date";
      versionDate.textContent = latestEntry.date;
      versionLeft.appendChild(versionDate);
    }

    const changelogBtn = document.createElement("button");
    changelogBtn.type = "button";
    changelogBtn.className = "btn btn-sm btn-outline changelog-toggle-btn";
    changelogBtn.textContent = "更新记录 ▼";
    changelogBtn.setAttribute("aria-expanded", "false");

    versionHead.appendChild(versionLeft);
    versionHead.appendChild(changelogBtn);
    versionCard.appendChild(versionHead);

    const changelogPanel = document.createElement("div");
    changelogPanel.className = "changelog-panel";
    changelogPanel.hidden = true;
    changelogPanel.style.display = "none";

    CHANGELOG.forEach(function (entry, idx) {
      const itemEl = document.createElement("div");
      itemEl.className = "changelog-entry" + (idx === 0 ? " is-latest" : "");

      const entryHead = document.createElement("div");
      entryHead.className = "changelog-entry-head";
      const verSpan = document.createElement("strong");
      verSpan.className = "changelog-entry-ver";
      verSpan.textContent = entry.version;
      entryHead.appendChild(verSpan);
      if (idx === 0) {
        const latestTag = document.createElement("span");
        latestTag.className = "changelog-latest-badge";
        latestTag.textContent = "最新";
        entryHead.appendChild(latestTag);
      }
      if (entry.type === "major" || entry.type === "minor") {
        const typeTag = document.createElement("span");
        typeTag.className = "changelog-type-badge " + (entry.type === "major" ? "is-major" : "is-minor");
        typeTag.textContent = entry.type === "major" ? "大版本" : "小版本";
        entryHead.appendChild(typeTag);
      }
      if (entry.date) {
        const dateSpan = document.createElement("span");
        dateSpan.className = "changelog-entry-date";
        dateSpan.textContent = entry.date;
        entryHead.appendChild(dateSpan);
      }
      itemEl.appendChild(entryHead);

      if (Array.isArray(entry.items) && entry.items.length > 0) {
        const ul = document.createElement("ul");
        ul.className = "changelog-list";
        entry.items.forEach(function (txt) {
          const li = document.createElement("li");
          li.textContent = txt;
          ul.appendChild(li);
        });
        itemEl.appendChild(ul);
      }
      changelogPanel.appendChild(itemEl);
    });

    let changelogExpanded = Boolean(opts && opts.expandChangelog);
    changelogPanel.hidden = !changelogExpanded;
    changelogPanel.style.display = changelogExpanded ? "flex" : "none";
    changelogBtn.textContent = changelogExpanded ? "收起 ▲" : "更新记录 ▼";
    changelogBtn.setAttribute("aria-expanded", changelogExpanded ? "true" : "false");
    changelogBtn.addEventListener("click", function () {
      changelogExpanded = !changelogExpanded;
      changelogPanel.hidden = !changelogExpanded;
      changelogPanel.style.display = changelogExpanded ? "flex" : "none";
      changelogBtn.textContent = changelogExpanded ? "收起 ▲" : "更新记录 ▼";
      changelogBtn.setAttribute("aria-expanded", changelogExpanded ? "true" : "false");
    });

    versionCard.appendChild(changelogPanel);
    body.appendChild(versionCard);

    const infoCard = document.createElement("div");
    infoCard.className = "card";
    const d = state.data;
    const rem = App.getShiftReminders();
    const totalReminders = rem.morning.length + rem.middle.length + rem.night.length;
    const routineItems = Array.isArray(d.routine.items) ? d.routine.items : [];
    const dailyCount = routineItems.filter(function (x) {
      return x && x.cycle === "daily";
    }).length;
    const weeklyCount = routineItems.filter(function (x) {
      return x && x.cycle === "weekly";
    }).length;
    const monthlyCount = routineItems.filter(function (x) {
      return x && x.cycle === "monthly";
    }).length;
    const summaryLines = [
      "事件跟踪：" + d.issues.length + " 条（快捷标签 " + state.quickTags.length + " 个）",
      "赔补偿记录：" + d.compensations.length + " 条（已记单价 " + d.priceMemory.length + " 项）",
      "建控区台账：巡查点位 " +
        (d.controlZone.records || []).length +
        " 条 / 村委负责人 " +
        d.controlZone.villages.length +
        " 位",
      "固定工作清单：" +
        routineItems.length +
        " 项（每日 " +
        dailyCount +
        " / 每周 " +
        weeklyCount +
        " / 每月 " +
        monthlyCount +
        "）",
      "协作联系人：" + d.contacts.length + " 位",
      "当班情况：" + (d.shiftLogs || []).length + " 条（班次提醒 " + totalReminders + " 条 · 常用车辆 " + App.getVehicles().length + " 台）",
      "施工与服务区：施工点 " +
        (d.constructionSites || []).length +
        " 处 / 服务区记录 " +
        (d.serviceAreaLogs || []).length +
        " 条（常用站区 " +
        App.getServiceAreas().length +
        " 个）",
      "桥下空间台账：" + (d.underBridgeSites || []).length + " 座",
      "路政文件学习：" + (d.studyDocs || []).length + " 份",
      "通讯稿灵感：" + (d.newsIdeas || []).length + " 条"
    ];
    const infoDetails = document.createElement("details");
    infoDetails.className = "issue-collapse-filter";
    const infoSummary = document.createElement("summary");
    infoSummary.textContent =
      "本机数据概览（事件 " +
      d.issues.length +
      " · 固定工作 " +
      routineItems.length +
      " · 施工 " +
      (d.constructionSites || []).length +
      " · 文件 " +
      (d.studyDocs || []).length +
      "）";
    infoDetails.appendChild(infoSummary);

    const p = document.createElement("p");
    p.className = "card-note";
    p.style.marginTop = "8px";
    p.style.marginBottom = "0";
    p.style.whiteSpace = "pre-line";
    p.textContent = summaryLines.join("\n");
    infoDetails.appendChild(p);
    infoCard.appendChild(infoDetails);
    body.appendChild(infoCard);

    // 中队与路段自定义设置入口（让一/二/三中队各自设置路段限速、辖区、车辆、路线、服务区等）
    const squadCard = document.createElement("div");
    squadCard.className = "card";
    const sCfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : { squadName: "", speedLimit: 120, jurisdictionMin: "K2658+639", jurisdictionMax: "K2706+000" };
    const squadTitle = document.createElement("h3");
    squadTitle.className = "card-title";
    squadTitle.style.marginBottom = "4px";
    squadTitle.textContent = "中队与路段自定义设置";
    const squadSub = document.createElement("p");
    squadSub.className = "text-muted";
    squadSub.style.margin = "0 0 10px";
    squadSub.textContent =
      (sCfg.squadName ? sCfg.squadName + " · " : "") +
      "限速 " +
      (sCfg.speedLimit || 120) +
      " km/h · " +
      sCfg.jurisdictionMin +
      " ～ " +
      sCfg.jurisdictionMax;
    const squadBtn = document.createElement("button");
    squadBtn.type = "button";
    squadBtn.className = "btn btn-secondary btn-block";
    squadBtn.textContent = "打开中队与路段设置";
    squadBtn.addEventListener("click", function () {
      const ss = App.Modules && App.Modules["squad-settings"];
      if (ss && typeof ss.openSquadSettingsModal === "function") {
        ss.openSquadSettingsModal();
      }
    });
    const squadDashboardBtn = document.createElement("button");
    squadDashboardBtn.type = "button";
    squadDashboardBtn.className = "btn btn-outline btn-block";
    squadDashboardBtn.style.marginTop = "8px";
    squadDashboardBtn.textContent = "多中队数据合并看板（大队汇总）";
    squadDashboardBtn.addEventListener("click", function () {
      const sd = App.Modules && App.Modules["squad-dashboard"];
      if (sd && typeof sd.openSquadDashboardModal === "function") {
        sd.openSquadDashboardModal();
      }
    });
    squadCard.appendChild(squadTitle);
    squadCard.appendChild(squadSub);
    squadCard.appendChild(squadBtn);
    squadCard.appendChild(squadDashboardBtn);
    body.appendChild(squadCard);

    // 定期备份状态提示条（超过 14 天或从未备份时高亮提示）
    const backupStatus = getBackupReminderStatus();
    const backupNotice = document.createElement("div");
    backupNotice.className = backupStatus.needRemind ? "alert-banner is-warning" : "backup-status-ok";
    backupNotice.textContent = backupStatus.label;
    body.appendChild(backupNotice);

    // 按模块选择导出范围（全部 / 事件跟踪 / 当班情况 / 通讯录）
    let exportScope = "all";
    const cLocalCountObj = readLocalJsonSafe("luzheng_company_contacts_local_v1");
    const cLocalCount = cLocalCountObj && Array.isArray(cLocalCountObj.members) ? cLocalCountObj.members.length : 0;
    const issuesCount = Array.isArray(state.data.issues) ? state.data.issues.length : 0;
    const shiftCount =
      (Array.isArray(state.data.shiftHistory) ? state.data.shiftHistory.length : 0) +
      (Array.isArray(state.data.constructionSites) ? state.data.constructionSites.length : 0) +
      (Array.isArray(state.data.compensations) ? state.data.compensations.length : 0);
    const contactsCount = (Array.isArray(state.data.contacts) ? state.data.contacts.length : 0) + cLocalCount;

    const EXPORT_SCOPES = [
      { key: "all", label: "全部数据", btnText: "导出全部数据为 JSON", fileTag: "备份" },
      { key: "issues", label: "事件跟踪" + (issuesCount > 0 ? " (" + issuesCount + ")" : ""), btnText: "仅导出「事件跟踪」为 JSON", fileTag: "事件跟踪" },
      { key: "shift", label: "当班情况" + (shiftCount > 0 ? " (" + shiftCount + ")" : ""), btnText: "仅导出「当班情况」为 JSON", fileTag: "当班情况" },
      { key: "contacts", label: "通讯录" + (contactsCount > 0 ? " (" + contactsCount + ")" : ""), btnText: "仅导出「通讯录」为 JSON", fileTag: "通讯录" }
    ];

    const scopeWrap = document.createElement("div");
    scopeWrap.style.display = "flex";
    scopeWrap.style.flexWrap = "wrap";
    scopeWrap.style.gap = "6px";
    scopeWrap.style.alignItems = "center";

    const scopeLabel = document.createElement("span");
    scopeLabel.className = "text-muted";
    scopeLabel.style.fontSize = "12px";
    scopeLabel.style.fontWeight = "600";
    scopeLabel.style.width = "100%";
    scopeLabel.textContent = "选择导出范围：";
    scopeWrap.appendChild(scopeLabel);

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn btn-primary btn-block";
    exportBtn.textContent = EXPORT_SCOPES[0].btnText;

    function renderScopePills() {
      Array.from(scopeWrap.querySelectorAll("button[data-scope]")).forEach(function (b) {
        b.remove();
      });
      EXPORT_SCOPES.forEach(function (sc) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.scope = sc.key;
        b.className = "btn btn-sm " + (exportScope === sc.key ? "btn-primary" : "btn-outline");
        b.style.flex = "1";
        b.style.minWidth = "72px";
        b.textContent = sc.label;
        b.addEventListener("click", function () {
          exportScope = sc.key;
          exportBtn.textContent = sc.btnText;
          renderScopePills();
        });
        scopeWrap.appendChild(b);
      });
    }
    renderScopePills();

    function readLocalJsonSafe(key) {
      try {
        const raw = global.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }

    exportBtn.addEventListener("click", function () {
      const scMeta = EXPORT_SCOPES.find(function (x) { return x.key === exportScope; }) || EXPORT_SCOPES[0];
      let payload;
      if (exportScope === "all") {
        payload = App.Storage.buildBackupPayload(
          state.data,
          state.quickTags,
          App.getShiftReminders(),
          App.getVehicles(),
          App.getWeekdayReminders(),
          App.getServiceAreas()
        );
        payload.exportScope = "all";
        const cLocal = readLocalJsonSafe("luzheng_company_contacts_local_v1");
        const cOver = readLocalJsonSafe("luzheng_company_contact_overrides_v1");
        const cTeams = readLocalJsonSafe("luzheng_team_groups_v1");
        if (cLocal || cOver || cTeams) {
          payload.contactsExtras = {
            companyContactsLocal: cLocal,
            companyContactOverrides: cOver,
            teamGroups: cTeams
          };
        }
      } else {
        const emptyData = App.Storage.createEmptyData();
        if (exportScope === "issues") {
          emptyData.issues = Array.isArray(state.data.issues) ? state.data.issues : [];
          payload = {
            app: "luzheng-workbench",
            version: 1,
            exportScope: "issues",
            exportedAt: new Date().toISOString(),
            data: emptyData,
            quickTags: state.quickTags || []
          };
        } else if (exportScope === "shift") {
          emptyData.shiftHistory = Array.isArray(state.data.shiftHistory) ? state.data.shiftHistory : [];
          emptyData.shiftLogs = Array.isArray(state.data.shiftLogs) ? state.data.shiftLogs : [];
          emptyData.constructionSites = Array.isArray(state.data.constructionSites) ? state.data.constructionSites : [];
          emptyData.serviceAreaLogs = Array.isArray(state.data.serviceAreaLogs) ? state.data.serviceAreaLogs : [];
          emptyData.compensations = Array.isArray(state.data.compensations) ? state.data.compensations : [];
          emptyData.priceMemory = Array.isArray(state.data.priceMemory) ? state.data.priceMemory : [];
          emptyData.lastCompensationPlate = state.data.lastCompensationPlate || "";
          emptyData.vehicleMemory = Array.isArray(state.data.vehicleMemory) ? state.data.vehicleMemory : [];
          emptyData.tunnelChecks = Array.isArray(state.data.tunnelChecks) ? state.data.tunnelChecks : [];
          emptyData.newsIdeas = Array.isArray(state.data.newsIdeas) ? state.data.newsIdeas : [];
          payload = {
            app: "luzheng-workbench",
            version: 1,
            exportScope: "shift",
            exportedAt: new Date().toISOString(),
            data: emptyData,
            shiftReminders: App.getShiftReminders(),
            vehicles: App.getVehicles(),
            serviceAreas: App.getServiceAreas(),
            compQuickTags: App.Storage.loadCompQuickTags ? App.Storage.loadCompQuickTags() : []
          };
        } else {
          // contacts
          emptyData.contacts = Array.isArray(state.data.contacts) ? state.data.contacts : [];
          emptyData.contactCategories = Array.isArray(state.data.contactCategories) ? state.data.contactCategories : [];
          payload = {
            app: "luzheng-workbench",
            version: 1,
            exportScope: "contacts",
            exportedAt: new Date().toISOString(),
            data: emptyData,
            contactsExtras: {
              companyContactsLocal: readLocalJsonSafe("luzheng_company_contacts_local_v1"),
              companyContactOverrides: readLocalJsonSafe("luzheng_company_contact_overrides_v1"),
              teamGroups: readLocalJsonSafe("luzheng_team_groups_v1")
            }
          };
        }
      }
      const filename = "路政工作台-" + scMeta.fileTag + "-" + App.Utils.formatDateOnly(new Date()) + ".json";
      App.Utils.triggerBlobDownload(JSON.stringify(payload, null, 2), filename, "application/json;charset=utf-8");
      if (exportScope === "all" && App.Storage && App.Storage.saveLastBackupAt) {
        App.Storage.saveLastBackupAt(Date.now());
      }
      updateBackupReminderDot();
      const latestSt = getBackupReminderStatus();
      backupNotice.className = latestSt.needRemind ? "alert-banner is-warning" : "backup-status-ok";
      backupNotice.textContent = latestSt.label;
      App.UI.showToast("已导出「" + scMeta.label + "」JSON 文件", "success");
    });

    const importModeGroup = document.createElement("div");
    importModeGroup.className = "backup-mode-group";
    importModeGroup.setAttribute("role", "radiogroup");
    importModeGroup.setAttribute("aria-label", "导入恢复模式");

    let importMode = "merge"; // 默认增量合并恢复
    const modeOptions = [
      { value: "merge", label: "增量合并恢复（推荐，默认）", hint: "仅新增缺失项、保留较新修改，不删除本地多出的记录" },
      { value: "overwrite", label: "全量覆盖恢复", hint: "清空并替换当前全部本地数据（需二次确认）" }
    ];
    modeOptions.forEach(function (opt) {
      const lbl = document.createElement("label");
      lbl.className = "backup-mode-option" + (opt.value === importMode ? " is-selected" : "");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "backup-import-mode";
      radio.value = opt.value;
      radio.checked = opt.value === importMode;
      const textWrap = document.createElement("div");
      textWrap.className = "backup-mode-text";
      const mainLine = document.createElement("strong");
      mainLine.textContent = opt.label;
      const subLine = document.createElement("span");
      subLine.textContent = opt.hint;
      textWrap.appendChild(mainLine);
      textWrap.appendChild(subLine);
      lbl.appendChild(radio);
      lbl.appendChild(textWrap);
      radio.addEventListener("change", function () {
        if (!radio.checked) return;
        importMode = opt.value;
        Array.from(importModeGroup.querySelectorAll(".backup-mode-option")).forEach(function (el) {
          el.classList.remove("is-selected");
        });
        lbl.classList.add("is-selected");
      });
      importModeGroup.appendChild(lbl);
    });

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn btn-secondary btn-block";
    importBtn.textContent = "从 JSON 导入恢复";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "说明：JSON 备份仅导出纯文字数据（体积小、秒导出），建议定期备份至手机或电脑。";

    body.appendChild(scopeWrap);
    body.appendChild(exportBtn);
    body.appendChild(importModeGroup);
    body.appendChild(importBtn);
    body.appendChild(tip);

    // 本地图片存储空间估算与已闭环清理区
    const imgCard = document.createElement("div");
    imgCard.className = "card";
    const imgTitle = document.createElement("h3");
    imgTitle.className = "card-title";
    imgTitle.style.marginBottom = "6px";
    imgTitle.textContent = "本地图片存储（IndexedDB）";
    imgCard.appendChild(imgTitle);

    const imgStatsEl = document.createElement("p");
    imgStatsEl.className = "card-note";
    imgStatsEl.style.marginTop = "0";
    imgStatsEl.textContent = "正在统计本机图片占用空间...";
    imgCard.appendChild(imgStatsEl);

    const imgNotice = document.createElement("p");
    imgNotice.className = "text-muted";
    imgNotice.style.margin = "6px 0 10px";
    imgNotice.textContent =
      "提示：图片存储在当前设备 IndexedDB 中，清理浏览器数据或换手机前请先保存重要原图。";
    imgCard.appendChild(imgNotice);

    const cleanClosedBtn = document.createElement("button");
    cleanClosedBtn.type = "button";
    cleanClosedBtn.className = "btn btn-outline btn-block";
    cleanClosedBtn.textContent = "清空已闭环记录的图片";
    imgCard.appendChild(cleanClosedBtn);

    function refreshImageStorageStats() {
      if (!App.ImageStore) {
        imgStatsEl.textContent = "图片存储模块未加载。";
        return;
      }
      Promise.all([App.ImageStore.getImageStats(), App.ImageStore.getStorageEstimate()]).then(function (results) {
        const imgStat = results[0] || { count: 0, totalBytes: 0 };
        const est = results[1] || { usage: 0, quota: 0, persisted: false, supported: false };
        const lines = [
          "本机已存现场照片：" + imgStat.count + " 张（约 " + App.ImageStore.formatBytes(imgStat.totalBytes) + "）"
        ];
        if (est.supported) {
          lines.push(
            "浏览器存储占用估算：" +
              App.ImageStore.formatBytes(est.usage) +
              (est.quota > 0 ? " / 可用配额 " + App.ImageStore.formatBytes(est.quota) : "")
          );
          lines.push("持久化存储保护：" + (est.persisted ? "已开启" : "系统自动管理"));
        }
        imgStatsEl.textContent = lines.join("\n");
      });
    }

    cleanClosedBtn.addEventListener("click", function () {
      const closedIssues = (state.data.issues || []).filter(function (item) {
        return (
          item &&
          (item.status === "已闭环" || item.status === "已销号") &&
          Array.isArray(item.imageIds) &&
          item.imageIds.length > 0
        );
      });
      if (closedIssues.length === 0) {
        App.UI.showToast("当前没有需要清理的已闭环记录图片", "info");
        return;
      }
      const idsToDelete = [];
      closedIssues.forEach(function (item) {
        item.imageIds.forEach(function (id) {
          if (idsToDelete.indexOf(id) === -1) {
            idsToDelete.push(id);
          }
        });
      });

      App.UI.confirmDialog(
        "清空已闭环记录的图片",
        "将从本机删除 " +
          closedIssues.length +
          " 条已闭环事件关联的 " +
          idsToDelete.length +
          " 张现场照片（文字记录不受影响），是否继续？",
        { confirmText: "确认清理", danger: true }
      ).then(function (confirmed) {
        if (!confirmed) {
          return;
        }
        const delPromise = App.ImageStore ? App.ImageStore.deleteImages(idsToDelete) : Promise.resolve(0);
        delPromise.then(function () {
          closedIssues.forEach(function (item) {
            item.imageIds = [];
          });
          App.commitData();
          refreshImageStorageStats();
          App.UI.showToast("已清理 " + idsToDelete.length + " 张已闭环记录照片", "success");
        });
      });
    });

    refreshImageStorageStats();
    body.appendChild(imgCard);

    // 手机安装为桌面 App（PWA）指引区
    const pwaCard = document.createElement("div");
    pwaCard.className = "card";
    const pwaTitle = document.createElement("h3");
    pwaTitle.className = "card-title";
    pwaTitle.style.marginBottom = "6px";
    pwaTitle.textContent = "手机桌面安装（支持离线使用）";
    pwaCard.appendChild(pwaTitle);

    if (state.deferredInstallPrompt) {
      const installBtn = document.createElement("button");
      installBtn.type = "button";
      installBtn.className = "btn btn-primary btn-block";
      installBtn.style.marginBottom = "8px";
      installBtn.textContent = "一键安装到手机桌面";
      installBtn.addEventListener("click", function () {
        const promptEvent = state.deferredInstallPrompt;
        state.deferredInstallPrompt = null;
        promptEvent.prompt();
        promptEvent.userChoice.then(function () {
          close();
        });
      });
      pwaCard.appendChild(installBtn);
    }

    const pwaGuide = document.createElement("p");
    pwaGuide.className = "card-note";
    pwaGuide.style.marginTop = "0";
    pwaGuide.textContent =
      "• 苹果手机（Safari）：点击底部“分享”按钮 → 选择“添加到主屏幕”。\n" +
      "• 安卓手机（Chrome/Edge/系统浏览器）：点击右上角菜单 → 选择“添加到主屏幕”或“安装应用”。\n" +
      "• 离线生效前提：通过 HTTPS 网址或局域网 HTTP 首次打开后，页面与两份赔偿标准将自动缓存在本机。";
    pwaCard.appendChild(pwaGuide);

    const updateBtn = document.createElement("button");
    updateBtn.type = "button";
    updateBtn.className = "btn btn-outline btn-block";
    updateBtn.style.marginTop = "10px";
    updateBtn.textContent = "检查更新并刷新缓存";
    updateBtn.addEventListener("click", function () {
      forceCheckUpdate();
    });
    pwaCard.appendChild(updateBtn);
    body.appendChild(pwaCard);

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-outline";
    footer.textContent = "关闭";

    const close = App.UI.openModal({
      title: "设置",
      bodyEl: body,
      footerEl: footer
    });

    importBtn.addEventListener("click", function () {
      const fileInput = document.getElementById("json-import-input");
      if (!fileInput) {
        return;
      }
      fileInput.value = "";
      fileInput.onchange = function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) {
          return;
        }
        const reader = new FileReader();
        reader.onload = function () {
          try {
            const rawText = String(reader.result || "");
            let rawObj = null;
            try { rawObj = JSON.parse(rawText); } catch (_) {}
            const parsed = App.Storage.parseBackupPayload(rawText);
            const restoreContactsExtras = function () {
              const ex = rawObj && rawObj.contactsExtras;
              if (!ex || typeof ex !== "object") return;
              try {
                if (ex.companyContactsLocal && typeof ex.companyContactsLocal === "object") {
                  global.localStorage.setItem("luzheng_company_contacts_local_v1", JSON.stringify(ex.companyContactsLocal));
                }
                if (ex.companyContactOverrides && typeof ex.companyContactOverrides === "object") {
                  global.localStorage.setItem("luzheng_company_contact_overrides_v1", JSON.stringify(ex.companyContactOverrides));
                }
                if (Array.isArray(ex.teamGroups) && ex.teamGroups.length > 0) {
                  global.localStorage.setItem("luzheng_team_groups_v1", JSON.stringify(ex.teamGroups));
                }
              } catch (_) {}
            };
            if (importMode === "merge" && typeof App.Storage.mergeBackupPayload === "function") {
              const merged = App.Storage.mergeBackupPayload(
                {
                  data: state.data,
                  quickTags: state.quickTags,
                  shiftReminders: state.shiftReminders,
                  vehicles: state.vehicles,
                  serviceAreas: state.serviceAreas,
                  weekdayReminders: state.weekdayReminders,
                  compQuickTags: App.Storage.loadCompQuickTags ? App.Storage.loadCompQuickTags() : [],
                  squadSettings: App.Storage.loadSquadSettings ? App.Storage.loadSquadSettings() : null
                },
                parsed
              );
              state.data = merged.data;
              state.quickTags = merged.quickTags;
              state.shiftReminders = merged.shiftReminders;
              state.vehicles = merged.vehicles || [];
              state.serviceAreas = merged.serviceAreas || [];
              state.weekdayReminders = merged.weekdayReminders || App.Storage.createEmptyWeekdayReminders();
              App.Storage.saveData(state.data);
              App.Storage.saveQuickTags(state.quickTags);
              App.Storage.saveShiftReminders(state.shiftReminders);
              App.Storage.saveVehicles(state.vehicles);
              if (App.Storage.saveServiceAreas) {
                App.Storage.saveServiceAreas(state.serviceAreas);
              }
              if (App.Storage.saveCompQuickTags && Array.isArray(merged.compQuickTags)) {
                App.Storage.saveCompQuickTags(merged.compQuickTags);
              }
              if (App.Storage.saveSquadSettings && merged.squadSettings) {
                App.Storage.saveSquadSettings(merged.squadSettings);
              }
              App.Storage.saveWeekdayReminders(state.weekdayReminders);
              restoreContactsExtras();
              updateUrgentBadge();
              updateBackupReminderDot();
              App.renderCurrentTab();
              close();
              const st = merged.stats || { added: 0, updated: 0, skipped: 0 };
              App.UI.showToast(
                "增量恢复完成：新增 " + st.added + " 条、跳过重复 " + st.skipped + " 条、更新 " + st.updated + " 条",
                "success"
              );
              return;
            }
            App.UI.confirmDialog(
              "确认全量覆盖恢复",
              (rawObj && rawObj.exportScope && rawObj.exportScope !== "all"
                ? "检测到该文件为单模块导出包，建议改用「增量合并恢复」。全量覆盖将清空当前全部本地数据，是否继续？"
                : "全量覆盖将清空当前全部本地数据并替换为所选 JSON 文件内容，是否继续？"),
              { confirmText: "确认覆盖恢复", danger: true }
            ).then(function (confirmed) {
              if (!confirmed) {
                return;
              }
              state.data = parsed.data;
              state.quickTags = parsed.quickTags;
              state.shiftReminders = parsed.shiftReminders;
              state.vehicles = parsed.vehicles || [];
              state.serviceAreas = parsed.serviceAreas || [];
              state.weekdayReminders = parsed.weekdayReminders || App.Storage.createEmptyWeekdayReminders();
              App.Storage.saveData(state.data);
              App.Storage.saveQuickTags(state.quickTags);
              App.Storage.saveShiftReminders(state.shiftReminders);
              App.Storage.saveVehicles(state.vehicles);
              if (App.Storage.saveServiceAreas) {
                App.Storage.saveServiceAreas(state.serviceAreas);
              }
              if (App.Storage.saveCompQuickTags && Array.isArray(parsed.compQuickTags)) {
                App.Storage.saveCompQuickTags(parsed.compQuickTags);
              }
              if (App.Storage.saveSquadSettings && parsed.squadSettings) {
                App.Storage.saveSquadSettings(parsed.squadSettings);
              }
              restoreContactsExtras();
              App.Storage.saveWeekdayReminders(state.weekdayReminders);
              updateUrgentBadge();
              updateBackupReminderDot();
              App.renderCurrentTab();
              close();
              App.UI.showToast("已成功从 JSON 全量覆盖恢复全部数据", "success");
            });
          } catch (error) {
            console.error("[luzheng-import] 解析备份文件失败:", error);
            App.UI.showToast("导入失败：JSON 文件格式无效或已损坏", "error");
          }
        };
        reader.onerror = function () {
          App.UI.showToast("读取本地文件失败，请重试", "error");
        };
        reader.readAsText(file, "utf-8");
      };
      fileInput.click();
    });

    footer.addEventListener("click", close);
  }

  /**
   * 绑定全局导航、悬浮 + 按钮、备份入口及定时刷新器。
   * @returns {void}
   */
  function bindGlobalEvents() {
    const navTabs = document.querySelectorAll(".nav-tab");
    navTabs.forEach(function (btn) {
      btn.addEventListener("click", function () {
        App.navigateTo(btn.dataset.tab);
      });
    });

    const fab = document.getElementById("global-fab");
    if (fab) {
      fab.addEventListener("click", function () {
        const cfg = getActiveFabConfig();
        if (cfg && typeof cfg.action === "function") {
          cfg.action();
        }
      });
    }

    const themeBtn = document.getElementById("theme-toggle-btn");
    if (themeBtn) {
      themeBtn.addEventListener("click", cycleThemeMode);
    }

    // 点击顶部「路政工作台」标题返回默认首页（当班情况），已在首页时平滑回顶
    const brandHomeBtn = document.getElementById("brand-home-btn");
    if (brandHomeBtn) {
      brandHomeBtn.addEventListener("click", function () {
        if (state.activeTab !== "shift-stats") {
          App.navigateTo("shift-stats");
        } else if (typeof global.scrollTo === "function") {
          global.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    }

    // 桌面端鼠标悬停实现 macOS Dock 磁吸放大效果；手机/触屏端不挂载悬停监听，防误触
    const bottomNavForDock = document.querySelector(".bottom-nav");
    const isFineHoverDevice =
      typeof global.matchMedia === "function" &&
      global.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (bottomNavForDock && isFineHoverDevice) {
      const dockTabs = Array.from(bottomNavForDock.querySelectorAll(".nav-tab"));
      function clearDockClasses() {
        dockTabs.forEach(function (t) {
          t.classList.remove("is-dock-hover", "is-dock-neighbor");
        });
      }
      dockTabs.forEach(function (tab, idx) {
        tab.addEventListener("mouseenter", function () {
          clearDockClasses();
          tab.classList.add("is-dock-hover");
          if (dockTabs[idx - 1]) {
            dockTabs[idx - 1].classList.add("is-dock-neighbor");
          }
          if (dockTabs[idx + 1]) {
            dockTabs[idx + 1].classList.add("is-dock-neighbor");
          }
        });
      });
      bottomNavForDock.addEventListener("mouseleave", clearDockClasses);
    }

    const backupBtn = document.getElementById("data-backup-btn");
    if (backupBtn) {
      backupBtn.addEventListener("click", openDataBackupModal);
    }

    const alertClose = document.getElementById("global-alert-close");
    if (alertClose) {
      alertClose.addEventListener("click", App.UI.hideGlobalAlert);
    }

    // 多标签页打开时同步最新本地数据
    global.addEventListener("storage", function (event) {
      if (event.key === THEME_MODE_KEY) {
        state.themeMode = loadThemeMode();
        applyTheme();
      }
      if (
        event.key === App.Storage.DATA_KEY ||
        event.key === App.Storage.QUICK_TAGS_KEY ||
        event.key === App.Storage.SHIFT_REMINDERS_KEY ||
        event.key === App.Storage.VEHICLES_KEY ||
        event.key === App.Storage.SERVICE_AREAS_KEY ||
        event.key === App.Storage.WEEKDAY_REMINDERS_KEY
      ) {
        state.themeMode = loadThemeMode();
        applyTheme();
        state.data = App.Storage.loadData();
        state.quickTags = App.Storage.loadQuickTags();
        state.shiftReminders = App.Storage.loadShiftReminders();
        state.vehicles = App.Storage.loadVehicles();
        state.serviceAreas = App.Storage.loadServiceAreas ? App.Storage.loadServiceAreas() : [];
        state.weekdayReminders = App.Storage.loadWeekdayReminders();
        updateUrgentBadge();
        updateBackupReminderDot();
        App.renderCurrentTab();
      }
    });

    // 每分钟刷新一次逾期时长、角标、自动深色主题及固定工作跨周期自动重置，弹窗打开时不打断用户输入
    global.setInterval(function () {
      applyTheme();
      updateUrgentBadge();
      const modalRoot = document.getElementById("modal-root");
      const hasOpenModal = modalRoot && modalRoot.children.length > 0;
      const routineMod = App.Modules && App.Modules.routine;
      let routineReset = [];
      if (routineMod && typeof routineMod.checkAndResetCycles === "function") {
        routineReset = routineMod.checkAndResetCycles({ silent: state.activeTab !== "routine" });
      }
      if (!hasOpenModal && (state.activeTab === "issues" || (state.activeTab === "routine" && routineReset.length > 0))) {
        App.renderCurrentTab();
      }
    }, 60 * 1000);

    // 手机从后台切回前台时检查自动深色主题与固定工作是否跨日/跨周/跨月
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") {
        return;
      }
      applyTheme();
      const routineMod = App.Modules && App.Modules.routine;
      if (routineMod && typeof routineMod.checkAndResetCycles === "function") {
        const resetCycles = routineMod.checkAndResetCycles({ silent: state.activeTab !== "routine" });
        const modalRoot = document.getElementById("modal-root");
        const hasOpenModal = modalRoot && modalRoot.children.length > 0;
        if (resetCycles.length > 0 && state.activeTab === "routine" && !hasOpenModal) {
          App.renderCurrentTab();
        }
      }
    });
  }

  /**
   * 手动检查 Service Worker 更新并清理旧缓存后重载，解决极端情况下手机卡旧版的问题。
   * @returns {void}
   */
  function forceCheckUpdate() {
    if (!("serviceWorker" in navigator)) {
      global.location.reload();
      return;
    }
    const protocol = global.location && global.location.protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      global.location.reload();
      return;
    }
    App.UI.showToast("正在检查最新版本...", "info");
    navigator.serviceWorker
      .getRegistration()
      .then(function (reg) {
        if (reg) {
          return reg.update();
        }
        return null;
      })
      .then(function () {
        if (global.caches && typeof global.caches.keys === "function") {
          return global.caches.keys().then(function (keys) {
            return Promise.all(
              keys.map(function (k) {
                return global.caches.delete(k);
              })
            );
          });
        }
        return null;
      })
      .then(function () {
        global.location.reload();
      })
      .catch(function (error) {
        console.error("[luzheng-pwa] 手动刷新缓存失败:", error);
        App.UI.showToast("当前可能处于离线状态，暂无法拉取更新", "warning");
      });
  }

  /**
   * 在 http/https 环境下注册 Service Worker，实现手机端离线缓存与平滑自动更新。
   * 本地 file:// 直接双击打开时自动跳过，避免控制台报错。
   * @returns {void}
   */
  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const protocol = global.location && global.location.protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      return;
    }

    let hasReloadedForUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (hasReloadedForUpdate) {
        return;
      }
      hasReloadedForUpdate = true;
      App.UI.showToast("检测到新版本，正在自动更新...", "info");
      global.setTimeout(function () {
        global.location.reload();
      }, 400);
    });

    navigator.serviceWorker
      .register("./sw.js", { updateViaCache: "none" })
      .then(function (registration) {
        // 手机从后台切回前台时主动检查一次是否有新版本发布
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") {
            registration.update().catch(function () {});
          }
        });
      })
      .catch(function (error) {
        console.error("[luzheng-pwa] Service Worker 注册失败:", error);
      });
  }

  /**
   * 仅在大版本（major: true）升级且并非全新设备首次打开时，弹出一次 What's New 更新提醒。
   * @returns {void}
   */
  function maybeShowWhatsNewModal() {
    let lastSeen = "";
    try {
      lastSeen = String(global.localStorage.getItem(LAST_SEEN_VERSION_KEY) || "").trim();
    } catch (_) {
      return;
    }

    // 全新设备首次打开：静默写入当前版本号，不弹更新窗
    if (!lastSeen) {
      try {
        global.localStorage.setItem(LAST_SEEN_VERSION_KEY, APP_VERSION);
      } catch (_) {}
      return;
    }

    if (lastSeen === APP_VERSION) {
      return;
    }

    const curEntry = CHANGELOG.find(function (item) {
      return item && item.version === APP_VERSION;
    });
    if (!curEntry || !(curEntry.major === true || curEntry.type === "major")) {
      return;
    }

    function markSeen() {
      try {
        global.localStorage.setItem(LAST_SEEN_VERSION_KEY, APP_VERSION);
      } catch (_) {}
    }

    const body = document.createElement("div");
    body.className = "section-stack";

    const card = document.createElement("div");
    card.className = "changelog-entry is-latest";
    card.style.margin = "0";

    const ul = document.createElement("ul");
    ul.className = "changelog-list";
    ul.style.fontSize = "13.5px";
    (Array.isArray(curEntry.items) ? curEntry.items.slice(0, 5) : []).forEach(function (txt) {
      const li = document.createElement("li");
      li.textContent = txt;
      ul.appendChild(li);
    });
    card.appendChild(ul);
    body.appendChild(card);

    const hint = document.createElement("p");
    hint.className = "text-muted";
    hint.style.margin = "0";
    hint.style.fontSize = "12px";
    hint.textContent = "后续可在右上角「备份/恢复 → 更新记录」中随时回看历次更新。";
    body.appendChild(hint);

    const footer = document.createDocumentFragment();
    const viewAllBtn = document.createElement("button");
    viewAllBtn.type = "button";
    viewAllBtn.className = "btn btn-outline";
    viewAllBtn.textContent = "查看完整更新记录";

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn btn-primary";
    okBtn.textContent = "知道了";

    footer.appendChild(viewAllBtn);
    footer.appendChild(okBtn);

    const close = App.UI.openModal({
      title: "工作台已更新至 " + APP_VERSION,
      bodyEl: body,
      footerEl: footer
    });

    okBtn.addEventListener("click", function () {
      markSeen();
      close();
    });
    viewAllBtn.addEventListener("click", function () {
      markSeen();
      close();
      openDataBackupModal({ expandChangelog: true });
    });
  }

  // 全局共享班组筛选状态（ALL | CURRENT），联动「当班情况」路线分段与「事件跟踪」Tab
  const TEAM_FILTER_KEY = "luzheng_team_filter_v1";
  const LAST_CREW_KEY = "luzheng_last_crew_name_v1";

  App.getCurrentShiftTeam = function () {
    try {
      return String(global.localStorage.getItem(LAST_CREW_KEY) || "").trim() || "A班";
    } catch (_) {
      return "A班";
    }
  };

  App.getGlobalTeamFilter = function () {
    try {
      const v = String(global.localStorage.getItem(TEAM_FILTER_KEY) || "ALL").trim();
      return v === "CURRENT" ? "CURRENT" : "ALL";
    } catch (_) {
      return "ALL";
    }
  };

  App.setGlobalTeamFilter = function (mode) {
    const next = mode === "CURRENT" ? "CURRENT" : "ALL";
    try {
      global.localStorage.setItem(TEAM_FILTER_KEY, next);
    } catch (_) {}
    return next;
  };

  /**
   * 应用启动入口。
   * @returns {void}
   */
  function init() {
    App.Storage.setErrorListener(function (message) {
      App.UI.showGlobalAlert(message);
    });

    // 捕获安卓浏览器的 PWA 安装事件，供用户在“备份/恢复”中一键安装到桌面
    global.addEventListener("beforeinstallprompt", function (event) {
      event.preventDefault();
      state.deferredInstallPrompt = event;
    });

    state.themeMode = loadThemeMode();
    applyTheme();
    state.data = App.Storage.loadData();
    state.quickTags = App.Storage.loadQuickTags();
    state.shiftReminders = App.Storage.loadShiftReminders();
    state.vehicles = App.Storage.loadVehicles();
    state.serviceAreas = App.Storage.loadServiceAreas ? App.Storage.loadServiceAreas() : [];
    state.weekdayReminders = App.Storage.loadWeekdayReminders();

    // 启动时静默检查固定工作周期变化（跨日/跨自然周/跨自然月自动重置）
    if (App.Modules && App.Modules.routine && typeof App.Modules.routine.checkAndResetCycles === "function") {
      App.Modules.routine.checkAndResetCycles({ silent: true });
    }

    bindGlobalEvents();
    updateUrgentBadge();
    updateBackupReminderDot();
    App.renderCurrentTab();
    // 主视图首次渲染完成后立即平滑隐藏内联启动等待页
    if (typeof global.hideAppSplash === "function") {
      global.hideAppSplash();
    }
    if (App.ImageStore && typeof App.ImageStore.requestPersistence === "function") {
      App.ImageStore.requestPersistence();
    }
    registerServiceWorker();
    global.setTimeout(maybeShowWhatsNewModal, 450);
  }

  init();
})(window);
