#!/usr/bin/env python3
"""Prototype visual test script (does NOT alter official topology, rules, or print PDFs):
  A. 05_原型與輸出/原型測試_局部區域_格邊河流與高程分色.png
     - Core battle zone: cols 06..13 x rows 01..07 (56 hexes) at crisp high resolution
     - 6-tier solid hypsometric hex fills + elevation step bevels + mountain/fog accents
     - TRUE HEXSIDE RIVERS snapped along shared hex edges (rounded joints, zero breaks!)
     - Ferry bridges & breakout stars placed perpendicular across river hexsides
     - Right-side compact legend strip + 1:1 25mm stick inside 35mm hex illustration
  B. 05_原型與輸出/原型測試_直式A1整體配置草圖.png
     - Full ISO A1 Portrait (594x841 mm = 7016x9933 px @ 300 DPI) layout preview scaled to 1800w
"""
import json
import math
import random
from collections import defaultdict
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
MAP_JSON = ROOT / "01_歷史與資料" / "map_topology_v2.json"
OUT_DIR = ROOT / "05_原型與輸出"
OUT_DIR.mkdir(parents=True, exist_ok=True)

FONT_SONG = "/System/Library/Fonts/Supplemental/Songti.ttc"
FONT_HEI = "/System/Library/Fonts/STHeiti Medium.ttc"
FONT_NUM = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"

_FC = {}


def f_song(sz):
    k = ("s", sz)
    if k not in _FC:
        _FC[k] = ImageFont.truetype(FONT_SONG, sz, index=2)
    return _FC[k]


def f_hei(sz):
    k = ("h", sz)
    if k not in _FC:
        _FC[k] = ImageFont.truetype(FONT_HEI, sz, index=0)
    return _FC[k]


def f_num(sz):
    k = ("n", sz)
    if k not in _FC:
        _FC[k] = ImageFont.truetype(FONT_NUM, sz, index=0)
    return _FC[k]


def draw_bold(d, pos, txt, font, fill, anchor=None):
    kw = {"anchor": anchor} if anchor else {}
    d.text(pos, txt, font=font, fill=fill, **kw)
    d.text((pos[0] + 1, pos[1]), txt, font=font, fill=fill, **kw)


def draw_halo_text(d, pos, txt, font, fill, halo=(248, 244, 232), r=3, anchor=None):
    kw = {"anchor": anchor} if anchor else {}
    x, y = pos
    for ox in (-r, 0, r):
        for oy in (-r, 0, r):
            if ox or oy:
                d.text((x + ox, y + oy), txt, font=font, fill=halo, **kw)
    d.text((x, y), txt, font=font, fill=fill, **kw)


# Palette (classic printed wargame aesthetic inspired by GMT / vintage military topo)
INK = (30, 24, 18)
MUTED = (88, 76, 62)
BORDER = (66, 54, 42)
GOLD = (168, 120, 34)
GOLD_LIGHT = (236, 200, 120)
RED = (168, 32, 28)
RED_SOFT = (242, 214, 206)
BLUE = (24, 68, 128)
PANEL_BG = (246, 240, 226)
ROW_ALT = (236, 228, 208)

RIVER_BANK = (22, 68, 118)
RIVER_CORE = (68, 146, 204)
RIVER_HI = (196, 232, 250)
FERRY_WOOD = (156, 92, 36)

TIER_ORDER = {
    "basin": 0,
    "valley": 1,
    "plateau": 2,
    "highland": 3,
    "wumeng": 4,
    "alpine": 5,
}
TIER_COLORS = {
    "basin": (192, 214, 178),     # <600m Sichuan Basin (exposed +1)
    "valley": (218, 222, 176),    # 600-949m river valley
    "plateau": (224, 206, 162),   # 950-1399m Guizhou plateau
    "highland": (208, 174, 130),  # 1400-1799m KMT slowdown (no highway)
    "wumeng": (178, 154, 130),    # 1800-2299m Wumeng permanent fog
    "alpine": (156, 144, 134),    # >=2300m extreme ridge + fog
}
TIER_LABELS = [
    ("basin", "< 600m 盆地低地", "空襲／搜索 +1"),
    ("valley", "600–949m 河谷階地", "標準通行"),
    ("plateau", "950–1,399m 黔北高原", "標準通行"),
    ("highland", "1,400–1,799m 高山", "國軍無公路降速"),
    ("wumeng", "1,800–2,299m 烏蒙", "永久山霧／禁空襲"),
    ("alpine", "≥ 2,300m 高寒極峰", "永久山霧／降速"),
]

# Physical A1 dimensions
PX_PER_MM = 300.0 / 25.4
A1_PW, A1_PH = 7016, 9933  # ISO A1 Portrait @ 300 DPI (594 x 841 mm)
DY_PX = 35.0 * PX_PER_MM   # 413.385827 px
R_PX = DY_PX / math.sqrt(3.0)  # 238.668416 px
DX_PX = 1.5 * R_PX             # 358.002624 px


def hex_vertices(cx, cy, r):
    return [(cx + r * math.cos(math.radians(60 * k)), cy + r * math.sin(math.radians(60 * k))) for k in range(6)]


def compute_centers(cols, rows, cx_map, cy_map, r_px, dy_px):
    out = {}
    for c in range(1, cols + 1):
        for r in range(1, rows + 1):
            x = cx_map + ((c - 1) * 1.5 - (1.5 * (cols - 1)) / 2.0) * r_px
            y = cy_map + ((r - 1) + (0.5 if (c - 1) % 2 == 1 else 0.0) - (rows - 0.5) / 2.0) * dy_px
            out[f"{c:02d}{r:02d}"] = (x, y)
    return out


def shared_edge_verts(c1, c2, r_px):
    """Exact two shared vertices of adjacent flat-top hexes."""
    va = hex_vertices(c1[0], c1[1], r_px)
    vb = hex_vertices(c2[0], c2[1], r_px)
    common = []
    for p in va:
        for q in vb:
            if math.hypot(p[0] - q[0], p[1] - q[1]) < 2.0:
                common.append(((p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0))
    return common


def extract_vertex_chain(all_edges, centers, r_px):
    """Order connected hexside river edges into a single continuous vertex polyline."""
    adj = defaultdict(list)
    pt_of = {}
    for a, b in all_edges:
        sv = shared_edge_verts(centers[a], centers[b], r_px)
        assert len(sv) == 2, f"Expected 2 shared vertices for {a}-{b}, got {sv}"
        k1 = (int(round(sv[0][0] / 3.0) * 3), int(round(sv[0][1] / 3.0) * 3))
        k2 = (int(round(sv[1][0] / 3.0) * 3), int(round(sv[1][1] / 3.0) * 3))
        pt_of[k1] = sv[0]
        pt_of[k2] = sv[1]
        adj[k1].append(k2)
        adj[k2].append(k1)

    ends = [k for k, nbrs in adj.items() if len(nbrs) == 1]
    assert len(ends) == 2, f"River hexside chain must be single simple path, got {len(ends)} endpoints"
    # Start from westernmost endpoint for consistent flow direction
    start = min(ends, key=lambda k: (pt_of[k][0], -pt_of[k][1]))
    chain = [pt_of[start]]
    prev = None
    cur = start
    while True:
        nxts = [n for n in adj[cur] if n != prev]
        if not nxts:
            break
        nxt = nxts[0]
        chain.append(pt_of[nxt])
        prev, cur = cur, nxt
    return chain


def draw_dashed(d, p1, p2, fill, width=6, dash=18, gap=14):
    x1, y1 = p1
    x2, y2 = p2
    dist = math.hypot(x2 - x1, y2 - y1)
    if dist < 1:
        return
    ux, uy = (x2 - x1) / dist, (y2 - y1) / dist
    cur = 0.0
    while cur < dist:
        nxt = min(dist, cur + dash)
        d.line([(x1 + ux * cur, y1 + uy * cur), (x1 + ux * nxt, y1 + uy * nxt)], fill=fill, width=width)
        cur += dash + gap


def draw_mountain_glyph(d, cx, cy, s, col, lw=3):
    """Crisp miniature ridge hachure glyph (keeps hex center open)."""
    pts = [
        (cx - s * 1.1, cy + s * 0.45),
        (cx - s * 0.42, cy - s * 0.45),
        (cx - s * 0.05, cy + s * 0.12),
        (cx + s * 0.38, cy - s * 0.62),
        (cx + s * 1.1, cy + s * 0.45),
    ]
    d.line(pts, fill=col, width=lw, joint="curve")


def draw_hex_map(base_im, data, centers, r_px, hex_subset=None, scale_factor=1.0, show_ferry_pills=True, show_elev=True):
    """Render 6-tier elevation hex fills, step bevels, true hexside rivers, bridges, roads & labels onto base_im."""
    W, H = base_im.size
    hex_map = {h["id"]: h for h in data["hexes"]}
    active_ids = set(hex_subset) if hex_subset else set(hex_map.keys())
    lm = data["landmarks"]

    # 1. Layer A: solid 6-tier hypsometric fills (with subtle parchment grain tint via RGBA overlay)
    d = ImageDraw.Draw(base_im)
    for hid in sorted(active_ids):
        h = hex_map[hid]
        cx, cy = centers[hid]
        col = TIER_COLORS[h["terrain_tier"]]
        d.polygon(hex_vertices(cx, cy, r_px + 0.5), fill=col)

    # Subtle paper texture blended softly over fills
    rng = random.Random(193503)
    tw, th = max(8, W // 16), max(8, H // 16)
    noise = Image.new("RGB", (tw, th))
    noise.putdata([(128 + v, 128 + v, 128 + v) for v in (rng.randint(-12, 12) for _ in range(tw * th))])
    noise = noise.resize((W, H), Image.Resampling.BILINEAR)
    # Soft tint blend (92% color, 8% subtle tooth)
    base_im = Image.blend(base_im, noise, 0.065)

    # 2. Layer B: RGBA overlay for step bevels, fog halos, mountain glyphs & crisp hex outlines
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)

    for hid in sorted(active_ids):
        h = hex_map[hid]
        cx, cy = centers[hid]
        tier = h["terrain_tier"]
        my_lv = TIER_ORDER[tier]

        # Inner cool mist rim for permanent Wumeng/Alpine fog hexes (>=1800m)
        if h["permanent_fog"]:
            verts_outer = hex_vertices(cx, cy, r_px - 3 * scale_factor)
            od.polygon(verts_outer, outline=(228, 240, 250, 175), width=max(2, int(11 * scale_factor)))
            od.polygon(hex_vertices(cx, cy, r_px - 10 * scale_factor), fill=(224, 236, 246, 38))

        # Elevation step bevel on shared edges facing LOWER neighboring hexes!
        for nb in h["neighbors"]:
            nb_lv = TIER_ORDER[hex_map[nb]["terrain_tier"]]
            if my_lv > nb_lv:
                sv = shared_edge_verts(centers[hid], centers[nb], r_px)
                if len(sv) == 2:
                    # Shift bevel segment slightly inward toward current hex center
                    dx = cx - (sv[0][0] + sv[1][0]) / 2.0
                    dy = cy - (sv[0][1] + sv[1][1]) / 2.0
                    dl = math.hypot(dx, dy)
                    nx, ny = dx / dl, dy / dl
                    diff = my_lv - nb_lv
                    bw = max(2, int((5 + diff * 2.5) * scale_factor))
                    inset = (bw * 0.65)
                    p1 = (sv[0][0] + nx * inset, sv[0][1] + ny * inset)
                    p2 = (sv[1][0] + nx * inset, sv[1][1] + ny * inset)
                    alpha = min(135, 58 + diff * 26)
                    od.line([p1, p2], fill=(64, 44, 26, alpha), width=bw)

        # Tiny discreet mountain ridge glyphs on highland/wumeng/alpine corners (leaving center pure!)
        if tier in ("highland", "wumeng", "alpine"):
            gcol = (94, 68, 42, 130) if tier == "highland" else (62, 52, 44, 155)
            gs = 16 * scale_factor
            lw = max(1, int(2.6 * scale_factor))
            draw_mountain_glyph(od, cx - r_px * 0.44, cy - r_px * 0.24, gs, gcol, lw)
            if tier in ("wumeng", "alpine"):
                draw_mountain_glyph(od, cx + r_px * 0.44, cy - r_px * 0.24, gs * 0.9, gcol, lw)

        # Subtle crisp hex border
        od.polygon(hex_vertices(cx, cy, r_px), outline=(72, 58, 44, 145), width=max(1, int(2.5 * scale_factor)))

    base_im = Image.alpha_composite(base_im.convert("RGBA"), ov).convert("RGB")
    d = ImageDraw.Draw(base_im)

    # 3. Red Army trail corridors (subtle dashed reddish brown)
    drawn_tr = set()
    for tr in data["trails_1935"]:
        for a, b in tr["edges"]:
            if a not in active_ids and b not in active_ids:
                continue
            e = tuple(sorted((a, b)))
            if e in drawn_tr:
                continue
            drawn_tr.add(e)
            draw_dashed(
                d, centers[a], centers[b],
                fill=(136, 70, 48),
                width=max(2, int(4.5 * scale_factor)),
                dash=max(6, int(16 * scale_factor)),
                gap=max(5, int(13 * scale_factor)),
            )

    # 4. Authentic 1935 highways (drawn UNDER bridges, crisp double yellow-ochre)
    drawn_hw = set()
    for hw in data["highways_1935"]:
        for a, b in hw["edges"]:
            if a not in active_ids and b not in active_ids:
                continue
            e = tuple(sorted((a, b)))
            if e in drawn_hw:
                continue
            drawn_hw.add(e)
            p1, p2 = centers[a], centers[b]
            d.line([p1, p2], fill=(104, 62, 22), width=max(4, int(14 * scale_factor)))
            d.line([p1, p2], fill=(246, 214, 134), width=max(2, int(7 * scale_factor)))

    # 5. TRUE HEXSIDE RIVERS — smooth chained polylines with circular vertex caps!
    river_labels_drawn = []
    ferry_pills = []
    for riv in data["rivers"]:
        rname = riv["name"]
        all_edges = [tuple(sorted(e)) for e in riv["impassable_edges"]] + [tuple(sorted(f["pair"])) for f in riv["ferries"]]
        chain = extract_vertex_chain(all_edges, centers, r_px)
        is_major = "長江" in rname
        w_bank = max(6, int((34 if is_major else 24) * scale_factor))
        w_core = max(4, int((22 if is_major else 15) * scale_factor))
        w_hi = max(1, int((4 if is_major else 3) * scale_factor))

        # Outer dark bank + rounded caps at every corner vertex (zero miter spikes/gaps!)
        for i in range(len(chain) - 1):
            d.line([chain[i], chain[i + 1]], fill=RIVER_BANK, width=w_bank)
        for p in chain:
            r0 = w_bank / 2.0
            d.ellipse([p[0] - r0, p[1] - r0, p[0] + r0, p[1] + r0], fill=RIVER_BANK)

        # Mid river blue + rounded caps
        for i in range(len(chain) - 1):
            d.line([chain[i], chain[i + 1]], fill=RIVER_CORE, width=w_core)
        for p in chain:
            r0 = w_core / 2.0
            d.ellipse([p[0] - r0, p[1] - r0, p[0] + r0, p[1] + r0], fill=RIVER_CORE)

        # Crisp center specular ribbon
        for i in range(len(chain) - 1):
            d.line([chain[i], chain[i + 1]], fill=RIVER_HI, width=w_hi)

        # Ferry bridges spanning straight across the river hexside (along center-to-center line!)
        for f in riv["ferries"]:
            a, b = f["pair"]
            if a not in active_ids and b not in active_ids:
                continue
            sv = shared_edge_verts(centers[a], centers[b], r_px)
            mx = (sv[0][0] + sv[1][0]) / 2.0
            my = (sv[0][1] + sv[1][1]) / 2.0
            c1, c2 = centers[a], centers[b]
            ang = math.atan2(c2[1] - c1[1], c2[0] - c1[0])
            ux, uy = math.cos(ang), math.sin(ang)   # across river (movement direction)
            nx, ny = -uy, ux                         # along river bank
            is_brk = f["type"] == "breakout_crossing"
            is_hw = f["type"] == "highway_ferry"
            bw = (34 if is_brk else 28) * scale_factor
            bh = (16 if is_brk else 13) * scale_factor
            pts = [
                (mx - ux * bw - nx * bh, my - uy * bw - ny * bh),
                (mx + ux * bw - nx * bh, my + uy * bw - ny * bh),
                (mx + ux * bw + nx * bh, my + uy * bw + ny * bh),
                (mx - ux * bw + nx * bh, my - uy * bw + ny * bh),
            ]
            # Bridge shadow + deck + side rails
            sh_pts = [(px + 2 * scale_factor, py + 2 * scale_factor) for px, py in pts]
            d.polygon(sh_pts, fill=(18, 42, 68))
            deck_col = GOLD if is_brk else ((114, 134, 92) if is_hw else FERRY_WOOD)
            rail_col = RED if is_brk else (255, 248, 230)
            d.polygon(pts, fill=deck_col)
            d.line([pts[0], pts[1]], fill=rail_col, width=max(2, int(3.5 * scale_factor)))
            d.line([pts[3], pts[2]], fill=rail_col, width=max(2, int(3.5 * scale_factor)))
            if is_brk and scale_factor >= 0.4:
                d.text((mx, my + 1), "★", font=f_hei(max(8, int(21 * scale_factor))), fill=(255, 250, 236), anchor="mm")
            if show_ferry_pills:
                # Offset label cleanly along river bank direction away from hex centers
                ferry_pills.append((mx + nx * 46 * scale_factor, my + ny * 46 * scale_factor, f["name"], is_brk, is_hw))

    # 6. River name badges placed along quiet river hexside segments inside viewport
    badge_specs = [
        ("長  江", "0802", "0903"),
        ("赤水河", "0903", "1003"),
        ("烏  江", "1205", "1306"),
        ("金沙江", "0306", "0406"),
    ]
    for txt, ha, hb in badge_specs:
        if ha not in active_ids or hb not in active_ids:
            continue
        sv = shared_edge_verts(centers[ha], centers[hb], r_px)
        if len(sv) != 2:
            continue
        bx = (sv[0][0] + sv[1][0]) / 2.0
        by = (sv[0][1] + sv[1][1]) / 2.0
        # Slight shift away from ferry bridges on 0903-1003 / 1205-1206
        if ha == "0903":
            by -= 60 * scale_factor
            bx -= 26 * scale_factor
        elif ha == "0802":
            by -= 48 * scale_factor
            bx += 12 * scale_factor
        elif ha == "1205":
            by -= 42 * scale_factor
        if scale_factor >= 0.4:
            bw, bh = 72 * scale_factor, 24 * scale_factor
            d.rounded_rectangle(
                [bx - bw, by - bh, bx + bw, by + bh],
                radius=max(4, int(14 * scale_factor)),
                fill=RIVER_BANK,
                outline=(255, 250, 238),
                width=max(1, int(2.5 * scale_factor)),
            )
            draw_bold(d, (bx, by), txt, f_song(max(10, int(25 * scale_factor))), (240, 250, 255), anchor="mm")

    # 7. Hex IDs (TOP), CLEAR CENTER (25mm wooden sticks!), Names + Elevations (BOTTOM)
    for hid in sorted(active_ids):
        h = hex_map[hid]
        cx, cy = centers[hid]

        if scale_factor >= 0.4:
            draw_halo_text(
                d, (cx, cy - 156 * scale_factor), hid,
                f_num(max(9, int(23 * scale_factor))),
                (52, 44, 34), halo=(248, 244, 232), r=max(1, int(2 * scale_factor)), anchor="mm",
            )

        if h["city_box"]:
            d.polygon(
                hex_vertices(cx, cy, r_px - 18 * scale_factor),
                outline=BLUE if hid in (lm["重慶"], lm["宜賓"], lm["瀘州"], lm["昆明"]) else RED,
                width=max(2, int(5 * scale_factor)),
            )
        if h["airbase"]:
            acx, acy = cx + 114 * scale_factor, cy - 110 * scale_factor
            ar = max(5, 26 * scale_factor)
            d.ellipse([acx - ar, acy - ar, acx + ar, acy + ar], fill=BLUE, outline=(255, 250, 238), width=max(1, int(3 * scale_factor)))
            d.line([(acx - ar * 0.58, acy), (acx + ar * 0.58, acy)], fill=(255, 250, 238), width=max(1, int(4 * scale_factor)))
            d.line([(acx, acy - ar * 0.58), (acx, acy + ar * 0.58)], fill=(255, 250, 238), width=max(1, int(4 * scale_factor)))
        if h["is_pass"]:
            pcx, pcy = cx - 108 * scale_factor, cy - 110 * scale_factor
            ps = 21 * scale_factor
            lw = max(2, int(5 * scale_factor))
            d.line([(pcx - ps, pcy - ps * 0.85), (pcx - ps * 0.25, pcy), (pcx - ps, pcy + ps * 0.85)], fill=RED, width=lw)
            d.line([(pcx + ps, pcy - ps * 0.85), (pcx + ps * 0.25, pcy), (pcx + ps, pcy + ps * 0.85)], fill=RED, width=lw)

        # Tiny subtle center dot
        dot_col = RED if hid in (lm["遵義"], lm["貴陽"]) else (BLUE if h["city_box"] else (90, 74, 54))
        dr = max(2, int((9 if h["city_box"] else 6) * scale_factor))
        d.ellipse([cx - dr, cy - dr, cx + dr, cy + dr], fill=dot_col, outline=(255, 250, 238), width=max(1, int(2 * scale_factor)))

        # Bottom landmark names
        if h["name"] and scale_factor >= 0.2:
            ncol = RED if h["is_pass"] or hid in (lm["遵義"], lm["貴陽"], lm["扎西"]) else (BLUE if h["city_box"] else INK)
            halo_r = max(1, int(2.5 * scale_factor))
            if "(" in h["name"] and h["name"].endswith(")"):
                main_nm, sub_nm = h["name"][:-1].split("(", 1)
                draw_halo_text(d, (cx, cy + 92 * scale_factor), main_nm, f_song(max(8, int(31 * scale_factor))), ncol, r=halo_r, anchor="mm")
                if scale_factor >= 0.4:
                    draw_halo_text(d, (cx, cy + 127 * scale_factor), f"（{sub_nm}）", f_hei(max(7, int(20 * scale_factor))), MUTED, r=max(1, halo_r - 1), anchor="mm")
                    if show_elev:
                        draw_halo_text(d, (cx, cy + 160 * scale_factor), f"{h['elev_mean_m']}m", f_num(max(7, int(19 * scale_factor))), (72, 60, 44), r=max(1, halo_r - 1), anchor="mm")
            else:
                nsz = (35 if h["city_box"] or hid in (lm["扎西"], lm["古藺"], lm["赤水縣"]) else 29) * scale_factor
                draw_halo_text(d, (cx, cy + 110 * scale_factor), h["name"], f_song(max(8, int(nsz))), ncol, r=halo_r, anchor="mm")
                if show_elev and scale_factor >= 0.4:
                    draw_halo_text(d, (cx, cy + 154 * scale_factor), f"{h['elev_mean_m']}m", f_num(max(7, int(20 * scale_factor))), (72, 60, 44), r=max(1, halo_r - 1), anchor="mm")
        elif show_elev and scale_factor >= 0.4:
            ec = (56, 72, 92) if h["permanent_fog"] else (86, 72, 54)
            suf = " 霧" if h["permanent_fog"] else ""
            draw_halo_text(d, (cx, cy + 148 * scale_factor), f"{h['elev_mean_m']}m{suf}", f_hei(max(7, int(17 * scale_factor))), ec, r=max(1, int(1.5 * scale_factor)), anchor="mm")

    # 8. Draw ferry pills on top so text stays crisp
    for lx, ly, fname, is_brk, is_hw in ferry_pills:
        fsz = max(8, int(19 * scale_factor))
        fw = int(d.textlength(fname, font=f_hei(fsz))) + int(18 * scale_factor)
        fh = int(15 * scale_factor)
        d.rounded_rectangle(
            [lx - fw // 2, ly - fh, lx + fw // 2, ly + fh],
            radius=max(3, int(9 * scale_factor)),
            fill=(255, 250, 238),
            outline=RED if is_brk else (BORDER if is_hw else FERRY_WOOD),
            width=max(1, int(2 * scale_factor)),
        )
        d.text((lx, ly), fname, font=f_hei(fsz), fill=RED if is_brk else (INK if is_hw else (106, 58, 22)), anchor="mm")

    return base_im


def build_sample_a(data):
    """Sample A: Core Battle Zone (cols 06..13 x rows 01..07) + right legend strip."""
    sf = 0.72  # crisp zoomed render
    r_px = R_PX * sf
    dy_px = DY_PX * sf
    # Center col 06..13, row 01..07 cleanly in map viewport
    map_w = int((1.5 * 7 + 2.0) * r_px + 200)
    map_h = int((7.0 + 0.5) * dy_px + 180)
    leg_w = 560
    W, H = map_w + leg_w + 90, map_h + 170

    im = Image.new("RGB", (W, H), (242, 235, 218))
    # Compute full 13x10 centers shifted so col 06..13, row 01..07 sit centered in (40, 120, 40+map_w, 120+map_h)
    raw = compute_centers(13, 10, 0, 0, r_px, dy_px)
    xs = [raw[f"{c:02d}{r:02d}"][0] for c in range(6, 14) for r in range(1, 8)]
    ys = [raw[f"{c:02d}{r:02d}"][1] for c in range(6, 14) for r in range(1, 8)]
    ox = 40 + map_w / 2.0 - (min(xs) + max(xs)) / 2.0
    oy = 120 + map_h / 2.0 - (min(ys) + max(ys)) / 2.0
    centers = {k: (v[0] + ox, v[1] + oy) for k, v in raw.items()}

    # Subset: include all 56 core hexes (06..13 x 01..07)
    subset = [f"{c:02d}{r:02d}" for c in range(6, 14) for r in range(1, 8)]
    # Create clipped map image so rivers stay cleanly inside the map viewport
    m_im = Image.new("RGB", (map_w, map_h), (236, 230, 214))
    m_centers = {k: (v[0] - 40, v[1] - 120) for k, v in centers.items()}
    m_im = draw_hex_map(m_im, data, m_centers, r_px, hex_subset=subset, scale_factor=sf, show_ferry_pills=True, show_elev=True)
    im.paste(m_im, (40, 120))

    d = ImageDraw.Draw(im)
    d.rectangle([40, 120, 40 + map_w, 120 + map_h], outline=BORDER, width=5)

    # Top title banner
    d.rectangle([40, 26, W - 40, 104], fill=(48, 38, 30), outline=GOLD, width=3)
    draw_bold(d, (68, 65), "原型樣張 A｜局部核心戰區：六級海拔分色＋嚴格格邊轉向河流", f_song(36), (255, 248, 226), anchor="lm")
    d.text((W - 68, 65), "第 06–13 列 × 01–07 行（共 56 格）｜未定稿預覽", font=f_hei(22), fill=GOLD_LIGHT, anchor="rm")

    # Right legend panel
    lx0, lx1 = 40 + map_w + 22, W - 40
    d.rectangle([lx0, 120, lx1, 120 + map_h], fill=PANEL_BG, outline=BORDER, width=4)
    d.rectangle([lx0, 120, lx1, 178], fill=BLUE)
    draw_bold(d, (lx0 + 26, 149), "高程分色與格邊河流圖例", f_song(28), (255, 250, 238), anchor="lm")

    y = 202
    d.text((lx0 + 24, y), "一、六級實測海拔（分高度畫格子）", font=f_hei(21), fill=INK, anchor="lm")
    y += 30
    for tier, lbl, eff in TIER_LABELS:
        d.rectangle([lx0 + 26, y, lx0 + 96, y + 48], fill=TIER_COLORS[tier], outline=BORDER, width=2)
        if tier in ("wumeng", "alpine"):
            d.rectangle([lx0 + 30, y + 4, lx0 + 92, y + 44], outline=(228, 240, 250), width=4)
        if tier in ("highland", "wumeng", "alpine"):
            draw_mountain_glyph(d, lx0 + 61, y + 26, 11, (68, 52, 38), 2)
        draw_bold(d, (lx0 + 114, y + 14), lbl, f_hei(20), INK, anchor="lm")
        d.text((lx0 + 114, y + 39), eff, font=f_hei(17), fill=RED if "降速" in eff or "+1" in eff or "禁" in eff else MUTED, anchor="lm")
        y += 66

    y += 14
    d.line([(lx0 + 24, y), (lx1 - 24, y)], fill=GOLD, width=2)
    y += 28
    d.text((lx0 + 24, y), "二、河流／渡口／路網判讀規則", font=f_hei(21), fill=INK, anchor="lm")
    y += 38
    syms = [
        ("river", "格邊河流（無橋＝不可跨越）"),
        ("ferry", "歷史渡口木橋（有敵觸 INTEL）"),
        ("brk", "長江／金沙江突圍渡口（需奪船）"),
        ("bevel", "海拔階梯陡坡邊（高→低台階）"),
        ("hw", "1935 真實公路（收束 +1 段）"),
        ("trail", "紅軍山地穿插小道（虛線參考）"),
        ("pass", "關隘（首輪守方自動掩護 -1）"),
    ]
    for kind, txt in syms:
        ix, iy = lx0 + 62, y
        if kind == "river":
            d.line([(lx0 + 26, iy), (lx0 + 98, iy)], fill=RIVER_BANK, width=18)
            d.line([(lx0 + 26, iy), (lx0 + 98, iy)], fill=RIVER_CORE, width=11)
            d.line([(lx0 + 26, iy), (lx0 + 98, iy)], fill=RIVER_HI, width=2)
        elif kind == "ferry":
            d.line([(lx0 + 26, iy), (lx0 + 98, iy)], fill=RIVER_CORE, width=12)
            d.rectangle([ix - 20, iy - 12, ix + 20, iy + 12], fill=FERRY_WOOD, outline=(255, 248, 230), width=2)
        elif kind == "brk":
            d.line([(lx0 + 26, iy), (lx0 + 98, iy)], fill=RIVER_CORE, width=12)
            d.rectangle([ix - 22, iy - 13, ix + 22, iy + 13], fill=GOLD, outline=RED, width=3)
            d.text((ix, iy + 1), "★", font=f_hei(17), fill=(255, 250, 236), anchor="mm")
        elif kind == "bevel":
            d.rectangle([lx0 + 26, iy - 16, ix, iy + 16], fill=TIER_COLORS["plateau"], outline=BORDER, width=1)
            d.rectangle([ix, iy - 16, lx0 + 98, iy + 16], fill=TIER_COLORS["basin"], outline=BORDER, width=1)
            d.line([(ix - 4, iy - 15), (ix - 4, iy + 15)], fill=(64, 44, 26), width=6)
        elif kind == "hw":
            d.line([(lx0 + 26, iy), (lx0 + 98, iy)], fill=(104, 62, 22), width=10)
            d.line([(lx0 + 26, iy), (lx0 + 98, iy)], fill=(246, 214, 134), width=5)
        elif kind == "trail":
            draw_dashed(d, (lx0 + 26, iy), (lx0 + 98, iy), fill=(136, 70, 48), width=4, dash=12, gap=9)
        elif kind == "pass":
            d.line([(ix - 16, iy - 12), (ix - 4, iy), (ix - 16, iy + 12)], fill=RED, width=4)
            d.line([(ix + 16, iy - 12), (ix + 4, iy), (ix + 16, iy + 12)], fill=RED, width=4)
        d.text((lx0 + 114, iy), txt, font=f_hei(19), fill=INK, anchor="lm")
        y += 56

    # 35mm hex + 25mm wooden stick illustration
    y += 18
    d.line([(lx0 + 24, y), (lx1 - 24, y)], fill=GOLD, width=2)
    y += 30
    d.text((lx0 + 24, y), "三、35mm 六角格 × 25mm 木條擺放示意", font=f_hei(21), fill=INK, anchor="lm")
    hcx, hcy = (lx0 + lx1) // 2, y + 178
    hr = 148
    d.polygon(hex_vertices(hcx, hcy, hr), fill=TIER_COLORS["plateau"], outline=BORDER, width=3)
    draw_halo_text(d, (hcx, hcy - 98), "1105", f_num(18), (52, 44, 34), r=2, anchor="mm")
    sw, sh = int(hr * 25.0 / 20.207), int(hr * 5.0 / 20.207)
    d.rectangle([hcx - sw // 2, hcy - sh // 2 - 22, hcx + sw // 2, hcy + sh // 2 - 22], fill=RED, outline=(255, 250, 238), width=2)
    d.rectangle([hcx - sw // 2, hcy - sh // 2 + 22, hcx + sw // 2, hcy + sh // 2 + 22], fill=BLUE, outline=(255, 250, 238), width=2)
    draw_halo_text(d, (hcx, hcy + 80), "遵義", f_song(24), RED, r=2, anchor="mm")
    draw_halo_text(d, (hcx, hcy + 106), "1064m", f_num(14), (72, 60, 44), r=1, anchor="mm")
    d.text((hcx, hcy + hr + 28), "※ 中央留白供木條平放，完全不遮擋地名", font=f_hei(17), fill=MUTED, anchor="mm")

    # Small note at bottom
    note_y = 120 + map_h - 172
    d.rectangle([lx0 + 24, note_y, lx1 - 24, 120 + map_h - 24], fill=(252, 246, 232), outline=GOLD, width=2)
    notes = [
        "【與前一版主要差異】",
        "1. 改用六級高程平塗色＋陡坡陰影，",
        "   取代連續雜訊 DEM，規則區一眼辨識。",
        "2. 河流嚴格貼齊六角格邊轉向（有藍無",
        "   橋＝不可渡；有橋＝合法渡口）。",
    ]
    for i, ln in enumerate(notes):
        d.text((lx0 + 38, note_y + 24 + i * 26), ln, font=f_hei(16), fill=RED if i == 0 else INK, anchor="lm")

    out_p = OUT_DIR / "原型測試_局部區域_格邊河流與高程分色.png"
    im.save(out_p, optimize=True)
    print(f"SAMPLE A DONE: {out_p.name} ({W}x{H} px)")


def draw_panel_box(d, box, title, hdr_col, title_sz=20, body_lines=None, fill=PANEL_BG):
    x0, y0, x1, y1 = box
    d.rectangle([x0, y0, x1, y1], fill=fill, outline=BORDER, width=2)
    hh = title_sz + 18
    d.rectangle([x0, y0, x1, y0 + hh], fill=hdr_col)
    d.rectangle([x0, y0, x0 + 6, y0 + hh], fill=GOLD_LIGHT)
    draw_bold(d, (x0 + 16, y0 + hh // 2), title, f_song(title_sz), (255, 250, 238), anchor="lm")
    if body_lines:
        ly = y0 + hh + 18
        for ln in body_lines:
            if ly > y1 - 14:
                break
            d.text((x0 + 14, ly), ln, font=f_hei(max(11, int(title_sz * 0.72))), fill=MUTED, anchor="lm")
            ly += int(title_sz * 1.18)
    return y0 + hh


def build_sample_b(data):
    """Sample B: Full ISO A1 Portrait (594x841 mm) layout preview scaled to 1800 px wide."""
    sf = 1800.0 / A1_PW  # 0.256556
    W = 1800
    H = int(round(A1_PH * sf))  # 2548 px

    def s(v):
        return int(round(v * sf))

    im = Image.new("RGB", (W, H), (242, 235, 218))
    d = ImageDraw.Draw(im)

    # Outer border
    d.rectangle([s(48), s(48), W - s(48), H - s(48)], outline=BORDER, width=3)
    d.rectangle([s(70), s(70), W - s(70), H - s(70)], outline=GOLD, width=1)

    # 1. Top Header Bar (y = 100..470 in A1 px)
    d.rectangle([s(100), s(100), W - s(100), s(470)], fill=(48, 38, 30), outline=GOLD, width=2)
    draw_bold(d, (s(150), s(215)), "四渡赤水 v2.0（直式 A1）", f_song(s(104)), (252, 244, 222), anchor="lm")
    d.text((s(154), s(332)), "ISO A1 直式 594×841 mm｜35.0 mm 六角格適配 25 mm 木條｜六級高程＋格邊河流", font=f_hei(s(36)), fill=GOLD_LIGHT, anchor="lm")
    # Tally & VP compact tracks on right half
    tx0, ty0 = s(3600), s(130)
    d.text((tx0, ty0 + 10), "主動權失敗計數（Tally 0–9）", font=f_hei(s(34)), fill=(252, 244, 222), anchor="lm")
    for i in range(10):
        bx = tx0 + i * s(118)
        col = RED if i >= 5 else (112, 86, 56)
        d.rectangle([bx, ty0 + 20, bx + s(106), ty0 + 42], fill=PANEL_BG, outline=col, width=1)
        d.text((bx + s(53), ty0 + 31), str(i), font=f_num(11), fill=col, anchor="mm")
    d.text((tx0, ty0 + 52), "戰役勝利點數（VP 0–30｜8=C 14=B 20=A 26+=S）", font=f_hei(s(32)), fill=(252, 244, 222), anchor="lm")
    for i in range(31):
        bx = tx0 + i * s(106)
        col = GOLD_LIGHT if i in (8, 14, 20, 26) else PANEL_BG
        d.rectangle([bx, ty0 + 62, bx + s(96), ty0 + 78], fill=col, outline=BORDER, width=1)
        if i % 2 == 0 or i in (25, 29):
            d.text((bx + s(48), ty0 + 70), str(i), font=f_num(7), fill=RED if i >= 26 else INK, anchor="mm")

    # 2. Mid-Upper Main Theater (y = 500..5050 in A1 px)
    # Left City Boxes column: x = 100..1920 (width 1820 px = 154 mm!)
    lm = data["landmarks"]
    cb_x0, cb_x1 = s(100), s(1920)
    cb_hdr_y = draw_panel_box(d, (cb_x0, s(500), cb_x1, s(5050)), "重鎮城防格框（154mm 寬）", BLUE, title_sz=18)
    cb_h = (s(5050) - cb_hdr_y - 42) // 6
    cities = [
        (f"重慶（{lm['重慶']}）", "空軍基地｜初期行營", (166, 38, 34)),
        (f"貴陽（{lm['貴陽']}）", "空軍基地｜階段III危機", (166, 38, 34)),
        (f"昆明（{lm['昆明']}）", "空軍基地｜滇軍大本營", BLUE),
        (f"遵義（{lm['遵義']}）", "黔北核心｜二占 +3 VP", (142, 92, 30)),
        (f"宜賓（{lm['宜賓']}）", "★ 長江渡口（需奪船）", BLUE),
        (f"瀘州（{lm['瀘州']}）", "★ 長江渡口（需奪船）", BLUE),
    ]
    cy = cb_hdr_y + 8
    for cname, cdesc, acc in cities:
        d.rectangle([cb_x0 + 8, cy, cb_x1 - 8, cy + cb_h - 6], fill=(252, 248, 238), outline=acc, width=2)
        d.rectangle([cb_x0 + 8, cy, cb_x1 - 8, cy + 24], fill=acc)
        draw_bold(d, (cb_x0 + 18, cy + 12), cname, f_song(14), (255, 250, 238), anchor="lm")
        d.text((cb_x0 + 18, cy + 40), cdesc, font=f_hei(12), fill=MUTED, anchor="lm")
        d.text((cb_x0 + 18, cy + cb_h - 20), "Station 安全停駐區（154×55 mm）", font=f_hei(10), fill=(120, 108, 92), anchor="lm")
        cy += cb_h

    # Main 13x10 = 130 hex map viewport (x = 1960..6916, y = 500..5050 -> EXACT 35.0 mm hexes!)
    mx0, my0, mx1, my1 = s(1960), s(500), W - s(100), s(5050)
    mw, mh = mx1 - mx0, my1 - my0
    r_px_p = R_PX * sf
    dy_px_p = DY_PX * sf
    centers_p = compute_centers(13, 10, mw / 2.0, mh / 2.0, r_px_p, dy_px_p)
    map_im = Image.new("RGB", (mw, mh), (236, 230, 214))
    map_im = draw_hex_map(map_im, data, centers_p, r_px_p, hex_subset=None, scale_factor=sf, show_ferry_pills=False, show_elev=False)
    im.paste(map_im, (mx0, my0))
    d = ImageDraw.Draw(im)
    d.rectangle([mx0, my0, mx1, my1], outline=BORDER, width=2)
    # Dimension annotation banner at bottom-right of map
    d.rounded_rectangle([mx1 - 290, my1 - 30, mx1 - 8, my1 - 6], radius=6, fill=(48, 38, 30), outline=GOLD, width=1)
    d.text((mx1 - 149, my1 - 18), "13×10 = 130 格｜實寸 35.0 mm（404×368 mm）", font=f_hei(11), fill=GOLD_LIGHT, anchor="mm")

    # 3. Mid-Lower Functional Band (y = 5100..7580 in A1 px)
    fy0, fy1 = s(5100), s(7580)
    # Left: Legend & 1:1 25mm Calibration Box
    lx0, lx1 = s(100), s(2120)
    top_l = draw_panel_box(d, (lx0, fy0, lx1, fy1), "六級高程圖例／符號與 25mm 實尺校準", BORDER, title_sz=17)
    ly = top_l + 14
    for tier, lbl, eff in TIER_LABELS:
        d.rectangle([lx0 + 14, ly, lx0 + 48, ly + 26], fill=TIER_COLORS[tier], outline=BORDER, width=1)
        d.text((lx0 + 58, ly + 13), f"{lbl}（{eff}）", font=f_hei(12), fill=INK, anchor="lm")
        ly += 33
    ly += 10
    d.rectangle([lx0 + 14, ly, lx1 - 14, ly + 118], fill=(252, 248, 238), outline=BLUE, width=2)
    draw_bold(d, (lx0 + 26, ly + 18), "1:1 實體校準圖：35mm 六角格 × 25mm 木條", f_song(14), BLUE, anchor="lm")
    chx, chy = lx0 + 100, ly + 72
    d.polygon(hex_vertices(chx, chy, r_px_p * 0.72), fill=TIER_COLORS["plateau"], outline=BORDER, width=1)
    sw = int(25.0 * PX_PER_MM * sf * 0.72)
    d.rectangle([chx - sw // 2, chy - 5, chx + sw // 2, chy + 5], fill=RED)
    d.rectangle([lx0 + 190, ly + 56, lx0 + 190 + int(25.0 * PX_PER_MM * sf), ly + 70], fill=FERRY_WOOD, outline=INK, width=1)
    d.text((lx0 + 190, ly + 86), "25.0 × 5.0 mm 木條實尺檢尺條", font=f_hei(12), fill=INK, anchor="lm")
    ly += 134
    for txt in [
        "• 標準 15 段制｜突圍渡江 ≤ 6 段",
        "• 盆地(<600m) +1｜公路收束 +1 段",
        "• 國軍無公路高山(≥1400m)降速一級",
        "• 烏蒙山霧(≥1800m)禁空襲／迴避+2/-2",
    ]:
        d.text((lx0 + 16, ly), txt, font=f_hei(12), fill=INK, anchor="lm")
        ly += 24

    # Center: Phase Track + Weather + Time Lapse
    mx_a, mx_b = s(2170), s(4250)
    top_p = draw_panel_box(d, (mx_a, fy0, mx_b, s(6240)), "戰役四階段進程軌（v2.0）", RED, title_sz=17)
    py = top_p + 12
    for idx, (pt, pn, pd) in enumerate([
        ("階段 I", "封鎖長江（一渡赤水）", "初始→扎西整編"),
        ("階段 II", "圍剿黔北（二渡遵義）", "整編後→二占遵義"),
        ("階段 III", "貴陽危機（三渡調虎）", "遵義後→南渡烏江"),
        ("階段 IV", "封鎖金沙江（突圍）", "渡烏江→巧渡金沙"),
    ]):
        d.rectangle([mx_a + 12, py, mx_b - 12, py + 52], fill=RED_SOFT if idx == 0 else (252, 248, 238), outline=RED if idx == 0 else BORDER, width=1)
        draw_bold(d, (mx_a + 22, py + 18), f"{pt}｜{pn}", f_song(14), RED if idx == 0 else BLUE, anchor="lm")
        d.text((mx_a + 22, py + 38), f"里程碑：{pd}", font=f_hei(11), fill=MUTED, anchor="lm")
        py += 60
    draw_panel_box(
        d, (mx_a, s(6290), mx_b, s(6780)), "天候檢定（主動權易手 1d6）", BLUE, title_sz=16,
        body_lines=["晴朗：1–5 維持｜6 轉陰雨", "陰雨：1–4 維持｜5–6 轉晴", "※ 轉交 AI 擲 1–2：抽事件卡"],
    )
    draw_panel_box(
        d, (mx_a, s(6830), mx_b, fy1), "時間推移表（標準 15 段制）", BORDER, title_sz=16,
        body_lines=["極慢(vs)：晴 2｜雨 1d6｜限 1*", "慢(s)：晴 2｜雨 1d6｜限 1*", "中(m)：晴 3｜雨 1d6｜限 2*", "快(f)：晴 4｜雨 1d6｜限 2*", "* 公路 +1｜國軍高山降速"],
    )

    # Right: Wide Mountain Battle Board
    bx0, bx1 = s(4300), W - s(100)
    top_b = draw_panel_box(d, (bx0, fy0, bx1, fy1), "三區山地野戰板（Mountain Battle Board）", BORDER, title_sz=17)
    zy = top_b + 12
    for zname, zfill, zb, zh in [
        ("國軍外圍區（Far）", (214, 226, 240), BLUE, 92),
        ("國軍前沿區（Near）", (226, 234, 244), BLUE, 84),
        ("共同貼近區（Close）", (246, 228, 206), GOLD, 92),
        ("紅軍前沿區（Near）", (244, 222, 218), RED, 84),
        ("紅軍外圍區（Far）", (240, 210, 204), RED, 92),
    ]:
        d.rectangle([bx0 + 12, zy, bx1 - 12, zy + zh], fill=zfill, outline=zb, width=2)
        draw_bold(d, (bx0 + 24, zy + 20), zname, f_song(15), zb, anchor="lm")
        zy += zh + 8
    d.text((bx0 + 18, fy1 - 24), "每輪：1.火力 → 2.穿插 → 3.機動 → 4.脫離（關隘首輪守方掩護 -1）", font=f_hei(12), fill=INK, anchor="lm")

    # 4. Bottom Action Tables Band (y = 7630..9830 in A1 px — right next to player's hands!)
    ty0, ty1 = s(7630), s(9830)
    # Row 1: Sweep, Engage, Air Strike (3 wide tables)
    row_mid = (ty0 + ty1) // 2 - 6
    gap = 12
    bw3 = (W - 2 * s(100) - 2 * gap) // 3
    for i, (ttl, hc, desc) in enumerate([
        ("搜索包抄表（Sweep｜SI）", BLUE, ["欄位：0 / 1–4 / 5–9 / 10–15 / 16+", "盆地(<600m) +1", "EL / SH / SIG / SK"]),
        ("圍殲伏擊表（Engage｜VforI）", RED, ["欄位：0 / 1–4 / 5–9 / 10–13 / 14+", "目標必為 Station", "CT / CLOS / BAT / SURP"]),
        ("空襲轟炸表（晴天專用｜VforI）", (62, 82, 114), ["欄位：0 / 1–4 / 5–9 / 10–15 / 16+", "基地 ≤2 格｜≥1800m 禁作目標", "盆地(<600m) +1"]),
    ]):
        x0 = s(100) + i * (bw3 + gap)
        draw_panel_box(d, (x0, ty0, x0 + bw3, row_mid), ttl, hc, title_sz=16, body_lines=desc)

    # Row 2: Stealth Attack, Interrupt (2022), AI Quick Reminder (3 wide panels)
    r2_y0 = row_mid + 12
    for i, (ttl, hc, desc) in enumerate([
        ("情報游擊攻擊表（VforI）", (72, 92, 64), ["欄位：0 / 1 / 2–3 / 4–6 / 7+", "高山伏擊(≥1400m) +2｜打輜重 +2", "攻擊後移除本單位"]),
        ("中斷表（2022 版｜無修正）", BORDER, ["欄位：1 / 2 / 3 / 4+ 情報", "2–4 警戒(-0~-2)｜8–9 溜走 S", "10–12 VforI / IC 移交"]),
        ("單人 AI 四階段與地形速記（留白提示）", (120, 74, 34), ["• 階段 I 川軍封江 → II 圍剿黔北", "• 階段 III 貴陽危機 → IV 封鎖金沙", "• 無公路 ≥1400m 國軍自動降速"]),
    ]):
        x0 = s(100) + i * (bw3 + gap)
        draw_panel_box(d, (x0, r2_y0, x0 + bw3, ty1), ttl, hc, title_sz=16, body_lines=desc)

    out_p = OUT_DIR / "原型測試_直式A1整體配置草圖.png"
    im.save(out_p, optimize=True)
    print(f"SAMPLE B DONE: {out_p.name} ({W}x{H} px)")


def main():
    data = json.loads(MAP_JSON.read_text(encoding="utf-8"))
    build_sample_a(data)
    build_sample_b(data)


if __name__ == "__main__":
    main()
