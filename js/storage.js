(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 主业务数据、快捷标签、班次侧重点提醒、当班草稿、常用车辆与固定日提醒按独立键名存储，均保持初始为空表
  const DATA_KEY = "luzheng_workbench_data_v1";
  const QUICK_TAGS_KEY = "luzheng_issue_quick_tags_v1";
  const COMP_QUICK_TAGS_KEY = "luzheng_comp_quick_tags";
  const DEFAULT_COMP_QUICK_TAGS = [
    "单面波形钢板",
    "防阻块",
    "立柱",
    "Gr-SB-2E",
    "水马",
    "预制块砌体"
  ];
  const SHIFT_REMINDERS_KEY = "luzheng_shift_reminders_v1";
  const SHIFT_DRAFT_KEY = "luzheng_shift_draft";
  const VEHICLES_KEY = "luzheng_vehicles";
  const SERVICE_AREAS_KEY = "luzheng_service_areas";
  const WEEKDAY_REMINDERS_KEY = "luzheng_weekday_reminders";
  const LAST_BACKUP_KEY = "luzheng_last_backup_at";
  const SQUAD_SETTINGS_KEY = "luzheng_squad_settings_v1";
  const SCHEMA_VERSION = 1;

  /** @type {Function | null} */
  let errorListener = null;
  let mainDataReadState = "unchecked";
  let damagedMainDataText = null;

  /**
   * 创建全新的空业务数据结构，保证空表启动且无任何假数据。
   * @returns {object} 空业务数据对象
   */
  function createEmptyData() {
    return {
      version: SCHEMA_VERSION,
      issues: [],
      compensations: [],
      priceMemory: [],
      lastCompensationPlate: "",
      controlZone: {
        records: [],
        projects: [],
        villages: [],
        focusAreas: []
      },
      routine: {
        templates: [],
        months: {},
        items: [],
        resetKeys: {
          daily: "",
          weekly: "",
          monthly: ""
        }
      },
      contacts: [],
      contactCategories: [],
      riskTypes: [],
      shiftLogs: [],
      shiftHistory: [],
      vehicleMemory: [],
      newsIdeas: [],
      studyDocs: [],
      constructionSites: [],
      constructionActionLogs: [],
      serviceAreaLogs: [],
      underBridgeSites: [],
      emergencyAssets: [],
      tunnelChecks: []
    };
  }

  /**
   * 创建全新的三班次侧重点提醒空对象，保证初始为空状态。
   * @returns {{morning: string[], middle: string[], night: string[]}} 空班次提醒对象
   */
  function createEmptyShiftReminders() {
    return {
      morning: [],
      middle: [],
      night: []
    };
  }

  /**
   * 规范化三班次自定义提醒对象，过滤非法或空白条目。
   * @param {unknown} raw - 原始对象
   * @returns {{morning: string[], middle: string[], night: string[]}} 清洗后的三班次提醒
   */
  function normalizeShiftReminders(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return createEmptyShiftReminders();
    }
    return {
      morning: normalizeStringArray(raw.morning),
      middle: normalizeStringArray(raw.middle),
      night: normalizeStringArray(raw.night)
    };
  }

  /**
   * 注册存储异常回调，用于在界面顶部显式提醒用户。
   * @param {Function} callback - 接收中文错误文案的回调函数
   * @returns {void}
   */
  function setErrorListener(callback) {
    errorListener = typeof callback === "function" ? callback : null;
  }

  /**
   * 统一上报存储异常，避免静默失败。
   * @param {string} message - 展示给用户的简体中文错误提示
   * @param {unknown} error - 原始异常对象
   * @returns {void}
   */
  function reportError(message, error) {
    console.error("[luzheng-storage]", message, error);
    if (errorListener) {
      errorListener(message);
    }
  }

  /**
   * 过滤数组中的 null 或非对象脏条目，防止损坏的 JSON 备份导致渲染崩溃。
   * @param {unknown} list - 原始值
   * @returns {Array<object>} 仅包含有效对象的数组
   */
  function normalizeObjectArray(list) {
    if (!Array.isArray(list)) {
      return [];
    }
    return list.filter(function (item) {
      return Boolean(item) && typeof item === "object" && !Array.isArray(item);
    });
  }

  /**
   * 规范化月度任务映射表，确保每个月份下均为有效对象数组。
   * @param {unknown} rawMonths - 原始月份映射
   * @returns {Record<string, Array<object>>} 清洗后的月份任务表
   */
  function normalizeRoutineMonths(rawMonths) {
    if (!rawMonths || typeof rawMonths !== "object" || Array.isArray(rawMonths)) {
      return {};
    }
    const result = {};
    Object.keys(rawMonths).forEach(function (monthKey) {
      result[monthKey] = normalizeObjectArray(rawMonths[monthKey]);
    });
    return result;
  }

  /**
   * 规范化外业周期固定工作清单数组，过滤非法条目并补全必要字段。
   * @param {unknown} rawItems - 原始清单数组
   * @returns {Array<object>} 清洗后的固定工作条目列表
   */
  function normalizeRoutineItems(rawItems) {
    const validCycles = { daily: true, weekly: true, monthly: true, special: true };
    return normalizeObjectArray(rawItems)
      .map(function (item, idx) {
        const title = typeof item.title === "string" ? item.title.trim() : "";
        if (!title) {
          return null;
        }
        const cycle = validCycles[item.cycle] ? item.cycle : "daily";
        const orderNum = Number(item.order);
        const dayNum = Number(item.dayOfMonth);
        const out = {
          id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : "rt_" + (idx + 1),
          order: Number.isFinite(orderNum) && orderNum > 0 ? Math.floor(orderNum) : idx + 1,
          title: title,
          cycle: cycle,
          note: typeof item.note === "string" ? item.note.trim() : "",
          completed: Boolean(item.completed),
          completedAt: typeof item.completedAt === "string" ? item.completedAt.trim() : "",
          presetKey: typeof item.presetKey === "string" ? item.presetKey.trim() : ""
        };
        if (item.isPinnedReminder === true) out.isPinnedReminder = true;
        ["taskTag", "orgId", "projectId", "squadId"].forEach(function (field) {
          if (typeof item[field] === "string" && item[field].trim()) out[field] = item[field].trim();
        });
        if (Number(item.updatedAt) > 0 && Number.isFinite(Number(item.updatedAt))) out.updatedAt = Number(item.updatedAt);
        const vms = item.vmsCompletion;
        if (vms && (vms.source === "auto" || vms.source === "manual") &&
            typeof vms.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(vms.date) && typeof vms.scopeKey === "string") {
          out.vmsCompletion = { source: vms.source, date: vms.date, scopeKey: vms.scopeKey };
        }
        if (typeof item.source === "string" && item.source.trim()) out.source = item.source.trim();
        if (typeof item.dueDate === "string" && item.dueDate.trim()) out.dueDate = item.dueDate.trim();
        if (Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= 31) out.dayOfMonth = Math.floor(dayNum);
        if (typeof item.completedPeriodKey === "string" && item.completedPeriodKey.trim()) out.completedPeriodKey = item.completedPeriodKey.trim();
        if (typeof item.archivedAt === "string" && item.archivedAt.trim()) out.archivedAt = item.archivedAt.trim();
        if (Array.isArray(item.milestones)) {
          out.milestones = item.milestones
            .filter(function (m) { return m && typeof m === "object" && m.label && m.dueDate; })
            .map(function (m, mi) {
              const nm = {
                id: typeof m.id === "string" && m.id.trim() ? m.id.trim() : "ms_" + (mi + 1),
                label: String(m.label).trim(),
                dueDate: String(m.dueDate).trim()
              };
              if (typeof m.completedAt === "string" && m.completedAt.trim()) nm.completedAt = m.completedAt.trim();
              return nm;
            });
        }
        return out;
      })
      .filter(Boolean);
  }

  /**
   * 规范化固定工作各周期上次自动重置标识。
   * @param {unknown} rawResetKeys - 原始重置标识对象
   * @returns {{daily: string, weekly: string, monthly: string}} 清洗后的周期重置标识
   */
  function normalizeRoutineResetKeys(rawResetKeys) {
    if (!rawResetKeys || typeof rawResetKeys !== "object" || Array.isArray(rawResetKeys)) {
      return { daily: "", weekly: "", monthly: "" };
    }
    return {
      daily: typeof rawResetKeys.daily === "string" ? rawResetKeys.daily.trim() : "",
      weekly: typeof rawResetKeys.weekly === "string" ? rawResetKeys.weekly.trim() : "",
      monthly: typeof rawResetKeys.monthly === "string" ? rawResetKeys.monthly.trim() : ""
    };
  }

  /**
   * 规范化建控区动态巡查台账记录，并向后兼容旧版 projects / focusAreas 历史数据（按 id 去重平滑迁移）。
   * @param {object} cz - 原始 controlZone 对象
   * @returns {Array<object>} 规范化后的全类型建控区台账数组
   */
  function normalizeControlZoneRecords(cz) {
    const validCategories = {
      "建构筑物/施工": true,
      "广告/堆放/其他": true,
      "管线/公用设施": true,
      "重点区域/界桩": true
    };
    const validDirections = { 上行: true, 下行: true, 两侧: true };
    const validStatuses = {
      正常监控: true,
      待核查: true,
      跟进整改: true,
      已闭环: true,
      已移交执法: true
    };

    const records = [];
    const seenIds = new Set();

    normalizeObjectArray(cz.records).forEach(function (item, idx) {
      const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : "cz_" + (idx + 1);
      if (seenIds.has(id)) {
        return;
      }
      seenIds.add(id);
      records.push({
        id: id,
        category: typeof item.category === "string" && item.category.trim() ? item.category.trim() : "建构筑物/施工",
        stake: typeof item.stake === "string" ? item.stake.trim() : "",
        direction: typeof item.direction === "string" && item.direction.trim() ? item.direction.trim() : "双向",
        title: typeof item.title === "string" ? item.title.trim() : "",
        distanceMeters: item.distanceMeters !== undefined && item.distanceMeters !== null ? String(item.distanceMeters).trim() : "",
        contactId: typeof item.contactId === "string" ? item.contactId.trim() : "",
        contactName: typeof item.contactName === "string" ? item.contactName.trim() : "",
        contactPhone: typeof item.contactPhone === "string" ? item.contactPhone.trim() : "",
        status: validStatuses[item.status] ? item.status : "正常监控",
        note: typeof item.note === "string" ? item.note.trim() : "",
        imageIds: Array.isArray(item.imageIds) ? item.imageIds.filter(function (x) { return typeof x === "string" && x.trim(); }) : [],
        lastReviewedAt: typeof item.lastReviewedAt === "string" ? item.lastReviewedAt.trim() : "",
        createdAt: Number(item.createdAt) || Number(item.updatedAt) || Date.now(),
        updatedAt: Number(item.updatedAt) || Number(item.createdAt) || Date.now()
      });
    });

    // 若存在旧版未迁移的施工项目，自动兼容映射为“建构筑物/施工”
    normalizeObjectArray(cz.projects).forEach(function (p, idx) {
      const legacyId = "legacy_proj_" + (p.id || idx + 1);
      if (seenIds.has(legacyId) || (p.id && seenIds.has(p.id))) {
        return;
      }
      seenIds.add(legacyId);
      const mappedStatus =
        p.permitStatus === "无证违规" ? "跟进整改" : p.permitStatus === "已许可" ? "正常监控" : "待核查";
      const noteParts = [
        p.permitNo ? "许可文号：" + p.permitNo : "",
        p.startDate || p.endDate ? "工期：" + (p.startDate || "未定") + "至" + (p.endDate || "未定") : "",
        p.note || ""
      ].filter(Boolean);
      records.push({
        id: legacyId,
        category: "建构筑物/施工",
        stake: String(p.stake || p.name || "").trim(),
        direction: "两侧",
        title: String(p.name || "").trim(),
        distanceMeters: "",
        contactId: "",
        contactName: String(p.contactName || "").trim(),
        contactPhone: String(p.phone || "").trim(),
        status: mappedStatus,
        note: noteParts.join(" ｜ "),
        imageIds: [],
        lastReviewedAt: "",
        createdAt: Number(p.updatedAt) || Date.now(),
        updatedAt: Number(p.updatedAt) || Date.now()
      });
    });

    // 若存在旧版未迁移的重点关注区域，自动兼容映射为“重点区域/界桩”
    normalizeObjectArray(cz.focusAreas).forEach(function (a, idx) {
      const legacyId = "legacy_area_" + (a.id || idx + 1);
      if (seenIds.has(legacyId) || (a.id && seenIds.has(a.id))) {
        return;
      }
      seenIds.add(legacyId);
      const mappedStatus =
        a.controlStatus === "已整改" ? "已闭环" : a.controlStatus === "重点盯防" ? "跟进整改" : "正常监控";
      const noteParts = [a.riskType ? "风险：" + a.riskType : "", a.checklist || ""].filter(Boolean);
      const reviewedDate =
        typeof a.lastCheckedAt === "string" && a.lastCheckedAt.length >= 10 ? a.lastCheckedAt.slice(0, 10) : "";
      records.push({
        id: legacyId,
        category: "重点区域/界桩",
        stake: String(a.name || "").trim(),
        direction: "两侧",
        title: String(a.name || "").trim(),
        distanceMeters: "",
        contactId: "",
        contactName: "",
        contactPhone: "",
        status: mappedStatus,
        note: noteParts.join(" ｜ "),
        imageIds: [],
        lastReviewedAt: reviewedDate,
        createdAt: Number(a.updatedAt) || Date.now(),
        updatedAt: Number(a.updatedAt) || Date.now()
      });
    });

    return records;
  }

  /**
   * 规范化事件跟踪数组，并将历史“已销号”状态平滑兼容迁移为“已闭环”。
   * @param {unknown} rawIssues - 原始事件数组
   * @returns {Array<object>} 清洗后的事件列表
   */
  function normalizeIssues(rawIssues) {
    return normalizeObjectArray(rawIssues).map(function (item) {
      var out = item.status === "已销号" ? Object.assign({}, item, { status: "已闭环" }) : Object.assign({}, item);
      // 向后兼容可选路段特征关联字段（旧记录缺失时静默忽略，不报错）
      if (out.stakeM !== undefined && out.stakeM !== null && !Number.isFinite(Number(out.stakeM))) {
        delete out.stakeM;
      }
      if (out.matchedZoneIds !== undefined && !Array.isArray(out.matchedZoneIds)) {
        out.matchedZoneIds = [];
      }
      if (out.autoTagIds !== undefined && !Array.isArray(out.autoTagIds)) {
        out.autoTagIds = [];
      }
      if (out.manualTagIds !== undefined && !Array.isArray(out.manualTagIds)) {
        out.manualTagIds = [];
      }
      return out;
    });
  }

  /**
   * 规范化路政学习文件数组，向后兼容不含 studyDocs 字段的旧备份。
   * @param {unknown} rawDocs - 原始学习文件数组
   * @returns {Array<object>} 清洗后的学习文件列表
   */
  function normalizeStudyDocs(rawDocs) {
    const validCategories = {
      法律法规: true,
      涉路施工: true,
      赔补偿依据: true,
      建控区与治超: true,
      内部通知: true,
      安全学习: true
    };
    return normalizeObjectArray(rawDocs)
      .map(function (item, idx) {
        const title = typeof item.title === "string" ? item.title.trim() : "";
        if (!title) {
          return null;
        }
        const sizeNum = Number(item.fileSize);
        return {
          id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : "doc_" + (idx + 1),
          title: title,
          docNo: typeof item.docNo === "string" ? item.docNo.trim() : "",
          category: typeof item.category === "string" && item.category.trim() ? item.category.trim() : "法律法规",
          summary: typeof item.summary === "string" ? item.summary.trim() : "",
          note: typeof item.note === "string" ? item.note.trim() : "",
          fileId: typeof item.fileId === "string" ? item.fileId.trim() : "",
          fileName: typeof item.fileName === "string" ? item.fileName.trim() : "",
          fileSize: Number.isFinite(sizeNum) && sizeNum > 0 ? Math.floor(sizeNum) : 0,
          starred: Boolean(item.starred),
          studied: Boolean(item.studied),
          studiedAt: typeof item.studiedAt === "string" ? item.studiedAt.trim() : "",
          createdAt: Number(item.createdAt) || Number(item.updatedAt) || Date.now(),
          updatedAt: Number(item.updatedAt) || Number(item.createdAt) || Date.now()
        };
      })
      .filter(Boolean);
  }

  /**
   * 规范化路面动态施工点台账数组（支持在施、待整改、已结束状态及问题整改记录）。
   * @param {unknown} rawSites - 原始施工点数组
   * @returns {Array<object>} 清洗后的施工点列表
   */
  function normalizeConstructionSites(rawSites) {
    const validDirs = { 上行: true, 下行: true, 双向: true, 两侧: true };
    const validStatuses = { 未进场: true, 在施: true, 待整改: true, 已结束: true };
    return normalizeObjectArray(rawSites)
      .map(function (item, idx) {
        const stake = typeof item.stake === "string" ? item.stake.trim() : "";
        const title = typeof item.title === "string" ? item.title.trim() : "";
        if (!stake && !title) {
          return null;
        }
        const workType = typeof item.workType === "string" ? item.workType.trim() : "";
        const workCategory = typeof item.workCategory === "string" ? item.workCategory.trim() : "";
        // 旧记录可能用中文分类，补齐动作登记所需的分类值，同时保留原字段。
        const categoryFromType = /^(special|专项)$/i.test(workType) ? "special"
          : (/^(daily|日常)$/i.test(workType) ? "daily" : workType);
        const rawLogs = normalizeObjectArray(item.rectifyLogs).map(function (log, lIdx) {
          return {
            id: typeof log.id === "string" && log.id.trim() ? log.id.trim() : "crect_" + (lIdx + 1),
            time: typeof log.time === "string" ? log.time.trim() : "",
            shiftDate: typeof log.shiftDate === "string" ? log.shiftDate.trim() : "",
            shiftKey: typeof log.shiftKey === "string" ? log.shiftKey.trim() : "",
            rectifyType: typeof log.rectifyType === "string" ? log.rectifyType.trim() : "",
            issuedNotice: typeof log.issuedNotice === "boolean" ? log.issuedNotice : undefined,
            problem: typeof log.problem === "string" ? log.problem.trim() : "",
            action: typeof log.action === "string" ? log.action.trim() : "",
            resolved: Boolean(log.resolved),
            resolvedAt: typeof log.resolvedAt === "string" ? log.resolvedAt.trim() : "",
            imageIds: Array.isArray(log.imageIds)
              ? log.imageIds.filter(function (x) {
                  return typeof x === "string" && x.trim();
                })
              : []
          };
        });
        return {
          id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : "csite_" + (idx + 1),
          orgId: typeof item.orgId === "string" ? item.orgId.trim() : "",
          projectId: typeof item.projectId === "string" ? item.projectId.trim() : "",
          squadId: typeof item.squadId === "string" ? item.squadId.trim() : "",
          ownerSquadName: typeof item.ownerSquadName === "string" ? item.ownerSquadName.trim() : "",
          lineCode: typeof item.lineCode === "string" ? item.lineCode.trim() : "",
          ownershipStatus: typeof item.ownershipStatus === "string" ? item.ownershipStatus.trim() : "",
          directionCode: typeof item.directionCode === "string" ? item.directionCode.trim() : "",
          importBatchId: typeof item.importBatchId === "string" ? item.importBatchId.trim() : "",
          stake: stake,
          direction: typeof item.direction === "string" && item.direction.trim() ? (item.direction.trim() === "两侧" ? "双向" : item.direction.trim()) : "广州方向",
          title: title || "涉路施工作业",
          schedule: typeof item.schedule === "string" ? item.schedule.trim() : "",
          contractor: typeof item.contractor === "string" ? item.contractor.trim() : "",
          lanes: typeof item.lanes === "string" ? item.lanes.trim() : "",
          termType: typeof item.termType === "string" ? item.termType.trim() : "",
          isLongTerm: Boolean(item.isLongTerm || /长期/.test(String(item.termType || ""))),
          relocationHistory: normalizeObjectArray(item.relocationHistory).map(function (rh) {
            return {
              time: typeof rh.time === "string" ? rh.time.trim() : "",
              oldDirection: typeof rh.oldDirection === "string" ? rh.oldDirection.trim() : "",
              oldStake: typeof rh.oldStake === "string" ? rh.oldStake.trim() : "",
              newDirection: typeof rh.newDirection === "string" ? rh.newDirection.trim() : "",
              newStake: typeof rh.newStake === "string" ? rh.newStake.trim() : "",
              note: typeof rh.note === "string" ? rh.note.trim() : ""
            };
          }),
          status: validStatuses[item.status] ? item.status : "在施",
          stage: typeof item.stage === "string" ? item.stage.trim() : "",
          entryStatus: typeof item.entryStatus === "string" ? item.entryStatus.trim() : "",
          exitStatus: typeof item.exitStatus === "string" ? item.exitStatus.trim() : "",
          manualEnteredAt: Number(item.manualEnteredAt) || 0,
          enteredAt: typeof item.enteredAt === "string" ? item.enteredAt.trim() : "",
          exitingAt: typeof item.exitingAt === "string" ? item.exitingAt.trim() : "",
          exitedAt: typeof item.exitedAt === "string" ? item.exitedAt.trim() : "",
          noEntryReason: typeof item.noEntryReason === "string" ? item.noEntryReason.trim() : "",
          isNonLane: Boolean(item.isNonLane),
          jobCategory: typeof item.jobCategory === "string" ? item.jobCategory.trim() : "",
          workType: workType || workCategory,
          workCategory: workCategory || categoryFromType,
          lastCheckedAt: typeof item.lastCheckedAt === "string" ? item.lastCheckedAt.trim() : "",
          lastCheckDuration: Number(item.lastCheckDuration) || 0,
          lastCheckShiftDate: typeof item.lastCheckShiftDate === "string" ? item.lastCheckShiftDate.trim() : "",
          lastCheckShiftKey: typeof item.lastCheckShiftKey === "string" ? item.lastCheckShiftKey.trim() : "",
          lastCheckResult: typeof item.lastCheckResult === "string" ? item.lastCheckResult.trim() : "",
          countedShiftTokens: normalizeStringArray(item.countedShiftTokens),
          countedExitShiftTokens: normalizeStringArray(item.countedExitShiftTokens),
          rectifyPdfs: Array.isArray(item.rectifyPdfs) ? item.rectifyPdfs : [],
          rectifyLogs: rawLogs,
          createdAt: Number(item.createdAt) || Number(item.updatedAt) || Date.now(),
          updatedAt: Number(item.updatedAt) || Number(item.createdAt) || Date.now()
        };
      })
      .filter(Boolean);
  }

  /**
   * 规范化服务区巡查与问题整改记录数组。
   * @param {unknown} rawLogs - 原始服务区检查记录
   * @returns {Array<object>} 清洗后的记录数组
   */
  function normalizeServiceAreaLogs(rawLogs) {
    const validRectStatus = { 正常: true, 待整改: true, 已整改: true };
    return normalizeObjectArray(rawLogs)
      .map(function (item, idx) {
        const areaName = typeof item.areaName === "string" ? item.areaName.trim() : "";
        if (!areaName) {
          return null;
        }
        const hasIssue = Boolean(item.hasIssue);
        const defaultRect = hasIssue ? "待整改" : "正常";
        return {
          id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : "salog_" + (idx + 1),
          areaName: areaName,
          stake: typeof item.stake === "string" ? item.stake.trim() : "",
          direction: typeof item.direction === "string" ? item.direction.trim() : "",
          shiftDate: typeof item.shiftDate === "string" ? item.shiftDate.trim() : "",
          shiftKey: typeof item.shiftKey === "string" ? item.shiftKey.trim() : "",
          checkedAt: typeof item.checkedAt === "string" ? item.checkedAt.trim() : "",
          hasIssue: hasIssue,
          problem: typeof item.problem === "string" ? item.problem.trim() : "",
          rectifyDemand: typeof item.rectifyDemand === "string" ? item.rectifyDemand.trim() : "",
          rectifyStatus: validRectStatus[item.rectifyStatus] ? item.rectifyStatus : defaultRect,
          linkedIssueId: typeof item.linkedIssueId === "string" ? item.linkedIssueId.trim() : "",
          imageIds: Array.isArray(item.imageIds)
            ? item.imageIds.filter(function (x) {
                return typeof x === "string" && x.trim();
              })
            : [],
          createdAt: Number(item.createdAt) || Number(item.updatedAt) || Date.now(),
          updatedAt: Number(item.updatedAt) || Number(item.createdAt) || Date.now()
        };
      })
      .filter(Boolean);
  }

  /**
   * 规范化并兜底主业务数据结构，兼容旧备份或部分字段缺失情况。
   * @param {unknown} raw - 反序列化后的对象
   * @returns {object} 结构完整的业务数据对象
   */
  function normalizeData(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("数据结构无效，应为 JSON 对象");
    }

    const cz = raw.controlZone && typeof raw.controlZone === "object" ? raw.controlZone : {};
    const routine = raw.routine && typeof raw.routine === "object" ? raw.routine : {};

    return {
      version: SCHEMA_VERSION,
      issues: normalizeIssues(raw.issues),
      compensations: normalizeObjectArray(raw.compensations),
      priceMemory: normalizeObjectArray(raw.priceMemory),
      lastCompensationPlate: typeof raw.lastCompensationPlate === "string" ? raw.lastCompensationPlate.trim().toUpperCase() : "",
      controlZone: {
        records: normalizeControlZoneRecords(cz),
        projects: [],
        villages: normalizeObjectArray(cz.villages),
        focusAreas: []
      },
      routine: {
        templates: normalizeObjectArray(routine.templates),
        months: normalizeRoutineMonths(routine.months),
        items: normalizeRoutineItems(routine.items),
        resetKeys: normalizeRoutineResetKeys(routine.resetKeys)
      },
      contacts: normalizeObjectArray(raw.contacts),
      contactCategories: normalizeStringArray(raw.contactCategories),
      riskTypes: normalizeStringArray(raw.riskTypes),
      shiftLogs: normalizeObjectArray(raw.shiftLogs),
      shiftHistory: normalizeObjectArray(raw.shiftHistory),
      vehicleMemory: normalizeStringArray(raw.vehicleMemory),
      newsIdeas: normalizeObjectArray(raw.newsIdeas),
      studyDocs: normalizeStudyDocs(raw.studyDocs),
      constructionSites: normalizeConstructionSites(raw.constructionSites),
      constructionActionLogs: normalizeObjectArray(raw.constructionActionLogs),
      serviceAreaLogs: normalizeServiceAreaLogs(raw.serviceAreaLogs),
      underBridgeSites: normalizeUnderBridgeSites(raw.underBridgeSites),
      emergencyAssets: normalizeObjectArray(raw.emergencyAssets),
      tunnelChecks: normalizeObjectArray(raw.tunnelChecks)
    };
  }

  /**
   * 规范化桥下空间月度巡查点位数组，向后兼容不含 underBridgeSites 字段的旧备份。
   * @param {unknown} rawSites - 原始桥下空间数组
   * @returns {Array<object>} 清洗后的数组
   */
  function normalizeUnderBridgeSites(rawSites) {
    return normalizeObjectArray(rawSites)
      .map(function (item, idx) {
        const name = typeof item.name === "string" ? item.name.trim() : "";
        const stake = typeof item.stake === "string" ? item.stake.trim() : "";
        if (!name && !stake) return null;
        return {
          id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : "ub_" + (idx + 1),
          name: name || stake,
          stake: stake,
          accessNote: typeof item.accessNote === "string" ? item.accessNote.trim() : "",
          contactName: typeof item.contactName === "string" ? item.contactName.trim() : "",
          contactPhone: typeof item.contactPhone === "string" ? item.contactPhone.trim() : "",
          note: typeof item.note === "string" ? item.note.trim() : "",
          status: item.status === "存在隐患" ? "存在隐患" : "正常",
          hazardDesc: typeof item.hazardDesc === "string" ? item.hazardDesc.trim() : "",
          lastCheckedMonth: typeof item.lastCheckedMonth === "string" ? item.lastCheckedMonth.trim() : "",
          lastCheckedAt: typeof item.lastCheckedAt === "string" ? item.lastCheckedAt.trim() : "",
          countedShiftTokens: normalizeStringArray(item.countedShiftTokens),
          imageIds: normalizeStringArray(item.imageIds),
          createdAt: Number(item.createdAt) || Number(item.updatedAt) || Date.now(),
          updatedAt: Number(item.updatedAt) || Number(item.createdAt) || Date.now()
        };
      })
      .filter(Boolean);
  }

  /**
   * 去重并清洗字符串数组（如自定义标签、分类）。
   * @param {unknown} list - 原始值
   * @returns {string[]} 清洗后的字符串数组
   */
  function normalizeStringArray(list) {
    if (!Array.isArray(list)) {
      return [];
    }
    const seen = new Set();
    const result = [];
    list.forEach(function (item) {
      if (typeof item === "string") {
        const text = item.trim();
        if (text && !seen.has(text)) {
          seen.add(text);
          result.push(text);
        }
      }
    });
    return result;
  }

  /**
   * 读取全部主业务数据。
   * @returns {object} 业务数据对象
   */
  function loadData() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(DATA_KEY);
    } catch (error) {
      mainDataReadState = "unavailable";
      damagedMainDataText = null;
      reportError("无法读取浏览器本地存储，当前数据仅在本次会话中暂存。", error);
      return createEmptyData();
    }

    if (rawText === null) {
      mainDataReadState = "empty";
      damagedMainDataText = null;
      return createEmptyData();
    }

    try {
      const parsed = JSON.parse(rawText);
      const data = normalizeData(parsed);
      mainDataReadState = "ok";
      damagedMainDataText = null;
      return data;
    } catch (error) {
      mainDataReadState = "corrupted";
      damagedMainDataText = rawText;
      reportError("主业务数据无法读取，已进入只读恢复保护。", error);
      return createEmptyData();
    }
  }

  function isMainDataProtected() {
    if (mainDataReadState === "unchecked") loadData();
    return mainDataReadState === "corrupted" || mainDataReadState === "unavailable";
  }

  /** 仅供明确确认的恢复入口调用，防止覆盖其他标签页刚恢复的数据。 */
  function restoreMainData(payload, expectedText) {
    const raw = payload && (payload.data || payload);
    const knownFields = createEmptyData();
    const hasMainData = raw && Object.keys(knownFields).some(function (key) {
      const expected = knownFields[key];
      if (Array.isArray(expected)) return Array.isArray(raw[key]);
      return expected && typeof expected === "object" && raw[key] &&
        typeof raw[key] === "object" && !Array.isArray(raw[key]);
    });
    if (!hasMainData) {
      throw new Error("备份中没有可识别的主业务数据");
    }
    if (mainDataReadState !== "corrupted" || typeof expectedText !== "string" ||
        expectedText !== damagedMainDataText || global.localStorage.getItem(DATA_KEY) !== expectedText) {
      throw new Error("原始数据已变化，请重新加载页面后重试");
    }
    const data = normalizeData(raw);
    if (!writeMainData(data)) return false;
    mainDataReadState = "ok";
    damagedMainDataText = null;
    return true;
  }

  const PII_EXPIRE_MS = 72 * 3600 * 1000;
  const PII_STRING_FIELDS = [
    "partyName", "partyGender", "partyAge", "partyPhone",
    "partyIdNo", "partyIdCard", "partyAddress", "postcode",
    "ownerName", "ownerAddress", "companyName", "legalRep",
    "plateNo", "trailerPlateNo", "customInspectResultText", "note"
  ];
  const ISSUE_EXTRA_PII_FIELDS = ["phone", "contactPhone", "driverName", "driverPhone"];

  function isAccidentIssue(item) {
    if (!item || typeof item !== "object") return false;
    var cat = String(item.category || item.type || item.kind || "");
    if (/报修|维修|缺陷|施工|养护/.test(cat) && !/事故|路产|赔/.test(cat)) {
      return false;
    }
    if (/事故|路产|赔/.test(cat)) return true;
    return Boolean(item.plateNo || item.partyIdNo || item.partyIdCard || item.partyPhone || item.partyName);
  }

  /**
   * 纯函数：自动消去已结案或录入超过 72 小时的赔补偿与事故/路产事件敏感信息。
   * 绝不误清空普通报修、施工类事件的业务描述。
   */
  function purgeExpiredCasePII(inputData, nowMs) {
    var ts = Number(nowMs) > 0 ? Number(nowMs) : Date.now();
    var src = inputData && typeof inputData === "object" ? inputData : createEmptyData();
    var changed = false;
    var purgedCompIds = [];
    var purgedIssueIds = [];
    var purgedPlates = {};

    var nextComps = Array.isArray(src.compensations)
      ? src.compensations.map(function (rec) {
          if (!rec || typeof rec !== "object" || rec.piiPurgedAt) return rec;
          var isClosed = rec.claimStatus === "已赔付结案";
          var created = Number(rec.createdAt) || 0;
          var isExpired = created > 0 && ts - created > PII_EXPIRE_MS;
          if (!isClosed && !isExpired) return rec;
          var copy = Object.assign({}, rec);
          if (copy.plateNo) purgedPlates[String(copy.plateNo).trim()] = true;
          PII_STRING_FIELDS.forEach(function (k) {
            if (k in copy) copy[k] = "";
          });
          if (Array.isArray(copy.idDocIds)) copy.idDocIds = [];
          if (Array.isArray(copy.licenseDocIds)) copy.licenseDocIds = [];
          copy.piiPurgedAt = ts;
          changed = true;
          if (copy.id) purgedCompIds.push(copy.id);
          return copy;
        })
      : [];

    var nextIssues = Array.isArray(src.issues)
      ? src.issues.map(function (item) {
          if (!item || typeof item !== "object" || item.piiPurgedAt) return item;
          if (!isAccidentIssue(item)) return item;
          var st = String(item.status || "");
          var isClosed = st === "已闭环" || st === "已结案" || st === "closed";
          var created = Number(item.createdAt) || 0;
          var isExpired = created > 0 && ts - created > PII_EXPIRE_MS;
          if (!isClosed && !isExpired) return item;
          var copy = Object.assign({}, item);
          if (copy.plateNo) purgedPlates[String(copy.plateNo).trim()] = true;
          PII_STRING_FIELDS.concat(ISSUE_EXTRA_PII_FIELDS).forEach(function (k) {
            if (k in copy) copy[k] = "";
          });
          if (Array.isArray(copy.idDocIds)) copy.idDocIds = [];
          if (Array.isArray(copy.licenseDocIds)) copy.licenseDocIds = [];
          copy.piiPurgedAt = ts;
          changed = true;
          if (copy.id) purgedIssueIds.push(copy.id);
          return copy;
        })
      : [];

    var nextLastPlate = src.lastCompensationPlate || "";
    if (nextLastPlate && purgedPlates[String(nextLastPlate).trim()]) {
      nextLastPlate = "";
      changed = true;
    }

    if (!changed) {
      return { data: src, changed: false, purgedCompIds: [], purgedIssueIds: [] };
    }
    return {
      data: Object.assign({}, src, {
        compensations: nextComps,
        issues: nextIssues,
        lastCompensationPlate: nextLastPlate
      }),
      changed: true,
      purgedCompIds: purgedCompIds,
      purgedIssueIds: purgedIssueIds
    };
  }

  const SENSITIVE_FIELDS = /^(?:party(?:Name|Phone|IdNo|IdCard|Gender|Age|Address)|driver(?:Name|Phone|IdNo)|owner(?:Name|Address|Phone)|legalRep|phone|mobile|mobilePhone|contactPhone|idNo|idCard|idNumber|idDocIds|licenseDocIds|(?:incident|partyId|plate|idCard|license|driverLicense|vehicleLicense)(?:Photo|Image)(?:s|Id|Ids)?)$/i;
  const PLATE_FIELDS = /^(?:plate|plateNo|trailerPlateNo|vehiclePlate|vehiclePlateNo|licensePlate|rescuePlate|rescuePlates|plates|lastCompensationPlate)$/i;

  function normalizePiiPlate(value) {
    return String(value ?? "").normalize("NFKC").replace(/[\s·•-]/g, "").toUpperCase();
  }

  /** 检测录入内容，命中项仅返回类别，不回传原始敏感值。 */
  function detectSensitivePii(payload, whitelistPlates = []) {
    const allowed = new Set(whitelistPlates.map(normalizePiiPlate).filter(Boolean));
    const hits = new Set();
    const seen = new WeakSet();
    function scan(value, key) {
      if (value == null || value === false || (typeof value === "string" && !value.trim()) ||
          (Array.isArray(value) && !value.length)) return;
      if (SENSITIVE_FIELDS.test(key)) {
        hits.add(key);
        return;
      }
      if (PLATE_FIELDS.test(key)) {
        const plates = Array.isArray(value) ? value : String(value).split(/[,、，;；]/);
        if (plates.map(normalizePiiPlate).filter(Boolean).some(plate => !allowed.has(plate))) hits.add("plate");
        return;
      }
      if (typeof value === "object") {
        if (seen.has(value)) return;
        seen.add(value);
        Object.entries(value).forEach(([field, item]) => scan(item, field));
        return;
      }
      if (typeof value !== "string" && typeof value !== "number") return;
      const text = String(value).normalize("NFKC");
      if (/(?:^|[^0-9])1[3-9]\d{9}(?!\d)/.test(text)) hits.add("phone");
      if (/(?:^|[^0-9])\d{17}[\dXx](?![0-9Xx])/.test(text)) hits.add("idNumber");
      const plates = /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][\s·•-]*[A-HJ-NP-Z](?:[\s·•-]*[DF][\s·•-]*[A-HJ-NP-Z0-9](?:[\s·•-]*\d){4}|(?:[\s·•-]*\d){5}[\s·•-]*[DF]|(?:[\s·•-]*[A-HJ-NP-Z0-9]){5})(?![A-Z0-9])/gi;
      if (Array.from(text.matchAll(plates)).some(([plate]) => !allowed.has(normalizePiiPlate(plate)))) hits.add("plate");
    }
    scan(payload, "");
    return { hasPii: hits.size > 0, hits: Array.from(hits) };
  }

  function isSandboxPii(payload) {
    return Boolean(App.isSilentSandbox?.() && detectSensitivePii(payload, App.getPiiWhitelistPlates?.() || []).hasPii);
  }

  function blockSensitiveWrite(payload) {
    if (!isSandboxPii(payload)) return false;
    App.UI?.showToast?.("当前模式不支持保存含车牌、电话或证件等敏感信息的记录", "warning");
    return true;
  }

  function filterVisibleRecords(records) {
    const list = Array.isArray(records) ? records : [];
    return App.isSilentSandbox?.() ? list.filter(record => !isSandboxPii(record)) : list;
  }

  App.PiiGuard = { detectSensitivePii, isSandboxPii, blockSensitiveWrite, filterVisibleRecords };
  if (typeof module === "object" && module.exports) module.exports = App.PiiGuard;

  /** 保存主数据。静默模式下保留磁盘上的隐藏记录，并阻止写入新增敏感信息。 */
  function saveData(data) {
    if (isMainDataProtected()) {
      reportError("当前处于只读恢复保护，主业务数据未写入。");
      return false;
    }
    if (!App.isSilentSandbox?.()) return writeMainData(data);
    let persisted;
    try {
      persisted = JSON.parse(global.localStorage.getItem(DATA_KEY) || "null") || createEmptyData();
      if (typeof persisted !== "object" || Array.isArray(persisted)) throw new Error("主业务数据格式无效");
    } catch (error) {
      reportError("无法读取原有记录，本次修改未保存。", error);
      return false;
    }
    let normalizedPersisted;
    const toWrite = Object.assign({}, data, { lastCompensationPlate: persisted.lastCompensationPlate || "" });
    for (const key of ["issues", "compensations", "constructionSites", "shiftLogs"]) {
      if (!Array.isArray(data[key]) && !Array.isArray(persisted[key])) continue;
      const previous = Array.isArray(persisted[key]) ? persisted[key] : [];
      const proposed = Array.isArray(data[key]) ? data[key] : previous;
      const hidden = previous.filter(isSandboxPii);
      const hiddenById = new Map(hidden.filter(record => record.id != null).map(record => [record.id, record]));
      const hiddenJson = new Set(hidden.map(record => JSON.stringify(record)));
      const visible = [];
      for (const record of proposed) {
        const original = hiddenById.get(record?.id);
        if (original) {
          const serialized = JSON.stringify(record);
          if (serialized !== JSON.stringify(original)) {
            normalizedPersisted ??= normalizeData(persisted);
            const normalized = normalizedPersisted[key]?.find(item => item.id === original.id);
            if (serialized !== JSON.stringify(normalized) && blockSensitiveWrite(record)) return false;
          }
          continue;
        }
        if (hiddenJson.has(JSON.stringify(record))) continue;
        if (blockSensitiveWrite(record)) return false;
        visible.push(record);
      }
      toWrite[key] = visible.concat(hidden);
    }
    return writeMainData(toWrite);
  }

  function writeMainData(data) {
    try {
      global.localStorage.setItem(DATA_KEY, JSON.stringify(data));
      return true;
    } catch (error) {
      const isQuota =
        error && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");
      const msg = isQuota
        ? "浏览器本地存储空间已满，本次修改未保存，请先导出 JSON 备份并清理历史数据。"
        : "写入浏览器本地存储失败，请检查隐私模式或存储权限设置。";
      reportError(msg, error);
      return false;
    }
  }

  /**
   * 读取问题录入的自定义快捷标签（独立 key 存储，初始为空）。
   * @returns {string[]} 快捷标签数组
   */
  function loadQuickTags() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(QUICK_TAGS_KEY);
    } catch (error) {
      reportError("无法读取本地快捷标签，请检查浏览器存储权限。", error);
      return [];
    }

    if (!rawText) {
      return [];
    }

    try {
      return normalizeStringArray(JSON.parse(rawText));
    } catch (error) {
      reportError("本地快捷标签数据损坏，已暂按空列表展示。", error);
      return [];
    }
  }

  /**
   * 读取赔补偿查找收费项目的高频快捷标签（未设置时返回默认 6 项）。
   * @returns {string[]} 标签列表
   */
  function loadCompQuickTags() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(COMP_QUICK_TAGS_KEY);
    } catch (error) {
      reportError("无法读取赔补偿快捷标签。", error);
      return DEFAULT_COMP_QUICK_TAGS.slice();
    }
    if (!rawText) {
      return DEFAULT_COMP_QUICK_TAGS.slice();
    }
    try {
      const parsed = JSON.parse(rawText);
      if (Array.isArray(parsed)) {
        return normalizeStringArray(parsed);
      }
      return DEFAULT_COMP_QUICK_TAGS.slice();
    } catch (_error) {
      return DEFAULT_COMP_QUICK_TAGS.slice();
    }
  }

  /**
   * 保存赔补偿快捷标签列表到 localStorage。
   * @param {string[]} tags - 标签数组
   * @returns {boolean} 是否保存成功
   */
  function saveCompQuickTags(tags) {
    try {
      global.localStorage.setItem(COMP_QUICK_TAGS_KEY, JSON.stringify(normalizeStringArray(tags)));
      return true;
    } catch (error) {
      reportError("保存赔补偿快捷标签失败，请检查存储空间。", error);
      return false;
    }
  }

  /**
   * 保存问题录入的自定义快捷标签。
   * @param {string[]} tags - 标签列表
   * @returns {boolean} 是否保存成功
   */
  function saveQuickTags(tags) {
    try {
      global.localStorage.setItem(QUICK_TAGS_KEY, JSON.stringify(normalizeStringArray(tags)));
      return true;
    } catch (error) {
      reportError("保存自定义快捷标签失败，请检查本地存储空间或权限。", error);
      return false;
    }
  }

  /**
   * 读取三班次自定义工作侧重点提醒（独立 key 存储，初始为空）。
   * @returns {{morning: string[], middle: string[], night: string[]}} 班次提醒对象
   */
  function loadShiftReminders() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(SHIFT_REMINDERS_KEY);
    } catch (error) {
      reportError("无法读取本地班次提醒，请检查浏览器存储权限。", error);
      return createEmptyShiftReminders();
    }

    if (!rawText) {
      return createEmptyShiftReminders();
    }

    try {
      return normalizeShiftReminders(JSON.parse(rawText));
    } catch (error) {
      reportError("本地班次提醒数据损坏，已暂按空列表展示。", error);
      return createEmptyShiftReminders();
    }
  }

  /**
   * 保存三班次自定义工作侧重点提醒。
   * @param {{morning: string[], middle: string[], night: string[]}} reminders - 班次提醒对象
   * @returns {boolean} 是否保存成功
   */
  function saveShiftReminders(reminders) {
    try {
      global.localStorage.setItem(SHIFT_REMINDERS_KEY, JSON.stringify(normalizeShiftReminders(reminders)));
      return true;
    } catch (error) {
      reportError("保存班次工作提醒失败，请检查本地存储空间或权限。", error);
      return false;
    }
  }

  /**
   * 规范化常用车辆列表（支持 {id, name, status, faultDesc, faultTime} 对象及旧版字符串数组），去重并过滤空白。
   * 兼容旧版状态“待维修”，统一映射为“存在问题”。
   * @param {unknown} rawList - 原始车辆列表
   * @returns {Array<{id: string, name: string, status: "正常"|"存在问题", faultDesc: string, faultTime: string}>} 清洗后的车辆列表
   */
  function normalizeVehicleFaultsArray(rawFaults, legacyDesc, legacyTime, legacyStatus, vehId) {
    const out = [];
    if (Array.isArray(rawFaults)) {
      rawFaults.forEach(function (f, fi) {
        if (!f || typeof f !== "object") {
          return;
        }
        const desc = typeof f.desc === "string" ? f.desc.trim() : "";
        if (!desc) {
          return;
        }
        const fStatus = f.status === "resolved" ? "resolved" : "open";
        out.push({
          id: typeof f.id === "string" && f.id.trim() ? f.id.trim() : vehId + "_vf_" + (fi + 1),
          desc: desc,
          time: typeof f.time === "string" ? f.time.trim() : "",
          status: fStatus,
          resolvedAt: fStatus === "resolved" && typeof f.resolvedAt === "string" ? f.resolvedAt.trim() : "",
          solution: typeof f.solution === "string" ? f.solution.trim() : ""
        });
      });
      return out;
    }
    if ((legacyStatus === "存在问题" || legacyStatus === "待维修") && legacyDesc) {
      out.push({
        id: vehId + "_vf_1",
        desc: legacyDesc,
        time: legacyTime || "",
        status: "open",
        resolvedAt: "",
        solution: ""
      });
    }
    return out;
  }

  function normalizeVehiclesList(rawList) {
    if (!Array.isArray(rawList)) {
      return [];
    }
    const seen = new Set();
    const result = [];
    rawList.forEach(function (item, idx) {
      let name = "";
      let id = "";
      let status = "正常";
      let faultDesc = "";
      let faultTime = "";
      let rawFaults = null;
      if (typeof item === "string") {
        name = item.trim();
      } else if (item && typeof item === "object") {
        name = typeof item.name === "string" ? item.name.trim() : "";
        id = typeof item.id === "string" ? item.id.trim() : "";
        status = item.status === "存在问题" || item.status === "待维修" ? "存在问题" : "正常";
        faultDesc = typeof item.faultDesc === "string" ? item.faultDesc.trim() : "";
        faultTime = typeof item.faultTime === "string" ? item.faultTime.trim() : "";
        rawFaults = Array.isArray(item.faults) ? item.faults : null;
      }
      if (!name || seen.has(name)) {
        return;
      }
      seen.add(name);
      const finalId = id || "veh_" + (idx + 1) + "_" + name.length;
      const faults = normalizeVehicleFaultsArray(rawFaults, faultDesc, faultTime, status, finalId);
      const openFaults = faults.filter(function (f) {
        return f.status !== "resolved";
      });
      const finalStatus = openFaults.length > 0 ? "存在问题" : rawFaults ? "正常" : status;
      result.push({
        id: finalId,
        name: name,
        status: finalStatus,
        faults: faults,
        faultDesc: openFaults[0] ? openFaults[0].desc : finalStatus === "存在问题" ? faultDesc : "",
        faultTime: openFaults[0] ? openFaults[0].time : finalStatus === "存在问题" ? faultTime : "",
        ...Object.fromEntries(["orgId", "projectId", "squadId"].filter(key => item && typeof item[key] === "string" && item[key].trim())
          .map(key => [key, item[key].trim()]))
      });
    });
    return result;
  }

  /**
   * 读取常用车辆列表（独立 key: luzheng_vehicles，初始为空表）。
   * @returns {Array<{id: string, name: string}>} 车辆对象列表
   */
  function loadVehicles() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(VEHICLES_KEY);
    } catch (error) {
      reportError("无法读取本地常用车辆列表，请检查浏览器存储权限。", error);
      return [];
    }

    if (!rawText) {
      return [];
    }

    try {
      return normalizeVehiclesList(JSON.parse(rawText));
    } catch (error) {
      reportError("本地常用车辆数据损坏，已暂按空列表展示。", error);
      return [];
    }
  }

  /**
   * 保存常用车辆列表到 localStorage（独立 key: luzheng_vehicles）。
   * @param {Array<{id?: string, name: string}>} list - 车辆列表
   * @returns {boolean} 是否保存成功
   */
  function saveVehicles(list) {
    try {
      global.localStorage.setItem(VEHICLES_KEY, JSON.stringify(normalizeVehiclesList(list)));
      return true;
    } catch (error) {
      reportError("保存常用车辆列表失败，请检查本地存储空间或权限。", error);
      return false;
    }
  }

  /**
   * 创建全新的星期一至星期日固定日工作提醒空对象（键 0=周日, 1=周一 .. 6=周六），保证初始为空表。
   * @returns {Record<string, string[]>} 空固定日提醒对象
   */
  function createEmptyWeekdayReminders() {
    return {
      "1": [],
      "2": [],
      "3": [],
      "4": [],
      "5": [],
      "6": [],
      "0": []
    };
  }

  /**
   * 规范化星期一至星期日固定日工作提醒对象，去重并过滤空白条目。
   * @param {unknown} raw - 原始对象
   * @returns {Record<string, string[]>} 清洗后的固定日提醒对象
   */
  function normalizeWeekdayReminders(raw) {
    const base = createEmptyWeekdayReminders();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return base;
    }
    ["1", "2", "3", "4", "5", "6", "0"].forEach(function (k) {
      base[k] = normalizeStringArray(raw[k]);
    });
    return base;
  }

  /**
   * 读取星期一至星期日固定日工作提醒（独立 key: luzheng_weekday_reminders，初始为空）。
   * @returns {Record<string, string[]>} 固定日提醒对象
   */
  function loadWeekdayReminders() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(WEEKDAY_REMINDERS_KEY);
    } catch (error) {
      reportError("无法读取本地固定日工作提醒，请检查浏览器存储权限。", error);
      return createEmptyWeekdayReminders();
    }

    if (!rawText) {
      return createEmptyWeekdayReminders();
    }

    try {
      return normalizeWeekdayReminders(JSON.parse(rawText));
    } catch (error) {
      reportError("本地固定日工作提醒数据损坏，已暂按空列表展示。", error);
      return createEmptyWeekdayReminders();
    }
  }

  /**
   * 保存星期一至星期日固定日工作提醒到 localStorage。
   * @param {Record<string, string[]>} reminders - 固定日提醒对象
   * @returns {boolean} 是否保存成功
   */
  function saveWeekdayReminders(reminders) {
    try {
      global.localStorage.setItem(WEEKDAY_REMINDERS_KEY, JSON.stringify(normalizeWeekdayReminders(reminders)));
      return true;
    } catch (error) {
      reportError("保存固定日工作提醒失败，请检查本地存储空间或权限。", error);
      return false;
    }
  }

  /**
   * 规范化常用服务区/停车区配置列表（独立存入 luzheng_service_areas，适配各中队不同辖区）。
   * @param {unknown} rawList - 原始列表
   * @returns {Array<{id: string, name: string, stake: string, direction: string}>} 清洗后的服务区列表
   */
  function normalizeServiceAreasList(rawList) {
    if (!Array.isArray(rawList)) {
      return [];
    }
    const seen = new Set();
    const result = [];
    rawList.forEach(function (item, idx) {
      let name = "";
      let id = "";
      let stake = "";
      let direction = "双向";
      if (typeof item === "string") {
        name = item.trim();
      } else if (item && typeof item === "object") {
        name = typeof item.name === "string" ? item.name.trim() : "";
        id = typeof item.id === "string" ? item.id.trim() : "";
        stake = typeof item.stake === "string" ? item.stake.trim() : "";
        direction = typeof item.direction === "string" && item.direction.trim() ? item.direction.trim() : "双向";
      }
      if (!name || seen.has(name)) {
        return;
      }
      seen.add(name);
      result.push({
        id: id || "sa_" + (idx + 1) + "_" + name.length,
        name: name,
        stake: stake,
        direction: direction
      });
    });
    return result;
  }

  /**
   * 读取常用服务区列表（初始为空表）。
   * @returns {Array<{id: string, name: string, stake: string, direction: string}>} 服务区列表
   */
  function loadServiceAreas() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(SERVICE_AREAS_KEY);
    } catch (error) {
      reportError("无法读取本地常用服务区配置，请检查浏览器存储权限。", error);
      return [];
    }
    if (!rawText) {
      return [];
    }
    try {
      return normalizeServiceAreasList(JSON.parse(rawText));
    } catch (error) {
      reportError("本地常用服务区配置损坏，已暂按空列表展示。", error);
      return [];
    }
  }

  /**
   * 保存常用服务区列表到 localStorage。
   * @param {Array<object>} list - 服务区列表
   * @returns {boolean} 是否写入成功
   */
  function saveServiceAreas(list) {
    try {
      global.localStorage.setItem(SERVICE_AREAS_KEY, JSON.stringify(normalizeServiceAreasList(list)));
      return true;
    } catch (error) {
      reportError("保存常用服务区列表失败，请检查本地存储空间。", error);
      return false;
    }
  }

  /**
   * 组装包含主业务数据、快捷标签、班次提醒、常用车辆、固定日提醒与常用服务区的完整备份对象。
   * @param {object} currentData - 当前内存中的主业务数据
   * @param {string[]} currentQuickTags - 当前内存中的快捷标签
   * @param {{morning: string[], middle: string[], night: string[]}} [currentShiftReminders] - 当前三班次提醒
   * @param {Array<object>} [currentVehicles] - 当前常用车辆列表
   * @param {Record<string, string[]>} [currentWeekdayReminders] - 当前固定日工作提醒
   * @returns {object} 可序列化导出的备份包
   */
  const IMAGE_FIELD_KEYS = {
    images: true,
    photos: true,
    photoData: true,
    imgBase64: true,
    imageUrls: true,
    imageIds: true,
    afterImageIds: true,
    docImages: true,
    caseDocImageIds: true,
    photoBase64: true,
    thumbnail: true
  };

  /**
   * 递归剔除备份/同步载荷中的业务图片大字段与 data:image/ 内联 Base64 字符串，
   * 保留全部核心文本字段，防止大体积图片塞入 GitHub Gist 导致截断。
   */
  function stripImageFieldsDeep(val) {
    if (val === null || val === undefined) return val;
    if (typeof val === "string") {
      if (val.indexOf("data:image/") === 0) return "";
      return val;
    }
    if (Array.isArray(val)) {
      return val.map(function (item) { return stripImageFieldsDeep(item); });
    }
    if (typeof val === "object") {
      const out = {};
      Object.keys(val).forEach(function (k) {
        if (IMAGE_FIELD_KEYS[k]) return;
        const v = val[k];
        if (typeof v === "string" && v.indexOf("data:image/") === 0) return;
        out[k] = stripImageFieldsDeep(v);
      });
      return out;
    }
    return val;
  }

  function buildBackupPayload(
    currentData,
    currentQuickTags,
    currentShiftReminders,
    currentVehicles,
    currentWeekdayReminders,
    currentServiceAreas
  ) {
    return stripImageFieldsDeep({
      app: "luzheng-workbench",
      version: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      data: normalizeData(currentData),
      quickTags: normalizeStringArray(currentQuickTags),
      shiftReminders: normalizeShiftReminders(currentShiftReminders || loadShiftReminders()),
      vehicles: normalizeVehiclesList(currentVehicles || loadVehicles()),
      weekdayReminders: normalizeWeekdayReminders(currentWeekdayReminders || loadWeekdayReminders()),
      serviceAreas: normalizeServiceAreasList(currentServiceAreas || loadServiceAreas()),
      compQuickTags: loadCompQuickTags(),
      squadSettings: loadSquadSettings()
    });
  }

  /**
   * 解析并校验导入的 JSON 备份文本（向后兼容旧版不含 shiftReminders / vehicles / weekdayReminders 的备份）。
   * @param {string} jsonText - 用户选择的备份文件文本
   * @returns {{data: object, quickTags: string[], shiftReminders: object, vehicles: Array<object>, weekdayReminders: Record<string, string[]>}} 校验通过后的全量数据
   */
  function parseBackupPayload(jsonText) {
    if (!jsonText || !jsonText.trim()) {
      throw new Error("导入文件内容为空");
    }
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("备份文件格式不正确");
    }

    // 同时兼容标准备份包结构与直接导出的主数据对象
    const rawData = parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
    const normalizedData = normalizeData(rawData);
    const normalizedTags = Array.isArray(parsed.quickTags)
      ? normalizeStringArray(parsed.quickTags)
      : loadQuickTags();
    const normalizedReminders =
      parsed.shiftReminders && typeof parsed.shiftReminders === "object"
        ? normalizeShiftReminders(parsed.shiftReminders)
        : loadShiftReminders();
    const normalizedVehicles = Array.isArray(parsed.vehicles)
      ? normalizeVehiclesList(parsed.vehicles)
      : loadVehicles();
    const normalizedWeekdayReminders =
      parsed.weekdayReminders && typeof parsed.weekdayReminders === "object"
        ? normalizeWeekdayReminders(parsed.weekdayReminders)
        : loadWeekdayReminders();
    const normalizedServiceAreas = Array.isArray(parsed.serviceAreas)
      ? normalizeServiceAreasList(parsed.serviceAreas)
      : loadServiceAreas();
    const normalizedCompQuickTags = Array.isArray(parsed.compQuickTags)
      ? normalizeStringArray(parsed.compQuickTags)
      : loadCompQuickTags();
    const hasSquadSettings = Boolean(parsed.squadSettings && typeof parsed.squadSettings === "object");
    const normalizedSquadSettings = hasSquadSettings
      ? normalizeSquadSettings(parsed.squadSettings)
      : null;

    return {
      data: normalizedData,
      quickTags: normalizedTags,
      shiftReminders: normalizedReminders,
      vehicles: normalizedVehicles,
      weekdayReminders: normalizedWeekdayReminders,
      serviceAreas: normalizedServiceAreas,
      compQuickTags: normalizedCompQuickTags,
      squadSettings: normalizedSquadSettings
    };
  }

  function getRecordTimestamp(item) {
    if (!item || typeof item !== "object") {
      return 0;
    }
    const u = Number(item.updatedAt);
    if (Number.isFinite(u) && u > 0) return u;
    const c = Number(item.createdAt);
    if (Number.isFinite(c) && c > 0) return c;
    return 0;
  }

  /**
   * 通用对象数组增量合并：
   * - 优先按 id 去重；未命中时使用业务键 fallbackKeyFn 去重
   * - 提供 scopeKeyFn 时，两个匹配键都限制在同一作用域
   * - 本地有、备份无：原样保留
   * - 备份有、本地无：追加新增
   * - 两边都有：仅当备份 updatedAt 严格更新时覆盖，否则保留本地
   */
  function mergeRecordArrays(localArr, incomingArr, fallbackKeyFn, stats, onBothHook, scopeKeyFn) {
    const locList = Array.isArray(localArr) ? localArr : [];
    const inList = Array.isArray(incomingArr) ? incomingArr : [];
    const result = locList.slice();
    const idIndex = new Map();
    const bizIndex = new Map();

    function scopedKey(item, key) {
      return key && scopeKeyFn ? JSON.stringify([scopeKeyFn(item), key]) : key;
    }

    function safeBizKey(item) {
      if (typeof fallbackKeyFn !== "function" || !item || typeof item !== "object") {
        return "";
      }
      const k = String(fallbackKeyFn(item) || "").trim().toLowerCase();
      return k.replace(/\|+/g, "|") === "|" ? "" : scopedKey(item, k);
    }

    result.forEach(function (item, idx) {
      if (!item || typeof item !== "object") return;
      if (item.id) idIndex.set(scopedKey(item, String(item.id)), idx);
      const bk = safeBizKey(item);
      if (bk) bizIndex.set(bk, idx);
    });

    inList.forEach(function (inItem) {
      if (!inItem || typeof inItem !== "object") return;
      const inId = inItem.id ? scopedKey(inItem, String(inItem.id)) : "";
      const bk = safeBizKey(inItem);
      let hitIdx = -1;
      if (inId && idIndex.has(inId)) {
        hitIdx = idIndex.get(inId);
      } else if (bk && bizIndex.has(bk)) {
        hitIdx = bizIndex.get(bk);
      }

      if (hitIdx === -1) {
        const nextIdx = result.length;
        result.push(inItem);
        if (inId) idIndex.set(inId, nextIdx);
        if (bk) bizIndex.set(bk, nextIdx);
        if (stats) stats.added += 1;
      } else {
        const locItem = result[hitIdx];
        const inTs = getRecordTimestamp(inItem);
        const locTs = getRecordTimestamp(locItem);
        if (inTs > 0 && inTs > locTs) {
          const updatedItem = typeof onBothHook === "function" ? onBothHook(inItem, locItem) : inItem;
          result[hitIdx] = updatedItem;
          if (stats) stats.updated += 1;
        } else {
          if (typeof onBothHook === "function") {
            const merged = onBothHook(locItem, inItem);
            if (merged !== locItem) {
              result[hitIdx] = merged;
              if (stats) stats.updated += 1;
              return;
            }
          }
          if (stats) stats.skipped += 1;
        }
      }
    });

    return result;
  }

  function mergeStringArrays(localArr, incomingArr, stats) {
    const loc = Array.isArray(localArr) ? localArr.slice() : [];
    const seen = new Set(loc.map(function (s) { return String(s || "").trim(); }).filter(Boolean));
    (Array.isArray(incomingArr) ? incomingArr : []).forEach(function (raw) {
      const t = String(raw || "").trim();
      if (!t || seen.has(t)) return;
      seen.add(t);
      loc.push(t);
      if (stats) stats.added += 1;
    });
    return loc;
  }

  function mergeSquadSettingsObjects(localCfg, backupCfg) {
    const loc = normalizeSquadSettings(localCfg);
    if (!backupCfg || typeof backupCfg !== "object") {
      return loc;
    }
    const bak = normalizeSquadSettings(backupCfg);
    return {
      squadName: loc.squadName || bak.squadName,
      myTeam: loc.myTeam || bak.myTeam,
      dutyPhoneMode: Boolean(loc.dutyPhoneMode),
      dutyPhonePassword: loc.dutyPhonePassword || bak.dutyPhonePassword || "",
      highwayName: loc.highwayName || bak.highwayName,
      jurisdictionMin: loc.jurisdictionMin || bak.jurisdictionMin,
      jurisdictionMax: loc.jurisdictionMax || bak.jurisdictionMax,
      speedLimit: loc.speedLimit || bak.speedLimit,
      tunnelSpeedLimit: loc.tunnelSpeedLimit || bak.tunnelSpeedLimit,
      gapNormalKm: loc.gapNormalKm !== undefined ? loc.gapNormalKm : bak.gapNormalKm,
      gapEmergencyKm: loc.gapEmergencyKm !== undefined ? loc.gapEmergencyKm : bak.gapEmergencyKm,
      exitCountsAsCheck: loc.exitCountsAsCheck !== undefined ? loc.exitCountsAsCheck : bak.exitCountsAsCheck,
      crewPresets: mergeStringArrays(loc.crewPresets, bak.crewPresets, null),
      holidayMode: loc.holidayMode && loc.holidayMode.enabled ? loc.holidayMode : Object.assign({}, bak.holidayMode, loc.holidayMode),
      directionMapping: Object.assign({}, bak.directionMapping, loc.directionMapping),
      recordTemplates: Object.assign({}, bak.recordTemplates, loc.recordTemplates)
    };
  }

  /**
   * 增量合并备份数据与当前本地状态，并返回合并结果及统计计数。
   * @param {object} localState - { data, quickTags, shiftReminders, vehicles, weekdayReminders, serviceAreas, compQuickTags, squadSettings }
   * @param {object} incomingParsed - parseBackupPayload 返回对象
   * @returns {object} 合并后的全量状态与 stats: { added, updated, skipped }
   */
  function mergeBackupPayload(localState, incomingParsed) {
    const loc = localState || {};
    const bak = incomingParsed || {};
    const locData = normalizeData(loc.data);
    const bakData = normalizeData(bak.data);
    const stats = { added: 0, updated: 0, skipped: 0 };
    const projectConfig = App.ProjectConfig;
    const activeScope = (projectConfig && typeof projectConfig.getScopeFilter === "function"
      ? projectConfig.getScopeFilter() : null) || {};

    // 仅用当前配置补齐旧记录的匹配作用域，保留记录自身的明确归属。
    function constructionScopeKey(site) {
      return [
        site.orgId || activeScope.orgId || "",
        site.projectId || activeScope.projectId || "",
        site.squadId || activeScope.squadId || ""
      ];
    }

    function keepConstructionActionRevocation(primary, secondary) {
      // 撤销不一定更新动作时间，不能由记录新旧决定是否恢复。
      if (!primary.revoked && secondary.revoked) {
        return Object.assign({}, primary, { revoked: true });
      }
      return primary;
    }

    const localConstructionActions = mergeRecordArrays(
      [], locData.constructionActionLogs, null, null, keepConstructionActionRevocation
    );

    const mergedShiftLogs = mergeRecordArrays(
      locData.shiftLogs,
      bakData.shiftLogs,
      function (s) { return [s.date, s.shiftKey].join("|"); },
      stats,
      function (primary, secondary) {
        const subHits = mergeRecordArrays(
          primary.obstacleHits,
          secondary.obstacleHits,
          function (h) { return [h.plate, h.time, h.stake, h.obstacle].join("|"); },
          null
        );
        const subRushes = mergeRecordArrays(
          primary.rushGateLogs,
          secondary.rushGateLogs,
          function (r) { return [r.tollStation, r.reportTime, r.vehicleDesc, r.lane].join("|"); },
          null
        );
        const changed =
          subHits.length !== (Array.isArray(primary.obstacleHits) ? primary.obstacleHits.length : 0) ||
          subRushes.length !== (Array.isArray(primary.rushGateLogs) ? primary.rushGateLogs.length : 0);
        if (!changed) return primary;
        return Object.assign({}, primary, { obstacleHits: subHits, rushGateLogs: subRushes });
      }
    );

    const mergedData = {
      version: SCHEMA_VERSION,
      issues: mergeRecordArrays(
        locData.issues,
        bakData.issues,
        function (x) { return [x.title, x.desc, x.stake, x.createdAt].join("|"); },
        stats
      ),
      compensations: mergeRecordArrays(
        locData.compensations,
        bakData.compensations,
        function (x) { return [x.date, x.plateNo, x.direction, x.stake, x.totalAmount].join("|"); },
        stats
      ),
      priceMemory: mergeRecordArrays(
        locData.priceMemory,
        bakData.priceMemory,
        function (x) { return [x.name, x.unit, x.price].join("|"); },
        stats
      ),
      lastCompensationPlate: locData.lastCompensationPlate || bakData.lastCompensationPlate || "",
      controlZone: {
        records: mergeRecordArrays(
          locData.controlZone.records,
          bakData.controlZone.records,
          function (x) { return [x.stake, x.location, x.owner, x.content].join("|"); },
          stats
        ),
        projects: mergeRecordArrays(
          locData.controlZone.projects,
          bakData.controlZone.projects,
          function (x) { return [x.name, x.stake].join("|"); },
          stats
        ),
        villages: mergeRecordArrays(
          locData.controlZone.villages,
          bakData.controlZone.villages,
          function (x) { return [x.name, x.phone].join("|"); },
          stats
        ),
        focusAreas: mergeRecordArrays(
          locData.controlZone.focusAreas,
          bakData.controlZone.focusAreas,
          function (x) { return [x.name, x.stake].join("|"); },
          stats
        )
      },
      routine: {
        templates: mergeRecordArrays(
          locData.routine.templates,
          bakData.routine.templates,
          function (x) { return [x.title, x.cycle].join("|"); },
          stats
        ),
        months: Object.assign({}, bakData.routine.months, locData.routine.months),
        items: mergeRecordArrays(
          locData.routine.items,
          bakData.routine.items,
          function (x) { return [x.title, x.cycle, x.weekday].join("|"); },
          stats,
          null,
          function (x) {
            return JSON.stringify([x.orgId || activeScope.orgId || "", x.projectId || activeScope.projectId || "",
              x.squadId || activeScope.squadId || ""]);
          }
        ),
        resetKeys: Object.assign({}, bakData.routine.resetKeys, locData.routine.resetKeys)
      },
      contacts: mergeRecordArrays(
        locData.contacts,
        bakData.contacts,
        function (x) { return [x.name, x.phone].join("|"); },
        stats
      ),
      contactCategories: mergeStringArrays(locData.contactCategories, bakData.contactCategories, null),
      riskTypes: mergeStringArrays(locData.riskTypes, bakData.riskTypes, null),
      shiftLogs: mergedShiftLogs,
      shiftHistory: mergeRecordArrays(
        locData.shiftHistory,
        bakData.shiftHistory,
        function (h) { return [h.date, h.shiftKey, h.crewName, h.archivedAt].join("|"); },
        stats
      ),
      vehicleMemory: mergeStringArrays(locData.vehicleMemory, bakData.vehicleMemory, null),
      newsIdeas: mergeRecordArrays(
        locData.newsIdeas,
        bakData.newsIdeas,
        function (x) { return [x.title, x.time, x.location].join("|"); },
        stats
      ),
      studyDocs: mergeRecordArrays(
        locData.studyDocs,
        bakData.studyDocs,
        function (x) { return [x.title, x.docNo].join("|"); },
        stats
      ),
      constructionSites: mergeRecordArrays(
        locData.constructionSites,
        bakData.constructionSites,
        function (x) { return [x.schedule, x.direction, x.stake, x.title].join("|"); },
        stats,
        null,
        constructionScopeKey
      ),
      constructionActionLogs: mergeRecordArrays(
        localConstructionActions,
        bakData.constructionActionLogs,
        null,
        stats,
        keepConstructionActionRevocation
      ),
      serviceAreaLogs: mergeRecordArrays(
        locData.serviceAreaLogs,
        bakData.serviceAreaLogs,
        function (x) { return [x.areaName, x.shiftDate, x.shiftKey, x.problem].join("|"); },
        stats
      ),
      underBridgeSites: mergeRecordArrays(
        locData.underBridgeSites,
        bakData.underBridgeSites,
        function (x) { return [x.stake, x.name].join("|"); },
        stats
      ),
      emergencyAssets: mergeRecordArrays(
        locData.emergencyAssets,
        bakData.emergencyAssets,
        function (x) { return [x.location, x.assetName].join("|"); },
        stats
      ),
      tunnelChecks: mergeRecordArrays(
        locData.tunnelChecks,
        bakData.tunnelChecks,
        function (x) { return [x.tunnelName, x.checkedAt].join("|"); },
        stats
      )
    };

    const locRem = normalizeShiftReminders(loc.shiftReminders);
    const bakRem = normalizeShiftReminders(bak.shiftReminders);
    const mergedShiftReminders = {
      morning: mergeStringArrays(locRem.morning, bakRem.morning, null),
      middle: mergeStringArrays(locRem.middle, bakRem.middle, null),
      night: mergeStringArrays(locRem.night, bakRem.night, null)
    };

    const locWk = normalizeWeekdayReminders(loc.weekdayReminders);
    const bakWk = normalizeWeekdayReminders(bak.weekdayReminders);
    const mergedWeekdayReminders = {};
    Object.keys(locWk).forEach(function (k) {
      mergedWeekdayReminders[k] = mergeStringArrays(locWk[k], bakWk[k], null);
    });

    const mergedVehicles = mergeRecordArrays(
      normalizeVehiclesList(loc.vehicles),
      normalizeVehiclesList(bak.vehicles),
      function (v) { return v.name; },
      stats,
      function (primary, secondary) {
        const faults = mergeRecordArrays(
          primary.faults,
          secondary.faults,
          function (f) { return [f.desc, f.reportedAt].join("|"); },
          null
        );
        if (faults.length === (Array.isArray(primary.faults) ? primary.faults.length : 0)) {
          return primary;
        }
        return Object.assign({}, primary, { faults: faults });
      }
    );

    const mergedServiceAreas = mergeRecordArrays(
      normalizeServiceAreasList(loc.serviceAreas),
      normalizeServiceAreasList(bak.serviceAreas),
      function (sa) { return sa.name; },
      stats
    );

    const mergedQuickTags = mergeStringArrays(loc.quickTags, bak.quickTags, null);
    const mergedCompQuickTags = mergeStringArrays(loc.compQuickTags, bak.compQuickTags, null);
    const mergedSquadSettings = mergeSquadSettingsObjects(loc.squadSettings, bak.squadSettings);

    return {
      data: mergedData,
      quickTags: mergedQuickTags,
      shiftReminders: mergedShiftReminders,
      vehicles: mergedVehicles,
      weekdayReminders: mergedWeekdayReminders,
      serviceAreas: mergedServiceAreas,
      compQuickTags: mergedCompQuickTags,
      squadSettings: mergedSquadSettings,
      stats: stats
    };
  }

  /**
   * 读取当班情况自动暂存草稿（独立 key 存储，防止误刷新丢失未保存数据）。
   * @returns {object | null} 草稿对象，无草稿或解析异常返回 null
   */
  function loadShiftDraft() {
    try {
      const rawText = global.localStorage.getItem(SHIFT_DRAFT_KEY);
      if (!rawText) {
        return null;
      }
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return null;
      }
      return parsed;
    } catch (error) {
      console.error("[luzheng-storage] 读取当班草稿失败:", error);
      return null;
    }
  }

  /**
   * 实时保存当班情况草稿至 localStorage。
   * @param {object} draftObj - 当前编辑草稿
   * @returns {boolean} 是否保存成功
   */
  function saveShiftDraft(draftObj) {
    if (blockSensitiveWrite(draftObj)) return false;
    try {
      if (!draftObj || typeof draftObj !== "object") {
        return false;
      }
      global.localStorage.setItem(SHIFT_DRAFT_KEY, JSON.stringify(draftObj));
      return true;
    } catch (error) {
      console.error("[luzheng-storage] 暂存当班草稿失败:", error);
      return false;
    }
  }

  function mobileWorkspaceKey(scope, kind) {
    return "luzheng_mobile_workspace_" + kind + "_v1:" +
      JSON.stringify(["orgId", "projectId", "squadId"].map(key => String((scope && scope[key]) || "")));
  }

  function loadMobileWorkspaceDraft(scope) {
    try {
      const draft = JSON.parse(global.localStorage.getItem(mobileWorkspaceKey(scope, "draft")) || "null");
      return draft && typeof draft === "object" && !Array.isArray(draft) ? draft : null;
    } catch (_) { return null; }
  }

  function saveMobileWorkspaceDraft(scope, draft) {
    try {
      const key = mobileWorkspaceKey(scope, "draft");
      if (draft) global.localStorage.setItem(key, JSON.stringify(draft));
      else global.localStorage.removeItem(key);
      return true;
    } catch (_) { return false; }
  }

  function loadMobileWorkspacePhone(scope) {
    try { return global.localStorage.getItem(mobileWorkspaceKey(scope, "phone")) || ""; }
    catch (_) { return ""; }
  }

  function saveMobileWorkspacePhone(scope, phone) {
    try {
      const key = mobileWorkspaceKey(scope, "phone");
      if (phone) global.localStorage.setItem(key, phone);
      else global.localStorage.removeItem(key);
      return true;
    } catch (_) { return false; }
  }

  function readMobileWorkspaceRecords(scope) {
    const raw = JSON.parse(global.localStorage.getItem(mobileWorkspaceKey(scope, "records")) || "[]");
    return Array.isArray(raw) ? raw.filter(record => record && typeof record.id === "string") : null;
  }

  function loadMobileWorkspaceRecords(scope) {
    try { return readMobileWorkspaceRecords(scope) || []; } catch (_) { return []; }
  }

  // 个人填报保存在设备本地，后续由值班机确认入账。
  function saveMobileWorkspaceRecord(scope, record) {
    try {
      const previous = readMobileWorkspaceRecords(scope);
      if (!previous || !record || !record.id) return false;
      const next = [record].concat(previous.filter(item => item.id !== record.id));
      global.localStorage.setItem(mobileWorkspaceKey(scope, "records"), JSON.stringify(next));
      return true;
    } catch (_) { return false; }
  }

  /**
   * 清空已暂存的当班情况草稿（在正式保存本班记录或主动清空后调用）。
   * @returns {void}
   */
  function clearShiftDraft() {
    try {
      global.localStorage.removeItem(SHIFT_DRAFT_KEY);
    } catch (error) {
      console.error("[luzheng-storage] 清空当班草稿失败:", error);
    }
  }

  /**
   * 读取上次导出 JSON 备份的时间戳（毫秒），未备份过返回 0。
   * @returns {number} 时间戳（毫秒）或 0
   */
  function loadLastBackupAt() {
    try {
      const raw = global.localStorage.getItem(LAST_BACKUP_KEY);
      const ts = Number(raw);
      return Number.isFinite(ts) && ts > 0 ? ts : 0;
    } catch (_) {
      return 0;
    }
  }

  /**
   * 保存上次导出 JSON 备份的时间戳。
   * @param {number} [ts=Date.now()] - 时间戳（毫秒）
   * @returns {boolean} 是否写入成功
   */
  function saveLastBackupAt(ts) {
    try {
      const val = Number.isFinite(Number(ts)) && Number(ts) > 0 ? Math.floor(Number(ts)) : Date.now();
      global.localStorage.setItem(LAST_BACKUP_KEY, String(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  /**
   * 创建默认中队与路段配置（空表启动友好，数值使用广贺高速常用默认值）。
   * @returns {object} 默认配置对象
   */
  const DEFAULT_RECORD_TEMPLATES = {
    onSite:
      "当事人{姓名}于{事发时间}驾驶{车牌}{车型}行至{高速名称}{方向}{桩号}，因{事故原因}发生交通事故导致损坏公路路产，事故发生后车辆{车辆位置}，{伤亡车损}，经与当事人现场勘查，损坏路产如下：{损坏清单}。",
    offSite:
      "当事人{姓名}于{事发时间}驾驶{车牌}{车型}行至{高速名称}{方向}{桩号}，因{事故原因}发生交通事故导致损坏公路路产，事故发生后车辆自行离开现场，{伤亡车损}，经现场勘查，损坏路产如下：{损坏清单}。",
    defaultDamageDesc: "现场无人员伤亡，车辆一般损坏"
  };

  const DEFAULT_DIRECTION_MAPPING = {
    ascLabel: "广州方向",
    ascAliases: "上行,南行,广向,往广州,广州",
    descLabel: "广西方向",
    descAliases: "下行,北行,怀集方向,怀集,桂向,往广西,往怀集,广西"
  };

  function createDefaultSquadSettings() {
    return {
      squadName: "",
      myTeam: "",
      dutyPhoneMode: false,
      dutyPhonePassword: "",
      highwayName: "二广高速公路(G55)",
      jurisdictionMin: "K2658+639",
      jurisdictionMax: "K2706+000",
      speedLimit: 120,
      tunnelSpeedLimit: 100,
      speedSplitStake: "",
      speedBeforeSplit: 100,
      speedAfterSplit: 120,
      gapNormalKm: 5,
      gapEmergencyKm: 3,
      exitCountsAsCheck: true,
      constructionStatRule: null,
      crewPresets: ["A班", "B班", "C班"],
      holidayMode: {
        enabled: false,
        endDate: "",
        label: "",
        note: ""
      },
      directionMapping: {
        ascLabel: DEFAULT_DIRECTION_MAPPING.ascLabel,
        ascAliases: DEFAULT_DIRECTION_MAPPING.ascAliases,
        descLabel: DEFAULT_DIRECTION_MAPPING.descLabel,
        descAliases: DEFAULT_DIRECTION_MAPPING.descAliases
      },
      recordTemplates: {
        onSite: DEFAULT_RECORD_TEMPLATES.onSite,
        offSite: DEFAULT_RECORD_TEMPLATES.offSite,
        defaultDamageDesc: DEFAULT_RECORD_TEMPLATES.defaultDamageDesc
      },
      defaultReportUnit: "广贺高速公路路产管理部",
      repairNoPrefix: "TZS-GH",
      repairHandlers: "赵学君、李欣、熊汝杰、孟庆安、陈海龙、周波",
      rescueVehiclesBySquad: null
    };
  }

  /**
   * 规范化中队与路段配置对象，兼容缺省或非法数值。
   * @param {unknown} raw - 原始配置对象
   * @returns {object} 规范化配置
   */
  function normalizeSquadSettings(raw) {
    const def = createDefaultSquadSettings();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return def;
    }
    const sl = Number(raw.speedLimit);
    const tsl = Number(raw.tunnelSpeedLimit);
    const sb = Number(raw.speedBeforeSplit);
    const sa = Number(raw.speedAfterSplit);
    const gn = Number(raw.gapNormalKm);
    const ge = Number(raw.gapEmergencyKm);
    const rt = raw.recordTemplates && typeof raw.recordTemplates === "object" ? raw.recordTemplates : {};
    const dm = raw.directionMapping && typeof raw.directionMapping === "object" ? raw.directionMapping : {};
    return {
      squadName: typeof raw.squadName === "string" ? raw.squadName.trim() : def.squadName,
      myTeam: typeof raw.myTeam === "string" ? raw.myTeam.trim() : def.myTeam,
      dutyPhoneMode: Boolean(raw.dutyPhoneMode),
      dutyPhonePassword: typeof raw.dutyPhonePassword === "string" ? raw.dutyPhonePassword : def.dutyPhonePassword,
      highwayName:
        typeof raw.highwayName === "string" && raw.highwayName.trim()
          ? raw.highwayName.trim()
          : def.highwayName,
      jurisdictionMin: typeof raw.jurisdictionMin === "string" && raw.jurisdictionMin.trim() ? raw.jurisdictionMin.trim() : def.jurisdictionMin,
      jurisdictionMax: typeof raw.jurisdictionMax === "string" && raw.jurisdictionMax.trim() ? raw.jurisdictionMax.trim() : def.jurisdictionMax,
      speedLimit: sl === 80 || sl === 100 || sl === 120 ? sl : def.speedLimit,
      tunnelSpeedLimit: tsl === 60 || tsl === 80 || tsl === 100 ? tsl : def.tunnelSpeedLimit,
      speedSplitStake: typeof raw.speedSplitStake === "string" ? raw.speedSplitStake.trim() : def.speedSplitStake,
      speedBeforeSplit: sb === 80 || sb === 100 || sb === 120 ? sb : def.speedBeforeSplit,
      speedAfterSplit: sa === 80 || sa === 100 || sa === 120 ? sa : def.speedAfterSplit,
      gapNormalKm: Number.isFinite(gn) && gn >= 0 && gn <= 50 ? gn : def.gapNormalKm,
      gapEmergencyKm: Number.isFinite(ge) && ge >= 0 && ge <= 50 ? ge : def.gapEmergencyKm,
      exitCountsAsCheck: raw.exitCountsAsCheck === undefined ? def.exitCountsAsCheck : Boolean(raw.exitCountsAsCheck),
      crewPresets: Array.isArray(raw.crewPresets)
        ? normalizeStringArray(raw.crewPresets)
        : def.crewPresets.slice(),
      holidayMode: {
        enabled: Boolean(raw.holidayMode && raw.holidayMode.enabled),
        endDate: raw.holidayMode && typeof raw.holidayMode.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.holidayMode.endDate.trim())
          ? raw.holidayMode.endDate.trim()
          : "",
        label: raw.holidayMode && typeof raw.holidayMode.label === "string" ? raw.holidayMode.label.trim() : "",
        note: raw.holidayMode && typeof raw.holidayMode.note === "string" ? raw.holidayMode.note.trim() : ""
      },
      directionMapping: {
        ascLabel:
          typeof dm.ascLabel === "string" && dm.ascLabel.trim()
            ? dm.ascLabel.trim()
            : def.directionMapping.ascLabel,
        ascAliases:
          typeof dm.ascAliases === "string"
            ? dm.ascAliases.trim()
            : def.directionMapping.ascAliases,
        descLabel:
          typeof dm.descLabel === "string" && dm.descLabel.trim()
            ? dm.descLabel.trim()
            : def.directionMapping.descLabel,
        descAliases:
          typeof dm.descAliases === "string"
            ? dm.descAliases.trim()
            : def.directionMapping.descAliases
      },
      recordTemplates: {
        onSite:
          typeof rt.onSite === "string" && rt.onSite.trim()
            ? rt.onSite.trim()
            : def.recordTemplates.onSite,
        offSite:
          typeof rt.offSite === "string" && rt.offSite.trim()
            ? rt.offSite.trim()
            : def.recordTemplates.offSite,
        defaultDamageDesc:
          typeof rt.defaultDamageDesc === "string" && rt.defaultDamageDesc.trim()
            ? rt.defaultDamageDesc.trim()
            : def.recordTemplates.defaultDamageDesc
      },
      specialEventTemplates: Array.isArray(raw.specialEventTemplates)
        ? raw.specialEventTemplates
            .filter(function (t) { return t && typeof t === "object" && String(t.title || "").trim() && String(t.text || "").trim(); })
            .map(function (t, i) { return { id: String(t.id || ("se_" + i)), title: String(t.title).trim(), text: String(t.text).trim() }; })
        : undefined,
      defaultReportUnit: typeof raw.defaultReportUnit === "string" && raw.defaultReportUnit.trim()
        ? raw.defaultReportUnit.trim()
        : def.defaultReportUnit,
      repairNoPrefix: typeof raw.repairNoPrefix === "string" && raw.repairNoPrefix.trim()
        ? raw.repairNoPrefix.trim().toUpperCase().replace(/-+$/, "")
        : def.repairNoPrefix,
      repairHandlers: typeof raw.repairHandlers === "string"
        ? raw.repairHandlers.trim()
        : def.repairHandlers,
      rescueVehiclesBySquad: raw.rescueVehiclesBySquad && typeof raw.rescueVehiclesBySquad === "object" && !Array.isArray(raw.rescueVehiclesBySquad)
        ? raw.rescueVehiclesBySquad
        : null,
      constructionStatRule: App.ConstructionStatRules && typeof App.ConstructionStatRules.normalizeRule === "function"
        ? App.ConstructionStatRules.normalizeRule(raw.constructionStatRule, raw.squadName)
        : (raw.constructionStatRule && typeof raw.constructionStatRule === "object" ? raw.constructionStatRule : null)
    };
  }

  /**
   * 读取本地保存的中队与路段配置。
   * @returns {object} 中队配置
   */
  function loadSquadSettings() {
    try {
      const raw = global.localStorage.getItem(SQUAD_SETTINGS_KEY);
      if (!raw) {
        return createDefaultSquadSettings();
      }
      return normalizeSquadSettings(JSON.parse(raw));
    } catch (_) {
      return createDefaultSquadSettings();
    }
  }

  /**
   * 严格使用本地时间生成 YYYY-MM-DD（禁止 toISOString 防晚班 UTC 时差错位）。
   * @param {Date} [dateObj]
   * @returns {string}
   */
  function getLocalTodayDateStr(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  /**
   * 纯只读判断节假日模式当前是否有效（绝不写盘）。
   * @param {object} [cfg]
   * @param {string} [todayStr]
   * @returns {boolean}
   */
  function isHolidayModeActive(cfg, todayStr) {
    const settings = cfg && typeof cfg === "object" ? cfg : loadSquadSettings();
    const hm = settings && settings.holidayMode;
    if (!hm || !hm.enabled) return false;
    const endDate = typeof hm.endDate === "string" ? hm.endDate.trim() : "";
    if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      const today = typeof todayStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(todayStr)
        ? todayStr
        : getLocalTodayDateStr();
      if (today > endDate) return false;
    }
    return true;
  }

  /**
   * 生命周期入口专用：若节假日模式已过自动结束日期，则静默写回关闭状态一次。
   * 严禁在纯渲染函数中调用；受主库只读保护守卫。
   * @param {string} [todayStr]
   * @returns {boolean} 是否发生了过期回退写盘
   */
  function expireHolidayModeIfNeeded(todayStr) {
    if (isMainDataProtected()) return false;
    const cfg = loadSquadSettings();
    const hm = cfg && cfg.holidayMode;
    if (!hm || !hm.enabled) return false;
    const endDate = typeof hm.endDate === "string" ? hm.endDate.trim() : "";
    if (!endDate || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return false;
    const today = typeof todayStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(todayStr)
      ? todayStr
      : getLocalTodayDateStr();
    if (today <= endDate) return false;
    cfg.holidayMode = { enabled: false, endDate: "", label: "", note: "" };
    return saveSquadSettings(cfg);
  }

  /**
   * 保存中队与路段配置至 localStorage。
   * @param {object} nextSettings - 配置对象
   * @returns {boolean} 是否写入成功
   */
  function saveSquadSettings(nextSettings) {
    try {
      global.localStorage.setItem(SQUAD_SETTINGS_KEY, JSON.stringify(normalizeSquadSettings(nextSettings)));
      return true;
    } catch (error) {
      reportError("保存中队与路段配置失败，请检查存储空间。", error);
      return false;
    }
  }

  App.Storage = {
    DATA_KEY: DATA_KEY,
    QUICK_TAGS_KEY: QUICK_TAGS_KEY,
    COMP_QUICK_TAGS_KEY: COMP_QUICK_TAGS_KEY,
    DEFAULT_COMP_QUICK_TAGS: DEFAULT_COMP_QUICK_TAGS,
    SHIFT_REMINDERS_KEY: SHIFT_REMINDERS_KEY,
    SHIFT_DRAFT_KEY: SHIFT_DRAFT_KEY,
    VEHICLES_KEY: VEHICLES_KEY,
    SERVICE_AREAS_KEY: SERVICE_AREAS_KEY,
    WEEKDAY_REMINDERS_KEY: WEEKDAY_REMINDERS_KEY,
    LAST_BACKUP_KEY: LAST_BACKUP_KEY,
    SQUAD_SETTINGS_KEY: SQUAD_SETTINGS_KEY,
    createEmptyData: createEmptyData,
    DEFAULT_RECORD_TEMPLATES: DEFAULT_RECORD_TEMPLATES,
    DEFAULT_DIRECTION_MAPPING: DEFAULT_DIRECTION_MAPPING,
    createDefaultSquadSettings: createDefaultSquadSettings,
    normalizeSquadSettings: normalizeSquadSettings,
    getLocalTodayDateStr: getLocalTodayDateStr,
    isHolidayModeActive: isHolidayModeActive,
    expireHolidayModeIfNeeded: expireHolidayModeIfNeeded,
    loadSquadSettings: loadSquadSettings,
    saveSquadSettings: saveSquadSettings,
    createEmptyShiftReminders: createEmptyShiftReminders,
    createEmptyWeekdayReminders: createEmptyWeekdayReminders,
    setErrorListener: setErrorListener,
    loadData: loadData,
    purgeExpiredCasePII: purgeExpiredCasePII,
    isMainDataProtected: isMainDataProtected,
    getMainDataReadState: function () { return mainDataReadState; },
    getDamagedMainDataText: function () { return damagedMainDataText; },
    restoreMainData: restoreMainData,
    saveData: saveData,
    loadQuickTags: loadQuickTags,
    saveQuickTags: saveQuickTags,
    loadCompQuickTags: loadCompQuickTags,
    saveCompQuickTags: saveCompQuickTags,
    loadShiftReminders: loadShiftReminders,
    saveShiftReminders: saveShiftReminders,
    loadVehicles: loadVehicles,
    saveVehicles: saveVehicles,
    loadServiceAreas: loadServiceAreas,
    saveServiceAreas: saveServiceAreas,
    loadWeekdayReminders: loadWeekdayReminders,
    saveWeekdayReminders: saveWeekdayReminders,
    loadShiftDraft: loadShiftDraft,
    saveShiftDraft: saveShiftDraft,
    clearShiftDraft: clearShiftDraft,
    loadMobileWorkspaceDraft: loadMobileWorkspaceDraft,
    saveMobileWorkspaceDraft: saveMobileWorkspaceDraft,
    loadMobileWorkspacePhone: loadMobileWorkspacePhone,
    saveMobileWorkspacePhone: saveMobileWorkspacePhone,
    loadMobileWorkspaceRecords: loadMobileWorkspaceRecords,
    saveMobileWorkspaceRecord: saveMobileWorkspaceRecord,
    loadLastBackupAt: loadLastBackupAt,
    saveLastBackupAt: saveLastBackupAt,
    buildBackupPayload: buildBackupPayload,
    stripImageFieldsDeep: stripImageFieldsDeep,
    parseBackupPayload: parseBackupPayload,
    mergeBackupPayload: mergeBackupPayload
  };
})(typeof window === "undefined" ? globalThis : window);
