/**
 * 统一数字与时间输入模块（App.NumericInputs）
 * - 全部采用 type="text"，禁用 type="number" 与鼠标滚轮改值
 * - 遵循 IME 组合态保护、800ms 静默落盘、focusout/visibilitychange/pagehide 兜底刷盘
 * - 严禁输入期回写焦点 value、重绘父容器或弹出「已暂存」Toast
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});

  function formatIsoWithOffset(ms) {
    var num = isFinite(Number(ms)) && Number(ms) > 0 ? Number(ms) : Date.now();
    var bj = new Date(num + 8 * 3600 * 1000);
    return bj.getUTCFullYear() + "-" +
      String(bj.getUTCMonth() + 1).padStart(2, "0") + "-" +
      String(bj.getUTCDate()).padStart(2, "0") + "T" +
      String(bj.getUTCHours()).padStart(2, "0") + ":" +
      String(bj.getUTCMinutes()).padStart(2, "0") + ":" +
      String(bj.getUTCSeconds()).padStart(2, "0") + "+08:00";
  }

  function parseCompactTime(raw) {
    var s = String(raw || "").trim().replace(/[：时点]/g, ":").replace(/分$/, "");
    if (!s) return null;
    var h, m;
    if (/^\d{3,4}$/.test(s)) {
      var padded = s.length === 3 ? ("0" + s) : s;
      h = Number(padded.slice(0, 2));
      m = Number(padded.slice(2, 4));
    } else {
      var match = s.match(/^(\d{1,2}):(\d{2})$/);
      if (!match) return null;
      h = Number(match[1]);
      m = Number(match[2]);
    }
    if (!isFinite(h) || !isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  }

  function shiftTimeMinutes(baseDateStr, hhmm, deltaMinutes) {
    var parsed = parseCompactTime(hhmm);
    if (!parsed) return null;
    var dStr = /^\d{4}-\d{2}-\d{2}$/.test(String(baseDateStr || ""))
      ? String(baseDateStr)
      : formatIsoWithOffset(Date.now()).slice(0, 10);
    var parts = dStr.split("-").map(Number);
    var hm = parsed.split(":").map(Number);
    var baseUtcMs = Date.UTC(parts[0], parts[1] - 1, parts[2], 0, 0, 0);
    var targetUtcMs = Date.UTC(parts[0], parts[1] - 1, parts[2], hm[0], hm[1] + (Number(deltaMinutes) || 0), 0);
    var tDate = new Date(targetUtcMs);
    var y = tDate.getUTCFullYear();
    var mo = String(tDate.getUTCMonth() + 1).padStart(2, "0");
    var da = String(tDate.getUTCDate()).padStart(2, "0");
    var nextDateStr = y + "-" + mo + "-" + da;
    var nextH = String(tDate.getUTCHours()).padStart(2, "0");
    var nextM = String(tDate.getUTCMinutes()).padStart(2, "0");
    var nextHHMM = nextH + ":" + nextM;
    var dayUtcStart = Date.UTC(y, tDate.getUTCMonth(), tDate.getUTCDate(), 0, 0, 0);
    var dayOffset = Math.round((dayUtcStart - baseUtcMs) / 86400000);
    var dayBadge = dayOffset > 0 ? "次日" : (dayOffset < 0 ? "昨日" : "");
    return {
      dateStr: nextDateStr,
      hhmm: nextHHMM,
      cnText: nextH + "时" + nextM + "分",
      iso: nextDateStr + "T" + nextHHMM + ":00+08:00",
      dayOffset: dayOffset,
      dayBadge: dayBadge
    };
  }

  function disableWheelAndEnsureText(el, inputMode) {
    if (!el) return;
    try { el.type = "text"; } catch (_) {}
    if (el.setAttribute) {
      el.setAttribute("inputmode", inputMode || "numeric");
      el.setAttribute("autocomplete", "off");
      el.setAttribute("autocorrect", "off");
      el.setAttribute("spellcheck", "false");
    }
    if (el.addEventListener) {
      el.addEventListener("wheel", function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
      }, { passive: false });
    }
  }

  function attachStableLifecycle(el, handlers, signal) {
    var composing = false;
    var timer = null;
    function flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!composing && handlers && typeof handlers.onCommit === "function") {
        handlers.onCommit();
      }
    }
    function scheduleInput() {
      if (handlers && typeof handlers.onInput === "function") handlers.onInput();
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, 800);
    }
    el.addEventListener("compositionstart", function () {
      composing = true;
      if (timer) { clearTimeout(timer); timer = null; }
    });
    el.addEventListener("compositionend", function () {
      composing = false;
      scheduleInput();
    });
    el.addEventListener("input", function (event) {
      if (composing || event.isComposing) return;
      scheduleInput();
    });
    el.addEventListener("focusout", function () {
      if (composing) return;
      if (handlers && typeof handlers.onBlur === "function") handlers.onBlur();
      flush();
    });
    var lifecycleOptions = signal ? { signal: signal } : undefined;
    if (global.document && global.document.addEventListener) {
      global.document.addEventListener("visibilitychange", function () {
        if (global.document.visibilityState === "hidden") flush();
      }, lifecycleOptions);
    }
    if (global.addEventListener) {
      global.addEventListener("pagehide", flush, lifecycleOptions);
    }
    if (signal) signal.addEventListener("abort", function () { clearTimeout(timer); }, { once: true });
    return { flush: flush, isComposing: function () { return composing; } };
  }

  /** 保留整数输入的原始文本，由调用方校验范围并决定是否保存。 */
  function bindIntegerField(el, options) {
    disableWheelAndEnsureText(el, "numeric");
    return attachStableLifecycle(el, options, options.signal);
  }

  /**
   * 1. 统一时间控件绑定（支持 4 位数字直输 905 -> 09:05、跨零点微调、timeDirty 防覆盖）
   */
  function bindTimeField(el, options) {
    var o = options || {};
    var state = { dirty: false, iso: "", dayBadge: "" };
    disableWheelAndEnsureText(el, "numeric");
    var baseDate = function () {
      return (typeof o.getBaseDate === "function" ? o.getBaseDate() : o.baseDate) || formatIsoWithOffset(Date.now()).slice(0, 10);
    };
    function applyHHMM(hhmm, deltaMin, keepNowMs) {
      var res = shiftTimeMinutes(baseDate(), hhmm, deltaMin || 0);
      if (!res) return null;
      state.dirty = !keepNowMs;
      state.iso = keepNowMs ? formatIsoWithOffset(Date.now()) : res.iso;
      state.dayBadge = res.dayBadge;
      if (el && el.value !== res.hhmm) el.value = res.hhmm;
      if (o.badgeEl) o.badgeEl.textContent = res.dayBadge;
      if (o.hintEl) o.hintEl.textContent = "";
      if (typeof o.onChange === "function") o.onChange(state.iso, res);
      return res;
    }
    attachStableLifecycle(el, {
      onInput: function () {
        state.dirty = true;
      },
      onBlur: function () {
        var raw = String(el.value || "").trim();
        if (!raw) { state.iso = ""; state.dayBadge = ""; if (o.hintEl) o.hintEl.textContent = ""; return; }
        var norm = parseCompactTime(raw);
        if (!norm) {
          if (o.hintEl) o.hintEl.textContent = "时间格式无效（例：905 或 09:05）";
          return;
        }
        applyHHMM(norm, 0, false);
      },
      onCommit: function () {
        if (typeof o.onCommit === "function") o.onCommit(state.iso);
      }
    }, o.signal);
    return {
      isDirty: function () { return state.dirty; },
      getIso: function () { return state.iso; },
      getDayBadge: function () { return state.dayBadge; },
      setExternalIso: function (isoStr) {
        if (state.dirty) return false; // 保护用户手改时间不被外部刷新覆盖
        state.iso = String(isoStr || "");
        return true;
      },
      setNow: function () {
        var nowIso = formatIsoWithOffset(Date.now());
        var hhmm = nowIso.slice(11, 16);
        return applyHHMM(hhmm, 0, true);
      },
      nudgeMinutes: function (delta) {
        var cur = parseCompactTime(el.value) || formatIsoWithOffset(Date.now()).slice(11, 16);
        return applyHHMM(cur, delta, false);
      }
    };
  }

  /**
   * 2. 统一桩号控件绑定（复用 App.RoadFeatures.bindStakeAutoFormat）
   */
  function bindStakeField(el, options) {
    var o = options || {};
    disableWheelAndEnsureText(el, o.inputMode || "numeric");
    if (o.autoFormat !== false && App.RoadFeatures && typeof App.RoadFeatures.bindStakeAutoFormat === "function") {
      App.RoadFeatures.bindStakeAutoFormat(el, { mode: o.mode || "single" });
    }
    if (o.hintEl && App.PatrolRouteUI && typeof App.PatrolRouteUI.bindInlineStakeLegGuard === "function") {
      App.PatrolRouteUI.bindInlineStakeLegGuard(el, o.hintEl, o.getDirection);
    }
    return el;
  }

  /**
   * 3. 统一里程表控件绑定（禁滚轮与小数点；负差值或 >400km 返回预警）
   */
  function evaluateOdometerDelta(startKm, endKm, maxDelta) {
    var s = Number(String(startKm || "").trim());
    var e = Number(String(endKm || "").trim());
    var limit = isFinite(Number(maxDelta)) && Number(maxDelta) > 0 ? Number(maxDelta) : 400;
    if (!isFinite(s) || !isFinite(e) || String(endKm || "").trim() === "") {
      return { ok: true, delta: null };
    }
    var delta = Math.round((e - s) * 10) / 10;
    if (delta < 0) return { ok: false, code: "negative", delta: delta, message: "交班公里数小于接班公里数（" + delta + " km），确认继续吗？" };
    if (delta > limit) return { ok: false, code: "excess", delta: delta, message: "本班里程达 " + delta + " km（超过常规 " + limit + " km），请核对是否输错" };
    return { ok: true, delta: delta };
  }

  function sanitizeIntegerInput(value) {
    return String(value || "").replace(/[０-９]/g, function (digit) {
      return String(digit.charCodeAt(0) - 0xFF10);
    }).replace(/[^\d]/g, "");
  }

  function bindOdometerField(el, options) {
    var o = options || {};
    disableWheelAndEnsureText(el, "numeric");
    var dirty = false;
    function getValue() {
      return sanitizeIntegerInput(el.value);
    }
    var lifecycle = attachStableLifecycle(el, {
      onInput: function () {
        dirty = true;
        var cleaned = getValue();
        if (typeof o.onChange === "function") o.onChange(cleaned);
        if (o.deltaEl && typeof o.getStartKm === "function") {
          var res = evaluateOdometerDelta(o.getStartKm(), cleaned, o.maxDelta);
          o.deltaEl.textContent = res.delta === null ? "" : (res.delta >= 0 ? ("本班 +" + res.delta + " km") : ("异常 " + res.delta + " km"));
        }
      },
      onBlur: function () {
        // 失焦后才整理显示，输入和静默暂存期间保留用户的光标与原文。
        var cleaned = getValue();
        if (cleaned !== el.value) el.value = cleaned;
      },
      onCommit: function () {
        if (!dirty) return;
        dirty = false;
        if (typeof o.onCommit === "function") o.onCommit(getValue());
      }
    });
    return {
      flush: lifecycle.flush,
      isComposing: lifecycle.isComposing,
      getValue: getValue,
      validate: function () {
        var startKm = typeof o.getStartKm === "function" ? o.getStartKm() : o.startKm;
        return evaluateOdometerDelta(startKm, getValue(), o.maxDelta);
      }
    };
  }

  /**
   * 4. 统一高精度小数控件（赔补偿：无 step 限制、保留 "1." / "1.0" / "0.478125" 中间态）
   */
  function sanitizeDecimalInput(raw) {
    var s = String(raw || "").replace(/[^\d.]/g, "");
    var firstDot = s.indexOf(".");
    if (firstDot !== -1) {
      s = s.slice(0, firstDot + 1) + s.slice(firstDot + 1).replace(/\./g, "");
    }
    return s;
  }

  function bindDecimalField(el, options) {
    var o = options || {};
    disableWheelAndEnsureText(el, "decimal");
    if (el.removeAttribute) el.removeAttribute("step");
    attachStableLifecycle(el, {
      onInput: function () {
        var clean = sanitizeDecimalInput(el.value);
        // 仅当包含非法字符时才修正，保留 "1." / "1.0" 中间态不跳光标
        if (clean !== el.value) el.value = clean;
        if (typeof o.onChange === "function") o.onChange(el.value);
      },
      onCommit: function () {
        if (typeof o.onCommit === "function") o.onCommit(el.value);
      }
    });
    return {
      getRaw: function () { return String(el.value || "").trim(); }
    };
  }

  /**
   * 5. 统一当班计数步进器（>= 0、300ms 节流保护、支持直点输入）
   */
  function bindCounterField(inputEl, minusBtn, plusBtn, options) {
    var o = options || {};
    var lastClickTs = 0;
    var throttleMs = isFinite(Number(o.throttleMs)) ? Number(o.throttleMs) : 300;
    disableWheelAndEnsureText(inputEl, "numeric");
    function getVal() {
      var n = Number(sanitizeIntegerInput(inputEl.value));
      return isFinite(n) && n >= 0 ? n : 0;
    }
    function setVal(n) {
      var clamped = Math.max(0, Math.floor(Number(n) || 0));
      inputEl.value = String(clamped);
      if (minusBtn) minusBtn.disabled = clamped <= 0;
      if (typeof o.onChange === "function") o.onChange(clamped);
    }
    function canStep() {
      var now = Date.now();
      if (now - lastClickTs < throttleMs) return false;
      lastClickTs = now;
      return true;
    }
    if (minusBtn) {
      minusBtn.addEventListener("click", function () {
        if (!canStep()) return;
        setVal(getVal() - 1);
      });
    }
    if (plusBtn) {
      plusBtn.addEventListener("click", function () {
        if (!canStep()) return;
        setVal(getVal() + 1);
      });
    }
    attachStableLifecycle(inputEl, {
      onInput: function () {
        if (minusBtn) minusBtn.disabled = getVal() <= 0;
      },
      onBlur: function () { setVal(getVal()); },
      onCommit: function () { if (typeof o.onCommit === "function") o.onCommit(getVal()); }
    });
    if (minusBtn) minusBtn.disabled = getVal() <= 0;
    return { getValue: getVal, setValue: setVal };
  }

  App.NumericInputs = {
    parseCompactTime: parseCompactTime,
    shiftTimeMinutes: shiftTimeMinutes,
    evaluateOdometerDelta: evaluateOdometerDelta,
    sanitizeDecimalInput: sanitizeDecimalInput,
    bindIntegerField: bindIntegerField,
    bindTimeField: bindTimeField,
    bindStakeField: bindStakeField,
    bindOdometerField: bindOdometerField,
    bindDecimalField: bindDecimalField,
    bindCounterField: bindCounterField
  };
})(window);
