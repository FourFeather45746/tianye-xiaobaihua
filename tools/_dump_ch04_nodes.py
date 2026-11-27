# -*- coding: utf-8 -*-
"""从 ch04_zui.json 抽出逐节点摘要，供施工图节点表与最终正文对齐（一次性校对工具）。

用法：python tools/_dump_ch04_nodes.py
输出：按场景分组的「id | type | speaker | mood | 文本」清单。
"""
import io
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

with io.open(os.path.join(ROOT, "data/script/nodes/ch04_zui.json"), encoding="utf-8") as f:
    nodes = json.load(f)

SCENES = [
    ("s10_spring_ridge_night", "春夜的麦地（世遗）"),
    ("s11_fist_stone", "那一拳（世遗）"),
    ("s12_night_road", "夜路（世平）"),
    ("s13_highschool_gate", "县高中门口（白华）"),
    ("s14_shiping_hall_night", "回程与堂屋（世平）"),
]

total = 0
for sid, cn in SCENES:
    group = [n for n in nodes if n["scene"] == sid]
    print("=" * 70)
    print("## %s  %s   （%d 节点）" % (sid, cn, len(group)))
    for n in group:
        total += 1
        sp = n.get("speaker", "") or "-"
        md = n.get("mood", "") or "-"
        txt = "；".join(n["lines"])
        extra = []
        if n.get("grants"):
            extra.append("grants=" + ",".join(n["grants"]))
        if n.get("variants"):
            extra.append("variants=" + ",".join(
                "%s:%s" % (k, "/".join(v.keys())) for k, v in n["variants"].items()))
        if n.get("type") == "chapterEnd":
            extra.append("chapterEnd")
        print("%-38s | %-9s | %-8s | %-6s | %s%s" % (
            n["id"], n["type"], sp, md, txt, ("   << " + " ".join(extra)) if extra else ""))
    print()
print("TOTAL 正文节点 =", total)
