# -*- coding: utf-8 -*-
"""角色名录说明文字同步（2026-11-25）。

两件事让原来的说明过期了：
  1. 罪章去名：白华与世平在 Ch.4 不再出声也不出画（那一夜的人到 Ch.5/Ch.6 才认人）；
  2. 两个 2018 立绘真的重出了（baihua_2018 / shiping_2018，各 4 张）。

只改 note，不动 id / name / portrait / chapters。
"""
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "data", "characters.json")

NOTES = {
    "baihua": (
        "家满的母亲。2018 年车祸去世。"
        "**罪章（Ch.4）里她不再出声也不出画**——那一夜的事要等 Ch.5 的「母亲」和 Ch.6 的旧照片才认人。"
        "1990 年那段见 ch04（不出画）；2018 年那段见 baihua_2018。"
    ),
    "shiping": (
        "家满的大舅，不是父亲。失手打死世遗后终生酗酒独居，2025 冬夜死于世安坟旁。"
        "Ch.5：中秋前夜开夜车送妹妹和家满回村，车祸中活下来，捡起妹妹的围巾叠好。"
        "**罪章（Ch.4）里他不具名也不出画**——那一夜的男人只是「一个来打人的人」。"
        "2018 年那段见 shiping_2018。"
    ),
    "baihua_2018": (
        "白华 2018 年的样子，四十六岁。**ch05 不显名**：名牌写「母亲」。"
        "立绘已于 2026-11-25 重出（front / expr_2 / expr_3 / back 四张，46 岁），"
        "manifest 指向 portraits/baihua_2018/，不再复用 1990 那张。"
    ),
    "shiping_2018": (
        "世平 2018 年的样子，五十一岁。**ch05 不显名**：名牌写「大舅」，不露「世平」。"
        "立绘已于 2026-11-25 重出（front / expr_2 / expr_3 / back 四张，51 岁），"
        "manifest 指向 portraits/shiping_2018/，不再复用 1990 那张。"
    ),
}

with open(PATH, encoding="utf-8") as f:
    raw = f.read()
doc = json.loads(raw)

changed = 0
for entry in doc["characters"]:
    note = NOTES.get(entry["id"])
    if note and entry.get("note") != note:
        entry["note"] = note
        changed += 1

out = json.dumps(doc, ensure_ascii=False, indent=2)
if raw.endswith("\n"):
    out += "\n"
with open(PATH, "w", encoding="utf-8", newline="\n") as f:
    f.write(out)

print("更新 note 条数：", changed)
