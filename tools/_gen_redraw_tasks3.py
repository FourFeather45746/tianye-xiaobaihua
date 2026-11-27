# -*- coding: utf-8 -*-
"""生成「背景重出三轮」任务：二轮之后剩下的两个结构性问题。

B4-01  s21_dream_ridge  mid   → 那间「刷白漆的小屋」改成暗的屋 + 门里透出的光
B4-02  s19_empty_house_night near → 缩到「mid 那扇门洞里的一小块」，让房子立面露出来

为什么还有这两张
----------------
二轮把 s19 / s20 的中近景压暗了，画面成立了；但合成图一看，还有两处是结构性的：

1. **s21 的 mid**（坡下那间屋）是一间**刷白漆的小屋**——屋顶和墙都是白的，
   在一片近黑的坡上极其跳。设定写死了「圈外全黑」，正文写的是「一束光从屋里出来」
   （s20_010）——光是从屋里射向外的，屋本身该是暗的，屋里的光从门里透出来。
   现在这间白屋等于"屋里没光、屋自己被照白了"，和正文反着来。
   本轮只改**明暗**，不许挪构图；坡的那条轮廓线要和近黑远景里的坡线**重合**。

2. **s19 的 near** 画成了**一整面室内的墙**，铺满整个画幅，把 mid（那间空屋很好看的
   房子立面——屋檐、两扇带栏的窗、门缝一道光、石头台阶）整个盖住了。
   结果是四层视差只剩 far/near/fg 三层能动、中景层作废，
   而且左右两侧漏出来的 far（村道的夜空和树影）看着像"屋里能看见树"。

   修法：**内容缩到 mid 那扇门洞里的一小块**。这里的关键不是"缩到中央"，
   而是**和 mid 的门框对齐**——已实测 mid 的门框横跨 x 49%–62%、
   门缝那道窄光在 x 54.5%–58%，所以 near 只占 x 47%–64%、
   四周 83% 全是纸底。旧稿（中央 45% 宽、门环挂在画面顶端）是另一个机位，
   只作内容与笔法参考，不作占位基准。

产出落点：art/out/r2bg/<场景id>/<层>.png（与前两轮同一个通道）

用法：python tools/_gen_redraw_tasks3.py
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

TASK_ROOT = os.path.join(ROOT, "art", "豆包任务", "背景重出三轮")
BACKUP_SCENES = os.path.join(ROOT, "art", "_backup", "out", "scenes")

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


def _earliest_backup(scene, layer):
    """取 art/_backup/out/scenes/ 里这一场景这一层**最早**的一份备份原图。

    为什么取最早而不是最新：备份是在入库时自动生成的，每重画一轮就多一份。
    「旧稿原图（构图基准）」指的是**二轮之前那一版**，
    取最新会拿到上一轮的稿——语义就错了。
    文件名里的时间戳按字典序就是时间序。
    """
    prefix = "%s_%s_" % (scene, layer)
    if not os.path.isdir(BACKUP_SCENES):
        return None
    hits = [f for f in os.listdir(BACKUP_SCENES) if f.startswith(prefix) and f.endswith(".png")]
    if not hits:
        return None
    hits.sort()
    return os.path.join(BACKUP_SCENES, hits[0])


ROUND3 = [
    dict(
        no="01", scene="s21_dream_ridge", layer="mid", total=2,
        title="梦里的土坡 · 中景层 · 三轮",
        why=(
            "这一层现在画的是一间**刷白漆的小屋**：屋顶和墙都是白的，"
            "在一片近黑的坡上极其跳，像贴上去的。\n"
            "  · 设定写死了：「全场唯一的光是那支手电的光圈——照到哪儿哪儿才有东西，"
            "圈外全黑」。\n"
            "  · 正文也写得很清楚：光是从**屋里**出来的（s20_010「一束光从屋里出来。"
            "光扫过地面，扫到墙根。」）。所以**屋本身是背光的、是暗的**，"
            "屋里的光从门里透出来，照亮门前一小块地。\n"
            "  · 现在这间白屋等于「屋里没有光、屋子自己被照白了」，和正文反着来。"
        ),
        refs=[
            (1, os.path.join(REFDIR, ANCHOR_NAMES["A"]),
             "画风与质感的基准（本场景指定的锚）"),
            (2, "BACKUP_MID_S21",
             "= 这一层**原来**的画（带纸底，三轮之前的白屋稿）。**构图基准**："
             "屋在画面中间偏右、坡的轮廓横贯、坡上稀稀落落的草，位置照它"),
            (3, os.path.join(R2BG, "s21_dream_ridge", "far.png"),
             "= 刚重画好的**近黑远景**（天和坡几乎分不开）。**色调基准**："
             "这一层必须和它一样黑。**注意**：图3 里那道横贯画幅的坡的轮廓线，"
             "和图2 里的是**同一条坡**——新稿的坡线要和它**严丝合缝地重合**，"
             "不许挪高挪低"),
        ],
        hard=[
            "1920×1080 横幅，画在**纯色底 #F2EFE6** 上，四边各留 3% 空当",
            "**屋面、墙、门全部是暗的**（深墨、暗灰褐）——**绝对不许出现白墙、白屋顶**",
            "光从**屋里**透出来：门开着一道缝，一道暖白的光从门里斜出来，"
            "只照亮门前一小块地",
            "除此之外**没有第二个光源**；屋外的坡和天一样黑",
            "**坡的轮廓线不许挪位置**：它和图3 里那道坡线是同一条坡，必须重合；"
            "**只改墨色深浅，不改高低、不改起伏**",
            "坡上的草是**纯黑剪影**，看不出草叶（现在这层是白天稿，草是淡灰的）",
            "墨迹区平均亮度目标 **L 25–70**（现在这层是白天稿，偏高）",
            "**构图照着图2**，色调照着**图3**；坡线与图3 重合",
            "画面里**不能出现任何文字、标签、字母、数字、签名、印章**",
        ],
        prompt=(
            STYLE + "\n\n" + TRANSPARENT_NOTE +
            "\n**构图照着图2**（图2 是这一层原来的画：屋在画面中间偏右、"
            "坡的轮廓横贯、坡上稀稀落落的草，位置和大小都不要挪）。\n"
            "**色调照着图3**（图3 是这个场景刚重画好的近黑远景："
            "天和坡几乎分不开，只靠一线更深的墨分出轮廓）。\n"
            "**坡的那条轮廓线必须和图3 里那道坡线重合**——它们是同一条坡，"
            "这一层只是离得近一点。位置、起伏、高低**一律不许动**，"
            "只改墨色的深浅。两条线叠在一起要严丝合缝，不能错开成两道坡。\n\n"
            "画面内容：**一道土坡的轮廓线、坡上稀稀落落的草；坡下那间屋的墙与门**。\n"
            "  · 屋：一间低矮的土屋，**屋面和墙都是暗的**（深墨、暗灰褐），"
            "只靠淡墨细线勾出屋脊、檐口和墙根的轮廓。"
            "**不是白墙、不是白屋顶、不是刷过漆的小屋。**\n"
            "  · 门：木门**开着一条缝**，一道**暖白**的光从门里斜着出来，"
            "落在门前一小块地上——只照亮很小的一块，边缘化开。\n"
            "  · 坡：坡的轮廓线比天更暗（比周围更深的一线墨），"
            "坡上稀稀落落的草是**纯黑的剪影**，看不出草叶"
            "（图2 里这些草是淡灰的白天稿，要改成纯黑）。\n"
            "  · 除此之外全是黑：**圈外全黑**，屋外的坡和天几乎没有分界。\n\n"
            "**光只来自屋里**：那束从门里射出来的光是这一层唯一的光源。"
            "屋是背光的，所以屋外的一切都是暗的。\n\n"
            "明度：扣掉纸底之后，墨迹那一块的平均亮度落在 L 25–70；"
            "画面里最亮的是门缝里透出的那道暖白，和它落在地上的一小块。\n\n"
            "不要：白墙、白屋顶、刷白的房子、亮着的窗、月亮、星星、蓝天、"
            "人物、脸、任何文字。"
        ),
        checks=[
            "**屋是暗的**（这一条是本轮的核心），不是白墙白屋顶",
            "门里有一道暖白的光射出来，落在门前一小块地",
            "屋外的坡和天几乎分不开，圈外全黑",
            "和图2 比：屋和坡的位置没有挪动",
            "和图3 比：**坡的那条轮廓线和图3 的坡线重合**，没有错开成两道坡",
            "坡上的草是纯黑剪影，不是淡灰",
            "和图3 比：色调一样黑，像同一张画拆出来的",
            "墨迹区平均亮度落在 L 25–70",
            "底色是纯 #F2EFE6，四边留出 3% 空当",
            "没有文字、水印、签名、印章",
        ],
    ),
    dict(
        no="02", scene="s19_empty_house_night", layer="near", total=2,
        title="夜里的空屋 · 近景层 · 三轮",
        why=(
            "这一层现在画成了**一整面室内的墙，铺满整个画幅**，"
            "把 mid（那间空屋很好看的房子立面：屋檐、两扇带栏的窗、门缝一道光、"
            "石头台阶）整个盖住了。\n"
            "  · 结果：四层视差只剩 far / near / fg 三层能动，中景层等于作废；"
            "而且左右两侧漏出来的 far（村道的夜空和树影）看着像「屋里能看见树」。\n"
            "  · 修法：**把内容缩到「mid 那扇门洞里的一小块」**——"
            "门框要和 mid 的门框对齐，门洞里能看见桌角和那本册子，"
            "四周全是纸底，让 mid 的房子立面整个露出来。\n"
            "  · **色调不要动**：这一轮的暗调是对的（暗、只有一道暖光、"
            "册子是画面唯一的暖色块）。这次只改**范围**，不改画法。\n"
            "  · 顺带去掉旧稿里的**门环**：正文写的是「大门上的锁是新的」"
            "（s19_001），门环不在剧本里；而且它挂在旧稿的画面顶端，"
            "和 mid 的门根本对不上。"
        ),
        refs=[
            (1, os.path.join(REFDIR, ANCHOR_NAMES["B"]), "画风与质感的基准"),
            (2, "BACKUP_NEAR",
             "= **旧稿原图**（带纸底）。**只用来看「画什么」和「怎么画」**："
             "门框、桌角、册子、落叶的笔法都在这里。"
             "**不要照它的位置**——它的门框太宽（占了画幅三分之一多），"
             "门环还挂在画面顶端，和 mid 的门对不上"),
            (3, os.path.join(R2BG, "s19_empty_house_night", "near.png"),
             "= 这一轮刚画好的新稿（现在铺满全幅）。**色调与画法基准**："
             "它的暗调、门缝那道暖光、册子的牛皮纸暖色块，都是对的，照着它画，"
             "但**只画门洞里那一小块**"),
            (4, os.path.join(OUT_ROOT, "scenes", "s19_empty_house_night", "mid.png"),
             "= **同一场景的中景层（一间空屋的正面立面）**。**位置基准**："
             "新稿画的就是这道门洞里能看见的东西，门框要和图4 的门框对齐，"
             "叠起来才像「站在院子里透过那扇门看进堂屋」。"
             "图4 的门框横跨 x 49%–62%，门缝那道窄光在 x 54.5%–58%"),
        ],
        hard=[
            "1920×1080 横幅，画在**纯色底 #F2EFE6** 上，四边各留 3% 空当",
            "**只画一扇门洞里的一小块堂屋**，占 **x 47%–64%、y 28%–80%**"
            "（宽约画幅 17%）；**其余 83% 必须是纯底色**"
            "——不是一整面墙、不是墙皮、不是天花板",
            "**门框竖木要和图4（mid）的门框对齐**：图4 的门框在 x 49%–62%、"
            "门缝光在 x 54.5%–58%；新稿的左右竖木分别压在 47%–49.5% 和 61.5%–64%，"
            "门缝的那道光落在 54.5%–58%",
            "内容：两根暗门框竖木 ＋ 门缝里的一道窄暖光 ＋ 门洞里很暗的青灰 ＋ "
            "门槛/台阶角 ＋ 桌角 ＋ **那本牛皮纸封皮的册子**"
            "（被光照到，全画面唯一的暖色块）＋ 台阶上两三片落叶",
            "**册子必须画出来**（正文 s19_002：「那本牛皮纸封皮的册子还在桌角」）",
            "色调照这一轮的新稿：暗，**只有一道暖光**，册子是画面唯一的暖色块",
            "墨迹区平均亮度目标 **L 30–90**",
            "**位置照图4，画法照图3**；图2 只作内容与笔法参考",
            "画面里**不能出现任何文字、标签、字母、数字、签名、印章**",
        ],
        prompt=(
            STYLE + "\n\n" + TRANSPARENT_NOTE +
            "\n**这一层不是一整面墙，而是「一扇门洞里的一小块堂屋」。**\n"
            "  · **位置照着图4**：图4 是这一场景的中景层（一间空屋的正面立面）。"
            "新稿要画的，就是**那道门洞里能看见的东西**——"
            "门框位置要和图4 的门框**对齐**，叠起来才像"
            "「站在院子里，透过那扇门看进堂屋」。\n"
            "    · 图4 的门框横跨画幅 **x 49%–62%**；门缝里那道窄光在 **x 54.5%–58%**。\n"
            "    · 所以新稿的全部内容只占 **x 47%–64%（宽约画幅 17%）、y 28%–80%**，"
            "其余 **83% 的画面全是纯底色**，一个字都不许画。\n"
            "  · **画法照着图3**（刚画好的新稿：暗、门缝一道暖光、"
            "册子是牛皮纸暖色块），但只画上面说的那一小块。\n"
            "  · **图2 只用来看「画什么」和「怎么画」**（门框、桌角、册子、落叶的笔法）。"
            "**不要照它的位置**——它的门框太宽，门环还挂在画面顶端，和图4 的门对不上。\n\n"
            "画面内容（只画这些，其余一律留纯底色）：\n"
            "  · 门框：左右各一根竖着的门框木（暗木色，近黑），"
            "压在 **x 47%–49.5%** 和 **x 61.5%–64%**，从上贯穿到下。"
            "不要画整面墙、不要画天花板、不要画大片的面。\n"
            "  · 两根竖木之间是门洞里的堂屋：**一片很暗的青灰**，不是亮的墙。\n"
            "  · 门缝的光：一道**暖白偏黄**的窄光，在 **x 54.5%–58%**，"
            "从上面斜着下来，落到门洞下部的桌角上，光边化开。\n"
            "  · 桌角：门洞里下部（**y 55%–75%**）一小块暗木的桌角，被那道光擦到一点。\n"
            "  · **册子**：牛皮纸封皮的旧册子，躺在桌角上（**x 51%–60%、y 56%–68%**），"
            "封皮是**暖黄褐**（牛皮纸色），被门缝那道光照到，"
            "是**整个画面唯一的暖色块**；书页侧边露出一点浅色。"
            "**不要在册子上写字、不要标签、不要画字。**\n"
            "  · 门槛／台阶角：门洞最下面（**y 75%–80%**）一小段暗的。\n"
            "  · 台阶上两三片干叶，暗的，只有边缘一点光。\n"
            "  · **四周必须是纯底色 #F2EFE6**（抠图后是透明的，"
            "要让底下的屋檐、两扇带栏的窗、石头台阶整个露出来）。\n\n"
            "**光只来自门缝里透出来的那一线暖光**，没有别的光源。\n\n"
            "明度：扣掉纸底之后，墨迹那一块的平均亮度落在 L 30–90；"
            "画面里最亮的是门缝那道光和册子的封面。\n\n"
            "不要：一整面墙、白墙、白门框、亮堂堂的桌面、白皮的册子、"
            "天花板、人物、文字、门环。"
        ),
        checks=[
            "**只占 x 47%–64% 那一窄条**，其余全是纯底色（不是一整面墙）",
            "和图4 比：左右门框竖木正好压在图4 的门框上，"
            "门缝光和图4 的门缝光在同一个位置",
            "和图3 比：暗调、门缝暖光、册子的牛皮纸暖色块都还在",
            "**册子画出来了**，是全画面唯一的暖色块",
            "门缝里透出暖光，照到桌角上",
            "门槛/台阶角和两三片落叶都在",
            "墨迹区平均亮度落在 L 30–90",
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

    # 上一轮的状态：重跑本脚本时不要把已经出好的图打回「待出」
    # （任务包会被删掉重建，提示词的时间戳会变新，mtime 判定会失效）
    with io.open(MANIFEST, encoding="utf-8") as f:
        prev_man = json.load(f)
    prev_done = {
        str(t.get("id")): t.get("status")
        for t in prev_man.get("tasks", [])
        if str(t.get("id", "")).startswith("B4-")
    }

    man["tasks"] = [t for t in man["tasks"] if not str(t.get("id", "")).startswith("B4-")]

    new_tasks = []
    for t in ROUND3:
        scene = SCENE_BY_ID[t["scene"]]
        folder = os.path.join(TASK_ROOT, "B4-%s_%s_%s" % (t["no"], t["scene"], t["layer"]))
        os.makedirs(folder)
        os.makedirs(os.path.join(R2BG, scene["id"]), exist_ok=True)
        out_path = os.path.join(R2BG, scene["id"], t["layer"] + ".png")

        # 图2 的占位符换成实际的备份原图路径
        resolved = []
        for idx, path, cap in t["refs"]:
            if path in ("BACKUP_NEAR", "BACKUP_MID_S21"):
                if path == "BACKUP_NEAR":
                    path = _earliest_backup(t["scene"], t["layer"])
                else:
                    path = _earliest_backup("s21_dream_ridge", "mid")
                if not path:
                    print("  ! 找不到 %s 的备份原图，跳过该任务" % path)
                    shutil.rmtree(folder)
                    resolved = None
                    break
            resolved.append((idx, path, cap))
        if resolved is None:
            continue
        t = dict(t, refs=resolved)

        text = build_task(t, prefix="B4")
        head_txt, sep, spec = text.partition("@@SPLIT@@")
        with io.open(os.path.join(folder, "提示词.txt"), "w",
                     encoding="utf-8", newline="\n") as f:
            f.write(head_txt + spec.lstrip("\n"))
        with io.open(os.path.join(folder, "任务.txt"), "w",
                     encoding="utf-8", newline="\n") as f:
            f.write(text.replace("@@SPLIT@@\n", ""))

        refs = [{"index": i, "path": p, "kind": "file"} for i, p, _ in t["refs"]]
        # 三轮和前两轮共用 art/out/r2bg/<场景>/<层>.png 这条路径，
        # 那个位置上现在还躺着上一轮的稿。所以不能按"文件在不在"判完成，
        # 要按"产出文件比任务包新"判——新稿一定是投完这一轮之后才落盘的。
        prompt_mtime = os.path.getmtime(os.path.join(folder, "提示词.txt"))
        fresh = os.path.exists(out_path) and os.path.getmtime(out_path) > prompt_mtime
        out_exists = os.path.exists(out_path)
        tid = "B4-%s" % t["no"]
        # 已经交付过的，不要因为重跑脚本把时间戳弄新就打回「待出」
        was_done = prev_done.get(tid) == "已完成"
        status = "已完成" if (fresh or (was_done and out_exists)) else "待出"
        new_tasks.append({
            "id": tid,
            "group": "背景重出三轮",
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
                    "注意该路径上现存的是上一轮的稿，投完这一轮才算完成。",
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
        "「背景重出三轮」2 条＝s21 的白屋改暗、s19 的 near 缩到门洞里那一小块。"
        "三组产出都落在 art/out/r2bg/，入库器会覆盖同名图层。"
    )
    with io.open(MANIFEST, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(man, ensure_ascii=False, indent=2))
        f.write("\n")

    print("写出 %d 个三轮任务 → %s" % (len(new_tasks), os.path.relpath(TASK_ROOT, ROOT)))
    print("清单状态刷新 %d 条，总条数 %d" % (changed, len(man["tasks"])))


if __name__ == "__main__":
    main()
