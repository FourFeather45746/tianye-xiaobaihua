/**
 * 存档面板（T10-3）。
 *
 * 纯 DOM：不认 Phaser、不读 runtime state（除了保存时调用方递进来的 `getState`），
 * 所以能在 jsdom 里直接测。数据只来自 `SaveService.list()` 的摘要。
 *
 * 一条硬规矩：**槽序固定 slot1 → slot2 → slot3 → auto**，不按保存时间排。
 * 列表按时间排，玩家会找不到"我上次存在哪个槽"，而且存的槽会跳位置。
 */
import { SAVE_VERSION, type SaveService, type SaveSummary, type SlotId } from '../core/save';
import { toChineseYear } from '../core/memory-book';
import type { ChapterDef, ChapterId, RuntimeState } from '../core/types';

export type SaveMode = 'load' | 'save';

export interface SaveViewOptions {
  /** 面板挂 #overlay */
  panelHost: HTMLElement;
  save: SaveService;
  /** 章节定义：拿 title / year 显示「一九八五 · 欢」 */
  chapters: Partial<Record<ChapterId, ChapterDef>>;
  /** 分母（物证总数 / 真相卡总数），从 chapters.rules 来 */
  totals: { items: number; cards: number };
  /** 读档成功：交给应用外壳，由它销毁当前游戏并按新状态重开 */
  onLoad?: (slot: SlotId, state: RuntimeState) => void;
  /** 测试注入时钟（二次确认的 5 秒自动复原） */
  now?: () => number;
  /** 音效出口（T-1）：开关面板与存档成功 */
  onSfx?: (key: 'ui_open' | 'ui_close' | 'ui_save') => void;
}

export interface SaveOpenOptions {
  /** save 模式下取当前状态；没有就禁用存档（不是点了没反应） */
  getState?: () => RuntimeState;
}

const SLOT_NAMES: Record<SlotId, string> = {
  slot1: '槽一',
  slot2: '槽二',
  slot3: '槽三',
  auto: '自动',
};

/** 固定槽序，不跟随 list() 的时间倒序 */
const FIXED_ORDER: SlotId[] = ['slot1', 'slot2', 'slot3', 'auto'];

/** 二次确认多久自动复原（毫秒） */
const CONFIRM_MS = 5000;

interface PendingConfirm {
  slot: SlotId;
  kind: 'write' | 'load' | 'remove';
  at: number;
}

export class SaveView {
  readonly el: HTMLDivElement;
  private readonly list: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private mode: SaveMode = 'load';
  private openFlag = false;
  private summaries = new Map<SlotId, SaveSummary>();
  private pending: PendingConfirm | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private getState: (() => RuntimeState) | undefined;

  constructor(private readonly opts: SaveViewOptions) {
    const doc = opts.panelHost.ownerDocument;

    this.el = doc.createElement('div');
    this.el.className = 'save';
    this.el.dataset.state = 'hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', '存档');

    const sheet = doc.createElement('div');
    sheet.className = 'save__sheet';

    const head = doc.createElement('header');
    head.className = 'save__head';

    this.titleEl = doc.createElement('h2');
    this.titleEl.className = 'save__title';
    this.titleEl.textContent = '存档';

    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'save__close';
    close.textContent = '收起';
    close.addEventListener('click', () => this.close());

    head.append(this.titleEl, close);

    this.list = doc.createElement('div');
    this.list.className = 'save__list';

    sheet.append(head, this.list);
    this.el.append(sheet);
    opts.panelHost.append(this.el);
  }

  get isOpen(): boolean {
    return this.openFlag;
  }

  /** 当前显示的槽数（测试用） */
  get slotCount(): number {
    return this.list.querySelectorAll('.save__slot').length;
  }

  open(mode: SaveMode, opts: SaveOpenOptions = {}): void {
    this.opts.onSfx?.('ui_open');
    this.mode = mode;
    this.getState = opts.getState;
    this.pending = undefined;
    this.openFlag = true;
    this.titleEl.textContent = '存档';
    this.el.dataset.state = 'shown';
    this.refresh();
  }

  close(): void {
    if (this.isOpen) this.opts.onSfx?.('ui_close');
    this.openFlag = false;
    this.pending = undefined;
    this.el.dataset.state = 'hidden';
    this.clearNotice();
  }

  /** 重新读摘要并重绘（存档后、读档后、面板打开时都要调） */
  refresh(): void {
    this.summaries.clear();
    for (const s of this.opts.save.list()) this.summaries.set(s.slot, s);
    this.render();
  }

  destroy(): void {
    this.clearNotice();
    this.el.remove();
  }

  /* ---------------------------------------------------------------- *
   * 渲染
   * ---------------------------------------------------------------- */

  private render(): void {
    const doc = this.el.ownerDocument;
    const frag = doc.createDocumentFragment();

    for (const slot of FIXED_ORDER) {
      frag.append(this.renderSlot(slot));
    }
    this.list.replaceChildren(frag);
  }

  private renderSlot(slot: SlotId): HTMLElement {
    const doc = this.el.ownerDocument;
    const summary = this.summaries.get(slot);

    const row = doc.createElement('div');
    row.className = 'save__slot';
    row.dataset.slot = slot;
    row.dataset.empty = summary ? 'false' : 'true';

    const name = doc.createElement('h3');
    name.className = 'save__slot-name';
    name.textContent = SLOT_NAMES[slot];
    row.append(name);

    if (!summary) {
      const empty = doc.createElement('p');
      empty.className = 'save__slot-empty';
      empty.textContent = '空';
      row.append(empty);
      // 空槽在 save 模式下可以直接存
      if (this.mode === 'save') row.append(this.actionButton(slot, 'write', '存档'));
      return row;
    }

    // 版本比当前新：列表里看得见、但读不了。必须显式说清，
    // 否则玩家点下去毫无反应，看着像坏了。
    const tooNew = summary.saveVersion > SAVE_VERSION;
    if (tooNew) row.dataset.tooNew = 'true';

    const chapter = doc.createElement('p');
    chapter.className = 'save__slot-chapter';
    chapter.textContent = this.chapterLabel(summary.chapterId);
    row.append(chapter);

    const stats = doc.createElement('p');
    stats.className = 'save__slot-stats u-tabular';
    stats.textContent = `物证 ${summary.itemsCount} / ${this.opts.totals.items} · 真相卡 ${summary.cardsCount} / ${this.opts.totals.cards}`;
    row.append(stats);

    const time = doc.createElement('p');
    time.className = 'save__slot-time u-tabular';
    time.textContent = `${formatDuration(summary.playSeconds)} · ${formatStamp(summary.savedAt)}`;
    row.append(time);

    const preview = doc.createElement('p');
    preview.className = 'save__slot-preview';
    preview.textContent = summary.preview ? `「${summary.preview}」` : '';
    row.append(preview);

    const actions = doc.createElement('div');
    actions.className = 'save__slot-actions';

    if (tooNew) {
      const note = doc.createElement('span');
      note.className = 'save__slot-note';
      note.textContent = '来自更新版本，无法读取';
      actions.append(note);
    } else if (this.mode === 'save') {
      actions.append(this.actionButton(slot, 'write', '存档'));
    } else {
      actions.append(this.actionButton(slot, 'load', '读取'));
    }

    // 自动槽不给删：它是游戏自己写的，玩家删了会以为进度丢了
    if (slot !== 'auto') {
      actions.append(this.actionButton(slot, 'remove', '删除'));
    }
    row.append(actions);

    return row;
  }

  private actionButton(slot: SlotId, kind: PendingConfirm['kind'], label: string): HTMLButtonElement {
    const doc = this.el.ownerDocument;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'save__slot-action';
    btn.dataset.action = kind;

    const summary = this.summaries.get(slot);
    const tooNew = summary !== undefined && summary.saveVersion > SAVE_VERSION;

    if (kind === 'write' && !this.getState) {
      btn.textContent = label;
      btn.disabled = true;
      btn.title = '现在不能存档';
      return btn;
    }
    if (kind !== 'remove' && tooNew) {
      btn.textContent = label;
      btn.disabled = true;
      return btn;
    }

    const waiting = this.pending && this.pending.slot === slot && this.pending.kind === kind;
    btn.textContent = waiting ? this.confirmLabel(kind) : label;
    btn.addEventListener('click', () => this.onAction(slot, kind));
    return btn;
  }

  private confirmLabel(kind: PendingConfirm['kind']): string {
    if (kind === 'remove') return '确定删除？';
    if (kind === 'write') return '覆盖这个存档？';
    return '读档会丢掉现在的进度';
  }

  /* ---------------------------------------------------------------- *
   * 交互
   * ---------------------------------------------------------------- */

  private onAction(slot: SlotId, kind: PendingConfirm['kind']): void {
    const now = this.opts.now?.() ?? Date.now();
    const waiting = this.pending && this.pending.slot === slot && this.pending.kind === kind;

    /*
     * 空槽直接存：空槽没有东西可覆盖，还问一句「覆盖这个存档？」是错的文案，
     * 而且白让玩家多点一次——这是"确认"最不该出现的地方。
     */
    if (kind === 'write' && !this.summaries.has(slot)) {
      this.pending = undefined;
      this.doWrite(slot);
      return;
    }

    /*
     * 读档的两级确认只在"游戏里有进度可丢"时才需要（`getState` 存在 = 游戏内读档）。
     * 标题界面没有当前进度，再问一遍"读档会丢掉现在的进度"是假警告。
     */
    if (kind === 'load' && !this.getState) {
      this.pending = undefined;
      this.doLoad(slot);
      return;
    }

    // 第一次点：只进入"等你再点一次"；5 秒内不点就复原
    if (!waiting || now - (this.pending?.at ?? 0) > CONFIRM_MS) {
      this.pending = { slot, kind, at: now };
      this.render();
      return;
    }

    this.pending = undefined;
    if (kind === 'remove') {
      this.opts.save.remove(slot);
      this.refresh();
      return;
    }
    if (kind === 'write') {
      this.doWrite(slot);
      return;
    }
    this.doLoad(slot);
  }

  private doWrite(slot: SlotId): void {
    const state = this.getState?.();
    if (!state) {
      this.showNotice('现在不能存档');
      return;
    }
    const ok = this.opts.save.write(slot, state, previewOf(state));
    if (!ok) {
      // 失败时面板不关、槽内容不变：让玩家知道"刚才那下没成"
      this.showNotice('存不上，浏览器存储满了');
      return;
    }
    this.opts.onSfx?.('ui_save');
    this.refresh();
  }

  private doLoad(slot: SlotId): void {
    const state = this.opts.save.read(slot);
    if (!state) {
      // 版本过新 / 坏档：list() 看得见但 read() 拿不到
      this.showNotice('来自更新版本，无法读取');
      return;
    }
    this.close();
    this.opts.onLoad?.(slot, state);
  }

  private showNotice(text: string): void {
    const doc = this.el.ownerDocument;
    this.clearNotice();
    const note = doc.createElement('p');
    note.className = 'save__notice';
    note.textContent = text;
    this.el.querySelector('.save__sheet')?.append(note);
    this.noticeTimer = setTimeout(() => note.remove(), CONFIRM_MS);
  }

  private clearNotice(): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = undefined;
    this.el.querySelector('.save__notice')?.remove();
  }

  /* ---------------------------------------------------------------- *
   * 文案
   * ---------------------------------------------------------------- */

  private chapterLabel(id: ChapterId): string {
    const def = this.opts.chapters[id];
    // 查不到就显示原文（ch99），绝不显示 undefined
    if (!def) return String(id);
    return `${toChineseYear(def.year)} · ${def.title}`;
  }
}

/* ------------------------------------------------------------------ *
 * 纯函数（导出给测试）
 * ------------------------------------------------------------------ */

/** 时长文案：<60「玩了 不到 1 分」/ <3600「玩了 23 分」/ ≥3600「玩了 1 小时 23 分」 */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return '玩了 不到 1 分';
  const minutes = Math.floor(s / 60);
  if (s < 3600) return `玩了 ${minutes} 分`;
  const hours = Math.floor(minutes / 60);
  return `玩了 ${hours} 小时 ${minutes % 60} 分`;
}

/**
 * 存档时间：本地时区 `YYYY-MM-DD HH:mm`。
 * 这里**故意不用汉字**——存档管理要精确，玩家要能分辨"哪一份更新"。
 */
export function formatStamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 存档时写进快照的那句预览（与列表显示同一句） */
function previewOf(state: RuntimeState): string {
  const last = state.history[state.history.length - 1];
  if (!last) return '';
  const first = (last.text.split('\n')[0] ?? '').trim();
  return first.length <= 24 ? first : `${first.slice(0, 24)}…`;
}
