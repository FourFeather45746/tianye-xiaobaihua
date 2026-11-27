/**
 * script-player.ts 的单测：11 组，对应任务书 §6 的 player 部分。
 *
 * 用的是 tests/fixtures/script/mini.json 那个 7 节点的迷你剧本——
 * 真实剧本 T4 才交付，这里只需要"够小到能背下来"的两章链路。
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ScriptDataError } from '../src/core/errors';
import { buildNodeIndex, ScriptPlayer, type NodeIndex, type TimerHandle } from '../src/core/script-player';
import { createInitialState } from '../src/core/state';
import type { CardDef, ChapterDef, ChaptersFile, RuntimeState, ScriptNode } from '../src/core/types';

const here = dirname(fileURLToPath(import.meta.url));

interface MiniFile {
  chapters: ChaptersFile;
  nodes: ScriptNode[];
}

const mini = JSON.parse(readFileSync(resolve(here, 'fixtures/script/mini.json'), 'utf8')) as MiniFile;

function indexOf(nodes: ScriptNode[], chapters: ChaptersFile = mini.chapters): NodeIndex {
  return buildNodeIndex({
    chapters,
    decisionNodes: nodes.filter((n) => n.type === 'memory'),
    extraNodes: nodes.filter((n) => n.type !== 'memory'),
  });
}

const miniIndex = indexOf(mini.nodes);

// noUncheckedIndexedAccess 下 Record 取值是可能 undefined 的；fixture 里一定有，这里显式收窄
const PROLOGUE = mini.chapters.chapters.prologue as ChapterDef;

/** 起一个播放器，并把"计时器"换成手动触发的假钟 */
function play(
  state?: RuntimeState,
  index: NodeIndex = miniIndex,
  cards: Record<string, CardDef> = {},
) {
  let fire: (() => void) | undefined;
  const player = new ScriptPlayer(index, state, {
    cards,
    setTimer: (fn: () => void) => {
      fire = fn;
      return 1 as unknown as TimerHandle;
    },
    clearTimer: () => {
      fire = undefined;
    },
    now: () => 0,
  });
  return {
    player,
    /** 让计时器到期 */
    tick(): void {
      const f = fire;
      fire = undefined;
      f?.();
    },
    get pending(): boolean {
      return fire !== undefined;
    },
  };
}

let open: ScriptPlayer | undefined;
afterEach(() => {
  open?.dispose();
  open = undefined;
});

describe('起始位置', () => {
  it('没有存档时停在当前章的 entryNode，而不是空白页', () => {
    const { player } = play();
    open = player;
    expect(player.current?.id).toBe('m1_open');
    expect(player.state.chapterId).toBe('prologue');
  });

  it('有存档时停在 nodeId 指定的位置', () => {
    const s = createInitialState();
    s.nodeId = 'm3_mid';
    const { player } = play(s);
    open = player;
    expect(player.current?.id).toBe('m3_mid');
  });
});

describe('推进', () => {
  it('advance 走到 decision 点，并把台词记进 history', () => {
    const { player } = play();
    open = player;
    player.advance();
    expect(player.current?.id).toBe('m2_choice');
    expect(player.awaitingChoice).toBe(true);
    expect(player.state.history.at(-1)?.nodeId).toBe('m1_open');
    expect(player.state.readNodes).toContain('m1_open');
  });

  it('停在 decision 点时 advance 是 no-op（不能靠连点跳过选择）', () => {
    const { player } = play();
    open = player;
    player.advance();
    player.advance();
    player.advance();
    expect(player.current?.id).toBe('m2_choice');
  });
});

describe('选择', () => {
  it('门禁没过却被 choose 就抛错，并说清应该由 UI 先拦住', () => {
    const { player } = play();
    open = player;
    player.advance();
    expect(() => player.choose(1)).toThrow(ScriptDataError);
    expect(player.current?.id).toBe('m2_choice');
  });

  it('物证攒到 12 件后 F5=2，那个原本灰掉的选项就亮了', () => {
    const s = createInitialState();
    s.items = Array.from({ length: 12 }, (_, i) => `item_${i}`);
    s.nodeId = 'm2_choice';
    const { player } = play(s);
    open = player;
    expect(player.current?.id).toBe('m2_choice');
    expect(player.canChoose(1).ok).toBe(true);
    expect(player.canChoose(2).ok).toBe(true);
  });

  it('choose 写 set、带 choice.text 进 history、跳到 choice.next', () => {
    const { player } = play();
    open = player;
    player.advance();
    player.choose(2); // "不碰它"，写 M01
    expect(player.state.marks.M01).toBe('pole');
    expect(player.current?.id).toBe('m3_mid');
    const rec = player.state.history.find((h) => h.nodeId === 'm2_choice');
    expect(rec?.choice).toBe('不碰它');
    expect(player.state.readNodes).toContain('m2_choice');
  });

  it('node 级 grants / unlockCards 在 choose 时生效', () => {
    const nodes: ScriptNode[] = [
      {
        id: 'p_open',
        chapter: 'prologue',
        scene: 's01_empty_house',
        type: 'memory',
        lines: ['手电筒在坟头躺着。'],
        prompt: '捡起来吗？',
        choices: [
          { text: '捡', next: 'p_end' },
          { text: '放下', next: 'p_end' },
        ],
        grants: ['item_hand_torch', 'item_stone_edge'],
        unlockCards: ['card_that_night'],
      },
      { id: 'p_end', chapter: 'prologue', scene: 's01_empty_house', type: 'chapterEnd', lines: ['完。'] },
    ];
    const chapters: ChaptersFile = {
      ...mini.chapters,
      chapters: {
        prologue: {
          ...PROLOGUE,
          entryNode: 'p_open',
          endNode: 'p_end',
          decisionNodes: ['p_open'],
        },
      },
    };
    const { player } = play(undefined, indexOf(nodes, chapters), {
      card_that_night: {
        id: 'card_that_night',
        name: '那一夜',
        pair: ['item_hand_torch', 'item_stone_edge'],
        text: '',
      },
    });
    open = player;
    player.choose(0);
    expect(player.state.items).toEqual(['item_hand_torch', 'item_stone_edge']);
    expect(player.state.unlockedCards).toEqual(['card_that_night']);
  });
});

describe('计时', () => {
  it('超时自动选 defaultChoice，走的是和玩家自己点同一条路径', () => {
    const h = play();
    open = h.player;
    h.player.advance();
    expect(h.pending).toBe(true);
    h.tick();
    expect(h.player.current?.id).toBe('m3_mid');
    expect(h.player.state.readNodes).toContain('m2_choice');
  });

  it('defaultChoice 被门禁挡住时，退而选第一个能通过的', () => {
    const nodes: ScriptNode[] = [
      {
        id: 't_open',
        chapter: 'prologue',
        scene: 's01_empty_house',
        type: 'memory',
        lines: ['灯灭了。'],
        prompt: '你要说话吗？',
        choices: [
          { text: '说', next: 't_end', requires: { flag: 'F7', op: 'eq', value: 'say' } },
          { text: '沉默', next: 't_end' },
        ],
        timed: { seconds: 8, defaultChoice: 0 },
      },
      { id: 't_end', chapter: 'prologue', scene: 's01_empty_house', type: 'chapterEnd', lines: ['完。'] },
    ];
    const chapters: ChaptersFile = {
      ...mini.chapters,
      chapters: {
        prologue: { ...PROLOGUE, entryNode: 't_open', endNode: 't_end' },
      },
    };
    const h = play(undefined, indexOf(nodes, chapters));
    open = h.player;
    h.tick();
    // 进了结局节点说明选的是第二条；如果它硬选 defaultChoice(0) 会先抛门禁错
    expect(h.player.current?.id).toBe('t_end');
  });

  it('一个选项都过不了就抛错，而不是让玩家卡死在计时器上', () => {
    const nodes: ScriptNode[] = [
      {
        id: 'x_open',
        chapter: 'prologue',
        scene: 's01_empty_house',
        type: 'memory',
        lines: ['没有路了。'],
        prompt: '？',
        choices: [
          { text: 'a', next: 'x_end', requires: { flag: 'F7', op: 'eq', value: 'say' } },
          { text: 'b', next: 'x_end', requires: { flag: 'F6', op: 'eq', value: 'keep' } },
        ],
        timed: { seconds: 5, defaultChoice: 0 },
      },
      { id: 'x_end', chapter: 'prologue', scene: 's01_empty_house', type: 'chapterEnd', lines: ['完。'] },
    ];
    const chapters: ChaptersFile = {
      ...mini.chapters,
      chapters: {
        prologue: { ...PROLOGUE, entryNode: 'x_open', endNode: 'x_end' },
      },
    };
    const h = play(undefined, indexOf(nodes, chapters));
    open = h.player;
    expect(() => h.tick()).toThrow(/一个可通过的选项都没有/);
  });
});

describe('数据错误在构造时就炸', () => {
  it('断链默认抛错；allowMissingLinks 时构造能过、真走到才炸', () => {
    const nodes: ScriptNode[] = [
      { id: 'b_open', chapter: 'prologue', scene: 's01_empty_house', type: 'line', lines: ['x'], next: 'b_gone' },
    ];
    const onlyBroken: ChaptersFile = {
      ...mini.chapters,
      chapters: { prologue: { ...PROLOGUE, entryNode: 'b_open', endNode: 'b_gone' } },
    };
    expect(() => indexOf(nodes, onlyBroken)).toThrow(/不存在的节点 "b_gone"/);

    const index = buildNodeIndex(
      { chapters: onlyBroken, decisionNodes: [], extraNodes: nodes },
      { allowMissingLinks: true },
    );
    expect(index.missingTargets).toContain('b_gone');
    const player = new ScriptPlayer(index);
    open = player;
    expect(() => player.advance()).toThrow(ScriptDataError);
  });

  it('两个来源写了同一个 id 时抛错，并指出重复的是谁', () => {
    const dup: ScriptNode = {
      id: 'm1_open',
      chapter: 'prologue',
      scene: 's01_empty_house',
      type: 'line',
      lines: ['重复的'],
    };
    expect(() =>
      buildNodeIndex({
        chapters: mini.chapters,
        decisionNodes: [],
        extraNodes: [dup, ...mini.nodes.filter((n) => n.id !== 'm1_open')],
      }),
    ).not.toThrow(); // 只有一个来源时重复 id 无从谈起

    expect(() =>
      buildNodeIndex({ chapters: mini.chapters, decisionNodes: [dup, dup], extraNodes: [] }),
    ).toThrow(/节点 id 重复/);
  });
});

describe('章末', () => {
  it('发 chapter 事件并跳到下一章 entryNode', () => {
    const { player } = play();
    open = player;
    const events: string[] = [];
    player.on('chapter', (p) => events.push(`${p.from}->${p.to}`));

    player.advance(); // m2_choice
    player.choose(0); // m3_mid
    player.advance(); // m4_end
    player.advance(); // 触发章末

    expect(events).toEqual(['prologue->ch01']);
    expect(player.current?.id).toBe('m9_open');
    expect(player.state.chapterId).toBe('ch01');
  });

  it('最后一章之后发 end，不再跳转', () => {
    const s = createInitialState();
    s.chapterId = 'ch01';
    s.nodeId = 'm9_open';
    const { player } = play(s);
    open = player;
    let ended = false;
    player.on('end', () => {
      ended = true;
    });
    player.advance(); // m10_end
    player.advance(); // 章末，且没有下一章
    expect(ended).toBe(true);
    expect(player.current?.id).toBe('m10_end');
  });
});

/* ------------------------------------------------------------------ *
 * P0-1 回归：节点级副作用必须对所有节点类型生效
 *
 * 评审的探针 A/B/C 抓到的就是这个：原来 grants/set/unlockCards 只在 choose() 里应用，
 * 于是"叙述节点上挂物证"这种最自然的写法会静默失效——不报错、不掉帧、物证就是不进包，
 * 一直到 E5 永远不可达都没人发现。这四条测试钉住的是"进入节点就生效"这件事本身。
 * ------------------------------------------------------------------ */
describe('节点级副作用（P0-1 回归）', () => {
  /** 把 prologue 的入口换成指定节点，方便只测一个节点 */
  function entryAt(node: ScriptNode, extra: ScriptNode[] = []): NodeIndex {
    const nodes = [node, ...extra];
    const chapters: ChaptersFile = {
      ...mini.chapters,
      chapters: {
        ...mini.chapters.chapters,
        prologue: { ...PROLOGUE, entryNode: node.id, decisionNodes: nodes.filter((n) => n.type === 'memory').map((n) => n.id) },
      },
    };
    return buildNodeIndex({
      chapters,
      decisionNodes: nodes.filter((n) => n.type === 'memory'),
      extraNodes: nodes.filter((n) => n.type !== 'memory'),
    });
  }

  const END: ScriptNode = {
    id: 'x_end',
    chapter: 'prologue',
    scene: 's01_empty_house',
    type: 'chapterEnd',
    lines: ['结束。'],
  };

  it('line 节点上的 grants 进入即生效（不必 choose）', () => {
    const node: ScriptNode = {
      id: 'x_line_grant',
      chapter: 'prologue',
      scene: 's01_empty_house',
      type: 'line',
      lines: ['柜台上压着一把铁锁。'],
      grants: ['item_hand_torch'],
      next: 'x_end',
    };
    const { player } = play(undefined, entryAt(node, [END]));
    open = player;
    expect(player.current?.id).toBe('x_line_grant');
    expect(player.state.items).toEqual(['item_hand_torch']);
  });

  it('line 节点上的 set 进入即生效', () => {
    const node: ScriptNode = {
      id: 'x_line_set',
      chapter: 'prologue',
      scene: 's01_empty_house',
      type: 'line',
      lines: ['他哼了一声，算是应了。'],
      set: { F1: true },
      next: 'x_end',
    };
    const { player } = play(undefined, entryAt(node, [END]));
    open = player;
    expect(player.state.flags.F1).toBe(true);
  });

  it('line 节点上的 unlockCards 在配对齐全时解锁', () => {
    const node: ScriptNode = {
      id: 'x_line_card',
      chapter: 'prologue',
      scene: 's01_empty_house',
      type: 'line',
      lines: ['两样东西并排摆着。'],
      grants: ['item_shepherd_purse', 'item_mound_earth'],
      unlockCards: ['card_white_flower'],
      next: 'x_end',
    };
    const cards: Record<string, CardDef> = {
      card_white_flower: {
        id: 'card_white_flower',
        name: '小白花',
        pair: ['item_shepherd_purse', 'item_mound_earth'],
        text: '她总把花别在包带上。',
      },
    };
    const { player } = play(undefined, entryAt(node, [END]), cards);
    open = player;
    expect(player.state.items).toHaveLength(2);
    expect(player.state.unlockedCards).toEqual(['card_white_flower']);
  });

  it('memory 节点上的 grants 在进入时就到手，不用等玩家选（锁住 B07 的语义）', () => {
    const node: ScriptNode = {
      id: 'x_memory_grant',
      chapter: 'prologue',
      scene: 's01_empty_house',
      type: 'memory',
      lines: ['那晚他手里提着灯。'],
      prompt: '你记得那盏灯吗？',
      grants: ['item_hand_torch'],
      choices: [
        { text: '记得', next: 'x_end' },
        { text: '不记得', next: 'x_end' },
      ],
      timed: { seconds: 12, defaultChoice: 0 },
    };
    const { player } = play(undefined, entryAt(node, [END]));
    open = player;
    // 还没 choose
    expect(player.awaitingChoice).toBe(true);
    expect(player.state.items).toEqual(['item_hand_torch']);
  });
});

/* ------------------------------------------------------------------ *
 * 文本变体（T4 `variants`）：选择之后读到的东西必须不一样
 * ------------------------------------------------------------------ */
describe('文本变体：选择真的改变了后续文本', () => {
  const CHOICE: ScriptNode = {
    id: 'v_choice',
    chapter: 'prologue',
    scene: 's01_empty_house',
    type: 'memory',
    lines: ['你最先想起的是什么？'],
    prompt: '你最先想起的是什么？',
    choices: [
      { text: '扁担', next: 'v_after', set: { M01: 'pole' } },
      { text: '咳声', next: 'v_after', set: { M01: 'cough' } },
    ],
    timed: { seconds: 15, defaultChoice: 0 },
  };

  const AFTER: ScriptNode = {
    id: 'v_after',
    chapter: 'prologue',
    scene: 's01_empty_house',
    type: 'line',
    lines: ['（兜底）天暗下来了。'],
    variants: {
      M01: {
        pole: ['（扁担）肩上压出一道红印。'],
        cough: ['（咳声）咳得不高，像怕吵着谁。'],
      },
    },
    next: 'v_end',
  };

  const END: ScriptNode = { ...CHOICE, id: 'v_end', type: 'chapterEnd', lines: ['结束。'] } as ScriptNode;

  function index(): NodeIndex {
    const chapters: ChaptersFile = {
      ...mini.chapters,
      chapters: {
        ...mini.chapters.chapters,
        prologue: { ...PROLOGUE, entryNode: CHOICE.id, endNode: 'v_end', decisionNodes: [CHOICE.id] },
      },
    };
    return buildNodeIndex({ chapters, decisionNodes: [CHOICE], extraNodes: [AFTER, END] });
  }

  /** 跑一遍：进决策点 → 选第 i 个 → 收集 v_after 的文本与 history */
  function run(choiceIndex: number): { shown: string[]; history: string } {
    const { player } = play(undefined, index());
    let shown: string[] = [];
    player.on('node', ({ node, lines }) => {
      if (node.id === 'v_after') shown = lines;
    });
    player.advance(); // v_choice
    player.choose(choiceIndex); // → v_after
    const last = player.state.history.at(-1);
    player.dispose();
    return { shown, history: last?.text ?? '' };
  }

  it('选「扁担」和选「咳声」，读到的下一段文本不一样', () => {
    const a = run(0);
    const b = run(1);
    expect(a.shown).toEqual(['（扁担）肩上压出一道红印。']);
    expect(b.shown).toEqual(['（咳声）咳得不高，像怕吵着谁。']);
    expect(a.shown).not.toEqual(b.shown);
  });

  it('history 记的是玩家真正读到的那一变体，不是兜底 lines', () => {
    const { history } = run(0);
    expect(history).toBe('（扁担）肩上压出一道红印。');
    expect(history).not.toContain('兜底');
  });

  it('node 事件把"实际文本"一起发出（UI 不该再去读 node.lines）', () => {
    const { player } = play(undefined, index());
    const events: { id: string; lines: string[] }[] = [];
    // 注意：起始节点的 node 事件在构造期就派发了（播放器一建好就进第一个节点），
    // 这里挂监听只能收后续节点——所以要验的是"选择之后的这一屏"。
    player.on('node', ({ node, lines: l }) => events.push({ id: node.id, lines: l }));
    player.advance(); // 决策点：no-op
    player.choose(0);
    player.dispose();

    expect(events).toHaveLength(1);
    expect(events[0]?.id).toBe('v_after');
    expect(events[0]?.lines).toEqual(['（扁担）肩上压出一道红印。']);
    // 同一个事件里的 node.lines 仍是兜底文本——这正是 UI 不能用 node.lines 的原因
    expect(AFTER.lines).toEqual(['（兜底）天暗下来了。']);
  });
});

/* ------------------------------------------------------------------------- *\
 * T9-2：进入结局章时的路由
 *
 * 这三条守的是同一条线：章末 → switchTo('ending') → 不要播 ending_entry/ending_router，
 * 而是按 resolveEnding 的结论**直接进** `ending_E?_001`，并在进之前把 M15–M19 写好
 * （结局演出的五组文案全靠这几个标记选词）。
\* ------------------------------------------------------------------------- */

describe('结局章路由', () => {
  const END_NODES: ScriptNode[] = [
    { id: 'ending_entry', chapter: 'ending', scene: 's28_ending_flower', type: 'line', lines: ['锚点。'] },
    {
      id: 'ending_router',
      chapter: 'ending',
      scene: 's28_ending_flower',
      type: 'memory',
      prompt: '哪一条？',
      lines: ['哪一条？'],
      timed: { seconds: 12, defaultChoice: 0 },
      choices: [
        { text: '春信', next: 'ending_E1_001' },
        { text: '荒地', next: 'ending_E2_001' },
        { text: '守碑', next: 'ending_E3_001' },
        { text: '还债', next: 'ending_E4_001' },
        { text: '麦浪', next: 'ending_E5_001' },
      ],
    },
    { id: 'ending_E1_001', chapter: 'ending', scene: 's29_mai_wave', type: 'narrative', lines: ['E1'] },
    { id: 'ending_E2_001', chapter: 'ending', scene: 's29_mai_wave', type: 'narrative', lines: ['E2'] },
    { id: 'ending_E3_001', chapter: 'ending', scene: 's29_mai_wave', type: 'narrative', lines: ['E3'] },
    { id: 'ending_E4_001', chapter: 'ending', scene: 's29_mai_wave', type: 'narrative', lines: ['E4'] },
    { id: 'ending_E5_001', chapter: 'ending', scene: 's29_mai_wave', type: 'narrative', lines: ['E5'] },
    { id: 'ending_final', chapter: 'ending', scene: 's29_mai_wave', type: 'chapterEnd', lines: ['完。'] },
  ];

  const ENDING: ChapterDef = {
    ...PROLOGUE,
    id: 'ending',
    title: '结局',
    year: 2026,
    era: '2026',
    entryNode: 'ending_entry',
    endNode: 'ending_final',
    decisionNodes: [],
    items: [],
    scenes: ['s28_ending_flower', 's29_mai_wave'],
    subtitle: '',
    oneLine: '',
    coverScene: 's28_ending_flower',
    hidden: true,
  };

  function build(): { player: ScriptPlayer; fired: string[] } {
    const nodes: ScriptNode[] = [
      { id: 'p_open', chapter: 'prologue', scene: 's01_empty_house', type: 'line', lines: ['一'], next: 'p_end' },
      { id: 'p_end', chapter: 'prologue', scene: 's01_empty_house', type: 'chapterEnd', lines: ['完。'] },
      ...END_NODES,
    ];
    const chapters: ChaptersFile = {
      ...mini.chapters,
      chapters: {
        prologue: { ...PROLOGUE, entryNode: 'p_open', endNode: 'p_end' },
        ending: ENDING,
      },
    };
    const idx = buildNodeIndex({
      chapters,
      decisionNodes: [],
      extraNodes: nodes,
    });
    const player = new ScriptPlayer(idx);
    const fired: string[] = [];
    player.on('node', ({ node }) => fired.push(node.id));
    return { player, fired };
  }

  it('章末进结局章时直接落到 ending_E?_001，不播 entry / router', () => {
    const { player, fired } = build();
    open = player;
    player.advance(); // p_open → p_end
    player.advance(); // 章末 → 进结局章
    // 默认档（F6 idle、F7 silent）是 E2
    expect(player.current?.id).toBe('ending_E2_001');
    expect(player.state.chapterId).toBe('ending');
    expect(fired).not.toContain('ending_entry');
    expect(fired).not.toContain('ending_router');
  });

  it('进章时写入 ending 与 unlockedEndings', () => {
    const { player } = build();
    open = player;
    player.advance();
    player.advance();
    expect(player.state.ending).toBe('E2');
    expect(player.state.unlockedEndings).toEqual(['E2']);
  });

  it('进章前已把 M15–M19 补齐（结局演出的文案变体全靠它们）', () => {
    const { player } = build();
    open = player;
    player.advance();
    player.advance();
    const m = player.state.marks;
    expect(m.M15).toBe('idle');
    expect(m.M16).toBe('notPlanted');
    expect(m.M17).toBe('alone');
    expect(m.M18).toBe('light');
    expect(m.M19).toBe('silent');
  });
});
describe('跳过（T8-4）', () => {
  /*
   * 一个最小的"跳过屏"：入口节点带 skipTo + skipLines。
   * 注意这里的语义是"播完跳过文本再跳"——requestSkip 只发事件，
   * 真跳发生在玩家读完再点一下那次 advance 里。
   */
  const nodes: ScriptNode[] = [
    {
      id: 'm1_open',
      chapter: 'prologue',
      scene: 's01_empty_house',
      type: 'line',
      lines: ['跳过前的一句'],
      next: 'm2_choice',
      skipTo: 'm4_end',
      skipLines: ['（跳过中间那段）'],
    } as ScriptNode,
    {
      id: 'm2_choice',
      chapter: 'prologue',
      scene: 's01_empty_house',
      type: 'line',
      lines: ['中间那句'],
      next: 'm4_end',
    } as ScriptNode,
    {
      id: 'm4_end',
      chapter: 'prologue',
      scene: 's01_empty_house',
      type: 'chapterEnd',
      lines: ['这一章完了'],
    } as ScriptNode,
  ];
  const idx = indexOf(nodes, mini.chapters);

  it('requestSkip 发 skip 事件，但不立刻跳', () => {
    const { player } = play(undefined, idx);
    open = player;
    const seen: string[] = [];
    player.on('skip', ({ lines, to }) => {
      seen.push(to, ...lines);
    });

    expect(player.requestSkip()).toBe(true);
    expect(seen).toEqual(['m4_end', '（跳过中间那段）']);
    expect(player.skipping).toBe(true);
    // 还停在原节点上——跳要等玩家读完
    expect(player.current?.id).toBe('m1_open');

    player.advance();
    expect(player.current?.id).toBe('m4_end');
    expect(player.skipping).toBe(false);
  });

  it('没有 skipTo 的节点不能跳过', () => {
    const { player } = play(undefined, idx);
    open = player;
    player.advance(); // 走到 m2_choice
    expect(player.current?.id).toBe('m2_choice');
    expect(player.requestSkip()).toBe(false);
    expect(player.skipping).toBe(false);
  });

  it('skip 事件里的 lines 就是 skipLines（缺省时是空数组）', () => {
    const only: ScriptNode[] = [
      { ...nodes[0], skipLines: undefined } as ScriptNode,
      ...nodes.slice(1),
    ];
    const { player } = play(undefined, indexOf(only, mini.chapters));
    open = player;
    let lines: readonly string[] | undefined;
    player.on('skip', (payload) => {
      lines = payload.lines;
    });
    expect(player.requestSkip()).toBe(true);
    expect(lines).toEqual([]);
  });
});

