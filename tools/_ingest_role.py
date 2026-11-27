# -*- coding: utf-8 -*-
"""定向入库：只处理指定角色（默认 baihua_2018），不扫全量 art/out。

为什么要另写一个：
`tools/_ingest_doubao_out.py` 会把 art/out 下 11 个角色 44 张全跑一遍
（flood fill + scipy 标号，每张十几秒），而这次只需要入库一个新角色的 4 张。

用法：
    python tools/_ingest_role.py                 # baihua_2018
    python tools/_ingest_role.py shiyi_front    # 别的角色
"""
import importlib.util
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location(
    "_ingest_doubao_out", os.path.join(ROOT, "tools", "_ingest_doubao_out.py")
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

role = sys.argv[1] if len(sys.argv) > 1 else "baihua_2018"

total = 0
for slot in ("front", "expr_2", "expr_3", "back"):
    r = mod.do_portrait(role, slot, dry=False)
    if not r:
        print("%s/%s: 没有源图，跳过" % (role, slot))
        continue
    label, notes, dest = r
    size = os.path.getsize(dest) if dest and os.path.exists(dest) else 0
    print("%-22s → %-52s %8d B" % (label, os.path.relpath(dest, ROOT), size))
    for n in notes:
        print("      ! %s" % n)
    total += 1

print("\n处理 %d 张。" % total)
