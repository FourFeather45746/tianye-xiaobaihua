// @vitest-environment happy-dom
/**
 * 结局图鉴（T10-5）的三条硬规则。
 *
 * 这三条都是"说错话"而不是"画错图"：多一格、多一行字，就把隐藏结局的存在泄了。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EndingGallery } from '../src/ui/ending-gallery';
import type { EndingMeta } from '../src/core/types';

const ENDINGS = {
  E1: { id: 'E1', name: '春信', summary: '立了块无字的石头。' },
  E2: { id: 'E2', name: '荒地', summary: '地荒了。' },
  E3: { id: 'E3', name: '守碑', summary: '他守着那块碑。' },
  E4: { id: 'E4', name: '还债', summary: '债还清了。' },
  E5: { id: 'E5', name: '麦浪', summary: '他没找到儿子。', hidden: true },
} as unknown as Record<string, EndingMeta>;

const hosts: HTMLElement[] = [];

afterEach(() => {
  // 上一个用例的面板还挂在 body 上时，document.querySelector 会先命中它
  for (const host of hosts.splice(0)) host.remove();
});

function makeGallery(): EndingGallery {
  const host = document.createElement('div');
  document.body.append(host);
  hosts.push(host);
  return new EndingGallery({ panelHost: host, endings: ENDINGS });
}

describe('结局图鉴', () => {
  it('没解锁 E5 时只有四个格子，且不泄露"还有一格"', () => {
    const gallery = makeGallery();
    gallery.open(['E1']);

    expect(gallery.itemCount).toBe(4);
    expect(gallery.el.querySelector('.gallery__item[data-id="E5"]')).toBeNull();
  });

  it('未解锁的明结局只显示名字，summary 位置是空的', () => {
    const gallery = makeGallery();
    gallery.open(['E1']);

    const locked = gallery.el.querySelector<HTMLElement>('.gallery__item[data-id="E2"]');
    expect(locked?.dataset.locked).toBe('true');
    expect(locked?.querySelector('.gallery__name')?.textContent).toBe('荒地');
    expect(locked?.querySelector('.gallery__summary')?.textContent).toBe('');
  });

  it('解锁 E5 之后才多出第五格，并标「隐藏结局」；计数不含 E5', () => {
    const gallery = makeGallery();
    gallery.open(['E1', 'E5']);

    expect(gallery.itemCount).toBe(5);
    const hidden = gallery.el.querySelector<HTMLElement>('.gallery__item[data-id="E5"]');
    expect(hidden?.querySelector('.gallery__tag')?.textContent).toBe('隐藏结局');

    const count = gallery.el.querySelector<HTMLParagraphElement>('.gallery__count');
    expect(count?.textContent).toBe('已解锁 1 / 4');
    expect(count?.hidden).toBe(false);
  });

  it('只解锁隐藏结局时，计数那一行整行不显示（不是显示 0 / 4）', () => {
    const gallery = makeGallery();
    gallery.open(['E5']);

    const count = gallery.el.querySelector<HTMLParagraphElement>('.gallery__count');
    expect(count?.hidden).toBe(true);
    expect(count?.textContent).toBe('');
  });
});
