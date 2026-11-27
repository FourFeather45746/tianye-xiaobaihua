# -*- coding: utf-8 -*-
"""剪影可读性测试：把立绘压成纯黑剪影，缩到 40px 高，看还认不认得出。

用法：python tools/_silhouette_check.py
"""
import io
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STAGE = os.path.join(ROOT, "art", "_webp_staging")
OUT = os.path.join(ROOT, "art", "_review", "silhouette_check.png")

TARGETS = [
    ("shiyi_young", "front"),
    ("shiyi", "front"),
    ("shiyi", "back"),
]


def silhouette(im: Image.Image, h=40):
    """用 alpha 通道当掩膜，人物涂成纯黑。"""
    a = im.convert("RGBA").getchannel("A")
    black = Image.new("RGBA", im.size, (0, 0, 0, 255))
    black.putalpha(a)
    # 裁到内容
    bbox = black.getbbox()
    if bbox:
        black = black.crop(bbox)
    w = max(1, int(black.size[0] * h / black.size[1]))
    return black.convert("RGB").resize((w, h), Image.LANCZOS)


def main():
    cards = []
    for role, slot in TARGETS:
        p = os.path.join(STAGE, role, slot + ".webp")
        if not os.path.exists(p):
            print("  缺 %s/%s" % (role, slot))
            continue
        im = Image.open(p).convert("RGBA")
        s = silhouette(im)
        cards.append(("%s/%s" % (role, slot), s))
        print("%-22s 40px 高 → %dx%d" % (role + "/" + slot, s.size[0], s.size[1]))

    if not cards:
        return
    pad = 16
    W = sum(c[1].size[0] for c in cards) + pad * (len(cards) + 1)
    H = max(c[1].size[1] for c in cards) + pad * 2
    sheet = Image.new("RGB", (W, H), (246, 242, 231))
    x = pad
    for _, s in cards:
        sheet.paste(s, (x, pad))
        x += s.size[0] + pad
    sheet = sheet.resize((W * 2, H * 2), Image.NEAREST)
    sheet.save(OUT)
    print("→ %s" % os.path.relpath(OUT, ROOT))


if __name__ == "__main__":
    main()
