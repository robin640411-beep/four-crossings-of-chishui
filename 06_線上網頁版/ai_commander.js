// -*- coding: utf-8 -*-
/**
 * 《赤水追擊戰》雙核智慧指揮引擎 (ChishuiCommander v5.3)
 * 結合兩大高階人工智慧路線：
 *  1. 樹搜索推演核心（資訊集蒙地卡羅前瞻搜索，純本地免金鑰）：
 *     - 針對當前局面枚舉多樣化合法戰術候選（突圍、整編、圍殲、情報鎖定、空偵空襲、偵察兵、多路鋪軌與佯攻、主樞脫險、主動收攏）
 *     - 利用毫秒級引擎狀態深複製＋多步隨機推演模擬（Rollout）與上置信界（UCB）分配，為每個合法候選計算推演期望淨分與優勢勝率
 *  2. 大語言模型戰略總參謀（樹搜索副官 ＋ 語言模型高階兵法拍板）：
 *     - 將戰場結構化簡報與樹搜索篩選出的前五強合法候選（含各自推演評分）送交官方雙子星互動介面（v1/interactions）或本機相容端點
 *     - 由語言模型以戰史名將視角選出合法編號、產出跨步戰略構想與深度解說；引擎副官嚴格把關合法性並於無金鑰或逾時時無縫退回樹搜索冠軍
 */
(function () {
  "use strict";

  const STORAGE_KEY = "chishui_commander_cfg_v2";

  const STYLE_LABELS = {
    red: {
      random: "每局隨機抽派",
      maneuver: "穿插游擊派",
      aggressive: "銳進猛攻派",
      elusive: "幽靈迷霧派",
    },
    kmt: {
      random: "每局隨機抽派",
      fortress: "碉堡圍剿派",
      blitz: "中央急進派",
      cautious: "穩守保境派",
    },
  };

  const DEFAULT_CFG = {
    tier: "asymmetric", // "heuristic" | "mcts" | "hybrid" | "asymmetric"
    redTier: "mcts", // Default asymmetric clash: Red Tree Search vs KMT Heuristic!
    kmtTier: "heuristic",
    redStyle: "random", // "random" | "maneuver" | "aggressive" | "elusive"
    kmtStyle: "random", // "random" | "fortress" | "blitz" | "cautious"
    redProvider: "gemini",
    kmtProvider: "gemini",
    redModel: "gemini-4-hydrogen",
    kmtModel: "gemini-3.8-flash",
    mctsRollouts: 24, // Rollouts per strategic decision in MCTS / Hybrid mode
    mctsDepth: 6, // Forward simulation beats per rollout
    provider: "gemini", // Shared / fallback provider: "gemini" | "custom"
    geminiModel: "gemini-4-hydrogen",
    apiKey: "",
    customEndpoint: "http://localhost:11434/v1/chat/completions",
    customModel: "gemma-4-26b-a4b-it",
    customKey: "",
  };

  function normalizeConfig(raw) {
    const merged = { ...DEFAULT_CFG, ...(raw || {}) };
    if (merged.geminiModel === "gemini-helium") merged.geminiModel = "gemini-4-hydrogen";
    if (merged.redModel === "gemini-helium") merged.redModel = "gemini-4-hydrogen";
    if (merged.kmtModel === "gemini-helium") merged.kmtModel = "gemini-3.8-flash";
    if (!["heuristic", "mcts", "hybrid"].includes(merged.redTier)) merged.redTier = "mcts";
    if (!["heuristic", "mcts", "hybrid"].includes(merged.kmtTier)) merged.kmtTier = "heuristic";
    if (!STYLE_LABELS.red[merged.redStyle]) merged.redStyle = "random";
    if (!STYLE_LABELS.kmt[merged.kmtStyle]) merged.kmtStyle = "random";
    merged.tier = merged.redTier === merged.kmtTier ? merged.redTier : "asymmetric";
    return merged;
  }

  function loadConfig() {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("chishui_commander_cfg_v1");
        if (raw) {
          const parsed = JSON.parse(raw);
          // Migrate legacy v1 apiKey cleanly while activating v2 asymmetric defaults if redTier absent
          if (!parsed.redTier && parsed.tier && ["heuristic", "mcts", "hybrid"].includes(parsed.tier)) {
            parsed.redTier = parsed.tier;
            parsed.kmtTier = parsed.tier;
          }
          return normalizeConfig(parsed);
        }
      }
    } catch (_e) {
      // ignore storage errors
    }
    return normalizeConfig(DEFAULT_CFG);
  }

  function saveConfig(cfg) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
      }
    } catch (_e) {
      // ignore storage errors
    }
  }

  function getHexData() {
    return (window.GAME_DATA && window.GAME_DATA.hexes) || {};
  }

  function getFerryData() {
    return (window.GAME_DATA && window.GAME_DATA.ferries) || {};
  }

  function hexLabel(hid) {
    const h = getHexData()[hid];
    if (!h) return hid;
    return h.name ? `${hid} ${h.name}` : `${hid}（${h.lv}級）`;
  }

  function gridDist(a, b) {
    const HEXES = getHexData();
    if (!a || !b || a === b) return 0;
    const ha = HEXES[a];
    const hb = HEXES[b];
    if (!ha || !hb) return 9;
    return Math.max(1, Math.round(Math.hypot(ha.x - hb.x, ha.y - hb.y) / 260));
  }

  // =========================================================================
  // 1. FAST ENGINE STATE SNAPSHOT & RESTORE (< 0.15ms per clone!)
  // =========================================================================
  function cloneEngineState(st) {
    if (!st) return null;
    const m = st.markers;
    return {
      scenarioNum: st.scenarioNum,
      scenario: st.scenario, // immutable reference
      mode: "fast",
      playerSide: st.playerSide,
      enemySide: st.enemySide,
      initiative: st.initiative,
      tally: st.tally,
      zhaxiDone: st.zhaxiDone,
      chuanCipherBroken: st.chuanCipherBroken,
      handoverCount: st.handoverCount,
      actionCount: st.actionCount,
      aiConsecutiveKeeps: st.aiConsecutiveKeeps,
      vpAdjust: st.vpAdjust,
      tfs: st.tfs.map((t) => ({
        ...t,
        hexes: t.hexes ? [...t.hexes] : [],
        leaders: t.leaders ? [...t.leaders] : [],
        intelHexes: t.intelHexes ? [...t.intelHexes] : [],
      })),
      hqLeaders: {
        red: [...(st.hqLeaders.red || [])],
        kmt: [...(st.hqLeaders.kmt || [])],
      },
      reinforcements: st.reinforcements.map((r) => ({
        ...r,
        leaders: r.leaders ? [...r.leaders] : [],
      })),
      leaderUses: { ...st.leaderUses },
      revealedUniqueKeys: [...(st.revealedUniqueKeys || [])],
      activeBuffs: { ...st.activeBuffs },
      markers: {
        rv: new Set(m.rv),
        rvInitialCount: m.rvInitialCount,
        rvRemovedCount: m.rvRemovedCount,
        militia: new Set(m.militia),
        scoutsRed: new Set(m.scoutsRed),
        scoutsKmt: new Set(m.scoutsKmt),
        boats: new Set(m.boats),
        burnedFerries: new Set(m.burnedFerries),
        kmtFortFerries: new Set(m.kmtFortFerries),
        tempAirbases: new Set(m.tempAirbases),
        pontoonBridges: new Set(m.pontoonBridges || []),
        pillboxes: new Set(m.pillboxes || []),
        recruitedTowns: new Set(m.recruitedTowns || []),
      },
      weather: st.weather ? { ...st.weather } : { airGrounded: false, riverFlood: false },
      lastErjuRefreshHandover: st.lastErjuRefreshHandover || 0,
      scoutCap: { ...st.scoutCap },
      freeScoutKeepUsed: st.freeScoutKeepUsed,
      stats: { ...st.stats },
      marchDraft: null,
      plottedOrder: [...(st.plottedOrder || [])],
      activeTimeLapse: null,
      timeLapseQueue: [],
      afterTimeLapse: null,
      pendingSignalsTimeLapse: null,
      pendingChoice: null,
      pendingActionAfterVforI: null,
      pendingInitiative: st.pendingInitiative ? { ...st.pendingInitiative } : null,
      battle: st.battle
        ? {
            ...st.battle,
            participatingTfIds: st.battle.participatingTfIds
              ? {
                  red: [...(st.battle.participatingTfIds.red || [])],
                  kmt: [...(st.battle.participatingTfIds.kmt || [])],
                }
              : { red: [st.battle.redId], kmt: [st.battle.kmtId] },
            pendingReinforcements: st.battle.pendingReinforcements
              ? {
                  red: [...(st.battle.pendingReinforcements.red || [])],
                  kmt: [...(st.battle.pendingReinforcements.kmt || [])],
                }
              : { red: [], kmt: [] },
            escapedCubesByTf: { ...(st.battle.escapedCubesByTf || {}) },
            criticalBreakPen: { ...(st.battle.criticalBreakPen || { red: 0, kmt: 0 }) },
            redEchelons: st.battle.redEchelons.map((e) => ({ ...e })),
            kmtEchelons: st.battle.kmtEchelons.map((e) => ({ ...e })),
            roundLog: [],
          }
        : null,
      ended: st.ended,
      endReason: st.endReason,
      logSeq: 0,
      logs: [],
      currentStepDice: [],
      totalDiceRolls: 0,
      battlesFought: st.battlesFought || 0,
      commentarySeq: 0,
      lastCommentary: null,
      commentaryHistory: [],
      _pendingCommentary: null,
      _silentBatch: true,
      directives: st.directives || null,
      matchDoctrines: st.matchDoctrines ? { ...st.matchDoctrines } : { red: "maneuver", kmt: "fortress" },
    };
  }

  // =========================================================================
  // 2. STRATEGIC BOARD EVALUATOR (Red-Perspective Continuous Evaluation)
  // =========================================================================
  function evaluateBoardForRed(eng) {
    const st = eng.state;
    const HEXES = getHexData();
    const FERRIES = getFerryData();
    const scoreObj = eng.computeScenarioScore();
    let val = scoreObj.total * 3.2;

    const redTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red");
    const kmtTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "kmt");

    // Terminal state bonus
    if (st.ended) {
      const hqDead = st.tfs.some((t) => t.isHQ && t.eliminated);
      if (hqDead) val -= 36;
      else if (scoreObj.total >= 6) val += 14;
      else if (scoreObj.total <= -6) val -= 14;
      return val;
    }

    // Material & HQ survival
    let redCubes = 0;
    let kmtCubes = 0;
    for (const r of redTFs) {
      redCubes += r.cubes;
      if (r.evasive > 0) val += 1.4;
      const isSt = eng.isStation(r);
      const len = eng.getStickCount(r);

      if (r.isHQ) {
        val += r.cubes * 2.4;
        if (isSt) {
          const hqHex = r.hexes[0];
          const airMod = eng.getAirSupportMod("kmt", hqHex);
          if (airMod >= 2 && !HEXES[hqHex].fog) val -= 13;
          else if (airMod === 1 && !HEXES[hqHex].fog) val -= 6;
          const minK = kmtTFs.length ? Math.min(...kmtTFs.map((k) => Math.min(...k.hexes.map((kh) => gridDist(hqHex, kh))))) : 9;
          if (minK <= 1) val -= 11;
          else if (minK <= 2) val -= 5;
        } else {
          if (len >= 5 && len <= 11) val += 2.2;
          if (r.intelHexes.length > 0) val -= 6.5 * r.intelHexes.length;
        }
      } else {
        if (isSt) {
          const rh = r.hexes[0];
          const kNear = kmtTFs.some((k) => k.hexes.includes(rh));
          if (kNear) val -= 4.5;
        } else if (r.intelHexes.length > 0) {
          val -= 3.2 * r.intelHexes.length;
        }
      }

      // Objective proximity for Red
      const goals = (st.scenario.structured.breakoutHexes || []).length
        ? st.scenario.structured.breakoutHexes
        : st.scenario.structured.goalCities || ["1708"];
      const bestDist = Math.min(...goals.map((g) => Math.min(...r.hexes.map((rh) => gridDist(rh, g)))));
      val -= bestDist * (r.isHQ ? 0.85 : 0.45);
    }

    for (const k of kmtTFs) {
      kmtCubes += k.cubes;
      if (k.evasive > 0) val -= 1.1;
      if (eng.isStation(k)) {
        const kh = k.hexes[0];
        const rNear = redTFs.some((r) => !r.isHQ && r.cubes >= k.cubes && r.hexes.includes(kh));
        if (rNear) val += 3.8;
      } else if (k.intelHexes.length > 0) {
        val += 2.4 * k.intelHexes.length;
      }
    }

    val += redCubes * 1.45 - kmtCubes * 1.1;

    // Boats, Zhaxi progress & v5.0 Strategic Assets (Pontoons, Pillboxes, Weather, Erju, Multi-column flexibility)
    if (st.zhaxiDone && st.scenarioNum === 7) val += 6;
    if (st.markers.boats.size > 0 && [2, 8, 9, 11, 12].includes(st.scenarioNum)) {
      val += st.markers.boats.size * 4.5;
    }
    if (st.markers.pontoonBridges && st.markers.pontoonBridges.size > 0) {
      val += st.markers.pontoonBridges.size * 2.2;
    }
    if (st.markers.pillboxes && st.markers.pillboxes.size > 0) {
      val -= st.markers.pillboxes.size * 2.0;
    }
    if (st.weather && st.weather.airGrounded) val += 2.2;
    if (eng.canUseSkill("red", "曾希聖")) val += 1.6;
    if (redTFs.length >= 2 && redTFs.length <= 4) val += 1.2;

    // v5.2 Dynamic Operational Directives awareness (guides MCTS mid-game toward randomized theater targets!)
    if (st.directives) {
      const dR = st.directives.red;
      const dK = st.directives.kmt;
      if (dR && dR.hexId && redTFs.length > 0) {
        const minDR = Math.min(...redTFs.map((r) => Math.min(...r.hexes.map((rh) => gridDist(rh, dR.hexId)))));
        val -= minDR * 0.45;
      }
      if (dK && dK.hexId && kmtTFs.length > 0) {
        const minDK = Math.min(...kmtTFs.map((k) => Math.min(...k.hexes.map((kh) => gridDist(kh, dK.hexId)))));
        val += minDK * 0.45;
      }
    }

    // Initiative & Tally tempo
    val += st.initiative === "red" ? 1.8 : -1.8;
    val += (st.initiative === "red" ? -0.35 : 0.35) * st.tally;

    // Protect Guiyang/Kunming political bonus awareness
    if (st.scenarioNum === 6 && kmtTFs.some((k) => eng.isStation(k) && k.hexes[0] === "1610")) {
      val -= 3.5;
    }
    if (st.scenarioNum === 11 && kmtTFs.some((k) => eng.isStation(k) && k.stick === "white" && k.hexes[0] === "0515")) {
      val -= 3.5;
    }

    // Active battle cube differential
    if (st.battle) {
      const bRed = st.battle.redEchelons.reduce((s, e) => s + Math.max(0, e.cubes), 0);
      const bKmt = st.battle.kmtEchelons.reduce((s, e) => s + Math.max(0, e.cubes), 0);
      val += (bRed - bKmt) * 1.2;
    }

    // Suppress unused helper lint
    void FERRIES;
    return val;
  }

  // =========================================================================
  // 3. DIVERSE LEGAL CANDIDATE ACTION GENERATOR (Rules Adjutant!)
  // =========================================================================
  function pickObjectivesForRed(eng, tf) {
    const st = eng.state;
    const scNum = st.scenarioNum;
    const FERRIES = getFerryData();
    const list = [];
    if (tf.hasBaggage && !st.zhaxiDone) list.push({ hex: "1206", tag: "扎西整編" });
    if (st.directives && st.directives.red && st.directives.red.hexId && !tf.isHQ) {
      list.push({ hex: st.directives.red.hexId, tag: `本局任務・${st.directives.red.title}` });
    }
    for (const rvh of st.markers.rv) {
      list.push({ hex: rvh, tag: "會合點" });
    }
    if ([2, 8, 9, 11, 12].includes(scNum) && st.markers.boats.size === 0) {
      const wantRiver = scNum === 9 ? "長江" : "金沙";
      const ferries = Object.values(FERRIES).filter(
        (f) => f.breakout && (scNum === 12 || f.river.includes(wantRiver)) && !st.markers.burnedFerries.has(f.key) && !st.markers.kmtFortFerries.has(f.key)
      );
      if (ferries.length > 0) {
        ferries.sort((a, b) => gridDist(tf.hexes[0], a.pair[1]) - gridDist(tf.hexes[0], b.pair[1]));
        const f = ferries[0];
        const d0 = gridDist(tf.hexes[0], f.pair[0]);
        const d1 = gridDist(tf.hexes[0], f.pair[1]);
        list.push({ hex: d0 <= d1 ? f.pair[0] : f.pair[1], tag: `奪取${f.name}` });
      }
    }
    for (const bh of st.scenario.structured.breakoutHexes || []) {
      list.push({ hex: bh, tag: "戰略突圍出口" });
    }
    for (const gh of st.scenario.structured.goalCities || []) {
      list.push({ hex: gh, tag: "戰略重鎮" });
    }
    // Deduplicate
    const seen = new Set();
    return list.filter((x) => {
      if (!x.hex || seen.has(x.hex)) return false;
      seen.add(x.hex);
      return true;
    });
  }

  function enumerateCandidates(eng) {
    const st = eng.state;
    const HEXES = getHexData();
    const FERRIES = getFerryData();
    const cands = [];

    // CASE A: PENDING INITIATIVE (SI or VforI)
    if (st.pendingInitiative) {
      const p = st.pendingInitiative;
      const cSide = p.challenger;
      const cLbl = cSide === "red" ? "紅軍" : "國軍";
      const evTF = st.tfs.find((t) => !t.offmap && !t.eliminated && t.side === cSide && t.evasive > 0);

      if (p.type === "SI") {
        cands.push({
          id: "si_roll",
          kind: "si_roll",
          side: cSide,
          category: "奪取主動權",
          label: `${cLbl}擲紅藍雙骰奪取主動權（失敗計數 ＋${st.tally}${evTF ? "・消耗迴避" : ""}）`,
          purpose: `全力搶奪主導權以打斷對手連續攻勢或發動反擊（目標 ≥ 9）。`,
          focusHex: p.completionHex || null,
          exec: (e) => e.resolveSeizeInitiative(Boolean(evTF), false, false),
        });

        if (cSide === "red" && eng.canUseSkill("red", "林彪")) {
          cands.push({
            id: "si_lin",
            kind: "si_lin",
            side: "red",
            category: "奪取主動權",
            label: `發動【林彪・神速先鋒】必勝奪權並獲迴避機動`,
            purpose: `於關鍵轉折點耗用名將一次特技，免擲骰直接翻盤奪回主動權。`,
            focusHex: p.completionHex || null,
            exec: (e) => e.resolveSeizeInitiative(false, true, false),
          });
        }

        const hurtTF = st.tfs
          .filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === cSide && t.evasive === 0)
          .sort((a, b) => (b.isHQ ? 10 : 0) + (b.hasBaggage ? 5 : 0) - ((a.isHQ ? 10 : 0) + (a.hasBaggage ? 5 : 0)) || a.cubes - b.cubes)[0];
        if (hurtTF) {
          cands.push({
            id: "si_evasive",
            kind: "si_evasive",
            side: cSide,
            category: "奪取主動權",
            label: `放棄奪權，令【${hurtTF.name}】改拿 1 枚「迴避機動」標記`,
            purpose: `保留籌碼強化關鍵縱隊防護力（供防空偵、防圍殲或未來關鍵奪權加值使用），不增加失敗計數。`,
            focusHex: hurtTF.hexes[hurtTF.hexes.length - 1] || null,
            exec: (e) => e.takeEvasiveInsteadOfSI(hurtTF.id),
          });
        }
        return cands;
      }

      // VforI (mandatory roll, optionally spending Evasive)
      cands.push({
        id: "vfori_spend",
        kind: "vfori",
        side: cSide,
        category: "爭奪主動權",
        label: `爭奪主動權（紅方紅骰對國方藍骰${evTF ? "・挑戰方消耗迴避加值" : ""}）`,
        purpose: `依規則由非主動方單骰加失敗計數（＋${st.tally}）直接對決原主動方單骰。`,
        focusHex: null,
        exec: (e) => e.resolveVieForInitiative(Boolean(evTF), false),
      });
      if (evTF) {
        cands.push({
          id: "vfori_save",
          kind: "vfori",
          side: cSide,
          category: "爭奪主動權",
          label: `爭奪主動權（保留【${evTF.name}】迴避標記不消耗）`,
          purpose: `純以失敗計數與單骰博弈，將珍貴的迴避機動留作防護中樞或後續防空之用。`,
          focusHex: null,
          exec: (e) => e.resolveVieForInitiative(false, false),
        });
      }
      return cands;
    }

    // CASE B: MOUNTAIN BATTLE PHASE
    if (st.battle) {
      const b = st.battle;
      cands.push({
        id: `battle_${b.phase}`,
        kind: "battle_step",
        side: b.attackerSide,
        category: "山地野戰",
        label: `執行【${hexLabel(b.hexId)} 山地野戰】第 ${b.round} 輪（${b.phase === "fire" ? "火力交鋒" : b.phase === "maneuver" ? "梯隊機動" : "脫離檢定"}）`,
        purpose: `依三區山地野戰規則逐階推進戰鬥並結算雙方木塊戰損與機動脫離。`,
        focusHex: b.hexId,
        exec: (e) => e.runAutoBattleStep(),
      });
      return cands;
    }

    // CASE C: STRATEGIC TURN (Active Initiative Side)
    const side = st.initiative;
    const opp = side === "red" ? "kmt" : "red";
    const myTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side);
    const opTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === opp);
    const keeps = st.aiConsecutiveKeeps || 0;

    if (myTFs.length === 0 || opTFs.length === 0) return cands;

    // 1. Immediate Victory / Milestone Actions
    if (side === "red") {
      for (const r of myTFs) {
        const brk = eng.canAttemptBreakout(r);
        if (brk.ok) {
          cands.push({
            id: `brk_${r.id}`,
            kind: "breakout",
            side: "red",
            category: "戰略突圍",
            label: `令【${r.name}】於 ${hexLabel(brk.hitHex)} 宣告【9. 戰略突圍】`,
            purpose: `軌跡精簡無情報且已達出口，立即衝擊突圍高分並迫使國軍進行奪權攔截。`,
            focusHex: brk.hitHex,
            exec: (e) => e.actionBreakout(r.id),
          });
        }
        if (eng.isStation(r)) {
          const hid = r.hexes[0];
          if (r.hasBaggage && !st.zhaxiDone && hid === "1206") {
            cands.push({
              id: `zhaxi_${r.id}`,
              kind: "zhaxi",
              side: "red",
              category: "整編會合",
              label: `軍委【${r.name}】於 1206 扎西執行【扎西整編】`,
              purpose: `永久卸除大搬家輜重、大幅提升移動力並搶下戰役里程碑分數（保留主動權）。`,
              focusHex: "1206",
              exec: (e) => {
                e.actionZhaxiReorg(r.id);
                e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
              },
            });
          }
          if (st.markers.rv.has(hid)) {
            cands.push({
              id: `rv_${r.id}_${hid}`,
              kind: "rv",
              side: "red",
              category: "整編會合",
              label: `令【${r.name}】於 ${hexLabel(hid)} 啟動【會合點】任務`,
              purpose: `完成會合點補給／疑兵／籌糧任務賺取淨分並推進戰役進度。`,
              focusHex: hid,
              exec: (e) => {
                e.actionTriggerRV(r.id);
                if (!e.state.pendingInitiative) e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
              },
            });
          }
          const sealedF = Object.values(FERRIES).find(
            (f) => f.breakout && f.pair.includes(hid) && !st.markers.boats.has(f.key) && !st.markers.burnedFerries.has(f.key)
          );
          if (sealedF) {
            const useChen = r.leaders.includes("陳賡") && st.leaderUses["陳賡"] > 0;
            cands.push({
              id: `boat_${r.id}_${sealedF.key}`,
              kind: "boats",
              side: "red",
              category: "整編會合",
              label: `令【${r.name}】於 ★${sealedF.name} 執行【奪取渡船】${useChen ? "（陳賡特技必成）" : ""}`,
              purpose: `打開大江封渡缺口，讓全軍後續得以北渡天險突圍。`,
              focusHex: hid,
              exec: (e) => {
                e.actionSeizeBoats(r.id, sealedF.key, useChen);
                if (e.state.initiative === "red") e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
              },
            });
          }
        }
      }
    } else {
      // KMT Sc#11 burn Jinsha boats & Sc#03 Sichuan east completion
      if (st.scenarioNum === 11) {
        for (const k of myTFs) {
          if (!eng.isStation(k)) continue;
          const hid = k.hexes[0];
          const f = Object.values(FERRIES).find(
            (x) => x.river.includes("金沙") && x.pair.includes(hid) && !st.markers.kmtFortFerries.has(x.key) && !st.markers.burnedFerries.has(x.key)
          );
          if (f) {
            cands.push({
              id: `burn_${k.id}_${f.key}`,
              kind: "burn_boats",
              side: "kmt",
              category: "整編會合",
              label: `令【${k.name}】於 ★${f.name} 執行【毀船封渡】`,
              purpose: `焚毀渡船斷絕紅軍北渡退路並直接擴大國軍淨分優勢。`,
              focusHex: hid,
              exec: (e) => {
                e.actionKmtBurnBoatsSc11(k.id);
                e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
              },
            });
          }
        }
      }
      if (st.scenarioNum === 3) {
        const ec = myTFs.find((k) => k.hexes.includes("1406") && k.intelHexes.length === 0 && eng.getStickCount(k) <= 6);
        if (ec) {
          cands.push({
            id: `east_${ec.id}`,
            kind: "sichuan_east",
            side: "kmt",
            category: "戰略東調",
            label: `川軍【${ec.name}】於 1406 古藺宣告完成東調黔北`,
            purpose: `迫使紅軍擲奪權攔截，成功即扣紅方 3 分並推進國軍終局勝勢。`,
            focusHex: "1406",
            exec: (e) => {
              e.state.actionCount++;
              e.promptInitiative("SI", `攔截 ${ec.name} 東調古藺`, {
                isSichuanEastAttempt: true,
                completionTfId: ec.id,
                completionHex: "1406",
              });
            },
          });
        }
      }
    }

    // 2. Combat & Kill-Chain Actions: Engage / Signals / Air Strike / Air Recon / Guerrilla / Sweep
    // 2a. Engage exposed enemy Stations
    for (const op of opTFs.filter((o) => eng.isStation(o))) {
      const oh = op.hexes[0];
      const attackers = myTFs.filter((m) => m.hexes.includes(oh)).sort((a, b) => b.cubes - a.cubes);
      if (attackers.length > 0) {
        const atk = attackers[0];
        cands.push({
          id: `eng_${atk.id}_${op.id}`,
          kind: "engage",
          side,
          category: "圍殲交戰",
          label: `令【${atk.name}】（${atk.cubes} 塊）對暴露圓柱【${op.name}】（${op.cubes} 塊）於 ${hexLabel(oh)} 發動【6. 圍殲交戰】`,
          purpose: `趁敵軍暴露為 0 根木條收束點時強攻開打三區山地野戰，爭取重創或全殲敵軍木塊！`,
          focusHex: oh,
          exec: (e) => e.actionEngage(atk.id, op.id, oh),
        });
      }
    }

    // 2b. Signals lock on spotted enemy trajectories
    const spottedOps = opTFs
      .filter((o) => !eng.isStation(o) && o.intelHexes.length > 0)
      .sort((a, b) => (b.isHQ ? 20 : 0) + b.hexes.length - ((a.isHQ ? 20 : 0) + a.hexes.length));
    for (const op of spottedOps.slice(0, 2)) {
      const ih = op.intelHexes.find((h) => myTFs.some((m) => m.hexes.includes(h))) || op.intelHexes[op.intelHexes.length - 1];
      cands.push({
        id: `sig_${op.id}_${ih}`,
        kind: "signals",
        side,
        category: "情報鎖定",
        label: `對帶情報之【${op.name}】於 ${hexLabel(ih)} 發動【4. 情報鎖定】`,
        purpose: `強制將敵方 ${op.hexes.length} 根長軌壓縮釘死於 ${hexLabel(ih)} 圓柱，為後續圍殲或空襲鋪平道路。`,
        focusHex: ih,
        exec: (e) => e.actionSignals(op.id, ih),
      });
    }

    // 2c. KMT Air Strike & Air Recon
    if (side === "kmt") {
      let bestAS = null;
      let bestAR = null;
      for (const r of opTFs) {
        for (const rh of r.hexes) {
          if (HEXES[rh].fog) continue;
          const am = eng.getAirSupportMod("kmt", rh);
          if (am <= 0) continue;
          if (eng.isStation(r) && (!bestAS || am + (r.isHQ ? 3 : 0) > bestAS.s)) {
            bestAS = { r, rh, am, s: am + (r.isHQ ? 3 : 0) };
          } else if (!eng.isStation(r) && r.intelHexes.length === 0 && r.hexes.length >= 2 && (!bestAR || am + (r.isHQ ? 2 : 0) > bestAR.s)) {
            bestAR = { r, rh, am, s: am + (r.isHQ ? 2 : 0) };
          }
        }
      }
      if (bestAS) {
        cands.push({
          id: `airstrike_${bestAS.r.id}_${bestAS.rh}`,
          kind: "airstrike",
          side: "kmt",
          category: "空襲轟炸",
          label: `出動空軍轟炸 ${hexLabel(bestAS.rh)} 之【${bestAS.r.name}】（空援 ＋${bestAS.am}）`,
          purpose: `趁目標暴露於機場空軍圈內發動零地面戰損空中打擊，直接削減紅軍兵力木塊。`,
          focusHex: bestAS.rh,
          exec: (e) => e.actionAirStrike(bestAS.r.id, bestAS.rh),
        });
      }
      if (bestAR) {
        cands.push({
          id: `airrecon_${bestAR.r.id}_${bestAR.rh}`,
          kind: "airrecon",
          side: "kmt",
          category: "空軍偵察",
          label: `出動空軍偵察 ${hexLabel(bestAR.rh)} 之紅軍長軌【${bestAR.r.name}】（空援 ＋${bestAR.am}）`,
          purpose: `利用機場空偵先行掛上「情報」標記，啟動「空偵 → 情報鎖定 → 圍殲」連環殺招。`,
          focusHex: bestAR.rh,
          exec: (e) => e.actionAirRecon(bestAR.r.id, bestAR.rh),
        });
      }
    }

    // 2d. Black Guerrilla Ambush (Red)
    if (side === "red") {
      for (const g of myTFs.filter((r) => r.stick === "black")) {
        for (const k of opTFs) {
          const sh = g.hexes.find((h) => k.hexes.includes(h) && (eng.isStation(k) || k.intelHexes.includes(h) || k.contactHex === h));
          if (sh) {
            cands.push({
              id: `guer_${g.id}_${k.id}_${sh}`,
              kind: "guerrilla",
              side: "red",
              category: "游擊伏擊",
              label: `黑木條游擊隊【${g.name}】於 ${hexLabel(sh)} 伏擊【${k.name}】`,
              purpose: `善用高山隱密伏擊優勢削弱國軍兵力木塊並掛上接觸標記。`,
              focusHex: sh,
              exec: (e) => e.actionGuerrilla(g.id, k.id, sh, "ambush", false),
            });
            break;
          }
        }
      }
    }

    // 2e. Sweep co-located enemy Trajectory
    let bestSweep = null;
    for (const m of myTFs) {
      for (const op of opTFs) {
        if (eng.isStation(op)) continue;
        const sh = m.hexes.find((h) => op.hexes.includes(h));
        if (!sh) continue;
        const tot = eng.getStickCount(m) + eng.getStickCount(op);
        if (tot <= 15) {
          const scv = 16 - tot + (op.isHQ ? 4 : 0) + (side === "kmt" ? eng.getAirSupportMod("kmt", sh) * 2 : 0);
          if (!bestSweep || scv > bestSweep.scv) bestSweep = { m, op, sh, tot, scv };
        }
      }
    }
    if (bestSweep) {
      cands.push({
        id: `sweep_${bestSweep.m.id}_${bestSweep.op.id}_${bestSweep.sh}`,
        kind: "sweep",
        side,
        category: "搜索包抄",
        label: `令【${bestSweep.m.name}】於 ${hexLabel(bestSweep.sh)} 對【${bestSweep.op.name}】發動【5. 搜索包抄】（航跡合計 ${bestSweep.tot}）`,
        purpose: `截斷或壓縮敵軍長軌跡，力求觸發「目視發現」將敵軍釘死為圓柱。`,
        focusHex: bestSweep.sh,
        exec: (e) => e.actionSweep(bestSweep.m.id, bestSweep.op.id, bestSweep.sh),
      });
    }

    // 2f. Smart Scout Deployment (Uncover enemy OR Free-Keep Chokepoint)
    const legalScouts = eng.getLegalScoutDeployHexes(side);
    if (legalScouts.length > 0) {
      const myScouts = eng.getScoutSet(side);
      const cap = eng.getScoutCap(side);
      const relocateFrom =
        myScouts.size >= cap
          ? [...myScouts].sort(
              (a, b) =>
                Math.min(...opTFs.map((o) => gridDist(b, o.hexes[0]))) -
                Math.min(...opTFs.map((o) => gridDist(a, o.hexes[0])))
            )[0]
          : null;
      const hitScout = legalScouts.find((x) => x.enemyUnspotted) || legalScouts.find((x) => x.hasEnemyTraj);
      if (hitScout) {
        cands.push({
          id: `scout_hit_${hitScout.hexId}`,
          kind: "scout_hit",
          side,
          category: "派出偵察兵",
          label: `派【偵察兵】直插 ${hexLabel(hitScout.hexId)} 偵破敵方長軌並掛上「情報」`,
          purpose: `立即貼上情報標記並提供同格 ＋1 嚮導修正，打開後續情報鎖定契機。`,
          focusHex: hitScout.hexId,
          exec: (e) => e.actionDeployScout(hitScout.hexId, relocateFrom),
        });
      } else if (myScouts.size < cap && !st.freeScoutKeepUsed && keeps < 3) {
        const bestWatch = [...legalScouts].sort((a, b) => {
          const da = Math.min(...opTFs.map((o) => gridDist(a.hexId, o.hexes[0])));
          const db = Math.min(...opTFs.map((o) => gridDist(b.hexId, o.hexes[0])));
          return da - db;
        })[0];
        if (bestWatch) {
          cands.push({
            id: `scout_watch_${bestWatch.hexId}`,
            kind: "scout_watch",
            side,
            category: "派出偵察兵",
            label: `前出【偵察兵】至要道 ${hexLabel(bestWatch.hexId)} 潛伏佈哨（首派保權）`,
            purpose: `在不交出主動權前提下封鎖要道情報網，迫使敵軍繞道或自投羅網。`,
            focusHex: bestWatch.hexId,
            exec: (e) => {
              e.actionDeployScout(bestWatch.hexId, null);
              if (!e.state.pendingInitiative) e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
            },
          });
        }
      }
    }

    // 2g. v5.0 Strategic Options for Tree Search & Dual-Core Commander:
    //     二局常駐截電、工兵架浮橋、構築碉堡、城鎮擴紅／整補、真分兵／合兵！
    if (side === "red" && eng.canUseSkill("red", "曾希聖")) {
      const unspottedK = opTFs
        .filter((k) => !eng.isStation(k) && k.intelHexes.length === 0)
        .sort((a, b) => b.cubes - a.cubes || b.hexes.length - a.hexes.length)[0];
      if (unspottedK) {
        const th = unspottedK.hexes[unspottedK.hexes.length - 1];
        cands.push({
          id: `erju_${unspottedK.id}_${th}`,
          kind: "erju",
          side: "red",
          category: "二局破密",
          label: `發動【曾希聖・二局破密】對【${unspottedK.name}】於 ${hexLabel(th)} 免費貼情報（保權）`,
          purpose: `善用每 3 輪易手常駐重整之二局截電，不交主動權即為國軍主力貼上情報以利下步鎖定或反制。`,
          focusHex: th,
          exec: (e) => {
            e.activateLeaderSkill("曾希聖", { side: "red", targetTfId: unspottedK.id, hexId: th });
            e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
          },
        });
      }
    }

    if (side === "red" && st.markers.pontoonBridges && st.markers.pontoonBridges.size < 3) {
      for (const r of myTFs) {
        if (!eng.isStation(r)) continue;
        const adj = eng.getAdjacentUnbridgedEdges(r.hexes[0]);
        if (adj.length > 0) {
          const edge = adj[0];
          cands.push({
            id: `pontoon_${r.id}_${edge.ek}`,
            kind: "pontoon",
            side: "red",
            category: "工兵架浮橋",
            label: `令【${r.name}】工兵連於 ${hexLabel(edge.fromHex)} ↔ ${hexLabel(edge.toHex)} 架設【臨時浮橋】`,
            purpose: `將無橋赤水河段化為固定 1 點通行的浮橋，免除跨河單骰風險並加速主力來回四渡。`,
            focusHex: edge.fromHex,
            exec: (e) => e.actionBuildPontoon(r.id, edge.ek),
          });
          break;
        }
      }
    }

    if (side === "kmt") {
      const pCand = myTFs.find((k) => eng.canBuildPillbox(k).ok);
      if (pCand) {
        const hid = pCand.hexes[0];
        cands.push({
          id: `pillbox_${pCand.id}_${hid}`,
          kind: "pillbox",
          side: "kmt",
          category: "構築碉堡",
          label: `令【${pCand.name}】於要點 ${hexLabel(hid)} 執行【構築碉堡群】`,
          purpose: `於城鎮或關隘築起永久碉堡群，提供山地野戰額外掩護 －1（可疊加關隘達 －2）鎖死紅軍攻勢。`,
          focusHex: hid,
          exec: (e) => e.actionBuildPillbox(pCand.id),
        });
      }
    }

    // Town Recruit (擴紅籌糧 / 保安團整補)
    const recruitTF = myTFs.find((t) => eng.canRecruitAtTown(t).ok && t.cubes <= 8);
    if (recruitTF) {
      const hid = recruitTF.hexes[0];
      cands.push({
        id: `recruit_${recruitTF.id}_${hid}`,
        kind: "town_recruit",
        side,
        category: side === "red" ? "擴紅籌糧" : "保安團整補",
        label: `令【${recruitTF.name}】於 ${hexLabel(hid)} 執行【${side === "red" ? "打土豪擴紅籌糧" : "地方保安團整補"}】（＋1 塊）`,
        purpose: `趁收束點穩駐未整補城鎮補充 1 顆兵力木塊，強化後續野戰持久戰力。`,
        focusHex: hid,
        exec: (e) => e.actionTownRecruit(recruitTF.id),
      });
    }

    // True Split & Merge at Station (Freer v5.1: up to 8 columns, NO length <= 4 hardlock!)
    if (keeps < 2) {
      const sideSplits = side === "red" ? st.stats.redSplitsDone || 0 : st.stats.kmtSplitsDone || 0;
      const minSp = side === "red" ? 5 : 6;
      const splitTF =
        sideSplits < 3
          ? myTFs
              .filter((t) => !t.isHQ && t.cubes >= minSp && t.splitTurnHandover !== st.handoverCount && eng.canSplitTF(t).ok)
              .sort((a, b) => b.cubes - a.cubes)[0]
          : null;
      if (splitTF) {
        const spAmt = splitTF.cubes >= 10 ? 4 : splitTF.cubes >= 7 ? 3 : 2;
        cands.push({
          id: `split_${splitTF.id}`,
          kind: "split",
          side,
          category: "整編分兵",
          label: `令【${splitTF.name}】（${splitTF.cubes} 塊）於 ${hexLabel(splitTF.hexes[0])} 分遣出 ${spAmt} 塊輕快支隊（保權）`,
          purpose: `化重兵為雙路機動力，同時執行佯攻牽制、分頭包抄或加速搶占關鍵渡口。`,
          focusHex: splitTF.hexes[0],
          exec: (e) => {
            e.actionSplitTF(splitTF.id, spAmt);
            e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
          },
        });
      }
      for (const a of myTFs) {
        if (!eng.isStation(a) || a.cubes > 3 || a.splitTurnHandover === st.handoverCount) continue;
        const b = myTFs.find((x) => x.id !== a.id && x.splitTurnHandover !== st.handoverCount && eng.canMergeTF(a.id, x.id).ok);
        if (b) {
          cands.push({
            id: `merge_${a.id}_${b.id}`,
            kind: "merge",
            side,
            category: "整編合兵",
            label: `於 ${hexLabel(a.hexes[0])} 將【${a.name}】併入【${b.name}】合兵集結（保權）`,
            purpose: `將同格分散的受損殘部整編為高戰力主力，避免遭敵軍各個擊破。`,
            focusHex: a.hexes[0],
            exec: (e) => {
              e.actionMergeTF(a.id, b.id);
              e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
            },
          });
          break;
        }
      }
    }

    // 3. Trajectory Plotting Candidates (up to 3 diverse maneuvers when keeps < 3!)
    if (keeps < 3) {
      if (side === "red") {
        // 3a. Red HQ Multi-Direction Evasion if exposed Station (up to 2 distinct safe directions so MCTS openings diversify!)
        const hq = myTFs.find((r) => r.isHQ);
        if (hq && eng.isStation(hq)) {
          const curH = hq.hexes[0];
          const safeList = Object.values(HEXES)
            .filter((hx) => hx.id !== curH && !hx.air && !st.markers.militia.has(hx.id))
            .map((hx) => {
              const d = gridDist(curH, hx.id);
              if (d < 4 || d > 8) return null;
              const minK = Math.min(...opTFs.map((k) => Math.min(...k.hexes.map((kh) => gridDist(hx.id, kh)))));
              const airPen = eng.getAirSupportMod("kmt", hx.id) * 3;
              const bucket = Math.floor(((Math.atan2(hx.y - HEXES[curH].y, hx.x - HEXES[curH].x) + Math.PI) / (2 * Math.PI)) * 6);
              return { id: hx.id, bucket, s: minK * 1.6 + (hx.fog ? 3.5 : hx.lv >= 4 ? 1.5 : 0) - airPen };
            })
            .filter(Boolean)
            .sort((a, b) => b.s - a.s);
          const pickedEsc = [];
          const seenB = new Set();
          for (const sc of safeList) {
            if (pickedEsc.length >= 2) break;
            if (!seenB.has(sc.bucket)) {
              seenB.add(sc.bucket);
              pickedEsc.push(sc);
            }
          }
          for (const safeHex of pickedEsc) {
            cands.push({
              id: `plot_hq_evade_${safeHex.id}`,
              kind: "plot_evade",
              side: "red",
              category: "行軍佈勢",
              label: `軍委中樞【${hq.name}】急展長軌脫險，改道轉進 ${hexLabel(safeHex.id)}（保權）`,
              purpose: `脫離 0 根木條暴露圓柱險境，利用不同方向長軌跡與山地迷霧阻絕國軍空襲與圍殲。`,
              focusHex: safeHex.id,
              exec: (e) => {
                const tf = e.getTF(hq.id);
                if (tf && e.aiPlotTrajectoryToward(tf, safeHex.id, true, 8)) {
                  e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
                }
              },
            });
          }
        }

        // 3b. Up to 2 distinct column advances toward strategic objectives
        const movers = [...myTFs]
          .filter((r) => eng.getStickCount(r) <= 11)
          .sort((a, b) => (b.isHQ ? 3 : 0) - (a.isHQ ? 3 : 0) || a.hexes.length - b.hexes.length);
        let plotAdded = 0;
        for (const mv of movers) {
          if (plotAdded >= 2) break;
          const objs = pickObjectivesForRed(eng, mv);
          const chosenObj = objs.find((o) => !mv.hexes.includes(o.hex));
          if (!chosenObj) continue;
          const maxSteps = Math.min(7, 15 - eng.getStickCount(mv));
          cands.push({
            id: `plot_${mv.id}_${chosenObj.hex}`,
            kind: "plot",
            side: "red",
            category: "行軍佈勢",
            label: `令【${mv.name}】免花移動力鋪設木條，朝${chosenObj.tag} ${hexLabel(chosenObj.hex)} 隱蔽推進（保權）`,
            purpose: `繞避敵方情報點延伸軌跡觸角，既維持長軌防禦迷霧又逐步貼近戰略目標。`,
            focusHex: chosenObj.hex,
            exec: (e) => {
              const tf = e.getTF(mv.id);
              if (tf && e.aiPlotTrajectoryToward(tf, chosenObj.hex, true, maxSteps)) {
                e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
              }
            },
          });
          plotAdded++;
        }
      } else {
        // KMT Plotting: Urgent Guiyang defense OR top 2 pursuit columns converging on Red HQ / nearest Red!
        if ((st.scenarioNum === 6 || st.scenarioNum === 12) && !myTFs.some((k) => eng.isStation(k) && k.hexes[0] === "1610")) {
          const gMover = [...myTFs]
            .filter((k) => eng.getStickCount(k) <= 11 && !k.hexes.includes("1610"))
            .sort((a, b) => gridDist(a.hexes[0], "1610") - gridDist(b.hexes[0], "1610"))[0];
          if (gMover) {
            cands.push({
              id: `plot_def_1610_${gMover.id}`,
              kind: "plot_def",
              side: "kmt",
              category: "行軍佈勢",
              label: `急調【${gMover.name}】鋪軌回援 1610 貴陽行營（保權）`,
              purpose: `及早搶駐貴陽行營以防紅軍兵臨城下觸發政治扣分失血。`,
              focusHex: "1610",
              exec: (e) => {
                const tf = e.getTF(gMover.id);
                if (tf && e.aiPlotTrajectoryToward(tf, "1610", false, 6)) {
                  e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
                }
              },
            });
          }
        }

        const prioTargets = [...opTFs].sort(
          (a, b) => (b.isHQ ? 20 : 0) + (eng.isStation(b) ? 10 : 0) - ((a.isHQ ? 20 : 0) + (eng.isStation(a) ? 10 : 0))
        );
        const kDirHex = st.directives && st.directives.kmt && st.directives.kmt.hexId;
        const kMovers = [...myTFs]
          .filter((k) => eng.getStickCount(k) <= 11)
          .sort((a, b) => a.hexes.length - b.hexes.length);
        let kPlotAdded = 0;
        for (const km of kMovers) {
          if (kPlotAdded >= 2) break;
          if (kPlotAdded === 1 && kDirHex && !km.hexes.includes(kDirHex)) {
            const maxSteps = Math.min(7, 15 - eng.getStickCount(km));
            cands.push({
              id: `plot_kdir_${km.id}_${kDirHex}`,
              kind: "plot",
              side: "kmt",
              category: "行軍佈勢",
              label: `令【${km.name}】鋪設木條搶卡本局戰區咽喉 ${hexLabel(kDirHex)}（保權）`,
              purpose: `搶先控制本局動態戰區任務要衝，同時封堵紅軍迂迴側翼。`,
              focusHex: kDirHex,
              exec: (e) => {
                const tf = e.getTF(km.id);
                if (tf && e.aiPlotTrajectoryToward(tf, kDirHex, false, maxSteps)) {
                  e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
                }
              },
            });
            kPlotAdded++;
            continue;
          }
          const tgt = prioTargets.find((r) => !km.hexes.some((kh) => r.hexes.includes(kh))) || prioTargets[0];
          if (!tgt) continue;
          const th = tgt.hexes[tgt.hexes.length - 1];
          if (km.hexes.includes(th)) continue;
          const maxSteps = Math.min(7, 15 - eng.getStickCount(km));
          cands.push({
            id: `plot_${km.id}_${th}`,
            kind: "plot",
            side: "kmt",
            category: "行軍佈勢",
            label: `令【${km.name}】免花移動力延伸追擊木條，撲向【${tgt.name}】（${hexLabel(th)}）（保權）`,
            purpose: `趁持有主動權張開多路合圍網、搶占重疊格位以利下步搜索包抄或圍殲交戰。`,
            focusHex: th,
            exec: (e) => {
              const tf = e.getTF(km.id);
              if (tf && e.aiPlotTrajectoryToward(tf, th, false, maxSteps)) {
                e.state.aiConsecutiveKeeps = (e.state.aiConsecutiveKeeps || 0) + 1;
              }
            },
          });
          kPlotAdded++;
        }
      }
    }

    // 4. Smart Pass / All-Pass (Always provide at least 1 clean Pass/Handover option!)
    const myTrajs = myTFs.filter((t) => !eng.isStation(t));
    if (myTrajs.length > 0) {
      // 4a. Pass longest trajectory toward its goal / nearest enemy
      const longest = [...myTrajs].sort((a, b) => b.hexes.length - a.hexes.length)[0];
      const keepRef =
        side === "red"
          ? (pickObjectivesForRed(eng, longest)[0] || {}).hex || longest.hexes[longest.hexes.length - 1]
          : (opTFs[0] && opTFs[0].hexes[opTFs[0].hexes.length - 1]) || null;
      cands.push({
        id: `pass_${longest.id}`,
        kind: "pass",
        side,
        category: "休整收攏",
        label: `令【${longest.name}】（${longest.hexes.length} 根）執行【2. 休整收攏】並移交主動權`,
        purpose: `收縮後方舊木條將部隊重心壓向 ${keepRef ? hexLabel(keepRef) : "前線"}，壓低航跡總數並整理隊形等待下波主動權。`,
        focusHex: keepRef || longest.hexes[0],
        exec: (e) => {
          const tf = e.getTF(longest.id);
          if (tf && !e.isStation(tf)) {
            e.state.actionCount++;
            e.autoResolveTimeLapse(tf, "電腦休整收攏", keepRef);
          }
          e.handoverInitiative(`${side === "red" ? "紅軍" : "國軍"}主動休整收攏`);
        },
      });

      // 4b. If a different column carries Intel, offer shedding its Intel tail!
      const spottedMine = myTrajs.find((t) => t.id !== longest.id && t.intelHexes.length > 0);
      if (spottedMine) {
        const safeEnd = !spottedMine.intelHexes.includes(spottedMine.hexes[spottedMine.hexes.length - 1])
          ? spottedMine.hexes[spottedMine.hexes.length - 1]
          : spottedMine.hexes[0];
        cands.push({
          id: `pass_shed_${spottedMine.id}`,
          kind: "pass_shed",
          side,
          category: "休整收攏",
          label: `令帶情報之【${spottedMine.name}】執行【2. 休整收攏】甩脫暴露尾端`,
          purpose: `趕在對手發動「情報鎖定」前主動拔除附帶情報的端點木條，解除遭圍殲危機。`,
          focusHex: safeEnd,
          exec: (e) => {
            const tf = e.getTF(spottedMine.id);
            if (tf && !e.isStation(tf)) {
              e.state.actionCount++;
              e.autoResolveTimeLapse(tf, "甩脫情報收攏", safeEnd);
            }
            e.handoverInitiative("甩脫情報收攏完畢");
          },
        });
      }

      // 4c. All-Pass Leader Skill (Zhou Enlai / Chiang Kai-shek)
      const allPassLeader = side === "red" ? "周恩來" : "蔣介石";
      if (myTrajs.length >= 3 && eng.canUseSkill(side, allPassLeader)) {
        cands.push({
          id: `allpass_${allPassLeader}`,
          kind: "allpass",
          side,
          category: "將領特技",
          label: `發動【${allPassLeader}・全軍收攏】同步收縮全場 ${myTrajs.length} 支長軌`,
          purpose: `一次將多路拉長的部隊同步向戰略重心收攏，大幅節省寶貴主動權輪次！`,
          focusHex: keepRef,
          exec: (e) => {
            e.state.leaderUses[allPassLeader]--;
            for (const tf of e.state.tfs.filter((x) => !x.offmap && !x.eliminated && !x.completed && x.side === side && !e.isStation(x))) {
              e.autoResolveTimeLapse(tf, `${allPassLeader}全軍收攏`, keepRef);
            }
            e.handoverInitiative(`${allPassLeader}全軍收攏完畢`);
          },
        });
      }
    } else if (cands.length === 0) {
      cands.push({
        id: "handover_only",
        kind: "handover",
        side,
        category: "移交主動權",
        label: `場上縱隊均為收束點圓柱，直接移交主動權`,
        purpose: `暫時交出主動權，保留兵力觀察對手下一波佈勢。`,
        focusHex: myTFs[0].hexes[0],
        exec: (e) => e.handoverInitiative("直接移交主動權"),
      });
    }

    return cands.slice(0, 14);
  }

  // =========================================================================
  // 4. MONTE CARLO TREE SEARCH / UCB ROLLOUT EVALUATOR (純本地免金鑰)
  // =========================================================================
  function runMCTSEvaluation(eng, cands, rollouts = 24, depth = 6) {
    if (!cands || cands.length === 0) return [];
    if (cands.length === 1) {
      const baseRed = evaluateBoardForRed(eng);
      return [
        {
          cand: cands[0],
          visits: 1,
          avgRedVal: baseRed,
          avgNetVP: eng.computeScenarioScore().total,
          winPct: cands[0].side === "red" ? (baseRed >= 0 ? 60 : 40) : baseRed <= 0 ? 60 : 40,
        },
      ];
    }

    const activeSide = cands[0].side;
    const sign = activeSide === "red" ? 1 : -1;
    const savedState = eng.state;
    const stats = cands.map((cand) => ({
      cand,
      visits: 0,
      sumVal: 0,
      sumNetVP: 0,
      wins: 0,
    }));

    const baseScoreRed = evaluateBoardForRed(eng);
    const totalBudget = Math.max(cands.length * 2, rollouts);

    const simulateOne = (idx) => {
      const s = stats[idx];
      const simState = cloneEngineState(savedState);
      eng.state = simState;
      try {
        s.cand.exec(eng);
        if (eng.state.activeTimeLapse) eng.autoFinishTimeLapse();
        eng.checkScenarioTriggers();

        for (let d = 0; d < depth && !eng.state.ended; d++) {
          eng.runAutoTurnStep();
        }
        const evalRed = evaluateBoardForRed(eng);
        const netVP = eng.computeScenarioScore().total;
        s.visits += 1;
        s.sumVal += evalRed * sign;
        s.sumNetVP += netVP;
        if (evalRed * sign >= baseScoreRed * sign - 0.5) s.wins += 1;
      } finally {
        eng.state = savedState;
      }
    };

    // Phase 1: Explore every legal candidate at least twice
    for (let i = 0; i < stats.length; i++) {
      simulateOne(i);
      simulateOne(i);
    }

    // Phase 2: UCB1 adaptive rollout allocation toward strongest moves
    let totalVisits = stats.length * 2;
    while (totalVisits < totalBudget) {
      let bestI = 0;
      let bestUcb = -Infinity;
      const logN = Math.log(totalVisits + 1);
      for (let i = 0; i < stats.length; i++) {
        const mean = stats[i].sumVal / stats[i].visits;
        const ucb = mean + 6.5 * Math.sqrt(logN / stats[i].visits);
        if (ucb > bestUcb) {
          bestUcb = ucb;
          bestI = i;
        }
      }
      simulateOne(bestI);
      totalVisits++;
    }

    const ranked = stats
      .map((s) => {
        const avgSideVal = s.sumVal / s.visits;
        const avgRedVal = avgSideVal * sign;
        const avgNetVP = s.sumNetVP / s.visits;
        const winPct = Math.max(5, Math.min(95, Math.round(50 + (avgSideVal - baseScoreRed * sign) * 2.4)));
        return {
          cand: s.cand,
          visits: s.visits,
          avgSideVal,
          avgRedVal,
          avgNetVP,
          winPct,
        };
      })
      .sort((a, b) => b.avgSideVal - a.avgSideVal);

    return ranked;
  }

  /**
   * Near-Optimal Tactical Temperature Selector for MCTS:
   * Never picks blunders, but samples naturally among tied / near-equal top moves
   * so MCTS doesn't play the exact same fixed opening every match!
   */
  function pickFromMCTSRanked(ranked, handoverCount = 0) {
    if (!ranked || ranked.length === 0) return 0;
    if (ranked.length === 1) return 0;
    const topVal = ranked[0].avgSideVal;
    const maxGap = handoverCount < 2 ? 3.2 : 1.8;
    const temp = handoverCount < 2 ? 1.8 : 1.1;
    const closeIdxs = [];
    for (let i = 0; i < Math.min(4, ranked.length); i++) {
      if (topVal - ranked[i].avgSideVal <= maxGap) closeIdxs.push(i);
    }
    if (closeIdxs.length <= 1) return 0;
    const weights = closeIdxs.map((i) => Math.exp((ranked[i].avgSideVal - topVal) / temp));
    const sumW = weights.reduce((s, w) => s + w, 0);
    let r = Math.random() * sumW;
    for (let k = 0; k < closeIdxs.length; k++) {
      r -= weights[k];
      if (r <= 0) return closeIdxs[k];
    }
    return closeIdxs[0];
  }

  // =========================================================================
  // 5. LLM STRATEGIC COMMANDER BRIDGE (Gemini v1/interactions + Local OpenAI-compat)
  // =========================================================================
  function buildSituationBriefing(eng, side, rankedTop, sideStyle = null) {
    const st = eng.state;
    const sc = st.scenario;
    const score = eng.computeScenarioScore();
    const fmtTF = (t) => {
      const form = eng.isStation(t)
        ? `圓柱@${hexLabel(t.hexes[0])}`
        : `${t.hexes.length}根長軌(${hexLabel(t.hexes[0])}↔${hexLabel(t.hexes[t.hexes.length - 1])})`;
      const flags = [];
      if (t.isHQ) flags.push("軍委中樞");
      if (t.hasBaggage) flags.push("大搬家輜重");
      if (t.evasive > 0) flags.push("持迴避");
      if (t.intelHexes.length > 0) flags.push(`帶情報@${t.intelHexes.join(",")}`);
      if (t.contactHex) flags.push(`接觸@${t.contactHex}`);
      return `・${t.name}（${t.cubes}塊｜${form}${flags.length ? "｜" + flags.join("、") : ""}）`;
    };

    const redLines = st.tfs
      .filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "red")
      .map(fmtTF)
      .join("\n");
    const kmtLines = st.tfs
      .filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === "kmt")
      .map(fmtTF)
      .join("\n");

    const candLines = rankedTop
      .map(
        (r, i) =>
          `[${i}] ${r.cand.label}（樹搜索 ${r.visits} 次推演：預期紅方淨分 ${r.avgNetVP >= 0 ? "+" : ""}${r.avgNetVP.toFixed(
            1
          )} 分，己方態勢勝率 ${r.winPct}%）`
      )
      .join("\n");

    const recentLogs = st.logs
      .slice(0, 3)
      .map((l) => `・${l.tag}：${String(l.html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)}`)
      .join("\n");

    const styleDesc =
      side === "red"
        ? sideStyle === "aggressive"
          ? "【銳進猛攻派】果斷圍殲孤立敵軍、大膽衝擊突圍與奪權"
          : sideStyle === "elusive"
          ? "【幽靈迷霧派】極致保護軍委中樞、善用長軌佯攻、甩脫情報與城鎮擴紅"
          : "【穿插游擊派】善於分兵聲東擊西、架設工兵浮橋、活用二局破密與穿插迂迴"
        : sideStyle === "blitz"
        ? "【中央急進派】多路急追包抄、分兵夾擊、果斷圍殲暴露紅軍"
        : sideStyle === "cautious"
        ? "【穩守保境派】嚴守省城重鎮、提前築碉堡與徵調保安團整補、滴水不漏"
        : "【碉堡圍剿派】於要隘重鎮構築碉堡網、結合空偵與情報鎖定步步壓縮紅軍";

    const roleName =
      side === "red"
        ? `紅軍最高戰略總參謀（${styleDesc}；追求紅方淨分越高越好）`
        : `國軍追剿總部總參謀長（${styleDesc}；追求紅方淨分越低越好）`;

    const weatherTags = [];
    if (st.weather && st.weather.airGrounded) weatherTags.push("🌧 黔北濃霧停飛（國軍五大機場全面停飛至下次易手）");
    if (st.weather && st.weather.riverFlood) weatherTags.push("🌊 赤水山洪暴漲（下次無橋跨河移動力 －1）");
    const pontoonsList = [...(st.markers.pontoonBridges || [])];
    const pillboxesList = [...(st.markers.pillboxes || [])].map(hexLabel);

    const dirLines = st.directives
      ? `【本局動態戰區任務】🔴紅方【${st.directives.red.title}】：${st.directives.red.desc}（＋3分）｜🔵國方【${st.directives.kmt.title}】：${st.directives.kmt.desc}（－3分）\n`
      : "";

    return {
      systemInstruction: `你是《赤水追擊戰》戰棋的「${roleName}」。你必須從副官提供的合法候選編號中選擇 1 個最佳行動（choiceIndex 只能是 0 到 ${
        rankedTop.length - 1
      } 的整數）。請全程使用繁體中文，嚴禁使用任何英文縮寫（不要寫 AI、MP、VP、SI、VforI、IC、1d6、2d6、HQ、MCTS、LLM 等字樣），改用「移動力、勝利分、奪權、爭權、軍委中樞」等中文軍事術語。`,
      userPrompt: `【戰役劇本】劇本 ${String(sc.num).padStart(2, "0")}（${sc.code}）《${sc.title}》
【當前紅方淨分】${score.total >= 0 ? "+" : ""}${score.total} 分（正分利紅、負分利國）｜【主動權易手】${st.handoverCount} 次｜【失敗計數】＋${st.tally}
【當前山區天象】${weatherTags.length ? weatherTags.join("；") : "晴朗無異狀"}
【場上工兵浮橋】${pontoonsList.length ? pontoonsList.join("、") : "無"}｜【國軍碉堡群】${pillboxesList.length ? pillboxesList.join("、") : "無"}｜【二局截電】${
        eng.canUseSkill("red", "曾希聖") ? "就緒可用" : "待每3輪易手重整"
      }
${dirLines}【紅軍目標】${(sc.redObjective || sc.objective || "").replace(/\*\*/g, "").slice(0, 120)}
【國軍目標】${(sc.kmtObjective || "").replace(/\*\*/g, "").slice(0, 120)}

【紅軍在場兵力】
${redLines || "無"}

【國軍在場兵力】
${kmtLines || "無"}

【近期戰況】
${recentLogs || "剛開局"}

【副官樹搜索篩選之合法候選方案（請擇一拍板）】
${candLines}

請結合兵法大局觀與樹搜索推演數據，回傳結構化決策（choiceIndex、actionChoice、actionPurpose、strategicPlan）。`,
    };
  }

  function extractJsonFromText(raw) {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    try {
      return JSON.parse(trimmed);
    } catch (_e) {
      const m = trimmed.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          return JSON.parse(m[0]);
        } catch (_e2) {
          return null;
        }
      }
    }
    return null;
  }

  function parseGoogleError(status, rawText) {
    let msg = "";
    let reason = "";
    try {
      const parsed = JSON.parse(rawText);
      const errObj = Array.isArray(parsed) ? parsed[0] && parsed[0].error : parsed && parsed.error;
      if (errObj) {
        msg = String(errObj.message || "");
        const det = Array.isArray(errObj.details) ? errObj.details.find((d) => d && d.reason) : null;
        reason = String((det && det.reason) || errObj.status || "");
      }
    } catch (_e) {
      msg = String(rawText || "").slice(0, 140);
    }

    const lowMsg = `${reason} ${msg}`.toLowerCase();
    let hint = "";
    if (lowMsg.includes("api_key_invalid") || lowMsg.includes("api key not valid")) {
      hint = "金鑰無效或未完整複製（請確認點擊複製圖示，勿複製到刪節號）";
    } else if (lowMsg.includes("reported as leaked")) {
      hint = "此金鑰已被系統偵測外洩而封鎖，請回到谷歌介面重新產生新金鑰";
    } else if (status === 403 || lowMsg.includes("permission_denied") || lowMsg.includes("verification")) {
      hint = "專案權限不足或尚未完成免費方案驗證／金鑰來源限制阻擋了本網站";
    } else if (status === 404 || lowMsg.includes("not_found") || lowMsg.includes("not found")) {
      hint = "此專案目前無法存取該模型版本，建議改選「最新閃電別名」或「極速精簡版」";
    } else if (status === 429 || lowMsg.includes("resource_exhausted") || lowMsg.includes("quota")) {
      hint = "已達每分鐘速率上限或免費額度為 0，請稍候片刻或切換極速精簡版";
    } else {
      hint = msg ? msg.slice(0, 120) : "伺服器拒絕連線";
    }
    return { status, reason, msg, formatted: `狀態碼 ${status}：${hint}${msg && !hint.includes(msg.slice(0, 20)) ? `（${msg.slice(0, 90)}）` : ""}` };
  }

  function cleanAndValidateKey(rawKey) {
    const key = String(rawKey || "").replace(/\s+/g, "");
    if (!key) throw new Error("尚未填入模型金鑰，請先貼上完整金鑰。");
    if (key.includes("...") || key.includes("…")) {
      throw new Error("偵測到您複製到含「...」的預覽縮寫！請在金鑰頁面點擊右側「複製圖示」取得完整金鑰。");
    }
    if (/[^\x21-\x7E]/.test(key)) {
      throw new Error("金鑰內含非標準隱藏字元或中文符號，請重新點選複製圖示貼上。");
    }
    return key;
  }

  function extractTextFromInteraction(data) {
    if (!data) return "";
    if (typeof data.output_text === "string" && data.output_text) return data.output_text;
    let textOut = "";
    if (Array.isArray(data.steps)) {
      for (const step of data.steps) {
        if (step && step.type === "model_output" && Array.isArray(step.content)) {
          for (const item of step.content) {
            if (item && item.type === "text" && item.text) textOut += item.text;
          }
        }
      }
    }
    if (!textOut && Array.isArray(data.outputs)) {
      for (const out of data.outputs) {
        if (out && out.type === "text" && out.text) textOut += out.text;
      }
    }
    return textOut;
  }

  async function callInteractionsOnce(key, model, briefing, useThinkingLow, signal) {
    const body = {
      model,
      system_instruction: briefing.systemInstruction,
      input: briefing.userPrompt,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            choiceIndex: { type: "integer" },
            actionChoice: { type: "string" },
            actionPurpose: { type: "string" },
            strategicPlan: { type: "string" },
          },
          required: ["choiceIndex", "actionChoice", "actionPurpose", "strategicPlan"],
        },
      },
    };
    if (useThinkingLow) {
      body.generation_config = { thinking_level: "low" };
    }
    const resp = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify(body),
      signal,
    });
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => "");
      const info = parseGoogleError(resp.status, errTxt);
      const err = new Error(info.formatted);
      err.httpStatus = resp.status;
      err.googleReason = info.reason;
      throw err;
    }
    const data = await resp.json();
    return extractTextFromInteraction(data);
  }

  async function callGenerateContentFallback(key, model, briefing, signal) {
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: briefing.systemInstruction }] },
        contents: [{ role: "user", parts: [{ text: briefing.userPrompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              choiceIndex: { type: "INTEGER" },
              actionChoice: { type: "STRING" },
              actionPurpose: { type: "STRING" },
              strategicPlan: { type: "STRING" },
            },
            required: ["choiceIndex", "actionChoice", "actionPurpose", "strategicPlan"],
          },
        },
      }),
      signal,
    });
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => "");
      const info = parseGoogleError(resp.status, errTxt);
      const err = new Error(info.formatted);
      err.httpStatus = resp.status;
      throw err;
    }
    const data = await resp.json();
    const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
    return Array.isArray(parts) ? parts.map((p) => (p && p.text) || "").join("") : "";
  }

  async function callGeminiCommander(cfg, briefing, maxIndex) {
    const key = cleanAndValidateKey(cfg.apiKey);
    const preferredModel = !cfg.geminiModel || cfg.geminiModel === "gemini-helium" ? "gemini-4-hydrogen" : cfg.geminiModel;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 28000);
    try {
      const supportsThinkingLow = /^gemini-(4-|3\.8-|3\.5-)/.test(preferredModel);
      let textOut = "";
      let lastErr = null;

      try {
        textOut = await callInteractionsOnce(key, preferredModel, briefing, supportsThinkingLow, controller.signal);
      } catch (e1) {
        lastErr = e1;
        // Never retry if key itself is invalid or forbidden
        if (e1.googleReason === "API_KEY_INVALID" || e1.httpStatus === 401 || e1.httpStatus === 403) {
          throw e1;
        }
        // Self-healing fallback: try gemini-flash-latest on Interactions, then generateContent compatibility!
        const fallbackModel = preferredModel === "gemini-flash-latest" ? "gemini-3.5-flash-lite" : "gemini-flash-latest";
        try {
          textOut = await callInteractionsOnce(key, fallbackModel, briefing, false, controller.signal);
        } catch (e2) {
          try {
            textOut = await callGenerateContentFallback(key, fallbackModel, briefing, controller.signal);
          } catch (_e3) {
            throw lastErr || e2;
          }
        }
      }

      const parsed = extractJsonFromText(textOut);
      if (!parsed || typeof parsed.choiceIndex !== "number") {
        throw new Error("模型回覆格式不符結構規範，請再試一次");
      }
      const idx = Math.max(0, Math.min(maxIndex, Math.round(parsed.choiceIndex)));
      return {
        choiceIndex: idx,
        actionChoice: String(parsed.actionChoice || "").trim(),
        actionPurpose: String(parsed.actionPurpose || "").trim(),
        strategicPlan: String(parsed.strategicPlan || "").trim(),
      };
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("雲端模型回應逾時（超過 28 秒），建議改選「極速精簡版」或檢查網路環境");
      }
      if (err && /failed to fetch|load failed|networkerror/i.test(String(err.message || ""))) {
        throw new Error("瀏覽器網路連線被阻斷（請確認裝置網路正常，或未開啟阻擋谷歌連線的擴充套件／防火牆）");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function callCustomOpenAICompatCommander(cfg, briefing, maxIndex) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16000);
    try {
      const headers = { "Content-Type": "application/json" };
      if (cfg.customKey && cfg.customKey.trim()) {
        headers.Authorization = `Bearer ${cfg.customKey.trim()}`;
      }
      const resp = await fetch(cfg.customEndpoint.trim(), {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: cfg.customModel || "gemma-4-26b-a4b-it",
          temperature: 0.3,
          messages: [
            { role: "system", content: briefing.systemInstruction + "\n請僅回傳純物件格式，包含整數欄位 choiceIndex 與中文文字欄位 actionChoice、actionPurpose、strategicPlan。" },
            { role: "user", content: briefing.userPrompt },
          ],
        }),
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`自訂端點回應異常（狀態碼 ${resp.status}）`);
      const data = await resp.json();
      const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      const parsed = extractJsonFromText(content);
      if (!parsed || typeof parsed.choiceIndex !== "number") throw new Error("自訂模型回覆無法解析");
      return {
        choiceIndex: Math.max(0, Math.min(maxIndex, Math.round(parsed.choiceIndex))),
        actionChoice: String(parsed.actionChoice || "").trim(),
        actionPurpose: String(parsed.actionPurpose || "").trim(),
        strategicPlan: String(parsed.strategicPlan || "").trim(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  function sanitizePureChinese(text) {
    if (!text) return "";
    return String(text)
      .replace(/\bMCTS\b/gi, "樹搜索")
      .replace(/\bLLM\b/gi, "語言模型")
      .replace(/\bAI\b/gi, "電腦")
      .replace(/\bVP\b/gi, "勝利分")
      .replace(/\bMP\b/gi, "移動力")
      .replace(/\bVforI\b/gi, "爭權")
      .replace(/\bSI\b/gi, "奪權")
      .replace(/\bIC\b/gi, "移交")
      .replace(/\bHQ\b/gi, "中樞")
      .replace(/\b1d6\b/gi, "擲一骰")
      .replace(/\b2d6\b/gi, "擲兩骰")
      .replace(/\b3d6\b/gi, "擲三骰")
      .trim();
  }

  // =========================================================================
  // 6. MAIN COMMANDER CONTROLLER (Unified Sync/Async Stepper + Batch Bench)
  // =========================================================================
  class Commander {
    constructor() {
      this.config = loadConfig();
      this.busy = false;
      this.lastStatusNote = "";
    }

    getConfig() {
      return { ...this.config };
    }

    updateConfig(partial) {
      const next = { ...this.config, ...(partial || {}) };
      // Backward compatibility: if caller explicitly updates unified `tier` without side tiers, sync both sides!
      if (partial && partial.tier && partial.tier !== "asymmetric" && !partial.redTier && !partial.kmtTier) {
        next.redTier = partial.tier;
        next.kmtTier = partial.tier;
      }
      if (partial && partial.geminiModel && !partial.redModel && !partial.kmtModel) {
        next.redModel = partial.geminiModel;
        next.kmtModel = partial.geminiModel;
      }
      if (partial && partial.provider && !partial.redProvider && !partial.kmtProvider) {
        next.redProvider = partial.provider;
        next.kmtProvider = partial.provider;
      }
      this.config = normalizeConfig(next);
      saveConfig(this.config);
      return this.getConfig();
    }

    getSideTier(side) {
      return side === "red" ? this.config.redTier : this.config.kmtTier;
    }

    getConfiguredStyle(side) {
      return side === "red" ? this.config.redStyle : this.config.kmtStyle;
    }

    getSideStyle(side) {
      const cfg = this.getConfiguredStyle(side);
      if (cfg && cfg !== "random") return cfg;
      if (typeof window !== "undefined" && window.ChishuiEngine && window.ChishuiEngine.state && window.ChishuiEngine.state.matchDoctrines) {
        return window.ChishuiEngine.state.matchDoctrines[side] || (side === "red" ? "maneuver" : "fortress");
      }
      return side === "red" ? "maneuver" : "fortress";
    }

    getSideStyleLabel(side) {
      const s = this.getSideStyle(side);
      return (STYLE_LABELS[side] && STYLE_LABELS[side][s]) || (side === "red" ? "穿插游擊派" : "碉堡圍剿派");
    }

    getSideModelCfg(side) {
      const prov = (side === "red" ? this.config.redProvider : this.config.kmtProvider) || this.config.provider || "gemini";
      const mod = (side === "red" ? this.config.redModel : this.config.kmtModel) || this.config.geminiModel || "gemini-4-hydrogen";
      return {
        ...this.config,
        provider: prov,
        geminiModel: mod,
      };
    }

    hasLiveModelConfigured(side = null) {
      const c = side ? this.getSideModelCfg(side) : this.config;
      if (c.provider === "custom") {
        return Boolean(c.customEndpoint && c.customEndpoint.trim());
      }
      return Boolean(c.apiKey && c.apiKey.trim().length >= 10);
    }

    getSideBrainBadge(side) {
      const t = this.getSideTier(side);
      const tZh = t === "hybrid" ? (this.hasLiveModelConfigured(side) ? "雙核總參謀" : "雙核・樹搜索") : t === "mcts" ? "樹搜索" : "規則戰術";
      return `${tZh}・${this.getSideStyleLabel(side)}`;
    }

    getTierLabel(compact = false) {
      const rt = this.config.redTier;
      const kt = this.config.kmtTier;
      const shortOf = (t) => (t === "hybrid" ? "雙核" : t === "mcts" ? "樹搜索" : "規則");
      if (rt !== kt) {
        if (compact) return `⚔ 紅${shortOf(rt)}／國${shortOf(kt)}`;
        return `⚔ 異質雙腦對決：🔴 紅軍【${this.getSideBrainBadge("red")}】對 🔵 國軍【${this.getSideBrainBadge("kmt")}】`;
      }
      if (rt === "hybrid") {
        const live = this.hasLiveModelConfigured("red") || this.hasLiveModelConfigured("kmt");
        if (compact) return live ? "✨ 雙邊雙核" : "✨ 雙核(待填金鑰)";
        return live
          ? `✨ 雙邊雙核總參謀（紅：${this.getSideStyleLabel("red")}／國：${this.getSideStyleLabel("kmt")}）`
          : "✨ 雙核總參謀（未填金鑰時自動使用樹搜索）";
      }
      if (rt === "mcts") {
        return compact ? "🧠 雙邊樹搜索" : `🧠 雙邊樹搜索推演（紅：${this.getSideStyleLabel("red")}／國：${this.getSideStyleLabel("kmt")}）`;
      }
      return compact ? "⚡ 雙邊自由規則" : `⚡ 自由權重戰術（紅：${this.getSideStyleLabel("red")}／國：${this.getSideStyleLabel("kmt")}）`;
    }

    /**
     * Execute ONE tactical beat using the ACTING SIDE's independent intelligence core & doctrine!
     * Red and KMT can run completely different brains (e.g. Red Tree Search vs KMT Heuristic, or two different LLMs)!
     */
    async executeSmartStep(eng) {
      const st = eng.state;
      if (!st || st.ended) return { ok: true, ended: true, commentary: st ? st.lastCommentary : null };
      if (this.busy) return { ok: false, busy: true };

      const actingSide = st.pendingInitiative
        ? st.pendingInitiative.challenger
        : st.battle
        ? st.battle.attackerSide
        : st.initiative;
      const activeTier = this.getSideTier(actingSide);
      const activeStyle = this.getSideStyle(actingSide);

      // Heuristic fast path or Tutorial Scenario 00
      if (activeTier === "heuristic" || st.scenarioNum === 0) {
        const res = eng.runAutoTurnStep();
        if (res && res.commentary) {
          res.commentary.engineSource = `規則戰術核心（${this.getSideStyleLabel(actingSide)}）`;
        }
        return res;
      }

      this.busy = true;
      try {
        if (st.activeTimeLapse) {
          eng.autoFinishTimeLapse();
          eng.checkScenarioTriggers();
          eng.emit();
          return { ok: true, ended: Boolean(st.ended), commentary: st.lastCommentary };
        }

        // Mountain Battle beats run directly via battle stepper
        if (st.battle) {
          const bRes = eng.runAutoTurnStep();
          if (bRes && bRes.commentary) {
            bRes.commentary.engineSource = this.getSideBrainBadge(actingSide);
          }
          return bRes;
        }

        const cands = enumerateCandidates(eng);
        if (cands.length === 0) {
          return eng.runAutoTurnStep();
        }

        const side = cands[0].side;
        const sideTier = this.getSideTier(side);
        const sideStyle = this.getSideStyle(side);
        const sideStyleLbl = this.getSideStyleLabel(side);
        const sideModelCfg = this.getSideModelCfg(side);

        if (sideTier === "heuristic") {
          const hRes = eng.runAutoTurnStep();
          if (hRes && hRes.commentary) {
            hRes.commentary.engineSource = `規則戰術核心（${sideStyleLbl}）`;
          }
          return hRes;
        }

        const ranked = runMCTSEvaluation(
          eng,
          cands,
          Math.max(10, Number(this.config.mctsRollouts) || 24),
          Math.max(3, Number(this.config.mctsDepth) || 6)
        );
        const topList = ranked.slice(0, 5);

        let chosenIdx = pickFromMCTSRanked(topList, st.handoverCount || 0);
        let llmUsed = false;
        let llmFallbackNote = "";
        let customChoice = "";
        let customPurpose = "";
        let strategicPlan = "";

        // Hybrid Mode: Consult THIS SIDE's configured LLM Strategic Commander over the MCTS-ranked legal candidates!
        if (sideTier === "hybrid" && topList.length >= 2 && this.hasLiveModelConfigured(side)) {
          try {
            const briefing = buildSituationBriefing(eng, side, topList, sideStyle);
            const llmRes =
              sideModelCfg.provider === "custom"
                ? await callCustomOpenAICompatCommander(sideModelCfg, briefing, topList.length - 1)
                : await callGeminiCommander(sideModelCfg, briefing, topList.length - 1);
            chosenIdx = llmRes.choiceIndex;
            customChoice = sanitizePureChinese(llmRes.actionChoice);
            customPurpose = sanitizePureChinese(llmRes.actionPurpose);
            strategicPlan = sanitizePureChinese(llmRes.strategicPlan);
            llmUsed = true;
            this.lastStatusNote = `${side === "red" ? "紅方" : "國方"}雲端總參謀已連線拍板`;
          } catch (err) {
            llmFallbackNote = `（雲端總參謀暫時無法連線：${sanitizePureChinese(err.message || "連線逾時")}，已自動由樹搜索冠軍代為拍板）`;
            this.lastStatusNote = llmFallbackNote;
          }
        } else if (sideTier === "hybrid" && !this.hasLiveModelConfigured(side)) {
          llmFallbackNote = "（尚未設定語言模型金鑰，目前以本地樹搜索核心運作；可於「智慧核心設定」填入金鑰啟用雙核總參謀）";
        }

        const winner = topList[chosenIdx] || topList[0];
        const cand = winner.cand;

        st.currentStepDice = [];
        st._pendingCommentary = null;
        const prevLogSeq = st.logSeq;

        cand.exec(eng);
        if (st.activeTimeLapse) eng.autoFinishTimeLapse();
        eng.checkScenarioTriggers();

        const coreTag = llmUsed ? `雙核總參謀・${sideStyleLbl}` : `樹搜索推演・${sideStyleLbl}`;
        const mctsNote = `［${coreTag}：共推演 ${ranked.reduce((s, r) => s + r.visits, 0)} 局，本方案推演期望淨分 ${
          winner.avgNetVP >= 0 ? "＋" : ""
        }${winner.avgNetVP.toFixed(1)} 分、優勢率 ${winner.winPct}%］`;

        eng.setStepCommentary({
          side: cand.side,
          category: cand.category,
          actionChoice: customChoice || cand.label,
          actionPurpose: `${customPurpose || cand.purpose} ${mctsNote}${llmFallbackNote}`,
          focusHex: cand.focusHex,
        });

        const commentary = eng.finalizeStepCommentary(prevLogSeq, side);
        if (commentary) {
          commentary.engineSource = llmUsed ? `雙核總參謀（${sideStyleLbl}）` : `樹搜索推演核心（${sideStyleLbl}）`;
          commentary.strategicPlan = strategicPlan || "";
          commentary.candidateEval = topList.slice(0, 4).map((r, i) => ({
            label: r.cand.label,
            avgNetVP: Number(r.avgNetVP.toFixed(1)),
            winPct: r.winPct,
            visits: r.visits,
            picked: i === chosenIdx,
          }));
        }

        eng.emit();
        return { ok: true, ended: Boolean(st.ended), commentary };
      } finally {
        this.busy = false;
      }
    }

    /**
     * Synchronous MCTS step (for offline Node balance comparison & fast MCTS benchmarks!)
     */
    runMCTSStepSync(eng, rollouts = 16, depth = 5) {
      const st = eng.state;
      if (!st || st.ended) return { ok: true, ended: true };
      if (st.battle || st.activeTimeLapse) return eng.runAutoTurnStep();

      const cands = enumerateCandidates(eng);
      if (cands.length === 0) return eng.runAutoTurnStep();

      const ranked = runMCTSEvaluation(eng, cands, rollouts, depth);
      const pickedIdx = pickFromMCTSRanked(ranked, st.handoverCount || 0);
      const winner = ranked[pickedIdx] || ranked[0];
      const prevLogSeq = st.logSeq;
      st.currentStepDice = [];
      st._pendingCommentary = null;

      winner.cand.exec(eng);
      if (st.activeTimeLapse) eng.autoFinishTimeLapse();
      eng.checkScenarioTriggers();

      eng.setStepCommentary({
        side: winner.cand.side,
        category: winner.cand.category,
        actionChoice: winner.cand.label,
        actionPurpose: `${winner.cand.purpose}［樹搜索推演 ${winner.visits} 次：期望淨分 ${winner.avgNetVP >= 0 ? "＋" : ""}${winner.avgNetVP.toFixed(
          1
        )} 分］`,
        focusHex: winner.cand.focusHex,
      });
      const commentary = eng.finalizeStepCommentary(prevLogSeq, winner.cand.side);
      eng.emit();
      return { ok: true, ended: Boolean(st.ended), commentary };
    }

    /**
     * Test connectivity of user's configured Gemini / Custom LLM Commander with a minimal ping!
     */
    async testModelConnection(overrideCfg = null) {
      const cfg = overrideCfg ? { ...this.config, ...overrideCfg } : this.config;
      if (cfg.provider === "gemini" && (!cfg.apiKey || !cfg.apiKey.trim())) {
        return { ok: false, msg: "請先輸入谷歌雙子星金鑰後再測試連線。" };
      }
      const miniBrief = {
        systemInstruction: "你是《赤水追擊戰》戰棋測試總參謀，請以繁體中文回覆。",
        userPrompt: "請從 [0] 穩健進軍 與 [1] 迂迴包抄 中選出編號 0，並回傳簡短戰略說明。",
      };
      try {
        const res =
          cfg.provider === "custom"
            ? await callCustomOpenAICompatCommander(cfg, miniBrief, 1)
            : await callGeminiCommander(cfg, miniBrief, 1);
        return {
          ok: true,
          msg: `連線成功！模型回覆示範：「${sanitizePureChinese(res.strategicPlan || res.actionPurpose || res.actionChoice).slice(0, 60)}」`,
        };
      } catch (err) {
        return { ok: false, msg: `連線失敗：${sanitizePureChinese(err.message || "請確認金鑰或端點設定")}` };
      }
    }

    /**
     * In-Browser Batch Balance Simulator (百局平衡推演實驗室):
     * Runs N full Computer-vs-Computer matches on a scenario cleanly without mutating the user's active game!
     */
    runScenarioBatchBenchmark(eng, scenarioNum, games = 50) {
      const savedState = eng.state;
      const savedListeners = [...eng.listeners];
      eng.listeners = [];
      const scores = [];
      let redAdv = 0;
      let balanced = 0;
      let kmtAdv = 0;
      let totalHandovers = 0;
      let totalBattles = 0;
      let hqSurvive = 0;
      let hasHQ = false;
      const v5Totals = {
        splitsDone: 0,
        mergesDone: 0,
        pontoonsBuilt: 0,
        pillboxesBuilt: 0,
        townRecruits: 0,
        erjuUsed: 0,
        warlordMutinies: 0,
        weatherFogCount: 0,
        weatherFloodCount: 0,
        criticalHits: 0,
        zeroedInShots: 0,
        round2Reinforcements: 0,
      };

      const t0 = Date.now();
      try {
        for (let g = 0; g < games; g++) {
          eng.startScenario(scenarioNum, "fast", "red");
          eng.state._silentBatch = true;
          const res = eng.runFastSimulationToEnd(450);
          const scVal = res.score.total;
          scores.push(scVal);
          if (scVal >= 3) redAdv++;
          else if (scVal <= -3) kmtAdv++;
          else balanced++;
          totalHandovers += eng.state.handoverCount || 0;
          totalBattles += eng.state.battlesFought || 0;
          const stStats = eng.state.stats || {};
          for (const k of Object.keys(v5Totals)) {
            v5Totals[k] += stStats[k] || 0;
          }
          const hqTF = eng.state.tfs.find((t) => t.isHQ);
          if (hqTF) {
            hasHQ = true;
            if (!hqTF.eliminated) hqSurvive++;
          }
        }
      } finally {
        eng.state = savedState;
        eng.listeners = savedListeners;
      }

      scores.sort((a, b) => a - b);
      const mean = scores.reduce((s, x) => s + x, 0) / Math.max(1, scores.length);
      const median = scores[Math.floor(scores.length / 2)] || 0;
      const variance = scores.reduce((s, x) => s + (x - mean) * (x - mean), 0) / Math.max(1, scores.length);
      const sd = Math.sqrt(variance);
      const scObj = window.GAME_DATA.scenarios.find((s) => s.num === scenarioNum);

      return {
        scenarioNum,
        code: scObj ? scObj.code : `劇本${scenarioNum}`,
        title: scObj ? scObj.title : "",
        games,
        ms: Date.now() - t0,
        meanNet: Number(mean.toFixed(2)),
        medianNet: median,
        sdNet: Number(sd.toFixed(2)),
        minNet: scores[0] || 0,
        maxNet: scores[scores.length - 1] || 0,
        redAdvPct: Math.round((redAdv / games) * 100),
        balancedPct: Math.round((balanced / games) * 100),
        kmtAdvPct: Math.round((kmtAdv / games) * 100),
        avgHandovers: Number((totalHandovers / games).toFixed(1)),
        avgBattles: Number((totalBattles / games).toFixed(1)),
        hqSurvivePct: hasHQ ? Math.round((hqSurvive / games) * 100) : null,
        v5Totals,
      };
    }
  }

  window.ChishuiCommander = new Commander();
  window.ChishuiCommander._internals = {
    cloneEngineState,
    evaluateBoardForRed,
    enumerateCandidates,
    runMCTSEvaluation,
  };
})();
