# -*- coding: utf-8 -*-
"""验收豆包出的两张图：尺寸、背景色、抠图余量、与已入库实图的比例一致性。

用法：python tools/_check_incoming_portraits.py
"""
import io
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "art", "豆包图片")
PAPER = (242, 239, 230)

TARGET = (1023, 1376)   # 入库尺寸


def probe(name):
    path = os.path.join(SRC, name)
    im = Image.open(path)
    print("=" * 64)
    print(name)
    print("  格式/尺寸/模式 : %s %s %s" % (im.format, im.size, im.mode))

    rgb = im.convert("RGB")
    w, h = rgb.size

    # 背景色：取四角 5x5 的平均
    corners = []
    for box in [(0, 0, 5, 5), (w - 5, 0, w, 5), (0, h - 5, 5, h), (w - 5, h - 5, w, h)]:
        patch = rgb.crop(box)
        px = list(patch.getdata())
        corners.append(tuple(sum(c[i] for c in px) // len(px) for i in range(3)))
    avg = tuple(sum(c[i] for c in corners) // 4 for i in range(3))
    print("  四角平均色     : #%02X%02X%02X   (目标 #%02X%02X%02X)" % (avg + PAPER))

    # 背景纯净度：整图最亮 2% 像素的均值，和四角比
    small = rgb.resize((w // 4, h // 4))
    px = list(small.getdata())
    px.sort(key=lambda p: sum(p))
    lightest = px[: max(1, len(px) // 50)]
    lavg = tuple(sum(c[i] for c in lightest) // len(lightest) for i in range(3))
    print("  最亮 2%% 均值   : #%02X%02X%02X  (背景应接近四角)" % lavg)

    # 人物包围盒：与背景色差 > 阈值 的像素
    def diff(p, q):
        return sum(abs(p[i] - q[i]) for i in range(3))

    sw, sh = small.size
    minx, miny, maxx, maxy = sw, sh, 0, 0
    cnt = 0
    for y in range(sh):
        for x in range(sw):
            p = small.getpixel((x, y))
            if diff(p, avg) > 40:
                cnt += 1
                if x < minx: minx = x
                if x > maxx: maxx = x
                if y < miny: miny = y
                if y > maxy: maxy = y
    print("  人物包围盒(1/4): x %d–%d  y %d–%d" % (minx, maxx, miny, maxy))
    print("  换算原图      : x %d–%d  y %d–%d" % (minx * 4, maxx * 4, miny * 4, maxy * 4))
    print("  人物占比      : 宽 %.1f%%  高 %.1f%%" % (
        (maxx - minx) * 100.0 / sw, (maxy - miny) * 100.0 / sh))
    print("  头顶余量      : %.1f%%   脚下余量: %.1f%%" % (
        miny * 100.0 / sh, (sh - maxy) * 100.0 / sh))
    print("  左侧余量      : %.1f%%   右侧余量: %.1f%%" % (
        minx * 100.0 / sw, (sw - maxx) * 100.0 / sw))
    print("  目标缩放      : %s → %s  (缩放系数 %.4f)" % (
        im.size, TARGET, TARGET[1] / float(h)))
    return im


def main():
    for name in sorted(os.listdir(SRC)):
        if name.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
            probe(name)

    # 与已入库立绘比对
    print("=" * 64)
    print("已入库世遗 front 对照")
    p = os.path.join(ROOT, "art", "_webp_staging", "shiyi", "front.webp")
    im = Image.open(p)
    print("  %s %s %s" % (im.format, im.size, im.mode))


if __name__ == "__main__":
    main()
