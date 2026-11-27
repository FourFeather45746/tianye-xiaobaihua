# -*- coding: utf-8 -*-
"""生成「背景重出四轮」任务：s21 剩下的两层。

B5-01  s21_dream_ridge near → 白天稿改暗成「手电光带上的坡面」，光带以外全黑
B5-02  s21_dream_ridge fg   → 一圈白雾改成「右下角漫进来的近黑草影」

为什么还有这两张
----------------
三轮把 s21 的 mid（那间刷白漆的小屋）改成了暗屋、门里透出光，
s19 的 near 也缩回了门洞里那一小块——这两张验收通过。

但 s21 合成出来（docs/shots/t6c-s21_dream_ridge.png）还是不对：
**画面四周和右下浮着大片亮白**，明暗关系是乱的，
看不出「只有一支手电的光圈——照到哪儿哪儿才有东西，圈外全黑」。

拆开看，那片白来自两层：

1. **fg 是整圈白雾**（分工表原话「画面四周漫进来的白雾」）。
   这条描述是在 s21 还是「白色的梦」的时候写的，和现在的设定**直接矛盾**。
   运行时把它的 alpha 降到 0.62（审阅 V-01）**没解决问题**——
   半透明白雾在近黑背景上依然是亮的，降 alpha 治不了「亮框」。
   对照 s19 的 fg：「敲门的人这一侧的暗边……**浓墨的近黑**」——s21 也该是暗的。

2. **near 是白天稿**（浅灰的土块、草、脚印），散在画面中下部。
   它在近黑远景上很跳，更麻烦的是这些土块**落在光圈之外**：
   手电光带是从右上 (74%, −8%) 斜到左下 (30%, 102%)，
   而旧稿的土块在中下和右下——手电根本没照到那里。

所以这两层必须重画。改的是图，不是代码（这是审阅清单 §3.1 记下的遗留）。

产出落点：art/out/r2bg/<场景id>/<层>.png（与前三轮同一个通道）

用法：python tools/_gen_redraw_tasks4.py
"""
import io
import json
import os
import shutil
import sys

sys.stdout.reconfigure(encoding="utf-8")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _gen_doubao_tasks import ANCHOR_NAMES, OUT_ROOT, REFDIR  # noqa: E402
from _gen_redraw_tasks import MANIFEST, R2BG, ROOT, SCENE_BY_ID, build_task  # noqa: E402

TASK_ROOT = os.path.join(ROOT, "art", "豆包任务", "背景重出四轮")

TRANSPARENT_NOTE = (
    "这一层画在**纯色底 #F2EFE6** 上（抠图时会把底色去掉），"
    "四边各留 3% 空当，内容集中在画面中部，四周全是底色。\n"
)

STYLE = (
    "中国写意水墨场景画。宣纸底（能看见纸纹、轻微水渍和旧折痕），淡彩铺色，"
    "墨线勾勒轮廓，浓墨只留给剪影。低饱和的传统色，整体降饱和，接近宣纸底色。"
    "不要写实光影，不要 3D 渲染，不要现代卡通粗描边，不要鲜艳饱和色，"
    "不要任何文字、标签、字母、数字、签名或印章。"
)

# 运行时光柱的几何（src/game/scene-layers.ts 的 BEAM）
# 运行时会在这个位置叠一条 ADD 混合的光柱，所以图上这条带子要和它对齐。
BEAM_NOTE = (
    "这一层在游戏里会有一束**手电的光柱**从右上角斜扫到左下角"
    "（出光口在画幅右上 x≈74%、落地在左下 x≈30%），"
    "光柱就落在你画的那条斜带上。**这条带子的位置不能偏**——偏了光就照不到东西。"
)


ROUND4 = [
    dict(
        no="01", scene="s21_dream_ridge", layer="near", total=2,
        title="梦里的土坡 · 近景层 · 四轮",
        why=(
            "这一层现在是**白天稿**：浅灰的土块、一小撮草、几只小孩的脚印，"
            "散在画面中下和右下。\n"
            "  · 两个毛病：\n"
            "    ① **明度错**：一片浅灰的石头和草，压在近黑的远景上很跳，"
            "把「黑暗里被一支手电照出的一小块」变成了「黑地里摆着一堆白石头」。\n"
            "    ② **位置错**：手电的光是从**右上角斜扫到左下角**的"
            "（出光口 x≈74%、落地 x≈30%），这些土块却落在画面中下和右下——"
            "**手电根本没照到那里**。设定写死了「照到哪儿哪儿才有东西，圈外全黑」。\n"
            "  · 修法：整层压成**近黑**，只留**一条被手电扫到的斜带**是亮的，"
            "带子里才是土块、草和那只脚印；带子以外**全黑**。"
            "这样运行时的光柱一叠上去，正好照在这些东西上。"
        ),
        refs=[
            (1, os.path.join(REFDIR, ANCHOR_NAMES["A"]),
             "画风与质感的基准（本场景指定的锚）"),
            (2, os.path.join(OUT_ROOT, "scenes", "s21_dream_ridge", "near.png"),
             "= 这一层原来的画（白天稿）。**只用来看「画什么」**："
             "土块、小撮草、小孩脚印的形状在这里。"
             "**不要它的明暗，也不要它的位置**"),
            (3, os.path.join(R2BG, "s21_dream_ridge", "far.png"),
             "= 这个场景刚重画好的**近黑远景**。**色调基准**："
             "整层要和它一样黑（不是纯黑，要留得住纸纹）"),
        ],
        hard=[
            "1920×1080 横幅，画在**纯色底 #F2EFE6** 上，四边各留 3% 空当",
            "**整层是近黑**：墨色接近 #14161a～#23262b 这一档，"
            "**不是纯黑**——要留得住纸纹和极淡的水渍。和图3 一样黑",
            "**只有一条斜带是亮的**，这条带从**画幅右上角斜向左下角**：\n"
            "    · 带在画幅**顶端**（y=0）占 **x 62%–80%**\n"
            "    · 带在画幅**底端**（y=100%）占 **x 14%–48%**\n"
            "    · 两条边都是直的，band 中间是亮的",
            "带子里才画东西：坡上的**土块**（三四块，淡墨灰，边缘受光）、"
            "**一小撮草**（纯黑剪影，只有朝着光的那一侧留一线淡墨）、"
            "**一只小孩的脚印**（小、深，只有边缘受光）",
            "**光带以外必须是全黑的**——连一丝灰、一个亮点都不许有",
            "墨迹区平均亮度目标 **L 25–70**",
            "**色调照图3，光带位置照上面给的坐标**",
            "画面里**不能出现任何文字、标签、字母、数字、签名、印章**",
        ],
        prompt=(
            STYLE + "\n\n" + TRANSPARENT_NOTE +
            "\n**这一层是「黑暗里被一支手电照出的一小块」。**\n"
            "  · **色调照着图3**（刚重画好的近黑远景：天和坡几乎没有分界，"
            "整幅是一片极暗的墨色，只靠一丝更深的墨分出坡的轮廓）。"
            "这一层要和它**一样黑**。\n"
            "  · **画法照着图2**（图2 是这一层原来的白天稿：土块、一小撮草、"
            "小孩的脚印长什么样、怎么用笔）。**但明暗和位置都不照它**。\n\n"
            + BEAM_NOTE + "\n\n"
            "画面内容：\n"
            "  · **整幅是黑**：一片极暗的墨色（接近 #14161a～#23262b），"
            "能看见纸纹和极淡的水渍，但看不出任何形体。\n"
            "  · **一条斜的亮带**从画幅右上角斜到左下角：\n"
            "    · 在画幅**顶端**它占 **x 62%–80%**；\n"
            "    · 在画幅**底端**它占 **x 14%–48%**；\n"
            "    · 带的两个边是直的，带子和黑暗之间没有渐变、没有过渡，"
            "就是一条清楚的光带。\n"
            "  · **光带里**才有东西：\n"
            "    · 坡面上的**土块**，三四块，淡墨灰，靠近光的一侧边缘受光；\n"
            "    · **一小撮草**，纯黑的剪影，只有朝着光的那一侧留一线淡墨；\n"
            "    · **一只小孩的脚印**，小小的、深陷在土里，只有边缘受光。\n"
            "  · **光带以外全是黑的**：没有土块、没有草、没有月光、没有星星、"
            "没有第二个光源。\n\n"
            "**绝对不要**：把这层画成白天坡地、灰白的石头、亮着的草、"
            "把光带画成一大片亮面、把黑的部分画成有内容的暗部。\n\n"
            "明度：扣掉纸底之后，整幅的平均亮度落在 L 25–70；"
            "画面里最亮的是光带里那几块土和那只脚印的受光边。\n\n"
            "不要：人物、脸、房子、月亮、星星、蓝天、文字、标签。"
        ),
        checks=[
            "**整层是近黑的**，不是白天稿",
            "**只有一条斜带是亮的**，且位置对：顶端 x 62%–80%、底端 x 14%–48%",
            "**光带以外全黑**，没有灰、没有亮点、没有第二个光源",
            "带子里有土块、一小撮草、一只小孩的脚印",
            "和图3 比：色调一样黑，像同一张画拆出来的",
            "和图2 比：土块/草/脚印的画法还在，但明暗完全不同",
            "墨迹区平均亮度落在 L 25–70",
            "底色是纯 #F2EFE6，四边留出 3% 空当",
            "没有文字、水印、签名、印章",
        ],
    ),
    dict(
        no="02", scene="s21_dream_ridge", layer="fg", total=2,
        title="梦里的土坡 · 前景层 · 四轮",
        why=(
            "这一层现在画的是**一圈白雾**（分工表的原话是「画面四周漫进来的白雾，"
            "雾里什么都没有」）。\n"
            "  · 这条描述是在 s21 还是「白色的梦」的时候写的，和现在的设定"
            "**直接矛盾**：设定写死了「全场唯一的光是那支手电的光圈——"
            "照到哪儿哪儿才有东西，**圈外全黑**」。\n"
            "  · 结果就是：在一片近黑的坡上，四周浮着一圈**亮白**，"
            "形成一个很扎眼的亮框；竖屏下更糟——那条白边正好压在上下纸色补边上。\n"
            "  · 运行时把它的 alpha 降到 0.62（审阅 V-01）**没解决问题**："
            "半透明白雾在近黑背景上依然是亮的，降 alpha 治不了亮框。\n"
            "  · 修法：改成**近黑的暗**——对照 s19 的 fg（「敲门的人这一侧的暗边……"
            "**浓墨的近黑**」）。这一层画成**画面右下角漫进来的草影和土的轮廓**，"
            "只是剪影，中间和上方全部留空。"
        ),
        refs=[
            (1, os.path.join(REFDIR, ANCHOR_NAMES["A"]),
             "画风与质感的基准（本场景指定的锚）"),
            (2, os.path.join(OUT_ROOT, "scenes", "s21_dream_ridge", "fg.png"),
             "= 这一层原来的画。**这是反面例子**：它是一圈白雾，"
             "在近黑远景上形成一圈扎眼的亮框，和「圈外全黑」矛盾。"
             "**只用来记住「不要画成什么样」**"),
            (3, os.path.join(R2BG, "s21_dream_ridge", "far.png"),
             "= 这个场景刚重画好的**近黑远景**。**色调基准**："
             "这一层要比它更黑（是浓墨的近黑，不是浅灰）"),
        ],
        hard=[
            "1920×1080 横幅，画在**纯色底 #F2EFE6** 上，四边各留 3% 空当",
            "**画面里不许出现任何白、浅灰、月亮、雾、亮块**——"
            "这一层是**暗的**，越暗越好（接近 #0d0f12 这一档，但留得住纸纹）",
            "内容只占**画面右下角和下缘偏右**：漫进来的**草的剪影**"
            "（几簇，被风吹着倒向一边）和**一两块土的轮廓**，只是剪影，看不出细节",
            "**画面其余部分（上半幅、左半幅、中央）全部是纯底色**，一个字都不许画",
            "草的剪影要压住画面的**下缘和右边**，但**左下角必须留空**"
            "——那里是手电光落地的位置",
            "墨迹区平均亮度目标 **L 15–55**",
            "**色调照图3，且要比它更黑**",
            "画面里**不能出现任何文字、标签、字母、数字、签名、印章**",
        ],
        prompt=(
            STYLE + "\n\n" + TRANSPARENT_NOTE +
            "\n**这一层是暗的。是画面最靠前的一层草影。**\n"
            "  · **绝对不要画成白雾**。这一层原来是一圈白雾，"
            "压在一片近黑的坡上形成一个很扎眼的亮框，"
            "和「圈外全黑」直接矛盾。现在要的是**暗**。\n"
            "  · **色调照着图3，但要比它更黑**（图3 是极暗的墨，这一层是浓墨的近黑）。\n\n"
            "画面内容：\n"
            "  · **只画画面右下角和下缘偏右**：几簇**草的剪影**（纯黑的，看不出草叶，"
            "只有朝着光的那一侧留一线极淡的墨），倒向一边；\n"
            "    再加**一两块土的轮廓**，只是剪影，看不出细节。\n"
            "  · 草影的高度最多到画幅的 **55%**（从下往上算），"
            "并且**不要挡到画幅中央偏下的位置**。\n"
            "  · **画面其余部分（上半幅、左半幅、中央）全部是纯底色 #F2EFE6**，"
            "一个字都不许画。\n"
            "  · **左下角必须留空**——那里是手电光落到地上的位置，"
            "草影挡在那儿光就照不到地面了。\n\n"
            "**这一层里没有光源，也不许有光**。\n\n"
            "明度：扣掉纸底之后，墨迹那一块的平均亮度落在 L 15–55；"
            "这一层是全场最暗的一层。\n\n"
            "不要：白雾、白灰、月亮、亮块、人物、脸、房子、文字、标签。"
        ),
        checks=[
            "**整层是暗的**，没有一个白/浅灰/亮块",
            "内容只在**右下角和下缘偏右**，上半幅和左半幅完全是空的",
            "**左下角留空**（手电光落地的位置）",
            "草影是纯黑剪影，看不出草叶",
            "和图3 比：比它更黑（浓墨的近黑），不是浅灰",
            "墨迹区平均亮度落在 L 15–55",
            "底色是纯 #F2EFE6，四边留出 3% 空当",
            "没有文字、水印、签名、印章",
        ],
    ),
]


def main():
    if os.path.exists(TASK_ROOT):
        shutil.rmtree(TASK_ROOT)
    os.makedirs(TASK_ROOT)

    with io.open(MANIFEST, encoding="utf-8") as f:
        man = json.load(f)

    prev_done = {
        str(t.get("id")): t.get("status")
        for t in man.get("tasks", [])
        if str(t.get("id", "")).startswith("B5-")
    }

    man["tasks"] = [t for t in man["tasks"] if not str(t.get("id", "")).startswith("B5-")]

    new_tasks = []
    for t in ROUND4:
        scene = SCENE_BY_ID[t["scene"]]
        folder = os.path.join(TASK_ROOT, "B5-%s_%s_%s" % (t["no"], t["scene"], t["layer"]))
        os.makedirs(folder)
        os.makedirs(os.path.join(R2BG, scene["id"]), exist_ok=True)
        out_path = os.path.join(R2BG, scene["id"], t["layer"] + ".png")

        text = build_task(t, prefix="B5")
        head_txt, sep, spec = text.partition("@@SPLIT@@")
        with io.open(os.path.join(folder, "提示词.txt"), "w",
                     encoding="utf-8", newline="\n") as f:
            f.write(head_txt + spec.lstrip("\n"))
        with io.open(os.path.join(folder, "任务.txt"), "w",
                     encoding="utf-8", newline="\n") as f:
            f.write(text.replace("@@SPLIT@@\n", ""))

        refs = [{"index": i, "path": p, "kind": "file"} for i, p, _ in t["refs"]]
        prompt_mtime = os.path.getmtime(os.path.join(folder, "提示词.txt"))
        fresh = os.path.exists(out_path) and os.path.getmtime(out_path) > prompt_mtime
        out_exists = os.path.exists(out_path)
        tid = "B5-%s" % t["no"]
        was_done = prev_done.get(tid) == "已完成"
        status = "已完成" if (fresh or (was_done and out_exists)) else "待出"
        new_tasks.append({
            "id": tid,
            "group": "背景重出四轮",
            "title": t["title"],
            "folder": folder,
            "output": os.path.relpath(out_path, ROOT).replace("\\", "/"),
            "size": "1920×1080",
            "fmt": "PNG",
            "deps": [],
            "promptFile": os.path.relpath(os.path.join(folder, "提示词.txt"), ROOT).replace("\\", "/"),
            "dir": os.path.relpath(folder, ROOT).replace("\\", "/"),
            "status": status,
            "refs": refs,
            "refFiles": [r["path"] for r in refs],
            "dependsOn": [],
            "scene": t["scene"],
            "layer": t["layer"],
            "note": "重出稿：落在 art/out/r2bg/，入库时覆盖同名图层（旧的自动备份到 art/_backup/out/scenes/）。"
                    "注意该路径上现在还躺着上一轮的稿，投完这一轮才算完成。",
        })

    from _gen_redraw_tasks import refresh_status
    changed = refresh_status(man["tasks"])
    man["tasks"].extend(new_tasks)
    man["_comment"] = (
        "出图任务清单 · 2026-11-21。给 DS 用：按 deps 顺序，把 promptFile 的正文投给豆包，"
        "把图存到 output 指定的路径，然后跑 tools/_ingest_doubao_out.py 入库。"
        "refs[].kind=file 的是要一起上传给豆包的参照图；kind=depends 的是上一张的产出，"
        "由 deps 字段保证先后顺序。"
        "「背景重出」4 条＝far 改成夜；「背景重出二轮」6 条＝中近景仍是白天；"
        "「背景重出三轮」2 条＝s21 的白屋、s19 的 near 铺满全幅；"
        "「背景重出四轮」2 条＝s21 的 near 白天稿、s21 的 fg 白雾。"
        "四组产出都落在 art/out/r2bg/，入库器会覆盖同名图层。"
    )
    with io.open(MANIFEST, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(man, ensure_ascii=False, indent=2))
        f.write("\n")

    print("写出 %d 个四轮任务 → %s" % (len(new_tasks), os.path.relpath(TASK_ROOT, ROOT)))
    print("清单状态刷新 %d 条，总条数 %d" % (changed, len(man["tasks"])))


if __name__ == "__main__":
    main()
