"""T5.1 验收探针：验证 R16 对「在场但没有立绘的人物」的态度。

改一个节点，跑 validate，把结果打出来，然后还原。
"""

import json
import os
import shutil
import subprocess
import sys

# Windows 的 cp936 控制台打印 ✓ 会炸，这里强制 UTF-8（DS 在交付说明里指出来了）
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = r"D:\Desktop\田野里的小白花"
TARGET = os.path.join(ROOT, "data", "script", "nodes", "ch02_mo.json")
NPX = r"C:\Program Files\nodejs\npx.cmd"

CASES = [
    ("在场者是有立绘的角色 oldman", {"role": "oldman"}),
    ("在场者是剪影人物 grandpa（姥姥姥爷）", {"role": "grandpa"}),
    ("在场者角色名打错 oldmam", {"role": "oldmam"}),
]


def run_validate():
    r = subprocess.run(
        [NPX, "tsx", "tools/validate.ts"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return r.returncode, r.stdout + r.stderr


def main():
    shutil.copyfile(TARGET, TARGET + ".probe-bak")
    try:
        with open(TARGET, "r", encoding="utf-8") as f:
            data = json.load(f)

        for label, entry in CASES:
            for node in data:
                if node.get("id") == "ch02_entry":
                    node["present"] = [entry]
                    break
            with open(TARGET, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)

            code, out = run_validate()
            lines = [ln for ln in out.splitlines() if "present" in ln or "R16" in ln]
            print(f"=== {label} ===")
            print(f"exit={code}")
            for ln in lines[:4]:
                print("   " + ln.strip())
            print()

        # 还原后必须回到 0 error
        for node in data:
            node.pop("present", None)
        with open(TARGET, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        code, out = run_validate()
        print(f"=== 还原后 ===\nexit={code}")
        print([ln for ln in out.splitlines() if "剧本节点" in ln or "error" in ln][:2])
    finally:
        shutil.move(TARGET + ".probe-bak", TARGET)


if __name__ == "__main__":
    main()
