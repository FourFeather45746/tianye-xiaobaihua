#!/usr/bin/env python3
"""
人物档案表自检（设计侧验收用，非项目构建门禁）

用法：
    python tools/_check_dossiers.py

检查项：
  1. 形状：9 份、id 唯一、id 命名合规
  2. 跨文件一致性：characterIds ⊆ characters.json；portrait ∈ manifest.portraits（或 null）
     ；items ⊆ items.json
  3. 章节：stages 非空、章合法、严格递增（不允许重复章）
  4. 语感（语感基准 v1）：禁用词 0 命中、单行 ≤ 40 字、每段 ≤ 140 字、每段 ≤ 4 行
  5. 年份：正文里不出现四位阿拉伯数字（年份一律汉字或含糊）

退出码：0 = 通过；1 = 有问题
"""
import io
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _check_voice import BAN_WORDS, cjk_len  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

CHAPTERS = ["prologue", "ch01", "ch02", "ch03", "ch04", "ch05", "ch06", "ch07"]
EXPECT_COUNT = 9
MAX_LINE = 40
MAX_STAGE = 140
MAX_LINES = 4

errors: list = []
warns: list = []


def load(rel):
    with io.open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
        return json.load(fh)


def main() -> int:
    dossiers = load("data/dossiers.json")["dossiers"]
    characters = load("data/characters.json")["characters"]
    items = load("data/items.json")["items"]
    manifest = load("data/manifest.json")

    char_ids = {c["id"] for c in characters}
    item_ids = {i["id"] for i in items}
    portrait_keys = set(manifest.get("portraits", {}).keys())

    if len(dossiers) != EXPECT_COUNT:
        errors.append(f"档案数应为 {EXPECT_COUNT}，实际 {len(dossiers)}")

    seen_ids = set()
    for d in dossiers:
        did = d.get("id", "<无 id>")
        if did in seen_ids:
            errors.append(f"档案 id 重复：{did}")
        seen_ids.add(did)
        if not re.match(r"^dossier_[a-z0-9_]+$", did):
            errors.append(f"{did} · id 不合规（^dossier_[a-z0-9_]+$）")

        for cid in d.get("characterIds", []):
            if cid not in char_ids:
                errors.append(f"{did} · characterIds 里的「{cid}」不在 characters.json")

        p = d.get("portrait")
        if p is not None and p not in portrait_keys:
            errors.append(f"{did} · portrait「{p}」不在 manifest.portraits 里")

        for iid in d.get("items", []):
            if iid not in item_ids:
                errors.append(f"{did} · items 里的「{iid}」不在 items.json")

        stages = d.get("stages", [])
        if not stages:
            errors.append(f"{did} · stages 为空，档案永远解锁不了")
        last = -1
        for si, st in enumerate(stages):
            ch = st.get("chapter")
            if ch not in CHAPTERS:
                errors.append(f"{did} · stages[{si}].chapter「{ch}」不是合法章 id")
                continue
            if CHAPTERS.index(ch) <= last:
                errors.append(f"{did} · stages[{si}].chapter「{ch}」不是严格递增（重复或倒序）")
            last = CHAPTERS.index(ch)

            lines = st.get("lines", [])
            if len(lines) > MAX_LINES:
                errors.append(f"{did} · {ch} 段 {len(lines)} 行，超过 {MAX_LINES} 行")
            total = 0
            for li, line in enumerate(lines):
                n = cjk_len(line)
                total += n
                if n > MAX_LINE:
                    errors.append(f"{did} / {ch} · 第 {li} 行 {n} 字，超过 {MAX_LINE}：{line}")
                for w in BAN_WORDS:
                    if w in line:
                        errors.append(f"{did} / {ch} · 第 {li} 行含禁用词「{w}」：{line}")
                if re.search(r"\d{4}", line):
                    errors.append(f"{did} / {ch} · 第 {li} 行出现四位阿拉伯数字（年份要汉字或含糊）：{line}")
            if total > MAX_STAGE:
                errors.append(f"{did} / {ch} 段共 {total} 字，超过 {MAX_STAGE}")

    # 9 份档案的立绘必须唯一占位：同一张立绘不许被两份档案同时主用
    used = {}
    for d in dossiers:
        p = d.get("portrait")
        if p is None:
            continue
        if p in used:
            errors.append(f"{d['id']} · portrait「{p}」已被 {used[p]} 主用，一份档案一个人")
        used[p] = d["id"]

    if warns:
        print(f"\n! {len(warns)} 条警告")
        for w in warns:
            print(f"  · {w}")
    if errors:
        print(f"\n✗ {len(errors)} 条问题")
        for e in errors:
            print(f"  · {e}")
        return 1

    total_stages = sum(len(d["stages"]) for d in dossiers)
    total_lines = sum(len(s["lines"]) for d in dossiers for s in d["stages"])
    print(f"检查 {len(dossiers)} 份档案 / {total_stages} 段 / {total_lines} 行")
    print("  · 禁用词 0 命中，单行 ≤ 40，每段 ≤ 140，每段 ≤ 4 行")
    print("  · 跨文件一致性全过（characters / manifest.portraits / items）")
    print("\n✓ 人物档案自检通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
