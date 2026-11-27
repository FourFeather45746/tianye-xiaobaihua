// @vitest-environment happy-dom
/**
 * T5 界面层单测。
 *
 * 这里刻意不"造一个假播放器"——用的是真 ScriptPlayer + mini 剧本。
 * 因为这一批最容易出错的地方不是"按钮长得对不对"，而是**接线**：
 * 对话框画的到底是 `node.lines` 还是事件里的 `lines`（变体命中后两者不是一回事）、
 * 选项的灰显读的是不是 `gates`、章节卡期间来的第一屏会不会被吞掉。
 * 假播放器能把这些 bug 全部绕过，测了等于没测。
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNodeIndex, ScriptPlayer, type NodeIndex } from '../src/core/script-player';
import { resolveLines } from '../src/core/state';
import type { ChapterDef, ChaptersFile, ChapterId, RuntimeState, ScriptNode } from '../src/core/types';
import { DialogueView } from '../src/ui/dialogue-view';
import { mountGameUi, type GameUi } from '../src/ui/game-ui';
import { HistoryView } from '../src/ui/history-view';
import { SettingsView, SETTINGS_KEY } from '../src/ui/settings-view';
import { Typewriter } from '../src/ui/typewriter';

const here = dirname(fileURLToPath(import.meta.url));

interface MiniFile {
  chapters: ChaptersFile;
  nodes: ScriptNode[];
}

const mini = JSON.parse(readFileSync(resolve(here, 'fixtures/script/mini.json'), 'utf8')) as MiniFile;
const PROLOGUE = mini.chapters.chapters.prologue as ChapterDef;

function indexOf(nodes: ScriptNode[]): NodeIndex {
  return buildNodeIndex({
    chapters: mini.chapters,
    decisionNodes: nodes.filter((n) => n.type === 'memory'),
    extraNodes: nodes.filter((n) => n.type !== 'memory'),
  });
}

/**
 * 手动时钟 + 手动帧：界面层靠 `scheduler` 驱动打字与倒计时，
 * 测试里既不能等真的 requestAnimationFrame（happy-dom 下永远不跳），
 * 也不能让时钟自己走（断言就不确定了）。所以"时间"和"帧"都由测试按需拨。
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
    get now(): number {
      return now;
    },
    advance(ms: number): void {
      now += ms;
    },
    /** 跑一帧：把当前排队的回调全部执行（打不完会自己再排下一帧） */
    frame(): void {
      const callbacks = [...queue.values()];
      queue.clear();
      for (const cb of callbacks) cb();
    },
    /** 拨时间再跑一帧，省得每次写两行 */
    tick(ms: number): void {
      now += ms;
      this.frame();
    },
  };
}

function setupDom(): { ui: HTMLDivElement; overlay: HTMLDivElement } {
  document.body.innerHTML = '<div id="ui"></div><div id="overlay"></div>';
  const ui = document.querySelector<HTMLDivElement>('#ui');
  const overlay = document.querySelector<HTMLDivElement>('#overlay');
  if (!ui || !overlay) throw new Error('测试 DOM 没搭起来');
  return { ui, overlay };
}

/** 起一个真播放器（停在 mini 的第一屏） */
function makePlayer(): { player: ScriptPlayer; index: NodeIndex } {
  const index = indexOf(mini.nodes);
  const player = new ScriptPlayer(index, undefined, {
    cards: {},
    setTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
    clearTimer: () => undefined,
  });
  return { player, index };
}

describe('Typewriter：时间账本', () => {
  it('40 字/秒时，100ms 露出 5 个字（首字在 0ms）', () => {
    const tw = new Typewriter(['一二三四五六七八'], { cps: 40 });
    expect(tw.revealedAt(0)).toBe(1);
    expect(tw.revealedAt(99)).toBe(4);
    expect(tw.revealedAt(100)).toBe(5);
  });

  it('句号的停顿比逗号长，逗号那一下能读出来', () => {
    const comma = new Typewriter(['他，好'], { cps: 40, commaPauseMs: 80, stopPauseMs: 160 });
    // 他 0ms / ，25ms / 好 25+25+80=130ms
    expect(comma.revealedAt(100)).toBe(2);
    expect(comma.revealedAt(130)).toBe(3);

    const stop = new Typewriter(['他。好'], { cps: 40, commaPauseMs: 80, stopPauseMs: 160 });
    // 他 0 / 。25 / 好 25+25+160=210
    expect(stop.revealedAt(200)).toBe(2);
    expect(stop.revealedAt(210)).toBe(3);
  });

  it('finishLine 只补完当前行，不越过下一行', () => {
    const tw = new Typewriter(['一二三', '四五六'], { cps: 10 });
    tw.seek(50); // 只到"一"
    expect(tw.revealed()).toBe(1);
    tw.finishLine();
    expect(tw.snapshot()[0]?.visible).toBe(3);
    expect(tw.snapshot()[1]?.visible).toBe(0);
    expect(tw.complete).toBe(false);
  });

  it('瞬显：0ms 就全都在', () => {
    const tw = new Typewriter(['第一句。', '第二句。'], { cps: 40, speed: 'instant' });
    expect(tw.duration).toBe(0);
    expect(tw.complete).toBe(true);
  });
});

describe('DialogueView：画的是事件里的文本，不是 node.lines', () => {
  it('变体命中时显示 lines，姓名牌用中文名', () => {
    const { ui } = setupDom();
    const clock = manualClock();
    const view = new DialogueView({
      parent: ui,
      onAdvance: () => undefined,
      getSpeed: () => 'instant',
      resolveSpeaker: (speaker) => (speaker ? { name: '家满', year: 2026 } : undefined),
      scheduler: clock.scheduler,
    });

    const node = mini.nodes[0] as ScriptNode;
    view.show({ node, lines: ['这是变体文本。'] });
    view.tick(clock.now);

    expect(view.el.querySelector('.dialogue__line')?.textContent).toBe('这是变体文本。');
    expect(view.el.querySelector('.dialogue__name')?.textContent).toBe('家满');
    expect(view.el.dataset.narration).toBe('false');
  });

  it('没有 speaker 时不出一块姓名牌，正文走旁白样式', () => {
    const { ui } = setupDom();
    const clock = manualClock();
    const view = new DialogueView({
      parent: ui,
      onAdvance: () => undefined,
      getSpeed: () => 'instant',
      resolveSpeaker: () => undefined,
      scheduler: clock.scheduler,
    });

    const node = { ...(mini.nodes[0] as ScriptNode), speaker: undefined };
    view.show({ node, lines: ['田埂上没有人。'] });
    view.tick(clock.now);

    expect(view.el.dataset.narration).toBe('true');
    expect(view.el.querySelector('.dialogue__plate')?.hasAttribute('hidden')).toBe(true);
  });
});

describe('GameUi：接线', () => {
  let game: GameUi | undefined;

  beforeEach(() => {
    game?.dispose();
    game = undefined;
  });

  function mount(bootCard = false): { game: GameUi; clock: ReturnType<typeof manualClock>; ui: HTMLDivElement } {
    const { ui, overlay } = setupDom();
    const { player } = makePlayer();
    const clock = manualClock();
    const mounted = mountGameUi({
      player,
      ui,
      overlay,
      chapters: mini.chapters.chapters,
      nameOf: (speaker) => (speaker === 'jiaman' ? '家满' : undefined),
      scheduler: clock.scheduler,
      bootCard: bootCard ? { year: 2026, title: '空屋' } : undefined,
      wait: () => new Promise<void>(() => undefined),
      storage: undefined,
    });
    game = mounted;
    return { game: mounted, clock, ui };
  }

  it('起始节点在构造期就派发了，补画第一屏用的是 resolveLines 的同一份文本', () => {
    const { ui, clock } = mount();
    clock.tick(10_000); // 一屏两行、40 字/秒，10 秒足够打完
    const shown = Array.from(ui.querySelectorAll('.dialogue__line'))
      .map((el) => el.textContent ?? '')
      .join('');
    const first = mini.nodes[0] as ScriptNode;
    const expected = resolveLines(first, game?.state.marks ?? {}).join('');
    expect(shown).toBe(expected);
  });

  it('走到决策点：三个选项里 F5 那条灰显并给出 hint，门禁直接读 gates', async () => {
    const { game: uiGame, clock } = mount();

    await uiGame.player.advance();
    clock.tick(1000);

    const panel = document.querySelector<HTMLDivElement>('.choice-panel');
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.choice'));
    expect(panel?.dataset.state).toBe('shown');
    expect(buttons).toHaveLength(3);
    expect(buttons[1]?.disabled).toBe(true);
    expect(buttons[1]?.textContent).toContain('你还不知道能说什么。');
    expect(buttons[0]?.disabled).toBe(false);
  });

  it('章节卡盖着时来的第一屏先攒着，跳过后才画出来', async () => {
    const { game: uiGame, ui, clock } = mount(true);
    const starting = uiGame.start(); // 卡片由 start() 播
    expect(uiGame.mode).toBe('transition');
    expect(ui.querySelector('.dialogue__line')?.textContent ?? '').toBe('');

    uiGame.card.tap();
    expect(uiGame.card.busy).toBe(true); // 第一次点只当没听见
    uiGame.card.tap();
    await starting;

    clock.tick(5000);
    expect(uiGame.card.busy).toBe(false);
    expect(ui.querySelector('.dialogue__line')?.textContent ?? '').not.toBe('');
  });
});

describe('HistoryView：按章分组、显示中文名、复制可注入', () => {
  it('三条记录分两组，组头是「年 · 章名」，复制走注入的实现', async () => {
    const { ui, overlay } = setupDom();
    const copied: string[] = [];
    const view = new HistoryView({
      buttonHost: ui,
      panelHost: overlay,
      chapters: mini.chapters.chapters,
      nameOf: (speaker) => (speaker === 'jiaman' ? '家满' : undefined),
      copy: async (text) => {
        copied.push(text);
        return true;
      },
    });

    const state = {
      history: [
        { chapterId: 'prologue', nodeId: 'm1_open', speaker: 'jiaman', text: '门锁锈了。' },
        { chapterId: 'prologue', nodeId: 'm2_choice', speaker: 'jiaman', text: '柜子上有个铁盒。', choice: '打开' },
        { chapterId: 'ch01', nodeId: 'm9_open', speaker: undefined, text: '那年玉米长得很高。' },
      ],
    } as unknown as RuntimeState;

    view.show(state);
    expect(view.itemCount).toBe(3);
    expect(document.querySelectorAll('.history__group')).toHaveLength(2);
    expect(document.querySelector('.history__chapter')?.textContent).toBe('2026 · 序章·空屋');
    expect(document.querySelector('.history__who')?.textContent).toBe('家满');

    const copyBtn = document.querySelector<HTMLButtonElement>('.history__copy');
    copyBtn?.click();
    await Promise.resolve();
    expect(copied).toEqual(['门锁锈了。']);
  });
});

describe('SettingsView：语速四档与持久化', () => {
  it('选 2x 后写进 storage，并回调通知', () => {
    const { ui, overlay } = setupDom();
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    const onChange = vi.fn();

    const view = new SettingsView({ buttonHost: ui, panelHost: overlay, storage, onChange });
    view.set('2x');

    expect(view.speed).toBe('2x');
    expect(JSON.parse(store.get(SETTINGS_KEY) ?? '{}')).toEqual({ speed: '2x' });
    expect(onChange).toHaveBeenCalledWith('2x');
  });
});

describe('PROLOGUE 的入口还在（防止 mini 剧本被改成"跑不起来"）', () => {
  it('m1_open 是序章入口', () => {
    expect(PROLOGUE.entryNode).toBe('m1_open');
    expect((mini.chapters.chapters as Partial<Record<ChapterId, ChapterDef>>).prologue?.year).toBe(2026);
  });
});
