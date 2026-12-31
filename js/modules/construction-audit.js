(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const RANGE_STORAGE_KEY = "luzheng_audit_jurisdiction_v1";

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
   * 保留原始方向，已配置的别名显示为项目定义的名称。
   * @param {string} raw - 原始方向文本
   * @returns {string} 方向显示名称
   */
  function normalizeAuditDirection(raw) {
    const s = String(raw || "").trim();
    const dir = App.ProjectConfig && App.ProjectConfig.resolveConstructionDirection(s);
    return dir ? dir.label : s;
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
      speedLimit: 120,
      tunnelSpeedLimit: 100,
      gapNormalKm: 5,
      gapEmergencyKm: 3
    };
  }

  function getActiveAuditScope(scopeOverride) {
    if (scopeOverride && scopeOverride.projectId && scopeOverride.squadId) {
      return {
        orgId: String(scopeOverride.orgId || "org_default"),
        projectId: String(scopeOverride.projectId),
        projectName: String(scopeOverride.projectName || ""),
        squadId: String(scopeOverride.squadId),
        squadName: String(scopeOverride.squadName || scopeOverride.squadId),
        activeSquad: scopeOverride.activeSquad || null,
        config: scopeOverride.config,
        scopeKey: String(scopeOverride.projectId) + "::" + String(scopeOverride.squadId)
      };
    }
    if (App.ProjectConfig && typeof App.ProjectConfig.getActiveProjectContext === "function") {
      const ctx = App.ProjectConfig.getActiveProjectContext();
      return {
        orgId: String(ctx.orgId || "org_default"),
        projectId: String(ctx.projectId || "proj_default"),
        projectName: String(ctx.projectName || ""),
        squadId: String(ctx.activeSquadId || "squad_default"),
        squadName: String(ctx.activeSquadName || ctx.activeSquadId || "默认中队"),
        activeSquad: ctx.activeSquad || null,
        config: ctx.config,
        scopeKey: String(ctx.projectId || "proj_default") + "::" + String(ctx.activeSquadId || "squad_default")
      };
    }
    return {
      orgId: "org_default",
      projectId: "proj_default",
      projectName: "",
      squadId: "squad_default",
      squadName: "默认中队",
      activeSquad: null,
      scopeKey: "proj_default::squad_default"
    };
  }

  function getScopedStorageKey(baseKey, scopeOverride) {
    return baseKey + "::" + getActiveAuditScope(scopeOverride).scopeKey;
  }

  function resolveAuditLine(lineCode, stake, scope) {
    const project = App.ProjectConfig;
    return project ? project.resolveConstructionLine(lineCode, stake, scope.config) : String(lineCode || "").trim().toUpperCase();
  }

  function buildJurisdictionOverride(min, max, line, scope) {
    const start = parseStakeKm(min);
    const end = parseStakeKm(max);
    const lineCode = resolveAuditLine(line, "", scope);
    if (start === null || end === null || !lineCode) return null;
    return { min: min, max: max, lineCode: lineCode, segments: [{
      lineCode: lineCode, startM: Math.round(Math.min(start, end) * 1000),
      endM: Math.round(Math.max(start, end) * 1000)
    }] };
  }

  // 旧键曾由每次渲染自动写入，无法区分人工覆盖和自动兜底。
  function getJurisdictionOverrideKey(scope) {
    return RANGE_STORAGE_KEY + "::manual::" + JSON.stringify([scope.orgId, scope.projectId, scope.squadId]);
  }

  /** 读取当前作用域的明确人工覆盖或配置中的各独立区段。 */
  function loadJurisdiction(scopeOverride) {
    const scope = getActiveAuditScope(scopeOverride);
    try {
      const raw = global.localStorage && global.localStorage.getItem(getJurisdictionOverrideKey(scope));
      const saved = raw && JSON.parse(raw);
      const override = saved && buildJurisdictionOverride(saved.min, saved.max, saved.lineCode, scope);
      if (override) return Object.assign({ scope: scope, source: "scoped", missing: false }, override);
    } catch (_) {}

    const configured = scope.activeSquad && scope.activeSquad.segments;
    const segments = (Array.isArray(configured) ? configured : []).reduce(function (out, segment) {
      if (!segment || !Number.isFinite(segment.startM) || !Number.isFinite(segment.endM)) return out;
      const lineCode = resolveAuditLine(segment.lineCode, "", scope);
      if (lineCode) out.push({ lineCode: lineCode, startM: Math.min(segment.startM, segment.endM),
        endM: Math.max(segment.startM, segment.endM) });
      return out;
    }, []);
    return { min: "", max: "", lineCode: "", segments: segments, scope: scope,
      missing: !segments.length, source: segments.length ? "project_segments" : "missing" };
  }

  function saveJurisdiction(override, scope) {
    try {
      if (!global.localStorage) return false;
      const key = getJurisdictionOverrideKey(scope);
      if (override) global.localStorage.setItem(key, JSON.stringify({
        min: override.min, max: override.max, lineCode: override.lineCode
      }));
      else global.localStorage.removeItem(key);
      return true;
    } catch (_) { return false; }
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
        remark: remark,
        lineCode: cols[19] || ""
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
    const o = opts || {};
    const scope = getActiveAuditScope(o.scope);
    const project = App.ProjectConfig;
    const jurisdiction = o.jurisdiction || ((o.minStake || o.maxStake)
      ? buildJurisdictionOverride(o.minStake, o.maxStake, o.lineCode, scope)
      : loadJurisdiction(scope));
    const segments = jurisdiction ? jurisdiction.segments : [];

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

      const lineCode = resolveAuditLine(it.lineCode, it.stakeArea, scope);
      const direction = project && project.resolveConstructionDirection(it.rawDirection || it.direction, scope.config);
      let inJurisdiction = null;
      if (lineCode && it.range && Number.isFinite(it.range.minKm) &&
          Number.isFinite(it.range.maxKm) && segments.length) {
        const minM = Math.round(it.range.minKm * 1000);
        const maxM = Math.round(it.range.maxKm * 1000);
        const onLine = segments.filter(function (segment) { return segment.lineCode === lineCode; });
        const inside = onLine.some(function (segment) { return minM >= segment.startM && maxM <= segment.endM; });
        const overlaps = onLine.some(function (segment) { return maxM >= segment.startM && minM <= segment.endM; });
        if (inside) inJurisdiction = true;
        else if (!overlaps) inJurisdiction = false;
      }
      if (inJurisdiction === null) warnings.push("辖区待核实");

      return Object.assign({}, it, {
        isEmergencyRepair: isEmergencyRepair,
        isTempWork: isTempWork,
        isLongTerm: isLongTerm,
        durationMin: durationMin,
        inJurisdiction: inJurisdiction,
        lineCode: lineCode,
        direction: direction ? direction.label : it.direction,
        directionCode: direction ? direction.code : "",
        bothDirections: Boolean(direction && direction.both),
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
        if (!b.range || !b.inJurisdiction || a.lineCode !== b.lineCode) continue;
        if (/移动/.test(b.termType) && b.range.maxKm - b.range.minKm > 15) continue;

        // 判断是否同方向（含双向）
        const sameDir = a.directionCode && b.directionCode &&
          (a.directionCode === b.directionCode || a.bothDirections || b.bothDirections);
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
        if (project && !project.matchesScope(s, scope)) return;
        if (resolveAuditLine(s.lineCode, s.stake, scope) !== a.lineCode) return;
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
        const bDir = project && (project.resolveConstructionDirection(s.directionCode, scope.config) ||
          project.resolveConstructionDirection(s.direction, scope.config));
        const sameDir = a.directionCode && bDir &&
          (a.directionCode === bDir.code || a.bothDirections || bDir.both);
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

  // ==================== 智能风险预警引擎与配置/人工复核存储 ====================
  const RISK_CONFIG_STORAGE_KEY = "luzheng_audit_risk_config_v1";
  const MANUAL_OVERRIDE_STORAGE_KEY = "luzheng_audit_manual_overrides_v1";

  const DEFAULT_RISK_RULES_CONFIG = {
    version: 1,
    updatedAt: "",
    nightStart: "22:00",
    nightEnd: "06:00",
    nearDistKm: 2,
    midDistKm: 5,
    specialBufferKm: 0.3,
    enabledRules: {
      traffic: true,
      specialArea: true,
      night: true,
      timeConflict: true,
      nearDistance: true,
      trafficOverlay: true,
      nightCluster: true,
      missingDocs: true
    },
    changeLog: []
  };

  const RISK_RULE_DEFINITIONS = [
    { id: "traffic", name: "交通组织风险", desc: "识别占用行车道、封闭车道、借道通行、单幅双向、交通导改、多车道同时占用及资料待核实" },
    { id: "specialArea", name: "特殊区域风险", desc: "基于真实桩号库匹配桥梁、隧道、洞口、互通立交、匝道、弯道及视距不良路段" },
    { id: "night", name: "夜间施工风险", desc: "基于可配置夜间时段精确计算交集（支持跨午夜、昼转夜、夜转昼与多时段）" },
    { id: "timeConflict", name: "时间冲突检测", desc: "两两比较同日施工时间重叠并区分同向/异向" },
    { id: "nearDistance", name: "施工距离过近", desc: "同路线同方向桩号区间距离检测（默认 ≤2km 重点提醒，2–5km 一般提醒）" },
    { id: "trafficOverlay", name: "交通组织叠加", desc: "检测同方向同时占道、连续封闭或叠加导改风险" },
    { id: "nightCluster", name: "夜间施工集中", desc: "检测同路段或相邻路段多项夜间同时施工" },
    { id: "missingDocs", name: "资料待核实", desc: "方案/安全员/审批信息缺失独立标记待核实，不直接认定为现场违规" }
  ];

  function loadRiskConfig(scopeOverride) {
    const scope = getActiveAuditScope(scopeOverride);
    const scopedKey = getScopedStorageKey(RISK_CONFIG_STORAGE_KEY, scope);
    try {
      const rawScoped = global.localStorage && global.localStorage.getItem(scopedKey);
      const raw = rawScoped || (global.localStorage && global.localStorage.getItem(RISK_CONFIG_STORAGE_KEY));
      if (!raw) {
        return Object.assign({}, DEFAULT_RISK_RULES_CONFIG, {
          enabledRules: Object.assign({}, DEFAULT_RISK_RULES_CONFIG.enabledRules),
          changeLog: [],
          missingConfig: true,
          scopeKey: scope.scopeKey,
          scopeLabel: (scope.projectName ? scope.projectName + " / " : "") + scope.squadName
        });
      }
      const parsed = JSON.parse(raw);
      return Object.assign({}, DEFAULT_RISK_RULES_CONFIG, parsed, {
        enabledRules: Object.assign({}, DEFAULT_RISK_RULES_CONFIG.enabledRules, (parsed && parsed.enabledRules) || {}),
        changeLog: Array.isArray(parsed && parsed.changeLog) ? parsed.changeLog.slice(0, 30) : [],
        missingConfig: !rawScoped,
        scopeKey: scope.scopeKey,
        scopeLabel: (scope.projectName ? scope.projectName + " / " : "") + scope.squadName
      });
    } catch (_) {
      return Object.assign({}, DEFAULT_RISK_RULES_CONFIG, {
        enabledRules: Object.assign({}, DEFAULT_RISK_RULES_CONFIG.enabledRules),
        changeLog: [],
        missingConfig: true,
        scopeKey: scope.scopeKey,
        scopeLabel: (scope.projectName ? scope.projectName + " / " : "") + scope.squadName
      });
    }
  }

  function saveRiskConfig(cfg, reason, scopeOverride) {
    const scope = getActiveAuditScope(scopeOverride);
    const scopedKey = getScopedStorageKey(RISK_CONFIG_STORAGE_KEY, scope);
    const prev = loadRiskConfig(scope);
    const nextVersion = (Number(prev.version) || 1) + 1;
    const nowStr = new Date().toLocaleString("zh-CN", { hour12: false });
    const entry = {
      version: nextVersion,
      at: nowStr,
      reason: String(reason || "调整风险规则配置").trim()
    };
    const next = Object.assign({}, prev, cfg, {
      version: nextVersion,
      updatedAt: nowStr,
      scopeKey: scope.scopeKey,
      missingConfig: false,
      enabledRules: Object.assign({}, DEFAULT_RISK_RULES_CONFIG.enabledRules, (cfg && cfg.enabledRules) || prev.enabledRules),
      changeLog: [entry].concat(Array.isArray(prev.changeLog) ? prev.changeLog : []).slice(0, 30)
    });
    try {
      global.localStorage && global.localStorage.setItem(scopedKey, JSON.stringify(next));
    } catch (_) {}
    return next;
  }

  function loadManualOverrides(scopeOverride) {
    try {
      const scopedKey = getScopedStorageKey(MANUAL_OVERRIDE_STORAGE_KEY, scopeOverride);
      const raw = (global.localStorage && global.localStorage.getItem(scopedKey)) || (global.localStorage && global.localStorage.getItem(MANUAL_OVERRIDE_STORAGE_KEY));
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (_) {
      return {};
    }
  }

  function saveManualOverride(itemKey, patch, auditMeta, scopeOverride) {
    const store = loadManualOverrides(scopeOverride);
    const prev = store[itemKey] || {
      addedTags: [],
      removedTags: [],
      customReminders: [],
      reviewStatus: "pending",
      reviewNote: "",
      history: []
    };
    const next = Object.assign({}, prev, patch);
    const nowStr = new Date().toLocaleString("zh-CN", { hour12: false });
    const rec = {
      operator: (auditMeta && auditMeta.operator) || "当前值班员",
      at: nowStr,
      beforeLevel: (auditMeta && auditMeta.beforeLevel) || "",
      afterLevel: (auditMeta && auditMeta.afterLevel) || "",
      reason: (auditMeta && auditMeta.reason) || "人工调整"
    };
    next.history = [rec].concat(Array.isArray(prev.history) ? prev.history : []).slice(0, 20);
    store[itemKey] = next;
    try {
      const scopedKey = getScopedStorageKey(MANUAL_OVERRIDE_STORAGE_KEY, scopeOverride);
      global.localStorage && global.localStorage.setItem(scopedKey, JSON.stringify(store));
    } catch (_) {}
    return next;
  }

  function getItemStableKey(it) {
    return [it && it.date, it && it.stakeArea, it && it.direction, it && it.content].map(function (v) {
      return String(v || "").trim();
    }).join("|");
  }

  function hhmmToMin(str, fallback) {
    const m = String(str || "").trim().match(/^(\d{1,2})\s*[:：]\s*(\d{1,2})$/);
    if (!m) return fallback;
    const h = Number(m[1]);
    const mm = Number(m[2]);
    if (!Number.isFinite(h) || !Number.isFinite(mm) || h < 0 || h > 24 || mm < 0 || mm > 59) return fallback;
    return h * 60 + mm;
  }

  function minToHHMM(min) {
    const m = ((Math.round(min) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    return hh + ":" + mm;
  }

  function formatDurationCn(minutes) {
    if (!Number.isFinite(minutes) || minutes <= 0) return "0分钟";
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    if (h > 0 && m > 0) return h + "小时" + m + "分钟";
    if (h > 0) return h + "小时";
    return m + "分钟";
  }

  function parseMultiTimeIntervals(rawTimeRange) {
    const text = String(rawTimeRange || "").replace(/：/g, ":").replace(/[–—~至到]/g, "-");
    const parts = text.split(/[、,，;；\n]+/);
    const intervals = [];
    parts.forEach(function (part) {
      const m = part.match(/(\d{1,2}:\d{2})\s*-\s*(?:次日)?\s*(\d{1,2}:\d{2})/);
      if (!m) return;
      const s = hhmmToMin(m[1], null);
      let e = hhmmToMin(m[2], null);
      if (s === null || e === null) return;
      const crossMidnight = /次日/.test(part) || e <= s;
      if (crossMidnight) e += 1440;
      intervals.push({ startMin: s, endMin: e, crossMidnight: crossMidnight, label: m[1] + "—" + m[2] });
    });
    return intervals;
  }

  function calcNightOverlapMinutes(intervals, nightStartStr, nightEndStr) {
    const ns = hhmmToMin(nightStartStr, 22 * 60);
    const ne = hhmmToMin(nightEndStr, 6 * 60);
    const nightWins = [];
    if (ns >= ne) {
      nightWins.push([0, ne]);
      nightWins.push([ns, 1440 + ne]);
      nightWins.push([1440 + ns, 2880]);
    } else {
      nightWins.push([ns, ne]);
      nightWins.push([1440 + ns, 1440 + ne]);
    }
    let total = 0;
    (intervals || []).forEach(function (iv) {
      nightWins.forEach(function (nw) {
        const s = Math.max(iv.startMin, nw[0]);
        const e = Math.min(iv.endMin, nw[1]);
        if (e > s) total += (e - s);
      });
    });
    return total;
  }

  function calcIntervalOverlap(intervalsA, intervalsB) {
    let bestMin = 0;
    let bestWin = "";
    (intervalsA || []).forEach(function (a) {
      (intervalsB || []).forEach(function (b) {
        [0, 1440, -1440].forEach(function (shift) {
          const s = Math.max(a.startMin, b.startMin + shift);
          const e = Math.min(a.endMin, b.endMin + shift);
          if (e > s && (e - s) > bestMin) {
            bestMin = e - s;
            bestWin = minToHHMM(s) + "—" + minToHHMM(e);
          }
        });
      });
    });
    return { minutes: bestMin, windowText: bestWin };
  }

  function calcStakeGapKm(rangeA, rangeB) {
    if (!rangeA || !rangeB) return null;
    if (rangeA.maxKm < rangeB.minKm) return Math.round((rangeB.minKm - rangeA.maxKm) * 100) / 100;
    if (rangeB.maxKm < rangeA.minKm) return Math.round((rangeA.minKm - rangeB.maxKm) * 100) / 100;
    return 0;
  }

  function getSpecialAreaLibrary() {
    const out = [];
    const lib = App.Data && App.Data.StakeLibrary && App.Data.StakeLibrary.ITEMS_BY_SQUAD;
    const parseKm = App.Utils && typeof App.Utils.parseExactStake === "function" ? App.Utils.parseExactStake : parseStakeKm;
    if (lib) {
      ["squad1", "squad2", "squad3"].forEach(function (sqKey) {
        (lib[sqKey] || []).forEach(function (item) {
          if (!item || !item.category) return;
          if (!/隧道|桥梁|大桥|特大桥|互通|立交|匝道|弯道|视距/.test(item.category)) return;
          const sKm = parseKm(item.stake);
          const eKm = item.endStake ? parseKm(item.endStake) : sKm;
          if (sKm === null) return;
          out.push({
            name: item.name,
            category: item.category,
            minKm: Math.min(sKm, eKm !== null ? eKm : sKm),
            maxKm: Math.max(sKm, eKm !== null ? eKm : sKm)
          });
        });
      });
    }
    return out;
  }

  function evaluateRiskIntelligence(rawItems, opts) {
    const o = opts || {};
    const cfg = o.riskConfig || loadRiskConfig(o.scope);
    const overrides = o.manualOverrides || loadManualOverrides();
    const en = cfg.enabledRules || {};
    const specialLib = getSpecialAreaLibrary();
    const baseItems = auditConstructionItems(rawItems, o);

    const enriched = baseItems.map(function (it, idx) {
      const key = getItemStableKey(it);
      const ov = overrides[key] || null;
      const intervals = parseMultiTimeIntervals(it.timeRange);
      const laneText = String(it.lanes || "");
      const combinedText = [it.lanes, it.content, it.remark, it.termType].join(" ");
      const autoTags = [];
      const reminders = [];
      const reasons = [];
      let needsVerification = it.inJurisdiction === null;
      let isNightWork = false;
      let isCrossMidnight = false;
      let isMajorTraffic = false;
      let isSpecialArea = false;

      function addTag(t) {
        if (t && autoTags.indexOf(t) === -1) autoTags.push(t);
      }
      function addReminder(cat, text) {
        if (!reminders.some(function (r) { return r.cat === cat && r.text === text; })) {
          reminders.push({ cat: cat, text: text });
        }
      }

      if (en.traffic !== false) {
        const isClosure = /封闭|封道|半幅封闭|全幅封闭|中断交通/.test(combinedText);
        const isBorrow = /借道|单幅双向|双向通行|交通导改|导改/.test(combinedText);
        const occLaneCnt = (laneText.match(/超车道|第一车道|第1车道|主车道|第二车道|第2车道|慢车道|第三车道|第3车道|第四车道|第4车道|行车道/g) || []).length;
        const isMulti = /超、主|超\/主|主、慢|双车道|多车道|两车道/.test(laneText) || occLaneCnt >= 2;
        const isLaneOcc = /占道|占用|行车道|超车道|主车道|慢车道|第[一二三四1-4]车道/.test(laneText);

        if (isClosure) {
          addTag("封闭车道");
          isMajorTraffic = true;
          reasons.push("涉及封闭车道");
          addReminder("交通组织", "核实封闭范围、车辆绕行路线及现场交通组织方案。");
        }
        if (isBorrow) {
          addTag(/导改/.test(combinedText) ? "交通导改" : "借道通行");
          isMajorTraffic = true;
          reasons.push("涉及借道/交通导改");
          addReminder("交通组织", "核实借道/导改范围及对向交通安全组织措施。");
        }
        if (isMulti) {
          addTag("多车道占用");
          isMajorTraffic = true;
          reasons.push("同时占用多条行车道");
          addReminder("交通组织", "核实多车道占用后的保通能力及上游渐变区布设长度。");
        }
        if (isLaneOcc) {
          addTag("占用行车道");
          addReminder("交通组织", "核实车道占用范围、交通组织方案及安全警示设施。");
        }
        if (/超车道|第1车道|第一车道/.test(laneText)) {
          addTag("占用超车道");
        }
      }

      const hitAreas = [];
      if (en.specialArea !== false && it.range) {
        const buf = Number(cfg.specialBufferKm);
        const bufKm = Number.isFinite(buf) ? buf : 0.3;
        specialLib.forEach(function (area) {
          if (it.range.minKm - bufKm <= area.maxKm && it.range.maxKm + bufKm >= area.minKm) {
            hitAreas.push(area);
          }
        });
        if (hitAreas.length > 0) {
          isSpecialArea = true;
          const cats = [];
          hitAreas.forEach(function (a) {
            if (cats.indexOf(a.category) === -1) cats.push(a.category);
          });
          cats.forEach(function (c) { addTag("特殊区域·" + c); });
          const areaNames = hitAreas.slice(0, 3).map(function (a) { return a.name; }).join("、");
          reasons.push("真实桩号命中特殊区域（" + areaNames + "）");
          addReminder("特殊区域", "命中 " + areaNames + "，请核实特殊路段施工组织与专项安全防护措施。");
        }
      }

      const nightMin = calcNightOverlapMinutes(intervals, cfg.nightStart, cfg.nightEnd);
      isCrossMidnight = intervals.some(function (iv) { return iv.crossMidnight; });
      if (en.night !== false && nightMin > 0) {
        isNightWork = true;
        addTag(isCrossMidnight ? "跨午夜施工" : "夜间施工");
        reasons.push("夜间时段作业 " + formatDurationCn(nightMin));
        addReminder("夜间施工", "夜间作业约 " + formatDurationCn(nightMin) + "：核实夜间照明、警示灯与反光设施、夜间管理人员、恶劣天气应对及交通组织。");
      }

      if (en.missingDocs !== false) {
        const missList = [];
        if (!it.safetyOfficer || !String(it.safetyOfficer).trim()) missList.push("现场安全员及电话");
        if (!it.stakeArea || !String(it.stakeArea).trim()) missList.push("起止桩号");
        if (!it.direction || it.direction === "待确认方向") missList.push("行驶方向");
        if (!laneText.trim()) missList.push("占道方式");
        if (!it.timeRange || intervals.length === 0) missList.push("有效作业时段");
        if (isMajorTraffic && !/方案|同意|交通组织|审批/.test([it.approval, it.remark].join(" "))) {
          missList.push("交通组织方案/审批备注");
        }
        if (missList.length > 0) {
          needsVerification = true;
          addTag("资料待核实");
          addReminder("资料待核实", "缺少/待确认：" + missList.join("、") + "（资料缺失不等同于现场未落实措施）。");
        }
      }

      (it.riskTags || []).forEach(addTag);

      return Object.assign({}, it, {
        _key: key,
        _domId: "audit-card-" + idx,
        intervals: intervals,
        isNightWork: isNightWork,
        isCrossMidnight: isCrossMidnight,
        isMajorTraffic: isMajorTraffic,
        isSpecialArea: isSpecialArea,
        hitSpecialAreas: hitAreas,
        needsVerification: needsVerification,
        hasTimeConflict: false,
        hasNearDistance: false,
        hasTrafficOverlay: false,
        hasNightCluster: false,
        autoTags: autoTags,
        reminders: reminders,
        reasons: reasons,
        manualOverride: ov,
        reviewStatus: (ov && ov.reviewStatus) || "pending"
      });
    });

    const correlations = [];
    const nearKm = Number(cfg.nearDistKm) || 2;
    const midKm = Number(cfg.midDistKm) || 5;

    for (let i = 0; i < enriched.length; i += 1) {
      const a = enriched[i];
      for (let j = i + 1; j < enriched.length; j += 1) {
        const b = enriched[j];
        if (!a.inJurisdiction || !b.inJurisdiction || a.lineCode !== b.lineCode) continue;
        if (!a.directionCode || !b.directionCode) continue;
        const sameDir = a.directionCode === b.directionCode || a.bothDirections || b.bothDirections;
        const overlap = calcIntervalOverlap(a.intervals, b.intervals);
        const gapKm = calcStakeGapKm(a.range, b.range);
        const triggers = [];
        const details = [];

        if (en.timeConflict !== false && overlap.minutes > 0) {
          if (sameDir) {
            triggers.push("time_conflict");
            details.push("两项同向施工存在 " + formatDurationCn(overlap.minutes) + " 时间重叠（" + overlap.windowText + "）");
          } else {
            triggers.push("time_overlap_diff_dir");
            details.push("异向施工时间重叠 " + formatDurationCn(overlap.minutes) + "（" + overlap.windowText + "），通常影响较小");
          }
        }

        if (en.nearDistance !== false && sameDir && gapKm !== null && gapKm <= midKm) {
          triggers.push("near_distance");
          details.push(
            gapKm === 0
              ? "施工桩号区间重叠"
              : ("两处施工相距约 " + gapKm + " km（" + (gapKm <= nearKm ? "重点提醒 ≤" + nearKm + "km" : "一般提醒 ≤" + midKm + "km") + "）")
          );
        }

        if (en.trafficOverlay !== false && sameDir && overlap.minutes > 0 && gapKm !== null && gapKm <= midKm && (a.isMajorTraffic || b.isMajorTraffic || (/占道|车道/.test(a.lanes) && /占道|车道/.test(b.lanes)))) {
          triggers.push("traffic_overlay");
          details.push("同方向重叠时段内存在占道/交通组织叠加影响");
        }

        if (en.nightCluster !== false && a.isNightWork && b.isNightWork && overlap.minutes > 0 && (gapKm === null || gapKm <= midKm)) {
          triggers.push("night_cluster");
          details.push("夜间施工集中：请核实照明、警示与现场人员安排是否相互影响");
        }

        const significantTriggers = triggers.filter(function (t) { return t !== "time_overlap_diff_dir"; });
        if (significantTriggers.length === 0) continue;

        const isSevere = significantTriggers.indexOf("traffic_overlay") !== -1 ||
          (significantTriggers.indexOf("near_distance") !== -1 && gapKm !== null && gapKm <= nearKm && overlap.minutes > 0);

        correlations.push({
          id: "corr_" + i + "_" + j,
          indexA: i,
          indexB: j,
          domIdA: a._domId,
          domIdB: b._domId,
          labelA: (a.seq ? "#" + a.seq + " " : "") + (a.stakeArea || a.content || "施工A"),
          labelB: (b.seq ? "#" + b.seq + " " : "") + (b.stakeArea || b.content || "施工B"),
          direction: sameDir ? a.direction : (a.direction + " / " + b.direction),
          overlapMinutes: overlap.minutes,
          overlapWindow: overlap.windowText,
          gapKm: gapKm,
          triggers: significantTriggers,
          severity: isSevere ? "high" : "medium",
          details: details
        });

        [a, b].forEach(function (target, tidx) {
          const other = tidx === 0 ? b : a;
          const otherName = (other.stakeArea || other.content || "另一施工");
          if (significantTriggers.indexOf("time_conflict") !== -1) {
            target.hasTimeConflict = true;
            if (target.autoTags.indexOf("施工时间冲突") === -1) target.autoTags.push("施工时间冲突");
            target.reminders.push({ cat: "时间冲突", text: "与 " + otherName + " 重叠 " + formatDurationCn(overlap.minutes) + "（" + overlap.windowText + "），核实能否同时作业。" });
          }
          if (significantTriggers.indexOf("near_distance") !== -1) {
            target.hasNearDistance = true;
            if (target.autoTags.indexOf("相邻施工距离过近") === -1) target.autoTags.push("相邻施工距离过近");
            target.reminders.push({ cat: "距离过近", text: "与 " + otherName + (gapKm === 0 ? " 区间重叠" : (" 相距约 " + gapKm + "km")) + "，核实交通组织与防护是否相互影响。" });
          }
          if (significantTriggers.indexOf("traffic_overlay") !== -1) {
            target.hasTrafficOverlay = true;
            if (target.autoTags.indexOf("交通组织叠加") === -1) target.autoTags.push("交通组织叠加");
          }
          if (significantTriggers.indexOf("night_cluster") !== -1) {
            target.hasNightCluster = true;
            if (target.autoTags.indexOf("夜间施工集中") === -1) target.autoTags.push("夜间施工集中");
          }
        });
      }
    }

    enriched.forEach(function (item) {
      let autoLevel = "normal";
      if (
        item.hasTrafficOverlay ||
        (item.isMajorTraffic && item.isSpecialArea) ||
        (item.hasNearDistance && item.hasTimeConflict && item.isMajorTraffic) ||
        (item.errors && item.errors.length > 0 && item.isMajorTraffic)
      ) {
        autoLevel = "high";
      } else if (
        item.isNightWork ||
        item.isSpecialArea ||
        item.isMajorTraffic ||
        item.hasNearDistance ||
        item.hasTimeConflict ||
        (item.warnings && item.warnings.length > 0)
      ) {
        autoLevel = "medium";
      }
      item.autoRiskLevel = autoLevel;

      const ov = item.manualOverride;
      const removed = (ov && Array.isArray(ov.removedTags)) ? ov.removedTags : [];
      const added = (ov && Array.isArray(ov.addedTags)) ? ov.addedTags : [];
      const finalTags = item.autoTags.filter(function (t) { return removed.indexOf(t) === -1; });
      added.forEach(function (t) {
        if (t && finalTags.indexOf(t) === -1) finalTags.push(t);
      });
      item.riskTags = finalTags;
      item.finalRiskLevel = (ov && ov.overrideRiskLevel) ? ov.overrideRiskLevel : autoLevel;
      if (ov && Array.isArray(ov.customReminders)) {
        ov.customReminders.forEach(function (txt) {
          if (txt && txt.trim()) item.reminders.push({ cat: "人工补充", text: txt.trim() });
        });
      }
    });

    const levelOrder = { high: 0, medium: 1, normal: 2 };
    enriched.sort(function (a, b) {
      if (Boolean(a.inJurisdiction) !== Boolean(b.inJurisdiction)) return a.inJurisdiction ? -1 : 1;
      const la = levelOrder[a.finalRiskLevel] != null ? levelOrder[a.finalRiskLevel] : 2;
      const lb = levelOrder[b.finalRiskLevel] != null ? levelOrder[b.finalRiskLevel] : 2;
      return la - lb;
    });

    const summary = {
      total: enriched.length,
      inJur: enriched.filter(function (x) { return x.inJurisdiction; }).length,
      high: enriched.filter(function (x) { return x.finalRiskLevel === "high"; }).length,
      medium: enriched.filter(function (x) { return x.finalRiskLevel === "medium"; }).length,
      normal: enriched.filter(function (x) { return x.finalRiskLevel === "normal"; }).length,
      attention: enriched.filter(function (x) { return x.finalRiskLevel !== "normal" || (x.reminders && x.reminders.length > 0); }).length,
      pendingVerify: enriched.filter(function (x) { return x.needsVerification; }).length,
      pendingReview: enriched.filter(function (x) { return x.reviewStatus === "pending"; }).length,
      timeConflicts: correlations.filter(function (c) { return c.triggers.indexOf("time_conflict") !== -1; }).length,
      nearPairs: correlations.filter(function (c) { return c.triggers.indexOf("near_distance") !== -1; }).length,
      overlays: correlations.filter(function (c) { return c.triggers.indexOf("traffic_overlay") !== -1; }).length,
      nightClusters: correlations.filter(function (c) { return c.triggers.indexOf("night_cluster") !== -1; }).length
    };

    return { items: enriched, correlations: correlations, summary: summary, config: cfg };
  }

  function openRiskConfigModal(onSaved) {
    const cfg = loadRiskConfig();
    const body = document.createElement("div");
    body.className = "section-stack";

    const scopeNote = document.createElement("div");
    scopeNote.className = cfg.missingConfig ? "alert-banner" : "text-muted";
    scopeNote.style.fontSize = "12px";
    scopeNote.textContent = cfg.missingConfig
      ? ("当前作用域「" + cfg.scopeLabel + "」尚未保存独立风险规则，暂用通用默认值；保存后将按该项目/中队独立存储。")
      : ("当前作用域：" + cfg.scopeLabel + "（独立规则配置）");
    body.appendChild(scopeNote);

    const nightRow = document.createElement("div");
    nightRow.className = "form-row-2";
    const nsIn = document.createElement("input");
    nsIn.type = "text";
    nsIn.className = "form-control";
    nsIn.value = cfg.nightStart || "22:00";
    const neIn = document.createElement("input");
    neIn.type = "text";
    neIn.className = "form-control";
    neIn.value = cfg.nightEnd || "06:00";
    nightRow.appendChild(App.UI.createFormGroup("夜间开始（HH:mm）", nsIn));
    nightRow.appendChild(App.UI.createFormGroup("夜间结束（HH:mm）", neIn));
    body.appendChild(nightRow);

    const distRow = document.createElement("div");
    distRow.className = "form-row-2";
    const nearIn = document.createElement("input");
    nearIn.type = "text";
    nearIn.className = "form-control";
    nearIn.value = String(cfg.nearDistKm != null ? cfg.nearDistKm : 2);
    const midIn = document.createElement("input");
    midIn.type = "text";
    midIn.className = "form-control";
    midIn.value = String(cfg.midDistKm != null ? cfg.midDistKm : 5);
    distRow.appendChild(App.UI.createFormGroup("重点距离阈值（km）", nearIn));
    distRow.appendChild(App.UI.createFormGroup("一般距离阈值（km）", midIn));
    body.appendChild(distRow);

    const toggleWrap = document.createElement("div");
    toggleWrap.className = "audit-cfg-rules";
    const ruleChecks = {};
    RISK_RULE_DEFINITIONS.forEach(function (def) {
      const lbl = document.createElement("label");
      lbl.className = "audit-cfg-rule-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = cfg.enabledRules[def.id] !== false;
      ruleChecks[def.id] = cb;
      const span = document.createElement("span");
      span.innerHTML = "<strong>" + escapeHtml(def.name) + "</strong> <small class=\"text-muted\">" + escapeHtml(def.desc) + "</small>";
      lbl.appendChild(cb);
      lbl.appendChild(span);
      toggleWrap.appendChild(lbl);
    });
    body.appendChild(toggleWrap);

    if (cfg.changeLog && cfg.changeLog.length > 0) {
      const logDet = document.createElement("details");
      const logSum = document.createElement("summary");
      logSum.textContent = "规则变更记录（当前 v" + (cfg.version || 1) + "）";
      logDet.appendChild(logSum);
      const logList = document.createElement("div");
      logList.className = "text-muted";
      logList.style.fontSize = "12px";
      cfg.changeLog.slice(0, 8).forEach(function (c) {
        const d = document.createElement("div");
        d.textContent = "v" + c.version + " · " + c.at + " · " + c.reason;
        logList.appendChild(d);
      });
      logDet.appendChild(logList);
      body.appendChild(logDet);
    }

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "保存规则配置";
    const closeCfg = App.UI.openModal({ title: "智能风险规则设置", bodyEl: body, footerEl: saveBtn });
    saveBtn.addEventListener("click", function () {
      const nextRules = {};
      RISK_RULE_DEFINITIONS.forEach(function (def) {
        nextRules[def.id] = ruleChecks[def.id].checked;
      });
      const nearVal = parseFloat(nearIn.value);
      const midVal = parseFloat(midIn.value);
      saveRiskConfig({
        nightStart: nsIn.value.trim() || "22:00",
        nightEnd: neIn.value.trim() || "06:00",
        nearDistKm: Number.isFinite(nearVal) && nearVal >= 0 ? nearVal : 2,
        midDistKm: Number.isFinite(midVal) && midVal >= 0 ? midVal : 5,
        enabledRules: nextRules
      }, "管理员在审核助手内更新规则");
      closeCfg();
      App.UI.showToast("风险规则已保存", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  /**
   * 打开中班「施工审核助手」主弹窗：上传/粘贴 Excel 行 → 智能风险预警 / 关联分析 / 4区卡片 / 人工复核 / 一键转施工检查。
   * @returns {void}
   */
  function openAuditModal() {
    const activeScope = getActiveAuditScope();
    let jurisdiction = loadJurisdiction(activeScope);
    const rCfgInit = loadRiskConfig(activeScope);
    let latestResults = [];
    let latestIntel = null;
    let activeFilter = "all";

    const body = document.createElement("div");
    body.className = "section-stack";

    if (rCfgInit.missingConfig) {
      const cfgWarn = document.createElement("div");
      cfgWarn.className = "alert-banner";
      cfgWarn.style.fontSize = "12.5px";
      const missParts = [];
      if (rCfgInit.missingConfig) missParts.push("独立风险规则（暂用通用默认）");
      cfgWarn.textContent =
        "⚠ 当前项目/中队「" + (activeScope.projectName ? activeScope.projectName + " / " : "") + activeScope.squadName +
        "」缺少：" + missParts.join("、") + "。请在下方补填或点「规则设置」保存。";
      body.appendChild(cfgWarn);
    }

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

    const ruleCfgBtn = document.createElement("button");
    ruleCfgBtn.type = "button";
    ruleCfgBtn.className = "btn btn-sm btn-outline btn-block";
    ruleCfgBtn.textContent = "规则设置";
    ruleCfgBtn.addEventListener("click", function () {
      openRiskConfigModal(renderResults);
    });

    toolRow.appendChild(layoutToolBtn);
    toolRow.appendChild(pasteTextBtn);
    toolRow.appendChild(ruleCfgBtn);
    body.appendChild(toolRow);

    // 辖区范围微调行
    const jRow = document.createElement("div");
    jRow.className = "form-row-2";
    const jMinInput = document.createElement("input");
    jMinInput.type = "text";
    jMinInput.className = "form-control";
    jMinInput.value = jurisdiction.min;
    const jMaxInput = document.createElement("input");
    jMaxInput.type = "text";
    jMaxInput.className = "form-control";
    jMaxInput.value = jurisdiction.max;
    if (App.NumericInputs) {
      App.NumericInputs.bindStakeField(jMinInput);
      App.NumericInputs.bindStakeField(jMaxInput);
    }
    jRow.appendChild(App.UI.createFormGroup("覆盖起点桩号", jMinInput));
    jRow.appendChild(App.UI.createFormGroup("覆盖终点桩号", jMaxInput));
    body.appendChild(jRow);
    const jLineInput = document.createElement("input");
    jLineInput.type = "text";
    jLineInput.className = "form-control";
    jLineInput.value = jurisdiction.lineCode;
    jLineInput.placeholder = "多线路时必须填写线路编号";
    body.appendChild(App.UI.createFormGroup("覆盖线路", jLineInput));
    const jStatus = document.createElement("div");
    body.appendChild(jStatus);
    const jActions = document.createElement("div");
    jActions.className = "badge-row";
    const jSave = document.createElement("button");
    jSave.type = "button"; jSave.className = "btn btn-sm btn-secondary"; jSave.textContent = "保存辖区覆盖";
    const jReset = document.createElement("button");
    jReset.type = "button"; jReset.className = "btn btn-sm btn-outline"; jReset.textContent = "恢复项目辖区";
    jActions.appendChild(jSave); jActions.appendChild(jReset); body.appendChild(jActions);
    function updateJurisdiction(override) {
      const scopeNow = getActiveAuditScope();
      if (getJurisdictionOverrideKey(scopeNow) !== getJurisdictionOverrideKey(activeScope)) {
        App.UI.showToast("当前中队已切换，请重新打开施工审核", "warning");
        return;
      }
      if (!saveJurisdiction(override, activeScope)) {
        App.UI.showToast("辖区设置保存失败，请检查本地存储后重试", "error");
        return;
      }
      jurisdiction = loadJurisdiction(activeScope);
      if (!override) { jMinInput.value = ""; jMaxInput.value = ""; jLineInput.value = ""; }
      renderResults();
    }
    jSave.addEventListener("click", function () {
      const override = buildJurisdictionOverride(jMinInput.value.trim(), jMaxInput.value.trim(), jLineInput.value, activeScope);
      if (!override) { App.UI.showToast("请填写有效的线路及起止桩号", "warning"); return; }
      updateJurisdiction(override);
    });
    jReset.addEventListener("click", function () { updateJurisdiction(null); });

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
        const cols = new Array(20).fill("");
        cols[0] = String(seq);
        cols[1] = tsvCell(datePart);
        cols[2] = tsvCell(timePart);
        cols[4] = tsvCell(r.unit);
        cols[9] = tsvCell(r.stake);
        cols[10] = tsvCell(r.direction);
        cols[11] = tsvCell(r.lanes);
        cols[13] = tsvCell(officer);
        cols[16] = tsvCell(r.title);
        cols[19] = tsvCell(r.lineCode);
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
      const cfg = activeScope.config || {};
      const activeSquadId = activeScope.squadId;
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
      const outJurCount = latestResults.filter(function (x) { return x.inJurisdiction === false; }).length;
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
      jStatus.textContent = jurisdiction.missing ? "辖区待核实：当前中队未配置可用区段" :
        (jurisdiction.source === "scoped" ? "使用已保存的辖区覆盖 · " + jurisdiction.lineCode :
          "使用项目配置 · " + jurisdiction.segments.length + " 个独立区段");
      const parsed = parseExcelRows(textarea.value);
      if (parsed.length === 0) {
        latestResults = [];
        resultWrap.appendChild(App.UI.createEmptyState("暂未解析到有效施工行", "请上传 .xlsx / .xls / .csv 文件，或粘贴《广贺高速占道施工情况统计表》数据行（至少包含桩号与内容）。"));
        return;
      }

      latestIntel = evaluateRiskIntelligence(parsed, {
        scope: activeScope,
        jurisdiction: jurisdiction
      });
      latestResults = latestIntel.items;

      const sum = latestIntel.summary;
      const inJur = latestResults.filter(function (x) { return x.inJurisdiction; });
      const outJur = latestResults.filter(function (x) { return x.inJurisdiction === false; });
      const metaEl = statusBar.querySelector(".audit-upload-meta");
      if (metaEl && uploadedWorkbook) {
        metaEl.textContent =
          "已解析 " + latestResults.length + " 条 · 辖区内 " + inJur.length + " 条 · 辖区外 " + outJur.length +
          " 条 · 辖区待核实 " + (latestResults.length - inJur.length - outJur.length) + " 条 · 未识别 " + uploadedUnrecognized + " 行";
      }

      const kpiGrid = document.createElement("div");
      kpiGrid.className = "audit-kpi-grid";
      [
        { key: "all", label: "计划总数", val: sum.total, cls: "" },
        { key: "high", label: "高风险", val: sum.high, cls: "is-high" },
        { key: "medium", label: "中风险", val: sum.medium, cls: "is-med" },
        { key: "attention", label: "需要注意", val: sum.attention, cls: "is-warn" },
        { key: "verify", label: "待核实", val: sum.pendingVerify, cls: "is-verify" },
        { key: "review", label: "待人工审核", val: sum.pendingReview, cls: "is-review" }
      ].forEach(function (k) {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "audit-kpi-tile " + k.cls + (activeFilter === k.key ? " is-active" : "");
        tile.innerHTML = '<div class="audit-kpi-val">' + k.val + '</div><div class="audit-kpi-lbl">' + escapeHtml(k.label) + "</div>";
        tile.addEventListener("click", function () {
          activeFilter = k.key;
          renderResults();
        });
        kpiGrid.appendChild(tile);
      });
      resultWrap.appendChild(kpiGrid);

      const chipBar = document.createElement("div");
      chipBar.className = "audit-chip-bar";
      [
        { key: "all", label: "全部施工" },
        { key: "high", label: "高风险" },
        { key: "medium", label: "中风险" },
        { key: "normal", label: "常规施工" },
        { key: "time_conflict", label: "时间冲突" },
        { key: "near", label: "距离过近" },
        { key: "night", label: "夜间施工" },
        { key: "verify", label: "待核实" }
      ].forEach(function (ch) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "audit-filter-chip" + (activeFilter === ch.key ? " is-active" : "");
        b.textContent = ch.label;
        b.addEventListener("click", function () {
          activeFilter = ch.key;
          renderResults();
        });
        chipBar.appendChild(b);
      });
      resultWrap.appendChild(chipBar);

      if (latestIntel.correlations.length > 0) {
        const corrPanel = document.createElement("div");
        corrPanel.className = "audit-corr-panel";
        const corrHead = document.createElement("div");
        corrHead.className = "audit-corr-head";
        corrHead.textContent =
          "施工计划关联分析 · 时间冲突 " + sum.timeConflicts +
          " · 相邻施工 " + sum.nearPairs +
          " · 交通叠加 " + sum.overlays +
          " · 夜间集中 " + sum.nightClusters;
        corrPanel.appendChild(corrHead);

        latestIntel.correlations.forEach(function (c) {
          const row = document.createElement("div");
          row.className = "audit-corr-item " + (c.severity === "high" ? "is-high" : "is-med");
          const title = document.createElement("div");
          title.className = "audit-corr-title";
          title.textContent = "[" + (c.severity === "high" ? "重点关联" : "一般关联") + "] " + c.labelA + " ↔ " + c.labelB + "（" + c.direction + "）";
          row.appendChild(title);
          c.details.forEach(function (d) {
            const p = document.createElement("div");
            p.className = "audit-corr-desc";
            p.textContent = "• " + d;
            row.appendChild(p);
          });
          const jumpRow = document.createElement("div");
          jumpRow.className = "audit-corr-jumps";
          [
            { id: c.domIdA, txt: "定位 " + c.labelA },
            { id: c.domIdB, txt: "定位 " + c.labelB }
          ].forEach(function (jp) {
            const jb = document.createElement("button");
            jb.type = "button";
            jb.className = "btn btn-xs btn-outline";
            jb.textContent = jp.txt;
            jb.addEventListener("click", function () {
              const target = resultWrap.querySelector("#" + jp.id);
              if (target) {
                target.open = true;
                target.scrollIntoView({ behavior: "smooth", block: "center" });
                target.classList.add("is-flash");
                global.setTimeout(function () { target.classList.remove("is-flash"); }, 1400);
              }
            });
            jumpRow.appendChild(jb);
          });
          row.appendChild(jumpRow);
          corrPanel.appendChild(row);
        });
        resultWrap.appendChild(corrPanel);
      }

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

      const filtered = latestResults.filter(function (x) {
        if (activeFilter === "high") return x.finalRiskLevel === "high";
        if (activeFilter === "medium") return x.finalRiskLevel === "medium";
        if (activeFilter === "normal") return x.finalRiskLevel === "normal";
        if (activeFilter === "attention") return x.finalRiskLevel !== "normal" || (x.reminders && x.reminders.length > 0);
        if (activeFilter === "time_conflict") return x.hasTimeConflict;
        if (activeFilter === "near") return x.hasNearDistance;
        if (activeFilter === "night") return x.isNightWork;
        if (activeFilter === "verify") return x.needsVerification;
        if (activeFilter === "review") return x.reviewStatus === "pending";
        return true;
      });

      filtered.forEach(function (item) {
        const card = document.createElement("details");
        card.id = item._domId;
        card.open = item.finalRiskLevel === "high" || item.finalRiskLevel === "medium";
        card.className =
          "card audit-item-card is-level-" + item.finalRiskLevel +
          (item.errors.length > 0 ? " has-error" : "") +
          (item.inJurisdiction === false ? " is-out" : "");

        const lvlText = item.finalRiskLevel === "high" ? "高风险" : (item.finalRiskLevel === "medium" ? "中风险" : "常规");
        const summaryEl = document.createElement("summary");
        summaryEl.className = "audit-card-summary";
        summaryEl.innerHTML =
          '<span class="audit-lvl-pill is-' + item.finalRiskLevel + '">' + lvlText + "</span>" +
          '<strong class="audit-sum-stake">' + escapeHtml((item.seq ? "#" + item.seq + " " : "") + (item.stakeArea || "无桩号")) + "</strong>" +
          '<span class="audit-sum-meta">' + escapeHtml((item.direction || "待选") + (item.timeRange ? " · " + item.timeRange : "")) + "</span>";
        card.appendChild(summaryEl);

        const bodyWrap = document.createElement("div");
        bodyWrap.className = "audit-card-body";

        const coreBox = document.createElement("div");
        coreBox.className = "audit-core-box";
        coreBox.innerHTML =
          '<div><span class="audit-core-lbl">施工单位：</span><strong>' + escapeHtml(item.unit || "待核实") + "</strong></div>" +
          '<div><span class="audit-core-lbl">占用车道：</span><strong>' + escapeHtml(item.lanes || "待核实") + (item.termType ? "（" + escapeHtml(item.termType) + "）" : "") + "</strong></div>" +
          '<div><span class="audit-core-lbl">施工内容：</span><strong>' + escapeHtml(item.content || "未填") + "</strong></div>" +
          '<div><span class="audit-core-lbl">现场安全员：</span><strong class="' + (!item.safetyOfficer ? "is-err-txt" : "") + '">' + escapeHtml(item.safetyOfficer || "待核实（必填）") + "</strong></div>";
        bodyWrap.appendChild(coreBox);

        const badgeRow = document.createElement("div");
        badgeRow.className = "badge-row";
        badgeRow.style.marginTop = "8px";
        item.riskTags.forEach(function (rt) {
          const b = App.UI.createBadge(rt, item.finalRiskLevel === "high" ? "danger" : (item.finalRiskLevel === "medium" ? "warning" : "neutral"));
          b.classList.add("audit-risk-badge");
          badgeRow.appendChild(b);
        });
        bodyWrap.appendChild(badgeRow);

        if (item.reminders && item.reminders.length > 0) {
          const remBox = document.createElement("div");
          remBox.className = "audit-alert-list";
          item.reminders.forEach(function (r) {
            const d = document.createElement("div");
            d.className = r.cat === "时间冲突" || r.cat === "距离过近" ? "audit-err-line" : "audit-warn-line";
            d.textContent = "【" + r.cat + "】" + r.text;
            remBox.appendChild(d);
          });
          bodyWrap.appendChild(remBox);
        }

        const revBox = document.createElement("div");
        revBox.className = "audit-review-box";
        const revBtns = document.createElement("div");
        revBtns.className = "audit-review-btns";
        [
          { key: "verified", label: "已核实" },
          { key: "need_docs", label: "需补资料" },
          { key: "focus", label: "现场重点关注" },
          { key: "rejected", label: "暂不通过" }
        ].forEach(function (st) {
          const rb = document.createElement("button");
          rb.type = "button";
          rb.className = "audit-rev-btn" + (item.reviewStatus === st.key ? " is-active" : "");
          rb.textContent = st.label;
          rb.addEventListener("click", function () {
            saveManualOverride(item._key, { reviewStatus: st.key }, {
              beforeLevel: item.finalRiskLevel,
              afterLevel: item.finalRiskLevel,
              reason: "标记审核状态：" + st.label
            });
            renderResults();
          });
          revBtns.appendChild(rb);
        });
        revBox.appendChild(revBtns);

        const editDet = document.createElement("details");
        editDet.className = "audit-more-details";
        const editSum = document.createElement("summary");
        editSum.textContent = "人工修改标签 / 补充说明";
        editDet.appendChild(editSum);
        const editInner = document.createElement("div");
        editInner.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-top:6px;";
        const addTagIn = document.createElement("input");
        addTagIn.type = "text";
        addTagIn.className = "form-control";
        addTagIn.placeholder = "添加自定义风险标签（多个用逗号分隔）";
        const remIn = document.createElement("input");
        remIn.type = "text";
        remIn.className = "form-control";
        remIn.placeholder = "添加补充审核提醒";
        const saveOvBtn = document.createElement("button");
        saveOvBtn.type = "button";
        saveOvBtn.className = "btn btn-xs btn-primary";
        saveOvBtn.textContent = "保存人工修改";
        saveOvBtn.addEventListener("click", function () {
          const prevOv = item.manualOverride || { addedTags: [], removedTags: [], customReminders: [] };
          const newTags = addTagIn.value.split(/[,，、]+/).map(function (s) { return s.trim(); }).filter(Boolean);
          const newRem = remIn.value.trim();
          saveManualOverride(item._key, {
            addedTags: (prevOv.addedTags || []).concat(newTags),
            customReminders: (prevOv.customReminders || []).concat(newRem ? [newRem] : [])
          }, {
            beforeLevel: item.finalRiskLevel,
            afterLevel: item.finalRiskLevel,
            reason: "人工补充标签/提醒"
          });
          App.UI.showToast("已保存人工修改", "success");
          renderResults();
        });
        editInner.appendChild(addTagIn);
        editInner.appendChild(remIn);
        editInner.appendChild(saveOvBtn);
        editDet.appendChild(editInner);
        revBox.appendChild(editDet);
        bodyWrap.appendChild(revBox);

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
          recBtn.addEventListener("click", function () {
            openSingleGalleryPreview(recImg);
          });
          opsRow.appendChild(recBtn);
        }
        bodyWrap.appendChild(opsRow);

        card.appendChild(bodyWrap);
        resultWrap.appendChild(card);
      });
    }

    // 粘贴实时审核，人工辖区须明确保存。
    textarea.addEventListener("input", renderResults);
    textarea.addEventListener("change", renderResults);
    textarea.addEventListener("paste", function () {
      global.setTimeout(renderResults, 60);
    });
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
      if (getJurisdictionOverrideKey(getActiveAuditScope()) !== getJurisdictionOverrideKey(activeScope)) {
        App.UI.showToast("当前中队已切换，请重新打开施工审核", "warning");
        return;
      }
      const inJur = latestResults.filter(function (x) { return x.inJurisdiction; });
      if (inJur.length === 0) {
        App.UI.showToast("暂无本辖区施工点可导入", "warning");
        return;
      }
      const data = App.getData();
      const previous = data.constructionSites;
      const sites = Array.isArray(previous) ? previous.slice() : [];
      const now = Date.now();
      let added = 0;
      inJur.forEach(function (it) {
        const exists = sites.some(function (ex) {
          return ex && !ex.deleted && !ex.deletedAt && ex.status !== "已结束" &&
            (!App.ProjectConfig || App.ProjectConfig.matchesScope(ex, activeScope)) &&
            resolveAuditLine(ex.lineCode, ex.stake, activeScope) === it.lineCode &&
            ex.stake === it.stakeArea && ex.title === it.content;
        });
        if (exists) return;
        sites.unshift({
          id: App.Utils.generateId("csite"),
          orgId: activeScope.orgId,
          projectId: activeScope.projectId,
          squadId: activeScope.squadId,
          lineCode: it.lineCode,
          directionCode: it.directionCode,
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
      data.constructionSites = sites;
      if (!App.commitData()) {
        data.constructionSites = previous;
        return;
      }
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
    evaluateRiskIntelligence: evaluateRiskIntelligence,
    RISK_RULE_DEFINITIONS: RISK_RULE_DEFINITIONS,
    calcLayoutPlan: calcLayoutPlan,
    detectLayoutSchemeKey: detectLayoutSchemeKey,
    recommendLayoutGalleryImage: recommendLayoutGalleryImage,
    LAYOUT_SCHEMES: LAYOUT_SCHEMES,
    openAuditModal: openAuditModal,
    openLayoutCalculatorModal: openLayoutCalculatorModal,
    openLayoutGalleryModal: openLayoutGalleryModal,
    openRiskConfigModal: openRiskConfigModal,
    LAYOUT_GALLERY_IMAGES: LAYOUT_GALLERY_IMAGES
  };
})(window);
