/**
 * 把"脑"接到"脸"上：一个装配层，只做接线，不做规则。
 *
 * 它知道的事情只有三件：
 * 1) 播放器发生了什么（node / choice / chapter / chapterBlocked / end）；
 * 2) 每一件事该交给哪个视图（对话框 / 选项面板 / 章节卡 / 回顾）；
 * 3) 玩家的一次输入该落到谁身上（点击、Space/Enter、Ctrl）。
 *
 * 它不知道的事情：flag、门禁、变体、物证。那些在 core 里算完了再以事件送过来，
 * 这里再算一遍就会变成"两套规则、一份能跑一份不能跑"。
 */
import { ChapterCard, toCardData, type ChapterCardData } from './chapter-card';
import { ChoiceView } from './choice-view';
import { DialogueView, type FrameScheduler, type SpeakerInfo } from './dialogue-view';
import { HistoryView } from './history-view';
import { SettingsView, browserStorage, readSpeed, type SettingsSection } from './settings-view';
import { MemoryBookView } from './memory-book-view';
import type { SaveView } from './save-view';
import type { MemoryBookData } from '../core/memory-book';
import type { SpeedPreset } from './typewriter';
import { noSfx, type SfxPlayer } from './sfx';
import { ItemToast, type ItemLookupEntry } from './item-toast';
import { Veil } from './veil';
import { resolveLines } from '../core/state';
import type { ChapterDef, ChapterId, Choice, EndingId, EndingMeta, RuntimeState, ScriptNode } from '../core/types';
import type { ChoiceGate } from '../core/state';
import type { ScriptPlayer } from '../core/script-player';
import { buildPreview, type SaveService, type SlotId } from '../core/save';

/** 立绘层的最小接口：T5 只负责"什么时候换脸"，怎么画归 portrait-view */
export interface PortraitPort {
  show(node: ScriptNode): unknown;
  clear(): void;
}

export interface RunnerPort {
  retry(): Promise<void>;
  readonly isBlocked: boolean;
}

export interface GameUiDeps {
  player: ScriptPlayer;
  runner?: RunnerPort;
  ui: HTMLElement;
  overlay: HTMLElement;
  portrait?: PortraitPort;
  chapters: Partial<Record<ChapterId, ChapterDef>>;
  /** speaker id → 中文名（取角色名录的 name，绝不显示 id） */
  nameOf: (speaker: string | undefined) => string | undefined;
  /** 背景层：场景变了才调用一次 */
  onScene?: (sceneId: string) => void;
  /**
   * 热点开关（T8）：每进一个节点告诉世界层"这一屏能不能点"。
   *
   * 由 boot 接到 `WorldScene.setHotspotsEnabled`。UI 不直接 import Phaser，
   * 所以只能这样透传一个布尔值。
   */
  onHotspots?: (enabled: boolean) => void;
  /** 图标 key → URL（物证提示用，和记忆册同一套 registry.iconUrl） */
  iconUrlFor?: (iconKey: string) => string;
  /**
   * 物证查表（T-B）：id → { name, icon }。由 boot 从 data/items.json 建好传进来。
   *
   * 为什么不让 UI 自己 import data/items.json：UI 层不读盘是既有铁律（core 不读盘、
   * UI 不拼路径），而且这里只需要「名字 + 图标 key」两个字段，没必要把整张表搬进 UI。
   */
  itemLookup?: (id: string) => ItemLookupEntry | undefined;
  /** 章末过场：旧章 BGM/环境音淡出（T-A）。不传就是无音频降级，过场照走 */
  stopChapterAudio?: (fadeSec?: number) => void;
  /** 章末过场结束：新章 BGM/环境音淡入（T-A） */
  startChapterAudio?: (chapterId: string) => void;
  onEnd?: () => void;
  /** 进游戏时先放一次章节卡（读档恢复时传 undefined 跳过） */
  bootCard?: ChapterCardData;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  scheduler?: FrameScheduler;
  reducedMotion?: boolean;
  /**
   * 章节卡的三张 UI 图。由 boot 从 registry.uiUrl() 取来传下去。
   * 为什么必须一路透传：图没到时要能"不报错地退回 CSS 方块"，图到了要能"只换文件不改代码"——
   * 所以这里只传 URL，不传"有没有图"的判断；判断在 chapter-card 里由 img 的 load/error 完成。
   */
  sealUrl?: string;
  bookUrl?: string;
  /** 只留调用位：音效未交付 */
  onBookSound?: () => void;
  /**
   * 音效出口（T-1）。UI 不许 import core，所以只认这一个回调；
   * 由 boot.ts 接到 audio.sfx()。不传就全静音，流程照跑。
   */
  onSfx?: SfxPlayer;
  /** 章节卡的等待实现（测试注入） */
  wait?: (ms: number) => Promise<void>;
  /**
   * 结局表（T9-2）。由 boot 动态 import `data/endings.json` 后传进来，
   * 不给默认值：把文案写进代码，改一个字就要重新打包。
   */
  endings?: Record<string, EndingMeta>;
  /**
   * 记忆册（T7）。数据由 boot 动态 import（档案/物证/真相卡），
   * iconUrl 走 registry——core 不读盘，这里也不拼路径。
   * 不传就不挂这颗按钮：单测里大多数场景不需要它，硬塞一份假档案只会让测试更难读。
   */
  memory?: {
    data: MemoryBookData;
    iconUrl: (iconKey: string) => string;
    portraitUrl: (characterId: string, expr?: string) => string;
  };
  /**
   * 设置面板（T10）。由 App 外壳创建一份传进来，GameUi 不再自建第二份——
   * "一个有状态的控件只能有一个实例"，否则标题态与游戏态各有一份语速。
   * 不传时 GameUi 自建（老测试与不接外壳的用法都不受影响）。
   */
  settings?: SettingsView;
  /** 存档面板；给了才在设置里出现「存档 / 读档」两枚按钮 */
  saveView?: SaveView;
  /** 存档服务；给了才做自动存档 */
  save?: SaveService;
  /** 读档成功：由 App 接管（销毁当前游戏、按新状态重开） */
  onLoadSave?: (slot: SlotId, state: RuntimeState) => void;
  /** 结局卡「回到标题」 */
  onExitToTitle?: () => void;
  /**
   * 走到结局时上报（T10-2）。
   * 全局结局记录不进 RuntimeState：它要跨周目累加，而存档是"这一周目的快照"。
   */
  onEnding?: (id: EndingId) => void;
}

export type GameUiMode = 'dialogue' | 'choice' | 'transition' | 'blocked' | 'ended';

export class GameUi {
  readonly dialogue: DialogueView;
  readonly choice: ChoiceView;
  readonly history: HistoryView;
  readonly settings: SettingsView;
  /** 记忆册；没传 deps.memory 时为 undefined（不挂按钮） */
  readonly memory: MemoryBookView | undefined;
  readonly card: ChapterCard;

  private readonly notice: HTMLDivElement;
  private pending: { node: ScriptNode; lines: readonly string[] } | undefined;
  /**
   * 过场期间到达的决策点。
   * 为什么不让它直接画：章节卡的 1.5 秒里玩家看到的应该是"合册"，不是一张盖在册子上的选项面板；
   * 而且卡片收起时会 flushPending()，那时再亮选项，玩家才有"章翻开了，等你选"的感觉。
   */
  private pendingChoice: { node: ScriptNode; choices: Choice[]; gates: ChoiceGate[] } | undefined;
  private lastScene: string | undefined;
  private ended = false;
  /** 设置面板是不是自己建的（自己建的才由自己销毁） */
  private readonly ownsSettings: boolean;
  /** 刚出过选项：等玩家选完、下一个 node 到达时才落自动存档 */
  private choicePending = false;
  /** 结局卡（要能在 dispose 时删掉，否则重开一局会两张叠着） */
  private endingCard: HTMLDivElement | undefined;

  /** 统一出口：没接音效时是空函数，调用点不用到处写 ?. */
  private readonly sfx: SfxPlayer;
  /**
   * 二周目快进（T-3）：本屏进节点之前是否读过。
   * 只影响**呈现**——按住空格时已读屏立刻走完再自动翻页，
   * 节点流、物证、门禁、存档一样不少（那条是硬边界，别在这里加任何状态写入）。
   */
  private currentRead = false;
  private ffHeld = false;
  /** 快进自动翻页的定时器；松手或换屏要清 */
  private ffTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly readMark: HTMLDivElement;
  private readMarkTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: GameUiDeps) {
    const { ui, overlay, player } = deps;
    this.sfx = deps.onSfx ?? noSfx;

    this.dialogue = new DialogueView({
      parent: ui,
      onAdvance: () => {
        // 这一屏如果是「世安之死」那种带 transition 的节点，先落黑再换屏（T-C）
        void this.advanceWithTransition();
      },
      getSpeed: () => this.speed,
      resolveSpeaker: (speaker, chapterId) => this.speakerInfo(speaker, chapterId),
      scheduler: deps.scheduler,
      onSfx: this.sfx,
    });

    this.choice = new ChoiceView({
      parent: ui,
      onChoose: (index) => player.choose(index),
      scheduler: deps.scheduler,
      onSfx: this.sfx,
    });

    this.history = new HistoryView({
      buttonHost: ui,
      panelHost: overlay,
      chapters: deps.chapters,
      nameOf: (speaker) => deps.nameOf(speaker),
      onSfx: this.sfx,
    });

    const storage = deps.storage ?? browserStorage();
    /*
     * 设置有状态（语速），所以整个 App 里只能有一份：
     * 标题态那份和游戏态那份要是各建一个，玩家在标题里调到 2x、进游戏又变回 1x。
     * App 传了就用它的，没传（老测试 / 独立用法）才自建。
     */
    this.ownsSettings = deps.settings === undefined;
    this.settings =
      deps.settings ??
      new SettingsView({
        buttonHost: ui,
        panelHost: overlay,
        storage,
        initial: readSpeed(storage),
        sections: this.buildSettingsSections(),
        onSfx: this.sfx,
      });

    this.memory = deps.memory
      ? new MemoryBookView({
          buttonHost: ui,
          panelHost: overlay,
          data: deps.memory.data,
          chapters: deps.chapters,
          iconUrl: deps.memory.iconUrl,
          portraitUrl: deps.memory.portraitUrl,
          onSfx: this.sfx,
        })
      : undefined;

    this.card = new ChapterCard({
      host: overlay,
      sealUrl: deps.sealUrl,
      bookUrl: deps.bookUrl,
      // 合册时长 1800ms —— 加上落黑 600 + 回场 400，整段过场 2.8s（DS 的施工单规格）
      // ⚠️ 这里以前是 1500：chapter-card 里的默认值已经改成 1800，但调用方显式传了 1500，
      //    默认值永远用不上 —— 实测合册只演 1.5 秒，撑不住 1985→1990→1969 的跨度
      durationMs: 1800,
      onBookSound: () => {
        this.sfx('ui_seal');
        deps.onBookSound?.();
      },
      wait: deps.wait,
      reducedMotion: deps.reducedMotion,
    });

    this.notice = ui.ownerDocument.createElement('div');
    this.notice.className = 'notice';
    this.notice.dataset.state = 'hidden';
    const retry = ui.ownerDocument.createElement('button');
    retry.type = 'button';
    retry.className = 'notice__retry';
    retry.textContent = '再试一次';
    retry.addEventListener('click', () => {
      void this.deps.runner?.retry();
    });
    this.notice.append(retry);
    ui.append(this.notice);

    // 热点悬停提示（T8）：世界层只派发事件，字由 DOM 画——
    // 水墨界面里 Phaser 的文字描边会显得脏，而且 DOM 能跟着系统字体走。
    this.hotspotHint = ui.ownerDocument.createElement('div');
    this.hotspotHint.className = 'hotspot-hint';
    this.hotspotHint.dataset.state = 'hidden';
    ui.append(this.hotspotHint);
    this.veil = new Veil({
      host: overlay,
      reducedMotion: () => this.deps.reducedMotion === true,
    });
    this.itemToast = new ItemToast({
      host: ui,
      lookup: (id) => this.deps.itemLookup?.(id),
      iconUrl: (iconKey) => this.deps.iconUrlFor?.(iconKey) ?? '',
      reducedMotion: () => this.deps.reducedMotion === true,
      onShow: () => this.sfx('ui_item'),
    });

    // 已读提示（T-3）：热点重访读过的节点时亮两秒，不挡不拦
    this.readMark = ui.ownerDocument.createElement('div');
    this.readMark.className = 'read-mark';
    this.readMark.dataset.state = 'hidden';
    this.readMark.textContent = '已读';
    ui.append(this.readMark);

    /*
     * 解谜屏的三件小东西（T8-4）：跳过、提示、倒计时。
     *
     * 都做成独立的浮层元素，不塞进对话框 —— 对话框是"说话"的地方，
     * 这三样是"画面上的机关"，混在一起玩家会分不清哪句话是人物说的。
     */
    const doc = ui.ownerDocument;
    this.skipBtn = doc.createElement('button');
    this.skipBtn.type = 'button';
    this.skipBtn.className = 'puzzle-skip';
    this.skipBtn.textContent = '跳过';
    this.skipBtn.dataset.state = 'hidden';
    this.skipBtn.addEventListener('click', () => {
      this.sfx('ui_click');
      if (this.deps.player.requestSkip()) this.skipBtn.dataset.state = 'hidden';
    });
    ui.append(this.skipBtn);

    this.puzzleHint = doc.createElement('div');
    this.puzzleHint.className = 'puzzle-hint';
    this.puzzleHint.dataset.state = 'hidden';
    ui.append(this.puzzleHint);

    this.puzzleTimer = doc.createElement('div');
    this.puzzleTimer.className = 'puzzle-timer';
    this.puzzleTimer.dataset.state = 'hidden';
    ui.append(this.puzzleTimer);

    this.bind();

    // 起始节点的 node 事件在播放器构造期就派发了，监听器来不及接。
    // 这里补画第一屏——`lines` 用 core 的同一个函数算（不是自己另推一遍）。
    // 有开场章节卡时先攒着：卡片还盖着就开打字机，等它抬起时玩家只会看到一段打完的字。
    const at = player.current;
    if (at) {
      const lines = resolveLines(at, player.state.marks);
      if (deps.bootCard) this.pending = { node: at, lines };
      else this.renderNode(at, lines);
    }
  }

  get mode(): GameUiMode {
    if (this.ended) return 'ended';
    if (this.deps.runner?.isBlocked) return 'blocked';
    if (this.card.busy) return 'transition';
    if (this.choice.active) return 'choice';
    return 'dialogue';
  }

  get state(): RuntimeState {
    return this.deps.player.state;
  }

  /** 播放器本体。给测试与后续批次（T7 记忆册、T8 存档槽）用，免得去摸 deps 私有字段 */
  get player(): ScriptPlayer {
    return this.deps.player;
  }

  get speed(): SpeedPreset {
    return this.settings.speed;
  }

  /** 进游戏时那一次章节卡（带"这一年的事，已经发生过了"） */
  async start(): Promise<void> {
    const boot = this.deps.bootCard;
    if (!boot) {
      this.flushPending();
      return;
    }
    await this.runTransition(boot);
  }

  dispose(): void {
    this.unbind();
    this.clearPuzzleTimers();
    this.skipBtn.remove();
    this.puzzleHint.remove();
    this.puzzleTimer.remove();
    this.dialogue.destroy();
    this.choice.destroy();
    this.history.destroy();
    if (this.ownsSettings) this.settings.destroy();
    this.memory?.destroy();
    this.card.destroy();
    this.endingCard?.remove();
    this.endingCard = undefined;
    this.notice.remove();
    this.hotspotHint.remove();
    this.itemToast.destroy();
    this.veil.destroy();
  }

  /**
   * 设置里的额外分区（T10-6）。
   * 只有接了存档面板才出现——没接存档的用法（老测试、纯剧本工具）不该看见死按钮。
   */
  private buildSettingsSections(): SettingsSection[] {
    const saveView = this.deps.saveView;
    if (!saveView) return [];
    return [
      {
        title: '存档',
        actions: [
          { label: '存档', onClick: () => saveView.open('save', { getState: () => this.state }) },
          { label: '读档', onClick: () => saveView.open('load') },
        ],
      },
    ];
  }

  /**
   * 三处自动存档。
   *
   * 存的是"刚刚走到哪儿"，不是"即将去哪儿"：
   * - chapter：`emit('chapter')` 发生在 `switchTo` 之前，此刻 `chapterId` 还是旧章，
   *   所以这一笔落地就是"旧章的章末"——读档回来正好接着下一章。
   * - choice：选项刚出现时 state 还没含这次选择，所以只置标记；
   *   等下一个 node 到达（选择已 applySet）才存，这样读档回来不必重选。
   * - end：结局落地后存一次，读档能看到"走完了"。
   */
  private autoSave(reason: 'chapter' | 'choice' | 'end'): void {
    const save = this.deps.save;
    if (!save) return;
    try {
      save.write('auto', this.state, buildPreview(this.state));
    } catch (error) {
      // 存档失败不能把游戏卡死：隐私模式 / 配额满都可能触发
      console.warn(`[自动存档/${reason}] 写入失败`, error);
    }
  }

  /* ---------------------------------------------------------------- *
   * 接线
   * ---------------------------------------------------------------- */

  private bind(): void {
    const { player } = this.deps;

    // 黑场期间点一下 = 立刻跳过（不是忽略点击）；平时这个字段是 undefined
    const doc = this.deps.ui.ownerDocument;
    const onVeilClick = (): void => {
      this.transitionSkip?.();
    };
    doc.addEventListener('pointerdown', onVeilClick, { passive: true });
    this.offs.push(() => doc.removeEventListener('pointerdown', onVeilClick));

    this.offs.push(
      player.on('items', ({ added }) => {
        // core 已经把「拿了什么」算好发出来了（只有真的变多才发），这里只管演
        this.itemToast.show(added);
      }),
      player.on('node', ({ node, lines, alreadyRead, viaJump }) => {
        this.currentRead = alreadyRead;
        this.showReadMark(alreadyRead && viaJump);        // 上一次的选项已经落进 state 了（node 是选择之后才到的），这时候存才有意义
        if (this.choicePending) {
          this.choicePending = false;
          this.autoSave('choice');
        }
        if (this.card.busy) {
          // 过场期间来的第一屏先攒着：章节卡还盖着，现在开始打字机，
          // 等卡片抬起时玩家只会看到一段已经打完的字
          this.pending = { node, lines };
          return;
        }
        this.renderNode(node, lines);
      }),

      player.on('choice', (payload) => {
        // 选项一出来，这一屏的字就该停了：玩家要读的是三条路，不是底下还在跳的字
        this.dialogue.finishAll();
        // 此刻 state 里还没有这次选择，先记下"等会儿要存"，等 node 到了再落盘
        this.choicePending = true;
        if (this.card.busy) {
          this.pendingChoice = payload;
          return;
        }
        this.choice.show(payload);
      }),

      player.on('chapter', ({ to }) => {
        // 章切换：这一笔存的是旧章末（emit 发生在 switchTo 之前）
        this.autoSave('chapter');
        const def = this.deps.chapters[to];
        // 下一章不认识：既不换曲也不上闸（闸上了没人放 → 后面全程哑）
        if (!def) return;
        // 旧曲从落黑就开始淡出：它要和遮挡同时进行，不是等卡片收起来才停
        this.deps.stopChapterAudio?.(0.8);
        /*
         * 隐藏章（结局章）不播章节卡。
         * 理由不是"省时间"：结局章的名字就是剧透，合册过场会先把"结局"两个字亮给玩家。
         * 结局自己的那屏由 ending card 负责（见下面的 end 事件）。
         */
        if (def.hidden) {
          // 结局章不播合册，但**音乐要接着上**：
          // 上一拍已经 stopChapterAudio 把旧曲停了，这里不补 start 的话，
          // 结局整段是哑的（chapterAmbient 里 ending 有 amb_wheat，静音了可惜）
          this.deps.startChapterAudio?.(to);
          this.flushPending();
          return;
        }
        void this.runTransition(toCardData(def, 'enter'))
          .catch((err: unknown) => {
            console.warn('[章节] 过场失败，直接放行', err);
          })
          .finally(() => {
            // 拍③之后才起新曲：过场期间必须静默，否则新曲会盖在合册底下。
            // 用 finally 而不是 then —— 过场抛了错也不能让这一章是哑的。
            this.deps.startChapterAudio?.(to);
          });
      }),

      /*
       * 跳过（T8-4）：core 只记下待办跳转并把 skipLines 抛出来，
       * 这里负责把这几行播出去；真正的跳发生在玩家读完再点一下的时候。
       */
      player.on('skip', ({ node, lines: skipLines }) => {
        this.clearPuzzleTimers();
        this.skipBtn.dataset.state = 'hidden';
        this.puzzleHint.dataset.state = 'hidden';
        this.puzzleTimer.dataset.state = 'hidden';
        this.dialogue.show({ node, lines: skipLines });
        this.deps.onHotspots?.(false);
      }),

      player.on('chapterBlocked', ({ to }) => {
        // 玩家永远不该看到 ch01 这种内部 id：能查到章节就用"《欢」这一章"，查不到就说"下一章"
        const def = this.deps.chapters[to];
        this.showNotice(def ? `《${def.title}》这一章还没装载好。` : '下一章还没装载好。');
      }),

      player.on('end', () => {
        this.ended = true;
        this.choice.hide();
        this.hideNotice();
        this.autoSave('end');
        this.showEndingCard();
        this.deps.onEnd?.();
        // 中性措辞：控制台会跟着玩家走，不写路线图
        console.info('[游戏] 故事到这里结束。');
      }),
    );

    this.boundClick = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      // 只认对话框本体上的点击：按钮、设置面板、回顾面板各有自己的处理器
      if (!target.closest('.dialogue')) return;
      this.primary();
    };
    this.boundKey = (event: KeyboardEvent) => this.onKey(event);
    this.boundToggleHistory = () => this.history.toggle(this.state);
    this.boundToggleSettings = () => this.settings.toggle();
    this.boundToggleMemory = () => this.memory?.toggle(this.state);

    this.deps.ui.addEventListener('click', this.boundClick);
    this.deps.ui.addEventListener('history:toggle', this.boundToggleHistory);
    this.deps.ui.addEventListener('settings:toggle', this.boundToggleSettings);
    this.deps.ui.addEventListener('memory:toggle', this.boundToggleMemory);
    this.deps.ui.ownerDocument.addEventListener('keydown', this.boundKey);
    this.deps.ui.ownerDocument.addEventListener('keyup', this.boundKeyUp);
    // 切窗口会丢 keyup：不补这一下，快进会一直挂着
    this.deps.ui.ownerDocument.defaultView?.addEventListener('blur', () => { this.ffHeld = false; });
    // 热点悬停（T8）：世界层在 Phaser 里派发，这里只负责把两个字挪到鼠标附近
    this.deps.ui.ownerDocument.defaultView?.addEventListener('tianye:hotspot', this.boundHotspot);
  }

  /** 悬停提示：跟手但不抢戏，移开就收 */
  private readonly boundHotspot = (event: Event): void => {
    const detail = (event as CustomEvent<{ label: string; x: number; y: number } | undefined>).detail;
    if (!detail || !detail.label) {
      this.hotspotHint.dataset.state = 'hidden';
      return;
    }
    this.hotspotHint.textContent = detail.label;
    // 场景坐标 → 屏幕坐标：Phaser 的画布可能被 letterbox 过，按 canvas 矩形换算
    const canvas = this.deps.ui.ownerDocument.querySelector<HTMLCanvasElement>('canvas');
    const rect = canvas?.getBoundingClientRect();
    const scaleX = rect && canvas ? rect.width / canvas.width : 1;
    const scaleY = rect && canvas ? rect.height / canvas.height : 1;
    this.hotspotHint.style.left = `${(rect?.left ?? 0) + detail.x * scaleX}px`;
    this.hotspotHint.style.top = `${(rect?.top ?? 0) + detail.y * scaleY}px`;
    this.hotspotHint.dataset.state = 'shown';
  };

  private readonly offs: Array<() => void> = [];
  /** 热点悬停提示（T8）：极轻，只是让玩家知道"这里有东西" */
  /** 物证提示（T-B）：拿到东西时浮出 → 飞进记忆册 */
  private readonly itemToast: ItemToast;
  /** 黑场遮罩（T-C）：节点带 transition 时盖一层墨色 */
  private readonly veil: Veil;
  private transitionBusy = false;
  private transitionSkip: (() => void) | undefined;
  private waitHandle: (() => void) | undefined;
  private readonly hotspotHint: HTMLDivElement;
  /** 解谜屏「跳过」（节点带 skipTo 时出现，T8-4） */
  private readonly skipBtn: HTMLButtonElement;
  /** 解谜屏提示（hintAfter 秒没动才淡入） */
  private readonly puzzleHint: HTMLDivElement;
  /** 解谜屏倒计时（只显示，不判失败） */
  private readonly puzzleTimer: HTMLDivElement;
  private hintTimer: ReturnType<typeof setTimeout> | undefined;
  private tickTimer: ReturnType<typeof setInterval> | undefined;
  private boundClick: ((event: Event) => void) | undefined;
  private boundKey: ((event: KeyboardEvent) => void) | undefined;
  private boundToggleHistory: (() => void) | undefined;
  private boundToggleSettings: (() => void) | undefined;
  private boundToggleMemory: (() => void) | undefined;

  private unbind(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    if (this.boundClick) this.deps.ui.removeEventListener('click', this.boundClick);
    if (this.boundToggleHistory) this.deps.ui.removeEventListener('history:toggle', this.boundToggleHistory);
    if (this.boundToggleSettings) this.deps.ui.removeEventListener('settings:toggle', this.boundToggleSettings);
    if (this.boundToggleMemory) this.deps.ui.removeEventListener('memory:toggle', this.boundToggleMemory);
    if (this.boundKey) this.deps.ui.ownerDocument.removeEventListener('keydown', this.boundKey);
    this.deps.ui.ownerDocument.removeEventListener('keyup', this.boundKeyUp);
    if (this.ffTimer !== undefined) {
      clearTimeout(this.ffTimer);
      this.ffTimer = undefined;
    }
    this.deps.ui.ownerDocument.defaultView?.removeEventListener('tianye:hotspot', this.boundHotspot);
  }

  /** 任一面板开着，对话就不该往下走 */
  private anyPanelOpen(): boolean {
    return (
      Boolean(this.deps.saveView?.isOpen) ||
      Boolean(this.memory?.isOpen) ||
      this.history.isOpen ||
      this.settings.isOpen
    );
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      // 倒序关：最近打开的，最先关上
      if (this.deps.saveView?.isOpen) this.deps.saveView.close();
      else if (this.memory?.isOpen) this.memory.close();
      else if (this.history.isOpen) this.history.close();
      else if (this.settings.isOpen) this.settings.close();
      return;
    }
    // M 开记忆册（输入框里打字时不该抢键，所以只在没有可编辑焦点时响应）
    if ((event.key === 'm' || event.key === 'M') && !this.isTyping(event)) {
      event.preventDefault();
      this.boundToggleMemory?.();
      return;
    }
    if (this.anyPanelOpen()) return;

    if (event.key === ' ') {
      event.preventDefault();
      // 空格：单击是「继续」，按住是「快进已读」（T-3）。
      // 这里只置位，实际快进在 maybeFastForward 里按 currentRead 决定
      this.ffHeld = true;
      this.primary();
      this.maybeFastForward();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.primary();
      return;
    }
    if (event.key === 'Control') {
      event.preventDefault();
      this.dialogue.finishLine();
    }
  }

  /** 松手 / 焦点丢了就停快进：不然快进会一直挂着，玩家以为游戏坏了 */
  private readonly boundKeyUp = (event: KeyboardEvent): void => {
    if (event.key !== ' ') return;
    this.ffHeld = false;
    if (this.ffTimer !== undefined) {
      clearTimeout(this.ffTimer);
      this.ffTimer = undefined;
    }
  };

  private isTyping(event: KeyboardEvent): boolean {
    const t = event.target;
    if (!(t instanceof HTMLElement)) return false;
    return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA';
  }

  /** 一次"继续"输入该落到谁身上 */
  /**
   * 带黑场的推进（T-C）。
   *
   * 顺序是死的：**先落黑、再换屏、最后淡回**。
   * 反过来（先换屏再落黑）会让玩家在换屏那一瞬看见新画面，等于没遮。
   *
   * 新一屏是在黑底下面渲染的，所以淡出时玩家看到的是完整的新场面 —— 这正是
   * 「他们把世安埋在田边。」要的效果：黑 → 一声闷响 → 这句话自己砸下来。
   */
  private async advanceWithTransition(): Promise<void> {
    const tr = this.deps.player.current?.transition;
    if (!tr) {
      void this.deps.player.advance();
      return;
    }
    if (this.transitionBusy) return;
    this.transitionBusy = true;

    const total = Math.max(600, tr.ms);
    const fadeIn = Math.max(120, Math.round(total * 0.3));
    const hold = Math.max(120, Math.round(total * 0.4));
    const fadeOut = Math.max(120, total - fadeIn - hold);
    let skipped = false;
    this.transitionSkip = () => {
      skipped = true;
      this.waitHandle?.();
    };

    try {
      // 落黑之前先关掉热点：这屏（s05_drought_field_020）带 hotspots，
      // 那个场景有 6 个解谜提示点。黑场期间点热点 → jumpTo → 直接跳过
      // 「他们把世安埋在田边。」，黑场演给玩家看的是错位的下一屏。
      this.deps.onHotspots?.(false);
      await this.veil.fadeIn(fadeIn);
      void this.deps.player.advance();
      if (tr.sfx) this.sfx(tr.sfx);
      if (!skipped) await this.delay(hold);
      if (skipped) this.veil.hideNow();
      else await this.veil.fadeOut(fadeOut);
    } catch (err) {
      // 任何异常都不能把玩家卡在黑场里
      console.warn('[黑场] 播放失败，直接放行', err);
      this.veil.hideNow();
    } finally {
      this.transitionSkip = undefined;
      this.transitionBusy = false;
    }
  }

  /** 可被点击打断的等待：点一下就是立刻兑现，不是"忽略点击" */
  private delay(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.waitHandle = undefined;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.waitHandle = done;
    });
  }

  private primary(): void {
    if (this.ended || this.card.busy) return;
    if (this.choice.active) return; // 选项面板开着时，点对话框不该推进
    if (this.anyPanelOpen()) return; // 记忆册/回顾/设置开着时同理
    if (this.deps.runner?.isBlocked) {
      void this.deps.runner.retry();
      return;
    }
    this.dialogue.primary();
  }

  /**
   * 已读屏的快进：把这一屏的字一次性显示完，再隔一拍自动推进。
   * 未读屏一律不走这条——一周目的手感必须一模一样。
   */
  /** 「已读」小标（T-3）：只在热点重访已读节点时亮两秒，不是禁用 */
  private showReadMark(show: boolean): void {
    if (!show) {
      this.readMark.dataset.state = 'hidden';
      return;
    }
    this.readMark.dataset.state = 'shown';
    if (this.readMarkTimer !== undefined) clearTimeout(this.readMarkTimer);
    this.readMarkTimer = setTimeout(() => {
      this.readMarkTimer = undefined;
      this.readMark.dataset.state = 'hidden';
    }, 2000);
  }

  private maybeFastForward(): void {
    if (this.ffTimer !== undefined) {
      clearTimeout(this.ffTimer);
      this.ffTimer = undefined;
    }
    if (!this.ffHeld || !this.currentRead) return;
    if (this.choice.active || this.card.busy) return;
    this.dialogue.finishAll();
    this.ffTimer = setTimeout(() => {
      this.ffTimer = undefined;
      if (!this.ffHeld || !this.currentRead) return;
      if (this.anyPanelOpen() || this.choice.active) return;
      this.primary();
    }, 140);
  }

  private renderNode(node: ScriptNode, lines: readonly string[]): void {
    this.hideNotice();
    this.choice.hide();

    if (node.scene !== this.lastScene) {
      this.lastScene = node.scene;
      this.deps.portrait?.clear();
      this.deps.onScene?.(node.scene);
    }

    this.deps.portrait?.show(node);
    this.dialogue.show({ node, lines });
    // 已读屏 + 按着空格：立刻显示完再自动翻（T-3）。未读屏这里什么都不做
    this.maybeFastForward();
    // 热点只在标了 hotspots 的节点可点：普通对话里点画面不该有反应
    this.deps.onHotspots?.(node.hotspots === true);
    this.resetPuzzleUi(node);
  }

  /**
   * 换屏时重置解谜三件套（T8-4）。
   *
   * 三者的共同前提是"玩家在一个要动手的屏上"。一旦换屏，它们全都该消失——
   * 否则上一屏的倒计时会在下一段剧情里继续跳，那是纯粹的假信息。
   */
  private resetPuzzleUi(node: ScriptNode): void {
    this.clearPuzzleTimers();
    this.skipBtn.dataset.state = node.skipTo ? 'shown' : 'hidden';
    this.puzzleHint.dataset.state = 'hidden';
    this.puzzleHint.textContent = '';

    if (node.hintLines?.length) {
      const after = node.hintAfter ?? 10;
      this.hintTimer = setTimeout(() => {
        this.hintTimer = undefined;
        this.puzzleHint.textContent = node.hintLines?.join('　') ?? '';
        this.puzzleHint.dataset.state = 'shown';
      }, after * 1000);
    }

    const timer = node.puzzleTimer;
    if (!timer) {
      this.puzzleTimer.dataset.state = 'hidden';
      return;
    }
    // 只显示，不判失败：到点把人送到 onTimeoutTo，那是数据里写好的下一段
    let left = timer.seconds;
    this.puzzleTimer.textContent = `${left} 秒`;
    this.puzzleTimer.dataset.state = 'shown';
    this.tickTimer = setInterval(() => {
      left -= 1;
      if (left > 0) {
        this.puzzleTimer.textContent = `${left} 秒`;
        return;
      }
      this.clearPuzzleTimers();
      this.puzzleTimer.dataset.state = 'hidden';
      this.deps.player.jumpTo(timer.onTimeoutTo);
    }, 1000);
  }

  private clearPuzzleTimers(): void {
    if (this.hintTimer !== undefined) {
      clearTimeout(this.hintTimer);
      this.hintTimer = undefined;
    }
    if (this.tickTimer !== undefined) {
      clearInterval(this.tickTimer);
      this.tickTimer = undefined;
    }
  }

  private async runTransition(data: ChapterCardData): Promise<void> {
    this.choice.hide();
    const result = await this.card.play(data);
    if (result === 'skipped') console.info('[章节] 过场被跳过');
    this.flushPending();
  }

  private flushPending(): void {
    const next = this.pending;
    this.pending = undefined;
    if (next) this.renderNode(next.node, next.lines);

    const choice = this.pendingChoice;
    this.pendingChoice = undefined;
    if (choice) {
      // 刚补画的第一屏才开始打字，选项就得出来——先把字补完，再亮面板
      this.dialogue.finishAll();
      this.choice.show(choice);
    }
  }

  /**
   * 结局卡（T9-2 / T10-7）。
   *
   * 三个刻意的选择：
   * 1. 只显示"名字 + 一句话 + 已解锁 X/4"，不显示达成条件——条件是谜题本身，写出来下一周目就没得玩了；
   * 2. E5 未解锁时**完全不出现**在计数里，避免"还有一个隐藏结局"变成明示剧透；
   * 3. 按钮是"回到标题"：有标题界面就走回标题，没有（独立用法/老测试）才退回重载——不做死链。
   */
  private showEndingCard(): void {
    const state = this.state;
    const id = state.ending;
    if (!id) return;
    const meta = this.deps.endings?.[id];
    if (!meta) return;

    // 全局结局记录（跨周目）：写在最前面，卡画不出来也不该丢这条记录
    this.deps.onEnding?.(id);

    const doc = this.deps.overlay.ownerDocument;
    let card = this.deps.overlay.querySelector<HTMLDivElement>('.ending-card');
    if (!card) {
      card = doc.createElement('div');
      card.className = 'ending-card';
      card.innerHTML =
        '<p class="ending-card__kicker">结局</p>' +
        '<h2 class="ending-card__name"></h2>' +
        '<p class="ending-card__summary"></p>' +
        '<p class="ending-card__count"></p>' +
        '<p class="ending-card__hidden"></p>' +
        '<button type="button" class="ending-card__again">回到标题</button>';
      this.deps.overlay.append(card);
      card.querySelector('.ending-card__again')?.addEventListener('click', () => {
        // 有标题界面就走回标题（结局记录已在结束那一刻写进全局键）；
        // 没有（独立用法 / 老测试）才退回重载页面，别放一个点了没反应的按钮
        if (this.deps.onExitToTitle) this.deps.onExitToTitle();
        else window.location.reload();
      });
    }
    this.endingCard = card;

    const name = card.querySelector('.ending-card__name');
    const summary = card.querySelector('.ending-card__summary');
    const count = card.querySelector<HTMLParagraphElement>('.ending-card__count');
    const hiddenLine = card.querySelector<HTMLParagraphElement>('.ending-card__hidden');
    if (name) name.textContent = meta.name;
    if (summary) summary.textContent = meta.summary;

    const unlocked = state.unlockedEndings ?? [id];
    // 分母固定 4：E5 是隐藏结局，连"还有一个"都不该透
    const visible = unlocked.filter((x) => this.deps.endings?.[x]?.hidden !== true);
    // 只解锁了隐藏结局时，"已解锁 0 / 4" 看着像 bug 而不是"你撞见了没见过的东西"，
    // 所以这一行整行不显示；E1–E4 任一个解锁就照常显示。
    if (count) {
      count.textContent = visible.length === 0 ? '' : `已解锁 ${visible.length} / 4`;
      count.hidden = visible.length === 0;
    }
    if (hiddenLine) {
      const gotHidden = unlocked.some((x) => this.deps.endings?.[x]?.hidden === true);
      hiddenLine.textContent = gotHidden
        ? `${this.deps.endings?.E5?.name ?? '麦浪'} · 隐藏结局 已解锁`
        : '';
      hiddenLine.hidden = !gotHidden;
    }

    card.dataset.ending = id;
    card.dataset.hidden = meta.hidden ? 'true' : 'false';
  }

  private showNotice(message: string): void {
    const label = this.notice.querySelector('.notice__text');
    if (label) label.textContent = message;
    else {
      const text = this.notice.ownerDocument.createElement('span');
      text.className = 'notice__text';
      text.textContent = message;
      this.notice.prepend(text);
    }
    this.notice.dataset.state = 'shown';
  }

  private hideNotice(): void {
    this.notice.dataset.state = 'hidden';
  }

  private speakerInfo(speaker: string | undefined, chapterId: string): SpeakerInfo | undefined {
    const name = this.deps.nameOf(speaker);
    if (!name) return undefined;
    const def = this.deps.chapters[chapterId as ChapterId];
    return { name, year: def?.year };
  }
}

export function mountGameUi(deps: GameUiDeps): GameUi {
  return new GameUi(deps);
}
