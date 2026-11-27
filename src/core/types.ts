/**
 * 全项目类型定义。
 *
 * T1 只落地"资源清单"这一组类型（任务书 §7）。T2 会在此文件追加剧本 / 状态 /
 * 存档的类型（任务书 §4.1），追加时不要改动下面的 manifest 类型，
 * registry.ts 与美术交付命名都依赖它们。
 */

/** 视差层槽位。4 层是硬约束（远 / 中 / 近 / 前），美术按槽位交付。 */
export type LayerSlot = 'far' | 'mid' | 'near' | 'fg';

/**
 * 场景热点。坐标一律归一化 0–1（相对场景尺寸），
 * 这样 16:9 与 9:16 共用一套数据，不必写两套坐标。
 */
export interface Hotspot {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 悬停提示文字，仅用于无障碍与调试；正式版不一定显示 */
  label: string;
  /** 点击后跳转的剧本节点 id */
  nodeId: string;
  /** 若触发的是"记住某件东西"，指向物证 id */
  itemId?: string;
}

export interface SceneEntry {
  /** 视差层 key，顺序固定为 far / mid / near / fg */
  layers: string[];
  hotspots: Hotspot[];
}

/**
 * 立绘条目。命名契约见 art/角色设计规范_v1.md §2–§3（与设计基线 §4.2「4 张/角色」对齐）：
 * 进游戏的 4 张 = expr_1（表情①，默认帧）/ expr_2 / expr_3 / back。
 * 设定稿第 1 格的 front.png（全身正面）是"主参考、图集与预览用"，**不加载进游戏**，
 * 所以这里 front 指向 expr_1.png，exprs 只收表情②③ —— 否则一个角色会声明出 5 张图。
 * 表情 key 按角色语义命名（如世平的 silent / guilt / drunk），未收录的 key 回落到 front。
 */
export interface PortraitEntry {
  /** 默认表情帧（表情①），同时作为预加载与缺图兜底 */
  front: string;
  /** 非默认表情 key → 文件路径；只列变体，不重复 front */
  exprs: Record<string, string>;
  back?: string;
}

export interface AssetManifest {
  meta?: {
    version?: number;
    /** 视差层图片格式，决定 registry 拼接文件名的扩展名 */
    layerFormat?: string;
    /** 立绘出包格式（设计侧 Q2 拍板 webp；2K PNG 母版留在 art/，不进包） */
    portraitFormat?: string;
    /** 音频出包格式（T11：mp3，豆包直出不再转码） */
    audioFormat?: string;
    note?: string;
  };
  scenes: Record<string, SceneEntry>;
  portraits: Record<string, PortraitEntry>;
  /** 零散 UI 图（册子、印章…），key 由 UI 代码引用 */
  ui: Record<string, string>;
  /** 物证图标：key 与 items.json 的 icon 字段逐字一致，UI 侧零映射表 */
  icons: Record<string, string>;
  /**
   * 音频资源（T11）。key 与 `data/audio.json` 逐字一致，UI 层零映射表——
   * 与 `icons` 段同一规矩。
   *
   * 素材没到位时照样登记 key（路径先写死），运行时空文件自动降级：
   * 宁可少一段声音，也不让整局游戏因为一个 404 起不来。
   */
  audio?: { bgm?: Record<string, string>; amb?: Record<string, string> };
}

/* ==========================================================================
 * T2 · 数据契约（任务书 §4.1）与设计侧的三处修订
 *   1. 变量只有 7 个可写 Flag + 12 个情感标记；F5 是派生值，不在 Flags 里。
 *   2. 情感标记 M01–M12 不参与结局判定，只驱动文本变体（设计侧 §4.1 增补）。
 *   3. 表情 key 用全局 8 标签（calm/warm/firm/tired/grief/shock/wild/blank），
 *      角色语义键留在 manifest 里，翻译表是 data/portrait-moods.json。
 * ========================================================================== */

export type ChapterId =
  | 'prologue'
  | 'ch01'
  | 'ch02'
  | 'ch03'
  | 'ch04'
  | 'ch05'
  | 'ch06'
  | 'ch07'
  | 'ending';

/**
 * 可写变量。F4 / F5 / F8 **不在其中**：它们由 derive() 算出，
 * 任何节点写入都属于数据错误（校验规则 R4 拦截）。
 *
 * 2026-11-12 设计侧拍板的两处拆分，都是同一个理由——**一个变量只能有一个写入来源**：
 * - F4 拆 F4a(B08) + F4b(B09)：原本 B08 与 B09 都写 F4，后一个节点会把前一个的选择覆盖掉，
 *   玩家在 B08「看见血」等于白选。拆开之后 F4 = F4a + F4b。
 * - F8 拆 F8a(B10) + F8b(B11)：同理，F8 = F8a + F8b。
 * - F7 从布尔改成三态：原来「当众说」与「写下来不署名」都写 true，无法区分，
 *   而隐藏结局 E5 只认当众说。
 */
export interface Flags {
  /** 世安的质疑：B03「喘息」=true，「扁担」「一口水」=false */
  F1: boolean;
  /** 世遗的追问：B05「我娘呢」「你不是我爹」=true，「不出声」=false */
  F2: boolean;
  /** 那一夜你记住的物证：决定 Ch6 梦境可见内容 */
  F3: 'light' | 'stone' | 'hand';
  /** 世平的自我审判之一：B08 回程回头，看见血 =1，没回头 =0 */
  F4a: number;
  /** 世平的自我审判之二：B09 回程路上，听见妹妹的哭声 =1，只听见风 =0 */
  F4b: number;
  /** 地之归属：留下 / 卖掉 / 空着 */
  F6: 'keep' | 'sell' | 'idle';
  /** 真相的去向：当众说 / 写下来 / 谁也不说 */
  F7: 'say' | 'write' | 'silent';
  /** 与村人的联结之一：B10 在村口说实话 =1，含糊过去 =0 */
  F8a: number;
  /** 与村人的联结之二：B11 接过那只手 / 那盏灯 =1，缩回手 =0 */
  F8b: number;
}

export type FlagKey = keyof Flags;

/**
 * 派生值：禁止写入，只由 derive(state) 计算。
 * 结局判定（T9 的 src/core/ending.ts）与文本变体都读这里，不读 flags。
 */
export interface Derived {
  /** 真相完整度 0–3，分档见任务书 §4.4：物证件数 0–5→0、6–11→1、12–17→2、18–24→3 */
  F5: 0 | 1 | 2 | 3;
  /** 世平回头了几次：F4a + F4b，0–2 */
  F4: 0 | 1 | 2;
  /** 与村人的联结：F8a + F8b，0–2 */
  F8: 0 | 1 | 2;
}

/**
 * 情感标记（M01–M12）。写一句话就够：它不进结局判定，只决定同一段文本/
 * 同一个镜头的变体。值由 data/script/decision-nodes.json 的 memoryMarks 声明，
 * 校验规则 R2 会挡住"声明之外的值"。
 *
 * 注：M07 于 2026-11-16 启用——B07 改成"记住哪件物证"后只写了 F3，而 schema 的
 * variants 只能挂 M 标记：F3 没有 M 搭档，三个选项会读到一字不差同一段。
 * M07 专供 B07，取值 light / stone / hand，与 F3 同步。
 */
export type MoodKey =
  | 'M01' | 'M02' | 'M03' | 'M04' | 'M05' | 'M06'
  | 'M07' | 'M08' | 'M09' | 'M10' | 'M11' | 'M12'
  // M13–M19 由 Ch.7 / T9 引入：M13 地怎么处置、M14 真相怎么说、
  // M15–M19 是结局判定时一次性写入的"归档标记"（见 src/core/ending.ts）。
  | 'M13' | 'M14' | 'M15' | 'M16' | 'M17' | 'M18' | 'M19';

export type MoodMark = Partial<Record<MoodKey, string>>;

/** 全局情绪标签（设计侧 Q1 拍板：剧本只写这 8 个，翻译表在 portrait-moods.json） */
export type MoodTag =
  | 'calm' | 'warm' | 'firm' | 'tired'
  | 'grief' | 'shock' | 'wild' | 'blank';

/**
 * 结局 id。判定只有一处真源：src/core/ending.ts 的 resolveEnding，
 * 判定式见 handoff/第七章施工图_归.md §6.3。
 */
export type EndingId = 'E1' | 'E2' | 'E3' | 'E4' | 'E5';

/**
 * 结局元数据（data/endings.json 的形状）。
 *
 * 表由调用方传入 core，core 不 import data——这样 T9-2 的演出层、T10 的
 * 存档 UI、单测都能喂不同表，而校验逻辑只有一份。
 */
export interface EndingMeta {
  id: EndingId;
  name: string;
  /** 隐藏结局（E5）：列表里不显示，达成后才揭示 */
  hidden: boolean;
  summary: string;
}

export interface RuntimeState {
  saveVersion: number;
  chapterId: ChapterId;
  nodeId: string;
  flags: Flags;
  /** 情感标记（T2 增补，任务书 §4.1 未列） */
  marks: MoodMark;
  /** 已收集物证 id，唯一：同一 id 重复授予不重复计数 */
  items: string[];
  unlockedCards: string[];
  /** 已读节点，用于"跳过已读"与二周目 */
  readNodes: string[];
  history: DialogueRecord[];
  playSeconds: number;
  /**
   * 本局到达的结局。结局章进入时写入（T9-2）。
   * 可选：老存档没有这个字段是正常情况，load 时补 undefined，不报错。
   */
  ending?: EndingId;
  /** 已解锁的结局集合（跨周目累计）。可选，同上。 */
  unlockedEndings?: EndingId[];
  /**
   * 玩家读完过的章（T7）。人物档案按章解锁，靠它。
   * 只增不减：二周目不清空——记忆册记的是"读过"，不是"这局玩过"。
   */
  readChapters: ChapterId[];
  /**
   * 解谜进度（T8），键是 P 变量 id（p1–p6），值是该题内的进度。
   *
   * 为什么不写进 flags：F4/F5/F8 参与结局判定、M01–M19 已经占满，
   * 解谜进度一旦混进这两处，结局覆盖表就得跟着改，且玩家在原地打转也会改结局。
   */
  puzzles: Record<string, number>;
}

export interface DialogueRecord {
  chapterId: ChapterId;
  nodeId: string;
  speaker?: string;
  text: string;
  choice?: string;
}

export type NodeType = 'line' | 'memory' | 'narrative' | 'cg' | 'chapterEnd';

/**
 * 选项条件。flag 允许读派生值 F4/F5/F8（只读），不允许读情感标记。
 *
 * F4/F8 是 T3 补进来的：T2 评审把合并的 F4/F8 拆成 F4a+F4b / F8a+F8b 之后，
 * 剧本如果想拿"回头了几次"当门禁，读的只能是派生值。validate 的 R5 早就放行了，
 * 这里不跟上就会出现"校验通过、运行时读不到"的裂缝。
 */
export interface ChoiceRequires {
  flag: FlagKey | 'F4' | 'F5' | 'F8';
  op: 'eq' | 'gte';
  value: boolean | number | string;
}

export interface Choice {
  text: string;
  next: string;
  /** 变量写入；F5 在这里出现即数据错误（R4） */
  set?: Partial<Flags> & MoodMark;
  requires?: ChoiceRequires;
  /** 条件不满足时的灰显提示 */
  hint?: string;
}

export interface TimedChoice {
  seconds: number;
  /** 超时后自动选用第几个选项 */
  defaultChoice: number;
}

/**
 * 在场者：不说话、但镜头里有他。
 *
 * 只承担"在场"这一条构图信息，不承担情绪强度（T5.1 任务单 §F2）。
 * 为什么不是 speaker：speaker 决定"谁说这一句"，也决定对话框署名与声音；
 * 老头在 Ch.3 全章没有一句台词，却一直在场——这两件事必须分开表达。
 */
export interface PresentEntry {
  /** 立绘角色 id */
  role: string;
  /** 省略则用该角色的默认标签；写了也只会影响他这张脸，不影响主说话人 */
  mood?: MoodTag;
}

export interface ScriptNode {
  id: string;
  chapter: ChapterId;
  /** 场景 id，必须存在于 manifest.scenes */
  scene: string;
  type: NodeType;
  /** 立绘角色 id；narrative / cg 可省略 */
  speaker?: string;
  /** 1–4 行（memory 节点设计上限 2 行），每行 ≤120 字 */
  lines: string[];
  /** type=memory 的引导语 */
  prompt?: string;
  choices?: Choice[];
  grants?: string[];
  set?: Partial<Flags> & MoodMark;
  unlockCards?: string[];
  timed?: TimedChoice;
  next?: string;
  /**
   * 时间字幕卡（T9-2）：跨年、跨季的转场用。
   *
   * 先显示这张卡（居中大字，约 1.8 秒），再显示本屏文字。
   * 为什么要它：结局演出要跨三年、跨五年、跨一个秋天，画面不动时观众读不出时间变了；
   * 不用它就只能在正文里写"三年后"，那是把时间塞进了叙事语气。
   *
   * 只有这一个用途，不要拿它当章末标题（章末有 chapterSubtitle）。
   * 不写入 history——history 记的是玩家读到的正文。
   */
  timeCard?: string;
  /**
   * 本节点说话/出场时的情绪标签（8 个全局标签之一）。
   *
   * 只写全局标签，不写角色专属表情名（expr_2 / guilt / drunk）——那些是美术内部的名字，
   * 由 data/portrait-moods.json 翻译成 manifest 里的表情键。省略则用该角色的默认标签。
   * narrative 这类没有 speaker 的节点写了也用不上，校验器 R15 会直接报错。
   */
  mood?: MoodTag;
  /**
   * 这一屏不出主立绘（T5.1 §F1）。只认 `true`；写 `false` 等同没写。
   *
   * 两个真实用途：
   *   - Ch.3 的 0–11 岁段：手头只有 20 岁疤脸成人的立绘，硬画会让孩子长着疤脸；
   *   - 空镜：只有句子、没有人的镜头。
   * 它**不影响** present：可以"不说话的主角脸不出现，但旁边站着一个在场者"。
   */
  noPortrait?: boolean;
  /**
   * 主立绘的朝向（T5.1 §F3）。
   *
   * `back` 表示"背对镜头"——这时 mood 被忽略（背面没有表情），优先级 facing > mood。
   * 为什么不做成一个情绪标签：背面是镜头调度，不是情绪；塞进 8 标签会污染剧本语义。
   */
  facing?: 'front' | 'back';
  /**
   * 在场但不说话的人，0–2 个（T5.1 §F2）。
   *
   * 渲染在主立绘的另一侧，压暗（亮度 55%）并缩到 92%——读者一眼能看出"谁在说话"。
   */
  present?: PresentEntry[];
  /**
   * 按情感标记分叉的文本。
   *
   * 「记忆选择」的手感全押在这个字段上：三个选项指向同一个 after 节点时，
   * 如果没有 variants，选哪条读到的下一段字一模一样，选择就等于没做。
   *
   * 命中规则见 state.ts 的 resolveLines：按 key 的声明顺序取第一个命中的，
   * 全不命中回退 lines（所以 lines 是兜底，不是"默认文本"）。
   */
  variants?: NodeVariants;
  /**
   * 这一屏开放场景热点交互（T8）。热点本身的坐标与跳转在 manifest 的 hotspots 段。
   *
   * 只在**当前节点**标了 `true` 时才可点；其余时间热点不响应、也不显示任何提示。
   * 为什么做成"按节点开关"而不是全场常开：玩家不该在对话推进时误点到东西，
   * 也不该在解谜之外看见可点区域。
   */
  hotspots?: boolean;
  /** 10 秒（或 hintAfter 秒）无操作后淡入的提示行，每行 ≤40 字（T8） */
  hintLines?: string[];
  /** 提示出现前要等多少秒，省略则 10 秒（T8） */
  hintAfter?: number;
  /** 「跳过解谜」跳到的节点（T8）。跳过也要播完 skipLines 才算数 */
  skipTo?: string;
  /** 点「跳过」时播的文本（T8） */
  skipLines?: string[];
  /** 解谜计时器（T8）：只显示不判失败，到点跳 onTimeoutTo */
  puzzleTimer?: { seconds: number; onTimeoutTo: string };
  /**
   * 写解谜进度（T8）。key 必须在 state.ts 的 PUZZLE_RANGES 白名单里。
   * 独立于 `set`：`set` 只认 F 与 M，解谜进度不许碰它们。
   */
  setPuzzles?: Record<string, number>;
  /**
   * 这一屏**之后**的过场（T-C）：目前只有 `kind: 'black'`——落黑到墨色、
   * 停住（可带一声闷响）、再淡回下一屏。
   *
   * 为什么放在数据里而不是写死 UI：走哪一屏之后要黑、黑多久是叙事节奏，属于剧本；
   * UI 只把 `ms` 拆成 落黑 30% / 停黑 40% / 回场 30% 三段去演。
   */
  transition?: {
    kind: 'black';
    /** 整段黑屏总时长（毫秒，600–4000） */
    ms: number;
    /** 停黑时响一次的音效键；不写就是纯黑无声 */
    sfx?: 'ui_click' | 'ui_open' | 'ui_close' | 'ui_page' | 'ui_seal' | 'ui_item' | 'ui_save' | 'ui_choice';
  };
}

/** 情感标记 → 该标记各取值对应的文本。外层 key 是 M01–M19，内层 key 是标记值 */
export type NodeVariants = Partial<Record<MoodKey, Record<string, string[]>>>;

export interface ItemDef {
  id: string;
  name: string;
  /** 物件在故事里的年份，用于记忆册年代色 */
  year: number;
  /** 记忆册里的一段话，≤140 字 */
  text: string;
  /** 图标 key（美术按 items/icon_*.png 交付） */
  icon: string;
}

export interface CardDef {
  id: string;
  name: string;
  /** 配对的物证 id，两件都收集齐才解锁 */
  pair: [string, string];
  /** 真相卡文本，≤120 字 */
  text: string;
}

/** data/script/chapters.json */
export interface ChapterDef {
  id: ChapterId;
  title: string;
  year: number;
  era: string;
  /** 本章可操作角色，允许 jiaman_11 / shiyi_then_shiping 这类别名 */
  playable: string;
  scenes: string[];
  entryNode: string;
  endNode: string;
  decisionNodes: string[];
  items: string[];
  puzzle: string | null;
  /** 章节卡副标题，固定模板 `{year} · {title} —— 这一年的事，已经发生过了。` */
  subtitle: string;
  /** 章节卡引文，≤40 字，给玩家看、不许剧透 */
  oneLine: string;
  /** 合册过场的封面场景 id，必须在 manifest.scenes 里 */
  coverScene: string;
  /**
   * 隐藏章：章卡不显示、不参与"共几章"的展示。
   * 目前只有结局章用——玩家不该在开头就知道自己会走向哪个结局。
   */
  hidden?: boolean;
  note?: string;
}

export interface ChaptersFile {
  chapters: Record<string, ChapterDef>;
  eraPalettes: Record<string, { key: string; desc: string }>;
  rules: {
    immutablePast: string;
    chapterSubtitle: string;
    sceneCountTotal: number;
    decisionNodeCount: number;
    itemCount: number;
    puzzleCount: number;
    endingCount: number;
    portraitRoles: number;
    portraitFilesTotal: number;
  };
}

/**
 * data/portrait-moods.json —— 全局情绪标签 → manifest 表情键的翻译表。
 * 剧本写 `mood: 'grief'`，这里查 roles[角色] 得到 manifest 里的语义键。
 */
export interface PortraitMoodsFile {
  tags: MoodTag[];
  tagDescriptions?: Record<string, string>;
  /** 缺省帧键名，固定 "front" */
  fallback: string;
  /** 角色 id 别名（如 jiaman_11 → jiaman），可选 */
  aliases?: Record<string, string>;
  roles: Record<string, { default: MoodTag; map: Record<string, string> }>;
}

