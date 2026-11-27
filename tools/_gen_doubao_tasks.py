# -*- coding: utf-8 -*-
"""生成全部豆包出图任务文件（一份任务 = 一个文件夹 = 一个文件丢给豆包）。

产出树：
  art/豆包任务/
    _使用说明.txt
    立绘一轮/   01…11      家满19岁 front 等（第一轮，依赖链 01→02/03/04）
    立绘二轮/   01…06      家满19岁 expr_2/expr_3/back ＋ 家满11岁 expr_2/expr_3/back
    背景/       001…112    28 场景 × far/mid/near/fg
    界面/       01…03      bookClose / bookOpen / seal

每个任务文件夹：
    任务.txt            投喂给豆包的就是它（自包含：步骤＋硬指标＋提示词＋自检）
    参考图_图N.png      身份基准图（需要随任务携带的才复制进来；共用锚图只给路径）

用法：python tools/_gen_doubao_tasks.py
"""
import io
import json
import os
import shutil
import sys

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _pack_for_doubao import TASKS, STYLE, BG, TAIL, BACK_TAIL  # noqa: E402
from _scene_layers import SCENES, ANCHORS, SILHOUETTE_ANCHOR  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "art")
STAGE = os.path.join(ART, "_webp_staging")
TASK_ROOT = os.path.join(ART, "豆包任务")
OUT_ROOT = os.path.join(ART, "out")

LAYERS = ["far", "mid", "near", "fg"]

ANCHOR_NAMES = {
    "A": "参照图_画风A_1990干旱土.jpg",
    "B": "参照图_画风B_2026冷蓝夜.jpg",
    "C": "参照图_画风C_1985暖春麦田.jpg",
}
SIL_NAME = "参照图_剪影人物.jpg"
REFDIR = os.path.join(ART, "出图参照图")

# 生成时收集的任务元信息，最后写成 handoff/出图任务清单.json（给 DS 用）
TASKMETA = []

import re


def parse_refs(spec):
    """从规格正文里把「图N：路径」抠出来；路径落在 art/out 下的算「依赖上一张」。"""
    refs = []
    for m in re.finditer(r"图(\d+)：([^\s（(]+)", spec):
        idx = int(m.group(1))
        p = m.group(2)
        kind = "depends" if os.path.normpath(p).lower().startswith(
            os.path.normpath(OUT_ROOT).lower()) else "file"
        refs.append({"index": idx, "path": p, "kind": kind})
    return refs
LAYER_CN = {"far": "远景层", "mid": "中景层", "near": "近景层", "fg": "前景层"}
LAYER_ROLE = {
    "far": "画面最远的一层，是整张场景图的底。全幅不透明，天空或地面要铺满整幅 1920×1080，"
           "不能留白、不能有纯色空边。视差系数最小（0.1–0.2）。",
    "mid": "场景空间的主体体量（房子、土坡、路、车、人群的轮廓）。"
           "透明底：画在纯色 #F2EFE6 上，四边各留 3% 空当，内容集中在画面中部，四周全是底色。",
    "near": "中景前面的遮挡物（桌角、台阶、树篱、车头、走廊的长椅）。"
            "透明底：画在纯色 #F2EFE6 上，四边各留 3% 空当，内容集中在画面中部。视差 0.7–1.0。",
    "fg": "压在画面最前面的一圈遮挡（门框、窗框、枝叶、墙体阴影），用来把画面框住。"
          "透明底：画在纯色 #F2EFE6 上，四边各留 3% 空当（像裱边一样留一线纸白），"
          "内容是一圈不规则的框，不要画满。视差最快（1.2–1.5），整体比远景层暗一到两档，边缘略虚。",
}

BG_STYLE = (
    "中国写意水墨场景画。宣纸底（能看见纸纹、轻微水渍和旧折痕），淡彩铺色，"
    "墨线勾勒轮廓，浓墨只留给人物剪影；远山用淡墨淡彩，近处用重墨。"
    "低饱和的传统色，整体降饱和，接近宣纸底色。"
    "不要写实光影，不要 3D 渲染，不要现代卡通粗描边，不要鲜艳饱和色，"
    "不要任何文字、标签、字母、数字、签名或印章。"
)

# --------------------------------------------------------------------------
# 立绘一轮（沿用 _pack_for_doubao 的 TASKS，参考图随任务携带）
# --------------------------------------------------------------------------
ROUND1_META = {
    "01": dict(role="shiyi_young", slot="front", refs=[(1, "shiyi/front")],
               note=["**本任务是整套世遗少年立绘（front / expr_2 / expr_3 / back）的身份基准。**",
                     "任务 02、03、04 的「图1」都指向本任务的产出，所以**必须先做 01**。",
                     "本图不满意就重出 01，02–04 不用跑。"]),
    "02": dict(role="shiyi_young", slot="expr_2", refs=[], new_front_ref=True,
               note=["**图1 = 任务 01 的产出**（`art/out/shiyi_young/front.png`），必须是同一张脸、同一套衣服。"]),
    "03": dict(role="shiyi_young", slot="expr_3", refs=[], new_front_ref=True,
               note=["**图1 = 任务 01 的产出**（`art/out/shiyi_young/front.png`），必须是同一张脸、同一套衣服。"]),
    "04": dict(role="shiyi_young", slot="back", refs=[(2, "shiyi/back")], new_front_ref=True,
               note=["**图1 = 任务 01 的产出**（`art/out/shiyi_young/front.png`），图2 = 成年版背面。",
                     "**本图是背面视角，看不到脸**，只能凭后脑乱发的形状、脖子歪斜方向对上图1。"]),
    "05": dict(role="shiyi", slot="back", refs=[(1, "shiyi/front")],
               note=["**背面视角，看不到脸。** 随身道具的正背两面要能对上。"]),
    "06": dict(role="shian", slot="back", refs=[(1, "shian/front")],
               note=["**背面视角，看不到脸。** 手里的木柄锄头、背面的衣服结构要和图1对上。"]),
    "07": dict(role="shian_child", slot="back", refs=[(1, "shian_child/front")],
               note=["**背面视角，看不到脸。** 破草帽提在手里，衣摆长到膝盖。"]),
    "08": dict(role="oldman", slot="back", refs=[(1, "oldman/front")],
               note=["**背面视角，看不到脸。** 木拐杖在左手，旱烟杆在右手。"]),
    "09": dict(role="grandma", slot="back", refs=[(1, "grandma/front")],
               note=["**背面视角，看不到脸。** 怀里抱着一叠刚洗好的衣服。"]),
    "10": dict(role="jiaman", slot="front", refs=[],
               note=["**本图是 19 岁家满的重出稿**（旧版近乎纯黑，与规范「冷灰＋浅蓝」不符）。",
                     "**本任务是 11 号任务之后所有家满图的风格基准，请一次把外形定死。**"]),
    "11": dict(role="jiaman_11", slot="front", refs=[],
               note=["**这是 11 岁的家满，和 19 岁的是同一个人，但只能画十一岁的他。**",
                     "不要参照 19 岁那张的比例：孩子头相对身体大一些，肩膀窄，脖子短，腮帮子是圆的。",
                     "**本图是 Ch.5 全章的叙述者立绘**，是本轮优先级最高的一张。"]),
}

ROUND1_CHECKS = {
    "01": ["服装款式、发型、体态与图1（成年版）完全一致，只是人更小",
           "正面半身，从头顶到胯下完整入画", "十指不灵活的样子能看出来"],
    "02": ["只有神情不同，服装/发型/体态与图1完全一致", "平静、木然、没有情绪；不要笑、不要皱眉"],
    "03": ["只有神情与姿态不同，服装/发型与图1完全一致", "狂乱是「自己也不知道在干什么的高兴」，不是愤怒"],
    "04": ["看不到脸；从头顶到鞋完整入画", "后脑乱发形状、脖子歪斜方向与图1一致"],
    "05": ["看不到脸；从头顶到鞋完整入画", "棉袄、裤子、光脚的背面与图1对得上"],
    "06": ["看不到脸；从头顶到鞋完整入画", "锄头、裤腿卷边、背面衣服结构对得上"],
    "07": ["看不到脸；从头顶到鞋完整入画", "过大的土黄色短褂、破草帽对得上"],
    "08": ["看不到脸；从头顶到鞋完整入画", "拐杖、旱烟杆、长对襟褂对得上"],
    "09": ["看不到脸；从头顶到鞋完整入画", "白围裙、抱着的衣服对得上"],
    "10": ["冷灰＋浅蓝，不是通体浓黑；浅蓝牛仔裤看得出是蓝",
           "浅米色帆布包是画面唯一的暖色块", "包带从右肩到左腰的斜线连续不断"],
    "11": ["是十一岁的骨架：头相对身体大、肩膀窄、脖子短、腮帮子是圆的",
           "冷灰＋浅蓝，不是通体浓黑", "包带从右肩到左腰的斜线连续不断"],
}

# --------------------------------------------------------------------------
# 立绘二轮：家满 19 岁 ＋ 11 岁，各补 expr_2 / expr_3 / back
# --------------------------------------------------------------------------
JIAMAN19_SETUP = (
    "角色设定：十九岁的男大学生，刚从城里开车回村。短黑发微乱，脸偏瘦，下颌线明显，脖子细，肩窄；"
    "穿深灰色连帽卫衣（帽子没戴，垂在颈后）、浅蓝色直筒牛仔裤、白色旧运动鞋；"
    "斜挎一只浅米色帆布包，包带从右肩斜到左腰，形成一道贯穿身体的斜线——"
    "这道斜线是他最重要的辨识点，必须清楚、连续、不能被手臂或衣褶截断。"
)
JIAMAN11_SETUP = (
    "角色设定：十一岁的男孩，城里长大，长得比同龄人白净一点。短黑发微乱，额前有一撮翘着；"
    "脸偏瘦但下颌线还没长开，腮帮子是圆的；脖子短，肩窄；"
    "穿深灰色连帽卫衣（帽子没戴，垂在颈后）、浅蓝色直筒牛仔裤、白色旧运动鞋；"
    "斜挎一只浅米色帆布包，包带从右肩斜到左腰，形成一道贯穿身体的斜线——"
    "这道斜线是他最重要的辨识点，必须清楚、连续、不能被手臂或衣褶截断。"
)
TONE_COLD = (
    "整体色调是冷灰加浅蓝，这是这一段最素净的一组：衣服是灰的，不是黑的；"
    "浅蓝牛仔裤要能看出是蓝，不要褪成灰；浅米色帆布包是画面上唯一的暖色块。不要通体浓黑，不要把衣服画成大片墨块。"
)

ROUND2 = [
    dict(no="01", role="jiaman_11", slot="expr_2", front="jiaman_11/front",
         title="家满（11 岁）· expr_2 · 震动",
         setup=JIAMAN11_SETUP,
         expr=("表情要求：震动——被眼前的什么东西定住了。眼睛睁大，瞳孔放大，嘴微微张开；"
               "肩膀缩起来，身体微微往后仰；两只手在身前半举着、手指收紧。"
               "不是害怕到哭，也不是大笑，是那种还没反应过来的一瞬。"),
         pose="构图为正面半身站姿，从头顶到胯下完整入画，身体正对镜头略微侧身。"),
    dict(no="02", role="jiaman_11", slot="expr_3", front="jiaman_11/front",
         title="家满（11 岁）· expr_3 · 哀伤",
         setup=JIAMAN11_SETUP,
         expr=("表情要求：哀伤——不是哭。头低着，眼睛往下看，眼皮沉；眉心收紧；嘴唇抿成一条线；"
               "肩膀塌下来，整个人比平时小一号。脸上没有眼泪，也没有笑容。"),
         pose="构图为正面半身站姿，从头顶到胯下完整入画，身体正对镜头略微侧身。"),
    dict(no="03", role="jiaman_11", slot="back", front="jiaman_11/front",
         title="家满（11 岁）· back · 背面全身",
         setup=JIAMAN11_SETUP,
         expr=("背面视角：看不到脸，只能看到后脑的短黑发、卫衣帽子垂在颈后的形状、"
               "肩窄的肩线，以及斜挎包带在背上形成的那道斜线。"),
         pose="构图为背面全身站姿，从头顶到鞋完整入画，双脚自然站立，双手自然垂在身侧。"),
    dict(no="04", role="jiaman", slot="expr_2", front="jiaman/front",
         title="家满（19 岁）· expr_2 · 震动",
         setup=JIAMAN19_SETUP,
         expr=("表情要求：震动——他看见了什么。眼睛睁大，瞳孔放大，嘴微微张开；"
               "肩膀缩起，下巴抬起一点；一只手扶着挎包带，另一只手僵在半空。"
               "不是害怕，是不敢信。"),
         pose="构图为正面半身站姿，从头顶到胯下完整入画，身体正对镜头略微侧身。"),
    dict(no="05", role="jiaman", slot="expr_3", front="jiaman/front",
         title="家满（19 岁）· expr_3 · 沉思",
         setup=JIAMAN19_SETUP,
         expr=("表情要求：沉思——他在决定说不说。头低着，视线落在手上；眉心收紧；"
               "嘴唇抿住；肩膀比平时沉一点。整张脸比默认帧安静，安静得有点硬。"),
         pose="构图为正面半身站姿，从头顶到胯下完整入画，身体正对镜头略微侧身。"),
    dict(no="06", role="jiaman", slot="back", front="jiaman/front",
         title="家满（19 岁）· back · 背面全身",
         setup=JIAMAN19_SETUP,
         expr=("背面视角：看不到脸，只能看到后脑的短黑发、卫衣帽子垂在颈后的形状、"
               "肩窄的肩线，以及斜挎包带在背上形成的那道从右肩到左腰的斜线。"),
         pose="构图为背面全身站姿，从头顶到鞋完整入画，双脚自然站立，双手自然垂在身侧。"),
]

# --------------------------------------------------------------------------
# 界面三图
# --------------------------------------------------------------------------
UI_TASKS = [
    dict(no="01", key="seal", name="印章", size="256×256（方图）",
         path=os.path.join(OUT_ROOT, "ui", "seal.png"),
         desc=("一枚朱红色的方形官印／闲章，印面朝上摆在纸面上。"
               "印是方的，四角略圆，边缘有做旧和残缺（掉角、磨损、印泥不匀）。"
               "印面本身是素的——**不要刻字、不要篆字、不要任何笔画**，只要一块厚重的朱红印面和一点印泥的浓淡。"
               "印泥颜色接近 #9e3b2e，是全作唯一的高饱和色。")),
    dict(no="02", key="bookClose", name="合上的旧册子", size="768×1024（3:4 竖幅）",
         path=os.path.join(OUT_ROOT, "ui", "book_close.png"),
         desc=("一本合上的线装旧册子，斜着摆在纸面上。"
               "封面是深褐偏灰的粗布面，边角磨白、有一道折痕；书脊用麻线缝着，线脚露出；"
               "书口泛黄，能看见一页页纸的层。厚度是一个巴掌厚，比 A5 略小。"
               "**封面不要写字、不要题签、不要标签。**")),
    dict(no="03", key="bookOpen", name="摊开的旧册子", size="768×1024（3:4 竖幅）",
         path=os.path.join(OUT_ROOT, "ui", "book_open.png"),
         desc=("一本摊开的线装旧册子，从上往下俯看，摊在纸面上。"
               "两页纸泛黄、有茶渍和折痕，中缝是麻线装订的线脚；纸面上有淡淡的墨迹，"
               "**墨迹要虚到看不出是什么字，绝对不能出现能辨认的文字或笔画**。"
               "书脊压在下面，两侧纸页微微翘起。")),
]

# --------------------------------------------------------------------------
# 工具
# --------------------------------------------------------------------------


def export_ref(role_slot, dst):
    role, slot = role_slot.split("/")
    src = os.path.join(STAGE, role, slot + ".webp")
    im = Image.open(src).convert("RGBA")
    bg = Image.new("RGBA", im.size, (242, 239, 230, 255))
    Image.alpha_composite(bg, im).convert("RGB").save(dst, "PNG")


def export_lib_front(role, dst):
    """三轮的身份基准图：直接取库里已入库的正面半身立绘，铺在宣纸底上给豆包看。"""
    src = os.path.join(ROOT, "public", "assets", "portraits", role, "front.webp")
    if not os.path.exists(src):
        return False
    im = Image.open(src).convert("RGBA")
    bg = Image.new("RGBA", im.size, (242, 239, 230, 255))
    Image.alpha_composite(bg, im).convert("RGB").save(dst, "PNG")
    return True


def write_task(folder, text, meta=None):
    """写两份文件：
      任务.txt   —— 带「你要做的事」的操作壳，给直接操作豆包的人看
      提示词.txt —— 纯规格正文（从参考图那节起），给 DS 直接转述给豆包
    另外把任务元信息收进 TASKMETA，最后汇总成机器可读清单。
    """
    head, sep, spec = text.partition("@@SPLIT@@")
    if sep:
        with io.open(os.path.join(folder, "提示词.txt"), "w",
                     encoding="utf-8", newline="\n") as f:
            f.write(head + spec.lstrip("\n"))
    with io.open(os.path.join(folder, "任务.txt"), "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace("@@SPLIT@@\n", ""))
    if meta:
        TASKMETA.append(meta)


def mark_done(folder, out_path):
    """产出文件已经在了 → 标成已完成，别让用户再投一遍豆包。"""
    if os.path.exists(out_path):
        with io.open(os.path.join(folder, "_已完成.txt"), "w",
                     encoding="utf-8", newline="\n") as f:
            f.write("这张已经出图并入库了，不用再投给豆包。\n"
                    "产出文件：%s\n" % out_path)
        return True
    return False


def head(title, total):
    return ("=" * 64 + "\n"
            "【豆包出图任务 %s / %s】%s\n" % (title, total, title) + "=" * 64 + "\n")


def steps_block(out_path, filename, fmt):
    return ("▍你要做的事（严格按顺序执行）\n"
            "\n"
            "  1) 读取本机参考图（见下面列出的路径），作为画面的身份／风格基准。\n"
            "     · 若你的环境读不到本机图片文件，请让用户把对应文件上传给你，再继续第 2 步。\n"
            "       不要跳过参考图。\n"
            "  2) 按下面「规格」部分的说明生成**一张**图。不要给多个方案、不要生成多张。\n"
            "  3) 把生成结果**保存成本地文件**：\n"
            "     路径：%s\n"
            "     文件名：%s\n"
            "     格式：%s\n"
            "  4) 完成后只回复一行：\n"
            "     `已保存：%s`\n"
            "     · 若你的环境不能写本地文件：把图作为附件返回，附件名必须是 %s。\n"
            "\n" % (out_path, filename, fmt, out_path, filename))


# --------------------------------------------------------------------------
# 立绘一轮
# --------------------------------------------------------------------------
def build_round1(t, meta, folder):
    role, slot = meta["role"], meta["slot"]
    out_path = os.path.join(OUT_ROOT, role, slot + ".png")
    L = [head("%s · %s" % (t["no"], t["name"]), 11), ""]
    L.append(steps_block(out_path, slot + ".png", "PNG，竖幅 3:4"))
    L.append("@@SPLIT@@\n")
    # 覆盖参考图说明
    L.append("  参考图：\n")
    for idx, rp in meta.get("refs", []):
        L.append("     图%d：%s\n" % (idx, os.path.join(folder, "参考图_图%d.png" % idx)))
    if meta.get("new_front_ref"):
        L.append("     图1：%s\n" % os.path.join(OUT_ROOT, "shiyi_young", "front.png"))
        L.append("          （= 任务 01 的产出。优先读这个路径；"
                 "若该文件不存在或读不到，改用同目录 参考图_图1.png）\n")
    L.append("\n")
    L.append("▍产出硬指标（会按这几条验收）\n\n")
    L.append("  · 竖幅 3:4，入库尺寸 1023 × 1376\n")
    L.append("  · 背景纯浅米白 #F2EFE6：无渐变、无纹理、无纸纹、无投影、无地面、无暗角\n")
    L.append("  · 脸部为墨色平涂，五官极简暗示，**无光影、无皮肤质感、不画写实五官**\n")
    L.append("  · 轮廓只用淡墨细线勾边，**不要粗黑描边、不要漫画描边**\n")
    L.append("  · 低饱和传统色（墨色、赭石、花青、藤黄），整体降饱和\n")
    L.append("  · 画面里**不能出现任何文字、标签、字母、数字、签名、印章**\n")
    L.append("  · 不要 3D 渲染，不要现代卡通\n\n")
    if meta.get("note"):
        L.append("▍本任务的特别说明\n\n")
        for n in meta["note"]:
            L.append("  · %s\n" % n)
        L.append("\n")
    L.append("▍出图提示词（原文照此执行）\n\n")
    for line in t["prompt"].split("\n"):
        L.append("  " + line + "\n")
    L.append("\n")
    L.append("▍生成后自检（不合格就重画，不要把不合格的交出来）\n\n")
    for c in ROUND1_CHECKS.get(t["no"], []):
        L.append("  [ ] %s\n" % c)
    L.append("  [ ] 背景是纯 #F2EFE6，没有渐变、投影、暗角\n")
    L.append("  [ ] 没有文字、水印、签名\n")
    return "".join(L)


# --------------------------------------------------------------------------
# 立绘二轮
# --------------------------------------------------------------------------
def build_round2(t):
    out_path = os.path.join(OUT_ROOT, t["role"], t["slot"] + ".png")
    char_name = "张家满（十一岁）" if t["role"] == "jiaman_11" else "张家满（十九岁）"
    L = [head("%s · %s" % (t["no"], t["title"]), 6), ""]
    L.append(steps_block(out_path, t["slot"] + ".png", "PNG，竖幅 3:4"))
    L.append("@@SPLIT@@\n")
    L.append("  参考图：\n")
    L.append("     图1：%s\n" % os.path.join(OUT_ROOT, t["front"].split("/")[0], t["front"].split("/")[1] + ".png"))
    L.append("          （= 立绘一轮里该角色 front 的产出。优先读这个路径；"
             "若该文件不存在或读不到，让用户上传立绘一轮对应任务里的参考图）\n")
    L.append("\n")
    L.append("▍本任务的特别说明\n\n")
    L.append("  · **图1 是同一张脸、同一套衣服的基准**，本图只能改表情／朝向，不能改外形。\n")
    L.append("  · 这一组是**重出稿**：旧版整体太黑太重，与规范的冷灰＋浅蓝不符，按下面的设定重画。\n\n")
    L.append("▍产出硬指标（会按这几条验收）\n\n")
    L.append("  · 竖幅 3:4，入库尺寸 1023 × 1376\n")
    L.append("  · 背景纯浅米白 #F2EFE6：无渐变、无纹理、无纸纹、无投影、无地面、无暗角\n")
    L.append("  · 脸部为墨色平涂，五官极简暗示，**无光影、无皮肤质感、不画写实五官**\n")
    L.append("  · 轮廓只用淡墨细线勾边，**不要粗黑描边、不要漫画描边**\n")
    L.append("  · 低饱和传统色，整体降饱和\n")
    L.append("  · 画面里**不能出现任何文字、标签、字母、数字、签名、印章**\n")
    L.append("  · 不要 3D 渲染，不要现代卡通\n\n")
    L.append("▍出图提示词（原文照此执行）\n\n")
    prompt = (
        "以图1为唯一身份基准，绘制角色「%s」的正式立绘。本图必须与图1保持完全一致的"
        "服装款式、发型、体态特征与水墨渲染风格，是同一个人、同一套衣服，%s\n\n"
        "%s\n\n%s\n\n%s\n\n%s\n\n%s\n\n%s\n\n%s"
        % (
            char_name,
            "只有表情／朝向不同。" if t["slot"] != "back" else "只有朝向不同。",
            t["setup"],
            TONE_COLD,
            t["expr"],
            t["pose"],
            STYLE,
            BG,
            TAIL,
        )
    )
    for line in prompt.split("\n"):
        L.append("  " + line + "\n")
    L.append("\n")
    L.append("▍生成后自检（不合格就重画）\n\n")
    L.append("  [ ] 与图1是同一个人：服装、发型、体态、挎包斜线完全一致\n")
    L.append("  [ ] 冷灰＋浅蓝，不是通体浓黑；浅米色帆布包是唯一暖色块\n")
    if t["slot"] == "back":
        L.append("  [ ] 背面视角，看不到脸；从头顶到鞋完整入画\n")
    else:
        L.append("  [ ] 正面半身，从头顶到胯下完整入画\n")
        L.append("  [ ] 只有表情不同，服装与身体姿态与图1一致\n")
    L.append("  [ ] 背景是纯 #F2EFE6，没有渐变、投影、暗角\n")
    L.append("  [ ] 没有文字、水印、签名\n")
    return "".join(L)


# --------------------------------------------------------------------------
# 背景四层
# --------------------------------------------------------------------------
def build_scene_task(seq, scene, layer, total):
    scene_dir = os.path.join(OUT_ROOT, "scenes", scene["id"])
    out_path = os.path.join(scene_dir, layer + ".png")
    anchor = os.path.join(REFDIR, ANCHOR_NAMES[scene["anchor"]])
    sil = os.path.join(REFDIR, SIL_NAME)
    has_fig = scene["figures"] != "无"

    L = [head("B%03d · %s · %s" % (seq, scene["id"], layer), 112), ""]
    L.append(steps_block(out_path, layer + ".png", "PNG，1920×1080（16:9 横幅）"))
    L.append("@@SPLIT@@\n")
    L.append("  参考图：\n")
    if layer == "far":
        L.append("     图1：%s\n" % anchor)
        L.append("          （画风与质感的基准：宣纸底、淡彩、墨线、浓墨剪影）\n")
        if has_fig:
            L.append("     图2：%s\n" % sil)
            L.append("          （背景里出现的人物怎么画：纯黑剪影，不画脸、不画细节）\n")
    else:
        L.append("     图1：%s\n" % anchor)
        L.append("          （画风与质感的基准）\n")
        prev = LAYERS[LAYERS.index(layer) - 1]
        L.append("     图2：%s\n" % os.path.join(scene_dir, prev + ".png"))
        L.append("          （= 本场景的%s，也就是刚做完的那一层。**必须和它颜色、明度、色温一致**，"
                 "像同一张画拆出来的）\n" % LAYER_CN[prev])
        if has_fig:
            L.append("     图3：%s\n" % sil)
            L.append("          （背景里出现的人物怎么画：纯黑剪影，不画脸、不画细节）\n")
    L.append("\n")
    L.append("▍这一层是什么\n\n")
    L.append("  · %s\n\n" % LAYER_ROLE[layer])
    L.append("▍本场景统一设定（四层都必须照这个来）\n\n")
    L.append("  · 场景：%s（%s 年，%s）\n" % (scene["name"], scene["era"], scene["chapter"]))
    L.append("  · 色板：%s\n" % scene["palette"])
    L.append("  · 光线：%s\n" % scene["light"])
    L.append("  · 人物：%s\n" % scene["figures"])
    L.append("  · 画风：%s\n\n" % BG_STYLE)
    L.append("▍本层要画什么（严格按这段画）\n\n")
    L.append("  %s\n\n" % scene[layer])
    if layer != "far":
        L.append("▍这一层的额外要求\n\n")
        L.append("  · 背景必须是一整片纯色 #F2EFE6，**不要渐变、不要天空色、不要纸纹**；抠图时会把底色去掉。\n")
        L.append("  · 四边各留 3% 空当，四周都是纯底色，这样才抠得干净。\n")
        L.append("  · 物体不要画到画布边缘，也不要被裁断。\n")
        if layer == "fg":
            L.append("  · 这一层是一圈不规则的框：上面一条、左右各一条、下边一条，中间是空的。\n")
            L.append("  · 整体压暗一档（比远景层暗），边缘略微虚化，像离镜头很近。\n")
        L.append("\n")
    L.append("▍生成后自检（不合格就重画）\n\n")
    L.append("  [ ] 尺寸是 16:9 横幅 1920×1080\n")
    if layer == "far":
        L.append("  [ ] 整幅铺满，没有白边、没有留空\n")
    else:
        L.append("  [ ] 背景是纯 #F2EFE6，四边留出空当，没有渐变和纹理\n")
        L.append("  [ ] 物体完整，没有被画布边缘切掉\n")
    L.append("  [ ] 纸底质感、墨线勾勒、低饱和传统色，没有写实光影\n")
    L.append("  [ ] 没有文字、标签、水印、签名、印章\n")
    if has_fig:
        L.append("  [ ] 人物是纯黑剪影，没有脸、没有细节\n")
    return "".join(L)


# --------------------------------------------------------------------------
# 界面三图
# --------------------------------------------------------------------------
def build_ui_task(t, total):
    L = [head("U%s · %s" % (t["no"], t["name"]), total), ""]
    L.append(steps_block(t["path"], os.path.basename(t["path"]),
                          "PNG，%s，**透明底**" % t["size"]))
    L.append("@@SPLIT@@\n")
    L.append("  参考图：无（本图不依赖参考图，纯文字设定）\n\n")
    L.append("▍产出硬指标\n\n")
    L.append("  · 尺寸 %s\n" % t["size"])
    L.append("  · **透明底**：物体之外完全透明，抠图时要去掉底色\n")
    L.append("  · 画风：%s\n" % BG_STYLE)
    L.append("  · 画面里**不能出现任何文字、标签、字母、数字、签名、印章**\n\n")
    L.append("▍出图提示词（原文照此执行）\n\n")
    for line in t["desc"].split("\n"):
        L.append("  " + line + "\n")
    L.append("\n")
    L.append("▍生成后自检（不合格就重画）\n\n")
    L.append("  [ ] 尺寸对，背景是纯 #F2EFE6（入库时抠掉）\n")
    L.append("  [ ] 边缘干净，没有渐变、没有投影、没有暗角\n")
    L.append("  [ ] 没有任何能辨认的文字\n")
    L.append("  [ ] 质感和场景图一致（宣纸底、淡彩、墨线）\n")
    return "".join(L)


# --------------------------------------------------------------------------
# --------------------------------------------------------------------------
# 立绘三轮（11-19）：旧规范稿重出
#
# 起因：库里 40 张立绘是分两批出的——16 张按 11-18 新规范（脸部墨色平涂＋五官极简暗示），
# 24 张是 11-12/11-16 的旧稿（五官偏写实）。
#
# 裁切线口径已定（《角色设计规范 v1》§2.3 + 2026-11-19 裁决）：
#   · front / expr_2 / expr_3 三张正面图 → 统一腰下一刀
#   · back → 背面全身，**不受腰下一刀约束**（库里 10 个角色本来就全是全身背面）
# 所以**背面图不在重出队列里**；真正要修的是正面三张里不齐的两张，外加一张表情画错的。
#
# 必做 3 张（硬伤）：
#   R3-01 世遗（成年）expr_3 —— 表情画错：规范是「狂乱、举臂甩袖」，旧稿画成咧嘴笑
#   R3-02 白华 front        —— 取景切在腰，expr_2/expr_3 触底；局部重裁会让脸大三成，只能重出
#   R3-03 世安（幼年）expr_2 —— 全身抱麦捆，与 front/expr_3 不齐；裁切会切掉麦捆
# 建议 9 张：同框时与新规范立绘割裂最刺眼的几张。
# --------------------------------------------------------------------------
ROUND3 = [
    dict(no="01", role="shiyi", slot="expr_3", prio="必做", kind="表情",
         why="**表情画错了**：规范要求「狂乱、两条手臂高高扬起、衣袖甩开」，"
             "旧稿画成了咧嘴笑、双手垂在身前。这一张是 Ch.3 结尾与 Ch.4 开场共用的关键帧。"),
    dict(no="02", role="baihua", slot="front", prio="必做", kind="构图",
         why="**取景不齐**：`front` 切在腰（内容占画幅 83%），而 `expr_2`/`expr_3` 触到画幅下沿，"
             "同框会一高一矮。局部重裁会让白华的脸比 expr 大三成，反而更糟，只能重出。"),
    dict(no="03", role="shian_child", slot="expr_2", prio="必做", kind="构图",
         why="**取景不齐**：这一张是全身抱麦捆，而 `front`/`expr_3` 是半身。"
             "裁切会切掉麦捆，只能重出成半身（怀里那捆麦子要留着）。"),
    dict(no="04", role="shiping", slot="front", prio="建议", kind="风格",
         why="世平在 Ch.6 与家满（19 岁，新规范）同框，旧稿浓眉大眼写实脸，割裂最刺眼。"),
    dict(no="05", role="shiping", slot="expr_2", prio="建议", kind="风格",
         why="同上。手里那瓶酒是世平的辨识点，别丢。"),
    dict(no="06", role="shiping", slot="expr_3", prio="建议", kind="风格",
         why="同上。"),
    dict(no="07", role="shiyi", slot="front", prio="建议", kind="风格",
         why="成年世遗与少年世遗（新规范）在 Ch.3 末尾／Ch.4 同框，旧稿卡通大白眼，割裂。"),
    dict(no="08", role="shiyi", slot="expr_2", prio="建议", kind="风格",
         why="同上。这一张的「木然、眼睛空着没有焦点」是全篇最关键的一帧，"
             "更要用平涂留白的脸，不能画成写实的瞪眼。"),
    dict(no="09", role="shian_child", slot="front", prio="建议", kind="风格",
         why="幼年世安与少年世遗（新规范）同框，旧稿卡通大白眼。"),
    dict(no="10", role="shian_child", slot="expr_3", prio="建议", kind="风格",
         why="同上。这一张是「受惊、眼睛睁大、两手举到胸前」。"),
    dict(no="11", role="baihua", slot="expr_2", prio="建议", kind="风格",
         why="白华 `front` 要重出，这两张 `expr` 一起换掉才齐。"),
    dict(no="12", role="baihua", slot="expr_3", prio="建议", kind="风格",
         why="同上。"),
]

# 其余 12 张旧稿（未排任务，需要时再补）：
#   少年世安 front/expr_2/expr_3、养父 front/expr_2/expr_3、姥姥 front/expr_2/expr_3、
#   家满(19) back、白华 back、世平 back —— 这三张背面构图合规（背面全身），
#   只是渲染风格还是旧的；背面看不见脸，割裂最轻。

# 三轮用的规范措辞（与 11-18 立绘二轮同一套，是豆包实测能出平涂脸的口径）
R3_STYLE = (
    "水墨剪影加淡彩边缘的中国写意人物立绘。衣料褶皱只用淡墨线条暗示，不刻画细节纹理；"
    "逆光时人物轮廓边缘微微发亮。低饱和的中国传统色（墨色、赭石、花青、藤黄），"
    "整体降饱和，接近宣纸背景。不要现代卡通粗描边，不要 3D 渲染，不要鲜艳饱和色，"
    "不要任何文字、标签、字母、数字、签名或印章。"
)
R3_FACE = (
    "**脸部要求（这一轮的重点）**：脸部是深色平涂，五官极简暗示——"
    "只用一两处极淡的留白点出眼和嘴的位置，不要画出完整的眼睛、鼻子、嘴巴，"
    "不要写实的面部结构，不要皮肤质感，不要光影。"
)
R3_LINE = (
    "**描边要求**：轮廓只用淡墨细线勾边，不要粗黑描边、不要漫画描边。"
)
R3_BG = (
    "背景为纯净的浅米白色（#F2EFE6），没有渐变、没有纹理、没有纸纹、没有投影、没有地面、没有暗角，"
    "人物轮廓边缘清晰干净，便于后续抠图。"
)
R3_TAIL = "竖幅 3:4 构图，单人居中。"
R3_CUT = (
    "**裁切要求**：正面半身，从头顶到胯下完整入画——头顶留白 4–12%，下摆在胯下截断。"
    "不要画全身，不要露出脚和鞋。"
)
R3_BACK_CUT = (
    "**裁切要求**：背面**全身**站姿，从头顶到鞋完整入画，脚下留白——"
    "这是背面视角的正常画法（按《角色设计规范 v1》§2.0 的交付表，`back` 是背面全身，"
    "**不受正面图的「腰下一刀」约束**）。不要裁到腰。"
)
R3_BACK_POSE = (
    "本图是背面视角，看不到脸，只呈现背影。双脚自然站立，双手自然垂在身侧，"
    "能清楚看出肩背的轮廓、衣服背面的结构、头发后脑的形状，以及随身道具在背后的样子。"
)

REQ_FILES = ["_req_portrait_front.json", "_req_portrait_expr_2.json",
             "_req_portrait_expr_3.json", "_req_portrait_back.json"]


def _src_prompt(role, slot):
    """从原始出图请求里取回这个角色这张图的提示词（身份设定与表情定义都在里面）。"""
    key = "portrait-%s-%s" % (role, slot)
    for fn in REQ_FILES:
        p = os.path.join(ART, fn)
        if not os.path.exists(p):
            continue
        with io.open(p, encoding="utf-8") as f:
            d = json.load(f)
        for r in d.get("requests", []):
            if r.get("output_file") == key:
                return r.get("prompt", "")
    return None


def build_round3(t, folder):
    role, slot = t["role"], t["slot"]
    out_path = os.path.join(OUT_ROOT, "r3", role, slot + ".png")
    L = [head("%s · %s（%s·%s）" % (t["no"], "%s %s" % (role, slot), t["prio"], t["kind"]),
              len(ROUND3)), ""]
    L.append(steps_block(out_path, slot + ".png", "PNG，竖幅 3:4"))
    L.append("@@SPLIT@@\n")
    L.append("  参考图：\n")
    L.append("     图1：%s\n" % os.path.join(folder, "参考图_图1.png"))
    L.append("          （= 该角色已入库的正面半身立绘，是同一个人、同一套衣服的身份基准。\n")
    L.append("           若读不到本机文件，请让用户把这张图上传给你再继续。）\n")
    L.append("\n")
    L.append("▍本任务为什么存在\n\n")
    L.append("  · %s\n" % t["why"])
    L.append("  · **这是一张「重出稿」**：库里现在这张是 11-12/11-16 的旧稿，"
             "要么构图不对，要么表情不对，要么渲染风格与新规范不齐。\n\n")

    src = _src_prompt(role, slot)
    if not src:
        L.append("▍出图提示词\n\n  （原始提示词缺失，请联系设计侧）\n\n")
        return "".join(L)

    parts = [x.strip() for x in src.split("\n\n")]
    ident = parts[0]              # 身份基准 ＋ 角色设定
    pose = parts[1] if len(parts) > 1 else ""
    # 旧稿把「全身」写进了构图，三轮一律改成半身
    ident = ident.replace("正式背面全身立绘", "正式背面半身立绘")
    ident = ident.replace("正式半身立绘", "正式半身立绘")

    L.append("▍出图提示词（原文照此执行）\n\n")
    body = [ident, ""]
    if slot == "back":
        body.append(R3_BACK_POSE)
        body.append(R3_BACK_CUT)
    else:
        body.append(pose)
        body.append(R3_CUT)
        if role == "shiyi" and slot == "expr_3":
            body.append("**表情必须是「狂乱」**：两条手臂高高扬起、衣袖甩开，"
                        "像自己也不知道在干什么的高兴——**不是愤怒，也不是咧嘴笑**。")
        if role == "shiyi" and slot == "expr_2":
            body.append("**表情必须是「木然」**：眼睛空着、没有焦点，嘴角平着不动，"
                        "脸上没有情绪——**不要睁大眼睛，不要笑**。")
    body.append("")
    if slot == "back":
        body.append("**头部画法要求**：背面看不到脸。后脑的头发形状、脖子的歪斜方向、"
                    "后颈的轮廓必须与图1对得上；头发用淡墨线条暗示，不用大块死黑。")
    else:
        body.append(R3_FACE)
    body.append(R3_LINE)
    body.append("")
    body.append(R3_STYLE)
    body.append("")
    body.append(R3_BG)
    body.append("")
    body.append(R3_TAIL)
    for line in "\n\n".join(body).split("\n"):
        L.append("  " + line + "\n")
    L.append("\n")

    L.append("▍生成后自检（不合格就重画，不要把不合格的交出来）\n\n")
    L.append("  [ ] **头顶到胯下**，不露脚、不露鞋（背面同理）\n")
    L.append("  [ ] 脸部是深色平涂，五官只用极淡留白暗示，看不到完整的眼睛鼻子嘴巴\n")
    L.append("  [ ] 轮廓是淡墨细线，没有粗黑描边、没有漫画描边\n")
    L.append("  [ ] 与图1是同一个人：服装款式、颜色、发型、体态、随身道具都对得上\n")
    if slot == "back":
        L.append("  [ ] 看不到脸；从头顶到胯下完整入画\n")
        L.append("  [ ] 随身道具的正背两面能对上（锄头／草帽／拐杖／旱烟杆／围裙与那叠衣服）\n")
    else:
        L.append("  [ ] 正面半身，从头顶到胯下完整入画\n")
        L.append("  [ ] 只有表情／姿态不同，服装与身体姿态与图1一致\n")
    L.append("  [ ] 背景是纯 #F2EFE6，没有渐变、投影、暗角\n")
    L.append("  [ ] 没有文字、水印、签名\n")
    return "".join(L)


README = """================================================================
【使用说明】豆包出图任务 · 共 5 组 · 按顺序投喂
================================================================

▍你只需要做一件事：把「任务.txt」按编号丢给豆包，一个一个来。
  每个任务文件夹里的「参考图_图N.png」是需要随任务一起给的图；
  背景任务用的画风锚在 art/出图参照图/ 目录下（豆包读不到本机路径时，把那几个 jpg 一起拖给它）。

▍**如果是由 DS 代跑**：完整执行说明在 `handoff/DS-出图执行说明.md`，
  机器可读总账在 `handoff/出图任务清单.json`。DS 读那两份就够，不必读这里的。

▍五个组，按这个顺序：

  【立绘一轮】01…11   —— 已有 {{R1}} 完成
      依赖：01 → 02 / 03 / 04（01 是世遗少年整套的身份基准）
      已完成的文件夹里有「_已完成.txt」标记，**跳过它们**。

  【立绘二轮】01…06   —— 家满 19 岁与 11 岁的 expr_2 / expr_3 / back（已有 {{R2}} 完成）
      依赖：立绘一轮的 10 号（19 岁 front）、11 号（11 岁 front）先做完。

  【立绘三轮】01…15   —— 旧规范稿重出（已有 {{R3}} 完成）
      01–05 是**必做**：5 张背面原来画成了全身，违反「腰下一刀」，同框会一高一矮；
                      06 是**必做**：世遗 expr_3 表情画错了（该狂乱举臂，旧稿在咧嘴笑）。
      07–15 是**建议**：这几张与新规范立绘同框时割裂最刺眼。
      三轮每张都自带该角色已入库的正面半身作身份基准，互不依赖，随时可做。

  【背景】001…112     —— 28 个场景 × far / mid / near / fg（已有 {{BG}} 完成）
      依赖：同一个场景的 far → mid → near → fg 必须按顺序做。
      后一层用前一层当图1，是为了保证四层像同一张画。
      编号是按场景排的：B001–B004 是 s01 的四层，B005–B008 是 s02 的四层，依此类推。
      **建议一个场景一次投四份，做完一个场景再看。**

  【界面】01…03       —— 印章、合上的旧册子、摊开的旧册子（已有 {{UI}} 完成）
      互不依赖，随时做。

▍豆包把图存到（目录已经建好了）：
  立绘：art/out/<角色>/<槽位>.png      例：art/out/jiaman_11/front.png
  背景：art/out/scenes/<场景id>/<层>.png   例：art/out/scenes/s15_midautumn_yard/far.png
  界面：art/out/ui/<名字>.png           例：art/out/ui/seal.png

▍全部出完之后，在项目里跑：
  python tools/_ingest_doubao_out.py
  它会抠掉底色、把背景层转成 1920×1080 WebP 带 alpha、立绘转成 1023×1376 WebP 带 alpha，
  全部写进 public/assets/。旧文件会自动备份到 art/_backup/。
  这一步由设计侧执行，你不用管。

▍别把本说明文件（_使用说明.txt）丢给豆包。
"""


def main():
    if os.path.exists(TASK_ROOT):
        shutil.rmtree(TASK_ROOT)
    os.makedirs(TASK_ROOT)

    # --- 参照图集中目录：DS 只需要认这一个地方 ---
    os.makedirs(REFDIR, exist_ok=True)
    for key, fname in ANCHOR_NAMES.items():
        shutil.copy2(os.path.join(ART, ANCHORS[key]), os.path.join(REFDIR, fname))
    shutil.copy2(os.path.join(ART, SILHOUETTE_ANCHOR), os.path.join(REFDIR, SIL_NAME))

    with io.open(os.path.join(TASK_ROOT, "_使用说明.txt"), "w",
                 encoding="utf-8", newline="\n") as f:
        f.write(README)  # 占位版，最后会用实际完成情况覆盖

    # --- 立绘一轮 ---
    d1 = os.path.join(TASK_ROOT, "立绘一轮")
    os.makedirs(d1)
    done = 0
    for t in TASKS:
        meta = ROUND1_META[t["no"]]
        folder = os.path.join(d1, "%s_%s" % (t["no"], t["name"]))
        os.makedirs(folder)
        for idx, rp in meta.get("refs", []):
            export_ref(rp, os.path.join(folder, "参考图_图%d.png" % idx))
        if meta.get("new_front_ref"):
            export_ref("shiyi_young/front", os.path.join(folder, "参考图_图1.png"))
        out_path = os.path.join(OUT_ROOT, meta["role"], meta["slot"] + ".png")
        write_task(folder, build_round1(t, meta, folder),
                   dict(id="R1-%s" % t["no"], group="立绘一轮", title=t["name"],
                        folder=folder, output=out_path,
                        size="1023×1376", fmt="PNG",
                        deps=["R1-01"] if meta.get("new_front_ref") else []))
        os.makedirs(os.path.join(OUT_ROOT, meta["role"]), exist_ok=True)
        if mark_done(folder, out_path):
            done += 1
    r1_done = done

    # --- 立绘二轮 ---
    d2 = os.path.join(TASK_ROOT, "立绘二轮")
    os.makedirs(d2)
    done = 0
    for t in ROUND2:
        folder = os.path.join(d2, "%s_%s_%s" % (t["no"], t["role"], t["slot"]))
        os.makedirs(folder)
        out_path = os.path.join(OUT_ROOT, t["role"], t["slot"] + ".png")
        dep = "R1-11" if t["role"] == "jiaman_11" else "R1-10"
        write_task(folder, build_round2(t),
                   dict(id="R2-%s" % t["no"], group="立绘二轮", title=t["title"],
                        folder=folder, output=out_path,
                        size="1023×1376", fmt="PNG", deps=[dep]))
        os.makedirs(os.path.join(OUT_ROOT, t["role"]), exist_ok=True)
        if mark_done(folder, out_path):
            done += 1
    r2_done = done

    # --- 立绘三轮（旧规范稿重出）---
    d3 = os.path.join(TASK_ROOT, "立绘三轮")
    os.makedirs(d3)
    done = 0
    for t in ROUND3:
        folder = os.path.join(d3, "%s_%s_%s" % (t["no"], t["role"], t["slot"]))
        os.makedirs(folder)
        if not export_lib_front(t["role"], os.path.join(folder, "参考图_图1.png")):
            print("  ! %s %s 没有库里 front，跳过" % (t["role"], t["slot"]))
            shutil.rmtree(folder)
            continue
        out_path = os.path.join(OUT_ROOT, "r3", t["role"], t["slot"] + ".png")
        write_task(folder, build_round3(t, folder),
                   dict(id="R3-%s" % t["no"], group="立绘三轮",
                        title="%s %s（%s·%s）" % (t["role"], t["slot"], t["prio"], t["kind"]),
                        prio=t["prio"], folder=folder, output=out_path,
                        size="1023×1376", fmt="PNG", deps=[]))
        os.makedirs(os.path.join(OUT_ROOT, "r3", t["role"]), exist_ok=True)
        if mark_done(folder, out_path):
            done += 1
    r3_done = done

    # --- 背景 ---
    db = os.path.join(TASK_ROOT, "背景")
    os.makedirs(db)
    seq = 0
    done = 0
    for scene in SCENES:
        for layer in LAYERS:
            seq += 1
            folder = os.path.join(db, "B%03d_%s_%s" % (seq, scene["id"], layer))
            os.makedirs(folder)
            out_path = os.path.join(OUT_ROOT, "scenes", scene["id"], layer + ".png")
            dep = ("B%03d" % (seq - 1)) if layer != "far" else []
            write_task(folder, build_scene_task(seq, scene, layer, seq),
                       dict(id="B%03d" % seq, group="背景",
                            title="%s · %s" % (scene["id"], layer),
                            folder=folder, output=out_path,
                            size="1920×1080", fmt="PNG",
                            deps=[dep] if dep else [],
                            scene=scene["id"], layer=layer))
            if mark_done(folder, out_path):
                done += 1
        os.makedirs(os.path.join(OUT_ROOT, "scenes", scene["id"]), exist_ok=True)
    bg_done = done

    # --- 界面 ---
    du = os.path.join(TASK_ROOT, "界面")
    os.makedirs(du)
    done = 0
    for t in UI_TASKS:
        folder = os.path.join(du, "%s_%s" % (t["no"], t["name"]))
        os.makedirs(folder)
        write_task(folder, build_ui_task(t, len(UI_TASKS)),
                   dict(id="U-%s" % t["no"], group="界面", title=t["name"],
                        folder=folder, output=t["path"],
                        size=t["size"], fmt="PNG", deps=[]))
        os.makedirs(os.path.join(OUT_ROOT, "ui"), exist_ok=True)
        if mark_done(folder, t["path"]):
            done += 1
    ui_done = done

    # 使用说明里的完成情况要写实，所以最后再写
    readme = README.replace("{{R1}}", "%d / %d" % (r1_done, len(TASKS))) \
        .replace("{{R2}}", "%d / %d" % (r2_done, len(ROUND2))) \
        .replace("{{R3}}", "%d / %d" % (r3_done, len(ROUND3))) \
        .replace("{{BG}}", "%d / %d" % (bg_done, seq)) \
        .replace("{{UI}}", "%d / %d" % (ui_done, len(UI_TASKS)))
    with io.open(os.path.join(TASK_ROOT, "_使用说明.txt"), "w",
                 encoding="utf-8", newline="\n") as f:
        f.write(readme)

    # --- 机器可读清单：交给 DS 的那份「总账」 ---
    for m in TASKMETA:
        spec_path = os.path.join(m["folder"], "提示词.txt")
        m["promptFile"] = os.path.relpath(spec_path, ROOT).replace("\\", "/")
        m["dir"] = os.path.relpath(m["folder"], ROOT).replace("\\", "/")
        m["output"] = os.path.relpath(m["output"], ROOT).replace("\\", "/")
        m["status"] = "已完成" if os.path.exists(m["output"]) else "待出"
        spec = ""
        if os.path.exists(spec_path):
            with io.open(spec_path, encoding="utf-8") as f:
                spec = f.read()
        m["refs"] = parse_refs(spec)
        m["refFiles"] = [r["path"] for r in m["refs"] if r["kind"] == "file"]
        m["dependsOn"] = [r["path"] for r in m["refs"] if r["kind"] == "depends"]

    manifest = {
        "_comment": "出图任务清单 · 2026-11-19。给 DS 用：按 deps 顺序，把 promptFile 的正文投给豆包，"
                    "把图存到 output 指定的路径，然后跑 tools/_ingest_doubao_out.py 入库。"
                    "refs[].kind=file 的是要一起上传给豆包的参照图；kind=depends 的是上一张的产出，"
                    "由 deps 字段保证先后顺序。",
        "refDir": os.path.relpath(REFDIR, ROOT).replace("\\", "/"),
        "outputRoot": os.path.relpath(OUT_ROOT, ROOT).replace("\\", "/"),
        "ingestCommand": "python tools/_ingest_doubao_out.py",
        "tasks": TASKMETA,
    }
    man_path = os.path.join(ROOT, "handoff", "出图任务清单.json")
    with io.open(man_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(manifest, ensure_ascii=False, indent=2))
        f.write("\n")
    print("写出清单：%s（%d 条）" % (os.path.relpath(man_path, ROOT), len(TASKMETA)))

    print("立绘一轮 %d 份（已出 %d） / 立绘二轮 %d 份（已出 %d） / 立绘三轮 %d 份（已出 %d） / 背景 %d 份（已出 %d） / 界面 %d 份（已出 %d）" % (
        len(TASKS), r1_done, len(ROUND2), r2_done, len(ROUND3), r3_done,
        seq, bg_done, len(UI_TASKS), ui_done))
    print("任务根目录：%s" % os.path.relpath(TASK_ROOT, ROOT))
    print("收图根目录：%s" % os.path.relpath(OUT_ROOT, ROOT))


if __name__ == "__main__":
    main()
