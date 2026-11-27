# -*- coding: utf-8 -*-
"""打「出图执行包」zip：DS 拿到这一个包就能开工。
包含：art/豆包任务/**（144 份任务）、art/出图参照图/**（4 张锚）、
      handoff/出图任务清单.json、handoff/DS-出图执行说明.md/.docx、
      handoff/立绘风格与裁切核对.md/.docx、handoff/立绘裁切线-主策划裁决_11-19.md
"""
import os
import sys
import zipfile

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "art", "打包_出图执行包_11-19.zip")

INCLUDE_DIRS = [
    ("art", "豆包任务"),
    ("art", "出图参照图"),
]
INCLUDE_FILES = [
    "handoff/出图任务清单.json",
    "handoff/DS-出图执行说明.md",
    "handoff/DS-出图执行说明.docx",
    "handoff/立绘风格与裁切核对.md",
    "handoff/立绘风格与裁切核对.docx",
    "handoff/立绘裁切线-主策划裁决_11-19.md",
    "handoff/背景层分工表.md",
    "handoff/背景层分工表.json",
]


def main():
    n = 0
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for parent, sub in INCLUDE_DIRS:
            base = os.path.join(ROOT, parent, sub)
            for dirpath, dirnames, filenames in os.walk(base):
                for fn in filenames:
                    p = os.path.join(dirpath, fn)
                    z.write(p, os.path.relpath(p, ROOT))
                    n += 1
        for rel in INCLUDE_FILES:
            p = os.path.join(ROOT, rel.replace("/", os.sep))
            if not os.path.exists(p):
                print("  ! 缺文件，跳过：%s" % rel)
                continue
            z.write(p, rel)
            n += 1
    print("打包完成：%s（%d 个文件，%.1f MB）"
          % (os.path.relpath(OUT, ROOT), n, os.path.getsize(OUT) / 1048576.0))


if __name__ == "__main__":
    main()
