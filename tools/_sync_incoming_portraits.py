# -*- coding: utf-8 -*-
"""把新出的立绘入库：复制到 public/assets、同步 manifest / characters / portrait-moods。

用法：python tools/_sync_incoming_portraits.py
"""
import io
import json
import os
import shutil
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STAGE = os.path.join(ROOT, "art", "_webp_staging")
PUB = os.path.join(ROOT, "public", "assets", "portraits")


def load(p):
    with io.open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return json.load(f)


def save(p, obj):
    with io.open(os.path.join(ROOT, p), "w", encoding="utf-8", newline="") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("  → %s" % p)


def main():
    # ① 复制到 public/assets
    copied = []
    for role, slot in [("shiyi", "back"), ("shiyi_young", "front")]:
        src = os.path.join(STAGE, role, slot + ".webp")
        dst_dir = os.path.join(PUB, role)
        os.makedirs(dst_dir, exist_ok=True)
        dst = os.path.join(dst_dir, slot + ".webp")
        shutil.copyfile(src, dst)
        copied.append((role, slot, dst))
        print("  复制 %s/%s → public/assets/portraits/%s/%s.webp  (%d bytes)"
              % (role, slot, role, slot, os.path.getsize(dst)))

    # ② manifest：登记 shiyi_young
    man = load("data/manifest.json")
    if "shiyi_young" not in man["portraits"]:
        man["portraits"]["shiyi_young"] = {
            "front": "portraits/shiyi_young/front.webp",
            "exprs": {
                "expr_2": "portraits/shiyi_young/expr_2.webp",
                "expr_3": "portraits/shiyi_young/expr_3.webp",
            },
            "back": "portraits/shiyi_young/back.webp",
        }
        print("  manifest.portraits 新增 shiyi_young")
    save("data/manifest.json", man)

    # ③ characters：shiyi_young 的 portrait 由 null 改为 'shiyi_young'
    ch = load("data/characters.json")
    for c in ch["characters"]:
        if c["id"] == "shiyi_young":
            c["portrait"] = "shiyi_young"
            c["note"] = ("少年套已出 front（2026-11-16）。expr_2/expr_3/back 待出；"
                         "图未到位的槽位运行时回落到 front，不报错。")
            print("  characters.json：shiyi_young.portrait → 'shiyi_young'")
    save("data/characters.json", ch)

    # ④ portrait-moods：新增 shiyi_young 的 8 标签映射
    pm = load("data/portrait-moods.json")
    if "shiyi_young" not in pm["roles"]:
        pm["roles"]["shiyi_young"] = {
            "default": "blank",
            "map": {
                "blank": "front",
                "calm": "expr_2",
                "wild": "expr_3",
            },
        }
        print("  portrait-moods.json：新增 shiyi_young")
    pm["_rules"] = [
        r for r in pm["_rules"]
        if "shiyi_young" not in r
    ] + [
        "shiyi_young（世遗少年 13–17 岁）已出 front（2026-11-16）：blank→front、calm→expr_2、wild→expr_3；"
        "expr_2/expr_3/back 到齐前，映射以 front 兜底"
    ]
    save("data/portrait-moods.json", pm)


if __name__ == "__main__":
    main()
