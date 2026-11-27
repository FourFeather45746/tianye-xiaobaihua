# -*- coding: utf-8 -*-
"""世遗少年套入库后，把 chapters.json 的立绘计数契约改成实际值。

背景：8 角色 × 4 张 = 32 是旧口径；世遗少年套（13–17 岁，4 张）加入后，
契约应为 9 角色 / 36 张。这两个数字是 validate R7 的硬校验项，不改会 error。

用法：python tools/_fix_portrait_counts.py
"""
import io
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load(p):
    with io.open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return json.load(f)


def main():
    ch = load("data/script/chapters.json")
    man = load("data/manifest.json")

    roles = len(man["portraits"])
    files = sum(
        1 + len(p.get("exprs", {})) + (1 if p.get("back") else 0)
        for p in man["portraits"].values()
    )

    rules = ch["rules"]
    old = (rules["portraitRoles"], rules["portraitFilesTotal"])
    rules["portraitRoles"] = roles
    rules["portraitFilesTotal"] = files

    with io.open(os.path.join(ROOT, "data/script/chapters.json"), "w",
                 encoding="utf-8", newline="") as f:
        json.dump(ch, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print("立绘计数契约：%d 角色 / %d 文件  →  %d 角色 / %d 文件"
          % (old[0], old[1], roles, files))
    print("→ data/script/chapters.json")


if __name__ == "__main__":
    main()
