#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Build optimized static web assets & machine-verified game_data.js for 《赤水追擊戰》 Online Web Wargame:
  - 06_線上網頁版/assets/map_board.webp (4966 x 3508 px crisp 0.5x retina board)
  - 06_線上網頁版/assets/portraits/<leader>.webp (22 vintage 1935 portraits)
  - 06_線上網頁版/assets/markers/<kind>.png (18 illustrated tactical marker icons)
  - 06_線上網頁版/game_data.js (375-hex topology + 22 leaders + 12 full solitaire scenarios with structured setups)
"""

import json
import re
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "05_原型與輸出"))
import counter_artwork as ca

TOPO_JSON = ROOT / "01_歷史與資料" / "map_topology_v2.json"
SOLO_JSON = ROOT / "03_劇本設計" / "solitaire_scenarios_12.json"
MAP_PNG = ROOT / "05_原型與輸出" / "赤水追擊戰_v2_寫實地形版圖_A1_300DPI.png"
PORTRAITS_SRC = ROOT / "05_原型與輸出" / "portraits"

WEB_DIR = ROOT / "06_線上網頁版"
ASSETS_DIR = WEB_DIR / "assets"
PORTRAITS_OUT = ASSETS_DIR / "portraits"
MARKERS_OUT = ASSETS_DIR / "markers"
for d in (WEB_DIR, ASSETS_DIR, PORTRAITS_OUT, MARKERS_OUT):
    d.mkdir(parents=True, exist_ok=True)


LEADERS_DB = {
    "毛澤東": {"name": "毛澤東", "role": "軍委縱隊統帥", "side": "red", "stick": "red", "tac": 1, "uses": 1, "skillName": "四渡奇謀", "skillType": "traj_2d6", "desc": "行動檢定前擲兩骰，自選加或減於本次航跡總數。"},
    "周恩來": {"name": "周恩來", "role": "紅軍總政委", "side": "red", "stick": "red", "tac": 1, "uses": 2, "skillName": "全軍收攏", "skillType": "all_pass", "desc": "執行休整時升級為「全軍收攏」，令所有己方軌跡依序執行時間推移（限 2 次）。"},
    "朱德": {"name": "朱德", "role": "紅軍總司令", "side": "red", "stick": "red", "tac": 2, "uses": 1, "skillName": "總座督戰", "skillType": "die_to_6", "desc": "將本次無橋跨河移除軌跡擲一骰（直取 6 點移動力）或行動／奪權其中 1 顆骰直接改為 6。"},
    "林彪": {"name": "林彪", "role": "紅一軍團長", "side": "red", "stick": "red", "tac": 2, "uses": 1, "skillName": "神速先鋒", "skillType": "lin_biao", "desc": "奪取主動權自動成功並獲迴避；或無橋跨河時間推移免擲骰直取 6 點移動力！"},
    "彭德懷": {"name": "彭德懷", "role": "紅三軍團長", "side": "red", "stick": "red", "tac": 2, "uses": 1, "skillName": "橫刀立馬", "skillType": "attack_plus2", "desc": "下次搜索包抄、圍殲交戰或野戰主力梯隊火力檢定額外 +2。"},
    "董振堂": {"name": "董振堂", "role": "紅五軍團長", "side": "red", "stick": "red", "tac": 1, "uses": 1, "skillName": "殿後鐵盾", "skillType": "shield_1", "desc": "減免本隊或同格友軍最多 2 顆兵力木塊損失，且野戰脫離常態 +2。"},
    "羅炳輝": {"name": "羅炳輝", "role": "紅九軍團長", "side": "red", "stick": "red", "tac": 1, "uses": 1, "skillName": "烏江空城計", "skillType": "decoy_lure", "desc": "為本隊掛上「假主力」並令 3 格內最近 1 支國軍軌跡掛上「情報」標記。"},
    "陳賡": {"name": "陳賡", "role": "軍委幹部團長", "side": "red", "stick": "red", "tac": 2, "uses": 1, "skillName": "奇襲奪船", "skillType": "auto_boats", "desc": "位於★長江／金沙江渡口時，自動奪船成功（放「已奪渡船」）並清除該格民團！"},
    "曾希聖": {"name": "曾希聖", "role": "軍委二局局長", "side": "red", "stick": "red", "tac": 0, "uses": 1, "skillName": "二局破密", "skillType": "reveal_intel", "desc": "立即在任意 1 支國軍軌跡任一段掛上 1 枚「情報」標記（並解除川軍密碼迷霧）。"},
    "徐策": {"name": "徐策", "role": "川南游擊縱隊", "side": "red", "stick": "black", "tac": 1, "uses": 1, "skillName": "竹海伏擊", "skillType": "free_ambush", "desc": "對同格敵圓柱或帶情報／接觸之敵木條免費發動 1 次 +2 游擊伏擊並保留主動權。"},
    "黔北支隊": {"name": "黔北支隊", "role": "黔北烏江游擊", "side": "red", "stick": "black", "tac": 0, "uses": 1, "skillName": "拆橋擾敵", "skillType": "sabotage_river", "desc": "令 2 格內 1 支國軍下次過橋／跨河時間推移可用移動力強制 -2！"},
    "蔣介石": {"name": "蔣介石", "role": "軍事委員長", "side": "kmt", "stick": "blue", "tac": 0, "uses": 2, "skillName": "全軍收攏", "skillType": "all_pass", "desc": "休整升級為「全軍收攏」，令所有國方軌跡依序執行時間推移（限 2 次）。"},
    "薛岳": {"name": "薛岳", "role": "追剿前敵總指", "side": "kmt", "stick": "blue", "tac": 1, "uses": 1, "skillName": "伯陵合圍", "skillType": "xue_2d6", "desc": "主動搜索或圍殲時預擲兩骰扣減航跡總數，壓縮敵軍閃避空間。"},
    "周渾元": {"name": "周渾元", "role": "中央第二縱隊", "side": "kmt", "stick": "blue", "tac": 1, "uses": 1, "skillName": "烏龜殼築碉", "skillType": "auto_fort", "desc": "進入山地野戰第 1 輪全梯隊自動獲得「築碉（-2）」防禦工事。"},
    "吳奇偉": {"name": "吳奇偉", "role": "中央第一縱隊", "side": "kmt", "stick": "blue", "tac": 2, "uses": 1, "skillName": "急進猛攻", "skillType": "die_to_6", "desc": "圍殲或野戰主力梯隊火力將 1 顆骰改為 6，強行撕開防線。"},
    "上官雲相": {"name": "上官雲相", "role": "中央增援縱隊", "side": "kmt", "stick": "blue", "tac": 1, "uses": 1, "skillName": "強行急進", "skillType": "free_3mp", "desc": "本隊立即免費執行一次 3 點移動力時間推移收攏軌跡。"},
    "郭勛祺": {"name": "郭勛祺", "role": "川軍模範師", "side": "kmt", "stick": "white", "tac": 2, "prov": "四川", "uses": 1, "skillName": "川境悍將", "skillType": "attack_plus2", "desc": "四川省境內主力梯隊常態 +1；發動特技下次攻擊或野戰火力再 +2。"},
    "潘佐": {"name": "潘佐", "role": "川軍江防旅", "side": "kmt", "stick": "white", "tac": 1, "prov": "四川", "uses": 1, "skillName": "封江收船", "skillType": "river_block", "desc": "駐守長江渡口時紅軍奪船 -2；特技可於所在渡口放置民團封鎖。"},
    "廖澤": {"name": "廖澤", "role": "川南封江旅", "side": "kmt", "stick": "white", "tac": 1, "prov": "四川", "uses": 1, "skillName": "沿江戒嚴", "skillType": "river_block", "desc": "駐守長江渡口時紅軍奪船 -2；特技可於所在渡口放置民團封鎖。"},
    "王家烈": {"name": "王家烈", "role": "黔軍第25軍", "side": "kmt", "stick": "white", "tac": -1, "prov": "貴州", "uses": 1, "skillName": "黔軍急退", "skillType": "evade_token", "desc": "雙槍黔軍戰術 -1、損塊易退；特技立即獲得 1 枚迴避機動保命。"},
    "孫渡": {"name": "孫渡", "role": "滇軍追剿縱隊", "side": "kmt", "stick": "white", "tac": 1, "prov": "雲南", "uses": 1, "skillName": "輕騎脫困", "skillType": "clear_intel", "desc": "移除本隊 1 枚「情報」標記並立即獲得 1 枚迴避機動標記。"},
    "何鍵": {"name": "何鍵", "role": "湘軍湘西防線", "side": "kmt", "stick": "white", "tac": 1, "prov": "湖南", "uses": 1, "skillName": "湘西鐵壁", "skillType": "auto_fort", "desc": "湖南省境內常態 +1；特技於野戰首輪全梯隊獲「築碉（-2）」固守陣地。"},
}


# Exact machine-verified v3.0 identification pools for all 12 scenarios (1d6 -> real troop cube scale)
IDENTIFY_POOLS = {
    1: {
        "blue": [
            {"range": [1], "leaders": ["上官雲相"], "cubes": 5, "stick": "blue"},
            {"range": [2, 3], "leaders": ["上官雲相"], "cubes": 6, "stick": "blue"},
            {"range": [4, 5], "leaders": ["周渾元"], "cubes": 9, "stick": "blue"},
            {"range": [6], "leaders": ["周渾元"], "cubes": 12, "stick": "blue"},
        ],
        "white": [
            {"range": [1], "fake": True, "msg": "【虛驚情報】僅地方團丁虛張聲勢，整支白木條縱隊立即潰散移除！"},
            {"range": [2, 3], "leaders": ["王家烈"], "cubes": 4, "stick": "white"},
            {"range": [4, 5], "leaders": ["王家烈"], "cubes": 5, "stick": "white"},
            {"range": [6], "leaders": ["何鍵"], "cubes": 5, "stick": "white"},
        ],
    },
    2: {
        "white": [
            {"range": [1], "fake": True, "msg": "【虛驚情報】僅昆明保安騎兵斥候，立即移除此白木條縱隊！"},
            {"range": [2, 3], "leaders": [], "name": "滇軍地方警備旅", "cubes": 4, "stick": "white", "prov": "雲南"},
            {"range": [4, 5], "leaders": ["孫渡"], "cubes": 5, "stick": "white"},
            {"range": [6], "leaders": ["孫渡"], "cubes": 7, "stick": "white"},
        ]
    },
    3: {
        "white": [
            {"range": [1], "fake": True, "msg": "【虛驚情報】僅縣城團防保安隊，立即嚇退移除！"},
            {"range": [2, 3], "leaders": ["廖澤"], "cubes": 4, "stick": "white"},
            {"range": [4, 5], "leaders": ["廖澤"], "cubes": 5, "stick": "white"},
            {"range": [6], "leaders": ["郭勛祺"], "cubes": 7, "stick": "white"},
        ]
    },
    4: {
        "blue": [
            {"range": [1], "fake": True, "msg": "【虛驚情報】僅黔西潰兵誤傳，立即移除西路援軍 TF-B1！"},
            {"range": [2, 3], "leaders": ["王家烈"], "cubes": 4, "stick": "white"},
            {"range": [4, 5], "leaders": ["周渾元"], "cubes": 6, "stick": "blue"},
            {"range": [6], "leaders": ["周渾元"], "cubes": 12, "stick": "blue"},
        ]
    },
    5: {
        "blue": [
            {"range": [1], "leaders": ["吳奇偉"], "cubes": 5, "stick": "blue"},
            {"range": [2, 3], "leaders": ["周渾元"], "cubes": 9, "stick": "blue"},
            {"range": [4, 5], "leaders": ["周渾元"], "cubes": 12, "stick": "blue"},
            {"range": [6], "leaders": ["周渾元", "薛岳"], "cubes": 12, "stick": "blue"},
        ],
        "white": [
            {"range": [1], "leaders": [], "name": "地方保安旅", "cubes": 4, "stick": "white"},
            {"range": [2, 3], "leaders": ["潘佐"], "cubes": 5, "stick": "white"},
            {"range": [4, 5], "leaders": ["郭勛祺"], "cubes": 7, "stick": "white"},
            {"range": [6], "leaders": ["孫渡"], "cubes": 9, "stick": "white"},
        ],
    },
    6: {
        "red_unique": [
            {"key": "decoy", "weight": 1, "fake": True, "msg": "【假主力旗號】僅百名游擊疑兵插旗燒火！立即移除此紅木條（白追一場空）！"},
            {"key": "luo", "weight": 1, "leaders": ["羅炳輝"], "cubes": 4, "stick": "red", "name": "紅九軍團"},
            {"key": "lin", "weight": 1, "leaders": ["林彪"], "cubes": 7, "stick": "red", "name": "紅一軍團"},
            {"key": "peng", "weight": 1, "leaders": ["彭德懷"], "cubes": 6, "stick": "red", "name": "紅三軍團"},
            {"key": "mao", "weight": 2, "leaders": ["毛澤東", "朱德"], "cubes": 5, "stick": "red", "name": "毛朱軍委中樞", "isHQ": True},
        ]
    },
    7: {
        "TF-W1": [
            {"range": [1], "leaders": ["郭勛祺"], "cubes": 5, "stick": "white"},
            {"range": [2, 3, 4], "leaders": ["郭勛祺"], "cubes": 7, "stick": "white"},
            {"range": [5, 6], "leaders": ["郭勛祺", "潘佐"], "cubes": 9, "stick": "white"},
        ],
        "TF-W2": [
            {"range": [1], "leaders": ["廖澤"], "cubes": 4, "stick": "white"},
            {"range": [2, 3, 4], "leaders": ["廖澤"], "cubes": 5, "stick": "white"},
            {"range": [5, 6], "leaders": ["潘佐"], "cubes": 7, "stick": "white"},
        ],
    },
    8: {},
    9: {
        "white": [
            {"range": [1], "leaders": [], "name": "川軍新兵補充旅", "cubes": 4, "stick": "white", "prov": "四川"},
            {"range": [2, 3], "leaders": [], "name": "劉湘第21軍獨立旅", "cubes": 5, "stick": "white", "prov": "四川", "tac": 1},
            {"range": [4, 5], "leaders": [], "name": "潘文華川南總預備師", "cubes": 7, "stick": "white", "prov": "四川", "tac": 1},
            {"range": [6], "leaders": [], "name": "劉湘模範警衛師", "cubes": 9, "stick": "white", "prov": "四川", "tac": 2},
        ]
    },
    10: {
        "white": [
            {"range": [1], "fake": True, "msg": "【虛驚情報】黔東保安團聞風逃散，湘黔公路東段門戶洞開！"},
            {"range": [2, 3], "leaders": ["王家烈"], "cubes": 4, "stick": "white"},
            {"range": [4, 5], "leaders": ["何鍵"], "cubes": 5, "stick": "white", "name": "湘軍第19師李覺旅"},
            {"range": [6], "leaders": ["何鍵"], "cubes": 7, "stick": "white", "name": "湘軍主力縱隊"},
        ]
    },
    11: {
        "red_unique": [
            {"key": "luo", "weight": 1, "leaders": ["羅炳輝"], "cubes": 4, "stick": "red", "name": "紅九軍團"},
            {"key": "chen", "weight": 1, "leaders": ["陳賡"], "cubes": 3, "stick": "red", "name": "陳賡幹部團尖刀"},
            {"key": "peng", "weight": 1, "leaders": ["彭德懷"], "cubes": 6, "stick": "red", "name": "紅三軍團"},
            {"key": "lin", "weight": 1, "leaders": ["林彪"], "cubes": 7, "stick": "red", "name": "紅一軍團"},
            {"key": "mao", "weight": 2, "leaders": ["毛澤東", "朱德", "董振堂"], "cubes": 7, "stick": "red", "name": "毛朱中樞兵團", "isHQ": True},
        ]
    },
    12: {},
}


# Scenario-specific structured targets, markers & camera focus
SCENARIO_META_EXTRA = {
    1: {
        "focusHex": "1808",
        "rvHexes": ["1806", "1907", "1607"],
        "militiaHexes": ["1508"],
        "brokenFerries": [["1708", "1709"], ["1608", "1609"], ["1509", "1510"]],
        "breakoutHexes": ["1308", "2107"],
        "minRvForBreakout": 1,
        "rvVp": 2,
        "breakoutVp": 4,
        "hqLeaders": {"red": [], "kmt": []},
        "reinforcements": [
            {"slot": "TF-G2", "side": "red", "stick": "black", "name": "黔北游擊支隊", "hex": "1907", "leaders": ["黔北支隊"], "cubes": 2, "vpCost": 1}
        ],
    },
    2: {
        "focusHex": "0512",
        "rvHexes": [],
        "militiaHexes": ["0512", "0212", "0611"],
        "brokenFerries": [],
        "breakoutHexes": ["0410"],
        "goalCities": ["0410"],
        "hqLeaders": {"red": ["朱德"], "kmt": []},
        "reinforcements": [],
    },
    3: {
        "focusHex": "1205",
        "rvHexes": ["1205", "1204", "1006"],
        "militiaHexes": [],
        "brokenFerries": [],
        "breakoutHexes": ["1006", "1204"],
        "goalCities": ["1204", "1006"],
        "rvVp": 2,
        "hqLeaders": {"red": [], "kmt": []},
        "reinforcements": [],
    },
    4: {
        "focusHex": "1707",
        "rvHexes": [],
        "militiaHexes": [],
        "brokenFerries": [],
        "breakoutHexes": [],
        "goalCities": ["1707", "1708"],
        "hqLeaders": {"red": [], "kmt": []},
        "reinforcements": [
            {"slot": "TF-R3", "side": "red", "stick": "red", "name": "陳賡幹部團", "hex": "1705", "leaders": ["陳賡", "朱德"], "cubes": 3, "vpCost": 2}
        ],
    },
    5: {
        "focusHex": "1508",
        "rvHexes": ["1508", "1308"],
        "militiaHexes": [],
        "brokenFerries": [],
        "breakoutHexes": ["1308", "1406"],
        "goalCities": ["1508", "1308"],
        "rvVp": 3,
        "hqLeaders": {"red": ["曾希聖"], "kmt": []},
        "reinforcements": [
            {"slot": "TF-R3", "side": "red", "stick": "red", "name": "苟壩新三人團解鎖", "hex": "1607", "leaders": ["毛澤東", "周恩來"], "cubes": 2, "vpCost": 2}
        ],
    },
    6: {
        "focusHex": "1610",
        "rvHexes": [],
        "militiaHexes": ["1610"],
        "brokenFerries": [],
        "breakoutHexes": ["1312", "1910"],
        "defendCity": "1610",
        "hqLeaders": {"red": [], "kmt": ["薛岳", "蔣介石"]},
        "reinforcements": [],
    },
    7: {
        "focusHex": "1505",
        "rvHexes": [],
        "militiaHexes": ["1306"],
        "brokenFerries": [],
        "breakoutHexes": ["1206"],
        "goalCities": ["1206"],
        "requireZhaxiToEnd": True,
        "hqLeaders": {"red": ["周恩來", "曾希聖"], "kmt": []},
        "reinforcements": [],
    },
    8: {
        "focusHex": "0808",
        "rvHexes": [],
        "militiaHexes": ["0609", "0611", "0808"],
        "brokenFerries": [],
        "breakoutHexes": ["0406", "0410"],
        "goalCities": ["0406", "0410"],
        "hqLeaders": {"red": ["周恩來", "曾希聖"], "kmt": []},
        "reinforcements": [],
    },
    9: {
        "focusHex": "1304",
        "rvHexes": ["1103"],
        "militiaHexes": ["1403", "1503"],
        "brokenFerries": [],
        "breakoutHexes": ["1201", "1501"],
        "goalCities": ["1103", "1201", "1501"],
        "rvVp": 4,
        "hqLeaders": {"red": ["周恩來", "曾希聖"], "kmt": []},
        "reinforcements": [],
    },
    10: {
        "focusHex": "2107",
        "rvHexes": [],
        "militiaHexes": ["2107", "2207"],
        "brokenFerries": [],
        "breakoutHexes": ["2407", "2305", "2508"],
        "goalCities": ["2407", "2305", "2508"],
        "hqLeaders": {"red": ["周恩來", "曾希聖"], "kmt": []},
        "reinforcements": [],
    },
    11: {
        "focusHex": "0813",
        "rvHexes": [],
        "militiaHexes": ["0512", "0212", "0611", "0609"],
        "brokenFerries": [],
        "breakoutHexes": ["0410", "0406"],
        "defendCity": "0515",
        "hqLeaders": {"red": [], "kmt": ["蔣介石"]},
        "reinforcements": [],
    },
    12: {
        "focusHex": "1607",
        "rvHexes": [],
        "militiaHexes": ["1403", "0411", "0611", "2107"],
        "brokenFerries": [],
        "breakoutHexes": ["1201", "1501", "2407", "2305", "2508", "0410", "0406"],
        "goalCities": ["1708", "1308", "1206", "1508"],
        "hqLeaders": {"red": ["周恩來", "曾希聖"], "kmt": ["蔣介石"]},
        "reinforcements": [
            {"slot": "TF-G2", "side": "red", "stick": "black", "name": "黔北游擊支隊", "hex": "1907", "leaders": ["黔北支隊"], "cubes": 2, "vpCost": 1}
        ],
    },
}


TF_NAMES = {
    "TF-R1": "紅一軍團",
    "TF-R2": "紅三軍團",
    "TF-R3": "軍委縱隊",
    "TF-R4": "紅九軍團",
    "TF-R5": "紅五軍團",
    "TF-G1": "川南游擊隊",
    "TF-G2": "黔北游擊隊",
    "TF-B1": "中央第二縱隊",
    "TF-B2": "中央第一縱隊",
    "TF-B3": "中央增援縱隊",
    "TF-W1": "川軍主力縱隊",
    "TF-W2": "川康江防縱隊",
    "TF-W3": "黔軍第25軍",
    "TF-W4": "滇軍追剿縱隊",
    "TF-W5": "湘軍防線縱隊",
}


def parse_stick_color(stick_str: str) -> str:
    if "黑" in stick_str:
        return "black"
    if "藍" in stick_str:
        return "blue"
    if "白" in stick_str:
        return "white"
    return "red"


def parse_leaders(leader_str: str) -> list[str]:
    if "未辨識" in leader_str:
        return []
    # Match known leaders in LEADERS_DB (including borrowed counter notes like "借羅炳輝算子")
    found = []
    # First check explicit names before "借"
    main_part = leader_str.split("（總部")[0]
    for lname in LEADERS_DB:
        if lname in main_part and lname not in found:
            found.append(lname)
    return found


SLOT_ZH_MAP = {
    "TF-R1": "紅1號", "TF-R2": "紅2號", "TF-R3": "紅3號", "TF-R4": "紅4號", "TF-R5": "紅5號",
    "TF-G1": "黑1號", "TF-G2": "黑2號",
    "TF-B1": "藍1號", "TF-B2": "藍2號", "TF-B3": "藍3號",
    "TF-W1": "白1號", "TF-W2": "白2號", "TF-W3": "白3號", "TF-W4": "白4號", "TF-W5": "白5號",
}


def parse_tf_entry(tf_raw: dict, side: str, sc_num: int) -> dict:
    slot = tf_raw.get("slot_id") or tf_raw["slot"]
    display_slot = SLOT_ZH_MAP.get(slot, tf_raw["slot"])
    stick = parse_stick_color(tf_raw["stick"])
    pos_str = tf_raw["pos"]
    offmap = "場外" in pos_str
    hexes = re.findall(r"`(\d{4})`", pos_str)
    unidentified = "未辨識" in tf_raw["leaders"] or "未辨識" in tf_raw["cubes"]
    leaders = parse_leaders(tf_raw["leaders"])
    mc = re.search(r"`?(\d+)`?\s*顆?[紅黑藍白]?塊", tf_raw["cubes"])
    cubes = int(mc.group(1)) if mc else (0 if unidentified else 3)
    has_baggage = "輜重" in tf_raw["cubes"] or "大搬家" in tf_raw["form"]
    has_decoy = "假主力" in tf_raw["form"]
    is_hq = (slot == "TF-R3" and "毛澤東" in leaders)
    display_name = TF_NAMES.get(slot, display_slot)
    if unidentified:
        display_name = "未辨識紅軍縱隊" if side == "red" else "未辨識國軍縱隊"
    elif sc_num == 2 and slot == "TF-R3":
        display_name = "陳賡幹部團"
    elif sc_num == 3 and slot == "TF-R4":
        display_name = "川南特遣支隊"
    is_station = (not offmap) and (len(hexes) == 1) and ("軌跡" not in tf_raw["form"])
    return {
        "id": slot,
        "displaySlot": display_slot,
        "name": display_name,
        "side": side,
        "stick": stick,
        "hexes": [] if offmap else hexes,
        "isStation": is_station,
        "entryHex": hexes[0] if (offmap and hexes) else None,
        "offmap": offmap,
        "unidentified": unidentified,
        "leaders": leaders,
        "cubes": cubes,
        "hasBaggage": has_baggage,
        "hasDecoy": has_decoy,
        "isHQ": is_hq,
        "evasive": 0,
        "contact": False,
        "intelHexes": [],
    }


def export_images():
    webp_p = ASSETS_DIR / "map_board.webp"
    if not webp_p.exists() or MAP_PNG.stat().st_mtime > webp_p.stat().st_mtime:
        print("1/3 Exporting high-res WebP map board (4966 x 3508)...")
        im = Image.open(MAP_PNG).convert("RGB")
        mw, mh = im.size
        half_im = im.resize((mw // 2, mh // 2), Image.Resampling.LANCZOS)
        half_im.save(webp_p, "WEBP", quality=86, method=4)

    print("2/3 Exporting 22 vintage leader portraits & 18 illustrated marker icons...")
    for p in sorted(PORTRAITS_SRC.glob("*.png")):
        pim = ca.make_cameo_portrait(p, 180, 228)
        pim.save(PORTRAITS_OUT / f"{p.stem}.webp", "WEBP", quality=88)

    marker_specs = [
        ("baggage", "大搬家", "負重+2塊", (132, 62, 28), "rect"),
        ("zhaxi", "扎西整編", "紅軍+1移動", (52, 98, 58), "rect"),
        ("intel", "情報", "軌跡情報", (196, 134, 24), "rect"),
        ("contact", "接觸", "鎖定目標", (178, 52, 28), "rect"),
        ("evasive", "迴避機動", "防禦/奪權", (44, 114, 72), "round"),
        ("boats", "已奪渡船", "★渡口過江", (178, 126, 32), "rect"),
        ("decoy", "假主力", "空城疑兵", (164, 32, 26), "rect"),
        ("militia", "民團封鎖", "渡口/關隘", (68, 86, 98), "rect"),
        ("scout_red", "紅軍偵察", "觸軌掛情報", (158, 30, 24), "round"),
        ("scout_kmt", "國軍偵察", "觸軌掛情報", (26, 66, 124), "round"),
        ("air_recon", "空中偵察", "5機場≤3格", (54, 72, 108), "rect"),
        ("fort", "築碉 -2", "碉堡/毀船", (62, 74, 92), "rect"),
        ("cover", "掩護 -1", "野戰掩護", (88, 96, 84), "rect"),
        ("rv", "會合點", "宿營/籌糧", (52, 98, 58), "round"),
        ("initiative", "主動權", "紅/國翻面", (164, 32, 26), "rect"),
        ("tally", "失敗計數", "奪權失敗+1", (24, 68, 128), "rect"),
        ("vp_1", "勝利分", "勝負點數", (168, 122, 36), "rect"),
        ("all_pass_red", "全軍收攏", "紅方總收尾", (164, 32, 26), "rect"),
        ("all_pass_blue", "全軍收攏", "國方總收尾", (24, 68, 128), "rect"),
    ]
    for kind, title, sub, bg, sh in marker_specs:
        tile = ca.render_illustrated_marker_tile(262, kind, title, sub, bg, shape=sh).resize((160, 160), Image.Resampling.LANCZOS)
        tile.save(MARKERS_OUT / f"{kind}.png", optimize=True)


def build_game_data():
    print("3/3 Compiling game_data.js (375 hexes, rivers, ferries, highways, 22 leaders, 12 scenarios)...")
    topo_raw = json.loads(TOPO_JSON.read_text(encoding="utf-8"))
    solo_raw = json.loads(SOLO_JSON.read_text(encoding="utf-8"))

    hexes = {}
    for h in topo_raw["hexes"]:
        hexes[h["id"]] = {
            "id": h["id"],
            "col": h["col"],
            "row": h["row"],
            "x": round(h["x_px"], 1),
            "y": round(h["y_px"], 1),
            "lv": h["elevation_level"],
            "elev": h["elev_mean_m"],
            "name": h["name"],
            "prov": h["province"],
            "city": h["city_box"],
            "air": h["airbase"],
            "pass": h["is_pass"],
            "hw": bool(h.get("highway", False)),
            "peak": bool(h.get("is_peak", h["elevation_level"] >= 4)),
            "basin": h["basin_exposed"],
            "fog": h["permanent_fog"],
            "nb": h["neighbors"],
        }

    impassable = []
    unbridged_rivers = []
    ferries = {}
    for riv in topo_raw["rivers"]:
        for a, b in riv.get("impassable_edges", []):
            key = "-".join(sorted([a, b]))
            impassable.append(key)
        for a, b in riv.get("unbridged_river_edges", []):
            key = "-".join(sorted([a, b]))
            unbridged_rivers.append(key)
        for f in riv["ferries"]:
            a, b = f["pair"]
            key = "-".join(sorted([a, b]))
            ferries[key] = {
                "key": key,
                "name": f["name"],
                "river": riv["name"],
                "pair": [a, b],
                "breakout": f["type"] == "breakout_crossing",
                "mid": [round(f["mid_px"][0], 1), round(f["mid_px"][1], 1)],
            }

    highways = []
    for hw in topo_raw["highways_1935"]:
        for a, b in hw["edges"]:
            key = "-".join(sorted([a, b]))
            if key not in highways:
                highways.append(key)

    scenarios_out = [
        {
            "num": 0,
            "code": "教學",
            "series": "🎓 新手必玩互動教學",
            "title": "赤水初啼：情報木條、移除軌跡移動力與梯隊野戰十步演練",
            "date": "1935 年 2 月下旬（二渡赤水—婁山關教學演練）",
            "kind": "互動式新手教學劇本（一步一步手把手引導）",
            "scaleTag": "新手教學｜紅方 3 縱隊對國方 2 縱隊（含十步即時高亮指引）",
            "playerSideLabel": "紅方（教學指導官全程引導）",
            "theaterFocus": "扎西—敘永—古藺—赤水河—習水—松坎—綏陽—婁山關—遵義—息烽—貴陽大縱深走廊",
            "epigraph": "「地圖上的木條不是死板的腳印，而是橫跨數百里、讓四十萬敵軍摸不清虛實的情報迷陣；把木條拔短收束的瞬間，就是紅軍鐵拳出擊之時！」——《赤水追擊戰》戰術講武堂",
            "scene": (
                "1935 年 2 月下旬，完成扎西整編的紅軍正準備二渡赤水殺回黔北！"
                "在本互動教學劇本中，教學指導官將一步一步帶領你親手操作《赤水追擊戰》的長軌跡與主動權系統："
                "體驗「免花移動力從軌跡兩端同時延伸，一口氣拉出橫跨川黔 8～10 根木條的聲東擊西大迂迴迷霧線」、「四色 10 公釐木塊真實人數決定時間推移（移除軌跡）移動力」、"
                "親手對紅九軍團 8 根跨河長軌跡擲一骰拔除川南舊尾收過赤水河、觀看貴陽吳奇偉縱隊跨烏江一口氣鋪出 9 根藍木條並親手擲兩骰奪回主動權、"
                "派出紅軍偵察兵與發動「情報鎖定」瞬間收束王家烈橫貫黔北的 7 根白木條防線，最後將 8 顆紅木塊分堆為「3+3+2 三個戰鬥梯隊」攻克婁山關奪下遵義！"
            ),
            "objective": "跟隨螢幕上方【教學指導官】的 10 個步驟提示，親手鋪設雙端 8～10 根長軌跡大迂迴、跨河拔除 8 根長軌舊尾、奪回主動權、鎖定收束黔軍 7 根白木條防線並攻克婁山關（1707）與遵義（1708）畢業！",
            "setupText": {
                "initiative": "紅方（玩家）。主動權失敗計數置於 0。",
                "map_area": "聚焦敘永（1306）—古藺（1406）—赤水河—松坎（1705）—綏陽（1806）—婁山關（1707）—遵義（1708）—貴陽（1610）大縱深戰區（全圖 375 格皆開放）。",
                "zhaxi": "已完成扎西整編（紅一軍團 8 顆紅木塊＝8,000 人 → 移除軌跡 4 點移動力；紅九軍團 4 顆紅木塊＝4,000 人 → 6 點移動力）。",
                "markers": "於 1706 桐梓放置 1 枚「會合點」標記。",
                "reinforcements": "總部配屬周恩來（全軍收攏×2）與曾希聖（二局破密掛情報×1）。",
            },
            "theEnd": "完成全部 10 個互動教學步驟（攻克婁山關後將紅軍軌跡或圓柱延伸進占 1708 遵義）即圓滿畢業！",
            "specialRules": [
                "互動高亮指引：每一步都會在地圖目標六角格與下方對應按鈕上顯示金色脈衝光圈，手機與電腦皆可輕鬆跟著點選。",
                "純正軌跡與移動力規則：鋪設木條不花移動力（上限 15 根，大江須走橋／渡口，赤水河可無橋涉水）；移除木條才花費移動力：過橋／渡口固定 1 點、同高度非山峰 1 點（沿公路 0.5 點）、高度變化或標示山峰（4–7 級）一律 2 點（沿公路 1 點）。僅跨過無橋赤水河段才改擲一骰決定可用移動力！",
            ],
            "actionTable": {
                "col_header": "教學演練階段",
                "cols": ["初階（二渡赤水）", "中階（進逼婁山關）", "後階（爭奪遵義）"],
                "modifiers": "教學劇本無額外擲骰修正。",
                "rows": [
                    ["1", "北援", "北援", "搜剿"],
                    ["2", "北援", "北援", "搜剿"],
                    ["3", "收攏", "北援", "北援"],
                    ["4", "北援", "收攏", "搜剿"],
                    ["5", "收攏", "搜剿", "收攏"],
                    ["6", "收攏", "收攏", "收攏"],
                ],
                "codes": [
                    ["北援（北援鋪軌）", "貴陽（1610）之吳奇偉縱隊跨烏江渡向黔北一口氣鋪設 9 根藍木條長軌（行軍佈勢保留主動權，國方將繼續行動！）。"],
                    ["搜剿（迫使交戰）", "最近紅軍之國軍延伸軌跡並對同格紅軍發動搜索包抄（結尾紅方可擲兩骰奪取主動權！）。"],
                    ["收攏（休整收攏）", "木條最長的國軍縱隊執行時間推移拔除遠端木條並移交主動權。"],
                ],
            },
            "identifyTableText": None,
            "scoring": [
                "啟動 1706 桐梓「會合點」標記：+2 分",
                "每打掉國軍 1 顆兵力木塊：+1 分（擊潰整支敵軍額外 +3 分）",
                "紅軍位於婁山關（1707）：+2 分；位於遵義（1708）：+4 分",
                "紅方每損失 1 顆紅木塊：-1 分",
            ],
            "debriefing": [
                ["8 分以上", "【特優畢業・運動戰大師！】你已完美掌握「鋪設木條免移動力、移除木條花移動力（無橋跨河擲一骰）」與「1–3 塊分堆梯隊山地野戰」的全部精髓！現在請出征劇本 01《孤軍唱空城》！"],
                ["5 至 7 分", "【優秀畢業・指揮若定！】你順利二渡赤水、鎖定並擊破婁山關黔軍奪取遵義，已完全熟悉核心流程！"],
                ["2 至 4 分", "【合格結業！】你已完成軌跡鋪設、時間推移拔木條與梯隊野戰演練，準備好進入正式劇本！"],
                ["0 至 1 分", "【初試啼聲】你已了解基本操作，建議進入劇本 01 小規模實戰磨練！"],
                ["-1 分以下", "【勝敗乃兵家常事】隨時可按「重練」再體驗一次十步教學！"],
            ],
            "structured": {
                "playerSide": "red",
                "enemySide": "kmt",
                "initialInitiative": "red",
                "initialTally": 0,
                "zhaxiDone": True,
                "focusHex": "1506",
                "rvHexes": ["1706"],
                "militiaHexes": [],
                "brokenFerries": [],
                "breakoutHexes": ["1708"],
                "goalCities": ["1707", "1708"],
                "hqLeaders": {"red": ["周恩來", "曾希聖"], "kmt": []},
                "reinforcements": [],
                "tfs": [
                    {
                        "id": "TF-R1",
                        "displaySlot": "紅1號",
                        "name": "紅一軍團",
                        "side": "red",
                        "stick": "red",
                        "hexes": ["1406"],
                        "isStation": True,
                        "entryHex": None,
                        "offmap": False,
                        "unidentified": False,
                        "leaders": ["林彪", "彭德懷"],
                        "cubes": 8,
                        "hasBaggage": False,
                        "hasDecoy": False,
                        "isHQ": False,
                        "evasive": 0,
                        "contact": False,
                        "intelHexes": [],
                    },
                    {
                        "id": "TF-R4",
                        "displaySlot": "紅4號",
                        "name": "紅九軍團",
                        "side": "red",
                        "stick": "red",
                        "hexes": ["1204", "1205", "1305", "1404", "1504", "1505", "1506", "1606"],
                        "isStation": False,
                        "entryHex": None,
                        "offmap": False,
                        "unidentified": False,
                        "leaders": ["羅炳輝"],
                        "cubes": 4,
                        "hasBaggage": False,
                        "hasDecoy": False,
                        "isHQ": False,
                        "evasive": 0,
                        "contact": False,
                        "intelHexes": [],
                    },
                    {
                        "id": "TF-R3",
                        "displaySlot": "紅3號",
                        "name": "幹部先遣團",
                        "side": "red",
                        "stick": "red",
                        "hexes": ["1706"],
                        "isStation": True,
                        "entryHex": None,
                        "offmap": False,
                        "unidentified": False,
                        "leaders": ["陳賡"],
                        "cubes": 3,
                        "hasBaggage": False,
                        "hasDecoy": False,
                        "isHQ": False,
                        "evasive": 0,
                        "contact": False,
                        "intelHexes": [],
                    },
                    {
                        "id": "TF-W3",
                        "displaySlot": "白3號",
                        "name": "黔軍黔北防線",
                        "side": "kmt",
                        "stick": "white",
                        "hexes": ["1508", "1608", "1708", "1707", "1807", "1907", "1908"],
                        "isStation": False,
                        "entryHex": None,
                        "offmap": False,
                        "unidentified": False,
                        "leaders": ["王家烈"],
                        "cubes": 5,
                        "hasBaggage": False,
                        "hasDecoy": False,
                        "isHQ": False,
                        "evasive": 0,
                        "contact": False,
                        "intelHexes": [],
                    },
                    {
                        "id": "TF-B2",
                        "displaySlot": "藍2號",
                        "name": "中央第一縱隊（吳奇偉）",
                        "side": "kmt",
                        "stick": "blue",
                        "hexes": ["1610"],
                        "isStation": True,
                        "entryHex": None,
                        "offmap": False,
                        "unidentified": False,
                        "leaders": ["吳奇偉"],
                        "cubes": 5,
                        "hasBaggage": False,
                        "hasDecoy": False,
                        "isHQ": False,
                        "evasive": 0,
                        "contact": False,
                        "intelHexes": [],
                    },
                ],
                "identifyPool": {},
            },
        }
    ]
    for sc in solo_raw["scenarios"]:
        num = sc["num"]
        default_side = sc.get("default_side", "kmt" if num in (6, 11) else "red")
        init_side = "kmt" if num in (6, 11) else "red"
        init_tally = 1 if "置於 `1`" in sc["setup"]["initiative"] else 0
        extra = SCENARIO_META_EXTRA[num]

        tfs = []
        red_list = sc["setup"].get("red_tfs", sc["setup"]["player_tfs"] if default_side == "red" else sc["setup"]["enemy_tfs"])
        kmt_list = sc["setup"].get("kmt_tfs", sc["setup"]["enemy_tfs"] if default_side == "red" else sc["setup"]["player_tfs"])
        for rtf in red_list:
            tfs.append(parse_tf_entry(rtf, "red", num))
        for ktf in kmt_list:
            tfs.append(parse_tf_entry(ktf, "kmt", num))

        # Validate every TF hex chain against topology!
        for tf in tfs:
            assert not tf["unidentified"], f"Sc#{num} TF {tf['id']} must be open-info in v4.0"
            for hid in tf["hexes"]:
                assert hid in hexes, f"Sc#{num} TF {tf['id']} invalid hex {hid}"
            for h1, h2 in zip(tf["hexes"], tf["hexes"][1:]):
                assert h2 in hexes[h1]["nb"], f"Sc#{num} TF {tf['id']} non-adjacent {h1}->{h2}"

        scenarios_out.append({
            "num": num,
            "code": sc["code"],
            "series": sc["series"],
            "title": sc["title"],
            "date": sc["date"],
            "kind": sc["kind"],
            "scaleTag": sc["scale_tag"],
            "playerSideLabel": sc["player_side"],
            "dualPlayable": True,
            "defaultSide": default_side,
            "theaterFocus": sc["theater_focus"],
            "epigraph": sc["epigraph"],
            "scene": sc["scene"],
            "objective": sc["objective"],
            "redObjective": sc.get("red_objective", sc["objective"]),
            "kmtObjective": sc.get("kmt_objective", "封鎖並圍殲紅軍主力。"),
            "setupText": sc["setup"],
            "theEnd": sc["the_end"],
            "specialRules": sc["special_rules"],
            "actionTable": sc.get("action_table"),
            "identifyTableText": sc.get("identify_table"),
            "scoring": sc["scoring"],
            "debriefing": sc["debriefing"],
            "structured": {
                "playerSide": default_side,
                "enemySide": "red" if default_side == "kmt" else "kmt",
                "defaultSide": default_side,
                "initialInitiative": init_side,
                "initialTally": init_tally,
                "zhaxiDone": sc["zhaxi_done"],
                "tfs": tfs,
                "identifyPool": {},
                **extra,
            },
        })

    payload = {
        "meta": {
            "canvasW": topo_raw["meta"]["projection"]["canvas_w_px"],
            "canvasH": topo_raw["meta"]["projection"]["canvas_h_px"],
            "rPx": topo_raw["meta"]["projection"]["r_px"],
            "dyPx": topo_raw["meta"]["projection"]["dy_px"],
            "elevationLevels": topo_raw["meta"]["elevation_levels"],
        },
        "hexes": hexes,
        "impassable": sorted(set(impassable)),
        "unbridgedRivers": sorted(set(unbridged_rivers)),
        "ferries": ferries,
        "highways": sorted(set(highways)),
        "leaders": LEADERS_DB,
        "intro": solo_raw["intro"],
        "universalAiCard": solo_raw["intro"].get("universal_ai_card"),
        "scenarios": scenarios_out,
    }

    js_content = "// Auto-generated by build_web_assets.py — DO NOT EDIT MANUALLY\nwindow.GAME_DATA = " + json.dumps(payload, ensure_ascii=False) + ";\n"
    out_js = WEB_DIR / "game_data.js"
    out_js.write_text(js_content, encoding="utf-8")
    print(f"DONE! game_data.js size = {out_js.stat().st_size / 1024:.1f} KB, map_board.webp = {(ASSETS_DIR / 'map_board.webp').stat().st_size / 1024 / 1024:.2f} MB")


if __name__ == "__main__":
    export_images()
    build_game_data()
