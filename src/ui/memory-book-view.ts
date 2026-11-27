/**
 * 记忆册面板（T7-4）。
 *
 * 三个页签：物证 / 真相卡 / 档案。骨架跟回顾（history-view）一样——常驻按钮 + 模态 sheet，
 * 因为玩家对"右上角那一排按钮里再点开一张纸"已经有肌肉记忆了，换一套交互只会让人找不到。
 *
 * 两条刻意的克制：
 * 1. **锁定态什么都不说**。物证格是一块墨影，真相卡是一张空白纸，档案只显示名字 +
 *    「还没见过」。不写"在第 3 章可获得"这种提示——那等于把叙事结构提前交代了。
 * 2. **档案不给连接**。第九份只有三句转述，页面不替玩家把线索串起来（动它会毁 E5）。
 */
import type { CardDef, ChapterId, ChapterDef, ItemDef, RuntimeState } from '../core/types';
import {
  buildMemoryBook,
  toChineseYear,
  type DossierDef,
  type MemoryBookData,
  type MemoryBookView as MemoryBookSnapshot,
} from '../core/memory-book';

export type MemoryBookTab = 'items' | 'cards' | 'dossiers';

export interface MemoryBookViewOptions {
  /** 常驻按钮挂这里（#ui，与对话框同层） */
  buttonHost: HTMLElement;
  /** 面板挂这里（#overlay） */
  panelHost: HTMLElement;
  /** 数据：档案 + 物证 + 真相卡（由 boot.ts 注入，core 不读盘） */
  data: MemoryBookData;
  /** 章 id → 章定义，用来出年份与章名 */
  chapters: Partial<Record<ChapterId, ChapterDef>>;
  /** 物证图标 URL（registry.iconUrl）；缺图返回空串 */
  iconUrl: (iconKey: string) => string;
  /** 音效出口（T-1） */
  onSfx?: (key: 'ui_open' | 'ui_close' | 'ui_page') => void;
  /** 立绘 URL（registry.portraitUrl）；档案解锁态左侧那张。缺这张就不画 */
  portraitUrl?: (characterId: string, expr?: string) => string;
}

const TAB_LABELS: Record<MemoryBookTab, string> = {
  items: '物证',
  cards: '真相卡',
  dossiers: '档案',
};

export class MemoryBookView {
  readonly button: HTMLButtonElement;
  readonly el: HTMLDivElement;
  private readonly scroll: HTMLDivElement;
  private readonly tabs = new Map<MemoryBookTab, HTMLButtonElement>();
  private readonly counts = new Map<MemoryBookTab, HTMLSpanElement>();
  private tab: MemoryBookTab = 'items';
  private open = false;
  private view: MemoryBookSnapshot | undefined;

  constructor(private readonly opts: MemoryBookViewOptions) {
    const doc = opts.buttonHost.ownerDocument;

    this.button = doc.createElement('button');
    this.button.type = 'button';
    this.button.className = 'memory-open';
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.textContent = '记忆册';

    this.el = doc.createElement('div');
    this.el.className = 'memory';
    this.el.dataset.state = 'hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', '记忆册');

    const sheet = doc.createElement('div');
    sheet.className = 'memory__sheet';

    const head = doc.createElement('header');
    head.className = 'memory__head';

    const title = doc.createElement('h2');
    title.className = 'memory__title';
    title.textContent = '记忆册';

    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'memory__close';
    close.textContent = '收起';
    close.addEventListener('click', () => this.close());

    head.append(title, close);

    const tabBar = doc.createElement('div');
    tabBar.className = 'memory__tabs';
    tabBar.setAttribute('role', 'tablist');

    for (const key of ['items', 'cards', 'dossiers'] as MemoryBookTab[]) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'memory__tab';
      btn.dataset.tab = key;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', key === this.tab ? 'true' : 'false');

      const label = doc.createElement('span');
      label.textContent = TAB_LABELS[key];
      const count = doc.createElement('span');
      count.className = 'memory__tabcount u-tabular';
      btn.append(label, count);

      btn.addEventListener('click', () => {
        this.tab = key;
        // 换页签不重算数据：数据只在打开时算一次，切页签只是重画
        this.render();
      });
      this.tabs.set(key, btn);
      this.counts.set(key, count);
      tabBar.append(btn);
    }

    this.scroll = doc.createElement('div');
    this.scroll.className = 'memory__scroll';

    sheet.append(head, tabBar, this.scroll);
    this.el.append(sheet);

    this.button.addEventListener('click', () => {
      this.button.dispatchEvent(new CustomEvent('memory:toggle', { bubbles: true }));
    });

    opts.buttonHost.append(this.button);
    opts.panelHost.append(this.el);
  }

  get isOpen(): boolean {
    return this.open;
  }

  get currentTab(): MemoryBookTab {
    return this.tab;
  }

  /** 当前页签渲染了多少格（测试用） */
  get cellCount(): number {
    return this.scroll.querySelectorAll('[data-cell]').length;
  }

  toggle(state: RuntimeState): void {
    if (this.open) this.close();
    else this.show(state);
  }

  show(state: RuntimeState): void {
    this.opts.onSfx?.('ui_open');
    this.view = buildMemoryBook(state, this.opts.data);
    this.open = true;
    this.el.dataset.state = 'shown';
    this.button.setAttribute('aria-expanded', 'true');
    this.render();
  }

  close(): void {
    if (this.el.dataset.state === 'shown') this.opts.onSfx?.('ui_close');
    this.open = false;
    this.el.dataset.state = 'hidden';
    this.button.setAttribute('aria-expanded', 'false');
  }

  destroy(): void {
    this.button.remove();
    this.el.remove();
  }

  private render(): void {
    const view = this.view;
    if (!view) return;

    for (const [key, btn] of this.tabs) {
      const active = key === this.tab;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.dataset.active = active ? 'true' : 'false';
      const count = this.counts.get(key);
      if (!count) continue;
      if (key === 'items') count.textContent = `${view.itemCount.have}/${view.itemCount.total}`;
      else if (key === 'cards') count.textContent = `${view.cardCount.have}/${view.cardCount.total}`;
      else count.textContent = `${view.dossierCount.have}/${view.dossierCount.total}`;
    }

    if (this.tab === 'items') this.scroll.replaceChildren(this.renderItems(view));
    else if (this.tab === 'cards') this.scroll.replaceChildren(this.renderCards(view));
    else this.scroll.replaceChildren(this.renderDossiers(view));
  }

  private renderItems(view: MemoryBookSnapshot): DocumentFragment {
    const doc = this.el.ownerDocument;
    const frag = doc.createDocumentFragment();
    const grid = doc.createElement('div');
    grid.className = 'memory__grid';

    for (const entry of view.items) {
      const cell = doc.createElement('div');
      cell.className = 'memory__cell';
      cell.dataset.cell = 'item';
      cell.dataset.itemId = entry.def.id;
      cell.dataset.unlocked = entry.unlocked ? 'true' : 'false';

      const url = this.opts.iconUrl(entry.def.icon);
      if (entry.unlocked && url) {
        const img = doc.createElement('img');
        img.className = 'memory__icon';
        img.src = url;
        img.alt = '';
        img.decoding = 'async';
        cell.append(img);
      } else {
        // 锁定：一块墨影。不放文字、不放"？"、不放第几章——那是剧透的另一种写法
        const ink = doc.createElement('span');
        ink.className = 'memory__ink';
        cell.append(ink);
      }

      const name = doc.createElement('span');
      name.className = 'memory__cellname';
      name.textContent = entry.unlocked ? entry.def.name : '';
      cell.append(name);

      if (entry.unlocked) cell.title = `${entry.def.name} · ${entry.def.year} 年`;
      grid.append(cell);
    }

    frag.append(grid);
    return frag;
  }

  private renderCards(view: MemoryBookSnapshot): DocumentFragment {
    const doc = this.el.ownerDocument;
    const frag = doc.createDocumentFragment();
    const list = doc.createElement('ol');
    list.className = 'memory__cards';

    for (const entry of view.cards) {
      const li = doc.createElement('li');
      li.className = 'memory__card';
      li.dataset.cell = 'card';
      li.dataset.unlocked = entry.unlocked ? 'true' : 'false';

      const name = doc.createElement('h3');
      name.className = 'memory__cardname';
      name.textContent = entry.unlocked ? entry.def.name : '';

      const body = doc.createElement('p');
      body.className = 'memory__cardtext';
      body.textContent = entry.unlocked ? entry.def.text : '';

      if (!entry.unlocked) {
        // 空白纸 + 一道墨痕，靠 CSS 画；这里只留一个语义钩子
        li.append(name, body);
      } else {
        li.append(name, body);
        // 配对的两件物证并排放着——只并置，不写因果（D-16）
        const chips = this.chipsFor(entry.def.pair);
        if (chips) li.append(chips);
      }
      list.append(li);
    }

    frag.append(list);
    return frag;
  }

  private renderDossiers(view: MemoryBookSnapshot): DocumentFragment {
    const doc = this.el.ownerDocument;
    const frag = doc.createDocumentFragment();

    for (const entry of view.dossiers) {
      const section = doc.createElement('section');
      section.className = 'memory__dossier';
      section.dataset.cell = 'dossier';
      section.dataset.unlocked = entry.unlocked ? 'true' : 'false';

      const head = doc.createElement('header');
      head.className = 'memory__dhead';

      const name = doc.createElement('h3');
      name.className = 'memory__dname';
      name.textContent = entry.def.name;

      const called = doc.createElement('span');
      called.className = 'memory__dcalled';
      // 只写叫法，不拼「村里人叫」——叫法归 called，关系归 tag；
      // 拼前缀会渲染成「村里人叫大舅 · 大舅」，同一个词出现两次。
      called.textContent = entry.def.called === entry.def.name ? '' : entry.def.called;

      const tag = doc.createElement('span');
      tag.className = 'memory__dtag';
      tag.textContent = entry.def.tag;

      head.append(name, called, tag);

      const portrait = entry.unlocked ? this.portraitFor(entry.def) : undefined;
      if (portrait) section.append(portrait);

      if (entry.unlocked) {
        const stages = doc.createElement('div');
        stages.className = 'memory__dstages';
        for (const stage of entry.stages) {
          const block = doc.createElement('div');
          block.className = 'memory__dstage';

          const when = doc.createElement('span');
          when.className = 'memory__dyear u-tabular';
          when.textContent = toChineseYear(this.yearOf(stage.chapter));

          const lines = doc.createElement('p');
          lines.className = 'memory__dlines';
          lines.textContent = stage.lines.join('\n');

          block.append(when, lines);
          stages.append(block);
        }
        section.append(head, stages);
        // 人挂着他的东西。第九份（归乡的司机）没有东西，这一行就该是空的
        const chips = this.chipsFor(entry.def.items);
        if (chips) section.append(chips);
      } else {
        const unknown = doc.createElement('p');
        unknown.className = 'memory__dunknown u-mute';
        unknown.textContent = '还没见过';
        section.append(head, unknown);
      }

      if (entry.def.portrait === null) section.dataset.silhouette = 'true';
      frag.append(section);
    }

    return frag;
  }

  private yearOf(chapterId: ChapterId): number {
    const def = this.opts.chapters[chapterId];
    return def ? def.year : 0;
  }

  /** 关联物证的小图标 chip：只并置，不解释它们为什么在一起（D-16） */
  private chipsFor(ids: readonly string[]): HTMLDivElement | undefined {
    const doc = this.el.ownerDocument;
    const items = ids
      .map((id) => this.opts.data.items.find((item) => item.id === id))
      .filter((item): item is ItemDef => item !== undefined);
    if (items.length === 0) return undefined;

    const row = doc.createElement('div');
    row.className = 'memory__chips';
    for (const item of items) {
      const chip = doc.createElement('button');
      chip.type = 'button';
      chip.className = 'memory__chip';
      chip.dataset.itemId = item.id;
      const url = this.opts.iconUrl(item.icon);
      if (url) {
        const img = doc.createElement('img');
        img.src = url;
        img.alt = '';
        img.decoding = 'async';
        chip.append(img);
      }
      const label = doc.createElement('span');
      label.textContent = item.name;
      chip.append(label);
      chip.addEventListener('click', () => this.focusItem(item.id));
      row.append(chip);
    }
    return row;
  }

  /** 点 chip 落到物证页那一格：切页签、滚到中间、闪一下 */
  private focusItem(itemId: string): void {
    if (this.tab !== 'items') {
      this.tab = 'items';
      this.render();
    }
    const cell = this.scroll.querySelector<HTMLElement>(`[data-item-id="${itemId}"]`);
    if (!cell) return;
    cell.classList.add('is-flash');
    cell.scrollIntoView({ block: 'center' });
    window.setTimeout(() => cell.classList.remove('is-flash'), 900);
  }

  private portraitFor(def: DossierDef): HTMLImageElement | undefined {
    if (def.portrait === null) return undefined;
    const url = this.opts.portraitUrl?.(def.portrait) ?? '';
    if (!url) return undefined;
    const img = this.el.ownerDocument.createElement('img');
    img.className = 'memory__portrait';
    img.src = url;
    img.alt = '';
    img.decoding = 'async';
    return img;
  }
}

/** 便于测试与外部按需构造：把三份数据合成一个 MemoryBookData */
export function makeMemoryBookData(
  dossiers: DossierDef[],
  items: ItemDef[],
  cards: CardDef[],
): MemoryBookData {
  return { dossiers, items, cards };
}
