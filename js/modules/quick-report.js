/**
 * 突发事件 / 恶劣天气「一键快报」生成器。
 * 内置 7 类标准快报模板，支持初报 / 续报 / 终报切换，
 * 自动带入当前时间、当班车牌与附近枢纽/隧道/桥梁名称（联动 StakeLibrary），
 * 一键复制发群或同步转入「事件跟踪」。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const TEMPLATES = [
    {
      key: "accident",
      label: "事故占道",
      title: "交通事故处置快报",
      laneDefault: "占用超车道，主慢车道缓慢通行",
      actionDefault: "现场已做好安全围蔽与来车预警，协同交警、拯救处置中",
      queueDefault: "后方缓慢通行约 500 米",
      linkStat: "accident"
    },
    {
      key: "debris",
      label: "抛洒物",
      title: "路面抛洒物处置快报",
      laneDefault: "主车道散落异物",
      actionDefault: "路政已做好警戒并清理完毕，道路恢复正常通行",
      queueDefault: "无车辆滞留",
      linkStat: "obstacle"
    },
    {
      key: "flood",
      label: "积水/塌方",
      title: "暴雨积水/边坡险情快报",
      laneDefault: "占用应急车道及慢车道",
      actionDefault: "现场已摆放交通锥警示，通知养护班组携带排水/抢险物资赶赴处置",
      queueDefault: "后方车辆减速有序通行",
      linkStat: ""
    },
    {
      key: "fog",
      label: "团雾",
      title: "团雾低能见度预警快报",
      laneDefault: "双向局部能见度不足 100 米",
      actionDefault: "已开启警灯警报巡逻提示并报监控中心发布情报板预警",
      queueDefault: "暂无事故与滞留",
      linkStat: ""
    },
    {
      key: "fire",
      label: "车辆自燃",
      title: "车辆起火/自燃处置快报",
      laneDefault: "停靠应急车道，临时管控慢车道",
      actionDefault: "已疏散车上人员至护栏外安全区域，联动消防、交警、拯救赴现场扑救",
      queueDefault: "后方间断缓行",
      linkStat: ""
    },
    {
      key: "closure",
      label: "临时封闭",
      title: "临时交通管制快报",
      laneDefault: "主线临时封闭分流",
      actionDefault: "配合交警在前方收费站/互通实施分流管制，做好现场值守提示",
      queueDefault: "请过往司乘提前绕行",
      linkStat: ""
    },
    {
      key: "construction_err",
      label: "施工异常",
      title: "涉路施工异常快报",
      laneDefault: "占道作业区围蔽异常",
      actionDefault: "路政现场已叫停整改，督促施工单位按规范加密锥桶及配齐安全员",
      queueDefault: "对主线通行影响较小",
      linkStat: ""
    }
  ];

  const STAGES = ["初报", "续报", "终报"];

  /**
   * 获取中队默认方向列表（广州方向 / 广西方向 / 双向）。
   * @returns {string[]}
   */
  function getDirOptions() {
    const dm = App.Utils && App.Utils.getDirectionMapping ? App.Utils.getDirectionMapping() : null;
    if (dm && dm.ascLabel && dm.descLabel) {
      return [dm.ascLabel, dm.descLabel, "双向"];
    }
    return ["广州方向", "广西方向", "双向"];
  }

  /**
   * 读取当前当班车牌与班次上下文。
   * @returns {{plate: string, crewName: string, shiftDate: string, shiftKey: string}}
   */
  function getShiftInfo() {
    const sm = App.Modules && App.Modules["shift-stats"];
    const ctx = sm && typeof sm.getCurrentShiftContext === "function" ? sm.getCurrentShiftContext() : null;
    let plate = "";
    let draftCrew = "";
    try {
      const raw = global.localStorage.getItem("luzheng_shift_draft");
      if (raw) {
        const d = JSON.parse(raw);
        if (d && d.crewName) {
          draftCrew = String(d.crewName).trim();
        }
        if (d && Array.isArray(d.vehicles) && d.vehicles.length > 0) {
          const patrol = d.vehicles.find(function (v) { return v && v.role === "patrol"; }) || d.vehicles[0];
          plate = (patrol && (patrol.plate || patrol.name)) || "";
        }
      }
    } catch (_) {
      // 忽略异常
    }
    let lastCrew = "";
    try {
      lastCrew = String(global.localStorage.getItem("luzheng_last_crew_name_v1") || "").trim();
    } catch (_) {}
    return {
      plate: plate,
      crewName: (ctx && ctx.crewName) || draftCrew || lastCrew || "",
      shiftDate: (ctx && ctx.date) || App.Utils.formatDateOnly(new Date()),
      shiftKey: (ctx && ctx.shiftKey) || "morning"
    };
  }

  /**
   * 根据输入桩号从全线桩号库联想最近的枢纽/隧道/大桥名称（≤1km 内）。
   * @param {string} stakeText - 桩号文本
   * @returns {string}
   */
  function findNearestLandmark(stakeText) {
    const lib = App.Data && App.Data.StakeLibrary;
    const parseKm = App.Utils && App.Utils.parseExactStake;
    if (!lib || !parseKm) return "";
    const km = parseKm(stakeText);
    if (km === null) return "";
    const all = lib.getSquadStakes("all", { coreOnly: false });
    let best = null;
    let minDiff = 1.0;
    all.forEach(function (item) {
      const ik = parseKm(item.stake);
      if (ik === null) return;
      const diff = Math.abs(ik - km);
      if (diff <= minDiff) {
        minDiff = diff;
        best = item;
      }
    });
    if (!best) return "";
    const m = Math.round(minDiff * 1000);
    return m <= 30 ? best.name : "近" + best.name + "约" + m + "m";
  }

  /**
   * 生成规范的群快报纯文本。
   * @param {object} p - 参数对象
   * @returns {string}
   */
  function buildReportText(p) {
    const lines = ["【" + p.stage + " · " + p.tpl.title + "】"];
    lines.push("时间：" + p.timeText);
    const loc = [p.direction, p.stake, p.landmark ? "（" + p.landmark + "）" : ""].filter(Boolean).join(" ");
    lines.push("地点：" + (loc || "待补桩号"));
    if (p.lane) lines.push("影响：" + p.lane);
    if (p.queue) lines.push("车流：" + p.queue);
    if (p.action) lines.push("处置：" + p.action);
    if (p.eta) lines.push("预计恢复：" + p.eta);
    if (p.plate) lines.push("巡查车：" + p.plate + (p.crewName ? "（" + p.crewName + "）" : ""));
    return lines.join("\n");
  }

  // 广东粤运交通拯救有限公司各中队常用拯救车牌与班组人员（选择时优先显示本中队，支持展开其他中队支援）
  const RESCUE_VEHICLES_BY_SQUAD = {
    "一中队": {
      plates: ["粤R41105", "粤R54411", "粤R27127", "粤R10029", "粤R55684", "粤R41109"],
      crew: "陈东森、梁志江、伍志远、莫乃安、钟健力、许建通、莫乃立、莫乃新、陈志军、朱健平、唐庆灵"
    },
    "二中队": {
      plates: ["粤R53656", "粤R21187", "粤R72707", "粤R63731", "粤R80208", "粤RN2040", "粤R00161", "粤R67731"],
      crew: "钟健力、张国栋、冯秀华、邝国龙、王金明、黄国洪、许立杰、肖中秀、梁志江、朱志平、马锦秋、马炽锋、陈东森、朱健平"
    },
    "三中队": {
      plates: ["粤R21187", "粤R96255", "粤R99801", "粤RN1333", "粤R63731"],
      crew: "蓝文锋、肖中秀、李建强、蔡北桂、许立杰、焦秋明、项远豪"
    }
  };

  function getOrderedRescueVehicles(squadName) {
    const raw = String(squadName || "").trim();
    const sqCfg = App.Storage && typeof App.Storage.loadSquadSettings === "function" ? App.Storage.loadSquadSettings() : {};
    const customMap = sqCfg && sqCfg.rescueVehiclesBySquad && typeof sqCfg.rescueVehiclesBySquad === "object"
      ? sqCfg.rescueVehiclesBySquad
      : {};
    const mergedMap = {};
    Object.keys(RESCUE_VEHICLES_BY_SQUAD).forEach(function (k) {
      const def = RESCUE_VEHICLES_BY_SQUAD[k];
      const ov = customMap[k];
      mergedMap[k] = {
        plates: ov && Array.isArray(ov.plates) && ov.plates.length > 0 ? ov.plates.slice() : def.plates.slice(),
        crew: ov && typeof ov.crew === "string" && ov.crew.trim() ? ov.crew.trim() : def.crew
      };
    });
    const matchedKey = Object.keys(mergedMap).find(function (k) {
      return raw.indexOf(k) !== -1;
    }) || "三中队";
    const localPlates = mergedMap[matchedKey].plates.slice();
    const localSet = new Set(localPlates);
    const supportPlates = [];
    const seenSup = new Set();
    Object.keys(mergedMap).forEach(function (k) {
      if (k === matchedKey) return;
      mergedMap[k].plates.forEach(function (p) {
        if (!localSet.has(p) && !seenSup.has(p)) {
          seenSup.add(p);
          supportPlates.push({ plate: p, squad: k });
        }
      });
    });
    return {
      squadKey: matchedKey,
      localPlates: localPlates,
      localCrew: mergedMap[matchedKey].crew,
      supportPlates: supportPlates
    };
  }

  const FORMAL_QUICK_NODES = [
    { label: "高速交警到达", text: "高速交警到达现场处理。" },
    { label: "粤运拯救到达", text: "粤运拯救（）到达现场处理。" },
    { label: "120到达", text: "120救护车到达现场处理。" },
    { label: "消防到达", text: "消防到达现场处理。" },
    { label: "被困人员救出", text: "被困人员已被消防救出。" },
    { label: "明火扑灭", text: "消防已将现场明火扑灭。" },
    { label: "伤者送医", text: "120救护车将伤者送往医院救治。" },
    { label: "养护到达", text: "养护到达现场处理。" },
    { label: "养护清理货物", text: "养护开始清理现场货物。" },
    { label: "值班中队长到达", text: "路政三中队值班中队长到达现场。" },
    { label: "值班大队长到达", text: "广贺高速路政大队值班领导到达现场。" },
    { label: "公司领导到达", text: "公司值班领导到达现场。" },
    { label: "交警勘验完毕", text: "高速交警勘验现场完毕。" },
    { label: "确认伤亡", text: "经高速交警、120确认，现场造成" },
    { label: "殡葬车到达", text: "殡葬车到达现场。" },
    { label: "吊正事故车", text: "粤运拯救已将事故车辆吊正。" },
    { label: "拖离现场", text: "粤运拯救将涉事车辆拖离现场。" },
    { label: "解封恢复", text: "事故处理完毕，车道解封，交通恢复正常。" }
  ];

  function toChineseTime(hhmm) {
    const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return hhmm || "";
    return String(m[1]).padStart(2, "0") + "时" + m[2] + "分";
  }

  function toChineseDate(dateStr) {
    const m = String(dateStr || "").match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (!m) return dateStr || "";
    return m[1] + "年" + parseInt(m[2], 10) + "月" + parseInt(m[3], 10) + "日";
  }

  function nowHHMM() {
    const d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  const REPORT_STATIONS_FALLBACK = [
    { name: "怀集南站", km: 2590.709 },
    { name: "古水站", km: 2618.238 },
    { name: "广宁站", km: 2636.441 },
    { name: "宾亨站", km: 2644.873 },
    { name: "黄田站", km: 2659.073 },
    { name: "四会西站", km: 2671.133 },
    { name: "大旺站", km: 2693.786 },
    { name: "唐家站", km: 2705.942 }
  ];

  function getReportStations() {
    const lib = App.Data && App.Data.StakeLibrary;
    if (!lib || typeof lib.getSquadStakes !== "function") return REPORT_STATIONS_FALLBACK;
    const parseKm = App.Utils && typeof App.Utils.parseExactStake === "function"
      ? App.Utils.parseExactStake
      : function (s) {
          const m = String(s || "").match(/K?(\d{3,4})\+(\d{1,3})/i);
          return m ? Number(m[1]) + Number(m[2]) / 1000 : null;
        };
    const raw = lib.getSquadStakes("all") || [];
    const stations = [];
    raw.forEach(function (item) {
      if (!item || !item.stake) return;
      const isToll = item.category === "收费站";
      const isStart = item.name === "怀集南互通";
      if (!isToll && !isStart) return;
      if (item.name === "云东海站") return; // 与唐家收费站仅隔58米，区间站段统一用唐家站
      const km = parseKm(item.stake);
      if (km === null) return;
      const shortName = String(item.name || "")
        .replace(/收费站$/, "站")
        .replace(/互通立交$/, "站")
        .replace(/互通$/, "站");
      if (!stations.some(function (x) { return Math.abs(x.km - km) < 0.2 || x.name === shortName; })) {
        stations.push({ name: shortName, km: km });
      }
    });
    stations.sort(function (a, b) { return a.km - b.km; });
    return stations.length >= 2 ? stations : REPORT_STATIONS_FALLBACK;
  }

  /**
   * 根据桩号与行驶方向自动推断「区间站段」和「属地」（二广高速 G55 怀集至三水段）。
   * 区间站段按行驶方向排序（广西方向大→小，广州方向小→大）；属地按市/县分界桩号（含 K2699+100 肇庆/佛山市界）。
   * @param {string} stakeText - 桩号或地点文本（如 "K2675+300" 或 "唐家收费站外广场"）
   * @param {string} [direction] - 行驶方向（如 "广州方向" / "广西方向"）
   * @returns {{section: string, area: string, km: number|null}}
   */
  function inferSectionAndAreaByStake(stakeText, direction) {
    const raw = String(stakeText || "").trim();
    if (!raw) return { section: "", area: "", km: null };
    const m = raw.match(/K?(\d{3,4})\s*\+\s*(\d{1,3})/i);
    let km = m ? Number(m[1]) + Number(m[2].padEnd(3, "0").slice(0, 3)) / 1000 : null;
    if (km === null) {
      const stList = getReportStations();
      const hitStation = stList.find(function (s) {
        const base = s.name.replace(/站$/, "");
        return base && raw.indexOf(base) !== -1;
      });
      if (hitStation) km = hitStation.km;
      else if (raw.indexOf("云东海") !== -1) km = 2706.0;
    }
    if (km === null || !Number.isFinite(km)) return { section: "", area: "", km: null };

    // 属地判定（与 stake-library.js 辖区及市界 K2699+100 对齐）
    let area = "";
    if (km >= 2585 && km < 2619.008) area = "属肇庆市怀集县";
    else if (km >= 2619.008 && km < 2658.639) area = "属肇庆市广宁县";
    else if (km >= 2658.639 && km < 2693.786) area = "属肇庆四会市";
    else if (km >= 2693.786 && km < 2699.1) area = "属肇庆高新区";
    else if (km >= 2699.1 && km <= 2715) area = "属佛山市三水区";

    // 区间站段判定
    const stations = getReportStations();
    let section = "";
    if (km >= stations[0].km - 1 && km <= stations[stations.length - 1].km + 1) {
      let prev = null;
      let next = null;
      for (let i = 0; i < stations.length; i++) {
        if (stations[i].km <= km) prev = stations[i];
        if (stations[i].km >= km && !next) next = stations[i];
      }
      const isDesc = /广西|怀集|下行|北行/.test(String(direction || ""));
      if (prev && next) {
        if (prev.name === next.name || Math.abs(km - prev.km) < 0.25) {
          section = prev.name + "附近";
        } else if (Math.abs(km - next.km) < 0.25) {
          section = next.name + "附近";
        } else {
          section = isDesc
            ? next.name + "至" + prev.name
            : prev.name + "至" + next.name;
        }
      } else if (prev) {
        section = prev.name + "附近";
      } else if (next) {
        section = next.name + "附近";
      }
    }
    return { section: section, area: area, km: km };
  }

  /**
   * 按《广贺高速一般事故信息快报》PDF 标准格式生成正式快报文本。
   * @param {object} p
   * @returns {string}
   */
  function buildFormalAccidentReport(p) {
    const lines = [];
    lines.push(p.title || "广贺高速一般事故信息快报");
    lines.push("");

    const dateText = toChineseDate(p.date);
    const recvTime = toChineseTime(p.recvTime);
    const unitSquad = [p.unit || "广贺高速公路路产管理部", p.squad || "三中队"].join("");
    const patrolPart = p.patrolPeople ? "巡查班组" + p.patrolPeople : "巡查班组";
    const areaPart = p.area ? "（" + p.area + "）" : "";
    const loc = [p.highway || "二广高速公路", p.direction || "", p.stake || ""].join("");
    lines.push(
      "    " +
        dateText +
        recvTime +
        "，天气" +
        (p.weather || "阴") +
        "，" +
        unitSquad +
        patrolPart +
        "接监控中心电话通知：" +
        loc +
        areaPart +
        (p.summary || "发生突发事件") +
        "。"
    );

    if (p.arriveTime || p.sceneInfo || p.closedLane) {
      const arrTeam = p.arrivePeople ? unitSquad + p.arrivePeople : unitSquad;
      const laneText = p.closedLane ? "，现场封闭" + p.closedLane : "";
      const cleanedScene = String(p.sceneInfo || "")
        .trim()
        .replace(/^经(?:现场)?了解[，,：:\s]*/, "")
        .replace(/。+$/, "");
      const infoText = cleanedScene ? "经现场了解：" + cleanedScene + "。" : "";
      lines.push(
        "    " +
          toChineseTime(p.arriveTime || p.recvTime) +
          arrTeam +
          "到达" +
          (p.direction || "") +
          (p.stake || "") +
          "现场后立即按要求做好安全围蔽措施" +
          laneText +
          "。" +
          infoText
      );
    }

    (Array.isArray(p.timeline) ? p.timeline : []).forEach(function (item) {
      if (!item || !String(item.text || "").trim()) return;
      const cleanText = String(item.text).trim();
      const hasLeadingTime = /^\d{1,2}时\d{1,2}分/.test(cleanText);
      const t = !hasLeadingTime && item.time ? toChineseTime(item.time) : "";
      lines.push("    " + t + cleanText);
    });

    if (p.timelineFreeText && String(p.timelineFreeText).trim()) {
      String(p.timelineFreeText)
        .split(/\r?\n/)
        .map(function (s) { return s.trim(); })
        .filter(Boolean)
        .forEach(function (line) {
          lines.push("    " + line);
        });
    }

    if (p.investigation && String(p.investigation).trim()) {
      lines.push("    经现场调查：");
      const invLines = String(p.investigation)
        .split(/\r?\n/)
        .map(function (s) { return s.trim(); })
        .filter(Boolean);
      invLines.forEach(function (s, idx) {
        const clean = s.replace(/^\d+[、.．]\s*/, "");
        lines.push("    " + (idx + 1) + "、" + clean);
      });
    }

    return lines.join("\n");
  }

  /**
   * 从大群初报文本智能识别方向、桩号、车道、路产损坏、涉事车辆与伤亡信息。
   * @param {string} rawText
   * @returns {object}
   */
  function parseBriefReportToFormal(rawText) {
    const text = String(rawText || "").replace(/[\u2005\u00A0]+/g, " ").trim();
    if (!text) return {};
    const out = { sceneInfo: "", vehicles: [], timelineAdd: [] };

    // 提取日期与时间（如 2026年12月17日08时25分 或 07时44分）
    const dtMatch = text.match(/(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2})时(\d{1,2})分/);
    if (dtMatch) {
      out.date = dtMatch[1] + "-" + String(dtMatch[2]).padStart(2, "0") + "-" + String(dtMatch[3]).padStart(2, "0");
      out.recvTime = String(dtMatch[4]).padStart(2, "0") + ":" + String(dtMatch[5]).padStart(2, "0");
    } else {
      const tMatch = text.match(/(\d{1,2})时(\d{1,2})分/);
      if (tMatch) {
        out.recvTime = String(tMatch[1]).padStart(2, "0") + ":" + String(tMatch[2]).padStart(2, "0");
      }
    }

    const dirMatch = text.match(/(广州方向|广西方向|双向|上行|下行|南行|北行|怀集方向)/);
    if (dirMatch) {
      out.direction = App.Utils && typeof App.Utils.normalizeDirection === "function"
        ? App.Utils.normalizeDirection(dirMatch[1])
        : dirMatch[1];
    }

    const stakeMatch = text.match(/(?:^|[^\d])([kK]?\d{3,4}\+\d{1,3})(?:[^\d]|$)/);
    if (stakeMatch) {
      out.stake = /^k/i.test(stakeMatch[1]) ? stakeMatch[1].toUpperCase() : "K" + stakeMatch[1];
    }

    if (/侧翻/.test(text)) {
      out.summary = "发生车辆侧翻交通事故";
    } else if (/起火|自燃/.test(text)) {
      out.summary = "发生车辆起火事故";
    } else if (/交通事故|碰撞|追尾/.test(text)) {
      out.summary = "发生交通事故";
    } else if (/昏厥|晕倒/.test(text)) {
      out.summary = "有司乘人员昏厥";
    }

    const laneRangeMatch = text.match(/((?:第[一二三四]车道|应急车道|紧急停车带|慢车道|超车道)(?:\s*[与和及、]\s*(?:第[一二三四]车道|应急车道|紧急停车带|慢车道|超车道))+(?:之间)?)/);
    const laneSingleMatch = text.match(/(第[一二三四]车道|应急车道|紧急停车带|收费站入口\d+车道)/);
    if (laneRangeMatch) {
      out.closedLane = laneRangeMatch[1].replace(/\s+/g, "");
    } else if (laneSingleMatch) {
      out.closedLane = laneSingleMatch[1];
    }

    // 优先提取「损坏路产如下：...」明细，其次提取通用路产受损表述
    const dmgListMatch = text.match(/(损坏路产如下[：:][^。；]+)/);
    const dmgMatch = text.match(/(有路产受损[^，。；]*|现场无路产(?:损坏|受损|损伤)|无路产(?:损坏|受损|损伤)|导致路产(?:损坏|受损|损伤))/);
    if (dmgListMatch) {
      out.damageNote = dmgListMatch[1].trim();
    } else if (dmgMatch) {
      out.damageNote = dmgMatch[1].trim();
    }

    let casualty = "无人员伤亡";
    const casMatch = text.match(/(无人员伤亡|未发现[^，。；]*司机|[^，。；]*(?:死亡|受伤|送医院|已送医)[^，。；]*)/);
    if (casMatch) {
      casualty = casMatch[1].trim();
    }

    // 清洗 sceneInfo，避免与第一段日期/桩号/到场语句及「损坏路产如下」重复
    let scene = text;
    const afterKnow = scene.match(/经(?:现场)?了解[，,：:\s]*([\s\S]+)$/);
    if (afterKnow) {
      scene = afterKnow[1].trim();
    } else {
      // 去掉「当事人XX于YYYY年MM月DD日HH时mm分驾驶...行至二广高速公路...KXXXX+XXX，」冗余前缀
      const partyMatch = scene.match(/^当事人[^，。；]*?驾驶([^，。；]+?)行至[^，。；]*?[kK]?\d{3,4}\+\d{1,3}[，,\s]*([\s\S]+)$/);
      if (partyMatch) {
        scene = partyMatch[1].trim() + partyMatch[2].trim();
      }
    }
    if (dmgListMatch) {
      scene = scene
        .replace(/[，,]?\s*经与当事人现场勘查[，,]?\s*损坏路产如下[：:][^。；]*[。；]?/, "")
        .replace(/[，,]?\s*损坏路产如下[：:][^。；]*[。；]?/, "")
        .trim();
    }
    out.sceneInfo = scene.replace(/[，,]+$/, "").trim();

    // 提取所有车牌 + 可选挂车 + 紧跟车型 + 括号内货物/总重
    const plateRe = /([京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{4,6}(?:挂|学|警)?)(?:\s*[（(]\s*([京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{4,6}挂)\s*[)）])?(小型普通客车|中型厢式货车|中型箱式货车|轻型厢式货车|轻型箱式货车|重型仓栅式货车|重型仓栏式货车|重型半挂牵引车|重型厢式货车|普通二轮摩托车|小型轿车|大型客车|轻型货车|重型货车|半挂车|小轿车|小货车|小客车|货车|客车)?(?:\s*[（(]([^)）]+)[)）])?/g;
    const seenPlates = new Set();
    let pm;
    while ((pm = plateRe.exec(text)) !== null) {
      const mainPlate = pm[1];
      const trailerPlate = pm[2] || "";
      if (seenPlates.has(mainPlate)) continue;
      seenPlates.add(mainPlate);
      if (trailerPlate) seenPlates.add(trailerPlate);
      const displayPlate = trailerPlate ? mainPlate + "（" + trailerPlate + "）" : mainPlate;
      const meta = pm[4] || "";
      const cargoM = meta.match(/货物[：:]\s*([^，,；;]+)/);
      const weightM = meta.match(/总重约?[：:]\s*([^，,；;]+)/);
      out.vehicles.push({
        plate: displayPlate,
        type: pm[3] || "",
        entry: "",
        weight: weightM ? weightM[1].trim() : "",
        cargo: cargoM ? cargoM[1].trim() : "",
        people: "",
        casualty: casualty
      });
    }

    if (/粤运拯救已在现场/.test(text)) {
      out.timelineAdd.push("粤运拯救已在现场处理。");
    } else if (/通知粤运拯救/.test(text)) {
      out.timelineAdd.push("已通知粤运拯救到场处理。");
    }
    if (/已送医院|已送医/.test(text)) {
      out.timelineAdd.push("身体不适乘客已送医院检查。");
    }

    return out;
  }

  function renderFormalEditor(host, shift, pre, onTextChange) {
    host.textContent = "";
    const draft = pre && pre.draft && pre.draft.mode !== "brief" ? pre.draft : null;
    const sqCfg = App.Storage && App.Storage.loadSquadSettings ? App.Storage.loadSquadSettings() : {};
    const cMod = App.Modules && App.Modules.contacts;
    let defaultPatrolPeople = "";
    if (cMod && typeof cMod.loadTeamGroups === "function" && shift.crewName) {
      const grp = (cMod.loadTeamGroups() || []).find(function (g) { return g && g.name === shift.crewName; });
      if (grp && Array.isArray(grp.members)) {
        defaultPatrolPeople = grp.members.join("、");
      }
    }

    const titleIn = document.createElement("input");
    titleIn.type = "text";
    titleIn.className = "form-control";
    titleIn.value = (draft && draft.title) || "广贺高速一般事故信息快报";

    const dateIn = document.createElement("input");
    dateIn.type = "date";
    dateIn.className = "form-control";
    dateIn.value = (draft && draft.date) || shift.shiftDate || App.Utils.formatDateOnly(new Date());

    const recvTimeIn = document.createElement("input");
    recvTimeIn.type = "time";
    recvTimeIn.className = "form-control";
    recvTimeIn.value = (draft && draft.recvTime) || nowHHMM();

    const weatherIn = document.createElement("input");
    weatherIn.type = "text";
    weatherIn.className = "form-control";
    weatherIn.placeholder = "阴 / 晴 / 小雨 / 大雾";
    weatherIn.value = (draft && draft.weather) || "阴";

    const unitIn = document.createElement("input");
    unitIn.type = "text";
    unitIn.className = "form-control";
    unitIn.value = (draft && draft.unit) || (sqCfg && sqCfg.defaultReportUnit) || "广贺高速公路路产管理部";

    const squadIn = document.createElement("input");
    squadIn.type = "text";
    squadIn.className = "form-control";
    squadIn.value = (draft && draft.squad) || sqCfg.squadName || "三中队";

    const patrolPeopleIn = document.createElement("input");
    patrolPeopleIn.type = "text";
    patrolPeopleIn.className = "form-control";
    patrolPeopleIn.placeholder = "如：姚添福、张博文";
    patrolPeopleIn.value = (draft && draft.patrolPeople) || defaultPatrolPeople;

    const highwayIn = document.createElement("input");
    highwayIn.type = "text";
    highwayIn.className = "form-control";
    highwayIn.value = (draft && draft.highway) || (sqCfg.highwayName || "二广高速公路").replace(/\(.*?\)|（.*?）/g, "").trim() || "二广高速公路";

    const dirSelect = document.createElement("select");
    dirSelect.className = "form-control";
    getDirOptions().forEach(function (d) {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      dirSelect.appendChild(opt);
    });
    if (draft && draft.direction) dirSelect.value = draft.direction;
    else if (pre.direction) dirSelect.value = pre.direction;

    const stakeIn = document.createElement("input");
    stakeIn.type = "text";
    stakeIn.className = "form-control";
    stakeIn.placeholder = "如：K2675+300 或 唐家收费站外广场";
    stakeIn.value = (draft && draft.stake) || pre.stake || "";

    const areaIn = document.createElement("input");
    areaIn.type = "text";
    areaIn.className = "form-control";
    areaIn.placeholder = "如：属肇庆四会市 / 属佛山市三水区";
    if (draft && draft.area) areaIn.value = draft.area;

    const summaryIn = document.createElement("input");
    summaryIn.type = "text";
    summaryIn.className = "form-control";
    summaryIn.placeholder = "如：有摩托车起火 / 有司乘人员昏厥";
    if (draft && draft.summary) summaryIn.value = draft.summary;

    const arriveTimeIn = document.createElement("input");
    arriveTimeIn.type = "time";
    arriveTimeIn.className = "form-control";
    arriveTimeIn.value = nowHHMM();

    const arrivePeopleIn = document.createElement("input");
    arrivePeopleIn.type = "text";
    arrivePeopleIn.className = "form-control";
    arrivePeopleIn.placeholder = "如：机动班组黎炳劲、莫真科";

    const closedLaneIn = document.createElement("input");
    closedLaneIn.type = "text";
    closedLaneIn.className = "form-control";
    closedLaneIn.placeholder = "如：第一车道 / 第二、第三车道及应急车道";

    const sectionIn = document.createElement("input");
    sectionIn.type = "text";
    sectionIn.className = "form-control";
    sectionIn.placeholder = "如：四会西站至黄田站（选填）";

    const damageNoteIn = document.createElement("input");
    damageNoteIn.type = "text";
    damageNoteIn.className = "form-control";
    damageNoteIn.placeholder = "如：无路产损坏 / 损坏护栏板2片";

    const sceneInfoIn = document.createElement("textarea");
    sceneInfoIn.className = "form-control";
    sceneInfoIn.rows = 2;
    sceneInfoIn.placeholder = "如：粤HK0M66普通二轮摩托车在第一车道侧翻起火（具体事故原因待消防、交警核查）";

    const invIn = document.createElement("textarea");
    invIn.className = "form-control";
    invIn.rows = 2;
    invIn.placeholder = "可手动补充，或用上方「+ 添加涉事车辆」自动生成标准调查条目";

    const invVehicles = [];
    const invVehBox = document.createElement("div");
    invVehBox.className = "section-stack";

    function buildInvVehicleLine(v) {
      const parts = [v.plate || "涉事车辆"];
      if (v.type) parts.push("车型为" + v.type);
      if (v.entry) parts.push("入口信息：" + v.entry + "驶入高速");
      if (v.weight) parts.push("车货总重" + v.weight);
      if (v.cargo) parts.push("运载货物为" + v.cargo);
      if (v.people) parts.push("车上共" + v.people + "人");
      parts.push(v.casualty || "无人员伤亡");
      return parts.join("，") + "。";
    }

    function renderInvVehicles() {
      invVehBox.textContent = "";
      invVehicles.forEach(function (v, idx) {
        const card = document.createElement("div");
        card.style.padding = "8px";
        card.style.borderRadius = "8px";
        card.style.border = "1px solid var(--border)";
        card.style.background = "var(--bg-subtle)";
        card.style.display = "flex";
        card.style.flexDirection = "column";
        card.style.gap = "6px";

        const head = document.createElement("div");
        head.style.display = "flex";
        head.style.justifyContent = "space-between";
        head.style.alignItems = "center";
        const lbl = document.createElement("strong");
        lbl.style.fontSize = "12px";
        lbl.textContent = "涉事车辆 " + (idx + 1);
        const delB = document.createElement("button");
        delB.type = "button";
        delB.className = "btn btn-sm btn-danger-outline";
        delB.textContent = "删";
        delB.addEventListener("click", function () {
          invVehicles.splice(idx, 1);
          renderInvVehicles();
          refresh();
        });
        head.appendChild(lbl);
        head.appendChild(delB);
        card.appendChild(head);

        const g1 = document.createElement("div"); g1.className = "form-row-2";
        const plateI = document.createElement("input"); plateI.className = "form-control"; plateI.placeholder = "车牌（如 粤F98325/挂）"; plateI.value = v.plate;
        const typeI = document.createElement("input"); typeI.className = "form-control"; typeI.placeholder = "车型（如 六型半挂车）"; typeI.value = v.type;
        g1.appendChild(plateI); g1.appendChild(typeI); card.appendChild(g1);

        const g2 = document.createElement("div"); g2.className = "form-row-2";
        const entryI = document.createElement("input"); entryI.className = "form-control"; entryI.placeholder = "入口时间站名（如 5月11日04时前海站）"; entryI.value = v.entry;
        const weightI = document.createElement("input"); weightI.className = "form-control"; weightI.placeholder = "总重（如 42.48吨）"; weightI.value = v.weight;
        g2.appendChild(entryI); g2.appendChild(weightI); card.appendChild(g2);

        const g3 = document.createElement("div"); g3.className = "form-row-2";
        const cargoI = document.createElement("input"); cargoI.className = "form-control"; cargoI.placeholder = "货物（如 香蕉 / 空车）"; cargoI.value = v.cargo;
        const peopleI = document.createElement("input"); peopleI.className = "form-control"; peopleI.placeholder = "人数（如 1）"; peopleI.value = v.people;
        g3.appendChild(cargoI); g3.appendChild(peopleI); card.appendChild(g3);

        const casI = document.createElement("input"); casI.className = "form-control"; casI.placeholder = "伤亡（默认：无人员伤亡）"; casI.value = v.casualty;
        card.appendChild(casI);

        [[plateI, "plate"], [typeI, "type"], [entryI, "entry"], [weightI, "weight"], [cargoI, "cargo"], [peopleI, "people"], [casI, "casualty"]].forEach(function (pair) {
          pair[0].addEventListener("input", function () {
            v[pair[1]] = pair[0].value.trim();
            refresh();
          });
        });
        invVehBox.appendChild(card);
      });
    }

    const addInvVehBtn = document.createElement("button");
    addInvVehBtn.type = "button";
    addInvVehBtn.className = "btn btn-sm btn-secondary";
    addInvVehBtn.textContent = "+ 添加涉事车辆调查";
    addInvVehBtn.addEventListener("click", function () {
      invVehicles.push({ plate: "", type: "", entry: "", weight: "", cargo: "", people: "1", casualty: "无人员伤亡" });
      renderInvVehicles();
      refresh();
    });

    const timeline = [];

    const tlListBox = document.createElement("div");
    tlListBox.className = "section-stack";

    const tlFreeIn = document.createElement("textarea");
    tlFreeIn.className = "form-control";
    tlFreeIn.rows = 3;
    tlFreeIn.placeholder = "自定义处置动态（每行一条，支持直接输入或粘贴多行，如：08时16分肇庆高速交警一中队到达现场。）";

    const addTlBtn = document.createElement("button");
    addTlBtn.type = "button";
    addTlBtn.className = "btn btn-sm btn-secondary";
    addTlBtn.textContent = "+ 添加自定义节点";
    addTlBtn.addEventListener("click", function () {
      timeline.push({ id: "tl_" + Date.now() + "_" + Math.floor(Math.random() * 1000), time: nowHHMM(), text: "" });
      renderTimeline();
      refresh();
    });

    const previewBox = document.createElement("pre");
    previewBox.className = "card";
    previewBox.style.whiteSpace = "pre-wrap";
    previewBox.style.wordBreak = "break-word";
    previewBox.style.fontSize = "13px";
    previewBox.style.lineHeight = "1.65";
    previewBox.style.padding = "10px 12px";
    previewBox.style.margin = "0";
    previewBox.style.background = "var(--bg-subtle)";

    let sectionManual = Boolean(draft && draft.section);
    let areaManual = Boolean(draft && draft.area);
    sectionIn.addEventListener("input", function () {
      sectionManual = Boolean(sectionIn.value.trim());
    });
    areaIn.addEventListener("input", function () {
      areaManual = Boolean(areaIn.value.trim());
    });

    function autoFillSectionAndArea(force) {
      const inferred = inferSectionAndAreaByStake(stakeIn.value, dirSelect.value);
      if (inferred.section && (force || !sectionManual || !sectionIn.value.trim())) {
        sectionIn.value = inferred.section;
        sectionManual = false;
      }
      if (inferred.area && (force || !areaManual || !areaIn.value.trim())) {
        areaIn.value = inferred.area;
        areaManual = false;
      }
      return inferred;
    }

    stakeIn.addEventListener("input", function () { autoFillSectionAndArea(false); });
    stakeIn.addEventListener("change", function () { autoFillSectionAndArea(false); });
    dirSelect.addEventListener("change", function () { autoFillSectionAndArea(false); });

    function refresh() {
      const mergedArea = [sectionIn.value.trim(), areaIn.value.trim()].filter(Boolean).join("，");
      const sceneTrim = sceneInfoIn.value.trim();
      const dmgTrim = damageNoteIn.value.trim();
      const mergedScene = sceneTrim && dmgTrim && sceneTrim.indexOf(dmgTrim) !== -1
        ? sceneTrim
        : [sceneTrim, dmgTrim].filter(Boolean).join("，");
      const vehInvLines = invVehicles.filter(function (v) { return v.plate || v.type || v.cargo; }).map(buildInvVehicleLine);
      const manualInv = invIn.value.trim();
      const mergedInv = vehInvLines.concat(manualInv ? [manualInv] : []).join("\n");
      const txt = buildFormalAccidentReport({
        title: titleIn.value.trim(),
        date: dateIn.value,
        recvTime: recvTimeIn.value,
        weather: weatherIn.value.trim(),
        unit: unitIn.value.trim(),
        squad: squadIn.value.trim(),
        patrolPeople: patrolPeopleIn.value.trim(),
        highway: highwayIn.value.trim(),
        direction: dirSelect.value,
        stake: stakeIn.value.trim(),
        area: mergedArea,
        summary: summaryIn.value.trim(),
        arriveTime: arriveTimeIn.value,
        arrivePeople: arrivePeopleIn.value.trim(),
        closedLane: closedLaneIn.value.trim(),
        sceneInfo: mergedScene,
        timeline: timeline,
        timelineFreeText: tlFreeIn.value.trim(),
        investigation: mergedInv
      });
      previewBox.textContent = txt;
      if (typeof onTextChange === "function") onTextChange(txt);
    }

    function renderTimeline() {
      tlListBox.textContent = "";
      timeline.forEach(function (item) {
        const row = document.createElement("div");
        row.style.display = "flex";
        row.style.gap = "6px";
        row.style.alignItems = "center";

        const tIn = document.createElement("input");
        tIn.type = "time";
        tIn.className = "form-control";
        tIn.style.width = "108px";
        tIn.style.flexShrink = "0";
        tIn.value = item.time || "";
        tIn.addEventListener("input", function () { item.time = tIn.value; refresh(); });

        const txtIn = document.createElement("input");
        txtIn.type = "text";
        txtIn.className = "form-control";
        txtIn.value = item.text || "";
        txtIn.placeholder = "处置动态描述...";
        txtIn.addEventListener("input", function () { item.text = txtIn.value; refresh(); });

        const delB = document.createElement("button");
        delB.type = "button";
        delB.className = "btn btn-sm btn-danger-outline";
        delB.style.flexShrink = "0";
        delB.textContent = "删";
        delB.addEventListener("click", function () {
          const idx = timeline.findIndex(function (x) { return x.id === item.id; });
          if (idx !== -1) timeline.splice(idx, 1);
          renderTimeline();
          refresh();
        });

        row.appendChild(tIn);
        row.appendChild(txtIn);
        row.appendChild(delB);
        tlListBox.appendChild(row);
      });
    }

    const quickNodeRow = document.createElement("div");
    quickNodeRow.className = "chip-scroll-x";
    FORMAL_QUICK_NODES.forEach(function (node) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "quick-tag-btn";
      chip.style.flexShrink = "0";
      chip.style.whiteSpace = "nowrap";
      chip.textContent = "+ " + node.label;
      chip.addEventListener("click", function () {
        timeline.push({ id: "tl_" + Date.now() + "_" + Math.floor(Math.random() * 1000), time: nowHHMM(), text: node.text });
        renderTimeline();
        refresh();
      });
      quickNodeRow.appendChild(chip);
    });

    // 粤运拯救车牌快捷选择（优先显示本中队，支持一键展开其他中队支援车辆）
    const rescueBox = document.createElement("div");
    rescueBox.style.marginTop = "6px";
    rescueBox.style.padding = "8px";
    rescueBox.style.borderRadius = "8px";
    rescueBox.style.border = "1px solid var(--border)";
    rescueBox.style.background = "var(--bg-subtle)";

    function renderRescuePicker() {
      rescueBox.textContent = "";
      const info = getOrderedRescueVehicles(squadIn.value || sqCfg.squadName);
      const rHead = document.createElement("div");
      rHead.style.display = "flex";
      rHead.style.justifyContent = "space-between";
      rHead.style.alignItems = "center";
      rHead.style.gap = "6px";
      rHead.style.marginBottom = "6px";
      const rTitle = document.createElement("span");
      rTitle.style.fontSize = "12px";
      rTitle.style.fontWeight = "600";
      rTitle.textContent = "粤运拯救车牌（" + info.squadKey + "优先）";
      const supToggle = document.createElement("button");
      supToggle.type = "button";
      supToggle.className = "btn btn-sm btn-outline";
      supToggle.style.padding = "2px 8px";
      supToggle.style.fontSize = "11px";
      supToggle.textContent = "其他中队支援 ▼";
      rHead.appendChild(rTitle);
      rHead.appendChild(supToggle);
      rescueBox.appendChild(rHead);

      const addRescuePlate = function (plate, fromSquad) {
        const suffix = fromSquad ? "（" + fromSquad + "支援）" : "";
        timeline.push({
          id: "tl_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
          time: nowHHMM(),
          text: "粤运拯救（" + plate + "）" + suffix + "到达现场处理。"
        });
        renderTimeline();
        refresh();
        App.UI.showToast("已追加粤运拯救 " + plate, "success");
      };

      const localRow = document.createElement("div");
      localRow.className = "chip-scroll-x";
      info.localPlates.forEach(function (plate) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "quick-tag-btn is-dir";
        chip.style.flexShrink = "0";
        chip.style.whiteSpace = "nowrap";
        chip.textContent = "+ " + plate;
        chip.addEventListener("click", function () { addRescuePlate(plate, ""); });
        localRow.appendChild(chip);
      });
      rescueBox.appendChild(localRow);

      const crewHint = document.createElement("div");
      crewHint.className = "text-muted";
      crewHint.style.fontSize = "11px";
      crewHint.style.marginTop = "4px";
      crewHint.textContent = "本中队常用拯救人员：" + info.localCrew;
      rescueBox.appendChild(crewHint);

      const supWrap = document.createElement("div");
      supWrap.style.display = "none";
      supWrap.style.marginTop = "6px";
      supWrap.style.paddingTop = "6px";
      supWrap.style.borderTop = "1px dashed var(--border)";
      const supRow = document.createElement("div");
      supRow.className = "chip-scroll-x";
      info.supportPlates.forEach(function (item) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "quick-tag-btn";
        chip.style.flexShrink = "0";
        chip.style.whiteSpace = "nowrap";
        chip.textContent = "+ " + item.plate + "（" + item.squad + "）";
        chip.addEventListener("click", function () { addRescuePlate(item.plate, item.squad); });
        supRow.appendChild(chip);
      });
      supWrap.appendChild(supRow);
      rescueBox.appendChild(supWrap);

      let supOpen = false;
      supToggle.addEventListener("click", function () {
        supOpen = !supOpen;
        supWrap.style.display = supOpen ? "block" : "none";
        supToggle.textContent = supOpen ? "收起支援 ▲" : "其他中队支援 ▼";
      });
    }
    squadIn.addEventListener("change", renderRescuePicker);
    squadIn.addEventListener("input", renderRescuePicker);
    renderRescuePicker();

    const quickPasteTa = document.createElement("textarea");
    quickPasteTa.className = "form-control";
    quickPasteTa.rows = 2;
    quickPasteTa.placeholder = "粘贴大群初报消息（如：广西方向K2667+350，粤ADD4784小型普通客车…），自动识别填入下方字段";

    const quickParseBtn = document.createElement("button");
    quickParseBtn.type = "button";
    quickParseBtn.className = "btn btn-sm btn-primary";
    quickParseBtn.style.marginTop = "6px";
    quickParseBtn.textContent = "一键识别填入";

    const quickPasteWrap = document.createElement("div");
    quickPasteWrap.className = "card";
    quickPasteWrap.style.padding = "10px";
    quickPasteWrap.style.background = "var(--primary-soft)";
    quickPasteWrap.style.border = "1px dashed var(--primary-border)";
    const qpHead = document.createElement("div");
    qpHead.style.display = "flex";
    qpHead.style.justifyContent = "space-between";
    qpHead.style.alignItems = "center";
    qpHead.style.marginBottom = "6px";
    const qpTitle = document.createElement("strong");
    qpTitle.style.fontSize = "13px";
    qpTitle.style.color = "var(--primary-dark)";
    qpTitle.textContent = "智能粘贴识别（大群初报 → 自动填表）";
    qpHead.appendChild(qpTitle);
    qpHead.appendChild(quickParseBtn);
    quickPasteWrap.appendChild(qpHead);
    quickPasteWrap.appendChild(quickPasteTa);
    quickParseBtn.style.marginTop = "0";
    host.appendChild(quickPasteWrap);

    function applyParsedFromPaste() {
      const parsed = parseBriefReportToFormal(quickPasteTa.value);
      const hits = [];
      if (parsed.date) { dateIn.value = parsed.date; hits.push(parsed.date); }
      if (parsed.recvTime) { recvTimeIn.value = parsed.recvTime; hits.push(parsed.recvTime); }
      if (parsed.direction) { dirSelect.value = parsed.direction; hits.push(parsed.direction); }
      if (parsed.stake) {
        stakeIn.value = parsed.stake;
        hits.push(parsed.stake);
        const inferred = autoFillSectionAndArea(true);
        if (inferred.section) hits.push(inferred.section);
        if (inferred.area) hits.push(inferred.area);
      }
      if (parsed.summary) { summaryIn.value = parsed.summary; }
      if (parsed.closedLane) { closedLaneIn.value = parsed.closedLane; hits.push(parsed.closedLane); }
      if (parsed.damageNote) { damageNoteIn.value = parsed.damageNote; }
      if (parsed.sceneInfo) { sceneInfoIn.value = parsed.sceneInfo; }
      if (Array.isArray(parsed.vehicles) && parsed.vehicles.length > 0) {
        invVehicles.length = 0;
        parsed.vehicles.forEach(function (v) { invVehicles.push(v); });
        renderInvVehicles();
        hits.push(parsed.vehicles.length + "辆涉事车");
      }
      if (Array.isArray(parsed.timelineAdd) && parsed.timelineAdd.length > 0) {
        parsed.timelineAdd.forEach(function (msg) {
          if (!timeline.some(function (x) { return x.text === msg; })) {
            timeline.push({ id: "tl_" + Date.now() + "_" + Math.floor(Math.random() * 1000), time: nowHHMM(), text: msg });
          }
        });
        renderTimeline();
      }
      refresh();
      if (hits.length > 0) {
        App.UI.showToast("已智能填入：" + hits.join(" · "), "success");
      } else {
        App.UI.showToast("未识别到桩号或车牌，请检查粘贴内容", "warning");
      }
    }

    quickParseBtn.addEventListener("click", applyParsedFromPaste);
    quickPasteTa.addEventListener("paste", function () {
      setTimeout(applyParsedFromPaste, 30);
    });

    host.appendChild(App.UI.createFormGroup("快报标题", titleIn));
    const r1 = document.createElement("div"); r1.className = "form-row-2";
    r1.appendChild(App.UI.createFormGroup("事发日期", dateIn));
    r1.appendChild(App.UI.createFormGroup("接报时间", recvTimeIn));
    host.appendChild(r1);
    const r2 = document.createElement("div"); r2.className = "form-row-2";
    r2.appendChild(App.UI.createFormGroup("天气", weatherIn));
    r2.appendChild(App.UI.createFormGroup("中队", squadIn));
    host.appendChild(r2);
    host.appendChild(App.UI.createFormGroup("接报巡查人员", patrolPeopleIn));
    const r3 = document.createElement("div"); r3.className = "form-row-2";
    r3.appendChild(App.UI.createFormGroup("行驶方向", dirSelect));
    r3.appendChild(App.UI.createFormGroup("桩号 / 地点", stakeIn));
    host.appendChild(r3);
    const r4 = document.createElement("div"); r4.className = "form-row-2";
    r4.appendChild(App.UI.createFormGroup("区间站段（选填）", sectionIn));
    r4.appendChild(App.UI.createFormGroup("属地（选填）", areaIn));
    host.appendChild(r4);
    const r4b = document.createElement("div"); r4b.className = "form-row-2";
    r4b.appendChild(App.UI.createFormGroup("事件概要", summaryIn));
    r4b.appendChild(App.UI.createFormGroup("路产损坏（选填）", damageNoteIn));
    host.appendChild(r4b);
    const r5 = document.createElement("div"); r5.className = "form-row-2";
    r5.appendChild(App.UI.createFormGroup("到场时间", arriveTimeIn));
    r5.appendChild(App.UI.createFormGroup("封闭车道", closedLaneIn));
    host.appendChild(r5);
    host.appendChild(App.UI.createFormGroup("到场班组及人员（选填）", arrivePeopleIn));
    const specialTpls = Array.isArray(sqCfg && sqCfg.specialEventTemplates)
      ? sqCfg.specialEventTemplates.filter(function (t) { return t && t.title && t.text; })
      : [];
    const sceneGroup = App.UI.createFormGroup("经现场了解", sceneInfoIn);
    if (specialTpls.length > 0) {
      const tplChipRow = document.createElement("div");
      tplChipRow.className = "chip-scroll-x";
      tplChipRow.style.marginBottom = "6px";
      specialTpls.forEach(function (tpl) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "quick-tag-btn";
        b.style.flexShrink = "0";
        b.style.whiteSpace = "nowrap";
        b.textContent = "模板：" + tpl.title;
        b.addEventListener("click", function () {
          const cur = sceneInfoIn.value.trim();
          sceneInfoIn.value = cur ? cur + "\n" + tpl.text : tpl.text;
          refresh();
          App.UI.showToast("已填入模板「" + tpl.title + "」", "success");
        });
        tplChipRow.appendChild(b);
      });
      sceneGroup.insertBefore(tplChipRow, sceneInfoIn);
    }
    host.appendChild(sceneGroup);

    const tlGroup = document.createElement("div");
    tlGroup.className = "form-group";
    const tlHead = document.createElement("div");
    tlHead.style.display = "flex";
    tlHead.style.justifyContent = "space-between";
    tlHead.style.alignItems = "center";
    tlHead.style.marginBottom = "6px";
    const tlLbl = document.createElement("label");
    tlLbl.className = "form-label";
    tlLbl.style.margin = "0";
    tlLbl.textContent = "处置时间轴节点（默认空，可手写或点选）";
    tlHead.appendChild(tlLbl);
    tlHead.appendChild(addTlBtn);
    tlGroup.appendChild(tlHead);
    tlGroup.appendChild(quickNodeRow);
    tlGroup.appendChild(rescueBox);
    tlGroup.appendChild(tlListBox);
    tlFreeIn.style.marginTop = "6px";
    tlGroup.appendChild(tlFreeIn);
    host.appendChild(tlGroup);

    const invGroup = document.createElement("div");
    invGroup.className = "form-group";
    const invHead = document.createElement("div");
    invHead.style.display = "flex";
    invHead.style.justifyContent = "space-between";
    invHead.style.alignItems = "center";
    invHead.style.marginBottom = "6px";
    const invLbl = document.createElement("label");
    invLbl.className = "form-label";
    invLbl.style.margin = "0";
    invLbl.textContent = "经现场调查（结构化多车自动编号）";
    invHead.appendChild(invLbl);
    invHead.appendChild(addInvVehBtn);
    invGroup.appendChild(invHead);
    invGroup.appendChild(invVehBox);
    invGroup.appendChild(invIn);
    host.appendChild(invGroup);
    host.appendChild(App.UI.createFormGroup("正式快报预览", previewBox));

    [titleIn, dateIn, recvTimeIn, weatherIn, unitIn, squadIn, patrolPeopleIn, highwayIn, dirSelect, stakeIn, sectionIn, areaIn, summaryIn, damageNoteIn, arriveTimeIn, arrivePeopleIn, closedLaneIn, sceneInfoIn, tlFreeIn, invIn].forEach(function (el) {
      el.addEventListener("input", refresh);
      el.addEventListener("change", refresh);
    });

    renderTimeline();
    if (draft) {
      if (draft.arriveTime) arriveTimeIn.value = draft.arriveTime;
      if (draft.arrivePeople) arrivePeopleIn.value = draft.arrivePeople;
      if (draft.closedLane) closedLaneIn.value = draft.closedLane;
      if (draft.section) sectionIn.value = draft.section;
      if (draft.damageNote) damageNoteIn.value = draft.damageNote;
      if (draft.sceneInfo) sceneInfoIn.value = draft.sceneInfo;
      if (draft.timelineFreeText) tlFreeIn.value = draft.timelineFreeText;
      if (draft.invText) invIn.value = draft.invText;
      if (Array.isArray(draft.invVehicles) && draft.invVehicles.length > 0) {
        invVehicles.length = 0;
        draft.invVehicles.forEach(function (v) {
          invVehicles.push(Object.assign({}, v));
        });
        renderInvVehicles();
      }
      if (Array.isArray(draft.timeline)) {
        timeline.length = 0;
        draft.timeline.forEach(function (item) {
          timeline.push(Object.assign({}, item));
        });
        renderTimeline();
      }
    }
    if (stakeIn.value.trim()) autoFillSectionAndArea(false);
    refresh();

    return {
      getDraft: function () {
        return {
          mode: "formal",
          title: titleIn.value.trim(),
          date: dateIn.value,
          recvTime: recvTimeIn.value,
          weather: weatherIn.value.trim(),
          unit: unitIn.value.trim(),
          squad: squadIn.value.trim(),
          patrolPeople: patrolPeopleIn.value.trim(),
          highway: highwayIn.value.trim(),
          direction: dirSelect.value,
          stake: stakeIn.value.trim(),
          section: sectionIn.value.trim(),
          area: areaIn.value.trim(),
          summary: summaryIn.value.trim(),
          damageNote: damageNoteIn.value.trim(),
          arriveTime: arriveTimeIn.value,
          arrivePeople: arrivePeopleIn.value.trim(),
          closedLane: closedLaneIn.value.trim(),
          sceneInfo: sceneInfoIn.value.trim(),
          timeline: timeline.map(function (item) { return Object.assign({}, item); }),
          timelineFreeText: tlFreeIn.value.trim(),
          invVehicles: invVehicles.map(function (v) { return Object.assign({}, v); }),
          invText: invIn.value.trim()
        };
      }
    };
  }

  /**
   * 打开「突发事件 / 恶劣天气一键快报」弹窗（含「正式快报（一般事故）」与「简明群快报」双模式）。
   * @param {object} [prefill] - 可选预填参数 {stake, direction, templateKey}
   * @returns {void}
   */
  function openQuickReportModal(prefill) {
    const pre = prefill || {};
    const shift = getShiftInfo();
    const dirs = getDirOptions();
    let activeTpl = TEMPLATES.find(function (t) { return t.key === pre.templateKey; }) || TEMPLATES[0];
    let activeStage = "初报";
    let activeDir = pre.direction && dirs.indexOf(pre.direction) !== -1 ? pre.direction : dirs[0];
    const existingIssue = pre.existingIssue || null;
    const isUpdatingExisting = Boolean(existingIssue && existingIssue.id);
    const savedDraft = pre.draft || (existingIssue && existingIssue.quickReportDraft) || null;
    let reportMode = savedDraft && savedDraft.mode === "brief" ? "brief" : "formal";
    let formalText = "";

    const body = document.createElement("div");
    body.className = "section-stack";

    const modeRow = document.createElement("div");
    modeRow.className = "sub-tabs sub-tabs-2";
    const formalModeBtn = document.createElement("button");
    formalModeBtn.type = "button";
    formalModeBtn.className = "sub-tab-btn is-active";
    formalModeBtn.textContent = "正式快报（一般事故）";
    const briefModeBtn = document.createElement("button");
    briefModeBtn.type = "button";
    briefModeBtn.className = "sub-tab-btn";
    briefModeBtn.textContent = "简明群快报";
    modeRow.appendChild(formalModeBtn);
    modeRow.appendChild(briefModeBtn);
    body.appendChild(modeRow);

    const formalHost = document.createElement("div");
    formalHost.className = "section-stack";
    body.appendChild(formalHost);

    const briefHost = document.createElement("div");
    briefHost.className = "section-stack";
    briefHost.style.display = "none";
    body.appendChild(briefHost);

    const formalCtrl = renderFormalEditor(formalHost, shift, Object.assign({}, pre, { draft: savedDraft }), function (txt) {
      formalText = txt;
    });

    function syncModeUi() {
      const isFormal = reportMode === "formal";
      formalModeBtn.classList.toggle("is-active", isFormal);
      briefModeBtn.classList.toggle("is-active", !isFormal);
      formalHost.style.display = isFormal ? "flex" : "none";
      briefHost.style.display = isFormal ? "none" : "flex";
    }
    syncModeUi();
    formalModeBtn.addEventListener("click", function () { reportMode = "formal"; syncModeUi(); });
    briefModeBtn.addEventListener("click", function () { reportMode = "brief"; syncModeUi(); });

    // 1. 事件类型胶囊（挂载至 briefHost）
    const tplRow = document.createElement("div");
    tplRow.className = "chip-scroll-x";
    briefHost.appendChild(App.UI.createFormGroup("快报类型", tplRow));

    // 2. 阶段（初报 / 续报 / 终报）与方向
    const stageRow = document.createElement("div");
    stageRow.className = "badge-row";
    const dirRow = document.createElement("div");
    dirRow.className = "badge-row";
    const topGrid = document.createElement("div");
    topGrid.className = "form-row-2";
    topGrid.appendChild(App.UI.createFormGroup("报告阶段", stageRow));
    topGrid.appendChild(App.UI.createFormGroup("行驶方向", dirRow));
    briefHost.appendChild(topGrid);

    // 3. 桩号 + 联想地标 + 时间
    const stakeIn = document.createElement("input");
    stakeIn.type = "text";
    stakeIn.className = "form-control";
    stakeIn.placeholder = "如：K2672+800";
    stakeIn.value = pre.stake || "";

    const timeIn = document.createElement("input");
    timeIn.type = "text";
    timeIn.className = "form-control";
    timeIn.value = App.Utils.formatDateTime(new Date());

    const rowLoc = document.createElement("div");
    rowLoc.className = "form-row-2";
    rowLoc.appendChild(App.UI.createFormGroup("精确桩号", stakeIn));
    rowLoc.appendChild(App.UI.createFormGroup("报告时间", timeIn));
    briefHost.appendChild(rowLoc);

    const landmarkHint = document.createElement("div");
    landmarkHint.className = "text-muted";
    landmarkHint.style.fontSize = "12px";
    briefHost.appendChild(landmarkHint);

    // 4. 影响车道 / 车流 / 处置措施 / 预计恢复
    const laneIn = document.createElement("input");
    laneIn.type = "text";
    laneIn.className = "form-control";
    laneIn.value = activeTpl.laneDefault;

    const queueIn = document.createElement("input");
    queueIn.type = "text";
    queueIn.className = "form-control";
    queueIn.value = activeTpl.queueDefault;

    const actionIn = document.createElement("textarea");
    actionIn.className = "form-control";
    actionIn.rows = 2;
    actionIn.value = activeTpl.actionDefault;

    const etaIn = document.createElement("input");
    etaIn.type = "text";
    etaIn.className = "form-control";
    etaIn.placeholder = "选填，如：约 30 分钟后恢复 / 已恢复正常通行";

    briefHost.appendChild(App.UI.createFormGroup("影响范围 / 占用车道", laneIn));
    briefHost.appendChild(App.UI.createFormGroup("后方车流情况", queueIn));
    briefHost.appendChild(App.UI.createFormGroup("现场处置进展", actionIn));
    briefHost.appendChild(App.UI.createFormGroup("预计恢复时间（选填）", etaIn));

    // 5. 实时预览区
    const previewTa = document.createElement("textarea");
    previewTa.className = "form-control";
    previewTa.rows = 7;
    previewTa.readOnly = true;
    previewTa.style.fontSize = "13px";
    briefHost.appendChild(App.UI.createFormGroup("快报预览（实时生成）", previewTa));

    function updatePreview() {
      const lm = findNearestLandmark(stakeIn.value.trim());
      landmarkHint.textContent = lm ? "📍 自动匹配地标：" + lm : "提示：输入精确桩号（如 K2663+500）自动联想最近隧道/桥梁/互通";
      previewTa.value = buildReportText({
        tpl: activeTpl,
        stage: activeStage,
        direction: activeDir,
        stake: stakeIn.value.trim(),
        landmark: lm,
        timeText: timeIn.value.trim(),
        lane: laneIn.value.trim(),
        queue: queueIn.value.trim(),
        action: actionIn.value.trim(),
        eta: etaIn.value.trim(),
        plate: shift.plate,
        crewName: shift.crewName
      });
    }

    function renderSelectors() {
      tplRow.textContent = "";
      TEMPLATES.forEach(function (t) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (activeTpl.key === t.key ? " is-active" : "");
        b.textContent = t.label;
        b.addEventListener("click", function () {
          activeTpl = t;
          laneIn.value = t.laneDefault;
          queueIn.value = t.queueDefault;
          actionIn.value = t.actionDefault;
          renderSelectors();
          updatePreview();
        });
        tplRow.appendChild(b);
      });

      stageRow.textContent = "";
      STAGES.forEach(function (st) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (activeStage === st ? "btn-primary" : "btn-outline");
        b.textContent = st;
        b.addEventListener("click", function () {
          activeStage = st;
          if (st === "终报" && !etaIn.value.trim()) {
            etaIn.value = "已恢复正常通行";
          }
          renderSelectors();
          updatePreview();
        });
        stageRow.appendChild(b);
      });

      dirRow.textContent = "";
      dirs.forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (activeDir === d ? "btn-primary" : "btn-outline");
        b.textContent = d.replace("方向", "");
        b.addEventListener("click", function () {
          activeDir = d;
          renderSelectors();
          updatePreview();
        });
        dirRow.appendChild(b);
      });
    }

    [stakeIn, timeIn, laneIn, queueIn, actionIn, etaIn].forEach(function (inp) {
      inp.addEventListener("input", updatePreview);
    });

    renderSelectors();
    updatePreview();

    const footer = document.createDocumentFragment();
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "复制快报发群";

    const syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = "btn btn-secondary";
    syncBtn.textContent = isUpdatingExisting ? "更新并复制快报" : "复制并转事件跟踪";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "关闭";

    footer.appendChild(closeBtn);
    footer.appendChild(syncBtn);
    footer.appendChild(copyBtn);

    const close = App.UI.openModal({
      title: isUpdatingExisting ? "续报 / 完善快报" : "突发事件 / 恶劣天气一键快报",
      bodyEl: body,
      footerEl: footer
    });

    closeBtn.addEventListener("click", close);
    copyBtn.addEventListener("click", function () {
      const txt = reportMode === "formal" ? formalText : previewTa.value;
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(ok ? "快报已复制，可直接发工作群/监控中心" : "复制失败", ok ? "success" : "error");
      });
    });

    syncBtn.addEventListener("click", function () {
      const isFormal = reportMode === "formal";
      const text = isFormal ? formalText : previewTa.value;
      const draftObj = isFormal && formalCtrl && typeof formalCtrl.getDraft === "function"
        ? formalCtrl.getDraft()
        : {
            mode: "brief",
            templateKey: activeTpl.key,
            stage: activeStage,
            direction: activeDir,
            stake: stakeIn.value.trim(),
            time: timeIn.value.trim(),
            lane: laneIn.value.trim(),
            queue: queueIn.value.trim(),
            action: actionIn.value.trim(),
            eta: etaIn.value.trim()
          };
      const stakeRaw = isFormal ? draftObj.stake : stakeIn.value.trim();
      const dirVal = isFormal ? draftObj.direction : activeDir;
      const lm = findNearestLandmark(stakeRaw);
      const stakeLabel = [dirVal, stakeRaw].filter(Boolean).join("");
      const desc = isFormal
        ? ("[正式快报] " + (stakeLabel || "全线") +
            (draftObj.section ? "（" + draftObj.section + "）" : (lm ? "（" + lm + "）" : "")) +
            " " + (draftObj.summary || draftObj.closedLane || "突发事件"))
        : ("[" + activeTpl.label + "·" + activeStage + "] " +
            (stakeLabel || "全线") +
            (lm ? "（" + lm + "）" : "") +
            " " + (laneIn.value.trim() || actionIn.value.trim()));
      const noteText = isFormal
        ? [draftObj.damageNote, draftObj.closedLane ? "封闭：" + draftObj.closedLane : ""].filter(Boolean).join("；")
        : actionIn.value.trim();

      const data = App.getData();
      const now = Date.now();
      if (isUpdatingExisting) {
        const target = data.issues.find(function (x) { return x.id === existingIssue.id; });
        if (target) {
          target.description = desc;
          target.stake = stakeLabel;
          target.note = noteText;
          target.quickReportDraft = draftObj;
          target.updatedAt = now;
          if (!Array.isArray(target.progressLogs)) target.progressLogs = [];
          target.progressLogs.push({
            id: App.Utils.generateId("pl"),
            time: App.Utils.shortNow(),
            text: isFormal ? "已续报/完善并复制正式快报" : "已更新并复制" + activeStage + "快报"
          });
          if (!isFormal && activeStage === "终报") {
            target.status = "已闭环";
            target.closedAt = now;
          }
          App.commitData();
          App.Utils.copyText(text).then(function (ok) {
            close();
            App.UI.showToast(
              (ok ? "已更新并复制最新快报" : "快报已更新") + "（未重复新建事件）",
              "success"
            );
          });
          return;
        }
      }

      data.issues.unshift({
        id: App.Utils.generateId("issue"),
        description: desc,
        stake: stakeLabel,
        source: "现场巡查",
        status: !isFormal && activeStage === "终报" ? "已闭环" : "跟进中",
        note: noteText,
        autoTags: isFormal ? ["交通事故"] : [activeTpl.label],
        eventTypes: isFormal ? ["交通事故"] : [activeTpl.label],
        remindAt: "",
        imageIds: [],
        afterImageIds: [],
        shiftTeam: shift.crewName || "",
        quickReportDraft: draftObj,
        progressLogs: [{
          id: App.Utils.generateId("pl"),
          time: App.Utils.shortNow(),
          text: isFormal ? "已生成并复制正式快报" : "已生成并复制" + activeStage + "快报"
        }],
        closedAt: !isFormal && activeStage === "终报" ? now : "",
        createdAt: now,
        updatedAt: now
      });
      App.commitData();
      App.Utils.copyText(text).then(function (ok) {
        close();
        App.UI.showToast(
          (ok ? "已复制快报" : "快报已保存") + "并同步转入「事件跟踪」（可点卡片续报完善）",
          "success"
        );
      });
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["quick-report"] = {
    TEMPLATES: TEMPLATES,
    RESCUE_VEHICLES_BY_SQUAD: RESCUE_VEHICLES_BY_SQUAD,
    getOrderedRescueVehicles: getOrderedRescueVehicles,
    FORMAL_QUICK_NODES: FORMAL_QUICK_NODES,
    buildReportText: buildReportText,
    buildFormalAccidentReport: buildFormalAccidentReport,
    inferSectionAndAreaByStake: inferSectionAndAreaByStake,
    parseBriefReportToFormal: parseBriefReportToFormal,
    openQuickReportModal: openQuickReportModal
  };
})(window);
