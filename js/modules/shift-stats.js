(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 中班（16:00–24:00）默认置顶重点提醒：施工计划审核
  const MIDDLE_SHIFT_AUDIT_REMINDER = {
    title: "施工计划审核",
    detail: "核查作业时段与天气、占道布控与夜间反光标志、人员设备资质、报备手续与应急撤离预案"
  };

  // 三班次定义（按自然日时间顺序：晚班 00:00–08:00 → 早班 08:00–16:00 → 中班 16:00–24:00）
  const SHIFTS = [
    {
      key: "night",
      name: "晚班",
      timeRange: "00:00–08:00",
      suggestions: [
        "夜间反光设施：排查轮廓标、标志牌、护栏反光膜及防撞设施可视状态",
        "照明排查：核查收费广场、隧道及重点互通照明与警示灯运行状态"
      ]
    },
    {
      key: "morning",
      name: "早班",
      timeRange: "08:00–16:00",
      suggestions: [
        "施工检查：核查辖区涉路施工许可、围蔽规范与现场交通引导情况",
        "路面坑槽：重点排查路面坑槽、抛洒物及桥面伸缩缝安全隐患"
      ]
    },
    {
      key: "middle",
      name: "中班",
      timeRange: "16:00–24:00",
      suggestions: [
        MIDDLE_SHIFT_AUDIT_REMINDER.title + "：" + MIDDLE_SHIFT_AUDIT_REMINDER.detail,
        "入口拒超：盯防收费站入口超限超载车辆劝返与联动处置",
        "车流疏导：关注晚高峰及重点互通车流缓行、异常事件快处快撤"
      ]
    }
  ];

  const SHIFT_MAP = {};
  SHIFTS.forEach(function (s) {
    SHIFT_MAP[s.key] = s;
  });

  /** @type {object | null} */
  let draft = null;
  let mobileWorkspace = null;
  let draftLoadedFromStorage = false;
  let draftToastTimer = null;
  let activeHandoverFlush = null;
  let handoverLifecycleBound = false;
  // 集中可恢复开关：默认隐藏旧顶部「施工检查」视图（已升级为「当班巡查情况 | 施工 (X)」并列双页签）
  const SHOW_CONSTRUCTION_CHECK_TAB = false;
  const DUAL_TAB_SESSION_KEY = "luzheng_shift_dual_tab_v1";
  let activeSubTab = "shift";
  let dualTabScrollY = { patrol: 0, construction: 0 };
  function loadDualTab() {
    try {
      const v = global.sessionStorage && global.sessionStorage.getItem(DUAL_TAB_SESSION_KEY);
      return v === "construction" ? "construction" : "patrol";
    } catch (_) {
      return "patrol";
    }
  }
  function saveDualTab(val) {
    try {
      if (global.sessionStorage) global.sessionStorage.setItem(DUAL_TAB_SESSION_KEY, val === "construction" ? "construction" : "patrol");
    } catch (_) {}
  }
  let showNewsIdeas = false;
  // 已移除「附带未闭环事件清单 / 在施待查施工点」两个勾选项，交班报告保持清爽简洁
  let moreStatsExpanded = false;
  let kmManualOverride = null; // null=自动（有车+接班收起、下班前45分钟展开），true=手动展开，false=手动收起
  let lockedRouteExpanded = true;
  let lastExpandedShiftId = "";
  let crewEditUnlocked = false;

  // 当班三态持久化键名：'idle'（待接班） | 'setup'（开班配置中） | 'active'（执勤中）
  const DUTY_STATUS_KEY = "dutyStatus";
  let dutySetupFromActive = false;

  /**
   * 读取当前当班状态；兼容老用户升级：若从未写入 dutyStatus 且当前存在未归档在班数据，默认保持 'active'。
   * @param {object} [curDraft] - 当前草稿对象
   * @returns {"idle"|"setup"|"active"} 当班状态
   */
  function loadDutyStatus(curDraft) {
    try {
      const saved = global.localStorage.getItem(DUTY_STATUS_KEY);
      if (saved === "idle" || saved === "setup" || saved === "active") {
        return saved;
      }
    } catch (_) {
      // 忽略读取异常
    }
    if (curDraft && (curDraft.shiftLocked || curDraft.editingId || hasDraftContent(curDraft))) {
      return "active";
    }
    return "idle";
  }

  /**
   * 持久化当班状态至 localStorage。
   * @param {"idle"|"setup"|"active"} nextStatus - 目标状态
   * @returns {void}
   */
  function saveDutyStatus(nextStatus) {
    const val = nextStatus === "setup" || nextStatus === "active" ? nextStatus : "idle";
    try {
      global.localStorage.setItem(DUTY_STATUS_KEY, val);
    } catch (_) {
      // 忽略写入异常
    }
  }

  function getDefaultPatrolStats(shiftKey) {
    return shiftKey === "morning" ? { people: 4, trips: 2 } : { people: 2, trips: 1 };
  }

  /**
   * 智能解析机动班发来的巡查汇报文本。
   * 例：“15时40分机动班组黎炳劲、温家诚驾驶粤HDB7966从四会中心站出发，对龙甫至黄田路段开展巡查，期间处理故障车1处，21时00分归队，巡查里程45公里。”
   * @param {string} rawText - 粘贴文本
   * @returns {object}
   */
  /**
   * 识别机动班粘贴文本是否属于「路警联巡（含交警共同出勤）」。
   * 不使用后行断言以兼容旧版 iOS Safari：先剔除否定/协助/通知类词组，再匹配联巡正例。
   * @param {string} rawText
   * @returns {boolean}
   */
  function detectJointPoliceFromText(rawText) {
    const text = String(rawText || "");
    if (!text) return false;
    const cleaned = text.replace(/(?:无|未|不含|非|协助|配合|通知|移交|联系|等待|报)\s*交警/g, "");
    return /(?:[（(][^）)\n]*交警[^）)\n]*[)）]|(?:含|有|带|配|同|与|和|[、+＋&])\s*交警|交警[^\n，,。；;]{0,6}(?:\d+\s*人|驻点|巡查|执勤|带队|同行|一起|联合|上岗|值班|出勤)|路警联巡|路警联合|联合巡查)/.test(cleaned);
  }

  function parseMobileTeamReport(rawText) {
    const text = String(rawText || "").replace(/\s+/g, " ").trim();
    const out = {
      plate: "",
      peopleNames: [],
      peopleCount: 0,
      trips: 1,
      mileage: "",
      jointPolice: false,
      brokenVehicleHelped: 0,
      roadObstacles: 0,
      pedestriansRemoved: 0,
      illegalParkingRemoved: 0,
      medianBarrierRestored: 0,
      diversionCount: 0,
      timeRange: ""
    };
    if (!text) return out;
    out.jointPolice = detectJointPoliceFromText(text);

    const plateMatch = text.match(/[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9·.\-]{4,7}/i);
    if (plateMatch) {
      out.plate = plateMatch[0].replace(/[·.\-]/g, "").toUpperCase();
    }

    // 出动人次识别（只计路政本方，排除交警/民警/辅警/协警；仅内存解析绝不落盘真实姓名）：
    // 优先级 1：显式路政人数，或移除「交警 N 人」后的显式人数
    const explicitLuzhengMatch = text.match(/(?:路政|机动(?:班|组)?)\s*(\d{1,2})\s*(?:人次|人)/);
    if (explicitLuzhengMatch) {
      out.peopleCount = Number(explicitLuzhengMatch[1]) || 0;
    } else {
      const noPolicePeopleText = text.replace(/(?:交警|民警|辅警|协警)\s*\d{1,2}\s*(?:人次|人)/g, "");
      const explicitAnyMatch = noPolicePeopleText.match(/(?:出动|共|合计)?\s*(\d{1,2})\s*(?:人次|人)/);
      if (explicitAnyMatch) {
        out.peopleCount = Number(explicitAnyMatch[1]) || 0;
      }
    }
    // 优先级 2：并列人员名单计数（过滤交警/民警/辅警/协警条目）
    if (out.peopleCount <= 0) {
      const subj = text
        .replace(/^.*?(?:机动班组?|值班)/, "")
        .split(/(?:驾驶|驻点|巡查|执勤|值班|上岗|协助|处理|通知|开展|出发|归队|[，,。；;])/)[0] || "";
      const names = subj
        .split(/[、,，+＋&和与]+/)
        .map(function (n) { return n.replace(/[（(][^）)]*[)）]/g, "").trim(); })
        .filter(function (n) {
          return n.length >= 2 && n.length <= 6 && !/(?:交警|民警|辅警|协警)/.test(n);
        });
      if (names.length > 0) {
        out.peopleNames = names;
        out.peopleCount = names.length;
      }
    }
    // 优先级 3：有效机动班文本统一兜底 1 人次（不因含交警加到 2）
    if (out.peopleCount <= 0) {
      out.peopleCount = 1;
    }

    // 巡查里程识别（无后行断言，兼容旧版 iOS Safari）
    const kmMatch = text.match(/(?:巡查里程|行驶里程|巡查|行驶|巡逻|里程|共计?|跑了?)\s*[:：约共]?\s*(\d+(?:\.\d+)?)\s*(?:公里|千米|km)/i);
    if (kmMatch) {
      out.mileage = kmMatch[1];
    } else {
      const fallbackKm = text.match(/(?:^|[^\dA-Za-z])(\d+(?:\.\d+)?)\s*(?:公里|千米|km)(?!\s*(?:拥堵|缓行|长))/i);
      if (fallbackKm) {
        out.mileage = fallbackKm[1];
      }
    }

    const times = text.match(/\d{1,2}\s*[时点:]\s*\d{1,2}\s*分?/g) || [];
    if (times.length >= 2) {
      out.timeRange = times[0].trim() + " ～ " + times[times.length - 1].trim();
    } else if (times.length === 1) {
      out.timeRange = times[0].trim();
    }

    const mFault = text.match(/(?:处理|救助|协助)?(?:故障车|抛锚车|救障车)\D{0,4}(\d+)/);
    if (mFault) out.brokenVehicleHelped = Number(mFault[1]) || 0;
    const mObs = text.match(/(?:处理|清理)(?:路面)?障碍物\D{0,4}(\d+)/);
    if (mObs) out.roadObstacles = Number(mObs[1]) || 0;
    const mPed = text.match(/劝离行人\D{0,4}(\d+)/);
    if (mPed) out.pedestriansRemoved = Number(mPed[1]) || 0;
    const mPark = text.match(/劝离(?:路肩)?(?:违停|停放)车辆?\D{0,4}(\d+)/);
    if (mPark) out.illegalParkingRemoved = Number(mPark[1]) || 0;
    const mBar = text.match(/恢复(?:中央)?(?:活动)?栏杆\D{0,4}(\d+)/);
    if (mBar) out.medianBarrierRestored = Number(mBar[1]) || 0;
    const mDiv = text.match(/分流\D{0,4}(\d+)/);
    if (mDiv) out.diversionCount = Number(mDiv[1]) || 0;

    return out;
  }

  /**
   * 打开「粘贴机动班汇报」弹窗，自动解析并添加机动班车辆、人次、趟次、里程与处置统计。
   * @param {object} targetDraft - 当前班次草稿
   * @returns {void}
   */
  function openPasteMobileReportModal(targetDraft) {
    openAddMobileEntryModal(targetDraft);
  }

  // ==================== 统一巡查话语粘贴识别与统计（障碍物 / 桥涵 / 常见处置） ====================
  const OBSTACLE_LOGS_KEY = "luzheng_obstacle_logs_v1";
  const BRIDGE_LOGS_KEY = "luzheng_bridge_logs_v1";

  function loadObstacleLogs(strict) {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(OBSTACLE_LOGS_KEY) : null;
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : (strict ? null : []);
    } catch (e) {
      return strict ? null : [];
    }
  }

  function saveObstacleLogs(logs) {
    try {
      if (!global.localStorage) return false;
      global.localStorage.setItem(OBSTACLE_LOGS_KEY, JSON.stringify(Array.isArray(logs) ? logs : []));
      return true;
    } catch (e) { return false; }
  }

  function loadBridgeLogs() {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(BRIDGE_LOGS_KEY) : null;
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveBridgeLogs(logs) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(BRIDGE_LOGS_KEY, JSON.stringify(Array.isArray(logs) ? logs : []));
      }
    } catch (e) {}
  }

  function getObstacleSectionBucket(stakeStr) {
    const m = String(stakeStr || "").toUpperCase().match(/K(\d+)(?:\+(\d+))?/);
    if (!m) return "未标桩号";
    const km = Number(m[1]);
    const bucket = Math.floor(km / 2) * 2;
    return "K" + bucket + "–K" + (bucket + 2);
  }

  /**
   * 将监控大群整段连粘消息（分号 ； 或多事件句号连写）拆分为独立事件片段，
   * 同时将同一宗事故的后续时间节点句（如“08时03分粤运拯救到达现场。08时25分…事故处理完毕。”）合并到前一条。
   * @param {string} rawText
   * @returns {string[]}
   */
  function splitMonitorGroupMessages(rawText) {
    const preSplit = String(rawText || "")
      .replace(/；/g, "\n")
      .replace(/。\s*(?=(?:更正[:：]\s*)?(?:广州方向|广西方向|双向|北行|南行|路政[一二三123]中队|\d{1,2}时\d{2}分(?:到达|巡查至)))/g, "。\n")
      .replace(/。\s*(?=(?:粤运拯救将事故车辆拖走|粤运拯救已将事故车辆拖离))/g, "。\n")
      .split(/\r?\n/);

    const merged = [];
    preSplit.forEach(function (seg) {
      const s = seg.trim();
      if (!s) return;
      // 若本句没有独立方向+桩号，且是前一条事故的拯救到达/拖离解封续句，则并入前一条防止拆散或漏终报信息
      const hasOwnDirStake = /(?:广州方向|广西方向|北行|南行)\s*(?:K?\s*2[567]\d{2}|[\u4e00-\u9fa5]{2,8}(?:隧道|收费站|服务区|互通))/i.test(s);
      if (
        !hasOwnDirStake &&
        merged.length > 0 &&
        /^(?:\d{1,2}时\d{2}分)?(?:粤运拯救|高速交警|120|消防|事故处理完毕|现场解封)/.test(s)
      ) {
        merged[merged.length - 1] = merged[merged.length - 1] + " " + s;
      } else {
        merged.push(s);
      }
    });
    return merged;
  }

  /**
   * 根据桩号或隧道/收费站地标判定所属中队（默认对照当前中队设置，识别外中队记录）。
   * @param {string} stakeStr - 标准桩号如 K2679+610
   * @param {string} rawText - 原始文本
   * @returns {{stake: string, km: number|null, squadLabel: string, isLocalSquad: boolean}}
   */
  function resolveStakeAndSquad(stakeStr, rawText) {
    let stake = stakeStr || "";
    const text = String(rawText || "");
    const sqCfg = App.Storage && typeof App.Storage.loadSquadSettings === "function" ? App.Storage.loadSquadSettings() : {};
    const mySquadKey = (App.Data && App.Data.StakeLibrary && App.Data.StakeLibrary.detectSquadKey)
      ? App.Data.StakeLibrary.detectSquadKey(sqCfg.squadName || "三中队")
      : "squad3";

    let matchedLmSquad = "";
    if (!stake && App.Data && App.Data.StakeLibrary && typeof App.Data.StakeLibrary.getSquadStakes === "function") {
      const allSt = App.Data.StakeLibrary.getSquadStakes("all") || [];
      const hit = allSt.find(function (it) {
        if (!it || !it.name) return false;
        const coreName = it.name.replace(/收费站$/, "");
        return coreName.length >= 2 && text.indexOf(coreName) !== -1;
      });
      if (hit) {
        stake = hit.stake || "";
        matchedLmSquad = hit.squadKey || "";
      }
    }

    let km = null;
    const m = String(stake || "").match(/K?(\d{3,4})(?:\+(\d{1,3}))?/i);
    if (m) {
      km = Number(m[1]) + (m[2] ? Number(String(m[2]).padEnd(3, "0").slice(0, 3)) / 1000 : 0);
    }

    let itemSquad = matchedLmSquad;
    if (/路政一中队|1中队/.test(text)) itemSquad = "squad1";
    else if (/路政二中队|2中队/.test(text)) itemSquad = "squad2";
    else if (/路政三中队|3中队/.test(text)) itemSquad = "squad3";
    else if (km !== null) {
      if (km < 2619.008) itemSquad = "squad1";
      else if (km < 2658.639) itemSquad = "squad2";
      else itemSquad = "squad3";
    }

    const squadNames = { squad1: "一中队", squad2: "二中队", squad3: "三中队" };
    const isLocal = !itemSquad || itemSquad === mySquadKey;
    return {
      stake: stake,
      km: km,
      squadLabel: squadNames[itemSquad] || "",
      isLocalSquad: isLocal
    };
  }

  /**
   * 清洗微信多选合并复制的聊天头、表情占位与 @ 标记，并过滤监控派单原话、纯续终报与空跑无异常回复。
   * @param {string} rawLine
   * @returns {{clean: string, skippedReason: string}}
   */
  function cleanWeChatPatrolLine(rawLine) {
    let s = String(rawLine || "").replace(/[\u2005\u00A0]+/g, " ").trim();
    if (!s) return { clean: "", skippedReason: "" };

    // 1. 纯微信发送人+时间戳头行：如 "潘晓东 14:22" / "黎炳劲 2026-12-29 14:22:08" / "昨天 23:10" / "12-29 09:15"
    if (/^(?:[\u4e00-\u9fa5A-Za-z0-9_-]{1,16}\s+)?(?:(?:\d{4}[-/年])?\d{1,2}[-/月]\d{1,2}日?\s+)?(?:昨天|今天|前天|上午|下午|晚上|凌晨)?\s*\d{1,2}:\d{2}(?::\d{2})?$/.test(s)) {
      return { clean: "", skippedReason: "header" };
    }
    if (/^—+\s*以上是历史消息\s*—+$/.test(s)) {
      return { clean: "", skippedReason: "header" };
    }

    // 2. 剥离行首 "更正："、"姓名: "、"@肇庆交警高速第二大队指挥室"、"[图片]" 等占位
    s = s
      .replace(/^更正[:：]\s*/, "")
      .replace(/^[\u4e00-\u9fa5A-Za-z]{2,10}:\s+(?=\d{1,2}[:时]|收到|巡查|已到|广州|广西|北行|南行|检查|清理|劝离)/, "")
      .replace(/\[(?:图片|视频|语音|表情|文件|位置|链接)\]/g, "")
      .replace(/@[^\s；;。，,]+/g, "")
      .replace(/^收到[。，,！!\s]*/, "")
      .trim();

    if (!s || /^(?:好的|明白|收到|ok|OK|1)+[。！!]*$/.test(s)) {
      return { clean: "", skippedReason: "noise" };
    }

    // 3. 过滤监控中心派单/通报原话（如 "中心已通知交警和路政"、"请路政前往核查"，避免与路政现场反馈重复统计）
    if (/中心已通知|(?:请|麻烦)路政.*(?:核查|核实|前往|查看|跟进)|监控(?:中心)?(?:发现|接报|巡查发现).*请/.test(s)) {
      return { clean: "", skippedReason: "dispatch" };
    }
    // 4. 过滤空跑无异常核查回复 & 纯续报/终报解封（无新发事件主体，防止同一宗事故初报+终报算成2宗）
    if (/未发现(?:所述)?异常|未见异常|未发现(?:所述)?(?:散落物|故障车|行人|障碍物|情况)/.test(s)) {
      return { clean: "", skippedReason: "empty" };
    }
    if (/司机正在处理故障，暂时不需要拖车/.test(s)) {
      return { clean: "", skippedReason: "followup" };
    }
    if (/(?:事故现场车辆|粤运拯救将事故车辆).*(?:拖离现场|拖走).*事故处理完毕/.test(s) && !/发生.*事故|碰撞|追尾|侧翻|刮蹭/.test(s)) {
      return { clean: "", skippedReason: "followup" };
    }

    return { clean: s, skippedReason: "" };
  }

  function parseObstacleClearLine(line) {
    const cleaned = cleanWeChatPatrolLine(line);
    const raw = cleaned.clean;
    if (!raw) return null;
    const norm = raw.replace(/＋/g, "+").replace(/\s+/g, "");
    let direction = "";
    if (/广州|北行|上行/.test(norm)) direction = "广州方向";
    else if (/广西|怀集|南行|下行/.test(norm)) direction = "广西方向";

    // 支持带 K 或不带 K 的 4 位桩号（如 K2679+610、2672+730、2676）以及隧道/收费站地标反查
    const stakeMatch = norm.match(/(?:K)?(2[567]\d{2})(?:\+(\d{1,3}))?/i);
    let initialStake = "";
    if (stakeMatch) {
      const rawSt = "K" + stakeMatch[1] + (stakeMatch[2] !== undefined ? "+" + stakeMatch[2] : "");
      initialStake = App.Utils && App.Utils.normalizeQuickStake ? App.Utils.normalizeQuickStake(rawSt) : rawSt.toUpperCase();
    }
    const resolved = resolveStakeAndSquad(initialStake, raw);
    const stake = resolved.stake;

    let position = "";
    const posMatch = norm.match(/(中分带|中央分隔带|超车道|第一车道|第二车道|第三车道|第四车道|慢车道|快车道|紧急停车带|应急车道|路肩|行车道|出口匝道|入口匝道|匝道)/);
    if (posMatch) {
      position = posMatch[1] === "中央分隔带" ? "中分带" : posMatch[1];
    }

    const tm = raw.match(/(\d{1,2})\s*(?:时|:)\s*(\d{2})/);
    const msgTime = tm ? String(tm[1]).padStart(2, "0") + ":" + tm[2] : "";

    let category = "obstacle";
    let categoryLabel = "障碍物";
    let unit = "处";
    let type = "";
    let qty = 1;

    // 0a. 交通事故现场报告（兼容“追尾交通故”漏字、碰撞防护栏、侧翻、刮蹭；自动区分有无路产损坏）
    if (/交通事故|交通故|追尾事故|碰撞事故|(?:碰撞|撞向).*(?:防护栏|护栏|水马|盖板)|失控侧翻/.test(norm)) {
      const noDamage = /无路产损坏|无路产受损/.test(norm);
      const hasDamage = !noDamage && /有路产损坏|路产受损|损坏公路路产|路产损坏|路产待勘查|导致路产损坏/.test(norm);
      const plates = raw.toUpperCase().match(/[粤桂湘赣闽浙苏沪京津渝川鄂皖豫鲁晋陕甘青云贵琼黑吉辽蒙新宁藏港澳][A-Z][A-Z0-9挂]{4,6}/g) || [];
      const uniqPlates = Array.from(new Set(plates));
      const plateDesc = uniqPlates.length > 0 ? (uniqPlates.length > 2 ? uniqPlates.slice(0, 2).join("、") + "等" + uniqPlates.length + "车" : uniqPlates.join("、")) : "交通事故";
      if (hasDamage) {
        category = "accidentDamage";
        categoryLabel = "事故(有路产受损)";
        unit = "宗";
        type = plateDesc + "（请登记赔补）";
      } else {
        category = "accidentNoDamage";
        categoryLabel = "事故(无路产损)";
        unit = "宗";
        type = plateDesc;
      }
      qty = 1;
    }
    // 0b. 施工现场检查发群话术
    else if (/施工现场.*(?:结束检查|秩序情况正常|符合方案要求|许可证件)|检查.*施工现场/.test(norm)) {
      category = "constructionCheck";
      categoryLabel = "检查施工";
      unit = "处";
      type = "占道施工检查";
      qty = 1;
    }
    // 1. 清理桥下杂物
    else if (/桥下.*(?:清理|清除|杂物|堆积)|清理桥下/.test(norm)) {
      category = "bridgeDebris";
      categoryLabel = "桥下杂物";
      const m = norm.match(/(\d+)(?:处|个|堆|次)?/);
      qty = m ? Math.max(1, Number(m[1]) || 1) : 1;
      type = "桥下杂物";
    }
    // 2. 检查桥涵
    else if (/桥涵|检查.*(?:桥|涵洞|通道)|巡查.*(?:桥|涵洞)|(?:大桥|中桥|小桥|高架桥|跨线桥|涵洞).*(?:检查|巡查|正常|无异常|无隐患)/.test(norm)) {
      category = "bridge";
      categoryLabel = "检查桥涵";
      unit = "次";
      const bType = norm.match(/(特大桥|大桥|中桥|小桥|高架桥|跨线桥|天桥|涵洞|桥涵|通道)/);
      type = bType ? bType[1] : "桥涵";
      const qm = norm.match(/(?:检查|巡查)(?:[^0-9。，；,.;]{0,10})(\d+)(?:座|处|道|个|次)/) || norm.match(/(\d+)(?:座|处|道|次)/);
      qty = qm ? Math.max(1, Number(qm[1]) || 1) : 1;
    }
    // 3. 劝离行人
    else if (/劝离.*行人|行人.*劝离/.test(norm)) {
      category = "pedestrian";
      categoryLabel = "劝离行人";
      unit = "人";
      const m = norm.match(/行人\D{0,4}(\d+)/) || norm.match(/(\d+)\s*(?:名|人|个)/);
      qty = m ? Math.max(1, Number(m[1]) || 1) : 1;
      type = "行人";
    }
    // 4. 劝离路肩/违停车辆
    else if (/劝离.*(?:违停|停放|路肩|车辆)|违停.*劝离/.test(norm)) {
      category = "parking";
      categoryLabel = "违停劝离";
      unit = "辆";
      const m = norm.match(/(\d+)\s*(?:辆|台|部|起|处|次)/);
      qty = m ? Math.max(1, Number(m[1]) || 1) : 1;
      type = "违停车辆";
    }
    // 5. 帮助故障车/救障车（兼容“因机械故障停在紧急停车带...当班人员在现场警戒”）
    else if (/故障车|救障车|机械故障.*(?:警戒|围蔽|故障)/.test(norm)) {
      category = "brokenVehicle";
      categoryLabel = "故障车";
      unit = "次";
      const pl = raw.toUpperCase().match(/[粤桂湘赣闽浙苏沪京津渝川鄂皖豫鲁晋陕甘青云贵琼黑吉辽蒙新宁藏港澳][A-Z][A-Z0-9挂]{4,6}/);
      const m = norm.match(/故障车\D{0,3}(\d+)\s*(?:辆|台|起|处|次)/);
      qty = m ? Math.max(1, Number(m[1]) || 1) : 1;
      type = pl ? pl[0] + "故障车" : "故障车";
    }
    // 6. 恢复中央活动栏杆
    else if (/活动栏杆|中央.*栏杆/.test(norm)) {
      category = "medianBarrier";
      categoryLabel = "恢复栏杆";
      unit = "处";
      const m = norm.match(/(\d+)\s*(?:处|个|段|次)/);
      qty = m ? Math.max(1, Number(m[1]) || 1) : 1;
      type = "活动栏杆";
    }
    // 7. 分流
    else if (/分流/.test(norm)) {
      category = "diversion";
      categoryLabel = "分流";
      unit = "次";
      const m = norm.match(/分流\D{0,4}(\d+)/) || norm.match(/(\d+)\s*(?:次|处)/);
      qty = m ? Math.max(1, Number(m[1]) || 1) : 1;
      type = "分流";
    }
    // 8. 清理路面障碍物
    else {
      const mainMatch = norm.match(/(?:发现并清理|并清理|清理|清除|清障|拾取)(?:中分带|中央分隔带|超车道|第一车道|第二车道|第三车道|第四车道|慢车道|快车道|紧急停车带|应急车道|路肩|行车道|匝道|路面)?(?:处|上|内|旁|边)?([^0-9。，；,.;]{1,12}?)(\d+)(?:处|个|块|根|条|件|张|箱|袋|堆|只|米)?/);
      const kwMatch = norm.match(/(铁块|铁皮|铁片|钢管|钢筋|轮胎皮|轮胎|胎皮|木方|木板|木块|纸箱|纸皮|塑料袋|编织袋|蛇皮袋|垃圾|石块|石头|碎石|砖块|散落物|抛洒物|障碍物|泡沫|玻璃|油污|动物尸体|狗|猫|树枝|树干|篷布|防水布|帆布|锥桶|反光锥|水马)/);
      if (!mainMatch && !kwMatch && !/清理|清除|清障|拾取/.test(norm)) {
        return null;
      }
      if (mainMatch) {
        type = mainMatch[1].replace(/^(?:处|上|内|的|发现|并)+/, "").trim();
        qty = Math.max(1, Number(mainMatch[2]) || 1);
      } else {
        if (kwMatch) type = kwMatch[1];
        const qMatch = norm.match(/(\d+)(?:处|个|块|根|条|件|张|箱|袋|堆|只)/);
        if (qMatch) qty = Math.max(1, Number(qMatch[1]) || 1);
      }
      if (!type) type = "障碍物";
    }

    return {
      id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      category: category,
      categoryLabel: categoryLabel,
      unit: unit,
      direction: direction,
      stake: stake,
      section: getObstacleSectionBucket(stake),
      position: position,
      type: type,
      qty: qty,
      msgTime: msgTime,
      squadLabel: resolved.squadLabel,
      outOfSquad: !resolved.isLocalSquad,
      raw: raw,
      checked: resolved.isLocalSquad,
      isDuplicate: false,
      createdAt: Date.now()
    };
  }

  function buildPatrolLogDedupKey(it) {
    if (!it) return "";
    return [it.category || "", it.direction || "", it.stake || "", it.type || "", it.msgTime || ""].join("|");
  }

  /**
   * 批量解析微信多选聊天记录或监控大群整段连粘消息，支持清洗聊天头/派单/空跑、外中队自动跳过与本班防重标记。
   * @param {string} text
   * @param {{shiftDate?: string, shiftKey?: string}} [ctx]
   * @returns {Array<object>}
   */
  function parseObstacleClearText(text, ctx) {
    const lines = splitMonitorGroupMessages(text);
    const existingKeys = new Set();
    if (ctx && ctx.shiftDate) {
      loadObstacleLogs().concat(loadBridgeLogs()).forEach(function (ex) {
        if (ex && ex.date === ctx.shiftDate && (!ctx.shiftKey || ex.shiftKey === ctx.shiftKey)) {
          existingKeys.add([ex.category || "obstacle", ex.direction || "", ex.stake || "", ex.type || ""].join("|"));
        }
      });
    }
    const batchKeys = new Set();
    const out = [];
    lines.forEach(function (line) {
      const parsed = parseObstacleClearLine(line);
      if (!parsed) return;
      const strictKey = buildPatrolLogDedupKey(parsed);
      const looseKey = [parsed.category, parsed.direction, parsed.stake, parsed.type].join("|");
      const hasStake = Boolean(parsed.stake);
      const isDup = batchKeys.has(strictKey) || (hasStake && (batchKeys.has(looseKey) || existingKeys.has(looseKey)));
      if (isDup) {
        parsed.isDuplicate = true;
        parsed.checked = false;
      } else {
        batchKeys.add(strictKey);
        if (hasStake) batchKeys.add(looseKey);
      }
      out.push(parsed);
    });
    return out;
  }

  function buildPatrolQuickLog(payload, cur) {
    const normStake = !payload.scope && App.Utils && App.Utils.normalizeQuickStake
      ? App.Utils.normalizeQuickStake(payload.stake || "")
      : String(payload.stake || "").trim().toUpperCase();
    return Object.assign({}, payload.scope || {}, {
      id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      category: payload.category,
      direction: payload.direction || "",
      stake: normStake,
      section: getObstacleSectionBucket(normStake),
      position: payload.position || "",
      type: payload.type || "障碍物",
      qty: Math.max(1, Number(payload.qty) || 1),
      raw: payload.text || "",
      date: cur.date || "",
      shiftKey: cur.shiftKey || "",
      createdAt: Date.now(),
      handledAt: payload.handledAt || undefined
    });
  }

  /**
   * 供「监控群快发/回复」一键入账调用：同步更新当班统计与障碍物/桥涵路段台账。
   * @param {object} payload - 快报分类和现场字段
   * @returns {string} 简短入账提示
   */
  function recordPatrolQuickAction(payload) {
    if (!payload || !payload.category || payload.category === "none") return "";
    const cur = ensureDraft();
    cur.dailySummary = normalizeDailySummary(cur);
    const logItem = buildPatrolQuickLog(payload, cur);
    const q = logItem.qty;
    let label = "";
    if (payload.category === "obstacle") {
      const logs = loadObstacleLogs();
      logs.push(logItem);
      saveObstacleLogs(logs);
      cur.dailySummary.roadObstacles = sanitizeCount(cur.dailySummary.roadObstacles, false) + q;
      label = "障碍物 +" + q;
    } else if (payload.category === "bridge") {
      const logs = loadBridgeLogs();
      logs.push(logItem);
      saveBridgeLogs(logs);
      cur.dailySummary.bridgeChecks = sanitizeCount(cur.dailySummary.bridgeChecks, false) + q;
      label = "检查桥涵 +" + q;
    } else if (payload.category === "pedestrian") {
      cur.dailySummary.pedestriansRemoved = sanitizeCount(cur.dailySummary.pedestriansRemoved, false) + q;
      cur.dailySummary.pedestriansRemovedTimes = sanitizeCount(cur.dailySummary.pedestriansRemovedTimes, false) + 1;
      label = "劝离行人 +" + q + "人";
    } else if (payload.category === "parking") {
      cur.dailySummary.shoulderVehicleRemoved = sanitizeCount(cur.dailySummary.shoulderVehicleRemoved, false) + q;
      label = "违停劝离 +" + q + "辆";
    } else if (payload.category === "brokenVehicle") {
      cur.dailySummary.brokenVehicleHelped = sanitizeCount(cur.dailySummary.brokenVehicleHelped, false) + q;
      label = "帮助故障车 +" + q + "次";
    } else if (payload.category === "constructionCheck") {
      addConstructionSupplement(cur.dailySummary, q);
      label = "检查施工 +" + q + "处";
    }
    persistDraft({ silent: true });
    if (typeof App.renderCurrentTab === "function") {
      App.renderCurrentTab();
    }
    return label;
  }

  /**
   * 快速登记同时写入事件、当班草稿与清障台账；失败时撤回本次增量，允许原表单重试。
   * @returns {boolean} 记录与适用的统计是否全部保存
   */
  function commitDutyQuickEntry(issue, action, shift) {
    const data = App.getData();
    if (!data || !Array.isArray(data.issues) || !issue) return false;
    if (App.PiiGuard?.blockSensitiveWrite([issue, action])) return false;
    const storage = App.Storage;
    const obstacle = action && action.category === "obstacle";
    const repair = action && action.category === "repair";
    const oldIssues = data.issues;
    const oldShiftLogs = data.shiftLogs;
    const cur = obstacle || repair ? ensureDraft() : null;
    if (cur && (cur.date !== shift.shiftDate || cur.shiftKey !== shift.shiftKey)) {
      App.UI.showToast("当前班次已切换，请重新打开快速登记", "warning");
      return false;
    }
    const previousDraft = cur ? storage.loadShiftDraft() : null;
    const previousSummary = cur && cur.dailySummary;
    const previousUpdatedAt = cur && cur._updatedAt;
    const previousObstacleLogs = obstacle ? loadObstacleLogs(true) : null;
    if (obstacle && !previousObstacleLogs) return false;
    let draftWritten = false;
    let obstacleWritten = false;
    let saved = false;
    try {
      if (cur) {
        cur.dailySummary = normalizeDailySummary(cur);
        if (obstacle) {
          const log = buildPatrolQuickLog(action, cur);
          cur.dailySummary.roadObstacles += log.qty;
          obstacleWritten = saveObstacleLogs(previousObstacleLogs.concat(log));
          if (!obstacleWritten) return false;
        } else {
          cur.dailySummary.facilityDefects += 1;
          if (Array.isArray(oldShiftLogs)) data.shiftLogs = oldShiftLogs.map(function (log) {
            if (!log || log.date !== cur.date || log.shiftKey !== cur.shiftKey ||
                (App.ProjectConfig && !App.ProjectConfig.matchesScope(log, action.scope))) return log;
            const summary = normalizeDailySummary(log);
            summary.facilityDefects += 1;
            return Object.assign({}, log, {
              dailySummary: summary, repairCount: summary.facilityDefects, updatedAt: Date.now()
            });
          });
        }
        cur._updatedAt = Date.now();
        draftWritten = storage.saveShiftDraft(cur);
        if (!draftWritten) return false;
      }
      data.issues = [issue].concat(oldIssues);
      saved = App.commitData() === true;
      return saved;
    } finally {
      if (!saved) {
        data.issues = oldIssues;
        data.shiftLogs = oldShiftLogs;
        if (cur) {
          cur.dailySummary = previousSummary;
          cur._updatedAt = previousUpdatedAt;
        }
        let draftRestored = true;
        if (draftWritten) {
          if (previousDraft) draftRestored = storage.saveShiftDraft(previousDraft);
          else {
            storage.clearShiftDraft();
            draftRestored = !storage.loadShiftDraft();
          }
        }
        const logsRestored = !obstacleWritten || saveObstacleLogs(previousObstacleLogs);
        if (!draftRestored || !logsRestored) App.UI.showToast("还原当班暂存失败，请先核对台账再重试", "error");
      }
    }
  }

  function openObstacleClearModal(targetDraft, initialTab, prefillText) {
    targetDraft = targetDraft || ensureDraft();
    let tab = initialTab || "input"; // "input" | "obstacle" | "bridge"
    let statsScope = "all"; // "all" | "30d" | "shift"
    const body = document.createElement("div");
    body.className = "section-stack";

    const modeSwitch = document.createElement("div");
    modeSwitch.className = "comp-mode-switch";
    const inputTabBtn = document.createElement("button");
    inputTabBtn.type = "button";
    inputTabBtn.className = "comp-mode-btn";
    inputTabBtn.textContent = "粘贴 / 登记";
    const obsTabBtn = document.createElement("button");
    obsTabBtn.type = "button";
    obsTabBtn.className = "comp-mode-btn";
    obsTabBtn.textContent = "障碍物统计";
    const bridgeTabBtn = document.createElement("button");
    bridgeTabBtn.type = "button";
    bridgeTabBtn.className = "comp-mode-btn";
    bridgeTabBtn.textContent = "桥涵统计";
    modeSwitch.appendChild(inputTabBtn);
    modeSwitch.appendChild(obsTabBtn);
    modeSwitch.appendChild(bridgeTabBtn);
    body.appendChild(modeSwitch);

    // Tab 1: 统一粘贴录入 + 手动快速登记
    const inputWrap = document.createElement("div");
    inputWrap.className = "section-stack";

    const pasteArea = document.createElement("textarea");
    pasteArea.className = "form-control";
    pasteArea.rows = 4;
    pasteArea.placeholder =
      "支持在微信监控群多选聊天记录直接整段粘贴（自动剔除姓名时间头、[图片]、监控派单原话与空跑回复，并自动防重）：\n" +
      "潘晓东 10:15\n" +
      "巡查至广州方向K2668+800发现并清理中分带处铁块1处。\n" +
      "巡查至广西方向K2670+500检查大桥1次，无异常。";
    const pasteFg = App.UI.createFormGroup("粘贴微信群记录（自动清洗聊天头 & 去重分流）", pasteArea);
    const goMonRow = document.createElement("div");
    goMonRow.style.cssText = "display:flex;justify-content:flex-end;margin-top:-2px;";
    const goMonLink = document.createElement("button");
    goMonLink.type = "button";
    goMonLink.className = "btn btn-sm btn-ghost-subtle";
    goMonLink.style.cssText = "padding:2px 8px;font-size:12px;color:var(--primary,#1D4ED8);";
    goMonLink.textContent = "还没发群？去生成监控群话术 ›";
    inputWrap.appendChild(pasteFg);
    goMonRow.appendChild(goMonLink);
    inputWrap.appendChild(goMonRow);

    const previewBox = document.createElement("div");
    previewBox.className = "card";
    previewBox.style.cssText = "padding:8px 10px;font-size:12px;line-height:1.6;";
    inputWrap.appendChild(previewBox);

    let parsedItems = [];
    let closeModalRef = null;
    function refreshPreview() {
      previewBox.textContent = "";
      parsedItems = parseObstacleClearText(pasteArea.value, { shiftDate: targetDraft.date, shiftKey: targetDraft.shiftKey });
      if (parsedItems.length === 0) {
        const rawTrim = pasteArea.value.trim();
        if (rawTrim && App.ActionBus && typeof App.ActionBus.detectPasteIntent === "function") {
          const intent = App.ActionBus.detectPasteIntent(rawTrim);
          if (intent.kind === "handover" || intent.kind === "wps_construction" || intent.kind === "mobile_patrol") {
            const tipEl = document.createElement("div");
            tipEl.style.cssText = "font-weight:700;color:var(--primary-dark);margin-bottom:6px;";
            tipEl.textContent = "已识别为「" + intent.label + "」";
            const jumpB = document.createElement("button");
            jumpB.type = "button";
            jumpB.className = "btn btn-sm btn-primary";
            jumpB.textContent = "一键转入「" + intent.label + "」导入 ›";
            jumpB.addEventListener("click", function () {
              App.ActionBus.routePasteToTarget(intent.kind, rawTrim, closeModalRef);
            });
            previewBox.appendChild(tipEl);
            previewBox.appendChild(jumpB);
            return;
          }
        }
        previewBox.textContent = rawTrim
          ? "已自动过滤聊天头/派单询问/空跑回复，未检测到需计入台账的业务数据。"
          : "自动识别：障碍物、检查桥涵、施工检查、劝离行人、违停劝离、故障车、恢复栏杆、分流、桥下杂物。";
        return;
      }
      parsedItems.forEach(function (it) {
        const skipped = it.isDuplicate || it.outOfSquad;
        const row = document.createElement("label");
        row.style.cssText = "display:flex;align-items:center;gap:6px;padding:3px 0;cursor:pointer;" + (skipped ? "opacity:0.7;" : "");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = it.checked !== false;
        cb.addEventListener("change", function () {
          it.checked = cb.checked;
        });
        const txt = document.createElement("span");
        const skipTag = it.outOfSquad
          ? "（" + (it.squadLabel || "外中队") + "·已跳过）"
          : (it.isDuplicate ? "（疑似重复·已跳过）" : "");
        txt.textContent =
          "[" + (it.categoryLabel || "障碍物") + "] " +
          [it.direction || "", it.stake || "", it.position || "", it.type + " ×" + it.qty + (it.unit || "")]
            .filter(Boolean)
            .join(" · ") +
          skipTag;
        if (skipped) txt.style.color = "var(--warning, #D97706)";
        row.appendChild(cb);
        row.appendChild(txt);
        previewBox.appendChild(row);
      });
    }
    pasteArea.addEventListener("input", refreshPreview);
    refreshPreview();

    const manualDetails = document.createElement("details");
    manualDetails.className = "issue-collapse-filter";
    const manualSum = document.createElement("summary");
    manualSum.textContent = "不粘贴，手动添加一条明细";
    manualDetails.appendChild(manualSum);

    const mWrap = document.createElement("div");
    mWrap.className = "section-stack";
    mWrap.style.marginTop = "8px";
    const mCat = document.createElement("select");
    mCat.className = "form-control";
    [
      { v: "obstacle", l: "处理路面障碍物" },
      { v: "bridge", l: "检查桥涵" }
    ].forEach(function (c) {
      const o = document.createElement("option");
      o.value = c.v;
      o.textContent = c.l;
      mCat.appendChild(o);
    });
    mWrap.appendChild(App.UI.createFormGroup("统计类别", mCat));

    const mRow1 = document.createElement("div");
    mRow1.className = "form-row-2";
    const mDir = document.createElement("select");
    mDir.className = "form-control";
    ["广州方向", "广西方向", ""].forEach(function (v) {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = v || "不限方向";
      mDir.appendChild(o);
    });
    const mStake = document.createElement("input");
    mStake.type = "text";
    mStake.className = "form-control";
    mStake.placeholder = "输 688 或 K2668+800";
    if (App.Utils && typeof App.Utils.bindQuickStakeInput === "function") {
      App.Utils.bindQuickStakeInput(mStake);
    }
    mRow1.appendChild(App.UI.createFormGroup("方向", mDir));
    mRow1.appendChild(App.UI.createFormGroup("桩号", mStake));

    const mRow2 = document.createElement("div");
    mRow2.className = "form-row-2";
    const mType = document.createElement("input");
    mType.type = "text";
    mType.className = "form-control";
    mType.placeholder = "如：铁块 / 大桥 / 涵洞";
    const mQty = document.createElement("input");
    mQty.type = "number";
    mQty.min = "1";
    mQty.step = "1";
    mQty.className = "form-control";
    mQty.value = "1";
    mRow2.appendChild(App.UI.createFormGroup("名称 / 类型", mType));
    mRow2.appendChild(App.UI.createFormGroup("数量", mQty));
    mWrap.appendChild(mRow1);
    mWrap.appendChild(mRow2);
    manualDetails.appendChild(mWrap);
    inputWrap.appendChild(manualDetails);

    // Tab 2 & 3: 统一统计视图（障碍物 / 桥涵）
    const statsWrap = document.createElement("div");
    statsWrap.className = "section-stack";
    statsWrap.style.display = "none";

    function renderRankBars(title, entries, emptyText, unitText) {
      const card = document.createElement("div");
      card.className = "card";
      card.style.cssText = "padding:10px 12px;";
      const h = document.createElement("div");
      h.style.cssText = "font-size:13px;font-weight:700;margin-bottom:8px;";
      h.textContent = title;
      card.appendChild(h);
      if (entries.length === 0) {
        const em = document.createElement("div");
        em.className = "text-muted";
        em.style.fontSize = "12px";
        em.textContent = emptyText;
        card.appendChild(em);
        return card;
      }
      const maxVal = entries[0].count || 1;
      entries.forEach(function (e) {
        const row = document.createElement("div");
        row.style.cssText = "margin-bottom:7px;";
        const top = document.createElement("div");
        top.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:3px;gap:8px;";
        const left = document.createElement("span");
        left.textContent = e.label;
        const right = document.createElement("strong");
        right.textContent = e.count + " " + unitText + (e.extra ? "（" + e.extra + "）" : "");
        top.appendChild(left);
        top.appendChild(right);
        const barBg = document.createElement("div");
        barBg.style.cssText = "height:6px;border-radius:999px;background:rgba(148,163,184,0.22);overflow:hidden;";
        const barFill = document.createElement("div");
        barFill.style.cssText = "height:100%;border-radius:999px;background:var(--primary,#2563EB);width:" + Math.max(8, Math.round((e.count / maxVal) * 100)) + "%;";
        barBg.appendChild(barFill);
        row.appendChild(top);
        row.appendChild(barBg);
        card.appendChild(row);
      });
      return card;
    }

    function renderStatsView() {
      const isBridge = tab === "bridge";
      const unitText = isBridge ? "次" : "处";
      statsWrap.innerHTML = "";
      const scopeRow = document.createElement("div");
      scopeRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
      [
        { k: "all", l: "全部累计" },
        { k: "30d", l: "近30天" },
        { k: "shift", l: "本班" }
      ].forEach(function (sc) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (statsScope === sc.k ? "btn-primary" : "btn-outline");
        b.textContent = sc.l;
        b.addEventListener("click", function () {
          statsScope = sc.k;
          renderStatsView();
        });
        scopeRow.appendChild(b);
      });
      statsWrap.appendChild(scopeRow);

      const allLogs = isBridge ? loadBridgeLogs() : loadObstacleLogs();
      const cutoff30 = Date.now() - 30 * 24 * 3600 * 1000;
      const filtered = allLogs.filter(function (it) {
        if (statsScope === "30d") return Number(it.createdAt || 0) >= cutoff30;
        if (statsScope === "shift") return it.date === targetDraft.date && it.shiftKey === targetDraft.shiftKey;
        return true;
      });

      const secMap = {};
      const typeMap = {};
      let totalQty = 0;
      filtered.forEach(function (it) {
        const q = Math.max(1, Number(it.qty) || 1);
        totalQty += q;
        const secKey = (it.direction ? it.direction.replace(/方向$/, "") + " " : "") + (it.section || "未标桩号");
        if (!secMap[secKey]) secMap[secKey] = { count: 0, types: {} };
        secMap[secKey].count += q;
        const t = it.type || (isBridge ? "桥涵" : "障碍物");
        secMap[secKey].types[t] = (secMap[secKey].types[t] || 0) + q;
        typeMap[t] = (typeMap[t] || 0) + q;
      });

      const sumTip = document.createElement("div");
      sumTip.className = "text-muted";
      sumTip.style.fontSize = "12px";
      sumTip.textContent = "共 " + filtered.length + " 条明细，合计 " + totalQty + " " + unitText + "（按 2km 区间聚合）";
      statsWrap.appendChild(sumTip);

      const secEntries = Object.keys(secMap).map(function (k) {
        const tObj = secMap[k].types;
        const topType = Object.keys(tObj).sort(function (a, b) { return tObj[b] - tObj[a]; })[0] || "";
        return { label: k, count: secMap[k].count, extra: topType ? "多为" + topType : "" };
      }).sort(function (a, b) { return b.count - a.count; }).slice(0, 5);

      const typeEntries = Object.keys(typeMap).map(function (k) {
        return {
          label: k,
          count: typeMap[k],
          extra: totalQty > 0 ? Math.round((typeMap[k] / totalQty) * 100) + "%" : ""
        };
      }).sort(function (a, b) { return b.count - a.count; }).slice(0, 5);

      statsWrap.appendChild(renderRankBars(isBridge ? "常检桥涵路段 Top 5" : "高发路段 Top 5", secEntries, isBridge ? "暂无桥涵检查明细，粘贴后自动生成" : "暂无明细，粘贴清障话语后自动生成路段分布", unitText));
      statsWrap.appendChild(renderRankBars(isBridge ? "桥涵类型 Top 5" : "常见障碍物 Top 5", typeEntries, isBridge ? "暂无桥涵类型记录" : "暂无障碍物类型记录", unitText));

      if (filtered.length > 0) {
        const listCard = document.createElement("div");
        listCard.className = "card";
        listCard.style.cssText = "padding:10px 12px;";
        const lh = document.createElement("div");
        lh.style.cssText = "font-size:13px;font-weight:700;margin-bottom:6px;";
        lh.textContent = "最近明细（可删除误录）";
        listCard.appendChild(lh);
        filtered.slice().reverse().slice(0, 15).forEach(function (it) {
          const r = document.createElement("div");
          r.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid var(--border);font-size:12px;";
          const txt = document.createElement("span");
          txt.textContent = [it.date || "", it.direction || "", it.stake || "", it.type + " ×" + (it.qty || 1)].filter(Boolean).join(" · ");
          const del = document.createElement("button");
          del.type = "button";
          del.className = "btn btn-sm btn-ghost-subtle";
          del.style.cssText = "padding:2px 8px;font-size:11px;flex-shrink:0;";
          del.textContent = "删除";
          del.addEventListener("click", function () {
            if (isBridge) {
              saveBridgeLogs(loadBridgeLogs().filter(function (x) { return x.id !== it.id; }));
            } else {
              saveObstacleLogs(loadObstacleLogs().filter(function (x) { return x.id !== it.id; }));
            }
            renderStatsView();
          });
          r.appendChild(txt);
          r.appendChild(del);
          listCard.appendChild(r);
        });
        statsWrap.appendChild(listCard);
      }
    }

    body.appendChild(inputWrap);
    body.appendChild(statsWrap);

    function syncTab(nextTab) {
      tab = nextTab;
      inputTabBtn.classList.toggle("is-active", tab === "input");
      obsTabBtn.classList.toggle("is-active", tab === "obstacle");
      bridgeTabBtn.classList.toggle("is-active", tab === "bridge");
      inputWrap.style.display = tab === "input" ? "" : "none";
      statsWrap.style.display = tab === "input" ? "none" : "";
      okBtn.style.display = tab === "input" ? "" : "none";
      if (tab !== "input") renderStatsView();
    }
    inputTabBtn.addEventListener("click", function () { syncTab("input"); });
    obsTabBtn.addEventListener("click", function () { syncTab("obstacle"); });
    bridgeTabBtn.addEventListener("click", function () { syncTab("bridge"); });

    const footer = document.createElement("div");
    footer.className = "modal-footer-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "关闭";
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn btn-primary";
    okBtn.textContent = "识别并记入本班";
    footer.appendChild(cancelBtn);
    footer.appendChild(okBtn);

    const close = App.UI.openModal({
      title: "统一粘贴识别与统计",
      bodyEl: body,
      footerEl: footer
    });
    closeModalRef = close;
    if (typeof prefillText === "string" && prefillText.trim()) {
      pasteArea.value = prefillText;
      refreshPreview();
    }
    cancelBtn.addEventListener("click", close);
    goMonLink.addEventListener("click", function () {
      close();
      if (App.Modules && App.Modules["quick-report"]) {
        App.Modules["quick-report"].openQuickReportModal({ mode: "monitor" });
      }
    });
    syncTab(tab);

    okBtn.addEventListener("click", function () {
      let toAdd = parsedItems.filter(function (it) { return it && it.checked !== false; });
      if (toAdd.length === 0) {
        if (parsedItems.length > 0) {
          App.UI.showToast("识别到的条目均为重复项并已跳过，如需强制计入请勾选复选框", "warning");
          return;
        }
        const mTypeVal = mType.value.trim();
        const mStakeRaw = mStake.value.trim();
        const mStakeVal = App.Utils && App.Utils.normalizeQuickStake ? App.Utils.normalizeQuickStake(mStakeRaw) : mStakeRaw.toUpperCase();
        if (!mTypeVal && !mStakeVal) {
          App.UI.showToast("请先粘贴巡查话语或展开手动填写", "warning");
          return;
        }
        const cat = mCat.value;
        toAdd = [{
          id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
          category: cat,
          categoryLabel: cat === "bridge" ? "检查桥涵" : "障碍物",
          unit: cat === "bridge" ? "次" : "处",
          direction: mDir.value,
          stake: mStakeVal,
          section: getObstacleSectionBucket(mStakeVal),
          position: "",
          type: mTypeVal || (cat === "bridge" ? "桥涵" : "障碍物"),
          qty: Math.max(1, Number(mQty.value) || 1),
          raw: "",
          createdAt: Date.now()
        }];
      }

      const obsLogs = loadObstacleLogs();
      const brLogs = loadBridgeLogs();
      targetDraft.dailySummary = normalizeDailySummary(targetDraft);
      const summaryParts = [];
      const deltaMap = {};
      let obsAdded = 0;
      let brAdded = 0;

      toAdd.forEach(function (it) {
        it.date = targetDraft.date || "";
        it.shiftKey = targetDraft.shiftKey || "";
        const q = Math.max(1, Number(it.qty) || 1);
        if (it.category === "bridge") {
          brLogs.push(it);
          brAdded += q;
          targetDraft.dailySummary.bridgeChecks = sanitizeCount(targetDraft.dailySummary.bridgeChecks, false) + q;
          deltaMap["桥涵"] = (deltaMap["桥涵"] || 0) + q;
        } else if (it.category === "bridgeDebris") {
          targetDraft.dailySummary.bridgeDebrisCleared = sanitizeCount(targetDraft.dailySummary.bridgeDebrisCleared, false) + q;
          deltaMap["桥下杂物"] = (deltaMap["桥下杂物"] || 0) + q;
        } else if (it.category === "pedestrian") {
          targetDraft.dailySummary.pedestriansRemoved = sanitizeCount(targetDraft.dailySummary.pedestriansRemoved, false) + q;
          targetDraft.dailySummary.pedestriansRemovedTimes = sanitizeCount(targetDraft.dailySummary.pedestriansRemovedTimes, false) + 1;
          deltaMap["劝离行人"] = (deltaMap["劝离行人"] || 0) + q;
        } else if (it.category === "parking") {
          targetDraft.dailySummary.shoulderVehicleRemoved = sanitizeCount(targetDraft.dailySummary.shoulderVehicleRemoved, false) + q;
          deltaMap["违停劝离"] = (deltaMap["违停劝离"] || 0) + q;
        } else if (it.category === "brokenVehicle") {
          targetDraft.dailySummary.brokenVehicleHelped = sanitizeCount(targetDraft.dailySummary.brokenVehicleHelped, false) + q;
          deltaMap["故障车"] = (deltaMap["故障车"] || 0) + q;
        } else if (it.category === "medianBarrier") {
          targetDraft.dailySummary.medianBarrierRestored = sanitizeCount(targetDraft.dailySummary.medianBarrierRestored, false) + q;
          deltaMap["恢复栏杆"] = (deltaMap["恢复栏杆"] || 0) + q;
        } else if (it.category === "accidentNoDamage") {
          targetDraft.dailySummary.accidentNoDamageExtra = sanitizeCount(targetDraft.dailySummary.accidentNoDamageExtra, false) + q;
          deltaMap["无损事故"] = (deltaMap["无损事故"] || 0) + q;
        } else if (it.category === "accidentDamage") {
          deltaMap["有路产受损事故(请去赔补登记)"] = (deltaMap["有路产受损事故(请去赔补登记)"] || 0) + q;
        } else if (it.category === "constructionCheck") {
          addConstructionSupplement(targetDraft.dailySummary, q);
          deltaMap["检查施工"] = (deltaMap["检查施工"] || 0) + q;
        } else if (it.category === "diversion") {
          targetDraft.dailySummary.diversionCount = sanitizeCount(targetDraft.dailySummary.diversionCount, false) + q;
          deltaMap["分流"] = (deltaMap["分流"] || 0) + q;
        } else {
          obsLogs.push(it);
          obsAdded += q;
          targetDraft.dailySummary.roadObstacles = sanitizeCount(targetDraft.dailySummary.roadObstacles, false) + q;
          deltaMap["障碍物"] = (deltaMap["障碍物"] || 0) + q;
        }
      });

      if (obsAdded > 0) saveObstacleLogs(obsLogs);
      if (brAdded > 0) saveBridgeLogs(brLogs);
      persistDraft({ silent: true });
      App.renderCurrentTab();
      pasteArea.value = "";
      refreshPreview();
      mStake.value = "";
      mType.value = "";
      mQty.value = "1";
      Object.keys(deltaMap).forEach(function (k) { summaryParts.push(k + " +" + deltaMap[k]); });
      App.UI.showToast("已计入：" + summaryParts.join(" · "), "success");
      syncTab(brAdded > 0 && obsAdded === 0 ? "bridge" : obsAdded > 0 ? "obstacle" : "input");
    });
  }

  /**
   * 统一「+ 机动」弹窗：支持在「粘贴信息识别」与「直接输入车辆公里数」两种模式间一键切换。
   * @param {object} targetDraft - 当前班次草稿
   * @returns {void}
   */
  function openAddMobileEntryModal(targetDraft, prefillText) {
    if (typeof targetDraft === "string") {
      prefillText = targetDraft;
      targetDraft = null;
    }
    targetDraft = targetDraft || ensureDraft();
    const mobile = App.Modules && App.Modules["mobile-squad"];
    if (mobile) {
      return mobile.openModal(targetDraft, prefillText, {
        parseLegacy: parseMobileTeamReport,
        isCurrent: function () { return ensureDraft() === targetDraft; }
      });
    }
    let mode = "paste"; // "paste" | "manual"
    const body = document.createElement("div");
    body.className = "section-stack";

    const modeSwitch = document.createElement("div");
    modeSwitch.className = "comp-mode-switch";
    const pasteTabBtn = document.createElement("button");
    pasteTabBtn.type = "button";
    pasteTabBtn.className = "comp-mode-btn is-active";
    pasteTabBtn.textContent = "粘贴信息识别";
    const manualTabBtn = document.createElement("button");
    manualTabBtn.type = "button";
    manualTabBtn.className = "comp-mode-btn";
    manualTabBtn.textContent = "直接输入车辆公里数";
    modeSwitch.appendChild(pasteTabBtn);
    modeSwitch.appendChild(manualTabBtn);
    body.appendChild(modeSwitch);

    // 模式 A：粘贴信息识别
    const pasteWrap = document.createElement("div");
    pasteWrap.className = "section-stack";
    const pasteInput = document.createElement("textarea");
    pasteInput.className = "form-control";
    pasteInput.rows = 4;
    pasteInput.placeholder = "粘贴机动班汇报，例如：\n15时40分机动班组队员甲、队员乙驾驶测试车A从示例驻地出发，21时00分归队，巡查里程45公里。";
    pasteWrap.appendChild(App.UI.createFormGroup("粘贴机动班巡查信息", pasteInput));
    const previewCard = document.createElement("div");
    previewCard.className = "card";
    previewCard.style.cssText = "padding:10px 12px;font-size:13px;line-height:1.65;white-space:pre-line;";
    pasteWrap.appendChild(previewCard);

    // 预览区直接可微调的「巡查里程（公里）」与「出动人次」输入框（识别时自动回填，提交以当前输入为准）
    const pasteKmInput = document.createElement("input");
    pasteKmInput.type = "text";
    pasteKmInput.inputMode = "decimal";
    pasteKmInput.className = "form-control";
    pasteKmInput.placeholder = "如：52";
    pasteKmInput.style.fontSize = "16px";
    const pastePeopleInput = document.createElement("input");
    pastePeopleInput.type = "text";
    pastePeopleInput.inputMode = "numeric";
    pastePeopleInput.className = "form-control";
    pastePeopleInput.placeholder = "如：2";
    pastePeopleInput.style.fontSize = "16px";
    let pasteKmManual = false;
    let pastePeopleManual = false;
    pasteKmInput.addEventListener("input", function () { pasteKmManual = true; });
    pastePeopleInput.addEventListener("input", function () { pastePeopleManual = true; });
    const pasteAdjustRow = document.createElement("div");
    pasteAdjustRow.className = "form-row-2";
    pasteAdjustRow.appendChild(App.UI.createFormGroup("巡查里程（公里）", pasteKmInput));
    pasteAdjustRow.appendChild(App.UI.createFormGroup("出动人次（仅路政，可改）", pastePeopleInput));
    pasteWrap.appendChild(pasteAdjustRow);

    let parsed = parseMobileTeamReport("");
    let jointManualTouched = false;
    const jointCheckRow = document.createElement("label");
    jointCheckRow.style.cssText = "display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;";
    const jointCb = document.createElement("input");
    jointCb.type = "checkbox";
    jointCb.addEventListener("change", function () { jointManualTouched = true; });
    const jointTxt = document.createElement("span");
    jointTxt.textContent = "路警联巡（含交警）";
    jointCheckRow.appendChild(jointCb);
    jointCheckRow.appendChild(jointTxt);

    function refreshPreview() {
      parsed = parseMobileTeamReport(pasteInput.value);
      if (!jointManualTouched) {
        jointCb.checked = Boolean(parsed.jointPolice);
      }
      if (!pasteKmManual) {
        pasteKmInput.value = parsed.mileage ? String(parsed.mileage) : "";
      }
      if (!pastePeopleManual) {
        pastePeopleInput.value = pasteInput.value.trim() ? String(parsed.peopleCount || 1) : "";
      }
      if (!pasteInput.value.trim()) {
        previewCard.textContent = "粘贴后自动识别：车牌、人员（人次）、趟次(+1)、巡查里程、路警联巡与处置事件。下方里程与人次可直接微调。";
        return;
      }
      const lines = [
        "车辆：" + (parsed.plate || "未识别（可在添加后手填）"),
        "人数/趟次：+" + (parsed.peopleCount || 1) + " 人次" + (parsed.peopleNames.length ? "（识别 " + parsed.peopleNames.length + " 名，仅统计不落盘姓名）" : "") + " / +1 趟次",
        "巡查里程：" + (parsed.mileage ? parsed.mileage + " km" : "未识别（请在下方手填）")
      ];
      if (parsed.jointPolice) lines.push("★ 路警联巡：已自动识别");
      if (parsed.timeRange) lines.push("出勤时段：" + parsed.timeRange);
      const events = [];
      if (parsed.brokenVehicleHelped > 0) events.push("故障车 +" + parsed.brokenVehicleHelped);
      if (parsed.roadObstacles > 0) events.push("障碍物 +" + parsed.roadObstacles);
      if (parsed.pedestriansRemoved > 0) events.push("劝离行人 +" + parsed.pedestriansRemoved);
      if (parsed.illegalParkingRemoved > 0) events.push("违停劝离 +" + parsed.illegalParkingRemoved);
      if (parsed.medianBarrierRestored > 0) events.push("恢复栏杆 +" + parsed.medianBarrierRestored);
      if (parsed.diversionCount > 0) events.push("分流 +" + parsed.diversionCount);
      if (events.length > 0) lines.push("自动联动统计：" + events.join(" · "));
      previewCard.textContent = lines.join("\n");
    }
    pasteInput.addEventListener("input", refreshPreview);
    if (typeof prefillText === "string" && prefillText.trim()) {
      pasteInput.value = prefillText;
    }
    refreshPreview();

    // 模式 B：直接输入车辆公里数
    const manualWrap = document.createElement("div");
    manualWrap.className = "section-stack";
    manualWrap.style.display = "none";

    const managedVehicles = App.getVehicles ? App.getVehicles() : [];
    const vehSelect = document.createElement("select");
    vehSelect.className = "form-control";
    const vehInput = document.createElement("input");
    vehInput.type = "text";
    vehInput.className = "form-control";
    vehInput.placeholder = "输入执勤车辆名称或车牌";

    if (managedVehicles.length > 0) {
      const placeholderOpt = document.createElement("option");
      placeholderOpt.value = "";
      placeholderOpt.textContent = "请选择机动班车辆";
      vehSelect.appendChild(placeholderOpt);
      managedVehicles.forEach(function (mv) {
        const opt = document.createElement("option");
        opt.value = mv.name;
        opt.textContent = isVehicleFaulty(mv) ? "[存在问题] " + mv.name : mv.name;
        vehSelect.appendChild(opt);
      });
      const customOpt = document.createElement("option");
      customOpt.value = "__custom__";
      customOpt.textContent = "手动输入其他车牌…";
      vehSelect.appendChild(customOpt);

      const customWrap = App.UI.createFormGroup("其他车牌 / 车辆名称", vehInput);
      customWrap.style.display = "none";
      vehSelect.addEventListener("change", function () {
        const isCustom = vehSelect.value === "__custom__";
        customWrap.style.display = isCustom ? "" : "none";
        if (isCustom) {
          vehInput.focus();
        }
      });
      manualWrap.appendChild(App.UI.createFormGroup("机动班车辆", vehSelect));
      manualWrap.appendChild(customWrap);
    } else {
      manualWrap.appendChild(App.UI.createFormGroup("机动班车牌 / 车辆名称", vehInput));
    }

    const kmInput = document.createElement("input");
    kmInput.type = "text";
    kmInput.inputMode = "decimal";
    kmInput.className = "form-control";
    kmInput.placeholder = "如：45";
    const peopleInput = document.createElement("input");
    peopleInput.type = "text";
    peopleInput.inputMode = "numeric";
    peopleInput.className = "form-control";
    peopleInput.value = "2";
    const row2 = document.createElement("div");
    row2.className = "form-row-2";
    row2.appendChild(App.UI.createFormGroup("行驶公里数（km）", kmInput));
    row2.appendChild(App.UI.createFormGroup("机动人次（人）", peopleInput));
    manualWrap.appendChild(row2);

    body.appendChild(pasteWrap);
    body.appendChild(manualWrap);
    body.appendChild(jointCheckRow);

    function syncMode(nextMode) {
      mode = nextMode;
      pasteTabBtn.classList.toggle("is-active", mode === "paste");
      manualTabBtn.classList.toggle("is-active", mode === "manual");
      pasteWrap.style.display = mode === "paste" ? "" : "none";
      manualWrap.style.display = mode === "manual" ? "" : "none";
    }
    pasteTabBtn.addEventListener("click", function () { syncMode("paste"); });
    manualTabBtn.addEventListener("click", function () { syncMode("manual"); });

    const footer = document.createElement("div");
    footer.className = "modal-footer-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn btn-primary";
    okBtn.textContent = "确认添加机动班";
    footer.appendChild(cancelBtn);
    footer.appendChild(okBtn);

    const close = App.UI.openModal({
      title: "添加机动班",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    okBtn.addEventListener("click", function () {
      const previous = {
        vehicles: targetDraft.vehicles,
        mobilePeople: targetDraft.mobilePeople,
        mobileTrips: targetDraft.mobileTrips,
        dailySummary: targetDraft.dailySummary
      };
      function saveMobileDraft(entry) {
        targetDraft.vehicles = (Array.isArray(previous.vehicles) ? previous.vehicles : []).concat(entry);
        if (persistDraft({ silent: true })) return true;
        Object.assign(targetDraft, previous);
        App.UI.showToast("机动班保存失败，请重试", "error");
        return false;
      }
      if (mode === "paste") {
        if (!pasteInput.value.trim()) {
          App.UI.showToast("请先粘贴机动班信息", "warning");
          return;
        }
        const finalKm = String(pasteKmInput.value || "").trim().replace(/[^0-9.]/g, "");
        const finalPeopleRaw = String(pastePeopleInput.value || "").trim();
        const finalPeople = finalPeopleRaw !== "" ? sanitizeCount(finalPeopleRaw, false) : (parsed.peopleCount || 1);
        const entry = createVehicleEntry(parsed.plate || "", "mobile");
        entry.directKm = finalKm;
        entry.jointPolice = Boolean(jointCb.checked);
        targetDraft.mobilePeople = sanitizeCount(targetDraft.mobilePeople, false) + finalPeople;
        targetDraft.mobileTrips = sanitizeCount(targetDraft.mobileTrips, false) + 1;
        targetDraft.dailySummary = normalizeDailySummary(targetDraft);
        if (parsed.brokenVehicleHelped > 0) targetDraft.dailySummary.brokenVehicleHelped = sanitizeCount(targetDraft.dailySummary.brokenVehicleHelped, false) + parsed.brokenVehicleHelped;
        if (parsed.roadObstacles > 0) targetDraft.dailySummary.roadObstacles = sanitizeCount(targetDraft.dailySummary.roadObstacles, false) + parsed.roadObstacles;
        if (parsed.pedestriansRemoved > 0) targetDraft.dailySummary.pedestriansRemoved = sanitizeCount(targetDraft.dailySummary.pedestriansRemoved, false) + parsed.pedestriansRemoved;
        if (parsed.illegalParkingRemoved > 0) targetDraft.dailySummary.illegalParkingRemoved = sanitizeCount(targetDraft.dailySummary.illegalParkingRemoved, false) + parsed.illegalParkingRemoved;
        if (parsed.medianBarrierRestored > 0) targetDraft.dailySummary.medianBarrierRestored = sanitizeCount(targetDraft.dailySummary.medianBarrierRestored, false) + parsed.medianBarrierRestored;
        if (parsed.diversionCount > 0) targetDraft.dailySummary.diversionCount = sanitizeCount(targetDraft.dailySummary.diversionCount, false) + parsed.diversionCount;
        if (!saveMobileDraft(entry)) return;
        close();
        App.renderCurrentTab();
        App.UI.showToast("已添加机动班" + (parsed.plate ? " " + parsed.plate : "") + (finalKm ? "（" + finalKm + " km）" : ""), "success");
      } else {
        const plate =
          managedVehicles.length > 0 && vehSelect.value !== "__custom__"
            ? String(vehSelect.value || "").trim().toUpperCase()
            : vehInput.value.trim().toUpperCase();
        const kmStr = kmInput.value.trim();
        const pCnt = sanitizeCount(peopleInput.value, false);
        const entry = createVehicleEntry(plate, "mobile");
        entry.directKm = kmStr;
        entry.jointPolice = Boolean(jointCb.checked);
        targetDraft.mobilePeople = sanitizeCount(targetDraft.mobilePeople, false) + pCnt;
        targetDraft.mobileTrips = sanitizeCount(targetDraft.mobileTrips, false) + 1;
        if (!saveMobileDraft(entry)) return;
        close();
        App.renderCurrentTab();
        App.UI.showToast("已添加机动班" + (plate ? " " + plate : "") + (kmStr ? "（" + kmStr + " km）" : ""), "success");
      }
    });
  }

  /**
   * 合并新版归档台账（shiftHistory）与旧版班次日志（shiftLogs），自动按 ID 去重并补齐统一字段。
   * @param {object} data - 全局业务数据
   * @returns {Array<object>} 合并后的历史班次列表
   */
  function getMergedShiftHistory(data) {
    const safeData = data || {};
    const rawHistory = Array.isArray(safeData.shiftHistory) ? safeData.shiftHistory.slice() : [];
    const histIdSet = new Set(rawHistory.map(function (x) { return x && x.id; }).filter(Boolean));
    const legacy = (Array.isArray(safeData.shiftLogs) ? safeData.shiftLogs : [])
      .filter(function (lg) { return lg && (!lg.id || !histIdSet.has(lg.id)); });
    const compIndex = legacy.length ? indexShiftCompensations() : null;
    const legacyLogs = legacy
      .map(function (lg) {
        const lDs = normalizeDailySummary(lg);
        const lComp = getLinkedCompensationTotals(lg.date, lg.shiftKey, lDs, compIndex);
        const lKm = calculateMileageSummary(lg).total;
        return {
          id: lg.id || App.Utils.generateId("legacy"),
          date: lg.date || "",
          shiftKey: lg.shiftKey || "morning",
          shiftName: (SHIFT_MAP[lg.shiftKey] || SHIFTS[0]).name,
          crewName: lg.crewName || "历史记录",
          vehicles: normalizeVehicles(lg),
          totalDistance: lKm,
          mobilePeople: sanitizeCount(lg.mobilePeople, false),
          mobileTrips: sanitizeCount(lg.mobileTrips, false),
          dailySummary: lDs,
          stats23: buildShiftHistoryStats23(lg, lDs, lComp, lKm),
          obstacleHits: normalizeObstacleHits(lg.obstacleHits),
          rushGateLogs: normalizeRushGateLogs(lg.rushGateLogs),
          handoverNote: String(lg.handoverNote || "").trim(),
          archivedAt: lg.archivedAt || "",
          createdAt: lg.createdAt || lg.updatedAt || 0,
          updatedAt: lg.updatedAt || 0,
          _isLegacy: true
        };
      });
    return rawHistory.concat(legacyLogs);
  }

  function countMergedShiftHistory(data) {
    const archived = Array.isArray(data.shiftHistory) ? data.shiftHistory : [];
    const ids = new Set(archived.map(function (row) { return row && row.id; }).filter(Boolean));
    return (Array.isArray(data.shiftLogs) ? data.shiftLogs : []).reduce(function (count, row) {
      return count + (row && (!row.id || !ids.has(row.id)) ? 1 : 0);
    }, archived.length);
  }

  /**
   * 打开轻量「历史班次台账」弹窗（供待接班空白页底部“查看历史台账”直达，支持复制报告与导出 CSV）。
   * @returns {void}
   */
  function openHistoryLedgerModal() {
    const data = App.getData ? App.getData() : {};
    const list = getMergedShiftHistory(data).sort(function (a, b) {
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    const body = document.createElement("div");
    body.className = "section-stack";

    if (list.length === 0) {
      body.appendChild(App.UI.createEmptyState("暂无历史班次台账", "完成一次「归档本班并复制交班报告」后，即可在此随时回看历次归档记录。"));
    } else {
      const tip = document.createElement("div");
      tip.className = "text-muted";
      tip.style.fontSize = "12px";
      tip.textContent = "共 " + list.length + " 班历史归档（显示最近 20 条，可点击下方按钮导出全部 CSV）：";
      body.appendChild(tip);

      list.slice(0, 20).forEach(function (h) {
        const row = document.createElement("div");
        row.className = "card";
        row.style.cssText = "padding:10px 12px;cursor:pointer;";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "4px";
        const title = document.createElement("strong");
        title.textContent = (h.date || "") + " · " + (h.shiftName || "当班") + "（" + (h.crewName || "班组") + "）";
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-sm btn-secondary";
        copyBtn.textContent = "复制报告";
        copyBtn.addEventListener("click", function (ev) {
          ev.stopPropagation();
          App.Utils.copyText(buildHandoverReport(h)).then(function (ok) {
            App.UI.showToast(ok ? "已复制该班交接班报告" : "复制失败", ok ? "success" : "error");
          });
        });
        head.appendChild(title);
        head.appendChild(copyBtn);
        row.appendChild(head);

        const st = h.stats23 || {};
        const sub = document.createElement("div");
        sub.className = "text-muted";
        sub.style.fontSize = "12px";
        sub.textContent =
          "里程 " + formatKm(Number(st.巡查总里程km || h.totalDistance || 0)) + " km" +
          " ｜ 障碍 " + Number(st.处理路面障碍物处 || 0) +
          " ｜ 施工 " + Number(st.检查施工点个 || 0) +
          " ｜ 赔补 ¥" + App.Utils.formatMoney(Number(st.路产赔补偿元 || 0)) +
          "  ›";
        row.appendChild(sub);

        // 点击整张卡片弹出该班完整详情
        row.addEventListener("click", function () {
          const detailBody = document.createElement("div");
          detailBody.className = "section-stack";
          const reportBox = document.createElement("div");
          reportBox.className = "card";
          reportBox.style.cssText = "padding:12px;font-size:13px;line-height:1.75;white-space:pre-line;";
          reportBox.textContent = buildHandoverReport(h);
          detailBody.appendChild(reportBox);

          const nonZeroItems = Object.keys(st)
            .filter(function (k) {
              const v = Number(st[k]);
              return Number.isFinite(v) && v > 0;
            })
            .map(function (k) {
              return { label: k, value: st[k] };
            });
          if (nonZeroItems.length > 0) {
            const grid = document.createElement("div");
            grid.style.cssText = "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;";
            nonZeroItems.forEach(function (kv) {
              const pill = document.createElement("div");
              pill.style.cssText = "padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-subtle);font-size:12px;display:flex;justify-content:space-between;gap:6px;";
              const lk = document.createElement("span");
              lk.className = "text-muted";
              lk.textContent = kv.label;
              const lv = document.createElement("strong");
              lv.textContent = String(kv.value);
              pill.appendChild(lk);
              pill.appendChild(lv);
              grid.appendChild(pill);
            });
            detailBody.appendChild(grid);
          }

          const dFooter = document.createElement("div");
          dFooter.className = "modal-footer-actions";
          const dCopyBtn = document.createElement("button");
          dCopyBtn.type = "button";
          dCopyBtn.className = "btn btn-primary";
          dCopyBtn.textContent = "复制本班报告";
          const dCloseBtn = document.createElement("button");
          dCloseBtn.type = "button";
          dCloseBtn.className = "btn btn-outline";
          dCloseBtn.textContent = "关闭";
          dFooter.appendChild(dCopyBtn);
          dFooter.appendChild(dCloseBtn);

          const closeDetail = App.UI.openModal({
            title: (h.date || "") + " · " + (h.shiftName || "当班") + " 详情",
            bodyEl: detailBody,
            footerEl: dFooter
          });
          dCopyBtn.addEventListener("click", function () {
            App.Utils.copyText(buildHandoverReport(h)).then(function (ok) {
              App.UI.showToast(ok ? "已复制该班交接班报告" : "复制失败", ok ? "success" : "error");
            });
          });
          dCloseBtn.addEventListener("click", closeDetail);
        });

        body.appendChild(row);
      });
    }

    const footer = document.createDocumentFragment();
    const hlModalBtn = document.createElement("button");
    hlModalBtn.type = "button";
    hlModalBtn.className = "btn btn-secondary";
    hlModalBtn.textContent = "工作亮点分析";
    hlModalBtn.addEventListener("click", function () {
      if (App.Modules && App.Modules["work-highlights"] && App.Modules["work-highlights"].openHighlightsModal) {
        App.Modules["work-highlights"].openHighlightsModal({ crewName: loadLastCrewName() });
      }
    });
    footer.appendChild(hlModalBtn);
    if (list.length > 0) {
      const csvBtn = document.createElement("button");
      csvBtn.type = "button";
      csvBtn.className = "btn btn-outline";
      csvBtn.textContent = "导出全部 CSV";
      csvBtn.addEventListener("click", function () {
        exportShiftHistoryCsv(list);
      });
      footer.appendChild(csvBtn);
    }
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "关闭";
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "历史班次台账",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  /**
   * 创建当班数据统计初始结构（全 0）：
   * - 4 项核心常用统计（直接展示）
   * - 10 项扩展统计（收纳在可折叠收缩栏中，按广东路政管理系统本日汇总）
   * @returns {object} 初始化后的统计字段对象
   */
  /**
   * 当班统计字段单一配置表（Single Source of Truth）：
   * 后续新增统计项只需在此表追加一行，初始化、数据清洗与低频折叠渲染均自动同步。
   */
  const STAT_SCHEMA = [
    // 核心 / 自动联动字段
    { key: "facilityDefects", label: "报修缺陷", unit: "处", group: "core" },
    { key: "constructionChecked", label: "检查施工点", unit: "个", group: "core" },
    { key: "constructionCorrected", label: "开施工整改通知书", unit: "份", group: "core" },
    { key: "compensationAmount", label: "赔补偿金额", unit: "元", group: "core", decimal: true },
    { key: "compensationCases", label: "赔补偿宗数", unit: "宗", group: "core" },
    { key: "accidentTotal", label: "事故(宗)", unit: "宗", group: "core" },
    { key: "accidentRoadDamage", label: "涉及路产损害", unit: "宗", group: "core" },
    { key: "insuranceAmount", label: "保险理赔金额", unit: "元", group: "core", decimal: true },
    { key: "illegalFound", label: "发现违法行为", unit: "宗", group: "core" },
    { key: "illegalCorrected", label: "纠正违法行为", unit: "宗", group: "core" },
    { key: "enforcementNotified", label: "告知执法局处理", unit: "宗", group: "core" },
    { key: "legalDocsIssued", label: "发出法律文书", unit: "份", group: "core" },
    { key: "rushGateCount", label: "冲卡车处置", unit: "次", group: "core" },
    { key: "stopWorkNotices", label: "开停工整改通知书", unit: "份", group: "core" },
    { key: "serviceAreaNotices", label: "发送服务区整改通知", unit: "份", group: "core" },
    // 高频常驻单行紧凑区（按日常出现频率排序）
    { key: "roadObstacles", label: "处理路面障碍物", unit: "处", group: "high" },
    { key: "bridgeChecks", label: "检查桥涵", unit: "次", group: "high" },
    // 低频折叠区（17 项，以系统23项为准，单列紧凑渲染）
    { key: "shoulderVehicleRemoved", label: "劝离路肩停放车辆", unit: "辆", group: "low" },
    { key: "brokenVehicleHelped", label: "帮助救障车", unit: "次", group: "low" },
    { key: "pedestriansRemoved", label: "劝离行人(人)", unit: "人", group: "low" },
    { key: "pedestriansRemovedTimes", label: "劝离行人(次)", unit: "次", group: "low" },
    { key: "medianBarrierRestored", label: "恢复中央活动栏杆", unit: "", group: "low" },
    { key: "diversionCount", label: "分流", unit: "", group: "low" },
    { key: "bridgeDebrisCleared", label: "清理桥下杂物", unit: "", group: "low" },
    { key: "illegalBuildChecked", label: "查处违章建筑", unit: "", group: "low" },
    { key: "illegalBuildRemoved", label: "拆除违章建筑", unit: "", group: "low" },
    { key: "illegalAdChecked", label: "查处违章设置广告", unit: "", group: "low" },
    { key: "illegalAdRemoved", label: "拆除违章广告", unit: "", group: "low" },
    { key: "otherViolations", label: "其他违章行为", unit: "", group: "low" },
    { key: "publicityEvents", label: "组织宣传", unit: "", group: "low" },
    { key: "facilitiesRecovered", label: "收回交通设施", unit: "", group: "low" },
    { key: "insuranceCases", label: "保险案件宗数", unit: "", group: "low" },
    { key: "rescueNotices", label: "发送拯救整改通知", unit: "", group: "low" }
  ];

  function createEmptyDailySummary() {
    const out = {
      accidentNoDamageExtra: null,
      legalDocsManual: null,
      constructionActionCount: 0,
      constructionSupplementCount: 0
    };
    STAT_SCHEMA.forEach(function (f) {
      out[f.key] = 0;
    });
    return out;
  }

  /**
   * 清洗单个非负数值（整数或保留两位小数的金额）。
   * @param {unknown} raw - 原始值
   * @param {boolean} [allowDecimal=false] - 是否允许小数
   * @returns {number} 合法非负数
   */
  function sanitizeCount(raw, allowDecimal) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) {
      return 0;
    }
    return allowDecimal ? App.Utils.roundMoney(num) : Math.floor(num);
  }

  // 对外只使用合计；动作重算和补录各自维护，避免彼此覆盖。
  function setConstructionCountParts(summary, actionCount, supplementCount) {
    summary.constructionActionCount = sanitizeCount(actionCount, false);
    summary.constructionSupplementCount = sanitizeCount(supplementCount, false);
    summary.constructionChecked = summary.constructionActionCount + summary.constructionSupplementCount;
  }

  function addConstructionSupplement(summary, count) {
    setConstructionCountParts(summary, summary.constructionActionCount,
      summary.constructionSupplementCount + sanitizeCount(count, false));
  }

  /**
   * 从新旧当班记录或草稿中规范化全部统计字段，确保历史数据向后兼容不报错。
   * @param {object} rec - 当班记录或草稿
   * @returns {object} 规范化统计对象
   */
  function normalizeDailySummary(rec) {
    const base = createEmptyDailySummary();
    if (!rec || typeof rec !== "object") {
      return base;
    }
    const src = rec.dailySummary && typeof rec.dailySummary === "object" ? rec.dailySummary : null;
    if (src) {
      STAT_SCHEMA.forEach(function (f) {
        base[f.key] = sanitizeCount(src[f.key], Boolean(f.decimal));
      });
      const supplement = sanitizeCount(src.constructionSupplementCount, false);
      // 旧合计无法反推补录来源，先保留显示值，等待下一次动作流水重算。
      const actionCount = src.constructionActionCount == null
        ? Math.max(0, base.constructionChecked - supplement) : src.constructionActionCount;
      setConstructionCountParts(base, actionCount, supplement);
      base.accidentNoDamageExtra =
        typeof src.accidentNoDamageExtra === "number" && Number.isFinite(src.accidentNoDamageExtra)
          ? Math.max(0, Math.floor(src.accidentNoDamageExtra))
          : null;
      base.legalDocsManual =
        typeof src.legalDocsManual === "number" && Number.isFinite(src.legalDocsManual)
          ? Math.max(0, Math.floor(src.legalDocsManual))
          : null;
      return base;
    }

    // 兼容更早版本历史记录
    if (rec.constructionChecks) {
      setConstructionCountParts(base, rec.constructionChecks, 0);
    }
    if (rec.repairCount) {
      base.facilityDefects = sanitizeCount(rec.repairCount, false);
    }
    return base;
  }

  /**
   * 统计收缩栏内 10 项扩展数据中非零项的个数（用于在折叠标题上显示已填数量）。
   * @param {object} ds - 规范化后的 dailySummary
   * @returns {number} 非零扩展项个数
   */
  function countNonZeroExtraStats(ds) {
    if (!ds || typeof ds !== "object") {
      return 0;
    }
    let count = 0;
    if (ds.accidentTotal > 0 || ds.accidentRoadDamage > 0) count += 1;
    if (ds.insuranceAmount > 0 || ds.insuranceCases > 0) count += 1;
    if (ds.illegalFound > 0) count += 1;
    if (ds.illegalCorrected > 0) count += 1;
    if (ds.brokenVehicleHelped > 0) count += 1;
    if (ds.enforcementNotified > 0) count += 1;
    if (ds.legalDocsIssued > 0) count += 1;
    if (ds.pedestriansRemoved > 0) count += 1;
    if (ds.medianBarrierRestored > 0) count += 1;
    if (ds.diversionCount > 0) count += 1;
    if (ds.rushGateCount > 0) count += 1;
    return count;
  }

  /**
   * 汇总「赔补偿计算」模块中归属指定日期与班次的记录总金额与宗数。
   * @param {string} dateStr - 日期“YYYY-MM-DD”
   * @param {string} shiftKey - 班次键（morning / middle / night）
   * @param {{compensationAmount?: number, compensationCases?: number}} [fallback] - 无联动记录时的历史回退值
   * @returns {{amount: number, cases: number, hasLinkedRecords: boolean}} 实时汇总结果
   */
  function indexShiftCompensations() {
    const data = App.getData ? App.getData() : null;
    const index = new Map();
    (data && Array.isArray(data.compensations) ? data.compensations : []).forEach(function (rec) {
      if (!rec || typeof rec !== "object") return;
      if (!index.has(rec.shiftDate)) index.set(rec.shiftDate, new Map());
      const byShift = index.get(rec.shiftDate);
      if (!byShift.has(rec.shiftKey)) byShift.set(rec.shiftKey, []);
      byShift.get(rec.shiftKey).push(rec);
    });
    return index;
  }

  function getLinkedCompensationTotals(dateStr, shiftKey, fallback, index) {
    const data = App.getData ? App.getData() : null;
    const comps = index ? ((index.get(dateStr) && index.get(dateStr).get(shiftKey)) || [])
      : (data && Array.isArray(data.compensations) ? data.compensations : []);
    let amount = 0;
    let cases = 0;
    let insuranceCases = 0;
    let insuranceAmount = 0;

    comps.forEach(function (rec) {
      if (!rec || typeof rec !== "object") {
        return;
      }
      if (rec.shiftDate === dateStr && rec.shiftKey === shiftKey) {
        cases += 1;
        const amt = sanitizeCount(rec.totalAmount, true);
        amount = App.Utils.roundMoney(amount + amt);
        if (rec.isInsurance) {
          insuranceCases += 1;
          insuranceAmount = App.Utils.roundMoney(insuranceAmount + amt);
        }
      }
    });

    if (cases > 0) {
      return { amount: amount, cases: cases, insuranceCases: insuranceCases, insuranceAmount: insuranceAmount, hasLinkedRecords: true };
    }

    if (fallback && (sanitizeCount(fallback.compensationAmount, true) > 0 || sanitizeCount(fallback.compensationCases, false) > 0)) {
      return {
        amount: sanitizeCount(fallback.compensationAmount, true),
        cases: sanitizeCount(fallback.compensationCases, false),
        insuranceCases: sanitizeCount(fallback.insuranceCases, false),
        insuranceAmount: sanitizeCount(fallback.insuranceAmount, true),
        hasLinkedRecords: false
      };
    }

    return { amount: 0, cases: 0, insuranceCases: 0, insuranceAmount: 0, hasLinkedRecords: false };
  }

  /**
   * 计算本班「发出法律文书（份）」实时有效值：
   * 法律文书数量 = 本班赔补偿案件宗数 + 手动微调数（legalDocsManual）。
   * 若为旧数据且无 legalDocsManual 字段，兼容取 max(历史 legalDocsIssued, compCases)。
   * @param {object} ds - 规范化后的 dailySummary
   * @param {number} compCases - 本班赔补偿案件宗数
   * @returns {number} 实时法律文书份数
   */
  function getEffectiveLegalDocs(ds, compCases) {
    const safeComp = sanitizeCount(compCases, false);
    if (ds && typeof ds.legalDocsManual === "number" && Number.isFinite(ds.legalDocsManual)) {
      return safeComp + Math.max(0, Math.floor(ds.legalDocsManual));
    }
    return Math.max(sanitizeCount(ds && ds.legalDocsIssued, false), safeComp);
  }

  /**
   * 计算本班「交通事故 / 涉及路产」实时有效统计：
   * - 涉及路产（宗） = 本班赔补偿案件宗数（自动联动）
   * - 交通事故（宗） = 本班赔补偿案件宗数 + 手动补充的无路损事故数（accidentNoDamageExtra）
   * 向后兼容无 accidentNoDamageExtra 的旧数据。
   * @param {object} ds - 规范化后的 dailySummary
   * @param {number} compCases - 本班赔补偿案件宗数
   * @returns {{roadDamage: number, noDamageExtra: number, total: number}}
   */
  function getEffectiveAccidentStats(ds, compCases) {
    const roadDamage = sanitizeCount(compCases, false);
    if (
      ds &&
      typeof ds.accidentNoDamageExtra === "number" &&
      Number.isFinite(ds.accidentNoDamageExtra)
    ) {
      const extra = Math.max(0, Math.floor(ds.accidentNoDamageExtra));
      return {
        roadDamage: roadDamage,
        noDamageExtra: extra,
        total: roadDamage + extra
      };
    }
    const legacyExtra = Math.max(
      0,
      sanitizeCount(ds && ds.accidentTotal, false) -
        sanitizeCount(ds && ds.accidentRoadDamage, false)
    );
    return {
      roadDamage: roadDamage,
      noDamageExtra: legacyExtra,
      total: roadDamage + legacyExtra
    };
  }

  /**
   * 将赔补偿汇总同步写入目标 dailySummary，并联动更新法律文书（份）与交通事故/涉及路产（宗）。
   * @param {object} ds - 目标 dailySummary 对象
   * @param {{amount: number, cases: number}} totals - 最新赔补偿汇总
   * @returns {void}
   */
  function applyCompensationLinkToSummary(ds, totals) {
    const prevCases = sanitizeCount(ds.compensationCases, false);
    const prevRoadDamage = sanitizeCount(ds.accidentRoadDamage, false);
    const prevManual =
      typeof ds.legalDocsManual === "number" && Number.isFinite(ds.legalDocsManual)
        ? Math.max(0, Math.floor(ds.legalDocsManual))
        : Math.max(0, sanitizeCount(ds.legalDocsIssued, false) - prevCases);
    const prevNoDamage =
      typeof ds.accidentNoDamageExtra === "number" && Number.isFinite(ds.accidentNoDamageExtra)
        ? Math.max(0, Math.floor(ds.accidentNoDamageExtra))
        : Math.max(0, sanitizeCount(ds.accidentTotal, false) - prevRoadDamage);
    ds.legalDocsManual = prevManual;
    ds.accidentNoDamageExtra = prevNoDamage;
    ds.compensationAmount = totals.amount;
    ds.compensationCases = totals.cases;
    ds.legalDocsIssued = totals.cases + prevManual;
    ds.accidentRoadDamage = totals.cases;
    ds.accidentTotal = totals.cases + prevNoDamage;
  }

  /**
   * 供「赔补偿计算」模块在保存/编辑/删除记录后调用，实时同步对应班次的路产损害赔偿（元/宗）与法律文书（份）。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @returns {{amount: number, cases: number}} 同步后的最新汇总
   */
  function syncCompensationToShiftLogs(dateStr, shiftKey) {
    const data = App.getData ? App.getData() : null;
    if (!data || !dateStr || !shiftKey) {
      return { amount: 0, cases: 0 };
    }
    const totals = getLinkedCompensationTotals(dateStr, shiftKey, null);

    // 同步更新历史台账中对应日期与班次的已保存记录
    if (Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          applyCompensationLinkToSummary(log.dailySummary, totals);
          log.updatedAt = Date.now();
        }
      });
    }

    // 若当前草稿恰好为该日期与班次，同步刷新草稿暂存
    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      applyCompensationLinkToSummary(cur.dailySummary, totals);
      persistDraft();
    }

    return { amount: totals.amount, cases: totals.cases };
  }

  /**
   * 供「事件跟踪」模块在新增/编辑/删除报修类事件时，增量同步对应班次的「发现报送道路、交安设施缺陷（处）」。
   * 采用增量 +1 / -1（下限为 0），既防重复计数，又保留当班页面手动 +/- 微调的自由度。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @param {number} delta - 增减量（如 +1 或 -1）
   * @returns {boolean} 是否触发了同步
   */
  function adjustFacilityDefects(dateStr, shiftKey, delta) {
    const step = Number(delta);
    if (!dateStr || !shiftKey || !Number.isFinite(step) || step === 0) {
      return false;
    }
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          log.dailySummary.facilityDefects = Math.max(0, log.dailySummary.facilityDefects + step);
          log.repairCount = log.dailySummary.facilityDefects;
          log.updatedAt = Date.now();
        }
      });
    }

    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      cur.dailySummary.facilityDefects = Math.max(0, cur.dailySummary.facilityDefects + step);
      persistDraft({ silent: true });
    }
    return true;
  }

  /**
   * 供「施工检查」模块在现场标记“正常已查”或“问题整改”时，增量同步对应班次的「检查施工点（个）」与「纠正违规（次）」。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @param {number} checkedDelta - 检查施工点增量
   * @param {number} correctedDelta - 纠正违规增量
   * @returns {boolean} 是否触发同步
   */
  function setConstructionCheckedCount(dateStr, shiftKey, exactCount) {
    if (!dateStr || !shiftKey) return false;
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          setConstructionCountParts(log.dailySummary, exactCount, log.dailySummary.constructionSupplementCount);
          log.constructionChecks = log.dailySummary.constructionChecked;
          log.updatedAt = Date.now();
        }
      });
    }
    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      setConstructionCountParts(cur.dailySummary, exactCount, cur.dailySummary.constructionSupplementCount);
      persistDraft({ silent: true });
    }
    return true;
  }

  function adjustConstructionStats(dateStr, shiftKey, checkedDelta, correctedDelta) {
    const chkStep = Number(checkedDelta) || 0;
    const corStep = Number(correctedDelta) || 0;
    if (!dateStr || !shiftKey || (chkStep === 0 && corStep === 0)) {
      return false;
    }
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          setConstructionCountParts(log.dailySummary, log.dailySummary.constructionActionCount + chkStep,
            log.dailySummary.constructionSupplementCount);
          log.dailySummary.constructionCorrected = Math.max(0, log.dailySummary.constructionCorrected + corStep);
          log.constructionChecks = log.dailySummary.constructionChecked;
          log.updatedAt = Date.now();
        }
      });
    }

    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      setConstructionCountParts(cur.dailySummary, cur.dailySummary.constructionActionCount + chkStep,
        cur.dailySummary.constructionSupplementCount);
      cur.dailySummary.constructionCorrected = Math.max(0, cur.dailySummary.constructionCorrected + corStep);
      persistDraft({ silent: true });
    }
    return true;
  }

  /**
   * 供「施工现场问题整改」在开具「停工整改」时，增量同步对应班次的「开停工整改通知书（份）」。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @param {number} delta - 增量（如 +1 或 -1）
   * @returns {boolean} 是否触发同步
   */
  function adjustStopWorkNotices(dateStr, shiftKey, delta) {
    const step = Number(delta) || 0;
    if (!dateStr || !shiftKey || step === 0) {
      return false;
    }
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          log.dailySummary.stopWorkNotices = Math.max(0, sanitizeCount(log.dailySummary.stopWorkNotices, false) + step);
          log.updatedAt = Date.now();
        }
      });
    }

    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      cur.dailySummary.stopWorkNotices = Math.max(0, sanitizeCount(cur.dailySummary.stopWorkNotices, false) + step);
      persistDraft({ silent: true });
    }
    return true;
  }

  /**
   * 供「施工整改/停工整改」在勾选「开具整改/停工通知书」时，增量同步对应班次的「发出法律文书（份）」。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @param {number} delta - 增量（如 +1 或 -1）
   * @returns {boolean} 是否触发同步
   */
  function adjustLegalDocsManual(dateStr, shiftKey, delta) {
    const step = Number(delta) || 0;
    if (!dateStr || !shiftKey || step === 0) {
      return false;
    }
    function applyToDs(ds) {
      const baseManual =
        typeof ds.legalDocsManual === "number" && Number.isFinite(ds.legalDocsManual)
          ? Math.max(0, Math.floor(ds.legalDocsManual))
          : 0;
      ds.legalDocsManual = Math.max(0, baseManual + step);
      ds.legalDocsIssued = getEffectiveLegalDocs(ds, ds.compensationCases || 0);
    }
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          applyToDs(log.dailySummary);
          log.updatedAt = Date.now();
        }
      });
    }
    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      applyToDs(cur.dailySummary);
      persistDraft({ silent: true });
    }
    return true;
  }

  /**
   * 供「服务区问题整改」在勾选「开具服务区整改通知书」时，增量同步对应班次的「发送服务区整改通知（份）」。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @param {number} delta - 增量（如 +1 或 -1）
   * @returns {boolean} 是否触发同步
   */
  function adjustServiceAreaNotices(dateStr, shiftKey, delta) {
    const step = Number(delta) || 0;
    if (!dateStr || !shiftKey || step === 0) {
      return false;
    }
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          log.dailySummary.serviceAreaNotices = Math.max(0, sanitizeCount(log.dailySummary.serviceAreaNotices, false) + step);
          log.updatedAt = Date.now();
        }
      });
    }

    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      cur.dailySummary.serviceAreaNotices = Math.max(0, sanitizeCount(cur.dailySummary.serviceAreaNotices, false) + step);
      persistDraft({ silent: true });
    }
    return true;
  }

  /**
   * 供「桥下空间」模块打卡或清理销号时，增量同步当班「检查桥涵（次）」与「清理桥下杂物」。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @param {number} checkDelta - 检查桥涵增量
   * @param {number} debrisDelta - 清理桥下杂物增量
   * @returns {boolean} 是否触发同步
   */
  function adjustBridgeStats(dateStr, shiftKey, checkDelta, debrisDelta) {
    const chkStep = Number(checkDelta) || 0;
    const debStep = Number(debrisDelta) || 0;
    if (!dateStr || !shiftKey || (chkStep === 0 && debStep === 0)) {
      return false;
    }
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          log.dailySummary.bridgeChecks = Math.max(0, sanitizeCount(log.dailySummary.bridgeChecks, false) + chkStep);
          log.dailySummary.bridgeDebrisCleared = Math.max(0, sanitizeCount(log.dailySummary.bridgeDebrisCleared, false) + debStep);
          log.updatedAt = Date.now();
        }
      });
    }

    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      cur.dailySummary.bridgeChecks = Math.max(0, sanitizeCount(cur.dailySummary.bridgeChecks, false) + chkStep);
      cur.dailySummary.bridgeDebrisCleared = Math.max(0, sanitizeCount(cur.dailySummary.bridgeDebrisCleared, false) + debStep);
      persistDraft({ silent: true });
    }
    return true;
  }

  /**
   * 获取当前「当班情况」对应的日期与班次上下文，供赔补偿与事件报修保存时自动绑定。
   * @returns {{date: string, shiftKey: string}} 当班上下文
   */
  function getCurrentShiftContext() {
    const cur = ensureDraft();
    return {
      date: cur.date || App.Utils.formatDateOnly(new Date()),
      shiftKey: cur.shiftKey || inferDefaultShiftKey()
    };
  }

  // 星期一至星期日顺序配置与可选默认示例（仅在用户主动点击“一键填入默认示例”时写入）
  const WEEKDAY_ITEMS = [
    { key: "1", short: "周一", full: "星期一" },
    { key: "2", short: "周二", full: "星期二" },
    { key: "3", short: "周三", full: "星期三" },
    { key: "4", short: "周四", full: "星期四" },
    { key: "5", short: "周五", full: "星期五" },
    { key: "6", short: "周六", full: "星期六" },
    { key: "0", short: "周日", full: "星期日" }
  ];

  const DEFAULT_WEEKDAY_EXAMPLES = {
    "1": ["检查情报板"],
    "3": ["服务区专项检查"],
    "4": ["检查情报板"]
  };

  // 每周固定日工作提醒已独立拆至 js/modules/shift-weekday-reminders.js
  function _swr() { return (App.Modules && App.Modules["shift-weekday-reminders"]) || {}; }
  function getWeekdayFixedReminder() { return _swr().getWeekdayFixedReminder ? _swr().getWeekdayFixedReminder.apply(null, arguments) : []; }
  function openWeekdayReminderModal() { return _swr().openWeekdayReminderModal ? _swr().openWeekdayReminderModal.apply(null, arguments) : undefined; }


  /**
   * 取消尚未触发的暂存防抖轻提示。
   * @returns {void}
   */
  function cancelDraftToast() {
    if (draftToastTimer) {
      global.clearTimeout(draftToastTimer);
      draftToastTimer = null;
    }
  }

  /**
   * 实时将当前草稿写入 localStorage 独立暂存键（luzheng_shift_draft），
   * 并经 650ms 防抖后弹出 1.5 秒非阻塞轻提示“数据已暂存”。
   * @param {{silent?: boolean}} [options] - silent 为 true 时仅静默写入不弹提示
   * @returns {boolean} 草稿是否写入成功
   */
  function persistDraft(options) {
    if (!draft || !App.Storage || typeof App.Storage.saveShiftDraft !== "function") {
      return false;
    }
    draft._updatedAt = Date.now();
    const ok = App.Storage.saveShiftDraft(draft);
    if (ok && App.Sync && typeof App.Sync.notifyLocalMutation === "function") {
      App.Sync.notifyLocalMutation("shift-draft");
    }
    if (!ok || (options && options.silent)) {
      return Boolean(ok);
    }
    cancelDraftToast();
    draftToastTimer = global.setTimeout(function () {
      draftToastTimer = null;
      if (App.UI && typeof App.UI.showToast === "function") {
        App.UI.showToast("数据已暂存", "info", { duration: 1500, key: "shift-draft-saved" });
      }
    }, 650);
    return true;
  }

  // 车辆管理、故障报修与里程计算引擎已独立拆至 js/modules/shift-vehicles.js
  function _sv() { return (App.Modules && App.Modules["shift-vehicles"]) || {}; }
  function createVehicleEntry() { return _sv().createVehicleEntry ? _sv().createVehicleEntry.apply(null, arguments) : undefined; }
  function findManagedVehicleByName() { return _sv().findManagedVehicleByName ? _sv().findManagedVehicleByName.apply(null, arguments) : undefined; }
  function normalizeVehiclePlate(value) { return _sv().normalizeVehiclePlate ? _sv().normalizeVehiclePlate(value) : String(value || "").trim(); }
  function getAllVehicleFaults() { return _sv().getAllVehicleFaults ? _sv().getAllVehicleFaults.apply(null, arguments) : undefined; }
  function getVehicleFaults() { return _sv().getVehicleFaults ? _sv().getVehicleFaults.apply(null, arguments) : undefined; }
  function getResolvedVehicleFaults() { return _sv().getResolvedVehicleFaults ? _sv().getResolvedVehicleFaults.apply(null, arguments) : undefined; }
  function isVehicleFaulty() { return _sv().isVehicleFaulty ? _sv().isVehicleFaulty.apply(null, arguments) : undefined; }
  function isBeforeShiftEnd45Min() { return _sv().isBeforeShiftEnd45Min ? _sv().isBeforeShiftEnd45Min.apply(null, arguments) : undefined; }
  function checkPatrolMileageAnomaly() { return _sv().checkPatrolMileageAnomaly ? _sv().checkPatrolMileageAnomaly.apply(null, arguments) : undefined; }
  function markVehicleRepaired() { return _sv().markVehicleRepaired ? _sv().markVehicleRepaired.apply(null, arguments) : undefined; }
  function restoreVehicleFault() { return _sv().restoreVehicleFault ? _sv().restoreVehicleFault.apply(null, arguments) : undefined; }
  function updateVehicleFaultSolution() { return _sv().updateVehicleFaultSolution ? _sv().updateVehicleFaultSolution.apply(null, arguments) : undefined; }
  function deleteVehicleFaultPermanently() { return _sv().deleteVehicleFaultPermanently ? _sv().deleteVehicleFaultPermanently.apply(null, arguments) : undefined; }
  function formatRepairVehiclesReportLine() { return _sv().formatRepairVehiclesReportLine ? _sv().formatRepairVehiclesReportLine.apply(null, arguments) : undefined; }
  function openReportVehicleFaultModal() { return _sv().openReportVehicleFaultModal ? _sv().openReportVehicleFaultModal.apply(null, arguments) : undefined; }
  function findLastEndKmForVehicle() { return _sv().findLastEndKmForVehicle ? _sv().findLastEndKmForVehicle.apply(null, arguments) : undefined; }
  function openVehicleManagerModal() { return _sv().openVehicleManagerModal ? _sv().openVehicleManagerModal.apply(null, arguments) : undefined; }
  function formatKm() { return _sv().formatKm ? _sv().formatKm.apply(null, arguments) : undefined; }
  function parseOptionalNumber() { return _sv().parseOptionalNumber ? _sv().parseOptionalNumber.apply(null, arguments) : undefined; }
  function calcRangeDistance() { return _sv().calcRangeDistance ? _sv().calcRangeDistance.apply(null, arguments) : undefined; }
  function normalizeVehicles() { return _sv().normalizeVehicles ? _sv().normalizeVehicles.apply(null, arguments) : undefined; }
  function normalizeMobileVehicles() { return _sv().normalizeMobileVehicles ? _sv().normalizeMobileVehicles.apply(null, arguments) : undefined; }
  function calcVehicleGroupMileage() { return _sv().calcVehicleGroupMileage ? _sv().calcVehicleGroupMileage.apply(null, arguments) : undefined; }
  function calculateMileageSummary() { return _sv().calculateMileageSummary ? _sv().calculateMileageSummary.apply(null, arguments) : undefined; }


  /**
   * 判断草稿是否包含用户已填写的实质内容（用于显示“草稿已实时暂存”徽标）。
   * @param {object} d - 草稿对象
   * @returns {boolean} 是否有实质内容
   */
  function hasDraftContent(d) {
    if (!d || typeof d !== "object") {
      return false;
    }
    if (d.editingId || (Number(d.mobilePeople) || 0) > 0) {
      return true;
    }
    if (
      Array.isArray(d.vehicles) &&
      d.vehicles.some(function (v) {
        return (
          v &&
          (String(v.name || "").trim() !== "" ||
            String(v.startKm || "").trim() !== "" ||
            String(v.endKm || "").trim() !== "" ||
            String(v.directKm || "").trim() !== "")
        );
      })
    ) {
      return true;
    }
    if (
      Array.isArray(d.mobileVehicles) &&
      d.mobileVehicles.some(function (v) {
        return (
          v &&
          (String(v.name || "").trim() !== "" ||
            String(v.startKm || "").trim() !== "" ||
            String(v.endKm || "").trim() !== "" ||
            String(v.directKm || "").trim() !== "")
        );
      })
    ) {
      return true;
    }
    if (Array.isArray(d.obstacleHits) && d.obstacleHits.length > 0) {
      return true;
    }
    if (String(d.handoverNote || "").trim() !== "") {
      return true;
    }
    const ds = normalizeDailySummary(d);
    return (
      ds.facilityDefects > 0 ||
      ds.constructionChecked > 0 ||
      ds.constructionCorrected > 0 ||
      ds.roadObstacles > 0 ||
      countNonZeroExtraStats(ds) > 0
    );
  }

  /**
   * 进入“通讯稿灵感”子视图并同步右下角悬浮按钮状态。
   * @returns {void}
   */
  function openNewsIdeasView() {
    showNewsIdeas = true;
    App.renderCurrentTab();
    global.scrollTo(0, 0);
  }

  /**
   * 退出“通讯稿灵感”子视图返回当班情况。
   * @returns {void}
   */
  function closeNewsIdeasView() {
    showNewsIdeas = false;
    App.renderCurrentTab();
    global.scrollTo(0, 0);
  }

  /**
   * 打开“新建当班情况”快捷弹窗，选择日期与班次后初始化空白表单。
   * @returns {void}
   */
  function openNewShiftModal() {
    const form = document.createElement("div");

    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.className = "form-control";
    dateInput.value = App.Utils.formatDateOnly(new Date());

    const shiftSelect = document.createElement("select");
    shiftSelect.className = "form-control";
    SHIFTS.forEach(function (s) {
      const opt = document.createElement("option");
      opt.value = s.key;
      opt.textContent = s.name + "（" + s.timeRange + "）";
      shiftSelect.appendChild(opt);
    });
    shiftSelect.value = inferDefaultShiftKey();

    form.appendChild(App.UI.createFormGroup("当班日期", dateInput));
    form.appendChild(App.UI.createFormGroup("选择班次", shiftSelect));

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "确认后将新建一份空白当班巡查草稿（覆盖当前未保存草稿），并定位到填写区顶部。";
    form.appendChild(tip);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary";
    confirmBtn.textContent = "开始新建";

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);

    const close = App.UI.openModal({
      title: "新建当班巡查",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    confirmBtn.addEventListener("click", function () {
      draft = createDraft(shiftSelect.value);
      draft.date = dateInput.value || App.Utils.formatDateOnly(new Date());
      persistDraft();
      activeSubTab = "shift";
      showNewsIdeas = false;
      close();
      App.renderCurrentTab();
      global.scrollTo(0, 0);
      App.UI.showToast("已新建空白当班巡查", "success");
    });
  }

  /**
   * 返回当前当班情况视图下右下角悬浮 + 按钮的标签与点击行为。
   * @returns {{label: string, action: Function}} FAB 配置
   */
  function getFabConfig() {
    if (mobileWorkspace) return { hidden: true };
    if (showNewsIdeas) {
      return {
        label: "新增灵感",
        action: function () {
          if (App.Modules && App.Modules["news-ideas"]) {
            App.Modules["news-ideas"].openIdeaModal(null);
          }
        }
      };
    }
    if (activeSubTab === "patrolChecks") {
      if (App.Modules && App.Modules["patrol-checks"] && App.Modules["patrol-checks"].getFabConfig) {
        return App.Modules["patrol-checks"].getFabConfig();
      }
    }
    if (activeSubTab === "compensation") {
      return {
        label: "新增赔补偿项目行",
        action: function () {
          if (App.Modules && App.Modules.compensation && App.Modules.compensation.addEmptyItem) {
            App.Modules.compensation.addEmptyItem();
          }
        }
      };
    }
    return {
      label: "监控群快发",
      action: function () {
        if (App.Modules && App.Modules["quick-report"] && typeof App.Modules["quick-report"].openQuickReportModal === "function") {
          App.Modules["quick-report"].openQuickReportModal({ mode: "monitor" });
        } else {
          openNewShiftModal();
        }
      }
    };
  }

  /**
   * 按日期与创建时间倒序排列当班情况历史记录。
   * @param {Array<object>} logs - 历史记录数组
   * @returns {Array<object>} 排序后的新数组
   */
  function getSortedLogs(logs) {
    return (logs || []).slice().sort(function (a, b) {
      const da = String(a.date || "");
      const db = String(b.date || "");
      if (da !== db) {
        return db.localeCompare(da);
      }
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }

  /**
   * 按当前时间推测默认班次（提前 30 分钟切换，贴合交接班前提前进入工作台习惯）：
   * - 07:30–15:29：早班
   * - 15:30–23:29：中班
   * - 23:30–次日 07:29：晚班
   * @returns {"morning"|"middle"|"night"} 推荐班次键
   */
  function inferDefaultShiftKey() {
    const now = new Date();
    const totalMin = now.getHours() * 60 + now.getMinutes();
    if (totalMin >= 7 * 60 + 30 && totalMin < 15 * 60 + 30) {
      return "morning";
    }
    if (totalMin >= 15 * 60 + 30 && totalMin < 23 * 60 + 30) {
      return "middle";
    }
    return "night";
  }

  /**
   * 获取当前时间的“HH:mm”字符串，供撞障碍物记录默认时间使用。
   * @returns {string} 时:分
   */
  function getCurrentTimeHHmm() {
    const now = new Date();
    return String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  }

  const DEFAULT_OBSTACLE_HANDLING = "车辆已自行前往高速交警二大队处理";
  const OBSTACLE_VEHICLE_TYPES = ["小型轿车", "小型普通客车", "中型/大型货车", "其他车型"];

  /**
   * 将 "HH:mm" 时间格式转为中文公文格式 "HH时mm分"（如 "21:05" -> "21时05分"）。
   * @param {string} hhmm - 时间文本
   * @returns {string} 格式化时间
   */
  function formatTimeCN(hhmm) {
    const m = String(hhmm || "").trim().match(/^(\d{1,2})\s*[:：]\s*(\d{1,2})$/);
    if (!m) {
      return String(hhmm || "").trim();
    }
    return String(m[1]).padStart(2, "0") + "时" + String(m[2]).padStart(2, "0") + "分";
  }

  // 路面障碍物与冲卡车处置已独立拆至 js/modules/shift-obstacles-rush.js
  function _sor() { return (App.Modules && App.Modules["shift-obstacles-rush"]) || {}; }
  function buildObstacleScript() { return _sor().buildObstacleScript ? _sor().buildObstacleScript.apply(null, arguments) : ""; }


  /**
   * 自动计算本班施工“纠正违规（次）”联动数：
   * 统计本班「施工检查」中标记为问题整改（待整改/有本班整改记录）或已归档整改通知书 PDF 的记录数。
   * @param {string} dateStr - 当班日期 YYYY-MM-DD
   * @param {string} shiftKey - 当班班次
   * @returns {number} 自动统计次数
   */
  function computeLinkedConstructionCorrected(dateStr, shiftKey) {
    const data = App.getData ? App.getData() : null;
    if (!data || !Array.isArray(data.constructionSites)) {
      return 0;
    }
    let count = 0;
    data.constructionSites.forEach(function (site) {
      if (!site || typeof site !== "object") return;
      const logs = Array.isArray(site.rectifyLogs) ? site.rectifyLogs : [];
      logs.forEach(function (r) {
        if (r && r.shiftDate === dateStr && (!r.shiftKey || r.shiftKey === shiftKey)) {
          count += 1;
        }
      });
      const pdfs = Array.isArray(site.rectifyPdfs) ? site.rectifyPdfs : [];
      const shortDate = String(dateStr || "").slice(5); // MM-DD
      pdfs.forEach(function (pm) {
        if (pm && pm.createdAt && shortDate && String(pm.createdAt).indexOf(shortDate) === 0) {
          count += 1;
        }
      });
    });
    return count;
  }

  /**
   * 自动计算本班「清障（次）」联动数：
   * 扫描本班「事件跟踪」中描述/备注/自动标签包含“清障”“拖车”“拯救”的记录数。
   * @param {string} dateStr - 当班日期 YYYY-MM-DD
   * @returns {number} 自动统计次数
   */
  function computeLinkedClearanceCount(dateStr) {
    const data = App.getData ? App.getData() : null;
    if (!data || !Array.isArray(data.issues)) {
      return 0;
    }
    const kwRe = /清障|拖车|拯救/;
    let count = 0;
    data.issues.forEach(function (iss) {
      if (!iss || typeof iss !== "object") return;
      const createdDate = iss.createdAt ? App.Utils.formatDateOnly(new Date(iss.createdAt)) : "";
      if (createdDate !== dateStr) return;
      const hay = [
        iss.description,
        iss.note,
        Array.isArray(iss.autoTags) ? iss.autoTags.join(" ") : "",
        Array.isArray(iss.eventTypes) ? iss.eventTypes.join(" ") : ""
      ].join(" ");
      if (kwRe.test(hay)) {
        count += 1;
      }
    });
    return count;
  }

  function normalizeObstacleHits() { return _sor().normalizeObstacleHits ? _sor().normalizeObstacleHits.apply(null, arguments) : []; }
  function formatObstacleSummary() { return _sor().formatObstacleSummary ? _sor().formatObstacleSummary.apply(null, arguments) : ""; }
  function normalizeRushGateLogs() { return _sor().normalizeRushGateLogs ? _sor().normalizeRushGateLogs.apply(null, arguments) : []; }
  function buildRushGateScript() { return _sor().buildRushGateScript ? _sor().buildRushGateScript.apply(null, arguments) : ""; }
  function openRushGateModal() { return _sor().openRushGateModal ? _sor().openRushGateModal.apply(null, arguments) : undefined; }


  function createDraft(preferredShift) {
    return {
      editingId: null,
      date: App.Utils.formatDateOnly(new Date()),
      shiftKey: preferredShift || inferDefaultShiftKey(),
      crewName: loadLastCrewName(),
      shiftLocked: false,
      vehicles: [createVehicleEntry("", "patrol")],
      mobilePeople: 0,
      mobileTrips: 0,
      patrolHeadcount: 2,
      hasJointPolice: false,
      jointPolicePatrolCount: 0,
      congestionLogs: [],
      dailySummary: createEmptyDailySummary(),
      obstacleHits: [],
      rushGateLogs: [],
      handoverNote: ""
    };
  }

  const LAST_CREW_KEY = "luzheng_last_crew_name_v1";
  let historyLedgerExpanded = false;
  let histRangePreset = "month"; // "month" | "lastMonth" | "all" | "custom"
  let histCustomStart = "";
  let histCustomEnd = "";
  let histCrewFilter = "ALL";
  let histShiftFilter = "ALL";

  function loadLastCrewName() {
    try {
      return String(global.localStorage.getItem(LAST_CREW_KEY) || "A班").trim() || "A班";
    } catch (_) {
      return "A班";
    }
  }

  function saveLastCrewName(name) {
    try {
      global.localStorage.setItem(LAST_CREW_KEY, String(name || "").trim());
    } catch (_) {
      // 忽略异常
    }
  }

  function isDutyPhoneLocked() {
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    return Boolean(cfg && cfg.dutyPhoneMode);
  }

  // 班组/记录人预设管理已独立拆至 js/modules/shift-crew.js
  function _scr() { return (App.Modules && App.Modules["shift-crew"]) || {}; }
  function openCrewManagerModal() { return _scr().openCrewManagerModal ? _scr().openCrewManagerModal.apply(null, arguments) : undefined; }
  function getCrewPresets() { return _scr().getCrewPresets ? _scr().getCrewPresets.apply(null, arguments) : []; }
  function saveCrewPresets() { return _scr().saveCrewPresets ? _scr().saveCrewPresets.apply(null, arguments) : undefined; }


  function getNextShiftKey(shiftKey) {
    if (shiftKey === "morning") return "middle";
    if (shiftKey === "middle") return "night";
    return "morning";
  }

  function getShiftServiceAreaCount(dateStr, shiftKey) {
    const data = App.getData ? App.getData() : null;
    const logs = data && Array.isArray(data.serviceAreaLogs) ? data.serviceAreaLogs : [];
    return logs.filter(function (l) {
      return l && l.shiftDate === dateStr && l.shiftKey === shiftKey;
    }).length;
  }

  /**
   * 按「中队名称 + 当前班次」自动计算新系统填报中的「检查服务区」次数（不在界面外露，仅用于复制填报清单与归档）：
   * - 早班：二中队默认 8 次（双边各 4 次）；其他中队/默认 4 次（一边 2 次，共 4 次）
   * - 中班 / 晚班：默认 2 次（一边 1 次，共 2 次）
   * 若本班服务区模块实际记录次数高于默认值，取较大值。
   * @param {string} dateStr - 当班日期
   * @param {string} shiftKey - 班次键 morning / middle / night
   * @returns {number} 检查服务区次数
   */
  function getAutoServiceAreaChecks(dateStr, shiftKey) {
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    const squadName = cfg && cfg.squadName ? String(cfg.squadName) : "";
    let defVal = 2;
    if (shiftKey === "morning") {
      defVal = squadName.indexOf("二中队") !== -1 ? 8 : 4;
    }
    const logged = getShiftServiceAreaCount(dateStr, shiftKey);
    return Math.max(defVal, logged);
  }

  /**
   * 按新系统 23 项（3 列网格）顺序生成极简「复制填报清单」文本：
   * - 每日事件固定为 0（界面隐藏）
   * - 检查服务区由 getAutoServiceAreaChecks() 自动计算（界面隐藏）
   */
  function getJointPoliceSummary(rec) {
    const report = App.HolidayDailyReport;
    if (report && typeof report.computeShiftJointPoliceCounts === "function") return report.computeShiftJointPoliceCounts(rec);
    const mainCount = rec && rec.hasJointPolice ? 1 : 0;
    const mobileCount = normalizeVehicles(rec).filter(function (v) { return v.teamType === "mobile" && v.jointPolice; }).length;
    return { mainCount, mobileCount, total: mainCount + mobileCount || sanitizeCount(rec && rec.jointPolicePatrolCount, false) };
  }

  function buildNewSystemChecklistText(rec) {
    const dateStr = (rec && rec.date) || App.Utils.formatDateOnly(new Date());
    const shiftKey = (rec && rec.shiftKey) || "morning";
    const ds = normalizeDailySummary(rec);
    const linkedComp = getLinkedCompensationTotals(dateStr, shiftKey, ds);
    const effAcc = getEffectiveAccidentStats(ds, linkedComp.cases);
    const linkedCorrected = computeLinkedConstructionCorrected(dateStr, shiftKey);
    const rectNotices = Math.max(sanitizeCount(ds.constructionCorrected, false), linkedCorrected);
    const saChecks = getAutoServiceAreaChecks(dateStr, shiftKey);

    const pairs = [
      ["每日事件", 0],
      ["事故(宗)", effAcc.total],
      ["帮助救障车(次)", sanitizeCount(ds.brokenVehicleHelped, false)],
      ["检查服务区", saChecks],
      ["检查桥涵(次)", sanitizeCount(ds.bridgeChecks, false)],
      ["劝离路肩停放车辆", sanitizeCount(ds.shoulderVehicleRemoved, false)],
      ["劝离行人(人/次)", sanitizeCount(ds.pedestriansRemoved, false) + "/" + sanitizeCount(ds.pedestriansRemovedTimes, false)],
      ["开施工整改通知书", rectNotices],
      ["恢复中央活动栏杆", sanitizeCount(ds.medianBarrierRestored, false)],
      ["分流", sanitizeCount(ds.diversionCount, false)],
      ["清理桥下杂物", sanitizeCount(ds.bridgeDebrisCleared, false)],
      ["开停工整改通知书", sanitizeCount(ds.stopWorkNotices, false)],
      ["查处违章建筑", sanitizeCount(ds.illegalBuildChecked, false)],
      ["拆除违章建筑", sanitizeCount(ds.illegalBuildRemoved, false)],
      ["查处违章设置广告", sanitizeCount(ds.illegalAdChecked, false)],
      ["拆除违章广告", sanitizeCount(ds.illegalAdRemoved, false)],
      ["其他违章行为", sanitizeCount(ds.otherViolations, false)],
      ["组织宣传", sanitizeCount(ds.publicityEvents, false)],
      ["收回交通设施", sanitizeCount(ds.facilitiesRecovered, false)],
      ["保险案件宗数", Math.max(sanitizeCount(ds.insuranceCases, false), linkedComp.insuranceCases || 0)],
      ["发送服务区整改通知", sanitizeCount(ds.serviceAreaNotices, false)],
      ["发送拯救整改通知", sanitizeCount(ds.rescueNotices, false)],
      ["路产赔补偿(宗/元)", linkedComp.cases + "/" + App.Utils.formatMoney(linkedComp.amount)]
    ];

    const lines = [];
    for (let i = 0; i < pairs.length; i += 3) {
      const chunk = pairs.slice(i, i + 3).map(function (p) {
        return p[0] + "：" + p[1];
      });
      lines.push(chunk.join(" | "));
    }
    const joint = getJointPoliceSummary(rec).total;
    if (joint > 0) lines.push("路警联合巡查：" + joint + " 次");
    return lines.join("\n");
  }

  function buildShiftHistoryStats23(rec, ds, linkedComp, totalKm) {
    const effAcc = getEffectiveAccidentStats(ds, linkedComp.cases);
    const effLegal = getEffectiveLegalDocs(ds, linkedComp.cases);
    const saCount = getAutoServiceAreaChecks(rec.date, rec.shiftKey);
    return {
      巡查总里程km: Number(totalKm) || 0,
      机动班人数: sanitizeCount(rec.mobilePeople, false),
      每日事件: 0,
      检查服务区: saCount,
      报修缺陷处数: sanitizeCount(ds.facilityDefects, false),
      检查施工点个: sanitizeCount(ds.constructionChecked, false),
      纠正施工违规次: sanitizeCount(ds.constructionCorrected, false),
      处理路面障碍物处: sanitizeCount(ds.roadObstacles, false),
      撞障碍物记录起: normalizeObstacleHits(rec.obstacleHits).length,
      冲卡车处置次: sanitizeCount(ds.rushGateCount, false),
      冲卡车记录起: normalizeRushGateLogs(rec.rushGateLogs).length,
      交通事故宗: effAcc.total,
      涉及路产损害宗: effAcc.roadDamage,
      路产赔补偿宗: linkedComp.cases,
      路产赔补偿元: App.Utils.roundMoney ? App.Utils.roundMoney(linkedComp.amount) : Number(linkedComp.amount) || 0,
      保险理赔宗: sanitizeCount(ds.insuranceCases, false),
      保险理赔元: App.Utils.roundMoney ? App.Utils.roundMoney(ds.insuranceAmount) : Number(ds.insuranceAmount) || 0,
      发现违法行为宗: sanitizeCount(ds.illegalFound, false),
      纠正违法行为宗: sanitizeCount(ds.illegalCorrected, false),
      帮助故障车辆: sanitizeCount(ds.brokenVehicleHelped, false),
      告知执法局处理宗: sanitizeCount(ds.enforcementNotified, false),
      发出法律文书份: effLegal,
      劝离行人次: sanitizeCount(ds.pedestriansRemoved, false),
      恢复中央活动栏杆处: sanitizeCount(ds.medianBarrierRestored, false),
      分流次数次: sanitizeCount(ds.diversionCount, false)
    };
  }

  function formatHistoryChecklistText(h) {
    const shiftMeta = SHIFT_MAP[h.shiftKey] || SHIFTS[0];
    const st = h.stats23 || {};
    const lines = [
      "【班次归档填报清单】",
      "日期：" + (h.date || "") + " ｜ 班次：" + shiftMeta.name + " ｜ 班组/记录人：" + (h.crewName || "未填"),
      "归档时间：" + (h.archivedAt ? h.archivedAt.slice(0, 16).replace("T", " ") : "")
    ];
    Object.keys(st).forEach(function (k) {
      lines.push(k + "：" + st[k]);
    });
    const joint = getJointPoliceSummary(h).total;
    if (joint > 0) lines.push("路警联合巡查：" + joint + " 次");
    return lines.join("\n");
  }

  function exportShiftHistoryCsv(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      App.UI.showToast("当前筛选下暂无归档记录可导出", "warning");
      return;
    }
    const statKeys = [
      "巡查总里程km", "机动班人数", "每日事件", "检查服务区", "报修缺陷处数",
      "检查施工点个", "纠正施工违规次", "处理路面障碍物处", "撞障碍物记录起",
      "冲卡车处置次", "冲卡车记录起", "交通事故宗", "涉及路产损害宗",
      "路产赔补偿宗", "路产赔补偿元", "保险理赔宗", "保险理赔元",
      "发现违法行为宗", "纠正违法行为宗", "帮助故障车辆", "告知执法局处理宗",
      "发出法律文书份", "劝离行人次", "恢复中央活动栏杆处", "分流次数次"
    ];
    function esc(v) {
      const s = String(v === undefined || v === null ? "" : v);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    const header = ["归档ID", "日期", "班次", "班组/记录人", "归档时间"].concat(statKeys).concat(["交接班备注"]);
    const csvLines = [header.map(esc).join(",")];
    rows.forEach(function (h) {
      const shiftMeta = SHIFT_MAP[h.shiftKey] || SHIFTS[0];
      const st = h.stats23 || {};
      const row = [
        h.id || "",
        h.date || "",
        shiftMeta.name,
        h.crewName || "",
        h.archivedAt ? h.archivedAt.slice(0, 16).replace("T", " ") : ""
      ];
      statKeys.forEach(function (k) {
        row.push(st[k] !== undefined ? st[k] : 0);
      });
      row.push(h.handoverNote || "");
      csvLines.push(row.map(esc).join(","));
    });
    const stamp = App.Utils.formatDateOnly(new Date());
    App.Utils.triggerBlobDownload("\uFEFF" + csvLines.join("\r\n"), "班次归档台账_" + stamp + ".csv", "text/csv;charset=utf-8");
    App.UI.showToast("已导出 " + rows.length + " 条班次归档 CSV", "success");
  }

  /**
   * 规范化草稿车辆数组顺序：确保第 1 台车（索引 0）固定为巡查班，后续新增均为机动班，同时不丢失历史旧数据。
   * @param {Array<object>} list - 原始车辆数组
   * @returns {Array<object>} 排序后的车辆数组
   */
  function enforcePatrolFirstVehicles(list) {
    const arr = Array.isArray(list) ? list.slice() : [];
    if (arr.length === 0) {
      return [createVehicleEntry("", "patrol")];
    }
    const patrolIdx = arr.findIndex(function (v) {
      return v && v.teamType !== "mobile";
    });
    if (patrolIdx === -1) {
      // 全是机动班旧记录时，在首位补一条空巡查班位，保留原有全部机动班车辆
      arr.unshift(createVehicleEntry("", "patrol"));
    } else if (patrolIdx > 0) {
      const firstPatrol = arr.splice(patrolIdx, 1)[0];
      arr.unshift(firstPatrol);
    }
    arr[0].teamType = "patrol";
    return arr;
  }

  /**
   * 规范化从 localStorage 恢复的草稿对象，兼容旧版拆分的 mobileVehicles。
   * @param {object} raw - 原始草稿
   * @returns {object} 规范化后的草稿
   */
  function hydrateDraft(raw) {
    const base = createDraft();
    if (!raw || typeof raw !== "object") {
      return base;
    }
    const vehicles = enforcePatrolFirstVehicles(normalizeVehicles(raw));
    return {
      editingId: typeof raw.editingId === "string" && raw.editingId ? raw.editingId : null,
      date: typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : base.date,
      shiftId: typeof raw.shiftId === "string" ? raw.shiftId.trim() : "",
      orgId: raw.orgId,
      projectId: raw.projectId,
      squadId: raw.squadId,
      shiftKey: SHIFT_MAP[raw.shiftKey] ? raw.shiftKey : base.shiftKey,
      crewName: typeof raw.crewName === "string" ? raw.crewName : base.crewName,
      shiftLocked: Boolean(raw.shiftLocked),
      vehicles: vehicles,
      mobilePeople: sanitizeCount(raw.mobilePeople, false),
      mobileTrips: raw.mobileTrips == null ? vehicles.filter(function (v) { return v.teamType === "mobile"; }).length
        : sanitizeCount(raw.mobileTrips, false),
      totalDistance: sanitizeCount(raw.totalDistance, true),
      patrolHeadcount: sanitizeCount(raw.patrolHeadcount, false) || base.patrolHeadcount,
      hasJointPolice: typeof raw.hasJointPolice === "boolean" ? raw.hasJointPolice : undefined,
      jointPolicePatrolCount: sanitizeCount(raw.jointPolicePatrolCount, false),
      dailySummary: normalizeDailySummary(raw),
      obstacleHits: normalizeObstacleHits(raw.obstacleHits),
      rushGateLogs: normalizeRushGateLogs(raw.rushGateLogs),
      handoverNote: typeof raw.handoverNote === "string" ? raw.handoverNote : "",
      handoverFromCrew: typeof raw.handoverFromCrew === "string" ? raw.handoverFromCrew : "",
      acceptedAt: typeof raw.acceptedAt === "string" ? raw.acceptedAt : ""
    };
  }

  /**
   * 获取当前编辑中的表单草稿；首次打开或刷新页面时自动从 localStorage 恢复未保存草稿。
   * @returns {object} 当前草稿
   */
  function ensureDraft() {
    if (!draft) {
      if (!draftLoadedFromStorage && App.Storage && typeof App.Storage.loadShiftDraft === "function") {
        draftLoadedFromStorage = true;
        const savedDraft = App.Storage.loadShiftDraft();
        if (savedDraft) {
          draft = hydrateDraft(savedDraft);
        }
      }
      if (!draft) {
        draft = createDraft();
      }
    }
    draft.vehicles = enforcePatrolFirstVehicles(draft.vehicles);
    if (!draft.dailySummary || typeof draft.dailySummary !== "object") {
      draft.dailySummary = normalizeDailySummary(draft);
    }
    return draft;
  }

  function getPatrolShiftContext(current = ensureDraft()) {
    return {
      shiftId: current.shiftId || "",
      shiftDate: current.date,
      shiftType: current.shiftKey,
      acceptedAt: current.acceptedAt
    };
  }

  /**
   * 生成规整的交接班纯文本报告：自动剔除所有数值为 0 或空内容的项，仅导出有数据的记录。
   * @param {object} rec - 统计记录（草稿或已保存历史记录）
   * @returns {string} 规整纯文本
   */
  function isIssueClosedForHandover(ev) {
    if (!ev) return true;
    const st = String(ev.status || "").trim();
    return st === "已闭环" || st === "已销号" || st === "已办结" || st === "已完成" || st === "已归档" || Boolean(ev.archived);
  }

  function getHandoverEvents(events) {
    return (Array.isArray(events) ? events : []).filter(function (ev) {
      return ev && !ev.deleted && !ev.deletedAt && !isIssueClosedForHandover(ev) && ev.needShiftHandover === true;
    });
  }

  function getNonHandoverActiveEventsCount(events) {
    return (Array.isArray(events) ? events : []).filter(function (ev) {
      return ev && !ev.deleted && !ev.deletedAt && !isIssueClosedForHandover(ev) && ev.needShiftHandover !== true;
    }).length;
  }

  function formatIssueHandoverLineDedup(ev) {
    const desc = String((ev && ev.description) || "").trim();
    const stake = String((ev && ev.stake) || "").trim();
    const dir = String((ev && ev.direction) || "").trim();
    const prefix = [dir, stake].filter(Boolean).join("");
    if (prefix && desc.indexOf(prefix) === 0) return desc;
    if (stake && desc.indexOf(stake) === 0) return desc;
    return [prefix || stake, desc].filter(Boolean).join(" · ");
  }

  function isRepairTerminalStatus(status) {
    const s = String(status || "").trim();
    return s === "已闭环" || s === "已销号" || s === "已办结" || s === "已完成" || s === "已修复" || s === "已取消";
  }

  function extractBusinessDateFromRepair(ev) {
    if (!ev) return "";
    const direct = String(ev.reportedShiftDate || ev.repairDate || ev.reportedAt || ev.foundAt || ev.date || "").trim();
    const dm = direct.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
    if (dm) return dm[1] + "-" + String(dm[2]).padStart(2, "0") + "-" + String(dm[3]).padStart(2, "0");
    // 兜底：从单号解析业务日期（通用 8 位 YYYYMMDD，不硬编码前缀）
    const no = String(ev.repairNo || "");
    const nm = no.match(/(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
    if (nm) return nm[1] + "-" + nm[2] + "-" + nm[3];
    return "";
  }

  /**
   * 统一「本班新增未闭环报修」纯过滤函数（写入快照与读取旧快照共用，严禁使用 importedAt/syncedAt/updatedAt）。
   */
  function getShiftNewOpenRepairs(repairs, shiftMeta) {
    const m = shiftMeta || {};
    const targetShiftId = String(m.shiftId || "").trim();
    const targetDate = String(m.date || "").slice(0, 10);
    const targetShiftKey = String(m.shiftKey || "").trim();
    return (Array.isArray(repairs) ? repairs : []).filter(function (ev) {
      if (!ev || ev.deleted || ev.deletedAt) return false;
      if (isRepairTerminalStatus(ev.status)) return false;
      // 1. 优先按 shiftId 精确匹配
      if (targetShiftId && ev.shiftId) {
        return String(ev.shiftId) === targetShiftId;
      }
      // 2. 缺失 shiftId 时按业务报修日期/单号日期匹配，绝不放行缺日期全量历史
      const bizDate = extractBusinessDateFromRepair(ev);
      if (!bizDate || !targetDate || bizDate !== targetDate) return false;
      if (ev.reportedShiftKey && targetShiftKey && String(ev.reportedShiftKey) !== targetShiftKey) return false;
      return true;
    });
  }

  /**
   * 采集本班归档结构化明细快照（单一数据源；新增字段均为 optional，100% 兼容历史旧归档与云同步）。
   */
  function buildShiftArchiveDetailSnapshot(dateStr, shiftKey, rec) {
    const dAll = App.getData ? App.getData() : {};
    const dStr = String(dateStr || "");
    const sKey = String(shiftKey || "");
    const sites = Array.isArray(dAll.constructionSites) ? dAll.constructionSites : [];
    const pendingConstructions = sites.filter(function (s) {
      return s && !s.deleted && s.exitStatus !== "已撤场" && s.status !== "已结束" && s.entryStatus !== "不进场";
    }).map(function (s) {
      return {
        id: s.id, stake: s.stake || "", direction: s.direction || "", title: s.title || "",
        lanes: s.lanes || "", schedule: s.schedule || "", contractor: s.contractor || "",
        status: s.status || "", stage: s.stage || "", lastCheckedAt: s.lastCheckedAt || "",
        rectifyLogs: Array.isArray(s.rectifyLogs) ? s.rectifyLogs.slice() : []
      };
    });
    const checkedConstructions = sites.filter(function (s) {
      return s && !s.deleted && (s.lastCheckShiftDate === dStr && (!s.lastCheckShiftKey || s.lastCheckShiftKey === sKey));
    }).map(function (s) {
      return {
        id: s.id, stake: s.stake || "", direction: s.direction || "", title: s.title || "",
        lanes: s.lanes || "", schedule: s.schedule || "", contractor: s.contractor || "",
        status: s.status || "", lastCheckedAt: s.lastCheckedAt || "",
        rectifyLogs: Array.isArray(s.rectifyLogs) ? s.rectifyLogs.slice() : []
      };
    });
    const issuesAll = Array.isArray(dAll.issues) ? dAll.issues : [];
    const pendingIssues = getHandoverEvents(issuesAll).map(function (ev) {
      return {
        id: ev.id, description: ev.description || "", stake: ev.stake || "",
        direction: ev.direction || "", status: ev.status || "待处理",
        needShiftHandover: true,
        source: ev.source || "", foundAt: ev.foundAt || ev.date || "", note: ev.note || ""
      };
    });
    const nonHandoverOpenCount = getNonHandoverActiveEventsCount(issuesAll);
    const repairs = getShiftNewOpenRepairs(
      issuesAll.filter(function (ev) { return ev && !ev.deleted && Boolean(ev.countAsDefectReport || ev.repairNo); }),
      { shiftId: rec && rec.shiftId, date: dStr, shiftKey: sKey }
    ).map(function (ev) {
      return {
        id: ev.id, shiftId: ev.shiftId || "", repairNo: ev.repairNo || "", stake: ev.stake || "",
        description: ev.description || "", status: ev.status || "待处理",
        responsibleDept: ev.responsibleDept || "", repairDate: ev.repairDate || "",
        reportedShiftDate: ev.reportedShiftDate || "", reportedShiftKey: ev.reportedShiftKey || ""
      };
    });
    const comps = (Array.isArray(dAll.compensations) ? dAll.compensations : []).filter(function (c) {
      if (!c || c.deleted) return false;
      const cDate = String(c.date || c.occurredAt || "").slice(0, 10);
      return !dStr || !cDate || cDate === dStr;
    }).map(function (c) {
      return {
        id: c.id, plateNo: c.plateNo || c.plate || "", stake: c.stake || "",
        direction: c.direction || "", totalAmount: c.totalAmount, status: c.status || "",
        standardVersion: c.standardVersion || "",
        items: Array.isArray(c.items) ? c.items.map(function (it) {
          return {
            name: it.name || it.itemName || "", spec: it.spec || it.dimensions || "",
            unit: it.unit || "", quantity: it.quantity, unitPrice: it.unitPrice,
            subtotal: it.subtotal, length: it.length, width: it.width, height: it.height
          };
        }) : []
      };
    });
    const saLogs = (Array.isArray(dAll.serviceAreaLogs) ? dAll.serviceAreaLogs : []).filter(function (lg) {
      return lg && (!dStr || String(lg.date || "").slice(0, 10) === dStr);
    }).map(function (lg) {
      return {
        id: lg.id, areaName: lg.areaName || "", direction: lg.direction || "",
        checkTime: lg.checkTime || "", status: lg.rectifyStatus || lg.status || "正常",
        issue: lg.issue || lg.remark || ""
      };
    });
    const handovers = (App.Handover && typeof App.Handover.listShiftHandovers === "function")
      ? App.Handover.listShiftHandovers(dStr, sKey).map(function (h) {
          return { id: h.id, targetLabel: h.targetLabel || "", categoryLabel: h.categoryLabel || "", renderedText: h.renderedText || "", status: h.status || "pending" };
        })
      : [];
    return {
      schemaVersion: 1,
      handovers: handovers,
      pendingConstructions: pendingConstructions,
      checkedConstructions: checkedConstructions,
      pendingIssues: pendingIssues,
      nonHandoverOpenCount: nonHandoverOpenCount,
      repairs: repairs,
      compensations: comps,
      serviceAreaLogs: saLogs,
      obstacles: normalizeObstacleHits(rec && rec.obstacleHits),
      legalDocsCount: getEffectiveLegalDocs(normalizeDailySummary(rec || {}), comps.length)
    };
  }

  /**
   * 全屏深色「查看全文 ›」归档详情抽屉（与 buildHandoverReport 同源，兼容旧版无快照记录）。
   */
  function openArchivedShiftDetailDrawer(hist) {
    if (!hist) return;
    const lMeta = SHIFT_MAP[hist.shiftKey] || SHIFTS[0];
    const snap = hist.detailSnapshot || null;
    const reportText = buildHandoverReport(hist);
    const lP0 = (Array.isArray(hist.vehicles) && hist.vehicles[0]) ? hist.vehicles[0] : null;
    const overlay = document.createElement("div");
    overlay.className = "shd-drawer-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const closeDrawer = function () {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      document.body.classList.remove("shd-drawer-open");
    };

    const topBar = document.createElement("div");
    topBar.className = "shd-drawer-top";
    const headRow = document.createElement("div");
    headRow.className = "shd-drawer-head";
    const titleEl = document.createElement("strong");
    titleEl.textContent = (hist.date || "") + " " + (lMeta.name || "") + " · " + (hist.crewName || "未标注");
    const xBtn = document.createElement("button");
    xBtn.type = "button"; xBtn.className = "btn btn-sm btn-ghost-subtle"; xBtn.textContent = "关闭";
    xBtn.addEventListener("click", closeDrawer);
    headRow.appendChild(titleEl); headRow.appendChild(xBtn);
    topBar.appendChild(headRow);

    const metaLine = document.createElement("div");
    metaLine.className = "shd-drawer-meta";
    const archHm = hist.archivedAt ? String(hist.archivedAt).slice(11, 16) : "";
    const kmInfo = lP0 ? ([lP0.name || "", (lP0.startKm ? lP0.startKm + "→" : "") + (lP0.endKm || "") + (hist.totalDistance > 0 ? ("（" + formatKm(hist.totalDistance) + " km）") : "")].filter(Boolean).join(" · ")) : "";
    metaLine.textContent = [kmInfo, archHm ? ("归档 " + archHm) : ""].filter(Boolean).join(" · ") || "无车辆里程记录";
    topBar.appendChild(metaLine);

    const anchorRow = document.createElement("div");
    anchorRow.className = "shd-anchor-row";
    const drawerHandoverIssues = snap ? getHandoverEvents(snap.pendingIssues) : [];
    const drawerNonHandoverCnt = snap ? (typeof snap.nonHandoverOpenCount === "number" ? snap.nonHandoverOpenCount : getNonHandoverActiveEventsCount(snap.pendingIssues)) : 0;
    const drawerRepairs = snap ? getShiftNewOpenRepairs(snap.repairs, { shiftId: hist.shiftId, date: hist.date, shiftKey: hist.shiftKey }) : [];
    const sectionCounts = snap ? {
      overview: 0,
      handover: (snap.pendingConstructions || []).length + drawerHandoverIssues.length + (snap.handovers || []).length,
      construction: (snap.checkedConstructions || []).length,
      repair: drawerRepairs.length,
      case: (snap.compensations || []).length,
      doc: Number(snap.legalDocsCount || 0),
      sa: (snap.serviceAreaLogs || []).length,
      obstacle: (snap.obstacles || []).length
    } : { overview: 0 };

    const scrollBody = document.createElement("div");
    scrollBody.className = "shd-drawer-body";
    const sectionRefs = {};
    [
      ["overview", "概览"], ["handover", "待移交"], ["construction", "施工"], ["repair", "报修"],
      ["case", "案件"], ["doc", "文书"], ["sa", "服务区"], ["obstacle", "障碍物"]
    ].forEach(function (pair) {
      const k = pair[0];
      if (!snap && k !== "overview") return;
      const chip = document.createElement("button");
      chip.type = "button";
      const cnt = sectionCounts[k] || 0;
      chip.className = "shd-anchor-chip" + (k !== "overview" ? (cnt > 0 ? " has-count" : " is-zero") : " is-overview");
      chip.textContent = pair[1] + (k !== "overview" ? (" " + cnt) : "");
      chip.addEventListener("click", function () {
        if (sectionRefs[k] && typeof sectionRefs[k].scrollIntoView === "function") {
          sectionRefs[k].scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
      anchorRow.appendChild(chip);
    });
    topBar.appendChild(anchorRow);
    overlay.appendChild(topBar);

    function makePill(text, cls) {
      const sp = document.createElement("span");
      sp.className = "shd-pill" + (cls ? (" " + cls) : "");
      sp.textContent = text;
      return sp;
    }

    function appendTelOrText(container, text) {
      const raw = String(text || "").trim();
      if (!raw) return;
      const pm = raw.match(/(1\d{10}|0\d{2,3}-?\d{7,8})/);
      if (pm) {
        const namePart = raw.replace(/安全员\s*[:：]?\s*/g, "").replace(pm[1], "").trim();
        if (namePart) container.appendChild(makePill(namePart, "is-unit"));
        const a = document.createElement("a");
        a.href = "tel:" + pm[1].replace(/[^\d+]/g, "");
        a.className = "shd-pill is-tel";
        a.textContent = "📞 " + pm[1];
        container.appendChild(a);
      } else {
        container.appendChild(makePill(raw, "is-unit"));
      }
    }

    function makeSection(id, title, count, renderItems) {
      const sec = document.createElement("section");
      sec.className = "shd-section";
      sectionRefs[id] = sec;
      if (count === 0) {
        const row = document.createElement("div");
        row.className = "shd-empty-row";
        row.textContent = title + " · 0";
        sec.appendChild(row);
      } else {
        const h = document.createElement("div");
        h.className = "shd-sec-title";
        h.textContent = title + "（" + count + "）";
        sec.appendChild(h);
        renderItems(sec);
      }
      scrollBody.appendChild(sec);
    }

    const ovSec = document.createElement("section"); ovSec.className = "shd-section"; sectionRefs.overview = ovSec;
    if (!snap) {
      const legacyWarn = document.createElement("div");
      legacyWarn.className = "shd-legacy-warn";
      legacyWarn.textContent = "历史记录仅含旧版摘要/文本";
      ovSec.appendChild(legacyWarn);
    }
    if (snap) {
      const kpiBar = document.createElement("div");
      kpiBar.className = "shd-ov-grid";
      const totalKm = hist.totalDistance > 0 ? formatKm(hist.totalDistance) + "km" : "—";
      [
        ["巡查里程", totalKm, ""],
        ["待移交", sectionCounts.handover, sectionCounts.handover > 0 ? "is-amber" : "is-muted"],
        ["案件赔补", sectionCounts.case, sectionCounts.case > 0 ? "is-cyan" : "is-muted"],
        ["法律文书", sectionCounts.doc, sectionCounts.doc > 0 ? "is-cyan" : "is-muted"]
      ].forEach(function (it) {
        const cell = document.createElement("div");
        cell.className = "shd-ov-cell " + it[2];
        const v = document.createElement("div"); v.className = "shd-ov-val"; v.textContent = String(it[1]);
        const l = document.createElement("div"); l.className = "shd-ov-lbl"; l.textContent = it[0];
        cell.appendChild(v); cell.appendChild(l);
        kpiBar.appendChild(cell);
      });
      ovSec.appendChild(kpiBar);
      const rawDet = document.createElement("details");
      rawDet.className = "shd-raw-det";
      const rawSum = document.createElement("summary");
      rawSum.textContent = "展开原始纯文本交班报告";
      rawDet.appendChild(rawSum);
      const ovPre = document.createElement("pre");
      ovPre.className = "shd-report-pre";
      ovPre.textContent = reportText;
      rawDet.appendChild(ovPre);
      ovSec.appendChild(rawDet);
    } else {
      const ovPre = document.createElement("pre");
      ovPre.className = "shd-report-pre";
      ovPre.textContent = reportText;
      ovSec.appendChild(ovPre);
    }
    scrollBody.appendChild(ovSec);

    if (snap) {
      makeSection("handover", "待移交跟进", sectionCounts.handover, function (sec) {
        (snap.handovers || []).forEach(function (h) {
          const c = document.createElement("div"); c.className = "shd-item-card is-highlight";
          const top = document.createElement("div"); top.className = "shd-pill-row";
          top.appendChild(makePill(h.targetLabel || "下一班", "is-amber"));
          top.appendChild(makePill(h.categoryLabel || "移交", "is-neutral"));
          c.appendChild(top);
          const body = document.createElement("div"); body.className = "shd-card-main";
          body.textContent = h.renderedText || "";
          c.appendChild(body);
          sec.appendChild(c);
        });
        (snap.pendingConstructions || []).forEach(function (s) {
          const c = document.createElement("div"); c.className = "shd-item-card is-highlight";
          const top = document.createElement("div"); top.className = "shd-pill-row";
          top.appendChild(makePill("施工", "is-amber"));
          if (s.direction) top.appendChild(makePill(s.direction, "is-cyan"));
          if (s.stake) top.appendChild(makePill(s.stake, "is-stake"));
          c.appendChild(top);
          if (s.title) {
            const ttl = document.createElement("div"); ttl.className = "shd-card-main"; ttl.textContent = s.title;
            c.appendChild(ttl);
          }
          const bot = document.createElement("div"); bot.className = "shd-pill-row";
          if (s.schedule) bot.appendChild(makePill(s.schedule, "is-neutral"));
          if (s.contractor) appendTelOrText(bot, s.contractor);
          if (bot.childNodes.length > 0) c.appendChild(bot);
          sec.appendChild(c);
        });
        drawerHandoverIssues.forEach(function (ev) {
          const c = document.createElement("div"); c.className = "shd-item-card is-highlight";
          const top = document.createElement("div"); top.className = "shd-pill-row";
          top.appendChild(makePill("事件·" + (ev.status || "待处理"), "is-amber"));
          c.appendChild(top);
          const body = document.createElement("div"); body.className = "shd-card-main";
          body.textContent = formatIssueHandoverLineDedup(ev);
          c.appendChild(body);
          sec.appendChild(c);
        });
        if (drawerHandoverIssues.length === 0 && drawerNonHandoverCnt > 0) {
          const hint = document.createElement("div"); hint.className = "shd-sub-line";
          hint.textContent = "另有 " + drawerNonHandoverCnt + " 条未闭环事件在「事件跟踪」台账中查看";
          sec.appendChild(hint);
        }
      });
      makeSection("construction", "本班施工检查", sectionCounts.construction, function (sec) {
        (snap.checkedConstructions || []).forEach(function (s) {
          const c = document.createElement("div"); c.className = "shd-item-card";
          const top = document.createElement("div"); top.className = "shd-pill-row";
          if (s.stake) top.appendChild(makePill(s.stake, "is-stake"));
          if (s.direction) top.appendChild(makePill(s.direction, "is-cyan"));
          const hasProb = s.rectifyLogs && s.rectifyLogs.length > 0;
          top.appendChild(makePill(hasProb ? ("问题 " + s.rectifyLogs.length + " 条") : "正常", hasProb ? "is-amber" : "is-ok"));
          c.appendChild(top);
          if (s.title) {
            const ttl = document.createElement("div"); ttl.className = "shd-card-main"; ttl.textContent = s.title;
            c.appendChild(ttl);
          }
          const bot = document.createElement("div"); bot.className = "shd-pill-row";
          if (s.lanes) bot.appendChild(makePill(s.lanes, "is-neutral"));
          if (s.contractor) appendTelOrText(bot, s.contractor);
          if (bot.childNodes.length > 0) c.appendChild(bot);
          sec.appendChild(c);
        });
      });
      makeSection("repair", "本班新增报修", sectionCounts.repair, function (sec) {
        drawerRepairs.forEach(function (r) {
          const c = document.createElement("div"); c.className = "shd-item-card";
          const top = document.createElement("div"); top.className = "shd-pill-row";
          top.appendChild(makePill(r.repairNo || "无单号", "is-stake"));
          if (r.stake) top.appendChild(makePill(r.stake, "is-neutral"));
          if (r.status) top.appendChild(makePill(r.status, "is-cyan"));
          c.appendChild(top);
          if (r.description) {
            const body = document.createElement("div"); body.className = "shd-card-main"; body.textContent = r.description;
            c.appendChild(body);
          }
          if (r.responsibleDept) {
            const bot = document.createElement("div"); bot.className = "shd-sub-line"; bot.textContent = "责任单位：" + r.responsibleDept;
            c.appendChild(bot);
          }
          sec.appendChild(c);
        });
      });
      makeSection("case", "案件与路产赔（补）偿", sectionCounts.case, function (sec) {
        (snap.compensations || []).forEach(function (cp) {
          const c = document.createElement("div"); c.className = "shd-item-card";
          const head = document.createElement("div"); head.className = "shd-case-head";
          const left = document.createElement("div"); left.className = "shd-pill-row";
          if (cp.plateNo) left.appendChild(makePill(cp.plateNo, "is-stake"));
          if (cp.direction) left.appendChild(makePill(cp.direction, "is-cyan"));
          if (cp.stake) left.appendChild(makePill(cp.stake, "is-neutral"));
          head.appendChild(left);
          if (cp.totalAmount !== undefined) {
            const amt = document.createElement("span"); amt.className = "shd-amount-badge";
            amt.textContent = "合计 " + cp.totalAmount + " 元";
            head.appendChild(amt);
          }
          c.appendChild(head);
          (cp.items || []).forEach(function (it) {
            const li = document.createElement("div"); li.className = "shd-case-item";
            const dim = [it.length ? ("长" + it.length + "米") : "", it.width ? ("宽" + it.width + "米") : "", it.height ? ("高" + it.height + "米") : ""].filter(Boolean).join("×");
            const desc = document.createElement("span");
            desc.textContent = [it.name, dim || it.spec, it.quantity !== undefined ? (it.quantity + (it.unit || "")) : ""].filter(Boolean).join(" · ");
            const price = document.createElement("span"); price.className = "shd-case-sub";
            price.textContent = [it.unitPrice !== undefined ? ("单价" + it.unitPrice) : "", it.subtotal !== undefined ? (it.subtotal + "元") : ""].filter(Boolean).join(" · ");
            li.appendChild(desc); li.appendChild(price);
            c.appendChild(li);
          });
          sec.appendChild(c);
        });
      });
      makeSection("doc", "法律文书", sectionCounts.doc, function (sec) {
        const c = document.createElement("div"); c.className = "shd-item-card shd-doc-row";
        const lbl = document.createElement("span"); lbl.textContent = "本班关联法律文书";
        const badge = makePill(sectionCounts.doc + " 份", "is-cyan");
        c.appendChild(lbl); c.appendChild(badge);
        sec.appendChild(c);
      });
      makeSection("sa", "服务区检查", sectionCounts.sa, function (sec) {
        (snap.serviceAreaLogs || []).forEach(function (sa) {
          const c = document.createElement("div"); c.className = "shd-item-card";
          const top = document.createElement("div"); top.className = "shd-pill-row";
          if (sa.areaName) top.appendChild(makePill(sa.areaName, "is-stake"));
          if (sa.direction) top.appendChild(makePill(sa.direction, "is-cyan"));
          if (sa.checkTime) top.appendChild(makePill(sa.checkTime, "is-neutral"));
          if (sa.status) top.appendChild(makePill(sa.status, "is-ok"));
          c.appendChild(top);
          if (sa.issue) {
            const body = document.createElement("div"); body.className = "shd-card-main"; body.textContent = sa.issue;
            c.appendChild(body);
          }
          sec.appendChild(c);
        });
      });
      makeSection("obstacle", "障碍物处置与备注", sectionCounts.obstacle, function (sec) {
        (snap.obstacles || []).forEach(function (ob) {
          const c = document.createElement("div"); c.className = "shd-item-card";
          const top = document.createElement("div"); top.className = "shd-pill-row";
          if (ob.time) top.appendChild(makePill(ob.time, "is-neutral"));
          if (ob.direction) top.appendChild(makePill(ob.direction, "is-cyan"));
          if (ob.stake) top.appendChild(makePill(ob.stake, "is-stake"));
          c.appendChild(top);
          const body = document.createElement("div"); body.className = "shd-card-main";
          body.textContent = [ob.item || ob.type || "障碍物", ob.note].filter(Boolean).join(" · ");
          c.appendChild(body);
          sec.appendChild(c);
        });
        if (hist.handoverNote) {
          const n = document.createElement("div"); n.className = "shd-item-card";
          n.textContent = "交接重点备注：" + hist.handoverNote;
          sec.appendChild(n);
        }
      });
    }
    overlay.appendChild(scrollBody);

    const botBar = document.createElement("div");
    botBar.className = "shd-drawer-bottom";
    const cpAllBtn = document.createElement("button");
    cpAllBtn.type = "button"; cpAllBtn.className = "btn btn-primary shd-copy-main"; cpAllBtn.textContent = "复制全文报告";
    cpAllBtn.addEventListener("click", function () {
      App.Utils.copyText(reportText).then(function (ok) {
        App.UI.showToast(ok ? "已复制上一班交班报告" : "复制失败", ok ? "success" : "warning");
      });
    });
    botBar.appendChild(cpAllBtn);
    if (snap && (snap.pendingIssues || []).length > 0 && typeof App.switchTab === "function") {
      const goIssBtn = document.createElement("button");
      goIssBtn.type = "button"; goIssBtn.className = "btn btn-outline"; goIssBtn.textContent = "前往事件跟踪";
      goIssBtn.addEventListener("click", function () { closeDrawer(); App.switchTab("issues"); });
      botBar.appendChild(goIssBtn);
    }
    overlay.appendChild(botBar);

    document.body.classList.add("shd-drawer-open");
    document.body.appendChild(overlay);
  }

  function buildHandoverReport(rec) {
    const shiftMeta = SHIFT_MAP[rec.shiftKey] || SHIFTS[0];
    const mileage = calculateMileageSummary(rec);
    const people = sanitizeCount(rec.mobilePeople, false);
    const dateStr = rec.date || App.Utils.formatDateOnly(new Date());
    const weekday = App.Utils.getWeekdayInfo(dateStr).label;
    const ds = normalizeDailySummary(rec);
    const linkedComp = getLinkedCompensationTotals(dateStr, rec.shiftKey || shiftMeta.key, ds);

    // 第一行：「早班数据：/中班数据：/晚班数据：」，第二行：「2026-12-29  粤H91980，公里数195；」，后续各项带点号整齐排列
    const mainEntry = mileage.entries && mileage.entries[0] ? mileage.entries[0] : null;
    const mainVehName = mainEntry && mainEntry.vehicle && mainEntry.vehicle.name ? String(mainEntry.vehicle.name).trim() : "";
    const mainKmPart =
      mainEntry && mainEntry.distance > 0
        ? "，公里数" + formatKm(mainEntry.distance)
        : mainEntry && mainEntry.vehicle && String(mainEntry.vehicle.startKm || "").trim()
          ? "，接班" + String(mainEntry.vehicle.startKm).trim()
          : "";
    const headerTitle = shiftMeta.name + "数据：";
    const infoLine = dateStr + (mainVehName ? "  " + mainVehName : "") + mainKmPart + "；";
    const lines = [headerTitle, infoLine];
    // 若有多台巡查车则补充后续巡查车（不输出机动班）
    mileage.entries.slice(1).forEach(function (entry, idx) {
      const v = entry.vehicle || {};
      const label = v.name || "巡查车" + (idx + 2);
      if (entry.distance > 0) {
        lines.push("· " + label + "，公里数" + formatKm(entry.distance));
      }
    });

    // 仅输出非零的当班统计项（核心 4 项 + 收缩栏 10 项扩展统计）；全为 0 时不输出标题行
    const statLines = [];
    const joint = getJointPoliceSummary(rec).total;
    if (joint > 0) statLines.push("路警联合巡查：" + joint + " 次");
    if (ds.facilityDefects > 0) {
      statLines.push("发现报送道路、交安设施缺陷：" + ds.facilityDefects + " 处");
    }
    if (ds.constructionChecked > 0 || ds.constructionCorrected > 0) {
      statLines.push(
        "检查施工点：" +
          ds.constructionChecked +
          " 个" +
          (ds.constructionCorrected > 0 ? "（纠正违规 " + ds.constructionCorrected + " 次）" : "")
      );
    }
    if (ds.roadObstacles > 0) {
      statLines.push("处理路面障碍物：" + ds.roadObstacles + " 处");
    }
    if (linkedComp.cases > 0 || linkedComp.amount > 0) {
      statLines.push("处理路产损害赔偿：" + App.Utils.formatMoney(linkedComp.amount) + " 元 / " + linkedComp.cases + " 宗");
    }
    const effAcc = getEffectiveAccidentStats(ds, linkedComp.cases);
    if (effAcc.total > 0 || effAcc.roadDamage > 0) {
      statLines.push("发生交通事故/涉及路产损害：" + effAcc.total + " 宗 / " + effAcc.roadDamage + " 宗");
    }
    if (ds.insuranceAmount > 0 || ds.insuranceCases > 0) {
      statLines.push("处理路产保险理赔案件：" + App.Utils.formatMoney(ds.insuranceAmount) + " 元 / " + ds.insuranceCases + " 宗");
    }
    if (ds.illegalFound > 0) {
      statLines.push("发现违法行为：" + ds.illegalFound + " 宗");
    }
    if (ds.illegalCorrected > 0) {
      statLines.push("纠正违法行为：" + ds.illegalCorrected + " 宗");
    }
    if (ds.brokenVehicleHelped > 0) {
      statLines.push("帮助故障车：" + ds.brokenVehicleHelped + " 辆");
    }
    if (ds.enforcementNotified > 0) {
      statLines.push("告知交通综合行政执法局处理案件：" + ds.enforcementNotified + " 宗");
    }
    const effectiveLegalDocs = getEffectiveLegalDocs(ds, linkedComp.cases);
    if (effectiveLegalDocs > 0) {
      statLines.push("发出法律文书：" + effectiveLegalDocs + " 份");
    }
    if (ds.pedestriansRemoved > 0) {
      statLines.push("劝离行人：" + ds.pedestriansRemoved + " 人/次");
    }
    if (ds.medianBarrierRestored > 0) {
      statLines.push("恢复中央活动栏杆：" + ds.medianBarrierRestored + " 处");
    }
    if (ds.diversionCount > 0) {
      statLines.push("分流次数：" + ds.diversionCount + " 次");
    }
    if (ds.rushGateCount > 0) {
      statLines.push("冲卡车处置：" + ds.rushGateCount + " 次");
    }

    // 服务区检查次数（优先读取历史归档快照保存的 serviceAreaChecks，未归档时实时复用 getAutoServiceAreaChecks）
    const reportSaChecks = Number.isFinite(Number(rec.serviceAreaChecks))
      ? Number(rec.serviceAreaChecks)
      : (rec.stats23 && rec.stats23["检查服务区"] !== undefined)
        ? Number(rec.stats23["检查服务区"])
        : getAutoServiceAreaChecks(dateStr, rec.shiftKey || shiftMeta.key);
    statLines.push("检查服务区：" + (Number.isFinite(reportSaChecks) ? reportSaChecks : 0) + " 次");

    if (statLines.length > 0) {
      statLines.forEach(function (l) {
        lines.push("· " + l);
      });
    }

    // 仅在有本班施工问题整改或服务区巡查记录时输出
    const patrolMod = App.Modules && App.Modules["patrol-checks"];
    if (patrolMod && typeof patrolMod.buildShiftPatrolReportLines === "function") {
      const patrolLines = patrolMod.buildShiftPatrolReportLines(
        dateStr,
        rec.shiftKey || shiftMeta.key
      );
      if (Array.isArray(patrolLines)) {
        patrolLines.forEach(function (pl) {
          lines.push(pl);
        });
      }
    }

    // 仅在有撞障碍物记录（起数 > 0）时输出
    const validHits = normalizeObstacleHits(rec.obstacleHits);
    if (validHits.length > 0) {
      lines.push(formatObstacleSummary(validHits));
    }

    // 仅在有交接班备注时输出（过滤掉已由「占道施工移交」自动生成的重复行）
    const noteText = stripAutoHandoverLines(rec.handoverNote).trim();
    if (noteText) {
      lines.push("交接班备注：" + noteText);
    }

    return lines.join("\n");
  }

  function openObstacleHitModal() { return _sor().openObstacleHitModal ? _sor().openObstacleHitModal.apply(null, arguments) : undefined; }


  /**
   * 创建通用单手大按钮计数行（- / 数字输入 / +），供机动班人数使用。
   * @param {string} labelText - 显示名称
   * @param {number} initialValue - 初始数值
   * @param {Function} onValueChange - 数值变更回调
   * @returns {HTMLDivElement} 计数行元素
   */
  function createCounterRow(labelText, initialValue, onValueChange) {
    const row = document.createElement("div");
    row.className = "counter-row";

    const labelEl = document.createElement("span");
    labelEl.className = "counter-label";
    labelEl.textContent = labelText;

    const stepper = document.createElement("div");
    stepper.className = "counter-stepper";

    const minusBtn = document.createElement("button");
    minusBtn.type = "button";
    minusBtn.className = "counter-step-btn";
    minusBtn.setAttribute("aria-label", labelText + "减1");
    minusBtn.textContent = "−";

    const numInput = document.createElement("input");
    numInput.type = "number";
    numInput.inputMode = "numeric";
    numInput.min = "0";
    numInput.step = "1";
    numInput.className = "counter-value-input";
    numInput.setAttribute("aria-label", labelText);
    let currentVal = sanitizeCount(initialValue, false);
    numInput.value = String(currentVal);

    const plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "counter-step-btn is-plus";
    plusBtn.setAttribute("aria-label", labelText + "加1");
    plusBtn.textContent = "+";

    function applyValue(nextVal) {
      currentVal = sanitizeCount(nextVal, false);
      numInput.value = String(currentVal);
      onValueChange(currentVal);
    }

    minusBtn.addEventListener("click", function () {
      applyValue(currentVal - 1);
    });

    plusBtn.addEventListener("click", function () {
      applyValue(currentVal + 1);
    });

    numInput.addEventListener("input", function () {
      if (numInput.value === "") {
        currentVal = 0;
        onValueChange(0);
        return;
      }
      currentVal = sanitizeCount(numInput.value, false);
      onValueChange(currentVal);
    });

    numInput.addEventListener("blur", function () {
      applyValue(currentVal);
    });

    stepper.appendChild(minusBtn);
    stepper.appendChild(numInput);
    stepper.appendChild(plusBtn);
    row.appendChild(labelEl);
    row.appendChild(stepper);
    return row;
  }

  const AUTO_HANDOVER_LINE_RE = /^移交(?:早班|中班|晚班|夜班|下一班)跟进.+路面占道施工撤场情况$/;

  /**
   * 去除交接班备注中自动生成的占道施工移交行，保留用户手动备注。
   * @param {string} rawNote - 原备注文本
   * @returns {string} 仅含手动备注的文本
   */
  function stripAutoHandoverLines(rawNote) {
    return String(rawNote || "")
      .split(/\r?\n/)
      .filter(function (line) {
        const t = line.trim();
        return t && !AUTO_HANDOVER_LINE_RE.test(t);
      })
      .join("\n");
  }

  /**
   * 将当前未撤场施工移交文案与手动备注合并（自动去重，不覆盖用户手写内容）。
   * @param {string} rawNote - 原备注文本
   * @param {string[]} autoLines - 最新生成的移交文案数组
   * @returns {string} 合并后的备注文本
   */
  function mergeHandoverLinesIntoNote(rawNote, autoLines) {
    const manual = stripAutoHandoverLines(rawNote).trim();
    const seen = new Set();
    const dedupAuto = (Array.isArray(autoLines) ? autoLines : []).filter(function (line) {
      const t = String(line || "").trim();
      if (!t || seen.has(t)) return false;
      seen.add(t);
      return true;
    });
    if (manual && dedupAuto.length > 0) {
      return manual + "\n" + dedupAuto.join("\n");
    }
    return manual || dedupAuto.join("\n");
  }

  /**
   * 创建单数值统计卡片（支持 - / 直接输入 / +，实时暂存草稿）。
   * @param {{label: string, unit: string, value: number, onChange: Function}} cfg - 配置
   * @returns {HTMLDivElement} 卡片节点
   */
  function createStatSingleCell(cfg) {
    const isCompact = Boolean(cfg && cfg.compact);
    const cell = document.createElement("div");
    cell.className = "gd-stat-cell" + (isCompact ? " is-compact" : "");

    const head = document.createElement("div");
    head.className = "gd-stat-head";
    const label = document.createElement("span");
    label.className = "gd-stat-label";
    label.textContent = cfg.label;
    head.appendChild(label);
    if (cfg.unit) {
      const unit = document.createElement("span");
      unit.className = isCompact ? "gd-stat-unit-inline" : "gd-stat-unit";
      unit.textContent = isCompact ? "（" + cfg.unit + "）" : cfg.unit;
      head.appendChild(unit);
    }
    cell.appendChild(head);

    const ctrl = document.createElement("div");
    ctrl.className = "gd-stepper";

    let val = sanitizeCount(cfg.value, false);
    const minus = document.createElement("button");
    minus.type = "button";
    minus.className = "gd-step-btn";
    minus.setAttribute("aria-label", cfg.label + "减1");
    minus.textContent = "−";

    const input = document.createElement("input");
    input.type = cfg.stableCounter ? "text" : "number";
    input.inputMode = "numeric";
    if (!cfg.stableCounter) {
      input.min = "0";
      input.step = "1";
    }
    input.className = "gd-num-input";
    input.setAttribute("aria-label", cfg.label);
    input.value = String(val);

    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "gd-step-btn is-plus";
    plus.setAttribute("aria-label", cfg.label + "加1");
    plus.textContent = "+";

    function sync(next) {
      val = sanitizeCount(next, false);
      input.value = String(val);
      cfg.onChange(val);
    }

    if (cfg.stableCounter) {
      App.NumericInputs.bindCounterField(input, minus, plus, {
        onChange: cfg.onChange,
        onCommit: cfg.onChange
      });
    } else {
      minus.addEventListener("click", function () {
        sync(val - 1);
      });
      plus.addEventListener("click", function () {
        sync(val + 1);
      });
      input.addEventListener("input", function () {
        val = input.value === "" ? 0 : sanitizeCount(input.value, false);
        cfg.onChange(val);
      });
      input.addEventListener("blur", function () {
        sync(val);
      });
    }

    ctrl.appendChild(minus);
    ctrl.appendChild(input);
    ctrl.appendChild(plus);
    cell.appendChild(ctrl);
    return cell;
  }

  /**
   * 渲染「当班情况」主视图（含“班次与交接 / 赔补偿计算”双子 Tab）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const outerWrap = document.createElement("div");
    outerWrap.className = "section-stack";

    if (showNewsIdeas) {
      if (App.Modules && App.Modules["news-ideas"]) {
        App.Modules["news-ideas"].render(outerWrap, {
          onBack: closeNewsIdeasView
        });
      }
      container.appendChild(outerWrap);
      return;
    }

    const current = ensureDraft();
    const dutyStatus = current.editingId ? "active" : loadDutyStatus(current);
    if (mobileWorkspace) {
      if (dutyStatus === "idle" && !isDutyPhoneLocked() && mobileWorkspace.inScope()) {
        container.appendChild(mobileWorkspace.body);
        mobileWorkspace.refreshTemplates();
        return;
      }
      mobileWorkspace.dispose();
      mobileWorkspace = null;
    }
    const dutyGateActive = isDutyPhoneLocked() && dutyStatus !== "active";
    if (dutyGateActive && activeSubTab !== "shift") {
      activeSubTab = "shift";
    }
    if (!SHOW_CONSTRUCTION_CHECK_TAB && activeSubTab === "patrolChecks") {
      activeSubTab = "shift";
    }

    if (activeSubTab === "compensation") {
      const backBar = document.createElement("div");
      backBar.style.display = "flex";
      backBar.style.alignItems = "center";
      backBar.style.justifyContent = "space-between";
      backBar.style.gap = "8px";
      backBar.style.marginBottom = "10px";
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "btn btn-sm btn-outline";
      backBtn.textContent = "← 返回当班巡查";
      backBtn.addEventListener("click", function () {
        activeSubTab = "shift";
        App.renderCurrentTab();
      });
      const pageTitle = document.createElement("strong");
      pageTitle.style.fontSize = "14px";
      pageTitle.textContent = "路产赔补偿计算";
      backBar.appendChild(backBtn);
      backBar.appendChild(pageTitle);
      outerWrap.appendChild(backBar);
      if (App.Modules && App.Modules.compensation) {
        App.Modules.compensation.render(outerWrap);
      }
      container.appendChild(outerWrap);
      return;
    }

    const rawDataForTab = App.getData ? App.getData() : {};
    const pcModForTab = App.Modules && App.Modules["patrol-checks"];
    const tabSiteList =
      pcModForTab && typeof pcModForTab.getConstructionSites === "function"
        ? pcModForTab.getConstructionSites()
        : Array.isArray(rawDataForTab.constructionSites)
          ? rawDataForTab.constructionSites
          : [];
    const activeConstructionCount = tabSiteList.filter(function (s) {
      if (!s || s.status === "已结束" || s.entryStatus === "不进场") return false;
      if (pcModForTab && typeof pcModForTab.isNonLaneWork === "function" && pcModForTab.isNonLaneWork(s)) return false;
      if (s.category === "不占道备查" || s.isNonLane === true || s.jobCategory === "nonLane") return false;
      if (pcModForTab && typeof pcModForTab.isPastConstructionSite === "function" && pcModForTab.isPastConstructionSite(s)) return false;
      return true;
    }).length;

    // 统一全量施工详情弹窗（顶栏日期行「施工」按钮与班组卡「施工 X」胶囊共用同一入口与计数源）
    function openAllConstructionDetailsModal() {
      const pcM = App.Modules && App.Modules["patrol-checks"];
      if (!pcM || typeof pcM.render !== "function") {
        App.UI.showToast("施工管理模块暂不可用", "warning");
        return;
      }
      const savedScrollY = global.scrollY || 0;
      const body = document.createElement("div");
      body.className = "section-stack";

      const host = document.createElement("div");
      host.className = "section-stack";
      body.appendChild(host);

      let subtitleElRef = null;
      function computeHeaderSubtitle() {
        const allRaw = pcM.getConstructionSites ? pcM.getConstructionSites() : [];
        const validLane = allRaw.filter(function (s) {
          if (!s) return false;
          if (typeof pcM.isNonLaneWork === "function" && pcM.isNonLaneWork(s)) return false;
          if (s.category === "不占道备查" || s.isNonLane === true || s.jobCategory === "nonLane") return false;
          return true;
        });
        const endedCnt = validLane.filter(function (s) { return s.status === "已结束" || s.exitStatus === "已撤场"; }).length;
        const activeAllNow = validLane.filter(function (s) { return s.status !== "已结束" && s.exitStatus !== "已撤场" && s.entryStatus !== "不进场"; }).length;
        const routeSummaryNow = typeof pcM.getActiveRouteSummary === "function" ? pcM.getActiveRouteSummary() : null;
        const routeHitCnt = routeSummaryNow ? Number(routeSummaryNow.constructionCount || 0) : 0;
        const otherCnt = Math.max(0, activeAllNow - routeHitCnt);
        return "全量 " + activeAllNow + " 处未撤场 · 当班命中 " + routeHitCnt + " 处 · 其他时段/路线 " + otherCnt + " 处 · 已撤场 " + endedCnt + " 处";
      }

      function renderModalHost() {
        if (subtitleElRef) {
          subtitleElRef.textContent = computeHeaderSubtitle();
        }
        host.textContent = "";
        pcM.render(host, { hideServiceArea: true, onRerender: renderModalHost });
      }
      renderModalHost();

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn btn-outline modal-return-btn";
      closeBtn.textContent = "返回当班巡查";

      // 阻止 Escape 键自动关闭（仅允许通过固定底部「返回当班巡查」退出）
      const blockEsc = function (ev) {
        if (ev && ev.key === "Escape") {
          ev.stopPropagation();
          ev.preventDefault();
        }
      };
      global.document.addEventListener("keydown", blockEsc, true);

      const closeModal = App.UI.openModal({
        title: "总体施工详情",
        subtitle: computeHeaderSubtitle(),
        bodyEl: body,
        footerEl: closeBtn,
        closeOnBackdrop: false,
        fullscreen: true
      });
      // 绑定动态副标题节点，隐藏右上角 × 关闭按钮，仅保留固定底部「返回当班巡查」按钮
      const modalRootEl = global.document && global.document.getElementById("modal-root");
      if (modalRootEl) {
        const subs = modalRootEl.querySelectorAll(".modal-subtitle");
        if (subs.length > 0) subtitleElRef = subs[subs.length - 1];
        const closeXs = modalRootEl.querySelectorAll(".modal-close-btn");
        if (closeXs.length > 0) {
          closeXs[closeXs.length - 1].style.display = "none";
        }
      }
      closeBtn.addEventListener("click", function () {
        global.document.removeEventListener("keydown", blockEsc, true);
        if (pcM && typeof pcM.render === "function") {
          const dummy = document.createElement("div");
          pcM.render(dummy, { hideServiceArea: true, onRerender: null });
        }
        closeModal();
        App.renderCurrentTab();
        global.requestAnimationFrame(function () {
          if (typeof global.scrollTo === "function") global.scrollTo(0, savedScrollY);
        });
      });
    }

    // 当「施工检查」已隐藏且仅剩单个主视图时，自动收起孤立的双列 Tab 外壳，直达日期栏
    if (SHOW_CONSTRUCTION_CHECK_TAB) {
      const subTabs = document.createElement("div");
      subTabs.className = "sub-tabs sub-tabs-2";
      [
        { key: "shift", label: "当班巡查" },
        { key: "patrolChecks", label: activeConstructionCount > 0 ? "施工检查 (" + activeConstructionCount + ")" : "施工检查" }
      ].forEach(function (tab) {
        const btn = document.createElement("button");
        btn.type = "button";
        const tabLocked = dutyGateActive && tab.key !== "shift";
        btn.className = "sub-tab-btn" + (activeSubTab === tab.key ? " is-active" : "");
        btn.textContent = tab.label;
        if (tabLocked) {
          btn.style.opacity = "0.45";
          btn.title = "值班手机模式：请先完成接班并开始巡查";
        }
        btn.addEventListener("click", function () {
          if (tabLocked) {
            App.UI.showToast("值班手机模式：请先完成接班并点击「开始巡查」", "warning");
            return;
          }
          if (activeSubTab !== tab.key) {
            activeSubTab = tab.key;
            App.renderCurrentTab();
          }
        });
        subTabs.appendChild(btn);
      });
      outerWrap.appendChild(subTabs);

      if (activeSubTab === "patrolChecks") {
        if (App.Modules && App.Modules["patrol-checks"]) {
          App.Modules["patrol-checks"].render(outerWrap);
        }
        container.appendChild(outerWrap);
        return;
      }
    }

    const dataForCount = App.getData();
    const ideaCount = Array.isArray(dataForCount.newsIdeas) ? dataForCount.newsIdeas.length : 0;

    const data = App.getData();
    const activeShift = SHIFT_MAP[current.shiftKey] || SHIFTS[0];
    const weekdayInfo = App.Utils.getWeekdayInfo(current.date);
    const fixedDayReminder = getWeekdayFixedReminder(current.date, current.shiftKey);
    const linkedComp = getLinkedCompensationTotals(current.date, current.shiftKey, current.dailySummary);
    const wrap = outerWrap;

    // ==================== 0. 「待接班」蓝色主题空白页（dutyStatus === 'idle'） ====================
    if (dutyStatus === "idle") {
      const idleStage = document.createElement("section");
      idleStage.className = "duty-idle-stage";
      idleStage.setAttribute("aria-label", "待接班状态");

      const hasArchived =
        (Array.isArray(data.shiftHistory) && data.shiftHistory.length > 0) ||
        (Array.isArray(data.shiftLogs) && data.shiftLogs.length > 0);
      const activeSitesCount = (Array.isArray(data.constructionSites) ? data.constructionSites : []).filter(function (s) {
        return s && s.status !== "已结束" && s.entryStatus !== "不进场";
      }).length;
      const handoverEventsCount = getHandoverEvents(data.issues).length;
      const nonHandoverOpenCount = getNonHandoverActiveEventsCount(data.issues);

      const statusText = document.createElement("p");
      statusText.className = "duty-idle-status";
      statusText.textContent = hasArchived ? "当前待接班 · 上一班已归档" : "当前待接班 · 准备开启新班次";
      idleStage.appendChild(statusText);

      // 显示今天日期与星期几
      const todayDate = new Date();
      const todayStr = App.Utils.formatDateOnly(todayDate);
      const weekdayNames = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
      const weekdayStr = weekdayNames[todayDate.getDay()] || "";
      const todayPill = document.createElement("div");
      todayPill.className = "text-muted";
      todayPill.style.fontSize = "13px";
      todayPill.style.fontWeight = "600";
      todayPill.style.marginBottom = "4px";
      todayPill.textContent = todayStr + " · " + weekdayStr;
      idleStage.appendChild(todayPill);

      const handoverHint = document.createElement("div");
      handoverHint.className = "duty-idle-handover-pill";
      if (handoverEventsCount > 0) {
        handoverHint.textContent = "待移交跟进：施工 " + activeSitesCount + " 处 · 事件 " + handoverEventsCount + " 条";
      } else if (activeSitesCount > 0) {
        handoverHint.textContent = "待移交跟进：施工 " + activeSitesCount + " 处";
      } else {
        handoverHint.textContent = "待移交：无";
      }
      idleStage.appendChild(handoverHint);
      if (nonHandoverOpenCount > 0 && typeof App.switchTab === "function") {
        const trackLink = document.createElement("button");
        trackLink.type = "button";
        trackLink.className = "btn btn-sm btn-ghost-subtle";
        trackLink.style.cssText = "font-size:12px;margin-top:2px;padding:2px 8px;";
        trackLink.textContent = "事件跟踪待办 " + nonHandoverOpenCount + " 条 ›";
        trackLink.addEventListener("click", function () { App.switchTab("issues"); });
        idleStage.appendChild(trackLink);
      }

      // 上一班交接摘要卡（蓝白/深色双主题适配，完整展示上一班核心数据、车辆里程、其他非零项、备注与未修故障）
      const lastHist = (Array.isArray(data.shiftHistory) && data.shiftHistory.length > 0)
        ? data.shiftHistory[0]
        : null;
      const openFaults = typeof getAllVehicleFaults === "function" ? (getAllVehicleFaults() || []) : [];
      if (lastHist) {
        const lastCard = document.createElement("div");
        lastCard.className = "duty-last-card";
        const lMeta = SHIFT_MAP[lastHist.shiftKey] || { name: lastHist.shiftName || "" };
        const lVehs = Array.isArray(lastHist.vehicles) ? lastHist.vehicles : [];
        const lP0 = lVehs.find(function (v) { return v && v.role !== "mobile" && v.name; }) || lVehs[0] || null;
        const lSt = lastHist.stats23 || {};
        const lDs = lastHist.dailySummary || {};

        const headRow = document.createElement("div");
        headRow.className = "duty-last-head";
        const lTitle = document.createElement("div");
        lTitle.className = "duty-last-title";
        lTitle.textContent =
          "上一班：" + (lastHist.date || "") + " " + (lMeta.name || "") + " · " + (lastHist.crewName || "未标注");
        const detailBtn = document.createElement("button");
        detailBtn.type = "button";
        detailBtn.className = "duty-last-detail-btn";
        detailBtn.textContent = "查看全文 ›";
        detailBtn.addEventListener("click", function () {
          openArchivedShiftDetailDrawer(lastHist);
        });
        headRow.appendChild(lTitle);
        headRow.appendChild(detailBtn);
        lastCard.appendChild(headRow);

        if (lP0 && lP0.name) {
          const lVehLine = document.createElement("div");
          lVehLine.className = "duty-last-veh";
          const archTime = lastHist.archivedAt ? String(lastHist.archivedAt).slice(11, 16) : "";
          const kmSeg = (lP0.startKm ? "接班 " + lP0.startKm + " → " : "") +
            (lP0.endKm ? "交班 " + lP0.endKm + " km" : "未填交班公里数");
          lVehLine.textContent =
            "巡查车：" + lP0.name + " · " + kmSeg +
            (Number(lastHist.totalDistance || 0) > 0 ? "（行驶 " + formatKm(Number(lastHist.totalDistance)) + " km）" : "") +
            (archTime ? " · " + archTime + "归档" : "");
          lastCard.appendChild(lVehLine);
        }

        // 4 格核心数据概览（施工 / 障碍物 / 服务区 / 赔补偿与事故）
        const kSites = Number(lSt.检查施工点个 !== undefined ? lSt.检查施工点个 : (lDs.constructionChecked || 0));
        const kObs = Number(lSt.处理路面障碍物处 !== undefined ? lSt.处理路面障碍物处 : (lDs.roadObstacles || 0));
        const kSa = Number(lSt.检查服务区 !== undefined ? lSt.检查服务区 : 0);
        const kAcc = Number(lSt.交通事故宗 !== undefined ? lSt.交通事故宗 : (lDs.accidentTotal || 0));
        const kComp = Number(lSt.路产赔补偿元 !== undefined ? lSt.路产赔补偿元 : (lDs.compensationAmount || 0));
        const kCompCases = Number(lSt.路产赔补偿宗 !== undefined ? lSt.路产赔补偿宗 : (lDs.compensationCases || 0));

        const kpiGrid = document.createElement("div");
        kpiGrid.className = "duty-last-kpis";
        [
          { v: kSites + " 处", l: "检查施工" },
          { v: kObs + " 处", l: "障碍物" },
          { v: kSa + " 次", l: "服务区" },
          { v: kComp > 0 ? ("¥" + Math.round(kComp)) : (kAcc + " 宗"), l: kComp > 0 ? ("赔补" + kCompCases + "宗") : "交通事故" }
        ].forEach(function (item) {
          const box = document.createElement("div");
          box.className = "duty-last-kpi";
          const s = document.createElement("strong");
          s.textContent = item.v;
          const sp = document.createElement("span");
          sp.textContent = item.l;
          box.appendChild(s);
          box.appendChild(sp);
          kpiGrid.appendChild(box);
        });
        lastCard.appendChild(kpiGrid);

        // 其他非零业务标签（仅显示 >0 的项目，一目了然）
        const extraTags = [];
        const corr = Number(lSt.纠正施工违规次 !== undefined ? lSt.纠正施工违规次 : (lDs.constructionCorrected || 0));
        if (corr > 0) extraTags.push("纠正施工 " + corr + "次");
        const legal = Number(lSt.发出法律文书份 !== undefined ? lSt.发出法律文书份 : (lDs.legalDocsIssued || 0));
        if (legal > 0) extraTags.push("法律文书 " + legal + "份");
        const defects = Number(lSt.报修缺陷处数 !== undefined ? lSt.报修缺陷处数 : (lDs.facilityDefects || 0));
        if (defects > 0) extraTags.push("报修缺陷 " + defects + "处");
        const broken = Number(lSt.帮助故障车辆 !== undefined ? lSt.帮助故障车辆 : (lDs.brokenVehicleHelped || 0));
        if (broken > 0) extraTags.push("故障车 " + broken + "辆");
        const ped = Number(lSt.劝离行人次 !== undefined ? lSt.劝离行人次 : (lDs.pedestriansRemoved || 0));
        if (ped > 0) extraTags.push("劝离行人 " + ped + "人");
        const br = Number(lDs.bridgeChecks || 0);
        if (br > 0) extraTags.push("检查桥涵 " + br + "次");
        const mp = Number(lastHist.mobilePeople || 0);
        const mt = Number(lastHist.mobileTrips || 0);
        if (mp > 0 || mt > 0) extraTags.push("机动 " + mp + "人/" + mt + "趟");
        if (kComp > 0 && kAcc > 0) extraTags.push("事故 " + kAcc + "宗");
        if (extraTags.length > 0) {
          const tagsWrap = document.createElement("div");
          tagsWrap.className = "duty-last-tags";
          extraTags.forEach(function (t) {
            const tg = document.createElement("span");
            tg.className = "duty-last-tag";
            tg.textContent = t;
            tagsWrap.appendChild(tg);
          });
          lastCard.appendChild(tagsWrap);
        }

        const cleanNote = stripAutoHandoverLines(lastHist.handoverNote || "").trim();
        if (cleanNote) {
          const lNote = document.createElement("div");
          lNote.className = "duty-last-note";
          lNote.textContent = "交班备注：" + (cleanNote.length > 90 ? cleanNote.slice(0, 90) + "…" : cleanNote);
          lastCard.appendChild(lNote);
        }
        if (openFaults.length > 0) {
          const lFault = document.createElement("div");
          lFault.className = "duty-last-fault";
          lFault.textContent = "⚠ 未修车辆故障：" + openFaults.length + " 项（" + openFaults.slice(0, 2).map(function (f) { return f.vehicleName || "车辆"; }).join("、") + "）";
          lastCard.appendChild(lFault);
        }
        idleStage.appendChild(lastCard);
      }

      // 值班手机定期备份提醒（超 3 天或归档新增 ≥10 班未备份时提醒）
      const lastBakAt = App.Storage && App.Storage.loadLastBackupAt ? App.Storage.loadLastBackupAt() : 0;
      const allHistArr = Array.isArray(data.shiftHistory) ? data.shiftHistory : [];
      const shiftsSinceBak = lastBakAt
        ? allHistArr.filter(function (h) { return h && (Number(h.createdAt) || 0) > lastBakAt; }).length
        : allHistArr.length;
      const daysSinceBak = lastBakAt ? Math.floor((Date.now() - lastBakAt) / 86400000) : 999;
      if (allHistArr.length > 0 && (daysSinceBak >= 3 || shiftsSinceBak >= 10)) {
        const bakAlert = document.createElement("button");
        bakAlert.type = "button";
        bakAlert.className = "duty-bak-alert";
        bakAlert.textContent = lastBakAt
          ? ("⚠ 距上次备份已 " + daysSinceBak + " 天（新增 " + shiftsSinceBak + " 班），点此立即备份")
          : ("⚠ 尚未备份数据（已有 " + allHistArr.length + " 班归档），点此立即备份");
        bakAlert.addEventListener("click", function () {
          if (typeof App.openDataBackupModal === "function") {
            App.openDataBackupModal();
          }
        });
        idleStage.appendChild(bakAlert);
      }

      const idleCrewPresets = getCrewPresets();
      const dutyModeOn = isDutyPhoneLocked();
      // 值班手机模式下严禁默认预选上一班班组，强制接班班组亲手点选防混班
      let selectedIdleCrew = dutyModeOn ? "" : (current.crewName || loadLastCrewName() || "");
      if (selectedIdleCrew && idleCrewPresets.indexOf(selectedIdleCrew) === -1) {
        selectedIdleCrew = dutyModeOn ? "" : (idleCrewPresets[0] || "");
      }
      if (!selectedIdleCrew && !dutyModeOn && idleCrewPresets.length > 0) {
        selectedIdleCrew = idleCrewPresets[0];
      }

      const crewPickWrap = document.createElement("div");
      crewPickWrap.className = "duty-idle-crew-wrap";
      const crewPickTitle = document.createElement("div");
      crewPickTitle.className = "duty-idle-crew-label";
      crewPickTitle.textContent = dutyModeOn ? "请先点选本班接班班组（防混班）" : "选择接班班组";
      crewPickWrap.appendChild(crewPickTitle);

      const crewChipRow = document.createElement("div");
      crewChipRow.className = "duty-idle-crew-chips";
      const syncIdleCrewChips = function () {
        Array.from(crewChipRow.children).forEach(function (el) {
          el.classList.toggle("is-active", el.getAttribute("data-crew") === selectedIdleCrew);
        });
      };
      idleCrewPresets.forEach(function (name) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "duty-idle-crew-chip" + (name === selectedIdleCrew ? " is-active" : "");
        chip.setAttribute("data-crew", name);
        chip.textContent = name;
        chip.addEventListener("click", function () {
          selectedIdleCrew = name;
          current.crewName = name;
          saveLastCrewName(name);
          syncIdleCrewChips();
        });
        crewChipRow.appendChild(chip);
      });
      crewPickWrap.appendChild(crewChipRow);
      idleStage.appendChild(crewPickWrap);

      // 选择班次（早班 / 中班 / 晚班，默认按当前时间自动推断）
      let selectedIdleShiftKey = current.shiftKey || inferDefaultShiftKey();
      const shiftPickWrap = document.createElement("div");
      shiftPickWrap.className = "duty-idle-crew-wrap";
      const shiftPickTitle = document.createElement("div");
      shiftPickTitle.className = "duty-idle-crew-label";
      shiftPickTitle.textContent = "选择接班班次";
      shiftPickWrap.appendChild(shiftPickTitle);

      const shiftChipRow = document.createElement("div");
      shiftChipRow.className = "duty-idle-crew-chips duty-idle-shift-chips";
      const syncIdleShiftChips = function () {
        Array.from(shiftChipRow.children).forEach(function (el) {
          el.classList.toggle("is-active", el.getAttribute("data-shift") === selectedIdleShiftKey);
        });
      };
      SHIFTS.forEach(function (s) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "duty-idle-crew-chip" + (s.key === selectedIdleShiftKey ? " is-active" : "");
        chip.setAttribute("data-shift", s.key);
        chip.textContent = s.name + " " + s.timeRange;
        chip.addEventListener("click", function () {
          selectedIdleShiftKey = s.key;
          current.shiftKey = s.key;
          syncIdleShiftChips();
        });
        shiftChipRow.appendChild(chip);
      });
      shiftPickWrap.appendChild(shiftChipRow);
      idleStage.appendChild(shiftPickWrap);

      const startDutyBtn = document.createElement("button");
      startDutyBtn.type = "button";
      startDutyBtn.className = "duty-idle-start-btn";
      startDutyBtn.textContent = "开始接班";
      startDutyBtn.addEventListener("click", function () {
        if (!selectedIdleCrew) {
          App.UI.showToast("请先点选接班班组", "warning");
          return;
        }
        dutySetupFromActive = false;
        current.date = App.Utils.formatDateOnly(new Date());
        current.shiftKey = selectedIdleShiftKey || inferDefaultShiftKey();
        current.shiftId = "";
        current.crewName = selectedIdleCrew;
        current.handoverFromCrew = lastHist ? String(lastHist.crewName || "") : "";
        current.acceptedAt = new Date().toISOString();
        saveLastCrewName(selectedIdleCrew);
        current.shiftLocked = false;
        saveDutyStatus("setup");
        persistDraft({ silent: true });
        App.renderCurrentTab();
      });
      idleStage.appendChild(startDutyBtn);
      const mobile = App.Modules && App.Modules["mobile-squad"];
      if (!dutyModeOn && mobile && mobile.createWorkspace) {
        const mobileBtn = document.createElement("button");
        mobileBtn.type = "button";
        mobileBtn.className = "btn btn-outline duty-idle-mobile-btn";
        mobileBtn.textContent = "进入机动班模式";
        mobileBtn.addEventListener("click", function () {
          if (isDutyPhoneLocked() || loadDutyStatus(current) !== "idle") return;
          mobileWorkspace = mobile.createWorkspace({
            date: todayStr, shiftKey: selectedIdleShiftKey, crewName: selectedIdleCrew, vehicles: []
          }, {
            parseLegacy: parseMobileTeamReport,
            onBack: function () {
              mobileWorkspace = null;
              App.renderCurrentTab();
            }
          });
          App.renderCurrentTab();
        });
        idleStage.appendChild(mobileBtn);
      }

      const linksRow = document.createElement("div");
      linksRow.className = "duty-idle-links";

      const importLinkBtn = document.createElement("button");
      importLinkBtn.type = "button";
      importLinkBtn.className = "duty-idle-link-btn";
      importLinkBtn.textContent = "粘贴导入交办/交班";
      importLinkBtn.addEventListener("click", function () {
        if (App.HandoverSync && typeof App.HandoverSync.openImportModal === "function") {
          App.HandoverSync.openImportModal();
        }
      });

      const linkDot = document.createElement("span");
      linkDot.className = "duty-idle-link-sep";
      linkDot.setAttribute("aria-hidden", "true");
      linkDot.textContent = "·";

      const histLinkBtn = document.createElement("button");
      histLinkBtn.type = "button";
      histLinkBtn.className = "duty-idle-link-btn";
      histLinkBtn.textContent = "查看历史台账";
      histLinkBtn.addEventListener("click", openHistoryLedgerModal);

      const linkDot2 = document.createElement("span");
      linkDot2.className = "duty-idle-link-sep";
      linkDot2.setAttribute("aria-hidden", "true");
      linkDot2.textContent = "·";

      const hlLinkBtn = document.createElement("button");
      hlLinkBtn.type = "button";
      hlLinkBtn.className = "duty-idle-link-btn";
      hlLinkBtn.textContent = "工作亮点分析";
      hlLinkBtn.addEventListener("click", function () {
        if (App.Modules && App.Modules["work-highlights"] && App.Modules["work-highlights"].openHighlightsModal) {
          App.Modules["work-highlights"].openHighlightsModal({ crewName: current.crewName || loadLastCrewName() });
        }
      });

      linksRow.appendChild(importLinkBtn);
      linksRow.appendChild(linkDot);
      linksRow.appendChild(histLinkBtn);
      linksRow.appendChild(linkDot2);
      linksRow.appendChild(hlLinkBtn);

      idleStage.appendChild(linksRow);

      wrap.appendChild(idleStage);
      container.appendChild(wrap);
      return;
    }

    // ==================== 0. 重大节假日 / 保通模式横幅（默认关闭不占空间） ====================
    // 并列双页签容器（使用 hidden 显隐切换，严禁销毁重绘丢失「交接班备注」/ 展开节点 / 滚动位置）
    const dualRoot = document.createElement("div");
    dualRoot.className = "section-stack shift-dual-root";

    const dualTabBar = document.createElement("div");
    dualTabBar.className = "comp-mode-switch shift-dual-tabs";
    dualTabBar.setAttribute("role", "tablist");
    dualTabBar.setAttribute("aria-label", "当班巡查与施工切换");

    const dualBtnPatrol = document.createElement("button");
    dualBtnPatrol.type = "button";
    dualBtnPatrol.id = "shift-tab-patrol";
    dualBtnPatrol.className = "comp-mode-btn";
    dualBtnPatrol.setAttribute("role", "tab");
    dualBtnPatrol.setAttribute("aria-controls", "shift-panel-patrol");
    dualBtnPatrol.textContent = "当班巡查情况";

    const dualBtnConst = document.createElement("button");
    dualBtnConst.type = "button";
    dualBtnConst.id = "shift-tab-construction";
    dualBtnConst.className = "comp-mode-btn";
    dualBtnConst.setAttribute("role", "tab");
    dualBtnConst.setAttribute("aria-controls", "shift-panel-construction");

    const dualConstText = document.createElement("span");
    const dualConstDot = document.createElement("span");
    dualConstDot.className = "shift-dual-dot";
    dualConstDot.setAttribute("aria-hidden", "true");
    dualBtnConst.appendChild(dualConstText);
    dualBtnConst.appendChild(dualConstDot);

    dualTabBar.appendChild(dualBtnPatrol);
    dualTabBar.appendChild(dualBtnConst);
    dualRoot.appendChild(dualTabBar);

    const patrolPanel = document.createElement("div");
    patrolPanel.id = "shift-panel-patrol";
    patrolPanel.className = "section-stack shift-dual-tabpanel";
    patrolPanel.setAttribute("role", "tabpanel");
    patrolPanel.setAttribute("aria-labelledby", "shift-tab-patrol");
    patrolPanel.appendChild(wrap);
    dualRoot.appendChild(patrolPanel);

    const constPanel = document.createElement("div");
    constPanel.id = "shift-panel-construction";
    constPanel.className = "section-stack shift-dual-tabpanel";
    constPanel.setAttribute("role", "tabpanel");
    constPanel.setAttribute("aria-labelledby", "shift-tab-construction");
    const constHost = document.createElement("div");
    constHost.className = "section-stack";
    constPanel.appendChild(constHost);
    dualRoot.appendChild(constPanel);

    let currentDualTab = loadDualTab();
    let constRenderedOnce = false;
    let constructionDirty = false;
    let shiftConstPillRef = null;

    function computeDualTabConstructionCounts() {
      const pcM = App.Modules && App.Modules["patrol-checks"];
      const list = pcM && typeof pcM.getConstructionSites === "function"
        ? pcM.getConstructionSites()
        : ((App.getData ? App.getData().constructionSites : []) || []);
      let activeCnt = 0;
      let rectifyCnt = 0;
      list.forEach(function (s) {
        if (!s || s.status === "已结束" || s.entryStatus === "不进场") return;
        if (pcM && typeof pcM.isNonLaneWork === "function" && pcM.isNonLaneWork(s)) return;
        if (s.category === "不占道备查" || s.isNonLane === true || s.jobCategory === "nonLane") return;
        if (pcM && typeof pcM.isPastConstructionSite === "function" && pcM.isPastConstructionSite(s)) return;
        activeCnt += 1;
        if (s.status === "待整改") rectifyCnt += 1;
      });
      return { activeCnt: activeCnt, rectifyCnt: rectifyCnt };
    }

    let lastDualTabCounts = { activeCnt: 0, rectifyCnt: 0 };
    function refreshDualTabBadges() {
      const c = computeDualTabConstructionCounts();
      lastDualTabCounts = c;
      dualConstText.textContent = "施工 (" + c.activeCnt + ")";
      dualConstDot.hidden = c.rectifyCnt <= 0;
      const hmActiveDual = App.Storage && typeof App.Storage.isHolidayModeActive === "function"
        ? App.Storage.isHolidayModeActive()
        : false;
      const curDsDual = current && current.dailySummary ? current.dailySummary : {};
      const hasEmergDual = c.activeCnt > 0 ||
        sanitizeCount(curDsDual.constructionChecked, false) > 0 ||
        sanitizeCount(curDsDual.constructionCorrected, false) > 0 ||
        sanitizeCount(curDsDual.stopWorkNotices, false) > 0;
      if (dualBtnConst && dualBtnConst.classList) {
        dualBtnConst.classList.toggle("is-holiday-muted", Boolean(hmActiveDual && !hasEmergDual));
      }
      if (shiftConstPillRef) {
        shiftConstPillRef.textContent = "全部施工 " + c.activeCnt;
      }
    }

    function renderConstPanel() {
      const pcM = App.Modules && App.Modules["patrol-checks"];
      if (!pcM || typeof pcM.render !== "function") {
        constHost.textContent = "";
        constHost.appendChild(App.UI.createEmptyState("施工模块暂不可用", "请刷新页面后重试"));
        return;
      }
      constHost.textContent = "";
      pcM.render(constHost, {
        hideServiceArea: true,
        onRerender: function () {
          constructionDirty = true;
          refreshDualTabBadges();
          renderConstPanel();
        }
      });
      constRenderedOnce = true;
    }

    function switchDualTab(nextTab, opts) {
      const target = nextTab === "construction" ? "construction" : "patrol";
      if (currentDualTab === "patrol" && target === "construction") {
        dualTabScrollY.patrol = global.scrollY || 0;
        const noteEl = global.document && global.document.getElementById("shift-handover-note");
        if (noteEl && draft) {
          draft.handoverNote = noteEl.value;
          persistDraft({ silent: true });
        }
      } else if (currentDualTab === "construction" && target === "patrol") {
        dualTabScrollY.construction = global.scrollY || 0;
      }
      currentDualTab = target;
      if (!(opts && opts.initial)) saveDualTab(target);
      const isConst = target === "construction";
      dualBtnPatrol.classList.toggle("is-active", !isConst);
      dualBtnPatrol.setAttribute("aria-selected", isConst ? "false" : "true");
      dualBtnConst.classList.toggle("is-active", isConst);
      dualBtnConst.setAttribute("aria-selected", isConst ? "true" : "false");
      patrolPanel.hidden = isConst;
      constPanel.hidden = !isConst;
      if (isConst && (!constRenderedOnce || constructionDirty)) {
        renderConstPanel();
      }
      if (!isConst && constructionDirty) {
        constructionDirty = false;
        const embHost = patrolPanel.querySelector("#shift-route-embedded-host");
        if (embHost && App.PatrolRouteUI && typeof App.PatrolRouteUI.renderInlineTimeline === "function") {
          embHost.textContent = "";
          App.PatrolRouteUI.renderInlineTimeline(embHost, getPatrolShiftContext(current));
        }
      }
      refreshDualTabBadges();
      if (!(opts && opts.skipFocus)) {
        const targetScroll = isConst ? dualTabScrollY.construction : dualTabScrollY.patrol;
        if (typeof global.requestAnimationFrame === "function") {
          global.requestAnimationFrame(function () {
            if (typeof global.scrollTo === "function") global.scrollTo(0, targetScroll || 0);
          });
        }
      }
    }

    dualBtnPatrol.addEventListener("click", function () { switchDualTab("patrol"); });
    dualBtnConst.addEventListener("click", function () { switchDualTab("construction"); });
    dualTabBar.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowRight") {
        ev.preventDefault();
        switchDualTab("construction");
        dualBtnConst.focus();
      } else if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        switchDualTab("patrol");
        dualBtnPatrol.focus();
      }
    });
    switchDualTab(currentDualTab, { initial: true, skipFocus: true });

    const sqCfgHoliday =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    if (sqCfgHoliday && sqCfgHoliday.holidayMode && sqCfgHoliday.holidayMode.enabled) {
      const hm = sqCfgHoliday.holidayMode;
      const hmBanner = App.UI.el("section", { className: "alert-banner is-warning", role: "status", style: { marginBottom: "0" } },
        App.UI.el("div", { className: "alert-banner-title" },
          App.UI.el("span", {}, "保通模式 · " + (hm.label || "重大节假日值守"))
        ),
        hm.note ? App.UI.el("p", { style: { margin: "4px 0 0", fontSize: "13px", fontWeight: "600" } }, hm.note) : null
      );
      wrap.appendChild(hmBanner);
    }

    // 司机涉赔待回访条件预警条（仅在存在已逾期或2小时内到期未闭环单时显示，平时零空间占用）
    if (App.DriverClaimsUI && typeof App.DriverClaimsUI.getAlertSummary === "function") {
      const dcAlert = App.DriverClaimsUI.getAlertSummary();
      if (dcAlert && dcAlert.urgentCount > 0) {
        const dcBanner = document.createElement("button");
        dcBanner.type = "button";
        dcBanner.className = "dc-duty-alert-banner" + (dcAlert.overdueCount > 0 ? " is-overdue" : "");
        const dcTxt = document.createElement("span");
        dcTxt.textContent = "司机索赔待回访 " + dcAlert.urgentCount + " 单" +
          (dcAlert.overdueCount > 0 ? "（" + dcAlert.overdueCount + " 单已逾期）" : "（2小时内到期）");
        const dcArrow = document.createElement("span");
        dcArrow.className = "dc-duty-alert-arrow";
        dcArrow.textContent = "›";
        dcBanner.appendChild(dcTxt);
        dcBanner.appendChild(dcArrow);
        dcBanner.addEventListener("click", function () {
          const issMod = App.Modules && App.Modules.issues;
          if (issMod && typeof issMod.openDriverClaimsTab === "function") {
            issMod.openDriverClaimsTab("urgent");
          } else if (typeof App.switchTab === "function") {
            App.switchTab("issues");
          }
        });
        wrap.appendChild(dcBanner);
      }
    }

    // ==================== 1. 三班次大号切换区、日期（星期几）与内置固定日提醒 ====================
    const shiftCard = document.createElement("section");
    shiftCard.className = "card";

    const shiftHead = document.createElement("div");
    shiftHead.className = "card-header shift-card-head";

    // 紧凑的当班日期 + 星期几直接置顶（不再保留冗余的“编辑当班情况记录 / 选择当班班次”标题行）
    const dateRow = document.createElement("div");
    dateRow.className = "shift-date-inline";

    const dateInput = document.createElement("input");
    dateInput.id = "shift-date-input";
    dateInput.type = "date";
    dateInput.className = "form-control shift-date-input-compact";
    dateInput.setAttribute("aria-label", "当班日期");
    dateInput.value = current.date;
    dateInput.addEventListener("change", function () {
      current.date = dateInput.value || App.Utils.formatDateOnly(new Date());
      persistDraft();
      App.renderCurrentTab();
    });

    const weekdayPill = App.UI.createBadge(weekdayInfo.label, "primary");
    weekdayPill.classList.add("shift-weekday-pill");

    dateRow.appendChild(dateInput);
    dateRow.appendChild(weekdayPill);
    shiftHead.appendChild(dateRow);

    // 班组 / 记录人快捷标识（预设可选 + 自定义维护名单）
    const crewRow = document.createElement("div");
    crewRow.className = "shift-crew-row";
    const crewLbl = document.createElement("span");
    crewLbl.className = "shift-crew-label";
    crewLbl.textContent = "当前班组 / 记录人";

    const crewPresets = getCrewPresets();
    if (!current.crewName) {
      current.crewName = loadLastCrewName();
    }
    // 自动清理已废弃的占位名（A班/B班/C班），避免残留无法删除的幽灵选项
    if (
      current.crewName &&
      crewPresets.indexOf(current.crewName) === -1 &&
      (current.crewName === "A班" || current.crewName === "B班" || current.crewName === "C班")
    ) {
      current.crewName = crewPresets[0];
    }
    const crewSelect = document.createElement("select");
    crewSelect.className = "form-control shift-crew-select";
    crewSelect.setAttribute("aria-label", "当前班组或记录人");
    crewPresets.forEach(function (name) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      crewSelect.appendChild(opt);
    });
    if (current.crewName && crewPresets.indexOf(current.crewName) === -1) {
      const curOpt = document.createElement("option");
      curOpt.value = current.crewName;
      curOpt.textContent = current.crewName;
      crewSelect.appendChild(curOpt);
    }
    if (!isDutyPhoneLocked()) {
      const customOpt = document.createElement("option");
      customOpt.value = "__CUSTOM__";
      customOpt.textContent = "+ 自定义/维护名单…";
      crewSelect.appendChild(customOpt);
    }
    crewSelect.value = current.crewName || crewPresets[0];
    crewSelect.disabled = !crewEditUnlocked;
    if (!crewEditUnlocked) {
      crewSelect.style.opacity = "0.78";
      crewSelect.style.cursor = "not-allowed";
      crewSelect.title = "班组已锁定，如需修改请点击右侧「修改」按钮";
    } else {
      crewSelect.style.opacity = "";
      crewSelect.style.cursor = "";
      crewSelect.title = "选择新班组后将自动重新锁定";
    }

    crewSelect.addEventListener("change", function () {
      if (crewSelect.value === "__CUSTOM__") {
        crewSelect.value = current.crewName || crewPresets[0];
        openCrewManagerModal(function () {
          App.renderCurrentTab();
        });
        return;
      }
      const nextCrew = crewSelect.value;
      crewEditUnlocked = false;
      if (nextCrew === current.crewName) {
        App.renderCurrentTab();
        return;
      }
      current.crewName = nextCrew;
      saveLastCrewName(current.crewName);
      persistDraft({ silent: true });
      App.UI.showToast("已切换班组为「" + nextCrew + "」并自动锁定", "success");
      App.renderCurrentTab();
    });

    const crewToggleBtn = document.createElement("button");
    crewToggleBtn.type = "button";
    crewToggleBtn.className = "btn btn-sm " + (crewEditUnlocked ? "btn-outline" : "btn-ghost-subtle");
    crewToggleBtn.style.flexShrink = "0";
    crewToggleBtn.textContent = crewEditUnlocked ? "锁定" : "修改";
    crewToggleBtn.addEventListener("click", function () {
      if (crewEditUnlocked) {
        crewEditUnlocked = false;
        App.renderCurrentTab();
        return;
      }
      if (App.UI && typeof App.UI.confirmDialog === "function") {
        App.UI.confirmDialog(
          "修改当班班组",
          "确认修改当前当班班组吗？\n（不会重置已录的车辆、公里数和检查记录）",
          { confirmText: "解锁修改" }
        ).then(function (confirmed) {
          if (confirmed) {
            crewEditUnlocked = true;
            App.renderCurrentTab();
          }
        });
      } else if (global.confirm("确认修改当前当班班组吗？\n（不会重置已录的车辆、公里数和检查记录）")) {
        crewEditUnlocked = true;
        App.renderCurrentTab();
      }
    });

    crewRow.appendChild(crewLbl);
    crewRow.appendChild(crewSelect);
    crewRow.appendChild(crewToggleBtn);

    if (current.editingId) {
      const cancelEditBtn = document.createElement("button");
      cancelEditBtn.type = "button";
      cancelEditBtn.className = "btn btn-sm btn-outline";
      cancelEditBtn.textContent = "取消编辑";
      cancelEditBtn.addEventListener("click", function () {
        draft = createDraft(current.shiftKey);
        if (App.Storage && App.Storage.clearShiftDraft) {
          App.Storage.clearShiftDraft();
        }
        App.renderCurrentTab();
      });
      shiftHead.appendChild(cancelEditBtn);
    } else {
      const headOps = document.createElement("div");
      headOps.className = "shift-head-ops";

      const pasteShiftBtn = document.createElement("button");
      pasteShiftBtn.type = "button";
      pasteShiftBtn.className = "btn btn-sm btn-secondary";
      pasteShiftBtn.style.cssText = "padding:4px 8px;white-space:nowrap;";
      pasteShiftBtn.textContent = "导入";
      pasteShiftBtn.addEventListener("click", function () {
        if (App.HandoverSync && typeof App.HandoverSync.openImportModal === "function") {
          App.HandoverSync.openImportModal();
        }
      });
      headOps.appendChild(pasteShiftBtn);

      const ideaQuickBtn = document.createElement("button");
      ideaQuickBtn.type = "button";
      ideaQuickBtn.className = "btn btn-sm btn-ghost-subtle";
      ideaQuickBtn.style.cssText = "padding:4px 8px;white-space:nowrap;";
      ideaQuickBtn.textContent = "通讯稿" + (ideaCount > 0 ? "(" + ideaCount + ")" : "");
      ideaQuickBtn.addEventListener("click", openNewsIdeasView);
      headOps.appendChild(ideaQuickBtn);

      shiftHead.appendChild(headOps);
    }
    shiftCard.appendChild(shiftHead);
    // 点「修改」进入开班/修改态时展示班组切换行（默认锁定，点「修改」二次确认解锁），支持中途更改班组
    if (dutyStatus === "setup") {
      shiftCard.appendChild(crewRow);
    } else if (dutyStatus !== "active" || crewEditUnlocked) {
      shiftCard.appendChild(crewRow);
    }

    const shiftGrid = document.createElement("div");
    shiftGrid.className = "shift-btn-grid";
    SHIFTS.forEach(function (shift) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shift-choice-btn" + (current.shiftKey === shift.key ? " is-active" : "");
      btn.disabled = true;
      btn.style.cursor = "not-allowed";
      if (current.shiftKey !== shift.key) {
        btn.style.opacity = "0.45";
      }
      const nameSpan = document.createElement("span");
      nameSpan.className = "shift-choice-name";
      nameSpan.textContent = shift.name;
      const timeSpan = document.createElement("span");
      timeSpan.className = "shift-choice-time";
      timeSpan.textContent = shift.timeRange;
      btn.appendChild(nameSpan);
      btn.appendChild(timeSpan);
      shiftGrid.appendChild(btn);
    });

    const isShiftLocked = dutyStatus === "active";
    const patrolVeh0 = current.vehicles && current.vehicles[0] ? current.vehicles[0] : null;
    const vehNameRaw = patrolVeh0 && String(patrolVeh0.name || "").trim();
    const startKmRaw = patrolVeh0 && String(patrolVeh0.startKm || "").trim();
    const startKmLabel = startKmRaw ? "接班 " + startKmRaw + "km" : "待填公里数";

    if (isShiftLocked) {
      // 合并「班次 + 路线 + 巡查车辆 + 接班公里数」为单行紧凑摘要条，右侧点「修改」展开
      const mergedBar = document.createElement("div");
      mergedBar.className = "shift-locked-merged-bar";

      const pcMod = App.Modules && App.Modules["patrol-checks"];
      const activeRouteInfo =
        pcMod && typeof pcMod.getActiveRouteSummary === "function" ? pcMod.getActiveRouteSummary({ metadataOnly: true }) : null;

      const curShiftIdForExp = String(current.shiftId || (current.date + "_" + current.shiftKey) || "");
      if (curShiftIdForExp && lastExpandedShiftId !== curShiftIdForExp) {
        lockedRouteExpanded = true;
        lastExpandedShiftId = curShiftIdForExp;
      }
      const toggleLeftBtn = document.createElement("button");
      toggleLeftBtn.type = "button";
      toggleLeftBtn.className = "shift-locked-toggle";
      toggleLeftBtn.setAttribute("aria-expanded", lockedRouteExpanded ? "true" : "false");

      const infoSpan = document.createElement("span");
      infoSpan.className = "shift-locked-main";
      const crewText = String(current.crewName || loadLastCrewName() || "A班").trim();
      const mainStrong = document.createElement("strong");
      mainStrong.textContent = crewText + " · " + activeShift.name;
      const routeSpan = document.createElement("span");
      routeSpan.className = "text-muted";
      function formatRouteDirectionLabel(name) {
        const s = String(name || "");
        if (/路线一|先云东海|先往广州|往广州|广州方向|北往南/.test(s)) return "往广州";
        if (/路线二|先黄田|先往广西|往广西|广西方向|南往北/.test(s)) return "往广西";
        return s || "暂未选方向";
      }
      const routeUI = App.PatrolRouteUI;
      const shiftContext = getPatrolShiftContext(current);
      const liveRun = routeUI && routeUI.getActiveRun();
      const liveDirection = routeUI && routeUI.getActivePatrolDirection(liveRun);
      const options = routeUI && typeof routeUI.getDepartureOptions === "function" ? routeUI.getDepartureOptions(liveRun) : [];
      const routeLabel = formatRouteDirectionLabel(activeRouteInfo && activeRouteInfo.name);
      const selectedDirection = options.find(option => option.direction === liveDirection || option.label === liveDirection) ||
        options.find(option => option.label === routeLabel);
      infoSpan.style.cssText = "display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px;";
      infoSpan.appendChild(mainStrong);
      if (selectedDirection) {
        const dirPill = document.createElement("span");
        dirPill.className = "shift-dir-pill " + (selectedDirection.arrow === "↑" ? "is-gz" : "is-gx");
        if (liveRun && liveRun.status === "active" && !routeUI.hasPatrolCheckins(liveRun)) dirPill.classList.add("is-switchable");
        dirPill.setAttribute("role", "button");
        dirPill.setAttribute("tabindex", "0");
        dirPill.setAttribute("aria-label", "切换本趟出发方向，当前：" + selectedDirection.label);
        dirPill.textContent = selectedDirection.label + " " + selectedDirection.arrow;
        function switchTopDirection(ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (routeUI.toggleUnstartedDeparture(shiftContext)) App.renderCurrentTab();
        }
        dirPill.addEventListener("click", switchTopDirection);
        dirPill.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); switchTopDirection(ev); }
        });
        infoSpan.appendChild(dirPill);
      } else {
        const routeSpan = document.createElement("span");
        routeSpan.className = "text-muted";
        routeSpan.textContent = " · 暂未选方向";
        infoSpan.appendChild(routeSpan);
      }

      // 将「第N趟巡查未开始 / 进行中 / 已结束」上移至「中班 往广州」右侧
      if (App.PatrolRouteUI && typeof App.PatrolRouteUI.getShiftTripStatusSummary === "function") {
        const shift = getPatrolShiftContext(current);
        const tripSum = App.PatrolRouteUI.getShiftTripStatusSummary(shift.shiftId, shift.shiftDate, shift.shiftType, shift.acceptedAt);
        const tripBadge = document.createElement("span");
        tripBadge.setAttribute("data-trip-status-badge", "1");
        tripBadge.className = "pr-status-tag " + (tripSum.statusKey === "active" ? "is-active" : "is-idle");
        tripBadge.style.cssText = "font-size:11.5px;padding:2px 8px;border-radius:999px;white-space:nowrap;flex-shrink:0;";
        tripBadge.textContent = tripSum.label;
        infoSpan.appendChild(tripBadge);
      }

      // 中间空白处动态提示文字（桌面端完整文案，手机窄屏自动精简）
      const hintSpan = document.createElement("span");
      hintSpan.className = "shift-locked-hint";
      const hintDesktop = document.createElement("span");
      hintDesktop.className = "shift-hint-desktop";
      hintDesktop.textContent = lockedRouteExpanded ? "点击收起详情 ▴" : "点击查看详情 ▾";
      const hintMobile = document.createElement("span");
      hintMobile.className = "shift-hint-mobile";
      hintMobile.textContent = lockedRouteExpanded ? "收起 ▴" : "详情 ▾";
      hintSpan.appendChild(hintDesktop);
      hintSpan.appendChild(hintMobile);

      toggleLeftBtn.appendChild(infoSpan);
      toggleLeftBtn.addEventListener("click", function () {
        lockedRouteExpanded = !lockedRouteExpanded;
        App.renderCurrentTab();
      });

      const rightWrap = document.createElement("div");
      rightWrap.className = "shift-locked-right";
      rightWrap.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;width:100%;";

      const chipPillCss =
        "display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:600;line-height:1;white-space:nowrap;box-sizing:border-box;";
      if (activeRouteInfo) {
        const prpMod = App.Modules && App.Modules["patrol-route-planner"];
        const curRouteTab = (prpMod && typeof prpMod.getRoutePlannerTab === "function")
          ? prpMod.getRoutePlannerTab()
          : "construction";
        function jumpToEmbeddedTab(targetKey) {
          lockedRouteExpanded = true;
          if (prpMod && typeof prpMod.setRoutePlannerTab === "function") {
            prpMod.setRoutePlannerTab(targetKey);
          }
          App.renderCurrentTab();
          global.requestAnimationFrame(function () {
            const hostEl = global.document && global.document.getElementById("shift-route-embedded-host");
            if (hostEl && typeof hostEl.scrollIntoView === "function") {
              hostEl.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          });
        }
        const dataAllIss = App.getData ? App.getData() : null;
        const myCrewOpenCount = (dataAllIss && Array.isArray(dataAllIss.issues))
          ? dataAllIss.issues.filter(function (iss) {
              if (!iss || iss.deletedAt) return false;
              if (/已闭环|已修复|已完成|已归档|已取消|已销号/.test(String(iss.status || ""))) return false;
              const team = String(iss.shiftTeam || "").trim();
              if (!team) return true;
              return team === crewText || team.indexOf(crewText) !== -1 || crewText.indexOf(team) !== -1;
            }).length
          : activeRouteInfo.eventCount;
        const eBtn = document.createElement("button");
        eBtn.type = "button";
        eBtn.className = "btn btn-sm " + (myCrewOpenCount > 0 ? "btn-outline" : "btn-ghost-subtle");
        eBtn.style.cssText = chipPillCss;
        eBtn.textContent = "跟进闭环（" + myCrewOpenCount + "）";
        eBtn.title = "查看本班组未闭环事件（跳转至「事件跟踪」）";
        eBtn.addEventListener("click", function () {
          if (App && typeof App.switchTab === "function") {
            App.switchTab("issues");
          } else {
            jumpToEmbeddedTab("events");
          }
        });
        rightWrap.appendChild(eBtn);
      }

      if (pcMod && typeof pcMod.openKeyStakesModal === "function") {
        const ksCount = typeof pcMod.loadKeyStakes === "function" ? pcMod.loadKeyStakes().length : 0;
        const stakeBtn = document.createElement("button");
        stakeBtn.type = "button";
        stakeBtn.className = "btn btn-sm btn-ghost-subtle";
        stakeBtn.style.cssText = chipPillCss;
        stakeBtn.textContent = "桩号(" + ksCount + ")";
        stakeBtn.addEventListener("click", function () {
          pcMod.openKeyStakesModal(null, { readOnly: true });
        });
        rightWrap.appendChild(stakeBtn);
      }

      // 固定日提醒胶囊紧贴「桩号(N)」右侧同行显示
      if (fixedDayReminder && Array.isArray(fixedDayReminder.items) && fixedDayReminder.items.length > 0) {
        fixedDayReminder.items.forEach(function (txt) {
          const cap = document.createElement("span");
          cap.className = "chip-btn";
          cap.style.cssText = chipPillCss + "border-color:var(--warning-border);background:var(--warning-bg);color:var(--warning);font-weight:600;cursor:default;";
          cap.textContent = fixedDayReminder.weekdayLabel.replace("星期", "周") + " · " + txt;
          rightWrap.appendChild(cap);
        });
      }

      App.Modules?.["vms-inspection"]?.appendShiftReminder(rightWrap, current, weekdayInfo.label.replace("星期", "周"));

      if (current.shiftKey === "middle") {
        const auditInlineBtn = document.createElement("button");
        auditInlineBtn.type = "button";
        auditInlineBtn.className = "btn btn-sm btn-primary";
        auditInlineBtn.style.cssText = chipPillCss;
        auditInlineBtn.textContent = "施工计划录入";
        auditInlineBtn.addEventListener("click", function () {
          if (App.Modules && App.Modules["construction-audit"] && App.Modules["construction-audit"].openAuditModal) {
            App.Modules["construction-audit"].openAuditModal();
          }
        });
        rightWrap.appendChild(auditInlineBtn);
      }

      const routeFoldChip = document.createElement("button");
      routeFoldChip.type = "button";
      routeFoldChip.className = "btn btn-sm btn-ghost-subtle";
      routeFoldChip.style.cssText = chipPillCss + "margin-left:auto;";
      routeFoldChip.textContent = lockedRouteExpanded ? "收起 ▴" : "详情 ▾";
      routeFoldChip.addEventListener("click", function () {
        lockedRouteExpanded = !lockedRouteExpanded;
        App.renderCurrentTab();
      });
      rightWrap.appendChild(routeFoldChip);

      mergedBar.appendChild(toggleLeftBtn);
      mergedBar.appendChild(rightWrap);
      shiftCard.appendChild(mergedBar);
    } else {
      if (dutyStatus !== "setup") {
        shiftCard.appendChild(shiftGrid);
      }
    }

    // （非锁定态兜底显示固定日提醒；锁定态已移至「桩号(N)」右侧同行）
    if (!isShiftLocked && fixedDayReminder && Array.isArray(fixedDayReminder.items) && fixedDayReminder.items.length > 0) {
      const capRow = document.createElement("div");
      capRow.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px;padding-top:6px;border-top:1px dashed var(--border);";
      fixedDayReminder.items.forEach(function (txt) {
        const cap = document.createElement("span");
        cap.className = "chip-btn";
        cap.style.cssText = "font-size:12px;padding:3px 9px;border-color:var(--warning-border);background:var(--warning-bg);color:var(--warning);font-weight:600;cursor:default;";
        cap.textContent = fixedDayReminder.weekdayLabel.replace("星期", "周") + " · " + txt;
        capRow.appendChild(cap);
      });
      shiftCard.appendChild(capRow);
    }

    // ==================== 1.2 展开态：巡查班车辆与接班公里数（置于施工/事件上方）+ 「开始巡查」 ====================
    if (!isShiftLocked) {
      const patrolSetupRow = document.createElement("div");
      patrolSetupRow.style.cssText = "display:grid;grid-template-columns:1fr;gap:10px;width:100%;margin-top:10px;";

      const vehList = App.getVehicles ? App.getVehicles() : [];
      const vehSelectTop = document.createElement("select");
      vehSelectTop.className = "form-control";
      vehSelectTop.style.cssText = "width:100%;height:44px;box-sizing:border-box;";
      vehSelectTop.setAttribute("aria-label", "选择巡查车辆");
      const emptyVehOpt = document.createElement("option");
      emptyVehOpt.value = "";
      emptyVehOpt.textContent = vehList.length > 0 ? "请选择巡查车辆" : "暂未配置车辆";
      vehSelectTop.appendChild(emptyVehOpt);
      vehList.forEach(function (v) {
        if (!v || !v.name) return;
        const o = document.createElement("option");
        o.value = v.name;
        o.textContent = v.name;
        vehSelectTop.appendChild(o);
      });
      if (vehNameRaw && !Array.from(vehSelectTop.options).some(function (o) { return o.value === vehNameRaw; })) {
        const extra = document.createElement("option");
        extra.value = vehNameRaw;
        extra.textContent = vehNameRaw;
        vehSelectTop.appendChild(extra);
      }
      // 接班公里数提示（自动从最近归档记录读取同一车辆上次交班公里数）
      const lastEndKmHint = document.createElement("div");
      lastEndKmHint.className = "km-last-hint";
      function updateLastEndKmHint(vehName, shouldAutoFill) {
        let lastStr = "";
        try {
          lastStr = vehName ? String(findLastEndKmForVehicle(vehName, current.editingId || "") || "").trim() : "";
        } catch (_) {
          lastStr = "";
        }
        if (lastStr) {
          lastEndKmHint.textContent = "上次交班：" + lastStr + " km（可按仪表盘手动修改）";
          lastEndKmHint.style.display = "";
          if (shouldAutoFill) {
            quickStartKmInput.value = lastStr;
            if (!Array.isArray(current.vehicles) || !current.vehicles[0]) {
              current.vehicles = [createVehicleEntry(vehName, "patrol")];
            }
            current.vehicles[0].startKm = lastStr;
            current.vehicles[0]._autoStartKm = true;
          }
        } else {
          lastEndKmHint.textContent = vehName ? "暂无该车历史交班公里数，请手动填写" : "";
          lastEndKmHint.style.display = vehName ? "" : "none";
        }
      }

      vehSelectTop.value = vehNameRaw || "";
      vehSelectTop.addEventListener("change", function () {
        vehSelectTop.style.borderColor = "";
        vehSelectTop.style.boxShadow = "";
        if (!Array.isArray(current.vehicles) || !current.vehicles[0]) {
          current.vehicles = [createVehicleEntry("", "patrol")];
        }
        current.vehicles[0].name = vehSelectTop.value;
        const canFill = !String(quickStartKmInput.value || "").trim() || Boolean(current.vehicles[0]._autoStartKm);
        updateLastEndKmHint(vehSelectTop.value, canFill);
        persistDraft({ silent: true });
      });

      const quickStartKmInput = document.createElement("input");
      quickStartKmInput.type = "text";
      quickStartKmInput.inputMode = "numeric";
      quickStartKmInput.setAttribute("pattern", "[0-9]*");
      quickStartKmInput.className = "form-control";
      quickStartKmInput.style.cssText = "width:100%;height:44px;box-sizing:border-box;font-size:16px;font-variant-numeric:tabular-nums;";
      quickStartKmInput.placeholder = "接班公里数（正整数，如 5900）";
      quickStartKmInput.value = patrolVeh0 ? patrolVeh0.startKm || "" : "";
      const quickStartKmField = App.NumericInputs.bindOdometerField(quickStartKmInput, {
        onChange: function (cleaned) {
          quickStartKmInput.style.borderColor = "";
          quickStartKmInput.style.boxShadow = "";
          if (!Array.isArray(current.vehicles) || !current.vehicles[0]) {
            current.vehicles = [createVehicleEntry("", "patrol")];
          }
          current.vehicles[0].startKm = cleaned;
          current.vehicles[0]._autoStartKm = false;
        },
        onCommit: function () { persistDraft({ silent: true }); }
      });

      const initAutoFill = Boolean(vehNameRaw && !String(quickStartKmInput.value || "").trim());
      updateLastEndKmHint(vehNameRaw, initAutoFill);
      const startKmFg = App.UI.createFormGroup("接班公里数（km）", quickStartKmInput);
      startKmFg.appendChild(lastEndKmHint);
      patrolSetupRow.appendChild(App.UI.createFormGroup("巡查班车辆", vehSelectTop));
      patrolSetupRow.appendChild(startKmFg);
      shiftCard.appendChild(patrolSetupRow);

      const routeUI = App.PatrolRouteUI;
      const departureOptions = routeUI && typeof routeUI.getDepartureOptions === "function"
        ? routeUI.getDepartureOptions() : [];
      let departureKind = departureOptions[0] && departureOptions[0].kind;
      if (!dutySetupFromActive && departureOptions.length) {
        const departureRow = document.createElement("div");
        departureRow.className = "shift-departure-options";
        departureRow.setAttribute("role", "group");
        departureRow.setAttribute("aria-label", "出发方向");
        const directionButtons = departureOptions.map(function (option) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = option.label + " " + option.arrow;
          button.addEventListener("click", function () {
            departureKind = option.kind;
            updateDepartureButtons();
          });
          departureRow.appendChild(button);
          return button;
        });
        function updateDepartureButtons() {
          directionButtons.forEach(function (button, i) {
            const selected = departureOptions[i].kind === departureKind;
            button.className = "btn " + (selected ? "btn-primary" : "btn-outline");
            button.setAttribute("aria-pressed", String(selected));
          });
        }
        updateDepartureButtons();
        shiftCard.appendChild(App.UI.createFormGroup("出发方向", departureRow));
      }

      const startPatrolGuide = document.createElement("p");
      startPatrolGuide.className = "shift-compact-empty";
      startPatrolGuide.style.marginTop = "6px";
      startPatrolGuide.textContent = dutySetupFromActive
        ? "请确认巡查车辆和接班公里数后继续本趟巡查。"
        : "请先选择巡查车辆、填写接班公里数并选择出发方向后点击「开始巡查」，下方将展开施工 / 事件跟踪列表。";
      shiftCard.appendChild(startPatrolGuide);

      const setupBtnRow = document.createElement("div");
      setupBtnRow.className = "form-row-2";
      setupBtnRow.style.marginTop = "8px";

      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "btn btn-outline btn-block";
      backBtn.textContent = "返回";
      backBtn.addEventListener("click", function () {
        if (dutySetupFromActive) {
          current.shiftLocked = true;
          saveDutyStatus("active");
        } else {
          current.shiftLocked = false;
          saveDutyStatus("idle");
        }
        dutySetupFromActive = false;
        persistDraft({ silent: true });
        App.renderCurrentTab();
      });

      const startPatrolBtn = document.createElement("button");
      startPatrolBtn.type = "button";
      startPatrolBtn.className = "btn btn-primary btn-block";
      startPatrolBtn.textContent = "开始巡查";
      startPatrolBtn.addEventListener("click", function () {
        // 「开始巡查」开班必填硬拦截：班组、班次、车辆、路线、接班公里数（有效正整数）
        const errs = [];
        const chosenCrew = String(current.crewName || loadLastCrewName() || "").trim();
        if (!chosenCrew) errs.push("请先选择当班班组");
        if (!current.shiftKey || !SHIFT_MAP[current.shiftKey]) errs.push("请选择当班班次");

        const chosenVeh = String(vehSelectTop.value || (current.vehicles && current.vehicles[0] && current.vehicles[0].name) || "").trim();
        if (!chosenVeh) {
          vehSelectTop.style.borderColor = "#EF4444";
          vehSelectTop.style.boxShadow = "0 0 0 2px rgba(239,68,68,0.22)";
          errs.push("请选择巡查班车辆");
        }

        if (!dutySetupFromActive && !departureKind) errs.push("出发方向加载失败，请刷新后重试");

        const startKmRaw = quickStartKmField.getValue();
        const isPosInt = !quickStartKmField.isComposing() && /^\d+$/.test(startKmRaw) &&
          Number.isFinite(Number(startKmRaw)) && Number(startKmRaw) > 0;
        if (!isPosInt) {
          quickStartKmInput.style.borderColor = "#EF4444";
          quickStartKmInput.style.boxShadow = "0 0 0 2px rgba(239,68,68,0.22)";
          errs.push("请填写有效的正整数接班公里数");
        }

        if (errs.length > 0) {
          App.UI.showToast(errs[0], "warning");
          return;
        }

        if (App.PiiGuard?.blockSensitiveWrite({ plateNo: chosenVeh })) return;
        if (!Array.isArray(current.vehicles) || current.vehicles.length === 0) {
          current.vehicles = [createVehicleEntry(chosenVeh, "patrol")];
        }
        current.vehicles[0].name = chosenVeh;
        current.vehicles[0].startKm = startKmRaw;
        if (!dutySetupFromActive) {
          if (!current.shiftId) current.shiftId = "sh_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000);
          if (App.PatrolRouteUI && typeof App.PatrolRouteUI.startFreshRunForShift === "function") {
            const run = App.PatrolRouteUI.startFreshRunForShift({
              ...getPatrolShiftContext(current),
              plateNo: chosenVeh,
              departureKind: departureKind
            });
            if (!run) return;
          }
        }
        const wasShiftLocked = current.shiftLocked;
        current.shiftLocked = true;
        if (!persistDraft({ silent: true })) {
          current.shiftLocked = wasShiftLocked;
          App.UI.showToast("当班草稿保存失败，请重试", "error");
          return;
        }
        dutySetupFromActive = false;
        lockedRouteExpanded = true;
        saveDutyStatus("active");
        App.renderCurrentTab();
        App.UI.showToast("已开始巡查，已展开新巡查路线与沿线施工 / 事件", "success");
      });

      setupBtnRow.appendChild(backBtn);
      setupBtnRow.appendChild(startPatrolBtn);
      shiftCard.appendChild(setupBtnRow);
    }

    // ==================== 1.3 路线与施工/事件明细区（点击「开始巡查」后自动展开） ====================
    if (
      App.Modules &&
      App.Modules["patrol-checks"] &&
      typeof App.Modules["patrol-checks"].renderShiftRoutePlanner === "function" &&
      isShiftLocked &&
      lockedRouteExpanded
    ) {
      const routeHost = document.createElement("div");
      routeHost.id = "shift-route-embedded-host";
      routeHost.className = "shift-route-expanded-body";
      // 仅保留统一「巡查路线 + 站间施工/闭环事件跟踪」，移除下方重复的施工/事件双 tab 模块
      if (App.PatrolRouteUI && typeof App.PatrolRouteUI.renderInlineTimeline === "function") {
        App.PatrolRouteUI.renderInlineTimeline(routeHost, getPatrolShiftContext(current));
      } else {
        App.Modules["patrol-checks"].renderShiftRoutePlanner(routeHost, {
          locked: true,
          embedded: true,
          hideSummary: true
        });
      }
      shiftCard.appendChild(routeHost);
    }

    wrap.appendChild(shiftCard);

    // 开班配置阶段（dutyStatus === 'setup'）：仅展示上方开班设定卡片，点击「开始巡查」后再展开执勤模块
    if (dutyStatus === "setup") {
      container.appendChild(dualRoot);
      return;
    }

    // 中班「施工计划录入」已并入上方班次锁定栏右侧空白处，此处不再重复占行

    // ==================== 3. 统一的「车辆公里数统计」卡片（选车+接班后自动收起，下班前45分钟展开） ====================
    const managedVehicles = App.getVehicles ? App.getVehicles() : [];
    const primaryPatrol = current.vehicles[0] || {};
    const hasPrimaryReady = Boolean(primaryPatrol.name && String(primaryPatrol.startKm || "").trim() !== "");
    // 取消下班前45分钟自动展开（底部交班前已有补齐入口）
    const shouldCollapseKm =
      kmManualOverride === false
        ? true
        : kmManualOverride === true
          ? false
          : hasPrimaryReady;

    const kmCard = document.createElement("section");
    kmCard.className = "card";

    const kmHead = document.createElement("div");
    kmHead.className = "card-header";
    kmHead.style.flexWrap = "nowrap";
    kmHead.style.alignItems = "center";
    kmHead.style.gap = "6px";
    const kmTitleWrap = document.createElement("div");
    kmTitleWrap.className = "km-title-wrap";
    kmTitleWrap.style.flexShrink = "0";
    const kmTitle = document.createElement("h2");
    kmTitle.className = "card-title";
    kmTitle.style.whiteSpace = "nowrap";
    kmTitle.textContent = "当班里程数";
    kmTitleWrap.appendChild(kmTitle);

    const kmHeadBtns = document.createElement("div");
    kmHeadBtns.className = "badge-row";
    kmHeadBtns.style.flexWrap = "nowrap";
    kmHeadBtns.style.gap = "6px";
    kmHeadBtns.style.justifyContent = "flex-end";

    const faultReportBtn = document.createElement("button");
    faultReportBtn.type = "button";
    faultReportBtn.className = "btn btn-sm btn-danger-outline";
    faultReportBtn.style.whiteSpace = "nowrap";
    faultReportBtn.style.padding = "5px 8px";
    faultReportBtn.textContent = "报修";
    faultReportBtn.addEventListener("click", function () {
      openReportVehicleFaultModal(primaryPatrol.name || "");
    });

    const toggleKmBtn = document.createElement("button");
    toggleKmBtn.type = "button";
    toggleKmBtn.className = "btn btn-sm btn-outline";
    toggleKmBtn.style.whiteSpace = "nowrap";
    toggleKmBtn.style.padding = "5px 8px";
    toggleKmBtn.textContent = shouldCollapseKm ? "展开" : "收起";
    toggleKmBtn.addEventListener("click", function () {
      kmManualOverride = shouldCollapseKm ? true : false;
      App.renderCurrentTab();
    });

    const addVehicleBtn = document.createElement("button");
    addVehicleBtn.type = "button";
    addVehicleBtn.className = "btn btn-sm btn-primary";
    addVehicleBtn.style.whiteSpace = "nowrap";
    addVehicleBtn.style.padding = "5px 8px";
    addVehicleBtn.textContent = "+ 机动";
    addVehicleBtn.addEventListener("click", function () {
      openAddMobileEntryModal(current);
    });

    kmHeadBtns.appendChild(addVehicleBtn);
    kmHeadBtns.appendChild(faultReportBtn);
    kmHeadBtns.appendChild(toggleKmBtn);
    kmHead.appendChild(kmTitleWrap);
    kmHead.appendChild(kmHeadBtns);
    kmCard.appendChild(kmHead);

    if (shouldCollapseKm) {
      const compactKm = document.createElement("div");
      compactKm.className = "km-merged-status-bar";
      const infoSum = calculateMileageSummary(current);
      const compactTxt = document.createElement("div");
      compactTxt.className = "shift-locked-text";
      compactTxt.textContent =
        "巡查车：" +
        primaryPatrol.name +
        "（接班 " +
        primaryPatrol.startKm +
        (primaryPatrol.endKm ? " → 交班 " + primaryPatrol.endKm : "") +
        "）· 合计 " +
        formatKm(infoSum.total) +
        " km" +
        (current.mobilePeople > 0 ? " · 机动班 " + current.mobilePeople + "人" : "");
      compactKm.appendChild(compactTxt);

      // 若该车辆存在未解决问题，同一行右侧以红色警示胶囊展示，点击直达车辆问题详情
      const pInfo = findManagedVehicleByName(primaryPatrol.name);
      const pFaults = getVehicleFaults(pInfo);
      if (pFaults.length > 0) {
        const faultPill = document.createElement("button");
        faultPill.type = "button";
        faultPill.className = "km-fault-pill";
        const firstDesc = pFaults[0].desc || "车辆异常";
        faultPill.textContent =
          pFaults.length + "条未解决：" + firstDesc + (pFaults.length > 1 ? " 等" : "");
        faultPill.title = "点击查看或管理车辆问题";
        faultPill.addEventListener("click", function () {
          openReportVehicleFaultModal(primaryPatrol.name || "");
        });
        compactKm.appendChild(faultPill);
      }

      kmCard.appendChild(compactKm);
      wrap.appendChild(kmCard);
    } else {

    const basePatrolStats = getDefaultPatrolStats(current.shiftKey);
    const mobilePeopleVal = sanitizeCount(current.mobilePeople, false);
    const mobileTripsVal = sanitizeCount(current.mobileTrips, false);

    // 卡片顶部：紧凑 2 列机动班人次/趟次 + 含巡查班合计（粘贴/新增入口统一在卡片顶栏「+ 机动」）
    const mobileCountGrid = document.createElement("div");
    mobileCountGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;";
    const mobilePeopleRow = createCounterRow("机动人次", mobilePeopleVal, function (val) {
      current.mobilePeople = val;
      refreshAttendanceSummary();
      persistDraft();
    });
    mobilePeopleRow.style.padding = "6px 8px";
    const mobileTripsRow = createCounterRow("机动趟次", mobileTripsVal, function (val) {
      current.mobileTrips = val;
      refreshAttendanceSummary();
      persistDraft();
    });
    mobileTripsRow.style.padding = "6px 8px";
    mobileCountGrid.appendChild(mobilePeopleRow);
    mobileCountGrid.appendChild(mobileTripsRow);
    kmCard.appendChild(mobileCountGrid);

    const attendanceSummary = document.createElement("div");
    attendanceSummary.style.cssText =
      "padding:5px 8px;margin-bottom:8px;border-radius:var(--radius-sm);border:1px solid var(--primary-border);background:var(--primary-soft);font-size:12px;color:var(--text-main);font-weight:600;line-height:1.4;";
    function refreshAttendanceSummary() {
      const mP = sanitizeCount(current.mobilePeople, false);
      const mT = sanitizeCount(current.mobileTrips, false);
      const totP = basePatrolStats.people + mP;
      const totT = basePatrolStats.trips + mT;
      attendanceSummary.textContent =
        "本班合计：" +
        totP +
        " 人次 / " +
        totT +
        " 趟次（巡查班默认 " +
        basePatrolStats.people +
        "人/" +
        basePatrolStats.trips +
        "趟 + 机动班 " +
        mP +
        "人/" +
        mT +
        "趟）";
    }
    refreshAttendanceSummary();
    kmCard.appendChild(attendanceSummary);

    const patrolSubVal = document.createElement("strong");
    patrolSubVal.className = "km-summary-num";
    const mobileSubVal = document.createElement("strong");
    mobileSubVal.className = "km-summary-num";
    const totalVal = document.createElement("strong");
    totalVal.className = "km-summary-num is-total";

    function refreshTotalMileageDisplay() {
      const summary = calculateMileageSummary(current);
      patrolSubVal.textContent = formatKm(summary.dutyTotal) + " km";
      mobileSubVal.textContent = formatKm(summary.mobileTotal) + " km";
      totalVal.textContent = formatKm(summary.total) + " km";
    }

    /**
     * 构建单条车辆里程卡片：第 1 台固定为巡查班（接/交班公里数），新增的均固定为机动班（直接填行驶公里数）。
     * @param {object} veh - 车辆里程对象
     * @param {number} idx - 索引（0 为巡查班主车，>=1 为机动班车辆）
     * @returns {HTMLDivElement} 车辆卡片节点
     */
    function buildUnifiedVehicleCard(veh, idx) {
      const isPatrolPrimary = idx === 0;
      // 第 1 台车固定为巡查班，后续新增均固定为机动班
      if (isPatrolPrimary) {
        veh.teamType = "patrol";
      } else if (veh.teamType !== "mobile") {
        veh.teamType = "mobile";
      }
      const isMobile = !isPatrolPrimary;
      const vCard = document.createElement("div");
      vCard.className = "vehicle-km-card" + (isMobile ? " is-mobile" : "");

      const vHead = document.createElement("div");
      vHead.className = "line-item-head";

      const roleBadge = App.UI.createBadge(
        isPatrolPrimary ? "巡查班车辆" : "机动班车辆 #" + idx,
        isPatrolPrimary ? "primary" : "info"
      );
      roleBadge.classList.add("vehicle-role-badge");
      vHead.appendChild(roleBadge);

      if (isMobile) {
        const delVehBtn = document.createElement("button");
        delVehBtn.type = "button";
        delVehBtn.className = "btn btn-sm btn-danger-outline";
        delVehBtn.textContent = "删除";
        delVehBtn.addEventListener("click", function () {
          current.vehicles.splice(idx, 1);
          persistDraft();
          App.renderCurrentTab();
        });
        vHead.appendChild(delVehBtn);
      }
      vCard.appendChild(vHead);

      // 车辆下拉选择（存在问题的车辆醒目标注 [存在问题]）
      const selectRow = document.createElement("div");
      selectRow.className = "vehicle-select-row";

      const vehSelect = document.createElement("select");
      vehSelect.className = "form-control";
      vehSelect.setAttribute("aria-label", isMobile ? "机动班车辆 #" + idx : "巡查班车辆");
      const shownName = isMobile ? normalizeVehiclePlate(veh.name) : veh.name;

      if (managedVehicles.length === 0) {
        const emptyOpt = document.createElement("option");
        emptyOpt.value = "";
        emptyOpt.textContent = "请先在车辆设置中添加车辆";
        vehSelect.appendChild(emptyOpt);
        if (shownName) {
          const histOpt = document.createElement("option");
          histOpt.value = shownName;
          histOpt.textContent = shownName + "（历史记录）";
          vehSelect.appendChild(histOpt);
          vehSelect.value = shownName;
        }
      } else {
        const placeholderOpt = document.createElement("option");
        placeholderOpt.value = "";
        placeholderOpt.textContent = "请选择车辆";
        vehSelect.appendChild(placeholderOpt);

        const optionValues = new Set();
        managedVehicles.forEach(function (mv) {
          const value = isMobile ? normalizeVehiclePlate(mv.name) : mv.name;
          if (!value || optionValues.has(value)) return;
          optionValues.add(value);
          const opt = document.createElement("option");
          opt.value = value;
          opt.textContent = isVehicleFaulty(mv) ? "[存在问题] " + value : value;
          vehSelect.appendChild(opt);
        });

        if (shownName && !optionValues.has(shownName)) {
          const legacyOpt = document.createElement("option");
          legacyOpt.value = shownName;
          legacyOpt.textContent = shownName + "（未在当前列表）";
          vehSelect.appendChild(legacyOpt);
        }
        vehSelect.value = shownName || "";
      }

      selectRow.appendChild(vehSelect);

      if (managedVehicles.length === 0) {
        const quickSetBtn = document.createElement("button");
        quickSetBtn.type = "button";
        quickSetBtn.className = "btn btn-sm btn-secondary";
        quickSetBtn.textContent = "去添加车辆";
        quickSetBtn.addEventListener("click", function () {
          openVehicleManagerModal();
        });
        selectRow.appendChild(quickSetBtn);
      }

      vCard.appendChild(App.UI.createFormGroup("选择车辆", selectRow));

      // 若所选车辆处于「存在问题」状态，逐条展示红色问题提示及独立「已解决」按钮
      const faultAlertBox = document.createElement("div");
      faultAlertBox.className = "section-stack";
      function renderFaultNotice() {
        faultAlertBox.textContent = "";
        const info = findManagedVehicleByName(veh.name);
        const faults = getVehicleFaults(info);
        if (!isVehicleFaulty(info)) {
          faultAlertBox.hidden = true;
          return;
        }
        faultAlertBox.hidden = false;
        if (faults.length === 0) {
          const bar = document.createElement("div");
          bar.className = "vehicle-fault-bar";
          const msg = document.createElement("span");
          msg.className = "vehicle-fault-text";
          msg.textContent = "存在问题：车辆存在异常";
          const fixedBtn = document.createElement("button");
          fixedBtn.type = "button";
          fixedBtn.className = "btn btn-sm btn-outline vehicle-fixed-btn";
          fixedBtn.textContent = "已解决";
          fixedBtn.addEventListener("click", function () {
            markVehicleRepaired(info.name);
          });
          bar.appendChild(msg);
          bar.appendChild(fixedBtn);
          faultAlertBox.appendChild(bar);
          return;
        }
        faults.forEach(function (f, fIdx) {
          const bar = document.createElement("div");
          bar.className = "vehicle-fault-bar";
          const msg = document.createElement("span");
          msg.className = "vehicle-fault-text";
          msg.textContent =
            "问题" + (fIdx + 1) + "：" + f.desc + (f.time ? "（" + f.time + "）" : "");
          const fixedBtn = document.createElement("button");
          fixedBtn.type = "button";
          fixedBtn.className = "btn btn-sm btn-outline vehicle-fixed-btn";
          fixedBtn.textContent = "已解决";
          fixedBtn.addEventListener("click", function () {
            markVehicleRepaired(info.name, f.id);
          });
          bar.appendChild(msg);
          bar.appendChild(fixedBtn);
          faultAlertBox.appendChild(bar);
        });
      }
      renderFaultNotice();
      vCard.appendChild(faultAlertBox);

      let startInput = null;
      let endInput = null;
      let directInput = null;
      const resultBox = document.createElement("div");
      resultBox.className = "km-highlight-box";

      function refreshThisVehicle() {
        if (isMobile) {
          const val = parseOptionalNumber(veh.directKm);
          const dist = val !== null ? App.Utils.roundMoney(val) : calcRangeDistance(veh.startKm, veh.endKm).distance;
          resultBox.className = "km-highlight-box";
          resultBox.textContent = "机动班本车行驶里程：" + formatKm(dist) + " 公里";
        } else {
          const range = calcRangeDistance(veh.startKm, veh.endKm);
          if (range.isNegative) {
            resultBox.className = "km-highlight-box is-error";
            resultBox.textContent = "里程异常：交班公里数不能小于接班公里数";
          } else {
            const dist = range.hasRange ? range.distance : parseOptionalNumber(veh.directKm) || 0;
            const anomaly = checkPatrolMileageAnomaly(current.shiftKey, dist, range.hasRange);
            if (anomaly.isAbnormal) {
              resultBox.className = "km-highlight-box is-warning";
              resultBox.textContent =
                "巡查班本车行驶里程：" +
                formatKm(dist) +
                " 公里（" +
                anomaly.reason +
                "，请核对接班/交班公里数）";
            } else {
              resultBox.className = "km-highlight-box";
              resultBox.textContent = "巡查班本车行驶里程：" + formatKm(dist) + " 公里";
            }
          }
        }
        refreshTotalMileageDisplay();
      }

      if (isMobile) {
        // 机动班：取消接班/交班两个输入框，直接填写单个「行驶公里数（km）」
        directInput = document.createElement("input");
        directInput.type = "number";
        directInput.inputMode = "decimal";
        directInput.min = "0";
        directInput.step = "0.1";
        directInput.className = "form-control";
        directInput.placeholder = "直接输入本车行驶公里数（如 45）";
        const fallbackDist =
          veh.directKm !== "" && veh.directKm !== undefined
            ? veh.directKm
            : calcRangeDistance(veh.startKm, veh.endKm).hasRange
              ? formatKm(calcRangeDistance(veh.startKm, veh.endKm).distance)
              : "";
        directInput.value = fallbackDist;
        if (!veh.directKm && fallbackDist) {
          veh.directKm = fallbackDist;
        }
        directInput.addEventListener("input", function () {
          veh.directKm = directInput.value;
          veh.startKm = "";
          veh.endKm = "";
          persistDraft();
          refreshThisVehicle();
        });
        vCard.appendChild(App.UI.createFormGroup("行驶公里数（km）", directInput));
      } else {
        // 巡查班仅保留「接班公里数」（交班公里数统一在底部归档前补齐栏填写，避免重复占空间）
        startInput = document.createElement("input");
        startInput.type = "number";
        startInput.inputMode = "decimal";
        startInput.min = "0";
        startInput.step = "0.1";
        startInput.className = "form-control";
        startInput.placeholder = "接班公里数";
        startInput.value = veh.startKm || "";

        startInput.addEventListener("input", function () {
          veh.startKm = startInput.value;
          veh.directKm = "";
          veh._autoStartKm = false;
          persistDraft();
          refreshThisVehicle();
        });

        vCard.appendChild(App.UI.createFormGroup("接班公里数（交班公里数在页面底部填写）", startInput));
      }

      vehSelect.addEventListener("change", function () {
        if (isMobile && veh.mobileReport && normalizeVehiclePlate(veh.name) !== vehSelect.value) {
          // 显式码表属于原车，选另一辆车时不能继承。
          veh.endKm = "";
          veh.mobileReport = Object.assign({}, veh.mobileReport, {
            patrolVehicle: vehSelect.value, endOdometer: "", prevOdometer: "", odometerUpdatedAt: undefined
          });
        }
        veh.name = vehSelect.value;
        renderFaultNotice();
        persistDraft();
        refreshThisVehicle();
      });

      refreshThisVehicle();
      vCard.appendChild(resultBox);
      return vCard;
    }

    const vehiclesListBox = document.createElement("div");
    vehiclesListBox.className = "section-stack";
    current.vehicles.forEach(function (veh, idx) {
      vehiclesListBox.appendChild(buildUnifiedVehicleCard(veh, idx));
    });
    kmCard.appendChild(vehiclesListBox);

    // 底部三项实时汇总：巡查班小计 / 机动班小计 / 本班总行驶里程
    const summaryStrip = document.createElement("div");
    summaryStrip.className = "km-summary-grid";

    const patrolBox = document.createElement("div");
    patrolBox.className = "km-summary-item";
    const patrolLbl = document.createElement("span");
    patrolLbl.className = "km-summary-label";
    patrolLbl.textContent = "巡查班小计";
    patrolBox.appendChild(patrolLbl);
    patrolBox.appendChild(patrolSubVal);

    const mobileBox = document.createElement("div");
    mobileBox.className = "km-summary-item";
    const mobileLbl = document.createElement("span");
    mobileLbl.className = "km-summary-label";
    mobileLbl.textContent = "机动班小计";
    mobileBox.appendChild(mobileLbl);
    mobileBox.appendChild(mobileSubVal);

    const totalBox = document.createElement("div");
    totalBox.className = "km-summary-item is-total";
    const totalLbl = document.createElement("span");
    totalLbl.className = "km-summary-label";
    totalLbl.textContent = "本班总行驶里程";
    totalBox.appendChild(totalLbl);
    totalBox.appendChild(totalVal);

    summaryStrip.appendChild(patrolBox);
    summaryStrip.appendChild(mobileBox);
    summaryStrip.appendChild(totalBox);
    kmCard.appendChild(summaryStrip);
    refreshTotalMileageDisplay();
    wrap.appendChild(kmCard);
    }

    // ==================== 4. 当班数据统计（自动联动汇总区 + 高频手动计数区 + 可折叠其余项） ====================
    const counterCard = document.createElement("section");
    counterCard.className = "card";

    const counterHead = document.createElement("div");
    counterHead.className = "card-header";
    counterHead.style.alignItems = "center";
    const counterTitle = document.createElement("h2");
    counterTitle.className = "card-title";
    counterTitle.textContent = "当班数据统计";
    const moreMenu = document.createElement("details");
    moreMenu.className = "pr-more-menu";
    moreMenu.style.marginLeft = "auto";
    const moreSum = document.createElement("summary");
    moreSum.className = "btn btn-sm btn-secondary shift-compact-pill-btn";
    moreSum.style.listStyle = "none";
    moreSum.textContent = "更多 ▾";
    const morePanel = document.createElement("div");
    morePanel.className = "pr-more-panel";
    function addStatMoreAction(label, onClick) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pr-more-item";
      b.textContent = label;
      b.addEventListener("click", function () {
        moreMenu.open = false;
        onClick();
      });
      morePanel.appendChild(b);
    }
    const sqCfgView = App.Storage && typeof App.Storage.loadSquadSettings === "function"
      ? App.Storage.loadSquadSettings()
      : null;
    const holidayActiveView = App.Storage && typeof App.Storage.isHolidayModeActive === "function"
      ? App.Storage.isHolidayModeActive(sqCfgView)
      : false;
    function openHolidayModeQuickModal() {
      const cfgNow = App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : {};
      const hmNow = (cfgNow && cfgNow.holidayMode) || { enabled: false, endDate: "", label: "", note: "" };
      const mBody = document.createElement("div");
      mBody.className = "section-stack";
      mBody.style.gap = "10px";
      const cbLbl = document.createElement("label");
      cbLbl.style.cssText = "display:flex;align-items:center;gap:8px;font-size:14px;font-weight:700;cursor:pointer;";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = Boolean(hmNow.enabled);
      cbLbl.appendChild(cb);
      const cbSp = document.createElement("span");
      cbSp.textContent = "启用节假日模式（收纳施工、前置机动班/联巡/疏导/日报）";
      cbLbl.appendChild(cbSp);
      const endIn = document.createElement("input");
      endIn.type = "date";
      endIn.className = "form-control";
      endIn.value = hmNow.endDate || "";
      const lblIn = document.createElement("input");
      lblIn.type = "text";
      lblIn.className = "form-control";
      lblIn.placeholder = "如：春节保畅 / 国庆保通（选填）";
      lblIn.value = hmNow.label || "";
      mBody.appendChild(cbLbl);
      mBody.appendChild(App.UI.createFormGroup("自动结束日期（选填，次日自动恢复常规）", endIn));
      mBody.appendChild(App.UI.createFormGroup("节假日名称（选填）", lblIn));
      const saveB = document.createElement("button");
      saveB.type = "button";
      saveB.className = "btn btn-primary";
      saveB.textContent = "保存设置";
      const closeHm = App.UI.openModal({ title: "节假日模式设置", bodyEl: mBody, footerEl: saveB });
      saveB.addEventListener("click", function () {
        if (App.Storage && typeof App.Storage.saveSquadSettings === "function") {
          cfgNow.holidayMode = {
            enabled: Boolean(cb.checked),
            endDate: endIn.value.trim(),
            label: lblIn.value.trim(),
            note: hmNow.note || ""
          };
          App.Storage.saveSquadSettings(cfgNow);
        }
        closeHm();
        App.UI.showToast(cb.checked ? "已开启节假日模式" : "已恢复常规模式", "success");
        App.renderCurrentTab();
      });
    }

    const linkedCorrectedPre = computeLinkedConstructionCorrected(current.date, current.shiftKey);
    const displayCorrectedPre = Math.max(sanitizeCount(current.dailySummary.constructionCorrected, false), linkedCorrectedPre);
    const stopWorkCountPre = sanitizeCount(current.dailySummary.stopWorkNotices, false);
    const activeConstCntPre = lastDualTabCounts ? lastDualTabCounts.activeCnt : 0;
    const hasEmergencyConstruction = activeConstCntPre > 0 ||
      sanitizeCount(current.dailySummary.constructionChecked, false) > 0 ||
      displayCorrectedPre > 0 ||
      stopWorkCountPre > 0;
    const hideConstructionInHoliday = Boolean(holidayActiveView && !hasEmergencyConstruction);

    addStatMoreAction(holidayActiveView ? "节假日模式（已开启 · 点击配置）" : "开启节假日模式", openHolidayModeQuickModal);
    if (hideConstructionInHoliday) {
      addStatMoreAction("施工检查 / 整改（节假日已收纳）", function () {
        activeSubTab = "patrolChecks";
        App.renderCurrentTab();
        global.scrollTo(0, 0);
      });
    }
    addStatMoreAction("粘贴统计（清洗）", function () {
      openObstacleClearModal(current, "input");
    });
    addStatMoreAction("复制填报清单", function () {
      const txt = buildNewSystemChecklistText(current);
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(ok ? "已复制新系统 23 项填报清单" : "复制失败，请检查剪贴板权限", ok ? "success" : "error");
      });
    });
    addStatMoreAction("节假日数据统计", function () {
      if (App.HolidayDailyReport && typeof App.HolidayDailyReport.openDailyReportModal === "function") {
        App.HolidayDailyReport.openDailyReportModal(current.date);
      } else {
        App.UI.showToast("节假日统计模块加载中，请稍后重试", "warning");
      }
    });
    moreMenu.appendChild(moreSum);
    moreMenu.appendChild(morePanel);
    counterHead.appendChild(counterTitle);
    counterHead.appendChild(moreMenu);
    counterCard.appendChild(counterHead);

    // 节假日统计低频项容器：稍后挂载至「更多统计项」折叠区内，保持首屏紧凑
    const holidayQuickRow = document.createElement("div");
    holidayQuickRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0 6px;font-size:12px;";
    function makeInlineStepper(label, val, onChange) {
      const box = document.createElement("div");
      box.style.cssText = "display:inline-flex;align-items:center;gap:4px;padding:3px 6px;border:1px solid var(--border);border-radius:8px;";
      const lbl = document.createElement("span");
      lbl.className = "text-muted";
      lbl.textContent = label;
      const minus = document.createElement("button");
      minus.type = "button";
      minus.className = "btn btn-sm btn-ghost-subtle";
      minus.style.cssText = "min-width:28px;min-height:28px;padding:0;font-weight:700;";
      minus.textContent = "−";
      const numEl = document.createElement("strong");
      numEl.style.cssText = "min-width:16px;text-align:center;";
      numEl.textContent = String(val);
      const plus = document.createElement("button");
      plus.type = "button";
      plus.className = "btn btn-sm btn-ghost-subtle";
      plus.style.cssText = "min-width:28px;min-height:28px;padding:0;font-weight:700;";
      plus.textContent = "+";
      minus.addEventListener("click", function () {
        const next = Math.max(0, Number(numEl.textContent) - 1);
        numEl.textContent = String(next);
        onChange(next);
      });
      plus.addEventListener("click", function () {
        const next = Number(numEl.textContent) + 1;
        numEl.textContent = String(next);
        onChange(next);
      });
      box.appendChild(lbl);
      box.appendChild(minus);
      box.appendChild(numEl);
      box.appendChild(plus);
      return box;
    }
    const curHeadcount = Number.isFinite(Number(current.patrolHeadcount)) && Number(current.patrolHeadcount) > 0
      ? Math.round(Number(current.patrolHeadcount))
      : 2;
    if (!Array.isArray(current.congestionLogs)) current.congestionLogs = [];

    const curJointSum = getJointPoliceSummary(current);
    function toggleMainJointPolice() {
      const prior = current.hasJointPolice;
      current.hasJointPolice = !prior;
      if (!persistDraft({ silent: true })) {
        current.hasJointPolice = prior;
        App.UI.showToast("联巡标记保存失败，请重试", "error");
        return;
      }
      App.renderCurrentTab();
    }

    function openCongestionEntryModal() {
      const mBody = document.createElement("div");
      mBody.className = "section-stack";
      mBody.style.gap = "8px";
      const timeRow = document.createElement("div");
      timeRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
      const sIn = document.createElement("input");
      sIn.type = "time"; sIn.className = "form-control"; sIn.style.cssText = "flex:1;min-width:110px;font-size:15px;";
      const eIn = document.createElement("input");
      eIn.type = "time"; eIn.className = "form-control"; eIn.style.cssText = "flex:1;min-width:110px;font-size:15px;";
      const durIn = document.createElement("input");
      durIn.type = "text"; durIn.inputMode = "numeric"; durIn.className = "form-control"; durIn.placeholder = "时长（分钟，如 15）"; durIn.style.fontSize = "16px";
      const noteIn = document.createElement("input");
      noteIn.type = "text"; noteIn.className = "form-control"; noteIn.placeholder = "简要桩号/备注（可选）"; noteIn.style.fontSize = "15px";
      function recalcDur() {
        if (!sIn.value || !eIn.value) return;
        const sp = sIn.value.split(":").map(Number);
        const ep = eIn.value.split(":").map(Number);
        if (sp.length === 2 && ep.length === 2) {
          let diff = (ep[0] * 60 + ep[1]) - (sp[0] * 60 + sp[1]);
          if (diff < 0) diff += 1440;
          durIn.value = String(Math.max(0, diff));
        }
      }
      sIn.addEventListener("change", recalcDur);
      eIn.addEventListener("change", recalcDur);
      timeRow.appendChild(sIn);
      timeRow.appendChild(eIn);
      const tHint = document.createElement("div");
      tHint.className = "text-muted"; tHint.style.fontSize = "12px";
      tHint.textContent = "可选起止时间自动算分钟，也可直接填时长（分钟）";
      mBody.appendChild(tHint);
      mBody.appendChild(timeRow);
      mBody.appendChild(durIn);
      mBody.appendChild(noteIn);
      const saveBtn = document.createElement("button");
      saveBtn.type = "button"; saveBtn.className = "btn btn-primary"; saveBtn.textContent = "保存疏导记录";
      const closeM = App.UI.openModal({ title: "新增疏导拥堵记录", bodyEl: mBody, footerEl: saveBtn });
      saveBtn.addEventListener("click", function () {
        const dur = Math.max(0, Math.round(Number(durIn.value) || 0));
        if (dur <= 0) {
          App.UI.showToast("请填写大于 0 的疏导时长（分钟）", "warning");
          return;
        }
        if (!Array.isArray(current.congestionLogs)) current.congestionLogs = [];
        current.congestionLogs.push({
          id: App.Utils.generateId("cong"),
          startTime: sIn.value || "",
          endTime: eIn.value || "",
          durationMinutes: dur,
          note: noteIn.value.trim(),
          createdAt: new Date().toISOString()
        });
        persistDraft();
        closeM();
        App.UI.showToast("已记录疏导拥堵 " + dur + " 分钟", "success");
        App.renderCurrentTab();
      });
    }

    // 主班次卡片轻量勾选「含交警（路警联巡）」+ 节假日模式常驻状态胶囊与高频快捷条
    if (holidayActiveView) {
      const hmBarWrap = document.createElement("div");
      hmBarWrap.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:8px;";
      const hmPill = document.createElement("button");
      hmPill.type = "button";
      hmPill.className = "holiday-mode-banner-pill";
      const hmLblPrefix = (sqCfgView && sqCfgView.holidayMode && sqCfgView.holidayMode.label) ? sqCfgView.holidayMode.label : "节假日模式";
      hmPill.textContent = hmLblPrefix + " · " + (hasEmergencyConstruction ? "应急施工已展开 ×" : "施工已收纳 ×");
      hmPill.addEventListener("click", openHolidayModeQuickModal);
      hmBarWrap.appendChild(hmPill);
      counterCard.appendChild(hmBarWrap);

      const totalCongMin = current.congestionLogs.reduce(function (acc, c) { return acc + (Number(c && c.durationMinutes) || 0); }, 0);
      const hmStrip = document.createElement("div");
      hmStrip.className = "holiday-quick-strip";

      const hmMobBtn = document.createElement("button");
      hmMobBtn.type = "button";
      hmMobBtn.className = "holiday-quick-btn";
      hmMobBtn.textContent = "+ 机动班粘贴/录入";
      hmMobBtn.addEventListener("click", function () { openAddMobileEntryModal(current); });

      const hmJointBtn = document.createElement("button");
      hmJointBtn.type = "button";
      hmJointBtn.className = "holiday-quick-btn" + (current.hasJointPolice ? " is-active" : "");
      hmJointBtn.textContent = (current.hasJointPolice ? "✓ " : "") + "路警联巡（" + curJointSum.total + "）";
      hmJointBtn.addEventListener("click", toggleMainJointPolice);

      const hmCongBtn = document.createElement("button");
      hmCongBtn.type = "button";
      hmCongBtn.className = "holiday-quick-btn";
      hmCongBtn.textContent = "疏导拥堵（" + current.congestionLogs.length + "次/" + totalCongMin + "分）";
      hmCongBtn.addEventListener("click", openCongestionEntryModal);

      const hmRepBtn = document.createElement("button");
      hmRepBtn.type = "button";
      hmRepBtn.className = "holiday-quick-btn is-active";
      hmRepBtn.textContent = "22:30 节假日日报 ›";
      hmRepBtn.addEventListener("click", function () {
        if (App.HolidayDailyReport && typeof App.HolidayDailyReport.openDailyReportModal === "function") {
          App.HolidayDailyReport.openDailyReportModal(current.date);
        }
      });

      hmStrip.appendChild(hmMobBtn);
      hmStrip.appendChild(hmJointBtn);
      hmStrip.appendChild(hmCongBtn);
      hmStrip.appendChild(hmRepBtn);
      counterCard.appendChild(hmStrip);
    } else {
      // 常规模式下在统计区顶部提供轻量「含交警（路警联巡）」勾选胶囊
      const regJointRow = document.createElement("div");
      regJointRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap;";
      const regJointBtn = document.createElement("button");
      regJointBtn.type = "button";
      regJointBtn.className = "holiday-joint-toggle" + (current.hasJointPolice ? " is-on" : "");
      regJointBtn.textContent = (current.hasJointPolice ? "✓ " : "") + "含交警（路警联巡 · 主班" + curJointSum.mainCount + "+机动" + curJointSum.mobileCount + "）";
      regJointBtn.addEventListener("click", toggleMainJointPolice);
      regJointRow.appendChild(regJointBtn);
      counterCard.appendChild(regJointRow);
    }

    // 折叠区内懒构建「出动人数 + 路警联巡单一汇总摘要（无冲突旧步进器） + 疏导拥堵」，首屏折叠态零提前建 DOM
    let holidayQuickRowBuilt = false;
    function populateHolidayQuickRow() {
      if (holidayQuickRowBuilt) return;
      holidayQuickRowBuilt = true;
      holidayQuickRow.appendChild(makeInlineStepper("出动人数", curHeadcount, function (n) {
        current.patrolHeadcount = Math.max(1, n);
        persistDraft();
      }));
      const jointReadonlyChip = document.createElement("button");
      jointReadonlyChip.type = "button";
      jointReadonlyChip.className = "holiday-joint-toggle" + (current.hasJointPolice ? " is-on" : "");
      jointReadonlyChip.textContent = "路警联巡：主班" + curJointSum.mainCount + " + 机动" + curJointSum.mobileCount;
      jointReadonlyChip.title = "点击切换主班次是否含交警；机动班联巡在添加机动班时自动识别或勾选";
      jointReadonlyChip.addEventListener("click", toggleMainJointPolice);
      holidayQuickRow.appendChild(jointReadonlyChip);
      const congBtn = document.createElement("button");
      congBtn.type = "button";
      congBtn.className = "btn btn-sm btn-outline";
      congBtn.style.cssText = "font-size:12px;padding:4px 8px;min-height:34px;white-space:nowrap;";
      congBtn.textContent = "+ 疏导拥堵" + (current.congestionLogs.length > 0 ? " (" + current.congestionLogs.length + ")" : "");
      congBtn.addEventListener("click", openCongestionEntryModal);
      holidayQuickRow.appendChild(congBtn);
    }

    // 4.0 顶部核心/自动联动汇总区（展示路产赔补偿、事故、检查服务区及各类通知书）
    const linkedCorrected = computeLinkedConstructionCorrected(current.date, current.shiftKey);
    const displayCorrected = Math.max(sanitizeCount(current.dailySummary.constructionCorrected, false), linkedCorrected);
    const effectiveLegalDocs = getEffectiveLegalDocs(current.dailySummary, linkedComp.cases);
    const effAccTop = getEffectiveAccidentStats(current.dailySummary, linkedComp.cases);
    const saChecksTop = getAutoServiceAreaChecks(current.date, current.shiftKey);
    // 实时同步草稿显示值（确保折叠角标与导出一致）
    current.dailySummary.legalDocsIssued = effectiveLegalDocs;

    const autoGrid = document.createElement("div");
    autoGrid.className = "auto-stats-grid sys23-top-grid";
    autoGrid.style.gridTemplateColumns = "repeat(2, minmax(0, 1fr))";

    // 顶部自动联动汇总区：「路产赔补偿」通栏置顶；整改通知书直接分列四项（施工/停工/服务区/拯救），不做汇总相加
    const stopWorkCount = sanitizeCount(current.dailySummary.stopWorkNotices, false);
    const serviceAreaNoticeCount = sanitizeCount(current.dailySummary.serviceAreaNotices, false);
    const rescueNoticeCount = sanitizeCount(current.dailySummary.rescueNotices, false);
    const compBigCard = document.createElement("div");
    compBigCard.className = "auto-stat-pill";
    compBigCard.style.cssText = "grid-column:1 / -1;display:flex;flex-direction:row !important;align-items:center !important;justify-content:space-between !important;gap:10px;padding:10px 12px;text-align:left !important;";
    const compLeft = document.createElement("div");
    compLeft.style.cssText = "display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;flex:1;text-align:left;";
    const compLbl = document.createElement("span");
    compLbl.className = "auto-stat-label";
    compLbl.style.textAlign = "left";
    compLbl.textContent = "路产赔补偿 · 事故 · 法律文书";
    const compVal = document.createElement("strong");
    compVal.className = "auto-stat-value";
    compVal.style.cssText = "font-size:15px;line-height:1.35;text-align:left;";
    compVal.textContent = "¥" + App.Utils.formatMoney(linkedComp.amount) + " / " + linkedComp.cases + "宗 · 事故 " + effAccTop.total + "宗 · 文书 " + effectiveLegalDocs + "份";
    compLeft.appendChild(compLbl);
    compLeft.appendChild(compVal);
    const compActionBtn = document.createElement("button");
    compActionBtn.type = "button";
    compActionBtn.className = "btn btn-primary";
    compActionBtn.style.cssText = "min-height:42px;padding:0 16px;font-size:14px;font-weight:700;border-radius:10px;flex-shrink:0;white-space:nowrap;";
    compActionBtn.textContent = "去记录";
    compActionBtn.addEventListener("click", function () { activeSubTab = "compensation"; App.renderCurrentTab(); global.scrollTo(0, 0); });
    compBigCard.appendChild(compLeft);
    compBigCard.appendChild(compActionBtn);
    autoGrid.appendChild(compBigCard);

    const autoGridItems = [
      {
        label: "服务区",
        value: saChecksTop + " 次",
        onClick: function () {
          const psa = App.Modules && App.Modules["patrol-service-areas"];
          if (psa && typeof psa.openServiceAreaLogsModal === "function") {
            psa.openServiceAreaLogsModal();
          } else {
            activeSubTab = "patrolChecks";
            App.renderCurrentTab();
            global.scrollTo(0, 0);
          }
        }
      },
      {
        label: "报修缺陷",
        value: sanitizeCount(current.dailySummary.facilityDefects, false) + " 处",
        onClick: function () {
          if (App && typeof App.switchTab === "function") {
            App.switchTab("issues");
          }
        }
      }
    ];
    if (!hideConstructionInHoliday) {
      autoGridItems.push(
        {
          label: "检查施工点 / 纠正违规",
          value: sanitizeCount(current.dailySummary.constructionChecked, false) + " 处 / " + displayCorrected + " 次",
          fullRow: true,
          onClick: function () { activeSubTab = "patrolChecks"; App.renderCurrentTab(); global.scrollTo(0, 0); }
        },
        {
          label: "整改通知书（施工 / 停工 / 服务区 / 拯救）",
          value: "施工 " + displayCorrected + " · 停工 " + stopWorkCount + " · 服务区 " + serviceAreaNoticeCount + " · 拯救 " + rescueNoticeCount,
          fullRow: true,
          onClick: function () { activeSubTab = "patrolChecks"; App.renderCurrentTab(); global.scrollTo(0, 0); }
        }
      );
    }
    autoGridItems.forEach(function (item) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "auto-stat-pill";
      if (item.fullRow) {
        cell.style.gridColumn = "1 / -1";
      }
      const lbl = document.createElement("span");
      lbl.className = "auto-stat-label";
      lbl.textContent = item.label;
      if (item.hint) {
        lbl.style.display = "flex";
        lbl.style.alignItems = "center";
        lbl.style.justifyContent = "space-between";
        lbl.style.width = "100%";
        const hintEl = document.createElement("span");
        hintEl.style.fontSize = "11px";
        hintEl.style.fontWeight = "600";
        hintEl.style.color = "var(--primary, #1D4ED8)";
        hintEl.textContent = item.hint;
        if (typeof item.onHintClick === "function") {
          hintEl.style.padding = "1px 6px";
          hintEl.style.borderRadius = "999px";
          hintEl.style.background = "var(--primary-soft)";
          hintEl.addEventListener("click", item.onHintClick);
        }
        lbl.appendChild(hintEl);
      }
      const val = document.createElement("strong");
      val.className = "auto-stat-value";
      val.textContent = item.value;
      cell.appendChild(lbl);
      cell.appendChild(val);
      cell.addEventListener("click", item.onClick);
      autoGrid.appendChild(cell);
    });
    counterCard.appendChild(autoGrid);

    // 可折叠「手动微调」提前至固定汇总卡片正下方：快速微调施工/违法/整改/报修联动项
    const tuneDetails = document.createElement("details");
    tuneDetails.className = "issue-collapse-filter";
    tuneDetails.style.marginTop = "8px";
    tuneDetails.style.marginBottom = "4px";
    const tuneSummary = document.createElement("summary");
    tuneSummary.textContent = "手动微调（施工 / 整改通知 / 报修缺陷）";
    tuneDetails.appendChild(tuneSummary);

    const tuneGrid = document.createElement("div");
    tuneGrid.className = "gd-summary-grid";
    tuneGrid.style.marginTop = "8px";
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "检查施工点（微调）",
        unit: "处",
        value: current.dailySummary.constructionChecked,
        stableCounter: true,
        onChange: function (val) {
          const summary = current.dailySummary;
          if (summary.constructionChecked === val) return;
          // 手填的是合计，先调整补录；低于流水数时同步下调当前流水显示值。
          const actionCount = Math.min(summary.constructionActionCount, val);
          setConstructionCountParts(summary, actionCount, val - actionCount);
          persistDraft({ silent: true });
        }
      })
    );
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "纠正施工违规（微调）",
        unit: "次",
        value: displayCorrected,
        onChange: function (val) {
          current.dailySummary.constructionCorrected = val;
          persistDraft();
        }
      })
    );
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "开停工整改通知书（微调）",
        unit: "份",
        value: current.dailySummary.stopWorkNotices,
        onChange: function (val) {
          current.dailySummary.stopWorkNotices = val;
          persistDraft();
        }
      })
    );
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "服务区整改通知（微调）",
        unit: "份",
        value: current.dailySummary.serviceAreaNotices,
        onChange: function (val) {
          current.dailySummary.serviceAreaNotices = val;
          persistDraft();
        }
      })
    );
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "拯救整改通知（微调）",
        unit: "份",
        value: current.dailySummary.rescueNotices,
        onChange: function (val) {
          current.dailySummary.rescueNotices = val;
          persistDraft();
        }
      })
    );
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "报修缺陷（微调）",
        unit: "处",
        value: current.dailySummary.facilityDefects,
        onChange: function (val) {
          current.dailySummary.facilityDefects = val;
          persistDraft();
        }
      })
    );
    tuneDetails.appendChild(tuneGrid);
    counterCard.appendChild(tuneDetails);

    // 4.0b 高频常驻单行紧凑区（- 0 +，由 STAT_SCHEMA 顺序驱动）
    const statStack = document.createElement("div");
    statStack.className = "section-stack";
    statStack.style.marginTop = "8px";
    statStack.style.gap = "6px";

    const obstacleLogCount = loadObstacleLogs().length;
    const bridgeLogCount = loadBridgeLogs().length;
    STAT_SCHEMA.filter(function (f) { return f.group === "high"; }).forEach(function (it) {
      const rowCell = createStatSingleCell({
        label: it.label,
        unit: it.unit || "",
        compact: true,
        value: current.dailySummary[it.key],
        onChange: function (val) { current.dailySummary[it.key] = val; persistDraft(); }
      });
      if (it.key === "roadObstacles" || it.key === "bridgeChecks") {
        const isBr = it.key === "bridgeChecks";
        const cnt = isBr ? bridgeLogCount : obstacleLogCount;
        const statBtn = document.createElement("button");
        statBtn.type = "button";
        statBtn.className = "btn btn-sm btn-outline";
        statBtn.style.cssText = "padding:3px 9px;font-size:12px;white-space:nowrap;flex-shrink:0;margin-left:auto;";
        statBtn.textContent = "导入";
        statBtn.addEventListener("click", function () {
          openObstacleClearModal(current, isBr ? "bridge" : "obstacle");
        });
        const headEl = rowCell.querySelector(".gd-stat-head");
        if (headEl) {
          headEl.style.display = "flex";
          headEl.style.alignItems = "center";
          headEl.style.gap = "6px";
          headEl.style.flex = "1";
          headEl.style.minWidth = "0";
          headEl.appendChild(statBtn);
        } else {
          rowCell.appendChild(statBtn);
        }
      }
      statStack.appendChild(rowCell);
    });

    counterCard.appendChild(statStack);

    // 4.0c 低频系统统计项（单一配置表 STAT_SCHEMA 驱动，默认收起，单列紧凑行）
    const lowFreqItems = STAT_SCHEMA.filter(function (f) { return f.group === "low"; });
    const lowFilledCount = lowFreqItems.filter(function (it) {
      return sanitizeCount(current.dailySummary[it.key], false) > 0;
    }).length;
    const lowDetails = document.createElement("details");
    lowDetails.className = "issue-collapse-filter";
    lowDetails.style.marginTop = "8px";
    const lowSummary = document.createElement("summary");
    function refreshLowSummary() {
      const c = lowFreqItems.filter(function (it) {
        return sanitizeCount(current.dailySummary[it.key], false) > 0;
      }).length;
      lowSummary.textContent = "展开更多系统统计项（已填 " + c + " 项）";
    }
    refreshLowSummary();
    lowDetails.appendChild(lowSummary);

    const lowGrid = document.createElement("div");
    lowGrid.className = "sys23-low-grid";
    lowFreqItems.forEach(function (it) {
      lowGrid.appendChild(
        createStatSingleCell({
          label: it.label,
          unit: "",
          compact: true,
          value: current.dailySummary[it.key],
          onChange: function (val) {
            current.dailySummary[it.key] = val;
            refreshLowSummary();
            persistDraft();
          }
        })
      );
    });
    lowDetails.appendChild(lowGrid);
    counterCard.appendChild(lowDetails);

    // 4.1 其余 10 项统计与撞障碍物记录收缩栏（默认折叠，导出时仍自动剔除 0 值）
    const currentHits = normalizeObstacleHits(current.obstacleHits);
    current.obstacleHits = currentHits;

    const moreStatsDetails = document.createElement("details");
    moreStatsDetails.className = "shift-more-stats";
    moreStatsDetails.style.marginBottom = "14px";
    moreStatsDetails.open = moreStatsExpanded;
    if (moreStatsExpanded) populateHolidayQuickRow();
    moreStatsDetails.addEventListener("toggle", function () {
      moreStatsExpanded = moreStatsDetails.open;
      if (moreStatsDetails.open) populateHolidayQuickRow();
    });

    const moreSummary = document.createElement("summary");
    moreSummary.className = "shift-more-stats-summary";
    const moreSummaryTitle = document.createElement("span");
    moreSummaryTitle.className = "shift-more-stats-title";
    moreSummaryTitle.textContent = "特殊记录（冲卡车处置 · 撞障碍物记录）";
    const moreCountBadge = App.UI.createBadge("", "primary");
    moreCountBadge.classList.add("shift-more-stats-badge");

    function refreshMoreStatsBadge() {
      const rushList = normalizeRushGateLogs(current.rushGateLogs);
      const filled =
        (sanitizeCount(current.dailySummary.rushGateCount, false) > 0 ? 1 : 0) +
        (currentHits.length > 0 ? 1 : 0) +
        (rushList.length > 0 ? 1 : 0);
      if (filled > 0) {
        moreCountBadge.textContent = "已填 " + filled + " 项";
        moreCountBadge.hidden = false;
      } else {
        moreCountBadge.hidden = true;
      }
    }
    refreshMoreStatsBadge();

    moreSummary.appendChild(moreSummaryTitle);
    moreSummary.appendChild(moreCountBadge);
    moreStatsDetails.appendChild(moreSummary);

    // 仅保留系统 23 项以外的「冲卡车处置」，移除与「展开更多系统统计项」重复的旧输入框
    const moreGrid = document.createElement("div");
    moreGrid.className = "gd-summary-grid shift-more-stats-grid";
    moreGrid.appendChild(
      createStatSingleCell({
        label: "冲卡车处置",
        unit: "次",
        compact: true,
        value: current.dailySummary.rushGateCount,
        onChange: function (val) {
          current.dailySummary.rushGateCount = val;
          refreshMoreStatsBadge();
          persistDraft();
        }
      })
    );
    moreStatsDetails.appendChild(moreGrid);
    moreStatsDetails.appendChild(holidayQuickRow);

    // 4.2 车辆撞障碍物记录（收纳在更多统计项收缩栏内，紧凑排版）
    const obsSection = document.createElement("div");
    obsSection.className = "shift-more-obs-section";

    const obsHead = document.createElement("div");
    obsHead.className = "form-label-row shift-compact-head";

    const obsLabel = document.createElement("span");
    obsLabel.className = "form-label";
    obsLabel.textContent = "车辆撞障碍物记录（" + currentHits.length + " 起）";

    const addObsBtn = document.createElement("button");
    addObsBtn.type = "button";
    addObsBtn.className = "btn btn-sm btn-secondary shift-compact-pill-btn";
    addObsBtn.textContent = "+ 添加记录";
    addObsBtn.addEventListener("click", function () {
      openObstacleHitModal(current, null, -1);
    });

    obsHead.appendChild(obsLabel);
    obsHead.appendChild(addObsBtn);
    obsSection.appendChild(obsHead);

    if (currentHits.length === 0) {
      const obsEmpty = document.createElement("p");
      obsEmpty.className = "shift-compact-empty";
      obsEmpty.textContent = "本班暂无记录";
      obsSection.appendChild(obsEmpty);
    } else {
      const obsList = document.createElement("div");
      obsList.className = "section-stack shift-compact-list";
      currentHits.forEach(function (hit, idx) {
        const itemEl = document.createElement("div");
        itemEl.className = "obstacle-item is-compact";

        const headRow = document.createElement("div");
        headRow.className = "obstacle-item-compact-row";

        const infoCol = document.createElement("div");
        infoCol.className = "obstacle-item-compact-info";
        const infoParts = [
          hit.plate + (hit.time ? " · " + hit.time : ""),
          hit.stake || "",
          hit.obstacle || "",
          hit.note || ""
        ].filter(Boolean);
        infoCol.textContent = infoParts.join(" | ");

        const btnGroup = document.createElement("div");
        btnGroup.className = "obstacle-item-compact-ops";

        const ideaBtn = document.createElement("button");
        ideaBtn.type = "button";
        ideaBtn.className = "btn btn-sm btn-secondary shift-compact-op-btn";
        ideaBtn.textContent = "记灵感";
        ideaBtn.addEventListener("click", function () {
          if (App.Modules && App.Modules["news-ideas"]) {
            const timeText = [current.date || App.Utils.formatDateOnly(new Date()), hit.time].filter(Boolean).join(" ");
            const detailParts = [
              "涉事车牌：" + hit.plate,
              hit.obstacle ? "障碍物：" + hit.obstacle : "",
              hit.note ? "现场情况：" + hit.note : ""
            ].filter(Boolean);
            App.Modules["news-ideas"].openIdeaModal({
              title: (hit.stake ? hit.stake + " " : "") + "快速处置" + (hit.obstacle || "路面障碍物"),
              category: "应急处突",
              time: timeText,
              location: hit.stake || "",
              highlights: detailParts.join("；")
            });
          }
        });

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline shift-compact-op-btn";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openObstacleHitModal(current, hit, idx);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline shift-compact-op-btn";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          if (App.ImageStore && Array.isArray(hit.imageIds) && hit.imageIds.length > 0) {
            App.ImageStore.deleteImages(hit.imageIds);
          }
          current.obstacleHits.splice(idx, 1);
          persistDraft();
          App.renderCurrentTab();
        });

        const copyScriptBtn = document.createElement("button");
        copyScriptBtn.type = "button";
        copyScriptBtn.className = "btn btn-sm btn-primary shift-compact-op-btn";
        copyScriptBtn.textContent = "复制话术";
        copyScriptBtn.addEventListener("click", function () {
          App.Utils.copyText(buildObstacleScript(hit, idx + 1)).then(function (ok) {
            App.UI.showToast(ok ? "已复制标准话术" : "复制失败", ok ? "success" : "error");
          });
        });

        btnGroup.appendChild(copyScriptBtn);
        btnGroup.appendChild(ideaBtn);
        btnGroup.appendChild(editBtn);
        btnGroup.appendChild(delBtn);
        headRow.appendChild(infoCol);
        headRow.appendChild(btnGroup);
        itemEl.appendChild(headRow);

        const hitStrip = App.UI.createImageStrip({
          imageIds: hit.imageIds,
          onDeleteImage: function (deletedId) {
            hit.imageIds = (hit.imageIds || []).filter(function (id) {
              return id !== deletedId;
            });
            if (App.ImageStore) {
              App.ImageStore.deleteImage(deletedId);
            }
            persistDraft();
            App.renderCurrentTab();
            App.UI.showToast("已删除该现场照片", "info");
          }
        });
        if (hitStrip) {
          itemEl.appendChild(hitStrip);
        }

        obsList.appendChild(itemEl);
      });
      obsSection.appendChild(obsList);
    }
    moreStatsDetails.appendChild(obsSection);

    // 4.3 冲卡车处置记录（紧凑排版，方便晚班交接与汇报汇总）
    const rushSection = document.createElement("div");
    rushSection.className = "shift-compact-section";
    const currentRushes = normalizeRushGateLogs(current.rushGateLogs);
    current.rushGateLogs = currentRushes;

    const rushHead = document.createElement("div");
    rushHead.className = "form-label-row shift-compact-head";
    const rushLabel = document.createElement("span");
    rushLabel.className = "form-label";
    rushLabel.textContent = "冲卡车处置记录（" + currentRushes.length + " 起）";

    const addRushBtn = document.createElement("button");
    addRushBtn.type = "button";
    addRushBtn.className = "btn btn-sm btn-secondary shift-compact-pill-btn";
    addRushBtn.textContent = "+ 添加冲卡记录";
    addRushBtn.addEventListener("click", function () {
      openRushGateModal(current, null, -1);
    });
    rushHead.appendChild(rushLabel);
    rushHead.appendChild(addRushBtn);
    rushSection.appendChild(rushHead);

    if (currentRushes.length === 0) {
      const rushEmpty = document.createElement("p");
      rushEmpty.className = "shift-compact-empty";
      rushEmpty.textContent = "本班暂无记录";
      rushSection.appendChild(rushEmpty);
    } else {
      const rushList = document.createElement("div");
      rushList.className = "section-stack shift-compact-list";
      currentRushes.forEach(function (r, idx) {
        const itemEl = document.createElement("div");
        itemEl.className = "obstacle-item is-compact";

        const hRow = document.createElement("div");
        hRow.className = "obstacle-item-compact-row";

        const infoCol = document.createElement("div");
        infoCol.className = "obstacle-item-compact-info";
        const parts = [
          (r.tollStation || "收费站") + (r.reportTime ? " · " + r.reportTime : ""),
          r.vehicleDesc || "",
          r.lane || ""
        ].filter(Boolean);
        infoCol.textContent = parts.join(" | ");

        const bGrp = document.createElement("div");
        bGrp.className = "obstacle-item-compact-ops";

        const cpBtn = document.createElement("button");
        cpBtn.type = "button";
        cpBtn.className = "btn btn-sm btn-primary shift-compact-op-btn";
        cpBtn.textContent = "复制话术";
        cpBtn.addEventListener("click", function () {
          App.Utils.copyText(buildRushGateScript(r)).then(function (ok) {
            App.UI.showToast(ok ? "已复制冲卡车话术" : "复制失败", ok ? "success" : "error");
          });
        });

        const edBtn = document.createElement("button");
        edBtn.type = "button";
        edBtn.className = "btn btn-sm btn-outline shift-compact-op-btn";
        edBtn.textContent = "编辑";
        edBtn.addEventListener("click", function () {
          openRushGateModal(current, r, idx);
        });

        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = "btn btn-sm btn-danger-outline shift-compact-op-btn";
        dlBtn.textContent = "删除";
        dlBtn.addEventListener("click", function () {
          current.rushGateLogs.splice(idx, 1);
          if (current.dailySummary.rushGateCount > 0) {
            current.dailySummary.rushGateCount -= 1;
          }
          persistDraft();
          App.renderCurrentTab();
        });

        bGrp.appendChild(cpBtn);
        bGrp.appendChild(edBtn);
        bGrp.appendChild(dlBtn);
        hRow.appendChild(infoCol);
        hRow.appendChild(bGrp);
        itemEl.appendChild(hRow);
        rushList.appendChild(itemEl);
      });
      rushSection.appendChild(rushList);
    }
    moreStatsDetails.appendChild(rushSection);
    counterCard.appendChild(moreStatsDetails);

    // 若备注中已存在旧的自动移交行，按最新施工撤场状态静默同步一次（移除已撤场项）
    const patrolModForNote = App.Modules && App.Modules["patrol-checks"];
    if (
      patrolModForNote &&
      typeof patrolModForNote.buildConstructionHandoverLines === "function" &&
      String(current.handoverNote || "")
        .split(/\r?\n/)
        .some(function (l) { return AUTO_HANDOVER_LINE_RE.test(l.trim()); })
    ) {
      const synced = mergeHandoverLinesIntoNote(
        current.handoverNote,
        patrolModForNote.buildConstructionHandoverLines(current.shiftKey)
      );
      if (synced !== current.handoverNote) {
        current.handoverNote = synced;
        persistDraft();
      }
    }

    const handoverGroup = document.createElement("div");
    handoverGroup.className = "form-group";

    const handoverHead = document.createElement("div");
    handoverHead.className = "form-label-row shift-handover-head";

    const handoverLabel = document.createElement("label");
    handoverLabel.className = "form-label";
    handoverLabel.htmlFor = "shift-handover-note";
    handoverLabel.textContent = "交接班备注";

    const handoverInput = document.createElement("textarea");
    handoverInput.id = "shift-handover-note";
    handoverInput.className = "form-control";
    handoverInput.placeholder = "记录需下一班重点跟进的隐患、未闭环施工或特殊情况...";
    handoverInput.value = current.handoverNote || "";
    let handoverSaveTimer = null;
    let handoverComposing = false;
    function flushHandoverNoteSilent() {
      if (handoverSaveTimer) {
        global.clearTimeout(handoverSaveTimer);
        handoverSaveTimer = null;
      }
      if (current.handoverNote !== handoverInput.value) {
        current.handoverNote = handoverInput.value;
      }
      persistDraft({ silent: true });
    }
    function scheduleHandoverNoteSave() {
      if (handoverComposing) return;
      current.handoverNote = handoverInput.value;
      if (handoverSaveTimer) global.clearTimeout(handoverSaveTimer);
      handoverSaveTimer = global.setTimeout(function () {
        handoverSaveTimer = null;
        persistDraft({ silent: true });
      }, 800);
    }
    activeHandoverFlush = function () {
      if (handoverSaveTimer) flushHandoverNoteSilent();
    };
    handoverInput.addEventListener("compositionstart", function () {
      handoverComposing = true;
    });
    handoverInput.addEventListener("compositionend", function () {
      handoverComposing = false;
      scheduleHandoverNoteSave();
    });
    handoverInput.addEventListener("input", scheduleHandoverNoteSave);
    handoverInput.addEventListener("focusout", flushHandoverNoteSilent);
    if (!handoverLifecycleBound) {
      handoverLifecycleBound = true;
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "hidden" && typeof activeHandoverFlush === "function") {
            activeHandoverFlush();
          }
        });
      }
      if (typeof global.addEventListener === "function") {
        global.addEventListener("pagehide", function () {
          if (typeof activeHandoverFlush === "function") {
            activeHandoverFlush();
          }
        });
      }
    }

    handoverHead.appendChild(handoverLabel);
    const fillHandoverBtn = document.createElement("button");
    fillHandoverBtn.type = "button";
    fillHandoverBtn.className = "btn btn-sm btn-ghost-subtle";
    fillHandoverBtn.textContent = "填入移交汇总";
    fillHandoverBtn.addEventListener("click", function () {
      if (!App.Handover || typeof App.Handover.listShiftHandovers !== "function") return;
      const hItems = App.Handover.listShiftHandovers(current.date || "", current.shiftKey || "");
      if (hItems.length === 0) {
        App.UI.showToast("本班暂无移交事项", "info");
        return;
      }
      const res = App.Handover.appendHandoverSummaryToNote(handoverInput, hItems);
      current.handoverNote = handoverInput.value;
      persistDraft({ silent: true });
      App.UI.showToast(
        res.added > 0
          ? ("已追加 " + res.added + " 条移交事项" + (res.skipped > 0 ? ("（跳过重复 " + res.skipped + " 条）") : ""))
          : "移交事项已全部在备注中，未重复追加",
        res.added > 0 ? "success" : "info"
      );
    });
    handoverHead.appendChild(fillHandoverBtn);
    if (App.Handover && typeof App.Handover.renderHandoverCard === "function") {
      const handoverCardHost = document.createElement("div");
      handoverCardHost.style.marginBottom = "10px";
      App.Handover.renderHandoverCard(handoverCardHost, {
        shiftDate: current.date || "",
        shiftId: current.shiftKey || "",
        crewName: current.crewName || ""
      });
      counterCard.appendChild(handoverCardHost);
    }
    handoverGroup.appendChild(handoverHead);
    handoverGroup.appendChild(handoverInput);
    handoverGroup.style.marginBottom = "8px";
    counterCard.appendChild(handoverGroup);

    function validateBeforeAction() {
      const summary = calculateMileageSummary(current);
      if (summary.hasNegative) {
        App.UI.showToast("存在车辆交班公里数小于接班公里数，请先修正", "warning");
        return false;
      }
      return true;
    }

    /**
     * 检查巡查班公里数是否超出当前班次常规区间；若异常则弹窗请用户二次核对后再继续。
     * @returns {Promise<boolean>} true 表示正常或用户确认继续，false 表示返回修改
     */
    function confirmPatrolMileageIfAbnormal() {
      const summary = calculateMileageSummary(current);
      const warnings = [];
      summary.entries.forEach(function (entry) {
        if (!entry.hasRange || entry.isNegative) {
          return;
        }
        const check = checkPatrolMileageAnomaly(current.shiftKey, entry.distance, true);
        if (check.isAbnormal) {
          const vLabel = entry.vehicle && entry.vehicle.name ? "「" + entry.vehicle.name + "」" : "巡查班车辆";
          warnings.push(vLabel + check.reason);
        }
      });
      if (warnings.length === 0) {
        return Promise.resolve(true);
      }
      return App.UI.confirmDialog(
        "巡查里程异常提醒",
        warnings.join("；") + "。请核对接班/交班公里数是否填错，确定要继续吗？",
        {
          confirmText: "确认无误，继续",
          cancelText: "返回核对",
          danger: true
        }
      );
    }

    // 交班底部按钮三合一：仅保留 1 个主按钮「归档本班并复制交班报告」
    const actionRow = document.createElement("div");
    actionRow.className = "section-stack";
    actionRow.style.marginTop = "10px";

    // 执勤态下始终在底部主按钮上方保留「交班公里数」输入框（避免填了一位、填错或小于接班值后输入框消失）
    let pVehBottom = current.vehicles && current.vehicles[0] ? current.vehicles[0] : null;
    let quickEndInput = null;
    if (isShiftLocked) {
      if (!pVehBottom) {
        current.vehicles = [createVehicleEntry("", "patrol")];
        pVehBottom = current.vehicles[0];
      }
      const quickEndRow = document.createElement("div");
      quickEndRow.className = "shift-crew-row";
      quickEndRow.style.marginTop = "0";

      const quickEndLbl = document.createElement("span");
      quickEndLbl.className = "shift-crew-label";
      quickEndLbl.style.cssText = "min-width:0;line-height:1.35;";
      const vehTag = String(pVehBottom.name || "").trim();
      function updateQuickEndLabel() {
        const sRaw = String(pVehBottom.startKm || "").trim();
        const eRaw = String(pVehBottom.endKm || "").trim();
        const sNum = sRaw !== "" ? Number(sRaw) : NaN;
        const eNum = eRaw !== "" ? Number(eRaw) : NaN;
        quickEndLbl.textContent = "";
        if (eRaw === "") {
          quickEndLbl.style.color = "";
          quickEndLbl.textContent = "未填交班公里数" + (vehTag ? "（" + vehTag + (sRaw ? " · 接班" + sRaw : "") + "）" : "");
          return;
        }
        if (!Number.isFinite(eNum) || (Number.isFinite(sNum) && eNum < sNum)) {
          quickEndLbl.style.color = "var(--danger, #EF4444)";
          quickEndLbl.textContent = Number.isFinite(sNum) ? ("交班公里数小于接班（" + sRaw + "）") : "交班公里数格式异常";
          return;
        }
        quickEndLbl.style.color = "";
        if (Number.isFinite(sNum)) {
          const patrolKm = Math.round((eNum - sNum) * 10) / 10;
          const kmTxt = Number.isInteger(patrolKm) ? String(patrolKm) : String(patrolKm);
          const strong = document.createElement("strong");
          strong.style.color = "#0EA5E9";
          strong.textContent = "巡查 " + kmTxt + " km";
          const meta = document.createElement("span");
          meta.className = "text-muted";
          meta.style.cssText = "font-size:12px;margin-left:4px;";
          meta.textContent = "（" + (vehTag ? vehTag + " · " : "") + "接班" + sRaw + " → 交班" + eRaw + "）";
          quickEndLbl.appendChild(strong);
          quickEndLbl.appendChild(meta);
          if (patrolKm > 500) {
            const warn = document.createElement("div");
            warn.style.cssText = "font-size:11px;color:#F59E0B;margin-top:2px;";
            warn.textContent = "单班里程偏大，请核对是否多输位数";
            quickEndLbl.appendChild(warn);
          }
        } else {
          quickEndLbl.textContent = "交班 " + eRaw + " km" + (vehTag ? "（" + vehTag + "）" : "");
        }
      }
      updateQuickEndLabel();

      quickEndInput = document.createElement("input");
      quickEndInput.type = "number";
      quickEndInput.inputMode = "decimal";
      quickEndInput.min = "0";
      quickEndInput.step = "0.1";
      quickEndInput.className = "form-control shift-crew-select";
      quickEndInput.style.cssText = "max-width:156px;height:40px;min-height:40px;font-size:16px;font-variant-numeric:tabular-nums;";
      quickEndInput.placeholder = "填交班 km";
      quickEndInput.value = pVehBottom.endKm || "";
      quickEndInput.addEventListener("input", function () {
        pVehBottom.endKm = quickEndInput.value;
        quickEndInput.style.borderColor = "";
        quickEndInput.style.boxShadow = "";
        hardErrBanner.style.display = "none";
        updateQuickEndLabel();
        persistDraft();
      });

      quickEndRow.appendChild(quickEndLbl);
      quickEndRow.appendChild(quickEndInput);
      actionRow.appendChild(quickEndRow);
    }

    const closedTodayRepairs = ((data && Array.isArray(data.issues) && data.issues) || []).filter(function (it) {
      if (!it || (it.status !== "已闭环" && it.status !== "已销号")) return false;
      if (!it.countAsDefectReport && !it.repairNo) return false;
      const closedTs = Number(it.closedAt) || 0;
      if (!closedTs) return false;
      return App.Utils.formatDateOnly(new Date(closedTs)) === current.date;
    });
    if (closedTodayRepairs.length > 0) {
      const repRemindBanner = document.createElement("div");
      repRemindBanner.className = "alert-banner is-warning";
      repRemindBanner.style.cssText = "margin:0;padding:8px 12px;font-size:13px;font-weight:600;";
      repRemindBanner.textContent =
        "提醒：今日已闭环 " + closedTodayRepairs.length + " 条报修，请记得前往在线表格填写相关资料";
      actionRow.appendChild(repRemindBanner);
    }

    // 值班手机定期备份提醒条（距上次备份 ≥ 3 天或新增 ≥ 10 班）
    const activeLastBak = App.Storage && App.Storage.loadLastBackupAt ? App.Storage.loadLastBackupAt() : 0;
    const activeHistList = Array.isArray(data && data.shiftHistory) ? data.shiftHistory : [];
    const activeNewSinceBak = activeLastBak
      ? activeHistList.filter(function (h) { return h && (Number(h.createdAt) || 0) > activeLastBak; }).length
      : activeHistList.length;
    const activeDaysSinceBak = activeLastBak ? Math.floor((Date.now() - activeLastBak) / 86400000) : 999;
    if (isDutyPhoneLocked() && activeHistList.length > 0 && (activeDaysSinceBak >= 3 || activeNewSinceBak >= 10)) {
      const bakBtn = document.createElement("button");
      bakBtn.type = "button";
      bakBtn.className = "btn btn-sm btn-outline btn-block duty-bak-btn";
      bakBtn.textContent = activeLastBak
        ? ("⚠ 距上次备份已 " + activeDaysSinceBak + " 天（新增 " + activeNewSinceBak + " 班）· 点此立即备份")
        : ("⚠ 尚未备份值班数据（已有 " + activeHistList.length + " 班）· 点此立即备份");
      bakBtn.addEventListener("click", function () {
        if (typeof App.openDataBackupModal === "function") App.openDataBackupModal();
      });
      actionRow.appendChild(bakBtn);
    }

    // 交班硬拦截错误提示条（未填交班公里数或小于接班公里数时红字醒目提示）
    const hardErrBanner = document.createElement("div");
    hardErrBanner.className = "duty-hard-err";
    actionRow.appendChild(hardErrBanner);

    const SKIP_REASONS = [
      "处警/应急未及检查",
      "恶劣天气暂缓",
      "交接下一班处理",
      "其他（备注）"
    ];

    function collectPreArchiveSoftWarnings(curMileSum) {
      const warnings = [];
      // 服务区默认按正常检查处理，不再作为交班归档软拦截项（发现问题时直接点击服务区胶囊录入即可）

      // 1. 在施/待查占道施工点本班未更新状态
      const pcM = App.Modules && App.Modules["patrol-checks"];
      const allSites = pcM && typeof pcM.getConstructionSites === "function"
        ? pcM.getConstructionSites()
        : (Array.isArray(data && data.constructionSites) ? data.constructionSites : []);
      const uncheckedSites = allSites.filter(function (s) {
        if (!s || s.status === "已结束" || s.entryStatus === "不进场") return false;
        // 与「施工检查 · 在施/待查」严格保持同一口径：排除不占道/移动作业
        if (pcM && typeof pcM.isNonLaneWork === "function" ? pcM.isNonLaneWork(s) : (s.isNonLane || s.category === "不占道备查")) return false;
        // 仅统计本中队辖区桩号范围内的占道施工
        if (pcM && typeof pcM.isStakeInJurisdiction === "function" && s.stake && !pcM.isStakeInJurisdiction(s.stake)) return false;
        // 仅核查「已进场」的施工点（未进场/计划中尚无核查按钮，不误报为未核查）
        const entrySt = pcM && typeof pcM.getEntryStatus === "function" ? pcM.getEntryStatus(s) : (s.entryStatus || "未进场");
        if (entrySt !== "已进场") return false;
        if (s.lastCheckShiftDate === current.date && s.lastCheckShiftKey === current.shiftKey) return false;
        if (s.manualEnteredAt && String(s.manualEnteredAt).indexOf(current.date) === 0) return false;
        return true;
      });
      if (uncheckedSites.length > 0) {
        const sLabels = uncheckedSites.slice(0, 5).map(function (s) {
          return (s.stake ? s.stake + " " : "") + (s.title || "施工点");
        });
        const moreTxt = uncheckedSites.length > 5 ? " 等" + uncheckedSites.length + "处" : "";
        warnings.push({
          title: "本班未核查施工点（" + uncheckedSites.length + " 处）",
          detail: sLabels.join("、") + moreTxt,
          reportLine: "未核查施工点：" + sLabels.join("、") + moreTxt
        });
      }

      // 3. 本班新增事件缺少桩号、方向或责任部门
      const curIssues = (Array.isArray(data && data.issues) ? data.issues : []).filter(function (it) {
        if (!it || !it.createdAt) return false;
        return App.Utils.formatDateOnly(new Date(Number(it.createdAt))) === current.date;
      });
      const incompleteIssues = [];
      curIssues.forEach(function (it) {
        const missing = [];
        const stakeTxt = String(it.stake || "").trim();
        if (!stakeTxt) missing.push("桩号");
        const hasDir = /广州|广西|双向|北行|南行|上行|下行/.test(stakeTxt + " " + String(it.description || "")) ||
          Boolean(it.quickReportDraft && it.quickReportDraft.direction);
        if (!hasDir) missing.push("方向");
        const hasDept = Boolean(String(it.responsibleDept || it.dept || it.owner || it.source || "").trim());
        if (!hasDept) missing.push("责任部门");
        if (missing.length > 0) {
          incompleteIssues.push((String(it.description || "事件").slice(0, 14)) + "（缺" + missing.join("/") + "）");
        }
      });
      if (incompleteIssues.length > 0) {
        warnings.push({
          title: "本班新增事件字段不完整（" + incompleteIssues.length + " 条）",
          detail: incompleteIssues.slice(0, 3).join("、") + (incompleteIssues.length > 3 ? " 等" : ""),
          reportLine: "事件信息待补全：" + incompleteIssues.length + " 条"
        });
      }

      // 4. 本班巡查里程超出常规提醒区间（早班 <100km 或 >500km 等）
      const patrolKm = Number(curMileSum.patrol || curMileSum.total || 0);
      if (patrolKm > 0 && typeof checkPatrolMileageAnomaly === "function") {
        const anom = checkPatrolMileageAnomaly(current.shiftKey, patrolKm, true);
        if (anom && anom.isAbnormal) {
          warnings.push({
            title: "本班巡查里程异常提醒（" + formatKm(patrolKm) + " km）",
            detail: anom.reason || "超出常规班次合理区间，请核对仪表盘读数",
            reportLine: "异常里程：" + formatKm(patrolKm) + " km（" + (anom.reason || "超出常规区间") + "）"
          });
        }
      }
      return warnings;
    }

    function openPreArchiveChecklistModal(warnings) {
      return new Promise(function (resolve) {
        let settled = false;
        let selectedReason = "";
        const body = document.createElement("div");
        body.className = "section-stack";

        const intro = document.createElement("div");
        intro.className = "text-muted";
        intro.style.fontSize = "13px";
        intro.textContent = "检测到以下待补填/异常项，建议返回补填；如确需直接交班，请选择原因后继续归档（将自动标注在交接班报告末尾）：";
        body.appendChild(intro);

        warnings.forEach(function (chk) {
          const row = document.createElement("div");
          row.style.cssText =
            "display:flex;align-items:flex-start;gap:8px;padding:9px 11px;border-radius:10px;" +
            "border:1px solid rgba(245,158,11,0.5);background:rgba(245,158,11,0.10);font-size:13px;";
          const icon = document.createElement("span");
          icon.style.cssText = "font-weight:800;flex-shrink:0;color:#D97706;";
          icon.textContent = "!";
          const txtWrap = document.createElement("div");
          const t = document.createElement("strong");
          t.textContent = chk.title;
          const d = document.createElement("div");
          d.className = "text-muted";
          d.style.fontSize = "12px";
          d.textContent = chk.detail;
          txtWrap.appendChild(t);
          txtWrap.appendChild(d);
          row.appendChild(icon);
          row.appendChild(txtWrap);
          body.appendChild(row);
        });

        // 单选原因区
        const reasonWrap = document.createElement("div");
        reasonWrap.className = "section-stack";
        reasonWrap.style.marginTop = "4px";
        const rTitle = document.createElement("div");
        rTitle.style.cssText = "font-size:13px;font-weight:700;";
        rTitle.textContent = "跳过原因（选填并继续归档时必选）";
        reasonWrap.appendChild(rTitle);

        const noteIn = document.createElement("input");
        noteIn.type = "text";
        noteIn.className = "form-control";
        noteIn.placeholder = "请简述其他原因（选填）";
        noteIn.style.display = "none";

        SKIP_REASONS.forEach(function (reasonText) {
          const lbl = document.createElement("label");
          lbl.style.cssText = "display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;border:1px solid var(--border);font-size:13px;cursor:pointer;";
          const radio = document.createElement("input");
          radio.type = "radio";
          radio.name = "pre-archive-skip-reason";
          radio.value = reasonText;
          radio.addEventListener("change", function () {
            selectedReason = reasonText;
            noteIn.style.display = reasonText === "其他（备注）" ? "" : "none";
            if (reasonText === "其他（备注）") noteIn.focus();
          });
          const sp = document.createElement("span");
          sp.textContent = reasonText;
          lbl.appendChild(radio);
          lbl.appendChild(sp);
          reasonWrap.appendChild(lbl);
        });
        reasonWrap.appendChild(noteIn);
        body.appendChild(reasonWrap);

        const footer = document.createElement("div");
        footer.className = "modal-footer-actions";
        const skipBtn = document.createElement("button");
        skipBtn.type = "button";
        skipBtn.className = "btn btn-outline";
        skipBtn.textContent = "选填原因并继续归档";
        const backBtn = document.createElement("button");
        backBtn.type = "button";
        backBtn.className = "btn btn-primary";
        backBtn.textContent = "返回补填";
        footer.appendChild(skipBtn);
        footer.appendChild(backBtn);

        const close = App.UI.openModal({
          title: "归档前自检确认",
          bodyEl: body,
          footerEl: footer,
          closeOnBackdrop: false,
          onClose: function () {
            if (!settled) { settled = true; resolve({ proceed: false }); }
          }
        });
        backBtn.addEventListener("click", function () {
          if (!settled) { settled = true; close(); resolve({ proceed: false }); }
        });
        skipBtn.addEventListener("click", function () {
          if (!selectedReason) {
            App.UI.showToast("请先单选一项原因后再继续归档", "warning");
            return;
          }
          if (!settled) {
            settled = true;
            close();
            resolve({
              proceed: true,
              reason: selectedReason,
              note: selectedReason === "其他（备注）" ? noteIn.value.trim() : "",
              warnings: warnings
            });
          }
        });
      });
    }

    const archiveCopyBtn = document.createElement("button");
    archiveCopyBtn.type = "button";
    archiveCopyBtn.className = "btn btn-primary btn-block";
    archiveCopyBtn.textContent = "归档本班并复制交班报告";
    archiveCopyBtn.addEventListener("click", function () {
      hardErrBanner.style.display = "none";
      hardErrBanner.textContent = "";
      if (!validateBeforeAction()) {
        return;
      }
      // 交班硬拦截（不修复不给归档）：主巡查车交班公里数必填且 ≥ 接班公里数
      const mainPatrolVeh = current.vehicles && current.vehicles[0] ? current.vehicles[0] : null;
      const startStr = mainPatrolVeh ? String(mainPatrolVeh.startKm || "").trim() : "";
      const endStr = mainPatrolVeh ? String(mainPatrolVeh.endKm || "").trim() : "";
      const startNum = Number(startStr);
      const endNum = Number(endStr);
      if (!endStr || !Number.isFinite(endNum) || endNum <= 0) {
        hardErrBanner.textContent = "✕ 无法归档：请先在上方填写主巡查车「交班公里数」（必须为有效正数）";
        hardErrBanner.style.display = "";
        if (quickEndInput) {
          quickEndInput.style.borderColor = "#EF4444";
          quickEndInput.style.boxShadow = "0 0 0 2px rgba(239,68,68,0.22)";
          quickEndInput.focus();
        }
        App.UI.showToast("请先填写交班公里数再归档", "error");
        return;
      }
      if (startStr && Number.isFinite(startNum) && endNum < startNum) {
        hardErrBanner.textContent = "✕ 无法归档：交班公里数（" + endNum + " km）小于接班公里数（" + startNum + " km），请核对修正！";
        hardErrBanner.style.display = "";
        if (quickEndInput) {
          quickEndInput.style.borderColor = "#EF4444";
          quickEndInput.style.boxShadow = "0 0 0 2px rgba(239,68,68,0.22)";
          quickEndInput.focus();
        }
        App.UI.showToast("交班公里数小于接班公里数，请核对修正", "error");
        return;
      }

      const curMileSum = calculateMileageSummary(current);
      const softWarnings = collectPreArchiveSoftWarnings(curMileSum);
      const gatePromise = softWarnings.length > 0
        ? openPreArchiveChecklistModal(softWarnings)
        : Promise.resolve({ proceed: true, reason: "", note: "", warnings: [] });

      gatePromise
        .then(async function (gateRes) {
          if (!gateRes || !gateRes.proceed) {
            return;
          }
          try {
            const patrolShift = getPatrolShiftContext(current);
            const segmentDecision = App.PatrolRouteUI?.confirmShiftSegmentTasks?.(patrolShift, function () {
              App.renderCurrentTab?.();
            });
            if (segmentDecision && !await segmentDecision) return;
            // 1. 组装清爽交接班报告（不再附带未闭环事件清单与在施施工点清单）
            let reportText = buildHandoverReport(current);
            if (gateRes.warnings && gateRes.warnings.length > 0 && gateRes.reason) {
              const crewLabelForNote = String(current.crewName || loadLastCrewName() || "未标注班组").trim();
              const excLines = ["【待核查/异常备注】"];
              gateRes.warnings.forEach(function (w) {
                excLines.push("· " + (w.reportLine || w.title));
              });
              excLines.push("原因：" + gateRes.reason + (gateRes.note ? "（" + gateRes.note + "）" : ""));
              excLines.push("班组：" + crewLabelForNote);
              reportText += "\n\n" + excLines.join("\n");
            }

            // 2. 收集当班 23 项统计快照并写入 shiftHistory（同日同班次同班组去重防重复归档）
            const cleanedAll = normalizeVehicles(current).filter(function (v) {
              return v.teamType === "mobile" || v.name || v.startKm || v.endKm || v.directKm;
            });
            const mileageSummary = calculateMileageSummary({ vehicles: cleanedAll });
            const ds = normalizeDailySummary(current);
            const dateStr = current.date || App.Utils.formatDateOnly(new Date());
            const compTotals = getLinkedCompensationTotals(dateStr, current.shiftKey, ds);
            applyCompensationLinkToSummary(ds, compTotals);
            const stats23 = buildShiftHistoryStats23(current, ds, compTotals, mileageSummary.total);
            const crewLabel = String(current.crewName || loadLastCrewName() || "A班").trim();
            const shiftMeta = SHIFT_MAP[current.shiftKey] || SHIFTS[0];
            const pcModForHist = App.Modules && App.Modules["patrol-checks"];
            const routeSum =
              pcModForHist && typeof pcModForHist.getActiveRouteSummary === "function"
                ? pcModForHist.getActiveRouteSummary()
                : null;
            const now = Date.now();
            const histRec = {
              id: current.editingId || App.Utils.generateId("hist"),
              shiftId: current.shiftId || "",
              date: dateStr,
              shiftKey: current.shiftKey,
              shiftName: shiftMeta.name,
              crewName: crewLabel,
              routeName: routeSum ? routeSum.name : "",
              vehicles: cleanedAll,
              totalDistance: mileageSummary.total,
              mobilePeople: sanitizeCount(current.mobilePeople, false),
              mobileTrips: sanitizeCount(current.mobileTrips, false),
              patrolHeadcount: Number.isFinite(Number(current.patrolHeadcount)) && Number(current.patrolHeadcount) > 0 ? Math.round(Number(current.patrolHeadcount)) : 2,
              hasJointPolice: current.hasJointPolice,
              jointPolicePatrolCount: getJointPoliceSummary(current).total,
              congestionLogs: Array.isArray(current.congestionLogs) ? current.congestionLogs.slice() : [],
              dailySummary: ds,
              serviceAreaChecks: getAutoServiceAreaChecks(dateStr, current.shiftKey),
              statRuleSummary: (App.ConstructionStatRules && typeof App.ConstructionStatRules.formatRuleSummary === "function")
                ? App.ConstructionStatRules.formatRuleSummary(App.ConstructionStatRules.getActiveRule(), (App.Storage && App.Storage.loadSquadSettings ? App.Storage.loadSquadSettings().squadName : ""))
                : "",
              stats23: stats23,
              obstacleHits: normalizeObstacleHits(current.obstacleHits),
              rushGateLogs: normalizeRushGateLogs(current.rushGateLogs),
              handoverNote: String(current.handoverNote || "").trim(),
              handoverFromCrew: String(current.handoverFromCrew || "").trim(),
              detailSnapshot: buildShiftArchiveDetailSnapshot(dateStr, current.shiftKey, current),
              acceptedAt: String(current.acceptedAt || "").trim(),
              archivedAt: new Date(now).toISOString(),
              createdAt: now,
              updatedAt: now
            };

            if (App.PatrolRouteUI && typeof App.PatrolRouteUI.archiveActiveRunsForShift === "function") {
              if (App.PatrolRouteUI.archiveActiveRunsForShift(patrolShift.shiftId, patrolShift) === null) return;
            }
            if (!Array.isArray(data.shiftHistory)) {
              data.shiftHistory = [];
            }
            const dupIdx = data.shiftHistory.findIndex(function (x) {
              return x && (
                x.id === histRec.id ||
                (x.date === dateStr && x.shiftKey === current.shiftKey && x.crewName === crewLabel &&
                  Number(x.totalDistance || 0) === Number(histRec.totalDistance || 0) &&
                  String(x.handoverNote || "") === histRec.handoverNote)
              );
            });
            if (dupIdx !== -1) {
              histRec.id = data.shiftHistory[dupIdx].id;
              histRec.createdAt = data.shiftHistory[dupIdx].createdAt || now;
              data.shiftHistory[dupIdx] = histRec;
            } else {
              data.shiftHistory.unshift(histRec);
            }

            // 3. 立即清理当班草稿并记录归档时间戳（防止云同步拉回旧草稿导致页面回弹），再复制交班报告
            const nextShiftKey = getNextShiftKey(current.shiftKey);
            cancelDraftToast();
            try {
              global.localStorage.setItem("luzheng_shift_draft_cleared_at_v1", String(now));
            } catch (_) {}
            if (App.Storage && App.Storage.clearShiftDraft) {
              App.Storage.clearShiftDraft();
            }
            draft = createDraft(nextShiftKey);
            // 值班手机模式下归档后清空预选班组，强制接班班组亲手点选防混班
            draft.crewName = isDutyPhoneLocked() ? "" : crewLabel;
            draft.shiftLocked = false;
            dutySetupFromActive = false;
            lockedRouteExpanded = false;
            // 归档完成后立即切回「待接班」蓝色空白页
            saveDutyStatus("idle");
            App.commitData();

            App.Utils.copyText(reportText).then(function (ok) {
              App.UI.showToast(
                ok ? "已归档本班并进入待接班页，交接班报告已复制" : "已归档本班并进入待接班页，复制失败请在历史台账重试",
                ok ? "success" : "warning"
              );
            });
          } catch (err) {
            console.error("[luzheng] 归档并复制交接班报告失败:", err);
            App.UI.showToast("操作失败：" + ((err && err.message) || "未知错误"), "error");
          }
        })
        .catch(function (err) {
          console.error("[luzheng] 交接班前置校验失败:", err);
          App.UI.showToast("操作失败：" + ((err && err.message) || "未知错误"), "error");
        });
    });

    actionRow.appendChild(archiveCopyBtn);
    counterCard.appendChild(actionRow);
    wrap.appendChild(counterCard);

    // ==================== 4.8 统一合并的「历史班次台账与汇总」（兼容展示 shiftHistory 与历史 shiftLogs） ====================
    const ledgerCard = document.createElement("section");
    ledgerCard.className = "card";

    const ledgerHead = document.createElement("div");
    ledgerHead.className = "card-header";
    ledgerHead.style.marginBottom = "0";
    ledgerHead.style.gap = "8px";

    const ledgerTitle = document.createElement("h2");
    ledgerTitle.className = "card-title";
    ledgerTitle.textContent = "历史班次台账与汇总（" + countMergedShiftHistory(data) + "）";

    const ledgerOps = document.createElement("div");
    ledgerOps.className = "badge-row";

    const rangeSummaryBtn = document.createElement("button");
    rangeSummaryBtn.type = "button";
    rangeSummaryBtn.className = "btn btn-sm btn-primary";
    rangeSummaryBtn.textContent = "月度 / 区间汇总";
    rangeSummaryBtn.addEventListener("click", function () {
      openRangeSummaryModal();
    });

    const ledgerToggleBtn = document.createElement("button");
    ledgerToggleBtn.type = "button";
    ledgerToggleBtn.className = "btn btn-sm btn-outline";
    ledgerToggleBtn.textContent = historyLedgerExpanded ? "收起 ▲" : "展开 ▼";

    ledgerOps.appendChild(rangeSummaryBtn);
    ledgerOps.appendChild(ledgerToggleBtn);
    ledgerHead.appendChild(ledgerTitle);
    ledgerHead.appendChild(ledgerOps);
    ledgerCard.appendChild(ledgerHead);

    let ledgerBody = null;
    function updateLedger() {
      ledgerToggleBtn.textContent = historyLedgerExpanded ? "收起 ▲" : "展开 ▼";
      ledgerToggleBtn.setAttribute("aria-expanded", String(historyLedgerExpanded));
      if (ledgerBody) ledgerBody.remove();
      ledgerBody = null;
      if (historyLedgerExpanded) {
        ledgerBody = buildHistoryLedgerDetails(data, current, updateLedger);
        ledgerCard.appendChild(ledgerBody);
      }
    }
    ledgerToggleBtn.addEventListener("click", function () {
      historyLedgerExpanded = !historyLedgerExpanded;
      updateLedger();
    });
    updateLedger();
    wrap.appendChild(ledgerCard);
    container.appendChild(dualRoot);
  }

  function buildHistoryLedgerDetails(data, current, refreshLedger) {
    const allHistory = getMergedShiftHistory(data);
    const ledgerBody = document.createElement("div");
    ledgerBody.className = "section-stack";
    ledgerBody.style.marginTop = "10px";
    // 计算日期范围
    const nowDt = new Date();
    const monthPrefix = nowDt.getFullYear() + "-" + String(nowDt.getMonth() + 1).padStart(2, "0");
    const lastMonthDt = new Date(nowDt.getFullYear(), nowDt.getMonth() - 1, 1);
    const lastMonthPrefix = lastMonthDt.getFullYear() + "-" + String(lastMonthDt.getMonth() + 1).padStart(2, "0");

    const filterRow = document.createElement("div");
    filterRow.className = "form-row-2";

    const rangeSel = document.createElement("select");
    rangeSel.className = "form-control";
    [
      { v: "month", l: "本月" },
      { v: "lastMonth", l: "上月" },
      { v: "all", l: "全部日期" },
      { v: "custom", l: "自定义范围" }
    ].forEach(function (o) {
      const opt = document.createElement("option");
      opt.value = o.v;
      opt.textContent = o.l;
      rangeSel.appendChild(opt);
    });
    rangeSel.value = histRangePreset;
    rangeSel.addEventListener("change", function () {
      histRangePreset = rangeSel.value;
      refreshLedger();
    });

    const crewFilterSel = document.createElement("select");
    crewFilterSel.className = "form-control";
    const crewSet = new Set(getCrewPresets());
    allHistory.forEach(function (h) { if (h && h.crewName) crewSet.add(h.crewName); });
    const allCrewOpt = document.createElement("option");
    allCrewOpt.value = "ALL";
    allCrewOpt.textContent = "全部班组 / 记录人";
    crewFilterSel.appendChild(allCrewOpt);
    Array.from(crewSet).forEach(function (c) {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      crewFilterSel.appendChild(opt);
    });
    crewFilterSel.value = histCrewFilter;
    crewFilterSel.addEventListener("change", function () {
      histCrewFilter = crewFilterSel.value;
      refreshLedger();
    });

    filterRow.appendChild(rangeSel);
    filterRow.appendChild(crewFilterSel);
    ledgerBody.appendChild(filterRow);

    const filterRow2 = document.createElement("div");
    filterRow2.className = "form-row-2";
    const shiftFilterSel = document.createElement("select");
    shiftFilterSel.className = "form-control";
    [
      { v: "ALL", l: "全部班次" },
      { v: "morning", l: "早班" },
      { v: "middle", l: "中班" },
      { v: "night", l: "晚班" }
    ].forEach(function (o) {
      const opt = document.createElement("option");
      opt.value = o.v;
      opt.textContent = o.l;
      shiftFilterSel.appendChild(opt);
    });
    shiftFilterSel.value = histShiftFilter;
    shiftFilterSel.addEventListener("change", function () {
      histShiftFilter = shiftFilterSel.value;
      refreshLedger();
    });

    const exportLedgerCsvBtn = document.createElement("button");
    exportLedgerCsvBtn.type = "button";
    exportLedgerCsvBtn.className = "btn btn-secondary btn-block";
    exportLedgerCsvBtn.textContent = "导出 CSV";

    filterRow2.appendChild(shiftFilterSel);
    filterRow2.appendChild(exportLedgerCsvBtn);
    ledgerBody.appendChild(filterRow2);

    const hlLedgerBtn = document.createElement("button");
    hlLedgerBtn.type = "button";
    hlLedgerBtn.className = "btn btn-primary btn-block";
    hlLedgerBtn.textContent = "工作亮点分析（最近 6 班 / 月度复盘）";
    hlLedgerBtn.addEventListener("click", function () {
      if (App.Modules && App.Modules["work-highlights"] && App.Modules["work-highlights"].openHighlightsModal) {
        App.Modules["work-highlights"].openHighlightsModal({ crewName: current.crewName || loadLastCrewName() });
      }
    });
    ledgerBody.appendChild(hlLedgerBtn);

    if (histRangePreset === "custom") {
      const customDateRow = document.createElement("div");
      customDateRow.className = "form-row-2";
      const sIn = document.createElement("input");
      sIn.type = "date";
      sIn.className = "form-control";
      sIn.value = histCustomStart;
      sIn.addEventListener("change", function () { histCustomStart = sIn.value; refreshLedger(); });
      const eIn = document.createElement("input");
      eIn.type = "date";
      eIn.className = "form-control";
      eIn.value = histCustomEnd;
      eIn.addEventListener("change", function () { histCustomEnd = eIn.value; refreshLedger(); });
      customDateRow.appendChild(sIn);
      customDateRow.appendChild(eIn);
      ledgerBody.appendChild(customDateRow);
    }

    const filteredHistory = allHistory.filter(function (h) {
      if (!h) return false;
      const dStr = String(h.date || "");
      if (histRangePreset === "month" && dStr.indexOf(monthPrefix) !== 0) return false;
      if (histRangePreset === "lastMonth" && dStr.indexOf(lastMonthPrefix) !== 0) return false;
      if (histRangePreset === "custom") {
        if (histCustomStart && dStr < histCustomStart) return false;
        if (histCustomEnd && dStr > histCustomEnd) return false;
      }
      if (histCrewFilter !== "ALL" && String(h.crewName || "") !== histCrewFilter) return false;
      if (histShiftFilter !== "ALL" && String(h.shiftKey || "") !== histShiftFilter) return false;
      return true;
    }).sort(function (a, b) {
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    exportLedgerCsvBtn.addEventListener("click", function () {
      exportShiftHistoryCsv(filteredHistory);
    });

    // 汇总卡片
    let sumKm = 0;
    let sumObs = 0;
    let sumSites = 0;
    let sumAcc = 0;
    let sumCompAmt = 0;
    let sumCompCases = 0;
    let sumLegal = 0;
    let sumRush = 0;
    let sumSa = 0;
    filteredHistory.forEach(function (h) {
      const st = h.stats23 || {};
      sumKm += Number(st.巡查总里程km || h.totalDistance || 0);
      sumObs += Number(st.处理路面障碍物处 || 0);
      sumSites += Number(st.检查施工点个 || 0);
      sumAcc += Number(st.交通事故宗 || 0);
      sumCompAmt += Number(st.路产赔补偿元 || 0);
      sumCompCases += Number(st.路产赔补偿宗 || 0);
      sumLegal += Number(st.发出法律文书份 || 0);
      sumRush += Number(st.冲卡车处置次 || 0);
      sumSa += Number(st.检查服务区 || 0);
    });

    const sumGrid = document.createElement("div");
    sumGrid.className = "auto-stats-grid";
    const totalAllComps = Array.isArray(data.compensations) ? data.compensations : [];
    const totalCompClosed = totalAllComps.filter(function (c) { return c && c.claimStatus === "已赔付结案"; }).length;
    const totalCompRate = totalAllComps.length > 0 ? ((totalCompClosed / totalAllComps.length) * 100).toFixed(0) + "%" : "—";
    const totalPatrolPeople = filteredHistory.reduce(function (s, h) {
      const bp = getDefaultPatrolStats(h.shiftKey);
      return s + bp.people + sanitizeCount(h.mobilePeople, false);
    }, 0);
    const totalPatrolTrips = filteredHistory.reduce(function (s, h) {
      const bp = getDefaultPatrolStats(h.shiftKey);
      return s + bp.trips + sanitizeCount(h.mobileTrips, false);
    }, 0);
    [
      { l: "归档班次 / 人次 / 趟次", v: filteredHistory.length + " 班 / " + totalPatrolPeople + " 人次 / " + totalPatrolTrips + " 趟" },
      { l: "总巡查里程", v: formatKm(sumKm) + " km" },
      { l: "路产赔补偿 / 结案率", v: "¥" + App.Utils.formatMoney(sumCompAmt) + " / " + totalCompRate },
      { l: "施工/服务区", v: sumSites + " 个 / " + sumSa + " 次" },
      { l: "障碍物/冲卡", v: sumObs + " 处 / " + sumRush + " 次" },
      { l: "事故/法律文书", v: sumAcc + " 宗 / " + sumLegal + " 份" }
    ].forEach(function (m) {
      const pill = document.createElement("div");
      pill.className = "auto-stat-pill";
      pill.style.cursor = "default";
      const ml = document.createElement("span");
      ml.className = "auto-stat-label";
      ml.textContent = m.l;
      const mv = document.createElement("strong");
      mv.className = "auto-stat-value";
      mv.textContent = m.v;
      pill.appendChild(ml);
      pill.appendChild(mv);
      sumGrid.appendChild(pill);
    });
    ledgerBody.appendChild(sumGrid);

    if (filteredHistory.length === 0) {
      const emp = document.createElement("p");
      emp.className = "shift-compact-empty";
      emp.textContent = "当前筛选条件下暂无已归档班次记录。点击上方「归档本班并开启下一班」即可生成独立台账。";
      ledgerBody.appendChild(emp);
    } else {
      function appendHistoryRow(h) {
        const sMeta = SHIFT_MAP[h.shiftKey] || SHIFTS[0];
        const st = h.stats23 || {};
        const item = document.createElement("div");
        item.className = "obstacle-item is-compact";
        const row = document.createElement("div");
        row.className = "obstacle-item-compact-row";
        const info = document.createElement("div");
        info.className = "obstacle-item-compact-info";
        info.textContent =
          (h.date || "") + " · " + sMeta.name + " · " + (h.crewName || "未填") +
          " | " + formatKm(Number(st.巡查总里程km || h.totalDistance || 0)) + " km" +
          " | 障碍" + (st.处理路面障碍物处 || 0) + " 施工" + (st.检查施工点个 || 0) + " 事故" + (st.交通事故宗 || 0);
        const ops = document.createElement("div");
        ops.className = "obstacle-item-compact-ops";

        const copyHistBtn = document.createElement("button");
        copyHistBtn.type = "button";
        copyHistBtn.className = "btn btn-sm btn-primary shift-compact-op-btn";
        copyHistBtn.textContent = "复制清单";
        copyHistBtn.addEventListener("click", function () {
          App.Utils.copyText(formatHistoryChecklistText(h)).then(function (ok) {
            App.UI.showToast(ok ? "已复制该班归档填报清单" : "复制失败", ok ? "success" : "error");
          });
        });

        const delHistBtn = document.createElement("button");
        delHistBtn.type = "button";
        delHistBtn.className = "btn btn-sm btn-danger-outline shift-compact-op-btn";
        delHistBtn.textContent = "删除";
        delHistBtn.addEventListener("click", function () {
          const doDelete = function () {
            App.UI.confirmDialog("删除归档记录", "确认删除 " + (h.date || "") + " " + sMeta.name + "（" + (h.crewName || "") + "）的归档记录？", {
              confirmText: "确认删除",
              danger: true
            }).then(function (ok) {
              if (!ok) return;
              data.shiftHistory = (data.shiftHistory || []).filter(function (x) { return x && x.id !== h.id; });
              if (h._isLegacy) { data.shiftLogs = (data.shiftLogs || []).filter(function (x) { return x && x.id !== h.id; }); }
              if (h.id && App.Sync && typeof App.Sync.recordTombstone === "function") {
                App.Sync.recordTombstone(h.id);
              }
              App.commitData();
              App.UI.showToast("已删除该条归档记录", "info");
            });
          };
          const sqCfg = App.Storage && typeof App.Storage.loadSquadSettings === "function" ? App.Storage.loadSquadSettings() : {};
          const adminPwd = String((sqCfg && sqCfg.dutyPhonePassword) || "").trim();
          const ageMs = Date.now() - (Number(h.createdAt) || 0);
          if (isDutyPhoneLocked() && adminPwd && ageMs > 12 * 3600 * 1000) {
            const pBox = document.createElement("div");
            pBox.className = "section-stack";
            const pTip = document.createElement("div");
            pTip.style.fontSize = "13px";
            pTip.textContent = "该归档记录已超过 12 小时，值班手机模式下删除需验证管理密码：";
            const pIn = document.createElement("input");
            pIn.type = "password";
            pIn.className = "form-control";
            pIn.placeholder = "请输入管理密码";
            pBox.appendChild(pTip);
            pBox.appendChild(pIn);
            const pFoot = document.createElement("div");
            pFoot.className = "modal-footer-actions";
            const pcBtn = document.createElement("button");
            pcBtn.type = "button";
            pcBtn.className = "btn btn-outline";
            pcBtn.textContent = "取消";
            const pkBtn = document.createElement("button");
            pkBtn.type = "button";
            pkBtn.className = "btn btn-danger";
            pkBtn.textContent = "验证并删除";
            pFoot.appendChild(pcBtn);
            pFoot.appendChild(pkBtn);
            const closePwd = App.UI.openModal({
              title: "管理密码验证（防误删）",
              bodyEl: pBox,
              footerEl: pFoot,
              closeOnBackdrop: false
            });
            pcBtn.addEventListener("click", closePwd);
            pkBtn.addEventListener("click", function () {
              if (pIn.value.trim() !== adminPwd) {
                App.UI.showToast("管理密码不正确", "error");
                return;
              }
              closePwd();
              doDelete();
            });
            return;
          }
          doDelete();
        });

        ops.appendChild(copyHistBtn);
        ops.appendChild(delHistBtn);
        row.appendChild(info);
        row.appendChild(ops);
        item.appendChild(row);
        ledgerBody.appendChild(item);
      }
      let rowCount = 0;
      const moreRows = document.createElement("button");
      moreRows.type = "button";
      moreRows.className = "btn btn-sm btn-outline";
      moreRows.textContent = "加载更多";
      function appendNextPage() {
        moreRows.remove();
        const nextPage = filteredHistory.slice(rowCount, rowCount + 20);
        nextPage.forEach(appendHistoryRow);
        rowCount += nextPage.length;
        if (rowCount < filteredHistory.length) ledgerBody.appendChild(moreRows);
      }
      moreRows.addEventListener("click", appendNextPage);
      appendNextPage();
    }
    return ledgerBody;
  }

  // 区间/月度汇总与 CSV 导出已独立拆至 js/modules/shift-range-summary.js
  function _srs() { return (App.Modules && App.Modules["shift-range-summary"]) || {}; }
  function getMonthDateBounds() { return _srs().getMonthDateBounds ? _srs().getMonthDateBounds.apply(null, arguments) : null; }
  function aggregateShiftLogs() { return _srs().aggregateShiftLogs ? _srs().aggregateShiftLogs.apply(null, arguments) : null; }
  function buildRangeSummaryText() { return _srs().buildRangeSummaryText ? _srs().buildRangeSummaryText.apply(null, arguments) : ""; }
  function escapeCsvCell() { return _srs().escapeCsvCell ? _srs().escapeCsvCell.apply(null, arguments) : ""; }
  function buildRangeCsv() { return _srs().buildRangeCsv ? _srs().buildRangeCsv.apply(null, arguments) : ""; }
  function openRangeSummaryModal() { return _srs().openRangeSummaryModal ? _srs().openRangeSummaryModal.apply(null, arguments) : undefined; }


  App.Modules = App.Modules || {};
  App.Modules["shift-stats"] = {
    getActivePatrolShiftContext: function () {
      const current = ensureDraft();
      return current.shiftLocked ? getPatrolShiftContext(current) : null;
    },
    saveLastCrewName: saveLastCrewName,
    isDutyPhoneLocked: isDutyPhoneLocked,
    persistDraft: persistDraft,
    invalidateDraftCache: function () {
      draftLoadedFromStorage = false;
      draft = null;
    },
    render: render,
    getHandoverEvents: getHandoverEvents,
    getNonHandoverActiveEventsCount: getNonHandoverActiveEventsCount,
    getShiftNewOpenRepairs: getShiftNewOpenRepairs,
    formatIssueHandoverLineDedup: formatIssueHandoverLineDedup,
    buildHandoverReport: buildHandoverReport,
    aggregateShiftLogs: aggregateShiftLogs,
    buildRangeSummaryText: buildRangeSummaryText,
    buildRangeCsv: buildRangeCsv,
    openRangeSummaryModal: openRangeSummaryModal,
    formatObstacleSummary: formatObstacleSummary,
    formatTimeCN: formatTimeCN,
    buildObstacleScript: buildObstacleScript,
    normalizeRushGateLogs: normalizeRushGateLogs,
    buildRushGateScript: buildRushGateScript,
    openRushGateModal: openRushGateModal,
    computeLinkedConstructionCorrected: computeLinkedConstructionCorrected,
    computeLinkedClearanceCount: computeLinkedClearanceCount,
    normalizeVehicles: normalizeVehicles,
    normalizeMobileVehicles: normalizeMobileVehicles,
    calculateMileageSummary: calculateMileageSummary,
    checkPatrolMileageAnomaly: checkPatrolMileageAnomaly,
    findLastEndKmForVehicle: findLastEndKmForVehicle,
    openVehicleManagerModal: openVehicleManagerModal,
    openReportVehicleFaultModal: openReportVehicleFaultModal,
    getAllVehicleFaults: getAllVehicleFaults,
    getResolvedVehicleFaults: getResolvedVehicleFaults,
    markVehicleRepaired: markVehicleRepaired,
    restoreVehicleFault: restoreVehicleFault,
    deleteVehicleFaultPermanently: deleteVehicleFaultPermanently,
    formatRepairVehiclesReportLine: formatRepairVehiclesReportLine,
    createEmptyDailySummary: createEmptyDailySummary,
    normalizeDailySummary: normalizeDailySummary,
    getCurrentShiftContext: getCurrentShiftContext,
    getActiveDraft: function () { return draft; },
    getDailyReportDraft: function () { return ensureDraft(); },
    getLinkedCompensationTotals: getLinkedCompensationTotals,
    syncCompensationToShiftLogs: syncCompensationToShiftLogs,
    STAT_SCHEMA: STAT_SCHEMA,
    getAutoServiceAreaChecks: getAutoServiceAreaChecks,
    buildNewSystemChecklistText: buildNewSystemChecklistText,
    adjustFacilityDefects: adjustFacilityDefects,
    adjustConstructionStats: adjustConstructionStats,
    setConstructionCheckedCount: setConstructionCheckedCount,
    adjustStopWorkNotices: adjustStopWorkNotices,
    adjustLegalDocsManual: adjustLegalDocsManual,
    adjustServiceAreaNotices: adjustServiceAreaNotices,
    adjustBridgeStats: adjustBridgeStats,
    recordPatrolQuickAction: recordPatrolQuickAction,
    commitDutyQuickEntry: commitDutyQuickEntry,
    parseObstacleClearText: parseObstacleClearText,
    detectJointPoliceFromText: detectJointPoliceFromText,
    parseMobileTeamReport: parseMobileTeamReport,
    getWeekdayFixedReminder: getWeekdayFixedReminder,
    openWeekdayReminderModal: openWeekdayReminderModal,
    openEditCurrentShift: function () {
      const cur = ensureDraft();
      dutySetupFromActive = true;
      cur.shiftLocked = false;
      saveDutyStatus("setup");
      persistDraft();
      if (typeof App.renderCurrentTab === "function") App.renderCurrentTab();
    },
    getFabConfig: getFabConfig,
    getSortedLogs: getSortedLogs,
    sanitizeCount: sanitizeCount,
    getEffectiveAccidentStats: getEffectiveAccidentStats,
    getEffectiveLegalDocs: getEffectiveLegalDocs,
    loadDutyStatus: loadDutyStatus,
    saveDutyStatus: saveDutyStatus,
    openObstacleClearModal: openObstacleClearModal,
    openAddMobileEntryModal: openAddMobileEntryModal,
    openNewsIdeasView: openNewsIdeasView,
    closeNewsIdeasView: closeNewsIdeasView,
    openCompensationTab: function (prefill) {
      activeSubTab = "compensation";
      showNewsIdeas = false;
      if (prefill && App.Modules && App.Modules.compensation && typeof App.Modules.compensation.applyExternalPrefill === "function") {
        App.Modules.compensation.applyExternalPrefill(prefill);
      }
      if (typeof App.navigateTo === "function") {
        App.navigateTo("shift-stats");
        App.renderCurrentTab();
      } else if (typeof App.renderCurrentTab === "function") {
        App.renderCurrentTab();
      }
      if (global.scrollTo) global.scrollTo(0, 0);
    }
  };
})(window);
