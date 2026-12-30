/**
 * 路段特征标签字典 + 路段特征区间库 + 事件关联基座（App.RoadFeatures）。
 * - 为后续卫星热力图叠加弯道/长下坡/易积水标签及与「事件跟踪」联动打基础
 * - 本阶段纯离线数据层与纯计算接口：不接入百度地图 SDK、不改动首屏加载路径、不污染业务统计
 * - 与 App.CustomDB 集成（roadTagDefs / roadFeatureZones），随 payload.customDb 参与 id + updatedAt + deleted 墓碑增量同步
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var FALLBACK_STORE_KEY = "luzheng_road_features_fallback_v1";

  /**
   * 内置只读种子标签字典（确定性固定 id，禁止随机 UUID 导致多端重复）。
   * 不提供删除按钮，仅支持编辑/停用/恢复默认。
   */
  var BUILTIN_ROAD_TAGS = Object.freeze([
    Object.freeze({
      id: "tag_curve",
      builtinKey: "curve",
      name: "急弯",
      group: "线形",
      color: "#F97316",
      heatWeight: 1.2,
      contexts: Object.freeze(["accident", "brokenVehicle", "obstacle"]),
      sortOrder: 10
    }),
    Object.freeze({
      id: "tag_downgrade",
      builtinKey: "downgrade",
      name: "长下坡",
      group: "线形",
      color: "#EF4444",
      heatWeight: 1.35,
      contexts: Object.freeze(["accident", "brokenVehicle"]),
      sortOrder: 20
    }),
    Object.freeze({
      id: "tag_ponding",
      builtinKey: "ponding",
      name: "易积水",
      group: "水文气象",
      color: "#38BDF8",
      heatWeight: 1.25,
      contexts: Object.freeze(["accident", "disease", "weather"]),
      sortOrder: 30
    }),
    Object.freeze({
      id: "tag_fog",
      builtinKey: "fog",
      name: "易团雾",
      group: "水文气象",
      color: "#94A3B8",
      heatWeight: 1.3,
      contexts: Object.freeze(["accident", "weather"]),
      sortOrder: 40
    }),
    Object.freeze({
      id: "tag_tunnel_mouth",
      builtinKey: "tunnel_mouth",
      name: "桥隧衔接/洞口",
      group: "构造物",
      color: "#A78BFA",
      heatWeight: 1.4,
      contexts: Object.freeze(["accident", "construction", "brokenVehicle"]),
      sortOrder: 50
    }),
    Object.freeze({
      id: "tag_slope",
      builtinKey: "slope",
      name: "高边坡",
      group: "地质",
      color: "#EAB308",
      heatWeight: 1.2,
      contexts: Object.freeze(["disease", "obstacle", "weather"]),
      sortOrder: 60
    }),
    Object.freeze({
      id: "tag_cross_water",
      builtinKey: "cross_water",
      name: "横向渗水/积冰风险",
      group: "水文气象",
      color: "#22D3EE",
      heatWeight: 1.3,
      contexts: Object.freeze(["accident", "disease", "weather"]),
      sortOrder: 70
    })
  ]);

  var BUILTIN_TAG_MAP = {};
  BUILTIN_ROAD_TAGS.forEach(function (t) { BUILTIN_TAG_MAP[t.id] = t; });

  /**
   * 规范化单个桩号字符串为整数米（如 K2674+650 -> 2674650，k2674+50 -> 2674050，K2674 -> 2674000）。
   * 异常输入返回 null。
   * @param {string|number} stakeStr
   * @returns {number|null}
   */
  function parseStakeToMeters(stakeStr) {
    if (stakeStr === null || stakeStr === undefined) return null;
    if (typeof stakeStr === "number") {
      return Number.isFinite(stakeStr) && stakeStr >= 0 ? Math.round(stakeStr) : null;
    }
    var s = String(stakeStr).trim();
    if (!s) return null;
    // 统一全角加号与大小写
    s = s.replace(/[＋]/g, "+").replace(/\s+/g, "");
    var m = s.match(/^[kK]?(\d{1,5})\+(\d{1,3})$/);
    if (m) {
      var km = Number(m[1]);
      var meter = Number(m[2]);
      if (!Number.isFinite(km) || !Number.isFinite(meter) || meter < 0 || meter >= 1000) return null;
      return km * 1000 + meter;
    }
    var mKmOnly = s.match(/^[kK](\d{1,5})$/);
    if (mKmOnly) {
      var kmOnly = Number(mKmOnly[1]);
      return Number.isFinite(kmOnly) ? kmOnly * 1000 : null;
    }
    return null;
  }

  /**
   * 解析单点或区间桩号字符串，自动保证 startM <= endM。
   * @param {string} startStr
   * @param {string} [endStr]
   * @returns {{startM: number, endM: number}|null}
   */
  function parseStakeRangeToMeters(startStr, endStr) {
    var rawA = String(startStr || "").trim();
    var rawB = String(endStr || "").trim();
    // 支持传入单个区间文本 "K2674+650-K2675+200" 或 "K2674+650~K2675+200"
    if (!rawB && /[~\-–—至到]/.test(rawA)) {
      var parts = rawA.split(/[~\-–—至到]+/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (parts.length >= 2) {
        rawA = parts[0];
        rawB = parts[1];
      }
    }
    var a = parseStakeToMeters(rawA);
    var b = rawB ? parseStakeToMeters(rawB) : a;
    if (a === null && b === null) return null;
    if (a === null) a = b;
    if (b === null) b = a;
    return a <= b ? { startM: a, endM: b } : { startM: b, endM: a };
  }

  /**
   * 复用既有方向称谓映射，将任意方向文本归一化为 'up' | 'down' | 'both'。
   * - up（升序）：默认对应「广州方向 / 上行 / 东行 / 南往北」
   * - down（降序）：默认对应「广西方向 / 下行 / 西行 / 北往南」
   * - both（双向）：匹配任意方向
   * @param {string} rawDir
   * @returns {'up'|'down'|'both'}
   */
  function normalizeRoadDirection(rawDir) {
    var s = String(rawDir || "").trim();
    if (!s || /双向|双幅|全幅|both/i.test(s)) return "both";
    if (/^up$/i.test(s)) return "up";
    if (/^down$/i.test(s)) return "down";
    var mapped = (App.Utils && typeof App.Utils.normalizeDirection === "function")
      ? String(App.Utils.normalizeDirection(s) || s)
      : s;
    if (/广州|上行|升序|南往北|东行/.test(mapped)) return "up";
    if (/广西|下行|降序|北往南|西行/.test(mapped)) return "down";
    return "both";
  }

  function directionsCompatible(zoneDir, targetDir) {
    var zd = normalizeRoadDirection(zoneDir);
    var td = normalizeRoadDirection(targetDir);
    if (zd === "both" || td === "both") return true;
    return zd === td;
  }

  function normalizeRoadTag(raw, idx) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim();
    if (!id) return null;
    var builtin = BUILTIN_TAG_MAP[id] || null;
    var name = String(raw.name || (builtin ? builtin.name : "")).trim();
    if (!name) return null;
    var hw = Number(raw.heatWeight);
    return {
      id: id,
      builtinKey: String(raw.builtinKey || (builtin ? builtin.builtinKey : "")).trim(),
      name: name,
      group: String(raw.group || (builtin ? builtin.group : "自定义")).trim(),
      color: String(raw.color || (builtin ? builtin.color : "#38BDF8")).trim(),
      heatWeight: Number.isFinite(hw) && hw > 0 ? hw : (builtin ? builtin.heatWeight : 1),
      contexts: Array.isArray(raw.contexts) ? raw.contexts.slice() : (builtin ? builtin.contexts.slice() : []),
      sortOrder: Number.isFinite(Number(raw.sortOrder)) ? Number(raw.sortOrder) : (builtin ? builtin.sortOrder : (100 + (idx || 0))),
      enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
      isBuiltin: Boolean(builtin || raw.isBuiltin),
      userModified: Boolean(raw.userModified),
      updatedAt: Number(raw.updatedAt) || 0,
      deleted: builtin ? false : Boolean(raw.deleted) // 内置标签严禁删除
    };
  }

  function ensureBuiltinRoadTags(rawList) {
    var arr = Array.isArray(rawList) ? rawList : [];
    var byId = {};
    var out = [];
    arr.forEach(function (item, idx) {
      var n = normalizeRoadTag(item, idx);
      if (!n || byId[n.id]) return;
      byId[n.id] = n;
      out.push(n);
    });
    BUILTIN_ROAD_TAGS.forEach(function (seed) {
      if (!byId[seed.id]) {
        var copy = normalizeRoadTag(Object.assign({}, seed, {
          enabled: true,
          isBuiltin: true,
          userModified: false,
          updatedAt: 0,
          deleted: false
        }), 0);
        if (copy) {
          byId[seed.id] = copy;
          out.push(copy);
        }
      }
    });
    out.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    return out;
  }

  function normalizeRoadZone(raw, idx) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim();
    if (!id) return null;
    var startM = Number.isFinite(Number(raw.startM)) ? Math.round(Number(raw.startM)) : null;
    var endM = Number.isFinite(Number(raw.endM)) ? Math.round(Number(raw.endM)) : null;
    if (startM === null || endM === null) {
      var rng = parseStakeRangeToMeters(raw.stakeStart || raw.stake || "", raw.stakeEnd || "");
      if (rng) {
        startM = rng.startM;
        endM = rng.endM;
      }
    }
    if (startM !== null && endM !== null && startM > endM) {
      var tmp = startM; startM = endM; endM = tmp;
    }
    var buf = Number(raw.bufferM);
    var sev = String(raw.severity || "medium").trim();
    if (sev !== "high" && sev !== "medium" && sev !== "low") sev = "medium";
    var fk = raw.featureKind === "temp_watch" ? "temp_watch" : "static_road";
    return {
      id: id,
      squadId: String(raw.squadId || "squad_3").trim(),
      featureKind: fk,
      direction: normalizeRoadDirection(raw.direction),
      stakeStart: String(raw.stakeStart || raw.stake || "").trim(),
      stakeEnd: String(raw.stakeEnd || raw.stakeStart || raw.stake || "").trim(),
      startM: startM,
      endM: endM,
      bufferM: Number.isFinite(buf) && buf >= 0 ? Math.round(buf) : 0,
      title: String(raw.title || "").trim() || ("特征路段 #" + ((idx || 0) + 1)),
      tagIds: Array.isArray(raw.tagIds) ? Array.from(new Set(raw.tagIds.map(String).filter(Boolean))) : [],
      severity: sev,
      inspectTip: String(raw.inspectTip || "").trim(),
      enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
      updatedAt: Number(raw.updatedAt) || 0,
      deleted: Boolean(raw.deleted)
    };
  }

  /**
   * 纯空间/方向匹配函数：根据事件桩号（数值米）与方向匹配命中的特征区间及去重 autoTagIds。
   * @param {number|string} stakeMOrStr
   * @param {string} direction
   * @param {Array<object>} zones
   * @param {{featureKind?: string, includeDisabled?: boolean, extraBufferM?: number}} [options]
   * @returns {{stakeM: number|null, zones: Array<object>, autoTagIds: Array<string>}}
   */
  function matchZonesByStake(stakeMOrStr, direction, zones, options) {
    var opts = options && typeof options === "object" ? options : {};
    var stakeM = typeof stakeMOrStr === "number" ? (Number.isFinite(stakeMOrStr) ? Math.round(stakeMOrStr) : null) : parseStakeToMeters(stakeMOrStr);
    if (stakeM === null || !Array.isArray(zones) || zones.length === 0) {
      return { stakeM: stakeM, zones: [], autoTagIds: [] };
    }
    var extraBuf = Number.isFinite(Number(opts.extraBufferM)) ? Math.max(0, Math.round(Number(opts.extraBufferM))) : 0;
    var matched = [];
    var tagSet = {};

    zones.forEach(function (rawZ, idx) {
      var z = normalizeRoadZone(rawZ, idx);
      if (!z || z.deleted) return;
      if (!opts.includeDisabled && !z.enabled) return;
      if (opts.featureKind && z.featureKind !== opts.featureKind) return;
      if (z.startM === null || z.endM === null) return;
      if (!directionsCompatible(z.direction, direction)) return;
      var buf = (z.bufferM || 0) + extraBuf;
      if (stakeM >= (z.startM - buf) && stakeM <= (z.endM + buf)) {
        matched.push(z);
        (z.tagIds || []).forEach(function (tid) { tagSet[tid] = true; });
      }
    });

    return {
      stakeM: stakeM,
      zones: matched,
      autoTagIds: Object.keys(tagSet)
    };
  }

  function isClosedStatus(st) {
    var s = String(st || "");
    return s === "已闭环" || s === "已完结" || s === "已完成" || s === "已关闭" || s === "已销号";
  }

  function isOverdueEvent(ev) {
    if (!ev || isClosedStatus(ev.status)) return false;
    var created = Number(ev.createdAt) || Date.parse(String(ev.createdAt || ev.date || "")) || 0;
    if (created > 0 && (Date.now() - created) >= 7 * 86400000) return true;
    var ddl = ev.deadline || ev.dueDate || ev.remindAt;
    if (ddl) {
      var dms = Date.parse(String(ddl));
      if (Number.isFinite(dms) && dms < Date.now()) return true;
    }
    return false;
  }

  /**
   * 汇总某个路段特征区间内的真实事件指标及标签交叉计数（纯函数）。
   * @param {object} rawZone
   * @param {Array<object>} events
   * @param {Array<object>} [tagDefs]
   * @returns {object}
   */
  function buildZoneEventSummary(rawZone, events, tagDefs) {
    var z = normalizeRoadZone(rawZone, 0);
    var dict = {};
    ensureBuiltinRoadTags(tagDefs).forEach(function (t) { dict[t.id] = t; });
    if (!z || z.deleted || z.startM === null || z.endM === null) {
      return { zoneId: z ? z.id : "", totalCount: 0, openCount: 0, overdueCount: 0, closedCount: 0, byTag: {}, events: [] };
    }
    var buf = z.bufferM || 0;
    var matchedEvents = [];
    var openCount = 0, overdueCount = 0, closedCount = 0;
    var byTag = {};

    (Array.isArray(events) ? events : []).forEach(function (ev) {
      if (!ev || ev.deleted) return;
      var sm = Number.isFinite(Number(ev.stakeM)) ? Math.round(Number(ev.stakeM)) : parseStakeToMeters(ev.stake || "");
      if (sm === null) return;
      if (!directionsCompatible(z.direction, ev.direction)) return;
      if (sm < (z.startM - buf) || sm > (z.endM + buf)) return;
      matchedEvents.push(ev);
      if (isClosedStatus(ev.status)) {
        closedCount += 1;
      } else {
        openCount += 1;
        if (isOverdueEvent(ev)) overdueCount += 1;
      }
      var tagPool = Array.from(new Set([].concat(
        Array.isArray(ev.autoTagIds) ? ev.autoTagIds : [],
        Array.isArray(ev.manualTagIds) ? ev.manualTagIds : [],
        z.tagIds || []
      ).filter(Boolean)));
      tagPool.forEach(function (tid) {
        if (!byTag[tid]) {
          byTag[tid] = { tagId: tid, name: dict[tid] ? dict[tid].name : tid, count: 0 };
        }
        byTag[tid].count += 1;
      });
    });

    return {
      zoneId: z.id,
      title: z.title,
      totalCount: matchedEvents.length,
      openCount: openCount,
      overdueCount: overdueCount,
      closedCount: closedCount,
      byTag: byTag,
      events: matchedEvents
    };
  }

  /**
   * 预留 GeoJSON 导出适配器（Point / LineString），不依赖任何地图 SDK。
   * @param {object} rawZone
   * @param {object} [summary]
   * @param {Function} [coordsResolver] - function(stakeM) => [lng, lat] | null
   * @returns {object|null}
   */
  function buildZoneGeoJson(rawZone, summary, coordsResolver) {
    var z = normalizeRoadZone(rawZone, 0);
    if (!z || z.deleted) return null;
    var resolve = typeof coordsResolver === "function" ? coordsResolver : function () { return null; };
    var p1 = z.startM !== null ? resolve(z.startM) : null;
    var p2 = z.endM !== null ? resolve(z.endM) : p1;
    var geometry = null;
    if (p1 && p2) {
      if (z.startM === z.endM) {
        geometry = { type: "Point", coordinates: p1 };
      } else {
        geometry = { type: "LineString", coordinates: [p1, p2] };
      }
    }
    return {
      type: "Feature",
      id: z.id,
      geometry: geometry,
      properties: {
        squadId: z.squadId,
        featureKind: z.featureKind,
        direction: z.direction,
        stakeStart: z.stakeStart,
        stakeEnd: z.stakeEnd,
        startM: z.startM,
        endM: z.endM,
        bufferM: z.bufferM,
        title: z.title,
        tagIds: z.tagIds,
        severity: z.severity,
        totalCount: summary ? summary.totalCount : 0,
        openCount: summary ? summary.openCount : 0,
        overdueCount: summary ? summary.overdueCount : 0
      }
    };
  }

  /**
   * 事件可选自动关联钩子：当特征区间库为空时静默跳过，绝不影响老事件或引发报错。
   */
  function enrichEventWithZones(event, zones, options) {
    if (!event || typeof event !== "object") return event;
    var list = Array.isArray(zones) ? zones : getZones();
    if (!list || list.length === 0) return event;
    var res = matchZonesByStake(
      Number.isFinite(Number(event.stakeM)) ? Number(event.stakeM) : (event.stake || ""),
      event.direction || "",
      list,
      options
    );
    if (res.stakeM !== null) event.stakeM = res.stakeM;
    event.matchedZoneIds = res.zones.map(function (z) { return z.id; });
    event.autoTagIds = res.autoTagIds;
    if (!Array.isArray(event.manualTagIds)) event.manualTagIds = [];
    return event;
  }

  function loadFallbackStore() {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(FALLBACK_STORE_KEY) : null;
      var parsed = raw ? JSON.parse(raw) : {};
      return {
        roadTagDefs: ensureBuiltinRoadTags(parsed.roadTagDefs),
        roadFeatureZones: (Array.isArray(parsed.roadFeatureZones) ? parsed.roadFeatureZones : []).map(normalizeRoadZone).filter(Boolean)
      };
    } catch (_) {
      return { roadTagDefs: ensureBuiltinRoadTags([]), roadFeatureZones: [] };
    }
  }

  function getTagDefs() {
    if (App.CustomDB && typeof App.CustomDB.getRoadTagDefs === "function") {
      return App.CustomDB.getRoadTagDefs();
    }
    return loadFallbackStore().roadTagDefs;
  }

  function getZones(opts) {
    var raw = (App.CustomDB && typeof App.CustomDB.getRoadFeatureZones === "function")
      ? App.CustomDB.getRoadFeatureZones()
      : loadFallbackStore().roadFeatureZones;
    var o = opts && typeof opts === "object" ? opts : {};
    return raw.filter(function (z) {
      if (!z) return false;
      if (!o.includeDeleted && z.deleted) return false;
      if (o.squadId && z.squadId !== o.squadId) return false;
      if (o.featureKind && z.featureKind !== o.featureKind) return false;
      return true;
    });
  }

  function restoreBuiltinTag(tagId) {
    var seed = BUILTIN_TAG_MAP[tagId];
    if (!seed) return null;
    return Object.assign({}, seed, {
      enabled: true,
      isBuiltin: true,
      userModified: false,
      updatedAt: Date.now(),
      deleted: false
    });
  }

  function getDefaultKmDigits() {
    try {
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.jurisdictionStart) {
          var sm = parseStakeToMeters(cfg.jurisdictionStart);
          if (sm !== null) {
            var km = Math.floor(sm / 1000);
            var d = km < 1000 ? 3 : String(km).length;
            return (Number.isFinite(d) && d >= 3 && d <= 5) ? d : 4;
          }
        }
      }
    } catch (_) {}
    return 4;
  }

  function toHalfWidthStakeChars(str) {
    return String(str || "")
      .replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/[Ａ-Ｚａ-ｚ]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/[＋]/g, "+")
      .replace(/[－–—～]/g, function (ch) { return ch === "～" ? "~" : "-"; })
      .replace(/[。．]/g, ".");
  }

  function formatSingleStakePart(rawPart, kmDigits, stage) {
    var s = toHalfWidthStakeChars(rawPart).trim();
    if (!s) return "";
    // 将空格、点、逗号作为 + 的快捷输入
    s = s.replace(/[\s.,，]+/g, "+");
    // 识别可选前缀 ZK / YK / AK / BK / CK / DK / K
    var prefixMatch = s.match(/^([zZyYaAbBcCdD]?[kK])/);
    var prefix = prefixMatch ? prefixMatch[1].toUpperCase() : "K";
    var rest = prefixMatch ? s.slice(prefixMatch[0].length) : s;
    rest = rest.replace(/[^0-9+]/g, "");

    // 若没有任何数字，返回空串避免孤立 K / K+
    if (!/\d/.test(rest)) return "";

    var plusIdx = rest.indexOf("+");
    var kmPart = "";
    var mPart = "";
    var hasPlus = plusIdx !== -1;

    if (hasPlus) {
      kmPart = rest.slice(0, plusIdx).replace(/\+/g, "");
      mPart = rest.slice(plusIdx + 1).replace(/\+/g, "");
      // 异常 4 位以上米数：保留原值交由行内校验报错，禁止静默进位
      if (mPart.length >= 4) {
        return prefix + kmPart + "+" + mPart;
      }
      if (stage === "blur" && mPart.length > 0 && mPart.length < 3) {
        mPart = mPart.padStart(3, "0");
      } else if (stage === "blur" && mPart.length === 0) {
        mPart = "000";
      }
      return prefix + kmPart + "+" + mPart;
    }

    // 纯数字输入
    if (rest.length > kmDigits) {
      kmPart = rest.slice(0, kmDigits);
      mPart = rest.slice(kmDigits);
      if (mPart.length >= 4) {
        return prefix + kmPart + "+" + mPart;
      }
      if (stage === "blur" && mPart.length > 0 && mPart.length < 3) {
        mPart = mPart.padStart(3, "0");
      }
      return prefix + kmPart + "+" + mPart;
    }
    if (stage === "blur") {
      return prefix + rest + "+000";
    }
    return prefix + rest;
  }

  /**
   * 统一桩号输入框格式化纯函数。
   * - mode: 'single' | 'hybrid'（hybrid 含中文原样保留，含区间分隔符逐段格式化且不交换起止顺序）
   * - stage: 'input' | 'blur'
   */
  function formatStakeInput(rawValue, options) {
    if (rawValue === null || rawValue === undefined) return "";
    var opts = options && typeof options === "object" ? options : {};
    var mode = opts.mode === "hybrid" ? "hybrid" : "single";
    var stage = opts.stage === "blur" ? "blur" : "input";
    var kmDigits = Number.isFinite(Number(opts.kmDigits)) && Number(opts.kmDigits) >= 1
      ? Math.round(Number(opts.kmDigits))
      : getDefaultKmDigits();

    var rawStr = String(rawValue);
    if (!rawStr.trim()) return "";

    if (mode === "hybrid") {
      // 含中文等明显非桩号文本原样返回，不得篡改
      if (/[\u4e00-\u9fa5]/.test(rawStr)) return rawStr;
      var hw = toHalfWidthStakeChars(rawStr);
      // 区间分隔符 - 或 ~（保留原始起止顺序，绝不交换）
      var rangeMatch = hw.match(/^([^-~]+)([-~])(.*)$/);
      if (rangeMatch) {
        var left = formatSingleStakePart(rangeMatch[1], kmDigits, stage);
        var sep = rangeMatch[2];
        var rightRaw = rangeMatch[3];
        var right = rightRaw.trim() ? formatSingleStakePart(rightRaw, kmDigits, stage) : "";
        if (!left && !right) return "";
        return left + sep + right;
      }
    }
    return formatSingleStakePart(rawStr, kmDigits, stage);
  }

  /**
   * 给输入框绑定实时自动补 K/+、IME 中文组合安全、退格防死循环与光标位置保持。
   */
  function bindStakeAutoFormat(inputEl, options) {
    if (!inputEl || inputEl.getAttribute("data-stake-bound") === "1") return;
    inputEl.setAttribute("data-stake-bound", "1");
    var opts = options && typeof options === "object" ? options : {};
    var mode = opts.mode === "hybrid" ? "hybrid" : "single";
    inputEl.setAttribute("autocomplete", "off");
    if (mode === "single") {
      inputEl.type = "text";
      inputEl.setAttribute("inputmode", "numeric");
      if (!inputEl.placeholder) inputEl.placeholder = "如 2674650 → K2674+650";
    } else {
      inputEl.setAttribute("inputmode", "text");
    }

    var isComposing = false;
    function applyFormat(stage, isBackspace) {
      var prev = inputEl.value;
      if (!prev) return;
      // 退格时若刚删掉 '+' 或处于前缀边界，仅在只剩孤立 K 时清空，不强制立刻补回 '+'
      if (isBackspace && stage === "input") {
        if (/^[ZYaAbBcCdD]?[kK]\+?$/.test(prev.trim())) {
          inputEl.value = "";
        }
        return;
      }
      var selStart = typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : prev.length;
      var digitsBefore = prev.slice(0, selStart).replace(/[^0-9]/g, "").length;
      var next = formatStakeInput(prev, {
        mode: mode,
        stage: stage,
        kmDigits: opts.kmDigits
      });
      if (next === prev) return;
      inputEl.value = next;
      if (stage === "input" && selStart < prev.length && typeof inputEl.setSelectionRange === "function") {
        var newPos = 0, seen = 0;
        while (newPos < next.length && seen < digitsBefore) {
          if (/[0-9]/.test(next.charAt(newPos))) seen += 1;
          newPos += 1;
        }
        try { inputEl.setSelectionRange(newPos, newPos); } catch (_) {}
      }
    }

    inputEl.addEventListener("compositionstart", function () { isComposing = true; });
    inputEl.addEventListener("compositionend", function () {
      isComposing = false;
      applyFormat("input", false);
    });
    inputEl.addEventListener("input", function (ev) {
      if (isComposing) return;
      var isBs = ev && ev.inputType === "deleteContentBackward";
      applyFormat("input", isBs);
    });
    inputEl.addEventListener("focusout", function () {
      if (isComposing) return;
      applyFormat("blur", false);
    });
  }

  App.RoadFeatures = {
    BUILTIN_ROAD_TAGS: BUILTIN_ROAD_TAGS,
    formatStakeInput: formatStakeInput,
    bindStakeAutoFormat: bindStakeAutoFormat,
    parseStakeToMeters: parseStakeToMeters,
    parseStakeRangeToMeters: parseStakeRangeToMeters,
    normalizeRoadDirection: normalizeRoadDirection,
    normalizeRoadTag: normalizeRoadTag,
    ensureBuiltinRoadTags: ensureBuiltinRoadTags,
    normalizeRoadZone: normalizeRoadZone,
    matchZonesByStake: matchZonesByStake,
    buildZoneEventSummary: buildZoneEventSummary,
    buildZoneGeoJson: buildZoneGeoJson,
    enrichEventWithZones: enrichEventWithZones,
    restoreBuiltinTag: restoreBuiltinTag,
    getTagDefs: getTagDefs,
    getZones: getZones
  };
  App.Modules = App.Modules || {};
  App.Modules["road-features"] = App.RoadFeatures;
})(window);
