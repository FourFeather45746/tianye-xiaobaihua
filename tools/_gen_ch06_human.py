# -*- coding: utf-8 -*-
"""由 data/script/nodes/ch06_meng.json 生成第六章「梦」人读版主稿（json + md）。

用法：python tools/_gen_ch06_human.py
产出：handoff/第六章主稿_82节点.json ／ handoff/第六章主稿_82节点.md
"""
import io
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data/script/nodes/ch06_meng.json")
OUT_JSON = os.path.join(ROOT, "handoff/第六章主稿_82节点.json")
OUT_MD = os.path.join(ROOT, "handoff/第六章主稿_82节点.md")

SCENES = [
    ("s19_empty_house_night", "大舅留下的空屋（夜）"),
    ("s20_village_entrance", "梦 · 村头"),
    ("s21_dream_ridge", "梦 · 那一夜 · 上半场"),
    ("s22_dream_blood", "梦 · 那一夜 · 下半场"),
    ("s23_uncle_old_house", "梦 · 大舅的旧屋"),
    ("s24_graveyard", "梦 · 坟地"),
    ("s25_empty_house_dawn", "现实 · 黎明"),
    ("s26_village", "现实 · 村里"),
]

SPEAKER = {
    "jiaman": "家满（19 岁）jiaman",
    "shian": "世安（少年）shian",
}

ITEMS = {
    "item_empty_wine_bottle": "空酒瓶",
    "item_old_portrait": "旧照片",
    "item_grave_clod": "坟边土块",
    "item_shepherd_seed": "荠菜种子",
}

HEADER = """# 第六章「梦」定稿正文 · 82 节点

**发件人**：主策划 / 编剧 ｜ **日期**：2026-11-19 ｜ **状态**：定稿
**落盘位置**：data/script/nodes/ch06_meng.json ｜ **配额**：84 = 本文件 82 + 决策节点 2（B11、B12）
**配套**：《语感基准 v1》§7（Ch.6 用手法 3.6 ＋ 梦境语言更冷更短）《第六章施工图 · 梦》《华北平原农事基准 v1》§2/§5

> 2026 年春。梦里那个孩子满身尘土，领他上了土坡。

---

"""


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
        seg = "说话：%s" % speaker_text(n.get("speaker", ""))
        if n.get("mood"):
            seg += "　|　mood: %s" % n["mood"]
    else:
        seg = "镜头"

    if n.get("next"):
        seg += "　|　next → %s" % n["next"]
    out.append("*%s*" % seg)
    out.append("")


def main():
    with io.open(SRC, encoding="utf-8") as f:
        nodes = json.load(f)

    doc = {
        "_comment": (
            "第六章「梦」· 2026 年春 · 19 岁家满第一人称 定稿正文 · 82 节点 · 2026-11-19。"
            "内容与 data/script/nodes/ch06_meng.json 完全一致（人读版多一个外层壳）。"
            "B11 / B12 两个决策节点在 data/script/decision-nodes.json，未复制到这里。"
            "口径依 handoff/语感基准_v1.md §7（手法 3.6 ＋ 梦境语言更冷更短）。"
            "敏感红线：那一夜只给影/声/留白，不写脸、不写身体细节、不写血。"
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

    with io.open(os.path.join(ROOT, "data/script/decision-nodes.json"), encoding="utf-8") as f:
        dn = json.load(f)
    out.append("## 决策节点 B11 / B12（原文在 data/script/decision-nodes.json，未改一字）")
    out.append("")
    for bid in ("B12", "B11"):
        b = [x for x in dn["nodes"] if x.get("id") == bid][0]
        out.append("### %s · %s" % (bid, b["prompt"]))
        out.append("")
        for ln in b["lines"]:
            out.append(ln)
        out.append("")
        for c in b["choices"]:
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
        if b.get("unlockCards"):
            out.append("*解锁真相卡：%s*" % "、".join(b["unlockCards"]))
            out.append("")
        out.append("*计时：%s*" % json.dumps(b["timed"], ensure_ascii=False))
        out.append("")

    with io.open(OUT_MD, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(out))

    print("写出：%s" % OUT_JSON)
    print("写出：%s" % OUT_MD)
    print("正文节点 = %d" % len(nodes))


if __name__ == "__main__":
    main()
