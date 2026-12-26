#!/usr/bin/env node
// -*- coding: utf-8 -*-
/**
 * 《四渡赤水》12 劇本百局自我對弈平衡推演腳本 (100 局 × 12 劇本 = 1,200 場完整對局)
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
console.log(`=== 開始執行 12 劇本自我對弈推演（每劇本 ${GAMES_PER_SC} 局，共 ${GAMES_PER_SC * 12} 場完整對局）===`);
const tStart = Date.now();
const rows = [];

for (let sc = 1; sc <= 12; sc++) {
  const r = CMD.runScenarioBatchBenchmark(ENG, sc, GAMES_PER_SC);
  rows.push(r);
  const verdict =
    r.meanNet >= 5
      ? "偏紅軍優勢"
      : r.meanNet <= -5
      ? "偏國軍優勢"
      : "紅國勢均力敵";
  r.verdict = verdict;
  console.log(
    `劇本 ${String(sc).padStart(2, "0")}（${r.code}）${r.title.padEnd(10, "　")}｜均分 ${String(r.meanNet).padStart(6)}｜紅優 ${String(
      r.redAdvPct
    ).padStart(3)}% / 均勢 ${String(r.balancedPct).padStart(3)}% / 國優 ${String(r.kmtAdvPct).padStart(3)}%｜均野戰 ${
      r.avgBattles
    }｜中樞存活 ${r.hqSurvivePct === null ? "—" : r.hqSurvivePct + "%"}｜${verdict} (${r.ms}ms)`
  );
}

const totalMs = Date.now() - tStart;
console.log(`\n全 ${GAMES_PER_SC * 12} 場推演完成，總耗時 ${(totalMs / 1000).toFixed(2)} 秒！`);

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
  generatedAt: new Date().toISOString(),
  gamesPerScenario: GAMES_PER_SC,
  totalGames: GAMES_PER_SC * 12,
  totalMs,
  scenarios: rows,
  mctsValidation: h2hResults,
};
fs.writeFileSync(path.join(WEB_DIR, "balance_baseline.json"), JSON.stringify(outJson, null, 2), "utf8");

// Save Markdown Balance Report in 03_劇本設計/
const mdLines = [
  `# 《四渡赤水》十二劇本 ${GAMES_PER_SC * 12} 局自我對弈平衡診斷報告`,
  ``,
  `- **推演規模**：全 12 個雙人對稱長軌跡劇本，每劇本 **${GAMES_PER_SC} 局**，合計 **${GAMES_PER_SC * 12} 場**完整電腦對弈推演（總耗時 ${(
    totalMs / 1000
  ).toFixed(2)} 秒）。`,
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
  `## 二、樹搜索推演核心（資訊集蒙地卡羅）對抗規則戰術驗證`,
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
