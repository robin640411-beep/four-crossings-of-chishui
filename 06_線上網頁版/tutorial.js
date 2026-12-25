// -*- coding: utf-8 -*-
/**
 * 《四渡赤水》互動式十步新手教學教練引擎 (tutorial.js v2.7)
 * 對應劇本 00（TUT-0）：《赤水初啼：木條、圓柱與跨河野戰十步演練》
 *  - 狀態驅動（State-Driven）即時偵測玩家每一步操作並自動推進，支援電腦版與手機觸控版
 *  - 提供地圖六角格動態金色雙環高亮（SVG Spotlight）與介面按鈕脈衝指引（UI Pulse）
 *  - 涵蓋全部核心規則：收束點（圓柱）、15根木條與10mm木塊移動力公式、跨河擲骰與上山2MP、
 *    整編／會合點、將領特技破譯迷霧、跨河休整收攏舊岸尾巴、虛擬對手AI行動表、
 *    情報鎖定與主動權失敗計數(+1)、同格協同、圍殲伏擊與三區山地野戰板、戰後簡報表結算。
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

  /**
   * 依據引擎即時狀態計算當前教學步驟（1..10）與動態子指引
   */
  function evaluateStep(st) {
    const ENG = getEng();
    const UI = getUI();
    const uiSt = UI ? UI.getState() : {};

    const tfR1 = ENG.getTF("TF-R1"); // 林彪、彭德懷 @ 1406 古藺 (3塊, 5MP)
    const tfR3 = ENG.getTF("TF-R3"); // 陳賡 @ 1706 桐梓 (2塊, 6MP, 附RV)
    const tfR4 = ENG.getTF("TF-R4"); // 羅炳輝 @ 1405->1506 跨土城渡 (2塊, 6MP)
    const tfW3 = ENG.getTF("TF-W3"); // 王家烈 @ 1708->1707 婁山關 (附情報)
    const tfB2 = ENG.getTF("TF-B2"); // 未辨識中央軍 @ 1709 息烽

    const r1Moved = Boolean(tfR1 && !st.marchDraft && tfR1.hexes.some((h) => h !== "1406"));
    if (r1Moved || st.marchDraft) TUT.introAcked = true;

    const step1Done = TUT.introAcked;
    const step2Done = r1Moved;
    const step3Done = !st.markers.rv.has("1706");
    const step4Done = Boolean(!tfB2 || !tfB2.unidentified);
    const step5Done = Boolean(!tfR4 || tfR4.hexes.length <= 1 || st.handoverCount >= 1);
    const aiTurnSeen = st.logs.some((l) => l.tag === "AI 行動表" || l.tag === "AI 教學示範");
    const step7Done = Boolean(!tfW3 || tfW3.eliminated || ENG.isStation(tfW3));
    const step6Done = Boolean(step5Done && aiTurnSeen && (st.initiative === "red" || step7Done));

    const battleHappened = Boolean(
      st.stats.kmtCubesLost > 0 || (tfW3 && (tfW3.eliminated || tfW3.contactHex === "1707"))
    );
    const redIn1707 = st.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "red" && t.hexes.includes("1707"));
    const step8Done = Boolean((!st.marchDraft && redIn1707) || st.battle || battleHappened);
    const step9Done = Boolean(!st.battle && battleHappened);
    const redIn1708 = st.tfs.some((t) => !t.offmap && !t.eliminated && t.side === "red" && t.hexes.includes("1708"));
    const step10Done = Boolean(st.ended || (!st.marchDraft && redIn1708 && battleHappened));

    // Helper when player unexpectedly handed initiative to KMT AI during a Red tutorial step
    const needAiResume = (stepNum) =>
      stepNum !== 6 &&
      !step10Done &&
      st.mode === "solitaire" &&
      st.initiative === "kmt" &&
      !st.battle &&
      !st.pendingInitiative;

    // -----------------------------------------------------------------
    // STEP 1: 認識收束點（圓柱）、15根木條與 10mm 木塊移動力公式
    // -----------------------------------------------------------------
    if (!step1Done) {
      return {
        step: 1,
        focusHex: "1406",
        hexes: ["1406"],
        selectors: ["#tutBtnAck1"],
        title: "認識【收束點圓柱】與【10mm 木塊移動力】",
        concept:
          "本遊戲不使用傳統兵力算子！每支縱隊擁有 <b>1 枚收束點（圓柱，定位於單一格算 0 段木條）</b> 與最多 <b>15 根行軍木條</b>。縱隊規模以 <b>10mm 木塊數 N</b> 表示：<b>陸地基礎 MP = max(2, 7 − N)</b>（完成扎西整編後紅木條永久 <b>+1 MP</b>）。",
        actionHtml:
          "請觀察古藺（<b>1406</b>）的 <b>R1 紅一三軍團主力圓柱</b>（林彪、彭德懷，3 顆紅木塊 → 7−3+1 = <b>5 MP</b>），點擊下方按鈕開始實戰演練！",
        ctaLabel: "▶ 開始第 1 動：選取古藺林彪圓柱",
        onCta: () => {
          TUT.introAcked = true;
          if (UI) {
            UI.selectTF("TF-R1", true);
          }
        },
      };
    }

    // -----------------------------------------------------------------
    // STEP 2: 1. 行軍佈勢 ＋ 跨河擲骰二渡赤水 ＋ 無公路上山 2 MP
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
          title: "行軍佈勢與跨河擲骰（先選取古藺 R1 圓柱）",
          concept: "鋪設第一根木條時，會將場上的【收束點圓柱】收回展示板圓柱座，改以木條延伸軌跡。",
          actionHtml: "請點擊地圖上的 <b>1406 古藺（R1 圓柱）</b>，或點下方快捷鈕選取林彪縱隊。",
          ctaLabel: "🎯 選取 1406 古藺 R1 主力",
          onCta: () => UI && UI.selectTF("TF-R1", true),
        };
      }
      if (!st.marchDraft) {
        return {
          step: 2,
          focusHex: "1406",
          hexes: ["1406", "1506"],
          selectors: ['[data-act-id="march"]'],
          title: "發動【1. 行軍佈勢】準備二渡赤水",
          concept:
            "<b>行軍佈勢</b>不會移交主動權！只要場上木條未滿 15 根，您可以連續鋪設木條調動多支縱隊。",
          actionHtml: "請點擊畫面下方行動列的 <b>【1. 行軍佈勢】</b> 按鈕開始鋪設木條！",
        };
      }
      if (uiSt.pendingRiverTargetHex) {
        return {
          step: 2,
          focusHex: "1506",
          hexes: ["1506"],
          selectors: ["#btnRollRiver"],
          title: "跨河核心規則：鋪設跨河木條須【擲 1d6 渡河骰】！",
          concept:
            "陸地行軍使用固定公式 MP；但<b>只要跨越河流渡口</b>，就不再用陸地 MP，改擲 <b>1d6 決定本次渡河移動力</b>（1–2塊輕兵 +1／3–4塊標準 ±0／5+塊重兵 −1，保底 1 MP）。",
          actionHtml: "請點擊下方紅色的 <b>【🎲 擲渡河骰跨 太平渡】</b> 跨越赤水河！（林彪特技我們留到後面再用）",
        };
      }
      const has1506 = tfR1.hexes.includes("1506");
      const has1606 = tfR1.hexes.includes("1606");
      if (!has1506) {
        return {
          step: 2,
          focusHex: "1506",
          hexes: ["1506"],
          selectors: [],
          title: "點擊橘框渡口格【1506 太平渡】跨越赤水河",
          concept: "地圖上<b>橘色高亮格</b>代表跨河渡口（需擲渡河骰）；<b>綠色高亮格</b>代表同岸陸地推進。",
          actionHtml: "請直接點擊地圖上閃爍的 <b>【1506 太平渡】</b>（🎲跨河 太平渡）！",
        };
      }
      if (!has1606 && st.marchDraft.mpLeft >= 2) {
        return {
          step: 2,
          focusHex: "1606",
          hexes: ["1606"],
          selectors: ["#btnCommitMarch"],
          title: "高程地形消耗：無公路上山消耗【2 MP】",
          concept:
            "平地、下山、沿公路上山或黑木條游擊隊上山皆為 <b>1 MP</b>；但由 1506 太平渡（1級谷地）爬上 <b>1606 仁懷（2級山地，無公路）</b> 屬於<b>無公路上山，需消耗 2 MP</b>！",
          actionHtml:
            "您還有充足渡河 MP！請點擊東側綠框 <b>【1606 仁懷（-2 MP 上山）】</b> 推進上岸，再點【✓ 確認鋪設】。",
        };
      }
      return {
        step: 2,
        focusHex: tfR1.hexes[tfR1.hexes.length - 1],
        hexes: [],
        selectors: ["#btnCommitMarch"],
        title: "完成鋪設木條並保留主動權",
        concept:
          "觀察地圖：R1 已從單點圓柱展開為 <b>紅木條軌跡</b>（最新一格標示「▶ 最新」），圓柱則停放於展示板圓柱座上！",
        actionHtml: "請點擊下方金色按鈕 <b>【✓ 確認鋪設】</b> 完成本次行軍（紅方繼續保有主動權）！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 3: 收束點圓柱專屬 — 3. 整編／會合 啟動桐梓會合點 (+2 VP)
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
            "只有處於<b>收束點（圓柱）</b>狀態的縱隊才能執行<b>【3. 整編／會合】</b>（包含：啟動會合點籌糧／疑兵、★渡口奪取渡船、1206 扎西整編、同格圓柱調撥 10mm 木塊）。",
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
            "<b>1706 桐梓</b>格內有一枚綠色旗幟<b>「會合點」</b>標記，且陳賡先遣隊（R3）正以<b>收束點圓柱</b>停駐該格。",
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
        concept: "陳賡隊目前為<b>收束點（圓柱，0根木條）</b>，因此下方的【3. 整編／會合】已亮起可用！",
        actionHtml: "請點擊下方行動列的 <b>【3. 整編／會合】</b> 按鈕！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 4: 將領一次性特技 — 曾希聖【二局破密】揭開未辨識敵軍迷霧
    // -----------------------------------------------------------------
    if (!step4Done) {
      if (needAiResume(4)) {
        return {
          step: 4,
          focusHex: "1709",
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
        focusHex: "1709",
        hexes: ["1709"],
        selectors: needOpenMobileDrawer ? ['[data-tab="tfs"]', "#mobileTfChip"] : ['[data-hq-skill="曾希聖"]'],
        title: "將領特技與戰場迷霧：發動曾希聖【二局破密】",
        concept:
          "烏江南岸 <b>1709 息烽</b> 有一枚標著<b>「?」的未辨識藍圓柱（B2）</b>。單人劇本中，敵軍在交戰或破譯前隱藏真實兵力與將領；每位歷史將領皆有扭轉戰局的<b>一次性特技</b>！",
        actionHtml: needOpenMobileDrawer
          ? "手機版請點擊底部導覽列的 <b>【🚩 縱隊特技】</b>（或點下方按鈕打開面板），接著發動<b>「★ 曾希聖：二局破密」</b>！"
          : "請點擊左側【縱隊展示板】頂部總部督戰區的 <b>【★ 曾希聖：二局破密 (1)】</b>，截獲密電揭開 1709 敵軍真面目！",
        ctaLabel: needOpenMobileDrawer ? "🚩 打開縱隊特技面板" : null,
        onCta: needOpenMobileDrawer ? () => UI && UI.setMobileDrawer("tfs") : null,
      };
    }

    // -----------------------------------------------------------------
    // STEP 5: 2. 休整收攏 — 跨河擲骰取消舊岸木條 ＆ 移交主動權
    // -----------------------------------------------------------------
    if (!step5Done) {
      if (uiSt.selectedTfId !== "TF-R4") {
        return {
          step: 5,
          focusHex: "1506",
          hexes: ["1405", "1506"],
          selectors: ['[data-tf-card="TF-R4"]', "#mChipCycleBtn"],
          title: "選取橫跨赤水河的【R4 羅炳輝木條軌跡】",
          concept:
            "每隊木條上限僅 <b>15 根</b>，想回收木條或讓後衛過河上岸，須執行<b>【2. 休整收攏】</b>。注意 R4 的兩根木條（<b>1405 猿猴場 → 1506 太平渡</b>）正橫跨赤水河兩岸！",
          actionHtml: "請點擊地圖上的 <b>R4 紅木條（1405 或 1506）</b>，或點下方快捷鈕選取羅炳輝隊。",
          ctaLabel: "🎯 選取跨河中的 R4 羅炳輝軌跡",
          onCta: () => UI && UI.selectTF("TF-R4", true),
        };
      }
      return {
        step: 5,
        focusHex: "1506",
        hexes: ["1405", "1506"],
        selectors: ['[data-act-id="pass"]'],
        title: "執行【2. 休整收攏】：擲骰收清舊岸尾巴並移交主動權",
        concept:
          "同岸收攏使用陸地 MP；但<b>只要軌跡橫跨河流，收攏也必須擲 1d6 渡河骰</b>取消舊岸木條，且<b>舊岸木條一收清，立即於新岸首格（1506）停住轉為圓柱</b>！休整收攏後會將<b>主動權移交對手</b>。",
        actionHtml: "請點擊下方行動列的 <b>【2. 休整收攏（跨河擲骰收尾）】</b>！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 6: 單人虛擬對手 AI《行動表》回合
    // -----------------------------------------------------------------
    if (!step6Done) {
      return {
        step: 6,
        focusHex: "1708",
        hexes: ["1709", "1708"],
        selectors: ["#btnAiStep"],
        title: "單人虛擬對手 AI：查閱劇本《行動表》擲 1d6 決策",
        concept:
          "觀察頂部狀態列：<b>主動權已移交【國方】</b>（且主動權失敗計數歸 0）！在全 12 個單人劇本中，虛擬對手會依當前戰局欄位擲 1d6 查<b>劇本專屬《行動表》</b>自動追剿、焚船或空襲。",
        actionHtml: "請點擊下方金色按鈕 <b>【▶ AI 下一步】</b> 觀看國方 AI 執行回合並移交主動權！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 7: 4. 情報鎖定 — 強轉敵軍木條為圓柱 ＆ 見證「主動權失敗計數 +1」
    // -----------------------------------------------------------------
    if (!step7Done) {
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
      return {
        step: 7,
        focusHex: "1707",
        hexes: ["1707", "1708"],
        selectors: ['[data-act-id="signals"]'],
        title: "發動【4. 情報鎖定】釘死敵軍，並觀察【失敗計數 +1】",
        concept:
          "想對敵軍發動決戰【6. 圍殲伏擊】，<b>目標必須是收束點（圓柱）</b>！目前王家烈黔軍（W3）仍是 2 根白木條軌跡（1708→1707），但 <b>1707 婁山關</b> 附有金色<b>「情報」</b>標記，可強制將其收攏為圓柱！結尾國方會嘗試<b>奪取主動權（2d6+計數≥9）</b>，失敗則<b>【主動權失敗計數 +1】</b>！",
        actionHtml:
          "請點擊下方行動列的 <b>【4. 情報鎖定】</b>，將婁山關黔軍釘死為收束點圓柱，並留意頂部【失敗計數】變為 <b>+1</b>！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 8: 推進踏入 1707 婁山關準備合圍決戰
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
          title: alreadyIn1707 ? "已踏入 1707 婁山關！確認鋪設木條" : "點擊綠框【1707 婁山關】踏入敵軍圓柱同格",
          concept:
            "踏入敵方<b>收束點（圓柱）</b>所在格時，我方木條會自動觸發警戒掛上「情報」，同時取得與敵圓柱同格決戰的位置！（小技巧：若兩支友軍同在 1707，圍殲檢定還可享<b>友軍協同 +2</b>！）",
          actionHtml: alreadyIn1707
            ? "請點擊下方 <b>【✓ 確認鋪設】</b> 完成合圍部署！"
            : "請點擊地圖上的綠框 <b>【1707 婁山關】</b> 鋪設木條進關！",
        };
      }
      const selTF = ENG.getTF(uiSt.selectedTfId);
      const canReach1707 = selTF && selTF.side === "red" && ["1606", "1706"].includes(selTF.hexes[selTF.hexes.length - 1]);
      if (!canReach1707) {
        const pickId = tfR1 && tfR1.hexes.includes("1606") ? "TF-R1" : "TF-R3";
        return {
          step: 8,
          focusHex: "1707",
          hexes: ["1706", "1606", "1707"],
          selectors: [`[data-tf-card="${pickId}"]`, "#mChipCycleBtn"],
          title: "選取鄰近婁山關的主力縱隊準備進關",
          concept: "王家烈已被釘死為 <b>1707 婁山關圓柱</b>！現在請調動鄰格的 R1（林彪彭德懷）或 R3（陳賡）踏入 1707。",
          actionHtml: "請點選 <b>R1（仁懷）</b> 或 <b>R3（桐梓）</b>，或點下方快捷鈕自動選取主力。",
          ctaLabel: `🎯 選取 ${pickId === "TF-R1" ? "R1 紅一三軍團主力" : "R3 陳賡先遣隊"}`,
          onCta: () => UI && UI.selectTF(pickId, true),
        };
      }
      return {
        step: 8,
        focusHex: "1707",
        hexes: ["1707"],
        selectors: ['[data-act-id="march"]'],
        title: "行軍踏入雄關隘口【1707 婁山關】",
        concept:
          "無論從 1606 仁懷（2級→2級平地 1 MP）或從 1706 桐梓（3級→2級公路下山 1 MP）進入 <b>1707 婁山關</b>，皆只需 <b>1 MP</b>！",
        actionHtml: "請點擊下方 <b>【1. 行軍佈勢】</b>，接著點選 <b>1707 婁山關</b> 並確認鋪設！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 9: 6. 圍殲伏擊 ＆ 三區山地野戰板實戰
    // -----------------------------------------------------------------
    if (!step9Done) {
      if (st.battle) {
        const b = st.battle;
        if (b.phase === "fire") {
          const hasFlankBtn = Boolean(document.getElementById("bBtnFireFlank"));
          return {
            step: 9,
            focusHex: "1707",
            hexes: ["1707"],
            selectors: hasFlankBtn ? ["#bBtnFireFlank", "#bBtnFire"] : ["#bBtnFire"],
            title: `三區山地野戰板（第 ${b.round}/${b.maxRounds} 輪）：同步開火${hasFlankBtn ? "＋迂迴穿插！" : ""}`,
            concept:
              "野戰板分為<b>外圍區（3d6取低2）</b>、<b>前沿區（標準2d6）</b>與<b>共同貼近區（3d6取高2肉搏）</b>；總和 <b>≥9 打掉敵方 1 顆木塊、≥12 打掉 2 顆</b>！婁山關為<b>隘口 )(</b>，守軍首輪享掩護 −1。",
            actionHtml: hasFlankBtn
              ? "紅軍已推進至前沿／貼近區，解鎖紅軍專屬戰術！請點擊 <b>【★ 開火＋迂迴穿插】</b> 重創黔軍！"
              : "請點擊紅色按鈕 <b>【🎲 同步開火】</b> 結算首輪火力交鋒！",
          };
        }
        return {
          step: 9,
          focusHex: "1707",
          hexes: ["1707"],
          selectors: ["#bBtnAdv"],
          title: "野戰機動階段：選擇【▲ 推進一區】逼近穿插！",
          concept:
            "每輪開火後，雙方可選擇：<b>推進一區</b>（拉近射程並解鎖紅軍【迂迴穿插】）、<b>掩護/築碉</b>（敵火力 −1/−2）、<b>後撤一區</b>、或利用輕兵優勢<b>速度差脫離</b>（2d6+MP差≥8 跳出戰場）！",
          actionHtml: "我方兵力與將領佔優！請點擊 <b>【▲ 推進一區】</b> 壓迫黔軍防線！",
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

      const selTF = ENG.getTF(uiSt.selectedTfId);
      const selIn1707 = selTF && selTF.side === "red" && selTF.hexes.includes("1707");
      if (!selIn1707) {
        const attacker = st.tfs.find((t) => !t.offmap && !t.eliminated && t.side === "red" && t.hexes.includes("1707"));
        return {
          step: 9,
          focusHex: "1707",
          hexes: ["1707"],
          selectors: attacker ? [`[data-tf-card="${attacker.id}"]`] : [],
          title: "選取位於【1707 婁山關】的紅軍縱隊",
          concept: "發動【6. 圍殲伏擊】前，需先選中與敵方圓柱同格的己方縱隊。",
          actionHtml: "請點選位於 1707 的紅軍縱隊，或點下方按鈕一鍵選取！",
          ctaLabel: "🎯 選取婁山關紅軍攻堅隊",
          onCta: () => attacker && UI && UI.selectTF(attacker.id, true),
        };
      }

      return {
        step: 9,
        focusHex: "1707",
        hexes: ["1707"],
        selectors: ['[data-act-id="engage"]'],
        title: "發動決戰行動：【6. 圍殲伏擊】進入三區山地野戰板！",
        concept:
          "注意區別：打敵方「木條軌跡」用【5. 搜索包抄】；打同格敵方<b>「收束點（圓柱）」</b>則用<b>【6. 圍殲伏擊】</b>（航跡總數越低越容易打出 BAT 野戰或 SURP 奇襲）！",
        actionHtml: "請點擊下方行動列的 <b>【6. 圍殲伏擊】</b> 攻打婁山關王家烈圓柱！",
      };
    }

    // -----------------------------------------------------------------
    // STEP 10: 乘勝進占遵義 1708 ＆ 查閱五階《戰後簡報表》畢業！
    // -----------------------------------------------------------------
    if (!step10Done) {
      if (st.mode === "solitaire" && st.initiative === "kmt" && !st.battle && !st.pendingInitiative) {
        return {
          step: 10,
          focusHex: "1708",
          hexes: ["1708"],
          selectors: ["#btnAiStep"],
          title: "野戰後爭奪主動權：讓國方完成回合再奪遵義！",
          concept:
            "山地野戰結束後雙方各擲 1d6 進行<b>【爭奪主動權】</b>（非主動方會加上主動權失敗計數）。剛才由國方爭得主動權（計數隨之歸 0）。",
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
          title: reached1708 ? "紅旗插上遵義城！確認鋪設完成教學" : "沿川黔公路進占【1708 遵義】",
          concept: "由 1707 婁山關沿公路南下 <b>1708 遵義</b> 僅需 1 MP！",
          actionHtml: reached1708
            ? "請點擊下方 <b>【✓ 確認鋪設】</b> 完成《赤水初啼》最終勝利目標！"
            : "請點擊地圖南側綠框名城 <b>【1708 遵義】</b>！",
        };
      }
      return {
        step: 10,
        focusHex: "1708",
        hexes: ["1707", "1708"],
        selectors: ['[data-act-id="march"]'],
        title: "最後一步：乘勝南下奪取黔北首府【1708 遵義】！",
        concept:
          "《四渡赤水》全圖 375 格完全開放不鎖邊界，每個劇本皆由<b>歷史勝利目標（VP）</b>與五階敘事<b>《戰後簡報表》</b>評定戰果！",
        actionHtml:
          "請選取位於 1707 婁山關的紅軍縱隊，點擊 <b>【1. 行軍佈勢】</b> 推進至 <b>1708 遵義</b> 並確認鋪設！",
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
      title: "🎉 恭喜畢業！您已精通《四渡赤水》十大核心機制！",
      concept:
        "您已親手演練：<b>收束點圓柱與 15 木條</b>、<b>10mm 木塊移動力公式</b>、<b>跨河擲骰與上山 2MP</b>、<b>整編與會合點</b>、<b>將領特技破密</b>、<b>跨河收尾移交主動權</b>、<b>AI 行動表</b>、<b>情報鎖定與失敗計數</b>、以及<b>圍殲與三區山地野戰板</b>！",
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

    // Auto-pan camera smoothly when entering a new major step (only when no modal is covering)
    const stepKey = `${info.step}-${info.graduated ? "grad" : "run"}`;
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
