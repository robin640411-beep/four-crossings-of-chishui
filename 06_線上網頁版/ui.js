// -*- coding: utf-8 -*-
/**
 * 《四渡赤水》復古戰棋互動介面與 1:1 SVG 實體木條／收束點圓柱渲染器 (ui.js v2.5)
 */
(function () {
  "use strict";

  const DATA = window.GAME_DATA;
  const HEXES = DATA.hexes;
  const FERRIES = DATA.ferries;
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
    actionMode: null, // null | 'march' | 'sweep' | 'engage' | 'signals' | 'air' | 'guerrilla' | 'reorg'
    pendingRiverTargetHex: null,
    aiTimer: null,
    cam: { scale: 0.24, x: 40, y: 20, dragging: false, startX: 0, startY: 0, moved: false },
  };

  const $ = (id) => document.getElementById(id);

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

  // =====================================================================
  // CAMERA PAN & ZOOM
  // =====================================================================
  function applyCamera() {
    const stage = $("mapStage");
    stage.style.transform = `translate(${UI.cam.x}px, ${UI.cam.y}px) scale(${UI.cam.scale})`;
  }

  function focusHex(hexId, targetScale = 0.42) {
    const h = HEXES[hexId];
    if (!h) return;
    const vp = $("mapViewport").getBoundingClientRect();
    UI.cam.scale = targetScale;
    UI.cam.x = vp.width / 2 - h.x * UI.cam.scale;
    UI.cam.y = vp.height / 2 - h.y * UI.cam.scale;
    applyCamera();
  }

  function fitFullMap() {
    const vp = $("mapViewport").getBoundingClientRect();
    const s = Math.min(vp.width / DATA.meta.canvasW, vp.height / DATA.meta.canvasH) * 0.97;
    UI.cam.scale = s;
    UI.cam.x = (vp.width - DATA.meta.canvasW * s) / 2;
    UI.cam.y = (vp.height - DATA.meta.canvasH * s) / 2;
    applyCamera();
  }

  function initViewportEvents() {
    const vp = $("mapViewport");
    vp.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      UI.cam.dragging = true;
      UI.cam.moved = false;
      UI.cam.startX = e.clientX - UI.cam.x;
      UI.cam.startY = e.clientY - UI.cam.y;
      vp.classList.add("dragging");
    });
    window.addEventListener("mousemove", (e) => {
      if (!UI.cam.dragging) return;
      const nx = e.clientX - UI.cam.startX;
      const ny = e.clientY - UI.cam.startY;
      if (Math.hypot(nx - UI.cam.x, ny - UI.cam.y) > 4) UI.cam.moved = true;
      UI.cam.x = nx;
      UI.cam.y = ny;
      applyCamera();
    });
    window.addEventListener("mouseup", () => {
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
        const nextS = Math.max(0.09, Math.min(1.15, UI.cam.scale * factor));
        UI.cam.scale = nextS;
        UI.cam.x = mx - wx * nextS;
        UI.cam.y = my - wy * nextS;
        applyCamera();
      },
      { passive: false }
    );

    $("btnZoomIn").onclick = () => {
      const vpR = vp.getBoundingClientRect();
      const wx = (vpR.width / 2 - UI.cam.x) / UI.cam.scale;
      const wy = (vpR.height / 2 - UI.cam.y) / UI.cam.scale;
      UI.cam.scale = Math.min(1.15, UI.cam.scale * 1.22);
      UI.cam.x = vpR.width / 2 - wx * UI.cam.scale;
      UI.cam.y = vpR.height / 2 - wy * UI.cam.scale;
      applyCamera();
    };
    $("btnZoomOut").onclick = () => {
      const vpR = vp.getBoundingClientRect();
      const wx = (vpR.width / 2 - UI.cam.x) / UI.cam.scale;
      const wy = (vpR.height / 2 - UI.cam.y) / UI.cam.scale;
      UI.cam.scale = Math.max(0.09, UI.cam.scale * 0.82);
      UI.cam.x = vpR.width / 2 - wx * UI.cam.scale;
      UI.cam.y = vpR.height / 2 - wy * UI.cam.scale;
      applyCamera();
    };
    $("btnZoomFull").onclick = fitFullMap;
    $("btnZoomFocus").onclick = () => {
      const st = ENG.state;
      const tf = ENG.getTF(UI.selectedTfId);
      const hid = (tf && tf.hexes[tf.hexes.length - 1]) || UI.selectedHexId || st.scenario.structured.focusHex;
      focusHex(hid, 0.44);
    };
  }

  // =====================================================================
  // 1:1 SVG BOARD RENDERER (WOODEN STICKS, CYLINDERS & MARKERS)
  // =====================================================================
  function renderBoardSvg(st) {
    const svg = $("boardSvg");
    svg.innerHTML = "";
    const R = DATA.meta.rPx;

    const gMarkers = svgEl("g");
    const gTrails = svgEl("g");
    const gPieces = svgEl("g");
    const gHighlights = svgEl("g");
    const gHits = svgEl("g");

    // 1. Ferry Markers (已奪渡船 BOATS / 已焚船斷橋 FORT)
    for (const ek of st.markers.boats) {
      const f = FERRIES[ek];
      if (!f) continue;
      const [mx, my] = f.mid;
      gMarkers.appendChild(
        svgEl("image", { href: "assets/markers/boats.png", x: mx - 68, y: my - 68, width: 136, height: 136 })
      );
    }
    for (const ek of [...st.markers.burnedFerries, ...st.markers.kmtFortFerries]) {
      const f = FERRIES[ek];
      if (!f) continue;
      const [mx, my] = f.mid;
      gMarkers.appendChild(
        svgEl("image", { href: "assets/markers/fort.png", x: mx - 60, y: my - 60, width: 120, height: 120 })
      );
      const xLine1 = svgEl("line", { x1: mx - 46, y1: my - 46, x2: mx + 46, y2: my + 46, stroke: "#e0241a", "stroke-width": 14 });
      const xLine2 = svgEl("line", { x1: mx + 46, y1: my - 46, x2: mx - 46, y2: my + 46, stroke: "#e0241a", "stroke-width": 14 });
      gMarkers.appendChild(xLine1);
      gMarkers.appendChild(xLine2);
    }

    // 2. Hex Markers (會合點 RV & 民團封鎖 Militia)
    for (const hid of st.markers.rv) {
      const h = HEXES[hid];
      if (!h) continue;
      gMarkers.appendChild(
        svgEl("image", { href: "assets/markers/rv.png", x: h.x - 135, y: h.y - 125, width: 124, height: 124 })
      );
    }
    for (const hid of st.markers.militia) {
      const h = HEXES[hid];
      if (!h) continue;
      gMarkers.appendChild(
        svgEl("image", { href: "assets/markers/militia.png", x: h.x + 16, y: h.y - 130, width: 120, height: 120 })
      );
    }

    // Track occupancy per hex so multiple sticks/cylinders offset cleanly without overlapping!
    const hexOccCount = {};
    const nextOffset = (hid) => {
      const idx = hexOccCount[hid] || 0;
      hexOccCount[hid] = idx + 1;
      const offsets = [
        [0, -10],
        [-48, 34],
        [48, 34],
        [-52, -46],
        [52, -46],
      ];
      return offsets[idx % offsets.length];
    };

    // 3. Render Every Active Task Force: 15-Stick Wooden Trajectories & Ø12mm Wooden Cylinders (收束點)
    const activeTFs = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.hexes.length > 0);
    for (const tf of activeTFs) {
      const stCol = STICK_STYLES[tf.stick] || STICK_STYLES.red;
      const isSel = tf.id === UI.selectedTfId;

      if (tf.hexes.length === 1) {
        // === Ø12mm WOODEN CYLINDER (收束點，算 0 段) ===
        const hid = tf.hexes[0];
        const h = HEXES[hid];
        const [ox, oy] = nextOffset(hid);
        const cx = h.x + ox;
        const cy = h.y + oy;
        const rCyl = 84; // prominent readable Ø12mm+ tabletop cylinder token

        const grp = svgEl("g", { class: "svg-piece", style: "cursor:pointer" });
        if (isSel) {
          grp.appendChild(
            svgEl("circle", { cx, cy, r: rCyl + 18, fill: "none", stroke: "#ffd24c", "stroke-width": 12, "stroke-dasharray": "20,10" })
          );
        }
        // Drop shadow + 3D cylinder side rim
        grp.appendChild(svgEl("circle", { cx: cx + 6, cy: cy + 12, r: rCyl, fill: "rgba(0,0,0,0.42)" }));
        grp.appendChild(svgEl("circle", { cx, cy: cy + 7, r: rCyl, fill: stCol.edge }));
        grp.appendChild(svgEl("circle", { cx, cy, r: rCyl, fill: stCol.fill, stroke: stCol.edge, "stroke-width": 7 }));
        grp.appendChild(svgEl("circle", { cx, cy, r: rCyl - 12, fill: "none", stroke: "#ebd096", "stroke-width": 4 }));

        // Portrait clip inside cylinder (or '?' if unidentified!)
        if (!tf.unidentified && tf.leaders.length > 0) {
          const clipId = `clip-${tf.id}-${hid}`;
          const clip = svgEl("clipPath", { id: clipId });
          clip.appendChild(svgEl("circle", { cx, cy: cy - 8, r: 52 }));
          grp.appendChild(clip);
          grp.appendChild(
            svgEl("image", {
              href: `assets/portraits/${encodeURIComponent(tf.leaders[0])}.webp`,
              x: cx - 52,
              y: cy - 64,
              width: 104,
              height: 122,
              "clip-path": `url(#${clipId})`,
              preserveAspectRatio: "xMidYMid slice",
            })
          );
        } else {
          const qTxt = svgEl("text", {
            x: cx,
            y: cy + 6,
            "text-anchor": "middle",
            fill: stCol.text,
            "font-size": 68,
            "font-weight": "900",
          });
          qTxt.textContent = "?";
          grp.appendChild(qTxt);
        }

        // Bottom TF ID & Cubes ribbon on cylinder
        grp.appendChild(
          svgEl("rect", {
            x: cx - 72,
            y: cy + 38,
            width: 144,
            height: 40,
            rx: 10,
            fill: "#221912",
            stroke: "#ebd096",
            "stroke-width": 3,
          })
        );
        const lbl = svgEl("text", {
          x: cx,
          y: cy + 65,
          "text-anchor": "middle",
          fill: "#fff7e4",
          "font-size": 25,
          "font-weight": "800",
        });
        lbl.textContent = tf.unidentified ? `${tf.id.replace("TF-", "")} 未辨` : `${tf.id.replace("TF-", "")}・${tf.cubes}塊`;
        grp.appendChild(lbl);

        // Status mini-icons on cylinder (接觸 / 假主力 / 大搬家 / 迴避)
        if (tf.contactHex === hid) {
          grp.appendChild(svgEl("image", { href: "assets/markers/contact.png", x: cx + 42, y: cy - 92, width: 72, height: 72 }));
        }
        if (tf.hasDecoy) {
          grp.appendChild(svgEl("image", { href: "assets/markers/decoy.png", x: cx - 114, y: cy - 92, width: 72, height: 72 }));
        }
        if (tf.hasBaggage) {
          grp.appendChild(svgEl("image", { href: "assets/markers/baggage.png", x: cx - 114, y: cy - 20, width: 70, height: 70 }));
        }
        grp.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onHexOrPieceClicked(hid, tf.id);
        });
        gPieces.appendChild(grp);
      } else {
        // === MULTI-HEX 25×5mm WOODEN STICK TRAJECTORY (2..15 根木條) ===
        // Connective trail spine so players can trace winding 15-stick paths effortlessly
        const pts = tf.hexes.map((hid) => `${HEXES[hid].x},${HEXES[hid].y}`).join(" ");
        gTrails.appendChild(
          svgEl("polyline", {
            points: pts,
            fill: "none",
            stroke: isSel ? "#ffd24c" : stCol.fill,
            "stroke-width": isSel ? 22 : 14,
            "stroke-dasharray": "26,18",
            "stroke-linecap": "round",
            opacity: isSel ? "0.9" : "0.62",
          })
        );

        // Draw 1 literal 1:1 25×5mm (288×58 px) beveled wooden stick inside EACH hex of tf.hexes!
        for (let i = 0; i < tf.hexes.length; i++) {
          const hid = tf.hexes[i];
          const h = HEXES[hid];
          const [ox, oy] = nextOffset(hid);
          const prevH = HEXES[tf.hexes[Math.max(0, i - 1)]];
          const nextH = HEXES[tf.hexes[Math.min(tf.hexes.length - 1, i + 1)]];
          const angDeg = (Math.atan2(nextH.y - prevH.y, nextH.x - prevH.x) * 180) / Math.PI;

          const sx = h.x + ox;
          const sy = h.y + oy;
          const sw = 286;
          const sh = 58;
          const isHead = i === tf.hexes.length - 1;
          const isTail = i === 0;

          const sGrp = svgEl("g", {
            transform: `translate(${sx.toFixed(1)}, ${sy.toFixed(1)}) rotate(${angDeg.toFixed(1)})`,
            style: "cursor:pointer",
          });
          if (isSel) {
            sGrp.appendChild(
              svgEl("rect", {
                x: -sw / 2 - 8,
                y: -sh / 2 - 8,
                width: sw + 16,
                height: sh + 16,
                rx: 10,
                fill: "none",
                stroke: "#ffd24c",
                "stroke-width": 7,
              })
            );
          }
          // Drop shadow + wooden stick body + top bevel highlight
          sGrp.appendChild(svgEl("rect", { x: -sw / 2 + 5, y: -sh / 2 + 9, width: sw, height: sh, rx: 6, fill: "rgba(0,0,0,0.38)" }));
          sGrp.appendChild(
            svgEl("rect", { x: -sw / 2, y: -sh / 2, width: sw, height: sh, rx: 6, fill: stCol.fill, stroke: stCol.edge, "stroke-width": 5 })
          );
          sGrp.appendChild(svgEl("line", { x1: -sw / 2 + 6, y1: -sh / 2 + 7, x2: sw / 2 - 6, y2: -sh / 2 + 7, stroke: stCol.hi, "stroke-width": 5 }));

          // Direction chevron & stick index label (upright text or inline on stick)
          const stickLabel = svgEl("text", {
            x: 0,
            y: 10,
            "text-anchor": "middle",
            fill: stCol.text,
            "font-size": 26,
            "font-weight": "800",
          });
          const shortCode = tf.id.replace("TF-", "");
          stickLabel.textContent = isHead ? `${shortCode} ▶ 最新(#${i + 1})` : isTail ? `${shortCode} 尾(#1)` : `${shortCode} #${i + 1}`;
          sGrp.appendChild(stickLabel);

          sGrp.addEventListener("click", (ev) => {
            ev.stopPropagation();
            onHexOrPieceClicked(hid, tf.id);
          });
          gPieces.appendChild(sGrp);

          // Attach INTEL / CONTACT / Head Portrait badge right above the hex stick!
          if (tf.intelHexes.includes(hid)) {
            gPieces.appendChild(svgEl("image", { href: "assets/markers/intel.png", x: sx + 56, y: sy - 96, width: 84, height: 84 }));
          }
          if (tf.contactHex === hid) {
            gPieces.appendChild(svgEl("image", { href: "assets/markers/contact.png", x: sx - 134, y: sy - 96, width: 84, height: 84 }));
          }
          if (isHead && tf.hasDecoy) {
            gPieces.appendChild(svgEl("image", { href: "assets/markers/decoy.png", x: sx - 42, y: sy - 112, width: 84, height: 84 }));
          }
        }
      }
    }

    // 4. Interactive Hex Highlights (Selected Hex, Valid March Steps, Attack Targets)
    if (UI.selectedHexId && HEXES[UI.selectedHexId]) {
      const sh = HEXES[UI.selectedHexId];
      gHighlights.appendChild(svgEl("polygon", { points: hexVerticesStr(sh.x, sh.y, R - 6), class: "hex-selected" }));
    }

    if (st.marchDraft) {
      const tf = ENG.getTF(st.marchDraft.tfId);
      const curHex = tf.hexes[tf.hexes.length - 1];
      const hCur = HEXES[curHex];
      for (const nb of hCur.nb) {
        if (tf.hexes.length >= 2 && tf.hexes[tf.hexes.length - 2] === nb) continue;
        const leg = ENG.checkStepLegality(tf, curHex, nb);
        if (!leg.ok) continue;
        const nh = HEXES[nb];
        const cost = ENG.getStepCost(tf, curHex, nb, st.marchDraft.guideAvail && nh.lv > hCur.lv);
        const needRiver = Boolean(leg.ferry && st.marchDraft.mode !== "river");
        const canAfford = needRiver || st.marchDraft.mpLeft >= cost || (st.marchDraft.mode === "land" && st.marchDraft.stepsAdded === 0 && st.marchDraft.mpLeft >= 1 && !leg.ferry);
        if (!canAfford) continue;

        const poly = svgEl("polygon", {
          points: hexVerticesStr(nh.x, nh.y, R - 10),
          class: needRiver ? "hex-step-river" : "hex-step-valid",
        });
        poly.addEventListener("click", (ev) => {
          ev.stopPropagation();
          handleMarchStepClick(nb);
        });
        gHighlights.appendChild(poly);

        // Cost pill badge inside reachable neighbor hex
        const badgeTxt = needRiver ? `🎲跨河 ${leg.ferry.name}` : `-${cost} MP${nh.lv > hCur.lv ? "(上山)" : ""}`;
        gHighlights.appendChild(
          svgEl("rect", {
            x: nh.x - 105,
            y: nh.y - 30,
            width: 210,
            height: 52,
            rx: 14,
            fill: needRiver ? "#c45c0c" : "#1b6b33",
            stroke: "#fff6dc",
            "stroke-width": 4,
            "pointer-events": "none",
          })
        );
        const bt = svgEl("text", {
          x: nh.x,
          y: nh.y + 6,
          "text-anchor": "middle",
          fill: "#ffffff",
          "font-size": 28,
          "font-weight": "800",
          "pointer-events": "none",
        });
        bt.textContent = badgeTxt;
        gHighlights.appendChild(bt);
      }
    }

    // Highlight attackable enemy hexes when in sweep / engage / signals / air / guerrilla mode
    const targetCandidates = getActionCandidates(st);
    for (const cand of targetCandidates) {
      const ch = HEXES[cand.hexId];
      if (!ch) continue;
      const poly = svgEl("polygon", { points: hexVerticesStr(ch.x, ch.y, R - 10), class: "hex-target-attack" });
      poly.addEventListener("click", (ev) => {
        ev.stopPropagation();
        executeCandidateAction(cand);
      });
      gHighlights.appendChild(poly);
    }

    // 5. All 375 Invisible Clickable Hex Hit-Polygons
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
  // CANDIDATE TARGET FINDER FOR CONTEXTUAL ACTIONS
  // =====================================================================
  function getActionCandidates(st) {
    if (!UI.actionMode) return [];
    const side = st.initiative;
    const opp = side === "red" ? "kmt" : "red";
    const selTF = ENG.getTF(UI.selectedTfId);
    const list = [];

    if (UI.actionMode === "signals") {
      for (const e of st.tfs) {
        if (e.offmap || e.eliminated || e.completed || e.side !== opp) continue;
        for (const ih of e.intelHexes) {
          list.push({ mode: "signals", targetTf: e, hexId: ih, label: `情報鎖定 ${e.name} 於 ${ih}` });
        }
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
          if (!HEXES[h].fog && ENG.getAirSupportMod("kmt", h) > 0) {
            list.push({ mode: "air", targetTf: e, hexId: h });
          }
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
    if (cand.mode === "signals") ENG.actionSignals(cand.targetTf.id, cand.hexId);
    else if (cand.mode === "sweep") ENG.actionSweep(cand.activeTf.id, cand.targetTf.id, cand.hexId);
    else if (cand.mode === "engage") ENG.actionEngage(cand.activeTf.id, cand.targetTf.id, cand.hexId);
    else if (cand.mode === "air") ENG.actionAirStrike(cand.targetTf.id, cand.hexId);
    else if (cand.mode === "guerrilla") ENG.actionGuerrilla(cand.activeTf.id, cand.targetTf.id, cand.hexId, "ambush");
  }

  function handleMarchStepClick(toHex) {
    const res = ENG.stepMarch(toHex);
    if (res.needRiverRoll) {
      UI.pendingRiverTargetHex = toHex;
      renderAll();
      return;
    }
    UI.pendingRiverTargetHex = null;
    UI.selectedHexId = toHex;
    if (!res.ok && res.msg) showBanner(res.msg, true);
    else hideBanner();
  }

  function onHexOrPieceClicked(hexId, tfId) {
    const st = ENG.state;
    if (st.marchDraft) {
      handleMarchStepClick(hexId);
      return;
    }
    UI.selectedHexId = hexId;
    if (tfId) {
      UI.selectedTfId = tfId;
    } else {
      const myTF = st.tfs.find((t) => !t.offmap && !t.eliminated && !t.completed && t.side === st.initiative && t.hexes.includes(hexId));
      if (myTF) UI.selectedTfId = myTF.id;
    }
    renderAll();
  }

  // =====================================================================
  // LEFT SIDEBAR: TASK FORCE DISPLAY CARDS & LEADER SKILLS
  // =====================================================================
  function renderTaskForceList(st) {
    const box = $("tfDisplayList");
    box.innerHTML = "";

    const controlledSide = st.mode === "hotseat" ? st.initiative : st.playerSide;
    const otherSide = controlledSide === "red" ? "kmt" : "red";

    const buildSection = (side, title) => {
      const hdr = document.createElement("div");
      hdr.className = "side-section-lbl";
      hdr.innerHTML = `<span>${title}</span>`;
      box.appendChild(hdr);

      // HQ Leaders & Reinforcements bar for controlled side
      const hqL = st.hqLeaders[side] || [];
      if (hqL.length > 0 || (side === st.playerSide && st.reinforcements.length > 0)) {
        const hqCard = document.createElement("div");
        hqCard.className = "tf-card";
        hqCard.style.padding = "6px 8px";
        let html = `<div style="font-size:11.5px;font-weight:700;margin-bottom:4px;color:#5a4630;">總部督戰將領 ＆ 劇本增援：</div><div style="display:flex;flex-wrap:wrap;gap:5px;">`;
        for (const ln of hqL) {
          const uses = st.leaderUses[ln] || 0;
          const ld = LEADERS[ln];
          const canClick = side === controlledSide && st.initiative === side && uses > 0;
          html += `<button class="skill-btn" data-hq-skill="${ln}" ${canClick ? "" : "disabled"} title="${ld.desc}">★ ${ln}：${ld.skillName} (${uses})</button>`;
        }
        if (side === st.playerSide) {
          st.reinforcements.forEach((rf, idx) => {
            const canDep = st.initiative === side;
            html += `<button class="skill-btn" data-deploy-idx="${idx}" ${canDep ? "" : "disabled"}>＋調用：${rf.name} (-${rf.vpCost || 0}VP)</button>`;
          });
        }
        if (st.scenarioNum === 9 && side === "red" && !st.stats.burnedBaggage) {
          html += `<button class="skill-btn" id="btnBurnBaggage09" ${st.initiative === "red" ? "" : "disabled"}>🔥 火燒輜重輕裝 (-2VP)</button>`;
        }
        html += `</div>`;
        hqCard.innerHTML = html;
        box.appendChild(hqCard);
      }

      const list = st.tfs.filter((t) => t.side === side);
      for (const tf of list) {
        const card = document.createElement("div");
        card.className = `tf-card stick-${tf.stick} ${UI.selectedTfId === tf.id ? "selected" : ""}`;
        const sticks = ENG.getStickCount(tf);
        const isCylOnMap = !tf.offmap && !tf.eliminated && !tf.completed && tf.hexes.length === 1;
        const isCylParked = !tf.offmap && !tf.eliminated && !tf.completed && tf.hexes.length > 1;
        const locTxt = tf.eliminated
          ? "✖ 已潰散"
          : tf.completed
          ? "★ 已完成突圍"
          : tf.offmap
          ? "場外待命"
          : isCylOnMap
          ? `收束點圓柱 @ ${tf.hexes[0]}`
          : `木條 ${sticks}/15 根 (頭:${tf.hexes[tf.hexes.length - 1]})`;

        const portraitHtml =
          !tf.unidentified && tf.leaders.length > 0
            ? `<img src="assets/portraits/${encodeURIComponent(tf.leaders[0])}.webp" alt="${tf.leaders[0]}" />`
            : `<span class="unid-q">?</span>`;

        let cubesHtml = "";
        if (tf.unidentified) {
          cubesHtml = `<span style="font-size:11.5px;color:#6e5d49;font-weight:700;">迷霧未辨識（基礎 ${ENG.getLandMP(tf)} MP）</span>`;
        } else if (!tf.eliminated && !tf.completed) {
          for (let i = 0; i < tf.cubes; i++) cubesHtml += `<span class="cube-icon cube-${tf.stick}"></span>`;
          cubesHtml += `<span style="font-size:11.5px;font-weight:700;margin-left:3px;">${tf.cubes}塊</span>`;
        }

        const cylClass = isCylParked ? `cylinder-socket parked cyl-${tf.stick}` : "cylinder-socket";
        const cylHtml = isCylParked ? `<div>圓柱<br/>在座</div>` : isCylOnMap ? `<div>圓柱<br/>在圖</div>` : `<div>—</div>`;

        let tagsHtml = "";
        if (tf.hasBaggage) tagsHtml += `<span class="mini-tag tag-baggage">大搬家輜重</span>`;
        if (tf.hasDecoy) tagsHtml += `<span class="mini-tag tag-decoy">假主力空城計</span>`;
        if (tf.evasive > 0) tagsHtml += `<span class="mini-tag tag-evasive">迴避機動</span>`;
        if (tf.contactHex) tagsHtml += `<span class="mini-tag tag-contact">接觸@${tf.contactHex}</span>`;
        if (tf.intelHexes.length > 0) tagsHtml += `<span class="mini-tag tag-intel">情報×${tf.intelHexes.length}</span>`;

        // Leader skill buttons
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
            <span>${tf.id.replace("TF-", "")}｜${tf.name}</span>
            <span>${locTxt}</span>
          </div>
          <div class="tf-card-body">
            <div class="tf-portrait-box">${portraitHtml}</div>
            <div class="tf-info-col">
              <div class="tf-meta-row">
                <span>${tf.unidentified ? "未辨識指揮官" : tf.leaders.join("、") || "地方指揮官"}</span>
                ${!tf.eliminated && !tf.completed && !tf.offmap ? `<span class="mp-badge">陸地 ${ENG.getLandMP(tf)} MP</span>` : ""}
              </div>
              <div class="cubes-row">${cubesHtml}</div>
            </div>
            <div class="${cylClass}" title="收束點圓柱座：單格定位時木製圓柱放地圖上（0 段）；鋪設木條軌跡時圓柱收回此座">${cylHtml}</div>
          </div>
          ${tagsHtml ? `<div class="tf-tags-row">${tagsHtml}</div>` : ""}
        `;

        card.addEventListener("click", (e) => {
          if (e.target.tagName === "BUTTON") return;
          UI.selectedTfId = tf.id;
          if (tf.hexes.length > 0) {
            UI.selectedHexId = tf.hexes[tf.hexes.length - 1];
            focusHex(UI.selectedHexId, Math.max(UI.cam.scale, 0.36));
          }
          renderAll();
        });
        box.appendChild(card);
      }
    };

    buildSection(controlledSide, controlledSide === "red" ? "★ 我方操控：紅軍縱隊（紅正規／黑游擊）" : "★ 我方操控：國方追剿軍（藍中央／白軍閥）");
    buildSection(otherSide, otherSide === "red" ? "敵方：紅軍縱隊" : "敵方：國軍追剿縱隊（藍中央／白軍閥）");

    // Wire skill & reinforcement buttons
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
      };
    });
    const burnBtn = $("btnBurnBaggage09");
    if (burnBtn) burnBtn.onclick = () => ENG.actionBurnBaggageSc09();
  }

  function triggerSkillUI(leaderName) {
    if (leaderName === "毛澤東") {
      const add = confirm("發動毛澤東【四渡奇謀】（預擲 2d6 調整航跡總數）：\n按「確定」為【增加航跡】（躲避敵軍搜索/空襲）；\n按「取消」為【減少航跡】（主動伏擊鎖定敵軍）！");
      ENG.activateLeaderSkill("毛澤東", { sign: add ? "plus" : "minus" });
      return;
    }
    const res = ENG.activateLeaderSkill(leaderName);
    if (!res.ok && res.msg) showBanner(res.msg, true);
  }

  // =====================================================================
  // BOTTOM ACTION DOCK (九大行動選單 / 行軍佈勢控制列 / AI 控制列)
  // =====================================================================
  function renderActionDock(st) {
    const dock = $("actionDock");
    dock.innerHTML = "";

    if (st.ended) {
      dock.innerHTML = `
        <span style="color:#ffd884;font-weight:800;font-size:14px;">🏁 劇本已結束：${st.endReason}</span>
        <button class="btn-brass" id="btnShowEndDebrief">查閱《戰後簡報表》與歷史結局</button>
        <button class="btn-outline" id="btnPickAnotherSc">挑戰其他劇本</button>
      `;
      $("btnShowEndDebrief").onclick = () => openDebriefModal();
      $("btnPickAnotherSc").onclick = () => openScenarioModal();
      return;
    }

    // 1. Solitaire AI Turn Bar
    if (st.mode === "solitaire" && st.initiative === st.enemySide && !st.pendingInitiative && !st.battle) {
      const oppLbl = st.enemySide === "red" ? "紅方虛擬對手" : "國方虛擬對手";
      dock.innerHTML = `
        <span style="color:#ebd096;font-weight:700;font-size:13.5px;">⚙ 當前為【${oppLbl}】主動權回合（查劇本專屬 1d6 行動表）：</span>
        <button class="btn-brass" id="btnAiStep">▶ 執行 AI 下一步</button>
        <button class="btn-crimson" id="btnAiAuto">${UI.aiTimer ? "⏸ 暫停自動執行" : "⏩ 自動執行至我方回合"}</button>
      `;
      $("btnAiStep").onclick = () => ENG.runAITurnStep();
      $("btnAiAuto").onclick = () => toggleAiAuto();
      return;
    }

    stopAiAuto();

    // 2. Active Trajectory Laying Draft Bar (行軍佈勢進行中)
    if (st.marchDraft) {
      const tf = ENG.getTF(st.marchDraft.tfId);
      let riverPromptHtml = "";
      if (UI.pendingRiverTargetHex) {
        const curHex = tf.hexes[tf.hexes.length - 1];
        const f = FERRIES[ [curHex, UI.pendingRiverTargetHex].sort().join("-") ];
        const canLin = tf.leaders.includes("林彪") && st.leaderUses["林彪"] > 0;
        const canZhu = ENG.canUseSkill(tf.side, "朱德");
        riverPromptHtml = `
          <button class="btn-crimson" id="btnRollRiver">🎲 擲渡河骰跨過【${f ? f.name : "渡口"}】(1d6)</button>
          ${canLin ? `<button class="btn-brass" id="btnLinRiver">★ 林彪特技：免擲直取 6 MP</button>` : ""}
          ${canZhu ? `<button class="btn-brass" id="btnZhuRiver">★ 朱德特技：渡河骰改為 6</button>` : ""}
        `;
      }
      dock.innerHTML = `
        <span style="color:#fff5dc;font-size:13.5px;font-weight:700;">
          【行軍佈勢】${tf.name}｜木條：<b>${ENG.getStickCount(tf)} / 15</b>｜剩餘移動力：<b style="color:#6df08c;font-size:16px;">${
        st.marchDraft.mpLeft
      } MP</b>（點擊地圖綠色/橘色相鄰格鋪設木條）
        </span>
        ${riverPromptHtml}
        <button class="btn-brass" id="btnCommitMarch">✓ 確認完成鋪設</button>
        <button class="btn-outline" id="btnCancelMarch">✕ 取消復原</button>
      `;
      $("btnCommitMarch").onclick = () => {
        UI.pendingRiverTargetHex = null;
        UI.actionMode = null;
        const r = ENG.commitMarch();
        if (!r.ok && r.msg) showBanner(r.msg, true);
        else hideBanner();
      };
      $("btnCancelMarch").onclick = () => {
        UI.pendingRiverTargetHex = null;
        UI.actionMode = null;
        ENG.cancelMarch();
        hideBanner();
      };
      if ($("btnRollRiver")) {
        $("btnRollRiver").onclick = () => {
          const toH = UI.pendingRiverTargetHex;
          UI.pendingRiverTargetHex = null;
          ENG.rollRiverForDraft(false, false);
          if (toH) ENG.stepMarch(toH);
        };
      }
      if ($("btnLinRiver")) {
        $("btnLinRiver").onclick = () => {
          const toH = UI.pendingRiverTargetHex;
          UI.pendingRiverTargetHex = null;
          ENG.rollRiverForDraft(true, false);
          if (toH) ENG.stepMarch(toH);
        };
      }
      if ($("btnZhuRiver")) {
        $("btnZhuRiver").onclick = () => {
          const toH = UI.pendingRiverTargetHex;
          UI.pendingRiverTargetHex = null;
          ENG.rollRiverForDraft(false, true);
          if (toH) ENG.stepMarch(toH);
        };
      }
      return;
    }

    // 3. Standard 9-Action Menu for Active Side!
    const side = st.initiative;
    const opp = side === "red" ? "kmt" : "red";
    let selTF = ENG.getTF(UI.selectedTfId);
    if (!selTF || selTF.side !== side || selTF.offmap || selTF.eliminated || selTF.completed) {
      selTF = st.tfs.find((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side) || null;
      if (selTF) UI.selectedTfId = selTF.id;
    }

    const canMarch = Boolean(selTF && selTF.hexes.length < 15);
    const canPass = Boolean(selTF && selTF.hexes.length > 1);
    const anyTrajToPass = st.tfs.some((t) => !t.offmap && !t.eliminated && !t.completed && t.side === side && t.hexes.length > 1);
    const canReorg = Boolean(selTF && ENG.isStation(selTF));
    const hasSignals = st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === opp && e.intelHexes.length > 0);
    const hasSweep = Boolean(
      selTF &&
        selTF.hexes.some((h) => st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === opp && !ENG.isStation(e) && e.hexes.includes(h)))
    );
    const hasEngage = Boolean(
      selTF &&
        selTF.hexes.some((h) => st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === opp && ENG.isStation(e) && e.hexes[0] === h))
    );
    const hasAir =
      side === "kmt" &&
      st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === "red" && e.hexes.some((h) => !HEXES[h].fog && ENG.getAirSupportMod("kmt", h) > 0));
    const hasGuerrilla = Boolean(
      selTF &&
        selTF.stick === "black" &&
        selTF.hexes.some((h) => st.tfs.some((e) => !e.offmap && !e.eliminated && e.side === opp && e.hexes.includes(h)))
    );
    const brkHexes = st.scenario.structured.breakoutHexes || [];
    const canBreakout = Boolean(
      selTF &&
        side === "red" &&
        ENG.getStickCount(selTF) <= 6 &&
        selTF.intelHexes.length === 0 &&
        brkHexes.includes(selTF.hexes[selTF.hexes.length - 1])
    );

    const actions = [
      {
        id: "march",
        name: "1. 行軍佈勢",
        sub: selTF ? `鋪木條(${ENG.getLandMP(selTF)}MP)` : "選中縱隊",
        enabled: canMarch,
        tip: "同岸使用陸地公式 MP 鋪設木條（上限 15 根）；跨越渡口時自動擲 1d6 渡河骰，結尾保留主動權。",
        fn: () => {
          UI.actionMode = null;
          const r = ENG.beginMarch(selTF.id);
          if (!r.ok) showBanner(r.msg, true);
        },
      },
      {
        id: "pass",
        name: "2. 休整收攏",
        sub: canPass ? (ENG.isRiverSpanning(selTF) ? "跨河擲1d6收尾" : "收尾釋放木條") : anyTrajToPass ? "請選軌跡縱隊" : "直接移交主動權",
        enabled: true,
        tip: "收回舊端木條（若橫跨河流則擲 1d6 取消舊岸木條；剩 1 格轉回圓柱），隨後移交主動權。",
        fn: () => {
          UI.actionMode = null;
          if (canPass) ENG.actionPass(selTF.id);
          else if (!anyTrajToPass) ENG.actionDirectHandover();
          else showBanner("請先在左側點選一支有 2 根以上木條的己方縱隊進行休整收攏！", true);
        },
      },
      {
        id: "reorg",
        name: "3. 整編／會合",
        sub: "奪船/扎西/會合點",
        enabled: canReorg,
        tip: "僅限收束點（圓柱）：可執行★渡口奪船(2d6≥6)、扎西整編(1206)、啟動會合點、毀船封渡或同格調撥 10mm 木塊！",
        fn: () => openReorgModal(selTF),
      },
      {
        id: "signals",
        name: "4. 情報鎖定",
        sub: "強轉敵為圓柱",
        enabled: hasSignals,
        tip: "點選任一附有「情報」標記的敵方軌跡格，令敵整條木條強制收攏為該格收束點（圓柱），結尾奪取主動權。",
        fn: () => toggleTargetMode("signals", "請點擊地圖上閃爍紅框之敵方「情報」軌跡格進行情報鎖定！"),
      },
      {
        id: "sweep",
        name: "5. 搜索包抄",
        sub: "打同格敵木條",
        enabled: hasSweep,
        tip: "主動縱隊攻擊同格敵方木條軌跡（查搜索包抄表，可半渡截擊舊岸尾巴！）。",
        fn: () => toggleTargetMode("sweep", "請點擊地圖上紅框目標格對敵方木條軌跡發動【搜索包抄】！"),
      },
      {
        id: "engage",
        name: "6. 圍殲伏擊",
        sub: "打同格敵圓柱",
        enabled: hasEngage,
        tip: "主動縱隊攻擊同格敵方收束點（圓柱），查圍殲伏擊表進入三區山地野戰板！",
        fn: () => toggleTargetMode("engage", "請點擊地圖上紅框目標格對敵方收束點（圓柱）發動【圍殲伏擊】！"),
      },
      {
        id: "air",
        name: "7. 空襲轟炸",
        sub: "基地≤2格禁山霧",
        enabled: hasAir,
        tip: "國軍專用：航空基地（1602/1610/0515/2508）對 2 格內非永久山霧（<5級）之紅軍轟炸削減木塊！",
        fn: () => toggleTargetMode("air", "請點擊紅框紅軍格子發動【空襲轟炸】！"),
      },
      {
        id: "guerrilla",
        name: "8. 游擊伏擊",
        sub: "黑木條高山+2",
        enabled: hasGuerrilla,
        tip: "黑木條游擊隊對同格敵軍發動游擊伏擊（≥4級高山+2，攻擊後游擊隊留場不移除！）。",
        fn: () => toggleTargetMode("guerrilla", "請點擊紅框同格敵軍發動【游擊伏擊】！"),
      },
      {
        id: "breakout",
        name: "9. 戰略突圍",
        sub: "≤6木條無情報",
        enabled: canBreakout,
        tip: `位於本劇本突圍／會師目標（${brkHexes.join("/")}），木條 ≤ 6 根且無情報標記時完成突圍！`,
        fn: () => {
          const r = ENG.actionBreakout(selTF.id);
          if (!r.ok) showBanner(r.msg, true);
        },
      },
    ];

    for (const a of actions) {
      const b = document.createElement("button");
      b.className = `act-btn ${UI.actionMode === a.id ? "active-mode" : ""}`;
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
      hideBanner();
    } else {
      UI.actionMode = mode;
      const cands = getActionCandidates(ENG.state);
      if (cands.length === 1) {
        executeCandidateAction(cands[0]);
        return;
      }
      showBanner(msg, false);
    }
    renderAll();
  }

  function toggleAiAuto() {
    if (UI.aiTimer) {
      stopAiAuto();
      renderActionDock(ENG.state);
      return;
    }
    UI.aiTimer = setInterval(() => {
      const st = ENG.state;
      if (!st || st.ended || st.battle || st.pendingInitiative || st.initiative !== st.enemySide) {
        stopAiAuto();
        renderAll();
        return;
      }
      ENG.runAITurnStep();
    }, 750);
    renderActionDock(ENG.state);
  }

  function stopAiAuto() {
    if (UI.aiTimer) {
      clearInterval(UI.aiTimer);
      UI.aiTimer = null;
    }
  }

  // =====================================================================
  // RIGHT SIDEBAR: HEX INSPECTOR & BATTLE LOG
  // =====================================================================
  function renderHexInspector(st) {
    const box = $("hexInspector");
    const h = HEXES[UI.selectedHexId];
    if (!h) {
      box.innerHTML = `<div style="color:#776855;">點擊地圖任意六角格查看高程、渡口與駐軍詳情。</div>`;
      return;
    }
    const lvSpec = DATA.meta.elevationLevels[h.lv];
    const adjFerries = Object.values(FERRIES).filter((f) => f.pair.includes(h.id));
    const tfsHere = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.hexes.includes(h.id));

    let html = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
        <strong style="font-size:15px;color:#8c1d15;">${h.id} ${h.name || "山地野格"}</strong>
        <span style="background:#35291e;color:#ebd096;padding:1px 7px;border-radius:4px;font-size:11.5px;">${h.prov}省｜${lvSpec.label} (${h.elev}m)</span>
      </div>
      <div style="font-size:12px;color:#5a4a38;margin-bottom:6px;">
        ▪ 地形效果：${h.lv === 0 ? "<b>0級淺綠盆地（國軍空襲/搜索 +1）</b>" : h.fog ? "<b>≥5級永久山霧（禁空襲、迴避加倍 -2/+2、野戰 2 輪）</b>" : "標準山地（無公路上山 2 MP，平地/下山/公路 1 MP）"}
        ${h.pass ? "<br/>▪ <b>雄關隘口 )(</b>：山地野戰第 1 輪守方自動掩護 (-1)" : ""}
        ${h.air ? "<br/>▪ <b>航空基地 ✚</b>：國軍 2 格內常態空襲與空援" : ""}
        ${st.markers.rv.has(h.id) ? "<br/>▪ <b style='color:#286634;'>【會合點標記】</b>：我方以收束點（圓柱）停駐時可按「3.整編／會合」啟動！" : ""}
        ${st.markers.militia.has(h.id) ? "<br/>▪ <b style='color:#9c261c;'>【民團封鎖】</b>：紅軍進入掛情報，★渡口奪船檢定 -1" : ""}
      </div>
    `;

    if (adjFerries.length > 0) {
      html += `<div style="margin-bottom:6px;font-size:12px;"><b>鄰接渡口：</b>`;
      for (const f of adjFerries) {
        const hasBoat = st.markers.boats.has(f.key);
        const burned = st.markers.burnedFerries.has(f.key) || st.markers.kmtFortFerries.has(f.key);
        html += `<span style="display:inline-block;background:#e8dec8;padding:1px 6px;border-radius:4px;margin:2px;">${
          f.breakout ? "★" : ""
        }${f.name}(${f.river})${burned ? " [已斷絕]" : hasBoat ? " [已奪渡船]" : f.breakout ? " [封江無船]" : " [木橋通行]"}</span>`;
      }
      html += `</div>`;
    }

    if (tfsHere.length > 0) {
      html += `<div style="font-size:12px;"><b>格內縱隊：</b>`;
      for (const t of tfsHere) {
        const form = ENG.isStation(t) ? "收束點（圓柱）" : `軌跡木條 #${t.hexes.indexOf(h.id) + 1}/${t.hexes.length}`;
        html += `<div style="padding:3px 6px;margin-top:3px;background:#efe6d2;border-radius:4px;border-left:3px solid ${
          STICK_STYLES[t.stick].fill
        };"><b>${t.id.replace("TF-", "")} ${t.name}</b> — ${form}</div>`;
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
  }

  // =====================================================================
  // MODALS: 1) REORGANIZE  2) INITIATIVE & 3-ZONE BATTLE  3) 12 SCENARIOS  4) BRIEFING & DEBRIEF
  // =====================================================================
  function openModal(html) {
    $("modalCard").innerHTML = html;
    $("modalBackdrop").classList.remove("hidden");
  }

  function closeModal() {
    $("modalBackdrop").classList.add("hidden");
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

    let body = `<p style="margin-bottom:12px;">當前選中收束點（圓柱）：<b>${tf.name}</b>（位於 <b>${hid} ${HEXES[hid].name || ""}</b>，目前 <b>${tf.cubes}</b> 顆木塊 → 陸地 <b>${ENG.getLandMP(tf)} MP</b>）</p><div style="display:flex;flex-direction:column;gap:10px;">`;

    if (hasRV) {
      body += `<button class="btn-brass" id="mBtnRV" style="padding:10px;font-size:14px;">★ 啟動所在格【會合點】任務（宿營疑兵／打土豪籌糧／奪取糧彈庫）</button>`;
    }
    if (canZhaxi) {
      body += `<button class="btn-crimson" id="mBtnZhaxi" style="padding:10px;font-size:14px;">★ 執行【扎西整編（1206）】（永久移除大搬家輜重，全場紅木條 +1 MP！）</button>`;
    }
    for (const f of breakoutFerries) {
      if (tf.side === "red") {
        const hasChen = tf.leaders.includes("陳賡") && st.leaderUses["陳賡"] > 0;
        body += `<div style="display:flex;gap:8px;">
          <button class="btn-brass" data-seize-ek="${f.key}" style="flex:1;padding:10px;font-size:14px;">🚣 於 ★${f.name} 執行奪取渡船檢定 (2d6 ≥ 6)</button>
          ${hasChen ? `<button class="btn-crimson" data-chen-ek="${f.key}" style="padding:10px;font-size:14px;">★ 陳賡特技：自動奪船並清民團！</button>` : ""}
        </div>`;
      }
    }
    for (const f of jinshaBurnFerries) {
      body += `<button class="btn-crimson" id="mBtnKmtBurn" style="padding:10px;font-size:14px;">🔥 於 ${f.name} 執行「毀船封渡」（焚毀渡船 +1 VP，令紅軍須擲出 6 方可過江）</button>`;
    }
    if (coFriendly.length > 0) {
      body += `<div style="background:#ebe1cc;padding:10px;border-radius:8px;"><b>同格收束點兵力木塊分合調撥（減塊提速／合兵增火）：</b><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">`;
      for (const o of coFriendly) {
        body += `<button class="btn-outline" style="color:#221a13;background:#fff;" data-give-to="${o.id}">${tf.name} 撥 1 塊 ➔ ${o.name} (${o.cubes}塊)</button>`;
        body += `<button class="btn-outline" style="color:#221a13;background:#fff;" data-take-from="${o.id}">${o.name} (${o.cubes}塊) 撥 1 塊 ➔ ${tf.name}</button>`;
      }
      body += `</div></div>`;
    }
    if (!hasRV && !canZhaxi && breakoutFerries.length === 0 && jinshaBurnFerries.length === 0 && coFriendly.length === 0) {
      body += `<div style="padding:12px;background:#ebe1cc;border-radius:6px;">所在格目前無特殊整編項目（須同格有另一支友軍收束點圓柱方可轉移 10mm 兵力木塊，或抵達★長江／金沙江渡口奪船、會合點、1206 扎西執行整編）。</div>`;
    }
    body += `</div>`;

    openModal(`
      <div class="modal-hdr">
        <h2>整編分合／會合點／渡口奪船</h2>
        <button class="btn-outline" id="mClose">關閉</button>
      </div>
      <div class="modal-body">${body}</div>
    `);

    $("mClose").onclick = closeModal;
    if ($("mBtnRV")) {
      $("mBtnRV").onclick = () => {
        closeModal();
        ENG.actionTriggerRV(tf.id);
      };
    }
    if ($("mBtnZhaxi")) {
      $("mBtnZhaxi").onclick = () => {
        closeModal();
        ENG.actionZhaxiReorg(tf.id);
      };
    }
    if ($("mBtnKmtBurn")) {
      $("mBtnKmtBurn").onclick = () => {
        closeModal();
        ENG.actionKmtBurnBoatsSc11(tf.id);
      };
    }
    $("modalCard").querySelectorAll("[data-seize-ek]").forEach((b) => {
      b.onclick = () => {
        closeModal();
        ENG.actionSeizeBoats(tf.id, b.getAttribute("data-seize-ek"), false);
      };
    });
    $("modalCard").querySelectorAll("[data-chen-ek]").forEach((b) => {
      b.onclick = () => {
        closeModal();
        ENG.actionSeizeBoats(tf.id, b.getAttribute("data-chen-ek"), true);
      };
    });
    $("modalCard").querySelectorAll("[data-give-to]").forEach((b) => {
      b.onclick = () => {
        ENG.actionTransferCube(tf.id, b.getAttribute("data-give-to"));
        openReorgModal(tf);
      };
    });
    $("modalCard").querySelectorAll("[data-take-from]").forEach((b) => {
      b.onclick = () => {
        ENG.actionTransferCube(b.getAttribute("data-take-from"), tf.id);
        openReorgModal(tf);
      };
    });
  }

  function renderBattleOrInitiativeModal(st) {
    // 1. Active 3-Zone Mountain Battle Board!
    if (st.battle) {
      const b = st.battle;
      const redTF = ENG.getTF(b.redId);
      const kmtTF = ENG.getTF(b.kmtId);
      const h = HEXES[b.hexId];
      const canFlank =
        b.phase === "fire" &&
        !b.redFlankUsed &&
        b.redZone >= 1 &&
        st.playerSide === "red" &&
        redTF.leaders.some((l) => ["林彪", "彭德懷", "陳賡", "羅炳輝"].includes(l));

      const unitChip = (tf, cov) => {
        const pImg = tf.leaders[0] ? `<img src="assets/portraits/${encodeURIComponent(tf.leaders[0])}.webp" />` : "";
        let cbs = "";
        for (let i = 0; i < tf.cubes; i++) cbs += `<span class="cube-icon cube-${tf.stick}"></span>`;
        return `<div class="b-unit-chip">${pImg}<div><div>${tf.name} (${tf.leaders.join("、") || "指揮官"}｜戰${
          ENG.getTacticalVal(tf) >= 0 ? "+" + ENG.getTacticalVal(tf) : ENG.getTacticalVal(tf)
        })</div><div style="display:flex;gap:4px;align-items:center;margin-top:3px;">${cbs} <span>${tf.cubes}塊 (${ENG.getLandMP(
          tf
        )}MP)</span> ${cov ? `<span class="mini-tag tag-evasive">掩護-${cov}</span>` : ""}</div></div></div>`;
      };

      openModal(`
        <div class="modal-hdr">
          <h2>⚔ 三區山地野戰板 — ${b.hexId} ${h.name || ""}（第 ${b.round} / ${b.maxRounds} 輪）</h2>
        </div>
        <div class="modal-body">
          <div class="battle-zones">
            <div class="b-zone z-kmt"><strong>國軍外圍區（脫離 +2）</strong><div>${b.kmtZone === 0 ? unitChip(kmtTF, b.kmtCover) : "—"}</div></div>
            <div class="b-zone z-kmt"><strong>國軍前沿區</strong><div>${b.kmtZone === 1 ? unitChip(kmtTF, b.kmtCover) : "—"}</div></div>
            <div class="b-zone z-close"><strong>🔥 共同貼近區（近身肉搏：擲 3d6 取高 2！）</strong><div style="display:flex;gap:12px;">${
              b.kmtZone === 2 ? unitChip(kmtTF, b.kmtCover) : ""
            }${b.redZone === 2 ? unitChip(redTF, b.redCover) : ""}</div></div>
            <div class="b-zone z-red"><strong>紅軍前沿區（可發動迂迴穿插）</strong><div>${b.redZone === 1 ? unitChip(redTF, b.redCover) : "—"}</div></div>
            <div class="b-zone z-red"><strong>紅軍外圍區（脫離 +2）</strong><div>${b.redZone === 0 ? unitChip(redTF, b.redCover) : "—"}</div></div>
          </div>

          <div style="background:#241c15;color:#f7edd9;padding:10px 14px;border-radius:8px;margin-bottom:12px;font-size:13px;line-height:1.55;">
            ${b.roundLog.map((l) => `<div>▪ ${l}</div>`).join("")}
          </div>

          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            ${
              b.phase === "fire"
                ? `<button class="btn-crimson" id="bBtnFire" style="padding:10px 20px;font-size:15px;">🎲 執行第 ${b.round} 輪同步火力對射</button>
                   ${
                     canFlank
                       ? `<button class="btn-brass" id="bBtnFireFlank" style="padding:10px 20px;font-size:15px;">★ 同步開火 ＋ 發動紅軍【迂迴穿插】（無視碉堡掩護！）</button>`
                       : ""
                   }`
                : `<button class="btn-crimson" id="bBtnAdv" style="padding:9px 16px;font-size:14px;">▲ 向前推進一區（拉近射程）</button>
                   <button class="btn-brass" id="bBtnCov" style="padding:9px 16px;font-size:14px;">🛡 就地構築掩護 / 築碉</button>
                   <button class="btn-outline" id="bBtnRet" style="color:#221a13;background:#fff;padding:9px 16px;font-size:14px;">▼ 後撤一區</button>
                   <button class="btn-brass" id="bBtnEsc" style="padding:9px 16px;font-size:14px;">🏃 速度差脫離檢定 (2d6+MP差 ≥ 8)</button>`
            }
          </div>
        </div>
      `);

      if ($("bBtnFire")) $("bBtnFire").onclick = () => ENG.battleFireAndFlank(false);
      if ($("bBtnFireFlank")) $("bBtnFireFlank").onclick = () => ENG.battleFireAndFlank(true);
      if ($("bBtnAdv")) $("bBtnAdv").onclick = () => ENG.battleManeuver("advance");
      if ($("bBtnCov")) $("bBtnCov").onclick = () => ENG.battleManeuver("cover");
      if ($("bBtnRet")) $("bBtnRet").onclick = () => ENG.battleManeuver("retreat");
      if ($("bBtnEsc")) $("bBtnEsc").onclick = () => ENG.battleManeuver("escape");
      return;
    }

    // 2. Pending Initiative Contest Modal (奪取主動權 SI / 爭奪主動權 VforI)
    if (st.pendingInitiative) {
      const p = st.pendingInitiative;
      const cSide = p.challenger;
      const hasEv = st.tfs.some((t) => !t.offmap && !t.eliminated && t.side === cSide && t.evasive > 0);
      const canLin = cSide === "red" && p.type === "SI" && ENG.canUseSkill("red", "林彪");
      const eligibleForEv = st.tfs.filter((t) => !t.offmap && !t.eliminated && !t.completed && t.side === cSide && t.evasive === 0);

      openModal(`
        <div class="modal-hdr">
          <h2>⚡ ${p.type === "SI" ? "奪取主動權檢定 (2d6 + 失敗計數 ≥ 9)" : "爭奪主動權對決 (雙方各擲 1d6 比大小)"}</h2>
        </div>
        <div class="modal-body">
          <p style="font-size:15px;margin-bottom:12px;">
            觸發原因：<b>${p.reason}</b>｜當前<b>主動權失敗計數：+${st.tally}</b>（若本次奪權失敗，計數將再 +1；若成功易手則歸 0！）
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;">
            ${
              p.type === "SI"
                ? `<button class="btn-crimson" id="iBtnRollSI" style="padding:10px 18px;font-size:14.5px;">🎲 擲 2d6 + ${st.tally} 奪取主動權</button>
                   ${hasEv ? `<button class="btn-brass" id="iBtnRollSIEv" style="padding:10px 18px;font-size:14.5px;">🎲 消耗迴避標記 (+1/+2) 擲 2d6 奪權</button>` : ""}
                   ${canLin ? `<button class="btn-brass" id="iBtnLinSI" style="padding:10px 18px;font-size:14.5px;">★ 林彪特技：奪權自動必勝！</button>` : ""}
                   ${eligibleForEv
                     .map((t) => `<button class="btn-outline" style="color:#221a13;background:#fff;padding:9px 14px;" data-ev-tf="${t.id}">放棄奪權：令【${t.name}】拿取迴避機動</button>`)
                     .join("")}`
                : `<button class="btn-crimson" id="iBtnRollVie" style="padding:10px 18px;font-size:14.5px;">🎲 雙方各擲 1d6 爭奪主動權（非主動方 +${st.tally}）</button>
                   ${hasEv ? `<button class="btn-brass" id="iBtnRollVieEv" style="padding:10px 18px;font-size:14.5px;">🎲 消耗迴避標記 (+1/+2) 爭奪主動權</button>` : ""}`
            }
          </div>
        </div>
      `);

      if ($("iBtnRollSI")) $("iBtnRollSI").onclick = () => { closeModal(); ENG.resolveSeizeInitiative(false, false); };
      if ($("iBtnRollSIEv")) $("iBtnRollSIEv").onclick = () => { closeModal(); ENG.resolveSeizeInitiative(true, false); };
      if ($("iBtnLinSI")) $("iBtnLinSI").onclick = () => { closeModal(); ENG.resolveSeizeInitiative(false, true); };
      if ($("iBtnRollVie")) $("iBtnRollVie").onclick = () => { closeModal(); ENG.resolveVieForInitiative(false); };
      if ($("iBtnRollVieEv")) $("iBtnRollVieEv").onclick = () => { closeModal(); ENG.resolveVieForInitiative(true); };
      $("modalCard").querySelectorAll("[data-ev-tf]").forEach((b) => {
        b.onclick = () => {
          closeModal();
          ENG.takeEvasiveInsteadOfSI(b.getAttribute("data-ev-tf"));
        };
      });
    }
  }

  function openScenarioModal() {
    const cardsHtml = DATA.scenarios
      .map((sc) => {
        const isKmt = sc.structured.playerSide === "kmt";
        return `
        <div class="sc-card ${isKmt ? "kmt-side" : ""}" data-pick-sc="${sc.num}">
          <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:800;color:${isKmt ? "#1a4888" : "#a6221a"};">
            <span>劇本 ${String(sc.num).padStart(2, "0")}｜${sc.code}</span>
            <span>${isKmt ? "【換邊扮演國方】" : sc.kind.includes("假想") ? "【歷史假想】" : "【史實局部】"}</span>
          </div>
          <div style="font-family:'Songti TC',serif;font-size:16.5px;font-weight:800;">${sc.title}</div>
          <div style="font-size:11.5px;color:#655645;">${sc.date} ｜ ${sc.scaleTag.split("｜")[1] || sc.scaleTag}</div>
          <div style="font-size:12px;line-height:1.42;color:#2b2219;">${sc.objective.slice(0, 74)}…</div>
        </div>`;
      })
      .join("");

    openModal(`
      <div class="modal-hdr">
        <h2>《四渡赤水》全 12 個單人劇本選擇（依縱隊規模由少至多非時序進階・全圖 375 格自由機動）</h2>
        <button class="btn-outline" id="mClose">關閉</button>
      </div>
      <div class="modal-body">
        <p style="margin-bottom:14px;font-size:13.5px;line-height:1.55;">${DATA.intro.why_non_chronological.replace(/\*\*/g, "")}</p>
        <div class="scenario-grid">${cardsHtml}</div>
      </div>
    `);
    $("mClose").onclick = closeModal;
    $("modalCard").querySelectorAll("[data-pick-sc]").forEach((el) => {
      el.onclick = () => {
        const num = Number(el.getAttribute("data-pick-sc"));
        closeModal();
        loadScenarioUI(num);
      };
    });
  }

  function openBriefingModal() {
    const st = ENG.state;
    const sc = st.scenario;
    const at = sc.actionTable;
    const activeCol = ENG.getActiveActionTableColumn();
    const idt = sc.identifyTableText;

    openModal(`
      <div class="modal-hdr">
        <h2>劇本 ${String(sc.num).padStart(2, "0")}（${sc.code}）：《${sc.title}》作戰簡報與 AI 行動表</h2>
        <button class="btn-outline" id="mClose">返回戰場</button>
      </div>
      <div class="modal-body" style="line-height:1.6;font-size:13.5px;">
        <blockquote style="background:#ebe1cc;border-left:4px solid #a6221a;padding:10px 14px;margin-bottom:12px;font-family:'Songti TC',serif;">
          ${sc.epigraph}
        </blockquote>
        <p style="margin-bottom:10px;"><b>【戰役場景】</b>${sc.scene.replace(/`/g, "")}</p>
        <p style="margin-bottom:12px;"><b>【作戰目標】</b>${sc.objective.replace(/`/g, "")}</p>

        <h3 style="margin:12px 0 6px;color:#8c1d15;">劇本特殊指示</h3>
        <ul style="padding-left:20px;margin-bottom:14px;">
          ${sc.specialRules.map((r) => `<li>${r.replace(/\*\*/g, "").replace(/`/g, "")}</li>`).join("")}
        </ul>

        <h3 style="margin:12px 0 6px;color:#1a4888;">虛擬對手行動表（基準：${at.col_header}｜橙紅底為當前生效欄位！）</h3>
        <table class="data-table">
          <thead>
            <tr>
              <th>擲 1d6</th>
              <th class="${activeCol === 0 ? "active-col" : ""}">${at.cols[0]}</th>
              <th class="${activeCol === 1 ? "active-col" : ""}">${at.cols[1]}</th>
              <th class="${activeCol === 2 ? "active-col" : ""}">${at.cols[2]}</th>
            </tr>
          </thead>
          <tbody>
            ${at.rows
              .map(
                (r) => `<tr><td><b>${r[0]}</b></td><td><b>${r[1]}</b></td><td><b>${r[2]}</b></td><td><b>${r[3]}</b></td></tr>`
              )
              .join("")}
          </tbody>
        </table>
        <div style="font-size:12.5px;margin-bottom:14px;">
          ${at.codes.map(([k, v]) => `<div>▪ <b>${k.replace(/\*\*/g, "")}</b>：${v.replace(/`/g, "")}</div>`).join("")}
        </div>

        <h3 style="margin:12px 0 6px;">${idt.title}</h3>
        <table class="data-table">
          <thead><tr><th>${idt.headers[0]}</th><th>${idt.headers[1]}</th><th>${idt.headers[2]}</th></tr></thead>
          <tbody>
            ${idt.rows.map((r) => `<tr><td><b>${r[0]}</b></td><td>${r[1].replace(/\*\*/g, "").replace(/`/g, "")}</td><td>${r[2].replace(/`/g, "")}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    `);
    $("mClose").onclick = closeModal;
  }

  function openRulesModal() {
    openModal(`
      <div class="modal-hdr">
        <h2>《四渡赤水》核心規則速查（四色 15 木條・收束點圓柱・10mm 木塊移動力・跨河擲骰制）</h2>
        <button class="btn-outline" id="mClose">關閉</button>
      </div>
      <div class="modal-body" style="line-height:1.65;font-size:13.5px;">
        <h3 style="color:#a6221a;margin-bottom:6px;">一、四色木條（上限 15 根）與收束點（木製圓柱）</h3>
        <p style="margin-bottom:10px;">▪ 每支縱隊配備 <b>15 根同色木條</b>（紅＝紅軍正規、黑＝紅軍游擊、藍＝國軍中央軍、白＝川黔滇湘地方軍閥）與 <b>1 枚同色木製圓柱（收束點）</b>。<br/>
        ▪ 縱隊精確駐留單一格時以<b>收束點（圓柱，算 0 段）</b>表示；執行「行軍佈勢」鋪出軌跡時，原格與進入格均鋪放木條並將圓柱收回展示板圓柱座；執行「休整收攏」收回舊端木條至僅剩最後 1 格時，改放回圓柱。</p>

        <h3 style="color:#1a4888;margin-bottom:6px;">二、10mm 兵力木塊移動力公式與高程消耗</h3>
        <p style="margin-bottom:10px;">▪ <b>陸地未跨河基礎 MP = max(2, 7 − 木塊數 N)</b>（1塊=6MP、2塊=5MP、3塊=4MP、4塊=3MP、5+塊=2MP；完成<b>扎西整編 1206</b> 後所有紅木條正規軍永久 <b>+1 MP</b>！）。<br/>
        ▪ <b>地形消耗</b>：平地（同高程）、下山（高→低）、沿 1935 公路上山、黑木條游擊隊上山皆為 <b>1 MP</b>；<b>無公路上山為 2 MP</b>。</p>

        <h3 style="color:#a6221a;margin-bottom:6px;">三、跨河擲骰機制（取代原版天氣系統！）</h3>
        <p style="margin-bottom:10px;">▪ <b>跨河鋪設軌跡</b>或<b>收攏仍橫跨河流兩端的舊岸木條</b>時，不使用陸地公式 MP，改擲 <b>1d6（1–2塊輕兵 +1 ／ 3–4塊 ±0 ／ 5+塊重兵 -1，保底 1 MP）</b>！<br/>
        ▪ 若跨河擲出 1 MP 而對岸為無公路上山（需 2 MP），即發生<b>「半渡受阻」</b>！跨河收尾時一旦把舊岸木條全數取消完畢，即於過河後的新岸第一格停住。</p>

        <h3 style="color:#316439;margin-bottom:6px;">四、主動權與「主動權失敗計數」</h3>
        <p>▪ 每次非主動方嘗試<b>奪取主動權（2d6 + 失敗計數 + 迴避 ≥ 9）</b>或<b>爭奪主動權（雙方 1d6 比大小）</b>失敗時，原主動方保留主動權，但控制軌上的<b>「主動權失敗計數」+1</b>；一旦主動權成功易手，失敗計數立即歸 0（本遊戲無天氣檢定，亦不使用事件卡）。</p>
      </div>
    `);
    $("mClose").onclick = closeModal;
  }

  function openDebriefModal() {
    const st = ENG.state;
    const sc = st.scenario;
    const score = ENG.computeScenarioScore();

    openModal(`
      <div class="modal-hdr">
        <h2>📜 《${sc.code} ${sc.title}》勝利點數結算與戰後簡報表</h2>
        <button class="btn-outline" id="mClose">返回戰場</button>
      </div>
      <div class="modal-body" style="font-size:14px;line-height:1.6;">
        <div style="background:#2b2118;color:#fff6e2;padding:12px 18px;border-radius:8px;display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <span>${st.ended ? `🏁 終局結算：${st.endReason}` : "📊 當前戰局即時預估計分（遊戲進行中隨時可查閱）"}</span>
          <strong style="font-size:22px;color:#ffd269;">總計：${score.total} VP</strong>
        </div>

        <h3 style="margin-bottom:6px;">VP 計分明細</h3>
        <table class="data-table">
          <thead><tr><th>計分項目</th><th style="width:120px;">得分</th></tr></thead>
          <tbody>
            ${
              score.items.length > 0
                ? score.items
                    .map((it) => `<tr><td>${it.label}</td><td><b>${it.pts > 0 ? "+" + it.pts : it.pts} VP</b></td></tr>`)
                    .join("")
                : `<tr><td>尚無得分或扣分項目</td><td>0 VP</td></tr>`
            }
          </tbody>
        </table>

        <h3 style="margin:14px 0 6px;color:#a6221a;">五階敘事《戰後簡報表》（高亮列為您當前達成之歷史結局）</h3>
        <table class="data-table">
          <thead><tr><th style="width:130px;">總計 VP</th><th>歷史簡報與戰局後續影響</th></tr></thead>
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
    `);
    $("mClose").onclick = closeModal;
  }

  // =====================================================================
  // TOP BAR & FULL REFRESH ORCHESTRATION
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

  function renderTopBar(st) {
    const sc = st.scenario;
    $("topScenarioTitle").textContent = `劇本 ${String(sc.num).padStart(2, "0")}（${sc.code}）：${sc.title}（點擊切換）`;

    const initPill = $("initPill");
    initPill.className = `track-pill ${st.initiative === "red" ? "init-red" : "init-kmt"}`;
    $("initValue").textContent = st.initiative === "red" ? "紅方持有" : "國方持有";

    $("tallyValue").textContent = st.tally > 0 ? `+${st.tally}` : "0";
    $("zhaxiValue").textContent = st.zhaxiDone ? "已整編 (+1MP)" : "未整編 (大搬家)";

    const score = ENG.computeScenarioScore();
    $("vpValue").textContent = `${score.total} VP`;
    $("btnToggleMode").textContent = st.mode === "solitaire" ? "模式：單人 AI" : "模式：雙人同機";
  }

  function renderAll() {
    const st = ENG.state;
    if (!st) return;
    renderTopBar(st);
    renderTaskForceList(st);
    renderBoardSvg(st);
    renderHexInspector(st);
    renderActionDock(st);
    renderBattleLog(st);
    if (st.battle || st.pendingInitiative) {
      renderBattleOrInitiativeModal(st);
    }
  }

  function loadScenarioUI(num) {
    stopAiAuto();
    UI.actionMode = null;
    UI.pendingRiverTargetHex = null;
    const mode = ENG.state ? ENG.state.mode : "solitaire";
    const st = ENG.startScenario(num, mode);
    const firstTF = st.tfs.find((t) => !t.offmap && t.side === st.playerSide);
    UI.selectedTfId = firstTF ? firstTF.id : null;
    UI.selectedHexId = st.scenario.structured.focusHex || (firstTF && firstTF.hexes[0]) || "1708";
    hideBanner();
    renderAll();
    setTimeout(() => focusHex(UI.selectedHexId, 0.42), 30);
  }

  // Bootstrap!
  window.addEventListener("DOMContentLoaded", () => {
    initViewportEvents();
    ENG.onChange(() => renderAll());

    $("topScenarioTitle").onclick = openScenarioModal;
    $("btnOpenScenarios").onclick = openScenarioModal;
    $("btnOpenBriefing").onclick = openBriefingModal;
    $("btnOpenRules").onclick = openRulesModal;
    $("btnDebrief").onclick = openDebriefModal;
    $("vpPill").onclick = openDebriefModal;
    $("btnToggleMode").onclick = () => {
      if (!ENG.state) return;
      ENG.state.mode = ENG.state.mode === "solitaire" ? "hotseat" : "solitaire";
      stopAiAuto();
      renderAll();
    };
    $("btnRestartScenario").onclick = () => {
      if (ENG.state) loadScenarioUI(ENG.state.scenarioNum);
    };

    loadScenarioUI(1);
  });
})();
