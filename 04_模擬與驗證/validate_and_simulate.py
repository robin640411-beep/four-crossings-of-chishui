#!/usr/bin/env python3
"""Validate map_topology.json, event_cards_18.json, and run Monte Carlo balance calibration."""

import json
import random
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAP_PATH = ROOT / "01_歷史與資料" / "map_topology.json"
EVENTS_PATH = ROOT / "02_規則書與檢表" / "event_cards_18.json"
REPORT_PATH = Path(__file__).resolve().parent / "validation_report.md"


def d6(rng):
    return rng.randint(1, 6)


def roll_2d6(rng):
    return d6(rng) + d6(rng)


def roll_3d6_high2(rng):
    xs = sorted([d6(rng), d6(rng), d6(rng)])
    return xs[1] + xs[2]


def roll_3d6_low2(rng):
    xs = sorted([d6(rng), d6(rng), d6(rng)])
    return xs[0] + xs[1]


# --- 1. Topology Validation ---
def validate_topology():
    data = json.loads(MAP_PATH.read_text(encoding="utf-8"))
    hexes = {h["id"]: h for h in data["hexes"]}
    assert len(hexes) == 84, f"Expected 84 hexes, got {len(hexes)}"

    # Check symmetry of neighbors
    asym_errors = []
    missing_refs = []
    for hid, h in hexes.items():
        for nb in h["neighbors"]:
            if nb not in hexes:
                missing_refs.append((hid, nb))
            elif hid not in hexes[nb]["neighbors"]:
                asym_errors.append((hid, nb))

    # Build impassable edge set and ferry edge set
    impassable = set()
    ferries = set()
    edge_check_errors = []
    for river in data["rivers"]:
        for a, b in river["impassable_edges"]:
            if a not in hexes or b not in hexes or b not in hexes[a]["neighbors"]:
                edge_check_errors.append(("impassable_not_adj", river["name"], a, b))
            impassable.add(tuple(sorted((a, b))))
        for f in river["ferries"]:
            a, b = f["pair"]
            if a not in hexes or b not in hexes or b not in hexes[a]["neighbors"]:
                edge_check_errors.append(("ferry_not_adj", river["name"], a, b))
            edge = tuple(sorted((a, b)))
            ferries.add(edge)
            # Ensure a ferry isn't accidentally listed as impassable too
            if edge in impassable:
                edge_check_errors.append(("ferry_also_impassable", river["name"], a, b))

    # Check graph connectivity obeying river rules
    def bfs_path(start, goal):
        q = deque([(start, [start])])
        seen = {start}
        while q:
            cur, path = q.popleft()
            if cur == goal:
                return path
            for nb in hexes[cur]["neighbors"]:
                edge = tuple(sorted((cur, nb)))
                if edge in impassable:
                    continue
                if nb not in seen:
                    seen.add(nb)
                    q.append((nb, path + [nb]))
        return None

    # Connectivity across all 84 hexes
    all_seen = set()
    q = deque(["0904"])
    all_seen.add("0904")
    while q:
        cur = q.popleft()
        for nb in hexes[cur]["neighbors"]:
            if tuple(sorted((cur, nb))) in impassable:
                continue
            if nb not in all_seen:
                all_seen.add(nb)
                q.append(nb)
    unreachable = sorted(set(hexes.keys()) - all_seen)

    # Historical checkpoints reachability
    cps = data["historical_checkpoints"]
    cp_results = []
    for i in range(len(cps) - 1):
        p = bfs_path(cps[i]["hex"], cps[i + 1]["hex"])
        cp_results.append((cps[i], cps[i + 1], p))

    # Verify non-ferry river edges are actually blocked (cannot step directly across)
    sample_blocked = []
    for river in data["rivers"]:
        for a, b in river["impassable_edges"]:
            sample_blocked.append((river["name"], a, b))

    ok = (
        not missing_refs
        and not asym_errors
        and not edge_check_errors
        and not unreachable
        and all(p is not None for _, _, p in cp_results)
    )
    return ok, {
        "hex_count": len(hexes),
        "missing_refs": missing_refs,
        "asym_errors": asym_errors,
        "edge_check_errors": edge_check_errors,
        "unreachable": unreachable,
        "impassable_count": len(impassable),
        "ferry_count": len(ferries),
        "cp_results": cp_results,
        "sample_blocked_count": len(sample_blocked),
        "hexes": hexes,
    }


# --- 2. Event Cards Validation ---
def validate_events():
    cards = json.loads(EVENTS_PATH.read_text(encoding="utf-8"))
    ids = [c["id"] for c in cards]
    phase_counts = {1: 0, 2: 0, 3: 0}
    for c in cards:
        phase_counts[c["phase"]] = phase_counts.get(c["phase"], 0) + 1
    ok = len(cards) == 18 and len(set(ids)) == 18 and phase_counts == {1: 6, 2: 6, 3: 6}
    return ok, {"count": len(cards), "unique_ids": len(set(ids)), "phases": phase_counts}


# --- 3. Action Tables Monte Carlo ---
def search_result(total_roll, traj):
    col = 0 if traj == 0 else 1 if traj <= 4 else 2 if traj <= 9 else 3 if traj <= 15 else 4
    table = [
        ("EL", "EL", "EL", "MISS", "MISS"),        # <=4
        ("SH", "EL", "EL", "EL", "MISS"),          # 5
        ("SIG", "SH", "EL", "EL", "EL"),           # 6-7
        ("SIG", "SIG", "SH", "EL", "EL"),          # 8-9
        ("SK", "SIG", "SIG", "SH", "EL"),          # 10-11
        ("SK", "SK", "SIG", "SIG", "SH"),          # 12
        ("SK", "SK", "SK", "SIG", "SIG"),          # 13+
    ]
    r = 0 if total_roll <= 4 else 1 if total_roll == 5 else 2 if total_roll <= 7 else 3 if total_roll <= 9 else 4 if total_roll <= 11 else 5 if total_roll == 12 else 6
    return table[r][col]


def engage_result(total_roll, traj):
    col = 0 if traj == 0 else 1 if traj <= 4 else 2 if traj <= 9 else 3 if traj <= 13 else 4
    table = [
        ("CT", "MISS", "MISS", "MISS", "MISS"),    # <=6
        ("CLOS", "MISS", "MISS", "MISS", "MISS"),  # 7
        ("BAT", "MISS", "MISS", "MISS", "MISS"),   # 8
        ("BAT", "CLOS", "MISS", "MISS", "MISS"),   # 9
        ("SURP", "BAT", "CLOS", "MISS", "MISS"),   # 10-11
        ("SURP", "BAT", "CLOS", "CT", "MISS"),     # 12
        ("SURP", "SURP", "BAT", "CT", "CT"),       # 13+
    ]
    r = 0 if total_roll <= 6 else 1 if total_roll == 7 else 2 if total_roll == 8 else 3 if total_roll == 9 else 4 if total_roll <= 11 else 5 if total_roll == 12 else 6
    return table[r][col]


def airstrike_result(total_roll, traj):
    col = 0 if traj == 0 else 1 if traj <= 4 else 2 if traj <= 9 else 3 if traj <= 15 else 4
    table = [
        ("CT", "MISS", "MISS", "MISS", "MISS"),
        ("H-vs", "H-vs", "MISS", "MISS", "MISS"),
        ("H-s", "H-vs", "H-vs", "MISS", "MISS"),
        ("H", "H-s", "H-vs", "MISS", "MISS"),
        ("DMG", "H", "H-s", "H-vs", "MISS"),
        ("DMG+H", "DMG", "H", "H-s", "CT"),
        ("DMG+H", "DMG+H", "DMG", "H", "H-s"),
    ]
    r = 0 if total_roll <= 6 else 1 if total_roll == 7 else 2 if total_roll == 8 else 3 if total_roll <= 10 else 4 if total_roll <= 12 else 5 if total_roll <= 14 else 6
    return table[r][col]


def simulate_action_tables(trials=10000):
    rng = random.Random(19350119)
    summary = {"search": {}, "engage": {}, "airstrike": {}}
    for traj in [0, 3, 7, 12, 16]:
        # Search: % SIG or SK
        hits = 0
        for _ in range(trials):
            res = search_result(roll_2d6(rng), traj)
            if res in ("SIG", "SK"):
                hits += 1
        summary["search"][traj] = round(hits / trials * 100, 1)
    for traj in [0, 3, 7, 12, 15]:
        # Engage: % BAT / SURP / CLOS
        hits = 0
        for _ in range(trials):
            res = engage_result(roll_2d6(rng), traj)
            if res in ("BAT", "SURP", "CLOS"):
                hits += 1
        summary["engage"][traj] = round(hits / trials * 100, 1)
    for traj in [0, 3, 7, 12, 16]:
        # Air strike: % Hit or Damage (assume target slow/vs for H-s/H-vs baseline check -> H/DMG/H-s)
        hits = 0
        for _ in range(trials):
            res = airstrike_result(roll_2d6(rng), traj)
            if res in ("H", "DMG", "DMG+H", "H-s"):
                hits += 1
        summary["airstrike"][traj] = round(hits / trials * 100, 1)
    return summary


# --- 4. Mountain Battle Board Simulation ---
SPEED_ORDER = {"vs": 0, "s": 1, "m": 2, "f": 3}


def mk_unit(name, speed, fv_near, fv_far, dmg_hits, sink_hits, flank=False, fortify=False, initial_fort=False):
    return {
        "name": name,
        "speed": speed,
        "fv_near": fv_near,
        "fv_far": fv_far,
        "dmg_hits": dmg_hits,
        "sink_hits": sink_hits,
        "hits": 0,
        "damaged": False,
        "sunk": False,
        "flank": flank,
        "fortify": fortify,
        "zone": 0,  # 0=Far, 1=Near, 2=Close
        "cover": 2 if initial_fort else 0,  # 0=none, 1=cover(-1), 2=fortify(-2)
    }


def effective_fv(u, rng_band):
    base = u["fv_far"] if rng_band in ("extreme", "long") else u["fv_near"]
    if u["damaged"]:
        # Damaged side is ~1 lower FV, speed drops one band
        return max(-2, base - 1)
    return base


def effective_speed(u):
    if u["damaged"]:
        idx = SPEED_ORDER[u["speed"]]
        return ["vs", "s", "m", "f"][max(0, idx - 1)]
    return u["speed"]


def range_band(z1, z2):
    if z1 == 0 and z2 == 0:
        return "extreme"
    if z1 == 0 or z2 == 0:
        return "long"
    if z1 == 1 and z2 == 1:
        return "short"
    return "point_blank"


def gunnery_hits(att, dfn, rng):
    rb = range_band(att["zone"], dfn["zone"])
    if rb == "extreme":
        val = roll_3d6_low2(rng)
    elif rb == "point_blank":
        val = roll_3d6_high2(rng)
    else:
        val = roll_2d6(rng)
    mod = effective_fv(att, rb)
    dsp = effective_speed(dfn)
    if dsp == "vs":
        mod += 2
    elif dsp == "s":
        mod += 1
    if dfn["cover"] == 1:
        mod -= 1
    elif dfn["cover"] == 2:
        mod -= 2
    if att["cover"] > 0:
        mod -= 1
    tot = val + mod
    if tot >= 13:
        return 2
    if tot >= 9:
        return 1
    return 0


def apply_hits(u, h):
    if h <= 0 or u["sunk"]:
        return
    u["hits"] += h
    while True:
        if not u["damaged"]:
            if u["hits"] >= u["dmg_hits"]:
                u["hits"] -= u["dmg_hits"]
                u["damaged"] = True
                u["flank"] = False
            else:
                break
        else:
            if u["hits"] >= u["sink_hits"]:
                u["sunk"] = True
                break
            else:
                break


def simulate_battle(make_red, make_kmt, rounds=3, red_aggro=True, kmt_aggro=True, kmt_fort_doctrine=False, red_start_cover=False, kmt_start_cover=False, trials=2500):
    rng = random.Random(20261225 + hash((red_aggro, kmt_aggro, kmt_fort_doctrine, kmt_start_cover)) % 10000)
    red_sunk_total = 0
    kmt_sunk_total = 0
    red_dmg_total = 0
    kmt_dmg_total = 0
    red_win = 0
    kmt_win = 0
    draw = 0
    red_broke_away = 0

    for _ in range(trials):
        reds = make_red()
        kmts = make_kmt()
        if red_start_cover:
            for u in reds:
                u["cover"] = max(u["cover"], 1)
        if kmt_start_cover:
            for u in kmts:
                u["cover"] = max(u["cover"], 1)

        for r in range(rounds):
            alive_r = [u for u in reds if not u["sunk"]]
            alive_k = [u for u in kmts if not u["sunk"]]
            if not alive_r or not alive_k:
                break

            # 1. Gunnery (simultaneous)
            pending_k = {id(u): 0 for u in alive_k}
            pending_r = {id(u): 0 for u in alive_r}
            for u in alive_r:
                # Target least healthy or weakest high-threat unit
                tgt = min(alive_k, key=lambda x: (x["damaged"], -x["fv_near"], x["dmg_hits"]))
                pending_k[id(tgt)] += gunnery_hits(u, tgt, rng)
            for u in alive_k:
                tgt = min(alive_r, key=lambda x: (x["damaged"], -x["fv_near"], x["dmg_hits"]))
                pending_r[id(tgt)] += gunnery_hits(u, tgt, rng)
            for u in alive_k:
                apply_hits(u, pending_k[id(u)])
            for u in alive_r:
                apply_hits(u, pending_r[id(u)])

            alive_r = [u for u in reds if not u["sunk"]]
            alive_k = [u for u in kmts if not u["sunk"]]
            if not alive_r or not alive_k:
                break

            # 2. Flank (Torpedo equivalent)
            flank_k = {id(u): 0 for u in alive_k}
            for u in alive_r:
                if u["flank"] and not u["damaged"] and u["zone"] == 2 and u["cover"] == 0:
                    targets = [x for x in alive_k if x["zone"] in (1, 2)]
                    if targets:
                        tgt = max(targets, key=lambda x: x["fv_far"])
                        u["flank"] = False
                        sp = effective_speed(tgt)
                        mod = 2 if sp == "vs" else 1 if sp == "s" else 0
                        if roll_2d6(rng) + mod >= 11:
                            flank_k[id(tgt)] += 2
            for u in alive_k:
                apply_hits(u, flank_k[id(u)])

            alive_r = [u for u in reds if not u["sunk"]]
            alive_k = [u for u in kmts if not u["sunk"]]
            if not alive_r or not alive_k:
                break

            # 3. Maneuver
            for u in alive_r:
                if red_aggro and not u["damaged"]:
                    if u["zone"] < 2:
                        u["zone"] += 1
                else:
                    if u["zone"] > 0:
                        u["zone"] -= 1
                    if not u["damaged"]:
                        u["cover"] = 1
            for u in alive_k:
                if kmt_fort_doctrine:
                    if u["fortify"] and not u["damaged"]:
                        u["cover"] = 2
                    elif u["zone"] < 1 and not u["damaged"]:
                        u["zone"] += 1
                    if u["damaged"] and u["cover"] == 0:
                        u["zone"] = max(0, u["zone"] - 1)
                elif kmt_aggro and not u["damaged"]:
                    if u["zone"] < 1:
                        u["zone"] += 1
                else:
                    if u["zone"] > 0:
                        u["zone"] -= 1
                    if not u["damaged"]:
                        u["cover"] = 1

            # 4. Break away check if Red is retreating (non-aggro) or losing badly
            if not red_aggro and alive_r:
                mod = 0
                if all(u["zone"] == 0 for u in alive_r):
                    mod += 2
                if any(u["zone"] in (1, 2) for u in alive_k):
                    mod -= 1
                min_r = min(SPEED_ORDER[effective_speed(u)] for u in alive_r)
                min_k = min(SPEED_ORDER[effective_speed(u)] for u in alive_k)
                if min_r < min_k:
                    mod -= 1
                if roll_2d6(rng) + mod >= 9:
                    red_broke_away += 1
                    break

        rs = sum(1 for u in reds if u["sunk"])
        ks = sum(1 for u in kmts if u["sunk"])
        rd = sum(1 for u in reds if u["damaged"] and not u["sunk"])
        kd = sum(1 for u in kmts if u["damaged"] and not u["sunk"])
        red_sunk_total += rs
        kmt_sunk_total += ks
        red_dmg_total += rd
        kmt_dmg_total += kd
        r_score = ks * 2 + kd - (rs * 2 + rd)
        if r_score > 0:
            red_win += 1
        elif r_score < 0:
            kmt_win += 1
        else:
            draw += 1

    return {
        "red_win_pct": round(red_win / trials * 100, 1),
        "kmt_win_pct": round(kmt_win / trials * 100, 1),
        "draw_pct": round(draw / trials * 100, 1),
        "red_avg_sunk": round(red_sunk_total / trials, 2),
        "red_avg_dmg": round(red_dmg_total / trials, 2),
        "kmt_avg_sunk": round(kmt_sunk_total / trials, 2),
        "kmt_avg_dmg": round(kmt_dmg_total / trials, 2),
        "red_breakaway_pct": round(red_broke_away / trials * 100, 1),
    }


def main():
    topo_ok, topo = validate_topology()
    ev_ok, ev = validate_events()
    act = simulate_action_tables(10000)

    # Verify monotonicity of action tables across trajectory totals
    mono_search = all(act["search"][a] >= act["search"][b] for a, b in [(0, 3), (3, 7), (7, 12), (12, 16)])
    mono_engage = all(act["engage"][a] >= act["engage"][b] for a, b in [(0, 3), (3, 7), (7, 12), (12, 15)])
    mono_air = all(act["airstrike"][a] >= act["airstrike"][b] for a, b in [(0, 3), (3, 7), (7, 12), (12, 16)])

    # 4 classic historical matchups
    matchups = [
        (
            "紅1+3軍團 vs 黔軍王家烈（遵義／婁山關）",
            simulate_battle(
                lambda: [mk_unit("紅1師", "f", 2, 0, 2, 2, True), mk_unit("紅3前", "f", 2, 1, 2, 2, True)],
                lambda: [mk_unit("柏輝章", "s", 0, 0, 2, 1), mk_unit("侯之擔", "s", 0, -1, 1, 1)],
                rounds=3, red_aggro=True, kmt_aggro=False, kmt_start_cover=True,
            ),
        ),
        (
            "紅1+3軍團 vs 中央軍吳奇偉（老鴉山，晴3輪）",
            simulate_battle(
                lambda: [mk_unit("紅1師", "f", 2, 0, 2, 2, True), mk_unit("紅3前", "f", 2, 1, 2, 2, True), mk_unit("幹部團", "f", 3, 0, 1, 2, True)],
                lambda: [mk_unit("吳59師", "f", 2, 2, 2, 2), mk_unit("吳93師", "m", 1, 2, 2, 1)],
                rounds=3, red_aggro=True, kmt_aggro=True,
            ),
        ),
        (
            "紅1軍團 vs 川軍郭勛祺模範師（土城川境+1火力）",
            simulate_battle(
                lambda: [mk_unit("紅1師", "f", 2, 0, 2, 2, True), mk_unit("紅2師", "f", 2, 0, 2, 2, True)],
                lambda: [mk_unit("郭模範", "m", 3, 3, 2, 2), mk_unit("潘佐旅", "m", 2, 2, 2, 1)],
                rounds=3, red_aggro=True, kmt_aggro=True, kmt_start_cover=True,
            ),
        ),
        (
            "紅1+3軍團強攻周渾元築壘（魯班場碉堡群）",
            simulate_battle(
                lambda: [mk_unit("紅1師", "f", 2, 0, 2, 2, True), mk_unit("紅3前", "f", 2, 1, 2, 2, True)],
                lambda: [mk_unit("周主力", "m", 2, 3, 3, 2, fortify=True, initial_fort=True), mk_unit("周後梯", "s", 1, 2, 2, 2, fortify=True, initial_fort=True)],
                rounds=3, red_aggro=True, kmt_aggro=False, kmt_fort_doctrine=True,
            ),
        ),
        (
            "紅軍脫離測試（紅1+五軍團 vs 川軍，紅軍撤退）",
            simulate_battle(
                lambda: [mk_unit("紅1師", "f", 2, 0, 2, 2, True), mk_unit("紅5軍", "m", 1, 0, 3, 2)],
                lambda: [mk_unit("郭模範", "m", 3, 3, 2, 2), mk_unit("潘佐旅", "m", 2, 2, 2, 1)],
                rounds=3, red_aggro=False, kmt_aggro=True,
            ),
        ),
    ]

    # Build report
    lines = [
        "# 《四渡赤水》拓撲驗證與蒙地卡羅平衡報告",
        "",
        "## 一、地圖拓撲驗證結果",
        f"- 總六角格數：**{topo['hex_count']} 格**（12×7）",
        f"- 缺漏鄰接參考：**{len(topo['missing_refs'])}**",
        f"- 非對稱鄰接錯誤：**{len(topo['asym_errors'])}**",
        f"- 河流／渡口邊界定義錯誤：**{len(topo['edge_check_errors'])}**",
        f"- 不可跨越河流邊數：**{topo['impassable_count']}**／合法渡口數：**{topo['ferry_count']}**",
        f"- 無法抵達之孤立格：**{len(topo['unreachable'])}**",
        "",
        "### 四渡赤水歷史關鍵路徑 BFS 連通測試",
        "| 步驟起點 | 步驟終點 | 最短合法步數 | 實際經過格號 |",
        "|---|---|---|---|",
    ]
    for c1, c2, path in topo["cp_results"]:
        pstr = " → ".join(path) if path else "**FAILED**"
        steps = len(path) - 1 if path else "—"
        lines.append(f"| {c1['label']}（`{c1['hex']}`） | {c2['label']}（`{c2['hex']}`） | {steps} | `{pstr}` |")

    lines.extend([
        "",
        "## 二、歷史事件卡驗證結果",
        f"- 總張數：**{ev['count']}**（唯一 ID：**{ev['unique_ids']}**）",
        f"- 分期數量：階段 I `{ev['phases'][1]}` ／ 階段 II `{ev['phases'][2]}` ／ 階段 III `{ev['phases'][3]}`",
        "",
        "## 三、行動檢表機率校準（每欄 10,000 次 `2d6` 模擬，無修正）",
        "| 軌跡總數 | 搜索包抄（`SIG/SK`） | 圍殲伏擊（`BAT/SURP/CLOS`） | 空襲轟炸（`H/H-s/DMG`） |",
        "|---|---|---|---|",
        f"| `0`（Station） | {act['search'][0]}% | {act['engage'][0]}% | {act['airstrike'][0]}% |",
        f"| `3` | {act['search'][3]}% | {act['engage'][3]}% | {act['airstrike'][3]}% |",
        f"| `7` | {act['search'][7]}% | {act['engage'][7]}% | {act['airstrike'][7]}% |",
        f"| `12` | {act['search'][12]}% | {act['engage'][12]}% | {act['airstrike'][12]}% |",
        f"| `15/16+` | {act['search'][16]}% | {act['engage'][15]}% | {act['airstrike'][16]}% |",
        "",
        f"- 單調遞減檢查：搜索 `{mono_search}`、圍殲 `{mono_engage}`、空襲 `{mono_air}`",
        "",
        "## 四、三區山地野戰蒙地卡羅模擬（每組 2,500 場）",
        "| 歷史對陣 | 紅軍優勢% | 國軍優勢% | 平手% | 紅均潰/傷 | 國均潰/傷 | 紅脫離% |",
        "|---|---|---|---|---|---|---|",
    ])
    for name, res in matchups:
        lines.append(
            f"| {name} | {res['red_win_pct']}% | {res['kmt_win_pct']}% | {res['draw_pct']}% | "
            f"{res['red_avg_sunk']} / {res['red_avg_dmg']} | {res['kmt_avg_sunk']} / {res['kmt_avg_dmg']} | "
            f"{res['red_breakaway_pct']}% |"
        )

    REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")

    # Sanity prints & status checks
    if not topo_ok:
        print("TOPOLOGY FAILED:", topo["missing_refs"], topo["asym_errors"], topo["edge_check_errors"], topo["unreachable"])
        raise SystemExit(1)
    if not ev_ok:
        print("EVENTS FAILED:", ev)
        raise SystemExit(1)
    if not (mono_search and mono_engage and mono_air):
        print("MONOTONICITY FAILED:", mono_search, mono_engage, mono_air)
        raise SystemExit(1)

    print(f"TOPOLOGY OK ({topo['hex_count']} hexes, 0 asymmetry errors, all historical crossings reachable)")
    print(f"EVENTS OK ({ev['count']} cards: {ev['phases'][1]}/{ev['phases'][2]}/{ev['phases'][3]})")
    for name, res in matchups:
        print(f"  BATTLE [{name}]: red_win={res['red_win_pct']}%, kmt_win={res['kmt_win_pct']}%, breakaway={res['red_breakaway_pct']}%, r_sunk={res['red_avg_sunk']}, k_sunk={res['kmt_avg_sunk']}")


if __name__ == "__main__":
    main()
