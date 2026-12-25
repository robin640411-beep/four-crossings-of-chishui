#!/usr/bin/env python3
"""Validate 《四渡赤水》 v3.0:
- 375-hex Clean Landscape ISO A1 (35.0 mm hexes, 25x5mm undirected wooden sticks, Ø12mm Station cylinders)
- Free two-ended Trajectory plotting (0 MP cost, up to 15 sticks, no river roll during plotting)
- Four-color 10mm Cube real troop headcounts (Black 300 / Red 1,000 / White 2,500 / Blue 3,000; 106 total cubes: 32/8/30/36)
- Time-Lapse (removing trajectory sticks) MP budget: deterministic cube-scale MP overland vs pure 1d6 MP when spanning a river
- Option A Multi-Echelon (1-3 cubes/stack) 3-Zone Mountain Battle Board (4-range matrix, Close Assault, Slow-first/Fast-second maneuver, 2d6>=9 Break Away)

Outputs:
  04_模擬與驗證/validation_report_v2.md
"""
import json
import math
import random
import re
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAP_PATH = ROOT / "01_歷史與資料" / "map_topology_v2.json"
SCENARIOS_PATH = ROOT / "03_劇本設計" / "scenarios_v2.md"
SOLO_12_MD_PATH = ROOT / "03_劇本設計" / "solitaire_scenarios_12_v2.md"
SOLO_12_JSON_PATH = ROOT / "03_劇本設計" / "solitaire_scenarios_12.json"
REPORT_PATH = Path(__file__).resolve().parent / "validation_report_v2.md"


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


def timelapse_mp_v3(stick_color: str, cubes: int, has_baggage: bool = False) -> int:
    if has_baggage:
        return 2
    n = max(1, cubes)
    if stick_color in ("red", "black"):
        if n <= 2:
            return 7
        if n <= 4:
            return 6
        if n <= 6:
            return 5
        if n <= 9:
            return 4
        return 3
    if stick_color == "white":
        if n <= 2:
            return 5
        if n <= 4:
            return 4
        if n <= 9:
            return 3
        return 2
    # blue Central Army
    if n <= 4:
        return 4
    if n <= 6:
        return 3
    return 2


# --- 1. Topology & Conformal Geometry Validation ---
def validate_topology():
    data = json.loads(MAP_PATH.read_text(encoding="utf-8"))
    meta = data["meta"]
    proj = meta["projection"]
    hexes = {h["id"]: h for h in data["hexes"]}
    assert len(hexes) == 375, f"Expected 375 hexes, got {len(hexes)}"

    px_per_mm = 300.0 / 25.4
    dy_px = proj["dy_px"]
    r_px = proj["r_px"]
    geo_errors = []
    if abs(dy_px - 35.0 * px_per_mm) > 0.01:
        geo_errors.append(f"dy_px mismatch: {dy_px}")
    if abs(dy_px - math.sqrt(3.0) * r_px) > 0.01:
        geo_errors.append(f"dy/R mismatch: {dy_px / r_px}")

    for c in range(1, meta["cols"] + 1):
        for r in range(1, meta["rows"]):
            h1, h2 = hexes[f"{c:02d}{r:02d}"], hexes[f"{c:02d}{r+1:02d}"]
            if abs((h2["y_px"] - h1["y_px"]) - dy_px) > 0.01:
                geo_errors.append(f"row_gap {h1['id']}")
    for c in range(1, meta["cols"]):
        for r in range(1, meta["rows"] + 1):
            h1, h2 = hexes[f"{c:02d}{r:02d}"], hexes[f"{c+1:02d}{r:02d}"]
            if abs(math.hypot(h2["x_px"] - h1["x_px"], h2["y_px"] - h1["y_px"]) - dy_px) > 0.01:
                geo_errors.append(f"col_dist {h1['id']}")

    inscribed_r_mm = proj["hex_flat_mm"] / 2.0
    three_stick_half_diag_mm = math.hypot(25.0 / 2.0, (3 * 5.0 + 2 * 2.0) / 2.0)
    stick_fit_ok = three_stick_half_diag_mm < inscribed_r_mm

    asym_errors, missing_refs = [], []
    for hid, h in hexes.items():
        for nb in h["neighbors"]:
            if nb not in hexes:
                missing_refs.append((hid, nb))
            elif hid not in hexes[nb]["neighbors"]:
                asym_errors.append((hid, nb))

    impassable, ferries, breakout_ferries, edge_check_errors = set(), set(), [], []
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
            if f["type"] == "breakout_crossing":
                breakout_ferries.append((f["name"], edge))
            if edge in impassable:
                edge_check_errors.append(("ferry_also_impassable", river["name"], a, b))

    hw_edges = set()
    hw_errors = []
    for hw in data["highways_1935"]:
        for a, b in hw["edges"]:
            e = tuple(sorted((a, b)))
            hw_edges.add(e)
            if e in impassable:
                hw_errors.append((hw["name"], e))

    def bfs_path(start, goal):
        q = deque([(start, [start])])
        seen = {start}
        while q:
            cur, path = q.popleft()
            if cur == goal:
                return path
            for nb in hexes[cur]["neighbors"]:
                if tuple(sorted((cur, nb))) in impassable:
                    continue
                if nb not in seen:
                    seen.add(nb)
                    q.append((nb, path + [nb]))
        return None

    all_seen = {"1708"}
    q = deque(["1708"])
    while q:
        cur = q.popleft()
        for nb in hexes[cur]["neighbors"]:
            if tuple(sorted((cur, nb))) not in impassable and nb not in all_seen:
                all_seen.add(nb)
                q.append(nb)
    unreachable = sorted(set(hexes.keys()) - all_seen)

    mc_results = []
    for mc in data.get("mini_campaigns", []):
        c0, c1 = mc["col_range"]
        r0, r1 = mc["row_range"]
        pool = {f"{c:02d}{r:02d}" for c in range(c0, c1 + 1) for r in range(r0, r1 + 1)}
        st = mc["start_hex"]
        q_mc, seen_mc = deque([st]), {st}
        while q_mc:
            cur = q_mc.popleft()
            for nb in hexes[cur]["neighbors"]:
                if nb in pool and nb not in seen_mc and tuple(sorted((cur, nb))) not in impassable:
                    seen_mc.add(nb)
                    q_mc.append(nb)
        mc_results.append((mc["id"], mc["title"], len(pool), len(seen_mc), all(t in seen_mc for t in mc["key_targets"])))

    cps = data["historical_checkpoints"]
    cp_results = [(cps[i], cps[i + 1], bfs_path(cps[i]["hex"], cps[i + 1]["hex"])) for i in range(len(cps) - 1)]

    ok = (
        not geo_errors and stick_fit_ok and not missing_refs and not asym_errors
        and not edge_check_errors and not hw_errors and not unreachable
        and all(p is not None for _, _, p in cp_results)
        and all(tok for _, _, _, _, tok in mc_results)
    )
    return ok, {
        "hex_count": len(hexes),
        "geo_errors": geo_errors,
        "inscribed_r_mm": inscribed_r_mm,
        "three_stick_half_diag_mm": round(three_stick_half_diag_mm, 2),
        "stick_fit_ok": stick_fit_ok,
        "impassable_count": len(impassable),
        "ferry_count": len(ferries),
        "ferry_edges": ferries,
        "hw_edges": hw_edges,
        "hw_edge_count": len(hw_edges),
        "unreachable": unreachable,
        "cp_results": cp_results,
        "mc_results": mc_results,
        "hexes": hexes,
    }


# --- 2. Cross-File Reference, No-Weather, No-Event-Card & 106-Cube Supply Audit ---
def validate_docs_and_scenarios(hexes):
    bad_hex_refs = []
    weather_leaks = []
    event_card_leaks = []

    for doc_p in [
        SCENARIOS_PATH,
        SOLO_12_MD_PATH,
        ROOT / "02_規則書與檢表" / "core_rules_v2.md",
        ROOT / "02_規則書與檢表" / "tables_and_player_aid_v2.md",
        ROOT / "02_規則書與檢表" / "tutorial_walkthrough.md",
    ]:
        txt = doc_p.read_text(encoding="utf-8")
        for m in re.findall(r"`(\d{4})`", txt):
            if m in ("1935", "1939", "1940", "1941", "1942", "1000", "2500", "3000"):
                continue
            if m not in hexes:
                bad_hex_refs.append((doc_p.name, m))
        if re.search(r"(?<!無)(?<!無須進行任何)天候檢定", txt) or "天候立即轉為" in txt:
            weather_leaks.append(doc_p.name)
        if "抽 1 張" in txt or "翻開 1 張當前階段事件卡" in txt or "event_cards_18" in txt:
            event_card_leaks.append(doc_p.name)

    solo_data = json.loads(SOLO_12_JSON_PATH.read_text(encoding="utf-8"))
    solo_scenarios = solo_data["scenarios"]
    solo_errors = []
    solo_summary = []
    if len(solo_scenarios) != 12:
        solo_errors.append(f"Expected 12 scenarios, got {len(solo_scenarios)}")

    prev_total_tfs = 0
    for sc in solo_scenarios:
        p_tfs = sc["setup"]["player_tfs"]
        e_tfs = sc["setup"]["enemy_tfs"]
        tot_tfs = len(p_tfs) + len(e_tfs)
        if tot_tfs < prev_total_tfs:
            solo_errors.append(f"Scenario {sc['num']} total TFs {tot_tfs} < previous {prev_total_tfs}")
        prev_total_tfs = tot_tfs

        blob = json.dumps(sc, ensure_ascii=False)
        for hid in set(re.findall(r"`(\d{4})`", blob)):
            if hid in ("1935", "1939", "1940", "1941", "1942", "1000", "2500", "3000"):
                continue
            if hid not in hexes:
                solo_errors.append(f"Sc#{sc['num']} unknown hex {hid}")

        if len(sc["action_table"]["rows"]) != 6:
            solo_errors.append(f"Sc#{sc['num']} action_table rows != 6")
        if len(sc["debriefing"]) != 5:
            solo_errors.append(f"Sc#{sc['num']} debriefing rows != 5")

        # v3.0 physical 10mm cube supply caps: Red <= 32, Black <= 8, Blue <= 30, White <= 36 (106 total)
        cube_totals = {"紅": 0, "黑": 0, "藍": 0, "白": 0}
        for tf in p_tfs + e_tfs:
            mc = re.search(r"`?(\d+)`?\s*顆([紅黑藍白])", tf["cubes"])
            if mc:
                cube_totals[mc.group(2)] += int(mc.group(1))
        if cube_totals["紅"] > 32 or cube_totals["黑"] > 8 or cube_totals["藍"] > 30 or cube_totals["白"] > 36:
            solo_errors.append(f"Sc#{sc['num']} exceeds v3.0 106-cube supply: {cube_totals}")

        solo_summary.append({
            "num": sc["num"],
            "code": sc["code"],
            "title": sc["title"],
            "date": sc["date"],
            "kind": "假想" if "假想" in sc["kind"] else "史實",
            "tfs": f"{len(p_tfs)}v{len(e_tfs)} ({tot_tfs}隊)",
            "cubes": cube_totals,
        })

    ok = not bad_hex_refs and not weather_leaks and not event_card_leaks and not solo_errors
    return ok, {
        "bad_hex_refs": bad_hex_refs,
        "weather_leaks": weather_leaks,
        "event_card_leaks": event_card_leaks,
        "solo_errors": solo_errors,
        "solo_summary": solo_summary,
    }


# --- 3. v3.0 Overland Cube-Scale Time-Lapse MP vs Pure 1d6 Cross-River Time-Lapse Simulation ---
def simulate_timelapse_and_river_1d6(trials=10000):
    rng = random.Random(19350321)
    profiles = [
        ("黑木塊游擊支隊（3 黑塊 ≈ 900人）", "black", 3, False),
        ("陳賡幹部先遣團（3 紅塊 ≈ 3,000人）", "red", 3, False),
        ("羅炳輝紅九軍團（4 紅塊 ≈ 4,000人）", "red", 4, False),
        ("彭德懷紅三軍團（6 紅塊 ≈ 6,000人）", "red", 6, False),
        ("林彪紅一軍團（8 紅塊 ≈ 8,000人）", "red", 8, False),
        ("王家烈黔軍縱隊（5 白塊 ≈ 1.25萬人）", "white", 5, False),
        ("郭勛祺川軍主力（8 白塊 ≈ 2.0萬人）", "white", 8, False),
        ("吳奇偉中央軍（8 藍塊 ≈ 2.4萬人）", "blue", 8, False),
        ("周渾元中央重兵（12 藍塊 ≈ 3.6萬人）", "blue", 12, False),
    ]

    rows = []
    for label, stick, cubes, bag in profiles:
        mp = timelapse_mp_v3(stick, cubes, bag)
        is_black = stick == "black"
        overland_removed_sum = 0
        river_removed_sum = 0
        clear_4stick_river_1roll = 0

        for _ in range(trials):
            # Overland Time Lapse on mixed Guizhou terrain (38% off-road uphill 2 MP, 62% flat/downhill/road 1 MP)
            rem = mp
            pulled = 0
            while rem > 0 and pulled < 15:
                cost = 1 if (is_black or rng.random() < 0.62) else 2
                if rem >= cost:
                    rem -= cost
                    pulled += 1
                else:
                    break
            overland_removed_sum += pulled

            # Cross-River Time Lapse: pure 1d6 MP! (e.g., 4-stick river trajectory with 1 uphill bank [1, 1, 2, 1] = 5 MP to collapse to Station)
            rmp = d6(rng)
            r_pulled = 0
            bank_costs = [1, 1, 1 if is_black else 2, 1]
            for c in bank_costs:
                if rmp >= c:
                    rmp -= c
                    r_pulled += 1
                else:
                    break
            river_removed_sum += r_pulled
            if r_pulled == 4:
                clear_4stick_river_1roll += 1

        rows.append({
            "label": label,
            "cubes": cubes,
            "mp": mp,
            "echelons": math.ceil(cubes / 3),
            "avg_overland_sticks": round(overland_removed_sum / trials, 2),
            "avg_river_sticks": round(river_removed_sum / trials, 2),
            "river_station_1roll_pct": round(clear_4stick_river_1roll / trials * 100, 1),
        })
    return rows


# --- 4. Option A Multi-Echelon (1-3 Cubes/Stack) 3-Zone Battle Board Monte Carlo ---
def build_echelons(cubes: int, stick: str, init_zone: int, init_cover: int):
    echs = []
    rem = cubes
    idx = 0
    while rem > 0:
        c = min(3, rem)
        rem -= c
        echs.append({
            "cubes": c,
            "stick": stick,
            "zone": init_zone,
            "cover": init_cover,
            "has_leader": idx == 0,
            "flank_used": False,
        })
        idx += 1
    return echs


def battle_range_mode(z_a: int, z_b: int) -> str:
    if z_a == 0 and z_b == 0:
        return "EXTREME"  # 3d6 low2
    if z_a == 0 or z_b == 0:
        return "LONG"     # 2d6 (Atlantic Chase p. 57: Far <-> Close is LONG!)
    if z_a == 1 and z_b == 1:
        return "SHORT"    # 2d6
    return "POINT_BLANK"  # 3d6 high2


def simulate_multi_echelon_battle(
    red_cubes, red_stick, red_tac,
    kmt_cubes, kmt_stick, kmt_tac,
    rounds=3, kmt_init_cover=0, surprise_red=False, red_try_breakaway_r1=False, trials=2500
):
    rng = random.Random(20261226 + red_cubes * 37 + kmt_cubes * 19 + kmt_init_cover * 11)
    red_mp = timelapse_mp_v3(red_stick, red_cubes)
    kmt_mp = timelapse_mp_v3(kmt_stick, kmt_cubes)

    rw = kw = dr = brk = 0
    r_loss_sum = k_loss_sum = 0

    for _ in range(trials):
        r_echs = build_echelons(red_cubes, red_stick, 0, 0)
        k_echs = build_echelons(kmt_cubes, kmt_stick, 1 if surprise_red else 0, 0 if surprise_red else kmt_init_cover)

        def volley(att_echs, def_echs, att_tac, def_mp):
            hits = []
            alive_defs = [e for e in def_echs if e["cubes"] > 0]
            if not alive_defs:
                return hits
            for ae in att_echs:
                if ae["cubes"] <= 0:
                    continue
                tgt = sorted(alive_defs, key=lambda x: (-x["zone"], x["cubes"]))[0]
                rmode = battle_range_mode(ae["zone"], tgt["zone"])
                roll_v = (
                    roll_3d6_low2(rng) if rmode == "EXTREME"
                    else roll_3d6_high2(rng) if rmode == "POINT_BLANK"
                    else roll_2d6(rng)
                )
                blue_mod = 1 if (ae["stick"] == "blue" and rmode in ("EXTREME", "LONG")) else 0
                black_mod = -1 if ae["stick"] == "black" else 0
                ldr_mod = att_tac if ae["has_leader"] else 0
                slow_mod = 1 if def_mp <= 2 else (1 if (def_mp == 3 and rmode in ("SHORT", "POINT_BLANK")) else 0)
                tot = roll_v + ae["cubes"] + blue_mod + black_mod + ldr_mod + slow_mod - (1 if ae["cover"] > 0 else 0) - tgt["cover"]
                dmg = 2 if tot >= 12 else (1 if tot >= 9 else 0)
                hits.append((tgt, dmg))
            return hits

        def apply_hits(hits_list, echs):
            for tgt, dmg in hits_list:
                if dmg > 0 and tgt["cubes"] > 0:
                    tgt["cubes"] = max(0, tgt["cubes"] - dmg)
            if not any(e["cubes"] > 0 and e["has_leader"] for e in echs):
                surv = [e for e in echs if e["cubes"] > 0]
                if surv:
                    surv[0]["has_leader"] = True

        for r_no in range(1, rounds + 1):
            if not any(e["cubes"] > 0 for e in r_echs) or not any(e["cubes"] > 0 for e in k_echs):
                break
            if surprise_red and r_no == 1:
                rh = volley(r_echs, k_echs, red_tac, kmt_mp)
                apply_hits(rh, k_echs)
                kh = volley(k_echs, r_echs, kmt_tac, red_mp)
                apply_hits(kh, r_echs)
            else:
                rh = volley(r_echs, k_echs, red_tac, kmt_mp)
                kh = volley(k_echs, r_echs, kmt_tac, red_mp)
                apply_hits(rh, k_echs)
                apply_hits(kh, r_echs)

            # Step 2: Red Close Assault
            if red_stick == "red" and red_tac >= 1 and not red_try_breakaway_r1:
                slow_pen = 2 if kmt_mp <= 2 else (1 if kmt_mp == 3 else 0)
                for re_ech in r_echs:
                    if re_ech["cubes"] > 0 and not re_ech["flank_used"] and re_ech["cover"] == 0 and re_ech["zone"] >= 1:
                        t_cands = [ke for ke in k_echs if ke["cubes"] > 0 and ke["zone"] >= 1]
                        if not t_cands:
                            break
                        re_ech["flank_used"] = True
                        ar = roll_2d6(rng) + slow_pen + (1 if re_ech["has_leader"] else 0)
                        fdmg = 2 if ar >= 11 else (1 if ar == 10 else 0)
                        if fdmg > 0:
                            t_cands[0]["cubes"] = max(0, t_cands[0]["cubes"] - fdmg)

            if not any(e["cubes"] > 0 for e in r_echs) or not any(e["cubes"] > 0 for e in k_echs):
                break

            # Step 3 & 4: Maneuver & Break Away
            if red_try_breakaway_r1:
                for re_ech in r_echs:
                    if re_ech["cubes"] > 0:
                        re_ech["zone"] = 0
                        re_ech["cover"] = 1
                all_far = 2
                enemy_near = -1 if any(ke["cubes"] > 0 and ke["zone"] >= 1 for ke in k_echs) else 0
                if roll_2d6(rng) + all_far + enemy_near >= 9:
                    brk += 1
                    break
            else:
                for ke in k_echs:
                    if ke["cubes"] > 0:
                        ke["cover"] = 1 if kmt_init_cover >= 2 else 0
                        if kmt_init_cover < 2:
                            ke["zone"] = min(1, ke["zone"] + 1)
                for re_ech in r_echs:
                    if re_ech["cubes"] > 0:
                        re_ech["cover"] = 0
                        re_ech["zone"] = min(2, re_ech["zone"] + 1)

        rem_r = sum(e["cubes"] for e in r_echs)
        rem_k = sum(e["cubes"] for e in k_echs)
        rl = red_cubes - rem_r
        kl = kmt_cubes - rem_k
        r_loss_sum += rl
        k_loss_sum += kl
        if kl > rl:
            rw += 1
        elif rl > kl:
            kw += 1
        else:
            dr += 1

    return {
        "red_win_pct": round(rw / trials * 100, 1),
        "kmt_win_pct": round(kw / trials * 100, 1),
        "draw_pct": round(dr / trials * 100, 1),
        "red_cube_loss": round(r_loss_sum / trials, 2),
        "kmt_cube_loss": round(k_loss_sum / trials, 2),
        "escape_pct": round(brk / trials * 100, 1),
    }


def main():
    topo_ok, topo = validate_topology()
    doc_ok, doc = validate_docs_and_scenarios(topo["hexes"])
    tl_stats = simulate_timelapse_and_river_1d6(10000)

    battles = [
        ("林彪紅一軍團(8紅塊=3+3+2梯隊,+2,4MP) vs 王家烈黔軍(5白塊=3+2梯隊,-1,3MP｜婁山關)",
         simulate_multi_echelon_battle(8, "red", 2, 5, "white", -1, rounds=3, kmt_init_cover=1)),
        ("林彭主力奇襲(8紅塊=3+3+2梯隊,+2,SURP) vs 吳奇偉縱隊(8藍塊=3+3+2梯隊,+2｜遵義老鴉山)",
         simulate_multi_echelon_battle(8, "red", 2, 8, "blue", 2, rounds=3, surprise_red=True)),
        ("彭德懷紅三軍團(6紅塊=3+3梯隊,+2) 強攻 周渾元碉堡重兵(12藍塊=4×3梯隊,+1｜魯班場築碉-2)",
         simulate_multi_echelon_battle(6, "red", 2, 12, "blue", 1, rounds=3, kmt_init_cover=2)),
        ("川南游擊隊(3黑塊=1梯隊,+1,6MP) 襲擾周渾元重兵(12藍塊,2MP｜遠區掩護 2d6+2≥9 脫離!)",
         simulate_multi_echelon_battle(3, "black", 1, 12, "blue", 1, rounds=3, kmt_init_cover=2, red_try_breakaway_r1=True)),
    ]

    lines = [
        "# 《四渡赤水》v3.0（雙端無方向 15 木條・四色 106 顆真實兵力木塊・時間推移跨河 1d6・梯隊分堆野戰版）驗證與模擬報告",
        "",
        "## 一、375 格版圖拓撲、106 顆兵力木塊上限與跨檔一致性驗證",
        f"- 網格與實體規格：**{topo['hex_count']} 格**（25×15，對邊距 `35.0 mm`，幾何誤差 `{len(topo['geo_errors'])}`，25mm 木條適配 `{topo['stick_fit_ok']}`）",
        f"- 七大格邊水系與公路：**{topo['ferry_count']} 處渡口木橋**、**{topo['impassable_count']} 條禁跨河邊**、**{topo['hw_edge_count']} 條合法公路邊**、孤立格 `{len(topo['unreachable'])}`",
        f"- 跨檔一致性檢查（零天氣・零事件卡・106 顆木塊配件上限校驗）：無效格號 **`{len(doc['bad_hex_refs'])}`**｜殘留天候檢定 **`{len(doc['weather_leaks'])}`**｜殘留事件卡 **`{len(doc['event_card_leaks'])}`**｜12 單人劇本錯誤 **`{len(doc['solo_errors'])}`**",
        "",
        "## 二、12 個單人劇本四色 `10mm` 木塊耗用全量校驗（配件池：紅 32／黑 8／藍 30／白 36）",
        "| 劇本 | 代號 | 劇本標題 | 歷史時空 | 性質 | 縱隊規模 | 開局明置木塊(紅/黑/藍/白) |",
        "|:---:|:---:|---|---|:---:|:---:|:---:|",
    ]
    for ss in doc["solo_summary"]:
        cb = ss["cubes"]
        lines.append(
            f"| **#{ss['num']:02d}** | `{ss['code']}` | {ss['title']} | {ss['date']} | {ss['kind']} | `{ss['tfs']}` | `{cb['紅']}/{cb['黑']}/{cb['藍']}/{cb['白']}` |"
        )

    lines.extend([
        "",
        "## 三、四色木塊規模【時間推移 MP】vs【跨河純 `1d6` MP】拔除木條模擬（10,000 次）",
        "| 縱隊編制（真實兵力規模） | 木塊數（野戰梯隊數） | 未跨河移除 `MP` | 混合山地單次平均拔除木條 | 跨河擲 `1d6` 平均拔除木條 | 4 根跨河陡岸軌跡一次收清為圓柱% |",
        "|---|:---:|:---:|:---:|:---:|:---:|",
    ])
    for r in tl_stats:
        lines.append(
            f"| {r['label']} | `{r['cubes']} 塊 ({r['echelons']}梯隊)` | **`{r['mp']} MP`** | `{r['avg_overland_sticks']}` 根 | `{r['avg_river_sticks']}` 根 | `{r['river_station_1roll_pct']}%` |"
        )

    lines.extend([
        "",
        "## 四、方案 A【1–3 塊分堆梯隊制】三區山地野戰蒙地卡羅模擬（每組 2,500 場）",
        "| 對陣組合 | 紅方戰果占優% | 國方戰果占優% | 平手% | 紅均損木塊 | 國均損木塊 | 首輪成功脫離% |",
        "|---|:---:|:---:|:---:|:---:|:---:|:---:|",
    ])
    for bname, bres in battles:
        lines.append(
            f"| {bname} | **`{bres['red_win_pct']}%`** | `{bres['kmt_win_pct']}%` | `{bres['draw_pct']}%` | `{bres['red_cube_loss']}` 塊 | `{bres['kmt_cube_loss']}` 塊 | `{bres['escape_pct']}%` |"
        )

    REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    assert topo_ok, f"TOPOLOGY FAILED: {topo}"
    assert doc_ok, f"DOCS FAILED: {doc}"
    print("V3.0 MULTI-ECHELON & TIME-LAPSE VALIDATION PASSED!")
    for r in tl_stats:
        print(f"  TL [{r['label']}]: {r['mp']} MP -> overland {r['avg_overland_sticks']} sticks, river(1d6) {r['avg_river_sticks']} sticks")
    for bname, bres in battles:
        print(f"  BATTLE [{bname[:24]}...]: red={bres['red_win_pct']}% (-{bres['red_cube_loss']}c vs -{bres['kmt_cube_loss']}c) esc={bres['escape_pct']}%")


if __name__ == "__main__":
    main()
