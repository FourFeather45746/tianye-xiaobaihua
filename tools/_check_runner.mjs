/**
 * 一次性探针：确认 dev 播放路径确实走的是 ChapterRunner（而不是直接 new ScriptPlayer）。
 *
 * 检查三件事：
 * 1. window.__dev.runner 存在——Runner 在运行时真的被用上了，不是"只在测试里存在"；
 * 2. 一路推进到章末，最后发出 end；
 * 3. 全程没有 exception。
 *
 * 用法：node tools/_check_runner.mjs [url]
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
await new Promise((r) => setTimeout(r, 3000));

// 在页面里一路点到章末：line → memory(choose 0) → line → chapterEnd
const drive = await send('Runtime.evaluate', {
  expression: `(async () => {
    const ids = [];
    const d = window.__dev;
    if (!d) return { error: '没有 __dev' };
    ids.push(d.state().nodeId);
    await d.advance();            // dev_open → dev_choice（决策点）
    ids.push(d.state().nodeId);
    d.choose(0);                  // 选「看」
    ids.push(d.state().nodeId);
    await d.advance();            // dev_after → dev_end
    ids.push(d.state().nodeId);
    await d.advance();            // 章末：单章剧本，应当发 end
    return { hasRunner: !!d.runner, ids, ended: d.state().nodeId, isBlocked: d.isBlocked?.() ?? null };
  })()`,
  awaitPromise: true,
  returnByValue: true,
});

console.log(logs.join('\n'));
console.log('drive ->', JSON.stringify(drive.result?.result?.value ?? drive.result));
ws.close();
process.exit(0);
