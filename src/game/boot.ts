/**
 * 生产环境的启动流程：读数据 → 建索引 → 建播放器 → 挂界面。
 *
 * 为什么这里要动态 import 那几份 JSON：
 * 它们是**内容**不是**代码**，加起来比整个 UI 层还大。静态 import 会把它们塞进主包，
 * 玩家要在看到第一句话之前多等几十 KB。动态 import 之后 Vite 会把它们切成独立 chunk，
 * 首屏只等真正需要的那一份（chapters + 当前章节点）。
 *
 * 这里不做任何规则判断：缺章就照实说缺章，卡在章末就交给界面提示重试。
 */
import { ChapterRunner } from '../core/chapter-runner';
import { ChapterScriptLoader, type ChapterModules, type LoaderOptions } from '../core/script-loader';
import { CHAPTER_ORDER } from '../core/chapter-files';
import { findCharacter } from '../core/characters';
import { CHAPTER_MODULES } from '../script-source';
import { ROSTER } from '../characters-source';
import { createPortraitView, type PortraitView } from '../ui/portrait-view';
import { mountGameUi, type GameUi } from '../ui/game-ui';
import { toCardData } from '../ui/chapter-card';
import { WORLD_SCENE_KEY, type WorldScene } from './scene-runner';
import type { AssetRegistry } from '../core/registry';
import type { MemoryBookData, DossierDef } from '../core/memory-book';
import type { SaveService, SlotId } from '../core/save';
import type { AudioConfig, AudioService } from '../core/audio';
import type { SaveView } from '../ui/save-view';
import type { SettingsView } from '../ui/settings-view';
import type {
  CardDef,
  ChapterDef,
  ChapterId,
  ChaptersFile,
  EndingId,
  EndingMeta,
  ItemDef,
  PortraitMoodsFile,
  RuntimeState,
  ScriptNode,
} from '../core/types';

export interface BootOptions {
  registry: AssetRegistry;
  /** Phaser 实例：只用来把"换场了"转给世界层，别的一概不碰 */
  game?: { scene: { getScene(key: string): unknown } };
  /**
   * 读档进来时带的状态（T10-8）。
   * 有它就不放章节卡：玩家是从"上次停下的那句话"继续，不是从"翻开册子"开始。
   */
  resume?: RuntimeState;
  /** 存档服务（自动存档用）；不传就不自动存 */
  save?: SaveService;
  /** 存档面板；由 App 创建（它在标题态也要用），这里只透传 */
  saveView?: SaveView;
  /** 设置面板；同上，App 创建，GameUi 不自建第二份 */
  settings?: SettingsView;
  /** 读档被点下去：交给 App 重开（销毁当前游戏、按新状态再起一次） */
  onLoadSave?: (slot: SlotId, state: RuntimeState) => void;
  /** 结局卡「回到标题」 */
  onExitToTitle?: () => void;
  /** 走到结局时上报（跨周目记录） */
  onEnding?: (id: EndingId) => void;
  /** 音频服务；不传就静音运行（测试与无 WebAudio 环境） */
  audio?: AudioService;
  /** `data/audio.json`：哪一章放哪首、环境音增益多少 */
  audioConfig?: AudioConfig;
}

export interface BootResult {
  ui: GameUi;
  runner: ChapterRunner;
  portrait: PortraitView;
  dispose: () => void;
}

/**
 * 决策节点必须跟它**所属章**的节点同一批进索引。
 *
 * 起因是个真 bug：`buildNodeIndex` 用全量决策节点 + 只有第一章的节点建索引时，
 * B01 的 `choices[0].next` 指向 ch01 的节点，而 ch01 还没加载，
 * 于是启动就炸「指向不存在的节点」。决策节点本身很小（41 条选项、约 10 kB），
 * 但它的 next 落在章节文件里——所以它只能跟着章节一起到场。
 *
 * 这里用子类而不是改 core：`ChapterRunner` 只需要一个"取某章节点"的加载器，
 * 把"这章的决策节点"并进去，语义仍然是"这一章要进索引的全部节点"。
 */
class ChapterLoaderWithDecisions extends ChapterScriptLoader {
  constructor(
    modules: ChapterModules,
    opts: LoaderOptions,
    private readonly extra: Map<ChapterId, ScriptNode[]>,
  ) {
    super(modules, opts);
  }

  override async load(id: ChapterId): Promise<ScriptNode[]> {
    const nodes = await super.load(id);
    const more = this.extra.get(id);
    return more && more.length > 0 ? [...nodes, ...more] : nodes;
  }
}

/** 世界层场景在 Phaser 第一帧之前拿不到，这里等它一下（最多 2 秒） */
async function waitForWorld(game: BootOptions['game']): Promise<WorldScene | undefined> {
  if (!game) return undefined;
  for (let i = 0; i < 40; i += 1) {
    const scene = game.scene.getScene(WORLD_SCENE_KEY) as WorldScene | undefined;
    if (scene && scene.sys && scene.sys.isActive()) return scene;
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
  return undefined;
}

export async function startGame(opts: BootOptions): Promise<BootResult> {
  const ui = document.querySelector<HTMLElement>('#ui');
  const overlay = document.querySelector<HTMLElement>('#overlay');
  if (!ui || !overlay) throw new Error('[启动] 页面上找不到 #ui / #overlay，index.html 被改坏了？');

  const [chaptersRaw, decisionsRaw, cardsRaw, moodsRaw, endingsRaw, dossiersRaw, itemsRaw] = await Promise.all([
    import('../../data/script/chapters.json'),
    import('../../data/script/decision-nodes.json'),
    import('../../data/cards.json'),
    import('../../data/portrait-moods.json'),
    import('../../data/endings.json'),
    import('../../data/dossiers.json'),
    import('../../data/items.json'),
  ]);

  const chaptersFile = chaptersRaw.default as unknown as ChaptersFile;
  const decisions = decisionsRaw.default as unknown as { nodes: ScriptNode[] };
  const cardsFile = cardsRaw.default as unknown as { cards: CardDef[] };
  const moods = moodsRaw.default as unknown as PortraitMoodsFile;
  const endingsFile = endingsRaw.default as unknown as { endings: EndingMeta[] };
  // 结局表按 id 建索引；这里不查重——validate 的 schema 已经保证 id 唯一
  const endings: Record<string, EndingMeta> = Object.fromEntries(
    endingsFile.endings.map((e) => [e.id, e]),
  );

  // 记忆册要的三份料：档案（按章解锁）+ 物证 + 真相卡。
  // 一起动态 import：玩家不点那颗按钮之前，这几十 KB 不必进主包。
  const dossiersFile = dossiersRaw.default as unknown as { dossiers: DossierDef[] };
  const itemsFile = itemsRaw.default as unknown as { items: ItemDef[] };
  const memoryData: MemoryBookData = {
    dossiers: dossiersFile.dossiers,
    items: itemsFile.items,
    cards: cardsFile.cards,
  };

  // 先按章归堆。没交付的章节永远不会被 load，所以这里不必过滤
  const decisionByChapter = new Map<ChapterId, ScriptNode[]>();
  for (const node of decisions.nodes) {
    const list = decisionByChapter.get(node.chapter) ?? [];
    list.push(node);
    decisionByChapter.set(node.chapter, list);
  }

  const loader = new ChapterLoaderWithDecisions(
    CHAPTER_MODULES,
    { allowMissingChapter: true },
    decisionByChapter,
  );
  const available = new Set<ChapterId>(loader.available());
  const delivered = CHAPTER_ORDER.filter((id) => available.has(id));
  if (delivered.length === 0) {
    throw new Error('[启动] 一个剧本文件都没有交付，没有可玩的内容');
  }

  const picked: Partial<Record<ChapterId, ChapterDef>> = {};
  for (const id of delivered) {
    const def = chaptersFile.chapters[id];
    if (!def) throw new Error(`[启动] chapters.json 里没有 ${id}，但剧本文件存在`);
    picked[id] = def;
  }
  const scoped: ChaptersFile = { ...chaptersFile, chapters: picked as ChaptersFile['chapters'] };

  const cards: Record<string, CardDef> = Object.fromEntries(
    cardsFile.cards.map((card) => [card.id, card]),
  );

  const runner = await ChapterRunner.start({
    chapters: scoped,
    // 决策节点不走这里：它们由上面的 loader 子类跟着所属章一起进场
    decisionNodes: [],
    loader,
    cards,
    // 读档：从上次停下的节点接着走（ChapterRunner 自己会用 resume.chapterId 定位）
    resume: opts.resume,
    onLoadError: (error, from, to) => {
      console.warn(`[章节] 从 ${from} 跳到 ${to} 失败：`, error);
    },
  });

  const portrait = createPortraitView({
    parent: ui,
    moods,
    roster: ROSTER,
    urlOf: (role, slot) => opts.registry.portraitUrl(role, slot),
  });

  const world = await waitForWorld(opts.game);
  // 世界层只从这里拿 URL：`core` 与场景都不允许出现路径字面量
  world?.useRegistry(opts.registry);  /*
   * 热点（T8-3）：世界层只负责"点到了哪个坐标上的东西"，
   * 跳哪一屏由剧本播放器决定。放在这里接是因为只有 boot 同时握着 scene 与 player。
   */
  world?.setHotspotHandler((hotspot) => {
    opts.audio?.sfx('ui_click');
    runner.player.jumpTo(hotspot.nodeId);
  });
  const first = picked[delivered[0] as ChapterId];

  /*
   * 音频（T11-8）：BGM 与环境音按"当前节点属于哪一章"切。
   * 不挂 `chapter` 事件——那个事件在 `switchTo` 之前发，payload 里还是**旧章**，
   * 按它切音乐会慢一章。挂在 `node` 上、用节点自己的 chapterId 才准。
   */
  const audio = opts.audio;
  const audioCfg = opts.audioConfig;
  /*
   * 过场期间不许换曲（T-A）。
   *
   * 为什么需要这个开关：下面那个"按 node 同步"的机制会在**新章第一个节点到达时**
   * 立刻开新曲。而新章第一个节点恰好是在 switchTo 里紧跟着 emit('chapter') 之后
   * 进来的 —— 也就是说，新曲会在**落黑的那一刻**就响，比合册卡浮出来还早 0.6 秒。
   * 实测（console 栈：switchTo → enter → emit('node') → syncAudio → playBgm，
   * 比 CARD_SHOWN 早 603ms）这正是 T-A 明令禁止的"新曲盖在合册底下"。
   *
   * 所以：过场一开始就把同步闸上，等合册收起、开新曲时再放闸。
   */
  let chapterTransitioning = false;
  const syncAudio = (chapterId: ChapterId | undefined): void => {
    if (chapterTransitioning) return;
    if (!audio || !audioCfg || !chapterId) return;
    const bgm = audioCfg.chapterBgm[chapterId];
    if (bgm) audio.playBgm(bgm);
    const amb = audioCfg.chapterAmbient[chapterId];
    if (amb) audio.setAmbient(amb.key, amb.gain);
    else audio.stopAmbientAll();
  };
  runner.player.on('node', (event) => {
    syncAudio(event.node.chapter);
  });
  // 物证落袋（T-1 ui_item）：core 只报多了哪几件，响不响归这里
  runner.player.on('items', () => {
    opts.audio?.sfx('ui_item');
  });
  // 读档进来不会走 chapter 切换，必须按存档里的章主动补一次，否则开局静音
  syncAudio(runner.player.state.chapterId);


  // 章节过场的音频两半（T-A）：旧曲在落黑时淡出，新曲在合册收起后才淡入。
  // 之所以拆成两个函数而不是全交给 node 事件：过场期间必须**静默**，
  // 否则新曲会盖在合册动画底下，听起来还是「一下子进来了」。
  const stopChapterAudio = (fadeSec = 0.8): void => {
    // 闸上：从这一刻起，"按 node 同步"不再换曲，直到 startChapterAudio 放闸
    chapterTransitioning = true;
    audio?.stopBgm(fadeSec);
    audio?.stopAmbientAll();
  };
  const startChapterAudio = (chapterId: string | undefined): void => {
    // 放闸：新曲起了以后，后续 node 不再重复切
    chapterTransitioning = false;
    if (!audio || !audioCfg || !chapterId) return;
    const bgm = audioCfg.chapterBgm[chapterId as ChapterId];
    if (bgm) audio.playBgm(bgm, { fadeSec: 1.5 });
    const amb = audioCfg.chapterAmbient[chapterId as ChapterId];
    if (amb) audio.setAmbient(amb.key, amb.gain);
  };

  const game = mountGameUi({
    onSfx: (key) => opts.audio?.sfx(key),
    stopChapterAudio,
    startChapterAudio: (chapterId) => startChapterAudio(chapterId),
    player: runner.player,
    runner,
    ui,
    overlay,
    portrait,
    chapters: picked,
    nameOf: (speaker) => {
      if (!speaker) return undefined;
      const person = findCharacter(ROSTER, speaker, moods.aliases);
      return person?.name;
    },
    onScene: (sceneId) => {
      world?.setScene(sceneId);
    },
    // 每个节点告诉世界层这一屏能不能点（只有 node.hotspots === true 才开）
    onHotspots: (enabled) => {
      world?.setHotspotsEnabled(enabled);
    },
    // 读档进来不放章节卡：他要的是"上次那句话"，不是再看一遍合册
    bootCard: opts.resume ? undefined : first ? toCardData(first, 'enter') : undefined,
    endings,
    // 存档 / 设置这三样由 App 创建（标题态也要用），这里只透传，绝不新建第二份
    save: opts.save,
    saveView: opts.saveView,
    settings: opts.settings,
    onLoadSave: opts.onLoadSave,
    onExitToTitle: opts.onExitToTitle,
    onEnding: opts.onEnding,
    // 记忆册：档案按章解锁，图标走 registry（core 不读盘，界面也不拼路径）
    // 物证提示（T-B）：UI 不读盘，表在这里建好、只透传一个查表函数
    itemLookup: (itemId) => {
      const item = itemsFile.items.find((it) => it.id === itemId);
      return item ? { name: item.name, icon: item.icon } : undefined;
    },
    iconUrlFor: (iconKey) => opts.registry.iconUrl(iconKey),
    memory: {
      data: memoryData,
      iconUrl: (iconKey) => opts.registry.iconUrl(iconKey),
      portraitUrl: (characterId, expr) => opts.registry.portraitUrl(characterId, expr),
    },
    // 三张 UI 图走同一个出口：manifest 里没登记返回 ''，登记了但文件没出图由 img.error 兜底
    sealUrl: opts.registry.uiUrl('seal'),
    bookUrl: opts.registry.uiUrl('bookClose'),
    onBookSound: () => {
      // 音效未交付：这里只留调用位，将来接 playSound('bookClose')
    },
  });

  await game.start();

  const dispose = (): void => {
    game.dispose();
    portrait.destroy?.();
  };

  return { ui: game, runner, portrait, dispose };
}

