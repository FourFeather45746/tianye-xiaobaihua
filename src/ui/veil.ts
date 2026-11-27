/**
 * 全屏墨色遮罩（T-A / T-C 共用）。
 *
 * 为什么抽出来：章节过场（合册前后）和「世安之死」的黑场要的是同一个东西——
 * 一块 `#14120E` 的全屏子，能淡入、能停住、能淡出，随时可以被一次点击跳过。
 * 写两份会出现"两边时长不一样、其中一份忘了 pointer-events"这类问题。
 *
 * 约定：
 *   - **只画墨色**，不写字、不加图（文字是对话层的事，图是 Canvas 的事）；
 *   - 遮罩在的时候**默认不吃点击**（`pointer-events: none`），由调用方自己决定
 *     要不要把"点击跳过"接在 document 上——过场不该顺手吞掉对话框的点击；
 *   - 所有方法都返回 Promise，`fadeOut` 结束后遮罩自动隐藏，**不会卡住演出**。
 */

export interface VeilOptions {
  host: HTMLElement;
  /** 降动效：所有时长压到 ≤160ms，且不做渐变（直接切换） */
  reducedMotion?: () => boolean;
  /**
   * 测试口：把「等 ms 毫秒」换成注入的实现。
   * 章节卡本来就支持这个（`ChapterCardOptions.wait`），过场的遮罩必须跟着一起注入，
   * 否则单测里真等 600ms，一跳过就变成时序竞态。
   */
  wait?: (ms: number) => Promise<void>;
}

const FALLBACK_MIN = 120;

export class Veil {
  readonly el: HTMLDivElement;
  private readonly reducedMotion: () => boolean;
  private readonly injected: ((ms: number) => Promise<void>) | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: (() => void) | undefined;

  constructor(options: VeilOptions) {
    this.reducedMotion = options.reducedMotion ?? (() => false);
    this.injected = options.wait;
    const el = document.createElement('div');
    el.className = 'veil';
    el.dataset.state = 'hidden';
    el.setAttribute('aria-hidden', 'true');
    options.host.append(el);
    this.el = el;
  }

  get isVisible(): boolean {
    return this.el.dataset.state !== 'hidden';
  }

  /** 淡入到全黑。返回"已经盖住了"的 Promise */
  fadeIn(ms: number): Promise<void> {
    const dur = this.scaled(ms);
    this.el.dataset.state = 'shown';
    this.el.style.transitionDuration = `${dur}ms`;
    return this.wait(dur);
  }

  /** 淡出并隐藏。返回"已经露出来了"的 Promise */
  fadeOut(ms: number): Promise<void> {
    const dur = this.scaled(ms);
    this.el.dataset.state = 'hidden';
    this.el.style.transitionDuration = `${dur}ms`;
    return this.wait(dur);
  }

  /** 立刻全黑（没有过渡）——用于"点了跳过，马上给我黑" */
  showNow(): void {
    this.clearTimer();
    this.el.dataset.state = 'shown';
    this.el.style.transitionDuration = '0ms';
  }

  /** 立刻隐藏 */
  hideNow(): void {
    this.clearTimer();
    this.el.dataset.state = 'hidden';
    this.el.style.transitionDuration = '0ms';
  }

  /** 点击跳过：把还在等的那个 Promise 立刻兑现，调用方继续往下走 */
  skip(): void {
    this.clearTimer();
    this.flush();
  }

  destroy(): void {
    this.clearTimer();
    this.flush();
    this.el.remove();
  }

  private scaled(ms: number): number {
    if (!this.reducedMotion()) return Math.max(0, ms);
    return Math.min(FALLBACK_MIN, Math.max(0, ms));
  }

  private wait(ms: number): Promise<void> {
    if (this.injected) return this.injected(ms);
    this.clearTimer();
    return new Promise<void>((resolve) => {
      this.pending = resolve;
      this.timer = setTimeout(() => this.flush(), ms);
    });
  }

  private flush(): void {
    this.clearTimer();
    const resolve = this.pending;
    this.pending = undefined;
    resolve?.();
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}
