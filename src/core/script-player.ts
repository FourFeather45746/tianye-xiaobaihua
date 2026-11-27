/**
 * 剧本运行时：把节点索引变成"一台能推进的机器"。
 *
 * T3 只做脑不做脸——这里不碰 DOM、不碰 Phaser，只负责：
 * 当前停在哪个节点、能不能点、点了之后状态怎么变、章末怎么跳。
 *
 * 一个刻意的设计：**数据 bug 在构造时暴露，而不是玩家点到那一秒才炸**。
 * buildNodeIndex 会把传进来的每个节点从头验一遍（形状、set 的键、requires 的
 * 类型），任何一处不对立刻抛 ScriptDataError 并带上节点 id。理由很实际：
 * 剧本是分章交付的，越早炸越容易定位；等玩家玩到第四章才崩，你只知道"第四章有问题"。
 */
import { applyEndingMarks, resolveEnding } from './ending';
import { ScriptDataError } from './errors';
import {
  addPlayTime,
  applyGrants,
  applySet,
  canChoose,
  createInitialState,
  markChapterRead,
  readFlag,
  recordVisit,
  resolveLines,
  unlockCards,
  writePuzzle,
  type ChoiceGate,
} from './state';
import type {
  CardDef,
  ChapterDef,
  ChapterId,
  Choice,
  ChaptersFile,
  RuntimeState,
  ScriptNode,
} from './types';

/* ------------------------------------------------------------------ *
 * 1. 节点索引
 * ------------------------------------------------------------------ */

export interface NodeIndex {
  nodes: Map<string, ScriptNode>;
  chapters: ChaptersFile;
  /** 数据里声明了、但这次没传进来的 next 目标（T4 前必然存在，供日志与自检用） */
  missingTargets: string[];
}

export interface BuildOptions {
  /**
   * 允许 next 指向本次未传入的节点。
   *
   * 默认 false（规格要求：断链是硬错误）。但 T4 之前正式剧本节点还没交，
   * 14 个决策节点的 next 全是悬空的——开发时用 true 把它们记进 missingTargets，
   * 真正走到那个节点时再抛错。生产路径永远用 false。
   */
  allowMissingLinks?: boolean;
}

interface Source {
  nodes: ScriptNode[];
  /** 来源名，只用于报错定位 */
  label: string;
}

/**
 * 合并三个来源：章节骨架（只提供 entry/end/场景）、决策节点、正式剧本节点。
 * 同 id 冲突是硬错误——两个文件写了同一个节点 id，说明有一方改名没同步，
 * 这时候"后写的赢"只会让 bug 更隐蔽。
 */
export function buildNodeIndex(
  sources: {
    chapters: ChaptersFile;
    decisionNodes: ScriptNode[];
    extraNodes?: ScriptNode[];
  },
  opts: BuildOptions = {},
): NodeIndex {
  // 开发开关的机械闸门：光靠注释说"生产别传 true"是维持不住的，
  // 所以这里真的看一眼构建环境——打包后的生产构建里 import.meta.env.DEV 是 false，
  // 就算有人把开关写进正式路径，也会在启动瞬间炸掉，而不是悄悄放行 41 条断链。
  if (opts.allowMissingLinks) {
    const dev = (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV === true;
    if (!dev) {
      throw new ScriptDataError(
        'allowMissingLinks 只能在开发构建里使用（import.meta.env.DEV 为 false）——生产路径必须让断链直接失败',
        { source: 'script-player', field: 'allowMissingLinks' },
      );
    }
  }

  const lists: Source[] = [
    { nodes: sources.decisionNodes, label: 'decision-nodes' },
    { nodes: sources.extraNodes ?? [], label: 'script-nodes' },
  ];

  const nodes = new Map<string, ScriptNode>();
  for (const { nodes: list, label } of lists) {
    for (const node of list) {
      if (!node || typeof node.id !== 'string' || node.id === '')
        throw new ScriptDataError('节点缺少 id', { source: label });
      const prev = nodes.get(node.id);
      if (prev) {
        throw new ScriptDataError(
          `节点 id 重复："${node.id}" 同时出现在 ${label} 与已加载的集合里——有一方改名没同步`,
          { nodeId: node.id, source: label },
        );
      }
      validateNode(node, label);
      nodes.set(node.id, node);
    }
  }

  // 断链检查：只看本次传入的集合内部
  const missing: string[] = [];
  for (const node of nodes.values()) {
    const targets: { id: string; field: string }[] = [];
    if (node.next) targets.push({ id: node.next, field: 'next' });
    node.choices?.forEach((c, i) => {
      if (c.next) targets.push({ id: c.next, field: `choices[${i}].next` });
    });
    for (const t of targets) {
      if (nodes.has(t.id)) continue;
      if (opts.allowMissingLinks) {
        if (!missing.includes(t.id)) missing.push(t.id);
        continue;
      }
      throw new ScriptDataError(`指向不存在的节点 "${t.id}"`, {
        nodeId: node.id,
        source: 'script-player',
        field: t.field,
      });
    }
  }

  return { nodes, chapters: sources.chapters, missingTargets: missing };
}

/**
 * 把新一章的节点并进已有索引（懒加载的"后半段"）。
 *
 * 为什么不是"重新 build 一次"：重建会把已经应用过的状态校验跑第二遍，
 * 而且旧索引里可能还留着 `missingTargets` 的上下文。就地扩充更接近真实语义——
 * 索引是"到目前为止已加载的剧本"，它会随着玩家推进变长。
 *
 * 新节点同样做全量体检（与启动时同一套 `validateNode`），
 * 因为"这一章的类型错误"不该等到玩家走到那一句才炸。
 */
export function mergeNodes(index: NodeIndex, nodes: ScriptNode[], label = 'script-nodes'): void {
  for (const node of nodes) {
    if (!node || typeof node.id !== 'string' || node.id === '')
      throw new ScriptDataError('节点缺少 id', { source: label });
    if (index.nodes.has(node.id)) {
      throw new ScriptDataError(`节点 id 重复："${node.id}" 已经加载过——两章用了同一个 id，或同一章被加载了两次`, {
        nodeId: node.id,
        source: label,
      });
    }
    validateNode(node, label);
    index.nodes.set(node.id, node);
  }

  // 补进来的节点可能正好补上了之前悬空的目标，把已解决的从 missingTargets 里摘掉
  if (index.missingTargets.length > 0) {
    index.missingTargets = index.missingTargets.filter((id) => !index.nodes.has(id));
  }
}

/**
 * 启动时的全量体检。这里不做"能修就修"，只做"要么过、要么带定位地炸"。
 * set 与 requires 的语义检查直接复用 state.ts 的函数：规则只允许有一份。
 */
function validateNode(node: ScriptNode, label: string): void {
  const fail = (msg: string, field?: string): never => {
    throw new ScriptDataError(msg, { nodeId: node.id, source: label, field });
  };

  if (!node.chapter) fail('缺少 chapter');
  if (!node.scene) fail('缺少 scene');
  if (!Array.isArray(node.lines) || node.lines.length === 0) fail('lines 为空——哪怕只写一行也必须有', 'lines');
  if (node.lines.length > 4) fail(`lines 最多 4 行，当前 ${node.lines.length} 行`, 'lines');
  if (!node.type) fail('缺少 type');

  if (node.type === 'memory') {
    if (!node.choices || node.choices.length < 2) fail('memory 节点至少要有 2 个选项', 'choices');
    if (!node.prompt) fail('memory 节点缺少 prompt（引导语）', 'prompt');
  }

  // set 的键与值：拿初始状态当靶子跑一遍，错了就带着 nodeId 抛出来
  const probe = createInitialState();
  try {
    applySet(probe, node.set, node.id);
    node.choices?.forEach((c, i) => applySet(probe, c.set, `${node.id}.choices[${i}]`));
  } catch (e) {
    if (e instanceof ScriptDataError) throw e;
    throw new ScriptDataError(`set 校验失败：${String(e)}`, { nodeId: node.id, source: label });
  }

  // requires：flag 必须存在、gte 只许用在数值上
  node.choices?.forEach((c, i) => {
    // grants / unlockCards 是"节点的东西"。写进选项里 schema 会拦，但运行时若有人硬塞，
    // 静默忽略的后果是"物证永远收不到"，所以这里直接炸。
    const loose = c as unknown as Record<string, unknown>;
    if ('grants' in loose || 'unlockCards' in loose) {
      fail('grants / unlockCards 只能挂在节点上，不能挂在选项上——物证属于"进入这一段"，不属于"选了哪个"', `choices[${i}]`);
    }
    if (!c.requires) return;
    try {
      readFlag(probe, c.requires.flag);
      // 用"必然不成立"的比较只是为了触发类型检查，结果不关心
      canChoose(probe, { ...c, requires: c.requires });
    } catch (e) {
      if (e instanceof ScriptDataError)
        throw new ScriptDataError(e.message.replace(/^\[剧本数据\] /, ''), {
          nodeId: node.id,
          source: label,
          field: `choices[${i}].requires`,
        });
      throw e;
    }
  });
}

/* ------------------------------------------------------------------ *
 * 2. 事件
 * ------------------------------------------------------------------ */

export interface PlayerEventMap {
  /**
   * 进入一个新节点（含章首节点）。
   *
   * `lines` 是**玩家这一刻真正读到的文本**（变体命中时是变体文本，不是 node.lines）。
   * UI 必须画它，不能画 node.lines——否则变体机制写了等于没写。
   */
  /**
   * `alreadyRead`：进这个节点**之前**它是否已在 readNodes 里。
   * 二周目快进、热点重访的「已读」提示都靠它；必须是进节点前的快照，
   * 因为 recordVisit 会把本节点也写进去，事后再问永远是 true。
   */
  node: {
    node: ScriptNode;
    state: RuntimeState;
    lines: string[];
    alreadyRead: boolean;
    /** 是不是热点跳进来的（T-3：只有这条路径才提示「已读」） */
    viaJump: boolean;
  };
  /** 停在决策点，UI 该把选项面板拿出来 */
  choice: { node: ScriptNode; choices: Choice[]; gates: ChoiceGate[]; lines: string[] };
  /** 章末过场 */
  chapter: { from: ChapterId; to: ChapterId; year: number; title: string };
  /**
   * 章末跳不过去：下一章没加载成功（`beforeChapterSwitch` 返回 false）。
   *
   * 语义是"停在章末，等 UI 提示重试"。玩家再点一次 advaence() 就会重跑钩子，
   * 所以重试不需要额外接口——这一个事件只是让 UI 知道该说"下一章加载失败"。
   */
  chapterBlocked: { from: ChapterId; to: ChapterId };
  /** 全剧终 */
  end: { chapterId: ChapterId; state: RuntimeState };
  /**
   * 玩家按了「跳过」（T8-4 §3.4）。
   *
   * 此刻还没跳：UI 要把 `lines` 播出来，玩家读完再点一下才真的进 `to`。
   * 跳过不许少拿物证——那几件物证由带 `skipTo` 的节点自己的 `grants` 补，
   * 所以这里不要再补发任何东西。
   */
  skip: { node: ScriptNode; lines: string[]; to: string };
  /**
   * 刚拿到新物证（T-1）。
   *
   * `added` 是这次新进背包的那几件（去重后的），UI 拿它决定要不要响一声。
   * 之所以不在 core 里放音效：core 不碰音频，静音/删光音频也要能通。
   */
  items: { added: string[]; state: RuntimeState };
}

export type TimerHandle = ReturnType<typeof setTimeout>;

export interface PlayerOptions {
  /** 真相卡表（data/cards.json）。不传则 unlockCards 一律不解锁 */
  cards?: Record<string, CardDef>;
  /** 注入时钟，测试用假钟 */
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => TimerHandle;
  clearTimer?: (h: TimerHandle) => void;
  /**
   * 章末跳转**之前**调用：把下一章的节点并进索引。
   *
   * 为什么要这个钩子：`advance()` 是同步的，`loader.load()` 是异步的。
   * 若在 `emit('chapter')` 之后才去加载，`enter(next.entryNode)` 已经跑完了，
   * 而索引里还没有下一章的节点 → 链路断。
   *
   * 返回 false 表示"没准备好"：玩家停在章末，UI 可以提示重试；
   * 再点一次 advance() 会重新调用本钩子。
   */
  beforeChapterSwitch?: (from: ChapterId, to: ChapterId) => Promise<boolean>;
}

/* ------------------------------------------------------------------ *
 * 3. 播放器
 * ------------------------------------------------------------------ */

export class ScriptPlayer {
  private readonly index: NodeIndex;
  private readonly chapters: ChapterDef[];
  private readonly cards: Record<string, CardDef>;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => TimerHandle;
  private readonly clearTimer: (h: TimerHandle) => void;
  private readonly beforeChapterSwitch?: (from: ChapterId, to: ChapterId) => Promise<boolean>;

  private st: RuntimeState;
  private timer: TimerHandle | undefined;
  private lastTick: number;
  private currentId: string | undefined;
  /** 上一刻的物证件数：用来判断"这次真的多了东西"，重复授予不响声 */
  private lastItemCount: number;
  /** 推进中锁：异步的章末跳转还没落地时，再点一次 advance() 应该被直接丢掉 */
  private busy = false;
  /** 待办的跳过跳转（T8-4）：播完 skipLines 后，再点一下才真的跳过去 */
  private pendingSkip: { to: string; lines: string[] } | undefined;
  /** 本次 enter 是不是热点跳进来的（T-3） */
  private jumped = false;
  private readonly listeners: {
    [K in keyof PlayerEventMap]: Array<(p: PlayerEventMap[K]) => void>;
  } = {
    node: [],
    choice: [],
    items: [],
    chapter: [],
    chapterBlocked: [],
    end: [],
    skip: [],
  };

  constructor(index: NodeIndex, state?: RuntimeState, opts: PlayerOptions = {}) {
    this.index = index;
    this.chapters = orderedChapters(index.chapters);
    this.cards = opts.cards ?? {};
    this.now = opts.now ?? (() => Date.now());
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h));
    this.beforeChapterSwitch = opts.beforeChapterSwitch;
    this.lastTick = this.now();

    const initial = state ?? createInitialState();
    this.lastItemCount = initial.items.length;
    // 有 nodeId 就停在存档位置；没有就从本章 entryNode 开始
    const entryId = initial.nodeId || entryNodeOf(initial.chapterId, index.chapters);
    this.st = { ...initial };

    if (!this.index.nodes.has(entryId)) {
      throw new ScriptDataError(
        `找不到起始节点 "${entryId}"——章节 ${initial.chapterId} 的 entryNode 还没写（T4 才交付）`,
        { source: 'script-player' },
      );
    }

    // 构造即"进入"首节点：读档读在决策点上时，计时器要接着跑。
    // 代价是 node 事件在构造期间就派发了——UI 应该在 new 之前把 on() 挂好，
    // 或者干脆只读 current。
    this.enter(entryId);
  }

  get state(): RuntimeState {
    return this.st;
  }

  get current(): ScriptNode | undefined {
    return this.currentId ? this.index.nodes.get(this.currentId) : undefined;
  }

  /** 停在决策点等玩家点 */
  get awaitingChoice(): boolean {
    return this.current?.type === 'memory';
  }

  on<K extends keyof PlayerEventMap>(event: K, cb: (payload: PlayerEventMap[K]) => void): () => void {
    // 数组里存的是具体事件类型的回调，类型上需要一次收窄；运行期不可能串台
    const list = this.listeners[event] as Array<(p: PlayerEventMap[K]) => void>;
    list.push(cb);
    return () => {
      const i = list.indexOf(cb);
      if (i >= 0) list.splice(i, 1);
    };
  }

  canChoose(choiceIndex: number): ChoiceGate {
    const node = this.current;
    if (!node || !node.choices) return { ok: false };
    const choice = node.choices[choiceIndex];
    if (!choice) throw new ScriptDataError(`选项下标越界：${choiceIndex}（共 ${node.choices.length} 个）`, {
      nodeId: node.id,
    });
    return canChoose(this.st, choice);
  }

  /**
   * 前进一个节点。停在决策点时是 no-op——不能靠 advance 跳过选择。
   *
   * 返回值：一般情况下是 `void`；只有"章末且装了 beforeChapterSwitch"时才是 Promise。
   * UI 层统一 `await player.advance()` 即可，两种返回值都能 await。
   *
   * 连点保护：章末跳转在等下一章加载时，`busy` 为真，再点会被直接丢弃——
   * 否则玩家连点两下会把一次跳章变成两次，轻则重复记一遍章末，重则跳过下一章开头。
   */
  advance(): void | Promise<void> {
    if (this.busy) return;
    if (this.awaitingChoice) return;
    this.tickTime();

    // 正停在"跳过文本"上：这一下不是往下走一句，而是真的跳过去
    if (this.pendingSkip) {
      const { to } = this.pendingSkip;
      this.pendingSkip = undefined;
      this.enter(to, this.currentId);
      return;
    }

    const node = this.current;
    if (!node) return;

    if (node.type === 'chapterEnd') {
      return this.finishChapter(node);
    }

    if (!node.next) {
      // 章末没写 chapterEnd 节点，但章节表里有 endNode 指向它——数据问题
      throw new ScriptDataError(`节点没有 next，也不是 chapterEnd——链路在这里断了`, {
        nodeId: node.id,
        field: 'next',
      });
    }

    this.enter(node.next, node.id);
  }

  /**
   * 请求跳过当前解谜屏（T8-4 §3.4）。
   *
   * 语义是"播完 skipLines 再跳"：这里只记下待办的跳转并把跳过文本播出去，
   * 真正跳发生在玩家读完那几行、再点一下的时候（advance 里处理）。
   * 这样跳过的过场与正常对话共用同一套"点一下往下走"的手感。
   */
  requestSkip(): boolean {
    const node = this.current;
    if (!node?.skipTo || this.busy || this.awaitingChoice) return false;
    this.pendingSkip = { to: node.skipTo, lines: node.skipLines ?? [] };
    this.emit('skip', { node, lines: this.pendingSkip.lines, to: this.pendingSkip.to });
    return true;
  }

  /** 是否正停在"跳过文本"上（UI 用它决定点击是不是继续往下） */
  get skipping(): boolean {
    return this.pendingSkip !== undefined;
  }

  /**
   * 跳到指定节点（T8 热点用）。
   *
   * 和 `advance()` 的区别：advance 走 `next`，jumpTo 走"玩家点了画面上的东西"。
   * 三种情况返回 false 而不是抛错——热点点击是玩家随手点的，不该炸掉一次对话：
   *   - 正在决策点（选项开着）：选中之前跳走会让 state 与画面脱节；
   *   - `busy`（正在换章）：与 advance 同一条连点保护；
   *   - 目标节点不存在：数据问题由 R18 在构建期拦住，运行期只兜底。
   */
  jumpTo(nodeId: string): boolean {
    if (this.busy || this.awaitingChoice) return false;
    if (!this.index.nodes.has(nodeId)) {
      console.warn(`[热点] 目标节点不存在：${nodeId}`);
      return false;
    }
    this.tickTime();
    // 标记这一次是热点跳的（T-3）：进已读节点时 UI 会提示，不影响任何状态
    this.jumped = true;
    this.enter(nodeId, this.current?.id);
    return true;
  }

  /** 在决策点选第 i 个。门禁不过就抛——UI 应该先把灰掉的选项拦住 */  choose(choiceIndex: number): void {
    const node = this.current;
    if (!node || node.type !== 'memory')
      throw new ScriptDataError('当前不在决策点，不能调用 choose()——先 advance() 到 memory 节点', {
        nodeId: node?.id,
      });
    const choice = node.choices?.[choiceIndex];
    if (!choice)
      throw new ScriptDataError(`选项下标越界：${choiceIndex}（共 ${node.choices?.length ?? 0} 个）`, {
        nodeId: node.id,
      });

    const gate = canChoose(this.st, choice);
    if (!gate.ok) {
      throw new ScriptDataError(
        `这个选项的门禁没通过却被选了（UI 应先把灰掉的选项拦住）：${choice.requires?.flag ?? '?'} ${choice.requires?.op ?? ''} ${String(choice.requires?.value ?? '')}`,
        { nodeId: node.id, field: `choices[${choiceIndex}].requires` },
      );
    }

    this.cancelTimer();
    this.tickTime();

    // 先把"当时读到的那份文本"定下来：choice.set 会写情感标记，
    // 如果写完再算，记录下来的就是"还没发生的选择"决定的文本。
    const shown = resolveLines(node, this.st.marks);

    // 顺序有意义：先写选项级变量（可能影响紧接着的判定），节点级副作用已在 enter() 里做过
    this.st = applySet(this.st, choice.set, `${node.id}.choices[${choiceIndex}]`);
    // 决策点进入时没记 history（免得只有台词没有选择），这里把选择一起补上
    this.st = recordVisit(this.st, node, choice.text, shown);

    // 这里不再派发 choice 事件：choice 的语义是"停在决策点，UI 该打开面板"。
    // 选完之后再派发一次带空 gates 的 choice，UI 会画出一个"选项全都亮着但已经作废"的面板。
    // UI 要收起面板，听下一个 node 事件就够了。
    this.enter(choice.next, node.id);
  }

  /* ---------------------------------------------------------------- */

  private enter(nodeId: string, fromId?: string): void {
    const node = this.index.nodes.get(nodeId);
    if (!node) {
      throw new ScriptDataError(
        `要跳去的节点 "${nodeId}" 不存在${fromId ? `（来自 ${fromId}）` : ''}——剧本链路断了`,
        { nodeId: fromId, field: 'next' },
      );
    }

    this.currentId = nodeId;

    // ① 节点级副作用：所有节点类型统一在这里应用。
    //    顺序不能换：unlockCards 依赖 items（配对齐全才解锁），所以必须先发物证；
    //    set 放最前，让同节点后续的判定看到最新变量。
    //    memory 节点也不例外——B07 的 grants: ['item_hand_torch'] 挂在节点上，
    //    语义就是"进入这个记忆点时会拿到它"，与选了哪个选项无关。
    this.st = applySet(this.st, node.set, node.id);
    //    setPuzzles 单独一条路：applySet 只认 F 与 M，解谜进度不许混进去（T8 §3.6）。
    //    放在 set 之后、grants 之前——同一节点里"先记进度、再按进度发东西"，
    //    P1 的 p1_h5 就是先写 {p1:5} 再 grants 荠菜花。
    if (node.setPuzzles) {
      for (const [id, value] of Object.entries(node.setPuzzles)) {
        this.st = writePuzzle(this.st, id, value);
      }
    }
    this.st = applyGrants(this.st, node.grants);
    this.st = unlockCards(this.st, node.unlockCards, this.cards);

    // 拿到物证要有"落袋"的声音（T-1 §3.2 的 ui_item）。
    // core 不许直接调音效，所以只报"这次多了哪几件"，由 UI 层决定响不响。
    if (node.grants && node.grants.length > 0) {
      const before = this.lastItemCount;
      const gained = this.st.items.filter((id) => node.grants?.includes(id));
      if (gained.length > 0 && this.st.items.length !== before) {
        this.lastItemCount = this.st.items.length;
        this.emit('items', { added: gained, state: this.st });
      }
    }

    // 文本在这里就定稿：之后的 history、node 事件、choice 事件都用同一份。
    // 注意用的是刚写完 set 的 state——同一节点里 set 的标记可以立刻决定本节点读什么。
    const lines = resolveLines(node, this.st.marks);
    // 必须在 recordVisit 之前取：它会把本节点也写进 readNodes
    const alreadyRead = this.st.readNodes.includes(nodeId);
    const viaJump = this.jumped;
    this.jumped = false;

    if (node.type === 'memory') {
      // ② 决策点：只记"读过"，history 等到 choose 时连选择一起写
      this.st = { ...this.st, nodeId, chapterId: node.chapter };
      if (!this.st.readNodes.includes(nodeId)) this.st = { ...this.st, readNodes: [...this.st.readNodes, nodeId] };
      this.emit('node', { node, state: this.st, lines, alreadyRead, viaJump });
      this.emit('choice', { node, choices: node.choices ?? [], gates: this.gates(node), lines });
      this.startTimer(node);
      return;
    }

    // ③ 普通节点：记历史（记的是玩家真读到的那一份）
    this.st = recordVisit(this.st, node, undefined, lines);
    this.emit('node', { node, state: this.st, lines, alreadyRead, viaJump });
  }

  private gates(node: ScriptNode): ChoiceGate[] {
    return (node.choices ?? []).map((c) => canChoose(this.st, c));
  }

  private finishChapter(node: ScriptNode): void | Promise<void> {
    // 先记「这一章读完了」——必须在 emit('chapter') 之前。
    // finishChapter 有两条出口（有下一章 / 没有下一章），放最开头两条都覆盖；
    // 放 emit 之后，最后一章读完了 readChapters 里却永远缺它，
    // 第九份档案（归乡的司机，ch07 解锁）就永远解锁不了。
    this.st = markChapterRead(this.st, node.chapter);

    const idx = this.chapters.findIndex((c) => c.id === node.chapter);
    const next = idx >= 0 ? this.chapters[idx + 1] : undefined;

    if (!next) {
      this.emit('end', { chapterId: node.chapter, state: this.st });
      return;
    }

    const hook = this.beforeChapterSwitch;
    if (hook) {
      // 异步路径：锁住整段，等钩子把下一章并进索引之后再跳。
      this.busy = true;
      return (async () => {
        try {
          const ok = await hook(node.chapter, next.id);
          if (!ok) {
            this.emit('chapterBlocked', { from: node.chapter, to: next.id });
            return;
          }
          this.switchTo(next, node);
        } finally {
          this.busy = false;
        }
      })();
    }

    this.switchTo(next, node);
  }

  /** 章末真正的那一跳（钩子通过之后才走这里） */
  private switchTo(next: ChapterDef, from: ScriptNode): void {
    this.emit('chapter', {
      from: from.chapter,
      to: next.id,
      year: next.year,
      title: next.title,
    });

    /*
     * 结局章不走 entryNode。
     *
     * ending 章的 entryNode / endNode 是**给校验器用的锚点**：R1 要从各章 entryNode 做 BFS，
     * 结局那 60 个节点必须挂在某个入口的可达集合里，否则全报"不可达"；而 next 是单值，
     * 五个出口只能靠 ending_router 的 choices。
     *
     * 真玩家永远看不到 ending_entry / ending_router —— 这里是那条岔路：
     * 判定结局 → 补 M15–M19 标记（五组文案变体全靠它）→ 直接跳进对应结局的第一屏。
     */
    if (next.id === 'ending') {
      const endingId = resolveEnding(this.st);
      const marked = applyEndingMarks(this.st);
      const unlocked = marked.unlockedEndings ?? this.st.unlockedEndings ?? [];
      const entryId = `ending_${endingId}_001`;

      if (!this.index.nodes.has(entryId)) {
        throw new ScriptDataError(`结局 ${endingId} 的入口节点 "${entryId}" 不存在`, {
          source: 'script-player',
          field: 'ending',
        });
      }

      this.st = {
        ...marked,
        chapterId: 'ending',
        ending: endingId,
        unlockedEndings: unlocked.includes(endingId) ? unlocked : [...unlocked, endingId],
      };
      this.enter(entryId, from.id);
      return;
    }

    this.st = { ...this.st, chapterId: next.id };
    this.enter(next.entryNode, from.id);
  }

  /* ---------------------------------------------------------------- *
   * 计时
   * ---------------------------------------------------------------- */

  private startTimer(node: ScriptNode): void {
    const timed = node.timed;
    if (!timed) return;
    this.cancelTimer();
    this.timer = this.setTimer(() => {
      this.timer = undefined;
      const idx = this.pickDefault(node);
      // 超时后走 choose，和玩家自己点完全同一条路径——不另开分支，
      // 免得"超时选的那次"少写了 flag 这种 bug 永远只在计时器里发生
      this.choose(idx);
    }, Math.max(0, timed.seconds) * 1000);
  }

  private pickDefault(node: ScriptNode): number {
    const choices = node.choices ?? [];
    const idx = node.timed?.defaultChoice ?? 0;
    if (choices[idx] && canChoose(this.st, choices[idx]).ok) return idx;
    for (let i = 0; i < choices.length; i++) {
      const c = choices[i];
      if (c && canChoose(this.st, c).ok) return i;
    }
    throw new ScriptDataError(
      `计时节点 ${node.id} 一个可通过的选项都没有，超时后无路可走——请检查 requires 或补一个兜底选项`,
      { nodeId: node.id, field: 'timed.defaultChoice' },
    );
  }

  private cancelTimer(): void {
    if (this.timer !== undefined) {
      this.clearTimer(this.timer);
      this.timer = undefined;
    }
  }

  /* ---------------------------------------------------------------- */

  private tickTime(): void {
    const t = this.now();
    const dt = (t - this.lastTick) / 1000;
    this.lastTick = t;
    if (dt > 0) this.st = addPlayTime(this.st, dt);
  }

  private emit<K extends keyof PlayerEventMap>(event: K, payload: PlayerEventMap[K]): void {
    const list = this.listeners[event] as Array<(p: PlayerEventMap[K]) => void>;
    for (const cb of [...list]) cb(payload);
  }

  /** 只给测试/调试用：拆掉计时器，免得 timer 泄漏到下一个用例 */
  dispose(): void {
    this.cancelTimer();
  }
}

/* ------------------------------------------------------------------ *
 * 4. 章节顺序
 * ------------------------------------------------------------------ */

/**
 * 章节顺序**以 chapters.json 的书写顺序为准**（JSON 保留键序）。
 * 不按 year 排：Ch3 是 1969，但它排在 1990 的两章之后——这是叙事顺序，不是时间顺序。
 */
export function orderedChapters(file: ChaptersFile): ChapterDef[] {
  return Object.values(file.chapters);
}

function entryNodeOf(id: ChapterId, file: ChaptersFile): string {
  const ch = file.chapters[id];
  if (!ch) throw new ScriptDataError(`章节 ${id} 不在 chapters.json 里`);
  return ch.entryNode;
}
