#!/usr/bin/env node
/**
 * 移动端窄屏验收（2026-11-23）
 *
 * 为什么需要这个脚本：标题页在 T10 已经修过窄屏，**游戏内没有验过**。
 * 窄屏的坏法很安静 —— 不会报错，只是对话框被挤出屏幕、立绘压住文字、
 * 面板滑不进屏幕。这类问题只有把 viewport 真的调窄、真的走一遍流程才看得见。
 *
 * 做法：用系统 Chrome（不下载浏览器，puppeteer-core 装在 tools/_pptr 独立目录，
 * 不污染项目依赖树）按三种常见尺寸各跑一遍完整流程：
 *     360×640   小屏安卓 / 老机器
 *     390×844   iPhone 主力尺寸
 *     768×1024  iPad 竖屏
 *
 * 每一种尺寸都做四件事：
 *     1) 标题页 → 2) 进游戏推进 24 屏 → 3) 逐个开 设置/记忆册/存档/结局 图鉴
 * 每一步都查**横向溢出**（scrollWidth 超过视口 = 手机上能左右滑 = 坏了）
 * 和**元素出界**（面板/对话框跑到视口外 = 玩家够不着）。
 *
 * 用法：
 *     node tools/_mobile_audit.mjs                    # 用默认 http://127.0.0.1:5198/
 *     node tools/_mobile_audit.mjs --url http://...    # 换地址
 *     node tools/_mobile_audit.mjs --screens 40       # 多推进几屏
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const puppeteer = require('./_pptr/node_modules/puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const OUT_DIR = path.join(ROOT, 'art', 'mobile-audit');

const CHROME =
  process.env.CHROME_PATH ||
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const DEVICES = [
  { key: '360x640', width: 360, height: 640, label: '小屏安卓 / 老机器' },
  { key: '390x844', width: 390, height: 844, label: 'iPhone 主力尺寸' },
  { key: '768x1024', width: 768, height: 1024, label: 'iPad 竖屏' },
];

/* ---------------------------------------------------------------- 参数 */
const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const BASE_URL = argOf('url', 'http://127.0.0.1:5198/');
const SCREENS = Number(argOf('screens', '24'));

/* -------------------------------------------------- 页内探针（跑在页面里） */

const PROBE = `(() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const doc = document.documentElement;
  const out = {
    vw, vh,
    scrollWidth: doc.scrollWidth,
    scrollHeight: doc.scrollHeight,
    hOverflow: doc.scrollWidth > vw + 1,
    vOverflow: doc.scrollHeight > vh + 1,
    overflowers: [],
    outOfView: [],
  };
  const sel = '.dialogue, .dialogue__box, .choice-panel, .choice, .portrait, .portrait__img,'
    + ' .puzzle-timer, .puzzle-skip, .puzzle-hint, .hotspot-hint, .chapter-card,'
    + ' .settings, .settings__sheet, .memory, .save, .gallery, .gallery__sheet,'
    + ' .history, .title, .title__paper, .title__menu, .ending-card, .notice';
  document.querySelectorAll(sel).forEach((el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return;
    if (el.offsetParent === null && cs.position !== 'fixed' && cs.position !== 'absolute') return;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    const cls = el.className && typeof el.className === 'string' ? el.className : el.tagName;
    if (r.right > vw + 1 || r.left < -1) {
      out.overflowers.push({ cls, left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) });
    }
    if (r.top < -1 || r.bottom > vh + 1) {
      // 只有超出屏幕下沿才记（元素高于视口顶部是正常的，滚动后可见）
      if (r.bottom > vh + 1) {
        out.outOfView.push({ cls, top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) });
      }
    }
  });
  out.overflowers = out.overflowers.slice(0, 12);
  out.outOfView = out.outOfView.slice(0, 12);
  return out;
})()`;

const TEXT_OF = `(() => {
  const lines = [...document.querySelectorAll('.dialogue__line')].map(e => (e.textContent||'').trim());
  const choices = [...document.querySelectorAll('.choice')].map(e => (e.textContent||'').trim());
  return { lines, choices, hasDialogue: !!document.querySelector('.dialogue__line') };
})()`;

/* ---------------------------------------------------------------- 主流程 */

async function clickByText(page, selector, text) {
  // 用 evaluate 直接派发 click：puppeteer 的 el.click() 要求元素可点击，
  // 而面板里的按钮在关闭动画期间会短暂不可点 —— 直接走 DOM 更稳。
  // 只点**看得见**的：所有面板常驻 DOM，隐藏面板里也有「收起」，
  // 不按可见性过滤会点到隐藏那个，等于什么都没关。
  return page.evaluate(
    (sel, t) => {
      const list = [...document.querySelectorAll(sel)];
      const hit = list.find(
        (e) => (e.textContent || '').includes(t) && e.getClientRects().length > 0,
      );
      if (!hit) return false;
      hit.click();
      return true;
    },
    selector,
    text,
  );
}

async function openPanel(page, label) {
  const ok = await clickByText(page, 'button', label);
  if (!ok) return false;
  await new Promise((r) => setTimeout(r, 450));
  return true;
}

async function closePanel(page) {
  // 面板统一用「收起」按钮关闭
  await clickByText(page, 'button', '收起');
  await new Promise((r) => setTimeout(r, 350));
}

async function auditDevice(browser, device) {
  const consoleErrors = [];
  const pageErrors = [];
  const badResponses = [];
  const page = await browser.newPage();
  await page.setViewport({
    width: device.width,
    height: device.height,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300));
  });
  page.on('pageerror', (err) => pageErrors.push(String(err).slice(0, 300)));
  page.on('response', (res) => {
    if (res.status() >= 400) badResponses.push({ status: res.status(), url: res.url() });
  });

  const shots = [];
  const findings = [];
  const dir = path.join(OUT_DIR, device.key);
  await mkdir(dir, { recursive: true });

  const shot = async (name) => {
    const file = path.join(dir, `${name}.png`);
    await page.screenshot({ path: file });
    shots.push(path.relative(ROOT, file));
  };

  const probe = async (where) => {
    const r = await page.evaluate(PROBE);
    if (r.hOverflow) {
      findings.push({
        kind: '横向溢出',
        where,
        detail: `scrollWidth=${r.scrollWidth} > viewport=${r.vw}`,
      });
    }
    for (const o of r.overflowers) {
      findings.push({ kind: '元素横向出界', where, detail: `${o.cls} left=${o.left} right=${o.right} (vw=${r.vw})` });
    }
    for (const o of r.outOfView) {
      findings.push({ kind: '元素纵向出界', where, detail: `${o.cls} top=${o.top} bottom=${o.bottom} (vh=${r.vh})` });
    }
    return r;
  };

  await page.goto(BASE_URL, { waitUntil: 'networkidle2', timeout: 45000 });
  await new Promise((r) => setTimeout(r, 1200));

  /* 1) 标题页 */
  await shot('01-title');
  await probe('标题页');

  /* 2) 进游戏，推进 N 屏 */
  const started = await clickByText(page, '.title__item', '开始新游戏');
  if (!started) findings.push({ kind: '流程中断', where: '标题页', detail: '找不到「开始新游戏」' });
  await new Promise((r) => setTimeout(r, 2200));

  let lastText = '';
  for (let i = 0; i < SCREENS; i++) {
    const state = await page.evaluate(TEXT_OF);
    if (state.choices.length > 0) {
      // 遇到决策：选第一个
      const picked = await page.evaluate(() => {
        const c = document.querySelector('.choice');
        if (!c) return false;
        c.click();
        return true;
      });
      if (picked) await new Promise((r) => setTimeout(r, 420));
      continue;
    }
    const cur = state.lines.join('|');
    if (cur !== lastText) {
      await probe(`第 ${i} 屏`);
      lastText = cur;
    }
    await page.evaluate(() => {
      const more = document.querySelector('.dialogue__more');
      const ui = document.querySelector('.layer-ui');
      const target = more || ui;
      if (target) target.click();
    });
    await new Promise((r) => setTimeout(r, 170));
  }
  await shot('02-in-game');

  /* 3) 面板逐个开 */
  const panels = [
    { label: '设置', name: '03-settings' },
    { label: '记忆册', name: '04-memory' },
  ];
  for (const p of panels) {
    const opened = await openPanel(page, p.label);
    if (!opened) {
      findings.push({ kind: '流程中断', where: '游戏内', detail: `找不到「${p.label}」按钮` });
      continue;
    }
    await probe(`${p.label} 面板`);
    await shot(p.name);
    await closePanel(page);
  }

  /* 4) 回标题页看存档 / 结局 图鉴 */
  await page.evaluate(() => {
    // 没有返回标题的显式入口时，重新加载最稳
  });
  await page.goto(BASE_URL, { waitUntil: 'networkidle2', timeout: 45000 });
  await new Promise((r) => setTimeout(r, 1200));

  for (const p of [
    { label: '读取存档', name: '05-save' },
    { label: '结局', name: '06-gallery' },
    { label: '设置', name: '07-settings-title' },
  ]) {
    const opened = await openPanel(page, p.label);
    if (!opened) {
      findings.push({ kind: '流程中断', where: '标题页', detail: `找不到「${p.label}」入口` });
      continue;
    }
    await probe(`${p.label} 面板`);
    await shot(p.name);
    await closePanel(page);
  }

  await page.close();
  return { device, shots, findings, consoleErrors, pageErrors, badResponses };
}

/* ---------------------------------------------------------------- 入口 */

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--mute-audio'],
  });

  const results = [];
  try {
    for (const device of DEVICES) {
      console.log(`\n▶ ${device.key}（${device.label}）`);
      const r = await auditDevice(browser, device);
      results.push(r);
      console.log(
        `  截图 ${r.shots.length} 张 · 问题 ${r.findings.length} 条 · 控制台错误 ${r.consoleErrors.length} 条`,
      );
      for (const f of r.findings.slice(0, 12)) console.log(`   · [${f.kind}] ${f.where} — ${f.detail}`);
      for (const e of r.consoleErrors.slice(0, 5)) console.log(`   ! console: ${e}`);
      for (const e of r.pageErrors.slice(0, 5)) console.log(`   ! pageerror: ${e}`);
      for (const b of r.badResponses.slice(0, 8)) console.log(`   ! HTTP ${b.status} ${b.url}`);
    }
  } finally {
    await browser.close();
  }

  const report = {
    at: new Date().toISOString(),
    baseUrl: BASE_URL,
    screens: SCREENS,
    results,
  };
  const reportPath = path.join(OUT_DIR, 'report.json');
  await writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');

  const total = results.reduce((n, r) => n + r.findings.length, 0);
  const errs = results.reduce((n, r) => n + r.consoleErrors.length + r.pageErrors.length, 0);
  console.log(`\n=== 汇总 ===`);
  console.log(`尺寸 ${results.length} 种 · 问题 ${total} 条 · 控制台/页面错误 ${errs} 条`);
  console.log(`报告：${path.relative(ROOT, reportPath)}`);
  console.log(`截图：${path.relative(ROOT, OUT_DIR)}/`);
  process.exit(total > 0 || errs > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('验收脚本失败：', err);
  process.exit(2);
});
