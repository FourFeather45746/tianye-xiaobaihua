# -*- coding: utf-8 -*-
"""由 tools/_scene_layers.py 生成《背景层分工表》（人读版 md + 机器可读 json）。

用法：python tools/_gen_scene_plan_doc.py
产出：handoff/背景层分工表.md ／ handoff/背景层分工表.json
"""
import io
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _scene_layers import SCENES, ANCHORS, SILHOUETTE_ANCHOR  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_MD = os.path.join(ROOT, "handoff", "背景层分工表.md")
OUT_JSON = os.path.join(ROOT, "handoff", "背景层分工表.json")

LAYERS = ["far", "mid", "near", "fg"]
LAYER_CN = {"far": "远景层 far", "mid": "中景层 mid", "near": "近景层 near", "fg": "前景层 fg"}

HEAD = """# 背景层分工表 · 28 场景 × 4 层

**发件人**：主策划 / 美术 ｜ **日期**：2026-11-18（**11-19 按 Ch.6 定稿正文修订 6 处**）｜ **状态**：**定稿，已拆成 112 份豆包任务**
**机器可读版**：`handoff/背景层分工表.json` ｜ **任务文件**：`art/豆包任务/背景/B001…B112`
**落盘目标**：`public/assets/scenes/<场景id>_<层>.webp`（1920×1080，WebP q82）
**配套**：《角色设计规范 v1》§3、《华北平原农事基准 v1》、`data/manifest.json` 的 `scenes`

> **修订记录（2026-11-19 · 对齐 Ch.6「梦」定稿正文）**：Ch.6 正文落盘后，按剧本回改了六个场景，避免美术画的东西和正文对不上——
> ① **s21／s22 的光**：原写「梦里没有光／全是洗过的白」，与正文的**手电光圈**冲突（原著明写「打着手电」，Ch.4 也用手电推进那一夜）→ 改为「全场唯一的光是手电的光圈，圈外全黑」；
> ② **s20**：补进正文里的**麦地、土坡、坡下那间屋与门缝的光**，以及墙后蹲着的小孩剪影；
> ③ **s23**：相框从「墙上钉着的旧照片」改为**炕桌上的旧相框**、酒瓶从「桌上」改为**床底下**；
> ④ **s26**：「电线杆上晾的**玉米**」改为**晾着的衣服**——玉米棒子是秋天的东西（基准 §2 硬结论），2026 年春不该有；
> ⑤ **s19**：与正文一致，补上**桌上的旧册子**（序章同一间屋、同一张桌角）。
>
> 修订落在 `tools/_scene_layers.py`（唯一真源），改完重跑 `tools/_gen_scene_plan_doc.py` 与 `tools/_gen_doubao_tasks.py` 即可同步到 md／json 与 112 份豆包任务。

---

## 0. 这一层体系是什么

每个场景拆成四张 1920×1080 的图，叠起来做视差：

| 层 | key | 视差系数 | 透明度 | 画什么 |
|---|---|---|---|---|
| 远景 | `sNN_far` | 0.1–0.2 | **不透明**，铺满全幅 | 天、地平线、远山、远树——整张图的底 |
| 中景 | `sNN_mid` | 0.3–0.5 | 透明 | 场景空间的主体体量：房、土坡、路、车 |
| 近景 | `sNN_near` | 0.7–1.0 | 透明 | 中景前面的遮挡物：桌角、台阶、树篱、走廊长椅 |
| 前景 | `sNN_fg` | 1.2–1.5 | 透明 | 压在最前面的一圈遮挡：门框、窗框、枝叶、墙体阴影 |

**两条硬规则**

1. **far 必须是不透明的全幅底**：天空或地面要铺满 1920×1080，不能留白、不能有纯色空边。后面三层叠在它上面。
2. **mid / near / fg 一律画在纯色底 #F2EFE6 上，四边各留 3% 空当**：四周是纯底色、中间是物体。入库时把底色抠掉留下透明通道，运行时叠在 far 之上。

**为什么留 3% 空当**：抠图是从画布四角向内填色，四角连着的地方都会被抠掉。物体贴着边就会被啃一口。留一线纸白，像裱边。

**fg 的特例**：它本来就是"画面四周的一圈框"，所以不贴边、四边留一线纸白，运行时由代码把这一圈放大到出血。

---

## 1. 画风锚（三张参考图，背景任务里是固定的「图1」）

| 锚 | 文件 | 用在 | 特征 |
|---|---|---|---|
| A | `art/scene-1990-mo-drought.jpg` | 1969–1990 的白天场景（s04–s06、s08、s09）与两个梦境场景（s21、s22） | 宣纸底、淡彩干土、墨线勾勒、浓墨剪影人物 |
| B | `art/scene-2026-dream-village.jpg` | 所有夜戏（s07、s10–s14、s16–s20、s23） | 冷蓝夜色、手电光柱在雾里散开 |
| C | `art/scene-1985-huan-field.jpg` | 其余白天的场景（s01–s03、s15、s24–s28） | 暖春麦田、白花、淡蓝天空 |

**剪影人物锚**：`art/style-anchor-silhouettes.jpg`——需要背景里出现人物剪影的场景，作为「图3」附上（纯黑剪影、不画脸、不画细节）。

---

## 2. 逐场景分工表

"""


def main():
    doc = {
        "_comment": "背景层分工表 · 28 场景 × far/mid/near/fg · 2026-11-18 定稿。"
                    "字段 far/mid/near/fg 是各层要画的内容。"
                    "锚：A=scene-1990-mo-drought.jpg，B=scene-2026-dream-village.jpg，"
                    "C=scene-1985-huan-field.jpg；剪影锚=style-anchor-silhouettes.jpg。",
        "layerRules": {
            "far": "不透明，铺满 1920×1080，视差 0.1–0.2",
            "mid": "透明底，纯 #F2EFE6 底上画，四边留 3% 空当，视差 0.3–0.5",
            "near": "透明底，纯 #F2EFE6 底上画，四边留 3% 空当，视差 0.7–1.0",
            "fg": "透明底，纯 #F2EFE6 底上画，四边留 3% 空当（一圈框），视差 1.2–1.5，压暗一档",
        },
        "anchors": ANCHORS,
        "silhouetteAnchor": SILHOUETTE_ANCHOR,
        "scenes": [],
    }

    L = [HEAD]
    seq = 0
    for sc in SCENES:
        doc["scenes"].append(sc)
        no = sc["id"][:3]
        L.append("## %s · %s（%s）\n" % (sc["id"], sc["name"], sc["chapter"]))
        L.append("| 项 | 内容 |\n|---|---|")
        L.append("| 年代 / 色板 | %s 年 · %s |\n" % (sc["era"], sc["palette"]))
        L.append("| 光线 | %s |\n" % sc["light"])
        L.append("| 背景人物 | %s |\n" % sc["figures"])
        L.append("| 画风锚 | %s（%s） |\n" % (sc["anchor"], ANCHORS[sc["anchor"]]))
        L.append("\n")
        for layer in LAYERS:
            seq += 1
            L.append("- **%s**（B%03d）：%s\n" % (LAYER_CN[layer], seq, sc[layer]))
        L.append("\n---\n\n")

    # 编号总表
    L.append("## 3. 编号总表（投喂顺序）\n\n")
    L.append("| 编号 | 场景 | 层 | 依赖 |\n|---|---|---|---|\n")
    seq = 0
    for sc in SCENES:
        for i, layer in enumerate(LAYERS):
            seq += 1
            dep = "—" if layer == "far" else "B%03d" % (seq - 1)
            L.append("| B%03d | %s | %s | %s |\n" % (seq, sc["id"], layer, dep))
    L.append("\n> **一个场景的四层必须连着做完**：后一层用前一层当图1，是为了保证四层像同一张画拆出来的。\n")

    with io.open(OUT_MD, "w", encoding="utf-8", newline="\n") as f:
        f.write("".join(L))
    with io.open(OUT_JSON, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(doc, ensure_ascii=False, indent=2))
        f.write("\n")

    print("写出：%s" % OUT_MD)
    print("写出：%s" % OUT_JSON)
    print("场景 %d 个 / 图层 %d 张" % (len(SCENES), seq))


if __name__ == "__main__":
    main()
