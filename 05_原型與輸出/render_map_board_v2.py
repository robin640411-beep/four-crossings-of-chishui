#!/usr/bin/env python3
"""Render Full 300 DPI Clean Table-Free Landscape ISO A1 Master Map (841x594 mm = 9933x7016 px)
for 《赤水追擊戰》 v2.0 (25x15 = 375 hexes, 35.0 mm flat-to-flat hexes for 25 mm wooden trajectory sticks).

Approved Cartographic Specification:
  - Clean full-bleed map: ZERO action tables, ZERO battle board, ZERO city garrison boxes, ZERO campaign boundary boxes.
  - 0% SRTM hillshade + subtle 2% antique cotton-paper fiber warmth.
  - 8-Level Distinct Palette with Vintage Pale Celadon-Green Level 0 (#DAE4C6 -> #704822) +
    3D Extruded Side-Walls + 360° Chisel-Hard Top Bevels ('立體字邊緣') along SRTM-guided organic plateau edges.
  - 4x-Supersampled Hand-Illustrated Miniature Broadleaf & Pine/Fir Forest Groves (L1-L3) and
    Pen-and-Ink Hachured Mountain Massifs + Soft Valley Mist (L4-L7), keeping all hex centers open for 25mm sticks.
  - Natural Meandering Hexside Rivers (7 rivers, 25 ferries, upstream-to-downstream tapering) & Winding 1935 Highways.
  - Compact Bottom-Right Title Cartouche with 8-Level Key, Symbol Key & True 1:1 (25.0mm Stick / 35.0mm Hex) Calibration Ruler.

Outputs (under 05_原型與輸出/):
  1. 四渡赤水_v2_寫實地形版圖_A1_300DPI.png        (9933 x 7016 px @ 300 DPI)
  2. 四渡赤水_v2_寫實地形版圖_預覽.png              (2600 x 1836 px overview)
  3. 四渡赤水_v2_寫實地形版圖_赤水核心放大.png      (1:1 300 DPI crop of Chishui-Zunyi-Guiyang-Wumeng core)
  4. 四渡赤水_v2_寫實地形版圖_A1_單張列印.pdf       (Single-sheet Landscape ISO A1 841x594 mm)
  5. 四渡赤水_v2_寫實地形版圖_9xA4_1比1拼接列印.pdf (9-page 3x3 Landscape A4 TRUE 100% 1:1 scale, 35.0mm hexes)
"""
import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import A1, A4, landscape
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

import prototype_clean_a1_and_campaigns as base
import prototype_no_hillshade_embellished as clean3d

OUT_DIR = base.OUT_DIR
W, H = base.W_A1, base.H_A1
PX_PER_MM = base.PX_PER_MM


def draw_compass_rose(d, cx, cy, r):
    """Classic vintage military survey compass rose."""
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(250, 247, 238), outline=base.BORDER, width=3)
    r_in = r * 0.82
    d.ellipse([cx - r_in, cy - r_in, cx + r_in, cy + r_in], outline=(146, 126, 98), width=2)
    # North crimson-and-ink needle
    d.polygon([(cx, cy - r * 0.78), (cx + r * 0.20, cy + r * 0.08), (cx, cy - r * 0.06)], fill=base.RED)
    d.polygon([(cx, cy - r * 0.78), (cx - r * 0.20, cy + r * 0.08), (cx, cy - r * 0.06)], fill=base.INK)
    # South tail
    d.polygon([(cx, cy + r * 0.74), (cx + r * 0.15, cy - r * 0.04), (cx, cy + r * 0.08), (cx - r * 0.15, cy - r * 0.04)], fill=(176, 158, 132))
    base.draw_bold(d, (cx, cy - r - 20), "北", base.f_song(28), base.INK, anchor="mm")


def draw_corner_cartouche(im, d, mx1, my1):
    """Draw compact, heirloom Title Cartouche in open SE corner (Cols 21-25, Rows 14-15 — zero landmarks/roads obscured)
    including 8-level key, symbol key, and exact 1:1 physical 25.0mm stick / 35.0mm hex calibration ruler!"""
    cw_box, ch_box = 2040, 620
    x1, y1 = mx1 - 36, my1 - 36
    x0, y0 = x1 - cw_box, y1 - ch_box

    # Double-ruled antique parchment cartouche box
    d.rectangle([x0, y0, x1, y1], fill=(250, 247, 238), outline=base.BORDER, width=5)
    d.rectangle([x0 + 12, y0 + 12, x1 - 12, y1 - 12], outline=base.GOLD, width=2)

    # Compass rose on top-right inside cartouche
    draw_compass_rose(d, x1 - 104, y0 + 114, 58)

    # Title & theater specs
    base.draw_bold(d, (x0 + 38, y0 + 58), "赤水追擊戰｜川黔滇湘戰略地形全圖", base.f_song(54), base.INK, anchor="lm")
    d.text(
        (x0 + 40, y0 + 114),
        "1935年1月—5月｜橫式全開版圖（841×594 公釐）｜25×15＝375 格（約 38.7 公里）｜高度變化／山峰 2 點｜沿路減半｜無橋跨河擲一骰",
        font=base.f_hei(20), fill=base.MUTED, anchor="lm",
    )
    d.line([(x0 + 34, y0 + 148), (x1 - 184, y0 + 148)], fill=(176, 156, 126), width=2)

    # 8-Level Elevation Bar
    base.draw_bold(d, (x0 + 38, y0 + 180), "八級高程與移除軌跡移動力（同高 1 點／高度變化或山峰 2 點；沿道路減半 0.5/1 點；過橋渡口 1 點）：", base.f_song(24), base.INK, anchor="lm")
    bx = x0 + 38
    by = y0 + 206
    sw_w, sw_h = 236, 48
    for lv, m_rng, rgb, title, eff in base.LEVEL_SPECS:
        d.rectangle([bx, by, bx + sw_w, by + sw_h], fill=rgb, outline=(88, 70, 50), width=2)
        fg = (252, 248, 236) if lv >= 5 else base.INK
        base.draw_bold(d, (bx + sw_w // 2, by + sw_h // 2), f"{title.split()[0]}（{m_rng}）", base.f_hei(17), fg, anchor="mm")
        eff_col = base.RED if ("+1" in eff or "山霧" in eff or "山峰" in eff or "+2" in eff) else base.MUTED
        d.text((bx + sw_w // 2, by + sw_h + 20), eff, font=base.f_hei(18), fill=eff_col, anchor="mm")
        bx += sw_w + 10

    # Bottom row Left: Map Symbol Legend
    ly = y0 + 334
    d.line([(x0 + 34, ly - 18), (x1 - 34, ly - 18)], fill=(196, 178, 150), width=1)

    # River & Bridge sample (illustrates wide 江 vs slender 河 hierarchy!)
    r_pts_j = [(x0 + 42, ly + 12), (x0 + 78, ly + 4), (x0 + 116, ly + 17), (x0 + 154, ly + 10)]
    d.line(r_pts_j, fill=base.RIVER_BANK, width=22, joint="curve")
    d.line(r_pts_j, fill=base.RIVER_CORE, width=14, joint="curve")
    r_pts_h = [(x0 + 42, ly + 36), (x0 + 78, ly + 30), (x0 + 116, ly + 40), (x0 + 154, ly + 34)]
    d.line(r_pts_h, fill=base.RIVER_BANK, width=10, joint="curve")
    d.line(r_pts_h, fill=base.RIVER_CORE, width=6, joint="curve")
    d.rectangle([x0 + 82, ly + 2, x0 + 114, ly + 24], fill=base.BRIDGE_FILL, outline=base.BRIDGE_EDGE, width=3)
    d.text((x0 + 172, ly + 20), "大江(禁無橋越)／赤水河(無橋涉水擲一骰)／過橋渡口 1 點（★須奪船）", font=base.f_hei(19), fill=base.INK, anchor="lm")

    # Highway, City, Pass, Airbase sample
    ly2 = ly + 64
    hw_pts = [(x0 + 42, ly2 + 18), (x0 + 78, ly2 + 8), (x0 + 116, ly2 + 24), (x0 + 154, ly2 + 14)]
    d.line(hw_pts, fill=base.HW_HALO, width=14, joint="curve")
    d.line(hw_pts, fill=base.HW_CASE, width=10, joint="curve")
    d.line(hw_pts, fill=base.HW_FILL, width=6, joint="curve")
    d.text((x0 + 172, ly2 + 16), "1935 公路(沿路0.5/1點)", font=base.f_hei(19), fill=base.INK, anchor="lm")

    base.draw_town_icon(d, x0 + 412, ly2 + 16, 14, is_walled_city=True)
    base.draw_pass_saddle_rotated(d, x0 + 458, ly2 + 16, 18, 0.0, (124, 30, 18), 4)
    base.paste_airbase_symbol(im, x0 + 508, ly2 + 16, r=19)
    d.text((x0 + 540, ly2 + 16), "重鎮城池 / 關隘(首輪-1) / 國軍機場(空偵與空襲≤3格)", font=base.f_hei(19), fill=base.INK, anchor="lm")

    # Provincial border sample
    ly3 = ly2 + 56
    d.line([(x0 + 42, ly3 + 14), (x0 + 74, ly3 + 14)], fill=(86, 58, 38), width=3)
    d.ellipse([x0 + 90, ly3 + 11, x0 + 96, ly3 + 17], fill=(86, 58, 38))
    d.line([(x0 + 112, ly3 + 14), (x0 + 146, ly3 + 14)], fill=(86, 58, 38), width=3)
    d.text((x0 + 172, ly3 + 14), "1935 省界（白木條地方軍閥出省協同＝0｜紅正規／黑游擊／藍中央軍）", font=base.f_hei(20), fill=base.MUTED, anchor="lm")

    # Bottom-Right inside Cartouche: TRUE 1:1 Physical Calibration Bars (25.0 mm Stick, 10.0 mm Cube, Ø12.0 mm Cylinder & 35.0 mm Hex!)
    rx0 = x0 + 1170
    d.rectangle([rx0, ly - 4, x1 - 30, y1 - 26], fill=(244, 238, 224), outline=base.BORDER, width=2)
    base.draw_bold(d, (rx0 + 20, ly + 22), "1:1 實體木件比例校準尺（每縱隊 15 木條 ＋ 1 收束點圓柱）", base.f_song(22), base.RED, anchor="lm")

    # Exact 25.0 mm = 295 px stick + 10.0 mm = 118 px cube + Ø12.0 mm = 142 px cylinder!
    px_25 = int(round(25.0 * PX_PER_MM))  # 295 px
    px_5 = int(round(5.0 * PX_PER_MM))    # 59 px
    px_10 = int(round(10.0 * PX_PER_MM))  # 118 px
    px_12 = int(round(12.0 * PX_PER_MM))  # 142 px
    sx0 = rx0 + 22
    cy_mid = ly + 112
    d.rectangle([sx0, cy_mid - px_5 // 2, sx0 + px_25, cy_mid + (px_5 - px_5 // 2)], fill=(166, 38, 30), outline=(42, 18, 12), width=3)
    d.text((sx0 + px_25 // 2, cy_mid), "25×5 公釐 軌跡木條", font=base.f_hei(17), fill=(255, 248, 236), anchor="mm")

    # 10x10 mm cube swatch right beside 25mm stick
    cx_cube = sx0 + px_25 + 21
    d.rectangle([cx_cube, cy_mid - px_10 // 2, cx_cube + px_10, cy_mid + px_10 // 2], fill=(32, 74, 132), outline=(24, 18, 12), width=3)
    d.text((cx_cube + px_10 // 2, cy_mid - 13), "10 公釐", font=base.f_hei(19), fill=(255, 250, 240), anchor="mm")
    d.text((cx_cube + px_10 // 2, cy_mid + 16), "兵力木塊", font=base.f_hei(17), fill=(255, 250, 240), anchor="mm")

    # Ø12 mm wooden cylinder swatch (收束點圓柱) right beside 10mm cube!
    cx_cyl = cx_cube + px_10 + 22
    r_cyl = px_12 // 2
    d.ellipse([cx_cyl, cy_mid - r_cyl, cx_cyl + px_12, cy_mid + r_cyl], fill=(166, 38, 30), outline=(42, 18, 12), width=3)
    d.ellipse([cx_cyl + 7, cy_mid - r_cyl + 7, cx_cyl + px_12 - 7, cy_mid + r_cyl - 7], outline=(236, 202, 124), width=2)
    d.text((cx_cyl + r_cyl, cy_mid - 14), "徑12公釐", font=base.f_hei(18), fill=(255, 250, 240), anchor="mm")
    d.text((cx_cyl + r_cyl, cy_mid + 15), "收束點圓柱", font=base.f_hei(17), fill=(255, 250, 240), anchor="mm")

    tx_note = cx_cyl + px_12 + 16
    d.text((tx_note, cy_mid - 13), "紅/黑/藍/白", font=base.f_hei(17), fill=base.INK, anchor="lm")
    d.text((tx_note, cy_mid + 15), "四色實體對齊", font=base.f_hei(17), fill=base.MUTED, anchor="lm")

    # Exact 35.0 mm = 413 px hex flat-to-flat ruler
    px_35 = int(round(35.0 * PX_PER_MM))
    hy = ly + 204
    d.line([(sx0, hy), (sx0 + px_35, hy)], fill=base.INK, width=4)
    for tx_m, lbl_m in [(0, "0"), (px_10, "10"), (px_25, "25"), (px_35, "35.0 公釐（單格對邊距）")]:
        d.line([(sx0 + tx_m, hy - 9), (sx0 + tx_m, hy + 9)], fill=base.INK, width=3)
        d.text((sx0 + tx_m, hy + 23), lbl_m, font=base.f_hei(17), fill=base.INK, anchor="lm" if tx_m == px_35 else "mm")


def export_pdfs(im, master_png):
    print("5/5 Exporting Single-Sheet Landscape ISO A1 PDF & 9xA4 TRUE 1:1 Tiled PDF (exact 35.0mm hexes)...")
    a1_pdf = OUT_DIR / "赤水追擊戰_v2_寫實地形版圖_A1_單張列印.pdf"
    c_pdf = rl_canvas.Canvas(str(a1_pdf), pagesize=landscape(A1))
    pw, ph = landscape(A1)
    c_pdf.drawImage(str(master_png), 0, 0, width=pw, height=ph, preserveAspectRatio=False)
    c_pdf.showPage()
    c_pdf.save()

    tiled_pdf = OUT_DIR / "赤水追擊戰_v2_寫實地形版圖_9xA4_1比1拼接列印.pdf"
    c_tile = rl_canvas.Canvas(str(tiled_pdf), pagesize=landscape(A4))
    apw, aph = landscape(A4)
    margin = 4 * mm
    usable_w, usable_h = apw - 2 * margin, aph - 2 * margin
    scale = 72.0 / 300.0
    px_per_pt = 300.0 / 72.0
    crop_w = int(round(usable_w * px_per_pt))
    crop_h = int(round(usable_h * px_per_pt))
    xs = [0, (W - crop_w) // 2, W - crop_w]
    ys = [0, (H - crop_h) // 2, H - crop_h]
    overlap_x_mm = (crop_w - xs[1]) / PX_PER_MM
    overlap_y_mm = (crop_h - ys[1]) / PX_PER_MM

    for gy, y0 in enumerate(ys):
        for gx, x0 in enumerate(xs):
            x1, y1 = x0 + crop_w, y0 + crop_h
            tile = im.crop((x0, y0, x1, y1))
            tmp = OUT_DIR / f"_tmp_a1_tile_{gx}_{gy}.png"
            tile.save(tmp)
            tw_pt, th_pt = (x1 - x0) * scale, (y1 - y0) * scale
            c_tile.drawImage(str(tmp), margin, margin + (usable_h - th_pt), width=tw_pt, height=th_pt)
            c_tile.setStrokeColorRGB(0.42, 0.32, 0.22)
            c_tile.setLineWidth(0.5)
            for mx in (margin, margin + usable_w):
                for my in (margin, margin + usable_h):
                    c_tile.line(mx - 3.5 * mm, my, mx + 3.5 * mm, my)
                    c_tile.line(mx, my - 3.5 * mm, mx, my + 3.5 * mm)
            c_tile.setFont("Helvetica", 6.5)
            c_tile.drawString(
                margin, 1.4 * mm,
                f"Chishui Pursuit ISO A1 TRUE 1:1 Tile R{gy+1}-C{gx+1} (35.0mm hex / 25.0mm stick / 10mm cube | overlap X={overlap_x_mm:.1f}mm Y={overlap_y_mm:.1f}mm | Print 100%)",
            )
            c_tile.showPage()
            tmp.unlink(missing_ok=True)
    c_tile.save()
    print(f"ALL MAP EXPORTS DONE! overlap_x={overlap_x_mm:.1f}mm, overlap_y={overlap_y_mm:.1f}mm")


def main():
    master_png = OUT_DIR / "赤水追擊戰_v2_寫實地形版圖_A1_300DPI.png"
    legacy_master = OUT_DIR / "四渡赤水_v2_寫實地形版圖_A1_300DPI.png"
    preview_png = OUT_DIR / "赤水追擊戰_v2_寫實地形版圖_預覽.png"
    core_png = OUT_DIR / "赤水追擊戰_v2_寫實地形版圖_赤水核心放大.png"

    if "--cartouche-only" in sys.argv and (master_png.exists() or legacy_master.exists()):
        print("Fast cartouche update on existing 300 DPI master A1 PNG...")
        src_png = master_png if master_png.exists() else legacy_master
        im = Image.open(src_png).convert("RGB")
        d = ImageDraw.Draw(im)
        mx0, my0, mx1, my1 = base.MAP_BOX
        draw_corner_cartouche(im, d, mx1, my1)
        im.save(master_png, optimize=False)
        im.resize((2600, int(round(2600 * H / W))), Image.Resampling.LANCZOS).save(preview_png, optimize=True)
        export_pdfs(im, master_png)
        return

    print("1/5 Building 375-hex world & naturalized splines...")
    (
        hexes, border_ghost_hexes, centers, lm, rivers,
        highway_splines, pass_road_pose, _sh_im, srtm_lv_im, fractal_im,
    ) = base.build_world()

    print("2/5 Rendering full 300 DPI (9933x7016) 0%-hillshade 8-level 3D extruded/beveled terrain...")
    im = clean3d.render_clean_3d_terrain_no_hillshade(
        hexes, border_ghost_hexes, rivers, (0, 0, W, H), 1.0, srtm_lv_im, fractal_im,
    )

    def tr(pt):
        return pt

    # Hex grid overlay
    print("3/5 Compositing hex grid, 1935 provincial borders, hand-illustrated groves & peaks, highways & meandering rivers...")
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    all_hexes = [hexes[k] for k in sorted(hexes.keys())]
    for h in all_hexes:
        od.polygon(base.hex_vertices(h["x"], h["y"], base.R_PX), outline=(38, 28, 18, 120), width=2)
    im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")

    # Provincial borders & ultra-faint watermarks + collision-free hand-illustrated trees & hachured peaks
    avoid_pts = [p for sp in highway_splines for p in sp[::3]] + [p for r in rivers for p in r["coords"][::3]]
    im = clean3d.draw_provincial_borders_and_watermarks(im, tr, 1.0)
    im = clean3d.draw_hex_embellishments(im, all_hexes, avoid_pts, tr, 1.0)
    d = ImageDraw.Draw(im)

    # Winding 1935 highways
    for sp in highway_splines:
        d.line(sp, fill=base.HW_HALO, width=14, joint="curve")
    for sp in highway_splines:
        d.line(sp, fill=base.HW_CASE, width=10, joint="curve")
    for sp in highway_splines:
        d.line(sp, fill=base.HW_FILL, width=6, joint="curve")

    # Meandering rivers (true global 4-pass layering + exact confluence centerline snapping!)
    base.draw_all_rivers_layered(d, rivers, 1.0)

    # Tangent-aligned bridges & ferries scaled to local bank width (drawn above all fused rivers)
    pills = []
    for riv in rivers:
        for f in riv["ferries"]:
            mx, my = f["mid"]
            rtx, rty = f["river_tangent"]
            ux, uy = -rty, rtx
            nx, ny = rtx, rty
            is_brk = f["kind"] == "breakout"
            loc_bw = f.get("bank_w", 24.0)
            bw = max(23.0, loc_bw * 0.50 + (13.5 if is_brk else 10.0))
            bh = 15.0 if is_brk else 11.5
            bpts = [
                (mx - ux * bw - nx * bh, my - uy * bw - ny * bh),
                (mx + ux * bw - nx * bh, my + uy * bw - ny * bh),
                (mx + ux * bw + nx * bh, my + uy * bw + ny * bh),
                (mx - ux * bw + nx * bh, my - uy * bw + ny * bh),
            ]
            d.polygon(bpts, fill=(238, 198, 102) if is_brk else base.BRIDGE_FILL)
            rc = base.RED if is_brk else base.BRIDGE_EDGE
            d.line([bpts[0], bpts[1]], fill=rc, width=3)
            d.line([bpts[3], bpts[2]], fill=rc, width=3)
            if is_brk:
                d.text((mx, my + 1), "★", font=base.f_hei(18), fill=base.RED, anchor="mm")
            pill_dist = max(50.0, bh + 39.0)
            pills.append((mx + nx * pill_dist, my + ny * pill_dist, f["name"], is_brk))

    # Hex IDs, Pass throats, Airfields, Center alignment dots, Walled Cities & Place/Elevation Labels
    for h in all_hexes:
        hid = h["id"]
        cx, cy = h["x"], h["y"]
        lv = h["level"]
        halo_c = (246, 241, 228) if lv < 5 else (242, 234, 216)

        base.draw_halo_text(
            d, (cx, cy - 156), hid,
            base.f_num(22), (36, 28, 20), halo=halo_c, r=3, anchor="mm",
        )

        if h["air"]:
            base.paste_airbase_symbol(im, cx + 94, cy + 82, r=34)

        if h["pass"]:
            if hid in pass_road_pose:
                px_a1, py_a1, ang = pass_road_pose[hid]
                base.draw_pass_saddle_rotated(d, px_a1, py_a1, 22, ang, (124, 30, 18), 4)
            else:
                ang_off = math.radians(-28 if (h["col"] + h["row"]) % 2 == 0 else 24)
                base.draw_pass_saddle_rotated(d, cx - 88, cy - 88, 20, ang_off, (124, 30, 18), 4)

        # Tiny center alignment dot (leaves entire central ~16mm band open for 25mm wooden sticks!)
        d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=(58, 44, 30))

        if h["name"]:
            base.draw_town_icon(d, cx, cy + 62, 13.5, is_walled_city=h["city"])
            ncol = (132, 26, 18) if (h["pass"] or h["city"]) else (26, 18, 12)
            if "(" in h["name"] and h["name"].endswith(")"):
                m_nm, s_nm = h["name"][:-1].split("(", 1)
                base.draw_halo_text(d, (cx, cy + 100), m_nm, base.f_song(31), ncol, halo=halo_c, r=3, anchor="mm")
                base.draw_halo_text(d, (cx, cy + 132), f"（{s_nm}）", base.f_hei(19), (96, 42, 24), halo=halo_c, r=2, anchor="mm")
                base.draw_halo_text(d, (cx, cy + 162), f"{lv}級／{h['elev']}公尺", base.f_hei(16), (54, 38, 22), halo=halo_c, r=2, anchor="mm")
            else:
                nsz = 35 if h["city"] else 29
                base.draw_halo_text(d, (cx, cy + 108), h["name"], base.f_song(nsz), ncol, halo=halo_c, r=3, anchor="mm")
                base.draw_halo_text(d, (cx, cy + 150), f"{lv}級／{h['elev']}公尺", base.f_hei(17), (54, 38, 22), halo=halo_c, r=2, anchor="mm")
        else:
            prefix = "▲" if lv >= 4 else ""
            base.draw_halo_text(
                d, (cx, cy + 148), f"{prefix}{lv}級（{h['elev']}公尺）",
                base.f_hei(16), (52, 36, 20), halo=halo_c, r=2, anchor="mm",
            )

    for lx, ly, fn, is_brk in pills:
        fsz = 18
        fw = int(d.textlength(fn, font=base.f_hei(fsz))) + 18
        fh = 14
        d.rounded_rectangle(
            [lx - fw // 2, ly - fh, lx + fw // 2, ly + fh],
            radius=6, fill=(250, 246, 235),
            outline=base.RED if is_brk else base.BRIDGE_EDGE, width=2,
        )
        d.text((lx, ly), fn, font=base.f_hei(fsz), fill=base.RED if is_brk else (74, 42, 18), anchor="mm")

    # Classic cartographic curved hydrographic river names (金沙江 / 長江 / 烏江 / 赤水河 / 北盤江 / 岷江 / 沱江 / 嘉陵江)
    placed_riv_labels = base.draw_river_labels(im, rivers, hexes, pills, highway_splines, pass_road_pose, out_scale=1.0)
    for info in placed_riv_labels:
        print(f"   River label: {info['label']} ({info['river']}) t={info['t']} side={info['side']:+d} vert={info['vertical']} at ({info['x']},{info['y']}) score={info['score']}")

    # Outer parchment coordinate frame + compact SE corner Title Cartouche (ZERO campaign boxes, ZERO tables!)
    mx0, my0, mx1, my1 = base.MAP_BOX
    d.rectangle([0, 0, W, my0], fill=(246, 242, 231))
    d.rectangle([0, my1, W, H], fill=(246, 242, 231))
    d.rectangle([0, 0, mx0, H], fill=(246, 242, 231))
    d.rectangle([mx1, 0, W, H], fill=(246, 242, 231))

    d.rectangle([42, 42, W - 43, H - 43], outline=base.BORDER, width=8)
    d.rectangle([58, 58, W - 59, H - 59], outline=base.GOLD, width=3)
    d.rectangle([mx0, my0, mx1, my1], outline=base.BORDER, width=6)

    for c in range(1, base.COLS + 1):
        cx = int(round(hexes[f"{c:02d}01"]["x"]))
        d.text((cx, (58 + my0) // 2), f"{c:02d}", font=base.f_num(38), fill=base.INK, anchor="mm")
        d.text((cx, (my1 + H - 58) // 2), f"{c:02d}", font=base.f_num(38), fill=base.INK, anchor="mm")
    for r in range(1, base.ROWS + 1):
        ry = int(round(hexes[f"01{r:02d}"]["y"]))
        d.text(((58 + mx0) // 2, ry), f"{r:02d}", font=base.f_num(38), fill=base.INK, anchor="mm")
        d.text(((mx1 + W - 58) // 2, ry), f"{r:02d}", font=base.f_num(38), fill=base.INK, anchor="mm")

    draw_corner_cartouche(im, d, mx1, my1)

    print("4/5 Saving 300 DPI Master A1 PNG, Preview PNG & Chishui Core Crop PNG...")
    im.save(master_png, optimize=False)
    im.resize((2600, int(round(2600 * H / W))), Image.Resampling.LANCZOS).save(preview_png, optimize=True)

    xs_c = [hexes[f"{c:02d}{r:02d}"]["x"] for c in range(10, 20) for r in range(3, 11)]
    ys_c = [hexes[f"{c:02d}{r:02d}"]["y"] for c in range(10, 20) for r in range(3, 11)]
    core_box = (
        max(0, int(min(xs_c) - base.R_PX * 1.1)),
        max(0, int(min(ys_c) - base.DY_PX * 0.6)),
        min(W, int(max(xs_c) + base.R_PX * 1.1)),
        min(H, int(max(ys_c) + base.DY_PX * 0.6)),
    )
    core = im.crop(core_box)
    core.resize((2400, int(round(2400 * core.height / core.width))), Image.Resampling.LANCZOS).save(core_png, optimize=True)
    export_pdfs(im, master_png)


if __name__ == "__main__":
    main()
