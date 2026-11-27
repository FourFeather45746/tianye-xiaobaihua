/**
 * 章节卡 + 合册/翻册过场。
 *
 * 三段都在一个元素里做（黑场 → 合册 → 年代卡），不做三套 DOM：
 * 过场是"1.5 秒内不让人操作"的一件事，拆成三个组件只会让它更难保证"总时长 1.5 秒"。
 *
 * 素材两个都缺（bookClose / seal 还没交付），所以：
 * - 书册位用矩形 + 一条装订线画出来，图到了就换成 img；
 * - 印章位是一个朱红方块（朱红只在这一屏出现一次，符合"一屏不超过两处"）。
 */
import { Veil } from './veil';
import type { ChapterDef } from '../core/types';

export interface ChapterCardOptions {
  host: HTMLElement;
  /** registry.uiUrl('seal')，可能指向还不存在的文件 */
  sealUrl?: string;
  /** registry.uiUrl('bookClose')，同上 */
  bookUrl?: string;
  /** 过场总时长，默认 1500ms */
  durationMs?: number;
  /** 只留调用位：音效没交付，这里必须是"调了也不报错" */
  onBookSound?: () => void;
  /** 注入等待，测试里换成立即返回 */
  wait?: (ms: number) => Promise<void>;
  reducedMotion?: boolean;
}

export interface ChapterCardData {
  year: number;
  title: string;
  subtitle?: string;
  oneLine?: string;
  /** 这次过场是"进新章"还是"离开这一章" */
  phase?: 'enter' | 'leave';
}

export class ChapterCard {
  readonly el: HTMLDivElement;
  private readonly yearEl: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly oneLineEl: HTMLParagraphElement;
  private readonly sealEl: HTMLDivElement;
  private readonly sealImg: HTMLImageElement;
  private readonly bookEl: HTMLDivElement;
  private readonly bookImg: HTMLImageElement;

  private taps = 0;
  private readonly veil: Veil;
  private finish: (() => void) | undefined;
  private playing = false;
  /** 每次 play 换一张票，旧的 wait 回来时不许再动新的那一屏 */
  private ticket = 0;

  constructor(private readonly opts: ChapterCardOptions) {
    const doc = opts.host.ownerDocument;

    this.el = doc.createElement('div');
    this.el.className = 'chapter-card';
    this.el.dataset.state = 'hidden';
    this.el.setAttribute('aria-live', 'polite');

    this.bookEl = doc.createElement('div');
    this.bookEl.className = 'chapter-card__book';

    this.bookImg = doc.createElement('img');
    this.bookImg.className = 'chapter-card__bookimg';
    this.bookImg.alt = '';
    this.bookImg.hidden = true;
    if (opts.bookUrl) {
      this.bookImg.addEventListener('load', () => {
        this.bookImg.hidden = false;
        this.bookEl.dataset.asset = 'image';
      });
      this.bookImg.addEventListener('error', () => {
        this.bookImg.hidden = true;
        this.bookEl.dataset.asset = 'css';
      });
      this.bookImg.src = opts.bookUrl;
    }
    this.bookEl.append(this.bookImg);

    const card = doc.createElement('div');
    card.className = 'chapter-card__card';

    this.yearEl = doc.createElement('div');
    this.yearEl.className = 'chapter-card__year u-tabular';

    const titleRow = doc.createElement('div');
    titleRow.className = 'chapter-card__titlerow';

    this.titleEl = doc.createElement('div');
    this.titleEl.className = 'chapter-card__title';

    this.sealEl = doc.createElement('div');
    this.sealEl.className = 'chapter-card__seal';

    this.sealImg = doc.createElement('img');
    this.sealImg.className = 'chapter-card__sealimg';
    this.sealImg.alt = '';
    this.sealImg.hidden = true;
    if (opts.sealUrl) {
      this.sealImg.addEventListener('load', () => {
        this.sealImg.hidden = false;
        this.sealEl.dataset.asset = 'image';
      });
      this.sealImg.addEventListener('error', () => {
        this.sealImg.hidden = true;
        this.sealEl.dataset.asset = 'css';
      });
      this.sealImg.src = opts.sealUrl;
    }
    this.sealEl.append(this.sealImg);

    titleRow.append(this.titleEl, this.sealEl);

    this.oneLineEl = doc.createElement('p');
    this.oneLineEl.className = 'chapter-card__oneline';

    card.append(this.yearEl, titleRow, this.oneLineEl);
    this.el.append(this.bookEl, card);

    // 过场期间"输入不响应"，但连点两次放行——第一次点只当没听见，
    // 免得手快的人一进章就把章节卡点掉了，根本没看清自己在哪一年
    this.el.addEventListener('pointerdown', () => this.tap());

    opts.host.append(this.el);
    // 章节过场的墨色遮罩（T-A）：和卡片同层、独立元素，卡片收起后它还要再活 400ms
    this.veil = new Veil({
      host: opts.host,
      reducedMotion: () => opts.reducedMotion === true,
      wait: opts.wait,
    });
  }

  get busy(): boolean {
    return this.playing;
  }

  /** 连点两次才跳。返回是否已经跳过 */
  tap(): boolean {
    if (!this.playing) return false;
    this.taps += 1;
    if (this.taps < 2) return false;
    this.done();
    return true;
  }

  async play(data: ChapterCardData): Promise<'done' | 'skipped'> {
    // 三拍（T-A）：① 落黑 600ms → ② 合册 1800ms → ③ 回场 400ms，合计 2.8s。
    // 降动效时压成「一次淡入淡出」，合计 400ms，且不演合册。
    const reduced = this.opts.reducedMotion === true;
    const veilIn = reduced ? 0 : 600;
    const veilOut = reduced ? 0 : 400;
    const total = reduced ? 400 : (this.opts.durationMs ?? 1800);
    const ticket = (this.ticket += 1);
    this.taps = 0;
    this.playing = true;

    // ① 落黑：先把画面压到墨色，再让卡片上去——顺序反了就等于没遮。
    // 注入了 wait 的环境（单测 / 需要确定性时序的宿主）只播视觉、不等：
    // 那里"等"是宿主自己控制的，我们不能替它占用时间。
    const awaited = this.opts.wait === undefined;
    if (veilIn > 0) {
      const fading = this.veil.fadeIn(veilIn);
      if (awaited) {
        await fading;
        if (ticket !== this.ticket) return 'done';
      }
    }

    this.yearEl.textContent = String(data.year);
    this.titleEl.textContent = data.title;
    this.oneLineEl.textContent = data.oneLine ?? '';
    this.oneLineEl.hidden = !data.oneLine;
    this.el.dataset.phase = data.phase ?? 'enter';
    this.el.dataset.state = 'shown';
    this.el.dataset.skip = 'false';

    this.opts.onBookSound?.();

    const result = await new Promise<'done' | 'skipped'>((resolve) => {
      this.finish = () => resolve('skipped');
      const wait = this.opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
      void wait(total).then(() => {
        if (ticket !== this.ticket) return; // 这一屏已经被下一屏顶掉了，别回头改状态
        this.finish = undefined;
        resolve('done');
      });
    });

    if (ticket === this.ticket) {
      this.el.dataset.state = 'hidden';
      this.playing = false;
      this.finish = undefined;
    }

    // ③ 回场：卡片收起了，墨色还要再活一下，让新场景是「从黑里浮出来」的
    if (veilOut > 0) {
      const fading = this.veil.fadeOut(veilOut);
      if (awaited) await fading;
    } else {
      this.veil.hideNow();
    }
    return result;
  }

  /** 直接结束（测试与"跳过"共用） */
  done(): void {
    this.el.dataset.skip = 'true';
    const finish = this.finish;
    this.finish = undefined;
    finish?.();
  }

  destroy(): void {
    this.el.remove();
    // 遮罩也要收：它是自己 append 到 host 的，不跟着 this.el 走。
    // 漏掉的话每回标题再开一局就在 overlay 里多留一块 .veil，
    // 要是刚好在过场中销毁，那块遮罩会停在 opacity:1 —— 一块永久的黑屏盖住标题页
    this.veil.destroy();
  }
}

/** 章节卡的数据全从 chapters.json 来，这里只挑要显示的字段 */
export function toCardData(def: ChapterDef, phase: 'enter' | 'leave' = 'enter'): ChapterCardData {
  return {
    year: def.year,
    title: def.title,
    // 空副标题不传下去：结局章（hidden）的 subtitle 是空串，
    // 传成 '' 会在卡上留一条空白行，看上去像渲染坏了
    subtitle: def.subtitle === '' ? undefined : def.subtitle,
    oneLine: def.oneLine,
    phase,
  };
}
