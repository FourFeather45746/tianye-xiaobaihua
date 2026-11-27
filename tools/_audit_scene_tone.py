# -*- coding: utf-8 -*-
"""场景 tone 审计：把 112 层合成后，量 28 个场景的色调，把离群场景挑出来。

为什么要有这个：
    112 层背景是一次性批量出的，豆包对「同一批 tone」的理解不会完全一致。
    场景是连续播放的，两个相邻场景 tone 一跳，玩家会觉得「换了个地方」而不是「往前走了」。
    所以要有一把尺子量每一张，而不是逐张靠眼看。

怎么量：
    每场景四层按 far→mid→near→fg 合成（far 不透明，另三层带 alpha），
    合成结果就是玩家看到的那一屏。量它的：
        L 均值 / 中位数 / P5 / P95   —— 明暗与反差
        饱和度均值                    —— 颜色浓淡
        RGB 三通道均值                —— 色偏（偏黄还是偏青）
    再按 tools/_scene_layers.py 里定的 palette 分组，组内比离群。

输出：
    art/_review/场景tone审计.txt      每个场景一行 + 离群标记
    art/_review/场景合成总览.png       28 个场景的合成图（8 列 × 4 行）
    art/_review/场景离群对比.png       基准组 vs 离群场景并排

用法：python tools/_audit_scene_tone.py
"""
import importlib.util
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCENES_DIR = os.path.join(ROOT, "public", "assets", "scenes")
REVIEW = os.path.join(ROOT, "art", "_review")

LAYERS = ("far", "mid", "near", "fg")

# 时段分组：亮度离散度要按「同一时刻的画面」比，不是按 palette 比。
# palette 分组里混着白天和夜晚，亮度当然离群——那是分组口径错了，不是图画错了。
# 依据是 tools/_scene_layers.py 里每个场景的 light 描述，逐条人工归类。
DAYPART = {
    "s01": "暮", "s02": "昼", "s03": "昼", "s04": "昼", "s05": "昼", "s06": "暮",
    "s07": "夜", "s08": "昼", "s09": "昼", "s10": "夜", "s11": "夜", "s12": "夜",
    "s13": "夜", "s14": "夜", "s15": "暮", "s16": "夜", "s17": "夜", "s18": "夜",
    "s19": "夜", "s20": "夜", "s21": "夜", "s22": "夜", "s23": "夜", "s24": "暮",
    "s25": "晨", "s26": "昼", "s27": "昼", "s28": "暮",
}


def load_layers():
    spec = importlib.util.spec_from_file_location(
        "sl", os.path.join(ROOT, "tools", "_scene_layers.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m.SCENES


def composite(short_id):
    """四层合成：far 铺底，mid/near/fg 按 alpha 叠上去。"""
    out = None
    for layer in LAYERS:
        p = os.path.join(SCENES_DIR, "%s_%s.webp" % (short_id, layer))
        if not os.path.exists(p):
            return None, None
        im = Image.open(p).convert("RGBA")
        if out is None:
            out = Image.new("RGBA", im.size, (0, 0, 0, 255))
        out = Image.alpha_composite(out, im)
    return out.convert("RGB"), im


def tone(im):
    """一张合成图的色调指标。"""
    a = np.asarray(im).astype(np.float32)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    mx = a.max(axis=2)
    mn = a.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0)
    return {
        "L": float(lum.mean()),
        "Lmed": float(np.median(lum)),
        "p5": float(np.percentile(lum, 5)),
        "p95": float(np.percentile(lum, 95)),
        "sat": float(sat.mean()),
        "r": float(r.mean()),
        "g": float(g.mean()),
        "b": float(b.mean()),
    }


def main():
    os.makedirs(REVIEW, exist_ok=True)
    scenes = load_layers()
    rows = []
    composites = {}

    for s in scenes:
        sid = s["id"]
        short = sid.split("_")[0]
        comp, _ = composite(short)
        if comp is None:
            print("! %s 缺图层" % sid)
            continue
        t = tone(comp)
        t["id"] = sid
        t["short"] = short
        t["name"] = s["name"]
        t["palette"] = s.get("palette", "")
        t["light"] = s.get("light", "")
        t["part"] = DAYPART.get(short, "昼")
        rows.append(t)
        composites[short] = comp

    # 基准组：夜景（tone 最稳）与灰阶基准
    # 2026-11-21：s19 已重画成夜，不再是「稳」的那张（现在是 108.2），
    # 把它留在基准组里会拉高锚点、掩盖真离群。基准改成 s10 / s12 / s22。
    night_ref = ["s10", "s12", "s22"]
    gray_ref = ["s01", "s03"]
    def mean_of(keys, field):
        vals = [r[field] for r in rows if r["short"] in keys]
        return float(np.mean(vals)) if vals else 0.0

    # 基准组的 L 与饱和度，作为「应该长什么样」的锚
    anchor = {}
    for label, keys in (("夜景", night_ref), ("灰阶", gray_ref)):
        anchor[label] = {
            "L": mean_of(keys, "L"),
            "sat": mean_of(keys, "sat"),
        }

    # 同一天时段内比离群：L 偏离组内中位数超过阈值，或饱和度偏离超过阈值
    by_part = {}
    for r in rows:
        by_part.setdefault(r["part"], []).append(r)

    print("=" * 100)
    print("场景 tone 审计（%d 个场景）" % len(rows))
    print("=" * 100)
    print("%-5s %-4s %-13s %-28s %6s %6s %6s %6s %6s  %s" %
          ("id", "时段", "名", "palette", "L", "L中位", "P5", "P95", "饱和", "标记"))
    out_lines = []

    for r in rows:
        flags = []
        grp = by_part[r["part"]]
        if len(grp) > 2:
            gl = float(np.median([g["L"] for g in grp]))
            gs = float(np.median([g["sat"] for g in grp]))
            if abs(r["L"] - gl) > 14:
                flags.append("亮度离群(时段中位%.0f)" % gl)
            if abs(r["sat"] - gs) > 0.09:
                flags.append("饱和离群(时段中位%.2f)" % gs)
        if r["short"] in night_ref:
            flags.append("★夜景基准")
        if r["short"] in gray_ref:
            flags.append("☆灰阶基准")
        line = "%-5s %-4s %-13s %-28s %6.1f %6.1f %6.1f %6.1f %6.3f  %s" % (
            r["id"][:5], r["part"], r["name"][:13], r["palette"][:28],
            r["L"], r["Lmed"], r["p5"], r["p95"], r["sat"],
            "｜".join(flags) if flags else "")
        print(line)
        out_lines.append(line)

    print()
    print("锚点：")
    for label, keys in (("夜景", night_ref), ("灰阶", gray_ref)):
        a = anchor[label]
        print("  %s基准（%s）：L=%.1f  饱和=%.3f" % (label, "、".join(keys), a["L"], a["sat"]))

    print()
    print("组内离散度（L 的标准差，越小越齐）：")
    for pal, grp in by_part.items():
        ls = [g["L"] for g in grp]
        ss = [g["sat"] for g in grp]
        print("  时段 %-3s n=%2d  L σ=%.1f  饱和 σ=%.3f  成员=%s" %
              (pal, len(grp), float(np.std(ls)), float(np.std(ss)),
               "、".join(g["short"] for g in grp)))

    with open(os.path.join(REVIEW, "场景tone审计.txt"), "w", encoding="utf-8") as f:
        f.write("场景 tone 审计（%d 个场景，112 层合成后）\n\n" % len(rows))
        f.write("%-5s %-13s %-30s %6s %6s %6s %6s %6s  %s\n" %
                ("id", "名", "palette", "L", "L中位", "P5", "P95", "饱和", "标记"))
        f.write("\n".join(out_lines))
        f.write("\n\n锚点：夜景 %s → L=%.1f 饱和=%.3f ；灰阶 %s → L=%.1f 饱和=%.3f\n" % (
            "、".join(night_ref), anchor["夜景"]["L"], anchor["夜景"]["sat"],
            "、".join(gray_ref), anchor["灰阶"]["L"], anchor["灰阶"]["sat"]))

    # 合成总览：8 列 × 4 行
    cols, rowsn = 8, 4
    cw, ch = 480, 270
    sheet = Image.new("RGB", (cols * cw, rowsn * ch), (240, 237, 228))
    for i, r in enumerate(rows):
        x = (i % cols) * cw
        y = (i // cols) * ch
        sheet.paste(composites[r["short"]].resize((cw, ch), Image.LANCZOS), (x, y))
    sheet.save(os.path.join(REVIEW, "场景合成总览.png"))
    print("\n  -> art/_review/场景tone审计.txt")
    print("  -> art/_review/场景合成总览.png")


if __name__ == "__main__":
    main()
