/**
 * 路产赔（补）偿 7 份文书整包导出弹窗模块 (js/modules/case-doc-export-modal.js)
 * - 复用现有弹窗与表单样式，不改动 IndexedDB / storage.js schema，纯渲染零写盘
 * - fetch 读取 7 份中文模板路径统一使用 encodeURI，与 sw.js 预缓存键严格一致
 * - 最多支持 4 张现场照片；非 JPEG 图片自动经 Canvas 转为 JPEG（失败则明确拦截提示）
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function toInputDateTime(val, addMinutes) {
    var d = null;
    if (val) {
      var s = String(val).trim();
      var m = s.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})[日\sT]+(\d{1,2})[:时](\d{1,2})/);
      if (m) {
        d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0);
      }
    }
    if (!d || isNaN(d.getTime())) {
      if (typeof addMinutes !== "number") return "";
      d = new Date();
    }
    if (typeof addMinutes === "number" && addMinutes !== 0) {
      d = new Date(d.getTime() + addMinutes * 60000);
    }
    return (
      d.getFullYear() +
      "-" +
      pad2(d.getMonth() + 1) +
      "-" +
      pad2(d.getDate()) +
      " " +
      pad2(d.getHours()) +
      ":" +
      pad2(d.getMinutes())
    );
  }

  var LAST_SQUAD_FULL_NAME_KEY = "luzheng_case_doc_squad_full_name_v1";

  function readSavedSquadFullName() {
    try {
      return String(localStorage.getItem(LAST_SQUAD_FULL_NAME_KEY) || "").trim();
    } catch (_) {
      return "";
    }
  }

  function saveSquadFullName(val) {
    var clean = String(val || "").trim();
    if (!clean) return;
    try {
      localStorage.setItem(LAST_SQUAD_FULL_NAME_KEY, clean);
    } catch (_) {}
  }

  function readActiveSquadFullName() {
    var remembered = readSavedSquadFullName();
    if (remembered) return remembered;
    var pc = App.ProjectConfig;
    if (pc && typeof pc.getActiveProjectContext === "function") {
      var ctx = pc.getActiveProjectContext();
      var sq = ctx && ctx.activeSquad;
      if (sq) {
        var full = String(sq.squadFullName || sq.fullName || sq.squadName || "").trim();
        if (full) return full;
      }
    }
    return "";
  }

  /**
   * 将用户选择的图片文件转为 JPEG Uint8Array；非 JPEG 尝试通过 Canvas 转码。
   */
  function fileToJpegBytes(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error("未选择有效文件"));
        return;
      }
      var isJpegMime = /^image\/jpe?g$/i.test(file.type || "");
      var isJpegExt = /\.jpe?g$/i.test(file.name || "");
      if (isJpegMime || isJpegExt) {
        file.arrayBuffer().then(
          function (buf) {
            var bytes = new Uint8Array(buf);
            if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
              resolve(bytes);
            } else {
              convertViaCanvas(file).then(resolve, reject);
            }
          },
          function () {
            reject(new Error("读取照片失败：" + (file.name || "")));
          }
        );
        return;
      }
      convertViaCanvas(file).then(resolve, reject);
    });
  }

  function convertViaCanvas(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//i.test(file.type || "") && !/\.(png|webp|gif|bmp|heic)$/i.test(file.name || "")) {
        reject(new Error("仅支持 JPEG / PNG / WebP 等图片格式：" + (file.name || "")));
        return;
      }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || img.width || 1280;
          canvas.height = img.naturalHeight || img.height || 960;
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          URL.revokeObjectURL(url);
          canvas.toBlob(
            function (blob) {
              if (!blob) {
                reject(new Error("图片转换 JPEG 失败：" + (file.name || "")));
                return;
              }
              blob.arrayBuffer().then(
                function (buf) {
                  resolve(new Uint8Array(buf));
                },
                function () {
                  reject(new Error("读取转换后图片失败"));
                }
              );
            },
            "image/jpeg",
            0.88
          );
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(new Error("图片转换 JPEG 失败：" + (err && err.message ? err.message : "")));
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("浏览器无法解码该图片，请转换为 JPG 后再上传：" + (file.name || "")));
      };
      img.src = url;
    });
  }

  /**
   * 统一使用 encodeURI 读取离线预缓存的 7 份模板字节（与 sw.js 键名完全一致）。
   */
  function loadAllTemplates(exporter) {
    var tasks = exporter.TEMPLATE_FILES.map(function (meta) {
      var url = "./assets/templates/" + encodeURI(meta.name);
      return fetch(url).then(function (resp) {
        if (!resp.ok) {
          throw new Error("模板加载失败（" + resp.status + "）：" + meta.name);
        }
        return resp.arrayBuffer().then(function (buf) {
          return { name: meta.name, bytes: new Uint8Array(buf) };
        });
      });
    });
    return Promise.all(tasks).then(function (pairs) {
      var map = {};
      pairs.forEach(function (item) {
        map[item.name] = item.bytes;
      });
      return map;
    });
  }

  function makeInput(value, placeholder) {
    var el = document.createElement("input");
    el.type = "text";
    el.className = "form-control";
    el.value = value == null ? "" : String(value);
    if (placeholder) el.placeholder = placeholder;
    return el;
  }

  function makeSection(title, openDefault) {
    var det = document.createElement("details");
    det.className = "card";
    det.style.padding = "10px 12px";
    if (openDefault) det.open = true;
    var sum = document.createElement("summary");
    sum.className = "card-title";
    sum.style.cssText = "font-size:14px;cursor:pointer;font-weight:700;";
    sum.textContent = title;
    var inner = document.createElement("div");
    inner.className = "section-stack";
    inner.style.marginTop = "10px";
    det.appendChild(sum);
    det.appendChild(inner);
    return { det: det, inner: inner };
  }

  function makeRow2(leftLabel, leftEl, rightLabel, rightEl) {
    var row = document.createElement("div");
    row.className = "form-row-2";
    row.appendChild(App.UI.createFormGroup(leftLabel, leftEl));
    row.appendChild(App.UI.createFormGroup(rightLabel, rightEl));
    return row;
  }

  /**
   * 打开「导出 7 份案件文书 (.zip)」弹窗。
   */
  function openCaseDocExportModal(record) {
    if (record && record.piiPurgedAt) {
      App.UI.showToast("该记录已自动消去涉事敏感信息，不可导出文书", "warning");
      return;
    }
    var builder = App.CaseDocBuilder;
    var exporter = App.CaseDocExporter;
    if (!builder || !exporter) {
      App.UI.showToast("文书导出模块尚未加载，请刷新页面重试", "error");
      return;
    }

    var rec = record || {};
    var adapted = builder.adaptCompensationRecordToDocInput(rec, {});
    var baseIncident =
      rec.incidentTime ||
      (rec.incidentDate && rec.incidentTimeHHmm ? rec.incidentDate + " " + rec.incidentTimeHHmm : rec.incidentDate) ||
      "";
    var accTimeDefault = toInputDateTime(baseIncident, 0);
    var yearDefault = accTimeDefault ? accTimeDefault.slice(0, 4) : String(new Date().getFullYear());

    var body = document.createElement("div");
    body.className = "section-stack";

    var tip = document.createElement("div");
    tip.className = "text-muted";
    tip.style.cssText = "font-size:12px;line-height:1.45;";
    tip.textContent =
      "已自动带出车牌「" +
      (adapted.plateNo || "未填") +
      "」、明细 " +
      (adapted.damages ? adapted.damages.length : 0) +
      " 项；请核对案号、时间链与人员后一键导出 7 份文书 .zip（离线可用）。";
    body.appendChild(tip);

    // ① 案号与时间链
    var sec1 = makeSection("1. 案号与时间链", true);
    var caseYearIn = makeInput(yearDefault, "如 2027");
    var caseSeqIn = makeInput("", "如 001");
    var weatherIn = makeInput("晴", "如 晴/多云/小雨");
    var accidentTimeIn = makeInput(accTimeDefault, "YYYY-MM-DD HH:mm");
    var inspectStartIn = makeInput(accTimeDefault ? toInputDateTime(accTimeDefault, 15) : "", "YYYY-MM-DD HH:mm");
    var photoTimeIn = makeInput(accTimeDefault ? toInputDateTime(accTimeDefault, 20) : "", "YYYY-MM-DD HH:mm");
    var inquiryTimeIn = makeInput(accTimeDefault ? toInputDateTime(accTimeDefault, 25) : "", "YYYY-MM-DD HH:mm");
    var inspectEndIn = makeInput(accTimeDefault ? toInputDateTime(accTimeDefault, 40) : "", "YYYY-MM-DD HH:mm");

    sec1.inner.appendChild(makeRow2("案号年份", caseYearIn, "案件序号", caseSeqIn));
    sec1.inner.appendChild(makeRow2("天气", weatherIn, "案发时间", accidentTimeIn));
    sec1.inner.appendChild(makeRow2("勘验开始时间", inspectStartIn, "拍照时间", photoTimeIn));
    sec1.inner.appendChild(makeRow2("询问时间", inquiryTimeIn, "勘验结束时间", inspectEndIn));
    body.appendChild(sec1.det);

    // ② 当事人、执法人员与涉事单位
    var sec2 = makeSection("2. 当事人、执法人员与单位", false);
    sec2.setAttribute("data-sensitive-accident", "true");
    var driverNameIn = makeInput(rec.partyName || "", "当事人姓名");
    var driverPhoneIn = makeInput(rec.partyPhone || "", "联系电话");
    var driverGenderIn = makeInput(rec.partyGender || "男", "男 / 女");
    var driverAgeIn = makeInput(rec.partyAge || "", "如 38");
    var driverAddressIn = makeInput(rec.partyAddress || rec.ownerAddress || "", "联系地址");
    var driverZipIn = makeInput(rec.postcode || "", "邮编");
    var officer1NameIn = makeInput("", "路政员 1 姓名");
    var officer1TitleIn = makeInput("", "职务（选填）");
    var officer2NameIn = makeInput("", "路政员 2 姓名");
    var officer2TitleIn = makeInput("", "职务（选填）");
    var defaultCompany =
      rec.ownerName && !rec.ownerSameAsParty && String(rec.ownerName).trim() !== String(rec.partyName || "").trim()
        ? String(rec.ownerName).trim()
        : "无";
    var companyNameIn = makeInput(defaultCompany, "无则填 无");
    var legalRepIn = makeInput("无", "无则填 无");
    var squadFullNameIn = makeInput(readActiveSquadFullName(), "完整中队全称（可手动覆盖）");
    var driverUnitTitleIn = makeInput("", "留空自动填：司机 或 单位名+司机");
    var casualtyIn = makeInput("无人员伤亡", "如 无人员伤亡");
    var vehicleDamageIn = makeInput("车辆一般损坏", "如 车辆一般损坏");
    var photoRemarkIn = makeInput("无", "无则填 无");
    var inspectResultTa = document.createElement("textarea");
    inspectResultTa.className = "form-control";
    inspectResultTa.rows = 3;
    inspectResultTa.placeholder = "留空则按事故与明细自动生成";
    inspectResultTa.value = String(rec.customInspectResultText || "").trim();

    sec2.inner.appendChild(makeRow2("当事人姓名", driverNameIn, "联系电话", driverPhoneIn));
    sec2.inner.appendChild(makeRow2("性别", driverGenderIn, "年龄", driverAgeIn));
    sec2.inner.appendChild(makeRow2("地址", driverAddressIn, "邮编", driverZipIn));
    sec2.inner.appendChild(makeRow2("执法员 1", officer1NameIn, "执法员 1 职务", officer1TitleIn));
    sec2.inner.appendChild(makeRow2("执法员 2", officer2NameIn, "执法员 2 职务", officer2TitleIn));
    sec2.inner.appendChild(makeRow2("涉事单位", companyNameIn, "法定代表人", legalRepIn));
    sec2.inner.appendChild(makeRow2("中队全称", squadFullNameIn, "单位及职务", driverUnitTitleIn));
    sec2.inner.appendChild(makeRow2("伤亡情况", casualtyIn, "车损情况", vehicleDamageIn));
    sec2.inner.appendChild(App.UI.createFormGroup("照片备注", photoRemarkIn));
    sec2.inner.appendChild(App.UI.createFormGroup("勘验情况及结果（可选覆盖）", inspectResultTa));
    body.appendChild(sec2.det);

    // ③ 现场照片（支持批量选图 + 4 个独立有序槽位：照片01 ~ 照片04）
    var sec3 = makeSection("3. 现场照片（最多 4 格，选填）", false);
    sec3.setAttribute("data-sensitive-accident", "true");
    var batchBar = document.createElement("div");
    batchBar.style.cssText = "display:flex;gap:8px;align-items:center;";
    var batchBtn = document.createElement("button");
    batchBtn.type = "button";
    batchBtn.className = "btn btn-sm btn-secondary";
    batchBtn.style.flex = "1";
    batchBtn.textContent = "批量选择照片（最多 4 张）";
    var clearAllBtn = document.createElement("button");
    clearAllBtn.type = "button";
    clearAllBtn.className = "btn btn-sm btn-outline";
    clearAllBtn.textContent = "清空全部";
    var batchInput = document.createElement("input");
    batchInput.type = "file";
    batchInput.accept = "image/*";
    batchInput.multiple = true;
    batchInput.style.display = "none";
    batchBar.appendChild(batchBtn);
    batchBar.appendChild(clearAllBtn);
    batchBar.appendChild(batchInput);
    sec3.inner.appendChild(batchBar);

    var photoGrid = document.createElement("div");
    photoGrid.style.cssText = "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;";
    var photoStatus = document.createElement("div");
    photoStatus.className = "text-muted";
    photoStatus.style.fontSize = "12px";
    photoStatus.textContent = "可批量选图或点击单格上传（留空仍可导出 7 份文书）。非 JPEG 自动转 JPG。";
    var selectedPhotos = [null, null, null, null];
    var previewUrls = [null, null, null, null];
    var slotControls = [];

    function refreshPhotoStatus() {
      var count = selectedPhotos.filter(Boolean).length;
      photoStatus.textContent = count > 0
        ? ("已就绪 " + count + "/4 张照片（导出锁定 9.50×14.61 cm）")
        : "可批量选图或点击单格上传（留空仍可导出 7 份文书）。非 JPEG 自动转 JPG。";
    }

    function clearSlotUrl(i) {
      if (previewUrls[i]) {
        try { URL.revokeObjectURL(previewUrls[i]); } catch (_) {}
        previewUrls[i] = null;
      }
    }

    function resetSlotUI(slotIdx) {
      var ctrl = slotControls[slotIdx];
      selectedPhotos[slotIdx] = null;
      clearSlotUrl(slotIdx);
      if (!ctrl) return;
      ctrl.thumbBox.textContent = "+ 点击选择";
      ctrl.clearBtn.style.display = "none";
    }

    function applyFileToSlot(slotIdx, file) {
      var ctrl = slotControls[slotIdx];
      if (!ctrl || !file) return Promise.resolve();
      ctrl.thumbBox.textContent = "处理中…";
      return fileToJpegBytes(file)
        .then(function (bytes) {
          selectedPhotos[slotIdx] = { bytes: bytes, name: file.name };
          clearSlotUrl(slotIdx);
          var url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
          previewUrls[slotIdx] = url;
          ctrl.thumbBox.textContent = "";
          var img = document.createElement("img");
          img.src = url;
          img.alt = ctrl.slotLabel;
          img.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;";
          ctrl.thumbBox.appendChild(img);
          ctrl.clearBtn.style.display = "";
        })
        .catch(function (err) {
          resetSlotUI(slotIdx);
          var msg = err && err.message ? err.message : "照片格式不受支持";
          App.UI.showToast(msg, "error");
        });
    }

    [0, 1, 2, 3].forEach(function (slotIdx) {
      var slotLabel = "照片0" + (slotIdx + 1);
      var card = document.createElement("div");
      card.style.cssText = "display:flex;flex-direction:column;gap:4px;padding:6px;border:1px solid var(--border);border-radius:10px;background:var(--surface);";

      var head = document.createElement("div");
      head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:4px;";
      var title = document.createElement("span");
      title.style.cssText = "font-size:12px;font-weight:700;";
      title.textContent = slotLabel;
      var clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-sm btn-ghost-subtle";
      clearBtn.style.cssText = "padding:1px 6px;min-height:22px;font-size:11px;display:none;";
      clearBtn.textContent = "清空";
      head.appendChild(title);
      head.appendChild(clearBtn);

      var thumbBox = document.createElement("button");
      thumbBox.type = "button";
      thumbBox.style.cssText = "position:relative;width:100%;height:84px;border:1px dashed var(--border-strong);border-radius:8px;background:var(--surface-subtle, rgba(148,163,184,0.08));color:var(--text-muted);font-size:12px;display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer;padding:0;";
      thumbBox.textContent = "+ 点击选择";

      var hiddenInput = document.createElement("input");
      hiddenInput.type = "file";
      hiddenInput.accept = "image/*";
      hiddenInput.style.display = "none";

      slotControls[slotIdx] = { slotLabel: slotLabel, thumbBox: thumbBox, clearBtn: clearBtn };

      thumbBox.addEventListener("click", function () {
        hiddenInput.value = "";
        hiddenInput.click();
      });

      clearBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        resetSlotUI(slotIdx);
        refreshPhotoStatus();
      });

      hiddenInput.addEventListener("change", function () {
        var file = hiddenInput.files && hiddenInput.files[0];
        if (!file) return;
        applyFileToSlot(slotIdx, file).then(refreshPhotoStatus);
      });

      card.appendChild(head);
      card.appendChild(thumbBox);
      card.appendChild(hiddenInput);
      photoGrid.appendChild(card);
    });

    batchBtn.addEventListener("click", function () {
      batchInput.value = "";
      batchInput.click();
    });

    clearAllBtn.addEventListener("click", function () {
      [0, 1, 2, 3].forEach(resetSlotUI);
      refreshPhotoStatus();
    });

    batchInput.addEventListener("change", function () {
      var rawFiles = Array.prototype.slice.call(batchInput.files || []);
      if (!rawFiles.length) return;
      if (rawFiles.length > 4) {
        App.UI.showToast("最多支持 4 张照片，已自动选取前 4 张", "warning");
      }
      var files = rawFiles.slice(0, 4);
      var emptySlots = [0, 1, 2, 3].filter(function (idx) { return !selectedPhotos[idx]; });
      var targetSlots = emptySlots.length > 0 ? emptySlots.concat([0, 1, 2, 3].filter(function (idx) { return emptySlots.indexOf(idx) === -1; })) : [0, 1, 2, 3];
      var tasks = files.map(function (file, i) {
        return applyFileToSlot(targetSlots[i], file);
      });
      Promise.all(tasks).then(refreshPhotoStatus);
    });

    sec3.inner.appendChild(photoGrid);
    sec3.inner.appendChild(photoStatus);
    body.appendChild(sec3.det);

    var footer = document.createElement("div");
    footer.style.cssText = "display:flex;gap:8px;width:100%;";
    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    var exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn btn-primary";
    exportBtn.style.flex = "1";
    exportBtn.textContent = "生成并下载 7 份文书 (.zip)";
    footer.appendChild(cancelBtn);
    footer.appendChild(exportBtn);

    var isDirty = false;
    var allowForceClose = false;
    var modalEscapeHandler = null;

    var close = App.UI.openModal({
      title: "导出路产赔（补）偿案件文书",
      bodyEl: body,
      footerEl: footer,
      closeOnBackdrop: false,
      onClose: function () {
        if (modalEscapeHandler) {
          document.removeEventListener("keydown", modalEscapeHandler, true);
        }
        for (var i = 0; i < 4; i += 1) clearSlotUrl(i);
      }
    });

    function requestClose() {
      if (!isDirty || allowForceClose) {
        close();
        return;
      }
      if (App.UI && typeof App.UI.confirmDialog === "function") {
        App.UI.confirmDialog(
          "确认关闭导出弹窗？",
          "当前有尚未导出的修改或已选照片，关闭后内容将丢失。",
          { confirmText: "确认关闭", cancelText: "继续编辑" }
        ).then(function (ok) {
          if (ok) {
            allowForceClose = true;
            close();
          }
        });
        return;
      }
      if (typeof global.confirm === "function" && global.confirm("当前有尚未导出的修改或已选照片，确定关闭吗？")) {
        allowForceClose = true;
        close();
      }
    }

    body.addEventListener("input", function () { isDirty = true; });
    body.addEventListener("change", function () { isDirty = true; });
    clearAllBtn.addEventListener("click", function () { isDirty = true; });

    cancelBtn.addEventListener("click", requestClose);

    var modalPanel = body.closest ? body.closest(".modal-panel") : null;
    var headerCloseBtn = modalPanel ? modalPanel.querySelector(".modal-close-btn") : null;
    if (headerCloseBtn) {
      headerCloseBtn.addEventListener("click", function (ev) {
        if (!isDirty || allowForceClose) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        requestClose();
      }, true);
    }

    modalEscapeHandler = function (ev) {
      if (ev.key === "Escape" && body.isConnected && isDirty && !allowForceClose) {
        ev.preventDefault();
        ev.stopPropagation();
        requestClose();
      }
    };
    document.addEventListener("keydown", modalEscapeHandler, true);

    exportBtn.addEventListener("click", function () {
      var docInput = builder.adaptCompensationRecordToDocInput(rec, {
        caseYear: caseYearIn.value.trim(),
        caseSeq: caseSeqIn.value.trim(),
        weather: weatherIn.value.trim() || "晴",
        accidentTime: accidentTimeIn.value.trim(),
        inspectStart: inspectStartIn.value.trim(),
        photoTime: photoTimeIn.value.trim(),
        inquiryTime: inquiryTimeIn.value.trim(),
        inspectEnd: inspectEndIn.value.trim(),
        driverName: driverNameIn.value.trim(),
        driverPhone: driverPhoneIn.value.trim(),
        driverGender: driverGenderIn.value.trim() || "男",
        driverAge: driverAgeIn.value.trim(),
        driverAddress: driverAddressIn.value.trim(),
        driverZip: driverZipIn.value.trim(),
        officer1: { name: officer1NameIn.value.trim(), title: officer1TitleIn.value.trim() },
        officer2: { name: officer2NameIn.value.trim(), title: officer2TitleIn.value.trim() },
        companyName: companyNameIn.value.trim() || "无",
        legalRep: legalRepIn.value.trim() || "无",
        squadFullName: squadFullNameIn.value.trim(),
        driverUnitTitle: driverUnitTitleIn.value.trim(),
        casualtyText: casualtyIn.value.trim() || "无人员伤亡",
        vehicleDamageText: vehicleDamageIn.value.trim() || "车辆一般损坏",
        photoRemark: photoRemarkIn.value.trim() || "无",
        customInspectResultText: inspectResultTa.value.trim()
      });

      var built = builder.buildCaseDocData(docInput, {
        squadFullName: squadFullNameIn.value.trim() || readActiveSquadFullName()
      });

      if (!built.validation.valid) {
        App.UI.showToast("时间链有误：" + built.validation.errors[0], "warning");
        return;
      }

      exportBtn.disabled = true;
      exportBtn.textContent = "正在打包…";
      loadAllTemplates(exporter)
        .then(function (templates) {
          var res = exporter.exportCaseDocBundle({
            placeholders: built.placeholders,
            templates: templates,
            photos: selectedPhotos
          });
          saveSquadFullName(squadFullNameIn.value.trim());
          exporter.downloadZipBlob(res.blob, res.fileName);
          App.UI.showToast("已生成并开始下载：" + res.fileName, "success");
          allowForceClose = true;
          close();
        })
        .catch(function (err) {
          App.UI.showToast(err && err.message ? err.message : "导出失败", "error");
        })
        .finally(function () {
          exportBtn.disabled = false;
          exportBtn.textContent = "生成并下载 7 份文书 (.zip)";
        });
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["case-doc-export-modal"] = {
    openCaseDocExportModal: openCaseDocExportModal
  };
})(window);
