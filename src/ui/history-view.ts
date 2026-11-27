/**
 * 回顾（历史）。
 *
 * 只读 `state.history`——那份记录里存的是**玩家当时读到的那一段文本**
 * （变体命中后的结果），不是节点里的 `lines` 兜底。重放一遍原文，而不是重算一遍，
 * 否则玩家会发现"我明明选的是石头的棱角，回头看怎么变成手电的光了"。
 */
import type { ChapterDef, ChapterId, DialogueRecord, RuntimeState } from '../core/types';

export interface HistoryViewOptions {
  /** 常驻按钮挂这里（#ui，跟对话框同一层，但贴右上角不遮对话） */
  buttonHost: HTMLElement;
  /** 面板挂这里（#overlay，盖住世界层） */
  panelHost: HTMLElement;
  /** 章节定义，用来出组头「1985 · 欢」 */
  chapters: Partial<Record<ChapterId, ChapterDef>>;
  /** speaker id → 中文名 */
  nameOf: (speaker: string | undefined) => string | undefined;
  /** 复制实现，可注入（测试用假剪贴板） */
  copy?: (text: string) => Promise<boolean>;
  /** 音效出口（T-1） */
  onSfx?: (key: 'ui_open' | 'ui_close') => void;
}

const MAX_ITEMS = 2000;

export class HistoryView {
  readonly button: HTMLButtonElement;
  readonly el: HTMLDivElement;
  private readonly scroll: HTMLDivElement;
  private readonly countEl: HTMLSpanElement;
  private open = false;

  constructor(private readonly opts: HistoryViewOptions) {
    const doc = opts.buttonHost.ownerDocument;

    this.button = doc.createElement('button');
    this.button.type = 'button';
    this.button.className = 'history-open';
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.textContent = '回顾';

    this.el = doc.createElement('div');
    this.el.className = 'history';
    this.el.dataset.state = 'hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', '回顾');

    const sheet = doc.createElement('div');
    sheet.className = 'history__sheet';

    const head = doc.createElement('header');
    head.className = 'history__head';

    const title = doc.createElement('h2');
    title.className = 'history__title';
    title.textContent = '回顾';

    this.countEl = doc.createElement('span');
    this.countEl.className = 'history__count u-tabular';

    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'history__close';
    close.textContent = '收起';
    close.addEventListener('click', () => this.close());

    head.append(title, this.countEl, close);

    this.scroll = doc.createElement('div');
    this.scroll.className = 'history__scroll';

    sheet.append(head, this.scroll);
    this.el.append(sheet);

    this.button.addEventListener('click', () => {
      this.button.dispatchEvent(new CustomEvent('history:toggle', { bubbles: true }));
    });

    opts.buttonHost.append(this.button);
    opts.panelHost.append(this.el);
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(state: RuntimeState): void {
    if (this.open) this.close();
    else this.show(state);
  }

  show(state: RuntimeState): void {
    this.opts.onSfx?.('ui_open');
    this.render(state);
    this.open = true;
    this.el.dataset.state = 'shown';
    this.button.setAttribute('aria-expanded', 'true');
  }

  close(): void {
    if (this.open) this.opts.onSfx?.('ui_close');
    this.open = false;
    this.el.dataset.state = 'hidden';
    this.button.setAttribute('aria-expanded', 'false');
  }

  /** 面板里当前渲染了多少条（测试用） */
  get itemCount(): number {
    return this.scroll.querySelectorAll('.history__item').length;
  }

  destroy(): void {
    this.button.remove();
    this.el.remove();
  }

  private render(state: RuntimeState): void {
    const doc = this.el.ownerDocument;
    const records = state.history.slice(-MAX_ITEMS);
    const frag = doc.createDocumentFragment();

    let lastChapter: string | undefined;
    let list: HTMLOListElement | undefined;

    for (const record of records) {
      if (record.chapterId !== lastChapter) {
        lastChapter = record.chapterId;
        const section = doc.createElement('section');
        section.className = 'history__group';

        const heading = doc.createElement('h3');
        heading.className = 'history__chapter';
        heading.textContent = this.chapterLabel(record.chapterId);
        section.append(heading);

        list = doc.createElement('ol');
        list.className = 'history__list';
        section.append(list);
        frag.append(section);
      }
      if (!list) continue;
      list.append(this.item(record));
    }

    if (records.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'history__empty u-mute';
      empty.textContent = '还没有读到任何一句。';
      frag.append(empty);
    }

    this.scroll.replaceChildren(frag);
    this.countEl.textContent = records.length === 0 ? '' : `${records.length} 句`;
  }

  private chapterLabel(chapterId: string): string {
    const def = this.opts.chapters[chapterId as ChapterId];
    if (!def) return chapterId;
    return `${def.year} · ${def.title}`;
  }

  private item(record: DialogueRecord): HTMLLIElement {
    const doc = this.el.ownerDocument;
    const li = doc.createElement('li');
    li.className = 'history__item';

    const row = doc.createElement('div');
    row.className = 'history__row';

    const who = this.opts.nameOf(record.speaker);
    if (who) {
      const nameEl = doc.createElement('span');
      nameEl.className = 'history__who';
      nameEl.textContent = who;
      row.append(nameEl);
    }

    const text = doc.createElement('span');
    text.className = who ? 'history__text' : 'history__text u-mute';
    text.textContent = record.text;
    row.append(text);

    const copy = doc.createElement('button');
    copy.type = 'button';
    copy.className = 'history__copy';
    copy.textContent = '复制';
    copy.addEventListener('click', () => {
      void this.copy(record.text, copy);
    });

    li.append(row, copy);

    if (record.choice) {
      const chosen = doc.createElement('p');
      chosen.className = 'history__choice u-mute';
      chosen.textContent = `选了「${record.choice}」`;
      li.append(chosen);
    }

    return li;
  }

  private async copy(text: string, btn: HTMLButtonElement): Promise<void> {
    const ok = await (this.opts.copy ?? defaultCopy)(text);
    btn.dataset.state = ok ? 'copied' : 'failed';
    btn.textContent = ok ? '已复制' : '复制失败';
    setTimeout(() => {
      btn.dataset.state = '';
      btn.textContent = '复制';
    }, 1200);
  }
}

/**
 * 复制。优先用 Clipboard API，不行就退回"选中文本"——
 * 至少在手机上玩家还能长按复制，比一个点了没反应的按钮强。
 */
async function defaultCopy(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 权限被拒、非安全上下文——继续往下走降级方案
  }
  try {
    const doc = typeof document === 'undefined' ? undefined : document;
    if (!doc) return false;
    const area = doc.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    doc.body.append(area);
    area.select();
    const ok = doc.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
