"""放大复核有争议的几张：shiping e2/e3、shian_child e2、grandma e3、jiaman e3、baihua e2。"""

import os
from PIL import Image, ImageDraw

ITEMS = [
    ("shiping", "expr_2"),
    ("shiping", "expr_3"),
    ("shian_child", "expr_2"),
    ("grandma", "expr_3"),
    ("jiaman", "expr_3"),
    ("baihua", "expr_2"),
]
CELL_W, CELL_H = 430, 580
LABEL_H = 26
BASE = r"D:\Desktop\田野里的小白花\public\assets\portraits"
OUT = r"D:\Desktop\田野里的小白花\art\_review\portrait_zoom.png"

cols = 3
rows = 2
W = CELL_W * cols
H = LABEL_H + CELL_H * rows

sheet = Image.new("RGB", (W, H), (245, 242, 235))
draw = ImageDraw.Draw(sheet)

for i, (role, slot) in enumerate(ITEMS):
    r, c = divmod(i, cols)
    x, y = c * CELL_W, LABEL_H + r * CELL_H
    draw.text((x + 6, 6 + r * CELL_H), f"{role} / {slot}", fill=(20, 20, 20))
    p = os.path.join(BASE, role, slot + ".webp")
    im = Image.open(p).convert("RGBA")
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
    bg.alpha_composite(im)
    bg = bg.convert("RGB").resize((CELL_W - 6, CELL_H - 6), Image.LANCZOS)
    sheet.paste(bg, (x + 3, y + 3))
    draw.rectangle([x, y, x + CELL_W, y + CELL_H], outline=(205, 200, 190))

sheet.save(OUT, quality=95)
print("saved", OUT, sheet.size)
