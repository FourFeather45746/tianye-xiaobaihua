#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""修正 T2 评审发现的 4 处数据问题（设计侧拍板）。

1. 选项数 41 —— 文档口径已改，数据本来就是 41（B09 两选项），此处仅校准。
2. M07 空号 —— 保留空号不重编号，在词表里显式声明为空。
3. F1/F2/F4/F8 被写成"所有选项同值"，导致玩家选择不影响结局 —— 拆成单一来源或可加和的 a/b 两段。
4. item_fertilizer_bag 年份 1990 → 1985（Ch1 是 1985 年）。
另：F7 由布尔改为枚举 say|write|silent，区分"说"与"写下来不署名"。
"""
import io
import json

DN = r"D:\Desktop\田野里的小白花\data\script\decision-nodes.json"
IT = r"D:\Desktop\田野里的小白花\data\items.json"

d = json.load(io.open(DN, encoding="utf-8"))
by = {n["id"]: n for n in d["nodes"]}

# ---- F1：只由 B03 写；B04 不再写 F1 ----
by["B03"]["choices"][0]["set"] = {"F1": False, "M03": "pole"}
by["B03"]["choices"][1]["set"] = {"F1": True, "M03": "breath"}
by["B03"]["choices"][2]["set"] = {"F1": False, "M03": "water"}
for c in by["B04"]["choices"]:
    c["set"] = {k: v for k, v in c["set"].items() if k != "F1"}

# ---- F2：只由 B05 写；B06 不再写 F2 ----
by["B05"]["choices"][0]["set"] = {"F2": True, "M05": "mother"}
by["B05"]["choices"][1]["set"] = {"F2": True, "M05": "father"}
by["B05"]["choices"][2]["set"] = {"F2": False, "M05": "none"}
for c in by["B06"]["choices"]:
    c["set"] = {k: v for k, v in c["set"].items() if k != "F2"}

# ---- F4 拆成 F4a(B08) / F4b(B09)，派生 F4 = F4a + F4b ----
by["B08"]["choices"][0]["set"] = {"F4a": 1, "M08": "blood"}
by["B08"]["choices"][1]["set"] = {"F4a": 0, "M08": "breath"}
by["B08"]["choices"][2]["set"] = {"F4a": 0, "M08": "torch"}
by["B09"]["choices"][0]["set"] = {"F4b": 0, "M09": "self"}
by["B09"]["choices"][1]["set"] = {"F4b": 1, "M09": "sister"}

# ---- F8 拆成 F8a(B10) / F8b(B11)，派生 F8 = F8a + F8b ----
by["B10"]["choices"][0]["set"] = {"F8a": 1, "M10": "truth"}
by["B10"]["choices"][1]["set"] = {"F8a": 0, "M10": "joke"}
by["B10"]["choices"][2]["set"] = {"F8a": 0, "M10": "silence"}
by["B11"]["choices"][0]["set"] = {"F8b": 1, "M11": "hand"}
by["B11"]["choices"][1]["set"] = {"F8b": 1, "M11": "lamp"}
by["B11"]["choices"][2]["set"] = {"F8b": 0, "M11": "year"}

# ---- F7 布尔 → 枚举 ----
by["B14"]["choices"][0]["set"] = {"F7": "say"}
by["B14"]["choices"][1]["set"] = {"F7": "write"}
by["B14"]["choices"][2]["set"] = {"F7": "silent"}

d["_rules"] = [
    "type 固定为 memory；节点内不再分支，节点整体 ≤120 字、≤4 行",
    "选项只写『记住什么』，不写『改变什么』；唯一例外是 B13/B14（改变 2026 年的现实）",
    "F5 为派生值，任何节点不得写入；requires 可以读取 F5",
    "每个可写变量只有一个写入来源：B03→F1、B05→F2、B07→F3、B08→F4a、B09→F4b、B10→F8a、B11→F8b、B13→F6、B14→F7",
    "F4 = F4a + F4b（0–2）、F8 = F8a + F8b（0–2），两者为派生值，不得直接写入",
    "F7 是枚举 say|write|silent，不要退回布尔：say 与 write 在结局判定上不同",
    "选项 next 指向该章续接节点，由编剧在章节 JSON 中补齐",
]
d["memoryMarks"]["_comment"] = (
    "M 开头的是情感/氛围标记，不参与结局判定，只改变文本变体。"
    "M01–M06、M08–M12 共 11 个；M07 为 B07 从藏尸策略改成记忆物证时废弃的空号，保留不重编号。"
)
d["memoryMarks"]["M07"] = []
d["derivedVars"] = {
    "F4": {"expr": "F4a + F4b", "range": "0–2",
           "desc": "世平的自我审判：0 只顾活命 / 1 回头看见了 / 2 听见妹妹的哭"},
    "F5": {"expr": "tier(items.length)", "range": "0–3",
           "desc": "真相完整度：0–5件=0，6–11=1，12–17=2，18–24=3"},
    "F8": {"expr": "F8a + F8b", "range": "0–2",
           "desc": "与村人的联结：0 无 / 1 说过一次或追问到旧事 / 2 两者都有"},
}
io.open(DN, "w", encoding="utf-8").write(json.dumps(d, ensure_ascii=False, indent=2))
print("decision-nodes.json 已修正")

# ---- 物证年份 ----
items = json.load(io.open(IT, encoding="utf-8"))
lst = items["items"] if isinstance(items, dict) and "items" in items else items
for it in lst:
    if it.get("id") == "item_fertilizer_bag":
        it["year"] = 1985
        print("item_fertilizer_bag 年份 -> 1985")
io.open(IT, "w", encoding="utf-8").write(json.dumps(items, ensure_ascii=False, indent=2))
print("items.json 已修正")
