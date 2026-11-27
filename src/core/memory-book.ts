/**
 * 记忆册的纯逻辑（T7-3）。
 *
 * 三件事：物证与真相卡的收集进度、人物档案的按章解锁、面板要用的一整份视图。
 * 这里不碰 DOM、不碰 Phaser、不读文件——数据由调用方传进来（core 不认识 data/ 在哪），
 * 这样它能在 node 里被直接单测，也不会因为某个 JSON 改了字段就让游戏起不来。
 *
 * 一条容易写错的地方：**档案是累积式的**。读到第四章不是"只显示第四章那一段"，
 * 而是"显示第一到第四章所有已解锁段落"。施工图 §5 把这条叫"一页越写越厚的笔记"。
 */

import { CHAPTER_ORDER } from './chapter-files';
import type { CardDef, ChapterId, ItemDef, RuntimeState } from './types';

/** 一段档案：绑定一章，读到了那一章就解锁这一段 */
export interface DossierStage {
  chapter: ChapterId;
  lines: string[];
}

/** 一份人物档案 */
export interface DossierDef {
  id: string;
  name: string;
  /** 村里人怎么叫他（"家满""大舅"）；姓名牌之外的口语称呼 */
  called: string;
  /** 一句话定位（"回村的人""留下的人"） */
  tag: string;
  /** 对应 characters.json 的 id，可多个（11 岁与 19 岁的家满是两个人形） */
  characterIds: string[];
  /** manifest.portraits 的键；null = 剪影人物，页面放墨影占位 */
  portrait: string | null;
  /** 相关物证 id（交叉引用，允许为空） */
  items: string[];
  stages: DossierStage[];
}

export interface MemoryBookData {
  dossiers: DossierDef[];
  items: ItemDef[];
  cards: CardDef[];
}

export interface MemoryBookItemEntry {
  def: ItemDef;
  unlocked: boolean;
}

export interface MemoryBookCardEntry {
  def: CardDef;
  unlocked: boolean;
}

export interface MemoryBookDossierEntry {
  def: DossierDef;
  unlocked: boolean;
  /** 已解锁的段落（累积式，按章序） */
  stages: DossierStage[];
}

export interface MemoryBookView {
  items: MemoryBookItemEntry[];
  itemCount: { have: number; total: number };
  cards: MemoryBookCardEntry[];
  cardCount: { have: number; total: number };
  dossiers: MemoryBookDossierEntry[];
  dossierCount: { have: number; total: number };
}

/**
 * 已解锁的段落。
 *
 * 用 `CHAPTER_ORDER.indexOf` 而不是字符串比较：章 id 是 `ch01`…`ch07`+`prologue`+`ending`，
 * 字符串比较下 `'ch07' < 'ch1'` 会为真（长度不同、'0' < '1'），一旦以后加两位数章号就静默错。
 */
export function unlockedStages(dossier: DossierDef, readChapters: readonly ChapterId[]): DossierStage[] {
  const read = new Set(readChapters);
  return dossier.stages.filter((stage) => read.has(stage.chapter));
}

/** 有没有解锁（一段都没有 = 没见过这个人） */
export function isDossierUnlocked(dossier: DossierDef, readChapters: readonly ChapterId[]): boolean {
  return unlockedStages(dossier, readChapters).length > 0;
}

/** 章序下标（给排序与调试用；未知章返回 -1，排最后） */
export function chapterRank(chapter: ChapterId): number {
  return CHAPTER_ORDER.indexOf(chapter);
}

/**
 * 面板要的一整份视图。
 *
 * 顺序：物证与真相卡按数据文件里的原顺序（那是按章排的，等于叙事顺序），
 * 档案也按数据文件顺序——**不按解锁先后重排**，否则玩家翻到第二页时列表会跳。
 */
export function buildMemoryBook(state: RuntimeState, data: MemoryBookData): MemoryBookView {
  const held = new Set(state.items);
  const cards = new Set(state.unlockedCards);
  const read = state.readChapters;

  const items = data.items.map((def) => ({ def, unlocked: held.has(def.id) }));
  const cardList = data.cards.map((def) => ({ def, unlocked: cards.has(def.id) }));
  const dossiers = data.dossiers.map((def) => {
    const stages = unlockedStages(def, read);
    return { def, unlocked: stages.length > 0, stages };
  });

  return {
    items,
    itemCount: { have: items.filter((x) => x.unlocked).length, total: items.length },
    cards: cardList,
    cardCount: { have: cardList.filter((x) => x.unlocked).length, total: cardList.length },
    dossiers,
    dossierCount: { have: dossiers.filter((x) => x.unlocked).length, total: dossiers.length },
  };
}

/**
 * 公元年 → 中文数字（"2026" → "二〇二六"）。
 *
 * 档案页的年份要按《语感基准》写中文数字，而 chapters.json 里是 number。
 * 只处理四位数年份；别的长度原样返回字符串——这是显示层的小工具，不该为它抛错。
 */
export function toChineseYear(year: number): string {
  const digits = '〇一二三四五六七八九';
  const text = String(Math.trunc(year));
  if (text.length !== 4) return text;
  return [...text].map((ch) => digits[Number(ch)] ?? ch).join('');
}
