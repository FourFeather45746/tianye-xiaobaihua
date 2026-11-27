# -*- coding: utf-8 -*-
"""把五轮脚本的编号从 B5-0x 改成 B6-0x（避免和四轮的 B5-01/B5-02 撞车）。"""
import io
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_gen_redraw_tasks5.py")
s = io.open(p, encoding="utf-8").read()

pairs = [
    ("B5-03", "B6-01"),
    ("B5-04", "B6-02"),
    ("B5-05", "B6-03"),
    ("B5-06", "B6-04"),
    ('prefix="B5"', 'prefix="B6"'),
    ('"B5-"', '"B6-"'),
    ('"B5-%s"', '"B6-%s"'),
    ("B5-%s_%s_%s", "B6-%s_%s_%s"),
    ('"背景重出五轮"', '"背景重出六轮"'),
    ("背景重出五轮", "背景重出六轮"),
    ("写出 %d 个五轮任务", "写出 %d 个六轮任务"),
]
for a, b in pairs:
    s = s.replace(a, b)

io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("patched ->", p)
print("剩余 B5- 出现次数:", s.count("B5-"))
print("B6- 出现次数:", s.count("B6-"))
