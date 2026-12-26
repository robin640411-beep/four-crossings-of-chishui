#!/usr/bin/env python3
"""Render Classic Wargame 3D Stepped Layer-Cake Contour Map + 25% NASA SRTM Hillshade
for 《四渡赤水》 Clean Full-Bleed Landscape ISO A1 Map (841x594 mm @ 300 DPI, 25x15 = 375 hexes, 35.0 mm hexes).

Naturalized Classic Wargame Cartography (v2 — Organic Contours, Meandering Rivers, Winding 1935 Highways):
  1. Organic Topographic Mountain Contour Edges:
     - Every hex interior remains 100% locked to its unique integer elevation level (0級..7級, 每格高程唯一).
     - Across level-changing hexsides, contour lines follow REAL sub-hex NASA SRTM ridges/spurs/gorges +
       multi-octave topographic cragginess + river-gorge V-notching (strictly nested, zero detached islands,
       eliminating artificial hexagonal honeycomb edges!).
     - Each terrace casts a soft SE 3D drop-shadow + NW sunlit rim highlight + crisp sepia contour line,
       overlaid with exact 25% continuous NASA SRTM 3D slope hillshade.
  2. Natural Meandering Hexside Rivers:
     - Eliminates rigid 120-deg hex-vertex pipe corners via constrained Chaikin relaxation + real-geography pull,
       layered with asymmetric multi-harmonic river meanders, upstream-to-downstream width tapering, exact
       tributary confluences, and timber bridges rotated perpendicular to the local curved river channel —
       while staying tightly bound (~±3 mm) to each playable river hexside!
  3. Natural Winding 1935 Mountain Highways:
     - Continuous Catmull-Rom splines through SRTM-valley-biased waypoints, skirting town blocks, crossing
       squarely over timber ferry bridges, threading directly through rotated ')(' mountain pass throats,
       and winding with elevation-scaled switchback bends in high mountain terrain.

Outputs:
  1. 05_原型與輸出/原型測試_橫式A1局部_層狀等高線疊加25山影.png
  2. 05_原型與輸出/原型測試_橫式A1純淨全圖_無框線版.png
"""
import hashlib
import heapq
import math
import random
from collections import defaultdict, deque
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
DEM_DIR = ROOT / "01_歷史與資料" / "dem_cache"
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


def draw_halo_text(d, pos, txt, font, fill, halo=(247, 243, 230), r=3, anchor=None):
    kw = {"anchor": anchor} if anchor else {}
    x, y = pos
    for ox in (-r, 0, r):
        for oy in (-r, 0, r):
            if ox or oy:
                d.text((x + ox, y + oy), txt, font=font, fill=halo, **kw)
    d.text((x, y), txt, font=font, fill=fill, **kw)


def stable_seed(tag):
    return int.from_bytes(hashlib.md5(tag.encode("utf-8")).digest()[:8], "big")


# --- Landscape ISO A1 Full-Canvas Geometry (841 x 594 mm @ 300 DPI) ---
W_A1, H_A1 = 9933, 7016
PX_PER_MM = 300.0 / 25.4
MAP_BOX = (180, 180, 9753, 6836)
MW = MAP_BOX[2] - MAP_BOX[0]  # 9573 px
MH = MAP_BOX[3] - MAP_BOX[1]  # 6656 px
CX_MAP = (MAP_BOX[0] + MAP_BOX[2]) / 2.0
CY_MAP = (MAP_BOX[1] + MAP_BOX[3]) / 2.0

COLS, ROWS = 25, 15
DY_PX = 35.0 * PX_PER_MM          # 413.385827 px (35.0 mm flat-to-flat)
R_PX = DY_PX / math.sqrt(3.0)     # 238.668416 px

LON0, LAT0 = 105.45, 27.40
COS_LAT = math.cos(math.radians(27.4))
LAT_SPAN = 5.60
DEG_LAT_PX = LAT_SPAN / MH
DEG_LON_PX = DEG_LAT_PX / COS_LAT

# --- 8-Level Distinct Warm Earth Palette Optimized for 3D Extruded Side-Walls + Top Bevels ---
LEVEL_SPECS = [
    (0, "600公尺下",     (218, 228, 198), "0級 盆地平原", "暴露(空襲/搜索+1)"),
    (1, "600–900公尺",   (231, 220, 190), "1級 河谷淺丘", "同高1點/變高2點"),
    (2, "900–1200公尺",  (213, 193, 151), "2級 高原一層", "同高1點/變高2點"),
    (3, "1200–1450公尺", (195, 165, 115), "3級 高原二層", "同高1點/變高2點"),
    (4, "1450–1800公尺", (175, 138,  87), "4級 高山峻嶺", "山峰2點/游擊+2"),
    (5, "1800–2200公尺", (154, 113,  65), "5級 烏蒙高嶺", "山峰2點/永久山霧"),
    (6, "2200–2700公尺", (133,  91,  48), "6級 烏蒙高峰", "山峰2點/永久山霧"),
    (7, "2700公尺上",    (112,  72,  34), "7級 西康極峰", "山峰2點/永久山霧"),
]
LEVEL_COLORS = {lv: rgb for lv, _, rgb, _, _ in LEVEL_SPECS}

# Piecewise-linear mapping from meters -> continuous level*32 (exact contour thresholds 16,48,80,112,144,176,208)
ELEV_LV32_KNOTS = [
    (220.0,   0.0),
    (600.0,  16.0),
    (900.0,  48.0),
    (1200.0, 80.0),
    (1450.0, 112.0),
    (1800.0, 144.0),
    (2200.0, 176.0),
    (2700.0, 208.0),
    (3350.0, 232.0),
]

INK = (31, 23, 16)
MUTED = (78, 62, 46)
BORDER = (59, 45, 31)
GOLD = (158, 114, 42)
RED = (146, 34, 22)
BLUE = (27, 78, 115)

# Vintage Military Map River & Road Palette
RIVER_BANK = (39, 86, 120)     # #275678
RIVER_CORE = (130, 185, 214)   # #82B9D6
RIVER_MID = (160, 206, 228)    # Subtle great-river mid-channel current
RIVER_HI = (212, 236, 248)
RIVER_LABEL = (16, 62, 114)    # Deep classic hydrographic navy for river names
BRIDGE_FILL = (227, 188, 124)  # #E3BC7C
BRIDGE_EDGE = (59, 33, 14)     # #3B210E
HW_HALO = (243, 230, 202)
HW_CASE = (63, 34, 14)         # #3F220E
HW_FILL = (232, 172, 92)       # #E8AC5C


def elev_to_level(e):
    if e < 600:
        return 0
    if e < 900:
        return 1
    if e < 1200:
        return 2
    if e < 1450:
        return 3
    if e < 1800:
        return 4
    if e < 2200:
        return 5
    if e < 2700:
        return 6
    return 7


def elev_to_lv32(e):
    if e <= ELEV_LV32_KNOTS[0][0]:
        return 0
    for i in range(len(ELEV_LV32_KNOTS) - 1):
        e0, v0 = ELEV_LV32_KNOTS[i]
        e1, v1 = ELEV_LV32_KNOTS[i + 1]
        if e <= e1:
            t = (e - e0) / (e1 - e0)
            return max(0, min(255, int(round(v0 + t * (v1 - v0)))))
    return 232


def lonlat_to_tile_px(lon, lat):
    n = 256.0
    x = (lon + 180.0) / 360.0 * n * 256.0
    lr = math.radians(lat)
    y = (1.0 - math.log(math.tan(lr) + 1.0 / math.cos(lr)) / math.pi) / 2.0 * n * 256.0
    return x, y


def ll_to_xy(lon, lat):
    return (CX_MAP + (lon - LON0) / DEG_LON_PX, CY_MAP - (lat - LAT0) / DEG_LAT_PX)


def xy_to_ll(x, y):
    return (LON0 + (x - CX_MAP) * DEG_LON_PX, LAT0 - (y - CY_MAP) * DEG_LAT_PX)


def hex_vertices(cx, cy, r):
    return [(cx + r * math.cos(math.radians(60 * k)), cy + r * math.sin(math.radians(60 * k))) for k in range(6)]


def load_dem_40():
    x0, y0 = 199, 105
    mosaic = Image.new("RGB", (8 * 256, 5 * 256))
    for tx in range(199, 207):
        for ty in range(105, 110):
            mosaic.paste(Image.open(DEM_DIR / f"8_{tx}_{ty}.png").convert("RGB"), ((tx - x0) * 256, (ty - y0) * 256))
    return mosaic, x0 * 256.0, y0 * 256.0


def sample_elev(px, ox, oy, lon, lat, mw, mh):
    gx, gy = lonlat_to_tile_px(lon, lat)
    ix = max(0, min(mw - 1, int(round(gx - ox))))
    iy = max(0, min(mh - 1, int(round(gy - oy))))
    r, g, b = px[ix, iy]
    return (r * 256.0 + g + b / 256.0) - 32768.0


def build_dem_grids(mosaic, ox, oy, gw=1360):
    """Build BOTH 25% hillshade grid AND real continuous SRTM level*32 topographic contour grid."""
    mpx = mosaic.load()
    mw_m, mh_m = mosaic.size
    gh = int(round(gw * H_A1 / W_A1))
    lon_l, lat_t = xy_to_ll(0, 0)
    lon_r, lat_b = xy_to_ll(W_A1, H_A1)

    elev = [[0.0] * gw for _ in range(gh)]
    for j in range(gh):
        lat = lat_t - (j / (gh - 1)) * (lat_t - lat_b)
        for i in range(gw):
            lon = lon_l + (i / (gw - 1)) * (lon_r - lon_l)
            elev[j][i] = sample_elev(mpx, ox, oy, lon, lat, mw_m, mh_m)

    smooth = [[0.0] * gw for _ in range(gh)]
    srtm_lv_im = Image.new("L", (gw, gh), 0)
    lv_px = srtm_lv_im.load()
    for j in range(gh):
        j0, j1 = max(0, j - 1), min(gh - 1, j + 1)
        for i in range(gw):
            i0, i1 = max(0, i - 1), min(gw - 1, i + 1)
            sv = (
                elev[j0][i0] + 2 * elev[j0][i] + elev[j0][i1]
                + 2 * elev[j][i0] + 4 * elev[j][i] + 2 * elev[j][i1]
                + elev[j1][i0] + 2 * elev[j1][i] + elev[j1][i1]
            ) / 16.0
            smooth[j][i] = sv
            lv_px[i, j] = elev_to_lv32(sv)

    dx_m = (lon_r - lon_l) * COS_LAT * 111320.0 / gw
    dy_m = (lat_t - lat_b) * 111320.0 / gh
    az = math.radians(315.0)
    alt = math.radians(42.0)
    lx = -math.sin(az) * math.cos(alt)
    ly = math.cos(az) * math.cos(alt)
    lz = math.sin(alt)
    flat_dot = lz
    vexag = 4.2

    sh_im = Image.new("L", (gw, gh), 128)
    spx = sh_im.load()
    for j in range(gh):
        j0, j1 = max(0, j - 1), min(gh - 1, j + 1)
        for i in range(gw):
            i0, i1 = max(0, i - 1), min(gw - 1, i + 1)
            dzdx = (smooth[j][i1] - smooth[j][i0]) / (2.0 * dx_m) * vexag
            dzdy = (smooth[j1][i] - smooth[j0][i]) / (2.0 * dy_m) * vexag
            nx, ny, nz = -dzdx, -dzdy, 1.0
            nlen = math.sqrt(nx * nx + ny * ny + nz * nz)
            dot = (nx * lx + ny * ly + nz * lz) / nlen
            delta = max(-1.0, min(1.0, (dot - flat_dot) * 2.35))
            spx[i, j] = max(0, min(255, int(round(128.0 + delta * 127.0))))

    # Build deterministic multi-octave ridged topographic noise over full A1 domain (1360x961)
    # so regional crops and full-map renders share the EXACT same natural spurs & gullies!
    rng = random.Random(19350119)
    octaves = [
        (72, 51, 0.56),    # macro spurs & coves (~0.58 R_PX)
        (156, 110, 0.34),  # medium dendritic ridges/gullies (~0.27 R_PX)
        (280, 198, 0.10),  # subtle rocky crags (~0.15 R_PX, smooth enough for zero crumbs)
    ]
    acc = None
    for ow, oh, weight in octaves:
        g = Image.new("L", (ow, oh))
        # Asymmetric ridged distribution: sharp valley notches + natural spurs
        vals = []
        for _ in range(ow * oh):
            u = rng.random() * 2.0 - 1.0
            # Ridged blend: mixes symmetric wave with V-valley notch (|u| - 0.5)
            ridged = 0.62 * u + 0.38 * (1.0 - 2.0 * abs(u))
            vals.append(max(0, min(255, int(round(128.0 + ridged * 122.0)))))
        g.putdata(vals)
        up = g.resize((gw, gh), Image.Resampling.BICUBIC)
        if acc is None:
            acc = up.point(lambda v, w=weight: int(round(128 + (v - 128) * w)))
        else:
            part = up.point(lambda v, w=weight: int(round(128 + (v - 128) * w)))
            # Add centered around 128
            pos = part.point(lambda v: max(0, v - 128))
            neg = part.point(lambda v: max(0, 128 - v))
            acc = ImageChops.subtract(ImageChops.add(acc, pos), neg)

    return sh_im, srtm_lv_im, acc


RIVERS_GEO = [
    ("金沙江—長江", True, [
        (100.95, 26.55), (101.50, 26.15), (101.87, 25.95), (102.39, 26.30),
        (102.98, 26.27), (102.93, 26.91), (103.40, 27.65), (103.75, 28.10),
        (104.16, 28.64), (104.64, 28.75), (105.44, 28.87), (105.84, 28.81),
        (106.26, 29.29), (106.55, 29.56), (107.39, 29.71), (108.35, 30.15),
    ], False),
    ("赤水河", False, [
        (104.88, 27.52), (105.35, 27.65), (105.82, 27.78), (106.38, 27.85),
        (106.24, 28.02), (106.15, 28.14), (106.03, 28.31), (105.97, 28.38),
        (105.70, 28.59), (105.84, 28.81),
    ], True),
    ("烏江", False, [
        (104.60, 26.85), (105.60, 26.92), (106.05, 27.08), (106.45, 27.18),
        (106.79, 27.32), (107.38, 27.25), (107.85, 27.58), (108.25, 27.94),
        (108.40, 28.56), (108.05, 29.10), (107.42, 29.71),
    ], True),
    ("嘉陵江", False, [
        (106.05, 30.18), (106.27, 29.97), (106.42, 29.78), (106.55, 29.56),
    ], True),
    ("沱江", False, [
        (104.85, 30.10), (105.05, 29.58), (105.28, 29.22), (105.44, 28.87),
    ], True),
    ("岷江", False, [
        (103.95, 30.15), (104.15, 29.55), (104.45, 29.10), (104.64, 28.75),
    ], True),
    ("北盤江", False, [
        (103.85, 25.95), (104.45, 25.95), (105.15, 25.88), (105.62, 25.68),
        (106.08, 25.15), (106.40, 24.65),
    ], False),
]

LOCKED_LANDMARKS = [
    ("1602", "重慶", {"city": True, "air": True}),
    ("1603", "綦江", {}),
    ("1705", "松坎", {"pass": True}),
    ("1706", "桐梓", {}),
    ("1707", "婁山關", {"pass": True}),
    ("1708", "遵義", {"city": True}),
    ("1709", "息烽", {}),
    ("1610", "貴陽", {"city": True, "air": True}),
    ("1404", "赤水縣", {}),
    ("1405", "猿猴場", {}),
    ("1505", "土城(青槓坡)", {"pass": True}),
    ("1506", "太平渡(二郎灘)", {}),
    ("1507", "茅台", {}),
    ("1606", "仁懷", {}),
    ("1607", "魯班場(苟壩)", {"pass": True}),
    ("1508", "打鼓新場", {}),
    ("1406", "古藺", {}),
    ("1306", "敘永", {}),
    ("1206", "扎西", {}),
    ("1104", "宜賓", {"city": True, "air": True}),
    ("1304", "瀘州", {"city": True, "air": True}),
    ("1403", "合江", {}),
    ("1503", "江津", {}),
    ("1103", "自貢", {}),
    ("1201", "內江", {"city": True}),
    ("1402", "永川", {}),
    ("1501", "合川", {}),
    ("1902", "涪陵", {}),
    ("1806", "綏陽", {}),
    ("1907", "湄潭", {}),
    ("1808", "馬鬃嶺", {}),
    ("1909", "余慶", {}),
    ("1809", "甕安", {}),
    ("1910", "黃平", {}),
    ("2107", "思南", {}),
    ("2105", "沿河", {}),
    ("2008", "石阡", {}),
    ("2207", "梵淨山", {"pass": True}),
    ("2407", "銅仁", {"city": True}),
    ("2305", "秀山", {}),
    ("2204", "酉陽", {}),
    ("2508", "芷江(湘西)", {}),
    ("1207", "鎮雄", {}),
    ("1308", "畢節", {}),
    ("1408", "大定(大方)", {}),
    ("1509", "黔西", {}),
    ("1410", "織金", {}),
    ("0909", "威寧", {}),
    ("0808", "昭通", {}),
    ("1411", "安順", {}),
    ("1312", "關嶺", {"pass": True}),
    ("1114", "興義", {}),
    ("1013", "盤縣", {}),
    ("0911", "宣威", {}),
    ("0813", "曲靖", {}),
    ("0613", "尋甸", {}),
    ("0614", "嵩明", {}),
    ("0515", "昆明", {"city": True, "air": True}),
    ("0212", "元謀(龍街)", {}),
    ("0412", "祿勸", {}),
    ("0411", "皎平渡", {}),
    ("0611", "洪門渡", {}),
    ("0609", "巧家", {}),
    ("0410", "會理", {}),
    ("0406", "西昌", {"city": True}),
    ("0503", "富林(大渡河南)", {}),
    ("0902", "樂山", {}),
    ("0601", "雅安", {}),
]

SECONDARY_LANDMARKS = [
    ("屏山", 104.16, 28.64), ("南溪", 104.98, 28.84), ("榮昌", 105.59, 29.40),
    ("璧山", 106.23, 29.59), ("南川", 107.10, 29.16), ("正安", 107.44, 28.55),
    ("道真", 107.60, 28.88), ("習水", 106.20, 28.33), ("興文", 105.24, 28.30),
    ("筠連", 104.51, 28.17), ("雷波", 103.57, 28.26), ("水城", 104.95, 26.55),
    ("普安", 104.96, 25.79), ("羅平", 104.31, 24.90), ("陸良", 103.66, 25.03),
    ("武定", 102.40, 25.53), ("楚雄", 101.55, 25.03), ("會東", 102.58, 26.63),
    ("寧南", 102.75, 27.06), ("冕寧", 102.17, 28.55), ("峨眉", 103.48, 29.60),
    ("惠水", 106.66, 26.13), ("龍里", 106.98, 26.45), ("都勻", 107.52, 26.26),
    ("凱里", 107.98, 26.58), ("鎮遠", 108.42, 27.05), ("施秉", 108.12, 27.03),
    ("印江", 108.40, 27.99), ("松桃", 109.20, 28.15), ("鳳凰", 109.60, 27.95),
    ("沅陵外圍", 109.85, 28.45), ("靖縣方向", 109.40, 26.58), ("獨山", 107.54, 25.83),
    ("羅甸", 106.75, 25.43), ("貞豐", 105.65, 25.39),
]

FERRY_TARGETS = [
    ("金沙江—長江", "龍街渡", 101.87, 25.98, "breakout"),
    ("金沙江—長江", "皎平渡", 102.39, 26.32, "breakout"),
    ("金沙江—長江", "洪門渡", 102.98, 26.30, "breakout"),
    ("金沙江—長江", "蒙姑渡", 103.05, 27.15, "breakout"),
    ("金沙江—長江", "宜賓渡", 104.64, 28.76, "breakout"),
    ("金沙江—長江", "瀘州渡", 105.44, 28.88, "breakout"),
    ("金沙江—長江", "合江渡", 105.84, 28.83, "breakout"),
    ("金沙江—長江", "江津渡", 106.22, 29.26, "breakout"),
    ("金沙江—長江", "重慶江渡", 106.55, 29.55, "highway"),
    ("赤水河", "赤水渡", 105.75, 28.60, "ferry"),
    ("赤水河", "猿猴場渡", 105.95, 28.38, "ferry"),
    ("赤水河", "土城渡", 106.03, 28.27, "ferry"),
    ("赤水河", "太平渡", 106.12, 28.12, "ferry"),
    ("赤水河", "茅台渡", 106.28, 27.88, "ferry"),
    ("烏江", "鴨池河渡", 106.15, 27.08, "ferry"),
    ("烏江", "江口渡", 106.48, 27.22, "ferry"),
    ("烏江", "烏江渡", 106.79, 27.32, "ferry"),
    ("烏江", "梯子岩渡", 107.22, 27.30, "ferry"),
    ("烏江", "思南渡", 108.25, 27.94, "ferry"),
    ("烏江", "沿河渡", 108.45, 28.55, "ferry"),
    ("北盤江", "關嶺鐵索橋", 105.55, 25.72, "ferry"),
    ("北盤江", "盤江橋", 104.75, 25.88, "ferry"),
    ("沱江", "瀘州沱渡", 105.35, 29.02, "highway"),
    ("岷江", "宜賓岷渡", 104.52, 28.90, "highway"),
    ("嘉陵江", "合川渡", 106.32, 29.85, "highway"),
]

HIGHWAY_CHAINS = [
    ["重慶", "綦江", "松坎", "桐梓", "婁山關", "遵義", "息烽", "貴陽"],
    ["貴陽", "安順", "關嶺", "盤縣", "宣威", "曲靖", "尋甸", "嵩明", "昆明"],
    ["貴陽", "甕安", "黃平", "銅仁", "芷江(湘西)"],
    ["重慶", "永川", "內江", "自貢", "宜賓"],
    ["宜賓", "瀘州", "合江", "江津", "重慶"],
    ["瀘州", "敘永", "古藺"],
    ["重慶", "涪陵", "酉陽", "秀山", "銅仁"],
]


# --- Spline & Geometry Helpers ---
def closest_pt_on_polyline(px, py, poly):
    best_pt = poly[0]
    best_d = 1e18
    for i in range(len(poly) - 1):
        x1, y1 = poly[i]
        x2, y2 = poly[i + 1]
        dx, dy = x2 - x1, y2 - y1
        t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))) if (dx or dy) else 0.0
        qx, qy = x1 + t * dx, y1 + t * dy
        dd = math.hypot(px - qx, py - qy)
        if dd < best_d:
            best_d = dd
            best_pt = (qx, qy)
    return best_pt, best_d


def catmull_rom_chain(pts, samples_per_seg=14):
    """Centripetal Catmull-Rom spline with zero cusps or overshoots."""
    if len(pts) < 2:
        return list(pts)
    # Deduplicate near-identical consecutive control points
    clean = [pts[0]]
    for p in pts[1:]:
        if math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 2.5:
            clean.append(p)
    if len(clean) < 2:
        return clean
    p0 = (2 * clean[0][0] - clean[1][0], 2 * clean[0][1] - clean[1][1])
    pn = (2 * clean[-1][0] - clean[-2][0], 2 * clean[-1][1] - clean[-2][1])
    ext = [p0] + clean + [pn]

    out = []
    for i in range(len(clean) - 1):
        P0, P1, P2, P3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]

        def tj(ti, pa, pb):
            d = math.hypot(pb[0] - pa[0], pb[1] - pa[1])
            return ti + max(1.0, math.sqrt(d))

        t0 = 0.0
        t1 = tj(t0, P0, P1)
        t2 = tj(t1, P1, P2)
        t3 = tj(t2, P2, P3)
        steps = samples_per_seg if i < len(clean) - 2 else samples_per_seg + 1
        for s in range(steps):
            if i < len(clean) - 2 and s == steps:
                continue
            t = t1 + (t2 - t1) * (s / float(samples_per_seg))
            A1 = ((t1 - t) / (t1 - t0) * P0[0] + (t - t0) / (t1 - t0) * P1[0],
                  (t1 - t) / (t1 - t0) * P0[1] + (t - t0) / (t1 - t0) * P1[1])
            A2 = ((t2 - t) / (t2 - t1) * P1[0] + (t - t1) / (t2 - t1) * P2[0],
                  (t2 - t) / (t2 - t1) * P1[1] + (t - t1) / (t2 - t1) * P2[1])
            A3 = ((t3 - t) / (t3 - t2) * P2[0] + (t - t2) / (t3 - t2) * P3[0],
                  (t3 - t) / (t3 - t2) * P2[1] + (t - t2) / (t3 - t2) * P3[1])
            B1 = ((t2 - t) / (t2 - t0) * A1[0] + (t - t0) / (t2 - t0) * A2[0],
                  (t2 - t) / (t2 - t0) * A1[1] + (t - t0) / (t2 - t0) * A2[1])
            B2 = ((t3 - t) / (t3 - t1) * A2[0] + (t - t1) / (t3 - t1) * A3[0],
                  (t3 - t) / (t3 - t1) * A2[1] + (t - t1) / (t3 - t1) * A3[1])
            C = ((t2 - t) / (t2 - t1) * B1[0] + (t - t1) / (t2 - t1) * B2[0],
                 (t2 - t) / (t2 - t1) * B1[1] + (t - t1) / (t2 - t1) * B2[1])
            out.append(C)
    return out


def naturalize_river_curve(rname, raw_verts, geo_pts, edge_hex_levels, join_yangtze_curve=None):
    """Transform rigid 120-deg hex-vertex river polyline into an organic meandering river
    that still stays tightly bound (~±3.2 mm) to its playable hexsides."""
    orig = list(raw_verts)
    cur = list(raw_verts)
    n = len(cur)

    # 1. Constrained vertex relaxation + real-geography pull (erases 120-deg hexagonal pipe kinks!)
    max_drift = 44.0  # <= 3.7 mm on 35 mm hexes: dissolves 2.5mm hex zig-zag while hugging hexside!
    for _ in range(4):
        nxt = [cur[0]]
        for i in range(1, n - 1):
            mx = 0.5 * (cur[i - 1][0] + cur[i + 1][0])
            my = 0.5 * (cur[i - 1][1] + cur[i + 1][1])
            gx, gy = closest_pt_on_polyline(cur[i][0], cur[i][1], geo_pts)[0]
            tx = cur[i][0] * 0.34 + mx * 0.52 + gx * 0.14
            ty = cur[i][1] * 0.34 + my * 0.52 + gy * 0.14
            dx, dy = tx - orig[i][0], ty - orig[i][1]
            dd = math.hypot(dx, dy)
            if dd > max_drift:
                tx = orig[i][0] + dx / dd * max_drift
                ty = orig[i][1] + dy / dd * max_drift
            nxt.append((tx, ty))
        nxt.append(cur[-1])
        cur = nxt

    # If tributary joins Yangtze, snap final vertex directly onto the already-meandered Yangtze curve
    confluence_pt = None
    if join_yangtze_curve:
        confluence_pt, _ = closest_pt_on_polyline(orig[-1][0], orig[-1][1], join_yangtze_curve)
        cur[-1] = confluence_pt

    # 2. Smooth spline through relaxed river spine
    spine = catmull_rom_chain(cur, samples_per_seg=16)

    # 3. Superimpose asymmetric multi-harmonic natural river meanders (oxbows in plains, rocky bends in gorges)
    rng = random.Random(stable_seed("river:" + rname))
    p1 = rng.random() * math.tau
    p2 = rng.random() * math.tau
    p3 = rng.random() * math.tau
    p4 = rng.random() * math.tau

    arc = [0.0]
    for i in range(1, len(spine)):
        arc.append(arc[-1] + math.hypot(spine[i][0] - spine[i - 1][0], spine[i][1] - spine[i - 1][1]))
    tot_len = max(1.0, arc[-1])

    meandered = []
    for i, (sx, sy) in enumerate(spine):
        i0 = max(0, i - 2)
        i1 = min(len(spine) - 1, i + 2)
        tx, ty = spine[i1][0] - spine[i0][0], spine[i1][1] - spine[i0][1]
        tl = max(1e-6, math.hypot(tx, ty))
        nx, ny = -ty / tl, tx / tl

        seg_idx = min(len(edge_hex_levels) - 1, int((i / max(1, len(spine) - 1)) * len(edge_hex_levels)))
        lv = edge_hex_levels[seg_idx] if edge_hex_levels else 2

        u = arc[i] / R_PX
        # Asymmetric multi-harmonic wave (never looks like a periodic sine curve!)
        w_low = 0.50 * math.sin(2.35 * u + p1) + 0.30 * math.sin(5.15 * u + p2)
        w_high = 0.22 * math.cos(8.90 * u + p3) + 0.13 * math.sin(14.3 * u + p4)
        if lv <= 1:
            amp = 21.5  # Lazy broad meanders in Sichuan Basin
            wave = (w_low * 1.05 + w_high * 0.45) * amp
        elif lv <= 3:
            amp = 16.5  # Sinuous valley meanders (Chishui / middle Wujiang)
            wave = (w_low * 0.90 + w_high * 0.75) * amp
        else:
            amp = 13.5  # Sharp craggy gorge bends (Jinsha / Wumeng)
            wave = (w_low * 0.65 + w_high * 1.15) * amp

        # Taper meander amplitude smoothly near map edge / tributary mouth so confluences are exact
        t_norm = arc[i] / tot_len
        env = 1.0
        if arc[i] < 55.0:
            env *= arc[i] / 55.0
        if confluence_pt is not None and (tot_len - arc[i]) < 130.0:
            env *= max(0.0, (tot_len - arc[i]) / 130.0)
        elif (tot_len - arc[i]) < 45.0:
            env *= (tot_len - arc[i]) / 45.0

        mx = sx + nx * wave * env
        my = sy + ny * wave * env
        meandered.append((mx, my))

    if confluence_pt is not None:
        meandered[-1] = confluence_pt
    return meandered


def build_world():
    mosaic, ox, oy = load_dem_40()
    mpx = mosaic.load()
    mw_m, mh_m = mosaic.size

    centers = {}
    hexes = {}
    for c in range(1, COLS + 1):
        for r in range(1, ROWS + 1):
            hid = f"{c:02d}{r:02d}"
            x = CX_MAP + ((c - 1) * 1.5 - (1.5 * (COLS - 1)) / 2.0) * R_PX
            y = CY_MAP + ((r - 1) + (0.5 if (c - 1) % 2 == 1 else 0.0) - (ROWS - 0.5) / 2.0) * DY_PX
            lon, lat = xy_to_ll(x, y)
            centers[hid] = (x, y)
            samples = [
                sample_elev(mpx, ox, oy, lon + dl, lat + dp, mw_m, mh_m)
                for dl in (-0.09, 0.0, 0.09)
                for dp in (-0.08, 0.0, 0.08)
            ]
            em = int(round(sum(samples) / len(samples)))
            if (c - 1) % 2 == 0:
                deltas = [(1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (0, 1)]
            else:
                deltas = [(1, 1), (1, 0), (0, -1), (-1, 0), (-1, 1), (0, 1)]
            nbs = [f"{c+dc:02d}{r+dr:02d}" for dc, dr in deltas if 1 <= c + dc <= COLS and 1 <= r + dr <= ROWS]
            lv = elev_to_level(em)
            hexes[hid] = {
                "id": hid, "col": c, "row": r, "x": x, "y": y, "lon": lon, "lat": lat,
                "elev": em, "level": lv,
                "name": "", "city": False, "air": False, "pass": False,
                "neighbors": nbs,
            }

    lm = {}
    used = set()
    for hid, nm, fl in LOCKED_LANDMARKS:
        used.add(hid)
        lm[nm] = hid
        hexes[hid]["name"] = nm
        for k, v in fl.items():
            hexes[hid][k] = v

    for nm, lo, la in SECONDARY_LANDMARKS:
        cands = sorted(
            [k for k in hexes if k not in used],
            key=lambda k: ((hexes[k]["lon"] - lo) * COS_LAT) ** 2 + (hexes[k]["lat"] - la) ** 2,
        )
        if not cands:
            break
        bh = cands[0]
        dkm = math.hypot((hexes[bh]["lon"] - lo) * COS_LAT * 111.32, (hexes[bh]["lat"] - la) * 111.32)
        if dkm <= 36.0:
            used.add(bh)
            lm[nm] = bh
            hexes[bh]["name"] = nm

    # Build vertex graph for river hexside routing
    v_coords = []
    adj = defaultdict(set)
    edge_hexes = defaultdict(list)
    pair_to_verts = {}

    def get_vid(vx, vy):
        for idx, (qx, qy) in enumerate(v_coords):
            if math.hypot(vx - qx, vy - qy) < 12.0:
                return idx
        v_coords.append((vx, vy))
        return len(v_coords) - 1

    for hid in sorted(centers):
        cx, cy = centers[hid]
        vids = [get_vid(cx + R_PX * math.cos(math.radians(60 * k)), cy + R_PX * math.sin(math.radians(60 * k))) for k in range(6)]
        for k in range(6):
            u, v = vids[k], vids[(k + 1) % 6]
            adj[u].add(v)
            adj[v].add(u)
            e = tuple(sorted((u, v)))
            if hid not in edge_hexes[e]:
                edge_hexes[e].append(hid)

    for e, hlist in edge_hexes.items():
        if len(hlist) == 2:
            pair_to_verts[tuple(sorted(hlist))] = (v_coords[e[0]], v_coords[e[1]])

    def pt_seg_dist(px, py, x1, y1, x2, y2):
        dx, dy = x2 - x1, y2 - y1
        t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))) if (dx or dy) else 0.0
        return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))

    rivers = []
    yangtze_verts = set()
    yangtze_smooth_curve = None
    used_e = set()
    used_v = set()

    for rname, is_major, poly_ll, join_yangtze in RIVERS_GEO:
        pts = [ll_to_xy(lo, la) for lo, la in poly_ll]
        avail_s = [i for i in range(len(v_coords)) if i not in used_v]
        vs = min(avail_s, key=lambda i: math.hypot(v_coords[i][0] - pts[0][0], v_coords[i][1] - pts[0][1]))
        pq = [(0.0, vs)]
        dist = {vs: 0.0}
        prev = {}
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist.get(u, 1e18):
                continue
            if u != vs and u in used_v:
                continue
            ux, uy = v_coords[u]
            for v in adj[u]:
                e = tuple(sorted((u, v)))
                if e in used_e:
                    continue
                pen = 1.0 if len(edge_hexes[e]) == 2 else 12.0
                vx, vy = v_coords[v]
                mx, my = (ux + vx) / 2.0, (uy + vy) / 2.0
                dp = min(pt_seg_dist(mx, my, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) for i in range(len(pts) - 1))
                nd = d + (1.0 + (dp / 55.0) ** 2) * pen
                if nd < dist.get(v, 1e18):
                    dist[v] = nd
                    prev[v] = u
                    heapq.heappush(pq, (nd, v))
        target_pool = yangtze_verts if join_yangtze else range(len(v_coords))
        cands = [i for i in target_pool if i in dist and i != vs]
        ve = min(cands, key=lambda i: dist[i] + (math.hypot(v_coords[i][0] - pts[-1][0], v_coords[i][1] - pts[-1][1]) / 35.0) ** 2)
        vpath = []
        cur = ve
        while cur != vs:
            vpath.append(cur)
            cur = prev[cur]
        vpath.append(vs)
        vpath.reverse()
        if rname == "金沙江—長江":
            yangtze_verts.update(vpath)
        edge_list = []
        edge_lv_list = []
        for i in range(len(vpath) - 1):
            e = tuple(sorted((vpath[i], vpath[i + 1])))
            used_e.add(e)
            hs = edge_hexes[e]
            if len(hs) == 2:
                edge_list.append((e, tuple(sorted(hs))))
                edge_lv_list.append(min(hexes[hs[0]]["level"], hexes[hs[1]]["level"]))
            elif len(hs) == 1:
                edge_lv_list.append(hexes[hs[0]]["level"])
            else:
                edge_lv_list.append(1)
        used_v.update(vpath)

        raw_coords = [v_coords[i] for i in vpath]
        smooth_curve = naturalize_river_curve(
            rname, raw_coords, pts, edge_lv_list,
            join_yangtze_curve=yangtze_smooth_curve if join_yangtze else None,
        )
        if rname == "金沙江—長江":
            yangtze_smooth_curve = smooth_curve

        rivers.append({
            "name": rname, "is_major": is_major,
            "raw_coords": raw_coords,
            "coords": smooth_curve,
            "edge_pairs": edge_list, "ferries": [],
        })

    rmap = {r["name"]: r for r in rivers}
    used_ferry_pairs = set()
    ferry_by_pair = {}

    for rname, fname, flo, fla, fkind in FERRY_TARGETS:
        r = rmap[rname]
        tx, ty = ll_to_xy(flo, fla)
        best = None
        best_d = 1e18
        for ve, hpair in r["edge_pairs"]:
            if hpair in used_ferry_pairs:
                continue
            p1, p2 = v_coords[ve[0]], v_coords[ve[1]]
            mx, my = (p1[0] + p2[0]) / 2.0, (p1[1] + p2[1]) / 2.0
            dd = math.hypot(mx - tx, my - ty)
            if dd < best_d:
                best_d = dd
                best = (ve, hpair, (mx, my))
        if best:
            used_ferry_pairs.add(best[1])
            # Snap bridge directly onto the naturalized meandering river curve & compute exact local river tangent!
            rc = r["coords"]
            best_idx = min(range(len(rc)), key=lambda k: math.hypot(rc[k][0] - best[2][0], rc[k][1] - best[2][1]))
            bx, by = rc[best_idx]
            k0 = max(0, best_idx - 2)
            k1 = min(len(rc) - 1, best_idx + 2)
            rtx, rty = rc[k1][0] - rc[k0][0], rc[k1][1] - rc[k0][1]
            rtl = max(1e-6, math.hypot(rtx, rty))
            rtx, rty = rtx / rtl, rty / rtl
            arc_r = [0.0]
            for ai in range(1, len(rc)):
                arc_r.append(arc_r[-1] + math.hypot(rc[ai][0] - rc[ai - 1][0], rc[ai][1] - rc[ai - 1][1]))
            rt_norm = arc_r[best_idx] / max(1.0, arc_r[-1])
            bw_loc, _, _ = river_width_at(rname, rt_norm)
            fobj = {
                "name": fname, "kind": fkind, "pair": best[1],
                "mid": (bx, by), "river_tangent": (rtx, rty),
                "river_t": rt_norm, "bank_w": bw_loc,
            }
            r["ferries"].append(fobj)
            ferry_by_pair[best[1]] = fobj

    impassable = {hp for r in rivers for _, hp in r["edge_pairs"]} - used_ferry_pairs

    def bfs_hw(a, b):
        q = deque([(a, [a])])
        seen = {a}
        while q:
            cur, p = q.popleft()
            if cur == b:
                return p
            for nb in sorted(hexes[cur]["neighbors"], key=lambda k: math.hypot(hexes[k]["x"] - hexes[b]["x"], hexes[k]["y"] - hexes[b]["y"])):
                if tuple(sorted((cur, nb))) in impassable:
                    continue
                if nb not in seen:
                    seen.add(nb)
                    q.append((nb, p + [nb]))
        q = deque([(a, [a])])
        seen = {a}
        while q:
            cur, p = q.popleft()
            if cur == b:
                return p
            for nb in hexes[cur]["neighbors"]:
                if nb not in seen:
                    seen.add(nb)
                    q.append((nb, p + [nb]))
        return [a]

    # Build continuous winding 1935 mountain highway routes (NOT rigid center-to-center straight sticks!)
    hw_edges = set()
    raw_routes = []
    for chain in HIGHWAY_CHAINS:
        valid = [lm[n] for n in chain if n in lm]
        full_walk = []
        for i in range(len(valid) - 1):
            sub = bfs_hw(valid[i], valid[i + 1])
            if not full_walk:
                full_walk.extend(sub)
            else:
                full_walk.extend(sub[1:])
        # Split into maximal undrawn sub-walks so shared trunk edges are drawn cleanly once
        cur_walk = [full_walk[0]]
        for h_nxt in full_walk[1:]:
            e = tuple(sorted((cur_walk[-1], h_nxt)))
            impassable.discard(e)
            if e in hw_edges:
                if len(cur_walk) >= 2:
                    raw_routes.append(cur_walk)
                cur_walk = [h_nxt]
            else:
                hw_edges.add(e)
                cur_walk.append(h_nxt)
        if len(cur_walk) >= 2:
            raw_routes.append(cur_walk)

    # Deterministic SRTM-valley-biased road anchor per hex (keeps junction hexes meeting at the exact same point!)
    road_anchor = {}
    for hid, h in hexes.items():
        cx, cy = h["x"], h["y"]
        rng = random.Random(stable_seed("hw_anchor:" + hid))
        if h["name"]:
            # Skirt right alongside/through the crimson town/city block at (cx, cy + 56), leaving hex center clear!
            ox_h = (rng.random() * 2.0 - 1.0) * 30.0
            oy_h = 34.0 + (rng.random() * 2.0 - 1.0) * 14.0
            road_anchor[hid] = (cx + ox_h, cy + oy_h)
        else:
            # Sample 8 candidate offsets around hex interior (r ~ 42..64 px) and pick lowest SRTM valley floor!
            best_pt = (cx, cy)
            best_e = 1e18
            base_ang = rng.random() * math.tau
            for k in range(8):
                ang = base_ang + k * (math.tau / 8.0)
                rad = 40.0 + (k % 2) * 22.0
                px, py = cx + rad * math.cos(ang), cy + rad * math.sin(ang)
                lo, la = xy_to_ll(px, py)
                ev = sample_elev(mpx, ox, oy, lo, la, mw_m, mh_m) + rng.random() * 35.0
                if ev < best_e:
                    best_e = ev
                    best_pt = (px, py)
            road_anchor[hid] = best_pt

    highway_splines = []
    pass_road_pose = {}  # hid -> (px, py, angle_rad) where pass ')(' straddles the winding highway!

    for r_idx, walk in enumerate(raw_routes):
        ctrl = []
        pin_indices = set()  # indices in ctrl where micro-meander must taper to 0 (cities, bridges, junctions)
        for idx, hid in enumerate(walk):
            ax, ay = road_anchor[hid]
            # Alternating lateral nudge on straight column/diagonal runs so long straight hex chains curve naturally
            if 0 < idx < len(walk) - 1 and not hexes[hid]["name"]:
                p_prev = road_anchor[walk[idx - 1]]
                p_next = road_anchor[walk[idx + 1]]
                dx, dy = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
                dl = max(1e-6, math.hypot(dx, dy))
                nx, ny = -dy / dl, dx / dl
                sway = (26.0 if idx % 2 == 0 else -26.0)
                ax += nx * sway
                ay += ny * sway
            if idx == 0 or idx == len(walk) - 1 or hexes[hid]["name"]:
                pin_indices.add(len(ctrl))
            ctrl.append((ax, ay, hexes[hid]["level"], hid))

            if idx < len(walk) - 1:
                hn = walk[idx + 1]
                pair = tuple(sorted((hid, hn)))
                lv_mid = max(hexes[hid]["level"], hexes[hn]["level"])
                if pair in ferry_by_pair:
                    f = ferry_by_pair[pair]
                    bx, by = f["mid"]
                    rtx, rty = f["river_tangent"]
                    # Normal across bridge oriented from hid -> hn
                    bnx, bny = -rty, rtx
                    c1, c2 = road_anchor[hid], road_anchor[hn]
                    if (c2[0] - c1[0]) * bnx + (c2[1] - c1[1]) * bny < 0:
                        bnx, bny = -bnx, -bny
                    pin_indices.update([len(ctrl), len(ctrl) + 1, len(ctrl) + 2])
                    ctrl.append((bx - bnx * 36.0, by - bny * 36.0, lv_mid, ""))
                    ctrl.append((bx, by, lv_mid, ""))
                    ctrl.append((bx + bnx * 36.0, by + bny * 36.0, lv_mid, ""))
                elif pair in pair_to_verts:
                    v1, v2 = pair_to_verts[pair]
                    mx, my = 0.5 * (v1[0] + v2[0]), 0.5 * (v1[1] + v2[1])
                    ex, ey = v2[0] - v1[0], v2[1] - v1[1]
                    # Pick lowest SRTM saddle along middle 44% of the shared hexside!
                    rng_e = random.Random(stable_seed(f"hw_edge:{pair[0]}:{pair[1]}"))
                    best_ep = (mx, my)
                    best_ee = 1e18
                    for s_t in (-0.22, -0.11, 0.0, 0.11, 0.22):
                        qx, qy = mx + ex * s_t, my + ey * s_t
                        lo, la = xy_to_ll(qx, qy)
                        ev = sample_elev(mpx, ox, oy, lo, la, mw_m, mh_m) + rng_e.random() * 28.0
                        if ev < best_ee:
                            best_ee = ev
                            best_ep = (qx, qy)
                    ctrl.append((best_ep[0], best_ep[1], lv_mid, ""))

        pts_xy = [(c[0], c[1]) for c in ctrl]
        base_sp = catmull_rom_chain(pts_xy, samples_per_seg=14)

        # Add elevation-dependent mountain road micro-meanders (switchbacks in L3-L6 mountains!)
        rng_r = random.Random(stable_seed(f"hw_route:{r_idx}"))
        q1 = rng_r.random() * math.tau
        q2 = rng_r.random() * math.tau
        q3 = rng_r.random() * math.tau

        pinned_xy = [pts_xy[i] for i in pin_indices if i < len(pts_xy)]
        arc = [0.0]
        for i in range(1, len(base_sp)):
            arc.append(arc[-1] + math.hypot(base_sp[i][0] - base_sp[i - 1][0], base_sp[i][1] - base_sp[i - 1][1]))

        curved_sp = []
        for i, (sx, sy) in enumerate(base_sp):
            i0 = max(0, i - 2)
            i1 = min(len(base_sp) - 1, i + 2)
            tx, ty = base_sp[i1][0] - base_sp[i0][0], base_sp[i1][1] - base_sp[i0][1]
            tl = max(1e-6, math.hypot(tx, ty))
            nx, ny = -ty / tl, tx / tl

            c_idx = min(len(ctrl) - 1, int((i / max(1, len(base_sp) - 1)) * len(ctrl)))
            lv = ctrl[c_idx][2]
            u = arc[i] / (R_PX * 0.55)
            w = 0.55 * math.sin(2.4 * u + q1) + 0.30 * math.sin(5.3 * u + q2) + 0.15 * math.cos(9.1 * u + q3)
            amp = 7.5 if lv <= 1 else (14.5 if lv <= 3 else 21.5)

            # Smoothly zero out micro-bends near cities, junctions & bridge approaches
            d_pin = min((math.hypot(sx - px, sy - py) for px, py in pinned_xy), default=999.0)
            env = min(1.0, (d_pin / 72.0) ** 1.6)
            curved_sp.append((sx + nx * w * amp * env, sy + ny * w * amp * env))

        highway_splines.append(curved_sp)

        # Record exact pass throat pose where highway threads through a pass hex (松坎, 婁山關, 關嶺)
        for hid in walk:
            if hexes[hid]["pass"] and hid not in pass_road_pose:
                hx, hy = hexes[hid]["x"], hexes[hid]["y"]
                # Choose point on spline ~55-95 px from town icon (hx, hy+58) inside the hex
                cands_k = [
                    k for k in range(2, len(curved_sp) - 2)
                    if math.hypot(curved_sp[k][0] - hx, curved_sp[k][1] - hy) < R_PX * 0.62
                    and math.hypot(curved_sp[k][0] - hx, curved_sp[k][1] - (hy + 62.0)) > 48.0
                ]
                if cands_k:
                    bk = min(cands_k, key=lambda k: abs(curved_sp[k][1] - (hy - 36.0)))
                    ang = math.atan2(curved_sp[bk + 2][1] - curved_sp[bk - 2][1], curved_sp[bk + 2][0] - curved_sp[bk - 2][0])
                    pass_road_pose[hid] = (curved_sp[bk][0], curved_sp[bk][1], ang)

    # 1-ring virtual border ghost hexes so contour terraces bleed seamlessly to MAP_BOX frame
    border_ghost_hexes = []
    for c in range(0, COLS + 2):
        for r in range(0, ROWS + 2):
            if 1 <= c <= COLS and 1 <= r <= ROWS:
                continue
            x = CX_MAP + ((c - 1) * 1.5 - (1.5 * (COLS - 1)) / 2.0) * R_PX
            y = CY_MAP + ((r - 1) + (0.5 if (c - 1) % 2 == 1 else 0.0) - (ROWS - 0.5) / 2.0) * DY_PX
            lon, lat = xy_to_ll(x, y)
            em = int(round(sample_elev(mpx, ox, oy, lon, lat, mw_m, mh_m)))
            border_ghost_hexes.append({"x": x, "y": y, "level": elev_to_level(em)})

    sh_im, srtm_lv_im, fractal_im = build_dem_grids(mosaic, ox, oy, gw=1360)
    return hexes, border_ghost_hexes, centers, lm, rivers, highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im


def apply_hillshade_blend(rgb_im, shade_l_im, strength=0.25):
    """Overlay continuous NASA SRTM 3D slope hillshade at exact 25% strength."""
    w, h = rgb_im.size
    sh = shade_l_im.resize((w, h), Image.Resampling.BICUBIC)
    dark = rgb_im.point(lambda v: max(0, min(255, int(round(v * (1.0 - strength))))))
    bright = rgb_im.point(lambda v: max(0, min(255, int(round(v * (1.0 + strength))))))
    return Image.composite(bright, dark, sh)


def clean_subhex_specks(mask_l, r_s):
    """Remove any detached sub-hex contour crumbs or pinholes (< 12% of a hex area)
    via fast downsampled connected-component filtering, then smooth cleanly without square artifacts."""
    w, h = mask_l.size
    ds = max(1, int(round(r_s / 28.0)))  # ~28 px per hex radius -> ~300x280 grid (runs in ~0.03s!)
    sw, sh = max(8, w // ds), max(8, h // ds)
    small = mask_l.resize((sw, sh), Image.Resampling.NEAREST)
    r_sm = r_s / float(ds)
    min_cells = max(6, int(round(0.30 * r_sm * r_sm)))  # ~11.5% of hex area (2.598 * r^2); real 1-hex cores are >58%!

    data = bytearray(small.tobytes())

    def purge_components(target_val, replace_val):
        visited = bytearray(sw * sh)
        for idx in range(sw * sh):
            if not visited[idx] and data[idx] == target_val:
                visited[idx] = 1
                comp = [idx]
                touches_border = False
                head = 0
                while head < len(comp):
                    cur = comp[head]
                    head += 1
                    y, x = divmod(cur, sw)
                    if x == 0 or x == sw - 1 or y == 0 or y == sh - 1:
                        touches_border = True
                    if x > 0:
                        nb = cur - 1
                        if not visited[nb] and data[nb] == target_val:
                            visited[nb] = 1
                            comp.append(nb)
                    if x + 1 < sw:
                        nb = cur + 1
                        if not visited[nb] and data[nb] == target_val:
                            visited[nb] = 1
                            comp.append(nb)
                    if y > 0:
                        nb = cur - sw
                        if not visited[nb] and data[nb] == target_val:
                            visited[nb] = 1
                            comp.append(nb)
                    if y + 1 < sh:
                        nb = cur + sw
                        if not visited[nb] and data[nb] == target_val:
                            visited[nb] = 1
                            comp.append(nb)
                if not touches_border and len(comp) < min_cells:
                    for c_i in comp:
                        data[c_i] = replace_val

    purge_components(255, 0)  # Remove tiny detached islands
    purge_components(0, 255)  # Fill tiny enclosed pinholes

    cleaned_sm = Image.frombytes("L", (sw, sh), bytes(data))
    up = cleaned_sm.resize((w, h), Image.Resampling.BICUBIC)
    up_blur = up.filter(ImageFilter.GaussianBlur(radius=max(1.0, r_s * 0.026)))
    return up_blur.point(lambda v: 255 if v >= 128 else 0)


def _scale_rgb(rgb, factor):
    return tuple(max(0, min(255, int(round(c * factor)))) for c in rgb)


def _lerp_rgb(c1, c2, t):
    return tuple(max(0, min(255, int(round(c1[i] * (1.0 - t) + c2[i] * t)))) for i in range(3))


def build_chiseled_ramp(mask_l, bevel_px):
    """Build a linear 45-deg Chisel-Hard height ramp (0..255) inside mask_l over width bevel_px,
    creating the crisp inner ridge crease of 3D chiseled lettering ('立體字頂面斜角')."""
    orig_w, orig_h = mask_l.size
    if orig_w > 4200 and bevel_px >= 8:
        work_m = mask_l.resize((orig_w // 2, orig_h // 2), Image.Resampling.NEAREST)
        steps = max(3, int(round(bevel_px * 0.5)))
    else:
        work_m = mask_l
        steps = max(3, int(round(bevel_px)))

    cur = work_m
    layers = [cur]
    for s in range(steps):
        er = cur.filter(ImageFilter.MinFilter(3))
        if s % 2 == 1:
            er = er.filter(ImageFilter.GaussianBlur(radius=0.55)).point(lambda v: 255 if v >= 128 else 0)
        cur = er
        layers.append(cur)

    n_lay = len(layers)
    acc = layers[0].point(lambda v: v // n_lay)
    for lay in layers[1:]:
        acc = ImageChops.add(acc, lay.point(lambda v, nl=n_lay: v // nl))
    acc = Image.composite(Image.new("L", work_m.size, 255), acc, layers[-1])
    acc = Image.composite(acc, Image.new("L", work_m.size, 0), work_m)
    acc = acc.filter(ImageFilter.GaussianBlur(radius=0.8))
    if work_m.size != (orig_w, orig_h):
        acc = acc.resize((orig_w, orig_h), Image.Resampling.BILINEAR)
        acc = Image.composite(acc, Image.new("L", (orig_w, orig_h), 0), mask_l)
    return acc


def compute_bevel_light_masks_fast(ramp_l, mask_l, bevel_px):
    """C-accelerated 315-deg NW directional bevel lighting from chisel ramp using ImageChops!
    Zero Python pixel loops — works fast even on full 9933x7016 300-DPI A1 canvas!"""
    # At NW edge, ramp increases inward as (+x, +y), so ramp(x+1, y+1) > ramp(x-1, y-1)!
    r_se = ImageChops.offset(ramp_l, -1, -1)  # value at (x+1, y+1)
    r_nw = ImageChops.offset(ramp_l, 1, 1)    # value at (x-1, y-1)
    # Cross-diagonal for NE/SW side-lit bevel slopes:
    r_ne = ImageChops.offset(ramp_l, -1, 1)   # value at (x+1, y-1)
    r_sw = ImageChops.offset(ramp_l, 1, -1)   # value at (x-1, y+1)

    expected = max(3.0, (255.0 / max(3.0, float(bevel_px))) * 2.4)
    gain = 235.0 / expected

    # Exclude flat interior (ramp >= 246) and outside (mask == 0)
    not_top = ramp_l.point(lambda v: 255 if v < 246 else 0)
    bevel_zone = ImageChops.darker(mask_l, not_top)

    hi_raw = ImageChops.subtract(r_se, r_nw).point(lambda v, g=gain: min(255, int(round(v * g))))
    dk_raw = ImageChops.subtract(r_nw, r_se).point(lambda v, g=gain: min(255, int(round(v * g * 1.05))))
    cross1 = ImageChops.subtract(r_ne, r_sw)
    cross2 = ImageChops.subtract(r_sw, r_ne)
    side_raw = ImageChops.lighter(cross1, cross2).point(lambda v, g=gain: min(255, int(round(v * g * 0.52))))

    return (
        ImageChops.darker(hi_raw, bevel_zone),
        ImageChops.darker(dk_raw, bevel_zone),
        ImageChops.darker(side_raw, bevel_zone),
    )


def render_stepped_layercake_terrain(
    hexes, border_ghost_hexes, rivers, crop_box_a1, out_scale, sh_im, srtm_lv_im, fractal_im, strength=0.25
):
    """Render 8-level (0..7) Organic Plateau + 3D Extruded Side-Wall + 360° Chiseled Top Bevel + 25% SRTM Hillshade!
    (Matches User Choice: 方案 B 自然台地＋頂面斜角＋右下延伸實體立體厚度側牆 ＋ 明顯 8 級大地色深淺對比)."""
    x0, y0, x1, y1 = crop_box_a1
    cw = int(round((x1 - x0) * out_scale))
    ch = int(round((y1 - y0) * out_scale))
    r_s = R_PX * out_scale

    def tr(pt):
        return ((pt[0] - x0) * out_scale, (pt[1] - y0) * out_scale)

    all_terrain_hexes = list(hexes.values()) + list(border_ghost_hexes)
    pad_hexes = [
        h for h in all_terrain_hexes
        if (x0 - R_PX * 2.5 <= h["x"] <= x1 + R_PX * 2.5 and y0 - DY_PX * 2.3 <= h["y"] <= y1 + DY_PX * 2.3)
    ]

    # --- Step 1: Build Hybrid Continuous Elevation Field I_hybrid (0..232, 32 units = 1 level) ---
    hex_raw = Image.new("L", (cw, ch), 0)
    hd = ImageDraw.Draw(hex_raw)
    w_center = Image.new("L", (cw, ch), 0)
    wd = ImageDraw.Draw(w_center)
    rad_lock = r_s * 0.44

    for h in pad_hexes:
        cx, cy = tr((h["x"], h["y"]))
        hd.polygon(hex_vertices(cx, cy, r_s + 0.8), fill=h["level"] * 32)
        wd.ellipse([cx - rad_lock, cy - rad_lock, cx + rad_lock, cy + rad_lock], fill=255)

    hex_macro = hex_raw.filter(ImageFilter.GaussianBlur(radius=max(2.5, r_s * 0.45)))
    w_center_soft = w_center.filter(ImageFilter.GaussianBlur(radius=max(1.5, r_s * 0.15)))
    i_base = Image.composite(hex_raw, hex_macro, w_center_soft)

    q_w, q_h = max(16, cw // 4), max(16, ch // 4)
    hex_q = hex_raw.resize((q_w, q_h), Image.Resampling.NEAREST)
    k_sz = max(3, int(round(r_s * 0.28)) | 1)
    if k_sz % 2 == 0:
        k_sz += 1
    i_lo = hex_q.filter(ImageFilter.MinFilter(size=k_sz)).resize((cw, ch), Image.Resampling.BILINEAR)
    i_hi = hex_q.filter(ImageFilter.MaxFilter(size=k_sz)).resize((cw, ch), Image.Resampling.BILINEAR)

    sx0 = x0 / W_A1 * srtm_lv_im.width
    sy0 = y0 / H_A1 * srtm_lv_im.height
    sx1 = x1 / W_A1 * srtm_lv_im.width
    sy1 = y1 / H_A1 * srtm_lv_im.height
    i_srtm = srtm_lv_im.crop((sx0, sy0, sx1, sy1)).resize((cw, ch), Image.Resampling.BICUBIC)
    i_frac = fractal_im.crop((sx0, sy0, sx1, sy1)).resize((cw, ch), Image.Resampling.BICUBIC)

    riv_notch = Image.new("L", (cw, ch), 0)
    rd = ImageDraw.Draw(riv_notch)
    for riv in rivers:
        rpts = [tr(p) for p in riv["coords"]]
        if len(rpts) >= 2:
            rd.line(rpts, fill=14 if riv["is_major"] else 10, width=max(3, int(r_s * 0.24)))
    riv_notch = riv_notch.filter(ImageFilter.GaussianBlur(radius=max(1.5, r_s * 0.10)))

    srtm_push = ImageChops.subtract(i_srtm, i_base).point(lambda v: min(16, int(round(v * 0.70))))
    srtm_pull = ImageChops.subtract(i_base, i_srtm).point(lambda v: min(16, int(round(v * 0.70))))
    frac_push = i_frac.point(lambda v: max(0, int(round((v - 128) * 0.12))))
    frac_pull = i_frac.point(lambda v: max(0, int(round((128 - v) * 0.12))))

    tot_push = ImageChops.add(srtm_push, frac_push).point(lambda v: min(24, v))
    tot_pull = ImageChops.add(ImageChops.add(srtm_pull, frac_pull), riv_notch).point(lambda v: min(24, v))

    m_edge = w_center_soft.point(lambda v: 255 - v)
    i_warped = ImageChops.subtract(
        ImageChops.add(i_base, ImageChops.multiply(tot_push, m_edge)),
        ImageChops.multiply(tot_pull, m_edge),
    )
    i_clamped = ImageChops.lighter(i_lo, ImageChops.darker(i_hi, i_warped))
    i_hybrid = Image.composite(hex_raw, i_clamped, w_center_soft)
    i_hybrid = i_hybrid.filter(ImageFilter.GaussianBlur(radius=max(1.5, r_s * 0.050)))

    # --- Step 2: Stack 3D Extruded Side-Wall + 360° Chiseled Bevel Plateaus (L = 1..7) + 25% SRTM Hillshade ---
    sh_crop = sh_im.crop((
        x0 / W_A1 * sh_im.width, y0 / H_A1 * sh_im.height,
        x1 / W_A1 * sh_im.width, y1 / H_A1 * sh_im.height,
    ))
    canvas = apply_hillshade_blend(Image.new("RGB", (cw, ch), LEVEL_COLORS[0]), sh_crop, strength=strength)

    ext_depth = max(3, int(round(14.0 * out_scale)))   # Solid SE 3D extruded wall thickness per level (stacks on cliffs!)
    bevel_w = max(3, int(round(13.5 * out_scale)))     # 360° chiseled top bevel width
    sh_off = max(2, int(round(7.0 * out_scale)))       # Ground shadow cast beyond base of extruded wall
    sh_blur = max(1.6, 6.8 * out_scale)

    shadow_rgb = Image.new("RGB", (cw, ch), (24, 14, 6))

    prev_mask = None
    for lv in range(1, 8):
        thresh = lv * 32 - 16
        raw_mask = i_hybrid.point(lambda v, t=thresh: 255 if v >= t else 0)
        m = clean_subhex_specks(raw_mask, r_s)
        if prev_mask is not None:
            m = ImageChops.darker(m, prev_mask)
        prev_mask = m
        if m.getbbox() is None:
            continue

        top_c = LEVEL_COLORS[lv]
        # Level-relative 3D colors so EVERY tier (from light 1級 sandstone to deep 7級 umber) has crisp 3D contrast!
        wall_east_c = _scale_rgb(top_c, 0.58)
        wall_south_c = _scale_rgb(top_c, 0.41)
        wall_toe_c = _scale_rgb(top_c, 0.27)
        bevel_hi_c = _lerp_rgb(top_c, (255, 253, 242), 0.72 if lv <= 4 else 0.58)
        bevel_mid_c = _scale_rgb(top_c, 0.80)
        bevel_dk_c = _scale_rgb(top_c, 0.52)

        # Build SE 3D extruded block union (dx = +s, dy = +s for s = 1..ext_depth)
        ext_union = m
        for s in range(1, ext_depth + 1):
            ext_union = ImageChops.lighter(ext_union, ImageChops.offset(m, s, s))
        side_wall = ImageChops.subtract(ext_union, m)

        # 1. Soft ground cast shadow onto lower tier below the extruded 3D wall
        sh_out = ImageChops.subtract(ImageChops.offset(ext_union, sh_off, sh_off), ext_union)
        sh_a = sh_out.filter(ImageFilter.GaussianBlur(radius=sh_blur)).point(lambda v: int(v * 0.36))
        canvas = Image.composite(shadow_rgb, canvas, sh_a)

        # 2. Solid opaque 3D extruded side-wall (with directional facet shading between E-facing and S-facing walls)
        canvas = Image.composite(Image.new("RGB", (cw, ch), wall_east_c), canvas, side_wall)
        s_exposed = ImageChops.subtract(ImageChops.offset(m, max(1, ext_depth // 5), max(2, ext_depth // 2)), m)
        wall_s_mask = ImageChops.darker(side_wall, s_exposed.filter(ImageFilter.GaussianBlur(radius=max(1.0, 2.2 * out_scale))))
        canvas = Image.composite(Image.new("RGB", (cw, ch), wall_south_c), canvas, wall_s_mask.point(lambda v: int(v * 0.78)))

        # Crisp base toe line & overhang lip shadow on the extruded wall
        toe_ring = ImageChops.subtract(ext_union, ext_union.filter(ImageFilter.MinFilter(3)))
        lip_ring = ImageChops.subtract(ImageChops.offset(m, 1, 1), m)
        wall_creases = ImageChops.darker(side_wall, ImageChops.lighter(toe_ring, lip_ring))
        canvas = Image.composite(Image.new("RGB", (cw, ch), wall_toe_c), canvas, wall_creases.point(lambda v: int(v * 0.85)))

        # 3. Plateau top surface pre-blended with exact 25% continuous NASA SRTM hillshade!
        shaded_top = apply_hillshade_blend(Image.new("RGB", (cw, ch), top_c), sh_crop, strength=strength)
        canvas = Image.composite(shaded_top, canvas, m)

        # 4. Full 360° Chisel-Hard Top Bevel (bright NW sunlit chamfer, warm NE/SW side bevel, dark SE top bevel!)
        ramp = build_chiseled_ramp(m, bevel_w)
        hi_a, dk_a, mid_a = compute_bevel_light_masks_fast(ramp, m, bevel_w)
        canvas = Image.composite(Image.new("RGB", (cw, ch), bevel_mid_c), canvas, mid_a.point(lambda v: int(v * 0.50)))
        canvas = Image.composite(Image.new("RGB", (cw, ch), bevel_hi_c), canvas, hi_a.point(lambda v: min(240, int(v * 0.88))))
        canvas = Image.composite(Image.new("RGB", (cw, ch), bevel_dk_c), canvas, dk_a.point(lambda v: min(220, int(v * 0.68))))

        # Subtle inner bevel ridge line on NW lit side + crisp rim edge above SE side-wall
        if out_scale >= 0.35:
            inner_top = ramp.point(lambda v: 255 if v >= 240 else 0)
            inner_ring = ImageChops.subtract(inner_top.filter(ImageFilter.MaxFilter(3)), inner_top)
            canvas = Image.composite(
                Image.new("RGB", (cw, ch), _lerp_rgb(bevel_hi_c, (255, 255, 250), 0.5)),
                canvas, ImageChops.darker(inner_ring, hi_a).point(lambda v: int(v * 0.55)),
            )
        rim_ring = ImageChops.subtract(m, m.filter(ImageFilter.MinFilter(3)))
        canvas = Image.composite(Image.new("RGB", (cw, ch), wall_south_c), canvas, ImageChops.darker(rim_ring, dk_a).point(lambda v: int(v * 0.65)))

    return canvas


def draw_pass_saddle_rotated(d, cx, cy, s, angle_rad, col, lw):
    """Draw classic military topographic pass/saddle symbol ')(' rotated so the road threads right through the throat!"""
    ca, sa = math.cos(angle_rad), math.sin(angle_rad)

    def rot(lx, ly):
        # Road runs along local X axis; ')' and '(' flank local Y = -gap and Y = +gap, curving away!
        return (cx + lx * ca - ly * sa, cy + lx * sa + ly * ca)

    for side in (-1.0, 1.0):
        pts = []
        for k in range(13):
            u = -1.0 + 2.0 * (k / 12.0)  # -1..1 along road axis
            lx = u * s * 0.95
            ly = side * (s * 0.54 + (u * u) * s * 0.52)
            pts.append(rot(lx, ly))
        d.line(pts, fill=(246, 238, 220), width=lw + max(2, lw // 2))
        d.line(pts, fill=col, width=lw)


def draw_town_icon(d, cx, cy, s, is_walled_city=False):
    """Classic cartographic crimson-brick walled city / village cluster icon (from 碧蹄館之戰)."""
    if is_walled_city:
        r = s * 1.15
        d.rectangle([cx - r, cy - r * 0.82, cx + r, cy + r * 0.82], fill=(158, 55, 36), outline=(45, 17, 9), width=max(1, int(s * 0.24)))
        r2 = r * 0.42
        d.rectangle([cx - r2, cy - r2 * 0.7, cx + r2, cy + r2 * 0.7], fill=(236, 206, 152))
    else:
        w1, h1 = s * 0.75, s * 0.56
        d.rectangle([cx - w1, cy - h1, cx + w1 * 0.3, cy + h1 * 0.4], fill=(138, 56, 38), outline=(54, 22, 13), width=max(1, int(s * 0.18)))
        d.rectangle([cx + w1 * 0.45, cy - h1 * 0.2, cx + w1 * 1.25, cy + h1 * 0.75], fill=(122, 54, 38), outline=(54, 22, 13), width=max(1, int(s * 0.16)))


_AIR_STAMP_CACHE = {}


def paste_airbase_symbol(im, cx, cy, r=35):
    """4x-supersampled vintage 1935 KMT Airfield medallion with crisp top-down reconnaissance biplane silhouette."""
    ri = int(round(r))
    if ri not in _AIR_STAMP_CACHE:
        SS = 4
        pad = 6
        box = (ri * 2 + pad * 2) * SS
        st = Image.new("RGBA", (box, box), (0, 0, 0, 0))
        sd = ImageDraw.Draw(st, "RGBA")
        mc = box / 2.0
        R = ri * SS

        # Warm parchment outer halo + subtle drop shadow + deep Air Force navy roundel + brass inner ring
        sd.ellipse([mc - R - 4 * SS + 3 * SS, mc - R - 4 * SS + 5 * SS, mc + R + 4 * SS + 3 * SS, mc + R + 4 * SS + 5 * SS], fill=(24, 16, 10, 85))
        sd.ellipse([mc - R - 4 * SS, mc - R - 4 * SS, mc + R + 4 * SS, mc + R + 4 * SS], fill=(250, 246, 235, 248), outline=(56, 42, 28, 220), width=max(2, int(1.6 * SS)))
        sd.ellipse([mc - R, mc - R, mc + R, mc + R], fill=(24, 68, 128, 255), outline=(238, 206, 132, 245), width=max(3, int(2.4 * SS)))
        r_in = R * 0.85
        sd.ellipse([mc - r_in, mc - r_in, mc + r_in, mc + r_in], outline=(238, 206, 132, 135), width=max(2, int(1.2 * SS)))

        # Rotated (-36 deg, climbing NE!) top-down 1935 Corsair reconnaissance aircraft silhouette
        ang = math.radians(-36.0)
        ca_a, sa_a = math.cos(ang), math.sin(ang)

        def rot(lx, ly):
            # Local: nose points UP (0, -1), wings along X (-1..+1)
            sx = lx * R
            sy = ly * R
            return (mc + sx * ca_a - sy * sa_a, mc + sx * sa_a + sy * ca_a)

        ivory = (255, 252, 244, 255)
        gold_c = (242, 210, 134, 255)

        # Swept main wing
        wing = [
            rot(-0.74, -0.18), rot(-0.68, -0.32), rot(-0.12, -0.30),
            rot(0.12, -0.30), rot(0.68, -0.32), rot(0.74, -0.18),
            rot(0.68, -0.06), rot(0.12, -0.04), rot(-0.12, -0.04), rot(-0.68, -0.06),
        ]
        sd.polygon(wing, fill=ivory)

        # Horizontal tailplane
        tail = [
            rot(-0.34, 0.44), rot(-0.28, 0.34), rot(0.28, 0.34),
            rot(0.34, 0.44), rot(0.28, 0.54), rot(-0.28, 0.54),
        ]
        sd.polygon(tail, fill=ivory)

        # Tapered fuselage + nose cowling
        fuse = [
            rot(0.0, -0.68), rot(0.13, -0.52), rot(0.14, -0.10),
            rot(0.08, 0.56), rot(0.0, 0.66), rot(-0.08, 0.56),
            rot(-0.14, -0.10), rot(-0.13, -0.52),
        ]
        sd.polygon(fuse, fill=ivory)

        # Brass propeller disc bar at nose + cockpit accent
        sd.line([rot(-0.28, -0.66), rot(0.28, -0.66)], fill=gold_c, width=max(3, int(2.6 * SS)))
        sd.polygon([rot(0.0, -0.06), rot(0.06, 0.08), rot(0.0, 0.18), rot(-0.06, 0.08)], fill=(24, 68, 128, 255))

        out_sz = ri * 2 + pad * 2
        _AIR_STAMP_CACHE[ri] = st.resize((out_sz, out_sz), Image.Resampling.LANCZOS)

    stamp = _AIR_STAMP_CACHE[ri]
    px = int(round(cx - stamp.width / 2.0))
    py = int(round(cy - stamp.height / 2.0))
    im.paste(stamp, (px, py), stamp)


def _smoothstep(edge0, edge1, x):
    u = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return u * u * (3.0 - 2.0 * u)


def river_tier(rname):
    if rname == "金沙江—長江":
        return "yangtze"
    if rname == "赤水河":
        return "he"
    return "jiang"


def river_width_at(rname, t):
    """Return (bank_w, core_w, hi_w) in A1 300-DPI px at normalized arc position t in [0, 1].
    Clear 3-tier hydrographic hierarchy:
      - 大江幹流 (金沙江—長江): 32 -> 41 px (金沙江) -> confluence jumps at 宜賓/重慶 -> 58 px (長江)
      - 支流大江 (烏江/岷江/嘉陵江/沱江/北盤江): 20.5 -> 36.5 px (~2x wider than 赤水河)
      - 山區河流 (赤水河): 10.5 -> 17.7 px (distinctly slender mountain river)
    """
    t = max(0.0, min(1.0, float(t)))
    if rname == "金沙江—長江":
        base_b = 32.0 + 9.0 * (t ** 0.78)
        yibin_jump = 7.5 * _smoothstep(0.54, 0.61, t)
        cq_jump = 9.5 * _smoothstep(0.76, 0.85, t)
        wb = base_b + yibin_jump + cq_jump
        wc = wb * 0.71
        wh = 4.2 + 1.4 * _smoothstep(0.56, 0.82, t)
        return wb, wc, wh
    if rname == "烏江":
        wb = 22.0 + 14.5 * (t ** 0.72)
        wc = wb * 0.67
        return wb, wc, 2.8
    if rname in ("岷江", "嘉陵江"):
        wb = 25.0 + 9.5 * (t ** 0.75)
        wc = wb * 0.67
        return wb, wc, 2.7
    if rname in ("沱江", "北盤江"):
        wb = 20.5 + 9.5 * (t ** 0.75)
        wc = wb * 0.65
        return wb, wc, 2.4
    # 赤水河 (mountain stream / river)
    wb = 10.5 + 7.2 * (t ** 0.75)
    wc = wb * 0.59
    return wb, wc, 1.4


def draw_tapered_river(d, pts, is_major, out_scale, rname=None):
    """Draw meandering river with 3-tier 江/河 hydrographic width hierarchy, confluence widening & smooth joins."""
    n = len(pts)
    if n < 2:
        return
    arc = [0.0]
    for i in range(1, n):
        arc.append(arc[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    tot_len = max(1.0, arc[-1])
    eff_name = rname or ("金沙江—長江" if is_major else "赤水河")
    tier = river_tier(eff_name)

    seg_w = []
    for i in range(n - 1):
        t = (0.5 * (arc[i] + arc[i + 1])) / tot_len
        wb_a1, wc_a1, wh_a1 = river_width_at(eff_name, t)
        seg_w.append((wb_a1 * out_scale, wc_a1 * out_scale, wh_a1 * out_scale))

    # Pass 1: dark slate riverbanks
    for i in range(n - 1):
        wb = max(2, int(round(seg_w[i][0])))
        d.line([pts[i], pts[i + 1]], fill=RIVER_BANK, width=wb)
        r0 = wb * 0.50
        d.ellipse([pts[i][0] - r0, pts[i][1] - r0, pts[i][0] + r0, pts[i][1] + r0], fill=RIVER_BANK)
    wb_end = max(2, int(round(seg_w[-1][0])))
    r_end = wb_end * 0.50
    d.ellipse([pts[-1][0] - r_end, pts[-1][1] - r_end, pts[-1][0] + r_end, pts[-1][1] + r_end], fill=RIVER_BANK)

    # Pass 2: vintage sky-slate water core
    for i in range(n - 1):
        wc = max(1, int(round(seg_w[i][1])))
        d.line([pts[i], pts[i + 1]], fill=RIVER_CORE, width=wc)
        r0 = wc * 0.50
        d.ellipse([pts[i][0] - r0, pts[i][1] - r0, pts[i][0] + r0, pts[i][1] + r0], fill=RIVER_CORE)
    wc_end = max(1, int(round(seg_w[-1][1])))
    rc_end = wc_end * 0.50
    d.ellipse([pts[-1][0] - rc_end, pts[-1][1] - rc_end, pts[-1][0] + rc_end, pts[-1][1] + rc_end], fill=RIVER_CORE)

    # Pass 2.5: subtle mid-channel inner current ribbon for Yangtze / Jinsha trunk
    if tier == "yangtze" and out_scale >= 0.35:
        for i in range(n - 1):
            wm = max(2, int(round(seg_w[i][1] * 0.44)))
            d.line([pts[i], pts[i + 1]], fill=RIVER_MID, width=wm)

    # Pass 3: crisp water shimmer highlight thread
    if out_scale >= 0.35:
        for i in range(n - 1):
            wh = max(1, int(round(seg_w[i][2])))
            d.line([pts[i], pts[i + 1]], fill=RIVER_HI, width=wh)


def _closest_point_on_polyline(pt, poly):
    """Return (dist, closest_xy) from pt to piecewise-linear polyline poly."""
    px, py = pt
    best_d2 = 1e18
    best_xy = poly[0]
    for i in range(len(poly) - 1):
        ax, ay = poly[i]
        bx, by = poly[i + 1]
        vx, vy = bx - ax, by - ay
        l2 = vx * vx + vy * vy
        t = 0.0 if l2 < 1e-9 else max(0.0, min(1.0, ((px - ax) * vx + (py - ay) * vy) / l2))
        qx, qy = ax + t * vx, ay + t * vy
        d2 = (px - qx) ** 2 + (py - qy) ** 2
        if d2 < best_d2:
            best_d2 = d2
            best_xy = (qx, qy)
    return math.sqrt(best_d2), best_xy


def draw_all_rivers_layered(d, rivers_list, out_scale, tr=None):
    """Draw ALL rivers with true global hydrographic multi-pass layering & exact confluence centerline snapping.

    Why global layering is essential:
      - Pass 1 draws EVERY river's dark RIVER_BANK first;
      - Pass 2 draws EVERY river's sky-blue RIVER_CORE on top of ALL banks;
      - Pass 2.5 draws Yangtze's subtle mid-channel current ribbon;
      - Pass 3 draws EVERY river's water shimmer highlight.
    Combined with snapping every tributary confluence tip directly onto the trunk river's centerline
    (where tributary bank radius < trunk bank radius), tributaries merge seamlessly into the trunk
    with ZERO protruding dark bank caps or shoreline bumps!
    """
    if tr is None:
        tr = lambda p: p

    # Prepare transformed polylines & segment width tables
    prepared = []
    for riv in rivers_list:
        raw_pts = [tr(p) for p in riv["coords"]]
        if len(raw_pts) < 2:
            continue
        eff_name = riv.get("name") or ("金沙江—長江" if riv.get("is_major") else "赤水河")
        prepared.append({
            "name": eff_name,
            "tier": river_tier(eff_name),
            "pts": list(raw_pts),
        })

    # Snap tributary confluence endpoints seamlessly onto the Yangtze trunk centerline
    trunk = next((r for r in prepared if r["tier"] == "yangtze"), None)
    snap_thresh = 45.0 * out_scale
    if trunk is not None:
        trunk_pts = trunk["pts"]
        for r in prepared:
            if r is trunk:
                continue
            pts = r["pts"]
            # Check both start & end (all 5 Yangtze tributaries flow into trunk at their end)
            for is_end in (True, False):
                idx = -1 if is_end else 0
                dist, q = _closest_point_on_polyline(pts[idx], trunk_pts)
                if dist <= snap_thresh:
                    dx, dy = q[0] - pts[idx][0], q[1] - pts[idx][1]
                    k_blend = min(7, len(pts) - 1)
                    for step in range(k_blend):
                        w = ((k_blend - step) / float(k_blend)) ** 2
                        p_idx = (len(pts) - 1 - step) if is_end else step
                        pts[p_idx] = (pts[p_idx][0] + dx * w, pts[p_idx][1] + dy * w)
                    # Also trim any final point that somehow crossed past q, guaranteeing tip sits dead-center on trunk
                    pts[idx] = q

    # Compute per-segment tapered widths
    for r in prepared:
        pts = r["pts"]
        n = len(pts)
        arc = [0.0]
        for i in range(1, n):
            arc.append(arc[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
        tot_len = max(1.0, arc[-1])
        seg_w = []
        for i in range(n - 1):
            t = (0.5 * (arc[i] + arc[i + 1])) / tot_len
            wb_a1, wc_a1, wh_a1 = river_width_at(r["name"], t)
            seg_w.append((wb_a1 * out_scale, wc_a1 * out_scale, wh_a1 * out_scale))
        r["seg_w"] = seg_w

    # Draw tributaries first, Yangtze trunk on top within each pass so main-stem currents stay continuous
    ordered = sorted(prepared, key=lambda r: 1 if r["tier"] == "yangtze" else 0)

    # GLOBAL PASS 1: Dark slate riverbanks for ALL rivers
    for r in ordered:
        pts, seg_w = r["pts"], r["seg_w"]
        for i in range(len(pts) - 1):
            wb = max(2, int(round(seg_w[i][0])))
            d.line([pts[i], pts[i + 1]], fill=RIVER_BANK, width=wb)
            r0 = wb * 0.50
            d.ellipse([pts[i][0] - r0, pts[i][1] - r0, pts[i][0] + r0, pts[i][1] + r0], fill=RIVER_BANK)
        wb_end = max(2, int(round(seg_w[-1][0])))
        r_end = wb_end * 0.50
        d.ellipse([pts[-1][0] - r_end, pts[-1][1] - r_end, pts[-1][0] + r_end, pts[-1][1] + r_end], fill=RIVER_BANK)

    # GLOBAL PASS 2: Vintage sky-slate water core for ALL rivers (melts every confluence seamlessly!)
    for r in ordered:
        pts, seg_w = r["pts"], r["seg_w"]
        for i in range(len(pts) - 1):
            wc = max(1, int(round(seg_w[i][1])))
            d.line([pts[i], pts[i + 1]], fill=RIVER_CORE, width=wc)
            r0 = wc * 0.50
            d.ellipse([pts[i][0] - r0, pts[i][1] - r0, pts[i][0] + r0, pts[i][1] + r0], fill=RIVER_CORE)
        wc_end = max(1, int(round(seg_w[-1][1])))
        rc_end = wc_end * 0.50
        d.ellipse([pts[-1][0] - rc_end, pts[-1][1] - rc_end, pts[-1][0] + rc_end, pts[-1][1] + rc_end], fill=RIVER_CORE)

    # GLOBAL PASS 2.5: Subtle mid-channel inner current ribbon for Yangtze / Jinsha trunk
    if out_scale >= 0.35:
        for r in ordered:
            if r["tier"] != "yangtze":
                continue
            pts, seg_w = r["pts"], r["seg_w"]
            for i in range(len(pts) - 1):
                wm = max(2, int(round(seg_w[i][1] * 0.44)))
                d.line([pts[i], pts[i + 1]], fill=RIVER_MID, width=wm)

    # GLOBAL PASS 3: Crisp water shimmer highlight thread for ALL rivers
    if out_scale >= 0.35:
        for r in ordered:
            pts, seg_w = r["pts"], r["seg_w"]
            for i in range(len(pts) - 1):
                wh = max(1, int(round(seg_w[i][2])))
                d.line([pts[i], pts[i + 1]], fill=RIVER_HI, width=wh)


# Classical military-survey hydrographic label placements across all 7 rivers
# (river_key, display_text, t_min, t_max, font_px, char_step_px)
RIVER_LABEL_SPECS = [
    ("金沙江—長江", "金沙江", 0.08, 0.25, 42, 76),
    ("金沙江—長江", "金沙江", 0.32, 0.52, 42, 76),
    ("金沙江—長江", "長江",   0.64, 0.76, 46, 98),
    ("金沙江—長江", "長江",   0.83, 0.96, 46, 98),
    ("烏江",        "烏江",   0.07, 0.23, 36, 78),
    ("烏江",        "烏江",   0.38, 0.61, 36, 78),
    ("烏江",        "烏江",   0.77, 0.94, 36, 78),
    ("赤水河",      "赤水河", 0.10, 0.44, 31, 56),
    ("赤水河",      "赤水河", 0.52, 0.94, 31, 56),
    ("北盤江",      "北盤江", 0.08, 0.48, 34, 62),
    ("北盤江",      "北盤江", 0.62, 0.92, 34, 62),
    ("岷江",        "岷江",   0.14, 0.74, 35, 76),
    ("沱江",        "沱江",   0.14, 0.78, 34, 74),
    ("嘉陵江",      "嘉陵江", 0.14, 0.84, 34, 58),
]


def _render_river_glyph_stamp(ch, font_px, rot_deg=0.0):
    """3x-supersampled classic cartographic hydrographic italic-sheared Songti glyph with crisp cream halo."""
    SS = 3
    fnt = f_song(int(round(font_px * SS)))
    pad = int(round(font_px * 0.95 * SS))
    sz = int(round(font_px * SS)) + pad * 2
    patch = Image.new("RGBA", (sz, sz), (0, 0, 0, 0))
    pd = ImageDraw.Draw(patch, "RGBA")
    cx, cy = sz / 2.0, sz / 2.0
    halo_col = (249, 246, 237, 240)
    hr = max(6, int(round(3.8 * SS)))
    # Crisp 16-angle circular halo so thin rivers / dark mountains never swallow the blue calligraphy
    for k in range(16):
        ang = (math.tau * k) / 16.0
        pd.text((cx + math.cos(ang) * hr, cy + math.sin(ang) * hr), ch, font=fnt, fill=halo_col, anchor="mm")
    for k in range(8):
        ang = (math.tau * k) / 8.0
        pd.text((cx + math.cos(ang) * (hr * 0.55), cy + math.sin(ang) * (hr * 0.55)), ch, font=fnt, fill=halo_col, anchor="mm")
    # Subtle bold hydrographic navy stroke
    ink = (RIVER_LABEL[0], RIVER_LABEL[1], RIVER_LABEL[2], 255)
    pd.text((cx, cy), ch, font=fnt, fill=ink, anchor="mm")
    pd.text((cx + 1.4, cy), ch, font=fnt, fill=ink, anchor="mm")
    pd.text((cx, cy + 0.8), ch, font=fnt, fill=ink, anchor="mm")

    # Classic subtle cartographic hydrographic italic slant (~7.5 deg) centered at (cx, cy)
    skew = 0.13
    patch = patch.transform(
        (sz, sz), Image.Transform.AFFINE,
        (1.0, skew, -skew * cy, 0.0, 1.0, 0.0),
        resample=Image.Resampling.BICUBIC,
    )
    if abs(rot_deg) > 0.5:
        patch = patch.rotate(-rot_deg, resample=Image.Resampling.BICUBIC, expand=False)

    out_sz = max(8, int(round(sz / float(SS))))
    return patch.resize((out_sz, out_sz), Image.Resampling.LANCZOS)


def _sample_polyline_arc(pts, arc, s):
    tot = arc[-1]
    s = max(0.0, min(tot, s))
    lo, hi = 0, len(arc) - 1
    while lo + 1 < hi:
        mid = (lo + hi) // 2
        if arc[mid] <= s:
            lo = mid
        else:
            hi = mid
    seg_len = max(1e-6, arc[hi] - arc[lo])
    u = (s - arc[lo]) / seg_len
    x = pts[lo][0] + (pts[hi][0] - pts[lo][0]) * u
    y = pts[lo][1] + (pts[hi][1] - pts[lo][1]) * u
    return x, y


def _sample_river_frame(pts, arc, s, smooth_span=52.0):
    x, y = _sample_polyline_arc(pts, arc, s)
    x0, y0 = _sample_polyline_arc(pts, arc, s - smooth_span)
    x1, y1 = _sample_polyline_arc(pts, arc, s + smooth_span)
    tx, ty = x1 - x0, y1 - y0
    tl = max(1e-6, math.hypot(tx, ty))
    tx, ty = tx / tl, ty / tl
    # Local curvature measure across +-90 px
    xm, ym = _sample_polyline_arc(pts, arc, s - 90.0)
    xp, yp = _sample_polyline_arc(pts, arc, s + 90.0)
    v1x, v1y = x - xm, y - ym
    v2x, v2y = xp - x, yp - y
    l1, l2 = max(1e-6, math.hypot(v1x, v1y)), max(1e-6, math.hypot(v2x, v2y))
    curv = max(0.0, 1.0 - (v1x * v2x + v1y * v2y) / (l1 * l2))
    return x, y, tx, ty, curv


def _rects_overlap_area(a, b):
    ox = min(a[2], b[2]) - max(a[0], b[0])
    if ox <= 0:
        return 0.0
    oy = min(a[3], b[3]) - max(a[1], b[1])
    if oy <= 0:
        return 0.0
    return ox * oy


def draw_river_labels(im, rivers, hexes, pills, highway_splines, pass_road_pose, out_scale=1.0):
    """Place collision-free, curved classic cartographic hydrographic labels along all 7 rivers."""
    mx0, my0, mx1, my1 = MAP_BOX
    # SE corner Title Cartouche exclusion zone
    cartouche_box = (mx1 - 36 - 2060, my1 - 36 - 640, mx1, my1)

    obstacles = []  # (x0, y0, x1, y1, penalty_weight)
    hex_centers = []
    for h in hexes.values():
        cx, cy = h["x"], h["y"]
        hex_centers.append((cx, cy))
        # Hex ID at top
        obstacles.append((cx - 48, cy - 174, cx + 48, cy - 138, 1600.0))
        if h["name"]:
            # Town icon + name + elevation
            obstacles.append((cx - 102, cy + 44, cx + 102, cy + 174, 2200.0))
        else:
            obstacles.append((cx - 74, cy + 132, cx + 74, cy + 166, 1300.0))
        if h["air"]:
            obstacles.append((cx + 50, cy + 38, cx + 138, cy + 126, 2600.0))
        if h["pass"]:
            if h["id"] in pass_road_pose:
                px_p, py_p, _ = pass_road_pose[h["id"]]
                obstacles.append((px_p - 34, py_p - 34, px_p + 34, py_p + 34, 1800.0))
            else:
                obstacles.append((cx - 122, cy - 122, cx - 54, cy - 54, 1500.0))

    # Ferry bridges & ferry name pills
    for riv in rivers:
        for f in riv["ferries"]:
            fx, fy = f["mid"]
            r_br = max(36.0, f.get("bank_w", 24.0) * 0.65 + 20.0)
            obstacles.append((fx - r_br, fy - r_br, fx + r_br, fy + r_br, 2600.0))
    for lx, ly, fn, _ in pills:
        fw = len(fn) * 20.0 + 28.0
        obstacles.append((lx - fw * 0.55, ly - 22.0, lx + fw * 0.55, ly + 22.0, 2600.0))

    # Subsampled river centerline points with local half-bank widths so labels never sit on water
    all_riv_samples = []
    riv_by_name = {}
    for riv in rivers:
        pts = riv["coords"]
        arc = [0.0]
        for i in range(1, len(pts)):
            arc.append(arc[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
        tot = max(1.0, arc[-1])
        riv_by_name[riv["name"]] = (riv, pts, arc, tot)
        for i in range(0, len(pts), 2):
            wb, _, _ = river_width_at(riv["name"], arc[i] / tot)
            all_riv_samples.append((pts[i][0], pts[i][1], wb * 0.50))

    # Subsampled highway points (soft preference to stay off roads)
    hw_pts = [p for sp in highway_splines for p in sp[::4]]

    placed_info = []
    for rkey, label_txt, t_min, t_max, font_px, char_step in RIVER_LABEL_SPECS:
        if rkey not in riv_by_name:
            continue
        riv, pts, arc, tot = riv_by_name[rkey]
        n_ch = len(label_txt)
        span = (n_ch - 1) * char_step
        s_lo = max(span * 0.55 + 30.0, t_min * tot)
        s_hi = min(tot - span * 0.55 - 30.0, t_max * tot)
        if s_hi < s_lo:
            s_lo = s_hi = 0.5 * (t_min + t_max) * tot

        steps = max(10, int(round((s_hi - s_lo) / 28.0)))
        best = None

        for si in range(steps + 1):
            s_mid = s_lo + (s_hi - s_lo) * (si / float(max(1, steps)))
            # Determine overall chord direction across the label span for natural Chinese reading order
            sa, sb = s_mid - span * 0.5, s_mid + span * 0.5
            xa, ya = _sample_polyline_arc(pts, arc, sa)
            xb, yb = _sample_polyline_arc(pts, arc, sb)
            cdx, cdy = xb - xa, yb - ya
            is_vertical = abs(cdy) > abs(cdx) * 1.15
            if is_vertical:
                # Top-to-bottom reading order
                reverse_order = cdy < 0
            else:
                # Left-to-right reading order
                reverse_order = cdx < 0

            # Sample character base stations along curve in reading order
            s_list = [sa + char_step * k for k in range(n_ch)]
            if reverse_order:
                s_list.reverse()

            frames = [_sample_river_frame(pts, arc, sc) for sc in s_list]
            max_curv = max(fr[4] for fr in frames)

            for side in (-1.0, 1.0):
                for extra_off in (0.0, 14.0):
                    glyphs = []
                    score = max_curv * 900.0 + extra_off * 10.0
                    # Gentle bias toward middle of search window so labels stay well distributed
                    t_mid = s_mid / tot
                    t_pref = 0.5 * (t_min + t_max)
                    score += abs(t_mid - t_pref) * 260.0
                    rejected = False

                    for k, (rx, ry, tx, ty, curv) in enumerate(frames):
                        wb_loc, _, _ = river_width_at(rkey, s_list[k] / tot)
                        off = wb_loc * 0.50 + font_px * 0.62 + 15.0 + extra_off
                        # Always use consistent river-left/right normal based on river's forward tangent
                        nx, ny = -ty, tx
                        gx = rx + nx * side * off
                        gy = ry + ny * side * off

                        if gx < mx0 + 55 or gx > mx1 - 55 or gy < my0 + 55 or gy > my1 - 55:
                            rejected = True
                            break

                        gr = font_px * 0.56
                        gbox = (gx - gr, gy - gr, gx + gr, gy + gr)
                        if _rects_overlap_area(gbox, cartouche_box) > 0:
                            rejected = True
                            break

                        # Hard obstacles (cities, hex IDs, ferries, airbases, placed river labels)
                        for ox0, oy0, ox1, oy1, ow in obstacles:
                            ov = _rects_overlap_area(gbox, (ox0, oy0, ox1, oy1))
                            if ov > 0:
                                score += ow * (0.4 + ov / (4.0 * gr * gr))

                        # Never step onto or graze ANY river's water or dark riverbank!
                        for sx_r, sy_r, half_r in all_riv_samples:
                            if abs(sx_r - gx) > (half_r + gr + 16) or abs(sy_r - gy) > (half_r + gr + 16):
                                continue
                            dd = math.hypot(sx_r - gx, sy_r - gy)
                            min_d = half_r + gr * 1.02 + 6.0
                            if dd < min_d:
                                score += 5200.0 * (1.0 + (min_d - dd) / max(1.0, gr))

                        # Soft penalty for highways
                        for hx_r, hy_r in hw_pts:
                            if abs(hx_r - gx) < gr and abs(hy_r - gy) < gr:
                                if math.hypot(hx_r - gx, hy_r - gy) < gr * 0.78:
                                    score += 360.0
                                    break

                        # Mild penalty for sitting on dead-center of a hex (keep clear for 25mm sticks)
                        for hcx, hcy in hex_centers:
                            if abs(hcx - gx) < 58 and abs(hcy - gy) < 58:
                                dd = math.hypot(hcx - gx, hcy - gy)
                                if dd < 54:
                                    score += 240.0 * (1.0 - dd / 54.0)
                                    break

                        # Compute character rotation angle
                        if is_vertical:
                            rot_deg = 0.0  # Classic Chinese vertical river calligraphy: upright top-to-bottom!
                        else:
                            rtx_o = -tx if reverse_order else tx
                            rty_o = -ty if reverse_order else ty
                            ang_d = math.degrees(math.atan2(rty_o, rtx_o))
                            if ang_d > 90.0:
                                ang_d -= 180.0
                            elif ang_d < -90.0:
                                ang_d += 180.0
                            rot_deg = max(-42.0, min(42.0, ang_d))

                        glyphs.append((label_txt[k], gx, gy, rot_deg, gbox))

                    if rejected:
                        continue
                    # Ensure consecutive glyphs don't bunch up on tight bends!
                    for k in range(len(glyphs) - 1):
                        gd = math.hypot(glyphs[k + 1][1] - glyphs[k][1], glyphs[k + 1][2] - glyphs[k][2])
                        if gd < font_px * 0.92:
                            score += 4500.0
                    if best is None or score < best[0]:
                        best = (score, s_mid / tot, side, is_vertical, glyphs)

        if best is None:
            continue
        score, t_chosen, side_chosen, is_vert, glyphs = best
        for ch, gx, gy, rot_deg, gbox in glyphs:
            stamp = _render_river_glyph_stamp(ch, font_px * out_scale, rot_deg)
            px = int(round(gx * out_scale - stamp.width / 2.0))
            py = int(round(gy * out_scale - stamp.height / 2.0))
            im.paste(stamp, (px, py), stamp)
            # Register as obstacle so subsequent river labels never collide
            obstacles.append((gbox[0] - 10, gbox[1] - 10, gbox[2] + 10, gbox[3] + 10, 3200.0))
        mid_g = glyphs[len(glyphs) // 2]
        placed_info.append({
            "river": rkey, "label": label_txt, "t": round(t_chosen, 3),
            "side": int(side_chosen), "vertical": is_vert,
            "x": int(round(mid_g[1])), "y": int(round(mid_g[2])),
            "score": round(score, 1),
        })
    return placed_info


def render_map_view(
    hexes, border_ghost_hexes, centers, lm, rivers, highway_splines, pass_road_pose,
    sh_im, srtm_lv_im, fractal_im, crop_box_a1, out_scale=1.0, show_ferry_names=True, show_elev=True
):
    x0, y0, x1, y1 = crop_box_a1
    cw = int(round((x1 - x0) * out_scale))
    ch = int(round((y1 - y0) * out_scale))
    r_s = R_PX * out_scale

    def tr(pt):
        return ((pt[0] - x0) * out_scale, (pt[1] - y0) * out_scale)

    # 1. Organic 3D Stepped Layer-Cake Contour Terraces + 25% SRTM Hillshade
    im = render_stepped_layercake_terrain(
        hexes, border_ghost_hexes, rivers, crop_box_a1, out_scale,
        sh_im, srtm_lv_im, fractal_im, strength=0.25,
    )

    # 2. Crisp thin hex grid ON TOP of terrain terraces (so every playable hex is 100% clear!)
    ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    vis_hexes = []
    for hid, h in sorted(hexes.items()):
        cx, cy = tr((h["x"], h["y"]))
        if -r_s * 1.5 <= cx <= cw + r_s * 1.5 and -r_s * 1.5 <= cy <= ch + r_s * 1.5:
            vis_hexes.append(h)
            od.polygon(hex_vertices(cx, cy, r_s), outline=(38, 28, 18, 124), width=max(1, int(2.0 * out_scale)))
    im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
    d = ImageDraw.Draw(im)

    # 3. Winding 1935 Motor Highways (continuous splines with refined vintage military casing)
    w_halo = max(4, int(round(13.2 * out_scale)))
    w_case = max(3, int(round(10.2 * out_scale)))
    w_fill = max(2, int(round(5.6 * out_scale)))
    tr_splines = []
    for sp in highway_splines:
        pts = [tr(p) for p in sp]
        xs_p = [p[0] for p in pts]
        ys_p = [p[1] for p in pts]
        if max(xs_p) < -60 or min(xs_p) > cw + 60 or max(ys_p) < -60 or min(ys_p) > ch + 60:
            continue
        tr_splines.append(pts)

    for pts in tr_splines:
        d.line(pts, fill=HW_HALO, width=w_halo, joint="curve")
    for pts in tr_splines:
        d.line(pts, fill=HW_CASE, width=w_case, joint="curve")
    for pts in tr_splines:
        d.line(pts, fill=HW_FILL, width=w_fill, joint="curve")

    # 4. Natural Meandering Hexside Rivers + Tangent-Aligned Timber Ferry Bridges
    pills = []
    for riv in rivers:
        pts = [tr(p) for p in riv["coords"]]
        xs_r = [p[0] for p in pts]
        ys_r = [p[1] for p in pts]
        if not (max(xs_r) < -80 or min(xs_r) > cw + 80 or max(ys_r) < -80 or min(ys_r) > ch + 80):
            draw_tapered_river(d, pts, riv["is_major"], out_scale)

        for f in riv["ferries"]:
            mx, my = tr(f["mid"])
            if not (-40 <= mx <= cw + 40 and -40 <= my <= ch + 40):
                continue
            # Orient bridge perpendicular to the ACTUAL local meandering river tangent!
            rtx, rty = f["river_tangent"]
            ux, uy = -rty, rtx   # across river (bridge deck axis)
            nx, ny = rtx, rty    # along river (side rails)
            is_brk = f["kind"] == "breakout"
            bw = (28 if is_brk else 23.5) * out_scale
            bh = (13 if is_brk else 10.5) * out_scale
            bpts = [
                (mx - ux * bw - nx * bh, my - uy * bw - ny * bh),
                (mx + ux * bw - nx * bh, my + uy * bw - ny * bh),
                (mx + ux * bw + nx * bh, my + uy * bw + ny * bh),
                (mx - ux * bw + nx * bh, my - uy * bw + ny * bh),
            ]
            d.polygon(bpts, fill=(238, 198, 102) if is_brk else BRIDGE_FILL)
            rc = RED if is_brk else BRIDGE_EDGE
            d.line([bpts[0], bpts[1]], fill=rc, width=max(1, int(3.0 * out_scale)))
            d.line([bpts[3], bpts[2]], fill=rc, width=max(1, int(3.0 * out_scale)))
            if is_brk and out_scale >= 0.45:
                d.text((mx, my + 1), "★", font=f_hei(max(8, int(16 * out_scale))), fill=RED, anchor="mm")
            if show_ferry_names and out_scale >= 0.45:
                pills.append((mx + nx * 48 * out_scale, my + ny * 48 * out_scale, f["name"], is_brk))

    # 5. Hex IDs (top), OPEN CENTER (for 25mm wooden sticks!), Classic Wargame Symbols + Names + Level/Meters
    for h in vis_hexes:
        hid = h["id"]
        cx, cy = tr((h["x"], h["y"]))
        lv = h["level"]
        is_dark = lv >= 5
        halo_c = (246, 241, 228) if not is_dark else (242, 234, 216)

        if out_scale >= 0.42:
            draw_halo_text(
                d, (cx, cy - 156 * out_scale), hid,
                f_num(max(8, int(21 * out_scale))), (36, 28, 20), halo=halo_c, r=max(1, int(2 * out_scale)), anchor="mm",
            )

        if h["air"]:
            acx, acy = cx + 112 * out_scale, cy - 108 * out_scale
            ar = max(4, 22 * out_scale)
            d.ellipse([acx - ar, acy - ar, acx + ar, acy + ar], fill=BLUE, outline=(250, 246, 236), width=max(1, int(2.2 * out_scale)))
            d.line([(acx - ar * 0.55, acy), (acx + ar * 0.55, acy)], fill=(250, 246, 236), width=max(1, int(2.8 * out_scale)))
            d.line([(acx, acy - ar * 0.55), (acx, acy + ar * 0.55)], fill=(250, 246, 236), width=max(1, int(2.8 * out_scale)))

        if h["pass"]:
            if hid in pass_road_pose:
                px_a1, py_a1, ang = pass_road_pose[hid]
                px_s, py_s = tr((px_a1, py_a1))
                draw_pass_saddle_rotated(d, px_s, py_s, 21 * out_scale, ang, (124, 30, 18), max(2, int(4.2 * out_scale)))
            else:
                ang_off = math.radians(-28 if (h["col"] + h["row"]) % 2 == 0 else 24)
                draw_pass_saddle_rotated(d, cx - 88 * out_scale, cy - 88 * out_scale, 19 * out_scale, ang_off, (124, 30, 18), max(2, int(4.0 * out_scale)))

        # Tiny subtle center alignment dot (never blocks wooden sticks)
        dr = max(1, int(3.8 * out_scale))
        d.ellipse([cx - dr, cy - dr, cx + dr, cy + dr], fill=(58, 44, 30))

        if h["name"] and out_scale >= 0.22:
            if out_scale >= 0.35:
                draw_town_icon(d, cx, cy + 62 * out_scale, 13 * out_scale, is_walled_city=h["city"])
            ncol = (132, 26, 18) if (h["pass"] or h["city"]) else (26, 18, 12)
            hr_t = max(1, int(2.6 * out_scale))
            if "(" in h["name"] and h["name"].endswith(")"):
                m_nm, s_nm = h["name"][:-1].split("(", 1)
                draw_halo_text(d, (cx, cy + 100 * out_scale), m_nm, f_song(max(9, int(30 * out_scale))), ncol, halo=halo_c, r=hr_t, anchor="mm")
                if out_scale >= 0.45:
                    draw_halo_text(d, (cx, cy + 132 * out_scale), f"（{s_nm}）", f_hei(max(8, int(18 * out_scale))), (96, 42, 24), halo=halo_c, r=max(1, hr_t - 1), anchor="mm")
                    if show_elev:
                        draw_halo_text(d, (cx, cy + 162 * out_scale), f"L{lv} / {h['elev']}m", f_hei(max(7, int(16 * out_scale))), (54, 38, 22), halo=halo_c, r=max(1, hr_t - 1), anchor="mm")
            else:
                nsz = (34 if h["city"] else 28) * out_scale
                draw_halo_text(d, (cx, cy + 108 * out_scale), h["name"], f_song(max(9, int(nsz))), ncol, halo=halo_c, r=hr_t, anchor="mm")
                if show_elev and out_scale >= 0.45:
                    draw_halo_text(d, (cx, cy + 150 * out_scale), f"L{lv} / {h['elev']}m", f_hei(max(7, int(17 * out_scale))), (54, 38, 22), halo=halo_c, r=max(1, hr_t - 1), anchor="mm")
        elif show_elev and out_scale >= 0.45:
            prefix = "▲" if lv >= 4 else ""
            draw_halo_text(
                d, (cx, cy + 146 * out_scale), f"{prefix}L{lv}({h['elev']}m)",
                f_hei(max(7, int(16 * out_scale))), (52, 36, 20), halo=halo_c, r=max(1, int(1.8 * out_scale)), anchor="mm",
            )

    for lx, ly, fn, is_brk in pills:
        fsz = max(8, int(17 * out_scale))
        fw = int(d.textlength(fn, font=f_hei(fsz))) + int(14 * out_scale)
        fh = int(13 * out_scale)
        d.rounded_rectangle(
            [lx - fw // 2, ly - fh, lx + fw // 2, ly + fh],
            radius=max(3, int(6 * out_scale)),
            fill=(250, 246, 235),
            outline=RED if is_brk else BRIDGE_EDGE,
            width=max(1, int(1.8 * out_scale)),
        )
        d.text((lx, ly), fn, font=f_hei(fsz), fill=RED if is_brk else (74, 42, 18), anchor="mm")

    return im


def draw_elevation_scale_footer(d, x0, y0, x1, y1):
    """Classic 碧蹄館之戰-style 8-level stepped elevation key + symbol key."""
    d.rectangle([x0, y0, x1, y1], fill=(250, 247, 238), outline=BORDER, width=2)
    draw_bold(d, (x0 + 22, y0 + 24), "8 級大地色階 ＋ 3D 立體字邊緣（頂面斜角浮雕 ＋ 右下實體立體厚度側牆 ＋ 25% SRTM 山影）", f_song(20), INK, anchor="lm")

    bx = x0 + 22
    by = y0 + 44
    sw_w, sw_h = 124, 34
    for lv, m_rng, rgb, title, eff in LEVEL_SPECS:
        d.rectangle([bx, by, bx + sw_w, by + sw_h], fill=rgb, outline=(89, 71, 52), width=2)
        fg = (250, 246, 234) if lv >= 5 else (38, 27, 18)
        draw_bold(d, (bx + sw_w // 2, by + sw_h // 2), title.split()[0], f_hei(17), fg, anchor="mm")
        d.text((bx + sw_w // 2, by + sw_h + 15), m_rng, font=f_num(14), fill=INK, anchor="mm")
        d.text((bx + sw_w // 2, by + sw_h + 34), eff, font=f_hei(13), fill=RED if ("+1" in eff or "降速" in eff) else MUTED, anchor="mm")
        bx += sw_w + 6

    rx = bx + 28
    if rx + 360 < x1:
        draw_bold(d, (rx, y0 + 24), "戰棋圖例與實體規格（841×594 mm 橫式 A1）", f_song(20), INK, anchor="lm")
        r_sample = [(rx, y0 + 55), (rx + 18, y0 + 50), (rx + 38, y0 + 58), (rx + 58, y0 + 53)]
        d.line(r_sample, fill=RIVER_BANK, width=11, joint="curve")
        d.line(r_sample, fill=RIVER_CORE, width=6, joint="curve")
        d.rectangle([rx + 20, y0 + 45, rx + 38, y0 + 63], fill=BRIDGE_FILL, outline=BRIDGE_EDGE, width=2)
        d.text((rx + 70, y0 + 54), "自然蜿蜒格邊河川與渡口橋樑（無橋不可渡）", font=f_hei(16), fill=INK, anchor="lm")

        hw_sample = [(rx, y0 + 86), (rx + 19, y0 + 80), (rx + 39, y0 + 88), (rx + 58, y0 + 82)]
        d.line(hw_sample, fill=HW_CASE, width=7, joint="curve")
        d.line(hw_sample, fill=HW_FILL, width=4, joint="curve")
        draw_town_icon(d, rx + 84, y0 + 84, 9, is_walled_city=True)
        draw_pass_saddle_rotated(d, rx + 124, y0 + 84, 11, 0.0, (124, 30, 18), 3)
        d.text((rx + 150, y0 + 84), "1935 蜿蜒公路 ／ 重鎮城池 ／ 關隘隘口", font=f_hei(16), fill=INK, anchor="lm")
        d.text((rx, y0 + 112), "• 每格對邊距 35.0 mm（專供 25 mm 木條平放格中央，所有檢表移至獨立 A4 幫助卡）", font=f_hei(15), fill=MUTED, anchor="lm")


def build_regional_sample(hexes, border_ghost_hexes, centers, lm, rivers, highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im):
    """High-res regional crop covering Basin (0級) -> Chishui Gorge -> Dalou Plateau (2-3級) -> Wumeng Mountains (4-6級)."""
    xs = [hexes[f"{c:02d}{r:02d}"]["x"] for c in range(9, 20) for r in range(3, 11)]
    ys = [hexes[f"{c:02d}{r:02d}"]["y"] for c in range(9, 20) for r in range(3, 11)]
    crop_a1 = (min(xs) - R_PX * 1.15, min(ys) - DY_PX * 0.62, max(xs) + R_PX * 1.15, max(ys) + DY_PX * 0.62)

    sf = 0.65
    reg_im = render_map_view(
        hexes, border_ghost_hexes, centers, lm, rivers, highway_splines, pass_road_pose,
        sh_im, srtm_lv_im, fractal_im, crop_a1, out_scale=sf, show_ferry_names=True, show_elev=True,
    )
    pw, ph = reg_im.size
    W, H = pw + 72, ph + 248
    out = Image.new("RGB", (W, H), (246, 242, 231))
    d = ImageDraw.Draw(out)

    d.rectangle([16, 16, W - 17, H - 17], outline=BORDER, width=4)
    draw_bold(d, (36, 48), "四渡赤水｜局部戰術地形樣張（8 級大地色 ＋ 3D 立體字厚度斜角邊緣 ＋ 25% 山影）", f_song(30), INK, anchor="lm")
    d.text((W - 36, 48), "涵蓋：四川盆地(0級) → 赤水河谷與婁山遵義(1–3級) → 畢節威寧烏蒙山脈(4–6級)", font=f_hei(19), fill=MUTED, anchor="rm")

    out.paste(reg_im, (36, 82))
    d.rectangle([36, 82, 36 + pw, 82 + ph], outline=BORDER, width=3)
    draw_elevation_scale_footer(d, 36, 82 + ph + 14, W - 36, H - 26)

    p1 = OUT_DIR / "原型測試_橫式A1局部_層狀等高線疊加25山影.png"
    out.save(p1, optimize=True)
    print(f"REGIONAL SAMPLE DONE: {p1.name} ({W}x{H} px)")


def build_clean_full_a1_preview(hexes, border_ghost_hexes, centers, lm, rivers, highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im):
    """Clean full-bleed Landscape ISO A1 preview (ZERO campaign boxes, ZERO tables!)."""
    sf = 2600.0 / W_A1
    full_im = render_map_view(
        hexes, border_ghost_hexes, centers, lm, rivers, highway_splines, pass_road_pose,
        sh_im, srtm_lv_im, fractal_im, (0, 0, W_A1, H_A1), out_scale=sf, show_ferry_names=False, show_elev=False,
    )
    W, H = full_im.size
    d = ImageDraw.Draw(full_im)

    def s(v):
        return int(round(v * sf))

    mx0, my0, mx1, my1 = s(MAP_BOX[0]), s(MAP_BOX[1]), s(MAP_BOX[2]), s(MAP_BOX[3])
    d.rectangle([0, 0, W, my0], fill=(246, 242, 231))
    d.rectangle([0, my1, W, H], fill=(246, 242, 231))
    d.rectangle([0, 0, mx0, H], fill=(246, 242, 231))
    d.rectangle([mx1, 0, W, H], fill=(246, 242, 231))
    d.rectangle([10, 10, W - 11, H - 11], outline=BORDER, width=3)
    d.rectangle([15, 15, W - 16, H - 16], outline=(122, 101, 77), width=1)
    d.rectangle([mx0, my0, mx1, my1], outline=BORDER, width=3)

    for c in range(1, COLS + 1):
        cx = int(round(hexes[f"{c:02d}01"]["x"] * sf))
        d.text((cx, (16 + my0) // 2), f"{c:02d}", font=f_num(13), fill=INK, anchor="mm")
        d.text((cx, (my1 + H - 16) // 2), f"{c:02d}", font=f_num(13), fill=INK, anchor="mm")
    for r in range(1, ROWS + 1):
        ry = int(round(hexes[f"01{r:02d}"]["y"] * sf))
        d.text(((16 + mx0) // 2, ry), f"{r:02d}", font=f_num(13), fill=INK, anchor="mm")
        d.text(((mx1 + W - 16) // 2, ry), f"{r:02d}", font=f_num(13), fill=INK, anchor="mm")

    cx0, cy0, cx1, cy1 = mx1 - 476, my1 - 116, mx1 - 14, my1 - 14
    d.rectangle([cx0, cy0, cx1, cy1], fill=(250, 247, 238), outline=BORDER, width=2)
    d.rectangle([cx0 + 4, cy0 + 4, cx1 - 4, cy1 - 4], outline=(158, 136, 108), width=1)
    draw_bold(d, (cx0 + 18, cy0 + 26), "四渡赤水｜川黔滇湘戰略地形全圖", f_song(22), INK, anchor="lm")
    d.text((cx0 + 18, cy0 + 54), "橫式 A1（841×594 mm）｜25×15 = 375 格｜35.0mm 格適配 25mm 木條", font=f_hei(13), fill=MUTED, anchor="lm")
    bx = cx0 + 18
    for lv, _, rgb, _, _ in LEVEL_SPECS:
        d.rectangle([bx, cy0 + 72, bx + 50, cy0 + 92], fill=rgb, outline=(89, 71, 52), width=1)
        fg = (250, 246, 234) if lv >= 5 else INK
        d.text((bx + 25, cy0 + 82), f"{lv}級", font=f_hei(11), fill=fg, anchor="mm")
        bx += 52

    p2 = OUT_DIR / "原型測試_橫式A1純淨全圖_無框線版.png"
    full_im.save(p2, optimize=True)
    print(f"CLEAN FULL A1 PREVIEW DONE: {p2.name} ({W}x{H} px)")


def main():
    print("Building naturalized 25x15=375 hex world (organic SRTM contours + meandering rivers + winding 1935 roads)...")
    (
        hexes, border_ghost_hexes, centers, lm, rivers,
        highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im,
    ) = build_world()
    build_regional_sample(
        hexes, border_ghost_hexes, centers, lm, rivers,
        highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im,
    )
    build_clean_full_a1_preview(
        hexes, border_ghost_hexes, centers, lm, rivers,
        highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im,
    )


if __name__ == "__main__":
    main()
