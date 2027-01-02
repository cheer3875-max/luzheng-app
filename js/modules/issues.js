(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  const SOURCES = ["现场巡查", "会议要求", "监控转办"];
  const STATUSES = ["待处理", "跟进中", "已闭环"];

  // 新增/编辑事件弹窗中的快捷事件类型标签（动态读取 App.CustomDB，选中路面病害或路产设施默认设3天修复时限）
  const QUICK_EVENT_TYPES = ["路面病害", "路产设施", "撞障碍物", "涉路施工", "事故/清障", "逃逸"];
  function getEventTypesList() {
    return App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("issueEventTypes")
      : QUICK_EVENT_TYPES;
  }
  function getSourcesList() {
    return App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("issueSources")
      : SOURCES;
  }
  function getRespDeptsList() {
    return App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("respDepartments")
      : ["日常养护", "专项施工", "机电维护", "绿化保洁", "服务区物业", "粤运拯救", "高速交警", "综合执法"];
  }
  const THREE_DAY_TYPES = { 路面病害: true, 路产设施: true };
  const DEFECT_REPORT_TAGS = { 路面病害: true, 路产设施: true, 设施报修: true };
  const DEFECT_REPORT_KEYWORD_RE = /报修|坑槽|护栏|编织网|刺铁丝网|隔离栅|排水沟|边沟|隧道壁|瓷砖|脱落|伸缩缝|泄水孔|泄水空|标牌|路灯|照明|缺陷|受损|损坏|自然损坏|歪斜|破损|缺失|变形|松动|堵塞|请安排养护|请及时修复|请安排人员/;

  /**
   * 从微信群报修文本中智能提取 @养护经办人姓名。
   * 兼容 @赵学君、@熊汝杰、@独行陌客（李欣）及微信特殊空格 \u2005。
   * @param {string} text
   * @returns {string}
   */
  function extractRepairHandler(text) {
    const cleaned = String(text || "").replace(/[\u2005\u00A0]+/g, " ");
    if (!cleaned || cleaned.indexOf("@") === -1) {
      return "";
    }
    const re = /@([^\s@，。；：、,!！?？]+)/g;
    let m;
    while ((m = re.exec(cleaned)) !== null) {
      const token = m[1].trim();
      if (!token) continue;
      const tail = cleaned.slice(m.index + m[0].length).replace(/^\s+/, "");
      // 优先提取昵称后括号里的真实姓名，如 @独行陌客（李欣）
      const parenInToken = token.match(/[（(]([\u4e00-\u9fa5]{2,4})[）)]/);
      if (parenInToken) {
        return parenInToken[1];
      }
      const parenAfter = tail.match(/^[（(]([\u4e00-\u9fa5]{2,4})[）)]/);
      if (parenAfter) {
        return parenAfter[1];
      }
      // 去掉末尾常见的「我们报修」「麻烦处理」等口语词
      const stripped = token.replace(/(我们报修|报修|请处理|请安排|谢谢|收到)+$/g, "").trim();
      if (/^[\u4e00-\u9fa5]{2,4}$/.test(stripped)) {
        return stripped;
      }
      // 若包含 2-4 位中文前缀
      const leadCn = stripped.match(/^([\u4e00-\u9fa5]{2,4})/);
      if (leadCn) {
        return leadCn[1];
      }
    }
    return "";
  }

  /**
   * 从描述文本中提取桩号或区间桩号（兼容无 K 前缀如 2663+180 -> K2663+180）。
   * @param {string} text
   * @returns {string}
   */
  function extractStakeText(text) {
    const s = String(text || "");
    if (!s) return "";
    // 区间桩号：K2605+000至K2613+000 / K2654+945-K2655+283
    const rangeMatch = s.match(/([kK]?\d{3,4}\+\d{1,3})\s*(?:[-–—~～]|至|到)\s*([kK]?\d{3,4}\+\d{1,3})/);
    if (rangeMatch) {
      const a = /^k/i.test(rangeMatch[1]) ? rangeMatch[1].toUpperCase() : "K" + rangeMatch[1];
      const b = /^k/i.test(rangeMatch[2]) ? rangeMatch[2].toUpperCase() : "K" + rangeMatch[2];
      return a + "-" + b;
    }
    // 单桩号：K2699+110 / 2663+180
    const singleMatch = s.match(/(?:^|[^\d])([kK]?\d{3,4}\+\d{1,3})(?:[^\d]|$)/);
    if (singleMatch) {
      return /^k/i.test(singleMatch[1]) ? singleMatch[1].toUpperCase() : "K" + singleMatch[1];
    }
    return "";
  }

  /**
   * 判断当前事件标签或文本是否命中道路/交安设施缺陷报修，用于新建时智能预勾选当班统计联动。
   * @param {string[]} tags - 合并后的事件标签
   * @param {string} text - 描述与备注文本
   * @returns {boolean} 是否建议预勾选
   */
  function shouldAutoCheckDefectReport(tags, text) {
    if (
      Array.isArray(tags) &&
      tags.some(function (t) {
        return Boolean(DEFECT_REPORT_TAGS[t]);
      })
    ) {
      return true;
    }
    return DEFECT_REPORT_KEYWORD_RE.test(String(text || ""));
  }

  // 默认聚焦“未闭环”，避免历史已闭环记录与当前在办事项混排
  let activeIssuesSubTab = "events"; // "events" | "driverClaims"
  let filterStatus = "未闭环";
  let filterSource = "全部";
  let filterTag = "全部";
  let filterRoadTagId = "";
  let filterKeyStake = null; // { name, centerKm, radiusKm }

  function buildRoadTagMap() {
    const map = {};
    const rf = App.RoadFeatures;
    if (!rf || typeof rf.getTagDefs !== "function") return map;
    (rf.getTagDefs() || []).forEach(function (t) {
      if (t && t.id) map[t.id] = t;
    });
    return map;
  }

  function getEventRoadTagIds(item) {
    if (!item || typeof item !== "object") return [];
    const out = [];
    const seen = {};
    (Array.isArray(item.autoTagIds) ? item.autoTagIds : []).forEach(function (tid) {
      if (tid && !seen[tid]) { seen[tid] = true; out.push(String(tid)); }
    });
    (Array.isArray(item.manualTagIds) ? item.manualTagIds : []).forEach(function (tid) {
      if (tid && !seen[tid]) { seen[tid] = true; out.push(String(tid)); }
    });
    return out;
  }

  function getCurrentSquadIdForFeatures() {
    try {
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        const cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.squadId) return String(cfg.squadId);
        if (cfg && /一中队/.test(cfg.squadName || "")) return "squad_1";
        if (cfg && /二中队/.test(cfg.squadName || "")) return "squad_2";
      }
    } catch (_) {}
    return "squad_3";
  }

  function getCurrentShiftTeam() {
    if (typeof App.getCurrentShiftTeam === "function") {
      return App.getCurrentShiftTeam();
    }
    try {
      const val = String(global.localStorage.getItem("luzheng_last_crew_name_v1") || "").trim();
      return val || "A班";
    } catch (_) {
      return "A班";
    }
  }

  function getActiveTeamFilter() {
    return typeof App.getGlobalTeamFilter === "function" ? App.getGlobalTeamFilter() : "CURRENT";
  }

  function setActiveTeamFilter(mode) {
    if (typeof App.setGlobalTeamFilter === "function") {
      App.setGlobalTeamFilter(mode);
    }
  }
  let sortMode = "time"; // "time" | "stake_asc" | "stake_desc"
  let searchKeyword = "";
  let highlightedIssueId = null;

  /**
   * 判断事件状态是否已闭环（向后兼容历史“已销号”数据）。
   * @param {string} status - 事件状态
   * @returns {boolean} 是否已闭环
   */
  function isClosedStatus(status) {
    return status === "已闭环" || status === "已销号";
  }

  /**
   * 将事件状态规范化为展示文案（旧数据“已销号”统一显示为“已闭环”）。
   * @param {string} status - 原始状态
   * @returns {string} 规范化状态
   */
  function normalizeStatusLabel(status) {
    if (status === "已销号") {
      return "已闭环";
    }
    return status || "待处理";
  }

  /**
   * 事件描述自动分类标签规则（覆盖方向、节点、高频路政业务类型）。
   * 命中多个维度时同时打标，均未命中时兜底归入“其他事项”。
   */
  const AUTO_TAG_RULES = [
    { label: "广西方向", pattern: /广西方向|往广西|贺州方向|怀集方向|下行/ },
    { label: "广州方向", pattern: /广州方向|往广州|三水方向|肇庆方向|上行/ },
    { label: "双向", pattern: /双向|双幅/ },
    { label: "收费站", pattern: /收费站|站口|入口|出口|广场|治超|拒超|广宁站|怀集站|四会站|宾亨站|古水站/ },
    { label: "服务区", pattern: /服务区|停车区|加油站/ },
    { label: "隧道", pattern: /隧道/ },
    { label: "桥梁", pattern: /大桥|高架桥|桥梁|立交|匝道|互通/ },
    { label: "撞障碍物", pattern: /撞障碍物|障碍物|散落物|轮胎皮|铁块|木板|抛洒物|滴漏/ },
    { label: "逃逸", pattern: /逃逸|肇事逃逸|逃费|冲卡/ },
    { label: "事故/清障", pattern: /事故|追尾|碰撞|侧翻|起火|自燃|清障|拖车|故障车|坏车/ },
    { label: "路产设施", pattern: /护栏|波形梁|防眩板|立柱|标牌|隔离栅|编织网|刺铁丝网|活动式护栏|排水沟|边沟|赔补偿|路产|设施|撞坏|受损|损坏|自然损坏|栏杆|瓷砖|脱落|伸缩缝|泄水孔|泄水空/ },
    { label: "路面病害", pattern: /路面病害|病害|坑槽|裂缝|沉降|积水|塌方|滑坡|边坡|泥石流/ },
    { label: "涉路施工", pattern: /施工|占道|封路|改道|养护作业|建控区|违建/ },
    { label: "行人/动物", pattern: /行人|非机动车|摩托车|牛|狗|动物|上高速/ },
    { label: "设施报修", pattern: /报修|照明|路灯|反光|监控|情报板|机电|请安排养护|请及时修复|请安排人员/ },
    // 细分汇报统计标签（便于周报/月报按具体部位、原因、车道快速汇总）
    { label: "隔离栅/编织网", pattern: /编织网|刺铁丝网|隔离栅|铁丝网/ },
    { label: "护栏", pattern: /波形|护栏|防阻块|立柱|端头/ },
    { label: "排水设施", pattern: /排水沟|边沟|急流槽|水沟|截水沟/ },
    { label: "伸缩缝", pattern: /伸缩缝/ },
    { label: "泄水孔", pattern: /泄水孔|泄水空/ },
    { label: "隧道壁/瓷砖", pattern: /隧道壁|瓷砖|防火板|饰面砖/ },
    { label: "交安标志", pattern: /标志牌|标牌|轮廓标|百米牌|百米桩|里程碑|防眩板|防眩网|警示牌|诱导牌/ },
    { label: "声屏障/隔音屏", pattern: /声屏障|隔音屏/ },
    { label: "黄闪灯", pattern: /黄闪灯/ },
    { label: "防撞桶/防撞垫", pattern: /防撞桶|沙桶|防撞垫|水马/ },
    { label: "防坠绳/防抛网", pattern: /防坠绳|防抛网/ },
    { label: "绿化/遮挡", pattern: /树木遮挡|杂草|修剪/ },
    { label: "盖板/排水槽", pattern: /盖板|排水槽|排水通道|排水孔|锥坡/ },
    { label: "坑槽", pattern: /坑槽|拥包|隆起|裂缝/ },
    { label: "自然损坏", pattern: /自然损坏|自然老化|老化|锈蚀|腐蚀/ },
    { label: "脱落", pattern: /脱落|松动|剥落/ },
    { label: "堵塞", pattern: /堵塞|淤堵|阻塞/ },
    { label: "第一车道", pattern: /第一车道|一车道|超车道/ },
    { label: "第二车道", pattern: /第二车道|二车道/ },
    { label: "第三车道", pattern: /第三车道|三车道|慢车道/ },
    { label: "应急车道", pattern: /应急车道|紧急停车带|路肩/ }
  ];

  /**
   * 根据事件文本自动提取分类标签（方向 + 节点 + 业务类型）。
   * @param {string} text - 事件描述及备注文本
   * @returns {string[]} 去重后的分类标签数组（至少 1 个）
   */
  function extractAutoTags(text) {
    const content = String(text || "").trim();
    if (!content) {
      return [];
    }
    const tags = [];
    AUTO_TAG_RULES.forEach(function (rule) {
      if (rule.pattern.test(content) && tags.indexOf(rule.label) === -1) {
        tags.push(rule.label);
      }
    });
    return tags.length > 0 ? tags : ["其他事项"];
  }

  /**
   * 获取单条事件的分类标签（兼容历史“路产受损”与未保存 autoTags 的旧记录）。
   * @param {object} item - 事件对象
   * @returns {string[]} 分类标签数组
   */
  function getIssueAutoTags(item) {
    if (!item || typeof item !== "object") {
      return [];
    }
    if (Array.isArray(item.autoTags) && item.autoTags.length > 0) {
      const normalized = [];
      item.autoTags.forEach(function (t) {
        const mapped = t === "路产受损" ? "路产设施" : t;
        if (mapped && normalized.indexOf(mapped) === -1) {
          normalized.push(mapped);
        }
      });
      return normalized;
    }
    const combined = [item.description, item.stake, item.note].filter(Boolean).join(" ");
    return extractAutoTags(combined);
  }

  /**
   * 从事件文本（stake / description / note）中精准解析桩号数值，供按桩号升序/降序排序。
   * 支持格式：K2612+500（2612.5）、K2612+050（2612.05）、K2612.5（2612.5）、K2605（2605）、2612+500、2612.5 等。
   * @param {object | string} itemOrText - 事件对象或纯文本
   * @returns {number | null} 桩号公里数值；无法解析返回 null
   */
  function parseStakeValue(itemOrText) {
    const candidates =
      typeof itemOrText === "string"
        ? [itemOrText]
        : itemOrText && typeof itemOrText === "object"
          ? [itemOrText.stake, itemOrText.description, itemOrText.note]
          : [];

    for (let i = 0; i < candidates.length; i += 1) {
      const raw = String(candidates[i] || "").trim();
      if (!raw) {
        continue;
      }

      // 1. 优先匹配标准 K/k 桩号：K2612+500、K2612.5、K2605
      const kMatch = raw.match(/[kK]\s*(\d+(?:\.\d+)?)\s*(?:\+\s*(\d{1,4}))?/);
      if (kMatch) {
        const km = Number(kMatch[1]);
        const meters = kMatch[2] ? Number(kMatch[2]) : 0;
        if (Number.isFinite(km)) {
          return km + (Number.isFinite(meters) ? meters / 1000 : 0);
        }
      }

      // 2. 匹配不带 K 的“公里+米”形式：2612+500
      const plusMatch = raw.match(/(?:^|[^\d])(\d{1,5})\s*\+\s*(\d{1,4})(?!\d)/);
      if (plusMatch) {
        const km2 = Number(plusMatch[1]);
        const meters2 = Number(plusMatch[2]);
        if (Number.isFinite(km2) && Number.isFinite(meters2)) {
          return km2 + meters2 / 1000;
        }
      }

      // 3. 过滤日期(2026-12-23)、时间(14:30)与超长号码后，匹配带小数或 3~5 位独立桩号数字（如 2612.5、2605）
      const cleaned = raw
        .replace(/\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?/g, " ")
        .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, " ")
        .replace(/\d{6,}/g, " ");

      const decimalMatch = cleaned.match(/(?:^|[^\d.])(\d{1,5}\.\d{1,3})(?![\d.])/);
      if (decimalMatch) {
        const decVal = Number(decimalMatch[1]);
        if (Number.isFinite(decVal)) {
          return decVal;
        }
      }

      const intMatch = cleaned.match(/(?:^|[^\d])(\d{3,5})(?!\d)/);
      if (intMatch) {
        const intVal = Number(intMatch[1]);
        if (Number.isFinite(intVal)) {
          return intVal;
        }
      }
    }

    return null;
  }

  /**
   * 获取自动分类标签的展示语义色。
   * @param {string} tag - 标签名
   * @returns {"primary"|"warning"|"neutral"} 徽章颜色
   */
  function getAutoTagTone(tag) {
    if (tag === "广西方向" || tag === "广州方向" || tag === "双向") {
      return "primary";
    }
    if (tag === "逃逸" || tag === "撞障碍物" || tag === "事故/清障" || tag === "路产设施" || tag === "路面病害") {
      return "warning";
    }
    return "neutral";
  }

  /**
   * 计算“当班结束前”推荐提醒时间（按三班制取交班前 30 分钟；不足 30 分钟则取交班整点）。
   * 早班 08:00-16:00 -> 15:30；中班 16:00-24:00 -> 23:30；晚班 00:00-08:00 -> 07:30。
   * @param {Date} [nowDate=new Date()] - 参考时间
   * @returns {Date} 目标提醒时间
   */
  function getShiftEndReminderDate(nowDate) {
    const now = nowDate instanceof Date ? new Date(nowDate.getTime()) : new Date();
    const hour = now.getHours();
    const shiftEnd = new Date(now.getTime());
    shiftEnd.setMinutes(0, 0, 0);

    if (hour >= 8 && hour < 16) {
      shiftEnd.setHours(16, 0, 0, 0);
    } else if (hour >= 16) {
      shiftEnd.setDate(shiftEnd.getDate() + 1);
      shiftEnd.setHours(0, 0, 0, 0);
    } else {
      shiftEnd.setHours(8, 0, 0, 0);
    }

    const before30 = new Date(shiftEnd.getTime() - 30 * 60 * 1000);
    return before30.getTime() > now.getTime() ? before30 : shiftEnd;
  }

  /**
   * 计算当前时间加 N 天后的目标日期（用于路面病害/路产设施默认 3 天修复时限）。
   * @param {number} [days=3] - 偏移天数
   * @param {Date} [baseDate=new Date()] - 基准时间
   * @returns {Date} 目标日期
   */
  function getOffsetDaysDate(days, baseDate) {
    const d = baseDate instanceof Date ? new Date(baseDate.getTime()) : new Date();
    d.setDate(d.getDate() + (Number(days) || 0));
    return d;
  }

  /**
   * 规范化单条事件的跟进进展时间线数组，兼容旧版无 progressLogs 的记录。
   * @param {unknown} rawLogs - 原始进展列表
   * @returns {Array<{id: string, time: string, text: string}>} 规范化后的进展时间线
   */
  function normalizeProgressLogs(rawLogs) {
    if (!Array.isArray(rawLogs)) {
      return [];
    }
    return rawLogs
      .filter(function (entry) {
        return Boolean(entry) && typeof entry === "object" && typeof entry.text === "string" && entry.text.trim();
      })
      .map(function (entry) {
        return {
          id: typeof entry.id === "string" && entry.id ? entry.id : App.Utils.generateId("prg"),
          time: String(entry.time || "").trim(),
          text: entry.text.trim()
        };
      });
  }

  /**
   * 获取当前简短时间戳“MM-DD HH:mm”，用于进展时间线展示。
   * @param {Date} [date=new Date()] - 日期对象
   * @returns {string} 月-日 时:分
   */
  function getShortTimestamp(date) {
    const d = date || new Date();
    const pad = function (n) {
      return String(n).padStart(2, "0");
    };
    return pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  /**
   * 判断事件是否为“今日到期”（未闭环、尚未逾期且提醒日期为今天）。
   * @param {object} item - 事件记录
   * @param {number} [nowTs=Date.now()] - 参考时间戳
   * @returns {boolean} 是否今日到期
   */
  function isDueToday(item, nowTs) {
    if (!item || !item.remindAt || isClosedStatus(item.status)) {
      return false;
    }
    const target = new Date(item.remindAt);
    const targetTs = target.getTime();
    if (Number.isNaN(targetTs)) {
      return false;
    }
    const now = typeof nowTs === "number" ? nowTs : Date.now();
    if (targetTs < now) {
      return false;
    }
    const today = new Date(now);
    return (
      target.getFullYear() === today.getFullYear() &&
      target.getMonth() === today.getMonth() &&
      target.getDate() === today.getDate()
    );
  }

  /**
   * 统计事件概览栏所需的实时数量（未闭环 / 待处理 / 跟进中 / 已逾期 / 今日到期 / 已闭环）。
   * @param {Array<object>} issues - 全部事件列表
   * @param {number} [nowTs=Date.now()] - 参考时间戳
   * @returns {{open: number, pending: number, inProgress: number, overdue: number, dueToday: number, closed: number}} 统计计数
   */
  function computeStats(issues, nowTs) {
    const now = typeof nowTs === "number" ? nowTs : Date.now();
    const stats = { open: 0, pending: 0, inProgress: 0, overdue: 0, dueToday: 0, closed: 0 };
    (issues || []).forEach(function (item) {
      if (!item) {
        return;
      }
      if (isClosedStatus(item.status)) {
        stats.closed += 1;
        return;
      }
      stats.open += 1;
      if (item.status === "待处理") {
        stats.pending += 1;
      } else if (item.status === "跟进中") {
        stats.inProgress += 1;
      }
      if (item.remindAt) {
        const targetTs = new Date(item.remindAt).getTime();
        if (!Number.isNaN(targetTs)) {
          if (targetTs < now) {
            stats.overdue += 1;
          } else if (isDueToday(item, now)) {
            stats.dueToday += 1;
          }
        }
      }
    });
    return stats;
  }

  /**
   * 按状态（含“未闭环”“已逾期”“今日到期”）、来源分类、标签和关键词过滤事件列表。
   * @param {Array<object>} issues - 全部事件列表
   * @param {{status?: string, source?: string, tag?: string, keyword?: string, nowTs?: number}} [opts] - 筛选条件
   * @returns {Array<object>} 匹配的事件数组
   */
  function filterIssues(issues, opts) {
    const options = opts || {};
    const status = options.status || "全部";
    const source = options.source || "全部";
    const tag = options.tag || "全部";
    const now = typeof options.nowTs === "number" ? options.nowTs : Date.now();
    const terms = String(options.keyword || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return (issues || []).filter(function (item) {
      if (!item) {
        return false;
      }
      let matchStatus = true;
      if (status === "未闭环" || status === "未销号") {
        matchStatus = !isClosedStatus(item.status);
      } else if (status === "已闭环" || status === "已销号") {
        matchStatus = isClosedStatus(item.status);
      } else if (status === "已逾期") {
        const ts = item.remindAt ? new Date(item.remindAt).getTime() : NaN;
        matchStatus = !isClosedStatus(item.status) && !Number.isNaN(ts) && ts < now;
      } else if (status === "今日到期") {
        matchStatus = isDueToday(item, now);
      } else if (status === "已归档待修") {
        matchStatus = !isClosedStatus(item.status) && Boolean(item.archivedInRoute);
      } else if (status === "未修复报修") {
        matchStatus = !isClosedStatus(item.status) && Boolean(item.countAsDefectReport || item.repairNo);
      } else if (status === "已催修") {
        matchStatus = !isClosedStatus(item.status) && Boolean(item.isUrge);
      } else if (status !== "全部") {
        matchStatus = item.status === status;
      }
      if (!matchStatus) {
        return false;
      }

      if (source !== "全部") {
        if (source === "未填来源") {
          if (item.source) {
            return false;
          }
        } else if (item.source !== source) {
          return false;
        }
      }

      if (options.roadTagId) {
        const evtRt = getEventRoadTagIds(item);
        if (evtRt.indexOf(options.roadTagId) === -1) {
          return false;
        }
      }

      const itemTags = getIssueAutoTags(item);
      if (tag !== "全部" && itemTags.indexOf(tag) === -1) {
        return false;
      }

      if (options.team && options.team !== "ALL") {
        const targetTeam = options.team === "CURRENT" ? getCurrentShiftTeam() : String(options.team);
        if (String(item.shiftTeam || "").trim() !== targetTeam) {
          return false;
        }
      }

      if (options.keyStake && typeof options.keyStake.centerKm === "number") {
        const km = parseStakeValue(item);
        const rad = typeof options.keyStake.radiusKm === "number" ? options.keyStake.radiusKm : 0.5;
        if (km === null || Math.abs(km - options.keyStake.centerKm) > rad) {
          return false;
        }
      }

      if (terms.length > 0) {
        const progressText = normalizeProgressLogs(item.progressLogs)
          .map(function (p) {
            return p.text;
          })
          .join(" ");
        const haystack = [item.description, item.stake, item.note, progressText, itemTags.join(" ")]
          .join(" ")
          .toLowerCase();
        return terms.every(function (kw) {
          return haystack.indexOf(kw) !== -1;
        });
      }
      return true;
    });
  }

  /**
   * 按指定模式对事件列表排序（按时间 / 按桩号升序 / 按桩号降序）。
   * 桩号排序时自动将未能解析出桩号的事件置后，方便巡查顺路核查。
   * @param {Array<object>} list - 待排序事件数组
   * @param {"time"|"stake_asc"|"stake_desc"} [mode="time"] - 排序模式
   * @returns {Array<object>} 排序后的新数组
   */
  function sortIssues(list, mode) {
    const m = mode || "time";
    return (list || []).slice().sort(function (a, b) {
      if (m === "stake_asc" || m === "stake_desc") {
        const sa = parseStakeValue(a);
        const sb = parseStakeValue(b);
        const aHas = sa !== null;
        const bHas = sb !== null;
        if (aHas && !bHas) {
          return -1;
        }
        if (!aHas && bHas) {
          return 1;
        }
        if (aHas && bHas && sa !== sb) {
          return m === "stake_asc" ? sa - sb : sb - sa;
        }
        return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
      }

      const weight = { overdue: 0, soon: 1, normal: 2, none: 3 };
      const ma = App.Utils.getReminderMeta(a.remindAt, a.status);
      const mb = App.Utils.getReminderMeta(b.remindAt, b.status);
      if (weight[ma.state] !== weight[mb.state]) {
        return weight[ma.state] - weight[mb.state];
      }
      return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
    });
  }

  /**
   * 统计未闭环且已逾期或即将到期的事件，用于顶部横幅与底部导航角标。
   * @param {Array<object>} issues - 全部事件列表
   * @returns {{overdue: Array<object>, soon: Array<object>}} 逾期与即将到期分组
   */
  function getUrgentIssues(issues) {
    const overdue = [];
    const soon = [];
    (issues || []).forEach(function (item) {
      const meta = App.Utils.getReminderMeta(item.remindAt, item.status);
      if (meta.state === "overdue") {
        overdue.push({ item: item, meta: meta });
      } else if (meta.state === "soon") {
        soon.push({ item: item, meta: meta });
      }
    });
    return { overdue: overdue, soon: soon };
  }

  /**
   * 将单条事件格式化为规整的一行文本（既便于微信群阅读，也可被交班导入器精准解析）。
   * @param {object} item - 事件对象
   * @param {number} [index] - 可选序号（从 1 开始）
   * @returns {string} 规整文本行
   */
  function formatIssueReportLine(item, index) {
    const prefix = typeof index === "number" ? index + ". " : "";
    const statusTag = "[" + normalizeStatusLabel(item.status) + "]";
    const sourceTag = item.source ? "[" + item.source + "]" : "";
    const stakePart = item.stake ? "桩号：" + item.stake + " ｜ " : "";
    const extras = [];
    if (item.note && String(item.note).trim()) {
      extras.push("备注：" + String(item.note).trim().replace(/^(?:备注[：:]\s*)+/, "").replace(/\r?\n/g, " "));
    }
    const logs = normalizeProgressLogs(item.progressLogs);
    if (logs.length > 0) {
      const logStr = logs
        .map(function (entry) {
          return (entry.time ? entry.time + " " : "") + entry.text.replace(/\r?\n/g, " ");
        })
        .join("；");
      extras.push("进展：" + logStr);
    }
    const extraSuffix = extras.length > 0 ? "（" + extras.join(" ｜ ") + "）" : "";
    return prefix + statusTag + sourceTag + " " + stakePart + (item.description || "") + extraSuffix;
  }

  /**
   * 生成单条事件的可复制分享文本。
   * @param {object} item - 事件对象
   * @returns {string} 分享文本
   */
  function buildSingleIssueText(item) {
    return "【路政事件】\n" + formatIssueReportLine(item);
  }

  /**
   * 生成全部未闭环事件的汇总清单文本（供发群汇报或粘贴导入给下一班）。
   * @param {Array<object>} issues - 全部事件数组
   * @returns {string} 未闭环汇总文本；无未闭环时返回空字符串
   */
  function buildOpenIssuesReport(issues) {
    const openList = filterIssues(issues, { status: "未闭环" });
    if (openList.length === 0) {
      return "";
    }
    const lines = ["【未闭环事件清单（共 " + openList.length + " 项）】"];
    openList.forEach(function (item, idx) {
      lines.push(formatIssueReportLine(item, idx + 1));
    });
    return lines.join("\n");
  }

  // 报修单号生成、12列 TSV/CSV 导出、发群文案与路产汇总已独立拆至 js/modules/issues-repair-tools.js
  function _irt() { return (App.Modules && App.Modules["issues-repair-tools"]) || {}; }
  function generateNextRepairNo() { return _irt().generateNextRepairNo ? _irt().generateNextRepairNo.apply(null, arguments) : undefined; }
  function toDateInputValue() { return _irt().toDateInputValue ? _irt().toDateInputValue.apply(null, arguments) : undefined; }
  function formatSlashDate() { return _irt().formatSlashDate ? _irt().formatSlashDate.apply(null, arguments) : undefined; }
  function getIssueDirectionAndStake() { return _irt().getIssueDirectionAndStake ? _irt().getIssueDirectionAndStake.apply(null, arguments) : undefined; }
  function buildRepairTableRowFields() { return _irt().buildRepairTableRowFields ? _irt().buildRepairTableRowFields.apply(null, arguments) : undefined; }
  function buildRepairTableRowTsv() { return _irt().buildRepairTableRowTsv ? _irt().buildRepairTableRowTsv.apply(null, arguments) : undefined; }
  function buildRepairGroupText() { return _irt().buildRepairGroupText ? _irt().buildRepairGroupText.apply(null, arguments) : undefined; }
  function exportRepairTableCsv() { return _irt().exportRepairTableCsv ? _irt().exportRepairTableCsv.apply(null, arguments) : undefined; }
  function openDamageStatsModal() { return _irt().openDamageStatsModal ? _irt().openDamageStatsModal.apply(null, arguments) : undefined; }


  /**
   * 获取事件状态对应的徽章语义色。
   * @param {string} status - 事件状态
   * @returns {"danger"|"warning"|"primary"|"success"|"neutral"} 颜色类别
   */
  function getStatusTone(status) {
    const st = normalizeStatusLabel(status);
    if (st === "待处理") {
      return "warning";
    }
    if (st === "跟进中") {
      return "primary";
    }
    if (st === "已闭环") {
      return "success";
    }
    return "neutral";
  }

  // 快捷标签管理、进展编辑与提醒改期弹窗已独立拆至 js/modules/issues-submodals.js
  function _isub() { return (App.Modules && App.Modules["issues-submodals"]) || {}; }
  function openQuickTagManager() { return _isub().openQuickTagManager ? _isub().openQuickTagManager.apply(null, arguments) : undefined; }
  function openProgressModal() { return _isub().openProgressModal ? _isub().openProgressModal.apply(null, arguments) : undefined; }
  function openEditProgressModal() { return _isub().openEditProgressModal ? _isub().openEditProgressModal.apply(null, arguments) : undefined; }
  function confirmDeleteProgress() { return _isub().confirmDeleteProgress ? _isub().confirmDeleteProgress.apply(null, arguments) : undefined; }
  function openPostponeModal() { return _isub().openPostponeModal ? _isub().openPostponeModal.apply(null, arguments) : undefined; }


  /**
   * 打开事件极速录入/编辑弹窗（可由任意页面的右下角悬浮 + 按钮或建控区/剪贴板速录唤起）。
   * 支持可选来源、点选“路面病害/路产设施”自动设 3 天修复时限（允许手动改）。
   * @param {object | null} [existingIssue=null] - 编辑模式时传入原事件对象
   * @param {{description?: string, stake?: string, note?: string, source?: string, eventTypes?: string[]}} [prefill=null] - 新建模式预填内容
   * @returns {void}
   */
  function openIssueModal(existingIssue, prefill) {
    const isEdit = Boolean(existingIssue);
    const pre = !isEdit && prefill && typeof prefill === "object" ? prefill : null;
    const form = document.createElement("div");

    // 选中的事件类型集合（编辑时从 eventTypes 或 autoTags 恢复，新建时支持外部预填）
    const selectedTypes = new Set();
    if (isEdit) {
      const initialTypes = Array.isArray(existingIssue.eventTypes)
        ? existingIssue.eventTypes
        : getIssueAutoTags(existingIssue);
      const curEventTypes = getEventTypesList();
      initialTypes.forEach(function (t) {
        const mapped = t === "路产受损" ? "路产设施" : t;
        if (curEventTypes.indexOf(mapped) !== -1 || Boolean(mapped)) {
          selectedTypes.add(mapped);
        }
      });
    } else if (pre && Array.isArray(pre.eventTypes)) {
      pre.eventTypes.forEach(function (t) {
        if (t) {
          selectedTypes.add(t);
        }
      });
    }

    let remindManuallyEdited = Boolean(isEdit && existingIssue.remindAt);
    let remindAutoApplied = false;
    let defectCheckManuallyToggled = isEdit;
    let repairHandlerManuallyEdited = Boolean(isEdit && existingIssue.repairHandler);

    // 1. 事件描述 + 自定义快捷标签栏 + 实时自动分类标签预览
    const descInput = document.createElement("textarea");
    descInput.id = "issue-desc-input";
    descInput.className = "form-control";
    descInput.placeholder = "输入事件描述（可带桩号如：广西方向K2612+500路面坑槽 / 护栏受损），系统自动分类并支持按桩号排序...";
    descInput.value = isEdit ? existingIssue.description || "" : pre && pre.description ? String(pre.description) : "";

    const manageTagBtn = document.createElement("button");
    manageTagBtn.type = "button";
    manageTagBtn.className = "btn btn-sm btn-secondary";
    manageTagBtn.textContent = "管理标签";

    const descGroup = App.UI.createFormGroup("事件描述", descInput, {
      required: true,
      rightEl: manageTagBtn
    });

    // 当前巡查区间默认方向徽标 + 非打断式桩号行内校验提示（仅新建且有活跃巡查时显示徽标）
    const activePatrolCtxIssue = (!isEdit && App.PatrolRouteUI && typeof App.PatrolRouteUI.deriveCurrentPatrolContext === "function")
      ? App.PatrolRouteUI.deriveCurrentPatrolContext()
      : null;
    let inheritedPatrolDir = (activePatrolCtxIssue && activePatrolCtxIssue.currentDirection) ? activePatrolCtxIssue.currentDirection : "";
    function getIssueEffectiveDir() {
      const txt = descInput.value || "";
      if (/广州方向|北行|上行/.test(txt)) return "广州方向";
      if (/广西方向|怀集|南行|下行/.test(txt)) return "广西方向";
      return inheritedPatrolDir || "";
    }
    if (inheritedPatrolDir) {
      const dirInheritBadge = document.createElement("span");
      dirInheritBadge.className = "badge badge-neutral";
      dirInheritBadge.style.cssText = "display:inline-flex;align-items:center;font-size:11px;margin-top:4px;";
      dirInheritBadge.textContent = "已按当前巡查带入：" + inheritedPatrolDir;
      descGroup.appendChild(dirInheritBadge);
    }
    const issueLegHint = document.createElement("span");
    issueLegHint.className = "stake-leg-hint";
    descGroup.appendChild(issueLegHint);
    if (!isEdit && App.PatrolRouteUI && typeof App.PatrolRouteUI.bindInlineStakeLegGuard === "function") {
      App.PatrolRouteUI.bindInlineStakeLegGuard(descInput, issueLegHint, getIssueEffectiveDir);
    }

    const autoTagPreview = document.createElement("div");
    autoTagPreview.className = "auto-tag-preview";
    descGroup.appendChild(autoTagPreview);

    const quickTagBox = document.createElement("div");
    quickTagBox.className = "quick-tags-box";
    descGroup.appendChild(quickTagBox);

    // 重点桩号与方向一键插入条（外业无需手打长串桩号）
    const pcForStakes = App.Modules && App.Modules["patrol-checks"];
    const keyStakesList = pcForStakes && typeof pcForStakes.loadKeyStakes === "function" ? pcForStakes.loadKeyStakes() : [];
    if (keyStakesList.length > 0) {
      const stakeBar = document.createElement("div");
      stakeBar.className = "chip-scroll-x quick-stake-bar";
      ["广州方向", "广西方向"].forEach(function (dirText) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quick-tag-btn is-dir";
        btn.textContent = "+ " + dirText;
        btn.addEventListener("click", function () {
          const cur = descInput.value;
          const sep = cur && !/[\s，。；、]$/.test(cur) ? " " : "";
          descInput.value = cur + sep + dirText;
          descInput.focus();
          renderAutoTagPreview();
        });
        stakeBar.appendChild(btn);
      });
      keyStakesList.forEach(function (ks) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quick-tag-btn";
        btn.textContent = ks.name + " " + ks.stake;
        btn.addEventListener("click", function () {
          const cur = descInput.value;
          const sep = cur && !/[\s，。；、方向]$/.test(cur) ? " " : "";
          descInput.value = cur + sep + ks.stake + "（" + ks.name + "）";
          descInput.focus();
          renderAutoTagPreview();
        });
        stakeBar.appendChild(btn);
      });
      descGroup.appendChild(stakeBar);
    }

    form.appendChild(descGroup);

    // 2. 事件类型快捷选择（选中「路面病害」或「路产设施」自动将截止日期默认设为当前日期 + 3 天）
    const typeChipBox = document.createElement("div");
    typeChipBox.className = "chip-scroll";

    const remindAutoHint = document.createElement("div");
    remindAutoHint.className = "text-muted";
    remindAutoHint.style.marginTop = "4px";
    remindAutoHint.style.color = "var(--primary-dark)";
    remindAutoHint.style.fontWeight = "600";
    remindAutoHint.hidden = true;

    function getMergedTags() {
      const extracted = extractAutoTags(descInput.value + " " + (noteInput ? noteInput.value : ""));
      const merged = [];
      selectedTypes.forEach(function (t) {
        if (merged.indexOf(t) === -1) {
          merged.push(t);
        }
      });
      extracted.forEach(function (t) {
        if (t === "其他事项" && merged.length > 0) {
          return;
        }
        if (merged.indexOf(t) === -1) {
          merged.push(t);
        }
      });
      return merged;
    }

    function maybeApplyThreeDayDeadline(forceIfEmpty) {
      const tags = getMergedTags();
      const hitsThreeDay = tags.some(function (t) {
        return Boolean(THREE_DAY_TYPES[t]);
      });
      if (!hitsThreeDay) {
        return;
      }
      if (!remindManuallyEdited && (!remindInput.value || remindAutoApplied || forceIfEmpty)) {
        remindInput.value = App.Utils.toDateTimeLocalValue(getOffsetDaysDate(3));
        remindAutoApplied = true;
        remindAutoHint.textContent = "已识别「路面病害 / 路产设施」，预计修复截止时间默认设为 3 天后（可手动修改）";
        remindAutoHint.hidden = false;
      }
    }

    function renderTypeChips() {
      typeChipBox.textContent = "";
      const activeList = getEventTypesList().slice();
      selectedTypes.forEach(function (st) {
        if (activeList.indexOf(st) === -1) activeList.push(st);
      });
      activeList.forEach(function (typeName) {
        const btn = document.createElement("button");
        btn.type = "button";
        const active = selectedTypes.has(typeName);
        btn.className =
          "chip-btn" +
          (THREE_DAY_TYPES[typeName] ? " chip-btn-warning" : "") +
          (active ? " is-active" : "");
        btn.textContent = THREE_DAY_TYPES[typeName] ? typeName + "（3天）" : typeName;
        btn.addEventListener("click", function () {
          if (selectedTypes.has(typeName)) {
            selectedTypes.delete(typeName);
          } else {
            selectedTypes.add(typeName);
            if (THREE_DAY_TYPES[typeName]) {
              if (!remindManuallyEdited) maybeApplyThreeDayDeadline(true);
              if (typeof respDeptSelect !== "undefined" && respDeptSelect && !respDeptSelect.value) {
                respDeptSelect.value = "日常养护";
              }
            } else if (typeName === "涉路施工" && typeof respDeptSelect !== "undefined" && respDeptSelect && !respDeptSelect.value) {
              respDeptSelect.value = "专项施工";
            }
          }
          renderTypeChips();
          renderAutoTagPreview();
        });
        typeChipBox.appendChild(btn);
      });
    }

    const customTypeBtn = App.CustomDB && typeof App.CustomDB.openManagerModal === "function"
      ? (function () {
          const cb = document.createElement("button");
          cb.type = "button";
          cb.className = "btn btn-sm btn-ghost-subtle";
          cb.textContent = "自定义类型";
          cb.addEventListener("click", function () {
            App.CustomDB.openManagerModal({ focusKey: "issueEventTypes", onChanged: renderTypeChips });
          });
          return cb;
        })()
      : null;
    form.appendChild(App.UI.createFormGroup("事件类型 / 标签（点选“路面病害 / 路产设施”默认设 3 天时限）", typeChipBox, { rightEl: customTypeBtn }));

    function renderAutoTagPreview() {
      autoTagPreview.textContent = "";
      const previewTags = getMergedTags();
      const label = document.createElement("span");
      label.className = "auto-tag-preview-label";
      label.textContent = "事件标签：";
      autoTagPreview.appendChild(label);
      if (previewTags.length === 0) {
        const emptyHint = document.createElement("span");
        emptyHint.className = "text-muted";
        emptyHint.textContent = "输入描述后自动识别（如广西方向、路面病害、路产设施等）";
        autoTagPreview.appendChild(emptyHint);
        return;
      }
      previewTags.forEach(function (t) {
        autoTagPreview.appendChild(App.UI.createBadge(t, getAutoTagTone(t)));
      });
      maybeApplyThreeDayDeadline(false);
      const combinedText = descInput.value + " " + (noteInput ? noteInput.value : "");
      if (!isEdit && !defectCheckManuallyToggled && typeof defectReportCb !== "undefined" && defectReportCb) {
        const shouldCheck = shouldAutoCheckDefectReport(previewTags, combinedText) || Boolean(extractRepairHandler(combinedText));
        defectReportCb.checked = shouldCheck;
        if (typeof repairMetaBox !== "undefined" && repairMetaBox) {
          repairMetaBox.style.display = shouldCheck ? "flex" : "none";
          if (shouldCheck && typeof maybeAutoFillRepairNo === "function") {
            maybeAutoFillRepairNo(false);
          }
        }
      }
      const detectedHandler = extractRepairHandler(combinedText);
      const detectedStake = extractStakeText(descInput.value);
      if (detectedHandler && !repairHandlerManuallyEdited && typeof repairHandlerInput !== "undefined" && repairHandlerInput) {
        repairHandlerInput.value = detectedHandler;
      }
      const smartHints = [];
      if (detectedStake) smartHints.push("桩号 " + detectedStake);
      if (detectedHandler) smartHints.push("经办人 " + detectedHandler);
      const qtyMatch = String(descInput.value || "").match(/(\d+(?:\.\d+)?\s*(?:平方米|平米|㎡|立方米|方|m³|米|处|块|片|根|套|盏|个))/g);
      if (qtyMatch && qtyMatch.length > 0) {
        smartHints.push("工程量 " + qtyMatch.slice(0, 3).map(function (q) { return q.replace(/\s+/g, ""); }).join("、"));
      }
      if (smartHints.length > 0 && typeof autoTagPreview !== "undefined" && autoTagPreview) {
        const smartEl = document.createElement("div");
        smartEl.className = "repair-auto-hint";
        smartEl.textContent = "已智能识别：" + smartHints.join(" · ");
        autoTagPreview.appendChild(smartEl);
      }
    }

    function renderQuickTags() {
      quickTagBox.textContent = "";
      const tags = App.CustomDB && typeof App.CustomDB.getList === "function"
        ? App.CustomDB.getList("issueQuickTags")
        : App.getQuickTags();
      if (tags.length === 0) {
        const hint = document.createElement("span");
        hint.className = "text-muted";
        hint.textContent = "暂无快捷标签，点击右侧“管理标签”可自定义常用词。";
        quickTagBox.appendChild(hint);
        return;
      }
      tags.forEach(function (tag) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quick-tag-btn";
        btn.textContent = "+ " + tag;
        btn.addEventListener("click", function () {
          const current = descInput.value;
          const sep = current && !/[\s，。；、]$/.test(current) ? " " : "";
          descInput.value = current + sep + tag;
          descInput.focus();
          renderAutoTagPreview();
        });
        quickTagBox.appendChild(btn);
      });
    }

    manageTagBtn.addEventListener("click", function () {
      openQuickTagManager(renderQuickTags);
    });
    renderQuickTags();

    // 3. 来源分类（改为可选） + 处理状态
    const row2 = document.createElement("div");
    row2.className = "form-row-2";

    const sourceSelect = document.createElement("select");
    sourceSelect.id = "issue-source-select";
    sourceSelect.className = "form-control";
    const emptySrcOpt = document.createElement("option");
    emptySrcOpt.value = "";
    emptySrcOpt.textContent = "不填（选填）";
    sourceSelect.appendChild(emptySrcOpt);
    const srcList = getSourcesList();
    srcList.forEach(function (src) {
      const opt = document.createElement("option");
      opt.value = src;
      opt.textContent = src;
      sourceSelect.appendChild(opt);
    });
    const initSourceVal = isEdit && existingIssue.source
      ? existingIssue.source
      : (pre && pre.source ? String(pre.source).trim() : "");
    if (initSourceVal && srcList.indexOf(initSourceVal) === -1) {
      const exSrc = document.createElement("option");
      exSrc.value = initSourceVal;
      exSrc.textContent = initSourceVal;
      sourceSelect.appendChild(exSrc);
    }
    sourceSelect.value = initSourceVal;

    const statusSelect = document.createElement("select");
    statusSelect.id = "issue-status-select";
    statusSelect.className = "form-control";
    STATUSES.forEach(function (st) {
      const opt = document.createElement("option");
      opt.value = st;
      opt.textContent = st;
      statusSelect.appendChild(opt);
    });
    statusSelect.value = isEdit ? normalizeStatusLabel(existingIssue.status) : STATUSES[0];

    row2.appendChild(App.UI.createFormGroup("来源（选填）", sourceSelect));
    row2.appendChild(App.UI.createFormGroup("处理状态", statusSelect));
    form.appendChild(row2);

    // 3.2 归属班组下拉选择（新建默认当前班组，编辑旧数据回显原值或「未指定/通用」）
    const teamSelect = document.createElement("select");
    teamSelect.id = "issue-team-select";
    teamSelect.className = "form-control";
    const teamCfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    const shiftModForTeams = App.Modules && App.Modules["shift-stats"];
    const contactsModForTeams = App.Modules && App.Modules.contacts;
    let presetTeams = [];
    if (shiftModForTeams && typeof shiftModForTeams.getCrewPresets === "function") {
      presetTeams = shiftModForTeams.getCrewPresets();
    } else if (contactsModForTeams && typeof contactsModForTeams.loadTeamGroups === "function") {
      presetTeams = (contactsModForTeams.loadTeamGroups() || []).map(function (g) { return g && g.name; }).filter(Boolean);
    }
    if (presetTeams.length === 0) {
      presetTeams =
        teamCfg && Array.isArray(teamCfg.crewPresets) && teamCfg.crewPresets.length > 0
          ? teamCfg.crewPresets.filter(Boolean)
          : ["A班", "B班", "C班"];
    }
    const genOpt = document.createElement("option");
    genOpt.value = "";
    genOpt.textContent = "未指定 / 通用";
    teamSelect.appendChild(genOpt);
    presetTeams.forEach(function (tName) {
      const opt = document.createElement("option");
      opt.value = tName;
      opt.textContent = tName;
      teamSelect.appendChild(opt);
    });
    const initTeam = isEdit
      ? String(existingIssue.shiftTeam || "").trim()
      : (pre && pre.shiftTeam ? String(pre.shiftTeam).trim() : getCurrentShiftTeam());
    if (initTeam && !Array.from(teamSelect.options).some(function (o) { return o.value === initTeam; })) {
      const extraOpt = document.createElement("option");
      extraOpt.value = initTeam;
      extraOpt.textContent = initTeam;
      teamSelect.appendChild(extraOpt);
    }
    teamSelect.value = initTeam;

    // 3.3 责任/跟进部门（联动交班自检与超期催办统计，支持自定义数据库扩展）
    var respDeptSelect = document.createElement("select");
    respDeptSelect.id = "issue-resp-dept-select";
    respDeptSelect.className = "form-control";
    const emptyDeptOpt = document.createElement("option");
    emptyDeptOpt.value = "";
    emptyDeptOpt.textContent = "未指定（选填）";
    respDeptSelect.appendChild(emptyDeptOpt);
    const deptList = getRespDeptsList();
    deptList.forEach(function (dName) {
      const opt = document.createElement("option");
      opt.value = dName;
      opt.textContent = dName;
      respDeptSelect.appendChild(opt);
    });
    const initDept = isEdit
      ? String(existingIssue.responsibleDept || existingIssue.dept || "").trim()
      : (pre && pre.responsibleDept ? String(pre.responsibleDept).trim() : (selectedTypes.has("路面病害") || selectedTypes.has("路产设施") ? "日常养护" : ""));
    if (initDept && deptList.indexOf(initDept) === -1) {
      const exDeptOpt = document.createElement("option");
      exDeptOpt.value = initDept;
      exDeptOpt.textContent = initDept;
      respDeptSelect.appendChild(exDeptOpt);
    }
    respDeptSelect.value = initDept;

    const rowTeamDept = document.createElement("div");
    rowTeamDept.className = "form-row-2";
    rowTeamDept.appendChild(App.UI.createFormGroup("归属班组", teamSelect));
    rowTeamDept.appendChild(App.UI.createFormGroup("责任 / 跟进部门", respDeptSelect));
    form.appendChild(rowTeamDept);

    // 3.5 是否计入当班「发现报送道路、交安设施缺陷」（报修 +1 处）联动开关
    const defectCheckRow = document.createElement("label");
    defectCheckRow.className = "inline-check-row";
    defectCheckRow.style.marginBottom = "12px";
    var defectReportCb = document.createElement("input");
    defectReportCb.type = "checkbox";
    defectReportCb.className = "routine-checkbox";
    defectReportCb.style.marginTop = "0";
    defectReportCb.checked = isEdit ? Boolean(existingIssue.countAsDefectReport) : false;
    const defectCheckText = document.createElement("span");
    defectCheckText.textContent = "计入当班「发现报送道路、交安设施缺陷」（报修 +1 处）";
    defectCheckRow.appendChild(defectReportCb);
    defectCheckRow.appendChild(defectCheckText);

    // GH-LZ-5-006 报修登记表可选联动字段（仅勾选「计入设施缺陷/报修」时展开，不打扰普通事件录入）
    const DEFAULT_REPAIR_HANDLER_KEY = "luzheng_default_repair_handler_v1";
    let savedHandler = "";
    try { savedHandler = String(global.localStorage.getItem(DEFAULT_REPAIR_HANDLER_KEY) || "").trim(); } catch (_) {}
    const repairMetaBox = App.UI.el("div", {
      className: "card",
      style: {
        padding: "10px",
        marginBottom: "12px",
        background: "var(--bg-subtle)",
        display: defectReportCb.checked ? "flex" : "none",
        flexDirection: "column",
        gap: "8px"
      }
    });
    const repairDateInput = App.UI.el("input", {
      type: "date",
      className: "form-control",
      value: isEdit
        ? toDateInputValue(existingIssue.repairDate || existingIssue.createdAt)
        : toDateInputValue(new Date())
    });
    const repairNoInput = App.UI.el("input", {
      type: "text",
      className: "form-control",
      placeholder: "如：TZS-GH-20261228-001（自动预生成，可改）",
      value: isEdit ? String(existingIssue.repairNo || "") : ""
    });
    let repairNoManuallyEdited = Boolean(isEdit && existingIssue.repairNo);
    repairNoInput.addEventListener("input", function () {
      repairNoManuallyEdited = true;
    });
    function maybeAutoFillRepairNo(force) {
      if (!repairNoInput) return;
      if (!force && repairNoManuallyEdited && repairNoInput.value.trim()) return;
      const allIssues = (App.getData && App.getData().issues) || [];
      repairNoInput.value = generateNextRepairNo(repairDateInput.value || new Date(), allIssues);
    }
    repairDateInput.addEventListener("change", function () {
      maybeAutoFillRepairNo(true);
    });
    const autoNoBtn = App.UI.el("button", {
      type: "button",
      className: "btn btn-sm btn-secondary",
      style: { flexShrink: "0", whiteSpace: "nowrap" },
      onclick: function () {
        repairNoManuallyEdited = false;
        maybeAutoFillRepairNo(true);
        App.UI.showToast("已按报修日期生成单号：" + repairNoInput.value, "success");
      }
    }, "自动生成");
    const repairNoRow = App.UI.el("div", {
      style: { display: "flex", gap: "6px", alignItems: "center" }
    }, repairNoInput, autoNoBtn);
    if (defectReportCb.checked && !repairNoInput.value.trim()) {
      maybeAutoFillRepairNo(true);
    }
    const repairReporterInput = App.UI.el("input", {
      type: "text",
      className: "form-control",
      placeholder: "如：植美好",
      value: isEdit ? String(existingIssue.repairReporter || "") : ""
    });
    const repairHandlerInput = App.UI.el("input", {
      type: "text",
      className: "form-control",
      placeholder: "如：张三（输入 @姓名 自动填入）",
      value: isEdit ? String(existingIssue.repairHandler || savedHandler) : savedHandler
    });
    repairHandlerInput.addEventListener("input", function () {
      repairHandlerManuallyEdited = true;
    });
    const urgeCb = App.UI.el("input", {
      type: "checkbox",
      className: "routine-checkbox",
      style: { marginTop: "0" },
      checked: isEdit ? Boolean(existingIssue.isUrge) : false
    });
    repairMetaBox.appendChild(App.UI.createFormGroup("报修日期（用于预生成单号与导出 E 列）", repairDateInput));
    repairMetaBox.appendChild(App.UI.createFormGroup("报修单号（TZS-GH-年月日-XXX · 可直接修改）", repairNoRow));
    const repRow2 = App.UI.el("div", { className: "form-row-2" },
      App.UI.createFormGroup("报修人（选填）", repairReporterInput),
      App.UI.createFormGroup("养护经办人（选填）", repairHandlerInput)
    );
    repairMetaBox.appendChild(repRow2);
    const sqCfgForHandlers = App.Storage && typeof App.Storage.loadSquadSettings === "function" ? App.Storage.loadSquadSettings() : {};
    const handlerList = String(
      sqCfgForHandlers.repairHandlers !== undefined
        ? sqCfgForHandlers.repairHandlers
        : "赵学君、李欣、熊汝杰、孟庆安、陈海龙、周波"
    )
      .split(/[、,，\s]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    if (handlerList.length > 0) {
      const hRow = document.createElement("div");
      hRow.className = "chip-scroll-x";
      hRow.style.marginTop = "2px";
      handlerList.forEach(function (name) {
        const hb = document.createElement("button");
        hb.type = "button";
        hb.className = "quick-tag-btn";
        hb.style.flexShrink = "0";
        hb.style.whiteSpace = "nowrap";
        hb.textContent = name;
        hb.addEventListener("click", function () {
          repairHandlerInput.value = name;
          repairHandlerManuallyEdited = true;
        });
        hRow.appendChild(hb);
      });
      repairMetaBox.appendChild(hRow);
    }
    repairMetaBox.appendChild(App.UI.el("label", { className: "inline-check-row", style: { marginBottom: "0" } },
      urgeCb,
      App.UI.el("span", {}, "标记为催修（导出 L 列自动填「是/ 原报修单号」）")
    ));

    defectReportCb.addEventListener("change", function () {
      defectCheckManuallyToggled = true;
      repairMetaBox.style.display = defectReportCb.checked ? "flex" : "none";
      if (defectReportCb.checked) {
        maybeAutoFillRepairNo(false);
      }
    });
    form.appendChild(defectCheckRow);
    const handoverCheckRow = document.createElement("label");
    handoverCheckRow.className = "inline-check-row";
    handoverCheckRow.style.marginBottom = "10px";
    const needHandoverCb = document.createElement("input");
    needHandoverCb.type = "checkbox";
    needHandoverCb.className = "routine-checkbox";
    needHandoverCb.style.marginTop = "0";
    needHandoverCb.checked = isEdit ? existingIssue.needShiftHandover === true : false;
    const handoverCheckText = document.createElement("span");
    handoverCheckText.textContent = "需移交下班（勾选后才进入「待移交跟进」与交接班报告）";
    handoverCheckRow.appendChild(needHandoverCb);
    handoverCheckRow.appendChild(handoverCheckText);
    form.appendChild(handoverCheckRow);
    form.appendChild(repairMetaBox);

    // 4. 预计修复 / 跟进截止时间预设与自定义时间
    var remindInput = document.createElement("input");
    remindInput.id = "issue-remind-input";
    remindInput.type = "datetime-local";
    remindInput.className = "form-control";
    remindInput.value = isEdit && existingIssue.remindAt ? App.Utils.toDateTimeLocalValue(existingIssue.remindAt) : "";
    remindInput.addEventListener("input", function () {
      remindManuallyEdited = true;
      remindAutoApplied = false;
      remindAutoHint.hidden = true;
    });

    const clearRemindBtn = document.createElement("button");
    clearRemindBtn.type = "button";
    clearRemindBtn.className = "btn btn-sm btn-outline";
    clearRemindBtn.textContent = "清除时间";
    clearRemindBtn.addEventListener("click", function () {
      remindInput.value = "";
      remindManuallyEdited = true;
      remindAutoApplied = false;
      remindAutoHint.hidden = true;
    });

    const remindGroup = App.UI.createFormGroup("预计修复 / 跟进截止时间（选填）", remindInput, {
      rightEl: clearRemindBtn
    });

    const presetRow = document.createElement("div");
    presetRow.className = "preset-row";

    const presets = [
      {
        label: "2小时后",
        getDate: function () {
          return new Date(Date.now() + 2 * 60 * 60 * 1000);
        }
      },
      {
        label: "当班结束前",
        getDate: function () {
          return getShiftEndReminderDate();
        }
      },
      {
        label: "明天此时",
        getDate: function () {
          return new Date(Date.now() + 24 * 60 * 60 * 1000);
        }
      },
      {
        label: "3天后",
        getDate: function () {
          return getOffsetDaysDate(3);
        }
      },
      {
        label: "7天后",
        getDate: function () {
          return getOffsetDaysDate(7);
        }
      }
    ];

    presets.forEach(function (preset) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm btn-secondary";
      btn.textContent = preset.label;
      btn.addEventListener("click", function () {
        remindInput.value = App.Utils.toDateTimeLocalValue(preset.getDate());
        remindManuallyEdited = true;
        remindAutoApplied = false;
        remindAutoHint.hidden = true;
      });
      presetRow.appendChild(btn);
    });

    remindGroup.insertBefore(presetRow, remindInput);
    remindGroup.appendChild(remindAutoHint);
    form.appendChild(remindGroup);

    // 5. 备注
    var noteInput = document.createElement("textarea");
    noteInput.id = "issue-note-input";
    noteInput.className = "form-control";
    noteInput.placeholder = "补充现场处置情况、对接人或后续跟进要点...";
    noteInput.value = isEdit ? existingIssue.note || "" : pre && pre.note ? String(pre.note) : "";
    form.appendChild(App.UI.createFormGroup("备注", noteInput));

    descInput.addEventListener("input", renderAutoTagPreview);
    noteInput.addEventListener("input", renderAutoTagPreview);
    renderTypeChips();
    renderAutoTagPreview();

    // 6. 现场照片（仅保存 imageIds 至 localStorage，图片本体存入 IndexedDB）
    const imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existingIssue.imageIds : [],
      label: "现场照片 / 整改前照片（选填，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    // 6.2 整改后照片（折叠按需展开，闭环时可并排对比留档）
    const afterWrap = document.createElement("details");
    afterWrap.className = "issue-collapse-filter";
    if (isEdit && Array.isArray(existingIssue.afterImageIds) && existingIssue.afterImageIds.length > 0) {
      afterWrap.open = true;
    }
    const afterSum = document.createElement("summary");
    afterSum.textContent =
      "整改后照片对比（选填" +
      (isEdit && Array.isArray(existingIssue.afterImageIds) && existingIssue.afterImageIds.length > 0
        ? " · 已存 " + existingIssue.afterImageIds.length + " 张"
        : "") +
      "）";
    afterWrap.appendChild(afterSum);

    const afterImagePicker = App.UI.createImagePicker({
      initialIds: isEdit && Array.isArray(existingIssue.afterImageIds) ? existingIssue.afterImageIds : [],
      label: "整改后复查照片（最多 6 张）"
    });
    afterImagePicker.element.style.marginTop = "8px";
    afterWrap.appendChild(afterImagePicker.element);
    form.appendChild(afterWrap);

    // ==================== 路段特征匹配（快照保护 + 可选人工补充 + 天气环境） ====================
    const rfMod = App.RoadFeatures || null;
    const rfTagMap = buildRoadTagMap();
    const rfTagListAll = Object.keys(rfTagMap).map(function (k) { return rfTagMap[k]; });
    const rfZones = rfMod && typeof rfMod.getZones === "function"
      ? rfMod.getZones({ squadId: getCurrentSquadIdForFeatures() }).filter(function (z) { return z && z.enabled !== false && !z.deleted; })
      : [];
    const rfZoneById = {};
    rfZones.forEach(function (z) { rfZoneById[z.id] = z; });

    let snapStakeM = isEdit && Number.isFinite(Number(existingIssue.stakeM)) ? Math.round(Number(existingIssue.stakeM)) : null;
    let snapZoneIds = isEdit && Array.isArray(existingIssue.matchedZoneIds) ? existingIssue.matchedZoneIds.slice() : [];
    let snapAutoTagIds = isEdit && Array.isArray(existingIssue.autoTagIds) ? existingIssue.autoTagIds.slice() : [];
    let snapManualTagIds = isEdit && Array.isArray(existingIssue.manualTagIds)
      ? existingIssue.manualTagIds.filter(function (tid) { return snapAutoTagIds.indexOf(tid) === -1; })
      : [];
    let snapWeather = isEdit && existingIssue.weatherContext ? String(existingIssue.weatherContext) : "";

    const origStakeStr = isEdit ? String(existingIssue.stake || extractStakeText(existingIssue.description || "") || "") : "";
    const origStakeM = isEdit && rfMod
      ? (Number.isFinite(Number(existingIssue.stakeM)) ? Math.round(Number(existingIssue.stakeM)) : rfMod.parseStakeToMeters(origStakeStr))
      : null;
    const origDirStr = isEdit && rfMod
      ? rfMod.normalizeRoadDirection(String(existingIssue.direction || (Array.isArray(existingIssue.autoTags) ? existingIssue.autoTags.join(" ") : "") || ""))
      : "both";
    let snapshotDirtyByUser = !isEdit; // 新建默认自动匹配；编辑仅改位置或点「重新匹配」时刷新

    function runZoneMatchNow(force) {
      if (!rfMod || rfZones.length === 0) return;
      if (!force && !snapshotDirtyByUser) return;
      const curStakeStr = (isEdit && existingIssue.stake && descInput.value.trim() === String(existingIssue.description || "").trim())
        ? String(existingIssue.stake)
        : (extractStakeText(descInput.value) || (isEdit ? String(existingIssue.stake || "") : ""));
      const curDirRaw = descInput.value + " " + getMergedTags().join(" ");
      const res = rfMod.matchZonesByStake(curStakeStr, curDirRaw, rfZones);
      snapStakeM = res.stakeM;
      snapZoneIds = res.zones.map(function (z) { return z.id; });
      snapAutoTagIds = res.autoTagIds;
      // 去除与 autoTagIds 重复的人工标签
      snapManualTagIds = snapManualTagIds.filter(function (tid) { return snapAutoTagIds.indexOf(tid) === -1; });
    }

    const rfBox = document.createElement("div");
    rfBox.className = "rf-match-box";
    const hasAnyRfData = rfZones.length > 0 || snapAutoTagIds.length > 0 || snapManualTagIds.length > 0 || Boolean(snapWeather);

    function renderRfBox() {
      rfBox.textContent = "";
      const head = document.createElement("div");
      head.className = "rf-match-head";
      const title = document.createElement("span");
      title.className = "rf-match-title";
      if (snapZoneIds.length > 0) {
        const zNames = snapZoneIds.map(function (zid) { return rfZoneById[zid] ? rfZoneById[zid].title : "历史区间"; });
        title.textContent = "已匹配：" + zNames.join("、");
      } else {
        title.textContent = isEdit ? "路段特征标签（保留历史快照）" : (rfZones.length > 0 ? "未命中固定特征区间" : "路段特征标签（区间库为空）");
      }
      head.appendChild(title);

      if (rfMod && rfZones.length > 0) {
        const rematchBtn = document.createElement("button");
        rematchBtn.type = "button";
        rematchBtn.className = "btn btn-sm btn-ghost-subtle rf-rematch-btn";
        rematchBtn.textContent = "重新匹配";
        rematchBtn.addEventListener("click", function () {
          snapshotDirtyByUser = true;
          runZoneMatchNow(true);
          renderRfBox();
          App.UI.showToast(snapZoneIds.length > 0 ? ("已重新匹配 " + snapZoneIds.length + " 个区间") : "当前桩号未命中区间", "info");
        });
        head.appendChild(rematchBtn);
      }
      rfBox.appendChild(head);

      if (snapAutoTagIds.length > 0 || snapManualTagIds.length > 0) {
        const chips = document.createElement("div");
        chips.className = "rf-chip-group";
        chips.style.marginTop = "4px";
        snapAutoTagIds.forEach(function (tid) {
          const td = rfTagMap[tid];
          const pill = document.createElement("span");
          pill.className = "rf-tag-badge" + (td && !td.enabled ? " is-disabled-tag" : "");
          pill.title = "自动匹配快照" + (td && td.deleted ? "（原标签已删除）" : "");
          const dt = document.createElement("span");
          dt.className = "rf-tag-dot";
          dt.style.background = td && td.color ? td.color : "#64748B";
          pill.appendChild(dt);
          pill.appendChild(document.createTextNode((td && !td.deleted ? td.name : "已删标签") + " · 自动"));
          chips.appendChild(pill);
        });
        snapManualTagIds.forEach(function (tid) {
          const td = rfTagMap[tid];
          const pill = document.createElement("span");
          pill.className = "rf-tag-badge" + (td && !td.enabled ? " is-disabled-tag" : "");
          pill.title = "人工补充标签";
          const dt = document.createElement("span");
          dt.className = "rf-tag-dot";
          dt.style.background = td && td.color ? td.color : "#64748B";
          pill.appendChild(dt);
          pill.appendChild(document.createTextNode(td && !td.deleted ? td.name : "已删标签"));
          chips.appendChild(pill);
        });
        rfBox.appendChild(chips);
      }

      // 默认收起的人工补充标签 + 天气环境，不拖慢一线快录
      const extraDet = document.createElement("details");
      extraDet.className = "rf-extra-details";
      if (!hasAnyRfData) extraDet.open = false;
      const sum = document.createElement("summary");
      sum.textContent = "+ 补充路段标签 / 天气环境";
      extraDet.appendChild(sum);

      const tagPickRow = document.createElement("div");
      tagPickRow.className = "rf-chip-group";
      tagPickRow.style.marginTop = "6px";
      rfTagListAll.forEach(function (tag) {
        if (!tag || tag.deleted) return;
        const isAuto = snapAutoTagIds.indexOf(tag.id) !== -1;
        const isManual = snapManualTagIds.indexOf(tag.id) !== -1;
        if (!tag.enabled && !isAuto && !isManual) return;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "rf-select-pill" + ((isAuto || isManual) ? " is-selected" : "") + (!tag.enabled ? " is-disabled-tag" : "");
        b.disabled = isAuto;
        const dt = document.createElement("span");
        dt.className = "rf-tag-dot";
        dt.style.background = tag.color || "#38BDF8";
        b.appendChild(dt);
        b.appendChild(document.createTextNode(tag.name + (isAuto ? "(自动)" : (!tag.enabled ? "(停用)" : ""))));
        if (!isAuto) {
          b.addEventListener("click", function () {
            const idx = snapManualTagIds.indexOf(tag.id);
            if (idx !== -1) snapManualTagIds.splice(idx, 1);
            else if (tag.enabled) snapManualTagIds.push(tag.id);
            renderRfBox();
          });
        }
        tagPickRow.appendChild(b);
      });
      extraDet.appendChild(tagPickRow);

      const weatherRow = document.createElement("div");
      weatherRow.className = "rf-chip-group";
      weatherRow.style.marginTop = "6px";
      ["", "晴", "雨", "雾", "夜间"].forEach(function (w) {
        const wb = document.createElement("button");
        wb.type = "button";
        wb.className = "rf-select-pill" + (snapWeather === w ? " is-selected" : "");
        wb.textContent = w || "未标天气";
        wb.addEventListener("click", function () {
          snapWeather = w;
          renderRfBox();
        });
        weatherRow.appendChild(wb);
      });
      extraDet.appendChild(weatherRow);
      rfBox.appendChild(extraDet);
    }

    descInput.addEventListener("input", function () {
      if (!rfMod || rfZones.length === 0) return;
      const newStake = extractStakeText(descInput.value) || "";
      const newStakeM = rfMod.parseStakeToMeters(newStake);
      const stakeChanged = (newStakeM !== origStakeM) || (newStakeM === null && origStakeM === null && newStake !== origStakeStr);
      const newDir = rfMod.normalizeRoadDirection(descInput.value + " " + getMergedTags().join(" "));
      if (!isEdit || stakeChanged || newDir !== origDirStr) {
        snapshotDirtyByUser = true;
        runZoneMatchNow(false);
        renderRfBox();
      }
    });

    if (!isEdit) runZoneMatchNow(true);
    renderRfBox();
    form.appendChild(rfBox);

    // 底部按钮
    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "立即录入";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑事件" : "快速录入事件",
      bodyEl: form,
      footerEl: footer,
      onClose: function () {
        if (!saved) {
          imagePicker.discardNewUploads();
          afterImagePicker.discardNewUploads();
        }
      }
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      if (imagePicker.isUploading() || afterImagePicker.isUploading()) {
        App.UI.showToast("照片正在压缩保存，请稍候片刻", "warning");
        return;
      }
      let description = descInput.value.trim();
      if (!description) {
        App.UI.showToast("请填写事件描述", "warning");
        descInput.focus();
        return;
      }

      const proceedSaveIssue = function () {
        description = descInput.value.trim();
        const remindVal = App.Utils.toSafeIsoString(remindInput.value);
      const nextStatus = statusSelect.value;
      const now = Date.now();
      const data = App.getData();
      const nextImageIds = imagePicker.getImageIds();
      const noteText = noteInput.value.trim();
      const autoTags = getMergedTags();
      if (App.PiiGuard?.blockSensitiveWrite([isEdit ? existingIssue : null, { description, note: noteText, autoTags }])) return;
      const eventTypes = Array.from(selectedTypes);
      const wantDefectReport = Boolean(defectReportCb && defectReportCb.checked);
      const repairDateVal = String(repairDateInput && repairDateInput.value || "").trim();
      const repairNoVal = String(repairNoInput && repairNoInput.value || "").trim();
      const repairReporterVal = String(repairReporterInput && repairReporterInput.value || "").trim();
      const repairHandlerVal = String(repairHandlerInput && repairHandlerInput.value || "").trim();
      const isUrgeVal = Boolean(urgeCb && urgeCb.checked);
      if (repairHandlerVal) {
        try { global.localStorage.setItem("luzheng_default_repair_handler_v1", repairHandlerVal); } catch (_) {}
      }
      const shiftMod = App.Modules && App.Modules["shift-stats"];
      let defectSyncToast = "";

      if (isEdit) {
        const prevCounted = Boolean(existingIssue.countAsDefectReport);
        let nextShiftDate = existingIssue.reportedShiftDate || "";
        let nextShiftKey = existingIssue.reportedShiftKey || "";

        if (!prevCounted && wantDefectReport) {
          const ctx = shiftMod && shiftMod.getCurrentShiftContext ? shiftMod.getCurrentShiftContext() : null;
          if (ctx && shiftMod.adjustFacilityDefects) {
            nextShiftDate = ctx.date;
            nextShiftKey = ctx.shiftKey;
            shiftMod.adjustFacilityDefects(nextShiftDate, nextShiftKey, 1);
            defectSyncToast = "，已自动计入当班设施缺陷 +1 处";
          }
        } else if (prevCounted && !wantDefectReport) {
          if (nextShiftDate && nextShiftKey && shiftMod && shiftMod.adjustFacilityDefects) {
            shiftMod.adjustFacilityDefects(nextShiftDate, nextShiftKey, -1);
            defectSyncToast = "，已从当班设施缺陷扣减 1 处";
          }
          nextShiftDate = "";
          nextShiftKey = "";
        }

        data.issues = data.issues.map(function (item) {
          if (item.id === existingIssue.id) {
            const nextClosedAt = isClosedStatus(nextStatus) ? item.closedAt || now : "";
            return {
              id: item.id,
              description: description,
              stake: item.stake || extractStakeText(description) || "",
              source: sourceSelect.value,
              status: nextStatus,
              note: noteText,
              autoTags: autoTags,
              eventTypes: eventTypes,
              remindAt: remindVal,
              imageIds: nextImageIds,
              afterImageIds: afterImagePicker.getImageIds(),
              shiftTeam: teamSelect.value,
              responsibleDept: respDeptSelect.value,
              progressLogs: normalizeProgressLogs(item.progressLogs),
              countAsDefectReport: wantDefectReport,
              needShiftHandover: Boolean(needHandoverCb.checked),
              repairDate: repairDateVal,
              repairNo: repairNoVal,
              repairReporter: repairReporterVal,
              repairHandler: repairHandlerVal,
              isUrge: isUrgeVal,
              reportedShiftDate: nextShiftDate,
              reportedShiftKey: nextShiftKey,
              archivedInRoute: Boolean(item.archivedInRoute),
              repairPlanDate: item.repairPlanDate || "",
              stakeM: snapStakeM !== null ? snapStakeM : (item.stakeM !== undefined ? item.stakeM : undefined),
              matchedZoneIds: snapZoneIds.slice(),
              autoTagIds: snapAutoTagIds.slice(),
              manualTagIds: snapManualTagIds.filter(function (tid) { return snapAutoTagIds.indexOf(tid) === -1; }),
              weatherContext: snapWeather || "",
              closedAt: nextClosedAt,
              createdAt: item.createdAt,
              updatedAt: now
            };
          }
          return item;
        });
      } else {
        let reportedShiftDate = "";
        let reportedShiftKey = "";
        if (wantDefectReport && shiftMod && shiftMod.getCurrentShiftContext && shiftMod.adjustFacilityDefects) {
          const ctx = shiftMod.getCurrentShiftContext();
          reportedShiftDate = ctx.date;
          reportedShiftKey = ctx.shiftKey;
          shiftMod.adjustFacilityDefects(reportedShiftDate, reportedShiftKey, 1);
          defectSyncToast = "，已自动计入当班设施缺陷 +1 处";
        }

        data.issues.unshift({
          id: App.Utils.generateId("issue"),
          description: description,
          stake: (pre && pre.stake ? String(pre.stake).trim() : "") || extractStakeText(description),
          source: sourceSelect.value,
          status: nextStatus,
          note: noteText,
          autoTags: autoTags,
          eventTypes: eventTypes,
          remindAt: remindVal,
          imageIds: nextImageIds,
          afterImageIds: afterImagePicker.getImageIds(),
          shiftTeam: teamSelect.value,
          responsibleDept: respDeptSelect.value || (wantDefectReport ? "日常养护" : ""),
          progressLogs: [],
          countAsDefectReport: wantDefectReport,
          needShiftHandover: Boolean(needHandoverCb.checked),
          repairDate: repairDateVal,
          repairNo: repairNoVal,
          repairReporter: repairReporterVal,
          repairHandler: repairHandlerVal,
          isUrge: isUrgeVal,
          reportedShiftDate: reportedShiftDate,
          reportedShiftKey: reportedShiftKey,
          sourceRunId: (App.PatrolRouteUI && typeof App.PatrolRouteUI.getActiveRunId === "function") ? (App.PatrolRouteUI.getActiveRunId() || "") : "",
          stakeM: snapStakeM !== null ? snapStakeM : undefined,
          matchedZoneIds: snapZoneIds.slice(),
          autoTagIds: snapAutoTagIds.slice(),
          manualTagIds: snapManualTagIds.filter(function (tid) { return snapAutoTagIds.indexOf(tid) === -1; }),
          weatherContext: snapWeather || "",
          closedAt: isClosedStatus(nextStatus) ? now : "",
          createdAt: now,
          updatedAt: now
        });
      }

      saved = true;
      imagePicker.commitDeletions();
      afterImagePicker.commitDeletions();
      App.commitData();
      close();
      App.UI.showToast((isEdit ? "事件已更新" : "事件已录入") + defectSyncToast, "success");
      };
      if (!isEdit && App.PatrolRouteUI && typeof App.PatrolRouteUI.confirmStakeLegGuard === "function") {
        const stakeCandidate = extractStakeText(description);
        if (stakeCandidate) {
          App.PatrolRouteUI.confirmStakeLegGuard(
            stakeCandidate,
            getIssueEffectiveDir(),
            activePatrolCtxIssue,
            function (nextDir) {
              inheritedPatrolDir = nextDir;
              const curTxt = descInput.value.trim();
              if (/广州方向|广西方向/.test(curTxt)) {
                descInput.value = curTxt.replace(/广州方向|广西方向/, nextDir);
              } else {
                descInput.value = nextDir + " " + curTxt;
              }
            }
          ).then(function (choice) {
            if (choice === "keep" || choice === "switch") proceedSaveIssue();
          });
          return;
        }
      }
      proceedSaveIssue();
    });
  }

  /**
   * 剪贴板速录事件：优先读取系统剪贴板文本自动填充事件描述与标签；
   * 若浏览器限制自动读取或剪贴板为空，则降级弹出极速粘贴框供粘贴后一键进入录入弹窗。
   * @returns {void}
   */
  function openClipboardQuickIssue() {
    function openManualPasteFallback(hintMsg) {
      const body = document.createElement("div");
      body.className = "section-stack";
      if (hintMsg) {
        const hint = document.createElement("p");
        hint.className = "text-muted";
        hint.style.margin = "0";
        hint.textContent = hintMsg;
        body.appendChild(hint);
      }
      const pasteArea = document.createElement("textarea");
      pasteArea.className = "form-control";
      pasteArea.rows = 4;
      pasteArea.placeholder = "在此粘贴微信群或监控中心发来的隐患文字（如：广西方向K2684+200应急车道有散落轮胎皮）...";
      body.appendChild(App.UI.createFormGroup("粘贴事件原文", pasteArea, { required: true }));

      const footer = document.createDocumentFragment();
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-outline";
      cancelBtn.textContent = "取消";
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "btn btn-primary";
      nextBtn.textContent = "识别并录入";
      footer.appendChild(cancelBtn);
      footer.appendChild(nextBtn);

      const close = App.UI.openModal({
        title: "剪贴板速录事件",
        bodyEl: body,
        footerEl: footer
      });
      cancelBtn.addEventListener("click", close);
      nextBtn.addEventListener("click", function () {
        const raw = pasteArea.value.trim();
        if (!raw) {
          App.UI.showToast("请先粘贴事件文字", "warning");
          pasteArea.focus();
          return;
        }
        close();
        openIssueModal(null, { description: raw });
      });
      global.requestAnimationFrame(function () {
        pasteArea.focus();
      });
    }

    if (navigator.clipboard && typeof navigator.clipboard.readText === "function" && global.isSecureContext) {
      navigator.clipboard.readText().then(
        function (clipText) {
          const text = String(clipText || "").trim();
          if (text) {
            openIssueModal(null, { description: text });
            App.UI.showToast("已读取剪贴板文字并自动识别标签，请确认后录入", "success");
          } else {
            openManualPasteFallback("剪贴板暂无文字内容，可直接在下方粘贴后速录。");
          }
        },
        function () {
          openManualPasteFallback("当前浏览器需手动粘贴，请在下方长按粘贴文字后点击「识别并录入」。");
        }
      );
      return;
    }

    openManualPasteFallback("请在下方粘贴微信群或监控中心发来的隐患文字，系统将自动识别桩号与标签。");
  }

  /**
   * 打开「咨询养护已定时间 · 归档待修」弹窗：
   * 归档后从「沿线顺路」中隐藏避免臃肿，到达截止时间后自动重新出现在沿线顺路并提醒核查。
   * @param {object} item - 事件对象
   * @returns {void}
   */
  function openArchiveRepairModal(item) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "设置与养护单位沟通确定的修复截止时间后，该条报修将在「沿线顺路」中自动归档隐藏；到达截止时间时会自动恢复显示并提醒。";
    body.appendChild(tip);

    const dateInput = document.createElement("input");
    dateInput.type = "datetime-local";
    dateInput.className = "form-control";
    const defaultDate = item.repairPlanDate
      ? new Date(item.repairPlanDate)
      : item.remindAt
        ? new Date(item.remindAt)
        : getOffsetDaysDate(3);
    dateInput.value = App.Utils.toDateTimeLocalValue(defaultDate);

    const quickRow = document.createElement("div");
    quickRow.className = "preset-row";
    [
      { label: "3天后", days: 3 },
      { label: "7天后", days: 7 },
      { label: "15天后", days: 15 },
      { label: "30天后", days: 30 }
    ].forEach(function (q) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm btn-secondary";
      btn.textContent = q.label;
      btn.addEventListener("click", function () {
        const target = getOffsetDaysDate(q.days);
        target.setHours(18, 0, 0, 0);
        dateInput.value = App.Utils.toDateTimeLocalValue(target);
      });
      quickRow.appendChild(btn);
    });

    const dateGroup = App.UI.createFormGroup("养护约定修复截止时间", dateInput, { required: true });
    dateGroup.insertBefore(quickRow, dateInput);
    body.appendChild(dateGroup);

    const replyInput = document.createElement("textarea");
    replyInput.className = "form-control";
    replyInput.placeholder = "选填：记录养护回复（如：计划本周五统一进场更换护栏）";
    body.appendChild(App.UI.createFormGroup("养护沟通备注（选填）", replyInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary";
    confirmBtn.textContent = "确认归档待修";

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);

    const close = App.UI.openModal({
      title: "养护已定时间 · 归档待修",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    confirmBtn.addEventListener("click", function () {
      const iso = App.Utils.toSafeIsoString(dateInput.value);
      if (!iso) {
        App.UI.showToast("请选择有效的修复截止时间", "warning");
        return;
      }
      if (App.PiiGuard?.blockSensitiveWrite([item, replyInput.value])) return;
      const now = Date.now();
      item.archivedInRoute = true;
      item.repairPlanDate = iso;
      item.remindAt = iso;
      item.status = "跟进中";
      item.updatedAt = now;

      const replyText = replyInput.value.trim();
      const logs = normalizeProgressLogs(item.progressLogs);
      logs.push({
        id: App.Utils.generateId("prg"),
        time: getShortTimestamp(new Date(now)),
        text: "已咨询养护并归档待修，约定截止：" + App.Utils.formatDateTime(iso) + (replyText ? "（" + replyText + "）" : "")
      });
      item.progressLogs = logs;

      App.commitData();
      close();
      App.UI.showToast("已归档待修，到期后将自动恢复提醒", "success");
    });
  }

  /**
   * 定位并短暂高亮指定事件卡片（供顶部逾期预警横幅点击跳转使用）。
   * @param {string} issueId - 事件 ID
   * @returns {void}
   */
  function focusIssueCard(issueId) {
    if (!issueId) {
      return;
    }
    const dataAll = App.getData ? App.getData() : null;
    const hit = (dataAll && Array.isArray(dataAll.issues)) ? dataAll.issues.find(function (x) { return x && x.id === issueId; }) : null;
    filterStatus = (hit && isClosedStatus(hit.status)) ? "全部" : "未闭环";
    filterSource = "全部";
    searchKeyword = "";
    highlightedIssueId = issueId;
    App.renderCurrentTab();

    global.requestAnimationFrame(function () {
      const el = document.querySelector('[data-issue-id="' + issueId + '"]');
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      global.setTimeout(function () {
        highlightedIssueId = null;
        if (el) {
          el.classList.remove("is-flash");
        }
      }, 1800);
    });
  }

  // 未闭环 SVG 环形占比图弹窗已独立拆至 js/modules/issues-ratio-modal.js
  function openOpenIssuesRatioModal(scopedIssues, allIssues, scopeLabel) {
    const m = App.Modules && App.Modules["issues-ratio-modal"];
    if (!m || typeof m.openOpenIssuesRatioModal !== "function") return;
    m.openOpenIssuesRatioModal(scopedIssues, allIssues, scopeLabel, function (tagLabel) {
      filterStatus = "未闭环";
      filterTag = tagLabel;
    });
  }


  function render(container) {
    if (typeof App.runSilentCasePiiPurge === "function") {
      App.runSilentCasePiiPurge();
    }
    const data = App.getData();
    const visibleIssues = App.PiiGuard?.filterVisibleRecords(data.issues) || data.issues || [];
    const wrap = document.createElement("div");
    wrap.className = "section-stack issues-page";

    // 顶部暗底分段条：道路事件 | 司机索赔 (X)
    const dcUI = App.DriverClaimsUI || null;
    const dcSummary = dcUI && typeof dcUI.getAlertSummary === "function"
      ? dcUI.getAlertSummary()
      : { openCount: 0, overdueCount: 0, soonCount: 0, urgentCount: 0 };

    const segBar = document.createElement("div");
    segBar.className = "comp-mode-switch dc-issues-switch";
    segBar.setAttribute("role", "tablist");
    [
      { key: "events", label: "道路事件" },
      { key: "driverClaims", label: "司机索赔 (" + dcSummary.openCount + ")", dot: dcSummary.overdueCount > 0 }
    ].forEach(function (tab) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "comp-mode-btn" + (activeIssuesSubTab === tab.key ? " is-active" : "");
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", activeIssuesSubTab === tab.key ? "true" : "false");
      b.textContent = tab.label;
      if (tab.dot) {
        const dot = document.createElement("span");
        dot.className = "dc-tab-overdue-dot";
        dot.setAttribute("aria-hidden", "true");
        b.appendChild(dot);
      }
      b.addEventListener("click", function () {
        if (activeIssuesSubTab !== tab.key) {
          activeIssuesSubTab = tab.key;
          App.renderCurrentTab();
        }
      });
      segBar.appendChild(b);
    });
    wrap.appendChild(segBar);

    if (activeIssuesSubTab === "driverClaims" && dcUI && typeof dcUI.render === "function") {
      dcUI.render(wrap, {
        onMutated: function () { App.renderCurrentTab(); }
      });
      container.appendChild(wrap);
      return;
    }

    if (filterKeyStake) {
      const ksBanner = document.createElement("div");
      ksBanner.className = "alert-banner is-warning";
      ksBanner.style.display = "flex";
      ksBanner.style.alignItems = "center";
      ksBanner.style.justifyContent = "space-between";
      ksBanner.style.gap = "8px";
      const ksTxt = document.createElement("span");
      ksTxt.textContent = "已筛选重点桩号周边：" + filterKeyStake.name + "（±" + Math.round((filterKeyStake.radiusKm || 0.5) * 1000) + "m）";
      const ksClearBtn = document.createElement("button");
      ksClearBtn.type = "button";
      ksClearBtn.className = "btn btn-sm btn-outline";
      ksClearBtn.textContent = "清除筛选";
      ksClearBtn.addEventListener("click", function () {
        filterKeyStake = null;
        App.renderCurrentTab();
      });
      ksBanner.appendChild(ksTxt);
      ksBanner.appendChild(ksClearBtn);
      wrap.appendChild(ksBanner);
    }

    // 已逾期/即将到期统计已由下方深蓝仪表盘胶囊直显并可一键筛选，移除顶部重复的预警大卡片释放首屏高度

    // 按当前班组范围计算顶部仪表盘与筛选胶囊统计（本班 / 全部班组严格与下方列表保持一致）
    const curTeam = getCurrentShiftTeam();
    const curTeamFilter = getActiveTeamFilter();
    const teamScopedIssues = curTeamFilter === "ALL"
      ? visibleIssues
      : visibleIssues.filter(function (it) {
          return it && String(it.shiftTeam || "").trim() === curTeam;
        });

    // 2. 顶部融合仪表盘主卡片（深蓝渐变：上半区统计角标 + 下半区交接班快捷按钮）
    const stats = computeStats(teamScopedIssues);
    const heroCard = document.createElement("section");
    heroCard.className = "issue-hero-dashboard";
    heroCard.setAttribute("aria-label", "事件跟踪仪表盘");

    const heroTop = document.createElement("div");
    heroTop.className = "issue-hero-top";

    const mainStatBtn = document.createElement("button");
    mainStatBtn.type = "button";
    mainStatBtn.className = "issue-hero-main" + (filterStatus === "未闭环" ? " is-active" : "");
    const mainLabel = document.createElement("span");
    mainLabel.className = "issue-hero-main-label";
    mainLabel.textContent = "未闭环";
    const mainNum = document.createElement("span");
    mainNum.className = "issue-hero-main-num";
    mainNum.textContent = String(stats.open);
    mainStatBtn.appendChild(mainLabel);
    mainStatBtn.appendChild(mainNum);
    mainStatBtn.title = "点击查看未闭环事件占比图";
    mainStatBtn.addEventListener("click", function () {
      const scopeDesc = curTeamFilter === "ALL" ? "全部班组" : "本班：" + curTeam;
      openOpenIssuesRatioModal(teamScopedIssues, visibleIssues, scopeDesc);
    });

    const subPills = document.createElement("div");
    subPills.className = "issue-hero-pills";
    [
      { key: "待处理", label: "待处理", count: stats.pending, cls: "" },
      { key: "已逾期", label: "已逾期", count: stats.overdue, cls: stats.overdue > 0 ? " is-overdue" : "" },
      { key: "今日到期", label: "今日到期", count: stats.dueToday, cls: "" }
    ].forEach(function (item) {
      const pillBtn = document.createElement("button");
      pillBtn.type = "button";
      pillBtn.className =
        "issue-hero-pill" + item.cls + (filterStatus === item.key ? " is-active" : "");
      const pLabel = document.createElement("span");
      pLabel.className = "issue-hero-pill-label";
      pLabel.textContent = item.label;
      const pNum = document.createElement("strong");
      pNum.className = "issue-hero-pill-num";
      pNum.textContent = String(item.count);
      pillBtn.appendChild(pLabel);
      pillBtn.appendChild(pNum);
      pillBtn.addEventListener("click", function () {
        filterStatus = filterStatus === item.key ? "未闭环" : item.key;
        App.renderCurrentTab();
      });
      subPills.appendChild(pillBtn);
    });

    heroTop.appendChild(mainStatBtn);
    heroTop.appendChild(subPills);
    heroCard.appendChild(heroTop);

    const heroActions = document.createElement("div");
    heroActions.className = "issue-hero-actions";

    const copySummaryBtn = document.createElement("button");
    copySummaryBtn.type = "button";
    copySummaryBtn.className = "issue-hero-action-btn";
    copySummaryBtn.textContent = "复制汇总";
    copySummaryBtn.title = "复制未闭环事件汇总";
    copySummaryBtn.addEventListener("click", function () {
      const text = buildOpenIssuesReport(teamScopedIssues);
      if (!text) {
        App.UI.showToast("当前没有未闭环事件", "info");
        return;
      }
      App.Utils.copyText(text).then(function (ok) {
        App.UI.showToast(ok ? "已复制未闭环事件汇总，可发群或交接" : "复制失败", ok ? "success" : "error");
      });
    });

    const heroSep = document.createElement("span");
    heroSep.className = "issue-hero-divider";
    heroSep.setAttribute("aria-hidden", "true");

    const pasteImportBtn = document.createElement("button");
    pasteImportBtn.type = "button";
    pasteImportBtn.className = "issue-hero-action-btn";
    pasteImportBtn.textContent = "粘贴导入";
    pasteImportBtn.title = "粘贴速录/导入交接班事件";
    pasteImportBtn.addEventListener("click", function () {
      if (App.HandoverSync && typeof App.HandoverSync.openImportModal === "function") {
        App.HandoverSync.openImportModal();
      }
    });

    heroActions.appendChild(copySummaryBtn);
    heroActions.appendChild(heroSep);
    heroActions.appendChild(pasteImportBtn);
    const heroSep2 = document.createElement("span");
    heroSep2.className = "issue-hero-divider";
    heroSep2.setAttribute("aria-hidden", "true");
    const exportRepairBtn = App.UI.el("button", {
      type: "button",
      className: "issue-hero-action-btn",
      title: "导出报修表 CSV",
      onclick: function () {
        exportRepairTableCsv(visibleIssues);
      }
    }, "导出报修");
    heroActions.appendChild(heroSep2);
    heroActions.appendChild(exportRepairBtn);

    const heroSepMap = document.createElement("span");
    heroSepMap.className = "issue-hero-divider";
    heroSepMap.setAttribute("aria-hidden", "true");
    const heatmapBtn = document.createElement("button");
    heatmapBtn.type = "button";
    heatmapBtn.className = "issue-hero-action-btn";
    heatmapBtn.textContent = "热力图";
    heatmapBtn.title = "打开卫星热力图与离线线性桩号热力条";
    heatmapBtn.addEventListener("click", function () {
      if (App.SatelliteMapUI && typeof App.SatelliteMapUI.openMapModal === "function") {
        App.SatelliteMapUI.openMapModal();
      } else {
        App.UI.showToast("卫星热力图模块尚未加载，请刷新页面重试", "warning");
      }
    });
    heroActions.appendChild(heroSepMap);
    heroActions.appendChild(heatmapBtn);

    const heroSep3 = document.createElement("span");
    heroSep3.className = "issue-hero-divider";
    heroSep3.setAttribute("aria-hidden", "true");
    const damageStatsBtn = App.UI.el("button", {
      type: "button",
      className: "issue-hero-action-btn",
      onclick: function () {
        openDamageStatsModal(visibleIssues);
      }
    }, "路产汇总");
    heroActions.appendChild(heroSep3);
    heroActions.appendChild(damageStatsBtn);
    heroCard.appendChild(heroActions);
    wrap.appendChild(heroCard);

    // 3. 精简紧凑搜索与筛选卡片（含「剪贴板速录」快捷入口，释放纵向空间给事件列表）
    const filterCard = document.createElement("section");
    filterCard.className = "card issue-filter-card";

    const searchRow = document.createElement("div");
    searchRow.className = "issue-search-row";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control issue-search-input";
    searchInput.placeholder = "搜索事件描述、桩号、备注或进展...";
    searchInput.value = searchKeyword;

    searchRow.appendChild(searchInput);
    filterCard.appendChild(searchRow);

    const archivedCount = teamScopedIssues.filter(function (it) {
      return it && !isClosedStatus(it.status) && Boolean(it.archivedInRoute);
    }).length;
    const unfixedRepairCount = teamScopedIssues.filter(function (it) {
      return it && !isClosedStatus(it.status) && Boolean(it.countAsDefectReport || it.repairNo);
    }).length;
    const urgeCount = teamScopedIssues.filter(function (it) {
      return it && !isClosedStatus(it.status) && Boolean(it.isUrge);
    }).length;
    const statusChips = document.createElement("div");
    statusChips.className = "chip-scroll-x issue-filter-row";
    const statusOptions = ["未闭环", "已逾期", "未修复报修", "已催修", "待处理", "跟进中", "已归档待修", "已闭环", "全部"];
    if (filterStatus === "今日到期") {
      statusOptions.splice(2, 0, "今日到期");
    }
    statusOptions.forEach(function (st) {
      const btn = document.createElement("button");
      btn.type = "button";
      let extraCls = "";
      if (st === "已逾期" || st === "已催修") {
        extraCls = " chip-btn-danger";
      } else if (st === "今日到期" || st === "未修复报修") {
        extraCls = " chip-btn-warning";
      }
      btn.className = "chip-btn" + extraCls + (filterStatus === st ? " is-active" : "");
      let labelText = st;
      if (st === "已归档待修" && archivedCount > 0) labelText = "已归档待修 (" + archivedCount + ")";
      else if (st === "未修复报修" && unfixedRepairCount > 0) labelText = "未修复报修 (" + unfixedRepairCount + ")";
      else if (st === "已催修" && urgeCount > 0) labelText = "已催修 (" + urgeCount + ")";
      btn.textContent = labelText;
      btn.addEventListener("click", function () {
        filterStatus = st;
        App.renderCurrentTab();
      });
      statusChips.appendChild(btn);
    });
    filterCard.appendChild(statusChips);

    const tagSet = new Set();
    visibleIssues.forEach(function (it) {
      getIssueAutoTags(it).forEach(function (t) {
        tagSet.add(t);
      });
    });
    const availableTags = Array.from(tagSet);
    if (filterTag !== "全部" && availableTags.indexOf(filterTag) === -1) {
      filterTag = "全部";
    }

    let extraFilterCount = 0;
    if (sortMode !== "time") extraFilterCount += 1;
    if (filterTag !== "全部") extraFilterCount += 1;
    if (filterSource !== "全部") extraFilterCount += 1;

    const moreFilterDetails = document.createElement("details");
    moreFilterDetails.className = "issue-collapse-filter";
    if (extraFilterCount > 0) {
      moreFilterDetails.open = true;
    }
    const moreFilterSummary = document.createElement("summary");
    const teamTagText = curTeamFilter === "ALL" ? "全部班组" : "本班：" + curTeam;
    moreFilterSummary.textContent =
      "更多筛选 / 排序 · " + teamTagText + (extraFilterCount > 0 ? "（+" + extraFilterCount + "）" : "");
    moreFilterDetails.appendChild(moreFilterSummary);

    const teamInMoreRow = document.createElement("div");
    teamInMoreRow.className = "chip-scroll-x issue-filter-row";
    teamInMoreRow.style.marginTop = "6px";
    [
      { key: "CURRENT", label: "本班（" + curTeam + "）" },
      { key: "ALL", label: "全部班组" }
    ].forEach(function (tOpt) {
      const tBtn = document.createElement("button");
      tBtn.type = "button";
      tBtn.className = "chip-btn" + (curTeamFilter === tOpt.key ? " is-active" : "");
      tBtn.textContent = tOpt.label;
      tBtn.addEventListener("click", function () {
        setActiveTeamFilter(tOpt.key);
        App.renderCurrentTab();
      });
      teamInMoreRow.appendChild(tBtn);
    });
    const unassignedIssues = visibleIssues.filter(function (it) {
      return it && !String(it.shiftTeam || "").trim();
    });
    if (unassignedIssues.length > 0) {
      const assignBtn = document.createElement("button");
      assignBtn.type = "button";
      assignBtn.className = "chip-btn";
      assignBtn.style.borderStyle = "dashed";
      assignBtn.textContent = "批量归入本班（" + unassignedIssues.length + "）";
      assignBtn.addEventListener("click", function () {
        App.UI.confirmDialog(
          "批量归入本班",
          "确认将当前 " + unassignedIssues.length + " 条无归属班组的历史事件统一归属到「" + curTeam + "」吗？",
          { confirmText: "确认归入" }
        ).then(function (confirmed) {
          if (!confirmed) return;
          const nowTs = Date.now();
          unassignedIssues.forEach(function (it) {
            it.shiftTeam = curTeam;
            it.updatedAt = nowTs;
          });
          App.commitData();
          App.UI.showToast("已将 " + unassignedIssues.length + " 条事件归入「" + curTeam + "」", "success");
        });
      });
      teamInMoreRow.appendChild(assignBtn);
    }
    moreFilterDetails.appendChild(teamInMoreRow);

    const sortChips = document.createElement("div");
    sortChips.className = "chip-scroll-x issue-filter-row";
    sortChips.style.marginTop = "6px";
    [
      { key: "time", label: "按时间" },
      { key: "stake_asc", label: "按桩号↑" },
      { key: "stake_desc", label: "按桩号↓" }
    ].forEach(function (opt) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (sortMode === opt.key ? " is-active" : "");
      btn.textContent = opt.label;
      btn.addEventListener("click", function () {
        if (sortMode !== opt.key) {
          sortMode = opt.key;
          App.renderCurrentTab();
        }
      });
      sortChips.appendChild(btn);
    });
    moreFilterDetails.appendChild(sortChips);

    if (availableTags.length > 0) {
      const tagChips = document.createElement("div");
      tagChips.className = "chip-scroll-x issue-filter-row";
      ["全部"].concat(availableTags).forEach(function (tg) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn" + (filterTag === tg ? " is-active" : "");
        btn.textContent = tg === "全部" ? "全部标签" : tg;
        btn.addEventListener("click", function () {
          filterTag = tg;
          App.renderCurrentTab();
        });
        tagChips.appendChild(btn);
      });
      moreFilterDetails.appendChild(tagChips);
    }

    // 路段特征标签交叉筛选（按事件自身的 autoTagIds ∪ manualTagIds 快照集合筛选）
    const rfFilterMap = buildRoadTagMap();
    const hasAnyTaggedIssue = visibleIssues.some(function (it) { return getEventRoadTagIds(it).length > 0; });
    const rfFilterOptions = Object.keys(rfFilterMap).map(function (k) { return rfFilterMap[k]; }).filter(function (t) {
      return t && !t.deleted && (t.enabled || filterRoadTagId === t.id);
    });
    if (rfFilterOptions.length > 0 || hasAnyTaggedIssue) {
      const rfFilterRow = document.createElement("div");
      rfFilterRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap;";
      const rfSel = document.createElement("select");
      rfSel.className = "form-control";
      rfSel.style.cssText = "height:32px;font-size:12.5px;max-width:220px;";
      rfSel.title = "按事件自身记录的特征标签快照筛选（可与状态/部门叠加）";
      const allOpt = document.createElement("option");
      allOpt.value = "";
      allOpt.textContent = "全部特征标签";
      rfSel.appendChild(allOpt);
      rfFilterOptions.forEach(function (t) {
        const op = document.createElement("option");
        op.value = t.id;
        op.textContent = t.name + (!t.enabled ? " (已停用)" : "");
        rfSel.appendChild(op);
      });
      rfSel.value = filterRoadTagId;
      rfSel.addEventListener("change", function () {
        filterRoadTagId = rfSel.value || "";
        App.renderCurrentTab();
      });
      rfFilterRow.appendChild(rfSel);
      moreFilterDetails.appendChild(rfFilterRow);
    }

    filterCard.appendChild(moreFilterDetails);

    wrap.appendChild(filterCard);

    // 5. 事件列表容器（局部重绘，保持搜索框输入焦点）
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    wrap.appendChild(listBox);

    function renderIssueList() {
      listBox.textContent = "";
      const filtered = sortIssues(
        filterIssues(visibleIssues, {
          status: filterStatus,
          source: filterSource,
          tag: filterTag,
          roadTagId: filterRoadTagId,
          team: getActiveTeamFilter(),
          keyStake: filterKeyStake,
          keyword: searchKeyword
        }),
        sortMode
      );

      if (filtered.length === 0) {
        const hasAny = visibleIssues.length > 0;
        listBox.appendChild(
          App.UI.createEmptyState(
            !hasAny ? "暂无事件跟踪记录" : filterStatus === "未闭环" ? "当前已全部闭环" : "当前筛选条件下暂无记录",
            !hasAny
              ? "点击右下角蓝色“+”快速录入，或点上方“粘贴速录/导入”一键导入通报/交班事件。"
              : filterStatus === "未闭环"
                ? "所有记录均已闭环，可点击“已闭环”或“全部”查看历史台账。"
                : "可清除搜索关键词或切换上方状态/标签筛选条件。",
            !hasAny ? "快速录入事件" : "",
            function () {
              openIssueModal(null);
            }
          )
        );
        return;
      }

      const roadTagMapOnce = buildRoadTagMap();
      const fragment = document.createDocumentFragment();
      filtered.forEach(function (item) {
        fragment.appendChild(createIssueCard(item, roadTagMapOnce));
      });
      listBox.appendChild(fragment);
    }

    searchInput.addEventListener("input", function () {
      searchKeyword = searchInput.value;
      renderIssueList();
    });

    renderIssueList();
    container.appendChild(wrap);
  }

  /**
   * 构建单条事件卡片（含可编辑/删除进展时间线、闭环时间留痕、顺延提醒与一键复制）。
   * @param {object} item - 事件对象
   * @returns {HTMLElement} 卡片节点
   */
  function createIssueCard(item, roadTagMap) {
    const card = document.createElement("article");
    card.className = "card issue-card" + (highlightedIssueId === item.id ? " is-flash" : "");
    card.setAttribute("data-issue-id", item.id);
    const closed = isClosedStatus(item.status);
    const displayStatus = normalizeStatusLabel(item.status);
    const meta = App.Utils.getReminderMeta(item.remindAt, displayStatus);

    if (meta.state === "overdue") {
      card.style.borderColor = "var(--danger-border)";
      card.style.borderLeftWidth = "4px";
      card.style.borderLeftColor = "var(--danger)";
    } else if (meta.state === "soon") {
      card.style.borderColor = "var(--warning-border)";
      card.style.borderLeftWidth = "4px";
      card.style.borderLeftColor = "var(--warning)";
    }

    const head = document.createElement("div");
    head.className = "card-header";

    const title = document.createElement("h3");
    title.className = "card-title";
    if (meta.state === "overdue") {
      const ovBadge = App.UI.createBadge(meta.label, "danger");
      ovBadge.style.marginRight = "6px";
      ovBadge.style.verticalAlign = "middle";
      title.appendChild(ovBadge);
    }
    title.appendChild(document.createTextNode(item.description || ""));

    const badges = document.createElement("div");
    badges.className = "badge-row";
    badges.style.flexShrink = "0";
    badges.appendChild(App.UI.createBadge(displayStatus, getStatusTone(displayStatus)));
    if (!closed && item.needShiftHandover === true) {
      badges.appendChild(App.UI.createBadge("移交下班", "warning"));
    }

    head.appendChild(title);
    head.appendChild(badges);
    card.appendChild(head);

    const itemTags = getIssueAutoTags(item);
    const pcForLoc = App.Modules && App.Modules["patrol-checks"];
    const locDesc =
      pcForLoc && typeof pcForLoc.describeStakeLocation === "function"
        ? pcForLoc.describeStakeLocation(item)
        : null;
    const tagRow = document.createElement("div");
    tagRow.className = "badge-row";
    tagRow.style.marginTop = "6px";
    // 仅在「全部班组」视图下展示归属班组徽章（已筛选本班时不再重复显示）
    const teamLabel = String(item.shiftTeam || "").trim();
    if (teamLabel && getActiveTeamFilter() === "ALL") {
      tagRow.appendChild(App.UI.createBadge(teamLabel, "primary"));
    }
    if (locDesc && locDesc.badgeLabel) {
      const locBadge = App.UI.createBadge(locDesc.badgeLabel, "primary");
      locBadge.classList.add("issue-loc-badge");
      tagRow.appendChild(locBadge);
    }
    const stakeStrForDedup = String(item.stake || "");
    itemTags.forEach(function (tg) {
      if ((tg === "广州方向" || tg === "广西方向" || tg === "双向") && stakeStrForDedup.indexOf(tg) !== -1) {
        return;
      }
      tagRow.appendChild(App.UI.createBadge(tg, getAutoTagTone(tg)));
    });
    card.appendChild(tagRow);

    const metaRow = document.createElement("div");
    metaRow.className = "card-meta";

    if (item.stake) {
      const stakeEl = document.createElement("span");
      stakeEl.textContent = "桩号/位置：" + item.stake;
      metaRow.appendChild(stakeEl);
    }

    const createdEl = document.createElement("span");
    const firstRegTime = (item.repairDate && String(item.repairDate).trim()) || App.Utils.formatDateTime(item.createdAt);
    createdEl.textContent = "初次登记：" + firstRegTime;
    metaRow.appendChild(createdEl);

    if (item.remindAt && !closed) {
      const remindEl = document.createElement("span");
      remindEl.textContent = "截止/提醒：" + App.Utils.formatDateTime(item.remindAt);
      metaRow.appendChild(remindEl);
    }

    if (closed && item.closedAt) {
      const closedEl = document.createElement("span");
      closedEl.style.color = "var(--success)";
      closedEl.style.fontWeight = "600";
      closedEl.textContent = "闭环：" + App.Utils.formatDateTime(item.closedAt);
      metaRow.appendChild(closedEl);
    }

    if (meta.state !== "none" && meta.state !== "overdue") {
      const tone = meta.state === "soon" ? "warning" : "primary";
      metaRow.appendChild(App.UI.createBadge(meta.label, tone));
    }
    card.appendChild(metaRow);

    // 路段特征标签紧凑展示（仅在事件有 autoTagIds / manualTagIds 时渲染，零多余高度）
    const evAutoIds = Array.isArray(item.autoTagIds) ? item.autoTagIds : [];
    const evManIds = Array.isArray(item.manualTagIds) ? item.manualTagIds : [];
    if (evAutoIds.length > 0 || evManIds.length > 0) {
      const rtMap = roadTagMap || buildRoadTagMap();
      const rtRow = document.createElement("div");
      rtRow.className = "rf-event-tag-row";
      evAutoIds.forEach(function (tid) {
        const td = rtMap[tid];
        const sp = document.createElement("span");
        sp.className = "rf-tag-badge" + (td && !td.enabled ? " is-disabled-tag" : "");
        sp.title = "自动匹配快照";
        const dt = document.createElement("span");
        dt.className = "rf-tag-dot";
        dt.style.background = td && td.color ? td.color : "#64748B";
        sp.appendChild(dt);
        sp.appendChild(document.createTextNode(td && !td.deleted ? td.name : "已删标签"));
        rtRow.appendChild(sp);
      });
      evManIds.forEach(function (tid) {
        if (evAutoIds.indexOf(tid) !== -1) return;
        const td = rtMap[tid];
        const sp = document.createElement("span");
        sp.className = "rf-tag-badge" + (td && !td.enabled ? " is-disabled-tag" : "");
        sp.title = "人工补充标签";
        const dt = document.createElement("span");
        dt.className = "rf-tag-dot";
        dt.style.background = td && td.color ? td.color : "#64748B";
        sp.appendChild(dt);
        sp.appendChild(document.createTextNode(td && !td.deleted ? td.name : "已删标签"));
        rtRow.appendChild(sp);
      });
      card.appendChild(rtRow);
    }

    if (item.note) {
      const cleanNote = String(item.note).trim().replace(/^(?:备注[：:]\s*)+/, "");
      if (cleanNote) {
        const note = document.createElement("p");
        note.className = "card-note";
        note.textContent = "备注：" + cleanNote;
        card.appendChild(note);
      }
    }

    // 跟进进展时间线展示（支持每条随时编辑 / 删除）
    const logs = normalizeProgressLogs(item.progressLogs);
    if (logs.length > 0) {
      const timeline = document.createElement("div");
      timeline.className = "progress-timeline";
      const tlTitle = document.createElement("div");
      tlTitle.className = "progress-timeline-title";
      tlTitle.textContent = "跟进进展（" + logs.length + "）";
      timeline.appendChild(tlTitle);

      logs.forEach(function (entry) {
        const line = document.createElement("div");
        line.className = "progress-timeline-item progress-timeline-editable";

        const contentWrap = document.createElement("div");
        contentWrap.className = "progress-timeline-content";
        if (entry.time) {
          const tSpan = document.createElement("span");
          tSpan.className = "progress-timeline-time";
          tSpan.textContent = entry.time;
          contentWrap.appendChild(tSpan);
        }
        const txtSpan = document.createElement("span");
        txtSpan.textContent = entry.text;
        contentWrap.appendChild(txtSpan);

        const ops = document.createElement("div");
        ops.className = "progress-timeline-ops";

        const editLogBtn = document.createElement("button");
        editLogBtn.type = "button";
        editLogBtn.className = "progress-op-btn";
        editLogBtn.textContent = "编辑";
        editLogBtn.addEventListener("click", function () {
          openEditProgressModal(item, entry);
        });

        const delLogBtn = document.createElement("button");
        delLogBtn.type = "button";
        delLogBtn.className = "progress-op-btn is-danger";
        delLogBtn.textContent = "删除";
        delLogBtn.addEventListener("click", function () {
          confirmDeleteProgress(item, entry);
        });

        ops.appendChild(editLogBtn);
        ops.appendChild(delLogBtn);

        line.appendChild(contentWrap);
        line.appendChild(ops);
        timeline.appendChild(line);
      });
      card.appendChild(timeline);
    }

    const hasAfterPhotos = Array.isArray(item.afterImageIds) && item.afterImageIds.length > 0;
    const photoStrip = App.UI.createImageStrip({
      imageIds: item.imageIds,
      onDeleteImage: function (deletedId) {
        item.imageIds = (item.imageIds || []).filter(function (id) {
          return id !== deletedId;
        });
        item.updatedAt = Date.now();
        if (App.ImageStore) {
          App.ImageStore.deleteImage(deletedId);
        }
        App.commitData();
        App.UI.showToast("已删除该现场照片", "info");
      }
    });
    if (photoStrip && hasAfterPhotos) {
      const compareBox = document.createElement("div");
      compareBox.className = "form-row-2";
      compareBox.style.marginTop = "8px";

      const beforeCol = document.createElement("div");
      const bLbl = document.createElement("div");
      bLbl.className = "text-muted";
      bLbl.style.fontSize = "12px";
      bLbl.style.fontWeight = "600";
      bLbl.textContent = "整改前";
      beforeCol.appendChild(bLbl);
      beforeCol.appendChild(photoStrip);

      const afterCol = document.createElement("div");
      const aLbl = document.createElement("div");
      aLbl.className = "text-muted";
      aLbl.style.fontSize = "12px";
      aLbl.style.fontWeight = "600";
      aLbl.style.color = "var(--success)";
      aLbl.textContent = "整改后";
      afterCol.appendChild(aLbl);
      const afterStrip = App.UI.createImageStrip({
        imageIds: item.afterImageIds,
        onDeleteImage: function (deletedId) {
          item.afterImageIds = (item.afterImageIds || []).filter(function (id) {
            return id !== deletedId;
          });
          item.updatedAt = Date.now();
          if (App.ImageStore) App.ImageStore.deleteImage(deletedId);
          App.commitData();
          App.UI.showToast("已删除整改后照片", "info");
        }
      });
      if (afterStrip) afterCol.appendChild(afterStrip);

      compareBox.appendChild(beforeCol);
      compareBox.appendChild(afterCol);
      card.appendChild(compareBox);
    } else if (photoStrip) {
      card.appendChild(photoStrip);
    } else if (hasAfterPhotos) {
      const afterOnly = App.UI.createImageStrip({
        imageIds: item.afterImageIds,
        onDeleteImage: function (deletedId) {
          item.afterImageIds = (item.afterImageIds || []).filter(function (id) {
            return id !== deletedId;
          });
          item.updatedAt = Date.now();
          if (App.ImageStore) App.ImageStore.deleteImage(deletedId);
          App.commitData();
          App.UI.showToast("已删除整改后照片", "info");
        }
      });
      if (afterOnly) {
        const aLbl = document.createElement("div");
        aLbl.className = "text-muted";
        aLbl.style.fontSize = "12px";
        aLbl.style.color = "var(--success)";
        aLbl.textContent = "整改后照片：";
        card.appendChild(aLbl);
        card.appendChild(afterOnly);
      }
    }

    const actions = document.createElement("div");
    actions.className = "card-actions";

    if (!closed) {
      const progressBtn = document.createElement("button");
      progressBtn.type = "button";
      progressBtn.className = "btn btn-sm btn-secondary";
      progressBtn.textContent = "写进展";
      progressBtn.addEventListener("click", function () {
        openProgressModal(item);
      });
      actions.appendChild(progressBtn);
    }

    if (displayStatus === "待处理") {
      const followBtn = document.createElement("button");
      followBtn.type = "button";
      followBtn.className = "btn btn-sm btn-outline";
      followBtn.textContent = "转跟进";
      followBtn.addEventListener("click", function () {
        item.status = "跟进中";
        item.updatedAt = Date.now();
        App.commitData();
        App.UI.showToast("已转为跟进中", "info");
      });
      actions.appendChild(followBtn);
    }

    if (!closed) {
      const doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "btn btn-sm btn-primary";
      doneBtn.textContent = "一键闭环";
      doneBtn.addEventListener("click", function () {
        const now = Date.now();
        item.status = "已闭环";
        item.closedAt = now;
        item.updatedAt = now;
        App.commitData();
        const isRepair = Boolean(item.countAsDefectReport || item.repairNo);
        if (isRepair && App.UI && typeof App.UI.confirmDialog === "function") {
          const summaryLine = [item.repairNo ? "单号：" + item.repairNo : "", item.stake || "", item.description || ""]
            .filter(Boolean)
            .join(" · ");
          App.UI.confirmDialog(
            "报修已闭环 · 请填在线表格",
            "该条报修已标记闭环，请记得前往在线表格填写相关资料。\n\n" + summaryLine,
            { confirmText: "复制表行", cancelText: "稍后再填" }
          ).then(function (ok) {
            if (ok && typeof buildRepairTableRowTsv === "function") {
              App.Utils.copyText(buildRepairTableRowTsv(item, 1)).then(function (copied) {
                App.UI.showToast(copied ? "已复制 WPS 12 列报修表行，直接粘贴即可" : "复制失败，请手动复制", copied ? "success" : "warning");
              });
            }
          });
        } else if (isRepair) {
          App.UI.showToast("报修已闭环！请记得前往在线表格填写相关资料", "warning");
        } else {
          App.UI.showToast("已一键闭环并记录办结时间", "success");
        }
      });
      actions.appendChild(doneBtn);
    } else {
      const reopenBtn = document.createElement("button");
      reopenBtn.type = "button";
      reopenBtn.className = "btn btn-sm btn-outline";
      reopenBtn.textContent = "恢复跟进";
      reopenBtn.addEventListener("click", function () {
        item.status = "跟进中";
        item.closedAt = "";
        item.updatedAt = Date.now();
        App.commitData();
        App.UI.showToast("已恢复为跟进中", "info");
      });
      actions.appendChild(reopenBtn);
    }

    if (item.archivedInRoute && !closed) {
      const dueTs = item.repairPlanDate ? new Date(item.repairPlanDate).getTime() : NaN;
      const isDue = !Number.isNaN(dueTs) && Date.now() >= dueTs;
      const archWrap = document.createElement("div");
      archWrap.style.marginTop = "6px";
      archWrap.appendChild(
        App.UI.createBadge(
          isDue
            ? "已到修复期限"
            : "已归档待修" + (item.repairPlanDate ? " · 截止 " + App.Utils.formatDateTime(item.repairPlanDate) : ""),
          isDue ? "danger" : "neutral"
        )
      );
      card.appendChild(archWrap);
    }

    if (item.remindAt && !closed) {
      const postponeBtn = document.createElement("button");
      postponeBtn.type = "button";
      postponeBtn.className = "btn btn-sm btn-outline";
      postponeBtn.textContent = "改期";
      postponeBtn.addEventListener("click", function () {
        openPostponeModal(item);
      });
      actions.appendChild(postponeBtn);
    }

    if (!closed) {
      const archBtn = document.createElement("button");
      archBtn.type = "button";
      archBtn.className = "btn btn-sm btn-outline";
      archBtn.textContent = item.archivedInRoute ? "取消归档" : "归档待修";
      archBtn.addEventListener("click", function () {
        if (item.archivedInRoute) {
          item.archivedInRoute = false;
          item.updatedAt = Date.now();
          App.commitData();
          App.UI.showToast("已取消归档，将重新显示在沿线顺路中", "info");
        } else {
          openArchiveRepairModal(item);
        }
      });
      actions.appendChild(archBtn);
    }

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-sm btn-outline";
    copyBtn.textContent = "复制";
    copyBtn.addEventListener("click", function () {
      App.Utils.copyText(buildSingleIssueText(item)).then(function (ok) {
        App.UI.showToast(ok ? "已复制该条事件文本" : "复制失败", ok ? "success" : "error");
      });
    });
    actions.appendChild(copyBtn);

    if (item.countAsDefectReport || item.repairNo) {
      const copyGroupBtn = App.UI.el("button", {
        type: "button",
        className: "btn btn-sm btn-primary",
        onclick: function () {
          const msg = buildRepairGroupText(item);
          if (App.ActionBus && typeof App.ActionBus.copyGroupMessage === "function") {
            App.ActionBus.copyGroupMessage({
              text: msg,
              sendType: "repairReport",
              label: "报修发群",
              stake: item.stake || "",
              successMsg: "已复制报修发群文本（含单号）"
            });
          } else {
            App.Utils.copyText(msg).then(function (ok) {
              App.UI.showToast(ok ? "已复制报修发群文本（含单号）" : "复制失败", ok ? "success" : "error");
            });
          }
        }
      }, "发群");
      actions.appendChild(copyGroupBtn);

      const copyRowBtn = App.UI.el("button", {
        type: "button",
        className: "btn btn-sm btn-secondary",
        onclick: function () {
          const tsv = buildRepairTableRowTsv(item, 1);
          App.Utils.copyText(tsv).then(function (ok) {
            App.UI.showToast(ok ? "已复制 WPS 12 列报修表行，直接粘贴即可" : "复制失败", ok ? "success" : "error");
          });
        }
      }, "复制表行");
      actions.appendChild(copyRowBtn);
    } else if (App.ActionBus && typeof App.ActionBus.openGroupSend === "function") {
      const quickSendBtn = App.UI.el("button", {
        type: "button",
        className: "btn btn-sm btn-outline",
        onclick: function () {
          const dirM = String(item.description || "").match(/(广州方向|广西方向|双向)/);
          App.ActionBus.openGroupSend({
            stake: item.stake || extractStakeText(item.description),
            direction: dirM ? dirM[1] : ""
          });
        }
      }, "发群");
      actions.appendChild(quickSendBtn);
    }

    const checklistMod = App.Modules && App.Modules["issues-checklist-modal"];
    const hasChecklist = Array.isArray(item.checklist) && item.checklist.length > 0;
    if ((item.countAsDefectReport || item.repairNo || hasChecklist) && checklistMod && typeof checklistMod.openChecklistModal === "function") {
      const cStats = checklistMod.getChecklistStats(item);
      const chkBtn = App.UI.el("button", {
        type: "button",
        className: "btn btn-sm " + (hasChecklist ? "btn-outline" : "btn-ghost-subtle"),
        onclick: function () {
          checklistMod.openChecklistModal(item);
        }
      }, hasChecklist ? "附表(" + cStats.done + "/" + cStats.total + ")" : "附表清单");
      actions.appendChild(chkBtn);
    }

    if (item.quickReportDraft && App.Modules && App.Modules["quick-report"] && typeof App.Modules["quick-report"].openQuickReportModal === "function") {
      const continueReportBtn = App.UI.el("button", {
        type: "button",
        className: "btn btn-sm btn-secondary",
        onclick: function () {
          App.Modules["quick-report"].openQuickReportModal({
            existingIssue: item,
            draft: item.quickReportDraft,
            stake: item.quickReportDraft.stake || item.stake || "",
            direction: item.quickReportDraft.direction || ""
          });
        }
      }, "续报/完善快报");
      actions.appendChild(continueReportBtn);
    }

    const hasRoadDamage =
      Boolean(item.quickReportDraft) ||
      /路产受损|路产损坏|损坏路产|赔补偿|交通事故/.test([item.description, item.note].filter(Boolean).join(" "));
    if (hasRoadDamage && App.Modules && App.Modules["shift-stats"] && typeof App.Modules["shift-stats"].openCompensationTab === "function") {
      const goCompBtn = App.UI.el("button", {
        type: "button",
        className: "btn btn-sm btn-secondary",
        onclick: function () {
          const rawStake = (item.quickReportDraft && item.quickReportDraft.stake) || item.stake || "";
          const rawDir = (item.quickReportDraft && item.quickReportDraft.direction) || "";
          if (App.ActionBus && typeof App.ActionBus.openCompensation === "function") {
            App.ActionBus.openCompensation({ stake: rawStake, direction: rawDir });
          } else {
            App.Modules["shift-stats"].openCompensationTab({ stake: rawStake, direction: rawDir });
          }
        }
      }, "去算赔补偿 ›");
      actions.appendChild(goCompBtn);
    }

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-sm btn-outline";
    editBtn.textContent = "编辑";
    editBtn.addEventListener("click", function () {
      openIssueModal(item);
    });
    actions.appendChild(editBtn);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-sm btn-danger-outline";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", function () {
      App.UI.confirmDialog("确认删除", "确定要删除这条事件记录吗？删除后无法恢复。", {
        confirmText: "删除",
        danger: true
      }).then(function (confirmed) {
        if (!confirmed) {
          return;
        }
        const data = App.getData();
        data.issues = data.issues.filter(function (x) {
          return x.id !== item.id;
        });
        if (App.Sync && typeof App.Sync.recordTombstone === "function") {
          App.Sync.recordTombstone(item.id);
        }
        // 若该事件曾计入当班设施缺陷报修，删除时同步扣减对应班次 1 处
        if (
          item.countAsDefectReport &&
          item.reportedShiftDate &&
          item.reportedShiftKey &&
          App.Modules &&
          App.Modules["shift-stats"] &&
          App.Modules["shift-stats"].adjustFacilityDefects
        ) {
          App.Modules["shift-stats"].adjustFacilityDefects(item.reportedShiftDate, item.reportedShiftKey, -1);
        }
        if (App.ImageStore && Array.isArray(item.imageIds) && item.imageIds.length > 0) {
          App.ImageStore.deleteImages(item.imageIds);
        }
        App.commitData();
        App.UI.showToast("已删除事件记录", "info");
      });
    });
    actions.appendChild(delBtn);

    card.appendChild(actions);
    return card;
  }

  /**
   * 按重点桩号及半径筛选事件跟踪列表（供「重要桩号 → 看事件」一键跳转）。
   * @param {string} name - 重点桩号名称
   * @param {number} centerKm - 中心公里数值
   * @param {number} [radiusKm=0.5] - 半径（公里）
   * @returns {void}
   */
  function focusByKeyStake(name, centerKm, radiusKm) {
    filterKeyStake = {
      name: String(name || ""),
      centerKm: Number(centerKm),
      radiusKm: typeof radiusKm === "number" ? radiusKm : 0.5
    };
    filterStatus = "全部";
    filterSource = "全部";
    filterTag = "全部";
    searchKeyword = "";
  }

  function openDriverClaimsTab(filterKey) {
    activeIssuesSubTab = "driverClaims";
    if (filterKey && App.DriverClaimsUI && typeof App.DriverClaimsUI.setFilter === "function") {
      App.DriverClaimsUI.setFilter(filterKey);
    }
    if (typeof App.switchTab === "function") {
      App.switchTab("issues");
    } else if (typeof App.renderCurrentTab === "function") {
      App.renderCurrentTab();
    }
  }

  function getFabConfig() {
    if (activeIssuesSubTab === "driverClaims" && App.DriverClaimsUI && typeof App.DriverClaimsUI.openClaimModal === "function") {
      return {
        label: "新增司机涉赔跟进",
        action: function () {
          App.DriverClaimsUI.openClaimModal(null);
        }
      };
    }
    return {
      label: "新增事件",
      action: function () {
        openIssueModal(null);
      }
    };
  }

  App.Modules = App.Modules || {};
  App.Modules.issues = {
    getFabConfig: getFabConfig,
    openDriverClaimsTab: openDriverClaimsTab,
    normalizeProgressLogs: normalizeProgressLogs,
    getShortTimestamp: getShortTimestamp,
    getShiftEndReminderDate: getShiftEndReminderDate,
    getOffsetDaysDate: getOffsetDaysDate,
    getIssueAutoTags: getIssueAutoTags,
    render: render,
    openIssueModal: openIssueModal,
    openClipboardQuickIssue: openClipboardQuickIssue,
    focusIssueCard: focusIssueCard,
    focusByKeyStake: focusByKeyStake,
    getUrgentIssues: getUrgentIssues,
    computeStats: computeStats,
    filterIssues: filterIssues,
    sortIssues: sortIssues,
    parseStakeValue: parseStakeValue,
    extractAutoTags: extractAutoTags,
    getIssueAutoTags: getIssueAutoTags,
    getShiftEndReminderDate: getShiftEndReminderDate,
    getOffsetDaysDate: getOffsetDaysDate,
    normalizeProgressLogs: normalizeProgressLogs,
    formatIssueReportLine: formatIssueReportLine,
    buildSingleIssueText: buildSingleIssueText,
    buildOpenIssuesReport: buildOpenIssuesReport,
    buildRepairTableRowFields: buildRepairTableRowFields,
    buildRepairTableRowTsv: buildRepairTableRowTsv,
    exportRepairTableCsv: exportRepairTableCsv,
    generateNextRepairNo: generateNextRepairNo,
    extractRepairHandler: extractRepairHandler,
    extractStakeText: extractStakeText,
    shouldAutoCheckDefectReport: shouldAutoCheckDefectReport
  };
})(window);
