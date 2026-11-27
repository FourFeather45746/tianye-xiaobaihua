# -*- coding: utf-8 -*-
"""罪章「不揭示」改造（2026-11-25）。

用户反馈：罪（Ch.4）这一章不要揭示「世遗骚扰的女子是白华」和「那个男人是大舅」。

现在这一章是怎么泄的底：
  · s13 十三屏挂 speaker=baihua  → 名牌写着「白华」；
  · s12 / s14 二十二屏挂 speaker=shiping → 名牌写着「世平」，
    而 Ch.5 里世平的名牌是「大舅」——玩家到这里自然对上了。
  两条名牌＝直接揭示，而且立绘也把脸露出来了（只藏名牌不够）。

改法：把这两批节点的 speaker 与 mood 一起去掉，变成客观镜头。
  · 正文本来就是第三人称（"他…""她…"），去掉说话人**一个字都不用改**；
  · mood 只用来选立绘帧，没有立绘就没有 mood（R15：有 mood 必有 speaker）；
  · 结果：这一章看得到做的人（世遗）和死者（世安）的脸，
    看不见被伤的人和善后的人——正是这一章要的效果。

剧情信息一点没丢：
  · 那一夜发生了什么 → 全在 s10–s13 的文本里；
  · 「那女子是白华」「那男人是大舅」→ 留给 Ch.5 / Ch.6 的名牌与旧照片。
"""
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CH04 = os.path.join(ROOT, "data", "script", "nodes", "ch04_zui.json")
TARGET = {"baihua", "shiping"}

NOTES = {
    "s11_fist_stone_017": (
        "s11→s12 的视角切换点。**不写\"同一夜\"这类连接句**——车铃一响，"
        "下一屏就是那个男人那一侧。留白比说明有力。"
        "**这一章不出现世平的名牌**：那一夜的男人只是\"一个来打人的人\"，"
        "他是谁留给 Ch.5 / Ch.6。"
    ),
    "s12_night_road_001": (
        "**人称在这里换**：世遗的\"我\"结束，那个男人的\"他\"开始。"
        "同一夜，两边的人记得不一样。**他不具名**——没有名牌也没有立绘，"
        "罪章不回答\"那男人是谁\"。"
    ),
    "s12_night_road_008": (
        "台词最多一两个字（《语感基准》§5 角色声音表）。"
        "原著那句\"非要摘几把\"压成两个字。"
    ),
    "s13_highschool_gate_001": (
        "s13 是那个女子视角插入：**只给她的负罪感，不给真相**。"
        "**她不具名**——没有名牌也没有立绘，罪章不回答\"那女子是谁\"。"
        "真相卡「那一夜」留给 Ch.6 的 B11。"
    ),
    "s13_highschool_gate_004": (
        "原著：白华\"去年考大学没考上去，这一年又复读了\"。"
        "复读＝她那年十八岁，不是十四岁。**正文里不出现名字。**"
    ),
    "s14_shiping_hall_night_007": (
        "台词两个字（《语感基准》§5）。"
        "**他不说\"他人呢\"里的\"他\"**——两个字里不藏称呼。"
    ),
}

with open(CH04, encoding="utf-8") as f:
    raw = f.read()
nodes = json.loads(raw)

touched = []
for n in nodes:
    if n.get("speaker") in TARGET:
        n.pop("speaker", None)
        n.pop("mood", None)
        touched.append(n["id"])
    if n["id"] in NOTES:
        n["note"] = NOTES[n["id"]]

out = json.dumps(nodes, ensure_ascii=False, indent=2)
if raw.endswith("\n"):
    out += "\n"
with open(CH04, "w", encoding="utf-8", newline="\n") as f:
    f.write(out)

print(f"去掉 speaker/mood 的节点数：{len(touched)}")
print("  " + ", ".join(touched))
print(f"修正 note：{len(NOTES)}")
