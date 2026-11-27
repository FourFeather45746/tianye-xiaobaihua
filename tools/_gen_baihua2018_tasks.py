#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""T12 · 白华 2018 立绘出图任务包。

为什么要单独出一版：现有 `baihua` 立绘的角色设定是「**三十岁上下**的女性，杨家的二姐」，
那是给 1990 章画的。2018 年她四十六岁，用那张就等于"三十几岁的人演四十六岁"。

**ch05 里白华是家满的母亲**，全章只在三处出画（中秋院子、楼梯间），是玩家在
2018 年唯一见到的她的脸 —— 所以这张脸必须对得起那个年纪。

出图分两步（`deps` 链）：
    R4-01  四格设定稿（温和 / 克制 / 惊 / 背面）→ art/out/baihua_2018/_设定稿.png
    R4-02  front   ← 设定稿第 1 格
    R4-03  expr_2  ← 设定稿第 2 格（克制 / firm）
    R4-04  expr_3  ← 设定稿第 3 格（惊 / shock）
    R4-05  back    ← 设定稿第 4 格

为什么要先出设定稿：4 张立绘如果各自分别生成，豆包会画出 4 个不同的人。
先钉一张「同一个人、同一身衣服、4 个姿态」的稿子，后面 4 张各取一格，
脸和衣服才对得上。`_设定稿.png` 不在入库器的四个槽位里，入库时会被自动忽略。

用法：
    python tools/_gen_baihua2018_tasks.py          # 生成任务包 + 登记进总清单
"""
from __future__ import annotations

import json
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GROUP = "立绘四轮"
TASK_ROOT = os.path.join(ROOT, "art", "豆包任务", GROUP)
OUT_DIR = os.path.join(ROOT, "art", "out", "baihua_2018")
STAGE = os.path.join(ROOT, "art", "豆包任务", GROUP)

# 现有白华立绘（1990 那版）当身份 / 画风基准
IDENTITY_REF = os.path.join(ROOT, "art", "豆包任务", "立绘三轮", "02_baihua_front", "参考图_图1.png")
SHEET_OUT = os.path.join(OUT_DIR, "_设定稿.png")

# ---------------------------------------------------------------- 共同设定

CHARACTER = """角色设定：四十六岁的中国北方女性，杨家的二姐，2018 年的样子。
她不是1990年那个三十岁上下的年轻女人了——是同一个人的十六年之后。

- 头发：剪短到耳下，用一枚黑色发夹随便夹在脑后，有碎发垂在耳边。鬓角有几根白的。**不是长发披肩**。
- 脸：法令纹和眼尾纹都明显了，颧骨比年轻时候突出。**但按本作规范：脸是深色平涂，五官只用一两处极淡的留白暗示**，不要画出完整的眼睛、鼻子、嘴巴，不要写实的面部结构，不要皮肤质感。
- 体态：不再是清瘦挺直。肩略塌，背微驼，站着重心偏在一条腿上。手粗了，指节大。
- 服装：洗得发白的灰蓝色棉质开衫，里面是素色圆领衫，深灰色长裤，平底布鞋。**没有军绿色的帆布书袋**——那是一九九〇年学生的行头。
- 随身：左手腕上一只旧电子表，右手边常常搭着一块抹布。
- 气质：一个在城里操持家务的中年女人。疲惫，但**不狼狈、不憔悴到失真**——她此刻还不知道几个小时以后的事。"""

STYLE = """**水墨剪影加淡彩边缘的中国写意人物立绘。** 衣料褶皱只用淡墨线条暗示，不刻画细节纹理。逆光时人物轮廓边缘微微发亮。低饱和的中国传统色（墨色、赭石、花青、藤黄），整体降饱和，接近宣纸背景。**不要现代卡通粗描边，不要 3D 渲染，不要鲜艳饱和色，不要任何文字、标签、字母、数字、签名或印章。**

**描边要求**：轮廓只用淡墨细线勾边，不要粗黑描边、不要漫画描边。

背景为纯净的浅米白色（#F2EFE6），没有渐变、没有纹理、没有纸纹、没有投影、没有地面、没有暗角，人物轮廓边缘清晰干净，便于后续抠图。

竖幅 3:4 构图，单人居中。"""

CROP = """**裁切要求**：正面半身，从头顶到胯下完整入画——头顶留白 4–12%，下沿在胯下截断。**不要画全身，不要露出脚和鞋。**"""

HEAD = """================================================================
【豆包出图任务 {no} · {title}】{no} · {title}
================================================================
▍你要做的事（严格按顺序执行）

  1) {read_ref}
  2) 按下面「规格」部分的说明生成**{one_or_more}**。不要给多个方案、不要生成多张。
  3) 把生成结果**保存成本地文件**：
     路径：{out_path}
     文件名：{out_file}
     格式：PNG{size_note}
  4) 完成后只回复一行：
     `已保存：{out_path}`
     · 若你的环境不能写本地文件：把图作为附件返回，附件名必须是 {out_file}。

{ref_block}
▍本任务为什么存在

  · **现有那张白华立绘是「三十岁上下」**：那是给 1990 章画的（1990 年她十八岁）。
    2018 年她四十六岁，沿用那张就是"三十几岁的人演四十六岁"，年龄骗不了人。
  · 白华在 ch05 是**家满的母亲**，全章只在三处出画 —— 中秋院子、楼梯间。
    玩家在 2018 年唯一见到的她的脸就是这张，必须经得起看。
  · **ch05 不显名**：她的名牌写「母亲」。所以这张脸在游戏里是"家满的母亲"，
    不是"白华"。四十多岁的脸，和 1990 年那个不出画的少女，读者对不上号。

▍出图提示词（原文照此执行）

{body}
▍生成后自检（不合格就重画，不要把不合格的交出来）

{checks}"""


def read_ref_block(ref_path: str, note: str) -> str:
    return (
        "  参考图：\n"
        "     图1：%s\n"
        "          （%s\n"
        "           若读不到本机文件，请让用户把这张图上传给你再继续。）" % (ref_path, note)
    )


def read_ref_instruction(ref_path: str) -> str:
    return (
        "读取本机参考图（见下面列出的路径），作为画面的身份／风格基准。\n"
        "     · 若你的环境读不到本机图片文件，请让用户把对应文件上传给你，再继续第 2 步。\n"
        "       不要跳过参考图。"
    )


# ---------------------------------------------------------------- 任务表

SHEET_BODY = """画一张「白华 2018」的四格**角色表情设定稿**：一张图里横向并列四个半身像，间距均匀，背景全部是纯 #F2EFE6，无缝、无分隔线、无格子框、无任何文字标注。

四个半身像**必须是同一个人、同一身衣服、同一发型**，只有姿态和表情不同：

  第 1 格 · 正面 · 表情「温和」：像是在低头叠衣服时抬头看孩子，唇边有一点弧度，眼神是软的。
  第 2 格 · 正面 · 表情「克制」：嘴唇平平的，眼神不躲也不迎，不生气也不亲昵。
  第 3 格 · 正面 · 表情「惊」：眼睛睁大一些，**但脸没有变形**，不要写实的惊恐、不要张嘴。
  第 4 格 · 背面 · 背对镜头：肩线微塌，能看见开衫后背的缝线与下摆的褶皱。

%s

%s

%s

**每一格都是正面半身、从头顶到胯下**，四格取景高度必须一致（否则后面出单张立绘时会一高一矮）。
不要画全身、不要露脚、不要露鞋。

%s
%s""" % (
    CHARACTER,
    STYLE,
    CROP,
    """**背景**：纯 #F2EFE6，无渐变、无纹理、无纸纹、无投影、无地面、无暗角。""",
    """**不要**任何文字、格线标注、序号、箭头、水印、签名。""",
)

SLOTS = [
    {
        "no": "R4-02",
        "folder": "02_baihua_2018_front",
        "slot": "front",
        "title": "baihua_2018 front（必做·基准）",
        "sheet_cell": "第 1 格",
        "expr": "温和：像是在低头叠衣服时抬头看孩子，唇边有一点弧度，眼神是软的。",
        "note": "这一格是后面三格的表情基准，也是记忆册档案页显示的那张脸。",
    },
    {
        "no": "R4-03",
        "folder": "03_baihua_2018_expr_2",
        "slot": "expr_2",
        "title": "baihua_2018 expr_2（必做·克制）",
        "sheet_cell": "第 2 格",
        "expr": "克制：嘴唇平平的，眼神不躲也不迎。不生气，也不亲昵，不责怪。",
        "note": "这张是 ch05 里她对那个一身酒气的哥哥说话时的表情——不责怪也不亲昵，全靠这半张脸撑着。",
    },
    {
        "no": "R4-04",
        "folder": "04_baihua_2018_expr_3",
        "slot": "expr_3",
        "title": "baihua_2018 expr_3（必做·惊）",
        "sheet_cell": "第 3 格",
        "expr": "惊：眼睛睁大一些，但脸没有变形，嘴唇闭着。不要写实的惊恐，不要张嘴，不要扭曲。",
        "note": "这是看见对向车灯的那一屏。惊要克制——本作不写实、不夸张。",
    },
    {
        "no": "R4-05",
        "folder": "05_baihua_2018_back",
        "slot": "back",
        "title": "baihua_2018 back（必做·背面）",
        "sheet_cell": "第 4 格",
        "expr": "背面：背对镜头，肩线微塌，能看见开衫后背的缝线与下摆的褶皱。后脑的黑色发夹看得见。",
        "note": "背面。库存里 5 张背面图待补，这张是白华 2018 的背面。",
    },
]

SLOT_BODY = """参考图1是「白华 2018」的四格表情设定稿，绘制其中**{cell}**的正式半身立绘。

本图必须与参考图1保持完全一致：**服装的款式与颜色、发型、年龄、体型、随身道具、衣料纹理的画法，人物是同一个人**。

{character}

**本图取设定稿的{cell}**：构图为{pose}，表情是「{expr}」。

{crop}

**脸部要求（这一轮的重点）**：脸部是深色平涂，五官极简暗示——只用一两处极淡的留白点出眼和嘴的位置，不要画出完整的眼睛、鼻子、嘴巴，不要写实的面部结构，不要皮肤质感，不要光影。

**描边要求**：轮廓只用淡墨细线勾边，不要粗黑描边、不要漫画描边。

{style}

**背景**：纯 #F2EFE6，没有渐变、没有纹理、没有纸纹、没有投影、没有地面、没有暗角。

竖幅 3:4 构图，单人居中。"""

SLOT_CHECKS = """  [ ] **头顶到胯下**，不露脚、不露鞋（背面同理）
  [ ] 脸是深色平涂，五官只用极淡留白暗示，看不到完整的眼睛鼻子嘴巴
  [ ] 轮廓是淡墨细线，没有粗黑描边、没有漫画描边
  [ ] 与参考图1是同一个人：服装款式、颜色、发型、年龄、体态都对得上
  [ ] **看得出来是四十多岁**——法令纹、眼尾纹、鬓角的白发、肩略驼；不是年轻版
  [ ] **没有**军绿色帆布书袋（那是一九九〇年学生的行头）
  [ ] 只有表情／姿态不同，服装与身体姿态与设定稿一致
  [ ] 背景是纯 #F2EFE6，没有渐变、投影、暗角
  [ ] 没有文字、水印、签名"""

SHEET_CHECKS = """  [ ] 四格里是**同一个人**：服装、发型、年龄、体态完全一致
  [ ] **看得出来是四十多岁**：法令纹、眼尾纹、鬓角白发、肩略驼；不是年轻版
  [ ] **没有**军绿色帆布书袋（那是一九九〇年学生的行头）
  [ ] 四格都是头顶到胯下的半身，**取景高度一致**（不露脚、不露鞋）
  [ ] 第 4 格是背面：肩线微塌，后脑能看见黑色发夹
  [ ] 脸是深色平涂，五官只用极淡留白暗示
  [ ] 轮廓是淡墨细线，没有粗黑描边、没有漫画描边
  [ ] 背景是纯 #F2EFE6，没有渐变、投影、暗角
  [ ] **没有**任何文字、格线标注、序号、水印、签名"""


def build_sheet_task() -> dict:
    out_file = "_设定稿.png"
    body = HEAD.format(
        no="R4-01",
        title="白华 2018 四格表情设定稿（必做·基准）",
        read_ref=read_ref_instruction(IDENTITY_REF),
        one_or_more="**一张四格设定稿**",
        out_path=SHEET_OUT,
        out_file=out_file,
        size_note="，1023×1376",
        ref_block=read_ref_block(
            IDENTITY_REF,
            "= 白华 1990 那版立绘的正面图，是**同一个人**的身份基准：脸型、发型走向、"
            "水墨剪影加淡彩边缘的画法、低饱和传统色。\n"
            "           注意：图1是**二十几岁**的她，本图要画的是**十六年后的她**——"
            "身份要接得上，年龄要改掉。",
        ),
        body=SHEET_BODY,
        checks=SHEET_CHECKS,
    )
    return {
        "id": "R4-01",
        "group": GROUP,
        "title": "白华 2018 四格表情设定稿（必做·基准）",
        "prio": "必做",
        "folder": os.path.join(STAGE, "01_baihua_2018_设定稿"),
        "output": "art/out/baihua_2018/_设定稿.png",
        "size": "1023×1376",
        "fmt": "PNG",
        "deps": [],
        "promptFile": "art/豆包任务/立绘四轮/01_baihua_2018_设定稿/提示词.txt",
        "dir": "art/豆包任务/立绘四轮/01_baihua_2018_设定稿",
        "status": "待出",
        "refs": [{"index": 1, "path": IDENTITY_REF, "kind": "file"}],
        "refFiles": [IDENTITY_REF],
        "dependsOn": [],
        "_body": body,
    }


def build_slot_task(slot: dict) -> dict:
    folder = os.path.join(STAGE, slot["folder"])
    out_file = slot["slot"] + ".png"
    out_path = os.path.join(OUT_DIR, out_file)
    pose = "背面像，背对镜头" if slot["slot"] == "back" else "正面半身像"
    body = HEAD.format(
        no=slot["no"],
        title=slot["title"],
        read_ref=read_ref_instruction(SHEET_OUT),
        one_or_more="**一张图**",
        out_path=out_path,
        out_file=out_file,
        size_note="，1023×1376",
        ref_block=read_ref_block(
            SHEET_OUT,
            "= 白华 2018 的四格表情设定稿（由 R4-01 产出）。\n"
            "           本图取其中的**%s**。四格是同一个人、同一身衣服，不要另画一个。" % slot["sheet_cell"],
        ),
        body=SLOT_BODY.format(
            cell=slot["sheet_cell"],
            pose=pose,
            expr=slot["expr"],
            character=CHARACTER,
            crop=CROP,
            style=STYLE,
        ),
        checks=SLOT_CHECKS,
    )
    return {
        "id": slot["no"],
        "group": GROUP,
        "title": slot["title"],
        "prio": "必做",
        "folder": folder,
        "output": "art/out/baihua_2018/" + out_file,
        "size": "1023×1376",
        "fmt": "PNG",
        "deps": ["R4-01"],
        "promptFile": "art/豆包任务/立绘四轮/%s/提示词.txt" % slot["folder"],
        "dir": "art/豆包任务/立绘四轮/" + slot["folder"],
        "status": "待出",
        "refs": [{"index": 1, "path": SHEET_OUT, "kind": "depends"}],
        "refFiles": [],
        "dependsOn": [SHEET_OUT],
        "_body": body,
    }


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    tasks = [build_sheet_task()] + [build_slot_task(s) for s in SLOTS]

    for task in tasks:
        folder = task["folder"]
        os.makedirs(folder, exist_ok=True)
        body = task.pop("_body")
        for name in ("提示词.txt", "任务.txt"):
            with open(os.path.join(folder, name), "w", encoding="utf-8", newline="\n") as fh:
                fh.write(body)
        # 身份基准参考图拷进任务 00 的目录（豆包要能直接读到）
        if task["id"] == "R4-01":
            shutil.copy2(IDENTITY_REF, os.path.join(folder, "参考图_图1.png"))
        print("✓ %s  %s" % (task["id"], task["title"]))

    # 登记进总清单
    manifest_path = os.path.join(ROOT, "handoff", "出图任务清单.json")
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    existing = {t["id"] for t in manifest["tasks"]}
    added = 0
    for task in tasks:
        if task["id"] in existing:
            continue
        manifest["tasks"].append(task)
        added += 1
    with open(manifest_path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    print("→ 总清单登记 %d 条（现共 %d 条）" % (added, len(manifest["tasks"])))
    print("→ 产出落点：art/out/baihua_2018/（front / expr_2 / expr_3 / back + _设定稿.png）")


if __name__ == "__main__":
    main()
