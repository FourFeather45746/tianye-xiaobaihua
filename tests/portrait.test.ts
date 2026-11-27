/**
 * 情绪标签 → 立绘帧 的解析规则。
 *
 * 这些用例守的是一件事：**表情系统失效时必须能看出来**。
 * 回落 front 是刻意的（缺图不崩），但回落得太安静就等于没做——
 * 所以 source 字段必须准确：'node' 才是编剧写的表情真的生效了，
 * 'fallback' 意味着有人写了标签但这个角色没有那张脸。
 */

import { describe, expect, it } from 'vitest';
import {
  BUILTIN_ALIASES,
  pickMainPortrait,
  pickPortrait,
  pickPresent,
  resolveRoleNames,
} from '../src/core/portrait';
import { createRegistry } from '../src/core/registry';
import { createRoster, findCharacter } from '../src/core/characters';
import type { PortraitMoodsFile } from '../src/core/types';
import moodsJson from '../data/portrait-moods.json';
import manifestJson from '../data/manifest.json';
import charactersJson from '../data/characters.json';

const moods = moodsJson as unknown as PortraitMoodsFile;
/** 用真实名录跑，顺带守住"两套数据不漂" */
const roster = createRoster(charactersJson);

describe('resolveRoleNames', () => {
  it('内置别名：11 岁的家满映射回 jiaman', () => {
    expect(resolveRoleNames('jiaman_11')).toEqual(['jiaman']);
  });

  it('一个镜头两个人：按出现顺序拆开', () => {
    expect(resolveRoleNames('shiyi_then_shiping')).toEqual(['shiyi', 'shiping']);
  });

  it('设计侧给的别名优先于内置别名', () => {
    expect(resolveRoleNames('jiaman_11', { jiaman_11: 'shiyi' })).toEqual(['shiyi']);
  });

  it('重复的说话人只留一次', () => {
    expect(resolveRoleNames('shiyi_then_shiyi')).toEqual(['shiyi']);
  });

  it('内置别名表本身不被调用方改坏', () => {
    resolveRoleNames('jiaman_11', { x: 'y' });
    expect(BUILTIN_ALIASES.jiaman_11).toBe('jiaman');
  });
});

describe('pickPortrait', () => {
  it('剧本写了 mood 且该角色有这张脸 → 用它，source=node', () => {
    const pick = pickPortrait({ speaker: 'jiaman', mood: 'grief' }, moods);
    expect(pick).toEqual({ role: 'jiaman', tag: 'grief', slot: 'expr_3', source: 'node' });
  });

  it('没写 mood → 角色的默认标签，source=default', () => {
    const pick = pickPortrait({ speaker: 'shian' }, moods);
    expect(pick).toEqual({ role: 'shian', tag: 'firm', slot: 'front', source: 'default' });
  });

  it('写了标签但这个角色没有那张脸 → 回落 front，且 source=fallback（不是 node）', () => {
    // jiaman 的 map 只有 calm/shock/grief，没有 tired
    const pick = pickPortrait({ speaker: 'jiaman', mood: 'tired' }, moods);
    expect(pick).toEqual({ role: 'jiaman', tag: 'tired', slot: 'front', source: 'fallback' });
  });

  it('fallback 槽位跟着数据走，不写死 front', () => {
    const shifted: PortraitMoodsFile = { ...moods, fallback: 'expr_2' };
    const pick = pickPortrait({ speaker: 'jiaman', mood: 'tired' }, shifted);
    expect(pick?.slot).toBe('expr_2');
  });

  it('没有 speaker 的客观镜头 → 不出立绘', () => {
    expect(pickPortrait({ mood: 'grief' }, moods)).toBeUndefined();
  });

  it('说话人没有立绘（只活在剪影里）→ 不出立绘，而不是抛错', () => {
    expect(pickPortrait({ speaker: 'grandpa', mood: 'grief' }, moods)).toBeUndefined();
  });

  it('11 岁的家满是独立角色，不会画成 19 岁的脸', () => {
    // 2026-11-18 Ch.5 登记：jiaman_11 从别名表撤出，data 的 aliases 指回自己
    const pick = pickPortrait({ speaker: 'jiaman_11', mood: 'shock' }, moods);
    expect(pick?.role).toBe('jiaman_11');
    expect(pick?.slot).toBe('expr_2');
  });

  it('一个镜头两个人 → 只画第一个（一行文本只能配一张脸）', () => {
    const pick = pickPortrait({ speaker: 'shiyi_then_shiping' }, moods);
    expect(pick?.role).toBe('shiyi');
  });

  it('8 个角色都能算出至少一帧（数据与映射表对得上）', () => {
    for (const role of Object.keys(moods.roles ?? {})) {
      const pick = pickPortrait({ speaker: role }, moods);
      expect(pick, `${role} 没有默认帧`).toBeDefined();
      expect(pick?.slot).toBeTruthy();
    }
  });
});

describe('facing（T5.1 §F3）', () => {
  it('facing=back → 用背面帧，source=facing', () => {
    const pick = pickPortrait({ speaker: 'jiaman', facing: 'back' }, moods);
    expect(pick).toEqual({ role: 'jiaman', tag: 'calm', slot: 'back', source: 'facing' });
  });

  it('facing=back 时忽略 mood（背面没有表情）', () => {
    const withMood = pickPortrait({ speaker: 'jiaman', facing: 'back', mood: 'grief' }, moods);
    const without = pickPortrait({ speaker: 'jiaman', facing: 'back' }, moods);
    expect(withMood).toEqual(without);
    expect(withMood?.slot).toBe('back');
  });

  it('facing=front 与不写 facing 等价', () => {
    expect(pickPortrait({ speaker: 'jiaman', facing: 'front', mood: 'grief' }, moods)).toEqual(
      pickPortrait({ speaker: 'jiaman', mood: 'grief' }, moods),
    );
  });

  it('registry 能把 back 拼成背面图路径（manifest 里 back 是独立字段，不在 exprs 里）', () => {
    const registry = createRegistry(manifestJson, 'assets/');
    expect(registry.portraitUrl('jiaman', 'back')).toBe('assets/portraits/jiaman/back.webp');
    expect(registry.portraitUrl('jiaman', 'expr_3')).toBe('assets/portraits/jiaman/expr_3.webp');
  });

  it('没有背面图的角色仍然返回 front（缺图由视图层回落，不在 core 里崩）', () => {
    const trimmed = {
      ...manifestJson,
      portraits: {
        jiaman: { front: 'portraits/jiaman/front.webp', exprs: {} },
      },
    };
    const registry = createRegistry(trimmed, 'assets/');
    expect(registry.portraitUrl('jiaman', 'back')).toBe('assets/portraits/jiaman/front.webp');
  });
});

describe('pickPortrait 的 noPortrait 分支（T5.1 §F1）', () => {
  it('noPortrait=true → 这一屏不出主立绘', () => {
    expect(pickMainPortrait({ speaker: 'shiyi', noPortrait: true }, moods)).toBeUndefined();
  });

  it('noPortrait=false 等同没写（不报错、照常出图）', () => {
    const pick = pickMainPortrait({ speaker: 'shiyi', noPortrait: false }, moods);
    expect(pick?.role).toBe('shiyi');
  });

  it('noPortrait 不影响在场者：主立绘没有，present 照画', () => {
    expect(pickMainPortrait({ speaker: 'shiyi', noPortrait: true }, moods)).toBeUndefined();
    const present = pickPresent(
      { speaker: 'shiyi', present: [{ role: 'oldman' }] },
      moods,
      roster,
    );
    expect(present.picks).toHaveLength(1);
    expect(present.skipped).toEqual([]);
  });
});

describe('pickPresent（T5.1 §F2 / T5.2 §1.3）', () => {
  it('正常在场者：默认标签 + 映射槽位，source=present', () => {
    const result = pickPresent({ speaker: 'shiyi', present: [{ role: 'oldman' }] }, moods, roster);
    expect(result.picks).toHaveLength(1);
    expect(result.picks[0]).toMatchObject({
      role: 'oldman',
      source: 'present',
      index: 0,
      slot: 'front',
    });
  });

  it('在场者写了 mood 并且有这张脸 → 用它（老头 grief 是 expr_2）', () => {
    const result = pickPresent(
      { speaker: 'shiyi', present: [{ role: 'oldman', mood: 'grief' }] },
      moods,
      roster,
    );
    expect(result.picks[0]?.slot).toBe('expr_2');
    expect(result.picks[0]?.source).toBe('present');
  });

  it('在场者写了 mood 但没这张脸 → source=present-fallback（探针能看出回落）', () => {
    // oldman 的 map 只有 grief / firm，没有 wild
    const result = pickPresent(
      { speaker: 'shiyi', present: [{ role: 'oldman', mood: 'wild' }] },
      moods,
      roster,
    );
    expect(result.picks[0]).toMatchObject({ slot: 'front', source: 'present-fallback' });
  });

  it('角色名写错 → 不画，报 unknown-role（渲染层据此只 warn 一次）', () => {
    const result = pickPresent({ speaker: 'shiyi', present: [{ role: 'oldmam' }] }, moods, roster);
    expect(result.picks).toEqual([]);
    expect(result.skipped).toEqual([{ role: 'oldmam', reason: 'unknown-role', index: 0 }]);
  });

  it('剪影人物（名录里有、没立绘）→ 放行但跳过，reason=no-portrait 且带中文名', () => {
    const result = pickPresent({ speaker: 'shiyi', present: [{ role: 'grandpa' }] }, moods, roster);
    expect(result.picks).toEqual([]);
    expect(result.skipped).toEqual([
      { role: 'grandpa', name: '姥姥姥爷', reason: 'no-portrait', index: 0 },
    ]);
  });

  it('世遗少年套已出 front（2026-11-16）→ 不再走 no-portrait，能画出来', () => {
    // 少年套刚入库时 portrait 还是 null；现在 front 到货，他是有立绘的角色了。
    // 这条断言跟着数据走：角色一入表，就必须在立绘表和情绪映射表里都能查到。
    const result = pickPresent(
      { speaker: 'shiyi', present: [{ role: 'shiyi_young' }] },
      moods,
      roster,
    );
    expect(result.skipped[0]?.reason).not.toBe('no-portrait');
    expect(result.picks).toHaveLength(1);
    expect(result.picks[0]?.role).toBe('shiyi_young');
  });

  it('还在等图的剪影人物 → 走 no-portrait，而不是当成错字', () => {
    // 保留这条机制本身的覆盖：名录里有、立绘表里没有 → 放行但跳过
    const withNull = roster.entries.filter((e) => e.portrait === null);
    expect(withNull.length).toBeGreaterThan(0);
    const target = withNull[0]!;
    const result = pickPresent(
      { speaker: 'shiyi', present: [{ role: target.id }] },
      moods,
      roster,
    );
    expect(result.picks).toEqual([]);
    expect(result.skipped[0]).toMatchObject({ reason: 'no-portrait', name: target.name });
  });

  it('把说话人自己写进 present → 忽略', () => {
    const result = pickPresent({ speaker: 'shiyi', present: [{ role: 'shiyi' }] }, moods, roster);
    expect(result.picks).toEqual([]);
    expect(result.skipped[0]?.reason).toBe('same-as-speaker');
  });

  it('11 岁的家满与 19 岁的家满是两个人，可以同屏（不再是别名）', () => {
    const result = pickPresent({ speaker: 'jiaman_11', present: [{ role: 'jiaman' }] }, moods, roster);
    expect(result.picks.map((p) => p.role)).toEqual(['jiaman']);
    expect(result.skipped).toEqual([]);
  });

  it('同一个人写进 present 仍然只画一张脸（别名归一后再比）', () => {
    const result = pickPresent({ speaker: 'jiaman_11', present: [{ role: 'jiaman_11' }] }, moods, roster);
    expect(result.picks).toEqual([]);
    expect(result.skipped[0]?.reason).toBe('same-as-speaker');
  });

  it('最多两个：第三个进 skipped（R16 会在构建期先拦下来）', () => {
    const result = pickPresent(
      {
        speaker: 'shiyi',
        present: [{ role: 'oldman' }, { role: 'baihua' }, { role: 'shiping' }],
      },
      moods,
      roster,
    );
    expect(result.picks).toHaveLength(2);
    expect(result.skipped).toEqual([
      { role: 'shiping', name: '世平', reason: 'over-limit', index: 2 },
    ]);
  });

  it('没有 present 字段 → 空结果，不是 undefined', () => {
    expect(pickPresent({ speaker: 'jiaman' }, moods, roster)).toEqual({ picks: [], skipped: [] });
  });

  it('同一个角色写两遍只画一次', () => {
    const result = pickPresent(
      { speaker: 'shiyi', present: [{ role: 'oldman' }, { role: 'oldman' }] },
      moods,
      roster,
    );
    expect(result.picks).toHaveLength(1);
  });
});

describe('角色名录（T5.2 §1）', () => {
  it('真实名录里 10 个有立绘的角色都在立绘表里（两套数据不漂）', () => {
    // 8 角色 × 4 张 ＋ 世遗少年套 ＋ 11 岁家满 = 10 个有立绘的角色
    // （2026-11-16 少年套入库；2026-11-18 Ch.5 登记 jiaman_11）
    const withPortrait = roster.entries.filter((e) => e.portrait !== null);
    expect(withPortrait).toHaveLength(12);
    for (const entry of withPortrait) {
      expect(Object.keys(moods.roles)).toContain(entry.portrait);
    }
  });

  it('findCharacter 认别名，且 characters.json 的别名覆盖旧的', () => {
    // 11 岁家满已从别名表撤出（他现在是独立角色），data 的别名优先于 core 内置的
    expect(findCharacter(roster, 'jiaman_11')?.id).toBe('jiaman_11');
    expect(findCharacter(roster, 'jiaman_11', { jiaman_11: 'jiaman' })?.id).toBe('jiaman');
    expect(findCharacter(roster, 'oldmam')).toBeUndefined();
  });

  it('名录自检：id 重复直接抛错（否则"谁存在"取决于查哪一条）', () => {
    expect(() =>
      createRoster({
        characters: [
          { id: 'a', name: '甲', portrait: null },
          { id: 'a', name: '乙', portrait: null },
        ],
      }),
    ).toThrow(/重复/);
  });

  it('名录自检：别名指向不存在的角色直接抛错', () => {
    expect(() =>
      createRoster({
        characters: [{ id: 'a', name: '甲', portrait: null }],
        aliases: { b: 'nobody' },
      }),
    ).toThrow(/不存在/);
  });
});
