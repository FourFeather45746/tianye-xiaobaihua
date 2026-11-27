/**
 * 编排层：把「加载器」和「播放器」接起来。
 *
 * 三层各管一件事：
 *   ChapterScriptLoader  取到某章的节点（异步、可失败）
 *   ChapterRunner        什么时候取、什么时候并进索引（本文件）
 *   ScriptPlayer         在索引里推进（同步，不认识"章节文件"这回事）
 *
 * 关键时序：`advance()` 是同步的，而 `loader.load()` 是异步的。
 * 所以章末跳转必须"先等下一章进索引，再 enter(next.entryNode)"——
 * 这就是 `beforeChapterSwitch` 钩子存在的全部原因。
 * 钩子返回 false（加载失败）时玩家停在章末，`retry()` 会重跑同一条路，
 * 不需要另建一套"重试"逻辑。
 */
import { ScriptDataError } from './errors';
import { buildNodeIndex, mergeNodes, orderedChapters, ScriptPlayer } from './script-player';
import type { ChapterScriptLoader } from './script-loader';
import type { CardDef, ChapterId, ChaptersFile, RuntimeState, ScriptNode } from './types';
import type { NodeIndex, PlayerOptions } from './script-player';

export interface RunnerOptions {
  chapters: ChaptersFile;
  /** 决策节点（data/script/decision-nodes.json 的 nodes）。它们不属于任何章节文件 */
  decisionNodes: ScriptNode[];
  loader: ChapterScriptLoader;
  cards?: Record<string, CardDef>;
  /** 时钟与计时器注入，透传给播放器（测试用假钟） */
  player?: Pick<PlayerOptions, 'now' | 'setTimer' | 'clearTimer'>;
  /** 从存档恢复：停在存档那一章的存档节点上 */
  resume?: RuntimeState;
  /** 下一章加载失败时的回调（UI 用来提示"加载失败，点一下重试"）；不传只 console.warn */
  onLoadError?: (error: unknown, from: ChapterId, to: ChapterId) => void;
}

export class ChapterRunner {
  readonly player: ScriptPlayer;
  private readonly index: NodeIndex;
  private readonly loader: ChapterScriptLoader;
  private readonly onLoadError: RunnerOptions['onLoadError'];
  /** 记下"哪个章末停住了"，retry() 才知道要不要提示 */
  private blocked: { from: ChapterId; to: ChapterId } | undefined;

  private constructor(
    player: ScriptPlayer,
    index: NodeIndex,
    loader: ChapterScriptLoader,
    onLoadError: RunnerOptions['onLoadError'],
  ) {
    this.player = player;
    this.index = index;
    this.loader = loader;
    this.onLoadError = onLoadError;
  }

  /**
   * 启动：加载首章（或存档所在章）→ 建索引 → 建播放器。
   *
   * 只加载这一章：其余章节等走到章末时按需加载。
   * `decisionNodes` 要一次性全给——它们是 14 个决策点，跨章分布，
   * 而且决策节点的 next 指向同章的场景节点，分成"按章加载"反而更难对账。
   */
  static async start(opts: RunnerOptions): Promise<ChapterRunner> {
    const order = orderedChapters(opts.chapters).map((c) => c.id);
    const firstId = opts.resume?.chapterId ?? order[0];
    if (!firstId) throw new ScriptDataError('章节表是空的，没有可玩的章节', { source: 'chapter-runner' });

    const nodes = await opts.loader.load(firstId);
    if (nodes.length === 0) {
      throw new ScriptDataError(`章节 ${firstId} 没有任何节点——剧本文件还没交付`, {
        source: 'chapter-runner',
        field: firstId,
      });
    }

    const index = buildNodeIndex({
      chapters: opts.chapters,
      decisionNodes: opts.decisionNodes,
      extraNodes: nodes,
    });

    // 钩子需要一个"还没构造完的 runner"，用一个持有者打破这个环：
    // 真正被调用时（章末）holder.runner 早就赋好了值。
    const holder: { runner?: ChapterRunner } = {};
    const player = new ScriptPlayer(index, opts.resume, {
      ...opts.player,
      cards: opts.cards,
      beforeChapterSwitch: (from: ChapterId, to: ChapterId): Promise<boolean> =>
        holder.runner ? holder.runner.beforeSwitch(from, to) : Promise.resolve(false),
    });

    const runner = new ChapterRunner(player, index, opts.loader, opts.onLoadError);
    holder.runner = runner;

    runner.player.on('chapter', ({ to }) => {
      runner.blocked = undefined;
      // 进入新章后再预取"下一章"，而不是在跳转前——跳转前那一次预取在 loader.enter 里已经做过
      void runner.loader.prefetchNext(to);
    });
    runner.player.on('chapterBlocked', ({ from, to }) => {
      runner.blocked = { from, to };
    });

    return runner;
  }

  /** 当前是否卡在章末（下一章加载失败）。UI 据此显示"重试" */
  get isBlocked(): boolean {
    return this.blocked !== undefined;
  }

  /** 卡在章末时再点一次：重跑钩子。没卡住时等价于普通 advance() */
  async retry(): Promise<void> {
    await this.player.advance();
  }

  private async beforeSwitch(from: ChapterId, to: ChapterId): Promise<boolean> {
    try {
      const nodes = await this.loader.load(to);
      if (nodes.length === 0) {
        // 加载器允许"没交付"时返回空数组；但空数组意味着跳过去必炸，这里当作失败处理
        throw new ScriptDataError(`章节 ${to} 的剧本文件还没有交付，玩家停在章末`, {
          source: 'chapter-runner',
          field: to,
        });
      }
      mergeNodes(this.index, nodes, to);
      return true;
    } catch (error) {
      this.blocked = { from, to };
      if (this.onLoadError) this.onLoadError(error, from, to);
      else console.warn(`[章节] 从 ${from} 跳到 ${to} 失败，停在章末等重试：`, error);
      return false;
    }
  }
}
