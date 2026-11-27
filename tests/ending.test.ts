// @vitest-environment node
/**
 * T9-1 结局判定测试。
 *
 * 两个原则：
 * 1. **表驱动、穷举不采样**——施工图 §6.3 是一张六格决策表加一道 E5 门槛，
 *    穷举 243 种组合（F6 × F7 × F3 × 物证件数）比随手挑几个用例可靠得多：
 *    采样只会验证"我想到的那几条"，穷举验证"表本身没洞"。
 * 2. **期望值另写一遍**——断言里那套判定用 switch 按格子列举，故意不复用
 *    resolveEnding 的 if 链，这样"顺序写反了""E5 放后面了"这类错才会被抓住。
 */
import { describe, expect, it } from 'vitest';

import { applyEndingMarks, endingMeta, indexEndings, resolveEnding } from '../src/core/ending';
import { createInitialState, derive } from '../src/core/state';
import type { EndingId, EndingMeta, RuntimeState } from '../src/core/types';

import endings from '../data/endings.json';

const TABLE = endings.endings as EndingMeta[];

/** 造一个只改指定 flag / 物证件数的 state */
function make(
  flags: Partial<RuntimeState['flags']> = {},
  itemCount = 0,
): RuntimeState {
  const s = createInitialState();
  return {
    ...s,
    flags: { ...s.flags, ...flags },
    items: Array.from({ length: itemCount }, (_, i) => `item_dummy_${i}`),
  };
}

/** 另写一遍的期望值：按施工图 §6.3 的格子列举，不抄 resolveEnding 的写法 */
function expected(
  f6: string,
  f7: string,
  f3: string,
  itemCount: number,
  tier: number,
): EndingId {
  if (itemCount === 24 && tier === 3 && f3 === 'light' && f7 === 'say') return 'E5';
  switch (f6) {
    case 'keep':
      switch (f7) {
        case 'silent':
          return 'E3';
        case 'say':
        case 'write':
          return 'E1';
        default:
          throw new Error(`未知 F7=${f7}`);
      }
    case 'sell':
    case 'idle':
      switch (f7) {
        case 'silent':
          return 'E2';
        case 'say':
        case 'write':
          return 'E4';
        default:
          throw new Error(`未知 F7=${f7}`);
      }
    default:
      throw new Error(`未知 F6=${f6}`);
  }
}

describe('resolveEnding：六格矩阵', () => {
  const F6 = ['keep', 'sell', 'idle'] as const;
  const F7 = ['say', 'write', 'silent'] as const;

  for (const f6 of F6) {
    for (const f7 of F7) {
      const want =
        f6 === 'keep'
          ? f7 === 'silent'
            ? 'E3'
            : 'E1'
          : f7 === 'silent'
            ? 'E2'
            : 'E4';
      it(`F6=${f6} × F7=${f7} → ${want}`, () => {
        expect(resolveEnding(make({ F6: f6, F7: f7, F3: 'stone' }))).toBe(want);
      });
    }
  }

  it('sell 与 idle 走同一个结局（地的归属只分"留/不留"，不细分卖与荒）', () => {
    expect(resolveEnding(make({ F6: 'sell', F7: 'say' }))).toBe(
      resolveEnding(make({ F6: 'idle', F7: 'say' })),
    );
    expect(resolveEnding(make({ F6: 'sell', F7: 'silent' }))).toBe(
      resolveEnding(make({ F6: 'idle', F7: 'silent' })),
    );
  });
});

describe('resolveEnding：E5 的门槛', () => {
  it('E5 正例：满物证 + F5=3 + F3=light + F7=say', () => {
    expect(resolveEnding(make({ F3: 'light', F6: 'keep', F7: 'say' }, 24))).toBe('E5');
  });

  it('E5 覆盖 E1（F6=keep 也会判成 E5）', () => {
    const e5 = make({ F3: 'light', F6: 'keep', F7: 'say' }, 24);
    expect(resolveEnding(e5)).toBe('E5');
    expect(expected('keep', 'say', 'light', 24, 3)).toBe('E5');
  });

  it('E5 覆盖 E4（F6=sell 也会判成 E5）', () => {
    expect(resolveEnding(make({ F3: 'light', F6: 'sell', F7: 'say' }, 24))).toBe('E5');
  });

  it('物证 23 件（F5=3 但没凑满）→ 不是 E5', () => {
    expect(resolveEnding(make({ F3: 'light', F6: 'keep', F7: 'say' }, 23))).toBe('E1');
  });

  it('F3=stone（记错了那件物证）→ 不是 E5', () => {
    expect(resolveEnding(make({ F3: 'stone', F6: 'keep', F7: 'say' }, 24))).toBe('E1');
  });

  it('F7=write（写下来但不署名，E5 只认当众说）→ 不是 E5', () => {
    expect(resolveEnding(make({ F3: 'light', F6: 'keep', F7: 'write' }, 24))).toBe('E1');
  });
});

describe('resolveEnding：纯函数性', () => {
  it('不改入参', () => {
    const s = make({ F6: 'keep', F7: 'say' }, 24);
    const before = JSON.stringify(s);
    resolveEnding(s);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('同一 state 连判两次结果一样', () => {
    const s = make({ F6: 'idle', F7: 'write' }, 12);
    expect(resolveEnding(s)).toBe(resolveEnding(s));
  });
});

describe('endingMeta：元数据', () => {
  it('表里五条齐全且 id 与 EndingId 对得上', () => {
    expect(TABLE).toHaveLength(5);
    expect(TABLE.map((m) => m.id).sort()).toEqual(['E1', 'E2', 'E3', 'E4', 'E5']);
    for (const meta of TABLE) {
      expect(meta.name.length).toBeGreaterThan(0);
      expect(meta.summary.length).toBeGreaterThan(0);
    }
  });

  it('只有 E5 是隐藏结局', () => {
    const hidden = TABLE.filter((m) => m.hidden).map((m) => m.id);
    expect(hidden).toEqual(['E5']);
  });

  it('能按 id 取到那一条', () => {
    expect(endingMeta('E3', { E3: TABLE[2]! }).name).toBe('守碑');
  });

  it('真实数据走一遍：数组 → indexEndings → endingMeta', () => {
    const table = indexEndings(TABLE);
    expect(Object.keys(table).sort()).toEqual(['E1', 'E2', 'E3', 'E4', 'E5']);
    expect(endingMeta('E3', table).name).toBe('守碑');
    expect(endingMeta('E5', table).hidden).toBe(true);
    // 转换链路上不能丢字段：summary 也要原样带过来
    expect(endingMeta('E1', table).summary).toBe('立了块无字的石头，地重新种上荠菜。');
  });

  it('indexEndings 遇到重复 id 要抛', () => {
    const dup = [TABLE[0]!, { ...TABLE[0]!, name: '重复' }];
    expect(() => indexEndings(dup)).toThrow(/结局 id 重复：E1/);
  });

  it('表里缺这条要抛（而不是返回 undefined）', () => {
    expect(() => endingMeta('E5', {})).toThrow(/没有 E5/);
  });

  it('表里这条的 id 写串了要抛', () => {
    const broken: Record<string, EndingMeta> = {
      E1: { id: 'E2', name: '错', hidden: false, summary: '错' },
    };
    expect(() => endingMeta('E1', broken)).toThrow(/写成了 E2/);
  });
});

describe('applyEndingMarks：归档标记', () => {
  it('M15 记地怎么处置、M18 记那夜的物证、M19 记真相怎么说', () => {
    const s = applyEndingMarks(make({ F6: 'keep', F3: 'stone', F7: 'write' }));
    expect(s.marks.M15).toBe('keep');
    expect(s.marks.M18).toBe('stone');
    expect(s.marks.M19).toBe('write');
  });

  it('M16：F5=3 时 planted，否则 notPlanted', () => {
    expect(applyEndingMarks(make({}, 24)).marks.M16).toBe('planted');
    expect(applyEndingMarks(make({}, 17)).marks.M16).toBe('notPlanted');
  });

  it('M17：F8≥1 时 together，否则 alone', () => {
    expect(applyEndingMarks(make({ F8a: 1, F8b: 0 })).marks.M17).toBe('together');
    expect(applyEndingMarks(make({ F8a: 1, F8b: 1 })).marks.M17).toBe('together');
    expect(applyEndingMarks(make({ F8a: 0, F8b: 0 })).marks.M17).toBe('alone');
  });

  it('返回新 state，不改入参', () => {
    const s = make({ F6: 'sell' });
    const before = JSON.stringify(s);
    const next = applyEndingMarks(s);
    expect(JSON.stringify(s)).toBe(before);
    expect(next).not.toBe(s);
  });

  it('不覆盖玩家一路选出来的 M01–M14', () => {
    const s = make({ F6: 'keep', F3: 'light', F7: 'say' });
    s.marks = { M01: 'pole', M13: 'keep', M14: 'say' };
    const next = applyEndingMarks(s);
    expect(next.marks.M01).toBe('pole');
    expect(next.marks.M13).toBe('keep');
    expect(next.marks.M14).toBe('say');
  });

  it('M15–M19 是派生值，每次调用都刷新（防二周目读到旧变体）', () => {
    const s = make({ F6: 'sell', F3: 'hand', F7: 'write' });
    s.marks = { M15: 'keep', M18: 'light' }; // 故意放上一轮的旧值
    const next = applyEndingMarks(s);
    expect(next.marks.M15).toBe('sell'); // 不是 'keep'
    expect(next.marks.M18).toBe('hand'); // 不是 'light'
  });

  it('归档标记的词与 memoryMarks 的声明域对齐', async () => {
    const nodes = (await import('../data/script/decision-nodes.json')) as unknown as {
      memoryMarks: Record<string, string[]>;
    };
    const s = applyEndingMarks(make({ F6: 'keep', F3: 'light', F7: 'say', F8a: 1 }, 24));
    for (const key of ['M15', 'M16', 'M17', 'M18', 'M19'] as const) {
      const allowed = nodes.memoryMarks[key];
      expect(allowed, `${key} 没有在 memoryMarks 里声明`).toBeTruthy();
      expect(allowed!).toContain(s.marks[key]!);
    }
  });
});

describe('穷举覆盖表：F6 × F7 × F3 × 物证件数 = 243 行', () => {
  const F6 = ['keep', 'sell', 'idle'] as const;
  const F7 = ['say', 'write', 'silent'] as const;
  const F3 = ['light', 'stone', 'hand'] as const;
  // 覆盖 F5 五档的边界：0–5→0、6–11→1、12–17→2、18–24→3
  const COUNTS = [0, 5, 6, 11, 12, 17, 18, 23, 24] as const;

  function tierOf(n: number): number {
    // 不自己再写一份分档：直接用 derive 算出来的 F5（它已被 state.test.ts 单独测过）
    return derive(make({}, n)).F5;
  }

  const rows: { key: string; got: EndingId; want: EndingId }[] = [];
  for (const f6 of F6) {
    for (const f7 of F7) {
      for (const f3 of F3) {
        for (const n of COUNTS) {
          const s = make({ F6: f6, F7: f7, F3: f3 }, n);
          rows.push({
            key: `F6=${f6} F7=${f7} F3=${f3} items=${n}`,
            got: resolveEnding(s),
            want: expected(f6, f7, f3, n, tierOf(n)),
          });
        }
      }
    }
  }

  it('243 行逐行一致', () => {
    expect(rows).toHaveLength(243);
    const bad = rows.filter((r) => r.got !== r.want);
    expect(bad.map((r) => `${r.key} got=${r.got} want=${r.want}`)).toEqual([]);
  });

  it('五个结局都至少被命中一次（表没漏格）', () => {
    const hit = new Set(rows.map((r) => r.got));
    expect([...hit].sort()).toEqual(['E1', 'E2', 'E3', 'E4', 'E5']);
  });

  it('E5 只出现在 items=24 + F3=light + F7=say 那 3 行', () => {
    const e5 = rows.filter((r) => r.got === 'E5');
    expect(e5).toHaveLength(3);
    for (const r of e5) {
      expect(r.key).toContain('items=24');
      expect(r.key).toContain('F3=light');
      expect(r.key).toContain('F7=say');
    }
  });
});
