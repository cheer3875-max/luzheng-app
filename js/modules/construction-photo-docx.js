(function (global) {
  "use strict";
  const App = global.LuzhengApp = global.LuzhengApp || {};
  const TYPES = {
    daily: { title: "日养检查表", filename: "日养施工检查表", slots: ["1.警告区", "2.上游过渡区", "3.缓冲区", "4.工作区", "5.下游过渡区", "6.终止区"] },
    special: { title: "专项检查表", filename: "专项施工检查表", slots: ["图1", "图2", "图3", "图4", "图5", "图6"] }
  };
  const emptySlots = () => Array(6).fill(null);

  function compressInOrder(files, compress) {
    return Promise.all(Array.from(files, file => compress(file)));
  }

  function fillEmptySlots(slots, photos) {
    let next = 0;
    return slots.map(slot => slot || photos[next++] || null);
  }

  async function compressPhoto(file) {
    if (file.size > 30 * 1024 * 1024) throw new Error("单张照片超过 30 MB，请先缩小后再选图");
    const url = global.URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve, reject) => {
        const photo = new global.Image();
        photo.onload = () => resolve(photo);
        photo.onerror = () => reject(new Error("无法读取这张照片，请尝试选择 JPEG 或 PNG"));
        photo.src = url;
      });
      const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("当前浏览器无法转码照片");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0, width, height);
      try {
        const blob = await new Promise((resolve, reject) => canvas.toBlob(result => {
          if (result && result.type === "image/jpeg") resolve(result);
          else reject(new Error("无法将照片转为 JPEG"));
        }, "image/jpeg", 0.8));
        return { blob, width, height };
      } finally {
        canvas.width = canvas.height = 0;
      }
    } finally {
      global.URL.revokeObjectURL(url);
    }
  }

  function element(tag, className, label) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (label) node.textContent = label;
    return node;
  }

  function button(label, onClick, className = "btn btn-outline") {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  function previewPhoto(photo, title) {
    const url = global.URL.createObjectURL(photo.blob);
    const body = element("div", "cpd-preview");
    const image = element("img");
    image.src = url;
    image.alt = title;
    body.appendChild(image);
    App.UI.openModal({ title, bodyEl: body, fullscreen: true, onClose: () => global.URL.revokeObjectURL(url) });
  }

  function openModal() {
    const store = App.FileStore;
    const engine = App.DocxPhotoInjector;
    const delivery = App.Modules["vms-inspection"];
    if (!store || !store.isSupported() || !engine || !delivery || typeof global.PizZip !== "function") {
      App.UI.showToast("当前浏览器无法使用离线施工表导出，请检查离线资源及本机存储", "warning");
      return;
    }

    const scope = App.ProjectConfig && App.ProjectConfig.getScopeFilter ? App.ProjectConfig.getScopeFilter() : {};
    const key = (type, kind) => JSON.stringify([scope.orgId || "", scope.projectId || "", scope.squadId || "", type, kind]);
    const states = { daily: { slots: emptySlots(), template: null }, special: { slots: emptySlots(), template: null } };
    let type = "daily", busy = true, closed = false, loaded = false;
    let swapping = false, selection = -1, requestedSlot = -1, prepared = null, waitingForShare = false;
    let urls = [];

    const body = element("div", "section-stack cpd");
    const tabs = element("div", "cpd-grid");
    const tabButtons = Object.keys(TYPES).map(id => button(TYPES[id].title, () => {
      type = id;
      swapping = false;
      selection = -1;
      prepared = null;
      render();
    }));
    tabs.append(...tabButtons);
    const templateStatus = element("p", "cpd-status");
    const progress = element("p", "cpd-status");
    progress.setAttribute("role", "status");
    progress.setAttribute("aria-live", "polite");

    const templatePicker = element("input");
    templatePicker.type = "file";
    templatePicker.accept = ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    templatePicker.hidden = true;
    const photoPicker = element("input");
    photoPicker.type = "file";
    photoPicker.accept = "image/*";
    photoPicker.hidden = true;
    const importBtn = button("导入 / 替换 .docx 母版", () => templatePicker.click());
    const batchBtn = button("批量补空位", () => pickPhotos(-1));
    const swapBtn = button("互换模式", () => {
      swapping = !swapping;
      selection = -1;
      render();
    });
    const clearBtn = button("清空全部照片", () => updateSlots(() => emptySlots(), "已清空当前表型照片"));
    const actions = element("div", "cpd-actions");
    actions.append(batchBtn, swapBtn, clearBtn);
    const grid = element("div", "cpd-grid");
    const exportBtn = button("导出 / 分享 .docx", exportReport, "btn btn-primary");
    const reload = button("重试读取本机文件", load);
    body.append(tabs, templateStatus, importBtn, templatePicker, actions, photoPicker, grid, progress, reload, exportBtn);

    App.UI.openModal({
      title: "施工检查表 6 图导出",
      bodyEl: body,
      onClose: () => { closed = true; releaseUrls(); }
    });

    function releaseUrls() {
      urls.forEach(url => global.URL.revokeObjectURL(url));
      urls = [];
    }

    function pickPhotos(slot) {
      requestedSlot = slot;
      photoPicker.multiple = slot < 0;
      photoPicker.click();
    }

    function render() {
      if (closed) return;
      const { slots, template } = states[type];
      tabButtons.forEach((tab, index) => {
        const active = Object.keys(TYPES)[index] === type;
        tab.setAttribute("aria-pressed", String(active));
        tab.classList.toggle("btn-primary", active);
        tab.classList.toggle("btn-outline", !active);
        tab.disabled = busy;
      });
      templateStatus.textContent = template ? "已导入 " + template.name + " · 识别 6 / 6 槽位"
        : "未导入母版。请在 Word / WPS 空白表格的照片位置依次填入 {photo_1} 至 {photo_6}。";
      swapBtn.setAttribute("aria-pressed", String(swapping));
      swapBtn.textContent = swapping ? "退出互换" : "互换模式";
      importBtn.disabled = busy || !loaded;
      batchBtn.disabled = busy || !loaded || swapping || slots.every(Boolean);
      swapBtn.disabled = busy || !loaded || !slots.some(Boolean);
      clearBtn.disabled = busy || !loaded || !slots.some(Boolean);
      exportBtn.disabled = busy || !loaded || !template;
      exportBtn.textContent = prepared && waitingForShare ? "分享已生成的 .docx" : "导出 / 分享 .docx";
      reload.hidden = loaded || busy;
      releaseUrls();
      grid.replaceChildren(...TYPES[type].slots.map((label, index) => {
        const slot = slots[index];
        const card = element("div", "cpd-slot");
        card.classList.toggle("cpd-selected", swapping && selection === index);
        card.appendChild(element("strong", "", label));
        if (slot) {
          const url = global.URL.createObjectURL(slot.blob);
          urls.push(url);
          const thumb = button("", () => swapping ? selectSwap(index) : previewPhoto(slot, label), "cpd-thumb");
          thumb.disabled = busy;
          const image = element("img");
          image.src = url;
          image.alt = label + (swapping ? "照片，点击选择互换" : "照片，点击放大");
          thumb.appendChild(image);
          card.appendChild(thumb);
        }
        const pick = button(swapping ? (selection === index ? "已选此格" : "选择互换") : slot ? "替换照片" : "选照片",
          () => swapping ? selectSwap(index) : pickPhotos(index), "btn btn-sm btn-outline");
        pick.disabled = busy || !loaded;
        card.appendChild(pick);
        if (slot && !swapping) {
          const remove = button("删除照片", () => updateSlots(slots => slots.map((item, i) => i === index ? null : item), "已删除照片"),
            "btn btn-sm btn-outline");
          remove.disabled = busy;
          card.appendChild(remove);
        }
        return card;
      }));
    }

    async function load() {
      busy = true;
      progress.textContent = "正在读取本机母版和照片";
      render();
      try {
        const loadedTypes = await Promise.all(Object.keys(TYPES).map(async id => {
          const [template, draft] = await Promise.all([
            store.getConstructionPhotoRecord(key(id, "template")), store.getConstructionPhotoRecord(key(id, "draft"))
          ]);
          states[id] = { template, slots: draft ? draft.slots : emptySlots() };
          return { id, timestamp: Math.max(template && template.updatedAt || 0, draft && draft.updatedAt || 0) };
        }));
        type = loadedTypes.sort((a, b) => b.timestamp - a.timestamp)[0].id;
        loaded = true;
        progress.textContent = "照片按槽位顺序嵌入。表内其他项目可在打印后手写。";
      } catch (error) {
        progress.textContent = error.message || "读取本机文件失败";
      } finally {
        busy = false;
        render();
      }
    }

    async function run(task) {
      if (busy || closed) return;
      busy = true;
      render();
      try {
        await task();
      } catch (error) {
        progress.textContent = error.message || "操作失败，请重试";
      } finally {
        busy = false;
        render();
      }
    }

    async function saveSlots(update) {
      const result = await store.updateConstructionPhotoRecord(key(type, "draft"), previous => ({
        slots: update(previous ? previous.slots : emptySlots()), updatedAt: Date.now()
      }));
      states[type].slots = result.slots;
      prepared = null;
    }

    function updateSlots(update, message) {
      return run(async () => {
        await saveSlots(update);
        progress.textContent = message;
      });
    }

    function selectSwap(index) {
      if (selection < 0) {
        selection = index;
        progress.textContent = "请选择第二个槽位";
        render();
        return;
      }
      const first = selection;
      selection = -1;
      if (first === index) {
        render();
        return;
      }
      updateSlots(slots => {
        const next = slots.slice();
        [next[first], next[index]] = [next[index], next[first]];
        return next;
      }, "已互换两格");
    }

    templatePicker.addEventListener("change", () => {
      const file = templatePicker.files[0];
      templatePicker.value = "";
      if (!file) return;
      run(async () => {
        if (!/\.docx$/i.test(file.name)) throw new Error("请在 Word / WPS 中另存为标准 .docx");
        if (file.size > 20 * 1024 * 1024) throw new Error("母版超过 20 MB，请先缩小母版");
        const info = engine.inspectTemplate(await file.arrayBuffer());
        const describe = slots => slots.map(slot => "{photo_" + slot + "}").join("、");
        if (info.missing.length || info.duplicates.length) {
          throw new Error([
            "已识别 " + (describe(info.present) || "0 个槽位"),
            info.missing.length ? "缺少 " + describe(info.missing) : "",
            info.duplicates.length ? "重复 " + describe(info.duplicates) : ""
          ].filter(Boolean).join("；") + "。请修正母版后重新导入。");
        }
        const template = { blob: file, name: file.name, updatedAt: Date.now() };
        await store.updateConstructionPhotoRecord(key(type, "template"), () => template);
        states[type].template = template;
        prepared = null;
        progress.textContent = "母版已保存本机，已识别 " + describe(info.present);
      });
    });

    photoPicker.addEventListener("change", () => {
      const capacity = requestedSlot < 0 ? states[type].slots.filter(slot => !slot).length : 1;
      const files = Array.from(photoPicker.files);
      photoPicker.value = "";
      if (!files.length || !capacity) return;
      const slot = requestedSlot;
      run(async () => {
        progress.textContent = "正在按选择顺序处理照片";
        const photos = await compressInOrder(files.slice(0, capacity), compressPhoto);
        let added = 0;
        await saveSlots(slots => {
          if (slot < 0) {
            const next = fillEmptySlots(slots, photos);
            added = next.filter((item, i) => item && !slots[i]).length;
            return next;
          }
          added = 1;
          return slots.map((old, i) => i === slot ? photos[0] : old);
        });
        progress.textContent = "已保存 " + added + " 张照片" + (added < files.length ? "，其余未填入" : "");
      });
    });

    function exportReport() {
      return run(async () => {
        const { template, slots } = states[type];
        if (!template) return;
        if (!prepared) {
          progress.textContent = "正在生成检查表";
          const original = await template.blob.arrayBuffer();
          const photos = await Promise.all(slots.map(async photo => photo
            ? { bytes: new Uint8Array(await photo.blob.arrayBuffer()), width: photo.width, height: photo.height } : null));
          const timestamp = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "_");
          prepared = { bytes: engine.injectPhotos(original, photos), fileName: TYPES[type].filename + "_" + timestamp + ".docx" };
          waitingForShare = Boolean(delivery.needsFreshShareClick && delivery.needsFreshShareClick(prepared));
          if (waitingForShare) {
            progress.textContent = "文档已生成，点「分享已生成的 .docx」打开系统分享";
            return;
          }
        }
        if (closed) return;
        const result = await delivery.deliverDocx(prepared);
        waitingForShare = false;
        progress.textContent = result === "shared" ? "已调用系统分享" : result === "cancelled" ? "已取消分享" : "已下载检查表";
      });
    }

    load();
  }

  App.Modules = App.Modules || {};
  App.Modules["construction-photo-docx"] = { openModal, compressInOrder, fillEmptySlots };
})(window);
