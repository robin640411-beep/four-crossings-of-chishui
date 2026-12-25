#!/usr/bin/env python3
"""Render 0%-Hillshade Clean 3D Extruded/Beveled Plateau Sample with Restrained Classic Wargame Hex Embellishments:
  1. 0% SRTM Hillshade + 2.5% Antique Paper Micro-Grain (eliminates busy radar wrinkles!)
  2. Functional & Atmospheric Sparse Hex Embellishments (strictly keeping hex centers 100% open for 25mm wooden sticks):
     - L0 Sichuan Basin: ultra-faint paddy-field cross-hatching in selected open lowland hexes (cues Basin Exposure +1)
     - L1–L3 Hills/Valleys: sparse, muted olive-sage miniature woods/bamboo clusters tucked near hex corners
     - L4 High Ridges: classic vintage cartographic mountain peak chevrons (cues KMT off-road slow / ambush +2)
     - L5–L7 Wumeng Highlands: subtle translucent vintage mountain-mist cloud wisps + high peak chevrons (cues Permanent Fog!)
  3. 1935 Provincial Borders (川 / 黔 / 滇 dashed-dot survey line + ultra-faint 7% calligraphy province watermarks)
"""
import math
import random
from PIL import Image, ImageChops, ImageDraw, ImageFilter

import prototype_clean_a1_and_campaigns as base
import cartographic_motifs as motifs

OUT_DIR = base.OUT_DIR

# Approximate 1935 Provincial Boundary Polylines (lon, lat) within theater:
# 1. Sichuan - Guizhou border (川黔省界)
# 2. Sichuan - Yunnan border (川滇省界)
# 3. Guizhou - Yunnan border (黔滇省界)
# 4. Guizhou - Hunan / Sichuan-Hunan border (黔湘 / 川湘省界)
PROVINCE_BORDERS_GEO = [
    # 川黔界: 赤水河中游 -> 松坎北 -> 道真北 -> 沿河北
    [(105.52, 27.78), (105.85, 27.95), (106.02, 28.48), (106.42, 28.68), (106.82, 28.72), (107.45, 29.05), (108.15, 29.08), (108.55, 28.82)],
    # 川滇界: 金沙江 -> 筠連南 -> 敘永南(鎮雄北) -> 畢節西北
    [(103.45, 27.72), (104.05, 28.05), (104.65, 27.92), (105.18, 27.85), (105.52, 27.78)],
    # 黔滇界: 鎮雄東(畢節西) -> 威寧東/西繞 -> 水城西(宣威東) -> 盤縣西 -> 興義西
    [(105.52, 27.78), (105.18, 27.42), (104.55, 27.25), (104.12, 27.15), (104.38, 26.55), (104.52, 25.95), (104.45, 25.15), (104.55, 24.65)],
    # 川湘 / 黔湘界: 酉陽南—秀山東—松桃東—銅仁東—芷江西
    [(108.55, 28.82), (109.18, 28.58), (109.42, 28.12), (109.35, 27.55), (109.18, 26.85), (109.25, 25.95)],
]

PROVINCE_WATERMARKS = [
    ("四　川", 105.05, 29.32),
    ("貴　州", 106.85, 26.92),
    ("雲　南", 103.35, 25.55),
    ("湖　南", 109.62, 27.35),
    ("西　康", 101.95, 28.45),
]


def add_subtle_paper_grain(rgb_im, amount=5):
    """Add ultra-subtle 2% antique cotton-map paper fiber warmth so flat colors don't look plastic."""
    w, h = rgb_im.size
    rng = random.Random(193505)
    div = 6 if w > 4500 else 3
    gw, gh = max(32, w // div), max(32, h // div)
    noise = Image.new("L", (gw, gh))
    noise.putdata([128 + rng.randint(-amount, amount) for _ in range(gw * gh)])
    noise_up = noise.resize((w, h), Image.Resampling.BILINEAR)
    pos = noise_up.point(lambda v: max(0, v - 128))
    neg = noise_up.point(lambda v: max(0, 128 - v))
    pos_rgb = Image.merge("RGB", (pos, pos, pos))
    neg_rgb = Image.merge("RGB", (neg, neg, neg))
    return ImageChops.subtract(ImageChops.add(rgb_im, pos_rgb), neg_rgb)


def render_clean_3d_terrain_no_hillshade(hexes, border_ghost_hexes, rivers, crop_box_a1, out_scale, srtm_lv_im, fractal_im):
    """0% SRTM hillshade! Pure, serene 8-level 3D Extruded Side-Walls + 360° Chiseled Top Bevels + subtle paper grain."""
    x0, y0, x1, y1 = crop_box_a1
    cw = int(round((x1 - x0) * out_scale))
    ch = int(round((y1 - y0) * out_scale))
    r_s = base.R_PX * out_scale

    # Compute smooth continuous scalar field i_hybrid at capped 2600px width (avoids O(N*k^2) MinFilter(67) stall!)
    # then bicubic-upsample to full 300 DPI (9933x7016) before razor-sharp binary contour & 3D wall extraction!
    f_ratio = min(1.0, 2600.0 / float(max(1, cw)))
    fw = max(32, int(round(cw * f_ratio)))
    fh = max(32, int(round(ch * f_ratio)))
    f_scale = out_scale * f_ratio
    r_f = base.R_PX * f_scale

    def tr_f_hyb(pt):
        return ((pt[0] - x0) * f_scale, (pt[1] - y0) * f_scale)

    all_terrain_hexes = list(hexes.values()) + list(border_ghost_hexes)
    pad_hexes = [
        h for h in all_terrain_hexes
        if (x0 - base.R_PX * 2.5 <= h["x"] <= x1 + base.R_PX * 2.5 and y0 - base.DY_PX * 2.3 <= h["y"] <= y1 + base.DY_PX * 2.3)
    ]

    hex_raw = Image.new("L", (fw, fh), 0)
    hd = ImageDraw.Draw(hex_raw)
    w_center = Image.new("L", (fw, fh), 0)
    wd = ImageDraw.Draw(w_center)
    rad_lock = r_f * 0.44

    for h in pad_hexes:
        cx, cy = tr_f_hyb((h["x"], h["y"]))
        hd.polygon(base.hex_vertices(cx, cy, r_f + 0.8), fill=h["level"] * 32)
        wd.ellipse([cx - rad_lock, cy - rad_lock, cx + rad_lock, cy + rad_lock], fill=255)

    hex_macro = hex_raw.filter(ImageFilter.GaussianBlur(radius=max(2.5, r_f * 0.45)))
    w_center_soft = w_center.filter(ImageFilter.GaussianBlur(radius=max(1.5, r_f * 0.15)))
    i_base = Image.composite(hex_raw, hex_macro, w_center_soft)

    q_w, q_h = max(16, fw // 4), max(16, fh // 4)
    hex_q = hex_raw.resize((q_w, q_h), Image.Resampling.NEAREST)
    k_sz = max(3, int(round(r_f * 0.28)) | 1)
    if k_sz % 2 == 0:
        k_sz += 1
    i_lo = hex_q.filter(ImageFilter.MinFilter(size=k_sz)).resize((fw, fh), Image.Resampling.BILINEAR)
    i_hi = hex_q.filter(ImageFilter.MaxFilter(size=k_sz)).resize((fw, fh), Image.Resampling.BILINEAR)

    sx0 = x0 / base.W_A1 * srtm_lv_im.width
    sy0 = y0 / base.H_A1 * srtm_lv_im.height
    sx1 = x1 / base.W_A1 * srtm_lv_im.width
    sy1 = y1 / base.H_A1 * srtm_lv_im.height
    i_srtm = srtm_lv_im.crop((sx0, sy0, sx1, sy1)).resize((fw, fh), Image.Resampling.BICUBIC)
    i_frac = fractal_im.crop((sx0, sy0, sx1, sy1)).resize((fw, fh), Image.Resampling.BICUBIC)

    riv_notch = Image.new("L", (fw, fh), 0)
    rd = ImageDraw.Draw(riv_notch)
    for riv in rivers:
        rpts = [tr_f_hyb(p) for p in riv["coords"]]
        if len(rpts) >= 2:
            rd.line(rpts, fill=14 if riv["is_major"] else 10, width=max(3, int(r_f * 0.24)))
    riv_notch = riv_notch.filter(ImageFilter.GaussianBlur(radius=max(1.5, r_f * 0.10)))

    srtm_push = ImageChops.subtract(i_srtm, i_base).point(lambda v: min(16, int(round(v * 0.70))))
    srtm_pull = ImageChops.subtract(i_base, i_srtm).point(lambda v: min(16, int(round(v * 0.70))))
    frac_push = i_frac.point(lambda v: max(0, int(round((v - 128) * 0.11))))
    frac_pull = i_frac.point(lambda v: max(0, int(round((128 - v) * 0.11))))

    tot_push = ImageChops.add(srtm_push, frac_push).point(lambda v: min(24, v))
    tot_pull = ImageChops.add(ImageChops.add(srtm_pull, frac_pull), riv_notch).point(lambda v: min(24, v))

    m_edge = w_center_soft.point(lambda v: 255 - v)
    i_warped = ImageChops.subtract(
        ImageChops.add(i_base, ImageChops.multiply(tot_push, m_edge)),
        ImageChops.multiply(tot_pull, m_edge),
    )
    i_clamped = ImageChops.lighter(i_lo, ImageChops.darker(i_hi, i_warped))
    i_hybrid = Image.composite(hex_raw, i_clamped, w_center_soft)
    i_hybrid = i_hybrid.filter(ImageFilter.GaussianBlur(radius=max(1.6, r_f * 0.052)))
    if (fw, fh) != (cw, ch):
        i_hybrid = i_hybrid.resize((cw, ch), Image.Resampling.BICUBIC)

    # Pure clean Level 0 canvas (ZERO hillshade!)
    canvas = Image.new("RGB", (cw, ch), base.LEVEL_COLORS[0])

    ext_depth = max(3, int(round(14.0 * out_scale)))
    bevel_w = max(3, int(round(13.5 * out_scale)))
    sh_off = max(2, int(round(7.0 * out_scale)))
    sh_blur = max(1.6, 6.8 * out_scale)
    shadow_rgb = Image.new("RGB", (cw, ch), (24, 14, 6))

    prev_mask = None
    for lv in range(1, 8):
        thresh = lv * 32 - 16
        raw_mask = i_hybrid.point(lambda v, t=thresh: 255 if v >= t else 0)
        m = base.clean_subhex_specks(raw_mask, r_s)
        if prev_mask is not None:
            m = ImageChops.darker(m, prev_mask)
        prev_mask = m
        if m.getbbox() is None:
            continue

        top_c = base.LEVEL_COLORS[lv]
        wall_east_c = base._scale_rgb(top_c, 0.58)
        wall_south_c = base._scale_rgb(top_c, 0.41)
        wall_toe_c = base._scale_rgb(top_c, 0.27)
        bevel_hi_c = base._lerp_rgb(top_c, (255, 253, 242), 0.72 if lv <= 4 else 0.58)
        bevel_mid_c = base._scale_rgb(top_c, 0.82)
        bevel_dk_c = base._scale_rgb(top_c, 0.54)

        ext_union = m
        for s in range(1, ext_depth + 1):
            ext_union = ImageChops.lighter(ext_union, ImageChops.offset(m, s, s))
        side_wall = ImageChops.subtract(ext_union, m)

        # 1. Ground shadow
        sh_out = ImageChops.subtract(ImageChops.offset(ext_union, sh_off, sh_off), ext_union)
        sh_a = sh_out.filter(ImageFilter.GaussianBlur(radius=sh_blur)).point(lambda v: int(v * 0.34))
        canvas = Image.composite(shadow_rgb, canvas, sh_a)

        # 2. Solid 3D extruded cliff side-wall
        canvas = Image.composite(Image.new("RGB", (cw, ch), wall_east_c), canvas, side_wall)
        s_exposed = ImageChops.subtract(ImageChops.offset(m, max(1, ext_depth // 5), max(2, ext_depth // 2)), m)
        wall_s_mask = ImageChops.darker(side_wall, s_exposed.filter(ImageFilter.GaussianBlur(radius=max(1.0, 2.2 * out_scale))))
        canvas = Image.composite(Image.new("RGB", (cw, ch), wall_south_c), canvas, wall_s_mask.point(lambda v: int(v * 0.78)))

        toe_ring = ImageChops.subtract(ext_union, ext_union.filter(ImageFilter.MinFilter(3)))
        lip_ring = ImageChops.subtract(ImageChops.offset(m, 1, 1), m)
        wall_creases = ImageChops.darker(side_wall, ImageChops.lighter(toe_ring, lip_ring))
        canvas = Image.composite(Image.new("RGB", (cw, ch), wall_toe_c), canvas, wall_creases.point(lambda v: int(v * 0.82)))

        # 3. Smooth, clean, hillshade-free plateau top!
        canvas = Image.composite(Image.new("RGB", (cw, ch), top_c), canvas, m)

        # 4. Crisp 360° Chiseled Top Bevel
        ramp = base.build_chiseled_ramp(m, bevel_w)
        hi_a, dk_a, mid_a = base.compute_bevel_light_masks_fast(ramp, m, bevel_w)
        canvas = Image.composite(Image.new("RGB", (cw, ch), bevel_mid_c), canvas, mid_a.point(lambda v: int(v * 0.48)))
        canvas = Image.composite(Image.new("RGB", (cw, ch), bevel_hi_c), canvas, hi_a.point(lambda v: min(238, int(v * 0.86))))
        canvas = Image.composite(Image.new("RGB", (cw, ch), bevel_dk_c), canvas, dk_a.point(lambda v: min(215, int(v * 0.65))))

        if out_scale >= 0.35:
            inner_top = ramp.point(lambda v: 255 if v >= 240 else 0)
            inner_ring = ImageChops.subtract(inner_top.filter(ImageFilter.MaxFilter(3)), inner_top)
            canvas = Image.composite(
                Image.new("RGB", (cw, ch), base._lerp_rgb(bevel_hi_c, (255, 255, 250), 0.5)),
                canvas, ImageChops.darker(inner_ring, hi_a).point(lambda v: int(v * 0.52)),
            )
        rim_ring = ImageChops.subtract(m, m.filter(ImageFilter.MinFilter(3)))
        canvas = Image.composite(Image.new("RGB", (cw, ch), wall_south_c), canvas, ImageChops.darker(rim_ring, dk_a).point(lambda v: int(v * 0.62)))

    return add_subtle_paper_grain(canvas, amount=4)


def draw_hex_embellishments(im, vis_hexes, avoid_pts_screen, tr, out_scale):
    """Tasteful, collision-free hand-illustrated cartographic embellishments:
      - L0 Sichuan Basin: subtle paddy-field cross-hatching in selected open lowland hexes
      - L1–L3 Hills & Valleys: 4x-supersampled miniature broadleaf & pine/fir forest groves
      - L4 High Ridges: 4x-supersampled pen-and-ink hachured mountain massifs
      - L5–L7 Wumeng Highlands: 4x-supersampled alpine mountain massifs veiled in soft valley mist
    Strictly keeps hex centers open for 25mm wooden sticks and avoids roads, rivers, bridges & icons!"""
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    min_clear = 34.0 * out_scale

    def slot_clearance(px, py):
        if not avoid_pts_screen:
            return 999.0
        # Fast coarse bounding check
        best = 999.0
        r_chk = 95.0 * out_scale
        for ax, ay in avoid_pts_screen:
            if abs(px - ax) < r_chk and abs(py - ay) < r_chk:
                d = math.hypot(px - ax, py - ay)
                if d < best:
                    best = d
        return best

    for h in vis_hexes:
        hid = h["id"]
        cx, cy = tr((h["x"], h["y"]))
        lv = h["level"]
        rng = random.Random(base.stable_seed("emb_v2:" + hid))

        # Candidate peripheral slots (keeps center & top hex-ID & bottom town-label completely clear!)
        if h["name"]:
            cand_offsets = [(-94, -56), (94, -56), (-102, -8), (102, -8)]
        else:
            cand_offsets = [(-88, -54), (88, -52), (-90, 46), (90, 44), (0, -72)]
        rng.shuffle(cand_offsets)

        scored_slots = []
        for ox_s, oy_s in cand_offsets:
            if h["air"] and ox_s > 40 and oy_s < -20:
                continue
            if h["pass"] and ox_s < -40 and oy_s < -20:
                continue
            px = cx + (ox_s + rng.randint(-8, 8)) * out_scale
            py = cy + (oy_s + rng.randint(-6, 6)) * out_scale
            clr = slot_clearance(px, py)
            if clr >= min_clear:
                scored_slots.append((clr, px, py))
        scored_slots.sort(reverse=True)

        # 1. L0 Sichuan Basin: subtle paddy-field / cultivated plain hatching in ~55% of unnamed open basin hexes
        if lv == 0 and not h["name"] and scored_slots and rng.random() < 0.56:
            _, ox, oy = scored_slots[0]
            ang = math.radians(rng.choice([-22, 18, 35]))
            ca, sa = math.cos(ang), math.sin(ang)
            span = 32 * out_scale
            step = 10.0 * out_scale
            col_p = (122, 138, 100, 66)
            for k in range(-2, 3):
                off = k * step
                p1 = (ox - span * ca - off * sa, oy - span * sa + off * ca)
                p2 = (ox + span * ca - off * sa, oy + span * sa + off * ca)
                od.line([p1, p2], fill=col_p, width=max(1, int(1.4 * out_scale)))
            for k in (-1, 1):
                off = k * step * 1.3
                p1 = (ox - off * ca - span * 0.8 * sa, oy - off * sa + span * 0.8 * ca)
                p2 = (ox - off * ca + span * 0.8 * sa, oy - off * sa - span * 0.8 * ca)
                od.line([p1, p2], fill=col_p, width=max(1, int(1.3 * out_scale)))

        # 2. L1–L3 Hills & Forested Valleys: hand-illustrated miniature broadleaf & pine/fir forest groves
        elif lv in (1, 2, 3) and scored_slots and rng.random() < (0.48 if h["name"] else 0.72):
            n_groves = 1 if (h["name"] or len(scored_slots) < 2 or rng.random() < 0.58) else 2
            chosen = [scored_slots[0]]
            if n_groves == 2:
                for cand in scored_slots[1:]:
                    if math.hypot(cand[1] - chosen[0][1], cand[2] - chosen[0][2]) > 120 * out_scale:
                        chosen.append(cand)
                        break
            for g_i, (_, gx, gy) in enumerate(chosen):
                v_idx = (h["col"] * 7 + h["row"] * 13 + g_i * 3) % 12
                stamp = motifs.get_forest_grove_stamp(
                    v_idx, high_hill=(lv >= 2), target_w_px=152 * out_scale,
                )
                px0 = int(round(gx - stamp.width * 0.5))
                py0 = int(round(gy - stamp.height * 0.62))
                if 0 <= px0 and 0 <= py0 and px0 + stamp.width <= ov.width and py0 + stamp.height <= ov.height:
                    ov.alpha_composite(stamp, (px0, py0))

        # 3. L4–L7 High Mountains & Misty Wumeng Alpine Peaks: hand-illustrated hachured mountain massifs!
        elif lv >= 4 and scored_slots and (not h["name"] or rng.random() < 0.75):
            is_alp = lv >= 5
            n_mtns = 1 if (h["name"] or len(scored_slots) < 2 or rng.random() < 0.52) else 2
            chosen = [scored_slots[0]]
            if n_mtns == 2:
                for cand in scored_slots[1:]:
                    if math.hypot(cand[1] - chosen[0][1], cand[2] - chosen[0][2]) > 130 * out_scale:
                        chosen.append(cand)
                        break
            for m_i, (_, mx, my) in enumerate(chosen):
                v_idx = (h["col"] * 11 + h["row"] * 5 + m_i * 7) % 12
                w_mtn = (204 if is_alp else 184) * out_scale
                stamp = motifs.get_mountain_massif_stamp(
                    v_idx, is_alpine=is_alp, target_w_px=w_mtn, dark_bg=(lv >= 5),
                )
                px0 = int(round(mx - stamp.width * 0.5))
                py0 = int(round(my - stamp.height * 0.58))
                if 0 <= px0 and 0 <= py0 and px0 + stamp.width <= ov.width and py0 + stamp.height <= ov.height:
                    ov.alpha_composite(stamp, (px0, py0))

    return Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")


def draw_provincial_borders_and_watermarks(im, tr, out_scale):
    """Draw delicate 1935 Republican-era provincial borders (— · —) & ultra-faint 7% calligraphy province watermarks."""
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)

    # Ultra-faint classical Songti province watermarks
    for p_txt, lo, la in PROVINCE_WATERMARKS:
        px, py = tr(base.ll_to_xy(lo, la))
        if -200 <= px <= im.width + 200 and -200 <= py <= im.height + 200:
            od.text((px, py), p_txt, font=base.f_song(max(24, int(138 * out_scale))), fill=(72, 52, 34, 24), anchor="mm")

    # Delicate dash-dot provincial boundary lines
    for poly_ll in PROVINCE_BORDERS_GEO:
        pts_a1 = [base.ll_to_xy(lo, la) for lo, la in poly_ll]
        sp = base.catmull_rom_chain(pts_a1, samples_per_seg=16)
        pts = [tr(p) for p in sp]
        # Walk along arc length drawing dash (18*s), gap (8*s), dot (3*s), gap (8*s)
        dash_l, gap_l, dot_l = 16.0 * out_scale, 7.5 * out_scale, 3.0 * out_scale
        cycle = dash_l + gap_l + dot_l + gap_l
        acc = 0.0
        for i in range(len(pts) - 1):
            x1, y1 = pts[i]
            x2, y2 = pts[i + 1]
            seg = math.hypot(x2 - x1, y2 - y1)
            if seg < 0.5:
                continue
            phase = acc % cycle
            if phase < dash_l:
                od.line([(x1, y1), (x2, y2)], fill=(86, 58, 38, 128), width=max(1, int(2.4 * out_scale)))
            elif dash_l + gap_l <= phase <= dash_l + gap_l + dot_l:
                r_d = max(1.0, 1.5 * out_scale)
                od.ellipse([x1 - r_d, y1 - r_d, x1 + r_d, y1 + r_d], fill=(86, 58, 38, 138))
            acc += seg

    return Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")


def main():
    (
        hexes, border_ghost_hexes, centers, lm, rivers,
        highway_splines, pass_road_pose, sh_im, srtm_lv_im, fractal_im,
    ) = base.build_world()

    xs = [hexes[f"{c:02d}{r:02d}"]["x"] for c in range(9, 20) for r in range(3, 11)]
    ys = [hexes[f"{c:02d}{r:02d}"]["y"] for c in range(9, 20) for r in range(3, 11)]
    crop_a1 = (min(xs) - base.R_PX * 1.15, min(ys) - base.DY_PX * 0.62, max(xs) + base.R_PX * 1.15, max(ys) + base.DY_PX * 0.62)
    out_scale = 0.65
    x0, y0, x1, y1 = crop_a1
    cw = int(round((x1 - x0) * out_scale))
    ch = int(round((y1 - y0) * out_scale))
    r_s = base.R_PX * out_scale

    def tr(pt):
        return ((pt[0] - x0) * out_scale, (pt[1] - y0) * out_scale)

    # 1. Clean 0%-hillshade 3D extruded/beveled terrain + subtle paper grain
    im = render_clean_3d_terrain_no_hillshade(hexes, border_ghost_hexes, rivers, crop_a1, out_scale, srtm_lv_im, fractal_im)

    # 2. Hex grid
    ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    vis_hexes = []
    for hid, h in sorted(hexes.items()):
        cx, cy = tr((h["x"], h["y"]))
        if -r_s * 1.5 <= cx <= cw + r_s * 1.5 and -r_s * 1.5 <= cy <= ch + r_s * 1.5:
            vis_hexes.append(h)
            od.polygon(base.hex_vertices(cx, cy, r_s), outline=(38, 28, 18, 118), width=max(1, int(2.0 * out_scale)))
    im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")

    # 3. Build screen-space avoidance sample points along rivers & highways so trees/peaks never sit on roads or water!
    avoid_pts = []
    for sp in highway_splines:
        for p in sp[::3]:
            q = tr(p)
            if -50 <= q[0] <= cw + 50 and -50 <= q[1] <= ch + 50:
                avoid_pts.append(q)
    for riv in rivers:
        for p in riv["coords"][::3]:
            q = tr(p)
            if -50 <= q[0] <= cw + 50 and -50 <= q[1] <= ch + 50:
                avoid_pts.append(q)

    # Provincial borders & ultra-faint watermarks + collision-free hand-illustrated trees & mountain peaks!
    im = draw_provincial_borders_and_watermarks(im, tr, out_scale)
    im = draw_hex_embellishments(im, vis_hexes, avoid_pts, tr, out_scale)
    d = ImageDraw.Draw(im)

    # 4. Winding 1935 highways
    w_halo = max(4, int(round(13.2 * out_scale)))
    w_case = max(3, int(round(10.2 * out_scale)))
    w_fill = max(2, int(round(5.6 * out_scale)))
    tr_splines = []
    for sp in highway_splines:
        pts = [tr(p) for p in sp]
        xs_p, ys_p = [p[0] for p in pts], [p[1] for p in pts]
        if max(xs_p) < -60 or min(xs_p) > cw + 60 or max(ys_p) < -60 or min(ys_p) > ch + 60:
            continue
        tr_splines.append(pts)
    for pts in tr_splines:
        d.line(pts, fill=base.HW_HALO, width=w_halo, joint="curve")
    for pts in tr_splines:
        d.line(pts, fill=base.HW_CASE, width=w_case, joint="curve")
    for pts in tr_splines:
        d.line(pts, fill=base.HW_FILL, width=w_fill, joint="curve")

    # 5. Meandering rivers & bridges
    pills = []
    for riv in rivers:
        pts = [tr(p) for p in riv["coords"]]
        xs_r, ys_r = [p[0] for p in pts], [p[1] for p in pts]
        if not (max(xs_r) < -80 or min(xs_r) > cw + 80 or max(ys_r) < -80 or min(ys_r) > ch + 80):
            base.draw_tapered_river(d, pts, riv["is_major"], out_scale)
        for f in riv["ferries"]:
            mx, my = tr(f["mid"])
            if not (-40 <= mx <= cw + 40 and -40 <= my <= ch + 40):
                continue
            rtx, rty = f["river_tangent"]
            ux, uy = -rty, rtx
            nx, ny = rtx, rty
            is_brk = f["kind"] == "breakout"
            bw = (28 if is_brk else 23.5) * out_scale
            bh = (13 if is_brk else 10.5) * out_scale
            bpts = [
                (mx - ux * bw - nx * bh, my - uy * bw - ny * bh),
                (mx + ux * bw - nx * bh, my + uy * bw - ny * bh),
                (mx + ux * bw + nx * bh, my + uy * bw + ny * bh),
                (mx - ux * bw + nx * bh, my - uy * bw + ny * bh),
            ]
            d.polygon(bpts, fill=(238, 198, 102) if is_brk else base.BRIDGE_FILL)
            rc = base.RED if is_brk else base.BRIDGE_EDGE
            d.line([bpts[0], bpts[1]], fill=rc, width=max(1, int(3.0 * out_scale)))
            d.line([bpts[3], bpts[2]], fill=rc, width=max(1, int(3.0 * out_scale)))
            if is_brk:
                d.text((mx, my + 1), "★", font=base.f_hei(max(8, int(16 * out_scale))), fill=base.RED, anchor="mm")
            pills.append((mx + nx * 48 * out_scale, my + ny * 48 * out_scale, f["name"], is_brk))

    # 6. Labels & icons
    for h in vis_hexes:
        hid = h["id"]
        cx, cy = tr((h["x"], h["y"]))
        lv = h["level"]
        halo_c = (246, 241, 228) if lv < 5 else (242, 234, 216)
        base.draw_halo_text(
            d, (cx, cy - 156 * out_scale), hid,
            base.f_num(max(8, int(21 * out_scale))), (36, 28, 20), halo=halo_c, r=2, anchor="mm",
        )
        if h["air"]:
            acx, acy = cx + 112 * out_scale, cy - 108 * out_scale
            ar = 22 * out_scale
            d.ellipse([acx - ar, acy - ar, acx + ar, acy + ar], fill=base.BLUE, outline=(250, 246, 236), width=2)
            d.line([(acx - ar * 0.55, acy), (acx + ar * 0.55, acy)], fill=(250, 246, 236), width=2)
            d.line([(acx, acy - ar * 0.55), (acx, acy + ar * 0.55)], fill=(250, 246, 236), width=2)
        if h["pass"]:
            if hid in pass_road_pose:
                px_a1, py_a1, ang = pass_road_pose[hid]
                px_s, py_s = tr((px_a1, py_a1))
                base.draw_pass_saddle_rotated(d, px_s, py_s, 21 * out_scale, ang, (124, 30, 18), 3)
            else:
                ang_off = math.radians(-28 if (h["col"] + h["row"]) % 2 == 0 else 24)
                base.draw_pass_saddle_rotated(d, cx - 88 * out_scale, cy - 88 * out_scale, 19 * out_scale, ang_off, (124, 30, 18), 3)

        dr = 2
        d.ellipse([cx - dr, cy - dr, cx + dr, cy + dr], fill=(58, 44, 30))

        if h["name"]:
            base.draw_town_icon(d, cx, cy + 62 * out_scale, 13 * out_scale, is_walled_city=h["city"])
            ncol = (132, 26, 18) if (h["pass"] or h["city"]) else (26, 18, 12)
            if "(" in h["name"] and h["name"].endswith(")"):
                m_nm, s_nm = h["name"][:-1].split("(", 1)
                base.draw_halo_text(d, (cx, cy + 100 * out_scale), m_nm, base.f_song(int(30 * out_scale)), ncol, halo=halo_c, r=2, anchor="mm")
                base.draw_halo_text(d, (cx, cy + 132 * out_scale), f"（{s_nm}）", base.f_hei(int(18 * out_scale)), (96, 42, 24), halo=halo_c, r=1, anchor="mm")
                base.draw_halo_text(d, (cx, cy + 162 * out_scale), f"L{lv} / {h['elev']}m", base.f_hei(int(16 * out_scale)), (54, 38, 22), halo=halo_c, r=1, anchor="mm")
            else:
                nsz = (34 if h["city"] else 28) * out_scale
                base.draw_halo_text(d, (cx, cy + 108 * out_scale), h["name"], base.f_song(int(nsz)), ncol, halo=halo_c, r=2, anchor="mm")
                base.draw_halo_text(d, (cx, cy + 150 * out_scale), f"L{lv} / {h['elev']}m", base.f_hei(int(17 * out_scale)), (54, 38, 22), halo=halo_c, r=1, anchor="mm")
        else:
            prefix = "▲" if lv >= 3 else ""
            base.draw_halo_text(d, (cx, cy + 146 * out_scale), f"{prefix}L{lv}({h['elev']}m)", base.f_hei(int(16 * out_scale)), (52, 36, 20), halo=halo_c, r=1, anchor="mm")

    for lx, ly, fn, is_brk in pills:
        fsz = int(17 * out_scale)
        fw = int(d.textlength(fn, font=base.f_hei(fsz))) + int(14 * out_scale)
        fh = int(13 * out_scale)
        d.rounded_rectangle([lx - fw // 2, ly - fh, lx + fw // 2, ly + fh], radius=4, fill=(250, 246, 235), outline=base.RED if is_brk else base.BRIDGE_EDGE, width=1)
        d.text((lx, ly), fn, font=base.f_hei(fsz), fill=base.RED if is_brk else (74, 42, 18), anchor="mm")

    # Frame
    W, H = cw + 72, ch + 136
    out = Image.new("RGB", (W, H), (246, 242, 231))
    od2 = ImageDraw.Draw(out)
    od2.rectangle([16, 16, W - 17, H - 17], outline=base.BORDER, width=4)
    base.draw_bold(od2, (36, 48), "四渡赤水｜無山影清爽版 ＋ 五類古典戰棋格子點綴示範（格中央 100% 留空放 25mm 木條）", base.f_song(29), base.INK, anchor="lm")
    out.paste(im, (36, 82))
    od2.rectangle([36, 82, 36 + cw, 82 + ch], outline=base.BORDER, width=3)
    od2.text(
        (36, 82 + ch + 26),
        "示範點綴：① 宣紙微肌理　② 0級盆地極淡田疇紋　③ 1–3級精細手繪闊葉與松杉林簇　④ 4級手繪順坡暈滃山峰　⑤ 5級以上烏蒙雲霧連峰　⑥ 1935川黔滇省界細虛線與省名浮水印",
        font=base.f_hei(17), fill=base.MUTED, anchor="lm",
    )
    out_p = OUT_DIR / "原型測試_無山影_立體邊緣與格子點綴樣張.png"
    out.save(out_p, optimize=True)
    print(f"DONE REGIONAL: {out_p.name} ({W}x{H} px)")

    # Also render Clean Full Landscape A1 Preview (0% hillshade + pale green L0 + hand-illustrated trees & peaks!)
    sf_full = 2600.0 / base.W_A1
    fw = int(round(base.W_A1 * sf_full))
    fh_im = int(round(base.H_A1 * sf_full))
    r_sf = base.R_PX * sf_full

    def tr_f(pt):
        return (pt[0] * sf_full, pt[1] * sf_full)

    full_im = render_clean_3d_terrain_no_hillshade(
        hexes, border_ghost_hexes, rivers, (0, 0, base.W_A1, base.H_A1), sf_full, srtm_lv_im, fractal_im,
    )
    ov_f = Image.new("RGBA", (fw, fh_im), (0, 0, 0, 0))
    od_f = ImageDraw.Draw(ov_f)
    for hid, h in sorted(hexes.items()):
        cx, cy = tr_f((h["x"], h["y"]))
        od_f.polygon(base.hex_vertices(cx, cy, r_sf), outline=(38, 28, 18, 118), width=1)
    full_im = Image.alpha_composite(full_im.convert("RGBA"), ov_f).convert("RGB")

    avoid_f = [tr_f(p) for sp in highway_splines for p in sp[::4]] + [tr_f(p) for r in rivers for p in r["coords"][::4]]
    full_im = draw_provincial_borders_and_watermarks(full_im, tr_f, sf_full)
    full_im = draw_hex_embellishments(full_im, list(hexes.values()), avoid_f, tr_f, sf_full)
    df = ImageDraw.Draw(full_im)

    for sp in highway_splines:
        pts = [tr_f(p) for p in sp]
        df.line(pts, fill=base.HW_HALO, width=4, joint="curve")
    for sp in highway_splines:
        pts = [tr_f(p) for p in sp]
        df.line(pts, fill=base.HW_CASE, width=3, joint="curve")
    for sp in highway_splines:
        pts = [tr_f(p) for p in sp]
        df.line(pts, fill=base.HW_FILL, width=2, joint="curve")

    for riv in rivers:
        base.draw_tapered_river(df, [tr_f(p) for p in riv["coords"]], riv["is_major"], sf_full)
        for f in riv["ferries"]:
            mx, my = tr_f(f["mid"])
            rtx, rty = f["river_tangent"]
            ux, uy = -rty, rtx
            nx, ny = rtx, rty
            is_brk = f["kind"] == "breakout"
            bw, bh = (28 if is_brk else 23.5) * sf_full, (13 if is_brk else 10.5) * sf_full
            bpts = [
                (mx - ux * bw - nx * bh, my - uy * bw - ny * bh),
                (mx + ux * bw - nx * bh, my + uy * bw - ny * bh),
                (mx + ux * bw + nx * bh, my + uy * bw + ny * bh),
                (mx - ux * bw + nx * bh, my - uy * bw + ny * bh),
            ]
            df.polygon(bpts, fill=(238, 198, 102) if is_brk else base.BRIDGE_FILL)
            rc = base.RED if is_brk else base.BRIDGE_EDGE
            df.line([bpts[0], bpts[1]], fill=rc, width=1)
            df.line([bpts[3], bpts[2]], fill=rc, width=1)

    for h in hexes.values():
        hid = h["id"]
        cx, cy = tr_f((h["x"], h["y"]))
        halo_c = (246, 241, 228)
        if h["air"]:
            acx, acy = cx + 112 * sf_full, cy - 108 * sf_full
            ar = max(4, 22 * sf_full)
            df.ellipse([acx - ar, acy - ar, acx + ar, acy + ar], fill=base.BLUE, outline=(250, 246, 236), width=1)
            df.line([(acx - ar * 0.55, acy), (acx + ar * 0.55, acy)], fill=(250, 246, 236), width=1)
            df.line([(acx, acy - ar * 0.55), (acx, acy + ar * 0.55)], fill=(250, 246, 236), width=1)
        if h["pass"]:
            if hid in pass_road_pose:
                px_a1, py_a1, ang = pass_road_pose[hid]
                px_s, py_s = tr_f((px_a1, py_a1))
                base.draw_pass_saddle_rotated(df, px_s, py_s, 21 * sf_full, ang, (124, 30, 18), 2)
            else:
                ang_off = math.radians(-28 if (h["col"] + h["row"]) % 2 == 0 else 24)
                base.draw_pass_saddle_rotated(df, cx - 88 * sf_full, cy - 88 * sf_full, 19 * sf_full, ang_off, (124, 30, 18), 2)
        df.ellipse([cx - 1, cy - 1, cx + 1, cy + 1], fill=(58, 44, 30))
        if h["name"]:
            base.draw_town_icon(df, cx, cy + 58 * sf_full, 13 * sf_full, is_walled_city=h["city"])
            m_nm = h["name"].split("(")[0]
            ncol = (132, 26, 18) if (h["pass"] or h["city"]) else (26, 18, 12)
            nsz = max(9, int((34 if h["city"] else 28) * sf_full))
            base.draw_halo_text(df, (cx, cy + 105 * sf_full), m_nm, base.f_song(nsz), ncol, halo=halo_c, r=1, anchor="mm")

    def s_f(v):
        return int(round(v * sf_full))

    mx0, my0, mx1, my1 = s_f(base.MAP_BOX[0]), s_f(base.MAP_BOX[1]), s_f(base.MAP_BOX[2]), s_f(base.MAP_BOX[3])
    df.rectangle([0, 0, fw, my0], fill=(246, 242, 231))
    df.rectangle([0, my1, fw, fh_im], fill=(246, 242, 231))
    df.rectangle([0, 0, mx0, fh_im], fill=(246, 242, 231))
    df.rectangle([mx1, 0, fw, fh_im], fill=(246, 242, 231))
    df.rectangle([10, 10, fw - 11, fh_im - 11], outline=base.BORDER, width=3)
    df.rectangle([15, 15, fw - 16, fh_im - 16], outline=(122, 101, 77), width=1)
    df.rectangle([mx0, my0, mx1, my1], outline=base.BORDER, width=3)
    for c in range(1, base.COLS + 1):
        cx = int(round(hexes[f"{c:02d}01"]["x"] * sf_full))
        df.text((cx, (16 + my0) // 2), f"{c:02d}", font=base.f_num(13), fill=base.INK, anchor="mm")
        df.text((cx, (my1 + fh_im - 16) // 2), f"{c:02d}", font=base.f_num(13), fill=base.INK, anchor="mm")
    for r in range(1, base.ROWS + 1):
        ry = int(round(hexes[f"01{r:02d}"]["y"] * sf_full))
        df.text(((16 + mx0) // 2, ry), f"{r:02d}", font=base.f_num(13), fill=base.INK, anchor="mm")
        df.text(((mx1 + fw - 16) // 2, ry), f"{r:02d}", font=base.f_num(13), fill=base.INK, anchor="mm")

    cx0, cy0, cx1, cy1 = mx1 - 476, my1 - 116, mx1 - 14, my1 - 14
    df.rectangle([cx0, cy0, cx1, cy1], fill=(250, 247, 238), outline=base.BORDER, width=2)
    df.rectangle([cx0 + 4, cy0 + 4, cx1 - 4, cy1 - 4], outline=(158, 136, 108), width=1)
    base.draw_bold(df, (cx0 + 18, cy0 + 26), "四渡赤水｜川黔滇湘戰略地形全圖", base.f_song(22), base.INK, anchor="lm")
    df.text((cx0 + 18, cy0 + 54), "橫式 A1（841×594 mm）｜25×15 = 375 格｜35.0mm 格適配 25mm 木條", font=base.f_hei(13), fill=base.MUTED, anchor="lm")
    bx = cx0 + 18
    for lv, _, rgb, _, _ in base.LEVEL_SPECS:
        df.rectangle([bx, cy0 + 72, bx + 50, cy0 + 92], fill=rgb, outline=(89, 71, 52), width=1)
        fg = (250, 246, 234) if lv >= 5 else base.INK
        df.text((bx + 25, cy0 + 82), f"{lv}級", font=base.f_hei(11), fill=fg, anchor="mm")
        bx += 52

    p2 = OUT_DIR / "原型測試_橫式A1純淨全圖_無框線版.png"
    full_im.save(p2, optimize=True)
    print(f"DONE FULL A1 PREVIEW: {p2.name} ({fw}x{fh_im} px)")


if __name__ == "__main__":
    main()
