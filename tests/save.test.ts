/**
 * save.ts 的单测：7 组，对应任务书 §6 的 save 部分。
 *
 * 全部用注入的 MemoryStorage，不碰真 localStorage——
 * 测试要能在 CI 里跑，而且"存档写坏了"这种事不该靠清浏览器缓存来复现。
 */
import { describe, expect, it, vi } from 'vitest';
import {
  buildPreview,
  createSaveService,
  HISTORY_LIMIT,
  MemoryStorage,
  SAVE_VERSION,
  SLOT_KEYS,
  type SaveStorage,
  type SaveSummary,
} from '../src/core/save';
import { createInitialState, derive } from '../src/core/state';
import type { RuntimeState } from '../src/core/types';

function fresh() {
  const storage = new MemoryStorage();
  return { storage, save: createSaveService(storage) };
}

function played(): RuntimeState {
  const s = createInitialState();
  s.chapterId = 'ch04';
  s.nodeId = 'ch04_s12_after_B07';
  s.playSeconds = 1234.6;
  s.flags.F3 = 'light';
  s.flags.F4a = 1;
  s.marks.M05 = 'blood';
  s.items = ['item_hand_torch', 'item_stone_edge'];
  s.unlockedCards = ['card_that_night'];
  s.readNodes = ['ch04_s12_before_B07'];
  s.history = [{ chapterId: 'ch04', nodeId: 'ch04_s12_before_B07', text: '手电光扫过去。' }];
  return s;
}

describe('空仓库', () => {
  it('没存过档时 list 为空、read 为 null、has 为 false', () => {
    const { save } = fresh();
    expect(save.list()).toEqual([]);
    expect(save.read('slot1')).toBeNull();
    expect(save.has('slot1')).toBe(false);
  });
});

describe('存读往返', () => {
  it('写进去再读出来，变量、物证、标记、时长都在', () => {
    const { save } = fresh();
    const state = played();
    expect(save.write('slot2', state, '第四章 · 夜路')).toBe(true);

    const back = save.read('slot2');
    expect(back).not.toBeNull();
    if (!back) return;
    expect(back.flags).toEqual(state.flags);
    expect(back.items).toEqual(state.items);
    expect(back.unlockedCards).toEqual(state.unlockedCards);
    expect(back.marks).toEqual(state.marks);
    expect(back.nodeId).toBe(state.nodeId);
    expect(back.chapterId).toBe('ch04');
    expect(Math.round(back.playSeconds)).toBe(1235);
  });

  it('列表页只读摘要，不解析整份存档', () => {
    const { save } = fresh();
    save.write('slot1', played(), '第一章 · 欢');
    const [item] = save.list();
    expect(item?.slot).toBe('slot1');
    expect(item?.preview).toBe('第一章 · 欢');
    expect(item?.saveVersion).toBe(SAVE_VERSION);
    expect(save.list()).toHaveLength(1);
  });

  it('存档文本里没有 F4/F5/F8 这三个派生值', () => {
    const { storage, save } = fresh();
    save.write('slot1', played());
    const text = storage.getItem(SLOT_KEYS.slot1) ?? '';
    // 注意 F4a/F4b 是"可写变量"，它们必须留着；要查的是名为 F4 的那个键
    expect(text).not.toMatch(/"F4"\s*:/);
    expect(text).not.toMatch(/"F5"\s*:/);
    expect(text).not.toMatch(/"F8"\s*:/);
    expect(text).toMatch(/"F4a"\s*:/);
  });
});

describe('版本迁移', () => {
  it('v0 老档能升到 v1：F4 拆两半、F7 布尔变三态', () => {
    const { storage, save } = fresh();
    const v0 = {
      saveVersion: 0,
      savedAt: 1,
      chapterId: 'ch04',
      nodeId: 'ch04_x',
      playSeconds: 60,
      flags: { F1: true, F2: false, F3: 'stone', F4: 2, F5: 3, F6: 'idle', F7: true, F8: 1 },
      marks: {},
      items: [],
      unlockedCards: [],
      readNodes: [],
      history: [],
    };
    storage.setItem(SLOT_KEYS.slot1, JSON.stringify(v0));

    const back = save.read('slot1');
    expect(back).not.toBeNull();
    if (!back) return;
    expect(back.saveVersion).toBe(SAVE_VERSION);
    expect(back.flags.F4a).toBe(1);
    expect(back.flags.F4b).toBe(1);
    expect(back.flags.F7).toBe('say');
    expect(back.flags.F8a).toBe(0);
    expect(back.flags.F8b).toBe(0);
    // 派生值重新算，而不是沿用档里的 F4=2 / F5=3
    expect(derive(back)).toEqual({ F4: 2, F5: 0, F8: 0 });
  });
});

describe('坏档', () => {
  it('JSON 坏了就清掉那一格并返回 null，不把异常抛给玩家', () => {
    const { storage, save } = fresh();
    storage.setItem(SLOT_KEYS.slot3, '{ 这不是 JSON');
    expect(save.read('slot3')).toBeNull();
    expect(storage.getItem(SLOT_KEYS.slot3)).toBeNull();
  });

  it('来自更新版本的档：返回 null 且不删', () => {
    const { storage, save } = fresh();
    const future = JSON.stringify({ saveVersion: SAVE_VERSION + 1, chapterId: 'ch07' });
    storage.setItem(SLOT_KEYS.auto, future);
    expect(save.read('auto')).toBeNull();
    expect(storage.getItem(SLOT_KEYS.auto)).toBe(future);
  });
});

describe('删除与上限', () => {
  it('remove 之后 list 里就没有这个槽了', () => {
    const { save } = fresh();
    save.write('slot1', played());
    save.write('auto', played());
    expect(save.list()).toHaveLength(2);
    save.remove('slot1');
    expect(save.list().map((s) => s.slot)).toEqual(['auto']);
  });

  it('history 只存最近 200 条，避免把 localStorage 撑爆', () => {
    const { save } = fresh();
    const state = played();
    state.history = Array.from({ length: HISTORY_LIMIT + 50 }, (_, i) => ({
      chapterId: 'ch04' as const,
      nodeId: `n${i}`,
      text: `第 ${i} 行`,
    }));
    save.write('slot1', state);
    const back = save.read('slot1');
    expect(back?.history).toHaveLength(HISTORY_LIMIT);
    expect(back?.history.at(-1)?.nodeId).toBe(`n${HISTORY_LIMIT + 49}`);
    expect(back?.history[0]?.nodeId).toBe('n50');
  });
});

describe('读档白名单（P0-2 回归）', () => {
  /** 直接往槽里塞一份"玩家手改过"的档 */
  function tampered(flags: Record<string, unknown>) {
    const { storage, save } = fresh();
    const raw = {
      saveVersion: SAVE_VERSION,
      savedAt: 1,
      chapterId: 'ch04',
      nodeId: 'n1',
      playSeconds: 10,
      flags,
      marks: {},
      items: [],
      unlockedCards: [],
      readNodes: [],
      history: [],
      preview: '',
    };
    storage.setItem(SLOT_KEYS.slot1, JSON.stringify(raw));
    return { storage, save };
  }

  it('手改进去的 F5 读回来就被丢掉，再存一遍也写不回去', () => {
    const { storage, save } = tampered({ F4a: 1, F5: 3, F6: 'keep', F7: 'say' });
    const back = save.read('slot1');
    expect(back).not.toBeNull();
    if (!back) return;
    expect(Object.keys(back.flags)).not.toContain('F5');
    expect(Object.keys(back.flags).some((k) => k === 'F4' || k === 'F8')).toBe(false);

    save.write('slot1', back);
    const text = storage.getItem(SLOT_KEYS.slot1) ?? '';
    expect(text).not.toContain('"F5"');
    expect(text).not.toContain('"F4"');
  });

  it('非法的 F7 枚举回落 silent 并 warn，不让人靠拼错白拿结局', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { save } = tampered({ F4a: 0, F6: 'keep', F7: 'shout' });
    const back = save.read('slot1');
    expect(back?.flags.F7).toBe('silent');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('存储不可用', () => {
  it('写失败返回 false 而不是抛错（配额满时玩家还能继续玩）', () => {
    const broken: SaveStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    const save = createSaveService(broken);
    expect(save.write('slot1', played())).toBe(false);
  });
});

describe('列表摘要（T10-1）', () => {
  it('itemsCount / cardsCount 与存档里的条数一致', () => {
    const { save } = fresh();
    save.write('slot1', played());
    const s = save.list()[0] as SaveSummary;
    expect(s.itemsCount).toBe(2);
    expect(s.cardsCount).toBe(1);
  });

  it('手改档里 items 混了非字符串，计数只数字符串（与 toState 同口径）', () => {
    const { storage, save } = fresh();
    save.write('slot1', played());
    const raw = JSON.parse(storage.getItem(SLOT_KEYS.slot1) as string) as Record<string, unknown>;
    raw.items = ['item_hand_torch', 42, null, 'item_stone_edge'];
    raw.unlockedCards = ['card_that_night', 7];
    storage.setItem(SLOT_KEYS.slot1, JSON.stringify(raw));
    const s = save.list()[0] as SaveSummary;
    expect(s.itemsCount).toBe(2);
    expect(s.cardsCount).toBe(1);
  });
});

describe('buildPreview（T10-1）', () => {
  it('取最后一条的首行，且是玩家实际读到的那份文本', () => {
    const s = played();
    s.history.push({ chapterId: 'ch04', nodeId: 'n2', text: '灯一下子涨到眼前，很白。\n声音很大。' });
    expect(buildPreview(s)).toBe('灯一下子涨到眼前，很白。');
  });

  it('首行超长时截断并加省略号', () => {
    const s = played();
    s.history = [{ chapterId: 'ch04', nodeId: 'n', text: '一'.repeat(30) }];
    const preview = buildPreview(s, 24);
    expect(preview).toHaveLength(25);
    expect(preview.endsWith('…')).toBe(true);
  });

  it('没有历史时返回空串（新游戏刚创建、还没有一屏字）', () => {
    expect(buildPreview(createInitialState())).toBe('');
  });
});




describe('解谜进度存档（T8-1）', () => {
  it('写进去再读出来还在', () => {
    const { save } = fresh();
    const s = played();
    s.puzzles = { p1: 3, p6: 2 };
    expect(save.write('slot1', s)).toBe(true);
    expect(save.read('slot1')?.puzzles).toEqual({ p1: 3, p6: 2 });
  });

  it('老档没有 puzzles 时补成空对象，不因缺字段报错', () => {
    const raw = JSON.parse(
      JSON.stringify({
        saveVersion: SAVE_VERSION,
        savedAt: 1767225600000,
        chapterId: 'ch01',
        nodeId: 'n1',
        playSeconds: 0,
        flags: {},
        marks: {},
        items: [],
        unlockedCards: [],
        readNodes: [],
        history: [],
        readChapters: [],
      }),
    );
    const { save, storage: box } = fresh();
    box.setItem(SLOT_KEYS.slot2, JSON.stringify(raw));
    expect(save.read('slot2')?.puzzles).toEqual({});
  });

  it('手改档里的非数字值被丢掉（否则 === 比较永不成立，进度锁死）', () => {
    const { save, storage: box } = fresh();
    const s = played();
    expect(save.write('slot1', s)).toBe(true);
    const raw = JSON.parse(box.getItem(SLOT_KEYS.slot1) as string);
    raw.puzzles = { p1: '3', p2: 2, p3: null };
    box.setItem(SLOT_KEYS.slot1, JSON.stringify(raw));
    expect(save.read('slot1')?.puzzles).toEqual({ p2: 2 });
  });
});

