/**
 * 一次性探针：打开 ?dev=script，抓控制台日志，确认"真剧本文件 → 加载器 → 播放器"这条链路是通的。
 * 用法：node tools/_check_dev.mjs <url>
 */
const url = process.argv[2] ?? 'http://localhost:5199/?dev=script';
const port = process.env.CDP_PORT ?? '9333';

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
if (!page) throw new Error('没有可用的页面 target');

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const logs = [];

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (msg.method === 'Runtime.consoleAPICalled') {
    const text = msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ');
    logs.push(`[${msg.params.type}] ${text}`);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    logs.push(`[exception] ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
  }
});

const send = (method, params = {}) =>
  new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

await new Promise((r) => ws.addEventListener('open', r));
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url });
await new Promise((r) => setTimeout(r, 3500));

const probe = await send('Runtime.evaluate', {
  expression: `JSON.stringify({ hasDev: !!window.__dev, loaded: window.__dev?.loader?.loaded?.() ?? null, state: window.__dev?.state?.() ?? null })`,
  returnByValue: true,
});

console.log(logs.join('\n'));
console.log('probe ->', probe.result?.result?.value);
ws.close();
process.exit(0);
