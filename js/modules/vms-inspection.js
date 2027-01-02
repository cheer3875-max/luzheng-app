(function (global) {
  "use strict";

  const App = global.LuzhengApp = global.LuzhengApp || {};
  const TEMPLATE_ID = "tpl_vms_custom_docx";
  const BUILTIN_URL = "./assets/templates/vms-template.docx";
  const MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const ROW_FIELDS = ["location", "reportTime", "content", "reporter", "recorder", "remark"];
  let builtinTemplate;
  let shiftReminder;
  const shownShiftReminders = new Set();
  const patrolMounts = new WeakMap();

  function dateParts(dateKey) {
    if (typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error("请选择有效的巡查日期");
    const date = new Date(dateKey + "T00:00:00Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) throw new Error("巡查日期无效");
    const [year, month, day] = dateKey.split("-").map(Number);
    return { year, month, day, text: year + " 年 " + month + " 月 " + day + " 日" };
  }

  function formatTime(time) {
    return time ? time.slice(0, 2) + " 时 " + time.slice(3) + " 分" : "";
  }

  function buildVmsData(dateKey, config = App.CustomDB.getVmsConfig(), day = App.CustomDB.getVmsDay(dateKey)) {
    const date = dateParts(dateKey);
    const items = day ? day.items : {};
    const rows = config.boards.filter(board => board.enabled).sort((a, b) => a.order - b.order).map(board => {
      const item = Object.hasOwn(items, board.id) ? items[board.id] : {};
      const location = item.location || board.name;
      return {
        location: location,
        reportTime: formatTime(item.reportTime),
        content: item.content || "",
        reporter: item.reporter || "",
        recorder: item.recorder || "",
        remark: item.remark || ""
      };
    });
    return { date: date.text, formCode: config.formCode, docRecorder: day && day.docRecorder || "", rows: rows };
  }

  function buildVmsTextSummary(dateKey, config, day) {
    const data = buildVmsData(dateKey, config, day);
    const lines = [data.date + " 可变情报板巡查"];
    if (data.docRecorder) lines.push("记录人：" + data.docRecorder);
    data.rows.forEach(function (row) {
      const fields = [row.reportTime, row.content, row.reporter && "上报人：" + row.reporter,
        row.recorder && "记录人：" + row.recorder, row.remark && "备注：" + row.remark].filter(Boolean);
      lines.push(row.location + "：" + (fields.join("，") || "未登记"));
    });
    if (!data.rows.length) lines.push("暂无启用点位");
    return lines.join("\n");
  }

  function copyVmsTextSummary(dateKey, config, day) {
    return App.Utils.copyText(buildVmsTextSummary(dateKey, config, day));
  }

  async function getCustomTemplateRecord() {
    return App.FileStore && App.FileStore.getFileRecord
      ? App.FileStore.getFileRecord(TEMPLATE_ID, { strict: true })
      : null;
  }

  async function loadTemplate() {
    const record = await getCustomTemplateRecord();
    if (record && record.blob) return { bytes: await record.blob.arrayBuffer(), builtin: false };
    if (!builtinTemplate) {
      builtinTemplate = global.fetch(BUILTIN_URL).then(function (response) {
        if (!response.ok) throw new Error("内置模板读取失败，请检查离线缓存");
        return response.arrayBuffer();
      }).catch(function (error) {
        builtinTemplate = null;
        throw error;
      });
    }
    return { bytes: await builtinTemplate, builtin: true };
  }

  function makeDocument(bytes, builtin) {
    if (typeof global.PizZip !== "function" || typeof global.docxtemplater !== "function") {
      throw new Error("离线导出组件未加载，请重载工作台");
    }
    const zip = new global.PizZip(bytes);
    const documentPart = zip.file("word/document.xml");
    if (!documentPart || !zip.file("[Content_Types].xml")) throw new Error("文件不是有效的 Word DOCX 模板");
    if (builtin) {
      // 在导出副本中把旧表号转换为字段，内置模板文件的正文和版式保持原样。
      zip.file("word/document.xml", documentPart.asText().replace(">GH-JK-3-001<", ">{formCode}<"));
    }
    const doc = new global.docxtemplater(zip, {
      paragraphLoop: true, linebreaks: true, nullGetter: () => "", errorLogging: false
    });
    if (doc.fileType !== "docx") throw new Error("请上传 Word DOCX 模板");
    return doc;
  }

  function renderDocx(bytes, data, options = {}) {
    const doc = makeDocument(bytes, options.builtin);
    doc.render(data);
    return doc.getZip().generate({ type: "uint8array", compression: "DEFLATE" });
  }

  function validateTemplate(bytes) {
    const row = Object.fromEntries(ROW_FIELDS.map(field => [field, "VMS_PROBE_" + field + "_END"]));
    const secondRow = Object.assign({}, row, { location: "VMS_PROBE_SECOND_ROW_END" });
    const doc = makeDocument(bytes, false);
    doc.render({ date: "VMS_PROBE_DATE_END", docRecorder: "VMS_PROBE_RECORDER_END", formCode: "VMS_PROBE_FORM_END", rows: [row, secondRow] });
    const xml = doc.getZip().file("word/document.xml").asText();
    const rows = xml.match(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g) || [];
    const fieldNames = ROW_FIELDS.filter(field => !rows.some(line => line.includes(row[field]) && line.includes(row.location)));
    if (!rows.some(line => line.includes(secondRow.location) && !line.includes(row.location))) fieldNames.unshift("#rows /rows");
    if (!xml.includes("VMS_PROBE_DATE_END")) fieldNames.unshift("date");
    if (!xml.includes("VMS_PROBE_RECORDER_END")) fieldNames.unshift("docRecorder");
    if (fieldNames.length) throw new Error("模板缺少或位置错误的占位符：" + fieldNames.join("、"));
    return true;
  }

  async function saveTemplate(file) {
    if (!file || !/\.docx$/i.test(file.name || "") || file.size > 5 * 1024 * 1024) {
      throw new Error("请选择不超过 5 MB 的 .docx 模板");
    }
    try {
      validateTemplate(await file.arrayBuffer());
    } catch (error) {
      const reason = error.properties && error.properties.errors && error.properties.errors[0];
      throw new Error("模板校验失败：" + (reason && reason.properties && reason.properties.explanation || error.message));
    }
    return App.FileStore.saveFileRecord(TEMPLATE_ID, file);
  }

  function restoreBuiltinTemplate() {
    if (App.FileStore && App.FileStore.isSupported()) return App.FileStore.deleteFileRecord(TEMPLATE_ID);
    return Promise.resolve();
  }

  function getFileName(dateKey, formCode) {
    const date = dateParts(dateKey);
    const settings = App.Storage.loadSquadSettings();
    const name = String(settings && settings.squadName || "").trim() || "本中队";
    return ([date.year, date.month, date.day].join(".") + name + "可变情报板路面巡查登记表（" + formCode + "）.docx")
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
  }

  function getDocxSharePayload(output) {
    const nav = global.navigator;
    if (!nav || !nav.share || !nav.canShare || typeof global.File !== "function") return null;
    const files = [new global.File([output.bytes], output.fileName, { type: MIME })];
    try {
      return nav.canShare({ files: files }) ? { files: files, title: output.fileName } : null;
    } catch (_) {
      return null;
    }
  }

  function needsFreshShareClick(output) {
    const activation = global.navigator && global.navigator.userActivation;
    return activation && !activation.isActive && getDocxSharePayload(output);
  }

  async function deliverDocx(output, mode) {
    const payload = mode === "download" ? null : getDocxSharePayload(output);
    if (payload) {
      try {
        await global.navigator.share(payload);
        return "shared";
      } catch (error) {
        if (error.name === "AbortError") return "cancelled";
      }
    }
    const url = global.URL.createObjectURL(new global.Blob([output.bytes], { type: MIME }));
    const link = global.document.createElement("a");
    link.href = url;
    link.download = output.fileName;
    global.document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
      global.setTimeout(() => global.URL.revokeObjectURL(url), 1500);
    }
    return "downloaded";
  }

  async function prepareDocx(dateKey, data = buildVmsData(dateKey)) {
    const template = await loadTemplate();
    return { bytes: renderDocx(template.bytes, data, template), fileName: getFileName(dateKey, data.formCode) };
  }

  function exportVmsDocx(dateKey) {
    return prepareDocx(dateKey).then(deliverDocx);
  }

  function prepareSampleDocx() {
    const date = "2027-01-04";
    const config = {
      formCode: App.CustomDB.getVmsConfig().formCode,
      boards: [{ id: "example-a", name: "示例点位 A", enabled: true, order: 1 },
        { id: "example-b", name: "示例点位 B", enabled: true, order: 2 }]
    };
    const day = { docRecorder: "示例记录员", items: { "example-a": {
      reportTime: "09:05", content: "示例标语", reporter: "示例上报员", recorder: "示例记录员", remark: ""
    } } };
    return prepareDocx(date, buildVmsData(date, config, day));
  }

  function enabledBoards(config) {
    return config.boards.filter(board => board.enabled !== false).sort((a, b) => a.order - b.order);
  }

  function isReported(day, id) {
    const items = day && day.items || {};
    const item = Object.hasOwn(items, id) && items[id];
    return Boolean(item && !item.deleted && typeof item.content === "string" && item.content.trim());
  }

  function getVmsProgress(config, day) {
    const boards = enabledBoards(config);
    const done = boards.filter(board => isReported(day, board.id)).length;
    return { done: done, total: boards.length, complete: boards.length > 0 && done === boards.length };
  }

  function syncRoutineAfterVmsWrite(date) {
    const routine = App.Modules && App.Modules.routine;
    if (!routine || !routine.syncVmsCompletion) return true;
    const progress = getVmsProgress(App.CustomDB.getVmsConfig(), App.CustomDB.getVmsDay(date));
    return routine.syncVmsCompletion(date, progress.complete);
  }

  function progressLabel(date, config, day, task, showFull) {
    const progress = getVmsProgress(config, day);
    const routine = App.Modules && App.Modules.routine;
    const manual = !progress.complete && routine && routine.hasManualVmsCompletion &&
      routine.hasManualVmsCompletion(date, task);
    return "情报板 " + progress.done + "/" + progress.total +
      (manual ? " · 已手动完结" : (showFull && progress.complete ? " · 已齐" : ""));
  }

  function isPatrolReminderActive(config, dateKey, shiftKey, manual) {
    if (!enabledBoards(config).length) return false;
    const date = new Date(dateKey + "T00:00:00Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) return false;
    const shift = shiftKey === "afternoon" ? "middle" : shiftKey;
    const shifts = config.shifts || [];
    return manual === true || (config.reminderEnabled !== false && Boolean(shift) &&
      (config.weekdays || []).includes(date.getUTCDay()) &&
      (!shifts.length || shifts.includes(shift) || (shift === "middle" && shifts.includes("afternoon"))));
  }

  function stationKey(name) {
    return String(name || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "").replace(/(?:收费站|站)(?:入口|出口)?$/, "");
  }

  function travelDirection(value, config) {
    const text = String(value || "").trim().replace(/^往/, "");
    const direction = config && App.ProjectConfig.resolveConstructionDirection?.(value, config);
    return direction || { code: text, both: text === "双向" };
  }

  // 站点绑定与桩号区间各走自己的匹配条件，跳过和掉头只改变下一段输入。
  function matchPatrolBoards(config, context, day = {}) {
    if (!isPatrolReminderActive(config, context.dateKey, context.shiftKey, day.manualReminder)) return [];
    const station = stationKey(context.nextStation);
    const end = context.nextStakeM;
    const start = Number.isFinite(context.prevStakeM) ? context.prevStakeM : end;
    const project = App.ProjectConfig?.getActiveProjectContext?.();
    const format = project?.activeSquad?.stakeFormat || project?.config?.stakeFormat;
    const directionConfig = format ? { stakeFormat: format } : null;
    const direction = travelDirection(context.direction, directionConfig);
    return enabledBoards(config).filter(function (board) {
      if (isReported(day, board.id)) return false;
      const boardDirection = travelDirection(board.direction || "双向", directionConfig);
      if (!boardDirection.both && (!direction.code || boardDirection.code !== direction.code)) return false;
      if (board.stationName) return Boolean(station) && station === stationKey(board.stationName);
      return Number.isFinite(board.stakeM) && Number.isFinite(start) && Number.isFinite(end) &&
        board.stakeM >= Math.min(start, end) && board.stakeM <= Math.max(start, end);
    });
  }

  function element(tag, className, text) {
    const node = global.document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(parent, label, action, className = "btn btn-outline") {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    parent.appendChild(node);
    return node;
  }

  function textField(value, tag = "input") {
    const field = element(tag, "form-control");
    if (tag === "input") field.type = "text";
    else field.rows = 2;
    field.value = value || "";
    return field;
  }

  function reportError(error) {
    App.UI.showToast(error.message || "操作失败，请重试", "error");
  }

  function appendPointSwitcher(parent, position, total, previous, next) {
    if (total < 2) return;
    const row = element("div", "vms-point-switcher");
    button(row, "上一处", () => previous?.(), "btn btn-sm btn-outline").disabled = !previous;
    const count = element("span", "vms-point-count", (position + 1) + "/" + total);
    count.setAttribute("role", "status");
    row.appendChild(count);
    button(row, "下一处", () => next?.(), "btn btn-sm btn-outline").disabled = !next;
    parent.appendChild(row);
  }

  function getMountedPatrol(context) {
    if (context.daily) return null;
    const db = App.CustomDB;
    const scope = db.getVmsScopeKey();
    const shift = db.normalizeVmsShift(context.shiftKey);
    return Array.from(global.document.querySelectorAll(".vms-inline")).reverse()
      .map(node => patrolMounts.get(node))
      .find(mount => mount && mount.scope === scope && mount.context.dateKey === context.dateKey &&
        db.normalizeVmsShift(mount.context.shiftKey) === shift &&
        (!context.runId || context.runId === mount.context.runId));
  }

  function createReportForm(context, config, day, board, onSaved) {
    const form = element("div", "section-stack vms-report-form");
    const previous = Object.hasOwn(day.items, board.id) ? day.items[board.id] : {};
    const shift = App.CustomDB.normalizeVmsShift(context.shiftKey);
    const remembered = day.lastPeopleByShift && day.lastPeopleByShift[shift] || {};
    const crew = context.crewName || "";
    const time = textField(previous.reportTime || context.nowHHMM());
    const hint = element("small", "vms-error");
    const timeGroup = App.UI.createFormGroup("上报时间", time);
    timeGroup.appendChild(hint);
    form.appendChild(timeGroup);
    const controls = App.NumericInputs.bindTimeField(time, { baseDate: context.dateKey, hintEl: hint });
    const toolbar = element("div", "vms-wrap");
    const composing = new Set();
    [[-5, "-5m"], [-1, "-1m"], [1, "+1m"], [5, "+5m"], [0, "此刻"]].forEach(function ([delta, label]) {
      button(toolbar, label, function () {
        if (!composing.has(time)) {
          if (delta) controls.nudgeMinutes(delta);
          else controls.setNow();
        }
      }, "btn btn-outline pr-time-nudge-btn");
    });
    form.appendChild(toolbar);
    const content = textField(previous.content, "textarea");
    const shortcuts = element("details", "vms-shortcuts");
    shortcuts.appendChild(element("summary", "", "快捷词"));
    const phraseBar = element("div", "vms-phrase-grid");
    Array.from(new Set(config.phrases.concat("黑屏/故障"))).forEach(function (phrase) {
      button(phraseBar, phrase, function () {
        if (!composing.has(content)) content.value = phrase;
      }, "chip-btn");
    });
    shortcuts.appendChild(phraseBar);
    form.appendChild(shortcuts);
    form.appendChild(App.UI.createFormGroup("情报板内容", content));
    const remark = textField(previous.remark ?? board.remark);
    form.appendChild(App.UI.createFormGroup("备注（选填）", remark));
    const people = element("details", "vms-people");
    people.appendChild(element("summary", "", "上报人和记录人"));
    const reporter = textField(previous.reporter ?? (remembered.reporter || day.lastReporter || crew));
    const recorder = textField(previous.recorder ?? (remembered.recorder || day.lastRecorder || day.docRecorder || crew));
    people.appendChild(App.UI.createFormGroup("上报人", reporter));
    people.appendChild(App.UI.createFormGroup("记录人", recorder));
    form.appendChild(people);
    [time, content, remark, reporter, recorder].forEach(function (field) {
      field.addEventListener("compositionstart", () => composing.add(field));
      field.addEventListener("compositionend", () => composing.delete(field));
    });
    button(form, "保存登记", function () {
      if (composing.size) return;
      const reportTime = App.NumericInputs.parseCompactTime(time.value);
      if (!reportTime || !content.value.trim()) {
        hint.textContent = reportTime ? "" : "请输入有效的上报时间";
        App.UI.showToast(reportTime ? "请填写情报板内容" : "请输入有效的上报时间", "warning");
        return;
      }
      const mount = getMountedPatrol(context);
      const inSegment = mount?.pending().some(point => point.id === board.id);
      const ok = App.CustomDB.saveVmsItem(context.dateKey, board.id, {
        location: board.name, reportTime: reportTime, content: content.value, remark: remark.value,
        reporter: reporter.value, recorder: recorder.value, shiftKey: shift, runId: context.runId || previous.runId || (inSegment ? mount.context.runId : "")
      });
      App.UI.showToast(ok ? "情报板登记已保存" : "登记保存失败，请重试", ok ? "success" : "error");
      if (ok) onSaved(inSegment ? mount.saved(board) : null);
    }, "btn btn-primary");
    return form;
  }

  async function revokeReport(context, board) {
    if (!(await App.UI.confirmDialog("撤销情报板登记？", board.name))) return false;
    if (App.CustomDB.revokeVmsItem(context.dateKey, board.id, context.daily ? "" : context.shiftKey)) return true;
    reportError(new Error("撤销保存失败，请重试"));
    return false;
  }

  function openPatrolDrawer(context, config, onChanged, onClose) {
    const db = App.CustomDB;
    const boards = enabledBoards(config);
    const body = element("div", "section-stack vms-drawer");
    const dayLabel = element("small", "text-muted", context.dateKey);
    body.appendChild(dayLabel);
    const completion = element("strong", "vms-progress");
    body.appendChild(completion);
    const readDay = () => db.getVmsDay(context.dateKey, context.daily ? "" : context.shiftKey);
    let day = readDay();
    const reminder = element("input");
    reminder.type = "checkbox";
    reminder.checked = day.manualReminder;
    const label = element("label", "vms-reminder");
    label.appendChild(reminder);
    label.appendChild(global.document.createTextNode("今日顺路提醒（额外开启）"));
    body.appendChild(label);
    const editor = element("div", "section-stack vms-drawer-editor");
    const allPoints = element("details", "vms-drawer-points");
    allPoints.appendChild(element("summary", "", "全部点位"));
    const list = element("div", "section-stack");
    allPoints.appendChild(list);
    body.appendChild(editor);
    body.appendChild(allPoints);
    const mounted = getMountedPatrol(context);
    let closeDrawer;

    function showBoard(board) {
      editor.textContent = "";
      if (!board) return;
      const segment = mounted?.points() || [];
      const queue = segment.includes(board.id) ?
        segment.map(id => boards.find(point => point.id === id)).filter(Boolean) : boards;
      const index = queue.indexOf(board);
      appendPointSwitcher(editor, index, queue.length,
        index > 0 ? () => showBoard(queue[index - 1]) : null,
        index + 1 < queue.length ? () => showBoard(queue[index + 1]) : null);
      editor.appendChild(element("strong", "", board.name));
      editor.appendChild(createReportForm(context, config, day, board, function (route) {
        changed();
        if (route?.advance) {
          closeDrawer?.();
          route.advance();
          return;
        }
        const upcoming = queue.slice(index + 1).concat(queue.slice(0, index));
        showBoard(route?.next ? boards.find(point => point.id === route.next.id) :
          upcoming.find(point => !isReported(day, point.id)));
      }));
    }

    function refresh() {
      day = readDay();
      reminder.checked = day.manualReminder;
      const progress = getVmsProgress(config, day);
      completion.textContent = context.daily ? progressLabel(context.dateKey, config, day, null, true) :
        "情报板 " + progress.done + "/" + progress.total + (progress.complete ? " ✓" : "");
      completion.classList.toggle("is-complete", progress.complete);
      list.textContent = "";
      boards.forEach(function (board) {
        const saved = Object.hasOwn(day.items, board.id);
        const row = element("div", "vms-drawer-row");
        button(row, board.name + (isReported(day, board.id) ? " · 已登记" : " · 未登记"), () => showBoard(board));
        if (saved) button(row, "撤销", async function () {
          if (!(await revokeReport(context, board))) return;
          changed();
          showBoard(board);
        });
        list.appendChild(row);
      });
    }
    function changed() {
      prepared = null;
      refresh();
      mounted?.refresh();
      onChanged();
    }
    reminder.addEventListener("change", function () {
      if (!db.setVmsReminder(context.dateKey, reminder.checked)) {
        reminder.checked = day.manualReminder;
        reportError(new Error("提醒设置保存失败，请重试"));
        return;
      }
      changed();
    });

    const footer = element("div", "section-stack vms-drawer-footer");
    const recorder = textField(day.docRecorder);
    footer.appendChild(App.UI.createFormGroup("表尾记录人", recorder));
    const operations = element("div", "vms-export-actions");
    footer.appendChild(operations);
    function confirmRecorder() {
      if (recorder.value.trim() === day.docRecorder) return;
      if (!db.saveVmsDay(context.dateKey, { docRecorder: recorder.value })) throw new Error("表尾记录人保存失败");
      changed();
    }
    const recorderGroup = footer.firstChild;
    button(recorderGroup, "确认记录人", function () {
      try { confirmRecorder(); App.UI.showToast("表尾记录人已确认", "success"); }
      catch (error) { reportError(error); }
    });
    button(operations, "复制文本汇总", async function () {
      try {
        confirmRecorder();
        const copied = await copyVmsTextSummary(context.dateKey, config, readDay());
        App.UI.showToast(copied ? "汇总已复制" : "复制失败", copied ? "success" : "warning");
      } catch (error) { reportError(error); }
    });
    let prepared = null;
    let exporting = false;
    async function exportAction(mode) {
      if (exporting) return;
      exporting = true;
      try {
        confirmRecorder();
        const output = prepared || await prepareDocx(context.dateKey, buildVmsData(context.dateKey, config, readDay()));
        if (mode === "share" && !prepared && needsFreshShareClick(output)) {
          prepared = output;
          App.UI.showToast("文档已就绪，请再点一次系统分享", "info");
          return;
        }
        prepared = null;
        const status = await deliverDocx(output, mode);
        if (status !== "cancelled") App.UI.showToast(status === "shared" ? "已打开系统分享" : "下载已发起", "success");
      } catch (error) { reportError(error); }
      finally { exporting = false; }
    }
    button(operations, "系统分享 / 发 OA (.docx)", () => exportAction("share"));
    button(operations, "下载 .docx", () => exportAction("download"));
    refresh();
    const first = mounted?.pending()[0] || boards.find(board => !isReported(day, board.id)) || boards[0];
    showBoard(first && boards.find(board => board.id === first.id));
    closeDrawer = App.UI.openModal({ title: context.daily ? "今日情报板" : "当班情报板", bodyEl: body, footerEl: footer, bottomSheet: true, onClose: onClose });
  }

  function appendRoutineActions(parent, task, date, onChanged) {
    const line = element("div", "vms-routine-line");
    const status = element("span", "vms-progress");
    const actions = element("div", "vms-routine-actions");
    line.appendChild(status);
    line.appendChild(actions);
    parent.appendChild(line);
    line.addEventListener("click", event => event.stopPropagation());

    const shifts = App.Modules && App.Modules["shift-stats"];
    const draft = shifts && shifts.getActiveDraft && shifts.getActiveDraft();
    const context = {
      dateKey: date, shiftKey: draft && draft.shiftKey || "", runId: "", daily: true,
      crewName: draft && draft.crewName || "",
      nowHHMM: function () {
        const route = App.PatrolRouteUI;
        return route && route.formatIsoWithOffset ? route.formatIsoWithOffset(Date.now()).slice(11, 16) : new Date().toTimeString().slice(0, 5);
      }
    };
    let prepared = null;
    function refresh() {
      prepared = null;
      const config = App.CustomDB.getVmsConfig();
      const day = App.CustomDB.getVmsDay(date);
      status.textContent = progressLabel(date, config, day, task, true);
      status.classList.toggle("is-complete", getVmsProgress(config, day).complete);
    }
    button(actions, "总览 / 补录", function () {
      let changed = false;
      openPatrolDrawer(context, App.CustomDB.getVmsConfig(), function () {
        changed = true;
        refresh();
        onChanged();
      }, function () {
        if (changed && App.renderCurrentTab) App.renderCurrentTab();
      });
    });
    button(actions, "复制文本", async function () {
      try {
        const ok = await copyVmsTextSummary(date);
        App.UI.showToast(ok ? "汇总已复制" : "复制失败", ok ? "success" : "warning");
      } catch (error) { reportError(error); }
    });
    const exportButton = button(actions, "导出 .docx", async function () {
      exportButton.disabled = true;
      try {
        const data = buildVmsData(date);
        const snapshot = JSON.stringify(data);
        const cached = prepared && prepared.snapshot === snapshot;
        const output = cached ? prepared.output : await prepareDocx(date, data);
        if (!cached && needsFreshShareClick(output)) {
          prepared = { snapshot: snapshot, output: output };
          App.UI.showToast("文档已就绪，请再点一次导出以打开系统分享", "info");
          return;
        }
        prepared = null;
        const result = await deliverDocx(output);
        if (result !== "cancelled") App.UI.showToast(result === "shared" ? "已打开系统分享" : "下载已发起", "success");
      } catch (error) { reportError(error); }
      finally { exportButton.disabled = false; }
    });
    refresh();
  }

  function openShiftCheckin(context, onChanged = function () {}) {
    const config = App.CustomDB.getVmsConfig();
    if (!config.boards.length) return;
    openPatrolDrawer(context, config, onChanged);
  }

  function dismissShiftNotice(reminder) {
    if (!reminder.notice) return;
    reminder.notice.remove();
    reminder.notice = null;
  }

  function refreshShiftReminder() {
    if (shiftReminder && shiftReminder.parent.isConnected) updateShiftReminder(shiftReminder);
  }

  function updateShiftReminder(reminder) {
    const { parent, context, scope, key, weekdayLabel } = reminder;
    const db = App.CustomDB;
    const config = db.getVmsConfig();
    if (scope !== db.getVmsScopeKey() || !isPatrolReminderActive(config, context.dateKey, context.shiftKey)) {
      dismissShiftNotice(reminder);
      if (reminder.capsule) reminder.capsule.remove();
      reminder.capsule = null;
      return;
    }
    const progress = getVmsProgress(config, db.getVmsDay(context.dateKey, context.shiftKey));
    function open() {
      dismissShiftNotice(reminder);
      reminder.capsule.focus();
      openShiftCheckin(reminder.context);
    }
    if (!reminder.capsule) reminder.capsule = button(parent, "", open, "chip-btn vms-shift-capsule");
    reminder.capsule.textContent = weekdayLabel + " · 情报板 " + progress.done + "/" + progress.total + (progress.complete ? " ✓" : "");
    reminder.capsule.classList.toggle("is-complete", progress.complete);
    if (progress.complete) {
      dismissShiftNotice(reminder);
      return;
    }
    if (!shownShiftReminders.has(key)) {
      shownShiftReminders.add(key);
      const notice = element("div", "vms-shift-notice");
      const message = element("span", "", "本班情报板待打卡");
      message.setAttribute("role", "status");
      notice.appendChild(message);
      button(notice, "去打卡", open, "btn btn-sm btn-primary");
      button(notice, "稍后处理", () => {
        dismissShiftNotice(reminder);
        reminder.capsule.focus();
      }, "btn btn-sm btn-outline");
      parent.appendChild(notice);
      reminder.notice = notice;
    }
  }

  function appendShiftReminder(parent, shift, weekdayLabel) {
    const scope = App.CustomDB.getVmsScopeKey();
    const context = {
      dateKey: shift.date, shiftKey: shift.shiftKey, crewName: shift.crewName,
      nowHHMM: () => App.PatrolRouteUI.formatIsoWithOffset(Date.now()).slice(11, 16)
    };
    const key = JSON.stringify([scope, context.dateKey, App.CustomDB.normalizeVmsShift(context.shiftKey)]);
    if (shiftReminder?.key === key) {
      Object.assign(shiftReminder, { parent, context, weekdayLabel });
      if (shiftReminder.capsule) parent.appendChild(shiftReminder.capsule);
      if (shiftReminder.notice) parent.appendChild(shiftReminder.notice);
    } else {
      shiftReminder = { parent, context, scope, key, weekdayLabel };
    }
    updateShiftReminder(shiftReminder);
  }

  function createPatrolPanel(context) {
    const db = App.CustomDB;
    const config = db.getVmsConfig();
    if (!config.boards.length) return null;
    return {
      open: () => openShiftCheckin(context),
      mount: function (card, routeSegment, advance) {
        const inline = element("div", "vms-inline");
        const details = element("details", "vms-inline-details");
        const summary = element("summary");
        const switcher = element("div");
        const editor = element("div");
        details.appendChild(summary);
        details.appendChild(switcher);
        details.appendChild(editor);
        inline.appendChild(details);
        card.appendChild(inline);
        const recent = element("div", "vms-wrap vms-recent");
        card.appendChild(recent);
        const segment = Object.assign({}, context, routeSegment);
        const order = [];
        let selection;
        let lastSaved;
        const readDay = () => db.getVmsDay(context.dateKey, context.shiftKey);
        const pending = (day = readDay()) => matchPatrolBoards(config, segment, day);

        function saved(point) {
          lastSaved = point;
          const matches = pending();
          const after = matches.find(board => order.indexOf(board.id) > order.indexOf(point.id));
          const next = after || matches[0];
          refresh(next);
          return { next, advance: next ? null : () => advance(() => !pending().length) };
        }

        function refresh(preferred) {
          const day = readDay();
          const matches = pending(day);
          for (const point of matches) {
            if (!order.includes(point.id)) order.push(point.id);
          }
          recent.textContent = "";
          const last = lastSaved;
          if (last && isReported(day, last.id)) {
            button(recent, "撤销刚登记：" + last.name, async function () {
              if (!(await revokeReport(context, last))) return;
              lastSaved = null;
              refresh(last);
            }, "btn btn-sm btn-outline");
          }
          const point = matches.find(board => board.id === (preferred || selection)?.id) || matches[0];
          inline.hidden = !point;
          if (!point) {
            selection = null;
            editor.textContent = "";
            return;
          }
          const index = matches.indexOf(point);
          summary.textContent = point.name + " · 本段待录 " + matches.length + " 处";
          switcher.textContent = "";
          appendPointSwitcher(switcher, order.indexOf(point.id), order.length,
            index > 0 ? () => refresh(matches[index - 1]) : null,
            index + 1 < matches.length ? () => refresh(matches[index + 1]) : null);
          if (point.id === selection?.id) return;
          selection = point;
          editor.textContent = "";
          editor.appendChild(createReportForm(context, config, day, point, function (route) {
            if (!route) route = saved(point);
            route.advance?.();
          }));
        }

        patrolMounts.set(inline, { scope: db.getVmsScopeKey(), context, pending, saved, refresh, points: () => order });
        refresh();
      }
    };
  }

  App.Modules = App.Modules || {};
  App.Modules["vms-inspection"] = {
    buildVmsData, buildVmsTextSummary, copyVmsTextSummary, exportVmsDocx, prepareDocx, deliverDocx, needsFreshShareClick,
    renderDocx, validateTemplate, getCustomTemplateRecord, saveTemplate, restoreBuiltinTemplate, prepareSampleDocx,
    isPatrolReminderActive, matchPatrolBoards, createPatrolPanel, appendShiftReminder, refreshShiftReminder,
    getVmsProgress, syncRoutineAfterVmsWrite, appendRoutineActions
  };
})(window);
