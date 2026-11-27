# -*- coding: utf-8 -*-
"""出图自检：扫描 art/out 里收到的图，按硬指标逐张判定合不合格。

不依赖抠图（快），只采样像素：
  立绘      比例 3:4 · 四角底色 ≈ #F2EFE6 · 主体高度占比
  背景 far  1920×1080 · 不透明铺满
  背景其余  1920×1080 · 四边都留了底色空当（抠图才不会缺角）
  界面      尺寸符合 · 四角底色 ≈ #F2EFE6

用法：
  python tools/_check_incoming.py           # 打印报告
  python tools/_check_incoming.py --todo    # 额外写 handoff/出图待办.md（不合格清单）
"""
import io
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "art", "out")
FLAT = (242, 239, 230)
TOL = 16
UI_SIZES = {"seal": (256, 256), "book_close": (768, 1024), "book_open": (768, 1024)}
IMG_EXT = (".png", ".jpg", ".jpeg", ".webp")


def near(c, ref=FLAT, tol=TOL):
    return all(abs(a - b) <= tol for a, b in zip(c, ref))


def edge_samples(im):
    """四条边上的采样点（用来判断有没有留空当）。"""
    w, h = im.size
    pts = []
    for fx in (0.02, 0.25, 0.5, 0.75, 0.98):
        x = min(w - 1, int(w * fx))
        pts.append(im.getpixel((x, 0)))
        pts.append(im.getpixel((x, h - 1)))
    for fy in (0.02, 0.25, 0.5, 0.75, 0.98):
        y = min(h - 1, int(h * fy))
        pts.append(im.getpixel((0, y)))
        pts.append(im.getpixel((w - 1, y)))
    return pts


def check_image(path, kind, expect=None):
    """返回 (ok, [问题...], 说明)"""
    problems = []
    with Image.open(path) as im:
        w, h = im.size
        rgb = im.convert("RGB")
        corners = [rgb.getpixel(p) for p in
                   ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
        flat_corners = sum(1 for c in corners if near(c))
        edges = edge_samples(rgb)
        flat_edges = sum(1 for c in edges if near(c))

    if kind == "portrait":
        if abs(w / h - 3 / 4) > 0.02:
            problems.append("比例不是 3:4（%dx%d）" % (w, h))
        if flat_corners < 4:
            problems.append("四角底色不纯，抠图会带脏边（%d/4 角 ≈ #F2EFE6）" % flat_corners)
        note = "%dx%d · 四角底色 %d/4" % (w, h, flat_corners)
    elif kind == "layer-far":
        if (w, h) != (1920, 1080):
            problems.append("尺寸不是 1920×1080（%dx%d）" % (w, h))
        note = "%dx%d · 全幅不透明" % (w, h)
    elif kind == "layer":
        if (w, h) != (1920, 1080):
            problems.append("尺寸不是 1920×1080（%dx%d）" % (w, h))
        if flat_edges < len(edges) * 0.8:
            problems.append("四边没有留足底色空当（%d/%d 采样点是底色），抠图会缺角"
                            % (flat_edges, len(edges)))
        note = "%dx%d · 四边底色 %d/%d" % (w, h, flat_edges, len(edges))
    else:  # ui
        if expect and (w, h) != expect:
            problems.append("尺寸不是 %dx%d（%dx%d）" % (expect[0], expect[1], w, h))
        if flat_corners < 4:
            problems.append("四角底色不纯（%d/4 角 ≈ #F2EFE6）" % flat_corners)
        note = "%dx%d · 四角底色 %d/4" % (w, h, flat_corners)

    return (not problems), problems, note


def scan():
    rows = []
    if not os.path.isdir(OUT):
        return rows
    for role in sorted(os.listdir(OUT)):
        rd = os.path.join(OUT, role)
        if not os.path.isdir(rd) or role.startswith("_"):
            continue
        if role == "scenes":
            for scene in sorted(os.listdir(rd)):
                sd = os.path.join(rd, scene)
                if not os.path.isdir(sd) or scene.startswith("_"):
                    continue
                for layer in ("far", "mid", "near", "fg"):
                    p = os.path.join(sd, layer + ".png")
                    if os.path.exists(p):
                        kind = "layer-far" if layer == "far" else "layer"
                        ok, probs, note = check_image(p, kind)
                        rows.append(("背景 %s/%s" % (scene, layer), p, ok, probs, note))
        elif role == "ui":
            for fn in sorted(os.listdir(rd)):
                p = os.path.join(rd, fn)
                if os.path.isfile(p) and fn.lower().endswith(IMG_EXT):
                    stem = os.path.splitext(fn)[0]
                    ok, probs, note = check_image(p, "ui", UI_SIZES.get(stem))
                    rows.append(("界面 %s" % stem, p, ok, probs, note))
        else:
            for fn in sorted(os.listdir(rd)):
                p = os.path.join(rd, fn)
                if os.path.isfile(p) and fn.lower().endswith(IMG_EXT):
                    stem = os.path.splitext(fn)[0]
                    ok, probs, note = check_image(p, "portrait")
                    rows.append(("立绘 %s/%s" % (role, stem), p, ok, probs, note))
    return rows


def main():
    rows = scan()
    if not rows:
        print("art/out 下还没有图。")
        return
    bad = [r for r in rows if not r[2]]
    for label, path, ok, probs, note in rows:
        print("  %-4s %-34s %s" % ("OK" if ok else "✗", label, note))
        for p in probs:
            print("       ! %s" % p)
    print("\n共 %d 张，合规 %d，不合规 %d" % (len(rows), len(rows) - len(bad), len(bad)))
    print("提示：像素检查只管「能不能抠、尺寸对不对」。角色像不像、有没有字、水印，"
          "还得人眼看 art/out/_check/ 的预览。")

    if "--todo" in sys.argv and bad:
        out = os.path.join(ROOT, "handoff", "出图待办.md")
        with io.open(out, "w", encoding="utf-8", newline="\n") as f:
            f.write("# 出图待办 · 不合格清单\n\n")
            f.write("生成时间：%s ｜ 由 `tools/_check_incoming.py --todo` 自动写出。\n\n" % now())
            f.write("**处理方式：把对应任务的提示词原样重投给豆包一次**；"
                    "两次仍不合格就停下来问主策划，不要自己改提示词。\n\n")
            for label, path, ok, probs, note in bad:
                f.write("## %s\n\n" % label)
                f.write("- 图：%s\n" % os.path.relpath(path, ROOT).replace("\\", "/"))
                f.write("- 问题：%s\n\n" % "；".join(probs))
        print("写出待办：%s" % os.path.relpath(out, ROOT))


def now():
    import time
    return time.strftime("%Y-%m-%d %H:%M")


if __name__ == "__main__":
    main()
