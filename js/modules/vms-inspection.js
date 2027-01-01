(function (global) {
  "use strict";

  const App = global.LuzhengApp = global.LuzhengApp || {};
  const TEMPLATE_ID = "tpl_vms_custom_docx";
  const BUILTIN_URL = "./assets/templates/vms-template.docx";
  const MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const ROW_FIELDS = ["location", "reportTime", "content", "reporter", "recorder", "remark"];
  let builtinTemplate;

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
      const location = item.location || [board.name, board.stationName, board.stake, board.direction].filter(Boolean).join(" ");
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

  function buildVmsTextSummary(dateKey) {
    const data = buildVmsData(dateKey);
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

  function copyVmsTextSummary(dateKey) {
    return App.Utils.copyText(buildVmsTextSummary(dateKey));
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

  async function deliverDocx(output) {
    const nav = global.navigator;
    if (nav && nav.share && nav.canShare && typeof global.File === "function") {
      const payload = { files: [new global.File([output.bytes], output.fileName, { type: MIME })], title: output.fileName };
      try {
        if (nav.canShare({ files: payload.files })) {
          await nav.share(payload);
          return "shared";
        }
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

  App.Modules = App.Modules || {};
  App.Modules["vms-inspection"] = {
    buildVmsData, buildVmsTextSummary, copyVmsTextSummary, exportVmsDocx, prepareDocx, deliverDocx,
    renderDocx, validateTemplate, getCustomTemplateRecord, saveTemplate, restoreBuiltinTemplate, prepareSampleDocx
  };
})(window);
