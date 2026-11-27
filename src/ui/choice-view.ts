/**
 * 选项面板。
 *
 * 两条硬规矩：
 * 1) 能不能点**只看 `gates`**——门禁是 core 算的（B14 的"说"只有 F5≥2 才点得动），
 *    这里再算一遍就等于把规则抄了两份，迟早有一份对不上。
 * 2) 倒计时环只是"镜像"。真正落定的是 core 里的计时器，它到点会自己 choose。
 *    所以这里归零时不闪、不抖、不弹提示，只是把环填满然后停住。
 */
import type { Choice, ScriptNode } from '../core/types';
import type { ChoiceGate } from '../core/state';
import type { FrameScheduler } from './dialogue-view';

const rafScheduler: FrameScheduler = {
  now: () => (typeof performance === 'undefined' ? Date.now() : performance.now()),
  request: (cb) => requestAnimationFrame(cb),
  cancel: (id) => cancelAnimationFrame(id),
};

export interface ChoiceViewOptions {
  parent: HTMLElement;
  onChoose: (index: number) => void;
  scheduler?: FrameScheduler;
  /** 音效出口（T-1）：玩家按下选项时响 ui_choice */
  onSfx?: (key: 'ui_choice') => void;
}

export interface ChoicePayload {
  node: ScriptNode;
  choices: readonly Choice[];
  gates: readonly ChoiceGate[];
}

export class ChoiceView {
  readonly el: HTMLDivElement;
  private readonly promptEl: HTMLParagraphElement;
  private readonly listEl: HTMLDivElement;
  private readonly ringEl: HTMLDivElement;
  private readonly secondsEl: HTMLSpanElement;
  private readonly scheduler: FrameScheduler;

  private buttons: HTMLButtonElement[] = [];
  private frame = 0;
  private startedAt = 0;
  private durationMs = 0;
  private activeNode: string | undefined;

  constructor(private readonly opts: ChoiceViewOptions) {
    const doc = opts.parent.ownerDocument;

    this.el = doc.createElement('div');
    this.el.className = 'choice-panel';
    this.el.dataset.state = 'hidden';
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', '选择');

    this.promptEl = doc.createElement('p');
    this.promptEl.className = 'choice-panel__prompt';

    this.listEl = doc.createElement('div');
    this.listEl.className = 'choice-panel__list';

    const timer = doc.createElement('div');
    timer.className = 'choice-panel__timer';
    this.ringEl = doc.createElement('div');
    this.ringEl.className = 'choice-panel__ring';
    this.ringEl.style.setProperty('--p', '0');
    this.secondsEl = doc.createElement('span');
    this.secondsEl.className = 'choice-panel__seconds u-tabular';
    timer.append(this.ringEl, this.secondsEl);

    this.el.append(this.promptEl, this.listEl, timer);
    opts.parent.append(this.el);

    this.scheduler = opts.scheduler ?? rafScheduler;
  }

  get active(): boolean {
    return this.activeNode !== undefined;
  }

  /** 当前面板上有几个选项（测试用，顺带让 buttons 不至于"只写不读"） */
  get choiceCount(): number {
    return this.buttons.length;
  }

  /** 倒计时剩余比例（1 → 0）。没有计时器时是 null。测试用 */
  get timerProgress(): number | null {
    if (!this.activeNode || this.durationMs <= 0) return null;
    const left = 1 - (this.scheduler.now() - this.startedAt) / this.durationMs;
    return Math.min(1, Math.max(0, left));
  }

  show(payload: ChoicePayload): void {
    this.hide();
    this.activeNode = payload.node.id;

    const doc = this.el.ownerDocument;
    this.promptEl.textContent = payload.node.prompt ?? '';
    this.promptEl.hidden = this.promptEl.textContent === '';

    this.buttons = payload.choices.map((choice, index) => {
      const gate = payload.gates[index];
      const ok = gate?.ok ?? false;

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'choice';
      btn.dataset.index = String(index);
      btn.dataset.locked = ok ? 'false' : 'true';

      const text = doc.createElement('span');
      text.className = 'choice__text';
      text.textContent = choice.text;
      btn.append(text);

      if (!ok) {
        // 灰显的选项也要说清楚"为什么点不动"——不然玩家只会觉得界面坏了
        const hint = doc.createElement('span');
        hint.className = 'choice__hint';
        hint.textContent = gate?.hint ?? '现在还不能选。';
        btn.append(hint);
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
      } else {
        btn.addEventListener('click', (event) => {
          event.preventDefault();
          this.commit(index);
        });
      }

      this.listEl.append(btn);
      return btn;
    });

    this.el.dataset.state = 'shown';

    const seconds = payload.node.timed?.seconds ?? 0;
    if (seconds > 0) {
      this.durationMs = seconds * 1000;
      this.startedAt = this.scheduler.now();
      this.ringEl.style.setProperty('--p', '1');
      this.secondsEl.textContent = String(Math.ceil(seconds));
      this.el.dataset.timed = 'true';
      this.startLoop();
    } else {
      this.durationMs = 0;
      this.el.dataset.timed = 'false';
      this.ringEl.style.setProperty('--p', '0');
      this.secondsEl.textContent = '';
    }
  }

  hide(): void {
    this.stopLoop();
    if (this.activeNode === undefined) {
      this.el.dataset.state = 'hidden';
      return;
    }
    this.activeNode = undefined;
    this.durationMs = 0;
    this.buttons = [];
    this.listEl.replaceChildren();
    this.promptEl.textContent = '';
    this.el.dataset.state = 'hidden';
    this.el.dataset.timed = 'false';
  }

  destroy(): void {
    this.stopLoop();
    this.el.remove();
  }

  /** 供测试：推进到某一时刻，更新环 */
  tick(now: number): void {
    if (this.durationMs <= 0) return;
    const left = 1 - (now - this.startedAt) / this.durationMs;
    const clamped = Math.min(1, Math.max(0, left));
    this.ringEl.style.setProperty('--p', clamped.toFixed(3));
    this.secondsEl.textContent = String(Math.max(0, Math.ceil((clamped * this.durationMs) / 1000)));
    if (clamped <= 0) this.stopLoop();
  }

  private commit(index: number): void {
    if (this.activeNode === undefined) return;
    // 响在 hide 之前：收起面板不该改变这一下的手感
    this.opts.onSfx?.('ui_choice');
    // 立刻收起来：core 会同步派发下一个 node，如果面板还在，
    // 玩家会在新一屏上看到上一屏的选项，手快的还会点第二下
    this.hide();
    this.opts.onChoose(index);
  }

  private startLoop(): void {
    this.stopLoop();
    const step = (): void => {
      this.tick(this.scheduler.now());
      if (this.durationMs > 0) this.frame = this.scheduler.request(step);
      else this.frame = 0;
    };
    this.frame = this.scheduler.request(step);
  }

  private stopLoop(): void {
    if (this.frame) this.scheduler.cancel(this.frame);
    this.frame = 0;
  }
}
