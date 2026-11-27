#!/usr/bin/env python3
"""
语感基准 v1 · 自检脚本

用法：
    python tools/_check_voice.py data/script/nodes/ch01_huan.json
    python tools/_check_voice.py data/script/nodes/*.json --strict

检查项（对应 handoff/语感基准_v1.md §6）：
  1. 禁用词清单（§2 红线 1）
  2. 行数与字数（§2 红线 2）
  3. 单行 ≤ 40 字
  4. variants 三分支完整性（§4）
  5. memory 节点必须有 timed
  6. --strict：章节节点数必须等于配额

退出码：0 = 通过；1 = 有问题
"""
import io
import json
import os
import re
import sys

# §2 红线 1：禁用词
BAN_WORDS = [
    "快乐", "悲伤", "怀念", "温暖", "寂寞", "幸福", "伤心", "难过", "痛苦",
    "感动", "温馨", "凄凉", "哀伤", "欣慰", "失落", "绝望", "希望", "害怕",
    "恐惧", "愤怒", "委屈", "孤独", "忧伤", "喜欢", "讨厌", "难受", "舒服",
    "难受", "开心", "伤心", "痛苦", "美丽", "漂亮", "可爱", "讨厌",
]

# §2 红线 2：字数预算（与 tools/validate.ts 的 LINE_BUDGET 保持一致）
BUDGET = {
    "memory": (2, 60),
    "line": (4, 120),
    "narrative": (4, 120),
    "cg": (4, 120),
    "chapterEnd": (4, 120),
}

# 设计基线 §3.2 配额
QUOTA = {
    "prologue": 18, "ch01": 62, "ch02": 55, "ch03": 70,
    "ch04": 96, "ch05": 58, "ch06": 84, "ch07": 34,
    # 结局章（2026-11-21 随 T9-2 启用）：ending_entry 1 + ending_router 1
    # + E1 12 + E2 11 + E3 12 + E4 14 + E5 12 + ending_final 1 = 64
    "ending": 64,
}

# data/script/decision-nodes.json 里已冻结的决策节点
DECISION_IDS = {
    "B01", "B02", "B03", "B04", "B05", "B06", "B07",
    "B08", "B09", "B10", "B11", "B12", "B13", "B14",
}

# 情感标记取值域（与 data/script/decision-nodes.json 的 memoryMarks 一致）
# 直接读契约文件，不再在脚本里抄一份——抄的那份已经和契约漂过一次（M12）。
MEMORY_MARKS = {
    "M01": ["pole", "cough", "steps"],
    "M02": ["baihua", "shian", "self"],
    "M03": ["pole", "breath", "water"],
    "M04": ["bottle", "cough", "silence"],
    "M05": ["mother", "father", "none"],
    "M06": ["shout", "laugh", "silence"],
    "M08": ["blood", "breath", "torch"],
    "M09": ["self", "sister"],
    "M10": ["truth", "joke", "silence"],
    "M11": ["hand", "lamp", "year"],
    "M12": ["door", "sleeve", "air"],
    # M13 / M14：随 Ch.7 启用（B13 三分支 / B14 三分支）
    "M13": ["keep", "sell", "idle"],
    "M14": ["say", "write", "silent"],
    # M15–M19：随 T9-1 / T9-2 启用（结局演出的 5 组文案变体）
    "M15": ["keep", "sell", "idle"],
    "M16": ["planted", "notPlanted"],
    "M17": ["together", "alone"],
    "M18": ["light", "stone", "hand"],
    "M19": ["say", "write", "silent"],
}


def load_marks_from_contract(root: str) -> dict:
    """以 decision-nodes.json 的 memoryMarks 为准，读不到就退回脚本内置的那份。"""
    path = os.path.join(root, "data", "script", "decision-nodes.json")
    try:
        with io.open(path, encoding="utf-8") as fh:
            marks = json.load(fh).get("memoryMarks") or {}
        if marks:
            return {k: list(v) for k, v in marks.items()}
    except Exception:
        pass
    return MEMORY_MARKS


def cjk_len(text: str) -> int:
    """去掉空白后的字符数（与 validate.ts 的 countChars 口径一致）。"""
    return len(re.sub(r"\s", "", text))


def check_node(node: dict, errors: list, warns: list, source: str, marks_domain: dict) -> None:
    nid = node.get("id", "<无 id>")
    ntype = node.get("type", "line")

    def err(msg: str) -> None:
        errors.append(f"[{source}] {nid} · {msg}")

    def warn(msg: str) -> None:
        warns.append(f"[{source}] {nid} · {msg}")

    lines = node.get("lines") or []
    max_lines, max_chars = BUDGET.get(ntype, (4, 120))

    # 1. 禁用词
    for i, line in enumerate(lines):
        for w in BAN_WORDS:
            if w in line:
                err(f"lines[{i}] 含禁用词「{w}」：{line}")

    # 2. 行数与字数
    if len(lines) > max_lines:
        err(f"{ntype} 节点最多 {max_lines} 行，当前 {len(lines)} 行")
    total = sum(cjk_len(l) for l in lines)
    if total > max_chars:
        err(f"{ntype} 节点最多 {max_chars} 字，当前 {total} 字")

    # 3. 单行 ≤ 40 字
    for i, line in enumerate(lines):
        if cjk_len(line) > 40:
            err(f"lines[{i}] 单行 {cjk_len(line)} 字，超过 40：{line}")

    # 4. variants
    variants = node.get("variants")
    if variants:
        for mark, table in variants.items():
            if mark not in marks_domain:
                err(f"variants 的 key「{mark}」不是合法情感标记")
                continue
            legal = marks_domain[mark]
            for value, vlines in table.items():
                if value not in legal:
                    err(f"variants.{mark}.{value} 的取值不在 memoryMarks 声明域 {legal} 里")
                if not isinstance(vlines, list) or not vlines:
                    err(f"variants.{mark}.{value} 必须是非空的行数组")
                    continue
                vtotal = sum(cjk_len(l) for l in vlines)
                if len(vlines) > max_lines:
                    err(f"variants.{mark}.{value} 最多 {max_lines} 行，当前 {len(vlines)} 行")
                if vtotal > max_chars:
                    err(f"variants.{mark}.{value} 最多 {max_chars} 字，当前 {vtotal} 字")
                for i, line in enumerate(vlines):
                    if cjk_len(line) > 40:
                        err(f"variants.{mark}.{value}[{i}] 单行 {cjk_len(line)} 字，超过 40")
                    for w in BAN_WORDS:
                        if w in line:
                            err(f"variants.{mark}.{value}[{i}] 含禁用词「{w}」")
                if any(not str(l).strip() for l in vlines):
                    err(f"variants.{mark}.{value} 有空行")

    # 5. memory 必须有 timed
    if ntype == "memory" and not node.get("timed"):
        err("memory 节点必须有 timed（漏写玩家可以无限思考）")
    if node.get("timed"):
        timed = node["timed"]
        secs = timed.get("seconds", 0)
        if not (5 <= secs <= 30):
            warn(f"timed.seconds = {secs}，建议 12–25 秒")
        dc = timed.get("defaultChoice", -1)
        choices = node.get("choices") or []
        if not (0 <= dc < len(choices)):
            err(f"timed.defaultChoice = {dc} 越界（共 {len(choices)} 个选项）")

    # 6. 决策节点不该在章节文件里
    if nid in DECISION_IDS:
        err("决策节点已冻结在 decision-nodes.json 里，不应重复出现在章节文件中")


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    strict = "--strict" in sys.argv
    if not args:
        print(__doc__)
        return 1

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    marks = load_marks_from_contract(root)

    errors: list = []
    warns: list = []
    total_nodes = 0
    per_chapter: dict = {}
    # 叙事配额只管叙事节点：解谜节点（id 以 puzzle_ 开头）是交互图单元，不是叙事段落，
    # 不计入设计基线 §3.2 的章节节点配额。
    narrative_per_chapter: dict = {}

    for path in args:
        with io.open(path, encoding="utf-8") as fh:
            raw = json.load(fh)
        nodes = raw if isinstance(raw, list) else raw.get("nodes", [])
        for node in nodes:
            total_nodes += 1
            ch = node.get("chapter", "?")
            per_chapter[ch] = per_chapter.get(ch, 0) + 1
            if not str(node.get("id", "")).startswith("puzzle_"):
                narrative_per_chapter[ch] = narrative_per_chapter.get(ch, 0) + 1
            check_node(node, errors, warns, os.path.basename(path), marks)

    # 章节配额（--strict）
    if strict:
        for ch, count in sorted(narrative_per_chapter.items()):
            quota = QUOTA.get(ch)
            if quota is None:
                errors.append(f"[配额] 未知章节「{ch}」")
                continue
            # 章文件里的叙事节点数 + 该章决策节点数 = 配额
            decisions = {
                "prologue": 0, "ch01": 2, "ch02": 2, "ch03": 2, "ch04": 3,
                "ch05": 1, "ch06": 2, "ch07": 2,
            }.get(ch, 0)
            total = count + decisions
            if total != quota:
                errors.append(f"[配额] {ch} 合计 {total} 个节点，配额 {quota}，差 {total - quota}（叙事 {count} + 决策 {decisions}）")

    print(f"检查 {len(args)} 个文件 / {total_nodes} 个节点")
    if per_chapter:
        print("章节分布：" + "  ".join(f"{k}={v}" for k, v in sorted(per_chapter.items())))
    if warns:
        print(f"\n! {len(warns)} 条警告")
        for w in warns:
            print(f"  · {w}")
    if errors:
        print(f"\n✗ {len(errors)} 条问题")
        for e in errors:
            print(f"  · {e}")
        return 1
    print("\n✓ 语感自检通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
