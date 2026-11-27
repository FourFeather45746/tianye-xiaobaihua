/**
 * 结局图鉴（T10-5）。
 *
 * 三条硬规则跟结局卡（D-22）严格一致：
 * 1. 未解锁的**明**结局只显示名字，summary 位置留白——不写「未解锁」，不画问号；
 * 2. E5 未解锁时**整个格子不存在**（连"还有一个"都不该透，留空行也是提示）；
 * 3. E5 解锁后才多出第 5 格，并标一行小字「隐藏结局」。
 *
 * 数据源是全局键 `tianye.endings.v1`，但组件**不读 storage**：
 * `unlocked` 由调用方传进来，这样组件能在 jsdom 里直接测，也守住"界面不读盘"。
 */
import type { EndingId, EndingMeta } from '../core/types';

export interface EndingGalleryOptions {
  /** 挂 #overlay */
  panelHost: HTMLElement;
  /** 五条结局的元数据（从 data/endings.json 来） */
  endings: Record<string, EndingMeta>;
  /** 音效出口（T-1） */
  onSfx?: (key: 'ui_open' | 'ui_close') => void;
}

/** 明结局的展示顺序（E5 永远最后，且默认不存在） */
const VISIBLE_ORDER: EndingId[] = ['E1', 'E2', 'E3', 'E4'];

export class EndingGallery {
  readonly el: HTMLDivElement;
  private readonly list: HTMLDivElement;
  private readonly count: HTMLParagraphElement;
  private openFlag = false;

  constructor(private readonly opts: EndingGalleryOptions) {
    const doc = opts.panelHost.ownerDocument;

    this.el = doc.createElement('div');
    this.el.className = 'gallery';
    this.el.dataset.state = 'hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', '结局');

    const sheet = doc.createElement('div');
    sheet.className = 'gallery__sheet';

    const head = doc.createElement('header');
    head.className = 'gallery__head';

    const title = doc.createElement('h2');
    title.className = 'gallery__title';
    title.textContent = '结局';

    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'gallery__close';
    close.textContent = '收起';
    close.addEventListener('click', () => this.close());

    head.append(title, close);

    this.list = doc.createElement('div');
    this.list.className = 'gallery__list';

    this.count = doc.createElement('p');
    this.count.className = 'gallery__count u-tabular';

    sheet.append(head, this.list, this.count);
    this.el.append(sheet);
    opts.panelHost.append(this.el);
  }

  get isOpen(): boolean {
    return this.openFlag;
  }

  /** 当前显示的格子数（测试用：未解锁 E5 时是 4） */
  get itemCount(): number {
    return this.list.querySelectorAll('.gallery__item').length;
  }

  open(unlocked: readonly EndingId[]): void {
    this.opts.onSfx?.('ui_open');
    this.openFlag = true;
    this.el.dataset.state = 'shown';
    this.render(unlocked);
  }

  close(): void {
    if (this.isOpen) this.opts.onSfx?.('ui_close');
    this.openFlag = false;
    this.el.dataset.state = 'hidden';
  }

  destroy(): void {
    this.close();
    this.el.remove();
  }

  private render(unlocked: readonly EndingId[]): void {
    const doc = this.el.ownerDocument;
    const had = new Set<EndingId>(unlocked);
    const frag = doc.createDocumentFragment();

    for (const id of VISIBLE_ORDER) {
      frag.append(this.renderItem(id, had.has(id), false));
    }

    // E5：没解锁就根本不渲染（不占位、不留空行）
    if (had.has('E5')) frag.append(this.renderItem('E5', true, true));

    this.list.replaceChildren(frag);

    // 分母固定 4，与结局卡同一算法；一个都没有时整行不显示
    const visible = VISIBLE_ORDER.filter((id) => had.has(id)).length;
    this.count.textContent = visible === 0 ? '' : `已解锁 ${visible} / 4`;
    this.count.hidden = visible === 0;
  }

  private renderItem(id: EndingId, unlocked: boolean, hidden: boolean): HTMLElement {
    const doc = this.el.ownerDocument;
    const meta = this.opts.endings[id];
    const item = doc.createElement('div');
    item.className = 'gallery__item';
    item.dataset.id = id;
    item.dataset.locked = unlocked ? 'false' : 'true';

    const name = doc.createElement('h3');
    name.className = 'gallery__name';
    // 名字是收集驱动力，未解锁也显示
    name.textContent = meta?.name ?? id;
    item.append(name);

    const summary = doc.createElement('p');
    summary.className = 'gallery__summary';
    // 未解锁：留白，不写「未解锁」，不画问号
    summary.textContent = unlocked ? (meta?.summary ?? '') : '';
    item.append(summary);

    if (hidden && unlocked) {
      const tag = doc.createElement('p');
      tag.className = 'gallery__tag';
      tag.textContent = '隐藏结局';
      item.append(tag);
    }

    return item;
  }
}
