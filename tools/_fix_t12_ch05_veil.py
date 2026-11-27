#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""T12 · 「离」章修订：白华 2018 立绘分龄 + 亲属关系隐晦。

两件事：
  1) 白华 2018（46 岁）单独出一版立绘 `baihua_2018`（现有那张是「三十岁上下」，
     是给 1990 章画的，2018 年用错人）。
  2) ch05 不揭示「家满的亲人是世平他们」：
     - 名牌由「白华」「世平」改成「母亲」「大舅」；
     - 拆掉「母亲 ↔ 大舅」之间的夫妻相（原著：大舅是母亲的哥哥，五十岁不成家，
       一身酒气，母亲从不责怪，只是默默地帮着他收拾）。

为什么用原始文本替换而不是 json 往返：ch05_li.json 与 dossiers.json 里
`present` 条目写成 `{ "role": "baihua", "mood": "calm" }` 的单行紧凑形式，
json.dumps 会把它展开成多行，体例就乱了。每处替换都断言命中次数，改错立刻炸。
"""
from __future__ import annotations

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(path: str) -> str:
    with open(os.path.join(ROOT, path), encoding="utf-8", newline="") as fh:
        return fh.read()


def write(path: str, text: str) -> None:
    with open(os.path.join(ROOT, path), "w", encoding="utf-8", newline="") as fh:
        fh.write(text)


def sub(text: str, old: str, new: str, expect: int, label: str) -> str:
    n = text.count(old)
    if n != expect:
        raise SystemExit("[中止] %s：期望命中 %d 处，实际 %d 处\n  原文：%s" % (label, expect, n, old))
    return text.replace(old, new)


# ---------------------------------------------------------------- 1. ch05 文本 + 角色引用

CH05 = "data/script/nodes/ch05_li.json"
t = read(CH05)

if "baihua_2018" in t:
    print("· %s 已改过，跳过" % CH05)
else:
    # 角色引用：白华 / 世平 → ch05 专用条目（名牌显示「母亲」「大舅」）
    t = sub(t, '{ "role": "baihua", "mood": "calm" }', '{ "role": "baihua_2018", "mood": "calm" }', 2, "present baihua(calm)")
    t = sub(t, '{ "role": "baihua", "mood": "warm" }', '{ "role": "baihua_2018", "mood": "warm" }', 1, "present baihua(warm)")
    t = sub(t, '"speaker": "baihua",', '"speaker": "baihua_2018",', 4, "speaker baihua")
    t = sub(t, '{ "role": "shiping", "mood": "calm" }', '{ "role": "shiping_2018", "mood": "calm" }', 3, "present shiping(calm)")
    t = sub(t, '{ "role": "shiping", "mood": "grief" }', '{ "role": "shiping_2018", "mood": "grief" }', 1, "present shiping(grief)")
    t = sub(t, '"speaker": "shiping",', '"speaker": "shiping_2018",', 3, "speaker shiping")

    # 文本：拆掉夫妻相。原著基线：「母亲见了她哥这么个熊样，倒也从没责怪什么，
    # 每次都是默默地帮着他收拾。」
    t = sub(
        t,
        '"母亲没说什么，先把他的外套拿过去挂上。"',
        '"母亲没说什么，把他的外套搭在椅背上。"',
        1, "s15_010 外套",
    )
    t = sub(t, '"母亲说：吃了再走。"', '"母亲说：锅里还有面。"', 1, "s15_011 吃了再走")
    t = sub(
        t,
        '"母亲给他倒了杯水，又去厨房下了一碗面。",\n      "面里卧了两个鸡蛋。"',
        '"母亲把水杯往他那边推了推。",\n      "灶上剩了半锅面，是白天剩的。"',
        1, "s15_012 下面卧蛋",
    )
    t = sub(t, '"母亲说：你慢点开。"', '"母亲说：慢点。"', 1, "s16_005 你慢点开")
    t = sub(t, '"母亲问了一句：到哪儿了。"', '"母亲问了一句：还有多远。"', 1, "s16_009 到哪儿了")
    t = sub(t, '"母亲说：慢点开。"', '"母亲说：慢点。"', 1, "s17_006 慢点开")
    t = sub(
        t,
        '"母亲也看见了，她的手按在大舅胳膊上。"',
        '"母亲也看见了。她没有说话。"',
        1, "s17_008 按胳膊",
    )
    write(CH05, t)
    print("✓ %s —— 14 处角色引用 + 7 处文本" % CH05)

# ---------------------------------------------------------------- 2. characters.json

CHARS = "data/characters.json"
raw = read(CHARS)
data = json.loads(raw)
entries = data["characters"]
ids = {e["id"] for e in entries}
if "baihua_2018" in ids or "shiping_2018" in ids:
    print("· %s 已改过，跳过" % CHARS)
else:
    # 插到各自的「本体」后面，方便对照
    def insert_after(anchor_id: str, entry: dict) -> None:
        for i, e in enumerate(entries):
            if e["id"] == anchor_id:
                entries.insert(i + 1, entry)
                return
        raise SystemExit("[中止] characters.json 里找不到锚点 " + anchor_id)

    insert_after("baihua", {
        "id": "baihua_2018",
        "name": "母亲",
        "portrait": "baihua_2018",
        "chapters": ["ch05"],
        "note": "白华 2018 年的样子，四十六岁。**ch05 不显名**：名牌写「母亲」。"
                "1990 年的「白华」只出声不出画，两张脸不会对上——揭示留给第六章的旧照片。"
                "立绘另出一版（现有那张是「三十岁上下」，是给 1990 章画的）。",
    })
    insert_after("shiping", {
        "id": "shiping_2018",
        "name": "大舅",
        "portrait": "shiping_2018",
        "chapters": ["ch05"],
        "note": "世平 2018 年的样子，五十一岁（沿用「五十岁的农夫」那版立绘，不用重出）。"
                "**ch05 不显名**：名牌写「大舅」，不露「世平」。",
    })
    write(CHARS, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print("✓ %s —— 新增 baihua_2018 / shiping_2018" % CHARS)

# ---------------------------------------------------------------- 3. portrait-moods.json

MOODS = "data/portrait-moods.json"
raw = read(MOODS)
data = json.loads(raw)
roles = data["roles"]
if "baihua_2018" in roles or "shiping_2018" in roles:
    print("· %s 已改过，跳过" % MOODS)
else:
    roles["baihua_2018"] = {"default": "warm", "map": {"warm": "front", "firm": "expr_2", "shock": "expr_3"}}
    roles["shiping_2018"] = {"default": "calm", "map": {"calm": "front", "wild": "expr_2", "grief": "expr_3"}}
    write(MOODS, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print("✓ %s —— 新增 baihua_2018 / shiping_2018 情绪映射" % MOODS)

# ---------------------------------------------------------------- 4. manifest.json

MANIFEST = "data/manifest.json"
raw = read(MANIFEST)
data = json.loads(raw)
portraits = data["portraits"]
if "baihua_2018" in portraits or "shiping_2018" in portraits:
    print("· %s 已改过，跳过" % MANIFEST)
else:
    # 白华 2018 的真图还没出（等豆包）。先指向现有那版，游戏不会缺图；
    # 豆包交付后跑一次入库器，路径不用改（目录名与 id 一致）。
    portraits["baihua_2018"] = {
        "front": "portraits/baihua_2018/front.webp",
        "exprs": {
            "expr_2": "portraits/baihua_2018/expr_2.webp",
            "expr_3": "portraits/baihua_2018/expr_3.webp",
        },
        "back": "portraits/baihua_2018/back.webp",
    }
    portraits["shiping_2018"] = {
        "front": "portraits/shiping_2018/front.webp",
        "exprs": {
            "expr_2": "portraits/shiping_2018/expr_2.webp",
            "expr_3": "portraits/shiping_2018/expr_3.webp",
        },
        "back": "portraits/shiping_2018/back.webp",
    }
    write(MANIFEST, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print("✓ %s —— 新增 baihua_2018 / shiping_2018 立绘条目" % MANIFEST)

# ---------------------------------------------------------------- 4b. 契约：立绘数量
CHAPTERS = "data/script/chapters.json"
raw = read(CHAPTERS)
data = json.loads(raw)
rules = data["rules"]
if rules["portraitRoles"] == 12:
    print("· %s 已改过，跳过" % CHAPTERS)
else:
    rules["portraitRoles"] = 12          # 10 → 12（baihua_2018 / shiping_2018）
    rules["portraitFilesTotal"] = 48     # 40 → 48（两个角色 × 4 张）
    write(CHAPTERS, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print("✓ %s —— rules.portraitRoles 12 / portraitFilesTotal 48" % CHAPTERS)

# ---------------------------------------------------------------- 5. dossiers.json

DOSSIERS = "data/dossiers.json"
t = read(DOSSIERS)
if '"characterIds": ["baihua", "baihua_2018"]' in t:
    print("· %s 已改过，跳过" % DOSSIERS)
else:
    t = sub(t, '"characterIds": ["baihua"],', '"characterIds": ["baihua", "baihua_2018"],', 1, "dossier_baihua characterIds")
    t = sub(t, '"characterIds": ["shiping"],', '"characterIds": ["shiping", "shiping_2018"],', 1, "dossier_shiping characterIds")
    # 白华档案里的脸改成 2018 那张：玩家在游戏里唯一见过的白华的脸就是它，
    # 档案再摆一张三十岁的，等于多出一个陌生人。
    t = sub(t, '"portrait": "baihua",', '"portrait": "baihua_2018",', 1, "dossier_baihua portrait")
    write(DOSSIERS, t)
    print("✓ %s —— 档案补角色，脸改成 2018 那版" % DOSSIERS)

print("\n全部改动已写入。")
