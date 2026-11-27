"""把 8 个立绘角色的 front/expr_2/expr_3 拼成一张对照图，供一次性美术验收。

行 = 槽位（front / expr_2 / expr_3），列 = 角色（固定顺序）。
只在人工看图时用，不进包。
"""

import os
from PIL import Image, ImageDraw

ROLES = ["baihua", "grandma", "jiaman", "oldman", "shian", "shian_child", "shiping", "shiyi"]
SLOTS = ["front", "expr_2", "expr_3"]
CELL_W, CELL_H = 230, 310
LABEL_H = 22
BASE = r"D:\Desktop\田野里的小白花\public\assets\portraits"
OUT = r"D:\Desktop\田野里的小白花\art\_review\portrait_sheet.png"

os.makedirs(os.path.dirname(OUT), exist_ok=True)

label_w = 70
W = label_w + CELL_W * len(ROLES)
H = LABEL_H + CELL_H * len(SLOTS)

sheet = Image.new("RGB", (W, H), (245, 242, 235))
draw = ImageDraw.Draw(sheet)

for c, role in enumerate(ROLES):
    x = label_w + c * CELL_W
    draw.text((x + 6, 6), role, fill=(20, 20, 20))

for r, slot in enumerate(SLOTS):
    y = LABEL_H + r * CELL_H
    draw.text((6, y + CELL_H // 2 - 6), slot, fill=(20, 20, 20))
    for c, role in enumerate(ROLES):
        p = os.path.join(BASE, role, slot + ".webp")
        x = label_w + c * CELL_W
        if not os.path.exists(p):
            draw.rectangle([x, y, x + CELL_W, y + CELL_H], outline=(200, 60, 60), width=3)
            draw.text((x + 8, y + 8), "MISSING", fill=(200, 60, 60))
            continue
        im = Image.open(p).convert("RGBA")
        bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        bg = bg.convert("RGB").resize((CELL_W - 4, CELL_H - 4), Image.LANCZOS)
        sheet.paste(bg, (x + 2, y + 2))
        draw.rectangle([x, y, x + CELL_W, y + CELL_H], outline=(205, 200, 190))

sheet.save(OUT, quality=92)
print("saved", OUT, sheet.size)
