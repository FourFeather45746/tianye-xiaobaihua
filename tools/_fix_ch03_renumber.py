# -*- coding: utf-8 -*-
"""Ch.3 落盘后校准：删掉 s08 里一个重复的「回头看」节点，并把 s08 编号重排为连续。"""
import io
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.join(ROOT, "data/script/nodes/ch03_yi.json")

with io.open(P, encoding="utf-8") as f:
    nodes = json.load(f)

DROP = "s08_egg_road_003"
nodes = [n for n in nodes if n["id"] != DROP]

# 把 _003 的「回头看」并进 _002（原本的 _004）
for n in nodes:
    if n["id"] == "s08_egg_road_004":
        n["lines"] = [
            "土路两边堆着麦秸垛。",
            "垛上的麦秸让露水打湿了，一碰就掉。",
            "我绕着垛走，不蹭。",
            "走到头一个坡，我回头看了一眼。",
        ]
        n.pop("note", None)

def renum(name):
    m = re.match(r"^s08_egg_road_(\d{3})$", name)
    if not m:
        return name
    n = int(m.group(1))
    return "s08_egg_road_%03d" % (n - 1 if n >= 4 else n)

for n in nodes:
    n["id"] = renum(n["id"])
    if n.get("next"):
        n["next"] = renum(n["next"])

with io.open(P, "w", encoding="utf-8", newline="") as f:
    json.dump(nodes, f, ensure_ascii=False, indent=2)
    f.write("\n")

print("节点数:", len(nodes))
import collections
print(collections.Counter(n["scene"] for n in nodes))
print([n["id"] for n in nodes if n["scene"] == "s08_egg_road"])
