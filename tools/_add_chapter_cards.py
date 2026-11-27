# -*- coding: utf-8 -*-
"""T4.2 一次性脚本：给 chapters.json 每章补 subtitle / oneLine / coverScene。

为什么不用 json.load + json.dump：那会把文件里所有内联数组炸成一行一项，
整份 diff 全是格式噪音，评审时看不出到底改了什么。这里按"puzzle 行"定位，
在第 7 行后插入三行，其余一个字节都不动。
"""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
path = ROOT / "data" / "script" / "chapters.json"
text = path.read_text(encoding="utf-8")

# 顺序与文件里 chapters 的书写顺序一致：prologue, ch01..ch07
CARDS = [
    ("2026", "空屋", "钥匙在门缝里转了半圈，没转开。", "s01_empty_house"),
    ("1985", "欢", "那年的玉米长得比人还高，谁也没想到要出事。", "s02_three_mu_field"),
    ("1990", "默", "他还在说话，说明天要去看电影。", "s04_corn_field"),
    ("1969", "遗", "他问过自己是谁，没人回答他。", "s07_old_mans_hall"),
    ("1990", "罪", "大哥用四十年讲给自己听了一个意外。", "s10_spring_ridge_night"),
    ("2018", "离", "十一岁的孩子不懂死亡，他去翻妈妈的包找糖。", "s15_midautumn_yard"),
    ("2026", "梦", "梦里那个孩子满身尘土，领他上了土坡。", "s24_graveyard"),
    ("2026", "归", "坟边的白花开得跟那年一样。", "s28_ending_flower"),
]

pattern = re.compile(r'^(\s*)"puzzle": .*,$', re.MULTILINE)
matches = list(pattern.finditer(text))
assert len(matches) == 8, f"预期 8 个 puzzle 行，实际 {len(matches)}"

out = []
last = 0
for (year, title, one_line, cover), m in zip(CARDS, matches):
    subtitle = f"{year} · {title} —— 这一年的事，已经发生过了。"
    assert len(one_line) <= 40, f"{one_line} 超过 40 字"
    indent = m.group(1)
    block = (
        m.group(0)
        + "\n"
        + f'{indent}"subtitle": "{subtitle}",\n'
        + f'{indent}"oneLine": "{one_line}",\n'
        + f'{indent}"coverScene": "{cover}",'
    )
    out.append(text[last : m.start()])
    out.append(block)
    last = m.end()
out.append(text[last:])

path.write_text("".join(out), encoding="utf-8")
print("已写入 8 章的 subtitle / oneLine / coverScene")
