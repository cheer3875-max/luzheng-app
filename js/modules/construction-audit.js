(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const RANGE_STORAGE_KEY = "luzheng_audit_jurisdiction_v1";
  const DEFAULT_JURISDICTION = { min: "K2658+639", max: "K2706+000" };

  // 三中队默认隧道桩号（用于施工涉及隧道识别兜底）
  const DEFAULT_TUNNEL_STAKES = [
    { name: "大崛岭2号隧道", stakeKm: 2662.326 },
    { name: "大崛岭1号隧道", stakeKm: 2663.5 },
    { name: "马头塘隧道", stakeKm: 2665.59 },
    { name: "下布隧道", stakeKm: 2668.65 }
  ];

  // 根目录「施工布设图」文件夹中的 18 张标准规范图（名称严格参照每张图片下方印制标题）
  const LAYOUT_GALLERY_IMAGES = [
    { file: "微信图片_20261225095544_58_286.jpg", title: "移动式作业布设图" },
    { file: "微信图片_20261225095544_59_286.jpg", title: "封闭隧道超车道作业区布设图" },
    { file: "微信图片_20261225095544_60_286.jpg", title: "限速120km/h封闭立交出口减速车道作业区布设图" },
    { file: "微信图片_20261225095544_61_286.jpg", title: "限速120km/h封闭慢车道作业区布设图（四车道）" },
    { file: "微信图片_20261225095544_62_286.jpg", title: "限速100km/h封闭超车道作业区布设图" },
    { file: "微信图片_20261225095544_63_286.jpg", title: "限速120km/h封闭路肩短期作业区布设图" },
    { file: "微信图片_20261225095544_64_286.jpg", title: "互通立交入口匝道作业区布设图" },
    { file: "微信图片_20261225095544_65_286.jpg", title: "限速120km/h封闭主、慢车道作业区布设图" },
    { file: "微信图片_20261225095544_66_286.jpg", title: "限速120km/h封闭主、慢车道作业区布设图（四车道）" },
    { file: "微信图片_20261225095544_67_286.jpg", title: "隧道封闭超、主车道作业区布设图" },
    { file: "微信图片_20261225095544_68_286.jpg", title: "限速100km/h封闭立交出口位置慢车道作业区布设图" },
    { file: "微信图片_20261225095544_69_286.jpg", title: "限速120km/h封闭立交入口位置慢车道作业区布设图" },
    { file: "微信图片_20261225095544_70_286.jpg", title: "限速100km/h封闭立交入口加速车道作业区布设图" },
    { file: "微信图片_20261225095544_71_286.jpg", title: "限速100km/h封闭路肩临时作业区布设图（30min<临时作业时间≤4h）" },
    { file: "微信图片_20261225095544_72_286.jpg", title: "限速120km/h封闭立交入口加速车道作业区布设图" },
    { file: "微信图片_20261225095544_73_286.jpg", title: "限速100km/h封闭立交出口减速车道作业区布设图" },
    { file: "微信图片_20261225095544_74_286.jpg", title: "限速120km/h封闭超、主车道作业区布设图" },
    { file: "微信图片_20261225095544_75_286.jpg", title: "限速120km/h封闭超车道作业区布设图（四车道）" }
  ];

  // 标准布设方案偏移量（严格对照《怀集方向封闭超、主车道作业区布设方案》）
  // upstream: 相对工作区起点向来车方向的米数偏移（怀集/广西方向 +，广州方向 -）
  // downstream: 相对工作区终点向下游方向的米数偏移（怀集/广西方向 -，广州方向 +）
  const STANDARD_UPSTREAM_ITEMS = [
    { name: "2公里施工提示牌", offsetM: 2950 },
    { name: "1公里施工提示牌", offsetM: 1950 },
    { name: "车道减少牌（三变二）", offsetM: 1850 },
    { name: "限速100牌", offsetM: 1450 },
    { name: "限速80牌", offsetM: 1250 },
    { name: "人工摇旗", offsetM: 1250 },
    { name: "应急车道可通行牌（摆应急车道单侧）", offsetM: 1000 },
    { name: "一级上游过渡区起点（锥头）", offsetM: 950 },
    { name: "导向牌", offsetM: 850 },
    { name: "假人摇旗", offsetM: 750 },
    { name: "一级上游过渡最后一个锥", offsetM: 650 },
    { name: "车道减少牌（二变一）", offsetM: 650 },
    { name: "应急车道可通行牌（摆应急车道单侧）", offsetM: 500 },
    { name: "二级上游过渡区起点（锥头）", offsetM: 450 },
    { name: "导向牌", offsetM: 350 },
    { name: "二级上游过渡最后一个锥", offsetM: 150 },
    { name: "施工长度牌", offsetM: 150 },
    { name: "限速80牌", offsetM: 100 },
    { name: "路栏", offsetM: 50 },
    { name: "工作区起点", offsetM: 0 }
  ];

  // 方案 A：临时作业（≤4h）精简快速布设（无需2km提示牌与二级过渡区）
  const TEMP_SINGLE_UPSTREAM = [
    { name: "1公里施工提示牌", offsetM: 1000 },
    { name: "前方施工/车道减少牌", offsetM: 600 },
    { name: "限速100牌", offsetM: 500 },
    { name: "限速80牌", offsetM: 350 },
    { name: "警告标志/导向牌", offsetM: 250 },
    { name: "上游过渡区起点（锥头）", offsetM: 200 },
    { name: "假人摇旗/警示灯", offsetM: 150 },
    { name: "上游过渡区最后一个锥", offsetM: 80 },
    { name: "施工路栏", offsetM: 50 },
    { name: "工作区起点", offsetM: 0 }
  ];

  // 方案 B：短期/长期 占单车道（超车道 / 主车道 / 慢车道）—— 一级过渡区
  // 方案 A：短期/长期占一条车道（含2公里牌、1公里牌及一级过渡区）
  const SHORT_SINGLE_UPSTREAM = [
    { name: "2公里施工提示牌", offsetM: 2500 },
    { name: "1公里施工提示牌", offsetM: 1500 },
    { name: "车道减少牌（三变二/二变一）", offsetM: 1400 },
    { name: "限速100牌", offsetM: 1000 },
    { name: "限速80牌", offsetM: 800 },
    { name: "人工摇旗", offsetM: 800 },
    { name: "上游过渡区起点（锥头）", offsetM: 500 },
    { name: "导向牌", offsetM: 400 },
    { name: "假人摇旗", offsetM: 300 },
    { name: "上游过渡区最后一个锥", offsetM: 200 },
    { name: "施工长度牌", offsetM: 150 },
    { name: "限速80牌", offsetM: 100 },
    { name: "路栏", offsetM: 50 },
    { name: "工作区起点", offsetM: 0 }
  ];

  const STANDARD_DOWNSTREAM_ITEMS = [
    { name: "工作区终点", offsetM: 0 },
    { name: "下游过渡区", offsetM: 30 },
    { name: "施工出入口牌", offsetM: 60 },
    { name: "结束牌", offsetM: 90 },
    { name: "限速120牌", offsetM: 120 }
  ];

  // 仅保留短期布设图（长期施工同按此标准布设）：占一条车道 / 占两条车道
  const LAYOUT_SCHEMES = [
    { key: "short_single", label: "短期占一条车道", upstream: SHORT_SINGLE_UPSTREAM, downstream: STANDARD_DOWNSTREAM_ITEMS },
    { key: "short_double", label: "短期占两条车道", upstream: STANDARD_UPSTREAM_ITEMS, downstream: STANDARD_DOWNSTREAM_ITEMS }
  ];

  /**
   * 根据占用车道文字自动选择「短期占一条车道」或「短期占两条车道」。
   * @param {string} [lanesText=""] - 占用车道文本
   * @returns {"short_single"|"short_double"} LAYOUT_SCHEMES 的 key
   */
  function detectLayoutSchemeKey(lanesText) {
    const lane = String(lanesText || "");
    const hasOvertake = /超车道|超主|超、主|超\/主/.test(lane);
    const hasMain = /主车道|超主|超、主|超\/主|主、慢|主\/慢/.test(lane);
    const hasSlow = /慢车道|主、慢|主\/慢/.test(lane);
    const driveLaneCount = (hasOvertake ? 1 : 0) + (hasMain ? 1 : 0) + (hasSlow ? 1 : 0);
    return driveLaneCount >= 2 ? "short_double" : "short_single";
  }

  function parseStakeKm(raw) {
    return App.Utils && typeof App.Utils.parseExactStake === "function" ? App.Utils.parseExactStake(raw) : null;
  }

  function formatStakeKm(kmVal) {
    return App.Utils && typeof App.Utils.formatExactStake === "function" ? App.Utils.formatExactStake(kmVal) : "";
  }

  function parseStakeRange(areaText) {
    return App.Utils && typeof App.Utils.parseStakeRange === "function" ? App.Utils.parseStakeRange(areaText) : null;
  }

  /**
   * 规范化方向（结合用户业务规则：广贺高速自北向南桩号递增，南行=广州方向，北行=广西方向）。
   * @param {string} raw - 原始方向文本
   * @returns {"广州方向"|"广西方向"|"双向"} 规范化方向
   */
  function normalizeAuditDirection(raw) {
    const s = String(raw || "").trim();
    if (/双向|双幅|双方向|两侧/.test(s)) {
      return "双向";
    }
    if (/南行|广州|上行|往广州|肇庆/.test(s)) {
      return "广州方向";
    }
    if (/北行|广西|怀集|下行|往广西|贺州/.test(s)) {
      return "广西方向";
    }
    return "双向";
  }

  /**
   * 解析作业时间段为分钟区间 [startMin, endMin] 并检测格式异常（如 14:.00）。
   * @param {string} raw - 时间段文本，如 “8:00-12:00”“14:.00-18:00”“7：00-24：00”
   * @returns {{startMin: number | null, endMin: number | null, isNight: boolean, hasFormatError: boolean}} 解析结果
   */
  function parseTimeSlot(raw) {
    const original = String(raw || "").trim();
    if (!original) {
      return { startMin: null, endMin: null, isNight: false, hasFormatError: false };
    }
    const hasFormatError = /:\.|：\.|[^\d:：\-\s~至到点次日]/i.test(original);
    const cleaned = original
      .replace(/：/g, ":")
      .replace(/:\./g, ":")
      .replace(/\.:/g, ":")
      .replace(/次日/g, "");
    const m = cleaned.match(/(\d{1,2})\s*:\s*(\d{1,2})\s*[-~至到]+\s*(\d{1,2})\s*:\s*(\d{1,2})/);
    if (!m) {
      return { startMin: null, endMin: null, isNight: /18|19|20|21|22|23|24|夜|过夜/.test(original), hasFormatError: true };
    }
    const sh = Number(m[1]);
    const sm = Number(m[2]);
    const eh = Number(m[3]);
    const em = Number(m[4]);
    const startMin = sh * 60 + sm;
    let endMin = eh * 60 + em;
    if (endMin <= startMin || /次日/.test(original)) {
      endMin += 24 * 60;
    }
    // 结束时间超过 18:00 视为夜间（18点后）作业
    const isNight = endMin > 18 * 60 || startMin >= 18 * 60;
    return {
      startMin: startMin,
      endMin: endMin,
      isNight: isNight,
      hasFormatError: hasFormatError
    };
  }

  /**
   * 检测两个作业时段是否重叠；若任一方未解析出具体时段则按保守原则视为可能重叠。
   * @param {object} a - 时间解析结果 A
   * @param {object} b - 时间解析结果 B
   * @returns {boolean} 是否重叠
   */
  function isTimeOverlap(a, b) {
    if (!a || !b || a.startMin === null || a.endMin === null || b.startMin === null || b.endMin === null) {
      return true;
    }
    return a.startMin < b.endMin && b.startMin < a.endMin;
  }

  /**
   * 获取当前中队与路段设置（未加载模块时返回安全默认）。
   * @returns {object} 配置对象
   */
  function getSquadCfg() {
    const ss = App.Modules && App.Modules["squad-settings"];
    if (ss && typeof ss.getConfig === "function") {
      return ss.getConfig();
    }
    if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
      return App.Storage.loadSquadSettings();
    }
    return {
      squadName: "",
      jurisdictionMin: DEFAULT_JURISDICTION.min,
      jurisdictionMax: DEFAULT_JURISDICTION.max,
      speedLimit: 120,
      tunnelSpeedLimit: 100,
      gapNormalKm: 5,
      gapEmergencyKm: 3
    };
  }

  /**
   * 读取或保存中队辖区起止桩号配置（优先读「中队与路段设置」）。
   * @returns {{min: string, max: string}} 起止桩号
   */
  function loadJurisdiction() {
    const cfg = getSquadCfg();
    if (cfg && cfg.jurisdictionMin && cfg.jurisdictionMax) {
      return { min: String(cfg.jurisdictionMin), max: String(cfg.jurisdictionMax) };
    }
    try {
      const raw = global.localStorage.getItem(RANGE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.min && parsed.max) {
          return { min: String(parsed.min), max: String(parsed.max) };
        }
      }
    } catch (_) {
      // 忽略异常
    }
    return { min: DEFAULT_JURISDICTION.min, max: DEFAULT_JURISDICTION.max };
  }

  function saveJurisdiction(minStr, maxStr) {
    try {
      global.localStorage.setItem(RANGE_STORAGE_KEY, JSON.stringify({ min: minStr, max: maxStr }));
    } catch (_) {
      // 忽略异常
    }
  }

  /**
   * 解析从 Excel / WPS 直接复制粘贴的《广贺高速占道施工情况统计表》Tab 分隔行。
   * 同时处理单元格内换行被双引号包裹的情况。
   * @param {string} rawText - 粘贴文本
   * @returns {Array<object>} 施工报备对象数组
   */
  function parseExcelRows(rawText) {
    const text = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    if (!text) {
      return [];
    }

    // 简易 TSV 状态机解析（兼容单元格内包含换行符的引号字段）
    const rows = [];
    let curRow = [];
    let curCell = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          curCell += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          curCell += ch;
        }
      } else {
        if (ch === '"' && curCell === "") {
          inQuotes = true;
        } else if (ch === "\t") {
          curRow.push(curCell.trim());
          curCell = "";
        } else if (ch === "\n") {
          curRow.push(curCell.trim());
          if (curRow.some(function (c) { return c !== ""; })) {
            rows.push(curRow);
          }
          curRow = [];
          curCell = "";
        } else {
          curCell += ch;
        }
      }
    }
    curRow.push(curCell.trim());
    if (curRow.some(function (c) { return c !== ""; })) {
      rows.push(curRow);
    }

    // 合并从微信/WPS粘贴时未加双引号的单元格内换行（如 “2026/12/28-\n2026/12/29”、“张博\n13756424302”）
    const mergedRows = [];
    for (let r = 0; r < rows.length; r += 1) {
      const cur = rows[r];
      const firstTrim = String(cur[0] || "").trim();
      const startsNewRecord = /^\d{1,4}$/.test(firstTrim) && cur.length >= 2;
      if (mergedRows.length > 0 && !startsNewRecord) {
        const prev = mergedRows[mergedRows.length - 1];
        const prevIsShort = prev.length < 19;
        const prevEndsWithDash = /[-–—/]\s*$/.test(String(prev[prev.length - 1] || ""));
        const curStartsWithDateOrPhone = /^(?:\d{4}[/\-]\d{1,2}|1\d{10}|\d{1,2}:\d{2})/.test(firstTrim);
        if (prevIsShort && (prevEndsWithDash || curStartsWithDateOrPhone || prev.length + cur.length - 1 <= 20)) {
          prev[prev.length - 1] = String(prev[prev.length - 1] || "").trim() + " " + String(cur[0] || "").trim();
          for (let c = 1; c < cur.length; c += 1) {
            prev.push(cur[c]);
          }
          continue;
        }
      }
      mergedRows.push(cur);
    }

    const items = [];
    mergedRows.forEach(function (cols, idx) {
      if (cols.length < 10) {
        return;
      }
      // 自动跳过表头说明行
      const joined = cols.slice(0, 5).join(" ");
      if (/广贺高速占道施工|施工作业信息|序号|作业时间段|交警已同意/.test(joined)) {
        return;
      }
      const dateStr = cols[1] || "";
      const timeRange = cols[2] || "";
      const termType = cols[3] || "";
      const unit = cols[4] || "";
      const major = cols[5] || "";
      const category = cols[6] || "";
      const planType = cols[7] || "";
      const approval = cols[8] || "";
      const stakeArea = cols[9] || "";
      const rawDir = cols[10] || "";
      const lanes = cols[11] || "";
      const leader = cols[12] || "";
      const safetyOfficer = cols[13] || "";
      const workers = cols[14] || "";
      const vehicles = cols[15] || "";
      const content = cols[16] || "";
      const reporter = cols[17] || "";
      const remark = cols[18] || "";

      // 至少要有施工区域或作业内容才视为有效施工行
      if (!stakeArea && !content) {
        return;
      }

      const direction = normalizeAuditDirection(rawDir);
      const range = parseStakeRange(stakeArea);
      const timeInfo = parseTimeSlot(timeRange);

      items.push({
        id: "audit_" + (idx + 1),
        seq: cols[0] || String(items.length + 1),
        date: dateStr,
        timeRange: timeRange,
        timeInfo: timeInfo,
        termType: termType,
        unit: unit,
        major: major,
        category: category,
        planType: planType,
        approval: approval,
        stakeArea: stakeArea,
        range: range,
        rawDirection: rawDir,
        direction: direction,
        lanes: lanes,
        leader: leader,
        safetyOfficer: safetyOfficer,
        workers: workers,
        vehicles: vehicles,
        content: content,
        reporter: reporter,
        remark: remark
      });
    });

    return items;
  }

  /**
   * 读取用于隧道施工提醒的隧道桩号区间列表：
   * 合并全线桩号库（15座隧道精确起止区间）与用户「重点桩号」中的自定义隧道点位。
   * @returns {Array<{name: string, startKm: number, endKm: number, stakeKm: number}>} 隧道点位列表
   */
  function getTunnelStakes() {
    const merged = [];
    const seen = new Set();

    // 1. 先加载全线官方桩号库中的 15 座隧道（覆盖一/二/三中队精确起止桩号）
    if (App.Data && App.Data.StakeLibrary && typeof App.Data.StakeLibrary.getAllTunnels === "function") {
      try {
        App.Data.StakeLibrary.getAllTunnels().forEach(function (t) {
          if (t && t.name && Number.isFinite(t.startKm)) {
            seen.add(t.name);
            merged.push({
              name: t.name,
              startKm: t.startKm,
              endKm: Number.isFinite(t.endKm) ? t.endKm : t.startKm,
              stakeKm: Number.isFinite(t.stakeKm) ? t.stakeKm : t.startKm
            });
          }
        });
      } catch (_) {
        // 忽略读取异常
      }
    }

    // 2. 补充用户在「重点桩号」中手动新增的自定义隧道
    const pc = App.Modules && App.Modules["patrol-checks"];
    if (pc && typeof pc.loadKeyStakes === "function") {
      try {
        const list = pc.loadKeyStakes();
        if (Array.isArray(list)) {
          list.forEach(function (k) {
            if (!k || !/隧道/.test(String(k.name || "")) || seen.has(k.name)) return;
            const km = Number.isFinite(k.stakeKm) ? k.stakeKm : parseStakeKm(k.stake || k.name);
            if (km !== null) {
              seen.add(k.name);
              merged.push({ name: String(k.name), startKm: km, endKm: km, stakeKm: km });
            }
          });
        }
      } catch (_) {
        // 忽略读取异常
      }
    }

    return merged.length > 0
      ? merged
      : DEFAULT_TUNNEL_STAKES.map(function (t) {
          return { name: t.name, startKm: t.stakeKm, endKm: t.stakeKm, stakeKm: t.stakeKm };
        });
  }

  /**
   * 审核全部解析出的施工记录：
   * - 按本中队辖区标记是否在辖区内
   * - 高风险醒目标签：过夜 / 专项施工 / 超车道（或主车道、超、主车道） / 夜间（18点后） / 涉及隧道
   * - 重点检查：现场安全员及电话、桩号、施工内容
   * - 核心硬规则：同一方向前后施工点间距常规 ≥ 5km，抢修类 ≥ 3km
   * @param {Array<object>} items - parseExcelRows 返回的数组
   * @param {{minStake?: string, maxStake?: string}} [opts] - 辖区起止桩号
   * @returns {Array<object>} 附带 riskTags / errors / warnings / inJurisdiction 的审核结果数组
   */
  function auditConstructionItems(items, opts) {
    const jMin = parseStakeKm((opts && opts.minStake) || DEFAULT_JURISDICTION.min);
    const jMax = parseStakeKm((opts && opts.maxStake) || DEFAULT_JURISDICTION.max);
    const minBound = jMin !== null && jMax !== null ? Math.min(jMin, jMax) : null;
    const maxBound = jMin !== null && jMax !== null ? Math.max(jMin, jMax) : null;

    const results = (items || []).map(function (it) {
      const riskTags = [];
      const errors = [];
      const warnings = [];
      const combined = [it.remark, it.content, it.lanes, it.timeRange].join(" ");
      const isEmergencyRepair = /抢修/.test(it.content + " " + it.remark);
      // 临时占道施工判定：作业时长 4 小时以内（≤240分钟）或报备周期标注“临时”
      const durationMin =
        it.timeInfo && it.timeInfo.startMin !== null && it.timeInfo.endMin !== null
          ? it.timeInfo.endMin - it.timeInfo.startMin
          : null;
      const isTempWork =
        (durationMin !== null && durationMin > 0 && durationMin <= 240) || /临时/.test(String(it.termType || ""));

      // 1. 高风险醒目标签（4 大核心标签）
      if (/过夜/.test(combined)) {
        riskTags.push("过夜");
      }
      if (/专项/.test(combined)) {
        riskTags.push("专项施工");
      }
      // 细分车道高风险标签，避免笼统写死为“超车道/主车道”
      const laneText = String(it.lanes || "");
      const hasOvertake = /超车道|超主|超、主|超\/主/.test(laneText);
      const hasMain = /主车道|超主|超、主|超\/主/.test(laneText);
      if (hasOvertake && hasMain) {
        riskTags.push("超、主车道");
      } else if (hasOvertake) {
        riskTags.push("超车道");
      } else if (hasMain) {
        riskTags.push("主车道");
      }
      if (it.timeInfo && it.timeInfo.isNight) {
        riskTags.push("夜间（18点后）");
      }
      if (isEmergencyRepair) {
        riskTags.push("抢修类(间距≥3km)");
      }

      // 隧道识别：文本关键词或桩号落入隧道洞口 ±500m 范围内均触发提醒
      const tunnelTextHit = /隧道/.test([it.stakeArea, it.content, it.remark].join(" "));
      const hitTunnelNames = [];
      if (it.range) {
        getTunnelStakes().forEach(function (t) {
          const tStart = Number.isFinite(t.startKm) ? t.startKm : t.stakeKm;
          const tEnd = Number.isFinite(t.endKm) ? t.endKm : t.stakeKm;
          if (it.range.minKm - 0.5 <= tEnd && it.range.maxKm + 0.5 >= tStart) {
            if (hitTunnelNames.indexOf(t.name) === -1) {
              hitTunnelNames.push(t.name);
            }
          }
        });
      }
      if (tunnelTextHit || hitTunnelNames.length > 0) {
        riskTags.push("涉及隧道");
        warnings.push(
          "涉及隧道（" +
            (hitTunnelNames.length > 0 ? hitTunnelNames.join("、") : "隧道作业段") +
            "）：请核对隧道封闭规范图及照明、通风、防追尾警示措施"
        );
      }

      // 2. 重点 3 项完整性审核：现场安全员、桩号、施工内容
      if (!it.safetyOfficer || !String(it.safetyOfficer).trim()) {
        errors.push("缺少现场安全员及联系方式");
      } else if (!/1\d{10}/.test(it.safetyOfficer)) {
        warnings.push("现场安全员未填写11位联系电话");
      }

      if (!it.stakeArea || !String(it.stakeArea).trim()) {
        errors.push("缺少施工桩号/区域");
      }

      if (!it.content || !String(it.content).trim()) {
        errors.push("缺少施工内容");
      }

      const isLongTerm = /长期/.test(String(it.termType || "")) || /长期施工|长期/.test(combined);
      if (isLongTerm) {
        riskTags.push("长期施工");
        warnings.push("长期施工：导入后将长期挂起直至撤场，请提醒中班询问施工进度及是否转场");
      }

      // 3. 长期过夜施工审批校验（通常仅长期且过夜需交警同意，其他无需提醒）
      const isLongTermOvernight = isLongTerm && /过夜/.test(combined);
      if (isLongTermOvernight && !/同意/.test(it.approval)) {
        errors.push("长期过夜施工未注明交警已同意");
      }

      // 4. 常见格式异常提醒
      if (it.timeInfo && it.timeInfo.hasFormatError) {
        warnings.push("作业时间格式异常（" + it.timeRange + "）");
      }
      if (it.date && /\d{4}\/\d{1,2}\/\d{1,2}-\d{4}\/\d{1,2}(?!\/\d{1,2})/.test(it.date)) {
        warnings.push("日期疑似漏写月份（" + it.date + "）");
      }

      // 5. 辖区判定（不占道且无具体桩号区间但含辖区站名也视为本辖区）
      let inJurisdiction = true;
      if (it.range && minBound !== null && maxBound !== null) {
        inJurisdiction = !(it.range.maxKm < minBound || it.range.minKm > maxBound);
      }

      return Object.assign({}, it, {
        isEmergencyRepair: isEmergencyRepair,
        isTempWork: isTempWork,
        isLongTerm: isLongTerm,
        durationMin: durationMin,
        inJurisdiction: inJurisdiction,
        riskTags: riskTags,
        errors: errors,
        warnings: warnings
      });
    });

    // 6. 同方向施工间距硬校验（常规 ≥ 5km，抢修类 ≥ 3km；仅对有时段重叠且具明确桩号区间的记录校验）
    for (let i = 0; i < results.length; i += 1) {
      const a = results[i];
      if (!a.range || !a.inJurisdiction) continue;
      // 跳过移动作业全线保洁/绿化（跨度大于 15km 一般为不占道全线移动作业）
      if (/移动/.test(a.termType) && a.range.maxKm - a.range.minKm > 15) continue;

      for (let j = i + 1; j < results.length; j += 1) {
        const b = results[j];
        if (!b.range || !b.inJurisdiction) continue;
        if (/移动/.test(b.termType) && b.range.maxKm - b.range.minKm > 15) continue;

        // 判断是否同方向（含双向）
        const sameDir = a.direction === b.direction || a.direction === "双向" || b.direction === "双向";
        if (!sameDir) continue;

        // 仅在时段有重叠时才判定间距冲突
        if (!isTimeOverlap(a.timeInfo, b.timeInfo)) continue;

        // 计算区间边界距离（公里）
        let gapKm = 0;
        if (a.range.maxKm < b.range.minKm) {
          gapKm = b.range.minKm - a.range.maxKm;
        } else if (b.range.maxKm < a.range.minKm) {
          gapKm = a.range.minKm - b.range.maxKm;
        } else {
          gapKm = 0; // 区间重叠
        }

        const squadCfg = getSquadCfg();
        const normalGap = Number.isFinite(Number(squadCfg.gapNormalKm)) ? Number(squadCfg.gapNormalKm) : 5;
        const emergencyGap = Number.isFinite(Number(squadCfg.gapEmergencyKm)) ? Number(squadCfg.gapEmergencyKm) : 3;
        const requiredKm = a.isEmergencyRepair || b.isEmergencyRepair ? emergencyGap : normalGap;
        if (gapKm < requiredKm) {
          const gapText = gapKm === 0 ? "区间重叠" : "仅隔 " + gapKm.toFixed(2) + " km";
          const ruleText = requiredKm === emergencyGap && (a.isEmergencyRepair || b.isEmergencyRepair)
            ? "抢修类要求≥" + emergencyGap + "km"
            : "常规要求≥" + normalGap + "km";
          a.errors.push("同方向间距不足：与「" + b.stakeArea + "」" + gapText + "（" + ruleText + "）");
          b.errors.push("同方向间距不足：与「" + a.stakeArea + "」" + gapText + "（" + ruleText + "）");
        }
      }
    }

    // 7. 逐条录入模式：同时与已保存的在施/计划占道施工比对间距与重叠冲突
    const existingSites = (App.getData && App.getData().constructionSites) || [];
    const pcMod = App.Modules && App.Modules["patrol-checks"];
    const squadCfgAll = getSquadCfg();
    const normalGapAll = Number.isFinite(Number(squadCfgAll.gapNormalKm)) ? Number(squadCfgAll.gapNormalKm) : 5;
    const emergencyGapAll = Number.isFinite(Number(squadCfgAll.gapEmergencyKm)) ? Number(squadCfgAll.gapEmergencyKm) : 3;
    results.forEach(function (a) {
      if (!a.range || !a.inJurisdiction) return;
      if (/移动/.test(a.termType) && a.range.maxKm - a.range.minKm > 15) return;
      existingSites.forEach(function (s) {
        if (!s || s.status === "已结束" || s.entryStatus === "不进场") return;
        if (pcMod && typeof pcMod.isNonLaneWork === "function" && pcMod.isNonLaneWork(s)) return;
        if (s.isNonLane === true || s.jobCategory === "nonLane") return;
        // 跳过自身同一条记录（桩号与内容完全相同）
        const sStakeNorm = String(s.stake || "").replace(/\s+/g, "").toUpperCase();
        const aStakeNorm = String(a.stakeArea || "").replace(/\s+/g, "").toUpperCase();
        if (sStakeNorm && sStakeNorm === aStakeNorm && String(s.title || "").trim() === String(a.content || "").trim()) {
          return;
        }
        const bRange = parseStakeRange(s.stake || "");
        if (!bRange) return;
        const bDir = normalizeAuditDirection(s.direction || "");
        const sameDir = a.direction === bDir || a.direction === "双向" || bDir === "双向";
        if (!sameDir) return;
        // 提取已有施工的时段（若有）进行重叠判断
        const bSched = String(s.schedule || "");
        const bTimeMatch = bSched.match(/\d{1,2}\s*[:：]\s*\d{2}\s*[-–—~～]\s*\d{1,2}\s*[:：]\s*\d{2}/);
        if (bTimeMatch) {
          const bTimeInfo = parseTimeSlot(bTimeMatch[0]);
          if (!isTimeOverlap(a.timeInfo, bTimeInfo)) return;
        }
        let gapKm = 0;
        if (a.range.maxKm < bRange.minKm) gapKm = bRange.minKm - a.range.maxKm;
        else if (bRange.maxKm < a.range.minKm) gapKm = a.range.minKm - bRange.maxKm;
        else gapKm = 0;
        const bEmerg = /抢修|应急/.test(String(s.termType || "") + " " + String(s.title || ""));
        const reqKm = a.isEmergencyRepair || bEmerg ? emergencyGapAll : normalGapAll;
        if (gapKm < reqKm) {
          const gapText = gapKm === 0 ? "区间重叠" : "仅隔 " + gapKm.toFixed(2) + " km";
          const ruleText = reqKm === emergencyGapAll && (a.isEmergencyRepair || bEmerg)
            ? "抢修类要求≥" + emergencyGapAll + "km"
            : "常规要求≥" + normalGapAll + "km";
          const msg = "与已登记施工「" + (s.stake || "") + " " + (s.title || "") + "」" + gapText + "（" + ruleText + "）";
          if (a.errors.indexOf(msg) === -1) {
            a.errors.push(msg);
          }
        }
      });
    });

    return results;
  }

  /**
   * 根据施工周期与占用车道方案精确计算整套标志牌与过渡区桩号。
   * @param {string} workStartRaw - 工作区起点（靠近来车方向，怀集/广西方向示例 k2697+950）
   * @param {string} workEndRaw - 工作区终点（怀集/广西方向示例 k2694+900）
   * @param {"广西方向"|"广州方向"} direction - 行驶方向
   * @param {string} [schemeKey="short_double"] - 布设方案 key
   * @returns {Array<{section: string, name: string, stake: string}>} 标准布设桩号核对表
   */
  function calcLayoutPlan(workStartRaw, workEndRaw, direction, schemeKey) {
    const sKm = parseStakeKm(workStartRaw);
    const eKm = parseStakeKm(workEndRaw);
    if (sKm === null) {
      return [];
    }
    const scheme =
      LAYOUT_SCHEMES.find(function (s) {
        return s.key === schemeKey;
      }) || LAYOUT_SCHEMES[1];

    const endKm = eKm !== null ? eKm : sKm;
    const isGuangxi = direction !== "广州方向";
    // 怀集/广西方向车辆从大桩号驶向小桩号（上游+、下游-）；广州方向相反（上游-、下游+）
    const upStartKm = isGuangxi ? Math.max(sKm, endKm) : Math.min(sKm, endKm);
    const downEndKm = isGuangxi ? Math.min(sKm, endKm) : Math.max(sKm, endKm);
    const upSign = isGuangxi ? 1 : -1;
    const downSign = isGuangxi ? -1 : 1;

    const rows = [];
    const squadCfg = getSquadCfg();
    let squadSpeedLimit = Number(squadCfg.speedLimit) || 120;
    // 若配置了 120/100 限速分界点（如三中队四会西站附近），按工作区桩号自动匹配对应限速
    const splitKm = squadCfg.speedSplitStake ? parseStakeKm(squadCfg.speedSplitStake) : null;
    if (splitKm !== null && Number.isFinite(upStartKm)) {
      squadSpeedLimit =
        upStartKm < splitKm
          ? Number(squadCfg.speedBeforeSplit) || 100
          : Number(squadCfg.speedAfterSplit) || 120;
    }
    function adaptSpeedSignName(name) {
      if (squadSpeedLimit === 100) {
        if (name === "限速120牌") return "限速100牌";
        if (name === "限速100牌") return "限速80牌";
      } else if (squadSpeedLimit === 80) {
        if (name === "限速120牌") return "限速80牌";
        if (name === "限速100牌") return "限速60牌";
        if (name === "限速80牌") return "限速60牌";
      }
      return name;
    }
    scheme.upstream.forEach(function (it) {
      rows.push({
        section: "上游布设",
        name: adaptSpeedSignName(it.name),
        stake: formatStakeKm(upStartKm + (upSign * it.offsetM) / 1000)
      });
    });
    scheme.downstream.forEach(function (it) {
      rows.push({
        section: "下游收尾",
        name: adaptSpeedSignName(it.name),
        stake: formatStakeKm(downEndKm + (downSign * it.offsetM) / 1000)
      });
    });
    return rows;
  }

  /**
   * 打开「标准布设桩号核对器」弹窗（支持按临时/短期/长期与占用车道切换不同布设方案）。
   * @param {{stakeArea?: string, direction?: string, lanes?: string, termType?: string}} [prefill] - 可选预填施工区间、方向、车道与周期
   * @returns {void}
   */
  function openLayoutCalculatorModal(prefill) {
    const range = prefill && prefill.stakeArea ? parseStakeRange(prefill.stakeArea) : null;
    const initDir = prefill && prefill.direction === "广州方向" ? "广州方向" : "广西方向";
    let selectedScheme =
      prefill && (prefill.lanes || prefill.termType)
        ? detectLayoutSchemeKey(prefill.lanes, prefill.termType)
        : "short_double";

    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "选择「短期占一条车道」或「短期占两条车道」（长期施工同样按此标准布设），自动生成从 2 公里牌开始的精确布设桩号表。";
    body.appendChild(tip);

    // 占用车道与周期方案选择
    const schemeSelect = document.createElement("select");
    schemeSelect.className = "form-control";
    LAYOUT_SCHEMES.forEach(function (s) {
      const opt = document.createElement("option");
      opt.value = s.key;
      opt.textContent = s.label;
      schemeSelect.appendChild(opt);
    });
    schemeSelect.value = selectedScheme;
    body.appendChild(App.UI.createFormGroup("布设规范方案（按周期与占用车道）", schemeSelect));

    const row = document.createElement("div");
    row.className = "form-row-2";

    const startInput = document.createElement("input");
    startInput.type = "text";
    startInput.className = "form-control";
    startInput.placeholder = "如：K2697+950";
    startInput.value = range ? formatStakeKm(range.maxKm) : "";

    const endInput = document.createElement("input");
    endInput.type = "text";
    endInput.className = "form-control";
    endInput.placeholder = "如：K2694+900";
    endInput.value = range ? formatStakeKm(range.minKm) : "";

    row.appendChild(App.UI.createFormGroup("工作区桩号 1", startInput));
    row.appendChild(App.UI.createFormGroup("工作区桩号 2", endInput));
    body.appendChild(row);

    let selectedDir = initDir;
    const dirRow = document.createElement("div");
    dirRow.className = "comp-mode-switch";
    function renderDirBtns() {
      dirRow.textContent = "";
      ["广西方向", "广州方向"].forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (selectedDir === d ? " is-active" : "");
        b.textContent = d + (d === "广西方向" ? "（怀集·递减）" : "（递增）");
        b.addEventListener("click", function () {
          selectedDir = d;
          renderDirBtns();
          renderTable();
        });
        dirRow.appendChild(b);
      });
    }
    renderDirBtns();
    body.appendChild(dirRow);

    const tableWrap = document.createElement("div");
    tableWrap.className = "audit-layout-table";
    body.appendChild(tableWrap);

    function renderTable() {
      tableWrap.textContent = "";
      const list = calcLayoutPlan(startInput.value, endInput.value, selectedDir, selectedScheme);
      if (list.length === 0) {
        tableWrap.appendChild(App.UI.createEmptyState("请输入工作区起止桩号", "例如：K2697+950 和 K2694+900，即可自动算出整套布设桩号。"));
        return;
      }
      list.forEach(function (r) {
        const tr = document.createElement("div");
        tr.className = "audit-layout-row" + (r.name.indexOf("工作区") !== -1 ? " is-work" : "");
        const nameEl = document.createElement("span");
        nameEl.textContent = r.name;
        const stakeEl = document.createElement("strong");
        stakeEl.textContent = r.stake;
        tr.appendChild(nameEl);
        tr.appendChild(stakeEl);
        tableWrap.appendChild(tr);
      });
    }

    schemeSelect.addEventListener("change", function () {
      selectedScheme = schemeSelect.value;
      renderTable();
    });
    startInput.addEventListener("input", renderTable);
    endInput.addEventListener("input", renderTable);
    renderTable();

    const footer = document.createDocumentFragment();
    const galleryBtn = document.createElement("button");
    galleryBtn.type = "button";
    galleryBtn.className = "btn btn-secondary";
    galleryBtn.textContent = "看布设规范图(18)";
    galleryBtn.addEventListener("click", openLayoutGalleryModal);

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "复制桩号核对表";
    copyBtn.addEventListener("click", function () {
      const list = calcLayoutPlan(startInput.value, endInput.value, selectedDir, selectedScheme);
      if (list.length === 0) return;
      const schemeObj = LAYOUT_SCHEMES.find(function (s) { return s.key === selectedScheme; });
      const txt =
        "【" +
        selectedDir +
        " · " +
        (schemeObj ? schemeObj.label : "施工布设") +
        "桩号核对表】\n" +
        list
          .map(function (r) {
            return r.name + "：" + r.stake;
          })
          .join("\n");
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(ok ? "已复制布设桩号核对表" : "复制失败", ok ? "success" : "error");
      });
    });

    footer.appendChild(galleryBtn);
    footer.appendChild(copyBtn);

    App.UI.openModal({
      title: "标准施工布设桩号核对器",
      bodyEl: body,
      footerEl: footer
    });
  }

  /**
   * 打开「离线施工布设规范图库」弹窗（18 张规范图按需加载，点击大图新窗口预览）。
   * @returns {void}
   */
  function openLayoutGalleryModal() {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "共 18 张施工布设规范图（点击任意图片可放大查看高清原图，按需加载不影响首屏速度）。";
    body.appendChild(tip);

    const grid = document.createElement("div");
    grid.className = "audit-gallery-grid";

    LAYOUT_GALLERY_IMAGES.forEach(function (entry) {
      const src = "./施工布设图/" + encodeURIComponent(entry.file);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "audit-gallery-item";

      const img = document.createElement("img");
      img.src = src;
      img.loading = "lazy";
      img.decoding = "async";
      img.alt = entry.title;

      const label = document.createElement("span");
      label.textContent = entry.title;

      card.appendChild(img);
      card.appendChild(label);
      card.addEventListener("click", function () {
        openSingleGalleryPreview(entry);
      });
      grid.appendChild(card);
    });

    body.appendChild(grid);

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "关闭";
    const close = App.UI.openModal({
      title: "施工布设规范图库（18 张）",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 根据施工条目的车道、限速（自动匹配 120/100 分界点）及隧道/立交/移动特征，
   * 从 18 张标准布设规范图库中自动推荐最匹配的一张规范图。
   * @param {object} item - 审核后的施工记录
   * @returns {{file: string, title: string} | null}
   */
  function recommendLayoutGalleryImage(item) {
    if (!item) return null;
    const textAll = [item.stakeArea, item.content, item.remark, item.termType].join(" ");
    const lanes = String(item.lanes || "");
    const isTunnel = (item.riskTags || []).indexOf("涉及隧道") !== -1 || /隧道/.test(textAll);
    const isMobile = /移动/.test(String(item.termType || "") + " " + String(item.content || ""));

    const squadCfg = getSquadCfg();
    let speed = Number(squadCfg.speedLimit) || 120;
    const splitKm = squadCfg.speedSplitStake ? parseStakeKm(squadCfg.speedSplitStake) : null;
    if (splitKm !== null && item.range && Number.isFinite(item.range.minKm)) {
      const midKm = (item.range.minKm + item.range.maxKm) / 2;
      speed = midKm < splitKm ? Number(squadCfg.speedBeforeSplit) || 100 : Number(squadCfg.speedAfterSplit) || 120;
    }
    const is100 = speed <= 100;

    function findByTitle(re) {
      return LAYOUT_GALLERY_IMAGES.find(function (img) { return re.test(img.title); }) || null;
    }

    if (isMobile) return findByTitle(/移动式作业/);
    if (isTunnel) {
      if (/超主|超、主|超\/主|(超车道.*主车道)|(主车道.*超车道)/.test(lanes)) {
        return findByTitle(/隧道封闭超、主车道/);
      }
      return findByTitle(/封闭隧道超车道/);
    }
    if (/匝道/.test(textAll + " " + lanes)) return findByTitle(/互通立交入口匝道/);
    if (/减速车道|出口/.test(textAll + " " + lanes)) {
      return findByTitle(is100 ? /限速100.*立交出口减速车道/ : /限速120.*立交出口减速车道/);
    }
    if (/加速车道|入口/.test(textAll + " " + lanes)) {
      return findByTitle(is100 ? /限速100.*立交入口加速车道/ : /限速120.*立交入口加速车道/);
    }
    if (/路肩|应急车道/.test(lanes) && !/超车道|主车道|慢车道/.test(lanes)) {
      return findByTitle(item.isTempWork || is100 ? /限速100.*封闭路肩临时/ : /限速120.*封闭路肩短期/);
    }
    if (/超主|超、主|超\/主|(超车道.*主车道)|(主车道.*超车道)/.test(lanes)) {
      return findByTitle(/封闭超、主车道/);
    }
    if (/主、慢|主慢|(主车道.*慢车道)/.test(lanes)) {
      return findByTitle(/限速120.*封闭主、慢车道作业区布设图$/);
    }
    if (/超车道/.test(lanes)) {
      return findByTitle(is100 ? /限速100.*封闭超车道/ : /限速120.*封闭超车道/);
    }
    if (/慢车道/.test(lanes)) {
      return findByTitle(/限速120.*封闭慢车道/);
    }
    return null;
  }

  /**
   * 弹窗高清预览单张推荐的标准布设规范图。
   * @param {{file: string, title: string}} entry - 规范图条目
   * @returns {void}
   */
  function openSingleGalleryPreview(entry) {
    if (!entry || !entry.file) return;
    const src = "./施工布设图/" + encodeURIComponent(entry.file);
    const previewBody = document.createElement("div");
    previewBody.style.textAlign = "center";
    const bigImg = document.createElement("img");
    bigImg.src = src;
    bigImg.loading = "lazy";
    bigImg.decoding = "async";
    bigImg.alt = entry.title;
    bigImg.style.maxWidth = "100%";
    bigImg.style.borderRadius = "8px";
    previewBody.appendChild(bigImg);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "关闭";
    const closeP = App.UI.openModal({
      title: entry.title,
      bodyEl: previewBody,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", closeP);
  }

  /**
   * 打开中班「施工审核助手」主弹窗：粘贴 Excel 行 → 自动筛辖区 / 间距校验 / 高风险高亮 / 一键转施工检查。
   * @returns {void}
   */
  function openAuditModal() {
    const j = loadJurisdiction();
    let latestResults = [];

    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent =
      "支持本地上传 Excel / WPS（.xlsx / .xls / .csv，纯离线解析）或直接粘贴《广贺高速占道施工情况统计表》数据行。系统自动聚焦【安全员 · 桩号 · 施工单位 · 占用车道 · 施工内容】，并自动校验同方向间距（常规≥5km、抢修≥3km）及高风险标签。";
    body.appendChild(tip);

    // 快捷工具栏：把「核对布设桩号 / 规范图」和「粘贴施工报备识别」收纳进审核助手弹窗内
    const toolRow = document.createElement("div");
    toolRow.className = "form-row-2";

    const layoutToolBtn = document.createElement("button");
    layoutToolBtn.type = "button";
    layoutToolBtn.className = "btn btn-sm btn-outline btn-block";
    layoutToolBtn.textContent = "核对布设桩号 / 规范图";
    layoutToolBtn.addEventListener("click", function () {
      openLayoutCalculatorModal(null);
    });

    const pasteTextBtn = document.createElement("button");
    pasteTextBtn.type = "button";
    pasteTextBtn.className = "btn btn-sm btn-secondary btn-block";
    pasteTextBtn.textContent = "上传 / 粘贴施工报备";
    pasteTextBtn.addEventListener("click", function () {
      if (App.Modules && App.Modules["patrol-checks"] && App.Modules["patrol-checks"].openPasteConstructionModal) {
        App.Modules["patrol-checks"].openPasteConstructionModal();
      }
    });

    toolRow.appendChild(layoutToolBtn);
    toolRow.appendChild(pasteTextBtn);
    body.appendChild(toolRow);

    // 辖区范围微调行
    const jRow = document.createElement("div");
    jRow.className = "form-row-2";
    const jMinInput = document.createElement("input");
    jMinInput.type = "text";
    jMinInput.className = "form-control";
    jMinInput.value = j.min;
    const jMaxInput = document.createElement("input");
    jMaxInput.type = "text";
    jMaxInput.className = "form-control";
    jMaxInput.value = j.max;
    jRow.appendChild(App.UI.createFormGroup("本中队起点桩号", jMinInput));
    jRow.appendChild(App.UI.createFormGroup("本中队终点桩号", jMaxInput));
    body.appendChild(jRow);

    // 本地 Excel / WPS / CSV 上传审核区（复用 App.ConstructionExcelImport，纯前端离线解析）
    let uploadedWorkbook = null;
    let uploadedFileName = "";
    let uploadedUnrecognized = 0;

    function tsvCell(val) {
      return String(val == null ? "" : val).replace(/\r?\n/g, " ").replace(/\t/g, " ").trim();
    }

    function normalizedRowsToTsv(normRows) {
      const lines = [];
      let seq = 1;
      for (let i = 0; i < normRows.length; i += 1) {
        const r = normRows[i];
        if (!r || (!r.stake && !r.title)) continue;
        const officer = [r.ownerName, r.ownerPhone].filter(Boolean).join(" ");
        const sched = String(r.schedule || "").trim();
        let datePart = "";
        let timePart = sched;
        const dm = sched.match(/^(\d{4}[/\-年]\d{1,2}[/\-月]\d{1,2}日?(?:\s*[-–~至]\s*\d{4}[/\-年]\d{1,2}[/\-月]\d{1,2}日?)?)\s+(.+)$/);
        if (dm) {
          datePart = dm[1];
          timePart = dm[2];
        }
        const cols = new Array(19).fill("");
        cols[0] = String(seq);
        cols[1] = tsvCell(datePart);
        cols[2] = tsvCell(timePart);
        cols[4] = tsvCell(r.unit);
        cols[9] = tsvCell(r.stake);
        cols[10] = tsvCell(r.direction);
        cols[11] = tsvCell(r.lanes);
        cols[13] = tsvCell(officer);
        cols[16] = tsvCell(r.title);
        lines.push(cols.join("\t"));
        seq += 1;
      }
      return lines.join("\n");
    }

    const uploadWrap = document.createElement("div");
    uploadWrap.style.cssText =
      "border:1.5px dashed var(--border-color, #94a3b8);border-radius:10px;padding:10px 12px;margin:8px 0;background:var(--surface-soft, rgba(148,163,184,0.08));";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv";
    fileInput.style.display = "none";

    const dropRow = document.createElement("div");
    dropRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;cursor:pointer;";
    const dropLabel = document.createElement("div");
    dropLabel.style.cssText = "font-size:13px;color:var(--text-secondary, #475569);";
    dropLabel.textContent = "点击或拖拽上传 Excel / WPS / CSV（纯离线本地解析）";
    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "btn btn-sm btn-primary";
    pickBtn.textContent = "选择文件";
    pickBtn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      fileInput.click();
    });
    dropRow.addEventListener("click", function () {
      fileInput.click();
    });
    dropRow.appendChild(dropLabel);
    dropRow.appendChild(pickBtn);

    const statusBar = document.createElement("div");
    statusBar.style.cssText = "display:none;margin-top:8px;padding-top:8px;border-top:1px solid var(--border-color, #cbd5e1);";

    uploadWrap.appendChild(fileInput);
    uploadWrap.appendChild(dropRow);
    uploadWrap.appendChild(statusBar);
    body.appendChild(uploadWrap);

    function clearUploadedFile() {
      uploadedWorkbook = null;
      uploadedFileName = "";
      uploadedUnrecognized = 0;
      statusBar.style.display = "none";
      statusBar.textContent = "";
      textarea.value = "";
      renderResults();
    }

    function applySheetFromWorkbook(sheetName) {
      const EI = App.ConstructionExcelImport;
      if (!EI || !uploadedWorkbook) return;
      const ctx = (App.ProjectConfig && App.ProjectConfig.getActiveProjectContext)
        ? App.ProjectConfig.getActiveProjectContext()
        : { activeSquadId: "", config: {} };
      const cfg = (ctx && ctx.config) || {};
      const activeSquadId = (ctx && ctx.activeSquadId) || "";
      const det = EI.detectSheetAndHeader(uploadedWorkbook, cfg, sheetName || undefined);
      const sel = det && det.selected;
      if (!sel || !Array.isArray(sel.rows)) {
        uploadedUnrecognized = 0;
        textarea.value = "";
        renderUploadStatusBar("", 0);
        renderResults();
        App.UI.showToast("未找到可解析的工作表", "warning");
        return;
      }
      const colMap = EI.mapColumns(sel.headerRow, cfg, null);
      const startRow = (typeof sel.dataStartRowIndex === "number" && sel.dataStartRowIndex >= 0)
        ? sel.dataStartRowIndex
        : ((typeof sel.headerRowIndex === "number" ? sel.headerRowIndex : 0) + 1);
      const validRows = [];
      let unrecognized = 0;
      for (let i = startRow; i < sel.rows.length; i += 1) {
        const raw = sel.rows[i];
        if (!Array.isArray(raw) || raw.every(function (c) { return String(c == null ? "" : c).trim() === ""; })) {
          continue;
        }
        const norm = EI.normalizeAndClassifyRow(raw, colMap, cfg, activeSquadId, [], {
          date1904: Boolean(uploadedWorkbook.date1904)
        });
        if (norm && (norm.stake || norm.stakeMinM !== null || (norm.title && norm.title !== "涉路施工作业"))) {
          validRows.push(norm);
        } else {
          unrecognized += 1;
        }
      }
      uploadedUnrecognized = unrecognized;
      textarea.value = normalizedRowsToTsv(validRows);
      renderUploadStatusBar(sel.sheetName, validRows.length);
      renderResults();
    }

    function renderUploadStatusBar(activeSheetName, validCount) {
      statusBar.textContent = "";
      if (!uploadedWorkbook) {
        statusBar.style.display = "none";
        return;
      }
      statusBar.style.display = "block";
      const topLine = document.createElement("div");
      topLine.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
      const nameSpan = document.createElement("strong");
      nameSpan.style.cssText = "font-size:12px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
      nameSpan.textContent = uploadedFileName;
      topLine.appendChild(nameSpan);

      const sheets = uploadedWorkbook.SheetNames || [];
      if (sheets.length > 0) {
        const sheetSel = document.createElement("select");
        sheetSel.className = "form-control";
        sheetSel.style.cssText = "width:auto;min-width:100px;padding:2px 6px;font-size:12px;height:auto;";
        sheets.forEach(function (sn) {
          const opt = document.createElement("option");
          opt.value = sn;
          opt.textContent = sn;
          if (sn === activeSheetName) opt.selected = true;
          sheetSel.appendChild(opt);
        });
        sheetSel.addEventListener("change", function () {
          applySheetFromWorkbook(sheetSel.value);
        });
        topLine.appendChild(sheetSel);
      }

      const clrBtn = document.createElement("button");
      clrBtn.type = "button";
      clrBtn.className = "btn btn-xs btn-outline";
      clrBtn.textContent = "清空";
      clrBtn.style.marginLeft = "auto";
      clrBtn.addEventListener("click", clearUploadedFile);
      topLine.appendChild(clrBtn);
      statusBar.appendChild(topLine);

      const meta = document.createElement("div");
      meta.style.cssText = "font-size:12px;color:var(--text-secondary, #475569);margin-top:4px;";
      const inJurCount = latestResults.filter(function (x) { return x.inJurisdiction; }).length;
      const outJurCount = Math.max(0, latestResults.length - inJurCount);
      meta.textContent =
        "已解析 " + validCount + " 条 · 辖区内 " + inJurCount + " 条 · 辖区外 " + outJurCount + " 条 · 未识别 " + uploadedUnrecognized + " 行";
      meta.className = "audit-upload-meta";
      statusBar.appendChild(meta);
    }

    function handleUploadFile(file) {
      if (!file) return;
      const EI = App.ConstructionExcelImport;
      if (!EI || typeof EI.readWorkbookSafely !== "function") {
        App.UI.showToast("Excel 解析模块尚未就绪", "error");
        return;
      }
      const reader = new FileReader();
      reader.onload = function (ev) {
        const buf = ev.target && ev.target.result;
        Promise.resolve()
          .then(function () {
            return EI.readWorkbookSafely(buf, file.name);
          })
          .then(function (wb) {
            if (!wb || !Array.isArray(wb.SheetNames) || wb.SheetNames.length === 0) {
              throw new Error("未读取到工作表");
            }
            uploadedWorkbook = wb;
            uploadedFileName = file.name || "施工报备表";
            applySheetFromWorkbook(null);
          })
          .catch(function (err) {
            uploadedWorkbook = null;
            uploadedFileName = "";
            statusBar.style.display = "none";
            App.UI.showToast("文件解析失败：" + ((err && err.message) || "格式不支持"), "error");
          });
      };
      reader.onerror = function () {
        App.UI.showToast("读取本地文件失败", "error");
      };
      reader.readAsArrayBuffer(file);
    }

    fileInput.addEventListener("change", function () {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (f) handleUploadFile(f);
    });
    uploadWrap.addEventListener("dragover", function (ev) {
      ev.preventDefault();
      uploadWrap.style.borderColor = "var(--primary, #2563eb)";
    });
    uploadWrap.addEventListener("dragleave", function () {
      uploadWrap.style.borderColor = "var(--border-color, #94a3b8)";
    });
    uploadWrap.addEventListener("drop", function (ev) {
      ev.preventDefault();
      uploadWrap.style.borderColor = "var(--border-color, #94a3b8)";
      const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (f) handleUploadFile(f);
    });

    const textarea = document.createElement("textarea");
    textarea.className = "form-control";
    textarea.rows = 4;
    textarea.placeholder = "在此粘贴从 Excel / WPS 复制的施工报备行（粘贴后自动审核）...";
    body.appendChild(App.UI.createFormGroup("粘贴报备表数据（Tab 分隔）", textarea));

    const resultWrap = document.createElement("div");
    resultWrap.className = "section-stack";
    body.appendChild(resultWrap);

    function renderResults() {
      resultWrap.textContent = "";
      saveJurisdiction(jMinInput.value.trim() || DEFAULT_JURISDICTION.min, jMaxInput.value.trim() || DEFAULT_JURISDICTION.max);
      const parsed = parseExcelRows(textarea.value);
      if (parsed.length === 0) {
        latestResults = [];
        resultWrap.appendChild(App.UI.createEmptyState("暂未解析到有效施工行", "请上传 .xlsx / .xls / .csv 文件，或粘贴《广贺高速占道施工情况统计表》数据行（至少包含桩号与内容）。"));
        return;
      }

      latestResults = auditConstructionItems(parsed, {
        minStake: jMinInput.value,
        maxStake: jMaxInput.value
      });

      const inJur = latestResults.filter(function (x) { return x.inJurisdiction; });
      const outJur = latestResults.filter(function (x) { return !x.inJurisdiction; });
      const errItems = inJur.filter(function (x) { return x.errors.length > 0; });
      const metaEl = statusBar.querySelector(".audit-upload-meta");
      if (metaEl && uploadedWorkbook) {
        metaEl.textContent =
          "已解析 " + latestResults.length + " 条 · 辖区内 " + inJur.length + " 条 · 辖区外 " + outJur.length + " 条 · 未识别 " + uploadedUnrecognized + " 行";
      }
      const sumBar = document.createElement("div");
      sumBar.className = errItems.length > 0 ? "alert-banner" : "backup-status-ok";
      sumBar.textContent =
        "共识别 " +
        latestResults.length +
        " 条（本辖区 " +
        inJur.length +
        " 条" +
        (outJur.length > 0 ? " · 辖区外已跳过间距校验 " + outJur.length + " 条" : "") +
        "）：发现问题 " +
        errItems.length +
        " 条";
      resultWrap.appendChild(sumBar);

      if (outJur.length > 0) {
        const outDet = document.createElement("details");
        outDet.style.cssText = "font-size:12px;color:var(--text-secondary, #475569);margin:4px 0 8px;";
        const outSum = document.createElement("summary");
        outSum.style.cssText = "cursor:pointer;padding:2px 0;";
        outSum.textContent = "查看辖区外施工（" + outJur.length + " 条，不参与间距校验）";
        outDet.appendChild(outSum);
        const outList = document.createElement("div");
        outList.style.cssText = "padding:4px 8px;margin-top:4px;border-left:2px solid var(--border-color, #cbd5e1);";
        outJur.forEach(function (item) {
          const line = document.createElement("div");
          line.textContent = (item.stakeArea || "无桩号") + " · " + (item.direction || "待选方向") + " · " + (item.content || "未填内容");
          outList.appendChild(line);
        });
        outDet.appendChild(outList);
        resultWrap.appendChild(outDet);
      }

      latestResults.forEach(function (item) {
        const card = document.createElement("div");
        card.className =
          "card audit-item-card" +
          (item.errors.length > 0 ? " has-error" : "") +
          (!item.inJurisdiction ? " is-out" : "");

        // 顶部高风险标签与方向
        const badgeRow = document.createElement("div");
        badgeRow.className = "badge-row";
        badgeRow.appendChild(App.UI.createBadge(item.inJurisdiction ? item.direction : "辖区外", item.inJurisdiction ? "primary" : "neutral"));
        if (item.timeRange) {
          badgeRow.appendChild(App.UI.createBadge(item.timeRange, "neutral"));
        }
        if (item.isTempWork) {
          const hrs =
            item.durationMin !== null && item.durationMin > 0 && item.durationMin <= 240
              ? Math.round((item.durationMin / 60) * 10) / 10 + "h"
              : "≤4h";
          badgeRow.appendChild(App.UI.createBadge("临时(" + hrs + ")", "primary"));
        }
        item.riskTags.forEach(function (rt) {
          const b = App.UI.createBadge(rt, "danger");
          b.classList.add("audit-risk-badge");
          badgeRow.appendChild(b);
        });
        card.appendChild(badgeRow);

        // 核心审核信息：桩号 / 施工单位 / 占用车道 / 施工内容 / 现场安全员
        const coreBox = document.createElement("div");
        coreBox.className = "audit-core-box";
        coreBox.innerHTML =
          '<div><span class="audit-core-lbl">桩号：</span><strong>' +
          escapeHtml(item.stakeArea || "未填") +
          "</strong></div>" +
          '<div><span class="audit-core-lbl">施工单位：</span><strong>' +
          escapeHtml(item.unit || "未填") +
          "</strong></div>" +
          '<div><span class="audit-core-lbl">占用车道：</span><strong>' +
          escapeHtml(item.lanes || "未填") +
          (item.termType ? "（" + escapeHtml(item.termType) + "）" : "") +
          "</strong></div>" +
          '<div><span class="audit-core-lbl">施工内容：</span><strong>' +
          escapeHtml(item.content || "未填") +
          "</strong></div>" +
          '<div><span class="audit-core-lbl">现场安全员：</span><strong class="' +
          (!item.safetyOfficer ? "is-err-txt" : "") +
          '">' +
          escapeHtml(item.safetyOfficer || "未填（必填！）") +
          "</strong></div>";
        card.appendChild(coreBox);

        // 错误与格式警告
        if (item.errors.length > 0 || item.warnings.length > 0) {
          const alertList = document.createElement("div");
          alertList.className = "audit-alert-list";
          item.errors.forEach(function (e) {
            const d = document.createElement("div");
            d.className = "audit-err-line";
            d.textContent = "⛔ " + e;
            alertList.appendChild(d);
          });
          item.warnings.forEach(function (w) {
            const d = document.createElement("div");
            d.className = "audit-warn-line";
            d.textContent = "⚠ " + w;
            alertList.appendChild(d);
          });
          card.appendChild(alertList);
        }

        // 操作栏：核对布设桩号 + 智能推荐规范图
        const opsRow = document.createElement("div");
        opsRow.className = "badge-row";
        opsRow.style.marginTop = "8px";
        const layoutBtn = document.createElement("button");
        layoutBtn.type = "button";
        layoutBtn.className = "btn btn-sm btn-secondary";
        layoutBtn.textContent = "核对布设桩号";
        layoutBtn.addEventListener("click", function () {
          openLayoutCalculatorModal({
            stakeArea: item.stakeArea,
            direction: item.direction,
            lanes: item.lanes,
            termType: item.termType
          });
        });
        opsRow.appendChild(layoutBtn);

        const recImg = recommendLayoutGalleryImage(item);
        if (recImg) {
          const recBtn = document.createElement("button");
          recBtn.type = "button";
          recBtn.className = "btn btn-sm btn-outline";
          recBtn.textContent = "看推荐规范图";
          recBtn.title = recImg.title;
          recBtn.addEventListener("click", function () {
            openSingleGalleryPreview(recImg);
          });
          opsRow.appendChild(recBtn);
        }

        const detailEl = document.createElement("details");
        detailEl.className = "audit-more-details";
        const sumEl = document.createElement("summary");
        sumEl.textContent = "展开其他报备信息";
        const dBody = document.createElement("div");
        dBody.className = "text-muted";
        dBody.style.marginTop = "4px";
        dBody.textContent = [
          item.date ? "日期：" + item.date : "",
          item.termType ? "周期：" + item.termType : "",
          item.lanes ? "占用车道：" + item.lanes : "",
          item.unit ? "单位：" + item.unit : "",
          item.leader ? "负责人：" + item.leader : "",
          item.remark ? "备注：" + item.remark : ""
        ]
          .filter(Boolean)
          .join(" ｜ ");
        detailEl.appendChild(sumEl);
        detailEl.appendChild(dBody);
        opsRow.appendChild(detailEl);
        card.appendChild(opsRow);

        resultWrap.appendChild(card);
      });
    }

    // 粘贴或修改输入、辖区桩号时自动实时审核
    textarea.addEventListener("input", renderResults);
    textarea.addEventListener("change", renderResults);
    textarea.addEventListener("paste", function () {
      global.setTimeout(renderResults, 60);
    });
    jMinInput.addEventListener("input", renderResults);
    jMinInput.addEventListener("change", renderResults);
    jMaxInput.addEventListener("input", renderResults);
    jMaxInput.addEventListener("change", renderResults);
    renderResults();

    const footer = document.createDocumentFragment();
    const copyFeedbackBtn = document.createElement("button");
    copyFeedbackBtn.type = "button";
    copyFeedbackBtn.className = "btn btn-secondary";
    copyFeedbackBtn.textContent = "复制审核反馈";
    copyFeedbackBtn.addEventListener("click", function () {
      const inJur = latestResults.filter(function (x) { return x.inJurisdiction; });
      if (inJur.length === 0) {
        App.UI.showToast("请先粘贴并审核报备数据", "warning");
        return;
      }
      const lines = ["【中班施工计划审核意见】"];
      const issueLines = [];
      inJur.forEach(function (it, idx) {
        const problems = it.errors.concat(it.warnings);
        if (problems.length > 0) {
          issueLines.push(idx + 1 + ". " + it.stakeArea + "（" + it.direction + "）：" + problems.join("；"));
        }
      });
      if (issueLines.length > 0) {
        lines.push("以下 " + issueLines.length + " 处需核实/补充：");
        issueLines.forEach(function (l) { lines.push(l); });
      } else {
        lines.push("本次审核 " + inJur.length + " 处施工点，安全员、桩号、施工内容及同向间距（常规≥5km/抢修≥3km）均符合要求。");
      }
      const highRisks = inJur.filter(function (x) { return x.riskTags.length > 0; });
      if (highRisks.length > 0) {
        lines.push("重点关注高风险项：");
        highRisks.forEach(function (hr) {
          lines.push("• " + hr.stakeArea + "（" + hr.direction + "）[" + hr.riskTags.join(" / ") + "]");
        });
      }
      App.Utils.copyText(lines.join("\n")).then(function (ok) {
        App.UI.showToast(ok ? "已复制审核意见，可直接发施工群" : "复制失败", ok ? "success" : "error");
      });
    });

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn btn-primary";
    importBtn.textContent = "一键导入施工检查";
    importBtn.addEventListener("click", function () {
      const inJur = latestResults.filter(function (x) { return x.inJurisdiction; });
      if (inJur.length === 0) {
        App.UI.showToast("暂无本辖区施工点可导入", "warning");
        return;
      }
      const data = App.getData();
      if (!Array.isArray(data.constructionSites)) {
        data.constructionSites = [];
      }
      const now = Date.now();
      let added = 0;
      inJur.forEach(function (it) {
        const exists = data.constructionSites.some(function (ex) {
          return ex && ex.status !== "已结束" && ex.stake === it.stakeArea && ex.title === it.content;
        });
        if (exists) return;
        data.constructionSites.unshift({
          id: App.Utils.generateId("csite"),
          stake: it.stakeArea,
          direction: it.direction,
          title: it.content,
          schedule: [it.date, it.timeRange].filter(Boolean).join(" "),
          contractor: [it.unit, it.safetyOfficer ? "安全员:" + it.safetyOfficer : ""].filter(Boolean).join(" "),
          lanes: it.lanes || "",
          termType: it.termType || "",
          isLongTerm: Boolean(it.isLongTerm),
          status: "在施",
          entryStatus: "未进场",
          exitStatus: "未撤场",
          lastCheckedAt: "",
          lastCheckShiftDate: "",
          lastCheckShiftKey: "",
          lastCheckResult: "",
          countedShiftTokens: [],
          countedExitShiftTokens: [],
          rectifyLogs: [],
          createdAt: now,
          updatedAt: now
        });
        added += 1;
      });
      App.commitData();
      close();
      App.UI.showToast("已将 " + added + " 处施工点导入「施工检查」待早班核查", "success");
    });

    footer.appendChild(copyFeedbackBtn);
    footer.appendChild(importBtn);

    var close = App.UI.openModal({
      title: "中班施工计划审核助手",
      bodyEl: body,
      footerEl: footer
    });
  }

  function escapeHtml(str) {
    return App.Utils && typeof App.Utils.escapeHtml === "function" ? App.Utils.escapeHtml(str) : String(str || "");
  }

  App.Modules = App.Modules || {};
  App.Modules["construction-audit"] = {
    parseExcelRows: parseExcelRows,
    auditConstructionItems: auditConstructionItems,
    calcLayoutPlan: calcLayoutPlan,
    detectLayoutSchemeKey: detectLayoutSchemeKey,
    recommendLayoutGalleryImage: recommendLayoutGalleryImage,
    LAYOUT_SCHEMES: LAYOUT_SCHEMES,
    openAuditModal: openAuditModal,
    openLayoutCalculatorModal: openLayoutCalculatorModal,
    openLayoutGalleryModal: openLayoutGalleryModal,
    LAYOUT_GALLERY_IMAGES: LAYOUT_GALLERY_IMAGES
  };
})(window);
