# -*- coding: utf-8 -*-
"""重新生成各章「人读版主稿」的 nodes 数组，保证与 data/script/nodes/*.json 完全一致。

只替换 nodes，保留原有的 _comment/_status/_voice/_facts/_note 等头部字段，
并把 _comment 里的日期/说明同步为最新一次修正。

同时生成各章的人读版 .md（可选，配额/标题/配套文档按章配置）。
第三章的 .md 产物保持与 2026-11-16 版本逐字节一致（新增字段只在节点实际带值时才渲染）。
"""
import io
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ---------------------------------------------------------------- 人读版 .md 的章配置
# scenes: [(scene_id, 场景中文名), ...]
# speaker_cn: speaker id → 中文名（留空则原样输出 id，与第三章旧产物一致）
CHAPTERS = {
    "ch03": {
        "src": "data/script/nodes/ch03_yi.json",
        "out_md": "handoff/第三章主稿_68节点.md",
        "title": "第三章「遗」定稿正文 · 68 节点",
        "blurb": "> 1969—1989。空堂屋、三只鸡、六个蛋、一本撕破的书、一根没人接的烟杆。",
        "where": "data/script/nodes/ch03_yi.json ｜ **配额**：70 = 本文件 68 + 决策节点 2",
        "with": "《语感基准 v1》《第三章施工图 · 遗》《华北平原农事基准 v1》§11",
        "scenes": [
            ("s07_old_mans_hall", "村北老头的堂屋"),
            ("s08_egg_road", "大集卖蛋的小路"),
            ("s09_shiyi_field", "世遗的两亩地"),
        ],
        "decisions": ["B05", "B06"],
        "decision_title": "## 决策节点 B05 / B06（原文在 data/script/decision-nodes.json，未改一字）",
        "speaker_cn": {},
    },
    "ch04": {
        "src": "data/script/nodes/ch04_zui.json",
        "out_md": "handoff/第四章主稿_93节点.md",
        "title": "第四章「罪」定稿正文 · 93 节点",
        "blurb": "> 1990 年二月末。玉米茬、一只手电、一块石头的棱、一只鞋、两个字：没人。",
        "where": "data/script/nodes/ch04_zui.json ｜ **配额**：96 = 本文件 93 + 决策节点 3",
        "with": "《语感基准 v1》《第四章施工图 · 罪》《华北平原农事基准 v1》§12",
        "scenes": [
            ("s10_spring_ridge_night", "春夜的麦地（世遗视角）"),
            ("s11_fist_stone", "那一拳（世遗视角）"),
            ("s12_night_road", "夜路（世平视角）"),
            ("s13_highschool_gate", "县高中门口（白华视角）"),
            ("s14_shiping_hall_night", "回程与堂屋（世平视角）"),
        ],
        "decisions": ["B07", "B08", "B09"],
        "decision_title": "## 决策节点 B07 / B08 / B09（原文在 data/script/decision-nodes.json，未改一字）",
        "speaker_cn": {
            "shiyi": "世遗",
            "shiping": "世平",
            "baihua": "白华",
        },
    },
}

# ---------------------------------------------------------------- 人读版 .json 副本任务
JOBS = [
    {
        "out": "handoff/序章主稿_18节点.json",
        "src": "data/script/nodes/ch00_prologue.json",
        "comment": "序章「空屋」· 2026 · 家满 定稿正文 · 18 节点 · 2026-11-15（农事口径校正版 · 相片五口校正版）。"
                   "内容与 data/script/nodes/ch00_prologue.json 完全一致（人读版多一个外层壳）。"
                   "B03/B04 两个决策节点在 data/script/decision-nodes.json，未复制到这里。",
    },
    {
        "out": "handoff/第一章主稿_60节点.json",
        "src": "data/script/nodes/ch01_huan.json",
        "comment": "第一章「欢」定稿正文 · 60 节点 · 2026-11-15（相片五口校正版）。"
                   "内容与 data/script/nodes/ch01_huan.json 完全一致（人读版多一个外层壳）。"
                   "B01/B02 两个决策节点在 data/script/decision-nodes.json，未复制到这里。",
    },
    {
        "out": "handoff/第二章主稿_53节点.json",
        "src": "data/script/nodes/ch02_mo.json",
        "comment": "第二章「默」· 1990 · 少年世安 定稿正文 · 53 节点 · 2026-11-15（农事口径校正版 · 旱年物资校正版）。"
                   "内容与 data/script/nodes/ch02_mo.json 完全一致（人读版多一个外层壳）。"
                   "B03/B04 两个决策节点在 data/script/decision-nodes.json，未复制到这里。",
    },
    {
        "out": "handoff/第三章主稿_68节点.json",
        "src": "data/script/nodes/ch03_yi.json",
        "comment": "第三章「遗」· 1969—1989 · 世遗 定稿正文 · 68 节点 · 2026-11-16。"
                   "内容与 data/script/nodes/ch03_yi.json 完全一致（人读版多一个外层壳）。"
                   "B05/B06 两个决策节点在 data/script/decision-nodes.json，未复制到这里。"
                   "口径依 handoff/华北平原农事基准_v1.md §11（1969—1989 的华北口径）。",
    },
    {
        "out": "handoff/第四章主稿_93节点.json",
        "src": "data/script/nodes/ch04_zui.json",
        "comment": "第四章「罪」· 1990 年二月末 · 世遗→世平→白华 双视角 定稿正文 · 93 节点 · 2026-11-16。"
                   "内容与 data/script/nodes/ch04_zui.json 完全一致（人读版多一个外层壳）。"
                   "B07/B08/B09 三个决策节点在 data/script/decision-nodes.json，未复制到这里。"
                   "口径依 handoff/华北平原农事基准_v1.md §12（1990 年初春的华北口径）。"
                   "敏感红线：施暴全程只给影/声/剪影/留白，四种手段以外一律不写。",
    },
]


def render_md(chapter: str, nodes: list, decisions: list) -> str:
    """把章节节点渲染成人读版 .md（与 第三章主稿_68节点.md 同格式）。"""
    cfg = CHAPTERS[chapter]
    title = cfg["title"]
    out = [
        "# %s" % title,
        "",
        "**发件人**：主策划 / 编剧 ｜ **日期**：2026-11-16 ｜ **状态**：定稿",
        "**落盘位置**：%s" % cfg["where"],
        "**配套**：%s" % cfg["with"],
        "",
        cfg["blurb"],
        "",
        "---",
        "",
    ]
    for scene_id, scene_cn in cfg["scenes"]:
        out += ["## 场景 · %s %s" % (scene_id, scene_cn), ""]
        for n in [x for x in nodes if x["scene"] == scene_id]:
            out += ["### %s" % n["id"], ""]
            out += list(n["lines"]) + [""]
            if n.get("grants"):
                out += ["*物证：%s*" % "、".join(n["grants"]), ""]
            if n.get("variants"):
                for mark, byv in n["variants"].items():
                    for value, vlines in byv.items():
                        out += ["*变体 %s=%s*" % (mark, value), ""]
                        out += list(vlines) + [""]
            if n.get("type") == "chapterEnd":
                out += ["*章末*", ""]
            elif n.get("speaker"):
                tail = "　|　mood: %s" % n["mood"] if n.get("mood") else ""
                name = cfg["speaker_cn"].get(n["speaker"], n["speaker"])
                who = "%s %s" % (name, n["speaker"]) if name != n["speaker"] else n["speaker"]
                out += ["*说话：%s%s　|　next → %s*" % (who, tail, n.get("next", "")), ""]
            else:
                out += ["*镜头　|　next → %s*" % n.get("next", ""), ""]
    out += ["---", "", cfg["decision_title"], ""]
    for d in decisions:
        out += ["### %s · %s" % (d["id"], d.get("prompt", "")), ""]
        out += list(d.get("lines", [])) + [""]
        for c in d.get("choices", []):
            out += ["- %s　→　%s　（%s）" % (c["text"], c["next"],
                                            json.dumps(c.get("set", {}), ensure_ascii=False)), ""]
        out += ["*计时：%s*" % json.dumps(d.get("timed", {}), ensure_ascii=False), ""]
    return "\n".join(out).rstrip() + "\n"


def main():
    for job in JOBS:
        src_path = os.path.join(ROOT, job["src"])
        out_path = os.path.join(ROOT, job["out"])
        with io.open(src_path, encoding="utf-8") as f:
            nodes = json.load(f)
        if os.path.exists(out_path):
            with io.open(out_path, encoding="utf-8") as f:
                obj = json.load(f)
        else:
            obj = {}  # 第一次生成：没有旧壳，_comment 下面写
        obj["_comment"] = job["comment"]
        obj["nodes"] = nodes
        with io.open(out_path, "w", encoding="utf-8", newline="") as f:
            json.dump(obj, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print("[OK] %s  ←  %s（%d 节点）" % (job["out"], job["src"], len(nodes)))

    # 各章的人读版 .md
    with io.open(os.path.join(ROOT, "data/script/decision-nodes.json"), encoding="utf-8") as f:
        all_decisions = json.load(f)["nodes"]
    for chapter, cfg in CHAPTERS.items():
        with io.open(os.path.join(ROOT, cfg["src"]), encoding="utf-8") as f:
            nodes = json.load(f)
        decisions = [d for d in all_decisions if d["id"] in cfg["decisions"]]
        md = render_md(chapter, nodes, decisions)
        md_path = os.path.join(ROOT, cfg["out_md"])
        with io.open(md_path, "w", encoding="utf-8", newline="") as f:
            f.write(md)
        print("[OK] %s（%d 节点 + %d 决策）" % (cfg["out_md"], len(nodes), len(decisions)))


if __name__ == "__main__":
    main()
