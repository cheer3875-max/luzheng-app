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

    if (App.Utils && typeof App.Utils.bindQuickStakeInput === "function") {
      App.Utils.bindQuickStakeInput(stakeIn, function () {
        autoFillSectionAndArea(false);
        refresh();
      });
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
   * 解析监控群派单原文（提取方向、桩号、位置、涉事车牌、疑似事项类型与推荐回复动作）。
   * @param {string} rawText
   * @returns {object}
   */
  function parseMonitorDispatchText(rawText) {
    const s = String(rawText || "").replace(/\s+/g, " ").trim();
    if (!s) return {};
    let direction = "";
    if (/广州|北行|上行/.test(s)) direction = "广州方向";
    else if (/广西|怀集|南行|下行/.test(s)) direction = "广西方向";

    // 提取桩号（兼容不写 K 的 4 位桩号，如 "广州方向2676超车道"、"广西方向2672+730"）及隧道/收费站地标反查
    let stake = "";
    const sm = s.replace(/＋/g, "+").match(/(?:K\s*)?(2[567]\d{2})(?:\s*\+\s*(\d{1,3}))?/i);
    if (sm) {
      const rawSt = "K" + sm[1] + (sm[2] !== undefined ? "+" + sm[2] : "");
      stake = App.Utils && App.Utils.normalizeQuickStake ? App.Utils.normalizeQuickStake(rawSt) : rawSt.toUpperCase();
    } else if (App.Data && App.Data.StakeLibrary && typeof App.Data.StakeLibrary.getSquadStakes === "function") {
      const allSt = App.Data.StakeLibrary.getSquadStakes("all") || [];
      const hitLm = allSt.find(function (it) {
        return it && it.name && s.indexOf(it.name.replace(/收费站$/, "")) !== -1;
      });
      if (hitLm) stake = hitLm.stake;
    }

    let position = "";
    const pm = s.match(/(第一车道|一车道|超车道|第二车道|二车道|第三车道|三车道|慢车道|第四车道|四车道|紧急停车带|应急车道|路肩|中分带|中央分隔带|行车道|匝道)/);
    if (pm) {
      const p = pm[1];
      if (p === "一车道" || p === "超车道") position = "第一车道";
      else if (p === "二车道") position = "第二车道";
      else if (p === "三车道" || p === "慢车道") position = "第三车道";
      else if (p === "四车道") position = "第四车道";
      else if (p === "中央分隔带") position = "中分带";
      else if (p === "路肩" || p === "应急车道") position = "紧急停车带";
      else position = p;
    }

    const plateMatch = s.toUpperCase().match(/[粤桂湘赣闽浙苏沪京津渝川鄂皖豫鲁晋陕甘青云贵琼黑吉辽蒙新宁藏港澳][A-Z][A-Z0-9挂]{4,6}/);
    const plate = plateMatch ? plateMatch[0] : "";

    let itemName = "";
    let replyResult = "cleared";
    if (/行人|群众|徒步|上高速/.test(s)) {
      itemName = "行人";
      replyResult = "pedestrian";
    } else if (/违停|停放|违法停车/.test(s)) {
      itemName = plate ? plate + "车辆" : "违停车辆";
      replyResult = "parking";
    } else if (/故障|坏车|抛锚|爆胎|打双闪|异常停车/.test(s)) {
      itemName = plate ? plate + "故障车" : "故障车";
      replyResult = "broken_leave";
    } else {
      const im = s.match(/(轮胎皮|轮胎|胎皮|木方|木板|木块|铁块|铁皮|纸箱|塑料袋|编织袋|散落物|抛洒物|障碍物|石块|泡沫|水马|锥桶)/);
      itemName = im ? im[1] : "散落物";
      replyResult = "cleared";
    }

    return {
      direction: direction,
      stake: stake,
      position: position,
      plate: plate,
      itemName: itemName,
      replyResult: replyResult
    };
  }

  const MONITOR_TEMPLATES_KEY = "luzheng_monitor_templates_v1";
  const MONITOR_SEND_HISTORY_KEY = "luzheng_monitor_send_history_v1";
  const LAST_RESCUE_PLATE_KEY = "luzheng_last_rescue_plate_v1";

  function loadMonitorSendHistory() {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(MONITOR_SEND_HISTORY_KEY) : null;
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function pushMonitorSendHistory(entry) {
    if (!entry || !entry.text || App.PiiGuard?.blockSensitiveWrite(entry)) return;
    try {
      const previous = loadMonitorSendHistory();
      const hidden = previous.filter(x => App.PiiGuard?.isSandboxPii(x));
      const list = previous.filter(function (x) {
        return x && !hidden.includes(x) && (x.text !== entry.text || ["orgId", "projectId", "squadId"].some(key => x[key] !== entry[key]));
      });
      list.unshift(Object.assign({ id: "msh_" + Date.now(), sentAt: nowHHMM() }, entry));
      if (global.localStorage) {
        global.localStorage.setItem(MONITOR_SEND_HISTORY_KEY, JSON.stringify(list.slice(0, 15).concat(hidden)));
      }
      if (entry.rescuePlate) {
        global.localStorage.setItem(LAST_RESCUE_PLATE_KEY, String(entry.rescuePlate).trim().toUpperCase());
      }
    } catch (_) {}
  }

  // 事件续报与发群历史共用同一份结构化状态。
  function monitorRecord(payload, text, timing, eventId) {
    const { sendType, label, direction, stake, position, plate, vehicleType, rescuePlate, laneControl, unitTimelines } = payload;
    const scope = App.ProjectConfig && App.ProjectConfig.getScopeFilter ? App.ProjectConfig.getScopeFilter() : {};
    const ss = App.Modules && App.Modules["shift-stats"];
    const context = ss && ss.getCurrentShiftContext ? ss.getCurrentShiftContext() : {};
    return Object.assign({ sendType, label, direction, stake, position, plate, vehicleType, rescuePlate,
      shiftDate: context.date || App.Utils.formatDateOnly(new Date()), shiftKey: context.shiftKey || "",
      laneControl, unitTimelines, reportTiming: timing, text,
      monitorState: Object.assign({}, payload.monitorState, { text, eventId, reportTiming: timing, undo: null })
    }, scope);
  }

  function loadLastRescuePlate() {
    try {
      return global.localStorage ? String(global.localStorage.getItem(LAST_RESCUE_PLATE_KEY) || "").trim().toUpperCase() : "";
    } catch (_) {
      return "";
    }
  }

  const MONITOR_DRAFT_KEY = "luzheng_monitor_unsent_v1";
  const LANE_NAMES = { 1: "第一车道", 2: "第二车道", 3: "第三车道", 4: "第四车道", emergency: "应急车道" };

  function splitMonitorPlates(value) {
    return Array.from(new Set((Array.isArray(value) ? value : [value]).flatMap(function (entry) {
      return String(entry || "").replace(/['’‘]/g, "").toUpperCase().split(/[、,，\s]+/).filter(Boolean);
    })));
  }

  function normalizeMonitorTime(value) {
    return App.NumericInputs.parseCompactTime(String(value || "").trim()) || "";
  }

  function laneOption(label) {
    const number = String(label).match(/^(?:第)?([一二三四1-4])(?:车道|道)(?!与)/);
    const id = number ? ("一二三四".includes(number[1]) ? "一二三四".indexOf(number[1]) + 1 : Number(number[1]))
      : label === "应急车道" ? "emergency" : label === "主线全封闭" ? "full" : label;
    return { id, label };
  }

  function availableLaneOptions(order, count) {
    return order.filter(option => option && !option.disabled && (typeof option.id !== "number" || option.id <= count));
  }

  function normalizeLaneControl(value, fallbackCount, order) {
    const raw = value || {};
    const laneCount = [3, 4].includes(raw.laneCount) ? raw.laneCount : (fallbackCount === 4 ? 4 : 3);
    const main = Array.from({ length: laneCount }, (_, i) => i + 1);
    const laneOrder = order || (Array.isArray(raw.laneOrder) ? raw.laneOrder : null);
    const valid = laneOrder ? [...new Set(availableLaneOptions(laneOrder, laneCount).map(option => option.id).filter(id => id !== "full"))]
      : main.concat("emergency");
    const closedLanes = valid.filter(lane => Array.isArray(raw.closedLanes) && raw.closedLanes.includes(lane));
    const fullClosure = raw.fullClosure === true && !(laneOrder && laneOrder.some(option => option && option.id === "full" && option.disabled));
    const passableLanes = fullClosure ? [] : valid.filter(function (lane) {
      return !closedLanes.includes(lane) && (Array.isArray(raw.passableLanes)
        ? raw.passableLanes.includes(lane) : (closedLanes.length > 0 && typeof lane === "number"));
    });
    return { laneCount, mode: raw.mode === "reopened" ? "reopened" : "control", closedLanes, passableLanes, fullClosure,
      ...(laneOrder ? { laneOrder } : {}) };
  }

  function describeLaneControl(lanes) {
    const labels = new Map((Array.isArray(lanes.laneOrder) ? lanes.laneOrder : []).filter(Boolean).map(option => [option.id, option.label]));
    const render = keys => keys.map(key => labels.get(key) || LANE_NAMES[key] || key).join("、");
    const closed = render(lanes.closedLanes);
    const passable = render(lanes.passableLanes);
    if (lanes.mode === "reopened") {
      return (lanes.fullClosure ? "解除主线全封闭，" : (closed ? "解封" + closed + "，" : "")) + "现场恢复正常通行";
    }
    if (lanes.fullClosure) return "主线临时全封闭，交通中断";
    return [closed && "封闭" + closed, passable && passable + "可通行"].filter(Boolean).join("，");
  }

  function normalizeUnitTimelines(value) {
    if (!Array.isArray(value)) return [];
    return value.filter(row => row && typeof row.unit === "string" && row.unit.trim()).map(row => ({
      unit: row.unit.trim(), plates: splitMonitorPlates(row.plates),
      arrivedAt: normalizeMonitorTime(row.arrivedAt), departedAt: normalizeMonitorTime(row.departedAt)
    }));
  }

  function describeUnitTimes(row) {
    const unit = row.unit + (row.plates.length ? "（" + row.plates.join("、") + "）" : "");
    return [row.arrivedAt && toChineseTime(row.arrivedAt) + unit + "已到场。",
      row.departedAt && toChineseTime(row.departedAt) + unit + "已离开现场。"].filter(Boolean);
  }

  function monitorDraftKey(shift, pre) {
    const project = App.ProjectConfig;
    const scope = project && project.getScopeFilter ? project.getScopeFilter() : {};
    return MONITOR_DRAFT_KEY + ":" + JSON.stringify([
      scope.orgId, scope.projectId, scope.squadId, shift.shiftDate || App.Utils.formatDateOnly(new Date()), shift.shiftKey,
      pre.existingIssue && pre.existingIssue.id || "", pre.direction || "", pre.stake || "", pre.sendType || ""
    ]);
  }

  function readMonitorDraft(key) {
    try {
      const draft = JSON.parse(global.localStorage.getItem(key) || "null");
      return draft && typeof draft === "object" && !Array.isArray(draft) ? draft : null;
    } catch (_) { return null; }
  }

  function persistMonitorDraft(key, data) {
    try {
      if (App.Storage.isMainDataProtected && App.Storage.isMainDataProtected()) return;
      if (data && App.PiiGuard?.isSandboxPii(data)) return;
      if (data) global.localStorage.setItem(key, JSON.stringify(data));
      else global.localStorage.removeItem(key);
    } catch (_) {}
  }

  function defaultMonitorLaneCount(cfg, stake) {
    const project = App.ProjectConfig;
    const context = project && project.getActiveProjectContext ? project.getActiveProjectContext() : null;
    const risk = App.Modules && App.Modules["construction-risk-engine"];
    const scope = context && context.activeSquad;
    const configured = Number(cfg.defaultLaneCount || (scope && (scope.defaultLaneCount || scope.laneCount)));
    const policy = scope && scope.laneCountZones || context && context.config && context.config.laneCountZones;
    const meters = App.CustomDB && App.CustomDB.parsePatrolStakeM ? App.CustomDB.parsePatrolStakeM(stake) : null;
    if (risk && risk.resolveLaneCount && risk.getRiskConfig && (Array.isArray(policy) || Number.isFinite(meters))) {
      const line = project && project.resolveConstructionLine ? project.resolveConstructionLine("", stake, context && context.config) : "";
      const segments = scope && scope.segments || [];
      const withinScope = Number.isFinite(meters) && segments.some(segment =>
        segment.lineCode === line && meters >= segment.startM && meters <= segment.endM);
      const zones = policy || (withinScope ? undefined : []);
      const config = risk.getRiskConfig(Object.assign({ defaultLaneCount: configured === 4 ? 4 : 3 }, zones ? { laneCountZones: zones } : {}));
      return risk.resolveLaneCount(meters, meters, config, line).laneCount === 4 ? 4 : 3;
    }
    return configured === 4 ? 4 : 3;
  }

  const MONITOR_PLACEHOLDERS = [
    "{时间}", "{方向}", "{桩号}", "{车道}", "{车牌}", "{车型}", "{物品}", "{数量}",
    "{原因}", "{人员}", "{联动}", "{拯救车牌}", "{处置}", "{车道管控}"
  ];

  function loadCustomMonitorTemplates() {
    if (App.CustomDB && typeof App.CustomDB.getReportTemplates === "function") {
      const grouped = {};
      App.CustomDB.getReportTemplates({ enabledOnly: true }).forEach(function (t) {
        if (!t || !t.sendType) return;
        if (!grouped[t.sendType]) grouped[t.sendType] = [];
        grouped[t.sendType].push(t);
      });
      return grouped;
    }
    try {
      const raw = global.localStorage ? global.localStorage.getItem(MONITOR_TEMPLATES_KEY) : null;
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" ? obj : {};
    } catch (_) {
      return {};
    }
  }

  function saveCustomMonitorTemplates(map) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(MONITOR_TEMPLATES_KEY, JSON.stringify(map || {}));
      }
    } catch (_) {}
  }

  function fillMonitorTemplate(tplStr, vars) {
    if (App.CustomDB && typeof App.CustomDB.renderReportTemplate === "function") {
      return App.CustomDB.renderReportTemplate(tplStr, vars);
    }
    return String(tplStr || "")
      .replace(/\{([^}]+)\}/g, function (_, key) {
        return vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : "";
      })
      .replace(/，{2,}/g, "，")
      .replace(/，。/g, "。")
      .replace(/\s{2,}/g, " ")
      .replace(/^，+/, "")
      .trim();
  }

  function openMonitorTemplateManagerModal(typeKey, typeLabel, currentText, onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    let editingId = "";
    const nameIn = document.createElement("input");
    nameIn.type = "text";
    nameIn.className = "form-control";
    nameIn.placeholder = "如：拯救已围蔽 / 通知养护清障";

    const contentTa = document.createElement("textarea");
    contentTa.className = "form-control";
    contentTa.rows = 4;
    contentTa.placeholder = "如：{时间}巡查至{方向}{桩号}，发现{车牌}{车型}因{原因}停在{车道}，{人员}，{联动}在场{处置}。";

    const phRow = document.createElement("div");
    phRow.className = "chip-scroll-x";
    phRow.style.marginBottom = "4px";
    MONITOR_PLACEHOLDERS.forEach(function (ph) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "quick-tag-btn";
      b.style.cssText = "flex-shrink:0;white-space:nowrap;";
      b.textContent = ph;
      b.addEventListener("click", function () {
        const start = typeof contentTa.selectionStart === "number" ? contentTa.selectionStart : contentTa.value.length;
        const end = typeof contentTa.selectionEnd === "number" ? contentTa.selectionEnd : start;
        contentTa.value = contentTa.value.slice(0, start) + ph + contentTa.value.slice(end);
        contentTa.focus();
      });
      phRow.appendChild(b);
    });

    const fillCurBtn = document.createElement("button");
    fillCurBtn.type = "button";
    fillCurBtn.className = "btn btn-sm btn-outline";
    fillCurBtn.textContent = "填入当前预览话术";
    fillCurBtn.addEventListener("click", function () {
      contentTa.value = currentText || "";
      contentTa.focus();
    });

    const editorHead = document.createElement("div");
    editorHead.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;";
    const editorLbl = document.createElement("span");
    editorLbl.style.cssText = "font-size:12px;color:var(--text-sub);font-weight:600;";
    editorLbl.textContent = "点选下方占位符自动插入：";
    editorHead.appendChild(editorLbl);
    editorHead.appendChild(fillCurBtn);

    const saveTplBtn = document.createElement("button");
    saveTplBtn.type = "button";
    saveTplBtn.className = "btn btn-primary btn-block";
    saveTplBtn.textContent = "保存为「" + typeLabel + "」模板";

    body.appendChild(App.UI.createFormGroup("模板名称", nameIn));
    body.appendChild(editorHead);
    body.appendChild(phRow);
    body.appendChild(App.UI.createFormGroup("模板内容", contentTa));
    body.appendChild(saveTplBtn);

    const listWrap = document.createElement("div");
    listWrap.className = "section-stack";
    body.appendChild(listWrap);

    function renderList() {
      listWrap.textContent = "";
      const all = loadCustomMonitorTemplates();
      const list = Array.isArray(all[typeKey]) ? all[typeKey] : [];
      if (list.length === 0) {
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.fontSize = "12px";
        empty.textContent = "当前「" + typeLabel + "」暂无自定义模板，可在上方保存常用话术。";
        listWrap.appendChild(empty);
        return;
      }
      list.forEach(function (tpl) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.cssText = "padding:10px 12px;";
        const top = document.createElement("div");
        top.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;";
        const title = document.createElement("strong");
        title.style.fontSize = "13px";
        title.textContent = tpl.name || "未命名模板";
        const ops = document.createElement("div");
        ops.style.cssText = "display:flex;gap:6px;flex-shrink:0;";
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.style.padding = "2px 8px";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          editingId = tpl.id;
          nameIn.value = tpl.name || "";
          contentTa.value = tpl.content || "";
          saveTplBtn.textContent = "更新此模板";
        });
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.style.padding = "2px 8px";
        delBtn.textContent = "删";
        delBtn.addEventListener("click", function () {
          const map = loadCustomMonitorTemplates();
          map[typeKey] = (Array.isArray(map[typeKey]) ? map[typeKey] : []).filter(function (x) { return x.id !== tpl.id; });
          saveCustomMonitorTemplates(map);
          if (editingId === tpl.id) {
            editingId = "";
            nameIn.value = "";
            contentTa.value = "";
            saveTplBtn.textContent = "保存为「" + typeLabel + "」模板";
          }
          renderList();
          if (typeof onChanged === "function") onChanged("");
        });
        ops.appendChild(editBtn);
        ops.appendChild(delBtn);
        top.appendChild(title);
        top.appendChild(ops);
        const bodyTxt = document.createElement("div");
        bodyTxt.className = "text-muted";
        bodyTxt.style.cssText = "font-size:12px;line-height:1.5;word-break:break-word;";
        bodyTxt.textContent = tpl.content || "";
        card.appendChild(top);
        card.appendChild(bodyTxt);
        listWrap.appendChild(card);
      });
    }

    saveTplBtn.addEventListener("click", function () {
      const nm = nameIn.value.trim();
      const ct = contentTa.value.trim();
      if (!nm || !ct) {
        App.UI.showToast("请填写模板名称和内容", "warning");
        return;
      }
      const map = loadCustomMonitorTemplates();
      if (!Array.isArray(map[typeKey])) map[typeKey] = [];
      let savedId = editingId;
      if (editingId) {
        const hit = map[typeKey].find(function (x) { return x.id === editingId; });
        if (hit) { hit.name = nm; hit.content = ct; }
      } else {
        savedId = "mtpl_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
        map[typeKey].push({ id: savedId, name: nm, content: ct });
      }
      saveCustomMonitorTemplates(map);
      editingId = "";
      nameIn.value = "";
      contentTa.value = "";
      saveTplBtn.textContent = "保存为「" + typeLabel + "」模板";
      renderList();
      if (typeof onChanged === "function") onChanged(savedId);
      App.UI.showToast("已保存模板「" + nm + "」", "success");
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline btn-block";
    closeBtn.textContent = "完成";
    const close = App.UI.openModal({
      title: "自定义话术模板（" + typeLabel + "）",
      bodyEl: body,
      footerEl: closeBtn,
      closeOnBackdrop: false
    });
    closeBtn.addEventListener("click", close);
    renderList();
  }

  /**
   * 渲染「监控群快发」高频面板：
   * - 按发报类型动态切换相关输入项（清障/故障车/事故分离车牌与车型）
   * - 支持协同单位多选（粤运拯救/高速交警/养护/120/消防），勾选粤运拯救自动展开本中队拯救车牌快选
   * - 支持用户自定义话术模板（占位符自动替换，持久化至 luzheng_monitor_templates_v1）
   */
  function makeMonitorButton(label, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm btn-outline";
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  function monitorTimeField(label, date, onChange) {
    const row = document.createElement("div");
    row.className = "qr-monitor-time";
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "numeric";
    input.className = "form-control";
    input.placeholder = "HH:mm";
    input.setAttribute("aria-label", label);
    const hint = document.createElement("small");
    hint.className = "qr-monitor-error";
    App.NumericInputs.bindTimeField(input, { baseDate: date, hintEl: hint });
    let composing = false;
    input.addEventListener("compositionstart", () => { composing = true; });
    input.addEventListener("compositionend", () => { composing = false; onChange(); });
    input.addEventListener("change", onChange);
    row.appendChild(input);
    row.appendChild(makeMonitorButton("此刻", function () {
      if (composing) return;
      input.value = nowHHMM();
      hint.textContent = "";
      onChange();
    }));
    const group = App.UI.createFormGroup(label, row);
    group.appendChild(hint);
    return { wrap: group, input: input, composing: () => composing };
  }

  function renderMonitorGroupPanel(host, shift, dirs, pre, responseActions) {
    const activePatrolCtx = App.PatrolRouteUI && typeof App.PatrolRouteUI.deriveCurrentPatrolContext === "function"
      ? App.PatrolRouteUI.deriveCurrentPatrolContext()
      : null;
    const inheritedDir = (!pre || !pre.direction) && activePatrolCtx && activePatrolCtx.currentDirection
      ? (dirs.find(function (d) { return d.indexOf(activePatrolCtx.currentDirection.replace("方向", "")) !== -1; }) || "")
      : "";
    let dirVal = (pre && pre.direction && dirs.indexOf(pre.direction) !== -1)
      ? pre.direction
      : (inheritedDir || dirs[0] || "广州方向");
    let defaultPosition = "";
    const selectedPositions = new Set();
    let customPosition = "";
    let sendType = (pre && pre.sendType) || "obstacle"; // "obstacle" | "brokenVehicle" | "accidentInit" | "accidentEnd" | "pedestrian" | "parking" | "bridge"
    let qtyVal = 1;
    let manualEdited = false;
    let acknowledged;
    let undo;
    let manualLaneCount = false;
    let monitorEventId = pre.existingIssue && pre.existingIssue.id || "";
    const timelineState = new Map();
    const timelineRows = new Map();
    let activeTplId = ""; // "" 表示内置默认话术

    // 细分状态：车牌/车型/故障原因/人员/协同单位/拯救车牌/处置方式/事故伤亡路产
    let vehicleTypeVal = "小型轿车";
    let faultReasonVal = "机械故障";
    let peopleStatusVal = "司乘人员已在护栏外";
    let disposalVal = "路政已清理完毕";
    let accidentImpactVal = "无人员伤亡，有路产损坏";
    let bridgeStatusVal = "桥面及附属设施正常";
    let rescuePlates = splitMonitorPlates(loadLastRescuePlate());
    let selectedUnits = new Set(); // "粤运拯救" | "高速交警" | "养护单位" | "120" | "消防"

    const sqCfg = App.Storage && typeof App.Storage.loadSquadSettings === "function" ? App.Storage.loadSquadSettings() : {};
    const rescueMap = sqCfg.rescueVehiclesBySquad || {};
    const rescueList = rescueMap[sqCfg.squadName] || resolveConfiguredRescueList(rescueMap, sqCfg.squadName) ||
      resolveConfiguredRescueList(RESCUE_VEHICLES_BY_SQUAD, sqCfg.squadName);
    const rescueCandidates = splitMonitorPlates(rescueList && rescueList.plates);
    let laneControl = normalizeLaneControl(null, defaultMonitorLaneCount(sqCfg, pre.stake));

    function resolveConfiguredRescueList(map, squadName) {
      const name = String(squadName || "").trim();
      const match = Object.keys(map).find(key => key && name.includes(key));
      return match ? map[match] : null;
    }

    const laneScope = App.ProjectConfig && App.ProjectConfig.getScopeFilter ? App.ProjectConfig.getScopeFilter() : null;
    function readLaneOrder() {
      const db = App.CustomDB;
      const names = db && db.getDutyQuickSetting ? db.getDutyQuickSetting("lanes", laneScope) : Object.values(LANE_NAMES);
      const ids = new Set();
      const order = names.map(label => {
        const option = laneOption(label);
        if (ids.has(option.id)) option.id = label;
        ids.add(option.id);
        return option;
      });
      const entries = db && db.getDutyLaneEntries ? db.getDutyLaneEntries(laneScope) : [];
      if (entries.some(row => row.enabled) && entries.some(row => row.label === "主线全封闭" && !row.enabled)) {
        order.push({ id: "full", label: "主线全封闭", disabled: true });
      }
      return order;
    }
    let laneOrder = readLaneOrder();
    laneControl = normalizeLaneControl(laneControl, undefined, laneOrder);
    const DEBRIS_ITEMS = App.CustomDB ? App.CustomDB.getList("debrisItems") : ["铁块", "轮胎皮", "木方", "纸箱", "塑料袋", "水马", "锥桶", "散落物"];
    const VEHICLE_TYPES = App.CustomDB ? App.CustomDB.getList("vehicleTypes") : ["小型轿车", "小型普通客车", "大型客车", "轻型货车", "重型半挂车"];
    const BRIDGE_ITEMS = ["大桥", "中桥", "小桥", "高架桥", "涵洞", "通道"];
    const FAULT_REASONS = App.CustomDB ? App.CustomDB.getList("faultReasons") : ["机械故障", "爆胎", "没油/没电", "水温过高", "其他故障"];
    const PEOPLE_OPTIONS = ["司乘人员已在护栏外", "车内无人员", "现场暂无人员滞留"];
    const UNIT_OPTIONS = App.CustomDB ? App.CustomDB.getList("coopUnits") : ["粤运拯救", "高速交警", "养护单位", "120", "消防"];
    const DISPOSAL_BY_TYPE = {
      obstacle: App.CustomDB ? App.CustomDB.getList("disposalObstacle") : ["路政已清理完毕", "通知养护清理", "协同拯救协助清理", "已临时移至护栏外"],
      brokenVehicle: App.CustomDB ? App.CustomDB.getList("disposalBroken") : ["现场围蔽警戒", "司机自修暂不拖车", "已自行驶离", "已由拯救拖离现场"]
    };
    const ACCIDENT_IMPACTS = [
      "无人员伤亡，无路产损坏",
      "无人员伤亡，有路产损坏",
      "有人员受伤，已通知120"
    ];
    const BRIDGE_STATUSES = [
      "桥面及附属设施正常",
      "桥下空间完好无堆积",
      "发现异常/隐患待跟进"
    ];

    const REPAIR_ITEMS = ["编织网受损", "护栏受损", "路面坑槽", "标志牌受损"];
    const PRESET_TYPE_MAP = {
      obstacle: { key: "obstacle", label: "清障", defaultItem: "铁块", defaultPos: "中分带", defaultUnits: [], defaultDisposal: "路政已清理完毕", unit: "处", statDesc: "处理路面障碍物 +N（含路段统计）" },
      diseaseRepair: { key: "diseaseRepair", label: "报修", defaultItem: "护栏板", defaultPos: "慢车道", defaultUnits: ["养护单位"], defaultDisposal: "已登记报修并做好安全警示", unit: "处", statDesc: "报修缺陷 +1（同步至事件跟踪）" },
      accidentInit: { key: "accidentInit", label: "事故", defaultItem: "小型轿车", defaultPos: "第三车道与紧急停车带", defaultUnits: ["粤运拯救", "高速交警"], defaultDisposal: "", unit: "宗", statDesc: "同步事件跟踪（含日报时效记录）" },
      accidentEnd: { key: "accidentEnd", label: "事故解封", defaultItem: "小型轿车", defaultPos: "第三车道与紧急停车带", defaultUnits: ["粤运拯救"], defaultDisposal: "", unit: "", statDesc: "仅复制终报解封话术，不重复加事故数" },
      brokenVehicle: { key: "brokenVehicle", label: "故障车警戒", defaultItem: "小型轿车", defaultPos: "紧急停车带", defaultUnits: ["粤运拯救"], defaultDisposal: "现场围蔽警戒", unit: "辆", statDesc: "帮助救障车 +N 次" },
      pedestrian: { key: "pedestrian", label: "劝离行人", defaultItem: "行人", defaultPos: "紧急停车带", defaultUnits: [], defaultDisposal: "", unit: "名", statDesc: "劝离行人 +N 人 / +1 次" },
      parking: { key: "parking", label: "劝离违停", defaultItem: "违停车辆", defaultPos: "紧急停车带", defaultUnits: [], defaultDisposal: "", unit: "辆", statDesc: "劝离路肩停放车辆 +N 辆" },
      bridge: { key: "bridge", label: "检查桥涵", defaultItem: "大桥", defaultPos: "", defaultUnits: [], defaultDisposal: "", unit: "次", statDesc: "检查桥涵 +N 次（含桥涵统计）" }
    };

    function mapCustomLabelToSendType(rawLabel, idx) {
      const lbl = String(rawLabel || "").trim();
      let base;
      if (/清障|障碍|抛洒/.test(lbl)) base = PRESET_TYPE_MAP.obstacle;
      else if (/报修|缺陷|病害|设施/.test(lbl)) base = PRESET_TYPE_MAP.diseaseRepair;
      else if (/解封|终报/.test(lbl)) base = PRESET_TYPE_MAP.accidentEnd;
      else if (/事故/.test(lbl)) base = PRESET_TYPE_MAP.accidentInit;
      else if (/故障/.test(lbl)) base = PRESET_TYPE_MAP.brokenVehicle;
      else if (/行人/.test(lbl)) base = PRESET_TYPE_MAP.pedestrian;
      else if (/违停|路肩/.test(lbl)) base = PRESET_TYPE_MAP.parking;
      else if (/桥|涵/.test(lbl)) base = PRESET_TYPE_MAP.bridge;
      else {
        return {
          key: "custom_" + idx,
          label: lbl,
          defaultItem: lbl,
          defaultPos: "",
          defaultUnits: [],
          defaultDisposal: "",
          unit: "次",
          statDesc: "自定义类型（仅复制发群，可配置专属话术）"
        };
      }
      return Object.assign({}, base, { label: lbl });
    }

    function buildSendTypesFromCustomDB() {
      const customList = (App.CustomDB && typeof App.CustomDB.getList === "function")
        ? App.CustomDB.getList("monitorSendTypes")
        : [];
      const labels = Array.isArray(customList) && customList.length > 0
        ? customList.map(function (x) { return String(x || "").trim(); }).filter(Boolean)
        : ["清障", "报修", "事故"];
      const seenKeys = new Set();
      return labels.map(function (lbl, idx) {
        const mapped = mapCustomLabelToSendType(lbl, idx);
        if (seenKeys.has(mapped.key)) {
          return Object.assign({}, mapped, { key: mapped.key + "_" + idx });
        }
        seenKeys.add(mapped.key);
        return mapped;
      });
    }

    let SEND_TYPES = buildSendTypesFromCustomDB();

    // 1. 发报类型胶囊
    const sendTypeRow = document.createElement("div");
    sendTypeRow.className = "chip-scroll-x";
    host.appendChild(App.UI.createFormGroup("监控群发报类型", sendTypeRow));

    // 2. 方向 + 时间（带一键「此刻」）
    const dirChipRow = document.createElement("div");
    dirChipRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    const timeRowWrap = document.createElement("div");
    timeRowWrap.style.cssText = "display:flex;gap:6px;align-items:center;";
    const timeIn = document.createElement("input");
    timeIn.type = "text";
    timeIn.inputMode = "numeric";
    timeIn.setAttribute("aria-label", "发报时间");
    App.NumericInputs.bindTimeField(timeIn, { baseDate: shift.shiftDate });
    timeIn.className = "form-control";
    timeIn.style.flex = "1";
    timeIn.value = nowHHMM();
    const nowTimeBtn = document.createElement("button");
    nowTimeBtn.type = "button";
    nowTimeBtn.className = "btn btn-sm btn-outline";
    nowTimeBtn.style.cssText = "white-space:nowrap;flex-shrink:0;min-height:44px;padding:0 12px;";
    nowTimeBtn.textContent = "此刻";
    nowTimeBtn.addEventListener("click", function () {
      timeIn.value = nowHHMM();
      refreshMonitorText();
    });
    timeRowWrap.appendChild(timeIn);
    timeRowWrap.appendChild(nowTimeBtn);
    const rowTop = document.createElement("div");
    rowTop.className = "qr-monitor-two";
    rowTop.appendChild(App.UI.createFormGroup("行驶方向", dirChipRow));
    rowTop.appendChild(App.UI.createFormGroup("时间", timeRowWrap));
    host.appendChild(rowTop);

    // 3. 桩号（纯数字简输）
    const stakeIn = document.createElement("input");
    stakeIn.type = "text";
    stakeIn.className = "form-control";
    stakeIn.setAttribute("autocomplete", "off");
    stakeIn.setAttribute("autocorrect", "off");
    stakeIn.setAttribute("spellcheck", "false");
    stakeIn.enterKeyHint = "next";
    stakeIn.placeholder = "输 688 或 26688 自动补全 K2668+800";
    stakeIn.value = (pre && pre.stake) || "";
    const lmHint = document.createElement("div");
    lmHint.className = "qr-lm-hint";
    const legGuardHint = document.createElement("span");
    legGuardHint.className = "stake-leg-hint";
    const stakeGroup = App.UI.createFormGroup("桩号（纯数字简输，免敲 K 与 +）", stakeIn);
    stakeGroup.appendChild(lmHint);
    stakeGroup.appendChild(legGuardHint);
    host.appendChild(stakeGroup);
    if (App.PatrolRouteUI && typeof App.PatrolRouteUI.bindInlineStakeLegGuard === "function") {
      App.PatrolRouteUI.bindInlineStakeLegGuard(stakeIn, legGuardHint, function () { return dirVal; });
    }

    // 4. 车道 / 位置胶囊
    const posChipRow = document.createElement("div");
    posChipRow.className = "qr-lane-options";
    const managePositions = typeof App.CustomDB?.openDutyPositionManager === "function"
      ? makeMonitorButton("管理位置词库", () => App.CustomDB.openDutyPositionManager(laneScope)) : null;
    if (managePositions) managePositions.className = "btn btn-sm btn-ghost-subtle qr-monitor-library";
    const positionGroup = App.UI.createFormGroup("车道 / 位置", posChipRow, { rightEl: managePositions });
    positionGroup.setAttribute("data-monitor-position", "");
    const positionRow = document.createElement("div");
    positionRow.className = "qr-custom-position";
    const positionInput = document.createElement("input");
    positionInput.type = "text";
    positionInput.className = "form-control";
    positionInput.maxLength = 60;
    positionInput.placeholder = "自定义位置（如中分带、路肩边坡）";
    positionInput.setAttribute("aria-label", "自定义位置");
    const savePosition = makeMonitorButton("存为常用", function () {
      const word = customPosition.trim();
      if (!word || !App.CustomDB?.addDutyPosition?.(word, laneScope)) {
        App.UI.showToast("位置保存失败，请检查词库或当前配置", "error");
        return;
      }
      selectPosition(word);
      customPosition = "";
      positionInput.value = "";
      savePosition.disabled = true;
      paintPositions();
      refreshMonitorText();
    });
    savePosition.disabled = true;
    positionRow.append(positionInput, savePosition);
    positionGroup.appendChild(positionRow);
    host.appendChild(positionGroup);

    // 5A. 清障 / 行人 / 违停 / 桥涵 专属区（物品名称 + 对应类型胶囊 + 数量）
    const simpleWrap = document.createElement("div");
    simpleWrap.className = "section-stack";
    const itemChipRow = document.createElement("div");
    itemChipRow.className = "chip-scroll-x";
    const itemIn = document.createElement("input");
    itemIn.type = "text";
    itemIn.className = "form-control";
    itemIn.value = "铁块";
    itemIn.placeholder = "输入物品/桥涵名称";
    const qtyRow = document.createElement("div");
    qtyRow.className = "qr-monitor-qty";
    const qtyPresets = document.createElement("div");
    qtyPresets.className = "qr-monitor-qty-presets";
    [1, 2, 3].forEach(function (n) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-qty", String(n));
      b.className = "btn btn-sm";
      b.textContent = String(n);
      b.addEventListener("click", function () {
        counter.setValue(n);
      });
      qtyPresets.appendChild(b);
    });
    const qtyNumIn = document.createElement("input");
    qtyNumIn.className = "form-control";
    qtyNumIn.value = "1";
    const customQty = document.createElement("label");
    customQty.className = "qr-monitor-qty-custom";
    qtyNumIn.setAttribute("aria-label", "自填数量");
    customQty.append("自填", qtyNumIn);
    qtyRow.append(qtyPresets, customQty);
    const counter = App.NumericInputs.bindCounterField(qtyNumIn, null, null, { onChange: function (count) {
      if (count < 1) qtyNumIn.value = "1";
      updateQty(count);
    } });
    bindImeSafePlateInputEvent(qtyNumIn, () => updateQty(counter.getValue()));
    function updateQty(count) {
      qtyVal = Math.max(1, count);
      paintQtyPresets();
      refreshMonitorText();
    }
    const itemQtyGrid = document.createElement("div");
    itemQtyGrid.className = "form-row-2";
    itemQtyGrid.appendChild(App.UI.createFormGroup("名称 / 物品", itemIn));
    itemQtyGrid.appendChild(App.UI.createFormGroup("数量", qtyRow));
    const bridgeStatusRow = document.createElement("div");
    bridgeStatusRow.className = "chip-scroll-x";
    const bridgeStatusGroup = App.UI.createFormGroup("检查结论", bridgeStatusRow);
    simpleWrap.appendChild(itemChipRow);
    simpleWrap.appendChild(itemQtyGrid);
    simpleWrap.appendChild(bridgeStatusGroup);
    host.appendChild(simpleWrap);

    // 5B. 故障车 / 事故 专属区（车牌与车型分离！）
    const vehicleWrap = document.createElement("div");
    vehicleWrap.className = "section-stack";
    const plateIn = document.createElement("input");
    plateIn.type = "text";
    plateIn.inputMode = "text";
    plateIn.className = "form-control";
    plateIn.setAttribute("autocomplete", "off");
    plateIn.setAttribute("autocorrect", "off");
    plateIn.setAttribute("spellcheck", "false");
    plateIn.placeholder = "如：粤ADH3875（选填）";
    const peopleCountIn = document.createElement("input");
    peopleCountIn.type = "number";
    peopleCountIn.inputMode = "numeric";
    peopleCountIn.min = "0";
    peopleCountIn.step = "1";
    peopleCountIn.className = "form-control";
    peopleCountIn.placeholder = "选填，如：17";
    const vehRowTop = document.createElement("div");
    vehRowTop.className = "form-row-2";
    vehRowTop.appendChild(App.UI.createFormGroup("涉事车牌（自动大写）", plateIn));
    const peopleCountFg = App.UI.createFormGroup("司乘人数（选填）", peopleCountIn);
    vehRowTop.appendChild(peopleCountFg);
    const vehTypeRow = document.createElement("div");
    vehTypeRow.className = "chip-scroll-x";
    vehicleWrap.appendChild(vehRowTop);
    vehicleWrap.appendChild(App.UI.createFormGroup("车型", vehTypeRow));

    const faultRow = document.createElement("div");
    faultRow.className = "chip-scroll-x";
    const faultGroup = App.UI.createFormGroup("故障原因", faultRow);
    const peopleStatusRow = document.createElement("div");
    peopleStatusRow.className = "chip-scroll-x";
    const peopleStatusGroup = App.UI.createFormGroup("人员状态", peopleStatusRow);
    const accImpactRow = document.createElement("div");
    accImpactRow.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";
    const accImpactGroup = App.UI.createFormGroup("伤亡与路产情况", accImpactRow);
    vehicleWrap.appendChild(faultGroup);
    vehicleWrap.appendChild(peopleStatusGroup);
    vehicleWrap.appendChild(accImpactGroup);
    host.appendChild(vehicleWrap);

    // 6. 处置方式胶囊（清障 / 故障车）
    const disposalRow = document.createElement("div");
    disposalRow.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";
    const disposalGroup = App.UI.createFormGroup("处置情况", disposalRow);
    host.appendChild(disposalGroup);

    const lanePanel = document.createElement("div");
    lanePanel.className = "qr-monitor-block";
    lanePanel.setAttribute("data-monitor-lanes", "");
    lanePanel.addEventListener("dutylaneschange", refreshLaneLibrary);
    const manageLanes = typeof App.CustomDB?.openDutyLaneManager === "function" && laneScope &&
        ["orgId", "projectId", "squadId"].every(key => laneScope[key])
      ? makeMonitorButton("管理车道词库", () => App.CustomDB.openDutyLaneManager(laneScope)) : null;
    if (manageLanes) manageLanes.className = "btn btn-sm btn-ghost-subtle qr-monitor-library";
    const laneGroup = App.UI.createFormGroup("封闭车道 / 可通行车道", lanePanel, { rightEl: manageLanes });
    const repairDetails = document.createElement("details");
    repairDetails.className = "qr-monitor-repair-options";
    repairDetails.hidden = true;
    const repairSummary = document.createElement("summary");
    repairSummary.textContent = "占道管控与时效记录（可选）";
    repairDetails.appendChild(repairSummary);
    host.append(repairDetails, laneGroup);

    // 7. 联动单位与各自时效。已挂载的时间输入始终复用。
    const unitRow = document.createElement("div");
    unitRow.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";
    const unitGroup = App.UI.createFormGroup("协同 / 联动单位（可多选）", unitRow);
    const rescueChipRow = document.createElement("div");
    rescueChipRow.className = "qr-monitor-wrap";
    rescueChipRow.style.marginBottom = "6px";
    const rescuePlateIn = document.createElement("input");
    rescuePlateIn.type = "text";
    rescuePlateIn.inputMode = "text";
    rescuePlateIn.className = "form-control";
    rescuePlateIn.setAttribute("autocomplete", "off");
    rescuePlateIn.setAttribute("autocorrect", "off");
    rescuePlateIn.setAttribute("spellcheck", "false");
    rescuePlateIn.placeholder = "多台车牌可用顿号、逗号或空格分隔";
    rescuePlateIn.setAttribute("aria-label", "联动车牌");
    const timelines = document.createElement("div");
    timelines.className = "qr-monitor-block";
    unitGroup.appendChild(timelines);
    host.appendChild(unitGroup);

    // 8. 自定义话术模板栏 + 预览文本框
    const tplHeader = document.createElement("div");
    tplHeader.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;";
    const tplTitle = document.createElement("span");
    tplTitle.style.cssText = "font-size:12px;font-weight:700;color:var(--text-sub);";
    tplTitle.textContent = "话术模板（点选切换）";
    const tplOpsWrap = document.createElement("div");
    tplOpsWrap.className = "qr-monitor-wrap";
    if (!pre.mobileIncident && App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
      const manageDbTagsBtn = document.createElement("button");
      manageDbTagsBtn.type = "button";
      manageDbTagsBtn.className = "btn btn-sm btn-ghost-subtle";
      manageDbTagsBtn.style.cssText = "min-height:34px;padding:0 9px;font-size:12.5px;white-space:nowrap;";
      manageDbTagsBtn.textContent = "管理标签";
      manageDbTagsBtn.addEventListener("click", function () {
        App.CustomDB.openManagerModal({ initialGroup: "monitor" });
      });
      tplOpsWrap.appendChild(manageDbTagsBtn);
    }
    const manageTplBtn = document.createElement("button");
    manageTplBtn.type = "button";
    manageTplBtn.className = "btn btn-sm btn-ghost-subtle";
    manageTplBtn.style.cssText = "min-height:34px;padding:0 10px;font-size:12.5px;color:var(--primary,#1D4ED8);white-space:nowrap;";
    manageTplBtn.textContent = "+ 自定义模板";
    if (!pre.mobileIncident) tplOpsWrap.appendChild(manageTplBtn);
    tplHeader.appendChild(tplTitle);
    tplHeader.appendChild(tplOpsWrap);

    const tplChipRow = document.createElement("div");
    tplChipRow.className = "chip-scroll-x";
    tplChipRow.style.marginBottom = "6px";

    const msgTa = document.createElement("textarea");
    msgTa.className = "form-control qr-monitor-message";
    msgTa.rows = 4;
    msgTa.setAttribute("aria-label", "快发正文");
    let bodyComposing = false;
    msgTa.addEventListener("compositionstart", () => { bodyComposing = true; manualEdited = true; });
    msgTa.addEventListener("compositionend", () => { bodyComposing = false; paintBodyGuard(); });
    msgTa.addEventListener("input", function () {
      manualEdited = true;
      paintBodyGuard();
    });
    msgTa.addEventListener("blur", refreshMonitorText);
    const statHintBar = document.createElement("div");
    statHintBar.style.cssText = "font-size:12px;color:var(--primary,#1D4ED8);font-weight:600;margin-top:4px;";

    const snippets = document.createElement("div");
    snippets.className = "qr-monitor-wrap";
    let repairUi;
    function renderTypeSpecificControls(isRepair) {
      if (repairUi === isRepair) return;
      repairUi = isRepair;
      itemChipRow.classList.toggle("qr-monitor-repair-items", isRepair);
      if (isRepair) itemQtyGrid.after(itemChipRow);
      else itemQtyGrid.before(itemChipRow);
      // 折叠区复用原控件，保留已录入的车道和日报时效。
      repairDetails.hidden = !isRepair;
      if (isRepair) repairDetails.appendChild(laneGroup);
      else {
        repairDetails.open = false;
        repairDetails.after(laneGroup);
      }
      responseActions.placeTimingBox(isRepair ? repairDetails : null);
      const phrases = isRepair
        ? ["已做好安全警示", "已通知养护跟进", "暂不影响正常通行", "已拍照登记"]
        : ["车辆已拖离现场", "伤者已送医", "现场清理完毕", "移交交警跟进", "后方缓行约_公里"];
      snippets.replaceChildren(...phrases.map(text =>
        makeMonitorButton(text, () => appendLines([toChineseTime(nowHHMM()) + text + "。"]))));
    }
    const guardRow = document.createElement("div");
    guardRow.className = "qr-monitor-wrap";
    const guardStatus = document.createElement("small");
    guardStatus.className = "text-muted";
    guardStatus.setAttribute("aria-live", "polite");
    const appendChange = makeMonitorButton("追加变动到末尾", appendChangedFields);
    const regenerate = makeMonitorButton("按上方重新生成", function () {
      if (bodyComposing) return;
      undo = { text: msgTa.value, manual: manualEdited, acknowledged: acknowledged };
      manualEdited = false;
      refreshMonitorText();
    });
    const undoButton = makeMonitorButton("撤销", function () {
      if (!undo || bodyComposing) return;
      msgTa.value = undo.text;
      manualEdited = undo.manual;
      acknowledged = undo.acknowledged;
      undo = null;
      paintBodyGuard();
    });
    guardRow.appendChild(appendChange);
    guardRow.appendChild(regenerate);
    guardRow.appendChild(undoButton);

    function paintBodyGuard() {
      guardStatus.textContent = manualEdited ? "正文已手动编辑，表单变动不会覆盖" : "正文随表单自动更新";
      appendChange.disabled = !manualEdited;
      undoButton.disabled = !undo;
    }

    function appendLines(lines) {
      if (bodyComposing || !lines.length) return;
      const current = msgTa.value.trimEnd();
      const unique = Array.from(new Set(lines.filter(line => line && !current.includes(line))));
      if (unique.length) msgTa.value = [current].filter(Boolean).concat(unique).join("\n");
      manualEdited = true;
      paintBodyGuard();
    }

    function timelineSnapshot() {
      return normalizeUnitTimelines(Array.from(selectedUnits).map(function (unit) {
        const row = timelineState.get(unit) || {};
        return { unit, plates: unit === "粤运拯救" ? rescuePlates : row.plates,
          arrivedAt: row.arrivedAt, departedAt: row.departedAt };
      }));
    }

    function paintRescueChips() {
      rescueChipRow.querySelectorAll("button").forEach(function (button) {
        const active = rescuePlates.includes(button.textContent);
        button.classList.toggle("is-dir", active);
        button.setAttribute("aria-pressed", String(active));
      });
    }

    let plateComposing = false;
    rescuePlateIn.addEventListener("compositionstart", () => { plateComposing = true; });
    rescuePlateIn.addEventListener("compositionend", function () { plateComposing = false; readRescueInput(); });
    rescuePlateIn.addEventListener("input", function (event) {
      if (!plateComposing && !event.isComposing) readRescueInput();
    });
    rescuePlateIn.addEventListener("blur", function () {
      if (plateComposing) return;
      readRescueInput();
      rescuePlateIn.value = rescuePlates.join("、");
    });
    function readRescueInput() {
      rescuePlates = splitMonitorPlates(rescuePlateIn.value);
      paintRescueChips();
      refreshMonitorText();
    }
    rescueCandidates.forEach(function (plate) {
      const chip = makeMonitorButton(plate, function () {
        if (plateComposing) return;
        rescuePlates = rescuePlates.includes(plate)
          ? rescuePlates.filter(value => value !== plate)
          : rescuePlates.concat(plate);
        rescuePlateIn.value = rescuePlates.join("、");
        paintRescueChips();
        refreshMonitorText();
      });
      chip.className = "quick-tag-btn";
      rescueChipRow.appendChild(chip);
    });

    function ensureTimelineRow(unit) {
      if (timelineRows.has(unit)) return timelineRows.get(unit);
      const row = document.createElement("div");
      row.className = "qr-monitor-unit";
      const title = document.createElement("strong");
      title.textContent = unit;
      row.appendChild(title);
      const grid = document.createElement("div");
      grid.className = "qr-monitor-two";
      const arrival = monitorTimeField(unit + "到场", shift.shiftDate, changed);
      const departure = monitorTimeField(unit + "离开（选填）", shift.shiftDate, changed);
      const initial = timelineState.get(unit) || {};
      arrival.input.value = initial.arrivedAt || "";
      departure.input.value = initial.departedAt || "";
      grid.appendChild(arrival.wrap);
      grid.appendChild(departure.wrap);
      row.appendChild(grid);
      function changed() {
        if (arrival.composing() || departure.composing()) return;
        const previous = timelineState.get(unit) || {};
        timelineState.set(unit, Object.assign({}, previous, {
          arrivedAt: normalizeMonitorTime(arrival.input.value), departedAt: normalizeMonitorTime(departure.input.value)
        }));
        refreshMonitorText();
      }
      row.appendChild(makeMonitorButton("+ 追加", function () {
        if (arrival.composing() || departure.composing()) return;
        changed();
        const selected = timelineSnapshot().find(item => item.unit === unit);
        const lines = selected ? describeUnitTimes(selected) : [];
        if (!lines.length) App.UI.showToast("请先填写有效的到场或离开时间", "warning");
        else appendLines(lines);
      }));
      if (unit === "粤运拯救") {
        if (rescueCandidates.length) row.appendChild(rescueChipRow);
        row.appendChild(rescuePlateIn);
      }
      timelineRows.set(unit, { row, arrival, departure });
      timelines.appendChild(row);
      return timelineRows.get(unit);
    }

    function paintTimelines() {
      selectedUnits.forEach(ensureTimelineRow);
      timelineRows.forEach(({ row }, unit) => { row.hidden = !selectedUnits.has(unit); });
      paintRescueChips();
    }

    function refreshLaneLibrary() {
      const next = readLaneOrder();
      if (JSON.stringify(next) === JSON.stringify(laneOrder)) {
        paintPositions();
        refreshMonitorText();
        return;
      }
      laneOrder = next;
      setLanes({}, false);
    }

    function setLanes(patch, derive) {
      laneControl = normalizeLaneControl(Object.assign({}, laneControl, patch,
        derive ? { passableLanes: undefined } : {}), undefined, laneOrder);
      paintLanes();
      paintPositions();
      refreshMonitorText();
    }

    function paintLaneButton(button, active, disabled = false) {
      button.classList.add("qr-lane-choice");
      button.addEventListener("mousedown", event => {
        if (document.activeElement === msgTa) event.preventDefault();
      });
      button.classList.toggle("active", active);
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
      button.disabled = Boolean(disabled);
    }

    function paintLanes() {
      lanePanel.textContent = "";
      function group(title, choices) {
        const holder = document.createElement("div");
        holder.className = "qr-lane-options";
        choices.forEach(function ([name, active, action, disabled]) {
          const option = makeMonitorButton(name, action);
          paintLaneButton(option, active, disabled);
          holder.appendChild(option);
        });
        lanePanel.appendChild(App.UI.createFormGroup(title, holder));
      }
      group("车道数", [3, 4].map(n => [n + "车道", n === laneControl.laneCount, function () {
        manualLaneCount = true;
        setLanes({ laneCount: n }, true);
      }]));
      group("管控模式", [["占道管控", laneControl.mode === "control", () => setLanes({ mode: "control" })],
        ["已解封恢复", laneControl.mode === "reopened", function () {
          responseActions.prefillRecovery();
          setLanes({ mode: "reopened" });
        }]]);
      const available = availableLaneOptions(laneOrder, laneControl.laneCount);
      const full = ["主线全封闭", laneControl.fullClosure, () => setLanes({ fullClosure: !laneControl.fullClosure }, true)];
      const closed = available.map(({ id: lane, label }) => lane === "full" ? full : [
        label, laneControl.closedLanes.includes(lane), function () {
          const next = laneControl.closedLanes.includes(lane)
            ? laneControl.closedLanes.filter(value => value !== lane) : laneControl.closedLanes.concat(lane);
          setLanes({ closedLanes: next, fullClosure: false }, true);
        }
      ]);
      if (!laneOrder.some(option => option.id === "full")) closed.push(full);
      group("封闭 / 占用车道", closed);
      if (laneControl.mode === "control") {
        group("可通行车道", available.filter(option => option.id !== "full").map(({ id: lane, label }) => [
          label, laneControl.passableLanes.includes(lane), function () {
            setLanes({ passableLanes: laneControl.passableLanes.includes(lane)
              ? laneControl.passableLanes.filter(value => value !== lane) : laneControl.passableLanes.concat(lane) });
          }, laneControl.fullClosure || laneControl.closedLanes.includes(lane)
        ]));
      }
    }

    const previewWrap = document.createElement("div");
    previewWrap.className = "form-group";
    previewWrap.appendChild(tplHeader);
    previewWrap.appendChild(tplChipRow);
    previewWrap.appendChild(App.UI.createFormGroup("常用处置节点", snippets));
    previewWrap.appendChild(msgTa);
    previewWrap.appendChild(guardStatus);
    previewWrap.appendChild(guardRow);
    previewWrap.appendChild(statHintBar);
    host.appendChild(previewWrap);

    // 9. 最近发群历史（可重发复制、故障车/事故初报可一键「转终报」续发！）
    const histDetails = document.createElement("details");
    histDetails.className = "issue-collapse-filter";
    const histSummary = document.createElement("summary");
    const histListWrap = document.createElement("div");
    histListWrap.className = "section-stack";
    histListWrap.style.marginTop = "8px";
    histDetails.appendChild(histSummary);
    histDetails.appendChild(histListWrap);
    if (!pre.mobileIncident) host.appendChild(histDetails);

    function renderSendHistory() {
      const project = App.ProjectConfig;
      const scope = project && project.getScopeFilter ? project.getScopeFilter() : null;
      const list = loadMonitorSendHistory().filter(item => item && !App.PiiGuard?.isSandboxPii(item) && (!scope || !project.matchesScope || project.matchesScope(item, scope)));
      histSummary.textContent = "最近发群历史（" + list.length + " 条 · 支持重发/转终报）";
      histDetails.style.display = list.length > 0 ? "" : "none";
      histListWrap.textContent = "";
      list.slice(0, 8).forEach(function (it) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.cssText = "padding:10px 12px;font-size:13px;";
        const txt = document.createElement("div");
        txt.style.cssText = "line-height:1.55;color:var(--text-main);margin-bottom:8px;word-break:break-word;";
        txt.textContent = "[" + (it.sentAt || "") + " " + (it.label || "") + "] " + (it.text || "");
        const ops = document.createElement("div");
        ops.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";
        const recopyBtn = document.createElement("button");
        recopyBtn.type = "button";
        recopyBtn.className = "btn btn-sm btn-outline";
        recopyBtn.style.cssText = "min-height:34px;padding:0 11px;font-size:12.5px;";
        recopyBtn.textContent = "重发复制";
        recopyBtn.addEventListener("click", function () {
          if (it.monitorState) {
            responseActions.restore(it.reportTiming);
            restore(Object.assign({}, it.monitorState, { text: it.text, isManualEdited: true, acknowledged: null, undo: null }), false);
          } else restore(it, false);
          App.Utils.copyText(it.text || "").then(function (ok) {
            App.UI.showToast(ok ? "已重新复制该条发群话术" : "复制失败", ok ? "success" : "warning");
          });
        });
        ops.appendChild(recopyBtn);
        if (it.sendType === "brokenVehicle" || it.sendType === "accidentInit" ||
            (it.laneControl && it.laneControl.mode === "control" && describeLaneControl(normalizeLaneControl(it.laneControl)))) {
          const endBtn = document.createElement("button");
          endBtn.type = "button";
          endBtn.className = "btn btn-sm btn-primary";
          endBtn.style.cssText = "min-height:34px;padding:0 11px;font-size:12.5px;";
          endBtn.textContent = "一键转终报";
          endBtn.addEventListener("click", function () {
            if (!it.monitorState) { restore(it, false); return; }
            responseActions.restore(it.reportTiming);
            responseActions.prefillRecovery(true);
            restore(it.monitorState, true);
            App.UI.showToast("已带入原事件并切换至已解封恢复", "success");
          });
          ops.appendChild(endBtn);
        }
        card.appendChild(txt);
        card.appendChild(ops);
        histListWrap.appendChild(card);
      });
    }

    function getActiveMeta() {
      const s = SEND_TYPES.find(function (x) { return x.key === sendType; }) || SEND_TYPES[0];
      const baseKey = String(s.key || "");
      const cat = (baseKey.indexOf("accident") === 0 || baseKey.indexOf("diseaseRepair") === 0 || baseKey.indexOf("custom_") === 0) ? "none" : baseKey;
      return { category: cat, unit: s.unit, statDesc: s.statDesc, isTrack: false, label: s.label };
    }

    function getTemplateVars() {
      const tCn = toChineseTime(normalizeMonitorTime(timeIn.value) || nowHHMM());
      const rawStake = stakeIn.value.trim();
      const normStake = App.Utils && App.Utils.normalizeQuickStake ? App.Utils.normalizeQuickStake(rawStake) : rawStake;
      const unitsArr = Array.from(selectedUnits);
      const rPlate = rescuePlates.join("、");
      const unitsText = unitsArr.map(function (u) {
        return (u === "粤运拯救" && rPlate) ? ("粤运拯救（" + rPlate + "）") : u;
      }).join("、");
      const pCount = peopleCountIn.value.trim();
      const peopleText = (pCount && Number(pCount) > 0 ? "司乘共" + pCount + "人，" : "") + peopleStatusVal;
      const cleanPlate = normalizePlateInput(plateIn.value);
      return {
        时间: tCn,
        方向: dirVal,
        桩号: normStake || "相关路段",
        车道: positionText() || "紧急停车带",
        车牌: cleanPlate,
        车型: vehicleTypeVal,
        物品: itemIn.value.trim() || "障碍物",
        数量: String(Math.max(1, Number(qtyVal) || 1)),
        原因: faultReasonVal,
        人员: peopleText,
        联动: unitsText,
        拯救车牌: rPlate,
        处置: disposalVal || accidentImpactVal,
        车道管控: describeLaneControl(laneControl)
      };
    }

    function buildMonitorSentence(v) {
      v = v || getTemplateVars();
      // 若用户选中了自定义模板，优先按占位符渲染
      if (activeTplId) {
        const allTpls = loadCustomMonitorTemplates();
        const found = (Array.isArray(allTpls[sendType]) ? allTpls[sendType] : []).find(function (x) { return x.id === activeTplId; });
        if (found && found.content) {
          return fillMonitorTemplate(found.content, v);
        }
      }

      const loc = v.方向 + v.桩号;
      const unitPhrase = v.联动 ? (v.联动 + "在场") : "";

      if (sendType === "obstacle") {
        const position = positionText();
        const posStr = position ? (position.endsWith("处") ? position : position + "处") : "路面";
        if (disposalVal === "通知养护清理") {
          return v.时间 + "巡查至" + loc + "发现" + posStr + v.物品 + v.数量 + "处，已做好安全警示并" + (v.联动 ? "通知" + v.联动 : "通知养护单位") + "前往清理。";
        }
        if (disposalVal === "协同拯救协助清理") {
          return v.时间 + "巡查至" + loc + "发现" + posStr + v.物品 + v.数量 + "处，已协同" + (v.联动 || "粤运拯救") + "清理完毕，道路恢复正常通行。";
        }
        if (disposalVal === "已临时移至护栏外") {
          return v.时间 + "巡查至" + loc + "发现" + posStr + v.物品 + v.数量 + "处，已临时移至护栏外安全区域，道路恢复正常通行。";
        }
        return v.时间 + "巡查至" + loc + "发现并清理" + posStr + v.物品 + v.数量 + "处" + (v.联动 ? "（" + v.联动 + "协同）" : "") + "。";
      }

      if (sendType === "brokenVehicle") {
        const vehDesc = (v.车牌 ? v.车牌 : "") + v.车型;
        if (disposalVal === "司机自修暂不拖车") {
          return v.时间 + "巡查至" + loc + "，发现" + vehDesc + "因" + v.原因 + "停在" + v.车道 + "，" + v.人员 + "，司机正在自行处理故障，暂不需要拖车。";
        }
        if (disposalVal === "已自行驶离") {
          return v.时间 + "巡查至" + loc + "，现场" + vehDesc + "故障已排除并自行驶离，交通恢复正常。";
        }
        if (disposalVal === "已由拯救拖离现场") {
          return v.时间 + "巡查至" + loc + "，现场" + vehDesc + "已由" + (v.联动 || "粤运拯救") + "拖离现场，交通恢复正常。";
        }
        return v.时间 + "巡查至" + loc + "，发现" + vehDesc + "因" + v.原因 + "停在" + v.车道 + "，" + v.人员 + "，" + (unitPhrase ? unitPhrase + "围蔽，" : "") + "当班人员在现场警戒。";
      }

      if (sendType === "accidentInit") {
        const vehDesc = (v.车牌 ? v.车牌 : "") + v.车型;
        return v.时间 + "到达" + loc + "，发现" + vehDesc + "发生交通事故，事故发生后车辆停在" + v.车道 + "，" + accidentImpactVal + (v.车道管控 ? "" : "，现场暂时封闭" + v.车道) + (v.联动 ? "，" + v.联动 + "已在现场处理。" : "。");
      }

      if (sendType === "accidentEnd") {
        const rName = v.拯救车牌 ? ("粤运拯救（" + v.拯救车牌 + "）") : (v.联动 || "粤运拯救");
        return v.时间 + rName + "已将" + loc + (v.车牌 ? v.车牌 : "") + "事故车辆拖离现场" + (v.车道管控 ? "。" : "，现场解封" + v.车道 + "，事故处理完毕，交通恢复正常。");
      }

      if (sendType === "pedestrian") {
        return v.时间 + "巡查至" + loc + positionText() + "发现并安全劝离行人" + v.数量 + "名，现场交通正常。";
      }

      if (sendType === "parking") {
        return v.时间 + "巡查至" + loc + positionText() + "劝离违停车辆" + v.数量 + "辆，现场交通正常。";
      }

      if (sendType.indexOf("diseaseRepair") === 0) {
        const item = v.物品 || "设施";
        const damage = REPAIR_ITEMS.includes(item) ? item : item + "受损";
        return v.时间 + "巡查至" + loc + (v.车道 ? v.车道 : "") + "发现" + damage + (v.处置 ? "，" + v.处置 : "，已登记报修并做好安全警示") + "，请相关单位跟进处治。";
      }

      if (sendType.indexOf("custom_") === 0) {
        const stObj = SEND_TYPES.find(function (x) { return x.key === sendType; });
        const customLbl = (stObj && stObj.label) || "巡查情况";
        return v.时间 + "巡查至" + loc + (v.车道 ? v.车道 : "") + "，" + customLbl + (v.物品 && v.物品 !== customLbl ? "：" + v.物品 : "") + (v.处置 ? "，" + v.处置 : "") + "。";
      }

      const bName = /桥|涵|通道/.test(v.物品) ? v.物品 : "桥涵";
      return v.时间 + "巡查至" + loc + "检查" + bName + v.数量 + "次，" + bridgeStatusVal + "。";
    }

    function applyTypeDefaults(typeKey) {
      const st = SEND_TYPES.find(function (x) { return x.key === typeKey; }) || SEND_TYPES[0];
      sendType = st.key;
      activeTplId = "";
      defaultPosition = st.defaultPos;
      selectedPositions.clear();
      customPosition = "";
      positionInput.value = "";
      savePosition.disabled = true;
      if (st.key === "obstacle" || st.key === "pedestrian" || st.key === "parking" || st.key === "bridge" || st.key.indexOf("diseaseRepair") === 0 || st.key.indexOf("custom_") === 0) {
        itemIn.value = st.defaultItem;
      }
      disposalVal = st.defaultDisposal || "";
      selectedUnits = new Set(st.defaultUnits || []);
    }

    function snapshot() {
      return {
        mode: "monitor", sendType, direction: dirVal, position: positionText(), stake: stakeIn.value,
        positionSelections: Array.from(selectedPositions), customPosition, defaultPosition,
        time: timeIn.value, qty: qtyVal, activeTplId, item: itemIn.value, plate: plateIn.value,
        vehicleType: vehicleTypeVal, faultReason: faultReasonVal, peopleCount: peopleCountIn.value,
        peopleStatus: peopleStatusVal, accidentImpact: accidentImpactVal, disposal: disposalVal, bridgeStatus: bridgeStatusVal,
        rescuePlate: rescuePlates.join("、"), laneControl: normalizeLaneControl(laneControl),
        unitTimelines: timelineSnapshot(), eventId: monitorEventId, manualLaneCount
      };
    }

    function capture() {
      return Object.assign(snapshot(), { text: msgTa.value, isManualEdited: manualEdited, undo: undo, acknowledged: acknowledged });
    }

    function restore(state, terminal) {
      if (!state || !state.laneControl || !Array.isArray(state.unitTimelines)) {
        if (state && typeof state.text === "string") {
          msgTa.value = state.text;
          undo = null;
          manualEdited = true;
          acknowledged = currentPreview().delta;
          paintBodyGuard();
        }
        return;
      }
      const targetType = terminal && /^accident/.test(state.sendType) ? "accidentEnd" : state.sendType;
      if (targetType && !SEND_TYPES.some(t => t.key === targetType) && PRESET_TYPE_MAP[targetType]) SEND_TYPES.push(PRESET_TYPE_MAP[targetType]);
      applyTypeDefaults(targetType);
      if (dirs.includes(state.direction)) dirVal = state.direction;
      if (Array.isArray(state.positionSelections)) {
        state.positionSelections.forEach(selectPosition);
        defaultPosition = state.defaultPosition || "";
        customPosition = typeof state.customPosition === "string" ? state.customPosition : "";
        positionInput.value = customPosition;
        savePosition.disabled = !customPosition;
      } else if (typeof state.position === "string") {
        defaultPosition = "";
        splitPosition(state.position).forEach(selectPosition);
      }
      stakeIn.value = state.stake || "";
      timeIn.value = terminal ? nowHHMM() : normalizeMonitorTime(state.time) || nowHHMM();
      qtyVal = Number(state.qty) || 1;
      qtyNumIn.value = String(qtyVal);
      activeTplId = state.activeTplId || "";
      itemIn.value = state.item || "";
      plateIn.value = state.plate || "";
      vehicleTypeVal = state.vehicleType || vehicleTypeVal;
      faultReasonVal = state.faultReason || faultReasonVal;
      peopleCountIn.value = state.peopleCount || "";
      peopleStatusVal = state.peopleStatus || peopleStatusVal;
      accidentImpactVal = state.accidentImpact === "无人员伤亡，有路产损坏（稍后电话上报）"
        ? "无人员伤亡，有路产损坏" : state.accidentImpact || accidentImpactVal;
      disposalVal = terminal && /^brokenVehicle/.test(sendType) ? "已由拯救拖离现场" : (state.disposal || "");
      bridgeStatusVal = state.bridgeStatus || bridgeStatusVal;
      laneControl = normalizeLaneControl(state.laneControl, undefined, laneOrder);
      manualLaneCount = state.manualLaneCount === true;
      if (terminal) laneControl.mode = "reopened";
      timelineState.clear();
      normalizeUnitTimelines(state.unitTimelines).forEach(row => timelineState.set(row.unit, row));
      selectedUnits = new Set(timelineState.keys());
      rescuePlates = splitMonitorPlates(state.rescuePlate || (timelineState.get("粤运拯救") || {}).plates);
      rescuePlateIn.value = rescuePlates.join("、");
      monitorEventId = state.eventId || "";
      timelineRows.forEach(function (fields, unit) {
        const row = timelineState.get(unit) || {};
        fields.arrival.input.value = row.arrivedAt || "";
        fields.departure.input.value = row.departedAt || "";
      });
      undo = terminal ? null : state.undo || null;
      manualEdited = !terminal && state.isManualEdited !== false;
      if (typeof state.text === "string") msgTa.value = state.text;
      acknowledged = terminal ? null : state.acknowledged || null;
      renderMonitorChips();
      paintLanes();
      refreshMonitorText();
      if (manualEdited && !acknowledged) acknowledged = currentPreview().delta;
    }

    function currentPreview() {
      const vars = getTemplateVars();
      const base = buildMonitorSentence(vars);
      const lane = vars.车道管控;
      const units = timelineSnapshot();
      const delta = {
        key: JSON.stringify([sendType, activeTplId, positionText(), dirVal, vars.桩号, vars.时间, vars.车牌, vars.车型,
          vars.物品, vars.数量, vars.原因, vars.人员, vars.处置, accidentImpactVal, bridgeStatusVal]),
        base: base, lane: lane, units: units,
        timings: responseActions.read()
      };
      return { delta: delta, text: lane && !base.includes(lane) ? base + "\n" + lane + "。" : base };
    }

    function appendChangedFields() {
      if (bodyComposing) return;
      const next = currentPreview().delta;
      const previous = acknowledged || {};
      const lines = [];
      if (next.key !== previous.key) lines.push(next.base);
      if (next.lane !== previous.lane && next.lane) lines.push(next.lane + "。");
      if (JSON.stringify(next.units) !== JSON.stringify(previous.units)) {
        const units = getTemplateVars().联动;
        lines.push(units ? "当前联动：" + units + "。" : "当前无已选联动单位。");
        const prior = new Map((previous.units || []).map(row => [row.unit, row]));
        next.units.forEach(function (row) {
          if (JSON.stringify(row) !== JSON.stringify(prior.get(row.unit))) lines.push(...describeUnitTimes(row));
        });
      }
      [["reportedAt", "接报"], ["arrivedAt", "我方到场"], ["reopenedAt", "恢复通行"], ["departedAt", "我方撤离完毕"]].forEach(function ([key, label]) {
        if (next.timings[key] && next.timings[key] !== (previous.timings || {})[key]) lines.push(toChineseTime(next.timings[key]) + label + "。");
      });
      if (!lines.length) App.UI.showToast("暂无待追加的变动", "info");
      else appendLines(lines);
      acknowledged = next;
    }

    function refreshMonitorText() {
      const normStake = App.Utils && App.Utils.normalizeQuickStake ? App.Utils.normalizeQuickStake(stakeIn.value.trim()) : stakeIn.value.trim();
      const lm = findNearestLandmark(normStake);
      lmHint.textContent = lm ? ("📍 " + normStake + " · " + lm) : (normStake && normStake !== stakeIn.value.trim() ? ("回车/失焦自动补全为：" + normStake) : "示例：输 688 → K2668+800；输 7005 → K2700+500");
      if (!manualEdited && !bodyComposing && document.activeElement !== msgTa) {
        const preview = currentPreview();
        msgTa.value = preview.text;
        acknowledged = preview.delta;
      }
      paintBodyGuard();
      const meta = getActiveMeta();
      statHintBar.textContent = "点「复制并记入本班」将同步：" + meta.statDesc.replace("+N", "+" + Math.max(1, Number(qtyVal) || 1));
    }

    function splitPosition(value) {
      return value.split(/[、，,；;。]+/).map(word => word.trim()).filter(Boolean);
    }

    function locationWords() {
      return App.CustomDB?.getDutyQuickSetting?.("positions", laneScope) || [];
    }

    function positionLaneWords() {
      return availableLaneOptions(laneOrder, laneControl.laneCount).map(option => option.label);
    }

    function selectPosition(word) {
      defaultPosition = "";
      const sides = App.CustomDB?.DUTY_ROADSIDE_POSITIONS || [];
      if (sides.includes(word)) sides.forEach(side => selectedPositions.delete(side));
      selectedPositions.add(word);
    }

    /** 词库顺序优先，同名位置只拼接一次，临时文字排在车道前。 */
    function positionText() {
      const typed = splitPosition(customPosition);
      const selected = Array.from(selectedPositions).flatMap(splitPosition);
      const words = new Set(selected.concat(typed));
      const lanes = positionLaneWords();
      const sides = App.CustomDB?.DUTY_ROADSIDE_POSITIONS || [];
      const side = selected.find(word => sides.includes(word)) || typed.find(word => sides.includes(word));
      if (side) sides.forEach(word => { if (word !== side) words.delete(word); });
      const extra = typed.concat(selected).filter(word => !lanes.includes(word));
      return Array.from(new Set(locationWords().flatMap(splitPosition).concat(extra, lanes)))
        .filter(word => words.has(word)).join("、") || defaultPosition || "";
    }

    function paintPositions() {
      posChipRow.textContent = "";
      const values = new Set(locationWords().concat(positionLaneWords()));
      values.forEach(value => {
        const button = makeMonitorButton(value, () => {
          if (selectedPositions.has(value) || defaultPosition === value) {
            selectedPositions.delete(value);
            defaultPosition = "";
          } else selectPosition(value);
          paintPositions();
          refreshMonitorText();
        });
        paintLaneButton(button, selectedPositions.has(value) || defaultPosition === value);
        posChipRow.appendChild(button);
      });
    }

    function renderMonitorChips() {
      const isVehMode = sendType === "brokenVehicle" || sendType === "accidentInit" || sendType === "accidentEnd";
      const isBroken = sendType === "brokenVehicle";
      const isAccInit = sendType === "accidentInit";
      const showDisposal = Boolean(DISPOSAL_BY_TYPE[sendType]);
      const showUnits = sendType === "obstacle" || isVehMode;

      simpleWrap.style.display = isVehMode ? "none" : "flex";
      vehicleWrap.style.display = isVehMode ? "flex" : "none";
      peopleCountFg.style.display = isBroken ? "" : "none";
      faultGroup.style.display = isBroken ? "" : "none";
      peopleStatusGroup.style.display = isBroken ? "" : "none";
      accImpactGroup.style.display = isAccInit ? "" : "none";
      disposalGroup.style.display = showDisposal ? "" : "none";
      unitGroup.style.display = showUnits ? "" : "none";


      // 发报类型（读取自定义库 monitorSendTypes）
      SEND_TYPES = buildSendTypesFromCustomDB();
      if (!SEND_TYPES.some(x => x.key === sendType) && PRESET_TYPE_MAP[sendType]) SEND_TYPES.push(PRESET_TYPE_MAP[sendType]);
      if (!SEND_TYPES.some(function (x) { return x.key === sendType; })) {
        sendType = SEND_TYPES[0].key;
      }
      const isRepair = /^diseaseRepair(?:_|$)/.test(sendType);
      renderTypeSpecificControls(isRepair);
      sendTypeRow.textContent = "";
      SEND_TYPES.forEach(function (st) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (sendType === st.key ? " is-active" : "");
        b.textContent = st.label;
        b.addEventListener("click", function () {
          applyTypeDefaults(st.key);
          renderMonitorChips();
          refreshMonitorText();
        });
        sendTypeRow.appendChild(b);
      });
      if (App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
        const mgrTypeBtn = document.createElement("button");
        mgrTypeBtn.type = "button";
        mgrTypeBtn.className = "btn btn-sm btn-ghost-subtle";
        mgrTypeBtn.style.cssText = "font-size:12px;padding:4px 8px;white-space:nowrap;flex-shrink:0;";
        mgrTypeBtn.textContent = "管理类型";
        mgrTypeBtn.addEventListener("click", function () {
          App.CustomDB.openManagerModal("monitorSendTypes", function () {
            SEND_TYPES = buildSendTypesFromCustomDB();
            renderMonitorChips();
            refreshMonitorText();
          });
        });
        sendTypeRow.appendChild(mgrTypeBtn);
      }

      // 方向
      dirChipRow.textContent = "";
      dirs.filter(function (d) { return d !== "双向"; }).forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (dirVal === d ? "btn-primary" : "btn-outline");
        b.textContent = d.replace("方向", "");
        b.addEventListener("click", function () {
          dirVal = d;
          renderMonitorChips();
          refreshMonitorText();
        });
        dirChipRow.appendChild(b);
      });

      paintPositions();

      // 对应模式下的物品胶囊（不再把铁块/轮胎皮和车型混在一起）
      itemChipRow.textContent = "";
      const activeList = isRepair ? REPAIR_ITEMS : sendType === "obstacle" ? DEBRIS_ITEMS : (sendType === "bridge" ? BRIDGE_ITEMS : []);
      itemChipRow.style.display = activeList.length > 0 ? "" : "none";
      bridgeStatusGroup.style.display = sendType === "bridge" ? "" : "none";
      bridgeStatusRow.textContent = "";
      BRIDGE_STATUSES.forEach(function (bs) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (bridgeStatusVal === bs ? " is-active" : "");
        b.textContent = bs;
        b.addEventListener("click", function () {
          bridgeStatusVal = bs;
          renderMonitorChips();
          refreshMonitorText();
        });
        bridgeStatusRow.appendChild(b);
      });
      activeList.forEach(function (name) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "quick-tag-btn" + (itemIn.value.trim() === name ? " is-dir" : "");
        b.style.cssText = "flex-shrink:0;white-space:nowrap;";
        b.textContent = name;
        b.addEventListener("click", function () {
          itemIn.value = name;
          renderMonitorChips();
          refreshMonitorText();
        });
        itemChipRow.appendChild(b);
      });

      // 车型胶囊
      vehTypeRow.textContent = "";
      VEHICLE_TYPES.forEach(function (vt) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (vehicleTypeVal === vt ? " is-active" : "");
        b.textContent = vt;
        b.addEventListener("click", function () {
          vehicleTypeVal = vt;
          renderMonitorChips();
          refreshMonitorText();
        });
        vehTypeRow.appendChild(b);
      });

      // 故障原因
      faultRow.textContent = "";
      FAULT_REASONS.forEach(function (fr) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (faultReasonVal === fr ? " is-active" : "");
        b.textContent = fr;
        b.addEventListener("click", function () {
          faultReasonVal = fr;
          renderMonitorChips();
          refreshMonitorText();
        });
        faultRow.appendChild(b);
      });

      // 人员状态
      peopleStatusRow.textContent = "";
      PEOPLE_OPTIONS.forEach(function (po) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (peopleStatusVal === po ? " is-active" : "");
        b.textContent = po;
        b.addEventListener("click", function () {
          peopleStatusVal = po;
          renderMonitorChips();
          refreshMonitorText();
        });
        peopleStatusRow.appendChild(b);
      });

      // 事故伤亡与路产
      accImpactRow.textContent = "";
      ACCIDENT_IMPACTS.forEach(function (imp) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (accidentImpactVal === imp ? "btn-primary" : "btn-outline");
        b.textContent = imp;
        b.addEventListener("click", function () {
          accidentImpactVal = imp;
          renderMonitorChips();
          refreshMonitorText();
        });
        accImpactRow.appendChild(b);
      });

      // 处置情况
      disposalRow.textContent = "";
      (DISPOSAL_BY_TYPE[sendType] || []).forEach(function (dp) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (disposalVal === dp ? "btn-primary" : "btn-outline");
        b.textContent = dp;
        b.addEventListener("click", function () {
          disposalVal = dp;
          if (dp === "通知养护清理") selectedUnits.add("养护单位");
          if (dp === "协同拯救协助清理" || dp === "已由拯救拖离现场") selectedUnits.add("粤运拯救");
          renderMonitorChips();
          refreshMonitorText();
        });
        disposalRow.appendChild(b);
      });

      // 联动单位（多选）
      unitRow.textContent = "";
      UNIT_OPTIONS.forEach(function (u) {
        const on = selectedUnits.has(u);
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (on ? "btn-primary" : "btn-outline");
        b.textContent = on ? "✓ " + u : u;
        b.addEventListener("click", function () {
          if (selectedUnits.has(u)) selectedUnits.delete(u);
          else selectedUnits.add(u);
          renderMonitorChips();
          refreshMonitorText();
        });
        unitRow.appendChild(b);
      });

      paintTimelines();

      // 模板快捷切换胶囊
      tplChipRow.textContent = "";
      const defChip = document.createElement("button");
      defChip.type = "button";
      defChip.className = "chip-btn" + (!activeTplId ? " is-active" : "");
      defChip.textContent = "默认话术";
      defChip.addEventListener("click", function () {
        activeTplId = "";
        renderMonitorChips();
        refreshMonitorText();
      });
      tplChipRow.appendChild(defChip);
      const customList = (loadCustomMonitorTemplates()[sendType]) || [];
      customList.forEach(function (tpl) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (activeTplId === tpl.id ? " is-active" : "");
        b.textContent = tpl.name;
        b.addEventListener("click", function () {
          activeTplId = tpl.id;
          renderMonitorChips();
          refreshMonitorText();
        });
        tplChipRow.appendChild(b);
      });

      paintQtyPresets();
    }

    function paintQtyPresets() {
      qtyPresets.querySelectorAll("button[data-qty]").forEach(function (b) {
        const active = Number(b.getAttribute("data-qty")) === qtyVal;
        b.className = "btn btn-sm " + (active ? "btn-primary" : "btn-outline");
      });
    }

    manageTplBtn.addEventListener("click", function () {
      if (App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
        App.CustomDB.openManagerModal({
          initialGroup: "templates",
          onChanged: function () {
            renderMonitorChips();
            refreshMonitorText();
          }
        });
        return;
      }
      const meta = getActiveMeta();
      openMonitorTemplateManagerModal(sendType, meta.label, msgTa.value, function (savedId) {
        if (savedId) activeTplId = savedId;
        renderMonitorChips();
        refreshMonitorText();
      });
    });

    if (App.Utils && typeof App.Utils.bindQuickStakeInput === "function") {
      App.Utils.bindQuickStakeInput(stakeIn, function (stake) {
        if (!manualLaneCount) {
          const laneCount = defaultMonitorLaneCount(sqCfg, stake || stakeIn.value);
          if (laneCount !== laneControl.laneCount) setLanes({ laneCount }, true);
        }
        refreshMonitorText();
      });
    }
    function normalizePlateInput(val) {
      return String(val == null ? "" : val)
        .replace(/['’‘]/g, "")
        .replace(/[a-z]/g, function (ch) { return ch.toUpperCase(); })
        .trim();
    }

    function bindImeSafePlateInput(el, onUpdate) {
      let isComposing = false;
      el.addEventListener("compositionstart", () => { isComposing = true; });
      el.addEventListener("compositionend", () => {
        isComposing = false;
        onUpdate();
      });
      el.addEventListener("input", function (event) {
        if (!isComposing && !event.isComposing) onUpdate();
      });
      el.addEventListener("blur", function () {
        if (!isComposing) el.value = normalizePlateInput(el.value);
        onUpdate();
      });
    }

    bindImeSafePlateInput(plateIn, function () {
      refreshMonitorText();
    });
    [stakeIn, timeIn, itemIn, peopleCountIn].forEach(function (el) {
      bindImeSafePlateInputEvent(el, refreshMonitorText);
    });
    bindImeSafePlateInputEvent(positionInput, function () {
      customPosition = positionInput.value.trim();
      savePosition.disabled = splitPosition(customPosition).length === 0;
      refreshMonitorText();
    });

    function bindImeSafePlateInputEvent(el, update) {
      let composing = false;
      el.addEventListener("compositionstart", () => { composing = true; });
      el.addEventListener("compositionend", () => { composing = false; update(); });
      el.addEventListener("input", event => { if (!composing && !event.isComposing) update(); });
    }

    applyTypeDefaults(sendType);
    rescuePlateIn.value = rescuePlates.join("、");
    renderMonitorChips();
    paintLanes();
    refreshMonitorText();
    if (!pre.mobileIncident) renderSendHistory();

    return {
      getText: function () { return msgTa.value.trim(); },
      capture: capture,
      restore: restore,
      refreshText: refreshMonitorText,
      getActionPayload: function () {
        const normStake = App.Utils && App.Utils.normalizeQuickStake ? App.Utils.normalizeQuickStake(stakeIn.value.trim()) : stakeIn.value.trim();
        const meta = getActiveMeta();
        const isVehMode = sendType === "brokenVehicle" || sendType === "accidentInit" || sendType === "accidentEnd";
        const cleanPlate = normalizePlateInput(plateIn.value);
        const typeDesc = isVehMode
          ? ((cleanPlate ? cleanPlate + " " : "") + vehicleTypeVal)
          : (itemIn.value.trim() || "障碍物");
        return {
          sendType: sendType,
          label: meta.label,
          category: meta.category,
          isTrack: meta.isTrack,
          direction: dirVal,
          stake: normStake,
          position: positionText(),
          plate: cleanPlate,
          vehicleType: vehicleTypeVal,
          rescuePlate: rescuePlates.join("、"),
          laneControl: normalizeLaneControl(laneControl),
          unitTimelines: timelineSnapshot(),
          eventId: monitorEventId,
          monitorState: capture(),
          type: typeDesc,
          qty: isVehMode ? 1 : Math.max(1, Number(qtyVal) || 1),
          unit: meta.unit || "处",
          text: msgTa.value.trim()
        };
      },
      refreshHistory: renderSendHistory,
      refreshLaneLibrary,
      setDirection: function (nextDir) {
        if (!nextDir) return;
        const matched = dirs.find(function (d) { return d.indexOf(String(nextDir).replace("方向", "")) !== -1; });
        if (matched) {
          dirVal = matched;
          renderMonitorChips();
          refreshMonitorText();
        }
      }
    };
  }

  /**
   * 打开「监控群助手 & 突发事件快报」弹窗（含「监控群快发/回复」「正式快报」「简明群快报」三模式）。
   * @param {object} [prefill] - 可选预填参数 {stake, direction, templateKey, mode}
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
    let reportMode = "monitor";
    let formalText = "";

    const body = document.createElement("div");
    body.className = "section-stack qr-monitor-fast";

    // 已按需求移除「正式快报（事故）」与「简明突发快报」页签，仅保留「监控群快发」
    const modeRow = document.createElement("div");
    modeRow.style.display = "none";
    const monitorModeBtn = document.createElement("button");
    const formalModeBtn = document.createElement("button");
    const briefModeBtn = document.createElement("button");

    const monitorHost = document.createElement("div");
    monitorHost.className = "section-stack";
    body.appendChild(monitorHost);
    const respBox = document.createElement("div");
    body.appendChild(respBox);

    const formalHost = document.createElement("div");
    formalHost.style.display = "none";

    const briefHost = document.createElement("div");
    briefHost.style.display = "none";

    const draftKey = monitorDraftKey(shift, pre);
    const unsentDraft = readMonitorDraft(draftKey);
    let readResponse = () => ({});
    let restoreResponse = () => {};
    let prefillRecovery = () => {};
    const monitorCtrl = renderMonitorGroupPanel(monitorHost, shift, dirs, pre, {
      read: () => readResponse(),
      restore: timing => restoreResponse(timing),
      prefillRecovery: fresh => prefillRecovery(fresh),
      placeTimingBox: details => details ? details.appendChild(respBox) : monitorHost.after(respBox)
    });
    const formalCtrl = renderFormalEditor(formalHost, shift, Object.assign({}, pre, { draft: savedDraft }), function (txt) {
      formalText = txt;
    });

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
    stakeIn.placeholder = "输 688 或 K2668+800";
    stakeIn.value = pre.stake || "";
    if (App.Utils && typeof App.Utils.bindQuickStakeInput === "function") {
      App.Utils.bindQuickStakeInput(stakeIn, function () { updatePreview(); });
    }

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

    // 可选日报时效记录（供「节假日 / 专项巡查日报」自动汇总到场用时与协助交警宗数）
    respBox.style.cssText = "padding:8px 10px;border:1px dashed var(--border);border-radius:10px;display:flex;flex-direction:column;gap:6px;font-size:12px;";
    const respHead = document.createElement("div");
    respHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;";
    const respTitle = document.createElement("strong");
    respTitle.textContent = "日报时效记录（可选）";
    const respBadge = document.createElement("span");
    respBadge.className = "badge";
    respBadge.style.display = "none";
    respHead.appendChild(respTitle);
    respHead.appendChild(respBadge);
    respBox.appendChild(respHead);

    const respTimesRow = document.createElement("div");
    respTimesRow.className = "qr-monitor-two";
    const timingFields = [
      ["reportedAt", "接报"], ["arrivedAt", "到场"],
      ["reopenedAt", "恢复通行"], ["departedAt", "撤离完毕"]
    ];
    const timePairs = new Map(timingFields.map(function ([key, label]) {
      const field = monitorTimeField(label, shift.shiftDate, function () {
        refreshRespBadge();
        monitorCtrl.refreshText();
      });
      respTimesRow.appendChild(field.wrap);
      return [key, field];
    }));
    respBox.appendChild(respTimesRow);

    const assistLbl = document.createElement("label");
    assistLbl.style.cssText = "display:inline-flex;align-items:center;gap:6px;cursor:pointer;";
    const assistCb = document.createElement("input");
    assistCb.type = "checkbox";
    assistCb.checked = true;
    const assistTxt = document.createElement("span");
    assistTxt.textContent = "协助交警处理交通事件（事故类型默认勾选）";
    assistLbl.appendChild(assistCb);
    assistLbl.appendChild(assistTxt);
    respBox.appendChild(assistLbl);

    readResponse = function () {
      const timing = { assistedPolice: assistCb.checked };
      timePairs.forEach((field, key) => { timing[key] = normalizeMonitorTime(field.input.value); });
      return timing;
    };
    restoreResponse = function (timing) {
      const source = timing || {};
      timePairs.forEach(function (field, key) {
        const value = String(source[key] || "");
        field.input.value = normalizeMonitorTime(value.includes("T") ? value.split("T")[1].slice(0, 5) : value);
      });
      assistCb.checked = source.assistedPolice !== false;
      refreshRespBadge();
    };
    prefillRecovery = function (fresh) {
      const field = timePairs.get("reopenedAt");
      if (!field.composing() && (fresh || !field.input.value.trim())) {
        field.input.value = nowHHMM();
        refreshRespBadge();
      }
    };

    function getRespMeta(timing) {
      const dateStr = shift.shiftDate || App.Utils.formatDateOnly(new Date());
      const meta = { assistedPolice: timing.assistedPolice };
      timingFields.forEach(function ([key]) {
        if (timing[key]) meta[key] = dateStr + "T" + timing[key] + ":00+08:00";
      });
      if (meta.arrivedAt) meta.reachedScene = true;
      if (meta.reportedAt && meta.arrivedAt && App.HolidayDailyReport && App.HolidayDailyReport.computeResponseMinutes) {
        const minutes = App.HolidayDailyReport.computeResponseMinutes(meta.reportedAt, meta.arrivedAt, dateStr);
        if (minutes !== null) meta.responseMinutes = minutes;
      }
      return meta;
    }

    function refreshRespBadge() {
      const meta = getRespMeta(readResponse());
      if (meta.responseMinutes !== undefined) {
        const ok5 = meta.responseMinutes <= 5;
        respBadge.style.display = "inline-flex";
        respBadge.textContent = "用时 " + meta.responseMinutes + " 分钟" + (ok5 ? "（≤5分钟）" : "（>5分钟）");
        respBadge.style.background = ok5 ? "rgba(16,185,129,0.18)" : "rgba(245,158,11,0.2)";
        respBadge.style.color = ok5 ? "#059669" : "#d97706";
      } else {
        respBadge.style.display = "none";
      }
    }
    const initialState = monitorCtrl.capture();
    const initialTiming = readResponse();
    const attachedState = savedDraft && savedDraft.mode === "monitor" ? savedDraft : null;
    if (unsentDraft || attachedState) {
      const restored = unsentDraft || attachedState;
      restoreResponse(restored.reportTiming || existingIssue);
      monitorCtrl.restore(restored, false);
    }
    function captureDraft() {
      return Object.assign(monitorCtrl.capture(), { reportTiming: readResponse() });
    }

    let draftSignature = JSON.stringify(captureDraft());
    let pendingDraft = null;
    let draftTimer;
    let checkingStake = false;
    function flushDraft() {
      clearTimeout(draftTimer);
      if (checkingStake || !pendingDraft) return;
      persistMonitorDraft(draftKey, pendingDraft);
      pendingDraft = null;
    }
    function clearDraft() {
      clearTimeout(draftTimer);
      pendingDraft = null;
      draftSignature = JSON.stringify(captureDraft());
      persistMonitorDraft(draftKey, null);
    }
    body.appendChild(makeMonitorButton("清空重置", function () {
      restoreResponse(initialTiming);
      monitorCtrl.restore(initialState, false);
      clearDraft();
    }));
    let composingInput = false;
    body.addEventListener("compositionstart", () => { composingInput = true; });
    body.addEventListener("compositionend", event => { composingInput = false; saveDraftOnInteraction(event); });
    function saveDraftOnInteraction(event) {
      if (checkingStake || composingInput || event?.isComposing ||
          event?.composedPath?.().some(node => node.hasAttribute?.("data-monitor-position"))) return;
      const draft = captureDraft();
      const signature = JSON.stringify(draft);
      if (signature === draftSignature) return;
      draftSignature = signature;
      pendingDraft = draft;
      clearTimeout(draftTimer);
      if (!event || event.type === "input" || event.type === "compositionend") draftTimer = setTimeout(flushDraft, 800);
      else flushDraft();
    }
    ["input", "change", "click"].forEach(type => body.addEventListener(type, saveDraftOnInteraction));
    body.addEventListener("focusout", flushDraft);
    window.addEventListener("pagehide", flushDraft);
    function onVisibilityChange() {
      if (document.hidden) flushDraft();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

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

    function syncModeUi() {
      const isMon = reportMode === "monitor";
      const isFormal = reportMode === "formal";
      const isBrief = reportMode === "brief";
      monitorModeBtn.classList.toggle("is-active", isMon);
      formalModeBtn.classList.toggle("is-active", isFormal);
      briefModeBtn.classList.toggle("is-active", isBrief);
      monitorHost.style.display = isMon ? "flex" : "none";
      formalHost.style.display = isFormal ? "flex" : "none";
      briefHost.style.display = isBrief ? "flex" : "none";
      if (isMon) {
        syncBtn.textContent = "仅复制发群";
        copyBtn.textContent = "复制并记入本班";
      } else {
        syncBtn.textContent = isUpdatingExisting ? "更新并复制快报" : "复制并转事件跟踪";
        copyBtn.textContent = "复制快报发群";
      }
    }
    syncModeUi();
    monitorModeBtn.addEventListener("click", function () { reportMode = "monitor"; syncModeUi(); });
    formalModeBtn.addEventListener("click", function () { reportMode = "formal"; syncModeUi(); });
    briefModeBtn.addEventListener("click", function () { reportMode = "brief"; syncModeUi(); });

    const close = App.UI.openModal({
      title: isUpdatingExisting ? "续报 / 完善快报" : "监控群快发",
      bodyEl: body,
      footerEl: footer,
      closeOnBackdrop: false,
      onClose: function () {
        flushDraft();
        document.removeEventListener("visibilitychange", onVisibilityChange);
        window.removeEventListener("pagehide", flushDraft);
      }
    });

    closeBtn.addEventListener("click", close);
    copyBtn.addEventListener("click", function () {
      if (reportMode === "monitor") {
        const payloadPreview = monitorCtrl.getActionPayload();
        const proceedMonitorSubmit = function () {
          const txt = monitorCtrl.getText();
          const payload = monitorCtrl.getActionPayload();
          if (!txt || (App.Storage.isMainDataProtected && App.Storage.isMainDataProtected())) {
            App.UI.showToast(!txt ? "请先填写发群正文" : "本机数据处于恢复保护状态，无法保存", "warning");
            return;
          }
          const timing = readResponse();
          const ss = App.Modules && App.Modules["shift-stats"];
          const data = App.getData();
          if (App.PiiGuard?.blockSensitiveWrite([txt, payload])) return;
          const linkedId = payload.eventId || (existingIssue && existingIssue.id);
          const original = linkedId && data.issues.find(issue => issue && issue.id === linkedId && !issue.deleted);
          if (App.PiiGuard?.blockSensitiveWrite(original)) return;
          const shouldLink = original || Boolean(timing.reportedAt || timing.arrivedAt || timing.reopenedAt || timing.departedAt) ||
            /^(obstacle|diseaseRepair|brokenVehicle|accident|pedestrian|fire|overload|wrongWay|illegalPark|bridgeCheck)/.test(payload.sendType) ||
            /清障|障碍|抛洒|散落|报修|缺陷|事故|故障|行人|火情|拒超|超限|违停/.test(payload.label);
          let eventId = "";
          let statMsg = "";
          let countedWithIssue = false;
          if (shouldLink) {
            const now = Date.now();
            const stakeLabel = [payload.direction, payload.stake].filter(Boolean).join("");
            const tag = payload.label || payload.sendType;
            const closed = payload.laneControl.mode === "reopened" ||
              (payload.sendType === "obstacle" && /已清理|清理完毕/.test(txt));
            const oldIssues = data.issues;
            const scope = App.ProjectConfig && App.ProjectConfig.getScopeFilter ? App.ProjectConfig.getScopeFilter() : {};
            const route = App.PatrolRouteUI;
            const base = original || Object.assign({
              id: App.Utils.generateId("issue"),
              description: "[" + tag + "] " + (stakeLabel || "辖区路段") + (payload.position ? " " + payload.position : ""),
              stake: stakeLabel,
              direction: payload.direction,
              sourceRunId: route && route.getActiveRunId ? route.getActiveRunId() || "" : "",
              source: "现场巡查",
              status: "跟进中",
              autoTags: [tag],
              eventTypes: [tag],
              remindAt: "",
              imageIds: [],
              afterImageIds: [],
              shiftTeam: shift.crewName || "",
              closedAt: "",
              createdAt: now
            }, scope);
            eventId = base.id;
            const structured = monitorRecord(payload, txt, timing, eventId);
            const issue = Object.assign({}, base, getRespMeta(timing), {
              note: txt,
              laneControl: structured.laneControl,
              unitTimelines: structured.unitTimelines,
              reportTiming: Object.assign({}, original && original.reportTiming,
                Object.fromEntries(Object.entries(timing).filter(([, value]) => value !== ""))),
              quickReportDraft: structured.monitorState,
              progressLogs: (Array.isArray(base.progressLogs) ? base.progressLogs : []).concat({
                id: App.Utils.generateId("pl"), time: App.Utils.shortNow(), text: txt
              }),
              updatedAt: now
            }, closed ? { status: "已闭环", closedAt: base.closedAt || now } : {});
            const category = payload.sendType.startsWith("diseaseRepair") ? "repair" : payload.category;
            countedWithIssue = Boolean(!original && ss && ss.commitDutyQuickEntry && ["obstacle", "repair"].includes(category));
            let saved;
            if (countedWithIssue) {
              saved = ss.commitDutyQuickEntry(issue, Object.assign({}, payload, { category, scope }), shift);
              statMsg = category === "repair" ? "报修 +1" : "障碍物 +" + payload.qty;
            } else {
              data.issues = original ? oldIssues.map(item => item === original ? issue : item) : [issue].concat(oldIssues);
              saved = App.commitData() === true;
              if (!saved) data.issues = oldIssues;
            }
            if (!saved) {
              flushDraft();
              App.UI.showToast("保存失败，草稿已保留，请重试", "error");
              return;
            }
          }
          if (!linkedId && !countedWithIssue && payload.category && payload.category !== "none" &&
              ss && typeof ss.recordPatrolQuickAction === "function") {
            statMsg = ss.recordPatrolQuickAction(payload) || "";
          }
          pushMonitorSendHistory(monitorRecord(payload, txt, timing, eventId));
          clearDraft();
          App.Utils.copyText(txt).then(function (ok) {
            close();
            App.UI.showToast(
              (ok ? "已复制发群话术" : "复制失败") + (statMsg ? " · " + statMsg : ""),
              ok ? "success" : "warning"
            );
          });
        };
        if (App.PatrolRouteUI && typeof App.PatrolRouteUI.confirmStakeLegGuard === "function") {
          if (checkingStake) return;
          checkingStake = true;
          App.PatrolRouteUI.confirmStakeLegGuard(
            payloadPreview.stake,
            payloadPreview.direction,
            undefined,
            function (nextDir) { monitorCtrl.setDirection(nextDir); }
          ).then(function (choice) {
            checkingStake = false;
            if (choice === "keep" || choice === "switch") proceedMonitorSubmit();
          });
          return;
        }
        proceedMonitorSubmit();
        return;
      }
      const txt = reportMode === "formal" ? formalText : previewTa.value;
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(ok ? "快报已复制，可直接发工作群/监控中心" : "复制失败", ok ? "success" : "error");
      });
    });

    syncBtn.addEventListener("click", function () {
      if (reportMode === "monitor") {
        const txt = monitorCtrl.getText();
        const payload = monitorCtrl.getActionPayload();
        if (App.PiiGuard?.blockSensitiveWrite([txt, payload])) return;
        pushMonitorSendHistory(monitorRecord(payload, txt, readResponse(), payload.eventId));
        if (typeof monitorCtrl.refreshHistory === "function") monitorCtrl.refreshHistory();
        App.Utils.copyText(txt).then(function (ok) {
          App.UI.showToast(ok ? "已复制发群话术（未计入统计）" : "复制失败", ok ? "success" : "error");
        });
        return;
      }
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

      if (App.PiiGuard?.blockSensitiveWrite([text, draftObj, desc, noteText, isUpdatingExisting ? existingIssue : null])) return;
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

      data.issues.unshift(Object.assign({
        id: App.Utils.generateId("issue"),
        description: desc,
        stake: stakeLabel,
        direction: dirVal || "",
        sourceRunId: (App.PatrolRouteUI && typeof App.PatrolRouteUI.getActiveRunId === "function") ? (App.PatrolRouteUI.getActiveRunId() || "") : "",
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
      }, (isFormal || activeTpl.key === "accident") ? getRespMeta() : {}));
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

  const DUTY_GROUP_TEMPLATES = {
    obstacle: "[[{时间}]]巡查至{方向}{桩号}[[（{位置}）]]，发现{障碍物}[[（{数量}处）]]，{处置结果}。[[备注：{备注}]]",
    accident: "[[接报 {接报时间}，]][[到场 {到场时间}，]]{方向}{桩号}发现{车牌}{车型}发生交通事故[[，停靠{位置}]]。[[{伤亡路产}。]]现场已做好安全围蔽警戒[[，{处置结果}]]。[[备注：{备注}]]",
    repair: "【设施报修[[·{紧急程度}]]】[[{时间}，]]{方向}{桩号}，{设施}[[：{损坏情况}]]，请养护安排修复。[[备注：{备注}]]"
  };
  const DUTY_GROUP_FIELDS = {
    obstacle: ["方向", "桩号", "时间", "障碍物", "位置", "处置结果", "数量", "备注"],
    accident: ["方向", "桩号", "时间", "接报时间", "到场时间", "车型", "车牌", "位置", "伤亡路产", "处置结果", "备注"],
    repair: ["方向", "桩号", "时间", "设施", "紧急程度", "损坏情况", "备注"]
  };

  /**
   * 以纯文本渲染模板；双中括号内有缺失变量时整段省略，便于清理可选字段的标题和标点。
   */
  function renderDutyGroupTemplate(template, fields) {
    function lookup(name) {
      return Object.prototype.hasOwnProperty.call(fields, name.trim()) ? String(fields[name.trim()] ?? "").trim() : "";
    }
    const placeholders = /\{([^{}\r\n]+)\}/g;
    return String(template || "")
      .replace(/\[\[([\s\S]*?)\]\]/g, function (_, part) {
        const names = Array.from(part.matchAll(placeholders), function (match) { return match[1]; });
        return names.every(lookup) ? part : "";
      })
      .replace(/(^|[，。；、;,\n])[\t ]*[^{}，。；、;,\n：:]{1,16}[：:][\t ]*\{([^{}\r\n]+)\}(?=[\t ]*[，。；、;,\n]|[\t ]*$)/g,
        function (match, boundary, name) { return lookup(name) ? match : boundary; })
      .replace(placeholders, function (_, name) { return lookup(name); })
      .replace(/[（(]\s*[）)]|【\s*】|\[\s*\]/g, "")
      .split(/\r?\n/).map(function (line) {
        return line.trim().replace(/[ \t]+/g, " ")
          .replace(/\s*([，。；、：！？,.!?;:])\s*/g, "$1")
          .replace(/([，。；、：！？,.!?;:])[，。；、：！？,.!?;:]+/g, "$1")
          .replace(/^[，。；、：！？,.!?;:]+|[，；、：,;:]+$/g, "").trim();
      }).filter(Boolean).join("\n");
  }

  /**
   * 当班巡查「+」入口。三类表单保持挂载，发群文案按类型保存独立的手改状态。
   */
  function openDutyQuickHubModal(prefill) {
    return openQuickReportModal(Object.assign({}, prefill || {}, { mode: "monitor" }));
  }

  function _legacyDutyQuickHubRemoved(prefill) {
    const pre = prefill || {};
    const shift = getShiftInfo();
    const project = App.ProjectConfig;
    const scope = project && project.getScopeFilter();
    const context = project && project.getActiveProjectContext();
    const config = context && context.config;
    const fmt = (config && config.stakeFormat) || {};
    const dirs = [fmt.ascendingDir, fmt.descendingDir, fmt.bothDir]
      .filter(function (d) { return d && d.label; }).map(function (d) { return d.label; });
    // 内置项目兼容已有中队方向称谓，新配置使用项目声明的方向。
    if (project && config === project.DEFAULT_PROJECT_CONFIG && dirs.length >= 2) {
      const mapping = App.Utils.getDirectionMapping();
      dirs[0] = mapping.ascLabel || dirs[0];
      dirs[1] = mapping.descLabel || dirs[1];
    }
    if (dirs.length === 0 && pre.direction) dirs.push(pre.direction);
    let activeTab = pre.tab === "accident" || pre.tab === "repair" ? pre.tab : "obstacle";
    const db = App.CustomDB;
    const numeric = App.NumericInputs;
    const composing = new Set();
    const states = {};
    const body = document.createElement("div");
    body.className = "section-stack";

    function makeButton(label, className, action) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = className || "btn btn-sm btn-outline";
      btn.textContent = label;
      if (action) btn.addEventListener("click", action);
      return btn;
    }

    function makeRow() {
      const row = document.createElement("div");
      row.className = "badge-row";
      row.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
      return row;
    }

    function followInput(el, update) {
      const onUpdate = update || refreshPreview;
      el.addEventListener("compositionstart", function () { composing.add(el); });
      el.addEventListener("compositionend", function () { composing.delete(el); onUpdate(); });
      el.addEventListener("input", function (event) {
        if (!composing.has(el) && !event.isComposing) onUpdate();
      });
      el.addEventListener("change", function () {
        if (!composing.has(el)) onUpdate();
      });
    }

    function makeInput(panel, label, options) {
      const o = options || {};
      const el = document.createElement(o.rows ? "textarea" : "input");
      if (o.rows) el.rows = o.rows; else el.type = "text";
      el.className = "form-control"; el.style.fontSize = "16px";
      el.value = o.value || ""; el.placeholder = o.placeholder || "";
      if (o.stake) el.inputMode = "text";
      followInput(el);
      panel.appendChild(App.UI.createFormGroup(label, el));
      return el;
    }

    function makeSingle(panel, label, words, initial) {
      const row = makeRow();
      let value = initial || words[0] || "";
      const buttons = words.map(function (word) {
        const b = makeButton(word, "chip-btn", function () {
          value = word;
          paint();
          refreshPreview();
        });
        row.appendChild(b);
        return b;
      });
      function paint() {
        buttons.forEach(function (b, index) {
          b.classList.toggle("is-active", words[index] === value);
          b.setAttribute("aria-pressed", String(words[index] === value));
        });
      }
      paint();
      if (words.length === 0) row.textContent = "请先配置本项目的方向";
      panel.appendChild(App.UI.createFormGroup(label, row));
      return function () { return value; };
    }

    function makeLanes(panel, label) {
      const row = makeRow();
      const selected = new Set(pre.position ? String(pre.position).split(/、|与/).map(function (s) { return s.trim(); }).filter(Boolean) : []);
      function paint() {
        row.textContent = "";
        const words = db.getDutyQuickSetting("lanes", scope);
        Array.from(new Set(words.concat(Array.from(selected)))).forEach(function (word) {
          const b = makeButton(word, "chip-btn", function () {
            if (selected.has(word)) selected.delete(word); else selected.add(word);
            const marked = selected.has(word);
            b.classList.toggle("is-active", marked);
            b.setAttribute("aria-pressed", String(marked));
            refreshPreview();
          });
          b.classList.toggle("is-active", selected.has(word));
          b.setAttribute("aria-pressed", String(selected.has(word)));
          row.appendChild(b);
        });
        row.appendChild(makeButton("清空位置", "btn btn-sm btn-ghost-subtle", function () {
          selected.clear(); paint(); refreshPreview();
        }));
        row.appendChild(makeButton("管理车道词库", "btn btn-sm btn-ghost-subtle", function () {
          if (!composing.size) db.openDutyLaneManager(scope, function () { paint(); refreshPreview(); });
        }));
      }
      paint();
      panel.appendChild(App.UI.createFormGroup(label + "（可多选）", row));
      return { get: function () { return Array.from(selected).join("、"); }, paint: paint };
    }

    function nowHm() {
      return new Date(Date.now() + 8 * 3600000).toISOString().slice(11, 16);
    }

    function makeTime(panel, label, value) {
      const row = makeRow();
      const inp = document.createElement("input");
      inp.className = "form-control";
      inp.style.cssText = "width:96px;font-size:16px;";
      inp.placeholder = "如 905";
      inp.value = value || "";
      row.appendChild(inp);
      let workDate = shift.shiftDate;
      let composingTime = false;
      const control = numeric.bindTimeField(inp, {
        getBaseDate: function () { return workDate; },
        onChange: function (iso, res) {
          workDate = iso && iso.slice(0, 10) || res.dateStr;
          refreshPreview();
        }
      });
      inp.addEventListener("compositionstart", function () { composingTime = true; });
      inp.addEventListener("compositionend", function () { composingTime = false; workDate = shift.shiftDate; });
      inp.addEventListener("input", function (event) {
        if (!composingTime && !event.isComposing) workDate = shift.shiftDate;
      });
      followInput(inp);
      function addTimeButton(name, fn) {
        row.appendChild(makeButton(name, "btn btn-sm btn-ghost-subtle", function () {
          if (composing.size) return;
          if (document.activeElement === inp) inp.blur();
          if (document.activeElement !== inp) fn();
        }));
      }
      addTimeButton("此刻", control.setNow);
      [-5, -1, 1, 5].forEach(function (step) {
        addTimeButton((step > 0 ? "+" : "−") + Math.abs(step), function () { control.nudgeMinutes(step); });
      });
      panel.appendChild(App.UI.createFormGroup(label, row));
      function getHm() { return numeric.parseCompactTime(inp.value) || ""; }
      return {
        display: function () { const hm = getHm(); return hm ? hm.replace(":", "时") + "分" : ""; },
        iso: function () { const hm = getHm(); return hm ? workDate + "T" + hm + ":00+08:00" : ""; },
        invalid: function () { return Boolean(inp.value.trim() && !getHm()); }
      };
    }

    function getStake(el) {
      const raw = el.value.trim();
      const roads = App.RoadFeatures;
      if (!roads || !roads.formatStakeInput || !fmt.prefix) return raw;
      const prefix = String(fmt.prefix);
      const input = raw.normalize("NFKC");
      const segments = (context && context.activeSquad && context.activeSquad.segments) || [];
      const stripped = input.split(/([-~])/).map(function (part) {
        return part.toUpperCase().startsWith(prefix.toUpperCase()) ? part.slice(prefix.length) : part;
      }).join("");
      if (!/^\d[\d\s+.,]*(?:[-~]\s*\d[\d\s+.,]*)?$/.test(stripped)) return raw;
      const digits = new Set(segments.filter(function (seg) { return Number.isFinite(seg.startM); })
        .map(function (seg) { return String(Math.floor(seg.startM / 1000)).length; }));
      const kmDigits = Number(fmt.kmDigits) || (digits.size === 1 ? Array.from(digits)[0] : 0);
      if (/^\d{3}$/.test(input) && kmDigits > 3) {
        // 旧三位简码仅在当前配置的区段内有唯一候选时补全。
        const suffix = Number(input.slice(0, 2)) * 1000 + Number(input[2]) * 100;
        const candidates = new Set();
        segments.forEach(function (seg) {
          if (!Number.isFinite(seg.startM) || !Number.isFinite(seg.endM)) return;
          const low = Math.min(seg.startM, seg.endM), high = Math.max(seg.startM, seg.endM);
          const block = Math.ceil((low - suffix) / 100000);
          const possible = block * 100000 + suffix;
          if (possible <= high) candidates.add(possible);
          if (possible + 100000 <= high) candidates.add(possible + 100000);
        });
        if (candidates.size !== 1) return raw;
        const meters = Array.from(candidates)[0];
        return prefix + Math.floor(meters / 1000) + "+" + String(meters % 1000).padStart(3, "0");
      }
      if (!kmDigits && /^\d+$/.test(stripped)) return raw;
      const normalized = roads.formatStakeInput(stripped, { mode: "hybrid", stage: "blur", kmDigits: kmDigits });
      return normalized.replace(/(^|[-~])K(?=\d)/gi, function (_, sep) { return sep + prefix; });
    }

    const bar = makeRow();
    bar.className = "comp-mode-switch";
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "登记类型");
    body.appendChild(bar);
    const tabs = [
      { key: "obstacle", label: "清障" }, { key: "accident", label: "事故" }, { key: "repair", label: "报修" }
    ];
    tabs.forEach(function (tab) {
      const state = { manual: false, text: "", template: db.getDutyQuickSetting(tab.key, scope) || DUTY_GROUP_TEMPLATES[tab.key] };
      state.tab = makeButton(tab.label, "comp-mode-btn", function () {
        if (composing.size || activeTab === tab.key) return;
        if (document.activeElement === reportTa || document.activeElement === templateTa) document.activeElement.blur();
        if (document.activeElement === reportTa || document.activeElement === templateTa) return;
        activeTab = tab.key;
        syncTabs();
      });
      state.tab.setAttribute("role", "tab");
      bar.appendChild(state.tab);
      state.panel = document.createElement("div");
      state.panel.className = "section-stack";
      state.panel.setAttribute("role", "tabpanel");
      body.appendChild(state.panel);
      states[tab.key] = state;
    });

    const obs = states.obstacle.panel, acc = states.accident.panel, rep = states.repair.panel;
    const pickDirection = function (panel) {
      return makeSingle(panel, "行驶方向", dirs, dirs.includes(pre.direction) ? pre.direction : "");
    };
    const stakeOpts = { value: pre.stake, placeholder: "填写完整桩号或地点", stake: true };
    const obsDir = pickDirection(obs), obsStake = makeInput(obs, "桩号", stakeOpts);
    const obsTime = makeTime(obs, "清障时间", nowHm());
    const obsItem = makeSingle(obs, "障碍物类型", ["铁块", "轮胎皮", "木板", "纸箱", "塑料布", "石块", "杂物"]);
    const obsOther = makeInput(obs, "自定义障碍物", { placeholder: "选填" });
    const obsPos = makeLanes(obs, "所在位置");
    const obsDisp = makeSingle(obs, "处置结果", ["路政已清理完毕", "协助养护清理完毕", "已移至路肩待清"]);
    const qtyRow = makeRow();
    const qtyIn = document.createElement("input");
    qtyIn.value = "1"; qtyIn.className = "form-control"; qtyIn.style.cssText = "width:76px;font-size:16px;";
    const qtyMinus = makeButton("−"), qtyPlus = makeButton("+");
    qtyMinus.setAttribute("aria-label", "清障数量减一");
    qtyPlus.setAttribute("aria-label", "清障数量加一");
    qtyRow.appendChild(qtyMinus); qtyRow.appendChild(qtyIn); qtyRow.appendChild(qtyPlus);
    [qtyMinus, qtyPlus].forEach(function (button) {
      button.addEventListener("click", function (event) {
        if (composing.size) { event.stopImmediatePropagation(); return; }
        if (document.activeElement === qtyIn) qtyIn.blur();
        if (document.activeElement === qtyIn) event.stopImmediatePropagation();
      }, true);
    });
    const qty = numeric.bindCounterField(qtyIn, qtyMinus, qtyPlus, { onChange: function (count) {
      if (count < 1 && !composing.size && document.activeElement !== qtyIn) {
        qty.setValue(1);
        return;
      }
      refreshPreview();
    } });
    followInput(qtyIn);
    obs.appendChild(App.UI.createFormGroup("数量（处）", qtyRow));
    const obsNote = makeInput(obs, "备注", { placeholder: "选填" });

    const accDir = pickDirection(acc), accStake = makeInput(acc, "桩号", stakeOpts);
    const accReported = makeTime(acc, "接报时间", ""), accArrived = makeTime(acc, "到场时间", nowHm());
    const responseHint = document.createElement("div");
    responseHint.className = "text-muted"; acc.appendChild(responseHint);
    const accVeh = makeSingle(acc, "车型", ["小型轿车", "货车", "客车", "挂车", "多车追尾"]);
    const accPlate = makeInput(acc, "涉事车牌", { placeholder: "选填，支持中文" });
    const accPos = makeLanes(acc, "停靠 / 占用位置");
    const accImpact = makeSingle(acc, "伤亡与路产情况", [
      "无人员伤亡，有路产损坏（稍后电话上报）", "无人员伤亡，无路产损坏", "有人员受伤，已通知120"
    ]);
    const assist = document.createElement("input");
    assist.type = "checkbox"; assist.checked = true;
    const assistLabel = document.createElement("label");
    assistLabel.appendChild(assist);
    const assistText = document.createElement("span"); assistText.textContent = " 协助交警处理交通事件";
    assistLabel.appendChild(assistText); acc.appendChild(assistLabel);
    followInput(assist);
    const accNote = makeInput(acc, "备注", { placeholder: "选填" });

    const repDir = pickDirection(rep), repStake = makeInput(rep, "桩号", stakeOpts);
    const repTime = makeTime(rep, "报修时间", nowHm());
    const repFac = makeSingle(rep, "设施类型", ["护栏板", "刺铁丝网", "声屏障", "标志牌", "轮廓标", "路面病害", "照明机电", "其他"]);
    const repUrg = makeSingle(rep, "紧急程度", ["常规", "紧急"]);
    const repDesc = makeInput(rep, "损坏描述", { rows: 2, placeholder: "填写损坏情况、数量或位置" });
    const repNote = makeInput(rep, "备注", { placeholder: "选填" });
    rep.appendChild(makeButton("打开完整报修表单 ›", "btn btn-sm btn-ghost-subtle", function () {
      const issues = App.Modules && App.Modules.issues;
      if (composing.size || !issues || !issues.openIssueModal) return;
      close();
      issues.openIssueModal(null, {
        eventTypes: ["设施报修"], stake: repDir() + getStake(repStake),
        description: repFac() + "：" + (repDesc.value.trim() || repFac() + "受损")
      });
    }));

    const reportBox = document.createElement("section");
    reportBox.className = "section-stack card";
    const reportTitle = document.createElement("strong"); reportTitle.textContent = "发群信息";
    const reportHint = document.createElement("span"); reportHint.className = "text-muted";
    reportHint.setAttribute("aria-live", "polite");
    const reportHead = makeRow(); reportHead.appendChild(reportTitle); reportHead.appendChild(reportHint);
    const resetReport = makeButton("按模板重置", "btn btn-sm btn-outline", function () {
      if (composing.size) return;
      if (document.activeElement === reportTa) reportTa.blur();
      const state = states[activeTab];
      state.manual = false;
      refreshPreview();
    });
    reportHead.appendChild(resetReport);
    reportBox.appendChild(reportHead);
    const reportTa = document.createElement("textarea");
    reportTa.className = "form-control"; reportTa.rows = 4; reportTa.style.fontSize = "16px";
    reportTa.setAttribute("aria-label", "发群信息");
    reportBox.appendChild(reportTa);
    followInput(reportTa, function () {
      if (reportTa.value === states[activeTab].text && !states[activeTab].manual) return;
      states[activeTab].manual = true;
      states[activeTab].text = reportTa.value;
      updatePreviewStatus();
    });
    reportTa.addEventListener("focusout", function () { global.setTimeout(refreshPreview, 0); });
    body.appendChild(reportBox);

    const templateDetails = document.createElement("details");
    const summary = document.createElement("summary"); summary.textContent = "模板自定义";
    templateDetails.appendChild(summary);
    const help = document.createElement("div");
    help.className = "text-muted"; help.textContent = "点击变量插入光标处。用 [[…]] 包住可选片段，变量缺失时整段省略。";
    templateDetails.appendChild(help);
    const variables = makeRow(); templateDetails.appendChild(variables);
    const templateTa = document.createElement("textarea");
    templateTa.className = "form-control"; templateTa.rows = 5; templateTa.style.fontSize = "16px"; templateTa.maxLength = 4000;
    templateTa.setAttribute("aria-label", "发群模板正文");
    templateDetails.appendChild(templateTa);
    let selection = [0, 0];
    function rememberSelection() { selection = [templateTa.selectionStart, templateTa.selectionEnd]; }
    ["select", "click", "keyup", "focusout"].forEach(function (name) { templateTa.addEventListener(name, rememberSelection); });
    followInput(templateTa, function () {
      rememberSelection();
      states[activeTab].template = templateTa.value;
      refreshPreview();
    });
    const templateActions = makeRow();
    function saveTemplate(reset) {
      if (composing.size) return;
      const state = states[activeTab];
      if (!reset && !templateTa.value.trim()) { App.UI.showToast("请输入模板正文", "warning"); return; }
      if (!db.saveDutyQuickSetting(activeTab, reset ? null : templateTa.value, scope)) {
        App.UI.showToast("模板保存失败，请检查存储或当前中队", "error");
        return;
      }
      if (reset) {
        if (document.activeElement === templateTa) templateTa.blur();
        state.template = DUTY_GROUP_TEMPLATES[activeTab];
        if (document.activeElement !== templateTa) templateTa.value = state.template;
        selection = [templateTa.value.length, templateTa.value.length];
      }
      refreshPreview();
      App.UI.showToast(reset ? "已恢复默认模板" : "已保存发群模板", "info");
    }
    templateActions.appendChild(makeButton("保存模板", "btn btn-sm btn-outline", function () { saveTemplate(false); }));
    templateActions.appendChild(makeButton("恢复默认模板", "btn btn-sm btn-ghost-subtle", function () { saveTemplate(true); }));
    templateDetails.appendChild(templateActions); body.appendChild(templateDetails);

    function buildFields() {
      if (activeTab === "obstacle") return {
        方向: obsDir(), 桩号: getStake(obsStake), 时间: obsTime.display(), 障碍物: obsOther.value.trim() || obsItem(),
        位置: obsPos.get(), 处置结果: obsDisp(), 数量: Math.max(1, qty.getValue()), 备注: obsNote.value
      };
      if (activeTab === "accident") return {
        方向: accDir(), 桩号: getStake(accStake), 时间: accArrived.display(), 接报时间: accReported.display(), 到场时间: accArrived.display(),
        车型: accVeh(), 车牌: accPlate.value.replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, "").toUpperCase(), 位置: accPos.get(),
        伤亡路产: accImpact(), 处置结果: assist.checked ? "协助交警处置中" : "", 备注: accNote.value
      };
      return {
        方向: repDir(), 桩号: getStake(repStake), 时间: repTime.display(), 设施: repFac(),
        紧急程度: repUrg(), 损坏情况: repDesc.value.trim(), 备注: repNote.value
      };
    }

    function getResponseMinutes() {
      const daily = App.HolidayDailyReport;
      const report = accReported.iso(), arrival = accArrived.iso();
      return report && arrival && daily ? daily.computeResponseMinutes(report, arrival, shift.shiftDate) : null;
    }

    function updatePreviewStatus() {
      reportHint.textContent = states[activeTab].manual ? "已手动修改" : "随表单更新";
      resetReport.hidden = !states[activeTab].manual;
    }

    function refreshPreview() {
      if (composing.size) return;
      if (activeTab === "accident") {
        const mins = getResponseMinutes();
        responseHint.textContent = mins === null ? "" : "到场用时：" + mins + " 分钟";
      }
      updatePreviewStatus();
      if (document.activeElement === reportTa) return;
      const state = states[activeTab];
      if (!state.manual) state.text = renderDutyGroupTemplate(state.template, buildFields());
      if (reportTa.value !== state.text) reportTa.value = state.text;
    }

    function syncTabs() {
      tabs.forEach(function (tab) {
        const selected = activeTab === tab.key;
        states[tab.key].tab.classList.toggle("is-active", selected);
        states[tab.key].tab.setAttribute("aria-selected", String(selected));
        states[tab.key].panel.hidden = !selected;
      });
      // 从词库管理返回后切换 Tab，也能立即使用刚保存的词条。
      if (activeTab === "accident") accPos.paint();
      if (activeTab === "obstacle") obsPos.paint();
      templateTa.value = states[activeTab].template;
      selection = [templateTa.value.length, templateTa.value.length];
      variables.textContent = "";
      DUTY_GROUP_FIELDS[activeTab].forEach(function (name) {
        const token = "{" + name + "}";
        variables.appendChild(makeButton(token, "chip-btn", function () {
          if (composing.size) return;
          if (document.activeElement === templateTa) { rememberSelection(); templateTa.blur(); }
          if (document.activeElement === templateTa) return;
          const at = selection[0], end = selection[1];
          const next = templateTa.value.slice(0, at) + token + templateTa.value.slice(end);
          if (next.length > templateTa.maxLength) return;
          templateTa.value = next;
          states[activeTab].template = next;
          selection = [at + token.length, at + token.length];
          templateTa.focus(); templateTa.setSelectionRange(selection[0], selection[1]);
          refreshPreview();
        }));
      });
      refreshPreview();
    }

    function getReportText(fields) {
      const state = states[activeTab];
      return state.manual ? state.text : renderDutyGroupTemplate(state.template, fields);
    }

    function saveEntry() {
      if (composing.size) return;
      const live = project && project.getScopeFilter();
      if (!scope || !live || !["orgId", "projectId", "squadId"].every(function (key) { return scope[key] === live[key]; })) {
        App.UI.showToast("当前中队已切换，请重新打开快速登记", "warning");
        return;
      }
      const activeTimeFields = activeTab === "accident" ? [accReported, accArrived] : [activeTab === "obstacle" ? obsTime : repTime];
      if (activeTimeFields.some(function (t) { return t.invalid(); })) {
        App.UI.showToast("请核对时间格式", "warning"); return;
      }
      const fields = buildFields();
      const text = getReportText(fields);
      const stake = fields.方向 + fields.桩号;
      const place = stake || "辖区路段";
      const now = Date.now();
      const issue = Object.assign({}, scope, {
        id: App.Utils.generateId("issue"), stake: stake, direction: fields.方向, source: "现场巡查",
        sourceRunId: App.PatrolRouteUI && App.PatrolRouteUI.getActiveRunId ? App.PatrolRouteUI.getActiveRunId() || "" : "",
        note: text, remindAt: "", imageIds: [], afterImageIds: [], shiftTeam: shift.crewName || "",
        progressLogs: [{ id: App.Utils.generateId("pl"), time: App.Utils.shortNow(), text: text }],
        closedAt: "", createdAt: now, updatedAt: now
      });
      let action = null;
      if (activeTab === "obstacle") {
        const cleared = /清理完毕/.test(fields.处置结果);
        issue.description = "[清障] " + [place, fields.位置, fields.障碍物].filter(Boolean).join(" ");
        issue.status = cleared ? "已闭环" : "跟进中";
        issue.closedAt = cleared ? now : "";
        issue.autoTags = issue.eventTypes = ["路面障碍物"];
        action = { scope: scope, category: "obstacle", direction: fields.方向, stake: fields.桩号,
          position: fields.位置, type: fields.障碍物, qty: fields.数量, text: text, handledAt: obsTime.iso() };
      } else if (activeTab === "accident") {
        issue.description = "[交通事故] " + [place, fields.车牌 + fields.车型, fields.位置].filter(Boolean).join(" ");
        issue.status = "跟进中";
        issue.autoTags = issue.eventTypes = ["交通事故"];
        issue.assistedPolice = assist.checked;
        if (accReported.iso()) issue.reportedAt = accReported.iso();
        if (accArrived.iso()) { issue.arrivedAt = accArrived.iso(); issue.reachedScene = true; }
        const mins = getResponseMinutes();
        if (mins !== null) issue.responseMinutes = mins;
      } else {
        issue.description = "[设施报修" + (fields.紧急程度 === "紧急" ? "·紧急" : "") + "] " +
          place + " " + fields.设施 + "：" + (fields.损坏情况 || fields.设施 + "受损");
        issue.status = "待处理";
        issue.eventTypes = ["设施报修"];
        issue.autoTags = ["设施报修", fields.设施];
        issue.reportedAt = repTime.iso();
        action = { scope: scope, category: "repair" };
      }
      if (App.PiiGuard?.blockSensitiveWrite([issue, action])) return;
      const shiftStats = App.Modules && App.Modules["shift-stats"];
      if (!shiftStats || !shiftStats.commitDutyQuickEntry || !shiftStats.commitDutyQuickEntry(issue, action, shift)) {
        App.UI.showToast("保存记录失败，表单和发群信息已保留", "error");
        return;
      }
      close();
      App.UI.showToast("已保存记录", "success");
    }

    const footer = document.createElement("div");
    footer.className = "section-stack";
    const buttons = makeRow();
    buttons.appendChild(makeButton("复制发群信息", "btn btn-outline", function () {
      if (composing.size) return;
      const text = getReportText(buildFields());
      if (!text.trim()) { App.UI.showToast("暂无发群信息可复制", "warning"); return; }
      App.Utils.copyText(text).then(function (ok) {
        App.UI.showToast(ok ? "已复制发群信息" : "复制失败，请长按文本手动复制", ok ? "info" : "error");
      });
    }));
    buttons.appendChild(makeButton("保存记录", "btn btn-primary", saveEntry));
    footer.appendChild(buttons);
    footer.appendChild(makeButton("其他类型（故障车 / 劝离 / 桥涵 / 完整快报器）›", "btn btn-sm btn-ghost-subtle", function () {
      if (composing.size) return;
      close();
      openQuickReportModal({ mode: "monitor" });
    }));
    const close = App.UI.openModal({ title: "当班快速登记", bodyEl: body, footerEl: footer });
    syncTabs();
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
    parseMonitorDispatchText: parseMonitorDispatchText,
    normalizeLaneControl: normalizeLaneControl,
    describeLaneControl: describeLaneControl,
    describeUnitTimes: describeUnitTimes,
    normalizeUnitTimelines: normalizeUnitTimelines,
    getShiftMonitorReports: function (date, shiftKey, scope, acceptedAt) {
      const project = App.ProjectConfig;
      const started = Date.parse(acceptedAt || "");
      return loadMonitorSendHistory().filter(item => !App.PiiGuard?.isSandboxPii(item)).filter(function (item) {
        if (!item || (scope && project && project.matchesScope && !project.matchesScope(item, scope))) return false;
        if (item.shiftDate && item.shiftKey) return item.shiftDate === date && item.shiftKey === shiftKey;
        const sent = Number(String(item.id || "").replace(/^msh_/, ""));
        return Boolean(item.monitorState && Number.isFinite(started) && sent >= started);
      });
    },
    mountMobileIncidentEditor: function (host, shift, onAdd) {
      const context = { shiftDate: shift.shiftDate, shiftKey: shift.shiftKey };
      const fields = new Map();
      const timing = () => Object.fromEntries([...fields].map(([key, field]) => [key, normalizeMonitorTime(field.input.value)]));
      const form = renderMonitorGroupPanel(host, context, shift.directions, {
        sendType: "accidentInit", mobileIncident: true
      }, {
        read: timing,
        restore: () => {},
        prefillRecovery: () => {
          const field = fields.get("reopenedAt");
          if (!field.composing() && !field.input.value.trim()) field.input.value = nowHHMM();
        }
      });
      const grid = document.createElement("div");
      grid.className = "qr-monitor-two";
      [["reportedAt", "事故接报"], ["arrivedAt", "我方到场"], ["reopenedAt", "事故恢复通行"], ["departedAt", "我方撤离"]].forEach(([key, label]) => {
        const field = monitorTimeField(label, shift.shiftDate, form.refreshText);
        fields.set(key, field);
        grid.appendChild(field.wrap);
      });
      host.appendChild(grid);
      host.appendChild(makeMonitorButton(shift.standalone ? "加入本条事故或处置" : "加入本条事故快报", function () {
        const payload = form.getActionPayload();
        if (!payload.text) return;
        const parser = App.Modules["mobile-squad"];
        const inferred = parser && parser.parseQuickReportText(payload.text, { directions: shift.directions }) || {};
        onAdd(Object.assign({}, inferred, {
          text: payload.text, direction: payload.direction || inferred.direction,
          stake: payload.stake || inferred.stake, plate: payload.plate || inferred.plate,
          vehicleType: payload.vehicleType, laneControl: payload.laneControl, unitTimelines: payload.unitTimelines,
          reportTiming: Object.assign({}, inferred.reportTiming, Object.fromEntries(Object.entries(timing()).filter(([, value]) => value))),
          type: !shift.standalone || /^accident/.test(payload.sendType) ? "交通事故" : inferred.type || payload.label,
          manual: true
        }));
      }));
      const capture = () => ({
        form: form.capture(), times: Object.fromEntries([...fields].map(([key, field]) => [key, field.input.value]))
      });
      const initial = capture();
      return {
        capture,
        refreshLaneLibrary: form.refreshLaneLibrary,
        restore: function (draft) {
          const state = draft || initial;
          fields.forEach((field, key) => { field.input.value = state.times && state.times[key] || ""; });
          form.restore(state.form, false);
        }
      };
    },
    openDutyQuickHubModal: openDutyQuickHubModal,
    openQuickReportModal: openQuickReportModal
  };
})(window);
