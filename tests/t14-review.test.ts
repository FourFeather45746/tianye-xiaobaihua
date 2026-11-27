// @vitest-environment happy-dom
/**
 * T14 验收回归（主策划复审后补的六条）。
 *
 * 这六条都是**实机量出来的问题**，不是看代码看出来的，所以每一条的注释里都写了
 * 「它是怎么坏掉的」和「量到的数字」。将来谁改坏了，红的必须是这条测试。
 *
 *   ① 合册时长被调用方写死成 1500 —— chapter-card 的默认值改成 1800 了，但
 *      game-ui 显式传了 1500，默认值永远用不上。实测合册只演 1.5 秒。
 *   ② ChapterCard.destroy() 只收了卡片，没收自己 append 的遮罩 → 每回标题再开一局
 *      就多留一块 .veil；要是刚好在过场中销毁，那块遮罩停在 opacity:1，
 *      变成一块永久的黑屏盖住标题页。
 *   ③ 结局章（hidden）不播合册，但**音乐也得接着上** —— 上一拍已经 stopChapterAudio
 *      把旧曲停了，结局分支不补 start 的话结局整段是哑的。
 *   ④ 过场期间不许换曲 —— 老机制在"新章第一个 node 到达时"就开新曲，
 *      而那个 node 紧跟着 emit('chapter') 进来，于是新曲比合册卡早 603ms 响起。
 *   ⑤ 黑场落黑之前先关热点 —— s05_drought_field_020 带 hotspots，那个场景有 6 个
 *      解谜提示点；黑场中点热点 → jumpTo → 直接跳过「他们把世安埋在田边。」
 *   ⑥ 过场抛了错也得起新曲 —— 用 finally 而不是 then。
 */
import { describe, expect, it } from 'vitest';
import { buildNodeIndex, ScriptPlayer, type NodeIndex } from '../src/core/script-player';
import type { ChapterDef, ChaptersFile, ScriptNode } from '../src/core/types';
import { mountGameUi, type GameUi } from '../src/ui/game-ui';

/* ------------------------------------------------------------------ *
 * 一份三章的小剧本：序章 → 第一章 → 隐藏的结局章
 * ------------------------------------------------------------------ */

function chapter(id: string, title: string, year: number, extra: Partial<ChapterDef> = {}): ChapterDef {
  return {
    id,
    title,
    year,
    era: String(year),
    playable: 'jiaman',
    scenes: ['s1'],
    entryNode: `${id}_1`,
    endNode: `${id}_end`,
    decisionNodes: [],
    items: [],
    puzzle: null,
    subtitle: '',
    oneLine: '',
    coverScene: 's1',
    ...extra,
  } as ChapterDef;
}

const chaptersFile: ChaptersFile = {
  chapters: {
    prologue: chapter('prologue', '空屋', 2026),
    ch01: chapter('ch01', '欢', 1985),
    // 结局那一章：用 ch07 占位（ChapterId 是闭集），只测「hidden 那一支」
    ch07: chapter('ch07', '结局', 2026, { hidden: true }),
  },
  eraPalettes: {},
  rules: {
    immutablePast: '',
    chapterSubtitle: '',
    sceneCountTotal: 1,
    decisionNodeCount: 0,
    itemCount: 0,
    puzzleCount: 0,
    endingCount: 1,
    portraitRoles: 0,
    portraitFilesTotal: 0,
  },
};

const nodes: ScriptNode[] = [
  { id: 'prologue_1', chapter: 'prologue', scene: 's1', type: 'line', lines: ['一。'], next: 'prologue_end' },
  { id: 'prologue_end', chapter: 'prologue', scene: 's1', type: 'chapterEnd', lines: ['序章完。'] },
  { id: 'ch01_1', chapter: 'ch01', scene: 's1', type: 'line', lines: ['二。'], next: 'ch01_end' },
  { id: 'ch01_end', chapter: 'ch01', scene: 's1', type: 'chapterEnd', lines: ['一章完。'] },
  { id: 'ch07_1', chapter: 'ch07', scene: 's1', type: 'line', lines: ['三。'], next: 'ch07_end' },
  { id: 'ch07_end', chapter: 'ch07', scene: 's1', type: 'chapterEnd', lines: ['结局。'] },
];

/**
 * 世安那一屏：带黑场、又带 hotspots（两样凑在一起才会出事）。
 * 单独一份剧本：序章第一屏直接指向它，否则它没人指向、走不到。
 */
const BLACK_NODE_ID = 's05_drought_field_020';

const blackNodes: ScriptNode[] = [
  {
    id: 'prologue_1',
    chapter: 'prologue',
    scene: 's1',
    type: 'line',
    lines: ['一。'],
    next: BLACK_NODE_ID,
  },
  {
    id: BLACK_NODE_ID,
    chapter: 'prologue',
    scene: 's1',
    type: 'line',
    lines: ['我扶着垄站了一会儿。', '腰像不是我的，直不起来了。', '我蹲下去了。'],
    next: 'prologue_end',
    hotspots: true,
    transition: { kind: 'black', ms: 2300, sfx: 'ui_seal' },
  },
  { id: 'prologue_end', chapter: 'prologue', scene: 's1', type: 'chapterEnd', lines: ['序章完。'] },
  { id: 'ch01_1', chapter: 'ch01', scene: 's1', type: 'line', lines: ['二。'], next: 'ch01_end' },
  { id: 'ch01_end', chapter: 'ch01', scene: 's1', type: 'chapterEnd', lines: ['一章完。'] },
];

/* ------------------------------------------------------------------ *
 * 搭台
 * ------------------------------------------------------------------ */

/**
 * 手动时钟 + 手动帧：界面层靠 `scheduler` 驱动打字与倒计时，
 * 测试里既不能等真的 requestAnimationFrame，也不能让时钟自己走（断言就不确定了）。
 */
function manualClock() {
  let now = 0;
  let seq = 0;
  const queue = new Map<number, () => void>();
  return {
    scheduler: {
      now: () => now,
      request: (cb: () => void): number => {
        seq += 1;
        queue.set(seq, cb);
        return seq;
      },
      cancel: (id: number): void => {
        queue.delete(id);
      },
    },
    tick(ms: number): void {
      now += ms;
      const callbacks = [...queue.values()];
      queue.clear();
      for (const cb of callbacks) cb();
    },
  };
}

/** 把微任务队列冲干净（过场是 promise 链，得让它跑完） */
async function flush(times = 8): Promise<void> {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

function setupDom(): { ui: HTMLDivElement; overlay: HTMLDivElement } {
  document.body.innerHTML = '<div id="ui"></div><div id="overlay"></div>';
  const ui = document.querySelector<HTMLDivElement>('#ui');
  const overlay = document.querySelector<HTMLDivElement>('#overlay');
  if (!ui || !overlay) throw new Error('测试 DOM 没搭起来');
  return { ui, overlay };
}

interface Harness {
  game: GameUi;
  ui: HTMLDivElement;
  overlay: HTMLDivElement;
  clock: ReturnType<typeof manualClock>;
  waits: number[];
  started: string[];
  stopped: number[];
  /** 每次 onHotspots 调用时，记下"当时有没有遮罩已经拉黑" */
  hotspots: { enabled: boolean; darkAlready: boolean }[];
}

function mount(opts: { withBlack?: boolean } = {}): Harness {
  const { ui, overlay } = setupDom();
  const all = opts.withBlack ? blackNodes : nodes;
  const index: NodeIndex = buildNodeIndex({
    chapters: chaptersFile,
    decisionNodes: all.filter((n) => n.type === 'memory'),
    extraNodes: all.filter((n) => n.type !== 'memory'),
  });
  const player = new ScriptPlayer(index, undefined, {
    cards: {},
    setTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
    clearTimer: () => undefined,
  });

  const waits: number[] = [];
  const started: string[] = [];
  const stopped: number[] = [];
  const hotspots: { enabled: boolean; darkAlready: boolean }[] = [];
  const clock = manualClock();

  const game = mountGameUi({
    player,
    ui,
    overlay,
    chapters: chaptersFile.chapters,
    nameOf: () => '家满',
    scheduler: clock.scheduler,
    // 把"等 ms 毫秒"换成记录：这样能直接量出三拍各有多长
    wait: (ms: number) => {
      waits.push(ms);
      return Promise.resolve();
    },
    stopChapterAudio: (fadeSec?: number) => stopped.push(fadeSec ?? 0),
    startChapterAudio: (id?: string) => started.push(id ?? ''),
    onHotspots: (enabled: boolean) => {
      const dark = Array.from(overlay.querySelectorAll<HTMLElement>('.veil')).some((v) => v.dataset.state === 'shown');
      hotspots.push({ enabled, darkAlready: dark });
    },
    storage: undefined,
  });

  return { game, ui, overlay, clock, waits, started, stopped, hotspots };
}

/* ------------------------------------------------------------------ *
 * ① 合册时长：落黑 600 + 合册 1800 + 回场 400 = 2.8 秒
 * ------------------------------------------------------------------ */

describe('① 章节过场：三拍的总长是 2.8 秒', () => {
  it('落黑 600 / 合册 1800 / 回场 400，三拍都在', async () => {
    const h = mount();
    await h.game.player.advance(); // → 章末节点
    await h.game.player.advance(); // → 切章，过场走一遍
    await flush();

    expect(h.waits).toContain(600); // ① 落黑
    expect(h.waits).toContain(1800); // ② 合册（这里以前是 1500）
    expect(h.waits).toContain(400); // ③ 回场
    expect(h.waits.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(2800);

    h.game.dispose();
  });
});

/* ------------------------------------------------------------------ *
 * ② 销毁不留遮罩
 * ------------------------------------------------------------------ */

describe('② dispose 之后 overlay 不留残骸', () => {
  it('章节卡的遮罩和卡片一起收掉', () => {
    const h = mount();
    expect(h.overlay.querySelectorAll('.veil').length).toBeGreaterThan(0);
    h.game.dispose();
    expect(h.overlay.querySelector('.veil')).toBeNull();
    expect(h.overlay.querySelector('.chapter-card')).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * ③ 隐藏章（结局章）：不播合册，但音乐要接着上
 * ------------------------------------------------------------------ */

describe('③ 结局章不哑', () => {
  it('隐藏章不播章节卡，但会立刻起本章的音频', async () => {
    const h = mount();
    await h.game.player.advance(); // → 序章末
    await h.game.player.advance(); // → 第一章（普通章，走过场）
    await flush();
    await h.game.player.advance(); // → 第一章末
    await h.game.player.advance(); // → 结局章（hidden）
    await flush();

    expect(h.started).toContain('ch07');
    h.game.dispose();
  });

  it('普通章：新曲要等过场结束才起（过场期间不许开新曲）', async () => {
    const h = mount();
    await h.game.player.advance(); // → 序章末
    const before = h.started.length;
    await h.game.player.advance(); // → 触发过场

    expect(h.started.length).toBe(before); // 过场还没走完，不许开新曲
    await flush();
    expect(h.started).toContain('ch01');
    h.game.dispose();
  });
});

/* ------------------------------------------------------------------ *
 * ⑤ 黑场：落黑之前先把热点关掉
 * ------------------------------------------------------------------ */

describe('⑤ 世安那一屏的黑场：热点要先关', () => {
  it('带 transition 的节点在落黑之前就把热点关了', async () => {
    const h = mount({ withBlack: true });
    // 让当前节点停在带 transition 的那一屏
    await h.game.player.advance();
    await flush();

    h.hotspots.length = 0;
    h.clock.tick(10_000); // 把这一屏的字打完
    h.game.dialogue.primary(); // → onAdvance → advanceWithTransition
    await flush();

    /*
     * 关键在**顺序**：热点必须是在黑场拉起来之前关的。
     * 只断言"关过"没用 —— 下一屏的 node 事件也会把热点关掉（那一屏没有 hotspots），
     * 那是黑场之后的事。所以判据是"关热点的那一刻，画面还没黑"。
     */
    const beforeDark = h.hotspots.filter((x) => x.enabled === false && x.darkAlready === false);
    expect(beforeDark.length).toBeGreaterThan(0);
    h.game.dispose();
  });
});
