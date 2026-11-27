# -*- coding: utf-8 -*-
"""把豆包产出的图入库成游戏可用的资源。

三类收图目录，三类入库目标：

  立绘  art/out/<角色>/<槽位>.png
        → public/assets/portraits/<角色>/<槽位>.webp   （1023×1376 WebP q82 带 alpha）
        → art/_webp_staging/<角色>/<槽位>.webp          （下一轮出图当参考图）

  背景  art/out/scenes/<场景id>/<层>.png
        → public/assets/scenes/<场景id>_<层>.webp       （1920×1080 WebP q82）
          far 层不抠底（全幅不透明）；mid / near / fg 抠底，带 alpha

  背景重出  art/out/r2bg/<场景id>/<层>.png
        → 同上，**覆盖**同名图层（旧 PNG 先备份到 art/_backup/out/）

  界面  art/out/ui/<名字>.png
        → public/assets/ui/<名字>.png                   （PNG 带 alpha）

处理链（立绘 / 界面 / 背景的透明层）：
  纯色底 PNG → flood fill 抠底 → 尺寸对齐 → 出包
旧文件自动备份到 art/_backup/<类别>/<名称>_<时间戳>.webp。

用法：
  python tools/_ingest_doubao_out.py            # 处理全部
  python tools/_ingest_doubao_out.py --dry      # 只看会处理什么，不写文件
  python tools/_ingest_doubao_out.py portraits  # 只处理某一类
"""
import io
import os
import shutil
import sys
import time

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image, ImageChops, ImageDraw, ImageFilter

import numpy as np
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "art", "out")
DEST = os.path.join(ROOT, "public", "assets")
STAGE = os.path.join(ROOT, "art", "_webp_staging")
BACKUP = os.path.join(ROOT, "art", "_backup")
CHECK = os.path.join(OUT, "_check")

PORTRAIT_SIZE = (1023, 1376)
LAYER_SIZE = (1920, 1080)
MARKER = (255, 0, 255)
IMG_EXT = (".png", ".jpg", ".jpeg", ".webp")
FLAT_BG = (242, 239, 230)
PAPER_RGB = (242, 239, 230)   # 背景层的纸色基准
PAPER_TOL = 42                # 纸色判定容差（三通道差值之和，与 floodfill 的 thresh 一致）

UI_SIZES = {"seal": (256, 256), "book_close": (768, 1024), "book_open": (768, 1024)}

# 需要统一到「腰下一刀」的槽位：{角色: {槽位: 胯在人物全身高度中的比例}}
# 规范《角色设计规范 v1》§2.3：同一角色 front/expr_2/expr_3 必须同一裁切线，
# 否则同框时人物一高一矮。全身构图的那张按胯裁断后放大铺满画幅，和半身图对齐。
WAIST_CUT = {
    "shiyi_young": {"front": 0.55},
}
HEAD_MARGIN = 60  # 头顶留白（规范 4–12%，1023×1376 即 42–165 px）

# 头宽对齐：豆包同一批里，同一角色的 front 画成半身、expr 画成全身，
# 直接 fit 进画幅整个人会缩掉一截，切表情时人物会跳（规范 §2.3）。
# 这一表按该角色 front 的头宽把全身图等比放大，再取 1023×1376 窗口，
# 头顶留白 60px、底切齐画布底——与半身 front 同框同大。
#
# scale 是头宽之比：量的是头发左右缘（脸的横向尺寸），低头时纵向会透视缩短、
# 横向不变，所以量横向比量纵向稳。
#   jiaman     front 头宽 237 / expr_3 源图 150 → 1.58
#   jiaman_11  front 头宽 282 / expr_2 源图 191 → 1.48（自动量）
#                                    expr_3 源图 195 → 1.45
# head_top 是该图自己的发顶 y（原图坐标）。豆包重画后这三个数要重量。
HEAD_ALIGN = {
    ("jiaman", "expr_3"): {"scale": 1.50, "head_top": 75},
    ("jiaman_11", "expr_2"): {"scale": 1.46, "head_top": 110},
    ("jiaman_11", "expr_3"): {"scale": 1.42, "head_top": 115},
}


# ---------------------------------------------------------------- 通用
def find_source(folder, stem):
    """在目录里找这个文件名的图：优先同名，其次同名前缀（容忍 (1) 之类后缀）。"""
    cand = []
    for fn in sorted(os.listdir(folder)):
        p = os.path.join(folder, fn)
        if not os.path.isfile(p):
            continue
        s, ext = os.path.splitext(fn)
        if ext.lower() not in IMG_EXT:
            continue
        if s == stem:
            cand.insert(0, p)
        elif s.startswith(stem):
            cand.append(p)
    return cand[0] if cand else None


def clear_enclosed_paper(rgb, opaque, min_ratio=0.015):
    """把「被墨迹围住、又不接触画布边缘」的纸色区域也抠成透明。

    为什么要有这一步：豆包画的近景常常是一整圈墨色画框，框里面留着纸白。
    四角 flood fill 只能从画布边缘往里填，框里的纸白是**封闭**的，抠不到，
    结果整块纸白留在图层上，把底下的远景全盖住——
    s03 堂屋 / s16 楼道 / s17 夜车 / s18 事后 / s22 梦里的那一夜 / s23 大舅旧屋 /
    s25 黎明的空屋 这七张，入库后画面中心全是白的，别的图层全看不见。

    判据：纸色的连通块中，不接触画布边缘的那些 = 漏底。
    只清面积超过 min_ratio 的块：太小的是画面里的白细节（窗棂、瓷碗的白釉），
    抠掉反而破画。

    仅用于背景层（见 do_layer）。人物立绘不适用——
    白衬衫这类「被墨线围住的浅色」是人物本身，抠了就把衣服挖空了。

    入参 opaque 是 bool 数组，返回新的 bool 数组。
    """
    arr = np.asarray(rgb).astype(np.int16)
    paper = np.abs(arr - np.asarray(PAPER_RGB)).sum(axis=2) < PAPER_TOL
    if not paper.any():
        return opaque
    lbl, n = ndimage.label(paper)
    if n <= 1:
        return opaque
    touch = np.zeros(n + 1, dtype=bool)
    for edge in (lbl[0, :], lbl[-1, :], lbl[:, 0], lbl[:, -1]):
        touch[np.unique(edge)] = True
    enclosed = (~touch[lbl]) & paper
    if not enclosed.any():
        return opaque
    sizes = ndimage.sum(enclosed, lbl, range(1, n + 1))
    min_area = int(opaque.size * min_ratio)
    out = opaque.copy()
    for k in range(1, n + 1):
        if touch[k]:
            continue
        if sizes[k - 1] >= min_area:
            out[lbl == k] = False
    return out


def build_alpha(im, from_corners_only=True, clear_enclosed=False):
    """把连到画布边缘的纯色底抠掉，返回 RGBA 与实测底色。

    clear_enclosed=True 时额外清掉封闭的纸色区域（背景层专用，见 clear_enclosed_paper）。
    """
    rgb = im.convert("RGB")
    w, h = rgb.size
    corner = rgb.getpixel((0, 0))
    work = rgb.copy()
    pts = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
    for pt in pts:
        try:
            ImageDraw.floodfill(work, pt, MARKER, thresh=42)
        except ValueError:
            pass
    # 标记色 → alpha。用向量化的差值比较，别逐像素跑 Python（1023×1376 跑十几次会卡死）
    diff = ImageChops.difference(work, Image.new("RGB", (w, h), MARKER))
    mask = diff.convert("L").point(lambda v: 0 if v == 0 else 255)
    if clear_enclosed:
        arr = np.asarray(mask) > 0
        arr = clear_enclosed_paper(rgb, arr)
        mask = Image.fromarray((arr * 255).astype(np.uint8), mode="L")
    mask = mask.filter(ImageFilter.GaussianBlur(0.8))
    out = rgb.convert("RGBA")
    out.putalpha(mask)
    return out, corner

def fit(rgba, size, top_anchor=True):
    """按目标尺寸裁切缩放：宽富余居中裁宽，高富余顶对齐裁高（保住头顶/上边）。"""
    w, h = rgba.size
    tw, th = size
    ratio = w / h
    target = tw / th
    if abs(ratio - target) < 0.02:
        return rgba.resize(size, Image.LANCZOS)
    if ratio > target:
        nw = int(round(h * target))
        x0 = (w - nw) // 2
        box = (x0, 0, x0 + nw, h)
    else:
        nh = int(round(w / target))
        box = (0, 0, w, nh)
    return rgba.crop(box).resize(size, Image.LANCZOS)


def subject_bbox(rgba):
    a = rgba.getchannel("A")
    return a.point(lambda v: 255 if v > 16 else 0).getbbox()


def clean_subject_bbox(rgba):
    """只取最大连通块的包围盒。

    豆包导出的图抠完底还剩几粒纸纹噪点，散落在画布边角上；
    直接用 subject_bbox 会把它们算进来，居中就歪到边上去了。
    """
    a = np.asarray(rgba.getchannel("A"))
    mask = a > 16
    if not mask.any():
        return None
    lbl, n = ndimage.label(mask)
    if n > 1:
        sizes = ndimage.sum(mask, lbl, range(1, n + 1))
        keep = int(np.argmax(sizes)) + 1
        mask = (lbl == keep)
    ys, xs = np.nonzero(mask)
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


def backup(path, cat, label):
    """旧文件备份。label 必须带角色/场景名，否则同槽位不同角色会互相覆盖。"""
    if not os.path.exists(path):
        return
    bd = os.path.join(BACKUP, cat)
    os.makedirs(bd, exist_ok=True)
    shutil.copy2(path, os.path.join(bd, "%s_%s.webp" % (label, time.strftime("%Y%m%d_%H%M%S"))))


def preview(rgba, name):
    os.makedirs(CHECK, exist_ok=True)
    bg = Image.new("RGBA", rgba.size, FLAT_BG + (255,))
    Image.alpha_composite(bg, rgba).convert("RGB").save(
        os.path.join(CHECK, name + ".png"), "PNG")


def save_webp(rgba, path, cat, name, q=82):
    backup(path, cat, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    rgba.save(path, "WEBP", quality=q, method=6)
    preview(rgba, name)


def save_png(rgba, path, cat, name):
    backup(path, cat, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    rgba.save(path, "PNG")


# ---------------------------------------------------------------- 三类
def cut_to_waist(rgba, hip_ratio):
    """把全身构图裁到腰下一刀，再放大铺满画幅，和同角色的半身图同框对齐。"""
    bbox = subject_bbox(rgba)
    if bbox is None:
        return rgba, "抠底失败，没法裁"
    x0, y0, x1, y1 = bbox
    fh = y1 - y0
    waist_y = y0 + hip_ratio * fh
    seg = max(waist_y - y0, 1)
    scale = (PORTRAIT_SIZE[1] - HEAD_MARGIN) / seg
    crop_w = PORTRAIT_SIZE[0] / scale
    crop_h = PORTRAIT_SIZE[1] / scale
    cx = (x0 + x1) / 2.0
    left = min(max(cx - crop_w / 2.0, 0), rgba.width - crop_w)
    top = min(max(y0 - HEAD_MARGIN / scale, 0), rgba.height - crop_h)
    box = (int(round(left)), int(round(top)),
           int(round(left + crop_w)), int(round(top + crop_h)))
    return rgba.crop(box).resize(PORTRAIT_SIZE, Image.LANCZOS), "腰下一刀（胯 %.0f%%）" % (hip_ratio * 100)


def align_by_head(rgba, scale, head_top):
    """按头宽等比放大全身图，再从放大后的图上取 1023×1376 的窗口。

    scale 就是放大倍数，也就是「脸的横向尺寸」要放大到几倍——
    窗口不再二次缩放，所以输出里脸的像素高度正好等于 源图头高 × scale。

    窗口定位：头顶落到 HEAD_MARGIN，水平按主体中心居中。
    取到的窗口覆盖「头顶往下 1376/scale 个源像素」这一段，
    对全身源来说正好是头顶到胯下一段，和同角色的半身 front 同框。
    """
    nw = int(round(rgba.width * scale))
    nh = int(round(rgba.height * scale))
    big = rgba.resize((nw, nh), Image.LANCZOS)
    bbox = clean_subject_bbox(big)
    if bbox is None:
        return rgba, "抠底失败，没法对齐"
    x0, y0, x1, y1 = bbox
    left = int(round((x0 + x1) / 2.0 - PORTRAIT_SIZE[0] / 2.0))
    left = min(max(left, 0), nw - PORTRAIT_SIZE[0])
    top = int(round(head_top * scale - HEAD_MARGIN))
    top = min(max(top, 0), nh - PORTRAIT_SIZE[1])
    out = big.crop((left, top, left + PORTRAIT_SIZE[0], top + PORTRAIT_SIZE[1]))
    return out, "按头宽对齐（放大 %.2f×）" % scale


def do_portrait(role, slot, dry, src_root=None):
    src = find_source(os.path.join(src_root or OUT, role), slot)
    if not src:
        return None
    with Image.open(src) as im:
        rgba, corner = build_alpha(im)
    notes = []
    if subject_bbox(rgba) is None:
        return ("%s/%s" % (role, slot), ["抠底失败：整张都被当成背景"], None)
    if abs(corner[0] - FLAT_BG[0]) > 14 or abs(corner[1] - FLAT_BG[1]) > 14 \
            or abs(corner[2] - FLAT_BG[2]) > 14:
        notes.append("底色实测 #%02X%02X%02X，不是约定的 #F2EFE6" % corner)
    hip = WAIST_CUT.get(role, {}).get(slot)
    align = HEAD_ALIGN.get((role, slot))
    if align:
        rgba, msg = align_by_head(rgba, align["scale"], align["head_top"])
        notes.append("已统一裁切线：%s" % msg)
    elif hip:
        rgba, msg = cut_to_waist(rgba, hip)
        notes.append("已统一裁切线：%s" % msg)
    else:
        rgba = fit(rgba, PORTRAIT_SIZE)
    dest = os.path.join(DEST, "portraits", role, slot + ".webp")
    stage = os.path.join(STAGE, role, slot + ".webp")
    if not dry:
        save_webp(rgba, dest, "portraits", "%s_%s" % (role, slot))
        os.makedirs(os.path.dirname(stage), exist_ok=True)
        rgba.save(stage, "WEBP", quality=82, method=6)
    return ("%s/%s" % (role, slot), notes, dest)


def do_layer(scene, layer, dry, src_root=None, sub="scenes"):
    """src_root 给的是「里面放场景目录的那一层」；sub 是它下面的子目录名。

    正常走 src_root=art/out, sub="scenes" → art/out/scenes/<场景>/<层>.png
    背景重出走 src_root=art/out/r2bg, sub="" → art/out/r2bg/<场景>/<层>.png
    """
    src = find_source(os.path.join(src_root or OUT, sub, scene), layer)
    if not src:
        return None
    with Image.open(src) as im:
        if layer == "far":
            rgba = im.convert("RGBA")
            notes = []
        else:
            # 背景层要清封闭纸色：豆包画的墨色画框，框里的纸白会盖住底下的远景
            rgba, corner = build_alpha(im, clear_enclosed=True)
            notes = []
            if subject_bbox(rgba) is None:
                return ("%s/%s" % (scene, layer), ["抠底失败：整张都被当成背景"], None)
            if abs(corner[0] - FLAT_BG[0]) > 14 or abs(corner[1] - FLAT_BG[1]) > 14 \
                    or abs(corner[2] - FLAT_BG[2]) > 14:
                notes.append("底色实测 #%02X%02X%02X，不是约定的 #F2EFE6" % corner)
    final = fit(rgba, LAYER_SIZE, top_anchor=False)
    # 出包名必须用 manifest 的图层 key（sNN_far / sNN_mid / …），
    # 而不是场景目录全名（s01_empty_house_far）——2026-11-20 首次入库踩过：
    # 112 张全部按目录名落盘，validate 报「清单声明 155 个资源，缺 112 个图层」。
    key = "%s_%s.webp" % (scene.split("_", 1)[0], layer)
    dest = os.path.join(DEST, "scenes", key)
    if not dry:
        save_webp(final, dest, "scenes", os.path.splitext(key)[0])
    return ("%s/%s" % (scene, layer), notes, dest)


def do_audio(kind, key, dry):
    """音频（T11-9）：**不转码**，原样复制。

    转码没有收益——豆包给的已经是 MP3 44.1kHz/192kbps，再压一遍只会掉质量；
    这里只做三道体检：文件在、非空、扩展名对、体积别小得离谱（小于 20 KB 基本是空壳）。
    """
    src_dir = os.path.join(OUT, "audio", kind)
    src = os.path.join(src_dir, key + ".mp3")
    if not os.path.isfile(src):
        return None
    notes = []
    size = os.path.getsize(src)
    if size < 20 * 1024:
        notes.append("文件只有 %d KB，像是没生成完" % (size // 1024))
    dst = os.path.join(DEST, "audio", kind, key + ".mp3")
    if not dry:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
    return ("audio/%s/%s" % (kind, key), notes, dst)


def do_ui(name, dry):
    src = find_source(os.path.join(OUT, "ui"), name)
    if not src:
        return None
    with Image.open(src) as im:
        rgba, corner = build_alpha(im)
    notes = []
    if subject_bbox(rgba) is None:
        return ("ui/%s" % name, ["抠底失败：整张都被当成背景"], None)
    size = UI_SIZES.get(name)
    if size:
        final = fit(rgba, size)
    else:
        final = rgba
    dest = os.path.join(DEST, "ui", name + ".png")
    if not dry:
        save_png(final, dest, "ui", name)
    return ("ui/%s" % name, notes, dest)


# ---------------------------------------------------------------- 主流程
def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry" in sys.argv
    kinds = args or ["portraits", "scenes", "ui"]
    if not os.path.isdir(OUT):
        print("还没有 %s，等豆包把图存进来。" % OUT)
        return

    print("模式：%s\n" % ("DRY（不写文件）" if dry else "写入"))
    rows = []
    total = 0

    if "portraits" in kinds:
        for role in sorted(os.listdir(OUT)):
            rd = os.path.join(OUT, role)
            if not os.path.isdir(rd) or role.startswith("_") or role in ("scenes", "ui", "r3", "r2bg"):
                continue
            for slot in ("front", "expr_2", "expr_3", "back"):
                r = do_portrait(role, slot, dry)
                if r:
                    rows.append(r)
                    total += 1

        # 立绘三轮的重出稿：art/out/r3/<角色>/<槽位>.png
        # 三轮是「替换」——新稿入库后要盖掉 art/out 里的旧原图，
        # 否则下次再跑入库器，旧稿会反过来把新稿覆盖掉。
        r3 = os.path.join(OUT, "r3")
        if os.path.isdir(r3):
            for role in sorted(os.listdir(r3)):
                rd = os.path.join(r3, role)
                if not os.path.isdir(rd):
                    continue
                for slot in ("front", "expr_2", "expr_3", "back"):
                    r = do_portrait(role, slot, dry, src_root=r3)
                    if not r:
                        continue
                    notes = list(r[1]) + ["立绘三轮重出稿"]
                    rows.append((r[0], notes, r[2]))
                    total += 1
                    if not dry:
                        src = find_source(rd, slot)
                        dst = os.path.join(OUT, role, os.path.basename(src))
                        os.makedirs(os.path.dirname(dst), exist_ok=True)
                        shutil.copy2(src, dst)

    if "scenes" in kinds:
        sd = os.path.join(OUT, "scenes")
        if os.path.isdir(sd):
            for scene in sorted(os.listdir(sd)):
                rd = os.path.join(sd, scene)
                if not os.path.isdir(rd) or scene.startswith("_"):
                    continue
                for layer in ("far", "mid", "near", "fg"):
                    r = do_layer(scene, layer, dry)
                    if r:
                        rows.append(r)
                        total += 1

        # 背景重出稿：art/out/r2bg/<场景id>/<层>.png
        # 这是「替换」——重出稿入库后要盖掉 art/out/scenes/ 里的旧原图，
        # 否则下次再跑入库器，旧稿会反过来把新稿覆盖掉。
        # 旧原图先备份到 art/_backup/out/scenes/，随时能翻回去。
        r2 = os.path.join(OUT, "r2bg")
        if os.path.isdir(r2):
            for scene in sorted(os.listdir(r2)):
                rd = os.path.join(r2, scene)
                if not os.path.isdir(rd) or scene.startswith("_"):
                    continue
                for layer in ("far", "mid", "near", "fg"):
                    r = do_layer(scene, layer, dry, src_root=r2, sub="")
                    if not r:
                        continue
                    notes = list(r[1]) + ["背景重出稿"]
                    rows.append((r[0], notes, r[2]))
                    total += 1
                    if not dry:
                        src = find_source(rd, layer)
                        dst = os.path.join(OUT, "scenes", scene, layer + ".png")
                        if os.path.exists(dst) and os.path.abspath(dst) != os.path.abspath(src):
                            bd = os.path.join(BACKUP, "out", "scenes")
                            os.makedirs(bd, exist_ok=True)
                            shutil.copy2(dst, os.path.join(
                                bd, "%s_%s_%s.png" % (scene, layer,
                                                     time.strftime("%Y%m%d_%H%M%S"))))
                        os.makedirs(os.path.dirname(dst), exist_ok=True)
                        shutil.copy2(src, dst)

    if "ui" in kinds:
        ud = os.path.join(OUT, "ui")
        if os.path.isdir(ud):
            for name in sorted(os.listdir(ud)):
                if not os.path.isfile(os.path.join(ud, name)):
                    continue
                stem = os.path.splitext(name)[0]
                r = do_ui(stem, dry)
                if r:
                    rows.append(r)
                    total += 1

    if "audio" in kinds:
        # 直接复制不转码：豆包给的已是 MP3 44.1kHz/192kbps，再压一遍只掉质量
        for kind in ("bgm", "amb"):
            ad = os.path.join(OUT, "audio", kind)
            if not os.path.isdir(ad):
                continue
            for name in sorted(os.listdir(ad)):
                if not os.path.isfile(os.path.join(ad, name)) or not name.lower().endswith(".mp3"):
                    continue
                r = do_audio(kind, os.path.splitext(name)[0], dry)
                if r:
                    rows.append(r)
                    total += 1

    for label, notes, dest in rows:
        if dest is None:
            print("  %-34s %s" % (label, "；".join(notes)))
            continue
        size = ""
        if os.path.exists(dest):
            size = "%6d KB" % (os.path.getsize(dest) // 1024)
        print("  %-34s → %-52s %s" % (label, os.path.relpath(dest, ROOT), size))
        for n in notes:
            print("      ! %s" % n)

    if total == 0:
        print("art/out 下没有找到可入库的图。")
    else:
        print("\n处理 %d 张。预览图在 %s" % (total, os.path.relpath(CHECK, ROOT)))


if __name__ == "__main__":
    main()
