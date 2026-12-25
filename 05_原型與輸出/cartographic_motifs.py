#!/usr/bin/env python3
"""4x-Supersampled Hand-Illustrated Cartographic Stamps for 《四渡赤水》:
  1. Classic Pen-and-Ink Hachured Mountain Massifs (小山峰簇 — concave flaring foothills, winding S-ridges,
     branching spurs, sunlit NW wash, shaded SE wash, and tapering curved slope hachures; optional soft valley mist for L5-L7).
  2. Miniature Botanical Forest Groves (精緻小樹林簇 — 3/4 bird's-eye stippled broadleaf trees & tiered southern pine/fir trees
     with trunks, ground shadows, multi-tuft foliage, and delicate scalloped ink accents — ZERO oval blobs!).
"""
import math
import random
from PIL import Image, ImageDraw, ImageFilter

_STAMP_CACHE = {}


def _draw_single_peak(im, ox, oy, width, height, rng, is_alpine=False, ink_rgb=(58, 36, 18), sun_rgb=(252, 244, 224)):
    """Draw one realistic hand-illustrated mountain peak onto a 4x supersampled RGBA canvas (im).
    Features concave flaring piedmont slopes (fading smoothly into ground with ZERO flat triangle base),
    an S-curved central watershed ridge, watercolor light/shadow washes, and tapering curved slope hachures."""
    w_im, h_im = im.size

    # Asymmetric left/right flank widths & concave power profile
    wl = width * rng.uniform(0.92, 1.14)
    wr = width * rng.uniform(0.95, 1.20)
    skew = width * rng.uniform(-0.10, 0.08)
    tx, ty = ox + skew, oy - height

    # Build left skyline, right skyline, and winding S-curve central ridge (36 samples from summit t=0 to base t=1)
    N = 36
    left_pts = []
    right_pts = []
    ridge_pts = []
    p_r1 = rng.uniform(0, math.tau)
    p_r2 = rng.uniform(0, math.tau)
    ridge_end_x = tx + width * rng.uniform(-0.14, 0.22)
    ridge_amp = width * rng.uniform(0.06, 0.13) * (1.2 if is_alpine else 1.0)

    for i in range(N + 1):
        t = i / float(N)
        # Natural rocky summit angle (~95-110 deg at t=0, ZERO needle spike!) + flaring piedmont skirt at t->1!
        shape_x = (0.56 * t + 0.44 * (t ** 2.15)) if is_alpine else (0.64 * t + 0.36 * (t ** 2.0))
        shape_y = 0.94 * t + 0.06 * math.sin(t * math.pi * 0.5)
        # Subtle rocky shoulder ledges along the upper ridge
        crag_l = (math.sin(t * 9.5 + p_r1) * 0.036 + math.sin(t * 19.0 + p_r2) * 0.014) * width * math.sin(t * math.pi)
        crag_r = (math.cos(t * 8.8 + p_r2) * 0.036 + math.sin(t * 17.5 + p_r1) * 0.014) * width * math.sin(t * math.pi)

        lx = tx - wl * shape_x + crag_l
        ly = ty + height * shape_y
        rx = tx + wr * shape_x + crag_r
        ry = ty + height * shape_y

        cx = tx + (ridge_end_x - tx) * (t ** 1.05) + math.sin(t * 4.2 + p_r1) * ridge_amp * math.sin(t * math.pi)
        cy = ty + height * shape_y * 1.03

        left_pts.append((lx, ly))
        right_pts.append((rx, ry))
        ridge_pts.append((cx, cy))

    # 1. Soft watercolor sunlit NW flank & shaded SE flank washes (feathered alpha -> 0 at base so NO flat cut-off!)
    wash = Image.new("RGBA", (w_im, h_im), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wash)

    # Draw horizontal strips from top to bottom with smooth vertical alpha fade-out in bottom 38%
    for i in range(N):
        t_mid = (i + 0.5) / float(N)
        # Alpha envelope: full in upper 58%, smoothly cosine-fading to 0 at t=1.0!
        if t_mid < 0.52:
            fade = 1.0
        else:
            u = (t_mid - 0.52) / 0.48
            fade = 0.5 * (1.0 + math.cos(math.pi * min(1.0, u)))

        a_sun = int(round((145 if is_alpine else 128) * fade))
        a_shd = int(round((168 if is_alpine else 145) * fade))
        if a_sun > 2:
            poly_l = [left_pts[i], ridge_pts[i], ridge_pts[i + 1], left_pts[i + 1]]
            wd.polygon(poly_l, fill=(sun_rgb[0], sun_rgb[1], sun_rgb[2], a_sun))
        if a_shd > 2:
            poly_r = [ridge_pts[i], right_pts[i], right_pts[i + 1], ridge_pts[i + 1]]
            wd.polygon(poly_r, fill=(ink_rgb[0], ink_rgb[1], ink_rgb[2], a_shd))

    wash = wash.filter(ImageFilter.GaussianBlur(radius=3.2))
    im.alpha_composite(wash)

    # 2. Fine pen-and-ink layer: tapering curved slope hachures + branching spur ridges + variable-width skyline!
    ink = Image.new("RGBA", (w_im, h_im), (0, 0, 0, 0))
    idraw = ImageDraw.Draw(ink)

    # Shaded SE slope hachures (emanating from central watershed ridge downward-right along curved gullies)
    n_hach = 15 if is_alpine else 11
    for h_i in range(n_hach):
        t_start = 0.05 + 0.68 * (h_i / float(max(1, n_hach - 1))) + rng.uniform(-0.015, 0.015)
        t_start = max(0.03, min(0.76, t_start))
        idx_s = min(N - 2, int(t_start * N))
        sx, sy = ridge_pts[idx_s]
        rx_edge, ry_edge = right_pts[min(N, idx_s + int(N * 0.24))]

        len_frac = rng.uniform(0.42, 0.78) * (1.0 - t_start * 0.45)
        ex = sx + (rx_edge - sx) * len_frac
        ey = sy + max(height * 0.12, (ry_edge - sy) * len_frac * 1.15)
        # Slight downward curve on each hachure stroke
        mx = 0.5 * (sx + ex) + width * rng.uniform(-0.03, 0.04)
        my = 0.5 * (sy + ey) + height * 0.03

        # Draw 3-segment tapering stroke (thick/dark at ridge crest -> thin/faint down slope)
        h_pts = [
            (sx, sy),
            (0.65 * sx + 0.35 * mx, 0.65 * sy + 0.35 * my),
            (0.35 * mx + 0.65 * ex, 0.35 * my + 0.65 * ey),
            (ex, ey),
        ]
        base_a = int(round((185 if is_alpine else 162) * (1.0 - t_start * 0.55)))
        idraw.line([h_pts[0], h_pts[1]], fill=(*ink_rgb, base_a), width=4 if is_alpine else 3)
        idraw.line([h_pts[1], h_pts[2]], fill=(*ink_rgb, int(base_a * 0.72)), width=2)
        idraw.line([h_pts[2], h_pts[3]], fill=(*ink_rgb, int(base_a * 0.36)), width=1)

    # A couple of delicate rock-cleavage ticks on the upper sunlit NW slope (classic Imhof style)
    n_sun_ticks = 5 if is_alpine else 3
    for s_i in range(n_sun_ticks):
        t_s = 0.08 + 0.42 * (s_i / float(max(1, n_sun_ticks - 1))) + rng.uniform(-0.02, 0.02)
        idx_s = min(N - 2, max(1, int(t_s * N)))
        sx, sy = ridge_pts[idx_s]
        lx_e, ly_e = left_pts[min(N, idx_s + 5)]
        frac = rng.uniform(0.22, 0.38)
        ex, ey = sx + (lx_e - sx) * frac, sy + (ly_e - sy) * frac + height * 0.03
        idraw.line([(sx, sy), (ex, ey)], fill=(*ink_rgb, 95), width=2)

    # Secondary branching spur ridge on sunlit or shaded flank
    spur_idx = int(N * rng.uniform(0.24, 0.38))
    spx0, spy0 = left_pts[spur_idx] if rng.random() < 0.5 else ridge_pts[spur_idx]
    spx1 = spx0 + rng.uniform(-0.22, -0.08) * width
    spy1 = spy0 + height * rng.uniform(0.24, 0.36)
    idraw.line([(spx0, spy0), (0.5 * (spx0 + spx1) - 4, 0.5 * (spy0 + spy1)), (spx1, spy1)], fill=(*ink_rgb, 115), width=2)

    # Variable-pressure skyline & central ridge ink strokes (tapering to 0 alpha in lower 30%!)
    for pts_curve, max_w, max_a, cutoff in [
        (left_pts, 5.2 if is_alpine else 4.4, 215, 0.82),
        (right_pts, 5.8 if is_alpine else 4.8, 235, 0.86),
        (ridge_pts, 4.5 if is_alpine else 3.8, 195, 0.78),
    ]:
        limit = int(N * cutoff)
        for i in range(limit):
            u = i / float(max(1, limit))
            fade = (1.0 - u ** 1.45)
            w_seg = max(1, int(round(max_w * (1.0 - u * 0.72))))
            a_seg = int(round(max_a * fade))
            if a_seg > 6:
                idraw.line([pts_curve[i], pts_curve[i + 1]], fill=(*ink_rgb, a_seg), width=w_seg)

    im.alpha_composite(ink)


def get_mountain_massif_stamp(variant_idx, is_alpine, target_w_px, dark_bg=False):
    """Return a cached LANCZOS-downsampled RGBA hand-illustrated mountain massif stamp (2-3 overlapping peaks)."""
    w_out = max(18, int(round(target_w_px)))
    key = ("mtn", variant_idx, is_alpine, w_out, dark_bg)
    if key in _STAMP_CACHE:
        return _STAMP_CACHE[key]

    SSW, SSH = 460, 300
    im = Image.new("RGBA", (SSW, SSH), (0, 0, 0, 0))
    rng = random.Random(7100 + variant_idx * 137 + (900 if is_alpine else 0))

    ink_rgb = (36, 20, 8) if dark_bg else (54, 32, 14)
    sun_rgb = (252, 238, 208) if dark_bg else (255, 248, 232)

    # Back shoulder peak(s) first, tightly linked into one cohesive massif with foreground foothill spur!
    side = -1 if variant_idx % 2 == 0 else 1
    if is_alpine:
        # 4-peak cohesive Wumeng / Xikang alpine range massif (L5-L7)
        _draw_single_peak(im, 230 - side * 78, 210, 96, 102, rng, is_alpine=True, ink_rgb=ink_rgb, sun_rgb=sun_rgb)
        _draw_single_peak(im, 230 + side * 82, 214, 92, 92, rng, is_alpine=True, ink_rgb=ink_rgb, sun_rgb=sun_rgb)
        _draw_single_peak(im, 230 - side * 8, 222, 128, 136, rng, is_alpine=True, ink_rgb=ink_rgb, sun_rgb=sun_rgb)
        _draw_single_peak(im, 230 + side * 36, 232, 86, 74, rng, is_alpine=True, ink_rgb=ink_rgb, sun_rgb=sun_rgb)

        # Soft, subtle Gaussian valley-mist veil drifting across the saddle/foothills
        mist = Image.new("RGBA", (SSW, SSH), (0, 0, 0, 0))
        md = ImageDraw.Draw(mist)
        for _ in range(4):
            mx = 230 + rng.randint(-88, 88)
            my = 198 + rng.randint(-20, 18)
            mw = rng.randint(65, 115)
            mh = rng.randint(10, 18)
            md.ellipse([mx - mw, my - mh, mx + mw, my + mh], fill=(250, 246, 238, rng.randint(44, 68)))
        mist = mist.filter(ImageFilter.GaussianBlur(radius=15.0))
        im.alpha_composite(mist)
    else:
        # 3-peak cohesive mountain ridge massif (L4 high ridges: main crest + shoulder + low fore-spur)
        _draw_single_peak(im, 230 + side * 62, 212, 94, 86, rng, is_alpine=False, ink_rgb=ink_rgb, sun_rgb=sun_rgb)
        _draw_single_peak(im, 230 - side * 22, 220, 118, 112, rng, is_alpine=False, ink_rgb=ink_rgb, sun_rgb=sun_rgb)
        _draw_single_peak(im, 230 + side * 24, 230, 82, 62, rng, is_alpine=False, ink_rgb=ink_rgb, sun_rgb=sun_rgb)

    h_out = max(12, int(round(w_out * SSH / float(SSW))))
    res = im.resize((w_out, h_out), Image.Resampling.LANCZOS)
    _STAMP_CACHE[key] = res
    return res


def _draw_broadleaf_tree(im, bx, by, scale, rng):
    """Draw one delicate 3/4-perspective miniature broadleaf tree (trunk + multi-tuft stippled leafy canopy + ink scallops)."""
    d = ImageDraw.Draw(im)
    s = scale

    # 1. Soft ground shadow ellipse
    d.ellipse([bx - 22 * s, by - 5 * s, bx + 28 * s, by + 8 * s], fill=(42, 34, 20, 62))

    # 2. Slender trunk + tiny root flare & lower fork branches
    trunk_h = 26 * s
    lean = rng.uniform(-3.0, 3.0) * s
    tx_top = bx + lean
    ty_top = by - trunk_h
    d.polygon(
        [(bx - 3.6 * s, by + 1 * s), (bx + 3.6 * s, by + 1 * s), (tx_top + 2.0 * s, ty_top), (tx_top - 2.0 * s, ty_top)],
        fill=(72, 48, 28, 225),
    )
    d.line([(tx_top, ty_top + 6 * s), (tx_top - 10 * s, ty_top - 4 * s)], fill=(72, 48, 28, 195), width=max(1, int(2.4 * s)))
    d.line([(tx_top, ty_top + 5 * s), (tx_top + 11 * s, ty_top - 3 * s)], fill=(72, 48, 28, 195), width=max(1, int(2.4 * s)))

    # 3. Stippled multi-tuft botanical canopy (35+ micro-leaflets in 3 depth/lighting tiers — ZERO outlined circles!)
    cx, cy = tx_top, ty_top - 14 * s
    rx_c, ry_c = 30 * s, 23 * s

    # Back/lower deep moss-olive shadow tufts
    for _ in range(16):
        ang = rng.uniform(0, math.tau)
        rad = (rng.random() ** 0.55)
        px = cx + math.cos(ang) * rx_c * 0.88 * rad + 3.5 * s
        py = cy + math.sin(ang) * ry_c * 0.82 * rad + 4.5 * s
        rr = rng.uniform(6.5, 11.5) * s
        d.ellipse([px - rr, py - rr * 0.85, px + rr, py + rr * 0.85], fill=(64, 78, 48, 210))

    # Mid-body rich vintage sage-olive leaf tufts
    rim_tufts = []
    for k in range(22):
        ang = (k / 22.0) * math.tau + rng.uniform(-0.12, 0.12)
        rad = rng.uniform(0.35, 0.92)
        px = cx + math.cos(ang) * rx_c * 0.85 * rad
        py = cy + math.sin(ang) * ry_c * 0.80 * rad
        rr = rng.uniform(6.0, 10.5) * s
        d.ellipse([px - rr, py - rr * 0.86, px + rr, py + rr * 0.86], fill=(96, 112, 68, 225))
        if rad > 0.68:
            rim_tufts.append((ang, px, py, rr))

    # NW sunlit upper-left warm golden-sage leaf clusters
    for _ in range(14):
        ang = rng.uniform(math.pi * 0.72, math.pi * 1.78)
        rad = rng.uniform(0.15, 0.78)
        px = cx + math.cos(ang) * rx_c * 0.76 * rad - 3.0 * s
        py = cy + math.sin(ang) * ry_c * 0.72 * rad - 3.0 * s
        rr = rng.uniform(4.8, 8.5) * s
        d.ellipse([px - rr, py - rr * 0.85, px + rr, py + rr * 0.85], fill=(138, 152, 96, 215))

    # Delicate broken pen-and-ink outer leaf scallops (ONLY tiny outer crescent arcs, NEVER closed circles!)
    for ang, px, py, rr in rim_tufts:
        deg = math.degrees(ang)
        a_ink = 165 if (-30 <= deg <= 145) else 105
        bbox = [px - rr, py - rr * 0.86, px + rr, py + rr * 0.86]
        d.arc(bbox, start=deg - 48, end=deg + 48, fill=(46, 56, 32, a_ink), width=max(1, int(2.0 * s)))


def _draw_pine_tree(im, bx, by, scale, rng):
    """Draw one delicate 3/4-perspective southern pine / fir tree (tiered feathery boughs, sunlit NW / shaded SE)."""
    d = ImageDraw.Draw(im)
    s = scale

    # Ground shadow
    d.ellipse([bx - 16 * s, by - 4 * s, bx + 22 * s, by + 6 * s], fill=(38, 32, 20, 62))

    # Slender straight trunk
    th = 58 * s
    d.line([(bx, by + 1 * s), (bx, by - th * 0.85)], fill=(68, 44, 26, 225), width=max(1, int(3.8 * s)))

    # 5 tiered feathery needle boughs from bottom (wide) to spire apex (narrow)
    tiers = 5
    for t_i in range(tiers):
        u = t_i / float(tiers - 1)  # 0 (bottom) -> 1 (top spire)
        cy = by - (14 + u * 40) * s
        hw = (23.0 * (1.0 - u * 0.68) + rng.uniform(-1.5, 1.5)) * s
        bh = (13.5 * (1.0 - u * 0.42)) * s

        # Serrated drooping bough polygon (left sunlit half + right shaded half)
        apex = (bx + rng.uniform(-1.0, 1.0) * s, cy - bh * 0.72)
        left_tip = (bx - hw, cy + bh * 0.42)
        left_mid = (bx - hw * 0.48, cy + bh * 0.56)
        center_low = (bx, cy + bh * 0.36)
        right_mid = (bx + hw * 0.50, cy + bh * 0.58)
        right_tip = (bx + hw, cy + bh * 0.44)

        # Shaded right bough + dark under-fringe
        d.polygon([apex, center_low, right_mid, right_tip], fill=(58, 76, 48, 232))
        # Sunlit left bough
        d.polygon([apex, left_tip, left_mid, center_low], fill=(102, 122, 76, 232))
        # Crisp pen-and-ink serrated needle silhouette
        d.line([left_tip, apex, right_tip], fill=(40, 52, 30, 175), width=max(1, int(1.9 * s)))
        d.line([left_tip, left_mid, center_low, right_mid, right_tip], fill=(38, 48, 28, 155), width=max(1, int(1.6 * s)))


def get_forest_grove_stamp(variant_idx, high_hill, target_w_px):
    """Return a cached LANCZOS-downsampled RGBA miniature forest grove stamp (4-5 trees in natural depth order)."""
    w_out = max(16, int(round(target_w_px)))
    key = ("grove", variant_idx, high_hill, w_out)
    if key in _STAMP_CACHE:
        return _STAMP_CACHE[key]

    SSW, SSH = 340, 230
    im = Image.new("RGBA", (SSW, SSH), (0, 0, 0, 0))
    rng = random.Random(3900 + variant_idx * 97 + (500 if high_hill else 0))

    # Arrange 4-5 trees sorted by base Y (painter's back-to-front depth order!)
    layout = [
        (125 + rng.randint(-14, 14), 146 + rng.randint(-6, 6), rng.uniform(0.82, 0.94), "pine" if high_hill else "leaf"),
        (210 + rng.randint(-14, 14), 150 + rng.randint(-6, 6), rng.uniform(0.80, 0.92), "leaf"),
        (168 + rng.randint(-10, 10), 166 + rng.randint(-5, 5), rng.uniform(0.98, 1.10), "pine" if (high_hill and variant_idx % 2 == 0) else "leaf"),
        (102 + rng.randint(-12, 12), 178 + rng.randint(-5, 5), rng.uniform(0.76, 0.88), "leaf" if high_hill else "pine"),
        (232 + rng.randint(-12, 12), 180 + rng.randint(-5, 5), rng.uniform(0.74, 0.86), "pine" if high_hill else "leaf"),
    ]
    layout.sort(key=lambda item: item[1])

    for bx, by, sc, kind in layout:
        if kind == "pine":
            _draw_pine_tree(im, bx, by, sc * 1.32, rng)
        else:
            _draw_broadleaf_tree(im, bx, by, sc * 1.32, rng)

    h_out = max(11, int(round(w_out * SSH / float(SSW))))
    res = im.resize((w_out, h_out), Image.Resampling.LANCZOS)
    _STAMP_CACHE[key] = res
    return res


if __name__ == "__main__":
    # Quick close-up inspection sheet at 100% zoom so we can inspect every tree & mountain stroke!
    sheet = Image.new("RGB", (1500, 620), (234, 224, 200))
    sd = ImageDraw.Draw(sheet)
    # Top row: broadleaf groves, mixed pine-broadleaf groves; Bottom row: L4 mountain massifs, L5-L7 misty alpine massifs
    sd.rectangle([0, 310, 1500, 620], fill=(154, 113, 65))
    ov = Image.new("RGBA", sheet.size, (0, 0, 0, 0))
    for i in range(4):
        g1 = get_forest_grove_stamp(i, high_hill=False, target_w_px=155)
        ov.alpha_composite(g1, (45 + i * 180, 70))
        g2 = get_forest_grove_stamp(i + 4, high_hill=True, target_w_px=155)
        ov.alpha_composite(g2, (775 + i * 180, 70))

        m1 = get_mountain_massif_stamp(i, is_alpine=False, target_w_px=185, dark_bg=False)
        ov.alpha_composite(m1, (35 + i * 185, 345))
        m2 = get_mountain_massif_stamp(i + 4, is_alpine=True, target_w_px=195, dark_bg=True)
        ov.alpha_composite(m2, (765 + i * 182, 335))

    sheet = Image.alpha_composite(sheet.convert("RGBA"), ov).convert("RGB")
    from pathlib import Path
    out_p = Path(__file__).resolve().parent / "原型測試_手繪小山峰與小樹林特寫.png"
    sheet.save(out_p, optimize=True)
    print("Saved close-up:", out_p)
