# -*- coding: utf-8 -*-
"""把 2026-11-19 的 Ch.6 口径修订同步到 handoff/背景层分工表.json（与 .md 保持一致）。

用法：python tools/_sync_backdrop_table_ch06.py
"""
import io
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "handoff/背景层分工表.json")

PATCH = {
    "s19_empty_house_night": {
        "near": "门缝那道细光、台阶上的落叶、门环；门框里能看见的桌角，和桌角上那本牛皮纸封皮的册子",
    },
    "s20_village_entrance": {
        "figures": "村口一个提着灯的影子，很远；土坡后头一个满身尘土的小孩的剪影（不给脸，只给轮廓）",
        "far": "村口的老树、远处的屋顶、一条通向村里的路；路两边矮矮的一片麦地",
        "mid": "村口的石牌和水泥电线杆、路上的白；一道土坡的轮廓",
        "near": "路边的野草、一堆土、一根歪着的木桩；坡下那间屋的木门，门缝里一点光",
        "fg": "老树的枝叶从画面上方压下来；墙头，蹲着的人只看得到一条边",
    },
    "s21_dream_ridge": {
        "light": "全场唯一的光是那支手电的光圈——照到哪儿哪儿才有东西，圈外全黑（承 Ch.4 §12.2）",
        "figures": "一个满身尘土的小孩的剪影，走在他前面半步（不给脸，只给轮廓）；两个模糊到认不出的人形轮廓，不给脸、不给身体细节",
        "mid": "一道土坡的轮廓线、坡上稀稀落落的草；坡下那间屋的墙与门",
        "near": "坡上的土块、一小撮草、一只小孩的脚印；一支手电的光柱斜着扫过来",
    },
    "s22_dream_blood": {
        "light": "手电滚到地上，光歪着，照出一小块地；圈外全黑",
        "far": "几乎全黑，只在下方有一道极淡的地平线",
        "mid": "地面、滚落到一边的手电；光圈只照亮一小块",
        "near": "被照亮的那一小块地，一片深色，看不出多大一片；几道很淡的墨痕，像被水化开过",
        "fg": "黑。四周全是黑，画面像一张被水洇过的纸",
    },
    "s23_uncle_old_house": {
        "mid": "屋里的空架子、炕、炕桌上那只旧相框、墙上一个空的钉子",
        "near": "床底下一排空酒瓶、一只空碗、一叠旧衣服",
    },
    "s26_village": {
        "near": "电线杆上晾着的衣服、一辆靠墙的自行车、地上的水渍",
    },
}


def main():
    with io.open(PATH, encoding="utf-8") as f:
        data = json.load(f)

    hit = set()
    for sc in data["scenes"]:
        patch = PATCH.get(sc["id"])
        if not patch:
            continue
        hit.add(sc["id"])
        for k, v in patch.items():
            old = sc.get(k)
            sc[k] = v
            print("%-24s %-8s %s" % (sc["id"], k, "（已改）" if old != v else "（无变化）"))

    missing = set(PATCH) - hit
    if missing:
        print("!! 没找到场景：%s" % "、".join(sorted(missing)))
        return 1

    data["_comment"] = (
        data.get("_comment", "")
        + " ｜ 2026-11-19：按 Ch.6「梦」定稿正文（data/script/nodes/ch06_meng.json）修订 6 个场景的口径"
        "（s19 旧册子 / s20 麦地·土坡·屋门 / s21·s22 手电光圈 / s23 炕桌相框·床底酒瓶 / s26 晾衣服不晾玉米）。"
    )

    with io.open(PATH, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=2))
        f.write("\n")
    print("写出：%s" % PATH)
    return 0


if __name__ == "__main__":
    sys.exit(main())
