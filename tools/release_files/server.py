#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《田野里的小白花》· 本地服务器（零依赖）

为什么要有这个脚本：
    游戏是网页，但**不能直接双击 index.html 打开** —— 浏览器会用 file:// 加载，
    ES 模块会被 CORS 拦掉（白屏，控制台报 CORS 错）。所以必须起一个本地服务器。

这个脚本只用 Python 标准库，**不用装任何东西**（除了 Python 3 本身）。

用法：
    python server.py            起 8123 端口并自动开浏览器
    python server.py 9000       起别的端口
    python server.py --no-open  不自动开浏览器（远程服务器 / 无头环境用）
    端口被占用时会自动往后找（8124、8125…），并提示存档会跟着端口走

手机也能玩：
    脚本会打印一个局域网地址（http://192.168.x.x:8123/），
    手机和电脑连同一个 Wi-Fi，用手机浏览器打开那个地址即可。
"""

import http.server
import os
import socket
import socketserver
import sys
import webbrowser

PORT = 8123
OPEN_BROWSER = True
for _arg in sys.argv[1:]:
    if _arg in ('--no-open', '-n'):
        OPEN_BROWSER = False
    elif _arg.startswith('--port='):
        PORT = int(_arg.split('=', 1)[1])
    elif _arg.startswith('-'):
        print("未知参数：%s（可用：--port=8123 --no-open）" % _arg)
        sys.exit(2)
    else:
        try:
            PORT = int(_arg)
        except ValueError:
            print("端口必须是数字。")
            sys.exit(2)

HOST = "0.0.0.0"
ROOT = os.path.dirname(os.path.abspath(__file__))

# 常见静态类型。少一个类型，浏览器就会拒绝执行 / 不播声音。
MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".webmanifest": "application/manifest+json",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        return MIME.get(ext, super().guess_type(path))

    def end_headers(self):
        # 缓存策略（更新能不能生效，就看这两行）：
        #   index.html 不缓存 —— 玩家刷新一下就能拿到新版本
        #   assets/ 里的文件名带哈希，长缓存 —— 不用重复下 1.5 MB 的引擎
        p = self.path.split("?")[0]
        if p.endswith("/") or p.endswith("index.html"):
            self.send_header("Cache-Control", "no-cache")
        elif "/assets/" in p:
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        # 安静：只在出错时说话
        if args and str(args[1] if len(args) > 1 else "").startswith("4"):
            sys.stderr.write("[%s] %s\n" % (self.address_string(), fmt % args))


def lan_ip():
    """本机在局域网里的地址。取不到就返回空。"""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return ""


def free_port(start):
    """找一个没被占用的端口。返回 (端口, 是否还是原来的那个)。"""
    port = start
    for _ in range(20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind((HOST, port))
                return port, port == start
            except OSError:
                port += 1
    return start, False


def main():
    port, same = free_port(PORT)
    socketserver.TCPServer.allow_reuse_address = True

    class Server(socketserver.ThreadingTCPServer):
        allow_reuse_address = True
        daemon_threads = True

    try:
        httpd = Server((HOST, port), Handler)
    except OSError as exc:
        print("服务器起不来：%s" % exc)
        sys.exit(1)

    url = "http://127.0.0.1:%d/" % port
    lan = lan_ip()
    print("=" * 52)
    print("  《田野里的小白花》")
    print("  本机打开：  %s" % url)
    if lan:
        print("  手机打开：  http://%s:%d/   （同一个 Wi-Fi）" % (lan, port))
    print("=" * 52)
    if not same:
        print("注意：%d 端口被占用（是不是上一次的窗口还开着？），" % PORT)
        print("      这次用了 %d。存档是按网址记的，换端口就看不到旧存档了。" % port)
        print("")
    print("按 Ctrl+C 结束。")
    print("")

    try:
        if OPEN_BROWSER:
            webbrowser.open(url)
    except Exception:
        pass

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n结束了。")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
