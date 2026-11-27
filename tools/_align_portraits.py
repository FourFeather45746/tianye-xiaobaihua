"""把 manifest 的 portraits 段对齐到 art/角色设计规范_v1.md 的命名契约。

规范要点（art/角色设计规范_v1.md §2–§3）：
- 每角色一个目录 portraits/<id>/，进游戏的 4 张 = expr_1（表情①，默认帧）/ expr_2 / expr_3 / back；
- 设定稿第 1 格的 front.png（全身正面）是"主参考、图集与预览用"，不加载进游戏。

因此 manifest 的 front 字段指向 expr_1.png，exprs 只收录表情②③。
"""

import json
from pathlib import Path

MANIFEST = Path("data/manifest.json")

# id -> (表情②key, 表情③key)，取自 角色设计规范_v1.md §1 的"三表情"列
PORTRAITS = {
    "jiaman": ("shock", "thought"),
    "shiping": ("guilt", "drunk"),
    "baihua": ("firm", "fright"),
    "shian": ("tired", "spent"),
    "shian_child": ("curious", "startled"),
    "shiyi": ("blank", "wild"),
    "oldman": ("mute", "raised"),
}

blocks = []
for char_id, (second, third) in PORTRAITS.items():
    blocks.append(
        f'    "{char_id}": {{\n'
        f'      "front": "portraits/{char_id}/expr_1.png",\n'
        f'      "exprs": {{\n'
        f'        "{second}": "portraits/{char_id}/expr_2.png",\n'
        f'        "{third}": "portraits/{char_id}/expr_3.png"\n'
        f'      }},\n'
        f'      "back": "portraits/{char_id}/back.png"\n'
        f'    }}'
    )
new_block = '  "portraits": {\n' + ",\n".join(blocks) + "\n  },\n"

raw = MANIFEST.read_text(encoding="utf-8")
start = raw.index('  "portraits": {')
end = raw.index('  "ui": {')
MANIFEST.write_text(raw[:start] + new_block + raw[end:], encoding="utf-8")

data = json.loads(MANIFEST.read_text(encoding="utf-8"))
print("portraits:", len(data["portraits"]))
for k, v in data["portraits"].items():
    print(f'  {k:12} front={v["front"]:32} exprs={sorted(v["exprs"])} back={"ok" if v.get("back") else "MISSING"}')
print("scenes:", len(data["scenes"]), "| ui:", len(data["ui"]))
