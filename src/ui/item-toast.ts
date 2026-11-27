/**
 * 物证提示（T-B）：拿到物证时"浮出 → 停住 → 飞进记忆册"的那一下。
 *
 * 为什么单独一个文件：`game-ui.ts` 已经 800+ 行，塞进去以后没人愿意改它。
 * 这个组件只做三件事——
 *   1. 拿到 `items` 事件里的 id 列表，按 400ms 间隔**排队**播（一次拿三件不能叠成一坨）；
 *   2. 图从 `iconUrl` 来（和记忆册同一套），缺图时画一个墨点，**绝不显示破图**；
 *   3. 飞向记忆册按钮并让按钮闪一下——那一闪才是"东西进去了"的凭据。
 *
 * 三条硬约束（来自开工单 §3.4）：
 *   - 不许挡对话：整块 `pointer-events: none`，右下角；
 *   - 音频不可用时静默：这里根本不碰音频，响不响由调用方在 show 时顺手响一次；
 *   - 文本一律 DOM：这里天生是 DOM。
 */

/** 查表：物证 id → 展示所需的两个字段。UI 层不读盘，表由 boot 从 items.json 取好传下来 */
export interface ItemLookupEntry {
  name: string;
  icon: string;
}

export interface ItemToastOptions {
  /** 挂载点（一般是 #ui） */
  host: HTMLElement;
  /** id → { name, icon }；查不到就跳过这一件（宁可少播一条，不要显示 "undefined"） */
  lookup: (id: string) => ItemLookupEntry | undefined;
  /** 图标 key → URL；缺文件时返回空串（registry.iconUrl 的约定） */
  iconUrl: (iconKey: string) => string;
  /** 降动效：只淡入淡出一闪，不飞、不停 1.4 秒 */
  reducedMotion?: () => boolean;
  /** 每一件开始播时回调一次（调用方用它响 ui_item） */
  onShow?: () => void;
  /** 飞走时回调（调用方用它让记忆册按钮闪一下；组件自己也闪，这里给外部机会做别的） */
  onArrive?: () => void;
}

const QUEUE_GAP_MS = 400;
const FLOAT_MS = 120;
const HOLD_MS = 1400;
const FLY_MS = 320;
const REDUCED_MS = 420;

interface QueueItem {
  name: string;
  icon: string;
}

export class ItemToast {
  private readonly el: HTMLDivElement;
  private readonly lookup: ItemToastOptions['lookup'];
  private readonly iconUrlFn: ItemToastOptions['iconUrl'];
  private readonly reducedMotion: () => boolean;
  private readonly opts: ItemToastOptions;
  private readonly queue: QueueItem[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy = false;
  private destroyed = false;
  /** 当前正在播的元素（飞走后要能立刻移除） */
  private current: HTMLDivElement | undefined;

  constructor(options: ItemToastOptions) {
    this.opts = options;
    this.lookup = options.lookup;
    this.iconUrlFn = options.iconUrl;
    this.reducedMotion = options.reducedMotion ?? (() => false);

    const el = document.createElement('div');
    el.className = 'item-toast';
    el.dataset.state = 'hidden';
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-atomic', 'true');
    options.host.append(el);
    this.el = el;
  }

  get pending(): number {
    return this.queue.length + (this.busy ? 1 : 0);
  }

  /** 外部入口：一次可能拿到好几件 */
  show(ids: readonly string[]): void {
    if (this.destroyed || ids.length === 0) return;
    for (const id of ids) {
      const entry = this.lookup(id);
      if (!entry) continue; // 表里没有就别播，别给玩家看 undefined
      this.queue.push({ name: entry.name, icon: entry.icon });
    }
    if (!this.busy) this.next();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearTimer();
    this.current?.remove();
    this.current = undefined;
    this.queue.length = 0;
    this.el.remove();
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private next(): void {
    if (this.destroyed) return;
    const item = this.queue.shift();
    if (!item) {
      this.busy = false;
      return;
    }
    this.busy = true;
    this.playOne(item);
  }

  private playOne(item: QueueItem): void {
    const reduced = this.reducedMotion();
    const box = document.createElement('div');
    box.className = 'item-toast__item';
    box.dataset.state = 'enter';

    const iconWrap = document.createElement('div');
    iconWrap.className = 'item-toast__icon';
    const url = this.iconUrlFn(item.icon);
    if (url) {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.src = url;
      // 文件在清单里、但真的读不出来时也要退化成墨点，不能给玩家看破图
      img.addEventListener('error', () => {
        img.remove();
        iconWrap.dataset.missing = 'true';
      });
      iconWrap.append(img);
    } else {
      iconWrap.dataset.missing = 'true';
    }

    const label = document.createElement('span');
    label.className = 'item-toast__name';
    label.textContent = item.name;

    box.append(iconWrap, label);
    this.el.append(box);
    this.el.dataset.state = 'shown';
    this.current = box;
    this.opts.onShow?.();

    if (reduced) {
      // 降动效：不飞、不停 —— 一闪即过，但玩家仍看得见"拿到了什么"
      this.timer = setTimeout(() => this.finishOne(), REDUCED_MS);
      return;
    }

    // ① 浮出（120ms，CSS transition 负责）
    requestAnimationFrame(() => {
      if (this.destroyed) return;
      box.dataset.state = 'hold';
      // ② 停住 1400ms → ③ 飞走 320ms
      this.timer = setTimeout(() => this.flyAway(box), FLOAT_MS + HOLD_MS);
    });
  }

  private flyAway(box: HTMLDivElement): void {
    if (this.destroyed) return;
    const target = document.querySelector('.memory-open');
    if (target instanceof HTMLElement) {
      const from = box.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      const dx = to.left + to.width / 2 - (from.left + from.width / 2);
      const dy = to.top + to.height / 2 - (from.top + from.height / 2);
      box.style.setProperty('--fly-x', `${Math.round(dx)}px`);
      box.style.setProperty('--fly-y', `${Math.round(dy)}px`);
      box.dataset.state = 'fly';
      this.flashMemoryButton(target);
    } else {
      box.dataset.state = 'out';
    }
    this.timer = setTimeout(() => this.finishOne(), FLY_MS);
  }

  private flashMemoryButton(button: HTMLElement): void {
    button.classList.remove('is-flash');
    // 强制回流，否则连续两次 show 时类名没有"重新加上"的效果
    void button.offsetWidth;
    button.classList.add('is-flash');
    setTimeout(() => button.classList.remove('is-flash'), 620);
    this.opts.onArrive?.();
  }

  /** 收尾：把这一件撤掉，然后（如果还有排队）隔 400ms 播下一件 */
  private finishOne(): void {
    this.timer = setTimeout(() => {
      if (this.destroyed) return;
      this.current?.remove();
      this.current = undefined;
      if (this.queue.length === 0) {
        this.el.dataset.state = 'hidden';
        this.busy = false;
        return;
      }
      // 一次拿多件时，两件之间留 400ms 空当，不要首尾相接像卡带
      this.timer = setTimeout(() => this.next(), QUEUE_GAP_MS);
    }, 0);
  }
}
