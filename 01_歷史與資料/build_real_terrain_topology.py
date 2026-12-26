#!/usr/bin/env python3
"""Build real-elevation 375-hex (25x15 flat-top odd-q) topology for 《四渡赤水》 v2.0
sized for Clean Table-Free Landscape ISO A1 (841x594 mm @ 300 DPI = 9933x7016 px)
with 35.0 mm flat-to-flat hexes matching GMT Atlantic Chase (22"x34", 25 mm wooden trajectory sticks inside hexes).

Uses all 40 cached NASA SRTM / Mapzen Terrarium DEM tiles (z=8, x=199..206, y=105..109).
Outputs:
  01_歷史與資料/map_topology_v2.json
"""
import json
import math
import sys
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "05_原型與輸出"))
import prototype_clean_a1_and_campaigns as proto

OUT_JSON = Path(__file__).resolve().parent / "map_topology_v2.json"

LEVEL_NAMES = {
    0: "0級_盆地平原",
    1: "1級_河谷淺丘",
    2: "2級_高原一層",
    3: "3級_高原二層",
    4: "4級_高山峻嶺",
    5: "5級_烏蒙高嶺",
    6: "6級_烏蒙高峰",
    7: "7級_西康極峰",
}

STRATEGIC_TAGS = {
    "1602": "kmt_hq_chongqing",
    "1610": "kmt_hq_guiyang",
    "0515": "kmt_hq_kunming",
    "1708": "zunyi_core",
    "1707": "loushanguan_pass",
    "1505": "tucheng_battle",
    "1506": "taipingdu_core",
    "1507": "maotai_core",
    "1607": "gouba_lubanchang",
    "1508": "daguxinchang",
    "1206": "zhaxi_reorg",
    "1104": "yangtze_yibin",
    "1304": "yangtze_luzhou",
    "1403": "yangtze_hejiang",
    "1201": "sichuan_north_goal",
    "2407": "hunan_east_goal",
    "2508": "hunan_zhijiang_goal",
    "0411": "jinsha_jiaopingdu",
    "0212": "jinsha_longjiedu",
    "0410": "xikang_huili_goal",
    "0406": "xikang_xichang_goal",
}


def province_of(lon, lat):
    if lon < 103.05 and lat > 26.25:
        return "西康"
    if lon >= 109.18 and lat <= 28.75:
        return "湖南"
    if lon < 104.05 and lat <= 27.85:
        return "雲南"
    if lon < 105.35 and 27.25 < lat <= 27.88:
        return "雲南"
    if lon < 104.58 and lat <= 27.25:
        return "雲南"
    if lat >= 28.78:
        return "四川"
    if lon <= 105.95 and lat >= 27.88:
        return "四川"
    if 106.00 <= lon <= 108.85 and lat >= 28.92:
        return "四川"
    return "貴州"


def main():
    (
        hexes_raw, _ghosts, centers, lm, rivers_raw,
        highway_splines, pass_road_pose, _sh_im, _srtm_lv_im, _frac_im,
    ) = proto.build_world()

    # Reconstruct exact highway corridors & edges
    impassable = set()
    ferry_pairs = set()
    for r in rivers_raw:
        for f in r["ferries"]:
            ferry_pairs.add(tuple(sorted(f["pair"])))
        for _ve, hp in r["edge_pairs"]:
            e = tuple(sorted(hp))
            if e not in ferry_pairs:
                impassable.add(e)

    # Check if any top/corner hexes across major rivers are cut off; if so, add local ferry crossing so all 375 hexes connect!
    def find_unreachable(start_hid, allowed_set=None):
        pool = allowed_set if allowed_set is not None else set(hexes_raw.keys())
        q = deque([start_hid])
        seen = {start_hid}
        while q:
            cur = q.popleft()
            for nb in hexes_raw[cur]["neighbors"]:
                if nb not in pool or nb in seen:
                    continue
                if tuple(sorted((cur, nb))) in impassable:
                    continue
                seen.add(nb)
                q.append(nb)
        return sorted(pool - seen)

    # Ensure 100% global reachability (e.g. NE corner across lower Yangtze at Fuling or NW across upper Minjiang)
    extra_ferries = []
    while True:
        unr = find_unreachable("1708")
        if not unr:
            break
        # Find shortest river edge bridging reachable -> unreachable
        reached = set(hexes_raw.keys()) - set(unr)
        bridged = False
        for r in rivers_raw:
            for _ve, hp in r["edge_pairs"]:
                a, b = hp
                if (a in reached and b in unr) or (b in reached and a in unr):
                    e = tuple(sorted((a, b)))
                    impassable.discard(e)
                    ferry_pairs.add(e)
                    mx = 0.5 * (centers[a][0] + centers[b][0])
                    my = 0.5 * (centers[a][1] + centers[b][1])
                    fname = "涪陵江渡" if r["name"] == "金沙江—長江" else f"{r['name'][:2]}便渡"
                    r["ferries"].append({
                        "name": fname, "kind": "highway", "pair": e,
                        "mid": (mx, my), "river_tangent": (0.7, -0.7),
                    })
                    extra_ferries.append((r["name"], fname, e))
                    bridged = True
                    break
            if bridged:
                break
        if not bridged:
            raise RuntimeError(f"Cannot bridge unreachable hexes: {unr}")

    def bfs_hw(a, b):
        q = deque([(a, [a])])
        seen = {a}
        while q:
            cur, p = q.popleft()
            if cur == b:
                return p
            for nb in sorted(
                hexes_raw[cur]["neighbors"],
                key=lambda k: math.hypot(hexes_raw[k]["x"] - hexes_raw[b]["x"], hexes_raw[k]["y"] - hexes_raw[b]["y"]),
            ):
                if tuple(sorted((cur, nb))) in impassable:
                    continue
                if nb not in seen:
                    seen.add(nb)
                    q.append((nb, p + [nb]))
        return [a]

    corridor_names = [
        "川黔公路", "滇黔公路", "湘黔公路", "成渝川南線", "川江沿江線", "瀘敘古支線", "渝湘酉秀線"
    ]
    highways_1935 = []
    hw_hex_set = set()
    for c_name, chain in zip(corridor_names, proto.HIGHWAY_CHAINS):
        valid = [lm[n] for n in chain if n in lm]
        edges = []
        hex_seq = []
        for i in range(len(valid) - 1):
            sub = bfs_hw(valid[i], valid[i + 1])
            for j in range(len(sub) - 1):
                e = sorted([sub[j], sub[j + 1]])
                edges.append(e)
                impassable.discard(tuple(e))
                hw_hex_set.update(e)
            if not hex_seq:
                hex_seq.extend(sub)
            else:
                hex_seq.extend(sub[1:])
        highways_1935.append({"name": c_name, "waypoints": chain, "hex_path": hex_seq, "edges": edges})

    # Format rivers JSON
    rivers_out = []
    type_map = {
        "breakout": "breakout_crossing",
        "ferry": "historical_crossing",
        "highway": "highway_ferry",
    }
    for r in rivers_raw:
        f_set = {tuple(sorted(f["pair"])) for f in r["ferries"]}
        is_fordable_river = proto.river_tier(r["name"]) == "he"  # 赤水河 (河) allows unbridged fording (triggers 1d6); all 6 江 strictly prohibit non-ferry crossings!
        raw_non_ferry = [
            list(hp) for _ve, hp in r["edge_pairs"]
            if tuple(sorted(hp)) in impassable and tuple(sorted(hp)) not in f_set
        ]
        imp_list = [] if is_fordable_river else raw_non_ferry
        unbridged_list = raw_non_ferry if is_fordable_river else []
        f_out = []
        for f in r["ferries"]:
            f_out.append({
                "name": f["name"],
                "pair": list(f["pair"]),
                "type": type_map.get(f["kind"], "historical_crossing"),
                "mid_px": [round(f["mid"][0], 1), round(f["mid"][1], 1)],
            })
        rivers_out.append({
            "name": r["name"],
            "tier": proto.river_tier(r["name"]),
            "can_ford_unbridged": is_fordable_river,
            "is_major": r["is_major"],
            "impassable_edges": imp_list,
            "unbridged_river_edges": unbridged_list,
            "ferries": f_out,
        })

    # Format 375 hexes
    hex_list = []
    for c in range(1, proto.COLS + 1):
        for r in range(1, proto.ROWS + 1):
            hid = f"{c:02d}{r:02d}"
            h = hexes_raw[hid]
            lv = h["level"]
            prov = province_of(h["lon"], h["lat"])
            hex_list.append({
                "id": hid,
                "col": c,
                "row": r,
                "x_px": round(h["x"], 2),
                "y_px": round(h["y"], 2),
                "lon": round(h["lon"], 4),
                "lat": round(h["lat"], 4),
                "elev_mean_m": h["elev"],
                "elevation_level": lv,
                "terrain_tier": LEVEL_NAMES[lv],
                "name": h["name"],
                "province": prov,
                "city_box": bool(h["city"]),
                "airbase": bool(h["air"]),
                "is_pass": bool(h["pass"]),
                "highway": hid in hw_hex_set,
                "is_peak": lv >= 4,
                "basin_exposed": lv == 0,
                "kmt_offroad_slow": (lv >= 4) and (hid not in hw_hex_set),
                "permanent_fog": (lv >= 5) and (not bool(h["air"])),
                "strategic_tag": STRATEGIC_TAGS.get(hid, ""),
                "neighbors": sorted(h["neighbors"]),
            })

    # Define 4 Mini-Campaigns + 1 Full Open Sandbox Grand Campaign (no boxes drawn on map; documented here & on Player Aid!)
    mini_campaigns = [
        {
            "id": "MC1",
            "title": "小型戰役一｜北渡迷局：土城青槓坡與一渡赤水",
            "period": "1935.1.19 – 2.14",
            "col_range": [10, 19],
            "row_range": [1, 8],
            "hex_count": 80,
            "start_hex": "1505",
            "key_targets": ["1206", "1103", "1201", "1402"],
            "open_choices": [
                "史實西轉線：土城（1505）脫離川軍合圍，經土城渡／猿猴場渡一渡赤水赴扎西（1206）完成整編",
                "破局北渡線：誘開川軍江防，於宜賓（1104）／瀘州（1304）／合江（1403）奪船北渡長江挺進自貢（1103）或內江（1201）",
            ],
        },
        {
            "id": "MC2",
            "title": "小型戰役二｜雄關漫道：二渡赤水與遵義大捷",
            "period": "1935.2.15 – 3.15",
            "col_range": [11, 21],
            "row_range": [4, 11],
            "hex_count": 88,
            "start_hex": "1206",
            "key_targets": ["1707", "1708", "1508", "1308"],
            "open_choices": [
                "史實東擊線：自太平渡（1506）／茅台（1507）二渡赤水，奇襲婁山關（1707）、二占遵義（1708），於烏江渡北岸重創吳奇偉縱隊",
                "黔西根據地線：攻占打鼓新場（1508）、大定（1408）與畢節（1308），建立川滇黔邊根據地",
            ],
        },
        {
            "id": "MC3",
            "title": "小型戰役三｜調虎離山：三渡四渡與貴陽／黔東抉擇",
            "period": "1935.3.16 – 4.15",
            "col_range": [12, 25],
            "row_range": [4, 13],
            "hex_count": 140,
            "start_hex": "1708",
            "key_targets": ["1610", "1411", "2407", "2305"],
            "open_choices": [
                "史實調虎線：茅台三渡誘敵西進 → 太平渡四渡折返南越烏江（留紅九軍團於馬鬃嶺 1808 空城計）→ 威逼貴陽（1610）調出滇軍後西出安順（1411）",
                "東出湘西會師線：趁國軍主力西調，東渡思南（2107）／沿河（2105），越梵淨山（2207）入銅仁（2407）／秀山（2305）會師紅二、六軍團",
                "奇襲貴陽線：若貴陽城防空虛，直接強攻奪取貴陽行營（1610）",
            ],
        },
        {
            "id": "MC4",
            "title": "小型戰役四｜戰略輕騎：威逼昆明與巧渡金沙江",
            "period": "1935.4.10 – 5.9",
            "col_range": [1, 17],
            "row_range": [6, 15],
            "hex_count": 170,
            "start_hex": "1609",
            "key_targets": ["0515", "0411", "0212", "0410", "0406"],
            "open_choices": [
                "史實南迂迴線：越關嶺鐵索橋（1312）疾馳滇東曲靖（0813）、威逼昆明（0515），急轉北上自皎平渡（0411）／龍街渡（0212）渡江入會理（0410）",
                "烏蒙山霧捷徑線：借畢節（1308）—威寧（0909）—昭通（0808）永久山霧掩護，直撲巧家洪門渡（0611）／蒙姑渡搶渡金沙江北上西昌（0406）",
            ],
        },
        {
            "id": "GC",
            "title": "完整大戰役｜長征轉折：川黔滇湘 375 格開放戰略沙盒",
            "period": "1935.1.19 – 5.15",
            "col_range": [1, 25],
            "row_range": [1, 15],
            "hex_count": 375,
            "start_hex": "1708",
            "key_targets": ["1201", "2407", "1308", "0410", "0406"],
            "open_choices": [
                "方向 A（北渡長江入川）：奪取宜賓／瀘州／合江／江津渡口北上內江（1201）或合川（1501）會師紅四方面軍",
                "方向 B（東出黔東湘西）：東渡烏江思南／沿河，出銅仁（2407）／秀山（2305）／芷江（2508）會師紅二、六軍團",
                "方向 C（川滇黔邊根據地）：控制遵義（1708）、婁山關（1707）、打鼓新場（1508）、畢節（1308）、扎西（1206）並累積高戰役 VP",
                "方向 D（西南大迂迴渡金沙江）：調虎貴陽（1610）、威逼昆明（0515）或穿烏蒙山霧，巧渡金沙江入會理（0410）／西昌（0406）",
            ],
        },
    ]

    # Verify every mini-campaign's start_hex can reach ALL its key_targets strictly WITHIN that mini-campaign's sub-grid!
    for mc in mini_campaigns:
        c0, c1 = mc["col_range"]
        r0, r1 = mc["row_range"]
        sub_pool = {f"{c:02d}{r:02d}" for c in range(c0, c1 + 1) for r in range(r0, r1 + 1)}
        assert len(sub_pool) == mc["hex_count"]
        unr_sub = set(find_unreachable(mc["start_hex"], allowed_set=sub_pool))
        for kt in mc["key_targets"]:
            assert kt in sub_pool, f"{mc['id']} target {kt} outside sub_pool"
            assert kt not in unr_sub, f"{mc['id']} target {kt} unreachable inside sub-grid from {mc['start_hex']}"

    historical_checkpoints = [
        {"step": 1, "name": "遵義出發", "hex": "1708"},
        {"step": 2, "name": "土城青槓坡與一渡赤水", "hex": "1505"},
        {"step": 3, "name": "扎西整編", "hex": "1206"},
        {"step": 4, "name": "太平渡二渡赤水", "hex": "1506"},
        {"step": 5, "name": "婁山關大捷", "hex": "1707"},
        {"step": 6, "name": "二占遵義", "hex": "1708"},
        {"step": 7, "name": "苟壩與魯班場", "hex": "1607"},
        {"step": 8, "name": "茅台三渡赤水", "hex": "1507"},
        {"step": 9, "name": "太平渡四渡南折", "hex": "1506"},
        {"step": 10, "name": "南渡烏江威逼貴陽", "hex": "1610"},
        {"step": 11, "name": "越關嶺疾馳滇東尋甸", "hex": "0613"},
        {"step": 12, "name": "皎平渡巧渡金沙江入會理", "hex": "0410"},
    ]

    out_data = {
        "meta": {
            "title": "四渡赤水 v2.0 橫式 ISO A1 純淨擴大戰略地形版圖（375 格）",
            "version": "2.1-clean-a1-375",
            "cols": proto.COLS,
            "rows": proto.ROWS,
            "hex_count": len(hex_list),
            "paper_format": "ISO A1 Landscape (841 x 594 mm @ 300 DPI = 9933 x 7016 px)",
            "tables_location": "All tables, battle board, and city garrison boxes moved off-map to 6-page A4 Player Aid Cards",
            "projection": {
                "type": "Conformal 1:1 Flat-Top Odd-Q",
                "canvas_w_px": proto.W_A1,
                "canvas_h_px": proto.H_A1,
                "map_box_px": list(proto.MAP_BOX),
                "hex_flat_mm": 35.0,
                "stick_mm": 25.0,
                "dy_px": round(proto.DY_PX, 6),
                "r_px": round(proto.R_PX, 6),
                "lon0": proto.LON0,
                "lat0": proto.LAT0,
                "lat_span_deg": proto.LAT_SPAN,
                "approx_km_per_hex": 38.7,
                "lon_range": [round(proto.xy_to_ll(proto.MAP_BOX[0], 0)[0], 3), round(proto.xy_to_ll(proto.MAP_BOX[2], 0)[0], 3)],
                "lat_range": [round(proto.xy_to_ll(0, proto.MAP_BOX[3])[1], 3), round(proto.xy_to_ll(0, proto.MAP_BOX[1])[1], 3)],
            },
            "elevation_levels": [
                {"level": lv, "range": rng, "rgb": list(rgb), "label": title, "effect": eff}
                for lv, rng, rgb, title, eff in proto.LEVEL_SPECS
            ],
        },
        "mini_campaigns": mini_campaigns,
        "historical_checkpoints": historical_checkpoints,
        "rivers": rivers_out,
        "highways_1935": highways_1935,
        "hexes": hex_list,
    }

    OUT_JSON.write_text(json.dumps(out_data, ensure_ascii=False, indent=2), encoding="utf-8")
    named_cnt = sum(1 for h in hex_list if h["name"])
    ferry_cnt = sum(len(r["ferries"]) for r in rivers_out)
    imp_cnt = sum(len(r["impassable_edges"]) for r in rivers_out)
    print(f"TOPOLOGY SAVED: {OUT_JSON} | {len(hex_list)} hexes ({named_cnt} named), {len(rivers_out)} rivers, {ferry_cnt} ferries (extra={extra_ferries}), {imp_cnt} impassable hexsides, 5 campaigns verified!")


if __name__ == "__main__":
    main()
