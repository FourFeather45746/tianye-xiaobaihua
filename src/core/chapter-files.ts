/**
 * 章节 id ↔ 剧本文件名 的唯一映射表。
 *
 * 为什么要有这张表，而不是在加载器里写 `import.meta.glob('./nodes/*.json')` 然后从文件名反推章节：
 * 文件名带中文音译（`ch01_huan`），一旦编剧或者手滑改了名，加载器会安静地少加载一章，
 * 玩家玩到那一章才白屏。有了显式映射，validate 就能在构建期报"ch01 找不到对应文件"。
 *
 * 放 core/ 里而不是 tools/ 里：加载器（运行时要用的）和校验器（构建期用的）必须查同一张表，
 * 否则两边的"正确答案"会慢慢漂开。
 */
import type { ChapterId } from './types';

/** 章节 → 文件名（相对 data/script/nodes/）。顺序即章节推进顺序 */
export const CHAPTER_FILES: Readonly<Record<ChapterId, string>> = {
  prologue: 'ch00_prologue.json',
  ch01: 'ch01_huan.json',
  ch02: 'ch02_mo.json',
  ch03: 'ch03_yi.json',
  ch04: 'ch04_zui.json',
  ch05: 'ch05_li.json',
  ch06: 'ch06_meng.json',
  ch07: 'ch07_gui.json',
  ending: 'ending_gui.json',
};

/** 章节推进顺序。chapters.json 的书写顺序是契约，这里只是它的类型安全镜像 */
export const CHAPTER_ORDER: readonly ChapterId[] = [
  'prologue',
  'ch01',
  'ch02',
  'ch03',
  'ch04',
  'ch05',
  'ch06',
  'ch07',
  'ending',
];

const FILE_TO_CHAPTER = new Map<string, ChapterId>(
  Object.entries(CHAPTER_FILES).map(([id, file]) => [file, id as ChapterId]),
);

/** 文件名 → 章节 id；不认识的返回 undefined（validate 据此报"多了一个来历不明的文件"） */
export function chapterIdOfFile(file: string): ChapterId | undefined {
  return FILE_TO_CHAPTER.get(file.replace(/^.*[\\/]/, ''));
}

/** 章节 id → 文件名 */
export function fileOfChapter(id: ChapterId): string {
  return CHAPTER_FILES[id];
}

/** 下一章；已经是最后一章返回 undefined */
export function nextChapter(id: ChapterId): ChapterId | undefined {
  const i = CHAPTER_ORDER.indexOf(id);
  return i >= 0 && i + 1 < CHAPTER_ORDER.length ? CHAPTER_ORDER[i + 1] : undefined;
}
