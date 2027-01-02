/**
 * 路政赔（补）偿案件文书纯函数构建器 (case-doc-builder.js)
 * 职责：将单次录入的事故表单 JSON + 中队配置，转换为 7 份模板可直接渲染的扁平占位符字典。
 * 工程红线：零 DOM 依赖、零 本地存储 读写、零正则后行断言、零真实人名/站名硬编码。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LuzhengApp = root.LuzhengApp || {};
    root.LuzhengApp.CaseDocBuilder = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 全国常见车牌前两位属地字典（用于自动填充《调查报告》车辆所在地）
  var PLATE_REGION_MAP = {
    // 广东
    '粤A': '广东广州', '粤B': '广东深圳', '粤C': '广东珠海', '粤D': '广东汕头',
    '粤E': '广东佛山', '粤F': '广东韶关', '粤G': '广东湛江', '粤H': '广东肇庆',
    '粤J': '广东江门', '粤K': '广东茂名', '粤L': '广东惠州', '粤M': '广东梅州',
    '粤N': '广东汕尾', '粤P': '广东河源', '粤Q': '广东阳江', '粤R': '广东清远',
    '粤S': '广东东莞', '粤T': '广东中山', '粤U': '广东潮州', '粤V': '广东揭阳',
    '粤W': '广东云浮', '粤X': '广东佛山', '粤Y': '广东佛山', '粤Z': '港澳入出内地',
    // 广西
    '桂A': '广西南宁', '桂B': '广西柳州', '桂C': '广西桂林', '桂D': '广西梧州',
    '桂E': '广西北海', '桂F': '广西崇左', '桂G': '广西来宾', '桂H': '广西桂林',
    '桂J': '广西贺州', '桂K': '广西玉林', '桂L': '广西百色', '桂M': '广西河池',
    '桂N': '广西钦州', '桂P': '广西防城港', '桂R': '广西贵港',
    // 湖南
    '湘A': '湖南长沙', '湘B': '湖南株洲', '湘C': '湖南湘潭', '湘D': '湖南衡阳',
    '湘E': '湖南邵阳', '湘F': '湖南岳阳', '湘G': '湖南张家界', '湘H': '湖南益阳',
    '湘J': '湖南常德', '湘K': '湖南娄底', '湘L': '湖南郴州', '湘M': '湖南永州',
    '湘N': '湖南怀化', '湘U': '湖南湘西',
    // 周边高频省份简表（未命中地级市时回退省份名）
    '赣A': '江西南昌', '赣B': '江西赣州', '赣C': '江西宜春', '赣D': '江西吉安',
    '闽A': '福建福州', '闽D': '福建厦门', '闽E': '福建漳州', '闽F': '福建龙岩',
    '鄂A': '湖北武汉', '川A': '四川成都', '渝A': '重庆', '贵A': '贵州贵阳',
    '云A': '云南昆明', '琼A': '海南海口', '京A': '北京', '沪A': '上海',
    '浙A': '浙江杭州', '苏A': '江苏南京', '豫A': '河南郑州', '鲁A': '山东济南'
  };

  var PROVINCE_FALLBACK_MAP = {
    '粤': '广东', '桂': '广西', '湘': '湖南', '赣': '江西', '闽': '福建',
    '鄂': '湖北', '川': '四川', '渝': '重庆', '贵': '贵州', '云': '云南',
    '琼': '海南', '京': '北京', '津': '天津', '沪': '上海', '冀': '河北',
    '晋': '山西', '蒙': '内蒙古', '辽': '辽宁', '吉': '吉林', '黑': '黑龙江',
    '苏': '江苏', '浙': '浙江', '皖': '安徽', '鲁': '山东', '豫': '河南',
    '藏': '西藏', '陕': '陕西', '甘': '甘肃', '青': '青海', '宁': '宁夏', '新': '新疆'
  };

  var LEGAL_STANDARDS = {
    '1998': '广东省《损坏公路路产赔偿标准》（粤交路[1998]38号）',
    '2020': '《广东省损坏公路路产赔偿指导标准》（粤公路函[2020]352号）'
  };

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  /**
   * 解析本地时间字符串或 Date 对象（支持 YYYY-MM-DD HH:mm / YYYY-MM-DDTHH:mm / 中文格式）
   */
  function parseLocalDate(val) {
    if (!val) return null;
    if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
    var str = String(val).trim();
    var m = str.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})[日\sT]+(\d{1,2})[:时](\d{1,2})/);
    if (m) {
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0);
    }
    var dOnly = str.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
    if (dOnly) {
      return new Date(Number(dOnly[1]), Number(dOnly[2]) - 1, Number(dOnly[3]), 0, 0, 0);
    }
    return null;
  }

  function formatDateTimeCN(val) {
    var d = parseLocalDate(val);
    if (!d) return val ? String(val).trim() : '';
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日' +
      pad2(d.getHours()) + '时' + pad2(d.getMinutes()) + '分';
  }

  function formatDateCN(val) {
    var d = parseLocalDate(val);
    if (!d) return val ? String(val).trim() : '';
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function parseDecimalParts(val) {
    var s = String(val == null ? '0' : val).trim();
    if (!s) return { neg: false, digits: '0', scale: 0 };
    var neg = false;
    if (s.charAt(0) === '-') {
      neg = true;
      s = s.slice(1).trim();
    } else if (s.charAt(0) === '+') {
      s = s.slice(1).trim();
    }
    // 兼容科学计数法
    if (/^\d+(?:\.\d+)?[eE][+-]?\d+$/.test(s)) {
      var expParts = s.split(/[eE]/);
      var base = expParts[0];
      var exp = parseInt(expParts[1], 10);
      var baseDot = base.indexOf('.');
      var baseDigits = baseDot === -1 ? base : base.slice(0, baseDot) + base.slice(baseDot + 1);
      var baseScale = baseDot === -1 ? 0 : base.length - baseDot - 1;
      var targetScale = baseScale - exp;
      if (targetScale < 0) {
        baseDigits += '0'.repeat(-targetScale);
        targetScale = 0;
      }
      baseDigits = baseDigits.replace(/^0+/, '') || '0';
      return { neg: neg && baseDigits !== '0', digits: baseDigits, scale: targetScale };
    }
    if (!/^\d+(?:\.\d+)?$/.test(s)) {
      return { neg: false, digits: '0', scale: 0 };
    }
    var dot = s.indexOf('.');
    if (dot === -1) {
      var intDigits = s.replace(/^0+/, '') || '0';
      return { neg: neg && intDigits !== '0', digits: intDigits, scale: 0 };
    }
    var intStr = s.slice(0, dot);
    var fracStr = s.slice(dot + 1).replace(/0+$/, '');
    var rawDigits = (intStr + fracStr).replace(/^0+/, '') || '0';
    return { neg: neg && rawDigits !== '0', digits: rawDigits, scale: fracStr.length };
  }

  function decimalStrFromBigInt(valBigInt, scale) {
    var neg = valBigInt < 0n;
    var absStr = (neg ? -valBigInt : valBigInt).toString();
    if (scale <= 0) return (neg ? '-' : '') + absStr;
    if (absStr.length <= scale) {
      absStr = '0'.repeat(scale - absStr.length + 1) + absStr;
    }
    var intPart = absStr.slice(0, absStr.length - scale);
    var fracPart = absStr.slice(absStr.length - scale).replace(/0+$/, '');
    return (neg ? '-' : '') + (fracPart ? (intPart + '.' + fracPart) : intPart);
  }

  /**
   * 精确十进制乘法（BigInt 整数移位，消除 IEEE 754 浮点误差，不进位）。
   */
  function exactMulStr(a, b) {
    var pa = parseDecimalParts(a);
    var pb = parseDecimalParts(b);
    if (pa.digits === '0' || pb.digits === '0') return '0';
    var prod = BigInt(pa.digits) * BigInt(pb.digits);
    if (pa.neg !== pb.neg) prod = -prod;
    return decimalStrFromBigInt(prod, pa.scale + pb.scale);
  }

  function exactMul(a, b) {
    return Number(exactMulStr(a, b));
  }

  /**
   * 精确十进制求和（BigInt 对齐最大小数位整数累加，不进位）。
   */
  function exactAddStr(nums) {
    var list = Array.isArray(nums) ? nums : [];
    if (list.length === 0) return '0';
    var parts = list.map(parseDecimalParts);
    var maxScale = parts.reduce(function (m, p) { return Math.max(m, p.scale); }, 0);
    var sum = 0n;
    parts.forEach(function (p) {
      var scaled = BigInt(p.digits + '0'.repeat(maxScale - p.scale));
      sum += p.neg ? -scaled : scaled;
    });
    return decimalStrFromBigInt(sum, maxScale);
  }

  function exactAdd(nums) {
    return Number(exactAddStr(nums));
  }

  /**
   * 保留未取整精确小数（如 0.478125、0.024），仅去除末尾无效 0，严禁截断或进位。
   */
  function cleanNumberText(num) {
    var s = String(num == null ? '0' : num).trim();
    if (!s) return '0';
    var p = parseDecimalParts(s);
    if (p.digits === '0') return '0';
    if (p.scale === 0) return (p.neg ? '-' : '') + p.digits;
    var absStr = p.digits;
    if (absStr.length <= p.scale) {
      absStr = '0'.repeat(p.scale - absStr.length + 1) + absStr;
    }
    var intPart = absStr.slice(0, absStr.length - p.scale);
    var fracPart = absStr.slice(absStr.length - p.scale).replace(/0+$/, '');
    return (p.neg ? '-' : '') + (fracPart ? (intPart + '.' + fracPart) : intPart);
  }

  function formatMoney(num) {
    return cleanNumberText(num);
  }

  function formatMoneyCompact(num) {
    var exactStr = cleanNumberText(num);
    if (exactStr.indexOf('.') === -1) {
      return exactStr + '元整';
    }
    return exactStr + '元';
  }

  /**
   * 拆分兼容主车牌与挂车牌（支持 "粤A12345（粤A1234挂）" / "粤A12345(粤A1234挂)" / "粤A12345/粤A1234挂"）
   */
  function splitPlateNumbers(rawPlate, rawTrailer) {
    var main = String(rawPlate || '').trim().toUpperCase();
    var trailer = String(rawTrailer || '').trim().toUpperCase();
    if (!trailer && main) {
      var parenMatch = main.match(/^([^（(]+)[（(]([^）)]+)[)）]$/);
      if (parenMatch) {
        main = parenMatch[1].trim();
        trailer = parenMatch[2].trim();
      } else if (main.indexOf('/') !== -1) {
        var slashParts = main.split('/');
        main = slashParts[0].trim();
        trailer = slashParts.slice(1).join('/').trim();
      }
    }
    return { plateNo: main, trailerPlateNo: trailer };
  }

  /**
   * 适配器：将 compensation.js 案件记录映射为 buildCaseDocData() 的标准 input 结构。
   */
  function adaptCompensationRecordToDocInput(record, overrides) {
    var r = record || {};
    var o = overrides || {};
    var plates = splitPlateNumbers(
      o.plateNo !== undefined ? o.plateNo : r.plateNo,
      o.trailerPlateNo !== undefined ? o.trailerPlateNo : r.trailerPlateNo
    );
    var isOffSite = (o.vehicleSceneStatus !== undefined ? o.vehicleSceneStatus : r.vehicleSceneStatus) === 'offSite';
    var scenePos = String(o.vehicleScenePos !== undefined ? o.vehicleScenePos : (r.vehicleScenePos || '')).trim();
    var stationName = String(
      o.movedToStationName !== undefined
        ? o.movedToStationName
        : (isOffSite ? (r.movedToStationName || r.stationName || scenePos) : '')
    ).trim();
    var stationFull = String(
      o.stationLocationFull !== undefined
        ? o.stationLocationFull
        : (isOffSite ? (r.stationLocationFull || stationName) : '')
    ).trim();
    var postPosition = String(
      o.postPosition !== undefined
        ? o.postPosition
        : (isOffSite ? (scenePos || ('事故发生后车辆已驶离至' + (stationName || '指定地点'))) : (scenePos || '事故发生后车辆停在紧急停车带'))
    ).trim();

    var rawItems = Array.isArray(o.damages)
      ? o.damages
      : (Array.isArray(r.items) ? r.items : []);
    var damages = rawItems.map(function (it) {
      var qtyVal = it.qty != null ? it.qty : (it.quantity != null ? it.quantity : 0);
      var priceVal = it.price != null ? it.price : (it.unitPrice != null ? it.unitPrice : 0);
      return {
        name: it.name || it.itemName || '',
        unit: it.unit || '',
        qty: qtyVal,
        price: priceVal,
        amount: it.amount != null ? it.amount : (it.subtotal != null ? it.subtotal : undefined),
        standard: it.standard || '1998',
        remark: it.remark || it.spec || ''
      };
    });

    return Object.assign({}, o, {
      plateNo: plates.plateNo,
      trailerPlateNo: plates.trailerPlateNo,
      vehicleType: o.vehicleType !== undefined ? o.vehicleType : (r.vehicleType || ''),
      accidentLocation: o.accidentLocation !== undefined
        ? o.accidentLocation
        : [r.direction || '', r.stake || ''].filter(Boolean).join(''),
      movedToStationName: stationName,
      stationLocationFull: stationFull,
      postPosition: postPosition,
      customInspectResultText: o.customInspectResultText !== undefined
        ? String(o.customInspectResultText || '').trim()
        : String(r.customInspectResultText || '').trim(),
      adjustAmount: o.adjustAmount !== undefined ? o.adjustAmount : r.adjustAmount,
      totalAmount: o.totalAmount !== undefined ? o.totalAmount : r.totalAmount,
      rawTotal: o.rawTotal !== undefined ? o.rawTotal : r.rawTotal,
      adjustNote: o.adjustNote !== undefined ? o.adjustNote : r.adjustNote,
      damages: damages
    });
  }

  /**
   * 根据主车牌号推算车辆所在地
   */
  function inferVehicleRegion(plateNo) {
    if (!plateNo) return '';
    var cleaned = String(plateNo).trim().toUpperCase();
    var prefix2 = cleaned.slice(0, 2);
    if (PLATE_REGION_MAP[prefix2]) return PLATE_REGION_MAP[prefix2];
    var prov = cleaned.slice(0, 1);
    return PROVINCE_FALLBACK_MAP[prov] || '';
  }

  /**
   * 拼接主车牌与挂车牌
   */
  function formatFullPlate(plateNo, trailerPlateNo) {
    var main = (plateNo || '').trim().toUpperCase();
    var trailer = (trailerPlateNo || '').trim().toUpperCase();
    if (!trailer) return main;
    if (trailer.indexOf('挂') === -1) trailer += '挂';
    return main + '（' + trailer + '）';
  }

  /**
   * 根据损毁路产数组自动推导法律依据文本与询问笔录跨行拆分
   */
  function buildLegalBasis(damages, contractName) {
    var has1998 = false;
    var has2020 = false;
    var hasContract = false;

    for (var i = 0; i < damages.length; i++) {
      var std = damages[i].standard || '1998';
      if (std === '1998') has1998 = true;
      else if (std === '2020') has2020 = true;
      else if (std === 'contract') hasContract = true;
    }

    var parts = [];
    if (has1998) parts.push(LEGAL_STANDARDS['1998']);
    if (has2020) parts.push(LEGAL_STANDARDS['2020']);
    if (hasContract && contractName) parts.push('《' + contractName.replace(/^《|》$/g, '') + '》');
    if (parts.length === 0) parts.push(LEGAL_STANDARDS['1998']);

    var joined = parts.join('以及');
    var fullClause = '根据《中华人民共和国公路法》第八十五条第一款和《广东省公路条例》第二十一条，并依照' +
      joined + '的规定';

    // 询问笔录第22行末尾接“赔偿标准为”，每行余量约 14 个汉字宽度
    var splitIdx = 14;
    var q1 = joined.slice(0, splitIdx);
    var q2 = joined.slice(splitIdx);

    return {
      standardText: joined,
      fullClause: fullClause,
      inquiryLegalQ_1: q1,
      inquiryLegalQ_2: q2
    };
  }

  /**
   * 按视觉宽度将长段落切分为固定行数（避免在英文/数字/桩号中间切断）
   */
  function splitTextByLines(text, capacities) {
    var src = String(text || '').trim();
    var lines = [];
    var cursor = 0;

    function charWeight(ch) {
      return ch.charCodeAt(0) > 127 ? 1 : 0.55;
    }

    for (var l = 0; l < capacities.length; l++) {
      if (cursor >= src.length) {
        lines.push('');
        continue;
      }
      if (l === capacities.length - 1) {
        lines.push(src.slice(cursor));
        cursor = src.length;
        break;
      }
      var cap = capacities[l];
      var weight = 0;
      var end = cursor;
      while (end < src.length) {
        var w = charWeight(src.charAt(end));
        if (weight + w > cap) break;
        weight += w;
        end++;
      }
      // 避免把连续字母数字/桩号（如 K2684+450、粤A03EC8）从中间劈开
      var backtrack = end;
      while (backtrack > cursor && /[A-Za-z0-9+.\-]/.test(src.charAt(backtrack - 1)) && /[A-Za-z0-9+.\-]/.test(src.charAt(backtrack))) {
        backtrack--;
      }
      if (backtrack > cursor + 4) {
        end = backtrack;
      }
      // 避免把高频双字词从中间劈开
      var protectedWords = ['路产', '公路', '车辆', '事故', '损坏', '高速', '方向', '车道', '人员', '一般', '发生', '驾驶', '防护'];
      for (var wIdx = 0; wIdx < protectedWords.length; wIdx++) {
        var word = protectedWords[wIdx];
        if (end > cursor && end < src.length && src.slice(end - 1, end + 1) === word) {
          end -= 1;
          break;
        }
      }
      // 避免下一行行首出现孤立标点（若当前切点后紧跟标点，将标点留在本行或回退 1 字）
      if (end < src.length && /[，。；、：！？）)]/.test(src.charAt(end))) {
        if (end + 1 <= src.length) {
          end += 1;
        }
      }
      lines.push(src.slice(cursor, end));
      cursor = end;
    }
    return lines;
  }

  /**
   * 时间链防呆校验：案发 <= 勘验开始 <= 照片01 <= 询问时间 <= 勘验结束
   */
  function validateTimeChain(times) {
    var errors = [];
    var tAcc = parseLocalDate(times.accidentTime);
    var tStart = parseLocalDate(times.inspectStart);
    var tPhoto = parseLocalDate(times.photoTime);
    var tInq = parseLocalDate(times.inquiryTime);
    var tEnd = parseLocalDate(times.inspectEnd);

    if (tAcc && tStart && tAcc.getTime() > tStart.getTime()) {
      errors.push('勘验开始时间早于案发时间');
    }
    if (tStart && tPhoto && tPhoto.getTime() < tStart.getTime()) {
      errors.push('现场照片时间早于勘验开始时间');
    }
    if (tStart && tInq && tInq.getTime() < tStart.getTime()) {
      errors.push('询问时间早于勘验开始时间');
    }
    if (tInq && tEnd && tInq.getTime() > tEnd.getTime()) {
      errors.push('询问时间晚于勘验结束时间');
    }
    if (tStart && tEnd && tStart.getTime() > tEnd.getTime()) {
      errors.push('勘验结束时间早于勘验开始时间');
    }
    return {
      valid: errors.length === 0,
      errors: errors
    };
  }

  /**
   * 主构建函数：输入表单数据与中队配置，输出 7 份模板所需的全部占位符键值对
   */
  function buildCaseDocData(input, squadConfig) {
    var cfg = squadConfig || {};
    var squadFullName = (
      (input.squadFullName && String(input.squadFullName).trim()) ||
      (cfg.squadFullName && String(cfg.squadFullName).trim()) ||
      (cfg.name && String(cfg.name).trim()) ||
      ''
    );
    var defaultTitlePrefix = squadFullName;

    var caseYear = String(input.caseYear || (parseLocalDate(input.accidentTime) ? parseLocalDate(input.accidentTime).getFullYear() : '')).trim();
    var caseSeq = String(input.caseSeq || '').trim();

    var splitPlates = splitPlateNumbers(input.plateNo, input.trailerPlateNo);
    var fullPlate = formatFullPlate(splitPlates.plateNo, splitPlates.trailerPlateNo);
    var vehicleType = String(input.vehicleType || '').trim();
    var caseCause = fullPlate + vehicleType + '损坏公路路产案';

    var accidentTimeCN = formatDateTimeCN(input.accidentTime);
    var inspectStartCN = formatDateTimeCN(input.inspectStart);
    var inspectEndCN = formatDateTimeCN(input.inspectEnd);
    var photoTimeCN = formatDateTimeCN(input.photoTime || input.inspectStart);
    var inquiryTimeCN = formatDateTimeCN(input.inquiryTime);

    var accidentLocation = String(input.accidentLocation || '').trim();
    var isMovedToStation = Boolean(input.movedToStationName && String(input.movedToStationName).trim());
    var inquiryLocation = isMovedToStation
      ? String(input.stationLocationFull || input.movedToStationName).trim()
      : accidentLocation;

    var driverName = String(input.driverName || '').trim();
    var rawCompany = String(input.companyName || '').trim();
    var isCompany = Boolean(
      rawCompany &&
      rawCompany !== '无' &&
      (!driverName || rawCompany !== driverName)
    );
    var companyName = isCompany ? rawCompany : '无';
    var legalRep = isCompany ? (String(input.legalRep || '').trim() || '无') : '无';
    var driverUnitTitle = input.driverUnitTitle && String(input.driverUnitTitle).trim()
      ? String(input.driverUnitTitle).trim()
      : (isCompany ? (companyName + '司机') : '司机');

    var officer1 = input.officer1 || {};
    var officer2 = input.officer2 || {};
    var officer1Name = String(officer1.name || '').trim();
    var officer2Name = String(officer2.name || '').trim();

    function formatOfficerTitle(officerObj) {
      var rawTitle = String(officerObj.title || officerObj.role || '路政员').trim() || '路政员';
      if (
        defaultTitlePrefix &&
        rawTitle.indexOf(defaultTitlePrefix) === -1 &&
        !/(?:公司|大队|中队)/.test(rawTitle)
      ) {
        return defaultTitlePrefix + rawTitle;
      }
      return rawTitle;
    }

    var officer1Title = formatOfficerTitle(officer1);
    var officer2Title = formatOfficerTitle(officer2);

    var inquirerIdx = input.inquirerIndex === 2 ? 2 : 1;
    var recorderIdx = input.recorderIndex === 1 ? 1 : 2;
    var inquirerName = inquirerIdx === 1 ? officer1Name : officer2Name;
    var recorderName = recorderIdx === 1 ? officer1Name : officer2Name;
    var recorderTitle = recorderIdx === 1 ? officer1Title : officer2Title;

    // 损毁路产明细计算（单数据源，BigInt 精确乘加，严禁中间截断或 .toFixed(2)）
    var dimAllowed = ['×', 'X', 'x', '*'];
    var dimMulSym = (input.dimensionMultiplySymbol && dimAllowed.indexOf(input.dimensionMultiplySymbol) !== -1)
      ? input.dimensionMultiplySymbol
      : ((cfg.dimensionMultiplySymbol && dimAllowed.indexOf(cfg.dimensionMultiplySymbol) !== -1)
        ? cfg.dimensionMultiplySymbol
        : '×');
    var damages = Array.isArray(input.damages) ? input.damages : [];
    var subtotalStrs = [];
    var inspectDamageParts = [];
    var closeDamageParts = [];

    for (var i = 0; i < damages.length; i++) {
      var item = damages[i];
      var qtyRaw = item.qty != null ? item.qty : 0;
      var priceRaw = item.price != null ? item.price : 0;
      var amountStr = item.amount != null ? cleanNumberText(item.amount) : exactMulStr(qtyRaw, priceRaw);
      subtotalStrs.push(amountStr);

      var qtyStr = cleanNumberText(qtyRaw);
      var unitStr = String(item.unit || '').trim();
      var nameStr = String(item.name || '').trim();
      var specText = '';
      if (item.remark) {
        specText = String(item.remark).trim().replace(/(\d)\s*[×Xx*]\s*(\d)/g, '$1' + dimMulSym + '$2');
      } else {
        var dimParts = [];
        if (Number(item.length) > 0) dimParts.push('长' + cleanNumberText(item.length) + '米');
        if (Number(item.width) > 0) dimParts.push('宽' + cleanNumberText(item.width) + '米');
        if (Number(item.height) > 0) dimParts.push('高' + cleanNumberText(item.height) + '米');
        if (dimParts.length > 0) specText = dimParts.join(dimMulSym);
      }
      var specNote = specText ? '（' + specText + '）' : '';

      inspectDamageParts.push(nameStr + qtyStr + unitStr + specNote);
      closeDamageParts.push(nameStr + qtyStr + unitStr + specNote + '（' + cleanNumberText(priceRaw) + '元/' + unitStr + '）');
    }

    var rawTotalStr = exactAddStr(subtotalStrs);
    var hasAdjDelta = input.adjustAmount !== undefined && input.adjustAmount !== null &&
      String(input.adjustAmount).trim() !== '' && cleanNumberText(input.adjustAmount) !== '0';
    var hasFinalOverride = input.totalAmount !== undefined && input.totalAmount !== null &&
      String(input.totalAmount).trim() !== '';
    var totalAmountStr = rawTotalStr;
    if (hasFinalOverride && (hasAdjDelta || cleanNumberText(input.totalAmount) !== rawTotalStr)) {
      totalAmountStr = cleanNumberText(input.totalAmount);
    } else if (hasAdjDelta) {
      totalAmountStr = exactAddStr([rawTotalStr, input.adjustAmount]);
    }
    var totalAmount = Number(totalAmountStr);
    var inspectDamageText = inspectDamageParts.join('、');
    var closeDamageText = closeDamageParts.join('、');
    var totalAmountNum = totalAmountStr;

    // 事故事实句
    var causeReason = String(input.causeReason || '因驾驶不当撞向右侧防护栏发生交通事故').trim();
    var rawPostPos = String(input.postPosition || '停在紧急停车带').trim();
    var postPosition = rawPostPos;
    if (/^事故发生后/.test(rawPostPos)) {
      postPosition = rawPostPos;
    } else if (/^车辆/.test(rawPostPos)) {
      postPosition = '事故发生后' + rawPostPos;
    } else {
      postPosition = '事故发生后车辆' + rawPostPos;
    }
    var casualtyText = String(input.casualtyText || '无人员伤亡').trim();
    var vehicleDamageText = String(input.vehicleDamageText || '车辆一般损坏').trim();

    var highwayPrefix = String(input.highwayPrefix || cfg.highwayPrefix || cfg.highwayName || '').trim();
    var inquiryAccidentLoc = accidentLocation;
    if (highwayPrefix && inquiryAccidentLoc && inquiryAccidentLoc.indexOf(highwayPrefix) === -1) {
      inquiryAccidentLoc = highwayPrefix + inquiryAccidentLoc;
    }

    var coreFact = '于' + accidentTimeCN + '驾驶' + fullPlate + vehicleType +
      '行至' + inquiryAccidentLoc + '，' + causeReason + '导致损坏公路路产，' +
      postPosition;

    var autoInspectResultText = '当事人' + driverName + coreFact + '，现场' + casualtyText +
      '，' + vehicleDamageText + '，经与当事人现场勘查，损坏路产如下：' + inspectDamageText + '。';
    var customInspect = String(input.customInspectResultText || '').trim();
    var inspectResultText = customInspect || autoInspectResultText;

    var legal = buildLegalBasis(damages, cfg.maintenanceContractName || input.maintenanceContractName);

    var reportBodyText = inspectResultText + legal.fullClause +
      '，当事人应当依法承担民事责任，拟责令其赔偿路产损失费共计' + totalAmountNum + '元。';

    var closeDecisionText = '当事人' + driverName + '赔（补）偿损坏' + closeDamageText +
      '，合计金额' + formatMoneyCompact(totalAmountStr) + '。';

    // 询问笔录第1答（第一人称，含车损描述，拆为3行）
    var inquiryA1Full = '明白，我' + coreFact +
      (vehicleDamageText && coreFact.indexOf(vehicleDamageText) === -1 ? '，' + vehicleDamageText : '') +
      '。';
    var inquiryA1Lines = splitTextByLines(inquiryA1Full, [32, 35, 999]);

    var timeCheck = validateTimeChain({
      accidentTime: input.accidentTime,
      inspectStart: input.inspectStart,
      photoTime: input.photoTime || input.inspectStart,
      inquiryTime: input.inquiryTime,
      inspectEnd: input.inspectEnd
    });

    var placeholders = {
      // 通用与案号
      caseYear: caseYear,
      caseSeq: caseSeq,
      caseCause: caseCause,
      squadFullName: squadFullName,

      // 时间与地点
      accidentLocation: accidentLocation,
      inspectStart: inspectStartCN,
      inspectEnd: inspectEndCN,
      weather: String(input.weather || '晴').trim(),
      photoTime: photoTimeCN,
      photoRemark: String(input.photoRemark || '无').trim(),
      inquiryTime: inquiryTimeCN,
      inquiryLocation: inquiryLocation,

      // 路政人员
      officer1Name: officer1Name,
      officer1Title: officer1Title,
      officer2Name: officer2Name,
      officer2Title: officer2Title,
      inquirerName: inquirerName,
      recorderName: recorderName,
      recorderTitle: recorderTitle,

      // 当事人与车辆
      driverName: driverName,
      driverGender: String(input.driverGender || '男').trim(),
      driverAge: String(input.driverAge || '').trim(),
      driverRelation: String(input.driverRelation || '当事人').trim(),
      driverUnitTitle: driverUnitTitle,
      driverPhone: String(input.driverPhone || '').trim(),
      driverAddress: String(input.driverAddress || '').trim(),
      driverZip: String(input.driverZip || '').trim(),
      repName: String(input.repName || '无').trim(),
      repTitle: String(input.repTitle || '无').trim(),
      invitedName: String(input.invitedName || '无').trim(),
      invitedTitle: String(input.invitedTitle || '无').trim(),
      companyName: companyName,
      legalRep: legalRep,
      plateNo: fullPlate,
      vehicleType: vehicleType,
      vehicleRegion: String(input.vehicleRegion || inferVehicleRegion(input.plateNo)).trim(),

      // 询问笔录问答
      inquiryA1_1: inquiryA1Lines[0],
      inquiryA1_2: inquiryA1Lines[1],
      inquiryA1_3: inquiryA1Lines[2],
      casualtyText: casualtyText + '。',
      driverRoleText: String(input.driverRoleText || '我是事故车辆司机。').trim(),
      hasInsuranceText: String(input.hasInsuranceText || '是。').trim(),
      inquiryLegalQ_1: legal.inquiryLegalQ_1,
      inquiryLegalQ_2: legal.inquiryLegalQ_2,

      // 各文书正文
      inspectResultText: inspectResultText,
      reportBodyText: reportBodyText,
      closeDecisionText: closeDecisionText,

      // 汇总数值（供扩展/事件跟踪联动使用）
      totalAmountNum: totalAmountNum
    };

    return {
      placeholders: placeholders,
      validation: timeCheck,
      meta: {
        totalAmount: totalAmount,
        damageCount: damages.length,
        legalStandard: legal.standardText,
        dimensionMultiplySymbol: dimMulSym,
        // 兼容模板中的 {&photo01} 与 {%photo01}
        photoTagAliases: {
          photo01: ['{&photo01}', '{&amp;photo01}', '{%photo01}'],
          photo02: ['{&photo02}', '{&amp;photo02}', '{%photo02}'],
          photo03: ['{&photo03}', '{&amp;photo03}', '{%photo03}'],
          photo04: ['{&photo04}', '{&amp;photo04}', '{%photo04}']
        }
      }
    };
  }

  return {
    buildCaseDocData: buildCaseDocData,
    adaptCompensationRecordToDocInput: adaptCompensationRecordToDocInput,
    splitPlateNumbers: splitPlateNumbers,
    exactMul: exactMul,
    exactAdd: exactAdd,
    cleanNumberText: cleanNumberText,
    validateTimeChain: validateTimeChain,
    inferVehicleRegion: inferVehicleRegion,
    formatFullPlate: formatFullPlate,
    splitTextByLines: splitTextByLines
  };
}));
