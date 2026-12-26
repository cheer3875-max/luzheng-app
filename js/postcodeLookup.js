(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const DATA_URL = "./data/postcodes.json";
  /** @type {Record<string, Record<string, Record<string, string>>> | null} */
  let cachedTree = null;
  /** @type {Array<{province: string, city: string, district: string, postcode: string, shortProv: string, shortCity: string, shortDist: string}>} */
  let flatEntries = [];
  /** @type {Promise<object> | null} */
  let loadPromise = null;

  function stripAdminSuffix(name) {
    return String(name || "")
      .replace(/(壮族自治区|回族自治区|维吾尔自治区|瑶族自治县|苗族侗族自治州|布依族苗族自治州|白族自治州|自治区|特别行政区|自治州|自治县|地区|盟|省|市|区|县)$/, "")
      .trim();
  }

  function buildIndex(tree) {
    const list = [];
    Object.keys(tree || {}).forEach(function (province) {
      const cities = tree[province];
      if (!cities || typeof cities !== "object") {
        return;
      }
      Object.keys(cities).forEach(function (city) {
        const dists = cities[city];
        if (!dists || typeof dists !== "object") {
          return;
        }
        Object.keys(dists).forEach(function (district) {
          const postcode = String(dists[district] || "").trim();
          if (!postcode) {
            return;
          }
          list.push({
            province: province,
            city: city,
            district: district,
            postcode: postcode,
            shortProv: stripAdminSuffix(province),
            shortCity: stripAdminSuffix(city),
            shortDist: stripAdminSuffix(district)
          });
        });
      });
    });
    // 按区县名称长度降序排列，避免短名抢先误匹配
    list.sort(function (a, b) {
      return b.district.length - a.district.length;
    });
    flatEntries = list;
  }

  /**
   * 获取全国省-市-区/县邮编字典（优先直接读取 window.LUZHENG_POSTCODES，兼容 file:// 与 GitHub Pages 离线运行，绝不抛出 Failed to fetch）。
   * @returns {Promise<object>}
   */
  function ensureLoaded() {
    if (cachedTree) {
      return Promise.resolve(cachedTree);
    }
    if (global.LUZHENG_POSTCODES && typeof global.LUZHENG_POSTCODES === "object") {
      cachedTree = global.LUZHENG_POSTCODES;
      buildIndex(cachedTree);
      return Promise.resolve(cachedTree);
    }
    if (loadPromise) {
      return loadPromise;
    }
    // 兼容仅存在 data/postcodes.json 且处于 HTTP(S) 环境时的兜底加载
    const isFileProto = global.location && global.location.protocol === "file:";
    if (isFileProto || typeof global.fetch !== "function") {
      return Promise.reject(new Error("邮编数据未加载，请刷新页面或检查 data/postcodes.js"));
    }
    loadPromise = global
      .fetch(DATA_URL)
      .then(function (resp) {
        if (!resp.ok) {
          throw new Error("邮编数据未加载，请刷新页面或检查 data/postcodes.js");
        }
        return resp.json();
      })
      .then(function (json) {
        cachedTree = json && typeof json === "object" ? json : {};
        buildIndex(cachedTree);
        return cachedTree;
      })
      .catch(function () {
        loadPromise = null;
        throw new Error("邮编数据未加载，请刷新页面或检查 data/postcodes.js");
      });
    return loadPromise;
  }

  /**
   * 从自由输入的地址文本中离线匹配邮编（区/县优先，遇重名结合省/市过滤，其次匹配地级市）。
   * @param {string} addressText - 地址文本
   * @returns {{province: string, city: string, district: string, postcode: string, label: string} | null}
   */
  function matchAddress(addressText) {
    const raw = String(addressText || "").trim();
    if (!raw || raw.length < 2 || flatEntries.length === 0) {
      return null;
    }

    function pickBest(candidates) {
      if (candidates.length === 0) {
        return null;
      }
      if (candidates.length === 1) {
        return candidates[0];
      }
      // 重名区县优先结合省、市过滤
      const scored = candidates.map(function (item) {
        let score = 0;
        if (item.province && raw.indexOf(item.province) !== -1) score += 4;
        else if (item.shortProv && item.shortProv.length >= 2 && raw.indexOf(item.shortProv) !== -1) score += 3;
        if (item.city && raw.indexOf(item.city) !== -1) score += 4;
        else if (item.shortCity && item.shortCity.length >= 2 && raw.indexOf(item.shortCity) !== -1) score += 3;
        // 广东省/广西壮族自治区邻近辖区轻度加权
        if (item.province === "广东省") score += 1;
        return { item: item, score: score };
      });
      scored.sort(function (a, b) {
        return b.score - a.score;
      });
      return scored[0].item;
    }

    // 1. 精确匹配完整区/县名
    const exactDist = flatEntries.filter(function (e) {
      return e.district && raw.indexOf(e.district) !== -1;
    });
    const bestExactDist = pickBest(exactDist);
    if (bestExactDist) {
      return {
        province: bestExactDist.province,
        city: bestExactDist.city,
        district: bestExactDist.district,
        postcode: bestExactDist.postcode,
        label: bestExactDist.province + bestExactDist.city + (bestExactDist.district !== bestExactDist.city ? bestExactDist.district : "")
      };
    }

    // 2. 匹配去后缀区/县简称（至少 2 个字）
    const shortDistMatches = flatEntries.filter(function (e) {
      return e.shortDist && e.shortDist.length >= 2 && raw.indexOf(e.shortDist) !== -1;
    });
    const bestShortDist = pickBest(shortDistMatches);
    if (bestShortDist) {
      return {
        province: bestShortDist.province,
        city: bestShortDist.city,
        district: bestShortDist.district,
        postcode: bestShortDist.postcode,
        label: bestShortDist.province + bestShortDist.city + (bestShortDist.district !== bestShortDist.city ? bestShortDist.district : "")
      };
    }

    // 3. 回退匹配地级市名
    const cityMatches = flatEntries.filter(function (e) {
      return (
        (e.city && raw.indexOf(e.city) !== -1) ||
        (e.shortCity && e.shortCity.length >= 2 && raw.indexOf(e.shortCity) !== -1)
      );
    });
    const bestCity = pickBest(cityMatches);
    if (bestCity) {
      return {
        province: bestCity.province,
        city: bestCity.city,
        district: bestCity.district,
        postcode: bestCity.postcode,
        label: bestCity.province + bestCity.city
      };
    }

    return null;
  }

  /**
   * 根据 6 位邮编反查实际对应的地区列表。
   * @param {string} postcode - 6 位邮编
   * @returns {Array<{province: string, city: string, district: string, postcode: string, label: string}>}
   */
  function lookupByPostcode(postcode) {
    const clean = String(postcode || "").trim();
    if (!/^\d{6}$/.test(clean) || flatEntries.length === 0) {
      return [];
    }
    return flatEntries
      .filter(function (e) {
        return e.postcode === clean;
      })
      .map(function (e) {
        return {
          province: e.province,
          city: e.city,
          district: e.district,
          postcode: e.postcode,
          label: e.province + e.city + (e.district !== e.city ? e.district : "")
        };
      });
  }

  /**
   * 校验地址文本与当前输入的 6 位邮编是否一致。
   * @param {string} addressText - 车主/当事人地址
   * @param {string} postcode - 当前 6 位邮编
   * @returns {{mismatch: boolean, expected: object|null, actual: object|null, message: string}}
   */
  function checkMismatch(addressText, postcode) {
    const cleanAddr = String(addressText || "").trim();
    const cleanCode = String(postcode || "").trim();
    const expected = cleanAddr.length >= 2 ? matchAddress(cleanAddr) : null;
    if (!expected || !/^\d{6}$/.test(cleanCode)) {
      return { mismatch: false, expected: expected, actual: null, message: "" };
    }
    if (cleanCode === expected.postcode) {
      return { mismatch: false, expected: expected, actual: expected, message: "" };
    }
    const actualList = lookupByPostcode(cleanCode);
    // 同一区县或同一地级市下前 4 位相同的乡镇细分邮编视为合理兼容
    const sameRegionRefined = actualList.some(function (a) {
      return a.province === expected.province && a.city === expected.city && a.district === expected.district;
    });
    if (sameRegionRefined) {
      return { mismatch: false, expected: expected, actual: actualList[0], message: "" };
    }
    if (actualList.length === 0 && cleanCode.slice(0, 4) === expected.postcode.slice(0, 4)) {
      return { mismatch: false, expected: expected, actual: null, message: "" };
    }
    const actual = actualList.length > 0 ? actualList[0] : null;
    const message = actual
      ? "⚠️ 地址与邮编不匹配：当前地址为「" +
        expected.label +
        "」，但邮编 " +
        cleanCode +
        " 属于「" +
        actual.label +
        "」"
      : "⚠️ 地址与邮编不匹配：当前地址为「" +
        expected.label +
        "」（参考邮编 " +
        expected.postcode +
        "），当前邮编为 " +
        cleanCode;
    return { mismatch: true, expected: expected, actual: actual, message: message };
  }

  function search(keyword) {
    const q = String(keyword || "").trim().toLowerCase();
    if (!q) {
      return flatEntries.slice(0, 40);
    }
    return flatEntries
      .filter(function (e) {
        return (
          e.province.toLowerCase().indexOf(q) !== -1 ||
          e.city.toLowerCase().indexOf(q) !== -1 ||
          e.district.toLowerCase().indexOf(q) !== -1 ||
          e.postcode.indexOf(q) !== -1
        );
      })
      .slice(0, 40);
  }

  function getProvinces() {
    return cachedTree ? Object.keys(cachedTree) : [];
  }

  function getCities(province) {
    return cachedTree && cachedTree[province] ? Object.keys(cachedTree[province]) : [];
  }

  function getDistricts(province, city) {
    return cachedTree && cachedTree[province] && cachedTree[province][city]
      ? Object.keys(cachedTree[province][city])
      : [];
  }

  function getPostcode(province, city, district) {
    if (
      cachedTree &&
      cachedTree[province] &&
      cachedTree[province][city] &&
      cachedTree[province][city][district]
    ) {
      return String(cachedTree[province][city][district]);
    }
    return "";
  }

  /**
   * 仅供单元测试/注入使用：直接设置内存树。
   * @param {object} tree - 三级邮编对象
   */
  function setDataForTest(tree) {
    cachedTree = tree && typeof tree === "object" ? tree : {};
    buildIndex(cachedTree);
  }

  App.PostcodeLookup = {
    DATA_URL: DATA_URL,
    ensureLoaded: ensureLoaded,
    matchAddress: matchAddress,
    lookupByPostcode: lookupByPostcode,
    checkMismatch: checkMismatch,
    search: search,
    getProvinces: getProvinces,
    getCities: getCities,
    getDistricts: getDistricts,
    getPostcode: getPostcode,
    setDataForTest: setDataForTest
  };
})(window);
