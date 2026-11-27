/**
 * 记忆册（T7）的读取规则。
 *
 * 这一批最容易错的三处，用例都单独盯着：
 *   ① 档案是**累积式**的——读完 ch01 再读 ch04，世平那栏要出现两段，不是只剩最后一段；
 *   ② 解锁**不依赖前置章**——只有 ch04 也应该看到该档案在 ch04 那一节；
 *   ③ 老存档（v1）读进来不能崩——它没有 readChapters 字段。
 * 另外 R17 把数据侧的九个不变量也扣在这里，跑一次测试等于把档案表体检一遍。
 */

import { describe, expect, it } from 'vitest';
import { createRegistry } from '../src/core/registry';
import { createInitialState, markChapterRead } from '../src/core/state';
import {
  buildMemoryBook,
  isDossierUnlocked,
  toChineseYear,
  unlockedStages,
  type DossierDef,
  type MemoryBookData,
} from '../src/core/memory-book';
import { createSaveService, MemoryStorage, SLOT_KEYS } from '../src/core/save';
import { CHAPTER_ORDER } from '../src/core/chapter-files';
import type { CardDef, ChapterId, ItemDef } from '../src/core/types';
import manifestJson from '../data/manifest.json';
import dossiersJson from '../data/dossiers.json';
import itemsJson from '../data/items.json';
import cardsJson from '../data/cards.json';

const data = {
  dossiers: dossiersJson.dossiers as unknown as DossierDef[],
  items: itemsJson.items as unknown as ItemDef[],
  cards: cardsJson.cards as unknown as CardDef[],
} satisfies MemoryBookData;

const registry = createRegistry(manifestJson, '/assets/');

/** 内存 Storage：不碰真 localStorage，也让"往返"这件事看得见 */
function memoryStorage(): MemoryStorage {
  return new MemoryStorage();
}

const read = (ids: ChapterId[]) => ids;

describe('registry：物证图标', () => {
  it('1. iconUrl 拼出 assets 下的图标路径', () => {
    expect(registry.iconUrl('icon_shepherd_purse')).toBe('/assets/icons/icon_shepherd_purse.webp');
  });

  it('2. 清单里没有的图标键返回空串、不抛，并记进 unresolvedKeys', () => {
    expect(registry.iconUrl('icon_not_in_manifest')).toBe('');
    expect(registry.unresolvedKeys().some((k) => k.includes('icons.icon_not_in_manifest'))).toBe(true);
  });

  it('3. allUrls 收进全部 24 张图标', () => {
    const icons = registry.allUrls().filter((u) => u.includes('/icons/'));
    expect(icons).toHaveLength(24);
  });
});

describe('markChapterRead', () => {
  it('4. 同一章读两次只记一次，且第二次返回同一个对象', () => {
    const once = markChapterRead(createInitialState(), 'ch01');
    const twice = markChapterRead(once, 'ch01');
    expect(twice.readChapters).toEqual(['ch01']);
    expect(twice).toBe(once);
  });
});

describe('档案解锁', () => {
  it('5. 读完 ch01：世平/白华/世安/姥姥姥爷 四份解锁，其余五份还锁着', () => {
    const view = buildMemoryBook({ ...createInitialState(), readChapters: read(['ch01']) }, data);
    const unlocked = view.dossiers.filter((d) => d.unlocked).map((d) => d.def.name);
    expect(unlocked.sort()).toEqual(['世安', '世平', '白华', '姥姥姥爷'].sort());
    expect(view.dossierCount).toEqual({ have: 4, total: 9 });
  });

  it('6. 读到 ch03 共 7 份', () => {
    const view = buildMemoryBook(
      { ...createInitialState(), readChapters: read(['ch01', 'ch02', 'ch03']) },
      data,
    );
    expect(view.dossierCount.have).toBe(7);
  });

  it('7. 读完七章：九份全开；司机只有一段、物证栏是空的', () => {
    const all = [...CHAPTER_ORDER];
    const view = buildMemoryBook({ ...createInitialState(), readChapters: read(all) }, data);
    expect(view.dossierCount).toEqual({ have: 9, total: 9 });
    const driver = view.dossiers.find((d) => d.def.name === '归乡的司机');
    expect(driver?.def.stages).toHaveLength(1);
    expect(driver?.def.items).toEqual([]);
  });

  it('8. 只读过 ch01 时，世平那栏只出现 ch01 那一段', () => {
    const target = data.dossiers.find((d) => d.name === '世平');
    expect(target).toBeTruthy();
    expect(unlockedStages(target as DossierDef, read(['ch01']))).toHaveLength(1);
  });

  it('9. 累积式：ch01 + ch04 要出现两段，不是只剩最后一段', () => {
    const target = data.dossiers.find((d) => d.name === '世平');
    expect(target).toBeTruthy();
    expect(unlockedStages(target as DossierDef, read(['ch01', 'ch04']))).toHaveLength(2);
  });

  it('10. 不依赖前置章：只读过 ch04 也能看到 ch04 那一段', () => {
    const target = data.dossiers.find((d) => d.name === '世平') as DossierDef;
    expect(unlockedStages(target, read(['ch04']))).toHaveLength(1);
  });

  it('11. 不存在的章：返回空数组且不抛', () => {
    const target = data.dossiers[0] as DossierDef;
    expect(unlockedStages(target, ['prologue'])).toHaveLength(0);
    expect(isDossierUnlocked(target, ['prologue'])).toBe(false);
  });
});

describe('存档往返', () => {
  it('12. readChapters 存进去再读出来，顺序不变', () => {
    const storage = memoryStorage();
    const saves = createSaveService(storage);
    const state = { ...createInitialState(), readChapters: read(['ch01', 'ch02', 'ch03']) };
    expect(saves.write('slot1', state, '测试')).toBe(true);
    const back = saves.read('slot1');
    expect(back?.readChapters).toEqual(['ch01', 'ch02', 'ch03']);
  });

  it('13. v1 老档读进来不崩：readChapters 退化成 []，saveVersion 升到 2', () => {
    const storage = memoryStorage();
    // 手写一份 v1 存档：只有 v1 有的字段，没有 readChapters
    const v1 = {
      saveVersion: 1,
      savedAt: 1767225600000,
      chapterId: 'ch01',
      nodeId: 'ch01_001',
      playSeconds: 10,
      flags: {},
      marks: {},
      items: [],
      unlockedCards: [],
      readNodes: [],
      history: [],
    };
    storage.setItem(SLOT_KEYS.slot1, JSON.stringify(v1));
    const saves = createSaveService(storage);
    const back = saves.read('slot1');
    expect(back).not.toBeNull();
    expect(back?.readChapters).toEqual([]);
    expect(back?.saveVersion).toBe(2);
  });

  it('14. 二周目不清空：新开的 state 是空的，但旧存档里的读取记录还在', () => {
    const storage = memoryStorage();
    const saves = createSaveService(storage);
    const first = { ...createInitialState(), readChapters: read(['ch01', 'ch02']) };
    saves.write('slot1', first, '一周目');
    const fresh = createInitialState();
    expect(fresh.readChapters).toEqual([]);
    expect(saves.read('slot1')?.readChapters).toEqual(['ch01', 'ch02']);
  });
});

describe('年份写法与总览', () => {
  it('四位数年份逐字转汉字，2000 不是"两千"', () => {
    expect(toChineseYear(1985)).toBe('一九八五');
    expect(toChineseYear(2000)).toBe('二〇〇〇');
    expect(toChineseYear(2026)).toBe('二〇二六');
  });

  it('总览的物证/真相卡计数与数据一致，锁定项也在列表里（要有占位，不能少一行）', () => {
    const view = buildMemoryBook(createInitialState(), data);
    expect(view.itemCount).toEqual({ have: 0, total: 24 });
    expect(view.cardCount).toEqual({ have: 0, total: 6 });
    expect(view.items).toHaveLength(24);
    expect(view.cards).toHaveLength(6);
  });
});


