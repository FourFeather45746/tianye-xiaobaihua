# -*- coding: utf-8 -*-
"""模拟游戏画面：宣纸底 + 背景色带 + 立绘 + 对话框，检查新图与已入库立绘同框观感。

用法：python tools/_mock_scene.py
"""
import io
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STAGE = os.path.join(ROOT, "art", "_webp_staging")
OUT = os.path.join(ROOT, "art", "_review", "mock_scene.png")

W, H = 1280, 720
PAPER = (237, 234, 224)
INK = (28, 27, 25)


def portrait(role, slot, height):
    p = os.path.join(STAGE, role, slot + ".webp")
    im = Image.open(p).convert("RGBA")
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    scale = height / im.size[1]
    return im.resize((max(1, int(im.size[0] * scale)), height), Image.LANCZOS)


def scene(items, out_path):
    """items: [(role, slot, height, x), ...]"""
    bg = Image.new("RGB", (W, H), PAPER)
    # 底：对话框区（22%）
    dlg_h = int(H * 0.22)
    dr = Image.new("RGB", (W, dlg_h), (246, 242, 231))
    bg.paste(dr, (0, H - dlg_h))
    # 顶部年代色带
    band = Image.new("RGB", (W, 6), (185, 139, 94))
    bg.paste(band, (0, 0))

    for role, slot, height, x in items:
        im = portrait(role, slot, height)
        y = H - dlg_h - height
        bg.paste(im, (x, y), im)

    # 对话框文字（示意）
    from PIL import ImageDraw
    d = ImageDraw.Draw(bg)
    d.rectangle([48, H - dlg_h + 26, 300, H - dlg_h + 54], outline=(200, 195, 185))
    d.rectangle([48, H - dlg_h + 66, 520, H - dlg_h + 94], outline=(210, 205, 196))
    bg.save(out_path)
    print("→ %s" % os.path.relpath(out_path, ROOT))


def main():
    # 上：成年世遗 新背面 vs 已入库正面（原就不该同框，这里只测画风）
    scene([
        ("shiyi", "front", 380, 640),
    ], os.path.join(ROOT, "art", "_review", "mock_scene.png"))

    # 下：少年世遗 与 成年世遗 已入库正面 同框（测同屏观感）
    scene([
        ("shiyi_young", "front", 380, 640),
    ], os.path.join(ROOT, "art", "_review", "mock_scene_young.png"))

    # 对照：已入库的成年世遗正面（同一位置）
    scene([
        ("shiyi", "front", 380, 640),
    ], os.path.join(ROOT, "art", "_review", "mock_scene_ref.png"))

    # 四联：少年新 / 成年已入库正 / 成年新背面 / 世平已入库正
    bg = Image.new("RGB", (W, H), PAPER)
    from PIL import ImageDraw
    d = ImageDraw.Draw(bg)
    dlg_h = int(H * 0.22)
    dr = Image.new("RGB", (W, dlg_h), (246, 242, 231))
    bg.paste(dr, (0, H - dlg_h))
    for i, (role, slot, h) in enumerate([
        ("shiyi_young", "front", 400),
        ("shiyi", "front", 400),
        ("shiyi", "back", 400),
        ("shiping", "front", 400),
    ]):
        im = portrait(role, slot, h)
        bg.paste(im, (40 + i * 310, H - dlg_h - h), im)
    bg.save(os.path.join(ROOT, "art", "_review", "mock_scene_four.png"))
    print("→ art/_review/mock_scene_four.png")


if __name__ == "__main__":
    main()
