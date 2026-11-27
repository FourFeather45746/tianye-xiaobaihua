/**
 * state.ts 的单测：12 组，对应任务书 §6 的 state 部分。
 *
 * 这里刻意不断言"实现细节"，只断言**外部能观察到的事实**：
 * 初始值、派生值、写变量的合法性、门禁、物证去重、卡解锁。
 * 因为这些是 T4 之后所有剧本都踩在上面的地面，地面错了上面全歪。
 */
import { describe, expect, it } from 'vitest';
import { ScriptDataError } from '../src/core/errors';
import {
  addPlayTime,
  applyGrants,
  applySet,
  canChoose,
  createInitialState,
  derive,
  PUZZLE_RANGES,
  recordVisit,
  resolveLines,
  truthTier,
  unlockCards,
  writePuzzle,
} from '../src/core/state';
import type { CardDef, Choice, ScriptNode } from '../src/core/types';

const node = (over: Partial<ScriptNode> = {}): ScriptNode => ({
  id: 'n_test',
  chapter: 'prologue',
  scene: 's01_empty_house',
  type: 'line',
  lines: ['一行字'],
  ...over,
});

describe('初始状态', () => {
  it('照抄任务书的初始值表，一项都不能自作主张', () => {
    const s = createInitialState();
    expect(s.flags).toEqual({
      F1: false,
      F2: false,
      // 1969 那一夜玩家什么也没看见，所以是 light 而不是新增一个 'none'
      F3: 'light',
      F4a: 0,
      F4b: 0,
      F6: 'idle',
      // 不能默认 say：E5 的条件之一是"当众说出来"，默认 say 等于白送
      F7: 'silent',
      F8a: 0,
      F8b: 0,
    });
    expect(s.saveVersion).toBe(1);
    expect(s.chapterId).toBe('prologue');
    expect(s.nodeId).toBe('');
    expect(s.marks).toEqual({});
    expect(s.items).toEqual([]);
    expect(s.unlockedCards).toEqual([]);
    expect(s.readNodes).toEqual([]);
    expect(s.history).toEqual([]);
    expect(s.playSeconds).toBe(0);
  });
});

describe('派生值', () => {
  it('F5 按物证件数分档：0–5→0、6–11→1、12–17→2、18–24→3', () => {
    const cases: Array<[number, 0 | 1 | 2 | 3]> = [
      [0, 0],
      [5, 0],
      [6, 1],
      [11, 1],
      [12, 2],
      [17, 2],
      [18, 3],
      [24, 3],
    ];
    for (const [n, expected] of cases) expect(truthTier(n), `${n} 件`).toBe(expected);
  });

  it('F4 = F4a + F4b，F8 = F8a + F8b，F5 由物证算出', () => {
    const s = createInitialState();
    s.flags.F4a = 1;
    s.flags.F8b = 1;
    s.items = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(derive(s)).toEqual({ F5: 1, F4: 1, F8: 1 });
  });

  it('derive 不改入参（纯函数，冻结了也要能跑）', () => {
    const s = createInitialState();
    s.flags.F4a = 1;
    const before = JSON.stringify(s);
    Object.freeze(s.flags);
    Object.freeze(s.items);
    derive(s);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('applySet', () => {
  it('返回新对象，不原地改', () => {
    const s = createInitialState();
    const next = applySet(s, { F1: true, M01: 'pole' });
    expect(next).not.toBe(s);
    expect(s.flags.F1).toBe(false);
    expect(next.flags.F1).toBe(true);
    expect(next.marks.M01).toBe('pole');
  });

  it('写派生值 F4/F5/F8 抛错，并带上节点 id', () => {
    for (const key of ['F4', 'F5', 'F8'] as const) {
      expect(() => applySet(createInitialState(), { [key]: 1 }, 'B01')).toThrow(ScriptDataError);
      try {
        applySet(createInitialState(), { [key]: 1 }, 'B01');
      } catch (e) {
        expect((e as ScriptDataError).message).toContain('B01');
        expect((e as ScriptDataError).nodeId).toBe('B01');
      }
    }
  });

  it('M07 已启用（2026-11-16）：B07 专用，写进去不再抛错', () => {
    // M07 曾是废弃空号。B07 改成「记住哪件物证」后只写 F3，而 variants 只能挂 M 标记：
    // F3 没有 M 搭档，三个选项会读到一字不差同一段。M07 因此启用，取值 light / stone / hand。
    // 取值域由 decision-nodes.json 的 memoryMarks 管（R2 校验），运行时不再维护一份。
    const state = applySet(createInitialState(), { M07: 'light' }, 'B07');
    expect(state.marks.M07).toBe('light');
  });

  it('值类型不对抛错（F1 只能布尔、F6 只能三档、F4a 只能 0/1）', () => {
    expect(() => applySet(createInitialState(), { F1: 'yes' as unknown as boolean })).toThrow(ScriptDataError);
    expect(() => applySet(createInitialState(), { F6: 'burn' as unknown as 'keep' })).toThrow(ScriptDataError);
    expect(() => applySet(createInitialState(), { F4a: 2 })).toThrow(ScriptDataError);
  });
});

describe('门禁 canChoose', () => {
  it('无 requires 直接通过', () => {
    expect(canChoose(createInitialState(), { text: 'a', next: 'x' })).toEqual({ ok: true });
  });

  it('eq 不满足时把 choice.hint 原样交给 UI', () => {
    const c: Choice = {
      text: '说',
      next: 'x',
      requires: { flag: 'F7', op: 'eq', value: 'say' },
      hint: '你还不知道能说什么。',
    };
    expect(canChoose(createInitialState(), c)).toEqual({ ok: false, hint: '你还不知道能说什么。' });
  });

  it('gte 用在布尔变量上抛错；用在数值上正常比较', () => {
    const bad: Choice = { text: 'a', next: 'x', requires: { flag: 'F1', op: 'gte', value: 1 } };
    expect(() => canChoose(createInitialState(), bad)).toThrow(/不是数值变量/);

    const s = createInitialState();
    s.items = Array.from({ length: 12 }, (_, i) => `item_${i}`);
    const good: Choice = { text: 'b', next: 'x', requires: { flag: 'F5', op: 'gte', value: 2 } };
    expect(canChoose(s, good).ok).toBe(true);
    const tooHigh: Choice = { text: 'c', next: 'x', requires: { flag: 'F5', op: 'gte', value: 3 } };
    expect(canChoose(s, tooHigh).ok).toBe(false);
  });
});

describe('物证与真相卡', () => {
  it('同一物证重复授予不重复计数', () => {
    const once = applyGrants(createInitialState(), ['item_hand_torch']);
    const twice = applyGrants(once, ['item_hand_torch', 'item_hand_torch']);
    expect(twice.items).toEqual(['item_hand_torch']);
  });

  it('配对缺一件不解锁，两件齐了才解锁', () => {
    const cards: Record<string, CardDef> = {
      card_that_night: { id: 'card_that_night', name: '那一夜', pair: ['item_hand_torch', 'item_stone_edge'], text: '' },
    };
    const one = createInitialState();
    one.items = ['item_hand_torch'];
    expect(unlockCards(one, ['card_that_night'], cards).unlockedCards).toEqual([]);

    const two = createInitialState();
    two.items = ['item_hand_torch', 'item_stone_edge'];
    expect(unlockCards(two, ['card_that_night'], cards).unlockedCards).toEqual(['card_that_night']);
  });
});

describe('记录与计时', () => {
  it('recordVisit 追加 history、记 readNodes，并把选择一起写进记录', () => {
    const s = recordVisit(createInitialState(), node({ id: 'm2_choice' }), '打开');
    expect(s.readNodes).toEqual(['m2_choice']);
    expect(s.history).toHaveLength(1);
    expect(s.history[0]?.choice).toBe('打开');
    expect(s.nodeId).toBe('m2_choice');
  });

  it('addPlayTime 忽略负数与 NaN，别让计时器写坏存档', () => {
    const s = createInitialState();
    expect(addPlayTime(s, -5)).toBe(s);
    expect(addPlayTime(s, Number.NaN)).toBe(s);
    expect(addPlayTime(s, 1.5).playSeconds).toBe(1.5);
  });
});

describe('resolveLines：记忆选择真正生效的地方', () => {
  const withVariants = node({
    lines: ['（兜底）天暗下来了。'],
    variants: {
      M01: { pole: ['（扁担）肩上压出一道红印。'], cough: ['（咳）咳得不高，像怕吵着谁。'] },
      M03: { pole: ['（另一处）水没打上来。'] },
    },
  });

  it('有 variants 且标记命中 → 返回变体文本', () => {
    expect(resolveLines(withVariants, { M01: 'pole' })).toEqual(['（扁担）肩上压出一道红印。']);
  });

  it('有 variants 但标记未命中（值不在表里）→ 回退 lines', () => {
    expect(resolveLines(withVariants, { M01: 'steps' })).toEqual(['（兜底）天暗下来了。']);
  });

  it('有 variants 但根本没有该标记 → 回退 lines', () => {
    expect(resolveLines(withVariants, { M06: 'shout' })).toEqual(['（兜底）天暗下来了。']);
  });

  it('无 variants → 返回 lines', () => {
    expect(resolveLines(node({ lines: ['普通一句'] }), { M01: 'pole' })).toEqual(['普通一句']);
  });

  it('多个标记都能命中 → 取 variants 里声明顺序第一个（不是按 marks 的顺序）', () => {
    // M01 声明在前，M03 声明在后；两个都命中时该给 M01 的文本
    expect(resolveLines(withVariants, { M01: 'pole', M03: 'pole' })).toEqual(['（扁担）肩上压出一道红印。']);
    // 反过来：只有 M03 命中时，才轮到 M03
    expect(resolveLines(withVariants, { M06: 'shout', M03: 'pole' })).toEqual(['（另一处）水没打上来。']);
  });

  it('返回值就是常驻数组本身：同一次调用两次拿到同一个引用（不 copy、不新建）', () => {
    const marks = { M01: 'pole' } as const;
    const a = resolveLines(withVariants, marks);
    const b = resolveLines(withVariants, marks);
    expect(a).toBe(b);
    expect(a).toBe(withVariants.variants?.M01?.pole);
  });
});

describe('解谜进度 writePuzzle（T8-1）', () => {
  it('写进 puzzles，不碰 flags', () => {
    const s = createInitialState();
    const next = writePuzzle(s, 'p1', 3);
    expect(next.puzzles.p1).toBe(3);
    expect(next.flags).toEqual(s.flags);
    expect(next.marks).toEqual(s.marks);
  });

  it('同值写入返回同一个对象（下游按引用短路）', () => {
    const s = writePuzzle(createInitialState(), 'p2', 2);
    expect(writePuzzle(s, 'p2', 2)).toBe(s);
    expect(writePuzzle(s, 'p2', 3)).not.toBe(s);
  });

  it('不同键互不覆盖', () => {
    let s = writePuzzle(createInitialState(), 'p1', 1);
    s = writePuzzle(s, 'p6', 2);
    expect(s.puzzles).toEqual({ p1: 1, p6: 2 });
  });

  it('不修改原 state（不可变）', () => {
    const s = createInitialState();
    writePuzzle(s, 'p3', 1);
    expect(s.puzzles).toEqual({});
  });

  it('白名单表覆盖 p1–p6，且 p6 从 1 起（0 表示没看过）', () => {
    expect(Object.keys(PUZZLE_RANGES)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    expect(PUZZLE_RANGES.p6?.min).toBe(1);
    expect(PUZZLE_RANGES.p2?.max).toBe(4);
  });
});


