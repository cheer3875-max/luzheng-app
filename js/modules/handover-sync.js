(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const SHIFT_NAME_TO_KEY = {
    早班: "morning",
    中班: "middle",
    晚班: "night"
  };

  const VALID_STATUSES = ["待处理", "跟进中", "已闭环", "已销号"];
  const VALID_SOURCES = ["现场巡查", "会议要求", "监控转办"];
  function getValidSources() {
    if (App.CustomDB && typeof App.CustomDB.getList === "function") {
      return App.CustomDB.getList("issueSources");
    }
    return VALID_SOURCES;
  }

  /**
   * 规范化文本以便用于去重比对（忽略大小写与多余空白）。
   * @param {string} str - 原始字符串
   * @returns {string} 规范化键
   */
  function normalizeKey(str) {
    return String(str || "")
      .trim()
      .replace(/\s+/g, "")
      .toLowerCase();
  }

  /**
   * 解析“撞障碍物：N起（...）”行内的逐条记录。
   * @param {string} content - 括号内的内容
   * @returns {Array<object>} 撞障碍物记录数组
   */
  function parseObstacleEntries(content) {
    if (!content || !content.trim()) {
      return [];
    }
    return content
      .split(/[；;]/)
      .map(function (seg) {
        return seg.trim();
      })
      .filter(Boolean)
      .map(function (seg) {
        const parts = seg.split(/[，,]/).map(function (p) {
          return p.trim();
        });
        let plate = "";
        let time = "";
        let stake = "";
        let obstacle = "";
        let note = "";

        parts.forEach(function (part, idx) {
          if (!part) {
            return;
          }
          if (/^备注[:：]/.test(part)) {
            note = part.replace(/^备注[:：]/, "").trim();
          } else if (idx === 0) {
            plate = part.toUpperCase();
          } else if (/^\d{1,2}:\d{2}$/.test(part)) {
            time = part;
          } else if (/^K\d+/i.test(part)) {
            stake = part;
          } else if (!obstacle) {
            obstacle = part;
          } else {
            note = note ? note + " " + part : part;
          }
        });

        return {
          id: App.Utils.generateId("obs"),
          plate: plate,
          time: time,
          stake: stake,
          obstacle: obstacle,
          note: note
        };
      })
      .filter(function (hit) {
        return hit.plate !== "";
      });
  }

  /**
   * 解析进展串（如“12-22 14:20 已拍照；12-22 15:30 已围蔽”）为进展对象数组。
   * @param {string} raw - 进展文本
   * @returns {Array<{id: string, time: string, text: string}>} 进展列表
   */
  function parseProgressSegment(raw) {
    if (!raw || !raw.trim()) {
      return [];
    }
    return raw
      .split(/[；;]/)
      .map(function (seg) {
        return seg.trim();
      })
      .filter(Boolean)
      .map(function (seg) {
        const m = seg.match(/^(\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})\s+(.+)$/);
        if (m) {
          return {
            id: App.Utils.generateId("prg"),
            time: m[1].trim(),
            text: m[2].trim()
          };
        }
        return {
          id: App.Utils.generateId("prg"),
          time: "",
          text: seg
        };
      });
  }

  /**
   * 解析单行问题文本（兼容带编号清单行和单条分享行）。
   * 例：`1. [跟进中][现场巡查] 桩号：K2668+200 ｜ 护栏撞损（备注：xxx ｜ 进展：12-22 15:30 已通知养护）`
   * @param {string} rawLine - 原始文本行
   * @returns {object | null} 解析出的问题对象，非问题行返回 null
   */
  function parseIssueLine(rawLine) {
    let line = String(rawLine || "").trim();
    if (!line) {
      return null;
    }

    // 去掉开头的序号（如 "1. "、"1、"）
    line = line.replace(/^\d+[\.、]\s*/, "");

    // 必须包含至少一个 [状态] 或 [来源] 标签，避免误把普通备注当成问题
    const tagMatches = [];
    while (/^\[([^\]]+)\]/.test(line)) {
      const m = line.match(/^\[([^\]]+)\]\s*/);
      tagMatches.push(m[1].trim());
      line = line.slice(m[0].length);
    }
    if (tagMatches.length === 0 || !line) {
      return null;
    }

    let status = "待处理";
    let source = "";
    const validSrcs = getValidSources();
    tagMatches.forEach(function (tag) {
      if (VALID_STATUSES.indexOf(tag) !== -1) {
        status = tag === "已销号" ? "已闭环" : tag;
      } else if (validSrcs.indexOf(tag) !== -1) {
        source = tag;
      }
    });

    // 提取末尾括号内的（备注：... ｜ 进展：...）
    let note = "";
    let progressLogs = [];
    const tailMatch = line.match(/（([^（）]*(?:备注[:：]|进展[:：])[^（）]*)）\s*$/);
    if (tailMatch) {
      line = line.slice(0, tailMatch.index).trim();
      const extraSegments = tailMatch[1].split(/\s*[｜|]\s*/);
      extraSegments.forEach(function (seg) {
        if (/^备注[:：]/.test(seg)) {
          note = seg.replace(/^备注[:：]/, "").trim();
        } else if (/^进展[:：]/.test(seg)) {
          progressLogs = progressLogs.concat(parseProgressSegment(seg.replace(/^进展[:：]/, "")));
        }
      });
    }

    // 提取“桩号：xxx ｜ 问题描述”
    let stake = "";
    let description = line.trim();
    const stakeMatch = description.match(/^桩号[:：]\s*([^｜|]+?)\s*[｜|]\s*(.+)$/);
    if (stakeMatch) {
      stake = stakeMatch[1].trim();
      description = stakeMatch[2].trim();
    }

    if (!description) {
      return null;
    }

    return {
      description: description,
      stake: stake,
      source: source,
      status: status,
      note: note,
      progressLogs: progressLogs
    };
  }

  /**
   * 解析单行在施施工点交班文本。
   * 例：`1. [在施] 桩号：K2615+300 ｜ 上行 ｜ 路面坑槽修补（时段：08:00-17:30 ｜ 待整改：锥桶间距过大）`
   * @param {string} rawLine - 原始文本行
   * @returns {object | null} 解析出的施工点对象或 null
   */
  function parseConstructionSiteLine(rawLine) {
    let line = String(rawLine || "").trim();
    if (!line) {
      return null;
    }
    line = line.replace(/^\d+[\.、]\s*/, "");
    const tagMatch = line.match(/^\[(在施|施工待整改)\]\s*/);
    if (!tagMatch) {
      return null;
    }
    const status = tagMatch[1] === "施工待整改" ? "待整改" : "在施";
    line = line.slice(tagMatch[0].length).trim();

    let schedule = "";
    let pendingProblem = "";
    const tailMatch = line.match(/（([^（）]*(?:时段[:：]|待整改[:：])[^（）]*)）\s*$/);
    if (tailMatch) {
      line = line.slice(0, tailMatch.index).trim();
      tailMatch[1].split(/\s*[｜|]\s*/).forEach(function (seg) {
        if (/^时段[:：]/.test(seg)) {
          schedule = seg.replace(/^时段[:：]/, "").trim();
        } else if (/^待整改[:：]/.test(seg)) {
          pendingProblem = seg.replace(/^待整改[:：]/, "").trim();
        }
      });
    }

    const parts = line.split(/\s*[｜|]\s*/).map(function (p) {
      return p.trim();
    });
    let stake = "";
    let direction = "上行";
    let title = "";

    parts.forEach(function (part) {
      if (/^桩号[:：]/.test(part)) {
        stake = part.replace(/^桩号[:：]/, "").trim();
      } else if (part === "上行" || part === "下行" || part === "双向") {
        direction = part;
      } else if (!title) {
        title = part;
      }
    });

    if (!stake && !title) {
      return null;
    }

    return {
      stake: stake === "未填" ? "" : stake,
      direction: direction,
      title: title || "涉路施工",
      schedule: schedule,
      status: status,
      pendingProblem: pendingProblem
    };
  }

  /**
   * 统一解析微信群粘贴的交接班文本，同时提取“当班情况记录”、“在施施工点”与“事件跟踪清单”。
   * @param {string} rawText - 用户粘贴的纯文本
   * @returns {{shiftLog: object | null, issues: Array<object>, constructionSites: Array<object>}} 解析结果
   */
  function parseHandoverText(rawText) {
    const text = String(rawText || "").replace(/\r\n/g, "\n").trim();
    if (!text) {
      return { shiftLog: null, issues: [], constructionSites: [] };
    }

    const lines = text.split("\n").map(function (l) {
      return l.trim();
    });

    let shiftLog = null;
    const issues = [];
    const constructionSites = [];
    let hasShiftMarker = false;

    const shiftDraft = {
      date: "",
      shiftKey: "",
      vehicles: [],
      mobileVehicles: [],
      baseStartKm: "",
      baseEndKm: "",
      mobileKmList: [],
      totalDistance: 0,
      mobilePeople: 0,
      constructionChecks: 0,
      repairCount: 0,
      dailySummary: {
        facilityDefects: 0,
        constructionChecked: 0,
        constructionCorrected: 0,
        roadObstacles: 0,
        compensationAmount: 0,
        compensationCases: 0,
        accidentTotal: 0,
        accidentRoadDamage: 0,
        insuranceAmount: 0,
        insuranceCases: 0,
        illegalFound: 0,
        illegalCorrected: 0,
        brokenVehicleHelped: 0,
        enforcementNotified: 0,
        legalDocsIssued: 0,
        pedestriansRemoved: 0,
        medianBarrierRestored: 0,
        diversionCount: 0
      },
      obstacleHits: [],
      handoverNote: ""
    };

    lines.forEach(function (rawLine) {
      if (!rawLine) {
        return;
      }
      const line = rawLine.replace(/^[·•\-]\s*/, "").trim();
      if (!line) {
        return;
      }

      const shiftTitleMatch = line.match(/^(早班|中班|晚班|当班)数据[:：]?$/);
      if (
        shiftTitleMatch ||
        line.indexOf("路政上班统计与交接班报告") !== -1 ||
        line.indexOf("路政当班情况与交接班报告") !== -1
      ) {
        if (shiftTitleMatch && SHIFT_NAME_TO_KEY[shiftTitleMatch[1]]) {
          shiftDraft.shiftKey = SHIFT_NAME_TO_KEY[shiftTitleMatch[1]];
        }
        hasShiftMarker = true;
        return;
      }

      // 兼容新旧交接班首行：
      // 1) 2026-12-29  粤H91980，公里数195；
      // 2) 2026-12-29 中班 粤HCF410，公里数650 / 2026-12-29 晚班 粤H91980，接班5000
      const cleanHeaderLine = line.replace(/[；;]+$/, "").trim();
      const modernHead = cleanHeaderLine.match(/^(\d{4}-\d{1,2}-\d{1,2})(?:\s+(早班|中班|晚班))?(?:\s+([^，,]+))?(?:[，,]\s*(公里数|接班)\s*([0-9.]+))?/);
      if (modernHead && (modernHead[2] || modernHead[3] || modernHead[5])) {
        shiftDraft.date = modernHead[1];
        if (modernHead[2] && SHIFT_NAME_TO_KEY[modernHead[2]]) {
          shiftDraft.shiftKey = SHIFT_NAME_TO_KEY[modernHead[2]];
        }
        const vName = modernHead[3] ? modernHead[3].trim() : "";
        const kmKind = modernHead[4] || "";
        const kmNum = modernHead[5] || "";
        if (vName || kmNum) {
          shiftDraft.vehicles.push({
            id: App.Utils.generateId("veh"),
            role: "patrol",
            name: vName || "主巡查车",
            startKm: kmKind === "接班" ? kmNum : "",
            endKm: "",
            directKm: kmKind === "公里数" ? kmNum : ""
          });
          if (kmKind === "公里数" && Number(kmNum) > 0) {
            shiftDraft.totalDistance = Number(kmNum);
          }
        }
        hasShiftMarker = true;
        return;
      }

      // 优先尝试解析在施施工点行
      const parsedSite = parseConstructionSiteLine(line);
      if (parsedSite) {
        constructionSites.push(parsedSite);
        return;
      }

      // 尝试解析事件行
      const parsedIssue = parseIssueLine(line);
      if (parsedIssue) {
        issues.push(parsedIssue);
        return;
      }

      let m;
      if ((m = line.match(/^日期[:：]\s*(\d{4}-\d{1,2}-\d{1,2})/))) {
        shiftDraft.date = m[1];
        const inlineShift = line.match(/(早班|中班|晚班)/);
        if (inlineShift && SHIFT_NAME_TO_KEY[inlineShift[1]]) {
          shiftDraft.shiftKey = SHIFT_NAME_TO_KEY[inlineShift[1]];
        }
        hasShiftMarker = true;
      } else if ((m = line.match(/^班次[:：]\s*(早班|中班|晚班)/))) {
        shiftDraft.shiftKey = SHIFT_NAME_TO_KEY[m[1]] || "morning";
        hasShiftMarker = true;
      } else if ((m = line.match(/^机动班[（(]([^）)]+)[）)][:：]\s*([0-9.]+)\s*(?:km|公里)?/i))) {
        shiftDraft.vehicles.push({
          id: App.Utils.generateId("mveh"),
          teamType: "mobile",
          name: m[1].trim(),
          startKm: "",
          endKm: "",
          directKm: m[2]
        });
        hasShiftMarker = true;
      } else if ((m = line.match(/^(巡查车辆|当班车辆|机动班车辆|车辆)\[([^\]]+)\][:：]\s*(.+)$/))) {
        const vehGroup = m[1];
        const vehName = m[2].trim();
        const vehRest = m[3];
        const targetArr = vehGroup === "机动班车辆" ? shiftDraft.mobileVehicles : shiftDraft.vehicles;
        const rangeMatch = vehRest.match(/接班\s*([0-9.]+)\s*[→\-~至]+\s*交班\s*([0-9.]+)/);
        if (rangeMatch) {
          targetArr.push({
            id: App.Utils.generateId(vehGroup === "机动班车辆" ? "mveh" : "veh"),
            name: vehName,
            startKm: rangeMatch[1],
            endKm: rangeMatch[2],
            directKm: ""
          });
        } else {
          const distMatch = vehRest.match(/([0-9.]+)\s*公里/);
          targetArr.push({
            id: App.Utils.generateId(vehGroup === "机动班车辆" ? "mveh" : "veh"),
            name: vehName,
            startKm: "",
            endKm: "",
            directKm: distMatch ? distMatch[1] : ""
          });
        }
        hasShiftMarker = true;
      } else if (/^(?:车辆公里数\d*|主巡查车里程)[:：]/.test(line)) {
        const rangeMatch = line.match(/接班\s*([0-9.]+)\s*[→\-~至]+\s*交班\s*([0-9.]+)/);
        if (rangeMatch && !shiftDraft.baseStartKm && !shiftDraft.baseEndKm) {
          shiftDraft.baseStartKm = rangeMatch[1];
          shiftDraft.baseEndKm = rangeMatch[2];
        }
        hasShiftMarker = true;
      } else if (/^(?:机动班公里数\d*|机动班里程)[:：]/.test(line)) {
        // 解析“机动班公里数：50 公里（机动班1：30 公里；机动班2：20 公里）”或单值
        const detailMatch = line.match(/（(.+)）/);
        let parsedAny = false;
        if (detailMatch) {
          const itemMatches = detailMatch[1].match(/机动班\d*[:：]\s*([0-9.]+)/g);
          if (itemMatches && itemMatches.length > 0) {
            itemMatches.forEach(function (seg) {
              const numM = seg.match(/([0-9.]+)$/);
              if (numM) {
                shiftDraft.mobileKmList.push({ id: App.Utils.generateId("mkm"), km: numM[1] });
                parsedAny = true;
              }
            });
          }
        }
        if (!parsedAny) {
          const singleM = line.match(/^[^:：]+[:：]\s*([0-9.]+)/);
          if (singleM && Number(singleM[1]) > 0) {
            shiftDraft.mobileKmList.push({ id: App.Utils.generateId("mkm"), km: singleM[1] });
          }
        }
        hasShiftMarker = true;
      } else if ((m = line.match(/^机动班人数[:：]\s*(\d+)/))) {
        shiftDraft.mobilePeople = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^(?:本班)?总行驶里程[:：]\s*([0-9.]+)/))) {
        shiftDraft.totalDistance = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^处理路产损害赔偿[:：]\s*([0-9.]+)\s*元\s*\/\s*(\d+)\s*宗/))) {
        shiftDraft.dailySummary.compensationAmount = Number(m[1]) || 0;
        shiftDraft.dailySummary.compensationCases = Number(m[2]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^发生交通事故\/(?:其中)?涉及路产损害[:：]\s*(\d+)\s*宗\s*\/\s*(\d+)\s*宗/))) {
        shiftDraft.dailySummary.accidentTotal = Number(m[1]) || 0;
        shiftDraft.dailySummary.accidentRoadDamage = Number(m[2]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^处理路产保险理赔案件[:：]\s*([0-9.]+)\s*元\s*\/\s*(\d+)\s*宗/))) {
        shiftDraft.dailySummary.insuranceAmount = Number(m[1]) || 0;
        shiftDraft.dailySummary.insuranceCases = Number(m[2]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^发现违法行为[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.illegalFound = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^纠正违法行为[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.illegalCorrected = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^帮助故障车[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.brokenVehicleHelped = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^告知交通综合行政执法局处理案件[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.enforcementNotified = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^发出法律文书[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.legalDocsIssued = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^劝离行人[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.pedestriansRemoved = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^恢复中央活动栏杆[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.medianBarrierRestored = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^分流次数[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.diversionCount = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^冲卡车处置[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.rushGateCount = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^([粤桂湘赣闽浙苏沪京津渝冀豫云辽黑皖新鲁鄂甘晋蒙陕吉贵青藏川宁琼][A-Z][A-Z0-9]{4,6})[，,]\s*公里数\s*([0-9.]+)/i))) {
        shiftDraft.vehicles.push({
          id: App.Utils.generateId("veh"),
          role: "patrol",
          name: m[1].toUpperCase(),
          startKm: "",
          endKm: "",
          directKm: m[2]
        });
        hasShiftMarker = true;
      } else if ((m = line.match(/^发现报送道路、交安设施缺陷[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.facilityDefects = Number(m[1]) || 0;
        shiftDraft.repairCount = shiftDraft.dailySummary.facilityDefects;
        hasShiftMarker = true;
      } else if ((m = line.match(/^处理路面障碍物[:：]\s*(\d+)/))) {
        shiftDraft.dailySummary.roadObstacles = Number(m[1]) || 0;
        hasShiftMarker = true;
      } else if ((m = line.match(/^检查施工点[:：]\s*(\d+)\s*个(?:（纠正违规\s*(\d+)\s*次）)?/))) {
        shiftDraft.dailySummary.constructionChecked = Number(m[1]) || 0;
        shiftDraft.dailySummary.constructionCorrected = Number(m[2]) || 0;
        shiftDraft.constructionChecks = shiftDraft.dailySummary.constructionChecked;
        hasShiftMarker = true;
      } else if ((m = line.match(/^检查施工点\/纠正(?:违反公路施工安全作业规程|违规)行为[:：]\s*(\d+)\s*个\s*\/\s*(\d+)\s*次/))) {
        shiftDraft.dailySummary.constructionChecked = Number(m[1]) || 0;
        shiftDraft.dailySummary.constructionCorrected = Number(m[2]) || 0;
        shiftDraft.constructionChecks = shiftDraft.dailySummary.constructionChecked;
        hasShiftMarker = true;
      } else if ((m = line.match(/^施工检查[:：]\s*(\d+)/))) {
        shiftDraft.constructionChecks = Number(m[1]) || 0;
        shiftDraft.dailySummary.constructionChecked = shiftDraft.constructionChecks;
        hasShiftMarker = true;
      } else if ((m = line.match(/^报修处数[:：]\s*(\d+)/))) {
        shiftDraft.repairCount = Number(m[1]) || 0;
        shiftDraft.dailySummary.facilityDefects = shiftDraft.repairCount;
        hasShiftMarker = true;
      } else if ((m = line.match(/^撞障碍物[:：]\s*(\d+)起(?:（(.+)）)?/))) {
        shiftDraft.obstacleHits = m[2] ? parseObstacleEntries(m[2]) : [];
        hasShiftMarker = true;
      } else if ((m = line.match(/^交接班备注[:：]\s*(.+)$/))) {
        shiftDraft.handoverNote = m[1].trim() === "无" ? "" : m[1].trim();
        hasShiftMarker = true;
      }
    });

    if (hasShiftMarker && (shiftDraft.date || shiftDraft.shiftKey)) {
      if (!shiftDraft.date) {
        shiftDraft.date = App.Utils.formatDateOnly(new Date());
      }
      if (!shiftDraft.shiftKey) {
        shiftDraft.shiftKey = "morning";
      }
      if (shiftDraft.vehicles.length === 0 && (shiftDraft.baseStartKm || shiftDraft.baseEndKm)) {
        shiftDraft.vehicles.push({
          id: App.Utils.generateId("veh"),
          name: "主巡查车",
          startKm: shiftDraft.baseStartKm,
          endKm: shiftDraft.baseEndKm,
          directKm: ""
        });
      }
      if (!shiftDraft.totalDistance && App.Modules && App.Modules["shift-stats"] && App.Modules["shift-stats"].calculateMileageSummary) {
        shiftDraft.totalDistance = App.Modules["shift-stats"].calculateMileageSummary(shiftDraft).total;
      }
      shiftLog = shiftDraft;
    }

    return { shiftLog: shiftLog, issues: issues, constructionSites: constructionSites };
  }

  /**
   * 对比本机已有数据，计算交班导入的智能去重与合并计划（新增 / 更新合并 / 跳过重复）。
   * @param {{shiftLog: object | null, issues: Array<object>}} parsed - 解析结果
   * @param {object} existingData - 当前本机业务数据
   * @returns {{shiftPlan: object | null, issuePlans: Array<object>}} 去重合并计划
   */
  function buildImportPlan(parsed, existingData) {
    const data = existingData || App.Storage.createEmptyData();
    let shiftPlan = null;

    if (parsed.shiftLog) {
      const histList = Array.isArray(data.shiftHistory) ? data.shiftHistory : [];
      const legacyList = Array.isArray(data.shiftLogs) ? data.shiftLogs : [];
      const matchHist = histList.find(function (rec) {
        return rec && rec.date === parsed.shiftLog.date && rec.shiftKey === parsed.shiftLog.shiftKey;
      });
      const matchLegacy = legacyList.find(function (rec) {
        return rec && rec.date === parsed.shiftLog.date && rec.shiftKey === parsed.shiftLog.shiftKey;
      });
      const matchShift = matchHist || matchLegacy;
      shiftPlan = {
        mode: matchShift ? "update" : "new",
        incoming: parsed.shiftLog,
        existingId: matchShift ? matchShift.id : null,
        checked: true
      };
    }

    const existingIssues = data.issues || [];
    const issuePlans = (parsed.issues || []).map(function (inc) {
      const incDescKey = normalizeKey(inc.description);
      const incStakeKey = normalizeKey(inc.stake);

      // 优先匹配“桩号 + 描述”完全一致；若其中一方未填桩号且描述一致也视为同一问题，杜绝重复录入
      const existing = existingIssues.find(function (ex) {
        if (!ex) {
          return false;
        }
        const exDescKey = normalizeKey(ex.description);
        if (exDescKey !== incDescKey) {
          return false;
        }
        const exStakeKey = normalizeKey(ex.stake);
        return exStakeKey === incStakeKey || !exStakeKey || !incStakeKey;
      });

      if (!existing) {
        return {
          mode: "new",
          incoming: inc,
          existing: null,
          newLogs: inc.progressLogs || [],
          statusChanged: false,
          noteChanged: false,
          checked: true
        };
      }

      const exLogs =
        App.Modules && App.Modules.issues
          ? App.Modules.issues.normalizeProgressLogs(existing.progressLogs)
          : Array.isArray(existing.progressLogs)
            ? existing.progressLogs
            : [];
      const exLogKeys = new Set(
        exLogs.map(function (l) {
          return normalizeKey(l.text);
        })
      );

      const newLogs = (inc.progressLogs || []).filter(function (l) {
        return !exLogKeys.has(normalizeKey(l.text));
      });

      const statusChanged = Boolean(inc.status) && inc.status !== existing.status;
      const noteChanged = Boolean(inc.note) && normalizeKey(inc.note) !== normalizeKey(existing.note);
      const stakeAdded = Boolean(inc.stake) && !existing.stake;

      if (newLogs.length === 0 && !statusChanged && !noteChanged && !stakeAdded) {
        return {
          mode: "same",
          incoming: inc,
          existing: existing,
          newLogs: [],
          statusChanged: false,
          noteChanged: false,
          checked: false
        };
      }

      return {
        mode: "update",
        incoming: inc,
        existing: existing,
        newLogs: newLogs,
        statusChanged: statusChanged,
        noteChanged: noteChanged,
        stakeAdded: stakeAdded,
        checked: true
      };
    });

    const existingSites = Array.isArray(data.constructionSites) ? data.constructionSites : [];
    const sitePlans = (parsed.constructionSites || []).map(function (inc) {
      const incKey = normalizeKey(inc.stake) + "||" + normalizeKey(inc.title);
      const existing = existingSites.find(function (ex) {
        return ex && ex.status !== "已结束" && normalizeKey(ex.stake) + "||" + normalizeKey(ex.title) === incKey;
      });
      if (!existing) {
        return {
          mode: "new",
          incoming: inc,
          existing: null,
          checked: true
        };
      }
      return {
        mode: "same",
        incoming: inc,
        existing: existing,
        checked: false
      };
    });

    return { shiftPlan: shiftPlan, issuePlans: issuePlans, sitePlans: sitePlans };
  }

  /**
   * 按用户勾选的导入计划执行合并落库，返回各项导入统计。
   * @param {{shiftPlan: object | null, issuePlans: Array<object>}} plan - 导入计划
   * @param {object} targetData - 目标业务数据对象
   * @returns {{shiftImported: boolean, issuesAdded: number, issuesUpdated: number, issuesSkipped: number}} 导入结果统计
   */
  function applyImportPlan(plan, targetData) {
    const now = Date.now();
    let shiftImported = false;
    let issuesAdded = 0;
    let issuesUpdated = 0;
    let issuesSkipped = 0;

    if (plan.shiftPlan && plan.shiftPlan.checked) {
      const inc = plan.shiftPlan.incoming;
      if (!Array.isArray(targetData.shiftLogs)) targetData.shiftLogs = [];
      if (!Array.isArray(targetData.shiftHistory)) targetData.shiftHistory = [];
      const shiftNames = { morning: "早班", middle: "中班", night: "晚班" };
      const recId = plan.shiftPlan.existingId || App.Utils.generateId("shift");
      const record = Object.assign({}, inc, {
        id: recId,
        shiftName: shiftNames[inc.shiftKey] || "当班",
        crewName: inc.crewName || (typeof App.getCurrentShiftTeam === "function" ? App.getCurrentShiftTeam() : ""),
        createdAt: now,
        updatedAt: now
      });

      const upsertArr = function (arr) {
        const has = arr.some(function (x) { return x && x.id === recId; });
        if (has) {
          return arr.map(function (item) {
            if (item && item.id === recId) {
              return Object.assign({}, item, record, { createdAt: item.createdAt || now });
            }
            return item;
          });
        }
        arr.unshift(record);
        return arr;
      };
      targetData.shiftHistory = upsertArr(targetData.shiftHistory);
      targetData.shiftLogs = upsertArr(targetData.shiftLogs);
      shiftImported = true;
    }

    (plan.issuePlans || []).forEach(function (itemPlan) {
      if (itemPlan.mode === "same" || !itemPlan.checked) {
        issuesSkipped += 1;
        return;
      }

      if (itemPlan.mode === "new") {
        const inc = itemPlan.incoming;
        const normalizedStatus = inc.status === "已销号" ? "已闭环" : inc.status || "待处理";
        targetData.issues.unshift({
          id: App.Utils.generateId("issue"),
          description: inc.description,
          stake: inc.stake || "",
          source: inc.source || "",
          status: normalizedStatus,
          note: inc.note || "",
          remindAt: "",
          progressLogs: (inc.progressLogs || []).slice(),
          closedAt: normalizedStatus === "已闭环" ? now : "",
          createdAt: now,
          updatedAt: now
        });
        issuesAdded += 1;
        return;
      }

      if (itemPlan.mode === "update" && itemPlan.existing) {
        const ex = itemPlan.existing;
        const inc = itemPlan.incoming;
        if (itemPlan.statusChanged) {
          const normalizedStatus = inc.status === "已销号" ? "已闭环" : inc.status;
          ex.status = normalizedStatus;
          ex.closedAt = normalizedStatus === "已闭环" ? ex.closedAt || now : "";
        }
        if (itemPlan.noteChanged) {
          ex.note = inc.note;
        }
        if (itemPlan.stakeAdded) {
          ex.stake = inc.stake;
        }
        if (itemPlan.newLogs && itemPlan.newLogs.length > 0) {
          const baseLogs = Array.isArray(ex.progressLogs) ? ex.progressLogs.slice() : [];
          ex.progressLogs = baseLogs.concat(itemPlan.newLogs);
        }
        ex.updatedAt = now;
        issuesUpdated += 1;
      }
    });

    let sitesAdded = 0;
    (plan.sitePlans || []).forEach(function (sp) {
      if (sp.mode !== "new" || !sp.checked) {
        return;
      }
      if (!Array.isArray(targetData.constructionSites)) {
        targetData.constructionSites = [];
      }
      const inc = sp.incoming;
      const rectLogs = inc.pendingProblem
        ? [
            {
              id: App.Utils.generateId("crect"),
              time: "",
              problem: inc.pendingProblem,
              action: "",
              resolved: false,
              resolvedAt: "",
              imageIds: []
            }
          ]
        : [];
      targetData.constructionSites.unshift({
        id: App.Utils.generateId("csite"),
        stake: inc.stake || "",
        direction: inc.direction || "上行",
        title: inc.title || "涉路施工",
        schedule: inc.schedule || "",
        contractor: "",
        status: inc.status || "在施",
        lastCheckedAt: "",
        lastCheckShiftDate: "",
        lastCheckShiftKey: "",
        lastCheckResult: "",
        countedShiftTokens: [],
        rectifyLogs: rectLogs,
        createdAt: now,
        updatedAt: now
      });
      sitesAdded += 1;
    });

    return {
      shiftImported: shiftImported,
      issuesAdded: issuesAdded,
      issuesUpdated: issuesUpdated,
      issuesSkipped: issuesSkipped,
      sitesAdded: sitesAdded
    };
  }

  /**
   * 打开“粘贴导入交班”弹窗：支持一键读取剪贴板或粘贴文本，预览去重合并后一键导入。
   * @returns {void}
   */
  function openImportModal(prefillText) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent =
      "支持粘贴「交接班报告」「未闭环事件清单」，若粘贴的是「监控群清障流水 / WPS施工计划表 / 机动班汇报」也将智能识别并一键跳转对应解析器。";
    body.appendChild(tip);

    const textarea = document.createElement("textarea");
    textarea.className = "form-control";
    textarea.style.minHeight = "130px";
    textarea.placeholder = "在此长按粘贴交接班报告、问题清单或巡查文本...";
    if (typeof prefillText === "string" && prefillText.trim()) {
      textarea.value = prefillText;
    }

    const readClipBtn = document.createElement("button");
    readClipBtn.type = "button";
    readClipBtn.className = "btn btn-sm btn-secondary";
    readClipBtn.textContent = "读取剪贴板";
    readClipBtn.addEventListener("click", function () {
      if (navigator.clipboard && typeof navigator.clipboard.readText === "function") {
        navigator.clipboard.readText().then(
          function (txt) {
            if (!txt) {
              App.UI.showToast("剪贴板为空，请先复制交班文字", "warning");
              return;
            }
            textarea.value = txt;
            runParsePreview();
          },
          function () {
            App.UI.showToast("浏览器限制自动读取，请在下方输入框长按手动粘贴", "info");
            textarea.focus();
          }
        );
      } else {
        App.UI.showToast("请在下方输入框长按粘贴文本", "info");
        textarea.focus();
      }
    });

    body.appendChild(App.UI.createFormGroup("粘贴交接班文本", textarea, { rightEl: readClipBtn }));

    const parseBtn = document.createElement("button");
    parseBtn.type = "button";
    parseBtn.className = "btn btn-secondary btn-block";
    parseBtn.textContent = "识别并预览去重结果";
    body.appendChild(parseBtn);

    const previewBox = document.createElement("div");
    previewBox.className = "section-stack";
    body.appendChild(previewBox);

    let currentPlan = null;

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary";
    confirmBtn.textContent = "确认导入";
    confirmBtn.disabled = true;

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);

    function runParsePreview() {
      previewBox.textContent = "";
      const raw = textarea.value.trim();
      if (!raw) {
        currentPlan = null;
        confirmBtn.disabled = true;
        App.UI.showToast("请先粘贴交接班文本", "warning");
        return;
      }

      const parsed = parseHandoverText(raw);
      if (!parsed.shiftLog && parsed.issues.length === 0 && (parsed.constructionSites || []).length === 0) {
        currentPlan = null;
        confirmBtn.disabled = true;
        const intent = App.ActionBus && typeof App.ActionBus.detectPasteIntent === "function"
          ? App.ActionBus.detectPasteIntent(raw)
          : { kind: "unknown" };
        if (intent.kind && intent.kind !== "unknown" && intent.kind !== "handover") {
          const routeCard = document.createElement("div");
          routeCard.className = "card";
          routeCard.style.cssText = "border-color:var(--primary);background:var(--primary-soft);";
          const rtTitle = document.createElement("div");
          rtTitle.style.cssText = "font-weight:700;margin-bottom:6px;color:var(--primary-dark);";
          rtTitle.textContent = "已智能识别为「" + intent.label + "」";
          const rtBtn = document.createElement("button");
          rtBtn.type = "button";
          rtBtn.className = "btn btn-primary btn-block";
          rtBtn.textContent = "一键转入「" + intent.label + "」处理 ›";
          rtBtn.addEventListener("click", function () {
            App.ActionBus.routePasteToTarget(intent.kind, raw, close);
          });
          routeCard.appendChild(rtTitle);
          routeCard.appendChild(rtBtn);
          previewBox.appendChild(routeCard);
          return;
        }
        previewBox.appendChild(
          App.UI.createEmptyState(
            "未识别到标准交接班、施工点或事件条目",
            "请确认粘贴的是本工作台生成的交接班报告（含「当班数据」）、施工点清单或带 [状态] 标记的事件清单。"
          )
        );
        return;
      }

      currentPlan = buildImportPlan(parsed, App.getData());

      // 渲染当班情况识别预览
      if (currentPlan.shiftPlan) {
        const sp = currentPlan.shiftPlan;
        const shiftLabelMap = { morning: "早班", middle: "中班", night: "晚班" };
        const row = document.createElement("label");
        row.className = "routine-item";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "routine-checkbox";
        cb.checked = sp.checked;
        cb.addEventListener("change", function () {
          sp.checked = cb.checked;
        });

        const info = document.createElement("div");
        info.className = "routine-body";
        const headLine = document.createElement("div");
        headLine.className = "badge-row";
        headLine.appendChild(App.UI.createBadge(sp.mode === "new" ? "新增班次" : "更新同班次", sp.mode === "new" ? "primary" : "warning"));
        const titleTxt = document.createElement("strong");
        titleTxt.textContent = sp.incoming.date + " " + (shiftLabelMap[sp.incoming.shiftKey] || "班次");
        headLine.appendChild(titleTxt);
        info.appendChild(headLine);

        const sub = document.createElement("div");
        sub.className = "text-muted";
        sub.style.marginTop = "4px";
        sub.textContent =
          "总里程 " +
          sp.incoming.totalDistance +
          " km · 机动班 " +
          (sp.incoming.mobilePeople || 0) +
          " 人 · 报修 " +
          (sp.incoming.repairCount || 0) +
          " 处 · 撞障碍物 " +
          (sp.incoming.obstacleHits || []).length +
          " 起";
        info.appendChild(sub);

        row.appendChild(cb);
        row.appendChild(info);
        previewBox.appendChild(row);
      }

      // 渲染问题去重合并预览
      if (currentPlan.issuePlans.length > 0) {
        const addedN = currentPlan.issuePlans.filter(function (x) {
          return x.mode === "new";
        }).length;
        const updatedN = currentPlan.issuePlans.filter(function (x) {
          return x.mode === "update";
        }).length;
        const sameN = currentPlan.issuePlans.filter(function (x) {
          return x.mode === "same";
        }).length;

        const sumLine = document.createElement("div");
        sumLine.className = "text-muted";
        sumLine.textContent =
          "识别到事件 " +
          currentPlan.issuePlans.length +
          " 条：新增 " +
          addedN +
          " · 合并进展/状态 " +
          updatedN +
          " · 跳过重复 " +
          sameN;
        previewBox.appendChild(sumLine);

        currentPlan.issuePlans.forEach(function (ip) {
          const row = document.createElement("label");
          row.className = "routine-item" + (ip.mode === "same" ? " is-done" : "");

          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.className = "routine-checkbox";
          cb.checked = ip.checked;
          cb.disabled = ip.mode === "same";
          cb.addEventListener("change", function () {
            ip.checked = cb.checked;
          });

          const info = document.createElement("div");
          info.className = "routine-body";

          const topLine = document.createElement("div");
          topLine.className = "badge-row";
          if (ip.mode === "new") {
            topLine.appendChild(App.UI.createBadge("新增", "primary"));
          } else if (ip.mode === "update") {
            topLine.appendChild(App.UI.createBadge("合并更新", "warning"));
          } else {
            topLine.appendChild(App.UI.createBadge("已存在·跳过", "neutral"));
          }
          topLine.appendChild(App.UI.createBadge(ip.incoming.status, "neutral"));
          info.appendChild(topLine);

          const descEl = document.createElement("div");
          descEl.style.fontWeight = "600";
          descEl.style.marginTop = "4px";
          descEl.textContent = (ip.incoming.stake ? "[" + ip.incoming.stake + "] " : "") + ip.incoming.description;
          info.appendChild(descEl);

          if (ip.mode === "update") {
            const diffParts = [];
            if (ip.statusChanged) {
              diffParts.push("状态变更：" + ip.existing.status + " → " + ip.incoming.status);
            }
            if (ip.newLogs.length > 0) {
              diffParts.push("新增 " + ip.newLogs.length + " 条进展");
            }
            if (ip.noteChanged) {
              diffParts.push("更新备注");
            }
            const diffEl = document.createElement("div");
            diffEl.className = "text-muted";
            diffEl.textContent = diffParts.join("；");
            info.appendChild(diffEl);
          }

          row.appendChild(cb);
          row.appendChild(info);
          previewBox.appendChild(row);
        });
      }

      // 渲染在施施工点导入预览
      if (currentPlan.sitePlans && currentPlan.sitePlans.length > 0) {
        const siteLine = document.createElement("div");
        siteLine.className = "text-muted";
        siteLine.textContent = "识别到在施施工点 " + currentPlan.sitePlans.length + " 处：";
        previewBox.appendChild(siteLine);

        currentPlan.sitePlans.forEach(function (sp) {
          const row = document.createElement("label");
          row.className = "routine-item" + (sp.mode === "same" ? " is-done" : "");
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.className = "routine-checkbox";
          cb.checked = sp.checked;
          cb.disabled = sp.mode === "same";
          cb.addEventListener("change", function () {
            sp.checked = cb.checked;
          });
          const info = document.createElement("div");
          info.className = "routine-body";
          const topLine = document.createElement("div");
          topLine.className = "badge-row";
          topLine.appendChild(
            App.UI.createBadge(sp.mode === "new" ? "新增施工点" : "已存在·跳过", sp.mode === "new" ? "primary" : "neutral")
          );
          topLine.appendChild(App.UI.createBadge(sp.incoming.direction, "neutral"));
          info.appendChild(topLine);

          const descEl = document.createElement("div");
          descEl.style.fontWeight = "600";
          descEl.style.marginTop = "4px";
          descEl.textContent =
            (sp.incoming.stake ? "[" + sp.incoming.stake + "] " : "") +
            sp.incoming.title +
            (sp.incoming.schedule ? "（" + sp.incoming.schedule + "）" : "");
          info.appendChild(descEl);

          row.appendChild(cb);
          row.appendChild(info);
          previewBox.appendChild(row);
        });
      }

      const hasActionable =
        Boolean(currentPlan.shiftPlan && currentPlan.shiftPlan.checked) ||
        (currentPlan.sitePlans || []).some(function (x) {
          return x.checked;
        }) ||
        currentPlan.issuePlans.some(function (x) {
          return x.checked;
        });
      confirmBtn.disabled = !hasActionable;
    }

    parseBtn.addEventListener("click", runParsePreview);

    const close = App.UI.openModal({
      title: "粘贴速录/导入",
      bodyEl: body,
      footerEl: footer
    });
    if (typeof prefillText === "string" && prefillText.trim()) {
      runParsePreview();
    }

    cancelBtn.addEventListener("click", close);
    confirmBtn.addEventListener("click", function () {
      if (!currentPlan) {
        return;
      }
      const res = applyImportPlan(currentPlan, App.getData());
      App.commitData();
      close();

      const parts = [];
      if (res.shiftImported) {
        parts.push("当班记录 1 条");
      }
      if (res.sitesAdded > 0) {
        parts.push("新增施工点 " + res.sitesAdded + " 处");
      }
      if (res.issuesAdded > 0) {
        parts.push("新增事件 " + res.issuesAdded + " 条");
      }
      if (res.issuesUpdated > 0) {
        parts.push("合并更新 " + res.issuesUpdated + " 条");
      }
      if (res.issuesSkipped > 0) {
        parts.push("跳过重复 " + res.issuesSkipped + " 条");
      }
      App.UI.showToast("导入完成：" + (parts.join("，") || "无新增变更"), "success");
    });
  }

  App.HandoverSync = {
    parseHandoverText: parseHandoverText,
    buildImportPlan: buildImportPlan,
    applyImportPlan: applyImportPlan,
    openImportModal: openImportModal
  };
})(window);
