/**
 * 高频执法口径「口袋速查卡」。
 * 针对高速路政一线高频现场疑问提供一问一答速查与法规依据，
 * 支持关键词秒搜与一键复制口径发给当事人 / 施工负责人（纯只读参考，不占存储）。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const CARDS = [
    {
      cat: "建控区",
      q: "高速公路建筑控制区范围是多少米？",
      basis: "《公路安全保护条例》第十一条",
      a: "高速公路建筑控制区范围：从公路用地外缘起向外的距离不少于 30 米。除公路保护需要外，禁止修建建筑物和地面构筑物；已建不得扩建。"
    },
    {
      cat: "建控区",
      q: "建控区内私设铁皮棚、围墙怎么处置？",
      basis: "《公路安全保护条例》第十三条、第五十六条",
      a: "先做好现场拍照、桩号定位、权属核实与宣传劝导；对违法新建、扩建的，下达责令限期拆除/整改通知并留存证据，逾期不改的依法移交交通综合执法部门处理。"
    },
    {
      cat: "建控区",
      q: "桥下空间严禁哪些行为？",
      basis: "《公路安全保护条例》第二十二条",
      a: "禁止在公路桥梁（含桥下空间）堆放易燃易爆物品、违建、倾倒垃圾杂物或从事危及桥梁安全的作业；发现堆放杂物第一时间通知村委/权属人清理并留档。"
    },
    {
      cat: "标志广告",
      q: "高速两侧擅自悬挂横幅、设非公路标志怎么办？",
      basis: "《公路法》第五十四条、《广东省公路条例》",
      a: "未经许可不得在公路用地范围内设置非公路标志。涉及行车安全遮挡或易脱落的立即先予警示清理，其余做好取证并责令责任单位限期拆除，必要时移交执法。"
    },
    {
      cat: "施工监管",
      q: "占道施工现场未配安全员或锥桶间距不规范怎么处理？",
      basis: "《公路养护安全作业规程》JTG H30-2015",
      a: "现场立即叫停作业，开具《施工安全整改通知书》或《停工整改通知书》，督促补齐安全员与按规范加密上游过渡区锥桶，未整改到位不得复工。"
    },
    {
      cat: "施工监管",
      q: "同方向两个占道施工点之间最小间距是多少？",
      basis: "路段涉路施工报备安全要求",
      a: "本路段常规占道施工同方向前后间距应不少于 5 公里；抢修类施工不少于 3 公里。夜间（18 点后）、过夜、超/主车道及涉隧道施工须重点核查照明、防撞与警示措施。"
    },
    {
      cat: "施工监管",
      q: "临时占道施工最长可以多久？",
      basis: "路段涉路施工报备口径",
      a: "临时占道作业（如护栏板抢修）一般指作业时间 4 小时以内；短期及长期过夜占道施工须核验审批手续，长期过夜施工还需确认交警已同意。"
    },
    {
      cat: "赔补偿",
      q: "撞坏高速公路护栏等路产，凭什么要求赔偿？",
      basis: "《公路法》第八十五条、《公路安全保护条例》",
      a: "造成公路及附属设施损坏的，应当及时报告并接受现场勘验，按广东省现行路产赔（补）偿标准依法承担路产损害赔偿责任。"
    },
    {
      cat: "赔补偿",
      q: "赔补偿案件材料时间先后顺序怎么防退卷？",
      basis: "路政案卷文书时间规范",
      a: "必须严格满足：清单时间（=案发时间）≤ 勘验笔录开始时间 < 勘验结束时间 < 勘验图绘图时间 < 询问笔录时间。可使用工作台「案件时间轴」自动推算核验。"
    },
    {
      cat: "污染抛洒",
      q: "货车抛洒砂石、垃圾或漏油污染路面怎么处理？",
      basis: "《公路法》第四十六条、第七十七条",
      a: "先做好来车安全防护与取证，督促当事车辆立即清理路面或联系养护协同清障恢复通行；造成路面损坏或污染费用的按规索赔并视情移交执法处理。"
    },
    {
      cat: "服务区",
      q: "服务区巡查重点查哪些问题？",
      basis: "高速服务区安全生产监管口径",
      a: "重点核查消防通道是否畅通、危化品车是否按专区停放、后场区隔离栅是否完好（防行人上高速）、无障碍设施及涉路安全隐患；有问题开具服务区整改通知并跟踪闭环。"
    },
    {
      cat: "超限治理",
      q: "高速上遇疑似超限或大件运输车辆怎么应对？",
      basis: "《超限运输车辆行驶公路管理规定》",
      a: "先确保自身与主线行车安全，严禁在行车道强行拦车；核验大件运输通行证路线与有效期，异常情况立即拍照记号牌并通报交警与综合执法联合处置。"
    },
    {
      cat: "涉路管线",
      q: "西气东输等高压燃气管线交叉段巡查重点是什么？",
      basis: "《石油天然气管道保护法》",
      a: "严禁在管道保护范围内违规动土、打桩、搭建、堆放重物或明火作业；留意管道警示桩是否完好，一旦发现违规动土立即制止并通知燃气权属单位赶赴现场。"
    },
    {
      cat: "应急安全",
      q: "高速巡查现场处置第一步永远是什么？",
      basis: "公路路政外业安全作业规范",
      a: "人员安全第一：停好巡查车于应急车道、开双闪/警灯、穿反光背心、面向来车观察，按规范在来车方向设置警示锥桶后再开展勘验或清障。"
    },
    {
      cat: "巡查规范",
      q: "高速公路路政巡查频次与异常上报有什么要求？",
      basis: "《广东省高速公路路政巡查管理规定》（粤公路函〔2020〕345号）",
      a: "严格按早/中/晚班计划完成全线巡查（重点覆盖隧道、桥梁、高边坡、服务区及占道施工点）；恶劣天气、重大节假日及涉路异常情况加密巡查，发现险情第一时间先期安全防护并同步上报监控中心与相关部门。"
    },
    {
      cat: "赔补偿",
      q: "路政勘验图与现场取证有哪些必备要素？",
      basis: "《路政追偿行为指引》《路政勘验图参考图式》（粤公路函〔2012〕386号）",
      a: "勘验图应标明方向、桩号、北向箭头、事故车辆位置、损坏路产相对距离与规格尺寸，并与现场照片（远景定位+中景关系+近景损坏特写）、勘验笔录、赔补偿清单数据完全一致，防止退卷。"
    },
    {
      cat: "执法留痕",
      q: "哪些场景必须全程开启执法记录仪？",
      basis: "《执法记录仪使用和管理规定》（粤公路函〔2015〕490号）",
      a: "涉及现场勘验、施工停工/整改送达、路产赔补偿告知、当事人情绪激动或可能产生争议的处置环节，必须事前开启记录仪并口头告知；当班结束后及时归档备份，严禁擅自删减原始音视频。"
    },
    {
      cat: "路养联巡",
      q: "路政养护联合协作巡查怎么分工闭环？",
      basis: "《广东省高速公路路政养护联合协作巡查机制》（粤公路函〔2015〕672号）",
      a: "联合巡查（含日巡/夜巡）按责任路段与隧道分工，现场发现病害/设施损坏统一拍照记桩号并报修（关联 GH-LZ-5-006 报修单号与经办人），由养护限期修复、路政复核销号，形成完整闭环。"
    }
  ];

  const CATEGORIES = ["全部", "建控区", "标志广告", "施工监管", "赔补偿", "污染抛洒", "服务区", "超限治理", "涉路管线", "应急安全", "巡查规范", "执法留痕", "路养联巡"];

  /**
   * 打开「高频执法口径口袋速查卡」弹窗。
   * @returns {void}
   */
  function openLawCardsModal() {
    let activeCat = "全部";
    let kw = "";

    const body = document.createElement("div");
    body.className = "section-stack";

    const searchIn = document.createElement("input");
    searchIn.type = "search";
    searchIn.className = "form-control";
    searchIn.placeholder = "输关键词秒查（如：30米、横幅、停工、护栏、时间、燃气）...";
    body.appendChild(searchIn);

    const catRow = document.createElement("div");
    catRow.className = "chip-scroll-x";
    body.appendChild(catRow);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function render() {
      catRow.textContent = "";
      CATEGORIES.forEach(function (c) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (activeCat === c ? " is-active" : "");
        b.textContent = c;
        b.addEventListener("click", function () {
          activeCat = c;
          render();
        });
        catRow.appendChild(b);
      });

      const filtered = CARDS.filter(function (item) {
        if (activeCat !== "全部" && item.cat !== activeCat) return false;
        if (kw) {
          const hay = [item.cat, item.q, item.basis, item.a].join(" ").toLowerCase();
          if (hay.indexOf(kw) === -1) return false;
        }
        return true;
      });

      listBox.textContent = "";
      if (filtered.length === 0) {
        listBox.appendChild(App.UI.createEmptyState("未匹配到相关速查卡", "请换个简短关键词（如：施工、30米、赔补偿）。"));
        return;
      }

      filtered.forEach(function (item) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "4px";
        head.appendChild(App.UI.createBadge(item.cat, "primary"));
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-sm btn-outline";
        copyBtn.textContent = "复制口径";
        copyBtn.addEventListener("click", function () {
          const txt = item.q + "\n依据：" + item.basis + "\n" + item.a;
          App.Utils.copyText(txt).then(function (ok) {
            App.UI.showToast(ok ? "已复制执法口径，可发当事人/负责人" : "复制失败", ok ? "success" : "error");
          });
        });
        head.appendChild(copyBtn);
        card.appendChild(head);

        const qEl = document.createElement("strong");
        qEl.textContent = item.q;
        card.appendChild(qEl);

        const bEl = document.createElement("div");
        bEl.className = "text-muted";
        bEl.style.fontSize = "12px";
        bEl.style.marginTop = "4px";
        bEl.textContent = "依据：" + item.basis;
        card.appendChild(bEl);

        const aEl = document.createElement("p");
        aEl.className = "card-note";
        aEl.style.marginTop = "6px";
        aEl.textContent = item.a;
        card.appendChild(aEl);

        listBox.appendChild(card);
      });
    }

    searchIn.addEventListener("input", function () {
      kw = searchIn.value.trim().toLowerCase();
      render();
    });

    render();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "关闭";
    const close = App.UI.openModal({
      title: "高频执法口径口袋速查卡（" + CARDS.length + "）",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["law-cards"] = {
    CARDS: CARDS,
    openLawCardsModal: openLawCardsModal
  };
})(window);
