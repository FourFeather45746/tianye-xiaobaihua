import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { noSfx, type SfxName } from '../src/ui/sfx';

/**
 * 音效触发点的"存在性"测试（T-1）。
 *
 * 为什么用源码扫描而不是跑 DOM：八个键散在七个 view 里，真正会坏的形态是
 * **某次重构把调用点删了**——运行时不会报错，只是从此没声音，耳朵很难发现，
 * 玩家更不会报。所以这里退化成"每个 key 在 src 里至少有一处被调用"。
 *
 * 已知的局限，写清楚免得后来的人误信：
 *   ① 它证明"有人调"，不证明"调得对"（时机对不对、响两下还是一下，靠人耳）；
 *   ② 它会把注释里提到 key 的地方也算进来——所以额外要求**调用点不能在 sfx.ts 里**。
 */
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');

const KEYS: SfxName[] = [
  'ui_click',
  'ui_open',
  'ui_close',
  'ui_page',
  'ui_seal',
  'ui_item',
  'ui_save',
  'ui_choice',
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.ts')) out.push(full);
  }
  return out;
}

const FILES = walk(SRC).map((file) => ({
  rel: path.relative(ROOT, file).replace(/\\/g, '/'),
  text: readFileSync(file, 'utf8'),
}));

/** 真正的调用形态：`sfx('key')` / `onSfx?.('key')` / `onSfx?.('ui_save')` */
function callSites(key: SfxName): string[] {
  const pattern = new RegExp(`(sfx|onSfx\\??\\.?)\\(\\s*'${key}'`);
  return FILES.filter((f) => f.rel !== 'src/ui/sfx.ts' && pattern.test(f.text)).map((f) => f.rel);
}

describe('音效触发点（T-1）', () => {
  it('八个 key 每一个都有真实调用点', () => {
    const missing = KEYS.filter((key) => callSites(key).length === 0);
    expect(missing, `这些键没有任何调用点：${missing.join(', ')}`).toEqual([]);
  });

  it('调用点不在定义文件里（否则等于自己调自己）', () => {
    for (const key of KEYS) {
      expect(callSites(key), key).not.toContain('src/ui/sfx.ts');
    }
  });

  it('noSfx 什么都能收下且不抛', () => {
    expect(() => {
      for (const key of KEYS) noSfx(key);
    }).not.toThrow();
  });

  it('key 集合就是这八个，没有偷偷多出来的', () => {
    // 施工图 §5.2 的八个触发点；多一个意味着有人没跟设计对齐就加了音
    const literals = new Set<string>();
    for (const file of FILES) {
      for (const m of file.text.matchAll(/'ui_(click|open|close|page|seal|item|save|choice)'/g)) {
        if (m[1]) literals.add(m[1]);
      }
    }
    expect([...literals].sort()).toEqual(
      ['click', 'open', 'close', 'page', 'seal', 'item', 'save', 'choice'].sort(),
    );
  });
});
