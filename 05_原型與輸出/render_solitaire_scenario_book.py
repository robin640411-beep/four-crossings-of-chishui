#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Render 300 DPI 26-Page A4 Portrait Solitaire Scenario Book (2480 x 3508 px) for 《四渡赤水》 v2.3:
  Output PDF: 05_原型與輸出/四渡赤水_單人劇本書_12劇本_A4_300DPI.pdf
  Preview PNGs: 05_原型與輸出/solo_book_pages/solo_p01.png .. solo_p26.png

Structure (mirrors GMT Games' Atlantic Chase: Solitaire Scenarios):
  - Page 1: Cover, Design Note (Non-Chronological Column-Scale Progression) & 12-Scenario Master TOC
  - Page 2: Solitaire Rules, Red-Highlighted Solitaire Terminology & Four Campaign Series Introductions
  - Pages 3–26: 12 Facing Two-Page Spreads (1 spread per scenario, Scenarios 01 to 12):
      * Left Page (2k+1): Header Badge, Historical Quote, Scene, Objective, Set-Up, Player & Enemy TF Tables, The End & Special Instructions
      * Right Page (2k+2): Scenario Action Table (1d6 x 3 cols + action code rules), Identify TF Table, VP Scoring & 5-Tier Narrative Debriefing Table
"""

import json
import random
import re
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas as rl_canvas

ROOT = Path(__file__).resolve().parent.parent
DATA_JSON = ROOT / "03_劇本設計" / "solitaire_scenarios_12.json"
OUT_DIR = ROOT / "05_原型與輸出"
PAGES_DIR = OUT_DIR / "solo_book_pages"
PAGES_DIR.mkdir(parents=True, exist_ok=True)

PW, PH = 2480, 3508
TOTAL_PAGES = 26

FONT_SONG = "/System/Library/Fonts/Supplemental/Songti.ttc"
FONT_HEI = "/System/Library/Fonts/STHeiti Medium.ttc"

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


INK = (30, 24, 18)
MUTED = (92, 80, 64)
BORDER = (66, 54, 42)
GOLD = (168, 122, 36)
GOLD_LIGHT = (236, 202, 124)
RED = (164, 32, 26)
RED_SOFT = (248, 234, 228)
BLUE = (24, 68, 128)
BLUE_SOFT = (228, 236, 246)
GREEN = (48, 96, 56)
GREEN_SOFT = (230, 240, 228)
AMBER_BG = (245, 236, 214)
ROW_ALT = (238, 231, 214)
NO_START = set("，。、；：！？）」』】》.,;:!?)")


def clean(s: str) -> str:
    if not s:
        return ""
    s = s.replace("**", "").replace("`", "")
    s = s.replace("\u30fb", "｜").replace("・", "｜").replace("•", "▪")
    s = s.replace("↔", "—")
    for em, rep in [
        ("🔴", "【紅勝】"),
        ("🟠", "【紅優】"),
        ("⚖️", "【僵持】"),
        ("⚖", "【僵持】"),
        ("🔵", "【國優】"),
        ("🟦", "【國勝】"),
        ("🏆", "★ "),
        ("🔥", "★ "),
        ("🤖", ""),
        ("⚔️", ""),
        ("⚔", ""),
        ("🏁", "★ "),
        ("✈", "[空基]"),
        ("🔭", "[斥候]"),
        ("⚡", ""),
        ("⭐", "★"),
    ]:
        s = s.replace(em, rep)
    return s


def draw_bold(d, pos, text, font, fill, anchor=None):
    kw = {"anchor": anchor} if anchor else {}
    t = clean(text)
    d.text(pos, t, font=font, fill=fill, **kw)
    d.text((pos[0] + 1, pos[1]), t, font=font, fill=fill, **kw)


def wrap_text(d, text, font, max_w):
    text = clean(text)
    paragraphs = text.split("\n")
    all_lines = []
    for para in paragraphs:
        if not para.strip():
            continue
        tokens = re.findall(r"[A-Za-z0-9+\-–—./≤≥×=]+|\s+|.", para)
        lines, cur = [], ""
        for tok in tokens:
            if d.textlength(cur + tok, font=font) <= max_w:
                cur += tok
            elif tok in NO_START and cur.strip() and len(cur) > 1:
                m_ascii = re.search(r"[（(\[【]?[A-Za-z0-9+\-./]+$", cur)
                if m_ascii and m_ascii.start() > 0:
                    lines.append(cur[:m_ascii.start()].rstrip())
                    cur = cur[m_ascii.start():] + tok
                else:
                    lines.append(cur[:-1].rstrip())
                    cur = cur[-1] + tok
            else:
                if cur.strip():
                    lines.append(cur.rstrip())
                cur = tok.lstrip()
        if cur:
            lines.append(cur)
        all_lines.extend(lines or [""])
    return all_lines or [""]


def make_page(page_no, title, subtitle, header_bg=(48, 38, 30), badge_text=None, badge_bg=RED):
    rng = random.Random(page_no * 131 + 17)
    base_c = (246, 241, 228)
    tw, th = PW // 8, PH // 8
    r0, g0, b0 = base_c
    px = [
        (max(0, min(255, r0 + v)), max(0, min(255, g0 + v)), max(0, min(255, b0 + v)))
        for v in (rng.randint(-4, 4) for _ in range(tw * th))
    ]
    tex = Image.new("RGB", (tw, th))
    tex.putdata(px)
    im = tex.resize((PW, PH), Image.Resampling.BILINEAR)
    d = ImageDraw.Draw(im)
    d.rectangle([48, 48, PW - 49, PH - 49], outline=BORDER, width=5)
    d.rectangle([62, 62, PW - 63, PH - 63], outline=GOLD, width=2)
    d.rectangle([80, 80, PW - 80, 206], fill=header_bg, outline=GOLD, width=3)

    title_sz = 44 if len(clean(title)) <= 22 else 38
    draw_bold(d, (110, 124), title, f_song(title_sz), (255, 248, 228), anchor="lm")
    d.text((110, 176), clean(subtitle), font=f_hei(21), fill=GOLD_LIGHT, anchor="lm")

    if badge_text:
        bw = int(d.textlength(clean(badge_text), font=f_hei(21))) + 36
        bx2 = PW - 270
        bx1 = bx2 - bw
        d.rounded_rectangle([bx1, 104, bx2, 148], radius=10, fill=badge_bg, outline=GOLD_LIGHT, width=2)
        d.text(((bx1 + bx2) // 2, 126), clean(badge_text), font=f_hei(21), fill=(255, 250, 238), anchor="mm")

    d.text((PW - 108, 126 if badge_text else 143), f"P.{page_no:02d} / {TOTAL_PAGES}", font=f_hei(24), fill=(246, 238, 218), anchor="rm")
    return im, d


def footer(d, text):
    d.line([(86, PH - 106), (PW - 86, PH - 106)], fill=GOLD, width=2)
    d.text((PW // 2, PH - 80), clean(text), font=f_hei(19), fill=MUTED, anchor="mm")


def section_bar(d, x, y, w, title, accent=BLUE, h=44, font_sz=25):
    d.rectangle([x, y, x + w, y + h], fill=accent)
    d.rectangle([x, y, x + 12, y + h], fill=GOLD_LIGHT)
    draw_bold(d, (x + 26, y + h // 2), title, f_song(font_sz), (255, 250, 238), anchor="lm")
    return y + h + 6


def draw_box_paragraphs(d, x, y, w, paragraphs, bg=AMBER_BG, border_col=GOLD, font=None, line_h=27, pad_x=22, pad_y=14, text_col=INK):
    if font is None:
        font = f_hei(19)
    all_lines = []
    for p in paragraphs:
        ls = wrap_text(d, p, font, w - pad_x * 2)
        all_lines.extend(ls)
    bh = len(all_lines) * line_h + pad_y * 2
    d.rectangle([x, y, x + w, y + bh], fill=bg, outline=border_col, width=2)
    ty = y + pad_y
    for ln in all_lines:
        d.text((x + pad_x, ty), ln, font=font, fill=text_col)
        ty += line_h
    return y + bh


def draw_table(
    d,
    x,
    y,
    col_widths,
    headers,
    rows,
    header_bg=BORDER,
    font_sz=18,
    line_h=24,
    pad_y=6,
    first_col_color=BLUE,
    hdr_h=38,
    center_cols=None,
):
    if center_cols is None:
        center_cols = set()
    w = sum(col_widths)
    d.rectangle([x, y, x + w, y + hdr_h], fill=header_bg)
    cx = x
    for i, (h_txt, cw) in enumerate(zip(headers, col_widths)):
        if i in center_cols:
            d.text((cx + cw // 2, y + hdr_h // 2), clean(h_txt), font=f_hei(font_sz), fill=(252, 246, 232), anchor="mm")
        else:
            d.text((cx + 10, y + hdr_h // 2), clean(h_txt), font=f_hei(font_sz), fill=(252, 246, 232), anchor="lm")
        if i > 0:
            d.line([(cx, y), (cx, y + hdr_h)], fill=(132, 118, 102), width=1)
        cx += cw
    cy = y + hdr_h
    for ri, row in enumerate(rows):
        wrapped = []
        max_lines = 1
        for ci, (cell, cw) in enumerate(zip(row, col_widths)):
            fn = f_song(font_sz) if ci == 0 else f_hei(font_sz)
            ls = wrap_text(d, str(cell), fn, cw - 18)
            wrapped.append((ls, fn))
            max_lines = max(max_lines, len(ls))
        rh = max(32, max_lines * line_h + pad_y * 2)
        if ri % 2 == 1:
            d.rectangle([x, cy, x + w, cy + rh], fill=ROW_ALT)
        else:
            d.rectangle([x, cy, x + w, cy + rh], fill=(250, 246, 236))
        d.line([(x, cy + rh), (x + w, cy + rh)], fill=(192, 180, 158), width=1)
        cx = x
        for ci, ((ls, fn), cw) in enumerate(zip(wrapped, col_widths)):
            tc = first_col_color if ci == 0 else INK
            bh = len(ls) * line_h
            ty = cy + (rh - bh) // 2
            if ci in center_cols:
                for line in ls:
                    d.text((cx + cw // 2, ty + line_h // 2), line, font=fn, fill=tc, anchor="mm")
                    ty += line_h
            else:
                for line in ls:
                    d.text((cx + 10, ty), line, font=fn, fill=tc)
                    ty += line_h
            if ci > 0:
                d.line([(cx, cy), (cx, cy + rh)], fill=(204, 194, 174), width=1)
            cx += cw
        cy += rh
    d.rectangle([x, y, x + w, cy], outline=BORDER, width=2)
    return cy


def build_page1_toc(data):
    intro = data["intro"]
    scenarios = data["scenarios"]
    im, d = make_page(
        1,
        "《四渡赤水》雙人暨單人戰役劇本書（全 12 劇本）",
        "v4.0 雙人對稱長軌跡全明牌開局｜任選紅／國方對抗智慧 AI 或雙人對戰｜四色 15 木條・10mm 木塊・跨河擲骰制",
        badge_text="v4.0 雙人劇本集",
        badge_bg=RED,
    )
    x, w = 86, PW - 172
    y = 224

    y = section_bar(d, x, y, w, "一、v4.0 設計理念：雙人對稱長軌跡 × 全明牌制 × 依縱隊規模由少至多進階", accent=RED, h=56, font_sz=30)
    y = draw_box_paragraphs(
        d, x, y, w,
        [intro["why_non_chronological"]],
        bg=RED_SOFT, border_col=RED, font=f_hei(27), line_h=41, pad_y=22,
    )

    y += 28
    y = section_bar(d, x, y, w, "二、全 12 個雙人對稱長軌跡劇本總目錄（全圖 375 格自由機動｜統一《紅方淨分》判定勝負）", accent=BLUE, h=56, font_sz=30)
    toc_rows = []
    for sc in scenarios:
        r_tfs = sc["setup"].get("red_tfs", sc["setup"]["player_tfs"])
        k_tfs = sc["setup"].get("kmt_tfs", sc["setup"]["enemy_tfs"])
        kind_short = "歷史假想" if "假想" in sc["kind"] else "史實局部"
        area_s = sc["theater_focus"].replace("（全圖 375 格自由機動）", "")
        pg_s = f"P.{2*sc['num']+1:02d}–{2*sc['num']+2:02d}"
        toc_rows.append([
            f"劇本 {sc['num']:02d}",
            sc["code"],
            sc["title"],
            sc["date"].replace("1935 年 ", ""),
            kind_short,
            "紅/國皆可",
            f"紅{len(r_tfs)} vs 國{len(k_tfs)}",
            area_s,
            pg_s,
        ])

    y = draw_table(
        d, x, y,
        [146, 118, 558, 286, 156, 166, 186, 532, 160],
        ["編號", "代號", "劇本名稱", "1935 年時空", "性質", "可玩陣營", "雙邊縱隊", "主戰場焦點（全圖 375 格開放）", "頁碼"],
        toc_rows,
        header_bg=BORDER, font_sz=24, line_h=35, pad_y=18, first_col_color=RED, hdr_h=54,
        center_cols={0, 1, 4, 5, 6, 8},
    )

    y += 28
    y = section_bar(d, x, y, w, "三、四大戰役系列結構（每場戰役拆出 3 個劇本：局部切面 × 歷史假想）", accent=GREEN, h=56, font_sz=30)
    s_rows = [[t.split("（")[0], "（" + t.split("（")[1] if "（" in t else "", desc] for t, desc in intro["series_notes"]]
    y = draw_table(
        d, x, y,
        [270, 470, 1568],
        ["戰役系列", "收錄劇本編號", "歷史舞台與核心假想命題"],
        s_rows,
        header_bg=GREEN, font_sz=25, line_h=37, pad_y=18, first_col_color=GREEN, hdr_h=52,
    )

    assert y <= PH - 110, f"Page 1 overflow: y={y}"
    footer(d, "《四渡赤水》v4.0 劇本書 P.01｜全 12 劇本支援雙人對戰或任選一方單人對抗 AI（翻開 P.02 查閱一頁式通用離線 AI 決策卡）")
    return im, y


def build_page2_terminology(data):
    intro = data["intro"]
    ai_card = intro["universal_ai_card"]
    im, d = make_page(
        2,
        ai_card["title"],
        ai_card["subtitle"],
        badge_text="通用離線 AI 卡",
        badge_bg=BLUE,
    )
    x, w = 86, PW - 172
    y = 228

    y = section_bar(d, x, y, w, "一、扮演紅軍時：國軍 AI 決策流程（由上而下執行第一條成立的行動；每波主動權最多連續鋪軌 3 次）", accent=BLUE, h=54, font_sz=28)
    y = draw_table(
        d, x, y,
        [360, 1948],
        ["國軍 AI 優先序", "觸發條件與執行準則（藍木條中央軍 ＋ 白木條地方軍閥 ＋ 五城機場空軍 ＋ 圖板偵察兵）"],
        ai_card["kmt_steps"],
        header_bg=BLUE, font_sz=24, line_h=35, pad_y=16, first_col_color=BLUE, hdr_h=50,
    )

    y += 26
    y = section_bar(d, x, y, w, "二、扮演國軍時：紅軍 AI 決策流程（由上而下執行第一條成立的行動；每波主動權最多連續鋪軌 3 次）", accent=RED, h=54, font_sz=28)
    y = draw_table(
        d, x, y,
        [360, 1948],
        ["紅軍 AI 優先序", "觸發條件與執行準則（紅木條正規軍 ＋ 黑木條游擊隊 ＋ 紅軍偵察兵 ＋ 會合點／扎西／奪船／突圍）"],
        ai_card["red_steps"],
        header_bg=RED, font_sz=24, line_h=35, pad_y=16, first_col_color=RED, hdr_h=50,
    )

    y += 26
    y = section_bar(d, x, y, w, "三、AI 主動權（SI / VforI）、山地野戰與 v4.0 核心新規摘要", accent=GREEN, h=54, font_sz=28)
    notes = [f"▪ {ln}" for ln in ai_card["initiative_and_battle"]]
    notes.extend([f"▪ 【{k}】{v}" for k, v in intro["terminology"]])
    y = draw_box_paragraphs(
        d, x, y, w, notes, bg=GREEN_SOFT, border_col=GREEN, font=f_hei(24), line_h=36, pad_y=20,
    )

    assert y <= PH - 110, f"Page 2 overflow: y={y}"
    footer(d, "《四渡赤水》v4.0 劇本書 P.02｜實體桌遊單人遊玩時直接翻開本頁即可通吃全部 12 劇本；線上版已由智慧戰術 AI 自動演算")
    return im, y


def render_scenario_left_page(sc, page_no, scale_mode=0):
    """Left Page: Epigraph, Scene, Symmetrical Red & KMT Objectives, Setup Overview, Open-Info Red & KMT Long-Trajectory Tables."""
    is_hypo = "假想" in sc["kind"]
    badge = "歷史假想｜雙人可選" if is_hypo else "史實局部｜雙人可選"
    b_col = GOLD if is_hypo else GREEN
    h_bg = (36, 44, 58) if sc.get("default_side") == "kmt" else (48, 38, 30)

    im, d = make_page(
        page_no,
        f"劇本 {sc['num']:02d}（{sc['code']}）：{sc['title']}",
        f"{sc['date']} ｜ {sc['scale_tag']}",
        header_bg=h_bg,
        badge_text=badge,
        badge_bg=b_col,
    )
    x, w = 86, PW - 172
    y = 226

    fs_body = [28, 25, 23, 21, 19][scale_mode]
    lh_body = [42, 37, 33, 30, 26][scale_mode]
    fs_tbl = [25, 23, 21, 19, 17][scale_mode]
    lh_tbl = [36, 33, 29, 26, 23][scale_mode]
    py_tbl = [16, 13, 10, 8, 6][scale_mode]
    bar_h = [54, 50, 46, 42, 38][scale_mode]
    gap = [24, 20, 16, 12, 9][scale_mode]

    # Epigraph quote
    y = draw_box_paragraphs(
        d, x, y, w, [sc["epigraph"]],
        bg=AMBER_BG, border_col=GOLD, font=f_song(fs_body), line_h=lh_body, pad_y=16, text_col=BORDER,
    )
    y += gap

    # Scene & Dual Objectives
    y = section_bar(d, x, y, w, "一、戰役場景與紅／國雙方作戰目標", accent=RED, h=bar_h, font_sz=min(30, fs_body + 2))
    y = draw_box_paragraphs(
        d, x, y, w,
        [
            f"【戰役場景】{sc['scene']}",
            f"【紅方目標（追求高正分 +VP）】{sc.get('red_objective', sc['objective'])}",
            f"【國方目標（壓低紅方淨分／負分 -VP）】{sc.get('kmt_objective', '')}",
        ],
        bg=(252, 249, 242), border_col=BORDER, font=f_hei(fs_body), line_h=lh_body, pad_y=16,
    )
    y += gap

    # Set-Up Overview
    su = sc["setup"]
    y = section_bar(d, x, y, w, "二、開局設置與全明牌長軌跡配置（雙方皆可操控｜全圖 375 格開放）", accent=BORDER, h=bar_h, font_sz=min(30, fs_body + 2))
    su_lines = [
        f"▪ 主動權：{su['initiative']}　｜　整編狀態：{su['zhaxi']}　｜　地圖：{su['map_area']}",
        f"▪ 標記設置：{su['markers']}",
        f"▪ 增援與總部將領：{su['reinforcements']}",
    ]
    y = draw_box_paragraphs(
        d, x, y, w, su_lines,
        bg=AMBER_BG, border_col=GOLD, font=f_hei(fs_body - 1), line_h=lh_body - 2, pad_y=14,
    )
    y += gap

    # Red Army TFs Table (Open Info)
    r_tfs = su.get("red_tfs", su["player_tfs"])
    r_rows = [[tf["slot"], tf["stick"], tf["pos"], tf["form"], tf["leaders"], tf["cubes"], tf["mp"]] for tf in r_tfs]
    y = draw_table(
        d, x, y,
        [142, 174, 626, 404, 412, 280, 270],
        ["紅方槽位", "木條(上限)", "起始長軌跡／落點（全明牌）", "起始形態", "將領(戰術值)", "10mm 木塊", "陸地 MP"],
        r_rows,
        header_bg=RED, font_sz=fs_tbl, line_h=lh_tbl, pad_y=py_tbl,
        first_col_color=RED, hdr_h=46, center_cols={0, 1, 5, 6},
    )
    y += gap

    # KMT TFs Table (Open Info)
    k_tfs = su.get("kmt_tfs", su["enemy_tfs"])
    k_rows = [[tf["slot"], tf["stick"], tf["pos"], tf["form"], tf["leaders"], tf["cubes"], tf["mp"]] for tf in k_tfs]
    y = draw_table(
        d, x, y,
        [142, 174, 626, 404, 412, 280, 270],
        ["國方槽位", "木條(上限)", "起始長軌跡／落點（全明牌）", "起始形態", "將領(戰術值)", "10mm 木塊", "陸地 MP"],
        k_rows,
        header_bg=BLUE, font_sz=fs_tbl, line_h=lh_tbl, pad_y=py_tbl,
        first_col_color=BLUE, hdr_h=46, center_cols={0, 1, 5, 6},
    )

    footer(d, f"《四渡赤水》v4.0 劇本書｜劇本 {sc['num']:02d}（{sc['code']}）左頁：場景、雙邊目標與雙方明牌長軌跡配置")
    return im, y


def render_scenario_right_page(sc, page_no, scale_mode=0):
    """Right Page: The End, Special Rules, Unified Red Net VP Scoring & 5-Tier Dual-Side Narrative Debriefing."""
    h_bg = (36, 44, 58) if sc.get("default_side") == "kmt" else (48, 38, 30)

    im, d = make_page(
        page_no,
        f"劇本 {sc['num']:02d}（{sc['code']}）：特殊規則・計分・五階戰後簡報",
        f"《{sc['title']}》｜雙人對戰／單人離線 AI（照 P.02 通用決策卡）｜統一《紅方淨分》結算",
        header_bg=h_bg,
        badge_text=f"{sc['code']} 規則與計分",
        badge_bg=BORDER,
    )
    x, w = 86, PW - 172
    y = 228

    fs_body = [29, 26, 24, 21, 19][scale_mode]
    lh_body = [44, 39, 35, 31, 27][scale_mode]
    fs_tbl = [27, 25, 22, 20, 18][scale_mode]
    lh_tbl = [40, 36, 32, 28, 25][scale_mode]
    py_tbl = [20, 16, 13, 10, 7][scale_mode]
    bar_h = [56, 52, 48, 44, 40][scale_mode]
    gap = [30, 24, 18, 14, 10][scale_mode]

    # End Condition & Special Rules
    y = section_bar(d, x, y, w, "三、終局條件與劇本特殊指示", accent=BLUE, h=bar_h, font_sz=min(30, fs_body + 1))
    sp_lines = [f"【終局條件】{sc['the_end']}"] + [f"{i}. {sr}" for i, sr in enumerate(sc["special_rules"], 1)]
    y = draw_box_paragraphs(
        d, x, y, w, sp_lines,
        bg=BLUE_SOFT, border_col=BLUE, font=f_hei(fs_body), line_h=lh_body, pad_y=20,
    )
    y += gap

    # Unified Red Net VP Scoring
    y = section_bar(d, x, y, w, "四、統一《紅方淨分（Net VP）》計分細則（正分 +VP 利紅軍｜負分 -VP 利國軍）", accent=GREEN, h=bar_h, font_sz=min(30, fs_body + 1))
    y = draw_box_paragraphs(
        d, x, y, w, [f"▪ {s}" for s in sc["scoring"]],
        bg=GREEN_SOFT, border_col=GREEN, font=f_hei(fs_body), line_h=lh_body, pad_y=20,
    )
    y += gap

    # 5-Tier Dual-Side Debriefing Table
    y = section_bar(d, x, y, w, f"五、《{sc['code']} 戰後簡報表》（雙人／單人通用五階評價）", accent=RED, h=bar_h, font_sz=min(30, fs_body + 1))
    db_rows = [[vp, txt] for vp, txt in sc["debriefing"]]
    y = draw_table(
        d, x, y,
        [290, 2018],
        ["紅方淨分", "紅軍／國軍雙方歷史戰果簡報（由上而下：高正分利紅軍、低分／負分利國軍）"],
        db_rows,
        header_bg=RED, font_sz=fs_tbl, line_h=lh_tbl, pad_y=py_tbl,
        first_col_color=RED, hdr_h=50, center_cols={0},
    )
    y += gap

    # Solo / Online Quick Callout Box
    y = draw_box_paragraphs(
        d, x, y, w,
        [
            "【雙人對戰 ＆ 單人離線 AI 提示】本劇本全面取消繁瑣天氣骰表與敵方盲抽辨識表：雙人對戰可直接依左頁雙方明牌長軌跡開局；實體單人遊玩時任選紅方或國方，並翻開 P.02《通用離線單人 AI 決策卡》依優先序操作對手即可；線上網頁版則由內建智慧戰術 AI 自動接管任一非玩家方，隨時一鍵切換陣營或雙人同機！",
        ],
        bg=AMBER_BG, border_col=GOLD, font=f_hei(fs_body - 2), line_h=lh_body - 3, pad_y=18, text_col=BORDER,
    )

    footer(d, f"《四渡赤水》v4.0 劇本書｜劇本 {sc['num']:02d}（{sc['code']}）右頁：特殊規則、統一紅方淨分與五階戰後簡報")
    return im, y


def render_auto_fit(render_fn, sc, page_no):
    for mode in (0, 1, 2, 3, 4):
        im, y_end = render_fn(sc, page_no, scale_mode=mode)
        if y_end <= PH - 112:
            return im, y_end, mode
    raise RuntimeError(f"Page {page_no} (Scenario {sc['num']}) overflowed even at mode 4: y_end={y_end}")


def main():
    data = json.loads(DATA_JSON.read_text(encoding="utf-8"))
    pages = []

    im1, y1 = build_page1_toc(data)
    pages.append(("solo_p01.png", im1))
    print(f"Page 01 (TOC): max_y={y1} / {PH - 110}")

    im2, y2 = build_page2_terminology(data)
    pages.append(("solo_p02.png", im2))
    print(f"Page 02 (Terminology): max_y={y2} / {PH - 110}")

    for sc in data["scenarios"]:
        p_left = 2 * sc["num"] + 1
        p_right = 2 * sc["num"] + 2
        im_l, yl, ml = render_auto_fit(render_scenario_left_page, sc, p_left)
        im_r, yr, mr = render_auto_fit(render_scenario_right_page, sc, p_right)
        pages.append((f"solo_p{p_left:02d}.png", im_l))
        pages.append((f"solo_p{p_right:02d}.png", im_r))
        print(f"Scenario {sc['num']:02d} ({sc['code']}): Left P.{p_left:02d} y={yl} (mode {ml}) | Right P.{p_right:02d} y={yr} (mode {mr})")

    pdf_path = OUT_DIR / "四渡赤水_單人劇本書_12劇本_A4_300DPI.pdf"
    c = rl_canvas.Canvas(str(pdf_path), pagesize=A4)
    apw, aph = A4
    for fname, img in pages:
        p = PAGES_DIR / fname
        img.save(p, optimize=False)
        c.drawImage(str(p), 0, 0, width=apw, height=aph, preserveAspectRatio=False)
        c.showPage()
    c.save()
    print(f"SOLITAIRE SCENARIO BOOK DONE: {pdf_path} ({len(pages)} pages)")


if __name__ == "__main__":
    main()
