# -*- coding: utf-8 -*-
"""把 art/props-24-items-sheet.jpg 切成 24 个物证图标（亮度阈值 + 填洞策略）。

sheet 是 6 列 × 4 行，行优先，格子顺序与 data/items.json 的顺序一致。
每格：以该格自身亮度中位数为基准取暗部 → 最大连通域 → 填洞（碗/袋/灯笼的浅色内壁）
→ 闭运算 → 裁到外接框 → 降饱和（对齐全作低饱和色板）→ 缩放贴进 256×256 透明画布。

产出两份：
  art/_icons/<name>.png          母版（无损，留着以后重出/改参数时对比）
  public/assets/icons/<name>.webp  交付件（Vite 直接吃，省 79% 体积）

不生成任何新图像，纯切分与后处理。
"""
import io, json, os
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

SHEET = 'art/props-24-items-sheet.jpg'
MASTER_DIR = 'art/_icons'
OUT_DIR = 'public/assets/icons'
PREVIEW = 'docs/shots/item-icons-sheet.png'
COLS, ROWS = 6, 4
SIZE = 256
PAD_RATIO = 0.04
SAT = 0.72          # 饱和度系数：sheet 原图偏写实淡彩，压到与全作色板一致
DROP = 42           # 比本格亮度中位数暗多少算「物件」
WEBP_Q = 92         # 交付档：线稿 + alpha，q92 边缘不糊；母版仍是 PNG

items = json.load(io.open('data/items.json', encoding='utf-8'))['items']
assert len(items) == COLS * ROWS

im = Image.open(SHEET).convert('RGB')
W, H = im.size
cw, ch = W // COLS, H // ROWS
print('sheet %dx%d，格子 %dx%d' % (W, H, cw, ch))
os.makedirs(MASTER_DIR, exist_ok=True)
os.makedirs(OUT_DIR, exist_ok=True)

tiles = []
for idx, it in enumerate(items):
    r, c = divmod(idx, COLS)
    x0, y0 = c * cw, r * ch
    cell = im.crop((x0, y0, x0 + cw, y0 + ch))
    inset = 12                       # 内缩，避开格子线
    cell = cell.crop((inset, inset, cw - inset, ch - inset))

    L = np.array(cell.convert('L'), dtype=np.float32)
    med = float(np.median(L))
    fg = L < (med - DROP)

    lbl, n = ndimage.label(fg)
    if n == 0:
        print('  !! %s 空' % it['id']); continue
    sizes = ndimage.sum(fg, lbl, range(1, n + 1))
    fg = (lbl == int(np.argmax(sizes)) + 1)
    fg = ndimage.binary_closing(fg, structure=np.ones((3, 3)))
    fg = ndimage.binary_fill_holes(fg)      # 碗/袋/灯笼的浅色内壁

    rgba = cell.convert('RGBA')
    alpha = Image.fromarray((fg * 255).astype(np.uint8), mode='L')
    alpha = alpha.filter(ImageFilter.GaussianBlur(0.8))
    rgba.putalpha(alpha)

    # 4) 降饱和，对齐全作色板
    #    注意：PIL 的 convert('HSV') 会丢 alpha，必须在 RGB 上调完再把 alpha 贴回去，
    #    否则整张图标会变成"整格纸底"。
    hsv = np.array(rgba.convert('RGB').convert('HSV'), dtype=np.uint8)
    hsv[:, :, 1] = (hsv[:, :, 1].astype(np.float32) * SAT).astype(np.uint8)
    rgba = Image.fromarray(hsv, 'HSV').convert('RGBA')
    rgba.putalpha(alpha)

    ys, xs = np.nonzero(np.array(rgba.getchannel('A')))
    if len(xs) == 0:
        print('  !! %s 抠空了' % it['id']); continue
    bx0, bx1, by0, by1 = xs.min(), xs.max(), ys.min(), ys.max()
    bw, bh = bx1 - bx0 + 1, by1 - by0 + 1
    pad = int(max(bw, bh) * PAD_RATIO)
    box = (max(0, bx0 - pad), max(0, by0 - pad),
           min(rgba.width, bx1 + 1 + pad), min(rgba.height, by1 + 1 + pad))
    obj = rgba.crop(box)
    scale = (SIZE * 0.86) / max(obj.width, obj.height)
    obj = obj.resize((max(1, int(obj.width * scale)), max(1, int(obj.height * scale))),
                      Image.LANCZOS)
    canvas = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(obj, ((SIZE - obj.width) // 2, (SIZE - obj.height) // 2), obj)

    stem = it['icon']
    canvas.save(os.path.join(MASTER_DIR, stem + '.png'), 'PNG')
    # exact=True：全透明像素保留原 RGB，避免以后在深色底上出现边缘脏色
    canvas.save(os.path.join(OUT_DIR, stem + '.webp'), 'WEBP',
                quality=WEBP_Q, method=6, exact=True)

    cover = 100.0 * float(fg.sum()) / fg.size
    tiles.append(canvas)
    print('  %-24s %-22s %3dx%-3d  覆盖 %.1f%%' % (it['id'], stem, obj.width, obj.height, cover))

# 拼图预览：纸底上排 6×4 —— 画的是**交付的 WebP**，不是母版，
# 所以这张图就是玩家在记忆册里看到的东西。
sheetp = Image.new('RGB', (COLS * SIZE, ROWS * SIZE), (242, 239, 230))
for i, t in enumerate(tiles):
    r, c = divmod(i, COLS)
    webp = Image.open(os.path.join(OUT_DIR, items[i]['icon'] + '.webp')).convert('RGBA')
    sheetp.paste(webp, (c * SIZE, r * SIZE), webp)
os.makedirs(os.path.dirname(PREVIEW), exist_ok=True)
sheetp.save(PREVIEW, 'PNG')
print('共切出', len(tiles), '个 →', OUT_DIR)
print('母版 →', MASTER_DIR)
print('预览（交付件）→', PREVIEW)
