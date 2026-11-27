# -*- coding: utf-8 -*-
"""mood 字段验收探针（设计侧自测，不改任何持久数据）。

1) 用真实节点临时写入 mood，跑校验器，验证 R15 三条行为；
2) 盘点四章已交付剧本里「有立绘却从没作为 speaker 上场」的角色。
"""
import io
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = os.path.join(ROOT, "data/script/nodes/ch02_mo.json")
BACKUP = NODE + ".moodprobe.bak"


def run_validate():
    npx = shutil.which("npx") or shutil.which("npx.cmd") or r"C:\Program Files\nodejs\npx.cmd"
    p = subprocess.run(
        [npx, "tsx", "tools/validate.ts"],
        cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
        shell=False,
    )
    return p.returncode, (p.stdout or "") + (p.stderr or "")


def with_mood(node_id, mood):
    with io.open(NODE, encoding="utf-8") as f:
        nodes = json.load(f)
    for n in nodes:
        if n["id"] == node_id:
            n["mood"] = mood
    with io.open(NODE, "w", encoding="utf-8", newline="") as f:
        json.dump(nodes, f, ensure_ascii=False, indent=2)
        f.write("\n")


def grep_mood_lines(out):
    return [ln.strip() for ln in out.split("\n") if "R15" in ln or "mood" in ln]


def main():
    shutil.copyfile(NODE, BACKUP)
    try:
        print("=== ① 合法标签 grief ===")
        with_mood("ch02_entry", "grief")
        code, out = run_validate()
        print("exit=%d" % code)
        for ln in grep_mood_lines(out)[:6]:
            print("   " + ln)

        print("\n=== ② 非法标签 开心 ===")
        with_mood("ch02_entry", "开心")
        code, out = run_validate()
        print("exit=%d" % code)
        for ln in grep_mood_lines(out)[:6]:
            print("   " + ln)

        print("\n=== ③ narrative 节点写 mood ===")
        with_mood("s06_small_mound_001", "calm")
        code, out = run_validate()
        print("exit=%d" % code)
        for ln in grep_mood_lines(out)[:6]:
            print("   " + ln)

        print("\n=== ④ 还原后必须回到 0 error ===")
        shutil.copyfile(BACKUP, NODE)
        code, out = run_validate()
        print("exit=%d" % code)
    finally:
        if os.path.exists(BACKUP):
            shutil.copyfile(BACKUP, NODE)
            os.remove(BACKUP)

    # ---- 立绘上场盘点 ----
    print("\n=== 立绘上场盘点（四章已交付剧本）===")
    moods = json.load(io.open(os.path.join(ROOT, "data/portrait-moods.json"), encoding="utf-8"))
    manifest = json.load(io.open(os.path.join(ROOT, "data/manifest.json"), encoding="utf-8"))
    roles = set(moods.get("roles", {}).keys())
    used = {}
    for f in ("ch00_prologue.json", "ch01_huan.json", "ch02_mo.json", "ch03_yi.json"):
        nodes = json.load(io.open(os.path.join(ROOT, "data/script/nodes", f), encoding="utf-8"))
        for n in nodes:
            sp = n.get("speaker")
            if sp:
                used[sp] = used.get(sp, 0) + 1
    print("已用 speaker：")
    for k, v in sorted(used.items(), key=lambda x: -x[1]):
        base = moods.get("aliases", {}).get(k, k)
        mark = "" if base in roles else "  ← 没有立绘"
        print("   %-16s %3d 个节点%s" % (k, v, mark))
    print("有立绘但一节都没上场：")
    for r in sorted(roles - set(used.keys())):
        slots = manifest["portraits"].get(r, {})
        print("   %-10s front=%s exprs=%s back=%s" % (
            r, bool(slots.get("front")), list((slots.get("exprs") or {}).keys()), bool(slots.get("back"))))


if __name__ == "__main__":
    main()
