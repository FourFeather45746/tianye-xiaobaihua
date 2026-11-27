# -*- coding: utf-8 -*-
"""重出稿自检：豆包的图存到 art/out/r2bg/ 之后、入库之前，先量一遍。

量三件事：
  1) 尺寸对不对（1920×1080）
  2) 这一层**自身**的平均亮度落在目标区间没有
  3) 透明层（fg）的四角底色是不是纯 #F2EFE6（抠底的前提）

用法：
  python tools/_check_r2bg.py            # 全查
  python tools/_check_r2bg.py --dry      # 只看图在不在，不量（不存在的文件跳过）
"""
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R2BG = os.path.join(ROOT, "art", "out", "r2bg")

LAYER_SIZE = (1920, 1080)
PAPER_RGB = (242, 239, 230)
PAPER_TOL = 42

# (场景, 层) → (指标名, 区间下限, 区间上限)
# 注意：透明层（fg）的整幅均值会被纸底拉高，所以不放在这里，
# 它的判据是下面的 INK_TARGETS（只量墨迹那一块）。
TARGETS = {
    ("s19_empty_house_night", "far"): ("自身平均亮度 L", 45, 120),
    ("s20_village_entrance", "far"): ("自身平均亮度 L", 45, 120),
    ("s21_dream_ridge", "far"): ("自身平均亮度 L", 25, 60),
}

# 透明层要量的是**墨迹那一块**的亮度（整幅均值会被纸底拉高）
INK_TARGETS = {
    # 一轮
    ("s19_empty_house_night", "fg"): (25, 90),
    # 二轮
    ("s19_empty_house_night", "mid"): (30, 90),
    ("s19_empty_house_night", "near"): (30, 90),
    ("s20_village_entrance", "mid"): (40, 110),
    ("s20_village_entrance", "near"): (35, 100),
    ("s20_village_entrance", "fg"): (20, 70),
    ("s21_dream_ridge", "near"): (30, 90),
}

TRANSPARENT_LAYERS = ("mid", "near", "fg")


def lum(img):
    a = np.asarray(img.convert("RGB")).astype(np.float32)
    return 0.299 * a[:, :, 0] + 0.587 * a[:, :, 1] + 0.114 * a[:, :, 2]


def main():
    dry = "--dry" in sys.argv
    if not os.path.isdir(R2BG):
        print("还没有 %s，等豆包把重出稿存进来。" % os.path.relpath(R2BG, ROOT))
        return

    found = 0
    for scene in sorted(os.listdir(R2BG)):
        sd = os.path.join(R2BG, scene)
        if not os.path.isdir(sd) or scene.startswith("_"):
            continue
        for fn in sorted(os.listdir(sd)):
            if not fn.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
                continue
            found += 1
            path = os.path.join(sd, fn)
            stem = os.path.splitext(fn)[0]
            print("─" * 78)
            print("%s · %s" % (scene, stem))
            if dry:
                print("    （dry：只列出，不量）")
                continue
            with Image.open(path) as im:
                w, h = im.size
                ok_size = (w, h) == LAYER_SIZE
                print("    尺寸：%d×%d  %s" % (w, h, "✓" if ok_size else "✗ 必须是 1920×1080"))
                L = lum(im)
                lmean = float(L.mean())
                l5 = float(np.percentile(L, 5))
                l95 = float(np.percentile(L, 95))
                print("    亮度：均值 L=%.1f  P5=%.1f  P95=%.1f" % (lmean, l5, l95))
                t = TARGETS.get((scene, stem))
                if t:
                    name, lo, hi = t
                    ok = lo <= lmean <= hi
                    print("    %s：目标 %d–%d  %s" % (name, lo, hi, "✓" if ok else "✗"))
                if stem in TRANSPARENT_LAYERS:
                    # 透明层画在纸上，整幅均值会被纸底（L≈239）拉高，
                    # 所以真正要量的是**墨迹那一块**的亮度，以及它占了多少面积。
                    rgb = np.asarray(im.convert("RGB")).astype(np.int16)
                    paper = np.abs(rgb - np.asarray(PAPER_RGB)).sum(axis=2) < PAPER_TOL
                    ink = ~paper
                    cov = float(ink.mean())
                    if ink.any():
                        inkL = float(L[ink].mean())
                        print("    墨迹区：占比 %.1f%%  平均 L=%.1f" % (cov * 100, inkL))
                        lo, hi = INK_TARGETS.get((scene, stem), (25, 90))
                        print("    墨迹平均亮度：目标 %d–%d  %s" % (
                            lo, hi, "✓" if lo <= inkL <= hi else "✗"))
                    else:
                        print("    墨迹区：几乎没有墨（整张都是底色）  ✗")
                    corners = [tuple(int(v) for v in rgb[p[1], p[0]]) for p in
                               ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
                    ok_bg = all(abs(c[0] - PAPER_RGB[0]) <= 14 and
                                abs(c[1] - PAPER_RGB[1]) <= 14 and
                                abs(c[2] - PAPER_RGB[2]) <= 14 for c in corners)
                    print("    四角底色：%s  %s" % (
                        " ".join("#%02X%02X%02X" % c for c in corners),
                        "✓ 纯 #F2EFE6" if ok_bg else "✗ 底色不纯，抠底会啃掉边"))

    if found == 0:
        print("art/out/r2bg/ 下还没有图。")
    else:
        print("─" * 78)
        print("共 %d 张。" % found)


if __name__ == "__main__":
    main()
