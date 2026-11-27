# -*- coding: utf-8 -*-
"""头宽对齐的快通道预览：只处理 HEAD_ALIGN 里那几张，出对比图。

用法：python tools/_align_preview.py
不动 public/assets，只写 art/_review/。
"""
import importlib.util
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("ing", os.path.join(ROOT, "tools", "_ingest_doubao_out.py"))
ing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ing)

REVIEW = os.path.join(ROOT, "art", "_review")


def card(im):
    c = Image.new("RGBA", im.size, (30, 29, 26, 255))
    c.alpha_composite(im)
    return c.convert("RGB")


def main():
    os.makedirs(REVIEW, exist_ok=True)
    W, H = 300, 404
    panels = []
    for (role, slot), cfg in ing.HEAD_ALIGN.items():
        src = os.path.join(ROOT, "art", "out", role, slot + ".png")
        with Image.open(src) as im:
            rgba, _ = ing.build_alpha(im)
        out, msg = ing.align_by_head(rgba, cfg["scale"], cfg["head_top"])
        print("%s/%-7s %s" % (role, slot, msg))
        # 同角色的 front 做基准，放在 expr 前面
        ref = os.path.join(ROOT, "public", "assets", "portraits", role, "front.webp")
        panels.append((role, "front", card(Image.open(ref).convert("RGBA"))))
        panels.append((role, slot, card(out)))

    sheet = Image.new("RGB", (W * len(panels) + 8 * (len(panels) - 1), H), (236, 233, 224))
    x = 0
    for role, slot, pm in panels:
        d = ImageDraw.Draw(sheet)
        d.text((x + 4, 4), "%s/%s" % (role, slot), fill=(90, 80, 70))
        sheet.paste(pm.resize((W, H), Image.LANCZOS), (x, 0))
        x += W + 8
    sheet.save(os.path.join(REVIEW, "rv_align2.png"))
    print("  -> art/_review/rv_align2.png")


if __name__ == "__main__":
    main()
