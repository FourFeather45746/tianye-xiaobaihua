# -*- coding: utf-8 -*-
"""处理来图：抠底 → 统一裁切线 → 缩放到 1023×1376 → 存 RGBA。

用法：python tools/_prepare_incoming.py
"""
import io
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "art", "豆包图片")
STAGE = os.path.join(ROOT, "art", "_webp_staging")
TARGET = (1023, 1376)

# 已入库的裁切基准（由 tools/_check_incoming_portraits.py 量出）
# shiyi front: 内容 x 153-882, y 59-1375 → 头顶留白 4.3%，底部切到画布底
# shiping back: 内容 x 246-787, y 75-1356
TOP_MARGIN = 0.045          # 头顶留白比例
PAPER_TOL = 34              # 与背景色的差值容差（越大抠得越狠）


def cutout(im: Image.Image) -> Image.Image:
    """按与纸色（四角平均）的距离抠底，输出 RGBA。"""
    rgb = im.convert("RGB")
    a = np.asarray(rgb).astype(np.int16)
    h, w = a.shape[:2]

    # 纸色：取四边内侧 8px 像素的中位数（抗噪）
    edge = np.concatenate([
        a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3),
        a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3),
    ])
    paper = np.median(edge, axis=0)

    dist = np.abs(a - paper).sum(axis=2)
    alpha = np.where(dist > PAPER_TOL, 255, 0).astype(np.uint8)

    # 从四边向内做 flood fill（背景连通），避免把人物内部的纸色空洞误抠
    from scipy import ndimage
    bg = ndimage.binary_fill_holes(alpha > 0)
    # 保留最大连通块之外的都算背景（人物是单一连通体）
    lbl, n = ndimage.label(alpha > 0)
    if n > 1:
        sizes = ndimage.sum(alpha > 0, lbl, range(1, n + 1))
        keep = int(np.argmax(sizes)) + 1
        alpha = np.where(lbl == keep, 255, 0).astype(np.uint8)

    # 边缘羽化 1px，去锯齿
    alpha_img = Image.fromarray(alpha, mode="L").filter(
        __import__("PIL.ImageFilter", fromlist=["ImageFilter"]).GaussianBlur(0.6)
    )
    out = rgb.convert("RGBA")
    out.putalpha(alpha_img)
    return out


def crop_to_line(im: Image.Image, top_margin=TOP_MARGIN) -> Image.Image:
    """按已入库的裁切基准：头顶留白固定比例，左右居中。"""
    a = np.asarray(im)[:, :, 3]
    ys, xs = np.nonzero(a > 12)
    if len(ys) == 0:
        return im
    top = int(ys.min())
    # 把头顶推到 top_margin 处：先把内容整体下移，再裁
    canvas = Image.new("RGBA", im.size, (0, 0, 0, 0))
    want_top = int(im.size[1] * top_margin)
    canvas.paste(im, (0, want_top - top))
    a2 = np.asarray(canvas)[:, :, 3]
    ys2, xs2 = np.nonzero(a2 > 12)
    if len(ys2) == 0:
        return im
    # 水平居中内容
    shift = (im.size[0] // 2) - ((xs2.min() + xs2.max()) // 2)
    if abs(shift) > 1:
        canvas = canvas.transform(
            im.size, Image.AFFINE, (1, 0, -shift, 0, 1, 0), resample=Image.BICUBIC
        )
    # 底部切齐（与已入库一致：内容切到画布底）
    a3 = np.asarray(canvas)[:, :, 3]
    ys3 = np.nonzero(a3.max(axis=1) > 12)[0]
    if len(ys3) and ys3.max() < canvas.size[1] - 1:
        canvas = canvas.crop((0, 0, canvas.size[0], ys3.max() + 1))
    return canvas


def fit(im: Image.Image, size=TARGET) -> Image.Image:
    """缩放并居中贴到目标画布（透明底，不拉伸）。"""
    canvas = Image.new("RGBA", size, (0, 0, 0, 0))
    scale = min(size[0] / im.size[0], size[1] / im.size[1])
    nw, nh = int(round(im.size[0] * scale)), int(round(im.size[1] * scale))
    canvas.paste(im.resize((nw, nh), Image.LANCZOS), ((size[0] - nw) // 2, (size[1] - nh) // 2))
    return canvas


def save_webp(im: Image.Image, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, "WEBP", quality=82, method=6)
    print("  → %s  %s" % (os.path.relpath(path, ROOT), os.path.getsize(path)))


def make_sheet(pairs, out_path):
    """并排对比图：每列一张，底部加深色底便于看透明区。"""
    ims = []
    for label, im in pairs:
        card = Image.new("RGBA", TARGET, (28, 27, 25, 255))
        card.alpha_composite(im)
        ims.append(card)
    w = sum(i.size[0] for i in ims) + 12 * (len(ims) - 1)
    sheet = Image.new("RGB", (w, TARGET[1]), (240, 237, 228))
    x = 0
    for i in ims:
        sheet.paste(i.convert("RGB"), (x, 0))
        x += i.size[0] + 12
    sheet.save(out_path)
    print("  → %s" % os.path.relpath(out_path, ROOT))


def main():
    jobs = [
        ("世遗_少年_正面半身.png", "shiyi_young", "front"),
        ("世遗_成年_背面全身.png", "shiyi", "back"),
    ]
    results = []
    for fname, role, slot in jobs:
        print("=" * 60)
        print("%s  →  %s/%s" % (fname, role, slot))
        im = Image.open(os.path.join(SRC, fname))
        print("  原始 %s %s" % (im.size, im.mode))
        im = cutout(im)
        im = crop_to_line(im)
        im = fit(im)
        save_webp(im, os.path.join(STAGE, role, slot + ".webp"))
        results.append((role + "/" + slot, im))

    print("=" * 60)
    make_sheet(results, os.path.join(ROOT, "art", "_review", "incoming_batch1.png"))


if __name__ == "__main__":
    main()
