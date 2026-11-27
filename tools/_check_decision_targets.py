import json, os, sys
sys.stdout.reconfigure(encoding="utf-8")

root = r"D:\Desktop\田野里的小白花"
node_dir = os.path.join(root, "data", "script", "nodes")
chapters = ["prologue", "ch01", "ch02", "ch03", "ch04"]

owner = {}          # node id -> 所属章
for f in os.listdir(node_dir):
    if not f.endswith(".json"):
        continue
    with open(os.path.join(node_dir, f), encoding="utf-8") as fh:
        for n in json.load(fh):
            owner[n["id"]] = n["chapter"]

with open(os.path.join(root, "data", "script", "decision-nodes.json"), encoding="utf-8") as fh:
    dec = json.load(fh)

dec_owner = {n["id"]: n["chapter"] for n in dec["nodes"]}
owner.update(dec_owner)

order = {c: i for i, c in enumerate(chapters)}
print(f"决策节点 {len(dec['nodes'])} 个\n")
bad = 0
for n in dec["nodes"]:
    for i, c in enumerate(n.get("choices", [])):
        tgt = c["next"]
        tc = owner.get(tgt)
        if tc is None:
            print(f"[悬空] {n['id']}({n['chapter']}) 选项{i} -> {tgt} 不存在")
            bad += 1
            continue
        if tc != n["chapter"]:
            rel = "未来章" if order.get(tc, -1) > order.get(n["chapter"], 99) else "已走过的章"
            print(f"[跨章·{rel}] {n['id']}({n['chapter']}) 选项{i}「{c['text']}」-> {tgt}({tc})")
            bad += 1
print("---")
print("跨章/悬空问题数:", bad)
