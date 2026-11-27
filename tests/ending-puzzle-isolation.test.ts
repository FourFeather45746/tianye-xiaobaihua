import { describe, expect, it } from 'vitest';
import { resolveEnding } from '../src/core/ending';
import { createInitialState, derive, writePuzzle } from '../src/core/state';
import type { RuntimeState } from '../src/core/types';

/**
 * 解谜与结局的隔离（T-2 / 红线一）。
 *
 * 这条红线值得单独一个文件：P1–P6 是"你在这一小段里做了什么"，
 * F1–F8 / M01–M19 是"你这一辈子是怎么过来的"。两者一旦串了，
 * 最坏的形态不是崩，而是**悄悄把隐藏结局的门槛顶穿**——
 * `items.length` 就是 F5，多授一件物证，E5 就永远出不来，而没有任何报错。
 *
 * 所以这里测两件事：
 *   ① 同样的 F/M/物证，配上任何解谜进度，结局必须一样；
 *   ② 解谜进度只待在 `state.puzzles` 里，不许漏进 flags / marks。
 */
function base(): RuntimeState {
  const s = createInitialState();
  return {
    ...s,
    flags: { ...s.flags, F1: true, F2: true, F3: 'light', F6: 'keep', F7: 'say' },
    marks: { ...s.marks },
    items: [],
  };
}

/** 把 P1–P6 全拨到不同档位，模拟"玩家做了/没做"的各种组合 */
const PUZZLE_SETS: Record<string, number>[] = [
  {},
  { p1: 5 },
  { p2: 4, p3: 3, p4: 5, p5: 3, p6: 3 },
  { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 1 },
];

describe('解谜不参与结局判定（T-2）', () => {
  it('解谜进度取任何值，resolveEnding 结果都不变', () => {
    const baseline = resolveEnding(base());
    for (const puzzles of PUZZLE_SETS) {
      const s: RuntimeState = { ...base(), puzzles: { ...puzzles } };
      expect(resolveEnding(s), JSON.stringify(puzzles)).toBe(baseline);
    }
  });

  it('derive() 的八个派生值与解谜无关', () => {
    const a = derive({ ...base(), puzzles: {} });
    const b = derive({ ...base(), puzzles: { p1: 5, p2: 4, p3: 3, p4: 5, p5: 3, p6: 3 } });
    expect(b).toEqual(a);
  });

  it('writePuzzle 不碰 flags / marks / items', () => {
    const before = { ...base(), puzzles: {} };
    const after = writePuzzle(before, 'p1', 5);
    expect(after.flags).toEqual(before.flags);
    expect(after.marks).toEqual(before.marks);
    expect(after.items).toEqual(before.items);
    expect(after.puzzles).toEqual({ p1: 5 });
    // 而且原对象没被改（纯函数，存档线程里靠这个）
    expect(before.puzzles).toEqual({});
  });

  it('解谜键不会以任何形式出现在 flags / marks 里', () => {
    let s: RuntimeState = { ...base(), puzzles: {} };
    for (const [id, value] of [
      ['p1', 5],
      ['p2', 4],
      ['p3', 3],
      ['p4', 5],
      ['p5', 3],
      ['p6', 2],
    ] as const) {
      s = writePuzzle(s, id, value);
    }
    const keys = [...Object.keys(s.flags), ...Object.keys(s.marks)];
    expect(keys.filter((k) => /^p[1-6]$/.test(k))).toEqual([]);
  });

  it('物证件数与 F5 的档位关系没被解谜动过（E5 的门槛还活着）', () => {
    // 24 件 → F5=3；少一件就到不了 E5 的条件，这是结局设计的硬边界
    const full: RuntimeState = { ...base(), items: Array.from({ length: 24 }, (_, i) => `item_${i}`) };
    expect(derive(full).F5).toBe(3);
    const withPuzzles: RuntimeState = { ...full, puzzles: { p1: 5, p4: 5 } };
    expect(derive(withPuzzles).F5).toBe(3);
    expect(withPuzzles.items.length).toBe(24);
  });
});
