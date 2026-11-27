# -*- coding: utf-8 -*-
"""比对人读版 .md 副本与数据源正文，列出所有不一致的节点。"""
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PAIRS = [
    ("handoff/第一章主稿_60节点.md", "data/script/nodes/ch01_huan.json"),
    ("handoff/第二批剧本_序章与第二章.md", None),
]


def parse_md(md):
    """抽出 md 里的节点块：{id: [lines]}"""
    out = {}
    cur = None
    buf = []
    for raw in md.split("\n"):
        line = raw.strip()
        if line.startswith("### "):
            if cur:
                out[cur] = buf
            cur = line[4:].strip()
            buf = []
        elif cur and line and not line.startswith("*") and not line.startswith("---") \
                and not line.startswith("#") and not line.startswith(">"):
            buf.append(line)
        elif cur and not line:
            pass
    if cur:
        out[cur] = buf
    return out


def main():
    md_path = sys.argv[1]
    data_path = sys.argv[2]
    with io.open(os.path.join(ROOT, md_path), encoding="utf-8") as f:
        md = f.read()
    with io.open(os.path.join(ROOT, data_path), encoding="utf-8") as f:
        nodes = json.load(f)
    blocks = parse_md(md)
    bad = 0
    for n in nodes:
        nid = n["id"]
        if nid not in blocks:
            print("[缺失节点] %s" % nid)
            bad += 1
            continue
        want = list(n.get("lines", []))
        got = blocks[nid]
        if want != got:
            bad += 1
            print("[正文不一致] %s" % nid)
            for a, b in zip(got, want):
                if a != b:
                    print("    md : %s" % a)
                    print("    dat: %s" % b)
            if len(got) != len(want):
                print("    行数 md=%d dat=%d" % (len(got), len(want)))
    print("---- 共 %d 个节点，%d 处不一致 ----" % (len(nodes), bad))


if __name__ == "__main__":
    main()
