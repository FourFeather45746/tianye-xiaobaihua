/**
 * 剧本按章懒加载。
 *
 * 为什么不一次性 `import` 全部章节：首包预算 ≤15 MB 是硬约束，背景层进来之后
 * 每一 MB 都要争。剧本本身很小（2.4 万字），但**结构上必须先分章**——
 * 等到 459 个节点都在首包里才发现，改的是打包配置和所有引用点。
 *
 * 这个文件不认识任何具体路径：`import.meta.glob` 是构建期宏，只能写在被 Vite 处理的模块里，
 * 所以它把"文件名 → 加载函数"的映射作为参数收进来（见 `src/script-source.ts`）。
 * 好处是单测可以塞一个假的映射，不用真的存在那些文件。
 */
import { ScriptDataError } from './errors';
import { CHAPTER_FILES, chapterIdOfFile, fileOfChapter, nextChapter } from './chapter-files';
import type { ChapterDef, ChapterId, ScriptNode } from './types';

/** Vite `import.meta.glob` 的返回值形状：路径 → 动态 import */
export type ChapterModules = Record<string, () => Promise<{ default: unknown }>>;

/**
 * 章首章末的强校验（T4.0 要求）。
 *
 * 为什么值得单独一条：入口写错，玩家点"继续"就卡死；章末不是 chapterEnd，
 * 章末事件不会触发，下一章永远不开始——而且这两种错在数据里都长得像正常节点。
 *
 * 拆成 check / assert 两个函数是有意的：
 * - 运行时（加载器）要**快速失败**，第一个错就抛；
 * - 校验器要**一次报全**，否则编剧改完一个再跑一次，又是下一个错。
 * 检查内容只有这一份。
 */
export function checkChapterEdges(def: ChapterDef, nodes: ScriptNode[], file: string): ScriptDataError[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const problems: ScriptDataError[] = [];

  const entry = byId.get(def.entryNode);
  if (!entry) {
    problems.push(
      new ScriptDataError(`${file} 里找不到 ${def.id}.entryNode "${def.entryNode}"`, {
        source: 'script-loader',
        field: 'entryNode',
      }),
    );
  } else if (entry.type === 'chapterEnd') {
    problems.push(
      new ScriptDataError(`${def.id}.entryNode 指向了 chapterEnd 节点（${entry.id}）——玩家一进章就结束了`, {
        nodeId: entry.id,
        source: 'script-loader',
        field: 'entryNode',
      }),
    );
  }

  const end = byId.get(def.endNode);
  if (!end) {
    problems.push(
      new ScriptDataError(`${file} 里找不到 ${def.id}.endNode "${def.endNode}"`, {
        source: 'script-loader',
        field: 'endNode',
      }),
    );
  } else if (end.type !== 'chapterEnd') {
    problems.push(
      new ScriptDataError(
        `${def.id}.endNode 是 ${end.type} 节点（${end.id}）——章末必须是 chapterEnd，否则章末事件不触发、下一章不会开始`,
        { nodeId: end.id, source: 'script-loader', field: 'endNode' },
      ),
    );
  }

  return problems;
}

/** 运行时用的那一半：有错就抛第一个 */
export function assertChapterEdges(def: ChapterDef, nodes: ScriptNode[], file: string): void {
  const problems = checkChapterEdges(def, nodes, file);
  if (problems.length > 0) throw problems[0];
}

/** 最多同时留在内存里的章节数：当前章 + 预取的下一章 */
const CACHE_LIMIT = 2;

export interface LoaderOptions {
  /**
   * 允许"没有对应文件"的章节返回空数组而不是抛错。
   *
   * 按章交付期间，ch03 之后的文件还不存在；dev 环境要能只玩已交付的那几章。
   * 生产路径默认 false——正式版少一章就是致命错误，不能静默空转。
   */
  allowMissingChapter?: boolean;
}

export class ChapterScriptLoader {
  private readonly modules: ChapterModules;
  private readonly opts: LoaderOptions;
  /** 章节 → 已解析的节点。Map 的插入顺序就是"最近使用"顺序的近似 */
  private readonly cache = new Map<ChapterId, ScriptNode[]>();
  /** 正在加载中的请求：同一章被连点两次不应该发两次请求 */
  private readonly inflight = new Map<ChapterId, Promise<ScriptNode[]>>();

  constructor(modules: ChapterModules, opts: LoaderOptions = {}) {
    this.modules = modules;
    this.opts = opts;
  }

  /** 构建产物里带了哪些章节文件（不看磁盘，看 glob 的结果） */
  available(): ChapterId[] {
    return Object.keys(this.modules)
      .map((p) => chapterIdOfFile(p))
      .filter((id): id is ChapterId => id !== undefined);
  }

  /** 哪些章节还没有文件——dev 界面可以据此灰掉"跳到第 N 章" */
  missing(): ChapterId[] {
    const have = new Set(this.available());
    return (Object.keys(CHAPTER_FILES) as ChapterId[]).filter((id) => !have.has(id));
  }

  /** 已经加载进内存的章节（顺序不保证） */
  loaded(): ChapterId[] {
    return [...this.cache.keys()];
  }

  /**
   * 取一章的节点。命中缓存直接返回，否则动态 import。
   *
   * 返回的是**冻结前的引用**，调用方不要改它——它同时是缓存里的那一份。
   */
  async load(id: ChapterId): Promise<ScriptNode[]> {
    const cached = this.cache.get(id);
    if (cached) {
      // 命中即当作"最近使用"：重新插入，让淘汰顺序正确
      this.cache.delete(id);
      this.cache.set(id, cached);
      return cached;
    }

    const running = this.inflight.get(id);
    if (running) return running;

    const file = fileOfChapter(id);
    const importer = this.modules[`./nodes/${file}`] ?? this.modules[file];
    if (!importer) {
      if (this.opts.allowMissingChapter) return [];
      throw new ScriptDataError(`章节 ${id} 的剧本文件还没有交付（应为 ${file}）`, {
        source: 'script-loader',
        field: file,
      });
    }

    const task = (async () => {
      try {
        const mod = await importer();
        const nodes = assertNodeArray(mod.default, id, file);
        this.remember(id, nodes);
        return nodes;
      } finally {
        this.inflight.delete(id);
      }
    })();
    this.inflight.set(id, task);
    return task;
  }

  /**
   * 预取下一章。失败**不抛**：预取是锦上添花，玩家还在上一章走得好好的，
   * 不该因为下一章文件坏了就在这一章崩掉——等他真走到那儿再报。
   */
  async prefetchNext(id: ChapterId): Promise<void> {
    const next = nextChapter(id);
    if (!next) return;
    try {
      await this.load(next);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[剧本] 预取 ${next} 失败，等真正切章时再报：${msg}`);
    }
  }

  /** 进入某章：加载它，并顺手预取下一章、淘汰更早的章节 */
  async enter(id: ChapterId): Promise<ScriptNode[]> {
    const nodes = await this.load(id);
    void this.prefetchNext(id);
    this.evictExcept(id);
    return nodes;
  }

  private remember(id: ChapterId, nodes: ScriptNode[]): void {
    this.cache.set(id, nodes);
  }

  /** 只保留当前章与上一章（预取中的下一章由 prefetch 自己保） */
  private evictExcept(keep: ChapterId): void {
    for (const id of [...this.cache.keys()]) {
      if (this.cache.size <= CACHE_LIMIT) break;
      if (id === keep) continue;
      this.cache.delete(id);
    }
  }
}

function assertNodeArray(raw: unknown, id: ChapterId, file: string): ScriptNode[] {  if (!Array.isArray(raw)) {
    throw new ScriptDataError(`章节文件 ${file} 的顶层必须是数组（[ ...节点 ]），当前是 ${typeof raw}`, {
      source: 'script-loader',
      field: file,
    });
  }
  for (const [i, n] of raw.entries()) {
    if (!n || typeof n !== 'object' || typeof (n as ScriptNode).id !== 'string') {
      throw new ScriptDataError(`${file} 第 ${i} 项不是合法节点（缺 id）`, { source: 'script-loader', field: file });
    }
    const chapter = (n as ScriptNode).chapter;
    if (chapter !== id) {
      throw new ScriptDataError(
        `${file} 里出现了 chapter 为 "${chapter}" 的节点（${(n as ScriptNode).id}）——放错文件了`,
        { nodeId: (n as ScriptNode).id, source: 'script-loader', field: file },
      );
    }
  }
  return raw as ScriptNode[];
}
