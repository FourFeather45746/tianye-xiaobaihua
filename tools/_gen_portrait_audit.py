# -*- coding: utf-8 -*-
"""核对 40 张立绘：新旧规范分界、正面三张的裁切线一致性、旧稿分级清单。
口径依据：《角色设计规范 v1》§2.0 交付表 + §2.3（含 2026-11-19 裁决）
          + handoff/立绘裁切线-主策划裁决_11-19.md
输出：handoff/立绘风格与裁切核对.md"""
import io
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.join(ROOT, "public", "assets", "portraits")
OUT_MD = os.path.join(ROOT, "handoff", "立绘风格与裁切核对.md")

NEW = {  # 11-18/19 豆包新规范已入库（脸部墨色平涂＋五官极简暗示＋淡墨细线）
    ("jiaman", "front"), ("jiaman", "expr_2"), ("jiaman", "expr_3"),
    ("jiaman_11", "front"), ("jiaman_11", "expr_2"), ("jiaman_11", "expr_3"),
    ("jiaman_11", "back"),
    ("shiyi_young", "front"), ("shiyi_young", "expr_2"),
    ("shiyi_young", "expr_3"), ("shiyi_young", "back"),
    ("shiyi", "back"), ("oldman", "back"), ("shian", "back"),
    ("shian_child", "back"), ("grandma", "back"),
}

# 立绘三轮已排进任务包的（必做 3 ＋ 建议 9）
R3 = {
    ("shiyi", "expr_3"): "必做·表情",
    ("baihua", "front"): "必做·构图",
    ("shian_child", "expr_2"): "必做·构图",
    ("shiping", "front"): "建议·风格", ("shiping", "expr_2"): "建议·风格",
    ("shiping", "expr_3"): "建议·风格",
    ("shiyi", "front"): "建议·风格", ("shiyi", "expr_2"): "建议·风格",
    ("shian_child", "front"): "建议·风格", ("shian_child", "expr_3"): "建议·风格",
    ("baihua", "expr_2"): "建议·风格", ("baihua", "expr_3"): "建议·风格",
}

SLOT_CN = {"front": "正面", "expr_2": "表情2", "expr_3": "表情3", "back": "背面"}
ROLE_CN = {
    "baihua": "白华", "shiping": "世平", "shiyi": "世遗（成年）",
    "shiyi_young": "世遗（少年）", "jiaman": "家满（19）", "jiaman_11": "家满（11）",
    "shian": "世安（少年）", "shian_child": "世安（幼年）",
    "oldman": "养父", "grandma": "姥姥",
}

GEOM = {}
for role in sorted(os.listdir(P)):
    for f in sorted(os.listdir(os.path.join(P, role))):
        if not f.endswith(".webp"):
            continue
        slot = f[:-5]
        im = Image.open(os.path.join(P, role, f)).convert("RGBA")
        W, H = im.size
        bb = im.getchannel("A").getbbox()
        if not bb:
            continue
        t, l, r, b = bb
        GEOM[(role, slot)] = (round(t / H * 100), round(b / H * 100), round(l / W * 100))


def main():
    L = []

    def p(s):
        L.append(s + "\n")

    def table(header, rows):
        p("| " + " | ".join(header) + " |")
        p("|" + "|".join(["---"] * len(header)) + "|")
        for r in rows:
            p("| " + " | ".join(str(x) for x in r) + " |")
        p("")

    p("# 立绘风格与裁切核对（2026-11-19）\n")
    p("> **口径依据**：《角色设计规范 v1》§2.0 交付表 ＋ §2.3（含 2026-11-19 裁决）"
      "＋ `handoff/立绘裁切线-主策划裁决_11-19.md`。\n")
    p("> **裁切线定死（11-19 裁决）**：`front`/`expr_2`/`expr_3` 三张正面图统一**腰下一刀**；"
      "**`back` 是背面全身，不受腰下一刀约束**（§2.0 交付表如此规定，库里 10 个角色本来就全是全身背面，"
      "裁到腰只剩一个后脑勺）。§2.3 原文「4 张同一裁切线」与 §2.0 冲突，已按 §2.0 改写。\n")
    p("> 工具：`tools/_gen_portrait_style_cmp.py`（对照总表 PNG）／`tools/_gen_portrait_audit.py`（本报告）"
      "／`tools/_check_incoming.py`（像素自检）。"
      "对照图见 `art/_review/新旧立绘对照_总表.png`。\n")

    p("## 一、结论\n")
    p("1. **文件齐了**：10 角色 × 4 张 = **40 张全部在库**，跑起来不缺图。\n")
    p("2. **分两批**：**16 张是 11-18/19 豆包新规范**（脸部墨色平涂、五官极简暗示、淡墨细线），"
      "**24 张是 11-12/11-16 的旧稿**（五官偏写实）。两批并存，同框会看出割裂。\n")
    p("3. **旧稿的内容基本没错**。逐张对照《角色设计规范 v1》§1.5／§1.6 的三表情定义核过："
      "世遗 expr_2 的「木然、眼睛空着没有焦点」、幼年世安 expr_2 的「好奇、头歪向一侧」、"
      "expr_3 的「受惊、睁大眼、双手举到胸前」**全都画对了**。"
      "「咧嘴笑」也不是画错——规范里写的就是「咧开嘴傻笑，露出一排不齐的牙」。"
      "**真正画错的只有一张：`shiyi/expr_3`**——规范要求「狂乱、两条手臂高高扬起、衣袖甩开」，"
      "旧稿画成了咧嘴笑、手垂在身前。\n")
    p("4. **正面三张的裁切线还有两张不齐**：白华 `front` 切在腰（`expr_2`/`expr_3` 触到画幅下沿）、"
      "幼年世安 `expr_2` 是全身抱麦捆（`front`/`expr_3` 是半身）。"
      "**这两张局部重裁会更糟**（白华的脸会比 expr 大三成；幼年世安的麦捆会被切掉），"
      "**只能重出**。家满 19 `expr_3` ＋ 家满 11 `expr_2`/`expr_3` 已按「头宽对齐」就地修好。\n")

    p("## 二、逐张核对表（40 张）\n")
    p("`规范` 列：**新** = 11-18/19 豆包新稿；**旧** = 11-12/11-16 旧稿。"
      "`裁切` 列是 alpha 包围盒占画幅的百分比（**底 100% 只表示内容触到画幅下沿**，"
      "是正面半身图的正常画法）。\n")
    rows = []
    for role in ["jiaman", "jiaman_11", "shiping", "baihua", "shian", "shian_child",
                 "shiyi", "shiyi_young", "oldman", "grandma"]:
        for s in ["front", "expr_2", "expr_3", "back"]:
            key = (role, s)
            if key not in GEOM:
                continue
            norm = "新" if key in NEW else "旧"
            g = GEOM[key]
            geom = "顶 %d%%／底 %d%%／左 %d%%" % g
            if s == "back":
                state = "✅ 背面全身（合规）"
            elif key in R3:
                state = "⚠️ 已排进立绘三轮"
            else:
                state = "—"
            rows.append([ROLE_CN.get(role, role), SLOT_CN[s], norm, geom, state,
                         R3.get(key, "—" if key in NEW else "P2")])
    table(["角色", "槽位", "规范", "裁切（顶／底／左）", "状态", "处理"], rows)

    p("## 三、立绘三轮：12 张重出任务（已在任务包里）\n")
    p("### 必做 3 张（硬伤）\n")
    table(["编号", "角色 / 槽位", "为什么"], [
        ["R3-01", "世遗（成年）`expr_3`",
         "**表情画错**：该是「狂乱、两条手臂高高扬起、衣袖甩开」，旧稿画成咧嘴笑。"
         "这张是 Ch.3 结尾与 Ch.4 开场共用的关键帧"],
        ["R3-02", "白华 `front`",
         "**取景不齐**：切在腰（内容占画幅 83%），而 `expr_2`/`expr_3` 触到画幅下沿。"
         "局部重裁会让白华的脸比 expr 大三成，只能重出"],
        ["R3-03", "世安（幼年）`expr_2`",
         "**取景不齐**：全身抱麦捆，与 `front`/`expr_3` 的半身不齐；裁切会切掉麦捆，"
         "只能重出成半身（怀里那捆麦子要留着）"],
    ])
    p("### 建议 9 张（同框割裂最刺眼的一组）\n")
    table(["编号", "角色 / 槽位", "为什么"], [
        ["R3-04…06", "世平 `front` / `expr_2` / `expr_3`",
         "Ch.6 与家满（19 岁，新规范）同框，旧稿浓眉大眼写实脸"],
        ["R3-07…08", "世遗（成年）`front` / `expr_2`",
         "与少年世遗（新规范）在 Ch.3 末尾／Ch.4 同框。"
         "`expr_2` 的「木然空眼」是全篇最关键的一帧，更要用平涂留白的脸"],
        ["R3-09…10", "世安（幼年）`front` / `expr_3`",
         "与少年世遗（新规范）同框，旧稿卡通大白眼"],
        ["R3-11…12", "白华 `expr_2` / `expr_3`",
         "`front` 要重出，这两张一起换掉才齐"],
    ])
    p("### 可选 12 张（暂未排任务，需要时再补）\n")
    p("少年世安 `front`/`expr_2`/`expr_3`、养父 `front`/`expr_2`/`expr_3`、"
      "姥姥 `front`/`expr_2`/`expr_3`、家满(19) `back`、白华 `back`、世平 `back`。\n")
    p("> 这 12 张与同角色其他图**内部是一致的**（都是旧稿），只是与新规范那 16 张不同调。"
      "**不建议零星补**——零星补会让两套画风交错，比统一保留旧稿更难看。"
      "要么三轮做满，要么就不做。\n")

    p("## 四、总量与下一步\n")
    table(["项", "数字"], [
        ["立绘文件总数", "40 / 40 齐"],
        ["按新规范出的", "16 张"],
        ["旧规范旧稿", "24 张"],
        ["正面三张裁切线已修", "家满 19 `expr_3`、家满 11 `expr_2`/`expr_3`（11-19「头宽对齐」就地修好）"],
        ["立绘三轮任务", "**12 张（必做 3 ＋ 建议 9）**"],
        ["背景待出", "112 张（B001–B112）"],
        ["界面待出", "3 张（U-01…U-03）"],
        ["出图总账", "**144 条，已完成 16，待出 128**"],
    ])
    p("> 另：R2-06（家满 19 岁 `back`，新规范重出）仍待出，是 11-18 那轮唯一没出的。\n")

    with io.open(OUT_MD, "w", encoding="utf-8", newline="\n") as f:
        f.write("".join(L))
    print("OK ->", OUT_MD)


if __name__ == "__main__":
    main()
