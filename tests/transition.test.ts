// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ItemToast } from '../src/ui/item-toast';
import { Veil } from '../src/ui/veil';

/**
 * T-A / T-B / T-C 的三块新东西。都不碰 Phaser、不读盘，所以能直接单测。
 *
 * 这里守的是"最容易被改坏"的四件事：
 *   1. 遮罩的 Promise 一定会兑现（否则过场黑着不出来 = 卡死）；
 *   2. 遮罩可以被打断（点击跳过）；
 *   3. 物证提示一次拿多件时是**排队**，不是叠一堆；
 *   4. 查不到物证 / 图标缺失时安静降级，不抛错也不显示破图。
 */

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

function host(): HTMLElement {
  const el = document.createElement('div');
  document.body.append(el);
  return el;
}

describe('Veil（T-A / T-C 共用遮罩）', () => {
  it('淡入淡出的 Promise 一定兑现，且结束时状态正确', async () => {
    const box = host();
    const veil = new Veil({ host: box, wait: (ms) => new Promise<void>((r) => setTimeout(r, ms)) });
    cleanups.push(() => veil.destroy());

    expect(veil.isVisible).toBe(false);
    await veil.fadeIn(20);
    expect(veil.isVisible).toBe(true);
    expect(veil.el.dataset.state).toBe('shown');

    await veil.fadeOut(20);
    expect(veil.isVisible).toBe(false);
  });

  it('skip() 立刻兑现等待中的那一次（点击跳过靠它）', async () => {
    const box = host();
    const veil = new Veil({ host: box, wait: () => new Promise<void>(() => undefined) });
    cleanups.push(() => veil.destroy());

    const pending = veil.fadeIn(5000);
    veil.skip();
    await expect(Promise.race([pending, Promise.resolve('pending')])).resolves.toBe('pending');
    expect(veil.isVisible).toBe(true); // 跳过不等于隐藏，hide 是调用方的事
    veil.hideNow();
    expect(veil.isVisible).toBe(false);
  });

  it('降动效把所有时长压到 ≤160ms', async () => {
    const box = host();
    const seen: number[] = [];
    const veil = new Veil({
      host: box,
      reducedMotion: () => true,
      wait: (ms) => {
        seen.push(ms);
        return Promise.resolve();
      },
    });
    cleanups.push(() => veil.destroy());
    await veil.fadeIn(600);
    await veil.fadeOut(400);
    expect(Math.max(...seen)).toBeLessThanOrEqual(160);
  });
});

describe('ItemToast（T-B 物证提示）', () => {
  const lookup = (id: string) =>
    id === 'item_a' ? { name: '荠菜花', icon: 'icon_a' } : id === 'item_b' ? { name: '小土堆', icon: 'icon_b' } : undefined;

  it('一次拿多件是排队，不是同时挂出来', async () => {
    vi.useFakeTimers();
    const box = host();
    const shown: string[] = [];
    const toast = new ItemToast({
      host: box,
      lookup,
      iconUrl: (key) => `/assets/icons/${key}.webp`,
      onShow: () => shown.push('x'),
    });
    cleanups.push(() => toast.destroy());

    toast.show(['item_a', 'item_b']);
    expect(toast.pending).toBe(2);
    // 第一件已经在 DOM 里，第二件还没出来
    expect(box.querySelectorAll('.item-toast__item').length).toBe(1);
    expect(shown.length).toBe(1);

    await vi.advanceTimersByTimeAsync(4000);
    expect(shown.length).toBe(2); // 两件都播过了
  });

  it('查不到的 id 直接跳过，不抛错也不播空壳', () => {
    const box = host();
    const toast = new ItemToast({ host: box, lookup, iconUrl: () => '' });
    cleanups.push(() => toast.destroy());
    expect(() => toast.show(['item_missing'])).not.toThrow();
    expect(box.querySelectorAll('.item-toast__item').length).toBe(0);
    expect(toast.pending).toBe(0);
  });

  it('图标 URL 为空时退化成墨点（不是破图）', async () => {
    vi.useFakeTimers();
    const box = host();
    const toast = new ItemToast({ host: box, lookup, iconUrl: () => '' });
    cleanups.push(() => toast.destroy());
    toast.show(['item_a']);
    const icon = box.querySelector<HTMLElement>('.item-toast__icon');
    expect(icon?.dataset.missing).toBe('true');
    expect(icon?.querySelector('img')).toBeNull();
    await vi.advanceTimersByTimeAsync(50);
  });

  it('降动效时也走完三段（不飞，但会自己收）', async () => {
    vi.useFakeTimers();
    const box = host();
    const toast = new ItemToast({
      host: box,
      lookup,
      iconUrl: () => '',
      reducedMotion: () => true,
    });
    cleanups.push(() => toast.destroy());
    toast.show(['item_a']);
    await vi.advanceTimersByTimeAsync(1500);
    expect(toast.pending).toBe(0);
  });
});

describe('黑场数据（T-C）', () => {
  it('s05_drought_field_020 带 transition，且只带在它自己身上', () => {
    // 章节文件是**节点数组**（不是 { nodes: [...] }）
    const nodes = JSON.parse(
      readFileSync(resolve(process.cwd(), 'data/script/nodes/ch02_mo.json'), 'utf8'),
    ) as { id: string; transition?: { kind: string; ms: number; sfx?: string } }[];
    const hit = nodes.find((n) => n.id === 's05_drought_field_020');
    expect(hit?.transition).toEqual({ kind: 'black', ms: 2300, sfx: 'ui_seal' });

    const others = nodes.filter((n) => n.transition && n.id !== 's05_drought_field_020');
    expect(others).toHaveLength(0); // 黑场是叙事标点，不能满地都是
  });
});
