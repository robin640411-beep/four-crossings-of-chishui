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
        "《四渡赤水》單人劇本書（全 12 劇本）",
        "仿 GMT《大西洋追逐戰》單人敘事體例｜非時序縱隊規模進階｜四色 15 木條・收束點圓柱・10mm 兵力木塊・跨河擲骰制",
        badge_text="v2.4 單人劇本集",
        badge_bg=RED,
    )
    x, w = 86, PW - 172
    y = 224

    y = section_bar(d, x, y, w, "一、編排理念：為何打破時間順序？依「參戰縱隊數量」由少至多進階", accent=RED, h=50, font_sz=28)
    y = draw_box_paragraphs(
        d, x, y, w,
        [intro["why_non_chronological"]],
        bg=RED_SOFT, border_col=RED, font=f_hei(23), line_h=35, pad_y=18,
    )

    y += 24
    y = section_bar(d, x, y, w, "二、全 12 個單人劇本總目錄（全劇本開放 375 格全圖自由機動・以勝利目標自然約束）", accent=BLUE, h=50, font_sz=28)
    toc_rows = []
    for sc in scenarios:
        p_cnt = len(sc["setup"]["player_tfs"])
        e_cnt = len(sc["setup"]["enemy_tfs"])
        p_short = "國方" if "國方" in sc["player_side"] else "紅方"
        kind_short = "換邊假想" if "換邊" in sc["kind"] else ("歷史假想" if "假想" in sc["kind"] else "史實拆分")
        area_s = sc["theater_focus"].replace("（全圖 375 格自由機動）", "")
        pg_s = f"P.{2*sc['num']+1:02d}–{2*sc['num']+2:02d}"
        toc_rows.append([
            f"劇本 {sc['num']:02d}",
            sc["code"],
            sc["title"],
            sc["date"].replace("1935 年 ", ""),
            kind_short,
            p_short,
            f"{p_cnt} vs {e_cnt} 隊",
            area_s,
            pg_s,
        ])

    y = draw_table(
        d, x, y,
        [150, 120, 560, 290, 160, 150, 170, 548, 160],
        ["編號", "代號", "劇本名稱", "1935 年時空", "性質", "操控方", "縱隊規模", "主戰場焦點（全圖 375 格開放）", "頁碼"],
        toc_rows,
        header_bg=BORDER, font_sz=21, line_h=30, pad_y=13, first_col_color=RED, hdr_h=48,
        center_cols={0, 1, 4, 5, 6, 8},
    )

    y += 26
    y = section_bar(d, x, y, w, "三、四大戰役系列結構（每場戰役拆出 3 個劇本：局部切面 × 歷史假想）", accent=GREEN, h=50, font_sz=28)
    s_rows = [[t.split("（")[0], "（" + t.split("（")[1] if "（" in t else "", desc] for t, desc in intro["series_notes"]]
    y = draw_table(
        d, x, y,
        [270, 470, 1568],
        ["戰役系列", "收錄劇本編號", "歷史舞台與核心假想命題"],
        s_rows,
        header_bg=GREEN, font_sz=22, line_h=32, pad_y=14, first_col_color=GREEN, hdr_h=46,
    )

    assert y <= PH - 110, f"Page 1 overflow: y={y}"
    footer(d, "《四渡赤水》單人劇本書 P.01｜建議從劇本 01（單一輕騎縱隊）依序挑戰至劇本 12（四省合圍全圖開放沙盒）")
    return im, y


def build_page2_terminology(data):
    intro = data["intro"]
    im, d = make_page(
        2,
        "單人遊戲總則與核心用語",
        "完全對齊《大西洋追逐戰》虛擬對手（Imaginary Opponent）、未辨識縱隊與戰後簡報表規則",
        badge_text="單人核心規則",
        badge_bg=BLUE,
    )
    x, w = 86, PW - 172
    y = 224

    y = section_bar(d, x, y, w, "一、單人遊戲專用術語（劇本行動表指示以【括號】標示下列判準）", accent=RED, h=50, font_sz=28)
    term_rows = [[t, desc] for t, desc in intro["terminology"]]
    y = draw_table(
        d, x, y,
        [460, 1848],
        ["單人遊戲用語", "虛擬對手（AI）執行判準與跨河／未辨識處理細則"],
        term_rows,
        header_bg=RED, font_sz=21, line_h=30, pad_y=12, first_col_color=RED, hdr_h=46,
    )

    y += 22
    y = section_bar(d, x, y, w, "二、單人劇本快速設置與配件核對提示", accent=BLUE, h=50, font_sz=28)
    tips = [
        "1. 全圖 375 格自由機動與勝利目標約束：本遊戲所有劇本一律開放整張橫式 A1 版圖（全 375 格）自由迂迴，不設任何人工邊界框線！玩家與虛擬對手皆可靈活運用全圖山脈與渡口穿插，純由各劇本之【勝利目標（VP 獎懲）】、每支縱隊 15 根木條的延伸半徑與行動表任務節奏自然約束動線。",
        "2. 四色 15 根木條與收束點（圓柱）鐵律：每支縱隊（無論已辨識或未辨識）配備 15 根木條與 1 枚同色木製圓柱（代表「收束點」，算 0 段）。若虛擬對手某縱隊已鋪滿 15 根木條卻被行動表要求繼續鋪設軌跡，自動改為由該縱隊執行「休整收攏」收尾；收攏至僅剩 1 格時移除木條改放圓柱。",
        "3. v3.4 時間推移移動力與江河跨越鐵律：鋪設軌跡不花 MP（大江無橋嚴禁跨越，僅赤水河可無橋涉水）。時間推移拔除端點木條時：過橋／渡口固定 1 MP（免擲 1d6）；高度變化（不分上下山）或標示山峰格（L4–L7）無路 2 MP、沿道路 1 MP；同高非山峰無路 1 MP、沿道路 0.5 MP（相鄰格邊有公路穿過即算沿路）。唯有軌跡涉過無橋赤水河段時，才改擲純 1d6 作為可用 MP！",
        "4. 雙方換邊與戰後簡報表：多數劇本扮演紅方，劇本 #06（保衛貴陽）與劇本 #11（金沙江封鎖戰）則換邊扮演國方圍堵未辨識紅軍軌跡！結束時合計 VP 查閱右頁底部的五階《戰後簡報表》，讀出你的戰果如何改寫歷史。",
    ]
    y = draw_box_paragraphs(
        d, x, y, w, tips, bg=BLUE_SOFT, border_col=BLUE, font=f_hei(21), line_h=31, pad_y=14,
    )

    assert y <= PH - 110, f"Page 2 overflow: y={y}"
    footer(d, "《四渡赤水》單人劇本書 P.02｜單人遊戲核心用語與未辨識縱隊迷霧規則")
    return im, y


def render_scenario_left_page(sc, page_no, scale_mode=0):
    """scale_mode 0 = normal fonts, 1 = slightly tighter, 2 = compact for 6v6 large scenarios."""
    is_kmt = "國方" in sc["player_side"]
    is_hypo = "假想" in sc["kind"]
    badge = "換邊扮演國方" if is_kmt else ("歷史假想劇本" if is_hypo else "史實局部劇本")
    b_col = BLUE if is_kmt else (GOLD if is_hypo else GREEN)
    h_bg = (30, 48, 76) if is_kmt else (48, 38, 30)

    im, d = make_page(
        page_no,
        f"劇本 {sc['num']:02d}（{sc['code']}）：{sc['title']}",
        f"{sc['date']} ｜ {sc['scale_tag']}",
        header_bg=h_bg,
        badge_text=badge,
        badge_bg=b_col,
    )
    x, w = 86, PW - 172
    y = 220

    fs_body = [23, 21, 19, 18][scale_mode]
    lh_body = [34, 30, 27, 24][scale_mode]
    fs_tbl = [21, 20, 18, 17][scale_mode]
    lh_tbl = [30, 27, 24, 22][scale_mode]
    py_tbl = [10, 8, 6, 5][scale_mode]
    bar_h = [48, 44, 40, 36][scale_mode]
    gap = [18, 14, 11, 8][scale_mode]

    # Epigraph quote
    y = draw_box_paragraphs(
        d, x, y, w, [sc["epigraph"]],
        bg=AMBER_BG, border_col=GOLD, font=f_song(fs_body), line_h=lh_body, pad_y=10, text_col=BORDER,
    )
    y += gap

    # Scene & Objective
    y = section_bar(d, x, y, w, "一、戰役場景與作戰目標", accent=RED if not is_kmt else BLUE, h=bar_h, font_sz=24)
    y = draw_box_paragraphs(
        d, x, y, w,
        [f"【場景】{sc['scene']}", f"【目標】{sc['objective']}"],
        bg=(252, 249, 242), border_col=BORDER, font=f_hei(fs_body), line_h=lh_body, pad_y=10,
    )
    y += gap

    # Set-Up Overview
    su = sc["setup"]
    y = section_bar(d, x, y, w, f"二、開局設置｜操控陣營：{sc['player_side']}", accent=BORDER, h=bar_h, font_sz=24)
    su_lines = [
        f"▪ 主動權：{su['initiative']}　｜　整編狀態：{su['zhaxi']}",
        f"▪ 使用地圖區域：{su['map_area']}",
        f"▪ 標記設置：{su['markers']}",
        f"▪ 增援與專屬配置：{su['reinforcements']}",
    ]
    y = draw_box_paragraphs(
        d, x, y, w, su_lines,
        bg=BLUE_SOFT if is_kmt else RED_SOFT, border_col=BLUE if is_kmt else RED,
        font=f_hei(fs_body - 1), line_h=lh_body - 1, pad_y=9,
    )
    y += gap

    # Player TFs Table
    p_rows = [[tf["slot"], tf["stick"], tf["pos"], tf["form"], tf["leaders"], tf["cubes"], tf["mp"]] for tf in su["player_tfs"]]
    y = draw_table(
        d, x, y,
        [140, 175, 470, 380, 495, 348, 300],
        ["我方槽位", "木條(上限)", "起始格號與地名", "起始形態", "配屬將領(戰術值)", "10mm 木塊", "陸地 MP"],
        p_rows,
        header_bg=BLUE if is_kmt else RED, font_sz=fs_tbl, line_h=lh_tbl, pad_y=py_tbl,
        first_col_color=BLUE if is_kmt else RED, hdr_h=36, center_cols={0, 1, 5, 6},
    )
    y += gap

    # Enemy TFs Table
    e_rows = [[tf["slot"], tf["stick"], tf["pos"], tf["form"], tf["leaders"], tf["cubes"]] for tf in su["enemy_tfs"]]
    y = draw_table(
        d, x, y,
        [140, 175, 520, 440, 505, 528],
        ["敵方槽位", "木條(上限)", "敵方起始位置", "起始形態", "敵方將領算子", "10mm 木塊與移動力"],
        e_rows,
        header_bg=RED if is_kmt else BLUE, font_sz=fs_tbl, line_h=lh_tbl, pad_y=py_tbl,
        first_col_color=RED if is_kmt else BLUE, hdr_h=36, center_cols={0, 1},
    )
    y += gap

    # The End & Special Instructions
    y = section_bar(d, x, y, w, "三、結束條件與劇本特殊指示", accent=GREEN, h=bar_h, font_sz=24)
    sp_lines = [f"【結束條件】{sc['the_end']}"] + [f"{i}. {sr}" for i, sr in enumerate(sc["special_rules"], 1)]
    y = draw_box_paragraphs(
        d, x, y, w, sp_lines,
        bg=GREEN_SOFT, border_col=GREEN, font=f_hei(fs_body - 1), line_h=lh_body - 1, pad_y=10,
    )

    footer(d, f"《四渡赤水》單人劇本書｜劇本 {sc['num']:02d}（{sc['code']}）左頁：場景、設置與特殊規則")
    return im, y


def render_scenario_right_page(sc, page_no, scale_mode=0):
    is_kmt = "國方" in sc["player_side"]
    opp_name = "紅方虛擬對手" if is_kmt else "國方虛擬對手"
    h_bg = (30, 48, 76) if is_kmt else (48, 38, 30)

    im, d = make_page(
        page_no,
        f"劇本 {sc['num']:02d}（{sc['code']}）：行動表・辨識表・戰後簡報",
        f"《{sc['title']}》｜{opp_name}AI 決策表與五階敘事結局",
        header_bg=h_bg,
        badge_text=f"{sc['code']} 檢表頁",
        badge_bg=BORDER,
    )
    x, w = 86, PW - 172
    y = 220

    fs_tbl = [22, 20, 19, 17][scale_mode]
    lh_tbl = [31, 28, 26, 22][scale_mode]
    py_tbl = [9, 7, 6, 4][scale_mode]
    bar_h = [48, 44, 40, 36][scale_mode]
    gap = [18, 14, 10, 8][scale_mode]

    # Action Table
    at = sc["action_table"]
    y = section_bar(d, x, y, w, f"四、{opp_name}行動表（依「{at['col_header']}」查欄）", accent=RED if is_kmt else BLUE, h=bar_h, font_sz=24)
    y = draw_box_paragraphs(
        d, x, y, w, [f"▪ 行動表擲骰修正：{at['modifiers']}"],
        bg=AMBER_BG, border_col=GOLD, font=f_hei(fs_tbl), line_h=lh_tbl, pad_y=6,
    )
    y += 6
    at_rows = [[r[0], r[1], r[2], r[3]] for r in at["rows"]]
    y = draw_table(
        d, x, y,
        [200, 702, 703, 703],
        ["擲 1d6", at["cols"][0], at["cols"][1], at["cols"][2]],
        at_rows,
        header_bg=RED if is_kmt else BLUE, font_sz=fs_tbl, line_h=lh_tbl, pad_y=py_tbl,
        first_col_color=RED if is_kmt else BLUE, hdr_h=38, center_cols={0, 1, 2, 3},
    )
    y += 6
    code_rows = [[c_k, c_v] for c_k, c_v in at["codes"]]
    y = draw_table(
        d, x, y,
        [350, 1958],
        ["行動代碼", "虛擬對手選隊優先序、路線、跨河擲骰與時間推移收尾細則"],
        code_rows,
        header_bg=BORDER, font_sz=fs_tbl - 1, line_h=lh_tbl - 1, pad_y=py_tbl,
        first_col_color=BLUE if not is_kmt else RED, hdr_h=34,
    )
    y += gap

    # Identify TF Table
    idt = sc["identify_table"]
    y = section_bar(d, x, y, w, f"五、{idt['title']}", accent=BORDER, h=bar_h, font_sz=23)
    id_rows = [[r[0], r[1], r[2]] for r in idt["rows"]]
    y = draw_table(
        d, x, y,
        [160, 1074, 1074],
        idt["headers"],
        id_rows,
        header_bg=BORDER, font_sz=fs_tbl - 1, line_h=lh_tbl - 1, pad_y=py_tbl,
        first_col_color=RED, hdr_h=34, center_cols={0},
    )
    y += 4
    d.text((x + 8, y + 2), clean("註：" + idt["note"]), font=f_hei(fs_tbl - 2), fill=MUTED)
    y += lh_tbl + gap - 2

    # Scoring & Debriefing Table
    y = section_bar(d, x, y, w, f"六、判定結果（VP 計分）與《{sc['code']} 戰後簡報表》", accent=GREEN, h=bar_h, font_sz=23)
    y = draw_box_paragraphs(
        d, x, y, w, [f"▪ {s}" for s in sc["scoring"]],
        bg=GREEN_SOFT, border_col=GREEN, font=f_hei(fs_tbl - 1), line_h=lh_tbl - 1, pad_y=7,
    )
    y += 6
    db_rows = [[vp, txt] for vp, txt in sc["debriefing"]]
    y = draw_table(
        d, x, y,
        [240, 2068],
        ["總計 VP", "戰後簡報與歷史後續（由上而下：位置愈高代表戰果愈成功）"],
        db_rows,
        header_bg=RED if not is_kmt else BLUE, font_sz=fs_tbl - 1, line_h=lh_tbl - 1, pad_y=py_tbl,
        first_col_color=RED if not is_kmt else BLUE, hdr_h=36, center_cols={0},
    )

    footer(d, f"《四渡赤水》單人劇本書｜劇本 {sc['num']:02d}（{sc['code']}）右頁：行動表、辨識表與戰後簡報")
    return im, y


def render_auto_fit(render_fn, sc, page_no):
    for mode in (0, 1, 2, 3):
        im, y_end = render_fn(sc, page_no, scale_mode=mode)
        if y_end <= PH - 112:
            return im, y_end, mode
    raise RuntimeError(f"Page {page_no} (Scenario {sc['num']}) overflowed even at mode 3: y_end={y_end}")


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
