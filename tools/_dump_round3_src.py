# -*- coding: utf-8 -*-
"""从 art/_req_portrait_*.json 里抽出「角色设定」与「构图/表情」两段，供三轮任务复用。"""
import io
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

FILES = ["_req_portrait_front.json", "_req_portrait_expr_2.json",
         "_req_portrait_expr_3.json", "_req_portrait_back.json"]

WANT = [("shiyi", "back"), ("shian", "back"), ("shian_child", "back"),
        ("oldman", "back"), ("grandma", "back"),
        ("shiyi", "expr_3"),
        ("shiping", "front"), ("shiping", "expr_2"), ("shiping", "expr_3"),
        ("shiyi", "front"), ("shiyi", "expr_2"),
        ("shian_child", "front"), ("shian_child", "expr_2"), ("shian_child", "expr_3"),
        ("baihua", "front")]


def slug(role, slot):
    return "portrait-%s-%s" % (role, slot)


def main():
    got = {}
    for fn in FILES:
        p = os.path.join(ROOT, "art", fn)
        if not os.path.exists(p):
            continue
        d = json.load(io.open(p, encoding="utf-8"))
        for r in d.get("requests", []):
            key = r.get("output_file", "")
            if key in got:
                continue
            got[key] = r.get("prompt", "")
    for role, slot in WANT:
        pr = got.get(slug(role, slot))
        if not pr:
            print("### %s/%s —— 找不到" % (role, slot))
            continue
        print("### %s/%s" % (role, slot))
        print(pr)
        print()


if __name__ == "__main__":
    main()
