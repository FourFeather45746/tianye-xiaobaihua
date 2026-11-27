import json, io
p = r"data/manifest.json"
raw = open(p, encoding="utf-8").read()
lines = raw.splitlines(keepends=True)
kept = [l for l in lines if '"calm":' not in l]
removed = len(lines) - len(kept)
open(p, "w", encoding="utf-8", newline="").write("".join(kept))
data = json.load(open(p, encoding="utf-8"))
print("removed lines:", removed)
print("portraits:", len(data["portraits"]), "scenes:", len(data["scenes"]))
print("expr keys:", {k: sorted(v.get("exprs", {}).keys()) for k, v in data["portraits"].items()})
