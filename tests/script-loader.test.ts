import { describe, expect, it, vi } from 'vitest';
import { assertChapterEdges, ChapterScriptLoader, type ChapterModules } from '../src/core/script-loader';
import { buildNodeIndex } from '../src/core/script-player';
import type { ChapterDef, ChapterId, ChaptersFile, ScriptNode } from '../src/core/types';

const ROOT = process.cwd();

function node(partial: Partial<ScriptNode> & Pick<ScriptNode, 'id' | 'chapter'>): ScriptNode {
  return { scene: 's01_empty_house', type: 'line', lines: [`${partial.id} 的一句`], ...partial };
}

/** 造一个"文件 → 加载函数"，并记录每个文件被真正 import 了几次 */
function fakeModules(files: Partial<Record<string, ScriptNode[]>>): {
  modules: ChapterModules;
  calls: Map<string, number>;
} {
  const calls = new Map<string, number>();
  const modules: ChapterModules = {};
  for (const [file, nodes] of Object.entries(files)) {
    if (!nodes) continue;
    calls.set(file, 0);
    modules[file] = async () => {
      calls.set(file, (calls.get(file) ?? 0) + 1);
      return { default: nodes };
    };
  }
  return { modules, calls };
}

const CH00 = [node({ id: 'p1', chapter: 'prologue' }), node({ id: 'p2', chapter: 'prologue' })];
const CH01 = [node({ id: 'a1', chapter: 'ch01' })];
const CH02 = [node({ id: 'b1', chapter: 'ch02' })];

describe('ChapterScriptLoader：按章懒加载', () => {
  it('available / missing 从文件列表反推，不碰磁盘', () => {
    const { modules } = fakeModules({ 'ch00_prologue.json': CH00, 'ch01_huan.json': CH01 });
    const loader = new ChapterScriptLoader(modules);
    expect(loader.available().sort()).toEqual(['ch01', 'prologue']);
    expect(loader.missing()).toContain('ch07');
    expect(loader.missing()).not.toContain('ch01');
  });

  it('只 import 被请求的那一章，第二次走缓存', async () => {
    const { modules, calls } = fakeModules({ 'ch00_prologue.json': CH00, 'ch01_huan.json': CH01 });
    const loader = new ChapterScriptLoader(modules);

    const first = await loader.load('prologue');
    expect(first).toHaveLength(2);
    expect(calls.get('ch00_prologue.json')).toBe(1);
    expect(calls.get('ch01_huan.json')).toBe(0);

    await loader.load('prologue');
    expect(calls.get('ch00_prologue.json')).toBe(1);
  });

  it('并发请求同一章只发一次 import（inflight 去重）', async () => {
    const { modules, calls } = fakeModules({ 'ch00_prologue.json': CH00 });
    const loader = new ChapterScriptLoader(modules);
    await Promise.all([loader.load('prologue'), loader.load('prologue'), loader.load('prologue')]);
    expect(calls.get('ch00_prologue.json')).toBe(1);
  });

  it('缺少文件：默认抛错，allowMissingChapter 时返回空数组', async () => {
    const { modules } = fakeModules({ 'ch00_prologue.json': CH00 });
    await expect(new ChapterScriptLoader(modules).load('ch05')).rejects.toThrow(/还没有交付/);
    await expect(new ChapterScriptLoader(modules, { allowMissingChapter: true }).load('ch05')).resolves.toEqual([]);
  });

  it('prefetchNext 预取下一章；缺文件只 warn 不抛', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { modules, calls } = fakeModules({ 'ch00_prologue.json': CH00, 'ch01_huan.json': CH01 });
    const loader = new ChapterScriptLoader(modules);

    await loader.enter('prologue');
    // enter 里 void 掉了 prefetch，等一拍让它跑完
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.get('ch01_huan.json')).toBe(1);

    // 预取一个没有文件的章节：不抛
    await expect(loader.prefetchNext('ch01')).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('缓存只留 2 章：进新章会淘汰更早的', async () => {
    const { modules } = fakeModules({
      'ch00_prologue.json': CH00,
      'ch01_huan.json': CH01,
      'ch02_mo.json': CH02,
    });
    const loader = new ChapterScriptLoader(modules);
    await loader.enter('prologue');
    await loader.enter('ch01');
    await loader.enter('ch02');
    expect(loader.loaded()).toContain('ch02');
    expect(loader.loaded()).not.toContain('prologue');
  });

  it('文件里混进别章的节点 → 抛错并指出节点 id', async () => {
    const { modules } = fakeModules({ 'ch01_huan.json': [node({ id: 'x', chapter: 'ch02' })] });
    await expect(new ChapterScriptLoader(modules).load('ch01')).rejects.toThrow(/放错文件/);
  });

  it('顶层不是数组 → 抛错（契约要求 [ ...节点 ]）', async () => {
    const modules: ChapterModules = { 'ch01_huan.json': async () => ({ default: { nodes: [] } }) };
    await expect(new ChapterScriptLoader(modules).load('ch01')).rejects.toThrow(/顶层必须是数组/);
  });

  it('加载结果能被 buildNodeIndex 吃进去（与播放器对得上）', async () => {
    const { modules } = fakeModules({ 'ch00_prologue.json': CH00, 'ch01_huan.json': CH01 });
    const loader = new ChapterScriptLoader(modules);
    const nodes = [...(await loader.load('prologue')), ...(await loader.load('ch01'))];

    const chapters: ChaptersFile = {
      chapters: {
        prologue: { ...chapterDef('prologue', 'p1', 'p2') },
        ch01: chapterDef('ch01', 'a1', 'a1'),
      },
      eraPalettes: { '2026': { key: 'era-2026', desc: '素白' } },
      rules: {
        immutablePast: '',
        chapterSubtitle: '',
        sceneCountTotal: 1,
        decisionNodeCount: 0,
        itemCount: 0,
        puzzleCount: 0,
        endingCount: 1,
        portraitRoles: 1,
        portraitFilesTotal: 4,
      },
    };
    expect(() => buildNodeIndex({ chapters, decisionNodes: [], extraNodes: nodes })).not.toThrow();
  });
});

describe('assertChapterEdges：章首章末的自杀式错误', () => {
  const def = chapterDef('prologue', 'p1', 'p2');

  it('入口不存在', () => {
    expect(() => assertChapterEdges(def, [node({ id: 'other', chapter: 'prologue' })], 'f.json')).toThrow(/找不到 .*entryNode/);
  });

  it('入口是 chapterEnd', () => {
    expect(() => assertChapterEdges(def, [node({ id: 'p1', chapter: 'prologue', type: 'chapterEnd' })], 'f.json')).toThrow(
      /一进章就结束/,
    );
  });

  it('章末不是 chapterEnd', () => {
    expect(() => assertChapterEdges(def, CH00, 'f.json')).toThrow(/章末必须是 chapterEnd/);
  });

  it('合规时通过', () => {
    expect(() => assertChapterEdges(def, [...CH00.slice(0, 1), node({ id: 'p2', chapter: 'prologue', type: 'chapterEnd' })], 'f.json')).not.toThrow();
  });
});

function chapterDef(id: ChapterId, entry: string, end: string): ChapterDef {
  return {
    id,
    title: id,
    year: 2026,
    era: '2026',
    playable: 'jiaman',
    scenes: ['s01_empty_house'],
    entryNode: entry,
    endNode: end,
    decisionNodes: [],
    items: [],
    puzzle: null,
    subtitle: '',
    oneLine: '',
    coverScene: 's01_empty_house',
  };
}

void ROOT;
