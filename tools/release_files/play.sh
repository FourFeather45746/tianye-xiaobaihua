#!/usr/bin/env bash
# ============================================================
#  田野里的小白花 · 本地启动（macOS / Linux）
#  用法：  ./play.sh      或      bash play.sh
#  需要 Python 3 或 Node.js，任选其一。
# ============================================================
set -e
cd "$(dirname "$0")"

echo ""
echo "  《田野里的小白花》"
echo "  -----------------------"
echo "  正在起本地服务器，浏览器会自动打开。"
echo "  玩的时候别关这个窗口；按 Ctrl+C 结束。"
echo ""

if command -v python3 >/dev/null 2>&1; then
  echo "  [用 Python]"
  exec python3 server.py "$@"
fi

if command -v python >/dev/null 2>&1; then
  echo "  [用 Python]"
  exec python server.py "$@"
fi

if command -v node >/dev/null 2>&1; then
  echo "  [用 Node.js]"
  exec node server.mjs "$@"
fi

echo ""
echo "  这台机器上没找到 Python 也没找到 Node.js。"
echo "  装其中一个再试："
echo "    - Python 3   https://www.python.org/downloads/"
echo "    - Node.js    https://nodejs.org/"
echo ""
exit 1
