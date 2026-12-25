#!/usr/bin/env python3
"""Render a 3-panel visual comparison of '立體字邊緣' (3D Lettering Bevel / Extrusion Edge)
elevation representations on the Chishui River / Sichuan Basin / Wumeng Escarpment region (Cols 12-17, Rows 03-09):

  Panel A: 自然地形輪廓 ＋ 硬斜角浮雕邊 (Chiseled Inner Bevel — classic 3D lettering angled facet + inner ridge crease)
  Panel B: 自然地形輪廓 ＋ 立體字實體厚度側牆 (3D Block Extrusion — solid SE extruded side-walls stacking thicker on cliffs + top bevel)
  Panel C: 六角格融合台地 ＋ 格邊硬斜角立體切邊 (Hex-Aligned 3D Chiseled Bevel — same-level hexes fuse, elevation-drop hexsides get bold 3D chiseled bevels)

All three use an airy, high-legibility warm parchment-to-sandstone top palette + 25% NASA SRTM hillshade,
plus the naturalized meandering rivers and winding 1935 highways!
"""
import math
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

import prototype_clean_a1_and_campaigns as base

OUT_DIR = base.OUT_DIR

# Brighter, high-legibility warm parchment -> light sandstone palette
# (Lets the 3D beveled/extruded edges carry the height perception without turning high mountains dark espresso!)
LIGHT_3D_COLORS = {
    0: (243, 240, 229),  # 0級 四川盆地
    1: (236, 228, 208),  # 1級 河谷淺丘
    2: (228, 215, 187),  # 2級 高原一層
    3: (219, 201, 166),  # 3級 高原二層
    4: (209, 186, 146),  # 4級 高山峻嶺
    5: (198, 171, 127),  # 5級 烏蒙高嶺
    6: (186, 156, 110),  # 6級 烏蒙高峰
    7: (174, 142,  95),  # 7級 西康極峰
}


def build_chiseled_ramp(mask_l, bevel_px):
    """Build a true linear 45-deg Chisel-Hard height ramp (0..255) inside mask_l over width bevel_px,
    creating the signature crisp inner ridge crease of 3D chiseled lettering ('立體字斜切面')."""
    steps = max(3, int(round(bevel_px)))
    # Sum iterative 1-px erosions (alternating 3x3 box and slightly smoothed erosion to avoid square bias)
    cur = mask_l
    layers = [cur]
    for s in range(steps):
        er = cur.filter(ImageFilter.MinFilter(3))
        if s % 2 == 1:
            er = er.filter(ImageFilter.GaussianBlur(radius=0.55)).point(lambda v: 255 if v >= 128 else 0)
        cur = er
        layers.append(cur)

    # Weighted average of layers -> linear ramp 0 -> 255 from outer edge to inner bevel crease!
    w, h = mask_l.size
    n_lay = len(layers)
    raw_bytes = [lay.tobytes() for lay in layers]
    out_buf = bytearray(w * h)
    for i in range(w * h):
        if raw_bytes[0][i] == 0:
            out_buf[i] = 0
        elif raw_bytes[-1][i] == 255:
            out_buf[i] = 255
        else:
            acc = 0
            for k in range(n_lay):
                acc += raw_bytes[k][i]
            out_buf[i] = min(255, acc // n_lay)
    ramp = Image.frombytes("L", (w, h), bytes(out_buf))
    return ramp.filter(ImageFilter.GaussianBlur(radius=0.85))


def compute_bevel_light_masks(ramp_l, mask_l, bevel_px):
    """Compute high-contrast 3D Chisel-Hard directional lighting (315 deg NW light)
    normalized by slope step so wide 22-30px 3D lettering bevels POP with crisp sculptural facets!"""
    w, h = ramp_l.size
    rpx = ramp_l.load()
    mpx = mask_l.load()
    hi_im = Image.new("L", (w, h), 0)
    dk_im = Image.new("L", (w, h), 0)
    mid_im = Image.new("L", (w, h), 0)  # subtle perpendicular facet tint so NE/SW bevels also read as 3D slopes!
    hpx = hi_im.load()
    dpx = dk_im.load()
    spx = mid_im.load()

    expected_grad = max(3.0, 255.0 / max(3.0, float(bevel_px)))

    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if mpx[x, y] == 0:
                continue
            rv = rpx[x, y]
            if rv >= 250:
                continue
            dzdx = (rpx[x + 1, y] - rpx[x - 1, y]) * 0.5
            dzdy = (rpx[x, y + 1] - rpx[x, y - 1]) * 0.5
            mag = math.hypot(dzdx, dzdy)
            if mag < expected_grad * 0.18:
                continue
            # Unit slope direction dotted with NW light (-0.7071, -0.7071)
            nx, ny = dzdx / mag, dzdy / mag
            dot_nw = (nx + ny) * 0.7071  # in [-1.0, +1.0]
            slope_strength = min(1.0, mag / (expected_grad * 0.75))

            if dot_nw >= 0.08:
                hpx[x, y] = min(255, int(round((dot_nw ** 0.82) * 245.0 * slope_strength)))
            elif dot_nw <= -0.08:
                dpx[x, y] = min(255, int(round(((-dot_nw) ** 0.82) * 250.0 * slope_strength)))
            # Side-lit NE/SW bevels get warm bronze facet tone so the bevel collar never disappears at 45°!
            side_amt = (1.0 - abs(dot_nw)) * slope_strength
            if side_amt > 0.15:
                spx[x, y] = min(255, int(round(side_amt * 120.0)))

    return hi_im, dk_im, mid_im


def build_organic_hybrid_field(hexes, border_ghost_hexes, rivers, crop_box_a1, out_scale, srtm_lv_im, fractal_im):
    """Reuse the clean SRTM-guided organic hybrid field (0..232) with zero sub-hex specks."""
    x0, y0, x1, y1 = crop_box_a1
    cw = int(round((x1 - x0) * out_scale))
    ch = int(round((y1 - y0) * out_scale))
    r_s = base.R_PX * out_scale

    def tr(pt):
        return ((pt[0] - x0) * out_scale, (pt[1] - y0) * out_scale)

    all_terrain_hexes = list(hexes.values()) + list(border_ghost_hexes)
    pad_hexes = [
        h for h in all_terrain_hexes
        if (x0 - base.R_PX * 2.5 <= h["x"] <= x1 + base.R_PX * 2.5 and y0 - base.DY_PX * 2.3 <= h["y"] <= y1 + base.DY_PX * 2.3)
    ]

    hex_raw = Image.new("L", (cw, ch), 0)
    hd = ImageDraw.Draw(hex_raw)
    w_center = Image.new("L", (cw, ch), 0)
    wd = ImageDraw.Draw(w_center)
    rad_lock = r_s * 0.44

    for h in pad_hexes:
        cx, cy = tr((h["x"], h["y"]))
        hd.polygon(base.hex_vertices(cx, cy, r_s + 0.8), fill=h["level"] * 32)
        wd.ellipse([cx - rad_lock, cy - rad_lock, cx + rad_lock, cy + rad_lock], fill=255)

    hex_macro = hex_raw.filter(ImageFilter.GaussianBlur(radius=max(2.5, r_s * 0.44)))
    w_center_soft = w_center.filter(ImageFilter.GaussianBlur(radius=max(1.5, r_s * 0.15)))
    i_base = Image.composite(hex_raw, hex_macro, w_center_soft)

    q_w, q_h = max(16, cw // 4), max(16, ch // 4)
    hex_q = hex_raw.resize((q_w, q_h), Image.Resampling.NEAREST)
    k_sz = max(3, int(round(r_s * 0.28)) | 1)
    if k_sz % 2 == 0:
        k_sz += 1
    i_lo = hex_q.filter(ImageFilter.MinFilter(size=k_sz)).resize((cw, ch), Image.Resampling.BILINEAR)
    i_hi = hex_q.filter(ImageFilter.MaxFilter(size=k_sz)).resize((cw, ch), Image.Resampling.BILINEAR)

    sx0 = x0 / base.W_A1 * srtm_lv_im.width
    sy0 = y0 / base.H_A1 * srtm_lv_im.height
    sx1 = x1 / base.W_A1 * srtm_lv_im.width
    sy1 = y1 / base.H_A1 * srtm_lv_im.height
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
    return i_hybrid.filter(ImageFilter.GaussianBlur(radius=max(1.5, r_s * 0.052)))


def render_style_panel(
    mode, hexes, border_ghost_hexes, centers, rivers, highway_splines, pass_road_pose,
    sh_im, srtm_lv_im, fractal_im, crop_box_a1, out_scale=0.58
):
    x0, y0, x1, y1 = crop_box_a1
    cw = int(round((x1 - x0) * out_scale))
    ch = int(round((y1 - y0) * out_scale))
    r_s = base.R_PX * out_scale

    def tr(pt):
        return ((pt[0] - x0) * out_scale, (pt[1] - y0) * out_scale)

    # Panel A uses near-uniform parchment top faces (pure 3D bevel carries height, like Memoir '44 / 3D embossed plaques!)
    UNIFORM_TOP_COLORS = {
        0: (240, 236, 223),
        1: (237, 231, 215),
        2: (234, 226, 207),
        3: (230, 220, 198),
        4: (226, 214, 189),
        5: (222, 208, 180),
        6: (218, 202, 172),
        7: (214, 196, 164),
    }
    top_pal = UNIFORM_TOP_COLORS if mode == "A_chisel_organic" else LIGHT_3D_COLORS

    # Pre-apply 25% SRTM hillshade to base Level 0 ground, and to each plateau top fill,
    # so the 3D chiseled bevel / extruded walls sit cleanly on top with 100% sculptural sharpness!
    sh_crop = sh_im.crop((
        x0 / base.W_A1 * sh_im.width, y0 / base.H_A1 * sh_im.height,
        x1 / base.W_A1 * sh_im.width, y1 / base.H_A1 * sh_im.height,
    ))
    canvas = base.apply_hillshade_blend(Image.new("RGB", (cw, ch), top_pal[0]), sh_crop, strength=0.25)

    all_terrain_hexes = list(hexes.values()) + list(border_ghost_hexes)
    pad_hexes = [
        h for h in all_terrain_hexes
        if (x0 - base.R_PX * 2.5 <= h["x"] <= x1 + base.R_PX * 2.5 and y0 - base.DY_PX * 2.3 <= h["y"] <= y1 + base.DY_PX * 2.3)
    ]

    # Build nested terrace masks M_1 .. M_7 depending on mode
    masks = {}
    if mode in ("A_chisel_organic", "B_extrude_organic"):
        i_hyb = build_organic_hybrid_field(hexes, border_ghost_hexes, rivers, crop_box_a1, out_scale, srtm_lv_im, fractal_im)
        prev = None
        for lv in range(1, 8):
            m = base.clean_subhex_specks(i_hyb.point(lambda v, t=lv * 32 - 16: 255 if v >= t else 0), r_s)
            if prev is not None:
                m = ImageChops.darker(m, prev)
            prev = m
            masks[lv] = m
    else:
        # Mode C: Hex-fused 3D beveled blocks (precision-filleted corners, pure hexside alignment!)
        prev = None
        for lv in range(1, 8):
            rm = Image.new("L", (cw, ch), 0)
            md = ImageDraw.Draw(rm)
            for h in pad_hexes:
                if h["level"] >= lv:
                    cx, cy = tr((h["x"], h["y"]))
                    md.polygon(base.hex_vertices(cx, cy, r_s + 0.6), fill=255)
            m = rm.filter(ImageFilter.GaussianBlur(radius=max(1.8, r_s * 0.075))).point(lambda v: 255 if v >= 128 else 0)
            if prev is not None:
                m = ImageChops.darker(m, prev)
            prev = m
            masks[lv] = m

    hi_rgb = Image.new("RGB", (cw, ch), (255, 253, 245))
    mid_rgb = Image.new("RGB", (cw, ch), (168, 138, 98))
    dk_rgb = Image.new("RGB", (cw, ch), (68, 44, 22))
    wall_base_rgb = Image.new("RGB", (cw, ch), (118, 86, 52))
    wall_dark_rgb = Image.new("RGB", (cw, ch), (62, 40, 20))
    shadow_rgb = Image.new("RGB", (cw, ch), (34, 22, 10))
    crease_hi_rgb = Image.new("RGB", (cw, ch), (255, 252, 240))
    crease_dk_rgb = Image.new("RGB", (cw, ch), (96, 70, 44))

    for lv in range(1, 8):
        m = masks[lv]
        if m.getbbox() is None:
            continue
        shaded_top = base.apply_hillshade_blend(Image.new("RGB", (cw, ch), top_pal[lv]), sh_crop, strength=0.25)

        if mode in ("A_chisel_organic", "C_chisel_hex"):
            # --- 經典立體字「寬幅硬斜角浮雕邊」(Bold 20px Chisel-Hard 3D Bevel + Crisp Inner/Outer Ridge Lines!) ---
            bevel_w = max(10, int(round(21 * out_scale)))
            # 1. Ground drop-shadow cast SE onto lower plateau
            sh_off = max(3, int(round(7.5 * out_scale)))
            sh_out = ImageChops.subtract(ImageChops.offset(m, sh_off, sh_off), m)
            sh_a = sh_out.filter(ImageFilter.GaussianBlur(radius=max(2.2, 6.5 * out_scale))).point(lambda v: int(v * 0.38))
            canvas = Image.composite(shadow_rgb, canvas, sh_a)

            # 2. Plateau body fill with 25% SRTM hillshade
            canvas = Image.composite(shaded_top, canvas, m)

            # 3. Bold 45° Chisel-Hard Bevel Facets (Sunlit NW slope + Side-lit NE/SW facet + Shaded SE slope!)
            ramp = build_chiseled_ramp(m, bevel_w)
            hi_a, dk_a, mid_a = compute_bevel_light_masks(ramp, m, bevel_w)
            canvas = Image.composite(mid_rgb, canvas, mid_a.point(lambda v: int(v * 0.55)))
            canvas = Image.composite(hi_rgb, canvas, hi_a.point(lambda v: min(235, int(v * 0.88))))
            canvas = Image.composite(dk_rgb, canvas, dk_a.point(lambda v: min(235, int(v * 0.85))))

            # 4. Crisp inner bevel ridge line (bright NW inner edge, dark SE inner crease) & subtle outer toe line
            inner_top = ramp.point(lambda v: 255 if v >= 240 else 0)
            inner_ring = ImageChops.subtract(inner_top.filter(ImageFilter.MaxFilter(3)), inner_top)
            canvas = Image.composite(crease_hi_rgb, canvas, ImageChops.darker(inner_ring, hi_a).point(lambda v: int(v * 0.65)))
            canvas = Image.composite(crease_dk_rgb, canvas, ImageChops.darker(inner_ring, dk_a).point(lambda v: int(v * 0.50)))
            outer_ring = ImageChops.subtract(m, m.filter(ImageFilter.MinFilter(3)))
            canvas = Image.composite(crease_dk_rgb, canvas, outer_ring.point(lambda v: int(v * 0.45)))

        elif mode == "B_extrude_organic":
            # --- 經典立體字「360°頂面硬斜角 ＋ 右下延伸實體厚度側牆」(Full 3D Lettering Extrusion + Bevel!) ---
            ext_depth = max(5, int(round(13.5 * out_scale)))
            bevel_w = max(7, int(round(12.5 * out_scale)))

            ext_union = m
            for s in range(1, ext_depth + 1):
                ext_union = ImageChops.lighter(ext_union, ImageChops.offset(m, s, s))
            side_wall = ImageChops.subtract(ext_union, m)

            # 1. Ground cast shadow below the base of the extruded 3D wall
            sh_off = max(3, int(round(6.5 * out_scale)))
            sh_out = ImageChops.subtract(ImageChops.offset(ext_union, sh_off, sh_off), ext_union)
            sh_a = sh_out.filter(ImageFilter.GaussianBlur(radius=max(2.2, 6.5 * out_scale))).point(lambda v: int(v * 0.36))
            canvas = Image.composite(shadow_rgb, canvas, sh_a)

            # 2. Solid opaque 3D extruded side-wall
            s_only = ImageChops.subtract(ImageChops.offset(m, 2, 6), m)
            canvas = Image.composite(wall_base_rgb, canvas, side_wall)
            wall_shade = ImageChops.darker(side_wall, s_only.filter(ImageFilter.GaussianBlur(radius=2.0)))
            canvas = Image.composite(wall_dark_rgb, canvas, wall_shade.point(lambda v: int(v * 0.72)))
            w_ring = ImageChops.subtract(ext_union, ext_union.filter(ImageFilter.MinFilter(3)))
            canvas = Image.composite(dk_rgb, canvas, ImageChops.darker(w_ring, side_wall).point(lambda v: int(v * 0.80)))

            # 3. Top face with 25% SRTM hillshade + FULL 360° Chiseled Top Bevel (so NW edges ALSO gleam in 3D!)
            canvas = Image.composite(shaded_top, canvas, m)
            ramp_top = build_chiseled_ramp(m, bevel_w)
            hi_a, dk_a, mid_a = compute_bevel_light_masks(ramp_top, m, bevel_w)
            canvas = Image.composite(mid_rgb, canvas, mid_a.point(lambda v: int(v * 0.45)))
            canvas = Image.composite(hi_rgb, canvas, hi_a.point(lambda v: min(240, int(v * 0.92))))
            canvas = Image.composite(dk_rgb, canvas, dk_a.point(lambda v: min(210, int(v * 0.65))))
            outer_ring = ImageChops.subtract(m, m.filter(ImageFilter.MinFilter(3)))
            canvas = Image.composite(crease_dk_rgb, canvas, outer_ring.point(lambda v: int(v * 0.42)))

    im = canvas

    # Hex grid
    ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    vis_hexes = []
    for hid, h in sorted(hexes.items()):
        cx, cy = tr((h["x"], h["y"]))
        if -r_s * 1.5 <= cx <= cw + r_s * 1.5 and -r_s * 1.5 <= cy <= ch + r_s * 1.5:
            vis_hexes.append(h)
            od.polygon(base.hex_vertices(cx, cy, r_s), outline=(42, 30, 18, 125), width=max(1, int(2.0 * out_scale)))
    im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
    d = ImageDraw.Draw(im)

    # Winding highways
    w_halo = max(3, int(round(12.5 * out_scale)))
    w_case = max(2, int(round(9.6 * out_scale)))
    w_fill = max(1, int(round(5.4 * out_scale)))
    tr_sp = []
    for sp in highway_splines:
        pts = [tr(p) for p in sp]
        xs_p, ys_p = [p[0] for p in pts], [p[1] for p in pts]
        if max(xs_p) < -50 or min(xs_p) > cw + 50 or max(ys_p) < -50 or min(ys_p) > ch + 50:
            continue
        tr_sp.append(pts)
    for pts in tr_sp:
        d.line(pts, fill=base.HW_HALO, width=w_halo, joint="curve")
    for pts in tr_sp:
        d.line(pts, fill=base.HW_CASE, width=w_case, joint="curve")
    for pts in tr_sp:
        d.line(pts, fill=base.HW_FILL, width=w_fill, joint="curve")

    # Meandering rivers & bridges
    for riv in rivers:
        pts = [tr(p) for p in riv["coords"]]
        xs_r, ys_r = [p[0] for p in pts], [p[1] for p in pts]
        if not (max(xs_r) < -60 or min(xs_r) > cw + 60 or max(ys_r) < -60 or min(ys_r) > ch + 60):
            base.draw_tapered_river(d, pts, riv["is_major"], out_scale)
        for f in riv["ferries"]:
            mx, my = tr(f["mid"])
            if not (-30 <= mx <= cw + 30 and -30 <= my <= ch + 30):
                continue
            rtx, rty = f["river_tangent"]
            ux, uy = -rty, rtx
            nx, ny = rtx, rty
            is_brk = f["kind"] == "breakout"
            bw = (27 if is_brk else 23) * out_scale
            bh = (12.5 if is_brk else 10) * out_scale
            bpts = [
                (mx - ux * bw - nx * bh, my - uy * bw - ny * bh),
                (mx + ux * bw - nx * bh, my + uy * bw - ny * bh),
                (mx + ux * bw + nx * bh, my + uy * bw + ny * bh),
                (mx - ux * bw + nx * bh, my - uy * bw + ny * bh),
            ]
            d.polygon(bpts, fill=(238, 198, 102) if is_brk else base.BRIDGE_FILL)
            rc = base.RED if is_brk else base.BRIDGE_EDGE
            d.line([bpts[0], bpts[1]], fill=rc, width=max(1, int(2.8 * out_scale)))
            d.line([bpts[3], bpts[2]], fill=rc, width=max(1, int(2.8 * out_scale)))

    # Hex labels
    for h in vis_hexes:
        hid = h["id"]
        cx, cy = tr((h["x"], h["y"]))
        lv = h["level"]
        halo_c = (248, 244, 234)
        base.draw_halo_text(
            d, (cx, cy - 154 * out_scale), hid,
            base.f_num(max(8, int(20 * out_scale))), (38, 28, 18), halo=halo_c, r=2, anchor="mm",
        )
        if h["pass"]:
            if hid in pass_road_pose:
                px_a1, py_a1, ang = pass_road_pose[hid]
                px_s, py_s = tr((px_a1, py_a1))
                base.draw_pass_saddle_rotated(d, px_s, py_s, 20 * out_scale, ang, (124, 30, 18), max(2, int(4.0 * out_scale)))
            else:
                base.draw_pass_saddle_rotated(d, cx - 86 * out_scale, cy - 86 * out_scale, 18 * out_scale, -0.4, (124, 30, 18), max(2, int(3.8 * out_scale)))
        dr = max(1, int(3.5 * out_scale))
        d.ellipse([cx - dr, cy - dr, cx + dr, cy + dr], fill=(58, 44, 30))
        if h["name"]:
            base.draw_town_icon(d, cx, cy + 60 * out_scale, 12.5 * out_scale, is_walled_city=h["city"])
            m_nm = h["name"].split("(")[0]
            ncol = (132, 26, 18) if (h["pass"] or h["city"]) else (26, 18, 12)
            base.draw_halo_text(d, (cx, cy + 102 * out_scale), m_nm, base.f_song(max(9, int(28 * out_scale))), ncol, halo=halo_c, r=2, anchor="mm")
            base.draw_halo_text(d, (cx, cy + 142 * out_scale), f"L{lv}", base.f_hei(max(7, int(16 * out_scale))), (72, 52, 32), halo=halo_c, r=1, anchor="mm")
        else:
            base.draw_halo_text(d, (cx, cy + 142 * out_scale), f"L{lv}", base.f_hei(max(7, int(15 * out_scale))), (78, 58, 36), halo=halo_c, r=1, anchor="mm")
    return im


def main():
    (
        hexes, border_ghost_hexes, centers, lm, rivers,
        highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im,
    ) = base.build_world()

    # Representative slice: Cols 12..17, Rows 04..09 (瀘州/合江 L0 -> 土城/太平渡/茅台 L1-L2 -> 桐梓/婁山關/打鼓新場 L2-L3 -> 畢節/大定 L4!)
    xs = [hexes[f"{c:02d}{r:02d}"]["x"] for c in range(12, 18) for r in range(4, 10)]
    ys = [hexes[f"{c:02d}{r:02d}"]["y"] for c in range(12, 18) for r in range(4, 10)]
    crop_a1 = (min(xs) - base.R_PX * 0.95, min(ys) - base.DY_PX * 0.55, max(xs) + base.R_PX * 0.95, max(ys) + base.DY_PX * 0.55)

    specs = [
        ("A_chisel_organic", "方案 A｜同色系淺台地 ＋ 寬幅硬斜角浮雕邊（Chiseled Bevel）", "台地頂面不塗深色塊，純靠 360° 立體字斜切面（左上亮斜面／右下暗斜面＋稜線）疊出高差"),
        ("B_extrude_organic", "方案 B｜自然台地 ＋ 立體字厚度側牆（3D Extrusion ＋ 斜角）", "全周頂面立體斜角 ＋ 向右下延伸實體立體厚度側牆（高差越大斷崖側牆越厚）"),
        ("C_chisel_hex", "方案 C｜融合六角台地 ＋ 格邊硬斜角切邊（Hex-Tile 3D Bevel）", "同高度六角格融合為一塊立體板，在跨高度格邊做寬幅立體字硬斜角浮雕切面"),
    ]

    panels = []
    for mode, title, desc in specs:
        print("Rendering", mode)
        pim = render_style_panel(
            mode, hexes, border_ghost_hexes, centers, rivers,
            highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im,
            crop_a1, out_scale=0.52,
        )
        panels.append((pim, title, desc))

    pw, ph = panels[0][0].size
    gap = 28
    W = 36 * 2 + pw * 3 + gap * 2
    H = ph + 186
    out = Image.new("RGB", (W, H), (246, 242, 231))
    d = ImageDraw.Draw(out)
    d.rectangle([12, 12, W - 13, H - 13], outline=base.BORDER, width=3)
    base.draw_bold(d, (36, 44), "四渡赤水｜「立體字邊緣」三種高度表現方式對照樣張（皆疊加 25% SRTM 山影，淺色高可讀台地）", base.f_song(29), base.INK, anchor="lm")

    for idx, (pim, title, desc) in enumerate(panels):
        px = 36 + idx * (pw + gap)
        py = 128
        d.rectangle([px, 78, px + pw, 122], fill=(238, 230, 212), outline=base.BORDER, width=2)
        base.draw_bold(d, (px + 14, 93), title, base.f_song(20), base.RED if idx == 0 else base.INK, anchor="lm")
        d.text((px + 14, 112), desc, font=base.f_hei(13), fill=base.MUTED, anchor="lm")
        out.paste(pim, (px, py))
        d.rectangle([px, py, px + pw, py + ph], outline=base.BORDER, width=2)

    out_p = OUT_DIR / "原型對照_三種立體字邊緣高度表現.png"
    out.save(out_p, optimize=True)
    print(f"DONE: {out_p.name} ({W}x{H} px)")


if __name__ == "__main__":
    main()
