// -*- coding: utf-8 -*-
/**
 * 《赤水追擊戰》桌面與手機雙端響應式戰棋互動介面 (ui.js v5.3)
 *  - 100% 對齊 v3.1 核心規則：
 *    0. 純正《大西洋追逐戰》主動權系統：非輪流制連續行動（單人 AI 行軍佈勢保留主動權並連續查《行動表》），
 *       全互動式雙向【奪取主動權（SI：2d6+計數≥9 或放棄奪權拿迴避）】與【爭奪主動權（VforI：雙方 1d6 比大小，平手原方保權）】彈窗！
 *    1. 明確區分「收束點圓柱（isStation = 0段）」與「1..15 根無方向性情報木條軌跡（可從兩端自由延伸、免花 MP、跨河鋪設不擲骰）」
 *    2. 互動式【時間推移（移除軌跡）】：可從軌跡任意一端（或兩端交替）花費 MP 拔除木條（跨河軌跡自動擲 1d6 MP），
 *       當木條全數拔光時，支援點選剛拔除木條的任意一格放置收束點（圓柱）！
 *    3. 四色 10mm 木塊真實歷史人數顯示（黑300 / 紅1,000 / 白2,500 / 藍3,000 人）與每 3 顆分組梯隊視覺化
 *    4. 方案 A【梯隊分堆制】三區山地野戰板（每 1–3 顆木塊為 1 個戰鬥梯隊、四段射程、近戰穿插、慢速先動／快速後動機動、2d6≥9 脫離與迴避撤出遠區梯隊）
 *  - 支援手機單指滑動、雙指捏合縮放（Pinch-to-Zoom）、底部五大分頁抽屜與浮動縱隊膠囊
 */
(function () {
  "use strict";

  const DATA = window.GAME_DATA;
  const HEXES = DATA.hexes;
  const FERRIES = DATA.ferries;
  const UNBRIDGED_RIVERS = new Set(DATA.unbridgedRivers || []);
  const HIGHWAYS = new Set(DATA.highways || []);
  const LEADERS = DATA.leaders;
  const ENG = window.ChishuiEngine;

  const STICK_STYLES = {
    red: { fill: "#c2271e", hi: "#e85d52", edge: "#4f0c08", text: "#fff7ea", label: "紅木條" },
    black: { fill: "#2b2927", hi: "#595550", edge: "#0c0b0a", text: "#f6efe0", label: "黑木條" },
    blue: { fill: "#1e539e", hi: "#5386cf", edge: "#0b2248", text: "#f5f9ff", label: "藍木條" },
    white: { fill: "#f6f1e3", hi: "#ffffff", edge: "#5c4f3d", text: "#261d14", label: "白木條" },
  };

  const UI = {
    selectedTfId: null,
    selectedHexId: "1808",
    actionMode: null,
    relocateScoutFromHex: null,
    aiTimer: null,
    specTimer: null,
    specPlaying: false,
    specSpeedMs: 1400,
    specFastMs: 120,
    specAutoFollow: true,
    specCollapsed: false,
    lastFastSummary: null,
    commanderThinking: false,
    balanceData: null,
    hasStartedMatch: false,
    lobbyOpen: false,
    lobbyScenario: 1,
    lobbyMode: "solitaire",
    lobbySide: "red",
    lobbyFilter: "all",
    mobileTab: "map", // 'map' | 'tfs' | 'hex' | 'log'
    seenLogSeq: 0,
    modalKind: null, // 'battle' | 'initiative' | 'user' | null
    battleManeuverDraft: null,
    battleManeuverRoundKey: "",
    curveDrag: null,
    cam: {
      scale: 0.28,
      x: 40,
      y: 20,
      dragging: false,
      pinching: false,
      startX: 0,
      startY: 0,
      moved: false,
    },
  };

  const $ = (id) => document.getElementById(id);

  function isMobileViewport() {
    return typeof window.innerWidth === "number" && window.innerWidth <= 1024;
  }

  function getIdealFocusScale() {
    const vp = $("mapViewport").getBoundingClientRect();
    if (isMobileViewport()) {
      return Math.max(0.24, Math.min(0.35, (vp.width || 390) / 1320));
    }
    return 0.42;
  }

  function hexVerticesStr(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i);
      pts.push(`${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`);
    }
    return pts.join(" ");
  }

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  const STICK_W = 198;
  const STICK_H = 42;
  const CYL_R = 80;
  const CLEAR_PAD = 6;

  function getTfStickNumber(tf) {
    const m = String((tf && tf.id) || "").match(/(\d+)/);
    return m ? m[1] : "1";
  }

  function getTfShortZh(tf) {
    if (!tf) return "";
    if (tf.displaySlot) return tf.displaySlot.replace("號", "");
    const colWord = tf.stick === "red" ? "紅" : tf.stick === "black" ? "黑" : tf.stick === "blue" ? "藍" : "白";
    return `${colWord}${getTfStickNumber(tf)}`;
  }

  function canonicalNormal(tx, ty) {
    const len = Math.hypot(tx, ty) || 1;
    let ux = tx / len;
    let uy = ty / len;
    if (ux < -0.01 || (Math.abs(ux) <= 0.01 && uy < 0)) {
      ux = -ux;
      uy = -uy;
    }
    return { nx: -uy, ny: ux };
  }

  function obbOverlap(a, b, pad = 0) {
    const axes = [
      [a.ux, a.uy],
      [-a.uy, a.ux],
      [b.ux, b.uy],
      [-b.uy, b.ux],
    ];
    let minOv = Infinity;
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;
    for (const [ax, ay] of axes) {
      const dist = Math.abs(dx * ax + dy * ay);
      const pa = (a.hw + pad) * Math.abs(a.ux * ax + a.uy * ay) + (a.hh + pad) * Math.abs(-a.uy * ax + a.ux * ay);
      const pb = (b.hw + pad) * Math.abs(b.ux * ax + b.uy * ay) + (b.hh + pad) * Math.abs(-b.uy * ax + b.ux * ay);
      const ov = pa + pb - dist;
      if (ov <= 0) return 0;
      if (ov < minOv) minOv = ov;
    }
    return minOv;
  }

  function obbCircleOverlap(stick, cyl, pad = 0) {
    const dx = cyl.cx - stick.cx;
    const dy = cyl.cy - stick.cy;
    const lx = Math.abs(dx * stick.ux + dy * stick.uy);
    const ly = Math.abs(dx * -stick.uy + dy * stick.ux);
    const qx = Math.max(0, lx - stick.hw);
    const qy = Math.max(0, ly - stick.hh);
    const d = Math.hypot(qx, qy);
    const need = cyl.r + pad * 2;
    return d < need ? need - d : 0;
  }

  /**
   * C2 Clamped Cubic B-Spline + Chord-Inscribed End-to-End Stick Chain Layout:
   *  1. Builds one curvature-continuous (C2, zero S-wiggle!) Clamped Cubic B-Spline through inner-arc-pulled hex control points.
   *  2. Inscribes every straight wooden stick as an exact chord [R(s_i - hw), R(s_i + hw)] with BOTH ends sitting directly on R(s)!
   *  3. Draws the dashed trail strictly on the open curve intervals [s_i + hw, s_{i+1} - hw] between consecutive stick end-caps.
   *  4. 2D SAT collision solver guarantees 0.00 px overlap across all sticks & cylinders on the board.
   */
  function evalUniformCubicBSpline(p0, p1, p2, p3, u) {
    const u2 = u * u;
    const u3 = u2 * u;
    const b0 = (1 - 3 * u + 3 * u2 - u3) / 6;
    const b1 = (4 - 6 * u2 + 3 * u3) / 6;
    const b2 = (1 + 3 * u + 3 * u2 - 3 * u3) / 6;
    const b3 = u3 / 6;
    return {
      x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
      y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
    };
  }

  function buildRelaxedBSpline(centers, R, hw, pinIndex = -1) {
    const n = centers.length;
    const basePts = centers.map((c) => ({ x: c.baseX, y: c.baseY }));

    const turnCosAt = (idx) => {
      if (idx <= 0 || idx >= n - 1) return 1;
      const prev = basePts[idx - 1];
      const cur = basePts[idx];
      const next = basePts[idx + 1];
      const v1x = cur.x - prev.x;
      const v1y = cur.y - prev.y;
      const v2x = next.x - cur.x;
      const v2y = next.y - cur.y;
      return (v1x * v2x + v1y * v2y) / ((Math.hypot(v1x, v1y) || 1) * (Math.hypot(v2x, v2y) || 1));
    };

    const clampOffset = (px, py, refX, refY, maxD) => {
      const dx = px - refX;
      const dy = py - refY;
      const d = Math.hypot(dx, dy);
      if (d <= maxD || d === 0) return { x: px, y: py };
      const k = maxD / d;
      return { x: refX + dx * k, y: refY + dy * k };
    };

    // Curvature-adaptive hex-region relaxation:
    // 1. For n === 2 (2-stick straight/short trajectory), keep endpoints anchored at their hex centers (pull = 0)
    //    so total spline arc length easily fits both 198px sticks collinearly end-to-end (lat = 0, never side-by-side!).
    // 2. For n >= 3, Start Hex & End Hex shift gently inward (scaled down near 120° V-turns so sticks never crowd the turn).
    // 3. Interior 120° V-turns pull 24% into the inner-arc shortcut, and 60° bends pull 10%.
    const baseCtrl = basePts.map((cur, i) => {
      if (i === pinIndex) return { x: cur.x, y: cur.y };
      if (i === 0) {
        if (n === 2) return { x: cur.x, y: cur.y };
        const adjSharp = n >= 3 && turnCosAt(1) < 0;
        const pull = adjSharp ? 0.05 : 0.22;
        const nxt = basePts[1];
        return clampOffset(cur.x + pull * (nxt.x - cur.x), cur.y + pull * (nxt.y - cur.y), cur.x, cur.y, 0.30 * R);
      }
      if (i === n - 1) {
        if (n === 2) return { x: cur.x, y: cur.y };
        const adjSharp = n >= 3 && turnCosAt(n - 2) < 0;
        const pull = adjSharp ? 0.05 : 0.22;
        const prv = basePts[n - 2];
        return clampOffset(cur.x + pull * (prv.x - cur.x), cur.y + pull * (prv.y - cur.y), cur.x, cur.y, 0.30 * R);
      }
      const cosT = turnCosAt(i);
      if (cosT < 0) {
        const mx = 0.5 * (basePts[i - 1].x + basePts[i + 1].x);
        const my = 0.5 * (basePts[i - 1].y + basePts[i + 1].y);
        return { x: cur.x + 0.24 * (mx - cur.x), y: cur.y + 0.24 * (my - cur.y) };
      }
      if (cosT < 0.75) {
        const mx = 0.5 * (basePts[i - 1].x + basePts[i + 1].x);
        const my = 0.5 * (basePts[i - 1].y + basePts[i + 1].y);
        return { x: cur.x + 0.10 * (mx - cur.x), y: cur.y + 0.10 * (my - cur.y) };
      }
      return { x: cur.x, y: cur.y };
    });

    const ctrl = baseCtrl.map((bp, i) => {
      if (i === pinIndex) return { x: centers[i].x, y: centers[i].y };
      const laneDx = centers[i].x - centers[i].baseX;
      const laneDy = centers[i].y - centers[i].baseY;
      return clampOffset(bp.x + laneDx, bp.y + laneDy, centers[i].baseX, centers[i].baseY, 0.56 * R);
    });

    const extFactor0 = n === 2 ? 0.34 : n >= 3 && turnCosAt(1) < 0 ? 0.38 : 0.30;
    const extFactorN = n === 2 ? 0.34 : n >= 3 && turnCosAt(n - 2) < 0 ? 0.38 : 0.30;
    const ext0 = { x: ctrl[0].x - extFactor0 * (ctrl[1].x - ctrl[0].x), y: ctrl[0].y - extFactor0 * (ctrl[1].y - ctrl[0].y) };
    const extN = {
      x: ctrl[n - 1].x + extFactorN * (ctrl[n - 1].x - ctrl[n - 2].x),
      y: ctrl[n - 1].y + extFactorN * (ctrl[n - 1].y - ctrl[n - 2].y),
    };
    const padded = [ext0, ext0, ...ctrl, extN, extN];
    const numSpans = padded.length - 3;

    const SAMPLES_PER_SPAN = 24;
    const samples = [];
    const arcS = [0];

    for (let sp = 0; sp < numSpans; sp++) {
      const p0 = padded[sp];
      const p1 = padded[sp + 1];
      const p2 = padded[sp + 2];
      const p3 = padded[sp + 3];
      const steps = sp === numSpans - 1 ? SAMPLES_PER_SPAN : SAMPLES_PER_SPAN - 1;
      for (let k = 0; k <= steps; k++) {
        const u = k / SAMPLES_PER_SPAN;
        const pt = evalUniformCubicBSpline(p0, p1, p2, p3, u);
        if (samples.length > 0) {
          const prev = samples[samples.length - 1];
          arcS.push(arcS[arcS.length - 1] + Math.hypot(pt.x - prev.x, pt.y - prev.y));
        }
        samples.push(pt);
      }
    }
    const totalLen = arcS[arcS.length - 1] || 1;

    const pointAtArc = (sTarget) => {
      const s = Math.max(0, Math.min(totalLen, sTarget));
      let lo = 0,
        hi = arcS.length - 1;
      while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (arcS[mid] <= s) lo = mid;
        else hi = mid;
      }
      const segL = arcS[hi] - arcS[lo] || 1;
      const t = (s - arcS[lo]) / segL;
      return {
        x: samples[lo].x + t * (samples[hi].x - samples[lo].x),
        y: samples[lo].y + t * (samples[hi].y - samples[lo].y),
      };
    };

    const arcAtParamT = (tKnot) => {
      const sp = Math.max(0, Math.min(numSpans - 1, Math.floor(tKnot)));
      const frac = Math.max(0, Math.min(1, tKnot - sp));
      const idxF = sp * SAMPLES_PER_SPAN + frac * SAMPLES_PER_SPAN;
      const i0 = Math.max(0, Math.min(arcS.length - 1, Math.floor(idxF)));
      const i1 = Math.min(arcS.length - 1, i0 + 1);
      const f = idxF - i0;
      return arcS[i0] + f * (arcS[i1] - arcS[i0]);
    };

    const sCenters = new Array(n);
    for (let i = 0; i < n; i++) {
      let s0 = arcAtParamT(i + 1);
      s0 = Math.max(hw + 2, Math.min(totalLen - hw - 2, s0));
      sCenters[i] = s0;
    }

    // Monotonic arc-spacing relaxation so consecutive sticks on the SAME trajectory always keep >= 24px dashed gap!
    const minArcStep = Math.min(STICK_W + 24, (totalLen - 2 * hw - 4) / Math.max(1, n - 1));
    if (minArcStep > STICK_W + 4) {
      for (let pass = 0; pass < 6; pass++) {
        for (let i = 0; i < n - 1; i++) {
          const gap = sCenters[i + 1] - sCenters[i];
          if (gap < minArcStep) {
            const half = 0.5 * (minArcStep - gap);
            sCenters[i] = Math.max(hw + 2, sCenters[i] - half);
            sCenters[i + 1] = Math.min(totalLen - hw - 2, sCenters[i + 1] + half);
          }
        }
      }
    }

    const buildArcSubPath = (sStart, sEnd) => {
      const s0 = Math.max(0, Math.min(totalLen, sStart));
      const s1 = Math.max(0, Math.min(totalLen, sEnd));
      if (s1 - s0 <= 3) return "";
      const segSteps = Math.max(6, Math.ceil((s1 - s0) / 14));
      const pStart = pointAtArc(s0);
      let sub = `M ${pStart.x.toFixed(1)},${pStart.y.toFixed(1)}`;
      for (let k = 1; k <= segSteps; k++) {
        const p = pointAtArc(s0 + ((s1 - s0) * k) / segSteps);
        sub += ` L ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }
      return sub;
    };

    return { ctrl, totalLen, pointAtArc, sCenters, buildArcSubPath };
  }

  function computeBoardPieceLayout(st) {
    const R = DATA.meta.rPx;
    const hw = STICK_W / 2;
    const hh = STICK_H / 2;

    const draft = st.marchDraft || null;
    const draftTF = draft ? ENG.getTF(draft.tfId) : null;
    const draftHasPreview = Boolean(draft && draftTF && (draft.startExt.length > 0 || draft.endExt.length > 0));
    const draftPlannedHexes = draftHasPreview ? ENG.getMarchDraftPlannedHexes(draft) : null;

    const rawActiveTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.hexes.length > 0);
    const plottedOrder = st.plottedOrder || [];

    // Order trajectories so the currently plotted preview / newest trajectory claims its smooth route FIRST,
    // while pre-existing sticks in shared hexes dynamically adjust aside in real time!
    const activeTFs = [...rawActiveTFs].sort((a, b) => {
      if (draftTF && a.id === draftTF.id) return -1;
      if (draftTF && b.id === draftTF.id) return 1;
      const ia = plottedOrder.lastIndexOf(a.id);
      const ib = plottedOrder.lastIndexOf(b.id);
      if (ia !== ib) return ib - ia;
      return 0;
    });

    const hexStations = {};
    const hexTrajs = {};

    const registerHexChain = (tf, hexChain, ownStationOriginHex = null) => {
      const n = hexChain.length;
      for (let i = 0; i < n; i++) {
        const hid = hexChain[i];
        let tx = 1,
          ty = 0;
        if (n >= 2) {
          const prevH = HEXES[hexChain[Math.max(0, i - 1)]];
          const nextH = HEXES[hexChain[Math.min(n - 1, i + 1)]];
          tx = nextH.x - prevH.x;
          ty = nextH.y - prevH.y;
        }
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl;
        ty /= tl;
        if (!hexTrajs[hid]) hexTrajs[hid] = [];
        hexTrajs[hid].push({
          tf,
          segIdx: i,
          hid,
          tx,
          ty,
          norm: canonicalNormal(tx, ty),
          laneShift: 0,
          isOwnStationOrigin: hid === ownStationOriginHex,
        });
      }
    };

    for (const tf of activeTFs) {
      const isDraftThis = Boolean(draftHasPreview && draftTF && tf.id === draftTF.id);
      if (ENG.isStation(tf)) {
        const hid = tf.hexes[0];
        if (!hexStations[hid]) hexStations[hid] = [];
        hexStations[hid].push(tf);
        if (isDraftThis) {
          registerHexChain(tf, draftPlannedHexes, hid);
        }
      } else if (isDraftThis) {
        registerHexChain(tf, draftPlannedHexes, null);
      } else {
        registerHexChain(tf, tf.hexes, null);
      }
    }

    // 1. Place Station Cylinders first (automatically shifting aside when another TF's trajectory or live preview passes through!)
    const placedCylinders = [];
    const cylByTfId = new Map();
    for (const [hid, stList] of Object.entries(hexStations)) {
      const h = HEXES[hid];
      const allTrHere = hexTrajs[hid] || [];
      const foreignTrHere =
        stList.length === 1 ? allTrHere.filter((e) => !(e.isOwnStationOrigin && e.tf.id === stList[0].id)) : allTrHere;
      const totalPiecesHere = stList.length + foreignTrHere.length;
      const rHere = totalPiecesHere >= 3 ? 68 : totalPiecesHere === 2 ? 74 : CYL_R;
      if (stList.length === 1 && foreignTrHere.length === 0) {
        const cyl = { tf: stList[0], hid, cx: h.x, cy: h.y - 6, r: rHere };
        placedCylinders.push(cyl);
        cylByTfId.set(stList[0].id, cyl);
      } else if (stList.length === 1 && foreignTrHere.length >= 1) {
        const n0 = foreignTrHere[0].norm;
        const cyl = { tf: stList[0], hid, cx: h.x + n0.nx * 92, cy: h.y + n0.ny * 92, r: rHere };
        placedCylinders.push(cyl);
        cylByTfId.set(stList[0].id, cyl);
      } else {
        const rad = foreignTrHere.length > 0 ? 104 : 90;
        stList.forEach((tf, idx) => {
          const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / stList.length;
          const cyl = { tf, hid, cx: h.x + rad * Math.cos(ang), cy: h.y + rad * Math.sin(ang), r: rHere };
          placedCylinders.push(cyl);
          cylByTfId.set(tf.id, cyl);
        });
      }
    }

    // 2. Assign consistent parallel lane shifts per hex for Trajectories (including live preview!)
    for (const [hid, trList] of Object.entries(hexTrajs)) {
      const stList = hexStations[hid] || [];
      const foreignStCnt =
        trList.length === 1 && stList.length === 1 && trList[0].isOwnStationOrigin && trList[0].tf.id === stList[0].id
          ? 0
          : stList.length;
      const m = trList.length;
      if (m === 1 && foreignStCnt === 0) {
        trList[0].laneShift = 0;
      } else if (foreignStCnt >= 1) {
        const refEntry = trList.find((e) => !e.isOwnStationOrigin) || trList[0];
        const refNorm = refEntry.norm;
        let foreignIdx = 0;
        trList.forEach((entry) => {
          if (entry.isOwnStationOrigin && stList.length === 1 && entry.tf.id === stList[0].id) {
            entry.laneShift = 0;
            return;
          }
          const dotN = entry.norm.nx * refNorm.nx + entry.norm.ny * refNorm.ny;
          const sgn = dotN >= 0 ? 1 : -1;
          entry.laneShift = -sgn * (54 + foreignIdx * 54);
          foreignIdx++;
        });
      } else {
        trList.forEach((entry, j) => {
          entry.laneShift = (j - (m - 1) / 2) * 58;
        });
      }
    }

    const segMetaMap = new Map();
    for (const trList of Object.values(hexTrajs)) {
      for (const entry of trList) {
        segMetaMap.set(`${entry.tf.id}:${entry.segIdx}`, entry);
      }
    }

    // 3. Build Relaxed C2 B-Spline Master Curve & Chord-Inscribe Non-Crossing Sticks + Live Preview Corridor
    const trajectoriesLayout = [];
    const placedSticks = [];
    const collisionBoxes = []; // real sticks + virtual preview stick boxes (hard 0.00px SAT clearance)
    const curveCorridorBoxes = []; // continuous dashed-line ribbon boxes so older sticks smoothly yield clear passage!
    let draftPreview = null;

    const reserveSplineCorridor = (spline, sFrom, sTo) => {
      const s0 = Math.max(8, sFrom);
      const s1 = Math.min(spline.totalLen - 8, sTo);
      if (s1 - s0 <= 16) return;
      const step = 44;
      for (let s = s0 + 22; s <= s1 - 22; s += step) {
        const pA = spline.pointAtArc(s - 22);
        const pB = spline.pointAtArc(s + 22);
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const dl = Math.hypot(dx, dy) || 1;
        curveCorridorBoxes.push({
          cx: 0.5 * (pA.x + pB.x),
          cy: 0.5 * (pA.y + pB.y),
          ux: dx / dl,
          uy: dy / dl,
          hw: 24,
          hh: 12,
        });
      }
    };

    if (draft && draftTF && !draftHasPreview) {
      draftPreview = {
        tf: draftTF,
        hasCurve: false,
        activeEnd: draft.activeEnd,
        origA: draft.origHexes[0],
        origB: draft.origHexes[draft.origHexes.length - 1],
        origIsStation: draft.origIsStation,
        totalPlanned: draft.origHexes.length,
        previewPathD: "",
        nodes: [],
      };
    }

    const solveStickAtChord = (spline, base, sBase, extraIgnoreCylTfId = null) => {
      const makeChordCandidate = (sMid, latShift) => {
        const sClamped = Math.max(hw, Math.min(spline.totalLen - hw, sMid));
        const pL = spline.pointAtArc(sClamped - hw);
        const pR = spline.pointAtArc(sClamped + hw);
        const dx = pR.x - pL.x;
        const dy = pR.y - pL.y;
        const dl = Math.hypot(dx, dy) || 1;
        const ux = dx / dl;
        const uy = dy / dl;
        const pnx = -uy;
        const pny = ux;
        const cx = 0.5 * (pL.x + pR.x) + pnx * latShift;
        const cy = 0.5 * (pL.y + pR.y) + pny * latShift;
        const box = { cx, cy, ux, uy, hw, hh };
        const hexDist = Math.hypot(cx - base.baseX, cy - base.baseY);
        let hardOv = 0;
        for (const cb of collisionBoxes) hardOv += obbOverlap(box, cb, CLEAR_PAD);
        for (const cyl of placedCylinders) {
          if (extraIgnoreCylTfId && cyl.tf.id === extraIgnoreCylTfId) continue;
          hardOv += obbCircleOverlap(box, cyl, CLEAR_PAD);
        }
        let softCorridorOv = 0;
        for (const rb of curveCorridorBoxes) softCorridorOv += obbOverlap(box, rb, 4);
        const ov = hardOv * 100 + softCorridorOv * 0.4;
        return { cx, cy, ux, uy, box, hexDist, ov, hardOv, sClamped, latShift };
      };

      let best = makeChordCandidate(sBase, 0);
      if (best.ov > 0) {
        for (const ds of [-54, 54, -92, 92, -124, 124]) {
          const cand = makeChordCandidate(sBase + ds, 0);
          if (cand.hexDist <= R - 18) {
            if (cand.ov === 0) {
              best = cand;
              break;
            }
            if (cand.ov < best.ov) best = cand;
          }
        }
      }
      if (best.ov > 0) {
        const lats = [-36, 36, -66, 66, -96, 96, -128, 128, -162, 162, -196, 196];
        const dss = [0, -56, 56, -98, 98, -132, 132];
        const opts = [];
        for (const lat of lats) {
          for (const ds of dss) {
            opts.push({ ds, lat, cost: Math.abs(lat) + Math.abs(ds) * 0.65 });
          }
        }
        opts.sort((a, b) => a.cost - b.cost);
        for (const opt of opts) {
          const cand = makeChordCandidate(sBase + opt.ds, opt.lat);
          if (cand.hexDist > R + 8) continue;
          if (cand.ov === 0) {
            best = cand;
            break;
          }
          if (cand.ov < best.ov) best = cand;
        }
      }
      if (best.hardOv > 0) {
        // Crowded multi-TF crossing fallback: polar ring search + gentle rotation guarantees 0.00px overlap even with 6-8 columns in one hex!
        const baseCand = makeChordCandidate(sBase, 0);
        const baseAng = Math.atan2(baseCand.uy, baseCand.ux);
        const rotAngles = [0, 30, -30, 60, -60, 90];
        const radii = [48, 92, 136, 178, 218, 256];
        outerCrowded:
        for (const rOff of radii) {
          const steps = rOff <= 92 ? 8 : 12;
          for (let ai = 0; ai < steps; ai++) {
            const theta = (ai * 2 * Math.PI) / steps;
            const ox = Math.cos(theta) * rOff;
            const oy = Math.sin(theta) * rOff;
            for (const dDeg of rotAngles) {
              const rad = baseAng + (dDeg * Math.PI) / 180;
              const ux = Math.cos(rad);
              const uy = Math.sin(rad);
              const cx = base.baseX + ox;
              const cy = base.baseY + oy;
              const box = { cx, cy, ux, uy, hw, hh };
              let hardOv = 0;
              for (const cb of collisionBoxes) hardOv += obbOverlap(box, cb, CLEAR_PAD);
              for (const cyl of placedCylinders) {
                if (extraIgnoreCylTfId && cyl.tf.id === extraIgnoreCylTfId) continue;
                hardOv += obbCircleOverlap(box, cyl, CLEAR_PAD);
              }
              const cand = {
                cx,
                cy,
                ux,
                uy,
                box,
                hexDist: rOff,
                ov: hardOv * 100,
                hardOv,
                sClamped: baseCand.sClamped,
                latShift: rOff || 1,
              };
              if (cand.hardOv < best.hardOv) best = cand;
              if (cand.hardOv === 0) break outerCrowded;
            }
          }
        }
      }
      return best;
    };

    const buildConnectorBetweenSticks = (spline, sA, sB) => {
      const endOff = hw - 2;
      if (sA.latShift === 0 && sB.latShift === 0 && sB.sClamped - hw > sA.sClamped + hw + 4) {
        return spline.buildArcSubPath(sA.sClamped + endOff, sB.sClamped - endOff);
      }
      const bx = sA.cx + sA.ux * endOff;
      const by = sA.cy + sA.uy * endOff;
      const ax = sB.cx - sB.ux * endOff;
      const ay = sB.cy - sB.uy * endOff;
      const gx = ax - bx;
      const gy = ay - by;
      const gLen = Math.hypot(gx, gy);
      if (gLen <= 3) return "";
      const fwdOut = gx * sA.ux + gy * sA.uy;
      const fwdIn = gx * sB.ux + gy * sB.uy;
      const hOut = Math.max(10, Math.min(0.38 * gLen, 76, fwdOut > 10 ? 0.65 * fwdOut : 18));
      const hIn = Math.max(10, Math.min(0.38 * gLen, 76, fwdIn > 10 ? 0.65 * fwdIn : 18));
      return `M ${bx.toFixed(1)},${by.toFixed(1)} C ${(bx + sA.ux * hOut).toFixed(1)},${(by + sA.uy * hOut).toFixed(1)} ${(
        ax -
        sB.ux * hIn
      ).toFixed(1)},${(ay - sB.uy * hIn).toFixed(1)} ${ax.toFixed(1)},${ay.toFixed(1)}`;
    };

    for (const tf of activeTFs) {
      const isDraftThis = Boolean(draftHasPreview && draftTF && tf.id === draftTF.id);
      if (ENG.isStation(tf) && !isDraftThis) continue;

      const hexChain = isDraftThis ? draftPlannedHexes : tf.hexes;
      const n = hexChain.length;
      const centers = [];
      for (let i = 0; i < n; i++) {
        const hid = hexChain[i];
        const h = HEXES[hid];
        const meta = segMetaMap.get(`${tf.id}:${i}`);
        centers.push({
          x: h.x + meta.norm.nx * meta.laneShift,
          y: h.y + meta.norm.ny * meta.laneShift,
          baseX: h.x,
          baseY: h.y,
        });
      }

      if (n === 1) {
        const c = centers[0];
        let best = null;
        const cands = [
          [0, 0, 0],
          [0, -56, 0],
          [0, 56, 0],
          [0, -96, 30],
          [0, 96, -30],
          [0, -132, 60],
          [0, 132, -60],
        ];
        for (const [dx, dy, angDeg] of cands) {
          const rad = (angDeg * Math.PI) / 180;
          const ux = Math.cos(rad);
          const uy = Math.sin(rad);
          const cx = c.x + dx;
          const cy = c.y + dy;
          const box = { cx, cy, ux, uy, hw, hh };
          let ov = 0;
          for (const cb of collisionBoxes) ov += obbOverlap(box, cb, CLEAR_PAD);
          for (const cyl of placedCylinders) ov += obbCircleOverlap(box, cyl, CLEAR_PAD);
          const item = { cx, cy, ux, uy, angDeg, box, ov };
          if (!best || ov < best.ov) best = item;
          if (ov === 0) break;
        }
        if (best && best.ov > 0) {
          const rotAngles = [0, 30, -30, 60, -60, 90];
          const radii = [48, 92, 136, 178, 218, 256];
          outerSingle:
          for (const rOff of radii) {
            const steps = rOff <= 92 ? 8 : 12;
            for (let ai = 0; ai < steps; ai++) {
              const theta = (ai * 2 * Math.PI) / steps;
              const cx = c.baseX + Math.cos(theta) * rOff;
              const cy = c.baseY + Math.sin(theta) * rOff;
              for (const angDeg of rotAngles) {
                const rad = (angDeg * Math.PI) / 180;
                const ux = Math.cos(rad);
                const uy = Math.sin(rad);
                const box = { cx, cy, ux, uy, hw, hh };
                let ov = 0;
                for (const cb of collisionBoxes) ov += obbOverlap(box, cb, CLEAR_PAD);
                for (const cyl of placedCylinders) ov += obbCircleOverlap(box, cyl, CLEAR_PAD);
                const item = { cx, cy, ux, uy, angDeg, box, ov };
                if (ov < best.ov) best = item;
                if (ov === 0) break outerSingle;
              }
            }
          }
        }
        const sp = {
          tf,
          segIdx: 0,
          totalSticks: 1,
          hid: hexChain[0],
          cx: best.cx,
          cy: best.cy,
          ux: best.ux,
          uy: best.uy,
          angDeg: best.angDeg,
          box: best.box,
        };
        placedSticks.push(sp);
        collisionBoxes.push(sp.box);
        trajectoriesLayout.push({ tf, pathD: "", sticks: [sp] });
        continue;
      }

      const pinOriginIdx = isDraftThis && draft.origIsStation ? draft.startExt.length : -1;
      if (pinOriginIdx >= 0) {
        const ownCyl0 = cylByTfId.get(tf.id);
        if (ownCyl0) {
          centers[pinOriginIdx].x = ownCyl0.cx;
          centers[pinOriginIdx].y = ownCyl0.cy;
        }
      }
      const spline = buildRelaxedBSpline(centers, R, hw, pinOriginIdx);

      if (!isDraftThis) {
        const tfSticks = [];
        for (let i = 0; i < n; i++) {
          const best = solveStickAtChord(spline, centers[i], spline.sCenters[i]);
          const stickPlacement = {
            tf,
            segIdx: i,
            totalSticks: n,
            hid: hexChain[i],
            cx: best.cx,
            cy: best.cy,
            ux: best.ux,
            uy: best.uy,
            angDeg: (Math.atan2(best.uy, best.ux) * 180) / Math.PI,
            box: best.box,
            sClamped: best.sClamped,
            latShift: best.latShift,
          };
          placedSticks.push(stickPlacement);
          collisionBoxes.push(stickPlacement.box);
          tfSticks.push(stickPlacement);
        }

        const pathParts = [];
        for (let i = 0; i < n - 1; i++) {
          const sub = buildConnectorBetweenSticks(spline, tfSticks[i], tfSticks[i + 1]);
          if (sub) pathParts.push(sub);
        }
        reserveSplineCorridor(spline, tfSticks[0].sClamped, tfSticks[n - 1].sClamped);
        trajectoriesLayout.push({ tf, pathD: pathParts.join(" "), sticks: tfSticks });
        continue;
      }

      // Live Rubber-Band Preview Mode:
      // Existing committed sticks (if !origIsStation) remain physical sticks;
      // Newly plotted startExt & endExt reserve virtual collision corridors AND render only as preview dashed curve + draggable handles!
      const sLen = draft.startExt.length;
      const origLen = draft.origHexes.length;
      const eLen = draft.endExt.length;

      const realSticks = [];
      if (!draft.origIsStation) {
        for (let k = 0; k < origLen; k++) {
          const i = sLen + k;
          const best = solveStickAtChord(spline, centers[i], spline.sCenters[i]);
          const stickPlacement = {
            tf,
            segIdx: k,
            totalSticks: origLen,
            hid: hexChain[i],
            cx: best.cx,
            cy: best.cy,
            ux: best.ux,
            uy: best.uy,
            angDeg: (Math.atan2(best.uy, best.ux) * 180) / Math.PI,
            box: best.box,
            sClamped: best.sClamped,
            latShift: best.latShift,
          };
          placedSticks.push(stickPlacement);
          collisionBoxes.push(stickPlacement.box);
          realSticks.push(stickPlacement);
        }
        const realParts = [];
        for (let k = 0; k < realSticks.length - 1; k++) {
          const sub = buildConnectorBetweenSticks(spline, realSticks[k], realSticks[k + 1]);
          if (sub) realParts.push(sub);
        }
        trajectoriesLayout.push({ tf, pathD: realParts.join(" "), sticks: realSticks });
      }

      const previewNodes = [];
      for (let i = 0; i < n; i++) {
        const isStartBranch = i < sLen;
        const isEndBranch = i >= sLen + origLen;
        if (!isStartBranch && !isEndBranch) continue;

        const best = solveStickAtChord(spline, centers[i], spline.sCenters[i], draft.origIsStation ? tf.id : null);
        // Reserve virtual corridor box so existing sticks of OTHER TFs smoothly move out of the preview curve's path!
        collisionBoxes.push(best.box);

        const pt = spline.pointAtArc(spline.sCenters[i]);
        const side = isStartBranch ? "start" : "end";
        const extIdx = isStartBranch ? sLen - 1 - i : i - (sLen + origLen);
        const branchArr = isStartBranch ? draft.startExt : draft.endExt;
        const branchWps = isStartBranch ? draft.startWps : draft.endWps;
        const prevHid = isStartBranch ? hexChain[i + 1] : hexChain[i - 1];
        const leg = ENG.checkStepLegality(tf, prevHid, hexChain[i]);

        previewNodes.push({
          hid: hexChain[i],
          side,
          extIdx,
          stepNum: extIdx + 1,
          isTip: extIdx === branchArr.length - 1,
          isWaypoint: branchWps.includes(hexChain[i]),
          x: pt.x,
          y: pt.y,
          ferry: leg && leg.ferry ? leg.ferry : null,
        });
      }

      const previewPaths = [];
      const ownCyl = draft.origIsStation ? cylByTfId.get(tf.id) : null;
      const cylClearR = ownCyl ? ownCyl.r + 8 : 88;

      if (sLen > 0) {
        const sTip = Math.max(6, spline.sCenters[0] - 12);
        let sEndAtOrig = spline.sCenters[sLen];
        if (draft.origIsStation && ownCyl) {
          while (sEndAtOrig > sTip + 8) {
            const p = spline.pointAtArc(sEndAtOrig);
            if (Math.hypot(p.x - ownCyl.cx, p.y - ownCyl.cy) >= cylClearR) break;
            sEndAtOrig -= 6;
          }
        } else if (realSticks.length > 0) {
          sEndAtOrig = Math.max(sTip + 6, realSticks[0].sClamped - (hw - 2));
        }
        const subS = spline.buildArcSubPath(sTip, sEndAtOrig);
        if (subS) previewPaths.push(subS);
        reserveSplineCorridor(spline, sTip, sEndAtOrig);
      }

      if (eLen > 0) {
        const sTip = Math.min(spline.totalLen - 6, spline.sCenters[n - 1] + 12);
        let sStartAtOrig = spline.sCenters[sLen + origLen - 1];
        if (draft.origIsStation && ownCyl) {
          while (sStartAtOrig < sTip - 8) {
            const p = spline.pointAtArc(sStartAtOrig);
            if (Math.hypot(p.x - ownCyl.cx, p.y - ownCyl.cy) >= cylClearR) break;
            sStartAtOrig += 6;
          }
        } else if (realSticks.length > 0) {
          sStartAtOrig = Math.min(sTip - 6, realSticks[realSticks.length - 1].sClamped + (hw - 2));
        }
        const subE = spline.buildArcSubPath(sStartAtOrig, sTip);
        if (subE) previewPaths.push(subE);
        reserveSplineCorridor(spline, sStartAtOrig, sTip);
      }

      draftPreview = {
        tf: draftTF,
        hasCurve: true,
        activeEnd: draft.activeEnd,
        origA: draft.origHexes[0],
        origB: draft.origHexes[draft.origHexes.length - 1],
        origIsStation: draft.origIsStation,
        totalPlanned: n,
        previewPathD: previewPaths.join(" "),
        nodes: previewNodes,
      };
    }

    return { cylinders: placedCylinders, trajectories: trajectoriesLayout, allSticks: placedSticks, draftPreview };
  }

  function formatTroops(tf) {
    const headcount = ENG.getTroopHeadcount(tf);
    if (!headcount) return "";
    return headcount >= 10000 ? `≈${(headcount / 10000).toFixed(headcount % 1000 === 0 ? 1 : 2)}萬人` : `≈${headcount.toLocaleString()}人`;
  }

  function renderGroupedCubesHtml(stick, count) {
    let html = "";
    for (let i = 0; i < count; i++) {
      if (i > 0 && i % 3 === 0) html += `<span class="cube-group-gap"></span>`;
      html += `<span class="cube-icon cube-${stick}"></span>`;
    }
    return html;
  }

  // =====================================================================
  // CAMERA PAN, MOUSE WHEEL & MOBILE MULTI-TOUCH PINCH-TO-ZOOM
  // =====================================================================
  function applyCamera() {
    const stage = $("mapStage");
    stage.style.transform = `translate(${UI.cam.x}px, ${UI.cam.y}px) scale(${UI.cam.scale})`;
  }

  function focusHex(hexId, targetScale = null) {
    const h = HEXES[hexId];
    if (!h) return;
    const vp = $("mapViewport").getBoundingClientRect();
    UI.cam.scale = targetScale || getIdealFocusScale();
    UI.cam.x = vp.width / 2 - h.x * UI.cam.scale;
    UI.cam.y = vp.height / 2 - h.y * UI.cam.scale;
    applyCamera();
  }

  function fitFullMap() {
    const vp = $("mapViewport").getBoundingClientRect();
    const s = Math.min(vp.width / DATA.meta.canvasW, vp.height / DATA.meta.canvasH) * 0.96;
    UI.cam.scale = Math.max(0.035, s);
    UI.cam.x = (vp.width - DATA.meta.canvasW * UI.cam.scale) / 2;
    UI.cam.y = (vp.height - DATA.meta.canvasH * UI.cam.scale) / 2;
    applyCamera();
  }

  function clientToHexId(clientX, clientY) {
    const vp = $("mapViewport");
    if (!vp) return null;
    const rect = vp.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const wx = (mx - UI.cam.x) / UI.cam.scale;
    const wy = (my - UI.cam.y) / UI.cam.scale;
    const maxD = DATA.meta.rPx * 1.04;
    let bestId = null;
    let bestD = maxD;
    for (const h of Object.values(HEXES)) {
      const d = Math.hypot(wx - h.x, wy - h.y);
      if (d < bestD) {
        bestD = d;
        bestId = h.id;
      }
    }
    return bestId;
  }

  function tryStartMarchCurveDrag(clientX, clientY) {
    const st = ENG.state;
    if (!st || !st.marchDraft) return null;
    const draft = st.marchDraft;
    const hid = clientToHexId(clientX, clientY);
    if (!hid) return null;

    if (draft.endExt.includes(hid)) {
      const session = ENG.beginMarchDragSession("end", hid);
      if (session) return { session, lastHex: hid, movedHex: false };
    }
    if (draft.startExt.includes(hid)) {
      const session = ENG.beginMarchDragSession("start", hid);
      if (session) return { session, lastHex: hid, movedHex: false };
    }

    const origA = draft.origHexes[0];
    const origB = draft.origHexes[draft.origHexes.length - 1];
    if (draft.origHexes.length === 1 && hid === origA) {
      const side = draft.activeEnd === "start" ? "start" : "end";
      if ((side === "end" && draft.endExt.length === 0) || (side === "start" && draft.startExt.length === 0)) {
        const session = ENG.beginMarchDragSession(side, hid);
        if (session) return { session, lastHex: hid, movedHex: false };
      }
    } else if (draft.origHexes.length >= 2) {
      if (hid === origB && draft.endExt.length === 0) {
        const session = ENG.beginMarchDragSession("end", hid);
        if (session) return { session, lastHex: hid, movedHex: false };
      }
      if (hid === origA && draft.startExt.length === 0) {
        const session = ENG.beginMarchDragSession("start", hid);
        if (session) return { session, lastHex: hid, movedHex: false };
      }
    }
    return null;
  }

  function initViewportEvents() {
    const vp = $("mapViewport");

    vp.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      const curveHit = tryStartMarchCurveDrag(e.clientX, e.clientY);
      if (curveHit) {
        UI.curveDrag = curveHit;
        UI.cam.dragging = false;
        UI.cam.moved = false;
        vp.classList.add("curve-sculpting");
        return;
      }
      UI.cam.dragging = true;
      UI.cam.moved = false;
      UI.cam.startX = e.clientX - UI.cam.x;
      UI.cam.startY = e.clientY - UI.cam.y;
      vp.classList.add("dragging");
    });
    window.addEventListener("mousemove", (e) => {
      if (UI.curveDrag) {
        const hoverHex = clientToHexId(e.clientX, e.clientY);
        if (hoverHex && hoverHex !== UI.curveDrag.lastHex) {
          UI.curveDrag.lastHex = hoverHex;
          UI.curveDrag.movedHex = true;
          const res = ENG.dragMarchCurve(UI.curveDrag.session, hoverHex);
          if (!res.ok && res.msg) showBanner(res.msg, true);
          else hideBanner();
        }
        return;
      }
      if (!UI.cam.dragging) return;
      const nx = e.clientX - UI.cam.startX;
      const ny = e.clientY - UI.cam.startY;
      if (Math.hypot(nx - UI.cam.x, ny - UI.cam.y) > 5) UI.cam.moved = true;
      UI.cam.x = nx;
      UI.cam.y = ny;
      applyCamera();
    });
    window.addEventListener("mouseup", () => {
      if (UI.curveDrag) {
        const didMove = UI.curveDrag.movedHex;
        UI.curveDrag = null;
        vp.classList.remove("curve-sculpting");
        if (didMove) {
          UI.cam.moved = true;
          setTimeout(() => {
            UI.cam.moved = false;
          }, 60);
        }
        return;
      }
      UI.cam.dragging = false;
      vp.classList.remove("dragging");
    });
    vp.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = vp.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const wx = (mx - UI.cam.x) / UI.cam.scale;
        const wy = (my - UI.cam.y) / UI.cam.scale;
        const factor = e.deltaY < 0 ? 1.16 : 0.86;
        const nextS = Math.max(0.035, Math.min(1.25, UI.cam.scale * factor));
        UI.cam.scale = nextS;
        UI.cam.x = mx - wx * nextS;
        UI.cam.y = my - wy * nextS;
        applyCamera();
      },
      { passive: false }
    );

    let tStartX = 0,
      tStartY = 0,
      camStartX = 0,
      camStartY = 0;
    let pinchDist0 = 1,
      pinchScale0 = 1,
      pinchWorldX = 0,
      pinchWorldY = 0;

    const beginPinch = (touches) => {
      UI.curveDrag = null;
      vp.classList.remove("curve-sculpting");
      const rect = vp.getBoundingClientRect();
      const t0 = touches[0],
        t1 = touches[1];
      UI.cam.pinching = true;
      UI.cam.moved = true;
      pinchDist0 = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      pinchScale0 = UI.cam.scale;
      const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
      const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
      pinchWorldX = (midX - UI.cam.x) / UI.cam.scale;
      pinchWorldY = (midY - UI.cam.y) / UI.cam.scale;
    };

    vp.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length === 1) {
          UI.cam.pinching = false;
          UI.cam.moved = false;
          const curveHit = tryStartMarchCurveDrag(e.touches[0].clientX, e.touches[0].clientY);
          if (curveHit) {
            UI.curveDrag = curveHit;
            vp.classList.add("curve-sculpting");
            return;
          }
          tStartX = e.touches[0].clientX;
          tStartY = e.touches[0].clientY;
          camStartX = UI.cam.x;
          camStartY = UI.cam.y;
        } else if (e.touches.length >= 2) {
          beginPinch(e.touches);
        }
      },
      { passive: true }
    );

    vp.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length >= 2) {
          e.preventDefault();
          if (!UI.cam.pinching) beginPinch(e.touches);
          const rect = vp.getBoundingClientRect();
          const t0 = e.touches[0],
            t1 = e.touches[1];
          const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
          const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
          const nextS = Math.max(0.035, Math.min(1.25, pinchScale0 * (dist / pinchDist0)));
          UI.cam.scale = nextS;
          UI.cam.x = midX - pinchWorldX * nextS;
          UI.cam.y = midY - pinchWorldY * nextS;
          applyCamera();
        } else if (e.touches.length === 1 && UI.curveDrag) {
          e.preventDefault();
          const hoverHex = clientToHexId(e.touches[0].clientX, e.touches[0].clientY);
          if (hoverHex && hoverHex !== UI.curveDrag.lastHex) {
            UI.curveDrag.lastHex = hoverHex;
            UI.curveDrag.movedHex = true;
            const res = ENG.dragMarchCurve(UI.curveDrag.session, hoverHex);
            if (!res.ok && res.msg) showBanner(res.msg, true);
            else hideBanner();
          }
        } else if (e.touches.length === 1 && !UI.cam.pinching) {
          const dx = e.touches[0].clientX - tStartX;
          const dy = e.touches[0].clientY - tStartY;
          if (Math.hypot(dx, dy) > 9) {
            UI.cam.moved = true;
            e.preventDefault();
            UI.cam.x = camStartX + dx;
            UI.cam.y = camStartY + dy;
            applyCamera();
          }
        }
      },
      { passive: false }
    );

    vp.addEventListener(
      "touchend",
      (e) => {
        if (UI.curveDrag && e.touches.length === 0) {
          const didMove = UI.curveDrag.movedHex;
          UI.curveDrag = null;
          vp.classList.remove("curve-sculpting");
          if (didMove) {
            UI.cam.moved = true;
            setTimeout(() => {
              UI.cam.moved = false;
            }, 60);
          }
          return;
        }
        if (e.touches.length === 1 && UI.cam.pinching) {
          UI.cam.pinching = false;
          tStartX = e.touches[0].clientX;
          tStartY = e.touches[0].clientY;
          camStartX = UI.cam.x;
          camStartY = UI.cam.y;
        } else if (e.touches.length === 0) {
          UI.cam.pinching = false;
          setTimeout(() => {
            UI.cam.moved = false;
          }, 60);
        }
      },
      { passive: true }
    );

    $("btnZoomIn").onclick = () => {
      const vpR = vp.getBoundingClientRect();
      const wx = (vpR.width / 2 - UI.cam.x) / UI.cam.scale;
      const wy = (vpR.height / 2 - UI.cam.y) / UI.cam.scale;
      UI.cam.scale = Math.min(1.25, UI.cam.scale * 1.25);
      UI.cam.x = vpR.width / 2 - wx * UI.cam.scale;
      UI.cam.y = vpR.height / 2 - wy * UI.cam.scale;
      applyCamera();
    };
    $("btnZoomOut").onclick = () => {
      const vpR = vp.getBoundingClientRect();
      const wx = (vpR.width / 2 - UI.cam.x) / UI.cam.scale;
      const wy = (vpR.height / 2 - UI.cam.y) / UI.cam.scale;
      UI.cam.scale = Math.max(0.035, UI.cam.scale * 0.8);
      UI.cam.x = vpR.width / 2 - wx * UI.cam.scale;
      UI.cam.y = vpR.height / 2 - wy * UI.cam.scale;
      applyCamera();
    };
    $("btnZoomFull").onclick = fitFullMap;
    $("btnZoomFocus").onclick = () => {
      const st = ENG.state;
      const tf = ENG.getTF(UI.selectedTfId);
      const hid = (tf && tf.hexes[tf.hexes.length - 1]) || UI.selectedHexId || st.scenario.structured.focusHex;
      focusHex(hid);
    };
  }

  // =====================================================================
  // MOBILE BOTTOM NAVIGATION & SLIDE-UP DRAWERS
  // =====================================================================
  function setMobileDrawer(tab) {
    if (tab === "menu") {
      openMobileMenuModal();
      return;
    }
    if (tab !== "map" && UI.mobileTab === tab) {
      tab = "map";
    }
    UI.mobileTab = tab;

    const leftD = $("leftDrawer");
    const rightD = $("rightDrawer");
    const hexWrap = $("hexPaneWrap");
    const logWrap = $("logPaneWrap");
    const backdrop = $("drawerBackdrop");

    leftD.classList.remove("drawer-open");
    rightD.classList.remove("drawer-open");
    hexWrap.classList.remove("hidden");
    logWrap.classList.remove("hidden");
    backdrop.classList.add("hidden");

    if (isMobileViewport()) {
      if (tab === "tfs") {
        leftD.classList.add("drawer-open");
        backdrop.classList.remove("hidden");
      } else if (tab === "hex") {
        logWrap.classList.add("hidden");
        rightD.classList.add("drawer-open");
        backdrop.classList.remove("hidden");
      } else if (tab === "log") {
        hexWrap.classList.add("hidden");
        rightD.classList.add("drawer-open");
        backdrop.classList.remove("hidden");
        if (ENG.state) UI.seenLogSeq = ENG.state.logSeq;
      }
    }

    const tabBar = $("mobileTabBar");
    if (tabBar) {
      tabBar.querySelectorAll(".m-tab").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-tab") === UI.mobileTab);
      });
    }
    updateLogUnreadBadge();
    if (window.ChishuiTutorial) window.ChishuiTutorial.sync();
  }

  function updateLogUnreadBadge() {
    const badge = $("mobileLogBadge");
    if (!badge || !ENG.state) return;
    if (UI.mobileTab === "log") UI.seenLogSeq = ENG.state.logSeq;
    const unread = Math.max(0, ENG.state.logSeq - UI.seenLogSeq);
    if (unread > 0 && isMobileViewport()) {
      badge.textContent = unread > 99 ? "99+" : String(unread);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  function renderMobileTfChip(st) {
    const chip = $("mobileTfChip");
    if (!chip) return;
    const side = st.mode === "hotseat" ? st.initiative : st.playerSide;
    const myTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side);
    let tf = ENG.getTF(UI.selectedTfId);
    if (!tf || !myTFs.includes(tf)) tf = myTFs[0] || null;
    if (!tf) {
      chip.innerHTML = `<div class="m-chip-info"><div class="m-chip-title">無可行動縱隊</div></div>`;
      return;
    }

    const avatar =
      !tf.unidentified && tf.leaders[0]
        ? `<img src="assets/portraits/${encodeURIComponent(tf.leaders[0])}.webp" alt="" />`
        : `<span>?</span>`;
    const sticks = ENG.getStickCount(tf);
    const posDesc = ENG.isStation(tf)
      ? `收束點圓柱@${tf.hexes[0]}`
      : sticks === 1
      ? `木條 1/15 根@${tf.hexes[0]}`
      : `木條 ${sticks}/15 根 (${tf.hexes[0]}↔${tf.hexes[tf.hexes.length - 1]})`;

    chip.innerHTML = `
      <div class="m-chip-avatar">${avatar}</div>
      <div class="m-chip-info" id="mChipOpenTfs">
        <div class="m-chip-title">［木條 ${getTfStickNumber(tf)}］${getTfShortZh(tf)} ${tf.name}（${tf.cubes}塊・${ENG.getTimeLapseMP(tf)}移動力）</div>
        <div class="m-chip-sub">${posDesc}${ENG.isRiverSpanning(tf) ? "｜無橋跨河擲一骰" : ""}${tf.hasBaggage ? "｜大搬家" : ""}${tf.evasive ? "｜迴避" : ""}</div>
      </div>
      ${
        myTFs.length > 1
          ? `<button class="m-chip-cycle" id="mChipCycleBtn">換隊(${myTFs.indexOf(tf) + 1}/${myTFs.length})</button>`
          : `<button class="m-chip-cycle" id="mChipDrawerBtn">特技▾</button>`
      }
    `;

    chip.onclick = (e) => {
      if (e.target && e.target.id === "mChipCycleBtn") {
        e.stopPropagation();
        const nextIdx = (myTFs.indexOf(tf) + 1) % myTFs.length;
        const nextTF = myTFs[nextIdx];
        UI.selectedTfId = nextTF.id;
        if (nextTF.hexes.length > 0) {
          UI.selectedHexId = nextTF.hexes[nextTF.hexes.length - 1];
          focusHex(UI.selectedHexId);
        }
        renderAll();
        return;
      }
      setMobileDrawer("tfs");
    };
  }

  function formatPlayModeLabel(st, compact = false) {
    if (!st) return "🔴 扮紅對電腦";
    if (st.mode === "spectator") return compact ? "👁 觀戰解說" : "👁 觀戰解說（電腦對電腦・慢速解說）";
    if (st.mode === "fast") return compact ? "⚡ 快速推演" : "⚡ 快速推演（電腦對電腦・極速模擬）";
    if (st.mode === "hotseat") return compact ? "⚔ 雙人對戰" : "⚔ 雙人同機對戰（紅藍輪控）";
    if (st.playerSide === "kmt") return compact ? "🔵 扮國對電腦" : "🔵 單人：扮演國軍對紅軍智慧電腦對手";
    return compact ? "🔴 扮紅對電腦" : "🔴 單人：扮演紅軍對國軍智慧電腦對手";
  }

  function cyclePlayMode() {
    const st = ENG.state;
    if (!st) return;
    stopAiAuto();
    stopSpectatorPlay();
    if (st.scenarioNum === 0) {
      ENG.setPlayMode(st.mode === "solitaire" ? "hotseat" : "solitaire", "red");
    } else if (st.mode === "solitaire" && st.playerSide === "red") {
      ENG.setPlayMode("solitaire", "kmt");
    } else if (st.mode === "solitaire" && st.playerSide === "kmt") {
      ENG.setPlayMode("hotseat", "red");
    } else if (st.mode === "hotseat") {
      ENG.setPlayMode("spectator", "red");
    } else if (st.mode === "spectator") {
      ENG.setPlayMode("fast", "red");
    } else {
      ENG.setPlayMode("solitaire", "red");
    }
    const ctrlSide = ENG.state.mode === "hotseat" ? ENG.state.initiative : ENG.state.playerSide;
    const firstTF = ENG.state.tfs.find((t) => !t.offmap && !t.eliminated && !t.completed && t.side === ctrlSide);
    if (firstTF) UI.selectedTfId = firstTF.id;
    renderAll();
  }

  function openMobileMenuModal() {
    const st = ENG.state;
    openModal(
      `
      <div class="modal-hdr">
        <h2>☰ 戰役指揮選單 (第四版)</h2>
        <button class="btn-outline" id="mClose">關閉</button>
      </div>
      <div class="modal-body" style="display:flex;flex-direction:column;gap:10px;">
        <button class="btn-tutorial" id="mmTutorial" style="padding:13px;font-size:15.5px;">🎓 一步一步新手實戰教學（10 步學會全部玩法）</button>
        <button class="btn-brass" id="mmScenarios" style="padding:12px;font-size:15px;">🗺 選擇劇本（12 個雙人對稱長軌跡劇本）</button>
        <button class="btn-crimson" id="mmDebrief" style="padding:12px;font-size:15px;">📜 查看即時紅方淨分與《戰後簡報表》</button>
        <button class="btn-outline" id="mmBriefing" style="color:#221a13;background:#fff;padding:11px;font-size:14.5px;">📋 劇本簡報、雙方配置與通用離線自動對手卡</button>
        <button class="btn-outline" id="mmRules" style="color:#221a13;background:#fff;padding:11px;font-size:14.5px;">📖 核心規則速查（主動權・雙端木條・時間推移・梯隊野戰）</button>
        <div style="display:flex;gap:8px;">
          <button class="btn-brass" id="mmSpectator" style="flex:1;padding:11px;font-size:14px;">👁 觀戰解說模式</button>
          <button class="btn-crimson" id="mmFast" style="flex:1;padding:11px;font-size:14px;">⚡ 快速推演模式</button>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn-outline" id="mmAiConfig" style="flex:1;color:#221a13;background:#fff;padding:10px;font-size:13.5px;">🧠 智慧核心＆語言模型</button>
          <button class="btn-outline" id="mmBalanceLab" style="flex:1;color:#221a13;background:#fff;padding:10px;font-size:13.5px;">📊 百局平衡實驗室</button>
        </div>
        <button class="btn-outline" id="mmMode" style="color:#221a13;background:#fff;padding:11px;font-size:14.5px;">🔄 切換陣營／模式（目前：${formatPlayModeLabel(st, false)}）</button>
        <button class="btn-outline" id="mmRestart" style="color:#a6221a;background:#fff;border-color:#a6221a;padding:11px;font-size:14.5px;">↺ 重新開始本劇本</button>
      </div>
    `,
      "user"
    );
    $("mClose").onclick = closeModal;
    $("mmTutorial").onclick = () => {
      closeModal();
      setMobileDrawer("map");
      if (window.ChishuiTutorial) window.ChishuiTutorial.start();
    };
    $("mmScenarios").onclick = () => openScenarioModal();
    $("mmDebrief").onclick = () => openDebriefModal();
    $("mmBriefing").onclick = () => openBriefingModal();
    $("mmRules").onclick = () => openRulesModal();
    if ($("mmSpectator")) {
      $("mmSpectator").onclick = () => {
        closeModal();
        setMobileDrawer("map");
        const scNum = st.scenarioNum === 0 ? 1 : st.scenarioNum;
        loadScenarioUI(scNum, "spectator", "red");
      };
    }
    if ($("mmFast")) {
      $("mmFast").onclick = () => {
        closeModal();
        setMobileDrawer("map");
        const scNum = st.scenarioNum === 0 ? 1 : st.scenarioNum;
        loadScenarioUI(scNum, "fast", "red");
      };
    }
    if ($("mmAiConfig")) $("mmAiConfig").onclick = () => openAiConfigModal();
    if ($("mmBalanceLab")) $("mmBalanceLab").onclick = () => openBalanceLabModal();
    $("mmMode").onclick = () => {
      cyclePlayMode();
      closeModal();
    };
    $("mmRestart").onclick = () => {
      closeModal();
      if (st.scenarioNum === 0 && window.ChishuiTutorial) window.ChishuiTutorial.start();
      else loadScenarioUI(st.scenarioNum, st.mode, st.playerSide);
    };
  }

  // =====================================================================
  // 1:1 SVG BOARD RENDERER (STATIONS = 0 STICKS VS 1..15 UNDIRECTED STICKS)
  // =====================================================================
  function drawSvgBadge(parent, x, y, text, fillBg, textCol = "#ffffff") {
    const w = Math.max(210, text.length * 30 + 36);
    parent.appendChild(
      svgEl("rect", {
        x: x - w / 2,
        y: y - 34,
        width: w,
        height: 60,
        rx: 15,
        fill: fillBg,
        stroke: "#fff6dc",
        "stroke-width": 5,
        "pointer-events": "none",
      })
    );
    const bt = svgEl("text", {
      x,
      y: y + 7,
      "text-anchor": "middle",
      fill: textCol,
      "font-size": 29,
      "font-weight": "900",
      "pointer-events": "none",
    });
    bt.textContent = text;
    parent.appendChild(bt);
  }

  function renderBoardSvg(st) {
    const svg = $("boardSvg");
    svg.innerHTML = "";
    const R = DATA.meta.rPx;

    const gMarkers = svgEl("g");
    const gTrails = svgEl("g");
    const gPieces = svgEl("g");
    const gHighlights = svgEl("g");
    const gHits = svgEl("g");

    for (const ek of st.markers.boats) {
      const f = FERRIES[ek];
      if (!f) continue;
      const [mx, my] = f.mid;
      gMarkers.appendChild(svgEl("image", { href: "assets/markers/boats.png", x: mx - 68, y: my - 68, width: 136, height: 136 }));
    }
    for (const ek of [...st.markers.burnedFerries, ...st.markers.kmtFortFerries]) {
      const f = FERRIES[ek];
      if (!f) continue;
      const [mx, my] = f.mid;
      gMarkers.appendChild(svgEl("image", { href: "assets/markers/fort.png", x: mx - 60, y: my - 60, width: 120, height: 120 }));
      gMarkers.appendChild(svgEl("line", { x1: mx - 46, y1: my - 46, x2: mx + 46, y2: my + 46, stroke: "#e0241a", "stroke-width": 14 }));
      gMarkers.appendChild(svgEl("line", { x1: mx + 46, y1: my - 46, x2: mx - 46, y2: my + 46, stroke: "#e0241a", "stroke-width": 14 }));
    }

    // v5.0 Red Engineer Temporary Pontoon Bridges (工兵臨時浮橋)
    for (const ek of st.markers.pontoonBridges || []) {
      const [haId, hbId] = String(ek).split("-");
      const ha = HEXES[haId];
      const hb = HEXES[hbId];
      if (!ha || !hb) continue;
      const mx = (ha.x + hb.x) / 2;
      const my = (ha.y + hb.y) / 2;
      const ang = (Math.atan2(hb.y - ha.y, hb.x - ha.x) * 180) / Math.PI;
      const pg = svgEl("g", { transform: `translate(${mx.toFixed(1)}, ${my.toFixed(1)}) rotate(${ang.toFixed(1)})` });
      pg.appendChild(svgEl("rect", { x: -58, y: -22, width: 116, height: 44, rx: 9, fill: "#7d3d12", stroke: "#ffd25a", "stroke-width": 6 }));
      for (const px of [-36, -12, 12, 36]) {
        pg.appendChild(svgEl("line", { x1: px, y1: -18, x2: px, y2: 18, stroke: "#e7b867", "stroke-width": 5 }));
      }
      gMarkers.appendChild(pg);
      drawSvgBadge(gMarkers, mx, my - 38, "工兵浮橋", "#9e2518", "#fff5d6");
    }

    // v5.0 KMT Fortified Pillboxes (國軍碉堡群)
    for (const hid of st.markers.pillboxes || []) {
      const h = HEXES[hid];
      if (!h) continue;
      const px = h.x - 102;
      const py = h.y + 82;
      const bg = svgEl("g", { transform: `translate(${px.toFixed(1)}, ${py.toFixed(1)})` });
      bg.appendChild(svgEl("polygon", { points: "-42,-28 42,-28 52,18 -52,18", fill: "#5a636e", stroke: "#183e7a", "stroke-width": 7 }));
      bg.appendChild(svgEl("rect", { x: -24, y: -12, width: 48, height: 12, rx: 3, fill: "#16191e" }));
      bg.appendChild(svgEl("rect", { x: -48, y: 18, width: 96, height: 24, rx: 6, fill: "#1d4a8f", stroke: "#dcebff", "stroke-width": 3 }));
      const t = svgEl("text", { x: 0, y: 36, "text-anchor": "middle", fill: "#ffffff", "font-size": 19, "font-weight": "900" });
      t.textContent = "碉堡-1";
      bg.appendChild(t);
      gMarkers.appendChild(bg);
    }

    for (const hid of st.markers.rv) {
      const h = HEXES[hid];
      if (h) gMarkers.appendChild(svgEl("image", { href: "assets/markers/rv.png", x: h.x - 135, y: h.y - 125, width: 124, height: 124 }));
    }
    for (const hid of st.markers.militia) {
      const h = HEXES[hid];
      if (h) gMarkers.appendChild(svgEl("image", { href: "assets/markers/militia.png", x: h.x + 16, y: h.y - 130, width: 120, height: 120 }));
    }
    for (const hid of st.markers.scoutsRed || []) {
      const h = HEXES[hid];
      if (!h) continue;
      const sy = st.markers.rv.has(hid) ? h.y + 8 : h.y - 132;
      gMarkers.appendChild(svgEl("image", { href: "assets/markers/scout_red.png", x: h.x - 148, y: sy, width: 122, height: 122 }));
    }
    for (const hid of st.markers.scoutsKmt || []) {
      const h = HEXES[hid];
      if (!h) continue;
      const sy = st.markers.militia.has(hid) ? h.y + 8 : h.y - 132;
      gMarkers.appendChild(svgEl("image", { href: "assets/markers/scout_kmt.png", x: h.x + 28, y: sy, width: 122, height: 122 }));
    }

    const layout = computeBoardPieceLayout(st);

    // 1. STATION CYLINDERS (收束點圓柱 = 0 根木條)
    for (const cyl of layout.cylinders) {
      const { tf, hid, cx, cy } = cyl;
      const stCol = STICK_STYLES[tf.stick] || STICK_STYLES.red;
      const isSel = tf.id === UI.selectedTfId;
      const shortCode = getTfShortZh(tf);
      const tfNum = getTfStickNumber(tf);
      const rCyl = cyl.r;

      const grp = svgEl("g", { class: "svg-piece", style: "cursor:pointer" });
      if (isSel) {
        grp.appendChild(svgEl("circle", { cx, cy, r: rCyl + 18, fill: "none", stroke: "#ffd24c", "stroke-width": 12, "stroke-dasharray": "20,10" }));
      }
      grp.appendChild(svgEl("circle", { cx: cx + 6, cy: cy + 11, r: rCyl, fill: "rgba(0,0,0,0.42)" }));
      grp.appendChild(svgEl("circle", { cx, cy: cy + 6, r: rCyl, fill: stCol.edge }));
      grp.appendChild(svgEl("circle", { cx, cy, r: rCyl, fill: stCol.fill, stroke: stCol.edge, "stroke-width": 6.5 }));
      grp.appendChild(svgEl("circle", { cx, cy, r: rCyl - 11, fill: "none", stroke: "#ebd096", "stroke-width": 3.5 }));

      if (!tf.unidentified && tf.leaders.length > 0) {
        const clipId = `clip-${tf.id}-${hid}`;
        const clip = svgEl("clipPath", { id: clipId });
        clip.appendChild(svgEl("circle", { cx, cy: cy - 8, r: 49 }));
        grp.appendChild(clip);
        grp.appendChild(
          svgEl("image", {
            href: `assets/portraits/${encodeURIComponent(tf.leaders[0])}.webp`,
            x: cx - 49,
            y: cy - 60,
            width: 98,
            height: 114,
            "clip-path": `url(#${clipId})`,
            preserveAspectRatio: "xMidYMid slice",
          })
        );
      } else {
        const qTxt = svgEl("text", { x: cx, y: cy + 6, "text-anchor": "middle", fill: stCol.text, "font-size": 62, "font-weight": "900" });
        qTxt.textContent = `?${tfNum}`;
        grp.appendChild(qTxt);
      }

      grp.appendChild(svgEl("rect", { x: cx - 74, y: cy + 36, width: 148, height: 40, rx: 10, fill: "#221912", stroke: "#ebd096", "stroke-width": 3 }));
      const lbl = svgEl("text", { x: cx, y: cy + 63, "text-anchor": "middle", fill: "#fff7e4", "font-size": 23, "font-weight": "800" });
      lbl.textContent = tf.unidentified ? `#${tfNum} ${shortCode}未辨` : `#${tfNum} ${shortCode}・${tf.cubes}塊`;
      grp.appendChild(lbl);

      if (tf.contactHex === hid) grp.appendChild(svgEl("image", { href: "assets/markers/contact.png", x: cx + 40, y: cy - 88, width: 72, height: 72 }));
      if (tf.hasDecoy) grp.appendChild(svgEl("image", { href: "assets/markers/decoy.png", x: cx - 110, y: cy - 88, width: 72, height: 72 }));
      if (tf.hasBaggage) grp.appendChild(svgEl("image", { href: "assets/markers/baggage.png", x: cx - 110, y: cy - 18, width: 70, height: 70 }));

      grp.addEventListener("click", (ev) => {
        if (UI.cam.moved) return;
        ev.stopPropagation();
        onHexOrPieceClicked(hid, tf.id);
      });
      gPieces.appendChild(grp);
    }

    // 2. UNDIRECTED TRAJECTORIES: Smooth C1 Bezier Dashed Line + Non-Crossing Two-End Numbered Wooden Sticks!
    for (const tr of layout.trajectories) {
      const { tf, pathD, sticks } = tr;
      const stCol = STICK_STYLES[tf.stick] || STICK_STYLES.red;
      const isSel = tf.id === UI.selectedTfId;
      const tfNum = getTfStickNumber(tf);

      // Smooth end-to-end dashed connectors between consecutive stick end-caps
      if (pathD) {
        gTrails.appendChild(
          svgEl("path", {
            d: pathD,
            fill: "none",
            stroke: stCol.edge,
            "stroke-width": isSel ? 22 : 16,
            "stroke-dasharray": "18,14",
            "stroke-linecap": "round",
            opacity: isSel ? "0.88" : "0.70",
            "pointer-events": "none",
          })
        );
        gTrails.appendChild(
          svgEl("path", {
            d: pathD,
            fill: "none",
            stroke: isSel ? "#ffd24c" : stCol.fill,
            "stroke-width": isSel ? 14 : 9.5,
            "stroke-dasharray": "18,14",
            "stroke-linecap": "round",
            opacity: isSel ? "0.98" : "0.95",
            "pointer-events": "none",
          })
        );
      }

      for (const sp of sticks) {
        const { segIdx, totalSticks, hid, cx, cy, angDeg, ux, uy } = sp;
        const sw = STICK_W;
        const sh = STICK_H;
        const isEndpoint = segIdx === 0 || segIdx === totalSticks - 1;

        // Normalize visual angle to (-90, +90] so numbers stamped at both ends are always upright!
        let drawAng = ((angDeg % 360) + 360) % 360;
        if (drawAng > 90 && drawAng <= 270) drawAng -= 180;

        const sGrp = svgEl("g", {
          transform: `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${drawAng.toFixed(2)})`,
          style: "cursor:pointer",
        });
        const tip = svgEl("title");
        tip.textContent = `${getTfShortZh(tf)}號 ${tf.name}｜木條編號 ${tfNum}（共 ${totalSticks}/15 根・格 ${hid} ${HEXES[hid].name || ""}）`;
        sGrp.appendChild(tip);

        if (isSel) {
          sGrp.appendChild(
            svgEl("rect", {
              x: -sw / 2 - 7,
              y: -sh / 2 - 7,
              width: sw + 14,
              height: sh + 14,
              rx: 8,
              fill: "none",
              stroke: "#ffd24c",
              "stroke-width": 6,
            })
          );
        }
        // Soft shadow & 3D beveled wooden bar
        sGrp.appendChild(svgEl("rect", { x: -sw / 2 + 4, y: -sh / 2 + 7, width: sw, height: sh, rx: 4.5, fill: "rgba(0,0,0,0.36)" }));
        sGrp.appendChild(svgEl("rect", { x: -sw / 2, y: -sh / 2 + 3.5, width: sw, height: sh, rx: 4.5, fill: stCol.edge }));
        sGrp.appendChild(
          svgEl("rect", {
            x: -sw / 2,
            y: -sh / 2,
            width: sw,
            height: sh,
            rx: 4.5,
            fill: stCol.fill,
            stroke: stCol.edge,
            "stroke-width": 4,
          })
        );
        sGrp.appendChild(
          svgEl("line", {
            x1: -sw / 2 + 5,
            y1: -sh / 2 + 5.5,
            x2: sw / 2 - 5,
            y2: -sh / 2 + 5.5,
            stroke: stCol.hi,
            "stroke-width": 3.5,
          })
        );

        // Stamped end-zone divider lines & Task Force digit at BOTH ends (authentic physical wooden stick!)
        const endBandW = 42;
        sGrp.appendChild(
          svgEl("line", {
            x1: -sw / 2 + endBandW,
            y1: -sh / 2 + 4,
            x2: -sw / 2 + endBandW,
            y2: sh / 2 - 4,
            stroke: stCol.edge,
            "stroke-width": 2,
            opacity: "0.42",
          })
        );
        sGrp.appendChild(
          svgEl("line", {
            x1: sw / 2 - endBandW,
            y1: -sh / 2 + 4,
            x2: sw / 2 - endBandW,
            y2: sh / 2 - 4,
            stroke: stCol.edge,
            "stroke-width": 2,
            opacity: "0.42",
          })
        );
        if (isEndpoint && totalSticks >= 2) {
          sGrp.appendChild(
            svgEl("rect", {
              x: -sw / 2 + 3,
              y: -sh / 2 + 3,
              width: sw - 6,
              height: sh - 6,
              rx: 3,
              fill: "none",
              stroke: tf.stick === "white" ? "#b88418" : "#ffe08a",
              "stroke-width": 2,
              opacity: "0.75",
            })
          );
        }

        const numLeft = svgEl("text", {
          x: -sw / 2 + endBandW / 2 + 1,
          y: 9,
          "text-anchor": "middle",
          fill: stCol.text,
          "font-size": 25,
          "font-weight": "900",
        });
        numLeft.textContent = tfNum;
        sGrp.appendChild(numLeft);

        const numRight = svgEl("text", {
          x: sw / 2 - endBandW / 2 - 1,
          y: 9,
          "text-anchor": "middle",
          fill: stCol.text,
          "font-size": 25,
          "font-weight": "900",
        });
        numRight.textContent = tfNum;
        sGrp.appendChild(numRight);

        sGrp.addEventListener("click", (ev) => {
          if (UI.cam.moved) return;
          ev.stopPropagation();
          onHexOrPieceClicked(hid, tf.id);
        });
        gPieces.appendChild(sGrp);

        // Tactical markers placed normal to the stick so they never cover the stick's end numbers
        const pnx = -uy;
        const pny = ux;
        if (tf.intelHexes.includes(hid)) {
          gPieces.appendChild(
            svgEl("image", {
              href: "assets/markers/intel.png",
              x: (cx + pnx * 52 - 39).toFixed(1),
              y: (cy + pny * 52 - 39).toFixed(1),
              width: 78,
              height: 78,
              "pointer-events": "none",
            })
          );
        }
        if (tf.contactHex === hid) {
          gPieces.appendChild(
            svgEl("image", {
              href: "assets/markers/contact.png",
              x: (cx - pnx * 52 - 39).toFixed(1),
              y: (cy - pny * 52 - 39).toFixed(1),
              width: 78,
              height: 78,
              "pointer-events": "none",
            })
          );
        }
        if (segIdx === totalSticks - 1 && tf.hasDecoy) {
          gPieces.appendChild(
            svgEl("image", {
              href: "assets/markers/decoy.png",
              x: (cx - pnx * 54 - 38).toFixed(1),
              y: (cy - pny * 54 - 38).toFixed(1),
              width: 76,
              height: 76,
              "pointer-events": "none",
            })
          );
        }
      }
    }

    if (UI.selectedHexId && HEXES[UI.selectedHexId]) {
      const sh = HEXES[UI.selectedHexId];
      gHighlights.appendChild(svgEl("polygon", { points: hexVerticesStr(sh.x, sh.y, R - 6), class: "hex-selected" }));
    }

    // A. INTERACTIVE RUBBER-BAND PREVIEW DASHED CURVE & DRAGGABLE WAYPOINT HANDLES (Confirm to lay wooden sticks!)
    if (st.marchDraft && layout.draftPreview) {
      const draft = st.marchDraft;
      const dp = layout.draftPreview;
      const tf = dp.tf;
      const stCol = STICK_STYLES[tf.stick] || STICK_STYLES.red;

      // 1. Highlight Origin Hex(es) (clickable to switch active extension end)
      if (draft.origHexes.length >= 2) {
        const activeOrig = draft.activeEnd === "start" ? dp.origA : dp.origB;
        const altOrig = draft.activeEnd === "start" ? dp.origB : dp.origA;
        const hAct = HEXES[activeOrig];
        const hAlt = HEXES[altOrig];
        if (hAct) {
          gHighlights.appendChild(svgEl("polygon", { points: hexVerticesStr(hAct.x, hAct.y, R - 10), class: "hex-march-origin-active" }));
          const hasBranch = draft.activeEnd === "start" ? draft.startExt.length > 0 : draft.endExt.length > 0;
          if (!hasBranch) {
            drawSvgBadge(gHighlights, hAct.x, hAct.y - 118, `🚩 起點端 ${activeOrig}`, "#8f6510");
          }
        }
        if (hAlt && dp.totalPlanned < 15) {
          gHighlights.appendChild(svgEl("polygon", { points: hexVerticesStr(hAlt.x, hAlt.y, R - 14), class: "hex-march-origin-alt" }));
          const altHasBranch = draft.activeEnd === "start" ? draft.endExt.length > 0 : draft.startExt.length > 0;
          if (!altHasBranch) {
            drawSvgBadge(gHighlights, hAlt.x, hAlt.y - 118, `📍 點此改從 ${altOrig} 延伸`, "#165c78");
          }
        }
      } else {
        const hOrig = HEXES[dp.origA];
        if (hOrig) {
          gHighlights.appendChild(svgEl("polygon", { points: hexVerticesStr(hOrig.x, hOrig.y, R - 10), class: "hex-march-origin-active" }));
          if (!dp.hasCurve) {
            drawSvgBadge(gHighlights, hOrig.x, hOrig.y - 126, `🚩 起點 ${dp.origA}（點選終點格畫虛線）`, "#8f6510");
          } else if (draft.activeEnd === "start" && draft.startExt.length === 0 && dp.totalPlanned < 15) {
            drawSvgBadge(gHighlights, hOrig.x, hOrig.y - 126, `🚩 已選 ${dp.origA} 向另一端延伸`, "#8f6510");
          } else if (draft.endExt.length > 0 && draft.startExt.length === 0 && dp.totalPlanned < 15) {
            drawSvgBadge(gHighlights, hOrig.x, hOrig.y - 126, `📍 點 ${dp.origA} 可向另一端延伸`, "#165c78");
          }
        }
      }

      // 2. Render Glowing Preview Dashed Curve (before physical wooden sticks are laid!)
      if (dp.hasCurve && dp.previewPathD) {
        gHighlights.appendChild(
          svgEl("path", {
            d: dp.previewPathD,
            fill: "none",
            stroke: stCol.edge,
            "stroke-width": 28,
            "stroke-dasharray": "24,18",
            "stroke-linecap": "round",
            opacity: "0.86",
            "pointer-events": "none",
          })
        );
        gHighlights.appendChild(
          svgEl("path", {
            d: dp.previewPathD,
            fill: "none",
            stroke: stCol.fill,
            "stroke-width": 19,
            "stroke-dasharray": "24,18",
            "stroke-linecap": "round",
            opacity: "0.96",
            "pointer-events": "none",
          })
        );
        gHighlights.appendChild(
          svgEl("path", {
            d: dp.previewPathD,
            fill: "none",
            stroke: "#ffe27a",
            "stroke-width": 7.5,
            "stroke-dasharray": "24,18",
            "stroke-linecap": "round",
            opacity: "0.95",
            "pointer-events": "none",
          })
        );
      }

      // 3. Render Draggable Waypoint Beads & Target Bullseye Handles along the Relaxed Curve
      for (const node of dp.nodes) {
        const nh = HEXES[node.hid];
        if (!nh) continue;
        gHighlights.appendChild(
          svgEl("polygon", {
            points: hexVerticesStr(nh.x, nh.y, R - 12),
            class: node.isTip ? "hex-preview-tip" : "hex-preview-route",
          })
        );

        if (node.ferry) {
          drawSvgBadge(gHighlights, node.x, node.y - 68, `🌉 ${node.ferry.name}`, "#c45c0c");
        }

        const hGrp = svgEl("g", { class: "preview-drag-node", "pointer-events": "none" });
        if (node.isTip) {
          hGrp.appendChild(svgEl("circle", { cx: node.x, cy: node.y, r: 44, fill: "rgba(0,0,0,0.42)" }));
          hGrp.appendChild(
            svgEl("circle", {
              cx: node.x,
              cy: node.y,
              r: 40,
              fill: "#1b7537",
              stroke: "#ffe27a",
              "stroke-width": 7,
            })
          );
          hGrp.appendChild(
            svgEl("circle", {
              cx: node.x,
              cy: node.y,
              r: 18,
              fill: stCol.fill,
              stroke: "#ffffff",
              "stroke-width": 5,
            })
          );
          drawSvgBadge(gHighlights, node.x, node.y + 72, `🎯 終點 ${node.hid} (${dp.totalPlanned}/15格)`, "#176630");
        } else {
          const rDot = node.isWaypoint ? 33 : 27;
          hGrp.appendChild(svgEl("circle", { cx: node.x, cy: node.y + 3, r: rDot + 2, fill: "rgba(0,0,0,0.38)" }));
          hGrp.appendChild(
            svgEl("circle", {
              cx: node.x,
              cy: node.y,
              r: rDot,
              fill: node.isWaypoint ? "#9a5b08" : "#261c13",
              stroke: "#ffe27a",
              "stroke-width": node.isWaypoint ? 6.5 : 5,
            })
          );
          const lbl = svgEl("text", {
            x: node.x,
            y: node.y + 8,
            "text-anchor": "middle",
            fill: "#fff8e6",
            "font-size": node.isWaypoint ? 25 : 22,
            "font-weight": "900",
          });
          lbl.textContent = node.isWaypoint ? "✥" : "⠿";
          hGrp.appendChild(lbl);
        }
        gHighlights.appendChild(hGrp);
      }
    }

    // B. INTERACTIVE TIME-LAPSE HIGHLIGHTS (Two-ended MP removal OR Station placement!)
    if (st.activeTimeLapse) {
      const tl = st.activeTimeLapse;
      if (!tl.awaitingStationPick) {
        const ends = ENG.getRemovableEnds(tl);
        for (const e of ends) {
          const eh = HEXES[e.hexId];
          if (!eh) continue;
          const poly = svgEl("polygon", {
            points: hexVerticesStr(eh.x, eh.y, R - 10),
            class: e.hasIntel ? "hex-remove-intel" : "hex-remove-stick",
          });
          poly.addEventListener("click", (ev) => {
            if (UI.cam.moved) return;
            ev.stopPropagation();
            const r = ENG.removeTimeLapseStick(e.hexId);
            if (!r.ok && r.msg) showBanner(r.msg, true);
            else hideBanner();
          });
          gHighlights.appendChild(poly);
          drawSvgBadge(
            gHighlights,
            eh.x,
            eh.y,
            `✂ 拔 -${ENG.fmtMP(e.cost)}點${e.reason ? `·${e.reason}` : ""}${e.hasIntel ? "(情報)" : ""}`,
            e.hasIntel ? "#b37409" : "#b82d18"
          );
        }
      } else {
        for (const hid of tl.removedHexes) {
          const rh = HEXES[hid];
          if (!rh) continue;
          const poly = svgEl("polygon", {
            points: hexVerticesStr(rh.x, rh.y, R - 10),
            class: "hex-place-station",
          });
          poly.addEventListener("click", (ev) => {
            if (UI.cam.moved) return;
            ev.stopPropagation();
            const r = ENG.pickTimeLapseStationHex(hid);
            if (!r.ok && r.msg) showBanner(r.msg, true);
            else hideBanner();
          });
          gHighlights.appendChild(poly);
          drawSvgBadge(gHighlights, rh.x, rh.y, `📍 放圓柱 @ ${hid}`, "#1d7a3c");
        }
      }
    }

    // C. TARGET ACTION CANDIDATES (Signals / Sweep / Engage / Air / Scout / Guerrilla)
    const targetCandidates = getActionCandidates(st);
    const seenCandHex = new Set();
    for (const cand of targetCandidates) {
      if (seenCandHex.has(`${cand.mode}:${cand.hexId}`)) continue;
      seenCandHex.add(`${cand.mode}:${cand.hexId}`);
      const ch = HEXES[cand.hexId];
      if (!ch) continue;
      let polyCls = "hex-target-attack";
      if (cand.mode === "scout_pick") polyCls = "hex-scout-pick";
      else if (cand.mode === "scout_deploy") polyCls = cand.hasEnemyTraj ? "hex-scout-hit" : "hex-scout-deploy";

      const poly = svgEl("polygon", { points: hexVerticesStr(ch.x, ch.y, R - 10), class: polyCls });
      poly.addEventListener("click", (ev) => {
        if (UI.cam.moved) return;
        ev.stopPropagation();
        executeCandidateAction(cand);
      });
      gHighlights.appendChild(poly);

      if (cand.mode === "scout_pick") {
        drawSvgBadge(gHighlights, ch.x, ch.y, `🔭 拔起移防`, "#195a8a");
      } else if (cand.mode === "scout_deploy" && cand.hasEnemyTraj) {
        drawSvgBadge(gHighlights, ch.x, ch.y, `🔭 偵破敵軌(掛情報)`, "#b86b0b");
      }
    }

    // D. TUTORIAL SPOTLIGHT RINGS
    const tutHexes = window.ChishuiTutorial ? window.ChishuiTutorial.getTargetHexes() : [];
    for (const thid of tutHexes) {
      const th = HEXES[thid];
      if (!th) continue;
      gHighlights.appendChild(svgEl("polygon", { points: hexVerticesStr(th.x, th.y, R + 8), class: "tut-hex-ring" }));
      gHighlights.appendChild(
        svgEl("rect", {
          x: th.x - 104,
          y: th.y - R - 46,
          width: 208,
          height: 54,
          rx: 14,
          fill: "#ffd24c",
          stroke: "#2b1d0d",
          "stroke-width": 6,
          "pointer-events": "none",
        })
      );
      const tLbl = svgEl("text", {
        x: th.x,
        y: th.y - R - 9,
        "text-anchor": "middle",
        fill: "#1f1306",
        "font-size": 29,
        "font-weight": "900",
        "pointer-events": "none",
      });
      tLbl.textContent = `🎓 ${thid}`;
      gHighlights.appendChild(tLbl);
    }

    for (const h of Object.values(HEXES)) {
      const hit = svgEl("polygon", { points: hexVerticesStr(h.x, h.y, R - 2), class: "hex-hit" });
      hit.addEventListener("click", () => {
        if (UI.cam.moved) return;
        onHexOrPieceClicked(h.id, null);
      });
      gHits.appendChild(hit);
    }

    svg.appendChild(gMarkers);
    svg.appendChild(gTrails);
    svg.appendChild(gHits);
    svg.appendChild(gPieces);
    svg.appendChild(gHighlights);
  }

  // =====================================================================
  // CANDIDATE TARGET FINDER
  // =====================================================================
  function getActionCandidates(st) {
    if (!UI.actionMode) return [];
    const side = st.initiative;
    const opp = side === "red" ? "kmt" : "red";
    const selTF = ENG.getTF(UI.selectedTfId);
    const list = [];

    if (UI.actionMode === "signals") {
      for (const e of st.tfs) {
        if (e.offmap || e.eliminated || e.completed || e.side !== opp || ENG.isStation(e)) continue;
        for (const ih of e.intelHexes) list.push({ mode: "signals", targetTf: e, hexId: ih });
      }
    } else if (UI.actionMode === "sweep" && selTF && selTF.side === side) {
      for (const h of selTF.hexes) {
        for (const e of st.tfs) {
          if (e.offmap || e.eliminated || e.completed || e.side !== opp || ENG.isStation(e)) continue;
          if (e.hexes.includes(h)) list.push({ mode: "sweep", activeTf: selTF, targetTf: e, hexId: h });
        }
      }
    } else if (UI.actionMode === "engage" && selTF && selTF.side === side) {
      for (const h of selTF.hexes) {
        for (const e of st.tfs) {
          if (e.offmap || e.eliminated || e.completed || e.side !== opp || !ENG.isStation(e)) continue;
          if (e.hexes[0] === h) list.push({ mode: "engage", activeTf: selTF, targetTf: e, hexId: h });
        }
      }
    } else if (UI.actionMode === "air" && side === "kmt") {
      for (const e of st.tfs) {
        if (e.offmap || e.eliminated || e.completed || e.side !== "red") continue;
        for (const h of e.hexes) {
          if (!HEXES[h].fog && ENG.getAirSupportMod("kmt", h) > 0) list.push({ mode: "air", targetTf: e, hexId: h });
        }
      }
    } else if (UI.actionMode === "scout") {
      const myScouts = ENG.getScoutSet(side);
      const cap = ENG.getScoutCap(side);
      if (myScouts.size >= cap && !UI.relocateScoutFromHex) {
        for (const sh of myScouts) {
          list.push({ mode: "scout_pick", hexId: sh });
        }
      } else {
        for (const item of ENG.getLegalScoutDeployHexes(side)) {
          list.push({ mode: "scout_deploy", hexId: item.hexId, hasEnemyTraj: item.hasEnemyTraj });
        }
      }
    } else if (UI.actionMode === "guerrilla" && selTF && selTF.side === side) {
      for (const h of selTF.hexes) {
        for (const e of st.tfs) {
          if (e.offmap || e.eliminated || e.completed || e.side !== opp) continue;
          if (e.hexes.includes(h)) list.push({ mode: "guerrilla", activeTf: selTF, targetTf: e, hexId: h });
        }
      }
    }
    return list;
  }

  function executeCandidateAction(cand) {
    UI.actionMode = null;
    hideBanner();
    const st = ENG.state;

    if (cand.mode === "signals") {
      // Optional friendly trajectory Time Lapse in the same hex (Atlantic Chase p. 22 & p. 45)
      const coFriendlyTrajs = st.tfs.filter(
        (t) => !t.offmap && !t.eliminated && !t.completed && t.side === st.initiative && !ENG.isStation(t) && t.hexes.includes(cand.hexId)
      );
      if (coFriendlyTrajs.length > 0 && st.scenarioNum !== 0) {
        openModal(
          `
          <div class="modal-hdr">
            <h2>📡 情報鎖定 — ${cand.hexId} ${HEXES[cand.hexId].name || ""}</h2>
            <button class="btn-outline" id="mClose">取消</button>
          </div>
          <div class="modal-body" style="display:flex;flex-direction:column;gap:10px;">
            <p>即將把敵方 <b>${cand.targetTf.name}</b> 強制收束為 <b>${cand.hexId} 收束點（圓柱）</b>。同格有我方木條軌跡，您可自選是否順帶對其中 1 支執行時間推移：</p>
            <button class="btn-crimson" id="sigBtnNoContract" style="padding:11px;font-size:14.5px;">⚡ 直接鎖定敵軍（我方軌跡保持不動）</button>
            ${coFriendlyTrajs
              .map(
                (f) =>
                  `<button class="btn-brass" data-sig-contract="${f.id}" style="padding:11px;font-size:14px;">✂ 鎖定敵軍 ＋ 順帶收攏我方【${f.name}】軌跡</button>`
              )
              .join("")}
          </div>
        `,
          "user"
        );
        $("mClose").onclick = closeModal;
        $("sigBtnNoContract").onclick = () => {
          closeModal();
          ENG.actionSignals(cand.targetTf.id, cand.hexId, null);
        };
        $("modalCard").querySelectorAll("[data-sig-contract]").forEach((b) => {
          b.onclick = () => {
            closeModal();
            ENG.actionSignals(cand.targetTf.id, cand.hexId, b.getAttribute("data-sig-contract"));
          };
        });
        return;
      }
      ENG.actionSignals(cand.targetTf.id, cand.hexId, null);
    } else if (cand.mode === "sweep") {
      ENG.actionSweep(cand.activeTf.id, cand.targetTf.id, cand.hexId);
    } else if (cand.mode === "engage") {
      ENG.actionEngage(cand.activeTf.id, cand.targetTf.id, cand.hexId);
    } else if (cand.mode === "air") {
      const airInfo = ENG.getNearestActiveAirbase(cand.hexId);
      const airCity = airInfo ? `${airInfo.airHex} ${HEXES[airInfo.airHex].name || ""}機場（距 ${airInfo.dist} 格，+${airInfo.mod}）` : "國軍機場";
      const isSt = ENG.isStation(cand.targetTf);
      openModal(
        `
        <div class="modal-hdr">
          <h2>🛩️ 國軍空軍出擊 — ${cand.hexId} ${HEXES[cand.hexId].name || ""}</h2>
          <button class="btn-outline" id="mClose">取消</button>
        </div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:10px;">
          <p style="margin:0;font-size:13.5px;color:#3b2d1f;">起飛基地：<b>${airCity}</b>｜目標：<b>${cand.targetTf.name}</b>（${
          isSt ? "收束點圓柱" : `${cand.targetTf.hexes.length} 根木條軌跡`
        }）</p>
          <button class="btn-brass" id="airBtnRecon" style="padding:12px;font-size:14.5px;">🛩️ 執行【空軍偵察】（擲兩骰+${
            airInfo ? airInfo.mod : 1
          }${HEXES[cand.hexId].lv === 0 ? "+1盆地" : ""} ≥ 7 掛上「${isSt ? "接觸" : "情報"}」標記，結尾 奪權）</button>
          <button class="btn-crimson" id="airBtnStrike" style="padding:12px;font-size:14.5px;">💣 執行【空襲轟炸】（依航跡總數查《空襲表》轟炸兵力木塊，結尾 爭權）</button>
        </div>
      `,
        "user"
      );
      $("mClose").onclick = closeModal;
      $("airBtnRecon").onclick = () => {
        closeModal();
        ENG.actionAirRecon(cand.targetTf.id, cand.hexId);
      };
      $("airBtnStrike").onclick = () => {
        closeModal();
        ENG.actionAirStrike(cand.targetTf.id, cand.hexId);
      };
    } else if (cand.mode === "scout_pick") {
      UI.actionMode = "scout";
      UI.relocateScoutFromHex = cand.hexId;
      showBanner(`已拔起 ${cand.hexId} 偵察兵，請點選綠／橘框目標格（距己方縱隊 ≤ 2 格）重新部署！`, false);
      renderAll();
    } else if (cand.mode === "scout_deploy") {
      const fromHex = UI.relocateScoutFromHex;
      UI.relocateScoutFromHex = null;
      const r = ENG.actionDeployScout(cand.hexId, fromHex);
      if (!r.ok && r.msg) showBanner(r.msg, true);
    } else if (cand.mode === "guerrilla") {
      const canAmbush =
        ENG.isStation(cand.targetTf) || cand.targetTf.intelHexes.includes(cand.hexId) || cand.targetTf.contactHex === cand.hexId;
      const canIntel = !ENG.isStation(cand.targetTf) && !cand.targetTf.intelHexes.includes(cand.hexId);

      if (canAmbush && canIntel) {
        openModal(
          `
          <div class="modal-hdr">
            <h2>🌲 游擊戰術選擇 — ${cand.hexId} ${HEXES[cand.hexId].name || ""}</h2>
            <button class="btn-outline" id="mClose">取消</button>
          </div>
          <div class="modal-body" style="display:flex;flex-direction:column;gap:10px;">
            <button class="btn-crimson" id="gBtnAmbush" style="padding:11px;font-size:14.5px;">🗡 發動【游擊伏擊】（檢定打擊敵方兵力木塊）</button>
            <button class="btn-brass" id="gBtnIntel" style="padding:11px;font-size:14.5px;">👁 執行【游擊偵察】（直接對敵軌跡掛上「情報」標記）</button>
          </div>
        `,
          "user"
        );
        $("mClose").onclick = closeModal;
        $("gBtnAmbush").onclick = () => {
          closeModal();
          ENG.actionGuerrilla(cand.activeTf.id, cand.targetTf.id, cand.hexId, "ambush");
        };
        $("gBtnIntel").onclick = () => {
          closeModal();
          ENG.actionGuerrilla(cand.activeTf.id, cand.targetTf.id, cand.hexId, "intel");
        };
      } else if (canAmbush) {
        ENG.actionGuerrilla(cand.activeTf.id, cand.targetTf.id, cand.hexId, "ambush");
      } else {
        ENG.actionGuerrilla(cand.activeTf.id, cand.targetTf.id, cand.hexId, "intel");
      }
    }
  }

  function handleMarchStepClick(toHex, preferredEnd = null) {
    const res = ENG.setMarchTargetHex(toHex, preferredEnd);
    if (!res.ok) {
      if (res.msg) showBanner(res.msg, true);
      return;
    }
    UI.selectedHexId = toHex;
    hideBanner();
  }

  function onHexOrPieceClicked(hexId, tfId) {
    const st = ENG.state;
    if (st.activeTimeLapse) {
      if (st.activeTimeLapse.awaitingStationPick) {
        const r = ENG.pickTimeLapseStationHex(hexId);
        if (!r.ok && r.msg) showBanner(r.msg, true);
        else hideBanner();
      } else {
        const r = ENG.removeTimeLapseStick(hexId);
        if (!r.ok && r.msg) showBanner(r.msg, true);
        else hideBanner();
      }
      return;
    }
    if (st.marchDraft) {
      handleMarchStepClick(hexId);
      return;
    }
    UI.selectedHexId = hexId;
    if (tfId) {
      const clickedTF = ENG.getTF(tfId);
      if (clickedTF && clickedTF.side === st.initiative) {
        UI.selectedTfId = tfId;
      }
    } else {
      const myTF = st.tfs.find((t) => !t.offmap && !t.eliminated && !t.completed && t.side === st.initiative && t.hexes.includes(hexId));
      if (myTF) UI.selectedTfId = myTF.id;
    }
    renderAll();
  }

  // =====================================================================
  // LEFT SIDEBAR / DRAWER: TASK FORCE CARDS & LEADER SKILLS (v3.0)
  // =====================================================================
  function renderTaskForceList(st) {
    const box = $("tfDisplayList");
    box.innerHTML = "";

    const controlledSide = st.mode === "hotseat" ? st.initiative : st.playerSide;
    const otherSide = controlledSide === "red" ? "kmt" : "red";

    const buildSection = (side, title) => {
      const hdr = document.createElement("div");
      hdr.className = "side-section-lbl";
      const sSet = ENG.getScoutSet(side);
      const sRem = ENG.getScoutPoolRemaining(side);
      const sCap = ENG.getScoutCap(side);
      const sList = [...sSet];
      hdr.innerHTML = `<span>${title}</span><span style="font-size:11px;color:#ffe08a;">🔭 偵察兵 預備${sRem}/${sCap}${
        sList.length > 0 ? ` (@${sList.join(",")})` : ""
      }</span>`;
      box.appendChild(hdr);

      const hqL = st.hqLeaders[side] || [];
      if (hqL.length > 0 || (side === st.playerSide && st.reinforcements.length > 0) || (st.scenarioNum === 9 && side === "red" && !st.stats.burnedBaggage)) {
        const hqCard = document.createElement("div");
        hqCard.className = "tf-card";
        hqCard.style.padding = "7px 9px";
        let html = `<div style="font-size:11.5px;font-weight:700;margin-bottom:5px;color:#5a4630;">總部督戰將領 ＆ 劇本增援：</div><div style="display:flex;flex-wrap:wrap;gap:6px;">`;
        for (const ln of hqL) {
          const uses = st.leaderUses[ln] || 0;
          const ld = LEADERS[ln];
          const canClick = side === controlledSide && st.initiative === side && uses > 0;
          html += `<button class="skill-btn" data-hq-skill="${ln}" ${canClick ? "" : "disabled"} title="${ld ? ld.desc : ""}">★ ${ln}：${
            ld ? ld.skillName : ""
          } (${uses})</button>`;
        }
        if (side === st.playerSide) {
          st.reinforcements.forEach((rf, idx) => {
            const canDep = st.initiative === side;
            html += `<button class="skill-btn" data-deploy-idx="${idx}" ${canDep ? "" : "disabled"}>＋調用：${rf.name} (-${rf.vpCost || 0}分)</button>`;
          });
        }
        if (st.scenarioNum === 9 && side === "red" && !st.stats.burnedBaggage) {
          html += `<button class="skill-btn" id="btnBurnBaggage09" ${st.initiative === "red" ? "" : "disabled"}>🔥 火燒輜重輕裝 (-2分)</button>`;
        }
        html += `</div>`;
        hqCard.innerHTML = html;
        box.appendChild(hqCard);
      }

      const list = st.tfs.filter((t) => t.side === side);
      for (const tf of list) {
        const card = document.createElement("div");
        card.className = `tf-card stick-${tf.stick} ${UI.selectedTfId === tf.id ? "selected" : ""}`;
        card.setAttribute("data-tf-card", tf.id);
        const sticks = ENG.getStickCount(tf);
        const isCylOnMap = ENG.isStation(tf);
        const isCylParked = !tf.offmap && !tf.eliminated && !tf.completed && !isCylOnMap;
        const locTxt = tf.eliminated
          ? "✖ 已潰散"
          : tf.completed
          ? "★ 已完成突圍"
          : tf.offmap
          ? "場外待命"
          : isCylOnMap
          ? `收束點圓柱 @ ${tf.hexes[0]}`
          : sticks === 1
          ? `木條 1/15 根 @ ${tf.hexes[0]}`
          : `木條 ${sticks}/15 根 (${tf.hexes[0]}↔${tf.hexes[tf.hexes.length - 1]})`;

        const portraitHtml =
          !tf.unidentified && tf.leaders.length > 0
            ? `<img src="assets/portraits/${encodeURIComponent(tf.leaders[0])}.webp" alt="${tf.leaders[0]}" />`
            : `<span class="unid-q">?</span>`;

        let cubesHtml = "";
        if (tf.unidentified) {
          cubesHtml = `<span style="font-size:11.5px;color:#6e5d49;font-weight:700;">迷霧未辨識（交戰/受創時揭曉）</span>`;
        } else if (!tf.eliminated && !tf.completed) {
          const echelonCnt = Math.ceil(tf.cubes / 3);
          cubesHtml += renderGroupedCubesHtml(tf.stick, tf.cubes);
          cubesHtml += `<span style="font-size:11px;font-weight:800;margin-left:3px;color:#3d2f20;">${tf.cubes}塊(${formatTroops(tf)}・${echelonCnt}梯隊)</span>`;
        }

        const cylClass = isCylParked ? `cylinder-socket parked cyl-${tf.stick}` : "cylinder-socket";
        const cylHtml = isCylParked ? `<div>圓柱<br/>在座</div>` : isCylOnMap ? `<div>圓柱<br/>在圖</div>` : `<div>—</div>`;

        let tagsHtml = "";
        if (ENG.isRiverSpanning(tf)) tagsHtml += `<span class="mini-tag tag-intel">無橋跨河擲一骰</span>`;
        if (tf.hasBaggage) tagsHtml += `<span class="mini-tag tag-baggage">大搬家(2移動力)</span>`;
        if (tf.hasDecoy) tagsHtml += `<span class="mini-tag tag-decoy">假主力空城計</span>`;
        if (tf.evasive > 0) tagsHtml += `<span class="mini-tag tag-evasive">迴避機動</span>`;
        if (tf.contactHex) tagsHtml += `<span class="mini-tag tag-contact">接觸@${tf.contactHex}</span>`;
        if (tf.intelHexes.length > 0) tagsHtml += `<span class="mini-tag tag-intel">情報×${tf.intelHexes.length}</span>`;

        if (!tf.unidentified && !tf.eliminated && !tf.completed && side === controlledSide) {
          for (const ln of tf.leaders) {
            const ld = LEADERS[ln];
            const u = st.leaderUses[ln] || 0;
            if (ld && u > 0) {
              tagsHtml += `<button class="skill-btn" data-tf-skill="${ln}" data-tf-id="${tf.id}" ${
                st.initiative === side ? "" : "disabled"
              } title="${ld.desc}">★ ${ln}：${ld.skillName}(${u})</button>`;
            }
          }
        }

        card.innerHTML = `
          <div class="tf-card-hdr">
            <span>［木條 ${getTfStickNumber(tf)}］${getTfShortZh(tf)}｜${tf.name}</span>
            <span>${locTxt}</span>
          </div>
          <div class="tf-card-body">
            <div class="tf-portrait-box">${portraitHtml}</div>
            <div class="tf-info-col">
              <div class="tf-meta-row">
                <span>${tf.unidentified ? "未辨識指揮官" : tf.leaders.join("、") || "地方指揮官"}</span>
                ${!tf.eliminated && !tf.completed && !tf.offmap ? `<span class="mp-badge">移動力 ${ENG.getTimeLapseMP(tf)} 點</span>` : ""}
              </div>
              <div class="cubes-row">${cubesHtml}</div>
            </div>
            <div class="${cylClass}" title="收束點圓柱座">${cylHtml}</div>
          </div>
          ${tagsHtml ? `<div class="tf-tags-row">${tagsHtml}</div>` : ""}
        `;

        card.addEventListener("click", (e) => {
          if (e.target.tagName === "BUTTON") return;
          if (st.activeTimeLapse || st.marchDraft) return;
          UI.selectedTfId = tf.id;
          if (tf.hexes.length > 0) {
            UI.selectedHexId = tf.hexes[tf.hexes.length - 1];
            focusHex(UI.selectedHexId);
          }
          if (isMobileViewport() && side === controlledSide) {
            setMobileDrawer("map");
          }
          renderAll();
        });
        box.appendChild(card);
      }
    };

    buildSection(controlledSide, controlledSide === "red" ? "★ 我方操控：紅軍縱隊（點選卡片聚焦）" : "★ 我方操控：國方追剿軍（點選卡片聚焦）");
    buildSection(otherSide, otherSide === "red" ? "敵方：紅軍縱隊" : "敵方：國軍追剿縱隊");

    box.querySelectorAll("[data-hq-skill]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        triggerSkillUI(btn.getAttribute("data-hq-skill"));
      };
    });
    box.querySelectorAll("[data-tf-skill]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        UI.selectedTfId = btn.getAttribute("data-tf-id");
        triggerSkillUI(btn.getAttribute("data-tf-skill"));
      };
    });
    box.querySelectorAll("[data-deploy-idx]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        ENG.actionDeployReinforcement(Number(btn.getAttribute("data-deploy-idx")));
        if (isMobileViewport()) setMobileDrawer("map");
      };
    });
    const burnBtn = $("btnBurnBaggage09");
    if (burnBtn) burnBtn.onclick = () => ENG.actionBurnBaggageSc09();
  }

  function triggerSkillUI(leaderName) {
    if (leaderName === "毛澤東") {
      openModal(
        `
        <div class="modal-hdr">
          <h2>★ 毛澤東【四渡奇謀】（預擲兩骰 調整航跡總數）</h2>
          <button class="btn-outline" id="mClose">取消</button>
        </div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:10px;">
          <p>請選擇本次特技用於拉長迷霧閃避追兵，或壓縮航跡主動伏擊敵軍：</p>
          <button class="btn-brass" id="maoPlus" style="padding:12px;font-size:15px;">▲ 增加航跡總數 (+擲兩骰)：隱蔽行蹤、閃避敵軍搜索與空襲</button>
          <button class="btn-crimson" id="maoMinus" style="padding:12px;font-size:15px;">▼ 減少航跡總數 (-擲兩骰)：精準合圍、提升搜索或圍殲命中率</button>
        </div>
      `,
        "user"
      );
      $("mClose").onclick = closeModal;
      $("maoPlus").onclick = () => {
        closeModal();
        if (isMobileViewport()) setMobileDrawer("map");
        ENG.activateLeaderSkill("毛澤東", { sign: "plus" });
      };
      $("maoMinus").onclick = () => {
        closeModal();
        if (isMobileViewport()) setMobileDrawer("map");
        ENG.activateLeaderSkill("毛澤東", { sign: "minus" });
      };
      return;
    }
    const res = ENG.activateLeaderSkill(leaderName);
    if (!res.ok && res.msg) {
      if (isMobileViewport()) setMobileDrawer("map");
      showBanner(res.msg, true);
    } else if (isMobileViewport()) {
      setMobileDrawer("map");
    }
  }

  // =====================================================================
  // BOTTOM ACTION DOCK (FREE TRAJECTORY / INTERACTIVE TIME LAPSE / 9 ACTIONS)
  // =====================================================================
  function renderActionDock(st) {
    const dock = $("actionDock");
    dock.innerHTML = "";
    dock.classList.remove("dock-wrap-mode");

    if (st.ended) {
      dock.classList.add("dock-wrap-mode");
      dock.innerHTML = `
        <span style="color:#ffd884;font-weight:800;font-size:13.5px;">🏁 ${st.endReason}</span>
        <button class="btn-brass" id="btnShowEndDebrief">查閱《戰後簡報表》</button>
        ${ENG.isAutoMode() ? `<button class="btn-crimson" id="btnReplayAutoSc">↺ 重新推演本局</button>` : ""}
        <button class="btn-outline" id="btnPickAnotherSc">換劇本</button>
      `;
      $("btnShowEndDebrief").onclick = () => openDebriefModal();
      if ($("btnReplayAutoSc")) {
        $("btnReplayAutoSc").onclick = () => loadScenarioUI(st.scenarioNum, st.mode, st.playerSide);
      }
      $("btnPickAnotherSc").onclick = () => openScenarioModal();
      return;
    }

    // 0. SPECTATOR MODE (觀戰解說) & FAST MODE (快速推演) — COMPUTER VS COMPUTER DOCK!
    if (st.mode === "spectator" || st.mode === "fast") {
      stopAiAuto();
      dock.classList.add("dock-wrap-mode");
      const isSpec = st.mode === "spectator";
      if (isSpec) {
        dock.innerHTML = `
          <span style="color:#ffd884;font-weight:800;font-size:12.5px;">👁 觀戰解說（電腦對電腦）</span>
          <button class="${UI.specPlaying ? "btn-outline" : "btn-crimson"}" id="btnSpecToggle">${UI.specPlaying ? "⏸ 暫停觀戰" : "▶ 自動觀戰"}</button>
          <button class="btn-brass" id="btnSpecStep">⏭ 單步解說</button>
          <div class="spec-speed-group" title="調整觀戰播放節奏">
            <button class="spec-speed-btn ${UI.specSpeedMs === 2400 ? "active" : ""}" data-spec-spd="2400">慢速</button>
            <button class="spec-speed-btn ${UI.specSpeedMs === 1400 ? "active" : ""}" data-spec-spd="1400">標準</button>
            <button class="spec-speed-btn ${UI.specSpeedMs === 550 ? "active" : ""}" data-spec-spd="550">加速</button>
          </div>
          <button class="btn-ai-core" id="btnDockAiCore">🧠 智慧核心</button>
          <button class="btn-outline" id="btnSwitchFast">⚡ 切快速推演</button>
          <button class="btn-outline" id="btnSpecInstantEnd">⏩ 直達終局</button>
        `;
        $("btnSpecToggle").onclick = () => toggleSpectatorPlay();
        $("btnSpecStep").onclick = () => {
          stopSpectatorPlay();
          stepSpectatorOrFastOnce();
        };
        if ($("btnDockAiCore")) $("btnDockAiCore").onclick = () => openAiConfigModal();
        dock.querySelectorAll("[data-spec-spd]").forEach((btn) => {
          btn.onclick = () => {
            UI.specSpeedMs = Number(btn.getAttribute("data-spec-spd"));
            if (UI.specPlaying) {
              stopSpectatorPlay();
              startSpectatorPlay();
            } else {
              renderActionDock(ENG.state);
            }
          };
        });
        $("btnSwitchFast").onclick = () => {
          stopSpectatorPlay();
          ENG.setPlayMode("fast", "red");
        };
        $("btnSpecInstantEnd").onclick = () => runInstantFastMatch();
      } else {
        dock.innerHTML = `
          <span style="color:#ffd884;font-weight:800;font-size:12.5px;">⚡ 快速推演（電腦對電腦）</span>
          <button class="${UI.specPlaying ? "btn-outline" : "btn-crimson"}" id="btnFastToggle">${UI.specPlaying ? "⏸ 暫停推演" : "⚡ 開始極速推演"}</button>
          <button class="btn-brass" id="btnFastInstant">⏩ 一鍵推演至終局</button>
          <button class="btn-outline" id="btnFastStep">⏭ 單步</button>
          <button class="btn-ai-core" id="btnDockFastBalance">📊 百局平衡</button>
          <button class="btn-outline" id="btnSwitchSpec">👁 切觀戰解說</button>
        `;
        $("btnFastToggle").onclick = () => toggleSpectatorPlay();
        $("btnFastInstant").onclick = () => runInstantFastMatch();
        $("btnFastStep").onclick = () => {
          stopSpectatorPlay();
          stepSpectatorOrFastOnce();
        };
        if ($("btnDockFastBalance")) $("btnDockFastBalance").onclick = () => openBalanceLabModal();
        $("btnSwitchSpec").onclick = () => {
          stopSpectatorPlay();
          ENG.setPlayMode("spectator", "red");
        };
      }
      return;
    }

    // 1. INTERACTIVE TIME LAPSE (時間推移 ＝ 花費 MP 從任意一端拔除木條！)
    if (st.activeTimeLapse) {
      dock.classList.add("dock-wrap-mode");
      const tl = st.activeTimeLapse;
      const tf = ENG.getTF(tl.tfId);

      if (tl.awaitingStationPick) {
        dock.innerHTML = `
          <span style="color:#6df08c;font-size:13px;font-weight:800;">
            📍 【${tf.name}】木條已全數拔除！請點選剛拔除木條的任意一格放上【收束點圓柱】：
          </span>
          ${tl.removedHexes
            .map(
              (hid) =>
                `<button class="btn-brass" data-pick-st="${hid}">📍 放於 ${hid} ${HEXES[hid].name || ""}</button>`
            )
            .join("")}
        `;
        dock.querySelectorAll("[data-pick-st]").forEach((b) => {
          b.onclick = () => {
            ENG.pickTimeLapseStationHex(b.getAttribute("data-pick-st"));
            hideBanner();
          };
        });
        return;
      }

      const ends = ENG.getRemovableEnds(tl);
      const canStop = ENG.canStopTimeLapseVoluntarily(tl);
      const canLinBoost = tl.spanning && tl.removedHexes.length === 0 && tl.mpLeft < 6 && tf.leaders.includes("林彪") && st.leaderUses["林彪"] > 0;
      const canZhuBoost = tl.spanning && tl.removedHexes.length === 0 && tl.mpLeft < 6 && ENG.canUseSkill(tf.side, "朱德");

      dock.innerHTML = `
        <span style="color:#fff5dc;font-size:13px;font-weight:700;">
          ✂ 【${tl.reasonLabel}】${tf.name}（剩 ${tf.hexes.length} 根木條）｜${
        tl.spanning ? `無橋跨河擲骰 ` : "固定公式 "
      }可用 <b style="color:#ffcf5c;font-size:15px;">${ENG.fmtMP(tl.mpLeft)} 點移動力</b>：
        </span>
        ${ends
          .map(
            (e) =>
              `<button class="btn-crimson" data-tl-rem="${e.hexId}">✂ 拔 ${e.hexId} ${HEXES[e.hexId].name || ""} (-${ENG.fmtMP(
                e.cost
              )}點${e.reason ? `·${e.reason}` : ""}${e.hasIntel ? "・情報限制" : ""})</button>`
          )
          .join("")}
        ${canLinBoost ? `<button class="btn-brass" id="btnLinTL">★ 林彪直取 6移動力</button>` : ""}
        ${canZhuBoost ? `<button class="btn-brass" id="btnZhuTL">★ 朱德改骰 6移動力</button>` : ""}
        <button class="btn-brass" id="btnAutoTimeLapse">⚡ 自動拔除</button>
        ${canStop ? `<button class="btn-outline" id="btnStopTimeLapse">✓ 保留情報段結束</button>` : ""}
      `;
      dock.querySelectorAll("[data-tl-rem]").forEach((b) => {
        b.onclick = () => {
          const r = ENG.removeTimeLapseStick(b.getAttribute("data-tl-rem"));
          if (!r.ok && r.msg) showBanner(r.msg, true);
          else hideBanner();
        };
      });
      if ($("btnLinTL")) $("btnLinTL").onclick = () => ENG.boostRiverTimeLapseTo6("林彪");
      if ($("btnZhuTL")) $("btnZhuTL").onclick = () => ENG.boostRiverTimeLapseTo6("朱德");
      $("btnAutoTimeLapse").onclick = () => {
        ENG.autoFinishTimeLapse();
        hideBanner();
      };
      if ($("btnStopTimeLapse")) {
        $("btnStopTimeLapse").onclick = () => {
          ENG.stopTimeLapseVoluntarily();
          hideBanner();
        };
      }
      return;
    }

    // 2. SOLITAIRE AI TURN (Continuous actions while Smart Tactical AI retains Initiative!)
    if (st.mode === "solitaire" && st.initiative === st.enemySide && !st.pendingInitiative && !st.battle) {
      dock.classList.add("dock-wrap-mode");
      const oppLbl = st.enemySide === "red" ? "紅方智慧電腦對手" : "國方智慧電腦對手";
      const coreLbl = window.ChishuiCommander ? window.ChishuiCommander.getTierLabel(true) : "⚡ 規則戰術";
      const keepCnt = st.aiConsecutiveKeeps || 0;
      const isTut = st.scenarioNum === 0;
      const keepNote = isTut
        ? keepCnt > 0
          ? `已連執行 ${keepCnt} 動保權行動，仍持有主動權並繼續行動`
          : `持有主動權（非輪流制：保權行動後將連續執行直至易手）`
        : keepCnt > 0
          ? `已連執行 ${keepCnt} 動戰術保權，仍持有主動權並將繼續評估局勢`
          : `持有主動權（核心：${coreLbl}）`;
      dock.innerHTML = `
        <span style="color:#ebd096;font-weight:700;font-size:13px;">⚙ 【${oppLbl}】${UI.commanderThinking ? "🧠 正在推演最佳方案…" : keepNote}：</span>
        <button class="btn-brass" id="btnAiStep" ${UI.commanderThinking ? "disabled" : ""}>▶ 電腦下一步</button>
        <button class="btn-crimson" id="btnAiAuto">${UI.aiTimer ? "⏸ 暫停" : "⏩ 自動執行"}</button>
        <button class="btn-outline" id="btnAiCorePick">${coreLbl} ▾</button>
      `;
      $("btnAiStep").onclick = () => runSolitaireAIStepAsync();
      $("btnAiAuto").onclick = () => toggleAiAuto();
      $("btnAiCorePick").onclick = () => openAiConfigModal();
      return;
    }

    stopAiAuto();

    // 3. INTERACTIVE RUBBER-BAND TRAJECTORY PLANNER (選起終點畫預覽虛線 ➔ 按住拖動改彎 ≤15格 ➔ 確認才鋪木條！)
    if (st.marchDraft) {
      dock.classList.add("dock-wrap-mode");
      const draft = st.marchDraft;
      const tf = ENG.getTF(draft.tfId);
      const plannedHexes = ENG.getMarchDraftPlannedHexes(draft);
      const plannedCount = plannedHexes.length;
      const extCount = draft.startExt.length + draft.endExt.length;
      const origA = draft.origHexes[0];
      const origB = draft.origHexes[draft.origHexes.length - 1];
      const activeOrig = draft.activeEnd === "start" ? origA : origB;

      const statusHtml =
        extCount === 0
          ? `【1. 行軍佈勢（免花移動力）】起點 <b style="color:#ffd24c;">${activeOrig}</b>：請點選地圖【終點格】（或從起點按住拖曳）先畫預覽虛線（上限 15 格）`
          : `【預覽虛線：<b style="color:#6df08c;font-size:15px;">${plannedCount} / 15</b> 格】按住虛線任一格可拖動改彎，調整完畢再鋪木條：`;

      let endSwitchHtml = "";
      if (draft.origHexes.length >= 2) {
        endSwitchHtml = `
          <button class="${draft.activeEnd === "start" ? "btn-brass" : "btn-outline"}" id="btnMarchEndStart">🚩 從 ${origA} 端延伸</button>
          <button class="${draft.activeEnd === "end" ? "btn-brass" : "btn-outline"}" id="btnMarchEndEnd">🚩 從 ${origB} 端延伸</button>
        `;
      } else if (extCount > 0 && plannedCount < 15) {
        const oppActive = draft.activeEnd === "start";
        endSwitchHtml = `
          <button class="${oppActive ? "btn-brass" : "btn-outline"}" id="btnMarchToggleOpposite">${
          oppActive ? `🚩 正在從 ${origA} 向另一端延伸` : `⇄ 從起點 ${origA} 向另一端延伸`
        }</button>
        `;
      }

      dock.innerHTML = `
        <span style="color:#fff5dc;font-size:13px;font-weight:700;">${statusHtml}</span>
        ${endSwitchHtml}
        <button class="btn-brass" id="btnCommitMarch" ${extCount === 0 ? "disabled" : ""}>✓ 確認鋪設木條（${
        extCount > 0 ? `${plannedCount}根・` : ""
      }保權）</button>
        ${
          draft.origIsStation && extCount === 0
            ? `<button class="btn-outline" id="btnMarchInPlace" title="不延伸至鄰格，直接把原格圓柱轉為 1 根木條">原地轉1根木條</button>`
            : ""
        }
        ${extCount > 0 ? `<button class="btn-outline" id="btnResetMarch">↺ 重畫虛線</button>` : ""}
        <button class="btn-outline" id="btnCancelMarch">✕ 取消</button>
      `;

      if ($("btnMarchEndStart")) {
        $("btnMarchEndStart").onclick = () => {
          ENG.setMarchActiveEnd("start");
          focusHex(draft.startExt[draft.startExt.length - 1] || origA, UI.cam.scale);
          hideBanner();
        };
      }
      if ($("btnMarchEndEnd")) {
        $("btnMarchEndEnd").onclick = () => {
          ENG.setMarchActiveEnd("end");
          focusHex(draft.endExt[draft.endExt.length - 1] || origB, UI.cam.scale);
          hideBanner();
        };
      }
      if ($("btnMarchToggleOpposite")) {
        $("btnMarchToggleOpposite").onclick = () => {
          const nextEnd = draft.activeEnd === "start" ? "end" : "start";
          ENG.setMarchActiveEnd(nextEnd);
          focusHex(origA, UI.cam.scale);
          hideBanner();
        };
      }
      if ($("btnMarchInPlace")) {
        $("btnMarchInPlace").onclick = () => {
          UI.actionMode = null;
          const r = ENG.setMarchStationInPlace();
          if (!r.ok && r.msg) showBanner(r.msg, true);
          else hideBanner();
        };
      }
      if ($("btnResetMarch")) {
        $("btnResetMarch").onclick = () => {
          ENG.resetMarchPreview();
          hideBanner();
        };
      }
      $("btnCommitMarch").onclick = () => {
        UI.actionMode = null;
        const r = ENG.commitMarch();
        if (!r.ok && r.msg) showBanner(r.msg, true);
        else hideBanner();
      };
      $("btnCancelMarch").onclick = () => {
        UI.actionMode = null;
        ENG.cancelMarch();
        hideBanner();
      };
      return;
    }

    // 4. STANDARD 9-ACTION COMMAND DOCK
    const side = st.initiative;
    const opp = side === "red" ? "kmt" : "red";
    let selTF = ENG.getTF(UI.selectedTfId);
    if (!selTF || selTF.side !== side || selTF.offmap || selTF.eliminated || selTF.completed) {
      selTF = st.tfs.find((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side) || null;
      if (selTF) UI.selectedTfId = selTF.id;
    }

    const canMarch = Boolean(selTF && (ENG.isStation(selTF) || selTF.hexes.length < 15));
    const canPass = Boolean(selTF && !ENG.isStation(selTF));
    const anyTrajToPass = st.tfs.some((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side && !ENG.isStation(t));
    const canReorg = Boolean(selTF && ENG.isStation(selTF));
    const hasSignals = st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === opp && !ENG.isStation(e) && e.intelHexes.length > 0);
    const hasSweep = Boolean(
      selTF && selTF.hexes.some((h) => st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === opp && !ENG.isStation(e) && e.hexes.includes(h)))
    );
    const hasEngage = Boolean(
      selTF && selTF.hexes.some((h) => st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === opp && ENG.isStation(e) && e.hexes[0] === h))
    );
    const hasAir =
      side === "kmt" &&
      st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === "red" && e.hexes.some((h) => !HEXES[h].fog && ENG.getAirSupportMod("kmt", h) > 0));
    const scoutRem = ENG.getScoutPoolRemaining(side);
    const scoutCap = ENG.getScoutCap(side);
    const canDeployScout = ENG.getLegalScoutDeployHexes(side).length > 0;
    const hasGuerrilla = Boolean(
      selTF && selTF.stick === "black" && selTF.hexes.some((h) => st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === opp && e.hexes.includes(h)))
    );
    const brkHexes = st.scenario.structured.breakoutHexes || [];
    const minRvOk = !st.scenario.structured.minRvForBreakout || st.markers.rvRemovedCount >= st.scenario.structured.minRvForBreakout;
    const canBreakout = Boolean(
      selTF &&
        side === "red" &&
        minRvOk &&
        ENG.getStickCount(selTF) <= 6 &&
        selTF.intelHexes.length === 0 &&
        selTF.hexes.some((h) => brkHexes.includes(h))
    );

    const actions = [
      {
        id: "march",
        name: "1. 行軍佈勢",
        sub: selTF ? `免移動力鋪軌(${ENG.getStickCount(selTF)}/15)` : "選中縱隊",
        enabled: canMarch,
        tip: "鋪設無方向情報木條（上限 15 根）：完全不花移動力、大江須經橋／渡口，赤水河可無橋涉水，保留主動權！",
        fn: () => {
          UI.actionMode = null;
          setMobileDrawer("map");
          const prefEnd =
            selTF && !ENG.isStation(selTF) && selTF.hexes.length >= 2 && UI.selectedHexId === selTF.hexes[0] ? "start" : "end";
          const focusTarget =
            selTF && selTF.hexes.length > 0 ? (prefEnd === "start" ? selTF.hexes[0] : selTF.hexes[selTF.hexes.length - 1]) : null;
          if (focusTarget) focusHex(focusTarget, UI.cam.scale);
          const r = ENG.beginMarch(selTF.id, prefEnd);
          if (!r.ok) showBanner(r.msg, true);
        },
      },
      {
        id: "pass",
        name: "2. 休整收攏",
        sub: canPass
          ? ENG.isRiverSpanning(selTF)
            ? "無橋跨河擲一骰拔木條"
            : `花${ENG.getTimeLapseMP(selTF)}移動力拔木條`
          : anyTrajToPass
          ? "請選木條隊"
          : "移交主動權",
        enabled: true,
        tip: "執行時間推移：花費移動力 點移動力（僅無橋涉水赤水河改擲一骰；過橋／渡口 1 點、高度變化或山峰 2 點、沿公路減半 0.5/1 點）拔除木條並移交主動權。",
        fn: () => {
          UI.actionMode = null;
          setMobileDrawer("map");
          if (canPass) ENG.actionPass(selTF.id);
          else if (!anyTrajToPass) ENG.actionDirectHandover();
          else showBanner("請先點選一支場上有木條的己方軌跡執行休整收攏！", true);
        },
      },
      {
        id: "reorg",
        name: "3. 整編／會合",
        sub: "奪船/扎西/會合",
        enabled: canReorg,
        tip: "收束點（圓柱）專用：奪船、扎西整編、啟動會合點或同格圓柱調撥 10 公釐 木塊。",
        fn: () => openReorgModal(selTF),
      },
      {
        id: "signals",
        name: "4. 情報鎖定",
        sub: "強轉敵圓柱",
        enabled: hasSignals,
        tip: "將附有情報標記之敵軌跡強制收束為收束點（圓柱），結尾對手擲奪取主動權（奪權）。",
        fn: () => {
          setMobileDrawer("map");
          toggleTargetMode("signals", "請點選紅框敵方「情報」軌跡格！");
        },
      },
      {
        id: "sweep",
        name: "5. 搜索包抄",
        sub: "打同格敵木條",
        enabled: hasSweep,
        tip: "攻擊同格敵方木條軌跡（完成後參戰軌跡執行時間推移）。",
        fn: () => {
          setMobileDrawer("map");
          toggleTargetMode("sweep", "請點選紅框格對敵木條發動【搜索包抄】！");
        },
      },
      {
        id: "engage",
        name: "6. 圍殲交戰",
        sub: "打同格敵圓柱",
        enabled: hasEngage,
        tip: "攻擊同格敵方收束點（圓柱），進入【梯隊分堆制】三區山地野戰板！",
        fn: () => {
          setMobileDrawer("map");
          toggleTargetMode("engage", "請點選紅框格對敵圓柱發動【圍殲交戰】！");
        },
      },
      {
        id: "air",
        name: "7. 空偵／空襲",
        sub: "5機場≤3格",
        enabled: hasAir,
        tip: "國軍 5 座史實機場（重慶／貴陽／昆明／瀘州／宜賓）對 ≤ 3 格非山霧紅軍發動【空軍偵察（≥7掛情報）】或【空襲轟炸】！",
        fn: () => {
          setMobileDrawer("map");
          toggleTargetMode("air", "請點選紅框紅軍格（5 機場 ≤ 3 格內）選擇【空軍偵察】或【空襲轟炸】！");
        },
      },
      {
        id: "scout",
        name: hasGuerrilla ? "8. 偵察兵／游擊" : "8. 派出偵察兵",
        sub: hasGuerrilla ? `斥候${scoutRem}/${scoutCap}・伏擊` : scoutRem > 0 ? `預備${scoutRem}/${scoutCap}枚(≤2格)` : `移防場上${scoutCap}枚`,
        enabled: canDeployScout || hasGuerrilla,
        tip: "於距己方縱隊 ≤ 2 格處放置或移防【偵察兵】算子：放入敵木條格或敵鋪軌經過立即掛上「情報」標記，同格搜索／圍殲 +1！（空地首派保留主動權；黑木條同格亦可發動游擊伏擊）",
        fn: () => {
          setMobileDrawer("map");
          UI.relocateScoutFromHex = null;
          if (hasGuerrilla && canDeployScout) {
            openModal(
              `
              <div class="modal-hdr">
                <h2>🔭 偵察兵部署 ＆ 黑木條游擊戰術</h2>
                <button class="btn-outline" id="mClose">取消</button>
              </div>
              <div class="modal-body" style="display:flex;flex-direction:column;gap:10px;">
                <button class="btn-brass" id="scBtnDeploy" style="padding:12px;font-size:14.5px;">🔭 放置／移防【圖板偵察兵】（預備 ${scoutRem}/${scoutCap} 枚，距己隊 ≤ 2 格佈哨掛情報）</button>
                <button class="btn-crimson" id="scBtnGuerrilla" style="padding:12px;font-size:14.5px;">🌲 發動黑木條【游擊伏擊／偵察】（攻擊或偵察同格敵軍）</button>
              </div>
            `,
              "user"
            );
            $("mClose").onclick = closeModal;
            $("scBtnDeploy").onclick = () => {
              closeModal();
              toggleTargetMode(
                "scout",
                scoutRem > 0
                  ? "請點選綠／橘框格（距己方縱隊 ≤ 2 格）放置【偵察兵】（橘框可當場偵破敵軌掛情報）！"
                  : "場上偵察兵已滿，請先點選藍框舊偵察兵將其拔起移防！"
              );
            };
            $("scBtnGuerrilla").onclick = () => {
              closeModal();
              toggleTargetMode("guerrilla", "請點選紅框同格敵軍執行【游擊偵察／伏擊】！");
            };
            return;
          }
          if (canDeployScout) {
            toggleTargetMode(
              "scout",
              scoutRem > 0
                ? "請點選綠／橘框格（距己方縱隊 ≤ 2 格）放置【偵察兵】（橘框可當場偵破敵軌掛情報）！"
                : "場上偵察兵已滿，請先點選藍框舊偵察兵將其拔起移防！"
            );
          } else {
            toggleTargetMode("guerrilla", "請點選紅框同格敵軍執行【游擊偵察／伏擊】！");
          }
        },
      },
      {
        id: "breakout",
        name: "9. 戰略突圍",
        sub: "≤6木條對手先奪權",
        enabled: canBreakout,
        tip: "於突圍／會師目標格宣告突圍：對手先擲奪取主動權（奪權），對手失敗則突圍成功並保權！",
        fn: () => {
          const r = ENG.actionBreakout(selTF.id);
          if (!r.ok) showBanner(r.msg, true);
        },
      },
    ];

    for (const a of actions) {
      const b = document.createElement("button");
      b.className = `act-btn ${UI.actionMode === a.id ? "active-mode" : ""}`;
      b.setAttribute("data-act-id", a.id);
      b.disabled = !a.enabled;
      b.title = a.tip;
      b.innerHTML = `<span class="act-name">${a.name}</span><span class="act-sub">${a.sub}</span>`;
      b.onclick = a.fn;
      dock.appendChild(b);
    }
  }

  function toggleTargetMode(mode, msg) {
    if (UI.actionMode === mode) {
      UI.actionMode = null;
      UI.relocateScoutFromHex = null;
      hideBanner();
    } else {
      UI.actionMode = mode;
      const cands = getActionCandidates(ENG.state);
      if (cands.length === 1 && mode !== "scout") {
        executeCandidateAction(cands[0]);
        return;
      }
      showBanner(msg, false);
    }
    renderAll();
  }

  async function runSolitaireAIStepAsync() {
    const st = ENG.state;
    if (!st || st.ended || st.battle || st.pendingInitiative || st.activeTimeLapse || st.initiative !== st.enemySide) return;
    const CMD = window.ChishuiCommander;
    if (CMD && st.scenarioNum !== 0 && CMD.getConfig().tier !== "heuristic") {
      if (UI.commanderThinking) return;
      UI.commanderThinking = true;
      renderActionDock(st);
      try {
        await CMD.executeSmartStep(ENG);
      } finally {
        UI.commanderThinking = false;
        renderAll();
      }
      return;
    }
    ENG.runAITurnStep();
  }

  function toggleAiAuto() {
    if (UI.aiTimer) {
      stopAiAuto();
      renderActionDock(ENG.state);
      return;
    }
    const scheduleNext = () => {
      UI.aiTimer = setTimeout(async () => {
        const st = ENG.state;
        if (!st || st.ended || st.battle || st.pendingInitiative || st.activeTimeLapse || st.initiative !== st.enemySide) {
          stopAiAuto();
          renderAll();
          return;
        }
        await runSolitaireAIStepAsync();
        if (UI.aiTimer && ENG.state && !ENG.state.ended && !ENG.state.battle && !ENG.state.pendingInitiative && ENG.state.initiative === ENG.state.enemySide) {
          scheduleNext();
        } else {
          stopAiAuto();
          renderAll();
        }
      }, 700);
    };
    scheduleNext();
    renderActionDock(ENG.state);
  }

  function stopAiAuto() {
    if (UI.aiTimer) {
      clearTimeout(UI.aiTimer);
      clearInterval(UI.aiTimer);
      UI.aiTimer = null;
    }
  }

  function stopSpectatorPlay() {
    UI.specPlaying = false;
    if (UI.specTimer) {
      clearTimeout(UI.specTimer);
      clearInterval(UI.specTimer);
      UI.specTimer = null;
    }
  }

  async function stepSpectatorOrFastOnce() {
    const st = ENG.state;
    if (!st || !ENG.isAutoMode()) {
      stopSpectatorPlay();
      return null;
    }
    if (st.ended) {
      stopSpectatorPlay();
      renderAll();
      return { ended: true };
    }
    if (UI.commanderThinking) return null;

    const CMD = window.ChishuiCommander;
    const useSmart = Boolean(CMD && st.mode === "spectator" && st.scenarioNum !== 0 && CMD.getConfig().tier !== "heuristic");
    let res = null;
    if (useSmart) {
      UI.commanderThinking = true;
      renderSpectatorHud(st);
      try {
        res = await CMD.executeSmartStep(ENG);
      } finally {
        UI.commanderThinking = false;
      }
    } else {
      res = ENG.runAutoTurnStep();
    }

    if (res && res.commentary && res.commentary.focusHex && UI.specAutoFollow && st.mode === "spectator") {
      UI.selectedHexId = res.commentary.focusHex;
      focusHex(res.commentary.focusHex, Math.max(0.22, Math.min(0.38, UI.cam.scale || getIdealFocusScale())));
    }
    if (ENG.state && ENG.state.ended) {
      stopSpectatorPlay();
    }
    renderAll();
    return res;
  }

  function startSpectatorPlay() {
    const st = ENG.state;
    if (!st || !ENG.isAutoMode() || st.ended) return;
    stopSpectatorPlay();
    UI.specPlaying = true;
    renderActionDock(ENG.state);

    const loopTick = async () => {
      if (!UI.specPlaying) return;
      const cur = ENG.state;
      if (!cur || !ENG.isAutoMode() || cur.ended) {
        stopSpectatorPlay();
        renderAll();
        return;
      }
      await stepSpectatorOrFastOnce();
      if (!UI.specPlaying || !ENG.state || !ENG.isAutoMode() || ENG.state.ended) {
        stopSpectatorPlay();
        renderAll();
        return;
      }
      const delay = ENG.state.mode === "fast" ? UI.specFastMs : UI.specSpeedMs;
      UI.specTimer = setTimeout(loopTick, delay);
    };
    loopTick();
  }

  function toggleSpectatorPlay() {
    if (UI.specPlaying) {
      stopSpectatorPlay();
      renderActionDock(ENG.state);
      return;
    }
    startSpectatorPlay();
  }

  function runInstantFastMatch() {
    const st = ENG.state;
    if (!st) return;
    stopSpectatorPlay();
    stopAiAuto();
    if (!ENG.isAutoMode()) {
      ENG.setPlayMode("fast", "red");
    }
    const summary = ENG.runFastSimulationToEnd(450);
    UI.lastFastSummary = summary;
    renderAll();
    openDebriefModal();
  }

  function renderSpectatorHud(st) {
    const hud = $("spectatorHud");
    if (!hud) return;
    if (!st || !ENG.isAutoMode()) {
      hud.classList.add("hidden");
      hud.innerHTML = "";
      return;
    }

    hud.classList.remove("hidden");
    const c = st.lastCommentary;
    const sideCls = c ? `spec-side-${c.side}` : `spec-side-${st.initiative}`;
    hud.className = `spectator-hud ${sideCls}`;

    const modeBadge = st.mode === "fast" ? "⚡ 快速推演" : "👁 觀戰解說";
    const activeSideLbl = c ? c.sideLabel : st.initiative === "red" ? "紅軍指揮部" : "國軍指揮部";
    const activeSideKey = c ? c.side : st.initiative;
    const stepBadge = c ? `第 ${c.seq} 步｜${c.category}` : "尚未開局推演";

    let bodyHtml = "";
    if (!UI.specCollapsed) {
      if (!c) {
        const dirBarHtml =
          st.directives && st.scenarioNum >= 1
            ? (() => {
                const ev = ENG.evaluateDirectives();
                return `<div class="spec-dir-bar">
                  <span>🎲 <b>本局額外目標：</b></span>
                  <span>🔴【${st.directives.red.title}】${st.directives.red.desc}${ev.redDone ? " <b>✓</b>" : ""}</span>
                  <span>｜</span>
                  <span>🔵【${st.directives.kmt.title}】${st.directives.kmt.desc}${ev.kmtDone ? " <b>✓</b>" : ""}</span>
                </div>`;
              })()
            : "";

        bodyHtml = `
          <div class="spec-body">
            ${dirBarHtml}
            <div class="spec-block spec-block-choice">
              <span class="spec-lbl">【觀戰準備就緒】</span>
              本局由<b>紅軍智慧指揮部</b>與<b>國軍智慧指揮部</b>自動對弈。點擊下方<b>${
                st.mode === "fast" ? "「⚡ 開始極速推演」或「⏩ 一鍵推演至終局」" : "「▶ 自動觀戰」或「⏭ 單步解說」"
              }</b>開始！
            </div>
            <div class="spec-block spec-block-purpose">
              <span class="spec-lbl">【解說說明】</span>
              每一步皆會同步揭示雙方電腦的<b>行動選擇</b>與<b>戰術目的</b>，並將所有擲骰以<b>實體紅骰＋藍骰（或單顆紅／藍骰）</b>與最終結果完整呈現。
            </div>
          </div>
        `;
      } else {
        const diceRowsHtml =
          c.diceRolls && c.diceRolls.length > 0
            ? c.diceRolls
                .map(
                  (r) => `
                <div class="spec-dice-row">
                  <div class="spec-dice-left">
                    <span class="spec-dice-title">🎲 ${r.label}</span>
                    ${r.diceHtml}
                  </div>
                  <div class="spec-dice-meta">
                    ${r.modText ? `<span>${r.modText}</span>` : ""}
                    ${r.totalText ? `<span>＝ <b>${r.totalText}</b></span>` : ""}
                    ${r.outcomeText ? `<span class="spec-dice-outcome">${r.outcomeText}</span>` : ""}
                  </div>
                </div>`
                )
                .join("")
            : `<div class="spec-no-dice">本步免擲骰（直接鋪軌佈勢／鎖定／機動推進）</div>`;

        const bs = c.battleSnapshot || (st.battle ? ENG.buildBattleSnapshot(st.battle) : null);
        const bsFlags = [];
        if (bs && bs.surprise) bsFlags.push("奇襲先攻");
        if (bs && bs.hasPillbox) bsFlags.push("🏰碉堡-1");
        if (bs && bs.hasReinforcements) bsFlags.push("★友軍馳援");
        if (bs && bs.criticalBreakPen && (bs.criticalBreakPen.red > 0 || bs.criticalBreakPen.kmt > 0)) {
          bsFlags.push(
            `💥致命脫離${bs.criticalBreakPen.red ? `紅-${bs.criticalBreakPen.red}` : ""}${
              bs.criticalBreakPen.kmt ? `國-${bs.criticalBreakPen.kmt}` : ""
            }`
          );
        }
        const battleStripHtml = bs
          ? `
            <div class="spec-battle-strip">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                <b>⚔ ${bs.hexName} 三區山地野戰（第 ${bs.round}/${bs.maxRounds} 輪・${bs.phaseZh}${
                  bsFlags.length ? "・" + bsFlags.join("・") : ""
                }）</b>
                <span>🔴 ${bs.redName} ${bs.redCubes}塊 對 🔵 ${bs.kmtName} ${bs.kmtCubes}塊</span>
              </div>
              <div class="spec-battle-zones">
                <div class="spec-bz">國遠區<b>${bs.kmtFar}塊</b></div>
                <div class="spec-bz">國近區<b>${bs.kmtNear}塊</b></div>
                <div class="spec-bz" style="border-color:#ffd25a;">🔥貼近<b>紅${bs.closeRed}/國${bs.closeKmt}</b></div>
                <div class="spec-bz">紅近區<b>${bs.redNear}塊</b></div>
                <div class="spec-bz">紅遠區<b>${bs.redFar}塊</b></div>
              </div>
            </div>`
          : "";

        const planHtml = c.strategicPlan
          ? `<div class="spec-plan-block"><span class="spec-lbl">【總參謀戰略構想】</span>${c.strategicPlan}</div>`
          : "";

        const candEvalHtml =
          c.candidateEval && c.candidateEval.length > 0
            ? `<div class="spec-cand-box">
                <div style="font-size:11px;font-weight:800;color:#ebd096;">🧠 樹搜索多步推演候選比較（${c.engineSource || "樹搜索核心"}）</div>
                ${c.candidateEval
                  .map(
                    (ev) => `
                  <div class="spec-cand-row ${ev.picked ? "picked" : ""}">
                    <span class="spec-cand-lbl" title="${ev.label}">${ev.picked ? "★ " : "・"}${ev.label}</span>
                    <span class="spec-cand-metrics">期望 ${ev.avgNetVP >= 0 ? "＋" : ""}${ev.avgNetVP}分｜勝勢 ${ev.winPct}%（${ev.visits}局）</span>
                  </div>`
                  )
                  .join("")}
              </div>`
            : "";

        const dirBarHtml =
          st.directives && st.scenarioNum >= 1
            ? (() => {
                const ev = ENG.evaluateDirectives();
                return `<div class="spec-dir-bar">
                  <span>🎲 <b>本局額外目標：</b></span>
                  <span>🔴【${st.directives.red.title}】${st.directives.red.desc}${ev.redDone ? " <b>✓</b>" : ""}</span>
                  <span>｜</span>
                  <span>🔵【${st.directives.kmt.title}】${st.directives.kmt.desc}${ev.kmtDone ? " <b>✓</b>" : ""}</span>
                </div>`;
              })()
            : "";

        bodyHtml = `
          <div class="spec-body">
            ${dirBarHtml}
            <div class="spec-block spec-block-choice">
              <span class="spec-lbl">【行動選擇】</span>${c.actionChoice}
            </div>
            <div class="spec-block spec-block-purpose">
              <span class="spec-lbl">【行動目的】</span>${c.actionPurpose}
            </div>
            ${planHtml}
            ${candEvalHtml}
            <div class="spec-dice-tray">
              <div style="font-size:11px;font-weight:800;color:#ebd096;">🎲 紅藍擲骰盤（紅骰＋藍骰 ／ 單顆紅藍骰與結果）</div>
              ${diceRowsHtml}
            </div>
            ${battleStripHtml}
          </div>
        `;
      }
    }

    const coreCompact = window.ChishuiCommander ? window.ChishuiCommander.getTierLabel(true) : "⚡ 規則戰術";
    const actingBrain =
      (c && c.engineSource) ||
      (window.ChishuiCommander ? window.ChishuiCommander.getSideBrainBadge(activeSideKey) : "");
    const weatherPills = [];
    if (st.weather && st.weather.airGrounded) weatherPills.push(`<span class="spec-weather-pill fog">🌧 濃霧停飛</span>`);
    if (st.weather && st.weather.riverFlood) weatherPills.push(`<span class="spec-weather-pill flood">🌊 山洪－1</span>`);
    hud.innerHTML = `
      <div class="spec-hdr">
        <div class="spec-hdr-left">
          <span class="spec-mode-pill">${modeBadge}</span>
          <span class="spec-side-pill ${activeSideKey}">${activeSideKey === "red" ? "🔴" : "🔵"} ${activeSideLbl}</span>
          ${actingBrain ? `<span class="spec-brain-pill">${actingBrain}</span>` : ""}
          <span class="spec-cat-pill">${stepBadge}</span>
          ${weatherPills.join("")}
          ${UI.commanderThinking ? `<span class="spec-thinking-pill">🧠 推演思考中…</span>` : ""}
        </div>
        <div class="spec-hdr-right">
          ${st.mode === "spectator" ? `<button class="spec-mini-btn active" id="btnSpecCoreCfg" title="分別設定紅軍與國軍的獨立智慧核心、兵法流派與語言模型">🧠 ${coreCompact} ⚙</button>` : ""}
          ${
            st.mode === "spectator"
              ? `<button class="spec-mini-btn ${UI.specAutoFollow ? "active" : ""}" id="btnSpecFollow" title="自動將鏡頭聚焦至本步行動格位">🎯 跟隨${
                  UI.specAutoFollow ? "開" : "關"
                }</button>`
              : ""
          }
          <button class="spec-mini-btn" id="btnSpecCollapse">${UI.specCollapsed ? "展開解說 ▾" : "收合 ▴"}</button>
        </div>
      </div>
      ${bodyHtml}
    `;

    if ($("btnSpecCoreCfg")) $("btnSpecCoreCfg").onclick = () => openAiConfigModal();
    if ($("btnSpecFollow")) {
      $("btnSpecFollow").onclick = () => {
        UI.specAutoFollow = !UI.specAutoFollow;
        renderSpectatorHud(ENG.state);
      };
    }
    if ($("btnSpecCollapse")) {
      $("btnSpecCollapse").onclick = () => {
        UI.specCollapsed = !UI.specCollapsed;
        renderSpectatorHud(ENG.state);
      };
    }
  }

  // =====================================================================
  // RIGHT SIDEBAR / DRAWERS: HEX INSPECTOR & BATTLE LOG
  // =====================================================================
  function renderHexInspector(st) {
    const box = $("hexInspector");
    const h = HEXES[UI.selectedHexId];
    if (!h) {
      box.innerHTML = `<div style="color:#776855;">點選地圖任意六角格查看高程、渡口與駐軍詳情。</div>`;
      return;
    }
    const lvSpec = DATA.meta.elevationLevels[h.lv];
    const adjFerries = Object.values(FERRIES).filter((f) => f.pair.includes(h.id));
    const tfsHere = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.hexes.includes(h.id));

    let html = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;flex-wrap:wrap;gap:4px;">
        <strong style="font-size:15px;color:#8c1d15;">${h.id} ${h.name || "山地野格"}</strong>
        <span style="background:#35291e;color:#ebd096;padding:1px 7px;border-radius:4px;font-size:11.5px;">${h.prov}省｜${lvSpec.label}（${h.elev}公尺）</span>
      </div>
      <div style="font-size:12px;color:#5a4a38;margin-bottom:6px;">
        ▪ 時間推移消耗：${
          h.peak || h.lv >= 4
            ? h.fog
              ? "<b>▲ 標示山峰（≥5級永久山霧：無路一律 2 點／沿公路 1 點；禁空襲、迴避加倍、野戰 2 輪）</b>"
              : "<b>▲ 標示山峰（4級高山：無路一律 2 點／沿公路 1 點；游擊 +2）</b>"
            : h.lv === 0
            ? "<b>0級淺綠盆地（同高 1 點／沿公路 0.5 點／高度變化 2 點；國軍空襲與搜索 +1）</b>"
            : "非山峰地形（同高無路 1 點／沿公路 0.5 點；相鄰高度變化無路 2 點／沿公路 1 點）"
        }
        ${h.hw ? "<br/>▪ <b style='color:#8a4f16;'>🛣 1935 公路經過</b>：與相鄰木條之間有公路穿過格邊（或最後 1 根轉圓柱）享沿路減半（同高 0.5 點／變高或山峰 1 點）" : ""}
        ${h.pass ? "<br/>▪ <b>雄關隘口 )(</b>：非奇襲山地野戰第 1 輪守軍各梯隊自動掩護 (-1)" : ""}
        ${
          h.air
            ? "<br/>▪ <b style='color:#1b4f9c;'>✈ 國軍常設機場</b>：紅軍木條進入本格自動掛情報；國軍對 <b>≤ 3 格</b>非山霧格可發動【7. 空偵／空襲】及空援加成（同格+3／1格+2／2-3格+1）"
            : !h.fog && ENG.getNearestActiveAirbase(h.id)
            ? `<br/>▪ <span style='color:#1e539e;'>✈ 位於 <b>${
                HEXES[ENG.getNearestActiveAirbase(h.id).airHex].name
              }機場</b> 空軍圈內（距 ${ENG.getNearestActiveAirbase(h.id).dist} 格，國軍空偵／空援 <b>+${
                ENG.getNearestActiveAirbase(h.id).mod
              }</b>）</span>`
            : ""
        }
        ${st.markers.rv.has(h.id) ? "<br/>▪ <b style='color:#286634;'>【會合點標記】</b>：收束點圓柱停駐時按「3.整編／會合」啟動！" : ""}
        ${st.markers.militia.has(h.id) ? "<br/>▪ <b style='color:#9c261c;'>【民團封鎖】</b>：紅軍木條進入掛情報，★渡口奪船 -1" : ""}
        ${
          st.markers.scoutsRed && st.markers.scoutsRed.has(h.id)
            ? "<br/>▪ <b style='color:#b02219;'>🔭【紅軍偵察兵駐哨】</b>：國軍木條進入／經過自動掛情報；紅軍同格搜索／圍殲 +1（國軍圓柱落腳即驅逐）"
            : ""
        }
        ${
          st.markers.scoutsKmt && st.markers.scoutsKmt.has(h.id)
            ? "<br/>▪ <b style='color:#1b4f9c;'>🔭【國軍偵察兵駐哨】</b>：紅軍木條進入／經過自動掛情報；國軍同格搜索／圍殲 +1（紅軍圓柱落腳即驅逐）"
            : ""
        }
        ${
          st.markers.pillboxes && st.markers.pillboxes.has(h.id)
            ? "<br/>▪ <b style='color:#183e7a;'>🏰【國軍碉堡群】</b>：於此格爆發非奇襲山地野戰時，國軍守軍額外獲 <b>碉堡掩護 －1</b>（可與關隘疊加至 －2；紅軍收束點單獨進駐即平毀）"
            : ""
        }
        ${
          (h.name || h.city)
            ? st.markers.recruitedTowns && st.markers.recruitedTowns.has(h.id)
              ? "<br/>▪ <span style='color:#776855;'>🚩 本城鎮本局已完成過擴紅籌糧／保安團整補</span>"
              : "<br/>▪ <b style='color:#2c6b36;'>🚩【可擴紅／整補城鎮】</b>：無敵軍同格時，任一方收束點可於「3.整編」徵補 <b>＋1 顆木塊</b>（每鎮每局限 1 次，觸發奪權）"
            : ""
        }
        ${
          st.directives && st.directives.red && st.directives.red.hexId === h.id
            ? `<br/>▪ <b style='color:#a6221a;'>🎲【紅方本局戰區任務目標】</b>${st.directives.red.title}：${st.directives.red.desc}（＋3 分）`
            : ""
        }
        ${
          st.directives && st.directives.kmt && st.directives.kmt.hexId === h.id
            ? `<br/>▪ <b style='color:#1a4888;'>🎲【國方本局戰區任務目標】</b>${st.directives.kmt.title}：${st.directives.kmt.desc}（－3 分）`
            : ""
        }
        ${
          st.weather && st.weather.airGrounded
            ? "<br/>▪ <b style='color:#38598b;'>🌧【當前天象：黔北濃霧停飛】</b>國軍五大機場全線暫停起降直至下次主動權易手！"
            : ""
        }
      </div>
    `;

    const adjPontoons = ENG.getAdjacentPontoons(h.id);
    if (adjPontoons.length > 0) {
      html += `<div style="margin-bottom:6px;font-size:12px;color:#9e2518;"><b>🌉 鄰接紅軍工兵臨時浮橋（往 ${adjPontoons
        .map((p) => p.toHex)
        .join("、")}）：</b>跨此河段免擲無橋單骰，固定消耗 <b>1 點移動力</b>（山洪暴漲或國軍收束點進駐可摧毀）。</div>`;
    }

    if (adjFerries.length > 0) {
      html += `<div style="margin-bottom:6px;font-size:12px;"><b>鄰接橋樑／渡口（跨橋／渡口消耗固定 1 點，免擲一骰）：</b>`;
      for (const f of adjFerries) {
        const hasBoat = st.markers.boats.has(f.key);
        const burned = st.markers.burnedFerries.has(f.key) || st.markers.kmtFortFerries.has(f.key);
        html += `<span style="display:inline-block;background:#e8dec8;padding:1px 6px;border-radius:4px;margin:2px;">${
          f.breakout ? "★" : ""
        }${f.name}(${f.river})${burned ? " [已斷絕]" : hasBoat ? " [已奪渡船]" : f.breakout ? " [封江無船]" : " [橋/渡通行 1移動力]"}</span>`;
      }
      html += `</div>`;
    }
    const adjUnbridged = h.nb.filter((nb) => UNBRIDGED_RIVERS.has(h.id < nb ? `${h.id}-${nb}` : `${nb}-${h.id}`));
    if (adjUnbridged.length > 0) {
      html += `<div style="margin-bottom:6px;font-size:12px;color:#1b4f9c;"><b>🌊 鄰接無橋赤水河段（往 ${adjUnbridged.join(
        "、"
      )}）：</b>可強行涉水鋪軌跨河，但軌跡跨過無橋河段時，時間推移改擲 <b>擲一骰 點移動力</b>！</div>`;
    }

    if (tfsHere.length > 0) {
      html += `<div style="font-size:12px;"><b>格內縱隊：</b>`;
      for (const t of tfsHere) {
        const form = ENG.isStation(t)
          ? `收束點（圓柱・0段）`
          : `無方向木條軌跡（共 ${t.hexes.length} 根${t.intelHexes.includes(h.id) ? "・附情報" : ""}）`;
        html += `<div style="padding:4px 7px;margin-top:4px;background:#efe6d2;border-radius:4px;border-left:3px solid ${
          STICK_STYLES[t.stick].fill
        };"><b>${getTfShortZh(t)} ${t.name}</b> — ${form}</div>`;
      }
      html += `</div>`;
    }
    box.innerHTML = html;
  }

  function renderBattleLog(st) {
    const box = $("battleLog");
    box.innerHTML = st.logs
      .slice(0, 60)
      .map(
        (item) => `
        <div class="log-item side-${item.side}">
          <span class="log-tag">#${item.step} ${item.tag}</span>
          <span>${item.html}</span>
        </div>`
      )
      .join("");
    updateLogUnreadBadge();
    if (window.ChishuiTutorial) window.ChishuiTutorial.sync();
  }

  // =====================================================================
  // MODALS (REORG / OPTION A MULTI-ECHELON BATTLE BOARD / INITIATIVE / RULES)
  // =====================================================================
  function openModal(html, kind = "user") {
    UI.modalKind = kind;
    $("modalCard").innerHTML = html;
    $("modalBackdrop").classList.remove("hidden");
    if (window.ChishuiTutorial) window.ChishuiTutorial.sync();
  }

  function closeModal() {
    UI.modalKind = null;
    $("modalBackdrop").classList.add("hidden");
    if (window.ChishuiTutorial) window.ChishuiTutorial.sync();
  }

  function openReorgModal(tf) {
    const st = ENG.state;
    const hid = tf.hexes[0];
    const hasRV = st.markers.rv.has(hid);
    const canZhaxi = !st.zhaxiDone && hid === "1206" && tf.side === "red" && tf.hasBaggage;
    const breakoutFerries = Object.values(FERRIES).filter(
      (f) => f.breakout && f.pair.includes(hid) && !st.markers.boats.has(f.key) && !st.markers.burnedFerries.has(f.key)
    );
    const jinshaBurnFerries =
      st.scenarioNum === 11 && tf.side === "kmt"
        ? Object.values(FERRIES).filter((f) => f.river.includes("金沙") && f.pair.includes(hid) && !st.markers.kmtFortFerries.has(f.key))
        : [];
    const coFriendly = st.tfs.filter(
      (o) => !o.offmap && !o.eliminated && !o.completed && o.side === tf.side && o.id !== tf.id && ENG.isStation(o) && o.hexes[0] === hid
    );
    const splitChk = ENG.canSplitTF(tf);
    const adjUnbridged = tf.side === "red" && st.markers.pontoonBridges.size < 2 ? ENG.getAdjacentUnbridgedEdges(hid) : [];
    const adjPontoons = ENG.getAdjacentPontoons(hid);
    const pillChk = ENG.canBuildPillbox(tf);
    const recruitChk = ENG.canRecruitAtTown(tf);
    let anyOption = false;

    let body = `<p style="margin-bottom:12px;">當前選中收束點（圓柱）：<b>${tf.name}</b>（位於 <b>${hid} ${
      HEXES[hid].name || ""
    }</b>，<b>${tf.cubes}</b> 顆木塊 ${formatTroops(tf)} → 時間推移 <b>${ENG.getTimeLapseMP(tf)} 點移動力</b>）</p><div style="display:flex;flex-direction:column;gap:10px;">`;

    if (hasRV) {
      anyOption = true;
      body += `<button class="btn-brass" id="mBtnRV" style="padding:11px;font-size:14.5px;">★ 啟動所在格【會合點】任務（宿營疑兵／籌糧／奪取糧庫）</button>`;
    }
    if (canZhaxi) {
      anyOption = true;
      body += `<button class="btn-crimson" id="mBtnZhaxi" style="padding:11px;font-size:14.5px;">★ 執行【扎西整編（1206）】（卸除大搬家輜重，軍委恢復高速移動力！）</button>`;
    }
    for (const f of breakoutFerries) {
      if (tf.side === "red") {
        anyOption = true;
        const hasChen = tf.leaders.includes("陳賡") && st.leaderUses["陳賡"] > 0;
        body += `<div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn-brass" data-seize-ek="${f.key}" style="flex:1;min-width:200px;padding:11px;font-size:14px;">🚣 於 ★${f.name} 奪取渡船檢定 (擲兩骰 ≥ 6)</button>
          ${hasChen ? `<button class="btn-crimson" data-chen-ek="${f.key}" style="flex:1;min-width:200px;padding:11px;font-size:14px;">★ 陳賡特技：自動奪船清民團！</button>` : ""}
        </div>`;
      }
    }
    for (const f of jinshaBurnFerries) {
      anyOption = true;
      body += `<button class="btn-crimson" id="mBtnKmtBurn" style="padding:11px;font-size:14px;">🔥 於 ${f.name} 執行「毀船封渡」（+1 分）</button>`;
    }

    // v5.0 Rule #3: Town Recruit / Foraging
    if (recruitChk.ok) {
      anyOption = true;
      const lbl =
        tf.side === "red"
          ? `🚩 於 ${hid} ${HEXES[hid].name || ""} 執行【打土豪籌糧擴紅】（＋1 顆木塊・觸發奪權）`
          : `🚩 於 ${hid} ${HEXES[hid].name || ""} 執行【地方保安團整補】（＋1 顆木塊・觸發奪權）`;
      body += `<button class="btn-brass" id="mBtnTownRecruit" style="padding:11px;font-size:14px;">${lbl}</button>`;
    }

    // v5.0 Rule #2: Red Engineer Pontoon Bridge & KMT Fortified Pillbox
    if (adjUnbridged.length > 0) {
      anyOption = true;
      body += `<div style="background:#f3e5cc;border:1.5px solid #c78b36;padding:10px;border-radius:8px;"><b>🌉 紅軍工兵架設臨時浮橋（過河改 1 點免擲單骰・觸發奪權）：</b><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">`;
      for (const e of adjUnbridged) {
        body += `<button class="btn-crimson" data-build-pontoon="${e.ek}" style="padding:8px 12px;font-size:13px;">🌉 架浮橋：${e.fromHex} ↔ ${e.toHex} ${HEXES[e.toHex].name || ""}</button>`;
      }
      body += `</div></div>`;
    }
    if (adjPontoons.length > 0) {
      anyOption = true;
      body += `<div style="display:flex;flex-wrap:wrap;gap:8px;">`;
      for (const p of adjPontoons) {
        body += `<button class="btn-outline" style="color:#8c1d15;background:#fff;" data-burn-pontoon="${p.ek}">🔥 拆除浮橋（${p.fromHex} ↔ ${p.toHex}・保權）</button>`;
      }
      body += `</div>`;
    }
    if (pillChk.ok) {
      anyOption = true;
      body += `<button class="btn-brass" id="mBtnBuildPillbox" style="padding:11px;font-size:14px;">🏰 於 ${hid} ${HEXES[hid].name || "要隘"} 執行【構築國軍碉堡群】（野戰掩護 －1・觸發奪權）</button>`;
    }

    // v5.0 Rule #1: True Split & Merge at Station
    if (splitChk.ok) {
      anyOption = true;
      const minKeep = tf.isHQ ? 3 : 2;
      const maxSp = Math.min(4, tf.cubes - minKeep);
      const opts = [];
      for (let k = 2; k <= maxSp; k++) opts.push(k);
      body += `<div style="background:#ebe1cc;padding:10px;border-radius:8px;"><b>✂ 真・分兵分遣（建立獨立新縱隊收束點・保留主動權）：</b><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">`;
      for (const amt of opts) {
        body += `<button class="btn-outline" style="color:#221a13;background:#fff;" data-split-amt="${amt}">分出 ${amt} 塊新縱隊（本隊留 ${tf.cubes - amt} 塊）</button>`;
      }
      body += `</div></div>`;
    }

    if (coFriendly.length > 0) {
      anyOption = true;
      body += `<div style="background:#ebe1cc;padding:10px;border-radius:8px;"><b>🤝 同格收束點 10 公釐 兵力木塊調撥與整編合兵（保留主動權）：</b><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">`;
      for (const o of coFriendly) {
        body += `<button class="btn-outline" style="color:#221a13;background:#fff;" data-give-to="${o.id}">${tf.name} 撥 1 塊 ➔ ${o.name} (${o.cubes}塊)</button>`;
        body += `<button class="btn-outline" style="color:#221a13;background:#fff;" data-take-from="${o.id}">${o.name} (${o.cubes}塊) 撥 1 塊 ➔ ${tf.name}</button>`;
        if (ENG.canMergeTF(o.id, tf.id).ok) {
          body += `<button class="btn-brass" style="padding:6px 10px;font-size:12.5px;" data-merge-from="${o.id}" data-merge-to="${tf.id}">🤝 合兵：將 ${o.name} 全數併入 ${tf.name}（合 ${tf.cubes + o.cubes} 塊）</button>`;
        } else if (ENG.canMergeTF(tf.id, o.id).ok) {
          body += `<button class="btn-brass" style="padding:6px 10px;font-size:12.5px;" data-merge-from="${tf.id}" data-merge-to="${o.id}">🤝 合兵：將 ${tf.name} 全數併入 ${o.name}（合 ${tf.cubes + o.cubes} 塊）</button>`;
        }
      }
      body += `</div></div>`;
    }
    if (!anyOption) {
      body += `<div style="padding:12px;background:#ebe1cc;border-radius:6px;">所在格目前無可執行之整編項目（須達 4–5 塊以上方可分兵、同格有友軍圓柱方可調撥／合兵，或抵達城鎮擴紅整補、赤水無橋岸架浮橋、要隘築碉堡、★渡口奪船、會合點或 1206 扎西整編）。</div>`;
    }
    body += `</div>`;

    openModal(
      `
      <div class="modal-hdr">
        <h2>整編分合／浮橋碉堡／城鎮擴紅／渡口奪船</h2>
        <button class="btn-outline" id="mClose">關閉</button>
      </div>
      <div class="modal-body">${body}</div>
    `,
      "user"
    );

    $("mClose").onclick = closeModal;
    if ($("mBtnRV")) $("mBtnRV").onclick = () => { closeModal(); ENG.actionTriggerRV(tf.id); };
    if ($("mBtnZhaxi")) $("mBtnZhaxi").onclick = () => { closeModal(); ENG.actionZhaxiReorg(tf.id); };
    if ($("mBtnKmtBurn")) $("mBtnKmtBurn").onclick = () => { closeModal(); ENG.actionKmtBurnBoatsSc11(tf.id); };
    if ($("mBtnTownRecruit")) $("mBtnTownRecruit").onclick = () => { closeModal(); ENG.actionTownRecruit(tf.id); };
    if ($("mBtnBuildPillbox")) $("mBtnBuildPillbox").onclick = () => { closeModal(); ENG.actionBuildPillbox(tf.id); };
    $("modalCard").querySelectorAll("[data-build-pontoon]").forEach((b) => {
      b.onclick = () => { closeModal(); ENG.actionBuildPontoon(tf.id, b.getAttribute("data-build-pontoon")); };
    });
    $("modalCard").querySelectorAll("[data-burn-pontoon]").forEach((b) => {
      b.onclick = () => { closeModal(); ENG.actionBurnPontoon(tf.id, b.getAttribute("data-burn-pontoon")); };
    });
    $("modalCard").querySelectorAll("[data-split-amt]").forEach((b) => {
      b.onclick = () => {
        const res = ENG.actionSplitTF(tf.id, Number(b.getAttribute("data-split-amt")));
        closeModal();
        if (res && !res.ok) showBanner(res.msg, true);
      };
    });
    $("modalCard").querySelectorAll("[data-merge-from]").forEach((b) => {
      b.onclick = () => {
        const fromId = b.getAttribute("data-merge-from");
        const toId = b.getAttribute("data-merge-to");
        const res = ENG.actionMergeTF(fromId, toId);
        closeModal();
        if (res && res.ok) selectTFUI(toId, false);
        else if (res && !res.ok) showBanner(res.msg, true);
      };
    });
    $("modalCard").querySelectorAll("[data-seize-ek]").forEach((b) => {
      b.onclick = () => { closeModal(); ENG.actionSeizeBoats(tf.id, b.getAttribute("data-seize-ek"), false); };
    });
    $("modalCard").querySelectorAll("[data-chen-ek]").forEach((b) => {
      b.onclick = () => { closeModal(); ENG.actionSeizeBoats(tf.id, b.getAttribute("data-chen-ek"), true); };
    });
    $("modalCard").querySelectorAll("[data-give-to]").forEach((b) => {
      b.onclick = () => { ENG.actionTransferCube(tf.id, b.getAttribute("data-give-to")); openReorgModal(tf); };
    });
    $("modalCard").querySelectorAll("[data-take-from]").forEach((b) => {
      b.onclick = () => { ENG.actionTransferCube(b.getAttribute("data-take-from"), tf.id); openReorgModal(tf); };
    });
  }

  function ensureBattleManeuverDraft(b, pEchs) {
    const key = `${b.hexId}-R${b.round}-${b.phase}`;
    if (UI.battleManeuverRoundKey !== key || !UI.battleManeuverDraft) {
      UI.battleManeuverRoundKey = key;
      UI.battleManeuverDraft = {};
      for (const ech of pEchs) {
        UI.battleManeuverDraft[ech.id] = {
          delta: ech.zone < 2 ? 1 : 0,
          cover: false,
        };
      }
    }
    return UI.battleManeuverDraft;
  }

  function renderBattleOrInitiativeModal(st) {
    if (st.battle) {
      const b = st.battle;
      const redTF = ENG.getTF(b.redId);
      const kmtTF = ENG.getTF(b.kmtId);
      const h = HEXES[b.hexId];
      const pSide = st.mode === "hotseat" ? st.initiative : st.playerSide;
      const pTF = pSide === "red" ? redTF : kmtTF;
      const pEchs = (pSide === "red" ? b.redEchelons : b.kmtEchelons).filter((e) => e.cubes > 0);
      const enemyEchs = (pSide === "red" ? b.kmtEchelons : b.redEchelons).filter((e) => e.cubes > 0);

      const canFlank = b.phase === "fire" && pSide === "red" && ENG.canRedCloseAssault(b);
      const draftOrders = b.phase === "maneuver" ? ensureBattleManeuverDraft(b, pEchs) : null;

      const renderEchelonCard = (ech, fallbackTf) => {
        if (ech.cubes <= 0) return "";
        const tf = ENG.getTF(ech.ownerTfId) || fallbackTf;
        const isMine = ech.side === pSide;
        const ownSideList = ech.side === "red" ? b.redEchelons : b.kmtEchelons;
        const screened = ENG.isEchelonScreened(ech, ownSideList);
        const tac = ENG.getTacticalVal(tf);
        const pImg = ech.hasLeader && tf.leaders[0] ? `<img src="assets/portraits/${encodeURIComponent(tf.leaders[0])}.webp" alt="" />` : "";
        let cbs = "";
        for (let i = 0; i < ech.cubes; i++) cbs += `<span class="cube-icon cube-${ech.stick}"></span>`;

        const oppAllList = pSide === "red" ? b.kmtEchelons : b.redEchelons;
        let controlHtml = "";
        if (isMine && b.phase === "fire" && enemyEchs.length > 0) {
          if (enemyEchs.length === 1) {
            const onlyE = enemyEchs[0];
            const rng = ENG.getBattleRange(ech.zone, onlyE.zone);
            const zBonus = b.round >= 2 && ech.lastTargetId === onlyE.id && !onlyE.movedLastRound;
            controlHtml = `<div style="font-size:11px;color:#5a4630;margin-top:3px;">🎯 目標：${onlyE.label}［${rng.label}］${
              zBonus ? " <b style='color:#9c2216;'>🎯標定＋1</b>" : ""
            }</div>`;
          } else {
            controlHtml = `<select class="b-tgt-select" data-ech-tgt="${ech.id}">
              ${enemyEchs
                .map((en) => {
                  const rng = ENG.getBattleRange(ech.zone, en.zone);
                  const enScreened = ENG.isEchelonScreened(en, oppAllList);
                  const zBonus = !enScreened && b.round >= 2 && ech.lastTargetId === en.id && !en.movedLastRound;
                  return `<option value="${en.id}" ${ech.targetId === en.id ? "selected" : ""} ${enScreened ? "disabled" : ""}>${
                    enScreened
                      ? `🛡 [前衛遮蔽] ${en.label}(${en.cubes}塊)`
                      : `🎯 打 ${en.label}(${en.cubes}塊)［${rng.label}］${zBonus ? "［標定＋1］" : ""}`
                  }</option>`;
                })
                .join("")}
            </select>`;
          }
        } else if (isMine && b.phase === "maneuver" && draftOrders && draftOrders[ech.id]) {
          const ord = draftOrders[ech.id];
          controlHtml = `<div class="b-man-pills">
            <button class="b-man-pill ${ord.delta === 1 ? "active" : ""}" data-m-ech="${ech.id}" data-m-delta="1" ${ech.zone >= 2 ? "disabled" : ""}>▲推進</button>
            <button class="b-man-pill ${ord.delta === 0 ? "active" : ""}" data-m-ech="${ech.id}" data-m-delta="0">●留守</button>
            <button class="b-man-pill ${ord.delta === -1 ? "active" : ""}" data-m-ech="${ech.id}" data-m-delta="-1" ${ech.zone <= 0 ? "disabled" : ""}>▼後撤</button>
            <button class="b-man-pill ${ord.cover ? "active" : ""}" data-m-cov="${ech.id}">🛡掩護</button>
          </div>`;
        }

        return `<div class="b-unit-chip ech-${ech.side}">
          ${pImg}
          <div>
            <div>${ech.hasLeader ? "★ " : ""}${ech.label}${ech.isReinforcement ? ` <span class="mini-tag tag-zeroed">馳援</span>` : ""}</div>
            <div style="display:flex;gap:4px;align-items:center;margin-top:3px;flex-wrap:wrap;">
              ${cbs}
              <span><b>${ech.cubes}塊</b>(火力+${ech.cubes})</span>
              ${ech.hasLeader && tac !== 0 ? `<span class="mini-tag tag-intel">將領${tac > 0 ? "+" + tac : tac}</span>` : ""}
              ${ech.cover > 0 ? `<span class="mini-tag tag-evasive">掩護-${ech.cover}</span>` : ""}
              ${screened ? `<span class="mini-tag tag-screen">🛡前衛遮蔽</span>` : ""}
              ${ech.flankUsed ? `<span class="mini-tag tag-contact">已穿插</span>` : ""}
            </div>
            ${controlHtml}
          </div>
        </div>`;
      };

      const renderZoneEchelons = (list, tf, z) => {
        const cards = list.filter((e) => e.cubes > 0 && e.zone === z).map((e) => renderEchelonCard(e, tf));
        return cards.length > 0 ? cards.join("") : `<span style="color:#7b6b58;font-size:12px;">—</span>`;
      };

      const closeCards = [
        ...b.kmtEchelons.filter((e) => e.cubes > 0 && e.zone === 2).map((e) => renderEchelonCard(e, kmtTF)),
        ...b.redEchelons.filter((e) => e.cubes > 0 && e.zone === 2).map((e) => renderEchelonCard(e, redTF)),
      ];

      let phaseButtonsHtml = "";
      if (b.phase === "fire") {
        phaseButtonsHtml = `
          <button class="btn-crimson" id="bBtnFire" style="padding:11px 18px;font-size:14.5px;flex:1;min-width:190px;">🎲 第 ${b.round} 輪全梯隊開火射擊</button>
          ${
            canFlank
              ? `<button class="btn-brass" id="bBtnFireFlank" style="padding:11px 18px;font-size:14.5px;flex:1;min-width:210px;">★ 開火＋【近戰穿插】（無視掩護）</button>`
              : ""
          }
        `;
      } else if (b.phase === "maneuver") {
        const orderHint =
          b.slowerSide === pSide ? "我方移動力較慢，本步由我方先決定機動（快速敵軍將後動反應）" : "慢速敵軍已完成機動！現在由快速我方後動反應";
        phaseButtonsHtml = `
          <div style="width:100%;text-align:center;font-size:12px;color:#6e2019;font-weight:800;margin-bottom:2px;">⚡ 機動順序：${orderHint}</div>
          <button class="btn-crimson" id="bBtnAdv" style="padding:10px 14px;font-size:13.5px;flex:1;min-width:140px;">▲ 全梯隊推進一區</button>
          <button class="btn-brass" id="bBtnCommitOrders" style="padding:10px 14px;font-size:13.5px;flex:1;min-width:155px;">✓ 依各梯隊個別指令機動</button>
          <button class="btn-outline" id="bBtnCov" style="color:#221a13;background:#fff;padding:10px 14px;font-size:13.5px;flex:1;min-width:130px;">🛡 全軍就地掩護</button>
          <button class="btn-outline" id="bBtnRet" style="color:#221a13;background:#fff;padding:10px 14px;font-size:13.5px;flex:1;min-width:130px;">▼ 全軍後撤一區</button>
        `;
      } else {
        const canPartialEv = pTF && pTF.evasive > 0 && pEchs.some((e) => e.zone === 0);
        phaseButtonsHtml = `
          <button class="btn-crimson" id="bBtnNextRound" style="padding:11px 16px;font-size:14px;flex:1;min-width:185px;">⚔ 繼續下一輪交戰（第 ${
            b.round + 1
          }/${b.maxRounds} 輪）</button>
          <button class="btn-brass" id="bBtnBreakAway" style="padding:11px 16px;font-size:14px;flex:1;min-width:185px;">🏃 嘗試全軍脫離戰場 (擲兩骰 ≥ 9)</button>
          ${
            canPartialEv
              ? `<button class="btn-outline" id="bBtnPartialEv" style="color:#1b5e32;border-color:#1b5e32;background:#fff;padding:10px 14px;font-size:13px;flex:1;min-width:200px;">★ 消耗迴避：撤出遠區 1 梯隊</button>`
              : ""
          }
        `;
      }

      const critRed = (b.criticalBreakPen && b.criticalBreakPen.red) || 0;
      const critKmt = (b.criticalBreakPen && b.criticalBreakPen.kmt) || 0;
      const pendReinfNames = [
        ...((b.pendingReinforcements && b.pendingReinforcements.red) || []),
        ...((b.pendingReinforcements && b.pendingReinforcements.kmt) || []),
      ]
        .map((id) => ENG.getTF(id))
        .filter(Boolean)
        .map((t) => t.name);

      openModal(
        `
        <div class="modal-hdr">
          <h2>⚔ 三區梯隊山地野戰板 — ${b.hexId} ${h.name || ""}（第 ${b.round}/${b.maxRounds} 輪${b.surprise && b.round === 1 ? "・★奇襲先攻" : ""}${
          b.hasPillbox ? "・🏰碉堡-1" : ""
        }）</h2>
        </div>
        <div class="modal-body">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:12px;color:#5a4630;margin-bottom:6px;">
            <span>🔵 <b>${kmtTF.name}</b>（移除 ${ENG.getTimeLapseMP(kmtTF)} 點${critKmt ? `｜<b style="color:#9e1b13;">💥脫離-${critKmt}</b>` : ""}）</span>
            <span>🔴 <b>${redTF.name}</b>（移除 ${ENG.getTimeLapseMP(redTF)} 點${critRed ? `｜<b style="color:#9e1b13;">💥脫離-${critRed}</b>` : ""}）</span>
          </div>
          ${
            pendReinfNames.length > 0 && b.round === 1
              ? `<div style="background:#f5e7c7;border:1px solid #c99235;color:#5d3808;border-radius:6px;padding:5px 9px;font-size:11.8px;margin-bottom:6px;">⏳ <b>第 2 輪同格友軍待命馳援：</b>${pendReinfNames.join(
                  "、"
                )} 將於第 2 輪開火前投入己方遠區參戰！</div>`
              : ""
          }
          <div class="battle-zones">
            <div class="b-zone z-kmt">
              <div class="b-zone-title">國方遠區<br/><span style="font-size:11px;font-weight:600;color:#3d587a;">極遠擲三骰取低2／遠距擲兩骰｜全在此區脫離+2</span></div>
              <div class="b-ech-list">${renderZoneEchelons(b.kmtEchelons, kmtTF, 0)}</div>
            </div>
            <div class="b-zone z-kmt">
              <div class="b-zone-title">國方近區<br/><span style="font-size:11px;font-weight:600;color:#3d587a;">近距標準 擲兩骰</span></div>
              <div class="b-ech-list">${renderZoneEchelons(b.kmtEchelons, kmtTF, 1)}</div>
            </div>
            <div class="b-zone z-close">
              <div class="b-zone-title">🔥 共同貼近區<br/><span style="font-size:11px;font-weight:600;color:#7a4e12;">貼近肉搏 擲三骰取高2（遠↔貼近仍為遠距擲兩骰）</span></div>
              <div class="b-ech-list">${closeCards.length > 0 ? closeCards.join("") : `<span style="color:#7b6b58;font-size:12px;">—</span>`}</div>
            </div>
            <div class="b-zone z-red">
              <div class="b-zone-title">紅方近區<br/><span style="font-size:11px;font-weight:600;color:#7a261e;">近距 擲兩骰｜紅軍名將可發動穿插</span></div>
              <div class="b-ech-list">${renderZoneEchelons(b.redEchelons, redTF, 1)}</div>
            </div>
            <div class="b-zone z-red">
              <div class="b-zone-title">紅方遠區<br/><span style="font-size:11px;font-weight:600;color:#7a261e;">極遠擲三骰取低2／遠距擲兩骰｜全在此區脫離+2</span></div>
              <div class="b-ech-list">${renderZoneEchelons(b.redEchelons, redTF, 0)}</div>
            </div>
          </div>

          <div style="background:#241c15;color:#f7edd9;padding:10px 12px;border-radius:8px;margin-bottom:12px;font-size:12.3px;line-height:1.5;max-height:150px;overflow-y:auto;">
            ${b.roundLog.map((l) => `<div>▪ ${l}</div>`).join("")}
          </div>

          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
            ${phaseButtonsHtml}
          </div>
        </div>
      `,
        "battle"
      );

      $("modalCard").querySelectorAll("[data-ech-tgt]").forEach((sel) => {
        sel.onchange = () => ENG.setBattleEchelonTarget(sel.getAttribute("data-ech-tgt"), sel.value);
      });
      $("modalCard").querySelectorAll("[data-m-ech]").forEach((btn) => {
        btn.onclick = () => {
          const eid = btn.getAttribute("data-m-ech");
          if (UI.battleManeuverDraft && UI.battleManeuverDraft[eid]) {
            UI.battleManeuverDraft[eid].delta = Number(btn.getAttribute("data-m-delta"));
            renderBattleOrInitiativeModal(st);
          }
        };
      });
      $("modalCard").querySelectorAll("[data-m-cov]").forEach((btn) => {
        btn.onclick = () => {
          const eid = btn.getAttribute("data-m-cov");
          if (UI.battleManeuverDraft && UI.battleManeuverDraft[eid]) {
            UI.battleManeuverDraft[eid].cover = !UI.battleManeuverDraft[eid].cover;
            renderBattleOrInitiativeModal(st);
          }
        };
      });

      if ($("bBtnFire")) $("bBtnFire").onclick = () => ENG.battleFireAndFlank(false);
      if ($("bBtnFireFlank")) $("bBtnFireFlank").onclick = () => ENG.battleFireAndFlank(true);
      if ($("bBtnAdv")) $("bBtnAdv").onclick = () => ENG.battleManeuver("advance");
      if ($("bBtnCommitOrders")) $("bBtnCommitOrders").onclick = () => ENG.battleManeuver(UI.battleManeuverDraft);
      if ($("bBtnCov")) $("bBtnCov").onclick = () => ENG.battleManeuver("cover");
      if ($("bBtnRet")) $("bBtnRet").onclick = () => ENG.battleManeuver("retreat");
      if ($("bBtnNextRound")) $("bBtnNextRound").onclick = () => ENG.battleBreakAway(false, false);
      if ($("bBtnBreakAway")) $("bBtnBreakAway").onclick = () => ENG.battleBreakAway(true, false);
      if ($("bBtnPartialEv")) $("bBtnPartialEv").onclick = () => ENG.battleBreakAway(false, true);
      return;
    }

    if (st.pendingInitiative) {
      const p = st.pendingInitiative;
      const actSide = st.initiative;
      const actLbl = actSide === "red" ? "紅方" : "國方";
      const cSide = p.challenger;
      const cLbl = cSide === "red" ? "紅方" : "國方";
      const humanIsChallenger = st.mode === "hotseat" || cSide === st.playerSide;
      const evTF = st.tfs.find((t) => !t.offmap && !t.eliminated && t.side === cSide && t.evasive > 0) || null;
      const evBonus = evTF ? (evTF.hexes.some((hid) => HEXES[hid] && HEXES[hid].fog) ? 2 : 1) : 0;
      const isInterception = Boolean(p.isCompletionAttempt || p.isSichuanEastAttempt);

      let hdrTitle = "";
      let descHtml = "";
      let btnsHtml = "";

      if (p.type === "SI" && humanIsChallenger) {
        const canLin = cSide === "red" && ENG.canUseSkill("red", "林彪");
        const canZhu = cSide === "red" && ENG.canUseSkill("red", "朱德");
        const eligibleForEv = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === cSide && t.evasive === 0);

        hdrTitle = isInterception
          ? `⚡ 攔截敵軍突圍／東調：奪取主動權 (擲兩骰 + 計數 ≥ 9)`
          : `⚡ 奪取主動權機會 (奪權：擲兩骰 + 失敗計數 ≥ 9)`;
        descHtml = `
          <p style="font-size:13.8px;line-height:1.55;margin-bottom:8px;">
            觸發事件：<b>${p.reason}</b>｜當前主動方：<b>${actLbl}</b>｜<b>主動權失敗計數：+${st.tally}</b>
          </p>
          <div style="background:#efe6d2;padding:9px 11px;border-radius:7px;font-size:12.6px;line-height:1.52;margin-bottom:12px;color:#33261a;">
            非主動方（<b>${cLbl}</b>）請二選一：<br/>
            ▪ <b>嘗試奪取主動權</b>：擲 <b>擲兩骰 + 失敗計數(+${st.tally}) ≥ 9</b> 即搶過主動權並將計數歸 <b>0</b>${
          isInterception ? "（同時<b>成功攔截取消</b>敵方突圍／東調！）" : ""
        }；若 <b>&lt; 9</b> 失敗，${actLbl}繼續保有主動權，且<b>失敗計數升為 +${st.tally + 1}</b>。<br/>
            ▪ <b>放棄奪權、拿取迴避</b>：不擲骰（失敗計數不增加），直接令 1 支未持迴避的我方縱隊獲得<b>「迴避機動」</b>標記${
          isInterception ? "（注意：放棄奪權將放任敵方突圍／東調成功！）" : ""
        }。
          </div>
        `;
        btnsHtml = `
          <button class="btn-crimson" id="iBtnRollSI" style="padding:11px 16px;font-size:14px;flex:1;min-width:200px;">🎲 擲兩骰 + ${st.tally} 奪取主動權</button>
          ${
            evTF
              ? `<button class="btn-brass" id="iBtnRollSIEv" style="padding:11px 16px;font-size:14px;flex:1;min-width:200px;">🎲 消耗【${evTF.name}】迴避 (+${evBonus}) 奪權</button>`
              : ""
          }
          ${
            canLin
              ? `<button class="btn-brass" id="iBtnLinSI" style="padding:11px 16px;font-size:14px;flex:1;min-width:205px;">★ 林彪【神速先鋒】：奪權必勝＋拿迴避！</button>`
              : ""
          }
          ${
            canZhu
              ? `<button class="btn-brass" id="iBtnZhuSI" style="padding:11px 16px;font-size:14px;flex:1;min-width:205px;">★ 朱德【總座督戰】：改 1 骰為 6 奪權！</button>`
              : ""
          }
          ${eligibleForEv
            .map(
              (t) =>
                `<button class="btn-outline" style="color:#221a13;background:#fff;padding:10px 12px;flex:1;min-width:180px;" data-ev-tf="${t.id}">🛡 放棄奪權：【${t.name}】拿迴避</button>`
            )
            .join("")}
        `;
      } else if (p.type === "SI" && !humanIsChallenger) {
        hdrTitle = isInterception
          ? `⚡ 戰略突圍攔截檢定：對手奪取主動權 (擲兩骰 + 計數 ≥ 9)`
          : `⚡ 對手奪取主動權檢定 (奪權：擲兩骰 + 失敗計數 ≥ 9)`;
        descHtml = `
          <p style="font-size:13.8px;line-height:1.55;margin-bottom:8px;">
            我方（<b>${actLbl}</b>）剛執行：<b>${p.reason}</b>｜當前<b>主動權失敗計數：+${st.tally}</b>
          </p>
          <div style="background:#efe6d2;padding:9px 11px;border-radius:7px;font-size:12.6px;line-height:1.52;margin-bottom:12px;color:#33261a;">
            ${
              isInterception
                ? `我方宣告突圍！非主動方（<b>${cLbl} 電腦</b>）現在擲 <b>擲兩骰 + 計數(+${st.tally})${
                    evTF ? ` + 迴避(+${evBonus})` : ""
                  } ≥ 9</b> 嘗試攔截奪權：若 電腦 <b>&lt; 9</b> 失敗，<b>我方突圍成功並繼續保有主動權（失敗計數 +1）</b>！`
                : `依單人虛擬對手規則，非主動方（<b>${cLbl} 電腦</b>）現在結算奪權反應：擲決策骰 <b>1–4</b> 時擲 <b>擲兩骰 + 計數(+${st.tally})${
                    evTF ? ` + 迴避(+${evBonus})` : ""
                  } ≥ 9</b> 嘗試奪權（失敗則<b>我方繼續保權且失敗計數升為 +${st.tally + 1}</b>）；擲 <b>5–6</b> 則放棄奪權改拿迴避標記（我方保權、計數不加）。`
            }
          </div>
        `;
        btnsHtml = `
          <button class="btn-crimson" id="iBtnAiRollSI" style="padding:12px 18px;font-size:14.5px;flex:1;min-width:230px;">🎲 擲骰結算${cLbl}奪權反應</button>
        `;
      } else if (p.type === "VforI" && humanIsChallenger) {
        const canZhu = cSide === "red" && ENG.canUseSkill("red", "朱德");
        hdrTitle = `⚔ 爭奪主動權 (爭權：雙方各擲一骰 比大小)`;
        descHtml = `
          <p style="font-size:13.8px;line-height:1.55;margin-bottom:8px;">
            觸發事件：<b>${p.reason}</b>｜主動方：<b>${actLbl}</b> 對 非主動方：<b>${cLbl}（計數 +${st.tally}）</b>
          </p>
          <div style="background:#efe6d2;padding:9px 11px;border-radius:7px;font-size:12.6px;line-height:1.52;margin-bottom:12px;color:#33261a;">
            ▪ 主動方（<b>${actLbl}</b>）擲純 <b>擲一骰</b>（<b>平手由原主動方保住主動權！</b>）<br/>
            ▪ 非主動方（<b>${cLbl}</b>）擲 <b>擲一骰 + 失敗計數(+${st.tally}) + 可選迴避</b>：若總和 <b>&gt;</b> 主動方即搶過主動權（計數歸 0）；若 <b>≤</b> 主動方則原方繼續行動且<b>失敗計數升為 +${
          st.tally + 1
        }</b>！
          </div>
        `;
        btnsHtml = `
          <button class="btn-crimson" id="iBtnRollVie" style="padding:11px 16px;font-size:14px;flex:1;min-width:215px;">🎲 擲一骰 + ${st.tally} 與對手爭奪主動權</button>
          ${
            evTF
              ? `<button class="btn-brass" id="iBtnRollVieEv" style="padding:11px 16px;font-size:14px;flex:1;min-width:205px;">🎲 消耗【${evTF.name}】迴避 (+${evBonus}) 爭權</button>`
              : ""
          }
          ${
            canZhu
              ? `<button class="btn-brass" id="iBtnZhuVie" style="padding:11px 16px;font-size:14px;flex:1;min-width:210px;">★ 朱德特技：我方骰直取 6 (+${st.tally}) 爭權！</button>`
              : ""
          }
        `;
      } else {
        // p.type === "VforI" && !humanIsChallenger (Human is Active Side defending Initiative vs Solitaire AI!)
        const canZhuKeep = actSide === "red" && ENG.canUseSkill("red", "朱德");
        hdrTitle = `⚔ 爭奪主動權 (爭權：雙方各擲一骰 比大小)`;
        descHtml = `
          <p style="font-size:13.8px;line-height:1.55;margin-bottom:8px;">
            觸發事件：<b>${p.reason}</b>｜我方（主動方 <b>${actLbl}</b>）保衛主動權 對 <b>${cLbl} 電腦（計數 +${st.tally}${
          evTF ? `、必用迴避 +${evBonus}` : ""
        }）</b>
          </p>
          <div style="background:#efe6d2;padding:9px 11px;border-radius:7px;font-size:12.6px;line-height:1.52;margin-bottom:12px;color:#33261a;">
            ▪ 我方（主動方 <b>${actLbl}</b>）擲純 <b>擲一骰</b>（<b>平手由我方保住主動權！</b>）<br/>
            ▪ 對手（非主動方 <b>${cLbl} 電腦</b>）擲 <b>擲一骰 + 失敗計數(+${st.tally})${
          evTF ? ` + 迴避(+${evBonus})` : ""
        }</b>：若我方骰數 <b>≥</b> 對手總和，<b>我方繼續保有主動權（失敗計數升為 +${st.tally + 1}）</b>；若對手總和 <b>&gt;</b> 我方，主動權易手且計數歸 0。
          </div>
        `;
        btnsHtml = `
          <button class="btn-crimson" id="iBtnRollVie" style="padding:11px 18px;font-size:14.5px;flex:1;min-width:230px;">🎲 擲我方 擲一骰 結算爭奪主動權（平手保權）</button>
          ${
            canZhuKeep
              ? `<button class="btn-brass" id="iBtnZhuVie" style="padding:11px 16px;font-size:14px;flex:1;min-width:210px;">★ 朱德特技：我方骰直取 6 保衛主動權！</button>`
              : ""
          }
        `;
      }

      openModal(
        `
        <div class="modal-hdr">
          <h2>${hdrTitle}</h2>
        </div>
        <div class="modal-body">
          ${descHtml}
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            ${btnsHtml}
          </div>
        </div>
      `,
        "initiative"
      );

      if ($("iBtnRollSI")) $("iBtnRollSI").onclick = () => ENG.resolveSeizeInitiative(false, false, false);
      if ($("iBtnRollSIEv")) $("iBtnRollSIEv").onclick = () => ENG.resolveSeizeInitiative(true, false, false);
      if ($("iBtnLinSI")) $("iBtnLinSI").onclick = () => ENG.resolveSeizeInitiative(false, true, false);
      if ($("iBtnZhuSI")) $("iBtnZhuSI").onclick = () => ENG.resolveSeizeInitiative(false, false, true);
      if ($("iBtnAiRollSI")) $("iBtnAiRollSI").onclick = () => ENG.resolveAISeizeInitiativeReaction();
      if ($("iBtnRollVie")) $("iBtnRollVie").onclick = () => ENG.resolveVieForInitiative(false, false);
      if ($("iBtnRollVieEv")) $("iBtnRollVieEv").onclick = () => ENG.resolveVieForInitiative(true, false);
      if ($("iBtnZhuVie")) $("iBtnZhuVie").onclick = () => ENG.resolveVieForInitiative(Boolean(humanIsChallenger && evTF), true);
      $("modalCard").querySelectorAll("[data-ev-tf]").forEach((b) => {
        b.onclick = () => ENG.takeEvasiveInsteadOfSI(b.getAttribute("data-ev-tf"));
      });
    }
  }

  const LOBBY_MODES = [
    {
      key: "solitaire_red",
      mode: "solitaire",
      side: "red",
      cls: "mode-red",
      title: "🔴 扮演紅軍",
      sub: "對戰電腦國軍",
      desc: "由你指揮中央紅軍，電腦接管國軍圍追堵截。",
    },
    {
      key: "solitaire_kmt",
      mode: "solitaire",
      side: "kmt",
      cls: "mode-kmt",
      title: "🔵 扮演國軍",
      sub: "對戰電腦紅軍",
      desc: "由你調度國軍與各省軍閥，圍堵電腦紅軍突圍。",
    },
    {
      key: "hotseat",
      mode: "hotseat",
      side: "red",
      cls: "mode-hotseat",
      title: "⚔ 雙人對戰",
      sub: "同機雙方對弈",
      desc: "紅國雙方皆由玩家輪流操作，適合面對面對戰推演。",
    },
    {
      key: "spectator",
      mode: "spectator",
      side: "red",
      cls: "mode-spectator",
      title: "👁 觀戰模式",
      sub: "電腦對弈解說",
      desc: "紅國皆由智慧核心自動對戰，附完整戰術解說與紅藍骰顯示。",
    },
    {
      key: "fast",
      mode: "fast",
      side: "red",
      cls: "mode-fast",
      title: "⚡ 快速推演",
      sub: "電腦極速完賽",
      desc: "極速推進整場電腦對戰，快速觀察局勢演變與最終計分。",
    },
  ];

  function getLobbySelectedModeObj() {
    if (UI.lobbyScenario === 0) return LOBBY_MODES[0];
    return (
      LOBBY_MODES.find((m) => m.mode === UI.lobbyMode && (m.mode !== "solitaire" || m.side === UI.lobbySide)) ||
      LOBBY_MODES[0]
    );
  }

  function getAiCoreShortTag() {
    if (!window.ChishuiCommander) return "規則";
    const c = window.ChishuiCommander.getConfig();
    const s = (t) => (t === "hybrid" ? "核" : t === "mcts" ? "樹" : "規");
    return c.redTier !== c.kmtTier ? `紅${s(c.redTier)}/國${s(c.kmtTier)}` : c.redTier === "hybrid" ? "雙核" : c.redTier === "mcts" ? "雙樹" : "規則";
  }

  function syncLobbySelectionUI() {
    const el = $("homeLobby");
    if (!el || !UI.lobbyOpen) return;
    const sc = DATA.scenarios.find((s) => s.num === UI.lobbyScenario) || DATA.scenarios.find((s) => s.num === 1);
    const isTut = sc.num === 0;
    const modeObj = getLobbySelectedModeObj();

    el.querySelectorAll("[data-lobby-sc]").forEach((card) => {
      const n = Number(card.getAttribute("data-lobby-sc"));
      card.classList.toggle("is-selected", n === sc.num);
    });

    el.querySelectorAll("[data-lobby-mode]").forEach((btn) => {
      const key = btn.getAttribute("data-lobby-mode");
      const active = key === modeObj.key;
      btn.classList.toggle("is-active", active);
      btn.disabled = isTut && key !== "solitaire_red";
    });

    const tagEl = $("lobbyPickedTag");
    const nameEl = $("lobbyPickedName");
    const descEl = $("lobbyModeDesc");
    const startBtn = $("lobbyBtnStart");
    if (tagEl) tagEl.textContent = isTut ? "🎓 互動教學" : `劇本 ${String(sc.num).padStart(2, "0")}｜${sc.code}`;
    if (nameEl) nameEl.textContent = sc.title;
    if (descEl) {
      descEl.textContent = isTut
        ? "教學劇本固定由紅方指導官一步一步引導操作（約 8 分鐘學會全規則）。"
        : `${modeObj.title}：${modeObj.desc}`;
    }
    if (startBtn) {
      startBtn.textContent = isTut ? "🎓 開始教學" : "▶ 開始遊戲";
      startBtn.classList.toggle("is-tutorial", isTut);
    }
    const aiBtn = $("lobbyBtnAi");
    if (aiBtn) aiBtn.textContent = `🧠 智慧核心(${getAiCoreShortTag()})`;
  }

  function renderHomeLobby() {
    const el = $("homeLobby");
    if (!el) return;
    const prevBody = el.querySelector(".lobby-body");
    const prevScroll = prevBody ? prevBody.scrollTop : 0;

    const tutSc = DATA.scenarios.find((sc) => sc.num === 0);
    const allMain = DATA.scenarios.filter((sc) => sc.num >= 1);
    const filtered =
      UI.lobbyFilter === "all"
        ? allMain
        : allMain.filter((sc) => (sc.series || "").includes(UI.lobbyFilter) || (sc.code || "").includes(UI.lobbyFilter));

    const filters = [
      { key: "all", label: `全部劇本 (${allMain.length})` },
      { key: "赤水", label: "赤水系列" },
      { key: "遵義", label: "遵義系列" },
      { key: "烏江", label: "烏江系列" },
      { key: "金沙", label: "金沙系列" },
    ];

    const tutCardHtml =
      tutSc && UI.lobbyFilter === "all"
        ? `<div class="lobby-tut-card ${UI.lobbyScenario === 0 ? "is-selected" : ""}" data-lobby-sc="0">
            <div class="lobby-tut-meta">
              <div class="lobby-tut-eyebrow">🎓 初次遊玩推薦｜劇本 00（${tutSc.code}）</div>
              <div class="lobby-tut-title">${tutSc.title}</div>
              <div class="lobby-tut-desc">十步互動高亮指引：親手體驗無方向 15 根情報木條、高度變化與無橋跨河擲一骰、四色 10 公釐兵力木塊與三區梯隊野戰。</div>
            </div>
            <span class="lobby-check-pill">✓ 已選取</span>
          </div>`
        : "";

    const cardsHtml = filtered
      .map((sc) => {
        const defKmt = (sc.defaultSide || sc.structured.playerSide) === "kmt";
        const redTfs = sc.structured.tfs.filter((t) => t.side === "red");
        const kmtTfs = sc.structured.tfs.filter((t) => t.side === "kmt");
        const redLens = redTfs.map((t) => (t.isStation ? "圓" : `${t.hexes.length}條`)).join("/");
        const kmtLens = kmtTfs.map((t) => (t.isStation ? "圓" : `${t.hexes.length}條`)).join("/");
        const isWhatIf = sc.kind.includes("假想");
        const objPreview = (sc.redObjective || sc.objective || "").replace(/\*\*/g, "").slice(0, 68);
        const selCls = UI.lobbyScenario === sc.num ? "is-selected" : "";
        return `
        <div class="lobby-sc-card ${defKmt ? "is-kmt-featured" : ""} ${selCls}" data-lobby-sc="${sc.num}">
          <div class="lobby-sc-top">
            <span class="lobby-sc-code">劇本 ${String(sc.num).padStart(2, "0")}｜${sc.code}</span>
            <div class="lobby-sc-badges">
              <span class="lobby-kind-pill ${isWhatIf ? "is-whatif" : ""}">${isWhatIf ? "歷史假想" : "史實戰役"}</span>
              <span class="lobby-check-pill">✓ 已選取</span>
            </div>
          </div>
          <div class="lobby-sc-title">${sc.title}</div>
          <div class="lobby-sc-force">${sc.date} ｜ 紅 ${redTfs.length} 隊(${redLens}) 對 國 ${kmtTfs.length} 隊(${kmtLens})</div>
          <div class="lobby-sc-obj">${objPreview}…</div>
        </div>`;
      })
      .join("");

    const modeButtonsHtml = LOBBY_MODES.map(
      (m) => `
      <button type="button" class="lobby-mode-btn ${m.cls}" data-lobby-mode="${m.key}">
        <span class="lobby-mode-title">${m.title}</span>
        <span class="lobby-mode-sub">${m.sub}</span>
      </button>`
    ).join("");

    const canResume = Boolean(UI.hasStartedMatch && ENG.state);

    el.innerHTML = `
      <div class="lobby-hdr">
        <div class="lobby-hdr-inner">
          <div class="lobby-brand">
            <div class="lobby-seal">赤水</div>
            <div class="lobby-title-wrap">
              <div class="lobby-title">赤水追擊戰 <span class="ver-badge">第五版完整版</span></div>
              <div class="lobby-subtitle">1935 川黔滇湘情報軌跡戰棋｜全 12 戰役開放對弈・每局動態任務與雙腦智慧核心</div>
            </div>
          </div>
          <div class="lobby-hdr-actions">
            <button type="button" class="lobby-util-btn" id="lobbyBtnAi">🧠 智慧核心(${getAiCoreShortTag()})</button>
            <button type="button" class="lobby-util-btn" id="lobbyBtnBalance">📊 百局平衡</button>
            <button type="button" class="lobby-util-btn" id="lobbyBtnRules">📖 規則速查</button>
            ${canResume ? `<button type="button" class="lobby-util-btn lobby-resume-btn" id="lobbyBtnResume">✕ 返回戰局</button>` : ""}
          </div>
        </div>
      </div>

      <div class="lobby-body">
        <div class="lobby-body-inner">
          <div class="lobby-filter-bar">
            <div class="lobby-filter-pills">
              ${filters
                .map(
                  (f) =>
                    `<button type="button" class="lobby-filter-btn ${UI.lobbyFilter === f.key ? "is-active" : ""}" data-lobby-filter="${f.key}">${f.label}</button>`
                )
                .join("")}
            </div>
            <div class="lobby-step-hint">① 點選上方劇本　② 挑選下方模式　③ 點擊「開始遊戲」出征</div>
          </div>
          ${tutCardHtml}
          <div class="lobby-grid">${cardsHtml}</div>
        </div>
      </div>

      <div class="lobby-dock">
        <div class="lobby-dock-inner">
          <div class="lobby-dock-summary">
            <div class="lobby-dock-picked">
              <span class="lobby-dock-tag" id="lobbyPickedTag"></span>
              <span class="lobby-dock-scname" id="lobbyPickedName"></span>
            </div>
            <div class="lobby-dock-modedesc" id="lobbyModeDesc"></div>
          </div>
          <div class="lobby-dock-controls">
            <div class="lobby-modes">${modeButtonsHtml}</div>
            <button type="button" class="lobby-start-btn" id="lobbyBtnStart">▶ 開始遊戲</button>
          </div>
        </div>
      </div>
    `;

    const newBody = el.querySelector(".lobby-body");
    if (newBody && prevScroll > 0) newBody.scrollTop = prevScroll;

    el.querySelectorAll("[data-lobby-sc]").forEach((card) => {
      card.onclick = () => {
        UI.lobbyScenario = Number(card.getAttribute("data-lobby-sc"));
        syncLobbySelectionUI();
      };
    });

    el.querySelectorAll("[data-lobby-filter]").forEach((btn) => {
      btn.onclick = () => {
        UI.lobbyFilter = btn.getAttribute("data-lobby-filter") || "all";
        renderHomeLobby();
      };
    });

    el.querySelectorAll("[data-lobby-mode]").forEach((btn) => {
      btn.onclick = () => {
        if (btn.disabled) return;
        const key = btn.getAttribute("data-lobby-mode");
        const found = LOBBY_MODES.find((m) => m.key === key);
        if (!found) return;
        UI.lobbyMode = found.mode;
        UI.lobbySide = found.side;
        syncLobbySelectionUI();
      };
    });

    if ($("lobbyBtnAi")) $("lobbyBtnAi").onclick = () => openAiConfigModal();
    if ($("lobbyBtnBalance")) $("lobbyBtnBalance").onclick = () => openBalanceLabModal();
    if ($("lobbyBtnRules")) $("lobbyBtnRules").onclick = () => openRulesModal();
    if ($("lobbyBtnResume")) $("lobbyBtnResume").onclick = () => closeHomeLobby();

    $("lobbyBtnStart").onclick = () => {
      const scNum = UI.lobbyScenario;
      const mode = UI.lobbyMode;
      const side = UI.lobbySide;
      closeHomeLobby();
      setMobileDrawer("map");
      if (scNum === 0 && window.ChishuiTutorial) {
        window.ChishuiTutorial.start();
      } else {
        loadScenarioUI(scNum, mode, side);
      }
    };

    syncLobbySelectionUI();
  }

  function openHomeLobby(isInitial = false) {
    stopAiAuto();
    stopSpectatorPlay();
    if (UI.modalKind === "user") closeModal();
    if (!isInitial && ENG.state) {
      UI.lobbyScenario = ENG.state.scenarioNum;
      if (ENG.state.scenarioNum >= 1) {
        UI.lobbyMode = ENG.state.mode || "solitaire";
        UI.lobbySide = ENG.state.playerSide || "red";
      }
    }
    UI.lobbyOpen = true;
    const el = $("homeLobby");
    if (el) {
      el.classList.remove("hidden");
      renderHomeLobby();
    }
  }

  function closeHomeLobby() {
    UI.lobbyOpen = false;
    const el = $("homeLobby");
    if (el) el.classList.add("hidden");
  }

  function openScenarioModal() {
    openHomeLobby(false);
  }

  function openBriefingModal() {
    const st = ENG.state;
    const sc = st.scenario;
    const at = sc.actionTable;
    const idt = sc.identifyTableText;
    const aiCard = DATA.universalAiCard;

    const redRows = sc.structured.tfs
      .filter((t) => t.side === "red")
      .map(
        (t) =>
          `<tr><td><b>${t.displaySlot || getTfShortZh(t)}</b> ${t.name}</td><td>${t.leaders.join("、") || "—"}（${t.cubes}塊）</td><td>${
            t.isStation ? `收束點圓柱＠${t.hexes[0]}` : `${t.hexes.length} 根長軌（${t.hexes[0]}→${t.hexes[t.hexes.length - 1]}）`
          }</td></tr>`
      )
      .join("");
    const kmtRows = sc.structured.tfs
      .filter((t) => t.side === "kmt")
      .map(
        (t) =>
          `<tr><td><b>${t.displaySlot || getTfShortZh(t)}</b> ${t.name}</td><td>${t.leaders.join("、") || "—"}（${t.cubes}塊）</td><td>${
            t.isStation ? `收束點圓柱＠${t.hexes[0]}` : `${t.hexes.length} 根長軌（${t.hexes[0]}→${t.hexes[t.hexes.length - 1]}）`
          }</td></tr>`
      )
      .join("");

    let aiSectionHtml = "";
    if (at) {
      const activeCol = ENG.getActiveActionTableColumn();
      aiSectionHtml = `
        <h3 style="margin:10px 0 5px;color:#1a4888;">教學劇本示範行動表（橙紅底為當前生效欄）</h3>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>擲一骰</th>
                <th class="${activeCol === 0 ? "active-col" : ""}">${at.cols[0]}</th>
                <th class="${activeCol === 1 ? "active-col" : ""}">${at.cols[1]}</th>
                <th class="${activeCol === 2 ? "active-col" : ""}">${at.cols[2]}</th>
              </tr>
            </thead>
            <tbody>
              ${at.rows.map((r) => `<tr><td><b>${r[0]}</b></td><td><b>${r[1]}</b></td><td><b>${r[2]}</b></td><td><b>${r[3]}</b></td></tr>`).join("")}
            </tbody>
          </table>
        </div>
        <div style="font-size:12px;margin-bottom:12px;">
          ${at.codes.map(([k, v]) => `<div>▪ <b>${k.replace(/\*\*/g, "")}</b>：${v.replace(/\x60/g, "")}</div>`).join("")}
        </div>`;
    } else if (aiCard) {
      aiSectionHtml = `
        <h3 style="margin:12px 0 5px;color:#1a4888;">🤖 ${aiCard.title}</h3>
        <p style="font-size:12px;color:#55483a;margin-bottom:6px;">${aiCard.subtitle}（線上版已由智慧電腦對手 自動執行，紙本實體單人遊玩可直接照此卡順序操作對手！）</p>
        <div class="table-scroll">
          <table class="data-table" style="margin-bottom:8px;">
            <thead><tr><th style="width:140px;">國軍 自動對手優先序</th><th>決策觸發與執行規則</th></tr></thead>
            <tbody>
              ${(aiCard.kmt_steps || []).map(([k, v]) => `<tr><td><b>${k}</b></td><td>${v}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
        <div class="table-scroll">
          <table class="data-table" style="margin-bottom:8px;">
            <thead><tr><th style="width:140px;">紅軍 自動對手優先序</th><th>決策觸發與執行規則</th></tr></thead>
            <tbody>
              ${(aiCard.red_steps || []).map(([k, v]) => `<tr><td><b>${k}</b></td><td>${v}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
        ${
          aiCard.initiative_and_battle
            ? `<ul style="padding-left:18px;font-size:12px;color:#3d3225;margin-bottom:10px;">
                ${aiCard.initiative_and_battle.map((line) => `<li>${line}</li>`).join("")}
              </ul>`
            : ""
        }`;
    }

    const idtHtml = idt
      ? `
        <h3 style="margin:10px 0 5px;">${idt.title}</h3>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>${idt.headers[0]}</th><th>${idt.headers[1]}</th><th>${idt.headers[2]}</th></tr></thead>
            <tbody>
              ${idt.rows.map((r) => `<tr><td><b>${r[0]}</b></td><td>${r[1].replace(/\*\*/g, "").replace(/\x60/g, "")}</td><td>${r[2].replace(/\x60/g, "")}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>`
      : "";

    const dirEval = ENG.evaluateDirectives();
    const dirHtml = st.directives
      ? `
        <div style="background:#f5ecd8;border:1.5px solid #c79a43;border-radius:8px;padding:9px 11px;margin-bottom:11px;font-size:12.6px;line-height:1.5;">
          <div style="font-weight:900;color:#7a4b0b;margin-bottom:4px;">🎲 本局開放戰場額外動態任務（每次開局隨機抽取・打破單一路線！）</div>
          <div>🔴 <b>紅方【${st.directives.red.title}】</b>：${st.directives.red.desc}（<b>＋3 分</b>${
          dirEval.redDone ? "｜<b style='color:#1e6b34;'>✓ 已達成</b>" : ""
        }）</div>
          <div>🔵 <b>國方【${st.directives.kmt.title}】</b>：${st.directives.kmt.desc}（<b>－3 分</b>${
          dirEval.kmtDone ? "｜<b style='color:#1a4888;'>✓ 已達成</b>" : ""
        }）</div>
          <div style="font-size:11.6px;color:#5d4c37;margin-top:3px;">※ 另加全圖通用計分：紅軍奇襲攻佔五大機場重鎮每城 ＋3 分、擴紅＋浮橋每 2 項 ＋1 分（上限 ＋2）；國軍場上每維持 2 座完好碉堡 －1 分（上限 －3）。</div>
        </div>`
      : "";

    const objHtml =
      sc.redObjective && sc.kmtObjective
        ? `
        ${dirHtml}
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;margin-bottom:11px;">
          <div style="background:#fdf1ee;border-left:4px solid #a6221a;padding:8px 10px;border-radius:4px;">
            <b style="color:#a6221a;">🔴 紅方作戰目標（追求高正分 +分）</b><br/>${sc.redObjective.replace(/\*\*/g, "").replace(/\x60/g, "")}
          </div>
          <div style="background:#eef4fc;border-left:4px solid #1a4888;padding:8px 10px;border-radius:4px;">
            <b style="color:#1a4888;">🔵 國方作戰目標（壓低紅方淨分／負分 -分）</b><br/>${sc.kmtObjective.replace(/\*\*/g, "").replace(/\x60/g, "")}
          </div>
        </div>`
        : `<p style="margin-bottom:11px;"><b>【作戰目標】</b>${sc.objective.replace(/\x60/g, "")}</p>`;

    openModal(
      `
      <div class="modal-hdr">
        <h2>劇本 ${String(sc.num).padStart(2, "0")}（${sc.code}）：《${sc.title}》</h2>
        <button class="btn-outline" id="mClose">關閉</button>
      </div>
      <div class="modal-body" style="line-height:1.6;font-size:13px;">
        <blockquote style="background:#ebe1cc;border-left:4px solid #a6221a;padding:9px 12px;margin-bottom:10px;font-family:'Songti TC',serif;">
          ${sc.epigraph}
        </blockquote>
        <p style="margin-bottom:9px;"><b>【戰役場景】</b>${sc.scene.replace(/\x60/g, "")}</p>
        ${objHtml}

        <h3 style="margin:10px 0 5px;color:#3a2b1d;">雙方明牌長軌跡初始配置</h3>
        <div class="table-scroll">
          <table class="data-table" style="margin-bottom:10px;">
            <thead><tr><th>紅方縱隊（明牌）</th><th>將領與 10 公釐 木塊</th><th>開局位置／長軌</th></tr></thead>
            <tbody>${redRows}</tbody>
          </table>
        </div>
        <div class="table-scroll">
          <table class="data-table" style="margin-bottom:10px;">
            <thead><tr><th>國方縱隊（明牌）</th><th>將領與 10 公釐 木塊</th><th>開局位置／長軌</th></tr></thead>
            <tbody>${kmtRows}</tbody>
          </table>
        </div>

        <h3 style="margin:10px 0 5px;color:#8c1d15;">劇本特殊指示 ＆ 終局條件</h3>
        <p style="margin-bottom:6px;"><b>【終局條件】</b>${sc.theEnd.replace(/\*\*/g, "").replace(/\x60/g, "")}</p>
        <ul style="padding-left:18px;margin-bottom:12px;">
          ${sc.specialRules.map((r) => `<li>${r.replace(/\*\*/g, "").replace(/\x60/g, "")}</li>`).join("")}
        </ul>

        ${aiSectionHtml}
        ${idtHtml}
      </div>
    `,
      "user"
    );
    $("mClose").onclick = closeModal;
  }

  function openRulesModal() {
    openModal(
      `
      <div class="modal-hdr">
        <h2>《赤水追擊戰》第五版 完整整合規則與觸控速查</h2>
        <button class="btn-outline" id="mClose">關閉</button>
      </div>
      <div class="modal-body" style="line-height:1.62;font-size:13.5px;">
        <h3 style="color:#2d5a35;margin-bottom:5px;">★ 第五版完整版：九項戰史與進階野戰規則全面整合</h3>
        <p style="margin-bottom:10px;">▪ <b>五大戰略機制（於「3. 整編」或擲骰自然觸發）</b>：<br/>
        　① <b>真・分兵與合兵（保留主動權）</b>：收束點達 4–5 顆木塊以上可分遣出獨立新縱隊（聲東擊西、化重為輕）；同格同色收束點亦可直接合兵整編集中主力。<br/>
        　② <b>紅軍工兵架臨時浮橋 ＆ 國軍構築碉堡（觸發奪權）</b>：紅軍收束點可於無橋赤水河岸架通臨時浮橋（全圖上限 3 座；過河改固定 <b>1 點免擲單骰</b>，山洪或國軍進駐可毀）；國軍收束點可於城鎮／關隘築起永久碉堡（全圖上限 6 處；非奇襲野戰額外獲 <b>碉堡掩護 －1</b>，紅軍單獨進駐平毀）。<br/>
        　③ <b>城鎮擴紅籌糧／保安團整補（每鎮每局限 1 次・觸發奪權）</b>：無敵軍同格之具名城鎮，收束點可徵補 <b>＋1 顆兵力木塊</b>（不超過色塊上限）。<br/>
        　④ <b>二局常駐截電 ＆ 軍閥省外雙 1「保存實力」</b>：主動權易手每滿 <b>3 輪</b>，紅軍重整 <b>1 次「曾希聖・二局破密」</b>免費貼情報；白木塊地方軍閥出省作戰若於檢定／野戰擲出自然<b>紅1＋藍1</b>，即陽奉陰違放水落空或取消射擊並後撤 1 區！<br/>
        　⑤ <b>紅藍雙 1／雙 6 動態山區天象</b>：戰略雙骰自然擲出<b>紅1＋藍1</b>觸發<b>🌧 黔北濃霧停飛</b>（國軍五大機場全線停飛至下次易手）；擲出<b>紅6＋藍6</b>觸發<b>🌊 赤水山洪暴漲</b>（下次無橋跨河移動力 －1 且沖毀 1 座臨時浮橋）。</p>

        <p style="margin-bottom:10px;">▪ <b>四大進階山地野戰規則（自動生效於三區野戰板）</b>：<br/>
        　⑥ <b>🛡 前衛遮蔽線</b>：己方於近區或貼近區尚有存活梯隊時，敵軍火力與穿插不可直接瞄準我方位於遠區的主將／旗艦梯隊。<br/>
        　⑦ <b>💥 致命重創</b>：野戰命中時若保留雙骰為自然<b>紅6＋藍6</b>或總和 <b>≥ 14</b>，額外多拔 <b>1 顆木塊</b>並令敵方本場野戰脫離檢定永久 <b>－2</b>！<br/>
        　⑧ <b>🎯 標定射界</b>：第 2 輪起連續射擊同一敵梯隊且該敵梯隊上輪未變更區位時，自動獲得 <b>標定射界 ＋1</b>（換區機動即消除敵標定）。<br/>
        　⑨ <b>★ 第 2 輪友軍馳援入場</b>：開戰時與參戰方同格之友軍縱隊（每方最多 1 支）將於第 2 輪開火前自動投入己方遠區參戰，戰後各隊各自核算殘餘木塊！</p>

        <h3 style="color:#8c1d15;margin-bottom:5px;">零、主動權（非輪流制連續行動・奪權・爭權・失敗計數）</h3>
        <p style="margin-bottom:10px;">▪ <b>非輪流制連續行動</b>：本作<b>不是</b>「你走一步、我走一步」的回合制！誰持有<b>【主動權】</b>，誰就能連續執行一個又一個行動（在單人模式中，智慧電腦對手 執行保權行動後同樣<b>保留主動權並連續行動</b>），直到某個行動導致主動權易手。<br/>
        ▪ <b>三種結尾機制</b>：① <b>移交（移交）</b>：僅【2. 休整收攏】或整編失敗直接把主動權交給對手（失敗計數歸 0）；② <b>奪取主動權（奪權）</b>：情報鎖定、搜索包抄、空軍偵察、偵察破敵或宣告突圍時，非主動方可選擇<b>擲兩骰 + 失敗計數 + 可選迴避 ≥ 9 奪權</b>（失敗則計數 +1），或<b>放棄奪權改拿 1 枚迴避機動</b>（計數不加）；③ <b>爭奪主動權（爭權）</b>：圍殲／山地野戰、空襲轟炸或行動中斷時，雙方各擲 <b>擲一骰</b>（非主動方加失敗計數與可選迴避，<b>平手由原主動方保權</b>；非主動方未贏則計數 +1）。</p>

        <h3 style="color:#a6221a;margin-bottom:5px;">一、鋪設軌跡（1. 行軍佈勢）＝ 橡皮筋預覽虛線、拖動改彎（≤15格），免花移動力！</h3>
        <p style="margin-bottom:10px;">▪ <b>收束點（圓柱，算 0 段）</b>代表位置完全確定的部隊；<b>行軍軌跡（1～15 根無方向雙端編號木條）</b>代表敵我情報不確定的可能行蹤線。<br/>
        ▪ 執行<b>【1. 行軍佈勢】</b>時：先點選終點格畫出<b>預覽虛線</b>（場上既有木條與圓柱會即時讓道），可<b>按住虛線任一格拖動改彎</b>或切換另一端同時延伸（上限 15 格），點擊確認才正式鋪上木條，<b>完全不消耗移動力</b>，結束後保留主動權！<br/>
        ▪ <b>江 對 河跨越鐵律</b>：<b>6 條大江（金沙江／長江／烏江／北盤江／岷江／沱江／嘉陵江）嚴禁無橋跨越，必須藉由橋或渡口通行</b>（★突圍渡口須紅方先奪船）；唯獨<b>赤水河</b>允許從無橋河段強行涉水跨河。</p>

        <h3 style="color:#1a4888;margin-bottom:5px;">二、國軍五城機場（✈ 空偵／空襲 ≤3格）＆ 雙方圖板【偵察兵（🔭 斥候）】</h3>
        <p style="margin-bottom:10px;">▪ <b>國軍 5 座常設機場</b>（<b>1602 重慶、1610 貴陽、0515 昆明、1304 瀘州、1104 宜賓</b>，印有飛機圓章）：未被紅軍圓柱單獨占領時，國軍可對 <b>≤ 3 格</b>非山霧紅軍執行<b>【7. 空偵／空襲】</b>——選<b>空軍偵察</b>（擲兩骰+機場修正 ≥ 7 掛情報，結尾 奪權）或<b>空襲轟炸</b>（查《空襲表》，結尾 爭權），並提供同格+3／1格+2／2-3格+1 空援。<br/>
        ▪ <b>雙方圖板偵察兵（8. 派出偵察兵）</b>：紅方配 3～4 枚、國方配 2～3 枚。可放於距己方縱隊 <b>≤ 2 格</b>（無敵圓柱）之格位：<b>放入敵木條格或敵鋪軌經過立即掛上「情報」標記</b>，且我方於同格搜索／圍殲 <b>+1</b>！（每波主動權首次派往空地佈哨<b>保留主動權</b>；當場偵破敵軌或連派則觸發 奪權；敵方收束點圓柱落腳該格即驅逐回預備區可再次派遣）。</p>

        <h3 style="color:#1a4888;margin-bottom:5px;">三、移動力＝ 時間推移（移除軌跡木條）與過橋／無橋跨河新規！</h3>
        <p style="margin-bottom:10px;">▪ 在<b>【2. 休整收攏】</b>或搜索／圍殲後執行<b>時間推移（移除軌跡）</b>時，才花費 點移動力 從<b>任意一端（或兩端交替）</b>拔除木條；拔光剩 0 根時可自選任一剛拔除格放置收束點圓柱。<br/>
        ▪ <b>可用移動力 來源</b>：未跨河或僅經由<b>橋樑／渡口</b>跨江河，使用四色木塊固定移動力；唯有軌跡涉過<b>無橋／無渡口的赤水河段</b>，才改擲純 <b>擲一骰（1～6 點）</b>！<br/>
        ▪ <b>單步拔除消耗（完全對稱、不分上下山）</b>：<br/>
        　① <b>過橋／渡口</b>（相鄰格邊為橋或渡口）：固定 <b>1 點</b>（取代其他地形費率，且免擲一骰）。<br/>
        　② <b>高度變化（兩格高程不同）或標示山峰格（4–7 級）</b>：無公路 <b>2 點</b>（黑木條游擊 1 點）、<b>沿道路 1 點</b>。<br/>
        　③ <b>同高度非山峰格（0–3 級）</b>：無公路 <b>1 點</b>、<b>沿道路 0.5 點</b>（每 1 點 可拔 2 根木條！）。<br/>
        　※ <b>沿道路判定</b>：拔除格與相鄰保留木條之間有公路線穿過共同格邊即算沿路；拔最後第 1 根轉圓柱時，該格內有公路即算沿路。</p>

        <h3 style="color:#8c1d15;margin-bottom:5px;">四、四色 10 公釐 木塊真實兵力規模與【梯隊分堆制】山地野戰</h3>
        <p style="margin-bottom:10px;">▪ <b>黑木塊＝300人/顆</b>（游擊隊，1–2塊7移動力／3–4塊6移動力）｜<b>紅木塊＝1,000人/顆</b>（主力團，1–2塊7移動力／3–4塊6移動力／5–6塊5移動力／7–9塊4移動力／10–12塊3移動力）｜<b>白木塊＝2,500人/顆</b>（軍閥，1–2塊5移動力／3–4塊4移動力／5–9塊3移動力／10–12塊2移動力）｜<b>藍木塊＝3,000人/顆</b>（中央軍，1–4塊4移動力／5–6塊3移動力／7–12塊2移動力，極遠/遠距火力+1）。<br/>
        ▪ 進入<b>三區山地野戰板</b>時，每支縱隊按 <b>每 3 顆木塊一組（餘 1–2 顆自成一組）</b> 分為多個<b>「戰鬥梯隊」</b>，木塊數直接等於該梯隊火力加值（+1～+3）；每輪依序結算<b>① 開火射擊（9–11拔1塊、≥12拔2塊）➔ ② 近戰穿插 ➔ ③ 慢速先動／快速後動機動 ➔ ④ 擲兩骰≥9 脫離戰鬥</b>！</p>

        <h3 style="color:#316439;margin-bottom:5px;">📱 手機觸控手勢</h3>
        <p>▪ <b>單指拖曳</b>移動版圖、<b>雙指捏合</b>無段縮放、<b>單指輕點</b>延伸兩端木條或雙向拔除木條；左上角膠囊可一鍵<b>「換隊」</b>。</p>
      </div>
    `,
      "user"
    );
    $("mClose").onclick = closeModal;
  }

  function openDebriefModal() {
    const st = ENG.state;
    const sc = st.scenario;
    const score = ENG.computeScenarioScore();
    const scoreStr = score.total > 0 ? `+${score.total} 分` : `${score.total} 分`;

    openModal(
      `
      <div class="modal-hdr">
        <h2>📜 《${sc.code} ${sc.title}》戰後簡報表</h2>
        <button class="btn-outline" id="mClose">關閉</button>
      </div>
      <div class="modal-body" style="font-size:13.5px;line-height:1.58;">
        <div style="background:#2b2118;color:#fff6e2;padding:10px 14px;border-radius:8px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
          <div>
            <div>${st.ended ? `🏁 終局結算：${st.endReason}` : "📊 當前戰局即時預估計分（統一紅方淨分：+分 利紅 / -分 利國）"}</div>
            <div style="font-size:12px;color:#d6c29d;margin-top:2px;">目前模式：${formatPlayModeLabel(st, false)} ｜ 主動權易手：${st.handoverCount || 0} 次</div>
          </div>
          <strong style="font-size:20px;color:#ffd269;">紅方淨分：${scoreStr}</strong>
        </div>

        ${
          ENG.isAutoMode()
            ? `<div class="fast-summary-grid">
                <div class="fast-stat-box"><div class="fast-stat-val">${st.commentarySeq || st.actionCount || 0}</div><div class="fast-stat-lbl">推演總步數</div></div>
                <div class="fast-stat-box"><div class="fast-stat-val">${st.handoverCount || 0}</div><div class="fast-stat-lbl">主動權易手</div></div>
                <div class="fast-stat-box"><div class="fast-stat-val">${st.battlesFought || 0}</div><div class="fast-stat-lbl">山地野戰場次</div></div>
                <div class="fast-stat-box"><div class="fast-stat-val">${st.totalDiceRolls || 0}</div><div class="fast-stat-lbl">紅藍擲骰總次數</div></div>
                <div class="fast-stat-box"><div class="fast-stat-val">${st.stats.redCubesLost} / ${st.stats.kmtCubesLost}</div><div class="fast-stat-lbl">紅損／國損木塊</div></div>
              </div>`
            : ""
        }

        <h3 style="margin-bottom:5px;">紅方淨分 明細</h3>
        <table class="data-table">
          <thead><tr><th>計分項目</th><th style="width:96px;">紅方淨分</th></tr></thead>
          <tbody>
            ${
              score.items.length > 0
                ? score.items.map((it) => `<tr><td>${it.label}</td><td><b>${it.pts > 0 ? "+" + it.pts : it.pts} 分</b></td></tr>`).join("")
                : `<tr><td>尚無得分或扣分項目</td><td>0 分</td></tr>`
            }
          </tbody>
        </table>

        <h3 style="margin:12px 0 5px;color:#a6221a;">五階雙向《戰後簡報表》（金底高亮列為當前結局）</h3>
        <table class="data-table">
          <thead><tr><th style="width:110px;">紅方淨分</th><th>紅軍／國軍雙方歷史簡報與戰局評價</th></tr></thead>
          <tbody>
            ${sc.debriefing
              .map(
                ([band, narrative], idx) => `
              <tr class="${score.tier && score.tier.idx === idx ? "highlight-tier" : ""}">
                <td><b>${band}</b></td>
                <td>${narrative.replace(/\*\*/g, "")}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `,
      "user"
    );
    $("mClose").onclick = closeModal;
  }

  // =====================================================================
  // TOP BAR & FULL REFRESH
  // =====================================================================
  function showBanner(msg, isWarn = false) {
    const b = $("contextBanner");
    b.textContent = msg;
    b.style.borderColor = isWarn ? "#e05a47" : "#c8973e";
    b.classList.remove("hidden");
  }

  function hideBanner() {
    $("contextBanner").classList.add("hidden");
  }

  // =====================================================================
  // DUAL-SIDE INDEPENDENT AI COMMANDER SETTINGS MODAL (紅國雙腦獨立配置)
  // =====================================================================
  function openAiConfigModal() {
    const CMD = window.ChishuiCommander;
    if (!CMD) return;
    const cfg = CMD.getConfig();

    const modelOptionsHtml = (selectedVal) => `
      <option value="gemini-4-hydrogen" ${selectedVal === "gemini-4-hydrogen" || selectedVal === "gemini-helium" ? "selected" : ""}>雙子星四代輕量版（預設・支援免費額度）</option>
      <option value="gemini-3.5-flash-lite" ${selectedVal === "gemini-3.5-flash-lite" ? "selected" : ""}>雙子星極速精簡版（最快・低延遲）</option>
      <option value="gemini-3.8-flash" ${selectedVal === "gemini-3.8-flash" ? "selected" : ""}>雙子星高階閃電版（均衡推理）</option>
      <option value="gemini-flash-latest" ${selectedVal === "gemini-flash-latest" ? "selected" : ""}>雙子星最新閃電別名（自動對應）</option>
      <option value="gemini-4-neon" ${selectedVal === "gemini-4-neon" ? "selected" : ""}>雙子星四代霓虹版（深度戰略推理）</option>
      <option value="gemini-4-carbon" ${selectedVal === "gemini-4-carbon" ? "selected" : ""}>雙子星四代碳晶版（旗艦統帥兵法）</option>
    `;

    const tierOptionsHtml = (selectedVal) => `
      <option value="heuristic" ${selectedVal === "heuristic" ? "selected" : ""}>⚡ 規則戰術核心（自由權重・極速）</option>
      <option value="mcts" ${selectedVal === "mcts" ? "selected" : ""}>🧠 樹搜索推演核心（多步前瞻・免金鑰）</option>
      <option value="hybrid" ${selectedVal === "hybrid" ? "selected" : ""}>✨ 雙核總參謀（樹搜索＋語言模型）</option>
    `;

    const renderCfgModal = (cur) => {
      const needsCustom = cur.redProvider === "custom" || cur.kmtProvider === "custom" || cur.provider === "custom";
      openModal(
        `
        <div class="modal-hdr">
          <h2>🧠 紅國雙腦獨立智慧核心 ＆ 兵法流派設定</h2>
          <button class="btn-outline" id="mClose">關閉</button>
        </div>
        <div class="modal-body" style="font-size:13px;line-height:1.55;">
          <p style="margin-bottom:8px;color:#4a3b2a;">
            紅軍與國軍現在可各自配置<b>完全不同的指揮大腦、兵法流派與語言模型</b>！快速點選下方推薦對決組合，或於左右兩欄自由搭配：
          </p>

          <div class="preset-row">
            <button class="btn-outline preset-chip" data-preset="asym_mcts_rule">⚔ 紅樹搜索 對 國規則（隨機流派預設）</button>
            <button class="btn-outline preset-chip" data-preset="asym_rule_mcts">🛡 紅規則 對 國樹搜索（隨機流派）</button>
            <button class="btn-outline preset-chip" data-preset="both_mcts">🧠 雙邊樹搜索深度對決</button>
            <button class="btn-outline preset-chip" data-preset="dual_llm">✨ 雙核雙模型（紅霓虹 對 國閃電）</button>
            <button class="btn-outline preset-chip" data-preset="both_free">🎲 雙邊隨機流派（極速）</button>
          </div>

          <div class="dual-brain-grid">
            <div class="brain-card brain-red">
              <div class="brain-card-hdr">🔴 紅軍指揮部（獨立大腦）</div>
              <div class="cfg-row">
                <label for="cfgRedTier">指揮核心：</label>
                <select id="cfgRedTier" class="cfg-select">${tierOptionsHtml(cur.redTier)}</select>
              </div>
              <div class="cfg-row">
                <label for="cfgRedStyle">兵法流派：</label>
                <select id="cfgRedStyle" class="cfg-select">
                  <option value="random" ${cur.redStyle === "random" ? "selected" : ""}>🎲 每局隨機抽派（每戰不重樣・推薦）</option>
                  <option value="maneuver" ${cur.redStyle === "maneuver" ? "selected" : ""}>穿插游擊派（善分兵・架浮橋・二局破密）</option>
                  <option value="aggressive" ${cur.redStyle === "aggressive" ? "selected" : ""}>銳進猛攻派（勇於圍殲孤敵・強勢突圍）</option>
                  <option value="elusive" ${cur.redStyle === "elusive" ? "selected" : ""}>幽靈迷霧派（護中樞・甩情報・城鎮擴紅）</option>
                </select>
              </div>
              <div class="cfg-row">
                <label for="cfgRedProvider">雙核來源：</label>
                <select id="cfgRedProvider" class="cfg-select">
                  <option value="gemini" ${cur.redProvider !== "custom" ? "selected" : ""}>谷歌雙子星雲端介面</option>
                  <option value="custom" ${cur.redProvider === "custom" ? "selected" : ""}>本機開源模型端點</option>
                </select>
              </div>
              ${
                cur.redProvider !== "custom"
                  ? `<div class="cfg-row">
                      <label for="cfgRedModel">專屬模型：</label>
                      <select id="cfgRedModel" class="cfg-select">${modelOptionsHtml(cur.redModel || cur.geminiModel)}</select>
                    </div>`
                  : `<div style="font-size:11.5px;color:#5b4632;">將使用下方本機開源模型端點為紅軍拍板。</div>`
              }
            </div>

            <div class="brain-card brain-kmt">
              <div class="brain-card-hdr">🔵 國軍追剿總部（獨立大腦）</div>
              <div class="cfg-row">
                <label for="cfgKmtTier">指揮核心：</label>
                <select id="cfgKmtTier" class="cfg-select">${tierOptionsHtml(cur.kmtTier)}</select>
              </div>
              <div class="cfg-row">
                <label for="cfgKmtStyle">兵法流派：</label>
                <select id="cfgKmtStyle" class="cfg-select">
                  <option value="random" ${cur.kmtStyle === "random" ? "selected" : ""}>🎲 每局隨機抽派（每戰不重樣・推薦）</option>
                  <option value="fortress" ${cur.kmtStyle === "fortress" ? "selected" : ""}>碉堡圍剿派（搶修碉堡・空偵鎖定・分兵封渡）</option>
                  <option value="blitz" ${cur.kmtStyle === "blitz" ? "selected" : ""}>中央急進派（重兵急追・分兵包抄・猛打圍殲）</option>
                  <option value="cautious" ${cur.kmtStyle === "cautious" ? "selected" : ""}>穩守保境派（固守省城重鎮・築碉・保安團整補）</option>
                </select>
              </div>
              <div class="cfg-row">
                <label for="cfgKmtProvider">雙核來源：</label>
                <select id="cfgKmtProvider" class="cfg-select">
                  <option value="gemini" ${cur.kmtProvider !== "custom" ? "selected" : ""}>谷歌雙子星雲端介面</option>
                  <option value="custom" ${cur.kmtProvider === "custom" ? "selected" : ""}>本機開源模型端點</option>
                </select>
              </div>
              ${
                cur.kmtProvider !== "custom"
                  ? `<div class="cfg-row">
                      <label for="cfgKmtModel">專屬模型：</label>
                      <select id="cfgKmtModel" class="cfg-select">${modelOptionsHtml(cur.kmtModel || cur.geminiModel)}</select>
                    </div>`
                  : `<div style="font-size:11.5px;color:#354a66;">將使用下方本機開源模型端點為國軍拍板。</div>`
              }
            </div>
          </div>

          <div class="cfg-section">
            <div style="font-weight:900;color:#8c1d15;font-size:13.5px;">🌳 樹搜索推演強度（免金鑰・本機即時運算）</div>
            <div class="cfg-row">
              <label for="cfgRollouts">每步前瞻推演局數：</label>
              <select id="cfgRollouts" class="cfg-select">
                <option value="16" ${Number(cur.mctsRollouts) === 16 ? "selected" : ""}>輕量前瞻（每步推演 16 局・反應最快）</option>
                <option value="24" ${Number(cur.mctsRollouts) === 24 ? "selected" : ""}>標準前瞻（每步推演 24 局・均衡推薦）</option>
                <option value="40" ${Number(cur.mctsRollouts) === 40 ? "selected" : ""}>深度前瞻（每步推演 40 局・思考最深）</option>
              </select>
            </div>
            <div class="cfg-row">
              <label for="cfgDepth">每次模擬向前推演步數：</label>
              <select id="cfgDepth" class="cfg-select">
                <option value="4" ${Number(cur.mctsDepth) === 4 ? "selected" : ""}>前看 4 步（快速戰術推算）</option>
                <option value="6" ${Number(cur.mctsDepth) === 6 ? "selected" : ""}>前看 6 步（涵蓋主動權攻防轉換・推薦）</option>
                <option value="8" ${Number(cur.mctsDepth) === 8 ? "selected" : ""}>前看 8 步（長遠戰役收攏規劃）</option>
              </select>
            </div>
          </div>

          <div class="cfg-section">
            <div style="font-weight:900;color:#1a4888;font-size:13.5px;">✨ 雙核總參謀金鑰與端點連線（選填・僅存於您本機瀏覽器）</div>
            <div class="cfg-row">
              <label for="cfgApiKey">谷歌雙子星金鑰：</label>
              <input type="password" id="cfgApiKey" class="cfg-input" placeholder="請點選複製圖示貼上完整金鑰（未填則雙核自動退回樹搜索）" value="${(
                cur.apiKey || ""
              ).replace(/"/g, "&quot;")}" />
            </div>
            ${
              needsCustom
                ? `
              <div class="cfg-row">
                <label for="cfgCustomEndpoint">本機或相容端點網址：</label>
                <input type="text" id="cfgCustomEndpoint" class="cfg-input" value="${(cur.customEndpoint || "").replace(/"/g, "&quot;")}" />
              </div>
              <div class="cfg-row">
                <label for="cfgCustomModel">本機模型名稱：</label>
                <input type="text" id="cfgCustomModel" class="cfg-input" value="${(cur.customModel || "").replace(/"/g, "&quot;")}" />
              </div>
              <div class="cfg-row">
                <label for="cfgCustomKey">存取金鑰（本機端點可留空）：</label>
                <input type="password" id="cfgCustomKey" class="cfg-input" value="${(cur.customKey || "").replace(/"/g, "&quot;")}" />
              </div>`
                : ""
            }
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:4px;">
              <button class="btn-outline" id="btnTestLlm" style="color:#1a4888;background:#fff;border-color:#1a4888;">🔌 測試模型連線</button>
              <span id="llmTestResult" style="font-size:12px;font-weight:700;color:#4a3b2a;"></span>
            </div>
          </div>

          <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
            <button class="btn-outline" id="btnCancelCfg" style="color:#221a13;background:#fff;">取消</button>
            <button class="btn-crimson" id="btnSaveCfg" style="padding:9px 20px;font-size:14px;">✓ 儲存並套用雙腦設定</button>
          </div>
        </div>
      `,
        "user"
      );

      const collectCurrent = () => {
        const next = { ...cur };
        if ($("cfgRedTier")) next.redTier = $("cfgRedTier").value;
        if ($("cfgKmtTier")) next.kmtTier = $("cfgKmtTier").value;
        if ($("cfgRedStyle")) next.redStyle = $("cfgRedStyle").value;
        if ($("cfgKmtStyle")) next.kmtStyle = $("cfgKmtStyle").value;
        if ($("cfgRedProvider")) next.redProvider = $("cfgRedProvider").value;
        if ($("cfgKmtProvider")) next.kmtProvider = $("cfgKmtProvider").value;
        if ($("cfgRedModel")) {
          next.redModel = $("cfgRedModel").value;
          next.geminiModel = next.redModel;
        }
        if ($("cfgKmtModel")) next.kmtModel = $("cfgKmtModel").value;
        if ($("cfgRollouts")) next.mctsRollouts = Number($("cfgRollouts").value);
        if ($("cfgDepth")) next.mctsDepth = Number($("cfgDepth").value);
        if ($("cfgApiKey")) next.apiKey = $("cfgApiKey").value.trim();
        if ($("cfgCustomEndpoint")) next.customEndpoint = $("cfgCustomEndpoint").value.trim();
        if ($("cfgCustomModel")) next.customModel = $("cfgCustomModel").value.trim();
        if ($("cfgCustomKey")) next.customKey = $("cfgCustomKey").value.trim();
        next.provider = next.redProvider === "custom" && next.kmtProvider === "custom" ? "custom" : "gemini";
        return next;
      };

      $("mClose").onclick = closeModal;
      $("btnCancelCfg").onclick = closeModal;
      $("modalCard").querySelectorAll("[data-preset]").forEach((btn) => {
        btn.onclick = () => {
          const next = collectCurrent();
          const p = btn.getAttribute("data-preset");
          if (p === "asym_mcts_rule") {
            next.redTier = "mcts";
            next.kmtTier = "heuristic";
            next.redStyle = "random";
            next.kmtStyle = "random";
          } else if (p === "asym_rule_mcts") {
            next.redTier = "heuristic";
            next.kmtTier = "mcts";
            next.redStyle = "random";
            next.kmtStyle = "random";
          } else if (p === "both_mcts") {
            next.redTier = "mcts";
            next.kmtTier = "mcts";
            next.redStyle = "random";
            next.kmtStyle = "random";
          } else if (p === "dual_llm") {
            next.redTier = "hybrid";
            next.kmtTier = "hybrid";
            next.redModel = "gemini-4-neon";
            next.kmtModel = "gemini-3.8-flash";
            next.redStyle = "random";
            next.kmtStyle = "random";
          } else if (p === "both_free") {
            next.redTier = "heuristic";
            next.kmtTier = "heuristic";
            next.redStyle = "random";
            next.kmtStyle = "random";
          }
          renderCfgModal(next);
        };
      });
      if ($("cfgRedProvider")) $("cfgRedProvider").onchange = () => renderCfgModal(collectCurrent());
      if ($("cfgKmtProvider")) $("cfgKmtProvider").onchange = () => renderCfgModal(collectCurrent());
      if ($("btnTestLlm")) {
        $("btnTestLlm").onclick = async () => {
          const out = $("llmTestResult");
          out.textContent = "⏳ 正在測試連線…";
          const res = await CMD.testModelConnection(collectCurrent());
          out.style.color = res.ok ? "#1f6b37" : "#a6221a";
          out.textContent = res.msg;
        };
      }
      $("btnSaveCfg").onclick = () => {
        CMD.updateConfig(collectCurrent());
        closeModal();
        renderAll();
        if (UI.lobbyOpen) syncLobbySelectionUI();
        showBanner(`已套用【${CMD.getTierLabel(false)}】！`, false);
      };
    };

    renderCfgModal(cfg);
  }

  // =====================================================================
  // 12-SCENARIO 100-GAME SELF-PLAY BALANCE LAB MODAL (百局平衡實驗室)
  // =====================================================================
  function openBalanceLabModal() {
    const CMD = window.ChishuiCommander;
    if (!CMD) return;

    const renderLab = (statusMsg = "") => {
      const st = ENG.state;
      const curSc = st && st.scenarioNum >= 1 ? st.scenarioNum : UI.lobbyScenario >= 1 ? UI.lobbyScenario : 1;
      const rows = (UI.balanceData && UI.balanceData.scenarios) || [];
      const totalGames = rows.reduce((s, r) => s + (r.games || 0), 0);

      const tableRowsHtml =
        rows.length > 0
          ? rows
              .map((r) => {
                const verdictCls = r.meanNet >= 5 ? "bal-badge-red" : r.meanNet <= -5 ? "bal-badge-kmt" : "bal-badge-eq";
                const verdictTxt = r.meanNet >= 5 ? "偏紅軍優勢" : r.meanNet <= -5 ? "偏國軍優勢" : "紅國勢均力敵";
                const meanStr = r.meanNet >= 0 ? `＋${r.meanNet}` : `${r.meanNet}`;
                return `
                  <tr class="${r.scenarioNum === curSc ? "highlight-tier" : ""}">
                    <td><b>劇本 ${String(r.scenarioNum).padStart(2, "0")}</b>（${r.code}）<br/><span style="font-size:11px;color:#5a4b38;">${r.title.split("：")[0]}</span></td>
                    <td><b>${meanStr} 分</b><br/><span style="font-size:10.5px;color:#665645;">中位 ${r.medianNet}｜${r.games}局</span></td>
                    <td>
                      <div class="bal-bar-wrap" title="紅軍優勢 ${r.redAdvPct}% ／ 均勢 ${r.balancedPct}% ／ 國軍優勢 ${r.kmtAdvPct}%">
                        <div class="bal-bar-red" style="width:${r.redAdvPct}%"></div>
                        <div class="bal-bar-draw" style="width:${r.balancedPct}%"></div>
                        <div class="bal-bar-kmt" style="width:${r.kmtAdvPct}%"></div>
                      </div>
                      <div style="font-size:10.5px;color:#4a3b2a;margin-top:2px;">紅 ${r.redAdvPct}%｜均 ${r.balancedPct}%｜國 ${r.kmtAdvPct}%</div>
                    </td>
                    <td>${r.avgBattles} 場<br/><span style="font-size:10.5px;color:#665645;">易手 ${r.avgHandovers}</span></td>
                    <td>${r.hqSurvivePct === null ? "—" : `${r.hqSurvivePct}%`}</td>
                    <td><span class="${verdictCls}">${verdictTxt}</span></td>
                    <td><button class="btn-outline" style="color:#221a13;background:#fff;padding:4px 7px;font-size:11px;" data-bench-sc="${r.scenarioNum}">重跑30局</button></td>
                  </tr>`;
              })
              .join("")
          : `<tr><td colspan="7" style="text-align:center;padding:18px;color:#5a4a38;">正在載入基準統計資料，或請點擊上方按鈕直接於瀏覽器現場推演！</td></tr>`;

      const v5Sum = rows.reduce(
        (acc, r) => {
          const v = r.v5Totals || {};
          for (const k of Object.keys(acc)) acc[k] += v[k] || 0;
          return acc;
        },
        {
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
        }
      );
      const hasV5Stats = totalGames > 0 && (v5Sum.erjuUsed > 0 || v5Sum.townRecruits > 0 || v5Sum.criticalHits > 0);
      const v5BannerHtml = hasV5Stats
        ? `<div style="background:#efe4ce;border:1.5px solid #c5aa7c;border-radius:8px;padding:8px 11px;margin-bottom:10px;font-size:11.8px;color:#3a2b1c;line-height:1.55;">
            <b>🎯 第五版新規則電腦決策統計（累計 ${totalGames} 場）：</b>
            ✂分兵 <b>${v5Sum.splitsDone}</b>｜🤝合兵 <b>${v5Sum.mergesDone}</b>｜🌉工兵浮橋 <b>${v5Sum.pontoonsBuilt}</b>｜🏰國軍碉堡 <b>${v5Sum.pillboxesBuilt}</b>｜🚩城鎮擴紅整補 <b>${v5Sum.townRecruits}</b>｜🏮二局破密 <b>${v5Sum.erjuUsed}</b><br/>
            ⚠軍閥雙1放水 <b>${v5Sum.warlordMutinies}</b>｜🌧濃霧停飛 <b>${v5Sum.weatherFogCount}</b>｜🌊赤水山洪 <b>${v5Sum.weatherFloodCount}</b>｜💥致命重創 <b>${v5Sum.criticalHits}</b>｜🎯標定射界 <b>${v5Sum.zeroedInShots}</b>｜★第2輪馳援 <b>${v5Sum.round2Reinforcements}</b>
          </div>`
        : "";

      openModal(
        `
        <div class="modal-hdr">
          <h2>📊 十二劇本百局自我對弈平衡實驗室（第五版）</h2>
          <button class="btn-outline" id="mClose">關閉</button>
        </div>
        <div class="modal-body" style="font-size:12.8px;line-height:1.5;">
          <div style="background:#2b2118;color:#fff6e2;padding:10px 13px;border-radius:8px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div>
              <b>累計統計樣本：${totalGames} 場完整電腦對弈</b>（口徑：＋3分以上紅優／－2至＋2分均勢／－3分以下國優）
              ${statusMsg ? `<div style="color:#ffd875;font-size:12px;margin-top:2px;">${statusMsg}</div>` : ""}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn-brass" id="btnBenchCur30">⚡ 劇本 ${String(curSc).padStart(2, "0")} 現場跑 30 局</button>
              <button class="btn-crimson" id="btnBenchCur100">⚡ 劇本 ${String(curSc).padStart(2, "0")} 現場跑 100 局</button>
              <button class="btn-outline" id="btnBenchAll20">⚡ 全 12 劇本各跑 20 局</button>
            </div>
          </div>
          ${v5BannerHtml}

          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>劇本</th>
                  <th>紅方淨分均分</th>
                  <th>勝率分佈（紅／均／國）</th>
                  <th>均野戰／易手</th>
                  <th>軍委存活</th>
                  <th>平衡診斷</th>
                  <th>現場實測</th>
                </tr>
              </thead>
              <tbody>${tableRowsHtml}</tbody>
            </table>
          </div>
          <p style="font-size:11.5px;color:#625240;margin-top:6px;">
            ※ 現場模擬完全在您本機瀏覽器內沙盒執行，不會影響目前正在進行的戰局；您也可以切換「🧠 智慧核心」開啟樹搜索與語言模型總參謀進行深度對弈。
          </p>
        </div>
      `,
        "user"
      );

      $("mClose").onclick = closeModal;
      const runOneAndRefresh = (scNum, nGames) => {
        renderLab(`⏳ 正在現場推演劇本 ${String(scNum).padStart(2, "0")} 共 ${nGames} 場完整對局…`);
        setTimeout(() => {
          const res = CMD.runScenarioBatchBenchmark(ENG, scNum, nGames);
          if (!UI.balanceData) UI.balanceData = { scenarios: [] };
          const idx = UI.balanceData.scenarios.findIndex((x) => x.scenarioNum === scNum);
          if (idx >= 0) UI.balanceData.scenarios[idx] = res;
          else UI.balanceData.scenarios.push(res);
          UI.balanceData.scenarios.sort((a, b) => a.scenarioNum - b.scenarioNum);
          renderLab(`✓ 劇本 ${String(scNum).padStart(2, "0")} 現場 ${nGames} 局模擬完成（耗時 ${res.ms} 毫秒，平均紅方淨分 ${res.meanNet >= 0 ? "＋" : ""}${res.meanNet} 分）！`);
        }, 25);
      };

      $("btnBenchCur30").onclick = () => runOneAndRefresh(curSc, 30);
      $("btnBenchCur100").onclick = () => runOneAndRefresh(curSc, 100);
      $("btnBenchAll20").onclick = () => {
        renderLab("⏳ 正在對全部 12 個劇本各推演 20 局（共 240 場完整對局）…");
        setTimeout(() => {
          const t0 = Date.now();
          const fresh = [];
          for (let s = 1; s <= 12; s++) {
            fresh.push(CMD.runScenarioBatchBenchmark(ENG, s, 20));
          }
          UI.balanceData = { scenarios: fresh };
          renderLab(`✓ 全 12 劇本 240 場現場推演完畢（總耗時 ${((Date.now() - t0) / 1000).toFixed(2)} 秒）！`);
        }, 30);
      };
      $("modalCard").querySelectorAll("[data-bench-sc]").forEach((b) => {
        b.onclick = () => runOneAndRefresh(Number(b.getAttribute("data-bench-sc")), 30);
      });
    };

    if (!UI.balanceData && typeof fetch === "function") {
      renderLab("正在讀取 1,200 局基準平衡報告…");
      fetch("balance_baseline.json?v=5.3")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.scenarios)) {
            UI.balanceData = data;
            renderLab(`已載入預先推演之 ${data.totalGames || 1200} 局基準報告（點擊右側按鈕可隨時現場重跑）！`);
          } else {
            renderLab("點擊上方按鈕立即開始本機自我對弈模擬！");
          }
        })
        .catch(() => renderLab("離線環境可直接點擊上方按鈕進行本機自我對弈模擬！"));
    } else {
      renderLab();
    }
  }

  function renderTopBar(st) {
    const sc = st.scenario;
    $("topScenarioTitle").textContent = isMobileViewport()
      ? `#${String(sc.num).padStart(2, "0")} ${sc.title.split("：")[0]} ▾`
      : `劇本 ${String(sc.num).padStart(2, "0")}（${sc.code}）：${sc.title}（點擊切換）`;

    const initPill = $("initPill");
    initPill.className = `track-pill ${st.initiative === "red" ? "init-red" : "init-kmt"}`;
    $("initValue").textContent = st.initiative === "red" ? "紅方" : "國方";

    $("tallyValue").textContent = st.tally > 0 ? `+${st.tally}` : "0";
    $("zhaxiValue").textContent = st.zhaxiDone ? "已整編 (輕裝)" : "未整編 (大搬家2移動力)";

    const wp = $("weatherPill");
    if (wp) {
      const fog = Boolean(st.weather && st.weather.airGrounded);
      const flood = Boolean(st.weather && st.weather.riverFlood);
      if (fog || flood) {
        wp.classList.remove("hidden");
        wp.className = `track-pill weather-pill ${fog ? "is-fog" : "is-flood"}`;
        $("weatherValue").textContent = fog && flood ? "濃霧停飛・山洪" : fog ? "🌧 濃霧停飛" : "🌊 山洪－1";
      } else {
        wp.classList.add("hidden");
      }
    }

    const score = ENG.computeScenarioScore();
    $("vpValue").textContent = `${score.total > 0 ? "+" : ""}${score.total} 分`;
    if ($("btnToggleMode")) {
      $("btnToggleMode").textContent = formatPlayModeLabel(st, true);
    }
    if ($("btnOpenAiConfig") && window.ChishuiCommander) {
      const c = window.ChishuiCommander.getConfig();
      const s = (t) => (t === "hybrid" ? "核" : t === "mcts" ? "樹" : "規");
      const shortTag = c.redTier !== c.kmtTier ? `紅${s(c.redTier)}/國${s(c.kmtTier)}` : c.redTier === "hybrid" ? "雙核" : c.redTier === "mcts" ? "雙樹" : "規則";
      $("btnOpenAiConfig").textContent = `🧠 智慧核心(${shortTag})`;
    }
  }

  function renderAll() {
    const st = ENG.state;
    if (!st) return;
    renderTopBar(st);
    renderMobileTfChip(st);
    renderTaskForceList(st);
    renderBoardSvg(st);
    renderHexInspector(st);
    renderSpectatorHud(st);
    renderActionDock(st);
    renderBattleLog(st);

    if (!ENG.isAutoMode() && (st.battle || st.pendingInitiative)) {
      renderBattleOrInitiativeModal(st);
    } else if (UI.modalKind === "battle" || UI.modalKind === "initiative") {
      closeModal();
    }

    if (window.ChishuiTutorial) {
      window.ChishuiTutorial.sync();
    }
  }

  function selectTFUI(tfId, focus = true) {
    const tf = ENG.getTF(tfId);
    if (!tf) return;
    UI.selectedTfId = tf.id;
    if (tf.hexes.length > 0) {
      UI.selectedHexId = tf.hexes[tf.hexes.length - 1];
      if (focus) focusHex(UI.selectedHexId);
    }
    renderAll();
  }

  window.ChishuiUI = {
    getState: () => UI,
    selectTF: selectTFUI,
    setMobileDrawer,
    loadScenario: (num, mode = null, side = null) => loadScenarioUI(num, mode, side),
    openLobby: (isInitial = false) => openHomeLobby(isInitial),
    closeLobby: () => closeHomeLobby(),
    openDebrief: () => openDebriefModal(),
    openBriefing: () => openBriefingModal(),
    openAiConfig: () => openAiConfigModal(),
    openBalanceLab: () => openBalanceLabModal(),
    stepAuto: stepSpectatorOrFastOnce,
    runInstantFastMatch,
    focusHex,
    renderAll,
    computeBoardPieceLayout,
    obbOverlap,
    obbCircleOverlap,
  };

  function loadScenarioUI(num, modeOverride = null, sideOverride = null) {
    stopAiAuto();
    stopSpectatorPlay();
    UI.hasStartedMatch = true;
    closeHomeLobby();
    UI.actionMode = null;
    UI.relocateScoutFromHex = null;
    UI.battleManeuverDraft = null;
    UI.lastFastSummary = null;
    UI.specCollapsed = false;
    if (UI.modalKind === "battle" || UI.modalKind === "initiative") {
      closeModal();
    }
    const mode = modeOverride || (ENG.state ? ENG.state.mode : "solitaire");
    const st = ENG.startScenario(num, mode, sideOverride);
    UI.seenLogSeq = st.logSeq;
    const ctrlSide = st.mode === "hotseat" ? st.initiative : st.playerSide;
    const firstTF = st.tfs.find((t) => !t.offmap && t.side === ctrlSide) || st.tfs.find((t) => !t.offmap);
    UI.selectedTfId = firstTF ? firstTF.id : null;
    UI.selectedHexId = st.scenario.structured.focusHex || (firstTF && firstTF.hexes[0]) || "1708";
    hideBanner();
    setMobileDrawer("map");
    renderAll();
    setTimeout(() => focusHex(UI.selectedHexId), 40);
  }

  // Bootstrap!
  window.addEventListener("DOMContentLoaded", () => {
    initViewportEvents();
    ENG.onChange(() => renderAll());

    $("brandSealBtn").onclick = openScenarioModal;
    $("topScenarioTitle").onclick = openScenarioModal;
    if ($("btnStartTutorial")) {
      $("btnStartTutorial").onclick = () => {
        if (window.ChishuiTutorial) window.ChishuiTutorial.start();
      };
    }
    if ($("btnMobileTutorial")) {
      $("btnMobileTutorial").onclick = () => {
        setMobileDrawer("map");
        if (window.ChishuiTutorial) window.ChishuiTutorial.start();
      };
    }
    if ($("btnMobileAiCore")) {
      $("btnMobileAiCore").onclick = () => {
        setMobileDrawer("map");
        openAiConfigModal();
      };
    }
    if ($("btnMobileBalance")) {
      $("btnMobileBalance").onclick = () => {
        setMobileDrawer("map");
        openBalanceLabModal();
      };
    }
    if ($("btnOpenScenarios")) $("btnOpenScenarios").onclick = openScenarioModal;
    if ($("btnOpenBriefing")) $("btnOpenBriefing").onclick = openBriefingModal;
    if ($("btnOpenRules")) $("btnOpenRules").onclick = openRulesModal;
    if ($("btnOpenAiConfig")) $("btnOpenAiConfig").onclick = openAiConfigModal;
    if ($("btnOpenBalanceLab")) $("btnOpenBalanceLab").onclick = openBalanceLabModal;
    if ($("btnDebrief")) $("btnDebrief").onclick = openDebriefModal;
    $("vpPill").onclick = openDebriefModal;
    $("tallyPill").onclick = openRulesModal;

    if ($("btnToggleMode")) {
      $("btnToggleMode").onclick = () => cyclePlayMode();
    }
    $("btnRestartScenario").onclick = () => {
      if (ENG.state) {
        if (ENG.state.scenarioNum === 0 && window.ChishuiTutorial) window.ChishuiTutorial.start();
        else loadScenarioUI(ENG.state.scenarioNum, ENG.state.mode, ENG.state.playerSide);
      }
    };

    const tabBar = $("mobileTabBar");
    if (tabBar) {
      tabBar.querySelectorAll(".m-tab").forEach((btn) => {
        btn.onclick = () => setMobileDrawer(btn.getAttribute("data-tab"));
      });
    }
    $("drawerBackdrop").onclick = () => setMobileDrawer("map");
    document.querySelectorAll("[data-close-drawer]").forEach((btn) => {
      btn.onclick = () => setMobileDrawer("map");
    });

    window.addEventListener("resize", () => {
      if (!isMobileViewport()) {
        $("leftDrawer").classList.remove("drawer-open");
        $("rightDrawer").classList.remove("drawer-open");
        $("hexPaneWrap").classList.remove("hidden");
        $("logPaneWrap").classList.remove("hidden");
        $("drawerBackdrop").classList.add("hidden");
      } else {
        setMobileDrawer(UI.mobileTab);
      }
      renderAll();
    });

    const params = new URLSearchParams(window.location.search || "");
    const urlMode = ["solitaire", "hotseat", "spectator", "fast"].includes(params.get("mode")) ? params.get("mode") : null;
    const urlSide = ["red", "kmt"].includes(params.get("side")) ? params.get("side") : null;
    if (params.get("tutorial") === "1" || params.get("sc") === "0") {
      if (window.ChishuiTutorial) window.ChishuiTutorial.start();
      else loadScenarioUI(0);
    } else if (params.has("sc") && !Number.isNaN(Number(params.get("sc")))) {
      loadScenarioUI(Number(params.get("sc")), urlMode, urlSide);
    } else {
      if (urlMode) UI.lobbyMode = urlMode;
      if (urlSide) UI.lobbySide = urlSide;
      openHomeLobby(true);
    }
  });
})();
