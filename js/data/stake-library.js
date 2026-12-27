/**
 * 二广高速公路（G55 怀集至三水段）分中队全线桩号库。
 * 数据源自《二广高速公路（怀集至三水段）路线示意图》并经一线人工复核，
 * 按一中队（怀集南—古水）、二中队（古水—黄田）、三中队（黄田—云东海）划分。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  App.Data = App.Data || {};

  // 三个中队基础元信息（辖区起止桩号与默认限速参考）
  const SQUADS = [
    {
      key: "squad1",
      name: "一中队",
      rangeLabel: "怀集南互通 — 古水互通",
      jurisdictionMin: "K2590+709",
      jurisdictionMax: "K2619+008",
      speedLimit: 100,
      tunnelSpeedLimit: 80
    },
    {
      key: "squad2",
      name: "二中队",
      rangeLabel: "古水互通 — 黄田收费站",
      jurisdictionMin: "K2619+008",
      jurisdictionMax: "K2659+073",
      speedLimit: 100,
      tunnelSpeedLimit: 80
    },
    {
      key: "squad3",
      name: "三中队",
      rangeLabel: "黄田互通 — 云东海收费站",
      jurisdictionMin: "K2658+639",
      jurisdictionMax: "K2706+000",
      speedLimit: 120,
      tunnelSpeedLimit: 80,
      speedSplitStake: "K2671+133",
      speedBeforeSplit: 100,
      speedAfterSplit: 120
    }
  ];

  /**
   * 各中队全线桩号明细：
   * - core: true 表示高频核心点位（互通、收费站、服务区、隧道、特大桥、管线交叉、潮汐开口、省市分界）
   * - core: false 表示沿线大中桥、高架桥、分离立交、天桥/渡槽等全量构造物
   */
  const ITEMS_BY_SQUAD = {
    // ==================== 一中队：怀集南互通(K2590+709) ~ 古水互通(K2619+008) ====================
    squad1: [
      { name: "怀集南互通", stake: "K2590+709", category: "互通", core: true, note: "一中队起点" },
      { name: "龙凤水库2号大桥", stake: "K2592+412", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "龙凤水库1号大桥", stake: "K2592+872", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "大坑山2号大桥", stake: "K2594+363", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "大坑山1号大桥", stake: "K2594+753", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "白坟前2号大桥", stake: "K2595+323", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "白坟前1号大桥", stake: "K2595+653", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "龙塘2号桥", stake: "K2595+838", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "龙塘1号桥", stake: "K2596+078", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "车田高架桥", stake: "K2596+673", category: "高架", core: false, riskTags: ["桥梁"] },
      { name: "汪水步高架桥", stake: "K2597+225", category: "高架", core: false, riskTags: ["桥梁"] },
      { name: "两脚高架桥", stake: "K2597+963", category: "高架", core: false, riskTags: ["桥梁"] },
      { name: "怀城服务区", stake: "K2598+463", category: "服务区", core: true, note: "服务区检查点" },
      { name: "车头塘1号桥", stake: "K2599+325", category: "桥梁", core: false, riskTags: ["桥梁"] },
      {
        name: "犁公顶隧道",
        stake: "K2600+670",
        endStake: "K2600+983",
        lengthM: 315.5,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2600+670～K2600+983（长315.5米）"
      },
      { name: "团龙洞2号桥", stake: "K2601+452", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "团龙洞1号桥", stake: "K2602+078", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "坳仔立交1号桥", stake: "K2603+373", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "护坑高架桥", stake: "K2604+778", category: "高架", core: false, riskTags: ["桥梁"] },
      {
        name: "护坑岭隧道",
        stake: "K2605+111",
        endStake: "K2605+283",
        lengthM: 175,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2605+111～K2605+283（长175米）"
      },
      { name: "磨刀坑2号桥", stake: "K2605+923", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "磨刀坑1号桥", stake: "K2606+120", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "石川林场3号桥", stake: "K2606+540", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "石川林场2号桥", stake: "K2607+088", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "石川林场1号桥", stake: "K2607+443", category: "桥梁", core: false, riskTags: ["桥梁"] },
      {
        name: "石川岭隧道",
        stake: "K2608+926",
        endStake: "K2609+438",
        lengthM: 512,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2608+926～K2609+438（长512米）"
      },
      { name: "石川坑2号桥", stake: "K2609+726", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "石川坑1号桥", stake: "K2610+308", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "冲庞坑3号桥", stake: "K2610+726", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "冲庞坑中桥", stake: "K2610+898", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "冲庞坑1号桥", stake: "K2611+338", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "永固河特大桥", stake: "K2611+678", category: "特大桥", core: true, riskTags: ["桥梁"], note: "跨河特大桥" },
      { name: "查洞高架桥", stake: "K2613+238", category: "高架", core: false, riskTags: ["桥梁"] },
      { name: "小盘大桥", stake: "K2615+283", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "上海坑高架桥", stake: "K2616+298", category: "高架", core: false, riskTags: ["桥梁"] },
      {
        name: "猫儿岭隧道",
        stake: "K2616+637",
        endStake: "K2617+060",
        lengthM: 424,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2616+637～K2617+060（长424米）"
      },
      { name: "半田坑大桥", stake: "K2617+171", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "油塘中桥", stake: "K2618+188", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "古水收费站", stake: "K2618+238", category: "收费站", core: true, note: "2入3出" },
      { name: "油塘大桥", stake: "K2618+615", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "古水互通", stake: "K2619+008", category: "互通", core: true, note: "一/二中队交界" }
    ],

    // ==================== 二中队：古水互通(K2619+008) ~ 黄田收费站(K2659+073) ====================
    squad2: [
      { name: "古水互通", stake: "K2619+008", category: "互通", core: true, note: "一/二中队交界" },
      { name: "高良大桥", stake: "K2619+652", category: "桥梁", core: false, riskTags: ["桥梁"] },
      {
        name: "南木岭隧道",
        stake: "K2621+198",
        endStake: "K2621+768",
        lengthM: 1570,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2621+198～K2621+768（长1570米）"
      },
      { name: "南木坑2号桥", stake: "K2623+414", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "南木坑1号桥", stake: "K2623+763", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "南木坑高架桥", stake: "K2624+603", category: "高架", core: false, riskTags: ["桥梁"] },
      {
        name: "金场水特大桥",
        stake: "K2625+534",
        lengthM: 1026.39,
        category: "特大桥",
        core: true,
        riskTags: ["桥梁"],
        note: "特大桥（长1026.39米）"
      },
      { name: "木坑中桥", stake: "K2626+051", category: "桥梁", core: false, riskTags: ["桥梁"] },
      {
        name: "高顶隧道",
        stake: "K2626+363",
        endStake: "K2627+328",
        lengthM: 968,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2626+363～K2627+328（长968米）"
      },
      { name: "黎竹坑大桥", stake: "K2628+623", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "荷仔洞中桥", stake: "K2629+046", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "江坪高架桥", stake: "K2630+165", category: "高架", core: false, riskTags: ["桥梁"] },
      { name: "凤坑高架桥", stake: "K2630+763", category: "高架", core: false, riskTags: ["桥梁"] },
      {
        name: "凤村隧道",
        stake: "K2631+066",
        endStake: "K2631+855",
        lengthM: 795,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2631+066～K2631+855（长795米）"
      },
      { name: "白坎前中桥", stake: "K2633+889", category: "桥梁", core: false, riskTags: ["桥梁"] },
      {
        name: "文村隧道",
        stake: "K2634+295",
        endStake: "K2635+216",
        lengthM: 920,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2634+295～K2635+216（长920米）"
      },
      { name: "广宁收费站", stake: "K2636+441", category: "收费站", core: true, note: "2入4出" },
      { name: "罗塘大桥", stake: "K2636+464", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "广宁互通", stake: "K2637+373", category: "互通", core: true, note: "广宁县出入口" },
      { name: "敦厚里分离立交桥", stake: "K2637+988", category: "分离立交", core: false, riskTags: ["桥梁"] },
      {
        name: "石门隧道",
        stake: "K2638+856",
        endStake: "K2639+637",
        lengthM: 781,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2638+856～K2639+637（长781米）"
      },
      { name: "广宁服务区", stake: "K2642+359", category: "服务区", core: true, note: "服务区检查点" },
      { name: "吉祥大桥（右）", stake: "K2642+774", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "吉祥大桥（左）", stake: "K2643+319", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "宾亨互通", stake: "K2643+611", category: "互通", core: true, note: "接肇明高速" },
      { name: "坑山大桥", stake: "K2644+788", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "宾亨收费站", stake: "K2644+873", category: "收费站", core: true, note: "2入3出" },
      { name: "宾亨分离立交桥", stake: "K2645+545", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "宾亨中桥", stake: "K2645+640", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "罗汶大桥", stake: "K2646+734", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "罗汶高架桥", stake: "K2648+080", category: "高架", core: false, riskTags: ["桥梁"] },
      { name: "鲁洞大桥", stake: "K2649+719", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "鲁洞小桥", stake: "K2650+809", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "迳塘天桥", stake: "K2651+299", category: "桥梁", core: false, riskTags: ["桥梁"], note: "跨线天桥" },
      { name: "三坑高架桥", stake: "K2653+097", category: "高架", core: false, riskTags: ["桥梁"] },
      { name: "石寨渡槽", stake: "K2653+790", category: "桥梁", core: false, riskTags: ["桥梁"], note: "跨线渡槽" },
      { name: "脚沙坑高架桥", stake: "K2655+060", category: "高架", core: false, riskTags: ["桥梁"] },
      {
        name: "西岸隧道",
        stake: "K2655+255",
        endStake: "K2655+538",
        lengthM: 286,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2655+255～K2655+538（长286米）"
      },
      { name: "黄田绥江大桥", stake: "K2656+931", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "黄田互通", stake: "K2658+639", category: "互通", core: true, note: "二/三中队交界" },
      { name: "黄田收费站", stake: "K2659+073", category: "收费站", core: true, note: "2入3出，二/三中队交界" }
    ],

    // ==================== 三中队：黄田互通(K2658+639) ~ 云东海收费站(K2706+000) ====================
    squad3: [
      { name: "黄田互通", stake: "K2658+639", category: "互通", core: true, note: "二/三中队交界" },
      { name: "沙清水中桥", stake: "K2659+028", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "黄田收费站", stake: "K2659+073", category: "收费站", core: true, note: "2入3出" },
      {
        name: "潮汐借道开口（黄田段）",
        stake: "K2659+550",
        category: "潮汐开口",
        core: true,
        riskTags: ["节假日/潮汐"],
        note: "节假日重点核查活动护栏及警示设施"
      },
      { name: "白坑口高架桥", stake: "K2660+119", category: "高架", core: false, riskTags: ["桥梁"] },
      {
        name: "英兴隧道",
        stake: "K2660+384",
        endStake: "K2660+599",
        lengthM: 215,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2660+384～K2660+599（长215米）"
      },
      { name: "英兴互通立交", stake: "K2661+160", category: "互通", core: true, note: "接汕湛高速（清远/云浮方向）" },
      { name: "关六村分离立交桥", stake: "K2661+411", category: "分离立交", core: false, riskTags: ["桥梁"] },
      {
        name: "大崛岭2号隧道",
        stake: "K2662+126",
        endStake: "K2662+570",
        lengthM: 445,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2662+126～K2662+570（长445米）"
      },
      { name: "孟村分离立交桥", stake: "K2662+688", category: "分离立交", core: false, riskTags: ["桥梁"] },
      {
        name: "大崛岭1号隧道",
        stake: "K2662+757",
        endStake: "K2663+809",
        lengthM: 1052,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2662+757～K2663+809（长1052米）"
      },
      {
        name: "马头塘隧道",
        stake: "K2665+066",
        endStake: "K2666+101",
        lengthM: 1035,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2665+066～K2666+101（长1035米）"
      },
      { name: "企山寨高架桥", stake: "K2666+546", category: "高架", core: false, riskTags: ["桥梁"] },
      { name: "寺山背中桥", stake: "K2668+149", category: "桥梁", core: false, riskTags: ["桥梁"] },
      {
        name: "下布隧道",
        stake: "K2669+464",
        endStake: "K2669+884",
        lengthM: 420,
        category: "隧道",
        core: true,
        riskTags: ["隧道"],
        note: "K2669+464～K2669+884（长420米）"
      },
      { name: "四会西收费站", stake: "K2671+133", category: "收费站", core: true, note: "3入4出，100/120限速分界附近" },
      { name: "四会西互通主线桥", stake: "K2671+273", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "四会西互通", stake: "K2671+572", category: "互通", core: true, note: "四会西出入口" },
      {
        name: "西气东输管线（四会西段）",
        stake: "K2672+200",
        category: "管线",
        core: true,
        riskTags: ["燃气管道交叉段"],
        note: "高压燃气管线交叉段，严禁违规动土"
      },
      {
        name: "潮汐借道开口（四会西段）",
        stake: "K2673+120",
        category: "潮汐开口",
        core: true,
        riskTags: ["节假日/潮汐"],
        note: "节假日重点核查活动护栏及警示设施"
      },
      { name: "溪道中桥", stake: "K2673+356", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "济广塘分离立交桥", stake: "K2674+411", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "双马中桥", stake: "K2674+928", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "大元基中桥", stake: "K2675+356", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "龙江大桥", stake: "K2675+946", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "大歇埠中桥", stake: "K2677+316", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "桑什围中桥", stake: "K2677+584", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "龙甫服务区", stake: "K2677+794", category: "服务区", core: true, note: "南区/北区服务区检查点" },
      { name: "龙甫分离立交桥", stake: "K2678+690", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "黄海涌中桥", stake: "K2680+359", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "清东2号桥", stake: "K2681+678", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "清东分离立交桥", stake: "K2681+927", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "清东1号桥", stake: "K2682+682", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "上埠仔分离立交桥", stake: "K2684+907", category: "分离立交", core: false, riskTags: ["桥梁"] },
      {
        name: "西气东输管道（龙甫段）",
        stake: "K2685+600",
        category: "管线",
        core: true,
        riskTags: ["燃气管道交叉段"],
        note: "高压燃气管线交叉段，严禁违规动土"
      },
      { name: "飞坑中桥", stake: "K2685+815", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "张洞互通立交", stake: "K2686+883", category: "互通", core: true, note: "接肇花高速/广佛肇高速" },
      { name: "工业大道分离立交桥", stake: "K2687+428", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "官塘中桥", stake: "K2688+510", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "凤凰分离立交桥", stake: "K2689+229", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "新江1号桥", stake: "K2689+998", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "白龙围中桥", stake: "K2690+602", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "增塘桥", stake: "K2691+255", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "沙沥互通立交", stake: "K2691+686", category: "互通", core: true, note: "沙沥互通枢纽" },
      { name: "大旺收费站", stake: "K2693+786", category: "收费站", core: true, note: "4入4出" },
      { name: "塘尾桥", stake: "K2693+846", category: "桥梁", core: false, riskTags: ["桥梁"] },
      { name: "大旺互通", stake: "K2694+278", category: "互通", core: true, note: "大旺高新区出入口" },
      { name: "大旺中桥涵", stake: "K2695+719", category: "桥梁", core: false, riskTags: ["桥梁"] },
      {
        name: "北江特大桥",
        stake: "K2695+740",
        lengthM: 2913.38,
        category: "特大桥",
        core: true,
        riskTags: ["桥梁"],
        note: "跨北江特大桥（长2913.38米）"
      },
      { name: "西江2号分离立交桥", stake: "K2698+370", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "肇庆佛山分界点", stake: "K2699+100", category: "分界点", core: true, note: "肇庆/佛山市界" },
      { name: "西江1号分离立交桥", stake: "K2699+112", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "莲台分离立交桥", stake: "K2700+057", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "莲塘分离立交桥", stake: "K2701+192", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "营中围分离立交桥", stake: "K2702+818", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "唐家互通", stake: "K2703+245", category: "互通", core: true, note: "接S269/三水方向" },
      { name: "南业分离立交桥", stake: "K2703+417", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "鹿洞村分离立交桥", stake: "K2705+822", category: "分离立交", core: false, riskTags: ["桥梁"] },
      { name: "唐家收费站", stake: "K2705+942", category: "收费站", core: true, note: "4入6出" },
      { name: "云东海站", stake: "K2706+000", category: "收费站", core: true, note: "云东海收费站，三中队终点调头位" }
    ]
  };

  /**
   * 根据中队名称文本自动识别中队键（未命中默认返回 squad3）。
   * @param {string} [squadName] - 中队名称
   * @returns {"squad1"|"squad2"|"squad3"}
   */
  function detectSquadKey(squadName) {
    const s = String(squadName || "").trim();
    if (/一中队|1中队|第一/.test(s)) return "squad1";
    if (/二中队|2中队|第二/.test(s)) return "squad2";
    if (/三中队|3中队|第三/.test(s)) return "squad3";
    return "squad3";
  }

  /**
   * 获取指定中队的元信息。
   * @param {"squad1"|"squad2"|"squad3"} squadKey - 中队键
   * @returns {object}
   */
  function getSquadMeta(squadKey) {
    return SQUADS.find(function (s) { return s.key === squadKey; }) || SQUADS[2];
  }

  /**
   * 获取指定中队的桩号列表。
   * @param {"squad1"|"squad2"|"squad3"|"all"} squadKey - 中队键（传 all 返回全线去重列表）
   * @param {{coreOnly?: boolean}} [opts] - 筛选选项
   * @returns {Array<object>}
   */
  function getSquadStakes(squadKey, opts) {
    const coreOnly = Boolean(opts && opts.coreOnly);
    let raw = [];
    if (squadKey === "all") {
      const seen = new Set();
      ["squad1", "squad2", "squad3"].forEach(function (k) {
        (ITEMS_BY_SQUAD[k] || []).forEach(function (item) {
          const sig = item.name + "|" + item.stake;
          if (!seen.has(sig)) {
            seen.add(sig);
            raw.push(Object.assign({ squadKey: k }, item));
          }
        });
      });
    } else {
      raw = (ITEMS_BY_SQUAD[squadKey] || []).map(function (item) {
        return Object.assign({ squadKey: squadKey }, item);
      });
    }
    return coreOnly ? raw.filter(function (x) { return Boolean(x.core); }) : raw;
  }

  /**
   * 获取全线全部 15 座隧道的精确起止桩号区间（供施工审核助手精准识别隧道段）。
   * @returns {Array<{name: string, squadKey: string, stake: string, endStake: string, startKm: number, endKm: number, stakeKm: number, lengthM: number}>}
   */
  function getAllTunnels() {
    const parseKm = App.Utils && typeof App.Utils.parseExactStake === "function" ? App.Utils.parseExactStake : null;
    const tunnels = [];
    ["squad1", "squad2", "squad3"].forEach(function (k) {
      (ITEMS_BY_SQUAD[k] || []).forEach(function (item) {
        if (item.category !== "隧道") return;
        const sKm = parseKm ? parseKm(item.stake) : null;
        const eKm = item.endStake && parseKm ? parseKm(item.endStake) : sKm;
        if (sKm === null) return;
        const minKm = Math.min(sKm, eKm !== null ? eKm : sKm);
        const maxKm = Math.max(sKm, eKm !== null ? eKm : sKm);
        tunnels.push({
          name: item.name,
          squadKey: k,
          stake: item.stake,
          endStake: item.endStake || item.stake,
          startKm: minKm,
          endKm: maxKm,
          stakeKm: Math.round(((minKm + maxKm) / 2) * 1000) / 1000,
          lengthM: item.lengthM || 0
        });
      });
    });
    return tunnels;
  }

  App.Data.StakeLibrary = {
    SQUADS: SQUADS,
    ITEMS_BY_SQUAD: ITEMS_BY_SQUAD,
    detectSquadKey: detectSquadKey,
    getSquadMeta: getSquadMeta,
    getSquadStakes: getSquadStakes,
    getAllTunnels: getAllTunnels
  };
})(window);
