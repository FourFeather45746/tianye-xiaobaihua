#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""同步 data/manifest.json 的立绘条目与格式口径（美术侧改动，供 DS 合并）。

- meta.layerFormat → webp
- 立绘文件命名 → front.png / expr_2.png / expr_3.png / back.png
- exprs 的 key 统一为全局 8 情绪标签（calm/warm/firm/tired/grief/shock/wild/blank）
- 新增 grandma
用法：python _sync_manifest.py [--check]
"""
import io
import json
import os

MANIFEST = r"D:\Desktop\田野里的小白花\data\manifest.json"
MOODS = r"D:\Desktop\田野里的小白花\data\portrait-moods.json"

TAG_FILE = {
    "front": "front.webp",
    "expr_2": "expr_2.webp",
    "expr_3": "expr_3.webp",
    "back": "back.webp",
}


def build(portraits):
    """manifest.portraits 只描述**文件槽位**；情绪语义留在 data/portrait-moods.json。

    exprs 的 key 用槽位名 expr_2 / expr_3，值是文件路径。
    运行时的翻译链：剧本的全局情绪标签 → portrait-moods.roles[角色].map → 槽位 → manifest 路径。
    """
    out = {}
    for cid, spec in portraits.items():
        exprs = {}
        for tag, slot in spec["map"].items():
            if slot == "front":
                continue
            exprs[slot] = f"portraits/{cid}/{TAG_FILE[slot]}"
        out[cid] = {
            "front": f"portraits/{cid}/{TAG_FILE['front']}",
            "exprs": exprs,
            "back": f"portraits/{cid}/{TAG_FILE['back']}",
        }
    return out


def main():
    check = "--check" in os.sys.argv
    m = json.load(io.open(MANIFEST, encoding="utf-8"))
    moods = json.load(io.open(MOODS, encoding="utf-8"))["roles"]
    new_portraits = build(moods)
    if m.get("meta"):
        m["meta"]["layerFormat"] = "webp"
    changed = m.get("portraits") != new_portraits
    if check:
        print("需要同步" if changed else "已同步")
        print("当前 portraits 键:", ", ".join(sorted(m.get("portraits", {}))))
        print("目标 portraits 键:", ", ".join(sorted(new_portraits)))
        return
    m["portraits"] = new_portraits
    io.open(MANIFEST, "w", encoding="utf-8").write(json.dumps(m, ensure_ascii=False, indent=2))
    print(f"已同步 manifest：{len(new_portraits)} 个立绘角色，layerFormat=webp")


if __name__ == "__main__":
    main()
