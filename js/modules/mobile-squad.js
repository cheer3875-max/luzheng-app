(function (global) {
  "use strict";
  const App = global.LuzhengApp = global.LuzhengApp || {};
  const PLACEHOLDERS = {
    callTime: "接电时间", departTime: "出发时间", members: "出勤人员", patrolVehicle: "执勤车辆",
    origin: "出发站", destination: "驻点或巡查路段", returnTime: "归队时间",
    incidentCount: "事故宗数", patrolKm: "巡查里程", incidentsText: "事故快报"
  };
  const STATION_PLACEHOLDERS = {
    squadName: "中队", members: "出勤人员", destination: "驻点", patrolVehicle: "执勤车辆", phone: "联系电话"
  };
  const UNIT_NAMES = {
    拯救: "粤运拯救", 交警: "高速交警", 养护: "养护单位", 消防: "消防", 综合执法: "综合执法", "120": "120"
  };
  const UNIT_PATTERN = "粤运拯救|高速交警|养护单位|综合执法|拯救|交警|养护|消防|120";
  const HM_PATTERN = "\\d{1,2}\\s*[:：.时点]\\s*\\d{1,2}\\s*分?";
  const INCIDENT_KIND = /交通事故|事故|故障车|散落物|障碍物|清障|施工/;
  const VEHICLE_TYPE = "小型轿车|小型客车|小客车|轿车|重型货车|轻型货车|大货车|货车|牵引车|客车|面包车|摩托车";
  const STATS = {
    brokenVehicleHelped: "brokenVehicleHelped", roadObstacles: "roadObstacles", pedestriansRemoved: "pedestriansRemoved",
    illegalParkingRemoved: "shoulderVehicleRemoved", medianBarrierRestored: "medianBarrierRestored", diversionCount: "diversionCount"
  };
  const monitor = () => App.Modules["quick-report"];
  const vehicles = () => App.Modules["shift-vehicles"];
  const dutyPlate = value => vehicles().normalizeVehiclePlate(value);
  const clean = value => String(value ?? "").trim();
  const unique = values => [...new Set(values.map(clean).filter(Boolean))];
  const scopeNow = () => App.ProjectConfig && App.ProjectConfig.getScopeFilter ? App.ProjectConfig.getScopeFilter() : {};
  const withinScope = (record, scope) => record && ["orgId", "projectId", "squadId"]
    .every(key => !record[key] || String(record[key]) === String(scope[key] || ""));
  const sameScope = (a, b) => ["orgId", "projectId", "squadId"].every(key => clean(a[key]) === clean(b[key]));
  const escapeRegex = value => value.replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&");

  function timeValue(value) {
    const hit = clean(value).match(/^(\d{1,2})\s*[:：.时点]\s*(\d{1,2})\s*分?$/);
    if (!hit) return App.NumericInputs.parseCompactTime(clean(value)) || "";
    return App.NumericInputs.parseCompactTime(hit[1] + ":" + hit[2].padStart(2, "0")) || "";
  }

  function displayTime(value) {
    const time = timeValue(value);
    return time ? time.slice(0, 2) + "时" + time.slice(3) + "分" : "";
  }

  function normalizeTimes(text) {
    return text.replace(new RegExp("(^|[^\\d])(" + HM_PATTERN + ")", "g"), (full, before, raw) => {
      return before + (displayTime(raw) || raw);
    });
  }

  function readTimedAction(text, action) {
    const before = new RegExp("(" + HM_PATTERN + ")\\s*(?:(?:我方|巡查人员|路政|机动班组|机动班|已|现场)\\s*)*(?:" + action + ")");
    const after = new RegExp("(?:" + action + ")\\s*[:：]?\\s*(" + HM_PATTERN + ")");
    const match = text.match(before) || text.match(after);
    return match ? timeValue(match[1]) : "";
  }

  function normalizePlate(value) { return clean(value).replace(/[·\s]/g, "").toUpperCase(); }

  function matchPatrolVehicle(raw, catalog) {
    const plate = dutyPlate(raw);
    if (!plate) return "";
    const names = unique(catalog.map(dutyPlate));
    if (names.includes(plate)) return plate;
    if (/^[A-Z0-9]{3,4}$/.test(plate)) {
      const hits = names.filter(vehicle => vehicle.endsWith(plate));
      return hits.length === 1 ? hits[0] : "";
    }
    return "";
  }

  function readEndOdometer(text) {
    const range = text.match(/码表\s*[:：]?\s*\d+\s*(?:→|->|至|到)\s*(-?\d+(?:\.\d+)?)/);
    const end = text.match(/(?:结束码表|最后公里数)\s*[:：]?\s*([^\s，,。；;｜|\]】]+)/);
    return clean((range || end || [])[1]).replace(/(?:公里|千米|km)$/i, "");
  }

  function laneNumbers(value) {
    const names = "一二三四";
    return unique(Array.from(value.matchAll(/[一二三四1-4]|应急(?:车道)?|紧急停车带/g), hit => {
      if (hit[0].length > 1) return "emergency";
      return names.includes(hit[0]) ? String(names.indexOf(hit[0]) + 1) : hit[0];
    })).map(token => token === "emergency" ? token : Number(token));
  }

  function readLaneControl(text, defaultCount) {
    const laneToken = "(?:第?[一二三四1-4](?:车道|道)?|应急(?:车道)?|紧急停车带)";
    const list = laneToken + "(?:\\s*[、,，和与及]\\s*" + laneToken + ")*";
    const closed = text.match(new RegExp("(?:封闭|占用|解封|封)\\s*(" + list + ")"));
    const passable = text.match(new RegExp("(" + list + ")\\s*(?:可通行|可正常通行)"));
    const fullClosure = /主线(?:临时)?全封闭/.test(text);
    const reopened = /已解封|解封(?:第|[一二三四1-4])|解除主线全封闭|恢复(?:正常)?通行/.test(text);
    if (!closed && !passable && !fullClosure && !reopened) return null;
    const occupied = laneNumbers(closed ? closed[1] : "");
    const open = passable ? laneNumbers(passable[1]) : undefined;
    return monitor().normalizeLaneControl({
      laneCount: occupied.concat(open || []).includes(4) || /4车道|四车道路段/.test(text) ? 4 : defaultCount,
      mode: reopened ? "reopened" : "control", closedLanes: occupied, passableLanes: open, fullClosure
    });
  }

  // 时间与车牌仅在本单位的语句范围内读取，后续同单位通报按字段合并。
  function readUnits(text) {
    const rows = new Map();
    let lastUnit = "";
    text.split(/[。；;\n]|[，,](?=\s*\d{1,2}\s*[:：.时点])/).forEach(part => {
      const hits = Array.from(part.matchAll(new RegExp(UNIT_PATTERN, "g"))).filter(hit =>
        hit[0] !== "120" || (!/[A-Za-z0-9]/.test(part[hit.index - 1] || "") && !/[A-Za-z0-9]/.test(part[hit.index + 3] || "")));
      hits.forEach((hit, index) => {
        const key = UNIT_NAMES[hit[0]] || hit[0];
        const start = index === 0 ? 0 : hits[index - 1].index + hits[index - 1][0].length;
        const next = hits[index + 1];
        const between = part.slice(hit.index + hit[0].length, next ? next.index : part.length);
        const bracket = between.match(/^\s*[（(]([^）)]+)[）)]/);
        const adjacent = between.replace(/^\s*(?:车牌\s*)?[:：]?\s*/, "")
          .split(new RegExp(HM_PATTERN + "|已到场|到场|到达|抵达|已离开|离开|撤离|送医"))[0];
        const plates = (bracket ? bracket[1].split(/[、,，\s]+/) : adjacent.split(/[、,，\s]+/)
          .filter(value => /[A-Z]/i.test(value) && /[A-Z0-9]$/i.test(value)));
        const prior = rows.get(key) || { unit: key, plates: [], arrivedAt: "", departedAt: "" };
        const clauseStart = part.slice(start, hit.index);
        const lead = Array.from(clauseStart.matchAll(new RegExp(HM_PATTERN, "g"))).pop();
        const follow = between.match(new RegExp(HM_PATTERN));
        const current = lead ? timeValue(lead[0]) : follow ? timeValue(follow[0]) : "";
        if (/到场|到达|抵达/.test(between)) prior.arrivedAt = current || prior.arrivedAt;
        if (/离开|撤离|送医/.test(between)) prior.departedAt = current || prior.departedAt;
        prior.plates = unique(prior.plates.concat(plates.map(normalizePlate)));
        rows.set(key, prior);
        lastUnit = key;
      });
      // 口语续句可能省略单位，只有明确的送医续句才继承医疗单位。
      if (!hits.length && lastUnit === "120" && /送医/.test(part) && !/我方|路政/.test(part)) {
        const stamp = part.match(new RegExp(HM_PATTERN));
        if (stamp) rows.get(lastUnit).departedAt = timeValue(stamp[0]) || rows.get(lastUnit).departedAt;
      }
    });
    return monitor().normalizeUnitTimelines([...rows.values()]);
  }

  function parseQuickReportText(rawText, context) {
    const text = clean(rawText).replace(/\r/g, "");
    const c = context || {};
    const stakeMatch = text.match(/(?:[KkＫｋ]\s*(\d{1,5})(?:\s*[+＋]\s*(\d{1,3}))?|\b(\d{1,5})\s*[+＋]\s*(\d{1,3}))/);
    const stakeM = stakeMatch ? Number(stakeMatch[1] || stakeMatch[3]) * 1000 + Number(stakeMatch[2] || stakeMatch[4] || 0) : null;
    const stake = stakeM === null ? "" : "K" + Math.floor(stakeM / 1000) + "+" + String(stakeM % 1000).padStart(3, "0");
    const direction = (c.directions || []).find(label => {
      const name = label.replace(/^往|方向$/g, "");
      return text.includes(label) || new RegExp("往" + escapeRegex(name) + "(?:方向)?(?=\\s|[KkＫｋ\\d，,。]|$)").test(text);
    }) || clean((text.match(/(?:^|至|到达|在|[^\u4e00-\u9fff])((?:往[\u4e00-\u9fff]{1,8}|[\u4e00-\u9fff]{1,8}方向))(?=\s*[KkＫｋ\d，,。])/) || [])[1]);
    const unitTimelines = readUnits(text);
    const laneControl = readLaneControl(text, c.laneCount);
    const kind = (text.match(INCIDENT_KIND) || [])[0] || "";
    if (!(stake && direction) && !(kind && (stake || direction || laneControl || unitTimelines.length) &&
        (new RegExp(HM_PATTERN).test(text) || stake))) return null;
    const damage = (text.match(/(?:无|有)路产损坏|(?:造成|未造成)路产损坏/) || [])[0] || "";
    const casualties = (text.match(/无人员伤亡|无人伤亡|有人员受伤|人员受伤|有人员伤亡/) || [])[0] || "";
    const vehicle = text.match(new RegExp("发现\\s*([^，,。；;\\n]{0,30}?)(" + VEHICLE_TYPE + ")(?=[^。；;\\n]{0,24}(?:发生|故障|停在|事故))"));
    const patrolWork = text.replace(new RegExp("(^|[，,。；;\\n])[^，,。；;\\n]*(?:" + UNIT_PATTERN + ")[^，,。；;\\n]*", "g"),
      clause => /我方|路政|机动班|协助|移交/.test(clause) ? clause : "");
    const locatedArrival = text.match(new RegExp("(" + HM_PATTERN + ")\\s*(?:到达|到达现场)[^，。\\n]{0,24}[KkＫｋ]"));
    const times = {
      reportedAt: readTimedAction(text, "接报|接到报警|接警"),
      arrivedAt: readTimedAction(patrolWork, "到场|到达现场") || (locatedArrival ? timeValue(locatedArrival[1]) : ""),
      reopenedAt: readTimedAction(patrolWork, "车辆(?:已)?拖离|车辆(?:已)?拖离现场|拖离|解封|恢复(?:正常)?通行"),
      departedAt: readTimedAction(patrolWork, "处理完毕|清理完毕|撤离完毕|撤离现场")
    };
    const explicitRecovery = readTimedAction(text, "现场(?:已)?解封|主线(?:已)?解封|恢复(?:正常)?通行");
    if (explicitRecovery) times.reopenedAt = explicitRecovery;
    if (/协助交警|配合交警/.test(text)) times.assistedPolice = true;
    return {
      direction, stake, stakeM, type: /事故/.test(kind) || !kind ? "交通事故" : kind,
      plate: vehicle ? normalizePlate(vehicle[1].replace(/^(?:一辆|一台|车牌[:：]?)\s*/, "")) : "",
      vehicleType: vehicle ? vehicle[2] : "",
      casualties, damage, laneControl, unitTimelines, reportTiming: times, text: normalizeTimes(text)
    };
  }

  // 区分外层出勤、事故起句和后续时效句，避免把同一事故的解封句拆成另一宗。
  function splitMobileText(text, context) {
    const outer = [];
    const incidents = [];
    let current = null;
    const normalized = text.replace(new RegExp("([。；;])(?=\\s*(?:" + HM_PATTERN + "|\\d+[、.]).{0,28}[KkＫｋ]\\s*\\d+)", "g"), "$1\n");
    normalized.split(/\r?\n/).forEach(line => {
      const cleanLine = line.trim();
      if (!cleanLine) return;
      const numbered = /^(?:\d+(?:、|\.(?!\d))\s*|【(?:事故|处置)[^】]*】\s*)/.test(cleanLine);
      const part = cleanLine.replace(/^(?:\d+(?:、|\.(?!\d))\s*|【(?:事故|处置)[^】]*】\s*)/, "");
      const candidate = parseQuickReportText(part, context);
      const outerLine = /(?:机动班|保畅).{0,45}(?:驾驶|出发|驻点)|(?:归队|收队).{0,45}(?:巡查里程|巡查\d)|【值班机同步|^(?:结束码表|最后公里数|码表\s*\d)/.test(part);
      const newIncident = !outerLine && candidate && (!current || numbered ||
        (candidate.stake && /发现|发生/.test(part) && (candidate.stake !== current.stake || candidate.direction !== current.direction)));
      if (newIncident) {
        current = { stake: candidate.stake, direction: candidate.direction, lines: [part] };
        incidents.push(current);
      } else if (current && !outerLine) {
        current.lines.push(part);
      } else {
        outer.push(part);
      }
    });
    return { outer: outer.join("\n"), incidents: incidents.map(block => parseQuickReportText(block.lines.join("\n"), context)) };
  }

  /**
   * 从机动班描述推导结构化出勤和事故快报。仅使用文本与调用方传入的配置。
   */
  function parseMobileSquadText(rawText, squadContext) {
    const context = squadContext || {};
    const raw = clean(rawText);
    if (!raw) return null;
    const split = splitMobileText(raw, context);
    const outer = split.outer;
    const dutySignal = /机动班|节假日保畅|驻点保畅|【值班机同步|(?:巡查里程|巡查|行驶里程)\s*[:：]?\s*\d+(?:\.\d+)?\s*(?:公里|km)|驾驶.+(?:出发|归队)/i.test(outer);
    if (!dutySignal && !split.incidents.length) return null;
    const find = regex => clean((outer.match(regex) || [])[1]);
    const explicitVehicle = find(/(?:值班机同步\s*[｜|]\s*车牌\s*[:：]\s*)([^｜|】\n]+)/) ||
      find(/(?:驾驶|执勤车(?:辆)?\s*[:：])\s*([^,，。；;\n\s]+?)(?=\s*(?:从|前往|由|出发|，|,|。|；|[\s]|$))/);
    const catalog = context.vehicles || [];
    const identified = dutyPlate(explicitVehicle);
    const foundVehicle = matchPatrolVehicle(identified, catalog);
    const outerVehicle = !identified ? catalog.map(dutyPlate).find(value => value && outer.toUpperCase().includes(value)) : "";
    const rawKm = find(/(?:巡查里程|行驶里程|巡查|行驶)\s*[:：约共]?\s*(\d+(?:\.\d+)?)\s*(?:公里|千米|km)/i);
    const legacy = context.readLegacy && outer ? context.readLegacy(outer) : {};
    const membersText = find(/(?:机动班组?|出勤人员\s*[:：])\s*([^，,。\n；;]{1,80}?)\s*(?=驾驶|从[^，。]{1,20}出发)/);
    const members = unique(membersText.replace(/\d+\s*(?:人次|人)|带交警|含交警/g, "").split(/[、，,+＋&和与\s]+/))
      .filter(name => !/交警|路警|巡查|执勤/.test(name));
    const date = find(/(\d{4}-\d{2}-\d{2})(?=\s+\d{1,2}[:时])/);
    const callTime = readTimedAction(outer, "接电|接到电话");
    const directDeparture = (outer.match(new RegExp("(" + HM_PATTERN + ")\\s*(?:机动班组?|出勤人员)")) || [])[1];
    const departTime = timeValue(directDeparture) || readTimedAction(outer, "出发");
    const returnTime = readTimedAction(outer, "归队|收队|返回驻地");
    const incidentCount = split.incidents.length ? split.incidents.filter(item => /事故/.test(item.type)).length
      : Number(find(/处理(?:交通)?事故\s*(\d+)\s*宗/)) || 0;
    return {
      mode: /节假日|保畅|驻点/.test(outer) || Boolean(callTime) ? "holiday" : (outer ? "daily" : (context.mode || "daily")),
      callTime, departTime, returnTime, date, members, text: raw,
      patrolVehicle: foundVehicle || outerVehicle || (/^[A-Z0-9]{3,4}$/.test(identified) ? "" : identified),
      origin: find(/(?:从|由)\s*([^，,。；;\n]{1,30}?)\s*出发/) || clean(context.origin),
      destination: find(/(?:前往|赴|在)\s*([^，,。；;\n]{1,40}?)\s*(?:驻点(?:保畅)?|保畅)(?=\s*(?:[，,。；;\n]|$))/) ||
        find(/(?:对|沿)\s*([^，,。；;\n]{1,40}?)\s*(?:路段)?(?:开展|进行)巡查/) ||
        find(/(?:出发[，,]\s*)巡查\s*([^，,。；;\n]{1,60})/),
      patrolKm: rawKm, endOdometer: readEndOdometer(outer),
      incidentCount, incidents: split.incidents, jointPolice: Boolean(legacy.jointPolice),
      peopleCount: members.length || legacy.peopleCount || 0, legacy
    };
  }

  function formatIncident(incident) {
    const lane = incident.laneControl;
    let body = withoutOdometer(incident.text);
    if (lane) {
      const phrase = monitor().describeLaneControl(lane);
      body = body.replace(/(?:封闭|占用|封)\s*(?:第?[1-4一二三四](?:车道|道)?(?:[、和与及]\s*)?)+(?:车道|道)(?:[，,][^。；\n]*?可通行)?/g, "");
      if (phrase && !body.includes(phrase)) body = body.replace(/[，,；;。\s]+$/, "") + "。" + phrase + "。";
    }
    [incident.casualties, incident.damage].filter(Boolean).forEach(detail => {
      if (!body.includes(detail)) body = body.replace(/[，,；;。\s]+$/, "") + "。" + detail + "。";
    });
    const retained = new Map(readUnits(body).map(row => [row.unit, row]));
    const supplements = (incident.unitTimelines || []).flatMap(row => {
      const current = retained.get(row.unit) || {};
      return monitor().describeUnitTimes(Object.assign({}, row, {
        arrivedAt: current.arrivedAt === row.arrivedAt ? "" : row.arrivedAt,
        departedAt: current.departedAt === row.departedAt ? "" : row.departedAt
      }));
    });
    if (incident.manual || incident.historyId) {
      const timing = incident.reportTiming || {};
      [["reportedAt", "接报"], ["arrivedAt", "我方到场"], ["reopenedAt", "恢复通行"], ["departedAt", "我方撤离完毕"]]
        .forEach(([key, label]) => {
          const time = displayTime(timing[key]);
          if (time && !body.includes(time + label)) supplements.push(time + label + "。");
        });
    }
    return [body.replace(/[，,][，,]/g, "，").replace(/，。/g, "。"), ...supplements].filter(Boolean).join("\n");
  }

  function withoutOdometer(text) {
    return clean(text).replace(/【值班机同步[^】\n]*】/g, "")
      .replace(/(?:结束码表|最后公里数)\s*[:：]?\s*-?\d+(?:\.\d+)?(?:\s*(?:公里|km))?/gi, "")
      .replace(/码表\s*[:：]?\s*\d+\s*(?:→|->|至|到)\s*-?\d+(?:\.\d+)?/g, "")
      .replace(/[，,；;]+\s*([。！？\n]|$)/g, "$1").trim();
  }

  function renderMessageTemplate(template, values, placeholders, optionalPhrases) {
    const body = Object.entries(optionalPhrases).reduce((text, [key, phrases]) => {
      if (clean(values[key])) return text;
      return phrases.reduce((output, [phrase, replacement = ""]) => output.split(phrase).join(replacement), text);
    }, template || "");
    return body.replace(/\{([A-Za-z]+)\}/g, (match, key) =>
      Object.prototype.hasOwnProperty.call(placeholders, key) ? clean(values[key]) : "")
      .replace(/[，,；;：:、]+(?=[。！？\n]|$)/g, "").replace(/(^|\n)[，,；;：:、]+/g, "$1").trim();
  }

  function buildStationReport(record, config, squadName) {
    return renderMessageTemplate(config.stationReportTemplate, Object.assign({}, record, {
      squadName, members: (record.members || []).join("、")
    }), STATION_PLACEHOLDERS, {
      destination: [["在{destination}驻点", "驻点"]],
      patrolVehicle: [["，车辆：{patrolVehicle}"], ["车辆：{patrolVehicle}"]],
      phone: [["，电话：{phone}"], ["电话：{phone}"]]
    });
  }

  function buildMobileSquadText(record, config, dutyCopy) {
    const tpl = record.mode === "holiday" ? config.holidayTemplate : config.dailyTemplate;
    const values = Object.assign({}, record, {
      callTime: displayTime(record.callTime), departTime: displayTime(record.departTime), returnTime: displayTime(record.returnTime),
      members: (record.members || []).join("、"),
      incidentsText: [record.freeDescription].concat((record.incidents || []).filter(item => !record.freeDescription || !item.fromDescription)
        .map((item, index) => (/事故/.test(item.type) ? "【事故" : "【处置") + (index + 1) + "】" + formatIncident(item)))
        .filter(Boolean).join("\n")
    });
    // 省略缺值对应的短语，同时保留其余自定义文案与处置原文。
    let body = withoutOdometer(renderMessageTemplate(tpl, values, PLACEHOLDERS, {
      callTime: [["{callTime}接电。"]],
      origin: [["从{origin}出发", "出发"]],
      destination: [["，巡查{destination}"], ["，前往{destination}驻点保畅"], ["巡查{destination}"], ["前往{destination}驻点保畅"]],
      patrolKm: [["，巡查里程{patrolKm}公里"], ["巡查里程{patrolKm}公里"]],
      returnTime: [["{returnTime}归队，"]],
      patrolVehicle: [["驾驶{patrolVehicle}"]]
    }));
    if (dutyCopy && clean(record.patrolVehicle) && /^\d+$/.test(clean(record.endOdometer))) {
      body += "\n【值班机同步｜车牌：" + clean(record.patrolVehicle) + "｜结束码表：" + record.endOdometer + "】";
    }
    return body.trim();
  }

  function getCrewMembers(shift, scope, labels, includeOtherCrews) {
    const contacts = App.Modules.contacts;
    if (!contacts || typeof contacts.loadTeamGroups !== "function") return [];
    const squadName = name => clean(name).replace(/^路政\s*/, "").replace(/\s+/g, "");
    const aliases = unique(labels.map(squadName));
    const crewName = clean(shift.crewName).replace(/班组$/, "");
    const groups = contacts.loadTeamGroups().filter(group => withinScope(group, scope) &&
      (group.squadId ? group.squadId === scope.squadId : aliases.includes(squadName(group.squad))));
    const isCurrent = group => !crewName || [group.name, group.leader].some(name => clean(name).replace(/班组$/, "") === crewName);
    const ordered = groups.filter(isCurrent);
    if (includeOtherCrews) ordered.push(...groups.filter(group => !isCurrent(group)));
    return ordered.flatMap(group => Array.isArray(group.members) ? group.members : []);
  }

  function getContext(shift, readLegacy, standalone) {
    const scope = scopeNow();
    const db = App.CustomDB;
    const config = db.getMobileSquadConfig();
    const settings = App.Storage.loadSquadSettings();
    const mapping = App.Utils.getDirectionMapping ? App.Utils.getDirectionMapping() : {};
    const project = App.ProjectConfig;
    const projectContext = project && project.getActiveProjectContext ? project.getActiveProjectContext() : null;
    const active = projectContext && projectContext.activeSquad;
    const templates = db.getPatrolRouteTemplates().filter(item => !item.deleted && item.squadId === scope.squadId);
    const configuredNodes = templates.flatMap(item => item.nodes);
    const activeRun = !shift.shiftId || configuredNodes.some(node => node.nodeType === "base") ? null :
      db.getPatrolRouteRuns().find(run => withinScope(run, scope) && run.status === "active" &&
        shift.shiftId && run.shiftId === shift.shiftId);
    const activeNodes = activeRun && Array.isArray(activeRun.entries) ? activeRun.entries : [];
    const nodes = configuredNodes.concat(activeNodes);
    const base = nodes.find(node => node.nodeType === "base" || node.entryType === "base");
    const storedVehicles = standalone && App.Storage.loadVehicles ? App.Storage.loadVehicles() : [];
    const fleet = storedVehicles.length ? storedVehicles : (App.getVehicles ? App.getVehicles() : []);
    const managed = fleet.filter(item => withinScope(item, scope)).map(item => typeof item === "string" ? item : item.name);
    const stationRules = db.getTollGateRules(scope);
    const stations = unique(nodes.map(node => node.name).concat(stationRules.map(rule => rule.name)));
    const serviceAreas = App.getServiceAreas ? App.getServiceAreas() : [];
    const locations = nodes.filter(node => ["toll_gate", "service_area"].includes(node.nodeType || node.entryType));
    const squadName = clean(projectContext && projectContext.activeSquadName) || clean(active && active.squadName) || clean(settings.squadName);
    return {
      scope, config, stations, readLegacy, squadName,
      prefixes: unique([mapping.ascLabel, mapping.descLabel, "K"]),
      mode: App.Storage.isHolidayModeActive(settings, shift.date) ? "holiday" : "daily",
      vehicles: unique(config.vehicles.concat(managed).map(dutyPlate)),
      members: unique(getCrewMembers(shift, scope, [squadName, settings.squadName], standalone).concat(config.members)),
      origin: config.origin || clean(active && (active.homeStation || active.baseStation)) || (base ? base.name : ""),
      destinations: unique(config.destinations.concat(standalone ?
        locations.map(node => node.name).concat(stationRules.map(rule => rule.name), serviceAreas.filter(item => withinScope(item, scope)).map(item => item.name))
        : stations)),
      directions: unique([mapping.ascLabel, mapping.descLabel, "双向"]),
      laneCount: Number(active && (active.defaultLaneCount || active.laneCount)) === 4 ? 4 : 3
    };
  }

  function odometerCheck(record, catalog, prior, existing) {
    const value = clean(record.endOdometer);
    if (!value) return { message: "未含结束码表：仅统计巡查里程，不更新车辆码表", eligible: false, error: false };
    const name = matchPatrolVehicle(record.patrolVehicle, catalog);
    if (!name) return { message: "结束码表未匹配到本队执勤车辆，请核对车牌", eligible: false, error: true };
    const previous = Math.max(Number(prior) || 0,
      existing && dutyPlate(existing.name) === dutyPlate(name) ? Number(existing.mobileReport.prevOdometer) || 0 : 0);
    const km = Number(value);
    const error = !/^\d+$/.test(value) || !Number.isSafeInteger(km) || km < previous ||
      (previous > 0 && km - previous > 1000);
    return { name, previous, value, error, eligible: !error,
      message: error ? "码表异常，请核对原码表 " + (previous || "未登记") + " 与新码表 " + value + "，或取消码表同步"
        : "将更新 " + name + " 结束码表：" + (previous || "未登记") + " → " + value };
  }

  function sourceIdentity(report, shift, scope, sessionId) {
    const first = report.incidents[0];
    const event = first && (first.eventId || [first.direction, first.stake, first.type].join("|"));
    const outing = report.departTime || report.callTime;
    const description = normalizeTimes(withoutOdometer(report.description)).replace(/\s+/g, " ");
    const identifier = outing ? [outing, dutyPlate(report.patrolVehicle)] : event ? [event]
      : report.returnTime ? [report.returnTime, dutyPlate(report.patrolVehicle)]
        : description ? [description] : [sessionId];
    return JSON.stringify([scope.orgId || "", scope.projectId || "", scope.squadId || "",
      shift.shiftId || "", shift.date, shift.shiftKey, ...identifier]);
  }

  function mergeIncidentUnits(previous, incoming) {
    const rows = new Map((previous || []).map(row => [row.unit, row]));
    (incoming || []).forEach(row => {
      const old = rows.get(row.unit) || {};
      rows.set(row.unit, {
        unit: row.unit, plates: row.plates.length ? row.plates : old.plates || [],
        arrivedAt: row.arrivedAt || old.arrivedAt || "", departedAt: row.departedAt || old.departedAt || ""
      });
    });
    return [...rows.values()];
  }

  function setIssueTiming(issue, values, date) {
    const timing = Object.assign({}, issue.reportTiming);
    ["reportedAt", "arrivedAt", "reopenedAt", "departedAt"].forEach(key => {
      const local = timeValue(values[key]);
      if (!local) return;
      timing[key] = local;
      const first = timeValue(values.reportedAt || timing.reportedAt);
      const afterMidnight = key !== "reportedAt" && first && local < first &&
        Number(first.slice(0, 2)) - Number(local.slice(0, 2)) >= 12;
      const next = afterMidnight ? new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10) : date;
      issue[key] = next + "T" + local + ":00+08:00";
    });
    if (issue.arrivedAt) issue.reachedScene = true;
    if (typeof values.assistedPolice === "boolean") {
      issue.assistedPolice = values.assistedPolice;
      timing.assistedPolice = values.assistedPolice;
    }
    if (issue.reportedAt && issue.arrivedAt) {
      const minutes = (Date.parse(issue.arrivedAt) - Date.parse(issue.reportedAt)) / 60000;
      if (minutes >= 0 && Number.isFinite(minutes)) issue.responseMinutes = minutes;
    }
    issue.reportTiming = timing;
  }

  function upsertIssues(issues, report, sourceKey, shift, scope, oldEntry, now) {
    const output = issues.slice();
    // 从原机动记录恢复关联，即使用户重新排序或修改事故文本也可以更新原事件。
    const previous = oldEntry && oldEntry.mobileReport.incidents || [];
    const used = new Set();
    const identity = item => [item.direction, item.stake, item.type].join("|");
    const incidentIds = report.incidents.map((incident, index) => {
      const linked = [incident.eventId, ...previous.filter(item => identity(item) === identity(incident)).map(item => item.eventId),
        previous[index] && previous[index].eventId].filter(Boolean);
      const byKey = sourceKey + "::" + index;
      const eligible = item => withinScope(item, scope) && !item.deletedAt && !item.deleted && !used.has(item.id);
      let existing = linked.map(id => output.find(item => item && item.id === id && eligible(item))).find(Boolean);
      existing = existing || output.find(item => eligible(item) && item.mobileSourceKey === byKey);
      if (!existing && incident.stake) {
        existing = output.find(item => eligible(item) && item.quickReportDraft && item.quickReportDraft.mode === "monitor" &&
          normalizeTimes(clean(item.note)) === normalizeTimes(clean(incident.text)) &&
          ((item.shiftDate || clean(item.reportedAt).slice(0, 10)) === shift.date ||
            (shift.acceptedAt && item.createdAt >= Date.parse(shift.acceptedAt))));
      }
      const where = [incident.direction, incident.stake].filter(Boolean).join("");
      const item = Object.assign({
        id: App.Utils.generateId("issue"), source: "机动班快报", status: "跟进中",
        description: "[" + incident.type + "] " + (where || "待核实位置"),
        autoTags: [incident.type], eventTypes: [incident.type], shiftTeam: shift.crewName || "",
        createdAt: Date.parse(shift.date + "T" + (timeValue(report.departTime) || "00:00") + ":00+08:00") || now,
        shiftDate: shift.date, shiftKey: shift.shiftKey
      }, existing, scope, { mobileSourceKey: byKey, note: incident.text });
      ["direction", "stake", "plate", "vehicleType", "casualties", "damage"].forEach(key => {
        if (incident[key]) item[key] = incident[key];
      });
      if (incident.laneControl) {
        const lanes = incident.laneControl;
        const oldLanes = item.laneControl;
        const releaseOnly = oldLanes && lanes.mode === "reopened" && !lanes.closedLanes.length &&
          !lanes.passableLanes.length && !lanes.fullClosure;
        item.laneControl = releaseOnly ? Object.assign({}, oldLanes, { mode: "reopened" }) : lanes;
      }
      item.unitTimelines = mergeIncidentUnits(item.unitTimelines, incident.unitTimelines);
      setIssueTiming(item, incident.reportTiming || {}, shift.date);
      if (item.laneControl && item.laneControl.mode === "reopened") {
        item.status = "已闭环";
        item.closedAt = item.closedAt || now;
      }
      if (!existing || JSON.stringify(existing) !== JSON.stringify(item)) {
        item.updatedAt = now;
        if (existing) output[output.indexOf(existing)] = item;
        else output.unshift(item);
      }
      used.add(item.id);
      return Object.assign({}, incident, { eventId: item.id });
    });
    return { issues: output, incidents: incidentIds };
  }

  /**
   * 显式提交一次草稿增量。主库失败时恢复原草稿，避免重试重复计数。
   */
  function syncEntry(shift, report, context, options) {
    const storage = App.Storage;
    const scope = context.scope;
    if (!sameScope(scopeNow(), scope) || !withinScope(shift, scope) || storage.isMainDataProtected()) {
      return { error: "当前班次或中队已切换，或本机数据处于恢复保护状态" };
    }
    if (!Number.isFinite(Date.parse(shift.date + "T00:00:00+08:00"))) return { error: "班次日期无效，请先核对班次" };
    const sourceKey = sourceIdentity(report, shift, scope, options.sessionId);
    const existing = shift.vehicles.find(item => item && item.mobileReport &&
      (item.mobileReport.sourceKey === sourceKey || (options.entryId && item.id === options.entryId)));
    const boundKey = existing ? existing.mobileReport.sourceKey : sourceKey;
    const matchedName = matchPatrolVehicle(report.patrolVehicle, context.vehicles);
    const previousMeter = report.endOdometer && matchedName
      ? vehicles().findLastEndKmForVehicle(matchedName, null, { scope, excludeVehicleId: existing && existing.id }) : "";
    const meter = odometerCheck(report, context.vehicles, previousMeter, existing);
    if (options.odometer && meter.error) return { error: meter.message };
    const data = App.getData();
    const oldIssues = data.issues;
    const issues = Array.isArray(oldIssues) ? oldIssues : [];
    const now = Date.now();
    const linked = options.events === true && report.incidents.length ? upsertIssues(issues, report, boundKey, shift, scope, existing, now)
      : { issues, incidents: report.incidents.map((item, index) => Object.assign({}, existing && existing.mobileReport.incidents[index], item)) };
    const entry = existing ? Object.assign({}, existing) : vehicles().createVehicleEntry("", "mobile");
    const previousReport = existing ? existing.mobileReport : {};
    const patrolKm = clean(report.patrolKm);
    if (patrolKm && (!/^\d+(?:\.\d+)?$/.test(patrolKm) || !Number.isFinite(Number(patrolKm)))) return { error: "巡查里程格式无效" };
    const entryName = options.odometer && meter.eligible ? meter.name : dutyPlate(report.patrolVehicle);
    const sameVehicle = dutyPlate(entry.name) === dutyPlate(entryName);
    if (!sameVehicle) entry.endKm = "";
    entry.name = entryName;
    entry.directKm = patrolKm;
    entry.jointPolice = Boolean(report.jointPolice);
    if (options.odometer && meter.eligible) entry.endKm = meter.value;
    entry.mobileReport = Object.assign({}, report, {
      sourceKey: boundKey, incidents: linked.incidents, patrolKm, patrolVehicle: entryName,
      prevOdometer: entry.endKm ? (sameVehicle ? previousReport.prevOdometer : undefined) ?? (meter.previous || "") : "",
      odometerUpdatedAt: entry.endKm ? (sameVehicle && existing && entry.endKm === existing.endKm
        ? previousReport.odometerUpdatedAt : now) : undefined,
      appliedPatrolKm: patrolKm ? Number(patrolKm) : 0
    });
    const changedIssues = linked.issues.some((item, i) => item !== issues[i]);
    if (existing && JSON.stringify(existing) === JSON.stringify(entry) && !changedIssues) return { entryId: entry.id };
    const summary = Object.assign({}, shift.dailySummary);
    Object.entries(STATS).forEach(([key, stat]) => {
      const delta = (Number(report.legacy && report.legacy[key]) || 0) - (Number(previousReport.legacy && previousReport.legacy[key]) || 0);
      if (delta) summary[stat] = Math.max(0, (Number(summary[stat]) || 0) + delta);
    });
    const next = Object.assign({}, shift, scope, {
      vehicles: existing ? shift.vehicles.map(item => item === existing ? entry : item) : shift.vehicles.concat(entry),
      mobilePeople: Math.max(0, (Number(shift.mobilePeople) || 0) + report.peopleCount - (previousReport.peopleCount || 0)),
      mobileTrips: Math.max(0, (Number(shift.mobileTrips) || 0) + (existing ? 0 : 1)),
      dailySummary: summary, _updatedAt: Math.max(now, (Number(shift._updatedAt) || 0) + 1)
    });
    const priorDraft = storage.loadShiftDraft();
    if (!storage.saveShiftDraft(next)) return { error: "机动班保存失败，请重试" };
    if (changedIssues) {
      data.issues = linked.issues;
      if (!App.commitData || App.commitData({ skipRender: true }) !== true) {
        data.issues = oldIssues;
        const restored = priorDraft ? storage.saveShiftDraft(priorDraft) : (storage.clearShiftDraft(), !storage.loadShiftDraft());
        return { error: restored ? "事件同步失败，机动班未保存，请重试" : "事件同步失败，草稿还原失败，请先核对本班记录" };
      }
    }
    Object.assign(shift, next);
    if (App.Sync && App.Sync.notifyLocalMutation) App.Sync.notifyLocalMutation("shift-draft");
    return { entryId: entry.id };
  }

  function button(label, handler) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "btn btn-sm btn-outline";
    node.textContent = label;
    node.addEventListener("click", handler);
    return node;
  }

  function element(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function appendSettings(body, onSaved) {
    const scope = scopeNow();
    const db = App.CustomDB;
    const config = db.getMobileSquadConfig();
    const defaults = db.getDefaultMobileTemplates();
    const section = element("section", "card section-stack ms-report");
    const title = element("h3", "card-title");
    title.textContent = "机动班模板与人员";
    section.appendChild(title);
    const hint = element("small", "text-muted");
    hint.textContent = Object.entries(PLACEHOLDERS).map(([key, name]) => name + " {" + key + "}").join(" · ");
    section.appendChild(hint);
    const fields = {};
    [["dailyTemplate", "日常机动描述模板"], ["holidayTemplate", "节假日保畅描述模板"], ["members", "机动班常用人员"],
      ["stationReportTemplate", "驻点报备发群模板"],
      ["vehicles", "执勤车辆"], ["destinations", "常用驻点 / 巡查路段"], ["origin", "默认出发站"]].forEach(([key, label]) => {
      const input = element(key === "origin" ? "input" : "textarea", "form-control");
      input.rows = key.endsWith("Template") ? 4 : 2;
      input.value = Array.isArray(config[key]) ? config[key].join("\n") : config[key];
      if (Array.isArray(config[key])) input.placeholder = key === "members" ? "每行一名人员简称" : "每行一项，留空复用已有车辆或站点";
      fields[key] = input;
      const group = App.UI.createFormGroup(label, input);
      if (key === "members" || key === "stationReportTemplate") {
        const note = element("small", "text-muted");
        note.textContent = key === "members" ? "工作台按当前班组、同中队其他班组、常用人员依次合并。每行一名。"
          : Object.entries(STATION_PLACEHOLDERS).map(([key, name]) => name + " {" + key + "}").join(" · ");
        group.appendChild(note);
      }
      section.appendChild(group);
      if (defaults[key]) section.appendChild(button("恢复" + label + "默认值", () => { input.value = defaults[key]; }));
    });
    section.appendChild(button("保存机动班配置", () => {
      if (!sameScope(scope, scopeNow())) {
        App.UI.showToast("当前中队已切换，请重新打开配置", "warning");
        return;
      }
      const patch = Object.fromEntries(Object.entries(fields).map(([key, input]) => [
        key, Array.isArray(config[key]) ? unique(input.value.split(/[\n、,，]+/)) : input.value
      ]));
      const saved = db.saveMobileSquadConfig(patch);
      if (saved && onSaved) onSaved();
      App.UI.showToast(saved ? "机动班配置已保存" : "机动班配置保存失败，请重试", saved ? "success" : "error");
    }));
    body.appendChild(section);
  }

  function createWorkspace(shift, helpers) {
    return openModal(shift, "", Object.assign({}, helpers, { standalone: true }));
  }

  // 发送端与接收端共用表单。发送端的草稿与保存记录独立于当班台账。
  function openModal(shift, prefillText, helpers) {
    const standalone = Boolean(helpers.standalone);
    const context = getContext(shift, helpers.parseLegacy, standalone);
    const storage = App.Storage;
    const readKnownMeters = () => vehicles().getVehicleEndReadings(context.vehicles, null, { scope: context.scope });
    let latestMeters = standalone ? null : readKnownMeters();
    const sessionId = App.Utils.generateId("mobile-report");
    let mode = context.mode;
    let modeChosen = false;
    let composing = false;
    let entryId = "";
    let parsed = null;
    let incidents = [];
    let undoText = null;
    let timer;
    let rawMeterInput = null;
    let rawStartInput = null;
    const dirty = new Set();
    const body = element("div", "section-stack ms-report" + (standalone ? " ms-workspace" : ""));
    const modeBadge = element("span", "chip-btn");
    modeBadge.setAttribute("aria-label", "机动班填报类型");
    const modeButtons = [];
    if (standalone) {
      body.setAttribute("aria-label", "机动班工作视图");
      const header = element("section", "card section-stack ms-workspace-top");
      const title = element("h2", "card-title");
      title.textContent = "机动班工作台";
      const heading = element("div", "ms-workspace-heading");
      heading.append(button("返回待接班", () => {
        if (composing || !flushDraft()) return;
        dispose();
        helpers.onBack();
      }), title);
      header.appendChild(heading);
      const modeRow = element("div", "ms-workspace-modes");
      modeRow.setAttribute("role", "group");
      modeRow.setAttribute("aria-label", "机动班填报类型");
      [["daily", "日常机动"], ["holiday", "节假日保畅"]].forEach(([key, label]) => {
        const choice = button(label, () => {
          if (composing) return;
          mode = key;
          paintMode();
          refresh();
        });
        modeButtons.push([key, choice]);
        modeRow.appendChild(choice);
      });
      header.appendChild(modeRow);
      body.appendChild(header);
    } else body.appendChild(modeBadge);
    const existingRow = element("div", "ms-report-wrap");
    if (!standalone) body.appendChild(existingRow);
    const core = standalone ? workSection("① 出发与驻点报备") : null;
    const finish = standalone ? workSection("③ 归队里程与汇报") : null;
    function workSection(label) {
      const section = element("section", "card section-stack ms-workspace-stage");
      const heading = element("h3", "card-title");
      heading.textContent = label;
      section.setAttribute("aria-label", label);
      section.appendChild(heading);
      return section;
    }
    if (standalone) body.appendChild(core);
    const description = element("textarea", "form-control");
    description.rows = 4;
    description.value = prefillText || "";
    description.placeholder = standalone ? "可手写事故或处置经过，也可粘贴快报"
      : "可粘贴机动班汇报或事故快报，也可用下方表单生成";
    description.setAttribute("aria-label", standalone ? "事故与处置描述" : "机动班描述");
    const descriptionGroup = App.UI.createFormGroup(standalone ? "事故与处置描述（选填）" : "粘贴机动班描述", description);
    if (!standalone) body.appendChild(descriptionGroup);

    const formDetails = element("details", "ms-report-form");
    const formSummary = element("summary");
    formSummary.textContent = standalone ? "出勤人员、联系电话与驻点" : "生成 / 补录出勤信息";
    formDetails.appendChild(formSummary);
    if (standalone) formDetails.open = true;
    else body.appendChild(formDetails);
    const fields = {};
    const memberChips = new Map();
    const vehicleChips = new Map();
    let confirmedMembers = "";
    const splitMembers = raw => unique(raw.split(/[、,，\s]+/));
    function readMembers(raw) {
      const remainder = confirmedMembers && raw.startsWith(confirmedMembers) ? raw.slice(confirmedMembers.length) : "";
      return splitMembers(standalone && remainder ? confirmedMembers + "、" + remainder : raw);
    }
    function confirmMembers() {
      const input = fields.members;
      if (!standalone || composing || document.activeElement === input) return;
      confirmedMembers = readMembers(input.value).join("、");
      if (input.value !== confirmedMembers) input.value = confirmedMembers;
      refresh();
    }
    const timingGrid = element("div", "ms-report-grid");
    const timeBindings = new Map();
    let activeTime = "departTime";
    const nudges = element("div", "ms-report-wrap");
    nudges.setAttribute("aria-label", "当前时间输入微调");
    if (!standalone) formDetails.appendChild(timingGrid);
    [["callTime", "接电时间"], ["departTime", "出发时间"], ["returnTime", "归队时间"]].forEach(([key, label]) => {
      const row = element("div", "ms-report-time");
      const input = element("input", "form-control");
      input.type = "text";
      input.placeholder = "HH:mm";
      input.setAttribute("aria-label", label);
      fields[key] = input;
      const binding = App.NumericInputs.bindTimeField(input, { baseDate: shift.date, onChange: refresh });
      timeBindings.set(key, binding);
      input.addEventListener("focus", () => { activeTime = key; });
      row.appendChild(input);
      row.appendChild(button("此刻", () => {
        if (composing) return;
        dirty.add(key);
        activeTime = key;
        binding.setNow();
        refresh();
      }));
      (standalone && key === "returnTime" ? finish : timingGrid).appendChild(App.UI.createFormGroup(label, row));
    });
    if (!standalone) [-5, -1, 1, 5].forEach(delta => nudges.appendChild(button((delta > 0 ? "+" : "") + delta + "m", () => {
      if (composing) return;
      dirty.add(activeTime);
      timeBindings.get(activeTime).nudgeMinutes(delta);
      refresh();
    })));
    if (!standalone) formDetails.appendChild(nudges);
    const phoneButton = button("使用首位出勤人员的号码", () => {
      if (composing || !phoneSuggestion) return;
      fields.phone.value = phoneSuggestion;
      dirty.add("phone");
      refresh();
    });
    const contacts = App.Modules.contacts;
    const phoneLookup = standalone && contacts && contacts.getCrewPhoneLookup
      ? contacts.getCrewPhoneLookup(context.scope, context.squadName) : new Map();
    let phoneSuggestion = "";
    const profileFields = [["members", "出勤人员", context.members]];
    if (standalone) profileFields.push(["phone", "联系电话", []]);
    profileFields.push(["patrolVehicle", "执勤车辆", context.vehicles], ["origin", "出发站", context.stations],
      ["destination", "驻点 / 巡查路段", context.destinations]);
    profileFields.forEach(([key, label, choices]) => {
      const input = element("input", "form-control");
      input.type = key === "phone" ? "tel" : "text";
      input.setAttribute("aria-label", label);
      fields[key] = input;
      const group = App.UI.createFormGroup(label, input);
      if (standalone && key === "members") {
        input.addEventListener("focusout", confirmMembers);
        input.addEventListener("change", confirmMembers);
        input.addEventListener("keydown", event => {
          if (event.key === "Enter" && !event.isComposing && !composing) {
            event.preventDefault();
            input.blur();
          }
        });
      }
      if (standalone && key === "phone") group.appendChild(phoneButton);
      if (choices.length && (!standalone && key === "destination" || key === "origin")) {
        const list = element("datalist");
        list.id = sessionId + "_" + key;
        choices.forEach(choice => {
          const option = element("option");
          option.value = choice;
          list.appendChild(option);
        });
        input.setAttribute("list", list.id);
        group.appendChild(list);
      } else if (choices.length) {
        const chips = element("div", "ms-report-wrap");
        if (standalone && key === "destination") {
          chips.setAttribute("role", "group");
          chips.setAttribute("aria-label", "常用收费站与服务区驻点");
        }
        choices.forEach(choice => {
          const chip = button(choice, () => {
            if (composing) return;
            if (key === "members") {
              const selected = readMembers(input.value);
              input.value = (selected.includes(choice) ? selected.filter(value => value !== choice) : selected.concat(choice)).join("、");
              confirmedMembers = input.value;
            } else input.value = choice;
            if (key === "patrolVehicle") meterChoice = null;
            dirty.add(key);
            refresh();
          });
          if (key === "members") memberChips.set(choice, chip);
          if (key === "patrolVehicle") vehicleChips.set(choice, chip);
          chips.appendChild(chip);
        });
        if (standalone && key === "members" && choices.length > 12) {
          const directory = element("details", "ms-report-form");
          const summary = element("summary");
          summary.textContent = "快捷选择出勤人员（" + choices.length + "）";
          directory.append(summary, chips);
          group.appendChild(directory);
        } else group.appendChild(chips);
      }
      if (standalone && key === "destination") {
        input.placeholder = "可输入方向、任意桩号或地点";
        const prefixes = element("div", "ms-report-wrap");
        prefixes.setAttribute("aria-label", "驻点方向与桩号快捷前缀");
        context.prefixes.forEach(prefix => prefixes.appendChild(button(prefix, () => {
          if (composing) return;
          const raw = clean(input.value);
          const direction = context.prefixes.find(label => label !== "K" && raw.startsWith(label)) || "";
          const location = raw.slice(direction.length).trimStart();
          input.value = prefix === "K" ? direction + (/^[Kk]/.test(location) ? location : "K" + location) : prefix + location;
          dirty.add(key);
          refresh();
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        })));
        group.appendChild(prefixes);
      }
      (standalone && key === "patrolVehicle" ? core : formDetails).appendChild(group);
    });
    const mileageGrid = element("div", "ms-report-grid");
    const returnMeta = element("div", "ms-report-grid ms-return-meta");
    const meterFields = standalone
      ? [["startOdometer", "开始公里数（km）"], ["endOdometer", "归队公里数（km）"], ["patrolKm", "巡查里程（km）"], ["peopleCount", "出动人次"]]
      : [["patrolKm", "巡查里程（公里）"], ["endOdometer", "结束码表（选填）"], ["peopleCount", "出动人次"]];
    meterFields.forEach(([key, label]) => {
      const input = element("input", "form-control");
      input.type = "text";
      input.inputMode = key === "patrolKm" ? "decimal" : "numeric";
      input.setAttribute("aria-label", label);
      fields[key] = input;
      if (key === "patrolKm") App.NumericInputs.bindDecimalField(input);
      if (key === "endOdometer" || key === "startOdometer") App.NumericInputs.bindOdometerField(input);
      if (key === "peopleCount") App.NumericInputs.bindCounterField(input);
      const group = App.UI.createFormGroup(label, input);
      if (standalone && key === "startOdometer") core.appendChild(group);
      else if (standalone && key === "peopleCount") returnMeta.appendChild(group);
      else mileageGrid.appendChild(group);
    });
    if (standalone) {
      core.append(formDetails, timingGrid);
      finish.appendChild(mileageGrid);
    } else formDetails.appendChild(mileageGrid);
    const rangeHint = element("small", "text-muted");
    rangeHint.setAttribute("aria-live", "polite");
    const recalculate = button("按码表重算", () => {
      if (composing) return;
      dirty.delete("patrolKm");
      refresh();
    });
    if (standalone) finish.append(rangeHint, recalculate);
    const joint = element("input");
    joint.type = "checkbox";
    const jointLabel = element("label", "inline-check-row");
    jointLabel.appendChild(joint);
    jointLabel.append("路警联巡（含交警）");
    if (standalone) {
      returnMeta.prepend(jointLabel);
      finish.appendChild(returnMeta);
    } else formDetails.appendChild(jointLabel);
    joint.addEventListener("change", () => { dirty.add("jointPolice"); refresh(); });

    const incidentSection = standalone ? element("details", "card ms-workspace-stage ms-incidents") : body;
    const incidentBadge = element("span", "ms-incidents-status");
    if (standalone) {
      incidentSection.setAttribute("aria-label", "② 事故与处置描述");
      const title = element("summary", "ms-incidents-summary");
      title.append("② 事故与处置描述", incidentBadge);
      incidentSection.appendChild(title);
      const summary = element("small", "text-muted");
      summary.textContent = "个人填报仅生成汇报并保存本机记录。由值班机接收后确认入账。";
      incidentSection.append(descriptionGroup, summary);
      body.appendChild(incidentSection);
    }
    const reports = element("div", "section-stack");
    incidentSection.appendChild(reports);
    const nested = element("details", "ms-report-form");
    const nestedSummary = element("summary");
    nestedSummary.textContent = standalone ? "补充事故或处置快报" : "补充事故快报";
    nested.appendChild(nestedSummary);
    incidentSection.appendChild(nested);
    const editor = element("div", "section-stack");
    nested.appendChild(editor);
    let incidentEditor = null;
    let pendingIncident = null;
    let editorTouched = false;
    nested.addEventListener("toggle", () => {
      if (!nested.open || incidentEditor) return;
      incidentEditor = monitor().mountMobileIncidentEditor(editor, {
        shiftDate: shift.date, shiftKey: shift.shiftKey, directions: context.directions, standalone
      }, report => {
        incidents = incidents.concat(Object.assign({ manual: true }, report));
        nested.open = false;
        if (standalone) {
          incidentEditor.restore(null);
          editorTouched = false;
        }
        paintIncidents();
        refresh();
      });
      if (pendingIncident) {
        incidentEditor.restore(pendingIncident);
        pendingIncident = null;
        editorTouched = true;
      }
    });

    const recent = standalone ? [] : monitor().getShiftMonitorReports(shift.date, shift.shiftKey, context.scope, shift.acceptedAt)
      .filter(item => /^accident/.test(item.sendType));
    if (recent.length) {
      const pick = element("details", "ms-report-form");
      const title = element("summary");
      title.textContent = "挂接本班监控群快发";
      pick.appendChild(title);
      recent.forEach(item => {
        const row = element("label", "inline-check-row ms-report-history");
        const checkbox = element("input");
        checkbox.type = "checkbox";
        row.appendChild(checkbox);
        row.append(item.text);
        pick.appendChild(row);
        checkbox.addEventListener("change", () => {
          if (!checkbox.checked) incidents = incidents.filter(record => record.historyId !== item.id);
          else {
            const raw = parseQuickReportText(item.text, context) || {};
            const eventId = item.monitorState ? item.monitorState.eventId : "";
            const attached = Object.assign({}, raw, {
              type: "交通事故", text: item.text, direction: item.direction, stake: item.stake, plate: item.plate,
              vehicleType: item.vehicleType, laneControl: item.laneControl || raw.laneControl,
              unitTimelines: item.unitTimelines || raw.unitTimelines || [], reportTiming: item.reportTiming || raw.reportTiming,
              historyId: item.id, eventId
            });
            const openCopy = incidents.find(record => eventId && record.eventId === eventId);
            if (openCopy) {
              checkbox.checked = false;
              App.UI.showToast("本条事件已挂接", "info");
              return;
            }
            incidents.push(attached);
          }
          paintIncidents();
          refresh();
        });
      });
      body.appendChild(pick);
    }

    const stationPreview = element("output", "ms-station-preview");
    stationPreview.setAttribute("aria-label", "驻点报备预览");
    const stationHint = element("small", "text-muted");
    if (standalone) {
      const copyStation = button("一键复制驻点报备（发群）", () => {
        if (composing) return;
        const text = buildStationReport(currentReport(), App.CustomDB.getMobileSquadConfig(), context.squadName);
        App.Utils.copyText(text).then(ok => App.UI.showToast(ok ? "已复制驻点报备" : "复制失败", ok ? "success" : "warning"));
      });
      copyStation.className = "btn btn-primary";
      const stationGroup = App.UI.createFormGroup("驻点报备发群", stationPreview);
      stationGroup.append(stationHint, copyStation);
      core.appendChild(stationGroup);
      body.appendChild(finish);
    }
    const hints = element("div", "ms-report-wrap");
    (standalone ? finish : body).appendChild(hints);
    const previewArea = element("pre", "ms-report-preview");
    previewArea.setAttribute("aria-label", "机动班预览");
    (standalone ? finish : body).appendChild(previewArea);
    const controls = element("div", "ms-report-wrap");
    const undoBtn = button("撤销重排", () => {
      if (undoText === null || composing) return;
      description.value = undoText;
      undoText = null;
      undoBtn.disabled = true;
    });
    undoBtn.disabled = true;
    if (!standalone) controls.appendChild(button("按当前模板规范化重排", () => {
      if (composing) return;
      undoText = description.value;
      description.value = buildMobileSquadText(currentReport(), context.config, false);
      undoBtn.disabled = false;
    }));
    if (!standalone) controls.appendChild(undoBtn);

    const attachOdometer = standalone ? checkboxRow("附带归队码表供值班机入账", true, finish) : null;
    if (attachOdometer) attachOdometer.addEventListener("change", refresh);
    const events = standalone ? null : checkboxRow("同步事件跟踪与本班日报时效", false);
    const odo = standalone ? null : checkboxRow("更新对应车辆最后公里数", true);
    const meterHint = element("small", "text-muted");
    meterHint.setAttribute("aria-live", "polite");
    if (!standalone) body.appendChild(meterHint);
    let meterChoice = null;
    let previewMeter = null;
    const skipMeter = button("确认仅保存统计，跳过码表", () => {
      meterChoice = false;
      odo.checked = false;
      refresh();
    });
    if (!standalone) {
      body.appendChild(skipMeter);
      odo.addEventListener("change", () => { meterChoice = odo.checked; });
    }
    function checkboxRow(label, initial, target = body) {
      const check = element("input");
      check.type = "checkbox";
      check.checked = initial;
      const row = element("label", "inline-check-row");
      row.appendChild(check);
      row.append(label);
      target.appendChild(row);
      return check;
    }

    const send = button(standalone ? "复制归队汇报（发巡查班/值班机）" : "复制规范文本",
      () => copy(standalone && attachOdometer.checked && Boolean(readMeterRange().end)));
    if (standalone) send.className = "btn btn-primary ms-return-copy";
    controls.appendChild(send);
    if (!standalone) controls.appendChild(button("仅发值班机（附码表）", () => copy(true)));
    (standalone ? finish : body).appendChild(controls);
    const savedSection = element("details", "ms-report-form");
    const savedTitle = element("summary");
    const savedList = element("div", "ms-report-wrap");
    savedSection.append(savedTitle, savedList);
    savedSection.addEventListener("toggle", renderSavedRecords);
    const draftStatus = element("small", "text-muted");
    draftStatus.setAttribute("role", "status");
    let close;
    if (standalone) {
      controls.className += " ms-workspace-actions";
      controls.append(button("保存本机记录", saveLocalRecord), button("清空重置", resetWorkspace));
      finish.append(draftStatus, savedSection);
    } else {
      body.appendChild(button("立即同步本机", () => submit(false)));
      const footer = element("div", "modal-footer-actions ms-report-wrap");
      footer.appendChild(button("取消", () => close()));
      const saveButton = button("保存机动班记录", () => submit(true));
      saveButton.className = "btn btn-primary";
      footer.appendChild(saveButton);
      close = App.UI.openModal({
        title: "添加机动班", bodyEl: body, footerEl: footer, onClose: () => clearTimeout(timer)
      });
    }

    function paintMode() {
      modeBadge.textContent = mode === "holiday" ? "节假日保畅" : "日常机动";
      modeButtons.forEach(([key, node]) => node.setAttribute("aria-pressed", String(mode === key)));
    }

    function meterValue(input, field) {
      return clean(input === null ? fields[field].value : input).normalize("NFKC");
    }

    // 仅从两端显式整数码表推导行驶里程。
    function readMeterRange() {
      const start = meterValue(rawStartInput, "startOdometer");
      const end = meterValue(rawMeterInput, "endOdometer");
      const valid = value => /^\d+$/.test(value) && Number.isSafeInteger(Number(value));
      if (start && !valid(start) || end && !valid(end)) {
        return { start, end, error: "请填写有效的整数公里数" };
      }
      if (!start || !end) return { start, end };
      if (Number(end) < Number(start)) return { start, end, error: "归队公里数小于开始公里数，请核对" };
      return { start, end, distance: String(Number(end) - Number(start)) };
    }

    function currentReport() {
      const value = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, clean(input.value)]));
      const members = readMembers(value.members);
      const people = value.peopleCount === "" || (dirty.has("members") && !dirty.has("peopleCount"))
        ? members.length : Number(value.peopleCount);
      const range = standalone && readMeterRange();
      return Object.assign(value, {
        mode, members, peopleCount: Number.isSafeInteger(people) && people >= 0 ? people : 0,
        patrolKm: range && !dirty.has("patrolKm") ? range.distance || "" : value.patrolKm,
        endOdometer: range ? (range.error ? "" : range.end) : rawMeterInput === null ? value.endOdometer : rawMeterInput,
        freeDescription: standalone ? description.value : "",
        callTime: timeValue(value.callTime), departTime: timeValue(value.departTime), returnTime: timeValue(value.returnTime),
        patrolVehicle: matchPatrolVehicle(value.patrolVehicle, context.vehicles) || dutyPlate(value.patrolVehicle),
        incidents, incidentCount: incidents.length ? incidents.filter(item => /事故/.test(item.type)).length : (parsed && parsed.incidentCount) || 0,
        legacy: parsed && parsed.legacy || {}, jointPolice: joint.checked,
        description: description.value.trim()
      });
    }

    function applyReport(value) {
      Object.entries(fields).forEach(([key, input]) => {
        if (dirty.has(key) || document.activeElement === input || composing) return;
        input.value = key === "members" ? (value.members || []).join("、")
          : key === "patrolVehicle" ? dutyPlate(value[key]) : clean(value[key]);
        if (key === "endOdometer") rawMeterInput = null;
      });
      if (!dirty.has("jointPolice")) joint.checked = Boolean(value.jointPolice);
    }

    function recognize() {
      if (composing) return;
      clearTimeout(timer);
      timer = null;
      const recognized = parseMobileSquadText(description.value, context);
      incidents = incidents.filter(item => item.historyId || item.manual);
      if (recognized) {
        const attached = new Set(incidents.map(item => item.text));
        incidents = incidents.concat(recognized.incidents.filter(item => !attached.has(item.text))
          .map(item => standalone ? Object.assign({ fromDescription: true }, item) : item));
        if (!standalone && !modeChosen) mode = recognized.mode;
      }
      if ((parsed && parsed.endOdometer) !== (recognized && recognized.endOdometer)) meterChoice = null;
      parsed = recognized;
      if (!standalone) applyReport(recognized || { origin: context.origin });
      paintMode();
      paintIncidents();
      refresh();
    }

    function paintIncidents() {
      if (standalone) {
        incidentBadge.textContent = incidents.length ? "已记 " + incidents.length + " 宗"
          : clean(description.value) ? "已填描述" : editorTouched ? "快报草稿" : "选填 · 无事故可跳过";
      }
      reports.replaceChildren();
      incidents.forEach((item, index) => {
        const card = element("div", "ms-report-form");
        const heading = element("strong");
        heading.textContent = [item.direction, item.stake, item.type].filter(Boolean).join(" · ");
        card.appendChild(heading);
        const stats = element("small", "text-muted");
        stats.textContent = (item.laneControl ? monitor().describeLaneControl(item.laneControl) + " · " : "") +
          (item.unitTimelines || []).length + " 个联动单位 · " +
          Object.values(item.reportTiming || {}).filter(value => typeof value === "string" && value).length + " 个时效节点";
        card.appendChild(stats);
        if (standalone && item.fromDescription) {
          reports.appendChild(card);
          return;
        }
        const fieldsRow = element("div", "ms-report-wrap");
        [["casualties", "伤亡说明", ["无人员伤亡", "有人员受伤"]], ["damage", "路产说明", ["无路产损坏", "有路产损坏"]]].forEach(([key, label, choices]) => {
          const input = element("select", "form-control");
          input.setAttribute("aria-label", label + " " + (index + 1));
          [item[key] || ""].concat(choices).filter((value, i, all) => all.indexOf(value) === i).forEach(value => {
            const opt = element("option");
            opt.value = value;
            opt.textContent = value || "补填" + label;
            input.appendChild(opt);
          });
          input.addEventListener("change", () => { item[key] = input.value; refresh(); });
          fieldsRow.appendChild(input);
        });
        fieldsRow.appendChild(button("移除快报", () => {
          incidents = incidents.filter((value, i) => i !== index);
          paintIncidents();
          refresh();
        }));
        card.appendChild(fieldsRow);
        reports.appendChild(card);
      });
    }

    let hintSignature = "";
    function refresh() {
      if (composing) return;
      const report = currentReport();
      if (standalone) {
        const range = readMeterRange();
        if (!dirty.has("patrolKm") && document.activeElement !== fields.patrolKm) fields.patrolKm.value = report.patrolKm;
        rangeHint.textContent = range.error || (range.distance !== undefined ? "码表差 " + range.distance + " km" :
          "可直接填巡查里程。归队公里数留空时，值班机只导入里程。");
        rangeHint.classList.toggle("ms-report-error", Boolean(range.error));
        recalculate.hidden = range.distance === undefined || !dirty.has("patrolKm");
        attachOdometer.closest("label").hidden = !range.end;
        const text = buildStationReport(report, context.config, context.squadName);
        stationPreview.textContent = text;
        stationPreview.title = text;
        const missing = [!report.members.length && "人员", !report.destination && "驻点", !report.patrolVehicle && "车牌", !report.phone && "电话"].filter(Boolean);
        stationHint.textContent = missing.length ? "待补：" + missing.join("、") + "。可复制当前内容。" : "";
        phoneSuggestion = phoneLookup.get(report.members[0]) || "";
        phoneButton.hidden = !phoneSuggestion || phoneSuggestion === report.phone;
        phoneButton.textContent = phoneSuggestion ? "回填 " + (report.members[0] || "") + " 的号码" : "";
      }
      if (dirty.has("members") && !dirty.has("peopleCount") && document.activeElement !== fields.peopleCount) {
        fields.peopleCount.value = String(report.peopleCount);
      }
      const pickedMembers = new Set(report.members);
      memberChips.forEach((chip, name) => {
        const active = pickedMembers.has(name);
        chip.setAttribute("aria-pressed", String(active));
        chip.classList.toggle("is-active", active);
      });
      vehicleChips.forEach((chip, plate) => chip.setAttribute("aria-pressed", String(report.patrolVehicle === plate)));
      const identified = parsed || incidents.length || dirty.size || (standalone && clean(description.value));
      const withOdometer = Boolean(attachOdometer && attachOdometer.checked);
      previewArea.textContent = identified ? buildMobileSquadText(report, context.config, withOdometer) : "";
      previewArea.hidden = !identified;
      const missing = [];
      if (identified && !report.returnTime) missing.push(["补填归队时间", "returnTime"]);
      if (identified && report.patrolKm === "") missing.push(["补填巡查里程", "patrolKm"]);
      incidents.forEach((item, i) => {
        if (standalone && item.fromDescription) return;
        if (!item.casualties) missing.push(["事故 " + (i + 1) + " 补填伤亡", "伤亡说明 " + (i + 1)]);
        if (!item.damage) missing.push(["事故 " + (i + 1) + " 补填路产", "路产说明 " + (i + 1)]);
      });
      const signature = JSON.stringify(missing);
      if (signature !== hintSignature) {
        hintSignature = signature;
        hints.replaceChildren(...missing.map(([label, key]) => button(label, () => {
          if (fields[key]) {
            if (formDetails.contains(fields[key])) formDetails.open = true;
            fields[key].focus();
          } else {
            const select = reports.querySelector('[aria-label="' + key + '"]');
            if (select) select.focus();
          }
        })));
      }
      if (standalone) return;
      const existing = shift.vehicles.find(item => item.id === entryId && item.mobileReport);
      const meter = odometerCheck(report, context.vehicles, latestMeters.get(dutyPlate(report.patrolVehicle)), existing);
      previewMeter = meter;
      meterHint.textContent = meter.error && meterChoice === false ? meter.message + "（已确认跳过）" : meter.message;
      meterHint.hidden = !identified;
      meterHint.classList.toggle("ms-report-error", meter.error);
      skipMeter.hidden = !meter.error || meterChoice === false;
      odo.disabled = !meter.eligible;
      if (document.activeElement !== odo) odo.checked = meter.eligible && meterChoice !== false;
    }

    function copy(duty) {
      if (composing) return;
      if (timer) { clearTimeout(timer); timer = null; recognize(); }
      const report = currentReport();
      if (!hasReportContent()) {
        App.UI.showToast("请先填写出勤信息或粘贴快报", "warning");
        return;
      }
      if (standalone && duty && readMeterRange().error) {
        App.UI.showToast(readMeterRange().error, "warning");
        return;
      }
      const text = buildMobileSquadText(report, standalone ? App.CustomDB.getMobileSquadConfig() : context.config, duty);
      App.Utils.copyText(text).then(ok => App.UI.showToast(!ok ? "复制失败" :
        duty && !/^\d+$/.test(report.endOdometer) ? "未填有效码表，已复制正文" :
          duty && !report.patrolVehicle ? "未填执勤车辆，已复制正文" : "已复制", ok ? "success" : "warning"));
    }

    function hasReportContent() {
      return parsed || incidents.length || (standalone && clean(description.value)) ||
        Object.keys(fields).some(key => key !== "origin" && clean(fields[key].value));
    }

    function submit(closeAfter) {
      if (composing) return;
      if (timer) { clearTimeout(timer); timer = null; recognize(); }
      if (helpers.isCurrent && !helpers.isCurrent()) {
        App.UI.showToast("当前班次已切换，请重新打开机动班", "warning");
        return;
      }
      const report = currentReport();
      if (!parsed && !dirty.size && !incidents.length) {
        App.UI.showToast("请先填写出勤信息或粘贴有效快报", "warning");
        return;
      }
      if (report.endOdometer && previewMeter && previewMeter.error && meterChoice !== false) {
        App.UI.showToast(previewMeter.message, "warning");
        return;
      }
      const result = syncEntry(shift, report, context, {
        sessionId, entryId, events: events.checked, odometer: odo.checked
      });
      if (result.error) {
        App.UI.showToast(result.error, "warning");
        return;
      }
      entryId = result.entryId;
      latestMeters = readKnownMeters();
      renderExisting();
      refresh();
      if (closeAfter) close();
      if (App.renderCurrentTab) App.renderCurrentTab();
      App.UI.showToast("机动班已同步本机", "success");
    }

    function renderExisting() {
      existingRow.replaceChildren();
      shift.vehicles.filter(item => item.mobileReport).forEach((item, index) => {
        const summary = [item.mobileReport.departTime || "记录 " + (index + 1), item.name].filter(Boolean).join(" · ");
        existingRow.appendChild(button("编辑 " + summary, () => {
          if (composing) return;
          clearTimeout(timer);
          timer = null;
          entryId = item.id;
          const saved = item.mobileReport;
          mode = saved.mode;
          modeChosen = true;
          parsed = saved;
          incidents = (saved.incidents || []).map(value => Object.assign({}, value));
          description.value = saved.description || "";
          dirty.clear();
          meterChoice = null;
          applyReport(saved);
          paintMode();
          paintIncidents();
          formDetails.open = true;
          refresh();
        }));
      });
    }

    description.addEventListener("input", event => {
      if (event.isComposing || composing) return;
      clearTimeout(timer);
      timer = setTimeout(() => { timer = null; recognize(); }, 180);
    });
    description.addEventListener("paste", () => {
      clearTimeout(timer);
      timer = setTimeout(() => { timer = null; recognize(); }, 180);
    });
    body.addEventListener("compositionstart", () => { composing = true; });
    body.addEventListener("compositionend", event => {
      composing = false;
      if (event.target === description) recognize();
      else {
        const field = Object.entries(fields).find(([, input]) => input === event.target);
        if (field) updateField(...field);
        else refresh();
      }
    });
    Object.entries(fields).forEach(([key, input]) => input.addEventListener("input", event => {
      if (event.isComposing || composing) return;
      updateField(key, input);
    }));
    function updateField(key, input) {
      dirty.add(key);
      if (key === "endOdometer" || key === "patrolVehicle") meterChoice = null;
      if (key === "endOdometer") rawMeterInput = clean(input.value);
      if (key === "startOdometer") rawStartInput = clean(input.value);
      refresh();
    }

    let recordId = sessionId;
    let savedRecords = [];
    let draftTimer;
    let pendingDraft = false;
    let draftSignature = "";
    let disposed = false;
    let rememberedPhone = standalone ? storage.loadMobileWorkspacePhone(context.scope) : "";

    function captureWorkspace() {
      return {
        id: recordId, date: shift.date, mode, description: description.value,
        fields: Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value])),
        dirty: [...dirty], jointPolice: joint.checked, rawStartInput, rawMeterInput,
        confirmedMembers, attachOdometer: attachOdometer.checked,
        incidents: incidents.filter(item => !item.fromDescription),
        incidentDraft: incidentEditor && editorTouched ? incidentEditor.capture() : pendingIncident
      };
    }

    function restoreWorkspace(saved) {
      recordId = saved && saved.id || App.Utils.generateId("mobile-report");
      mode = saved && saved.mode === "holiday" ? "holiday" : saved ? "daily" : context.mode;
      description.value = saved && saved.description || "";
      const values = saved && saved.fields || {};
      Object.entries(fields).forEach(([key, input]) => {
        input.value = typeof values[key] === "string" ? values[key]
          : key === "origin" ? context.origin : key === "phone" ? rememberedPhone : "";
      });
      dirty.clear();
      if (saved && Array.isArray(saved.dirty)) saved.dirty.forEach(key => dirty.add(key));
      joint.checked = Boolean(saved && saved.jointPolice);
      attachOdometer.checked = !saved || saved.attachOdometer !== false;
      confirmedMembers = saved && clean(saved.confirmedMembers) || "";
      rawStartInput = saved && saved.rawStartInput != null ? saved.rawStartInput : null;
      rawMeterInput = saved && saved.rawMeterInput != null ? saved.rawMeterInput : null;
      incidents = saved && Array.isArray(saved.incidents) ? saved.incidents.filter(item => item && typeof item === "object") : [];
      pendingIncident = saved && saved.incidentDraft || null;
      editorTouched = Boolean(pendingIncident);
      nested.open = editorTouched;
      incidentSection.open = Boolean(clean(description.value) || incidents.length || pendingIncident);
      if (incidentEditor) {
        incidentEditor.restore(pendingIncident);
        pendingIncident = null;
      }
      recognize();
    }

    function reportDraftError() {
      draftStatus.textContent = "草稿暂存失败，当前内容已保留，请重试";
    }

    function flushDraft() {
      if (composing) return false;
      if (!pendingDraft) return true;
      clearTimeout(draftTimer);
      const snapshot = captureWorkspace();
      const signature = JSON.stringify(snapshot);
      if (signature === draftSignature) {
        pendingDraft = false;
        return true;
      }
      if (!storage.saveMobileWorkspaceDraft(context.scope, snapshot)) {
        reportDraftError();
        return false;
      }
      draftSignature = signature;
      pendingDraft = false;
      draftStatus.textContent = "草稿已暂存";
      const phone = clean(fields.phone.value);
      if (dirty.has("phone") && phone !== rememberedPhone) {
        if (storage.saveMobileWorkspacePhone(context.scope, phone)) rememberedPhone = phone;
        else draftStatus.textContent = "草稿已暂存，联系电话记忆失败";
      }
      return true;
    }

    function scheduleDraft(event) {
      if (disposed || composing || event.isComposing || event.target.closest("summary")) return;
      if (editor.contains(event.target) && (!event.target.closest("button") || event.target.textContent !== "加入本条事故或处置")) {
        editorTouched = true;
      }
      pendingDraft = true;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(flushDraft, 800);
    }

    function renderSavedRecords() {
      savedSection.hidden = !savedRecords.length;
      savedTitle.textContent = "本机记录（" + savedRecords.length + "）";
      if (!savedSection.open) return;
      savedList.replaceChildren(...savedRecords.map(record => button(
        [record.date, record.report && record.report.patrolVehicle, record.report && record.report.departTime].filter(Boolean).join(" · "),
        () => {
          if (composing) return;
          restoreWorkspace(record);
          pendingDraft = true;
          flushDraft();
        }
      )));
    }

    function saveLocalRecord() {
      if (composing) return;
      if (timer) recognize();
      if (!hasReportContent()) {
        App.UI.showToast("请先填写机动班信息", "warning");
        return;
      }
      const record = Object.assign(captureWorkspace(), { report: currentReport(), updatedAt: Date.now() });
      if (!storage.saveMobileWorkspaceRecord(context.scope, record)) {
        App.UI.showToast("本机记录保存失败，请重试", "error");
        return;
      }
      pendingDraft = true;
      flushDraft();
      savedRecords = [record].concat(savedRecords.filter(item => item.id !== record.id));
      renderSavedRecords();
      App.UI.showToast("机动班记录已保存本机", "success");
    }

    function resetWorkspace() {
      if (composing) return;
      if (!storage.saveMobileWorkspaceDraft(context.scope, null)) {
        App.UI.showToast("草稿清空失败，当前内容已保留", "error");
        return;
      }
      clearTimeout(draftTimer);
      pendingDraft = false;
      restoreWorkspace(null);
      draftSignature = JSON.stringify(captureWorkspace());
      draftStatus.textContent = "";
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") flushDraft();
    }

    function dispose() {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(draftTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      global.removeEventListener("pagehide", flushDraft);
    }

    if (standalone) {
      const restored = storage.loadMobileWorkspaceDraft(context.scope);
      restoreWorkspace(restored);
      draftSignature = JSON.stringify(captureWorkspace());
      if (restored) draftStatus.textContent = "已恢复机动班草稿";
      savedRecords = storage.loadMobileWorkspaceRecords(context.scope);
      renderSavedRecords();
      ["input", "change", "click", "compositionend"].forEach(type => body.addEventListener(type, scheduleDraft));
      body.addEventListener("focusout", flushDraft);
      document.addEventListener("visibilitychange", onVisibilityChange);
      global.addEventListener("pagehide", flushDraft);
      return {
        body, dispose, inScope: () => sameScope(context.scope, scopeNow()),
        refreshTemplates: () => {
          context.config = App.CustomDB.getMobileSquadConfig();
          if (incidentEditor) incidentEditor.refreshLaneLibrary();
          refresh();
        }
      };
    }
    renderExisting();
    recognize();
  }

  App.Modules = App.Modules || {};
  App.Modules["mobile-squad"] = {
    parseMobileSquadText, parseQuickReportText, buildMobileSquadText, buildStationReport, odometerCheck, syncEntry, openModal, appendSettings, createWorkspace
  };
})(window);
