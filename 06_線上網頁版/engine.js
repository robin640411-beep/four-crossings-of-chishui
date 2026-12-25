// -*- coding: utf-8 -*-
/**
 * 《四渡赤水》線上戰棋核心規則引擎 (ChishuiEngine v2.5)
 * 100% 忠實實作：
 *  - 四色 25×5mm 行軍軌跡木條（每支縱隊上限 15 根）＋ 四色 Ø12mm 木製圓柱（收束點，算 0 段）
 *  - 22 位歷史將領算子（含一次性特技）＋ 10mm 兵力木塊公式：陸地 MP = max(2, 7 - N)，扎西整編後紅木條 +1 MP
 *  - 高度移動消耗：平地／下山／公路上山／黑木條游擊上山 = 1 MP；無公路上山 = 2 MP
 *  - 跨河擲骰制（無天氣・無事件卡）：跨河鋪設軌跡與收攏橫跨河流之舊岸木條皆改擲 1d6（1-2塊+1 / 3-4塊±0 / 5+塊-1，保底 1 MP）
 *  - 主動權與「主動權失敗計數」（奪取主動權 2d6+計數+迴避≥9 ／ 爭奪主動權雙方1d6比大；失敗計數+1，易手歸0）
 *  - 五大行動檢表（搜索包抄、圍殲伏擊、空襲轟炸、游擊伏擊、行動中斷表）＋ 三區山地野戰板
 *  - 全 12 個非時序單人劇本（含 #06、#11 換邊扮演國方）專屬行動表 AI、未辨識縱隊迷霧與五階《戰後簡報表》
 */
(function () {
  "use strict";

  const DATA = window.GAME_DATA;
  const HEXES = DATA.hexes;
  const IMPASSABLE = new Set(DATA.impassable);
  const FERRIES = DATA.ferries;
  const HIGHWAYS = new Set(DATA.highways);
  const LEADERS = DATA.leaders;

  function edgeKey(a, b) {
    return a < b ? `${a}-${b}` : `${b}-${a}`;
  }

  function d6() {
    return Math.floor(Math.random() * 6) + 1;
  }

  function roll2d6() {
    const a = d6(), b = d6();
    return { a, b, sum: a + b };
  }

  function roll3d6Pick(mode) {
    const arr = [d6(), d6(), d6()].sort((x, y) => x - y);
    const sum = mode === "high2" ? arr[1] + arr[2] : arr[0] + arr[1];
    return { dice: arr, sum };
  }

  function hexLabel(hid) {
    const h = HEXES[hid];
    if (!h) return hid;
    return h.name ? `${hid} ${h.name}` : `${hid}(L${h.lv})`;
  }

  // BFS hex distance (ignoring impassable rivers so distances reflect operational reach)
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
        if (state && state.markers.burnedFerries.has(ek)) continue;
        if (state && FERRIES[ek] && FERRIES[ek].breakout) {
          // Red needs BOATS on breakout ferry unless crossing already open
          if (avoidIntelForSide === "red" && !state.markers.boats.has(ek)) continue;
        }
        if (avoidIntelForSide && state && nb !== goalId) {
          // Avoid enemy station hexes if possible
          const opp = avoidIntelForSide === "red" ? "kmt" : "red";
          const hasEnemyStation = state.tfs.some(
            (t) => !t.offmap && !t.completed && !t.eliminated && t.side === opp && t.hexes.length === 1 && t.hexes[0] === nb
          );
          if (hasEnemyStation) continue;
        }
        if (nb === goalId) return { dist: path.length, path: [...path, nb] };
        seen.add(nb);
        q.push([...path, nb]);
      }
    }
    // Fallback without avoidIntel constraint
    if (avoidIntelForSide) return bfsDistance(startId, goalId, null, state);
    return { dist: 99, path: [startId] };
  }

  // =====================================================================
  // CORE ENGINE CLASS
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
      for (const fn of this.listeners) fn(this.state);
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
      if (this.state.logs.length > 160) this.state.logs.length = 160;
    }

    startScenario(num, mode = "solitaire") {
      const sc = DATA.scenarios.find((s) => s.num === Number(num)) || DATA.scenarios[0];
      const st = sc.structured;
      const tfs = JSON.parse(JSON.stringify(st.tfs)).map((t) => ({
        ...t,
        contactHex: null,
        intelHexes: Array.isArray(t.intelHexes) ? [...t.intelHexes] : [],
        riverDebuff: 0,
      }));

      const leaderUses = {};
      for (const [k, v] of Object.entries(LEADERS)) {
        leaderUses[k] = v.uses;
      }
      // Scenario 5 special lock: Mao & Zhou locked until New Trio unlocked
      if (sc.num === 5) {
        leaderUses["毛澤東"] = 0;
        leaderUses["周恩來"] = 0;
      }

      this.state = {
        scenarioNum: sc.num,
        scenario: sc,
        mode, // 'solitaire' | 'hotseat'
        playerSide: st.playerSide,
        enemySide: st.enemySide,
        initiative: st.initialInitiative,
        tally: st.initialTally,
        zhaxiDone: Boolean(st.zhaxiDone),
        chuanCipherBroken: sc.num !== 7,
        handoverCount: 0,
        actionCount: 0,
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
          linFree6MP: false,
        },
        markers: {
          rv: new Set(st.rvHexes || []),
          rvInitialCount: (st.rvHexes || []).length,
          rvRemovedCount: 0,
          militia: new Set(st.militiaHexes || []),
          boats: new Set(),
          burnedFerries: new Set((st.brokenFerries || []).map((p) => edgeKey(p[0], p[1]))),
          kmtFortFerries: new Set(),
          tempAirbases: new Set(),
        },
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
        },
        pendingInitiative: null, // { type: 'SI' | 'VforI', challenger: 'red'|'kmt', reason: '' }
        battle: null, // Active 3-zone BattleSession object
        marchDraft: null, // Active step-by-step trajectory laying state
        ended: false,
        endReason: "",
        logSeq: 0,
        logs: [],
      };

      this.log(
        "開局",
        st.playerSide,
        `載入 <b>劇本 ${String(sc.num).padStart(2, "0")}（${sc.code}）《${sc.title}》</b>｜操控陣營：<b>${
          st.playerSide === "red" ? "紅方" : "國方"
        }</b>｜主動權失敗計數：<b>${st.initialTally}</b>`
      );
      this.emit();
      return this.state;
    }

    // -----------------------------------------------------------------
    // FORMULAS: STICKS, CYLINDER (收束點), 10mm CUBE MP & STEP COST
    // -----------------------------------------------------------------
    isStation(tf) {
      return tf.hexes.length === 1;
    }

    getStickCount(tf) {
      return tf.hexes.length <= 1 ? 0 : tf.hexes.length;
    }

    getEffectiveCubes(tf) {
      if (tf.unidentified) return tf.side === "red" ? 3 : 4;
      return tf.cubes + (tf.hasBaggage ? 2 : 0);
    }

    getLandMP(tf) {
      if (tf.unidentified) return tf.side === "red" ? 4 : 3;
      const eff = this.getEffectiveCubes(tf);
      let mp = Math.max(2, 7 - eff);
      if (this.state.zhaxiDone && tf.stick === "red" && !tf.hasBaggage && eff <= 5) {
        mp += 1;
      }
      return mp;
    }

    getRiverMod(tf, crossingHex = null) {
      if (tf.unidentified) return tf.side === "red" ? 1 : 0;
      const eff = this.getEffectiveCubes(tf);
      let mod = eff <= 2 ? 1 : eff >= 5 ? -1 : 0;
      if (tf.riverDebuff) mod += tf.riverDebuff;
      // Scenario 7: Dong Zhentang co-located bridge cover at Chishui ferries (+1)
      if (this.state.scenarioNum === 7 && tf.side === "red" && crossingHex) {
        const hasDong = this.state.tfs.some(
          (o) => !o.offmap && !o.eliminated && o.leaders.includes("董振堂") && o.hexes.includes(crossingHex)
        );
        if (hasDong) mod += 1;
      }
      return mod;
    }

    getTacticalVal(tf) {
      if (tf.unidentified) return 1;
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

    checkStepLegality(tf, fromHex, toHex) {
      const hFrom = HEXES[fromHex];
      const hTo = HEXES[toHex];
      if (!hFrom || !hTo || !hFrom.nb.includes(toHex)) {
        return { ok: false, reason: "非相鄰六角格" };
      }
      const ek = edgeKey(fromHex, toHex);
      if (IMPASSABLE.has(ek)) {
        return { ok: false, reason: "無渡口之湍急河段嚴禁跨越" };
      }
      if (this.state.markers.burnedFerries.has(ek)) {
        return { ok: false, reason: "此處浮橋／渡船已遭焚毀斷絕" };
      }
      const ferry = FERRIES[ek] || null;
      if (ferry && ferry.breakout && tf.side === "red" && !this.state.markers.boats.has(ek)) {
        return {
          ok: false,
          reason: `★${ferry.name}預設封江無船！須先於渡口收束點執行「整編 → 奪取渡船」（或發動陳賡特技）放置「已奪渡船」標記`,
        };
      }
      return { ok: true, ferry, ek };
    }

    getStepCost(tf, fromHex, toHex, freeGuerrillaGuide = false) {
      const hFrom = HEXES[fromHex];
      const hTo = HEXES[toHex];
      const ek = edgeKey(fromHex, toHex);
      if (hTo.lv > hFrom.lv) {
        if (HIGHWAYS.has(ek) || tf.stick === "black" || freeGuerrillaGuide) return 1;
        return 2;
      }
      return 1;
    }

    isRiverSpanning(tf) {
      for (let i = 0; i < tf.hexes.length - 1; i++) {
        if (FERRIES[edgeKey(tf.hexes[i], tf.hexes[i + 1])]) return true;
      }
      return false;
    }

    // -----------------------------------------------------------------
    // INTERACTIVE TRAJECTORY LAYING (行軍佈勢)
    // -----------------------------------------------------------------
    beginMarch(tfId) {
      const tf = this.getTF(tfId);
      if (!tf || tf.offmap || tf.eliminated || tf.completed) return { ok: false, msg: "此縱隊無法行動" };
      if (tf.hexes.length >= 15) {
        return { ok: false, msg: "此縱隊已達 15 根木條上限！請先執行「休整收攏」收回舊端木條。" };
      }
      const startHex = tf.hexes[tf.hexes.length - 1];
      // Scenario 8 Wumeng Guerrilla Guide check
      const hasGuide =
        this.state.scenarioNum === 8 &&
        tf.stick === "red" &&
        this.state.tfs.some((g) => !g.offmap && !g.eliminated && g.stick === "black" && g.hexes.includes(startHex));

      this.state.marchDraft = {
        tfId,
        origHexes: [...tf.hexes],
        origIntel: [...tf.intelHexes],
        mpLeft: this.getLandMP(tf),
        mode: "land", // switches to 'river' upon rolling river die
        crossedRiver: false,
        guideAvail: hasGuide,
        stepsAdded: 0,
      };
      this.emit();
      return { ok: true };
    }

    rollRiverForDraft(useLinBiao = false, useZhuDe = false) {
      const draft = this.state.marchDraft;
      if (!draft) return null;
      const tf = this.getTF(draft.tfId);
      const curHex = tf.hexes[tf.hexes.length - 1];
      const mod = this.getRiverMod(tf, curHex);
      let die = d6();
      if (this.state.scenarioNum === 0 && tf.side === "red") {
        die = Math.max(4, die); // Tutorial safeguard: ensure smooth first river crossing + uphill lesson!
      }
      let note = "";
      if (useLinBiao && tf.leaders.includes("林彪") && this.state.leaderUses["林彪"] > 0) {
        this.state.leaderUses["林彪"]--;
        draft.mpLeft = 6;
        draft.mode = "river";
        tf.riverDebuff = 0;
        this.log("特技", tf.side, `<b>林彪【神速先鋒】</b>發動！${tf.name}本次跨河免擲骰直取 <b>6 MP</b>！`);
        this.emit();
        return { die: 6, mod: 0, mp: 6 };
      }
      if (useZhuDe && this.canUseSkill(tf.side, "朱德")) {
        this.state.leaderUses["朱德"]--;
        die = 6;
        note = "（朱德特技改骰為 6！）";
      }
      const mp = Math.max(1, die + mod);
      tf.riverDebuff = 0;
      draft.mpLeft = draft.stepsAdded > 0 ? Math.min(draft.mpLeft + 1, mp) : mp;
      draft.mode = "river";
      this.log(
        "渡河擲骰",
        tf.side,
        `<b>${tf.name}</b> 於 ${hexLabel(curHex)} 準備跨河：擲 1d6 = <b>${die}</b> ${note}（規模修正 ${
          mod >= 0 ? "+" + mod : mod
        }）→ 獲得渡河移動力 <b>${draft.mpLeft} MP</b>`
      );
      this.emit();
      return { die, mod, mp: draft.mpLeft };
    }

    stepMarch(toHex) {
      const draft = this.state.marchDraft;
      if (!draft) return { ok: false, msg: "尚未開始行軍佈勢" };
      const tf = this.getTF(draft.tfId);
      if (tf.hexes.length >= 15) {
        return { ok: false, msg: "已達每支縱隊 15 根木條上限！" };
      }
      const fromHex = tf.hexes[tf.hexes.length - 1];
      const leg = this.checkStepLegality(tf, fromHex, toHex);
      if (!leg.ok) return { ok: false, msg: leg.reason };

      // Prevent immediate 180-degree backtrack onto previous stick
      if (tf.hexes.length >= 2 && tf.hexes[tf.hexes.length - 2] === toHex) {
        return { ok: false, msg: "不可直接折返上一根剛鋪設的木條格" };
      }

      // If this edge is a ferry and we haven't rolled river MP yet, prompt river roll!
      if (leg.ferry && draft.mode !== "river") {
        return { ok: false, needRiverRoll: true, ferry: leg.ferry };
      }

      const useGuide = draft.guideAvail && HEXES[toHex].lv > HEXES[fromHex].lv && !HIGHWAYS.has(leg.ek);
      const cost = this.getStepCost(tf, fromHex, toHex, useGuide);

      if (draft.mpLeft < cost) {
        // Overland minimum 1-hex advance guarantee if 0 steps taken and NOT crossing a river
        if (!leg.ferry && draft.mode === "land" && draft.stepsAdded === 0 && draft.mpLeft >= 1) {
          // permitted minimum 1 step overland
        } else if (leg.ferry) {
          this.log(
            "半渡受阻",
            tf.side,
            `<b>${tf.name}</b> 跨越 <b>${leg.ferry.name}</b> 對岸為無公路陡坡（需 ${cost} MP，當前僅 ${draft.mpLeft} MP）→ <b>渡河受阻停於原岸！</b>`
          );
          draft.mpLeft = 0;
          this.emit();
          return { ok: false, stalled: true, msg: `對岸上山需 ${cost} MP，渡河骰點不足（半渡受阻）！` };
        } else {
          return { ok: false, msg: `剩餘移動力不足（進入 ${hexLabel(toHex)} 需 ${cost} MP，剩餘 ${draft.mpLeft} MP）` };
        }
      }

      if (useGuide) draft.guideAvail = false;
      draft.mpLeft = Math.max(0, draft.mpLeft - cost);
      draft.stepsAdded += 1;
      if (leg.ferry) draft.crossedRiver = true;
      tf.hexes.push(toHex);

      // Check automatic INTEL triggers: entering enemy Station hex, militia hex, or ferry guarded by enemy/militia
      const opp = tf.side === "red" ? "kmt" : "red";
      const enemyStationHere = this.state.tfs.some(
        (e) => !e.offmap && !e.eliminated && !e.completed && e.side === opp && e.hexes.length === 1 && e.hexes[0] === toHex
      );
      const militiaHere = tf.side === "red" && this.state.markers.militia.has(toHex);
      const ferryGuarded =
        leg.ferry &&
        ((tf.side === "red" && (this.state.markers.militia.has(fromHex) || this.state.markers.militia.has(toHex))) ||
          enemyStationHere);

      if ((enemyStationHere || militiaHere || ferryGuarded) && !tf.intelHexes.includes(toHex)) {
        tf.intelHexes.push(toHex);
        this.log("情報觸發", opp, `<b>${tf.name}</b> 踏入警戒區 ${hexLabel(toHex)}，該段軌跡自動附著 <b>「情報」</b> 標記！`);
      }

      // Scenario 8 Zhaotong 0808 militia encounter check
      if (this.state.scenarioNum === 8 && tf.side === "red" && toHex === "0808" && this.state.markers.militia.has("0808")) {
        this.state.markers.militia.delete("0808");
        const modZ = tf.stick === "black" || tf.leaders.includes("陳賡") ? -2 : 0;
        const rz = Math.max(1, d6() + modZ);
        if (rz <= 2) {
          this.log("昭通開路", "red", `昭通城防閉門不出（擲骰 ${rz}），直接清除民團封鎖！`);
        } else if (rz <= 4) {
          if (!tf.intelHexes.includes("0808")) tf.intelHexes.push("0808");
          this.log("昭通襲擾", "kmt", `滇東北保安團冷槍襲擾（擲骰 ${rz}），清除民團但附著「情報」！`);
        } else {
          const hurt = d6() >= 5;
          if (hurt) this.loseCubes(tf, 1, "昭通彝漢團練阻擊");
          else tf.contactHex = "0808";
        }
      }

      this.emit();
      return { ok: true, mpLeft: draft.mpLeft };
    }

    cancelMarch() {
      const draft = this.state.marchDraft;
      if (!draft) return;
      const tf = this.getTF(draft.tfId);
      if (tf) {
        tf.hexes = [...draft.origHexes];
        tf.intelHexes = [...draft.origIntel];
      }
      this.state.marchDraft = null;
      this.emit();
    }

    commitMarch() {
      const draft = this.state.marchDraft;
      if (!draft) return { ok: false };
      const tf = this.getTF(draft.tfId);
      if (draft.stepsAdded === 0 && draft.mode === "land") {
        this.cancelMarch();
        return { ok: false, msg: "未移動任何格子，已取消行軍" };
      }
      this.state.marchDraft = null;
      this.state.actionCount++;
      const head = tf.hexes[tf.hexes.length - 1];
      this.log(
        "行軍佈勢",
        tf.side,
        `<b>${tf.name}</b> 鋪設木條推進至 <b>${hexLabel(head)}</b>（當前場上共 <b>${this.getStickCount(tf)} / 15</b> 根木條），<b>保留主動權</b>。`
      );
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // TIME LAPSE / TRAJECTORY CONTRACTION (減少軌跡 & 跨河擲骰收舊岸)
    // -----------------------------------------------------------------
    contractTrajectory(tf, reasonLabel = "減少軌跡") {
      if (!tf || tf.offmap || tf.eliminated || tf.completed) return { removed: 0 };
      if (tf.hexes.length <= 1) {
        return { removed: 0, msg: `${tf.name} 已處於收束點（圓柱）狀態。` };
      }

      const spanning = this.isRiverSpanning(tf);
      let budget = 0;
      let rollDesc = "";
      if (spanning) {
        const mod = this.getRiverMod(tf, tf.hexes[0]);
        let die = d6();
        if (this.state.activeBuffs.dieTo6 && tf.side === this.state.playerSide) {
          die = 6;
          this.state.activeBuffs.dieTo6 = false;
        }
        budget = Math.max(1, die + mod);
        tf.riverDebuff = 0;
        rollDesc = `【跨河收尾擲 1d6=${die}${mod >= 0 ? "+" + mod : mod} → ${budget} MP】`;
      } else {
        budget = this.getLandMP(tf);
        rollDesc = `【同岸公式 ${budget} MP】`;
      }

      // Intel contraction cap check: if removing would eliminate the LAST intel marker on tf
      const maxIfLosingLastIntel = this.getEffectiveCubes(tf) >= 4 ? 1 : 2;
      let removed = 0;
      let crossedFerryCleared = false;

      while (tf.hexes.length > 1 && budget > 0) {
        const hOld = tf.hexes[0];
        const hNext = tf.hexes[1];
        const ek = edgeKey(hOld, hNext);
        const isFerryEdge = Boolean(FERRIES[ek]);
        const cost = this.getStepCost(tf, hOld, hNext, false);

        // Intel cap check
        if (tf.intelHexes.includes(hOld) && tf.intelHexes.length === 1 && removed >= maxIfLosingLastIntel) {
          break;
        }

        if (budget < cost) {
          // Overland 1-stick minimum contraction guarantee if 0 removed so far and not blocked on uphill ferry
          if (!spanning && removed === 0) {
            budget = 0;
          } else {
            break;
          }
        } else {
          budget -= cost;
        }

        // Remove oldest stick
        tf.hexes.shift();
        tf.intelHexes = tf.intelHexes.filter((h) => h !== hOld && tf.hexes.includes(h));
        if (tf.contactHex === hOld && !tf.hexes.includes(hOld)) tf.contactHex = null;
        removed++;

        // CRITICAL RIVER CONTRACTION RULE: Once old bank sticks clear across the ferry, stop immediately on new bank's first hex!
        if (spanning && isFerryEdge) {
          crossedFerryCleared = true;
          break;
        }
      }

      const nowForm =
        tf.hexes.length === 1
          ? `收攏轉為 <b>${hexLabel(tf.hexes[0])} 收束點（圓柱）</b>`
          : `剩餘 <b>${tf.hexes.length}</b> 根木條（尾端：${hexLabel(tf.hexes[0])}）`;

      this.log(
        reasonLabel,
        tf.side,
        `<b>${tf.name}</b> ${rollDesc} 收回舊端 <b>${removed}</b> 根木條${
          crossedFerryCleared ? "（舊岸全數過河上岸！）" : spanning && removed === 0 ? "（半渡遲滯，舊岸木條未能過河！）" : ""
        } → ${nowForm}`
      );

      // Scenario 8 high-altitude 6級 frost check on Pass outside city
      if (
        reasonLabel.includes("休整") &&
        this.state.scenarioNum === 8 &&
        tf.side === "red" &&
        HEXES[tf.hexes[tf.hexes.length - 1]].lv >= 6 &&
        !HEXES[tf.hexes[tf.hexes.length - 1]].city
      ) {
        if (d6() === 1) {
          if (tf.evasive > 0) {
            tf.evasive = 0;
            this.log("高寒缺氧", "red", `${tf.name} 於 6 級高寒野地休整擲出 1，失去 1 枚迴避機動標記！`);
          } else {
            this.state.tally += 1;
            this.log("高寒缺氧", "red", `${tf.name} 於 6 級高寒野地休整擲出 1，主動權失敗計數 +1！`);
          }
        }
      }

      return { removed, crossedFerryCleared };
    }

    // -----------------------------------------------------------------
    // ACTION 2: PASS / ALL PASS (休整收攏 / 全軍收攏)
    // -----------------------------------------------------------------
    actionPass(tfId, useAllPassLeader = null) {
      const side = this.state.initiative;
      if (useAllPassLeader && this.canUseSkill(side, useAllPassLeader)) {
        this.state.leaderUses[useAllPassLeader]--;
        const targets = this.state.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side && t.hexes.length > 1);
        this.log("全軍收攏", side, `<b>${useAllPassLeader}【全軍收攏】</b>發動！全場 ${targets.length} 支己方軌跡依序收攏！`);
        for (const t of targets) this.contractTrajectory(t, "全軍收攏");
      } else {
        const tf = this.getTF(tfId);
        if (!tf || tf.side !== side || tf.hexes.length <= 1) {
          return { ok: false, msg: "請選擇一支場上有 2 根以上木條的己方軌跡進行休整收攏（若全為收束點圓柱可直接移交主動權）" };
        }
        this.contractTrajectory(tf, "休整收攏");
      }
      this.state.actionCount++;
      this.handoverInitiative("休整收攏完畢");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    actionDirectHandover() {
      this.handoverInitiative("主動移交主動權");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 3: REORGANIZE (整編分合：奪船、扎西整編、RV會合點、增援、木塊調撥)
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

      // Check KMT fortified burned ferry in Sc#11 (needs 1d6 == 6)
      if (this.state.markers.kmtFortFerries.has(ferryKey)) {
        const d = d6();
        if (d === 6) {
          this.state.markers.boats.add(ferryKey);
          this.log("強架浮橋", "red", `${tf.name} 於已毀船之 ★${ferry.name} 奇蹟擲出 6，強行架通浮橋！`);
          this.emit();
          return { ok: true, success: true };
        } else {
          this.log("架橋失敗", "red", `${tf.name} 於已毀船之 ★${ferry.name} 擲出 ${d}（需 6），奪船失敗並移交主動權。`);
          this.handoverInitiative("奪船失敗");
          this.emit();
          return { ok: true, success: false };
        }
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
      let sum = r.sum + mod;
      if (this.state.activeBuffs.dieTo6) {
        sum = 6 + Math.max(r.a, r.b) + mod;
        this.state.activeBuffs.dieTo6 = false;
      }
      if (sum >= 6) {
        this.state.markers.boats.add(ferryKey);
        this.log("奪船成功", tf.side, `<b>${tf.name}</b> 於 <b>★${ferry.name}</b> 奪船檢定：2d6(${r.sum})${mod >= 0 ? "+" + mod : mod} = <b>${sum} ≥ 6</b> → 放置<b>「已奪渡船」</b>標記，保留主動權！`);
        this.checkScenarioTriggers();
        this.emit();
        return { ok: true, success: true };
      } else {
        this.log("奪船受挫", tf.side, `<b>${tf.name}</b> 於 ★${ferry.name} 奪船檢定：2d6(${r.sum})${mod >= 0 ? "+" + mod : mod} = <b>${sum} < 6</b> → 失敗並移交主動權！`);
        this.handoverInitiative("奪船檢定失敗");
        this.emit();
        return { ok: true, success: false };
      }
    }

    actionZhaxiReorg(tfId) {
      const tf = this.getTF(tfId);
      if (!tf || !this.isStation(tf) || tf.hexes[0] !== "1206") {
        return { ok: false, msg: "須由軍委縱隊於 1206 扎西收束點（圓柱）執行扎西整編" };
      }
      tf.hasBaggage = false;
      this.state.zhaxiDone = true;
      this.log("扎西整編", "red", `<b>里程碑達成：【扎西整編（1206）】！</b>永久卸除「大搬家輜重」，全場所有紅木條正規軍基礎移動力永久 <b>+1 MP</b>！`);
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
      this.log("火燒輜重", "red", `中革軍委下令就地銷毀笨重輜重（支付 2 VP）！軍委恢復輕裝且紅木條獲得 <b>+1 MP</b>！`);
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
        const kmt = this.state.tfs.find((e) => !e.offmap && !e.eliminated && e.side === "kmt");
        if (kmt) {
          const kh = kmt.hexes[kmt.hexes.length - 1];
          if (!kmt.intelHexes.includes(kh)) kmt.intelHexes.push(kh);
        }
        this.log("插旗鳴號", "red", `<b>${tf.name}</b> 於 ${hexLabel(hid)} 點燃疑兵宿營烽火！獲得 <b>+2 VP</b>，為國軍掛上「情報」並主動暴露吸引追兵！`);
      } else if (scNum === 3) {
        const bonus = HEXES[hid].lv === 0 ? 1 : 0;
        const r = d6() + bonus;
        if (r <= 2) {
          tf.contactHex = hid;
          this.log("民團反撲", "kmt", `${tf.name} 於 ${hexLabel(hid)} 籌糧擲出 ${r}，遭地主民團反撲掛上「接觸」並移交主動權！`);
          this.handoverInitiative("籌糧遭民團反撲");
        } else if (r <= 4) {
          this.state.vpAdjust += 2;
          this.log("打土豪籌糧", "red", `${tf.name} 於 ${hexLabel(hid)} 籌糧成功（擲出 ${r}），獲得 <b>+2 VP</b>！`);
        } else {
          this.state.vpAdjust += 3;
          const cap = tf.stick === "black" ? 2 : 2;
          if (tf.cubes < cap) tf.cubes++;
          this.log("擴紅大捷", "red", `${tf.name} 於 ${hexLabel(hid)} 擴紅大捷（擲出 ${r}），獲得 <b>+3 VP</b> 並補充兵力木塊！`);
        }
      } else if (scNum === 5) {
        const pts = hid === "1308" ? 4 : 3;
        this.state.vpAdjust += pts;
        this.log("奪取糧彈庫", "red", `<b>${tf.name}</b> 攻占 ${hexLabel(hid)} 黔西糧彈庫，獲得 <b>+${pts} VP</b>！西路滇軍警報觸發！`);
        // Spawn West Yunnan TF-W4 if not yet on board
        if (!this.state.tfs.some((t) => t.id === "TF-W4")) {
          const entry = hid === "1308" ? "1207" : "1308";
          this.state.tfs.push({
            id: "TF-W4",
            name: "未辨識西路滇軍",
            side: "kmt",
            stick: "white",
            hexes: [entry],
            offmap: false,
            unidentified: true,
            leaders: [],
            cubes: 0,
            evasive: 0,
            contactHex: null,
            intelHexes: [],
          });
          this.log("敵援進場", "kmt", `西路滇軍 <b>TF-W4</b> 於 <b>${hexLabel(entry)}</b> 緊急進場包抄！`);
        }
      } else if (scNum === 9) {
        this.state.vpAdjust += 4;
        if (tf.cubes < 5) tf.cubes++;
        this.log("攻克鹽都", "red", `<b>${tf.name}</b> 控制自貢鹽場，籌得巨額鹽稅軍餉 <b>+4 VP</b> 並擴編 <b>+1 顆紅木塊</b>！`);
      } else {
        this.state.vpAdjust += 2;
        this.log("會合點完成", tf.side, `${tf.name} 完成 ${hexLabel(hid)} 會合點任務，獲得 <b>+2 VP</b>！`);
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
      this.log("毀船封渡", "kmt", `<b>${tf.name}</b> 於 <b>${ferry.name}</b> 徹底焚毀南岸木船並築碉封鎖（+1 VP）！`);
      this.emit();
      return { ok: true };
    }

    actionTransferCube(fromId, toId) {
      const a = this.getTF(fromId);
      const b = this.getTF(toId);
      if (!a || !b || a.side !== b.side || !this.isStation(a) || !this.isStation(b) || a.hexes[0] !== b.hexes[0]) {
        return { ok: false, msg: "須為同格且皆處於收束點（圓柱）之友軍縱隊方可調撥兵力木塊" };
      }
      const maxB = b.stick === "black" ? 2 : 6;
      if (a.cubes <= 1) return { ok: false, msg: "轉出縱隊至少須保留 1 顆兵力木塊" };
      if (b.cubes >= maxB) return { ok: false, msg: `${b.name} 已達兵力木塊上限（${maxB} 顆）` };
      a.cubes--;
      b.cubes++;
      this.log("整編調撥", a.side, `於 ${hexLabel(a.hexes[0])} 調撥 1 顆木塊：<b>${a.name}</b>（現 ${a.cubes} 塊 → ${this.getLandMP(a)} MP）➔ <b>${b.name}</b>（現 ${b.cubes} 塊 → ${this.getLandMP(b)} MP）`);
      this.emit();
      return { ok: true };
    }

    actionDeployReinforcement(idx) {
      const r = this.state.reinforcements[idx];
      if (!r) return { ok: false };
      this.state.reinforcements.splice(idx, 1);
      if (r.vpCost) {
        this.state.vpAdjust -= r.vpCost;
        this.state.stats.usedReinforcementVP += r.vpCost;
      }
      if (this.state.scenarioNum === 5 && r.name.includes("三人團")) {
        this.state.leaderUses["毛澤東"] = 1;
        this.state.leaderUses["周恩來"] = 2;
        this.state.hqLeaders.red.push("毛澤東", "周恩來");
        const unid = this.state.tfs.find((t) => !t.offmap && t.side === "kmt" && t.unidentified);
        if (unid) this.identifyTF(unid);
        this.log("苟壩馬燈", "red", `<b>成立新三人團</b>（支付 ${r.vpCost} VP）！解鎖毛澤東與周恩來特技，並破譯辨識敵軍動向！`);
        this.emit();
        return { ok: true };
      }
      this.state.tfs.push({
        id: r.slot,
        name: r.name,
        side: r.side,
        stick: r.stick,
        hexes: [r.hex],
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
      this.log("增援進場", r.side, `增援縱隊 <b>${r.name}</b> 於 <b>${hexLabel(r.hex)}</b> 進場（扣減 ${r.vpCost || 0} VP）！`);
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 4: SIGNALS (情報鎖定)
    // -----------------------------------------------------------------
    actionSignals(targetTfId, intelHex) {
      const side = this.state.initiative;
      const target = this.getTF(targetTfId);
      if (!target || target.side === side || !target.intelHexes.includes(intelHex)) {
        return { ok: false, msg: "請選擇附有「情報」標記的敵方軌跡格" };
      }
      target.hexes = [intelHex];
      target.intelHexes = [];
      this.log("情報鎖定", side, `<b>情報鎖定成功！</b>敵方 <b>${target.name}</b> 整條木條被強制收攏為 <b>${hexLabel(intelHex)} 收束點（圓柱）</b>！`);

      // Contract 1 friendly trajectory in that hex if present
      const friendlyInHex = this.state.tfs.find(
        (t) => !t.offmap && !t.eliminated && t.side === side && t.hexes.length > 1 && t.hexes.includes(intelHex)
      );
      if (friendlyInHex) this.contractTrajectory(friendlyInHex, "情報鎖定收尾");

      this.promptInitiative("SI", "情報鎖定結尾：奪取主動權");
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // INTERRUPTION TABLE (2022 版行動中斷表)
    // -----------------------------------------------------------------
    checkInterruption(activeTF) {
      const icount = activeTF.intelHexes.length;
      if (icount === 0) return { interrupted: false, penalty: 0 };

      // Sun Du auto-clear intel skill
      if (activeTF.leaders.includes("孫渡") && this.state.leaderUses["孫渡"] > 0) {
        this.state.leaderUses["孫渡"]--;
        activeTF.intelHexes = [];
        activeTF.evasive = 1;
        this.log("特技", activeTF.side, `<b>孫渡【輕騎脫困】</b>自動移除情報標記並獲得迴避機動，免於行動中斷！`);
        return { interrupted: false, penalty: 0 };
      }

      let r = roll2d6().sum;
      if (this.state.scenarioNum === 0 && activeTF.side === "red") {
        r = Math.min(4, r); // Tutorial safeguard: log Interruption check ("0" alert) without cancelling player's tutorial battle!
      }
      const col = Math.min(4, icount) - 1; // 0..3
      // Rows by 2d6: [2-4], [5-6], [7], [8-9], [10-12]
      const rowIdx = r <= 4 ? 0 : r <= 6 ? 1 : r === 7 ? 2 : r <= 9 ? 3 : 4;
      const table = [
        ["0", "-1", "-2", "S"],
        ["-1", "-2", "S", "VforI"],
        ["-2", "S", "VforI", "IC"],
        ["S", "VforI", "IC", "IC"],
        ["VforI", "IC", "IC", "IC"],
      ];
      const res = table[rowIdx][col];
      if (res === "0" || res === "-1" || res === "-2") {
        const pen = Number(res);
        this.log("行動中斷檢定", activeTF.side, `${activeTF.name} 帶 ${icount} 枚情報擲 2d6 = <b>${r}</b> → <b>警戒（本動修正 ${res}）</b>，行動繼續！`);
        return { interrupted: false, penalty: pen };
      }
      if (res === "S") {
        activeTF.evasive = 1;
        this.log("行動中斷", activeTF.side, `${activeTF.name} 帶 ${icount} 枚情報擲 2d6 = <b>${r}</b> → <b>【S 溜走】</b>行動取消！進入爭奪主動權！`);
        this.promptInitiative("VforI", "行動中斷（溜走）");
        return { interrupted: true };
      }
      if (res === "VforI") {
        this.log("行動中斷", activeTF.side, `${activeTF.name} 帶 ${icount} 枚情報擲 2d6 = <b>${r}</b> → <b>取消行動並爭奪主動權</b>！`);
        this.promptInitiative("VforI", "行動中斷");
        return { interrupted: true };
      }
      this.log("行動中斷", activeTF.side, `${activeTF.name} 帶 ${icount} 枚情報擲 2d6 = <b>${r}</b> → <b>取消行動並立即移交主動權</b>！`);
      this.handoverInitiative("行動中斷移交");
      return { interrupted: true };
    }

    // -----------------------------------------------------------------
    // TRAJECTORY COUNT & COMMON MODIFIERS (航跡總數與四大通用修正)
    // -----------------------------------------------------------------
    getAirSupportMod(side, hexId) {
      if (side !== "kmt") return 0; // Only KMT has airbases in 1935
      const h = HEXES[hexId];
      if (!h || h.fog) return 0; // >= 5級 permanent mountain fog forbids air!
      let best = 0;
      for (const hid of Object.keys(HEXES)) {
        if (!HEXES[hid].air && !this.state.markers.tempAirbases.has(hid)) continue;
        // Must not be occupied solely by Red
        const redCtrl = this.state.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "red" && t.hexes.includes(hid));
        const kmtCtrl = this.state.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "kmt" && t.hexes.includes(hid));
        if (redCtrl && !kmtCtrl) continue;
        const dist = bfsDistance(hid, hexId).dist;
        if (dist === 0) best = Math.max(best, 3);
        else if (dist === 1) best = Math.max(best, 2);
        else if (dist === 2) best = Math.max(best, 1);
      }
      return best;
    }

    computeCombatContext(activeTF, targetTF, hexId, isAirStrike = false) {
      const h = HEXES[hexId];
      const opp = activeTF ? (activeTF.side === "red" ? "kmt" : "red") : "red";
      const actSide = activeTF ? activeTF.side : "kmt";

      // Supporting friendly TF in same hex
      const actSupport = activeTF
        ? this.state.tfs.find(
            (t) => !t.offmap && !t.eliminated && !t.completed && t.side === actSide && t.id !== activeTF.id && t.hexes.includes(hexId)
          )
        : null;
      const defSupport = this.state.tfs.find(
        (t) => !t.offmap && !t.eliminated && !t.completed && t.side === opp && t.id !== targetTF.id && t.hexes.includes(hexId)
      );

      // Trajectory Count
      const sAct = activeTF ? this.getStickCount(activeTF) : 0;
      const sSup = actSupport ? this.getStickCount(actSupport) : 0;
      const sTgt = this.getStickCount(targetTF);
      const sDef = defSupport ? this.getStickCount(defSupport) : 0;
      const trajCount = Math.max(0, Math.max(sAct, sSup) + sTgt - sDef + (this.state.activeBuffs.trajDelta || 0));

      let mod = 0;
      const notes = [];

      // 1. Air Support / Basin Exposure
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
        notes.push("0級盆地暴露+1");
      }

      // 2. Contact marker
      if (targetTF.contactHex === hexId || (targetTF.contactHex && targetTF.hexes.includes(hexId))) {
        const eff = this.getEffectiveCubes(targetTF);
        const cMod = eff >= 5 ? 4 : eff === 4 ? 3 : 2;
        mod += cMod;
        notes.push(`接觸+${cMod}`);
      }

      // 3. Evasive marker on target
      if (targetTF.evasive > 0) {
        targetTF.evasive = 0;
        const evMod = h.fog ? -2 : -1;
        mod += evMod;
        notes.push(`消耗迴避${evMod}`);
      }

      // 4. Coordination (White warlord out of home province gets 0!)
      if (actSupport) {
        const wp = actSupport.stick === "white" ? this.getHomeProvince(actSupport) : null;
        if (wp && wp !== h.prov) {
          notes.push("軍閥出省協同+0");
        } else {
          let cPlus = h.fog ? 1 : 2;
          if (activeTF && activeTF.leaders.includes("羅炳輝")) cPlus = 3;
          // Sc#05 blue+white pincer bonus
          if (this.state.scenarioNum === 5 && actSide === "kmt" && activeTF.stick !== actSupport.stick) cPlus += 1;
          mod += cPlus;
          notes.push(`協同+${cPlus}`);
        }
      }
      if (defSupport) {
        mod -= 1;
        notes.push("守協同-1");
      }

      // 5. Guerrilla high mountain +2 / Sc#07 Sichuan cipher fog -1 / Peng Dehuai buff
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

    // -----------------------------------------------------------------
    // ACTION 5: SWEEP (搜索包抄)
    // -----------------------------------------------------------------
    actionSweep(activeTfId, targetTfId, hexId) {
      const act = this.getTF(activeTfId);
      const tgt = this.getTF(targetTfId);
      if (!act || !tgt || this.isStation(tgt) || !act.hexes.includes(hexId) || !tgt.hexes.includes(hexId)) {
        return { ok: false, msg: "須選擇同格之己方縱隊與敵方木條軌跡執行搜索包抄" };
      }
      this.state.actionCount++;
      const intr = this.checkInterruption(act);
      if (intr.interrupted) {
        this.emit();
        return { ok: true };
      }

      const ctx = this.computeCombatContext(act, tgt, hexId, false);
      const r = roll2d6();
      let total = r.sum + ctx.mod + intr.penalty;
      if (this.state.scenarioNum === 0 && act.side === "red") {
        total = Math.max(11, total); // Tutorial safeguard: ensure LouShanGuan Engage enters 3-Zone Battle Board!
      }
      if (this.state.activeBuffs.dieTo6 && act.side === this.state.playerSide) {
        total = 6 + Math.max(r.a, r.b) + ctx.mod + intr.penalty;
        this.state.activeBuffs.dieTo6 = false;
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

      // Contract active TF if trajectory
      if (act.hexes.length > 1) this.contractTrajectory(act, "搜索收尾");

      this.log(
        "搜索包抄",
        act.side,
        `<b>${act.name}</b> 搜索 ${hexLabel(hexId)} 之 <b>${tgt.name}</b>：航跡總數 <b>${ctx.trajCount}</b>｜擲 2d6(${r.sum}) 修正(${ctx.notes.join(",") || "0"}) = <b>${total}</b> ➔ 結果：<b>【${res}】</b>`
      );

      if (res === "MISS") {
        if (act.intelHexes.length > 0) this.handoverInitiative("帶情報搜索無效移交");
        else this.promptInitiative("SI", "搜索包抄結尾");
      } else if (res === "EL") {
        const idx = tgt.hexes.indexOf(hexId);
        if (idx === 0 || idx === tgt.hexes.length - 1) {
          if (tgt.hexes.length > 1) tgt.hexes.splice(idx, 1);
          tgt.evasive = 1;
          this.log("提早／延遲", tgt.side, `${tgt.name} 移除末端木條並獲得 1 枚迴避機動標記。`);
        } else if (idx > 0) {
          // Cut shorter side (keep head/newest side)
          tgt.hexes = tgt.hexes.slice(idx + 1);
          this.log("截斷軌跡", act.side, `${tgt.name} 軌跡於 ${hexLabel(hexId)} 被攔腰截斷，舊端後衛木條全數切離收回！`);
        }
        tgt.intelHexes = tgt.intelHexes.filter((h) => tgt.hexes.includes(h));
        this.promptInitiative("SI", "搜索包抄結尾");
      } else if (res === "SH") {
        if (tgt.hexes.length <= 3) {
          tgt.evasive = 1;
        } else {
          const idx = tgt.hexes.indexOf(hexId);
          const start = Math.max(0, Math.min(idx - 1, tgt.hexes.length - 3));
          tgt.hexes = tgt.hexes.slice(start, start + 3);
        }
        tgt.intelHexes = tgt.intelHexes.filter((h) => tgt.hexes.includes(h));
        this.log("尾隨緊咬", act.side, `${tgt.name} 軌跡被壓縮至 <b>${tgt.hexes.length}</b> 根木條！`);
        this.promptInitiative("SI", "搜索包抄結尾");
      } else if (res === "SIG") {
        tgt.hexes = [hexId];
        tgt.intelHexes = [];
        this.log("目視發現", act.side, `<b>${tgt.name}</b> 行蹤完全暴露，於 <b>${hexLabel(hexId)}</b> 收攏轉為<b>收束點（圓柱）</b>！`);
        this.promptInitiative("SI", "搜索包抄結尾");
      } else if (res === "SK") {
        if (this.getLandMP(act) > this.getLandMP(tgt)) {
          this.startBattle(act, tgt, hexId, { skirmish: true, surprise: false });
          return { ok: true, battleStarted: true };
        } else {
          tgt.contactHex = hexId;
          this.log("接觸鎖定", act.side, `${act.name} 速度未快於目標，改為對 ${tgt.name} 掛上<b>「接觸」</b>標記！`);
          this.promptInitiative("SI", "搜索包抄結尾");
        }
      }

      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 6: ENGAGE (圍殲伏擊 -> 三區山地野戰板)
    // -----------------------------------------------------------------
    actionEngage(activeTfId, targetTfId, hexId) {
      const act = this.getTF(activeTfId);
      const tgt = this.getTF(targetTfId);
      if (!act || !tgt || !this.isStation(tgt) || tgt.hexes[0] !== hexId || !act.hexes.includes(hexId)) {
        return { ok: false, msg: "圍殲目標必須是同格的敵方收束點（圓柱）" };
      }
      this.state.actionCount++;
      const intr = this.checkInterruption(act);
      if (intr.interrupted) {
        this.emit();
        return { ok: true };
      }

      const ctx = this.computeCombatContext(act, tgt, hexId, false);
      const r = roll2d6();
      let total = r.sum + ctx.mod + intr.penalty;
      if (this.state.scenarioNum === 0 && act.side === "red") {
        total = Math.max(11, total); // Tutorial safeguard: ensure LouShanGuan Engage enters 3-Zone Battle Board!
      }
      // LouShanGuan Peng Dehuai mountain trail ignores pass cover in battle; Wu Qiwei / Zhu De die_to_6
      if (this.state.activeBuffs.dieTo6 && act.side === this.state.playerSide) {
        total = 6 + Math.max(r.a, r.b) + ctx.mod + intr.penalty;
        this.state.activeBuffs.dieTo6 = false;
      } else if (act.leaders.includes("吳奇偉") && this.state.leaderUses["吳奇偉"] > 0 && total === 7 && ctx.trajCount === 0) {
        this.state.leaderUses["吳奇偉"]--;
        total = 8;
        ctx.notes.push("吳奇偉特技改骰6");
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

      if (act.hexes.length > 1) this.contractTrajectory(act, "圍殲收尾");

      this.log(
        "圍殲伏擊",
        act.side,
        `<b>${act.name}</b> 圍殲 ${hexLabel(hexId)} 之 <b>${tgt.name}</b>：航跡總數 <b>${ctx.trajCount}</b>｜擲 2d6(${r.sum}) 修正(${ctx.notes.join(",") || "0"}) = <b>${total}</b> ➔ <b>【${res}】</b>`
      );

      if (res === "CLOS") {
        res = this.getLandMP(act) >= this.getLandMP(tgt) ? "BAT" : "CT";
      }

      if (res === "MISS") {
        if (act.intelHexes.length > 0) this.handoverInitiative("帶情報圍殲無效移交");
        else this.promptInitiative("VforI", "圍殲伏擊結尾");
      } else if (res === "CT") {
        tgt.contactHex = hexId;
        this.log("接觸鎖定", act.side, `對 <b>${tgt.name}</b> 掛上<b>「接觸」</b>標記！`);
        this.promptInitiative("VforI", "圍殲伏擊結尾");
      } else if (res === "BAT" || res === "SURP") {
        this.startBattle(act, tgt, hexId, { skirmish: false, surprise: res === "SURP" && this.getLandMP(act) > this.getLandMP(tgt) });
        return { ok: true, battleStarted: true };
      }

      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 7: AIR STRIKE (空襲轟炸：基地 ≤ 2 格常態可用，≥5級山霧禁飛)
    // -----------------------------------------------------------------
    actionAirStrike(targetTfId, hexId) {
      const tgt = this.getTF(targetTfId);
      const h = HEXES[hexId];
      if (!tgt || tgt.side !== "red" || !tgt.hexes.includes(hexId)) return { ok: false, msg: "請選擇紅軍縱隊所在格" };
      if (h.fog) return { ok: false, msg: "≥5級烏蒙永久山霧格禁止作為空襲目標！" };
      const airMod = this.getAirSupportMod("kmt", hexId);
      if (airMod <= 0) return { ok: false, msg: "目標超出國軍航空基地（重慶／貴陽／昆明／芷江）2 格射程！" };

      this.state.actionCount++;
      this.state.stats.airStrikesTaken++;
      const ctx = this.computeCombatContext(null, tgt, hexId, true);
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
      this.log("空襲轟炸", "kmt", `國軍航空隊轟炸 ${hexLabel(hexId)} 之 <b>${tgt.name}</b>：航跡 <b>${ctx.trajCount}</b>｜擲 2d6(${r.sum})+基地(${airMod}) = <b>${total}</b> ➔ <b>【${res}】</b>`);
      this.applyHitCode(tgt, res, hexId, "空襲轟炸");
      this.promptInitiative("VforI", "空襲轟炸結尾");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 8: GUERRILLA / STEALTH (游擊伏擊與偵察掛情報)
    // -----------------------------------------------------------------
    actionGuerrilla(guerrillaTfId, targetTfId, hexId, mode = "ambush", freeKeepInit = false) {
      const g = this.getTF(guerrillaTfId);
      const tgt = this.getTF(targetTfId);
      if (!g || !tgt || !g.hexes.includes(hexId) || !tgt.hexes.includes(hexId)) {
        return { ok: false, msg: "須選擇同格之游擊隊與敵方縱隊" };
      }
      if (mode === "intel") {
        if (!tgt.intelHexes.includes(hexId)) tgt.intelHexes.push(hexId);
        this.log("游擊偵察", g.side, `<b>${g.name}</b> 於 ${hexLabel(hexId)} 偵察鎖定 <b>${tgt.name}</b>，掛上<b>「情報」</b>標記！`);
        if (!freeKeepInit) this.promptInitiative("VforI", "游擊偵察結尾");
        this.emit();
        return { ok: true };
      }

      const h = HEXES[hexId];
      let mod = (h.lv >= 4 ? 2 : 0) + (this.getEffectiveCubes(tgt) >= 5 ? 2 : 0) + (freeKeepInit ? 2 : 0);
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
      this.log("游擊伏擊", g.side, `<b>${g.name}</b> 於 ${hexLabel(hexId)} 伏擊 <b>${tgt.name}</b>：2d6(${r.sum})+${mod} = <b>${total}</b> ➔ <b>【${res}】</b>（黑木條游擊隊留場不消耗！）`);
      this.applyHitCode(tgt, res, hexId, "游擊伏擊");
      if (!freeKeepInit) this.promptInitiative("VforI", "游擊伏擊結尾");
      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // ACTION 9: STRATEGIC BREAKOUT / COMPLETION (戰略突圍／會師)
    // -----------------------------------------------------------------
    actionBreakout(tfId) {
      const tf = this.getTF(tfId);
      if (!tf || tf.offmap || tf.eliminated || tf.completed) return { ok: false, msg: "此縱隊無法突圍" };
      if (this.getStickCount(tf) > 6) return { ok: false, msg: "戰略突圍要求場上木條數 ≤ 6 根（請先休整收攏尾巴）" };
      if (tf.intelHexes.length > 0) return { ok: false, msg: "附有「情報」標記時不可執行戰略突圍（請先收尾甩掉情報）" };

      const head = tf.hexes[tf.hexes.length - 1];
      const st = this.state.scenario.structured;
      const targets = st.breakoutHexes || [];
      if (!targets.includes(head)) {
        return { ok: false, msg: `所在格 ${hexLabel(head)} 非本劇本指定之突圍／會師目標格（目標：${targets.map(hexLabel).join("、")}）` };
      }
      if (st.minRvForBreakout && this.state.markers.rvRemovedCount < st.minRvForBreakout) {
        return { ok: false, msg: `本劇本須先至少啟動並移除 ${st.minRvForBreakout} 處「會合點」標記後方可突圍！` };
      }

      if (tf.unidentified) this.identifyTF(tf);
      if (tf.eliminated) return { ok: true };

      tf.completed = true;
      tf.hexes = [];
      this.log("戰略突圍", tf.side, `<b>★ ${tf.name} 成功於 ${hexLabel(head)} 完成戰略突圍／勝利會師！</b>`);
      this.checkScenarioTriggers();
      if (!this.state.ended) this.promptInitiative("SI", "戰略突圍結尾");
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // DAMAGE, IDENTIFICATION TABLE & 3-ZONE MOUNTAIN BATTLE BOARD
    // -----------------------------------------------------------------
    identifyTF(tf) {
      if (!tf || !tf.unidentified) return tf;
      const poolMap = this.state.scenario.structured.identifyPool || {};
      const roll = d6();

      // Unique Red pool for KMT-player Scenarios 6 & 11
      if (poolMap.red_unique && tf.side === "red") {
        let candidates = poolMap.red_unique.filter((item) => !this.state.revealedUniqueKeys.includes(item.key));
        const unidRemaining = this.state.tfs.filter((t) => !t.offmap && !t.eliminated && t.side === "red" && t.unidentified).length;
        // Guarantee Mao HQ appears before all unidentified Red TFs are exhausted!
        const maoItem = candidates.find((c) => c.isHQ);
        let picked = null;
        if (maoItem && unidRemaining <= 1) {
          picked = maoItem;
        } else if (candidates.length > 0) {
          // Weighted pick by die roll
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
          this.log("縱隊辨識", "red", `擲 1d6 = <b>${roll}</b> ➔ ${picked.msg}`);
          return tf;
        }
        tf.unidentified = false;
        tf.leaders = [...picked.leaders];
        tf.cubes = picked.cubes;
        tf.name = picked.name || tf.name;
        tf.isHQ = Boolean(picked.isHQ);
        this.log("縱隊辨識", "red", `迷霧揭曉（1d6=${roll}）：紅方軌跡真實身分為 <b>${tf.name}（${tf.leaders.join("、")}｜${tf.cubes} 顆紅木塊 → ${this.getLandMP(tf)} MP）</b>！`);
        return tf;
      }

      const subPool = poolMap[tf.id] || poolMap[tf.stick] || poolMap.white || poolMap.blue;
      if (!subPool) {
        tf.unidentified = false;
        tf.cubes = 3;
        tf.name = TF_NAMES[tf.id] || tf.id;
        return tf;
      }

      const entry = subPool.find((row) => row.range && row.range.includes(roll)) || subPool[subPool.length - 1];
      if (entry.fake) {
        tf.unidentified = false;
        tf.eliminated = true;
        tf.hexes = [];
        this.log("虛驚情報", tf.side, `擲 1d6 = <b>${roll}</b> ➔ <b>${entry.msg}</b>`);
        return tf;
      }

      tf.unidentified = false;
      // Check duplicate leader already on map
      const activeLeaders = new Set(this.state.tfs.flatMap((t) => (t.id !== tf.id && !t.eliminated ? t.leaders : [])));
      const assigned = (entry.leaders || []).filter((l) => !activeLeaders.has(l));
      tf.leaders = assigned;
      tf.cubes = entry.cubes;
      tf.stick = entry.stick || tf.stick;
      if (entry.prov) tf.provOverride = entry.prov;
      if (typeof entry.tac === "number") tf.tacOverride = entry.tac;
      tf.name = entry.name || (assigned.length ? `${assigned[0]}縱隊` : TF_NAMES[tf.id] || "獨立旅");
      if (this.state.scenarioNum === 7 && tf.stick === "white") {
        this.state.chuanCipherBroken = true;
      }
      this.log(
        "縱隊辨識",
        tf.side,
        `擲《縱隊辨識表》1d6 = <b>${roll}</b> ➔ 揭露為 <b>${tf.name}</b>（將領：${tf.leaders.join("、") || "地方指揮官"}｜<b>${tf.cubes}</b> 顆木塊 → <b>${this.getLandMP(tf)} MP</b>）！`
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
          if (!targetTF.eliminated && this.getEffectiveCubes(targetTF) >= 4) dmg += 1;
        } else if (tok === "Hvs") {
          if (targetTF.unidentified) this.identifyTF(targetTF);
          if (!targetTF.eliminated && this.getEffectiveCubes(targetTF) >= 5) dmg += 1;
        }
      }
      if (dmg > 0) {
        if (targetTF.unidentified) this.identifyTF(targetTF);
        if (!targetTF.eliminated) this.loseCubes(targetTF, dmg, sourceLabel, hexId);
      } else if (codeStr.includes("Hs") || codeStr.includes("Hvs")) {
        this.log("輕兵閃避", targetTF.side, `<b>${targetTF.name}</b> 規模輕快（${targetTF.cubes} 顆木塊），成功閃避針對重兵團之遲滯／轟炸命中！`);
      }
    }

    loseCubes(tf, count, reason, hexId = null) {
      if (tf.eliminated || count <= 0) return;
      // Dong Zhentang iron shield auto/optional check
      const hCheck = hexId || tf.hexes[tf.hexes.length - 1];
      const dongTF =
        tf.side === "red"
          ? this.state.tfs.find(
              (o) => !o.offmap && !o.eliminated && o.leaders.includes("董振堂") && this.state.leaderUses["董振堂"] > 0 && o.hexes.includes(hCheck)
            )
          : null;
      if (dongTF && (tf.isHQ || tf.cubes <= count || dongTF.id === tf.id)) {
        this.state.leaderUses["董振堂"]--;
        count -= 1;
        this.log("殿後鐵盾", "red", `<b>董振堂【殿後鐵盾】</b>發動！為 <b>${tf.name}</b> 擋下 1 顆紅木塊戰損！`);
        if (count <= 0) return;
      }

      const actual = Math.min(tf.cubes, count);
      tf.cubes -= actual;
      if (tf.side === "red") {
        this.state.stats.redCubesLost += actual;
        if (tf.isHQ) this.state.stats.redHQLost += actual;
      } else {
        this.state.stats.kmtCubesLost += actual;
        if (tf.stick === "blue") this.state.stats.kmtBlueLost += actual;
        else this.state.stats.kmtWhiteLost += actual;
      }

      this.log("戰損結算", tf.side, `<b>${tf.name}</b> 因${reason}損失 <b>${actual}</b> 顆 10mm 兵力木塊（剩餘 <b>${tf.cubes}</b> 顆${tf.cubes > 0 ? " → 陸地 " + this.getLandMP(tf) + " MP" : ""}）！`);

      // Sc#04 Wu Qiwei cuts Wujiang floating bridge check!
      if (
        this.state.scenarioNum === 4 &&
        tf.id === "TF-B2" &&
        actual > 0 &&
        !this.state.stats.wujiangBridgeCut &&
        tf.cubes > 0 &&
        tf.hexes.some((h) => ["1708", "1608", "1808", "1707"].includes(h))
      ) {
        const cutRoll = d6();
        if (cutRoll >= 4) {
          this.state.stats.wujiangBridgeCut = true;
          this.state.markers.burnedFerries.add(edgeKey("1708", "1709"));
          const extra = Math.min(tf.cubes, 1);
          tf.cubes -= extra;
          this.state.stats.kmtCubesLost += extra;
          this.state.stats.kmtBlueLost += extra;
          this.log("砍斷浮橋", "red", `<b>史實名場面觸發（擲骰 ${cutRoll}）！</b>吳奇偉驚慌失措下令<b>提前砍斷烏江浮橋</b>！北岸未過江殘部再損 1 顆藍木塊，烏江渡斷絕！`);
        }
      }

      if (tf.cubes <= 0) {
        tf.eliminated = true;
        tf.hexes = [];
        if (tf.side === "red") this.state.stats.redEliminated++;
        else this.state.stats.kmtEliminated++;
        this.log("縱隊潰散", tf.side, `<b>✖ ${tf.name} 兵力木塊歸 0，全隊潰散移出戰場！</b>`);
      }
    }

    // -----------------------------------------------------------------
    // THREE-ZONE MOUNTAIN BATTLE BOARD (三區山地野戰板)
    // -----------------------------------------------------------------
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

      // Pass )( round 1 defender cover (-1), unless Peng Dehuai DianCangShan flank at LouShanGuan 1707 in Sc#04
      const defSide = tgtTF.side;
      let redCover = defSide === "red" && h.pass && !surprise ? 1 : 0;
      let kmtCover = defSide === "kmt" && h.pass && !surprise ? 1 : 0;
      if (this.state.scenarioNum === 4 && hexId === "1707" && redTF.leaders.includes("彭德懷")) {
        kmtCover = 0;
        this.log("點蒼山奇襲", "red", `<b>彭德懷翻越點蒼山側擊！</b>無視婁山關黔軍首輪關隘掩護！`);
      }
      // Zhou Hunyuan automatic round-1 blockhouse (-2)
      if (kmtTF.leaders.includes("周渾元") && !surprise) {
        kmtCover = 2;
      }

      this.state.battle = {
        hexId,
        round: 1,
        maxRounds,
        skirmish,
        surprise,
        attackerSide: actTF.side,
        redId: redTF.id,
        kmtId: kmtTF.id,
        redZone: surprise && actTF.side === "red" ? 1 : 0, // 0=外圍, 1=前沿, 2=貼近
        kmtZone: surprise && actTF.side === "kmt" ? 1 : 0,
        redCover,
        kmtCover,
        redFlankUsed: false,
        kmtWarlordHurt: false,
        phase: "fire", // 'fire' -> 'maneuver' -> 'done'
        roundLog: [`野戰開打於 ${hexLabel(hexId)}（上限 ${maxRounds} 輪${surprise ? "｜奇襲優勢！" : ""}）`],
      };
      this.emit();
    }

    battleFireAndFlank(useRedFlank = false) {
      const b = this.state.battle;
      if (!b || b.phase !== "fire") return;
      const redTF = this.getTF(b.redId);
      const kmtTF = this.getTF(b.kmtId);
      const h = HEXES[b.hexId];

      // Range dice determination
      let rangeName = "標準射程 (2d6)";
      let rRoll, kRoll;
      if (b.redZone === 0 && b.kmtZone === 0) {
        rangeName = "極遠外圍對射 (3d6取低2)";
        rRoll = roll3d6Pick("low2").sum;
        kRoll = roll3d6Pick("low2").sum;
      } else if (b.redZone === 2 || b.kmtZone === 2) {
        rangeName = "共同貼近肉搏 (3d6取高2!)";
        rRoll = roll3d6Pick("high2").sum;
        kRoll = roll3d6Pick("high2").sum;
      } else {
        rRoll = roll2d6().sum;
        kRoll = roll2d6().sum;
      }

      const rTac = this.getTacticalVal(redTF);
      let kTac = this.getTacticalVal(kmtTF);
      // White warlord home province +1 firepower (except Wang Jialie Guizhou -1 already baked in)
      const kHome = kmtTF.stick === "white" ? this.getHomeProvince(kmtTF) : null;
      const kHomeBonus = kHome && kHome === h.prov && !kmtTF.leaders.includes("王家烈") ? 1 : 0;

      const rTotal = rRoll + Math.min(4, redTF.cubes) + rTac + (kmtTF.cubes >= 5 ? 1 : 0) - b.kmtCover;
      const kTotal = kRoll + Math.min(4, kmtTF.cubes) + kTac + kHomeBonus + (redTF.cubes >= 5 ? 1 : 0) - b.redCover;

      let kLoss = rTotal >= 12 ? 2 : rTotal >= 9 ? 1 : 0;
      let rLoss = kTotal >= 12 ? 2 : kTotal >= 9 ? 1 : 0;

      b.roundLog.push(
        `第 ${b.round} 輪【${rangeName}】：紅方總和 ${rTotal}（骰${rRoll}+木塊${Math.min(4, redTF.cubes)}+將領${rTac}-敵掩護${b.kmtCover}）打掉國軍 ${kLoss} 塊 ｜ 國方總和 ${kTotal}（骰${kRoll}+木塊${Math.min(4, kmtTF.cubes)}+將領${kTac + kHomeBonus}-敵掩護${b.redCover}）打掉紅軍 ${rLoss} 塊`
      );

      // Optional Red Flank Penetration (迂迴穿插) in Near or Close zone
      const canFlank =
        !b.redFlankUsed &&
        b.redZone >= 1 &&
        redTF.leaders.some((l) => ["林彪", "彭德懷", "陳賡", "羅炳輝"].includes(l));

      if (useRedFlank && canFlank) {
        b.redFlankUsed = true;
        const fr = roll2d6().sum + rTac;
        const fHit = fr >= 10 ? 2 : fr >= 8 ? 1 : 0;
        kLoss += fHit;
        b.roundLog.push(`★ 紅軍發動【迂迴穿插】（無視碉堡與掩護）：2d6 + ${rTac} = ${fr} ➔ 額外打掉國軍 ${fHit} 顆木塊！`);
      }

      if (kLoss > 0) {
        if (kmtTF.stick === "white") b.kmtWarlordHurt = true;
        this.loseCubes(kmtTF, kLoss, `野戰第 ${b.round} 輪交火`, b.hexId);
      }
      if (rLoss > 0) {
        this.loseCubes(redTF, rLoss, `野戰第 ${b.round} 輪交火`, b.hexId);
      }

      if (redTF.eliminated || kmtTF.eliminated || b.round >= b.maxRounds) {
        this.finishBattle("輪次結束或一方潰散");
        return;
      }

      b.phase = "maneuver";
      this.emit();
    }

    battleManeuver(playerChoice) {
      // playerChoice: 'advance' | 'retreat' | 'cover' | 'escape'
      const b = this.state.battle;
      if (!b || b.phase !== "maneuver") return;
      const redTF = this.getTF(b.redId);
      const kmtTF = this.getTF(b.kmtId);
      const pSide = this.state.mode === "hotseat" ? this.state.initiative : this.state.playerSide;
      const pTF = pSide === "red" ? redTF : kmtTF;
      const aiTF = pSide === "red" ? kmtTF : redTF;

      // Clear round temporary covers before setting new ones
      b.redCover = 0;
      b.kmtCover = 0;

      const applyChoice = (side, tf, oppTF, choice) => {
        if (choice === "advance") {
          if (side === "red") b.redZone = Math.min(2, b.redZone + 1);
          else b.kmtZone = Math.min(2, b.kmtZone + 1);
          b.roundLog.push(`${tf.name} 向前推進一區！`);
        } else if (choice === "retreat") {
          if (side === "red") b.redZone = Math.max(0, b.redZone - 1);
          else b.kmtZone = Math.max(0, b.kmtZone - 1);
          b.roundLog.push(`${tf.name} 後撤拉開距離。`);
        } else if (choice === "cover") {
          const val = tf.leaders.includes("周渾元") ? 2 : 1;
          if (side === "red") b.redCover = val;
          else b.kmtCover = val;
          b.roundLog.push(`${tf.name} 就地構築${val === 2 ? "碉堡 (-2)" : "掩護 (-1)"}。`);
        } else if (choice === "escape") {
          const myZone = side === "red" ? b.redZone : b.kmtZone;
          const opZone = side === "red" ? b.kmtZone : b.redZone;
          const mpDiff = this.getLandMP(tf) - this.getLandMP(oppTF);
          const dongBonus = tf.leaders.includes("董振堂") ? 2 : 0;
          const escRoll = roll2d6().sum + mpDiff + (myZone === 0 ? 2 : 0) - (opZone === 2 ? 1 : 0) + dongBonus;
          if (escRoll >= 8) {
            b.roundLog.push(`★ ${tf.name} 速度差脫離檢定（總和 ${escRoll} ≥ 8）成功，整隊跳出戰場！`);
            return true;
          } else {
            b.roundLog.push(`${tf.name} 嘗試脫離（總和 ${escRoll} < 8）未能甩開敵軍！`);
          }
        }
        return false;
      };

      if (applyChoice(pSide, pTF, aiTF, playerChoice)) {
        this.finishBattle(`${pTF.name} 成功脫離戰鬥`);
        return;
      }

      // AI maneuver tendency (per Solitaire Rules!)
      const aiSide = pSide === "red" ? "kmt" : "red";
      let aiChoice = "cover";
      const h = HEXES[b.hexId];
      if (aiSide === "kmt") {
        const outOfProv = aiTF.stick === "white" && this.getHomeProvince(aiTF) && this.getHomeProvince(aiTF) !== h.prov;
        if ((aiTF.stick === "white" && (outOfProv || b.kmtWarlordHurt)) || aiTF.cubes <= 2) {
          aiChoice = "escape";
        } else if (aiTF.leaders.includes("周渾元")) {
          aiChoice = "cover";
        } else if (aiTF.cubes >= 3 && b.kmtZone < 1) {
          aiChoice = "advance";
        }
      } else {
        if (aiTF.isHQ || aiTF.cubes <= 2 || aiTF.leaders.includes("羅炳輝")) aiChoice = "escape";
        else if (aiTF.cubes >= pTF.cubes && b.redZone < 2) aiChoice = "advance";
      }

      if (applyChoice(aiSide, aiTF, pTF, aiChoice)) {
        this.finishBattle(`${aiTF.name} 成功脫離戰鬥`);
        return;
      }

      b.round += 1;
      b.phase = "fire";
      this.emit();
    }

    finishBattle(reason) {
      const b = this.state.battle;
      if (!b) return;
      const redTF = this.getTF(b.redId);
      const kmtTF = this.getTF(b.kmtId);
      for (const tf of [redTF, kmtTF]) {
        if (tf && !tf.eliminated) {
          tf.hexes = [b.hexId];
          tf.intelHexes = [];
          tf.contactHex = b.hexId;
        }
      }
      this.log("野戰結束", b.attackerSide, `<b>${hexLabel(b.hexId)} 山地野戰結束</b>（${reason}）：參戰雙方轉為<b>收束點（圓柱）</b>並附著接觸標記，進入<b>爭奪主動權</b>！`);
      this.state.battle = null;
      this.checkScenarioTriggers();
      if (!this.state.ended) this.promptInitiative("VforI", "山地野戰結束");
      this.emit();
    }

    // -----------------------------------------------------------------
    // INITIATIVE: 移交 / 奪取主動權 (SI) / 爭奪主動權 (VforI) & 主動權失敗計數
    // -----------------------------------------------------------------
    handoverInitiative(reason) {
      const oldSide = this.state.initiative;
      const newSide = oldSide === "red" ? "kmt" : "red";
      this.state.initiative = newSide;
      this.state.tally = 0;
      this.state.pendingInitiative = null;
      if (newSide === "kmt") this.state.handoverCount++;

      this.log(
        "主動權易手",
        newSide,
        `主動權移交予 <b>${newSide === "red" ? "紅方" : "國方"}</b>（${reason}），<b>主動權失敗計數歸 0</b>。`
      );
      this.checkGuiyangKunmingPoliticalRules();
    }

    promptInitiative(type, reason) {
      const challenger = this.state.initiative === "red" ? "kmt" : "red";
      // If solitaire AI is the challenger on SI/VforI, we still let player click or auto-resolve cleanly!
      if (this.state.mode === "solitaire" && challenger === this.state.enemySide && type === "SI") {
        // Solitaire AI rule: roll 1d6: 1-4 seize initiative, 5-6 take evasive! (Tutorial #00 always demonstrates SI roll & tally +1)
        const aiChoice = this.state.scenarioNum === 0 ? 1 : d6();
        const hurtTF = this.state.tfs
          .filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === challenger && t.evasive === 0)
          .sort((a, b) => a.cubes - b.cubes)[0];
        if (aiChoice >= 5 && hurtTF) {
          hurtTF.evasive = 1;
          this.log("AI 迴避", challenger, `虛擬對手放棄奪取主動權，改為令 <b>${hurtTF.name}</b> 拿取 1 枚<b>「迴避機動」</b>標記！我方保留主動權。`);
          return;
        }
        this.resolveSeizeInitiative(true);
        return;
      }
      if (this.state.mode === "solitaire" && type === "VforI") {
        this.resolveVieForInitiative(true);
        return;
      }
      this.state.pendingInitiative = { type, challenger, reason };
    }

    takeEvasiveInsteadOfSI(tfId) {
      const p = this.state.pendingInitiative;
      if (!p || p.type !== "SI") return;
      const tf = this.getTF(tfId);
      if (tf && tf.side === p.challenger) {
        tf.evasive = 1;
        this.log("拿取迴避", p.challenger, `<b>${tf.name}</b> 拿取 1 枚<b>「迴避機動」</b>標記，原主動方保留主動權。`);
      }
      this.state.pendingInitiative = null;
      this.emit();
    }

    resolveSeizeInitiative(spendEvasive = false, useLinBiao = false) {
      const challenger = this.state.initiative === "red" ? "kmt" : "red";
      this.state.pendingInitiative = null;

      if (useLinBiao && challenger === "red" && this.canUseSkill("red", "林彪")) {
        this.state.leaderUses["林彪"]--;
        const linTF = this.state.tfs.find((t) => t.leaders.includes("林彪"));
        if (linTF) linTF.evasive = 1;
        this.state.initiative = "red";
        this.state.tally = 0;
        this.log("特技奪權", "red", `<b>林彪【神速先鋒】</b>發動！<b>奪取主動權自動成功</b>並獲得迴避機動，主動權失敗計數歸 0！`);
        this.emit();
        return;
      }

      let evBonus = 0;
      if (spendEvasive) {
        const evTF = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.side === challenger && t.evasive > 0);
        if (evTF) {
          evTF.evasive = 0;
          const h = HEXES[evTF.hexes[evTF.hexes.length - 1]];
          evBonus = h && h.fog ? 2 : 1;
        }
      }
      const r = roll2d6();
      let sum = r.sum + this.state.tally + evBonus;
      if (this.state.scenarioNum === 0 && challenger === "kmt") {
        sum = Math.min(8, sum); // Tutorial safeguard: demonstrate Initiative Failure Tally +1 cleanly!
      }
      if (this.state.activeBuffs.dieTo6 && challenger === this.state.playerSide) {
        sum = 6 + Math.max(r.a, r.b) + this.state.tally + evBonus;
        this.state.activeBuffs.dieTo6 = false;
      }

      if (sum >= 9) {
        this.state.initiative = challenger;
        this.state.tally = 0;
        this.log("奪取主動權", challenger, `<b>${challenger === "red" ? "紅方" : "國方"}奪權成功！</b>2d6(${r.sum}) + 失敗計數 + 迴避(${evBonus}) = <b>${sum} ≥ 9</b> ➔ 主動權易手，<b>失敗計數歸 0</b>！`);
      } else {
        this.state.tally += 1;
        this.log("奪權未果", this.state.initiative, `${challenger === "red" ? "紅方" : "國方"}奪取主動權：總和 <b>${sum} < 9</b> 失敗 ➔ 原主動方保留主動權，<b>主動權失敗計數升為 +${this.state.tally}</b>！`);
      }
      this.emit();
    }

    resolveVieForInitiative(spendEvasive = false) {
      const actSide = this.state.initiative;
      const nonAct = actSide === "red" ? "kmt" : "red";
      this.state.pendingInitiative = null;

      let evBonus = 0;
      if (spendEvasive) {
        const evTF = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.side === nonAct && t.evasive > 0);
        if (evTF) {
          evTF.evasive = 0;
          const h = HEXES[evTF.hexes[evTF.hexes.length - 1]];
          evBonus = h && h.fog ? 2 : 1;
        }
      }

      const dAct = d6();
      let dNon = d6();
      if (this.state.activeBuffs.dieTo6 && nonAct === this.state.playerSide) {
        dNon = 6;
        this.state.activeBuffs.dieTo6 = false;
      }
      const nonTotal = dNon + this.state.tally + evBonus;

      if (nonTotal > dAct) {
        this.state.initiative = nonAct;
        this.state.tally = 0;
        this.log("爭奪主動權", nonAct, `<b>${nonAct === "red" ? "紅方" : "國方"}爭權獲勝！</b>非主動方 ${dNon}+失敗計數+迴避(${evBonus}) = <b>${nonTotal}</b> > 主動方 <b>${dAct}</b> ➔ 主動權易手，<b>失敗計數歸 0</b>！`);
      } else {
        this.state.tally += 1;
        this.log("爭權保權", actSide, `爭奪主動權：非主動方 <b>${nonTotal}</b> ≤ 主動方 <b>${dAct}</b>（平手原方保權）➔ <b>主動權失敗計數升為 +${this.state.tally}</b>！`);
      }
      this.emit();
    }

    // -----------------------------------------------------------------
    // LEADER ONE-TIME SKILLS (22 將領特技發動)
    // -----------------------------------------------------------------
    canUseSkill(side, leaderName) {
      if ((this.state.leaderUses[leaderName] || 0) <= 0) return false;
      if ((this.state.hqLeaders[side] || []).includes(leaderName)) return true;
      return this.state.tfs.some((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side && t.leaders.includes(leaderName));
    }

    activateLeaderSkill(leaderName, extra = {}) {
      const side = this.state.playerSide;
      if (!this.canUseSkill(side, leaderName)) return { ok: false, msg: "此將領不在場或特技次數已用盡" };
      const ld = LEADERS[leaderName];
      if (!ld) return { ok: false };

      if (ld.skillType === "traj_2d6") {
        this.state.leaderUses[leaderName]--;
        const r = roll2d6().sum;
        const delta = extra.sign === "minus" ? -r : r;
        this.state.activeBuffs.trajDelta = delta;
        this.log("將領特技", side, `<b>${leaderName}【${ld.skillName}】</b>擲 2d6 = <b>${r}</b>，下次行動檢定航跡總數 <b>${delta >= 0 ? "+" + delta : delta}</b>！`);
      } else if (ld.skillType === "xue_2d6") {
        this.state.leaderUses[leaderName]--;
        const r = roll2d6().sum;
        this.state.activeBuffs.trajDelta = -r;
        this.log("將領特技", side, `<b>薛岳【伯陵合圍】</b>擲 2d6 = <b>${r}</b>，下次追剿檢定扣減航跡總數 <b>-${r}</b>！`);
      } else if (ld.skillType === "attack_plus2") {
        this.state.leaderUses[leaderName]--;
        this.state.activeBuffs.attackPlus2 = true;
        this.log("將領特技", side, `<b>${leaderName}【${ld.skillName}】</b>發動！下次搜索或圍殲檢定總和 <b>+2</b>！`);
      } else if (ld.skillType === "die_to_6") {
        this.state.leaderUses[leaderName]--;
        this.state.activeBuffs.dieTo6 = true;
        this.log("將領特技", side, `<b>${leaderName}【${ld.skillName}】</b>準備就緒！下次關鍵擲骰自動將 1 顆骰改為 <b>6</b>！`);
      } else if (ld.skillType === "reveal_intel") {
        const enemies = this.state.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side !== side);
        const tgt = enemies.find((t) => t.unidentified) || enemies[0];
        if (!tgt) return { ok: false, msg: "場上無可破譯之敵方縱隊" };
        this.state.leaderUses[leaderName]--;
        this.state.chuanCipherBroken = true;
        const h = tgt.hexes[tgt.hexes.length - 1];
        if (tgt.hexes.length > 1 && !tgt.intelHexes.includes(h)) tgt.intelHexes.push(h);
        if (tgt.unidentified) this.identifyTF(tgt);
        this.log("二局破密", side, `<b>曾希聖【二局破密】</b>截獲敵軍密電！解除川軍密碼迷霧並鎖定 <b>${tgt.name}</b>！`);
      } else if (ld.skillType === "decoy_lure") {
        const luo = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("羅炳輝"));
        if (!luo) return { ok: false };
        this.state.leaderUses[leaderName]--;
        luo.hasDecoy = true;
        const lh = luo.hexes[luo.hexes.length - 1];
        const nearEnemy = this.state.tfs
          .filter((t) => !t.offmap && !t.eliminated && t.side === "kmt")
          .find((t) => bfsDistance(lh, t.hexes[t.hexes.length - 1]).dist <= 3);
        if (nearEnemy && nearEnemy.hexes.length > 1) {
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
        this.log("拆橋擾敵", "red", `<b>黔北游擊支隊【拆橋擾敵】</b>砍斷渡索！令 <b>${tgt.name}</b> 下次跨河擲骰強制 <b>-2 MP</b>！`);
      } else if (ld.skillType === "free_ambush") {
        const g = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("徐策"));
        const gh = g ? g.hexes[g.hexes.length - 1] : null;
        const tgt = gh ? this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.side === "kmt" && t.hexes.includes(gh)) : null;
        if (!tgt) return { ok: false, msg: "徐策所在格無同格國軍可伏擊" };
        this.state.leaderUses[leaderName]--;
        return this.actionGuerrilla(g.id, tgt.id, gh, "ambush", true);
      } else if (ld.skillType === "clear_intel") {
        const sun = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("孫渡"));
        if (!sun) return { ok: false };
        this.state.leaderUses[leaderName]--;
        sun.intelHexes = [];
        sun.evasive = 1;
        this.log("將領特技", side, `<b>孫渡【輕騎脫困】</b>清除所有情報標記並獲得 1 枚迴避機動！`);
      } else if (ld.skillType === "evade_token") {
        const w = this.state.tfs.find((t) => !t.offmap && !t.eliminated && t.leaders.includes("王家烈"));
        if (!w) return { ok: false };
        this.state.leaderUses[leaderName]--;
        w.evasive = 1;
        this.log("將領特技", side, `<b>王家烈</b>獲得 1 枚迴避機動標記。`);
      } else if (ld.skillType === "all_pass") {
        return this.actionPass(null, leaderName);
      } else {
        return { ok: false, msg: "此特技請於對應渡口、奪權或野戰時觸發（如陳賡於渡口整編奪船、林彪於跨河擲骰或奪權時點選）" };
      }
      this.emit();
      return { ok: true };
    }

    // -----------------------------------------------------------------
    // SOLITAIRE AI ENGINE (12 劇本專屬虛擬對手行動表自動決策)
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
        // Count Red TFs completely west of Chishui (all hexes col <= 14)
        const westCnt = redTFs.filter((t) => t.hexes.every((h) => HEXES[h].col <= 14)).length;
        return westCnt <= 1 ? 0 : westCnt === 2 ? 1 : 2;
      }
      if (n === 8) {
        const acrossCnt = redTFs.filter((t) => t.hexes.every((h) => ["0406", "0410", "0510", "0511", "0608", "0411", "0312"].includes(h) || HEXES[h].prov === "西康")).length;
        return acrossCnt === 0 ? 0 : acrossCnt <= 2 ? 1 : 2;
      }
      if (n === 9) {
        const northOfYangtze = redTFs.some((t) => t.hexes.some((h) => ["1103", "1104", "1201", "1203", "1302", "1304", "1402", "1403", "1501", "1502"].includes(h)));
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
      // Scenario 12: Mao's theater sector
      const mao = redTFs.find((t) => t.id === "TF-R3") || redTFs[0];
      const mh = mao ? HEXES[mao.hexes[mao.hexes.length - 1]] : null;
      if (!mh) return 0;
      if (mh.col >= 20) return 1;
      if (mh.row >= 9 || mh.col <= 12) return 2;
      return 0;
    }

    aiAdvanceToward(aiTF, goalHex, avoidIntel = false) {
      if (!aiTF || aiTF.hexes.length >= 15) {
        if (aiTF && aiTF.hexes.length > 1) this.contractTrajectory(aiTF, "AI 滿軌收尾");
        return false;
      }
      const start = aiTF.hexes[aiTF.hexes.length - 1];
      if (start === goalHex) return false;
      const route = bfsDistance(start, goalHex, avoidIntel ? aiTF.side : null, this.state);
      if (route.path.length < 2) return false;

      let mp = this.getLandMP(aiTF);
      let rolledRiver = false;
      let moved = 0;
      for (let i = 1; i < route.path.length; i++) {
        if (aiTF.hexes.length >= 15 || mp <= 0) break;
        const cur = aiTF.hexes[aiTF.hexes.length - 1];
        const nxt = route.path[i];
        const leg = this.checkStepLegality(aiTF, cur, nxt);
        if (!leg.ok) break;
        if (leg.ferry && !rolledRiver) {
          rolledRiver = true;
          const mod = this.getRiverMod(aiTF, cur);
          const r = Math.max(1, d6() + mod);
          mp = moved > 0 ? Math.min(mp + 1, r) : r;
          this.log("AI 渡河擲骰", aiTF.side, `<b>${aiTF.name}</b> 跨越 ${leg.ferry.name} 擲渡河骰 → <b>${mp} MP</b>`);
        }
        const cost = this.getStepCost(aiTF, cur, nxt, false);
        if (mp < cost) {
          if (!leg.ferry && moved === 0 && mp >= 1) {
            mp = 0;
          } else {
            break;
          }
        } else {
          mp -= cost;
        }
        aiTF.hexes.push(nxt);
        moved++;
      }
      if (moved > 0) {
        const head = aiTF.hexes[aiTF.hexes.length - 1];
        this.log("AI 行軍", aiTF.side, `<b>${aiTF.name}</b> 鋪設 ${moved} 根木條推進至 <b>${hexLabel(head)}</b>（共 ${this.getStickCount(aiTF)} 根木條）。`);
        if (aiTF.hexes.length > 5) this.contractTrajectory(aiTF, "AI 時間推移收尾");
        return true;
      }
      return false;
    }

    runAITurnStep() {
      const st = this.state;
      if (!st || st.ended || st.battle || st.pendingInitiative) return { done: true };
      const aiSide = st.enemySide;
      if (st.initiative !== aiSide) return { done: true };

      const at = st.scenario.actionTable;
      const colIdx = this.getActiveActionTableColumn();
      let die = d6();
      // Apply scenario-specific modifier highlights
      if (st.scenarioNum === 1) {
        const r4 = this.getTF("TF-R4");
        if (r4 && (r4.contactHex || r4.hasDecoy)) die = Math.min(6, die + 1);
      } else if (st.scenarioNum === 7) {
        const clash1505 =
          st.tfs.some((t) => !t.eliminated && t.side === "red" && t.hexes.includes("1505")) &&
          st.tfs.some((t) => !t.eliminated && t.side === "kmt" && t.hexes.includes("1505"));
        if (clash1505) die = Math.max(1, die - 1);
      } else if (st.scenarioNum === 11) {
        const kunmingGuarded = st.tfs.some((t) => !t.eliminated && t.side === "kmt" && t.hexes.includes("0515"));
        const redNear = st.tfs.some((t) => !t.eliminated && t.side === "red" && bfsDistance(t.hexes[t.hexes.length - 1], "0515").dist <= 3);
        if (!kunmingGuarded && redNear) die = Math.max(1, die - 1);
      }

      const code = at.rows[die - 1][colIdx + 1];
      const colName = at.cols[colIdx];
      this.log("AI 行動表", aiSide, `虛擬對手查<b>《行動表》</b>【${colName}】欄，擲 1d6 = <b>${die}</b> ➔ 執行代碼 <b>【${code}】</b>`);

      const aiTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === aiSide);
      const plTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === st.playerSide);
      if (aiTFs.length === 0 || plTFs.length === 0) {
        this.handoverInitiative("場上無可行動縱隊");
        this.checkScenarioTriggers();
        this.emit();
        return { ok: true };
      }

      // Helper: nearest pair (ai, player)
      const findNearestPair = (preferDecoy = true) => {
        let best = null;
        for (const a of aiTFs) {
          const ah = a.hexes[a.hexes.length - 1];
          for (const p of plTFs) {
            for (const ph of p.hexes) {
              let d = bfsDistance(ah, ph).dist;
              if (preferDecoy && p.hasDecoy) d -= 1.5;
              if (p.isHQ && aiSide === "kmt" && !p.unidentified) d -= 0.5;
              if (!best || d < best.d) best = { a, p, ph, d };
            }
          }
        }
        return best;
      };

      // Execute scenario code
      if (st.scenarioNum === 0) {
        // Clean, crisp tutorial AI turn: TF-B2 advances 1 step from 1709 toward 1708 (stopping safely or passing) and hands over Initiative!
        const b2 = this.getTF("TF-B2");
        if (b2 && !b2.eliminated && b2.hexes[b2.hexes.length - 1] === "1709") {
          this.log("AI 教學示範", "kmt", `國方北援隊（<b>${b2.name}</b>）嘗試北渡烏江渡口（1709→1708），擲渡河骰整隊推進至烏江岸待命，隨後<b>移交主動權</b>！`);
        } else {
          this.log("AI 教學示範", "kmt", `國方虛擬對手依《行動表》收縮防線完畢，<b>移交主動權</b>予紅方！`);
        }
        this.handoverInitiative("教學 AI 回合結束");
        this.emit();
        return { ok: true };
      }
      if (code === "E") {
        // Check end trigger conditions
        const canEnd =
          (st.scenarioNum === 1 && st.markers.rvRemovedCount >= 2) ||
          (st.scenarioNum === 2 && st.markers.boats.size >= 1) ||
          (st.scenarioNum === 3 && st.markers.rv.size <= 1) ||
          (st.scenarioNum === 4 && plTFs.some((t) => t.hexes.includes("1708"))) ||
          (st.scenarioNum === 5 && !plTFs.some((t) => t.hexes.includes("1508"))) ||
          (st.scenarioNum === 7 && plTFs.some((t) => t.hexes.includes("1206"))) ||
          st.actionCount >= 14;
        if (canEnd) {
          this.endGame("行動表觸發【E】劇本戰略收束結算！");
          this.emit();
          return { ok: true };
        }
      }

      if (code === "P") {
        const longest = [...aiTFs].sort((a, b) => b.hexes.length - a.hexes.length)[0];
        if (longest && longest.hexes.length > 1) this.contractTrajectory(longest, "AI 休整收攏");
        this.handoverInitiative("AI 休整收攏完畢");
      } else if (code === "B" && st.scenarioNum === 2) {
        // Burn Jinsha ferry in order: 0611 (0511-0611), 0212 (0212-0312), 0512 (0411-0512)
        const order = [edgeKey("0511", "0611"), edgeKey("0212", "0312"), edgeKey("0411", "0512")];
        const targetFerry = order.find(
          (ek) =>
            !st.markers.boats.has(ek) &&
            !st.markers.burnedFerries.has(ek) &&
            !plTFs.some((p) => this.isStation(p) && FERRIES[ek].pair.includes(p.hexes[0]))
        );
        if (targetFerry) {
          st.markers.burnedFerries.add(targetFerry);
          st.stats.boatsBurnedCount++;
          this.log("江防焚船令", "kmt", `<b>川康江防軍執行焚船令！★${FERRIES[targetFerry].name} 所有木船遭焚毀永久封閉！</b>`);
          this.handoverInitiative("江防焚船令執行完畢");
        } else {
          this.aiExecuteEngageOrMarch(findNearestPair());
        }
      } else if (code === "A" && aiSide === "kmt") {
        // Try Air Strike on any Red TF within 2 hexes of airbase & not in fog
        let airHit = null;
        for (const p of plTFs) {
          for (const ph of p.hexes) {
            if (!HEXES[ph].fog && this.getAirSupportMod("kmt", ph) > 0) {
              airHit = { p, ph };
              break;
            }
          }
          if (airHit) break;
        }
        if (airHit) {
          this.actionAirStrike(airHit.p.id, airHit.ph);
        } else {
          // Attach INTEL via Air Recon
          const trajP = plTFs.find((p) => p.hexes.length > 1 && !HEXES[p.hexes[p.hexes.length - 1]].fog);
          if (trajP) {
            const h = trajP.hexes[trajP.hexes.length - 1];
            if (!trajP.intelHexes.includes(h)) trajP.intelHexes.push(h);
            this.log("空中特務偵察", "kmt", `國軍偵察機發現 <b>${trajP.name}</b> 於 ${hexLabel(h)} 之行蹤，掛上<b>「情報」</b>標記！`);
          }
          this.handoverInitiative("AI 偵察完畢");
        }
      } else if (code === "C" && st.scenarioNum === 3) {
        // Sichuan army tries to march east to Gulin 1406 and exit
        const cand = [...aiTFs].sort(
          (a, b) => bfsDistance(a.hexes[a.hexes.length - 1], "1406").dist - bfsDistance(b.hexes[b.hexes.length - 1], "1406").dist
        )[0];
        if (cand) {
          if (cand.hexes.includes("1406") && cand.intelHexes.length === 0) {
            cand.completed = true;
            cand.hexes = [];
            st.stats.sichuanMovedEast++;
            this.log("川軍東調", "kmt", `<b>${cand.name} 成功東越古藺（1406）開赴黔北戰場（紅方 -3 VP）！</b>`);
          } else {
            this.aiAdvanceToward(cand, "1406", false);
          }
        }
        this.handoverInitiative("川軍東調行動結束");
      } else if ((code === "W" || code === "D" || code === "R") && aiSide === "kmt") {
        // Spawn offmap reinforcement if available
        const off = st.tfs.find((t) => t.offmap && t.side === "kmt");
        if (off) {
          off.offmap = false;
          off.hexes = [off.entryHex || "1607"];
          this.log("敵援進場", "kmt", `國軍增援縱隊 <b>${off.name}</b> 自 <b>${hexLabel(off.hexes[0])}</b> 投入戰場！`);
          const pair = findNearestPair();
          if (pair) this.aiAdvanceToward(off, pair.ph, false);
          this.handoverInitiative("敵援進場完畢");
        } else if (st.scenarioNum === 10 && !st.tfs.some((t) => t.id === "TF-B1")) {
          st.tfs.push({
            id: "TF-B1",
            name: "周渾元追剿重兵",
            side: "kmt",
            stick: "blue",
            hexes: ["1507"],
            offmap: false,
            unidentified: false,
            leaders: ["周渾元"],
            cubes: 6,
            evasive: 0,
            contactHex: null,
            intelHexes: [],
          });
          this.log("周渾元東追", "kmt", `周渾元六塊重兵於 <b>1507 茅台</b> 如夢初醒向東追擊！`);
          this.handoverInitiative("周渾元進場");
        } else {
          this.aiExecuteEngageOrMarch(findNearestPair());
        }
      } else if (aiSide === "red") {
        // Side-switch Scenarios 06 & 11 Red AI!
        this.runRedSolitaireAI(code, aiTFs, plTFs);
      } else if (code === "X" || code === "H") {
        this.aiExecuteEngageOrMarch(findNearestPair());
      } else {
        // T / F / L / N / S: March toward nearest or strategic target, then check handover/continue
        const shortest = [...aiTFs].sort((a, b) => a.hexes.length - b.hexes.length)[0];
        const pair = findNearestPair();
        const mover = shortest && shortest.hexes.length < 12 ? shortest : pair ? pair.a : aiTFs[0];
        const goal = pair ? pair.ph : plTFs[0].hexes[0];
        const didMove = this.aiAdvanceToward(mover, goal, false);
        if (!didMove) {
          this.handoverInitiative("AI 調整防線");
        } else if (d6() >= 4) {
          // After marching, AI either attacks or passes/hands over cleanly so AI doesn't loop infinitely
          this.aiExecuteEngageOrMarch(findNearestPair(), true);
        } else {
          this.handoverInitiative("AI 分進合擊推進完畢");
        }
      }

      this.checkScenarioTriggers();
      this.emit();
      return { ok: true };
    }

    aiExecuteEngageOrMarch(pair, fallbackHandover = false) {
      if (!pair) {
        this.handoverInitiative("無可鎖定目標");
        return;
      }
      const { a, p, ph } = pair;
      // 1) Signals if target has INTEL!
      if (p.intelHexes.length > 0 && p.hexes.length > 1) {
        this.actionSignals(p.id, p.intelHexes[p.intelHexes.length - 1]);
        return;
      }
      // 2) Co-located Engage or Sweep!
      const sharedHex = a.hexes.find((h) => p.hexes.includes(h));
      if (sharedHex) {
        if (this.isStation(p) && p.hexes[0] === sharedHex) {
          this.actionEngage(a.id, p.id, sharedHex);
          return;
        } else if (!this.isStation(p)) {
          this.actionSweep(a.id, p.id, sharedHex);
          return;
        }
      }
      // 3) Otherwise advance directly into target hex!
      const moved = this.aiAdvanceToward(a, ph, false);
      const nowShared = a.hexes.find((h) => p.hexes.includes(h));
      if (nowShared && this.isStation(p) && p.hexes[0] === nowShared) {
        this.actionEngage(a.id, p.id, nowShared);
        return;
      } else if (nowShared && !this.isStation(p)) {
        this.actionSweep(a.id, p.id, nowShared);
        return;
      }
      if (!moved || fallbackHandover) {
        this.handoverInitiative("AI 逼近壓迫完畢");
      } else {
        this.handoverInitiative("AI 推進部署完畢");
      }
    }

    runRedSolitaireAI(code, redTFs, kmtTFs) {
      const st = this.state;
      if (st.scenarioNum === 6) {
        // Guiyang defense (1610) & breakout to 1312 or 1910
        const guiyangGuarded = kmtTFs.some((k) => k.hexes.includes("1610"));
        if (code === "G") {
          const nearG = [...redTFs].sort(
            (a, b) => bfsDistance(a.hexes[a.hexes.length - 1], "1610").dist - bfsDistance(b.hexes[b.hexes.length - 1], "1610").dist
          )[0];
          const targetG = !guiyangGuarded ? "1610" : "1711";
          this.aiAdvanceToward(nearG, targetG, false);
          if (!guiyangGuarded && nearG.hexes.includes("1610")) {
            this.identifyTF(nearG);
            if (!nearG.eliminated) {
              st.vpAdjust -= 10;
              this.endGame("紅軍奇襲攻破空虛的貴陽行營（1610），委員長倉皇出逃！");
              return;
            }
          }
          this.handoverInitiative("紅軍威逼貴陽外圍");
          return;
        }
        // B or T: sprint toward 1312 Guanling or 1910 Huangping
        const exitHex = kmtTFs.some((k) => k.hexes.includes("1411")) ? "1910" : "1312";
        const runner = redTFs.find((r) => r.isHQ) || redTFs[0];
        if (runner.hexes.includes(exitHex)) {
          if (runner.hexes.length > 6) this.contractTrajectory(runner, "紅軍突圍前收攏");
          if (runner.hexes.length <= 6 && runner.intelHexes.length === 0) {
            this.actionBreakout(runner.id);
            return;
          }
        }
        this.aiAdvanceToward(runner, exitHex, true);
        this.handoverInitiative("紅軍穿插迂迴完畢");
        return;
      }

      // Scenario 11: Kunming (0515) feint & Jinsha River crossings (0512, 0611, 0212, 0609 -> 0410 / 0406)
      if (code === "K") {
        const kunmingGuarded = kmtTFs.some((k) => k.hexes.includes("0515"));
        const nearK = [...redTFs].sort(
          (a, b) => bfsDistance(a.hexes[a.hexes.length - 1], "0515").dist - bfsDistance(b.hexes[b.hexes.length - 1], "0515").dist
        )[0];
        this.aiAdvanceToward(nearK, kunmingGuarded ? "0614" : "0515", true);
        if (!kunmingGuarded && nearK.hexes.includes("0515")) {
          this.endGame("昆明省城空虛遭紅軍奇襲攻占！國方追剿體系崩盤！");
          return;
        }
        this.handoverInitiative("紅軍虛晃威逼昆明");
        return;
      }
      if (code === "R") {
        const ferryTargets = [
          { hex: "0512", ek: edgeKey("0411", "0512") },
          { hex: "0611", ek: edgeKey("0511", "0611") },
          { hex: "0212", ek: edgeKey("0212", "0312") },
          { hex: "0609", ek: edgeKey("0608", "0609") },
        ];
        const openF =
          ferryTargets.find((f) => !st.markers.kmtFortFerries.has(f.ek) && !kmtTFs.some((k) => k.hexes.includes(f.hex))) ||
          ferryTargets[0];
        const nearR = [...redTFs].sort(
          (a, b) => bfsDistance(a.hexes[a.hexes.length - 1], openF.hex).dist - bfsDistance(b.hexes[b.hexes.length - 1], openF.hex).dist
        )[0];
        this.aiAdvanceToward(nearR, openF.hex, true);
        if (nearR.hexes.includes(openF.hex)) {
          const need = st.markers.kmtFortFerries.has(openF.ek) ? 12 : 6;
          if (roll2d6().sum >= need || nearR.leaders.includes("陳賡")) {
            st.markers.boats.add(openF.ek);
            this.log("紅軍奪船", "red", `<b>紅軍先鋒於 ★${FERRIES[openF.ek].name} 成功奪取木船（放置「已奪渡船」）！</b>`);
          }
        }
        this.handoverInitiative("紅軍急襲江岸");
        return;
      }
      // T / N / C: Drive toward Jinsha ferry or Huili 0410
      const boatEk = [...st.markers.boats][0];
      const goal = boatEk ? "0410" : "0512";
      const mover = redTFs.find((r) => r.isHQ) || redTFs[0];
      if (mover.hexes.includes("0410") || mover.hexes.includes("0406")) {
        if (mover.hexes.length > 6) this.contractTrajectory(mover, "紅軍過江收尾");
        if (mover.hexes.length <= 6 && mover.intelHexes.length === 0) {
          this.actionBreakout(mover.id);
          return;
        }
      }
      this.aiAdvanceToward(mover, goal, true);
      this.handoverInitiative("紅軍向金沙江疾馳");
    }

    // -----------------------------------------------------------------
    // SCENARIO POLITICAL RULES, END TRIGGERS & LIVE VP DEBRIEFING
    // -----------------------------------------------------------------
    checkGuiyangKunmingPoliticalRules() {
      const st = this.state;
      if (st.scenarioNum === 6) {
        const redAdjGuiyang = st.tfs.some(
          (t) => !t.eliminated && !t.completed && t.side === "red" && t.hexes.some((h) => HEXES["1610"].nb.includes(h))
        );
        const kmtStationGuiyang = st.tfs.some(
          (t) => !t.eliminated && t.side === "kmt" && this.isStation(t) && t.hexes[0] === "1610"
        );
        if (redAdjGuiyang && !kmtStationGuiyang) {
          st.vpAdjust -= 2;
          st.stats.panicTriggers++;
          this.log("委員長驚魂", "red", `<b>【貴陽行營驚魂】</b>紅軍逼近貴陽鄰格而城內無國軍收束點駐防！國方扣除 <b>2 VP</b>！`);
        }
      } else if (st.scenarioNum === 11) {
        const redNearKunming = st.tfs.some(
          (t) => !t.eliminated && !t.completed && t.side === "red" && t.hexes.some((h) => bfsDistance(h, "0515").dist <= 2)
        );
        const yunnanStationKunming = st.tfs.some(
          (t) => !t.eliminated && t.side === "kmt" && t.stick === "white" && this.isStation(t) && t.hexes[0] === "0515"
        );
        if (redNearKunming && !yunnanStationKunming) {
          st.vpAdjust -= 3;
          st.stats.panicTriggers++;
          const mArr = [...st.markers.militia];
          if (mArr.length > 0) st.markers.militia.delete(mArr[mArr.length - 1]);
          this.log("龍雲驚慌抗命", "red", `<b>【龍雲保省城鐵律】</b>紅軍踏入昆明 2 格內而城內無滇軍收束點！扣除 <b>3 VP</b> 並抽走 1 處江防民團！`);
        }
      }
    }

    checkScenarioTriggers() {
      const st = this.state;
      if (!st || st.ended) return;
      const n = st.scenarioNum;
      const redAlive = st.tfs.filter((t) => !t.offmap && !t.eliminated && t.side === "red");
      const kmtAlive = st.tfs.filter((t) => !t.offmap && !t.eliminated && t.side === "kmt");

      // Scenario 10 He Long event reinforcement
      if (
        n === 10 &&
        !st.stats.helongJoined &&
        redAlive.some((t) => t.hexes.includes("2407") || t.hexes.includes("2305"))
      ) {
        st.stats.helongJoined = true;
        st.tfs.push({
          id: "TF-R5",
          name: "賀龍紅二六軍團接應旅",
          side: "red",
          stick: "red",
          hexes: ["2406"],
          offmap: false,
          unidentified: false,
          leaders: ["董振堂"],
          cubes: 3,
          tacOverride: 2,
          evasive: 0,
          contactHex: null,
          intelHexes: [],
        });
        this.log("湘西會師接應", "red", `<b>★ 歷史假想事件觸發！</b>紅軍攻抵湘黔邊境，<b>賀龍、任弼時紅二、六軍團先遣旅</b>於 2406 松桃進場接應（+3 VP）！`);
      }

      // HQ eliminated check (Red player loses immediately if Mao HQ eliminated)
      const hqDead = st.tfs.some((t) => t.isHQ && t.eliminated);
      if (hqDead) {
        this.endGame(st.playerSide === "red" ? "中革軍委中樞縱隊兵力歸 0 潰散！" : "成功殲滅紅軍毛澤東中樞縱隊，追剿大獲全勝！");
        return;
      }

      if (n === 0) {
        const w3 = this.getTF("TF-W3");
        const fought1707 = st.stats.kmtCubesLost > 0 || (w3 && (w3.eliminated || w3.contactHex === "1707"));
        if (fought1707 && redAlive.some((t) => t.hexes.includes("1708"))) {
          this.endGame("恭喜完成《赤水初啼》十步實戰教學！紅軍二渡赤水、攻克婁山關並將紅旗插上遵義城頭！");
        }
      } else if (n === 1) {
        const r4 = this.getTF("TF-R4");
        if (r4 && r4.completed) this.endGame("紅九軍團圓滿完成北岸疑兵任務並成功突圍會合！");
        else if (r4 && r4.eliminated) this.endGame("紅九軍團於烏江北岸孤軍覆沒！");
      } else if (n === 2) {
        const allNorth =
          redAlive.length > 0 &&
          redAlive.every((t) => t.hexes.every((h) => ["0410", "0411", "0312", "0511", "0406", "0510"].includes(h)));
        const huiliStation = redAlive.some((t) => this.isStation(t) && t.hexes[0] === "0410");
        if (allNorth && huiliStation) this.endGame("先遣雙縱隊全數渡過金沙江並穩固控制會理（0410）橋頭堡！");
        else if (st.stats.boatsBurnedCount >= 3 && st.markers.boats.size === 0) this.endGame("金沙江三大渡口木船全遭江防軍焚毀！");
      } else if (n === 3) {
        if (st.stats.sichuanMovedEast >= 2) this.endGame("已有 2 支川軍縱隊突破牽制完成東調古藺！");
        else if (
          st.markers.rv.size === 0 &&
          redAlive.some((t) => this.isStation(t) && ["1006", "1206", "1204"].includes(t.hexes[0]))
        ) {
          this.endGame("川南三處籌糧聯絡點全數啟動並成功建立游擊根據地！");
        }
      } else if (n === 4) {
        const wu = this.getTF("TF-B2");
        if (wu && wu.eliminated) this.endGame("中央軍吳奇偉縱隊於遵義老鴉山被全殲！");
        else if (wu && wu.cubes <= 3 && this.isStation(wu) && ["1709", "1610"].includes(wu.hexes[0]) && redAlive.some((r) => r.hexes.includes("1708"))) {
          this.endGame("紅軍奪克婁山關與遵義，吳奇偉縱隊受創敗退烏江南岸！");
        }
      } else if (n === 5) {
        if (st.stats.redCubesLost + st.stats.kmtCubesLost >= 8) {
          this.endGame("雙方於黔西激戰合計損失達 8 顆兵力木塊，戰役進入收束結算！");
        } else if (
          !st.markers.rv.has("1508") &&
          redAlive.length > 0 &&
          redAlive.every((t) => this.isStation(t) && ["1308", "1406"].includes(t.hexes[0]))
        ) {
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
          const baseCities = ["1708", "1308", "1206", "1508"].filter((cid) =>
            redAlive.some((r) => this.isStation(r) && r.hexes[0] === cid) && !kmtAlive.some((k) => k.hexes.includes(cid))
          );
          if (baseCities.length >= 3) {
            this.endGame(`達成【出口 D：川滇黔邊根據地】！紅軍穩固控制 ${baseCities.map(hexLabel).join("、")}！`);
          }
        }
      }
    }

    endGame(reason) {
      this.state.ended = true;
      this.state.endReason = reason;
      this.state.pendingInitiative = null;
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
        add(`打掉敵軍兵力木塊 (${st.stats.kmtCubesLost} 顆 ×2)`, st.stats.kmtCubesLost * 2);
        add(`擊潰敵軍縱隊 (${st.stats.kmtEliminated} 隊)`, st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost);
      } else if (n === 1) {
        const r4 = this.getTF("TF-R4");
        if (r4 && r4.completed) add("紅九軍團成功完成戰略突圍", 4);
        else if (r4 && !r4.eliminated && st.ended) add("紅九軍團存活至北岸追兵南調", 2);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
        add(`擊潰國軍縱隊 (${st.stats.kmtEliminated} 隊)`, st.stats.kmtEliminated * 2);
        if (r4 && r4.eliminated) add("紅九軍團全滅潰散", -8);
        else add(`紅九軍團戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 3);
      } else if (n === 2) {
        for (const ek of st.markers.boats) {
          add(`奪取 ★${FERRIES[ek].name} 渡船`, ek === edgeKey("0411", "0512") ? 4 : 3);
        }
        const crossed = redOnMap.filter((t) => t.hexes.every((h) => ["0410", "0411", "0312", "0511", "0406"].includes(h))).length;
        add(`完全渡過金沙江之紅軍縱隊 (${crossed} 支)`, crossed * 3);
        if (controlsStation("red", "0410")) add("以收束點控制會理 (0410)", 4);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2);
      } else if (n === 3) {
        if (controlsStation("red", "1204")) add("建立南溪 (1204) 游擊根據地", 3);
        if (controlsStation("red", "1006")) add("建立筠連 (1006) 竹海根據地", 3);
        add(`打掉川軍白木塊 (${st.stats.kmtCubesLost} 顆 ×2)`, st.stats.kmtCubesLost * 2);
        add(`川軍成功東調古藺 (${st.stats.sichuanMovedEast} 支)`, -st.stats.sichuanMovedEast * 3);
        add(`紅／黑方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2);
      } else if (n === 4) {
        if (controlsStation("red", "1707") || redOnMap.some((t) => t.hexes.includes("1708"))) add("攻克婁山關 (1707)", 2);
        if (redOnMap.some((t) => t.hexes.includes("1708")) && !kmtOnMap.some((k) => k.hexes.includes("1708"))) add("控制遵義名城 (1708)", 4);
        add(`打掉黔軍白木塊 (${st.stats.kmtWhiteLost} 顆)`, st.stats.kmtWhiteLost);
        add(`打掉中央軍藍木塊 (${st.stats.kmtBlueLost} 顆 ×2)`, st.stats.kmtBlueLost * 2);
        if (st.stats.wujiangBridgeCut) add("逼使吳奇偉砍斷烏江浮橋", 3);
        add(`擊潰敵軍縱隊 (${st.stats.kmtEliminated} 隊)`, st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2);
      } else if (n === 5) {
        if (redOnMap.length > 0 && redOnMap.every((t) => this.isStation(t) && ["1308", "1406"].includes(t.hexes[0]))) {
          add("全軍安全控制畢節或退抵古藺", 3);
        }
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2 - st.stats.redEliminated * 5);
      } else if (n === 6) {
        // KMT Player!
        const redTookGuiyang = redOnMap.some((r) => r.hexes.includes("1610")) && !kmtOnMap.some((k) => k.hexes.includes("1610"));
        if (!redTookGuiyang) add("保住貴陽行營 (1610) 未失守", 4 + (st.stats.panicTriggers === 0 ? 2 : 0));
        const nonHqHits = st.stats.redCubesLost - st.stats.redHQLost;
        add(`打掉紅軍主力木塊 (${nonHqHits} 顆 ×2)`, nonHqHits * 2);
        add(`打掉毛澤東軍委中樞木塊 (${st.stats.redHQLost} 顆 ×4)`, st.stats.redHQLost * 4);
        const mao = st.tfs.find((t) => t.isHQ);
        if (mao && mao.eliminated) add("徹底擊潰毛澤東軍委中樞！", 12);
        const escaped = st.tfs.filter((t) => t.side === "red" && t.completed);
        for (const e of escaped) add(`${e.name} 完成突圍離場`, e.isHQ ? -5 : -3);
        add(`國方兵力木塊損失 (${st.stats.kmtCubesLost} 顆)`, -st.stats.kmtCubesLost);
      } else if (n === 7) {
        if (st.zhaxiDone) add("完成扎西整編 (1206)", 6);
        const westCnt = redOnMap.filter((t) => t.hexes.every((h) => HEXES[h].col <= 14)).length;
        add(`完全西渡赤水河之縱隊 (${westCnt} 支)`, westCnt * 2);
        add(`打掉川黔軍白木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 3);
        add(`軍委與主力木塊戰損`, -(st.stats.redHQLost * 2 + st.stats.redCubesLost));
      } else if (n === 8) {
        if (controlsStation("red", "0406")) add("攻占西康省城西昌 (0406)", 7);
        else if (controlsStation("red", "0410")) add("控制會理 (0410)", 4);
        const across = redOnMap.filter((t) => t.stick === "red" && t.hexes.every((h) => HEXES[h].prov === "西康" || ["0411", "0312", "0511", "0608"].includes(h))).length;
        add(`渡過金沙江之正規縱隊 (${across} 支)`, Math.min(6, across * 2));
        if (st.stats.airStrikesTaken === 0) add("活用烏蒙永久山霧全程零受空襲", 2);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2);
      } else if (n === 9) {
        if (st.markers.boats.size > 0) add("成功於長江渡口奪取渡船", 3);
        const mao = this.getTF("TF-R3");
        if (mao && mao.completed) add("毛澤東軍委於內江／合川完成北上會師", 6);
        const others = st.tfs.filter((t) => t.side === "red" && t.id !== "TF-R3" && t.completed).length;
        add(`其他主力完成江北會師 (${others} 支)`, others * 3);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2);
      } else if (n === 10) {
        const mao = this.getTF("TF-R3");
        if (mao && (mao.completed || ["2407", "2305", "2508"].some((c) => controlsStation("red", c)))) add("毛澤東軍委進抵湘西完成會師", 6);
        const others = st.tfs.filter((t) => t.side === "red" && t.id !== "TF-R3" && t.completed).length;
        add(`其他正規縱隊完成湘西會師 (${others} 支)`, Math.min(9, others * 3));
        if (st.stats.helongJoined) add("觸發賀龍紅二、六軍團接應進場", 3);
        if (controlsStation("red", "2508")) add("攻克並摧毀芷江空軍基地 (2508)", 4);
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆)`, st.stats.kmtCubesLost);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2);
      } else if (n === 11) {
        // KMT Player!
        if (!redOnMap.some((r) => r.hexes.includes("0515"))) add("保住昆明省城 (0515) 未失守", 3);
        if (!redOnMap.some((r) => r.hexes.includes("0410") || r.hexes.includes("0406"))) add("保住會理與西昌均未陷落", 4);
        add(`執行金沙江毀船封渡 (${st.stats.kmtFortBoatsCount} 處)`, Math.min(4, st.stats.kmtFortBoatsCount));
        const nonHq = st.stats.redCubesLost - st.stats.redHQLost;
        add(`打掉紅軍一般縱隊木塊 (${nonHq} 顆 ×2)`, nonHq * 2);
        add(`打掉毛澤東中樞兵團木塊 (${st.stats.redHQLost} 顆 ×4)`, st.stats.redHQLost * 4);
        const mao = st.tfs.find((t) => t.isHQ);
        if (mao && mao.eliminated) add("全殲毛澤東中樞兵團！", 15);
        for (const e of st.tfs.filter((t) => t.side === "red" && t.completed)) {
          add(`${e.name} 渡過金沙江突圍`, e.isHQ ? -8 : -3);
        }
        add(`國方兵力木塊損失 (${st.stats.kmtCubesLost} 顆)`, -st.stats.kmtCubesLost);
      } else if (n === 12) {
        const mao = this.getTF("TF-R3");
        if (mao && mao.completed) add("軍委縱隊達成開放戰略出口突圍會師", 8);
        const others = st.tfs.filter((t) => t.side === "red" && t.id !== "TF-R3" && t.completed).length;
        add(`隨同完成突圍之正規縱隊 (${others} 支)`, Math.min(12, others * 3));
        const baseCnt = ["1708", "1308", "1206", "1508"].filter((c) => controlsStation("red", c)).length;
        if (baseCnt >= 3) add(`達成【出口 D】控制川滇黔邊 ${baseCnt} 大重鎮`, baseCnt === 4 ? 16 : 12);
        for (const maj of ["1610", "1602", "0515", "1304", "2407"]) {
          if (controlsStation("red", maj)) add(`攻克國軍重鎮 ${hexLabel(maj)}`, 4);
        }
        add(`打掉國軍木塊 (${st.stats.kmtCubesLost} 顆) 與滅隊`, st.stats.kmtCubesLost + st.stats.kmtEliminated * 2);
        add(`紅方木塊戰損 (${st.stats.redCubesLost} 顆)`, -st.stats.redCubesLost * 2);
      }

      const total = items.reduce((s, x) => s + x.pts, 0);
      const tier = this.matchDebriefingTier(st.scenario.debriefing, total);
      return { total, items, tier };
    }

    matchDebriefingTier(debriefingRows, vp) {
      for (let i = 0; i < debriefingRows.length; i++) {
        const [band, text] = debriefingRows[i];
        const mUp = band.match(/(-?\d+)\s*VP\s*以上/);
        if (mUp && vp >= Number(mUp[1])) return { idx: i, band, text };
        const mDown = band.match(/(-?\d+)\s*VP\s*以下/);
        if (mDown && vp <= Number(mDown[1])) return { idx: i, band, text };
        const mRng = band.match(/(-?\d+)\s*至\s*(-?\d+)/);
        if (mRng && vp >= Number(mRng[1]) && vp <= Number(mRng[2])) return { idx: i, band, text };
      }
      return { idx: debriefingRows.length - 1, band: debriefingRows[debriefingRows.length - 1][0], text: debriefingRows[debriefingRows.length - 1][1] };
    }

    getTF(id) {
      return this.state ? this.state.tfs.find((t) => t.id === id) : null;
    }
  }

  window.ChishuiEngine = new Engine();
})();
