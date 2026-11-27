# -*- coding: utf-8 -*-
"""生成「旧规范立绘 vs 新规范立绘」对照总表，供主策划判断是否补立绘三轮任务。"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.join(ROOT, "public", "assets", "portraits")
OUT = os.path.join(ROOT, "art", "_review", "新旧立绘对照_总表.png")


def load_font(size=17):
    for c in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"):
        if os.path.exists(c):
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


F = load_font()
ROWS = [
    ("【新规范 · 11-18/19 豆包已入库 16 张】", [
        ("jiaman/front.webp", "家满19 front — 平涂脸 + 冷灰卫衣"),
        ("jiaman_11/front.webp", "家满11 front — 同款冷灰 + 斜挎带"),
        ("shiyi_young/front.webp", "世遗少年 front — 疤脸 / 淡墨线"),
        ("shiyi_young/expr_2.webp", "世遗少年 expr_2 — 同套"),
    ]),
    ("【P0 必重出 · 表情与人物设定相悖】", [
        ("shiyi/expr_3.webp", "世遗 expr_3 — 咧嘴露齿大笑 ✗"),
        ("shiyi/front.webp", "世遗 front — 卡通大白眼 ✗"),
        ("shian_child/front.webp", "幼年世安 front — 露齿笑 ✗"),
        ("shian_child/expr_2.webp", "幼年世安 expr_2 — 露齿笑 ✗"),
    ]),
    ("【P1 应重出 · 五官写实，与新稿同框刺眼】", [
        ("shiping/front.webp", "世平 front — 浓眉大眼写实"),
        ("shiping/expr_2.webp", "世平 expr_2 — 同上 + 酒瓶"),
        ("baihua/front.webp", "白华 front — 五官写实"),
        ("baihua/expr_2.webp", "白华 expr_2 — 五官写实"),
    ]),
    ("【P2 可保留 · 暗面脸 + 低饱和，较贴规范】", [
        ("grandma/front.webp", "姥姥 front — 叠布 / 围裙，贴规范"),
        ("oldman/front.webp", "养父 front — 面部结构偏写实"),
        ("shian/front.webp", "少年世安 front — 浓眉写实"),
        ("shiyi_young/back.webp", "世遗少年 back — 11-18 新稿"),
    ]),
]

w, h = 290, 392
sheet = Image.new("RGB", (w * 4, (h + 46) * len(ROWS)), (118, 122, 128))
d = ImageDraw.Draw(sheet)
y = 0
for title, items in ROWS:
    d.rectangle([0, y, w * 4, y + 26], fill=(30, 30, 34))
    d.text((8, y + 4), title, font=F, fill=(255, 235, 200))
    for i, (rel, label) in enumerate(items):
        im = Image.open(os.path.join(P, rel)).convert("RGBA").resize((w, h))
        x = i * w
        sheet.paste(im, (x, y + 26), im)
        d.text((x + 6, y + h + 30), label, font=F, fill=(255, 255, 255))
    y += h + 46
sheet.save(OUT)
print("OK ->", OUT, sheet.size)
