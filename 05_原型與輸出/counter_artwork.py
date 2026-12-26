#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
4x-Supersampled Wargame Counter Artwork Engine for 《四渡赤水》 v2.5:
  1. Crops, auto-trims, and color-grades 1935 historical portraits into cohesive vintage sepia cameos
     inside deluxe GMT-style Leader Counters (with mini 3D stick & 10mm cube icons).
  2. Renders 16 distinct, intuitive, high-contrast 4x-supersampled vector illustrations for all
     tactical status and campaign control markers (玩家一眼就懂的戰術圖案).
"""

import math
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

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


INK = (30, 24, 18)
MUTED = (92, 80, 64)
BORDER = (66, 54, 42)
GOLD = (168, 122, 36)
GOLD_LIGHT = (238, 206, 132)
CREAM = (252, 247, 235)
RED = (164, 32, 26)
BLACK_STICK = (38, 36, 34)
BLUE = (24, 68, 128)
WHITE_WARLORD = (108, 96, 78)


# =====================================================================
# 1. PORTRAIT EXTRACTION & UNIFIED 1935 ARCHIVAL SEPIA COLOR-GRADING
# =====================================================================
def extract_grid_portrait(sheet_path: Path, grid_n: int, col: int, row: int, out_path: Path) -> Path:
    """Extract cell (col, row) [0-indexed] from an NxN portrait sheet (2x2 or 3x3),
    auto-trim white gutters, and preserve the rich vintage pen-and-ink sepia + subtle uniform tints."""
    im = Image.open(sheet_path).convert("RGB")
    w, h = im.size
    cw, ch = w / grid_n, h / grid_n
    q = im.crop((int(round(col * cw)), int(round(row * ch)), int(round((col + 1) * cw)), int(round((row + 1) * ch))))

    # Detect non-white bounding box (ignore pure/near-white margins > 246)
    gray = q.convert("L")
    mask = gray.point(lambda p: 255 if p < 245 else 0)
    bbox = mask.getbbox()
    if bbox:
        x0, y0, x1, y1 = bbox
        q = q.crop((x0, y0, x1, y1))
        # Smart-strip any outer mat / dark rectangular border line by sampling background corners (x=12%, 88%; y=18%, 45%)
        gw, gh = q.size
        g2 = q.convert("L")
        px_g = g2.load()
        max_scan_x = int(gw * 0.15)
        max_scan_y = int(gh * 0.15)
        lx, rx, ty, by = 2, gw - 2, 2, gh - 2
        y_probe1, y_probe2 = int(gh * 0.18), int(gh * 0.42)
        x_probe1, x_probe2 = int(gw * 0.14), int(gw * 0.86)
        for sx in range(max_scan_x):
            if px_g[sx, y_probe1] < 190 and px_g[sx, y_probe2] < 190:
                lx = sx + 4
        for sx in range(gw - 1, gw - 1 - max_scan_x, -1):
            if px_g[sx, y_probe1] < 190 and px_g[sx, y_probe2] < 190:
                rx = sx - 4
        for sy in range(max_scan_y):
            if px_g[x_probe1, sy] < 190 and px_g[x_probe2, sy] < 190:
                ty = sy + 4
        for sy in range(gh - 1, gh - 1 - max_scan_y, -1):
            if px_g[x_probe1, sy] < 190 and px_g[x_probe2, sy] < 190:
                by = sy - 4
        if rx - lx > 60 and by - ty > 60:
            q = q.crop((lx, ty, rx, by))

    # Keep 86% native subtle color (red star, grey-blue / olive-drab uniform) + 14% warm archival harmony
    g = ImageOps.autocontrast(q.convert("L"), cutoff=0.5)
    sepia = ImageOps.colorize(g, black="#1B120B", mid="#8E6E4E", white="#FBF4E4")
    graded = Image.blend(q.resize(sepia.size, Image.Resampling.LANCZOS), sepia, 0.14)
    graded = ImageEnhance.Contrast(graded).enhance(1.06)
    graded = ImageEnhance.Sharpness(graded).enhance(1.18)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    graded.save(out_path, optimize=True)
    return out_path


def extract_quadrant_portrait(sheet_path: Path, quadrant: str, out_path: Path) -> Path:
    rc = {"TL": (0, 0), "TR": (1, 0), "BL": (0, 1), "BR": (1, 1)}[quadrant]
    return extract_grid_portrait(sheet_path, 2, rc[0], rc[1], out_path)


def make_cameo_portrait(portrait_path: Path, target_w: int, target_h: int) -> Image.Image:
    """Fit portrait to target_w x target_h with soft archival vignette."""
    im = Image.open(portrait_path).convert("RGB")
    fitted = ImageOps.fit(im, (target_w, target_h), method=Image.Resampling.LANCZOS, centering=(0.5, 0.34))
    # Subtle edge vignette for heirloom cameo depth
    vig = Image.new("L", (target_w, target_h), 0)
    vd = ImageDraw.Draw(vig)
    vd.rounded_rectangle([4, 4, target_w - 5, target_h - 5], radius=10, fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(radius=6))
    dark = Image.new("RGB", (target_w, target_h), (28, 18, 12))
    # Blend only 22% vignette at edges
    edge_mask = vig.point(lambda p: int(255 - (255 - p) * 0.26))
    return Image.composite(fitted, dark, edge_mask)


# =====================================================================
# 2. GEOMETRIC HELPERS FOR 4X-SUPERSAMPLED WARGAME ILLUSTRATIONS
# =====================================================================
def regular_star(cx, cy, r_out, r_in, points=5, rot_deg=-90):
    pts = []
    for i in range(points * 2):
        r = r_out if i % 2 == 0 else r_in
        ang = math.radians(rot_deg + i * 180.0 / points)
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    return pts


def draw_kmt_sun(d, cx, cy, r_outer, col=(255, 255, 255), bg_col=(24, 68, 128)):
    """12-ray White Sun emblem."""
    pts = regular_star(cx, cy, r_outer, r_outer * 0.50, points=12, rot_deg=-90)
    d.polygon(pts, fill=col)
    r_mid = r_outer * 0.56
    d.ellipse([cx - r_mid, cy - r_mid, cx + r_mid, cy + r_mid], fill=bg_col)
    r_disk = r_outer * 0.44
    d.ellipse([cx - r_disk, cy - r_disk, cx + r_disk, cy + r_disk], fill=col)


def draw_arrow_head(d, tip_x, tip_y, angle_rad, size, fill):
    a1 = angle_rad + math.radians(148)
    a2 = angle_rad - math.radians(148)
    p1 = (tip_x + size * math.cos(a1), tip_y + size * math.sin(a1))
    p2 = (tip_x + size * math.cos(a2), tip_y + size * math.sin(a2))
    d.polygon([(tip_x, tip_y), p1, p2], fill=fill)


# =====================================================================
# 3. 16 INTUITIVE TACTICAL & CONTROL MARKER ILLUSTRATIONS (4X SUPERSAMPLED)
# =====================================================================
def _draw_icon_artwork_4x(base_im: Image.Image, kind: str, S: int, bg_rgb):
    """Draw bold, unmistakable tabletop wargame artwork in top area [x: 120..928, y: 76..608] of S=1048 RGBA canvas
    using proper alpha compositing so semi-transparent glows and dark medallions render accurately."""
    ov = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov, "RGBA")
    cx, cy = S // 2, 332

    # Rich darkened faction-tinted medallion halo behind every icon (except diagonal split 'initiative')
    if kind != "initiative":
        hr = 236
        med_fill = (max(0, int(bg_rgb[0] * 0.62)), max(0, int(bg_rgb[1] * 0.62)), max(0, int(bg_rgb[2] * 0.62)), 235)
        d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=med_fill, outline=(248, 224, 168, 210), width=8)

    if kind == "baggage":
        # Heavy bowed carrying pole (扁擔) + two strapped wooden printing-press crates + heavy weight
        # Rope slings
        for sx in (cx - 175, cx + 175):
            d.line([(sx, cy - 115), (sx - 68, cy + 30)], fill=(238, 212, 162), width=10)
            d.line([(sx, cy - 115), (sx + 68, cy + 30)], fill=(238, 212, 162), width=10)
        # Bowed bamboo/wood carrying pole across top
        pole_pts = [
            (cx - 265, cy - 92), (cx - 130, cy - 138), (cx, cy - 150),
            (cx + 130, cy - 138), (cx + 265, cy - 92),
        ]
        d.line(pole_pts, fill=(42, 24, 12), width=32, joint="curve")
        d.line(pole_pts, fill=(228, 182, 106), width=20, joint="curve")
        # Two heavy strapped wooden crates
        for sx in (cx - 175, cx + 175):
            bx0, by0, bx1, by1 = sx - 82, cy + 16, sx + 82, cy + 172
            d.rounded_rectangle([bx0 + 8, by0 + 10, bx1 + 8, by1 + 10], radius=12, fill=(32, 16, 10, 130))
            d.rounded_rectangle([bx0, by0, bx1, by1], radius=12, fill=(198, 146, 78), outline=(48, 28, 14), width=10)
            # Cross planks & iron straps
            d.line([(bx0, by0 + 52), (bx1, by0 + 52)], fill=(78, 46, 22), width=8)
            d.line([(bx0, by0 + 104), (bx1, by0 + 104)], fill=(78, 46, 22), width=8)
            d.rectangle([bx0 + 20, by0, bx0 + 36, by1], fill=(72, 66, 62))
            d.rectangle([bx1 - 36, by0, bx1 - 20, by1], fill=(72, 66, 62))
        # Center cast-iron kettlebell weight ("重")
        d.arc([cx - 34, cy - 64, cx + 34, cy + 4], 180, 360, fill=(235, 228, 214), width=14)
        d.polygon([(cx - 48, cy - 10), (cx + 48, cy - 10), (cx + 64, cy + 94), (cx - 64, cy + 94)], fill=(52, 48, 46), outline=(235, 228, 214), width=8)
        d.text((cx, cy + 44), "重", font=f_hei(58), fill=(252, 236, 198), anchor="mm")

    elif kind == "zhaxi":
        # Radiant Red Star + double upward speed chevrons ("輕裝疾行 +1 MP")
        for r_ray in range(0, 360, 30):
            ang = math.radians(r_ray)
            d.line([(cx, cy), (cx + 220 * math.cos(ang), cy + 220 * math.sin(ang))], fill=(255, 232, 156, 120), width=10)
        # Left & Right upward double chevrons
        for side in (-1, 1):
            ux = cx + side * 190
            for dy_c in (-36, 46):
                pts = [
                    (ux - 46, cy + dy_c + 34),
                    (ux, cy + dy_c - 22),
                    (ux + 46, cy + dy_c + 34),
                    (ux + 46, cy + dy_c + 64),
                    (ux, cy + dy_c + 8),
                    (ux - 46, cy + dy_c + 64),
                ]
                d.polygon(pts, fill=GOLD_LIGHT, outline=(36, 58, 34), width=5)
        # Central large Red Star with gold rim
        star_outer = regular_star(cx, cy - 6, 156, 64)
        star_inner = regular_star(cx, cy - 6, 134, 54)
        d.polygon([(x + 8, y + 10) for x, y in star_outer], fill=(20, 42, 24, 140))
        d.polygon(star_outer, fill=GOLD_LIGHT)
        d.polygon(star_inner, fill=(206, 36, 28))

    elif kind == "intel":
        # Radio telegraph tower + concentric wireless arcs + sharp reconnaissance eye
        # Concentric radio arcs
        for rad in (95, 150, 205):
            d.arc([cx - rad, cy - 30 - rad, cx + rad, cy - 30 + rad], 210, 330, fill=(255, 248, 224), width=14)
            d.arc([cx - rad, cy - 30 - rad, cx + rad, cy - 30 + rad], 150, 205, fill=(255, 236, 176, 180), width=10)
            d.arc([cx - rad, cy - 30 - rad, cx + rad, cy - 30 + rad], 335, 390, fill=(255, 236, 176, 180), width=10)
        # Radio mast lattice at bottom
        d.polygon([(cx, cy - 20), (cx - 76, cy + 195), (cx - 48, cy + 195), (cx, cy + 32), (cx + 48, cy + 195), (cx + 76, cy + 195)], fill=(48, 32, 14))
        d.line([(cx - 42, cy + 95), (cx + 42, cy + 95)], fill=(48, 32, 14), width=12)
        d.line([(cx - 58, cy + 148), (cx + 58, cy + 148)], fill=(48, 32, 14), width=12)
        # Glowing watchful eye emblem at transmitter apex
        ex, ey = cx, cy - 34
        eye_pts = [
            (ex - 118, ey), (ex - 62, ey - 54), (ex, ey - 68), (ex + 62, ey - 54),
            (ex + 118, ey), (ex + 62, ey + 54), (ex, ey + 68), (ex - 62, ey + 54),
        ]
        d.polygon(eye_pts, fill=(255, 250, 236), outline=(48, 32, 14), width=12)
        d.ellipse([ex - 44, ey - 44, ex + 44, ey + 44], fill=(176, 42, 24), outline=(38, 24, 12), width=8)
        d.ellipse([ex - 20, ey - 20, ex + 20, ey + 20], fill=(28, 20, 14))
        d.ellipse([ex - 26, ey - 26, ex - 8, ey - 8], fill=(255, 255, 255))

    elif kind == "contact":
        # Military optical crosshair reticle + lock-on corner brackets + center target flash
        for r_c, w_c in [(178, 16), (108, 12)]:
            d.ellipse([cx - r_c, cy - r_c, cx + r_c, cy + r_c], outline=(255, 246, 228), width=w_c)
        # Crosshair lines with gap around center
        for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
            d.line([(cx + dx * 44, cy + dy * 44), (cx + dx * 222, cy + dy * 222)], fill=(255, 246, 228), width=16)
        # Corner lock-on brackets
        b_off, b_len = 192, 54
        for sx in (-1, 1):
            for sy in (-1, 1):
                bx, by = cx + sx * b_off, cy + sy * b_off
                d.line([(bx, by), (bx - sx * b_len, by)], fill=GOLD_LIGHT, width=14)
                d.line([(bx, by), (bx, by - sy * b_len)], fill=GOLD_LIGHT, width=14)
        # Bullseye center glow
        d.ellipse([cx - 28, cy - 28, cx + 28, cy + 28], fill=GOLD_LIGHT, outline=(62, 14, 10), width=6)

    elif kind == "evasive":
        # Twin mountain peaks + mist bar + bold S-curve dodge arrow weaving around peak
        d.polygon([(cx - 188, cy + 122), (cx - 64, cy - 134), (cx + 56, cy + 122)], fill=(92, 164, 114), outline=(236, 248, 238), width=8)
        d.polygon([(cx - 34, cy + 130), (cx + 86, cy - 82), (cx + 198, cy + 130)], fill=(66, 138, 90), outline=(236, 248, 238), width=8)
        # Drifting cloud/mist band
        d.rounded_rectangle([cx - 204, cy - 22, cx + 26, cy + 12], radius=17, fill=(242, 250, 244, 220))
        # Winding S-curve evasive arrow
        curve = [
            (cx - 168, cy + 168), (cx - 148, cy + 94), (cx - 56, cy + 56),
            (cx + 96, cy + 34), (cx + 148, cy - 34), (cx + 64, cy - 108), (cx - 32, cy - 164),
        ]
        d.line(curve, fill=(16, 42, 26), width=42, joint="curve")
        d.line(curve, fill=(255, 250, 232), width=26, joint="curve")
        ang = math.atan2(curve[-1][1] - curve[-2][1], curve[-1][0] - curve[-2][0])
        draw_arrow_head(d, curve[-1][0] - 18, curve[-1][1] - 12, ang, 74, GOLD_LIGHT)

    elif kind == "boats":
        # Wooden Chinese river ferry sampan (木渡船) + sculling oar + red pennant + blue river waves
        # Hull
        hull = [
            (cx - 235, cy - 12),   # high curved bow
            (cx - 165, cy + 88),   # bow waterline
            (cx + 155, cy + 88),   # stern waterline
            (cx + 235, cy - 24),   # raised stern
            (cx + 175, cy - 26),
            (cx + 125, cy + 18),   # inner gunwale
            (cx - 135, cy + 18),
            (cx - 188, cy - 16),
        ]
        d.polygon([(x + 6, y + 10) for x, y in hull], fill=(38, 24, 10, 130))
        d.polygon(hull, fill=(246, 222, 174), outline=(54, 32, 14), width=12)
        # Wooden canopy/thwarts in mid-boat
        d.arc([cx - 88, cy - 52, cx + 68, cy + 68], 180, 360, fill=(132, 82, 34), width=26)
        d.line([(cx - 140, cy + 48), (cx + 135, cy + 48)], fill=(96, 58, 24), width=10)
        # Bow mast + small crimson pennant flag
        d.line([(cx - 156, cy - 12), (cx - 156, cy - 156)], fill=(54, 32, 14), width=12)
        d.polygon([(cx - 150, cy - 154), (cx - 44, cy - 122), (cx - 150, cy - 90)], fill=(204, 36, 28), outline=(255, 244, 218), width=6)
        # Long wooden oar slanting into water
        d.line([(cx + 68, cy - 10), (cx + 206, cy + 155)], fill=(54, 32, 14), width=20)
        d.line([(cx + 68, cy - 10), (cx + 206, cy + 155)], fill=(238, 198, 132), width=10)
        # Layered blue river waves underneath
        for wy, wc in [(cy + 112, (34, 98, 158)), (cy + 156, (238, 248, 255))]:
            w_pts = []
            for wx in range(cx - 230, cx + 235, 16):
                w_pts.append((wx, wy + int(16 * math.sin((wx - cx) * 0.045))))
            d.line(w_pts, fill=wc, width=22 if wy < cy + 130 else 14, joint="curve")

    elif kind == "decoy":
        # Empty-fort decoy: mountain ridge + 3 fluttering dummy red banners + decoy campfire flames
        # Three flagpole masts fanning out
        poles = [
            ((cx - 125, cy + 125), (cx - 175, cy - 128), -14),
            ((cx, cy + 110), (cx - 10, cy - 168), -4),
            ((cx + 125, cy + 125), (cx + 150, cy - 118), 12),
        ]
        for (px0, py0), (px1, py1), _ in poles:
            d.line([(px0, py0), (px1, py1)], fill=(246, 228, 188), width=12)
            # Fluttering swallowtail red-gold banner
            fx, fy = px1, py1
            flag = [
                (fx, fy + 4),
                (fx + 116, fy + 24),
                (fx + 86, fy + 52),
                (fx + 118, fy + 78),
                (fx, fy + 74),
            ]
            d.polygon(flag, fill=GOLD_LIGHT, outline=(58, 14, 10), width=6)
            in_flag = [
                (fx + 6, fy + 12),
                (fx + 96, fy + 28),
                (fx + 72, fy + 52),
                (fx + 96, fy + 70),
                (fx + 6, fy + 66),
            ]
            d.polygon(in_flag, fill=(224, 48, 34))
        # Hilltop ridge silhouette
        d.chord([cx - 230, cy + 68, cx + 230, cy + 260], 180, 360, fill=(68, 22, 16), outline=GOLD_LIGHT, width=10)
        # Flickering decoy campfire on hilltop
        flame_out = [(cx, cy + 12), (cx + 46, cy + 84), (cx + 28, cy + 132), (cx - 28, cy + 132), (cx - 46, cy + 84)]
        flame_in = [(cx, cy + 46), (cx + 24, cy + 94), (cx + 14, cy + 126), (cx - 14, cy + 126), (cx - 24, cy + 94)]
        d.polygon(flame_out, fill=(255, 174, 42), outline=(68, 22, 16), width=6)
        d.polygon(flame_in, fill=(255, 244, 186))

    elif kind == "militia":
        # Spiked wooden cheval-de-frise roadblock (拒馬鹿砦) + crossed rifles & barbed wire
        # Crossed rifles behind
        for sgn in (-1, 1):
            d.line([(cx - sgn * 195, cy + 145), (cx + sgn * 185, cy - 145)], fill=(34, 24, 16), width=26)
            d.line([(cx - sgn * 195, cy + 145), (cx + sgn * 185, cy - 145)], fill=(198, 152, 92), width=14)
            # Bayonet tip
            d.line([(cx + sgn * 165, cy - 128), (cx + sgn * 222, cy - 176)], fill=(236, 240, 244), width=10)
        # Horizontal main log beam of roadblock
        d.rounded_rectangle([cx - 230, cy + 4, cx + 230, cy + 54], radius=16, fill=(224, 184, 122), outline=(38, 26, 16), width=10)
        # Two X-frame wooden spike pairs on left and right
        for ox in (-130, 130):
            for sgn in (-1, 1):
                d.line([(cx + ox - sgn * 68, cy + 158), (cx + ox + sgn * 68, cy - 102)], fill=(38, 26, 16), width=26)
                d.line([(cx + ox - sgn * 68, cy + 158), (cx + ox + sgn * 68, cy - 102)], fill=(240, 208, 152), width=14)
        # Coiled barbed wire loop across center
        for bx in (-65, 0, 65):
            d.ellipse([cx + bx - 48, cy - 36, cx + bx + 48, cy + 92], outline=(232, 238, 244), width=8)

    elif kind == "air_recon":
        # Unmistakable top-down 1930s reconnaissance aircraft silhouette banking diagonally (↗) + search cone!
        # Golden searchlight / recon camera beam sweeping downward-left
        d.polygon([(cx - 10, cy + 10), (cx - 190, cy + 185), (cx - 45, cy + 210)], fill=(255, 238, 152, 110))
        ang = math.radians(-35)
        ca_v, sa_v = math.cos(ang), math.sin(ang)

        def rot_pt(px, py):
            return (cx + px * ca_v - py * sa_v, cy + px * sa_v + py * ca_v)

        # Swept main wings (long span x=-210..210, chord y=-42..26)
        wing = [rot_pt(-212, -18), rot_pt(-188, -46), rot_pt(188, -46), rot_pt(212, -18), rot_pt(194, 24), rot_pt(-194, 24)]
        d.polygon([(x + 8, y + 10) for x, y in wing], fill=(12, 20, 36, 160))
        d.polygon(wing, fill=(244, 248, 252), outline=(18, 30, 52), width=10)
        # Tail horizontal stabilizer
        tail = [rot_pt(-86, 118), rot_pt(86, 118), rot_pt(72, 156), rot_pt(-72, 156)]
        d.polygon(tail, fill=(224, 234, 246), outline=(18, 30, 52), width=9)
        # Fuselage body (nose at y=-154 to tail at y=+168)
        fuse = [rot_pt(-26, -134), rot_pt(0, -162), rot_pt(26, -134), rot_pt(28, 20), rot_pt(14, 168), rot_pt(-14, 168), rot_pt(-28, 20)]
        d.polygon(fuse, fill=(232, 240, 248), outline=(18, 30, 52), width=10)
        # Open 1930s tandem observer/pilot cockpits
        for cy_c in (-12, 46):
            c_pt = rot_pt(0, cy_c)
            d.ellipse([c_pt[0] - 16, c_pt[1] - 16, c_pt[0] + 16, c_pt[1] + 16], fill=(38, 52, 74), outline=GOLD_LIGHT, width=4)
        # Spinning nose propeller blade
        p_l, p_r = rot_pt(-76, -168), rot_pt(76, -168)
        d.line([p_l, p_r], fill=GOLD_LIGHT, width=12)
        # KMT 12-Ray Sun roundels on both wings
        for wx_r in (-138, 138):
            w_pt = rot_pt(wx_r, -11)
            d.ellipse([w_pt[0] - 25, w_pt[1] - 25, w_pt[0] + 25, w_pt[1] + 25], fill=(24, 68, 138), outline=(255, 255, 255), width=4)
            draw_kmt_sun(d, w_pt[0], w_pt[1], 17)

    elif kind == "fort":
        # 1930s concrete/stone two-tier KMT blockhouse pillbox (碉堡) with firing slits
        # Sloped stone foundation plinth
        d.polygon([(cx - 225, cy + 178), (cx - 185, cy + 78), (cx + 185, cy + 78), (cx + 225, cy + 178)], fill=(186, 182, 172), outline=(28, 32, 38), width=10)
        # Main lower concrete bunker body
        d.rectangle([cx - 178, cy - 42, cx + 178, cy + 82], fill=(226, 222, 212), outline=(28, 32, 38), width=10)
        # Upper octagonal watch/MG turret tier
        d.rectangle([cx - 126, cy - 134, cx + 126, cy - 42], fill=(240, 236, 226), outline=(28, 32, 38), width=10)
        # Crenellated roof battlements (垛口)
        for bx in (-132, -52, 28, 92):
            bw_merlon = 44 if bx < 90 else 40
            d.rectangle([cx + bx, cy - 172, cx + bx + bw_merlon, cy - 134], fill=(240, 236, 226), outline=(28, 32, 38), width=9)
        # Dark horizontal machine-gun firing embrasures (射孔)
        d.rounded_rectangle([cx - 78, cy - 102, cx + 78, cy - 72], radius=8, fill=(22, 24, 28))
        d.rounded_rectangle([cx - 132, cy + 4, cx - 28, cy + 38], radius=8, fill=(22, 24, 28))
        d.rounded_rectangle([cx + 28, cy + 4, cx + 132, cy + 38], radius=8, fill=(22, 24, 28))
        # Masonry course lines
        d.line([(cx - 196, cy + 128), (cx + 196, cy + 128)], fill=(96, 94, 88), width=7)

    elif kind == "cover":
        # Stacked sandbag breastwork wall (沙袋掩體) + steel buckler shield emblem
        # Sandbag rows (bottom 3 bags, middle 2 bags)
        bag_col, bag_hi, bag_out = (224, 198, 146), (244, 226, 184), (48, 44, 34)
        rows_bags = [
            (cy + 104, [cx - 148, cx, cx + 148], 76, 42),
            (cy + 34, [cx - 82, cx + 82], 82, 42),
        ]
        for by, xs, rx_b, ry_b in rows_bags:
            for bx in xs:
                d.rounded_rectangle([bx - rx_b, by - ry_b, bx + rx_b, by + ry_b], radius=34, fill=bag_col, outline=bag_out, width=10)
                d.arc([bx - rx_b + 16, by - ry_b + 12, bx + rx_b - 16, by + ry_b - 10], 190, 350, fill=bag_hi, width=8)
        # Protective heraldic shield centered behind/above sandbags
        sh = [
            (cx - 104, cy - 168), (cx + 104, cy - 168),
            (cx + 104, cy - 52), (cx + 62, cy + 28), (cx, cy + 74), (cx - 62, cy + 28), (cx - 104, cy - 52),
        ]
        d.polygon(sh, fill=(238, 242, 236), outline=(36, 44, 36), width=12)
        sh_in = [
            (cx - 78, cy - 142), (cx + 78, cy - 142),
            (cx + 78, cy - 56), (cx + 46, cy + 8), (cx, cy + 44), (cx - 46, cy + 8), (cx - 78, cy - 56),
        ]
        d.polygon(sh_in, fill=(68, 108, 72))
        # Bold "-1" or shield cross bar
        creme_w = (248, 244, 232)
        d.line([(cx, cy - 126), (cx, cy + 22)], fill=creme_w, width=16)
        d.line([(cx - 56, cy - 62), (cx + 56, cy - 62)], fill=creme_w, width=16)

    elif kind == "rv":
        # Bivouac campfire (篝火) + tall swallowtail rendezvous pennant flag (會合旗)
        # Flagstaff on left-center + warm golden-crimson swallowtail pennant waving right
        px = cx - 98
        d.line([(px, cy + 168), (px, cy - 182)], fill=(250, 240, 214), width=16)
        d.ellipse([px - 16, cy - 202, px + 16, cy - 170], fill=GOLD_LIGHT)
        pennant = [
            (px + 8, cy - 172), (px + 228, cy - 136), (px + 174, cy - 98),
            (px + 228, cy - 58), (px + 8, cy - 36),
        ]
        d.polygon(pennant, fill=(224, 52, 34), outline=(255, 246, 222), width=9)
        d.polygon(regular_star(px + 82, cy - 104, 34, 14), fill=GOLD_LIGHT)
        # Campfire crossed logs + three-layer glowing flame on right-center
        fx, fy = cx + 66, cy + 132
        d.line([(fx - 102, fy + 38), (fx + 102, fy - 10)], fill=(116, 68, 30), width=28)
        d.line([(fx - 102, fy - 10), (fx + 102, fy + 38)], fill=(142, 86, 38), width=28)
        f_outer = [(fx, fy - 158), (fx + 64, fy - 62), (fx + 76, fy + 2), (fx - 76, fy + 2), (fx - 64, fy - 62)]
        f_mid = [(fx, fy - 112), (fx + 42, fy - 42), (fx + 46, fy + 2), (fx - 46, fy + 2), (fx - 42, fy - 42)]
        f_core = [(fx, fy - 64), (fx + 22, fy - 20), (fx + 22, fy + 2), (fx - 22, fy + 2), (fx - 22, fy - 20)]
        d.polygon(f_outer, fill=(236, 92, 26), outline=(48, 24, 12), width=8)
        d.polygon(f_mid, fill=(252, 184, 44))
        d.polygon(f_core, fill=(255, 248, 206))

    elif kind == "initiative":
        # Diagonal split Red-Army vs KMT Blue background + Red Star & 12-Ray White Sun + turnover arrows!
        d.polygon([(16, 16), (S - 16, 16), (16, 640)], fill=(168, 32, 26))
        d.polygon([(S - 16, 16), (S - 16, 640), (16, 640)], fill=(24, 68, 132))
        d.line([(16, 640), (S - 16, 16)], fill=GOLD_LIGHT, width=18)
        # Upper-left Red Army Golden Star
        d.polygon(regular_star(280, 206, 118, 48), fill=GOLD_LIGHT, outline=(62, 16, 12), width=8)
        # Lower-right KMT 12-Ray White Sun
        draw_kmt_sun(d, 764, 434, 116, col=(255, 255, 255), bg_col=(24, 68, 132))
        # Curved exchange arrows around center
        d.arc([cx - 115, cy - 115, cx + 115, cy + 115], 200, 325, fill=(255, 250, 232), width=16)
        draw_arrow_head(d, cx + 98, cy - 60, math.radians(35), 48, (255, 250, 232))
        d.arc([cx - 115, cy - 115, cx + 115, cy + 115], 20, 145, fill=(255, 250, 232), width=16)
        draw_arrow_head(d, cx - 98, cy + 60, math.radians(215), 48, (255, 250, 232))

    elif kind == "tally":
        # Ivory 6-sided die + wide rising golden "+1" bonus arrow!
        dx0, dy0, ds = cx - 208, cy - 86, 192
        d.rounded_rectangle([dx0 + 10, dy0 + 12, dx0 + ds + 10, dy0 + ds + 12], radius=32, fill=(10, 24, 48, 170))
        d.rounded_rectangle([dx0, dy0, dx0 + ds, dy0 + ds], radius=32, fill=(252, 246, 232), outline=(18, 34, 62), width=11)
        for px_p, py_p in [
            (dx0 + 50, dy0 + 50), (dx0 + ds - 50, dy0 + 50),
            (dx0 + ds // 2, dy0 + ds // 2),
            (dx0 + 50, dy0 + ds - 50), (dx0 + ds - 50, dy0 + ds - 50),
        ]:
            d.ellipse([px_p - 17, py_p - 17, px_p + 17, py_p + 17], fill=(176, 34, 28) if px_p == dx0 + ds // 2 else (24, 38, 64))
        # Wide golden upward arrow with bold "+1" cleanly centered inside wide shaft
        ax = cx + 114
        arrow_poly = [
            (ax, cy - 168), (ax + 110, cy - 52), (ax + 68, cy - 52),
            (ax + 68, cy + 132), (ax - 68, cy + 132), (ax - 68, cy - 52), (ax - 110, cy - 52),
        ]
        d.polygon(arrow_poly, fill=GOLD_LIGHT, outline=(18, 34, 62), width=10)
        d.text((ax, cy + 40), "+1", font=f_num(80), fill=(156, 24, 18), anchor="mm")

    elif kind in ("vp_1", "vp_10"):
        # Laurel victory wreath + raised medal star(s)
        # Wreath arcs & leaves
        for side in (-1, 1):
            for deg in range(118, 245, 24):
                rad = math.radians(deg)
                lx = cx + side * int(186 * math.sin(rad - math.radians(90)))
                ly = cy + int(176 * math.cos(rad - math.radians(90)))
            # Crisp wreath ring & leaf clusters
        d.arc([cx - 196, cy - 186, cx + 196, cy + 186], 115, 250, fill=(255, 248, 222), width=22)
        d.arc([cx - 196, cy - 186, cx + 196, cy + 186], 290, 65, fill=(255, 248, 222), width=22)
        for ang_d in range(-62, 68, 26):
            for side in (-1, 1):
                a = math.radians(90 + side * (95 + ang_d * 0.72))
                lx = cx + int(196 * math.cos(a))
                ly = cy - int(182 * math.sin(a))
                d.ellipse([lx - 22, ly - 14, lx + 22, ly + 14], fill=(255, 246, 214))
        # Bottom crimson ribbon bow
        d.polygon([(cx, cy + 162), (cx - 72, cy + 206), (cx - 46, cy + 142)], fill=RED)
        d.polygon([(cx, cy + 162), (cx + 72, cy + 206), (cx + 46, cy + 142)], fill=RED)
        if kind == "vp_1":
            st = regular_star(cx, cy - 12, 134, 54)
            d.polygon([(x + 6, y + 8) for x, y in st], fill=(92, 62, 12, 150))
            d.polygon(st, fill=(255, 250, 232), outline=(146, 28, 22), width=10)
            d.polygon(regular_star(cx, cy - 12, 92, 38), fill=RED)
        else:
            # Triple medal stars for Tens VP (+10/+20/+30)
            for ox, oy, r_o in [(-104, 24, 68), (104, 24, 68), (0, -34, 114)]:
                st = regular_star(cx + ox, cy + oy, r_o, r_o * 0.42)
                d.polygon(st, fill=(255, 250, 232), outline=(146, 28, 22), width=8)
                d.polygon(regular_star(cx + ox, cy + oy, r_o * 0.65, r_o * 0.27), fill=RED)

    elif kind in ("all_pass_red", "all_pass_blue"):
        # Four inward-converging trajectory arrows -> central cylinder ring + gleaming brass military bugle!
        # Central收束點 cylinder ring
        d.ellipse([cx - 88, cy - 88, cx + 88, cy + 88], fill=(255, 248, 226, 48), outline=GOLD_LIGHT, width=12)
        # Four diagonal inward arrows (pulling sticks back into cylinder!)
        for dx, dy in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
            x_out, y_out = cx + dx * 204, cy + dy * 184
            x_in, y_in = cx + dx * 96, cy + dy * 86
            d.line([(x_out, y_out), (x_in, y_in)], fill=(255, 248, 232), width=20)
            ang = math.atan2(y_in - y_out, x_in - x_out)
            draw_arrow_head(d, x_in + dx * 8, y_in + dy * 8, ang, 54, (255, 248, 232))
        # Gleaming brass military bugle across center
        # Bell flare on right, mouthpiece on left, looped tubing below
        bell = [
            (cx - 110, cy - 16), (cx + 38, cy - 24), (cx + 128, cy - 76),
            (cx + 128, cy + 56), (cx + 38, cy + 4), (cx - 110, cy + 12),
        ]
        d.polygon(bell, fill=GOLD_LIGHT, outline=(46, 26, 10), width=10)
        d.arc([cx - 84, cy - 2, cx + 44, cy + 78], 0, 180, fill=GOLD_LIGHT, width=20)
        d.rounded_rectangle([cx - 142, cy - 22, cx - 106, cy + 18], radius=8, fill=(255, 248, 232), outline=(46, 26, 10), width=7)

    elif kind in ("scout_red", "scout_kmt"):
        # Field Reconnaissance Binoculars (雙筒望遠鏡) + Tactical Crosshair Reticle + Faction Star/Sun!
        is_red = kind == "scout_red"
        # Outer compass reticle ticks around medallion
        for deg in range(0, 360, 45):
            rad_a = math.radians(deg)
            r_a = 198 if deg % 90 == 0 else 208
            d.line(
                [(cx + r_a * math.cos(rad_a), cy + r_a * math.sin(rad_a)), (cx + 226 * math.cos(rad_a), cy + 226 * math.sin(rad_a))],
                fill=(255, 236, 178, 195),
                width=10 if deg % 90 == 0 else 6,
            )
        # Upper hinge bridge & central focus wheel
        d.rounded_rectangle([cx - 108, cy - 92, cx + 108, cy - 42], radius=16, fill=(76, 66, 52), outline=GOLD_LIGHT, width=8)
        d.rounded_rectangle([cx - 28, cy - 134, cx + 28, cy - 30], radius=12, fill=GOLD_LIGHT, outline=(42, 28, 14), width=7)
        # Left & Right tapered binocular barrels + objective lens rims
        for side in (-1, 1):
            bx = cx + side * 116
            barrel = [
                (bx - side * 52, cy - 122),
                (bx + side * 42, cy - 122),
                (bx + side * 78, cy + 56),
                (bx - side * 74, cy + 56),
            ]
            d.polygon(barrel, fill=(52, 48, 44), outline=GOLD_LIGHT, width=9)
            # Eyepiece at top
            d.rounded_rectangle([bx - 38, cy - 154, bx + 38, cy - 118], radius=10, fill=(36, 32, 28), outline=GOLD_LIGHT, width=7)
            # Large glowing front objective lens with sky-cyan reflection & reticle
            lr = 78
            ly_lens = cy + 66
            d.ellipse([bx - lr - 8, ly_lens - lr - 8, bx + lr + 8, ly_lens + lr + 8], fill=(32, 26, 20), outline=GOLD_LIGHT, width=10)
            lens_fill = (44, 134, 168) if is_red else (56, 146, 192)
            d.ellipse([bx - lr + 6, ly_lens - lr + 6, bx + lr - 6, ly_lens + lr - 6], fill=lens_fill)
            # Specular crescent highlight & fine crosshair inside lens
            d.arc([bx - lr + 22, ly_lens - lr + 22, bx + lr - 22, ly_lens + lr - 22], 200, 315, fill=(224, 248, 255), width=14)
            d.line([(bx - 42, ly_lens), (bx + 42, ly_lens)], fill=(255, 244, 196, 190), width=5)
            d.line([(bx, ly_lens - 42), (bx, ly_lens + 42)], fill=(255, 244, 196, 190), width=5)
        # Faction insignia badge centered above hinge
        if is_red:
            st_pts = regular_star(cx, cy - 72, 54, 22)
            d.polygon(st_pts, fill=(228, 42, 30), outline=(255, 246, 214), width=7)
        else:
            d.ellipse([cx - 50, cy - 122, cx + 50, cy - 22], fill=(20, 62, 128), outline=(255, 255, 255), width=6)
            draw_kmt_sun(d, cx, cy - 72, 38)

    return Image.alpha_composite(base_im, ov)


def render_illustrated_marker_tile(
    sz: int,
    kind: str,
    title: str,
    sub: str,
    bg,
    fg=(255, 250, 238),
    border_col=BORDER,
    shape="rect",
) -> Image.Image:
    """Render a 262x262 marker tile at 4x supersampling (1048x1048 -> 262x262 LANCZOS) with true alpha compositing."""
    SS = 4
    S = sz * SS
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas, "RGBA")

    rad = 136 if shape == "round" else 20
    d.rounded_rectangle([8, 8, S - 9, S - 9], radius=rad, fill=bg + (255,), outline=border_col + (255,), width=16)

    bevel = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(bevel, "RGBA").rounded_rectangle([24, 24, S - 25, S - 25], radius=max(8, rad - 14), outline=(255, 248, 226, 95), width=6)
    canvas = Image.alpha_composite(canvas, bevel)

    # Custom 4x vector illustration in upper 60%
    canvas = _draw_icon_artwork_4x(canvas, kind, S, bg)

    # Darkened bottom title & rule-pill band composited cleanly via alpha_composite!
    band = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bd = ImageDraw.Draw(band, "RGBA")
    pill_r = 84 if shape == "round" else 18
    bd.rounded_rectangle([38, 636, S - 38, S - 38], radius=pill_r, fill=(18, 14, 10, 172), outline=(255, 236, 188, 155), width=5)

    fsz = (31 if len(title) <= 3 else (27 if len(title) <= 4 else 23)) * SS
    ty = 724 if sub else 804
    bd.text((S // 2 + 4, ty + 5), title, font=f_song(fsz), fill=(10, 6, 4, 220), anchor="mm")
    bd.text((S // 2, ty), title, font=f_song(fsz), fill=fg + (255,), anchor="mm")
    bd.text((S // 2 + 3, ty), title, font=f_song(fsz), fill=fg + (255,), anchor="mm")

    if sub:
        bd.line([(120, 814), (S - 120, 814)], fill=GOLD_LIGHT + (165,), width=4)
        bd.text((S // 2, 898), sub, font=f_hei(19 * SS), fill=GOLD_LIGHT + (255,), anchor="mm")

    canvas = Image.alpha_composite(canvas, band)
    return canvas.resize((sz, sz), Image.Resampling.LANCZOS)


# =====================================================================
# 4. DELUXE LEADER COUNTER TILE WITH PORTRAIT CAMEO & MINI WOODEN ICONS
# =====================================================================
def _wrap_skill_two_lines(d, txt: str, font, max_w: int):
    if d.textlength(txt, font=font) <= max_w:
        return [txt]
    # Split near middle or natural delimiter
    for sep in ("/", "｜"):
        if sep in txt:
            a, b = txt.split(sep, 1)
            return [a + sep, b]
    mid = len(txt) // 2
    # Keep numbers/units together (e.g. 2d6, +1, -2, 3MP, 6MP)
    best = mid
    for off in (0, 1, -1, 2, -2):
        k = mid + off
        if 1 <= k < len(txt):
            if not (txt[k - 1].isascii() and txt[k].isascii()):
                best = k
                break
    return [txt[:best], txt[best:]]


def render_leader_counter_tile(
    sz: int,
    stick_type: str,
    name: str,
    role: str,
    tac_val: str,
    skill_short: str,
    default_cubes: str,
    portrait_path: Path | None = None,
) -> Image.Image:
    """Render a 262x262 deluxe GMT-style leader counter with archival portrait cameo,
    faction emblem, bold name, 2-line skill, and literal mini 25mm stick & 10mm cube icons."""
    SS = 2  # 2x supersampling (524x524 -> 262x262) keeps Chinese text + portrait razor-sharp!
    S = sz * SS
    tile = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(tile, "RGBA")

    if stick_type == "red":
        bg, hdr, fg, b_col = (158, 30, 24), (108, 16, 12), (255, 248, 234), GOLD_LIGHT
        skill_col = GOLD_LIGHT
        stick_rgb, stick_edge, tag = (196, 36, 28), (68, 14, 10), "紅木條"
        is_red_star = True
    elif stick_type == "black":
        bg, hdr, fg, b_col = (44, 42, 38), (20, 18, 16), (252, 248, 238), GOLD_LIGHT
        skill_col = GOLD_LIGHT
        stick_rgb, stick_edge, tag = (36, 34, 32), (110, 102, 90), "黑木條"
        is_red_star = True
    elif stick_type == "blue":
        bg, hdr, fg, b_col = (26, 66, 124), (14, 38, 78), (252, 250, 244), GOLD_LIGHT
        skill_col = GOLD_LIGHT
        stick_rgb, stick_edge, tag = (30, 78, 148), (12, 28, 60), "藍木條"
        is_red_star = False
    else:  # white warlord
        bg, hdr, fg, b_col = (238, 231, 216), (98, 84, 64), INK, BORDER
        skill_col = (154, 28, 22)
        stick_rgb, stick_edge, tag = (252, 249, 242), (88, 76, 60), "白木條"
        is_red_star = False

    # Outer counter body & top role header bar
    d.rectangle([0, 0, S - 1, S - 1], fill=bg + (255,), outline=b_col + (255,), width=8)
    d.rectangle([8, 8, S - 9, 88], fill=hdr + (255,))
    # Tiny faction insignia in top-left of header bar
    if is_red_star:
        d.polygon(regular_star(36, 48, 18, 7), fill=(224, 44, 32), outline=GOLD_LIGHT, width=2)
    else:
        d.ellipse([18, 30, 54, 66], fill=(24, 68, 138), outline=(255, 255, 255), width=2)
        draw_kmt_sun(d, 36, 48, 14)
    d.text((S // 2 + 12, 48), role, font=f_hei(18 * SS), fill=(255, 248, 234), anchor="mm")

    # Left Portrait Cameo Frame: x=[18..232] (214px = 107px @1x), y=[98..376] (278px = 139px @1x)
    px0, py0, px1, py1 = 18, 98, 230, 376
    d.rounded_rectangle([px0 - 3, py0 - 3, px1 + 3, py1 + 3], radius=14, fill=(32, 22, 14), outline=GOLD_LIGHT, width=4)
    pw_in, ph_in = px1 - px0 - 8, py1 - py0 - 8
    if portrait_path and portrait_path.exists():
        p_img = make_cameo_portrait(portrait_path, pw_in, ph_in)
        # Rounded mask
        pmask = Image.new("L", (pw_in, ph_in), 0)
        ImageDraw.Draw(pmask).rounded_rectangle([0, 0, pw_in - 1, ph_in - 1], radius=9, fill=255)
        tile.paste(p_img, (px0 + 4, py0 + 4), pmask)
    else:
        d.rounded_rectangle([px0 + 4, py0 + 4, px1 - 4, py1 - 4], radius=9, fill=(198, 178, 148))
    d.rounded_rectangle([px0 + 4, py0 + 4, px1 - 4, py1 - 4], radius=9, outline=(238, 206, 132, 190), width=2)

    # Right Name & Skill Panel: x=[238..508], center cx_r = 373
    cx_r = 373
    nsz = (33 if len(name) <= 3 else 25) * SS
    d.text((cx_r, 152), name, font=f_song(nsz), fill=fg, anchor="mm")
    d.text((cx_r + 2, 152), name, font=f_song(nsz), fill=fg, anchor="mm")

    # Decorative gold divider with center diamond
    div_c = GOLD if stick_type == "white" else GOLD_LIGHT
    d.line([(252, 204), (494, 204)], fill=div_c + (200,), width=3)
    d.polygon([(cx_r, 196), (cx_r + 9, 204), (cx_r, 212), (cx_r - 9, 204)], fill=div_c)

    # Skill text wrapped cleanly across 1-2 lines
    sk_font = f_hei(18 * SS)
    sk_lines = _wrap_skill_two_lines(d, skill_short, sk_font, 248)
    if len(sk_lines) == 1:
        d.text((cx_r, 290), sk_lines[0], font=sk_font, fill=skill_col, anchor="mm")
    else:
        d.text((cx_r, 266), sk_lines[0], font=sk_font, fill=skill_col, anchor="mm")
        d.text((cx_r, 320), sk_lines[1], font=sk_font, fill=skill_col, anchor="mm")

    # Bottom Stats Strip: y=[388..512] (height 124px = 62px @1x)
    sy0, sy1 = 388, S - 12
    d.rectangle([12, sy0, S - 12, sy1], fill=(250, 244, 230, 255), outline=hdr + (255,), width=4)
    d.line([(182, sy0 + 8), (182, sy1 - 8)], fill=(196, 182, 158), width=3)
    d.line([(338, sy0 + 8), (338, sy1 - 8)], fill=(196, 182, 158), width=3)

    # Cell 1 (x: 12..182, center 97): Mini literal 25x5mm wooden stick + tag label!
    d.rounded_rectangle([43, sy0 + 18, 151, sy0 + 44], radius=4, fill=stick_rgb, outline=stick_edge, width=3)
    t_col = RED if stick_type == "red" else (BLACK_STICK if stick_type == "black" else (BLUE if stick_type == "blue" else WHITE_WARLORD))
    d.text((97, sy0 + 82), tag, font=f_hei(16 * SS), fill=t_col, anchor="mm")

    # Cell 2 (x: 182..338, center 260): Tactical Combat Rating
    tac_col = RED if "+" in tac_val and tac_val != "+0" else (BLUE if "-" in tac_val else MUTED)
    d.text((260, (sy0 + sy1) // 2), f"戰{tac_val}", font=f_hei(22 * SS), fill=tac_col, anchor="mm")
    d.text((262, (sy0 + sy1) // 2), f"戰{tac_val}", font=f_hei(22 * SS), fill=tac_col, anchor="mm")

    # Cell 3 (x: 338..512, center 425): Mini 3D 10mm cube icon + default cubes label
    cb_x, cb_y, cb_s = 352, sy0 + 21, 22
    d.rectangle([cb_x, cb_y, cb_x + cb_s, cb_y + cb_s], fill=stick_rgb, outline=stick_edge, width=3)
    d.text((442, sy0 + 32), "兵力木塊", font=f_hei(13 * SS), fill=MUTED, anchor="mm")
    d.text((425, sy0 + 82), default_cubes, font=f_hei(17 * SS), fill=INK, anchor="mm")

    return tile.resize((sz, sz), Image.Resampling.LANCZOS).convert("RGB")
