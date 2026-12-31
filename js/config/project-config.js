/**
 * 项目与中队最小配置层（App.ProjectConfig）
 * - 为「多中队共库」及「跨项目零代码分叉扩容」提供统一配置注入与作用域上下文。
 * - 严格规则：未知中队/未知项目严禁编造桩号与站点（一/二中队 segments 保持 [] 留空）。
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});

  var DEFAULT_PROJECT_CONFIG = {
    schemaVersion: 1,
    orgId: "org_default",
    projectId: "proj_g55_gz",
    projectName: "二广高速（三中队辖区示例配置）",
    timezoneOffset: "+08:00",
    rules: {
      requireFullTraversalBeforeReturn: true
    },
    featureFlags: {
      hasServiceArea: true
    },
    shiftSchedule: [
      { id: "morning", label: "早班" },
      { id: "middle", label: "中班" },
      { id: "night", label: "夜班" }
    ],
    handoverTargets: [
      { id: "next_shift", label: "下一班（自动映射）", type: "shift" },
      { id: "internal_office", label: "内业", type: "office" }
    ],
    stakeFormat: {
      prefix: "K",
      ascendingDir: {
        code: "up",
        label: "广州方向",
        aliases: ["广州方向", "往广州", "广州", "南行", "南行方向", "上行", "up", "northbound", "往东"]
      },
      descendingDir: {
        code: "down",
        label: "广西方向",
        aliases: ["广西方向", "往广西", "广西", "北行", "北行方向", "下行", "down", "southbound", "往西"]
      },
      bothDir: {
        code: "both",
        label: "双向",
        aliases: ["双向", "两侧", "全幅", "both", "上下行"]
      }
    },
    lines: [
      {
        lineCode: "G55",
        lineName: "二广高速",
        aliases: ["G55", "二广", "二广高速", "广贺", "广贺高速"]
      }
    ],
    excelHeaderAliases: {
      lineCode: ["线路", "路线", "高速", "高速名称", "路段编号", "line", "lineCode"],
      stake: ["桩号", "起止桩号", "施工桩号", "作业桩号", "施工区域", "施工区间", "作业区域", "作业路段", "施工地点", "地点", "位置", "区间", "stake"],
      stakeStart: ["起始桩号", "起点桩号", "开始桩号", "起桩号", "startStake"],
      stakeEnd: ["结束桩号", "终点桩号", "终止桩号", "止桩号", "endStake"],
      direction: ["方向", "行车方向", "行驶方向", "上下行", "幅别", "direction"],
      title: ["施工内容", "作业内容", "施工项目", "项目名称", "工程名称", "工作内容", "内容", "title"],
      laneClosure: ["占用车道", "封闭车道", "围蔽车道", "占用路面情况", "占用路面", "交通组织", "占道情况", "车道", "lanes"],
      time: ["施工时间", "作业时间段", "作业时间", "计划时间", "时间", "起止时间", "日期时间", "schedule"],
      dateStart: ["开始日期", "起始日期", "施工日期", "日期", "startDate"],
      dateEnd: ["结束日期", "终止日期", "完工日期", "endDate"],
      unit: ["施工单位（标段）", "施工单位", "作业单位", "养护单位", "承建单位", "标段", "单位", "contractor"],
      owner: ["施工现场负责人及联系方式", "现场负责人及联系方式", "施工现场负责人", "负责人", "安全员", "现场负责人", "联系人", "联系方式", "安全员及电话", "联系人及电话", "电话", "owner"],
      status: ["状态", "施工状态", "当前状态", "进度", "阶段", "status"]
    },
    ignoredHeaderPatterns: [
      "日常/专项",
      "施工分类",
      "施工类型",
      "专项/日常",
      "计划类/突发类",
      "非计划类审批",
      "土建/机电",
      "分类",
      "类别"
    ],
    constructionStatusAliases: {
      notEntered: ["未进场", "待进场", "计划中", "未开始"],
      inProgress: ["在施", "施工中", "布设中", "进行中", "已进场"],
      rectify: ["待整改", "整改", "整改中", "隐患整改"],
      withdrawn: ["已撤场", "已结束", "已完工", "撤场", "取消", "不进场"]
    },
    squads: [
      {
        squadId: "squad_1",
        squadCode: "1",
        squadName: "一中队",
        segments: [],
        splitStakeM: null,
        splitMode: "by_direction",
        turnaroundEndpoints: [],
        routePolicy: { mode: "ordered_stops", requireFullTraversalBeforeReturn: true, showFullRemainingQueue: true },
        caseNumberFormat: { defaultPrefixPattern: "[{year}]-{squadCode}-" }
      },
      {
        squadId: "squad_2",
        squadCode: "2",
        squadName: "二中队",
        segments: [],
        splitStakeM: null,
        splitMode: "by_direction",
        turnaroundEndpoints: [],
        routePolicy: { mode: "ordered_stops", requireFullTraversalBeforeReturn: true, showFullRemainingQueue: true },
        caseNumberFormat: { defaultPrefixPattern: "[{year}]-{squadCode}-" }
      },
      {
        squadId: "squad_3",
        squadCode: "3",
        squadName: "三中队",
        segments: [
          {
            lineCode: "G55",
            startM: 2658639,
            endM: 2706000,
            label: "K2658+639 ~ K2706+000"
          }
        ],
        splitStakeM: 2677790,
        splitLabel: "龙甫服务区",
        splitMode: "by_split_point",
        turnaroundEndpoints: [
          { stopKey: "G55|云东海|", name: "云东海站", short: "云", stakeM: 2706000, turnToDirCode: "down" },
          { stopKey: "G55|黄田|", name: "黄田站", short: "黄", stakeM: 2659073, turnToDirCode: "up" }
        ],
        routePolicy: { mode: "turnaround_to_turnaround", requireFullTraversalBeforeReturn: true, showFullRemainingQueue: true },
        caseNumberFormat: { defaultPrefixPattern: "[{year}]-{squadCode}-" }
      }
    ]
  };

  function resolveActiveSquadId(cfg, overrideSquadId) {
    if (overrideSquadId) return String(overrideSquadId).trim();
    try {
      var raw = global.localStorage && global.localStorage.getItem("luzheng_squad_settings_v1");
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.squadId) return String(parsed.squadId).trim();
      }
    } catch (_) {}
    var squads = Array.isArray(cfg && cfg.squads) ? cfg.squads : [];
    var hasBounded = squads.find(function (s) { return s && Array.isArray(s.segments) && s.segments.length > 0; });
    return (hasBounded && hasBounded.squadId) || (squads[0] && squads[0].squadId) || "squad_3";
  }

  /**
   * 获取当前激活的项目与中队上下文。
   * @param {object} [overrideConfig] - 可选的自定义项目配置（供异构项目切换或单测注入）
   * @param {string} [overrideSquadId] - 可选的中队 ID
   */
  function getActiveProjectContext(overrideConfig, overrideSquadId) {
    var cfg = (overrideConfig && typeof overrideConfig === "object") ? overrideConfig : DEFAULT_PROJECT_CONFIG;
    var activeSquadId = resolveActiveSquadId(cfg, overrideSquadId);
    var squads = Array.isArray(cfg.squads) ? cfg.squads : [];
    var activeSquad = squads.find(function (s) { return s && s.squadId === activeSquadId; }) || squads[0] || { squadId: activeSquadId, squadName: activeSquadId, segments: [] };
    return {
      orgId: String(cfg.orgId || "org_default"),
      projectId: String(cfg.projectId || "proj_default"),
      projectName: String(cfg.projectName || ""),
      timezoneOffset: String(cfg.timezoneOffset || "+08:00"),
      activeSquadId: String(activeSquad.squadId || activeSquadId),
      activeSquadName: String(activeSquad.squadName || activeSquadId),
      activeSquad: activeSquad,
      config: cfg
    };
  }

  /**
   * 返回统一作用域过滤对象，供导入去重、列表筛选与统计隔离使用。
   */
  function getScopeFilter(overrideConfig, overrideSquadId) {
    var ctx = getActiveProjectContext(overrideConfig, overrideSquadId);
    return {
      orgId: ctx.orgId,
      projectId: ctx.projectId,
      squadId: ctx.activeSquadId
    };
  }

  /**
   * 判断某条业务记录是否属于当前作用域（存量缺失作用域字段的旧记录兼容归入默认作用域）。
   */
  function matchesScope(record, scope, options) {
    if (!record || typeof record !== "object") return false;
    var s = scope || getScopeFilter();
    var o = options || {};
    var matchSquad = o.includeAllSquads ? true : (!record.squadId || String(record.squadId) === String(s.squadId));
    var matchOrg = !record.orgId || String(record.orgId) === String(s.orgId);
    var matchProj = !record.projectId || String(record.projectId) === String(s.projectId);
    return matchOrg && matchProj && matchSquad;
  }

  /** 解析线路别名；仅在配置有唯一线路时补齐旧记录未填的线路。 */
  function resolveConstructionLine(lineCode, stake, config) {
    var cfg = config || DEFAULT_PROJECT_CONFIG;
    var lines = Array.isArray(cfg.lines) ? cfg.lines : [];
    var explicit = String(lineCode || "").trim();
    var text = String(stake || "").trim();
    var clean = function (value) { return String(value || "").trim().toUpperCase(); };
    var input = clean(explicit || text);
    var matchesExactly = lines.find(function (line) {
      return explicit && line && [line.lineCode, line.lineName].concat(line.aliases || []).some(function (alias) {
        return clean(alias) === input;
      });
    });
    if (matchesExactly) return clean(matchesExactly.lineCode);
    var matches = lines.filter(function (line) {
      return line && [line.lineCode, line.lineName].concat(line.aliases || []).some(function (alias) {
        var name = clean(alias);
        if (!name) return false;
        if (/^[A-Z]+\d+$/.test(name)) {
          return input.split(/[^A-Z0-9]+/).indexOf(name) !== -1;
        }
        return input.indexOf(name) !== -1;
      });
    });
    if (matches.length === 1) return clean(matches[0].lineCode);
    if (matches.length > 1) return "";
    if (explicit) return clean(explicit);
    var encoded = clean(text).match(/^(?!K\d)([A-Z]+\d+)\s*[:：/\-]?\s*K\s*\d+/);
    if (encoded) return encoded[1];
    return matches.length === 0 && lines.length === 1 ? clean(lines[0].lineCode) : "";
  }

  /** 只接受配置声明的方向编码及别名，供审核和冲突判断共用。 */
  function resolveConstructionDirection(raw, config) {
    var fmt = (config || DEFAULT_PROJECT_CONFIG).stakeFormat || {};
    var input = String(raw || "").trim().toLowerCase();
    if (!input) return null;
    var group = ["ascendingDir", "descendingDir", "bothDir"].find(function (key) {
      var dir = fmt[key];
      return dir && dir.code && [dir.code, dir.label].concat(dir.aliases || []).some(function (alias) {
        return String(alias || "").trim().toLowerCase() === input;
      });
    });
    var dir = group && fmt[group];
    return dir ? { code: String(dir.code).trim().toLowerCase(), label: dir.label || dir.code, both: group === "bothDir" } : null;
  }

  App.ProjectConfig = {
    DEFAULT_PROJECT_CONFIG: DEFAULT_PROJECT_CONFIG,
    getActiveProjectContext: getActiveProjectContext,
    getScopeFilter: getScopeFilter,
    matchesScope: matchesScope,
    resolveConstructionLine: resolveConstructionLine,
    resolveConstructionDirection: resolveConstructionDirection
  };
})(window);
