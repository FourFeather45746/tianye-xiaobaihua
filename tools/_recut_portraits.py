# -*- coding: utf-8 -*-
"""立绘裁切线统一：把全身构图裁到「腰下一刀」，或把画幅不一致的半身图对齐到同角色的基准取景。

背景：规范《角色设计规范 v1》§2.3 要求同一角色 front/expr_2/expr_3/back 同一裁切线，
否则同框时人物一高一矮。实测 40 张立绘有 9 张不合规：
  · 8 张 back 是全身构图（画面里能看到脚/鞋），正面却是半身
  · baihua front 切在腰（底 83%），expr_2/expr_3 触底（100%），两者取景不同

本工具只做「取景裁切」，不改画、不重绘、不耗豆包额度。
源图优先用 art/_masters/<角色>/<槽位>.png（带 alpha 的母版，分辨率 1760×2368）；
没有母版的用 art/out/<角色>/<槽位>.png（需抠掉纯色底）。

用法：
  python tools/_recut_portraits.py            # 只出预览，不写库
  python tools/_recut_portraits.py --apply    # 写库（原文件先备份到 art/_backup/）
"""
import os
import shutil
import sys
import time

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from PIL import Image

import _ingest_doubao_out as ing

ROOT = ing.ROOT
MASTERS = os.path.join(ROOT, "art", "_masters")
OUT = os.path.join(ROOT, "art", "out")
DEST = os.path.join(ROOT, "public", "assets", "portraits")
BACKUP = os.path.join(ROOT, "art", "_backup")
PREVIEW = os.path.join(OUT, "_check", "recut")

H_OUT, W_OUT = ing.PORTRAIT_SIZE[1], ing.PORTRAIT_SIZE[0]

# 胯在人物全身高度中的比例（沿用 shiyi_young/front 的 0.55）
HIP = 0.55

# 需要重裁的槽位：角色 → 槽位 → (基准槽位, 胯比)
#
# **2026-11-20 全部停用**（主策划裁决，见 handoff/立绘裁切线-主策划裁决_11-19.md）：
#   · `back` 是**背面全身**，是规范《角色设计规范 v1》§2.0 交付表允许的正常画法，
#     **不受「腰下一刀」约束**。下面原本列的 jiaman/baihua/shiping 三个 back，
#     按旧口径裁到胯下＝把背面全身裁成背面半身，与裁决相反，跑一次就毁三张。
#   · `baihua front` 已由立绘三轮（art/out/r3/baihua/front.png，2026-11-19 出、11-20 入库）重出，
#     旧稿的「切在腰」问题已经不存在，不需要本地重裁。
#   · NEED_REDRAW 里那几个 back 同理：背面全身是合规画法，**不需要重出**。
#
# 保留本文件是为了留档这个判断过程，不要再拿它改库。
# 真要动某一槽位，先找主策划确认口径。
TARGETS = []

# 本地裁不得、必须让豆包重出的（已按 11-19 裁决停用）
NEED_REDRAW = []


def load_source(role, slot):
    """优先用母版（带 alpha、分辨率高）；否则用 art/out 的豆包原图并抠底。"""
    m = os.path.join(MASTERS, role, slot + ".png")
    if os.path.exists(m):
        return Image.open(m).convert("RGBA"), m
    o = os.path.join(OUT, role, slot + ".png")
    if not os.path.exists(o):
        return None, None
    im = Image.open(o).convert("RGB")
    rgba, corner = ing.build_alpha(im)
    return rgba, o


def load_target_frame(role, slot):
    """基准取景：已入库的 webp，算出头顶占比与底边占比（输出像素比例）。"""
    p = os.path.join(DEST, role, slot + ".webp")
    if not os.path.exists(p):
        return None
    im = Image.open(p).convert("RGBA")
    bb = im.getchannel("A").getbbox()
    if not bb:
        return None
    t, l, r, b = bb
    W, H = im.size
    return t / H, b / H, im.size


def recut(rgba, hip_ratio, head_top_target):
    """把全身图裁到胯下，再按目标头顶位置缩放取景。返回 (图, 说明)。"""
    bbox = ing.subject_bbox(rgba)
    if bbox is None:
        return rgba, "抠底失败"
    x0, y0, x1, y1 = bbox
    W, H = rgba.size

    if hip_ratio is not None:
        hip_y = y0 + hip_ratio * (y1 - y0)
        seg = max(hip_y - y0, 1)
    else:
        hip_y = y1
        seg = max(y1 - y0, 1)

    # 目标：头顶在 head_top_target（画幅比例），胯/底在画幅底
    out_head = head_top_target * H_OUT
    scale = (H_OUT - out_head) / seg          # 输出像素 / 源像素
    crop_w = W_OUT / scale
    crop_h = H_OUT / scale

    notes = []
    if crop_w < (x1 - x0):
        # 横向装不下：退让，保住全身宽度，头顶位置随比例走
        scale = W_OUT / (x1 - x0)
        crop_w = W_OUT / scale
        crop_h = H_OUT / scale
        notes.append("横向装不下，已按人物全宽取景（头顶位置随画面走）")

    big = rgba.resize((max(int(W * scale), 1), max(int(H * scale), 1)), Image.LANCZOS)
    bx = big.getchannel("A").getbbox()
    if bx is None:
        return rgba, "缩放后抠底失败"
    bx0, by0, bx1, by1 = bx

    if hip_ratio is not None:
        # 在放大图里重新定位胯
        hip_b = by0 + hip_ratio * (by1 - by0)
        seg_b = max(hip_b - by0, 1)
        scale2 = (H_OUT - out_head) / seg_b
        big = rgba.resize((max(int(W * scale2), 1), max(int(H * scale2), 1)), Image.LANCZOS)
        bx = big.getchannel("A").getbbox()
        bx0, by0, bx1, by1 = bx
        hip_b = by0 + hip_ratio * (by1 - by0)
        top = by0 - (out_head / scale2) + (by0 - by0)
        top = by0 - out_head / scale2
        height = (by1 - by0) * (1 - hip_ratio)
        # 头顶对齐：出图后头顶应在 out_head
        top = by0 - out_head / scale2
        cx = (bx0 + bx1) / 2.0
        left = min(max(cx - (W_OUT / scale2) / 2.0, 0), big.width - W_OUT / scale2)
        box = (int(round(left)), int(round(top)),
               int(round(left + W_OUT / scale2)), int(round(top + H_OUT / scale2)))
        out = big.crop(box).resize(ing.PORTRAIT_SIZE, Image.LANCZOS)
        notes.append("腰下一刀（胯 %.0f%%）" % (hip_ratio * 100))
        return out, "；".join(notes)

    # 半身：只对齐取景（头顶位置 + 触底）
    top = by0 - out_head / scale
    cx = (bx0 + bx1) / 2.0
    left = min(max(cx - (W_OUT / scale) / 2.0, 0), big.width - W_OUT / scale)
    box = (int(round(left)), int(round(top)),
           int(round(left + W_OUT / scale)), int(round(top + H_OUT / scale)))
    out = big.crop(box).resize(ing.PORTRAIT_SIZE, Image.LANCZOS)
    notes.append("取景对齐（头顶 %.0f%%）" % (head_top_target * 100))
    return out, "；".join(notes)


def main():
    apply = "--apply" in sys.argv
    if not TARGETS:
        print("本工具已按 2026-11-19 裁切线裁决停用（back 是背面全身，不裁；"
              "baihua front 已由三轮重出）。\n"
              "详见 handoff/立绘裁切线-主策划裁决_11-19.md。本次不改任何文件。")
        return
    os.makedirs(PREVIEW, exist_ok=True)
    for role, slot, base_slot, hip in TARGETS:
        src, src_path = load_source(role, slot)
        if src is None:
            print("  跳过 %s/%s —— 找不到源图" % (role, slot))
            continue
        frame = load_target_frame(role, base_slot)
        if frame is None:
            print("  跳过 %s/%s —— 找不到基准 %s" % (role, slot, base_slot))
            continue
        head_top = frame[0]
        out, note = recut(src, hip, head_top)
        prev = os.path.join(PREVIEW, "%s_%s.png" % (role, slot))
        out.save(prev)
        dest = os.path.join(DEST, role, slot + ".webp")
        if apply:
            if os.path.exists(dest):
                os.makedirs(os.path.join(BACKUP, "portraits"), exist_ok=True)
                bak = os.path.join(BACKUP, "portraits",
                                   "%s_%s_%s.webp" % (role, slot, time.strftime("%m%d%H%M")))
                shutil.copy2(dest, bak)
            out.save(dest, "WEBP", quality=82, method=6)
        print("  %-16s %-6s <- %-28s %-34s 预览 %s" % (
            role, slot, os.path.relpath(src_path, ROOT), note,
            os.path.relpath(prev, ROOT)))
    print("\n%s" % ("已写库" if apply else "仅出预览（加 --apply 写库）"))


if __name__ == "__main__":
    main()
