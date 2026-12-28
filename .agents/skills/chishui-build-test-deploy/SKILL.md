---
name: chishui-build-test-deploy
description: >-
  Build, verify, benchmark, and deploy updates for 《赤水追擊戰》 under
  05_原型與輸出/, 03_劇本設計/, and 06_線上網頁版/. Use whenever modifying
  map rendering, scenarios, web game code, or shipping a release in this repo.
---

# 《赤水追擊戰》建置、測試與線上部署作業流程

## 1. 版圖與列印成品更新（改地圖或列印樣板時）
- 僅更新圖框：`python3 05_原型與輸出/render_map_board_v2.py --cartouche-only`
- 改地形／河川／公路／標記：`python3 05_原型與輸出/render_map_board_v2.py`
- 擷取五處長江匯流口（重慶、涪陵、宜賓、瀘州、合江）與圖框特寫，開圖目視確認零凸起與零裁切。
- 若改幫助卡或劇本書：執行 `render_player_aid_and_displays.py` 與 `render_solitaire_scenario_book.py`。

## 2. 重建網頁資源與快取版號
- 執行 `python3 06_線上網頁版/build_web_assets.py` 重建 `assets/map_board.webp` 與 `game_data.js`。
- 同步遞增 `06_線上網頁版/index.html` 靜態資源與 `06_線上網頁版/ui.js` 中 `balance_baseline.json` 的 `?v=X.Y`。

## 3. 語法、端對端測試與千局平衡基準
- 語法檢查：`node --check` 檢查 `game_data.js`、`engine.js`、`ai_commander.js`、`tutorial.js`、`ui.js`。
- 執行 5 組自動化驗證（首頁大廳、完整 9 項新規則、桌機／手機十步教學與 12 劇本 SAT `0.00 px` 零重疊、觀戰／快速純中文與紅藍骰、雙核心與平衡實驗室）。
- 改動規則或電腦對手策略時重跑 `node 06_線上網頁版/run_balance_benchmark.js` 更新 1,200 場平衡報告與基準 JSON。

## 4. 提交與 GitHub Pages 部署驗證
- 以 `git status --short` 確認 `.gitignore` 已排除大型本機 A1 PNG／PDF。
- 沙盒內明確 `git add` 與 `git commit`，推送 `origin main`。
- 設 35 秒計時器後以 `gh run list --limit 2 --json databaseId,status,conclusion,headSha` 確認部署為 `completed / success`。
