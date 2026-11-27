/**
 * 标题界面（T10-4）。
 *
 * 独立于 boot：这个组件只认 DOM，不 import Phaser、不读存档、不拼路径。
 * 首屏只加载 chapters.json + endings.json（由 app.ts 负责），
 * 所以标题能在 10KB 级的脚本下先亮起来，玩家不用等 50KB 的 manifest。
 *
 * 背景不是图：Phaser 那边照常画纸纹，标题只盖一层 92% 的宣纸罩，
 * 让纹理从底下透上来——零资源、零 Phaser 调用。
 */
export interface TitleMenuItem {
  /** 稳定 id（测试与 aria 用）：continue / new-game / load / gallery / settings */
  id: string;
  label: string;
  /** 副提示，例如「上次在一九八五 · 欢」「还没有存档」 */
  hint?: string;
  /** 禁用项（无存档时的「继续」） */
  disabled?: boolean;
  onSelect: () => void;
}

export interface TitleViewOptions {
  /** 挂 #overlay（不新增第四层） */
  panelHost: HTMLElement;
  /** 印章图；空串或加载失败时退化成 CSS 方块，不报错 */
  sealUrl?: string;
  title?: string;
  subtitle?: string;
  /** 版本行（v0.1.0 · 2026-11-25）。不传就不显示 */
  version?: string;
  items: TitleMenuItem[];
}

export class TitleView {
  readonly el: HTMLDivElement;
  private readonly menu: HTMLDivElement;
  private readonly seal: HTMLDivElement;
  private items: TitleMenuItem[];
  private cursor = 0;
  private openFlag = false;
  private readonly onKeyDown = (event: KeyboardEvent): void => this.handleKey(event);

  constructor(opts: TitleViewOptions) {
    const doc = opts.panelHost.ownerDocument;
    this.items = opts.items;

    this.el = doc.createElement('div');
    this.el.className = 'title';
    this.el.dataset.state = 'hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', opts.title ?? '田野里的小白花');

    const paper = doc.createElement('div');
    paper.className = 'title__paper';

    const body = doc.createElement('div');
    body.className = 'title__body';

    const title = doc.createElement('h1');
    title.className = 'title__title';
    title.textContent = opts.title ?? '田野里的小白花';

    const subtitle = doc.createElement('p');
    subtitle.className = 'title__subtitle';
    subtitle.textContent = opts.subtitle ?? '荠菜花开的时候';

    this.seal = doc.createElement('div');
    this.seal.className = 'title__seal';
    this.seal.dataset.asset = 'css';
    if (opts.sealUrl) {
      const img = doc.createElement('img');
      img.className = 'title__seal-img';
      img.alt = '';
      img.decoding = 'async';
      // 图没到就是 CSS 方块：印章缺失不该让标题开不出来
      img.addEventListener('load', () => {
        this.seal.dataset.asset = 'image';
      });
      img.src = opts.sealUrl;
      this.seal.append(img);
    }

    const text = doc.createElement('div');
    text.className = 'title__text';
    text.append(title, subtitle);
    body.append(text, this.seal);

    this.menu = doc.createElement('div');
    this.menu.className = 'title__menu';
    this.menu.setAttribute('role', 'menu');

    this.el.append(paper, body, this.menu);

    // 版本行：放最后，别抢书名的视觉重心
    if (opts.version) {
      const version = doc.createElement('div');
      version.className = 'title__version';
      version.textContent = opts.version;
      this.el.append(version);
    }

    opts.panelHost.append(this.el);
    this.renderMenu();
  }

  get isOpen(): boolean {
    return this.openFlag;
  }

  /** 菜单项数（测试用） */
  get itemCount(): number {
    return this.menu.querySelectorAll('.title__item').length;
  }

  /** 「继续」的可用性随存档变化，所以允许整体换一批 */
  setItems(items: TitleMenuItem[]): void {
    this.items = items;
    this.cursor = this.firstEnabled();
    this.renderMenu();
  }

  show(): void {
    this.openFlag = true;
    this.el.dataset.state = 'shown';
    this.cursor = this.firstEnabled();
    this.paintCursor();
    this.el.ownerDocument.addEventListener('keydown', this.onKeyDown);
    this.focusCurrent();
  }

  hide(): void {
    this.openFlag = false;
    this.el.dataset.state = 'hidden';
    this.el.ownerDocument.removeEventListener('keydown', this.onKeyDown);
  }

  destroy(): void {
    this.hide();
    this.el.remove();
  }

  /* ---------------------------------------------------------------- */

  private renderMenu(): void {
    const doc = this.el.ownerDocument;
    const frag = doc.createDocumentFragment();

    for (const item of this.items) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'title__item';
      btn.dataset.id = item.id;
      btn.dataset.disabled = item.disabled ? 'true' : 'false';
      btn.setAttribute('role', 'menuitem');
      btn.disabled = item.disabled === true;

      const label = doc.createElement('span');
      label.className = 'title__item-label';
      label.textContent = item.label;
      btn.append(label);

      if (item.hint) {
        const hint = doc.createElement('span');
        hint.className = 'title__item-hint';
        hint.textContent = item.hint;
        btn.append(hint);
      }

      btn.addEventListener('click', () => {
        if (item.disabled) return;
        this.cursor = this.indexById(item.id);
        this.paintCursor();
        item.onSelect();
      });

      frag.append(btn);
    }
    this.menu.replaceChildren(frag);
  }

  private handleKey(event: KeyboardEvent): void {
    if (!this.openFlag) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.move(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const item = this.items[this.cursor];
      if (item && !item.disabled) item.onSelect();
    }
  }

  /**
   * 上下移动时跳过禁用项。
   * 不跳的话，玩家在「继续（灰）」上按一下回车毫无反应，会以为键盘坏了。
   */
  private move(step: number): void {
    const total = this.items.length;
    if (total === 0) return;
    for (let i = 1; i <= total; i += 1) {
      const next = (this.cursor + step * i + total * 2) % total;
      if (!this.items[next]?.disabled) {
        this.cursor = next;
        this.paintCursor();
        this.focusCurrent();
        return;
      }
    }
  }

  private firstEnabled(): number {
    const index = this.items.findIndex((item) => !item.disabled);
    return index < 0 ? 0 : index;
  }

  private indexById(id: string): number {
    const index = this.items.findIndex((item) => item.id === id);
    return index < 0 ? 0 : index;
  }

  private paintCursor(): void {
    this.menu.querySelectorAll<HTMLButtonElement>('.title__item').forEach((btn, index) => {
      btn.dataset.active = index === this.cursor ? 'true' : 'false';
    });
  }

  private focusCurrent(): void {
    this.menu
      .querySelectorAll<HTMLButtonElement>('.title__item')
      [this.cursor]?.focus({ preventScroll: true });
  }
}
