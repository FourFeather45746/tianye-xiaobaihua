# -*- coding: utf-8 -*-
"""找出「漏底」的背景层：被墨迹围住、又不接触画布边缘的大片纸色区域。

为什么单独有这个脚本：
    豆包画的近景常常是一整圈墨色画框，框里面留着纸白。
    四角 flood fill 只能从画布边缘往里填，框里的纸白是封闭的，抠不到，
    结果整块纸白留在图层上，把底下的远景全盖住——
    s03 堂屋 / s16 楼道 / s17 夜车 / s18 事后 / s22 梦里的那一夜 / s23 大舅旧屋 /
    s25 黎明的空屋，入库后画面中心全是白的。

    全量重入库要跑两小时（flood fill 在 1920×1080 上很慢），
    而真正要修的只有十几张。本脚本直接在**原始图**上判定漏底（不需要先抠底），
    只把这十几张挑出来定向重处理。

判定：
    纸色（三通道差值之和 < PAPER_TOL）的连通块中，不接触画布边缘、且面积够大的那些。
    不接触边缘 = 四角 flood fill 到不了 = 一定会漏。

用法：
    python tools/_find_leaky_layers.py          # 只列出
    python tools/_find_leaky_layers.py --fix    # 列出并定向重新入库
"""
import importlib.util
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "art", "out", "scenes")
MIN_RATIO = 0.015   # 漏底面积下限（占画幅）；太小的是画面里的白细节，不算漏


def load_ing():
    spec = importlib.util.spec_from_file_location(
        "ing", os.path.join(ROOT, "tools", "_ingest_doubao_out.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def leaky_in_source(path, paper_rgb, tol):
    """在原始图上判定：有没有大片「封闭的纸色区」。"""
    with Image.open(path) as im:
        rgb = im.convert("RGB")
    arr = np.asarray(rgb).astype(np.int16)
    paper = np.abs(arr - np.asarray(paper_rgb)).sum(axis=2) < tol
    if not paper.any():
        return 0
    lbl, n = ndimage.label(paper)
    if n <= 1:
        return 0
    touch = np.zeros(n + 1, dtype=bool)
    for edge in (lbl[0, :], lbl[-1, :], lbl[:, 0], lbl[:, -1]):
        touch[np.unique(edge)] = True
    sizes = ndimage.sum(paper, lbl, range(1, n + 1))
    total = 0
    for k in range(1, n + 1):
        if touch[k]:
            continue
        total += int(sizes[k - 1])
    return total


def main():
    ing = load_ing()
    fix = "--fix" in sys.argv
    targets = []
    for scene in sorted(os.listdir(OUT)):
        sd = os.path.join(OUT, scene)
        if not os.path.isdir(sd):
            continue
        for layer in ("far", "mid", "near", "fg"):
            src = os.path.join(sd, layer + ".png")
            if not os.path.exists(src) or layer == "far":
                continue   # far 不抠底，全幅不透明，不存在漏底
            area = leaky_in_source(src, ing.PAPER_RGB, ing.PAPER_TOL)
            ratio = area / (1920 * 1080)
            if ratio >= MIN_RATIO:
                targets.append((scene, layer, src, area, ratio))

    print("漏底图层（被墨迹围住的封闭纸白，抠底后留在图上盖住底景）：%d 张" % len(targets))
    for scene, layer, src, area, ratio in targets:
        print("  %-24s %-5s  %7d px  %5.1f%%" % (scene, layer, area, ratio))

    if not fix:
        print("\n加 --fix 可定向重新入库这 %d 张" % len(targets))
        return

    print()
    for scene, layer, src, area, ratio in targets:
        with Image.open(src) as im:
            rgba, corner = ing.build_alpha(im, clear_enclosed=True)
        rgba = ing.fit(rgba, ing.LAYER_SIZE, top_anchor=False)
        short = scene.split("_")[0]
        dest = os.path.join(ing.DEST, "scenes", "%s_%s.webp" % (short, layer))
        ing.save_webp(rgba, dest, "scenes", "%s_%s" % (short, layer))
        print("    ↑ %s" % os.path.relpath(dest, ROOT))


if __name__ == "__main__":
    main()
