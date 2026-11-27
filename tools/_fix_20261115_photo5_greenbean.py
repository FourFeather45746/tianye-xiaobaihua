# -*- coding: utf-8 -*-
"""2026-11-15 用户反馈两处修正 + 一处连带矛盾修正。

1. 全家福改成 5 个人（父母、世平、世安、白华）——与原著「一家五口」一致。
2. s05_drought_field_011 的「绿豆汤」太奢侈，改成旱年现实物资（凉白开）。
3. 连带矛盾：序章说白华「那年十四」，Ch.1 说世安「那年才三岁」，
   同一张相片对不上（白华比世安大四岁）。以 Ch.1 的三岁为准，
   相片定在 1978 年春，序章「十四」改「七岁」。

所有替换都断言命中数，避免静默漏改。
"""
import io
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# (相对路径, 旧串, 新串, 期望命中次数)
PAIRS = [
    # ---------- 序章 ----------
    ("data/script/nodes/ch00_prologue.json",
     '"四个人。"',
     '"五个人。"', 1),
    ("data/script/nodes/ch00_prologue.json",
     '"四个人挤在一扇门框里。"',
     '"五个人挤在一扇门框里。"', 1),
    ("data/script/nodes/ch00_prologue.json",
     '"她那年十四，梳着辫子，没笑。"',
     '"她那年七岁，梳着辫子，没笑。"', 1),

    # ---------- Ch.1 ----------
    ("data/script/nodes/ch01_huan.json",
     '"门框上挂着那张相片，四个人挤在门框里头。"',
     '"门框上挂着那张相片，五个人挤在门框里头。"', 1),
    ("data/script/nodes/ch01_huan.json",
     '"note": "物证④褪色全家福。相片上是母亲、父亲、白华和我——没有大哥。"',
     '"note": "物证④褪色全家福。相片上是母亲、父亲、大哥、白华和我——五口人。'
     '相片摄于一九七八年春（白华七岁、我三岁），但正文里谁都没说破年份，序章才露出一个「八」字。"', 1),
    ("data/script/nodes/ch01_huan.json",
     '"大哥回来看见了相片。他站了一会儿。",\n'
     '      "相片上是四个人。母亲、父亲、白华、我。",\n'
     '      "没有他。他看完就进屋了。"',
     '"大哥回来看见了相片。他站了一会儿。",\n'
     '      "相片上的大哥，比现在的他矮一个头。",\n'
     '      "他抬起袖子，把相片上的灰擦了。"', 1),
    ("data/script/nodes/ch01_huan.json",
     '"灯绳一拉，影子又上墙了。",\n'
     '      "我数了数，墙上有五个影子。",\n'
     '      "相片上只有四个。"',
     '"灯绳一拉，影子又上墙了。",\n'
     '      "墙上有五个影子。我数了两遍。",\n'
     '      "相片上也是五个。"', 1),
    ("data/script/nodes/ch01_huan.json",
     '"note": "影子五个、相片四个——全章最重的一句，靠数目差说话。"',
     '"note": "影子五个、相片五个——全章最重的一句，靠数目说话：一个不缺。'
     '数目差往后走：Ch.2 同一句式变成「墙上四个人。我数了两遍。」，2026 只剩一个人。"', 1),

    # ---------- Ch.2 ----------
    ("data/script/nodes/ch02_mo.json",
     '"母亲送来绿豆汤。"',
     '"母亲送来一碗凉白开。"', 1),
    ("data/script/nodes/ch02_mo.json",
     '],\n    "next": "s05_drought_field_012"\n  },',
     '],\n    "next": "s05_drought_field_012",\n'
     '    "note": "旱年物资：一九九〇年华北大旱，粮食紧，一碗凉白开已经是母亲能拿得出的全部。'
     '不用绿豆汤、白糖、罐头一类奢侈品——条件太好就假了。"\n  },', 1),
    ("data/script/nodes/ch02_mo.json",
     '"note": "一九八五年是五个影子。这里是四个——白华在县里。"',
     '"note": "一九八五年是五个影子。这里是四个——白华在县里。'
     '「数两遍」是世安的习惯，Ch.1 就有同一句式：墙上有五个影子。我数了两遍。"', 1),

    # ---------- 物证 / 卡牌 ----------
    ("data/items.json",
     '"text": "四个人挤在门框里，最小的那个闭着眼。背面写着一个没写完的年份，笔迹被水洇开了。"',
     '"text": "五个人挤在门框里，最小的那个闭着眼。背面写着一个没写完的年份，笔迹被水洇开了。"', 1),
    ("data/cards.json",
     '"text": "他抱了一冬的小土堆，是他唯一认得的亲人。照片上四个人，到最后只剩一个人还在数。"',
     '"text": "他抱了一冬的小土堆，是他唯一认得的亲人。照片上五个人，到最后只剩一个人还在数。"', 1),

    # ---------- 语感基准（标尺） ----------
    ("handoff/语感基准_v1.md",
     "> 玉米苗刚到膝盖，母亲蹲在垄沟里拔草，白华把草绳绕在手腕上拧成一把。",
     "> 麦苗刚过脚踝，母亲蹲在垄沟里拔草，白华把草绳绕在手腕上拧成一把。", 1),
    ("handoff/语感基准_v1.md",
     "> 门框上挂着那张相片，四个人挤在门框里头。",
     "> 门框上挂着那张相片，五个人挤在门框里头。", 1),
]

# 语感基准里要追加的一段（放在标尺「节点 8 · 相片」之后）
EXTRA_BLOCKS = [
    ("handoff/语感基准_v1.md",
     "> 白华说我那年才三岁。相片挂了多少年，谁也说不清。\n",
     "> 白华说我那年才三岁。相片挂了多少年，谁也说不清。\n"
     ">\n"
     "> **相片是一九七八年春天拍的**（母亲、父亲、大哥、白华七岁、我三岁）。"
     "**正文里始终没人说破年份**——Ch.1 说「洇成一团，谁也认不出是哪一年」，"
     "序章才露出一个「八」字（七八）。写新章节时别把这个年份说破。\n"),
]


def main():
    pairs = list(PAIRS)
    for path, anchor, block in EXTRA_BLOCKS:
        pairs.append((path, anchor, block, 1))

    cache = {}
    misses = []
    for rel, old, new, expect in pairs:
        full = os.path.join(ROOT, rel)
        if full not in cache:
            with io.open(full, encoding="utf-8") as f:
                cache[full] = f.read()
        text = cache[full]
        hit = text.count(old)
        if hit != expect:
            misses.append((rel, hit, expect, old[:40]))
            continue
        cache[full] = text.replace(old, new)

    if misses:
        for rel, hit, expect, snippet in misses:
            print("[MISS] %s 命中 %d != %d  %s" % (rel, hit, expect, snippet))
        sys.exit(1)

    for full, text in cache.items():
        with io.open(full, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        print("[OK] %s" % os.path.relpath(full, ROOT).replace("\\", "/"))

    # JSON 合法性复查
    for rel in ("data/script/nodes/ch00_prologue.json",
                "data/script/nodes/ch01_huan.json",
                "data/script/nodes/ch02_mo.json",
                "data/items.json",
                "data/cards.json"):
        with io.open(os.path.join(ROOT, rel), encoding="utf-8") as f:
            json.load(f)
        print("[JSON OK] %s" % rel)


if __name__ == "__main__":
    main()
