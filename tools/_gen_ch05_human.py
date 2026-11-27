# -*- coding: utf-8 -*-
"""由 data/script/nodes/ch05_li.json 生成第五章「离」人读版主稿（json + md）。

用法：python tools/_gen_ch05_human.py
产出：handoff/第五章主稿_57节点.json ／ handoff/第五章主稿_57节点.md
"""
import io
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data/script/nodes/ch05_li.json")
OUT_JSON = os.path.join(ROOT, "handoff/第五章主稿_57节点.json")
OUT_MD = os.path.join(ROOT, "handoff/第五章主稿_57节点.md")

SCENES = [
    ("s15_midautumn_yard", "中秋前的院子"),
    ("s16_stairwell", "楼道与上车"),
    ("s17_in_car", "夜车：国道与土路"),
    ("s18_after_crash", "事后：医院与回家"),
]

SPEAKER = {
    "jiaman_11": "家满（11 岁）jiaman_11",
    "baihua": "母亲 白华",
    "shiping": "大舅 世平",
}

ITEMS = {
    "item_lantern": "中秋灯笼",
    "item_mothers_scarf": "母亲的围巾",
}

HEADER = """# 第五章「离」定稿正文 · 57 节点

**发件人**：主策划 / 编剧 ｜ **日期**：2026-11-18 ｜ **状态**：定稿
**落盘位置**：data/script/nodes/ch05_li.json ｜ **配额**：58 = 本文件 57 + 决策节点 1（B10）
**配套**：《语感基准 v1》《第五章施工图 · 离》《华北平原农事基准 v1》§10（秋收后等种麦）

> 2018 年，中秋前两天。十一岁的孩子不懂死亡，所以他记得的都是别的：灯笼、半个包子、一块糖、汽车后座的晃。

---

"""


def load():
    with io.open(SRC, encoding="utf-8") as f:
        return json.load(f)


def speaker_text(role):
    return SPEAKER.get(role, role)


def render_node(n, out):
    out.append("### %s" % n["id"])
    out.append("")
    for ln in n.get("lines", []):
        out.append(ln)
    out.append("")

    grants = n.get("grants") or []
    for it in grants:
        label = ITEMS.get(it, "")
        out.append("*物证：%s%s*" % (it, ("　" + label) if label else ""))
        out.append("")

    present = n.get("present") or []
    if present:
        parts = []
        for p in present:
            parts.append("%s（%s）" % (speaker_text(p["role"]), p.get("mood", "—")))
        out.append("*在场：%s*" % "　".join(parts))
        out.append("")

    variants = n.get("variants") or {}
    for mk in sorted(variants.keys()):
        for vk in sorted(variants[mk].keys()):
            out.append("*变体 %s=%s*" % (mk, vk))
            out.append("")
            for ln in variants[mk][vk]:
                out.append(ln)
            out.append("")

    if n.get("type") == "chapterEnd":
        out.append("*章末*")
        out.append("")
        return

    if n.get("type") == "line":
        who = speaker_text(n.get("speaker", ""))
        seg = "说话：%s" % who
        if n.get("mood"):
            seg += "　|　mood: %s" % n["mood"]
    else:
        seg = "镜头"

    if n.get("next"):
        seg += "　|　next → %s" % n["next"]
    out.append("*%s*" % seg)
    out.append("")


def main():
    nodes = load()

    doc = {
        "_comment": (
            "第五章「离」· 2018 年中秋前两天 · 11 岁家满第一人称 定稿正文 · 57 节点 · 2026-11-18。"
            "内容与 data/script/nodes/ch05_li.json 完全一致（人读版多一个外层壳）。"
            "B10 决策节点在 data/script/decision-nodes.json，未复制到这里。"
            "口径依 handoff/华北平原农事基准_v1.md §10（2018 秋：收完玉米、地光光等着种麦）。"
            "敏感红线：车祸全程只给声音/灯/停住，不写身体细节、不写血。"
        ),
        "nodes": nodes,
    }
    with io.open(OUT_JSON, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(doc, ensure_ascii=False, indent=2))
        f.write("\n")

    out = [HEADER]
    for sid, cn in SCENES:
        group = [n for n in nodes if n.get("scene") == sid]
        out.append("## 场景 · %s %s" % (sid, cn))
        out.append("")
        for n in group:
            render_node(n, out)
        out.append("---")
        out.append("")

    # B10 段落直接从 decision-nodes.json 取，保证与运行时契约一字不差
    with io.open(os.path.join(ROOT, "data/script/decision-nodes.json"), encoding="utf-8") as f:
        dn = json.load(f)
    b10 = [x for x in dn["nodes"] if x.get("id") == "B10"][0]
    out.append("## 决策节点 B10（原文在 data/script/decision-nodes.json，未改一字）")
    out.append("")
    out.append("### B10 · %s" % b10["prompt"])
    out.append("")
    for ln in b10["lines"]:
        out.append(ln)
    out.append("")
    for c in b10["choices"]:
        sets = []
        for k in sorted(c["set"].keys()):
            v = c["set"][k]
            if isinstance(v, bool):
                v = "true" if v else "false"
            elif isinstance(v, str):
                v = '"%s"' % v
            sets.append('"%s": %s' % (k, v))
        out.append("- %s　→　%s　（{%s}）" % (c["text"], c["next"], ", ".join(sets)))
        out.append("")
    out.append("*计时：%s*" % json.dumps(b10["timed"], ensure_ascii=False))
    out.append("")

    with io.open(OUT_MD, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(out))

    print("写出：%s" % OUT_JSON)
    print("写出：%s" % OUT_MD)
    print("正文节点 = %d" % len(nodes))


if __name__ == "__main__":
    main()
