# -*- coding: utf-8 -*-
"""校验打包产物：zip 完整性、条目清单、参考图可读性。

用法：python tools/_verify_pack.py
"""
import io
import os
import sys
import zipfile

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIP = os.path.join(ROOT, "art", "打包_豆包.zip")
DIR = os.path.join(ROOT, "art", "打包_豆包")


def main():
    z = zipfile.ZipFile(ZIP)
    names = z.namelist()
    print("zip 条目数: %d" % len(names))
    print("zip 完整性: %s" % ("OK" if z.testzip() is None else "BAD"))

    print("\n包内清单:")
    for d in sorted(os.listdir(DIR)):
        sub = os.path.join(DIR, d)
        if not os.path.isdir(sub):
            continue
        items = []
        for fn in sorted(os.listdir(sub)):
            p = os.path.join(sub, fn)
            if fn.endswith(".png"):
                im = Image.open(p)
                items.append("%s %s" % (fn, "x".join(map(str, im.size))))
            else:
                with io.open(p, encoding="utf-8") as f:
                    txt = f.read()
                items.append("%s %d字" % (fn, len(txt)))
        print("  %-26s %s" % (d, " | ".join(items)))

    # 抽查 zip 内文件可读
    print("\nzip 内抽取测试:")
    for n in names:
        if n.endswith(".png"):
            import io as _io
            im = Image.open(_io.BytesIO(z.read(n)))
            print("  OK %s %s" % (os.path.basename(n), im.size))
            break
    print("  共 %d 个文件" % len(names))


if __name__ == "__main__":
    main()
