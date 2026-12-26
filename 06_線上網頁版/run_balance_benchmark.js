#!/usr/bin/env node
// -*- coding: utf-8 -*-
/**
 * 《赤水追擊戰》12 劇本百局自我對弈平衡推演腳本 (100 局 × 12 劇本 = 1,200 場完整對局)
 * 同時驗證「樹搜索推演核心（資訊集蒙地卡羅）」對抗「規則戰術核心」的實戰強度提升！
 * 輸出：
 *  - 03_劇本設計/balance_report_1200.md（繁體中文完整平衡診斷報告）
 *  - 06_線上網頁版/balance_baseline.json（內嵌供網頁版「百局平衡實驗室」即時參照）
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = "/Users/robin/Documents/中國之命運/四渡赤水";
const WEB_DIR = path.join(ROOT, "06_線上網頁版");

const sandbox = {
  window: {},
  console,
  Math,
  Date,
  Set,
  Map,
  Array,
  Object,
  Number,
  String,
  Boolean,
  JSON,
  RegExp,
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;

for (const file of ["game_data.js", "engine.js", "ai_commander.js"]) {
  vm.runInNewContext(fs.readFileSync(path.join(WEB_DIR, file), "utf8"), sandbox, { filename: file });
}

const ENG = sandbox.ChishuiEngine;
const CMD = sandbox.ChishuiCommander;

const GAMES_PER_SC = Number(process.argv[2] || 100);
console.log(`=== 開始執行《赤水追擊戰》第五版完整規則 12 劇本自我對弈推演（每劇本 ${GAMES_PER_SC} 局，共 ${GAMES_PER_SC * 12} 場完整對局）===`);
const tStart = Date.now();
const rows = [];
const grandV5 = {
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

for (let sc = 1; sc <= 12; sc++) {
  const r = CMD.runScenarioBatchBenchmark(ENG, sc, GAMES_PER_SC);
  rows.push(r);
  if (r.v5Totals) {
    for (const k of Object.keys(grandV5)) grandV5[k] += r.v5Totals[k] || 0;
  }
  const verdict =
    r.meanNet >= 5
      ? "偏紅軍優勢"
      : r.meanNet <= -5
      ? "偏國軍優勢"
      : "紅國勢均力敵";
  r.verdict = verdict;
  const v5 = r.v5Totals || {};
  console.log(
    `劇本 ${String(sc).padStart(2, "0")}（${r.code}）${r.title.padEnd(10, "　")}｜均分 ${String(r.meanNet).padStart(6)}｜紅優 ${String(
      r.redAdvPct
    ).padStart(3)}% / 均勢 ${String(r.balancedPct).padStart(3)}% / 國優 ${String(r.kmtAdvPct).padStart(3)}%｜均野戰 ${
      r.avgBattles
    }｜分${v5.splitsDone || 0}/合${v5.mergesDone || 0}/橋${v5.pontoonsBuilt || 0}/碉${v5.pillboxesBuilt || 0}/擴${v5.townRecruits || 0}/破密${
      v5.erjuUsed || 0
    }/馳援${v5.round2Reinforcements || 0}｜${verdict} (${r.ms}ms)`
  );
}

const totalMs = Date.now() - tStart;
console.log(`\n全 ${GAMES_PER_SC * 12} 場推演完成，總耗時 ${(totalMs / 1000).toFixed(2)} 秒！`);
console.log("\n=== 第五版九項新規則電腦決策與戰場觸發總計（1,200 場累計）===");
console.log(
  `分兵 ${grandV5.splitsDone} 次｜合兵 ${grandV5.mergesDone} 次｜工兵浮橋 ${grandV5.pontoonsBuilt} 座｜國軍碉堡 ${grandV5.pillboxesBuilt} 座｜城鎮擴紅整補 ${grandV5.townRecruits} 次｜二局破密 ${grandV5.erjuUsed} 次`
);
console.log(
  `軍閥省外雙1保存實力 ${grandV5.warlordMutinies} 次｜濃霧停飛 ${grandV5.weatherFogCount} 次｜赤水山洪 ${grandV5.weatherFloodCount} 次｜野戰致命重創 ${grandV5.criticalHits} 次｜標定射界 ${grandV5.zeroedInShots} 次｜第2輪友軍馳援 ${grandV5.round2Reinforcements} 次`
);

// 2. Head-to-head validation: Tree Search (MCTS) Red vs Heuristic KMT & Tree Search KMT vs Heuristic Red on Sc#04 & Sc#06
console.log("\n=== 驗證樹搜索核心（蒙地卡羅前瞻）實戰強度 ===");
function runHeadToHead(scNum, mctsSide, games = 8) {
  let sumNet = 0;
  let totalSteps = 0;
  const t0 = Date.now();
  for (let g = 0; g < games; g++) {
    ENG.startScenario(scNum, "fast", "red");
    ENG.state._silentBatch = true;
    let guard = 0;
    while (!ENG.state.ended && guard < 300) {
      const actingSide = ENG.state.pendingInitiative
        ? ENG.state.pendingInitiative.challenger
        : ENG.state.battle
        ? ENG.state.battle.attackerSide
        : ENG.state.initiative;
      if (actingSide === mctsSide && !ENG.state.battle) {
        CMD.runMCTSStepSync(ENG, 12, 4);
      } else {
        ENG.runAutoTurnStep();
      }
      guard++;
      totalSteps++;
    }
    sumNet += ENG.computeScenarioScore().total;
  }
  return {
    scNum,
    mctsSide,
    games,
    meanNet: Number((sumNet / games).toFixed(2)),
    avgSteps: Number((totalSteps / games).toFixed(1)),
    ms: Date.now() - t0,
  };
}

const h2hResults = [
  runHeadToHead(4, "red", 8),
  runHeadToHead(4, "kmt", 8),
  runHeadToHead(6, "red", 8),
  runHeadToHead(6, "kmt", 8),
];
for (const h of h2hResults) {
  console.log(
    `劇本 ${String(h.scNum).padStart(2, "0")}｜樹搜索執【${h.mctsSide === "red" ? "紅軍" : "國軍"}】對規則核心（${h.games} 局）：平均紅方淨分 ${
      h.meanNet >= 0 ? "+" : ""
    }${h.meanNet} 分（耗時 ${h.ms}ms）`
  );
}

// Save JSON baseline for Web UI Balance Lab
const outJson = {
  version: "5.0",
  generatedAt: new Date().toISOString(),
  gamesPerScenario: GAMES_PER_SC,
  totalGames: GAMES_PER_SC * 12,
  totalMs,
  scenarios: rows,
  v5TelemetryTotal: grandV5,
  mctsValidation: h2hResults,
};
fs.writeFileSync(path.join(WEB_DIR, "balance_baseline.json"), JSON.stringify(outJson, null, 2), "utf8");

// Save Markdown Balance Report in 03_劇本設計/
const mdLines = [
  `# 《赤水追擊戰》第五版完整規則・十二劇本 ${GAMES_PER_SC * 12} 局自我對弈平衡與決策分析報告`,
  ``,
  `- **推演規模**：全 12 個雙人對稱長軌跡劇本（全面整合 5 項戰略新規則 ＋ 4 項進階山地野戰規則），每劇本 **${GAMES_PER_SC} 局**，合計 **${
    GAMES_PER_SC * 12
  } 場**完整電腦對弈推演（總耗時 ${(totalMs / 1000).toFixed(2)} 秒）。`,
  `- **判定口徑**：統一《紅方淨分》— **＋3 分以上**計「紅軍優勢」、**－2 至 ＋2 分**計「雙方均勢」、**－3 分以下**計「國軍優勢」。`,
  ``,
  `## 一、十二劇本百局平衡統計總表`,
  ``,
  `| 劇本 | 代號 | 戰役名稱 | 均分（紅方淨分） | 中位數 | 標準差 | 紅軍優勢 | 雙方均勢 | 國軍優勢 | 均易手 | 均野戰 | 軍委存活率 | 平衡診斷 |`,
  `| :---: | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
  ...rows.map(
    (r) =>
      `| ${String(r.scenarioNum).padStart(2, "0")} | ${r.code} | ${r.title} | **${r.meanNet >= 0 ? "＋" + r.meanNet : r.meanNet}** | ${
        r.medianNet >= 0 ? "＋" + r.medianNet : r.medianNet
      } | ${r.sdNet} | ${r.redAdvPct}% | ${r.balancedPct}% | ${r.kmtAdvPct}% | ${r.avgHandovers} | ${r.avgBattles} | ${
        r.hqSurvivePct === null ? "—" : r.hqSurvivePct + "%"
      } | ${r.verdict} |`
  ),
  ``,
  `## 二、第五版九項整合新規則：電腦指揮官實戰選擇與觸發頻率（${GAMES_PER_SC * 12} 場累計）`,
  ``,
  `| 新規則項目 | 全 1,200 場累計次數 | 平均每場次數 | 實戰戰術觀察 |`,
  `| :--- | :---: | :---: | :--- |`,
  `| ✂ 真・分兵分遣 | ${grandV5.splitsDone} | ${(grandV5.splitsDone / (GAMES_PER_SC * 12)).toFixed(2)} | 重兵縱隊於收束點主動分遣 3 塊輕快偏師，擴大合圍或聲東擊西 |`,
  `| 🤝 同格合兵整編 | ${grandV5.mergesDone} | ${(grandV5.mergesDone / (GAMES_PER_SC * 12)).toFixed(2)} | 受創小股收束點主動會合整編，防止遭敵各個擊破 |`,
  `| 🌉 紅軍工兵臨時浮橋 | ${grandV5.pontoonsBuilt} | ${(grandV5.pontoonsBuilt / (GAMES_PER_SC * 12)).toFixed(2)} | 紅軍駐守赤水無橋河岸主動架橋，化跨河單骰為 1 點固定通行 |`,
  `| 🏰 國軍構築碉堡群 | ${grandV5.pillboxesBuilt} | ${(grandV5.pillboxesBuilt / (GAMES_PER_SC * 12)).toFixed(2)} | 國軍於遵義、婁山關、貴陽等要隘構築碉堡，疊加野戰掩護 |`,
  `| 🚩 城鎮擴紅／保安團整補 | ${grandV5.townRecruits} | ${(grandV5.townRecruits / (GAMES_PER_SC * 12)).toFixed(2)} | 受損縱隊主動佔領無敵具名城鎮補充兵力木塊 |`,
  `| 🏮 二局常駐破密截電 | ${grandV5.erjuUsed} | ${(grandV5.erjuUsed / (GAMES_PER_SC * 12)).toFixed(2)} | 紅軍善用每 3 輪重整之曾希聖破密免費貼情報 |`,
  `| ⚠ 軍閥省外雙 1 保存實力 | ${grandV5.warlordMutinies} | ${(grandV5.warlordMutinies / (GAMES_PER_SC * 12)).toFixed(2)} | 出省白木塊軍閥擲出自然雙 1 放水停攻或擅自後撤 |`,
  `| 🌧 黔北濃霧停飛（雙 1） | ${grandV5.weatherFogCount} | ${(grandV5.weatherFogCount / (GAMES_PER_SC * 12)).toFixed(2)} | 戰略雙骰自然雙 1 令國軍五大機場全線停飛至下次易手 |`,
  `| 🌊 赤水山洪暴漲（雙 6） | ${grandV5.weatherFloodCount} | ${(grandV5.weatherFloodCount / (GAMES_PER_SC * 12)).toFixed(2)} | 戰略雙骰自然雙 6 削弱無橋跨河移動力並沖毀臨時浮橋 |`,
  `| 💥 野戰致命重創 | ${grandV5.criticalHits} | ${(grandV5.criticalHits / (GAMES_PER_SC * 12)).toFixed(2)} | 雙 6 或總和 ≥ 14 多拔 1 塊並令敵脫離 －2 |`,
  `| 🎯 野戰標定射界（＋1） | ${grandV5.zeroedInShots} | ${(grandV5.zeroedInShots / (GAMES_PER_SC * 12)).toFixed(2)} | 連射原地未動目標享命中加值，迫使雙方梯隊積極換區機動 |`,
  `| ★ 第 2 輪友軍馳援入場 | ${grandV5.round2Reinforcements} | ${(grandV5.round2Reinforcements / (GAMES_PER_SC * 12)).toFixed(2)} | 同格友軍於第 2 輪投入遠區參戰，放大多縱隊會戰規模 |`,
  ``,
  `## 三、樹搜索推演核心（資訊集蒙地卡羅）對抗規則戰術驗證`,
  ``,
  `| 驗證劇本 | 樹搜索執掌陣營 | 對局數 | 平均紅方淨分 | 規則對規則基準均分 | 樹搜索淨分增益 |`,
  `| :---: | :---: | :---: | :---: | :---: | :---: |`,
  ...h2hResults.map((h) => {
    const base = rows.find((x) => x.scenarioNum === h.scNum);
    const baseMean = base ? base.meanNet : 0;
    const gain = h.mctsSide === "red" ? h.meanNet - baseMean : baseMean - h.meanNet;
    return `| 劇本 ${String(h.scNum).padStart(2, "0")} | ${h.mctsSide === "red" ? "紅軍" : "國軍"} | ${h.games} | ${
      h.meanNet >= 0 ? "＋" + h.meanNet : h.meanNet
    } 分 | ${baseMean >= 0 ? "＋" + baseMean : baseMean} 分 | **${gain >= 0 ? "＋" + gain.toFixed(2) : gain.toFixed(2)} 分** |`;
  }),
  ``,
  `> 註：玩家亦可於線上網頁版開啟「📊 百局平衡實驗室」，針對任一劇本現場即時重跑 30 局或 100 局電腦自我對弈統計。`,
];
fs.writeFileSync(path.join(ROOT, "03_劇本設計", "balance_report_1200.md"), mdLines.join("\n") + "\n", "utf8");
console.log("\n已產出 03_劇本設計/balance_report_1200.md 與 06_線上網頁版/balance_baseline.json！");
