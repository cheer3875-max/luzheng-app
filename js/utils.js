(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  /**
   * 生成带前缀的唯一标识符。
   * 优先使用 crypto.randomUUID，在非 HTTPS 或旧移动端浏览器下自动回退。
   * @param {string} [prefix="id"] - 业务前缀
   * @returns {string} 唯一 ID
   */
  function generateId(prefix) {
    const tag = prefix || "id";
    if (global.crypto && typeof global.crypto.randomUUID === "function") {
      return tag + "_" + global.crypto.randomUUID();
    }
    return tag + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  }

  /**
   * 两位补零辅助函数。
   * @param {number} num - 非负整数
   * @returns {string} 至少两位的字符串
   */
  function pad2(num) {
    return String(num).padStart(2, "0");
  }

  /**
   * 将 Date 或时间字符串格式化为“YYYY-MM-DD HH:mm”。
   * @param {Date|string|number} value - 日期对象、ISO 字符串或时间戳
   * @returns {string} 格式化后的中文习惯日期时间，无效值返回空字符串
   */
  function formatDateTime(value) {
    if (!value) {
      return "";
    }
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    return (
      date.getFullYear() +
      "-" +
      pad2(date.getMonth() + 1) +
      "-" +
      pad2(date.getDate()) +
      " " +
      pad2(date.getHours()) +
      ":" +
      pad2(date.getMinutes())
    );
  }

  /**
   * 将 Date 转为 <input type="datetime-local"> 所需的本地时间格式“YYYY-MM-DDTHH:mm”。
   * @param {Date|string|number} value - 日期值
   * @returns {string} datetime-local 输入框值
   */
  function toDateTimeLocalValue(value) {
    if (!value) {
      return "";
    }
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    return (
      date.getFullYear() +
      "-" +
      pad2(date.getMonth() + 1) +
      "-" +
      pad2(date.getDate()) +
      "T" +
      pad2(date.getHours()) +
      ":" +
      pad2(date.getMinutes())
    );
  }

  /**
   * 安全地将日期值转为 ISO 字符串；遇到无效日期返回空字符串而不抛 RangeError。
   * @param {Date|string|number} value - 原始日期值
   * @returns {string} ISO 时间字符串或空字符串
   */
  function toSafeIsoString(value) {
    if (!value) {
      return "";
    }
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    return date.toISOString();
  }

  /**
   * 将时间值格式化为“MM月DD日 HH:mm”（兼容“MM-DD HH:mm”简写与标准 ISO 字符串）。
   * @param {Date|string|number} value - 日期对象、简写月日时分或 ISO 字符串
   * @returns {string} 中文月日时分文本
   */
  function formatMonthDayTime(value) {
    if (!value) {
      return "";
    }
    if (typeof value === "string") {
      const m = value.trim().match(/^(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{1,2})$/);
      if (m) {
        return pad2(Number(m[1])) + "月" + pad2(Number(m[2])) + "日 " + pad2(Number(m[3])) + ":" + pad2(Number(m[4]));
      }
    }
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return String(value);
    }
    return (
      pad2(date.getMonth() + 1) +
      "月" +
      pad2(date.getDate()) +
      "日 " +
      pad2(date.getHours()) +
      ":" +
      pad2(date.getMinutes())
    );
  }

  /**
   * 获取当前日期字符串“YYYY-MM-DD”。
   * @param {Date} [date=new Date()] - 日期对象
   * @returns {string} 年-月-日
   */
  function formatDateOnly(date) {
    const d = date || new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  /**
   * 根据日期字符串“YYYY-MM-DD”或 Date 对象解析本地星期信息，避免 UTC 偏移导致星期错位。
   * @param {string|Date} [value=new Date()] - 日期字符串或 Date 对象
   * @returns {{day: number, label: string}} day（0=周日..6=周六）与中文星期文案
   */
  function getWeekdayInfo(value) {
    const names = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    let d = null;
    if (value instanceof Date) {
      d = value;
    } else if (typeof value === "string") {
      const m = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (m) {
        d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      }
    }
    if (!d || Number.isNaN(d.getTime())) {
      d = new Date();
    }
    const day = d.getDay();
    return {
      day: day,
      label: names[day] || ""
    };
  }

  /**
   * 获取当前日期所在自然周（以周一为每周起点）的周一日期键“YYYY-MM-DD”。
   * 用于每周固定工作跨自然周自动重置，避免跨年周数编号歧义。
   * @param {Date} [date=new Date()] - 日期对象
   * @returns {string} 所在周周一的“YYYY-MM-DD”
   */
  function getCurrentWeekKey(date) {
    const base = date ? new Date(date.getTime()) : new Date();
    const day = base.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    base.setDate(base.getDate() + diffToMonday);
    return formatDateOnly(base);
  }

  /**
   * 获取当前月份键“YYYY-MM”。
   * @param {Date} [date=new Date()] - 日期对象
   * @returns {string} 年-月键
   */
  function getCurrentMonthKey(date) {
    const d = date || new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1);
  }

  /**
   * 将“YYYY-MM”转为中文月份展示“YYYY年M月”。
   * @param {string} monthKey - 月份键
   * @returns {string} 中文月份文案
   */
  function formatMonthLabel(monthKey) {
    const parts = String(monthKey || "").split("-");
    if (parts.length !== 2) {
      return monthKey || "";
    }
    return parts[0] + "年" + Number(parts[1]) + "月";
  }

  /**
   * 将毫秒差值格式化为易读的中文时长（如“2天3小时”或“45分钟”）。
   * @param {number} absMs - 绝对毫秒数
   * @returns {string} 中文时长文本
   */
  function formatDuration(absMs) {
    const totalMinutes = Math.max(1, Math.floor(absMs / 60000));
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const minutes = totalMinutes % 60;

    if (days > 0) {
      return hours > 0 ? days + "天" + hours + "小时" : days + "天";
    }
    if (hours > 0) {
      return minutes > 0 ? hours + "小时" + minutes + "分钟" : hours + "小时";
    }
    return minutes + "分钟";
  }

  /**
   * 计算事件事项的提醒状态与倒计时/逾期文案。
   * 已闭环（含历史“已销号”）或未设提醒的事项不触发逾期预警。
   * @param {string} remindAt - ISO 或 datetime-local 时间字符串
   * @param {string} status - 事件状态
   * @returns {{state: "none"|"overdue"|"soon"|"normal", label: string}} 提醒元信息
   */
  function getReminderMeta(remindAt, status) {
    if (!remindAt || status === "已闭环" || status === "已销号") {
      return { state: "none", label: "" };
    }
    const target = new Date(remindAt).getTime();
    if (Number.isNaN(target)) {
      return { state: "none", label: "" };
    }
    const diff = target - Date.now();
    if (diff < 0) {
      return { state: "overdue", label: "已逾期 " + formatDuration(Math.abs(diff)) };
    }
    // 24 小时内归类为“即将到期”，便于巡查人员提前处置
    if (diff <= 24 * 60 * 60 * 1000) {
      return { state: "soon", label: "剩余 " + formatDuration(diff) };
    }
    return { state: "normal", label: "剩余 " + formatDuration(diff) };
  }

  /**
   * 计算精确到分的金额，避免二进制浮点运算误差（如 0.1 + 0.2）。
   * @param {number} value - 原始数值
   * @returns {number} 保留两位小数的数值
   */
  function roundMoney(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return 0;
    }
    return Math.round((num + Number.EPSILON) * 100) / 100;
  }

  /**
   * 格式化金额为两位小数字符串。
   * @param {number} value - 金额数值
   * @returns {string} 两位小数文本
   */
  function formatMoney(value) {
    return roundMoney(value).toFixed(2);
  }

  /**
   * 清洗电话号码以生成合规的 tel: 协议链接。
   * @param {string} phone - 原始电话号码
   * @returns {string} 仅保留数字、+、*、# 的号码串
   */
  function sanitizePhone(phone) {
    return String(phone || "").replace(/[^\d+*#]/g, "");
  }

  /**
   * 转义 iCalendar (.ics) 文本字段中的保留字符。
   * @param {string} text - 原始文本
   * @returns {string} 符合 RFC 5545 的转义文本
   */
  function escapeIcsText(text) {
    return String(text || "")
      .replace(/\\/g, "\\\\")
      .replace(/\r?\n/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");
  }

  /**
   * 将 Date 转为 iCalendar UTC 时间戳“YYYYMMDDTHHMMSSZ”。
   * @param {Date} date - 日期对象
   * @returns {string} ICS UTC 时间字符串
   */
  function toIcsUtc(date) {
    return (
      date.getUTCFullYear() +
      pad2(date.getUTCMonth() + 1) +
      pad2(date.getUTCDate()) +
      "T" +
      pad2(date.getUTCHours()) +
      pad2(date.getUTCMinutes()) +
      pad2(date.getUTCSeconds()) +
      "Z"
    );
  }

  /**
   * 为带提醒时间的问题生成标准 iCalendar (.ics) 文件并触发下载。
   * 包含 VALARM 提醒，导入手机系统日历后可准时响铃。
   * @param {{id: string, description: string, stake: string, source: string, status: string, note: string, remindAt: string}} issue - 问题记录
   * @returns {boolean} 是否成功触发下载
   */
  function downloadIssueIcs(issue) {
    if (!issue || !issue.remindAt) {
      return false;
    }
    const startDate = new Date(issue.remindAt);
    if (Number.isNaN(startDate.getTime())) {
      return false;
    }
    const endDate = new Date(startDate.getTime() + 30 * 60 * 1000);
    const nowDate = new Date();

    const summary = "[路政待办] " + (issue.description || "未命名问题");
    const descParts = [
      "来源：" + (issue.source || "未填写"),
      "状态：" + (issue.status || "待处理"),
      issue.stake ? "桩号/位置：" + issue.stake : "",
      issue.note ? "备注：" + issue.note : ""
    ].filter(Boolean);

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Luzheng Workbench//Road Admin//ZH-CN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:" + escapeIcsText(issue.id) + "@luzheng-workbench",
      "DTSTAMP:" + toIcsUtc(nowDate),
      "DTSTART:" + toIcsUtc(startDate),
      "DTEND:" + toIcsUtc(endDate),
      "SUMMARY:" + escapeIcsText(summary),
      issue.stake ? "LOCATION:" + escapeIcsText(issue.stake) : "",
      "DESCRIPTION:" + escapeIcsText(descParts.join("\n")),
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:" + escapeIcsText(summary),
      "TRIGGER:PT0M",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR"
    ].filter(Boolean);

    const content = lines.join("\r\n");
    triggerBlobDownload(content, "路政提醒-" + formatDateOnly(startDate) + ".ics", "text/calendar;charset=utf-8");
    return true;
  }

  /**
   * 触发浏览器下载文本或 JSON 文件。
   * @param {string} content - 文件文本内容
   * @param {string} filename - 下载文件名
   * @param {string} mimeType - MIME 类型
   * @returns {void}
   */
  function triggerBlobDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    // 延迟释放对象 URL，防止部分移动端浏览器尚未启动下载即被回收
    global.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  /**
   * 复制纯文本到剪贴板；优先使用 Clipboard API，在非安全上下文（如 file://）下自动降级。
   * @param {string} text - 待复制文本
   * @returns {Promise<boolean>} 是否复制成功
   */
  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && global.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return fallbackCopyText(text);
        }
      );
    }
    return Promise.resolve(fallbackCopyText(text));
  }

  /**
   * 剪贴板降级复制实现。
   * @param {string} text - 待复制文本
   * @returns {boolean} 是否成功
   */
  function fallbackCopyText(text) {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "readonly");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(textarea);
      return Boolean(copied);
    } catch (error) {
      console.error("[luzheng] 复制文本失败:", error);
      return false;
    }
  }

  /**
   * 读取当前中队配置的「方向称谓统一映射」，缺失时回退默认配置。
   * @returns {{ascLabel: string, ascAliases: string, descLabel: string, descAliases: string}}
   */
  function getDirectionMapping() {
    const fallback = {
      ascLabel: "广州方向",
      ascAliases: "上行,南行,广向,往广州,广州",
      descLabel: "广西方向",
      descAliases: "下行,北行,怀集方向,怀集,桂向,往广西,往怀集,广西"
    };
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    const dm = cfg && cfg.directionMapping && typeof cfg.directionMapping === "object"
      ? cfg.directionMapping
      : null;
    if (!dm) {
      return fallback;
    }
    return {
      ascLabel: typeof dm.ascLabel === "string" && dm.ascLabel.trim() ? dm.ascLabel.trim() : fallback.ascLabel,
      ascAliases: typeof dm.ascAliases === "string" ? dm.ascAliases.trim() : fallback.ascAliases,
      descLabel: typeof dm.descLabel === "string" && dm.descLabel.trim() ? dm.descLabel.trim() : fallback.descLabel,
      descAliases: typeof dm.descAliases === "string" ? dm.descAliases.trim() : fallback.descAliases
    };
  }

  function parseAliasList(aliasText) {
    return String(aliasText || "")
      .split(/[,，、;\s]+/)
      .map(function (item) {
        return item.trim();
      })
      .filter(Boolean);
  }

  /**
   * 将任意方向称谓（南行/北行/上行/下行/怀集方向/桂向等）统一转换为中队配置的显示名称。
   * 无法匹配时保留原值（如「双向」原样保留）。
   * @param {string} rawDir - 原始方向字符串
   * @returns {string} 统一后的方向名称
   */
  function normalizeDirection(rawDir) {
    const s = String(rawDir || "").trim();
    if (!s) {
      return "";
    }
    const dm = getDirectionMapping();
    const ascAliases = [dm.ascLabel].concat(parseAliasList(dm.ascAliases));
    const descAliases = [dm.descLabel].concat(parseAliasList(dm.descAliases));

    // 先做精确匹配
    if (ascAliases.indexOf(s) !== -1) {
      return dm.ascLabel;
    }
    if (descAliases.indexOf(s) !== -1) {
      return dm.descLabel;
    }
    // 双向/双幅/两侧保持原意
    if (s === "双向" || s === "双幅" || s === "两侧") {
      return "双向";
    }
    // 再按别名长度降序做包含匹配（如「往怀集方向」命中「怀集方向」）
    const pairs = [];
    ascAliases.forEach(function (a) {
      if (a) pairs.push({ alias: a, label: dm.ascLabel });
    });
    descAliases.forEach(function (a) {
      if (a) pairs.push({ alias: a, label: dm.descLabel });
    });
    pairs.sort(function (a, b) {
      return b.alias.length - a.alias.length;
    });
    for (let i = 0; i < pairs.length; i += 1) {
      if (s.indexOf(pairs[i].alias) !== -1) {
        return pairs[i].label;
      }
    }
    return s;
  }

  /**
   * 获取指定方向对应的汇总排序规则：asc（从小到大）/ desc（从大到小）/ other。
   * @param {string} rawDir - 原始方向字符串
   * @returns {"asc"|"desc"|"other"}
   */
  function getDirectionSortOrder(rawDir) {
    const dm = getDirectionMapping();
    const normalized = normalizeDirection(rawDir);
    if (normalized === dm.ascLabel) {
      return "asc";
    }
    if (normalized === dm.descLabel) {
      return "desc";
    }
    return "other";
  }

  /**
   * 精确到米的桩号解析（如 K2680+300 -> 2680.3、K2612.5 -> 2612.5）。
   * @param {string | object} raw - 桩号字符串或含 stake 字段的对象
   * @returns {number | null} 公里数值或 null
   */
  function parseExactStake(raw) {
    const str =
      typeof raw === "string"
        ? raw.trim()
        : raw && typeof raw === "object"
          ? String(raw.stake || raw.stakeRange || raw.description || raw.title || "").trim()
          : "";
    if (!str) return null;
    const plusM = str.match(/[kK]?\s*(\d{1,5})\s*\+\s*(\d{1,4})/);
    if (plusM) {
      return Math.round(Number(plusM[1]) * 1000 + Number(plusM[2])) / 1000;
    }
    const kM = str.match(/[kK]\s*(\d{1,5}(?:\.\d{1,3})?)/);
    if (kM) {
      return Math.round(Number(kM[1]) * 1000) / 1000;
    }
    const bareM = str.match(/^\s*(\d{3,5}(?:\.\d{1,3})?)\s*$/);
    if (bareM) {
      return Math.round(Number(bareM[1]) * 1000) / 1000;
    }
    return null;
  }

  /**
   * 将公里数值格式化为精确桩号（如 2680.3 -> K2680+300）。
   * @param {number} kmVal - 公里数值
   * @returns {string}
   */
  function formatExactStake(kmVal) {
    if (!Number.isFinite(kmVal)) return "";
    const totalM = Math.round(kmVal * 1000);
    const km = Math.floor(totalM / 1000);
    const m = Math.abs(totalM % 1000);
    return "K" + km + "+" + String(m).padStart(3, "0");
  }

  /**
   * 解析施工/路段桩号区间（如 K2680+300-K2682+050 -> {startKm, endKm, minKm, maxKm}）。
   * @param {string} areaText - 桩号区间文本
   * @returns {{startKm: number, endKm: number, minKm: number, maxKm: number} | null}
   */
  function parseStakeRange(areaText) {
    const str = String(areaText || "").trim();
    const matches = str.match(/[kK]?\s*\d{3,5}\s*(?:\+\s*\d{1,4}|\.\d{1,3})?/g);
    if (!matches || matches.length === 0) return null;
    const nums = matches
      .map(function (seg) { return parseExactStake(seg); })
      .filter(function (v) { return v !== null; });
    if (nums.length === 0) return null;
    const first = nums[0];
    const last = nums.length > 1 ? nums[nums.length - 1] : first;
    return { startKm: first, endKm: last, minKm: Math.min(first, last), maxKm: Math.max(first, last) };
  }

  /**
   * HTML 转义工具，防止插入片段 XSS。
   * @param {unknown} str - 原始文本
   * @returns {string}
   */
  function escapeHtml(str) {
    return String(str === undefined || str === null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * 清洗非负数值（整数或保留两位小数的金额）。
   * @param {unknown} raw - 原始值
   * @param {boolean} [allowDecimal=false] - 是否允许小数
   * @returns {number}
   */
  function sanitizeCount(raw, allowDecimal) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return 0;
    return allowDecimal ? roundMoney(num) : Math.floor(num);
  }

  /**
   * 极速桩号数字补全工具：告别手机切换大写 K 与 + 号。
   * 支持示例（默认结合广贺/二广辖区 K2585–K2715 智能推断前缀）：
   * - "2668800" -> "K2668+800"
   * - "26688"   -> "K2668+800"
   * - "6688"    -> "K2668+800"；"7005" -> "K2700+500"
   * - "688"     -> "K2668+800"；"055"  -> "K2705+500"
   * - "2668"    -> "K2668+000"
   * - "2668+8" / "2668.8" / "k2668 800" -> "K2668+800"
   * 非纯数字地标（如“龙甫服务区”）或区间桩号保持原意规范化。
   * @param {string} raw - 用户输入文本
   * @returns {string} 补全后的桩号或原文本
   */
  function normalizeQuickStake(raw) {
    const s = String(raw === undefined || raw === null ? "" : raw).trim();
    if (!s) return "";
    // 若包含区间连接符（如 K2668+800-K2670+000），分段补全
    if (/^k?\d[\d+.\s]*[-~～至到]k?\d[\d+.\s]*$/i.test(s)) {
      const sepMatch = s.match(/[-~～至到]/);
      const sep = sepMatch ? sepMatch[0] : "-";
      const parts = s.split(/[-~～至到]/);
      if (parts.length === 2) {
        return normalizeQuickStake(parts[0]) + (sep === "~" || sep === "～" ? "-" : sep) + normalizeQuickStake(parts[1]);
      }
    }
    // 含有中文汉字（如收费站/服务区/互通），不强转纯桩号
    if (/[\u4e00-\u9fa5]/.test(s)) {
      return s.replace(/k(\d{3,4})\s*[+＋]\s*(\d{1,3})/gi, function (_, km, m) {
        return "K" + km + "+" + String(m).padEnd(3, "0").slice(0, 3);
      });
    }

    const clean = s.replace(/＋/g, "+").replace(/\s+/g, "");
    // 已带 + 或小数点：如 k2668+8 / 2668+80 / 2668.8 / 68+800
    const plusMatch = clean.match(/^k?(\d{2,4})[+.](\d{1,3})$/i);
    if (plusMatch) {
      let kmNum = Number(plusMatch[1]);
      if (plusMatch[1].length === 2) {
        kmNum = kmNum >= 50 ? 2600 + kmNum : 2700 + kmNum;
      } else if (plusMatch[1].length === 3) {
        kmNum = kmNum >= 500 ? 2000 + kmNum : 2700 + kmNum;
      }
      const mRaw = plusMatch[2];
      const mStr = mRaw.length === 1 ? mRaw + "00" : mRaw.length === 2 ? mRaw + "0" : mRaw.slice(0, 3);
      return "K" + kmNum + "+" + mStr;
    }

    // 纯数字（可选前缀 K）
    const numMatch = clean.match(/^k?(\d{3,7})$/i);
    if (!numMatch) return s;
    const digits = numMatch[1];

    if (digits.length === 7) {
      return "K" + digits.slice(0, 4) + "+" + digits.slice(4, 7);
    }
    if (digits.length === 6) {
      // 如 266880 -> K2668+800 或 668800 -> K2668+800
      if (digits.indexOf("25") === 0 || digits.indexOf("26") === 0 || digits.indexOf("27") === 0) {
        return "K" + digits.slice(0, 4) + "+" + digits.slice(4, 6) + "0";
      }
      return "K2" + digits.slice(0, 3) + "+" + digits.slice(3, 6);
    }
    if (digits.length === 5) {
      // 如 26688 -> K2668+800
      return "K" + digits.slice(0, 4) + "+" + digits.slice(4) + "00";
    }
    if (digits.length === 4) {
      const n4 = Number(digits);
      // 2580~2720 视为整公里桩号 K2668+000
      if (n4 >= 2580 && n4 <= 2720) {
        return "K" + digits + "+000";
      }
      // 否则如 6688 -> K2668+800，7005 -> K2700+500，5952 -> K2595+200
      const kmCand = Number("2" + digits.slice(0, 3));
      if (kmCand >= 2580 && kmCand <= 2720) {
        return "K" + kmCand + "+" + digits.slice(3) + "00";
      }
      // 如 6880 -> K2668+800，0550 -> K2705+500
      const km2 = Number(digits.slice(0, 2));
      const fullKm = km2 >= 50 ? 2600 + km2 : 2700 + km2;
      return "K" + fullKm + "+" + digits.slice(2, 4) + "0";
    }
    if (digits.length === 3) {
      // 如 688 -> K2668+800，055 -> K2705+500（三中队 K2655-K2707 最顺手的三位简码）
      const km2 = Number(digits.slice(0, 2));
      const fullKm = km2 >= 50 ? 2600 + km2 : 2700 + km2;
      return "K" + fullKm + "+" + digits.slice(2) + "00";
    }
    return s;
  }

  /**
   * 为桩号输入框绑定失焦/回车自动补全（支持输入 688 / 26688 自动转 K2668+800）。
   * @param {HTMLInputElement} inputEl - 输入框元素
   * @param {Function} [onNormalized] - 补全后的回调
   * @returns {HTMLInputElement}
   */
  function bindQuickStakeInput(inputEl, onNormalized) {
    if (!inputEl || inputEl._quickStakeBound) return inputEl;
    inputEl._quickStakeBound = true;
    function applyNorm() {
      const before = inputEl.value;
      const after = normalizeQuickStake(before);
      if (after && after !== before) {
        inputEl.value = after;
        if (typeof onNormalized === "function") {
          onNormalized(after);
        }
      }
    }
    inputEl.addEventListener("blur", applyNorm);
    inputEl.addEventListener("change", applyNorm);
    inputEl.addEventListener("keydown", function (ev) {
      if (ev && ev.key === "Enter") {
        applyNorm();
      }
    });
    return inputEl;
  }

  /**
   * 生成简短的“MM-DD HH:mm”时间文本。
   * @param {Date} [d=new Date()] - 时间对象
   * @returns {string}
   */
  function shortNow(d) {
    return formatMonthDayTime(d || new Date());
  }

  App.Utils = {
    generateId: generateId,
    formatDateTime: formatDateTime,
    formatMonthDayTime: formatMonthDayTime,
    shortNow: shortNow,
    toDateTimeLocalValue: toDateTimeLocalValue,
    toSafeIsoString: toSafeIsoString,
    formatDateOnly: formatDateOnly,
    getWeekdayInfo: getWeekdayInfo,
    getCurrentWeekKey: getCurrentWeekKey,
    getCurrentMonthKey: getCurrentMonthKey,
    formatMonthLabel: formatMonthLabel,
    getReminderMeta: getReminderMeta,
    roundMoney: roundMoney,
    formatMoney: formatMoney,
    sanitizeCount: sanitizeCount,
    sanitizePhone: sanitizePhone,
    escapeHtml: escapeHtml,
    parseExactStake: parseExactStake,
    formatExactStake: formatExactStake,
    parseStakeRange: parseStakeRange,
    normalizeQuickStake: normalizeQuickStake,
    bindQuickStakeInput: bindQuickStakeInput,
    downloadIssueIcs: downloadIssueIcs,
    triggerBlobDownload: triggerBlobDownload,
    copyText: copyText,
    getDirectionMapping: getDirectionMapping,
    normalizeDirection: normalizeDirection,
    getDirectionSortOrder: getDirectionSortOrder
  };
})(window);
