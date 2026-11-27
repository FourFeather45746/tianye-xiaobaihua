/**
 * 应用外壳（T10-9）：标题 ⇄ 游戏。
 *
 * 为什么要有这一层：boot.ts 是"把一局装起来"，而标题画面必须在**还没有一局**的时候就能站住。
 * 两者的差别不是样式，是**加载范围**——标题首屏只要 chapters + endings（≈10 KB），
 * 存档面板要的物证/真相卡总数、记忆册要的档案，都等玩家真的点下去再 import。
 *
 * 这一层也只做装配：规则一律在 core/，界面组件各自管好自己的 DOM。
 */
import './ui/title.css';
import { CHAPTER_ORDER } from './core/chapter-files';
import { createSaveService, type SaveService, type SlotId } from './core/save';
import { createAudioService, type AudioConfig, type AudioService } from './core/audio';
import audioFile from '../data/audio.json';
import { mergeEndingsRecord, readEndingsRecord } from './core/endings-record';
import { VERSION_LABEL } from './version';
import { toChineseYear } from './core/memory-book';
import { SettingsView, browserStorage } from './ui/settings-view';
import { TitleView, type TitleMenuItem } from './ui/title-view';
import { EndingGallery } from './ui/ending-gallery';
import type { SaveView } from './ui/save-view';
import type { AssetRegistry } from './core/registry';
import type { BootResult } from './game/boot';
import type { ChapterDef, ChapterId, EndingId, EndingMeta, RuntimeState } from './core/types';

export interface AppOptions {
  registry: AssetRegistry;
  /** Phaser 实例（已经在跑，标题期间只当宣纸底） */
  game?: { scene: { getScene(key: string): unknown } };
}

export interface AppHandle {
  /** 回到标题（结局卡按钮、以及读档失败时的兜底） */
  toTitle: () => void;
  dispose: () => void;
}

export async function startApp(opts: AppOptions): Promise<AppHandle> {
  const ui = document.querySelector<HTMLElement>('#ui');
  const overlay = document.querySelector<HTMLElement>('#overlay');
  if (!ui || !overlay) throw new Error('[启动] 页面上找不到 #ui / #overlay，index.html 被改坏了？');
  // 收窄给闭包用：上面那行 throw 之后两个都是确定的元素，但闭包里 TS 不认
  const host: HTMLElement = ui;
  const layer: HTMLElement = overlay;

  const storage = browserStorage();
  /*
   * 结局记录是**跨周目**的：它必须落在同一个 storage 上，
   * 否则「结局」页永远显示 0——这也是不能不给 storage 的原因（不传就只活在本页内存里）。
   */
  const recordStorage = storage;
  const save: SaveService = createSaveService();

  /*
   * 音频（T11）：整个 App 一份，标题与游戏共用。
   * `titleBgm` 与音量都在这里管：标题态没有 game-ui，不能指望它去调。
   */
  const audioConfig = audioFile as unknown as AudioConfig;
  const audio: AudioService = createAudioService({
    resolve: (kind, key) => opts.registry.audioUrl(kind, key),
    config: audioConfig,
  });

  // 首屏只要这两份：章节表（拿年份、标题、节点数）与结局表（拿名字与一句话）
  const [chaptersRaw, endingsRaw] = await Promise.all([
    import('../data/script/chapters.json'),
    import('../data/endings.json'),
  ]);
  const chapters = chaptersRaw.default as unknown as { chapters: Record<string, ChapterDef> };
  const endingsFile = endingsRaw.default as unknown as { endings: EndingMeta[] };
  const endings: Record<string, EndingMeta> = Object.fromEntries(endingsFile.endings.map((e) => [e.id, e]));

  let current: BootResult | undefined;
  /** 正在开一局：防止连点开出两个实例（旧局没被销毁） */
  let entering = false;
  let saveView: SaveView | undefined;
  let saveViewLoading: Promise<SaveView> | undefined;

  /* ---------------------------------------------------------------- *
   * 存档面板：第一次要用时才建（它要 items/cards 的总数，那是另两份 JSON）
   * ---------------------------------------------------------------- */
  async function ensureSaveView(): Promise<SaveView> {
    if (saveView) return saveView;
    saveViewLoading ??= (async () => {
      const [{ SaveView: Cls }, itemsRaw, cardsRaw] = await Promise.all([
        import('./ui/save-view'),
        import('../data/items.json'),
        import('../data/cards.json'),
      ]);
      const items = (itemsRaw.default as unknown as { items: unknown[] }).items.length;
      const cards = (cardsRaw.default as unknown as { cards: unknown[] }).cards.length;
      saveView = new Cls({
        panelHost: layer,
        save,
        chapters: chapters.chapters as Partial<Record<ChapterId, ChapterDef>>,
        totals: { items, cards },
        onLoad: (slot, state) => {
          // 读档就是"换一局"：先把旧的拆干净，再按新状态起
          void enterGame(state, slot);
        },
        onSfx: (key) => audio.sfx(key),
      });
      return saveView;
    })();
    return saveViewLoading;
  }

  /* ---------------------------------------------------------------- *
   * 一局的生命周期
   * ---------------------------------------------------------------- */
  async function enterGame(resume?: RuntimeState, slot?: SlotId): Promise<void> {
    /*
     * 一次只准开一局。
     *
     * 为什么要有这道闸：下面 `current = await startGame(...)` 是异步的，
     * 在 await 期间 `current` 还是 undefined —— 这时候再进来一次，
     * 旧局就**不会被销毁**（两套音频服务、两块遮罩、两份 DOM 全留着）。
     * 真人点不到（标题在 await 之前就 hide() 了），但脚本连点、或者
     * 将来谁把 hide() 挪到后面，就会漏。
     */
    if (entering) return;
    entering = true;
    try {
      if (current) {
        current.dispose();
        current = undefined;
      }
      /*
       * 读进来的档可能带着「已解锁的结局」（T9-2 时代存的档就有）。
       * 不并进全局记录的话，从旧档进来的玩家打开图鉴会是空的——升级路径上的真缺口。
       */
      if (resume?.unlockedEndings && resume.unlockedEndings.length > 0) {
        mergeEndingsRecord(recordStorage, resume.unlockedEndings);
      }
      title.hide();
      host.dataset.screen = 'game';

      const { startGame } = await import('./game/boot');
      current = await startGame({
        registry: opts.registry,
        game: opts.game,
        resume,
        save,
        saveView: await ensureSaveView(),
        settings,
        onLoadSave: (loadedSlot, state) => {
          void enterGame(state, loadedSlot);
        },
        onExitToTitle: () => {
          void toTitle();
        },
        onEnding: (id) => {
          // 跨周目记录：只增不减，写失败也不该拦住玩家看结局
          mergeEndingsRecord(recordStorage, [id]);
          const bgm = audioConfig.endingBgm[id];
          // 结局曲的淡入比平常慢：这一屏要停住，音乐不能抢话
          if (bgm) audio.playBgm(bgm, { fadeSec: audioConfig.mix.endingCrossfadeSec });
        },
        audio,
        audioConfig,
      });
      await current.ui.start();

      if (slot) console.info(`[读档] 从 ${slot} 恢复`);
    } finally {
      entering = false;
    }
  }

  async function toTitle(): Promise<void> {
    if (current) {
      current.dispose();
      current = undefined;
    }
    saveView?.close();
    gallery.close();
    settings.close();
    host.dataset.screen = 'title';
    refreshTitle();
    title.show();
    // 回标题就把曲子换回标题曲；音频没解锁时这里什么都不会发生（等手势）
    const bgm = audioConfig.titleBgm;
    if (bgm) audio.playBgm(bgm);
  }

  /* ---------------------------------------------------------------- *
   * 标题：五项菜单
   * ---------------------------------------------------------------- */
  const settings = new SettingsView({
    buttonHost: host,
    panelHost: layer,
    storage,
    initial: undefined,
    // 音量拨完立刻生效：不要等关面板，玩家调的时候就在听
    onVolumeChange: () => applyStoredVolumes(),
    sections: [
      {
        title: '存档',
        actions: [
          {
            label: '存档',
            onClick: () => {
              void ensureSaveView().then((view) => {
                if (!current) return;
                view.open('save', { getState: () => current!.ui.player.state });
              });
            },
            // 标题态没有"现在这一局"：按钮就应该是灰的，而不是点了没反应
            disabled: () => current === undefined,
            disabledHint: '现在不能存档',
          },
          { label: '读档', onClick: () => void ensureSaveView().then((view) => view.open('load')) },
        ],
      },
    ],
    onSfx: (key) => audio.sfx(key),
  });

  const gallery = new EndingGallery({ panelHost: layer, endings, onSfx: (key) => audio.sfx(key) });

  /*
   * 音量→音频服务。静音走 master 之外的办法：把三档都乘 0，
   * 这样取消静音时能原样回到玩家拨过的档位，不用另存一份"静音前的音量"。
   */
  const applyStoredVolumes = (): void => {
    const v = settings.volume;
    const scale = v.muted ? 0 : 1;
    audio.applyVolumes({ master: 1, bgm: v.bgm * scale, amb: v.amb * scale, sfx: v.sfx * scale });
  };
  applyStoredVolumes();

  /*
   * 浏览器只允许在用户手势里起音频。标题画面一进来就放 BGM 会被静音策略拦掉，
   * 所以先挂一次性的手势监听：第一次点/按键时 unlock 并补上音量。
   */
  const unlockAudio = (): void => {
    audio.unlock();
    applyStoredVolumes();
    if (current) return;
    const bgm = audioConfig.titleBgm;
    if (bgm) audio.playBgm(bgm);
  };
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('keydown', unlockAudio, { once: true });

  /** 「开始新游戏」的二次确认：5 秒内再点一次才真的开新局 */
  let newGameArmed = false;
  let armTimer: ReturnType<typeof setTimeout> | undefined;

  const title = new TitleView({
    panelHost: layer,
    sealUrl: opts.registry.uiUrl('seal'),
    version: VERSION_LABEL,
    items: [],
  });
  title.hide();

  function latestSummary(): ReturnType<SaveService['list']>[number] | undefined {
    const list = save.list();
    if (list.length === 0) return undefined;
    return [...list].sort((a, b) => b.savedAt - a.savedAt)[0];
  }

  function refreshTitle(): void {
    const latest = latestSummary();
    const unlocked = readEndingsRecord(recordStorage);
    const hasSave = latest !== undefined;

    const items: TitleMenuItem[] = [
      {
        id: 'continue',
        label: '继续',
        disabled: !hasSave,
        // 用 previewHint：年份 + 章名。只给年份不够——ch02「默」与 ch04「罪」都是 1990
        hint: latest ? previewHint(latest, chapters.chapters) : '还没有存档',
        onSelect: () => {
          if (!latest) return;
          const state = save.read(latest.slot);
          if (!state) {
            // 存档读不出来（版本过新 / 数据坏了）就别假装能继续
            console.warn(`[标题] ${latest.slot} 读不出来，已忽略`);
            refreshTitle();
            return;
          }
          void enterGame(state, latest.slot);
        },
      },
      {
        id: 'new-game',
        label: newGameArmed ? '要开始新游戏吗？' : '开始新游戏',
        hint: newGameArmed ? '自动存档会被盖掉' : undefined,
        onSelect: () => {
          // 有存档时先问一次：新开一局会覆盖自动存档，这是不可逆的
          if (hasSave && !newGameArmed) {
            newGameArmed = true;
            refreshTitle();
            armTimer = setTimeout(() => {
              newGameArmed = false;
              refreshTitle();
            }, 5000);
            return;
          }
          if (armTimer !== undefined) clearTimeout(armTimer);
          newGameArmed = false;
          void enterGame();
        },
      },
      {
        id: 'load',
        label: '读取存档',
        onSelect: () => void ensureSaveView().then((view) => view.open('load')),
      },
      {
        id: 'gallery',
        label: '结局',
        // 只解锁了隐藏结局时**不给 hint**：给「已解锁 0 / 4」等于说"你什么都没得到"
        hint: endingCount(unlocked) > 0 ? `已解锁 ${endingCount(unlocked)} / 4` : undefined,
        onSelect: () => gallery.open(unlocked),
      },
      { id: 'settings', label: '设置', onSelect: () => settings.open() },
    ];
    title.setItems(items);
  }

  /* ---------------------------------------------------------------- *
   * 起步
   * ---------------------------------------------------------------- */
  const delivered = CHAPTER_ORDER.filter((id) => chapters.chapters[id]);
  if (delivered.length === 0) throw new Error('[启动] chapters.json 是空的，没有可玩的内容');

  /*
   * 标题态的 Esc：关已打开的面板（存档 → 结局 → 设置）。
   * 游戏态的 Esc 归 game-ui.ts 管（saveView → memory → history → settings），
   * 两边靠 data-screen 隔开，谁也不抢谁的键。手机没有 Esc，但键盘与平板外接键盘有。
   */
  const onTitleKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    if (host.dataset.screen !== 'title') return;
    if (saveView?.isOpen) saveView.close();
    else if (gallery.isOpen) gallery.close();
    else if (settings.isOpen) settings.close();
  };
  document.addEventListener('keydown', onTitleKey);

  host.dataset.screen = 'title';
  refreshTitle();
  title.show();

  // 章节数与结局数写进控制台：出问题时第一眼看的就是这两个数
  console.info(
    `[标题] 章节 ${delivered.length} / 结局 ${endingsFile.endings.length} · ` +
      `存档 ${save.list().length} 档 · 已解锁结局 ${readEndingsRecord(recordStorage).length}`,
  );

  return {
    toTitle: () => void toTitle(),
    dispose: () => {
      current?.dispose();
      title.destroy();
      gallery.destroy();
      settings.destroy();
      saveView?.destroy();
    },
  };
}

/** 供测试与调试：「上次在一九八五 · 欢」——年份 + 章名，缺一不可 */
export function previewHint(
  summary: { chapterId: ChapterId },
  chapters: Partial<Record<ChapterId, ChapterDef>>,
): string {
  const def = chapters[summary.chapterId];
  // 章名不是装饰：ch02「默」与 ch04「罪」都是 1990 年，只给年份玩家分不清
  if (!def) return `上次在${String(summary.chapterId)}`;
  return `上次在${toChineseYear(def.year)} · ${def.title}`;
}

/** 结局 id 汇总（给调试用；界面用 EndingGallery 自己算） */
export function endingCount(ids: readonly EndingId[]): number {
  return ids.filter((id) => id !== 'E5').length;
}


