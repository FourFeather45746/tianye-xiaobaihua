/**
 * 对话框：打字机 + 姓名牌 + "继续"指示。
 *
 * 边界：这一层只认识"一段文本属于谁、属于哪一年"，不认识 flag、不认识存档。
 * 文本从 `node` 事件的 `lines` 来（注意不是 `node.lines`——变体命中后两者不是一回事），
 * 显示哪几行由 core 决定，这里只负责一个字一个字地露出来。
 */
import { Typewriter, type SpeedPreset } from './typewriter';

/** 时间字幕卡停留时长（T9-2 §1.2d）：够"看见→读完"，再长会拖节奏 */
const TIMECARD_MS = 1600;
import type { ScriptNode } from '../core/types';

/** 帧调度器。测试里换成手动时钟，浏览器里就是 requestAnimationFrame。 */
export interface FrameScheduler {
  now(): number;
  request(cb: () => void): number;
  cancel(id: number): void;
}

const rafScheduler: FrameScheduler = {
  now: () => (typeof performance === 'undefined' ? Date.now() : performance.now()),
  request: (cb) => requestAnimationFrame(cb),
  cancel: (id) => cancelAnimationFrame(id),
};

export interface SpeakerInfo {
  /** 中文名，例如"世遗"。绝不显示 id */
  name: string;
  /** 年代角标，例如 1969。未知就省略 */
  year?: number;
}

export interface DialogueViewOptions {
  parent: HTMLElement;
  /** 文本已显示完、玩家还想继续 */
  onAdvance: () => void;
  /** 每次显示新一屏时才读一次语速（设置面板改了立刻生效） */
  getSpeed: () => SpeedPreset;
  /** speaker id → 中文名 + 年代。返回 undefined 视为"没有姓名牌" */
  resolveSpeaker?: (speaker: string | undefined, chapterId: string) => SpeakerInfo | undefined;
  scheduler?: FrameScheduler;
  /** 音效出口（T-1）：推进一屏时响 ui_page */
  onSfx?: (key: 'ui_page') => void;
}

export interface DialoguePayload {
  node: ScriptNode;
  /** 这一屏真正要显示的文本（变体命中后的结果） */
  lines: readonly string[];
}

export class DialogueView {
  readonly el: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly plate: HTMLDivElement;
  private readonly nameEl: HTMLSpanElement;
  private readonly yearEl: HTMLSpanElement;
  private readonly moreEl: HTMLDivElement;
  private readonly live: HTMLParagraphElement;
  private readonly scheduler: FrameScheduler;

  private lines: HTMLParagraphElement[] = [];
  /** 时间字幕卡的定时器（T9-2）；用 setTimeout 而不是帧循环：它是一次性延时，不是动画 */
  private timeCardTimer: ReturnType<typeof setTimeout> | undefined;
  private tw: Typewriter | undefined;
  private startedAt = 0;
  private lastVisible = -1;
  private frame = 0;
  private current: DialoguePayload | undefined;

  constructor(private readonly opts: DialogueViewOptions) {
    const doc = opts.parent.ownerDocument;

    this.el = doc.createElement('div');
    this.el.className = 'dialogue';
    this.el.dataset.state = 'hidden';

    const inner = doc.createElement('div');
    inner.className = 'dialogue__inner';

    this.plate = doc.createElement('div');
    this.plate.className = 'dialogue__plate';

    this.nameEl = doc.createElement('span');
    this.nameEl.className = 'dialogue__name';

    this.yearEl = doc.createElement('span');
    this.yearEl.className = 'dialogue__year u-tabular';

    this.plate.append(this.nameEl, this.yearEl);

    this.body = doc.createElement('div');
    this.body.className = 'dialogue__body';

    // 给读屏用的一份完整文本：打字机一个字一个字地改 DOM，
    // 读屏软件会跟着念 40 遍，那不是无障碍，那是噪音。
    this.live = doc.createElement('p');
    this.live.className = 'dialogue__sr';
    this.live.setAttribute('aria-live', 'polite');
    this.live.setAttribute('aria-atomic', 'true');

    this.moreEl = doc.createElement('div');
    this.moreEl.className = 'dialogue__more';
    this.moreEl.setAttribute('aria-hidden', 'true');
    this.moreEl.textContent = '▾';

    inner.append(this.plate, this.body, this.live, this.moreEl);
    this.el.append(inner);
    opts.parent.append(this.el);

    this.scheduler = opts.scheduler ?? rafScheduler;
  }

  /** 现在有没有东西可点 */
  get active(): boolean {
    return this.current !== undefined;
  }

  get isTyping(): boolean {
    return this.tw !== undefined && !this.tw.complete;
  }

  show(payload: DialoguePayload): void {
    this.current = payload;
    this.lines = [];
    this.body.replaceChildren();
    this.lastVisible = -1;

    const node = payload.node;
    const speaker = this.opts.resolveSpeaker?.(node.speaker, node.chapter);
    const narration = speaker === undefined;

    this.el.dataset.state = 'shown';
    this.el.dataset.narration = narration ? 'true' : 'false';
    this.el.dataset.node = node.id;

    if (speaker) {
      this.nameEl.textContent = speaker.name;
      this.yearEl.textContent = speaker.year === undefined ? '' : String(speaker.year);
      this.plate.hidden = false;
    } else {
      this.nameEl.textContent = '';
      this.yearEl.textContent = '';
      this.plate.hidden = true;
    }

    for (let i = 0; i < payload.lines.length; i += 1) {
      const p = this.el.ownerDocument.createElement('p');
      p.className = 'dialogue__line';
      this.body.append(p);
      this.lines.push(p);
    }

    this.live.textContent = payload.lines.join('\n');

    /*
     * 时间字幕卡（T9-2）：跨年转场时先亮一张卡，再开始打字。
     *
     * 为什么不是"卡和字一起出来"：这一屏的作用就是交代时间跳了，字同时出现会把注意力拉走。
     * 所以先只显示卡、正文整块压成透明（不占位），约 1.6 秒后撤卡开局。
     * 打字机的时间轴从撤卡那一刻算起——否则卡还没撤字就打完了。
     */
    const timeCard = node.timeCard;
    if (timeCard) {
      this.showTimeCard(timeCard);
    } else {
      this.startTypewriter(payload.lines);
    }
  }

  /** 时间卡：亮 1.6 秒再收，收完才开始打字 */
  private showTimeCard(text: string): void {
    this.stopLoop();
    this.el.dataset.timecard = 'true';
    this.body.dataset.muted = 'true';
    this.moreEl.dataset.on = 'false';

    let p = this.el.querySelector<HTMLParagraphElement>('.dialogue__timecard');
    if (!p) {
      p = this.el.ownerDocument.createElement('p');
      p.className = 'dialogue__timecard';
      this.el.append(p);
    }
    p.textContent = text;

    this.cancelTimeCard();
    this.timeCardTimer = setTimeout(() => {
      this.timeCardTimer = undefined;
      this.el.dataset.timecard = 'false';
      this.body.dataset.muted = 'false';
      if (this.current) this.startTypewriter(this.current.lines);
    }, TIMECARD_MS);
  }

  private cancelTimeCard(): void {
    if (this.timeCardTimer !== undefined) {
      clearTimeout(this.timeCardTimer as unknown as ReturnType<typeof setTimeout>);
      this.timeCardTimer = undefined;
    }
  }

  private startTypewriter(lines: readonly string[]): void {
    this.tw = new Typewriter(lines, { cps: 40, speed: this.opts.getSpeed() });
    this.startedAt = this.scheduler.now();
    this.moreEl.dataset.on = 'false';

    if (this.tw.complete) {
      this.render();
      return;
    }
    this.startLoop();
  }

  hide(): void {
    this.stopLoop();
    this.cancelTimeCard();
    this.current = undefined;
    this.tw = undefined;
    this.el.dataset.state = 'hidden';
    this.el.dataset.node = '';
    this.el.dataset.timecard = 'false';
    this.body.dataset.muted = 'false';
    this.body.replaceChildren();
    this.lines = [];
  }

  /** 点击 / Space / Enter：没打完就补全，打完了就推进 */
  primary(): boolean {
    if (!this.current || !this.tw) return false;
    if (!this.tw.complete) {
      this.tw.finishAll();
      this.render();
      return true;
    }
    // 只在"这一屏真的读完了、玩家又点一下"时响；补全文本那一下不响，
    // 否则连点两下会响两声，听起来像卡了。
    this.opts.onSfx?.('ui_page');
    this.opts.onAdvance();
    return true;
  }

  /** Ctrl / 长按：只跳过当前这一行 */
  finishLine(): boolean {
    if (!this.current || !this.tw || this.tw.complete) return false;
    this.tw.finishLine();
    this.render();
    return true;
  }

  /**
   * 把这一屏直接补完（不推进）。
   *
   * 决策点弹出时要用：选项面板一出现，玩家读的是选项，
   * 底下还在一个字一个字地打，既读不下去也像卡住了。
   */
  finishAll(): boolean {
    if (!this.current || !this.tw || this.tw.complete) return false;
    this.tw.finishAll();
    this.render();
    this.stopLoop();
    return true;
  }

  destroy(): void {
    this.stopLoop();
    this.el.remove();
    this.current = undefined;
  }

  private startLoop(): void {
    this.stopLoop();
    const step = (): void => {
      this.tick(this.scheduler.now());
      if (this.tw && !this.tw.complete) this.frame = this.scheduler.request(step);
      else this.frame = 0;
    };
    this.frame = this.scheduler.request(step);
  }

  private stopLoop(): void {
    if (this.frame) this.scheduler.cancel(this.frame);
    this.frame = 0;
  }

  /** 供 rAF 与测试共用：把画面推到 `now` 这一时刻 */
  tick(now: number): void {
    if (!this.tw) return;
    this.tw.seek(now - this.startedAt);
    this.render();
  }

  private render(): void {
    if (!this.tw) return;
    const snap = this.tw.snapshot();
    const visible = this.tw.revealed();

    if (visible !== this.lastVisible) {
      for (let i = 0; i < snap.length; i += 1) {
        const item = snap[i];
        const p = this.lines[i];
        if (!item || !p) continue;
        // 按码点切，不会把生僻字切成半个
        const text = Array.from(item.text).slice(0, item.visible).join('');
        if (p.textContent !== text) p.textContent = text;
      }
      this.lastVisible = visible;
    }

    const done = this.tw.complete;
    this.moreEl.dataset.on = done ? 'true' : 'false';
    this.el.dataset.typing = done ? 'false' : 'true';
  }
}
