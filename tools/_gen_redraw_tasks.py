# -*- coding: utf-8 -*-
"""生成「背景重出」任务：tone 审计判定必须重画的那几层背景。

为什么有这一轮
--------------
112 层背景全部合成后做了一次 tone 审计（tools/_audit_scene_tone.py）：
按**时段**分组，夜组的亮度中位是 91（安全区 77–105），但有三个夜场场景
远远高出上限——它们的 far 层被画成了白天：

  s19_empty_house_night  L=200.3   far 是白天土路
  s20_village_entrance    L=184.5   far 是白天村庄
  s21_dream_ridge         L=220.5   far 是洗白的天空和坡（全集最亮）

另外 s19 的 fg 层是一条**浅灰色的矩形相框**，比远景还亮；
而设定要的是"敲门的人这一侧的暗边"——浓墨的近黑。

所以本轮只重画 4 层，其余 108 层不动：

  B2-01  s19_empty_house_night  far   → 夜
  B2-02  s19_empty_house_night  fg    → 浓墨暗边（不是浅灰框）
  B2-03  s20_village_entrance   far   → 冷白月光的夜
  B2-04  s21_dream_ridge        far   → 近黑，圈外全黑

产出落点：art/out/r2bg/<场景id>/<层>.png
  · 与正式稿分开存，不覆盖 art/out/scenes/ 里的原图
  · 入库器（tools/_ingest_doubao_out.py）会优先取 r2bg 的稿覆盖同名图层，
    并把被替换的旧原图备份到 art/_backup/out/scenes/

用法：python tools/_gen_redraw_tasks.py
"""
import io
import json
import os
import shutil
import sys

sys.stdout.reconfigure(encoding="utf-8")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _scene_layers import SCENES  # noqa: E402
from _gen_doubao_tasks import (  # noqa: E402
    ANCHOR_NAMES, BG_STYLE, LAYER_CN, LAYER_ROLE, OUT_ROOT, REFDIR,
    SIL_NAME, head, steps_block,
)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TASK_ROOT = os.path.join(ROOT, "art", "豆包任务", "背景重出")
R2BG = os.path.join(OUT_ROOT, "r2bg")
MANIFEST = os.path.join(ROOT, "handoff", "出图任务清单.json")

SCENE_BY_ID = {s["id"]: s for s in SCENES}

# --------------------------------------------------------------------------
# 四张重画任务
# --------------------------------------------------------------------------
REDRAW = [
    dict(
        no="01", scene="s19_empty_house_night", layer="far",
        title="夜里的空屋 · 远景层 · 重出",
        why=(
            "库里这张是**白天**：一条被日光照亮的土路、洗过的淡青白的天、浅色的地，"
            "远处那间空屋是白天房子的样子。\n"
            "  · 合成后场景平均亮度 **L=200.3**，夜组的中位只有 91——它是夜场里最亮的一张。\n"
            "  · 正文写的是夜里（s19_007「有人敲门。两下，很轻。」），玩家一看就知道天没黑。\n"
            "  · 唯一有争议的是正文那句「外头天还没黑透」——那指的是家满躺下时的**主观感受**，"
            "不是「天是白的」。这一层画的是**村外的夜**，可以留一线很淡的暮光，但整体必须是夜。"
        ),
        refs=[
            (1, os.path.join(REFDIR, ANCHOR_NAMES["B"]),
             "画风与质感的基准：宣纸底、淡彩、墨线、浓墨剪影；也是定「夜色明度与冷调」的锚"),
            (2, os.path.join(OUT_ROOT, "scenes", "s19_empty_house_night", "mid.png"),
             "= 本场景已入库、审计合格的**中景层**（空屋的门和窗）。"
             "新远景必须和它颜色、明度、色温一致，像同一张画拆出来的"),
        ],
        hard=[
            "1920×1080 横幅，**整幅铺满**，不留白边、不留纯色空边",
            "**这一层是夜**：天是暗青灰，地是压暗的赭褐，路两边是更深的墨色树影",
            "整体明度目标：合成后 s19 的平均亮度落在 **L 90–120**（现在 200）",
            "画面里最亮的东西只有两样：稀疏的几点星，和远处土屋的一点轮廓反差",
            "**不要写实光影、不要 3D、不要现代卡通粗描边、不要鲜艳饱和色**",
            "画面里**不能出现任何文字、标签、字母、数字、签名、印章**",
        ],
        prompt=(
            "中国写意水墨场景画。宣纸底（能看见纸纹、轻微水渍和旧折痕），淡彩铺色，"
            "墨线勾勒轮廓，浓墨只留给剪影。低饱和的传统色，整体降饱和，接近宣纸底色。"
            "不要写实光影，不要 3D 渲染，不要现代卡通粗描边，不要鲜艳饱和色，"
            "不要任何文字、标签、字母、数字、签名或印章。\n\n"
            "画面是**夜里的村道**，1920×1080 横幅，整幅铺满。\n\n"
            "天：深的青灰（接近 #2b3138～#3a424a 这一档的暗青灰）。"
            "**不是白天，不是洗过的淡青白，不是蔚蓝**。云很薄，几乎看不见。"
            "稀疏几点星——很少、很小、淡白，星是画面里最亮的东西之一，但绝不画成银河。\n\n"
            "地平线压得很低，画面下半是路和两边的空地。空地是压暗的干土色（暗赭褐），"
            "不是青绿的麦田，不是白色的地。\n\n"
            "路：一条窄土路，从画面下沿往远处收，尽头接天。"
            "路面比旁边的空地亮一点点（被月光擦过），但亮度仍然很低。\n\n"
            "远处：一团黑轮廓，是那间空屋。只看得出是「一个低矮的方块形的黑」，"
            "看不出墙、看不出瓦、看不出门、看不出窗。它是画面里最黑的块，比天更黑。\n\n"
            "树影：路两边有几团更深的墨色树影，是浓墨剪影，看不出枝叶细节。\n\n"
            "**明度**：整幅的大部分必须是暗的夜色，只有路面的一点和几点星是亮的。"
            "整体看起来是「深青灰的夜 + 一点墨黑」，**绝不是白天**。\n\n"
            "不要出现：太阳、月亮、白昼的天空、蓝天、白色的地、麦苗、人物、现代物件。"
        ),
        checks=[
            "**这是夜**：第一眼看上去是夜晚，不是白天、黄昏或阴天",
            "天是暗青灰（取色在 #2b3138～#3a424a 附近），不是淡青白",
            "画面里最亮的是几点星和路面的一点，不是一大片地",
            "远处那间空屋是一团更黑的轮廓，看不出墙瓦门窗",
            "整体明度：合成后落在 L 90–120",
            "整幅铺满，没有白边、没有留空",
            "没有文字、水印、签名、印章",
        ],
    ),
    dict(
        no="02", scene="s19_empty_house_night", layer="fg",
        title="夜里的空屋 · 前景层 · 重出",
        why=(
            "库里这张是一条**浅灰色的矩形相框**，四边整整齐齐，比远景还亮，"
            "像裱在画面上的一圈白边。\n"
            "  · 设定要的是「敲门的人这一侧的暗边」——从门里往外看时，被门框和肩膀挡出来的那一圈黑。\n"
            "  · 前景层的技术约定是「比远景层暗一到两档」，现在这条浅灰框是反的。\n"
            "  · 另外中间必须是空的；现在这张的中心被留成了不规则的浅灰白，"
            "和「空」不一样。"
        ),
        refs=[
            (1, os.path.join(REFDIR, ANCHOR_NAMES["B"]),
             "画风与质感的基准：宣纸底、淡彩、墨线、浓墨剪影"),
            (2, os.path.join(OUT_ROOT, "scenes", "s19_empty_house_night", "near.png"),
             "= 本场景已入库、审计合格的**近景层**（门缝那道细光、门框、桌角上的册子）。"
             "这一层要比它更暗、更靠前"),
        ],
        hard=[
            "1920×1080 横幅，画在**纯色底 #F2EFE6** 上，抠图时会把底色去掉",
            "四边各留 3% 空当，内容集中在画面四周，**中间必须完全空**（只有纯底色）",
            "是**浓墨的近黑**（深墨偏冷），不是浅灰、不是灰白",
            "比远景层暗两档以上：远景是夜色，这层要比它更黑",
            "边缘略微虚化，像离镜头很近",
            "画面里**不能出现任何文字、标签、字母、数字、签名、印章**",
        ],
        prompt=(
            "中国写意水墨场景画。浓墨压边，宣纸质感，低饱和，整体降饱和。"
            "不要写实光影，不要 3D 渲染，不要现代卡通粗描边，不要鲜艳饱和色，"
            "不要任何文字、标签、字母、数字、签名或印章。\n\n"
            "这一层画在**纯色底 #F2EFE6** 上（抠图时会把底色去掉），"
            "四边各留 3% 空当，内容集中在画面四周，中间完全空。\n\n"
            "画的是：**敲门的人这一侧的暗边**。\n"
            "  · 只在画面四周——上面一条、左右各一条、下边一条，像从门缝里往外看时，"
            "被门框和敲门人的肩膀挡出来的那一圈黑。\n"
            "  · 中间是空的，什么都没有，只留纯底色。\n"
            "  · 是**浓墨的近黑**（深墨偏冷）。**不是浅灰的框，不是灰白的框**——"
            "现在库里那版太亮，像裱边，是错的。\n"
            "  · 边界要不规则：是随手抹出来的一片浓墨，不是规整的矩形边框，"
            "也不要对称，四边的宽窄不一样。\n"
            "  · 整体比远景层暗两档以上（远景是夜色，这层要更黑），边缘略微虚化，"
            "像离镜头很近。\n\n"
            "不要：浅灰或灰白的框、白色的框、规整对称的矩形边框、金色花纹、"
            "木纹细节、人物、手、门把手、任何文字。"
        ),
        checks=[
            "中间完全是空的（只有纯 #F2EFE6 底色），没有留任何浅灰白的块",
            "四周是**近黑的浓墨**，不是浅灰——对着图2比，它必须明显更黑",
            "边界不规则、不对称，看得出是手抹出来的墨，不是矩形贴片",
            "底色是纯 #F2EFE6，四边留出 3% 空当，没有渐变、没有纸纹",
            "没有文字、水印、签名、印章",
        ],
    ),
    dict(
        no="03", scene="s20_village_entrance", layer="far",
        title="村口 · 远景层 · 重出",
        why=(
            "库里这张是**白天**：淡青的天、暖白的村庄、褐色的山、地上一抹绿，"
            "完全是一张日景。\n"
            "  · 合成后场景平均亮度 **L=184.5**，夜组中位只有 91。\n"
            "  · 设定里写死了这一场是「夜，月光是冷的，天地都发白」——"
            "是**冷白的月夜**，不是暖白的白天。现在这张是暖的。"
        ),
        refs=[
            (1, os.path.join(REFDIR, ANCHOR_NAMES["B"]),
             "画风与质感的基准：宣纸底、淡彩、墨线、浓墨剪影；也是定「夜色明度与冷调」的锚"),
            (2, os.path.join(OUT_ROOT, "scenes", "s20_village_entrance", "mid.png"),
             "= 本场景已入库、审计合格的**中景层**（村口的石牌、水泥电线杆、路上的白、一道土坡的轮廓）。"
             "新远景必须和它颜色、明度、色温一致，像同一张画拆出来的"),
        ],
        hard=[
            "1920×1080 横幅，**整幅铺满**，不留白边、不留纯色空边",
            "**这一层是夜**：天是暗青灰，月光是冷的（不带暖黄）",
            "「天地都发白」= 路面和屋顶朝上的那一小片发白，**不是整幅发白**",
            "整体明度目标：合成后 s20 的平均亮度落在 **L 85–110**（现在 184）",
            "麦地是 2026 年春刚返青的矮麦苗，颜色被夜和月压成暗青灰褐，**不是鲜绿**",
            "**不要写实光影、不要 3D、不要现代卡通粗描边、不要鲜艳饱和色**",
            "画面里**不能出现任何文字、标签、字母、数字、签名、印章**",
        ],
        prompt=(
            "中国写意水墨场景画。宣纸底（能看见纸纹、轻微水渍和旧折痕），淡彩铺色，"
            "墨线勾勒轮廓，浓墨只留给剪影。低饱和的传统色，整体降饱和，接近宣纸底色。"
            "不要写实光影，不要 3D 渲染，不要现代卡通粗描边，不要鲜艳饱和色，"
            "不要任何文字、标签、字母、数字、签名或印章。\n\n"
            "画面是**夜里的村口**，1920×1080 横幅，整幅铺满。\n\n"
            "天：暗青灰（接近 #2f3640 一档的深青灰）。**不是白天，不是淡青白，不是蔚蓝**，"
            "云很薄。天边稀疏几点淡白的星。\n\n"
            "冷白月光：月光是冷的、淡的、不带一点暖黄。\n"
            "  · 月光落在**路面和屋顶朝上的那一面**，那一片发白（银灰，不是米白）；\n"
            "  · **除了那一小片之外，整幅不能发白**。\n\n"
            "地：路两边矮矮的一片麦地——2026 年春天，麦子刚返青，麦苗矮矮的一片，"
            "刚过脚踝。颜色是被夜和月压暗的**青灰褐**，不是春天白天那种鲜绿。"
            "地整体是暗的。\n\n"
            "老树：路的一侧一棵老槐树，浓墨剪影，枝干虬曲，轮廓清楚，看得出是树，"
            "但看不清树皮和叶子。树是画面里最黑的块之一。\n\n"
            "远处：一带屋顶的深墨剪影，屋顶上不画瓦、不画烟囱、不画天线；"
            "再远一点是淡墨淡彩的山影，几乎和天融在一起。\n\n"
            "路上：一条土路从画面下沿往村口收。远处路上有一个**很小很小的黑色剪影**"
            "（提着一盏灯），纯黑、只有轮廓、看不见脸，小到几乎看不清，只是路上一个墨点。\n\n"
            "**明度**：整幅是冷调的夜。发白的只有路面和屋顶的月面那一点点，"
            "其余全是暗青灰和墨色。整体**冷**，不暖。\n\n"
            "不要：白天、暖黄的日落光、蓝天白云、鲜绿的麦苗、月亮本体、"
            "任何文字、任何现代物件（电线杆、汽车、路灯、水泥房）。"
        ),
        checks=[
            "**这是夜**：第一眼看上去是夜晚，不是白天或黄昏",
            "整体是冷调（蓝灰），没有一点暖黄的日落感",
            "发白的只有路面和屋顶的月面那一点点，不是整幅发白",
            "麦苗是矮矮的一片，颜色暗青灰褐，不是鲜绿",
            "远处那个提灯的剪影很小、纯黑、看不出脸",
            "整体明度：合成后落在 L 85–110",
            "整幅铺满，没有白边、没有留空",
            "没有文字、水印、签名、印章",
        ],
    ),
    dict(
        no="04", scene="s21_dream_ridge", layer="far",
        title="梦里的土坡 · 远景层 · 重出",
        why=(
            "库里这张是**白天坡地**：洗白的天空、灰白的坡、一条浅色的地平线。\n"
            "  · 合成后场景平均亮度 **L=220.5**，是 28 个场景里**最亮的一张**。\n"
            "  · 和正文对不上：这一场是「光柱里全是浮尘」「手电滚到地上，光歪着，"
            "照着一小块地」（s21_001 / s21_010），光圈以外什么都看不见。\n"
            "  · 设定里也写死了「圈外全黑」。这一层就是**光还没照到的那一片**，"
            "所以它必须几乎是黑的。"
        ),
        refs=[
            (1, os.path.join(REFDIR, ANCHOR_NAMES["A"]),
             "画风与质感的基准：宣纸底、淡彩、墨线、浓墨剪影（本场景指定的锚）"),
            (2, os.path.join(REFDIR, ANCHOR_NAMES["B"]),
             "夜色明度与冷调的锚：这一层要接近全黑，别画成有层次的白天"),
            (3, os.path.join(OUT_ROOT, "scenes", "s21_dream_ridge", "mid.png"),
             "= 本场景已入库、审计合格的**中景层**（一道土坡的轮廓线、坡下那间屋的墙与门）。"
             "新远景必须和它像同一张画拆出来的——它已经是暗调的了"),
        ],
        hard=[
            "1920×1080 横幅，**整幅铺满**，不留白边",
            "**这一层几乎是黑的**：不是纯黑（要留得住纸纹），是极暗的墨色",
            "天和坡几乎没有分界，只靠**一丝更深的墨色**把坡的轮廓分出来",
            "**绝对不要**出现手电的光斑、光柱、亮起来的地面——光在近景层",
            "整体明度目标：这一层自身平均亮度落在 **L 30–55**；合成后 s21 落在 **L 70–110**",
            "画面里**不能出现任何文字、标签、字母、数字、签名、印章**",
        ],
        prompt=(
            "中国写意水墨场景画。宣纸底（能看见纸纹和极淡的水渍），淡彩铺到几乎看不见，"
            "墨色压到最重。低饱和，整体降饱和。不要写实光影，不要 3D 渲染，"
            "不要现代卡通粗描边，不要鲜艳饱和色，不要任何文字、标签、字母、数字、签名或印章。\n\n"
            "画面是**夜里的土坡**，1920×1080 横幅。**这一层几乎全黑。**\n\n"
            "天和坡：几乎没有分界。整幅是一大片极暗的墨色（接近 #14161a～#23262b 这一档，"
            "**不是纯黑**——要留得住纸纹和极淡的水渍）。\n"
            "靠**一丝更深的墨色**把坡的轮廓从天上分出来：坡的轮廓线比周围更深，"
            "浅浅一道，像用干笔擦出来的。除此之外，坡上坡下没有别的可分辨的东西。\n\n"
            "**绝对不要**：把这一层画成白天、白天坡地、洗白的天空、灰白的雾、蓝色的天；"
            "不要画出手电的光斑、光柱、亮起来的地面——手电的光在别的层，"
            "这一层就是「光还没照到的地方」；不要出现人物、房子、树。\n\n"
            "**明度**：整幅接近全黑，能看清的只有纸的质感和一道坡的轮廓线。"
            "合成到游戏里之后，这一层要和另外三层叠在一起，整体是「黑暗里被一支手电照出的一小块」。"
        ),
        checks=[
            "整幅接近全黑（自身平均亮度 L 30–55），不是白天、不是灰白",
            "天和坡几乎分不开，只有一道更深的墨线勾出坡的轮廓",
            "画面里**没有**光斑、光柱、月亮、星星",
            "**没有**人物、房子、树",
            "不是纯黑：纸的纹理还看得见（拿远看能看出纸纹）",
            "合成后 s21 落在 L 70–110（现在 220）",
            "没有文字、水印、签名、印章",
        ],
    ),
]


# --------------------------------------------------------------------------
def build_task(t, prefix="B2"):
    scene = SCENE_BY_ID[t["scene"]]
    out_path = os.path.join(R2BG, scene["id"], t["layer"] + ".png")
    L = [head("%s-%s · %s" % (prefix, t["no"], t["title"]), t.get("total", 4)), ""]
    L.append(steps_block(out_path, t["layer"] + ".png", "PNG，1920×1080（16:9 横幅）"))
    L.append("@@SPLIT@@\n")
    L.append("  参考图：\n")
    for idx, path, cap in t["refs"]:
        L.append("     图%d：%s\n" % (idx, path))
        L.append("          （%s）\n" % cap)
    L.append("\n")
    L.append("▍本层是什么\n\n")
    L.append("  · %s\n\n" % LAYER_ROLE[t["layer"]])
    L.append("▍本场景统一设定（四层都必须照这个来）\n\n")
    L.append("  · 场景：%s（%s 年，%s）\n" % (scene["name"], scene["era"], scene["chapter"]))
    L.append("  · 色板：%s\n" % scene["palette"])
    L.append("  · 光线：%s\n" % scene["light"])
    L.append("  · 人物：%s\n" % scene["figures"])
    if t["layer"] == "far":
        L.append("    （人物剪影由这个场景的其它层承担，这一层只画环境——"
                 "除非下面「本层要画什么」里明确点名要画某个人）\n")
    L.append("  · 画风：%s\n\n" % BG_STYLE)
    L.append("▍为什么要重画这一张\n\n")
    for line in t["why"].split("\n"):
        L.append(("  " + line).rstrip() + "\n" if line else "\n")
    L.append("\n")
    L.append("▍产出硬指标（会按这几条验收）\n\n")
    for h in t["hard"]:
        L.append("  · %s\n" % h)
    L.append("\n")
    L.append("▍出图提示词（原文照此执行）\n\n")
    for line in t["prompt"].split("\n"):
        L.append("  " + line + "\n")
    L.append("\n")
    L.append("▍生成后自检（不合格就重画，不要把不合格的交出来）\n\n")
    for c in t["checks"]:
        L.append("  [ ] %s\n" % c)
    return "".join(L)


def refresh_status(tasks):
    """把清单里过期的状态刷成真的：产出文件在磁盘上就是「已完成」。

    「本轮不做」是人工裁决的结果，不自动改回「待出」——
    比如 B3-06（s21 的手电光柱）已决定交给运行时做，就不该再被捡起来。
    """
    changed = 0
    for t in tasks:
        out = t.get("output", "")
        if not out:
            continue
        if t.get("status") == "本轮不做":
            continue
        real = "已完成" if os.path.exists(os.path.join(ROOT, out)) else "待出"
        if t.get("status") != real:
            t["status"] = real
            changed += 1
    return changed


def main():
    if os.path.exists(TASK_ROOT):
        shutil.rmtree(TASK_ROOT)
    os.makedirs(TASK_ROOT)

    with io.open(MANIFEST, encoding="utf-8") as f:
        man = json.load(f)

    # 清掉上一轮生成的重画任务，保证脚本可重复跑
    man["tasks"] = [t for t in man["tasks"] if not str(t.get("id", "")).startswith("B2-")]

    new_tasks = []
    for t in REDRAW:
        scene = SCENE_BY_ID[t["scene"]]
        folder = os.path.join(TASK_ROOT, "B2-%s_%s_%s" % (t["no"], t["scene"], t["layer"]))
        os.makedirs(folder)
        os.makedirs(os.path.join(R2BG, scene["id"]), exist_ok=True)
        out_path = os.path.join(R2BG, scene["id"], t["layer"] + ".png")
        text = build_task(t)

        head_txt, sep, spec = text.partition("@@SPLIT@@")
        with io.open(os.path.join(folder, "提示词.txt"), "w",
                     encoding="utf-8", newline="\n") as f:
            f.write(head_txt + spec.lstrip("\n"))
        with io.open(os.path.join(folder, "任务.txt"), "w",
                     encoding="utf-8", newline="\n") as f:
            f.write(text.replace("@@SPLIT@@\n", ""))

        refs = [{"index": i, "path": p, "kind": "file"} for i, p, _ in t["refs"]]
        new_tasks.append({
            "id": "B2-%s" % t["no"],
            "group": "背景重出",
            "title": t["title"],
            "folder": folder,
            "output": os.path.relpath(out_path, ROOT).replace("\\", "/"),
            "size": "1920×1080",
            "fmt": "PNG",
            "deps": [],
            "promptFile": os.path.relpath(os.path.join(folder, "提示词.txt"), ROOT).replace("\\", "/"),
            "dir": os.path.relpath(folder, ROOT).replace("\\", "/"),
            "status": "已完成" if os.path.exists(out_path) else "待出",
            "refs": refs,
            "refFiles": [r["path"] for r in refs],
            "dependsOn": [],
            "scene": t["scene"],
            "layer": t["layer"],
            "note": "重出稿：落在 art/out/r2bg/，入库时覆盖同名图层（旧的自动备份到 art/_backup/out/scenes/）",
        })

    changed = refresh_status(man["tasks"])
    man["tasks"].extend(new_tasks)
    man["_comment"] = (
        "出图任务清单 · 2026-11-20。给 DS 用：按 deps 顺序，把 promptFile 的正文投给豆包，"
        "把图存到 output 指定的路径，然后跑 tools/_ingest_doubao_out.py 入库。"
        "refs[].kind=file 的是要一起上传给豆包的参照图；kind=depends 的是上一张的产出，"
        "由 deps 字段保证先后顺序。"
        "「背景重出」组 4 条是 2026-11-20 tone 审计判定必须重画的背景层，"
        "产出落在 art/out/r2bg/，入库器会覆盖同名图层。"
    )
    with io.open(MANIFEST, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(man, ensure_ascii=False, indent=2))
        f.write("\n")

    print("写出 %d 个重画任务 → %s" % (len(new_tasks), os.path.relpath(TASK_ROOT, ROOT)))
    print("清单状态刷新 %d 条，总条数 %d" % (changed, len(man["tasks"])))
    from collections import Counter
    c = Counter(t["group"] for t in man["tasks"])
    for g in ("立绘一轮", "立绘二轮", "立绘三轮", "背景", "背景重出", "界面"):
        if g in c:
            sub = [t for t in man["tasks"] if t["group"] == g]
            done = sum(1 for t in sub if t["status"] == "已完成")
            print("  %s：%d 条（已完成 %d / 待出 %d）" % (g, len(sub), done, len(sub) - done))


if __name__ == "__main__":
    main()
