/**
 * T1 验收辅助：用 Chrome DevTools Protocol 检查真实布局并模拟一次点击。
 *
 * 为什么不用 puppeteer：T1 不该为了一次验收往依赖里塞 200MB 的浏览器驱动。
 * Node 22+ 自带 WebSocket 与 fetch，够用。
 *
 * 用法：
 *   1) 先起服务：pnpm preview（5198）
 *   2) 起一个带调试端口的 Chrome：
 *      chrome --headless=new --remote-debugging-port=9333 --user-data-dir=%TEMP%\t1-cdp about:blank
 *   3) node tools/inspect.mjs http://localhost:5198/ 390 844
 */

import { writeFileSync } from 'node:fs';

const url = process.argv[2] ?? 'http://localhost:5198/';
const viewportWidth = Number(process.argv[3] ?? 1920);
const viewportHeight = Number(process.argv[4] ?? 1080);
const cdpPort = Number(process.env.CDP_PORT ?? 9333);
const shotPath = process.argv[5];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function wsUrlForPage() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
      const page = targets.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome 还没起来
    }
    await sleep(150);
  }
  throw new Error(`连不上 CDP 端口 ${cdpPort}`);
}

class Cdp {
  #ws;
  #nextId = 1;
  #pending = new Map();

  constructor(ws) {
    this.#ws = ws;
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (typeof msg.id !== 'number') return;
      const slot = this.#pending.get(msg.id);
      if (!slot) return;
      this.#pending.delete(msg.id);
      if (msg.error) slot.reject(new Error(JSON.stringify(msg.error)));
      else slot.resolve(msg.result);
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    return new Cdp(ws);
  }

  send(method, params = {}) {
    const id = this.#nextId;
    this.#nextId += 1;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

const cdp = await Cdp.connect(await wsUrlForPage());

await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: viewportWidth,
  height: viewportHeight,
  deviceScaleFactor: 1,
  mobile: viewportWidth < 600,
});
await cdp.send('Page.navigate', { url });
await sleep(2500); // 等 Phaser 起来 + 纹理生成

const evalJs = async (expression) => {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
};

const report = await evalJs(`(() => {
  const rect = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      x: Math.round(r.x), y: Math.round(r.y),
      w: Math.round(r.width), h: Math.round(r.height),
      right: Math.round(r.right), bottom: Math.round(r.bottom),
      rightCss: cs.right, bottomCss: cs.bottom, position: cs.position, zIndex: cs.zIndex,
    };
  };
  const cs = getComputedStyle(document.documentElement);
  return {
    viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
    doc: { scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight },
    safeRight: cs.getPropertyValue('--safe-right').trim() || '(empty)',
    probe: rect('.probe'),
    btn: rect('.probe__btn'),
    badge: rect('.probe__badge'),
    canvas: (() => {
      const c = document.querySelector('#world canvas');
      return c ? { cssW: c.clientWidth, cssH: c.clientHeight, attrW: c.width, attrH: c.height } : null;
    })(),
    docTitle: document.title,
  };
})()`);

console.log(JSON.stringify(report, null, 2));

// 模拟一次点击：确认 DOM → Phaser → DOM 这条链路是通的
const btn = process.env.SKIP_CLICK ? null : report.btn;
if (btn) {
  const cx = btn.x + btn.w / 2;
  const cy = btn.y + btn.h / 2;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 });
  await sleep(120);

  const after = await evalJs(`(() => {
    const badge = document.querySelector('.probe__badge');
    const toast = document.querySelector('.toast');
    const btn = document.querySelector('.probe__btn');
    return {
      badge: badge?.textContent,
      toastVisible: toast?.classList.contains('is-visible') ?? false,
      toastText: toast?.textContent ?? null,
      responding: btn?.classList.contains('is-responding') ?? false,
    };
  })()`);
  console.log('click ->', JSON.stringify(after));
}

if (shotPath) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
  console.log('screenshot ->', shotPath);
}

process.exit(0);
