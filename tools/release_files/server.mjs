/**
 * 《田野里的小白花》· 本地服务器（零依赖，Node 版）
 *
 * 为什么有 Node 版：有些人的机器上装了 Node 但没装 Python。两个都带，
 * 由 play.cmd / play.sh 自己挑一个能用的。
 *
 * 用法：
 *     node server.mjs          起 8123 端口并自动开浏览器
 *     node server.mjs 9000     起别的端口
 *     node server.mjs --no-open  不自动开浏览器（远程服务器 / 无头环境用）
 *
 * 手机也能玩：脚本会打印局域网地址，手机连同一个 Wi-Fi 打开即可。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const argv = process.argv.slice(2);
let port = 8123;
let open = true;
for (const a of argv) {
  if (a === '--no-open' || a === '-n') open = false;
  else if (a.startsWith('--port=')) port = Number(a.split('=')[1]) || port;
  else if (/^\d+$/.test(a)) port = Number(a);
}
const host = '0.0.0.0';

function lanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const n of nets[name] || []) {
      if (n.family === 'IPv4' && !n.internal) return n.address;
    }
  }
  return '';
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* 打不开就算了，地址已经打在屏幕上了 */
  }
}

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath.endsWith('/')) urlPath += 'index.html';

  const file = path.join(ROOT, urlPath);
  // 防目录穿越：解析后的路径必须还在 ROOT 里面
  if (!path.resolve(file).startsWith(path.resolve(ROOT))) {
    res.writeHead(403).end('forbidden');
    return;
  }

  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
    // 缓存策略：index.html 不缓存（刷新即得新版），带哈希的资源长缓存
    if (urlPath.endsWith('/index.html') || urlPath === '/index.html') {
      headers['Cache-Control'] = 'no-cache';
    } else if (urlPath.includes('/assets/')) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    } else {
      headers['Cache-Control'] = 'no-cache';
    }
    res.writeHead(200, headers).end(data);
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    port += 1;
    if (port > 8200) {
      console.error('端口全被占用了。');
      process.exit(1);
    }
    console.log(`端口 ${port - 1} 被占用，改用 ${port}。`);
    server.listen(port, host);
  } else {
    console.error(err);
    process.exit(1);
  }
});

server.listen(port, host, () => {
  const url = `http://127.0.0.1:${port}/`;
  const lan = lanIp();
  console.log('====================================================');
  console.log('  《田野里的小白花》');
  console.log(`  本机打开：  ${url}`);
  if (lan) console.log(`  手机打开：  http://${lan}:${port}/   （同一个 Wi-Fi）`);
  console.log('====================================================');
  console.log('按 Ctrl+C 结束。');
  console.log('');
  if (open) openBrowser(url);
});
