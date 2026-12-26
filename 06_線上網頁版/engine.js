// -*- coding: utf-8 -*-
/**
 * 《赤水追擊戰》線上戰棋核心規則引擎 (ChishuiEngine v5.3)
 * 100% 對齊 GMT《大西洋追逐戰》（Atlantic Chase）情報軌跡核心 ＋ 1935 真實兵力木塊與跨河運動戰改版：
 *  1. 收束點（圓柱，Station = 0 段）與無方向性行軍軌跡（木條，Trajectory = 1..15 段）：
 *     - 鋪設軌跡（1. 行軍佈勢）：不消耗 MP、跨河鋪設不擲骰！從圓柱先換成原格第 1 根木條，或從軌跡任一端／兩端自由延伸（上限 15 根），保留主動權。
 *  2. 四色 10mm 木塊代表真實人數規模、時間推移（移除軌跡）MP 與野戰梯隊戰力：
 *     - 黑木塊 = 300 人/顆（游擊隊，上山移除亦 1 MP）｜紅木塊 = 1,000 人/顆（正規主力團）
 *     - 白木塊 = 2,500 人/顆（地方軍閥）｜藍木塊 = 3,000 人/顆（中央軍加強團，極遠/遠距火力 +1）
 *  3. 時間推移（Time Lapse ＝ 移除軌跡）：這才是「移動力（MP）」的作用！
 *     - 未跨河軌跡使用四色木塊規模 MP（未整編大搬家固定 2 MP）；只要軌跡橫跨河流，一律改擲純 1d6 作為可用 MP！
 *     - 從軌跡任一端（或兩端交替）花費 MP 拔除木條（無公路上山 2 MP，平地/下山/公路/黑木條 1 MP），遵守原版「情報限制（Intel Limit）」；
 *       全部木條拔光（剩 0 根）時，可將收束點（圓柱）放於本次剛被拔除木條的任意一格！
 *  4. 完整還原行動中斷表（VforI 保權續行、S 溜走守方免費情報鎖定或迴避）、自選協同（CTF）航跡總數、戰略突圍（對手先 SI，失敗做時間推移）。
 *  5. 方案 A【梯隊分堆制】三區山地野戰板：按每 1–3 顆木塊分堆為「戰鬥梯隊」，四段射程（遠↔貼近為遠距 2d6）、SURP 首輪先攻、
 *     近戰穿插、慢速先動／快速後動機動、2d6≥9 脫離與消耗迴避撤出遠區 1 梯隊。
 */
(function () {
  "use strict";

  const DATA = window.GAME_DATA;
  const HEXES = DATA.hexes;
  const IMPASSABLE = new Set(DATA.impassable);
  const UNBRIDGED_RIVERS = new Set(DATA.unbridgedRivers || []);
  const FERRIES = DATA.ferries;
  const HIGHWAYS = new Set(DATA.highways);
  const LEADERS = DATA.leaders;

  function roundHalf(v) {
    return Math.round(v * 2) / 2;
  }

  function fmtMP(v) {
    const r = roundHalf(v);
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }

  const TROOP_PER_CUBE = {
    black: 300,
    red: 1000,
    white: 2500,
    blue: 3000,
  };

  const TF_DEFAULT_NAMES = {
    "TF-R1": "紅一軍團",
    "TF-R2": "紅三軍團",
    "TF-R3": "軍委縱隊",
    "TF-R4": "紅九軍團",
    "TF-R5": "紅五軍團",
    "TF-G1": "川南游擊隊",
    "TF-G2": "黔北游擊隊",
    "TF-B1": "中央第二縱隊",
    "TF-B2": "中央第一縱隊",
    "TF-B3": "中央增援縱隊",
    "TF-W1": "川軍主力縱隊",
    "TF-W2": "川康江防縱隊",
    "TF-W3": "黔軍第25軍",
    "TF-W4": "滇軍追剿縱隊",
    "TF-W5": "湘軍防線縱隊",
  };

  const RESULT_ZH = {
    MISS: "落空",
    EL: "遲早",
    SH: "尾隨",
    SIG: "目視",
    SK: "遭遇",
    CT: "接觸",
    CLOS: "接敵",
    BAT: "野戰",
    SURP: "奇襲",
    H: "傷1",
    Hs: "重傷1",
    Hvs: "極重1",
    DMG: "重創2",
    "H+CT": "傷1+接觸",
    "Hs+CT": "重傷1+接觸",
    "Hvs+CT": "極重1+接觸",
    "DMG+CT": "重創2+接觸",
    "DMG+H": "重創3",
  };

  function fmtResultZh(code) {
    return RESULT_ZH[code] || code;
  }

  function edgeKey(a, b) {
    return a < b ? `${a}-${b}` : `${b}-${a}`;
  }

  const DIE_FACES = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];

  function d6() {
    return Math.floor(Math.random() * 6) + 1;
  }

  function roll2d6() {
    const red = d6();
    const blue = d6();
    return { a: red, b: blue, red, blue, sum: red + blue };
  }

  function roll3d6Pick(mode, extraColor = "red") {
    const dice = [
      { color: "red", value: d6(), dropped: false },
      { color: "blue", value: d6(), dropped: false },
      { color: extraColor === "blue" ? "blue" : "red", value: d6(), dropped: false },
    ];
    let dropIdx = 0;
    if (mode === "high2") {
      for (let i = 1; i < 3; i++) {
        if (dice[i].value < dice[dropIdx].value) dropIdx = i;
      }
    } else {
      for (let i = 1; i < 3; i++) {
        if (dice[i].value > dice[dropIdx].value) dropIdx = i;
      }
    }
    dice[dropIdx].dropped = true;
    const sum = dice.reduce((acc, d) => acc + (d.dropped ? 0 : d.value), 0);
    return { dice, sum, dropIdx };
  }

  function renderDiceStripHtml(diceList, mode = "sum") {
    if (!Array.isArray(diceList) || diceList.length === 0) return "";
    const sep = mode === "versus" ? `<span class="die-sep">對</span>` : `<span class="die-sep">＋</span>`;
    const chips = diceList.map((d) => {
      const col = d.color === "blue" ? "blue" : "red";
      const colZh = col === "red" ? "紅骰" : "藍骰";
      const v = Math.max(1, Math.min(6, Number(d.value) || 1));
      const dropCls = d.dropped ? " die-dropped" : "";
      const tagTitle = d.tag ? `（${d.tag}）` : d.dropped ? "（捨棄）" : "";
      const preHtml = d.prefix ? `<span class="die-pre">${d.prefix}</span>` : "";
      const subTag = d.tag ? `<span class="die-tag">${d.tag}</span>` : "";
      return `<span class="die-chip die-${col}${dropCls}" title="${colZh} ${v} 點${tagTitle}">${preHtml}<span class="die-pip">${DIE_FACES[v]}</span><span class="die-num">${v}</span>${subTag}</span>`;
    });
    return `<span class="dice-inline">${chips.join(sep)}</span>`;
  }

  function hexLabel(hid) {
    const h = HEXES[hid];
    if (!h) return hid;
    return h.name ? `${hid} ${h.name}` : `${hid}（${h.lv}級）`;
  }

  /**
   * Straight-line hex-grid distance (for airplanes flying directly across rivers/gorges!).
   */
  function hexGridDistance(startId, goalId) {
    if (startId === goalId) return 0;
    const ha = HEXES[startId];
    const hb = HEXES[goalId];
    if (!ha || !hb) return 99;
    // Fast O(1) hex-step estimate using true axial/pixel geometry (~413px center-to-center pitch)
    return Math.max(1, Math.round(Math.hypot(ha.x - hb.x, ha.y - hb.y) / 413.4));
  }

  function exactHexGridDistance(startId, goalId) {
    if (startId === goalId) return 0;
    const q = [[startId, 0]];
    const seen = new Set([startId]);
    while (q.length > 0) {
      const [cur, d] = q.shift();
      const h = HEXES[cur];
      if (!h) continue;
      for (const nb of h.nb) {
        if (nb === goalId) return d + 1;
        if (seen.has(nb)) continue;
        seen.add(nb);
        q.push([nb, d + 1]);
      }
    }
    return 99;
  }

  function bfsDistance(startId, goalId, avoidIntelForSide = null, state = null) {
    if (startId === goalId) return { dist: 0, path: [startId] };
    const q = [[startId]];
    const seen = new Set([startId]);
    while (q.length > 0) {
      const path = q.shift();
      const cur = path[path.length - 1];
      const h = HEXES[cur];
      if (!h) continue;
      for (const nb of h.nb) {
        if (seen.has(nb)) continue;
        const ek = edgeKey(cur, nb);
        if (IMPASSABLE.has(ek)) continue;
        if (state && (state.markers.burnedFerries.has(ek) || state.markers.kmtFortFerries.has(ek))) continue;
        if (state && FERRIES[ek] && FERRIES[ek].breakout) {
          if (avoidIntelForSide === "red" && !state.markers.boats.has(ek)) continue;
        }
        if (avoidIntelForSide && state && nb !== goalId) {
          const opp = avoidIntelForSide === "red" ? "kmt" : "red";
          const triggersIntel =
            state.tfs.some((t) => !t.offmap && !t.completed && !t.eliminated && t.side === opp && t.isStation && t.hexes[0] === nb) ||
            (opp === "kmt" && (HEXES[nb].air || state.markers.militia.has(nb)));
          if (triggersIntel) continue;
        }
        if (nb === goalId) return { dist: path.length, path: [...path, nb] };
        seen.add(nb);
        q.push([...path, nb]);
      }
    }
    if (avoidIntelForSide) return bfsDistance(startId, goalId, null, state);
    return { dist: 99, path: [startId] };
  }

  // =====================================================================
  // CORE ENGINE CLASS (v3.0)
  // =====================================================================
  class Engine {
    constructor() {
      this.state = null;
      this.listeners = [];
    }

    onChange(fn) {
      this.listeners.push(fn);
    }

    emit() {
      if (this.state && this.state._silentBatch) return;
      for (const fn of this.listeners) fn(this.state);
    }

    isAutoMode() {
      return Boolean(this.state && (this.state.mode === "spectator" || this.state.mode === "fast"));
    }

    renderDiceStripHtml(diceList, mode = "sum") {
      return renderDiceStripHtml(diceList, mode);
    }

    recordDiceRoll({ label = "擲骰", side = "red", mode = "sum", dice = [], modText = "", totalText = "", outcomeText = "" }) {
      const diceHtml = renderDiceStripHtml(dice, mode);
      if (this.state) {
        this.state.totalDiceRolls = (this.state.totalDiceRolls || 0) + 1;
        if (!Array.isArray(this.state.currentStepDice)) this.state.currentStepDice = [];
        this.state.currentStepDice.push({
          label,
          side,
          mode,
          dice: dice.map((d) => ({ ...d })),
          diceHtml,
          modText,
          totalText,
          outcomeText,
        });
      }
      return diceHtml;
    }

    setStepCommentary({ side, category, actionChoice, actionPurpose, focusHex = null }) {
      if (!this.state) return;
      this.state._pendingCommentary = {
        side: side || this.state.initiative,
        category: category || "戰術推演",
        actionChoice: actionChoice || "",
        actionPurpose: actionPurpose || "",
        focusHex: focusHex || null,
      };
    }

    log(tag, side, html) {
      if (!this.state) return;
      this.state.logs.unshift({
        id: Date.now() + Math.random(),
        step: ++this.state.logSeq,
        tag,
        side,
        html,
      });
      if (this.state.logs.length > 180) this.state.logs.length = 180;
    }

    getTF(id) {
      return this.state ? this.state.tfs.find((t) => t.id === id) : null;
    }

    startScenario(num, mode = "solitaire", chosenSide = null) {
      const targetNum = num === undefined || num === null ? 1 : Number(num);
      const sc = DATA.scenarios.find((s) => s.num === targetNum) || DATA.scenarios.find((s) => s.num === 1) || DATA.scenarios[0];
      const st = sc.structured;
      const pSide = sc.num === 0 ? "red" : chosenSide === "red" || chosenSide === "kmt" ? chosenSide : st.defaultSide || st.playerSide || "red";
      const eSide = pSide === "red" ? "kmt" : "red";
      const tfs = JSON.parse(JSON.stringify(st.tfs)).map((t) => {
        const isSt = typeof t.isStation === "boolean" ? t.isStation : !t.offmap && t.hexes.length === 1;
        return {
          ...t,
          unidentified: false,
          isStation: isSt,
          eliminated: false,
          completed: false,
          contactHex: t.contactHex || null,
          intelHexes: isSt ? [] : Array.isArray(t.intelHexes) ? [...t.intelHexes] : [],
          riverDebuff: 0,
        };
      });

      const leaderUses = {};
      for (const [k, v] of Object.entries(LEADERS)) {
        leaderUses[k] = v.uses;
      }
      if (sc.num === 5) {
        leaderUses["毛澤東"] = 0;
        leaderUses["周恩來"] = 0;
      }

      this.state = {
        scenarioNum: sc.num,
        scenario: sc,
        mode,
        playerSide: pSide,
        enemySide: eSide,
        initiative: st.initialInitiative || "red",
        tally: st.initialTally,
        zhaxiDone: Boolean(st.zhaxiDone),
        chuanCipherBroken: sc.num !== 7,
        handoverCount: 0,
        actionCount: 0,
        aiConsecutiveKeeps: 0,
        vpAdjust: 0,
        tfs,
        hqLeaders: JSON.parse(JSON.stringify(st.hqLeaders || { red: [], kmt: [] })),
        reinforcements: JSON.parse(JSON.stringify(st.reinforcements || [])),
        leaderUses,
        revealedUniqueKeys: [],
        activeBuffs: {
          attackPlus2: false,
          trajDelta: 0,
          dieTo6: false,
        },
        markers: {
          rv: new Set(st.rvHexes || []),
          rvInitialCount: (st.rvHexes || []).length,
          rvRemovedCount: 0,
          militia: new Set(st.militiaHexes || []),
          scoutsRed: new Set(st.scoutsRed || []),
          scoutsKmt: new Set(st.scoutsKmt || []),
          boats: new Set(),
          burnedFerries: new Set((st.brokenFerries || []).map((p) => edgeKey(p[0], p[1]))),
          kmtFortFerries: new Set(),
          tempAirbases: new Set(),
          pontoonBridges: new Set(),
          pillboxes: new Set(),
          recruitedTowns: new Set(),
        },
        weather: {
          airGrounded: false,
          riverFlood: false,
        },
        lastErjuRefreshHandover: 0,
        scoutCap: {
          red: sc.num >= 5 ? 4 : 3,
          kmt: sc.num >= 5 ? 3 : 2,
        },
        freeScoutKeepUsed: false,
        stats: {
          redCubesLost: 0,
          kmtCubesLost: 0,
          kmtBlueLost: 0,
          kmtWhiteLost: 0,
          redHQLost: 0,
          kmtEliminated: 0,
          redEliminated: 0,
          airStrikesTaken: 0,
          sichuanMovedEast: 0,
          boatsBurnedCount: 0,
          kmtFortBoatsCount: 0,
          panicTriggers: 0,
          wujiangBridgeCut: false,
          helongJoined: false,
          burnedBaggage: false,
          usedReinforcementVP: 0,
          splitsDone: 0,
          redSplitsDone: 0,
          kmtSplitsDone: 0,
          mergesDone: 0,
          pontoonsBuilt: 0,
          pillboxesBuilt: 0,
          townRecruits: 0,
          townRecruitsRed: 0,
          townRecruitsKmt: 0,
          erjuRefreshes: 0,
          erjuUsed: 0,
          warlordMutinies: 0,
          weatherFogCount: 0,
          weatherFloodCount: 0,
          criticalHits: 0,
          zeroedInShots: 0,
          screenBlockedCount: 0,
          round2Reinforcements: 0,
        },
        marchDraft: null,
        plottedOrder: [],
        activeTimeLapse: null,
        timeLapseQueue: [],
        afterTimeLapse: null,
        pendingSignalsTimeLapse: null,
        pendingChoice: null,
        pendingActionAfterVforI: null,
        pendingInitiative: null,
        battle: null,
        ended: false,
        endReason: "",
        logSeq: 0,
        logs: [],
        currentStepDice: [],
        totalDiceRolls: 0,
        battlesFought: 0,
        commentarySeq: 0,
        lastCommentary: null,
        commentaryHistory: [],
        _pendingCommentary: null,
        _silentBatch: false,
        directives: null,
        matchDoctrines: { red: "maneuver", kmt: "fortress" },
      };

      this.initMatchDoctrinesAndDirectives();

      const modeLabel =
        mode === "spectator"
          ? "👁 觀戰解說（電腦對戰電腦・慢速解說）"
          : mode === "fast"
          ? "⚡ 快速推演（電腦對戰電腦・高速模擬）"
          : mode === "hotseat"
          ? "⚔ 雙人同機對戰"
          : pSide === "red"
          ? "🔴 玩家扮紅軍 對 🔵 國軍智慧電腦對手"
          : "🔵 玩家扮國軍 對 🔴 紅軍智慧電腦對手";
      this.log(
        "開局",
        this.state.initiative,
        `載入 <b>劇本 ${String(sc.num).padStart(2, "0")}（${sc.code}）《${sc.title}》</b>｜模式：<b>${modeLabel}</b>｜先手：<b>${
          this.state.initiative === "red" ? "紅方" : "國方"
        }</b>`
      );
      if (this.state.directives) {
        const dR = this.state.directives.red;
        const dK = this.state.directives.kmt;
        this.log(
          "動態戰區任務",
          this.state.initiative,
          `<b>🎲 本局開放戰場額外目標：</b>🔴 紅方【${dR.title}】${dR.desc}（<b>＋3 分</b>）｜🔵 國方【${dK.title}】${dK.desc}（<b>－3 分</b>）｜流派：紅<b>${this.getDoctrineLabel(
            "red"
          )}</b> 對 國<b>${this.getDoctrineLabel("kmt")}</b>`
        );
      }
      this.emit();
      return this.state;
    }

    initMatchDoctrinesAndDirectives() {
      const st = this.state;
      if (!st) return;
      const redPool = ["maneuver", "aggressive", "elusive"];
      const kmtPool = ["fortress", "blitz", "cautious"];
      const cfgRed =
        typeof window !== "undefined" && window.ChishuiCommander && typeof window.ChishuiCommander.getConfiguredStyle === "function"
          ? window.ChishuiCommander.getConfiguredStyle("red")
          : "random";
      const cfgKmt =
        typeof window !== "undefined" && window.ChishuiCommander && typeof window.ChishuiCommander.getConfiguredStyle === "function"
          ? window.ChishuiCommander.getConfiguredStyle("kmt")
          : "random";
      st.matchDoctrines = {
        red: cfgRed === "random" ? redPool[Math.floor(Math.random() * redPool.length)] : cfgRed,
        kmt: cfgKmt === "random" ? kmtPool[Math.floor(Math.random() * kmtPool.length)] : cfgKmt,
      };
      if (st.scenarioNum === 0) {
        st.directives = null;
        return;
      }

      const redTFs = st.tfs.filter((t) => !t.offmap && t.side === "red" && t.hexes.length > 0);
      const kmtTFs = st.tfs.filter((t) => !t.offmap && t.side === "kmt" && t.hexes.length > 0);
      const avgXY = (list) => {
        const pts = list.flatMap((t) => t.hexes.map((h) => HEXES[h]).filter(Boolean));
        if (pts.length === 0) return { x: 5000, y: 3500 };
        return {
          x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
          y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
        };
      };
      const redC = avgXY(redTFs);
      const kmtC = avgXY(kmtTFs);
      const midC = { x: (redC.x + kmtC.x) / 2, y: (redC.y + kmtC.y) / 2 };
      const distPx = (h, c) => Math.hypot(h.x - c.x, h.y - c.y) / 413.4;

      const redStartSt = new Set(redTFs.filter((t) => t.isStation).map((t) => t.hexes[0]));
      const kmtStartSt = new Set(kmtTFs.filter((t) => t.isStation).map((t) => t.hexes[0]));
      const primaryGoals = new Set([...(st.scenario.structured.goalCities || []), ...(st.scenario.structured.breakoutHexes || [])]);

      const pickRegionalHex = (center, minD, maxD, avoidSet) => {
        const cands = Object.values(HEXES).filter((h) => {
          if (!h.name && !h.city && !h.pass) return false;
          if (avoidSet.has(h.id)) return false;
          const d = distPx(h, center);
          return d >= minD && d <= maxD;
        });
        const nonPrimary = cands.filter((h) => !primaryGoals.has(h.id));
        const pool = nonPrimary.length >= 2 ? nonPrimary : cands;
        if (pool.length === 0) return null;
        return pool[Math.floor(Math.random() * pool.length)];
      };

      // Build 4 diverse Red Secondary Directives
      const redOpts = [];
      const rFlank = pickRegionalHex(redC, 3, 7, redStartSt);
      if (rFlank) {
        redOpts.push({
          type: "flank_town",
          hexId: rFlank.id,
          title: "側翼奇襲要鎮",
          desc: `以收束點單獨控制 ${hexLabel(rFlank.id)}`,
        });
      }
      const rDeep = pickRegionalHex(kmtC, 2, 6, redStartSt);
      if (rDeep && (!rFlank || rDeep.id !== rFlank.id)) {
        redOpts.push({
          type: "deep_raid",
          hexId: rDeep.id,
          title: "穿插敵後樞紐",
          desc: `縱隊滲透進駐或觸及 ${hexLabel(rDeep.id)}`,
        });
      }
      redOpts.push({
        type: "annihilate",
        hexId: null,
        title: "運動殲敵重創",
        desc: `累計拔除國軍 ≥ 4 顆木塊或擊潰 1 支敵縱隊`,
      });
      redOpts.push({
        type: "expand_base",
        hexId: null,
        title: "擴紅建根據地",
        desc: `完成 ≥ 2 次城鎮擴紅籌糧（或 1 次擴紅＋架設臨時浮橋）`,
      });

      // Build 4 diverse KMT Secondary Directives
      const kmtOpts = [];
      const kChoke = pickRegionalHex(midC, 2, 6, kmtStartSt);
      if (kChoke) {
        kmtOpts.push({
          type: "intercept_pass",
          hexId: kChoke.id,
          title: "搶卡戰略咽喉",
          desc: `以收束點單獨控制 ${hexLabel(kChoke.id)}`,
        });
      }
      kmtOpts.push({
        type: "fortress_line",
        hexId: null,
        title: "構築碉堡封鎖線",
        desc: `場上同時維持 ≥ 2 座完好國軍碉堡群`,
      });
      kmtOpts.push({
        type: "bleed_red",
        hexId: null,
        title: "重創紅軍主力",
        desc: `累計拔除紅軍 ≥ 4 顆木塊或擊潰 1 支紅軍縱隊`,
      });
      kmtOpts.push({
        type: "garrison_recruit",
        hexId: null,
        title: "整補鞏固防區",
        desc: `完成 ≥ 1 次保安團整補且場上維持 ≥ 1 座完好碉堡`,
      });

      st.directives = {
        red: redOpts[Math.floor(Math.random() * redOpts.length)],
        kmt: kmtOpts[Math.floor(Math.random() * kmtOpts.length)],
      };
    }

    evaluateDirectives() {
      const st = this.state;
      if (!st || !st.directives) return { redDone: false, kmtDone: false };
      const controlsStation = (side, hid) =>
        st.tfs.some((t) => !t.offmap && !t.eliminated && t.side === side && this.isStation(t) && t.hexes[0] === hid) &&
        !st.tfs.some((t) => !t.offmap && !t.eliminated && t.side !== side && t.hexes.includes(hid));
      const redActive = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red");

      const dR = st.directives.red;
      let redDone = false;
      if (dR.type === "flank_town") redDone = controlsStation("red", dR.hexId);
      else if (dR.type === "deep_raid") redDone = redActive.some((t) => t.hexes.includes(dR.hexId));
      else if (dR.type === "annihilate") redDone = st.stats.kmtCubesLost >= 4 || st.stats.kmtEliminated >= 1;
      else if (dR.type === "expand_base") {
        redDone = (st.stats.townRecruitsRed || 0) >= 2 || ((st.stats.townRecruitsRed || 0) >= 1 && (st.stats.pontoonsBuilt || 0) >= 1);
      }

      const dK = st.directives.kmt;
      let kmtDone = false;
      if (dK.type === "intercept_pass") kmtDone = controlsStation("kmt", dK.hexId);
      else if (dK.type === "fortress_line") kmtDone = (st.markers.pillboxes ? st.markers.pillboxes.size : 0) >= 2;
      else if (dK.type === "bleed_red") kmtDone = st.stats.redCubesLost >= 4 || st.stats.redEliminated >= 1;
      else if (dK.type === "garrison_recruit") {
        kmtDone = (st.stats.townRecruitsKmt || 0) >= 1 && (st.markers.pillboxes ? st.markers.pillboxes.size : 0) >= 1;
      }

      return { redDone, kmtDone };
    }

    setPlayMode(mode, chosenSide = null) {
      if (!this.state) return;
      const allowed = ["solitaire", "hotseat", "spectator", "fast"];
      this.state.mode = allowed.includes(mode) ? mode : "solitaire";
      if (chosenSide === "red" || chosenSide === "kmt") {
        this.state.playerSide = chosenSide;
        this.state.enemySide = chosenSide === "red" ? "kmt" : "red";
      }
      if (this.isAutoMode()) {
        if (this.state.marchDraft) this.cancelMarch();
        if (this.state.activeTimeLapse) this.autoFinishTimeLapse();
      }
      const lbl =
        this.state.mode === "spectator"
          ? "👁 觀戰解說（電腦對戰電腦）"
          : this.state.mode === "fast"
          ? "⚡ 快速推演（電腦對戰電腦）"
          : this.state.mode === "hotseat"
          ? "⚔ 雙人同機對戰"
          : this.state.playerSide === "red"
          ? "🔴 扮紅軍 對 國軍智慧電腦對手"
          : "🔵 扮國軍 對 紅軍智慧電腦對手";
      this.log("切換模式", this.state.initiative, `已即時切換為 <b>${lbl}</b>！`);
      this.emit();
    }

    // -----------------------------------------------------------------
    // STATION (0 STICKS) VS TRAJECTORY (1..15 STICKS) & FOUR-COLOR CUBE MP
    // -----------------------------------------------------------------
    isStation(tf) {
      return Boolean(tf && !tf.offmap && !tf.eliminated && !tf.completed && tf.isStation && tf.hexes.length === 1);
    }

    getStickCount(tf) {
      if (!tf || tf.offmap || tf.eliminated || tf.completed || this.isStation(tf)) return 0;
      return tf.hexes.length;
    }

    getTroopScalePerCube(stick) {
      return TROOP_PER_CUBE[stick] || 1000;
    }

    getTroopHeadcount(tf) {
      if (!tf || tf.unidentified) return null;
      return tf.cubes * this.getTroopScalePerCube(tf.stick);
    }

    getMaxCubesForStick(stick) {
      return stick === "black" ? 6 : 12;
    }

    /**
     * v3.0 時間推移（移除軌跡）固定公式 MP（未跨河時適用；跨河時一律改擲 1d6 MP！）
     */
    getTimeLapseMP(tf) {
      if (!tf) return 2;
      if (tf.unidentified) return tf.side === "red" ? 5 : 2;
      if (tf.hasBaggage && !this.state.zhaxiDone) return 2;
      const n = Math.max(1, tf.cubes);
      if (tf.stick === "red" || tf.stick === "black") {
        if (n <= 2) return 7;
        if (n <= 4) return 6;
        if (n <= 6) return 5;
        if (n <= 9) return 4;
        return 3;
      }
      if (tf.stick === "white") {
        if (n <= 2) return 5;
        if (n <= 4) return 4;
        if (n <= 9) return 3;
        return 2;
      }
      // blue Central Army (heavy artillery & baggage)
      if (n <= 4) return 4;
      if (n <= 6) return 3;
      return 2;
    }

    // Alias kept for UI display badges
    getLandMP(tf) {
      return this.getTimeLapseMP(tf);
    }

    getTacticalVal(tf) {
      if (!tf || tf.unidentified) return 1;
      if (typeof tf.tacOverride === "number") return tf.tacOverride;
      if (!tf.leaders || tf.leaders.length === 0) return 0;
      let best = -9;
      for (const ln of tf.leaders) {
        const ld = LEADERS[ln];
        if (ld && ld.tac > best) best = ld.tac;
      }
      return best === -9 ? 0 : best;
    }

    getHomeProvince(tf) {
      if (tf.provOverride) return tf.provOverride;
      for (const ln of tf.leaders || []) {
        if (LEADERS[ln] && LEADERS[ln].prov) return LEADERS[ln].prov;
      }
      return null;
    }

    fmtMP(v) {
      return fmtMP(v);
    }

    checkStepLegality(tf, fromHex, toHex) {
      const hFrom = HEXES[fromHex];
      const hTo = HEXES[toHex];
      if (!hFrom || !hTo || !hFrom.nb.includes(toHex)) {
        return { ok: false, reason: "非相鄰六角格" };
      }
      const ek = edgeKey(fromHex, toHex);
      if (IMPASSABLE.has(ek)) {
        return { ok: false, reason: "江面寬闊湍急，未經橋樑或渡口嚴禁跨越！" };
      }
      if (this.state.markers.burnedFerries.has(ek)) {
        return { ok: false, reason: "此處浮橋／渡船已遭焚毀斷絕" };
      }
      const ferry = FERRIES[ek] || null;
      if (ferry && ferry.breakout && tf.side === "red" && !this.state.markers.boats.has(ek)) {
        return {
          ok: false,
          reason: `★${ferry.name}預設封江無船！須先於渡口收束點（圓柱）執行「整編 → 奪取渡船」放置「已奪渡船」標記`,
        };
      }
      const unbridgedRiver = UNBRIDGED_RIVERS.has(ek);
      return { ok: true, ferry, unbridgedRiver, ek };
    }

    /**
     * v5.0：僅當軌跡跨越「非橋／非渡口／非臨時浮橋」的赤水河涉水段時，時間推移才改擲單骰移動力！
     * 凡經由橋樑、渡口或紅軍工兵臨時浮橋跨江／跨河，不需擲跨河單骰，且該過橋步固定消耗 1 點移動力。
     */
    hasPontoonOnEdge(ek) {
      return Boolean(this.state && this.state.markers && this.state.markers.pontoonBridges && this.state.markers.pontoonBridges.has(ek));
    }

    isRiverSpanning(tf) {
      if (!tf || this.isStation(tf) || tf.hexes.length < 2) return false;
      for (let i = 0; i < tf.hexes.length - 1; i++) {
        const ek = edgeKey(tf.hexes[i], tf.hexes[i + 1]);
        if (UNBRIDGED_RIVERS.has(ek) && !this.hasPontoonOnEdge(ek)) return true;
      }
      return false;
    }

    hasBridgeCrossing(tf) {
      if (!tf || this.isStation(tf) || tf.hexes.length < 2) return false;
      for (let i = 0; i < tf.hexes.length - 1; i++) {
        const ek = edgeKey(tf.hexes[i], tf.hexes[i + 1]);
        if (FERRIES[ek] || this.hasPontoonOnEdge(ek)) return true;
      }
      return false;
    }

    /**
     * v5.0 完全對稱（不分上下山）移除端點木條 hOut（緊鄰保留格為 hIn）所需花費之移動力：
     *  1. 跨過橋樑、渡口或工兵臨時浮橋：固定 1 點（免擲無橋跨河單骰）
     *  2. 高度變化（hOut.lv !== hIn.lv）或標示山峰格（4–7級）：無公路 2 點（黑木條游擊 1 點）、沿道路 1 點
     *  3. 同高度非山峰格（0–3級）：無公路 1 點、沿道路 0.5 點
     */
    getRemovalStepCost(tf, hOut, hIn) {
      const outH = HEXES[hOut];
      if (!outH) return 1;
      const inH = hIn ? HEXES[hIn] : null;
      const ek = inH ? edgeKey(hOut, hIn) : null;

      if (ek && (FERRIES[ek] || this.hasPontoonOnEdge(ek))) {
        return 1;
      }

      const onRoad = inH ? HIGHWAYS.has(ek) : Boolean(outH.hw);
      const hasElevChange = Boolean(inH && outH.lv !== inH.lv);
      const isPeak = Boolean(outH.peak || outH.lv >= 4);
      const isDifficult = hasElevChange || isPeak;

      if (tf && tf.stick === "black") {
        return !isDifficult && onRoad ? 0.5 : 1;
      }
      if (isDifficult) {
        return onRoad ? 1 : 2;
      }
      return onRoad ? 0.5 : 1;
    }

    getRemovalStepReason(tf, hOut, hIn) {
      const outH = HEXES[hOut];
      if (!outH) return "";
      const inH = hIn ? HEXES[hIn] : null;
      const ek = inH ? edgeKey(hOut, hIn) : null;
      if (ek && this.hasPontoonOnEdge(ek)) return "工兵浮橋";
      if (ek && FERRIES[ek]) return "橋/渡口";
      const onRoad = inH ? HIGHWAYS.has(ek) : Boolean(outH.hw);
      const hasElevChange = Boolean(inH && outH.lv !== inH.lv);
      const isPeak = Boolean(outH.peak || outH.lv >= 4);
      if (isPeak) return onRoad ? "公路山峰" : tf && tf.stick === "black" ? "游擊山峰" : "山峰";
      if (hasElevChange) return onRoad ? "公路變高" : tf && tf.stick === "black" ? "游擊變高" : "高度變化";
      return onRoad ? "平地公路" : "同高平地";
    }

    // -----------------------------------------------------------------
    // INTEL TRIGGERS (100% True Atlantic Chase p. 22 & p. 44)
    // -----------------------------------------------------------------
    doesHexTriggerIntelFor(tf, hexId, fromHex = null) {
      const opp = tf.side === "red" ? "kmt" : "red";
      const h = HEXES[hexId];
      if (!h) return false;

      // 1. Enemy Station (圓柱) in hex (Note: Enemy Trajectory stick does NOT trigger Intel!)
      const enemyStationHere = this.state.tfs.some(
        (e) => !e.offmap && !e.eliminated && !e.completed && e.side === opp && this.isStation(e) && e.hexes[0] === hexId
      );
      if (enemyStationHere) return true;

      // 2. Active Enemy Airbase in hex
      const hasKmtAir = (h.air || this.state.markers.tempAirbases.has(hexId)) && opp === "kmt";
      const redSoleCtrl = this.state.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "red" && this.isStation(t) && t.hexes[0] === hexId);
      if (hasKmtAir && !redSoleCtrl) return true;

      // 3. Enemy On-Board Scout (偵察兵), Militia, or Black Guerrilla force in hex
      if (this.getScoutSet(opp).has(hexId)) return true;
      if (tf.side === "red" && this.state.markers.militia.has(hexId)) return true;
      if (
        tf.side === "kmt" &&
        this.state.tfs.some((g) => !g.offmap && !g.eliminated && !g.completed && g.stick === "black" && g.hexes.includes(hexId))
      ) {
        return true;
      }

      // 4. Ferry guarded by militia on departure hex
      if (fromHex && FERRIES[edgeKey(fromHex, hexId)] && tf.side === "red" && this.state.markers.militia.has(fromHex)) {
        return true;
      }

      return false;
    }

    checkAndAttachIntel(tf, hexId, fromHex = null) {
      if (this.isStation(tf)) return false;
      if (this.doesHexTriggerIntelFor(tf, hexId, fromHex) && !tf.intelHexes.includes(hexId)) {
        tf.intelHexes.push(hexId);
        const opp = tf.side === "red" ? "kmt" : "red";
        this.log("情報觸發", opp, `<b>${tf.name}</b> 將木條鋪入敵方耳目警戒格 <b>${hexLabel(hexId)}</b>，該段木條自動附著<b>「情報」</b>標記！`);
        return true;
      }
      return false;
    }

    // -----------------------------------------------------------------
    // ACTION 1: TRAJECTORY (1. 行軍佈勢 — 選起終點先畫預覽虛線、按住拖動曲線改彎 ≤15 格、確認才鋪木條！)
    // -----------------------------------------------------------------
    beginMarch(tfId, preferredEnd = "auto") {
      if (this.state.activeTimeLapse || this.state.battle || this.state.pendingInitiative) {
        return { ok: false, msg: "請先完成當前結算步驟" };
      }
      const tf = this.getTF(tfId);
      if (!tf || tf.offmap || tf.eliminated || tf.completed) return { ok: false, msg: "此縱隊無法行動" };
      if (!this.isStation(tf) && tf.hexes.length >= 15) {
        return { ok: false, msg: "此縱隊已達 15 根木條上限！請先透過「2. 休整收攏」或行動時間推移拔除木條。" };
      }

      const activeEnd = !tf.isStation && tf.hexes.length >= 2 && preferredEnd === "start" ? "start" : "end";

      // Do NOT place wooden sticks prematurely! Keep board state clean until commitMarch().
      this.state.marchDraft = {
        tfId,
        origHexes: [...tf.hexes],
        origIsStation: tf.isStation,
        origIntel: [...tf.intelHexes],
        origContact: tf.contactHex,
        activeEnd,
        startExt: [],
        endExt: [],
        startWps: [],
        endWps: [],
        convertStationOnly: false,
      };
      this.emit();
      return { ok: true };
    }

    getMarchDraftPlannedHexes(draft = this.state && this.state.marchDraft) {
      if (!draft) return [];
      return [...draft.startExt].reverse().concat(draft.origHexes, draft.endExt);
    }

    findShortestLegalSegment(tf, fromHex, toHex, forbiddenSet = new Set(), maxSteps = 15, incomingFromHex = null) {
      if (!HEXES[fromHex] || !HEXES[toHex]) return { ok: false, reason: "無效的六角格座標" };
      if (fromHex === toHex) return { ok: true, hexes: [] };
      if (forbiddenSet.has(toHex)) return { ok: false, reason: "同一支縱隊在每個六角格最多只能放 1 根木條（不可重疊或交叉）" };

      const pFrom = HEXES[fromHex];
      const pTo = HEXES[toHex];
      const vx = pTo.x - pFrom.x;
      const vy = pTo.y - pFrom.y;
      const vLen = Math.hypot(vx, vy) || 1;
      const R = DATA.meta.rPx || 238.67;

      // Lexicographic Dijkstra: strictly minimizes hex step count first (steps * 10000),
      // then minimizes turn-angle zig-zags and geometric cross-track distance!
      const bestCost = new Map();
      const bestSteps = new Map();
      const parent = new Map();
      const queue = [{ hex: fromHex, steps: 0, cost: 0 }];
      bestCost.set(fromHex, 0);
      bestSteps.set(fromHex, 0);

      let lastBlockReason = "";

      while (queue.length > 0) {
        let bestIdx = 0;
        for (let i = 1; i < queue.length; i++) {
          if (queue[i].cost < queue[bestIdx].cost) bestIdx = i;
        }
        const cur = queue.splice(bestIdx, 1)[0];
        if (cur.cost > (bestCost.get(cur.hex) ?? Infinity) + 1e-6) continue;
        if (cur.hex === toHex) break;
        if (cur.steps >= 22) continue;

        const hCur = HEXES[cur.hex];
        if (!hCur) continue;
        const prevHid = cur.hex === fromHex ? incomingFromHex : parent.get(cur.hex);
        const hPrev = prevHid ? HEXES[prevHid] : null;

        for (const nb of hCur.nb) {
          if (nb !== toHex && forbiddenSet.has(nb)) continue;
          const leg = this.checkStepLegality(tf, cur.hex, nb);
          if (!leg.ok) {
            if (cur.steps === 0 && leg.reason) lastBlockReason = leg.reason;
            continue;
          }
          const hNb = HEXES[nb];
          if (!hNb) continue;
          const nextSteps = cur.steps + 1;
          const crossPx = Math.abs((hNb.x - pFrom.x) * vy - (hNb.y - pFrom.y) * vx) / vLen;
          const alongFrac = ((hNb.x - pFrom.x) * vx + (hNb.y - pFrom.y) * vy) / (vLen * vLen);
          const overshootPen = alongFrac < -0.05 || alongFrac > 1.05 ? 2.5 : 0;
          const riverPen = leg.unbridgedRiver ? 1.8 : leg.ferry ? 0.35 : 0;
          let turnPen = 0;
          if (hPrev) {
            const ix = hCur.x - hPrev.x;
            const iy = hCur.y - hPrev.y;
            const ox = hNb.x - hCur.x;
            const oy = hNb.y - hCur.y;
            const cosTurn = (ix * ox + iy * oy) / ((Math.hypot(ix, iy) || 1) * (Math.hypot(ox, oy) || 1));
            turnPen = (1 - cosTurn) * 2.6;
          }
          const stepGeo = (crossPx / R) * 3.2 + turnPen + overshootPen + riverPen;
          const nextCost = cur.cost + 10000 + stepGeo;

          if (nextCost + 1e-6 < (bestCost.get(nb) ?? Infinity)) {
            bestCost.set(nb, nextCost);
            bestSteps.set(nb, nextSteps);
            parent.set(nb, cur.hex);
            queue.push({ hex: nb, steps: nextSteps, cost: nextCost });
          }
        }
      }

      if (!bestSteps.has(toHex)) {
        return {
          ok: false,
          reason: lastBlockReason || "受大江或已焚毀／未奪船渡口阻隔，無合法路線可通往該格",
        };
      }

      const stepsNeeded = bestSteps.get(toHex);
      if (stepsNeeded > maxSteps) {
        return {
          ok: false,
          overLimit: true,
          stepsNeeded,
          reason: `超過每支縱隊 15 格木條上限（此路線需增加 ${stepsNeeded} 格，剩餘可用上限僅 ${maxSteps} 格）`,
        };
      }

      const rev = [];
      let walk = toHex;
      while (walk && walk !== fromHex) {
        rev.push(walk);
        walk = parent.get(walk);
      }
      rev.reverse();
      return { ok: true, hexes: rev };
    }

    routeThroughWaypoints(tf, anchor, waypoints, dest, baseForbidden, maxSteps, initialIncomingHex = null) {
      const cleanWps = [];
      for (const w of waypoints || []) {
        if (!w || w === anchor || w === dest) continue;
        if (cleanWps[cleanWps.length - 1] === w) continue;
        if (!cleanWps.includes(w)) cleanWps.push(w);
      }

      const used = new Set(baseForbidden);
      used.add(anchor);
      const fullExt = [];
      let cur = anchor;
      let prevBeforeCur = initialIncomingHex;
      let rem = maxSteps;
      const stops = [...cleanWps, dest];

      for (const stop of stops) {
        if (stop === cur) continue;
        if (used.has(stop)) {
          return { ok: false, reason: "同一支縱隊軌跡不可自我交叉或重疊繞圈" };
        }
        const seg = this.findShortestLegalSegment(tf, cur, stop, used, rem, prevBeforeCur);
        if (!seg.ok) return seg;
        for (const h of seg.hexes) {
          prevBeforeCur = cur;
          fullExt.push(h);
          used.add(h);
          cur = h;
        }
        rem -= seg.hexes.length;
      }

      return { ok: true, ext: fullExt, waypoints: cleanWps };
    }

    setMarchActiveEnd(endTag) {
      const draft = this.state.marchDraft;
      if (!draft) return { ok: false };
      draft.activeEnd = endTag === "start" ? "start" : "end";
      this.emit();
      return { ok: true, activeEnd: draft.activeEnd };
    }

    resetMarchPreview() {
      const draft = this.state.marchDraft;
      if (!draft) return { ok: false };
      draft.startExt = [];
      draft.endExt = [];
      draft.startWps = [];
      draft.endWps = [];
      draft.convertStationOnly = false;
      this.emit();
      return { ok: true };
    }

    setMarchStationInPlace() {
      const draft = this.state.marchDraft;
      if (!draft || !draft.origIsStation) return { ok: false };
      draft.startExt = [];
      draft.endExt = [];
      draft.startWps = [];
      draft.endWps = [];
      draft.convertStationOnly = true;
      return this.commitMarch();
    }

    beginMarchDragSession(side, grabHex) {
      const draft = this.state.marchDraft;
      if (!draft) return null;
      const useSide = side === "start" ? "start" : "end";
      const anchor = useSide === "start" ? draft.origHexes[0] : draft.origHexes[draft.origHexes.length - 1];
      const ext = useSide === "start" ? draft.startExt : draft.endExt;
      const wps = useSide === "start" ? draft.startWps : draft.endWps;

      if (grabHex === anchor) {
        return { side: useSide, mode: "fromOrigin", anchor, baseWps: [] };
      }
      const idx = ext.indexOf(grabHex);
      if (idx < 0) return null;
      if (idx === ext.length - 1) {
        return { side: useSide, mode: "tip", anchor, baseWps: [...wps] };
      }

      // Intermediate hex on preview curve -> create or move a bend waypoint while keeping dest fixed!
      const dest = ext[ext.length - 1];
      const existingWpIdx = wps.indexOf(grabHex);
      if (existingWpIdx >= 0) {
        return {
          side: useSide,
          mode: "bend",
          anchor,
          dest,
          baseWps: [...wps],
          wpSlot: existingWpIdx,
        };
      }

      let insertSlot = wps.length;
      for (let k = 0; k < wps.length; k++) {
        const pos = ext.indexOf(wps[k]);
        if (pos > idx) {
          insertSlot = k;
          break;
        }
      }
      const nextBaseWps = [...wps.slice(0, insertSlot), grabHex, ...wps.slice(insertSlot)];
      return {
        side: useSide,
        mode: "bend",
        anchor,
        dest,
        baseWps: nextBaseWps,
        wpSlot: insertSlot,
      };
    }

    dragMarchCurve(session, hoverHex) {
      const draft = this.state.marchDraft;
      if (!draft || !session || !HEXES[hoverHex]) return { ok: false };
      const tf = this.getTF(draft.tfId);
      const side = session.side;
      const anchor = side === "start" ? draft.origHexes[0] : draft.origHexes[draft.origHexes.length - 1];
      const otherExt = side === "start" ? draft.endExt : draft.startExt;
      const extKey = side === "start" ? "startExt" : "endExt";
      const wpsKey = side === "start" ? "startWps" : "endWps";
      const currExt = draft[extKey];
      const maxSteps = 15 - draft.origHexes.length - otherExt.length;
      const baseForbidden = new Set([...draft.origHexes, ...otherExt]);
      baseForbidden.delete(anchor);

      if (session.mode === "fromOrigin" || session.mode === "tip") {
        if (hoverHex === anchor) {
          draft[extKey] = [];
          draft[wpsKey] = [];
          draft.activeEnd = side;
          this.emit();
          return { ok: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
        }
        if (baseForbidden.has(hoverHex)) {
          return { ok: false, msg: "同一支縱隊軌跡不可與自身既有木條重疊" };
        }
        const existingIdx = currExt.indexOf(hoverHex);
        if (existingIdx >= 0 && existingIdx < currExt.length - 1) {
          const trimmed = currExt.slice(0, existingIdx + 1);
          draft[extKey] = trimmed;
          draft[wpsKey] = draft[wpsKey].filter((w) => trimmed.slice(0, -1).includes(w));
          draft.activeEnd = side;
          this.emit();
          return { ok: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
        }
        let res = this.routeThroughWaypoints(tf, anchor, session.baseWps || [], hoverHex, baseForbidden, maxSteps);
        if (!res.ok && (session.baseWps || []).length > 0 && !res.overLimit) {
          res = this.routeThroughWaypoints(tf, anchor, [], hoverHex, baseForbidden, maxSteps);
        }
        if (!res.ok) {
          return { ok: false, overLimit: Boolean(res.overLimit), msg: res.reason };
        }
        draft[extKey] = res.ext;
        draft[wpsKey] = res.waypoints;
        draft.activeEnd = side;
        this.emit();
        return { ok: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
      }

      // Bend mode: reshape intermediate curve through hoverHex while keeping destination fixed!
      const dest = session.dest;
      if (!dest) return { ok: false };
      if (baseForbidden.has(hoverHex)) {
        return { ok: false, msg: "同一支縱隊軌跡不可重疊或自我交叉" };
      }

      const candWps = [...session.baseWps];
      if (hoverHex === anchor || hoverHex === dest) {
        candWps.splice(session.wpSlot, 1);
      } else {
        const dupIdx = candWps.indexOf(hoverHex);
        if (dupIdx >= 0 && dupIdx !== session.wpSlot) {
          const lo = Math.min(dupIdx, session.wpSlot);
          const hi = Math.max(dupIdx, session.wpSlot);
          candWps.splice(lo, hi - lo + 1, hoverHex);
          session.baseWps = [...candWps];
          session.wpSlot = lo;
        } else {
          candWps[session.wpSlot] = hoverHex;
        }
      }

      let res = this.routeThroughWaypoints(tf, anchor, candWps, dest, baseForbidden, maxSteps);
      if (!res.ok && candWps.length > 1 && hoverHex !== anchor && hoverHex !== dest) {
        // Fallback to single active bend waypoint if multiple old waypoints together would self-block or exceed 15
        res = this.routeThroughWaypoints(tf, anchor, [hoverHex], dest, baseForbidden, maxSteps);
      }
      if (!res.ok) {
        return { ok: false, overLimit: Boolean(res.overLimit), msg: res.reason };
      }
      draft[extKey] = res.ext;
      draft[wpsKey] = res.waypoints;
      draft.activeEnd = side;
      this.emit();
      return { ok: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
    }

    setMarchTargetHex(toHex, preferredEnd = null) {
      const draft = this.state.marchDraft;
      if (!draft) return { ok: false, msg: "尚未開始鋪設軌跡" };
      if (!HEXES[toHex]) return { ok: false, msg: "無效的六角格" };
      const tf = this.getTF(draft.tfId);

      const origA = draft.origHexes[0];
      const origB = draft.origHexes[draft.origHexes.length - 1];

      // 1. Clicking origin endpoint(s): switch active extension side (or toggle on single-hex Station after drawing 1st side!)
      if (draft.origHexes.length >= 2) {
        if (toHex === origA) {
          if (draft.activeEnd !== "start") {
            draft.activeEnd = "start";
            this.emit();
            return { ok: true, switchedEnd: "start", sticks: this.getMarchDraftPlannedHexes(draft).length };
          }
          if (draft.startExt.length > 0) {
            draft.startExt = [];
            draft.startWps = [];
            this.emit();
            return { ok: true, trimmed: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
          }
          return { ok: true, switchedEnd: "start", sticks: this.getMarchDraftPlannedHexes(draft).length };
        }
        if (toHex === origB) {
          if (draft.activeEnd !== "end") {
            draft.activeEnd = "end";
            this.emit();
            return { ok: true, switchedEnd: "end", sticks: this.getMarchDraftPlannedHexes(draft).length };
          }
          if (draft.endExt.length > 0) {
            draft.endExt = [];
            draft.endWps = [];
            this.emit();
            return { ok: true, trimmed: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
          }
          return { ok: true, switchedEnd: "end", sticks: this.getMarchDraftPlannedHexes(draft).length };
        }
        if (draft.origHexes.includes(toHex)) {
          return { ok: false, msg: "此格已有本縱隊木條，請先點選軌跡任一端點作為起點，再點選目標終點格" };
        }
      } else if (toHex === origA) {
        // Single-hex origin (Station or 1-stick Trajectory): if one side already has a preview curve, tapping origin switches to extend the opposite end!
        if (draft.activeEnd === "end" && draft.endExt.length > 0) {
          draft.activeEnd = "start";
          this.emit();
          return { ok: true, switchedEnd: "start", sticks: this.getMarchDraftPlannedHexes(draft).length };
        }
        if (draft.activeEnd === "start" && draft.startExt.length === 0 && draft.endExt.length > 0) {
          draft.activeEnd = "end";
          this.emit();
          return { ok: true, switchedEnd: "end", sticks: this.getMarchDraftPlannedHexes(draft).length };
        }
        if (draft.activeEnd === "start" && draft.startExt.length > 0) {
          draft.startExt = [];
          draft.startWps = [];
          this.emit();
          return { ok: true, trimmed: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
        }
        return { ok: true, noop: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
      }

      // 2. Clicking a hex already on endExt or startExt: focus that end or trim back to clicked hex
      const endIdx = draft.endExt.indexOf(toHex);
      if (endIdx >= 0) {
        draft.activeEnd = "end";
        if (endIdx < draft.endExt.length - 1) {
          draft.endExt = draft.endExt.slice(0, endIdx + 1);
          draft.endWps = draft.endWps.filter((w) => draft.endExt.slice(0, -1).includes(w));
        }
        this.emit();
        return { ok: true, trimmed: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
      }
      const startIdx = draft.startExt.indexOf(toHex);
      if (startIdx >= 0) {
        draft.activeEnd = "start";
        if (startIdx < draft.startExt.length - 1) {
          draft.startExt = draft.startExt.slice(0, startIdx + 1);
          draft.startWps = draft.startWps.filter((w) => draft.startExt.slice(0, -1).includes(w));
        }
        this.emit();
        return { ok: true, trimmed: true, sticks: this.getMarchDraftPlannedHexes(draft).length };
      }

      // 3. Determine which end to extend from
      let side = draft.activeEnd;
      if (preferredEnd === "start" || preferredEnd === "end") {
        side = preferredEnd;
      } else if (preferredEnd === "auto") {
        const tipB = draft.endExt.length > 0 ? draft.endExt[draft.endExt.length - 1] : origB;
        const tipA = draft.startExt.length > 0 ? draft.startExt[draft.startExt.length - 1] : origA;
        const legB = this.checkStepLegality(tf, tipB, toHex);
        const legA = (draft.origHexes.length >= 2 || draft.endExt.length > 0) ? this.checkStepLegality(tf, tipA, toHex) : { ok: false };
        if (!legB.ok && legA.ok) side = "start";
        else if (legB.ok) side = "end";
      }

      const tryPlanSide = (trySide) => {
        const anchor = trySide === "start" ? origA : origB;
        const extKey = trySide === "start" ? "startExt" : "endExt";
        const wpsKey = trySide === "start" ? "startWps" : "endWps";
        const currExt = draft[extKey];
        const currWps = draft[wpsKey];
        const otherExt = trySide === "start" ? draft.endExt : draft.startExt;
        const maxSteps = 15 - draft.origHexes.length - otherExt.length;
        if (maxSteps <= 0) {
          return { ok: false, overLimit: true, msg: "已達每支縱隊 15 根木條上限！" };
        }
        const baseForbidden = new Set([...draft.origHexes, ...otherExt]);
        baseForbidden.delete(anchor);

        // If clicking a direct 1-step legal neighbor of the current preview tip, extend smoothly while preserving bends!
        if (currExt.length > 0) {
          const tip = currExt[currExt.length - 1];
          if (
            currExt.length + 1 <= maxSteps &&
            !baseForbidden.has(toHex) &&
            !currExt.includes(toHex) &&
            this.checkStepLegality(tf, tip, toHex).ok
          ) {
            const nextWps = currWps.length > 0 && !currWps.includes(tip) ? [...currWps, tip] : [...currWps];
            return { ok: true, side: trySide, ext: [...currExt, toHex], wps: nextWps };
          }
        }

        let res = this.routeThroughWaypoints(tf, anchor, currWps, toHex, baseForbidden, maxSteps);
        if (!res.ok && currWps.length > 0) {
          res = this.routeThroughWaypoints(tf, anchor, [], toHex, baseForbidden, maxSteps);
        }
        if (!res.ok) {
          return { ok: false, overLimit: Boolean(res.overLimit), msg: res.reason };
        }
        return { ok: true, side: trySide, ext: res.ext, wps: res.waypoints };
      };

      let planned = tryPlanSide(side);
      // Smart fallback ONLY when neither side has an extension yet on a multi-stick trajectory and activeEnd was blocked
      if (!planned.ok && !planned.overLimit && draft.origHexes.length >= 2 && draft.startExt.length === 0 && draft.endExt.length === 0) {
        const altSide = side === "end" ? "start" : "end";
        const altPlan = tryPlanSide(altSide);
        if (altPlan.ok) planned = altPlan;
      }

      if (!planned.ok) {
        return { ok: false, overLimit: Boolean(planned.overLimit), msg: planned.msg || "無法鋪設至該格" };
      }

      const extKey = planned.side === "start" ? "startExt" : "endExt";
      const wpsKey = planned.side === "start" ? "startWps" : "endWps";
      draft[extKey] = planned.ext;
      draft[wpsKey] = planned.wps;
      draft.activeEnd = planned.side;
      this.emit();
      return { ok: true, side: planned.side, sticks: this.getMarchDraftPlannedHexes(draft).length };
    }

    getLegalTrajectoryExtensions(tf) {
      const draft = this.state.marchDraft;
      const plannedHexes =
        draft && draft.tfId === (tf && tf.id)
          ? this.getMarchDraftPlannedHexes(draft)
          : tf && !this.isStation(tf)
          ? tf.hexes
          : tf
          ? [...tf.hexes]
          : [];
      if (!tf || plannedHexes.length >= 15 || plannedHexes.length === 0) return [];
      const occupied = new Set(plannedHexes);
      const out = [];
      const seen = new Set();

      const addFromEnd = (fromHex, endTag) => {
        const h = HEXES[fromHex];
        if (!h) return;
        for (const nb of h.nb) {
          if (occupied.has(nb)) continue;
          const leg = this.checkStepLegality(tf, fromHex, nb);
          if (!leg.ok) continue;
          const key = `${nb}:${endTag}`;
          if (!seen.has(key)) {
            seen.add(key);
            out.push({ hexId: nb, fromHex, end: endTag, ferry: leg.ferry || null });
          }
        }
      };

      if (plannedHexes.length === 1) {
        addFromEnd(plannedHexes[0], "end");
      } else {
        addFromEnd(plannedHexes[plannedHexes.length - 1], "end");
        addFromEnd(plannedHexes[0], "start");
      }
      return out;
    }

    stepMarch(toHex, preferredEnd = "auto") {
      return this.setMarchTargetHex(toHex, preferredEnd);
    }

    undoMarchStep() {
      const draft = this.state.marchDraft;
      if (!draft) return;
      this.resetMarchPreview();
    }

    cancelMarch() {
      const draft = this.state.marchDraft;
      if (!draft) return;
      const tf = this.getTF(draft.tfId);
      if (tf) {
        tf.hexes = [...draft.origHexes];
        tf.isStation = draft.origIsStation;
        tf.intelHexes = [...draft.origIntel];
        tf.contactHex = draft.origContact;
      }
      this.state.marchDraft = null;
      this.emit();
    }

    _resolveMarchStepSideEffects(tf, toHex, fromHex) {
      this.checkAndAttachIntel(tf, toHex, fromHex);
      if (this.state.scenarioNum === 8 && tf.side === "red" && toHex === "0808" && this.state.markers.militia.has("0808")) {
        this.state.markers.militia.delete("0808");
        const modZ = tf.stick === "black" || tf.leaders.includes("陳賡") ? -2 : 0;
        const rawZ = d6();
        const rz = Math.max(1, rawZ + modZ);
        const zHtml = this.recordDiceRoll({
          label: "昭通民團檢定",
          side: "red",
          dice: [{ color: "red", value: rawZ }],
          modText: modZ ? `${modZ}` : "",
          totalText: `${rz}`,
          outcomeText: rz <= 2 ? "閉門不出、直接清除民團" : rz <= 4 ? "冷槍襲擾、附著情報" : "團練阻擊檢定",
        });
        if (rz <= 2) {
          this.log("昭通開路", "red", `昭通城防閉門不出（${zHtml}${modZ ? ` ${modZ}` : ""} ＝ <b>${rz}</b>），直接清除民團封鎖！`);
        } else if (rz <= 4) {
          if (!tf.intelHexes.includes("0808")) tf.intelHexes.push("0808");
          this.log("昭通襲擾", "kmt", `滇東北保安團冷槍襲擾（${zHtml}${modZ ? ` ${modZ}` : ""} ＝ <b>${rz}</b>），清除民團但附著「情報」！`);
        } else {
          const hitRaw = d6();
          const hitHtml = this.recordDiceRoll({
            label: "昭通阻擊戰損",
            side: "kmt",
            dice: [{ color: "blue", value: hitRaw }],
            totalText: `${hitRaw}`,
            outcomeText: hitRaw >= 5 ? "紅方損 1 顆木塊" : "改掛接觸標記",
          });
          if (hitRaw >= 5) {
            this.log("昭通阻擊", "kmt", `昭通彝漢團練阻擊（${hitHtml} ≥ 5），造成紅方戰損！`);
            this.loseCubes(tf, 1, "昭通彝漢團練阻擊");
          } else {
            tf.contactHex = "0808";
            this.log("昭通阻擊", "kmt", `昭通彝漢團練阻擊（${hitHtml} &lt; 5），改為掛上「接觸」標記！`);
          }
        }
      }
    }

    commitMarch() {
      const draft = this.state.marchDraft;
      if (!draft) return { ok: false };
      const tf = this.getTF(draft.tfId);
      const extTotal = draft.startExt.length + draft.endExt.length;
      if (extTotal <= 0 && !draft.convertStationOnly) {
        return { ok: false, msg: "請先點選地圖上的【終點格】畫出預覽虛線（可按住虛線拖動改彎），再點擊確認鋪設木條！" };
      }

      const plannedHexes = this.getMarchDraftPlannedHexes(draft);
      if (plannedHexes.length > 15) {
        return { ok: false, msg: `軌跡總長（${plannedHexes.length} 格）不可超過 15 根木條上限！` };
      }
      if (new Set(plannedHexes).size !== plannedHexes.length) {
        return { ok: false, msg: "同一支縱隊在每個六角格最多只能放 1 根木條！" };
      }

      // Apply the confirmed route & lay physical wooden sticks all at once!
      tf.hexes = [...draft.origHexes];
      tf.isStation = draft.origIsStation;
      tf.intelHexes = [...draft.origIntel];
      tf.contactHex = draft.origContact;

      if (draft.origIsStation) {
        tf.isStation = false;
        this.checkAndAttachIntel(tf, tf.hexes[0], null);
      }

      for (const toHex of draft.endExt) {
        const fromHex = tf.hexes[tf.hexes.length - 1];
        const leg = this.checkStepLegality(tf, fromHex, toHex);
        if (!leg.ok) {
          this.cancelMarch();
          return { ok: false, msg: leg.reason || "路線含不合法跨河段" };
        }
        tf.hexes.push(toHex);
        this._resolveMarchStepSideEffects(tf, toHex, fromHex);
      }

      for (const toHex of draft.startExt) {
        const fromHex = tf.hexes[0];
        const leg = this.checkStepLegality(tf, fromHex, toHex);
        if (!leg.ok) {
          this.cancelMarch();
          return { ok: false, msg: leg.reason || "路線含不合法跨河段" };
        }
        tf.hexes.unshift(toHex);
        this._resolveMarchStepSideEffects(tf, toHex, fromHex);
      }

      this.state.marchDraft = null;
      this.state.plottedOrder = [...(this.state.plottedOrder || []).filter((id) => id !== tf.id), tf.id];
      this.state.actionCount++;
      const endDesc =
        tf.hexes.length === 1
          ? `於 <b>${hexLabel(tf.hexes[0])}</b> 轉為 <b>1 根木條軌跡</b>`
          : `兩端位於 <b>${hexLabel(tf.hexes[0])} ↔ ${hexLabel(tf.hexes[tf.hexes.length - 1])}</b>（共 <b>${tf.hexes.length} / 15</b> 根木條）`;
      this.log("行軍佈勢", tf.side, `<b>${tf.name}</b> 鋪設情報軌跡：${endDesc}，<b>保留主動權</b>。`);
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true, sticks: tf.hexes.length };
    }

    // -----------------------------------------------------------------
    // TIME LAPSE (時間推移 ＝ 花費 MP 雙端拔除木條；跨河改擲純 1d6 為 MP！)
    // -----------------------------------------------------------------
    enqueueTimeLapse(items, afterSpec) {
      // items: [{ tfId, launchHex, reasonLabel, aiRefHex }]
      const valid = items.filter((it) => {
        const tf = this.getTF(it.tfId);
        return tf && !tf.offmap && !tf.eliminated && !tf.completed && !this.isStation(tf) && tf.hexes.length >= 1;
      });
      this.state.timeLapseQueue = valid;
      this.state.afterTimeLapse = afterSpec || { kind: "NONE" };
      this.advanceTimeLapseQueue();
    }

    advanceTimeLapseQueue() {
      const st = this.state;
      if (!st) return;
      while (st.timeLapseQueue.length > 0) {
        const next = st.timeLapseQueue.shift();
        const tf = this.getTF(next.tfId);
        if (!tf || tf.offmap || tf.eliminated || tf.completed || this.isStation(tf)) continue;

        const isHumanControlled = !this.isAutoMode() && (st.mode === "hotseat" || tf.side === st.playerSide);
        if (!isHumanControlled) {
          this.autoResolveTimeLapse(tf, next.reasonLabel || "時間推移", next.aiRefHex || null, next.launchHex || null);
          continue;
        }

        // Start interactive Time Lapse for human player!
        this.beginInteractiveTimeLapse(tf, next.reasonLabel || "時間推移", next.launchHex || null);
        return;
      }

      // Queue finished -> execute post-Time-Lapse conclusion!
      st.activeTimeLapse = null;
      const after = st.afterTimeLapse || { kind: "NONE" };
      st.afterTimeLapse = null;

      if (after.kind === "IC") {
        this.handoverInitiative(after.reason || "行動結束移交主動權");
      } else if (after.kind === "SI") {
        this.promptInitiative("SI", after.reason || "行動結尾：奪取主動權");
      } else if (after.kind === "VforI") {
        this.promptInitiative("VforI", after.reason || "行動結尾：爭奪主動權");
      }
      this.checkScenarioTriggers();
      this.emit();
    }

    beginInteractiveTimeLapse(tf, reasonLabel = "時間推移", launchHex = null) {
      const spanning = this.isRiverSpanning(tf);
      const bridged = this.hasBridgeCrossing(tf);
      let mp = 0;
      let dieRolled = null;

      if (spanning) {
        let die = d6();
        let zhuChanged = false;
        if (this.state.scenarioNum === 0 && tf.side === "red") {
          die = Math.max(5, die); // Tutorial Step 5 safeguard: roll 5-6 MP to pull 4-5 sticks off R4's unbridged Chishui tail!
        }
        if (this.state.activeBuffs.dieTo6 && tf.side === this.state.playerSide) {
          die = 6;
          zhuChanged = true;
          this.state.activeBuffs.dieTo6 = false;
        }
        const dongBonus =
          this.state.scenarioNum === 7 &&
          tf.side === "red" &&
          this.state.tfs.some((o) => !o.offmap && !o.eliminated && o.leaders.includes("董振堂") && o.hexes.some((h) => tf.hexes.includes(h)))
            ? 1
            : 0;
        const debuff = tf.riverDebuff || 0;
        tf.riverDebuff = 0;
        const floodPen = this.state.weather && this.state.weather.riverFlood ? -1 : 0;
        if (floodPen) this.state.weather.riverFlood = false;
        dieRolled = die;
        mp = Math.max(floodPen ? 1 : 0, die + dongBonus + debuff + floodPen);
        const rColor = tf.side === "red" ? "red" : "blue";
        const rDiceHtml = this.recordDiceRoll({
          label: `${tf.name}無橋跨河骰`,
          side: tf.side,
          dice: [{ color: rColor, value: die, tag: zhuChanged ? "改6" : "" }],
          modText: `${dongBonus ? "＋董振堂1" : ""}${debuff ? `拆橋${debuff}` : ""}${floodPen ? "山洪－1" : ""}`,
          totalText: `${fmtMP(mp)} 點移動力`,
          outcomeText: `獲得 ${fmtMP(mp)} 點移除木條`,
        });
        this.log(
          reasonLabel,
          tf.side,
          `<b>${tf.name}</b> 軌跡涉過<b>無橋赤水河段</b>，擲無橋跨河骰 ${rDiceHtml}${
            dongBonus ? "（董振堂掩護＋1）" : ""
          }${debuff ? `（拆橋干擾 ${debuff}）` : ""}${floodPen ? "（🌊 山洪暴漲 －1）" : ""} ➔ 本次可用 <b>${fmtMP(mp)} 點移動力</b> 移除木條！`
        );
      } else {
        const debuff = bridged ? tf.riverDebuff || 0 : 0;
        if (bridged) tf.riverDebuff = 0;
        mp = Math.max(0, this.getTimeLapseMP(tf) + debuff);
        this.log(
          reasonLabel,
          tf.side,
          `<b>${tf.name}</b>（${tf.cubes} 顆木塊）${
            bridged ? "經由橋／渡口跨江河免擲骰" : "未涉無橋河段"
          }${debuff ? `（拆橋干擾${debuff}）` : ""} ➔ 獲得固定 <b>${fmtMP(mp)} 點移動力</b> 移除木條！`
        );
      }

      const tl = {
        tfId: tf.id,
        mpLeft: mp,
        initialMp: mp,
        spanning,
        dieRolled,
        launchHex,
        removedHexes: [],
        intelRemovedCount: 0,
        awaitingStationPick: false,
        reasonLabel,
      };
      this.state.activeTimeLapse = tl;

      // Check if 0 ends are affordable right at start (e.g., rolled 1 MP and both ends are 2 MP uphill!)
      const ends = this.getRemovableEnds(tl);
      if (ends.length === 0) {
        this.log(
          "移除受阻",
          tf.side,
          `<b>${tf.name}</b> 可用 <b>${tl.mpLeft} 點移動力</b> 不足以支付兩端山路移除消耗（或受情報標記阻擋），本次移除 <b>0</b> 根木條！`
        );
        this.finishCurrentInteractiveTimeLapse();
        return;
      }
      this.emit();
    }

    boostRiverTimeLapseTo6(leaderName) {
      const tl = this.state.activeTimeLapse;
      if (!tl || !tl.spanning || tl.removedHexes.length > 0) return { ok: false, msg: "僅限跨河移除軌跡尚未拔除木條前使用" };
      const tf = this.getTF(tl.tfId);
      if (!tf) return { ok: false };
      if (leaderName === "林彪" && tf.leaders.includes("林彪") && this.state.leaderUses["林彪"] > 0) {
        this.state.leaderUses["林彪"]--;
        tl.mpLeft = 6;
        tl.initialMp = 6;
        tl.dieRolled = 6;
        this.log("特技", tf.side, `<b>林彪【神速先鋒】</b>發動！${tf.name}本次跨河移除軌跡直接獲得 <b>6 點</b>！`);
        this.emit();
        return { ok: true };
      }
      if (leaderName === "朱德" && this.canUseSkill(tf.side, "朱德")) {
        this.state.leaderUses["朱德"]--;
        tl.mpLeft = 6;
        tl.initialMp = 6;
        tl.dieRolled = 6;
        this.log("特技", tf.side, `<b>朱德【總座督戰】</b>發動！將跨河移除骰改為 <b>6 點</b>！`);
        this.emit();
        return { ok: true };
      }
      return { ok: false, msg: "無法使用該特技" };
    }

    getRemovableEnds(tl = this.state.activeTimeLapse) {
      if (!tl || tl.awaitingStationPick) return [];
      const tf = this.getTF(tl.tfId);
      if (!tf || tf.hexes.length === 0 || tl.mpLeft <= 1e-6) return [];

      const baseMp = this.getTimeLapseMP(tf);
      const intelCap = baseMp <= 3 ? 1 : 2;
      if (tl.intelRemovedCount >= 1 && tl.removedHexes.length >= intelCap) {
        return [];
      }

      const candidates = [];
      if (tf.hexes.length === 1) {
        candidates.push({ end: "only", hexId: tf.hexes[0], nextHexId: null });
      } else {
        candidates.push({ end: "start", hexId: tf.hexes[0], nextHexId: tf.hexes[1] });
        candidates.push({ end: "end", hexId: tf.hexes[tf.hexes.length - 1], nextHexId: tf.hexes[tf.hexes.length - 2] });
      }

      const legal = [];
      for (const c of candidates) {
        // Launch point must be removed last
        if (tl.launchHex && tf.hexes.length > 1 && c.hexId === tl.launchHex) continue;
        const cost = this.getRemovalStepCost(tf, c.hexId, c.nextHexId);
        if (tl.mpLeft + 1e-6 < cost) continue;
        const hasIntel = tf.intelHexes.includes(c.hexId);
        if (hasIntel) {
          // Can only invoke Intel Limit if 0 intel removed so far AND total removed won't exceed intelCap!
          if (tl.intelRemovedCount >= 1) continue;
          if (tl.removedHexes.length + 1 > intelCap) continue;
        }
        legal.push({
          ...c,
          cost,
          reason: this.getRemovalStepReason(tf, c.hexId, c.nextHexId),
          hasIntel,
          invokesIntelLimit: hasIntel,
        });
      }
      return legal;
    }

    canStopTimeLapseVoluntarily(tl = this.state.activeTimeLapse) {
      if (!tl || tl.awaitingStationPick) return false;
      const ends = this.getRemovableEnds(tl);
      if (ends.length === 0) return true;
      // Per Atlantic Chase p. 19-20: removing non-Intel sticks is mandatory; invoking Intel Limit is optional!
      return ends.every((e) => e.hasIntel);
    }

    removeTimeLapseStick(hexId) {
      const tl = this.state.activeTimeLapse;
      if (!tl || tl.awaitingStationPick) return { ok: false, msg: "目前非拔除木條階段" };
      const tf = this.getTF(tl.tfId);
      const ends = this.getRemovableEnds(tl);
      const picked = ends.find((e) => e.hexId === hexId);
      if (!picked) {
        return { ok: false, msg: "請點選軌跡兩端標示可拔除的高亮木條格" };
      }

      tl.mpLeft = roundHalf(tl.mpLeft - picked.cost);
      if (picked.end === "start" || picked.end === "only") {
        tf.hexes.shift();
      } else {
        tf.hexes.pop();
      }
      tl.removedHexes.push(hexId);

      if (picked.hasIntel) {
        tf.intelHexes = tf.intelHexes.filter((h) => h !== hexId);
        tl.intelRemovedCount += 1;
      }

      // If all sticks have been removed (0 sticks left!), transform to Station in ANY just-removed hex!
      if (tf.hexes.length === 0) {
        const forcedHex = tl.launchHex || (tl.removedHexes.length === 1 ? tl.removedHexes[0] : null);
        if (forcedHex) {
          this.placeStationFromTimeLapse(tf, tl, forcedHex);
          return { ok: true, finished: true };
        }
        tl.awaitingStationPick = true;
        this.emit();
        return { ok: true, awaitingStationPick: true };
      }

      if (tf.contactHex === hexId && !tf.hexes.includes(hexId)) {
        tf.contactHex = null;
      }

      // Check if further removals are possible
      const nextEnds = this.getRemovableEnds(tl);
      if (nextEnds.length === 0) {
        this.finishCurrentInteractiveTimeLapse();
        return { ok: true, finished: true };
      }

      this.emit();
      return { ok: true, mpLeft: tl.mpLeft };
    }

    pickTimeLapseStationHex(hexId) {
      const tl = this.state.activeTimeLapse;
      if (!tl || !tl.awaitingStationPick) return { ok: false };
      if (!tl.removedHexes.includes(hexId)) {
        return { ok: false, msg: "收束點（圓柱）必須放在本次時間推移剛剛移除木條的格子之一！" };
      }
      const tf = this.getTF(tl.tfId);
      this.placeStationFromTimeLapse(tf, tl, hexId);
      return { ok: true, finished: true };
    }

    placeStationFromTimeLapse(tf, tl, stationHex) {
      tf.hexes = [stationHex];
      tf.isStation = true;
      tf.intelHexes = [];
      if (tf.contactHex && tf.contactHex !== stationHex) {
        tf.contactHex = null;
      }
      this.log(
        tl.reasonLabel,
        tf.side,
        `<b>${tf.name}</b> 全數拔除 ${tl.removedHexes.length} 根木條，於 <b>${hexLabel(stationHex)}</b> 放上<b>收束點（圓柱）</b>！`
      );
      this.onStationEstablishedAt(tf.side, stationHex);
      this.applySc08HighAltitudeCheck(tf, tl.reasonLabel);
      this.advanceTimeLapseQueue();
    }

    stopTimeLapseVoluntarily() {
      const tl = this.state.activeTimeLapse;
      if (!tl) return { ok: false };
      if (!this.canStopTimeLapseVoluntarily(tl)) {
        return { ok: false, msg: "尚有未附情報且剩餘移動力 足夠支付的端點木條，依時間推移規則須繼續拔除！" };
      }
      this.finishCurrentInteractiveTimeLapse();
      return { ok: true };
    }

    autoFinishTimeLapse(preferEnd = "start") {
      const tl = this.state.activeTimeLapse;
      if (!tl) return { ok: false };
      const tf = this.getTF(tl.tfId);
      let guard = 0;
      while (this.state.activeTimeLapse === tl && !tl.awaitingStationPick && guard++ < 25) {
        const ends = this.getRemovableEnds(tl);
        const nonIntel = ends.filter((e) => !e.hasIntel);
        const pool = nonIntel.length > 0 ? nonIntel : ends;
        if (pool.length === 0) break;
        const chosen = pool.find((e) => e.end === preferEnd) || pool[0];
        this.removeTimeLapseStick(chosen.hexId);
      }
      if (this.state.activeTimeLapse === tl && tl.awaitingStationPick) {
        const lastRemoved = tl.removedHexes[tl.removedHexes.length - 1];
        this.pickTimeLapseStationHex(lastRemoved);
      } else if (this.state.activeTimeLapse === tl && this.canStopTimeLapseVoluntarily(tl)) {
        this.finishCurrentInteractiveTimeLapse();
      }
      return { ok: true, tfId: tf ? tf.id : null };
    }

    finishCurrentInteractiveTimeLapse() {
      const tl = this.state.activeTimeLapse;
      if (!tl) return;
      const tf = this.getTF(tl.tfId);
      if (tf && !this.isStation(tf)) {
        this.log(
          tl.reasonLabel,
          tf.side,
          `<b>${tf.name}</b> 時間推移完畢：共拔除 <b>${tl.removedHexes.length}</b> 根木條，場上剩餘 <b>${tf.hexes.length}</b> 根木條（${hexLabel(
            tf.hexes[0]
          )} ↔ ${hexLabel(tf.hexes[tf.hexes.length - 1])}）。`
        );
        this.applySc08HighAltitudeCheck(tf, tl.reasonLabel);
      }
      this.advanceTimeLapseQueue();
    }

    applySc08HighAltitudeCheck(tf, reasonLabel) {
      if (
        reasonLabel.includes("休整") &&
        this.state.scenarioNum === 8 &&
        tf.side === "red" &&
        tf.hexes.every((hid) => HEXES[hid].lv >= 6 && !HEXES[hid].city)
      ) {
        const coldDie = d6();
        const coldHtml = this.recordDiceRoll({
          label: "高寒缺氧檢定",
          side: "red",
          dice: [{ color: "red", value: coldDie }],
          totalText: `${coldDie}`,
          outcomeText: coldDie === 1 ? "觸發高寒減損" : "安然度過高寒夜",
        });
        if (coldDie === 1) {
          if (tf.evasive > 0) {
            tf.evasive = 0;
            this.log("高寒缺氧", "red", `${tf.name} 於 6 級高寒野地休整擲出 ${coldHtml}，失去 1 枚迴避機動標記！`);
          } else {
            this.state.tally += 1;
            this.log("高寒缺氧", "red", `${tf.name} 於 6 級高寒野地休整擲出 ${coldHtml}，主動權失敗計數 ＋1！`);
          }
        }
      }
    }

    autoResolveTimeLapse(tf, reasonLabel = "電腦時間推移", keepNearHex = null, launchHex = null) {
      if (!tf || this.isStation(tf) || tf.hexes.length === 0) return;
      const spanning = this.isRiverSpanning(tf);
      const bridged = this.hasBridgeCrossing(tf);
      const baseMp = this.getTimeLapseMP(tf);
      const intelCap = baseMp <= 3 ? 1 : 2;
      const debuff = spanning || bridged ? tf.riverDebuff || 0 : 0;
      if (spanning || bridged) tf.riverDebuff = 0;
      let mp = 0;
      let rollNote = "";
      if (spanning) {
        const rDie = d6();
        const floodPen = this.state.weather && this.state.weather.riverFlood ? -1 : 0;
        if (floodPen) this.state.weather.riverFlood = false;
        mp = Math.max(floodPen ? 1 : 0, rDie + debuff + floodPen);
        const rColor = tf.side === "red" ? "red" : "blue";
        const rHtml = this.recordDiceRoll({
          label: `${tf.name}無橋跨河骰`,
          side: tf.side,
          dice: [{ color: rColor, value: rDie }],
          modText: `${debuff ? `拆橋${debuff}` : ""}${floodPen ? "山洪－1" : ""}`,
          totalText: `${fmtMP(mp)} 點移動力`,
          outcomeText: `可用 ${fmtMP(mp)} 點拔除木條`,
        });
        rollNote = `【無橋跨河 ${rHtml}${debuff ? ` ${debuff}` : ""}${floodPen ? " 山洪－1" : ""} ➔ ${fmtMP(mp)} 點】`;
      } else {
        mp = Math.max(0, baseMp + debuff);
        rollNote = `【${bridged ? "過橋免擲骰・" : ""}固定 ${fmtMP(mp)} 點】`;
      }

      const removed = [];
      let intelRemoved = 0;

      while (tf.hexes.length > 0 && mp > 1e-6) {
        if (intelRemoved >= 1 && removed.length >= intelCap) break;
        const cands =
          tf.hexes.length === 1
            ? [{ end: "only", hexId: tf.hexes[0], nextHexId: null }]
            : [
                { end: "start", hexId: tf.hexes[0], nextHexId: tf.hexes[1] },
                { end: "end", hexId: tf.hexes[tf.hexes.length - 1], nextHexId: tf.hexes[tf.hexes.length - 2] },
              ];
        const legal = cands
          .filter((c) => !(launchHex && tf.hexes.length > 1 && c.hexId === launchHex))
          .map((c) => ({
            ...c,
            cost: this.getRemovalStepCost(tf, c.hexId, c.nextHexId),
            hasIntel: tf.intelHexes.includes(c.hexId),
          }))
          .filter((c) => c.cost <= mp + 1e-6 && (!c.hasIntel || (intelRemoved === 0 && removed.length + 1 <= intelCap)));

        if (legal.length === 0) break;
        // Prefer removing the end FURTHEST from keepNearHex so AI closes in on its objective!
        legal.sort((a, b) => {
          if (keepNearHex) {
            const da = bfsDistance(a.hexId, keepNearHex).dist;
            const db = bfsDistance(b.hexId, keepNearHex).dist;
            if (da !== db) return db - da; // higher distance removed first!
          }
          return (a.hasIntel ? 0 : 1) - (b.hasIntel ? 0 : 1);
        });

        const pick = legal[0];
        mp = roundHalf(mp - pick.cost);
        if (pick.end === "start" || pick.end === "only") tf.hexes.shift();
        else tf.hexes.pop();
        removed.push(pick.hexId);
        if (pick.hasIntel) {
          tf.intelHexes = tf.intelHexes.filter((h) => h !== pick.hexId);
          intelRemoved++;
        }
      }

      if (tf.hexes.length === 0) {
        let bestStation = launchHex || removed[removed.length - 1];
        if (!launchHex && keepNearHex && removed.length > 1) {
          bestStation = [...removed].sort((a, b) => bfsDistance(a, keepNearHex).dist - bfsDistance(b, keepNearHex).dist)[0];
        }
        tf.hexes = [bestStation];
        tf.isStation = true;
        tf.intelHexes = [];
        if (tf.contactHex && tf.contactHex !== bestStation) tf.contactHex = null;
        this.log(reasonLabel, tf.side, `<b>${tf.name}</b> ${rollNote} 拔除 ${removed.length} 根木條 ➔ 於 <b>${hexLabel(bestStation)}</b> 轉為<b>收束點（圓柱）</b>。`);
        this.onStationEstablishedAt(tf.side, bestStation);
      } else {
        if (tf.contactHex && !tf.hexes.includes(tf.contactHex)) tf.contactHex = null;
        this.log(
          reasonLabel,
          tf.side,
          `<b>${tf.name}</b> ${rollNote} 拔除 <b>${removed.length}</b> 根木條 ➔ 剩餘 <b>${tf.hexes.length}</b> 根木條。`
        );
      }
    }

    // -----------------------------------------------------------------
    // ACTION 2: PASS / ALL PASS (2. 休整收攏)
    // -----------------------------------------------------------------
    actionPass(tfId, useAllPassLeader = null) {
      const side = this.state.initiative;
      this.state.actionCount++;
      if (useAllPassLeader && this.canUseSkill(side, useAllPassLeader)) {
        this.state.leaderUses[useAllPassLeader]--;
        const targets = this.state.tfs.filter(
          (t) => !t.offmap && !t.eliminated && !t.completed && t.side === side && !this.isStation(t)
        );
        this.log("全軍收攏", side, `<b>${useAllPassLeader}【全軍收攏】</b>發動！全場 ${targets.length} 支己方軌跡依序執行時間推移！`);
        this.enqueueTimeLapse(
          targets.map((t) => ({ tfId: t.id, reasonLabel: "全軍收攏" })),
          { kind: "IC", reason: "全軍收攏完畢" }
        );
        return { ok: true };
      }

      const tf = this.getTF(tfId);
      if (!tf || tf.side !== side || this.isStation(tf)) {
        return { ok: false, msg: "請點選一支場上有木條的己方軌跡執行休整收攏（若全軍皆為收束點圓柱可直接移交主動權）" };
      }
      this.enqueueTimeLapse([{ tfId: tf.id, reasonLabel: "休整收攏" }], { kind: "IC", reason: "休整收攏完畢" });
      return { ok: true };
    }

    actionDirectHandover() {
      this.handoverInitiative("主動移交主動權");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 3: REORGANIZE (3. 整編／會合 — 僅限收束點圓柱)
    // -----------------------------------------------------------------
    actionSeizeBoats(tfId, ferryKey, useChenGeng = false) {
      const tf = this.getTF(tfId);
      const ferry = FERRIES[ferryKey];
      if (!tf || !this.isStation(tf) || !ferry) return { ok: false, msg: "須以收束點（圓柱）位於★渡口端點執行奪船" };
      const curHex = tf.hexes[0];
      if (!ferry.pair.includes(curHex)) return { ok: false, msg: "縱隊不在該渡口端點格" };
      if (this.state.markers.burnedFerries.has(ferryKey)) return { ok: false, msg: "該渡口船隻已被徹底焚毀封閉！" };

      if (useChenGeng && tf.leaders.includes("陳賡") && this.state.leaderUses["陳賡"] > 0) {
        this.state.leaderUses["陳賡"]--;
        this.state.markers.boats.add(ferryKey);
        this.state.markers.militia.delete(ferry.pair[0]);
        this.state.markers.militia.delete(ferry.pair[1]);
        this.log("奇襲奪船", "red", `<b>陳賡【奇襲奪船】</b>發動！於 <b>★${ferry.name}</b> 自動奪取渡船並肅清江岸民團，保留主動權！`);
        this.checkScenarioTriggers();
        this.emit();
        return { ok: true, success: true };
      }

      if (this.state.markers.kmtFortFerries.has(ferryKey)) {
        const d = d6();
        const bHtml = this.recordDiceRoll({
          label: `★${ferry.name}強架浮橋`,
          side: tf.side,
          dice: [{ color: tf.side === "red" ? "red" : "blue", value: d }],
          totalText: `${d}（需 6）`,
          outcomeText: d === 6 ? "架通浮橋成功" : "架橋失敗移交主動權",
        });
        if (d === 6) {
          this.state.markers.boats.add(ferryKey);
          this.log("強架浮橋", "red", `${tf.name} 於已毀船之 ★${ferry.name} 擲出 ${bHtml}，奇蹟強行架通浮橋！`);
          this.emit();
          return { ok: true, success: true };
        }
        this.log("架橋失敗", "red", `${tf.name} 於已毀船之 ★${ferry.name} 擲出 ${bHtml}（需 6），奪船失敗並移交主動權。`);
        this.handoverInitiative("奪船失敗");
        this.emit();
        return { ok: true, success: false };
      }

      let mod = 0;
      if (this.state.markers.militia.has(ferry.pair[0]) || this.state.markers.militia.has(ferry.pair[1])) mod -= 1;
      if (tf.leaders.includes("林彪") || tf.leaders.includes("羅炳輝") || tf.leaders.includes("陳賡")) mod += 1;
      const panLiaoGuard = this.state.tfs.some(
        (e) =>
          !e.offmap &&
          !e.eliminated &&
          e.side === "kmt" &&
          (e.leaders.includes("潘佐") || e.leaders.includes("廖澤")) &&
          (e.hexes.includes(ferry.pair[0]) || e.hexes.includes(ferry.pair[1]))
      );
      if (panLiaoGuard) mod -= 2;

      const r = roll2d6();
      const sDice = [
        { color: "red", value: r.red },
        { color: "blue", value: r.blue },
      ];
      let baseSum = r.sum;
      if (this.state.activeBuffs.dieTo6) {
        if (r.red <= r.blue) {
          sDice[0] = { color: "red", value: 6, tag: "改6" };
        } else {
          sDice[1] = { color: "blue", value: 6, tag: "改6" };
        }
        baseSum = sDice[0].value + sDice[1].value;
        this.state.activeBuffs.dieTo6 = false;
      }
      const sum = baseSum + mod;
      const seizeHtml = this.recordDiceRoll({
        label: `★${ferry.name}奪取渡船`,
        side: tf.side,
        dice: sDice,
        modText: mod ? (mod > 0 ? `＋${mod}` : `${mod}`) : "",
        totalText: `${sum}（需 ≥ 6）`,
        outcomeText: sum >= 6 ? "奪船成功、保留主動權" : "奪船失敗、移交主動權",
      });
      this.checkDynamicWeatherFromPair(r.red, r.blue);
      if (sum >= 6) {
        this.state.markers.boats.add(ferryKey);
        this.log("奪船成功", tf.side, `<b>${tf.name}</b> 於 <b>★${ferry.name}</b> 奪船檢定：${seizeHtml}${mod ? (mod > 0 ? `＋${mod}` : `${mod}`) : ""} ＝ <b>${sum} ≥ 6</b> ➔ 放置<b>「已奪渡船」</b>標記，保留主動權！`);
        this.checkScenarioTriggers();
        this.emit();
        return { ok: true, success: true };
      }
      this.log("奪船受挫", tf.side, `<b>${tf.name}</b> 於 ★${ferry.name} 奪船檢定：${seizeHtml}${mod ? (mod > 0 ? `＋${mod}` : `${mod}`) : ""} ＝ <b>${sum} &lt; 6</b> ➔ 失敗並移交主動權！`);
      this.handoverInitiative("奪船檢定失敗");
      this.emit();
      return { ok: true, success: false };
    }

    actionZhaxiReorg(tfId) {
      const tf = this.getTF(tfId);
      if (!tf || !this.isStation(tf) || tf.hexes[0] !== "1206") {
        return { ok: false, msg: "須由軍委縱隊於 1206 扎西收束點（圓柱）執行扎西整編" };
      }
      tf.hasBaggage = false;
      this.state.zhaxiDone = true;
      this.log("扎西整編", "red", `<b>里程碑達成：【扎西整編（1206）】！</b>永久卸除「大搬家輜重」，軍委縱隊移除軌跡恢復高速 <b>${this.getTimeLapseMP(tf)} 點移動力</b>！`);
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    actionBurnBaggageSc09() {
      if (this.state.scenarioNum !== 9 || this.state.stats.burnedBaggage) return { ok: false };
      const hq = this.state.tfs.find((t) => t.hasBaggage);
      if (hq) hq.hasBaggage = false;
      this.state.zhaxiDone = true;
      this.state.stats.burnedBaggage = true;
      this.state.vpAdjust -= 2;
      this.log("火燒輜重", "red", `中革軍委下令就地銷毀笨重輜重（支付 2 分）！軍委恢復輕裝高速 <b>${hq ? this.getTimeLapseMP(hq) : 6} 點移動力</b>！`);
      this.emit();
      return { ok: true };
    }

    actionTriggerRV(tfId) {
      const tf = this.getTF(tfId);
      if (!tf || !this.isStation(tf)) return { ok: false, msg: "須處於收束點（圓柱）方可啟動會合點" };
      const hid = tf.hexes[0];
      if (!this.state.markers.rv.has(hid)) return { ok: false, msg: "所在格無會合點標記" };

      this.state.markers.rv.delete(hid);
      this.state.markers.rvRemovedCount++;
      const scNum = this.state.scenarioNum;

      if (scNum === 1) {
        this.state.vpAdjust += 2;
        tf.contactHex = hid;
        const kmt = this.state.tfs.find((e) => !e.offmap && !e.eliminated && e.side === "kmt" && !this.isStation(e));
        if (kmt) {
          const kh = kmt.hexes[kmt.hexes.length - 1];
          if (!kmt.intelHexes.includes(kh)) kmt.intelHexes.push(kh);
        }
        this.log("插旗鳴號", "red", `<b>${tf.name}</b> 於 ${hexLabel(hid)} 點燃疑兵宿營烽火！獲 <b>+2 分</b>，為國軍軌跡掛上「情報」並主動暴露吸引追兵！`);
      } else if (scNum === 3) {
        const bonus = HEXES[hid].lv === 0 ? 1 : 0;
        const rawF = d6();
        const r = rawF + bonus;
        const fHtml = this.recordDiceRoll({
          label: `${hexLabel(hid)}籌糧擴紅`,
          side: "red",
          dice: [{ color: "red", value: rawF }],
          modText: bonus ? "＋盆地1" : "",
          totalText: `${r}`,
          outcomeText: r <= 2 ? "民團反撲掛接觸並移交" : r <= 4 ? "籌糧成功＋2分" : "擴紅大捷＋3分＋1木塊",
        });
        if (r <= 2) {
          tf.contactHex = hid;
          this.log("民團反撲", "kmt", `${tf.name} 於 ${hexLabel(hid)} 籌糧擲出 ${fHtml}${bonus ? "＋1" : ""} ＝ <b>${r}</b>，遭地主民團反撲掛上「接觸」並移交主動權！`);
          this.handoverInitiative("籌糧遭民團反撲");
        } else if (r <= 4) {
          this.state.vpAdjust += 2;
          this.log("打土豪籌糧", "red", `${tf.name} 於 ${hexLabel(hid)} 籌糧成功（${fHtml}${bonus ? "＋1" : ""} ＝ <b>${r}</b>），獲得 <b>＋2 分</b>！`);
        } else {
          this.state.vpAdjust += 3;
          const cap = this.getMaxCubesForStick(tf.stick);
          if (tf.cubes < cap) tf.cubes++;
          this.log("擴紅大捷", "red", `${tf.name} 於 ${hexLabel(hid)} 擴紅大捷（${fHtml}${bonus ? "＋1" : ""} ＝ <b>${r}</b>），獲得 <b>＋3 分</b> 並補充 1 顆兵力木塊！`);
        }
      } else if (scNum === 5) {
        const pts = hid === "1308" ? 4 : 3;
        this.state.vpAdjust += pts;
        this.log("奪取糧彈庫", "red", `<b>${tf.name}</b> 攻占 ${hexLabel(hid)} 黔西糧彈庫，獲得 <b>+${pts} 分</b>！西路滇軍警報觸發！`);
        if (!this.state.tfs.some((t) => t.id === "TF-W4")) {
          const entry = hid === "1308" ? "1207" : "1308";
          this.state.tfs.push({
            id: "TF-W4",
            name: "西路滇軍（孫渡）",
            side: "kmt",
            stick: "white",
            hexes: [entry],
            isStation: true,
            offmap: false,
            unidentified: false,
            leaders: ["孫渡"],
            cubes: 5,
            evasive: 0,
            contactHex: null,
            intelHexes: [],
          });
          this.log("敵援進場", "kmt", `西路滇軍 <b>白4號</b> 於 <b>${hexLabel(entry)}</b> 緊急進場包抄！`);
        }
      } else if (scNum === 9) {
        this.state.vpAdjust += 4;
        if (tf.cubes < 10) tf.cubes += 2;
        this.log("攻克鹽都", "red", `<b>${tf.name}</b> 控制自貢鹽場，籌得巨額鹽稅軍餉 <b>+4 分</b> 並擴編 <b>+2 顆紅木塊</b>！`);
      } else {
        this.state.vpAdjust += 2;
        this.log("會合點完成", tf.side, `<b>${tf.name}</b> 完成 ${hexLabel(hid)} 會合點任務，獲得 <b>+2 分</b>！`);
      }
      const oppSide = tf.side === "red" ? "kmt" : "red";
      const enemyCoLocated = this.state.tfs.some(
        (e) => !e.offmap && !e.eliminated && !e.completed && e.side === oppSide && e.hexes.includes(hid)
      );
      if (enemyCoLocated && this.state.initiative === tf.side) {
        this.log("同格警戒", oppSide, `${hexLabel(hid)} 同格內有敵軍活動，啟動會合點後觸發<b>爭奪主動權（爭權）</b>！`);
        this.promptInitiative("VforI", "與敵軍同格啟動會合點");
      }
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    actionKmtBurnBoatsSc11(tfId) {
      const tf = this.getTF(tfId);
      if (!tf || tf.side !== "kmt" || !this.isStation(tf)) return { ok: false, msg: "須以國方收束點位於金沙江渡口端點執行毀船" };
      const hid = tf.hexes[0];
      const ferry = Object.values(FERRIES).find((f) => f.river.includes("金沙") && f.pair.includes(hid));
      if (!ferry) return { ok: false, msg: "所在格非金沙江渡口端點" };
      if (this.state.markers.kmtFortFerries.has(ferry.key)) return { ok: false, msg: "此渡口已完成毀船封渡" };
      this.state.markers.kmtFortFerries.add(ferry.key);
      this.state.markers.boats.delete(ferry.key);
      this.state.stats.kmtFortBoatsCount++;
      this.log("毀船封渡", "kmt", `<b>${tf.name}</b> 於 <b>${ferry.name}</b> 徹底焚毀南岸木船並築碉封鎖（+1 分）！`);
      this.emit();
      return { ok: true };
    }

    actionTransferCube(fromId, toId) {
      const a = this.getTF(fromId);
      const b = this.getTF(toId);
      if (!a || !b || a.side !== b.side || !this.isStation(a) || !this.isStation(b) || a.hexes[0] !== b.hexes[0]) {
        return { ok: false, msg: "須為同格且皆處於收束點（圓柱）之友軍縱隊方可調撥兵力木塊" };
      }
      const maxB = this.getMaxCubesForStick(b.stick);
      if (a.cubes <= 1) return { ok: false, msg: "轉出縱隊至少須保留 1 顆兵力木塊" };
      if (b.cubes >= maxB) return { ok: false, msg: `${b.name} 已達兵力木塊上限（${maxB} 顆）` };
      a.cubes--;
      b.cubes++;
      this.log(
        "整編調撥",
        a.side,
        `於 ${hexLabel(a.hexes[0])} 調撥 1 顆木塊：<b>${a.name}</b>（${a.cubes}塊 → ${this.getTimeLapseMP(a)} 點）➔ <b>${b.name}</b>（${b.cubes}塊 → ${this.getTimeLapseMP(b)} 點）`
      );
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // v5.0 FIVE INTEGRATED STRATEGIC RULES:
    //  1. 真・分兵與合兵 (Split / Merge at Station)
    //  2. 工兵架臨時浮橋 (Red Pontoon) ＆ 構築碉堡 (KMT Pillbox)
    //  3. 城鎮擴紅籌糧／保安團整補 (Town Recruit once per town)
    //  4. 二局「燈籠破密」常駐截電 ＆ 軍閥省外雙 1「保存實力」
    //  5. 紅藍「雙 1 濃霧停飛／雙 6 山洪暴漲」零負擔動態天象
    // -----------------------------------------------------------------
    getSplitSlotFor(side, stick) {
      const prefix = side === "red" ? (stick === "black" ? "TF-G" : "TF-R") : stick === "blue" ? "TF-B" : "TF-W";
      const used = new Set(this.state.tfs.map((t) => t.id));
      for (let i = 1; i <= 24; i++) {
        const cand = `${prefix}${i}`;
        if (!used.has(cand)) return cand;
      }
      return null;
    }

    canSplitTF(tf) {
      if (!tf || !this.isStation(tf) || tf.unidentified) return { ok: false, reason: "須於收束點（圓柱）方可分兵" };
      const minCubes = tf.isHQ ? 5 : 4;
      if (tf.cubes < minCubes) return { ok: false, reason: `兵力須達 ${minCubes} 顆木塊以上方可分兵分遣` };
      const activeCount = this.state.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === tf.side).length;
      if (activeCount >= 8) return { ok: false, reason: "己方在場縱隊數已達 8 支上限" };
      const slot = this.getSplitSlotFor(tf.side, tf.stick);
      if (!slot) return { ok: false, reason: "已無空餘木條編制番號可分配" };
      return { ok: true, slot, defaultSplit: Math.min(3, Math.floor(tf.cubes / 2)) };
    }

    actionSplitTF(tfId, splitCubes = null) {
      const tf = this.getTF(tfId);
      const chk = this.canSplitTF(tf);
      if (!chk.ok) return { ok: false, msg: chk.reason };
      const minParentKeep = tf.isHQ ? 3 : 2;
      const maxSplit = tf.cubes - minParentKeep;
      const amt = Math.max(2, Math.min(maxSplit, Number(splitCubes) || chk.defaultSplit));
      if (amt < 2 || tf.cubes - amt < minParentKeep) {
        return { ok: false, msg: "分遣與留守兵力均須至少維持 2 顆木塊（軍委中樞須留守至少 3 顆）" };
      }

      const hid = tf.hexes[0];
      const newLeaders = [];
      if (tf.leaders.length >= 2) {
        const idx = tf.leaders.findIndex((l) => l !== "毛澤東" && l !== "周恩來" && l !== "朱德");
        if (idx >= 0) newLeaders.push(tf.leaders.splice(idx, 1)[0]);
      }

      tf.cubes -= amt;
      tf.splitDone = true;
      tf.splitTurnHandover = this.state.handoverCount;
      const baseName = tf.name.replace(/分遣隊$/, "").replace(/先遣隊$/, "");
      const newTF = {
        id: chk.slot,
        name: `${baseName}分遣隊`,
        side: tf.side,
        stick: tf.stick,
        hexes: [hid],
        isStation: true,
        offmap: false,
        eliminated: false,
        completed: false,
        unidentified: false,
        leaders: newLeaders,
        cubes: amt,
        hasBaggage: false,
        hasDecoy: false,
        isHQ: false,
        evasive: 0,
        contactHex: tf.contactHex === hid ? hid : null,
        intelHexes: [],
        riverDebuff: 0,
        splitDone: true,
        splitTurnHandover: this.state.handoverCount,
        provOverride: this.getHomeProvince(tf) || undefined,
      };
      this.state.tfs.push(newTF);
      this.state.actionCount++;
      this.state.stats.splitsDone++;
      if (tf.side === "red") this.state.stats.redSplitsDone = (this.state.stats.redSplitsDone || 0) + 1;
      else this.state.stats.kmtSplitsDone = (this.state.stats.kmtSplitsDone || 0) + 1;
      this.log(
        "整編分兵",
        tf.side,
        `<b>${tf.name}</b> 於 <b>${hexLabel(hid)}</b> 分遣出 <b>${newTF.name}</b>（${amt} 顆木塊 → <b>${this.getTimeLapseMP(
          newTF
        )} 點</b>），本隊留存 ${tf.cubes} 顆木塊（<b>${this.getTimeLapseMP(tf)} 點</b>），保留主動權！`
      );
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true, newTfId: newTF.id };
    }

    canMergeTF(fromId, toId) {
      const a = this.getTF(fromId);
      const b = this.getTF(toId);
      if (!a || !b || a.id === b.id || a.side !== b.side) return { ok: false, reason: "須選擇同陣營兩支不同縱隊" };
      if (!this.isStation(a) || !this.isStation(b) || a.hexes[0] !== b.hexes[0]) {
        return { ok: false, reason: "須為同格且皆處於收束點（圓柱）之友軍縱隊" };
      }
      if (a.unidentified || b.unidentified) return { ok: false, reason: "未辨識縱隊不可合兵" };
      if (a.stick !== b.stick) return { ok: false, reason: "僅相同兵種（同色木塊）縱隊可直接合兵編併" };
      if (a.isHQ || (this.state.scenarioNum === 4 && a.id === "TF-B2")) {
        return { ok: false, reason: "主旗艦／軍委中樞不可作為被併吞方，請改將友軍併入此隊" };
      }
      const cap = this.getMaxCubesForStick(b.stick);
      if (a.cubes + b.cubes > cap) {
        return { ok: false, reason: `合兵後總數 ${a.cubes + b.cubes} 顆超過上限（${cap} 顆），請改用逐顆調撥` };
      }
      return { ok: true };
    }

    actionMergeTF(fromId, toId) {
      const chk = this.canMergeTF(fromId, toId);
      if (!chk.ok) return { ok: false, msg: chk.reason };
      const a = this.getTF(fromId);
      const b = this.getTF(toId);
      const hid = b.hexes[0];

      b.cubes += a.cubes;
      for (const ln of a.leaders || []) {
        if (!b.leaders.includes(ln)) b.leaders.push(ln);
      }
      b.evasive = Math.max(b.evasive || 0, a.evasive || 0);
      a.cubes = 0;
      a.leaders = [];
      a.hexes = [];
      a.isStation = false;
      a.offmap = true;
      a.merged = true;
      this.state.actionCount++;
      this.state.stats.mergesDone++;
      this.log(
        "整編合兵",
        b.side,
        `於 <b>${hexLabel(hid)}</b> 合兵編併：<b>${a.name}</b> 併入 <b>${b.name}</b> ➔ 合編為 <b>${b.cubes} 顆木塊</b>（約 ${this.getTroopHeadcount(
          b
        )}人・<b>${this.getTimeLapseMP(b)} 點</b>），保留主動權！`
      );
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    getAdjacentUnbridgedEdges(hexId) {
      const h = HEXES[hexId];
      if (!h) return [];
      const out = [];
      for (const nb of h.nb) {
        const ek = edgeKey(hexId, nb);
        if (UNBRIDGED_RIVERS.has(ek) && !FERRIES[ek] && !this.state.markers.pontoonBridges.has(ek)) {
          out.push({ ek, fromHex: hexId, toHex: nb });
        }
      }
      return out;
    }

    getAdjacentPontoons(hexId) {
      const h = HEXES[hexId];
      if (!h) return [];
      const out = [];
      for (const nb of h.nb) {
        const ek = edgeKey(hexId, nb);
        if (this.state.markers.pontoonBridges.has(ek)) {
          out.push({ ek, fromHex: hexId, toHex: nb });
        }
      }
      return out;
    }

    actionBuildPontoon(tfId, ek) {
      const tf = this.getTF(tfId);
      if (!tf || tf.side !== "red" || !this.isStation(tf)) {
        return { ok: false, msg: "須由紅軍收束點（圓柱）駐守無橋赤水河岸方可架設臨時浮橋" };
      }
      if (this.state.markers.pontoonBridges.size >= 3) {
        return { ok: false, msg: "全圖同時最多維持 3 座紅軍工兵臨時浮橋（請先拆毀舊橋）" };
      }
      const hid = tf.hexes[0];
      const adj = this.getAdjacentUnbridgedEdges(hid).find((x) => x.ek === ek);
      if (!adj) return { ok: false, msg: "該河段非相鄰無橋赤水河段或已架有浮橋" };

      this.state.markers.pontoonBridges.add(ek);
      this.state.actionCount++;
      this.state.stats.pontoonsBuilt++;
      this.log(
        "工兵架浮橋",
        "red",
        `<b>🌉 紅軍工兵連架設臨時浮橋！</b><b>${tf.name}</b> 於 <b>${hexLabel(hid)} ↔ ${hexLabel(
          adj.toHex
        )}</b> 架通浮橋：軌跡經此跨河改按橋樑 <b>1 點固定消耗、免擲無橋跨河單骰</b>！（國方可嘗試奪取主動權）`
      );
      this.promptInitiative("SI", "紅軍工兵架設臨時浮橋結尾");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    actionBurnPontoon(tfId, ek) {
      const tf = this.getTF(tfId);
      if (!tf || !this.isStation(tf)) return { ok: false, msg: "須由相鄰河岸收束點拆除浮橋" };
      const hid = tf.hexes[0];
      if (!this.getAdjacentPontoons(hid).some((x) => x.ek === ek)) {
        return { ok: false, msg: "所在格未鄰接該座臨時浮橋" };
      }
      this.state.markers.pontoonBridges.delete(ek);
      this.state.actionCount++;
      this.log("拆除浮橋", tf.side, `<b>🔥 ${tf.name}</b> 拆除並焚毀位於 <b>${ek}</b> 之臨時浮橋，斷絕後續過河通路（保留主動權）！`);
      this.emit();
      return { ok: true };
    }

    canBuildPillbox(tf) {
      if (!tf || tf.side !== "kmt" || !this.isStation(tf) || tf.unidentified) {
        return { ok: false, reason: "須由國軍收束點（圓柱）構築碉堡" };
      }
      const hid = tf.hexes[0];
      const h = HEXES[hid];
      if (!h || (!h.name && !h.city && !h.pass)) {
        return { ok: false, reason: "碉堡僅能構築於城鎮要點或山嶺關隘格" };
      }
      if (this.state.markers.pillboxes.has(hid)) return { ok: false, reason: "此格已建有國軍碉堡群" };
      if (this.state.markers.pillboxes.size >= 6) return { ok: false, reason: "全圖國軍碉堡群已達 6 處上限" };
      const redHere = this.state.tfs.some((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red" && t.hexes.includes(hid));
      if (redHere) return { ok: false, reason: "該格仍有紅軍活動，無法安心築碉" };
      return { ok: true, hexId: hid };
    }

    actionBuildPillbox(tfId) {
      const tf = this.getTF(tfId);
      const chk = this.canBuildPillbox(tf);
      if (!chk.ok) return { ok: false, msg: chk.reason };
      const hid = chk.hexId;
      this.state.markers.pillboxes.add(hid);
      this.state.actionCount++;
      this.state.stats.pillboxesBuilt++;
      this.log(
        "構築碉堡",
        "kmt",
        `<b>🏰 國軍推行碉堡封鎖！</b><b>${tf.name}</b> 於 <b>${hexLabel(
          hid
        )}</b> 構築永久碉堡群：日後於此格開打山地野戰時，國軍守軍額外獲得 <b>碉堡掩護 －1</b>（可與關隘疊加至 －2，但奇襲與紅軍近戰穿插可無視）！（紅方可嘗試奪取主動權）`
      );
      this.promptInitiative("SI", "國軍構築碉堡群結尾");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    canRecruitAtTown(tf) {
      if (!tf || !this.isStation(tf) || tf.unidentified) return { ok: false, reason: "須於收束點（圓柱）執行城鎮擴紅／整補" };
      const hid = tf.hexes[0];
      const h = HEXES[hid];
      if (!h || (!h.name && !h.city)) return { ok: false, reason: "僅具名城鎮可執行籌糧擴紅／保安團整補" };
      if (this.state.markers.recruitedTowns.has(hid)) return { ok: false, reason: `${hexLabel(hid)} 本局已完成過擴紅／整補` };
      const enemyHere = this.state.tfs.some(
        (t) => !t.offmap && !t.eliminated && !t.completed && t.side !== tf.side && t.hexes.includes(hid)
      );
      if (enemyHere) return { ok: false, reason: "城內尚有敵軍蹤跡，無法整補徵兵" };
      const cap = this.getMaxCubesForStick(tf.stick);
      if (tf.cubes >= cap) return { ok: false, reason: `${tf.name} 兵力木塊已達滿編上限（${cap} 顆）` };
      return { ok: true, hexId: hid };
    }

    actionTownRecruit(tfId) {
      const tf = this.getTF(tfId);
      const chk = this.canRecruitAtTown(tf);
      if (!chk.ok) return { ok: false, msg: chk.reason };
      const hid = chk.hexId;
      tf.cubes += 1;
      this.state.markers.recruitedTowns.add(hid);
      this.state.actionCount++;
      this.state.stats.townRecruits++;
      if (tf.side === "red") this.state.stats.townRecruitsRed = (this.state.stats.townRecruitsRed || 0) + 1;
      else this.state.stats.townRecruitsKmt = (this.state.stats.townRecruitsKmt || 0) + 1;
      const tag = tf.side === "red" ? "擴紅籌糧" : "保安團整補";
      const desc =
        tf.side === "red"
          ? `於 <b>${hexLabel(hid)}</b> 發動打土豪分糧與擴紅徵兵，補充 <b>＋1 顆木塊</b>（現 <b>${tf.cubes}</b> 顆 ≈ ${this.getTroopHeadcount(tf)}人）！`
          : `於 <b>${hexLabel(hid)}</b> 徵調地方保安團補編入列，補充 <b>＋1 顆木塊</b>（現 <b>${tf.cubes}</b> 顆 ≈ ${this.getTroopHeadcount(tf)}人）！`;
      this.log(tag, tf.side, `<b>🚩 ${tf.name}</b> ${desc}（本鎮每局限用 1 次，對手可嘗試奪取主動權）`);
      this.promptInitiative("SI", `${hexLabel(hid)}${tag}結尾`);
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    isWhiteOutOfProvince(tf, hexId) {
      if (!tf || tf.stick !== "white") return false;
      const home = this.getHomeProvince(tf);
      const h = HEXES[hexId];
      return Boolean(home && h && h.prov && home !== h.prov);
    }

    checkDynamicWeatherFromPair(rRed, rBlue) {
      const st = this.state;
      if (!st || st.scenarioNum === 0) return;
      if (rRed === 1 && rBlue === 1) {
        if (!st.weather.airGrounded) {
          st.weather.airGrounded = true;
          st.stats.weatherFogCount++;
          this.log(
            "山區天象",
            "red",
            `<b>🌧【天無三日晴・黔北濃霧停飛】</b>紅藍雙骰擲出 <b>紅1＋藍1</b>！低雲濃霧籠罩戰區，國軍五大機場全線停飛（空偵／空襲／空援暫時歸 0），直至下次主動權易手！`
          );
        }
      } else if (rRed === 6 && rBlue === 6) {
        st.weather.riverFlood = true;
        st.stats.weatherFloodCount++;
        let washNote = "";
        if (st.markers.pontoonBridges && st.markers.pontoonBridges.size > 0) {
          const firstEk = [...st.markers.pontoonBridges][0];
          st.markers.pontoonBridges.delete(firstEk);
          washNote = `，並當場沖毀位於 <b>${firstEk}</b> 之紅軍臨時浮橋`;
        }
        this.log(
          "山區天象",
          "kmt",
          `<b>🌊【赤水山洪暴漲】</b>紅藍雙骰擲出 <b>紅6＋藍6</b>！山洪奔湧，下次涉渡無橋赤水河段之時間推移移動力 <b>－1（最低 1 點）</b>${washNote}！`
        );
      }
    }

    onInitiativeFlippedWeatherAndErju() {
      const st = this.state;
      if (!st || st.scenarioNum === 0) return;
      if (st.weather && st.weather.airGrounded) {
        st.weather.airGrounded = false;
        this.log("天象放晴", "kmt", `<b>☀ 黔北濃霧隨主動權易手逐漸消散</b>，國軍五大機場恢復起降！`);
      }
      if (st.handoverCount > 0 && st.handoverCount % 3 === 0 && st.lastErjuRefreshHandover < st.handoverCount) {
        const redAlive = st.tfs.some((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red");
        const hqDead = st.tfs.some((t) => t.isHQ && t.eliminated);
        if (redAlive && !hqDead) {
          st.lastErjuRefreshHandover = st.handoverCount;
          if (!st.hqLeaders.red.includes("曾希聖") && !st.tfs.some((t) => !t.eliminated && t.leaders.includes("曾希聖"))) {
            st.hqLeaders.red.push("曾希聖");
          }
          if ((st.leaderUses["曾希聖"] || 0) <= 0) {
            st.leaderUses["曾希聖"] = 1;
            st.stats.erjuRefreshes++;
            this.log(
              "二局破密重整",
              "red",
              `<b>🏮【二局燈籠破密・常駐截電就緒】</b>主動權易手滿第 <b>${st.handoverCount}</b> 輪！紅軍二局破譯國軍新密電本，重新獲得 <b>1 次「曾希聖・二局破密」</b>免費貼情報機會！`
            );
          }
        }
      }
    }

    onStationEstablishedAt(side, hexId) {
      this.evictEnemyScoutAtStation(side, hexId);
      const st = this.state;
      if (!st) return;
      if (side === "kmt") {
        const redStationHere = st.tfs.some(
          (t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red" && this.isStation(t) && t.hexes[0] === hexId
        );
        if (!redStationHere && st.markers.pontoonBridges && st.markers.pontoonBridges.size > 0) {
          for (const ek of [...st.markers.pontoonBridges]) {
            if (ek.startsWith(`${hexId}-`) || ek.endsWith(`-${hexId}`)) {
              st.markers.pontoonBridges.delete(ek);
              this.log("拆毀浮橋", "kmt", `<b>🔥 國軍收束點進駐 ${hexLabel(hexId)}</b>，隨即焚毀河岸之紅軍臨時浮橋（${ek}）！`);
            }
          }
        }
      } else if (side === "red") {
        const kmtHere = st.tfs.some((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "kmt" && t.hexes.includes(hexId));
        if (!kmtHere && st.markers.pillboxes && st.markers.pillboxes.has(hexId)) {
          st.markers.pillboxes.delete(hexId);
          this.log("平毀碉堡", "red", `<b>💥 紅軍進駐 ${hexLabel(hexId)}</b>，炸毀當地國軍碉堡群！`);
        }
      }
    }

    actionDeployReinforcement(idx) {
      const r = this.state.reinforcements[idx];
      if (!r) return { ok: false };
      if (this.state.scenarioNum === 5 && r.name.includes("三人團")) {
        this.state.reinforcements.splice(idx, 1);
        if (r.vpCost) {
          this.state.vpAdjust -= r.vpCost;
          this.state.stats.usedReinforcementVP += r.vpCost;
        }
        this.state.leaderUses["毛澤東"] = 1;
        this.state.leaderUses["周恩來"] = 2;
        this.state.hqLeaders.red.push("毛澤東", "周恩來");
        this.log("苟壩馬燈", "red", `<b>成立新三人團</b>（支付 ${r.vpCost} 分）！解鎖毛澤東與周恩來特技，保留主動權！`);
        this.emit();
        return { ok: true };
      }

      // True Atlantic Chase Reorganize Reinforcement Attempt (Rulebook p. 37): 2d6 >= 7 succeeds & keeps Initiative; <= 6 fails -> 1 TF Time Lapse & IC!
      const roll = roll2d6();
      const rfDice = [
        { color: "red", value: roll.red },
        { color: "blue", value: roll.blue },
      ];
      let sum = roll.sum;
      if (this.state.activeBuffs.dieTo6) {
        if (roll.red <= roll.blue) rfDice[0] = { color: "red", value: 6, tag: "改6" };
        else rfDice[1] = { color: "blue", value: 6, tag: "改6" };
        sum = rfDice[0].value + rfDice[1].value;
        this.state.activeBuffs.dieTo6 = false;
      }
      const rfHtml = this.recordDiceRoll({
        label: `調用增援・${r.name}`,
        side: r.side,
        dice: rfDice,
        totalText: `${sum}（需 ≥ 7）`,
        outcomeText: sum >= 7 ? "增援成功進場" : "增援未果、移交主動權",
      });
      this.checkDynamicWeatherFromPair(roll.red, roll.blue);
      this.state.actionCount++;
      if (sum < 7) {
        this.log(
          "增援未果",
          r.side,
          `調用增援 <b>${r.name}</b> 檢定：${rfHtml} ＝ <b>${sum} &lt; 7</b> 未能及時趕抵！須對 1 支己方軌跡執行時間推移並<b>移交主動權</b>（不扣分，後續可再次嘗試）！`
        );
        const myTrajs = this.state.tfs.filter(
          (t) => !t.offmap && !t.eliminated && !t.completed && t.side === r.side && !this.isStation(t)
        );
        if (myTrajs.length > 0) {
          this.enqueueTimeLapse([{ tfId: myTrajs[0].id, reasonLabel: "增援未果時間推移" }], {
            kind: "IC",
            reason: "增援檢定失敗移交主動權",
          });
        } else {
          this.handoverInitiative("增援檢定失敗");
          this.emit();
        }
        return { ok: true, success: false };
      }

      this.state.reinforcements.splice(idx, 1);
      if (r.vpCost) {
        this.state.vpAdjust -= r.vpCost;
        this.state.stats.usedReinforcementVP += r.vpCost;
      }
      this.state.tfs.push({
        id: r.slot,
        name: r.name,
        side: r.side,
        stick: r.stick,
        hexes: [r.hex],
        isStation: true,
        offmap: false,
        unidentified: false,
        leaders: r.leaders,
        cubes: r.cubes,
        hasBaggage: false,
        hasDecoy: false,
        isHQ: false,
        evasive: 0,
        contactHex: null,
        intelHexes: [],
      });
      this.log("增援進場", r.side, `調用增援檢定 ${rfHtml} ＝ <b>${sum} ≥ 7</b> 成功！<b>${r.name}</b>（${r.cubes} 顆木塊）於 <b>${hexLabel(r.hex)}</b> 以收束點圓柱進場，<b>保留主動權</b>！`);
      this.emit();
      return { ok: true, success: true };
    }

    // -----------------------------------------------------------------
    // ACTION 4: SIGNALS (4. 情報鎖定 — 強轉敵軌跡為圓柱，同格友軍可自選是否時間推移！)
    // -----------------------------------------------------------------
    actionSignals(targetTfId, intelHex, contractFriendlyTfId = null) {
      const side = this.state.initiative;
      const target = this.getTF(targetTfId);
      if (!target || target.side === side || this.isStation(target) || !target.intelHexes.includes(intelHex)) {
        return { ok: false, msg: "請選擇附有「情報」標記的敵方軌跡格" };
      }
      const keepContact = target.contactHex === intelHex ? intelHex : null;
      target.hexes = [intelHex];
      target.isStation = true;
      target.intelHexes = [];
      target.contactHex = keepContact;
      this.state.actionCount++;
      this.log("情報鎖定", side, `<b>情報鎖定！</b>敵方 <b>${target.name}</b> 整條軌跡被強制收束為 <b>${hexLabel(intelHex)} 收束點（圓柱）</b>！`);
      this.onStationEstablishedAt(target.side, intelHex);

      if (contractFriendlyTfId) {
        const fTF = this.getTF(contractFriendlyTfId);
        if (fTF && fTF.side === side && !this.isStation(fTF) && fTF.hexes.includes(intelHex)) {
          this.enqueueTimeLapse([{ tfId: fTF.id, reasonLabel: "情報鎖定同格收攏" }], {
            kind: "SI",
            reason: "情報鎖定結尾：奪取主動權",
          });
          return { ok: true };
        }
      }

      this.promptInitiative("SI", "情報鎖定結尾：奪取主動權");
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // INTERRUPTION TABLE (100% True Atlantic Chase p. 23 & p. 54-55)
    // -----------------------------------------------------------------
    checkInterruption(designatedFriendlyTFs, targetTF, resumeCallback) {
      const icount = designatedFriendlyTFs.reduce((s, t) => s + (t ? t.intelHexes.length : 0), 0);
      if (icount === 0) return { paused: false, penalty: 0 };

      const sunTF = designatedFriendlyTFs.find((t) => t && t.leaders.includes("孫渡") && this.state.leaderUses["孫渡"] > 0);
      if (sunTF) {
        this.state.leaderUses["孫渡"]--;
        sunTF.intelHexes.shift();
        sunTF.evasive = 1;
        this.log("特技", sunTF.side, `<b>孫渡【輕騎脫困】</b>自動移除 1 枚情報並獲迴避機動！`);
        const newCount = designatedFriendlyTFs.reduce((s, t) => s + (t ? t.intelHexes.length : 0), 0);
        if (newCount === 0) return { paused: false, penalty: 0 };
      }

      const intrRoll = roll2d6();
      let rRed = intrRoll.red;
      let rBlue = intrRoll.blue;
      let r = intrRoll.sum;
      if (this.state.scenarioNum === 0 && r > 4) {
        rRed = 2;
        rBlue = 2;
        r = 4; // Tutorial safeguard: show Interruption Alert (-0) without randomly cancelling Step 6 SI or Step 9 Battle lessons
      }
      const col = Math.min(4, icount) - 1;
      const rowIdx = r <= 4 ? 0 : r <= 6 ? 1 : r === 7 ? 2 : r <= 9 ? 3 : 4;
      const table = [
        ["0", "-1", "-2", "S"],
        ["-1", "-2", "S", "VforI"],
        ["-2", "S", "VforI", "IC"],
        ["S", "VforI", "IC", "IC"],
        ["VforI", "IC", "IC", "IC"],
      ];
      const res = table[rowIdx][col];
      const actSide = this.state.initiative;
      const oppSide = actSide === "red" ? "kmt" : "red";
      const resZhMap = { "0": "警戒（修正 0）", "-1": "警戒（修正 -1）", "-2": "警戒（修正 -2）", S: "溜走（取消行動）", VforI: "立即爭奪主動權", IC: "取消行動並移交主動權" };
      const intrHtml = this.recordDiceRoll({
        label: `行動中斷檢定（帶 ${icount} 枚情報）`,
        side: oppSide,
        dice: [
          { color: "red", value: rRed },
          { color: "blue", value: rBlue },
        ],
        totalText: `${r}`,
        outcomeText: resZhMap[res] || res,
      });

      if (res === "0" || res === "-1" || res === "-2") {
        const pen = Number(res);
        this.log("行動中斷檢定", actSide, `指定縱隊合共帶 <b>${icount}</b> 枚情報，守方擲出 ${intrHtml} ＝ <b>${r}</b> ➔ <b>警戒（修正 ${res}）</b>，行動繼續！`);
        return { paused: false, penalty: pen };
      }

      if (res === "S") {
        const intelAttacker = designatedFriendlyTFs.find((t) => t && t.intelHexes.length > 0);
        if (this.isAutoMode() || (this.state.mode === "solitaire" && oppSide === this.state.enemySide)) {
          const aiD = d6();
          const slipDieHtml = this.recordDiceRoll({
            label: "溜走處置決策骰",
            side: oppSide,
            dice: [{ color: oppSide === "red" ? "red" : "blue", value: aiD }],
            totalText: `${aiD}`,
            outcomeText: aiD <= 4 && intelAttacker ? "免費情報鎖定攻方" : "目標獲迴避機動",
          });
          if (aiD <= 4 && intelAttacker) {
            const ih = intelAttacker.intelHexes[intelAttacker.intelHexes.length - 1];
            intelAttacker.hexes = [ih];
            intelAttacker.isStation = true;
            intelAttacker.intelHexes = [];
            this.log("行動中斷・溜走", oppSide, `守方擲出 ${intrHtml} ＝ <b>${r}</b> ➔ <b>【溜走】</b>原行動取消！決策骰 ${slipDieHtml} ➔ 免費對 <b>${intelAttacker.name}</b> 執行<b>情報鎖定</b>釘死於 <b>${hexLabel(ih)} 圓柱</b>！`);
          } else if (targetTF) {
            targetTF.evasive = 1;
            this.log("行動中斷・溜走", oppSide, `守方擲出 ${intrHtml} ＝ <b>${r}</b> ➔ <b>【溜走】</b>原行動取消！決策骰 ${slipDieHtml} ➔ 令目標 <b>${targetTF.name}</b> 獲得 1 枚<b>迴避機動</b>標記！`);
          }
        } else {
          if (intelAttacker) {
            const ih = intelAttacker.intelHexes[0];
            intelAttacker.hexes = [ih];
            intelAttacker.isStation = true;
            intelAttacker.intelHexes = [];
          } else if (targetTF) {
            targetTF.evasive = 1;
          }
          this.log("行動中斷・溜走", oppSide, `守方擲出 ${intrHtml} ＝ <b>${r}</b> ➔ <b>【溜走】</b>原行動取消並反鎖攻方情報軌跡！`);
        }
        this.promptInitiative("VforI", "行動中斷（溜走）");
        this.emit();
        return { paused: true };
      }

      if (res === "VforI") {
        this.log("行動中斷・爭權", oppSide, `守方擲出 ${intrHtml} ＝ <b>${r}</b> ➔ <b>立刻爭奪主動權</b>（若攻方保住主動權，原行動繼續執行）！`);
        this.state.pendingActionAfterVforI = { side: actSide, fn: resumeCallback };
        this.promptInitiative("VforI", "行動中斷爭權（保權則行動繼續）");
        this.emit();
        return { paused: true };
      }

      this.log("行動中斷・移交", oppSide, `守方擲出 ${intrHtml} ＝ <b>${r}</b> ➔ <b>原行動取消，主動權立即移交守方</b>！`);
      this.handoverInitiative("行動中斷移交");
      this.emit();
      return { paused: true };
    }

    // -----------------------------------------------------------------
    // 5 CORE AIRBASES (1602重慶 / 1610貴陽 / 0515昆明 / 1304瀘州 / 1104宜賓, RANGE <= 3) & ON-BOARD SCOUTS
    // -----------------------------------------------------------------
    getScoutSet(side) {
      if (!this.state || !this.state.markers) return new Set();
      return side === "red" ? this.state.markers.scoutsRed : this.state.markers.scoutsKmt;
    }

    getScoutCap(side) {
      return (this.state && this.state.scoutCap && this.state.scoutCap[side]) || (side === "red" ? 3 : 2);
    }

    getScoutPoolRemaining(side) {
      return Math.max(0, this.getScoutCap(side) - this.getScoutSet(side).size);
    }

    evictEnemyScoutAtStation(stationSide, hexId) {
      const oppSide = stationSide === "red" ? "kmt" : "red";
      const oppScouts = this.getScoutSet(oppSide);
      if (!oppScouts.has(hexId)) return false;
      const oppAlsoHasStation = this.state.tfs.some(
        (t) => !t.offmap && !t.eliminated && !t.completed && t.side === oppSide && this.isStation(t) && t.hexes[0] === hexId
      );
      if (oppAlsoHasStation) return false;
      oppScouts.delete(hexId);
      this.log(
        "驅逐偵察兵",
        stationSide,
        `<b>${stationSide === "red" ? "紅軍" : "國軍"}收束點進駐 ${hexLabel(hexId)}</b>，將該格潛伏之<b>${
          oppSide === "red" ? "紅軍偵察兵" : "國軍偵察兵"
        }</b>驅逐退回預備區！`
      );
      return true;
    }

    getLegalScoutDeployHexes(side) {
      const st = this.state;
      if (!st) return [];
      const opp = side === "red" ? "kmt" : "red";
      const myScouts = this.getScoutSet(side);
      const myTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side);
      const originHexes = new Set();
      for (const t of myTFs) {
        for (const h of t.hexes) originHexes.add(h);
      }
      if (originHexes.size === 0) return [];

      // BFS up to 2 hexes across land & all 25 ferries (only impassable sheer gorges block ground scouts)
      const distMap = new Map();
      const q = [];
      for (const oh of originHexes) {
        distMap.set(oh, 0);
        q.push(oh);
      }
      while (q.length > 0) {
        const cur = q.shift();
        const d = distMap.get(cur);
        if (d >= 2) continue;
        const hc = HEXES[cur];
        if (!hc) continue;
        for (const nb of hc.nb) {
          if (distMap.has(nb)) continue;
          if (IMPASSABLE.has(edgeKey(cur, nb))) continue;
          distMap.set(nb, d + 1);
          q.push(nb);
        }
      }

      const out = [];
      for (const [hid, dist] of distMap.entries()) {
        if (myScouts.has(hid)) continue;
        const enemyStationHere = st.tfs.some(
          (e) => !e.offmap && !e.eliminated && !e.completed && e.side === opp && this.isStation(e) && e.hexes[0] === hid
        );
        if (enemyStationHere) continue;
        const enemyTrajs = st.tfs.filter(
          (e) => !e.offmap && !e.eliminated && !e.completed && e.side === opp && !this.isStation(e) && e.hexes.includes(hid)
        );
        out.push({
          hexId: hid,
          dist,
          hasEnemyTraj: enemyTrajs.length > 0,
          enemyUnspotted: enemyTrajs.some((e) => !e.intelHexes.includes(hid)),
        });
      }
      return out;
    }

    actionDeployScout(hexId, relocateFromHex = null) {
      const st = this.state;
      if (!st || st.activeTimeLapse || st.battle || st.pendingInitiative) {
        return { ok: false, msg: "請先完成當前結算步驟" };
      }
      const side = st.initiative;
      const opp = side === "red" ? "kmt" : "red";
      const myScouts = this.getScoutSet(side);
      const cap = this.getScoutCap(side);

      const legal = this.getLegalScoutDeployHexes(side).find((x) => x.hexId === hexId);
      if (!legal) {
        return { ok: false, msg: "偵察兵只能部署於距離己方在場縱隊 ≤ 2 格、且無敵方收束點圓柱駐守的格位！" };
      }

      if (myScouts.size >= cap) {
        if (relocateFromHex && myScouts.has(relocateFromHex)) {
          myScouts.delete(relocateFromHex);
        } else {
          return {
            ok: false,
            needRelocate: true,
            msg: `圖板上已有 ${myScouts.size}/${cap} 枚偵察兵，請先點選要移防的舊偵察兵！`,
          };
        }
      }

      myScouts.add(hexId);
      st.actionCount++;

      const hitEnemyNames = [];
      for (const e of st.tfs) {
        if (e.offmap || e.eliminated || e.completed || e.side !== opp || this.isStation(e)) continue;
        if (e.hexes.includes(hexId)) {
          if (!e.intelHexes.includes(hexId)) e.intelHexes.push(hexId);
          hitEnemyNames.push(e.name);
        }
      }

      const sideLbl = side === "red" ? "紅軍偵察兵" : "國軍偵察兵";
      const relocNote = relocateFromHex ? `（自 ${hexLabel(relocateFromHex)} 移防）` : "";

      if (hitEnemyNames.length > 0) {
        this.log(
          "偵察破敵",
          side,
          `<b>🔭 ${sideLbl}</b>${relocNote}進駐 <b>${hexLabel(hexId)}</b>，當場摸清 <b>${hitEnemyNames.join(
            "、"
          )}</b> 蹤跡並掛上<b>「情報」</b>標記！非主動方可嘗試<b>奪取主動權（奪權）</b>！`
        );
        // Tutorial Step 4 safeguard: in TUT-0, deploying Scout onto 1707 W3 demonstrates active scouting cleanly while keeping Step 5 Pass order!
        if (st.scenarioNum !== 0) {
          this.promptInitiative("SI", "偵察兵偵破敵軌結尾");
        }
      } else if (!st.freeScoutKeepUsed) {
        st.freeScoutKeepUsed = true;
        this.log(
          "偵察佈哨",
          side,
          `<b>🔭 ${sideLbl}</b>${relocNote}前出至要道 <b>${hexLabel(hexId)}</b> 潛伏佈哨（場上 ${myScouts.size}/${cap} 枚），<b>保留主動權</b>！`
        );
      } else {
        this.log(
          "偵察擴網",
          side,
          `<b>🔭 ${sideLbl}</b>${relocNote}增派至 <b>${hexLabel(hexId)}</b> 擴大情報網（場上 ${myScouts.size}/${cap} 枚），非主動方可嘗試<b>奪取主動權（奪權）</b>！`
        );
        this.promptInitiative("SI", "連續派遣偵察兵結尾");
      }

      this.checkScenarioTriggers();
      this.emit();
      return { ok: true, hitEnemy: hitEnemyNames.length > 0 };
    }

    getNearestActiveAirbase(hexId) {
      const h = HEXES[hexId];
      if (!h || h.fog) return null;
      if (this.state && this.state.weather && this.state.weather.airGrounded) return null;
      let best = null;
      for (const hid of Object.keys(HEXES)) {
        if (!HEXES[hid].air && !this.state.markers.tempAirbases.has(hid)) continue;
        const redCtrl = this.state.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "red" && this.isStation(t) && t.hexes[0] === hid);
        const kmtCtrl = this.state.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "kmt" && t.hexes.includes(hid));
        if (redCtrl && !kmtCtrl) continue;
        const dist = exactHexGridDistance(hid, hexId);
        if (dist > 3) continue;
        const mod = dist === 0 ? 3 : dist === 1 ? 2 : 1;
        if (!best || mod > best.mod || (mod === best.mod && dist < best.dist)) {
          best = { airHex: hid, dist, mod };
        }
      }
      return best;
    }

    getAirSupportMod(side, hexId) {
      if (side !== "kmt") return 0;
      const info = this.getNearestActiveAirbase(hexId);
      return info ? info.mod : 0;
    }

    findCoordinatingCandidates(side, excludeTfId, hexId) {
      return this.state.tfs.filter(
        (t) => !t.offmap && !t.eliminated && !t.completed && t.side === side && t.id !== excludeTfId && t.hexes.includes(hexId)
      );
    }

    computeCombatContext(activeTF, targetTF, hexId, { isAirStrike = false, atkCoordTF = null, defCoordTF = null } = {}) {
      const h = HEXES[hexId];
      const actSide = activeTF ? activeTF.side : "kmt";
      const opp = actSide === "red" ? "kmt" : "red";

      const sAct = activeTF ? this.getStickCount(activeTF) : 0;
      const sSup = atkCoordTF ? this.getStickCount(atkCoordTF) : 0;
      const sTgt = this.getStickCount(targetTF);
      const sDef = defCoordTF ? this.getStickCount(defCoordTF) : 0;
      const trajCount = Math.max(0, Math.max(sAct, sSup) + sTgt - sDef + (this.state.activeBuffs.trajDelta || 0));

      let mod = 0;
      const notes = [];

      // 1. Air Support & Level-0 Basin
      if (!isAirStrike) {
        if (actSide === "kmt") {
          const air = this.getAirSupportMod("kmt", hexId);
          if (air > 0) {
            mod += air;
            notes.push(`空援+${air}`);
          }
        } else if (opp === "kmt") {
          const airDef = this.getAirSupportMod("kmt", hexId);
          const defVal = airDef === 3 ? -2 : airDef === 2 ? -1 : 0;
          if (defVal < 0) {
            mod += defVal;
            notes.push(`敵空援${defVal}`);
          }
        }
      }
      if (actSide === "kmt" && h.lv === 0) {
        mod += 1;
        notes.push("0級盆地+1");
      }

      // 2. Contact marker (by target speed MP: MP=2 -> +4, MP=3 -> +3, MP>=4 -> +2)
      if (targetTF.contactHex === hexId) {
        const tgtMp = this.getTimeLapseMP(targetTF);
        const cMod = tgtMp <= 2 ? 4 : tgtMp === 3 ? 3 : 2;
        mod += cMod;
        notes.push(`接觸+${cMod}`);
      }

      // 3. Target Evasive Maneuvers
      if (targetTF.evasive > 0) {
        targetTF.evasive = 0;
        const evMod = h.fog ? -2 : -1;
        mod += evMod;
        notes.push(`消耗迴避${evMod}`);
      }

      // 4. Optional Coordination
      if (atkCoordTF) {
        const wp = atkCoordTF.stick === "white" ? this.getHomeProvince(atkCoordTF) : null;
        if (wp && wp !== h.prov) {
          notes.push("軍閥出省協同+0");
        } else {
          let cPlus = h.fog ? 1 : 2;
          if (activeTF && (activeTF.leaders.includes("羅炳輝") || atkCoordTF.leaders.includes("羅炳輝"))) cPlus = 3;
          if (this.state.scenarioNum === 5 && actSide === "kmt" && activeTF && activeTF.stick !== atkCoordTF.stick) cPlus += 1;
          mod += cPlus;
          notes.push(`協同+${cPlus}`);
        }
      }
      if (defCoordTF) {
        mod -= 1;
        notes.push("守協同-1");
      }

      // 5. Friendly On-Board Scout guide (+1), Black guerrilla mountain bonus, Sichuan cipher fog, Leader attack_plus2
      if (!isAirStrike && this.getScoutSet(actSide).has(hexId)) {
        mod += 1;
        notes.push("偵察兵嚮導+1");
      }
      if (activeTF && activeTF.stick === "black" && h.lv >= 4) {
        mod += 2;
        notes.push("高山游擊+2");
      }
      if (!this.state.chuanCipherBroken && actSide === "red" && targetTF.stick === "white") {
        mod -= 1;
        notes.push("川軍密碼未破-1");
      }
      if (this.state.activeBuffs.attackPlus2) {
        mod += 2;
        this.state.activeBuffs.attackPlus2 = false;
        notes.push("將領猛攻+2");
      }

      this.state.activeBuffs.trajDelta = 0;
      return { trajCount, mod, notes };
    }

    pickDefaultCoordinatingTF(activeTF, targetTF, hexId, allowCoord = true) {
      if (!allowCoord) return { atkCoordTF: null, defCoordTF: null };
      const actSide = activeTF ? activeTF.side : "kmt";
      const opp = actSide === "red" ? "kmt" : "red";
      const actStickLen = activeTF ? this.getStickCount(activeTF) : 0;

      // Smart default: pick friendly CTF if it doesn't bloat Trajectory Total by more than +3 sticks!
      const atkCands = this.findCoordinatingCandidates(actSide, activeTF ? activeTF.id : "", hexId).sort(
        (a, b) => this.getStickCount(a) - this.getStickCount(b)
      );
      let atkCoordTF = null;
      if (atkCands.length > 0 && this.getStickCount(atkCands[0]) <= Math.max(4, actStickLen + 2)) {
        atkCoordTF = atkCands[0];
      }

      // Defensive CTF: Stations (0 sticks) are ALWAYS pure upside (-1 to attacker without reducing Trajectory Total!)
      const defCands = this.findCoordinatingCandidates(opp, targetTF.id, hexId).sort(
        (a, b) => this.getStickCount(a) - this.getStickCount(b)
      );
      const defCoordTF = defCands.find((d) => this.isStation(d)) || null;
      return { atkCoordTF, defCoordTF };
    }

    // -----------------------------------------------------------------
    // ACTION 5: SEARCH (5. 搜索包抄 — 僅限攻擊同格敵方「木條軌跡」)
    // -----------------------------------------------------------------
    actionSweep(activeTfId, targetTfId, hexId, opts = {}) {
      const act = this.getTF(activeTfId);
      const tgt = this.getTF(targetTfId);
      if (!act || !tgt || this.isStation(tgt) || !act.hexes.includes(hexId) || !tgt.hexes.includes(hexId)) {
        return { ok: false, msg: "搜索包抄的目標必須是同格的敵方「木條軌跡」（若目標已是圓柱請用 6. 圍殲交戰）" };
      }

      const useCoord = opts.useCoord !== undefined ? opts.useCoord : true;
      const { atkCoordTF, defCoordTF } = opts.atkCoordId
        ? { atkCoordTF: this.getTF(opts.atkCoordId), defCoordTF: null }
        : this.pickDefaultCoordinatingTF(act, tgt, hexId, useCoord);

      const designatedFriendly = [act, atkCoordTF].filter(Boolean);

      if (!opts._skipInterrupt) {
        this.state.actionCount++;
        const intr = this.checkInterruption(designatedFriendly, tgt, () =>
          this.actionSweep(activeTfId, targetTfId, hexId, { ...opts, _skipInterrupt: true, _intrPen: 0 })
        );
        if (intr.paused) return { ok: true };
        opts._intrPen = intr.penalty;
      }

      const intrPen = opts._intrPen || 0;
      const ctx = this.computeCombatContext(act, tgt, hexId, { isAirStrike: false, atkCoordTF, defCoordTF });
      const r = roll2d6();
      const sDice = [
        { color: "red", value: r.red },
        { color: "blue", value: r.blue },
      ];
      let baseSum = r.sum;
      if (this.state.activeBuffs.dieTo6 && act.side === this.state.playerSide) {
        if (r.red <= r.blue) sDice[0] = { color: "red", value: 6, tag: "改6" };
        else sDice[1] = { color: "blue", value: 6, tag: "改6" };
        baseSum = sDice[0].value + sDice[1].value;
        this.state.activeBuffs.dieTo6 = false;
      }
      let total = baseSum + ctx.mod + intrPen;
      if (this.state.scenarioNum === 0 && act.side === "kmt") {
        // Tutorial Step 6 safeguard: genuine Search Table result ("SH" for 5-9 sticks giving Red Evasive, or "MISS" for 10+ sticks) without dislodging TF-R1 from 1606!
        total = ctx.trajCount >= 10 ? 4 : 8;
      }

      const col = ctx.trajCount === 0 ? 0 : ctx.trajCount <= 4 ? 1 : ctx.trajCount <= 9 ? 2 : ctx.trajCount <= 15 ? 3 : 4;
      const row = total <= 4 ? 0 : total === 5 ? 1 : total <= 7 ? 2 : total <= 9 ? 3 : total <= 11 ? 4 : total === 12 ? 5 : 6;
      const SWEEP_TBL = [
        ["EL", "EL", "EL", "MISS", "MISS"],
        ["SH", "EL", "EL", "EL", "MISS"],
        ["SIG", "SH", "EL", "EL", "EL"],
        ["SIG", "SIG", "SH", "EL", "EL"],
        ["SK", "SIG", "SIG", "SH", "EL"],
        ["SK", "SK", "SIG", "SIG", "SH"],
        ["SK", "SK", "SK", "SIG", "SIG"],
      ];
      const res = SWEEP_TBL[row][col];
      const modStr = `${ctx.notes.join("、") || "無修正"}${intrPen ? `、中斷${intrPen}` : ""}`;
      const swDiceHtml = this.recordDiceRoll({
        label: `搜索包抄・${tgt.name}（航跡 ${ctx.trajCount}）`,
        side: act.side,
        dice: sDice,
        modText: modStr,
        totalText: `${total}`,
        outcomeText: `【${fmtResultZh(res)}】`,
      });
      this.checkDynamicWeatherFromPair(r.red, r.blue);

      if (this.state.scenarioNum !== 0 && r.red === 1 && r.blue === 1 && this.isWhiteOutOfProvince(act, hexId)) {
        this.state.stats.warlordMutinies++;
        this.log(
          "保存實力",
          act.side,
          `<b>⚠【軍閥省外保存實力】</b><b>${act.name}</b> 出省作戰竟擲出 ${swDiceHtml}（紅1＋藍1）！陽奉陰違原地停步放水，本次搜索直接落空！`
        );
        const tlEmpty = [...designatedFriendly, defCoordTF]
          .filter((t) => t && !this.isStation(t))
          .map((t) => ({ tfId: t.id, reasonLabel: "搜索時間推移", aiRefHex: hexId }));
        this.enqueueTimeLapse(tlEmpty, { kind: "SI", reason: "軍閥省外放水結尾" });
        return { ok: true };
      }

      this.log(
        "搜索包抄",
        act.side,
        `<b>${act.name}</b>${atkCoordTF ? `（協同 ${atkCoordTF.name}）` : ""} 搜索 ${hexLabel(hexId)} 之 <b>${tgt.name}</b>：航跡總數 <b>${
          ctx.trajCount
        }</b>｜${swDiceHtml} 修正（${modStr}）＝ <b>${total}</b> ➔ <b>【${fmtResultZh(res)}】</b>`
      );

      const tlItems = [...designatedFriendly, defCoordTF]
        .filter((t) => t && !this.isStation(t))
        .map((t) => ({ tfId: t.id, reasonLabel: "搜索時間推移", aiRefHex: hexId }));

      if (res === "MISS") {
        this.enqueueTimeLapse(tlItems, { kind: "SI", reason: "搜索包抄結尾" });
        return { ok: true };
      }

      if (res === "EL") {
        // True Atlantic Chase Early or Late (p. 52): Remove target hex segment!
        const idx = tgt.hexes.indexOf(hexId);
        if (tgt.hexes.length === 1) {
          tgt.isStation = true;
          tgt.intelHexes = [];
          tgt.evasive = 1;
          this.log("提早或延遲", tgt.side, `${tgt.name} 唯一木條被移除，於 ${hexLabel(hexId)} 轉為<b>收束點（圓柱）</b>並獲 1 枚迴避機動！`);
        } else if (idx === 0 || idx === tgt.hexes.length - 1) {
          tgt.hexes.splice(idx, 1);
          tgt.intelHexes = tgt.intelHexes.filter((h) => tgt.hexes.includes(h));
          if (tgt.contactHex === hexId) tgt.contactHex = null;
          tgt.evasive = 1;
          this.log("提早或延遲", tgt.side, `${tgt.name} 移除端點木條 ${hexLabel(hexId)}（未成缺口），獲得 1 枚<b>迴避機動</b>標記！`);
        } else if (idx > 0) {
          // Hole created! Keep shorter side by default (or if human attacker without enemy Evasive override, cut larger side!)
          const leftPart = tgt.hexes.slice(0, idx);
          const rightPart = tgt.hexes.slice(idx + 1);
          let keepPart;
          if (tgt.evasive > 0) {
            tgt.evasive = 0;
            keepPart = leftPart.length >= rightPart.length ? leftPart : rightPart;
            this.log("迴避搶選", tgt.side, `${tgt.name} 消耗<b>迴避機動</b>標記搶走缺口切段選擇權，保留較長一側（${keepPart.length} 根木條）！`);
          } else {
            keepPart = leftPart.length <= rightPart.length ? leftPart : rightPart;
            this.log("截斷軌跡", act.side, `${tgt.name} 於 ${hexLabel(hexId)} 被挖出缺口攔腰截斷，僅剩 <b>${keepPart.length}</b> 根木條！`);
          }
          tgt.hexes = keepPart;
          tgt.intelHexes = tgt.intelHexes.filter((h) => tgt.hexes.includes(h));
          if (tgt.contactHex && !tgt.hexes.includes(tgt.contactHex)) tgt.contactHex = null;
        }
        this.enqueueTimeLapse(tlItems, { kind: "SI", reason: "搜索包抄結尾" });
        return { ok: true };
      }

      if (res === "SH") {
        if (tgt.hexes.length <= 3) {
          tgt.evasive = 1;
          this.log("尾隨緊咬", tgt.side, `${tgt.name} 原本僅 ${tgt.hexes.length} 根木條（≤3），不移除木條並獲得 1 枚<b>迴避機動</b>！`);
        } else {
          const idx = tgt.hexes.indexOf(hexId);
          const start = Math.max(0, Math.min(idx - 1, tgt.hexes.length - 3));
          tgt.hexes = tgt.hexes.slice(start, start + 3);
          tgt.intelHexes = tgt.intelHexes.filter((h) => tgt.hexes.includes(h));
          if (tgt.contactHex && !tgt.hexes.includes(tgt.contactHex)) tgt.contactHex = null;
          this.log("尾隨緊咬", act.side, `${tgt.name} 軌跡被壓縮至含 ${hexLabel(hexId)} 在內的 <b>3 根木條</b>！`);
        }
        this.enqueueTimeLapse(tlItems, { kind: "SI", reason: "搜索包抄結尾" });
        return { ok: true };
      }

      if (res === "SIG") {
        const keepCt = tgt.contactHex === hexId ? hexId : null;
        tgt.hexes = [hexId];
        tgt.isStation = true;
        tgt.intelHexes = [];
        tgt.contactHex = keepCt;
        this.log("目視發現", act.side, `<b>${tgt.name}</b> 行蹤完全暴露，於 <b>${hexLabel(hexId)}</b> 收束轉為<b>收束點（圓柱）</b>！`);
        this.enqueueTimeLapse(tlItems, { kind: "SI", reason: "搜索包抄結尾" });
        return { ok: true };
      }

      // SK (Skirmish)
      if (this.getTimeLapseMP(act) > this.getTimeLapseMP(tgt)) {
        const ctfOnly = [atkCoordTF, defCoordTF]
          .filter((t) => t && !this.isStation(t))
          .map((t) => ({ tfId: t.id, reasonLabel: "協同時間推移", aiRefHex: hexId }));
        for (const it of ctfOnly) {
          const ctf = this.getTF(it.tfId);
          if (ctf) this.autoResolveTimeLapse(ctf, it.reasonLabel, hexId);
        }
        this.startBattle(act, tgt, hexId, { skirmish: true, surprise: false });
        return { ok: true, battleStarted: true };
      }
      tgt.contactHex = hexId;
      this.log("接觸鎖定", act.side, `${act.name} 速度未快於目標，改為於 ${hexLabel(hexId)} 對 ${tgt.name} 掛上<b>「接觸」</b>標記！`);
      this.enqueueTimeLapse(tlItems, { kind: "SI", reason: "搜索包抄結尾" });
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 6: ENGAGE (6. 圍殲交戰 — 僅限攻擊同格敵方「收束點圓柱」)
    // -----------------------------------------------------------------
    actionEngage(activeTfId, targetTfId, hexId, opts = {}) {
      const act = this.getTF(activeTfId);
      const tgt = this.getTF(targetTfId);
      if (!act || !tgt || !this.isStation(tgt) || tgt.hexes[0] !== hexId || !act.hexes.includes(hexId)) {
        return { ok: false, msg: "圍殲交戰的目標必須是同格的敵方「收束點（圓柱）」！" };
      }

      const useCoord = opts.useCoord !== undefined ? opts.useCoord : true;
      const { atkCoordTF, defCoordTF } = opts.atkCoordId
        ? { atkCoordTF: this.getTF(opts.atkCoordId), defCoordTF: null }
        : this.pickDefaultCoordinatingTF(act, tgt, hexId, useCoord);

      const designatedFriendly = [act, atkCoordTF].filter(Boolean);

      if (!opts._skipInterrupt) {
        this.state.actionCount++;
        const intr = this.checkInterruption(designatedFriendly, tgt, () =>
          this.actionEngage(activeTfId, targetTfId, hexId, { ...opts, _skipInterrupt: true, _intrPen: 0 })
        );
        if (intr.paused) return { ok: true };
        opts._intrPen = intr.penalty;
      }

      const intrPen = opts._intrPen || 0;
      const ctx = this.computeCombatContext(act, tgt, hexId, { isAirStrike: false, atkCoordTF, defCoordTF });
      const r = roll2d6();
      const eDice = [
        { color: "red", value: r.red },
        { color: "blue", value: r.blue },
      ];
      let baseSum = r.sum;
      if (this.state.activeBuffs.dieTo6 && act.side === this.state.playerSide) {
        if (r.red <= r.blue) eDice[0] = { color: "red", value: 6, tag: "改6" };
        else eDice[1] = { color: "blue", value: 6, tag: "改6" };
        baseSum = eDice[0].value + eDice[1].value;
        this.state.activeBuffs.dieTo6 = false;
      }
      let total = baseSum + ctx.mod + intrPen;
      if (this.state.scenarioNum === 0 && act.side === "red") {
        total = Math.max(11, total); // Tutorial safeguard: ensure LouShanGuan Engage opens Echelon Battle Board
      }

      const col = ctx.trajCount === 0 ? 0 : ctx.trajCount <= 4 ? 1 : ctx.trajCount <= 9 ? 2 : ctx.trajCount <= 13 ? 3 : 4;
      const row = total <= 6 ? 0 : total === 7 ? 1 : total === 8 ? 2 : total === 9 ? 3 : total <= 11 ? 4 : total === 12 ? 5 : 6;
      const ENG_TBL = [
        ["CT", "MISS", "MISS", "MISS", "MISS"],
        ["CLOS", "MISS", "MISS", "MISS", "MISS"],
        ["BAT", "MISS", "MISS", "MISS", "MISS"],
        ["BAT", "CLOS", "MISS", "MISS", "MISS"],
        ["SURP", "BAT", "CLOS", "MISS", "MISS"],
        ["SURP", "BAT", "CLOS", "CT", "MISS"],
        ["SURP", "SURP", "BAT", "CT", "CT"],
      ];
      let res = ENG_TBL[row][col];
      const modStr = `${ctx.notes.join("、") || "無修正"}${intrPen ? `、中斷${intrPen}` : ""}`;
      const engDiceHtml = this.recordDiceRoll({
        label: `圍殲交戰・${tgt.name}（航跡 ${ctx.trajCount}）`,
        side: act.side,
        dice: eDice,
        modText: modStr,
        totalText: `${total}`,
        outcomeText: `【${fmtResultZh(res)}】`,
      });
      this.checkDynamicWeatherFromPair(r.red, r.blue);

      if (this.state.scenarioNum !== 0 && r.red === 1 && r.blue === 1 && this.isWhiteOutOfProvince(act, hexId)) {
        this.state.stats.warlordMutinies++;
        this.log(
          "保存實力",
          act.side,
          `<b>⚠【軍閥省外保存實力】</b><b>${act.name}</b> 出省圍殲擲出 ${engDiceHtml}（紅1＋藍1）！陽奉陰違刻意放緩腳步、拒與紅軍硬拚，本次圍殲直接落空！`
        );
        const tlEmpty = [...designatedFriendly, defCoordTF]
          .filter((t) => t && !this.isStation(t))
          .map((t) => ({ tfId: t.id, reasonLabel: "圍殲時間推移", aiRefHex: hexId }));
        this.enqueueTimeLapse(tlEmpty, { kind: "VforI", reason: "軍閥省外放水結尾" });
        return { ok: true };
      }

      this.log(
        "圍殲交戰",
        act.side,
        `<b>${act.name}</b>${atkCoordTF ? `（協同 ${atkCoordTF.name}）` : ""} 圍殲 ${hexLabel(hexId)} 之 <b>${tgt.name}</b>：航跡總數 <b>${
          ctx.trajCount
        }</b>｜${engDiceHtml} 修正（${modStr}）＝ <b>${total}</b> ➔ <b>【${fmtResultZh(res)}】</b>`
      );

      // True Atlantic Chase Closing In (p. 51): strictly faster -> BATTLE, same or slower -> CONTACT!
      if (this.state.scenarioNum === 0 && act.side === "red" && hexId === "1707" && (res === "CT" || res === "MISS")) {
        res = "CLOS"; // Safety net if player plotted 10-15 sticks on TF-R1 in Step 2
      }
      if (res === "CLOS") {
        res = this.getTimeLapseMP(act) > this.getTimeLapseMP(tgt) ? "BAT" : "CT";
      }

      if (res === "BAT" || res === "SURP") {
        // Coordinating TFs do NOT enter Battle; they perform Time Lapse! Active TF & Target TF collapse to Stations AFTER Battle!
        for (const ctf of [atkCoordTF, defCoordTF]) {
          if (ctf && !this.isStation(ctf)) this.autoResolveTimeLapse(ctf, "協同時間推移", hexId);
        }
        const fasterSurprise = res === "SURP" && this.getTimeLapseMP(act) > this.getTimeLapseMP(tgt);
        this.startBattle(act, tgt, hexId, { skirmish: false, surprise: fasterSurprise });
        return { ok: true, battleStarted: true };
      }

      const tlItems = [...designatedFriendly, defCoordTF]
        .filter((t) => t && !this.isStation(t))
        .map((t) => ({ tfId: t.id, reasonLabel: "圍殲時間推移", aiRefHex: hexId }));

      if (res === "MISS") {
        this.enqueueTimeLapse(tlItems, { kind: "VforI", reason: "圍殲交戰結尾" });
      } else {
        tgt.contactHex = hexId;
        this.log("接觸鎖定", act.side, `對 <b>${tgt.name}</b> 掛上<b>「接觸」</b>標記！`);
        this.enqueueTimeLapse(tlItems, { kind: "VforI", reason: "圍殲交戰結尾" });
      }
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 7: AIR RECON & AIR STRIKE (7. 空軍偵察／轟炸 — 5 處史實機場 ≤ 3 格)
    // -----------------------------------------------------------------
    actionAirRecon(targetTfId, hexId) {
      const tgt = this.getTF(targetTfId);
      const h = HEXES[hexId];
      if (!tgt || tgt.side !== "red" || !tgt.hexes.includes(hexId)) return { ok: false, msg: "請選擇紅軍縱隊所在格" };
      if (h.fog) return { ok: false, msg: "≥5級烏蒙永久山霧格雲霧遮蔽，禁止空軍偵察！" };
      if (this.state.weather && this.state.weather.airGrounded) {
        return { ok: false, msg: "🌧 黔北濃霧停飛中！國軍五大機場全線暫停起降，須待下次主動權易手方能放晴起飛。" };
      }
      const airInfo = this.getNearestActiveAirbase(hexId);
      if (!airInfo) return { ok: false, msg: "目標超出國軍 5 座機場（重慶／貴陽／昆明／瀘州／宜賓）3 格航程！" };

      this.state.actionCount++;
      const basinMod = h.lv === 0 ? 1 : 0;
      let evMod = 0;
      if (tgt.evasive > 0) {
        tgt.evasive = 0;
        evMod = -1;
      }
      const r = roll2d6();
      const total = r.sum + airInfo.mod + basinMod + evMod;
      const modDesc = `機場＋${airInfo.mod}${basinMod ? "、盆地＋1" : ""}${evMod ? "、迴避－1" : ""}`;
      const arDiceHtml = this.recordDiceRoll({
        label: `空軍偵察・${tgt.name}`,
        side: "kmt",
        dice: [
          { color: "red", value: r.red },
          { color: "blue", value: r.blue },
        ],
        modText: modDesc,
        totalText: `${total}（需 ≥ 7）`,
        outcomeText: total >= 7 ? (this.isStation(tgt) ? "釘鎖掛上接觸" : "偵破掛上情報") : "偵察落空",
      });
      this.checkDynamicWeatherFromPair(r.red, r.blue);

      if (total >= 7) {
        if (!this.isStation(tgt)) {
          if (!tgt.intelHexes.includes(hexId)) tgt.intelHexes.push(hexId);
          this.log(
            "空軍偵察",
            "kmt",
            `<b>🛩️ 空軍偵察成功！</b>自 <b>${hexLabel(airInfo.airHex)}機場</b>（距 ${airInfo.dist} 格）起飛搜索 ${hexLabel(
              hexId
            )}：${arDiceHtml}（${modDesc}）＝ <b>${total} ≥ 7</b> ➔ 對 <b>${tgt.name}</b> 掛上<b>「情報」</b>標記！`
          );
        } else {
          tgt.contactHex = hexId;
          this.log(
            "空軍偵察",
            "kmt",
            `<b>🛩️ 空軍偵察釘鎖！</b>自 <b>${hexLabel(airInfo.airHex)}機場</b> 起飛釘住 ${hexLabel(hexId)} 之 <b>${
              tgt.name
            }</b> 收束點：${arDiceHtml}（${modDesc}）＝ <b>${total} ≥ 7</b> ➔ 掛上<b>「接觸」</b>標記！`
          );
        }
      } else {
        this.log(
          "空軍偵察",
          "kmt",
          `<b>🛩️ 空軍偵察落空</b>：自 <b>${hexLabel(airInfo.airHex)}機場</b> 起飛搜索 ${hexLabel(
            hexId
          )}：${arDiceHtml}（${modDesc}）＝ <b>${total} &lt; 7</b>，紅軍隱蔽密林躲過偵察！`
        );
      }

      this.promptInitiative("SI", "空軍偵察結尾");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true, success: total >= 7 };
    }

    actionAirStrike(targetTfId, hexId) {
      const tgt = this.getTF(targetTfId);
      const h = HEXES[hexId];
      if (!tgt || tgt.side !== "red" || !tgt.hexes.includes(hexId)) return { ok: false, msg: "請選擇紅軍縱隊所在格" };
      if (h.fog) return { ok: false, msg: "≥5級烏蒙永久山霧格禁止作為空襲目標！" };
      if (this.state.weather && this.state.weather.airGrounded) {
        return { ok: false, msg: "🌧 黔北濃霧停飛中！國軍五大機場全線暫停起降，須待下次主動權易手方能放晴起飛。" };
      }
      const airInfo = this.getNearestActiveAirbase(hexId);
      if (!airInfo) return { ok: false, msg: "目標超出國軍 5 座機場（重慶／貴陽／昆明／瀘州／宜賓）3 格航程！" };
      const airMod = airInfo.mod;

      this.state.actionCount++;
      this.state.stats.airStrikesTaken++;
      const ctx = this.computeCombatContext(null, tgt, hexId, { isAirStrike: true });
      const r = roll2d6();
      const total = r.sum + airMod + ctx.mod;

      const col = ctx.trajCount === 0 ? 0 : ctx.trajCount <= 4 ? 1 : ctx.trajCount <= 9 ? 2 : ctx.trajCount <= 15 ? 3 : 4;
      const row = total <= 6 ? 0 : total === 7 ? 1 : total === 8 ? 2 : total <= 10 ? 3 : total <= 12 ? 4 : total <= 14 ? 5 : 6;
      const AIR_TBL = [
        ["CT", "MISS", "MISS", "MISS", "MISS"],
        ["Hvs+CT", "Hvs", "MISS", "MISS", "MISS"],
        ["Hs+CT", "Hvs+CT", "Hvs", "MISS", "MISS"],
        ["H+CT", "Hs+CT", "Hvs+CT", "MISS", "MISS"],
        ["DMG+CT", "H+CT", "Hs+CT", "Hvs+CT", "MISS"],
        ["DMG+H", "DMG+CT", "H+CT", "Hs+CT", "CT"],
        ["DMG+H", "DMG+H", "DMG+CT", "H+CT", "Hs+CT"],
      ];
      const res = AIR_TBL[row][col];
      const modStr = `機場＋${airMod}${ctx.notes.length ? `、${ctx.notes.join("、")}` : ""}`;
      const asDiceHtml = this.recordDiceRoll({
        label: `空襲轟炸・${tgt.name}（航跡 ${ctx.trajCount}）`,
        side: "kmt",
        dice: [
          { color: "red", value: r.red },
          { color: "blue", value: r.blue },
        ],
        modText: modStr,
        totalText: `${total}`,
        outcomeText: `【${fmtResultZh(res)}】`,
      });
      this.checkDynamicWeatherFromPair(r.red, r.blue);
      this.log(
        "空襲轟炸",
        "kmt",
        `自 <b>${hexLabel(airInfo.airHex)}機場</b> 出動轟炸 ${hexLabel(hexId)} 之 <b>${tgt.name}</b>：航跡總數 <b>${
          ctx.trajCount
        }</b>｜${asDiceHtml}（${modStr}）＝ <b>${total}</b> ➔ <b>【${fmtResultZh(res)}】</b>`
      );
      this.applyHitCode(tgt, res, hexId, "空襲轟炸");
      this.promptInitiative("VforI", "空襲轟炸結尾");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 8: GUERRILLA / STEALTH (8. 游擊偵察與伏擊 — 嚴格遵守原版攻擊限制！)
    // -----------------------------------------------------------------
    actionGuerrilla(guerrillaTfId, targetTfId, hexId, mode = "ambush", freeKeepInit = false) {
      const g = this.getTF(guerrillaTfId);
      const tgt = this.getTF(targetTfId);
      if (!g || !tgt || !g.hexes.includes(hexId) || !tgt.hexes.includes(hexId)) {
        return { ok: false, msg: "須選擇同格之游擊隊與敵方縱隊" };
      }

      if (mode === "intel") {
        if (this.isStation(tgt)) {
          return { ok: false, msg: "敵方已是收束點（圓柱），無須再掛情報標記（可直接發動游擊伏擊或圍殲交戰）！" };
        }
        if (!tgt.intelHexes.includes(hexId)) tgt.intelHexes.push(hexId);
        this.state.actionCount++;
        this.log("游擊偵察", g.side, `<b>${g.name}</b> 於 ${hexLabel(hexId)} 偵察鎖定 <b>${tgt.name}</b>，掛上<b>「情報」</b>標記！`);
        if (!freeKeepInit) this.promptInitiative("VforI", "游擊偵察結尾");
        this.emit();
        return { ok: true };
      }

      // True Atlantic Chase Stealth Attack Restriction (p. 42): target MUST be a Station OR have Intel/Contact in hexId!
      const legalStealthTarget = this.isStation(tgt) || tgt.intelHexes.includes(hexId) || tgt.contactHex === hexId;
      if (!legalStealthTarget) {
        return {
          ok: false,
          msg: "依隱密伏擊規則：目標若是木條軌跡，該格必須已附有「情報」或「接觸」標記才可伏擊！（請先選「游擊偵察」掛上情報）",
        };
      }

      const h = HEXES[hexId];
      const tgtMp = this.getTimeLapseMP(tgt);
      let mod = (h.lv >= 4 ? 2 : 0) + (tgtMp <= 2 ? 2 : 0) + (freeKeepInit ? 2 : 0);
      const traj = this.getStickCount(tgt);
      const r = roll2d6();
      const total = r.sum + mod;
      const col = traj === 0 ? 0 : traj === 1 ? 1 : traj <= 3 ? 2 : traj <= 6 ? 3 : 4;
      const row = total <= 7 ? 0 : total <= 9 ? 1 : total <= 11 ? 2 : total === 12 ? 3 : total === 13 ? 4 : 5;
      const G_TBL = [
        ["MISS", "MISS", "MISS", "MISS", "MISS"],
        ["Hvs", "MISS", "MISS", "MISS", "MISS"],
        ["Hs", "Hvs", "MISS", "MISS", "MISS"],
        ["H", "Hs", "MISS", "MISS", "MISS"],
        ["H+CT", "H", "Hvs", "MISS", "MISS"],
        ["DMG+CT", "H+CT", "Hs", "Hvs", "MISS"],
      ];
      const res = G_TBL[row][col];
      const gDiceHtml = this.recordDiceRoll({
        label: `游擊伏擊・${tgt.name}`,
        side: g.side,
        dice: [
          { color: "red", value: r.red },
          { color: "blue", value: r.blue },
        ],
        modText: mod ? `＋${mod}` : "無修正",
        totalText: `${total}`,
        outcomeText: `【${fmtResultZh(res)}】`,
      });
      this.checkDynamicWeatherFromPair(r.red, r.blue);
      this.state.actionCount++;
      this.log("游擊伏擊", g.side, `<b>${g.name}</b> 於 ${hexLabel(hexId)} 伏擊 <b>${tgt.name}</b>：${gDiceHtml}${mod ? `＋${mod}` : ""} ＝ <b>${total}</b> ➔ <b>【${fmtResultZh(res)}】</b>`);
      this.applyHitCode(tgt, res, hexId, "游擊伏擊");
      if (!freeKeepInit) this.promptInitiative("VforI", "游擊伏擊結尾");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 9: COMPLETION / BREAKOUT (9. 戰略突圍 — 對手先 SI，失敗則突圍取消並做時間推移！)
    // -----------------------------------------------------------------
    canAttemptBreakout(tf) {
      if (!tf || tf.offmap || tf.eliminated || tf.completed) return { ok: false, msg: "此縱隊無法突圍" };
      if (this.getStickCount(tf) > 6) return { ok: false, msg: "戰略突圍要求圓柱或場上木條數 ≤ 6 根（請先收短軌跡）" };
      if (tf.intelHexes.length > 0) return { ok: false, msg: "軌跡附有「情報」標記時不可執行戰略突圍（請先藉由時間推移拔除情報段）" };
      const st = this.state.scenario.structured;
      const targets = st.breakoutHexes || [];
      const hitHex = tf.hexes.find((h) => targets.includes(h));
      if (!hitHex) {
        return { ok: false, msg: `縱隊尚未位於本劇本指定之突圍／會師目標格（目標：${targets.map(hexLabel).join("、")}）` };
      }
      if (st.minRvForBreakout && this.state.markers.rvRemovedCount < st.minRvForBreakout) {
        return { ok: false, msg: `本劇本須先至少啟動 ${st.minRvForBreakout} 處「會合點」後方可突圍！` };
      }
      return { ok: true, hitHex };
    }

    actionBreakout(tfId) {
      const tf = this.getTF(tfId);
      const chk = this.canAttemptBreakout(tf);
      if (!chk.ok) return { ok: false, msg: chk.msg };
      const hitHex = chk.hitHex;

      this.state.actionCount++;
      this.log("宣告突圍", tf.side, `<b>${tf.name}</b> 於 <b>${hexLabel(hitHex)}</b> 宣告執行【戰略突圍】！非主動方先進行<b>奪取主動權（奪權）</b>攔截檢定！`);
      this.promptInitiative("SI", `攔截 ${tf.name} 戰略突圍`, { isCompletionAttempt: true, completionTfId: tf.id, completionHex: hitHex });
      this.emit();
      return { ok: true };
    }

    finalizeCompletionAttempt(tfId, completionHex, opponentSeizedInitiative) {
      const tf = this.getTF(tfId);
      if (!tf || tf.eliminated || tf.completed) return;
      if (!opponentSeizedInitiative) {
        // Completion SUCCEEDS! Active player retains Initiative!
        if (tf.unidentified) this.identifyTF(tf);
        if (!tf.eliminated) {
          tf.completed = true;
          tf.hexes = [];
          tf.isStation = false;
          this.log("戰略突圍成功", tf.side, `<b>★ 對手攔截未果！${tf.name} 成功於 ${hexLabel(completionHex)} 完成戰略突圍／勝利會師，我方保留主動權！</b>`);
        }
        this.checkScenarioTriggers();
      } else {
        // Completion FAILS! TF performs Time Lapse, and opponent now holds Initiative!
        this.log("突圍遭攔截", this.state.initiative, `<b>對手奪取主動權成功！${tf.name} 戰略突圍失敗，留在場上執行時間推移！</b>`);
        if (!this.isStation(tf)) {
          this.autoResolveTimeLapse(tf, "突圍失敗時間推移", completionHex);
        }
      }
    }

    // -----------------------------------------------------------------
    // IDENTIFICATION & DAMAGE
    // -----------------------------------------------------------------
    identifyTF(tf) {
      if (!tf || !tf.unidentified) return tf;
      const poolMap = this.state.scenario.structured.identifyPool || {};
      const roll = d6();
      const idHtml = this.recordDiceRoll({
        label: `縱隊辨識・${tf.name}`,
        side: tf.side,
        dice: [{ color: tf.side === "red" ? "red" : "blue", value: roll }],
        totalText: `${roll}`,
        outcomeText: "查閱縱隊辨識表",
      });

      if (poolMap.red_unique && tf.side === "red") {
        const candidates = poolMap.red_unique.filter((item) => !this.state.revealedUniqueKeys.includes(item.key));
        const unidRemaining = this.state.tfs.filter((t) => !t.offmap && !t.eliminated && t.side === "red" && t.unidentified).length;
        const maoItem = candidates.find((c) => c.isHQ);
        let picked = null;
        if (maoItem && unidRemaining <= 1) {
          picked = maoItem;
        } else if (candidates.length > 0) {
          let acc = 0;
          const totalW = candidates.reduce((s, c) => s + (c.weight || 1), 0);
          const target = ((roll - 1) % totalW) + 1;
          for (const c of candidates) {
            acc += c.weight || 1;
            if (target <= acc) {
              picked = c;
              break;
            }
          }
        }
        if (!picked) picked = poolMap.red_unique[poolMap.red_unique.length - 1];
        this.state.revealedUniqueKeys.push(picked.key);
        if (picked.fake) {
          tf.unidentified = false;
          tf.eliminated = true;
          tf.hexes = [];
          this.log("縱隊辨識", "red", `${idHtml} ➔ ${picked.msg}`);
          return tf;
        }
        tf.unidentified = false;
        tf.leaders = [...picked.leaders];
        tf.cubes = picked.cubes;
        tf.name = picked.name || tf.name;
        tf.isHQ = Boolean(picked.isHQ);
        this.log(
          "縱隊辨識",
          "red",
          `迷霧揭曉（${idHtml}）：<b>${tf.name}（${tf.leaders.join("、")}｜${tf.cubes} 顆紅木塊 ≈ ${this.getTroopHeadcount(tf)}人 → ${this.getTimeLapseMP(tf)} 點）</b>！`
        );
        return tf;
      }

      const subPool = poolMap[tf.id] || poolMap[tf.stick] || poolMap.white || poolMap.blue;
      if (!subPool) {
        tf.unidentified = false;
        tf.cubes = 5;
        tf.name = TF_DEFAULT_NAMES[tf.id] || tf.id;
        return tf;
      }

      const entry = subPool.find((row) => row.range && row.range.includes(roll)) || subPool[subPool.length - 1];
      if (entry.fake) {
        tf.unidentified = false;
        tf.eliminated = true;
        tf.hexes = [];
        this.log("虛驚情報", tf.side, `${idHtml} ➔ <b>${entry.msg}</b>`);
        return tf;
      }

      tf.unidentified = false;
      const activeLeaders = new Set(this.state.tfs.flatMap((t) => (t.id !== tf.id && !t.eliminated ? t.leaders : [])));
      const assigned = (entry.leaders || []).filter((l) => !activeLeaders.has(l));
      tf.leaders = assigned;
      tf.cubes = entry.cubes;
      tf.stick = entry.stick || tf.stick;
      if (entry.prov) tf.provOverride = entry.prov;
      if (typeof entry.tac === "number") tf.tacOverride = entry.tac;
      tf.name = entry.name || (assigned.length ? `${assigned[0]}縱隊` : TF_DEFAULT_NAMES[tf.id] || "獨立旅");
      if (this.state.scenarioNum === 7 && tf.stick === "white") {
        this.state.chuanCipherBroken = true;
      }
      this.log(
        "縱隊辨識",
        tf.side,
        `擲《縱隊辨識表》${idHtml} ➔ 揭露為 <b>${tf.name}</b>（${tf.cubes} 顆木塊 ≈ ${this.getTroopHeadcount(tf)}人 → 移除軌跡 <b>${this.getTimeLapseMP(tf)} 點</b>）！`
      );
      return tf;
    }

    applyHitCode(targetTF, codeStr, hexId, sourceLabel) {
      if (codeStr === "MISS") return;
      if (codeStr.includes("CT")) {
        targetTF.contactHex = hexId;
      }
      let dmg = 0;
      const tokens = codeStr.split("+");
      for (const tok of tokens) {
        if (tok === "DMG") dmg += 2;
        else if (tok === "H") dmg += 1;
        else if (tok === "Hs") {
          if (targetTF.unidentified) this.identifyTF(targetTF);
          if (!targetTF.eliminated && this.getTimeLapseMP(targetTF) <= 3) dmg += 1;
        } else if (tok === "Hvs") {
          if (targetTF.unidentified) this.identifyTF(targetTF);
          if (!targetTF.eliminated && this.getTimeLapseMP(targetTF) <= 2) dmg += 1;
        }
      }
      if (dmg > 0) {
        if (targetTF.unidentified) this.identifyTF(targetTF);
        if (!targetTF.eliminated) this.loseCubes(targetTF, dmg, sourceLabel, hexId);
      } else if (codeStr.includes("Hs") || codeStr.includes("Hvs")) {
        this.log("輕兵閃避", targetTF.side, `<b>${targetTF.name}</b> 機動輕快（${this.getTimeLapseMP(targetTF)} 點移動力），閃避針對重兵團之轟炸／遲滯命中！`);
      }
    }

    loseCubes(tf, count, reason, hexId = null) {
      if (tf.eliminated || count <= 0) return 0;
      const hCheck = hexId || tf.hexes[tf.hexes.length - 1];
      const dongTF =
        tf.side === "red"
          ? this.state.tfs.find(
              (o) => !o.offmap && !o.eliminated && o.leaders.includes("董振堂") && this.state.leaderUses["董振堂"] > 0 && o.hexes.includes(hCheck)
            )
          : null;
      if (dongTF && (tf.isHQ || tf.cubes <= count || dongTF.id === tf.id)) {
        this.state.leaderUses["董振堂"]--;
        const blocked = Math.min(2, count);
        count -= blocked;
        this.log("殿後鐵盾", "red", `<b>董振堂【殿後鐵盾】</b>發動！為 <b>${tf.name}</b> 擋下 ${blocked} 顆紅木塊戰損！`);
        if (count <= 0) return 0;
      }

      const actual = Math.min(tf.cubes, count);
      tf.cubes -= actual;
      this.recordCubeLossStats(tf, actual);

      this.log(
        "戰損結算",
        tf.side,
        `<b>${tf.name}</b> 因${reason}拔除 <b>${actual}</b> 顆 10 公釐 木塊（剩餘 <b>${tf.cubes}</b> 顆${
          tf.cubes > 0 ? ` ≈ ${this.getTroopHeadcount(tf)}人 → ${this.getTimeLapseMP(tf)} 點` : ""
        }）！`
      );

      this.checkWujiangBridgeCut(tf, actual);

      if (tf.cubes <= 0) {
        tf.eliminated = true;
        tf.hexes = [];
        tf.isStation = false;
        if (tf.side === "red") this.state.stats.redEliminated++;
        else this.state.stats.kmtEliminated++;
        this.log("縱隊潰散", tf.side, `<b>✖ ${tf.name} 兵力木塊歸 0，全隊潰散移出戰場！</b>`);
      }
      return actual;
    }

    recordCubeLossStats(tf, actual) {
      if (actual <= 0) return;
      if (tf.side === "red") {
        this.state.stats.redCubesLost += actual;
        if (tf.isHQ) this.state.stats.redHQLost += actual;
      } else {
        this.state.stats.kmtCubesLost += actual;
        if (tf.stick === "blue") this.state.stats.kmtBlueLost += actual;
        else this.state.stats.kmtWhiteLost += actual;
      }
    }

    checkWujiangBridgeCut(tf, actual) {
      if (
        this.state.scenarioNum === 4 &&
        tf.id === "TF-B2" &&
        actual > 0 &&
        !this.state.stats.wujiangBridgeCut &&
        tf.cubes > 0 &&
        tf.hexes.some((h) => ["1708", "1608", "1808", "1707"].includes(h))
      ) {
        const cutRoll = d6();
        const cutHtml = this.recordDiceRoll({
          label: "吳奇偉烏江浮橋動搖檢定",
          side: "kmt",
          dice: [{ color: "blue", value: cutRoll }],
          totalText: `${cutRoll}（≥4 砍橋）`,
          outcomeText: cutRoll >= 4 ? "提前砍斷烏江浮橋" : "浮橋暫保未斷",
        });
        if (cutRoll >= 4) {
          this.state.stats.wujiangBridgeCut = true;
          this.state.markers.burnedFerries.add(edgeKey("1708", "1709"));
          const extra = Math.min(tf.cubes, 2);
          tf.cubes -= extra;
          this.recordCubeLossStats(tf, extra);
          this.log("砍斷浮橋", "red", `<b>史實名場面觸發（${cutHtml} ≥ 4）！</b>吳奇偉驚慌下令<b>提前砍斷烏江浮橋</b>！北岸半渡部隊再損 ${extra} 顆藍木塊，烏江渡斷絕！`);
        }
      }
    }

    // -----------------------------------------------------------------
    // OPTION A + v5.0 ADVANCED: MULTI-ECHELON 3-ZONE MOUNTAIN BATTLE BOARD
    // (前衛遮蔽線、致命戰損、標定射界＋1、多縱隊第 2 輪馳援入場、國軍碉堡掩護與軍閥省外雙 1 保存實力)
    // -----------------------------------------------------------------
    buildEchelonsForTF(tf, initZone, initCover, isReinforcement = false) {
      const list = [];
      let rem = tf.cubes;
      let idx = 0;
      const leaderTag = tf.leaders[0] || tf.name;
      while (rem > 0) {
        const c = Math.min(3, rem);
        rem -= c;
        list.push({
          id: `${tf.id}-E${idx + 1}`,
          ownerTfId: tf.id,
          side: tf.side,
          stick: tf.stick,
          label: idx === 0 ? `${leaderTag}第1主力梯隊` : `${tf.name}第${idx + 1}梯隊`,
          cubes: c,
          zone: initZone, // 0=遠區(Far), 1=近區(Near), 2=共同貼近區(Close)
          prevZone: initZone,
          movedLastRound: false,
          lastTargetId: null,
          cover: initCover,
          hasLeader: idx === 0,
          isReinforcement,
          flankUsed: false,
          targetId: null,
        });
        idx++;
      }
      return list;
    }

    isEchelonScreened(ech, sideEchelons) {
      if (!ech || ech.cubes <= 0 || ech.zone !== 0 || !ech.hasLeader) return false;
      return sideEchelons.some((o) => o.cubes > 0 && o.id !== ech.id && o.zone >= 1);
    }

    getLegalBattleTargets(enemyEchelons) {
      const alive = enemyEchelons.filter((e) => e.cubes > 0);
      const unscreened = alive.filter((e) => !this.isEchelonScreened(e, enemyEchelons));
      return unscreened.length > 0 ? unscreened : alive;
    }

    /**
     * Exact Atlantic Chase 4-Range Matrix (Rulebook p. 57):
     *   Far(0) <-> Far(0)         = EXTREME (3d6 pick low 2)
     *   Far(0) <-> Near(1)/Close(2) = LONG  (2d6!)
     *   Near(1) <-> Near(1)       = SHORT   (2d6)
     *   Close(2) <-> Near(1)/Close(2) = POINT_BLANK (3d6 pick high 2)
     */
    getBattleRange(zA, zB) {
      if (zA === 0 && zB === 0) return { code: "EXTREME", label: "極遠 (擲三骰取低2)", mode: "low2" };
      if (zA === 0 || zB === 0) return { code: "LONG", label: "遠距 (擲兩骰)", mode: "2d6" };
      if (zA === 1 && zB === 1) return { code: "SHORT", label: "近距 (擲兩骰)", mode: "2d6" };
      return { code: "POINT_BLANK", label: "貼近肉搏 (擲三骰取高2)", mode: "high2" };
    }

    assignDefaultTargets(echelons, enemyEchelons) {
      const legalEnemies = this.getLegalBattleTargets(enemyEchelons);
      if (legalEnemies.length === 0) return;
      for (const ech of echelons) {
        if (ech.cubes <= 0) continue;
        if (ech.targetId && legalEnemies.some((e) => e.id === ech.targetId)) continue;
        // Prefer maintaining Zeroed-In Fire if still legal, else target closest/weakest legal enemy!
        const zeroKeep = ech.lastTargetId && !ech.movedLastRound ? legalEnemies.find((e) => e.id === ech.lastTargetId && !e.movedLastRound) : null;
        if (zeroKeep) {
          ech.targetId = zeroKeep.id;
          continue;
        }
        const best = [...legalEnemies].sort((a, b) => b.zone - a.zone || a.cubes - b.cubes)[0];
        ech.targetId = best.id;
      }
    }

    startBattle(actTF, tgtTF, hexId, { skirmish = false, surprise = false }) {
      if (actTF.unidentified) this.identifyTF(actTF);
      if (tgtTF.unidentified) this.identifyTF(tgtTF);
      if (actTF.eliminated || tgtTF.eliminated) {
        this.promptInitiative("VforI", "虛驚情報解除後爭奪主動權");
        this.emit();
        return;
      }

      const redTF = actTF.side === "red" ? actTF : tgtTF;
      const kmtTF = actTF.side === "kmt" ? actTF : tgtTF;
      const h = HEXES[hexId];
      const maxRounds = skirmish ? 1 : h.fog ? 2 : 3;

      const defSide = tgtTF.side;
      let redCover = defSide === "red" && h.pass && !surprise ? 1 : 0;
      let kmtCover = defSide === "kmt" && h.pass && !surprise ? 1 : 0;
      const hasPillbox = Boolean(this.state.markers.pillboxes && this.state.markers.pillboxes.has(hexId) && !surprise);
      if (hasPillbox) {
        kmtCover = Math.min(2, kmtCover + 1);
      }
      if (this.state.scenarioNum === 4 && hexId === "1707" && redTF.leaders.includes("彭德懷")) {
        kmtCover = 0;
        this.log("點蒼山奇襲", "red", `<b>彭德懷翻越點蒼山側擊！</b>無視婁山關黔軍首輪關隘掩護！`);
      }
      if (!surprise && (kmtTF.leaders.includes("周渾元") || kmtTF.leaders.includes("何鍵"))) {
        kmtCover = Math.max(kmtCover, 2);
      }

      // Surprise setup (Rulebook p. 55): if attacker faster, attacker places target ships in Near or Far (no cover!)
      const redInitZone = surprise && actTF.side === "kmt" ? 1 : 0;
      const kmtInitZone = surprise && actTF.side === "red" ? 1 : 0;

      const redEchelons = this.buildEchelonsForTF(redTF, redInitZone, redCover);
      const kmtEchelons = this.buildEchelonsForTF(kmtTF, kmtInitZone, kmtCover);
      this.assignDefaultTargets(redEchelons, kmtEchelons);
      this.assignDefaultTargets(kmtEchelons, redEchelons);

      // v5.0 Rule #9: Queue up to 1 co-located friendly TF per side for 2nd-Round Reinforcement!
      const redReinf = skirmish
        ? []
        : this.findCoordinatingCandidates("red", redTF.id, hexId)
            .sort((a, b) => b.cubes - a.cubes)
            .slice(0, 1)
            .map((t) => t.id);
      const kmtReinf = skirmish
        ? []
        : this.findCoordinatingCandidates("kmt", kmtTF.id, hexId)
            .sort((a, b) => b.cubes - a.cubes)
            .slice(0, 1)
            .map((t) => t.id);

      const redMp = this.getTimeLapseMP(redTF);
      const kmtMp = this.getTimeLapseMP(kmtTF);
      const inactSide = this.state.initiative === "red" ? "kmt" : "red";
      const slowerSide = redMp < kmtMp ? "red" : kmtMp < redMp ? "kmt" : inactSide;

      const reinfNames = [...redReinf, ...kmtReinf]
        .map((id) => this.getTF(id))
        .filter(Boolean)
        .map((t) => t.name);

      this.state.battlesFought = (this.state.battlesFought || 0) + 1;
      this.state.battle = {
        hexId,
        round: 1,
        maxRounds,
        skirmish,
        surprise,
        hasPillbox,
        attackerSide: actTF.side,
        redId: redTF.id,
        kmtId: kmtTF.id,
        participatingTfIds: { red: [redTF.id], kmt: [kmtTF.id] },
        pendingReinforcements: { red: redReinf, kmt: kmtReinf },
        escapedCubesByTf: {},
        criticalBreakPen: { red: 0, kmt: 0 },
        redEchelons,
        kmtEchelons,
        redEscapedCubes: 0,
        kmtEscapedCubes: 0,
        kmtWarlordHurt: false,
        slowerSide,
        aiManeuverDone: false,
        phase: "fire", // 'fire' -> 'maneuver' -> 'breakaway'
        roundLog: [
          `<b>${hexLabel(hexId)}</b> 三區梯隊野戰開打（上限 ${maxRounds} 輪${surprise ? "｜★奇襲先攻！" : ""}${
            hasPillbox ? "｜🏰 國軍碉堡掩護 －1" : ""
          }）：紅方分 <b>${redEchelons.length}</b> 個梯隊（共 ${redTF.cubes} 塊）對國方分 <b>${kmtEchelons.length}</b> 個梯隊（共 ${kmtTF.cubes} 塊）${
            reinfNames.length > 0 ? `｜⏳ 第 2 輪待命馳援：<b>${reinfNames.join("、")}</b>` : ""
          }`,
        ],
      };
      this.emit();
    }

    setBattleEchelonTarget(echId, targetEchId) {
      const b = this.state.battle;
      if (!b) return;
      const all = [...b.redEchelons, ...b.kmtEchelons];
      const ech = all.find((e) => e.id === echId);
      if (!ech) return;
      const enemyEchs = ech.side === "red" ? b.kmtEchelons : b.redEchelons;
      const tgt = enemyEchs.find((e) => e.id === targetEchId);
      if (tgt && this.isEchelonScreened(tgt, enemyEchs)) {
        return { ok: false, msg: "🛡 該敵方旗艦梯隊正受近區／貼近區友軍【前衛遮蔽線】掩護，須先擊潰或逼退前衛梯隊！" };
      }
      ech.targetId = targetEchId;
      this.emit();
      return { ok: true };
    }

    ensureFlagshipLeader(echelons) {
      if (echelons.some((e) => e.cubes > 0 && e.hasLeader)) return;
      const survivor = [...echelons].filter((e) => e.cubes > 0).sort((a, b) => b.cubes - a.cubes)[0];
      if (survivor) survivor.hasLeader = true;
    }

    resolveSideVolley(firingEchelons, enemyEchelons, firingTF, enemyTF, hexId) {
      const b = this.state.battle;
      const h = HEXES[hexId];
      const legalEnemies = this.getLegalBattleTargets(enemyEchelons);
      const anyScreened = enemyEchelons.some((e) => this.isEchelonScreened(e, enemyEchelons));

      this.assignDefaultTargets(firingEchelons, enemyEchelons);
      const pendingHits = [];

      for (const ech of firingEchelons) {
        if (ech.cubes <= 0) continue;
        const echTF = this.getTF(ech.ownerTfId) || firingTF;
        let tgt = legalEnemies.find((e) => e.id === ech.targetId && e.cubes > 0);
        if (!tgt) {
          if (anyScreened && ech.targetId && enemyEchelons.some((e) => e.id === ech.targetId && e.cubes > 0)) {
            this.state.stats.screenBlockedCount++;
          }
          tgt = legalEnemies[0];
        }
        if (!tgt) continue;
        const tgtTF = this.getTF(tgt.ownerTfId) || enemyTF;

        const tac = this.getTacticalVal(echTF);
        const enemyMp = this.getTimeLapseMP(tgtTF);
        const homeProv = echTF.stick === "white" ? this.getHomeProvince(echTF) : null;
        const homeBonus = homeProv && homeProv === h.prov && !echTF.leaders.includes("王家烈") ? 1 : 0;

        const rng = this.getBattleRange(ech.zone, tgt.zone);
        const sideDieColor = echTF.side === "red" ? "red" : "blue";
        let diceObjs;
        let rollVal;
        if (rng.mode === "low2" || rng.mode === "high2") {
          const r3 = roll3d6Pick(rng.mode, sideDieColor);
          diceObjs = r3.dice;
          rollVal = r3.sum;
        } else {
          const r2 = roll2d6();
          diceObjs = [
            { color: "red", value: r2.red },
            { color: "blue", value: r2.blue },
          ];
          rollVal = r2.sum;
        }

        if (this.state.activeBuffs.dieTo6 && echTF.side === this.state.playerSide && ech.hasLeader) {
          const keptIdx = diceObjs
            .map((d, idx) => ({ d, idx }))
            .filter((x) => !x.d.dropped)
            .sort((a, b) => a.d.value - b.d.value)[0];
          if (keptIdx && keptIdx.d.value < 6) {
            keptIdx.d.value = 6;
            keptIdx.d.tag = "改6";
            rollVal = diceObjs.reduce((acc, d) => acc + (d.dropped ? 0 : d.value), 0);
          }
          this.state.activeBuffs.dieTo6 = false;
        }

        const keptDice = diceObjs.filter((d) => !d.dropped);
        const isNaturalDouble1 = keptDice.length === 2 && keptDice[0].value === 1 && keptDice[1].value === 1;
        const isNaturalDouble6 = keptDice.length === 2 && keptDice[0].value === 6 && keptDice[1].value === 6;

        // v5.0 Rule #4: White Warlord Out-of-Province Natural Double-1 "保存實力"
        if (this.state.scenarioNum !== 0 && isNaturalDouble1 && this.isWhiteOutOfProvince(echTF, hexId)) {
          this.state.stats.warlordMutinies++;
          ech.zone = Math.max(0, ech.zone - 1);
          ech.lastTargetId = null;
          const mDiceHtml = this.recordDiceRoll({
            label: `${ech.label}【省外保存實力】`,
            side: echTF.side,
            dice: diceObjs,
            modText: "出省軍閥雙1",
            totalText: "停火後撤",
            outcomeText: "陽奉陰違・取消射擊並後撤 1 區",
          });
          pendingHits.push({
            echLabel: ech.label,
            tgt,
            tgtTF,
            rngLabel: rng.label,
            rollVal,
            diceHtml: mDiceHtml,
            cubeGv: ech.cubes,
            total: 2,
            hits: 0,
            critical: false,
            zeroedBonus: 0,
            warlordMutiny: true,
          });
          continue;
        }

        const cubeGv = ech.cubes; // 1..3 cubes = +1..+3 direct combat power!
        const blueArtillery = ech.stick === "blue" && (rng.code === "EXTREME" || rng.code === "LONG") ? 1 : 0;
        const blackLight = ech.stick === "black" ? -1 : 0;
        const leaderMod = ech.hasLeader ? tac + homeBonus : 0;
        const slowTargetMod = enemyMp <= 2 ? 1 : enemyMp === 3 && (rng.code === "SHORT" || rng.code === "POINT_BLANK") ? 1 : 0;
        const zeroedBonus = b && b.round >= 2 && ech.lastTargetId === tgt.id && !tgt.movedLastRound ? 1 : 0;
        if (zeroedBonus > 0) this.state.stats.zeroedInShots++;
        const ownSmokePen = ech.cover > 0 ? 1 : 0;
        const tgtCoverPen = tgt.cover || 0;

        const modParts = [`木塊＋${cubeGv}`];
        if (blueArtillery) modParts.push("中央火砲＋1");
        if (blackLight) modParts.push("輕武器－1");
        if (leaderMod > 0) modParts.push(`將領＋${leaderMod}`);
        else if (leaderMod < 0) modParts.push(`將領${leaderMod}`);
        if (slowTargetMod) modParts.push("慢速目標＋1");
        if (zeroedBonus) modParts.push("🎯標定射界＋1");
        if (ownSmokePen) modParts.push("己方掩護－1");
        if (tgtCoverPen) modParts.push(`敵掩護－${tgtCoverPen}`);

        const total = rollVal + cubeGv + blueArtillery + blackLight + leaderMod + slowTargetMod + zeroedBonus - ownSmokePen - tgtCoverPen;
        let hits = total >= 12 ? 2 : total >= 9 ? 1 : 0;
        let critical = false;
        if (this.state.scenarioNum !== 0 && hits > 0 && (isNaturalDouble6 || total >= 14)) {
          critical = true;
          hits += 1;
          this.state.stats.criticalHits++;
        }

        const diceHtml = this.recordDiceRoll({
          label: `${ech.label} ➔ ${tgt.label}［${rng.label}］`,
          side: echTF.side,
          dice: diceObjs,
          modText: modParts.join("、"),
          totalText: `${total}`,
          outcomeText: critical
            ? `💥 致命重創！拔掉 ${hits} 顆木塊（敵脫離－2）`
            : hits > 0
            ? `命中！拔掉 ${hits} 顆木塊`
            : "未命中（需 ≥ 9）",
        });

        ech.lastTargetId = tgt.id;

        pendingHits.push({
          echLabel: ech.label,
          tgt,
          tgtTF,
          rngLabel: rng.label,
          rollVal,
          diceHtml,
          cubeGv,
          total,
          hits,
          critical,
          zeroedBonus,
          warlordMutiny: false,
        });
      }
      return pendingHits;
    }

    applyVolleyHits(hitsList, enemyTF, enemyEchelons, b, stepTag = "射擊") {
      let totalLost = 0;
      const enemySide = enemyTF.side;
      for (const h of hitsList) {
        const tgtTF = h.tgtTF || enemyTF;
        if (h.warlordMutiny) {
          b.roundLog.push(
            `⚠【省外保存實力】<b>${h.echLabel}</b> 出省作戰擲出雙1 ${h.diceHtml}，陽奉陰違取消射擊並擅自後撤 1 區！`
          );
          continue;
        }
        if (h.hits > 0 && h.tgt.cubes > 0) {
          const actual = Math.min(h.tgt.cubes, h.hits);
          h.tgt.cubes -= actual;
          totalLost += actual;
          if (tgtTF.stick === "white") b.kmtWarlordHurt = true;
          this.recordCubeLossStats(tgtTF, actual);
          if (h.critical) {
            if (!b.criticalBreakPen) b.criticalBreakPen = { red: 0, kmt: 0 };
            b.criticalBreakPen[enemySide] = (b.criticalBreakPen[enemySide] || 0) + 2;
          }
          b.roundLog.push(
            `【${stepTag}】<b>${h.echLabel}</b>（${h.cubeGv}塊${h.zeroedBonus ? "・🎯標定＋1" : ""}）➔ ${h.tgt.label}［${h.rngLabel}］${
              h.diceHtml
            } 總和 <b>${h.total}</b>：${h.critical ? "<b>💥 致命重創！</b>" : ""}<b>打掉 ${actual} 顆木塊</b>（敵梯隊剩 ${h.tgt.cubes} 塊${
              h.critical ? "，且敵方本戰脫離檢定 －2" : ""
            }）！`
          );
        } else {
          b.roundLog.push(
            `【${stepTag}】${h.echLabel}${h.zeroedBonus ? "（🎯標定＋1）" : ""} ➔ ${h.tgt.label}［${h.rngLabel}］${h.diceHtml} 總和 ${h.total}：未命中`
          );
        }
      }
      if (totalLost > 0) {
        this.ensureFlagshipLeader(enemyEchelons);
      }
      return totalLost;
    }

    canRedCloseAssault(b = this.state.battle) {
      if (!b) return false;
      const redTF = this.getTF(b.redId);
      const hasAssaultLeader = redTF && redTF.leaders.some((l) => ["林彪", "彭德懷", "陳賡", "羅炳輝"].includes(l));
      const enemyNearOrClose = b.kmtEchelons.some((e) => e.cubes > 0 && e.zone >= 1);
      if (!enemyNearOrClose) return false;
      return b.redEchelons.some(
        (e) =>
          e.cubes > 0 &&
          e.stick === "red" &&
          !e.flankUsed &&
          e.cover === 0 &&
          (e.zone === 2 || (e.zone === 1 && hasAssaultLeader))
      );
    }

    battleFireAndFlank(useCloseAssault = false) {
      const b = this.state.battle;
      if (!b || b.phase !== "fire") return;
      const redTF = this.getTF(b.redId);
      const kmtTF = this.getTF(b.kmtId);

      b.roundLog = [`<b>── 第 ${b.round} / ${b.maxRounds} 輪火力交鋒 ──</b>`];

      if (b.surprise && b.round === 1) {
        // Surprise Round 1: Attacker fires FIRST and removes casualties BEFORE defender returns fire!
        if (b.attackerSide === "red") {
          const rHits = this.resolveSideVolley(b.redEchelons, b.kmtEchelons, redTF, kmtTF, b.hexId);
          this.applyVolleyHits(rHits, kmtTF, b.kmtEchelons, b, "奇襲先攻");
          const kHits = this.resolveSideVolley(b.kmtEchelons, b.redEchelons, kmtTF, redTF, b.hexId);
          this.applyVolleyHits(kHits, redTF, b.redEchelons, b, "守軍還擊");
        } else {
          const kHits = this.resolveSideVolley(b.kmtEchelons, b.redEchelons, kmtTF, redTF, b.hexId);
          this.applyVolleyHits(kHits, redTF, b.redEchelons, b, "奇襲先攻");
          const rHits = this.resolveSideVolley(b.redEchelons, b.kmtEchelons, redTF, kmtTF, b.hexId);
          this.applyVolleyHits(rHits, kmtTF, b.kmtEchelons, b, "守軍還擊");
        }
      } else {
        // Simultaneous Gunnery!
        const rHits = this.resolveSideVolley(b.redEchelons, b.kmtEchelons, redTF, kmtTF, b.hexId);
        const kHits = this.resolveSideVolley(b.kmtEchelons, b.redEchelons, kmtTF, redTF, b.hexId);
        this.applyVolleyHits(rHits, kmtTF, b.kmtEchelons, b, "紅方射擊");
        this.applyVolleyHits(kHits, redTF, b.redEchelons, b, "國方射擊");
      }

      // Step 2: Optional Close Assault / Flank Penetration (近戰穿插 — Torpedo step equivalent!)
      if (useCloseAssault && this.canRedCloseAssault(b)) {
        const hasAssaultLeader = redTF.leaders.some((l) => ["林彪", "彭德懷", "陳賡", "羅炳輝"].includes(l));
        const kmtMp = this.getTimeLapseMP(kmtTF);
        const slowMod = kmtMp <= 2 ? 2 : kmtMp === 3 ? 1 : 0;
        for (const ech of b.redEchelons) {
          if (ech.cubes <= 0 || ech.stick !== "red" || ech.flankUsed || ech.cover > 0) continue;
          if (!(ech.zone === 2 || (ech.zone === 1 && hasAssaultLeader))) continue;
          const tgt = b.kmtEchelons.find((e) => e.cubes > 0 && e.zone >= 1);
          if (!tgt) break;
          ech.flankUsed = true;
          const arRoll = roll2d6();
          const arMod = slowMod + (ech.hasLeader ? 1 : 0);
          const ar = arRoll.sum + arMod;
          const hits = ar >= 11 ? 2 : ar === 10 ? 1 : 0;
          const caDiceHtml = this.recordDiceRoll({
            label: `${ech.label}【近戰穿插】➔ ${tgt.label}`,
            side: "red",
            dice: [
              { color: "red", value: arRoll.red },
              { color: "blue", value: arRoll.blue },
            ],
            modText: arMod ? `＋${arMod}` : "無修正",
            totalText: `${ar}（≥10 命中）`,
            outcomeText: hits > 0 ? `無視碉堡拔掉 ${Math.min(tgt.cubes, hits)} 顆木塊` : "未能擴大戰果",
          });
          if (hits > 0) {
            const actual = Math.min(tgt.cubes, hits);
            tgt.cubes -= actual;
            const tgtTF = this.getTF(tgt.ownerTfId) || kmtTF;
            if (tgtTF.stick === "white") b.kmtWarlordHurt = true;
            this.recordCubeLossStats(tgtTF, actual);
            this.ensureFlagshipLeader(b.kmtEchelons);
            b.roundLog.push(`★ <b>${ech.label}【近戰穿插】</b>（無視掩護碉堡）${caDiceHtml}${arMod ? `＋${arMod}` : ""} ＝ <b>${ar}</b> ➔ <b>再拔掉 ${tgt.label} ${actual} 顆木塊</b>！`);
          } else {
            b.roundLog.push(`★ ${ech.label}【近戰穿插】${caDiceHtml}${arMod ? `＋${arMod}` : ""} ＝ ${ar} 未能擴大戰果。`);
          }
        }
      }

      const redAlive = b.redEchelons.some((e) => e.cubes > 0);
      const kmtAlive = b.kmtEchelons.some((e) => e.cubes > 0);
      if (!redAlive || !kmtAlive || b.round >= b.maxRounds) {
        this.finishBattle(!redAlive || !kmtAlive ? "一方梯隊全數潰散" : `打滿 ${b.maxRounds} 輪上限`);
        return;
      }

      // Snapshot pre-maneuver zones for Zeroed-In Fire (標定射界) detection next round!
      for (const e of [...b.redEchelons, ...b.kmtEchelons]) {
        e.prevZone = e.zone;
      }

      // Transition to Step 3: Maneuver (Slowest side moves FIRST!)
      b.phase = "maneuver";
      b.aiManeuverDone = false;
      if (this.state.mode === "solitaire" && b.slowerSide === this.state.enemySide) {
        this.executeAIManeuver(b, this.state.enemySide, true);
        b.aiManeuverDone = true;
      }
      this.emit();
    }

    executeAIManeuver(b, sideOverride = null, isSlowerFirst = true) {
      const aiSide = sideOverride || this.state.enemySide;
      const oppSide = aiSide === "red" ? "kmt" : "red";
      const aiTF = this.getTF(aiSide === "red" ? b.redId : b.kmtId);
      const aiEchs = aiSide === "red" ? b.redEchelons : b.kmtEchelons;
      const oppEchs = oppSide === "red" ? b.redEchelons : b.kmtEchelons;
      const h = HEXES[b.hexId];
      const outOfProv = aiTF.stick === "white" && this.getHomeProvince(aiTF) && this.getHomeProvince(aiTF) !== h.prov;
      const aliveCubes = aiEchs.reduce((s, e) => s + e.cubes, 0);
      const oppAliveCubes = oppEchs.reduce((s, e) => s + e.cubes, 0);
      const tag = isSlowerFirst ? "慢速先動" : "快速後動";
      const summaryParts = [];

      const aliveCount = aiEchs.filter((e) => e.cubes > 0).length;
      for (const ech of aiEchs) {
        if (ech.cubes <= 0) continue;
        ech.cover = 0;
        const isZeroLocked = oppEchs.some((o) => o.cubes > 0 && o.lastTargetId === ech.id);
        // Protect leader flagship behind a screening echelon when we have 2+ echelons & flagship is fragile/HQ
        const wantsScreen = aliveCount >= 2 && ech.hasLeader && (aiTF.isHQ || ech.cubes <= 2 || aliveCubes <= oppAliveCubes);

        if (aiSide === "kmt") {
          if (aiTF.leaders.includes("周渾元")) {
            ech.zone = Math.max(0, ech.zone - 1);
            ech.cover = 1;
            const zName = ech.zone === 0 ? "遠區" : "近區";
            b.roundLog.push(`【${tag}】${ech.label} 穩守${zName}並構築掩護（－1）。`);
            summaryParts.push(`${ech.label}守${zName}掩護`);
          } else if ((aiTF.stick === "white" && (outOfProv || b.kmtWarlordHurt)) || aliveCubes <= 3 || aliveCubes * 2 < oppAliveCubes) {
            ech.zone = Math.max(0, ech.zone - 1);
            ech.cover = 1;
            const zName = ech.zone === 0 ? "遠區" : "近區";
            b.roundLog.push(`【${tag}】${ech.label} 後撤至${zName}施放掩護準備脫離。`);
            summaryParts.push(`${ech.label}退至${zName}掩護`);
          } else if (wantsScreen) {
            ech.zone = 0;
            b.roundLog.push(`【${tag}】${ech.label} 退守遠區，依托前衛梯隊形成【前衛遮蔽線】保護主將。`);
            summaryParts.push(`${ech.label}守遠區遮蔽`);
          } else {
            // Blue artillery shines at Far/Long; stronger force pushes to Near (or shifts to break enemy zero-in!)
            let desiredZone = aiTF.stick === "blue" && aliveCubes <= oppAliveCubes ? 1 : Math.min(1, ech.zone + 1);
            if (isZeroLocked && desiredZone === ech.zone) desiredZone = ech.zone === 1 ? 0 : 1;
            ech.zone = desiredZone;
            const zName = ech.zone === 0 ? "遠區" : ech.zone === 1 ? "近區" : "貼近區";
            b.roundLog.push(`【${tag}】${ech.label} 推進至${zName}${isZeroLocked ? "（機動閃避敵軍標定射界）" : "壓迫"}！`);
            summaryParts.push(`${ech.label}進${zName}`);
          }
        } else {
          if (aiTF.isHQ || aliveCubes <= 3 || aiTF.leaders.includes("羅炳輝") || aliveCubes + 2 < oppAliveCubes) {
            ech.zone = Math.max(0, ech.zone - 1);
            ech.cover = 1;
            const zName = ech.zone === 0 ? "遠區" : "近區";
            b.roundLog.push(`【${tag}】${ech.label} 撤向${zName}並施放山地掩護（－1）以利脫離。`);
            summaryParts.push(`${ech.label}退至${zName}掩護`);
          } else if (wantsScreen) {
            ech.zone = 0;
            b.roundLog.push(`【${tag}】${ech.label} 穩坐遠區指揮，由前衛梯隊築起【前衛遮蔽線】！`);
            summaryParts.push(`${ech.label}遠區遮蔽`);
          } else {
            let desiredZone = Math.min(2, ech.zone + 1);
            if (isZeroLocked && desiredZone === ech.zone && ech.zone > 0) desiredZone = ech.zone - 1;
            ech.zone = desiredZone;
            const zName = ech.zone === 0 ? "遠區" : ech.zone === 1 ? "近區" : "貼近區";
            b.roundLog.push(`【${tag}】${ech.label} 勇猛推進至${zName}${isZeroLocked ? "（機動破除敵標定射界）" : "爭取近戰穿插優勢"}！`);
            summaryParts.push(`${ech.label}突入${zName}`);
          }
        }
      }
      return summaryParts.join("、");
    }

    shouldAIBreakAway(b, side) {
      const tf = this.getTF(side === "red" ? b.redId : b.kmtId);
      const myEchs = (side === "red" ? b.redEchelons : b.kmtEchelons).filter((e) => e.cubes > 0);
      const oppEchs = (side === "red" ? b.kmtEchelons : b.redEchelons).filter((e) => e.cubes > 0);
      if (!tf || myEchs.length === 0) return false;
      const myCubes = myEchs.reduce((s, e) => s + e.cubes, 0);
      const oppCubes = oppEchs.reduce((s, e) => s + e.cubes, 0);
      const h = HEXES[b.hexId];
      if (side === "kmt") {
        const outOfProv = tf.stick === "white" && this.getHomeProvince(tf) && this.getHomeProvince(tf) !== h.prov;
        return Boolean((tf.stick === "white" && (outOfProv || b.kmtWarlordHurt)) || myCubes <= 3 || myCubes * 2 < oppCubes);
      }
      return Boolean(tf.isHQ || myCubes <= 3 || tf.leaders.includes("羅炳輝") || myCubes + 2 < oppCubes);
    }

    /**
     * Commit player maneuver choices:
     * Can be called either with a per-echelon map `{ [echId]: { delta: -1|0|1, cover: bool } }`
     * OR a quick team-wide string `'advance' | 'cover' | 'retreat' | 'escape'`!
     */
    battleManeuver(ordersOrChoice) {
      const b = this.state.battle;
      if (!b || b.phase !== "maneuver") return;
      const pSide = this.state.mode === "hotseat" ? this.state.initiative : this.state.playerSide;
      const pEchs = pSide === "red" ? b.redEchelons : b.kmtEchelons;

      let quickEscape = false;
      for (const ech of pEchs) {
        if (ech.cubes <= 0) continue;
        let delta = 0;
        let cov = false;
        if (typeof ordersOrChoice === "string") {
          if (ordersOrChoice === "advance") delta = 1;
          else if (ordersOrChoice === "retreat") delta = -1;
          else if (ordersOrChoice === "cover") {
            delta = 0;
            cov = true;
          } else if (ordersOrChoice === "escape") {
            delta = -1;
            cov = true;
            quickEscape = true;
          }
        } else if (ordersOrChoice && ordersOrChoice[ech.id]) {
          delta = Number(ordersOrChoice[ech.id].delta || 0);
          cov = Boolean(ordersOrChoice[ech.id].cover);
        }
        ech.zone = Math.max(0, Math.min(2, ech.zone + delta));
        ech.cover = cov ? 1 : 0;
        const zName = ech.zone === 0 ? "遠區" : ech.zone === 1 ? "近區" : "貼近區";
        b.roundLog.push(`【機動】<b>${ech.label}</b> 移至<b>${zName}</b>${cov ? "（施放山地掩護 -1）" : ""}。`);
      }

      // If AI is FASTER than player, AI moves AFTER seeing player's maneuver!
      if (this.state.mode === "solitaire" && !b.aiManeuverDone) {
        this.executeAIManeuver(b, this.state.enemySide, false);
        b.aiManeuverDone = true;
      }

      b.phase = "breakaway";
      if (quickEscape) {
        this.battleBreakAway(true);
        return;
      }
      this.emit();
    }

    battleBreakAway(playerWantsExit = false, spendEvasivePartial = false) {
      const b = this.state.battle;
      if (!b || b.phase !== "breakaway") return;
      const pSide = this.state.mode === "hotseat" ? this.state.initiative : this.state.playerSide;
      const aiSide = pSide === "red" ? "kmt" : "red";
      const pTF = this.getTF(pSide === "red" ? b.redId : b.kmtId);
      const aiTF = this.getTF(aiSide === "red" ? b.redId : b.kmtId);
      const pEchs = (pSide === "red" ? b.redEchelons : b.kmtEchelons).filter((e) => e.cubes > 0);
      const aiEchs = (aiSide === "red" ? b.redEchelons : b.kmtEchelons).filter((e) => e.cubes > 0);

      // Spend Evasive Maneuvers for automatic partial Break Away of 1 Far-zone echelon (Rulebook p. 62)!
      if (spendEvasivePartial) {
        const farEch = pEchs.find((e) => e.zone === 0);
        if (pTF.evasive > 0 && farEch) {
          pTF.evasive = 0;
          if (pSide === "red") b.redEscapedCubes += farEch.cubes;
          else b.kmtEscapedCubes += farEch.cubes;
          const ownId = farEch.ownerTfId || pTF.id;
          if (!b.escapedCubesByTf) b.escapedCubesByTf = {};
          b.escapedCubesByTf[ownId] = (b.escapedCubesByTf[ownId] || 0) + farEch.cubes;
          b.roundLog.push(`★ 消耗<b>迴避機動</b>標記：位於遠區的 <b>${farEch.label}（${farEch.cubes} 顆木塊）</b> 自動安全撤離戰場！`);
          farEch.cubes = 0;
          this.ensureFlagshipLeader(pSide === "red" ? b.redEchelons : b.kmtEchelons);
          if (!pEchs.some((e) => e.cubes > 0)) {
            this.finishBattle(`${pTF.name} 全數梯隊撤離戰場`);
            return;
          }
        }
        this.advanceToNextBattleRound(b);
        return;
      }

      const h = HEXES[b.hexId];
      const aiOutOfProv = aiTF.stick === "white" && this.getHomeProvince(aiTF) && this.getHomeProvince(aiTF) !== h.prov;
      const aiAliveCubes = aiEchs.reduce((s, e) => s + e.cubes, 0);
      const aiWantsExit =
        this.state.mode === "solitaire" &&
        ((aiSide === "kmt" && ((aiTF.stick === "white" && (aiOutOfProv || b.kmtWarlordHurt)) || aiAliveCubes <= 3)) ||
          (aiSide === "red" && (aiTF.isHQ || aiAliveCubes <= 3 || aiTF.leaders.includes("羅炳輝"))));

      if (playerWantsExit && aiWantsExit) {
        b.roundLog.push("雙方皆欲收兵脫離，野戰立即結束！");
        this.finishBattle("雙方同時脫離");
        return;
      }

      const attemptBreakAway = (side, tf, oppTF, myEchs, opEchs) => {
        const allFar = myEchs.every((e) => e.zone === 0) ? 2 : 0;
        const enemyClose = opEchs.some((e) => e.zone >= 1) ? -1 : 0;
        const slowerPen = this.getTimeLapseMP(tf) < this.getTimeLapseMP(oppTF) ? -1 : 0;
        const dongPlus = tf.leaders.includes("董振堂") ? 2 : 0;
        const critPen = b.criticalBreakPen && b.criticalBreakPen[side] ? -b.criticalBreakPen[side] : 0;
        const r2 = roll2d6();
        const total = r2.sum + allFar + enemyClose + slowerPen + dongPlus + critPen;
        const modParts = [];
        if (allFar) modParts.push("全遠區＋2");
        if (enemyClose) modParts.push("敵逼近－1");
        if (slowerPen) modParts.push("較慢－1");
        if (dongPlus) modParts.push("董振堂＋2");
        if (critPen) modParts.push(`致命重創${critPen}`);
        const baDiceHtml = this.recordDiceRoll({
          label: `${tf.name}【野戰脫離檢定】`,
          side,
          dice: [
            { color: "red", value: r2.red },
            { color: "blue", value: r2.blue },
          ],
          modText: modParts.join("、") || "無修正",
          totalText: `${total}（需 ≥ 9）`,
          outcomeText: total >= 9 ? "脫離成功跳出戰場" : "脫離受阻、繼續交戰",
        });
        b.roundLog.push(
          `【脫離檢定】<b>${tf.name}</b> ${baDiceHtml}${modParts.length ? `（${modParts.join("、")}）` : ""} ＝ <b>${total}</b>（需 ≥ 9）➔ <b>${
            total >= 9 ? "脫離成功！" : "脫離未過"
          }</b>`
        );
        return total >= 9;
      };

      if (playerWantsExit) {
        if (attemptBreakAway(pSide, pTF, aiTF, pEchs, aiEchs)) {
          this.finishBattle(`${pTF.name} 脫離檢定成功跳出戰場`);
          return;
        }
        // Check if player can spend Evasive for partial Break Away
        if (pTF.evasive > 0 && pEchs.some((e) => e.zone === 0)) {
          b.roundLog.push("💡 脫離未過（<9）！您可選擇消耗「迴避機動」讓遠區 1 個梯隊先行撤離，或直接進入下一輪。");
          b.canPartialEvasive = true;
          this.emit();
          return;
        }
      } else if (aiWantsExit) {
        if (attemptBreakAway(aiSide, aiTF, pTF, aiEchs, pEchs)) {
          this.finishBattle(`${aiTF.name} 脫離成功撤出戰場`);
          return;
        }
      }

      this.advanceToNextBattleRound(b);
    }

    advanceToNextBattleRound(b) {
      b.canPartialEvasive = false;
      for (const e of [...b.redEchelons, ...b.kmtEchelons]) {
        e.movedLastRound = e.zone !== e.prevZone;
      }
      b.round += 1;
      b.phase = "fire";

      // v5.0 Rule #9: Co-located friendly TFs reinforce at start of Round 2 into Far Zone!
      if (b.round === 2 && !b.skirmish && b.pendingReinforcements) {
        for (const side of ["red", "kmt"]) {
          const list = b.pendingReinforcements[side] || [];
          for (const rTfId of list) {
            const rTF = this.getTF(rTfId);
            if (!rTF || rTF.offmap || rTF.eliminated || rTF.completed || !rTF.hexes.includes(b.hexId)) continue;
            if (rTF.unidentified) this.identifyTF(rTF);
            if (rTF.eliminated || rTF.cubes <= 0) continue;
            const newEchs = this.buildEchelonsForTF(rTF, 0, 0, true);
            if (side === "red") b.redEchelons.push(...newEchs);
            else b.kmtEchelons.push(...newEchs);
            if (!b.participatingTfIds[side].includes(rTF.id)) b.participatingTfIds[side].push(rTF.id);
            this.state.stats.round2Reinforcements++;
            const msg = `★<b>【第 2 輪友軍馳援入場】${rTF.name}（${rTF.cubes} 顆木塊・${newEchs.length} 個梯隊）</b>自同格趕抵戰場，投入己方<b>遠區</b>加入血戰！`;
            b.roundLog.push(msg);
            this.log("第2輪馳援", side, msg);
          }
        }
        b.pendingReinforcements = { red: [], kmt: [] };
      }

      this.assignDefaultTargets(b.redEchelons, b.kmtEchelons);
      this.assignDefaultTargets(b.kmtEchelons, b.redEchelons);
      this.emit();
    }

    finishBattle(reason) {
      const b = this.state.battle;
      if (!b) return;
      const partRed = (b.participatingTfIds && b.participatingTfIds.red) || [b.redId];
      const partKmt = (b.participatingTfIds && b.participatingTfIds.kmt) || [b.kmtId];
      const escapedMap = b.escapedCubesByTf || {};

      for (const rId of partRed) {
        const tf = this.getTF(rId);
        if (!tf) continue;
        const survived =
          b.redEchelons.filter((e) => (e.ownerTfId || b.redId) === rId).reduce((s, e) => s + Math.max(0, e.cubes), 0) +
          (escapedMap[rId] || (rId === b.redId && Object.keys(escapedMap).length === 0 ? b.redEscapedCubes || 0 : 0));
        tf.cubes = survived;
        if (tf.cubes <= 0) {
          tf.eliminated = true;
          tf.hexes = [];
          tf.isStation = false;
          this.state.stats.redEliminated++;
          this.log("縱隊潰散", "red", `<b>✖ ${tf.name} 於山地野戰全數木塊歸 0，潰散出局！</b>`);
        } else {
          tf.hexes = [b.hexId];
          tf.isStation = true;
          tf.intelHexes = [];
          tf.contactHex = b.hexId;
          this.onStationEstablishedAt("red", b.hexId);
        }
      }

      for (const kId of partKmt) {
        const tf = this.getTF(kId);
        if (!tf) continue;
        const prevCubes = tf.cubes;
        const survived =
          b.kmtEchelons.filter((e) => (e.ownerTfId || b.kmtId) === kId).reduce((s, e) => s + Math.max(0, e.cubes), 0) +
          (escapedMap[kId] || (kId === b.kmtId && Object.keys(escapedMap).length === 0 ? b.kmtEscapedCubes || 0 : 0));
        tf.cubes = survived;
        this.checkWujiangBridgeCut(tf, Math.max(0, prevCubes - tf.cubes));
        if (tf.cubes <= 0) {
          tf.eliminated = true;
          tf.hexes = [];
          tf.isStation = false;
          this.state.stats.kmtEliminated++;
          this.log("縱隊潰散", "kmt", `<b>✖ ${tf.name} 於山地野戰全數木塊歸 0，全隊潰散！</b>`);
        } else {
          tf.hexes = [b.hexId];
          tf.isStation = true;
          tf.intelHexes = [];
          tf.contactHex = b.hexId;
          this.onStationEstablishedAt("kmt", b.hexId);
        }
      }

      this.log(
        "野戰結束",
        b.attackerSide,
        `<b>${hexLabel(b.hexId)} 山地野戰結束</b>（${reason}）：存活參戰縱隊自動轉為<b>收束點（圓柱）</b>並附著接觸標記，進入<b>爭奪主動權（爭權）</b>！`
      );
      this.state.battle = null;
      this.checkScenarioTriggers();
      if (!this.state.ended) this.promptInitiative("VforI", "山地野戰結束");
      this.emit();
    }

    // -----------------------------------------------------------------
    // INITIATIVE: 移交 (IC) / 奪取主動權 (SI) / 爭奪主動權 (VforI) & 主動權失敗計數
    // -----------------------------------------------------------------
    handoverInitiative(reason) {
      const oldSide = this.state.initiative;
      const newSide = oldSide === "red" ? "kmt" : "red";
      this.state.initiative = newSide;
      this.state.tally = 0;
      this.state.aiConsecutiveKeeps = 0;
      this.state.freeScoutKeepUsed = false;
      this.state.pendingInitiative = null;
      this.state.pendingActionAfterVforI = null;
      if (newSide === "kmt") this.state.handoverCount++;

      this.log("主動權易手", newSide, `主動權移交予 <b>${newSide === "red" ? "紅方" : "國方"}</b>（${reason}），<b>主動權失敗計數歸 0</b>。`);
      this.onInitiativeFlippedWeatherAndErju();
      this.checkGuiyangKunmingPoliticalRules();
    }

    /**
     * Always open interactive Initiative decision/dice modal so the human player
     * directly experiences and controls EVERY Seize Initiative (SI) and Vie for Initiative (VforI)!
     */
    promptInitiative(type, reason, extra = {}) {
      const challenger = this.state.initiative === "red" ? "kmt" : "red";
      this.state.aiConsecutiveKeeps = 0;
      this.state.pendingInitiative = { type, challenger, reason, ...extra };
    }

    /**
     * Solitaire AI's response when AI is the Inactive Challenger on a Seize Initiative (SI) prompt
     * (Triggered when the player clicks the roll button in the SI modal; implements Atlantic Chase Solitaire p. 3 "3:20")
     */
    resolveAISeizeInitiativeReaction() {
      const p = this.state.pendingInitiative;
      if (!p || p.type !== "SI") return;
      const challenger = p.challenger;
      const aiChoice = this.state.scenarioNum === 0 ? 1 : d6();
      const hurtTF = this.state.tfs
        .filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === challenger && t.evasive === 0)
        .sort((a, b) => (b.hasBaggage ? 1 : 0) - (a.hasBaggage ? 1 : 0) || a.cubes - b.cubes)[0];

      const chColor = challenger === "red" ? "red" : "blue";
      const chDieHtml = this.recordDiceRoll({
        label: `${challenger === "red" ? "紅軍" : "國軍"}奪權決策骰`,
        side: challenger,
        dice: [{ color: chColor, value: aiChoice }],
        totalText: `${aiChoice}`,
        outcomeText: !p.isCompletionAttempt && !p.isSichuanEastAttempt && aiChoice >= 5 && hurtTF ? "放棄奪權、改拿迴避機動" : "執行奪權檢定",
      });

      if (!p.isCompletionAttempt && !p.isSichuanEastAttempt && aiChoice >= 5 && hurtTF) {
        hurtTF.evasive = 1;
        this.state.pendingInitiative = null;
        this.log(
          "電腦拿取迴避",
          challenger,
          `對手奪權決策骰 ${chDieHtml}（5–6）：放棄奪取主動權，改令 <b>${hurtTF.name}</b> 拿取 1 枚<b>「迴避機動」</b>標記（原方繼續保有主動權，失敗計數不加）！`
        );
        this.emit();
        return;
      }
      // Virtual opponent always spends Evasive Maneuvers as soon as an opportunity arises ("3:20")
      this.resolveSeizeInitiative(true, false, false);
    }

    takeEvasiveInsteadOfSI(tfId) {
      const p = this.state.pendingInitiative;
      if (!p || p.type !== "SI") return;
      const tf = this.getTF(tfId);
      if (tf && tf.side === p.challenger) {
        tf.evasive = 1;
        this.log("拿取迴避", p.challenger, `<b>${tf.name}</b> 拿取 1 枚<b>「迴避機動」</b>標記，原主動方保留主動權（失敗計數不加）。`);
      }
      this.state.pendingInitiative = null;
      this.state.aiConsecutiveKeeps = 0;
      if (p.isCompletionAttempt) {
        this.finalizeCompletionAttempt(p.completionTfId, p.completionHex, false);
      } else if (p.isSichuanEastAttempt) {
        this.finalizeSichuanEastAttempt(p.completionTfId, false);
      }
      this.emit();
    }

    resolveSeizeInitiative(spendEvasive = false, useLinBiao = false, useZhuDe = false) {
      const p = this.state.pendingInitiative;
      const challenger = p ? p.challenger : this.state.initiative === "red" ? "kmt" : "red";
      this.state.pendingInitiative = null;
      this.state.aiConsecutiveKeeps = 0;

      if (useLinBiao && challenger === "red" && this.canUseSkill("red", "林彪")) {
        this.state.leaderUses["林彪"]--;
        const linTF = this.state.tfs.find((t) => t.leaders.includes("林彪"));
        if (linTF) linTF.evasive = 1;
        this.state.initiative = "red";
        this.state.tally = 0;
        this.log("特技奪權", "red", `<b>林彪【神速先鋒】</b>發動！<b>奪取主動權自動成功</b>並獲迴避機動，主動權失敗計數歸 0！`);
        this.onInitiativeFlippedWeatherAndErju();
        if (p && p.isCompletionAttempt) this.finalizeCompletionAttempt(p.completionTfId, p.completionHex, true);
        if (p && p.isSichuanEastAttempt) this.finalizeSichuanEastAttempt(p.completionTfId, true);
        this.emit();
        return;
      }

      if (useZhuDe && challenger === "red" && this.canUseSkill("red", "朱德")) {
        this.state.leaderUses["朱德"]--;
        this.state.activeBuffs.dieTo6 = true;
      }

      let evBonus = 0;
      if (spendEvasive) {
        const evTF = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.side === challenger && t.evasive > 0);
        if (evTF) {
          evTF.evasive = 0;
          const inFog = evTF.hexes.some((hid) => HEXES[hid] && HEXES[hid].fog);
          evBonus = inFog ? 2 : 1;
        }
      }
      const oldTally = this.state.tally;
      const r = roll2d6();
      const siDice = [
        { color: "red", value: r.red },
        { color: "blue", value: r.blue },
      ];
      let diceSum = r.sum;
      let zhuNote = "";
      if (this.state.activeBuffs.dieTo6 && (this.state.mode === "hotseat" || challenger === this.state.playerSide)) {
        if (r.red <= r.blue) siDice[0] = { color: "red", value: 6, tag: "改6" };
        else siDice[1] = { color: "blue", value: 6, tag: "改6" };
        diceSum = siDice[0].value + siDice[1].value;
        this.state.activeBuffs.dieTo6 = false;
        zhuNote = "［朱德改1骰為6］";
      }
      let sum = diceSum + oldTally + evBonus;
      if (this.state.scenarioNum === 0 && challenger === "kmt") {
        sum = Math.min(8, sum); // Tutorial Step 7 safeguard: demonstrate Initiative Failure Tally +1 cleanly
      } else if (this.state.scenarioNum === 0 && challenger === "red") {
        sum = Math.max(9, sum); // Tutorial Step 6 safeguard: player rolls >= 9 to seize Initiative back cleanly
      }

      const siMods = [];
      if (oldTally) siMods.push(`失敗計數＋${oldTally}`);
      if (evBonus) siMods.push(`迴避＋${evBonus}`);
      const siDiceHtml = this.recordDiceRoll({
        label: `${challenger === "red" ? "紅方" : "國方"}奪取主動權`,
        side: challenger,
        dice: siDice,
        modText: siMods.join("、") || "無修正",
        totalText: `${sum}（需 ≥ 9）`,
        outcomeText: sum >= 9 ? `${challenger === "red" ? "紅方" : "國方"}奪權成功、計數歸 0` : `奪權失敗、失敗計數升為 ＋${oldTally + 1}`,
      });
      this.checkDynamicWeatherFromPair(r.red, r.blue);

      if (sum >= 9) {
        this.state.initiative = challenger;
        this.state.tally = 0;
        if (challenger === "kmt") this.state.handoverCount++;
        this.log(
          "奪取主動權",
          challenger,
          `<b>${challenger === "red" ? "紅方" : "國方"}奪權成功！</b>${siDiceHtml}${zhuNote}${oldTally ? `＋計數（${oldTally}）` : ""}${
            evBonus ? `＋迴避（${evBonus}）` : ""
          } ＝ <b>${sum} ≥ 9</b> ➔ 主動權易手，<b>失敗計數歸 0</b>！`
        );
        this.onInitiativeFlippedWeatherAndErju();
        if (p && p.isCompletionAttempt) this.finalizeCompletionAttempt(p.completionTfId, p.completionHex, true);
        if (p && p.isSichuanEastAttempt) this.finalizeSichuanEastAttempt(p.completionTfId, true);
        this.checkGuiyangKunmingPoliticalRules();
      } else {
        this.state.tally += 1;
        this.log(
          "奪權未果",
          this.state.initiative,
          `${challenger === "red" ? "紅方" : "國方"}奪取主動權：${siDiceHtml}${zhuNote}${oldTally ? `＋計數（${oldTally}）` : ""}${
            evBonus ? `＋迴避（${evBonus}）` : ""
          } ＝ <b>${sum} &lt; 9</b> 失敗 ➔ 原方保權，<b>主動權失敗計數升為 ＋${this.state.tally}</b>！`
        );
        if (p && p.isCompletionAttempt) this.finalizeCompletionAttempt(p.completionTfId, p.completionHex, false);
        if (p && p.isSichuanEastAttempt) this.finalizeSichuanEastAttempt(p.completionTfId, false);
      }
      this.emit();
    }

    finalizeSichuanEastAttempt(tfId, opponentSeizedInitiative) {
      const cand = this.getTF(tfId);
      if (!cand || cand.eliminated || cand.completed) return;
      if (!opponentSeizedInitiative) {
        cand.completed = true;
        cand.hexes = [];
        cand.isStation = false;
        this.state.stats.sichuanMovedEast++;
        this.log("川軍東調成功", "kmt", `<b>${cand.name} 突破攔截成功東越古藺（1406）開赴黔北戰場（紅方 -3 分），國方保有主動權！</b>`);
        this.checkScenarioTriggers();
      } else {
        this.log("東調遭攔截", "red", `<b>紅方奪取主動權成功！${cand.name} 東調古藺遭攔截取消，執行時間推移！</b>`);
        if (!this.isStation(cand)) this.autoResolveTimeLapse(cand, "東調受阻時間推移", "1406");
      }
    }

    resolveVieForInitiative(spendEvasive = false, useZhuDe = false) {
      const actSide = this.state.initiative;
      const nonAct = actSide === "red" ? "kmt" : "red";
      this.state.pendingInitiative = null;
      this.state.aiConsecutiveKeeps = 0;

      // In Solitaire or Auto Mode, if AI is the Inactive side, AI spends Evasive automatically whenever available ("3:20")
      const shouldSpendEv =
        spendEvasive || this.isAutoMode() || (this.state.mode === "solitaire" && nonAct === this.state.enemySide);

      let evBonus = 0;
      if (shouldSpendEv) {
        const evTF = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.side === nonAct && t.evasive > 0);
        if (evTF) {
          evTF.evasive = 0;
          const inFog = evTF.hexes.some((hid) => HEXES[hid] && HEXES[hid].fog);
          evBonus = inFog ? 2 : 1;
        }
      }

      if (useZhuDe && this.canUseSkill("red", "朱德")) {
        this.state.leaderUses["朱德"]--;
        this.state.activeBuffs.dieTo6 = true;
      }

      let dAct = d6();
      let dNon = d6();
      let zhuActNote = "";
      let zhuNonNote = "";
      if (this.state.activeBuffs.dieTo6) {
        const buffSide = this.state.mode === "hotseat" ? "red" : this.state.playerSide;
        if (actSide === buffSide) {
          dAct = 6;
          zhuActNote = "改6";
          this.state.activeBuffs.dieTo6 = false;
        } else if (nonAct === buffSide) {
          dNon = 6;
          zhuNonNote = "改6";
          this.state.activeBuffs.dieTo6 = false;
        }
      }

      const oldTally = this.state.tally;
      const nonTotal = dNon + oldTally + evBonus;
      const resumeObj = this.state.pendingActionAfterVforI;
      this.state.pendingActionAfterVforI = null;

      const redDieVal = actSide === "red" ? dAct : dNon;
      const blueDieVal = actSide === "kmt" ? dAct : dNon;
      const redIsNon = nonAct === "red";
      const redTag = actSide === "red" ? zhuActNote : zhuNonNote;
      const blueTag = actSide === "kmt" ? zhuActNote : zhuNonNote;
      const bonusDesc = `${oldTally ? `計數＋${oldTally}` : ""}${evBonus ? `${oldTally ? "、" : ""}迴避＋${evBonus}` : ""}`;
      const vieDiceHtml = this.recordDiceRoll({
        label: `爭奪主動權（紅方對國方）`,
        side: nonTotal > dAct ? nonAct : actSide,
        mode: "versus",
        dice: [
          { color: "red", value: redDieVal, prefix: redIsNon ? "挑戰" : "守權", tag: redTag },
          { color: "blue", value: blueDieVal, prefix: redIsNon ? "守權" : "挑戰", tag: blueTag },
        ],
        modText: bonusDesc ? `挑戰方（${nonAct === "red" ? "紅方" : "國方"}）${bonusDesc}` : "平手由原主動方保權",
        totalText: `紅方 ${redIsNon ? nonTotal : dAct} 對 國方 ${redIsNon ? dAct : nonTotal}`,
        outcomeText: nonTotal > dAct ? `${nonAct === "red" ? "紅方" : "國方"}爭權勝出、計數歸 0` : `${actSide === "red" ? "紅方" : "國方"}保權、計數升為 ＋${oldTally + 1}`,
      });

      if (nonTotal > dAct) {
        this.state.initiative = nonAct;
        this.state.tally = 0;
        if (nonAct === "kmt") this.state.handoverCount++;
        this.log(
          "爭奪主動權",
          nonAct,
          `<b>${nonAct === "red" ? "紅方" : "國方"}爭權獲勝！</b>${vieDiceHtml}（非主動方總和 <b>${nonTotal}</b> &gt; 主動方 <b>${dAct}</b>）➔ 主動權易手，<b>失敗計數歸 0</b>！`
        );
        this.onInitiativeFlippedWeatherAndErju();
        this.checkGuiyangKunmingPoliticalRules();
      } else {
        this.state.tally += 1;
        this.log(
          "爭權保權",
          actSide,
          `爭奪主動權：${vieDiceHtml}（非主動方總和 <b>${nonTotal}</b> ≤ 主動方 <b>${dAct}</b>，平手原方保權）➔ 原方繼續保有主動權，<b>失敗計數升為 ＋${this.state.tally}</b>！`
        );
        // True Atlantic Chase Interruption VforI: Active player kept Initiative, so resume the interrupted action!
        if (resumeObj && resumeObj.side === actSide && typeof resumeObj.fn === "function") {
          resumeObj.fn();
          return;
        }
      }
      this.emit();
    }

    // -----------------------------------------------------------------
    // 22 HISTORICAL LEADER SKILLS (v3.0)
    // -----------------------------------------------------------------
    canUseSkill(side, leaderName) {
      if ((this.state.leaderUses[leaderName] || 0) <= 0) return false;
      if ((this.state.hqLeaders[side] || []).includes(leaderName)) return true;
      return this.state.tfs.some((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side && t.leaders.includes(leaderName));
    }

    activateLeaderSkill(leaderName, extra = {}) {
      const side = extra.side || (this.isAutoMode() || this.state.mode === "hotseat" ? this.state.initiative : this.state.playerSide);
      if (!this.canUseSkill(side, leaderName)) return { ok: false, msg: "此將領不在場或特技次數已用盡" };
      const ld = LEADERS[leaderName];
      if (!ld) return { ok: false };

      if (ld.skillType === "traj_2d6") {
        this.state.leaderUses[leaderName]--;
        const r2 = roll2d6();
        const delta = extra.sign === "minus" ? -r2.sum : r2.sum;
        this.state.activeBuffs.trajDelta = delta;
        const mHtml = this.recordDiceRoll({
          label: `${leaderName}【${ld.skillName}】`,
          side,
          dice: [
            { color: "red", value: r2.red },
            { color: "blue", value: r2.blue },
          ],
          totalText: `${delta >= 0 ? "＋" + delta : delta} 根航跡調整`,
          outcomeText: `下次檢定航跡總數 ${delta >= 0 ? "＋" + delta : delta}`,
        });
        this.log("將領特技", side, `<b>${leaderName}【${ld.skillName}】</b>${mHtml} ＝ <b>${r2.sum}</b>，下次行動檢定航跡總數 <b>${delta >= 0 ? "＋" + delta : delta}</b>！`);
      } else if (ld.skillType === "xue_2d6") {
        this.state.leaderUses[leaderName]--;
        const r2 = roll2d6();
        this.state.activeBuffs.trajDelta = -r2.sum;
        const xHtml = this.recordDiceRoll({
          label: `薛岳【伯陵合圍】`,
          side,
          dice: [
            { color: "red", value: r2.red },
            { color: "blue", value: r2.blue },
          ],
          totalText: `－${r2.sum} 根航跡調整`,
          outcomeText: `下次追剿檢定扣減航跡 －${r2.sum}`,
        });
        this.log("將領特技", side, `<b>薛岳【伯陵合圍】</b>${xHtml} ＝ <b>${r2.sum}</b>，下次追剿檢定扣減航跡總數 <b>－${r2.sum}</b>！`);
      } else if (ld.skillType === "attack_plus2") {
        this.state.leaderUses[leaderName]--;
        this.state.activeBuffs.attackPlus2 = true;
        this.log("將領特技", side, `<b>${leaderName}【${ld.skillName}】</b>發動！下次搜索或圍殲檢定總和 <b>+2</b>！`);
      } else if (ld.skillType === "die_to_6") {
        if (this.state.activeTimeLapse && this.state.activeTimeLapse.spanning) {
          return this.boostRiverTimeLapseTo6(leaderName);
        }
        this.state.leaderUses[leaderName]--;
        this.state.activeBuffs.dieTo6 = true;
        this.log("將領特技", side, `<b>${leaderName}【${ld.skillName}】</b>準備就緒！下次關鍵擲骰自動將 1 顆骰改為 <b>6</b>！`);
      } else if (ld.skillType === "reveal_intel") {
        // True B-Dienst equivalent: attach 1 Intel marker to an enemy Trajectory segment & break Sichuan cipher fog!
        const enemyTrajs = this.state.tfs.filter(
          (t) => !t.offmap && !t.eliminated && !t.completed && t.side !== side && !this.isStation(t)
        );
        if (enemyTrajs.length === 0) {
          return { ok: false, msg: "目前場上無敵方「木條軌跡」可掛情報（敵方若已是收束點圓柱無須再掛情報）！" };
        }
        const tgt = (extra.targetTfId && this.getTF(extra.targetTfId)) || enemyTrajs.find((t) => t.intelHexes.length === 0) || enemyTrajs[0];
        const targetHex =
          (extra.hexId && tgt.hexes.includes(extra.hexId) && extra.hexId) ||
          (this.state.scenarioNum === 0 && tgt.hexes.includes("1707") ? "1707" : null) ||
          tgt.hexes.find((h) => !tgt.intelHexes.includes(h)) ||
          tgt.hexes[tgt.hexes.length - 1];
        this.state.leaderUses[leaderName]--;
        this.state.chuanCipherBroken = true;
        this.state.stats.erjuUsed = (this.state.stats.erjuUsed || 0) + 1;
        if (!tgt.intelHexes.includes(targetHex)) tgt.intelHexes.push(targetHex);
        this.log("二局破密", side, `<b>曾希聖【二局破密】</b>截獲敵軍無線電！於 <b>${tgt.name}</b> 之 <b>${hexLabel(targetHex)}</b> 木條掛上<b>「情報」</b>標記（並解除川軍密碼迷霧）！`);
      } else if (ld.skillType === "decoy_lure") {
        const luo = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("羅炳輝"));
        if (!luo) return { ok: false };
        this.state.leaderUses[leaderName]--;
        luo.hasDecoy = true;
        const lh = luo.hexes[luo.hexes.length - 1];
        const nearEnemy = this.state.tfs
          .filter((t) => !t.offmap && !t.eliminated && t.side === "kmt" && !this.isStation(t))
          .find((t) => bfsDistance(lh, t.hexes[t.hexes.length - 1]).dist <= 3);
        if (nearEnemy) {
          const eh = nearEnemy.hexes[nearEnemy.hexes.length - 1];
          if (!nearEnemy.intelHexes.includes(eh)) nearEnemy.intelHexes.push(eh);
        }
        this.log("烏江空城計", "red", `<b>羅炳輝【烏江空城計】</b>樹起假主力旗號吸引 3 格內追兵並掛上情報！`);
      } else if (ld.skillType === "sabotage_river") {
        const g = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("黔北支隊"));
        const gh = g ? g.hexes[g.hexes.length - 1] : null;
        const tgt = gh
          ? this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.side === "kmt" && bfsDistance(gh, t.hexes[t.hexes.length - 1]).dist <= 2)
          : null;
        if (!tgt) return { ok: false, msg: "2 格內無國軍縱隊可拆橋干擾" };
        this.state.leaderUses[leaderName]--;
        tgt.riverDebuff = -2;
        this.log("拆橋擾敵", "red", `<b>黔北游擊支隊【拆橋擾敵】</b>砍斷渡索！令 <b>${tgt.name}</b> 下次過橋／跨河時間推移可用移動力 強制 <b>-2</b>！`);
      } else if (ld.skillType === "free_ambush") {
        const g = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("徐策"));
        const gh = g ? g.hexes[g.hexes.length - 1] : null;
        const tgt = gh
          ? this.state.tfs.find(
              (t) =>
                !t.offmap &&
                !t.eliminated &&
                t.side === "kmt" &&
                t.hexes.includes(gh) &&
                (this.isStation(t) || t.intelHexes.includes(gh) || t.contactHex === gh)
            )
          : null;
        if (!tgt) return { ok: false, msg: "徐策所在格無同格敵圓柱或帶情報／接觸之敵木條可伏擊" };
        this.state.leaderUses[leaderName]--;
        return this.actionGuerrilla(g.id, tgt.id, gh, "ambush", true);
      } else if (ld.skillType === "free_3mp") {
        const sg = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("上官雲相") && !this.isStation(t));
        if (!sg) return { ok: false, msg: "上官雲相目前為圓柱無須收攏軌跡" };
        this.state.leaderUses[leaderName]--;
        this.autoResolveTimeLapse(sg, "上官雲相強行急進收攏");
      } else if (ld.skillType === "clear_intel") {
        const sun = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("孫渡"));
        if (!sun) return { ok: false };
        this.state.leaderUses[leaderName]--;
        if (sun.intelHexes.length > 0) sun.intelHexes.pop();
        sun.evasive = 1;
        this.log("將領特技", side, `<b>孫渡【輕騎脫困】</b>移除 1 枚情報標記並獲得 1 枚迴避機動！`);
      } else if (ld.skillType === "evade_token") {
        const w = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("王家烈"));
        if (!w) return { ok: false };
        this.state.leaderUses[leaderName]--;
        w.evasive = 1;
        this.log("將領特技", side, `<b>王家烈</b>獲得 1 枚迴避機動標記。`);
      } else if (ld.skillType === "all_pass") {
        return this.actionPass(null, leaderName);
      } else if (ld.skillType === "lin_biao" && this.state.activeTimeLapse && this.state.activeTimeLapse.spanning) {
        return this.boostRiverTimeLapseTo6("林彪");
      } else {
        return { ok: false, msg: "此特技請於對應渡口整編奪船、跨河移除軌跡或奪取主動權時點選觸發！" };
      }
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // SOLITAIRE AI ENGINE (v3.0 — Free Trajectory Laying up to 15 sticks + MP Time Lapse)
    // -----------------------------------------------------------------
    getActiveActionTableColumn() {
      const n = this.state.scenarioNum;
      const m = this.state.markers;
      const redTFs = this.state.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red");
      const kmtTFs = this.state.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "kmt");

      if (n === 0) {
        const has1707 = redTFs.some((t) => t.hexes.includes("1707"));
        const has1606 = redTFs.some((t) => t.hexes.includes("1606"));
        return has1707 ? 2 : has1606 ? 1 : 0;
      }
      if (n === 1) return m.rvRemovedCount === 0 ? 0 : m.rvRemovedCount === 1 ? 1 : 2;
      if (n === 2) return m.boats.size === 0 ? 0 : m.boats.size === 1 ? 1 : 2;
      if (n === 3) return m.rv.size >= 3 ? 0 : m.rv.size === 2 ? 1 : 2;
      if (n === 4) {
        const has1708 = redTFs.some((t) => t.hexes.includes("1708"));
        const has1707 = redTFs.some((t) => t.hexes.includes("1707"));
        return has1708 ? 2 : has1707 ? 1 : 0;
      }
      if (n === 5) {
        const took1508 = !m.rv.has("1508") || redTFs.some((t) => t.hexes.includes("1508") && !kmtTFs.some((k) => k.hexes.includes("1508")));
        const trio = this.state.hqLeaders.red.includes("毛澤東");
        return !took1508 ? 0 : trio ? 2 : 1;
      }
      if (n === 6) {
        const guiyangGarrison = kmtTFs.some((t) => t.hexes.includes("1610"));
        const sunAtAnshun = kmtTFs.some((t) => t.id === "TF-W4" && t.hexes.includes("1411"));
        return !guiyangGarrison ? 0 : sunAtAnshun ? 1 : 2;
      }
      if (n === 7) {
        const westCnt = redTFs.filter((t) => t.hexes.every((h) => HEXES[h].col <= 14)).length;
        return westCnt <= 1 ? 0 : westCnt === 2 ? 1 : 2;
      }
      if (n === 8) {
        const acrossCnt = redTFs.filter((t) =>
          t.hexes.every((h) => ["0406", "0410", "0510", "0511", "0608", "0411", "0312"].includes(h) || HEXES[h].prov === "西康")
        ).length;
        return acrossCnt === 0 ? 0 : acrossCnt <= 2 ? 1 : 2;
      }
      if (n === 9) {
        const northOfYangtze = redTFs.some((t) =>
          t.hexes.some((h) => ["1103", "1104", "1201", "1203", "1302", "1304", "1402", "1403", "1501", "1502"].includes(h))
        );
        return northOfYangtze ? 2 : m.boats.size > 0 ? 1 : 0;
      }
      if (n === 10) {
        const maxCol = Math.max(15, ...redTFs.flatMap((t) => t.hexes.map((h) => HEXES[h].col)));
        return maxCol >= 23 ? 2 : maxCol >= 21 ? 1 : 0;
      }
      if (n === 11) {
        if (m.boats.size > 0) return 2;
        const minCol = Math.min(15, ...redTFs.flatMap((t) => t.hexes.map((h) => HEXES[h].col)));
        return minCol <= 7 ? 1 : 0;
      }
      const mao = redTFs.find((t) => t.id === "TF-R3") || redTFs[0];
      const mh = mao ? HEXES[mao.hexes[mao.hexes.length - 1]] : null;
      if (!mh) return 0;
      if (mh.col >= 20) return 1;
      if (mh.row >= 9 || mh.col <= 12) return 2;
      return 0;
    }

    aiPlotTrajectoryToward(aiTF, goalHex, avoidIntel = false, maxStepsToPlot = 10) {
      if (!aiTF || (!this.isStation(aiTF) && aiTF.hexes.length >= 15)) {
        return false;
      }
      if (aiTF.hexes.includes(goalHex)) return false;

      // Pick whichever end of aiTF is closer to goalHex!
      const endA = aiTF.hexes[0];
      const endB = aiTF.hexes[aiTF.hexes.length - 1];
      const routeA = bfsDistance(endA, goalHex, avoidIntel ? aiTF.side : null, this.state);
      const routeB = bfsDistance(endB, goalHex, avoidIntel ? aiTF.side : null, this.state);
      const useStartEnd = aiTF.hexes.length >= 2 && routeA.dist < routeB.dist;
      const route = useStartEnd ? routeA : routeB;
      if (route.path.length < 2) return false;

      const wasStation = this.isStation(aiTF);
      if (wasStation) {
        aiTF.isStation = false;
        this.checkAndAttachIntel(aiTF, aiTF.hexes[0], null);
      }

      let added = wasStation ? 1 : 0;
      let lastHex = aiTF.hexes[0];
      const limit = Math.max(1, maxStepsToPlot);
      for (let i = 1; i < route.path.length && (wasStation ? added - 1 : added) < limit; i++) {
        if (aiTF.hexes.length >= 15) break;
        const cur = useStartEnd ? aiTF.hexes[0] : aiTF.hexes[aiTF.hexes.length - 1];
        const nxt = route.path[i];
        if (aiTF.hexes.includes(nxt)) break;
        const leg = this.checkStepLegality(aiTF, cur, nxt);
        if (!leg.ok) break;
        if (useStartEnd) aiTF.hexes.unshift(nxt);
        else aiTF.hexes.push(nxt);
        this.checkAndAttachIntel(aiTF, nxt, cur);
        lastHex = nxt;
        added++;
      }

      if (added > 0) {
        this.state.plottedOrder = [...(this.state.plottedOrder || []).filter((id) => id !== aiTF.id), aiTF.id];
        this.state.actionCount++;
        this.log(
          "電腦行軍佈勢",
          aiTF.side,
          `<b>${aiTF.name}</b> 鋪設木條延伸至 <b>${hexLabel(lastHex)}</b>（場上共 <b>${aiTF.hexes.length}/15</b> 根木條），<b>保有主動權</b>！`
        );
        return true;
      }
      return false;
    }

    aiPassLongestTrajectory(aiTFs, refHex = null, reasonText = "電腦休整收攏完畢", purposeOverride = null) {
      const longest = [...aiTFs].filter((t) => !this.isStation(t)).sort((a, b) => b.hexes.length - a.hexes.length)[0];
      const side = (longest && longest.side) || (aiTFs[0] && aiTFs[0].side) || this.state.initiative;
      if (longest) {
        const beforeLen = longest.hexes.length;
        const focusH = refHex || longest.hexes[longest.hexes.length - 1];
        const spanning = this.isRiverSpanning(longest);
        this.setStepCommentary({
          side,
          category: "休整收攏",
          actionChoice: `令【${longest.name}】執行【2. 休整收攏】（收縮原本 ${beforeLen} 根木條軌跡${spanning ? "，涉過無橋赤水河須擲單骰決定移動力" : `，使用 ${this.getTimeLapseMP(longest)} 點固定移動力`}）並移交主動權。`,
          actionPurpose:
            purposeOverride ||
            `該隊軌跡已拉長至 ${beforeLen} 根，先拔除遠離目標 ${refHex ? hexLabel(refHex) : "戰區中心"} 一端的舊木條，一方面壓低後續搜索／圍殲的航跡總數、擺脫敵方情報尾端，一方面整理隊形等待下波主動權。`,
          focusHex: focusH,
        });
        this.state.actionCount++;
        this.autoResolveTimeLapse(longest, "電腦休整收攏", refHex);
      } else {
        this.setStepCommentary({
          side,
          category: "移交主動權",
          actionChoice: `己方場上縱隊皆已收束為圓柱，直接移交主動權。`,
          actionPurpose: purposeOverride || `目前無長軌可收攏且無合適高勝率攻勢，暫時交出主動權觀察對手佈勢並保留兵力與迴避籌碼。`,
          focusHex: (aiTFs[0] && aiTFs[0].hexes[0]) || null,
        });
      }
      this.handoverInitiative(reasonText);
    }

    buildBattleSnapshot(b) {
      if (!b) return null;
      const redTF = this.getTF(b.redId);
      const kmtTF = this.getTF(b.kmtId);
      const sumZone = (echs, z) => echs.filter((e) => e.cubes > 0 && e.zone === z).reduce((s, e) => s + e.cubes, 0);
      const phaseZh = b.phase === "fire" ? "開火交鋒階段" : b.phase === "maneuver" ? "雙方梯隊機動階段" : "脫離戰場檢定階段";
      return {
        hexId: b.hexId,
        hexName: hexLabel(b.hexId),
        round: b.round,
        maxRounds: b.maxRounds,
        phase: b.phase,
        phaseZh,
        surprise: Boolean(b.surprise && b.round === 1),
        redName: redTF ? redTF.name : "紅軍",
        kmtName: kmtTF ? kmtTF.name : "國軍",
        redCubes: b.redEchelons.reduce((s, e) => s + Math.max(0, e.cubes), 0),
        kmtCubes: b.kmtEchelons.reduce((s, e) => s + Math.max(0, e.cubes), 0),
        kmtFar: sumZone(b.kmtEchelons, 0),
        kmtNear: sumZone(b.kmtEchelons, 1),
        closeKmt: sumZone(b.kmtEchelons, 2),
        closeRed: sumZone(b.redEchelons, 2),
        redNear: sumZone(b.redEchelons, 1),
        redFar: sumZone(b.redEchelons, 0),
        hasPillbox: Boolean(b.hasPillbox),
        criticalBreakPen: b.criticalBreakPen ? { ...b.criticalBreakPen } : { red: 0, kmt: 0 },
        hasReinforcements: Boolean(
          b.participatingTfIds && ((b.participatingTfIds.red || []).length > 1 || (b.participatingTfIds.kmt || []).length > 1)
        ),
      };
    }

    runAutoBattleStep() {
      const b = this.state.battle;
      if (!b) return;
      const redTF = this.getTF(b.redId);
      const kmtTF = this.getTF(b.kmtId);
      const roundNum = b.round;
      const hexId = b.hexId;

      if (b.phase === "fire") {
        const useFlank = this.canRedCloseAssault(b);
        const isSurp = Boolean(b.surprise && b.round === 1);
        this.setStepCommentary({
          side: b.attackerSide,
          category: "山地野戰",
          actionChoice: `【${hexLabel(hexId)} 山地野戰・第 ${roundNum}/${b.maxRounds} 輪開火交鋒】${redTF.name} 對陣 ${kmtTF.name}${
            useFlank ? "（紅軍同步發動近戰穿插！）" : ""
          }`,
          actionPurpose: isSurp
            ? `攻方達成奇襲先攻，首輪可先結算命中並拔除敵方木塊、削弱守軍還擊火力；各梯隊集中瞄準最靠近且兵力最薄弱的敵軍梯隊以求快速減員。`
            : `雙方各梯隊同時按所在區間射程擲紅藍骰（極遠取低兩骰、遠／近距擲紅藍兩骰、貼近肉搏取高兩骰），集中火力打掉敵軍木塊以削弱其後續戰力與脫離能力${
                useFlank ? "；紅軍已貼近敵陣，順勢發動無視碉堡掩護的近戰穿插擴大戰果" : ""
              }。`,
          focusHex: hexId,
        });
        this.battleFireAndFlank(useFlank);
        return;
      }

      if (b.phase === "maneuver") {
        const slowSide = b.slowerSide;
        const fastSide = slowSide === "red" ? "kmt" : "red";
        const slowLabel = slowSide === "red" ? "紅軍" : "國軍";
        const fastLabel = fastSide === "red" ? "紅軍" : "國軍";
        const slowSum = this.executeAIManeuver(b, slowSide, true);
        const fastSum = this.executeAIManeuver(b, fastSide, false);
        b.aiManeuverDone = true;
        b.phase = "breakaway";
        this.setStepCommentary({
          side: fastSide,
          category: "山地野戰",
          actionChoice: `【${hexLabel(hexId)} 山地野戰・第 ${roundNum} 輪梯隊機動】慢速方（${slowLabel}）先動：${slowSum || "保持陣位"}；快速方（${fastLabel}）後動反應：${
            fastSum || "保持陣位"
          }。`,
          actionPurpose: `依野戰規則「慢速先動、快速後動」，兵力佔優的一方推進至近區／貼近區追求高命中與肉搏，兵力吃緊或軍閥省外部隊則退往遠區並施放掩護（－1）以降低戰損並為脫離檢定爭取 ＋2 加成。`,
          focusHex: hexId,
        });
        return;
      }

      // Phase === "breakaway" (Both sides evaluated automatically!)
      const redExit = this.shouldAIBreakAway(b, "red");
      const kmtExit = this.shouldAIBreakAway(b, "kmt");
      const redEchs = b.redEchelons.filter((e) => e.cubes > 0);
      const kmtEchs = b.kmtEchelons.filter((e) => e.cubes > 0);

      if (redExit && kmtExit) {
        this.setStepCommentary({
          side: b.attackerSide,
          category: "山地野戰",
          actionChoice: `【${hexLabel(hexId)} 野戰脫離】紅、國雙方同時決定收兵脫離戰場！`,
          actionPurpose: `雙方均判斷繼續纏鬥得不償失，立即結束本次山地野戰、各自收束為圓柱並進入爭奪主動權。`,
          focusHex: hexId,
        });
        b.roundLog.push("雙方皆欲收兵脫離，野戰立即結束！");
        this.finishBattle("雙方同時脫離");
        return;
      }

      const runOneBreakAway = (side, tf, oppTF, myEchs, opEchs) => {
        const allFar = myEchs.every((e) => e.zone === 0) ? 2 : 0;
        const enemyClose = opEchs.some((e) => e.zone >= 1) ? -1 : 0;
        const slowerPen = this.getTimeLapseMP(tf) < this.getTimeLapseMP(oppTF) ? -1 : 0;
        const dongPlus = tf.leaders.includes("董振堂") ? 2 : 0;
        const critPen = b.criticalBreakPen && b.criticalBreakPen[side] ? -b.criticalBreakPen[side] : 0;
        const r2 = roll2d6();
        const total = r2.sum + allFar + enemyClose + slowerPen + dongPlus + critPen;
        const modParts = [];
        if (allFar) modParts.push("全遠區＋2");
        if (enemyClose) modParts.push("敵逼近－1");
        if (slowerPen) modParts.push("較慢－1");
        if (dongPlus) modParts.push("董振堂＋2");
        if (critPen) modParts.push(`致命重創${critPen}`);
        const baDiceHtml = this.recordDiceRoll({
          label: `${tf.name}【野戰脫離檢定】`,
          side,
          dice: [
            { color: "red", value: r2.red },
            { color: "blue", value: r2.blue },
          ],
          modText: modParts.join("、") || "無修正",
          totalText: `${total}（需 ≥ 9）`,
          outcomeText: total >= 9 ? "脫離成功跳出戰場" : "脫離受阻、繼續交戰",
        });
        b.roundLog.push(
          `【脫離檢定】<b>${tf.name}</b> ${baDiceHtml}${modParts.length ? `（${modParts.join("、")}）` : ""} ＝ <b>${total}</b>（需 ≥ 9）➔ <b>${
            total >= 9 ? "脫離成功！" : "脫離未過"
          }</b>`
        );
        return total >= 9;
      };

      if (redExit || kmtExit) {
        const exSide = redExit ? "red" : "kmt";
        const exTF = redExit ? redTF : kmtTF;
        const opTF = redExit ? kmtTF : redTF;
        const myE = redExit ? redEchs : kmtEchs;
        const opE = redExit ? kmtEchs : redEchs;
        this.setStepCommentary({
          side: exSide,
          category: "山地野戰",
          actionChoice: `【${hexLabel(hexId)} 野戰脫離】${exTF.name} 嘗試擲紅藍雙骰脫離戰場（需總和 ≥ 9）！`,
          actionPurpose: `${exTF.name} 兵力處於劣勢或須保存中樞／出省軍閥實力，企圖趁機跳出野戰板避免遭全殲。`,
          focusHex: hexId,
        });
        if (runOneBreakAway(exSide, exTF, opTF, myE, opE)) {
          this.finishBattle(`${exTF.name} 脫離檢定成功跳出戰場`);
          return;
        }
        // If failed breakaway and holds Evasive + Far-zone echelon, extract 1 Far echelon!
        const farEch = myE.find((e) => e.zone === 0);
        if (exTF.evasive > 0 && farEch) {
          exTF.evasive = 0;
          if (exSide === "red") b.redEscapedCubes += farEch.cubes;
          else b.kmtEscapedCubes += farEch.cubes;
          const ownId = farEch.ownerTfId || exTF.id;
          if (!b.escapedCubesByTf) b.escapedCubesByTf = {};
          b.escapedCubesByTf[ownId] = (b.escapedCubesByTf[ownId] || 0) + farEch.cubes;
          b.roundLog.push(`★ ${exTF.name} 消耗<b>迴避機動</b>：遠區 <b>${farEch.label}（${farEch.cubes} 塊）</b> 安全先行撤離！`);
          farEch.cubes = 0;
          this.ensureFlagshipLeader(exSide === "red" ? b.redEchelons : b.kmtEchelons);
          if (!myE.some((e) => e.cubes > 0)) {
            this.finishBattle(`${exTF.name} 憑迴避機動全數撤離戰場`);
            return;
          }
        }
        this.advanceToNextBattleRound(b);
        return;
      }

      this.setStepCommentary({
        side: b.attackerSide,
        category: "山地野戰",
        actionChoice: `【${hexLabel(hexId)} 山地野戰】雙方均拒絕脫離，繼續進入第 ${roundNum + 1}/${b.maxRounds} 輪血戰！`,
        actionPurpose: `雙方主力仍具作戰能力且均力圖於本處重創對手，戰局持續升溫。`,
        focusHex: hexId,
      });
      this.advanceToNextBattleRound(b);
    }

    runAutoInitiativeStep() {
      const p = this.state.pendingInitiative;
      if (!p) return;
      const st = this.state;
      const actSide = st.initiative;
      const challenger = p.challenger;
      const cLbl = challenger === "red" ? "紅軍" : "國軍";
      const actLbl = actSide === "red" ? "紅軍" : "國軍";

      if (p.type === "SI") {
        const isInterception = Boolean(p.isCompletionAttempt || p.isSichuanEastAttempt);
        const oppSide = challenger === "red" ? "kmt" : "red";
        const hasHotOpportunity = st.tfs.some(
          (e) =>
            !e.offmap &&
            !e.eliminated &&
            !e.completed &&
            e.side === oppSide &&
            (this.isStation(e) || e.intelHexes.length > 0)
        );
        const hurtTF = st.tfs
          .filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === challenger && t.evasive === 0)
          .sort((a, b) => (b.isHQ ? 10 : 0) + (b.hasBaggage ? 5 : 0) - ((a.isHQ ? 10 : 0) + (a.hasBaggage ? 5 : 0)) || a.cubes - b.cubes)[0];

        const mustSeize = isInterception || st.tally >= 2 || hasHotOpportunity || !hurtTF;
        let willSeize = mustSeize;
        let decDie = null;
        if (!mustSeize) {
          decDie = d6();
          willSeize = decDie <= 4;
          const chColor = challenger === "red" ? "red" : "blue";
          const decHtml = this.recordDiceRoll({
            label: `${cLbl}奪權傾向決策骰`,
            side: challenger,
            dice: [{ color: chColor, value: decDie }],
            totalText: `${decDie}（1–4 奪權／5–6 拿迴避）`,
            outcomeText: willSeize ? "決定擲紅藍雙骰嘗試奪權" : `放棄奪權，令 ${hurtTF.name} 拿迴避機動`,
          });
          if (!willSeize) {
            hurtTF.evasive = 1;
            st.pendingInitiative = null;
            this.log(
              "放棄奪權・拿迴避",
              challenger,
              `${cLbl}決策骰 ${decHtml}（5–6）：暫不爭搶主動權，改令 <b>${hurtTF.name}</b> 拿取 1 枚<b>「迴避機動」</b>標記（${actLbl}保權、失敗計數維持 ＋${st.tally}）。`
            );
            this.setStepCommentary({
              side: challenger,
              category: "奪取主動權",
              actionChoice: `${cLbl}放棄本次奪權機會，改令【${hurtTF.name}】拿取 1 枚「迴避機動」標記。`,
              actionPurpose: `當前失敗計數僅 ＋${st.tally}，直接奪權成功率偏低，優先替薄弱或關鍵縱隊囤積「迴避機動」標記（未來可供防空偵、防圍殲或奪權 ＋1/＋2 使用）。`,
              focusHex: hurtTF.hexes[hurtTF.hexes.length - 1] || null,
            });
            return;
          }
        }

        // Check Lin Biao auto-seize for Red if intercepting or tally low with urgent target
        const useLin = challenger === "red" && (isInterception || hasHotOpportunity) && this.canUseSkill("red", "林彪");
        const evTF = st.tfs.find((t) => !t.offmap && !t.eliminated && t.side === challenger && t.evasive > 0);
        this.setStepCommentary({
          side: challenger,
          category: "奪取主動權",
          actionChoice: useLin
            ? `${cLbl}發動【林彪・神速先鋒】直接奪取主動權！`
            : `${cLbl}選擇嘗試【奪取主動權】（擲紅藍雙骰 ＋ 失敗計數 ${st.tally}${evTF ? " ＋ 消耗迴避機動" : ""}，目標 ≥ 9）！`,
          actionPurpose: isInterception
            ? `對手正宣告關鍵突圍／東調！必須全力奪權以當場攔截並取消對手勝利行動。`
            : hasHotOpportunity
            ? `場上敵軍已有暴露圓柱或情報破綻，搶下主動權即可立刻發動情報鎖定或圍殲反擊！`
            : `目前失敗計數已累積至 ＋${st.tally}${evTF ? " 且手握迴避機動加值" : ""}，出手奪權勝算極高，力圖打斷${actLbl}的連續攻勢節奏。`,
          focusHex: p.completionHex || null,
        });
        this.resolveSeizeInitiative(Boolean(evTF), useLin, false);
        return;
      }

      // Type === "VforI" (Contested Red die vs Blue die!)
      const evTF = st.tfs.find((t) => !t.offmap && !t.eliminated && t.side === challenger && t.evasive > 0);
      this.setStepCommentary({
        side: challenger,
        category: "爭奪主動權",
        actionChoice: `觸發【爭奪主動權】（${p.reason}）：紅方擲紅骰、國方擲藍骰直接比大小${evTF ? `（挑戰方 ${cLbl} 同步消耗迴避機動加值）` : ""}！`,
        actionPurpose: `依規則由非主動方（${cLbl}）以單骰加上累計失敗計數（＋${st.tally}）挑戰原主動方（${actLbl}）單骰；若點數嚴格大於對手即奪回主導權，平手則由${actLbl}繼續連打！`,
        focusHex: null,
      });
      this.resolveVieForInitiative(Boolean(evTF), false);
    }

    finalizeStepCommentary(prevLogSeq, fallbackSide) {
      const st = this.state;
      if (!st) return null;
      const newLogs = st.logs.filter((l) => l.step > prevLogSeq).reverse();
      const plainSummary = newLogs
        .slice(-2)
        .map((l) => String(l.html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join(" ｜ ");

      const base = st._pendingCommentary || {
        side: fallbackSide || st.initiative,
        category: "戰局推演",
        actionChoice: `${(fallbackSide || st.initiative) === "red" ? "紅軍" : "國軍"}執行本步戰術行動。`,
        actionPurpose: `依據當前敵我軌跡長度與戰略目標推進態勢。`,
        focusHex: null,
      };
      st._pendingCommentary = null;

      const entry = {
        seq: ++st.commentarySeq,
        side: base.side,
        sideLabel: base.side === "red" ? "紅軍指揮部" : "國軍指揮部",
        category: base.category,
        actionChoice: base.actionChoice,
        actionPurpose: base.actionPurpose,
        outcome: plainSummary || "已完成本步部署。",
        focusHex: base.focusHex,
        diceRolls: (st.currentStepDice || []).map((d) => ({ ...d })),
        battleSnapshot: this.buildBattleSnapshot(st.battle),
        initiativeAfter: st.initiative,
        tallyAfter: st.tally,
        handoverCount: st.handoverCount,
        vpTotal: this.computeScenarioScore().total,
      };

      st.lastCommentary = entry;
      st.commentaryHistory.unshift(entry);
      if (st.commentaryHistory.length > 80) st.commentaryHistory.length = 80;
      return entry;
    }

    /**
     * Unified 1-Beat Stepper for Spectator Mode (觀戰解說) & Fast Mode (快速推演):
     * Handles BOTH Red and KMT turns, Time Lapse, Mountain Battles, and Seize/Vie for Initiative automatically!
     */
    runAutoTurnStep() {
      const st = this.state;
      if (!st) return { ok: false, ended: true };
      if (st.ended) return { ok: true, ended: true, commentary: st.lastCommentary };

      st.currentStepDice = [];
      st._pendingCommentary = null;
      const prevLogSeq = st.logSeq;
      const startSide = st.initiative;

      if (st.activeTimeLapse) {
        this.autoFinishTimeLapse();
      } else if (st.battle) {
        this.runAutoBattleStep();
      } else if (st.pendingInitiative) {
        this.runAutoInitiativeStep();
      } else {
        const curSide = st.initiative;
        const oppSide = curSide === "red" ? "kmt" : "red";
        const myTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === curSide);
        const opTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === oppSide);
        if (myTFs.length === 0 || opTFs.length === 0) {
          this.checkScenarioTriggers();
          if (!st.ended) {
            this.handoverInitiative("場上無可行動縱隊");
          }
        } else if (curSide === "kmt") {
          this.runSmartKmtAI(myTFs, opTFs);
        } else {
          this.runSmartRedAI(myTFs, opTFs);
        }
      }

      // Ensure no leftover interactive Time Lapse pauses Spectator/Fast playback
      if (st.activeTimeLapse) {
        this.autoFinishTimeLapse();
      }

      this.checkScenarioTriggers();
      const commentary = this.finalizeStepCommentary(prevLogSeq, startSide);
      this.emit();
      return { ok: true, ended: Boolean(st.ended), commentary };
    }

    /**
     * Fast Mode Instant Full-Match Simulator (快速推演・一鍵直達終局):
     * Suppresses per-step UI re-renders while running the exact same full rules & Red/Blue dice engine!
     */
    runFastSimulationToEnd(maxSteps = 450) {
      const st = this.state;
      if (!st) return { ok: false };
      let stepsRun = 0;
      const prevSilent = st._silentBatch;
      st._silentBatch = true;
      try {
        while (!st.ended && stepsRun < maxSteps) {
          this.runAutoTurnStep();
          stepsRun++;
        }
        if (!st.ended) {
          this.endGame(`高速推演已達 ${maxSteps} 步上限，戰局進入統一《紅方淨分》終局結算！`);
        }
      } finally {
        st._silentBatch = prevSilent;
      }
      this.emit();
      return {
        ok: true,
        ended: Boolean(st.ended),
        stepsRun,
        handoverCount: st.handoverCount,
        battlesFought: st.battlesFought || 0,
        totalDiceRolls: st.totalDiceRolls || 0,
        score: this.computeScenarioScore(),
      };
    }

    runAITurnStep() {
      const st = this.state;
      if (!st || st.ended || st.battle || st.pendingInitiative || st.activeTimeLapse) return { done: true };
      if (this.isAutoMode()) {
        return this.runAutoTurnStep();
      }
      const aiSide = st.enemySide;
      if (st.initiative !== aiSide) return { done: true };

      st.currentStepDice = [];
      st._pendingCommentary = null;
      const prevLogSeq = st.logSeq;

      const aiTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === aiSide);
      const plTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === st.playerSide);
      if (aiTFs.length === 0 || plTFs.length === 0) {
        this.handoverInitiative("場上無可行動縱隊");
        this.checkScenarioTriggers();
        this.emit();
        return { ok: true };
      }

      // Tutorial Scenario 00: Demonstrate authentic Atlantic Chase multi-action AI + player Seize Initiative (SI)!
      if (st.scenarioNum === 0) {
        const b2 = this.getTF("TF-B2");
        const r1 = this.getTF("TF-R1");
        const fought1707 = st.stats.kmtCubesLost > 0 || (this.getTF("TF-W3") && this.getTF("TF-W3").eliminated);
        if (!fought1707 && b2 && !b2.eliminated && this.isStation(b2)) {
          const tDieHtml = this.recordDiceRoll({
            label: "教學示範《行動表》",
            side: "kmt",
            dice: [{ color: "blue", value: 1 }],
            totalText: "1",
            outcomeText: "執行【北援鋪軌】",
          });
          this.log("電腦行動", "kmt", `虛擬對手查<b>《行動表》</b>${tDieHtml} ➔ 執行代碼 <b>【北援鋪軌】</b>`);
          this.aiPlotTrajectoryToward(b2, "1703", true, 10);
          st.aiConsecutiveKeeps = (st.aiConsecutiveKeeps || 0) + 1;
          this.emit();
          return { ok: true };
        }
        const kmtSearchedOnce = st.logs.some((l) => l.tag === "搜索包抄" && l.side === "kmt");
        if (!fought1707 && !kmtSearchedOnce && b2 && !b2.eliminated && !this.isStation(b2) && r1 && !this.isStation(r1)) {
          const shared = b2.hexes.find((h) => r1.hexes.includes(h));
          if (shared) {
            const xDieHtml = this.recordDiceRoll({
              label: "教學示範《行動表》",
              side: "kmt",
              dice: [{ color: "blue", value: 5 }],
              totalText: "5",
              outcomeText: "執行【搜索包抄】",
            });
            this.log("電腦行動", "kmt", `國方仍持有主動權，再次查<b>《行動表》</b>${xDieHtml} ➔ 執行 <b>【搜剿（迫使交戰 → 搜索包抄）】</b>！`);
            this.actionSweep(b2.id, r1.id, shared);
            this.emit();
            return { ok: true };
          }
        }
        const pDieHtml = this.recordDiceRoll({
          label: "教學示範《行動表》",
          side: "kmt",
          dice: [{ color: "blue", value: 6 }],
          totalText: "6",
          outcomeText: "執行【休整收攏】",
        });
        this.log("電腦行動", "kmt", `虛擬對手查<b>《行動表》</b>${pDieHtml} ➔ 執行代碼 <b>【休整收攏】</b>`);
        this.aiPassLongestTrajectory(aiTFs, "1708", "教學電腦休整收攏移交");
        this.emit();
        return { ok: true };
      }

      // =====================================================================
      // v4.0 SMART TACTICAL AI ENGINE (Dual-Playable Red AI & KMT AI — ZERO Weather Dice Tables!)
      // =====================================================================
      if (aiSide === "kmt") {
        this.runSmartKmtAI(aiTFs, plTFs);
      } else {
        this.runSmartRedAI(aiTFs, plTFs);
      }
      this.checkScenarioTriggers();
      this.finalizeStepCommentary(prevLogSeq, aiSide);
      this.emit();
      return { ok: true };
    }

    getSideDoctrine(side) {
      if (typeof window !== "undefined" && window.ChishuiCommander && typeof window.ChishuiCommander.getConfiguredStyle === "function") {
        const cfg = window.ChishuiCommander.getConfiguredStyle(side);
        if (cfg && cfg !== "random") return cfg;
      }
      if (this.state && this.state.matchDoctrines && this.state.matchDoctrines[side]) {
        return this.state.matchDoctrines[side];
      }
      return side === "red" ? "maneuver" : "fortress";
    }

    getDoctrineLabel(side, style = null) {
      const s = style || this.getSideDoctrine(side);
      if (side === "red") {
        if (s === "aggressive") return "銳進猛攻派";
        if (s === "elusive") return "幽靈迷霧派";
        return "穿插游擊派";
      }
      if (s === "blitz") return "中央急進派";
      if (s === "cautious") return "穩守保境派";
      return "碉堡圍剿派";
    }

    /**
     * Softmax temperature selector so the AI is NEVER rigidly scripted:
     * - Clearly dominant golden plays still fire decisively.
     * - Competing good tactical options (and opening variations!) are weighed organically by utility + doctrine + temperature!
     */
    pickWeightedAction(pool, temp = 2.8) {
      if (!Array.isArray(pool) || pool.length === 0) return null;
      pool.sort((a, b) => b.score - a.score);
      if (pool.length === 1) return pool[0];
      const top = pool[0].score;
      const spread = temp >= 3.5 ? 7.5 : 6.0;
      const viable = pool.filter((x) => x.score >= top - spread).slice(0, 6);
      if (viable.length === 1) return viable[0];
      const weights = viable.map((x) => Math.exp((x.score - top) / Math.max(0.8, temp)));
      const sumW = weights.reduce((s, w) => s + w, 0);
      let r = Math.random() * sumW;
      for (let i = 0; i < viable.length; i++) {
        r -= weights[i];
        if (r <= 0) return viable[i];
      }
      return viable[0];
    }

    runSmartKmtAI(kmtTFs, redTFs) {
      const st = this.state;
      const scNum = st.scenarioNum;
      const keeps = st.aiConsecutiveKeeps || 0;
      const doc = this.getSideDoctrine("kmt"); // "fortress" | "blitz" | "cautious"
      const docLbl = this.getDoctrineLabel("kmt", doc);
      const kDir = st.directives && st.directives.kmt;
      const docBias = {
        kill: (doc === "blitz" ? 4.5 : doc === "cautious" ? -1.0 : 1.0) + (kDir && kDir.type === "bleed_red" ? 3.5 : 0),
        pillbox:
          (doc === "fortress" ? 5.2 : doc === "cautious" ? 4.2 : 0.8) +
          (kDir && (kDir.type === "fortress_line" || kDir.type === "garrison_recruit") ? 4.0 : 0),
        recruit: (doc === "cautious" ? 4.0 : doc === "fortress" ? 2.5 : 0.8) + (kDir && kDir.type === "garrison_recruit" ? 4.0 : 0),
        split: doc === "blitz" ? 3.5 : doc === "fortress" ? 2.8 : 1.2,
        sweep: (doc === "blitz" ? 4.0 : doc === "fortress" ? 1.5 : 0.5) + (kDir && kDir.type === "bleed_red" ? 2.5 : 0),
        air: doc === "fortress" ? 2.5 : doc === "blitz" ? 2.0 : 1.5,
        scout: doc === "fortress" ? 2.8 : doc === "cautious" ? 2.5 : 1.2,
      };

      const nearestPair = (preferDecoy = true) => {
        let best = null;
        for (const a of kmtTFs) {
          for (const ah of a.hexes) {
            for (const p of redTFs) {
              for (const ph of p.hexes) {
                let d = hexGridDistance(ah, ph);
                if (preferDecoy && p.hasDecoy) d -= 1.2;
                if (p.isHQ) d -= 1.0;
                if (this.isStation(p)) d -= 0.7;
                if (!best || d < best.d) best = { a, p, ph, d };
              }
            }
          }
        }
        return best;
      };

      // Urgent Scenario Safeguards (Guiyang 1610 rescue & Jinsha boat burning)
      if (scNum === 6 || scNum === 12) {
        const redNearGuiyang = redTFs.some((r) => r.hexes.some((h) => hexGridDistance(h, "1610") <= 2));
        const hasGuiyangGuard = kmtTFs.some((k) => this.isStation(k) && k.hexes[0] === "1610");
        if (redNearGuiyang && !hasGuiyangGuard) {
          const gMover = [...kmtTFs].sort((a, b) => hexGridDistance(a.hexes[0], "1610") - hexGridDistance(b.hexes[0], "1610"))[0];
          if (gMover && !gMover.hexes.includes("1610") && keeps < 3 && this.aiPlotTrajectoryToward(gMover, "1610", false, 6)) {
            this.setStepCommentary({
              side: "kmt",
              category: "行軍佈勢",
              actionChoice: `［${docLbl}］急調【${gMover.name}】向 1610 貴陽鋪設救援軌跡（免花移動力、保留主動權）。`,
              actionPurpose: `紅軍已逼近貴陽 2 格內且城中缺乏國軍收束點守備，必須火速回援行營以阻止「貴陽行營驚魂」持續失分！`,
              focusHex: "1610",
            });
            st.aiConsecutiveKeeps = keeps + 1;
            return;
          }
        }
      }
      if (scNum === 11) {
        for (const k of kmtTFs) {
          if (!this.isStation(k)) continue;
          const hid = k.hexes[0];
          const f = Object.values(FERRIES).find(
            (x) => x.river.includes("金沙") && x.pair.includes(hid) && !st.markers.kmtFortFerries.has(x.key) && !st.markers.burnedFerries.has(x.key)
          );
          if (f) {
            this.setStepCommentary({
              side: "kmt",
              category: "整編會合",
              actionChoice: `［${docLbl}］令【${k.name}】於金沙江 ★${f.name}（${hexLabel(hid)}）執行【毀船封渡】。`,
              actionPurpose: `搶先焚毀南岸渡船並築碉封鎖，直接阻斷紅軍北渡金沙江的戰略通道，同時替國軍搶下 1 分淨分優勢並保留主動權。`,
              focusHex: hid,
            });
            this.actionKmtBurnBoatsSc11(k.id);
            st.aiConsecutiveKeeps = keeps + 1;
            return;
          }
        }
      }

      // Dynamic Tactical Utility Pool (Free, Non-Rigid Decision Making!)
      const pool = [];
      const pair = nearestPair(true);

      // Option 1: Engage exposed Red Station (direct kill or closing march!)
      const redStations = redTFs.filter((r) => this.isStation(r));
      if (redStations.length > 0) {
        let bestKill = null;
        for (const rs of redStations) {
          const rh = rs.hexes[0];
          for (const k of kmtTFs) {
            const coLoc = k.hexes.includes(rh);
            const dist = coLoc ? 0 : Math.min(...k.hexes.map((kh) => hexGridDistance(kh, rh)));
            const canReach = coLoc || (keeps < 3 && this.getStickCount(k) + dist <= 15);
            if (!canReach) continue;
            const scv = (rs.isHQ ? 34 : 21) + (k.cubes - rs.cubes) * 1.8 - dist * 2.4 + (coLoc ? 6 : 0) + docBias.kill;
            if (!bestKill || scv > bestKill.scv) bestKill = { k, rs, rh, coLoc, scv };
          }
        }
        if (bestKill && (bestKill.coLoc || bestKill.scv >= 14)) {
          pool.push({
            score: bestKill.scv,
            run: () => {
              if (!bestKill.coLoc && this.aiPlotTrajectoryToward(bestKill.k, bestKill.rh, false, 14)) {
                this.setStepCommentary({
                  side: "kmt",
                  category: "行軍佈勢",
                  actionChoice: `［${docLbl}］令【${bestKill.k.name}】鋪設合圍軌跡撲向暴露紅軍圓柱【${bestKill.rs.name}】（${hexLabel(bestKill.rh)}），保留主動權！`,
                  actionPurpose: `紅軍目標已暴露為 0 根木條收束點，先延伸木條進入同格，下步即可立即發動高勝率【6. 圍殲交戰】！`,
                  focusHex: bestKill.rh,
                });
                st.aiConsecutiveKeeps = Math.min(2, keeps + 1);
                return true;
              }
              if (bestKill.k.hexes.includes(bestKill.rh)) {
                this.setStepCommentary({
                  side: "kmt",
                  category: "圍殲交戰",
                  actionChoice: `［${docLbl}］令【${bestKill.k.name}】（${bestKill.k.cubes} 塊）對暴露圓柱【${bestKill.rs.name}】（${bestKill.rs.cubes} 塊）於 ${hexLabel(bestKill.rh)} 發動【6. 圍殲交戰】！`,
                  actionPurpose: `紅軍收束點暴露無掩護軌跡，發動圍殲將航跡總數壓到最低，力求開打山地野戰重創${bestKill.rs.isHQ ? "軍委中樞" : "紅軍主力"}！`,
                  focusHex: bestKill.rh,
                });
                this.actionEngage(bestKill.k.id, bestKill.rs.id, bestKill.rh);
                return true;
              }
              return false;
            },
          });
        }
      }

      // Option 2: Signals lock on spotted Red Trajectory
      const spottedReds = redTFs
        .filter((r) => !this.isStation(r) && r.intelHexes.length > 0)
        .sort((a, b) => (b.isHQ ? 20 : 0) + b.hexes.length - ((a.isHQ ? 20 : 0) + a.hexes.length));
      if (spottedReds.length > 0) {
        const tgt = spottedReds[0];
        const iHex = tgt.intelHexes.find((h) => kmtTFs.some((k) => k.hexes.includes(h))) || tgt.intelHexes[tgt.intelHexes.length - 1];
        pool.push({
          score: (tgt.isHQ ? 29 : 21) + Math.min(6, tgt.hexes.length * 0.6),
          run: () => {
            this.setStepCommentary({
              side: "kmt",
              category: "情報鎖定",
              actionChoice: `［${docLbl}］對附有情報標記的紅軍【${tgt.name}】於 ${hexLabel(iHex)} 發動【4. 情報鎖定】！`,
              actionPurpose: `強行將紅軍 ${tgt.hexes.length} 根長軌壓縮釘死於 ${hexLabel(iHex)} 收束點圓柱，剝奪紅軍迷霧並創造圍殲與空襲良機！`,
              focusHex: iHex,
            });
            this.actionSignals(tgt.id, iHex);
            return true;
          },
        });
      }

      // Option 3: Air Strike & Air Recon (automatically skipped if fog-grounded!)
      let airStrikeTgt = null;
      let airReconTgt = null;
      for (const r of redTFs) {
        for (const rh of r.hexes) {
          if (HEXES[rh].fog) continue;
          const airMod = this.getAirSupportMod("kmt", rh);
          if (airMod <= 0) continue;
          if (this.isStation(r) && (!airStrikeTgt || airMod > airStrikeTgt.airMod || r.isHQ)) {
            airStrikeTgt = { r, rh, airMod };
          } else if (!this.isStation(r) && r.hexes.length >= 2 && r.intelHexes.length === 0 && (!airReconTgt || airMod > airReconTgt.airMod)) {
            airReconTgt = { r, rh, airMod };
          }
        }
      }
      if (airStrikeTgt && airStrikeTgt.airMod >= 2) {
        pool.push({
          score: 20 + airStrikeTgt.airMod * 2.5 + (airStrikeTgt.r.isHQ ? 6 : 0) + docBias.air,
          run: () => {
            this.setStepCommentary({
              side: "kmt",
              category: "空襲轟炸",
              actionChoice: `［${docLbl}］出動空軍轟炸 ${hexLabel(airStrikeTgt.rh)} 之【${airStrikeTgt.r.name}】（空援 ＋${airStrikeTgt.airMod}）！`,
              actionPurpose: `目標處於收束點圓柱且落入機場近距空軍圈，可在我方零地面戰損風險下直接轟炸拔除紅軍木塊！`,
              focusHex: airStrikeTgt.rh,
            });
            this.actionAirStrike(airStrikeTgt.r.id, airStrikeTgt.rh);
            return true;
          },
        });
      }
      if (airReconTgt) {
        pool.push({
          score: 16.5 + airReconTgt.airMod * 2.0 + (airReconTgt.r.isHQ ? 4 : 0) + docBias.air,
          run: () => {
            this.setStepCommentary({
              side: "kmt",
              category: "空軍偵察",
              actionChoice: `［${docLbl}］自機場起飛偵察 ${hexLabel(airReconTgt.rh)} 之紅軍長軌【${airReconTgt.r.name}】（空援 ＋${airReconTgt.airMod}）！`,
              actionPurpose: `利用機場空偵先行掛上「情報」標記，啟動「空偵 ➔ 情報鎖定 ➔ 圍殲」連環圍剿！`,
              focusHex: airReconTgt.rh,
            });
            this.actionAirRecon(airReconTgt.r.id, airReconTgt.rh);
            return true;
          },
        });
      }

      // Option 4 (Freer v5.1!): Build Pillbox on ANY named city/town or mountain pass within 9 hexes of Red (or provincial capital!)
      const majorHubs = new Set(["1610", "0515", "1602", "1304", "1104", "1708", "1707", "0808", "1508", "1308", "1206", "0410", "0406", "2508", "2407"]);
      const pillCands = kmtTFs
        .filter((k) => {
          if (!this.canBuildPillbox(k).ok) return false;
          const hid = k.hexes[0];
          const minR = Math.min(...redTFs.map((r) => Math.min(...r.hexes.map((rh) => hexGridDistance(hid, rh)))));
          return majorHubs.has(hid) || HEXES[hid].pass || minR <= 9;
        })
        .sort((a, b) => {
          const ha = a.hexes[0];
          const hb = b.hexes[0];
          const sa = (majorHubs.has(ha) ? 4 : 0) + (HEXES[ha].pass ? 3 : 0);
          const sb = (majorHubs.has(hb) ? 4 : 0) + (HEXES[hb].pass ? 3 : 0);
          return sb - sa;
        });
      if (pillCands.length > 0) {
        const pk = pillCands[0];
        const hid = pk.hexes[0];
        const isMajor = majorHubs.has(hid) || HEXES[hid].pass;
        pool.push({
          score: 14.5 + (isMajor ? 4.0 : 1.5) + docBias.pillbox - st.markers.pillboxes.size * 1.4,
          run: () => {
            this.setStepCommentary({
              side: "kmt",
              category: "構築碉堡",
              actionChoice: `［${docLbl}］令【${pk.name}】提前於 ${hexLabel(hid)} 構築【國軍碉堡群】！`,
              actionPurpose: `依碉堡封鎖戰略搶先強化要鎮／關隘防禦，日後於此格迎戰紅軍將額外獲得碉堡掩護 －1（可疊加關隘達 －2）！`,
              focusHex: hid,
            });
            this.actionBuildPillbox(pk.id);
            return true;
          },
        });
      }

      // Option 5 (Freer v5.1!): KMT Town Recruit (保安團整補) in any safe unrecruited town
      const kRecruitCand = kmtTFs
        .filter((k) => this.canRecruitAtTown(k).ok && k.cubes <= (doc === "cautious" ? 8 : 6))
        .sort((a, b) => a.cubes - b.cubes)[0];
      if (kRecruitCand) {
        const hid = kRecruitCand.hexes[0];
        pool.push({
          score: 14.0 + Math.max(0, 7 - kRecruitCand.cubes) * 1.5 + docBias.recruit,
          run: () => {
            this.setStepCommentary({
              side: "kmt",
              category: "保安團整補",
              actionChoice: `［${docLbl}］令【${kRecruitCand.name}】（${kRecruitCand.cubes} 塊）於 ${hexLabel(hid)} 執行【地方保安團整補】（＋1 塊）！`,
              actionPurpose: `趁收束點駐守未整補之城鎮就地補充 1 顆兵力木塊，拉開對紅軍的消耗戰優勢！`,
              focusHex: hid,
            });
            this.actionTownRecruit(kRecruitCand.id);
            return true;
          },
        });
      }

      // Option 6 (Freer v5.1!): True Split (ALL 12 scenarios up to 8 columns, NO length <= 3 hardlock!) & Merge
      if (keeps < 2) {
        const kSplits = st.stats.kmtSplitsDone || 0;
        const bigK =
          kSplits < 3
            ? kmtTFs
                .filter((k) => this.isStation(k) && k.cubes >= (doc === "blitz" ? 6 : 7) && k.splitTurnHandover !== st.handoverCount && this.canSplitTF(k).ok)
                .sort((a, b) => b.cubes - a.cubes)[0]
            : null;
        if (bigK) {
          const spAmt = bigK.cubes >= 10 ? 4 : bigK.cubes >= 7 ? 3 : 2;
          pool.push({
            score: 14.2 + (bigK.cubes - 6) * 1.1 + docBias.split - kSplits * 2.0,
            run: () => {
              this.setStepCommentary({
                side: "kmt",
                category: "整編分兵",
                actionChoice: `［${docLbl}］令重兵縱隊【${bigK.name}】（${bigK.cubes} 塊）於 ${hexLabel(bigK.hexes[0])} 分遣出 ${spAmt} 塊堵截支隊（保留主動權）！`,
                actionPurpose: `將龐大慢速兵團拆出輕快偏師，可同步封堵多個渡口、關隘或雙路夾擊紅軍長軌！`,
                focusHex: bigK.hexes[0],
              });
              this.actionSplitTF(bigK.id, spAmt);
              st.aiConsecutiveKeeps = keeps + 1;
              return true;
            },
          });
        }
        for (const a of kmtTFs) {
          if (!this.isStation(a) || a.cubes > 3 || a.splitTurnHandover === st.handoverCount) continue;
          const partner = kmtTFs.find((b) => b.id !== a.id && b.splitTurnHandover !== st.handoverCount && this.canMergeTF(a.id, b.id).ok);
          if (partner) {
            pool.push({
              score: 16.5 + (4 - a.cubes) * 1.5,
              run: () => {
                this.setStepCommentary({
                  side: "kmt",
                  category: "整編合兵",
                  actionChoice: `［${docLbl}］於 ${hexLabel(a.hexes[0])} 將殘部【${a.name}】（${a.cubes} 塊）併入【${partner.name}】（${partner.cubes} 塊）合兵集結（保權）！`,
                  actionPurpose: `集中同格分散受損兵力避免遭紅軍各個擊破，重組主力鐵拳！`,
                  focusHex: a.hexes[0],
                });
                this.actionMergeTF(a.id, partner.id);
                st.aiConsecutiveKeeps = keeps + 1;
                return true;
              },
            });
            break;
          }
        }
      }

      // Option 7: Smart Scout Deployment
      const kScoutLegal = this.getLegalScoutDeployHexes("kmt");
      if (kScoutLegal.length > 0) {
        const hitS = kScoutLegal.find((x) => x.enemyUnspotted) || kScoutLegal.find((x) => x.hasEnemyTraj);
        const canFreeS = this.getScoutSet("kmt").size < this.getScoutCap("kmt") && !st.freeScoutKeepUsed && keeps < 3;
        if (hitS || canFreeS) {
          pool.push({
            score: (hitS ? 18.0 : 14.0) + docBias.scout,
            run: () => this.aiDeploySmartScout("kmt", redTFs),
          });
        }
      }

      // Option 8: Sc#03 Sichuan East Completion
      if (scNum === 3) {
        const eastCand = [...kmtTFs].sort((a, b) => hexGridDistance(a.hexes[a.hexes.length - 1], "1406") - hexGridDistance(b.hexes[b.hexes.length - 1], "1406"))[0];
        if (eastCand && eastCand.hexes.includes("1406") && eastCand.intelHexes.length === 0 && this.getStickCount(eastCand) <= 6) {
          pool.push({
            score: 36,
            run: () => {
              st.actionCount++;
              this.setStepCommentary({
                side: "kmt",
                category: "戰略東調",
                actionChoice: `［${docLbl}］川軍【${eastCand.name}】於 1406 古藺宣告完成東調黔北任務！`,
                actionPurpose: `該縱隊已進抵古藺且軌跡精簡無情報，若紅軍奪權攔截失敗即可完成東調並拉低紅方淨分（－3 分）！`,
                focusHex: "1406",
              });
              this.promptInitiative("SI", `攔截 ${eastCand.name} 東調古藺`, {
                isSichuanEastAttempt: true,
                completionTfId: eastCand.id,
                completionHex: "1406",
              });
              return true;
            },
          });
        }
      }

      // Option 9: Sweep co-located Red Trajectory
      let bestSweep = null;
      for (const k of kmtTFs) {
        for (const r of redTFs) {
          if (this.isStation(r)) continue;
          const sh = k.hexes.find((h) => r.hexes.includes(h));
          if (!sh) continue;
          const totalSticks = this.getStickCount(k) + this.getStickCount(r);
          const airB = this.getAirSupportMod("kmt", sh);
          const scoutB = st.markers.scoutsKmt.has(sh) ? 1 : 0;
          if (totalSticks <= 15 || airB >= 2 || scoutB > 0 || r.contactHex === sh) {
            const scv = (16 - totalSticks) + airB * 2 + scoutB * 2 + (r.isHQ ? 4 : 0);
            if (!bestSweep || scv > bestSweep.scv) bestSweep = { k, r, sh, scv, totalSticks, airB, scoutB };
          }
        }
      }
      if (bestSweep && (keeps >= 1 || bestSweep.scv >= 3)) {
        pool.push({
          score: 12.5 + bestSweep.scv * 0.8 + docBias.sweep,
          run: () => {
            this.setStepCommentary({
              side: "kmt",
              category: "搜索包抄",
              actionChoice: `［${docLbl}］令【${bestSweep.k.name}】於 ${hexLabel(bestSweep.sh)} 對紅軍長軌【${bestSweep.r.name}】發動【5. 搜索包抄】！`,
              actionPurpose: `雙方交會合計航跡僅 ${bestSweep.totalSticks} 根${bestSweep.airB ? `、享空援 ＋${bestSweep.airB}` : ""}${
                bestSweep.scoutB ? "、有偵察兵嚮導 ＋1" : ""
              }，藉搜索截斷壓縮敵蹤或直接目視釘成圓柱！`,
              focusHex: bestSweep.sh,
            });
            this.actionSweep(bestSweep.k.id, bestSweep.r.id, bestSweep.sh);
            return true;
          },
        });
      }

      // Option 10: Flexible Multi-Column / Multi-Axis Intercept, Directive Capture & Flanking Cut-Off!
      if (keeps < 3 && pair) {
        const movers = [...kmtTFs]
          .filter((k) => this.getStickCount(k) <= 11)
          .sort((a, b) => this.getStickCount(a) - this.getStickCount(b));
        const brkGoals = st.scenario.structured.breakoutHexes || st.scenario.structured.goalCities || [];
        const altTargets = [];
        if (kDir && kDir.hexId) altTargets.push({ hex: kDir.hexId, desc: `搶卡本局戰區任務咽喉 ${hexLabel(kDir.hexId)}`, bonus: 2.5 });
        if (brkGoals.length > 0) altTargets.push({ hex: brkGoals[0], desc: `搶先卡死戰略要衝 ${hexLabel(brkGoals[0])}`, bonus: 0.6 });
        if (redTFs.length > 1) {
          const altR = redTFs[Math.floor(Math.random() * redTFs.length)];
          const altRh = altR.hexes[altR.hexes.length - 1];
          altTargets.push({ hex: altRh, desc: `分兵抄襲側翼【${altR.name}】`, bonus: 0.4 });
        }

        let addedPlots = 0;
        for (const mover of movers) {
          if (addedPlots >= 3) break;
          let targetHex = pair.ph;
          let tagDesc = `追擊紅軍【${pair.p.name}】`;
          let extraB = 0;
          if (addedPlots > 0 && altTargets[addedPlots - 1] && !mover.hexes.includes(altTargets[addedPlots - 1].hex)) {
            targetHex = altTargets[addedPlots - 1].hex;
            tagDesc = altTargets[addedPlots - 1].desc;
            extraB = altTargets[addedPlots - 1].bonus;
          }
          if (mover.hexes.includes(targetHex)) continue;
          const m = mover;
          const th = targetHex;
          const td = tagDesc;
          pool.push({
            score: 14.4 + extraB - addedPlots * 0.5 + (this.isStation(m) ? 1.5 : 0) + (doc === "blitz" ? 2.0 : 0),
            run: () => {
              if (this.aiPlotTrajectoryToward(m, th, false, Math.min(7, 15 - this.getStickCount(m)))) {
                this.setStepCommentary({
                  side: "kmt",
                  category: "行軍佈勢",
                  actionChoice: `［${docLbl}］令【${m.name}】免花移動力鋪設木條，${td}（目前 ${m.hexes.length}/15 根、保權）。`,
                  actionPurpose: `自由調動多路兵力展開分進合圍，壓縮紅軍機動走廊並爭取下步交會包抄機會！`,
                  focusHex: m.hexes[m.hexes.length - 1] || th,
                });
                st.aiConsecutiveKeeps = keeps + 1;
                return true;
              }
              return false;
            },
          });
          addedPlots++;
        }
      }

      // Execute chosen dynamic action from the pool (higher opening temperature so Turn 1-3 never feel fixed!)
      if (pool.length > 0) {
        const picked = this.pickWeightedAction(pool, st.handoverCount < 2 ? 3.8 : 2.9);
        if (picked && picked.run() !== false) return;
        for (const alt of pool) {
          if (alt !== picked && alt.run() !== false) return;
        }
      }

      // Fallback: Smart Pass / Chiang Kai-shek All-Pass
      const longTrajs = kmtTFs.filter((k) => !this.isStation(k) && k.hexes.length >= 8);
      if (longTrajs.length >= 3 && this.canUseSkill("kmt", "蔣介石")) {
        st.leaderUses["蔣介石"]--;
        const allTrajs = kmtTFs.filter((k) => !this.isStation(k));
        this.setStepCommentary({
          side: "kmt",
          category: "將領特技",
          actionChoice: `［${docLbl}］發動總部特技【蔣介石・全軍收攏】，一次收縮全場 ${allTrajs.length} 支國軍長軌並移交主動權！`,
          actionPurpose: `多路追兵軌跡過長，統一收攏各部向紅軍方向靠攏以重整下波攻勢！`,
          focusHex: pair ? pair.ph : null,
        });
        for (const kt of allTrajs) {
          this.autoResolveTimeLapse(kt, "蔣介石全軍收攏", pair ? pair.ph : null);
        }
        this.handoverInitiative("國軍全軍收攏完畢");
        return;
      }
      this.aiPassLongestTrajectory(
        kmtTFs,
        pair ? pair.ph : null,
        "國軍電腦休整收攏防線",
        pair
          ? `［${docLbl}］優先收縮最長追擊軌跡並朝紅軍【${pair.p.name}】（${hexLabel(pair.ph)}）收攏，壓低航跡總數以利下波包抄。`
          : null
      );
    }

    runSmartRedAI(redTFs, kmtTFs) {
      const st = this.state;
      const scNum = st.scenarioNum;
      const keeps = st.aiConsecutiveKeeps || 0;
      const scStruct = st.scenario.structured;
      const breakouts = scStruct.breakoutHexes || [];
      const goalCities = scStruct.goalCities || [];
      const doc = this.getSideDoctrine("red"); // "maneuver" | "aggressive" | "elusive"
      const docLbl = this.getDoctrineLabel("red", doc);
      const rDir = st.directives && st.directives.red;
      const docBias = {
        engage: (doc === "aggressive" ? 5.5 : doc === "elusive" ? -2.5 : 1.5) + (rDir && rDir.type === "annihilate" ? 3.5 : 0),
        split: doc === "maneuver" ? 4.5 : doc === "elusive" ? 2.5 : 1.5,
        pontoon: (doc === "maneuver" ? 4.0 : doc === "elusive" ? 2.5 : 2.0) + (rDir && rDir.type === "expand_base" ? 3.0 : 0),
        recruit: (doc === "elusive" ? 3.5 : doc === "maneuver" ? 2.8 : 1.5) + (rDir && rDir.type === "expand_base" ? 4.2 : 0),
        erju: doc === "maneuver" ? 3.0 : doc === "elusive" ? 3.5 : 2.0,
        shed: doc === "elusive" ? 4.5 : doc === "maneuver" ? 1.5 : -1.0,
      };

      const pickRedGoalsFor = (tf) => {
        const out = [];
        if (tf.hasBaggage && !st.zhaxiDone) out.push("1206");
        if (rDir && rDir.hexId && !tf.isHQ) out.push(rDir.hexId);
        if (st.markers.rv.size > 0 && (scNum === 1 || scNum === 3 || scNum === 5 || scNum === 9)) {
          const rvArr = [...st.markers.rv].sort(
            (a, b) => hexGridDistance(tf.hexes[tf.hexes.length - 1], a) - hexGridDistance(tf.hexes[tf.hexes.length - 1], b)
          );
          if (scNum !== 1 || st.markers.rvRemovedCount < 1) out.push(...rvArr);
        }
        if ([2, 8, 9, 11].includes(scNum) && st.markers.boats.size === 0) {
          const wantRiver = scNum === 9 ? "長江" : "金沙";
          const candF = Object.values(FERRIES).filter(
            (f) => f.breakout && f.river.includes(wantRiver) && !st.markers.burnedFerries.has(f.key) && !st.markers.kmtFortFerries.has(f.key)
          );
          if (candF.length > 0) {
            const bestF = candF.sort(
              (a, b) =>
                hexGridDistance(tf.hexes[tf.hexes.length - 1], a.pair[1]) -
                hexGridDistance(tf.hexes[tf.hexes.length - 1], b.pair[1])
            )[0];
            const d0 = hexGridDistance(tf.hexes[tf.hexes.length - 1], bestF.pair[0]);
            const d1 = hexGridDistance(tf.hexes[tf.hexes.length - 1], bestF.pair[1]);
            out.push(d0 <= d1 ? bestF.pair[0] : bestF.pair[1]);
          }
        }
        const poolH = [...breakouts, ...goalCities];
        if (rDir && rDir.hexId) poolH.push(rDir.hexId);
        if (poolH.length === 0) poolH.push("1708");
        poolH.sort((a, b) => hexGridDistance(tf.hexes[tf.hexes.length - 1], a) - hexGridDistance(tf.hexes[tf.hexes.length - 1], b));
        for (const h of poolH) if (!out.includes(h)) out.push(h);
        return out;
      };
      const pickRedGoalFor = (tf) => pickRedGoalsFor(tf)[0];

      // Immediate Victory / Milestone Actions (Breakout, Zhaxi Reorg, RV, Seize Boats)!
      for (const r of redTFs) {
        const brkChk = this.canAttemptBreakout(r);
        if (brkChk.ok) {
          this.setStepCommentary({
            side: "red",
            category: "戰略突圍",
            actionChoice: `［${docLbl}］令【${r.name}】於 ${hexLabel(brkChk.hitHex)} 宣告【9. 戰略突圍】！`,
            actionPurpose: `該縱隊已進抵突圍出口且木條精簡（${this.getStickCount(r)} 根 ≤ 6）無情報掛鉤；只要國軍奪權攔截失敗即可成功突圍得分並保留主動權！`,
            focusHex: brkChk.hitHex,
          });
          this.actionBreakout(r.id);
          return;
        }
        if (this.isStation(r)) {
          const hid = r.hexes[0];
          if (r.hasBaggage && !st.zhaxiDone && hid === "1206") {
            this.setStepCommentary({
              side: "red",
              category: "整編會合",
              actionChoice: `［${docLbl}］令軍委縱隊【${r.name}】於 1206 扎西執行【3. 扎西整編】！`,
              actionPurpose: `卸除「大搬家輜重」後，軍委移動力立即大幅暴增並賺取戰役里程碑高分（保留主動權）！`,
              focusHex: "1206",
            });
            this.actionZhaxiReorg(r.id);
            st.aiConsecutiveKeeps = keeps + 1;
            return;
          }
          if (st.markers.rv.has(hid)) {
            this.setStepCommentary({
              side: "red",
              category: "整編會合",
              actionChoice: `［${docLbl}］令【${r.name}】於 ${hexLabel(hid)} 啟動【會合點】任務！`,
              actionPurpose: `穩駐會合點可直接賺取紅方淨分／補給擴紅並解鎖後續突圍條件！`,
              focusHex: hid,
            });
            this.actionTriggerRV(r.id);
            if (!st.pendingInitiative) st.aiConsecutiveKeeps = keeps + 1;
            return;
          }
          const sealedF = Object.values(FERRIES).find(
            (f) => f.breakout && f.pair.includes(hid) && !st.markers.boats.has(f.key) && !st.markers.burnedFerries.has(f.key)
          );
          if (sealedF && [2, 8, 9, 11, 12].includes(scNum)) {
            const useChen = r.leaders.includes("陳賡") && st.leaderUses["陳賡"] > 0;
            this.setStepCommentary({
              side: "red",
              category: "整編會合",
              actionChoice: `［${docLbl}］令【${r.name}】於 ★${sealedF.name}（${hexLabel(hid)}）執行【奪取渡船】${useChen ? "（陳賡特技必成）" : ""}！`,
              actionPurpose: `大江封鎖渡口非奪船不可跨越，拿下渡船標記即可為全軍打開北渡天險的生路！`,
              focusHex: hid,
            });
            this.actionSeizeBoats(r.id, sealedF.key, useChen);
            if (st.initiative === "red") st.aiConsecutiveKeeps = keeps + 1;
            return;
          }
        }
      }

      // Dynamic Tactical Utility Pool for Red!
      const pool = [];

      // Option 0 (Multi-Direction, Non-Rigid!): Red HQ Evasion enters the dynamic pool with 4 directional escape choices!
      const hq = redTFs.find((r) => r.isHQ);
      if (hq && this.isStation(hq) && keeps < 3) {
        const curH = hq.hexes[0];
        const kmtDistMin = kmtTFs.length ? Math.min(...kmtTFs.map((k) => Math.min(...k.hexes.map((kh) => hexGridDistance(curH, kh))))) : 9;
        const underAir = this.getAirSupportMod("kmt", curH) > 0 && !HEXES[curH].fog;
        if (kmtDistMin <= 3 || underAir) {
          const primaryGoal = pickRedGoalFor(hq);
          const safeCands = Object.values(HEXES)
            .filter((hx) => hx.id !== curH && !hx.air && !st.markers.militia.has(hx.id))
            .map((hx) => {
              const dFromHq = hexGridDistance(curH, hx.id);
              if (dFromHq < 4 || dFromHq > 8) return null;
              const minKmt = Math.min(...kmtTFs.map((k) => Math.min(...(kmtTFs.length ? k.hexes.map((kh) => hexGridDistance(hx.id, kh)) : [9]))));
              const airPen = this.getAirSupportMod("kmt", hx.id) * 2.5;
              const fogBonus = hx.fog ? 3 : hx.lv >= 4 ? 1.5 : 0;
              const goalDist = primaryGoal ? hexGridDistance(hx.id, primaryGoal) * 0.45 : 0;
              const angleBucket = Math.floor(((Math.atan2(hx.y - HEXES[curH].y, hx.x - HEXES[curH].x) + Math.PI) / (2 * Math.PI)) * 6);
              return { id: hx.id, bucket: angleBucket, score: minKmt * 1.4 + fogBonus - airPen - goalDist };
            })
            .filter(Boolean)
            .sort((a, b) => b.score - a.score);

          // Pick up to 3 distinct directional escape routes (e.g., West, South-West, North!) so openings NEVER lock to 1 hex!
          const distinctDirs = [];
          const seenBuckets = new Set();
          if (primaryGoal && primaryGoal !== curH && this.getAirSupportMod("kmt", primaryGoal) < 2) {
            distinctDirs.push(primaryGoal);
          }
          for (const sc of safeCands) {
            if (distinctDirs.length >= 3) break;
            if (!seenBuckets.has(sc.bucket) && !distinctDirs.includes(sc.id)) {
              seenBuckets.add(sc.bucket);
              distinctDirs.push(sc.id);
            }
          }
          const urgency = (kmtDistMin <= 1 ? 8.5 : kmtDistMin === 2 ? 3.0 : 0) + (underAir ? 2.5 : 0);
          distinctDirs.forEach((escHex, idx) => {
            pool.push({
              score: 19.2 + urgency - idx * 0.9 + docBias.shed * 0.5,
              run: () => {
                if (this.aiPlotTrajectoryToward(hq, escHex, true, 7 + (idx % 2))) {
                  this.setStepCommentary({
                    side: "red",
                    category: "行軍佈勢",
                    actionChoice: `［${docLbl}］掩護軍委中樞【${hq.name}】脫離暴露圓柱，改道向 ${hexLabel(escHex)} 鋪設 ${hq.hexes.length} 根隱蔽長軌（保權）！`,
                    actionPurpose: `${underAir ? "軍委圓柱正處於國軍空襲圈內" : "國軍追兵逼近 3 格內"}，靈活擇向展開長軌化實為虛保衛中樞安全！`,
                    focusHex: hq.hexes[hq.hexes.length - 1] || escHex,
                  });
                  st.aiConsecutiveKeeps = keeps + 1;
                  return true;
                }
                return false;
              },
            });
          });
        }
      }

      // Option 1: Black Guerrilla Ambush
      for (const g of redTFs.filter((r) => r.stick === "black")) {
        for (const k of kmtTFs) {
          const sh = g.hexes.find((h) => k.hexes.includes(h) && (this.isStation(k) || k.intelHexes.includes(h) || k.contactHex === h));
          if (sh) {
            pool.push({
              score: 22.5 + docBias.engage * 0.4,
              run: () => {
                this.setStepCommentary({
                  side: "red",
                  category: "游擊伏擊",
                  actionChoice: `［${docLbl}］令黑木條游擊隊【${g.name}】於 ${hexLabel(sh)} 伏擊【${k.name}】！`,
                  actionPurpose: `目標已處於暴露圓柱或帶情報，發動高山隱密伏擊消耗國軍兵力木塊並掛上接觸標記！`,
                  focusHex: sh,
                });
                this.actionGuerrilla(g.id, k.id, sh, "ambush", false);
                return true;
              },
            });
            break;
          }
        }
      }

      // Option 2: Engage exposed KMT Station
      for (const k of kmtTFs.filter((x) => this.isStation(x))) {
        const kh = k.hexes[0];
        const strongRed = redTFs
          .filter((r) => !r.isHQ && r.hexes.includes(kh) && r.cubes + (doc === "aggressive" ? 2 : 0) >= k.cubes)
          .sort((a, b) => b.cubes - a.cubes)[0];
        if (strongRed) {
          pool.push({
            score: 18.5 + (strongRed.cubes - k.cubes) * 1.8 + (goalCities.includes(kh) ? 4 : 0) + docBias.engage,
            run: () => {
              this.setStepCommentary({
                side: "red",
                category: "圍殲交戰",
                actionChoice: `［${docLbl}］令紅軍主力【${strongRed.name}】（${strongRed.cubes} 塊）於 ${hexLabel(kh)} 猛攻暴露國軍【${k.name}】（${k.cubes} 塊）！`,
                actionPurpose: `敵軍孤軍收束為圓柱，趁勢發動運動戰圍殲拔除敵方木塊並奪取要衝！`,
                focusHex: kh,
              });
              this.actionEngage(strongRed.id, k.id, kh);
              return true;
            },
          });
          break;
        }
      }

      // Option 3: Signals lock on spotted KMT Trajectory
      const spottedKmt = kmtTFs.find((k) => !this.isStation(k) && k.intelHexes.length > 0 && (k.cubes <= 7 || scNum === 4 || scNum === 5 || doc === "aggressive"));
      if (spottedKmt) {
        const ih = spottedKmt.intelHexes[spottedKmt.intelHexes.length - 1];
        pool.push({
          score: 16.5 + (keeps >= 1 ? 2.5 : 0) + docBias.engage * 0.5,
          run: () => {
            this.setStepCommentary({
              side: "red",
              category: "情報鎖定",
              actionChoice: `［${docLbl}］對帶情報之國軍【${spottedKmt.name}】於 ${hexLabel(ih)} 發動【4. 情報鎖定】！`,
              actionPurpose: `將國軍追兵軌跡釘死於 ${hexLabel(ih)} 收束點，打亂敵合圍網並創造紅軍反擊契機！`,
              focusHex: ih,
            });
            this.actionSignals(spottedKmt.id, ih);
            return true;
          },
        });
      }

      // Option 4: Red Erju Cipher Intercept (曾希聖二局常駐截電)
      if (this.canUseSkill("red", "曾希聖")) {
        const unspottedKmt = kmtTFs
          .filter((k) => !this.isStation(k) && k.intelHexes.length === 0)
          .sort((a, b) => b.cubes - a.cubes || b.hexes.length - a.hexes.length)[0];
        if (unspottedKmt) {
          const bestHex = unspottedKmt.hexes[unspottedKmt.hexes.length - 1];
          pool.push({
            score: 19.5 + docBias.erju,
            run: () => {
              this.setStepCommentary({
                side: "red",
                category: "二局破密",
                actionChoice: `［${docLbl}］發動【曾希聖・二局破密】截獲敵電，於【${unspottedKmt.name}】之 ${hexLabel(bestHex)} 免費掛上「情報」（保權）！`,
                actionPurpose: `善用每 3 輪易手重整之二局截電，不交主動權即可鎖定國軍主力動向！`,
                focusHex: bestHex,
              });
              this.activateLeaderSkill("曾希聖", { side: "red", targetTfId: unspottedKmt.id, hexId: bestHex });
              st.aiConsecutiveKeeps = keeps + 1;
              return true;
            },
          });
        }
      }

      // Option 5: Red Scout Deployment
      const rScoutLegal = this.getLegalScoutDeployHexes("red");
      if (rScoutLegal.length > 0) {
        const hitS = rScoutLegal.find((x) => x.enemyUnspotted) || rScoutLegal.find((x) => x.hasEnemyTraj);
        const canFreeS = this.getScoutSet("red").size < this.getScoutCap("red") && !st.freeScoutKeepUsed && keeps < 3;
        if (hitS || canFreeS) {
          pool.push({
            score: hitS ? 17.5 : 14.5,
            run: () => this.aiDeploySmartScout("red", kmtTFs),
          });
        }
      }

      // Option 6 (Freer v5.1!): Red True Split (NO length <= 3 hardlock! Works across ALL 12 scenarios up to 8 columns!) & Merge
      if (keeps < 2 && scNum !== 1) {
        const rSplits = st.stats.redSplitsDone || 0;
        const minSplitCubes = doc === "maneuver" ? 5 : 6;
        const bigR =
          rSplits < 3
            ? redTFs
                .filter((r) => this.isStation(r) && !r.isHQ && r.cubes >= minSplitCubes && r.splitTurnHandover !== st.handoverCount && this.canSplitTF(r).ok)
                .sort((a, b) => b.cubes - a.cubes)[0]
            : null;
        if (bigR) {
          const spAmt = bigR.cubes >= 7 ? 3 : 2;
          pool.push({
            score: 14.5 + (bigR.cubes - 5) * 1.1 + docBias.split - rSplits * 2.0,
            run: () => {
              this.setStepCommentary({
                side: "red",
                category: "整編分兵",
                actionChoice: `［${docLbl}］令【${bigR.name}】（${bigR.cubes} 塊）於 ${hexLabel(bigR.hexes[0])} 分遣出 ${spAmt} 塊高速支隊（6–7 點移動力・保權）！`,
                actionPurpose: `以分兵聲東擊西拉扯國軍兵力，輕快支隊更能趁隙搶渡、穿插或襲擾敵側翼！`,
                focusHex: bigR.hexes[0],
              });
              this.actionSplitTF(bigR.id, spAmt);
              st.aiConsecutiveKeeps = keeps + 1;
              return true;
            },
          });
        }
        for (const a of redTFs) {
          if (!this.isStation(a) || a.cubes > 3 || a.isHQ || a.splitTurnHandover === st.handoverCount) continue;
          const partner = redTFs.find((b) => b.id !== a.id && b.splitTurnHandover !== st.handoverCount && this.canMergeTF(a.id, b.id).ok);
          if (partner) {
            pool.push({
              score: 16.0 + (4 - a.cubes) * 1.4,
              run: () => {
                this.setStepCommentary({
                  side: "red",
                  category: "整編合兵",
                  actionChoice: `［${docLbl}］於 ${hexLabel(a.hexes[0])} 將殘部【${a.name}】（${a.cubes} 塊）併入【${partner.name}】（${partner.cubes} 塊）合兵整編（保權）！`,
                  actionPurpose: `受損小股合兵成強健主力，避免遭國軍分進吃掉！`,
                  focusHex: a.hexes[0],
                });
                this.actionMergeTF(a.id, partner.id);
                st.aiConsecutiveKeeps = keeps + 1;
                return true;
              },
            });
            break;
          }
        }
      }

      // Option 7 (Freer v5.1!): Red Engineer Pontoon Bridge on ANY unbridged Chishui River bank (up to 3 pontoons!)
      if (st.markers.pontoonBridges.size < 3) {
        for (const r of redTFs) {
          if (!this.isStation(r)) continue;
          const hid = r.hexes[0];
          const adjEdges = this.getAdjacentUnbridgedEdges(hid);
          if (adjEdges.length === 0) continue;
          const gHex = pickRedGoalFor(r);
          const curDist = gHex ? hexGridDistance(hid, gHex) : 99;
          const helpful = adjEdges.find((e) => !gHex || hexGridDistance(e.toHex, gHex) <= curDist) || adjEdges[0];
          pool.push({
            score: 15.5 + docBias.pontoon - st.markers.pontoonBridges.size * 1.5,
            run: () => {
              this.setStepCommentary({
                side: "red",
                category: "工兵架浮橋",
                actionChoice: `［${docLbl}］令【${r.name}】工兵連於 ${hexLabel(hid)} ↔ ${hexLabel(helpful.toHex)} 架設【臨時浮橋】！`,
                actionPurpose: `將赤水無橋涉水段化為固定 1 點通行的浮橋，免除跨河單骰不確定性，助全軍神速四渡赤水！`,
                focusHex: hid,
              });
              this.actionBuildPontoon(r.id, helpful.ek);
              return true;
            },
          });
          break;
        }
      }

      // Option 8 (Freer v5.1!): Red Town Recruit (打土豪擴紅籌糧) in safe unrecruited towns
      const rRecruitCand = redTFs
        .filter((r) => {
          if (!this.canRecruitAtTown(r).ok) return false;
          if (r.cubes > 6 && !(r.isHQ && r.cubes <= 7)) return false;
          const hid = r.hexes[0];
          return !kmtTFs.some((k) => k.hexes.some((kh) => hexGridDistance(hid, kh) <= 1));
        })
        .sort((a, b) => a.cubes - b.cubes)[0];
      if (rRecruitCand) {
        const hid = rRecruitCand.hexes[0];
        pool.push({
          score: 14.5 + Math.max(0, 7 - rRecruitCand.cubes) * 1.3 + docBias.recruit,
          run: () => {
            this.setStepCommentary({
              side: "red",
              category: "擴紅籌糧",
              actionChoice: `［${docLbl}］令【${rRecruitCand.name}】（${rRecruitCand.cubes} 塊）於 ${hexLabel(hid)} 執行【打土豪擴紅籌糧】（＋1 塊）！`,
              actionPurpose: `趁敵軍尚未合圍，就地發動群眾補充 1 顆兵力木塊，維持長征持續作戰能力！`,
              focusHex: hid,
            });
            this.actionTownRecruit(rRecruitCand.id);
            return true;
          },
        });
      }

      // Option 9: Shed Intel tail if spotted Red HQ/main column is at risk
      const endangeredRed = redTFs.find(
        (r) => !this.isStation(r) && r.intelHexes.length > 0 && ((r.isHQ && keeps >= 1) || (r.hexes.length >= 6 && keeps >= 2))
      );
      if (endangeredRed) {
        const gHex = pickRedGoalFor(endangeredRed);
        const nonIntelEnd = !endangeredRed.intelHexes.includes(endangeredRed.hexes[endangeredRed.hexes.length - 1])
          ? endangeredRed.hexes[endangeredRed.hexes.length - 1]
          : !endangeredRed.intelHexes.includes(endangeredRed.hexes[0])
          ? endangeredRed.hexes[0]
          : gHex;
        const keepRef = endangeredRed.isHQ ? nonIntelEnd || gHex : gHex;
        pool.push({
          score: (endangeredRed.isHQ ? 21.0 : 14.5) + docBias.shed,
          run: () => {
            this.setStepCommentary({
              side: "red",
              category: "休整收攏",
              actionChoice: `［${docLbl}］令已掛上情報的【${endangeredRed.name}】執行【2. 休整收攏】，主動拔除暴露端點木條！`,
              actionPurpose: `趕在國軍發動「情報鎖定」釘死圍殲前甩脫情報尾端，順勢朝 ${hexLabel(keepRef)} 收攏保命！`,
              focusHex: keepRef || endangeredRed.hexes[0],
            });
            this.autoResolveTimeLapse(endangeredRed, "紅軍甩脫情報收攏", keepRef);
            this.handoverInitiative("紅軍甩脫情報端點完畢");
            return true;
          },
        });
      }

      // Option 10: Collapse onto goal hex (RV / ferry / 1206 / breakout) when already touching it as a long trail
      for (const r of redTFs) {
        const gHex = pickRedGoalFor(r);
        if (!this.isStation(r) && gHex && r.hexes.includes(gHex)) {
          const needsStation =
            st.markers.rv.has(gHex) ||
            (r.hasBaggage && gHex === "1206") ||
            Object.values(FERRIES).some((f) => f.breakout && f.pair.includes(gHex) && !st.markers.boats.has(f.key));
          if (needsStation || (breakouts.includes(gHex) && (r.hexes.length > 6 || r.intelHexes.length > 0))) {
            pool.push({
              score: 18.5,
              run: () => {
                this.setStepCommentary({
                  side: "red",
                  category: "休整收攏",
                  actionChoice: `［${docLbl}］令已抵目標 ${hexLabel(gHex)} 的【${r.name}】執行【2. 休整收攏】，收縮舊尾對準目標！`,
                  actionPurpose: needsStation
                    ? `扎西整編、啟動會合點與渡口奪船皆須以收束點圓柱執行，先收短後方木條精準落腳！`
                    : `戰略突圍要求木條 ≤ 6 根且無情報，收短舊尾後下次即可直接突圍！`,
                  focusHex: gHex,
                });
                this.autoResolveTimeLapse(r, "紅軍抵目標收攏", gHex);
                this.handoverInitiative("紅軍收束準備關鍵任務");
                return true;
              },
            });
            break;
          }
        }
      }

      // Option 11: Flexible Multi-Column / Multi-Axis Plotting (Primary Push + Directive Target + Flanking Feint!)
      if (keeps < 3) {
        const movers = [...redTFs]
          .filter((r) => this.getStickCount(r) <= 11)
          .sort((a, b) => (b.isHQ ? 1 : 0) + (a.hexes.length - b.hexes.length));
        let addedPlots = 0;
        for (const mover of movers) {
          if (addedPlots >= 3) break;
          const goals = pickRedGoalsFor(mover);
          let gHex = null;
          if (addedPlots === 1 && rDir && rDir.hexId && !mover.hexes.includes(rDir.hexId)) {
            gHex = rDir.hexId;
          } else if (addedPlots === 2 && goals.length > 1 && !mover.hexes.includes(goals[1])) {
            gHex = goals[1];
          } else {
            gHex = goals.find((g) => !mover.hexes.includes(g));
          }
          if (!gHex) continue;
          const m = mover;
          const gh = gHex;
          const isDirPush = Boolean(rDir && rDir.hexId === gh);
          pool.push({
            score: 15.8 + (isDirPush ? 2.4 : 0) - addedPlots * 0.5 + (m.isHQ ? 1.2 : 0) + (doc === "maneuver" ? 1.5 : 0),
            run: () => {
              if (this.aiPlotTrajectoryToward(m, gh, true, Math.min(7, 15 - this.getStickCount(m)))) {
                this.setStepCommentary({
                  side: "red",
                  category: "行軍佈勢",
                  actionChoice: `［${docLbl}］令【${m.name}】繞避敵方情報點，朝${isDirPush ? "本局奇襲目標 " : ""}${hexLabel(gh)} 免花移動力鋪設木條（目前 ${
                    m.hexes.length
                  }/15 根、保權）。`,
                  actionPurpose: `活用長軌跡掩護我軍真實落點並展開多路穿插牽制，穩步貼近戰略目標！`,
                  focusHex: m.hexes[m.hexes.length - 1] || gh,
                });
                st.aiConsecutiveKeeps = keeps + 1;
                return true;
              }
              return false;
            },
          });
          addedPlots++;
        }
      }

      // Execute chosen dynamic action from the pool (higher opening temperature so Turn 1-3 never feel fixed!)
      if (pool.length > 0) {
        const picked = this.pickWeightedAction(pool, st.handoverCount < 2 ? 3.8 : 2.9);
        if (picked && picked.run() !== false) return;
        for (const alt of pool) {
          if (alt !== picked && alt.run() !== false) return;
        }
      }

      // Fallback: Zhou Enlai All-Pass or Longest Pass
      const longReds = redTFs.filter((r) => !this.isStation(r) && r.hexes.length >= 8);
      if (longReds.length >= 3 && this.canUseSkill("red", "周恩來")) {
        st.leaderUses["周恩來"]--;
        const allTrajs = redTFs.filter((r) => !this.isStation(r));
        this.setStepCommentary({
          side: "red",
          category: "將領特技",
          actionChoice: `［${docLbl}］發動總部特技【周恩來・全軍收攏】，同步收縮全場 ${allTrajs.length} 支紅軍長軌並移交主動權！`,
          actionPurpose: `一次甩脫多路後方舊尾、將紅軍整體重心推進至戰略目標！`,
          focusHex: allTrajs[0] ? pickRedGoalFor(allTrajs[0]) : null,
        });
        for (const rt of allTrajs) {
          this.autoResolveTimeLapse(rt, "周恩來全軍收攏", pickRedGoalFor(rt));
        }
        this.handoverInitiative("紅軍全軍收攏完畢");
        return;
      }
      const longestR = [...redTFs].filter((r) => !this.isStation(r)).sort((a, b) => b.hexes.length - a.hexes.length)[0];
      const goalR = longestR ? pickRedGoalFor(longestR) : null;
      this.aiPassLongestTrajectory(
        redTFs,
        goalR,
        "紅軍電腦休整收攏",
        longestR && goalR
          ? `［${docLbl}］收攏最長的【${longestR.name}】軌跡並保留靠近目標 ${hexLabel(goalR)} 的前端，把紅軍重心穩步前移！`
          : null
      );
    }

    aiDeploySmartScout(aiSide, oppTFs) {
      const st = this.state;
      const legal = this.getLegalScoutDeployHexes(aiSide);
      if (legal.length === 0) return false;
      const myScouts = this.getScoutSet(aiSide);
      const cap = this.getScoutCap(aiSide);
      let relocateFrom = null;
      if (myScouts.size >= cap) {
        relocateFrom = [...myScouts].sort((a, b) => {
          const da = Math.min(...oppTFs.map((p) => hexGridDistance(a, p.hexes[0])));
          const db = Math.min(...oppTFs.map((p) => hexGridDistance(b, p.hexes[0])));
          return db - da;
        })[0];
      }
      const sideZh = aiSide === "red" ? "紅軍" : "國軍";
      const hitCand = legal.find((x) => x.enemyUnspotted) || legal.find((x) => x.hasEnemyTraj);
      if (hitCand) {
        this.setStepCommentary({
          side: aiSide,
          category: "派出偵察兵",
          actionChoice: `${sideZh}將【偵察兵】派入 ${hexLabel(hitCand.hexId)}${relocateFrom ? `（自 ${hexLabel(relocateFrom)} 移防）` : ""}，當場偵破敵軍木條軌跡！`,
          actionPurpose: `敵軍長軌正穿過距我軍 ≤ 2 格的 ${hexLabel(hitCand.hexId)} 且尚未掛情報，直接塞入偵察兵可立刻貼上「情報」標記並提供同格作戰 ＋1 嚮導加成！`,
          focusHex: hitCand.hexId,
        });
        const res = this.actionDeployScout(hitCand.hexId, relocateFrom);
        return Boolean(res && res.ok);
      }
      if (myScouts.size >= cap) return false;
      const scored = [...legal].sort((a, b) => {
        const ha = HEXES[a.hexId];
        const hb = HEXES[b.hexId];
        const da = Math.min(...oppTFs.map((p) => Math.min(...p.hexes.map((ph) => hexGridDistance(a.hexId, ph)))));
        const db = Math.min(...oppTFs.map((p) => Math.min(...p.hexes.map((ph) => hexGridDistance(b.hexId, ph)))));
        const bonusA = (ha.pass ? -1.2 : 0) + (Object.values(FERRIES).some((f) => f.pair.includes(a.hexId)) ? -1.0 : 0) + (ha.name ? -0.4 : 0);
        const bonusB = (hb.pass ? -1.2 : 0) + (Object.values(FERRIES).some((f) => f.pair.includes(b.hexId)) ? -1.0 : 0) + (hb.name ? -0.4 : 0);
        return da + bonusA - (db + bonusB);
      });
      if (scored.length > 0) {
        const wasFree = !st.freeScoutKeepUsed;
        const pickH = scored[0].hexId;
        this.setStepCommentary({
          side: aiSide,
          category: "派出偵察兵",
          actionChoice: `${sideZh}前出【偵察兵】至交通要道 ${hexLabel(pickH)} 潛伏佈哨${wasFree ? "（本波首派保留主動權）" : ""}。`,
          actionPurpose: `提前在敵軍必經之關隘／渡口／城鎮佈設眼線，只要敵軍鋪軌經過即自動掛上「情報」標記，能有效壓縮對手的機動暗度！`,
          focusHex: pickH,
        });
        const res = this.actionDeployScout(pickH, null);
        if (res && res.ok && wasFree && !st.pendingInitiative) {
          st.aiConsecutiveKeeps = (st.aiConsecutiveKeeps || 0) + 1;
        }
        return Boolean(res && res.ok);
      }
      return false;
    }

    aiExecuteEngageOrMarch(pair, aiTFs = [], plTFs = []) {
      if (!pair) {
        this.aiPassLongestTrajectory(aiTFs, null, "無可鎖定目標");
        return;
      }
      const { a, p, ph } = pair;
      const intelPlayerTF = !this.isStation(p) && p.intelHexes.length > 0 ? p : plTFs.find((t) => !this.isStation(t) && t.intelHexes.length > 0);
      if (intelPlayerTF) {
        this.actionSignals(intelPlayerTF.id, intelPlayerTF.intelHexes[intelPlayerTF.intelHexes.length - 1]);
        return;
      }

      let sharedHex = a.hexes.find((h) => p.hexes.includes(h));
      if (!sharedHex) {
        const room = 15 - this.getStickCount(a);
        if (room > 0) {
          this.aiPlotTrajectoryToward(a, ph, false, Math.min(room, 14));
          sharedHex = a.hexes.find((h) => p.hexes.includes(h));
        }
      }

      if (sharedHex) {
        if (this.isStation(p) && p.hexes[0] === sharedHex) {
          this.actionEngage(a.id, p.id, sharedHex);
          return;
        }
        if (!this.isStation(p)) {
          this.actionSweep(a.id, p.id, sharedHex);
          return;
        }
      }

      // Could not reach within 15 sticks -> execute Pass to shrink trajectory closer to ph!
      if (!this.isStation(a)) {
        this.autoResolveTimeLapse(a, "電腦遠程逼近收攏", ph);
      }
      this.handoverInitiative("電腦收攏軌跡逼近");
    }

    // -----------------------------------------------------------------
    // POLITICAL RULES, END TRIGGERS & LIVE VP DEBRIEFING
    // -----------------------------------------------------------------
    checkGuiyangKunmingPoliticalRules() {
      const st = this.state;
      if (st.scenarioNum === 6) {
        const redAdjGuiyang = st.tfs.some(
          (t) => !t.eliminated && !t.completed && t.side === "red" && t.hexes.some((h) => HEXES["1610"].nb.includes(h))
        );
        const kmtStationGuiyang = st.tfs.some((t) => !t.eliminated && t.side === "kmt" && this.isStation(t) && t.hexes[0] === "1610");
        if (redAdjGuiyang && !kmtStationGuiyang) {
          st.vpAdjust += 2;
          st.stats.panicTriggers++;
          this.log("委員長驚魂", "red", `<b>【貴陽行營驚魂】</b>紅軍逼近貴陽鄰格而城內無國軍收束點駐防！紅方淨分 <b>+2 分</b>！`);
        }
      } else if (st.scenarioNum === 11) {
        const redNearKunming = st.tfs.some(
          (t) => !t.eliminated && !t.completed && t.side === "red" && t.hexes.some((h) => bfsDistance(h, "0515").dist <= 2)
        );
        const yunnanStationKunming = st.tfs.some(
          (t) => !t.eliminated && t.side === "kmt" && t.stick === "white" && this.isStation(t) && t.hexes[0] === "0515"
        );
        if (redNearKunming && !yunnanStationKunming) {
          st.vpAdjust += 3;
          st.stats.panicTriggers++;
          const mArr = [...st.markers.militia];
          if (mArr.length > 0) st.markers.militia.delete(mArr[mArr.length - 1]);
          this.log("龍雲驚慌抗命", "red", `<b>【龍雲保省城鐵律】</b>紅軍踏入昆明 2 格內而城內無滇軍收束點！紅方淨分 <b>+3 分</b> 並抽走 1 處江防民團！`);
        }
      }
    }

    checkScenarioTriggers() {
      const st = this.state;
      if (!st || st.ended) return;
      const n = st.scenarioNum;
      const redAlive = st.tfs.filter((t) => !t.offmap && !t.eliminated && t.side === "red");
      const kmtAlive = st.tfs.filter((t) => !t.offmap && !t.eliminated && t.side === "kmt");

      if (n === 10 && !st.stats.helongJoined && redAlive.some((t) => t.hexes.includes("2407") || t.hexes.includes("2305"))) {
        st.stats.helongJoined = true;
        st.tfs.push({
          id: "TF-R5",
          name: "賀龍紅二六軍團接應旅",
          side: "red",
          stick: "red",
          hexes: ["2406"],
          isStation: true,
          offmap: false,
          unidentified: false,
          leaders: ["董振堂"],
          cubes: 5,
          tacOverride: 2,
          evasive: 0,
          contactHex: null,
          intelHexes: [],
        });
        this.log("湘西會師接應", "red", `<b>★ 賀龍、任弼時紅二、六軍團先遣旅</b>（5 顆紅木塊）於 2406 松桃進場接應（+3 分）！`);
      }

      const hqDead = st.tfs.some((t) => t.isHQ && t.eliminated);
      if (hqDead) {
        this.endGame("紅軍中革軍委中樞縱隊兵力歸 0 潰散，國軍追剿大獲全勝！");
        return;
      }

      if (n === 0) {
        const w3 = this.getTF("TF-W3");
        const fought1707 = st.stats.kmtCubesLost > 0 || (w3 && (w3.eliminated || w3.contactHex === "1707"));
        if (fought1707 && !st.marchDraft && redAlive.some((t) => t.hexes.includes("1708"))) {
          this.endGame("恭喜完成《赤水初啼》第四版 十步實戰教學！紅軍二渡赤水、以梯隊野戰攻克婁山關並將紅旗插上遵義城頭！");
        }
      } else if (n === 1) {
        const r4 = this.getTF("TF-R4");
        if (r4 && r4.completed) this.endGame("紅九軍團圓滿完成北岸疑兵任務並成功突圍會合！");
        else if (r4 && r4.eliminated) this.endGame("紅九軍團於烏江北岸孤軍覆沒！");
      } else if (n === 2) {
        const allNorth =
          redAlive.length > 0 && redAlive.every((t) => t.hexes.every((h) => ["0410", "0411", "0312", "0511", "0406", "0510"].includes(h)));
        const huiliStation = redAlive.some((t) => this.isStation(t) && t.hexes[0] === "0410");
        if (allNorth && huiliStation) this.endGame("先遣雙縱隊全數渡過金沙江並以收束點穩固控制會理（0410）橋頭堡！");
        else if (st.stats.boatsBurnedCount >= 3 && st.markers.boats.size === 0) this.endGame("金沙江三大渡口木船全遭江防軍焚毀！");
      } else if (n === 3) {
        if (st.stats.sichuanMovedEast >= 2) this.endGame("已有 2 支川軍縱隊突破牽制完成東調古藺！");
        else if (st.markers.rv.size === 0 && redAlive.some((t) => this.isStation(t) && ["1006", "1206", "1204"].includes(t.hexes[0]))) {
          this.endGame("川南三處籌糧聯絡點全數啟動並成功建立游擊根據地！");
        }
      } else if (n === 4) {
        const wu = this.getTF("TF-B2");
        if (wu && wu.eliminated) this.endGame("中央軍吳奇偉縱隊於遵義老鴉山被全殲！");
        else if (wu && wu.cubes <= 4 && this.isStation(wu) && ["1709", "1610"].includes(wu.hexes[0]) && redAlive.some((r) => r.hexes.includes("1708"))) {
          this.endGame("紅軍奪克婁山關與遵義，吳奇偉縱隊受創敗退烏江南岸！");
        }
      } else if (n === 5) {
        if (st.stats.redCubesLost + st.stats.kmtCubesLost >= 14) {
          this.endGame("雙方於黔西激戰傷亡慘重，戰役進入收束結算！");
        } else if (!st.markers.rv.has("1508") && redAlive.length > 0 && redAlive.every((t) => this.isStation(t) && ["1308", "1406"].includes(t.hexes[0]))) {
          this.endGame("紅軍席捲打鼓新場物資後成功轉移立穩腳跟！");
        }
      } else if (n === 6 || n === 11) {
        const mao = st.tfs.find((t) => t.isHQ);
        if (mao && mao.completed) this.endGame("紅軍毛澤東軍委中樞已成功跳出包圍圈完成戰略突圍！");
        else if (st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red").length === 0) {
          this.endGame("場上紅軍縱隊已全數結算完畢！");
        }
      } else if (n === 7) {
        const mao = this.getTF("TF-R3");
        const allWest = redAlive.every((t) => t.hexes.every((h) => HEXES[h].col <= 14));
        if (st.zhaxiDone && mao && !mao.eliminated && allWest) {
          this.endGame("全軍順利一渡赤水，並於扎西（1206）完成歷史性整編！");
        }
      } else if (n === 8) {
        const mao = this.getTF("TF-R3");
        if (mao && !mao.eliminated && this.isStation(mao) && ["0406", "0410"].includes(mao.hexes[0])) {
          this.endGame(`軍委縱隊穿過烏蒙雲海渡過金沙江，成功進駐 ${hexLabel(mao.hexes[0])}！`);
        }
      } else if (n === 9 || n === 10 || n === 12) {
        const mao = this.getTF("TF-R3");
        const othersCompleted = st.tfs.filter((t) => t.side === "red" && t.id !== "TF-R3" && t.completed).length;
        if (mao && mao.completed && othersCompleted >= 1) {
          this.endGame("中革軍委與主力縱隊成功突破天險完成戰略大會師！");
        }
        if (n === 12 && st.handoverCount >= 8) {
          const baseCities = ["1708", "1308", "1206", "1508"].filter(
            (cid) => redAlive.some((r) => this.isStation(r) && r.hexes[0] === cid) && !kmtAlive.some((k) => k.hexes.includes(cid))
          );
          if (baseCities.length >= 3) {
            this.endGame(`達成【出口丁：川滇黔邊根據地】！紅軍穩固控制 ${baseCities.map(hexLabel).join("、")}！`);
          }
        }
      }

      // General elimination / completion safeguard across all 12 scenarios
      if (!st.ended && n >= 1) {
        const redActive = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red");
        const kmtActive = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "kmt");
        if (redActive.length === 0) {
          this.endGame("場上紅軍縱隊已全數完成突圍或潰散結算，戰役終局！");
        } else if (kmtActive.length === 0) {
          this.endGame("場上國軍追剿縱隊已全數潰散瓦解，紅軍大獲全勝！");
        }
      }

      // v4.0 Symmetrical Handover-Cycle Limit (10 for #01-#05, 12 for #06-#11, 16 for #12)
      if (!st.ended && n >= 1) {
        const cap = n <= 5 ? 10 : n <= 11 ? 12 : 16;
        if (st.handoverCount >= cap) {
          this.endGame(`雙方主動權易手累計已達上限（${cap} 次），本戰役進入統一《紅方淨分》終局結算！`);
        }
      }
    }

    endGame(reason) {
      this.state.ended = true;
      this.state.endReason = reason;
      this.state.pendingInitiative = null;
      this.state.activeTimeLapse = null;
      this.state.timeLapseQueue = [];
      this.state.battle = null;
      this.log("劇本結束", this.state.playerSide, `<b>🏁 劇本結束：${reason}</b> 請查閱《戰後簡報表》！`);
    }

    computeScenarioScore() {
      const st = this.state;
      if (!st) return { total: 0, items: [], tier: null };
      const n = st.scenarioNum;
      const items = [];
      const add = (label, pts) => {
        if (pts !== 0) items.push({ label, pts });
      };

      const redOnMap = st.tfs.filter((t) => !t.offmap && !t.eliminated && t.side === "red");
      const kmtOnMap = st.tfs.filter((t) => !t.offmap && !t.eliminated && t.side === "kmt");
      const controlsStation = (side, hid) =>
        st.tfs.some((t) => !t.offmap && !t.eliminated && t.side === side && this.isStation(t) && t.hexes[0] === hid) &&
        !st.tfs.some((t) => !t.offmap && !t.eliminated && t.side !== side && t.hexes.includes(hid));

      if (st.vpAdjust !== 0) add("劇本事件／會合點／增援與政治獎懲累計", st.vpAdjust);

      if (n === 0) {
        if (redOnMap.some((t) => t.hexes.includes("1707"))) add("進軍／攻克雄關婁山關 (1707)", 2);
        if (redOnMap.some((t) => t.hexes.includes("1708")) || st.tfs.some((t) => t.side === "red" && t.completed)) {
          add("紅旗插上黔北首府遵義 (1708)", 4);
        }
        add(`打掉敵軍兵力木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
        add(`擊潰敵軍縱隊 (${st.stats.kmtEliminated} 隊 ×3)`, st.stats.kmtEliminated * 3);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      } else if (n === 1) {
        const r4 = this.getTF("TF-R4");
        if (r4 && r4.completed) add("紅九軍團成功完成戰略突圍", 4);
        else if (r4 && !r4.eliminated && st.ended) add("紅九軍團存活至北岸追兵南調", 2);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
        add(`擊潰國軍縱隊 (${st.stats.kmtEliminated} 隊)`, st.stats.kmtEliminated * 2);
        if (r4 && r4.eliminated) add("紅九軍團全滅潰散", -8);
        else add(`紅九軍團戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2);
      } else if (n === 2) {
        for (const ek of st.markers.boats) {
          add(`奪取 ★${FERRIES[ek].name} 渡船`, ek === edgeKey("0411", "0512") ? 4 : 3);
        }
        const crossed = redOnMap.filter((t) => t.hexes.every((h) => ["0410", "0411", "0312", "0511", "0406"].includes(h))).length;
        add(`完全渡過金沙江之紅軍縱隊 (${crossed} 支)`, crossed * 3);
        if (controlsStation("red", "0410")) add("以收束點控制會理 (0410)", 4);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      } else if (n === 3) {
        if (controlsStation("red", "1204")) add("建立南溪 (1204) 游擊根據地", 3);
        if (controlsStation("red", "1006")) add("建立筠連 (1006) 竹海根據地", 3);
        add(`打掉川軍白木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
        add(`川軍成功東調古藺 (${st.stats.sichuanMovedEast} 支)`, -st.stats.sichuanMovedEast * 3);
        add(`紅／黑方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      } else if (n === 4) {
        if (controlsStation("red", "1707") || redOnMap.some((t) => t.hexes.includes("1708"))) add("攻克婁山關 (1707)", 2);
        if (redOnMap.some((t) => t.hexes.includes("1708")) && !kmtOnMap.some((k) => k.hexes.includes("1708"))) add("控制遵義名城 (1708)", 4);
        add(`打掉黔軍白木塊 (${st.stats.kmtWhiteLost} 顆)`, st.stats.kmtWhiteLost);
        add(`打掉中央軍藍木塊 (${st.stats.kmtBlueLost} 顆)`, st.stats.kmtBlueLost);
        if (st.stats.wujiangBridgeCut) add("逼使吳奇偉砍斷烏江浮橋", 3);
        add(`擊潰敵軍縱隊 (${st.stats.kmtEliminated} 隊)`, st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      } else if (n === 5) {
        if (redOnMap.length > 0 && redOnMap.every((t) => this.isStation(t) && ["1308", "1406"].includes(t.hexes[0]))) {
          add("全軍安全控制畢節或退抵古藺", 3);
        }
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost - st.stats.redEliminated * 5);
      } else if (n === 6) {
        // Unified Red Net VP (+ favors Red, - favors KMT)
        const redTookGuiyang = redOnMap.some((r) => r.hexes.includes("1610")) && !kmtOnMap.some((k) => k.hexes.includes("1610"));
        if (redTookGuiyang) add("紅軍奇襲攻破貴陽行營 (1610)", 10);
        else add("國軍守住貴陽行營 (1610) 未失守", -(4 + (st.stats.panicTriggers === 0 ? 2 : 0)));
        const nonHqHits = st.stats.redCubesLost - st.stats.redHQLost;
        add(`紅軍主力木塊損失 (${nonHqHits} 顆)`, -nonHqHits);
        add(`毛澤東軍委中樞受創 (${st.stats.redHQLost} 顆 ×2)`, -st.stats.redHQLost * 2);
        const mao = st.tfs.find((t) => t.isHQ);
        if (mao && mao.eliminated) add("國軍全殲毛澤東軍委中樞！", -12);
        for (const e of st.tfs.filter((t) => t.side === "red" && t.completed)) add(`${e.name} 成功突圍離場`, e.isHQ ? 6 : 3);
        add(`國軍兵力木塊損失 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
      } else if (n === 7) {
        if (st.zhaxiDone) add("完成扎西整編 (1206)", 6);
        const westCnt = redOnMap.filter((t) => t.hexes.every((h) => HEXES[h].col <= 14)).length;
        add(`完全西渡赤水河之縱隊 (${westCnt} 支)`, westCnt * 2);
        add(`打掉川黔軍白木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 3);
        add(`軍委與主力木塊戰損`, -(st.stats.redHQLost + st.stats.redCubesLost));
      } else if (n === 8) {
        if (controlsStation("red", "0406")) add("攻占西康省城西昌 (0406)", 7);
        else if (controlsStation("red", "0410")) add("控制會理 (0410)", 4);
        const across = redOnMap.filter(
          (t) => t.stick === "red" && t.hexes.every((h) => HEXES[h].prov === "西康" || ["0411", "0312", "0511", "0608"].includes(h))
        ).length;
        add(`渡過金沙江之正規縱隊 (${across} 支)`, Math.min(6, across * 2));
        if (st.stats.airStrikesTaken === 0) add("活用烏蒙永久山霧全程零受空襲", 2);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      } else if (n === 9) {
        if (st.markers.boats.size > 0) add("成功於長江渡口奪取渡船", 3);
        const mao = this.getTF("TF-R3");
        if (mao && mao.completed) add("毛澤東軍委於內江／合川完成北上會師", 6);
        const others = st.tfs.filter((t) => t.side === "red" && t.id !== "TF-R3" && t.completed).length;
        add(`其他主力完成江北會師 (${others} 支)`, others * 3);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      } else if (n === 10) {
        const mao = this.getTF("TF-R3");
        if (mao && (mao.completed || ["2407", "2305", "2508"].some((c) => controlsStation("red", c)))) add("毛澤東軍委進抵湘西完成會師", 6);
        const others = st.tfs.filter((t) => t.side === "red" && t.id !== "TF-R3" && t.completed).length;
        add(`其他正規縱隊完成湘西會師 (${others} 支)`, Math.min(9, others * 3));
        if (st.stats.helongJoined) add("觸發賀龍紅二、六軍團接應進場", 3);
        if (controlsStation("red", "2508")) add("攻克並摧毀芷江空軍基地 (2508)", 4);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      } else if (n === 11) {
        // Unified Red Net VP (+ favors Red, - favors KMT)
        const redTookKM = redOnMap.some((r) => r.hexes.includes("0515")) && !kmtOnMap.some((k) => k.hexes.includes("0515"));
        if (redTookKM) add("紅軍攻陷昆明省城 (0515)", 6);
        else add("國軍保住昆明省城 (0515) 未失守", -3);
        if (!redOnMap.some((r) => r.hexes.includes("0410") || r.hexes.includes("0406"))) add("國軍守住會理與西昌未失", -4);
        add(`國軍金沙江毀船封渡 (${st.stats.kmtFortBoatsCount} 處)`, -Math.min(4, st.stats.kmtFortBoatsCount));
        const nonHq = st.stats.redCubesLost - st.stats.redHQLost;
        add(`紅軍一般縱隊損失 (${nonHq} 顆)`, -nonHq);
        add(`毛澤東中樞受創 (${st.stats.redHQLost} 顆 ×2)`, -st.stats.redHQLost * 2);
        const mao = st.tfs.find((t) => t.isHQ);
        if (mao && mao.eliminated) add("國軍全殲毛澤東中樞兵團！", -15);
        for (const e of st.tfs.filter((t) => t.side === "red" && t.completed)) add(`${e.name} 渡過金沙江突圍`, e.isHQ ? 8 : 3);
        add(`國軍兵力木塊損失 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
      } else if (n === 12) {
        const mao = this.getTF("TF-R3");
        if (mao && mao.completed) add("軍委縱隊達成開放戰略出口突圍會師", 8);
        const others = st.tfs.filter((t) => t.side === "red" && t.id !== "TF-R3" && t.completed).length;
        add(`隨同完成突圍之正規縱隊 (${others} 支)`, Math.min(12, others * 3));
        const baseCnt = ["1708", "1308", "1206", "1508"].filter((c) => controlsStation("red", c)).length;
        if (baseCnt >= 3) add(`達成【出口丁】控制川滇黔邊 ${baseCnt} 大重鎮`, baseCnt === 4 ? 16 : 12);
        for (const maj of ["1610", "1602", "0515", "1304", "2407"]) {
          if (controlsStation("red", maj)) add(`攻克國軍重鎮 ${hexLabel(maj)}`, 4);
        }
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆) 與滅隊`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      }

      // v5.2 Multi-Path Open-Map Strategic Scoring & Dynamic Operational Directives (Scenarios #01..#12!)
      if (n >= 1) {
        const dirEval = this.evaluateDirectives();
        if (st.directives) {
          if (dirEval.redDone) add(`★ 達成紅方本局戰區任務【${st.directives.red.title}】`, 3);
          if (dirEval.kmtDone) add(`★ 達成國方本局戰區任務【${st.directives.kmt.title}】`, -3);
        }
        // Universal open-map airbase raid bonus (excluding already-scored city in Sc#06, #11, #12)
        const airbases = ["1602", "1610", "0515", "1304", "1104"];
        const excludedAir = n === 6 ? ["1610"] : n === 11 ? ["0515"] : n === 12 ? ["1602", "1610", "0515", "1304"] : [];
        for (const ab of airbases) {
          if (!excludedAir.includes(ab) && controlsStation("red", ab)) {
            add(`奇襲攻佔國軍常設機場重鎮 ${hexLabel(ab)}`, 3);
          }
        }
        // Universal strategic infrastructure balance: KMT intact Pillbox network vs Red expansion (Pontoons + Recruits)
        const intactPillboxes = st.markers.pillboxes ? st.markers.pillboxes.size : 0;
        if (intactPillboxes >= 2) {
          add(`國軍完好碉堡封鎖網 (${intactPillboxes} 座)`, -Math.min(3, Math.floor(intactPillboxes / 2)));
        }
        const redInfra = (st.stats.townRecruitsRed || 0) + (st.markers.pontoonBridges ? st.markers.pontoonBridges.size : 0);
        if (redInfra >= 2) {
          add(`紅軍擴紅籌糧與工兵浮橋戰果 (${redInfra} 項)`, Math.min(2, Math.floor(redInfra / 2)));
        }
      }

      const total = items.reduce((s, x) => s + x.pts, 0);
      const tier = this.matchDebriefingTier(st.scenario.debriefing, total);
      return { total, items, tier };
    }

    matchDebriefingTier(debriefingRows, vp) {
      for (let i = 0; i < debriefingRows.length; i++) {
        const [band, text] = debriefingRows[i];
        const mUp = band.match(/(-?\d+)\s*(?:VP|分)\s*以上/);
        if (mUp && vp >= Number(mUp[1])) return { idx: i, band, text };
        const mDown = band.match(/(-?\d+)\s*(?:VP|分)\s*以下/);
        if (mDown && vp <= Number(mDown[1])) return { idx: i, band, text };
        const mRng = band.match(/(-?\d+)\s*至\s*(-?\d+)/);
        if (mRng && vp >= Number(mRng[1]) && vp <= Number(mRng[2])) return { idx: i, band, text };
      }
      const last = debriefingRows[debriefingRows.length - 1];
      return { idx: debriefingRows.length - 1, band: last[0], text: last[1] };
    }
  }

  window.ChishuiEngine = new Engine();
})();
