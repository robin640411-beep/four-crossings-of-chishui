// -*- coding: utf-8 -*-
/**
 * 《四渡赤水》互動式十步新手教學教練引擎 (tutorial.js v3.1)
 * 對應劇本 00（TUT-0）：《赤水初啼：情報木條、移除軌跡 MP 與梯隊野戰十步演練》
 *  - 狀態驅動（State-Driven）即時偵測每一步操作並自動推進，支援電腦版與手機觸控版
 *  - 100% 演練 v3.1 核心規則：
 *    1. 收束點（圓柱 = 0段）vs 無方向性行軍木條（1..15根）＋四色 10mm 木塊真實人數規模
 *    2. 【1. 行軍佈勢】：免消耗 MP、跨河鋪設不擲骰、原格圓柱換第 1 根木條並可從兩端自由延伸（保留主動權）
 *    3. 【3. 整編／會合】：收束點圓柱專屬啟動桐梓會合點（+2 VP，保留主動權）
 *    4. 將領特技與迷霧：曾希聖【二局破密】對敵軌跡掛上「情報」標記（而未接戰敵圓柱保持「?」未辨識）
 *    5. 【2. 休整收攏（時間推移）】：這才是移動力 MP 的作用！跨河軌跡擲純 1d6 為可用 MP、雙端花 MP 拔木條（無公路上山 2 MP）、拔光後自選任意剛拔除格放置收束點圓柱，並【移交主動權（IC）】！
 *    6. 純正《大西洋追逐戰》非輪流制主動權：觀看國方 AI 連續行動（第 1 動鋪軌保留主動權 ➔ 第 2 動搜索包抄），並由玩家親手擲 2d6【奪取主動權（SI）】！
 *    7. 【4. 情報鎖定】強轉敵軌跡為圓柱 ＆ 親手結算對手奪權反應、見證【主動權失敗計數 +1】
 *    8. 合圍踏入 1707 婁山關（觸發敵圓柱警戒情報與同格友軍協同）
 *    9. 【6. 圍殲交戰】＆ 方案 A【1–3 塊分堆梯隊制】三區山地野戰板 ＋ 野戰後親手擲 1d6【爭奪主動權（VforI）】！
 *   10. 乘勝進占 1708 遵義 ＆ 查閱五階《戰後簡報表》畢業！
 */
(function () {
  "use strict";

  const TOTAL_STEPS = 10;

  const TUT = {
    active: false,
    collapsed: false,
    introAcked: false,
    lastFocusedStepKey: "",
    targetHexes: [],
    targetSelectors: [],
  };

  function getEng() {
    return window.ChishuiEngine;
  }

  function getUI() {
    return window.ChishuiUI;
  }

  function isMobile() {
    return typeof window.innerWidth === "number" && window.innerWidth <= 1024;
  }

  function clearDomHighlights() {
    document.querySelectorAll(".tut-btn-pulse").forEach((el) => {
      el.classList.remove("tut-btn-pulse");
    });
  }

  function applyDomHighlights(selectors) {
    clearDomHighlights();
    let scrolledDock = false;
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      nodes.forEach((el) => {
        if (el.disabled) return;
        el.classList.add("tut-btn-pulse");
        if (!scrolledDock && el.closest("#actionDock")) {
          scrolledDock = true;
          if (typeof el.scrollIntoView === "function") {
            try {
              el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
            } catch (_) {
              // ignore in headless DOM tests
            }
          }
        }
      });
    }
  }

  function evaluateStep(st) {
    const ENG = getEng();
    const UI = getUI();
    const uiSt = UI ? UI.getState() : {};

    const tfR1 = ENG.getTF("TF-R1"); // 林彪、彭德懷 @ 1406 古藺 (8紅塊=8,000人, 移除 4MP, 3+3+2三梯隊)
    const tfR3 = ENG.getTF("TF-R3"); // 陳賡 @ 1706 桐梓 (3紅塊=3,000人, 移除 6MP, 附會合點)
    const tfR4 = ENG.getTF("TF-R4"); // 羅炳輝 @ 1205..1507 跨赤水河 8 根長木條 (4紅塊=4,000人, 固定6MP/跨河1d6)
    const tfW3 = ENG.getTF("TF-W3"); // 王家烈 @ 1508..1908 橫貫黔北 7 根白木條 (5白塊=12,500人, 移除 3MP)
    const tfB2 = ENG.getTF("TF-B2"); // 未辨識國軍北援隊 @ 1610 貴陽

    const battleHappened = Boolean(
      st.stats.kmtCubesLost > 0 || (tfW3 && (tfW3.eliminated || tfW3.contactHex === "1707"))
    );
    // Require a genuinely long sweeping trajectory (>= 8 sticks!) in Step 2!
    const r1Moved = Boolean((tfR1 && !st.marchDraft && tfR1.hexes.length >= 8) || battleHappened);
    if (r1Moved || st.marchDraft || (tfR1 && tfR1.hexes.length > 1)) TUT.introAcked = true;

    const step1Done = TUT.introAcked;
    const step2Done = r1Moved;
    const step3Done = !st.markers.rv.has("1706");
    const step4Done = Boolean(
      (st.leaderUses["曾希聖"] || 0) === 0 || (tfW3 && (tfW3.eliminated || ENG.isStation(tfW3) || tfW3.intelHexes.length > 0))
    );
    const step5Done = Boolean(
      !st.activeTimeLapse && (!tfR4 || ENG.isStation(tfR4) || tfR4.hexes.length < 8 || st.handoverCount >= 1)
    );
    const aiTurnSeen = st.logs.some((l) => l.tag === "AI 行動表" || l.tag === "AI 教學示範");
    const aiSearched = st.logs.some((l) => l.tag === "搜索包抄" && l.side === "kmt");
    const w3Collapsed = Boolean(!tfW3 || tfW3.eliminated || ENG.isStation(tfW3));
    const step6Done = Boolean(step5Done && aiTurnSeen && ((st.initiative === "red" && !st.pendingInitiative) || w3Collapsed));
    const step7Done = Boolean(w3Collapsed && (!st.pendingInitiative || battleHappened));
    const r1Ends = tfR1 && tfR1.hexes.length > 0 ? [tfR1.hexes[0], tfR1.hexes[tfR1.hexes.length - 1]] : [];
    const r1CanReach1707 = Boolean(
      tfR1 &&
        !tfR1.eliminated &&
        (tfR1.hexes.includes("1707") ||
          (tfR1.hexes.length < 15 && r1Ends.some((h) => window.GAME_DATA.hexes["1707"].nb.includes(h))))
    );
    const redIn1707 = r1CanReach1707
      ? Boolean(tfR1 && tfR1.hexes.includes("1707"))
      : st.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "red" && t.hexes.includes("1707"));
    const step8Done = Boolean((!st.marchDraft && redIn1707) || st.battle || battleHappened);
    const step9Done = Boolean(!st.battle && !st.activeTimeLapse && !st.pendingInitiative && battleHappened);
    const redIn1708 = st.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "red" && t.hexes.includes("1708"));
    const step10Done = Boolean(st.ended || (!st.marchDraft && redIn1708 && battleHappened));

    const needAiResume = (stepNum) =>
      stepNum !== 6 &&
      !step10Done &&
      st.mode === "solitaire" &&
      st.initiative === "kmt" &&
      !st.battle &&
      !st.pendingInitiative &&
      !st.activeTimeLapse;

    // -----------------------------------------------------------------
    // STEP 1: 認識收束點（圓柱 = 0段）、無方向 15 木條與四色 10mm 木塊規模
    // -----------------------------------------------------------------
    if (!step1Done) {
      return {
        step: 1,
        focusHex: "1406",
        hexes: ["1406"],
        selectors: ["#tutBtnAck1"],
        title: "認識【收束點圓柱】、【無方向 15 根長木條】與【四色兵力木塊】",
        concept:
          "在《四渡赤水》v3.1 中，<b>收束點（圓柱，算 0 段）</b>代表位置暴露的部隊；<b>行軍木條（每隊最多 15 根，無方向不分頭尾）</b>則是橫跨數百里、讓敵軍摸不清虛實的巨型情報迷陣（看看場上紅九軍團橫跨赤水河的 <b>8 根紅木條</b>與黔軍橫貫黔北的 <b>7 根白木條</b>）！四色 <b>10mm 木塊</b>同時代表真實兵力、<b>移除軌跡的移動力（MP）</b>與野戰梯隊戰力。",
        actionHtml:
          "請觀察古藺（<b>1406</b>）的 <b>R1 紅一軍團圓柱</b>（林彪、彭德懷，<b>8 顆紅木塊 ≈ 8,000 人</b> → 分 3 個梯隊、移除軌跡 <b>4 MP</b>），點擊下方按鈕開始鋪設橫跨川黔的大迂迴長軌！",
        ctaLabel: "▶ 開始第 1 動：選取古藺林彪圓柱",
        onCta: () => {
          TUT.introAcked = true;
          if (UI) UI.selectTF("TF-R1", true);
        },
      };
    }

    // -----------------------------------------------------------------
    // STEP 2: 【1. 行軍佈勢】免花 MP、跨河鋪設不擲骰、雙端自由延伸！
    // -----------------------------------------------------------------
    if (!step2Done) {
      if (needAiResume(2)) {
        return {
          step: 2,
          focusHex: "1406",
          hexes: [],
          selectors: ["#btnAiStep"],
          title: "先讓國方 AI 完成回合取回主動權",
          concept: "只有持有【主動權】的一方可以執行行動。",
          actionHtml: "請點擊下方 <b>【▶ AI 下一步】</b> 取回紅方主動權！",
        };
      }
      if (uiSt.selectedTfId !== "TF-R1" && !st.marchDraft) {
        return {
          step: 2,
          focusHex: "1406",
          hexes: ["1406"],
          selectors: ['[data-tf-card="TF-R1"]'],
          title: "選取古藺（1406）的 R1 紅一軍團圓柱",
          concept: "執行【1. 行軍佈勢】時，會先把原格的收束點圓柱換成第 1 根木條，圓柱則放到展示板圓柱座上。",
          actionHtml: "請點擊地圖上的 <b>1406 古藺（R1 圓柱）</b>，或點下方快捷鈕選取林彪縱隊。",
          ctaLabel: "🎯 選取 1406 古藺 R1 主力",
          onCta: () => UI && UI.selectTF("TF-R1", true),
        };
      }
      if (!st.marchDraft) {
        const shortCount = tfR1 ? ENG.getStickCount(tfR1) : 0;
        return {
          step: 2,
          focusHex: tfR1 && tfR1.hexes.length > 0 ? tfR1.hexes[tfR1.hexes.length - 1] : "1406",
          hexes: shortCount > 0 ? [tfR1.hexes[0], tfR1.hexes[tfR1.hexes.length - 1]] : ["1406", "1506"],
          selectors: ['[data-act-id="march"]'],
          title:
            shortCount > 0
              ? `目前僅鋪 ${shortCount} 根木條太短啦！再次點【1. 行軍佈勢】拉出 9 根大迂迴長軌`
              : "發動【1. 行軍佈勢】：免花 MP 從兩端拉出橫跨川黔 9 根木條大迷陣！",
          concept:
            "核心鐵律：<b>鋪設行軍木條完全不消耗 MP，跨河鋪設也完全不擲骰！</b>只鋪兩三根木條等於告訴敵軍你在哪裡——真正的《大西洋追逐戰》與四渡赤水打法，是<b>一口氣從兩端鋪出 8～12 根長軌跡</b>：既拉高「航跡總數」讓敵軍搜索與空襲落空，又讓敵軍分不清你要西入四川還是東襲婁山關！",
          actionHtml: "請點擊下方行動列的 <b>【1. 行軍佈勢（免MP鋪軌）】</b>！",
        };
      }

      const routePlan = [
        {
          hex: "1506",
          title: "東端跨河（第 2/9 根）：點擊【1506 太平渡】免擲骰渡過赤水河！",
          concept:
            "原格 <b>1406 古藺</b> 的圓柱已換成<b>第 1 根紅木條</b>。跨河鋪設木條<b>完全不需擲骰、不扣 MP</b>（擲骰是在之後「移除跨河軌跡」收束位置時才發生）！",
          action: "請點擊橘框高亮的渡口格 <b>【1506 太平渡（🌉 跨太平渡）】</b>！",
        },
        {
          hex: "1606",
          title: "東端推進（第 3/9 根）：點擊【1606 仁懷】登上赤水東岸！",
          concept: "不要停在岸邊！既然鋪設軌跡 0 MP，我們要一路向東北部深遠迂迴，包抄婁山關側背！",
          action: "請點擊綠框 <b>【1606 仁懷（＋鋪設木條）】</b>！",
        },
        {
          hex: "1605",
          title: "東端北折（第 4/9 根）：延伸至【1605 習水】拉開戰略縱深！",
          concept: "木條越長，之後敵軍搜索或空襲我們時的<b>「航跡總數」</b>就越大、越容易落空（MISS）！",
          action: "請點擊北側綠框 <b>【1605 習水】</b>！",
        },
        {
          hex: "1705",
          title: "遮斷川黔路（第 5/9 根）：延伸至【1705 松坎】切斷北段公路！",
          concept: "紅一軍團木條已繞過桐梓北翼，直插川黔公路咽喉松坎！",
          action: "請點擊東側綠框 <b>【1705 松坎】</b>！",
        },
        {
          hex: "1805",
          title: "翻越婁山東麓（第 6/9 根）：延伸至【1805】大迂迴包抄！",
          concept: "繼續向東翼展開，讓黔軍完全摸不清紅軍主攻方向！",
          action: "請點擊東側綠框 <b>【1805】</b>！",
        },
        {
          hex: "1806",
          title: "進抵婁山關東翼（第 7/9 根）：延伸至【1806 綏陽】完成東路包抄！",
          concept: "東端已悄然抵近婁山關（1707）東側鄰格綏陽！接下來我們要體驗無方向木條最精妙的<b>「從西端反向延伸」</b>！",
          action: "請點擊南側綠框 <b>【1806 綏陽】</b>！",
        },
        {
          hex: "1306",
          title: "★ 雙端延伸驚喜（第 8/9 根）：從西端【1406 古藺】反向鋪往川南【1306 敘永】！",
          concept:
            "看鏡頭已移回西端古藺！<b>因為軌跡無方向不分頭尾，您可以同時從西端往四川延伸製造「紅軍西進川南」的假象！</b>敵軍面對這條橫跨兩省的長蛇陣將徹底迷失！",
          action: "請點擊西側綠框 <b>【1306 敘永（＋鋪設木條）】</b> 從另一端反向延伸！",
        },
        {
          hex: "1206",
          title: "聲東擊西成形（第 9/9 根）：再從西端延伸至滇北【1206 扎西】！",
          concept:
            "一口氣鋪出西起滇北扎西（1206）、中跨赤水太平渡（1506）、東抵黔北綏陽（1806）的 <b>9 根紅木條巨型情報迷霧線</b>——而且消耗了 <b>0 MP</b>！",
          action: "請點擊西側綠框 <b>【1206 扎西】</b> 完成 9 根木條跨省大迷陣！",
        },
      ];

      const legalExts = ENG.getLegalTrajectoryExtensions(tfR1);
      if (tfR1.hexes.length < 9) {
        const nextStep = routePlan.find((s) => !tfR1.hexes.includes(s.hex) && legalExts.some((e) => e.hexId === s.hex));
        if (nextStep) {
          return {
            step: 2,
            focusHex: nextStep.hex,
            hexes: [nextStep.hex],
            selectors: [],
            title: nextStep.title,
            concept: nextStep.concept,
            actionHtml: nextStep.action,
          };
        }
        if (tfR1.hexes.length < 8 && legalExts.length > 0) {
          const fallbackHexes = legalExts.slice(0, 2).map((e) => e.hexId);
          return {
            step: 2,
            focusHex: fallbackHexes[0],
            hexes: fallbackHexes,
            selectors: [],
            title: `繼續延伸長軌跡（目前 ${tfR1.hexes.length}/9 根木條，免花 MP！）`,
            concept: "請從軌跡兩端任一綠框繼續拉長迷霧線至至少 8～9 根木條！",
            actionHtml: `請點選高亮綠框格（如 <b>${fallbackHexes.join(" 或 ")}</b>）繼續鋪設木條！`,
          };
        }
      }

      return {
        step: 2,
        focusHex: "1606",
        hexes: [],
        selectors: ["#btnCommitMarch"],
        title: `壯觀！已完成 ${tfR1.hexes.length} 根木條跨省雙端大迂迴並保留主動權`,
        concept:
          `看地圖上橫跨川滇黔的 <b>${tfR1.hexes.length} 根紅木條（${tfR1.hexes[0]} ↔ ${tfR1.hexes[tfR1.hexes.length - 1]}）</b>！不僅東翼已暗抵婁山關側背，龐大的航跡總數更將在稍後保護紅一軍團免遭國軍搜索命中！`,
        actionHtml: "請點擊下方金色按鈕 <b>【✓ 確認鋪設（保權）】</b> 完成佈勢（紅方繼續保有主動權）！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 3: 收束點圓柱專屬 — 【3. 整編／會合】啟動桐梓會合點 (+2 VP)
    // -----------------------------------------------------------------
    if (!step3Done) {
      if (needAiResume(3)) {
        return {
          step: 3,
          focusHex: "1706",
          hexes: [],
          selectors: ["#btnAiStep"],
          title: "取回紅方主動權",
          concept: "請先執行完國方 AI 回合。",
          actionHtml: "點擊下方 <b>【▶ AI 下一步】</b>。",
        };
      }
      const modalOpen = !document.getElementById("modalBackdrop").classList.contains("hidden");
      if (modalOpen && document.getElementById("mBtnRV")) {
        return {
          step: 3,
          focusHex: "1706",
          hexes: ["1706"],
          selectors: ["#mBtnRV"],
          title: "啟動【1706 桐梓】會合點任務（+2 VP）",
          concept:
            "只有處於<b>收束點（圓柱 = 0段）</b>的縱隊才能執行<b>【3. 整編／會合】</b>（啟動會合點、★封江渡口奪船、1206 扎西整編卸除大搬家、或同格兩枚圓柱互相調撥 10mm 木塊）。",
          actionHtml: "請點擊彈窗中的金色按鈕 <b>【★ 啟動所在格 會合點 任務】</b> 奪取桐梓補給（+2 VP）！",
        };
      }
      if (uiSt.selectedTfId !== "TF-R3") {
        return {
          step: 3,
          focusHex: "1706",
          hexes: ["1706"],
          selectors: ['[data-tf-card="TF-R3"]', "#mChipCycleBtn"],
          title: "切換選取【1706 桐梓】的陳賡收束點圓柱",
          concept:
            "<b>1706 桐梓</b>格內有一枚綠旗<b>「會合點」</b>標記，陳賡幹部先遣團（R3，3 顆紅木塊 ≈ 3,000 人）正以<b>收束點圓柱</b>停駐該格。",
          actionHtml: isMobile()
            ? "請點擊地圖上的 <b>1706 桐梓（R3 圓柱）</b>、左上角<b>「換隊」</b>，或點下方快捷鈕選取陳賡隊！"
            : "請點擊地圖上的 <b>1706 桐梓（R3 陳賡圓柱）</b>，或點左側展示板 R3 卡片！",
          ctaLabel: "🎯 一鍵選取 1706 桐梓陳賡圓柱",
          onCta: () => UI && UI.selectTF("TF-R3", true),
        };
      }
      return {
        step: 3,
        focusHex: "1706",
        hexes: ["1706"],
        selectors: ['[data-act-id="reorg"]'],
        title: "執行收束點專屬行動：【3. 整編／會合】",
        concept: "陳賡隊目前為<b>收束點（圓柱）</b>，因此下方的【3. 整編／會合】已亮起可用！",
        actionHtml: "請點擊下方行動列的 <b>【3. 整編／會合】</b> 按鈕！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 4: 將領特技與情報 — 發動曾希聖【二局破密】往敵軌跡掛上情報！
    // -----------------------------------------------------------------
    if (!step4Done) {
      if (needAiResume(4)) {
        return {
          step: 4,
          focusHex: "1707",
          hexes: [],
          selectors: ["#btnAiStep"],
          title: "取回紅方主動權",
          concept: "請先完成 AI 回合。",
          actionHtml: "點擊下方 <b>【▶ AI 下一步】</b>。",
        };
      }
      const needOpenMobileDrawer = isMobile() && uiSt.mobileTab !== "tfs";
      return {
        step: 4,
        focusHex: "1707",
        hexes: ["1707", "1610"],
        selectors: needOpenMobileDrawer ? ['[data-tab="tfs"]', "#mobileTfChip"] : ['[data-hq-skill="曾希聖"]'],
        title: "將領特技與無線電破譯：發動曾希聖【二局破密】鎖定敵 7 根白木條防線！",
        concept:
          "看橫貫黔北 <b>1508 打鼓新場 ↔ 1707 婁山關 ↔ 1908</b> 的王家烈 <b>7 根白木條長防線（W3）</b>：敵方處於長軌跡迷霧時無法直接圍殲野戰，必須先在其木條掛上<b>「情報」</b>標記！（注意南邊 1610 貴陽的 <b>? 未辨識藍圓柱</b>在真正進野戰或受命中前，永遠保持戰場迷霧不提前翻開！）",
        actionHtml: needOpenMobileDrawer
          ? "手機版請點底部 <b>【🚩 縱隊特技】</b>（或點下方按鈕打開面板），發動總部<b>「★ 曾希聖：二局破密」</b>截獲敵電台掛上情報！"
          : "請點擊左側【縱隊展示板】頂部總部督戰區的 <b>【★ 曾希聖：二局破密 (1)】</b>，直接對婁山關黔軍木條掛上金色<b>「情報」</b>標記！",
        ctaLabel: needOpenMobileDrawer ? "🚩 打開縱隊特技面板" : null,
        onCta: needOpenMobileDrawer ? () => UI && UI.setMobileDrawer("tfs") : null,
      };
    }

    // -----------------------------------------------------------------
    // STEP 5: 【2. 休整收攏（時間推移）】— 移動力 MP 與跨河擲 1d6 拔木條！
    // -----------------------------------------------------------------
    if (!step5Done) {
      if (st.activeTimeLapse) {
        const tl = st.activeTimeLapse;
        if (tl.awaitingStationPick) {
          const pickHex = tl.removedHexes.includes("1606") ? "1606" : tl.removedHexes[tl.removedHexes.length - 1];
          return {
            step: 5,
            focusHex: pickHex,
            hexes: tl.removedHexes,
            selectors: [`[data-pick-st="${pickHex}"]`],
            title: "木條全數拔光！在剛拔除的任意一格放上【收束點圓柱】",
            concept:
              "純正軌跡收束規則：<b>當最後 1 根木條也被拔除時，擁有者可將【收束點（圓柱）】放在本次時間推移剛剛拔除木條的任意一格！</b>我們要過河向東合圍，當然選東岸的仁懷（1606）落腳！",
            actionHtml: `請點擊地圖綠框或下方按鈕 <b>【📍 放於 ${pickHex}】</b> 放置羅炳輝圓柱並移交主動權！`,
          };
        }
        const westOrder = ["1205", "1305", "1404", "1505", "1507"];
        const remEnds = ENG.getRemovableEnds(tl);
        const recEnd = westOrder.map((h) => remEnds.find((e) => e.hexId === h)).find(Boolean) || remEnds[0];
        const recHex = recEnd ? recEnd.hexId : "1205";
        return {
          step: 5,
          focusHex: recHex,
          hexes: remEnds.map((e) => e.hexId),
          selectors: [`[data-tl-rem="${recHex}"]`, "#btnAutoTimeLapse"],
          title: `時間推移拔除長軌舊尾（跨河擲出 ${tl.initialMp} MP，剩 ${tl.mpLeft} MP・場上 ${tfR4.hexes.length} 根）`,
          concept:
            "<b>這才是移動力（MP）的真正用途！</b>R4 原本 <b>8 根紅木條（1205 興文 ↔ 1507 茅台）</b>橫跨赤水河，所以剛擲了<b>純 1d6 作為可用 MP</b>！想把部隊收過赤水河東岸並繼續保持軌跡隱蔽，就一路拔掉<b>川南西岸舊尾（1205→1305→1404 上山跨赤水渡 2MP→1505）</b>！（若把木條全拔光剩 0 根，則可在剛拔除的任意格放圓柱。）",
          actionHtml: `請點擊地圖橘紅框或下方 <b>【✂ 拔 ${recHex}】</b> 逐步拔除西岸舊木條過河（或點【⚡ 自動拔除】）！`,
        };
      }

      if (uiSt.selectedTfId !== "TF-R4") {
        return {
          step: 5,
          focusHex: "1404",
          hexes: ["1205", "1404", "1505", "1607"],
          selectors: ['[data-tf-card="TF-R4"]', "#mChipCycleBtn"],
          title: "選取橫跨赤水河的【R4 羅炳輝 8 根紅木條長軌跡】",
          concept:
            "每支縱隊木條上限只有 <b>15 根</b>。當木條拉得很長、想收回木條並把部隊真正收過河岸時，就要執行<b>時間推移（如【2. 休整收攏】）</b>。看 R4（4 顆紅木塊＝4,000人，平時 6 MP）目前 <b>8 根紅木條（1205 興文 ↔ 1507 茅台）</b>正橫跨赤水河！",
          actionHtml: "請點擊地圖上的 <b>R4 紅木條（如 1404 赤水縣／1205 興文）</b>，或點下方快捷鈕選取羅炳輝紅九軍團。",
          ctaLabel: "🎯 選取 8 根跨河長軌 R4 羅炳輝隊",
          onCta: () => UI && UI.selectTF("TF-R4", true),
        };
      }
      return {
        step: 5,
        focusHex: "1404",
        hexes: ["1205", "1404", "1505"],
        selectors: ['[data-act-id="pass"]'],
        title: "發動【2. 休整收攏】：擲 1d6 拔除 8 根長軌的川南西岸舊尾並移交主動權",
        concept:
          "當軌跡<b>未跨河</b>時直接用木塊公式 MP 拔木條；但<b>只要當前軌跡橫跨河流渡口，時間推移一律改擲純 1d6（1～6 MP）</b>決定能拔掉幾根木條！完成後會將<b>主動權移交對手（IC）</b>。",
        actionHtml: "請點擊下方行動列的 <b>【2. 休整收攏（跨河擲1d6拔木條）】</b>！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 6: 純正非輪流制主動權 — 觀看國方 AI 連續行動 ＆ 玩家親手【奪取主動權（SI）】！
    // -----------------------------------------------------------------
    if (!step6Done) {
      if (st.pendingInitiative) {
        const hasEvBtn = Boolean(document.getElementById("iBtnRollSIEv"));
        return {
          step: 6,
          focusHex: "1606",
          hexes: ["1606"],
          selectors: hasEvBtn ? ["#iBtnRollSIEv", "#iBtnRollSI"] : ["#iBtnRollSI"],
          title: "親手【奪取主動權（SI）】：擲 2d6 ≥ 9 搶回主動權（或放棄奪權拿迴避）！",
          concept:
            "國方第 2 動對仁懷發動【搜索包抄】後，觸發非主動方（我方）的<b>【奪取主動權（SI）】</b>機會！在《大西洋追逐戰》系統中，您可二選一：① <b>擲 2d6 + 失敗計數 + 可選迴避 ≥ 9</b> 搶過主動權（失敗則計數 +1）；或 ② <b>放棄奪權</b>（計數不加）直接讓一支我方縱隊拿取<b>迴避機動</b>！",
          actionHtml: hasEvBtn
            ? "剛才尾隨緊咬讓我方獲得了迴避標記！請點擊金色 <b>【🎲 消耗紅一軍團迴避 (+1) 奪權】</b>（或紅色擲 2d6 按鈕）搶回主動權！"
            : "請點擊彈窗中的紅色按鈕 <b>【🎲 擲 2d6 + 0 奪取主動權】</b> 搶回主動權！",
        };
      }
      if (aiSearched && st.initiative === "kmt") {
        return {
          step: 6,
          focusHex: "1606",
          hexes: ["1606"],
          selectors: ["#btnAiStep"],
          title: "您選擇了放棄奪權拿迴避：讓國方完成收攏交還主動權",
          concept: "放棄奪權拿取迴避標記時，原主動方（國方）會繼續保有主動權執行下一動！",
          actionHtml: "請點擊下方 <b>【▶ AI 下一步】</b> 看國方執行【休整收攏】並將主動權移交我方！",
        };
      }
      if (tfB2 && !ENG.isStation(tfB2)) {
        return {
          step: 6,
          focusHex: "1606",
          hexes: ["1610", "1705"],
          selectors: ["#btnAiStep"],
          title: `虛擬對手連續行動（第 2 動）：貴陽北援軍一口氣鋪出 ${tfB2.hexes.length} 根藍木條並保權！`,
          concept:
            `震撼吧！國方北援軍從貴陽（1610）跨烏江一口氣北上鋪出 <b>${tfB2.hexes.length} 根藍木條長軌</b>追抵松坎（1705）！因為本作不是「一人走一步」的輪流制，<b>行軍佈勢保留主動權，國方將立即再擲骰發動【搜索包抄】</b>——而我們剛才鋪出的 9 根紅木條長軌將把「航跡總數」拉高到 16+ 欄，讓國軍在大山迷霧中撲空！`,
          actionHtml: "請<b>再點一次</b>下方金色按鈕 <b>【▶ AI 下一步】</b>，看國方緊接著發動【搜索包抄】！",
        };
      }
      return {
        step: 6,
        focusHex: "1709",
        hexes: ["1610", "1708"],
        selectors: ["#btnAiStep"],
        title: "非輪流制主動權：觀看貴陽國方 AI 查《行動表》連續長程鋪軌（第 1 動）",
        concept:
          "觀察頂部狀態列：剛才休整收攏將<b>主動權移交（IC）給了【國方】</b>！請記住：<b>誰持有主動權，誰就能連續執行一個又一個行動</b>（AI 鋪設長軌跡後同樣保留主動權繼續擲骰），直到休整移交或被對手奪走主動權！",
        actionHtml: "請點擊下方金色按鈕 <b>【▶ AI 下一步】</b> 觀看貴陽國軍跨烏江長程北援！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 7: 【4. 情報鎖定】強轉敵木條為圓柱 ＆ 親手結算對手奪權、見證【失敗計數 +1】
    // -----------------------------------------------------------------
    if (!step7Done) {
      if (st.pendingInitiative) {
        return {
          step: 7,
          focusHex: "1707",
          hexes: ["1707"],
          selectors: ["#iBtnAiRollSI"],
          title: "結算對手【奪取主動權（SI）】反應，見證【失敗計數 +1】！",
          concept:
            "王家烈已被釘死為 <b>1707 婁山關圓柱</b>！【4. 情報鎖定】結尾同樣觸發<b>奪取主動權（SI）</b>，現在輪到非主動方（國方 AI）擲 <b>2d6 + 失敗計數 ≥ 9</b> 嘗試奪權；當國方擲骰 <b>&lt; 9 失敗</b>時，我方繼續保有主動權，且頂部<b>【失敗計數】會自動升為 +1</b>！",
          actionHtml: "請點擊彈窗中的紅色按鈕 <b>【🎲 擲骰結算國方奪權反應】</b>，並留意頂部【失敗計數】變為 <b>+1</b>！",
        };
      }
      if (needAiResume(7)) {
        return {
          step: 7,
          focusHex: "1707",
          hexes: [],
          selectors: ["#btnAiStep"],
          title: "取回紅方主動權",
          concept: "請先完成 AI 回合。",
          actionHtml: "點擊下方 <b>【▶ AI 下一步】</b>。",
        };
      }
      if (uiSt.actionMode === "signals") {
        return {
          step: 7,
          focusHex: "1707",
          hexes: ["1707"],
          selectors: [],
          title: "點選地圖紅框【1707 婁山關】鎖定王家烈黔軍！",
          concept:
            "看地圖：因為剛才國方北援隊踏入我方仁懷圓柱格也掛上了情報，場上共有 1606 與 1707 兩處敵方情報木條！我們的目標是攻克雄關奪取遵義，請鎖定 <b>1707 婁山關</b>！",
          actionHtml: "請直接點擊地圖上紅框高亮的 <b>【1707 婁山關】</b> 將王家烈強制收束為圓柱！",
        };
      }
      return {
        step: 7,
        focusHex: "1707",
        hexes: ["1508", "1707", "1908"],
        selectors: ['[data-act-id="signals"]'],
        title: "發動【4. 情報鎖定】：一鍵收束王家烈 7 根白木條防線，釘死於 1707 婁山關圓柱！",
        concept:
          "想對敵軍發動決戰【6. 圍殲交戰】進入野戰板，<b>目標必須是收束點（圓柱）</b>！現在曾希聖已在王家烈橫貫黔北的 <b>7 根白木條防線（1508 ↔ 1707 ↔ 1908）</b>掛上「情報」，按下<b>【4. 情報鎖定】</b>即可瞬間拔光他全部 7 根白木條、強制收束為 <b>1707 婁山關圓柱</b>！",
        actionHtml: "請點擊下方行動列的 <b>【4. 情報鎖定（強轉敵圓柱）】</b>！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 8: 鋪設軌跡合圍【1707 婁山關】
    // -----------------------------------------------------------------
    if (!step8Done) {
      if (needAiResume(8)) {
        return {
          step: 8,
          focusHex: "1707",
          hexes: [],
          selectors: ["#btnAiStep"],
          title: "取回紅方主動權",
          concept: "請先完成 AI 回合。",
          actionHtml: "點擊下方 <b>【▶ AI 下一步】</b>。",
        };
      }
      if (st.marchDraft) {
        const draftTF = ENG.getTF(st.marchDraft.tfId);
        const alreadyIn1707 = draftTF && draftTF.hexes.includes("1707");
        return {
          step: 8,
          focusHex: "1707",
          hexes: alreadyIn1707 ? [] : ["1707"],
          selectors: alreadyIn1707 ? ["#btnCommitMarch"] : [],
          title: alreadyIn1707 ? "已踏入 1707 婁山關！確認鋪設木條" : "點擊綠框【1707 婁山關】踏入敵方圓柱同格",
          concept:
            "把木條鋪進含<b>敵方收束點（圓柱）</b>的格子時，我方木條會自動掛上「情報」標記，同時構成同格決戰態勢！（若再把另一支友軍也鋪進 1707，還可自選<b>友軍協同 +2</b>！）",
          actionHtml: alreadyIn1707
            ? "請點擊下方 <b>【✓ 確認鋪設（保權）】</b> 完成合圍部署！"
            : "請點擊地圖上的綠框 <b>【1707 婁山關（＋鋪設木條）】</b>！",
        };
      }
      const selTF = ENG.getTF(uiSt.selectedTfId);
      const wantR1 = r1CanReach1707;
      const readyToMarch1707 = wantR1
        ? selTF && selTF.id === "TF-R1"
        : selTF &&
          selTF.side === "red" &&
          selTF.hexes.length < 15 &&
          [selTF.hexes[0], selTF.hexes[selTF.hexes.length - 1]].some((h) => window.GAME_DATA.hexes["1707"].nb.includes(h));
      if (!readyToMarch1707) {
        const pickId = wantR1 ? "TF-R1" : "TF-R3";
        return {
          step: 8,
          focusHex: "1707",
          hexes: ["1806", "1706", "1707"],
          selectors: [`[data-tf-card="${pickId}"]`, "#mChipCycleBtn"],
          title: "選取東翼已迂迴至綏陽（1806）的林彪主力（R1）準備奇襲婁山關！",
          concept:
            "王家烈 7 根白木條已被釘死為 <b>1707 婁山關圓柱</b>！看我們第 2 步鋪出的 R1 大迂迴長軌東端正好位於鄰格 <b>1806 綏陽</b>——擁有 <b>8 顆紅木塊（3+3+2 三個戰鬥梯隊）</b> 的林彪主力隨時可從東翼殺入婁山關！",
          actionHtml: "請點選 <b>R1（1806 綏陽端點）</b> 或點下方快捷鈕一鍵選取林彪主力。",
          ctaLabel: `🎯 選取 ${pickId === "TF-R1" ? "R1 紅一軍團（8塊・三梯隊）" : "R3 陳賡幹部團"}`,
          onCta: () => UI && UI.selectTF(pickId, true),
        };
      }
      return {
        step: 8,
        focusHex: "1707",
        hexes: ["1707"],
        selectors: ['[data-act-id="march"]'],
        title: "免花 MP 鋪設木條踏入雄關【1707 婁山關】",
        concept: "鋪設木條不消耗 MP！直接將軌跡延伸踏入 <b>1707 婁山關</b> 即可與王家烈圓柱同格接戰。",
        actionHtml: "請點擊下方 <b>【1. 行軍佈勢】</b>，點選 <b>1707 婁山關</b> 後按確認鋪設！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 9: 【6. 圍殲交戰】＆ 方案 A【1–3 塊分堆梯隊制】三區山地野戰板 ＋ 親手【爭奪主動權（VforI）】！
    // -----------------------------------------------------------------
    if (!step9Done) {
      if (st.pendingInitiative) {
        return {
          step: 9,
          focusHex: "1707",
          hexes: ["1707"],
          selectors: ["#iBtnRollVie", "#iBtnAiRollSI", "#iBtnRollSI"],
          title: "山地野戰結束：親手擲 1d6【爭奪主動權（VforI）】！",
          concept:
            "婁山關野戰結束後，存活參戰縱隊皆收束為圓柱，並觸發<b>【爭奪主動權（VforI）】</b>：主動方（我方）擲純 <b>1d6</b>（<b>平手由我方保住主動權！</b>），非主動方（國方 AI）則擲 <b>1d6 + 剛才第 7 步累積的失敗計數(+1)</b>！",
          actionHtml: "請點擊彈窗中的紅色按鈕 <b>【🎲 擲我方 1d6 結算爭奪主動權】</b>！",
        };
      }
      if (st.activeTimeLapse) {
        return {
          step: 9,
          focusHex: "1707",
          hexes: [],
          selectors: ["#btnAutoTimeLapse"],
          title: "完成交戰後時間推移",
          concept: "點擊自動拔除完成收攏。",
          actionHtml: "請點擊下方 <b>【⚡ 自動拔除】</b>。",
        };
      }

      if (st.battle) {
        const b = st.battle;
        if (b.phase === "fire") {
          const hasFlankBtn = Boolean(document.getElementById("bBtnFireFlank"));
          return {
            step: 9,
            focusHex: "1707",
            hexes: ["1707"],
            selectors: hasFlankBtn ? ["#bBtnFireFlank", "#bBtnFire"] : ["#bBtnFire"],
            title: `三區梯隊山地野戰板（第 ${b.round}/${b.maxRounds} 輪）：全梯隊開火${hasFlankBtn ? "＋近戰穿插！" : "！"}`,
            concept:
              "看野戰板：縱隊木塊按 <b>每 3 顆一組</b> 分為多個<b>「戰鬥梯隊」</b>（如 8 塊分為 <b>3+3+2 三個梯隊</b>，木塊數直接等於火力 <b>+3/+3/+2</b>，第 1 主力梯隊再加將領戰術值）！四段射程（極遠 3d6取低2／遠距與近距 2d6／貼近 3d6取高2），總和 <b>9–11 拔敵梯隊 1 塊、≥12 拔 2 塊</b>！",
            actionHtml: hasFlankBtn
              ? "紅軍梯隊已逼近近區／貼近區！請點擊金色 <b>【★ 開火＋近戰穿插】</b> 無視掩護重創黔軍梯隊！"
              : "您可自由切換各梯隊集火目標，接著點擊紅色 <b>【🎲 全梯隊開火射擊】</b>！",
          };
        }
        if (b.phase === "maneuver") {
          return {
            step: 9,
            focusHex: "1707",
            hexes: ["1707"],
            selectors: ["#bBtnAdv", "#bBtnCommitOrders"],
            title: "梯隊機動步驟：慢速方先動、快速方後動！",
            concept:
              "對齊原版機動鐵律：<b>移動力較慢的一方必須先決定各梯隊進退與掩護，快速方看清後再後動反應！</b>推進至紅方近區或共同貼近區即可拉近射程並解鎖紅軍名將【近戰穿插】！",
            actionHtml: "我方兵力與速度全面佔優！請點擊 <b>【▲ 全梯隊推進一區】</b> 壓上山頭！",
          };
        }
        return {
          step: 9,
          focusHex: "1707",
          hexes: ["1707"],
          selectors: ["#bBtnNextRound"],
          title: "脫離戰鬥或乘勝追擊步驟",
          concept:
            "每輪機動後，劣勢方可擲 <b>2d6 ≥ 9 嘗試脫離戰鬥</b>（全在遠區 +2、敵逼近 −1、較慢 −1；失敗還可消耗迴避撤出遠區 1 個梯隊）。目前我方大佔上風，當然繼續追殲！",
          actionHtml: "請點擊紅色按鈕 <b>【⚔ 繼續下一輪交戰】</b> 擴大戰果！",
        };
      }

      if (needAiResume(9)) {
        return {
          step: 9,
          focusHex: "1707",
          hexes: [],
          selectors: ["#btnAiStep"],
          title: "取回紅方主動權發起總攻",
          concept: "請先完成 AI 回合。",
          actionHtml: "點擊下方 <b>【▶ AI 下一步】</b>。",
        };
      }

      const r1In1707 = tfR1 && !tfR1.eliminated && tfR1.hexes.includes("1707");
      const selTF = ENG.getTF(uiSt.selectedTfId);
      const selIn1707 = selTF && selTF.side === "red" && selTF.hexes.includes("1707");
      if (!selIn1707) {
        const attacker = r1In1707 ? tfR1 : st.tfs.find((t) => !t.offmap && !t.eliminated && t.side === "red" && t.hexes.includes("1707"));
        return {
          step: 9,
          focusHex: "1707",
          hexes: ["1707"],
          selectors: attacker ? [`[data-tf-card="${attacker.id}"]`] : [],
          title: "選取位於【1707 婁山關】的紅軍攻堅縱隊",
          concept: "發動【6. 圍殲交戰】前，請先選中與敵方收束點（圓柱）同格的己方縱隊。",
          actionHtml: "請點選位於 1707 的紅軍縱隊，或點下方按鈕一鍵選取！",
          ctaLabel: "🎯 選取婁山關紅軍攻堅主力",
          onCta: () => attacker && UI && UI.selectTF(attacker.id, true),
        };
      }

      return {
        step: 9,
        focusHex: "1707",
        hexes: ["1707"],
        selectors: ['[data-act-id="engage"]'],
        title: "發動決戰：【6. 圍殲交戰】展開三區梯隊山地野戰板！",
        concept:
          "打敵方「木條軌跡」用【5. 搜索包抄】；打同格敵方<b>「收束點（圓柱）」</b>則用<b>【6. 圍殲交戰】</b>！系統會先對我方帶情報軌跡做<b>行動中斷檢定</b>，通過後按<b>航跡總數</b>擲《圍殲表》展開梯隊野戰（野戰結束後雙方參戰縱隊皆自動收束為圓柱）！",
        actionHtml: "請點擊下方行動列的 <b>【6. 圍殲交戰（打同格敵圓柱）】</b>！",
      };
    }

    // Safety fallback if an Initiative modal opens during Step 2..5, 8, or 10
    if (st.pendingInitiative) {
      return {
        step: step9Done ? 10 : step7Done ? 8 : 5,
        focusHex: "1707",
        hexes: [],
        selectors: ["#iBtnRollSI", "#iBtnAiRollSI", "#iBtnRollVie"],
        title: "先完成主動權擲骰檢定",
        concept: "每次行動結尾的主動權檢定若失敗，【主動權失敗計數】會 +1；一旦易手則歸 0。",
        actionHtml: "請點擊彈窗中的紅色擲骰按鈕完成主動權檢定！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 10: 乘勝進占遵義 1708 ＆ 查閱五階《戰後簡報表》畢業！
    // -----------------------------------------------------------------
    if (!step10Done) {
      if (st.mode === "solitaire" && st.initiative === "kmt" && !st.battle && !st.pendingInitiative && !st.activeTimeLapse) {
        return {
          step: 10,
          focusHex: "1708",
          hexes: ["1708"],
          selectors: ["#btnAiStep"],
          title: "野戰後爭奪主動權：讓國方完成回合再奪遵義！",
          concept:
            "山地野戰結束後雙方存活縱隊皆收束為圓柱，並各擲 1d6 進行<b>【爭奪主動權（VforI）】</b>（非主動方加上失敗計數）。剛才由國方爭得主動權（計數隨之歸 0）。",
          actionHtml: "請點擊下方 <b>【▶ AI 下一步】</b>，取回主動權後立即進軍 <b>1708 遵義</b>！",
        };
      }
      if (st.marchDraft) {
        const draftTF = ENG.getTF(st.marchDraft.tfId);
        const reached1708 = draftTF && draftTF.hexes.includes("1708");
        return {
          step: 10,
          focusHex: "1708",
          hexes: reached1708 ? [] : ["1708"],
          selectors: reached1708 ? ["#btnCommitMarch"] : [],
          title: reached1708 ? "紅旗插上遵義城！確認鋪設完成教學" : "鋪設木條南下進占【1708 遵義】",
          concept: "由 1707 婁山關南下 <b>1708 遵義</b> 免花 MP 直接鋪設木條即可！",
          actionHtml: reached1708
            ? "請點擊下方 <b>【✓ 確認鋪設（保權）】</b> 完成《赤水初啼》最終勝利目標！"
            : "請點擊地圖南側綠框名城 <b>【1708 遵義（＋鋪設木條）】</b>！",
        };
      }
      const selTF = ENG.getTF(uiSt.selectedTfId);
      const selAt1707 = selTF && selTF.side === "red" && selTF.hexes.includes("1707");
      if (!selAt1707) {
        const nearZunyi = st.tfs.find((t) => !t.offmap && !t.eliminated && t.side === "red" && t.hexes.includes("1707")) || tfR1;
        if (nearZunyi && uiSt.selectedTfId !== nearZunyi.id) {
          return {
            step: 10,
            focusHex: "1708",
            hexes: ["1707", "1708"],
            selectors: [`[data-tf-card="${nearZunyi.id}"]`],
            title: "選取婁山關得勝紅軍準備進占【1708 遵義】",
            concept: "野戰獲勝後，我方主力已在 1707 婁山關收束為圓柱！",
            actionHtml: "請點選 1707 的紅軍圓柱，或點下方快捷鈕選取主力。",
            ctaLabel: "🎯 選取 1707 婁山關得勝紅軍",
            onCta: () => UI && UI.selectTF(nearZunyi.id, true),
          };
        }
      }
      return {
        step: 10,
        focusHex: "1708",
        hexes: ["1707", "1708"],
        selectors: ['[data-act-id="march"]'],
        title: "最後一步：乘勝南下奪取黔北首府【1708 遵義】！",
        concept:
          "《四渡赤水》全圖 375 格完全開放不畫禁區框線，每個劇本皆由<b>歷史勝利目標（VP）</b>與五階敘事<b>《戰後簡報表》</b>評定戰果！",
        actionHtml:
          "請點擊下方 <b>【1. 行軍佈勢】</b>，將木條延伸進占 <b>1708 遵義</b> 並確認鋪設！",
      };
    }

    // -----------------------------------------------------------------
    // GRADUATED!
    // -----------------------------------------------------------------
    return {
      step: 10,
      graduated: true,
      focusHex: "1708",
      hexes: ["1708"],
      selectors: ["#btnShowEndDebrief", "#vpPill"],
      title: "🎉 恭喜畢業！您已完全掌握《四渡赤水》v3.1 核心精髓！",
      concept:
        "您已親手演練：<b>非輪流制連續行動與三大主動權機制（IC 移交／SI 奪權與拿迴避／VforI 爭權與失敗計數）</b>、<b>收束點圓柱（0段）與無方向 15 根情報木條</b>、<b>免花 MP 雙端鋪軌</b>、<b>四色 10mm 真實兵力木塊與時間推移拔木條（跨河擲純 1d6 MP、拔光自選落腳格）</b>、以及<b>方案 A「1–3 塊分堆梯隊制」三區山地野戰板</b>！",
      actionHtml:
        "現在可點選 <b>【查閱《戰後簡報表》】</b> 檢視五階歷史敘事評級，或直接出征正式劇本 <b>#01《孤軍唱空城》</b>！",
      ctaLabel: "📜 查閱《戰後簡報表》",
      onCta: () => UI && UI.openDebrief(),
      secondaryCtaLabel: "⚔ 出征劇本 01《孤軍唱空城》",
      onSecondaryCta: () => UI && UI.loadScenario(1),
    };
  }

  function renderCoach() {
    const el = document.getElementById("tutorialCoach");
    const ENG = getEng();
    const UI = getUI();
    if (!el || !ENG || !ENG.state) return;

    const st = ENG.state;
    const isTutScenario = st.scenarioNum === 0;
    TUT.active = isTutScenario;

    if (!isTutScenario) {
      el.classList.add("hidden");
      document.body.classList.remove("tut-modal-open");
      TUT.targetHexes = [];
      TUT.targetSelectors = [];
      clearDomHighlights();
      return;
    }

    const info = evaluateStep(st);
    TUT.targetHexes = info.hexes || [];
    TUT.targetSelectors = info.selectors || [];

    const modalOpen = !document.getElementById("modalBackdrop").classList.contains("hidden");
    el.classList.remove("hidden");
    el.classList.toggle("over-modal", modalOpen);
    document.body.classList.toggle("tut-modal-open", modalOpen && !TUT.collapsed);

    const stepKey = `${info.step}-${info.focusHex || ""}-${info.graduated ? "grad" : "run"}`;
    if (TUT.lastFocusedStepKey !== stepKey) {
      TUT.lastFocusedStepKey = stepKey;
      if (!modalOpen && info.focusHex && UI) {
        UI.focusHex(info.focusHex);
      }
    }

    if (TUT.collapsed) {
      el.innerHTML = `
        <div class="tut-collapsed-bar" id="tutBtnExpand">
          <span class="tut-step-pill">🎓 教學 ${info.step}/${TOTAL_STEPS}</span>
          <span class="tut-col-title">${info.title}</span>
          <button class="tut-mini-btn">展開指引 ▾</button>
        </div>
      `;
      document.getElementById("tutBtnExpand").onclick = () => {
        TUT.collapsed = false;
        sync();
      };
      applyDomHighlights(TUT.targetSelectors);
      return;
    }

    let dotsHtml = "";
    for (let i = 1; i <= TOTAL_STEPS; i++) {
      const cls = info.graduated || i < info.step ? "done" : i === info.step ? "current" : "";
      dotsHtml += `<span class="tut-dot ${cls}"></span>`;
    }

    el.innerHTML = `
      <div class="tut-hdr">
        <div class="tut-hdr-left">
          <span class="tut-step-pill">${info.graduated ? "🎓 教學完成" : `🎓 步驟 ${info.step} / ${TOTAL_STEPS}`}</span>
          <div class="tut-dots">${dotsHtml}</div>
        </div>
        <div class="tut-hdr-btns">
          <button class="tut-mini-btn" id="tutBtnCollapse" title="暫時收合教學卡片看全圖">收合 ▴</button>
          <button class="tut-mini-btn" id="tutBtnReset" title="從第 1 步重新演練教學劇本">重練</button>
          <button class="tut-mini-btn tut-exit-btn" id="tutBtnExit" title="結束教學並前往劇本 01">結束教學 ✕</button>
        </div>
      </div>
      <div class="tut-body">
        <div class="tut-title">${info.title}</div>
        <div class="tut-concept">${info.concept}</div>
        <div class="tut-action">👉 ${info.actionHtml}</div>
        ${
          info.ctaLabel || info.secondaryCtaLabel
            ? `<div class="tut-cta-row">
                ${info.ctaLabel ? `<button class="btn-brass tut-cta-btn" id="tutBtnAck1">${info.ctaLabel}</button>` : ""}
                ${
                  info.secondaryCtaLabel
                    ? `<button class="btn-crimson tut-cta-btn" id="tutBtnSec">${info.secondaryCtaLabel}</button>`
                    : ""
                }
              </div>`
            : ""
        }
      </div>
    `;

    document.getElementById("tutBtnCollapse").onclick = () => {
      TUT.collapsed = true;
      sync();
    };
    document.getElementById("tutBtnReset").onclick = () => {
      startTutorial();
    };
    document.getElementById("tutBtnExit").onclick = () => {
      TUT.active = false;
      if (UI) UI.loadScenario(1);
    };
    if (info.onCta && document.getElementById("tutBtnAck1")) {
      document.getElementById("tutBtnAck1").onclick = () => {
        info.onCta();
        if (UI) UI.renderAll();
      };
    }
    if (info.onSecondaryCta && document.getElementById("tutBtnSec")) {
      document.getElementById("tutBtnSec").onclick = () => {
        info.onSecondaryCta();
      };
    }

    applyDomHighlights(TUT.targetSelectors);
  }

  function computeTargetHexes() {
    const ENG = getEng();
    if (!ENG || !ENG.state || ENG.state.scenarioNum !== 0) return [];
    const info = evaluateStep(ENG.state);
    return info.hexes || [];
  }

  function startTutorial() {
    TUT.active = true;
    TUT.collapsed = false;
    TUT.introAcked = false;
    TUT.lastFocusedStepKey = "";
    const ENG = getEng();
    if (ENG && ENG.state) ENG.state.mode = "solitaire";
    const UI = getUI();
    if (UI) {
      UI.loadScenario(0);
    }
  }

  function sync() {
    renderCoach();
  }

  window.ChishuiTutorial = {
    start: startTutorial,
    sync,
    getTargetHexes: computeTargetHexes,
    isActive: () => Boolean(getEng() && getEng().state && getEng().state.scenarioNum === 0),
    getState: () => TUT,
  };
})();
