#!/usr/bin/env python3
"""Render 300 DPI Printable 84-Hex Operations Map Board (ISO A2 Landscape: 7016 x 4961 px)
for 《四渡赤水》 solitaire trajectory wargame, fusing GMT Atlantic Chase functional layout
with vintage Xuan-paper ink-wash military cartography.

Outputs (under 05_原型與輸出/):
  - 四渡赤水_作戰版圖_A2_300DPI.png
  - 四渡赤水_作戰版圖_預覽.png
  - 四渡赤水_作戰版圖_A2_單張列印.pdf
  - 四渡赤水_作戰版圖_4xA4_拼接列印.pdf
"""
import json
import math
import random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A2, A4, landscape
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

ROOT = Path(__file__).resolve().parent.parent
MAP_JSON = ROOT / "01_歷史與資料" / "map_topology.json"
OUT_DIR = ROOT / "05_原型與輸出"
OUT_DIR.mkdir(parents=True, exist_ok=True)

W, H = 7016, 4961  # ISO A2 landscape @ 300 DPI (594 x 420 mm)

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
    for ox in range(-r, r + 1, max(1, r)):
        for oy in range(-r, r + 1, max(1, r)):
            if ox or oy:
                d.text((x + ox, y + oy), txt, font=font, fill=halo, **kw)
    d.text((x, y), txt, font=font, fill=fill, **kw)


# Palette — Vintage Xuan-Paper Military Map
INK = (32, 26, 20)
MUTED = (92, 80, 66)
BORDER = (68, 56, 44)
GOLD = (168, 122, 36)
GOLD_LIGHT = (232, 198, 118)
RED = (168, 34, 30)
RED_SOFT = (242, 212, 206)
BLUE = (24, 68, 128)
BLUE_SOFT = (214, 226, 238)
RIVER_DARK = (32, 86, 138)
RIVER_MID = (74, 136, 186)
RIVER_LIGHT = (196, 226, 244)
FERRY_WOOD = (158, 96, 42)
PANEL_BG = (246, 240, 225)
ROW_ALT = (236, 228, 208)

PROVINCE_FILL = {
    "四川": (214, 224, 216),   # 淡青赭
    "貴州": (204, 220, 204),   # 淡黛綠
    "雲南": (232, 218, 188),   # 暖土黃
    "西康": (218, 212, 220),   # 淡紫灰
}

PROVINCE_STROKE = {
    "四川": (96, 118, 104),
    "貴州": (82, 112, 86),
    "雲南": (144, 116, 68),
    "西康": (118, 104, 124),
}


def make_parchment():
    rng = random.Random(1935)
    base = (242, 235, 218)
    tw, th = W // 16, H // 16
    r0, g0, b0 = base
    px = [
        (max(0, min(255, r0 + v)), max(0, min(255, g0 + v)), max(0, min(255, b0 + v)))
        for v in (rng.randint(-8, 8) for _ in range(tw * th))
    ]
    tex = Image.new("RGB", (tw, th))
    tex.putdata(px)
    return tex.resize((W, H), Image.Resampling.BILINEAR)


def draw_panel(d, box, title=None, header_color=BORDER, fill=PANEL_BG, title_sz=30):
    x0, y0, x1, y1 = box
    d.rectangle([x0, y0, x1, y1], fill=fill, outline=BORDER, width=4)
    if title:
        hh = title_sz + 24
        d.rectangle([x0, y0, x1, y0 + hh], fill=header_color)
        d.rectangle([x0, y0, x0 + 12, y0 + hh], fill=GOLD_LIGHT)
        draw_bold(d, (x0 + 24, y0 + hh // 2), title, f_song(title_sz), (255, 250, 238), anchor="lm")
        return y0 + hh
    return y0


def draw_compass(d, cx, cy, r=72):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=BORDER, width=3, fill=(248, 242, 226))
    d.ellipse([cx - r + 10, cy - r + 10, cx + r - 10, cy + r - 10], outline=GOLD, width=2)
    pts = [
        ((cx, cy - r + 8), (cx - 12, cy), (cx, cy + 12), RED),
        ((cx, cy - r + 8), (cx + 12, cy), (cx, cy + 12), (120, 24, 20)),
        ((cx, cy + r - 8), (cx - 12, cy), (cx, cy - 12), BORDER),
        ((cx, cy + r - 8), (cx + 12, cy), (cx, cy - 12), (130, 118, 98)),
        ((cx - r + 8, cy), (cx, cy - 10), (cx, cy + 10), BORDER),
        ((cx + r - 8, cy), (cx, cy - 10), (cx, cy + 10), (130, 118, 98)),
    ]
    for p1, p2, p3, col in pts:
        d.polygon([p1, p2, p3], fill=col)
    draw_bold(d, (cx, cy - r - 2), "北", f_song(24), RED, anchor="mb")


def hex_vertices(cx, cy, R):
    """Flat-top hexagon vertices."""
    return [(cx + R * math.cos(math.radians(60 * k)), cy + R * math.sin(math.radians(60 * k))) for k in range(6)]


def draw_mountain_glyph(d, cx, cy, s=26, col=(92, 84, 70)):
    peaks = [
        [(cx - s * 1.4, cy + s * 0.6), (cx - s * 0.6, cy - s * 0.6), (cx + s * 0.1, cy + s * 0.6)],
        [(cx - s * 0.3, cy + s * 0.6), (cx + s * 0.55, cy - s * 0.85), (cx + s * 1.4, cy + s * 0.6)],
    ]
    for p in peaks:
        d.line(p, fill=col, width=4, joint="curve")


def draw_hill_glyph(d, cx, cy, s=24, col=(108, 98, 76)):
    d.arc([cx - s * 1.2, cy - s * 0.3, cx + s * 0.1, cy + s * 0.9], start=180, end=360, fill=col, width=3)
    d.arc([cx - s * 0.2, cy - s * 0.5, cx + s * 1.2, cy + s * 0.9], start=180, end=360, fill=col, width=3)


def draw_pass_glyph(d, cx, cy, s=26, col=RED):
    d.line([(cx - s, cy - s * 0.55), (cx - s * 0.35, cy), (cx - s, cy + s * 0.55)], fill=col, width=5)
    d.line([(cx + s, cy - s * 0.55), (cx + s * 0.35, cy), (cx + s, cy + s * 0.55)], fill=col, width=5)


def draw_airbase_glyph(d, cx, cy, r=24):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=BLUE, outline=(250, 246, 236), width=3)
    # Stylized wings/plane silhouette
    d.line([(cx - r + 7, cy), (cx + r - 7, cy)], fill=(255, 250, 238), width=4)
    d.line([(cx, cy - r + 7), (cx, cy + r - 7)], fill=(255, 250, 238), width=5)
    d.line([(cx - 8, cy + r - 11), (cx + 8, cy + r - 11)], fill=(255, 250, 238), width=3)


def draw_dashed(d, p1, p2, fill, width=5, dash=18, gap=12):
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


def draw_mini_table(d, box, title, header_color, headers, col_ratios, rows, row_h=None, hdr_sz=22, cell_sz=21, highlight_cols=None, footer=None):
    x0, y0, x1, y1 = box
    top = draw_panel(d, box, title=title, header_color=header_color, title_sz=24)
    w = x1 - x0
    cws = [int(w * r) for r in col_ratios]
    cws[-1] = w - sum(cws[:-1])

    # Column headers
    hh = 46
    d.rectangle([x0 + 2, top, x1 - 2, top + hh], fill=(78, 66, 54))
    cx = x0
    for i, (h, cw) in enumerate(zip(headers, cws)):
        d.text((cx + cw // 2, top + hh // 2), h, font=f_hei(hdr_sz), fill=(252, 246, 232), anchor="mm")
        if i > 0:
            d.line([(cx, top), (cx, top + hh)], fill=(120, 108, 92), width=2)
        cx += cw

    avail = y1 - (top + hh) - (38 if footer else 6)
    rh = row_h if row_h else max(34, avail // max(1, len(rows)))
    cy = top + hh
    for ri, row in enumerate(rows):
        if ri % 2 == 1:
            d.rectangle([x0 + 2, cy, x1 - 2, cy + rh], fill=ROW_ALT)
        d.line([(x0 + 2, cy + rh), (x1 - 2, cy + rh)], fill=(192, 180, 158), width=1)
        cx = x0
        for ci, (cell, cw) in enumerate(zip(row, cws)):
            bg = None
            tc = INK
            if ci == 0:
                tc = BLUE if header_color == BLUE else (RED if header_color == RED else BORDER)
            elif highlight_cols and (ri, ci) in highlight_cols:
                bg, tc = highlight_cols[(ri, ci)]
                d.rectangle([cx + 2, cy + 2, cx + cw - 2, cy + rh - 2], fill=bg)
            else:
                if cell in ("無效", "MISS"):
                    tc = (138, 128, 112)
                elif any(k in cell for k in ("突襲", "受損", "野戰", "IC", "轉權")):
                    tc = RED
                elif any(k in cell for k in ("發現", "小戰", "溜走", "命中", "逼近")):
                    tc = BLUE
            fn = f_hei(cell_sz)
            d.text((cx + cw // 2, cy + rh // 2), cell, font=fn, fill=tc, anchor="mm")
            if ci > 0:
                d.line([(cx, cy), (cx, cy + rh)], fill=(196, 184, 162), width=1)
            cx += cw
        cy += rh

    if footer:
        d.text((x0 + 14, y1 - 20), footer, font=f_hei(18), fill=MUTED, anchor="lm")


def main():
    data = json.loads(MAP_JSON.read_text(encoding="utf-8"))
    hexes = data["hexes"]
    hex_map = {h["id"]: h for h in hexes}
    rivers = data["rivers"]

    im = make_parchment()
    d = ImageDraw.Draw(im)

    # Outer frame
    d.rectangle([38, 38, W - 39, H - 39], outline=BORDER, width=8)
    d.rectangle([54, 54, W - 55, H - 55], outline=GOLD, width=3)

    # ============================================================
    # 1. TOP HEADER & TRACK BAR (y = 70..280)
    # ============================================================
    d.rectangle([76, 72, W - 76, 276], fill=(48, 38, 30), outline=GOLD, width=4)
    draw_bold(d, (118, 142), "四渡赤水", f_song(94), (252, 244, 222), anchor="lm")
    d.text((120, 226), "1935 年 1–5 月｜單人情報軌跡戰棋作戰版圖（基於 GMT《大西洋追逐戰》架構）", font=f_hei(28), fill=GOLD_LIGHT, anchor="lm")

    draw_compass(d, 1790, 174, r=70)

    # Initiative Failure Tally Track (0..9)
    tx0, ty0 = 1940, 96
    d.text((tx0, ty0 + 16), "主動權失敗計數（Tally）", font=f_hei(25), fill=(252, 244, 222), anchor="lm")
    for i in range(10):
        bx = tx0 + i * 84
        by = ty0 + 44
        col = RED if i >= 5 else (112, 86, 56)
        d.rectangle([bx, by, bx + 76, by + 98], fill=PANEL_BG, outline=col, width=4)
        d.text((bx + 38, by + 49), str(i), font=f_num(42), fill=col, anchor="mm")

    # Victory Point Track (0..30)
    vx0, vy0 = 2850, 96
    d.text((vx0, vy0 + 16), "戰役勝利點數（VP）與評級門檻：8=C｜14=B｜20=A｜26+=S（得意之筆）", font=f_hei(24), fill=(252, 244, 222), anchor="lm")
    for i in range(31):
        bx = vx0 + i * 131
        by = vy0 + 44
        is_tier = i in (8, 14, 20, 26)
        bg = GOLD_LIGHT if is_tier else PANEL_BG
        tc = RED if i >= 26 else (BLUE if is_tier else INK)
        d.rectangle([bx, by, bx + 123, by + 98], fill=bg, outline=GOLD if is_tier else BORDER, width=3)
        d.text((bx + 61, by + 49), str(i), font=f_num(36), fill=tc, anchor="mm")

    # ============================================================
    # 2. LEFT COLUMN: CITY BOXES & LEGEND (x = 76..1090, y = 304..4880)
    # ============================================================
    d.rectangle([76, 304, 1090, 2790], fill=(238, 230, 212), outline=BORDER, width=4)
    d.rectangle([76, 304, 1090, 368], fill=BLUE)
    d.rectangle([76, 304, 92, 368], fill=GOLD_LIGHT)
    draw_bold(d, (112, 336), "重鎮城防格框（City Boxes）", f_song(32), (255, 250, 238), anchor="lm")

    city_boxes = [
        ("重慶（0901）", "✈ 空軍基地｜初期蔣行營｜中央軍增援", (166, 38, 34)),
        ("貴陽（0906）", "✈ 空軍基地｜階段 III 行營｜貴陽危機", (166, 38, 34)),
        ("昆明（0107）", "✈ 空軍基地｜滇軍龍雲大本營", (34, 86, 128)),
        ("遵義（0904）", "黔北核心｜二占 +3 VP｜紅軍起點", (142, 92, 30)),
        ("宜賓（0201）", "★ 長江北渡口（預設封江／需奪船）", (34, 86, 128)),
        ("瀘州（0401）", "★ 長江北渡口（預設封江／需奪船）", (34, 86, 128)),
    ]
    cy = 390
    for cname, cdesc, accent in city_boxes:
        d.rectangle([104, cy, 1062, cy + 372], fill=(250, 246, 236), outline=accent, width=5)
        d.rectangle([116, cy + 12, 1050, cy + 360], outline=GOLD, width=2)
        d.rectangle([104, cy, 1062, cy + 62], fill=accent)
        draw_bold(d, (128, cy + 31), cname, f_song(30), (255, 250, 238), anchor="lm")
        d.text((130, cy + 88), cdesc, font=f_hei(22), fill=MUTED, anchor="lm")
        d.text((130, cy + 334), "Station 安全停駐區（不可放入軌跡段／不可主動搜索或協同）", font=f_hei(19), fill=(120, 108, 92), anchor="lm")
        cy += 396

    # Map Legend Panel
    ly_top = draw_panel(d, (76, 2820, 1090, 4880), title="地圖圖例與省份色標", header_color=BORDER, title_sz=30)
    ly = ly_top + 32

    # Province swatches
    d.text((112, ly), "省份底色：", font=f_hei(24), fill=INK, anchor="lm")
    ly += 40
    for i, (prov, col) in enumerate(PROVINCE_FILL.items()):
        px = 112 + (i % 2) * 465
        py = ly + (i // 2) * 66
        d.rectangle([px, py, px + 88, py + 48], fill=col, outline=PROVINCE_STROKE[prov], width=3)
        d.text((px + 108, py + 24), prov, font=f_hei(26), fill=INK, anchor="lm")
    ly += 150

    # Terrain symbols
    legend_items = [
        ("mountain", "崇山（險峻山地，有利隱蔽）"),
        ("hill", "丘陵（標準山地）"),
        ("pass", "關隘（野戰第 1 輪守方自動掩護）"),
        ("fog", "深山崇嶺（永久陰雨山霧／禁空襲）"),
        ("highway", "主要公路（視覺導引連線）"),
        ("river", "大河不可跨越邊（嚴禁直接跨格）"),
        ("ferry", "歷史渡口（須經橋標跨河，可觸情報）"),
        ("breakout", "長江／金沙江突圍渡口（需先奪船）"),
        ("airbase", "國軍航空基地（晴天 2 格空襲／空援）"),
    ]
    for kind, label in legend_items:
        icx, icy = 158, ly + 28
        if kind == "mountain":
            d.rectangle([112, ly + 4, 204, ly + 52], fill=PROVINCE_FILL["貴州"], outline=BORDER, width=2)
            draw_mountain_glyph(d, icx, icy + 4, s=22)
        elif kind == "hill":
            d.rectangle([112, ly + 4, 204, ly + 52], fill=PROVINCE_FILL["雲南"], outline=BORDER, width=2)
            draw_hill_glyph(d, icx, icy + 2, s=22)
        elif kind == "pass":
            d.rectangle([112, ly + 4, 204, ly + 52], fill=(246, 236, 218), outline=RED, width=2)
            draw_pass_glyph(d, icx, icy, s=22, col=RED)
        elif kind == "fog":
            d.rectangle([112, ly + 4, 204, ly + 52], fill=(208, 214, 218), outline=(92, 108, 122), width=2)
            for k in range(-2, 5):
                d.line([(114 + k * 20, ly + 50), (144 + k * 20, ly + 6)], fill=(120, 134, 146), width=2)
        elif kind == "highway":
            d.line([(112, icy), (204, icy)], fill=(138, 102, 56), width=8)
            draw_dashed(d, (112, icy), (204, icy), fill=(250, 244, 228), width=3, dash=14, gap=10)
        elif kind == "river":
            d.line([(112, icy), (204, icy)], fill=RIVER_DARK, width=22)
            d.line([(112, icy - 4), (204, icy - 4)], fill=RIVER_LIGHT, width=4)
        elif kind == "ferry":
            d.line([(112, icy), (204, icy)], fill=RIVER_MID, width=16)
            d.rectangle([icx - 24, icy - 10, icx + 24, icy + 10], fill=FERRY_WOOD, outline=(252, 246, 232), width=2)
        elif kind == "breakout":
            d.line([(112, icy), (204, icy)], fill=RIVER_DARK, width=16)
            d.rectangle([icx - 24, icy - 10, icx + 24, icy + 10], fill=GOLD, outline=RED, width=3)
            d.text((icx, icy + 1), "★", font=f_hei(20), fill=(255, 250, 236), anchor="mm")
        elif kind == "airbase":
            draw_airbase_glyph(d, icx, icy, r=23)
        d.text((228, icy), label, font=f_hei(24), fill=INK, anchor="lm")
        ly += 88

    # Strategic Legend Note Box
    d.rectangle([108, ly + 30, 1058, 4845], fill=(250, 246, 236), outline=GOLD, width=3)
    draw_bold(d, (132, ly + 68), "關鍵戰略里程碑提示", f_song(28), RED, anchor="lm")
    notes = [
        "• 扎西整編（0303）：軍委縱隊轉 Station",
        "  並執行整編，航速由極慢 vs 升為中速 m。",
        "• 婁山關／老鴉山／魯班場／青槓坡：",
        "  均為關隘（pass），守方第 1 輪自動掩護。",
        "• 貴陽告急：紅軍逼近貴陽（0906）2 格內，",
        "  國軍 AI 強制調回孫渡滇軍，昆明空虛！",
        "• 紅九軍團（馬鬃嶺 1005）：獨立掛 DECOY",
        "  假主力，牽制國軍北岸主力部隊。",
        "• 巧渡金沙江（0104／0204／0305）：",
        "  先頭部隊須先在無敵渡口格奪船（BOATS），",
        "  軍委縱隊 ≤6 段且無情報方可突圍渡江！",
        "• 深山崇嶺區（斜紋格）：比照《大西洋追逐戰》",
        "  北極線，永久視作陰雨山霧（迴避 +2）。",
        "• 城防格框內駐軍絕對安全，但不得出擊協同。",
        "• 河流邊界嚴禁直接跨過，僅可經渡口往返。",
    ]
    ny = ly + 114
    for ln in notes:
        d.text((132, ny), ln, font=f_hei(22), fill=INK, anchor="lm")
        ny += 45

    # ============================================================
    # 3. MAIN 12x7 ODD-Q HEX MAP (x = 1130..5500, y = 304..3660)
    # ============================================================
    map_box = (1130, 304, 5500, 3660)
    d.rectangle(map_box, fill=(232, 226, 208), outline=BORDER, width=5)

    R = 230.0
    dx = 1.5 * R
    dy = math.sqrt(3) * R
    # Center the 12x7 grid snugly inside map_box
    grid_w = 11 * dx + 2 * R
    grid_h = 6.5 * dy + dy
    OX = map_box[0] + (map_box[2] - map_box[0] - grid_w) / 2.0 + R
    OY = map_box[1] + (map_box[3] - map_box[1] - grid_h) / 2.0 + dy / 2.0 + 18

    def hex_center(col, row):
        cx = OX + (col - 1) * dx
        cy = OY + (row - 1) * dy + (dy / 2.0 if (col - 1) % 2 == 1 else 0.0)
        return (cx, cy)

    centers = {h["id"]: hex_center(h["col"], h["row"]) for h in hexes}

    # Soft province hex fills & fog hatching
    for h in hexes:
        cx, cy = centers[h["id"]]
        verts = hex_vertices(cx, cy, R)
        prov = h["province"]
        fill = PROVINCE_FILL.get(prov, (226, 220, 204))
        if h["terrain"] == "pass":
            fill = tuple(min(255, int(c * 0.96 + 10)) for c in fill)
        if h["permanent_fog"]:
            # Slightly cooler slate tint
            fill = (int(fill[0] * 0.88 + 18), int(fill[1] * 0.90 + 18), int(fill[2] * 0.95 + 16))
        d.polygon(verts, fill=fill, outline=PROVINCE_STROKE.get(prov, BORDER))

        # Permanent fog diagonal hatching (clipped approximately inside inner hex)
        if h["permanent_fog"]:
            for k in range(-4, 5):
                x1, y1 = cx - R * 0.62 + k * 34, cy + R * 0.48 - abs(k) * 8
                x2, y2 = cx - R * 0.30 + k * 34, cy - R * 0.48 + abs(k) * 8
                d.line([(x1, y1), (x2, y2)], fill=(142, 154, 166), width=2)

    # Crisp hex borders
    for h in hexes:
        cx, cy = centers[h["id"]]
        verts = hex_vertices(cx, cy, R)
        d.polygon(verts, outline=(112, 102, 86), width=3)

    # Precompute impassable & ferry edge sets
    impassable_set = set()
    ferry_map = {}
    for river in rivers:
        for a, b in river["impassable_edges"]:
            impassable_set.add((river["name"], tuple(sorted((a, b)))))
        for f in river["ferries"]:
            ferry_map[tuple(sorted(f["pair"]))] = (river["name"], f)

    impassable_edges_only = {e for _, e in impassable_set}

    # Highway connections (exclude impassable river edges)
    drawn_hw = set()
    for h in hexes:
        if not h["highway"]:
            continue
        a = h["id"]
        for b in h["neighbors"]:
            edge = tuple(sorted((a, b)))
            if edge in drawn_hw or edge in impassable_edges_only:
                continue
            if hex_map[b]["highway"]:
                drawn_hw.add(edge)
                p1, p2 = centers[a], centers[b]
                d.line([p1, p2], fill=(148, 114, 68), width=11)
                draw_dashed(d, p1, p2, fill=(248, 240, 218), width=4, dash=18, gap=14)

    # Shared edge endpoints helper (exact flat-top odd-q geometry)
    def shared_edge(a, b):
        c1, c2 = centers[a], centers[b]
        mx, my = (c1[0] + c2[0]) / 2.0, (c1[1] + c2[1]) / 2.0
        vx, vy = c2[0] - c1[0], c2[1] - c1[1]
        dist = math.hypot(vx, vy)
        # Perpendicular unit vector
        px, py = -vy / dist, vx / dist
        half = R / 2.0 + 4.0
        return (mx - px * half, my - py * half), (mx + px * half, my + py * half), (mx, my)

    # Draw impassable river edges
    for rname, (a, b) in sorted(impassable_set):
        v1, v2, _ = shared_edge(a, b)
        d.line([v1, v2], fill=RIVER_DARK, width=32)
        d.ellipse([v1[0] - 16, v1[1] - 16, v1[0] + 16, v1[1] + 16], fill=RIVER_DARK)
        d.ellipse([v2[0] - 16, v2[1] - 16, v2[0] + 16, v2[1] + 16], fill=RIVER_DARK)
        d.line([v1, v2], fill=RIVER_MID, width=18)
        d.line([(v1[0], v1[1] - 3), (v2[0], v2[1] - 3)], fill=RIVER_LIGHT, width=4)

    # Draw ferry edges + wooden bridge marker + pill labels
    ferry_labels = []
    for edge, (rname, f) in sorted(ferry_map.items()):
        a, b = edge
        v1, v2, (mx, my) = shared_edge(a, b)
        is_breakout = f.get("type") == "breakout_crossing"
        d.line([v1, v2], fill=RIVER_DARK if is_breakout else RIVER_MID, width=22)
        d.ellipse([v1[0] - 11, v1[1] - 11, v1[0] + 11, v1[1] + 11], fill=RIVER_DARK if is_breakout else RIVER_MID)
        d.ellipse([v2[0] - 11, v2[1] - 11, v2[0] + 11, v2[1] + 11], fill=RIVER_DARK if is_breakout else RIVER_MID)

        # Bridge rectangle perpendicular to river edge (pointing along crossing)
        c1, c2 = centers[a], centers[b]
        ang = math.degrees(math.atan2(c2[1] - c1[1], c2[0] - c1[0]))
        ux, uy = math.cos(math.radians(ang)), math.sin(math.radians(ang))
        px, py = -uy, ux
        bw, bh = 30, 14
        bpts = [
            (mx - ux * bw - px * bh, my - uy * bw - py * bh),
            (mx + ux * bw - px * bh, my + uy * bw - py * bh),
            (mx + ux * bw + px * bh, my + uy * bw + py * bh),
            (mx - ux * bw + px * bh, my - uy * bw + py * bh),
        ]
        d.polygon(bpts, fill=GOLD if is_breakout else FERRY_WOOD, outline=RED if is_breakout else (255, 250, 236))
        d.line(bpts + [bpts[0]], fill=RED if is_breakout else (255, 250, 236), width=3)
        if is_breakout:
            d.text((mx, my + 1), "★", font=f_hei(19), fill=(255, 250, 236), anchor="mm")
        ferry_labels.append((mx, my, f["name"], is_breakout))

    # Draw terrain glyphs & hex labels
    TAG_BADGE = {
        "zhaxi_reorg": ("整編", GOLD),
        "guiyang_crisis": ("危機", RED),
        "kunming_feint": ("昆明", BLUE),
        "zunyi_start": ("核心", RED),
        "kmt_hq_early": ("行營", BLUE),
        "9th_corps_feint": ("空城計", RED),
    }

    for h in hexes:
        cx, cy = centers[h["id"]]
        terr = h["terrain"]

        # Terrain emblem slightly above center
        if terr == "mountain":
            draw_mountain_glyph(d, cx, cy - 22, s=30, col=(84, 78, 66))
        elif terr == "hill":
            draw_hill_glyph(d, cx, cy - 18, s=28, col=(104, 94, 74))
        elif terr == "pass":
            draw_pass_glyph(d, cx, cy - 22, s=32, col=RED)
        elif terr == "city":
            d.rectangle([cx - 26, cy - 46, cx + 26, cy - 2], fill=(248, 240, 224), outline=BORDER, width=4)
            d.rectangle([cx - 14, cy - 34, cx + 14, cy - 14], fill=GOLD)
        elif terr == "river_port":
            d.ellipse([cx - 20, cy - 42, cx + 20, cy - 2], fill=RIVER_MID, outline=(252, 246, 234), width=3)
            d.text((cx, cy - 21), "渡", font=f_hei(21), fill=(255, 250, 238), anchor="mm")

        # City box double border hint
        if h["city_box"]:
            inner_v = hex_vertices(cx, cy, R - 16)
            d.polygon(inner_v, outline=BLUE if h["province"] == "四川" or h["id"] == "0107" else RED, width=4)

        # Airbase badge
        if h["airbase"]:
            draw_airbase_glyph(d, cx + 92, cy - 72, r=28)

        # Strategic pill badge
        tag = h.get("strategic_tag")
        if tag in TAG_BADGE:
            t_txt, t_col = TAG_BADGE[tag]
            tw = len(t_txt) * 22 + 20
            d.rounded_rectangle([cx - 122, cy - 92, cx - 122 + tw, cy - 54], radius=10, fill=t_col, outline=(255, 250, 238), width=2)
            d.text((cx - 122 + tw // 2, cy - 73), t_txt, font=f_hei(20), fill=(255, 250, 238), anchor="mm")

        # Permanent fog label pill
        if h["permanent_fog"]:
            d.text((cx, cy - 118), "山霧", font=f_hei(18), fill=(68, 86, 102), anchor="mm")

        # 4-digit hex ID at top (shifted slightly lower to give north-edge ferry bridges clear air)
        draw_halo_text(d, (cx, cy - 138), h["id"], f_num(25), (62, 54, 46), r=2, anchor="mm")

        # Chinese hex name at lower center
        name_sz = 34 if len(h["name"]) <= 3 else 28
        name_col = RED if terr == "pass" or h["id"] in ("0904", "0906") else (BLUE if h["id"] in ("0901", "0107", "0201", "0401") else INK)
        draw_halo_text(d, (cx, cy + 56), h["name"], f_song(name_sz), name_col, halo=(252, 248, 236), r=3, anchor="mm")

    # River name watermarks (clear placement)
    river_labels = [
        ("長  江", (centers["0501"][0] + centers["0502"][0]) / 2, (centers["0501"][1] + centers["0502"][1]) / 2 - 14),
        ("赤水河", (centers["0503"][0] + centers["0603"][0]) / 2 + 12, (centers["0503"][1] + centers["0603"][1]) / 2 + 6),
        ("烏  江", (centers["1005"][0] + centers["1006"][0]) / 2 + 10, (centers["1005"][1] + centers["1006"][1]) / 2 - 6),
        ("金沙江", (centers["0105"][0] + centers["0206"][0]) / 2 - 12, (centers["0105"][1] + centers["0206"][1]) / 2 - 12),
    ]
    for rtxt, rx, ry in river_labels:
        d.rounded_rectangle([rx - 72, ry - 26, rx + 72, ry + 26], radius=16, fill=RIVER_DARK, outline=(255, 250, 238), width=3)
        draw_bold(d, (rx, ry), rtxt, f_song(26), (242, 250, 255), anchor="mm")

    # Ferry name pill labels (smart placement perpendicular to bridge to avoid colliding with hex IDs)
    # Keep all 5 bottom tables super legible: tweak Air Strike & Stealth footers/sizes slightly and bump cell font by 0.
    # Also draw river names slightly larger with crisp halo; already super clean!
    # Double check map_box bottom y=3660 vs strip_y0=3700 (40px margin).
    # Fix 0802 -> 0903 & 0503 -> 0502 pill spacing so zero text overlap occurs!
    ferry_offsets = {
        "瀘州渡": (0, -34),
        "合江渡": (0, -34),
        "宜賓渡": (0, -34),
        "猿猴場渡": (0, -32),
        "土城渡": (18, 30),
        "太平渡": (0, 32),
        "二郎灘渡": (0, 32),
        "茅台渡": (0, 32),
        "江口渡": (-12, -32),
        "大塘渡": (26, 30),
        "梯子岩渡": (0, -32),
        "龍街渡": (0, -32),
        "皎平渡": (0, -32),
        "洪門渡": (0, -32),
    }
    for mx, my, fname, is_breakout in ferry_labels:
        short = fname.replace("（元厚）", "")
        fw = int(d.textlength(short, font=f_hei(17))) + 18
        ox, oy = ferry_offsets.get(short, (0, 30))
        d.rounded_rectangle([mx + ox - fw // 2, my + oy - 14, mx + ox + fw // 2, my + oy + 14], radius=8,
                            fill=(255, 250, 236), outline=RED if is_breakout else FERRY_WOOD, width=2)
        d.text((mx + ox, my + oy), short, font=f_hei(17), fill=RED if is_breakout else (106, 58, 22), anchor="mm")

    # ============================================================
    # 4. RIGHT COLUMN: PHASE TRACK, WEATHER, TIME LAPSE, BATTLE BOARD
    # ============================================================
    rx0, rx1 = 5540, W - 76

    # 4A. Campaign Phase Track
    ptop = draw_panel(d, (rx0, 304, rx1, 790), title="戰役四階段進程軌", header_color=RED, title_sz=28)
    phases = [
        ("階段 I", "封鎖長江（一渡赤水）", "初始 → 扎西整編完成"),
        ("階段 II", "圍剿黔北（二渡遵義）", "整編後 → 二占遵義完成"),
        ("階段 III", "貴陽危機（三渡調虎）", "遵義後 → 南渡烏江"),
        ("階段 IV", "封鎖金沙江（突圍）", "渡烏江 → 巧渡金沙江"),
    ]
    py = ptop + 20
    for idx, (pt, pn, pd) in enumerate(phases):
        bg = RED_SOFT if idx == 0 else (250, 246, 236)
        d.rectangle([rx0 + 22, py, rx1 - 22, py + 92], fill=bg, outline=RED if idx == 0 else BORDER, width=3)
        draw_bold(d, (rx0 + 42, py + 32), f"{pt}｜{pn}", f_song(26), RED if idx == 0 else BLUE, anchor="lm")
        d.text((rx0 + 42, py + 68), f"里程碑：{pd}", font=f_hei(21), fill=MUTED, anchor="lm")
        py += 102

    # 4B. Weather Check Table
    draw_mini_table(
        d, (rx0, 816, rx1, 1086),
        title="天候檢定（每次主動權易手 1d6）", header_color=BLUE,
        headers=["當前天候", "1–4", "5", "6"],
        col_ratios=[0.31, 0.23, 0.23, 0.23],
        rows=[
            ["晴朗（Good）", "晴朗", "晴朗", "轉陰雨"],
            ["陰雨（Bad）", "陰雨", "轉晴朗", "轉晴朗"],
        ],
        hdr_sz=22, cell_sz=22,
        footer="※ 轉交 AI 且擲出 1–2：額外抽 1 張事件卡",
    )

    # 4C. Time Lapse Table
    draw_mini_table(
        d, (rx0, 1112, rx1, 1482),
        title="時間推移表（移除軌跡段數）", header_color=BORDER,
        headers=["縱隊航速", "晴朗", "陰雨山霧", "情報限制"],
        col_ratios=[0.31, 0.17, 0.24, 0.28],
        rows=[
            ["極慢 (vs)", "2 段", "1d6 段", "最多 1 段*"],
            ["慢 (s)", "2 段", "1d6 段", "最多 1 段*"],
            ["中 (m)", "3 段", "1d6 段", "最多 2 段*"],
            ["快 (f)", "4 段", "1d6 段", "最多 2 段*"],
        ],
        hdr_sz=22, cell_sz=22,
        footer="* 移除掛有 INTEL 之段時啟動，最多移除 1 枚情報",
    )

    # 4D. Mountain Battle Board (3-Zone Surface Battle)
    btop = draw_panel(d, (rx0, 1508, rx1, 3660), title="三區山地野戰板（Mountain Battle Board）", header_color=BORDER, title_sz=26)

    # Round Track
    ry = btop + 24
    d.text((rx0 + 26, ry + 26), "輪次：", font=f_hei(25), fill=INK, anchor="lm")
    for i, rlbl in enumerate(["第 1 輪", "第 2 輪(雨終)", "第 3 輪(晴終)"]):
        bx = rx0 + 130 + i * 380
        d.rectangle([bx, ry, bx + 356, ry + 54], fill=(250, 246, 236), outline=RED if i >= 1 else BORDER, width=3)
        d.text((bx + 178, ry + 27), rlbl, font=f_hei(22), fill=RED if i >= 1 else INK, anchor="mm")

    # 5 Battle Zones stacked vertically: KMT Far -> KMT Near -> Close -> Red Near -> Red Far
    zones = [
        ("國軍外圍區（Far）", (214, 226, 240), BLUE, 286),
        ("國軍前沿區（Near）", (226, 234, 244), BLUE, 256),
        ("共同貼近區（Close）", (246, 228, 206), GOLD, 276),
        ("紅軍前沿區（Near）", (244, 222, 218), RED, 256),
        ("紅軍外圍區（Far）", (240, 210, 204), RED, 286),
    ]
    zy = ry + 78
    for zname, zfill, zborder, zh in zones:
        d.rectangle([rx0 + 24, zy, rx1 - 24, zy + zh], fill=zfill, outline=zborder, width=5)
        draw_bold(d, (rx0 + 48, zy + 36), zname, f_song(28), zborder, anchor="lm")
        d.text((rx1 - 48, zy + 36), "每輪：1.火力 → 2.穿插 → 3.機動 → 4.脫離", font=f_hei(18), fill=MUTED, anchor="rm")
        if "貼近" in zname:
            d.text((rx0 + 48, zy + zh - 28), "※ 迂迴穿插限未受損且未掩護之穿插單位自此區發動（打貼近/前沿）", font=f_hei(18), fill=(116, 78, 20), anchor="lm")
        zy += zh + 14

    # Compact Battle Tables inside bottom of Battle Board
    by0 = zy + 10
    d.rectangle([rx0 + 24, by0, rx1 - 24, 3634], fill=(250, 246, 236), outline=BORDER, width=3)
    bnotes = [
        ("射程與骰數", "外圍↔外圍＝極遠（遠FV，3d6取低2）｜外↔前/貼＝遠（遠FV，2d6）"),
        ("（續）", "前↔前＝近（近FV，2d6）｜前/貼↔貼＝貼近（近FV，3d6取高2）"),
        ("火力對射表", "骰和+FV+極慢(+2)/慢(+1)+掩護(-1)/碉堡(-2) → ≤8落空｜9–12:1中｜13+:2中"),
        ("迂迴穿插表", "2d6+極慢(+2)/慢(+1)（限1次）→ ≤10無效｜11+:2命中"),
        ("脫離檢定", "2d6+全遠(+2)+敵前/貼(-1)+己最慢(-1)+紅5殿後(+1) → ≥9全員脫離"),
        ("戰後收尾", "留存單位回展示板；雙方縱隊轉 Station 並各掛 CONTACT；再 VforI"),
    ]
    # Draw battle mini-tables text cleanly with slightly higher line spacing
    bny = by0 + 38
    for k, v in bnotes:
        draw_bold(d, (rx0 + 44, bny), k + "：", f_hei(21), RED if "火力" in k or "脫離" in k else BLUE, anchor="lm")
        d.text((rx0 + 206, bny), v, font=f_hei(20), fill=INK, anchor="lm")
        bny += 58 if bny + 58 < 3610 else 44

    # ============================================================
    # 5. BOTTOM ACTION TABLES STRIP (x = 1130..6940, y = 3700..4880)
    # ============================================================
    strip_y0, strip_y1 = 3700, 4880
    gap = 24
    # 5 tables side by side across width 5810
    total_sw = (W - 76) - 1130
    tws = [1180, 1180, 1220, 1080, total_sw - (1180 + 1180 + 1220 + 1080) - gap * 4]
    sx = 1130

    # 1. Sweep (Naval Search) Table
    draw_mini_table(
        d, (sx, strip_y0, sx + tws[0], strip_y1),
        title="搜索包抄表（Sweep｜結尾 SI）", header_color=BLUE,
        headers=["2d6", "0", "1–4", "5–9", "10–15", "16+"],
        col_ratios=[0.18, 0.16, 0.16, 0.16, 0.17, 0.17],
        rows=[
            ["≤4", "EL", "EL", "EL", "MISS", "MISS"],
            ["5", "SH", "EL", "EL", "EL", "MISS"],
            ["6–7", "SIG", "SH", "EL", "EL", "EL"],
            ["8–9", "SIG", "SIG", "SH", "EL", "EL"],
            ["10–11", "SK", "SIG", "SIG", "SH", "EL"],
            ["12", "SK", "SK", "SIG", "SIG", "SH"],
            ["13+", "SK", "SK", "SK", "SIG", "SIG"],
        ],
        hdr_sz=22, cell_sz=22,
        footer="EL=提早/延遲 SH=尾隨 SIG=發現 SK=小戰",
    )
    sx += tws[0] + gap

    # 2. Engage Table
    draw_mini_table(
        d, (sx, strip_y0, sx + tws[1], strip_y1),
        title="圍殲伏擊表（Engage｜結尾 VforI）", header_color=RED,
        headers=["2d6", "0", "1–4", "5–9", "10–13", "14+"],
        col_ratios=[0.18, 0.16, 0.16, 0.16, 0.17, 0.17],
        rows=[
            ["≤6", "CT", "MISS", "MISS", "MISS", "MISS"],
            ["7", "CLOS", "MISS", "MISS", "MISS", "MISS"],
            ["8", "BAT", "MISS", "MISS", "MISS", "MISS"],
            ["9", "BAT", "CLOS", "MISS", "MISS", "MISS"],
            ["10–11", "SURP", "BAT", "CLOS", "MISS", "MISS"],
            ["12", "SURP", "BAT", "CLOS", "CT", "MISS"],
            ["13+", "SURP", "SURP", "BAT", "CT", "CT"],
        ],
        hdr_sz=22, cell_sz=22,
        footer="目標必為 Station｜CT=接觸 CLOS=逼近 BAT=野戰 SURP=突襲",
    )
    sx += tws[1] + gap

    # 3. Air Strike Table
    draw_mini_table(
        d, (sx, strip_y0, sx + tws[2], strip_y1),
        title="空襲轟炸表（晴天專用｜結尾 VforI）", header_color=(62, 82, 114),
        headers=["2d6", "0", "1–4", "5–9", "10–15", "16+"],
        col_ratios=[0.16, 0.17, 0.17, 0.17, 0.17, 0.16],
        rows=[
            ["≤6", "CT", "MISS", "MISS", "MISS", "MISS"],
            ["7", "Hvs+CT", "Hvs", "MISS", "MISS", "MISS"],
            ["8", "Hs+CT", "Hvs+CT", "Hvs", "MISS", "MISS"],
            ["9–10", "H+CT", "Hs+CT", "Hvs+CT", "MISS", "MISS"],
            ["11–12", "DMG+CT", "H+CT", "Hs+CT", "Hvs+CT", "MISS"],
            ["13–14", "DMG+H", "DMG+CT", "H+CT", "Hs+CT", "CT"],
            ["15+", "DMG+H*", "DMG+H", "DMG+CT", "H+CT", "Hs+CT"],
        ],
        hdr_sz=21, cell_sz=19,
        footer="國軍 ≤2 格｜Hvs/Hs=限速命中 H=命中 DMG=受損",
    )
    sx += tws[2] + gap

    # 4. Stealth Attack Table
    draw_mini_table(
        d, (sx, strip_y0, sx + tws[3], strip_y1),
        title="情報游擊攻擊表（VforI）", header_color=(72, 92, 64),
        headers=["2d6", "0", "1", "2–3", "4–6", "7+"],
        col_ratios=[0.19, 0.17, 0.16, 0.16, 0.16, 0.16],
        rows=[
            ["≤7", "MISS", "MISS", "MISS", "MISS", "MISS"],
            ["8–9", "Hvs", "MISS", "MISS", "MISS", "MISS"],
            ["10–11", "Hs", "Hvs", "MISS", "MISS", "MISS"],
            ["12", "H", "Hs", "MISS", "MISS", "MISS"],
            ["13", "H+CT", "H", "Hvs", "MISS", "MISS"],
            ["14+", "DMG+CT", "H+CT", "Hs", "Hvs", "MISS"],
        ],
        hdr_sz=21, cell_sz=20,
        footer="深山伏擊 +2｜打輜重軍委 +2｜攻擊後移除",
    )
    sx += tws[3] + gap

    # 5. Interruption Table (2022 Reprint)
    draw_mini_table(
        d, (sx, strip_y0, sx + tws[4], strip_y1),
        title="中斷表（2022 版｜無修正）", header_color=BORDER,
        headers=["2d6", "1 情報", "2 情報", "3 情報", "4+ 情報"],
        col_ratios=[0.20, 0.20, 0.20, 0.20, 0.20],
        rows=[
            ["2–4", "-0 警戒", "-1 警戒", "-2 警戒", "S 溜走"],
            ["5–6", "-1 警戒", "-2 警戒", "S 溜走", "VforI"],
            ["7", "-2 警戒", "S 溜走", "VforI", "IC 移交"],
            ["8–9", "S 溜走", "VforI", "IC 移交", "IC 移交"],
            ["10–12", "VforI", "IC 移交", "IC 移交", "IC 移交"],
        ],
        hdr_sz=20, cell_sz=20,
        footer="S=取消，守方選免費 Signals 或迴避，再 VforI",
    )

    # Save master PNG + preview PNG
    master_png = OUT_DIR / "四渡赤水_作戰版圖_A2_300DPI.png"
    preview_png = OUT_DIR / "四渡赤水_作戰版圖_預覽.png"
    im.save(master_png, optimize=False)
    prev = im.resize((2000, int(2000 * H / W)), Image.Resampling.LANCZOS)
    prev.save(preview_png, optimize=True)

    # Save A2 single-sheet PDF
    a2_pdf = OUT_DIR / "四渡赤水_作戰版圖_A2_單張列印.pdf"
    c = rl_canvas.Canvas(str(a2_pdf), pagesize=landscape(A2))
    pw, ph = landscape(A2)
    c.drawImage(str(master_png), 0, 0, width=pw, height=ph, preserveAspectRatio=False)
    c.showPage()
    c.save()

    # Save 4x A4 landscape tiled PDF (2x2 with 10mm overlap and registration marks)
    tiled_pdf = OUT_DIR / "四渡赤水_作戰版圖_4xA4_拼接列印.pdf"
    c = rl_canvas.Canvas(str(tiled_pdf), pagesize=landscape(A4))
    apw, aph = landscape(A4)
    margin = 6 * mm
    overlap = 10 * mm
    usable_w = apw - 2 * margin
    usable_h = aph - 2 * margin
    # Image spans 2*usable_w - overlap by 2*usable_h - overlap (fit proportionally)
    total_w_pt = 2 * usable_w - overlap
    total_h_pt = 2 * usable_h - overlap
    scale = min(total_w_pt / W, total_h_pt / H)
    px_per_pt = 1.0 / scale
    crop_w = int(usable_w * px_per_pt)
    crop_h = int(usable_h * px_per_pt)
    step_x = int((usable_w - overlap) * px_per_pt)
    step_y = int((usable_h - overlap) * px_per_pt)

    labels = [("左上 1/4", 0, 0), ("右上 2/4", 1, 0), ("左下 3/4", 0, 1), ("右下 4/4", 1, 1)]
    for lbl, gx, gy in labels:
        x0 = min(gx * step_x, max(0, W - crop_w))
        y0 = min(gy * step_y, max(0, H - crop_h))
        x1 = min(W, x0 + crop_w)
        y1 = min(H, y0 + crop_h)
        tile = im.crop((x0, y0, x1, y1))
        tmp_path = OUT_DIR / f"_tmp_tile_{gx}_{gy}.png"
        tile.save(tmp_path)
        tw_pt = (x1 - x0) * scale
        th_pt = (y1 - y0) * scale
        c.drawImage(str(tmp_path), margin, margin + (usable_h - th_pt), width=tw_pt, height=th_pt)
        # Registration crop marks at corners
        c.setStrokeColorRGB(0.45, 0.35, 0.25)
        c.setLineWidth(0.5)
        for mx in (margin, margin + usable_w):
            for my in (margin, margin + usable_h):
                c.line(mx - 4 * mm, my, mx + 4 * mm, my)
                c.line(mx, my - 4 * mm, mx, my + 4 * mm)
        c.setFont("Helvetica", 7)
        c.drawString(margin, 2 * mm, f"Sichishui A2 Map Tile {gx + 1}-{gy + 1} (overlap 10mm)")
        c.showPage()
        tmp_path.unlink(missing_ok=True)
    c.save()

    print(f"MAP DONE: {master_png.name} ({W}x{H}), {a2_pdf.name}, {tiled_pdf.name}")


if __name__ == "__main__":
    main()
