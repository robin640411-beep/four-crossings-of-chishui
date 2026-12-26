#!/usr/bin/env python3
"""Render crisp 300 DPI 6-page A4 Portrait Player Aid Suite (2480 x 3508 px) for 《四渡赤水》 v2.4:
  Core Mechanics:
    - Four-Color 25x5mm Wooden Sticks (15 per Task Force) + Four-Color Ø12mm Wooden Cylinders (1 per Task Force = 收束點):
        Red = 紅軍正規, Black = 紅軍游擊, Blue = 國軍中央軍, White = 地方軍閥
    - NO Unit Counters, NO Weather System, NO Event Cards!
    - Initiative Tally = 主動權失敗計數（每次奪取／爭奪主動權失敗 +1；主動權易手立即歸 0）
    - Leader Counters + 10mm Wooden Cubes = Troop Strength, Firepower, HP & Movement Points:
        陸地公式 MP = max(2, 7 - 木塊數 N)   [扎西 1206 整編後紅木條正規軍 +1 MP]
        平地／下山／公路上山 = 1 MP ｜ 無公路上山 = 2 MP （黑木條游擊隊上山亦 1 MP）
    - River Crossing (跨河鋪設軌跡 & 跨河減少舊岸軌跡):
        取代原版壞天氣，改擲 1d6 (+1 輕兵 / 0 標準 / -1 重兵，保底 1 MP) 作為本次渡河 MP！

  Pages:
    Page 1 (aid_p01_control_battle.png): 戰役控制軌、主動權失敗計數軌、八大重鎮城防框、三區木塊山地野戰板
    Page 2 (aid_p02_action_tables.png):  五大行動檢表、10mm 木塊移動力公式表、跨河擲 1d6 渡河表、25 渡口奪船表
    Page 3 (aid_p03_display.png):        四色木條・收束點圓柱座・10mm 木塊縱隊展示板（含各縱隊專屬圓柱停放區！）
    Page 4 (aid_p04_actions_terrain.png):九大行動選單、通用修正／結果、八級高程 MP 規則與主動權失敗計數規則
    Page 5 (aid_p05_ai_campaigns.png):   單人 AI 開放戰略追剿表、20 將領特技與 12 單人劇本總表
    Page 6 (aid_p06_counters.png):       實物尺寸 22mm「純將領算子（20 位）」＋ 全中文戰術狀態標記剪裁頁
"""
import math
import random
import re
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas as rl_canvas

import counter_artwork as ca

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "05_原型與輸出"
PORTRAIT_DIR = OUT_DIR / "portraits"
OUT_DIR.mkdir(parents=True, exist_ok=True)

PW, PH = 2480, 3508
TOTAL_PAGES = 6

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
GOLD_LIGHT = (236, 202, 124)
RED = (164, 32, 26)
RED_BG = (246, 224, 218)
BLACK_STICK = (38, 36, 34)
BLACK_BG = (230, 226, 220)
BLUE = (24, 68, 128)
BLUE_BG = (222, 232, 244)
WHITE_WARLORD = (108, 96, 78)
WHITE_BG = (248, 245, 238)
GREEN = (52, 98, 58)
ROW_ALT = (238, 231, 214)
NO_START = set("，。、；：！？）」』】》.,;:!?)")


def clean(s):
    if not s:
        return ""
    return (
        s.replace("\u30fb", "｜")
        .replace("・", "｜")
        .replace("•", "▪")
        .replace("↔", "—")
    )


def draw_bold(d, pos, text, font, fill, anchor=None):
    kw = {"anchor": anchor} if anchor else {}
    t = clean(text)
    d.text(pos, t, font=font, fill=fill, **kw)
    d.text((pos[0] + 1, pos[1]), t, font=font, fill=fill, **kw)


def wrap_text(d, text, font, max_w):
    text = clean(text)
    tokens = re.findall(r"[A-Za-z0-9+\-–—./≤≥×=]+|\s+|.", text)
    lines, cur = [], ""
    for tok in tokens:
        if tok == "\n":
            lines.append(cur)
            cur = ""
            continue
        if d.textlength(cur + tok, font=font) <= max_w:
            cur += tok
        elif tok in NO_START and cur.strip() and len(cur) > 1:
            m_ascii = re.search(r"[（(\[【]?[A-Za-z0-9+\-./]+$", cur)
            if m_ascii and m_ascii.start() > 0:
                lines.append(cur[: m_ascii.start()].rstrip())
                cur = cur[m_ascii.start() :] + tok
            else:
                lines.append(cur[:-1].rstrip())
                cur = cur[-1] + tok
        else:
            if cur.strip():
                lines.append(cur.rstrip())
            cur = tok.lstrip()
    if cur:
        lines.append(cur)
    return lines or [""]


def make_page(page_no, title, subtitle):
    rng = random.Random(page_no * 107)
    base_c = (246, 241, 228)
    tw, th = PW // 8, PH // 8
    r0, g0, b0 = base_c
    px = [
        (max(0, min(255, r0 + v)), max(0, min(255, g0 + v)), max(0, min(255, b0 + v)))
        for v in (rng.randint(-5, 5) for _ in range(tw * th))
    ]
    tex = Image.new("RGB", (tw, th))
    tex.putdata(px)
    im = tex.resize((PW, PH), Image.Resampling.BILINEAR)
    d = ImageDraw.Draw(im)
    d.rectangle([48, 48, PW - 49, PH - 49], outline=BORDER, width=5)
    d.rectangle([62, 62, PW - 63, PH - 63], outline=GOLD, width=2)
    d.rectangle([80, 80, PW - 80, 208], fill=(48, 38, 30), outline=GOLD, width=3)
    draw_bold(d, (114, 126), title, f_song(50), (255, 248, 228), anchor="lm")
    d.text((114, 178), clean(subtitle), font=f_hei(22), fill=GOLD_LIGHT, anchor="lm")
    d.text((PW - 114, 144), f"第 {page_no} / {TOTAL_PAGES} 頁", font=f_hei(25), fill=(246, 238, 218), anchor="rm")
    return im, d


def section_bar(d, x, y, w, title, accent=BLUE):
    d.rectangle([x, y, x + w, y + 50], fill=accent)
    d.rectangle([x, y, x + 14, y + 50], fill=GOLD_LIGHT)
    draw_bold(d, (x + 28, y + 25), title, f_song(29), (255, 250, 238), anchor="lm")
    return y + 56


def draw_table(d, x, y, col_widths, headers, rows, header_bg=BORDER, font_sz=20, line_h=28, pad_y=8, first_col_color=BLUE, hdr_h=44, center_cols=False):
    w = sum(col_widths)
    d.rectangle([x, y, x + w, y + hdr_h], fill=header_bg)
    cx = x
    for i, (h, cw) in enumerate(zip(headers, col_widths)):
        if center_cols:
            d.text((cx + cw // 2, y + hdr_h // 2), clean(h), font=f_hei(font_sz + 1), fill=(252, 246, 232), anchor="mm")
        else:
            d.text((cx + 12, y + hdr_h // 2), clean(h), font=f_hei(font_sz + 1), fill=(252, 246, 232), anchor="lm")
        if i > 0:
            d.line([(cx, y), (cx, y + hdr_h)], fill=(126, 112, 96), width=1)
        cx += cw
    cy = y + hdr_h
    for ri, row in enumerate(rows):
        wrapped = []
        max_lines = 1
        for ci, (cell, cw) in enumerate(zip(row, col_widths)):
            fn = f_song(font_sz) if (ci == 0 and not center_cols) else f_hei(font_sz)
            ls = wrap_text(d, cell, fn, cw - 20)
            wrapped.append((ls, fn))
            max_lines = max(max_lines, len(ls))
        rh = max(38, max_lines * line_h + pad_y * 2)
        if ri % 2 == 1:
            d.rectangle([x, cy, x + w, cy + rh], fill=ROW_ALT)
        d.line([(x, cy + rh), (x + w, cy + rh)], fill=(192, 180, 158), width=1)
        cx = x
        for ci, ((ls, fn), cw) in enumerate(zip(wrapped, col_widths)):
            tc = first_col_color if ci == 0 else INK
            if center_cols:
                d.text((cx + cw // 2, cy + rh // 2), ls[0], font=fn, fill=tc, anchor="mm")
            else:
                bh = len(ls) * line_h
                ty = cy + (rh - bh) // 2
                for line in ls:
                    d.text((cx + 12, ty), line, font=fn, fill=tc)
                    ty += line_h
            if ci > 0:
                d.line([(cx, cy), (cx, cy + rh)], fill=(204, 194, 174), width=1)
            cx += cw
        cy += rh
    d.rectangle([x, y, x + w, cy], outline=BORDER, width=2)
    return cy


def footer(d, txt):
    d.line([(84, PH - 96), (PW - 84, PH - 96)], fill=GOLD, width=2)
    d.text((PW // 2, PH - 72), clean(txt), font=f_hei(19), fill=MUTED, anchor="mm")


# ============================================================
# PAGE 1: CAMPAIGN TRACKS, INITIATIVE FAILURE TALLY, CITY BOXES & CUBE BATTLE BOARD
# ============================================================
def build_page1():
    im, d = make_page(1, "戰役控制軌｜城防框｜木塊山地野戰板", "無天氣・無事件卡｜每縱隊 15 木條＋1 收束點圓柱｜10mm 木塊決定移動力與火力")
    x, w = 86, PW - 172
    y = 226

    y = section_bar(d, x, y, w, "一、戰役四階段軌｜移動力與跨河公式｜主動權失敗計數軌｜勝利分數軌（VP）", accent=BORDER)
    y += 8

    pw_box = (w - 18) * 56 // 100
    wx_box = w - pw_box - 18
    d.rectangle([x, y, x + pw_box, y + 146], fill=(252, 248, 238), outline=BORDER, width=3)
    draw_bold(d, (x + 16, y + 26), "戰役階段／劇本進度軌（無天氣・無事件卡｜供記錄劇本進度或沙盒階段）", f_hei(18), INK, anchor="lm")
    phases = [
        ("I 封鎖長江", "開局～一渡/北渡"),
        ("II 圍剿黔北", "扎西整編～遵義"),
        ("III 調虎離山", "三四渡～貴陽/湘西"),
        ("IV 戰略突圍", "渡金沙/入川/會師"),
    ]
    pbw = (pw_box - 44) // 4
    for i, (pt, ps) in enumerate(phases):
        bx = x + 14 + i * (pbw + 6)
        d.rectangle([bx, y + 50, bx + pbw, y + 132], fill=RED_BG if i == 0 else (244, 238, 224), outline=RED if i == 0 else BORDER, width=2)
        draw_bold(d, (bx + pbw // 2, y + 78), pt, f_song(21), RED if i == 0 else INK, anchor="mm")
        d.text((bx + pbw // 2, y + 110), ps, font=f_hei(15), fill=MUTED, anchor="mm")

    # Right box: Core MP & River-Crossing Formula (v3.4)
    wx0 = x + pw_box + 18
    d.rectangle([wx0, y, wx0 + wx_box, y + 146], fill=(252, 244, 228), outline=RED, width=3)
    draw_bold(d, (wx0 + 16, y + 26), "v3.4 鋪設軌跡（免 MP）＆ 移除軌跡（高度變化／山峰／道路 0.5 MP）", f_song(19), RED, anchor="lm")
    d.text((wx0 + 16, y + 60), clean("▪ 鋪軌免 MP（≤15根・保權）；大江禁無橋越，僅赤水河可無橋涉水跨河"), font=f_hei(16), fill=INK, anchor="lm")
    d.text((wx0 + 16, y + 92), clean("▪ 過橋渡口固定 1MP；變高/山峰(L4-7) 2MP(沿路1MP)；同高平地 1MP(沿路0.5MP)"), font=f_hei(16), fill=BLUE, anchor="lm")
    d.text((wx0 + 16, y + 122), clean("▪ 走橋／渡口用木塊固定 MP；僅涉過無橋赤水河段時才改擲純 1d6 為 MP！"), font=f_hei(16), fill=RED, anchor="lm")
    y += 158

    # Initiative Failure Tally & VP Track
    tw_box = 720
    vw_box = w - tw_box - 18
    d.rectangle([x, y, x + tw_box, y + 122], fill=(252, 248, 238), outline=BORDER, width=3)
    draw_bold(d, (x + 18, y + 24), "主動權失敗計數軌（每次奪權／爭權失敗 +1；主動權易手歸 0）", f_hei(18), RED, anchor="lm")
    tbw = (tw_box - 56) // 7
    for k in range(7):
        bx = x + 16 + k * (tbw + 4)
        d.rectangle([bx, y + 46, bx + tbw, y + 108], fill=(244, 238, 224), outline=BORDER, width=2)
        d.text((bx + tbw // 2, y + 77), f"+{k}" if k > 0 else "0", font=f_num(25), fill=RED if k >= 3 else INK, anchor="mm")

    vx0 = x + tw_box + 18
    d.rectangle([vx0, y, vx0 + vw_box, y + 122], fill=(252, 248, 238), outline=GOLD, width=3)
    draw_bold(d, (vx0 + 18, y + 24), "戰役勝利分數軌 VP（打掉國軍每顆木塊 +1 VP、滅隊 +2 VP；大戰役 ≥26 VP 為 S 級）", f_hei(18), INK, anchor="lm")
    vbw = (vw_box - 84) // 13
    vp_cells = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "+10", "+20", "+30"]
    for i, vl in enumerate(vp_cells):
        bx = vx0 + 16 + i * (vbw + 4)
        is_ten = vl.startswith("+")
        d.rectangle([bx, y + 46, bx + vbw, y + 108], fill=(248, 234, 196) if is_ten else (244, 238, 224), outline=GOLD if is_ten else BORDER, width=2)
        d.text((bx + vbw // 2, y + 77), vl, font=f_num(23), fill=RED if is_ten else INK, anchor="mm")
    y += 138

    # 2. Eight Off-Map City Garrison Boxes
    y = section_bar(d, x, y, w, "二、八大重鎮城防停駐格框（駐城收束點縱隊之將領與 10mm 兵力木塊可置此）", accent=BLUE)
    y += 8
    cities = [
        ("重慶 1602", "行營／航空基地｜L0 淺綠盆地", BLUE),
        ("貴陽 1610", "行營／航空基地｜L3 黔中高原", BLUE),
        ("昆明 0515", "滇軍總部／航空基地｜L5", BLUE),
        ("遵義 1708", "黔北戰略核心｜L2 高原", RED),
        ("宜賓 1104", "川江渡口重鎮｜L0 淺綠盆地", BORDER),
        ("瀘州 1304", "川江渡口重鎮｜L0 淺綠盆地", BORDER),
        ("內江 1201", "北渡入川會師目標｜L0 盆地", RED),
        ("銅仁 2407", "東出湘西會師目標｜L1 河谷", RED),
    ]
    cw4 = (w - 48) // 4
    ch4 = 182
    for idx, (cname, csub, ccol) in enumerate(cities):
        gc, gr = idx % 4, idx // 4
        bx = x + gc * (cw4 + 16)
        by = y + gr * (ch4 + 12)
        d.rectangle([bx, by, bx + cw4, by + ch4], fill=(252, 248, 240), outline=ccol, width=3)
        d.rectangle([bx, by, bx + cw4, by + 44], fill=ccol)
        draw_bold(d, (bx + 14, by + 22), cname, f_song(23), (255, 250, 238), anchor="lm")
        d.text((bx + 14, by + 64), csub, font=f_hei(17), fill=MUTED, anchor="lm")
        d.rectangle([bx + 14, by + 84, bx + cw4 - 14, by + ch4 - 12], fill=(245, 239, 226), outline=(188, 174, 152), width=1)
        d.text((bx + cw4 // 2, by + 128), "將領算子 ＋ 10mm 兵力木塊駐防區", font=f_hei(16), fill=(150, 136, 116), anchor="mm")
    y += 2 * ch4 + 28

    # 3. 3-Zone Mountain Battle Board (Leader + 10mm Cube Combat!)
    y = section_bar(d, x, y, w, "三、三區山地野戰板（將領算子 ＋ 10mm 兵力木塊直接入區對決｜一般最多 3 輪／≥5級山霧格 2 輪）", accent=RED)
    y += 8

    d.rectangle([x, y, x + w, y + 74], fill=(250, 246, 236), outline=BORDER, width=2)
    draw_bold(d, (x + 20, y + 37), "野戰輪次軌：", f_song(24), INK, anchor="lm")
    rbw = 438
    for i, rlbl in enumerate(["第 1 輪（關隘守方自動掩護 -1）", "第 2 輪（≥5級永久山霧格結束）", "第 3 輪（一般地形野戰結束）"]):
        bx = x + 198 + i * (rbw + 16)
        d.rectangle([bx, y + 12, bx + rbw, y + 62], fill=RED_BG if i >= 1 else (242, 236, 220), outline=RED if i >= 1 else BORDER, width=2)
        d.text((bx + rbw // 2, y + 37), rlbl, font=f_hei(19), fill=RED if i >= 1 else INK, anchor="mm")
    d.text((x + w - 18, y + 37), "每輪序：1.火力 → 2.穿插 → 3.機動 → 4.脫離", font=f_hei(19), fill=BLUE, anchor="rm")
    y += 88

    zw = int(w * 0.56)
    zones = [
        ("國軍外圍區", "野戰開局部署藍／白木塊與將領｜全隊在此脫離 +2", (218, 229, 242), BLUE, 224),
        ("國軍前沿區", "可分派部分木塊推進前沿，留部分木塊在外圍掩護", (230, 238, 247), BLUE, 208),
        ("共同貼近區", "近身肉搏！擲 3d6 取高 2 ＋ 木塊數(上限+4) ＋ 將領值", (248, 230, 204), GOLD, 228),
        ("紅軍前沿區", "林彪／彭德懷／陳賡／羅炳輝在此或貼近區可發動穿插", (246, 224, 218), RED, 208),
        ("紅軍外圍區", "野戰開局部署紅／黑木塊與將領｜軍委縱隊優先留此", (242, 212, 206), RED, 224),
    ]
    zy = y
    for ztitle, zhint, zbg, zcol, zh in zones:
        d.rectangle([x, zy, x + zw, zy + zh], fill=zbg, outline=zcol, width=4)
        d.rectangle([x, zy, x + zw, zy + 44], fill=zcol)
        draw_bold(d, (x + 16, zy + 22), ztitle, f_song(23), (255, 250, 238), anchor="lm")
        d.text((x + zw - 14, zy + 22), clean(zhint), font=f_hei(16), fill=(252, 244, 228), anchor="rm")
        zy += zh + 14

    rx = x + zw + 20
    rw = w - zw - 20
    d.rectangle([rx, y, rx + rw, zy - 14], fill=(252, 248, 238), outline=BORDER, width=3)
    d.rectangle([rx, y, rx + rw, y + 46], fill=BORDER)
    draw_bold(d, (rx + 18, y + 23), "木塊與將領野戰結算表（1 命中 ＝ 移除 1 顆木塊）", f_song(23), (255, 250, 238), anchor="lm")

    ry = y + 62
    rules_blocks = [
        ("1. 梯隊分堆編組 ＆ 四段射程骰制（方案 A）", [
            "▪ 進場：將 10mm 木塊按每 3 顆一組（餘 1–2 顆自成 1 組）分堆為「戰鬥梯隊」！",
            "▪ 遠—遠＝極遠（3d6取低2）｜遠—近 或 遠—貼近＝遠距（標準 2d6！）",
            "▪ 近—近＝近距（標準 2d6）｜近—貼近 或 貼近—貼近＝貼近（3d6取高2！）",
        ], BLUE),
        ("2. 每梯隊火力射擊（1 命中 ＝ 拔目標梯隊 1 顆木塊）", [
            "▪ 總和 ＝ 射程骰 ＋ 該梯隊木塊數(+1~+3) ＋ 藍塊遠距(+1) − 黑塊(-1) ＋ 將領(主力隊)",
            "▪ 修正：軍閥本省主力 +1｜目標 MP=2 重兵靶大 +1｜攻/守掩護各 -1（築碉 -2）",
            "▪ ≤ 8：落空 ｜ 9 – 11：拔敵梯隊 1 顆木塊 ｜ ≥ 12：拔敵梯隊 2 顆木塊！",
        ], RED),
        ("3. 近戰穿插（貼近區／紅軍名將近區，未掩護，每隊限 1 次）", [
            "▪ 擲 2d6 ＋ 目標慢速(+1/+2，無視掩護)：10 拔 1 塊 ｜ ≥ 11 直接拔 2 顆木塊！",
        ], RED),
        ("4. 梯隊機動（慢速方先動！）＆ 脫離戰鬥（≥ 9）", [
            "▪ 機動：固定 MP 較慢方先移動所有梯隊（移相鄰 1 區＋可放掩護 -1），快速方後動！",
            "▪ 脫離：2d6（全在遠區+2、敵在近/貼近-1、己較慢-1、董振堂+2）≥ 9 全員脫離；失敗可花迴避撤出遠區 1 梯隊。戰後雙方轉圓柱＋接觸 → 爭奪主動權",
        ], BLUE),
    ]
    for btitle, blines, bcol in rules_blocks:
        draw_bold(d, (rx + 16, ry), btitle, f_song(21), bcol)
        ry += 30
        for bl in blines:
            for wl in wrap_text(d, bl, f_hei(17), rw - 32):
                d.text((rx + 18, ry), wl, font=f_hei(17), fill=INK)
                ry += 24
        ry += 12

    footer(d, "《四渡赤水》玩家幫助卡 P.1｜收束點以同色木製圓柱表示（算 0 段），兵力以 10mm 木塊表示")
    return im


# ============================================================
# PAGE 2: FIVE CORE ACTION TABLES, 10MM CUBE MP TABLE & RIVER 1D6 TABLE
# ============================================================
def build_page2():
    im, d = make_page(2, "五大行動檢表｜木塊移動力｜無橋跨河擲骰表", "每縱隊上限 15 根木條＋1 枚收束點圓柱｜高度變化／山峰 2MP・沿路減半・過橋渡口 1MP・無橋跨河擲 1d6")
    x, w = 86, PW - 172
    y = 226
    half_w = (w - 24) // 2
    cw_6 = [200, 188, 188, 188, 188, 190]

    # Row 1: Sweep & Engage
    y1_l = section_bar(d, x, y, half_w, "一、搜索包抄表（結尾：奪取主動權）", accent=BLUE)
    y1_l = draw_table(
        d, x, y1_l + 4, cw_6,
        ["修正後2d6", "0 段", "1–4 段", "5–9 段", "10–15 段", "16+ 段"],
        [
            ["≤ 4", "EL", "EL", "EL", "MISS", "MISS"],
            ["5", "SH", "EL", "EL", "EL", "MISS"],
            ["6 – 7", "SIG", "SH", "EL", "EL", "EL"],
            ["8 – 9", "SIG", "SIG", "SH", "EL", "EL"],
            ["10 – 11", "SK", "SIG", "SIG", "SH", "EL"],
            ["12", "SK", "SK", "SIG", "SIG", "SH"],
            ["13+", "SK", "SK", "SK", "SIG", "SIG"],
        ],
        header_bg=BLUE, font_sz=20, line_h=27, pad_y=8, first_col_color=BLUE, center_cols=True,
    )
    d.text((x + 8, y1_l + 16), clean("▪ 0級淺綠盆地國軍搜索 +1｜觸發 SK 小戰(1輪)則結尾改爭奪主動權"), font=f_hei(17), fill=RED, anchor="lm")

    rx = x + half_w + 24
    y1_r = section_bar(d, rx, y, half_w, "二、圍殲伏擊表（結尾：爭奪主動權）", accent=RED)
    y1_r = draw_table(
        d, rx, y1_r + 4, cw_6,
        ["修正後2d6", "0 段", "1–4 段", "5–9 段", "10–13 段", "14+ 段"],
        [
            ["≤ 6", "CT", "MISS", "MISS", "MISS", "MISS"],
            ["7", "CLOS", "MISS", "MISS", "MISS", "MISS"],
            ["8", "BAT", "MISS", "MISS", "MISS", "MISS"],
            ["9", "BAT", "CLOS", "MISS", "MISS", "MISS"],
            ["10 – 11", "SURP", "BAT", "CLOS", "MISS", "MISS"],
            ["12", "SURP", "BAT", "CLOS", "CT", "MISS"],
            ["13+", "SURP", "SURP", "BAT", "CT", "CT"],
        ],
        header_bg=RED, font_sz=20, line_h=27, pad_y=8, first_col_color=RED, center_cols=True,
    )
    d.text((rx + 8, y1_r + 16), clean("▪ 目標必為同格敵方收束點（圓柱）｜CLOS 於己 MP > 敵 MP 時視同 BAT"), font=f_hei(17), fill=INK, anchor="lm")
    y = max(y1_l, y1_r) + 42

    # Row 2: Air Strike & Guerrilla Stealth Attack
    y2_l = section_bar(d, x, y, half_w, "三、空襲轟炸表（基地 ≤2 格常態可用｜爭奪主動權）", accent=(58, 78, 112))
    y2_l = draw_table(
        d, x, y2_l + 4, cw_6,
        ["修正後2d6", "0 段", "1–4 段", "5–9 段", "10–15 段", "16+ 段"],
        [
            ["≤ 6", "CT", "MISS", "MISS", "MISS", "MISS"],
            ["7", "Hvs+CT", "Hvs", "MISS", "MISS", "MISS"],
            ["8", "Hs+CT", "Hvs+CT", "Hvs", "MISS", "MISS"],
            ["9 – 10", "H+CT", "Hs+CT", "Hvs+CT", "MISS", "MISS"],
            ["11 – 12", "DMG+CT", "H+CT", "Hs+CT", "Hvs+CT", "MISS"],
            ["13 – 14", "DMG+H", "DMG+CT", "H+CT", "Hs+CT", "CT"],
            ["15+", "DMG+H*", "DMG+H", "DMG+CT", "H+CT", "Hs+CT"],
        ],
        header_bg=(58, 78, 112), font_sz=19, line_h=27, pad_y=8, first_col_color=BLUE, center_cols=True,
    )
    d.text((x + 8, y2_l + 16), clean("▪ 0級盆地 +1｜≥5級山霧格禁作目標｜H=-1塊、DMG=-2塊(Hs限≥4塊,Hvs限≥5塊)"), font=f_hei(16), fill=RED, anchor="lm")

    y2_r = section_bar(d, rx, y, half_w, "四、游擊伏擊與民團襲擾表（黑木條／民團｜爭奪主動權）", accent=BLACK_STICK)
    y2_r = draw_table(
        d, rx, y2_r + 4, cw_6,
        ["修正後2d6", "0 段", "1 段", "2–3 段", "4–6 段", "7+ 段"],
        [
            ["≤ 7", "MISS", "MISS", "MISS", "MISS", "MISS"],
            ["8 – 9", "Hvs", "MISS", "MISS", "MISS", "MISS"],
            ["10 – 11", "Hs", "Hvs", "MISS", "MISS", "MISS"],
            ["12", "H", "Hs", "MISS", "MISS", "MISS"],
            ["13", "H+CT", "H", "Hvs", "MISS", "MISS"],
            ["14+", "DMG+CT", "H+CT", "Hs", "Hvs", "MISS"],
            ["備註", "黑木條", "游擊隊", "伏擊後", "仍留場", "不移除!"],
        ],
        header_bg=BLACK_STICK, font_sz=19, line_h=27, pad_y=8, first_col_color=INK, center_cols=True,
    )
    d.text((rx + 8, y2_r + 16), clean("▪ ≥4級高山伏擊 +2｜打 ≥5 塊重兵或大搬家 +2（民團標記觸發後移除）"), font=f_hei(16), fill=INK, anchor="lm")
    y = max(y2_l, y2_r) + 42

    # Row 3: 2022 Interruption Table (True Atlantic Chase VforI & Slip!)
    y = section_bar(d, x, y, w, "五、行動中斷表（主動方指定縱隊附有「情報」標記時，先擲無修正 2d6）", accent=BORDER)
    y = draw_table(
        d, x, y + 4,
        [340, 492, 492, 492, 492],
        ["無修正 2d6", "合共 1 枚情報", "合共 2 枚情報", "合共 3 枚情報", "合共 4+ 枚情報"],
        [
            ["2 – 4", "-0 警戒（繼續）", "-1 警戒（本動 -1）", "-2 警戒（本動 -2）", "S 溜走（取消行動）"],
            ["5 – 6", "-1 警戒（本動 -1）", "-2 警戒（本動 -2）", "S 溜走（取消行動）", "爭奪主動權(保權續行)"],
            ["7", "-2 警戒（本動 -2）", "S 溜走（取消行動）", "爭奪主動權(保權續行)", "移交主動權（取消）"],
            ["8 – 9", "S 溜走（取消行動）", "爭奪主動權(保權續行)", "移交主動權（取消）", "移交主動權（取消）"],
            ["10 – 12", "爭奪主動權(保權續行)", "移交主動權（取消）", "移交主動權（取消）", "移交主動權（取消）"],
        ],
        header_bg=BORDER, font_sz=19, line_h=26, pad_y=7, first_col_color=RED, center_cols=True,
    )
    y += 20

    # Row 4: Four-Color 10mm Cube Real Troop Scale & Time-Lapse MP Table (Left) + Unbridged River 1d6 Table (Right)
    y4_l = section_bar(d, x, y, half_w, "六、四色木塊人數與移除軌跡 MP 表（未涉無橋河段）", accent=GREEN)
    y4_l = draw_table(
        d, x, y4_l + 4,
        [242, 300, 300, 300],
        ["縱隊木塊數 N", "紅(1千)/黑(300人)", "白軍閥(2500人)", "藍中央(3000人)"],
        [
            ["1 – 2 顆", "7 MP (黑山峰1)", "5 MP", "4 MP"],
            ["3 – 4 顆", "6 MP (黑山峰1)", "4 MP", "4 MP"],
            ["5 – 6 顆", "5 MP (黑山峰1)", "3 MP", "3 MP"],
            ["7 – 9 顆", "4 MP", "3 MP", "2 MP"],
            ["10 – 12 顆", "3 MP", "2 MP", "2 MP"],
            ["未整編大搬家", "固定 2 MP", "—", "遠距火力 +1"],
        ],
        header_bg=GREEN, font_sz=19, line_h=26, pad_y=6, first_col_color=GREEN, center_cols=True,
    )
    d.text((x + 6, y4_l + 18), clean("▪ 過橋渡口 1MP；變高/山峰(L4-7) 2MP(沿路1MP)；同高平地 1MP(沿路0.5MP)。"), font=f_hei(15), fill=INK, anchor="lm")
    d.text((x + 6, y4_l + 44), clean("▪ 沿路判定：相鄰木條共同格邊有公路穿過即算（拔最後1根看該格有無公路）。"), font=f_hei(15), fill=MUTED, anchor="lm")

    y4_r = section_bar(d, rx, y, half_w, "七、無橋跨河移除軌跡 1d6 表（涉過無橋赤水河段適用）", accent=RED)
    y4_r = draw_table(
        d, rx, y4_r + 4,
        [180, 270, 692],
        ["擲 1d6", "本次可用 MP", "雙端移除與無橋涉水影響（經由橋／渡口跨江河免擲此表！）"],
        [
            ["1", "1 MP", "若兩端皆為無路高度變化或山峰(需2MP)，本次 0 根被移除（涉水受阻）！"],
            ["2", "2 MP", "可拔除 1 根變高/山峰端點，或 2 根同高平地端點木條"],
            ["3", "3 MP", "穩定收攏舊岸尾巴，逐步完成涉水過河"],
            ["4", "4 MP", "順暢拔除 2–4 根舊岸木條"],
            ["5", "5 MP", "快速收清舊岸，若 MP 有餘須繼續從任一端拔除合法木條"],
            ["6", "6 MP", "神速涉水收束！（林彪特技可免擲骰直取 6 MP）"],
        ],
        header_bg=RED, font_sz=18, line_h=26, pad_y=6, first_col_color=RED, center_cols=False,
    )
    d.text((rx + 6, y4_r + 18), clean("▪ 僅當軌跡跨過「非橋／非渡口」的赤水河段才擲 1d6；走橋／渡口用固定 MP！"), font=f_hei(15), fill=RED, anchor="lm")
    d.text((rx + 6, y4_r + 44), clean("▪ 只要剩餘 MP 足夠支付任一未受情報阻擋之端點，即須持續移除木條。"), font=f_hei(15), fill=INK, anchor="lm")

    y_b = max(y4_l, y4_r) + 68
    y_b = section_bar(d, x, y_b, w, "八、大江禁無橋跨越 vs 赤水河無橋涉水｜25 處渡口與★奪船規則", accent=BLUE)
    draw_table(
        d, x, y_b + 4,
        [340, 740, 1228],
        ["水系級別", "合法渡口／木橋與無橋跨越規則", "過橋消耗與奪船要點"],
        [
            ["6 條大江（禁無橋越）", "金沙江—長江(9渡含8★)｜烏江6渡｜北盤2橋｜岷/沱/嘉陵3渡", "大江無橋嚴禁跨越！8 處★渡口預設無船，須圓柱奪船(2d6≥6，陳賡必成)後方可跨江；過橋／渡口該步固定消耗 1 MP 且免擲 1d6。"],
            ["赤水河（可無橋涉水）", "赤水5渡（赤水/猿猴場/土城/太平/茅台渡）＋ 6 處無橋河段", "走 5 處渡口固定 1 MP 且免擲骰；若從無橋河段強行涉水鋪軌，時間推移改擲 1d6 MP！兩端有敵圓柱或民團時跨河即掛情報。"],
        ],
        header_bg=BLUE, font_sz=18, line_h=24, pad_y=6, first_col_color=BLUE, hdr_h=38,
    )

    footer(d, "《四渡赤水》玩家幫助卡 P.2｜取消天氣系統，將擲骰不確定性完全聚焦於「四渡赤水／南渡烏江／巧渡金沙江」之跨河行動")
    return im


# ============================================================
# PAGE 3: FOUR-COLOR STICK, WOODEN CYLINDER (收束點) & 10MM CUBE TASK FORCE DISPLAY
# ============================================================
def draw_cube_mp_track(d, x0, y0, brackets, stick_col, is_guerrilla=False):
    """Draw v3.0 10mm-cube bracket boxes showing exact Time-Lapse MP for up to 12 cubes!"""
    box_s = 114
    gap = 10
    for i, (lbl, mp_txt, sub_txt) in enumerate(brackets):
        bx = x0 + i * (box_s + gap)
        d.rectangle([bx, y0, bx + box_s, y0 + box_s], fill=(252, 249, 242), outline=stick_col, width=3)
        d.rectangle([bx + 6, y0 + 6, bx + box_s - 6, y0 + box_s - 6], outline=(204, 192, 172), width=1)
        d.text((bx + box_s // 2, y0 + 25), lbl, font=f_hei(18), fill=stick_col, anchor="mm")
        d.text((bx + box_s // 2, y0 + 62), mp_txt, font=f_num(24), fill=INK, anchor="mm")
        if sub_txt:
            d.text((bx + box_s // 2, y0 + 93), sub_txt, font=f_hei(14), fill=GREEN if is_guerrilla else MUTED, anchor="mm")


def draw_cylinder_socket(d, px0, py0, px1, py1, stick_col, tint_bg, side_text=False):
    """Draw dedicated parking socket for the Task Force's Ø12mm wooden cylinder (收束點)."""
    d.rectangle([px0, py0, px1, py1], fill=tint_bg, outline=stick_col, width=2)
    if side_text:
        r = 43
        cx = px0 + 60
        cy = (py0 + py1) // 2
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(254, 251, 245), outline=stick_col, width=4)
        d.ellipse([cx - r + 8, cy - r + 8, cx + r - 8, cy + r - 8], outline=GOLD, width=2)
        d.text((cx, cy - 10), "圓柱", font=f_hei(16), fill=stick_col, anchor="mm")
        d.text((cx, cy + 12), "Ø12", font=f_num(14), fill=MUTED, anchor="mm")
        tx = cx + r + 14
        draw_bold(d, (tx, cy - 22), "收束點圓柱座", f_hei(18), stick_col, anchor="lm")
        d.text((tx, cy + 4), "鋪木條時置此", font=f_hei(15), fill=INK, anchor="lm")
        d.text((tx, cy + 27), "單格定位放地圖", font=f_hei(14), fill=MUTED, anchor="lm")
    else:
        r = 39
        cx = (px0 + px1) // 2
        cy = py0 + 49
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(254, 251, 245), outline=stick_col, width=4)
        d.ellipse([cx - r + 8, cy - r + 8, cx + r - 8, cy + r - 8], outline=GOLD, width=2)
        d.text((cx, cy - 9), "收束點", font=f_hei(15), fill=stick_col, anchor="mm")
        d.text((cx, cy + 11), "圓柱座", font=f_hei(14), fill=INK, anchor="mm")
        d.text((cx, py1 - 16), "鋪木條時圓柱置此", font=f_hei(15), fill=MUTED, anchor="mm")


def draw_mini_stick_badge(d, rx_right, cy, num_str, fill_rgb, text_rgb, border_rgb):
    """Draw a miniature 25x5mm wooden stick stamped with its digit at BOTH ends."""
    sw, sh = 148, 30
    x0 = rx_right - sw
    y0 = cy - sh // 2
    d.rectangle([x0 + 2, y0 + 3, x0 + sw + 2, y0 + sh + 3], fill=(30, 22, 16))
    d.rectangle([x0, y0, x0 + sw, y0 + sh], fill=fill_rgb, outline=border_rgb, width=2)
    d.line([x0 + 28, y0 + 3, x0 + 28, y0 + sh - 3], fill=border_rgb, width=1)
    d.line([x0 + sw - 28, y0 + 3, x0 + sw - 28, y0 + sh - 3], fill=border_rgb, width=1)
    d.text((x0 + 14, cy), num_str, font=f_num(18), fill=text_rgb, anchor="mm")
    d.text((x0 + sw - 14, cy), num_str, font=f_num(18), fill=text_rgb, anchor="mm")


def build_page3():
    im, d = make_page(
        3,
        "四色木條｜收束點圓柱｜10mm兵力木塊展示板",
        "每縱隊配備 15 根兩端標號同色木條 ＋ 1 枚同色木製圓柱（代表「收束點」，場上鋪木條時將圓柱停放於圓柱座）",
    )
    x, w = 86, PW - 172
    y = 226

    # 1. Red Army Regulars (Red Sticks x15 + Red Cylinder x1 each) + Guerrillas (Black Sticks x15 + Black Cylinder x1 each)
    y = section_bar(d, x, y, w, "中央紅軍 — 紅木條正規軍縱隊（TF-R1～R5）＆ 黑木條游擊縱隊（TF-G1～G2）", accent=RED)
    y += 8

    red_brackets = [
        ("1–2 塊", "7 MP", "約1-2千人"),
        ("3–4 塊", "6 MP", "約3-4千人"),
        ("5–6 塊", "5 MP", "約5-6千人"),
        ("7–9 塊", "4 MP", "約7-9千人"),
        ("10–12塊", "3 MP", "合編兵團"),
    ]
    red_rows = [
        ("TF-R1 紅一軍團（15木條＋1圓柱）", "預設：林彪｜8 顆紅木塊（8千人・4 MP）", RED),
        ("TF-R2 紅三軍團（15木條＋1圓柱）", "預設：彭德懷｜6 顆紅木塊（6千人・5 MP）", RED),
        ("TF-R3 軍委縱隊（15木條＋1圓柱）", "預設：毛、朱、陳賡｜4 紅塊（未整編大搬家固定 2 MP）", RED),
        ("TF-R4 紅九軍團（15木條＋1圓柱）", "預設：羅炳輝｜4 顆紅木塊（戰略輕騎・6 MP）", RED),
        ("TF-R5 紅五軍團（15木條＋1圓柱）", "預設：董振堂｜5 顆紅木塊（殿後鐵盾・5 MP）", RED),
    ]
    rh_slot = 196
    for r_idx, (name, hint, col) in enumerate(red_rows, start=1):
        d.rectangle([x, y, x + w, y + rh_slot], fill=(252, 247, 240), outline=col, width=3)
        d.rectangle([x, y, x + 566, y + 44], fill=col)
        draw_bold(d, (x + 18, y + 22), name, f_song(22), (255, 250, 238), anchor="lm")
        d.text((x + 584, y + 22), hint, font=f_hei(19), fill=MUTED, anchor="lm")
        draw_mini_stick_badge(d, x + w - 16, y + 22, str(r_idx), RED, (255, 248, 236), (78, 12, 8))

        # Leader counter slot (left)
        d.rectangle([x + 18, y + 56, x + 286, y + rh_slot - 14], fill=RED_BG, outline=col, width=2)
        d.text((x + 152, y + 118), "將領算子置此", font=f_hei(19), fill=col, anchor="mm")

        # 10mm Cube MP Track (middle)
        d.text((x + 312, y + 64), "▼ 10mm 紅木塊停放區（1 顆＝1,000 人；依當前顆數對應移除軌跡 MP）：", font=f_hei(16), fill=MUTED, anchor="lm")
        draw_cube_mp_track(d, x + 312, y + 74, red_brackets, col, is_guerrilla=False)

        # Wooden Cylinder (收束點) Socket (right-middle)
        draw_cylinder_socket(d, x + w - 536, y + 56, x + w - 252, y + rh_slot - 14, col, RED_BG, side_text=True)

        # Evasive box (far right)
        ex0 = x + w - 238
        d.rectangle([ex0, y + 56, x + w - 16, y + rh_slot - 14], fill=RED_BG, outline=col, width=2)
        d.text(((ex0 + x + w - 16) // 2, y + 104), "迴避機動標記", font=f_hei(19), fill=col, anchor="mm")
        d.text(((ex0 + x + w - 16) // 2, y + 134), "（限 1 枚）", font=f_hei(16), fill=MUTED, anchor="mm")
        y += rh_slot + 10

    # Two Black-Stick Guerrilla Detachments side by side + Zhaxi Milestone Box!
    gw3 = (w - 28) // 3
    gh_g = 216
    g_brackets = [("1–2 塊", "7 MP", "山峰1MP"), ("3–6 塊", "6/5MP", "山峰1MP")]
    for gi, (gtitle, gsub) in enumerate([
        ("TF-G1 川南游擊隊（15黑條＋1圓柱）", "徐策｜4 黑塊(1,200人)"),
        ("TF-G2 黔北烏江游擊（15黑條＋1圓柱）", "支隊｜2 黑塊(600人)"),
    ]):
        gx = x + gi * (gw3 + 14)
        d.rectangle([gx, y, gx + gw3, y + gh_g], fill=BLACK_BG, outline=BLACK_STICK, width=3)
        d.rectangle([gx, y, gx + gw3, y + 44], fill=BLACK_STICK)
        draw_bold(d, (gx + 14, y + 22), gtitle, f_song(20), (255, 250, 238), anchor="lm")
        draw_mini_stick_badge(d, gx + gw3 - 10, y + 22, str(gi + 1), BLACK_STICK, (255, 248, 236), (220, 198, 152))
        d.text((gx + 14, y + 64), gsub + "｜高山伏擊+2", font=f_hei(17), fill=INK, anchor="lm")
        d.rectangle([gx + 14, y + 86, gx + 178, y + gh_g - 14], fill=(245, 242, 236), outline=BLACK_STICK, width=2)
        d.text((gx + 96, y + 144), "將領算子", font=f_hei(18), fill=BLACK_STICK, anchor="mm")
        draw_cube_mp_track(d, gx + 194, y + 86, g_brackets, BLACK_STICK, is_guerrilla=True)
        draw_cylinder_socket(d, gx + 448, y + 86, gx + gw3 - 14, y + gh_g - 14, BLACK_STICK, (245, 242, 236), side_text=True)

    zx = x + 2 * (gw3 + 14)
    d.rectangle([zx, y, zx + gw3, y + gh_g], fill=(252, 245, 226), outline=GOLD, width=4)
    d.rectangle([zx, y, zx + gw3, y + 44], fill=GOLD)
    draw_bold(d, (zx + gw3 // 2, y + 22), "紅軍總部＆扎西整編（1206）", f_song(22), (255, 250, 238), anchor="mm")
    d.text((zx + 16, y + 72), clean("▪ 總部：周恩來(全軍收攏×2)、曾希聖(破譯)"), font=f_hei(17), fill=INK, anchor="lm")
    d.text((zx + 16, y + 106), clean("▪ □ 未整編：軍委掛「大搬家」＝ 2 MP"), font=f_hei(18), fill=RED, anchor="lm")
    d.text((zx + 16, y + 140), clean("▪ □ 已整編：扎西圓柱整編後，全紅木條 +1 MP！"), font=f_hei(18), fill=GREEN, anchor="lm")
    d.text((zx + 16, y + 176), clean("▪ 軍委紅木塊歸 0 ＝ 紅軍立即戰敗"), font=f_hei(18), fill=RED, anchor="lm")
    y += gh_g + 18

    # 2. KMT Blue Central Army & White Warlord Columns (2 cols x 4 rows)
    y = section_bar(d, x, y, w, "國軍追剿軍 — 藍木條中央軍（TF-B1～B3）＆ 白木條地方軍閥（TF-W1～W5）", accent=BLUE)
    y += 8
    kw = (w - 16) // 2
    kh = 216
    kmt_defs = [
        ("TF-B1 中央軍周渾元（15藍條＋1圓柱）", "12 藍塊(3.6萬人・2MP)｜築碉-2｜遠距+1", BLUE, BLUE_BG, True),
        ("TF-B2 中央軍吳奇偉（15藍條＋1圓柱）", "6–10 藍塊(3/2MP)｜急進猛攻｜遠距+1", BLUE, BLUE_BG, True),
        ("TF-B3 薛岳／上官雲相（15藍條＋1圓柱）", "6 藍塊(1.8萬人・3MP)｜中央追剿增援", BLUE, BLUE_BG, True),
        ("TF-W1 川軍郭勛祺（15白條＋1圓柱）", "8 白塊(2萬人・3MP)｜川內主力火力+1", WHITE_WARLORD, WHITE_BG, False),
        ("TF-W2 川軍潘佐江防（15白條＋1圓柱）", "5 白塊(1.25萬人・3MP)｜封鎖長江渡口", WHITE_WARLORD, WHITE_BG, False),
        ("TF-W3 黔軍王家烈（15白條＋1圓柱）", "5–6 白塊(3MP)｜雙槍兵-1損塊易退", WHITE_WARLORD, WHITE_BG, False),
        ("TF-W4 滇軍孫渡（15白條＋1圓柱）", "6 白塊(1.5萬人・3MP)｜分兵4塊升4MP", WHITE_WARLORD, WHITE_BG, False),
        ("TF-W5 湘軍何鍵（15白條＋1圓柱）", "8 白塊(2萬人・3MP)｜固守黔東湘西", WHITE_WARLORD, WHITE_BG, False),
    ]
    for idx, (ktitle, ksub, kcol, kbg, is_blue) in enumerate(kmt_defs):
        gc, gr = idx % 2, idx // 2
        sx = x + gc * (kw + 16)
        sy = y + gr * (kh + 12)
        d.rectangle([sx, sy, sx + kw, sy + kh], fill=kbg, outline=kcol, width=3)
        d.rectangle([sx, sy, sx + kw, sy + 42], fill=kcol)
        draw_bold(d, (sx + 16, sy + 21), ktitle, f_song(20), (255, 250, 238), anchor="lm")
        knum = str(idx + 1) if is_blue else str(idx - 2)
        draw_mini_stick_badge(
            d,
            sx + kw - 12,
            sy + 21,
            knum,
            BLUE if is_blue else (246, 241, 227),
            (245, 249, 255) if is_blue else (38, 29, 20),
            (225, 208, 168) if is_blue else (92, 79, 61),
        )
        d.text((sx + 16, sy + 62), ksub, font=f_hei(17), fill=INK, anchor="lm")
        d.rectangle([sx + 14, sy + 84, sx + 160, sy + kh - 14], fill=(252, 250, 244), outline=kcol, width=2)
        d.text((sx + 87, sy + 143), "將領算子", font=f_hei(18), fill=kcol, anchor="mm")
        k_brks = (
            [("1–4塊", "4MP"), ("5–6塊", "3MP"), ("7–9塊", "2MP"), ("10–12塊", "2MP")]
            if is_blue
            else [("1–2塊", "5MP"), ("3–4塊", "4MP"), ("5–9塊", "3MP"), ("10–12塊", "2MP")]
        )
        cs_w, cs_h = 156, 118
        for c_i, (blbl, bmp) in enumerate(k_brks):
            bx = sx + 174 + c_i * (cs_w + 10)
            d.rectangle([bx, sy + 84, bx + cs_w, sy + 84 + cs_h], fill=(255, 253, 248), outline=kcol, width=2)
            d.text((bx + cs_w // 2, sy + 114), blbl, font=f_hei(18), fill=kcol, anchor="mm")
            d.text((bx + cs_w // 2, sy + 160), bmp, font=f_num(23), fill=INK, anchor="mm")
        # Cylinder socket on the right (sx + 846 to sx + 1132 = 286 px wide!)
        draw_cylinder_socket(d, sx + 848, sy + 84, sx + kw - 14, sy + kh - 14, kcol, (252, 250, 244), side_text=True)

    footer(d, "《四渡赤水》玩家幫助卡 P.3｜木製圓柱在地圖上代表「收束點（算 0 段）」，鋪設木條時收回本板圓柱座")
    return im


# ============================================================
# PAGE 4: 9 ACTIONS, COMMON MODS, 8-LEVEL MP TERRAIN & INITIATIVE TALLY
# ============================================================
def build_page4():
    im, d = make_page(4, "九大行動選單與 v3.4 地形移動規則", "無天氣・無事件卡｜高度變化／山峰 2MP・沿路減半 0.5/1MP・過橋渡口 1MP・無橋跨河擲 1d6")
    x, w = 86, PW - 172
    y = 226

    y = section_bar(d, x, y, w, "一、九大行動速查選單（每支縱隊上限 15 根木條 ＋ 1 枚收束點圓柱）", accent=BLUE)
    y = draw_table(
        d, x, y + 4,
        [226, 250, 800, 150, 246, 238, 398],
        ["行動名稱", "原版對應", "條件與核心效果（15 木條＋收束點圓柱＋10mm 木塊版）", "中斷", "減少軌跡", "結尾主動權", "備註"],
        [
            ["行軍佈勢", "Trajectory", "不花 MP！選起終點畫虛線再鋪木條(≤15根)；入敵圓柱/空基/偵察兵格掛情報。", "無", "無", "保留主動權", "每隊上限 15 根"],
            ["休整收攏", "Pass", "選 1 支己軌跡花 MP 雙端拔木條(無橋跨河擲 1d6；全拔光放圓柱)。", "無", "指定縱隊", "移交主動權", "周/蔣可全軍收攏"],
            ["整編分合", "Reorganize", "僅限收束點（圓柱）：同格轉移 10mm 木塊與將領、奪船(2d6≥6)、扎西整編。", "無", "僅失敗時", "保留(敗則移交)", "圓柱驅逐敵偵察兵"],
            ["情報鎖定", "Signals", "選任一附「情報」之敵軌跡，該格轉為敵收束點（圓柱），餘段木條全收回。", "無", "格內1己自選", "奪取主動權", "無須友軍在格內"],
            ["搜索包抄", "Naval Search", "主動縱隊 vs 同格敵軌跡（可自選協同；有己偵察兵+1）。查 P.2《搜索表》。", "有", "目標外指定隊", "奪權(戰則爭權)", "挖洞切側/留3根"],
            ["圍殲交戰", "Engage", "主動縱隊 vs 同格敵收束點（圓柱；己偵察兵+1）。查《圍殲表》入野戰板。", "有", "未戰全做/戰協同", "爭奪主動權", "戰後雙方轉圓柱"],
            ["空偵／空襲", "Air Recon/Str", "國軍 5 機場(重慶/貴陽/昆明/瀘州/宜賓)≤3格：選空偵(≥7掛情報)或空襲轟炸。", "僅空襲", "僅空襲協同隊", "空偵SI/空襲VforI", "≥5級山霧禁作目標"],
            ["派出偵察兵", "Scout/Stealth", "距己隊≤2格放/移偵察兵(觸敵軌掛情報、搜索+1)；黑木條亦可發動游擊伏擊。", "僅伏擊", "無", "空地首派保權/餘SI", "紅3-4枚/國2-3枚"],
            ["戰略突圍", "Completion", "無情報、圓柱或≤6根木條且含目標格：對手先擲 SI，失敗則突圍成功！", "無", "僅奪權失敗時", "依 SI 結果", "敗則本隊時間推移"],
        ],
        header_bg=BLUE, font_sz=19, line_h=26, pad_y=7, first_col_color=BLUE,
    )

    y += 16
    y = section_bar(d, x, y, w, "二、四大通用修正值與航跡總數三步公式（累計套用）", accent=RED)
    y = draw_table(
        d, x, y + 4,
        [276, 736, 616, 680],
        ["通用修正", "主動方（攻方）", "非主動方（守方）", "限制與說明（無晴雨區分，僅看是否為≥5級山霧）"],
        [
            ["空中支援／偵察兵", "機場同格+3｜1格+2｜2-3格+1；同格己偵察兵+1", "機場同格-2｜1格-1", "5機場(1602/1610/0515/1304/1104)；≥5級山霧禁空援"],
            ["接觸標記", "目標 ≥5 塊 +4｜4 塊 +3｜≤3 塊 +2", "不適用", "木塊越多目標越龐大，被接觸鎖定時越難閃避！"],
            ["迴避機動標記", "不適用", "一般格 -1｜≥5級永久山霧 -2", "消耗目標縱隊之標記（每隊上限 1 枚）"],
            ["友軍協同", "一般格 +2｜≥5級永久山霧 +1", "恆為 -1", "同格另一縱隊（白木條地方軍閥跨出本省省界＝0）"],
        ],
        header_bg=RED, font_sz=19, line_h=27, pad_y=7, first_col_color=RED,
    )

    y += 10
    d.rectangle([x, y, x + w, y + 92], fill=(252, 246, 232), outline=GOLD, width=3)
    draw_bold(d, (x + 20, y + 26), "航跡總數公式：", f_song(23), RED, anchor="lm")
    d.text((x + 226, y + 26), "① 主動方取 [主動縱隊 / 協同縱隊 / 空援] 最長木條數　＋　② 目標縱隊木條數　−　③ 守方 [協同縱隊] 木條數", font=f_hei(19), fill=INK, anchor="lm")
    d.text((x + 226, y + 62), "（收束點［木製圓柱］與航空基地均計為 0 段；總數最低為 0。木條鋪越長越難被抓到，但受每隊 15 根木條上限約束！）", font=f_hei(18), fill=MUTED, anchor="lm")
    y += 108

    y = section_bar(d, x, y, w, "三、通用結果與主動權結算代號速查（10mm 木塊戰損制）", accent=BORDER)
    y = draw_table(
        d, x, y + 4,
        [250, 902, 250, 906],
        ["代號", "效果說明", "代號", "效果說明"],
        [
            ["MISS 無效", "目標不受影響；指定軌跡照常時間推移並依行動結尾奪權或爭權。", "EL 提早/延遲", "移除目標格木條；成缺口攻方切一側(守可花迴避自選)，無缺口守獲迴避。"],
            ["CT 接觸", "於目標格放置「接觸」標記（每格限 1 枚）。", "SH 尾隨", "目標僅留含目標格在內 3 根木條（≤3 根則守獲迴避），結尾奪取主動權。"],
            ["H / Hs / Hvs", "H=減 1 塊；Hs=目標MP≤3減1塊；Hvs=目標MP=2減1塊。", "SIG 目視發現", "目標整條木條收攏為該格「收束點（圓柱）」，移除所有情報標記。"],
            ["DMG 重創", "直接減少目標 2 顆 10mm 木塊（歸 0 則整隊潰散）！", "SK 小規模戰", "己方 MP > 敵方 MP 可打 1 輪野戰（改爭奪主動權）；否則視同 CT。"],
            ["CLOS 逼近", "己方 MP ≥ 敵方 MP 視同 BAT 野戰；否則視同 CT。", "BAT / SURP", "入 P.1 野戰板；SURP 且己較快時攻方布守方於遠/前、禁初掩護且先火。"],
            ["S 溜走", "取消行動；守方選免費「情報鎖定」或給目標迴避，再爭奪主動權。", "奪權／爭權", "奪權：2d6+失敗計數+迴避≥9；爭權：各擲1d6(非主動+失敗計數+迴避)比大。"],
        ],
        header_bg=BORDER, font_sz=18, line_h=25, pad_y=6, first_col_color=BLUE,
    )

    y += 16
    y = section_bar(d, x, y, w, "四、八級高程立體地形（0級～7級）與「主動權失敗計數」規則速查", accent=GREEN)
    y = draw_table(
        d, x, y + 4,
        [330, 230, 1748],
        ["地形／機制項目", "海拔／條件", "規則效果摘要"],
        [
            ["v3.4 地形移除消耗", "0級～7級通用", "過橋／渡口固定 1 MP（免擲1d6）；高度變化(不分上下山)或標示山峰(L4–L7)無路 2 MP／沿道路 1 MP（黑木條 1 MP）；同高非山峰無路 1 MP／沿道路 0.5 MP。"],
            ["0級 淺綠盆地平原", "< 600 m", "四川盆地與湘西低地開闊暴露：國軍發動空襲轟炸與搜索包抄擲骰 +1。"],
            ["4級 高山峻嶺", "1450–1800 m", "山高林密：黑木條（紅軍游擊隊）發動伏擊／搜索 +2；關隘 )( 野戰第 1 輪守方自動掩護 -1。"],
            ["5級～7級 烏蒙雲霧峰", "1800–2700m+", "永久山霧區：禁止作為空襲／空援目標格；迴避機動效果加倍（-2/+2）；野戰上限縮為 2 輪。"],
            ["主動權失敗計數", "零天候・零事件卡", "每次奪取或爭奪主動權失敗時，P.1「主動權失敗計數」+1（累積為下次奪權加值）；一旦主動權易手，失敗計數立即歸 0！"],
        ],
        header_bg=GREEN, font_sz=18, line_h=25, pad_y=6, first_col_color=GREEN,
    )

    footer(d, "《四渡赤水》玩家幫助卡 P.4｜小部隊木塊少跑得快、大兵團木塊多火力猛但爬山與渡河笨重，自然重現運動戰精髓")
    return im


# ============================================================
# PAGE 5: DYNAMIC AI, 20 LEADERS & 12 SOLITAIRE SCENARIOS TABLE
# ============================================================
def build_page5():
    im, d = make_page(5, "通用離線單人 AI 決策卡｜20 將領特技｜12 雙人長軌跡劇本", "v4.0 全明牌雙人對稱劇本｜一張決策卡通吃全部 12 劇本離線單人遊玩（線上版由智慧戰術 AI 自動接管任一方）")
    x, w = 86, PW - 172
    y = 224

    y = section_bar(d, x, y, w, "一、v4.0 通用離線單人 AI 決策卡（無須天氣表與獨立行動表｜由上而下依序執行第 1 條成立項）", accent=BLUE)
    y = draw_table(
        d, x, y + 4,
        [240, 914, 240, 914],
        ["國軍 AI 優先序", "扮紅軍時操作國軍 AI（每波主動權最多連續鋪軌 3 次）", "紅軍 AI 優先序", "扮國軍時操作紅軍 AI（每波主動權最多連續鋪軌 3 次）"],
        [
            ["1. 守城防線", "貴陽(1610)/昆明(0515) 2格內有紅軍且無守軍，急調最近國軍鋪軌回援；駐金沙江渡口優先毀船封渡。", "1. 達成勝利", "具突圍資格(≤6根無情報抵出口)立即突圍；圓柱在 1206 扎西整編、啟動會合點或在★渡口奪船。"],
            ["2. 圍殲圓柱", "有紅軍收束點圓柱在同格或 ≤15 根可達且兵力佔優，鋪軌抵達並發動【6. 圍殲交戰】。", "2. 游擊與抓弱", "黑木條游擊同格伏擊；主力紅軍遇暴露國軍弱圓柱(≤5塊)發動【6. 圍殲】；鎖定攔路帶情報國軍。"],
            ["3. 情報鎖定", "任一紅軍木條軌跡帶有「情報」標記，優先對軍委或最長軌發動【4. 情報鎖定】釘死為圓柱。", "3. 偵察兵佈哨", "預備偵察兵優先放進距己 ≤2 格之未暴露國軍木條格掛情報；否則免費佈哨於關隘／渡口（保權）。"],
            ["4. 五城空軍", "5 座機場(重慶/貴陽/昆明/瀘州/宜賓) ≤3 格非山霧格：紅圓柱空援≥+2 發動空襲，未暴露長軌發動空偵。", "4. 抵目標收攏", "已在會合點／扎西／★渡口／突圍出口格上但仍為長軌跡時，優先休整收攏為圓柱或 ≤6 根準備完成任務。"],
            ["5. 偵察與搜索", "派偵察兵入未暴露紅軌掛情報；否則若與紅長軌同格且總航跡 ≤14（或有空援/斥候），發動【5. 搜索包抄】。", "5. 長軌穿插", "連保權 < 3 動：挑最短紅軍向下一核心目標(扎西/會合點/★渡口/出口)繞過敵圓柱與斥候鋪 5–7 根長軌。"],
            ["6. 長軌包抄", "連保權 < 3 動：挑最短國軍向最近紅軍(優先假主力與軍委)鋪設 5–7 根長軌追擊（保權繼續評估）。", "6. 休整收攏", "否則對最長紅軌執行【2. 休整收攏】（3 隊以上 ≥8 根時用周恩來全軍收攏），移交主動權予國方！"],
            ["7. 休整收攏", "否則對最長國軍軌跡執行【2. 休整收攏】（3 隊以上 ≥8 根時用蔣介石全軍收攏），移交主動權予紅方！", "★ SI / 野戰", "AI 遇 SI 失敗計數 ≥1 或對手宣告突圍必擲奪權；野戰高火力貼近強攻、弱隊停遠區並於 ≥9 脫離。"],
        ],
        header_bg=BLUE, font_sz=16, line_h=22, pad_y=6, first_col_color=RED, hdr_h=38,
    )

    y += 12
    y = section_bar(d, x, y, w, "二、20 位將領算子（野戰戰術值＋一次性特技速查｜v4.0 全明牌開局）", accent=RED)
    y = draw_table(
        d, x, y + 4,
        [220, 932, 220, 936],
        ["紅軍將領(戰術值)", "一次性特技（紅=正規｜黑=游擊）", "國軍將領(戰術值)", "一次性特技（藍=中央軍｜白=地方軍閥）"],
        [
            ["毛澤東 (+1)", "預擲 2d6 自選加減於航跡總數（先看骰再選）。", "蔣介石 (+0)", "休整升為「全軍收攏」(限2次)；移貴陽啟用救駕。"],
            ["周恩來 (+1)", "休整升為「全軍收攏」(限2次)，全紅/黑軌跡收尾。", "薛岳 (+1)", "藍｜攻擊預擲 2d6 扣減航跡總數(跳級啟用)。"],
            ["朱德 (+2)", "剛擲完行動/渡河/野戰/爭權骰後，任 1 骰改 6。", "周渾元 (+1)", "藍｜12塊重兵；入野戰首輪免費獲「築碉(-2)」。"],
            ["林彪 (+2)", "奪取主動權必勝獲迴避；或本次無橋跨河直取 6 MP！", "吳奇偉 (+2)", "藍｜6-10塊精銳；圍殲或野戰差 1 級命中時 1 骰改 6。"],
            ["彭德懷 (+2)", "參與圍殲、搜索或野戰火力檢定時總和 +2。", "上官雲相 (+1)", "藍｜6塊增援；進場免費額外收攏 3 MP 壓迫紅軍。"],
            ["董振堂 (+1)", "殿後鐵盾：減免 2 顆紅木塊損失，野戰脫離 +2。", "郭勛祺 (+2)", "白｜川軍8塊；四川省內野戰額外+1(出省失加成)。"],
            ["羅炳輝 (+1)", "協同+3；或「烏江空城計」誘 3 格內 1 敵追擊。", "潘佐／廖澤(+1)", "白｜川軍4-5塊；駐長江渡口時紅軍奪船 -2。"],
            ["陳賡 (+2)／曾希聖", "陳：★渡口自動奪船清民團；曾：強掛情報標記。", "王家烈 (-1)", "白｜黔軍5-6塊；火力-1，損 ≥1 塊即檢定脫離退守。"],
            ["徐策(+1)／黔北游擊", "黑｜徐：免費+2伏擊；黔北：令敵下次跨河-2MP。", "孫渡／何鍵(+1)", "白｜孫：滇6塊去情報獲迴避；何：湘8塊守銅仁芷江。"],
        ],
        header_bg=RED, font_sz=17, line_h=22, pad_y=5, first_col_color=RED, hdr_h=38,
    )

    y += 12
    y = section_bar(d, x, y, w, "三、12 個雙人對稱長軌跡劇本（任選紅／國方對抗 AI 或雙人同機｜全圖 375 格開放｜統一紅方淨分）", accent=GREEN)
    y = draw_table(
        d, x, y + 4,
        [560, 594, 560, 594],
        ["初／中階雙人劇本（#01～#06：3 至 8 隊長軌開局）", "時間｜雙邊規模(起始木條)｜核心攻防焦點", "高階／大型會戰與決戰（#07～#12：8 至 12 隊）", "時間｜雙邊規模(起始木條)｜核心攻防焦點"],
        [
            ["#01 (WJ-1) 孤軍唱空城：紅九烏江疑兵", "3月底｜紅1(6) vs 國2(7/6)｜會合點誘敵與突圍", "#07 (CS-2) 血戰青槓坡：土城與一渡赤水", "1月下｜紅4(6/5/圓/5) vs 國4(6/5/5/5)｜護送扎西"],
            ["#02 (JS-1) 急襲皎平渡：幹部團奪船", "5月初｜紅2(6/6) vs 國2(6/5)｜搶奪渡船克會理", "#08 (JS-2) 烏蒙雲海：假想穿霧取西昌", "4月中｜紅5(7/7/圓/5/5) vs 國4(7/6/6/圓)｜穿霧西昌"],
            ["#03 (CS-1) 川南星火：徐策游擊牽制", "2月中｜紅2(7/圓) vs 國3(6/5/圓)｜阻川軍東調古藺", "#09 (CS-3) 飲馬長江：假想奪瀘宜北入川", "1月底｜紅5(6/5/圓/5/6) vs 國5(6/圓/圓/6/7)｜奪瀘宜"],
            ["#04 (ZY-1) 西風烈｜婁山關與老鴉山", "2月下｜紅2(7/圓) vs 國3(7/6/5)｜奪遵義痛擊吳奇偉", "#10 (WJ-3) 東出梵淨山：假想會師湘西", "3月下｜紅5(7/6/圓/6/5) vs 國5(5/7/6/7/5)｜東出銅仁"],
            ["#05 (ZY-2) 苟壩之爭：假想強攻打鼓新場", "3月中｜紅3(6/圓/5) vs 國3(圓/5/6)｜奪糧庫跳出合圍", "#11 (JS-3) 金沙合圍：昆明戒嚴與大江封鎖", "4–5月｜紅5(8/7/5/6/6) vs 國5(6/5/8/圓/6)｜昆明金沙"],
            ["#06 (WJ-2) 行營告急：薛岳保衛貴陽", "4月初｜紅4(7/6/5/6) vs 國4(5/6/7/圓)｜貴陽驚魂博弈", "#12 (ZY-3) 四省合圍：赤水烏江開放決戰", "3–4月｜紅6(7/6/圓/5/6/6) vs 國6(5/6/6/圓/7/6)｜四出口"],
        ],
        header_bg=GREEN, font_sz=16, line_h=22, pad_y=6, first_col_color=GREEN, hdr_h=38,
    )

    footer(d, "《四渡赤水》玩家幫助卡 P.5｜v4.0 全 12 劇本支援雙人對戰與任選陣營單人 AI，詳見《雙人暨單人戰役劇本書（全 12 劇本）》")
    return im


# ============================================================
# PAGE 6: DELUXE PORTRAIT LEADER COUNTERS (22) + ILLUSTRATED TACTICAL MARKERS
# ============================================================
def draw_leader_counter(im, x, y, sz, stick_type, name, role, tac_val, skill_short, default_cubes):
    p_path = PORTRAIT_DIR / f"{name}.png"
    tile = ca.render_leader_counter_tile(
        sz, stick_type, name, clean(role), tac_val, clean(skill_short), default_cubes,
        portrait_path=p_path if p_path.exists() else None,
    )
    im.paste(tile, (x, y))
    d = ImageDraw.Draw(im)
    d.rectangle([x - 1, y - 1, x + sz, y + sz], outline=(156, 144, 126), width=1)


def draw_marker(im, x, y, sz, kind, title, sub, bg, fg=(255, 250, 238), border_col=BORDER, shape="rect"):
    tile = ca.render_illustrated_marker_tile(
        sz, kind, clean(title), clean(sub), bg, fg=fg, border_col=border_col, shape=shape,
    )
    im.paste(tile, (x, y), tile)


def build_page6():
    im, d = make_page(6, "歷史將領肖像算子與直覺圖示標記剪裁頁", "22 位將領附 1935 復古雕版肖像｜全套戰術標記採直覺圖像化設計｜A4「100% 實際大小」列印")
    sz = 262
    gap = 20
    x0 = 112
    y = 236

    def row_label(lbl):
        nonlocal y
        draw_bold(d, (x0, y + 14), lbl, f_song(23), BORDER, anchor="lm")
        d.line([(x0, y + 33), (PW - 112, y + 33)], fill=GOLD, width=2)
        y += 41

    # Row 1: Red Army Regular Leaders (8)
    row_label("中央紅軍正規軍將領算子（搭配紅色 25mm 木條×15/隊、紅色收束點圓柱 ＆ 紅色 10mm 兵力木塊）")
    r1 = [
        ("red", "毛澤東", "軍委縱隊統帥", "+1", "2d6加減航跡", "4紅塊"),
        ("red", "周恩來", "紅軍總政委", "+1", "全軍收攏×2", "總部"),
        ("red", "朱德", "紅軍總司令", "+2", "任一骰改 6", "隨軍委"),
        ("red", "林彪", "紅一軍團長", "+2", "奪權必勝/渡6", "8紅塊"),
        ("red", "彭德懷", "紅三軍團長", "+2", "攻防檢定 +2", "6紅塊"),
        ("red", "董振堂", "紅五軍團長", "+1", "減傷2塊/脫+2", "5紅塊"),
        ("red", "羅炳輝", "紅九軍團長", "+1", "烏江空城計", "4紅塊"),
        ("red", "陳賡", "軍委幹部團長", "+2", "★渡口自動奪船", "3紅塊"),
    ]
    for i, args in enumerate(r1):
        draw_leader_counter(im, x0 + i * (sz + gap), y, sz, *args)
    y += sz + 15

    # Row 2: Red Intel & Black Guerrilla Leaders (3) + KMT Blue Central Army Leaders (5)
    row_label("紅軍二局／黑木條游擊將領（左 3）＆ 國軍藍木條中央軍將領（右 5）")
    r2 = [
        ("red", "曾希聖", "軍委二局局長", "+0", "敵軌跡掛情報", "總部"),
        ("black", "徐策", "川南游擊縱隊", "+1", "免費高山伏擊", "4黑塊"),
        ("black", "黔北支隊", "黔北烏江游擊", "+0", "敵跨河-2MP", "2黑塊"),
        ("blue", "蔣介石", "軍事委員長", "+0", "全軍收攏×2", "行營"),
        ("blue", "薛岳", "追剿前敵總指", "+1", "2d6扣航跡數", "總部"),
        ("blue", "周渾元", "中央第二縱隊", "+1", "首輪免費築碉", "12藍塊"),
        ("blue", "吳奇偉", "中央第一縱隊", "+2", "主力骰改 6", "6-10塊"),
        ("blue", "上官雲相", "中央增援縱隊", "+1", "額外收攏3MP", "6藍塊"),
    ]
    for i, args in enumerate(r2):
        draw_leader_counter(im, x0 + i * (sz + gap), y, sz, *args)
    y += sz + 15

    # Row 3: White-Stick Provincial Warlord Leaders (6) + Baggage & Zhaxi Reorg Markers (2)
    row_label("國軍白木條四大地方軍閥將領（川・黔・滇・湘）＆ 紅軍大搬家／扎西整編標記")
    r3 = [
        ("white", "郭勛祺", "川軍模範師", "+2", "川境火力+1", "8白塊"),
        ("white", "潘佐", "川軍江防旅", "+1", "守渡奪船-2", "5白塊"),
        ("white", "廖澤", "川南封江旅", "+1", "守渡奪船-2", "4-5塊"),
        ("white", "王家烈", "黔軍第25軍", "-1", "損塊優先脫離", "5-6塊"),
        ("white", "孫渡", "滇軍追剿縱隊", "+1", "去情報獲迴避", "6白塊"),
        ("white", "何鍵", "湘軍湘西防線", "+1", "首輪築碉固守", "8白塊"),
    ]
    for i, args in enumerate(r3):
        draw_leader_counter(im, x0 + i * (sz + gap), y, sz, *args)
    draw_marker(im, x0 + 6 * (sz + gap), y, sz, "baggage", "大搬家", "負重+2塊(2MP)", (132, 62, 28))
    draw_marker(im, x0 + 7 * (sz + gap), y, sz, "zhaxi", "扎西整編", "全紅軍+1 MP!", GREEN)
    y += sz + 15

    # Row 4: Core Operational Markers (情報 x4, 接觸 x4)
    row_label("情報標記（×4：電台波紋與偵察眼）與接觸標記（×4：十字準星鎖定）")
    for i in range(4):
        draw_marker(im, x0 + i * (sz + gap), y, sz, "intel", "情報", f"軌跡情報 #{i+1}", (196, 134, 24))
    for i in range(4):
        draw_marker(im, x0 + (i + 4) * (sz + gap), y, sz, "contact", "接觸", f"鎖定目標 #{i+1}", (178, 52, 28))
    y += sz + 15

    # Row 5: 迴避機動 x4 + 已奪渡船 x3 + 假主力 x1
    row_label("迴避機動標記（×4：穿山迂迴）｜已奪渡船標記（×3：木渡船）｜空城計假主力標記（×1：疑兵旗火）")
    for i in range(4):
        draw_marker(im, x0 + i * (sz + gap), y, sz, "evasive", "迴避機動", f"防禦/奪權 #{i+1}", (44, 114, 72), shape="round")
    for i in range(3):
        draw_marker(im, x0 + (i + 4) * (sz + gap), y, sz, "boats", "已奪渡船", f"★渡口過江 #{i+1}", (178, 126, 32))
    draw_marker(im, x0 + 7 * (sz + gap), y, sz, "decoy", "假主力", "烏江空城計", RED)
    y += sz + 15

    # Row 6: Red Army Scouts x4 + KMT Scouts x3 + Air Recon x1 (NEW v3.3 ON-BOARD SCOUTS!)
    row_label("紅軍偵察兵算子（×4：圖板佈哨／觸軌掛情報）｜國軍偵察兵算子（×3：地面斥候）｜國軍空中偵察（×1）")
    for i in range(4):
        draw_marker(im, x0 + i * (sz + gap), y, sz, "scout_red", "紅軍偵察", f"觸軌掛情報 #{i+1}", (158, 30, 24), shape="round")
    for i in range(3):
        draw_marker(im, x0 + (i + 4) * (sz + gap), y, sz, "scout_kmt", "國軍偵察", f"觸軌掛情報 #{i+1}", (26, 66, 124), shape="round")
    draw_marker(im, x0 + 7 * (sz + gap), y, sz, "air_recon", "空中偵察", "5機場≤3格", (54, 72, 108))
    y += sz + 15

    # Row 7: Militia x4 + Fortify + Cover + 會合點 #1, #2
    row_label("國軍民團封鎖線（×4：拒馬步槍）｜築碉／毀船（碉堡）｜野戰掩護（沙袋）｜會合點標記（#1～#2）")
    for i in range(4):
        draw_marker(im, x0 + i * (sz + gap), y, sz, "militia", "民團封鎖", f"渡口/關隘 #{i+1}", (68, 86, 98))
    draw_marker(im, x0 + 4 * (sz + gap), y, sz, "fort", "築碉 -2", "碉堡 / 毀船", (62, 74, 92))
    draw_marker(im, x0 + 5 * (sz + gap), y, sz, "cover", "掩護 -1", "野戰掩護", (88, 96, 84))
    draw_marker(im, x0 + 6 * (sz + gap), y, sz, "rv", "會合點", "宿營/籌糧 #1", GREEN, shape="round")
    draw_marker(im, x0 + 7 * (sz + gap), y, sz, "rv", "會合點", "宿營/籌糧 #2", GREEN, shape="round")
    y += sz + 15

    # Row 8: 會合點 #3 + Control Track Markers (主動權, 失敗計數, VP, 全軍收攏)
    row_label("會合點標記（#3）與戰役控制軌標記（主動權｜失敗計數｜VP 桂冠勳章｜全軍收攏軍號）")
    ctrl = [
        ("rv", "會合點", "宿營/籌糧 #3", GREEN, "round"),
        ("initiative", "主動權", "紅／國翻面", RED, "rect"),
        ("tally", "失敗計數", "奪權失敗 +1", BLUE, "rect"),
        ("vp_1", "VP 個位", "0 – 9 分", GOLD, "rect"),
        ("vp_10", "VP 十位", "+10/+20/+30", GOLD, "rect"),
        ("all_pass_red", "全軍收攏", "周恩來 2/1次", RED, "rect"),
        ("all_pass_blue", "全軍收攏", "蔣介石 2/1次", BLUE, "rect"),
    ]
    for i, (k, t, s, c, sh) in enumerate(ctrl):
        draw_marker(im, x0 + i * (sz + gap), y, sz, k, t, s, c, shape=sh)
    y += sz + 16

    # Bottom wooden components checklist box
    d.rectangle([x0, y, PW - 112, PH - 108], fill=(244, 238, 222), outline=BORDER, width=3)
    draw_bold(d, (x0 + 22, y + 28), "實體四色木製配件清單（紅＝紅軍正規｜黑＝紅軍游擊｜藍＝國軍中央軍｜白＝地方軍閥）：", f_song(22), RED, anchor="lm")
    hw_lines = [
        "1. 25×5mm 行軍軌跡木條（每支縱隊上限 15 根）＋ Ø12×10mm 木製圓柱（代表各縱隊「收束點」，每支縱隊 1 枚：紅 5、黑 2、藍 3、白 5，單格定位算 0 段）。",
        "2. 10×10×10mm 四色兵力木塊（全套 106 顆：紅 32［1千人/顆］、黑 8［300人/顆］、藍 30［3千人/顆］、白 36［2500人/顆］）：置於 P.3 展示板，直接決定移除軌跡 MP 與野戰梯隊戰力！",
    ]
    hy = y + 58
    for hl in hw_lines:
        for wl in wrap_text(d, hl, f_hei(19), PW - 272):
            d.text((x0 + 22, hy), wl, font=f_hei(19), fill=INK)
            hy += 27

    footer(d, "《四渡赤水》玩家幫助卡 P.6｜22 位歷史將領肖像算子與圖像化戰術標記（A4 100% 實際大小列印）")
    return im


def main():
    pages = [
        ("aid_p01_control_battle.png", build_page1()),
        ("aid_p02_action_tables.png", build_page2()),
        ("aid_p03_display.png", build_page3()),
        ("aid_p04_actions_terrain.png", build_page4()),
        ("aid_p05_ai_campaigns.png", build_page5()),
        ("aid_p06_counters.png", build_page6()),
    ]
    pdf_path = OUT_DIR / "四渡赤水_戰役輔助與展示板_A4_300DPI.pdf"
    c = rl_canvas.Canvas(str(pdf_path), pagesize=A4)
    apw, aph = A4
    for fname, img in pages:
        p = OUT_DIR / fname
        img.save(p, optimize=False)
        c.drawImage(str(p), 0, 0, width=apw, height=aph, preserveAspectRatio=False)
        c.showPage()
    c.save()
    # Also save standalone single-page Counter Cutout Sheet PDF (P.6)
    c6_pdf = OUT_DIR / "四渡赤水_將領肖像與圖示算子剪裁版_A4_300DPI.pdf"
    c6 = rl_canvas.Canvas(str(c6_pdf), pagesize=A4)
    c6.drawImage(str(OUT_DIR / "aid_p06_counters.png"), 0, 0, width=apw, height=aph, preserveAspectRatio=False)
    c6.showPage()
    c6.save()
    print(f"PLAYER AID V3.0 DONE: {pdf_path.name} (6 pages) + {c6_pdf.name} + 6 PNGs")


if __name__ == "__main__":
    main()
