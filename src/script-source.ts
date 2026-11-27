/**
 * 剧本文件的真实入口（唯一一处路径字面量）。
 *
 * `import.meta.glob` 是 Vite 的构建期宏：它在打包时扫描目录，生成
 * `{"../data/script/nodes/ch00_prologue.json": () => import(...)}` 这样的映射。
 * 之所以单独放一个文件，是为了让 `src/core/script-loader.ts` 保持"不认识任何路径"——
 * core 要被 node 下的 vitest 直接跑，不能依赖 Vite 的宏。
 *
 * 文件名后面加 `?raw` 之外的写法都在这里：以后要换 JSON5、要按章分目录，只改这一个文件。
 */
import type { ChapterModules } from './core/script-loader';

/** key 用纯文件名（`ch04_zui.json`），loader 只认这一种 */
const raw = import.meta.glob('../data/script/nodes/*.json');

function basename(path: string): string {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(i + 1) : path;
}

export const CHAPTER_MODULES: ChapterModules = Object.fromEntries(
  Object.entries(raw).map(([path, load]) => [basename(path), load as () => Promise<{ default: unknown }>]),
);
