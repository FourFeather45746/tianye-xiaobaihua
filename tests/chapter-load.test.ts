/**
 * 每一章都要能被**运行时**的加载路径吃下去（2026-11-25 新增）。
 *
 * 这条测试是被一个真 bug 逼出来的：
 *
 *   - `tools/validate.ts` 的 `isMoodKey` 放行 M01–M19；
 *   - `src/core/types.ts` 的 `MoodKey` 也是 M01–M19；
 *   - 但 `src/core/state.ts` 的运行时白名单 `MOOD_RE` 只到 M12。
 *
 * 于是一条链上出现了三个口径：构建期绿、类型层绿、**运行期炸**。
 * 炸的位置很隐蔽：Ch.7 的决策节点 B13/B14 写 M13/M14，
 * 玩家从 Ch.6 走到 Ch.7 时，`mergeNodes` 校验决策节点抛
 * 「未知变量 M13」，`beforeChapterSwitch` 把它吞掉并返回 false，
 * 玩家在章末看到「《归》这一章还没装载好。」——**归章整个进不去**。
 *
 * 为什么校验器抓不到：校验器看的是 JSON 契约，运行时的 `applySet` 另有一份白名单。
 * 两份白名单会漂移，只有**让真实数据走一遍运行时**才照得出来。
 *
 * 所以这条测试不 mock 任何东西：真的读 9 个章节文件，真的走
 * `ChapterScriptLoader` → `mergeNodes` → `validateNode`。
 * 任何一章进不去，这里就红。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ChapterScriptLoader } from '../src/core/script-loader';
import type { ChapterModules } from '../src/core/script-loader';
import { buildNodeIndex, mergeNodes } from '../src/core/script-player';
import { CHAPTER_ORDER, CHAPTER_FILES } from '../src/core/chapter-files';
import type { ChapterId, ChaptersFile, ScriptNode } from '../src/core/types';

const ROOT = process.cwd();
const NODE_DIR = join(ROOT, 'data', 'script', 'nodes');

const chapters = JSON.parse(
  readFileSync(join(ROOT, 'data', 'script', 'chapters.json'), 'utf-8'),
) as ChaptersFile;
const decisionFile = JSON.parse(
  readFileSync(join(ROOT, 'data', 'script', 'decision-nodes.json'), 'utf-8'),
) as { nodes: ScriptNode[] };

/** 真实章节文件，不 mock */
const MODULES: ChapterModules = {};
for (const f of readdirSync(NODE_DIR)) {
  MODULES[f] = async () => ({ default: JSON.parse(readFileSync(join(NODE_DIR, f), 'utf-8')) });
}

/**
 * 决策节点跟着它所属的章一起进索引——和 `src/game/boot.ts` 的
 * `ChapterLoaderWithDecisions` 一个做法。
 *
 * 为什么不能像 `buildNodeIndex` 那样一次性给全量决策节点：
 * B01 的 `choices[0].next` 指向 ch01 的节点，ch01 还没加载，
 * 启动就会炸「指向不存在的节点」（boot.ts 里记着这个原委）。
 */
const decisionsByChapter = new Map<ChapterId, ScriptNode[]>();
for (const n of decisionFile.nodes) {
  const list = decisionsByChapter.get(n.chapter) ?? [];
  list.push(n);
  decisionsByChapter.set(n.chapter, list);
}

class LoaderWithDecisions extends ChapterScriptLoader {
  override async load(id: ChapterId): Promise<ScriptNode[]> {
    const nodes = await super.load(id);
    const more = decisionsByChapter.get(id);
    return more && more.length > 0 ? [...nodes, ...more] : nodes;
  }
}

describe('每一章都要能被运行时加载', () => {
  it('9 个章节文件全部走完 loader → mergeNodes，一条都不许抛', async () => {
    const loader = new LoaderWithDecisions(MODULES);
    const first = CHAPTER_ORDER[0];
    if (!first) throw new Error('章节顺序表是空的');
    const index = buildNodeIndex({
      chapters,
      decisionNodes: [],
      extraNodes: await loader.load(first),
    });

    for (const ch of CHAPTER_ORDER.slice(1)) {
      const nodes = await loader.load(ch);
      expect(() => mergeNodes(index, nodes, ch)).not.toThrow();
    }
  });

  it('决策节点全部有归属章，而且都被那一章带进索引', async () => {
    for (const n of decisionFile.nodes) {
      expect(CHAPTER_ORDER).toContain(n.chapter);
    }
    // B13/B14 是 Ch.7 的，M13/M14 跟着走——它们曾经把整个归章卡死
    const ch07 = decisionsByChapter.get('ch07') ?? [];
    expect(ch07.map((n) => n.id)).toEqual(expect.arrayContaining(['B13', 'B14']));
  });

  it('章节文件与映射表一一对应，不多不少', () => {
    const files = readdirSync(NODE_DIR).map((f) => f.replace(/\.json$/, '')).sort();
    const mapped = Object.values(CHAPTER_FILES).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual(mapped);
  });
});
